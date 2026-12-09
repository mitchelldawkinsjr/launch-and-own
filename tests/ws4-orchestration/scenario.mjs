// Stable WS4 orchestration scenarios used by tests and the demo.
//
// The mock adapters implement every registered operation for their provider
// with the exact WS2 adapter shape. They keep truthful state: an applied
// idempotency key is reported found by observe(), a remove() marks it deleted,
// and an already-applied key returns `reused` — so a resume that accidentally
// re-dispatched a terminal resource would be visible in the invocation log.
//
// The evidence collector derives live tenant evidence from the adapters' own
// state (a resource is found only when the mock provider holds it), so resume
// and reconciliation are exercised against evidence that tells the truth.
//
// No network, no credential, no secret material.

import {
  OPERATION_IDS,
  OPERATIONS,
  createInertAdapter,
  getService,
  resourceIdentity,
  transitiveDependencies
} from '../../src/ws2-provisioning/index.mjs';
import { digestOf } from '../../src/ws2-provisioning/canonical.mjs';
import { expectedOutputDigest } from '../../onboarding/ws4-orchestration/published-effect.mjs';
import {
  buildConsentRecords,
  createMemoryJobStore,
  createProviderRegistry,
  createProvisioningEngine
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  AUTHORIZATION_EPOCH,
  SESSION_HASH,
  liveEvidenceFor,
  planEvidence,
  FORMS_USAGE
} from '../fixtures/ws3-security/scenario.mjs';
import { FENCE, NOW } from '../fixtures/ws2-provisioning/scenario.mjs';

export { FENCE, NOW, AUTHORIZATION_EPOCH, SESSION_HASH, planEvidence, FORMS_USAGE };

export const JOB_IDS = Object.freeze({
  zip: 'ws4-demo-zip-launch',
  forms: 'ws4-demo-forms',
  uninstall: 'ws4-demo-uninstall'
});

export const APPROVAL_IDS = Object.freeze({
  zip: '1a'.repeat(16),
  forms: '2b'.repeat(16),
  uninstall: '3c'.repeat(16),
  alt: '4d'.repeat(16)
});

// outcome scripts: per operation id, a queue of outcomes consumed per attempt.
//   'applied'  → normal create/mutate
//   'unknown'  → ambiguous response (timeout)
//   'absent'   → observation reports the write did not land
//   'error'    → observation itself fails (inconclusive reconciliation)
//   { code, retryable } → known provider failure
export function createMockAdapter(provider, { id = 'mock-' + provider, outcomes = {} } = {}) {
  const state = new Map();      // idempotencyKey -> { providerName, resourceId, revision, deleted }
  const calls = [];             // { method, operationId, resourceKey, attemptIndependent }
  const scripts = new Map(Object.entries(outcomes)
    .map(([operationId, list]) => [operationId, [...list]]));
  const settledAttempts = new Set();
  const appliedCount = new Map(); // operationId -> n
  const deleted = new Set();

  const note = (method, context) => {
    calls.push({
      method,
      operationId: context.operationId,
      resourceKey: context.identity.resourceKey
    });
  };

  let githubState = state;
  const recordsFor = (service, resourceKey) => [...githubState.values()]
    .findLast(record => record.service === service && record.resourceKey === resourceKey && !record.deleted);
  const outputDigestFor = context => expectedOutputDigest(context.operationId, context.params,
    recordsFor(context.identity.service, 'repository')?.resourceId ?? 'repo-for-unit-test');
  const recordFor = context => {
    const identity = context.identity;
    const outputDigest = outputDigestFor(context);
    const files = context.operationId === 'github.files.commit';
    return {
      service: identity.service, resourceKey: identity.resourceKey,
      approvalDigest: context.approvalDigest, resourceName: identity.providerName,
      resourceId: (files && recordsFor(identity.service, 'repository')?.resourceId) ||
        'res-' + digestOf(identity.idempotencyKey).slice(0, 12),
      revision: files ? digestOf({ outputDigest, approval: context.approvalDigest }).slice(0, 40)
        : context.operationId === 'cloudflare.pages.project.create'
          ? recordsFor(identity.service, 'files')?.revision ?? null
          : 'rev-' + String(appliedCount.get(context.operationId)),
      outputDigest, deleted: false
    };
  };

  const implementations = {};
  for (const operationId of OPERATION_IDS.filter(candidate =>
    OPERATIONS[candidate].provider === provider)) {
    const effect = OPERATIONS[operationId].effect;
    const scriptFor = () => {
      const queue = scripts.get(operationId);
      if (!queue || queue.length === 0) return 'applied';
      // Consume one scripted outcome per attempt; repeat the last one.
      return queue.length > 1 ? queue.shift() : queue[0];
    };

    implementations[operationId] = Object.freeze({
      v: 1,
      operation: operationId,
      preflight: async () => ({ ok: true, observations: [] }),
      apply: effect === 'delete' ? null : async (context, { attemptId, targetResourceId } = {}) => {
        if (attemptId) settledAttempts.add(attemptId);
        note('apply', context);
        appliedCount.set(operationId, (appliedCount.get(operationId) ?? 0) + 1);
        const scripted = scriptFor();
        const identity = context.identity;
        if (scripted === 'unknown' || scripted === 'unknown_applied') {
          // Two honest ambiguity shapes: `unknown` never reached the provider
          // (nothing landed), `unknown_applied` committed and then the
          // response was lost (the dangerous case reconciliation exists for).
          if (scripted === 'unknown_applied') {
            const record = recordFor(context);
            state.set(identity.idempotencyKey, record);
          }
          return { outcome: 'unknown', provider: null, output: null, error: null };
        }
        if (isPlainObject(scripted)) {
          return { outcome: 'failed', provider: null, output: null, error: scripted };
        }
        if (scripted === 'throw') {
          throw new Error('mock transport dropped before the provider responded');
        }
        const existing = state.get(identity.idempotencyKey);
        if (existing && !existing.deleted && existing.resourceName === identity.providerName &&
            ((!targetResourceId && context.operationId !== 'github.files.commit') ||
              existing.outputDigest === outputDigestFor(context))) {
          // The deterministic identity already exists at the provider: a
          // re-dispatch reports reuse, never a second resource.
          return {
            outcome: 'reused',
            provider: {
              provider,
              resourceId: existing.resourceId,
              resourceName: existing.resourceName
            },
            output: { digest: existing.outputDigest, revision: existing.revision },
            error: null
          };
        }
        const record = recordFor(context);
        state.set(identity.idempotencyKey, record);
        return {
          outcome: 'applied',
          provider: {
            provider,
            resourceId: record.resourceId,
            resourceName: record.resourceName
          },
          output: { digest: record.outputDigest, revision: record.revision },
          error: null
        };
      },
      observe: async context => {
        note('observe', context);
        const scripted = scriptFor();
        const identity = context.identity;
        const record = state.get(identity.idempotencyKey);
        if (scripted === 'error') {
          return {
            found: false, provider: null, output: null,
            error: { code: 'observe_transport_failed', retryable: true }
          };
        }
        if (scripted === 'absent' || !record || record.deleted ||
            record.resourceName !== identity.providerName) {
          return { found: false, provider: null, output: null, error: null };
        }
        return {
          found: true,
          provider: { provider, resourceId: record.resourceId, resourceName: record.resourceName },
          output: { digest: record.outputDigest, revision:
            context.operationId === 'cloudflare.pages.project.create'
              ? recordsFor(identity.service, 'files')?.revision ?? record.revision
              : record.revision },
          error: null
        };
      },
      remove: effect === 'delete' ? async (context, { attemptId, targetResourceId } = {}) => {
        if (attemptId) settledAttempts.add(attemptId);
        note('remove', context);
        const scripted = scriptFor();
        const identity = context.identity;
        const record = state.get(identity.idempotencyKey);
        if (targetResourceId && record?.resourceId !== targetResourceId) {
          return { outcome: 'failed', provider: null, output: null,
            error: { code: 'delete_target_changed', retryable: false } };
        }
        if (record) record.removalApproval = context.approvalDigest;
        if (scripted === 'unknown' || scripted === 'unknown_applied') {
          // Two honest ambiguity shapes for a removal: `unknown` never reached
          // the provider, `unknown_applied` deleted and then the response was
          // lost. Both report the target identity they were removing, so the
          // ambiguous receipt can later resolve to a terminal `deleted`
          // receipt that names the provider resource (WS2 §10).
          if (scripted === 'unknown_applied' && record) record.deleted = true;
          return {
            outcome: 'unknown',
            provider: record
              ? { provider, resourceId: record.resourceId, resourceName: record.resourceName }
              : null,
            output: null,
            error: null
          };
        }
        if (scripted === 'throw_after_delete') {
          // The removal landed and the transport died before any response:
          // the provider never reported anything.
          if (record) record.deleted = true;
          throw new Error('mock transport dropped after the removal landed');
        }
        if (scripted === 'throw') {
          throw new Error('mock transport dropped before the provider responded');
        }
        if (!record || record.deleted) {
          return {
            outcome: 'failed', provider: null, output: null,
            error: { code: 'resource_absent', retryable: false }
          };
        }
        deleted.add(identity.idempotencyKey);
        record.deleted = true;
        return {
          outcome: 'deleted',
          provider: { provider, resourceId: record.resourceId, resourceName: record.resourceName },
          output: { digest: null, revision: null },
          error: null
        };
      } : null
    });
  }

  // The WS2 adapter envelope is exact-key validated, so the rehearsal surface
  // (call log, provider state) lives beside it, never inside it.
  const envelope = Object.freeze({
    v: 1,
    id,
    provider,
    implementations: Object.freeze(implementations)
  });
  return Object.freeze({
    adapter: envelope,
    connectGithub: github => { githubState = github.state; },
    calls,
    state,
    settledAttempts,
    appliedCount,
    deletedCount: () => deleted.size,
    holds: idempotencyKey => {
      const record = state.get(idempotencyKey);
      return Boolean(record && !record.deleted);
    }
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Live tenant evidence derived from the mock providers' own state, so resume,
// reconciliation and verification read evidence that tells the truth.
//
// An uninstall manifest's entries carry only a disposition, so their identity
// params come from the base manifest exactly like the engine's adapter context
// (WS2 §5): the deletion target is the deterministic resource the base
// execution created.
export function createMockEvidenceCollector({ github, cloudflare, overrides = {} } = {}) {
  return async function collectEvidence({ manifest, baseManifest, resourceKey, operationId, at }) {
    const service = getService(manifest.service);
    const base = liveEvidenceFor(manifest, {
      observedAt: at,
      expiresAt: overrides.expiresAt ?? at + 600,
      sessionHash: overrides.sessionHash ?? SESSION_HASH,
      authorizationEpoch: overrides.authorizationEpoch ?? AUTHORIZATION_EPOCH,
      grants: overrides.grants,
      appliedServices: overrides.appliedServices,
      baseManifest: overrides.baseManifest ?? baseManifest
    });
    // A clock that jumps past an approval's lifetime must still produce
    // evidence whose own session and grants are alive, so a mid-run expiry
    // test can name exactly what it wants to see expire.
    if (overrides.sessionExpiresAt !== undefined) {
      base.session.expiresAt = overrides.sessionExpiresAt;
    }
    if (overrides.grantExpiresAt !== undefined) {
      for (const provider of Object.keys(base.grants)) {
        base.grants[provider].expiresAt = overrides.grantExpiresAt;
      }
    }
    base.resources = service.resources
      .filter(descriptor => !descriptor.manual)
      .filter(descriptor => manifest.resources.some(entry => entry.key === descriptor.key))
      .map(descriptor => {
        const source = manifest.kind === 'uninstall' ? baseManifest : manifest;
        const sourceEntry = source.resources.find(resource => resource.key === descriptor.key);
        const identity = resourceIdentity({
          fence: source.fence,
          serviceId: manifest.service,
          descriptor,
          params: sourceEntry.params
        });
        const adapter = descriptor.provider === 'github' ? github : cloudflare;
        const found = adapter.holds(identity.idempotencyKey);
        const record = found ? adapter.state.get(identity.idempotencyKey) : null;
        const resource = {
          key: descriptor.key,
          provider: descriptor.provider,
          name: identity.providerName,
          found,
          resourceId: record ? record.resourceId : null,
          identityDigest: identity.identityDigest
        };
        if (descriptor.provider === 'github') {
          resource.ownerId = manifest.fence.owner.id;
          resource.ownerLogin = manifest.fence.owner.login;
        } else {
          resource.accountId = manifest.fence.account.accountId;
        }
        return resource;
      });
    void operationId;
    void resourceKey;
    return base;
  };
}

export function mockRegistry({
  github = createMockAdapter('github'), cloudflare = createMockAdapter('cloudflare')
} = {}) {
  cloudflare.connectGithub(github);
  return createProviderRegistry({ adapters: { github: github.adapter, cloudflare: cloudflare.adapter } });
}

export function mockAttemptEvidence({ github, cloudflare }) {
  return ({ context, receipt }) => {
    const adapter = context.identity.provider === 'github' ? github : cloudflare;
    const record = adapter.state.get(context.identity.idempotencyKey);
    return {
      // Direct adapter tests use synthetic receipt ids. Engine attempts
      // must have reached the mock provider with their actual receipt id.
      settled: !receipt.receiptId.startsWith('ws4-') ||
        receipt.receiptId.startsWith('ws4-reconcile-') || adapter.settledAttempts.has(receipt.receiptId),
      attemptId: receipt.receiptId,
      approvalDigest: (OPERATIONS[context.operationId].effect === 'delete'
        ? record?.removalApproval : record?.approvalDigest) ?? receipt.approvalDigest,
      idempotencyKey: context.identity.idempotencyKey,
      providerResourceId: record?.resourceId,
      outputDigest: record?.outputDigest
    };
  };
}

export function clock(startingAt = NOW) {
  let current = startingAt;
  return () => {
    current += 1;
    return current;
  };
}

// A wired engine harness: the same pieces the wiring stream injects (registry,
// store, clock, evidence collector), plus the two wiring-stream actions the
// engine itself never performs — building the consent records for the review
// screen and presenting the approval envelope the recorded review built.
//
// `session` is the mutable live-session state the mock collector reads on
// every call, so a test can re-key the account mid-flow exactly like the real
// world does.
export function createEngineHarness({ github, cloudflare, overrides = {}, startAt = NOW } = {}) {
  const gh = github ?? createMockAdapter('github');
  const cf = cloudflare ?? createMockAdapter('cloudflare');
  const now = clock(startAt);
  const store = createMemoryJobStore();
  const session = {
    authorizationEpoch: overrides.authorizationEpoch ?? AUTHORIZATION_EPOCH,
    sessionHash: overrides.sessionHash ?? SESSION_HASH
  };
  const engine = createProvisioningEngine({
    registry: mockRegistry({ github: gh, cloudflare: cf }),
    store,
    now,
    collectConsentInputs: () => formsConsentInputs(),
    readAttemptEvidence: mockAttemptEvidence({ github: gh, cloudflare: cf }),
    collectEvidence: createMockEvidenceCollector({ github: gh, cloudflare: cf, overrides: session })
  });

  const expected = () => ({
    authorizationEpoch: session.authorizationEpoch,
    sessionHash: session.sessionHash
  });

  const consentFor = (manifest, extra = {}) => buildConsentRecords({
    manifest,
    now: now(),
    ...(extra.planEvidence ? { planEvidence: extra.planEvidence } : {}),
    ...(extra.usage ? { usage: extra.usage } : {}),
    ...(extra.costAcknowledgement ? { costAcknowledgement: true } : {}),
    ...(extra.privacyAcknowledgement ? { privacyAcknowledgement: true } : {})
  });

  return { engine, store, now, github: gh, cloudflare: cf, session, expected, consentFor };
}

// The standard consent inputs for a reviewed service (WS3 §7): fresh plan
// evidence bound to the executing account plus current usage measurements.
export function formsConsentInputs() {
  return { planEvidence: planEvidence(), usage: FORMS_USAGE };
}

export { createInertAdapter, transitiveDependencies };
