// WS3 security and cost-contract verification.
//
// The suite proves the contract, not a provider: no network call, no credential
// and no adapter implementation is exercised. It is adversarial — each happy
// path is paired with the change that must be refused.
//
// Run: node --test tests/ws3-security-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws3 from '../src/ws3-security/index.mjs';
import * as ws2 from '../src/ws2-provisioning/index.mjs';
import { SCOPE_BASELINE } from '../src/ws1-baseline/inventory.mjs';
import {
  ASSISTANT_USAGE,
  AUTHORIZATION_EPOCH,
  FORMS_USAGE,
  NOW,
  SESSION_HASH,
  authorizationFor,
  liveEvidenceFor,
  liveEvidenceWith,
  makeScenario,
  makeUninstallScenario,
  planEvidence
} from './fixtures/ws3-security/scenario.mjs';
import { FENCE, makeManifest, makeSnapshot } from './fixtures/ws2-provisioning/scenario.mjs';
import { digestOf } from '../src/ws2-provisioning/canonical.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src/ws3-security');
const DOC = join(ROOT, 'docs/contracts/WS3-SECURITY.md');
const SERVICE_IDS = ws2.SERVICE_IDS;

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function nonManualResources(manifest) {
  const service = ws2.getService(manifest.service);
  return manifest.resources
    .map(entry => ({ entry, descriptor: service.resources.find(resource => resource.key === entry.key) }))
    .filter(({ descriptor }) => descriptor && !descriptor.manual);
}

function authorizationOf(scenario, overrides = {}) {
  const input = authorizationFor(scenario, overrides);
  return ws3.verifyLiveFence({
    manifest: scenario.manifest,
    baseManifest: overrides.baseManifest,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    now: input.now
  });
}

function executionForScenario(scenario, overrides = {}) {
  return ws3.buildApprovedExecution({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest ?? overrides.baseManifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    now: overrides.now ?? NOW + 2
  });
}

function authorizationForOperation(scenario, resourceKey, operationId, overrides = {}) {
  const input = authorizationFor(scenario, overrides);
  return ws3.verifyLiveFence({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest ?? overrides.baseManifest,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    resourceKey,
    operationId,
    now: input.now
  });
}

function permitFor(scenario, resourceKey, operationId, {
  execution, authorization, live, expected, nonce, now
} = {}) {
  const input = authorizationFor(scenario);
  const permitNow = now ?? input.now + 1;
  return ws3.buildWritePermit({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution: execution ?? executionForScenario(scenario, { now: input.now }),
    authorization: authorization ?? ws3.verifyLiveFence({
      manifest: scenario.manifest,
      baseManifest: scenario.baseManifest,
      approval: scenario.approval,
      expected: expected ?? input.expected,
      live: live ?? input.live,
      resourceKey,
      operationId,
      now: permitNow
    }),
    resourceKey,
    operationId,
    nonce: nonce ?? 'c'.repeat(32),
    now: permitNow
  });
}

// ---------------------------------------------------------------------------
// Contract surface and provenance
// ---------------------------------------------------------------------------

test('the WS3 layer is pure, credential-free and free of provider calls', () => {
  const files = readdirSync(SRC).filter(name => name.endsWith('.mjs'));
  assert.ok(files.length >= 10, 'expected the full set of WS3 modules');
  const source = files.map(name => readFileSync(join(SRC, name), 'utf8')).join('\n');
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /\bhttps?\.request\b/);
  assert.doesNotMatch(source, /from\s+['"]node:https?['"]/);
  assert.doesNotMatch(source, /from\s+['"]node:net['"]/);
  assert.doesNotMatch(source, /\bprocess\.env\b/);
  assert.doesNotMatch(source, /Authorization\s*:/);

  const serialized = JSON.stringify([
    ws3.SCOPE_CATALOG,
    ws3.credentialInventory(),
    ws3.PROVIDER_LIMITS,
    ws3.SERVICE_PRIVACY_POLICY,
    ws3.REVIEW_FINDINGS
  ]);
  assert.doesNotMatch(serialized, /gh[pousr]_[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(serialized, /github_pat_[A-Za-z0-9_]{20,}/);
  assert.doesNotMatch(serialized, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(serialized, /Bearer\s+[A-Za-z0-9._-]{10,}/);
});

test('every policy validates and every cited evidence path exists', () => {
  assert.deepEqual(ws3.validateScopePolicy(), []);
  assert.deepEqual(ws3.validateCredentialPolicy(), []);
  assert.deepEqual(ws3.validateCostPolicy(), []);
  assert.deepEqual(ws3.validatePrivacyPolicy(), []);
  // The pending Domain/OAuth signoff is the one honest open problem; the rest
  // of the review record must still validate.
  assert.deepEqual(ws3.validateReview().map(problem => problem.code),
    ['contract_signoff_pending']);

  const paths = new Set();
  for (const finding of ws3.REVIEW_FINDINGS) {
    for (const evidence of finding.evidence) paths.add(evidence);
  }
  for (const provider of Object.values(ws3.SCOPE_CATALOG)) {
    for (const entry of Object.values(provider)) {
      for (const evidence of entry.evidence) paths.add(evidence);
    }
  }
  for (const evidence of ['docs/contracts/WS1-BASELINE.md', 'docs/contracts/WS2-PROVISIONING.md']) {
    paths.add(evidence);
  }
  for (const path of paths) {
    assert.ok(existsSync(join(ROOT, path)), 'missing evidence: ' + path);
  }
});

test('rejections carry a stable code and a plain sentence', () => {
  throwsCode(() => ws3.scopeEntry('github', 'not-a-scope'), 'unknown_scope');
  throwsCode(() => ws3.scopeEntry('github', '__proto__'), 'unknown_scope');
  throwsCode(() => ws3.credentialPolicy('not-a-class'), 'unknown_credential_class');
  throwsCode(() => ws3.credentialPolicy('__proto__'), 'unknown_credential_class');
  throwsCode(() => ws3.dataClass('constructor'), 'invalid_data_classification');
  try {
    ws3.assertLiveFence({});
    assert.fail('expected a live-fence rejection');
  } catch (error) {
    assert.equal(ws3.isSecurityContractError(error), true);
    assert.equal(error.code, 'live_fence_refused');
    assert.ok(error.message.length > 10);
  }
});

// ---------------------------------------------------------------------------
// Least-privilege scopes
// ---------------------------------------------------------------------------

test('the recorded current grant still matches the WS1 baseline', () => {
  assert.deepEqual(ws3.CURRENT_BASE_SCOPES.cloudflare, [...SCOPE_BASELINE.cloudflare.base].sort());
  assert.deepEqual(ws3.CURRENT_BASE_SCOPES.github, [
    'contents:write', 'metadata:read', 'pull_requests:write', 'repository_creation:write'
  ]);
  assert.equal(SCOPE_BASELINE.durableCentralCredentials, false);
});

test('the approved launch base is narrower than the current grant', () => {
  for (const provider of ws3.PROVIDERS) {
    for (const scope of ws3.APPROVED_BASE_SCOPES[provider]) {
      assert.ok(ws3.CURRENT_BASE_SCOPES[provider].includes(scope), provider + ':' + scope);
    }
  }
  assert.equal(ws3.APPROVED_BASE_SCOPES.cloudflare.includes('zone.read'), false);
  assert.equal(ws3.APPROVED_BASE_SCOPES.cloudflare.includes('dns.read'), false);
  assert.equal(ws3.APPROVED_BASE_SCOPES.cloudflare.includes('email-routing-rule.write'), false);
  assert.equal(ws3.APPROVED_BASE_SCOPES.cloudflare.includes('email-routing-address.read'), false);
  assert.equal(ws3.APPROVED_BASE_SCOPES.github.includes('pull_requests:write'), false);
  assert.equal(ws3.APPROVED_BASE_SCOPES.github.includes('administration:write'), false);
  assert.deepEqual(ws3.PREFERRED_ALTERNATIVE, { github: 'repository_creation:write' });
});

test('every required scope is catalogued and extras are recorded deliberately', () => {
  const catalogued = new Set();
  for (const provider of ws3.PROVIDERS) {
    for (const entry of ws3.listScopes(provider)) catalogued.add(entry.id);
  }
  const declared = new Set();
  for (const service of ws2.SERVICES) {
    for (const requirement of service.requires) {
      if (requirement.kind === 'scope') requirement.values.forEach(value => declared.add(value));
    }
    for (const resource of service.resources) {
      for (const requirement of resource.requires) {
        if (requirement.kind === 'scope') requirement.values.forEach(value => declared.add(value));
      }
    }
  }
  for (const scope of declared) assert.ok(catalogued.has(scope), 'uncatalogued scope ' + scope);
  assert.deepEqual([...catalogued].filter(scope => !declared.has(scope)).sort(), [
    'access-app.read', 'access-org.read', 'account-settings.read',
    'email-routing-account-rule.read', 'metadata:read', 'offline_access',
    'pull_requests:write', 'zone-settings.read'
  ]);
});

test('incremental scopes stay out of the ordinary launch base', () => {
  for (const scope of ['d1.write', 'workers-scripts.admin', 'ai.write', 'pull_requests:write']) {
    assert.equal(ws3.APPROVED_BASE_SCOPES.cloudflare.includes(scope) ||
      ws3.APPROVED_BASE_SCOPES.github.includes(scope), false, scope);
  }
  assert.ok(ws3.requiredScopesForService('forms').includes('d1.write'));
  assert.ok(ws3.requiredScopesForService('assistant').includes('ai.write'));
  assert.equal(ws3.requiredScopesForService('zip_launch').includes('d1.write'), false);
});

test('each service maps to exactly one owner purpose', () => {
  for (const serviceId of SERVICE_IDS) {
    const purpose = ws3.servicePurpose(serviceId);
    assert.ok(ws3.PURPOSES.includes(purpose), serviceId + ': ' + purpose);
  }
  assert.equal(ws3.servicePurpose('zip_launch'), 'sign_in');
  assert.equal(ws3.servicePurpose('forms'), 'forms');
  assert.equal(ws3.servicePurpose('email_routing'), 'email_routing');
});

test('a scope plan requests only the purpose plus the approved base', () => {
  const zip = ws3.planScopeRequest({ serviceId: 'zip_launch' });
  assert.equal(zip.providerConsentRequired, false);
  assert.equal(zip.newScopes.length, 0);
  assert.deepEqual(zip.purposeScopes, []);
  assert.ok(zip.requestedScopes.includes('page.write'));
  assert.equal(zip.requestedScopes.includes('dns.read'), false);
  assert.equal(zip.requestedScopes.includes('email-routing-rule.write'), false);

  const forms = ws3.planScopeRequest({ serviceId: 'forms' });
  assert.equal(forms.purpose, 'forms');
  assert.ok(forms.newScopes.includes('d1.write'));
  assert.ok(forms.newScopes.includes('workers-scripts.admin'));
  assert.equal(forms.newScopes.includes('ai.write'), false);

  const assistant = ws3.planScopeRequest({ serviceId: 'assistant' });
  assert.ok(assistant.newScopes.includes('ai.write'));
  assert.equal(assistant.newScopes.includes('dns.read'), false);

  const email = ws3.planScopeRequest({ serviceId: 'email_routing' });
  assert.ok(email.purposeScopes.includes('email-routing-rule.write'));
  assert.ok(email.purposeScopes.includes('dns.read'));
  assert.equal(zip.requestedScopes.includes('email-routing-rule.write'), false);
});

test('a scope request cannot widen, duplicate, invent or omit a required scope', () => {
  const forms = ws3.planScopeRequest({ serviceId: 'forms' });
  assert.equal(ws3.assertScopeRequest({ serviceId: 'forms', requested: forms.requestedScopes }), true);

  throwsCode(() => ws3.assertScopeRequest({
    serviceId: 'forms', requested: [...forms.requestedScopes, 'ai.write']
  }), 'scope_not_least_privilege');
  throwsCode(() => ws3.assertScopeRequest({
    serviceId: 'forms', requested: [...forms.requestedScopes, forms.requestedScopes[0]]
  }), 'duplicate_scope');
  throwsCode(() => ws3.assertScopeRequest({
    serviceId: 'forms', requested: ['made-up:scope']
  }), 'unknown_scope');
  throwsCode(() => ws3.assertScopeRequest({
    serviceId: 'forms', requested: forms.requestedScopes.filter(scope => scope !== 'd1.write')
  }), 'scope_missing');
  throwsCode(() => ws3.assertScopeRequest({ serviceId: 'forms', requested: [] }), 'invalid_scope_request');
});

test('a grant may satisfy an any-of scope with either approved alternative', () => {
  const granted = [
    'contents:write', 'metadata:read', 'repository_creation:write',
    'account-settings.write', 'page.read', 'page.write'
  ];
  assert.equal(ws3.assertScopeGranted({ serviceId: 'zip_launch', grantedScopes: granted }), true);
  const alternative = granted.filter(scope => scope !== 'repository_creation:write')
    .concat('administration:write');
  assert.equal(ws3.assertScopeGranted({ serviceId: 'zip_launch', grantedScopes: alternative }), true);
  throwsCode(() => ws3.assertScopeGranted({
    serviceId: 'zip_launch', grantedScopes: granted.filter(scope => scope !== 'page.write')
  }), 'scope_missing');
});

test('scope requirements are provider-fenced, not inherited from a dependency', () => {
  assert.deepEqual(ws3.missingScopesForService('domain', ['page.read', 'page.write', 'zone.read',
    'dns.read'], { includeDependencies: false, providers: ['cloudflare'] }), []);
  const withoutFilter = ws3.missingScopesForService('domain', ['page.read', 'page.write',
    'zone.read', 'dns.read'], { includeDependencies: true });
  assert.ok(withoutFilter.includes('contents:write'));
  assert.deepEqual(ws3.requiredScopesForService('domain', {
    includeDependencies: false, providers: ['cloudflare']
  }).filter(scope => scope === 'contents:write'), []);
});

test('a grant review names unused, ahead-of-need and missing scopes', () => {
  const review = ws3.reviewGrantedScopes({
    serviceId: 'zip_launch',
    grantedScopes: [
      'contents:write', 'metadata:read', 'repository_creation:write',
      'account-settings.write', 'page.read', 'page.write',
      'zone.read', 'email-routing-rule.write'
    ]
  });
  assert.equal(review.ok, true);
  assert.ok(review.findings.some(item => item.code === 'scope_ahead_of_need' &&
    item.scope === 'email-routing-rule.write'));
  assert.ok(review.findings.some(item => item.code === 'scope_ahead_of_need' &&
    item.scope === 'zone.read'));

  const missing = ws3.reviewGrantedScopes({
    serviceId: 'zip_launch', grantedScopes: ['contents:write', 'made-up']
  });
  assert.equal(missing.ok, false);
  assert.ok(missing.findings.some(item => item.code === 'scope_missing' && item.scope === 'page.write'));
  assert.ok(missing.findings.some(item => item.code === 'scope_unknown' && item.scope === 'made-up'));
});

test('consent copy names the exact action, scopes and new consent', () => {
  const plan = ws3.planScopeRequest({ serviceId: 'forms' });
  const copy = ws3.scopeConsentCopy('forms', plan);
  assert.equal(copy.purpose, 'forms');
  assert.ok(copy.body.includes('contact-form database'));
  assert.ok(copy.body.includes('d1.write'));
  assert.deepEqual(copy.newScopes, plan.newScopes);
  assert.equal(copy.ownerConsentRequired, true);
  assert.equal(copy.providerConsentRequired, true);
});

// ---------------------------------------------------------------------------
// Credential lifetime and no durable central customer credentials
// ---------------------------------------------------------------------------

test('the credential inventory contains no durable central customer credential', () => {
  const inventory = ws3.credentialInventory();
  assert.deepEqual(inventory.durableCentralCustomerCredentials, []);
  assert.ok(inventory.customerOwned.includes('oauth-access-token'));
  assert.ok(inventory.customerOwned.includes('assistant-app-private-key'));
  assert.ok(inventory.platform.includes('platform-oauth-client-secret'));
  assert.ok(inventory.platform.includes('token-encryption-key'));
  assert.equal(ws3.NO_DURABLE_CENTRAL_CREDENTIALS.forbiddenCentral
    .some(item => item.includes('GitHub App private key')), true);
  assert.ok(Object.isFrozen(ws3.NO_DURABLE_CENTRAL_CREDENTIALS));
  assert.ok(Object.isFrozen(ws3.NO_DURABLE_CENTRAL_CREDENTIALS.allowedCentral));
});

test('credential lifetimes are capped by policy, provider and session', () => {
  assert.equal(ws3.credentialPolicy('oauth-access-token').maxLifetimeSeconds, 3600);
  assert.equal(ws3.credentialPolicy('oauth-flow-state').maxLifetimeSeconds, 600);
  assert.equal(ws3.credentialPolicy('oauth-flow-state').singleUse, true);
  assert.equal(ws3.credentialPolicy('write-permit').maxLifetimeSeconds,
    ws3.MAX_WRITE_PERMIT_LIFETIME_SECONDS);

  assert.equal(ws3.credentialExpiry({
    classId: 'oauth-access-token', issuedAt: NOW, providerExpiresAt: NOW + 3000,
    sessionExpiresAt: NOW + 900
  }), NOW + 900);
  assert.equal(ws3.credentialExpiry({
    classId: 'oauth-access-token', issuedAt: NOW, providerExpiresAt: NOW + 1200,
    sessionExpiresAt: NOW + 3600
  }), NOW + 1200);
  throwsCode(() => ws3.credentialExpiry({
    classId: 'oauth-access-token', issuedAt: NOW
  }), 'credential_session_expiry_required');
  assert.equal(ws3.credentialExpiry({
    classId: 'assistant-app-private-key', issuedAt: NOW
  }), null);
});

test('a credential is refused outside its audience, session, lifetime or revocation', () => {
  const ok = ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, providerExpiresAt: NOW + 3600,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true,
    audience: 'onboarding-worker', now: NOW + 1
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.remainingSeconds, 3599);

  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true,
    audience: 'customer-worker'
  }), 'credential_audience_mismatch');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1, sessionActive: false,
    sessionExpiresAt: NOW + 3600, atRest: true, audience: 'onboarding-worker'
  }), 'credential_session_inactive');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW + 10, now: NOW + 1,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true,
    audience: 'onboarding-worker'
  }), 'credential_not_yet_valid');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, revokedAt: NOW + 1, now: NOW + 2,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true,
    audience: 'onboarding-worker'
  }), 'credential_revoked');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 3600,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true,
    audience: 'onboarding-worker'
  }), 'credential_expired');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1, atRest: false,
    sessionExpiresAt: NOW + 3600, sessionActive: true, audience: 'onboarding-worker'
  }), 'credential_not_at_rest');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1, storedExpiresAt: NOW + 7200,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true,
    audience: 'onboarding-worker'
  }), 'credential_expiry_mismatch');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1,
    sessionExpiresAt: NOW + 3600, sessionActive: true, atRest: true
  }), 'credential_audience_required');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1,
    sessionActive: true, atRest: true, audience: 'onboarding-worker'
  }), 'credential_session_expiry_required');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1,
    sessionExpiresAt: NOW + 3600, atRest: true, audience: 'onboarding-worker'
  }), 'credential_session_inactive');
  throwsCode(() => ws3.assertCredentialUsable({
    classId: 'oauth-access-token', issuedAt: NOW, now: NOW + 1,
    sessionExpiresAt: NOW + 3600, sessionActive: true, audience: 'onboarding-worker'
  }), 'credential_not_at_rest');
});

test('a durable customer credential cannot be claimed as a central store', () => {
  assert.equal(ws3.assertNoDurableCentralCustomerCredential({
    classId: 'assistant-app-private-key'
  }), true);
  throwsCode(() => ws3.assertNoDurableCentralCustomerCredential({
    classId: 'oauth-access-token', durable: true, central: true
  }), 'durable_central_credential_forbidden');
  throwsCode(() => ws3.assertNoDurableCentralCustomerCredential({
    classId: 'assistant-app-private-key', durable: true, central: true
  }), 'durable_central_credential_forbidden');
});

// ---------------------------------------------------------------------------
// Live tenant fencing
// ---------------------------------------------------------------------------

test('every service can prove a fresh, fenced grant for its own used providers', () => {
  for (const serviceId of SERVICE_IDS) {
    const scenario = makeScenario(serviceId);
    const authorization = authorizationOf(scenario);
    assert.equal(authorization.ok, true, serviceId + ': ' + authorization.code);
    assert.match(authorization.authorizationDigest, /^[a-f0-9]{64}$/);
    assert.equal(authorization.authorizationEpoch, AUTHORIZATION_EPOCH);
    assert.equal(authorization.sessionHash, SESSION_HASH);
    assert.deepEqual(Object.isFrozen(authorization), true);
    for (const resource of nonManualResources(scenario.manifest)) {
      assert.ok(authorization.resources.some(item => item.key === resource.entry.key),
        serviceId + ' missing live resource ' + resource.entry.key);
    }
  }
});

test('a fresh session may still be at authorization epoch zero', () => {
  const scenario = makeScenario('zip_launch');
  const live = liveEvidenceFor(scenario.manifest, { authorizationEpoch: 0 });
  const result = ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: { authorizationEpoch: 0, sessionHash: SESSION_HASH },
    live,
    now: NOW + 3
  });
  assert.equal(result.ok, true, result.code);
  assert.equal(result.authorizationEpoch, 0);
});

test('a first launch accepts provider-confirmed absence and requires prerequisites', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const evidence = foundByKey => liveEvidenceWith(scenario.manifest, foundByKey);
  const check = (resourceKey, operationId, live) => ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live,
    resourceKey,
    operationId,
    now: input.now
  });

  const repository = check('repository', 'github.repository.create',
    evidence({ repository: false, files: false, pages_project: false, analytics_site: false }));
  assert.equal(repository.ok, true, repository.code);

  const files = check('files', 'github.files.commit',
    evidence({ repository: true, files: false, pages_project: false, analytics_site: false }));
  assert.equal(files.ok, true, files.code);
  assert.equal(files.resources.find(item => item.key === 'files').found, false);

  const pages = check('pages_project', 'cloudflare.pages.project.create',
    evidence({ repository: true, files: true, pages_project: false, analytics_site: false }));
  assert.equal(pages.ok, true, pages.code);
  assert.equal(pages.resources.some(item => item.key === 'repository' &&
    item.found === true && item.resourceId), true);

  const analytics = check('analytics_site', 'cloudflare.analytics.site.register',
    evidence({ repository: true, files: true, pages_project: true, analytics_site: false }));
  assert.equal(analytics.ok, true, analytics.code);

  const missingPrerequisite = check('pages_project', 'cloudflare.pages.project.create',
    evidence({ repository: false, files: true, pages_project: false, analytics_site: false }));
  assert.equal(missingPrerequisite.code, 'resource_not_found');

  const absentDelete = check('pages_project', 'cloudflare.pages.project.create',
    evidence({ repository: true, files: true, pages_project: false, analytics_site: false }));
  assert.equal(absentDelete.ok, true);

  const replayedCreate = check('repository', 'github.repository.create',
    evidence({ repository: true, files: false, pages_project: false, analytics_site: false }));
  assert.equal(replayedCreate.ok, true, replayedCreate.code);
  assert.equal(replayedCreate.resources.find(item => item.key === 'repository').found, true);
});

test('a mutation or deletion target must already exist', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const absent = liveEvidenceWith(scenario.manifest, {
    repository: false, files: false, pages_project: false, analytics_site: false
  });
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live: absent,
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    now: input.now
  }).ok, true);

  const uninstall = makeUninstallScenario('forms');
  const uninstallInput = authorizationFor(uninstall, { baseManifest: uninstall.baseManifest });
  const absentDatabase = liveEvidenceWith(uninstall.manifest, {
    database: false
  }, { baseManifest: uninstall.baseManifest });
  assert.equal(ws3.verifyLiveFence({
    manifest: uninstall.manifest,
    baseManifest: uninstall.baseManifest,
    approval: uninstall.approval,
    expected: uninstallInput.expected,
    live: absentDatabase,
    resourceKey: 'database',
    operationId: 'cloudflare.d1.database.delete',
    now: uninstallInput.now
  }).code, 'resource_not_found');

  const absentWithId = liveEvidenceWith(scenario.manifest, {
    analytics_site: false
  });
  absentWithId.resources = absentWithId.resources.map(resource => resource.key === 'analytics_site'
    ? { ...resource, resourceId: 'sneaky' }
    : resource);
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live: absentWithId,
    resourceKey: 'analytics_site',
    operationId: 'cloudflare.analytics.site.register',
    now: input.now
  }).code, 'resource_absent_with_id');
});

test('a service with a dependency must prove the dependency was applied', () => {
  const scenario = makeScenario('forms');
  const input = authorizationFor(scenario);
  const live = liveEvidenceFor(scenario.manifest, { appliedServices: [] });
  const result = ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live,
    now: input.now
  });
  assert.equal(result.code, 'service_dependency_missing');
});

test('a scope attributed to the wrong provider cannot satisfy a requirement', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const live = liveEvidenceFor(scenario.manifest);
  live.grants.github.scopes = [...live.grants.github.scopes, 'page.write'];
  live.grants.cloudflare.scopes = live.grants.cloudflare.scopes
    .filter(scope => scope !== 'page.write');
  const result = ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live,
    now: input.now
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'grant_scope_missing');
  assert.match(result.detail, /page\.write/);
});

test('a domain attach does not demand the dependency provider grant again', () => {
  const scenario = makeScenario('domain');
  const live = liveEvidenceFor(scenario.manifest);
  delete live.grants.github;
  const authorization = ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: { authorizationEpoch: AUTHORIZATION_EPOCH, sessionHash: SESSION_HASH },
    live,
    now: NOW + 3
  });
  assert.equal(authorization.ok, true, authorization.code);
  assert.equal(authorization.requiredScopes.includes('contents:write'), false);
});

test('stale, future, expired or unauthenticated evidence is refused', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const base = {
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    now: input.now
  };
  assert.equal(ws3.verifyLiveFence({ ...base, live: { ...input.live, observedAt: NOW - 901 } }).code,
    'evidence_stale');
  assert.equal(ws3.verifyLiveFence({ ...base, live: { ...input.live, observedAt: NOW + 100 } }).code,
    'evidence_from_future');
  assert.equal(ws3.verifyLiveFence({ ...base, live: { ...input.live, expiresAt: NOW - 1 } }).code,
    'evidence_expired');
  assert.equal(ws3.verifyLiveFence({ ...base, live: { ...input.live, authenticated: false } }).code,
    'session_unauthenticated');
  assert.equal(ws3.verifyLiveFence({ ...base, live: { ...input.live, v: 2 } }).code,
    'invalid_live_evidence');
});

test('a session, epoch, owner, account or site change is refused', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const base = {
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    now: input.now
  };
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, session: { ...input.live.session, hash: 'd'.repeat(64) } }
  }).code, 'session_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, session: { ...input.live.session, authorizationEpoch: 8 } }
  }).code, 'authorization_epoch_changed');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, session: { ...input.live.session, ownerId: 999 } }
  }).code, 'tenant_owner_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, session: { ...input.live.session, ownerLogin: 'other' } }
  }).code, 'tenant_owner_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, session: { ...input.live.session, accountId: 'e'.repeat(32) } }
  }).code, 'tenant_account_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, siteId: 'site_other' }
  }).code, 'tenant_site_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: { ...input.live, session: { ...input.live.session, expiresAt: NOW - 1 } }
  }).code, 'session_expired');
});

test('a missing, expired or disconnected grant is refused', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const base = {
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    now: input.now
  };
  const withoutGithub = {
    ...input.live,
    grants: { ...input.live.grants, github: undefined }
  };
  assert.equal(ws3.verifyLiveFence({ ...base, live: withoutGithub }).code, 'grant_not_connected');
  assert.equal(ws3.verifyLiveFence({
    ...base,
    live: {
      ...input.live,
      grants: { ...input.live.grants,
        github: { ...input.live.grants.github, connected: false } }
    }
  }).code, 'grant_not_connected');
  assert.equal(ws3.verifyLiveFence({
    ...base,
    live: {
      ...input.live,
      grants: { ...input.live.grants,
        github: { ...input.live.grants.github, expiresAt: NOW + 1 } }
    }
  }).code, 'grant_expired');
  assert.equal(ws3.verifyLiveFence({
    ...base,
    live: {
      ...input.live,
      grants: { ...input.live.grants,
        github: { ...input.live.grants.github, scopes: ['contents:write'] } }
    }
  }).code, 'grant_scope_missing');
  assert.equal(ws3.verifyLiveFence({
    ...base,
    live: {
      ...input.live,
      grants: { ...input.live.grants,
        github: { ...input.live.grants.github, scopes: [1, 'contents:write'] } }
    }
  }).code, 'invalid_live_evidence');
});

test('a provider resource must be the deterministic resource WS2 named', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const base = {
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    now: input.now
  };
  const mutate = (key, change) => ({
    ...input.live,
    resources: input.live.resources.map(item => item.key === key ? { ...item, ...change } : item)
  });
  assert.equal(ws3.verifyLiveFence({
    ...base, live: mutate('repository', { name: 'someone-else' })
  }).code, 'resource_identity_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: mutate('repository', { resourceId: 'bad id!' })
  }).code, 'resource_id_invalid');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: mutate('repository', { ownerId: 999 })
  }).code, 'resource_owner_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: mutate('pages_project', { accountId: 'e'.repeat(32) })
  }).code, 'resource_account_mismatch');
  assert.equal(ws3.verifyLiveFence({
    ...base, live: mutate('repository', { provider: 'cloudflare' })
  }).code, 'resource_provider_mismatch');

  const missing = {
    ...input.live,
    resources: input.live.resources.filter(item => item.key !== 'repository')
  };
  assert.equal(ws3.verifyLiveFence({ ...base, live: missing }).code, 'resource_not_found');

  const extra = {
    ...input.live,
    resources: [...input.live.resources, {
      key: 'hidden', provider: 'github', name: 'esp-hidden', resourceId: 'x',
      ownerId: FENCE.owner.id, ownerLogin: FENCE.owner.login
    }]
  };
  assert.equal(ws3.verifyLiveFence({ ...base, live: extra }).code, 'resource_unexpected');

  const duplicate = {
    ...input.live,
    resources: [...input.live.resources, input.live.resources[0]]
  };
  assert.equal(ws3.verifyLiveFence({ ...base, live: duplicate }).code, 'resource_duplicate');

  const invalidDigest = {
    ...input.live,
    resources: input.live.resources.map(item => item.key === 'files'
      ? { ...item, identityDigest: 'f'.repeat(64) }
      : item)
  };
  assert.equal(ws3.verifyLiveFence({ ...base, live: invalidDigest }).code,
    'resource_identity_mismatch');
});

test('a fence or approval mismatch is refused before any resource check', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const otherFence = {
    ...FENCE,
    site: { id: 'site_other', slug: 'other-studio' }
  };
  const otherManifest = makeManifest('zip_launch', { fence: otherFence });
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live: { ...input.live, siteId: otherFence.site.id },
    now: input.now
  }).code, 'tenant_site_mismatch');
  assert.equal(ws3.verifyLiveFence({
    manifest: otherManifest,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'tenant_fence_mismatch');
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: { ...scenario.approval, manifestDigest: 'f'.repeat(64) },
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'fence_manifest_mismatch');
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: { ...scenario.approval, manifestDigest: undefined },
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'fence_manifest_mismatch');
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: { ...scenario.approval, fence: otherFence },
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'tenant_fence_mismatch');
  assert.equal(ws3.verifyLiveFence({
    manifest: {},
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'fence_manifest_invalid');
});

test('an uninstall fence requires its matching base manifest', () => {
  const scenario = makeUninstallScenario('zip_launch');
  const input = authorizationFor(scenario, { baseManifest: scenario.baseManifest });
  const ok = ws3.verifyLiveFence({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    now: input.now
  });
  assert.equal(ok.ok, true, ok.code);

  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'fence_base_missing');

  const otherBase = makeManifest('zip_launch', {
    fence: { ...FENCE, site: { id: 'site_other', slug: 'other-studio' } }
  });
  assert.equal(ws3.verifyLiveFence({
    manifest: scenario.manifest,
    baseManifest: otherBase,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    now: input.now
  }).code, 'fence_base_mismatch');
});

test('assertLiveFence throws the stable refusal code', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  throwsCode(() => ws3.assertLiveFence({
    manifest: scenario.manifest,
    approval: scenario.approval,
    expected: { authorizationEpoch: AUTHORIZATION_EPOCH, sessionHash: SESSION_HASH },
    live: { ...input.live, authenticated: false },
    now: input.now
  }), 'live_fence_refused');
});

// ---------------------------------------------------------------------------
// Single-use write permits
// ---------------------------------------------------------------------------

test('every non-manual operation receives a verifiable permit', () => {
  for (const serviceId of SERVICE_IDS) {
    const scenario = makeScenario(serviceId);
    const input = authorizationFor(scenario);
    const execution = executionForScenario(scenario, { now: input.now });
    for (const { entry, descriptor } of nonManualResources(scenario.manifest)) {
      const authorization = authorizationForOperation(
        scenario, entry.key, descriptor.operations.apply
      );
      const permit = ws3.buildWritePermit({
        manifest: scenario.manifest,
        approval: scenario.approval,
        preflight: scenario.preflight,
        execution,
        authorization,
        resourceKey: entry.key,
        operationId: descriptor.operations.apply,
        nonce: 'c'.repeat(32),
        now: input.now + 1
      });
      assert.equal(permit.resourceKey, entry.key);
      assert.equal(permit.singleUse, true);
      assert.ok(permit.expiresAt - permit.issuedAt <= 300);
      const verified = ws3.verifyWritePermit({
        permit,
        manifest: scenario.manifest,
        approval: scenario.approval,
        preflight: scenario.preflight,
        execution,
        live: input.live,
        now: input.now + 2,
        approvalConsumed: true
      });
      assert.equal(verified.ok, true, serviceId + '.' + entry.key + ': ' + verified.code);
    }
  }
});

test('one approval starts one execution and issues a permit for each operation', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const operations = ['repository', 'files', 'pages_project', 'analytics_site'];
  const permits = [];
  for (const resourceKey of operations) {
    const descriptor = ws2.getService('zip_launch').resources
      .find(resource => resource.key === resourceKey);
    permits.push(ws3.buildWritePermit({
      manifest: scenario.manifest,
      approval: scenario.approval,
      preflight: scenario.preflight,
      execution,
      authorization: authorizationForOperation(scenario, resourceKey, descriptor.operations.apply),
      resourceKey,
      operationId: descriptor.operations.apply,
      nonce: 'c'.repeat(32),
      now: input.now + 1
    }));
  }
  assert.equal(new Set(permits.map(permit => permit.executionId)).size, 1);
  assert.deepEqual(permits.map(permit => permit.resourceKey).sort(), operations.slice().sort());
  for (const permit of permits) {
    const verified = ws3.verifyWritePermit({
      permit,
      manifest: scenario.manifest,
      approval: scenario.approval,
      preflight: scenario.preflight,
      execution,
      live: input.live,
      now: input.now + 2,
      approvalConsumed: true
    });
    assert.equal(verified.ok, true, permit.resourceKey + ': ' + verified.code);
  }
  assert.equal(ws3.assertExecutionIssuable({
    approval: scenario.approval, consumedApprovalIds: []
  }), true);
  throwsCode(() => ws3.assertExecutionIssuable({
    approval: scenario.approval,
    consumedApprovalIds: [scenario.approval.approvalId]
  }), 'approval_consumed');
});

test('a first launch can issue and consume a permit at each creation stage', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const stages = [
    ['repository', 'github.repository.create',
      { repository: false, files: false, pages_project: false, analytics_site: false }],
    ['files', 'github.files.commit',
      { repository: true, files: false, pages_project: false, analytics_site: false }],
    ['pages_project', 'cloudflare.pages.project.create',
      { repository: true, files: true, pages_project: false, analytics_site: false }],
    ['analytics_site', 'cloudflare.analytics.site.register',
      { repository: true, files: true, pages_project: true, analytics_site: false }]
  ];
  for (const [resourceKey, operationId, found] of stages) {
    const live = liveEvidenceWith(scenario.manifest, found);
    const permit = ws3.buildWritePermit({
      manifest: scenario.manifest,
      approval: scenario.approval,
      preflight: scenario.preflight,
      execution,
      live,
      expected: input.expected,
      resourceKey,
      operationId,
      nonce: 'c'.repeat(32),
      now: input.now + 1
    });
    const verified = ws3.verifyWritePermit({
      permit,
      manifest: scenario.manifest,
      approval: scenario.approval,
      preflight: scenario.preflight,
      execution,
      live,
      now: input.now + 2,
      approvalConsumed: true
    });
    assert.equal(verified.ok, true, resourceKey + ': ' + verified.code);
  }
});

test('a permit can be built directly from fresh live evidence', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const permit = ws3.buildWritePermit({
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    expected: input.expected,
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    nonce: 'c'.repeat(32),
    now: input.now + 1
  });
  const verified = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    now: input.now + 2,
    approvalConsumed: true
  });
  assert.equal(verified.ok, true);
});

test('a permit is bound to stable facts, not the observation timestamp', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const permit = permitFor(scenario, 'repository', 'github.repository.create', { execution });
  const fresh = liveEvidenceFor(scenario.manifest, {
    observedAt: NOW + 10,
    expiresAt: NOW + 900,
    sessionExpiresAt: NOW + 900
  });
  const verified = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: fresh,
    now: NOW + 11,
    approvalConsumed: true
  });
  assert.equal(verified.ok, true, verified.code);

  const moved = {
    ...fresh,
    resources: fresh.resources.map(resource => resource.key === 'repository'
      ? { ...resource, resourceId: 'resource-moved' }
      : resource)
  };
  const changed = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: moved,
    now: NOW + 11,
    approvalConsumed: true
  });
  assert.equal(changed.ok, false);
  assert.equal(changed.code, 'permit_authorization_changed');
});

test('an uninstall permit is bound to the base identity and delete operation', () => {
  const scenario = makeUninstallScenario('zip_launch');
  const input = authorizationFor(scenario, { baseManifest: scenario.baseManifest });
  const execution = executionForScenario(scenario, { now: input.now });
  const authorization = ws3.verifyLiveFence({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest,
    approval: scenario.approval,
    expected: input.expected,
    live: input.live,
    resourceKey: 'pages_project',
    operationId: 'cloudflare.pages.project.delete',
    now: input.now
  });
  const permit = ws3.buildWritePermit({
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    authorization,
    resourceKey: 'pages_project',
    operationId: 'cloudflare.pages.project.delete',
    nonce: 'c'.repeat(32),
    now: input.now + 1
  });
  assert.equal(permit.decision, 'uninstall');
  assert.equal(permit.providerName, 'esp-willow-studio-site');
  const verified = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    baseManifest: scenario.baseManifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    now: input.now + 2,
    approvalConsumed: true
  });
  assert.equal(verified.ok, true, verified.code);
});

test('a permit is single use and an execution starts only once', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const permit = permitFor(scenario, 'repository', 'github.repository.create', { execution });
  const consumed = ws3.consumeWritePermit({ permit, consumedPermitIds: [] });
  assert.deepEqual(consumed, [permit.permitId]);
  throwsCode(() => ws3.consumeWritePermit({ permit, consumedPermitIds: consumed }),
    'write_permit_consumed');
  assert.equal(ws3.isWritePermit(permit), true);
  assert.match(ws3.permitDigest(permit), /^[a-f0-9]{64}$/);
  assert.equal(typeof ws3.canonicalPermit(permit), 'string');

  const replay = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    now: input.now + 2,
    approvalConsumed: true,
    consumedPermitIds: consumed
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.code, 'write_permit_consumed');

  throwsCode(() => ws3.assertPermitIssuable({
    execution,
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    issuedPermitKeys: [execution.executionId + ':repository:github.repository.create']
  }), 'permit_already_issued');
  throwsCode(() => ws3.assertPermitIssuable({
    execution,
    resourceKey: 'repository',
    operationId: 'cloudflare.pages.project.create'
  }), 'execution_operation_missing');
});

test('a permit cannot outlive five minutes or the evidence it binds', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  throwsCode(() => ws3.buildWritePermit({
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    expected: input.expected,
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    nonce: 'c'.repeat(32),
    ttlSeconds: 301,
    now: input.now + 1
  }), 'invalid_permit_lifetime');
  throwsCode(() => ws3.buildWritePermit({
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    expected: input.expected,
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    nonce: 'short',
    now: input.now + 1
  }), 'invalid_permit_nonce');
  const shortEvidence = authorizationFor(scenario, {
    expiresAt: NOW + 2, observedAt: NOW, now: NOW + 1
  });
  const shortestExecution = executionForScenario(scenario, { now: NOW + 1 });
  const shortest = ws3.buildWritePermit({
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution: shortestExecution,
    live: shortEvidence.live,
    expected: shortEvidence.expected,
    resourceKey: 'repository',
    operationId: 'github.repository.create',
    nonce: 'c'.repeat(32),
    ttlSeconds: 300,
    now: NOW + 1
  });
  assert.equal(shortest.expiresAt, NOW + 2);
});

test('a modified permit, manifest, preflight, approval or fence is refused', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const permit = permitFor(scenario, 'repository', 'github.repository.create', { execution });
  const verify = overrides => ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    now: input.now + 2,
    approvalConsumed: true,
    ...overrides
  });

  const tampered = { ...permit, providerName: 'esp-someone-else' };
  assert.equal(ws3.verifyWritePermit({
    ...{ permit: tampered, manifest: scenario.manifest, approval: scenario.approval,
      preflight: scenario.preflight, execution, live: input.live, now: input.now + 2,
      approvalConsumed: true }
  }).code, 'permit_mismatch');

  const otherExecution = executionForScenario(scenario, { now: input.now + 1 });
  assert.equal(verify({ execution: otherExecution }).code, 'permit_execution_mismatch');

  assert.equal(verify({ manifest: makeManifest('zip_launch', { facts: { providerPlan: 'paid' } }) }).code,
    'permit_manifest_changed');
  assert.equal(verify({
    preflight: { ...scenario.preflight, digest: 'f'.repeat(64) }
  }).code, 'permit_capability_changed');
  assert.equal(verify({
    approval: { ...scenario.approval, approvalDigest: 'f'.repeat(64) }
  }).code, 'permit_approval_mismatch');
  assert.equal(verify({ consumedPermitIds: [permit.permitId] }).code, 'write_permit_consumed');
  assert.equal(verify({ approvalConsumed: false }).code, 'approval_not_consumed');
  assert.equal(ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    now: input.now + 2,
    approvalConsumed: true
  }).code, 'live_evidence_missing');
});

test('a revocation or scope change between permit issue and consumption is refused', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const permit = permitFor(scenario, 'repository', 'github.repository.create', { execution });

  const expiredGrant = {
    ...input.live,
    grants: {
      ...input.live.grants,
      github: { ...input.live.grants.github, expiresAt: input.now + 2 }
    }
  };
  const result = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: expiredGrant,
    now: input.now + 3,
    approvalConsumed: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'permit_live_fence_changed');

  const reauthorized = {
    ...input.live,
    session: { ...input.live.session, authorizationEpoch: AUTHORIZATION_EPOCH + 1 }
  };
  const second = ws3.verifyWritePermit({
    permit,
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: reauthorized,
    now: input.now + 3,
    approvalConsumed: true
  });
  assert.equal(second.ok, false);
  assert.equal(second.code, 'permit_live_fence_changed');
});

test('a permit for one resource cannot authorize another operation or identity', () => {
  const scenario = makeScenario('zip_launch');
  const input = authorizationFor(scenario);
  const execution = executionForScenario(scenario, { now: input.now });
  const permit = permitFor(scenario, 'repository', 'github.repository.create', { execution });
  const wrongResource = ws3.verifyWritePermit({
    permit: { ...permit, resourceKey: 'files' },
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    now: input.now + 2,
    approvalConsumed: true
  });
  assert.equal(wrongResource.ok, false);

  throwsCode(() => ws3.buildWritePermit({
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    expected: input.expected,
    resourceKey: 'repository',
    operationId: 'cloudflare.pages.project.create',
    nonce: 'c'.repeat(32),
    now: input.now + 1
  }), 'write_permit_operation_mismatch');
  throwsCode(() => ws3.buildWritePermit({
    manifest: scenario.manifest,
    approval: scenario.approval,
    preflight: scenario.preflight,
    execution,
    live: input.live,
    expected: input.expected,
    resourceKey: 'github_app',
    operationId: 'github.repository.create',
    nonce: 'c'.repeat(32),
    now: input.now + 1
  }), 'write_permit_resource_missing');
});

// ---------------------------------------------------------------------------
// Provider plan limits and cost consent
// ---------------------------------------------------------------------------

test('an included service needs no cost acknowledgement and claims no estimate', () => {
  const review = ws3.evaluateCostReview({
    serviceId: 'zip_launch', planEvidence: null, usage: {}, acknowledgement: false, now: NOW + 1
  });
  assert.equal(review.status, 'included');
  assert.equal(review.requiresOwnerConsent, false);
  assert.equal(review.canProvision, true);
  assert.equal(review.estimatedMonthlyCostUsd, null);
  assert.equal(ws3.assertCostReviewReady(review), true);
});

test('a reviewed service needs fresh plan evidence and an explicit acknowledgement', () => {
  for (const serviceId of ['forms', 'assistant']) {
    const usage = serviceId === 'forms' ? FORMS_USAGE : ASSISTANT_USAGE;
    const ready = ws3.evaluateCostReview({
      serviceId,
      planEvidence: planEvidence(),
      usage,
      acknowledgement: true,
      expectedAccountId: FENCE.account.accountId,
      now: NOW + 1
    });
    assert.equal(ready.status, 'ready', serviceId);
    assert.equal(ready.canProvision, true);
    assert.equal(ready.acknowledged, true);
    assert.equal(ready.estimatedMonthlyCostUsd, null);
    assert.equal(ws3.assertCostReviewReady(ready), true);

    const unacknowledged = ws3.evaluateCostReview({
      serviceId, planEvidence: planEvidence(), usage, acknowledgement: false,
      expectedAccountId: FENCE.account.accountId, now: NOW + 1
    });
    assert.equal(unacknowledged.canProvision, false);
    assert.ok(unacknowledged.findings.some(item => item.code === 'cost_acknowledgement_required'));
  }
});

test('missing, stale, future or foreign plan evidence blocks a reviewed service', () => {
  const base = {
    serviceId: 'forms', usage: FORMS_USAGE, acknowledgement: true,
    expectedAccountId: FENCE.account.accountId, now: NOW + 1000
  };
  assert.ok(ws3.evaluateCostReview({ ...base, planEvidence: null }).findings
    .some(item => item.code === 'plan_evidence_missing'));
  assert.ok(ws3.evaluateCostReview({ ...base, planEvidence: planEvidence({ observedAt: NOW - 901 }) })
    .findings.some(item => item.code === 'plan_evidence_stale'));
  assert.ok(ws3.evaluateCostReview({
    serviceId: 'forms', usage: FORMS_USAGE, acknowledgement: true, now: NOW,
    expectedAccountId: FENCE.account.accountId,
    planEvidence: planEvidence({ observedAt: NOW + 100 })
  }).findings.some(item => item.code === 'plan_evidence_future'));
  assert.ok(ws3.evaluateCostReview({ ...base, planEvidence: planEvidence({ expiresAt: NOW }) })
    .findings.some(item => item.code === 'plan_evidence_expired'));
  assert.ok(ws3.evaluateCostReview({
    ...base, expectedAccountId: 'f'.repeat(32), planEvidence: planEvidence()
  }).findings.some(item => item.code === 'plan_account_mismatch'));
  assert.ok(ws3.evaluateCostReview({
    ...base, planEvidence: planEvidence({ provider: 'github' })
  }).findings.some(item => item.code === 'plan_provider_mismatch'));
  assert.ok(ws3.evaluateCostReview({
    ...base, planEvidence: planEvidence({ plan: 'enterprise' })
  }).findings.some(item => item.code === 'plan_unknown'));
});

test('a published free allowance can block a forms or assistant enablement', () => {
  const overD1 = {
    ...FORMS_USAGE,
    d1: { ...FORMS_USAGE.d1, rowsWrittenPerDay: 200000 }
  };
  const review = ws3.evaluateCostReview({
    serviceId: 'forms',
    planEvidence: planEvidence(),
    usage: overD1,
    acknowledgement: true,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(review.status, 'over_limit');
  assert.equal(review.canProvision, false);
  assert.ok(review.findings.some(item => item.code === 'plan_limit_exceeded' &&
    item.reason === 'd1_rows_written_exceeded'));
  throwsCode(() => ws3.assertCostReviewReady(review), 'cost_review_not_ready');

  const noUsage = ws3.evaluateCostReview({
    serviceId: 'assistant',
    planEvidence: planEvidence(),
    usage: { workers: {}, d1: {}, ai: {} },
    acknowledgement: true,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(noUsage.canProvision, false);
  assert.ok(noUsage.findings.some(item => item.code === 'usage_evidence_invalid'));

  const negative = ws3.evaluateCostReview({
    serviceId: 'forms',
    planEvidence: planEvidence(),
    usage: { ...FORMS_USAGE, d1: { ...FORMS_USAGE.d1, rowsReadPerDay: -1 } },
    acknowledgement: true,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(negative.canProvision, false);
  assert.ok(negative.findings.some(item => item.code === 'usage_evidence_invalid'));
});

test('a paid plan needs a separate overage acknowledgement', () => {
  const paid = ws3.evaluateCostReview({
    serviceId: 'forms',
    planEvidence: planEvidence({ plan: 'paid' }),
    usage: FORMS_USAGE,
    acknowledgement: true,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(paid.canProvision, false);
  assert.ok(paid.findings.some(item => item.code === 'paid_plan_review_required'));

  const acknowledged = ws3.evaluateCostReview({
    serviceId: 'forms',
    planEvidence: planEvidence({ plan: 'paid' }),
    usage: FORMS_USAGE,
    acknowledgement: true,
    budgetAcknowledged: true,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(acknowledged.status, 'ready');
  assert.equal(acknowledged.canProvision, true);
});

test('cost consent copy names the account, products and limit, never a dollar estimate', () => {
  const review = ws3.evaluateCostReview({
    serviceId: 'forms', planEvidence: planEvidence(), usage: FORMS_USAGE,
    acknowledgement: true, expectedAccountId: FENCE.account.accountId, now: NOW + 1
  });
  const copy = ws3.costConsentCopy(review);
  assert.ok(copy.body.includes(FENCE.account.accountId));
  assert.ok(copy.body.includes('d1'));
  assert.ok(copy.body.includes('No dollar estimate'));
  assert.equal(copy.estimatedMonthlyCostUsd, null);
  assert.deepEqual(copy.limits, review.limits);
});

test('the ZIP Free-plan CPU limit fails closed and a paid plan does not', () => {
  const free = ws3.assessZipCpu({ planEvidence: planEvidence(), observedCpuMs: 95, expectedAccountId: FENCE.account.accountId, now: NOW + 1 });
  assert.equal(free.ok, false);
  assert.equal(free.code, 'workers_cpu_limit_exceeded');
  assert.equal(free.limit, 10);

  const within = ws3.assessZipCpu({ planEvidence: planEvidence(), observedCpuMs: 8, expectedAccountId: FENCE.account.accountId, now: NOW + 1 });
  assert.equal(within.ok, true);
  assert.equal(within.code, null);

  const unmeasured = ws3.assessZipCpu({ planEvidence: planEvidence(), observedCpuMs: null, expectedAccountId: FENCE.account.accountId, now: NOW + 1 });
  assert.equal(unmeasured.ok, false);
  assert.equal(unmeasured.code, 'workers_cpu_unmeasured');

  const paid = ws3.assessZipCpu({
    planEvidence: planEvidence({ plan: 'paid' }), observedCpuMs: 95,
    expectedAccountId: FENCE.account.accountId, now: NOW + 1
  });
  assert.equal(paid.ok, true);
  assert.equal(paid.limit, null);

  const stale = ws3.assessZipCpu({
    planEvidence: planEvidence({ observedAt: NOW - 901 }), observedCpuMs: 8,
    expectedAccountId: FENCE.account.accountId, now: NOW + 1
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'plan_evidence_stale');
});

test('plan evidence must be bound to the account whose limits govern the write', () => {
  const noAccount = ws3.evaluateCostReview({
    serviceId: 'forms',
    planEvidence: planEvidence(),
    usage: FORMS_USAGE,
    acknowledgement: true,
    now: NOW + 1
  });
  assert.equal(noAccount.canProvision, false);
  assert.ok(noAccount.findings.some(item => item.code === 'expected_account_missing'));

  const foreign = ws3.evaluateCostReview({
    serviceId: 'forms',
    planEvidence: planEvidence({ accountId: 'f'.repeat(32) }),
    usage: FORMS_USAGE,
    acknowledgement: true,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(foreign.canProvision, false);
  assert.ok(foreign.findings.some(item => item.code === 'plan_account_mismatch'));

  const zipNoAccount = ws3.assessZipCpu({
    planEvidence: planEvidence(), observedCpuMs: 8, now: NOW + 1
  });
  assert.equal(zipNoAccount.ok, false);
  assert.equal(zipNoAccount.code, 'expected_account_missing');

  const zipForeign = ws3.assessZipCpu({
    planEvidence: planEvidence({ accountId: 'f'.repeat(32) }),
    observedCpuMs: 8,
    expectedAccountId: FENCE.account.accountId,
    now: NOW + 1
  });
  assert.equal(zipForeign.ok, false);
  assert.equal(zipForeign.code, 'plan_account_mismatch');
});

test('manifest cost facts must match the reviewed policy', () => {
  const forms = makeManifest('forms');
  assert.deepEqual(ws3.auditCostFacts({ serviceId: 'forms', facts: forms.facts }),
    { ok: true, codes: [] });
  assert.ok(ws3.auditCostFacts({ serviceId: 'forms', facts: { ...forms.facts, costReview: 'not_required' } })
    .codes.includes('cost_review_required'));
  assert.ok(ws3.auditCostFacts({ serviceId: 'zip_launch', facts: { ...makeManifest('zip_launch').facts,
    costReview: 'reviewed' } }).codes.includes('cost_review_unexpected'));
  assert.ok(ws3.auditCostFacts({ serviceId: 'zip_launch', facts: { ...makeManifest('zip_launch').facts,
    providerPlan: null } }).codes.includes('provider_plan_missing'));
});

// ---------------------------------------------------------------------------
// Privacy, data location and retention
// ---------------------------------------------------------------------------

test('forms and assistant keep personal data in the customer account', () => {
  const forms = ws3.planPrivacyReview({
    serviceId: 'forms', classification: 'personal', retentionDays: 30,
    deletionPlan: 'time-bound', acknowledged: true, now: NOW + 1
  });
  assert.equal(forms.status, 'ready');
  assert.equal(forms.centralStore, false);
  assert.equal(forms.onboardingDatabase, false);
  assert.ok(forms.locations.includes('customer-d1'));
  assert.equal(forms.locations.includes('onboarding-d1'), false);

  const assistant = ws3.planPrivacyReview({
    serviceId: 'assistant', classification: 'private', retentionDays: 30,
    deletionPlan: 'owner-delete', acknowledged: true, now: NOW + 1
  });
  assert.equal(assistant.status, 'ready');
  assert.ok(assistant.locations.includes('customer-d1'));
  assert.equal(assistant.centralStore, false);
  assert.equal(ws3.assertPrivacyReviewReady(assistant), true);
});

test('personal data needs acknowledgement, retention and a deletion plan', () => {
  const base = {
    serviceId: 'forms', classification: 'personal', retentionDays: 30,
    deletionPlan: 'time-bound', now: NOW + 1
  };
  const unacknowledged = ws3.planPrivacyReview({ ...base, acknowledged: false });
  assert.equal(unacknowledged.canProvision, false);
  assert.ok(unacknowledged.findings.some(item => item.code === 'privacy_acknowledgement_required'));

  assert.ok(ws3.planPrivacyReview({ ...base, acknowledged: true, retentionDays: 0 })
    .findings.some(item => item.code === 'personal_data_needs_retention'));
  assert.ok(ws3.planPrivacyReview({ ...base, acknowledged: true, retentionDays: 366 })
    .findings.some(item => item.code === 'invalid_retention'));
  assert.ok(ws3.planPrivacyReview({ ...base, acknowledged: true, retentionDays: 500 })
    .findings.some(item => item.code === 'invalid_retention'));
  assert.ok(ws3.planPrivacyReview({ ...base, acknowledged: true, retentionDays: 0 })
    .findings.some(item => item.code === 'retention_out_of_range'));
  assert.ok(ws3.planPrivacyReview({ ...base, acknowledged: true, deletionPlan: 'none' })
    .findings.some(item => item.code === 'deletion_plan_mismatch'));
  assert.ok(ws3.planPrivacyReview({ ...base, acknowledged: true, classification: 'none' })
    .findings.some(item => item.code === 'privacy_classification_mismatch'));
  throwsCode(() => ws3.assertPrivacyReviewReady(unacknowledged), 'privacy_review_not_ready');
});

test('a non-personal service may not retain data', () => {
  const review = ws3.planPrivacyReview({
    serviceId: 'zip_launch', classification: 'none', retentionDays: 7,
    deletionPlan: 'none', now: NOW + 1
  });
  assert.equal(review.canProvision, false);
  assert.ok(review.findings.some(item => item.code === 'retention_without_personal_data'));
});

test('data location is allow-listed per service', () => {
  assert.equal(ws3.assertDataLocation({ serviceId: 'forms', location: 'customer-d1' }), true);
  assert.equal(ws3.assertDataLocation({ serviceId: 'assistant', location: 'customer-d1' }), true);
  throwsCode(() => ws3.assertDataLocation({ serviceId: 'forms', location: 'onboarding-d1' }),
    'data_location_forbidden');
  throwsCode(() => ws3.assertDataLocation({ serviceId: 'assistant', location: 'platform-r2-staging' }),
    'data_location_forbidden');
});

test('privacy consent copy names the location, retention and deletion path', () => {
  const review = ws3.planPrivacyReview({
    serviceId: 'forms', classification: 'personal', retentionDays: 30,
    deletionPlan: 'time-bound', acknowledged: true, now: NOW + 1
  });
  const copy = ws3.privacyConsentCopy(review);
  assert.ok(copy.body.includes('customer-d1'));
  assert.ok(copy.body.includes('30 days'));
  assert.ok(copy.body.includes('time-bound'));
  assert.equal(copy.ownerExport, 'owner-d1-export');
});

test('retention expiry is bounded and derived without a clock read', () => {
  assert.equal(ws3.retentionExpiry({ approvedAt: NOW, retentionDays: 0 }), null);
  assert.equal(ws3.retentionExpiry({ approvedAt: NOW, retentionDays: 30 }), NOW + 30 * 86400);
  assert.equal(ws3.isRetentionExpired({ approvedAt: NOW, retentionDays: 30, now: NOW + 30 * 86400 }),
    true);
  assert.equal(ws3.isRetentionExpired({ approvedAt: NOW, retentionDays: 30, now: NOW + 1 }), false);
  throwsCode(() => ws3.retentionExpiry({ approvedAt: NOW, retentionDays: 366 }), 'invalid_retention');
});

test('a log record cannot carry a form submission or conversation', () => {
  assert.equal(ws3.assertNoPersonalDataInLogs({
    event: 'launch_started', siteId: 'site_willow', service: 'zip_launch', count: 1
  }), true);
  throwsCode(() => ws3.assertNoPersonalDataInLogs({ event: 'form_submitted',
    reply_email: 'owner@willow.example' }), 'personal_data_in_log');
  throwsCode(() => ws3.assertNoPersonalDataInLogs({ event: 'form_submitted',
    fields_json: '{"name":"Ada"}' }), 'personal_data_in_log');
  throwsCode(() => ws3.assertNoPersonalDataInLogs({ event: 'launch_started',
    email: 'owner@willow.example' }), 'personal_data_in_log');
  throwsCode(() => ws3.assertNoPersonalDataInLogs({ event: 'launch_started',
    nested: { submission: { name: 'Ada' } } }), 'log_field_forbidden');
  throwsCode(() => ws3.assertNoPersonalDataInLogs({ event: 'launch_started',
    message: 'hello owner@willow.example' }), 'personal_data_in_log');
  throwsCode(() => ws3.assertNoPersonalDataInLogs([{ event: 'launch_started' }]),
    'invalid_audit_event');
  throwsCode(() => ws3.assertNoPersonalDataInLogs({ event: 'launch_started', bytes: -1 }),
    'log_value_forbidden');
});

test('manifest privacy facts must match the WS2 policy and forbid central credentials', () => {
  const forms = makeManifest('forms');
  assert.deepEqual(ws3.auditPrivacyFacts({ serviceId: 'forms', facts: forms.facts }),
    { ok: true, codes: [] });
  assert.ok(ws3.auditPrivacyFacts({ serviceId: 'forms', facts: { ...forms.facts,
    dataClassification: 'none' } }).codes.includes('privacy_classification_mismatch'));
  assert.ok(ws3.auditPrivacyFacts({ serviceId: 'forms', facts: { ...forms.facts,
    retentionDays: 0 } }).codes.includes('retention_out_of_range'));
  assert.ok(ws3.auditPrivacyFacts({ serviceId: 'forms', facts: { ...forms.facts,
    privacyReviewed: false } }).codes.includes('privacy_review_required'));
  assert.ok(ws3.auditPrivacyFacts({ serviceId: 'forms', facts: { ...forms.facts,
    durableCentralCredentials: true } }).codes.includes('durable_central_credentials_forbidden'));
});

// ---------------------------------------------------------------------------
// Revocation
// ---------------------------------------------------------------------------

function revocationPlan(overrides = {}) {
  return ws3.planRevocation({
    session: {
      hash: SESSION_HASH,
      ownerId: FENCE.owner.id,
      githubConnected: true,
      cloudflareConnected: true
    },
    grants: { github: true, cloudflare: true },
    openAttempts: 1,
    now: NOW,
    ...overrides
  });
}

function revocationSteps(plan, overrides = {}) {
  return plan.steps.map(step => ({
    id: step.id,
    outcome: overrides[step.id] ?? (step.kind === 'local' ? 'done' : 'revoked')
  }));
}

test('a revocation plan deletes local state before touching a provider', () => {
  const plan = revocationPlan();
  assert.equal(plan.localFirst, true);
  assert.deepEqual(plan.providers, ['github', 'cloudflare']);
  assert.equal(plan.steps[0].id, 'delete-local-session');
  assert.equal(plan.steps[0].kind, 'local');
  assert.ok(plan.steps.some(step => step.id === 'fence-open-attempts'));
  const firstProvider = plan.steps.findIndex(step => step.kind === 'provider');
  const lastLocal = plan.steps.map(step => step.kind).lastIndexOf('local');
  assert.ok(firstProvider > 0);
  assert.ok(lastLocal < firstProvider || plan.steps[lastLocal].id === 'record-revocation-receipt');
  assert.match(plan.planDigest, /^[a-f0-9]{64}$/);
  assert.equal(ws3.assertCredentialNotRevoked({ revokedAt: null, now: NOW }), true);
});

test('a complete revocation receipt proves a full sign-out', () => {
  const plan = revocationPlan();
  const receipt = ws3.buildRevocationReceipt({
    plan, steps: revocationSteps(plan), finishedAt: NOW + 1
  });
  const result = ws3.verifyRevocationReceipt({ plan, receipt });
  assert.equal(result.ok, true);
  assert.equal(result.localComplete, true);
  assert.equal(result.fullyRevoked, true);
  assert.deepEqual(result.unconfirmed, []);
  assert.equal(ws3.assertFullyRevoked(result), true);
  assert.equal(ws3.revocationSummary(plan).planDigest, plan.planDigest);
});

test('an unconfirmed provider revocation is honest, not success', () => {
  const plan = revocationPlan();
  const receipt = ws3.buildRevocationReceipt({
    plan,
    steps: revocationSteps(plan, { 'revoke-github-grant': 'unconfirmed' }),
    finishedAt: NOW + 1
  });
  const result = ws3.verifyRevocationReceipt({ plan, receipt });
  assert.equal(result.ok, true);
  assert.equal(result.localComplete, true);
  assert.equal(result.fullyRevoked, false);
  assert.deepEqual(result.unconfirmed, ['github']);
  assert.deepEqual(result.codes, ['revocation_unconfirmed']);
  throwsCode(() => ws3.assertFullyRevoked(result), 'revocation_unconfirmed');
});

test('a revocation receipt cannot omit, duplicate or reorder a step', () => {
  const plan = revocationPlan();
  assert.throws(() => ws3.buildRevocationReceipt({
    plan, steps: revocationSteps(plan).slice(0, -1), finishedAt: NOW + 1
  }), error => error.code === 'revocation_step_missing');

  const duplicate = revocationSteps(plan);
  duplicate[1] = { ...duplicate[1], id: duplicate[0].id };
  assert.throws(() => ws3.buildRevocationReceipt({
    plan, steps: duplicate, finishedAt: NOW + 1
  }), error => error.code === 'revocation_step_duplicate');

  const receipt = ws3.buildRevocationReceipt({ plan, steps: revocationSteps(plan), finishedAt: NOW + 1 });
  const reversedSteps = [...receipt.steps].reverse();
  const reversed = { ...receipt, steps: reversedSteps };
  const result = ws3.verifyRevocationReceipt({ plan, receipt: reversed });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'invalid_revocation_receipt');
  assert.equal(ws3.verifyRevocationReceipt({
    plan, receipt: { ...receipt, steps: [...receipt.steps].reverse().map(item => item),
      sessionHash: 'f'.repeat(64) }
  }).code, 'revocation_session_mismatch');
});

test('a revocation receipt cannot be reused for another plan or modified', () => {
  const plan = revocationPlan();
  const receipt = ws3.buildRevocationReceipt({ plan, steps: revocationSteps(plan), finishedAt: NOW + 1 });
  const otherPlan = revocationPlan({ openAttempts: 0 });
  assert.equal(ws3.verifyRevocationReceipt({ plan: otherPlan, receipt }).code,
    'revocation_plan_mismatch');
  assert.equal(ws3.verifyRevocationReceipt({
    plan, receipt: { ...receipt, finishedAt: NOW + 2 }
  }).code, 'invalid_revocation_receipt');
  assert.equal(ws3.verifyRevocationReceipt({
    plan, receipt: { ...receipt, receiptDigest: 'f'.repeat(64) }
  }).code, 'invalid_revocation_receipt');
  assert.equal(ws3.verifyRevocationReceipt({ plan: null, receipt }).code, 'invalid_revocation_plan');
});

test('a revocation receipt cannot put provider calls before local invalidation', () => {
  const plan = revocationPlan();
  const receipt = ws3.buildRevocationReceipt({
    plan, steps: revocationSteps(plan), finishedAt: NOW + 1
  });
  const reversed = { ...receipt, steps: [...receipt.steps].reverse() };
  const { receiptDigest: ignored, ...envelope } = reversed;
  const tampered = { ...envelope, receiptDigest: digestOf(envelope) };
  const result = ws3.verifyRevocationReceipt({ plan, receipt: tampered });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'revocation_order_invalid');
});

test('a planned connected provider cannot claim it was not connected', () => {
  const plan = revocationPlan();
  assert.throws(() => ws3.buildRevocationReceipt({
    plan,
    steps: revocationSteps(plan, { 'revoke-github-grant': 'not-connected' }),
    finishedAt: NOW + 1
  }), error => error.code === 'revocation_provider_outcome_invalid');

  const receipt = ws3.buildRevocationReceipt({
    plan, steps: revocationSteps(plan), finishedAt: NOW + 1
  });
  const changed = {
    ...receipt,
    steps: receipt.steps.map(step => step.id === 'revoke-github-grant'
      ? { ...step, outcome: 'not-connected' }
      : step)
  };
  const { receiptDigest: ignored, ...envelope } = changed;
  const tampered = { ...envelope, receiptDigest: digestOf(envelope) };
  const result = ws3.verifyRevocationReceipt({ plan, receipt: tampered });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'revocation_provider_outcome_invalid');
});

test('an already-revoked or future-dated credential is refused', () => {
  throwsCode(() => ws3.assertCredentialNotRevoked({ revokedAt: NOW, now: NOW }), 'credential_revoked');
  assert.equal(ws3.assertCredentialNotRevoked({ revokedAt: NOW + 10, now: NOW }), true);
  throwsCode(() => ws3.assertCredentialNotRevoked({ revokedAt: 'soon', now: NOW }),
    'invalid_revocation_time');
  throwsCode(() => ws3.validateRevocationProviders(['github', 'aws']), 'invalid_revocation_provider');
});

// ---------------------------------------------------------------------------
// Domain/OAuth review record and published contract
// ---------------------------------------------------------------------------

test('the Domain/OAuth review is complete, evidence-backed and honest about its signoff', () => {
  const summary = ws3.reviewSummary();
  assert.equal(summary.readyForDomainReview, true);
  assert.equal(summary.signoffPending, true);
  assert.equal(summary.status, 'signoff_pending');
  assert.equal(summary.readyForM0, false);
  assert.equal(summary.readyForActivation, false);
  assert.equal(summary.approved, false);
  assert.equal(summary.approvedBy, null);
  assert.equal(summary.approvalEvidence, null);
  assert.equal(summary.reviewedSha, null);
  assert.equal(summary.contractDigest, ws3.contractDigest());
  assert.equal(ws3.CONTRACT_APPROVAL.contractDigest, ws3.contractDigest());
  assert.equal(ws3.DOMAIN_OAUTH_SIGNOFF.approved, false);
  assert.match(ws3.DOMAIN_OAUTH_SIGNOFF.signoffRequired,
    /PR landing page is not signoff evidence/);
  assert.deepEqual(ws3.validateReview().map(problem => problem.code),
    ['contract_signoff_pending']);
  assert.equal(summary.missingAreas.length, 0);
  assert.ok(summary.findingCount >= 20);
  assert.ok(summary.openFindings.length > 0);
  for (const area of ws3.REVIEW_AREAS) {
    assert.ok(ws3.findingsForArea(area).length > 0, area);
  }
  for (const finding of ws3.REVIEW_FINDINGS) {
    assert.ok(finding.summary.length >= 40, finding.id);
    assert.ok(finding.remediation.length >= 20, finding.id);
    assert.ok(finding.requiredBefore.length >= 5, finding.id);
  }
  assert.deepEqual(ws3.findingsForArea('not-an-area'), []);
  assert.ok(ws3.unresolvedFindings().every(item => item.status === 'open'));
});

test('an in-branch approval citing the PR landing page cannot make M0 ready', () => {
  const landingPage = 'https://github.com/mitchelldawkinsjr/launch-and-own/pull/262';
  // The shape the earlier fix shipped: an in-branch record that approved itself
  // and cited the PR landing page, which contains no approving review.
  const selfApproved = {
    ...ws3.CONTRACT_APPROVAL,
    approved: true,
    approvedBy: 'mitchelldawkinsjr',
    approvedAt: '2026-12-08',
    evidence: landingPage
  };
  assert.ok(ws3.validateReview(selfApproved)
    .some(problem => problem.code === 'approval_evidence_not_specific'));
  assert.equal(ws3.reviewSummary(selfApproved).status, 'signoff_pending');
  assert.equal(ws3.reviewSummary(selfApproved).readyForM0, false);

  // A specific comment still needs the exact artifact identity.
  const noArtifact = {
    ...ws3.CONTRACT_APPROVAL,
    approved: true,
    approvedBy: 'mitchelldawkinsjr',
    approvedAt: '2026-12-08',
    evidence: landingPage + '#issuecomment-2600000000',
    contractDigest: null
  };
  assert.ok(ws3.validateReview(noArtifact)
    .some(problem => problem.code === 'approval_artifact_unidentified'));
  assert.equal(ws3.reviewSummary(noArtifact).readyForM0, false);

  // A digest that does not match the current contract is refused.
  const stale = {
    ...ws3.CONTRACT_APPROVAL,
    approved: true,
    approvedBy: 'mitchelldawkinsjr',
    approvedAt: '2026-12-08',
    evidence: landingPage + '#issuecomment-2600000000',
    contractDigest: digestOf({ changed: true })
  };
  assert.ok(ws3.validateReview(stale)
    .some(problem => problem.code === 'approval_contract_changed'));
  assert.equal(ws3.reviewSummary(stale).readyForM0, false);

  // An invented or truncated SHA is not an artifact identity.
  const badSha = {
    ...ws3.CONTRACT_APPROVAL,
    approved: true,
    approvedBy: 'mitchelldawkinsjr',
    approvedAt: '2026-12-08',
    evidence: landingPage + '#issuecomment-2600000000',
    reviewedSha: 'not-a-sha'
  };
  assert.ok(ws3.validateReview(badSha)
    .some(problem => problem.code === 'approval_artifact_unidentified'));
});

test('an attributable owner signoff on a specific review or comment makes M0 ready', () => {
  const comment = 'https://github.com/mitchelldawkinsjr/launch-and-own/pull/262#issuecomment-2600000000';
  const review = 'https://github.com/mitchelldawkinsjr/launch-and-own/pull/262#pullrequestreview-2416900765';

  // The builder refuses every shortcut validateReview refuses.
  throwsCode(() => ws3.recordDomainOauthSignoff(), 'approver_missing');
  throwsCode(() => ws3.recordDomainOauthSignoff({
    approvedBy: 'mitchelldawkinsjr', approvedAt: '2026-12-09',
    evidence: 'https://github.com/mitchelldawkinsjr/launch-and-own/pull/262'
  }), 'approval_evidence_not_specific');
  throwsCode(() => ws3.recordDomainOauthSignoff({
    approvedBy: 'mitchelldawkinsjr', approvedAt: '2026-12-09',
    evidence: 'https://example.com/approval'
  }), 'approval_evidence_missing');
  throwsCode(() => ws3.recordDomainOauthSignoff({
    approvedBy: 'mitchelldawkinsjr', approvedAt: '9/9/2026', evidence: comment
  }), 'approval_date_missing');
  throwsCode(() => ws3.recordDomainOauthSignoff({
    approvedBy: 'mitchelldawkinsjr', approvedAt: '2026-12-09', evidence: comment,
    reviewedSha: 'short'
  }), 'approval_artifact_unidentified');

  const signoff = ws3.recordDomainOauthSignoff({
    approvedBy: 'mitchelldawkinsjr',
    approvedAt: '2026-12-09',
    evidence: comment,
    reviewedSha: 'ebb339caaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  });
  assert.equal(signoff.approved, true);
  assert.equal(signoff.contractDigest, ws3.contractDigest());
  assert.deepEqual(ws3.validateReview(signoff), []);
  const completed = ws3.reviewSummary(signoff);
  assert.equal(completed.status, 'approved');
  assert.equal(completed.approved, true);
  assert.equal(completed.signoffPending, false);
  assert.equal(completed.readyForM0, true);
  assert.equal(completed.readyForActivation, false);
  assert.equal(completed.approvalEvidence, comment);
  assert.equal(completed.reviewedSha, 'ebb339caaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');

  // A review anchor without a SHA still identifies the exact contract digest.
  const digestOnly = ws3.recordDomainOauthSignoff({
    approvedBy: 'mitchelldawkinsjr',
    approvedAt: '2026-12-09',
    evidence: review
  });
  assert.equal(digestOnly.reviewedSha, null);
  assert.deepEqual(ws3.validateReview(digestOnly), []);
  assert.equal(ws3.reviewSummary(digestOnly).readyForM0, true);

  // A test signoff is a value; the module record stays pending.
  assert.equal(ws3.reviewSummary().readyForM0, false);
  assert.equal(ws3.DOMAIN_OAUTH_SIGNOFF.approved, false);
});

test('the published contract names every reviewed boundary and the verification command', () => {
  assert.ok(existsSync(DOC), 'docs/contracts/WS3-SECURITY.md is missing');
  const doc = readFileSync(DOC, 'utf8');
  for (const topic of [
    'least-privilege', 'tenant fencing', 'short-lived', 'consent', 'plan limits',
    'retention', 'replay', 'revocation', 'no durable central customer credentials',
    'Domain/OAuth', '#83', '#165'
  ]) {
    assert.ok(doc.toLowerCase().includes(topic.toLowerCase()), 'contract omits ' + topic);
  }
  assert.ok(doc.includes('node --test tests/ws3-security-check.mjs'));
  assert.ok(doc.includes('WS2-PROVISIONING.md'));
});
