// Stable WS5 lifecycle scenarios used by tests and the demo.
//
// Everything is built from the WS4 orchestration scenario: the same truthful
// mock providers, the same live evidence collector, the same clock. What WS5
// adds are the handles its tests need to stage failure and drift:
//
//   swapRegistry    replace the provider registry under a running manager,
//                   so version-pin drift is real, not mocked;
//   customer*       mutate the mock provider's own state the way a customer
//                   with provider access would (a new commit, a deleted
//                   resource, a replaced resource);
//   preExisting*    seed a provider with a resource that predates the run,
//                   so the run's adapter reports `reused`;
//   defaultExport   the trusted server export function the manager injects;
//   manager         the WS5 lifecycle manager wired to the WS4 engine.
//
// No network, no credential, no secret material.

import {
  APPROVAL_IDS as WS4_APPROVAL_IDS,
  createMockAdapter,
  createMockEvidenceCollector,
  createEngineHarness,
  mockAttemptEvidence,
  mockRegistry,
  clock,
  formsConsentInputs
} from '../ws4-orchestration/scenario.mjs';
import {
  createMemoryJobStore,
  createProvisioningEngine
} from '../../onboarding/ws4-orchestration/index.mjs';
import { buildConsentRecords } from '../../onboarding/ws4-orchestration/review.mjs';
import { createLifecycleManager } from '../../onboarding/ws5-lifecycle/index.mjs';
import {
  deepFreeze,
  digestOf,
  getService,
  resourceIdentity
} from '../../src/ws2-provisioning/index.mjs';
import { NOW } from '../fixtures/ws2-provisioning/scenario.mjs';

export {
  FENCE, NOW, ARTIFACT, RESOURCE_PARAMS, commit, factsFor, file,
  makeManifest, makeSnapshot, makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';
export {
  AUTHORIZATION_EPOCH, SESSION_HASH, FORMS_USAGE, planEvidence
} from '../fixtures/ws3-security/scenario.mjs';
export { createMockAdapter, clock };
export { createEngineHarness as createBaseHarness };

export const APPROVAL_IDS = Object.freeze({
  ...WS4_APPROVAL_IDS,
  rollback: '5e'.repeat(16),
  rollbackAlt: '6f'.repeat(16),
  update: '7a'.repeat(16),
  updateAlt: '8b'.repeat(16),
  uninstall: '9c'.repeat(16)
});

// The WS5 manager harness: one engine, one store, one gateway, one manager,
// over a swappable provider registry.
export function createLifecycleHarness({
  github, cloudflare, overrides = {}, startAt = NOW, exportData = defaultExportData
} = {}) {
  const gh = github ?? createMockAdapter('github');
  const cf = cloudflare ?? createMockAdapter('cloudflare');
  const now = clock(startAt);
  const store = createMemoryJobStore();
  const session = {
    authorizationEpoch: overrides.authorizationEpoch ?? 1_760_000_007,
    sessionHash: overrides.sessionHash ?? 'c'.repeat(64)
  };
  const collectEvidence = createMockEvidenceCollector({ github: gh, cloudflare: cf, overrides: session });
  const readAttemptEvidence = mockAttemptEvidence({ github: gh, cloudflare: cf });

  let inner = mockRegistry({ github: gh, cloudflare: cf });
  const registry = deepFreeze({
    adapterFor: provider => inner.adapterFor(provider),
    assertOperationAllowed: (provider, operationId) =>
      inner.assertOperationAllowed(provider, operationId),
    describe: () => inner.describe(),
    providers: () => inner.providers()
  });

  const engine = createProvisioningEngine({
    registry, store, now,
    collectConsentInputs: () => formsConsentInputs(),
    readAttemptEvidence,
    collectEvidence
  });

  const manager = createLifecycleManager({
    engine, store, registry, now,
    collectEvidence, readAttemptEvidence,
    collectConsentInputs: () => formsConsentInputs(),
    exportData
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
    costAcknowledgement: true,
    privacyAcknowledgement: true
  });

  return deepFreeze({
    manager, engine, store, now, github: gh, cloudflare: cf,
    session, expected, registry, consentFor,
    swapRegistry: next => { inner = next; }
  });
}

// The trusted server export function: reads the customer's own data from
// their provider account and hands it to the owner. In rehearsal it reports
// digests and counts only — never content.
export function defaultExportData({ manifest, resourceKeys }) {
  return Promise.resolve({
    digest: digestOf({
      kind: 'ws5-export-rehearsal',
      site: manifest.fence.site.id,
      resources: [...resourceKeys].sort()
    }),
    bytes: 4096,
    fileCount: 3,
    delivery: 'Downloaded from your own provider account'
  });
}

// ---------------------------------------------------------- customer actions

function liveRecord(adapter, resourceKey) {
  const record = [...adapter.state.values()]
    .findLast(entry => entry.resourceKey === resourceKey && !entry.deleted);
  return record ?? null;
}

// A customer with provider access commits over what the verified run
// published: the resource's content digest and revision move past the
// approved run's receipt.
export function customerModifiesResource(adapter, resourceKey,
  { digest = 'f'.repeat(64), revision = 'customer-commit-999' } = {}) {
  const record = liveRecord(adapter, resourceKey);
  if (!record) throw new Error('no live provider record for ' + resourceKey);
  record.outputDigest = digest;
  record.revision = revision;
  return record;
}

// A customer removes the resource through their provider's own console.
export function customerDeletesResource(adapter, resourceKey) {
  const record = liveRecord(adapter, resourceKey);
  if (!record) throw new Error('no live provider record for ' + resourceKey);
  record.deleted = true;
  return record;
}

// A customer replaces the resource with a fresh one: same deterministic
// name, new provider id.
export function customerReplacesResource(adapter, resourceKey,
  { resourceId = 'customer-made-1' } = {}) {
  const record = liveRecord(adapter, resourceKey);
  if (!record) throw new Error('no live provider record for ' + resourceKey);
  record.resourceId = resourceId;
  return record;
}

export function identityFor({ manifest, service, resourceKey }) {
  const descriptor = getService(service).resources.find(resource => resource.key === resourceKey);
  const target = manifest.resources.find(entry => entry.key === resourceKey);
  return resourceIdentity({
    fence: manifest.fence, serviceId: service, descriptor, params: target.params
  });
}

// Pre-seed a provider with a resource the run will find and reuse: the
// resource pre-exists the approved run, and the run's adapter reports
// `reused` instead of `applied`.
export function preExistingResource({ adapter, manifest, service, resourceKey }) {
  const identity = identityFor({ manifest, service, resourceKey });
  adapter.state.set(identity.idempotencyKey, {
    service, resourceKey,
    approvalDigest: 'pre-existing-approval',
    resourceName: identity.providerName,
    resourceId: 'pre-existing-' + resourceKey,
    revision: 'pre-existing-rev',
    outputDigest: digestOf({ preExisting: resourceKey }),
    deleted: false
  });
  return identity;
}
