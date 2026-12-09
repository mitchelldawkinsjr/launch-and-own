// The WS11 adapter: one reviewed descriptor and one manifest builder over the
// shared WS4/WS5 lifecycle. It is a binding, not a pipeline.
//
// - It owns no route, no provider client, no credential and no approval.
// - It refuses until the reviewed catalogue revision is installed (WS10 rule:
//   a new service is a WS2 catalogue revision first, then a descriptor).
// - It refuses without an owner scope decision, and it refuses a scope the
//   decision did not select.
// - It builds the manifest from the trusted site + fence + build pin, never
//   from caller-supplied resources.
// - Every phase is delegated to the injected WS5 lifecycle manager through the
//   WS10 SDK, which stops at review and needs a separately recorded decision.

import { createServiceManifest } from '../../src/ws2-provisioning/index.mjs';
import {
  createExtensionAdapter,
  createServiceRegistry,
  defineExtension
} from '../../onboarding/ws10-catalog/index.mjs';
import { chatbotBindingsDigest, chatbotBuildPin, chatbotSchemaSha256, chatbotSourceSha256 } from './build.mjs';
import {
  CHATBOT_MANUAL_STEPS,
  CHATBOT_RESOURCE_KEYS,
  CHATBOT_SERVICE_ID,
  assertInstalled,
  installationStatus
} from './catalogue-revision.mjs';
import { assertChatbotRuntimeIsolation } from './isolation.mjs';
import { assertOwnerScopeDecision, estimateMonthlyCost, getScopeOption } from './scope.mjs';

export const CHATBOT_EXTENSION_ID = 'extension.customer-chatbot';
export const DEFAULT_COMPATIBILITY_DATE = '2026-12-09';

function fail(code, message, details = null) {
  const error = new Error(message);
  error.code = code;
  if (details !== null) error.details = details;
  throw error;
}

export const CHATBOT_EXTENSION_INPUT = Object.freeze({
  kind: 'launch-and-own-service-extension',
  id: CHATBOT_EXTENSION_ID,
  service: CHATBOT_SERVICE_ID,
  resourceKeys: CHATBOT_RESOURCE_KEYS,
  label: 'Customer AI chatbot',
  summary: 'Public grounded website chatbot over AI Search with an optional customer Worker, database and Turnstile.',
  availability: 'planned',
  notes: Object.freeze([
    'Separate from the private owner assistant: no Access, no GitHub App, no editor and no publish route.',
    'The model gets no tools and can only answer from indexed public pages.',
    'Visitor transcripts stay in the customer D1 for the reviewed retention window.',
    'It writes no site file; the owner adds the reviewed embed snippet.'
  ]),
  ownerActions: CHATBOT_MANUAL_STEPS.map(step => step.id)
});

export function chatbotDescriptor() {
  assertInstalled();
  return defineExtension({ ...CHATBOT_EXTENSION_INPUT, ownerActions: [...CHATBOT_EXTENSION_INPUT.ownerActions] });
}

function factsFor(option, providerPlan) {
  if (option.generates) {
    return {
      providerPlan,
      dataClassification: 'personal',
      retentionDays: option.limits.transcriptRetentionDays,
      deletionPlan: 'time-bound',
      costReview: 'reviewed',
      privacyReviewed: true,
      durableCentralCredentials: false
    };
  }
  return {
    providerPlan,
    dataClassification: 'none',
    retentionDays: 0,
    deletionPlan: 'none',
    costReview: 'reviewed',
    privacyReviewed: false,
    durableCentralCredentials: false
  };
}

function resourcesFor(option, { hostname, sourceSha256, schemaSha256, bindingsDigest, compatibilityDate }) {
  const resources = {
    index: { sourceHostname: hostname, maxPages: 300, crawl: 'sitemap' }
  };
  if (option.resources.includes('database')) resources.database = {};
  if (option.resources.includes('schema')) resources.schema = { databaseKey: 'database', schemaSha256 };
  if (option.resources.includes('worker')) {
    resources.worker = { sourceSha256, bindingsDigest, compatibilityDate };
  }
  if (option.resources.includes('widget')) resources.widget = { domains: [hostname], mode: 'managed' };
  return resources;
}

/**
 * The reviewed manifest *input* for one site and option. Pure: it needs no
 * catalogue, so it can be checked before the shared revision is installed.
 * `chatbotManifestFor` is the only caller that turns it into a WS2 manifest.
 */
export function chatbotManifestInput({
  site,
  option: optionId,
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  sourceSha256 = chatbotSourceSha256(),
  schemaSha256 = chatbotSchemaSha256(),
  bindingsDigest = chatbotBindingsDigest()
} = {}) {
  const option = optionId === undefined ? null : getScopeOption(optionId);
  if (!option) fail('scope_decision_required', 'A chatbot manifest needs the owner-selected scope option');
  const hostname = site?.hostnames?.length === 1 ? site.hostnames[0] : null;
  if (typeof hostname !== 'string' || !/^[a-z0-9.-]{3,253}$/i.test(hostname)) {
    fail('site_hostname_required', 'The chatbot needs exactly one verified site hostname; it never guesses one');
  }
  if (!/^[a-f0-9]{64}$/.test(sourceSha256) || !/^[a-f0-9]{64}$/.test(schemaSha256) ||
      !/^[a-f0-9]{64}$/.test(bindingsDigest)) {
    fail('chatbot_build_pin_invalid', 'The chatbot build pin must be three sha256 digests');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(compatibilityDate)) {
    fail('chatbot_compatibility_date_invalid', 'compatibilityDate must be YYYY-MM-DD');
  }
  const resources = resourcesFor(option, { hostname, sourceSha256, schemaSha256, bindingsDigest, compatibilityDate });
  const unexpected = Object.keys(resources).filter(key => !option.resources.includes(key));
  if (unexpected.length > 0) {
    fail('chatbot_resource_scope_violation',
      'Scope ' + option.id + ' must not create ' + unexpected.join(', '), { option: option.id, unexpected });
  }
  return Object.freeze({
    service: CHATBOT_SERVICE_ID,
    option: option.id,
    hostname,
    resources: Object.freeze(resources),
    facts: Object.freeze(factsFor(option, providerPlan))
  });
}

/**
 * The only way a chatbot manifest is built. Every value comes from the trusted
 * site profile, the server-held fence, the build pin and the owner decision.
 */
export function chatbotManifestFor({
  site,
  fence,
  option: optionId,
  kind = 'provision',
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  sourceSha256 = chatbotSourceSha256(),
  schemaSha256 = chatbotSchemaSha256(),
  bindingsDigest = chatbotBindingsDigest()
} = {}) {
  assertInstalled();
  if (kind !== 'provision') fail('chatbot_manifest_kind', 'This builder only builds provision manifests');
  const option = getScopeOption(optionId);
  const input = chatbotManifestInput({
    site, option: optionId, providerPlan, compatibilityDate, sourceSha256, schemaSha256, bindingsDigest
  });
  const manifest = createServiceManifest({
    service: CHATBOT_SERVICE_ID,
    kind,
    fence,
    resources: input.resources,
    facts: input.facts
  });
  const unexpected = manifest.resources
    .map(entry => entry.key)
    .filter(key => !option.resources.includes(key));
  if (unexpected.length > 0) {
    fail('chatbot_resource_scope_violation',
      'Scope ' + option.id + ' must not create ' + unexpected.join(', '), { option: option.id, unexpected });
  }
  return manifest;
}

/**
 * Build the adapter over the shared WS5 lifecycle manager.
 *
 * @param {object} options
 * @param {object} options.manager          the WS5 lifecycle manager
 * @param {(input: {manifest: object, site: object}) => Promise<object>} options.consentFor
 * @param {(siteId: string) => Promise<object>|object} options.readSite
 * @param {(context: any) => object} options.authenticateOwner
 * @param {object} options.scopeDecision    the owner's recorded scope selection
 * @param {object} options.fence            server-held WS2 tenant fence
 */
export function createChatbotAdapter({
  manager,
  consentFor,
  readSite,
  authenticateOwner,
  scopeDecision,
  fence,
  now,
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  build = chatbotBuildPin(),
  ownerDecisions
} = {}) {
  assertInstalled();
  assertChatbotRuntimeIsolation();
  const decision = assertOwnerScopeDecision(scopeDecision);
  const option = getScopeOption(decision.option);
  if (fence === undefined) fail('fence_required', 'The adapter needs the server-held tenant fence');
  const descriptor = chatbotDescriptor();
  const registry = createServiceRegistry({ extensions: [descriptor] });
  const entry = registry.get(CHATBOT_EXTENSION_ID);

  const adapter = createExtensionAdapter({
    registry,
    entry,
    manager,
    consentFor,
    readSite,
    authenticateOwner,
    manifestFor: ({ site }) => chatbotManifestFor({
      site,
      fence,
      option: option.id,
      providerPlan,
      compatibilityDate,
      sourceSha256: build.sourceSha256,
      schemaSha256: build.schemaSha256,
      bindingsDigest: build.bindingsDigest
    }),
    ...(now === undefined ? {} : { now }),
    ...(ownerDecisions === undefined ? {} : { ownerDecisions })
  });

  return Object.freeze({
    v: 1,
    id: CHATBOT_EXTENSION_ID,
    service: CHATBOT_SERVICE_ID,
    option,
    decision,
    descriptor,
    entry,
    registry,
    build,
    phases: adapter.phases,
    availability: adapter.availability,
    adapter
  });
}

/** The owner-facing plan card: scope, resources, scopes, manual steps and cost. */
export function describeChatbotPlan({
  option: optionId, questionsPerMonth = 1000, model = null, providerPlan = 'free'
} = {}) {
  const option = getScopeOption(optionId);
  const estimate = estimateMonthlyCost({ option: option.id, questionsPerMonth, model });
  return Object.freeze({
    option: option.id,
    label: option.label,
    recommended: option.recommended,
    summary: option.summary,
    providerProducts: option.providerProducts,
    resources: option.resources,
    providerScopes: option.providerScopes,
    manualSteps: option.manualSteps,
    embed: option.embed,
    limits: option.limits,
    providerPlan,
    estimate,
    acknowledgements: option.acknowledgements,
    notClaimed: option.notClaimed,
    availability: 'not_available',
    catalogue: installationStatus().installed ? 'installed' : 'proposed'
  });
}
