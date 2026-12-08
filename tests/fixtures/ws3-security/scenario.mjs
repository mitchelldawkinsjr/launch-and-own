// Stable WS3 scenarios used by tests and documentation.
//
// WS2 owns the manifest, preflight and approval. This fixture builds those with
// the real WS2 contract, then adds live tenant evidence and plan/usage evidence
// for WS3. It contains no credential material.

import {
  buildApprovalRequest,
  buildPreflightReport,
  getService,
  resourceIdentity,
  transitiveDependencies
} from '../../../src/ws2-provisioning/index.mjs';
import {
  buildApprovedExecution,
  requiredScopesForService
} from '../../../src/ws3-security/index.mjs';
import {
  FENCE,
  NOW,
  RESOURCE_PARAMS,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../ws2-provisioning/scenario.mjs';

export { FENCE, NOW, RESOURCE_PARAMS };

export const SESSION_HASH = 'b'.repeat(64);
export const AUTHORIZATION_EPOCH = 7;
export const APPROVAL_ID = 'a'.repeat(32);

export function makeScenario(serviceId = 'zip_launch', overrides = {}) {
  const manifest = makeManifest(serviceId, overrides);
  const snapshot = makeSnapshot(overrides.snapshot ?? {});
  const preflight = buildPreflightReport({
    manifest,
    capabilitySnapshot: snapshot,
    now: NOW + 1
  });
  const approval = buildApprovalRequest({
    manifest,
    preflight,
    approvalId: overrides.approvalId ?? APPROVAL_ID,
    issuedAt: NOW + 1,
    expiresAt: NOW + 600
  });
  return { manifest, snapshot, preflight, approval };
}

export function liveEvidenceFor(manifest, overrides = {}) {
  const service = getService(manifest.service);
  const scopes = overrides.scopes ?? requiredScopesForService(manifest.service, {
    includeDependencies: true
  });
  const resources = overrides.resources ?? service.resources
    .filter(descriptor => !descriptor.manual)
    .filter(descriptor => {
      if (manifest.kind !== 'uninstall') return true;
      const entry = manifest.resources.find(resource => resource.key === descriptor.key);
      return entry && entry.disposition !== 'retain' && entry.disposition !== 'manual';
    })
    .map(descriptor => {
      const entry = manifest.kind === 'uninstall'
        ? overrides.baseManifest?.resources.find(resource => resource.key === descriptor.key)
        : manifest.resources.find(resource => resource.key === descriptor.key);
      const identity = resourceIdentity({
        fence: manifest.fence,
        serviceId: manifest.service,
        descriptor,
        params: entry.params
      });
      const resource = {
        key: descriptor.key,
        provider: descriptor.provider,
        name: identity.providerName,
        found: true,
        resourceId: 'resource-' + descriptor.key,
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

  return {
    v: 1,
    authenticated: true,
    observedAt: overrides.observedAt ?? NOW + 2,
    expiresAt: overrides.expiresAt ?? NOW + 600,
    siteId: overrides.siteId ?? manifest.fence.site.id,
    appliedServices: overrides.appliedServices ??
      [...new Set([...transitiveDependencies(manifest.service), manifest.service])].sort(),
    session: {
      hash: overrides.sessionHash ?? SESSION_HASH,
      ownerId: overrides.ownerId ?? manifest.fence.owner.id,
      ownerLogin: overrides.ownerLogin ?? manifest.fence.owner.login,
      accountId: overrides.accountId ?? manifest.fence.account.accountId,
      authorizationEpoch: overrides.authorizationEpoch ?? AUTHORIZATION_EPOCH,
      expiresAt: overrides.sessionExpiresAt ?? NOW + 600
    },
    grants: overrides.grants ?? {
      github: {
        connected: true,
        expiresAt: NOW + 600,
        scopes: scopes.filter(scope => !scope.startsWith('page.') &&
          !scope.startsWith('account-settings.') && scope !== 'offline_access' &&
          !scope.startsWith('zone') && !scope.startsWith('dns') &&
          !scope.startsWith('email-routing') && scope !== 'd1.write' &&
          scope !== 'workers-scripts.admin' && scope !== 'ai.write' &&
          scope !== 'access-org.read' && scope !== 'access-app.read')
      },
      cloudflare: {
        connected: true,
        expiresAt: NOW + 600,
        scopes: scopes.filter(scope => !scope.startsWith('contents:') &&
          !scope.startsWith('repository_creation:') && scope !== 'administration:write' &&
          scope !== 'metadata:read' && !scope.startsWith('pull_requests:'))
      }
    },
    resources
  };
}

export function makeUninstallScenario(serviceId = 'zip_launch', {
  dispositions = {},
  facts = {},
  approvalId = 'e'.repeat(32),
  now = NOW
} = {}) {
  const baseManifest = makeManifest(serviceId);
  const basePreflight = buildPreflightReport({
    manifest: baseManifest,
    capabilitySnapshot: makeSnapshot(),
    now
  });
  const baseApproval = buildApprovalRequest({
    manifest: baseManifest,
    preflight: basePreflight,
    approvalId: 'f'.repeat(32),
    issuedAt: now,
    expiresAt: now + 600
  });
  const manifest = makeUninstallManifest(baseManifest, {
    dispositions,
    facts,
    approvalDigest: baseApproval.approvalDigest
  });
  const snapshot = makeSnapshot();
  const preflight = buildPreflightReport({
    manifest,
    capabilitySnapshot: snapshot,
    now: now + 2
  });
  const approval = buildApprovalRequest({
    manifest,
    preflight,
    approvalId,
    issuedAt: now + 2,
    expiresAt: now + 600,
    baseManifest
  });
  return { baseManifest, baseApproval, manifest, snapshot, preflight, approval };
}

export function liveEvidenceWith(manifest, foundByKey = {}, overrides = {}) {
  const live = liveEvidenceFor(manifest, overrides);
  live.resources = live.resources.map(resource => {
    if (!Object.hasOwn(foundByKey, resource.key)) return resource;
    if (foundByKey[resource.key] === false) {
      return { ...resource, found: false, resourceId: null };
    }
    return { ...resource, found: true, resourceId: 'resource-' + resource.key };
  });
  return live;
}

export function executionFor(scenario, overrides = {}) {
  return buildApprovedExecution({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    now: overrides.now ?? NOW + 2
  });
}

export function authorizationFor(scenario, overrides = {}) {
  const manifest = scenario?.manifest ?? scenario;
  const approval = scenario?.approval;
  return {
    manifest,
    approval,
    expected: {
      authorizationEpoch: overrides.authorizationEpoch ?? AUTHORIZATION_EPOCH,
      sessionHash: overrides.sessionHash ?? SESSION_HASH
    },
    live: liveEvidenceFor(manifest, overrides),
    now: overrides.now ?? NOW + 3
  };
}

export function planEvidence(overrides = {}) {
  return {
    provider: 'cloudflare',
    plan: 'free',
    accountId: FENCE.account.accountId,
    observedAt: NOW,
    expiresAt: NOW + 600,
    ...overrides
  };
}

export const FORMS_USAGE = Object.freeze({
  workers: Object.freeze({ invocationsPerDay: 1000, cpuMsMax: 8 }),
  d1: Object.freeze({ rowsReadPerDay: 1000, rowsWrittenPerDay: 100, storageMbMax: 50, storageGbTotal: 1, databases: 2 })
});

export const ASSISTANT_USAGE = Object.freeze({
  workers: Object.freeze({ invocationsPerDay: 1000, cpuMsMax: 8 }),
  d1: Object.freeze({ rowsReadPerDay: 1000, rowsWrittenPerDay: 100, storageMbMax: 50, storageGbTotal: 1, databases: 2 }),
  ai: Object.freeze({ neuronsPerDay: 1000 })
});
