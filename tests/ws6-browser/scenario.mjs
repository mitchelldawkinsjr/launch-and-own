// Stable WS6 browser-shell scenarios used by the tests, the demo and the
// browser spec.
//
// Everything below the shell is the WS5 lifecycle manager over the WS4
// engine with the same truthful mock providers the WS4/WS5 suites use. What
// WS6 adds is the browser surface around them:
//
//   record          the existing signed-in worker session shape
//                   (`ownerPrincipalFromSession` reads exactly this)
//   sites()         the existing discovery result shape
//                   (`loadCurrentManagedSitesPage` produces this)
//   snapshot()      the fresh capability snapshot derived from the mock
//                   provider session, so a missing allow-click is real
//   grant()         the hosted allow-flow: adds the missing scopes to the
//                   mock provider session, exactly what the provider consent
//                   screen links to
//   harness.screens every rendered screen is captured, so the honesty audit
//                   can run over the whole journey
//
// The manager is wired exactly like createLifecycleHarness wires it, with
// one difference: the live evidence collector re-reads the session epoch and
// the store's verified-live services on every call, so a mid-flow re-key and
// a dependency fence are real, not scripted.
//
// No network, no credential, no secret material.

import {
  createMockAdapter,
  createMockEvidenceCollector,
  mockAttemptEvidence,
  mockRegistry,
  clock,
  formsConsentInputs
} from '../ws4-orchestration/scenario.mjs';
import {
  createMemoryJobStore,
  createProvisioningEngine
} from '../../onboarding/ws4-orchestration/index.mjs';
import { createLifecycleManager } from '../../onboarding/ws5-lifecycle/index.mjs';
import { defaultExportData } from '../ws5-lifecycle/scenario.mjs';
import { buildConsentRecords } from '../../onboarding/ws4-orchestration/review.mjs';
import {
  createActivationShell, fenceForSite, withVerifiedLaunchDependency
} from '../../onboarding/activation-shell/index.mjs';
import { assertScreenHonest } from '../../onboarding/activation-shell/audit.mjs';
import {
  createServiceManifest,
  deepFreeze,
  digestOf,
  getService,
  manualRequirements,
  siteNames
} from '../../src/ws2-provisioning/index.mjs';
import { NOW } from '../fixtures/ws2-provisioning/scenario.mjs';
import { AUTHORIZATION_EPOCH, SESSION_HASH } from '../fixtures/ws3-security/scenario.mjs';

export { clock, formsConsentInputs, NOW };

// The existing signed-in session record: the same fields the onboarding
// worker selects (github_user_id, github_login, cloudflare_account_id,
// authorization_epoch, hash) — `ownerPrincipalFromSession` derives the
// principal from exactly these.
export const BASE_SESSION = Object.freeze({
  github_user_id: 4242,
  github_login: 'willow-owner',
  cloudflare_account_id: 'a'.repeat(32),
  authorization_epoch: AUTHORIZATION_EPOCH,
  hash: SESSION_HASH,
  csrf: 'shell-csrf-token'
});

// The existing discovery result for one managed site: the shape
// `discoverOwnedManagedSites` returns and `loadCurrentManagedSitesPage`
// hands to the toolkit.
export const DISCOVERED_SITES = Object.freeze([
  Object.freeze({
    siteId: 'managed_4242_pages-proj-01',
    githubUserId: 4242,
    githubOwner: 'willow-owner',
    cloudflareAccountId: 'a'.repeat(32),
    repositoryId: 909090,
    repositoryName: 'esp-willow-studio',
    pagesProjectId: 'pages-proj-01',
    pagesProjectName: 'esp-willow-studio-site',
    branch: 'main',
    productionBranch: 'main',
    sourceKind: 'managed-existing'
  })
]);

const GITHUB_SCOPES = Object.freeze([
  'contents:write', 'repository_creation:write', 'administration:write'
]);
const CLOUDFLARE_SCOPES = Object.freeze([
  'account-settings.write', 'page.read', 'page.write', 'zone.read', 'dns.read',
  'email-routing-rule.write', 'email-routing-address.read', 'email-routing-rule.read',
  'd1.write', 'workers-scripts.admin', 'ai.write'
]);

// ------------------------------------------------------- reviewed site inputs

const file = (path, hash) => Object.freeze({ path, sha256: hash.padEnd(64, '1'), bytes: 512 });
const commit = (message, files) => Object.freeze({
  branch: 'main', expectedHeadOid: '0'.repeat(40), message, files: Object.freeze(files)
});
const ARTIFACT = Object.freeze({
  kind: 'zip', digest: 'c0ffee'.padEnd(64, '0'), bytes: 18432, fileCount: 4
});

// The per-service reviewed defaults the trusted server derives from the
// discovered site. Only owner-decided values (inputs.mjs) arrive from the
// browser; everything here is derived from the fence, so no Add form can
// re-ask for a known account or site fact.
export function serviceInputsFor(fence) {
  const names = siteNames(fence);
  return deepFreeze({
    zip_launch: () => ({
      resources: {
        repository: { private: true, description: 'Willow Studio customer site' },
        files: commit('Launch Willow Studio', [file('public/index.html', 'a')]),
        pages_project: {
          productionBranch: 'main', analytics: true, buildCommand: '',
          destinationDir: 'public', rootDir: '/'
        },
        analytics_site: { hostname: names.hostname }
      },
      artifact: ARTIFACT
    }),
    forms: () => ({
      resources: {
        turnstile_widget: { domains: [names.hostname], mode: 'managed' },
        database: {},
        schema: { databaseKey: 'database', schemaSha256: 'd'.repeat(64) },
        worker: {
          sourceSha256: 'e'.repeat(64), bindingsDigest: 'f'.repeat(64),
          compatibilityDate: '2026-01-01'
        },
        site_connection: commit('Connect the contact form', [file('public/index.html', 'c')])
      },
      artifact: ARTIFACT
    }),
    analytics: () => ({
      resources: { analytics_site: { hostname: names.hostname } },
      artifact: undefined
    }),
    redirects: () => ({
      resources: { redirects_file: commit('Add redirects', [file('public/_redirects', 'd')]) },
      artifact: ARTIFACT
    }),
    domain: () => ({ resources: { pages_domain: {} }, artifact: undefined }),
    email_routing: () => ({
      resources: { email_rule: { alias: 'contact' } },
      artifact: undefined
    }),
    previews: () => ({ resources: { preview_policy: {} }, artifact: undefined })
  });
}

// The fresh capability snapshot, derived from the mock provider session the
// grant flow mutates — a missing allow-click is a real missing scope.
export function snapshotFor(fence, providerSession) {
  return {
    v: 1,
    fence,
    observedAt: NOW,
    expiresAt: NOW + 600,
    providers: {
      github: {
        connected: providerSession.connected.github,
        plan: 'free',
        scopes: [...providerSession.scopes.github].sort(),
        features: {}
      },
      cloudflare: {
        connected: providerSession.connected.cloudflare,
        plan: 'free',
        scopes: [...providerSession.scopes.cloudflare].sort(),
        features: { web_analytics: true },
        accountId: fence.account.accountId
      }
    }
  };
}

export function defaultProviderSession() {
  return {
    connected: { github: true, cloudflare: true },
    scopes: { github: [...GITHUB_SCOPES], cloudflare: [...CLOUDFLARE_SCOPES] },
    authorizationEpoch: AUTHORIZATION_EPOCH,
    sessionHash: SESSION_HASH
  };
}

// A provider session missing exactly the forms permissions: the honest
// missing-provider-consent step of the normal flow.
export function formsConsentMissingSession() {
  const session = defaultProviderSession();
  session.scopes.cloudflare = session.scopes.cloudflare
    .filter(scope => scope !== 'd1.write' && scope !== 'workers-scripts.admin');
  return session;
}

/**
 * @param {object} [options]
 * @param {object} [options.github] a prepared mock adapter
 * @param {object} [options.cloudflare] a prepared mock adapter
 * @param {object} [options.providerSession] the signed-in provider session
 * @param {number} [options.startAt] clock start
 * @returns {object} the browser-shell harness
 */
export function createShellHarness({
  github, cloudflare,
  providerSession = defaultProviderSession(),
  startAt = NOW,
  sites = DISCOVERED_SITES,
  capabilities = null,
  launchEvidence = null,
  siteDomains = null
} = {}) {
  const gh = github ?? createMockAdapter('github');
  const cf = cloudflare ?? createMockAdapter('cloudflare');
  const baseClock = clock(startAt);
  let offset = 0;
  const now = () => baseClock() + offset;
  const store = createMemoryJobStore();

  // The evidence collector re-reads the live session epoch and the store's
  // verified-live services on every call: a mid-flow re-key refuses honestly
  // and a dependency fence tells the truth about what is actually live.
  const collectProviderEvidence = createMockEvidenceCollector({
    github: gh, cloudflare: cf,
    overrides: {
      get authorizationEpoch() { return providerSession.authorizationEpoch; },
      get sessionHash() { return providerSession.sessionHash; }
    }
  });
  const readLaunch = launchEvidence
    ? args => launchEvidence({ ...args, harness: api })
    : null;
  const collectEvidence = withVerifiedLaunchDependency({
    now,
    launchEvidence: readLaunch,
    findSite: ({ fence }) => sites.find(site => site.siteId === fence.site.id),
    collectEvidence: async request => {
      const live = await collectProviderEvidence(request);
      const fenceDigest = digestOf(request.manifest.fence);
      const jobs = store.snapshot().jobs.filter(job => job.fenceDigest === fenceDigest &&
        job.decision === 'provision' && job.phase === 'live');
      return { ...live, appliedServices: [...new Set(jobs.map(job => job.service))].sort() };
    }
  });
  const readAttemptEvidence = mockAttemptEvidence({ github: gh, cloudflare: cf });
  const registry = mockRegistry({ github: gh, cloudflare: cf });

  const engine = createProvisioningEngine({
    registry, store, now,
    collectConsentInputs: () => formsConsentInputs(),
    readAttemptEvidence, collectEvidence
  });
  const manager = createLifecycleManager({
    engine, store, registry, now,
    collectEvidence, readAttemptEvidence,
    collectConsentInputs: () => formsConsentInputs(),
    exportData: defaultExportData
  });

  // The existing signed-in session record; the provider session behind it is
  // what the hosted allow-flow re-consents.
  const record = { ...BASE_SESSION };
  const fenceFor = site => fenceForSite({
    githubUserId: record.github_user_id,
    githubLogin: record.github_login,
    cloudflareAccountId: record.cloudflare_account_id
  }, site);
  const fence = () => fenceFor(sites[0]);

  // Reviewed defaults are derived from the fence of the site being added, so
  // a second discovered site never reuses the first site's names.
  const serviceInputs = ({ serviceId, fence: runFence }) => {
    const builder = serviceInputsFor(runFence ?? fence())[serviceId];
    if (!builder) throw new Error('No reviewed defaults for ' + serviceId);
    return builder();
  };

  // Every rendered screen is captured so the honesty audit can cover the
  // whole journey, not just the screens a test remembers to check.
  const screens = [];
  const view = (title, body, status = 200, headers, opts = {}) => {
    void headers;
    screens.push({ title, body, status, opts });
    return { __screen: true, title, body, status };
  };
  const fail = (message, status = 400) => {
    const body = '<h2 class="was-head">Setup could not continue</h2>' +
      '<p role="alert">' + String(message) + '</p>' +
      '<p class="was-actions-line"><a class="btn btn-secondary" href="/services">' +
      'Back to your services</a></p>';
    screens.push({ title: 'Setup could not continue', body, status, failed: true });
    return { __screen: true, failed: true, message, status, body };
  };

  let counter = 0;
  const shell = createActivationShell({
    view, fail,
    manager, store, now,
    session: () => record,
    sites: () => ({ status: 'ok', page: 1, nextPage: null, sites }),
    snapshot: ({ fence: runFence, site } = {}) => {
      const value = snapshotFor(runFence ?? fence(), providerSession);
      return typeof capabilities === 'function'
        ? capabilities({ fence: runFence ?? fence(), site, snapshot: value, providerSession })
        : value;
    },
    serviceInputs,
    launchEvidence: readLaunch,
    siteDomains: siteDomains
      ? ({ fence: runFence, site }) => siteDomains({ fence: runFence, site, harness: api })
      : null,
    collectConsentInputs: () => formsConsentInputs(),
    csrfOf: () => record.csrf,
    ids: {
      job: () => 'was-job-' + String(++counter).padStart(4, '0'),
      click: () => 'click-' + String(++counter).padStart(6, '0'),
      approval: () => (++counter).toString(16).padStart(32, '0')
    }
  });

  const form = (fields = {}) => new URLSearchParams({
    csrf: record.csrf,
    ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value)]))
  });

  const grant = (provider, scopes) => {
    providerSession.scopes[provider] =
      [...new Set([...providerSession.scopes[provider], ...scopes])].sort();
    providerSession.connected[provider] = true;
  };

  // The account re-keys exactly like the real world: the provider session
  // epoch the fence reads moves, and the shell's session record follows it.
  const rekeySession = () => {
    providerSession.authorizationEpoch += 1;
    record.authorization_epoch = providerSession.authorizationEpoch;
  };

  // Move the harness clock without touching the job store, so a later render
  // cannot be mistaken for the moment a provider verification happened.
  const advance = seconds => {
    if (!Number.isSafeInteger(seconds) || seconds < 0) throw new Error('advance needs whole seconds');
    offset += seconds;
  };

  // The approval form names the exact review it was rendered from; tests read
  // it from the server-side context instead of inventing it.
  const reviewId = jobId => shell.jobContext.read(jobId)?.approvalRequest?.approvalId ?? null;

  const api = {
    shell, manager, store, now,
    github: gh, cloudflare: cf,
    sessionRecord: () => ({ ...record }),
    providerSessionView: () => ({
      connected: { ...providerSession.connected },
      scopes: {
        github: [...providerSession.scopes.github],
        cloudflare: [...providerSession.scopes.cloudflare]
      },
      authorizationEpoch: providerSession.authorizationEpoch,
      sessionHash: providerSession.sessionHash
    }),
    fence,
    form, grant, rekeySession, advance, reviewId,
    screen: () => screens.at(-1),
    screenAt: index => screens[index] ?? null,
    allScreens: () => [...screens],
    // The job id the last rendered screen's forms carry — the browser never
    // guesses it, and neither do the tests.
    jobIdOf: (screen = screens.at(-1)) => {
      const match = /name="job" value="([^"]+)"/.exec(screen?.body ?? '');
      return match ? match[1] : null;
    },
    auditJourney: () => {
      for (const screen of screens) assertScreenHonest(screen.body, screen.title);
      return screens.length;
    }
  };

  return deepFreeze(api);
}

function consentRecordsFor(harness, manifest) {
  const inputs = getService(manifest.service).factPolicy.costReview.includes('reviewed')
    ? formsConsentInputs() : {};
  return buildConsentRecords({
    manifest,
    now: harness.now(),
    planEvidence: inputs.planEvidence,
    usage: inputs.usage,
    costAcknowledgement: true,
    privacyAcknowledgement: true
  });
}

export function consentFor(harness, manifest) {
  return consentRecordsFor(harness, manifest);
}

// Seed the site's verified foundation the way the launch flow records it:
// one zip_launch run through the SAME shared engine — reviewed, authorized,
// applied and verified. The activation shell then reuses the live record
// instead of creating a second publishing path.
export async function seedLiveFoundation(harness, { jobId = 'was-seed-zip' } = {}) {
  const fence = harness.fence();
  const derived = serviceInputsFor(fence).zip_launch();
  const manifest = createServiceManifest({
    service: 'zip_launch',
    fence,
    resources: derived.resources,
    artifact: derived.artifact,
    facts: { providerPlan: 'free', retentionDays: 0 }
  });
  const expected = () => ({
    authorizationEpoch: harness.providerSessionView().authorizationEpoch,
    sessionHash: harness.providerSessionView().sessionHash
  });
  const begin = await harness.manager.beginActivation({
    jobId, manifest, snapshot: snapshotFor(fence, harness.providerSessionView()),
    clickKey: 'seed-click-0001'
  });
  const consent = consentRecordsFor(harness, manifest);
  const review = await harness.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId: 'ab'.repeat(16), consent
  });
  const authorized = await harness.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: expected()
  });
  await harness.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: expected()
  });
  const verified = await harness.manager.verifyJob({
    jobId, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  if (verified.result.verified !== true) {
    throw new Error('the seeded foundation did not verify live');
  }
  return manifest;
}

// Seed any other service live through the same engine. Used to put `domain`
// live so email forwarding is genuinely available before the test looks at it.
export async function seedLiveService(harness, serviceId, { jobId, params = {} } = {}) {
  const id = jobId ?? 'was-seed-' + serviceId;
  const fence = harness.fence();
  const derived = serviceInputsFor(fence)[serviceId]();
  const resources = {};
  for (const [key, value] of Object.entries(derived.resources ?? {})) {
    resources[key] = { ...value, ...(params[key] ?? {}) };
  }
  const manifest = createServiceManifest({
    service: serviceId,
    fence,
    resources,
    artifact: derived.artifact,
    facts: {
      providerPlan: 'free',
      retentionDays: 0,
      manualStepsAcknowledged: manualRequirements(serviceId).map(step => step.id)
    }
  });
  const expected = () => ({
    authorizationEpoch: harness.providerSessionView().authorizationEpoch,
    sessionHash: harness.providerSessionView().sessionHash
  });
  const begin = await harness.manager.beginActivation({
    jobId: id, manifest, snapshot: snapshotFor(fence, harness.providerSessionView()),
    clickKey: 'seed-' + serviceId + '-click'
  });
  const consent = consentRecordsFor(harness, manifest);
  const review = await harness.manager.reviewJob({
    jobId: id, manifest, preflight: begin.report, approvalId: 'cd'.repeat(16), consent
  });
  const authorized = await harness.manager.authorizeJob({
    jobId: id, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: expected()
  });
  await harness.manager.runJob({
    jobId: id, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: expected()
  });
  const verified = await harness.manager.verifyJob({
    jobId: id, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  if (verified.result.verified !== true) {
    throw new Error('the seeded ' + serviceId + ' did not verify live');
  }
  return manifest;
}
