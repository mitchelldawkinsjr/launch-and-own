// Stable WS2 provisioning scenarios used by tests and documentation.
//
// The values are deliberately small but realistic: one owner, one Cloudflare
// account, one site slug. Every provider name is derived from the slug by the
// contract, never supplied here.

import {
  createServiceManifest,
  getService,
  manifestDigest,
  resourceIdentity
} from '../../../src/ws2-provisioning/index.mjs';

export const FENCE = Object.freeze({
  owner: Object.freeze({ provider: 'github', id: 4242, login: 'willow-owner' }),
  account: Object.freeze({ provider: 'cloudflare', accountId: 'a'.repeat(32) }),
  site: Object.freeze({ id: 'site_willow', slug: 'willow-studio' })
});

export const ARTIFACT = Object.freeze({
  kind: 'zip',
  digest: 'c0ffee'.padEnd(64, '0'),
  bytes: 18432,
  fileCount: 4
});

export const file = (path, hash) => Object.freeze({ path, sha256: hash.padEnd(64, '1'), bytes: 512 });

export const commit = (message, files) => Object.freeze({
  branch: 'main',
  expectedHeadOid: '0'.repeat(40),
  message,
  files: Object.freeze(files)
});

export const RESOURCE_PARAMS = Object.freeze({
  zip_launch: Object.freeze({
    repository: Object.freeze({ private: true, description: 'Willow Studio customer site' }),
    files: commit('Launch Willow Studio', [file('public/index.html', 'a'), file('public/styles.css', 'b')]),
    pages_project: Object.freeze({
      productionBranch: 'main',
      analytics: true,
      buildCommand: '',
      destinationDir: 'public',
      rootDir: '/'
    }),
    analytics_site: Object.freeze({ hostname: 'willow.example' })
  }),
  forms: Object.freeze({
    turnstile_widget: Object.freeze({ domains: Object.freeze(['willow.example']), mode: 'managed' }),
    database: Object.freeze({}),
    schema: Object.freeze({ databaseKey: 'database', schemaSha256: 'd'.repeat(64) }),
    worker: Object.freeze({
      sourceSha256: 'e'.repeat(64),
      bindingsDigest: 'f'.repeat(64),
      compatibilityDate: '2026-01-01'
    }),
    site_connection: commit('Connect the contact form', [file('public/index.html', 'c')])
  }),
  domain: Object.freeze({ pages_domain: Object.freeze({ hostname: 'willow.example' }) }),
  redirects: Object.freeze({
    redirects_file: commit('Add redirects', [file('public/_redirects', 'd')])
  }),
  email_routing: Object.freeze({
    email_rule: Object.freeze({
      hostname: 'willow.example',
      alias: 'contact',
      destination: 'owner@willow.example'
    })
  }),
  analytics: Object.freeze({ analytics_site: Object.freeze({ hostname: 'willow.example' }) }),
  previews: Object.freeze({ preview_policy: Object.freeze({}) }),
  assistant: Object.freeze({
    repository: Object.freeze({ private: true, description: 'Willow Studio assistant' }),
    database: Object.freeze({}),
    worker: Object.freeze({
      sourceSha256: '2'.repeat(64),
      bindingsDigest: '3'.repeat(64),
      compatibilityDate: '2026-01-01'
    }),
    github_app: Object.freeze({}),
    access_application: Object.freeze({})
  })
});

const ARTIFACT_SERVICES = new Set(['zip_launch', 'forms', 'redirects']);
const RETAINED_DATA_SERVICES = new Set(['forms', 'assistant']);

export function artifactFor(serviceId) {
  return ARTIFACT_SERVICES.has(serviceId) ? ARTIFACT : undefined;
}

export function factsFor(serviceId, overrides = {}) {
  const base = RETAINED_DATA_SERVICES.has(serviceId)
    ? { providerPlan: 'free', retentionDays: 30, deletionPlan: 'time-bound' }
    : { providerPlan: 'free', retentionDays: 0 };
  return { ...base, ...overrides };
}

export function makeManifest(serviceId, overrides = {}) {
  return createServiceManifest({
    service: serviceId,
    fence: overrides.fence ?? FENCE,
    resources: overrides.resources ?? RESOURCE_PARAMS[serviceId],
    artifact: overrides.artifact ?? artifactFor(serviceId),
    facts: overrides.facts ?? factsFor(serviceId),
    ...(overrides.kind ? { kind: overrides.kind } : {}),
    ...(overrides.base ? { base: overrides.base } : {})
  });
}

export function makeUninstallManifest(baseManifest, {
  dispositions = {}, facts = {}, approvalDigest, revision = 'rev-1'
} = {}) {
  return createServiceManifest({
    service: baseManifest.service,
    kind: 'uninstall',
    fence: baseManifest.fence,
    resources: dispositions,
    facts: factsFor(baseManifest.service, facts),
    base: {
      manifestDigest: manifestDigest(baseManifest),
      artifactDigest: baseManifest.artifact.digest,
      approvalDigest,
      revision
    }
  });
}

export const NOW = 1_760_000_000;

export function makeSnapshot(overrides = {}) {
  const providers = overrides.providers ?? {};
  return {
    v: 1,
    fence: overrides.fence ?? FENCE,
    observedAt: overrides.observedAt ?? NOW,
    expiresAt: overrides.expiresAt ?? NOW + 600,
    providers: {
      github: {
        connected: true,
        plan: 'free',
        scopes: ['contents:write', 'repository_creation:write', 'administration:write'],
        features: {},
        ...(providers.github ?? {})
      },
      cloudflare: {
        connected: true,
        plan: 'free',
        scopes: [
          'account-settings.write', 'page.read', 'page.write',
          'zone.read', 'dns.read', 'email-routing-rule.write',
          'email-routing-address.read', 'email-routing-rule.read',
          'd1.write', 'workers-scripts.admin', 'ai.write'
        ],
        features: { web_analytics: true },
        accountId: FENCE.account.accountId,
        ...(providers.cloudflare ?? {})
      }
    }
  };
}

// One receipt per non-manual resource, in dependency order, all applied.
export function appliedReceipts({ manifest, approval, revision = 'rev-1', now = NOW } = {}) {
  const service = getService(manifest.service);
  return manifest.resources
    .filter(entry => {
      const descriptor = service.resources.find(resource => resource.key === entry.key);
      return descriptor && !descriptor.manual;
    })
    .map((entry, index) => {
      const descriptor = service.resources.find(resource => resource.key === entry.key);
      const identity = resourceIdentity({
        fence: manifest.fence,
        serviceId: manifest.service,
        descriptor,
        params: entry.params
      });
      return {
        v: 1,
        kind: 'launch-and-own-provisioning-receipt',
        receiptId: 'receipt-' + String(index + 1).padStart(4, '0'),
        approvalId: approval.approvalId,
        approvalDigest: approval.approvalDigest,
        fence: manifest.fence,
        service: manifest.service,
        resourceKey: entry.key,
        operationId: descriptor.operations.apply,
        attempt: 1,
        identityDigest: identity.identityDigest,
        idempotencyKey: identity.idempotencyKey,
        provider: {
          provider: descriptor.provider,
          resourceId: 'resource-' + index,
          resourceName: identity.providerName
        },
        outcome: 'applied',
        output: { digest: '9'.repeat(64), revision },
        error: null,
        reconcile: { required: false, reason: '' },
        startedAt: now + 10 + index,
        finishedAt: now + 20 + index
      };
    });
}

// Deletion attempts for every disposition=delete in an uninstall manifest.
// Each receipt reuses the provider resource id recorded by the base apply
// receipt, which is exactly what uninstall verification compares.
export function deletedReceipts({
  baseManifest, baseApproval, uninstallManifest, approval, now = NOW + 30
} = {}) {
  const baseReceipts = appliedReceipts({ manifest: baseManifest, approval: baseApproval });
  const service = getService(uninstallManifest.service);
  return uninstallManifest.resources
    .filter(entry => entry.disposition === 'delete')
    .map((entry, index) => {
      const descriptor = service.resources.find(resource => resource.key === entry.key);
      const baseEntry = baseManifest.resources.find(resource => resource.key === entry.key);
      const identity = resourceIdentity({
        fence: baseManifest.fence,
        serviceId: baseManifest.service,
        descriptor,
        params: baseEntry.params
      });
      const baseReceipt = baseReceipts.find(receipt => receipt.resourceKey === entry.key);
      return {
        v: 1,
        kind: 'launch-and-own-provisioning-receipt',
        receiptId: 'delete-' + String(index + 1).padStart(4, '0'),
        approvalId: approval.approvalId,
        approvalDigest: approval.approvalDigest,
        fence: uninstallManifest.fence,
        service: uninstallManifest.service,
        resourceKey: entry.key,
        operationId: descriptor.operations.remove,
        attempt: 1,
        identityDigest: identity.identityDigest,
        idempotencyKey: identity.idempotencyKey,
        provider: baseReceipt.provider,
        outcome: 'deleted',
        output: { digest: null, revision: null },
        error: null,
        reconcile: { required: false, reason: '' },
        startedAt: now + 10 + index,
        finishedAt: now + 20 + index
      };
    });
}

export function serviceStateFor(manifest, overrides = {}) {
  return {
    fence: manifest.fence,
    activeServices: overrides.activeServices ?? [manifest.service],
    ...(overrides.removalScope ? { removalScope: overrides.removalScope } : {})
  };
}
