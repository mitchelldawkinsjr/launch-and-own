// WS14 — independent security/resilience harness.
//
// Deliberately independent of the M1-M3 authors' own test fixtures: this file
// imports only the production contract entry points (`src/ws2-provisioning`,
// `src/ws3-security`, `onboarding/ws4-orchestration`,
// `onboarding/ws5-lifecycle`) and builds its own manifests, mock providers,
// live-tenant evidence, clock and customer-runtime environments (a form D1 and
// a chatbot D1 over the shipped schemas, plus the chatbot Worker bindings). If
// a scenario passes here it passed against the shipped modules, not against a
// fixture tuned to the implementation — including the WS11 author's offline
// demo harness, which is named on the independence scan's implementer list.
//
// No network, no credential, no secret material. The mock providers are the
// only write surface, and every invocation is counted so a scenario can prove
// what reached the adapter boundary.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { handle as chatbotHandle } from '../../assistant/chatbot/worker.mjs';
import { CUSTOMER_FORM_WORKER_SOURCE } from '../../pipeline/customer-form-worker-source.mjs';
import { CUSTOMER_FORM_SCHEMA_SQL } from '../../pipeline/forms-provider-plan.mjs';
import {
  OPERATIONS,
  OPERATION_IDS,
  createServiceManifest,
  digestOf,
  getService,
  manualRequirements,
  resourceIdentity,
  transitiveDependencies
} from '../../src/ws2-provisioning/index.mjs';
import {
  PROVIDERS,
  listScopes,
  requiredScopesForService
} from '../../src/ws3-security/index.mjs';
import {
  buildConsentRecords,
  createMemoryJobStore,
  createProviderRegistry,
  createProvisioningEngine
} from '../../onboarding/ws4-orchestration/index.mjs';
import { createLifecycleManager } from '../../onboarding/ws5-lifecycle/index.mjs';

export const NOW = 1_760_000_000;

// --------------------------------------------------------------- tenant fence

export function makeFence(overrides = {}) {
  return {
    owner: {
      provider: 'github',
      id: overrides.ownerId ?? 4242,
      login: overrides.ownerLogin ?? 'willow-owner'
    },
    account: {
      provider: 'cloudflare',
      accountId: overrides.accountId ?? 'a'.repeat(32)
    },
    site: {
      id: overrides.siteId ?? 'site_willow',
      slug: overrides.siteSlug ?? 'willow-studio'
    }
  };
}

export const FENCE = makeFence();

// A second, real-shaped tenant for cross-tenant refusals.
export const OTHER_FENCE = makeFence({
  ownerId: 9999,
  ownerLogin: 'other-owner',
  accountId: 'd'.repeat(32),
  siteId: 'site_other',
  siteSlug: 'other-studio'
});

const ARTIFACT = Object.freeze({
  kind: 'zip', digest: 'c0ffee'.padEnd(64, '0'), bytes: 18432, fileCount: 4
});

const file = (path, hash) => Object.freeze({
  path, sha256: hash.padEnd(64, '1'), bytes: 512
});
const commit = (message, files) => Object.freeze({
  branch: 'main', expectedHeadOid: '0'.repeat(40), message, files: Object.freeze(files)
});

// Reviewed resource params, derived from the fence exactly as the trusted
// server would. They are not copied from any implementer fixture.
export function resourcesFor(serviceId, fence = FENCE) {
  const hostname = fence.site.slug + '.example';
  const params = {
    zip_launch: {
      repository: { private: true, description: 'Willow Studio customer site' },
      files: commit('Launch Willow Studio', [file('public/index.html', 'a')]),
      pages_project: {
        productionBranch: 'main', analytics: true, buildCommand: '',
        destinationDir: 'public', rootDir: '/'
      },
      analytics_site: { hostname }
    },
    forms: {
      turnstile_widget: { domains: [hostname], mode: 'managed' },
      database: {},
      schema: { databaseKey: 'database', schemaSha256: 'd'.repeat(64) },
      worker: {
        sourceSha256: 'e'.repeat(64),
        bindingsDigest: 'f'.repeat(64),
        compatibilityDate: '2026-01-01'
      },
      site_connection: commit('Connect the contact form', [file('public/index.html', 'c')])
    },
    domain: { pages_domain: { hostname } },
    redirects: {
      redirects_file: commit('Add redirects', [file('public/_redirects', 'd')])
    },
    email_routing: {
      email_rule: { hostname, alias: 'contact', destination: 'owner@' + hostname }
    },
    analytics: { analytics_site: { hostname } },
    previews: { preview_policy: {} }
  };
  if (!params[serviceId]) throw new Error('WS14 harness has no params for ' + serviceId);
  return params[serviceId];
}

export function factsFor(serviceId, overrides = {}) {
  const policy = getService(serviceId).factPolicy;
  return {
    providerPlan: 'free',
    retentionDays: policy.retentionDays.min,
    ...overrides,
    manualStepsAcknowledged: manualRequirements(serviceId).map(step => step.id)
  };
}

export function makeManifest(serviceId, { fence = FENCE, resources, facts = {}, kind, base } = {}) {
  return createServiceManifest({
    service: serviceId,
    fence,
    kind,
    base,
    resources: resources ?? resourcesFor(serviceId, fence),
    artifact: kind !== 'uninstall' && ['zip_launch', 'forms', 'redirects'].includes(serviceId)
      ? ARTIFACT : undefined,
    facts: factsFor(serviceId, facts)
  });
}

export function makeSnapshot({ fence = FENCE, observedAt = NOW, expiresAt = NOW + 600,
  plan = 'free', githubScopes, cloudflareScopes, connected = {} } = {}) {
  return {
    v: 1,
    fence,
    observedAt,
    expiresAt,
    providers: {
      github: {
        connected: connected.github ?? true,
        plan: 'free',
        scopes: githubScopes ?? providerScopesFor('github', 'zip_launch'),
        features: {}
      },
      cloudflare: {
        connected: connected.cloudflare ?? true,
        plan,
        scopes: cloudflareScopes ?? providerScopesFor('cloudflare', 'zip_launch'),
        features: { web_analytics: true },
        accountId: fence.account.accountId
      }
    }
  };
}

// The scope catalogue's own assignment, not a hand-written list.
const SCOPE_PROVIDER = new Map(PROVIDERS.flatMap(provider =>
  listScopes(provider).map(scope => [scope.id, provider])));

export function providerOfScope(scope) {
  return SCOPE_PROVIDER.get(scope) ?? null;
}

export function providerScopesFor(provider, serviceId) {
  const required = requiredScopesForService(serviceId, { includeDependencies: true });
  return required
    .filter(scope => providerOfScope(scope) === provider)
    .sort();
}

// ------------------------------------------------------------- mock providers

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// An independent mock provider. It implements every registered operation for
// its provider in the WS2 adapter shape and keeps truthful state: an applied
// idempotency key is found by observe(); a removal marks it deleted; a second
// apply of the same identity reports `reused`.
//
// `script` is `{ [operationId]: [outcome, ...] }`; one outcome is consumed per
// call (the last repeats). Outcomes: 'applied', 'unknown' (never reached the
// provider), 'unknown_applied' (committed, response lost), 'throw',
// { code, retryable } (a known provider failure).
export function createMockProvider(provider, { id = 'ws14-' + provider, script = {} } = {}) {
  const state = new Map();
  const calls = [];
  const settled = new Set();
  const queues = new Map(Object.entries(script).map(([operationId, list]) => [operationId, [...list]]));
  let counter = 0;

  const next = operationId => {
    const queue = queues.get(operationId);
    if (!queue || queue.length === 0) return 'applied';
    return queue.length > 1 ? queue.shift() : queue[0];
  };
  const note = (method, context, extra = {}) => calls.push({
    method,
    operationId: context.operationId,
    resourceKey: context.identity.resourceKey,
    idempotencyKey: context.identity.idempotencyKey,
    ...extra
  });
  // A Pages project hashes the linked repository id and the GitHub commit it
  // serves, so the Cloudflare rehearsal reads the GitHub provider's state.
  let peer = null;
  const findRecord = resourceKey => {
    for (const [, record] of state) {
      if (record.resourceKey === resourceKey && !record.deleted) return record;
    }
    if (peer) {
      for (const [, record] of peer.state) {
        if (record.resourceKey === resourceKey && !record.deleted) return record;
      }
    }
    return null;
  };
  const recordFor = context => {
    const identity = context.identity;
    counter += 1;
    if (context.operationId === 'github.files.commit') {
      const repository = findRecord('repository');
      const revision = digestOf({ files: context.params.files, approval: context.approvalDigest })
        .slice(0, 40);
      return {
        resourceKey: identity.resourceKey,
        resourceName: identity.providerName,
        resourceId: repository ? repository.resourceId : 'res-repository',
        outputDigest: digestOf({ files: context.params.files }),
        revision,
        deleted: false
      };
    }
    if (context.operationId === 'cloudflare.pages.project.create') {
      const files = findRecord('files');
      const repository = findRecord('repository');
      return {
        resourceKey: identity.resourceKey,
        resourceName: identity.providerName,
        resourceId: 'res-pages-' + String(counter),
        outputDigest: digestOf({
          repositoryId: repository ? repository.resourceId : 'res-repository',
          params: context.params
        }),
        revision: files ? files.revision : null,
        deleted: false
      };
    }
    return {
      resourceKey: identity.resourceKey,
      resourceName: identity.providerName,
      resourceId: 'res-' + digestOf(identity.idempotencyKey).slice(0, 12),
      outputDigest: digestOf(context.params),
      revision: 'rev-' + String(counter),
      deleted: false
    };
  };
  const providerOf = record => ({
    provider,
    resourceId: record.resourceId,
    resourceName: record.resourceName
  });

  const implementations = {};
  for (const operationId of OPERATION_IDS.filter(candidate =>
    OPERATIONS[candidate].provider === provider)) {
    const effect = OPERATIONS[operationId].effect;
    implementations[operationId] = Object.freeze({
      v: 1,
      operation: operationId,
      preflight: async () => ({ ok: true, observations: [] }),
      apply: effect === 'delete' ? null : async (context, { attemptId } = {}) => {
        if (attemptId) settled.add(attemptId);
        note('apply', context);
        const outcome = next(operationId);
        if (outcome === 'throw') throw new Error('ws14 transport dropped before the provider answered');
        if (outcome === 'unknown' || outcome === 'unknown_applied') {
          if (outcome === 'unknown_applied') {
            state.set(context.identity.idempotencyKey, recordFor(context));
          }
          return { outcome: 'unknown', provider: null, output: null, error: null };
        }
        if (isPlainObject(outcome)) {
          return { outcome: 'failed', provider: null, output: null, error: outcome };
        }
        const existing = state.get(context.identity.idempotencyKey);
        if (existing && !existing.deleted && existing.resourceName === context.identity.providerName) {
          return {
            outcome: 'reused',
            provider: providerOf(existing),
            output: { digest: existing.outputDigest, revision: existing.revision },
            error: null
          };
        }
        const record = recordFor(context);
        state.set(context.identity.idempotencyKey, record);
        return {
          outcome: 'applied',
          provider: providerOf(record),
          output: { digest: record.outputDigest, revision: record.revision },
          error: null
        };
      },
      observe: async context => {
        note('observe', context);
        const outcome = next(operationId);
        if (outcome === 'observe_error') {
          return { found: false, provider: null, output: null,
            error: { code: 'ws14_observe_failed', retryable: true } };
        }
        if (outcome === 'observe_absent' || outcome === 'absent') {
          return { found: false, provider: null, output: null, error: null };
        }
        const record = state.get(context.identity.idempotencyKey);
        if (!record || record.deleted || record.resourceName !== context.identity.providerName) {
          return { found: false, provider: null, output: null, error: null };
        }
        return {
          found: true,
          provider: providerOf(record),
          output: { digest: record.outputDigest, revision: record.revision },
          error: null
        };
      },
      remove: effect === 'delete' ? async (context, { attemptId, targetProvider } = {}) => {
        if (attemptId) settled.add(attemptId);
        note('remove', context, { targetResourceId: targetProvider?.resourceId ?? null });
        const outcome = next(operationId);
        const record = state.get(context.identity.idempotencyKey);
        if (targetProvider && record?.resourceId !== targetProvider.resourceId) {
          return { outcome: 'failed', provider: null, output: null,
            error: { code: 'delete_target_changed', retryable: false } };
        }
        if (outcome === 'throw') throw new Error('ws14 transport dropped before the removal answered');
        if (outcome === 'unknown' || outcome === 'unknown_applied') {
          if (outcome === 'unknown_applied' && record) record.deleted = true;
          return {
            outcome: 'unknown',
            provider: record ? providerOf(record) : null,
            output: null,
            error: null
          };
        }
        if (isPlainObject(outcome)) {
          return { outcome: 'failed', provider: null, output: null, error: outcome };
        }
        if (!record || record.deleted) {
          return { outcome: 'failed', provider: null, output: null,
            error: { code: 'resource_absent', retryable: false } };
        }
        record.deleted = true;
        record.removalApproval = context.approvalDigest;
        return { outcome: 'deleted', provider: providerOf(record),
          output: { digest: null, revision: null }, error: null };
      } : null
    });
  }

  const adapter = Object.freeze({ v: 1, id, provider, implementations: Object.freeze(implementations) });

  return Object.freeze({
    adapter,
    state,
    calls,
    link(other) { peer = other; },
    holds: key => {
      const record = state.get(key);
      return Boolean(record && !record.deleted);
    },
    recordFor: key => state.get(key) ?? null,
    applyCount: () => calls.filter(call => call.method === 'apply').length,
    removeCount: () => calls.filter(call => call.method === 'remove').length,
    observeCount: () => calls.filter(call => call.method === 'observe').length,
    resetCalls: () => { calls.length = 0; }
  });
}

// ------------------------------------------------------------- live evidence

// Live tenant evidence derived from the mock providers' own state. The
// session/grants are mutable so a scenario can revoke a scope, expire a
// session or re-key the account mid-flight and see the real fence refuse.
export function createEvidenceReader({ providers, session, appliedServicesFor }) {
  return async function collectEvidence({ manifest, baseManifest, at }) {
    const live = session.current();
    const service = getService(manifest.service);
    const source = manifest.kind === 'uninstall' ? (baseManifest ?? manifest) : manifest;
    const grants = session.grants(manifest);
    const resources = service.resources
      .filter(descriptor => !descriptor.manual)
      .filter(descriptor => manifest.resources.some(entry => entry.key === descriptor.key))
      .map(descriptor => {
        const entry = source.resources.find(resource => resource.key === descriptor.key);
        const identity = resourceIdentity({
          fence: source.fence,
          serviceId: manifest.service,
          descriptor,
          params: entry?.params ?? {}
        });
        const provider = providers[descriptor.provider];
        const found = provider.holds(identity.idempotencyKey);
        const record = found ? provider.recordFor(identity.idempotencyKey) : null;
        const resource = {
          key: descriptor.key,
          provider: descriptor.provider,
          name: identity.providerName,
          found,
          resourceId: record ? record.resourceId : null,
          identityDigest: identity.identityDigest
        };
        if (descriptor.provider === 'github') {
          resource.ownerId = live.ownerId;
          resource.ownerLogin = live.ownerLogin;
        } else {
          resource.accountId = live.accountId;
        }
        return resource;
      });
    return {
      v: 1,
      authenticated: live.authenticated,
      observedAt: live.observedAt ?? at,
      expiresAt: live.expiresAt,
      siteId: manifest.fence.site.id,
      appliedServices: appliedServicesFor(manifest),
      session: {
        hash: live.sessionHash,
        ownerId: live.ownerId,
        ownerLogin: live.ownerLogin,
        accountId: live.accountId,
        authorizationEpoch: live.authorizationEpoch,
        expiresAt: live.sessionExpiresAt ?? live.expiresAt
      },
      grants,
      resources
    };
  };
}

// --------------------------------------------------------------- the harness

export function clock(startAt = NOW) {
  let offset = 0;
  const read = () => {
    offset += 1;
    return startAt + offset;
  };
  read.advance = seconds => { offset += seconds; };
  return read;
}

const SESSION_HASH = 'b'.repeat(64);
export const AUTHORIZATION_EPOCH = 7;

export function createHarness({
  fence = FENCE,
  startAt = NOW,
  script = {},
  session: sessionOverrides = {},
  usage: usageOverrides = null,
  budgetAcknowledged = false
} = {}) {
  const github = createMockProvider('github', { script: script.github });
  const cloudflare = createMockProvider('cloudflare', { script: script.cloudflare });
  cloudflare.link(github);
  const providers = { github, cloudflare };
  const now = clock(startAt);
  const store = createMemoryJobStore();

  const state = {
    authenticated: sessionOverrides.authenticated ?? true,
    ownerId: sessionOverrides.ownerId ?? fence.owner.id,
    ownerLogin: sessionOverrides.ownerLogin ?? fence.owner.login,
    accountId: sessionOverrides.accountId ?? fence.account.accountId,
    authorizationEpoch: sessionOverrides.authorizationEpoch ?? AUTHORIZATION_EPOCH,
    sessionHash: sessionOverrides.sessionHash ?? SESSION_HASH,
    expiresAt: sessionOverrides.expiresAt ?? startAt + 600,
    sessionExpiresAt: sessionOverrides.sessionExpiresAt ?? startAt + 600
  };

  // Grants are computed from the WS3 catalogue per manifest service, so a
  // revoked scope is a real removal from what the fence expects.
  const revoked = new Set(sessionOverrides.revokedScopes ?? []);
  const grantExpiresAt = () => sessionOverrides.grantExpiresAt ?? now() + 600;
  const session = {
    current: () => ({ ...state }),
    grants(manifest) {
      const scopes = [...new Set([
        ...providerScopesFor('github', manifest.service),
        ...providerScopesFor('cloudflare', manifest.service),
        ...(sessionOverrides.extraScopes ?? [])
      ])].filter(scope => !revoked.has(scope));
      return {
        github: {
          connected: sessionOverrides.githubConnected ?? true,
          expiresAt: grantExpiresAt(),
          scopes: scopes.filter(scope => providerScopesFor('github', manifest.service).includes(scope))
        },
        cloudflare: {
          connected: sessionOverrides.cloudflareConnected ?? true,
          expiresAt: grantExpiresAt(),
          scopes: scopes.filter(scope => providerScopesFor('cloudflare', manifest.service).includes(scope))
        }
      };
    }
  };
  const revokeScope = scope => revoked.add(scope);
  const restoreScope = scope => revoked.delete(scope);

  const appliedServicesFor = manifest => {
    const live = store.snapshot().jobs
      .filter(job => job.fenceDigest === digestOf(manifest.fence) &&
        job.decision === 'provision' && job.phase === 'live')
      .map(job => job.service);
    return [...new Set([...transitiveDependencies(manifest.service), manifest.service, ...live])].sort();
  };

  const collectEvidence = createEvidenceReader({ providers, session, appliedServicesFor });

  const consent = (manifest, overrides = {}) => {
    const reviewed = getService(manifest.service).factPolicy.costReview.includes('reviewed');
    return buildConsentRecords({
      manifest,
      now: now(),
      ...(reviewed
        ? {
            planEvidence: overrides.planEvidence ?? planEvidence({ fence, now: startAt }),
            usage: overrides.usage ?? usageOverrides ?? usageFor(manifest.service)
          }
        : {}),
      costAcknowledgement: overrides.costAcknowledgement ?? reviewed,
      privacyAcknowledgement: true,
      budgetAcknowledged: overrides.budgetAcknowledged ?? budgetAcknowledged
    });
  };

  const consentInputs = manifest => ({
    planEvidence: planEvidence({ fence, now: startAt }),
    usage: usageOverrides ?? usageFor(manifest.service),
    budgetAcknowledged
  });

  const registry = createProviderRegistry({
    adapters: { github: github.adapter, cloudflare: cloudflare.adapter }
  });

  const engine = createProvisioningEngine({
    registry,
    store,
    now,
    collectEvidence,
    collectConsentInputs: ({ manifest }) => consentInputs(manifest),
    readAttemptEvidence: ({ context, receipt }) => {
      const provider = providers[context.identity.provider];
      const record = provider.recordFor(context.identity.idempotencyKey);
      return {
        settled: provider.calls.some(call =>
          call.method !== 'observe' && call.idempotencyKey === context.identity.idempotencyKey) ||
          provider.state.has(context.identity.idempotencyKey),
        attemptId: receipt.receiptId,
        approvalDigest: receipt.approvalDigest,
        idempotencyKey: context.identity.idempotencyKey,
        providerResourceId: record?.resourceId,
        outputDigest: record?.outputDigest
      };
    }
  });

  const manager = createLifecycleManager({
    engine,
    store,
    registry,
    now,
    collectEvidence,
    collectConsentInputs: ({ manifest }) => consentInputs(manifest),
    readAttemptEvidence: ({ context, receipt }) => {
      const provider = providers[context.identity.provider];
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
    },
    exportData: defaultExportData,
    clickTtlSeconds: 600,
    exportTtlSeconds: 600
  });

  const expected = () => ({
    authorizationEpoch: state.authorizationEpoch,
    sessionHash: state.sessionHash
  });

  const api = {
    fence, providers, github, cloudflare, store, engine, manager, now,
    registry, collectEvidence, state, session, consent, expected,
    snapshot: (options = {}) => makeSnapshot({
      fence, observedAt: now(), ...options,
      githubScopes: options.githubScopes ?? providerScopesFor('github', options.serviceId ?? 'zip_launch'),
      cloudflareScopes: options.cloudflareScopes ??
        providerScopesFor('cloudflare', options.serviceId ?? 'zip_launch')
    }),
    revokeScope,
    restoreScope,
    advance(seconds) {
      if (!Number.isSafeInteger(seconds) || seconds < 0) throw new Error('advance needs whole seconds');
      now.advance(seconds);
    },
    writeCounts: () => ({
      github: api.github.applyCount() + api.github.removeCount(),
      cloudflare: api.cloudflare.applyCount() + api.cloudflare.removeCount()
    }),
    totalWriteCount: () =>
      api.github.applyCount() + api.github.removeCount() +
      api.cloudflare.applyCount() + api.cloudflare.removeCount(),
    resetCalls() { api.github.resetCalls(); api.cloudflare.resetCalls(); }
  };
  return Object.freeze(api);
}

export function planEvidence({ fence = FENCE, now = NOW, plan = 'free', accountId } = {}) {
  return {
    provider: 'cloudflare',
    plan,
    accountId: accountId ?? fence.account.accountId,
    observedAt: now,
    expiresAt: now + 600
  };
}

export function usageFor(serviceId) {
  if (serviceId === 'assistant') {
    return {
      workers: { invocationsPerDay: 1000, cpuMsMax: 8 },
      d1: { rowsReadPerDay: 1000, rowsWrittenPerDay: 100, storageMbMax: 50,
        storageGbTotal: 1, databases: 2 },
      ai: { neuronsPerDay: 1000 }
    };
  }
  return {
    workers: { invocationsPerDay: 1000, cpuMsMax: 8 },
    d1: { rowsReadPerDay: 1000, rowsWrittenPerDay: 100, storageMbMax: 50,
      storageGbTotal: 1, databases: 2 }
  };
}

export const QUOTA_EXHAUSTED_USAGE = Object.freeze({
  workers: Object.freeze({ invocationsPerDay: 1_000_000, cpuMsMax: 8 }),
  d1: Object.freeze({ rowsReadPerDay: 9_000_000, rowsWrittenPerDay: 100,
    storageMbMax: 50, storageGbTotal: 1, databases: 10 })
});

// ------------------------------------------------------- end-to-end shortcuts

// Begin → review → authorize for a provision job. Returns the exact envelopes
// so a scenario can drive the next phase itself.
export async function startProvision(harness, serviceId, {
  jobId = 'ws14-job-' + serviceId.replace(/_/g, '-'),
  manifest = makeManifest(serviceId, { fence: harness.fence }),
  approvalId = 'ab'.repeat(16),
  consent,
  usage
} = {}) {
  const snapshot = harness.snapshot({ serviceId });
  const begin = await harness.manager.beginActivation({
    jobId, manifest, snapshot, clickKey: 'click-' + serviceId + '-0001'
  });
  const accepted = consent ?? harness.consent(manifest, usage ? { usage } : {});
  const review = await harness.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId, consent: accepted
  });
  return { jobId, manifest, preflight: begin.report, consent: accepted, review,
    approval: review.result.approvalRequest, begin };
}

export async function authorizeProvision(harness, start) {
  return harness.manager.authorizeJob({
    jobId: start.jobId,
    manifest: start.manifest,
    preflight: start.preflight,
    approval: start.approval,
    consent: start.consent,
    expected: harness.expected()
  });
}

export async function runProvision(harness, start, authorized) {
  return harness.manager.runJob({
    jobId: start.jobId,
    manifest: start.manifest,
    preflight: start.preflight,
    approval: start.approval,
    execution: authorized.result.execution,
    expected: harness.expected()
  });
}

export async function verifyProvision(harness, start) {
  return harness.manager.verifyJob({
    jobId: start.jobId,
    manifest: start.manifest,
    preflight: start.preflight,
    approval: start.approval
  });
}

// A complete, verified provision through the shared lifecycle.
export async function provisionLive(harness, serviceId, options = {}) {
  const start = await startProvision(harness, serviceId, options);
  const authorized = await authorizeProvision(harness, start);
  const run = await runProvision(harness, start, authorized);
  const verified = await verifyProvision(harness, start);
  if (verified.result?.verified !== true) {
    throw new Error('WS14 harness: ' + serviceId + ' did not verify live: ' +
      JSON.stringify(verified.result?.code ?? verified.status));
  }
  return { ...start, authorized, run, verified };
}

export function defaultExportData({ manifest, resourceKeys } = {}) {
  return resourceKeys.map(resourceKey => ({
    resourceKey,
    digest: digestOf({ manifest: manifest.manifestDigest ?? '', resourceKey }),
    count: 1
  }));
}

/**
 * Per-resource provider apply counts. A resume that re-dispatched a completed
 * step would still look successful to the mock (a repeat apply reports
 * `reused`), so a probe that certifies "no duplicate write" has to count the
 * calls, not the outcomes.
 */
export function applyCounts(harness) {
  const counts = {};
  for (const providerId of ['github', 'cloudflare']) {
    for (const call of harness[providerId].calls) {
      if (call.method !== 'apply') continue;
      counts[call.resourceKey] = (counts[call.resourceKey] ?? 0) + 1;
    }
  }
  return counts;
}

// ------------------------------------------------- customer-owned runtimes
//
// The ownership promise is that a customer's deployed Worker keeps working
// without Launch & Own's hosted Worker, origin, credentials or onboarding
// provisioning modules. These helpers walk the *transitive import closure* of
// each shipped customer runtime entry point — the deployable form Worker
// source, the public chatbot Worker and the private assistant Worker — and
// then exercise the form and chatbot Workers with customer bindings only,
// behind a fetch trap that refuses any central host. The chatbot's database
// and environment are built here over the shipped schema.sql; the WS11
// author's demo harness is not used.

const RUNTIME_ROOT = new URL('../../', import.meta.url);

// The entry points of the shipped customer runtimes. The form Worker ships as
// a self-contained deployable string; scanning its whole module file is
// strictly conservative (the deployed string is a subset of the file).
export const CUSTOMER_RUNTIME_ENTRIES = Object.freeze([
  'pipeline/customer-form-worker-source.mjs',
  'assistant/chatbot/worker.mjs',
  'assistant/worker.mjs'
]);

// The shared onboarding libraries the private assistant bundles into the
// customer's own deployment. They are bundled code shipped *with* the
// assistant into the customer's account, not a dependency on anything
// Launch & Own hosts. They are allowlisted by exact path — any other
// onboarding or M1-M3 module imported by a customer runtime fails the
// inspection.
export const BUNDLED_ONBOARDING_LIBRARIES = Object.freeze([
  'onboarding/ui.mjs',
  'onboarding/edit-review.mjs',
  'onboarding/visual-editor.mjs',
  'onboarding/website-zip.mjs',
  'onboarding/design/stitch-tokens.css.mjs'
]);

// Import and re-export specifiers, including the multi-line
// `import {\n  a,\n  b\n} from '...'` and `export ... from '...'` forms a
// single-line, import-only parser would miss.
const IMPORT_SPECIFIER_PATTERNS = Object.freeze([
  /\bimport\s+(?:type\s+)?['"]([^'"]+)['"]/g,
  /\bimport\s+(?:type\s+)?[\w$*{},\s]+?\s+from\s+['"]([^'"]+)['"]/g,
  /\bexport\s+(?:type\s+)?\{[^{}]*\}\s*from\s+['"]([^'"]+)['"]/g,
  /\bexport\s+(?:type\s+)?\*(?:\s+as\s+[\w$]+)?\s*from\s+['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g
]);

export function runtimeImportSpecifiers(text) {
  const found = new Set();
  for (const pattern of IMPORT_SPECIFIER_PATTERNS) {
    for (const match of String(text).matchAll(pattern)) found.add(match[1]);
  }
  return [...found];
}

/**
 * Remove JS comments while preserving string, template and regex literals, so
 * a comment that merely *mentions* a central host is not mistaken for a
 * dependency on it: a comment cannot make a call. A `/` is treated as the
 * start of a regex literal (with character classes and escapes) exactly when
 * the last significant token allows one — a keyword or operator — and as
 * division when it follows an identifier, a closing bracket or a literal. The
 * shipped sources do contain regex literals with embedded quotes (e.g.
 * onboarding/ui.mjs's provider-link matcher), and a lexer that ignored them
 * would misread everything after the first such literal.
 */
export function stripJsComments(text) {
  let out = '';
  let state = 'code';
  let i = 0;
  // The last significant token, used to tell a regex literal from a division.
  // `kind` is 'none' (start of file or after a comment), 'word' or 'char'.
  let lastKind = 'none';
  let lastValue = '';
  let inWord = false;
  const REGEX_MAY_FOLLOW_CHARS = new Set(['(', '{', '[', '}', ',', ';', ':', '=', '<', '>',
    '!', '?', '&', '|', '+', '-', '*', '%', '~', '^', '=>']);
  const REGEX_MAY_FOLLOW_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of',
    'new', 'delete', 'void', 'case', 'do', 'else', 'yield', 'await', 'throw']);
  const resetToken = () => { lastKind = 'none'; lastValue = ''; inWord = false; };
  const regexAllowed = () =>
    lastKind === 'none' ||
    (lastKind === 'word' && REGEX_MAY_FOLLOW_WORDS.has(lastValue)) ||
    (lastKind === 'char' && REGEX_MAY_FOLLOW_CHARS.has(lastValue));
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1] ?? '';
    if (state === 'code') {
      if (/\s/.test(char)) { out += char; inWord = false; i += 1; continue; }
      if (/[\w$]/.test(char)) {
        if (!inWord) { lastKind = 'word'; lastValue = ''; inWord = true; }
        lastValue += char;
        out += char;
        i += 1;
        continue;
      }
      if (char === '/' && next === '/') { state = 'line'; out += '  '; resetToken(); i += 2; continue; }
      if (char === '/' && next === '*') { state = 'block'; out += '  '; resetToken(); i += 2; continue; }
      if (char === '/' && regexAllowed()) {
        state = 'regex';
        out += char;
        resetToken();
        i += 1;
        continue;
      }
      if (char === "'") { state = 'squote'; out += char; resetToken(); i += 1; continue; }
      if (char === '"') { state = 'dquote'; out += char; resetToken(); i += 1; continue; }
      if (char === '`') { state = 'template'; out += char; resetToken(); i += 1; continue; }
      lastKind = 'char';
      lastValue = char === '=' && next === '>' ? '=>' : char;
      inWord = false;
      out += lastValue === '=>' ? char + next : char;
      i += lastValue === '=>' ? 2 : 1;
      continue;
    }
    if (state === 'line') {
      out += char === '\n' ? '\n' : ' ';
      if (char === '\n') state = 'code';
      i += 1;
      continue;
    }
    if (state === 'block') {
      if (char === '*' && next === '/') { state = 'code'; out += '  '; i += 2; continue; }
      out += char === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }
    if (state === 'regex') {
      // Copy the literal verbatim; track escapes and character classes so the
      // closing `/` is the real one.
      if (char === '\\') { out += char + next; i += 2; continue; }
      if (char === '[') { state = 'regexClass'; out += char; i += 1; continue; }
      if (char === '/') {
        state = 'code';
        lastKind = 'char';
        lastValue = '/';
        inWord = false;
        out += char;
        i += 1;
        continue;
      }
      out += char;
      i += 1;
      continue;
    }
    if (state === 'regexClass') {
      if (char === '\\') { out += char + next; i += 2; continue; }
      if (char === ']') { state = 'regex'; out += char; i += 1; continue; }
      out += char;
      i += 1;
      continue;
    }
    // Inside a string or template literal: copy verbatim (an escaped
    // character never closes the literal).
    if (char === '\\') { out += char + next; i += 2; continue; }
    const closing = state === 'squote' ? "'" : state === 'dquote' ? '"' : '`';
    if (char === closing) {
      state = 'code';
      lastKind = 'char';
      lastValue = closing;
      inWord = false;
    }
    out += char;
    i += 1;
  }
  return out;
}

function resolveRelative(fromPath, specifier) {
  if (!specifier.startsWith('.')) return specifier;
  const directory = fromPath.split('/').slice(0, -1).join('/');
  const parts = [];
  for (const part of (directory + '/' + specifier).split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

function readRuntimeText(url) {
  return readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
}

/**
 * The transitive import closure of the shipped customer runtime entry points.
 * A relative import that cannot be read from the repository is a hard error:
 * a runtime whose graph cannot be walked cannot be certified.
 */
export function customerRuntimeClosure({ read = null } = {}) {
  const readSource = read ?? (path => readRuntimeText(new URL(path, RUNTIME_ROOT)));
  const byPath = new Map();
  const queue = [...CUSTOMER_RUNTIME_ENTRIES];
  const unresolved = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (byPath.has(current)) continue;
    let text;
    try {
      text = readSource(current);
    } catch {
      unresolved.push(current);
      continue;
    }
    byPath.set(current, text);
    for (const specifier of runtimeImportSpecifiers(text)) {
      if (!specifier.startsWith('.')) continue;
      const resolved = resolveRelative(current, specifier);
      if (!byPath.has(resolved) && !queue.includes(resolved)) queue.push(resolved);
    }
  }
  if (unresolved.length > 0) {
    const error = new Error(
      'customer runtime import(s) could not be read: ' + unresolved.sort().join(', '));
    error.code = 'runtime_import_unresolved';
    throw error;
  }
  return [...byPath.entries()].map(([path, text]) => Object.freeze({ path, text }));
}

/** The shipped customer runtime sources the independence probe inspects. */
export function customerRuntimeSources() {
  return customerRuntimeClosure();
}

/**
 * The hosted onboarding and bridge hosts, read from the shipped Worker config
 * rather than hard-coded, plus their registrable root so a customer runtime
 * cannot depend on any `*.360web.cloud` surface.
 */
export function centralHosts() {
  const config = readRuntimeText(new URL('../../onboarding/wrangler.jsonc', import.meta.url));
  const urls = new Set();
  for (const match of config.matchAll(/"(?:ONBOARDING_ORIGIN|BRIDGE_ORIGIN)"\s*:\s*"(https?:\/\/[^"]+)"/g)) {
    urls.add(new URL(match[1]).hostname.toLowerCase());
  }
  if (urls.size < 2) {
    throw new Error('centralHosts: the onboarding config does not name both central origins');
  }
  const roots = new Set();
  for (const host of urls) {
    const labels = host.split('.');
    roots.add(labels.length >= 2 ? labels.slice(-2).join('.') : host);
  }
  return Object.freeze({ hosts: Object.freeze([...urls].sort()), roots: Object.freeze([...roots].sort()) });
}

/** Bindings that only exist in the hosted Worker and never in a customer deployment. */
export const CENTRAL_BINDINGS = Object.freeze([
  'ONBOARDING_ORIGIN',
  'BRIDGE_ORIGIN',
  'ONBOARDING_LIMITER',
  'ONBOARDING_DB'
]);

/**
 * Inspect customer runtime source text for a dependency on Launch & Own's
 * hosted product: a central host or central binding in *code* (comments are
 * not dependencies and are stripped first), or an import of any onboarding or
 * M1-M3 module beyond the named shared bundled libraries. `sources` is
 * `[{ path, text }]`, so a negative control can plant a dependency and prove
 * the inspector is not vacuous.
 */
export function inspectCustomerRuntime({ sources = customerRuntimeSources(), roots } = {}) {
  const central = roots ?? centralHosts().roots;
  const problems = [];
  const bundled = new Set();
  for (const source of sources) {
    if (!source || typeof source.path !== 'string' || typeof source.text !== 'string') {
      throw new TypeError('inspectCustomerRuntime needs { path, text } records');
    }
    const code = stripJsComments(source.text);
    for (const root of central) {
      if (code.toLowerCase().includes(root)) {
        problems.push(Object.freeze({ code: 'central_origin', path: source.path, root }));
      }
    }
    for (const binding of CENTRAL_BINDINGS) {
      if (code.includes(binding)) {
        problems.push(Object.freeze({ code: 'central_binding', path: source.path, binding }));
      }
    }
    for (const specifier of runtimeImportSpecifiers(source.text)) {
      const resolved = resolveRelative(source.path, specifier);
      if (BUNDLED_ONBOARDING_LIBRARIES.includes(resolved)) {
        bundled.add(resolved);
        continue;
      }
      if (resolved.includes('onboarding/') || resolved.includes('src/ws')) {
        problems.push(Object.freeze({ code: 'onboarding_import', path: source.path, specifier }));
      }
    }
  }
  return Object.freeze({
    ok: problems.length === 0,
    files: Object.freeze(sources.map(source => source.path)),
    problems: Object.freeze(problems),
    bundledLibraries: Object.freeze([...bundled].sort())
  });
}

/** A real in-memory D1 shape over the customer's reviewed schema. */
export function createCustomerFormDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(CUSTOMER_FORM_SCHEMA_SQL);
  const statement = (sql, bound = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...bound) ?? null,
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...bound).changes) } }),
    all: async () => ({ results: sqlite.prepare(sql).all(...bound) }),
    execute: () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...bound).changes) } })
  });
  return Object.freeze({
    sqlite,
    db: {
      prepare: sql => statement(sql),
      async batch(statements) {
        sqlite.exec('BEGIN');
        try {
          const results = statements.map(item => item.execute());
          sqlite.exec('COMMIT');
          return results;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      }
    },
    close: () => sqlite.close()
  });
}

let formWorkerPromise;
/** Load the deployable customer form Worker exactly as the provider uploads it. */
export function loadCustomerFormWorker() {
  formWorkerPromise ??= import('data:text/javascript;base64,' +
    Buffer.from(CUSTOMER_FORM_WORKER_SOURCE).toString('base64')).then(module => module.default);
  return formWorkerPromise;
}

/**
 * Exercise the deployed form Worker with only customer bindings. The caller
 * supplies the fetch trap, so the probe decides what a rejected host means.
 */
export async function exerciseCustomerFormWorker({
  fetchFn,
  hostname = 'willow.example',
  token = 'ws14-turnstile-token-0001'
} = {}) {
  if (typeof fetchFn !== 'function') throw new TypeError('exerciseCustomerFormWorker needs a fetch trap');
  const database = createCustomerFormDatabase();
  const env = {
    DB: database.db,
    TURNSTILE_SECRET: 'ws14-customer-turnstile-secret',
    SITE_HOSTNAME: hostname,
    MAX_BODY_BYTES: '8192',
    MAX_SUBMISSIONS_PER_DAY: '5',
    RETENTION_DAYS: '7',
    GATE_APPROVAL_ID: 'ws14-gate-approval-0001'
  };
  const origin = 'https://' + hostname;
  const worker = await loadCustomerFormWorker();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    const health = await worker.fetch(new Request('https://' + hostname + '/health'), env);
    const submit = () => new Request(origin + '/submit', {
      method: 'POST',
      headers: { origin, referer: origin + '/contact', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'Ada Example', email: 'ada@example.net', message: 'Hello', 'cf-turnstile-response': token })
    });
    const accepted = await worker.fetch(submit(), env);
    const acceptedBody = await accepted.clone().json().catch(() => null);
    const replay = await worker.fetch(submit(), env);
    const replayBody = await replay.clone().json().catch(() => null);
    const stored = Number(database.sqlite.prepare('SELECT COUNT(*) AS n FROM contact_submissions').get().n);
    return Object.freeze({
      healthStatus: health.status,
      acceptedStatus: accepted.status,
      acceptedOk: acceptedBody?.ok === true,
      replayStatus: replay.status,
      replayError: typeof replayBody?.error === 'string' ? replayBody.error : null,
      stored,
      customerDatabaseBound: true
    });
  } finally {
    globalThis.fetch = originalFetch;
    database.close();
  }
}

// The customer site the chatbot exercise runs on: a customer-owned origin,
// not a Launch & Own host.
export const CHATBOT_CUSTOMER_ORIGIN = 'https://chat.willow.example';

/**
 * A real D1 shape over the *shipped* chatbot schema
 * (`assistant/chatbot/schema.sql`), built here rather than borrowed from the
 * WS11 author's demo harness. Only the schema file is read; every binding,
 * statement and transcript count belongs to this harness.
 */
export function createCustomerChatbotD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readRuntimeText(new URL('assistant/chatbot/schema.sql', RUNTIME_ROOT)));
  const statement = (sql, bound = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...bound) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...bound).changes) } }),
    all: async () => ({ results: sqlite.prepare(sql).all(...bound) })
  });
  return Object.freeze({
    sqlite,
    db: { prepare: sql => statement(sql) },
    close: () => sqlite.close()
  });
}

/**
 * Customer-deployment bindings for the chatbot Worker: a D1 database, a
 * Workers AI binding, an AI Search binding, Turnstile keys and the public
 * limits — the bindings a customer's own `wrangler` config would provide.
 */
export function createCustomerChatbotEnv({
  db,
  chunks = [],
  answer = 'Willow Studio opens at 9am on weekdays.'
} = {}) {
  const calls = { search: [], generate: [] };
  const env = {
    DB: db,
    AI: {
      async run(modelId, options) {
        calls.generate.push({ model: modelId, options });
        return { response: answer };
      }
    },
    AI_SEARCH: {
      get(instanceId) {
        return {
          async search(args) {
            calls.search.push({ instanceId, args });
            return { chunks, instanceId };
          }
        };
      }
    },
    CHATBOT_VERSION: '0.2.0',
    CHATBOT_SCOPE: 'grounded_chat_worker',
    CHATBOT_SOURCE_SHA256: 'a'.repeat(64),
    CHATBOT_PLAN_DIGEST: 'c'.repeat(64),
    CHATBOT_SITE_ORIGIN: CHATBOT_CUSTOMER_ORIGIN,
    CHATBOT_ALLOWED_ORIGINS: CHATBOT_CUSTOMER_ORIGIN,
    AI_SEARCH_INSTANCE: 'ws14-chatbot-willow-studio',
    AI_MODEL: '@cf/openai/gpt-oss-120b',
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    TURNSTILE_SECRET: 'ws14-customer-turnstile-secret',
    DAILY_QUESTION_LIMIT: '300',
    MONTHLY_QUESTION_LIMIT: '5000',
    PER_MINUTE_LIMIT: '6',
    DAILY_NEURON_BUDGET: '8000',
    RETENTION_DAYS: '7',
    RATE_SALT: 'ws14-customer-rate-salt'
  };
  return Object.freeze({ env, calls });
}

/**
 * Exercise the shipped chatbot Worker with only customer bindings. `handle` is
 * called directly, so no HTTP surface of ours sits in front of it, and
 * `globalThis.fetch` is replaced with the caller's trap for the duration —
 * like the forms exercise — so even a direct `fetch()` to a central host is
 * recorded and refused instead of escaping the probe.
 */
export async function exerciseCustomerChatbotWorker({
  fetchFn,
  answer = 'Willow Studio opens at 9am on weekdays.',
  chunks = [{ text: 'Willow Studio opens at 9am on weekdays.', score: 0.9,
    url: CHATBOT_CUSTOMER_ORIGIN + '/hours' }]
} = {}) {
  if (typeof fetchFn !== 'function') throw new TypeError('exerciseCustomerChatbotWorker needs a fetch trap');
  const database = createCustomerChatbotD1();
  const { env, calls } = createCustomerChatbotEnv({ db: database.db, chunks, answer });
  const request = new Request(CHATBOT_CUSTOMER_ORIGIN + '/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: CHATBOT_CUSTOMER_ORIGIN },
    body: JSON.stringify({ message: 'When do you open?', turnstileToken: 'ws14-token' })
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    const response = await chatbotHandle(request, env, { fetchFn, now: () => 1_760_000_000_000 });
    const body = await response.json().catch(() => null);
    const transcripts = Number(
      database.sqlite.prepare('SELECT COUNT(*) AS n FROM chatbot_transcripts').get().n);
    return Object.freeze({
      status: response.status,
      grounded: body?.grounded === true,
      answer: body?.answer ?? null,
      transcripts,
      generateCalls: calls.generate.length,
      searchCalls: calls.search.length,
      customerDatabaseBound: true
    });
  } finally {
    globalThis.fetch = originalFetch;
    database.close();
  }
}

// Run a promise and return the refusal code instead of throwing, so scenarios
// can assert on the exact contract code. Never swallows a non-refusal.
export async function refusalOf(operation) {
  try {
    const value = await operation();
    return { refused: false, value };
  } catch (error) {
    if (typeof error?.code !== 'string') throw error;
    return { refused: true, code: error.code, detail: error.detail ?? null, message: error.message };
  }
}
