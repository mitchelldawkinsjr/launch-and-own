// The WS11 adapter: one reviewed descriptor and one manifest builder over the
// shared WS4/WS5 lifecycle. It is a binding, not a pipeline.
//
// - It owns no route, no provider client, no credential and no approval.
// - It refuses until the reviewed catalogue revision is installed (WS10 rule:
//   a new service is a WS2 catalogue revision first, then a descriptor).
// - It refuses a stale provider record or a stale owner decision, and it
//   applies the owner's recorded monthly cost ceiling before anything runs.
// - It builds the canonical plan (scope + effective settings + operations) and
//   the WS2 manifest from that same plan, never from caller-supplied resources.
// - Every phase is delegated to the injected WS5 lifecycle manager through the
//   WS10 SDK, which stops at review and needs a separately recorded decision.

import { createServiceManifest } from '../../src/ws2-provisioning/index.mjs';
import {
  createExtensionAdapter,
  createServiceRegistry,
  defineExtension
} from '../../onboarding/ws10-catalog/index.mjs';
import { chatbotBuildPin, chatbotBindingsDigest, chatbotSchemaSha256, chatbotSourceSha256 } from './build.mjs';
import {
  CHATBOT_MANUAL_STEPS,
  CHATBOT_RESOURCE_KEYS,
  CHATBOT_SERVICE_ID,
  assertInstalled,
  installationStatus
} from './catalogue-revision.mjs';
import { assertChatbotRuntimeIsolation } from './isolation.mjs';
import {
  DEFAULT_COMPATIBILITY_DATE,
  assertChatbotPlanReady,
  chatbotFacts,
  chatbotPlan,
  chatbotSettings,
  expectedProvenance,
  resourcesForPlan,
  todayIso
} from './plan.mjs';
import {
  assertOwnerScopeDecision,
  assertWithinOwnerCeiling,
  estimateMonthlyCost,
  getScopeOption
} from './scope.mjs';
import { assertProviderEvidence } from './provider-evidence.mjs';

export { DEFAULT_COMPATIBILITY_DATE, expectedProvenance };
export const CHATBOT_EXTENSION_ID = 'extension.customer-chatbot';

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
    'The model gets no tools and can only answer from indexed public pages on the approved hostname.',
    'Visitor transcripts stay in the customer D1 for the reviewed retention window and are deleted on a schedule.',
    'It writes no site file; the owner adds the reviewed embed snippet.'
  ]),
  ownerActions: CHATBOT_MANUAL_STEPS.map(step => step.id)
});

export function chatbotDescriptor() {
  assertInstalled();
  return defineExtension({ ...CHATBOT_EXTENSION_INPUT, ownerActions: [...CHATBOT_EXTENSION_INPUT.ownerActions] });
}

/**
 * The reviewed manifest *input* for one site and decision. Pure: it needs no
 * catalogue, so it can be checked before the shared revision is installed.
 * `chatbotManifestFor` is the only caller that turns it into a WS2 manifest.
 */
export function chatbotManifestInput({
  site,
  decision,
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  model = null,
  limits = {},
  sourceSha256 = chatbotSourceSha256(),
  schemaSha256 = chatbotSchemaSha256()
} = {}) {
  if (!decision) fail('scope_decision_required', 'A chatbot manifest needs the owner-selected scope decision');
  const option = getScopeOption(decision.option);
  const hostname = site?.hostnames?.length === 1 ? site.hostnames[0] : null;
  if (typeof hostname !== 'string' || !/^[a-z0-9.-]{3,253}$/i.test(hostname)) {
    fail('site_hostname_required', 'The chatbot needs exactly one verified site hostname; it never guesses one');
  }
  if (!/^[a-f0-9]{64}$/.test(sourceSha256) || !/^[a-f0-9]{64}$/.test(schemaSha256)) {
    fail('chatbot_build_pin_invalid', 'The chatbot build pin must be two sha256 digests');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(compatibilityDate)) {
    fail('chatbot_compatibility_date_invalid', 'compatibilityDate must be YYYY-MM-DD');
  }
  const settings = chatbotSettings({
    option: option.id,
    monthlyQuestions: decision.monthlyQuestions,
    limits: { ...limits, model: model ?? limits.model }
  });
  const resources = resourcesForPlan(option, settings, { hostname, sourceSha256, schemaSha256, compatibilityDate });
  const allowed = new Set([...option.resources, 'settings']);
  const unexpected = Object.keys(resources).filter(key => !allowed.has(key));
  if (unexpected.length > 0) {
    fail('chatbot_resource_scope_violation',
      'Scope ' + option.id + ' must not create ' + unexpected.join(', '), { option: option.id, unexpected });
  }
  return Object.freeze({
    service: CHATBOT_SERVICE_ID,
    option: option.id,
    hostname,
    settings,
    resources: Object.freeze(resources),
    facts: chatbotFacts(option.id, providerPlan)
  });
}

/** The canonical plan for one site; it carries the settings and the operations. */
export function chatbotPlanFor({
  site,
  fence,
  decision,
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  today = todayIso(),
  model = null,
  limits = {},
  sourceSha256 = chatbotSourceSha256(),
  schemaSha256 = chatbotSchemaSha256()
} = {}) {
  return chatbotPlan({
    site,
    fence,
    decision,
    providerPlan,
    compatibilityDate,
    today,
    model,
    limits,
    sourceSha256,
    schemaSha256
  });
}

/**
 * The only way a chatbot manifest is built. Every value comes from the trusted
 * site profile, the server-held fence, the build pin and the owner decision.
 */
export function chatbotManifestFor(options = {}) {
  return chatbotPlanAndManifestFor(options).manifest;
}

export function chatbotPlanAndManifestFor({
  site,
  fence,
  decision,
  kind = 'provision',
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  today = todayIso(),
  model = null,
  limits = {},
  sourceSha256 = chatbotSourceSha256(),
  schemaSha256 = chatbotSchemaSha256()
} = {}) {
  assertInstalled();
  if (kind !== 'provision') fail('chatbot_manifest_kind', 'This builder only builds provision manifests');
  const plan = chatbotPlanFor({
    site, fence, decision, providerPlan, compatibilityDate, today, model, limits, sourceSha256, schemaSha256
  });
  assertChatbotPlanReady(plan, { today, fence });
  const manifest = createServiceManifest({
    service: CHATBOT_SERVICE_ID,
    kind,
    fence,
    resources: plan.resources,
    facts: plan.facts
  });
  const option = getScopeOption(plan.option);
  const unexpected = manifest.resources
    .map(entry => entry.key)
    .filter(key => !option.resources.includes(key) && key !== 'settings');
  if (unexpected.length > 0) {
    fail('chatbot_resource_scope_violation',
      'Scope ' + option.id + ' must not create ' + unexpected.join(', '), { option: option.id, unexpected });
  }
  return { plan, manifest };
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
  now = () => Math.floor(Date.now() / 1000),
  today = null,
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  model = null,
  limits = {},
  build = null,
  ownerDecisions
} = {}) {
  assertInstalled();
  assertChatbotRuntimeIsolation();
  if (typeof now !== 'function') fail('invalid_adapter_clock', 'The clock must be a function');
  const evaluatedAt = today ?? todayIso(now() * 1000);
  const decision = assertOwnerScopeDecision(scopeDecision, { today: evaluatedAt });
  const option = getScopeOption(decision.option);
  if (fence === undefined) fail('fence_required', 'The adapter needs the server-held tenant fence');
  // Fresh provider evidence and the owner's recorded ceiling are checked before
  // a descriptor, a plan or a job exists.
  assertProviderEvidence({ today: evaluatedAt });
  const pin = build ?? chatbotBuildPin({ settings: chatbotSettings({
    option: option.id,
    monthlyQuestions: decision.monthlyQuestions,
    limits: { ...limits, model: model ?? limits.model }
  }) });
  assertWithinOwnerCeiling(estimateMonthlyCost({
    option: option.id,
    questionsPerMonth: decision.monthlyQuestions,
    model: option.generates ? (model ?? option.models[0]) : null
  }), decision);
  const descriptor = chatbotDescriptor();
  const registry = createServiceRegistry({ extensions: [descriptor] });
  const entry = registry.get(CHATBOT_EXTENSION_ID);
  const plans = new Map();

  const adapter = createExtensionAdapter({
    registry,
    entry,
    manager,
    consentFor,
    readSite,
    authenticateOwner,
    manifestFor: ({ site }) => {
      const { plan, manifest } = chatbotPlanAndManifestFor({
        site,
        fence,
        decision,
        providerPlan,
        compatibilityDate,
        today: evaluatedAt,
        model,
        limits,
        sourceSha256: pin.sourceSha256,
        schemaSha256: pin.schemaSha256
      });
      plans.set(plan.planDigest, plan);
      return manifest;
    },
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
    build: pin,
    today: evaluatedAt,
    phases: adapter.phases,
    availability: adapter.availability,
    /** The exact plan a site produces; used by verification and the shell. */
    planFor(site) {
      return chatbotPlanFor({
        site,
        fence,
        decision,
        providerPlan,
        compatibilityDate,
        today: evaluatedAt,
        model,
        limits,
        sourceSha256: pin.sourceSha256,
        schemaSha256: pin.schemaSha256
      });
    },
    plans,
    adapter
  });
}

/** The owner-facing plan card: scope, settings, resources, scopes, steps and cost. */
export function describeChatbotPlan({
  option: optionId, monthlyQuestions = null, model = null, providerPlan = 'free'
} = {}) {
  const option = getScopeOption(optionId);
  const questions = monthlyQuestions ?? option.limits.maxQuestionsPerMonth;
  const settings = chatbotSettings({ option: option.id, monthlyQuestions: questions, limits: { model } });
  const estimate = estimateMonthlyCost({ option: option.id, questionsPerMonth: questions, model });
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
    settings,
    estimate,
    acknowledgements: option.acknowledgements,
    notClaimed: option.notClaimed,
    availability: 'not_available',
    catalogue: installationStatus().installed ? 'installed' : 'proposed'
  });
}

export { chatbotBindingsDigest };
