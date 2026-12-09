// Shared fixtures for the WS10 catalogue and SDK tests/demonstration.
//
// The lifecycle harness is the WS5 one, unchanged: one engine, one store, one
// gateway and one manager over the WS4 mock providers. WS10 adds only the
// discovered-site fixtures, the trusted grants and the fixture adapter.
// No network, no credential, no secret material.

import {
  FENCE,
  NOW,
  APPROVAL_IDS,
  clock,
  createLifecycleHarness,
  makeSnapshot
} from '../ws5-lifecycle/scenario.mjs';
import {
  createFixtureAdapter,
  createFixtureRegistry,
  detectSiteProfile
} from '../../onboarding/ws10-catalog/index.mjs';

export { FENCE, NOW, APPROVAL_IDS, clock, createLifecycleHarness, makeSnapshot };

export const HOSTNAME = 'willow.example';

/** A verified launch row (the shape the onboarding live-site store returns). */
export const LIVE_SITE_ROW = Object.freeze({
  jobId: '11111111-1111-4111-8111-111111111111',
  siteId: FENCE.site.id,
  githubUserId: 4242,
  githubLogin: 'willow-owner',
  cloudflareAccountId: 'a'.repeat(32),
  status: 'live',
  repositoryId: 101,
  repositoryName: 'esp-willow-studio',
  pagesProjectId: 'pages-project-101',
  pagesProjectName: 'esp-willow-site',
  productionBranch: 'main',
  expectedCommitSha: 'b'.repeat(40),
  hostnames: [HOSTNAME],
  files: ['public/index.html', 'public/styles.css', 'public/contact.html']
});

/** The same site as a #87 managed-inventory record. */
export const MANAGED_SITE_ROW = Object.freeze({
  siteId: 'managed_101_pages-project-101',
  githubUserId: 4242,
  githubOwner: 'willow-owner',
  cloudflareAccountId: 'a'.repeat(32),
  repositoryId: 101,
  repositoryName: 'esp-willow-studio',
  pagesProjectId: 'pages-project-101',
  pagesProjectName: 'esp-willow-site',
  branch: 'main',
  productionBranch: 'main',
  sourceKind: 'managed-existing',
  baseCommitSha: 'b'.repeat(40),
  productionCommitSha: 'b'.repeat(40),
  publicationVerified: false,
  historicalContinuityVerified: false,
  homepageHtmlSha256: 'c'.repeat(64)
});

/** The base grant a launched site already holds. */
export const GRANTS = Object.freeze({
  github: Object.freeze({ scopes: Object.freeze(['contents:write', 'repository_creation:write']) }),
  cloudflare: Object.freeze({
    scopes: Object.freeze(['account-settings.write', 'page.read', 'page.write'])
  })
});

export const ACKNOWLEDGED = Object.freeze([
  'analytics-privacy-acknowledgement',
  'forms-cost-privacy-acknowledgement'
]);

export function makeSite(overrides = {}) {
  return detectSiteProfile({ ...LIVE_SITE_ROW, ...overrides });
}

/** Compatibility inputs a launched, consented site would already satisfy. */
export function checksFor({
  snapshot = makeSnapshot(), grants = GRANTS, readyServices, acknowledged, now = NOW
} = {}) {
  return {
    capabilitySnapshot: snapshot,
    grants,
    readyServices: readyServices ?? ['zip_launch'],
    acknowledgedManualSteps: acknowledged ?? ACKNOWLEDGED,
    now
  };
}

export function fixtureHarness({
  registry = createFixtureRegistry(),
  site = makeSite(),
  hostname = HOSTNAME,
  harness = createLifecycleHarness({})
} = {}) {
  const lifecycle = harness;
  const ownerSession = Object.freeze({});
  const authenticateOwner = session => session === ownerSession
    ? { githubUserId: FENCE.owner.id, cloudflareAccountId: FENCE.account.accountId }
    : null;
  const adapter = createFixtureAdapter({
    registry,
    manager: lifecycle.manager,
    consentFor: ({ manifest }) => lifecycle.consentFor(manifest),
    fence: FENCE,
    hostname,
    readSite: id => id === site.siteId ? site : null,
    authenticateOwner,
    now: lifecycle.now
  });
  return {
    lifecycle,
    ownerSession,
    authenticateOwner,
    registry,
    adapter,
    site,
    checks: checksFor(),
    snapshot: makeSnapshot(),
    expected: lifecycle.expected,
    consentFor: manifest => lifecycle.consentFor(manifest)
  };
}

/** Count the provider writes a harness actually dispatched. */
export function providerWrites(harness) {
  return [...harness.github.calls, ...harness.cloudflare.calls]
    .filter(call => call.method === 'apply' || call.method === 'remove');
}

function expectedOf(value) {
  return typeof value === 'function' ? value() : value;
}

/**
 * Offline rehearsal helper: run a provision to live by explicitly recording
 * the owner decision after review. This lives in the test harness, not in the
 * SDK, so the SDK itself never turns a review into an authorization.
 */
export async function provisionFixture(harness, {
  jobId = 'fixture-provision',
  clickKey = 'fixture-click-0001',
  approvalId = APPROVAL_IDS.zip,
  site = harness.site,
  snapshot = harness.snapshot,
  checks = harness.checks,
  consent = null,
  expected = harness.lifecycle.expected()
} = {}) {
  const { adapter, lifecycle } = harness;
  const started = await adapter.begin({ jobId, clickKey, site, snapshot, checks });
  const records = consent ?? lifecycle.consentFor(started.manifest);
  const reviewed = await adapter.review({
    jobId, manifest: started.manifest, preflight: started.report,
    approvalId, consent: records, expected: expectedOf(expected)
  });
  const decision = await adapter.recordOwnerDecision({
    jobId, manifest: started.manifest, reviewDigest: reviewed.reviewDigest, decision: 'approved',
    authContext: harness.ownerSession
  });
  const approved = await adapter.authorize({
    jobId, manifest: started.manifest, preflight: started.report,
    approval: reviewed.approvalRequest, decisionId: decision.decisionId, authContext: harness.ownerSession,
    consent: records, expected: expectedOf(expected)
  });
  const ran = await adapter.apply({
    jobId, manifest: started.manifest, preflight: started.report,
    approval: reviewed.approvalRequest, execution: approved.execution,
    expected: expectedOf(expected)
  });
  const verified = await adapter.verify({
    jobId, manifest: started.manifest, preflight: started.report,
    approval: reviewed.approvalRequest, execution: approved.execution,
    expected: expectedOf(expected)
  });
  return { started, reviewed, decision, approved, ran, verified };
}

/**
 * Offline rehearsal helper for the staged uninstall: begin -> review ->
 * explicitly recorded owner decision -> authorize -> apply.
 */
export async function uninstallFixture(harness, provisioned, {
  jobId = 'fixture-uninstall',
  clickKey = 'fixture-click-uninstall',
  approvalId = APPROVAL_IDS.uninstall,
  site = harness.site,
  snapshot = harness.snapshot,
  checks = harness.checks,
  consent = null,
  expected = harness.lifecycle.expected()
} = {}) {
  const { adapter, lifecycle } = harness;
  const baseApproval = provisioned.reviewed.approvalRequest;
  const begun = await adapter.beginUninstall({
    jobId, clickKey, site, baseManifest: provisioned.started.manifest,
    baseApproval, snapshot, checks
  });
  const records = consent ?? lifecycle.consentFor(begun.manifest);
  const reviewed = await adapter.review({
    jobId, manifest: begun.manifest, preflight: begun.report, approvalId,
    consent: records, baseManifest: begun.baseManifest, baseApproval,
    expected: expectedOf(expected)
  });
  const decision = await adapter.recordOwnerDecision({
    jobId, manifest: begun.manifest, reviewDigest: reviewed.reviewDigest, decision: 'approved',
    authContext: harness.ownerSession
  });
  const approved = await adapter.authorize({
    jobId, manifest: begun.manifest, preflight: begun.report,
    approval: reviewed.approvalRequest, decisionId: decision.decisionId, authContext: harness.ownerSession,
    consent: records, baseManifest: begun.baseManifest, baseApproval,
    expected: expectedOf(expected)
  });
  const ran = await adapter.apply({
    jobId, manifest: begun.manifest, preflight: begun.report,
    approval: reviewed.approvalRequest, execution: approved.execution,
    baseManifest: begun.baseManifest, baseApproval, expected: expectedOf(expected)
  });
  return { begun, reviewed, decision, approved, ran };
}
