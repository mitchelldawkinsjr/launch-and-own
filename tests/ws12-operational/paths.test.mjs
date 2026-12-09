// WS12 update/revoke/uninstall path tests.
//
// The action paths are pure decisions: they name the shared lifecycle call,
// the gates that call enforces, and every reason a path is unavailable. The
// staged actions delegate to the injected controller and can never record a
// decision, authorize an execution or delete a resource themselves.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createOperationalActions,
  servicePaths
} from '../../onboarding/ws12-operational/index.mjs';
import {
  APPROVAL_IDS,
  FENCE,
  LAUNCH_EVIDENCE,
  LAUNCH_SITE,
  PROVIDER_CONNECTIONS,
  checksFor,
  createUpdateController,
  makeManifest,
  makeSnapshot,
  providerWrites,
  provisionFixture,
  provisionZipLaunch,
  updateManifestFor,
  ws12Harness
} from './support.mjs';

function clone(record) {
  return structuredClone(record);
}

function withActivity(record, activity, extra = {}) {
  const next = clone(record);
  next.activity = activity;
  Object.assign(next, extra);
  return next;
}

const controller = {
  beginUpdate: async () => ({}),
  beginUninstall: async () => ({}),
  revokeAccess: async () => ({})
};

async function liveZipRecord() {
  const h = ws12Harness();
  const launch = await provisionZipLaunch(h.lifecycle);
  return { h, launch, record: h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE }) };
}

test('without a wired controller every path is honestly unavailable', async () => {
  const { record } = await liveZipRecord();
  const paths = servicePaths({ record });
  assert.equal(paths.update.available, false);
  assert.equal(paths.update.code, 'update_path_not_wired');
  assert.equal(paths.uninstall.available, false);
  assert.equal(paths.uninstall.code, 'uninstall_path_not_wired');
  assert.equal(paths.revoke.available, false);
  assert.equal(paths.revoke.code, 'revoke_path_not_wired');
});

test('a fully wired controller exposes update, removal and revocation with gates', async () => {
  const { record } = await liveZipRecord();
  const paths = servicePaths({
    record, controller, providerConnections: PROVIDER_CONNECTIONS
  });
  assert.equal(paths.update.available, true);
  assert.equal(paths.update.method, 'beginUpdate');
  assert.deepEqual(paths.update.gates.map(gate => gate.id), [
    'owner_review', 'verified_live_base', 'undrifted_base', 'execution_pin'
  ]);
  assert.equal(paths.uninstall.available, true);
  assert.equal(paths.uninstall.method, 'beginUninstall');
  assert.equal(paths.uninstall.destructive, false);
  assert.ok(paths.uninstall.gates.some(gate => gate.id === 'data_disposition'));
  assert.equal(paths.revoke.available, true);
  assert.equal(paths.revoke.destructive, false);
  assert.deepEqual([...paths.revoke.providers], ['cloudflare', 'github']);
  assert.match(paths.revoke.note, /deletes nothing/);
});

test('revocation availability comes from the owner connections, not resource evidence', async () => {
  const h = ws12Harness();
  const foundation = h.inventory.list({
    fence: FENCE, launchEvidence: LAUNCH_EVIDENCE, site: LAUNCH_SITE
  }).records[0];
  // A launch-only foundation records no resources by design.
  assert.deepEqual([...foundation.providers], []);

  const revoking = {
    ...controller,
    revokeAccess: async () => ({ github: 'revoked', cloudflare: 'revoked', fullyRevoked: true })
  };
  const paths = servicePaths({
    record: foundation, controller: revoking, providerConnections: PROVIDER_CONNECTIONS
  });
  assert.equal(paths.revoke.available, true);
  const actions = createOperationalActions({
    controller: revoking, providerConnections: PROVIDER_CONNECTIONS
  });
  const result = await actions.revokeAccess({ record: foundation });
  assert.equal(result.fullyRevoked, true);
  assert.deepEqual([...result.providers], ['cloudflare', 'github']);

  // The WS6 snapshot shape is accepted as the same input.
  const fromSnapshot = servicePaths({
    record: foundation,
    controller: revoking,
    providerConnections: { github: { connected: true }, cloudflare: { connected: true } }
  });
  assert.equal(fromSnapshot.revoke.available, true);
  assert.deepEqual([...fromSnapshot.revoke.providers], ['cloudflare', 'github']);

  assert.equal(servicePaths({ record: foundation, controller }).revoke.code,
    'provider_connections_unavailable');
  assert.equal(servicePaths({
    record: foundation, controller, providerConnections: []
  }).revoke.code, 'no_provider_connection');
  await assert.rejects(
    createOperationalActions({ controller }).revokeAccess({ record: foundation }),
    error => error.code === 'provider_connections_unavailable'
  );
});

test('update and removal require a verified live base, not merely applied writes', async () => {
  const { record } = await liveZipRecord();
  const provisioned = withActivity(record, null, {
    status: 'provisioned',
    liveJobId: null,
    evidence: { ...record.evidence, liveJobId: null, source: 'lifecycle_job' }
  });
  const paths = servicePaths({ record: provisioned, controller });
  assert.equal(paths.update.code, 'update_requires_verified_live');
  assert.equal(paths.uninstall.code, 'uninstall_requires_verified_live');
});

test('an open, pending, failed or removed attempt cannot stack another change', async () => {
  const { record } = await liveZipRecord();
  const pending = withActivity(record, {
    phase: 'pending_deployment', jobId: 'j-pending', pendingVerification: true,
    busy: false, failed: false
  }, {
    status: 'provisioned',
    liveJobId: null,
    evidence: { ...record.evidence, liveJobId: null, source: 'lifecycle_job' }
  });
  assert.equal(servicePaths({ record: pending, controller }).update.code,
    'verify_current_run_first');
  assert.equal(servicePaths({ record: pending, controller }).uninstall.code,
    'verify_current_run_first');

  const failed = withActivity(record, {
    phase: 'failed', jobId: 'j-failed', failed: true, busy: false,
    pendingVerification: false
  }, {
    status: 'failed',
    liveJobId: null,
    evidence: { ...record.evidence, liveJobId: null, source: 'lifecycle_job' }
  });
  assert.equal(servicePaths({ record: failed, controller }).update.code,
    'resolve_failed_run_first');
  assert.equal(servicePaths({ record: failed, controller }).uninstall.code,
    'resolve_failed_run_first');

  const busy = withActivity(record, {
    phase: 'updating', jobId: 'j-busy', busy: true, failed: false,
    pendingVerification: false
  });
  const busyPaths = servicePaths({ record: busy, controller });
  assert.equal(busyPaths.update.code, 'service_busy');
  assert.equal(busyPaths.uninstall.code, 'activation_in_progress');
  assert.equal(busyPaths.continue.label, 'Continue this change');
  assert.equal(busyPaths.continue.href, '/services/job?job=j-busy');

  const removed = withActivity(record, null, { status: 'removed' });
  const removedPaths = servicePaths({ record: removed, controller });
  assert.equal(removedPaths.update.code, 'service_removed');
  assert.equal(removedPaths.uninstall.code, 'service_removed');
});

test('a launch-only foundation points at the launch flow instead of inventing a job', async () => {
  const h = ws12Harness();
  const record = h.inventory.list({
    fence: FENCE, launchEvidence: LAUNCH_EVIDENCE, site: LAUNCH_SITE
  }).records[0];
  const paths = servicePaths({ record, controller });
  assert.equal(paths.update.code, 'no_lifecycle_job');
  assert.equal(paths.uninstall.code, 'no_lifecycle_job');
});

test('a data-holding service names the resource an uninstall would destroy', async () => {
  const { record } = await liveZipRecord();
  const forms = clone(record);
  forms.service = 'forms';
  forms.label = 'Contact forms';
  delete forms.uninstall;
  const paths = servicePaths({ record: forms, controller });
  assert.equal(paths.uninstall.destructive, true);
  assert.deepEqual(paths.uninstall.dataAtRisk, ['database']);
  assert.ok(paths.uninstall.gates.some(gate => gate.id === 'data_export_or_acknowledgement'));
  assert.match(paths.uninstall.note, /export/);
});

test('the staged uninstall delegates and refuses anything but a staged review', async () => {
  const h = ws12Harness();
  const provisioned = await provisionFixture(h, {
    jobId: 'ws12-analytics',
    clickKey: 'ws12-click-analytics-1',
    approvalId: 'ab'.repeat(16)
  });
  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });

  await assert.rejects(
    createOperationalActions({ controller: {} }).beginUninstall({
      record,
      input: { jobId: 'ws12-uninstall', clickKey: 'ws12-click-uninstall-1' }
    }),
    error => error.code === 'uninstall_path_not_wired'
  );

  const provisionedRecord = withActivity(record, null, {
    status: 'provisioned',
    liveJobId: null,
    evidence: { ...record.evidence, liveJobId: null }
  });
  await assert.rejects(
    createOperationalActions({ controller }).beginUninstall({
      record: provisionedRecord,
      input: { jobId: 'ws12-uninstall', clickKey: 'ws12-click-uninstall-1' }
    }),
    error => error.code === 'uninstall_requires_verified_live'
  );

  const wrongManifest = createOperationalActions({
    controller: {
      beginUninstall: async () => ({
        manifest: { kind: 'provision', service: 'analytics', fence: { site: { id: FENCE.site.id } } },
        checkpoint: { jobId: 'ws12-bad', decision: 'uninstall', siteId: FENCE.site.id }
      })
    }
  });
  await assert.rejects(
    wrongManifest.beginUninstall({
      record,
      input: { jobId: 'ws12-bad', clickKey: 'ws12-click-bad-1' }
    }),
    error => error.code === 'invalid_staged_manifest'
  );

  const decided = createOperationalActions({
    controller: {
      beginUninstall: async () => ({
        manifest: {
          kind: 'uninstall', service: 'analytics',
          fence: { site: { id: FENCE.site.id } }
        },
        checkpoint: { jobId: 'ws12-bad', decision: 'uninstall', siteId: FENCE.site.id },
        decision: 'approved'
      })
    }
  });
  await assert.rejects(
    decided.beginUninstall({
      record,
      input: { jobId: 'ws12-bad', clickKey: 'ws12-click-bad-1' }
    }),
    error => error.code === 'invalid_staged_uninstall'
  );

  const before = providerWrites(h.lifecycle).length;
  const input = {
    jobId: 'ws12-uninstall',
    clickKey: 'ws12-click-uninstall-1',
    site: h.site,
    baseManifest: provisioned.started.manifest,
    baseApproval: provisioned.reviewed.approvalRequest,
    snapshot: h.snapshot,
    checks: checksFor()
  };
  const staged = await h.actions.beginUninstall({ record, input });

  // A controller that only ran the begin phase hands back a preflight, not a
  // review. The operational path refuses it instead of presenting it as a
  // decision the owner can approve.
  const beginOnly = createOperationalActions({
    controller: {
      beginUninstall: async () => ({
        manifest: staged.manifest,
        checkpoint: { ...staged.checkpoint, nextAction: 'authorize' },
        report: staged.report,
        review: staged.review
      })
    }
  });
  await assert.rejects(
    beginOnly.beginUninstall({ record, input }),
    error => error.code === 'invalid_staged_uninstall'
  );

  assert.equal(staged.kind, 'launch-and-own-staged-uninstall');
  assert.equal(staged.wroteNothing, true);
  assert.equal(staged.checkpoint.phase, 'live');
  assert.equal(staged.checkpoint.nextAction, 'await_approval');
  assert.equal(staged.checkpoint.executionId, null);
  assert.equal(staged.requiresOwnerDecision, true);
  assert.equal(staged.approvalRequest.approvalId, staged.checkpoint.reviewApprovalId);
  assert.match(staged.approvalRequest.approvalDigest, /^[a-f0-9]{64}$/);
  assert.equal(staged.destructive, false);
  assert.equal(providerWrites(h.lifecycle).length, before);
});

test('the staged update stops at a review and never carries a decision', async () => {
  const { h, launch, record } = await liveZipRecord();
  Object.assign(h.controller, createUpdateController(h.lifecycle));

  await assert.rejects(
    createOperationalActions({ controller: {} }).beginUpdate({
      record,
      input: { jobId: 'ws12-update', clickKey: 'ws12-click-update-1' }
    }),
    error => error.code === 'update_path_not_wired'
  );

  // This is the real staged update: the reviewed change over the verified live
  // base, stopping at an approval request the owner still has to decide.
  const baseManifest = launch.manifest;
  const baseApproval = launch.authorization;
  const manifest = updateManifestFor(baseManifest, baseApproval);
  const before = providerWrites(h.lifecycle).length;
  const input = {
    manifest,
    snapshot: makeSnapshot(),
    baseManifest,
    baseApproval,
    currentManifest: baseManifest,
    jobId: 'ws12-update',
    clickKey: 'ws12-click-update-1',
    approvalId: APPROVAL_IDS.updateAlt
  };
  const staged = await h.actions.beginUpdate({ record, input });

  // A controller that already holds an execution (a decision was recorded) is
  // refused: the operational path only offers the review.
  const approved = createOperationalActions({
    controller: {
      beginUpdate: async () => ({
        manifest: staged.manifest,
        checkpoint: {
          ...staged.checkpoint, nextAction: 'none', executionId: 'f'.repeat(32)
        },
        review: staged.review
      })
    }
  });
  await assert.rejects(
    approved.beginUpdate({ record, input }),
    error => error.code === 'invalid_staged_update'
  );

  // A same-site payload for another tenant, another job, or another reviewed
  // manifest is refused before it can be shown as this record's review.
  const otherFence = {
    ...FENCE,
    owner: { ...FENCE.owner, id: 9999, login: 'other-owner' }
  };
  const otherManifest = makeManifest('zip_launch', { fence: otherFence, kind: 'update', base: manifest.base });
  for (const [label, payload, code] of [
    ['another tenant', {
      manifest: otherManifest, checkpoint: staged.checkpoint, review: staged.review
    }, 'staged_fence_mismatch'],
    ['another job', {
      manifest: staged.manifest,
      checkpoint: { ...staged.checkpoint, jobId: 'ws12-other-update' },
      review: staged.review
    }, 'staged_job_mismatch'],
    ['another manifest', {
      manifest: staged.manifest,
      checkpoint: { ...staged.checkpoint, manifestDigest: 'f'.repeat(64) },
      review: staged.review
    }, 'staged_manifest_mismatch'],
    ['another preflight report', {
      manifest: staged.manifest,
      checkpoint: staged.checkpoint,
      report: { digest: 'f'.repeat(64) },
      review: staged.review
    }, 'staged_report_mismatch']
  ]) {
    const swapped = createOperationalActions({
      controller: { beginUpdate: async () => payload }
    });
    await assert.rejects(
      swapped.beginUpdate({ record, input }),
      error => {
        assert.equal(error.code, code, label);
        return true;
      }
    );
  }

  assert.equal(staged.kind, 'launch-and-own-staged-update');
  assert.equal(staged.requiresOwnerDecision, true);
  assert.equal(staged.wroteNothing, true);
  assert.equal(staged.checkpoint.nextAction, 'await_approval');
  assert.equal(staged.checkpoint.executionId, null);
  assert.ok(!('decision' in staged));
  assert.equal(staged.approvalRequest.approvalId, staged.checkpoint.reviewApprovalId);
  assert.deepEqual([...staged.updateTouches], ['files']);
  assert.equal(providerWrites(h.lifecycle).length, before);
});

test('revocation returns only the summarized provider outcome', async () => {
  const { record } = await liveZipRecord();
  const actions = createOperationalActions({
    providerConnections: PROVIDER_CONNECTIONS,
    controller: {
      revokeAccess: async () => ({
        github: 'revoked',
        cloudflare: 'unconfirmed',
        fullyRevoked: false,
        accessToken: 'must-not-escape',
        providerBody: { secret: true }
      })
    }
  });
  const result = await actions.revokeAccess({ record });
  assert.deepEqual(result.statuses, { github: 'revoked', cloudflare: 'unconfirmed' });
  assert.equal(result.fullyRevoked, false);
  assert.equal(result.deletesResources, false);
  assert.ok(!('accessToken' in result));
  assert.ok(!JSON.stringify(result).includes('must-not-escape'));

  await assert.rejects(
    createOperationalActions({
      providerConnections: PROVIDER_CONNECTIONS,
      controller: { revokeAccess: async () => ({ github: 'maybe', cloudflare: 'revoked', fullyRevoked: true }) }
    }).revokeAccess({ record }),
    error => error.code === 'invalid_revocation_result'
  );

  await assert.rejects(
    actions.revokeAccess({ record, providerConnections: [] }),
    error => error.code === 'no_provider_connection'
  );
});
