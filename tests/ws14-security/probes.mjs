// WS14 — independent probes.
//
// Each probe drives the real production modules (WS2 contract, WS3 security
// contract, WS4 engine, WS5 lifecycle) over the harness in `support.mjs`, then
// reports one structured result for the review. Probes assert the exact
// refusal code, phase and write count; a mismatch fails the probe instead of
// being smoothed into a pass.

import {
  assertManifestSafe,
  createServiceManifest,
  digestOf,
  getService,
  manifestDigest,
  resourceIdentity
} from '../../src/ws2-provisioning/index.mjs';
import { createProvisioningEngine, createProviderRegistry } from '../../onboarding/ws4-orchestration/index.mjs';
import { refuseUploadedManifest } from '../../onboarding/ws10-catalog/index.mjs';
import { summarizeJob } from '../../onboarding/ws12-operational/index.mjs';
import { buildRedirectsAdapterReview } from '../../onboarding/ws8-existing/review.mjs';
import { verifyExistingLiveEvidence } from '../../onboarding/ws8-existing/evidence.mjs';
import { inspectChatbotRuntime } from '../../assistant/chatbot/isolation.mjs';
import {
  CATEGORY_BY_ID,
  assertReviewPassed,
  buildSecurityReview,
  probeResult
} from '../../onboarding/ws14-security/index.mjs';
import {
  BUNDLED_ONBOARDING_LIBRARIES,
  CHATBOT_CUSTOMER_ORIGIN,
  CUSTOMER_RUNTIME_ENTRIES,
  OTHER_FENCE,
  QUOTA_EXHAUSTED_USAGE,
  applyCounts,
  authorizeProvision,
  centralHosts,
  createHarness,
  customerRuntimeSources,
  exerciseCustomerChatbotWorker,
  exerciseCustomerFormWorker,
  inspectCustomerRuntime,
  makeFence,
  makeManifest,
  provisionLive,
  refusalOf,
  runProvision,
  startProvision,
  verifyProvision
} from './support.mjs';

export class ProbeMismatch extends Error {
  constructor(expected, observed) {
    super('expected ' + expected + ', observed ' + observed);
    this.name = 'ProbeMismatch';
    this.expected = expected;
    this.observed = observed;
  }
}

export function must(condition, expected, observed) {
  if (!condition) throw new ProbeMismatch(expected, observed);
}

const requirementOf = category => CATEGORY_BY_ID[category].requirement;

const refusal = (code, at) => ({ kind: 'refusal', code, at });
const status = (name, value) => ({ kind: 'status', name, value });
const count = (name, value) => ({ kind: 'count', name, value });
const check = (name, ok) => ({ kind: 'check', name, ok });

function pass(id, category, evidence, note) {
  return probeResult({
    id, category, requirement: requirementOf(category), status: 'pass', evidence,
    ...(note ? { note } : {})
  });
}

// A forced-green scan for the review-library self-checks, so they test coverage
// logic rather than inheriting whatever the live scan found.
function greenScan(scan) {
  return {
    ...scan,
    ok: true,
    problems: [],
    checks: scan.checks.map(item => ({ ...item, ok: true }))
  };
}

export function failedProbe(probe, error) {
  const observed = error instanceof ProbeMismatch
    ? error.message
    : 'probe could not run (' + (error?.code ?? 'unexpected_error') + ')';
  return probeResult({
    id: probe.id,
    category: probe.category,
    requirement: requirementOf(probe.category),
    status: error instanceof ProbeMismatch ? 'fail' : 'blocked',
    evidence: [{ kind: 'note', text: observed.slice(0, 200) }]
  });
}

async function expectRefusal(operation, code, at) {
  const outcome = await refusalOf(operation);
  if (!outcome.refused) throw new ProbeMismatch(code, 'no refusal');
  if (outcome.code !== code) throw new ProbeMismatch(code, outcome.code);
  return refusal(code, at);
}

function writeCount(harness) {
  return count('provider.writes', harness.totalWriteCount());
}

// A fetch trap for the customer runtime probes: it answers only the Turnstile
// Siteverify call and records every host. A Launch & Own host (or anything
// unexpected) is refused, so a runtime that phoned home could not pass.
function runtimeFetchTrap({ hostname = 'willow.example' } = {}) {
  const central = centralHosts();
  const calls = [];
  const isCentral = host => central.roots.some(root => host === root || host.endsWith('.' + root));
  const trap = async (url, init) => {
    const href = typeof url === 'string' ? url : (url?.url ?? String(url));
    const host = new URL(href).hostname.toLowerCase();
    calls.push(host);
    if (isCentral(host)) throw new Error('WS14 refused a central host call');
    if (host === 'challenges.cloudflare.com') {
      if (init?.method !== 'POST') throw new Error('WS14 unexpected Siteverify method');
      return Response.json({ success: true, hostname });
    }
    throw new Error('WS14 refused an unexpected outbound host');
  };
  trap.calls = calls;
  trap.centralCalls = () => calls.filter(isCentral);
  return trap;
}

// --------------------------------------------------------------------- probes

export const PROBES = Object.freeze([
  // ----------------------------------------------------------- wrong tenant
  {
    id: 'tenant.foreign-fence-review',
    category: 'wrong_tenant',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const foreign = makeManifest('analytics', { fence: OTHER_FENCE });
      const refused = await expectRefusal(
        () => h.manager.reviewJob({
          jobId: start.jobId, manifest: foreign, preflight: start.preflight,
          approvalId: 'ba'.repeat(16), consent: h.consent(foreign)
        }),
        'checkpoint_binding_mismatch', 'review'
      );
      return pass('tenant.foreign-fence-review', 'wrong_tenant', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'tenant.other-account-evidence',
    category: 'wrong_tenant',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      h.state.accountId = OTHER_FENCE.account.accountId;
      const refused = await expectRefusal(
        () => runProvision(h, start, authorized), 'tenant_account_mismatch', 'run');
      return pass('tenant.other-account-evidence', 'wrong_tenant', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        status('job.nextAction', h.store.readJob(start.jobId).nextAction),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'tenant.other-owner-evidence',
    category: 'wrong_tenant',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      h.state.ownerId = OTHER_FENCE.owner.id;
      h.state.ownerLogin = OTHER_FENCE.owner.login;
      const refused = await expectRefusal(
        () => runProvision(h, start, authorized), 'tenant_owner_mismatch', 'run');
      return pass('tenant.other-owner-evidence', 'wrong_tenant', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'tenant.foreign-approval-envelope',
    category: 'wrong_tenant',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const foreignManifest = makeManifest('analytics', { fence: OTHER_FENCE });
      const foreignConsent = h.consent(foreignManifest);
      const refused = await expectRefusal(
        () => h.manager.authorizeJob({
          jobId: start.jobId, manifest: foreignManifest, preflight: start.preflight,
          approval: { approvalId: 'ee'.repeat(16), approvalDigest: 'e'.repeat(64) },
          consent: foreignConsent, expected: h.expected()
        }),
        'checkpoint_binding_mismatch', 'authorize'
      );
      return pass('tenant.foreign-approval-envelope', 'wrong_tenant', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },

  // ---------------------------------------------------------- stale approval
  {
    id: 'approval.expired',
    category: 'stale_approval',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      h.advance(700);
      const refused = await expectRefusal(
        () => authorizeProvision(h, start), 'approval_expired', 'authorize');
      return pass('approval.expired', 'stale_approval', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'approval.superseded-review',
    category: 'stale_approval',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const superseding = await h.manager.reviewJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approvalId: 'ef'.repeat(16), consent: start.consent
      });
      must(superseding.status === 'applied', 'review applied', superseding.status);
      const replaced = superseding.result.approvalRequest.approvalDigest !==
        start.approval.approvalDigest;
      must(replaced, 'approval replaced', 'same digest');
      const refused = await expectRefusal(
        () => authorizeProvision(h, start), 'review_binding_mismatch', 'authorize');
      return pass('approval.superseded-review', 'stale_approval', [
        refused,
        check('approval.replaced', replaced),
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'approval.consumed-by-second-job',
    category: 'stale_approval',
    async run() {
      const h = createHarness();
      const first = await startProvision(h, 'analytics');
      await authorizeProvision(h, first);
      const second = await startProvision(h, 'redirects', {
        jobId: 'ws14-job-redirects-two',
        approvalId: first.approval.approvalId
      });
      const refused = await expectRefusal(
        () => authorizeProvision(h, second), 'approval_consumed', 'authorize-second-job');
      // Read the store rather than asserting the expected number: the evidence
      // must be an observation, not a restatement of the requirement.
      const executions = h.store.snapshot().executions.length;
      const consumed = h.store.consumedApprovals().length;
      must(executions === 1, 'one execution recorded', String(executions));
      must(consumed === 1, 'one consumed approval', String(consumed));
      return pass('approval.consumed-by-second-job', 'stale_approval', [
        refused,
        status('second_job.phase', h.store.readJob(second.jobId).phase),
        count('executions', executions),
        count('approvals.consumed', consumed)
      ]);
    }
  },
  {
    id: 'approval.replayed-after-execution',
    category: 'stale_approval',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const writesBefore = h.totalWriteCount();
      const refused = await expectRefusal(
        () => h.engine.authorizeJob({
          jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
          approval: start.approval, consent: start.consent, expected: h.expected()
        }),
        'phase_mismatch', 'engine-authorize'
      );
      must(h.totalWriteCount() === writesBefore, 'no new writes',
        String(h.totalWriteCount() - writesBefore));
      return pass('approval.replayed-after-execution', 'stale_approval', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        count('provider.writes', h.totalWriteCount())
      ]);
    }
  },

  // ----------------------------------------------------------- revoked scopes
  {
    id: 'scope.grant-scope-missing',
    category: 'revoked_scopes',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      h.revokeScope('d1.write');
      const refused = await expectRefusal(
        () => runProvision(h, start, authorized), 'grant_scope_missing', 'run');
      return pass('scope.grant-scope-missing', 'revoked_scopes', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        status('job.nextAction', h.store.readJob(start.jobId).nextAction),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'scope.grant-expired',
    category: 'revoked_scopes',
    async run() {
      const h = createHarness({ session: { grantExpiresAt: 1_759_000_000 } });
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      const refused = await expectRefusal(
        () => runProvision(h, start, authorized), 'grant_expired', 'run');
      return pass('scope.grant-expired', 'revoked_scopes', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'scope.provider-disconnected',
    category: 'revoked_scopes',
    async run() {
      const h = createHarness({ session: { cloudflareConnected: false } });
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      const refused = await expectRefusal(
        () => runProvision(h, start, authorized), 'grant_not_connected', 'run');
      return pass('scope.provider-disconnected', 'revoked_scopes', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'scope.session-rekeyed',
    category: 'revoked_scopes',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      h.state.authorizationEpoch += 1;
      const refused = await expectRefusal(
        () => runProvision(h, start, authorized), 'authorization_binding_mismatch', 'run');
      return pass('scope.session-rekeyed', 'revoked_scopes', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        writeCount(h)
      ]);
    }
  },

  // --------------------------------------------------------- duplicate clicks
  {
    id: 'clicks.same-idempotency-key',
    category: 'duplicate_clicks',
    async run() {
      const h = createHarness();
      const manifest = makeManifest('analytics');
      const snapshot = h.snapshot({ serviceId: 'analytics' });
      const first = await h.manager.beginActivation({
        jobId: 'ws14-clicks-same-a', manifest, snapshot, clickKey: 'click-same-00000001'
      });
      const second = await h.manager.beginActivation({
        jobId: 'ws14-clicks-same-b', manifest, snapshot, clickKey: 'click-same-00000001'
      });
      must(first.status === 'created', 'created', first.status);
      must(second.status === 'existing', 'existing', second.status);
      must(second.checkpoint.jobId === first.checkpoint.jobId, 'same job',
        'different job');
      return pass('clicks.same-idempotency-key', 'duplicate_clicks', [
        status('first', first.status),
        status('second', second.status),
        count('jobs', h.store.snapshot().jobs.length)
      ]);
    }
  },
  {
    id: 'clicks.concurrent-different-keys',
    category: 'duplicate_clicks',
    async run() {
      const h = createHarness();
      const manifest = makeManifest('analytics');
      const snapshot = h.snapshot({ serviceId: 'analytics' });
      const settled = await Promise.allSettled([
        h.manager.beginActivation({
          jobId: 'ws14-clicks-race-a', manifest, snapshot, clickKey: 'click-race-00000001'
        }),
        h.manager.beginActivation({
          jobId: 'ws14-clicks-race-b', manifest, snapshot, clickKey: 'click-race-00000002'
        })
      ]);
      const statuses = settled.map(item =>
        item.status === 'fulfilled' ? item.value.status : item.reason.code);
      must(statuses.includes('created') && statuses.includes('activation_active'),
        'created and activation_active', statuses.join('+'));
      must(h.store.snapshot().jobs.length === 1, 'one job',
        String(h.store.snapshot().jobs.length));
      return pass('clicks.concurrent-different-keys', 'duplicate_clicks', [
        check('one_job', h.store.snapshot().jobs.length === 1),
        count('jobs', h.store.snapshot().jobs.length),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'clicks.duplicate-authorize',
    category: 'duplicate_clicks',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      await authorizeProvision(h, start);
      const again = await h.manager.authorizeJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approval: start.approval, consent: start.consent, expected: h.expected()
      });
      must(again.status === 'duplicate', 'duplicate', again.status);
      must(again.code === 'authorize_duplicate', 'authorize_duplicate', again.code);
      const executions = h.store.snapshot().executions.length;
      must(executions === 1, 'one execution recorded', String(executions));
      return pass('clicks.duplicate-authorize', 'duplicate_clicks', [
        status('second_authorize', again.status),
        status('second_authorize.code', again.code),
        count('executions', executions),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'clicks.duplicate-apply',
    category: 'duplicate_clicks',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const writesAfterFirst = h.totalWriteCount();
      const again = await h.manager.runJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approval: start.approval, execution: authorized.result.execution,
        expected: h.expected()
      });
      must(again.status === 'duplicate', 'duplicate', again.status);
      must(again.code === 'apply_duplicate', 'apply_duplicate', again.code);
      must(h.totalWriteCount() === writesAfterFirst, 'no second write',
        String(h.totalWriteCount() - writesAfterFirst));
      return pass('clicks.duplicate-apply', 'duplicate_clicks', [
        status('second_apply', again.status),
        status('second_apply.code', again.code),
        count('provider.writes', h.totalWriteCount())
      ]);
    }
  },
  {
    id: 'clicks.add-after-live',
    category: 'duplicate_clicks',
    async run() {
      const h = createHarness();
      await provisionLive(h, 'analytics');
      const refused = await expectRefusal(
        () => h.manager.beginActivation({
          jobId: 'ws14-clicks-live-a', manifest: makeManifest('analytics'),
          snapshot: h.snapshot({ serviceId: 'analytics' }), clickKey: 'click-live-00000001'
        }),
        'activation_live', 'add');
      return pass('clicks.add-after-live', 'duplicate_clicks', [
        refused,
        count('jobs', h.store.snapshot().jobs.length)
      ]);
    }
  },

  // ------------------------------------------------------ interrupted run
  {
    id: 'interruption.dropped-response',
    category: 'interrupted_execution',
    async run() {
      const h = createHarness({
        script: { github: { 'github.repository.create': ['throw', 'applied'] } }
      });
      const start = await startProvision(h, 'zip_launch');
      const authorized = await authorizeProvision(h, start);
      const interrupted = await runProvision(h, start, authorized);
      must(interrupted.result.blocked === 'reconciling', 'reconciling blocked',
        String(interrupted.result.blocked));
      must(h.store.readJob(start.jobId).phase === 'reconciling', 'reconciling',
        h.store.readJob(start.jobId).phase);
      const reconciled = await h.manager.reconcileJob({
        jobId: start.jobId, manifest: start.manifest,
        preflight: start.preflight, approval: start.approval
      });
      must(reconciled.result.resolved.includes('repository'), 'resolved repository',
        JSON.stringify(reconciled.result.unresolved));
      const resumed = await h.manager.resumeJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approval: start.approval, execution: authorized.result.execution,
        expected: h.expected()
      });
      must(resumed.result.checkpoint.phase === 'pending_deployment',
        'pending_deployment', resumed.result.checkpoint.phase);
      const verified = await verifyProvision(h, start);
      must(verified.result.verified === true, 'verified live', verified.result.code);
      // The dropped attempt applied nothing, so resume must apply the repository
      // exactly twice (the dropped call and its retry) and every other resource
      // exactly once. A resume that re-dispatched completed steps would show up
      // here even though the mock answers a repeat apply with `reused`.
      const applies = applyCounts(h);
      must(applies.repository === 2, 'repository applied twice', String(applies.repository));
      for (const key of ['files', 'pages_project', 'analytics_site']) {
        must(applies[key] === 1, key + ' applied once', String(applies[key]));
      }
      return pass('interruption.dropped-response', 'interrupted_execution', [
        status('after_run', 'reconciling'),
        status('after_resume', resumed.result.checkpoint.phase),
        check('verified_live', verified.result.verified === true),
        count('repository.applies', applies.repository),
        count('completed_resources.applies', applies.files + applies.pages_project +
          applies.analytics_site),
        count('provider.writes', h.totalWriteCount())
      ]);
    }
  },
  {
    id: 'interruption.committed-lost-response',
    category: 'interrupted_execution',
    async run() {
      const h = createHarness({
        script: { github: { 'github.repository.create': ['unknown_applied'] } }
      });
      const start = await startProvision(h, 'zip_launch');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const reconciled = await h.manager.reconcileJob({
        jobId: start.jobId, manifest: start.manifest,
        preflight: start.preflight, approval: start.approval
      });
      must(reconciled.result.resolved.includes('repository'), 'resolved repository',
        JSON.stringify(reconciled.result.unresolved));
      await h.manager.resumeJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approval: start.approval, execution: authorized.result.execution,
        expected: h.expected()
      });
      const repositoryApplies = h.github.calls.filter(call =>
        call.method === 'apply' && call.resourceKey === 'repository').length;
      must(repositoryApplies === 1, 'one repository apply', String(repositoryApplies));
      const verified = await verifyProvision(h, start);
      must(verified.result.verified === true, 'verified live', verified.result.code);
      return pass('interruption.committed-lost-response', 'interrupted_execution', [
        status('reconcile', 'resolved'),
        count('repository.applies', repositoryApplies),
        check('verified_live', verified.result.verified === true)
      ]);
    }
  },
  {
    id: 'interruption.process-restart',
    category: 'interrupted_execution',
    async run() {
      const h = createHarness({
        script: { github: { 'github.repository.create': ['throw', 'applied'] } }
      });
      const start = await startProvision(h, 'zip_launch');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      // A restarted process keeps only the durable store, registry, evidence
      // reader and clock. The in-process lifecycle ledger is gone.
      const restarted = createProvisioningEngine({
        registry: h.registry,
        store: h.store,
        now: h.now,
        collectEvidence: h.collectEvidence,
        readAttemptEvidence: ({ context, receipt }) => {
          const provider = h.providers[context.identity.provider];
          const record = provider.recordFor(context.identity.idempotencyKey);
          return {
            settled: provider.state.has(context.identity.idempotencyKey) ||
              provider.calls.some(call => call.method !== 'observe' &&
                call.idempotencyKey === context.identity.idempotencyKey),
            attemptId: receipt.receiptId,
            approvalDigest: receipt.approvalDigest,
            idempotencyKey: context.identity.idempotencyKey,
            providerResourceId: record?.resourceId,
            outputDigest: record?.outputDigest
          };
        }
      });
      await restarted.reconcileJob({
        jobId: start.jobId, manifest: start.manifest,
        preflight: start.preflight, approval: start.approval
      });
      const resumed = await restarted.resumeJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approval: start.approval, execution: authorized.result.execution,
        expected: h.expected()
      });
      must(resumed.checkpoint.phase === 'pending_deployment',
        'pending_deployment', resumed.checkpoint.phase);
      const verified = await restarted.verifyJob({
        jobId: start.jobId, manifest: start.manifest,
        preflight: start.preflight, approval: start.approval
      });
      must(verified.verified === true, 'verified live', verified.code);
      const applies = applyCounts(h);
      must(applies.repository === 2, 'repository applied twice', String(applies.repository));
      for (const key of ['files', 'pages_project', 'analytics_site']) {
        must(applies[key] === 1, key + ' applied once', String(applies[key]));
      }
      return pass('interruption.process-restart', 'interrupted_execution', [
        status('after_restart_resume', resumed.checkpoint.phase),
        check('verified_live', verified.verified === true),
        count('repository.applies', applies.repository),
        count('completed_resources.applies', applies.files + applies.pages_project +
          applies.analytics_site),
        count('provider.writes', h.totalWriteCount())
      ]);
    }
  },

  // -------------------------------------------------- provider partial success
  {
    id: 'partial.non-retryable-failure',
    category: 'provider_partial_success',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.d1.schema.apply': [{ code: 'quota_exhausted', retryable: false }]
        } }
      });
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      const run = await runProvision(h, start, authorized);
      must(run.result.checkpoint.phase === 'failed', 'failed',
        run.result.checkpoint.phase);
      must(run.result.checkpoint.lastCode === 'quota_exhausted', 'quota_exhausted',
        run.result.checkpoint.lastCode);
      must(h.store.readJob(start.jobId).phase !== 'live', 'not live', 'live');
      // The forms run applies turnstile_widget then database before the schema
      // step fails. Those earlier resources must really have been applied, and
      // nothing after the failure may run.
      const applies = applyCounts(h);
      must(applies.turnstile_widget === 1, 'turnstile_widget applied',
        String(applies.turnstile_widget));
      must(applies.database === 1, 'database applied', String(applies.database));
      must(applies.schema === 1, 'schema attempted once', String(applies.schema));
      must(!applies.worker, 'worker not applied', String(applies.worker));
      must(!applies.site_connection, 'site connection not applied',
        String(applies.site_connection));
      return pass('partial.non-retryable-failure', 'provider_partial_success', [
        status('job.phase', run.result.checkpoint.phase),
        status('job.lastCode', run.result.checkpoint.lastCode),
        status('job.nextAction', run.result.checkpoint.nextAction),
        check('earlier_resources_applied', applies.turnstile_widget === 1 && applies.database === 1),
        count('earlier_resources.applies', applies.turnstile_widget + applies.database),
        count('later_resources.applies', (applies.worker ?? 0) + (applies.site_connection ?? 0)),
        count('provider.writes', h.totalWriteCount())
      ]);
    }
  },
  {
    id: 'partial.retryable-then-complete',
    category: 'provider_partial_success',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.d1.schema.apply': [{ code: 'provider_busy', retryable: true }, 'applied']
        } }
      });
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      const run = await runProvision(h, start, authorized);
      must(run.result.checkpoint.phase === 'failed', 'failed',
        run.result.checkpoint.phase);
      must(run.result.checkpoint.nextAction === 'resume', 'resume',
        run.result.checkpoint.nextAction);
      const resumed = await h.manager.resumeJob({
        jobId: start.jobId, manifest: start.manifest, preflight: start.preflight,
        approval: start.approval, execution: authorized.result.execution,
        expected: h.expected()
      });
      must(resumed.result.checkpoint.phase === 'pending_deployment',
        'pending_deployment', resumed.result.checkpoint.phase);
      const verified = await verifyProvision(h, start);
      must(verified.result.verified === true, 'verified live', verified.result.code);
      // Every resource completed before the retryable failure is applied exactly
      // once across the first run and the resume; only the failed schema step is
      // retried, so it is applied twice (failed attempt + retry).
      const applies = applyCounts(h);
      must(applies.schema === 2, 'schema retried once', String(applies.schema));
      for (const key of ['turnstile_widget', 'database', 'worker', 'site_connection']) {
        must(applies[key] === 1, key + ' applied once', String(applies[key]));
      }
      return pass('partial.retryable-then-complete', 'provider_partial_success', [
        status('first_attempt', 'failed'),
        status('after_resume', resumed.result.checkpoint.phase),
        check('verified_live', verified.result.verified === true),
        count('schema.applies', applies.schema),
        count('completed_resources.applies', applies.turnstile_widget + applies.database +
          applies.worker + applies.site_connection)
      ]);
    }
  },

  // ---------------------------------------------------------- quota exhaustion
  {
    id: 'quota.plan-limit-blocked',
    category: 'quota_exhaustion',
    async run() {
      const h = createHarness({ usage: QUOTA_EXHAUSTED_USAGE });
      const start = await startProvision(h, 'forms');
      const cost = start.consent.reviews.cost;
      must(cost.status === 'over_limit', 'over_limit', cost.status);
      const refused = await expectRefusal(
        () => authorizeProvision(h, start), 'cost_review_not_ready', 'authorize');
      return pass('quota.plan-limit-blocked', 'quota_exhaustion', [
        refused,
        status('cost.review', cost.status),
        check('plan_limit_finding', cost.findings.some(finding =>
          finding.code === 'plan_limit_exceeded')),
        writeCount(h)
      ]);
    }
  },
  {
    id: 'quota.provider-failure-honest',
    category: 'quota_exhaustion',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.analytics.site.register': [
            { code: 'provider_quota_exhausted', retryable: false }
          ]
        } }
      });
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      const run = await runProvision(h, start, authorized);
      must(run.result.checkpoint.phase === 'failed', 'failed',
        run.result.checkpoint.phase);
      must(run.result.checkpoint.lastCode === 'provider_quota_exhausted',
        'provider_quota_exhausted', run.result.checkpoint.lastCode);
      must(run.result.checkpoint.nextAction === 'owner_decision',
        'owner_decision', run.result.checkpoint.nextAction);
      return pass('quota.provider-failure-honest', 'quota_exhaustion', [
        status('job.phase', run.result.checkpoint.phase),
        status('job.lastCode', run.result.checkpoint.lastCode),
        status('job.nextAction', run.result.checkpoint.nextAction)
      ]);
    }
  },

  // ----------------------------------------------------------- rollback safety
  {
    id: 'rollback.deletes-only-created',
    category: 'rollback_safety',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.d1.schema.apply': [{ code: 'quota_exhausted', retryable: false }]
        } }
      });
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const prepared = await h.manager.prepareRollback({
        jobId: start.jobId, manifest: start.manifest, approval: start.approval,
        snapshot: h.snapshot({ serviceId: 'forms' }),
        rollbackJobId: 'ws14-rollback-forms', approvalId: 'ac'.repeat(16)
      });
      const deletions = prepared.rollbackPlan.deletions.map(entry => entry.resourceKey).sort();
      must(deletions.join(',') === 'database,turnstile_widget', 'created resources only',
        deletions.join(','));
      const consent = h.consent(prepared.rollbackManifest);
      const rollbackAuth = await h.manager.authorizeRollback({
        jobId: prepared.rollbackJobId, manifest: prepared.rollbackManifest,
        preflight: prepared.preflight, approval: prepared.approvalRequest, consent,
        expected: h.expected(), baseManifest: start.manifest, baseApproval: start.approval
      });
      const rolled = await h.manager.runRollback({
        jobId: prepared.rollbackJobId, manifest: prepared.rollbackManifest,
        preflight: prepared.preflight, approval: prepared.approvalRequest,
        execution: rollbackAuth.execution, expected: h.expected(),
        baseManifest: start.manifest, baseApproval: start.approval,
        sourceJobId: start.jobId
      });
      must(rolled.checkpoint.phase === 'uninstalled', 'uninstalled',
        rolled.checkpoint.phase);
      const source = h.store.readJob(start.jobId);
      must(source.lastCode === 'rolled_back', 'rolled_back', source.lastCode);
      must(source.nextAction === 'none', 'none', source.nextAction);
      return pass('rollback.deletes-only-created', 'rollback_safety', [
        status('rollback.phase', rolled.checkpoint.phase),
        status('source.lastCode', source.lastCode),
        count('rollback.removes', h.cloudflare.removeCount()),
        count('deletions.planned', deletions.length)
      ]);
    }
  },
  {
    id: 'rollback.retains-customer-modified',
    category: 'rollback_safety',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.d1.schema.apply': [{ code: 'quota_exhausted', retryable: false }]
        } }
      });
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const databaseKey = [...h.cloudflare.state.keys()].find(key =>
        h.cloudflare.state.get(key).resourceKey === 'database');
      h.cloudflare.state.get(databaseKey).revision = 'customer-revision';
      const prepared = await h.manager.prepareRollback({
        jobId: start.jobId, manifest: start.manifest, approval: start.approval,
        snapshot: h.snapshot({ serviceId: 'forms' }),
        rollbackJobId: 'ws14-rollback-forms', approvalId: 'ad'.repeat(16)
      });
      const deletions = prepared.rollbackPlan.deletions.map(entry => entry.resourceKey);
      const retained = prepared.rollbackPlan.retained.map(entry => entry.reasonCode);
      must(!deletions.includes('database'), 'database retained', deletions.join(','));
      must(retained.includes('modified_after_run'), 'modified_after_run',
        retained.join(','));
      return pass('rollback.retains-customer-modified', 'rollback_safety', [
        count('deletions', deletions.length),
        status('database.disposition', 'retain'),
        status('database.reason', 'modified_after_run')
      ]);
    }
  },
  {
    id: 'rollback.retains-pre-existing',
    category: 'rollback_safety',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.d1.schema.apply': [{ code: 'quota_exhausted', retryable: false }]
        } }
      });
      const manifest = makeManifest('forms', { fence: h.fence });
      const descriptor = getService('forms').resources.find(resource => resource.key === 'database');
      const entry = manifest.resources.find(resource => resource.key === 'database');
      const identity = resourceIdentity({
        fence: h.fence, serviceId: 'forms', descriptor, params: entry.params
      });
      // The database existed at the provider before this run: applying reports
      // `reused`, so the rollback must never delete it.
      h.cloudflare.state.set(identity.idempotencyKey, {
        resourceKey: 'database',
        resourceName: identity.providerName,
        resourceId: 'preexisting-database',
        outputDigest: digestOf(entry.params),
        revision: 'pre-existing-revision',
        deleted: false
      });
      const start = await startProvision(h, 'forms', { manifest });
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const prepared = await h.manager.prepareRollback({
        jobId: start.jobId, manifest: start.manifest, approval: start.approval,
        snapshot: h.snapshot({ serviceId: 'forms' }),
        rollbackJobId: 'ws14-rollback-forms', approvalId: 'b0'.repeat(16)
      });
      const retained = prepared.rollbackPlan.retained.map(entry => entry.reasonCode);
      const deletions = prepared.rollbackPlan.deletions.map(entry => entry.resourceKey);
      must(!deletions.includes('database'), 'pre-existing database retained',
        deletions.join(','));
      must(retained.includes('pre_existing'), 'pre_existing',
        retained.join(',') + ' untouched=' + prepared.rollbackPlan.untouched.join(','));
      return pass('rollback.retains-pre-existing', 'rollback_safety', [
        status('database.disposition', 'retain'),
        status('database.reason', 'pre_existing'),
        count('deletions.planned', deletions.length)
      ]);
    }
  },
  {
    id: 'rollback.refuses-replaced-target',
    category: 'rollback_safety',
    async run() {
      const h = createHarness({
        script: { cloudflare: {
          'cloudflare.d1.schema.apply': [{ code: 'quota_exhausted', retryable: false }]
        } }
      });
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const prepared = await h.manager.prepareRollback({
        jobId: start.jobId, manifest: start.manifest, approval: start.approval,
        snapshot: h.snapshot({ serviceId: 'forms' }),
        rollbackJobId: 'ws14-rollback-forms', approvalId: 'ae'.repeat(16)
      });
      const consent = h.consent(prepared.rollbackManifest);
      const rollbackAuth = await h.manager.authorizeRollback({
        jobId: prepared.rollbackJobId, manifest: prepared.rollbackManifest,
        preflight: prepared.preflight, approval: prepared.approvalRequest, consent,
        expected: h.expected(), baseManifest: start.manifest, baseApproval: start.approval
      });
      const targetKey = [...h.cloudflare.state.keys()].find(key =>
        h.cloudflare.state.get(key).resourceKey === 'turnstile_widget');
      h.cloudflare.state.get(targetKey).resourceId = 'replacement-resource';
      const refused = await expectRefusal(
        () => h.manager.runRollback({
          jobId: prepared.rollbackJobId, manifest: prepared.rollbackManifest,
          preflight: prepared.preflight, approval: prepared.approvalRequest,
          execution: rollbackAuth.execution, expected: h.expected(),
          baseManifest: start.manifest, baseApproval: start.approval,
          sourceJobId: start.jobId
        }),
        'delete_target_changed', 'run-rollback');
      return pass('rollback.refuses-replaced-target', 'rollback_safety', [
        refused,
        status('rollback.phase', h.store.readJob(prepared.rollbackJobId).phase),
        count('rollback.removes', h.cloudflare.removeCount())
      ]);
    }
  },
  {
    id: 'rollback.uninstall-data-gate',
    category: 'rollback_safety',
    async run() {
      const h = createHarness();
      const live = await provisionLive(h, 'forms');
      const uninstall = makeManifest('forms', {
        kind: 'uninstall',
        resources: { database: 'delete', worker: 'delete', turnstile_widget: 'delete' },
        base: {
          manifestDigest: manifestDigest(live.manifest),
          artifactDigest: live.manifest.artifact.digest,
          approvalDigest: live.approval.approvalDigest,
          revision: 'none'
        }
      });
      const jobId = 'ws14-uninstall-forms';
      const begin = await h.manager.beginActivation({
        jobId, manifest: uninstall, snapshot: h.snapshot({ serviceId: 'forms' }),
        clickKey: 'click-uninstall-0001'
      });
      const consent = h.consent(uninstall);
      const review = await h.manager.reviewJob({
        jobId, manifest: uninstall, preflight: begin.report,
        approvalId: 'aa'.repeat(16), consent, baseManifest: live.manifest
      });
      const destructive = review.exportObligation.destructive === true;
      const writesBefore = h.totalWriteCount();
      const refused = await expectRefusal(
        () => h.manager.authorizeJob({
          jobId, manifest: uninstall, preflight: begin.report,
          approval: review.result.approvalRequest, consent,
          expected: h.expected(), baseManifest: live.manifest
        }),
        'export_or_acknowledgement_required', 'authorize-uninstall');
      must(destructive, 'destructive obligation', 'not destructive');
      return pass('rollback.uninstall-data-gate', 'rollback_safety', [
        refused,
        check('export_obligation', destructive),
        count('provider.writes.added', h.totalWriteCount() - writesBefore)
      ]);
    }
  },
  {
    id: 'rollback.ambiguous-run-not-planned',
    category: 'rollback_safety',
    async run() {
      const h = createHarness({
        script: { cloudflare: { 'cloudflare.d1.schema.apply': ['unknown_applied'] } }
      });
      const start = await startProvision(h, 'forms');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      must(h.store.readJob(start.jobId).phase === 'reconciling', 'reconciling',
        h.store.readJob(start.jobId).phase);
      const refused = await expectRefusal(
        () => h.manager.prepareRollback({
          jobId: start.jobId, manifest: start.manifest, approval: start.approval,
          snapshot: h.snapshot({ serviceId: 'forms' }),
          rollbackJobId: 'ws14-rollback-forms', approvalId: 'af'.repeat(16)
        }),
        'rollback_not_applicable', 'prepare-rollback');
      return pass('rollback.ambiguous-run-not-planned', 'rollback_safety', [
        refused,
        status('job.phase', 'reconciling'),
        count('rollback.removes', h.cloudflare.removeCount())
      ]);
    }
  },

  // ---------------------------------------------------------- publication SHA
  {
    id: 'publication.verified-match',
    category: 'publication_sha',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'zip_launch');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const verified = await verifyProvision(h, start);
      must(verified.result.verified === true, 'verified live', verified.result.code);
      const revisions = verified.result.observations
        .filter(observation => observation.revision !== undefined);
      must(revisions.length >= 2, 'commit and deployed revisions observed',
        String(revisions.length));
      return pass('publication.verified-match', 'publication_sha', [
        check('verified_live', verified.result.verified === true),
        status('job.phase', verified.result.checkpoint.phase),
        count('observations.with_revision', revisions.length)
      ]);
    }
  },
  {
    id: 'publication.github-revision-changed',
    category: 'publication_sha',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'zip_launch');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const filesKey = [...h.github.state.keys()].find(key =>
        h.github.state.get(key).resourceKey === 'files');
      h.github.state.get(filesKey).revision = 'f'.repeat(40);
      const refused = await expectRefusal(
        () => verifyProvision(h, start), 'verification_mismatch', 'verify');
      const checkpoint = h.store.readJob(start.jobId);
      must(checkpoint.phase === 'failed', 'failed', checkpoint.phase);
      must(checkpoint.phase !== 'live', 'not live', checkpoint.phase);
      return pass('publication.github-revision-changed', 'publication_sha', [
        refused,
        status('job.phase', checkpoint.phase),
        status('job.lastCode', checkpoint.lastCode)
      ]);
    }
  },
  {
    id: 'publication.pages-revision-stale',
    category: 'publication_sha',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'zip_launch');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const pagesKey = [...h.cloudflare.state.keys()].find(key =>
        h.cloudflare.state.get(key).resourceKey === 'pages_project');
      h.cloudflare.state.get(pagesKey).revision = 'e'.repeat(40);
      const refused = await expectRefusal(
        () => verifyProvision(h, start), 'verification_mismatch', 'verify');
      return pass('publication.pages-revision-stale', 'publication_sha', [
        refused,
        status('job.phase', h.store.readJob(start.jobId).phase),
        status('job.lastCode', h.store.readJob(start.jobId).lastCode)
      ]);
    }
  },
  {
    id: 'publication.existing-toolkit-evidence',
    category: 'publication_sha',
    async run() {
      const now = 1_760_000_000;
      const owner = {
        githubUserId: 4242, githubLogin: 'willow-owner',
        cloudflareAccountId: 'a'.repeat(32)
      };
      const site = {
        jobId: '0f0e0d0c-0b0a-4909-8807-060504030201',
        repositoryId: 909090,
        repositoryName: 'esp-willow-studio',
        pagesProjectName: 'esp-willow-studio-site',
        pagesProjectId: 'pages-proj-01',
        productionBranch: 'main',
        baseCommitSha: '1'.repeat(40),
        status: 'live'
      };
      const review = await buildRedirectsAdapterReview({
        owner, site, hostname: 'www.willow.example',
        paths: ['public/index.html'],
        pathRules: [{ from: '/old', to: '/new' }],
        redirectConsent: true
      });
      const headSha = '2'.repeat(40);
      const activation = {
        status: 'applied', service: 'redirects', jobId: site.jobId,
        reviewDigest: review.reviewDigest,
        receipt: {
          headSha, merged: false, baseCommitSha: site.baseCommitSha,
          files: review.publication.files.map(file => file.path)
        }
      };
      const evidence = {
        v: 1, service: 'redirects', jobId: site.jobId,
        githubUserId: owner.githubUserId,
        cloudflareAccountId: owner.cloudflareAccountId,
        liveProvider: true, source: 'owner-live',
        consented: { ownerAccepted: true, consentId: 'consent-ws14-0001', consentedAt: now - 120 },
        observedAt: now - 10,
        claims: ['files_published', 'redirect_301', 'served_commit_match'],
        reviewDigest: review.reviewDigest,
        receiptDigest: digestOf(activation.receipt),
        correlation: {
          files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 })),
          publishedHeadSha: headSha, deployedCommitSha: headSha,
          pagesProjectId: site.pagesProjectId, pagesProjectName: site.pagesProjectName,
          deploymentOrigin: 'https://' + site.pagesProjectName + '.pages.dev',
          path: '/old', status: 301, location: '/new'
        }
      };
      const matching = verifyExistingLiveEvidence({
        service: 'redirects', review, evidence, activation, now
      });
      must(matching.ok === true, 'matching evidence accepted', matching.problems.join(','));
      const staleHead = structuredClone(evidence);
      staleHead.correlation.publishedHeadSha = '3'.repeat(40);
      const headVerdict = verifyExistingLiveEvidence({
        service: 'redirects', review, evidence: staleHead, activation, now
      });
      must(headVerdict.problems.includes('published_head_mismatch'),
        'published_head_mismatch', headVerdict.problems.join(','));
      const staleDeploy = structuredClone(evidence);
      staleDeploy.correlation.deployedCommitSha = '3'.repeat(40);
      const deployVerdict = verifyExistingLiveEvidence({
        service: 'redirects', review, evidence: staleDeploy, activation, now
      });
      must(deployVerdict.problems.includes('deployed_commit_mismatch'),
        'deployed_commit_mismatch', deployVerdict.problems.join(','));
      const foreign = structuredClone(evidence);
      foreign.githubUserId = 9999;
      const foreignVerdict = verifyExistingLiveEvidence({
        service: 'redirects', review, evidence: foreign, activation, now
      });
      must(foreignVerdict.problems.includes('evidence_fence_mismatch'),
        'evidence_fence_mismatch', foreignVerdict.problems.join(','));
      return pass('publication.existing-toolkit-evidence', 'publication_sha', [
        check('matching_evidence', matching.ok === true),
        check('stale_head_refused', headVerdict.problems.includes('published_head_mismatch')),
        check('stale_deploy_refused', deployVerdict.problems.includes('deployed_commit_mismatch')),
        check('foreign_tenant_refused', foreignVerdict.problems.includes('evidence_fence_mismatch'))
      ]);
    }
  },
  {
    id: 'publication.operational-status-truth',
    category: 'publication_sha',
    async run() {
      const h = createHarness();
      const start = await startProvision(h, 'analytics');
      const authorized = await authorizeProvision(h, start);
      await runProvision(h, start, authorized);
      const pendingCheckpoint = h.store.readJob(start.jobId);
      const pending = summarizeJob({
        checkpoint: pendingCheckpoint,
        receipts: h.store.receiptsForApproval(pendingCheckpoint.approvalDigest),
        now: h.now()
      });
      must(pending.pendingVerification === true, 'pending verification', 'not pending');
      must(pending.liveVerified === false, 'not live verified', 'live verified');
      await verifyProvision(h, start);
      const liveCheckpoint = h.store.readJob(start.jobId);
      const live = summarizeJob({
        checkpoint: liveCheckpoint,
        receipts: h.store.receiptsForApproval(liveCheckpoint.approvalDigest),
        now: h.now()
      });
      must(live.liveVerified === true, 'live verified', 'not live verified');
      must(live.pendingVerification === false, 'verification settled', 'still pending');
      return pass('publication.operational-status-truth', 'publication_sha', [
        status('before_verify.status', pending.status),
        check('before_verify.not_live', pending.liveVerified === false),
        status('after_verify.status', live.status),
        check('after_verify.live', live.liveVerified === true)
      ]);
    }
  },

  // ------------------------------------------------------- runtime independence
  {
    id: 'independence.static-scan',
    category: 'runtime_independence',
    async run(context) {
      const scan = context.independence;
      must(scan && scan.ok === true, 'independence scan passed',
        scan ? scan.problems.map(problem => problem.check).join(',') : 'missing scan');
      return pass('independence.static-scan', 'runtime_independence', [
        check('scan.ok', scan.ok === true),
        count('scan.checks', scan.checks.length),
        count('scan.shared_path_files', scan.scanned.sharedPath)
      ]);
    }
  },
  {
    id: 'independence.no-network-trap',
    category: 'runtime_independence',
    async run() {
      const original = globalThis.fetch;
      let calls = 0;
      globalThis.fetch = () => {
        calls += 1;
        throw new Error('WS14 network trap');
      };
      try {
        const h = createHarness();
        await provisionLive(h, 'analytics');
        must(calls === 0, 'no network call', String(calls));
        return pass('independence.no-network-trap', 'runtime_independence', [
          count('network.calls', calls),
          check('verified_live', true)
        ]);
      } finally {
        globalThis.fetch = original;
      }
    }
  },
  {
    id: 'independence.manifest-cannot-name-provider-call',
    category: 'runtime_independence',
    async run() {
      const fence = makeFence();
      let urlCode = null;
      try {
        createServiceManifest({
          service: 'analytics', fence,
          resources: { analytics_site: {
            hostname: 'willow.example', endpoint: 'https://provider.example/hook'
          } }
        });
      } catch (error) {
        urlCode = error.code;
      }
      must(urlCode === 'invalid_operation_params', 'invalid_operation_params',
        String(urlCode));
      let secretCode = null;
      try {
        assertManifestSafe({ client_secret: 'not-a-real-secret' });
      } catch (error) {
        secretCode = error.code;
      }
      must(secretCode === 'manifest_secret_field', 'manifest_secret_field',
        String(secretCode));
      return pass('independence.manifest-cannot-name-provider-call', 'runtime_independence', [
        refusal(urlCode, 'manifest-url'),
        refusal(secretCode, 'manifest-secret-field')
      ]);
    }
  },
  {
    id: 'independence.provider-allowlist',
    category: 'runtime_independence',
    async run() {
      let unknown = null;
      try {
        createProviderRegistry({
          adapters: { gitlab: { v: 1, id: 'x', provider: 'gitlab', implementations: {} } }
        });
      } catch (error) {
        unknown = error.code;
      }
      must(unknown === 'allowlist_provider_unknown', 'allowlist_provider_unknown',
        String(unknown));
      let unwired = null;
      try {
        const registry = createProviderRegistry({ adapters: { github: null, cloudflare: null } });
        registry.adapterFor('github');
      } catch (error) {
        unwired = error.code;
      }
      must(unwired === 'allowlist_provider_missing', 'allowlist_provider_missing',
        String(unwired));
      return pass('independence.provider-allowlist', 'runtime_independence', [
        refusal(unknown, 'registry-unknown-provider'),
        refusal(unwired, 'registry-unwired-provider')
      ]);
    }
  },
  {
    id: 'independence.no-uploaded-manifest',
    category: 'runtime_independence',
    async run() {
      let code = null;
      try {
        refuseUploadedManifest({ service: 'arbitrary', manifest: { provider: 'gitlab' } });
      } catch (error) {
        code = error.code;
      }
      must(code === 'uploaded_service_manifest_forbidden',
        'uploaded_service_manifest_forbidden', String(code));
      return pass('independence.no-uploaded-manifest', 'runtime_independence', [
        refusal(code, 'catalog-uploaded-manifest')
      ]);
    }
  },

  {
    id: 'independence.customer-runtimes-no-central-dependency',
    category: 'runtime_independence',
    async run() {
      const central = centralHosts();
      const sources = customerRuntimeSources();
      const report = inspectCustomerRuntime({ sources, roots: central.roots });
      must(report.ok === true, 'customer runtime closures carry no central dependency',
        report.problems.map(problem => problem.code + ':' + problem.path).join(', '));
      // The assistant's closure names the shared bundled onboarding libraries
      // exactly; nothing else onboarding or M1-M3 may appear.
      must(report.bundledLibraries.length === BUNDLED_ONBOARDING_LIBRARIES.length,
        'the bundled library allowlist matches the real closure',
        report.bundledLibraries.join(','));
      // Negative controls. The inspector must catch a planted central origin
      // in code, a multi-line onboarding import and an `export ... from`
      // re-export, while a central host mentioned only in a comment and an
      // allowlisted bundled library import are not dependencies.
      const planted = inspectCustomerRuntime({
        roots: central.roots,
        sources: [
          { path: 'assistant/worker.mjs',
            text: 'const origin = "https://' + central.hosts[0] + '";\n' },
          { path: 'assistant/worker.mjs',
            text: '// a comment mentions https://' + central.hosts[1] + ' and cannot call it\n' },
          { path: 'assistant/chatbot/worker.mjs',
            text: 'import {\n  createLifecycleManager\n} from "../../onboarding/ws5-lifecycle/index.mjs";\n' },
          { path: 'assistant/chatbot/store.mjs',
            text: 'export { describeFormsMutation } from "../../onboarding/ws7-forms/mutations.mjs";\n' },
          { path: 'assistant/edit-flow.mjs',
            text: 'import { escape } from "../onboarding/ui.mjs";\n' }
        ]
      });
      must(planted.ok === false, 'inspector catches a planted dependency', 'no problem found');
      const byPath = path => planted.problems
        .filter(problem => problem.path === path).map(problem => problem.code);
      // The two `assistant/worker.mjs` plants are inspected independently:
      // the central origin in *code* is caught, the one in a *comment* is not,
      // so exactly one central_origin problem is recorded for that path.
      const centralInCode = planted.problems
        .filter(problem => problem.code === 'central_origin').length;
      must(centralInCode === 1, 'a central host in code is caught and in a comment is not',
        String(centralInCode));
      must(byPath('assistant/chatbot/worker.mjs').includes('onboarding_import'),
        'multi-line onboarding import caught', byPath('assistant/chatbot/worker.mjs').join(','));
      must(byPath('assistant/chatbot/store.mjs').includes('onboarding_import'),
        'export-from onboarding re-export caught', byPath('assistant/chatbot/store.mjs').join(','));
      must(byPath('assistant/edit-flow.mjs').length === 0,
        'allowlisted bundled library import accepted', byPath('assistant/edit-flow.mjs').join(','));
      // The chatbot runtime already has its own isolation check; reuse it rather
      // than restating its rules here.
      const chatbot = inspectChatbotRuntime();
      must(chatbot.ok === true, 'chatbot runtime isolated',
        chatbot.problems.map(problem => problem.code).join(','));
      return pass('independence.customer-runtimes-no-central-dependency', 'runtime_independence', [
        check('central_origin_free', true),
        check('bundled_onboarding_libraries_only',
          report.bundledLibraries.length === BUNDLED_ONBOARDING_LIBRARIES.length),
        check('chatbot_isolation', chatbot.ok === true),
        check('negative_control_detects_dependency', planted.ok === false),
        check('comment_mention_is_not_dependency', centralInCode === 1),
        check('multiline_and_reexport_imports_caught', true),
        count('runtime.entries', CUSTOMER_RUNTIME_ENTRIES.length),
        count('runtime.files', report.files.length),
        count('bundled_onboarding_libraries', report.bundledLibraries.length)
      ]);
    }
  },
  {
    id: 'independence.customer-forms-worker-customer-only',
    category: 'runtime_independence',
    async run() {
      const trap = runtimeFetchTrap();
      const result = await exerciseCustomerFormWorker({ fetchFn: trap });
      must(trap.centralCalls().length === 0, 'no central host call', trap.centralCalls().join(','));
      must(result.healthStatus === 200, 'health 200', String(result.healthStatus));
      must(result.acceptedOk === true, 'submission accepted', String(result.acceptedStatus));
      must(result.stored === 1, 'one stored submission', String(result.stored));
      must(result.replayError === 'turnstile_token_reuse', 'replay refused',
        String(result.replayError));
      return pass('independence.customer-forms-worker-customer-only', 'runtime_independence', [
        check('forms.health_ok', result.healthStatus === 200),
        check('forms.submission_accepted', result.acceptedOk === true),
        check('forms.replay_refused', result.replayError === 'turnstile_token_reuse'),
        check('forms.customer_database_bound', result.customerDatabaseBound === true),
        count('forms.stored_submissions', result.stored),
        count('central.fetches', trap.centralCalls().length)
      ]);
    }
  },
  {
    id: 'independence.customer-chatbot-worker-customer-only',
    category: 'runtime_independence',
    async run() {
      const trap = runtimeFetchTrap({ hostname: new URL(CHATBOT_CUSTOMER_ORIGIN).hostname });
      const result = await exerciseCustomerChatbotWorker({ fetchFn: trap });
      must(trap.centralCalls().length === 0, 'no central host call',
        trap.centralCalls().join(','));
      must(result.status === 200, 'answer 200', String(result.status));
      must(result.grounded === true, 'grounded answer', String(result.grounded));
      must(result.transcripts === 1, 'one customer transcript', String(result.transcripts));
      must(result.generateCalls === 1, 'one model call', String(result.generateCalls));
      return pass('independence.customer-chatbot-worker-customer-only', 'runtime_independence', [
        check('chatbot.answered', result.status === 200),
        check('chatbot.grounded', result.grounded === true),
        check('chatbot.customer_database_bound', result.customerDatabaseBound === true),
        check('chatbot.global_fetch_trapped', true),
        count('chatbot.transcripts', result.transcripts),
        count('chatbot.model_calls', result.generateCalls),
        count('chatbot.search_calls', result.searchCalls),
        count('central.fetches', trap.centralCalls().length)
      ]);
    }
  },

  // -------------------------------------------------------- independent review
  {
    id: 'review.harness-independence',
    category: 'independent_review',
    async run(context) {
      const scan = context.independence;
      const harnessCheck = scan.checks.find(item => item.id === 'harness_independence');
      must(harnessCheck && harnessCheck.ok === true, 'harness independence',
        harnessCheck ? harnessCheck.detail : 'missing check');
      const workerCheck = scan.checks.find(item => item.id === 'worker_has_no_provisioning_import');
      must(workerCheck && workerCheck.ok === true, 'worker independence',
        workerCheck ? workerCheck.detail : 'missing check');
      return pass('review.harness-independence', 'independent_review', [
        check('harness_independence', true),
        check('worker_has_no_provisioning_import', true)
      ]);
    }
  },
  {
    id: 'review.rejects-uncovered-category',
    category: 'independent_review',
    async run(context) {
      const synthetic = (id, category) => probeResult({
        id, category,
        requirement: CATEGORY_BY_ID[category].requirement,
        status: 'pass',
        evidence: [{ kind: 'check', name: 'synthetic', ok: true }]
      });
      const probes = [];
      for (const category of Object.keys(CATEGORY_BY_ID)) {
        if (category === 'runtime_independence') continue;
        probes.push(synthetic('synthetic.' + category.replace(/_/g, '-') + '-0', category));
        probes.push(synthetic('synthetic.' + category.replace(/_/g, '-') + '-1', category));
        probes.push(synthetic('synthetic.' + category.replace(/_/g, '-') + '-2', category));
      }
      const review = buildSecurityReview({
        probes, independence: greenScan(context.independence),
        generatedAt: '2026-12-09T00:00:00.000Z'
      });
      must(review.verdict === 'blocked', 'blocked', review.verdict);
      must(review.findings.some(finding => finding.code === 'category_uncovered' &&
        finding.category === 'runtime_independence'), 'category_uncovered finding',
        review.findings.map(finding => finding.code).join(','));
      return pass('review.rejects-uncovered-category', 'independent_review', [
        status('verdict', review.verdict),
        check('category_uncovered', true)
      ]);
    }
  },
  {
    id: 'review.rejects-evidence-free-pass',
    category: 'independent_review',
    async run() {
      let code = null;
      try {
        probeResult({
          id: 'synthetic.empty-pass', category: 'independent_review',
          requirement: 'A pass must carry an observed outcome',
          status: 'pass', evidence: [{ kind: 'note', text: 'looks reasonable' }]
        });
      } catch (error) {
        code = error.code;
      }
      must(code === 'invalid_probe', 'invalid_probe', String(code));
      return pass('review.rejects-evidence-free-pass', 'independent_review', [
        refusal(code, 'probe-result')
      ]);
    }
  },
  {
    id: 'review.rejects-leaking-evidence',
    category: 'independent_review',
    async run() {
      let code = null;
      try {
        probeResult({
          id: 'synthetic.leaking-evidence', category: 'independent_review',
          requirement: 'Evidence cannot carry credential or contact shapes',
          status: 'pass',
          evidence: [
            { kind: 'check', name: 'looks_honest', ok: true },
            { kind: 'note', text: 'owner@example.com' }
          ]
        });
      } catch (error) {
        code = error.code;
      }
      must(code === 'review_not_redacted', 'review_not_redacted', String(code));
      return pass('review.rejects-leaking-evidence', 'independent_review', [
        refusal(code, 'probe-result')
      ]);
    }
  },
  {
    id: 'review.refuses-incomplete-record',
    category: 'independent_review',
    async run(context) {
      const blocked = buildSecurityReview({
        probes: [], independence: greenScan(context.independence),
        generatedAt: '2026-12-09T00:00:00.000Z'
      });
      must(blocked.verdict === 'blocked', 'blocked', blocked.verdict);
      let code = null;
      try {
        assertReviewPassed(blocked);
      } catch (error) {
        code = error.code;
      }
      must(code === 'review_not_passed', 'review_not_passed', String(code));
      return pass('review.refuses-incomplete-record', 'independent_review', [
        status('empty_review.verdict', blocked.verdict),
        refusal(code, 'assert-review-passed')
      ]);
    }
  }
]);

export const PROBE_IDS = Object.freeze(PROBES.map(probe => probe.id));
