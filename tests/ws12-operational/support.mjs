// Shared WS12 fixtures.
//
// The lifecycle harness is the WS5 one, unchanged: one engine, one store, one
// gateway, one WS10 fixture adapter over the WS4 mock providers. WS12 adds
// only the inventory/controller wiring and the launch-evidence fixture.
//
// No network, no credential, no secret material.

import {
  APPROVAL_IDS,
  ARTIFACT,
  FENCE,
  NOW,
  RESOURCE_PARAMS,
  clock,
  commit,
  createLifecycleHarness,
  file,
  makeManifest,
  makeSnapshot
} from '../ws5-lifecycle/scenario.mjs';
import {
  GRANTS,
  HOSTNAME,
  LIVE_SITE_ROW,
  checksFor,
  fixtureHarness,
  makeSite,
  providerWrites,
  provisionFixture,
  uninstallFixture
} from '../ws10-catalog/support.mjs';
import {
  createOperationalActions,
  createOperationalInventory
} from '../../onboarding/ws12-operational/index.mjs';
import { createFixtureRegistry } from '../../onboarding/ws10-catalog/index.mjs';
import { manifestDigest } from '../../src/ws2-provisioning/index.mjs';

export {
  APPROVAL_IDS,
  ARTIFACT,
  FENCE,
  GRANTS,
  HOSTNAME,
  LIVE_SITE_ROW,
  NOW,
  RESOURCE_PARAMS,
  checksFor,
  clock,
  commit,
  createLifecycleHarness,
  createFixtureRegistry,
  file,
  fixtureHarness,
  makeManifest,
  makeSite,
  makeSnapshot,
  providerWrites,
  provisionFixture,
  uninstallFixture
};

// The discovered site record and the stored launch row WS6 already reads. The
// inventory runs them through `verifiedLaunchEvidence`, so a launch-only
// foundation is bound to this owner, account, site, repository, project and
// production commit.
export const LAUNCH_SITE = LIVE_SITE_ROW;
export const LAUNCH_COMMIT = 'b'.repeat(40);
export const LAUNCH_HREF = 'https://esp-willow-studio-site.pages.dev';
export const LAUNCH_EVIDENCE = Object.freeze({
  ...LIVE_SITE_ROW,
  expectedCommitSha: LAUNCH_COMMIT,
  verifiedAt: NOW
});

// The signed-in owner's provider connections, the input revocation uses.
export const PROVIDER_CONNECTIONS = Object.freeze(['github', 'cloudflare']);

/**
 * Rewrite a stored checkpoint's recorded second so a test can force the
 * second-resolution tie the inventory has to order without the job id.
 */
export function retime(store, jobId, at) {
  const checkpoint = store.readJob(jobId);
  if (!checkpoint) throw new Error('no such job: ' + jobId);
  store.saveJob({
    ...checkpoint,
    issuedAt: at,
    updatedAt: at,
    expiresAt: at + 3600
  }, { expected: checkpoint });
}

/** The shared WS5 lifecycle plus the WS10 fixture adapter and WS12 wiring. */
export function ws12Harness({ lifecycle = createLifecycleHarness({}) } = {}) {
  const fixture = fixtureHarness({ harness: lifecycle });
  const controller = {
    ...createUninstallController({ adapter: fixture.adapter, lifecycle: fixture.lifecycle }),
    revokeAccess: async () => ({
      github: 'revoked', cloudflare: 'revoked', fullyRevoked: true
    })
  };
  const inventory = createOperationalInventory({
    registry: fixture.registry,
    store: lifecycle.store,
    controller,
    now: lifecycle.now,
    providerConnections: PROVIDER_CONNECTIONS
  });
  const actions = createOperationalActions({
    controller,
    providerConnections: PROVIDER_CONNECTIONS
  });
  return {
    ...fixture,
    lifecycle,
    controller,
    inventory,
    actions
  };
}

/**
 * Stage an update through the shared WS5 manager. This is the test wiring the
 * hosted controller implements: begin + review with both safe-update gates,
 * stopping before any owner decision.
 */
export function createUpdateController(lifecycle) {
  return {
    async beginUpdate({
      manifest, snapshot, baseManifest, baseApproval, currentManifest,
      jobId, clickKey, approvalId
    }) {
      const begun = await lifecycle.manager.beginActivation({
        jobId, manifest, snapshot, clickKey
      });
      const consent = await lifecycle.consentFor(manifest);
      const reviewed = await lifecycle.manager.reviewJob({
        jobId,
        manifest,
        preflight: begun.report,
        approvalId,
        consent,
        baseManifest,
        baseApproval,
        currentManifest
      });
      const result = reviewed.result;
      return {
        manifest,
        checkpoint: result.checkpoint,
        report: begun.report,
        review: { ...result, reviewDigest: result.bundle?.reviewDigest ?? null },
        updateTouches: reviewed.updateTouches ?? []
      };
    }
  };
}

/**
 * Stage an uninstall review through the shared WS5 manager and the WS10 fixture
 * adapter: begin + review, stopping before any owner decision. This is the test
 * wiring the hosted controller implements for the removal path.
 */
export function createUninstallController({ adapter, lifecycle }) {
  return {
    async beginUninstall({
      jobId, clickKey, site, baseManifest, baseApproval, snapshot, checks, dispositions,
      approvalId = APPROVAL_IDS.uninstall
    }) {
      const begun = await adapter.beginUninstall({
        jobId, clickKey, site, baseManifest, baseApproval, snapshot, checks, dispositions
      });
      const consent = await lifecycle.consentFor(begun.manifest);
      const review = await adapter.review({
        jobId,
        manifest: begun.manifest,
        preflight: begun.report,
        approvalId,
        consent,
        baseManifest: begun.baseManifest,
        baseApproval,
        expected: lifecycle.expected()
      });
      return {
        manifest: begun.manifest,
        checkpoint: review.checkpoint,
        report: begun.report,
        site: begun.site ?? null,
        baseManifest: begun.baseManifest,
        exportObligation: review.exportObligation ?? begun.exportObligation ?? null,
        review
      };
    }
  };
}

/** Run the existing platform path for the foundation, not the WS10 adapter. */
export async function provisionZipLaunch(lifecycle, {
  jobId = 'ws12-zip-launch',
  clickKey = 'ws12-click-zip-launch',
  approvalId = APPROVAL_IDS.update,
  manifest = makeManifest('zip_launch'),
  snapshot = makeSnapshot()
} = {}) {
  const begin = await lifecycle.manager.beginActivation({
    jobId, manifest, snapshot, clickKey
  });
  const consent = await lifecycle.consentFor(manifest);
  const review = await lifecycle.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId, consent
  });
  const authorized = await lifecycle.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: lifecycle.expected()
  });
  const ran = await lifecycle.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: lifecycle.expected()
  });
  const verified = await lifecycle.manager.verifyJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest
  });
  return {
    manifest,
    begin,
    review,
    authorization: review.result.approvalRequest,
    authorized,
    ran,
    verified
  };
}

export function updateManifestFor(baseManifest, baseApproval, {
  artifactDigest = 'b'.repeat(64),
  title = 'Update Willow Studio'
} = {}) {
  return makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(baseManifest),
      artifactDigest: ARTIFACT.digest,
      approvalDigest: baseApproval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...ARTIFACT, digest: artifactDigest },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit(title, [file('public/index.html', '9')])
    }
  });
}

/** Continue a staged update through the shared lifecycle after the owner decides. */
export async function completeStagedUpdate(lifecycle, staged, {
  baseManifest, baseApproval
} = {}) {
  const consent = await lifecycle.consentFor(staged.manifest);
  const authorized = await lifecycle.manager.authorizeJob({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: staged.approvalRequest,
    consent,
    expected: lifecycle.expected(),
    baseManifest,
    baseApproval,
    currentManifest: baseManifest
  });
  const ran = await lifecycle.manager.runJob({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: staged.approvalRequest,
    execution: authorized.result.execution,
    expected: lifecycle.expected(),
    baseManifest,
    baseApproval,
    currentManifest: baseManifest
  });
  const verified = await lifecycle.manager.verifyJob({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: staged.approvalRequest,
    baseManifest,
    baseApproval,
    currentManifest: baseManifest
  });
  return { authorized: authorized.result, ran, verified };
}

/** Continue a staged uninstall through the fixture adapter's reviewed decision. */
export async function completeStagedUninstall(harness, staged, {
  baseManifest, baseApproval
} = {}) {
  const consent = await harness.lifecycle.consentFor(staged.manifest);
  const review = staged.review;
  const decision = await harness.adapter.recordOwnerDecision({
    jobId: staged.jobId,
    manifest: staged.manifest,
    reviewDigest: review.reviewDigest,
    decision: 'approved',
    authContext: harness.ownerSession
  });
  const authorized = await harness.adapter.authorize({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: review.approvalRequest,
    decisionId: decision.decisionId,
    authContext: harness.ownerSession,
    consent,
    baseManifest,
    baseApproval,
    expected: harness.expected()
  });
  const ran = await harness.adapter.apply({
    jobId: staged.jobId,
    manifest: staged.manifest,
    preflight: staged.report,
    approval: review.approvalRequest,
    execution: authorized.execution,
    baseManifest,
    baseApproval,
    expected: harness.expected()
  });
  return { consent, review, decision, authorized, ran };
}
