// The canonical WS11 chatbot plan.
//
// One object carries everything the owner actually approves: the selected
// scope, the exact effective settings (model, public endpoint state, routes,
// retention, every runtime cap), the reviewed provider operations with their
// typed parameters and deterministic resource names, the manual owner steps,
// the cost estimate under the recorded ceiling, and the provider-evidence date
// the decision was made against.
//
// The adapter builds the WS2 manifest *from* this plan, so the reviewed plan and
// the approved mutation plan cannot describe different settings. When the shared
// catalogue registrations are installed, `verifyChatbotPlan()` re-checks every
// operation against the real WS2 registry; until then it reports exactly what is
// still proposed instead of pretending the manifest is dispatchable.
//
// Node-only: it reads provider evidence and digests, and the deployed Worker
// never imports it.

import {
  assertOperationParams,
  getService,
  resourceIdentity,
  siteNames
} from '../../src/ws2-provisioning/index.mjs';
import { chatbotBindingsDigest, chatbotSchemaSha256, chatbotSourceSha256 } from './build.mjs';
import {
  CHATBOT_MANUAL_STEPS,
  CHATBOT_NAME_TEMPLATES,
  CHATBOT_RESOURCE_KEYS,
  CHATBOT_SERVICE_ID,
  installationStatus
} from './catalogue-revision.mjs';
import { stableDigest } from './digest.mjs';
import { CHATBOT_BINDINGS, CHATBOT_ROUTES, DEFAULT_CHATBOT_LIMITS, MAX_BODY_BYTES } from './limits.mjs';
import { EVIDENCE_MAX_AGE_DAYS, PROVIDER_EVIDENCE, evidenceDigest, verifyProviderEvidence } from './provider-evidence.mjs';
import {
  assertOwnerScopeDecision,
  assertWithinOwnerCeiling,
  estimateMonthlyCost,
  getScopeOption
} from './scope.mjs';

export const CHATBOT_PLAN_VERSION = 1;
export const CHATBOT_PLAN_KIND = 'launch-and-own-chatbot-plan';
export const DEFAULT_COMPATIBILITY_DATE = '2026-12-09';
export const SETTINGS_OPERATION_ID = 'cloudflare.chatbot.settings.create';
export const INDEX_MAX_PAGES = 300;
export const SETTINGS_MAX_RESULTS = 4;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function fail(code, message, details = null) {
  const error = new Error(message);
  error.code = code;
  if (details !== null) error.details = details;
  throw error;
}

export function todayIso(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

/** The enum values a manifest may carry for the public AI Search endpoints. */
export function publicEndpointModes(option) {
  return (option.embed.publicAiSearchEndpoints ?? []).map(path => {
    if (path === '/search') return 'search';
    if (path === '/chat/completions') return 'chat';
    fail('chatbot_endpoint_unknown', 'Unknown public AI Search endpoint ' + String(path));
  });
}

/**
 * The effective, reviewed settings for one option. These are the values the
 * owner sees, the manifest carries and the Worker is deployed with; none of
 * them is a secret.
 */
export function chatbotSettings({ option: optionId, monthlyQuestions, limits = {} } = {}) {
  const option = getScopeOption(optionId);
  if (!Number.isSafeInteger(monthlyQuestions) || monthlyQuestions < 1 ||
      monthlyQuestions > option.limits.maxQuestionsPerMonth) {
    fail('scope_decision_monthly_questions_invalid',
      'monthlyQuestions must be an integer from 1 to ' + option.limits.maxQuestionsPerMonth,
      { option: option.id, cap: option.limits.maxQuestionsPerMonth, monthlyQuestions });
  }
  const model = limits.model ?? option.models[0];
  if (!option.models.includes(model)) {
    fail('cost_model_not_in_scope', 'Scope ' + option.id + ' does not offer model ' + model,
      { option: option.id, model });
  }
  const worker = option.resources.includes('worker');
  return Object.freeze({
    v: CHATBOT_PLAN_VERSION,
    option: option.id,
    scope: option.id,
    generates: option.generates,
    model,
    retrieval: option.retrieval,
    maxResults: SETTINGS_MAX_RESULTS,
    publicEndpoints: Object.freeze(publicEndpointModes(option)),
    routes: Object.freeze(worker ? [...CHATBOT_ROUTES] : []),
    turnstile: option.embed.turnstile === true,
    bindings: Object.freeze(worker ? { ...CHATBOT_BINDINGS } : { AI_SEARCH: CHATBOT_BINDINGS.AI_SEARCH }),
    retentionDays: option.limits.transcriptRetentionDays,
    limits: Object.freeze({
      dailyQuestions: limits.dailyQuestions ?? DEFAULT_CHATBOT_LIMITS.dailyQuestions,
      monthlyQuestions,
      perMinute: limits.perMinute ?? DEFAULT_CHATBOT_LIMITS.perMinute,
      dailyNeurons: limits.dailyNeurons ?? DEFAULT_CHATBOT_LIMITS.dailyNeurons,
      bodyBytes: MAX_BODY_BYTES,
      maxAnswerChars: option.limits.maxAnswerChars
    })
  });
}

/**
 * Per-option data handling. The facts must match what the option actually
 * stores: only the customer Worker option keeps visitor text, and only it can
 * honestly claim a time-bound deletion plan. A zero-day option stores nothing.
 */
export function chatbotFacts(optionId, providerPlan = 'free') {
  const option = getScopeOption(optionId);
  const stores = option.resources.includes('database') && option.limits.transcriptRetentionDays > 0;
  if (stores) {
    return Object.freeze({
      providerPlan,
      dataClassification: 'personal',
      retentionDays: option.limits.transcriptRetentionDays,
      deletionPlan: 'time-bound',
      costReview: 'reviewed',
      privacyReviewed: true,
      durableCentralCredentials: false
    });
  }
  return Object.freeze({
    providerPlan,
    dataClassification: 'none',
    retentionDays: 0,
    deletionPlan: 'none',
    costReview: 'reviewed',
    privacyReviewed: false,
    durableCentralCredentials: false
  });
}

export function resourcesForPlan(option, settings, {
  hostname, sourceSha256, schemaSha256, compatibilityDate = DEFAULT_COMPATIBILITY_DATE
}) {
  const resources = {
    index: { sourceHostname: hostname, maxPages: INDEX_MAX_PAGES, crawl: 'sitemap' },
    settings: {
      scope: settings.scope,
      model: settings.model,
      routes: [...settings.routes],
      publicEndpoints: [...settings.publicEndpoints],
      retrieval: settings.retrieval,
      maxResults: settings.maxResults,
      turnstile: settings.turnstile,
      retentionDays: settings.retentionDays,
      dailyQuestions: settings.limits.dailyQuestions,
      monthlyQuestions: settings.limits.monthlyQuestions,
      perMinute: settings.limits.perMinute,
      dailyNeurons: settings.limits.dailyNeurons
    }
  };
  if (option.resources.includes('database')) resources.database = {};
  if (option.resources.includes('schema')) resources.schema = { databaseKey: 'database', schemaSha256 };
  if (option.resources.includes('worker')) {
    resources.worker = {
      sourceSha256,
      bindingsDigest: chatbotBindingsDigest(settings),
      compatibilityDate
    };
  }
  if (option.resources.includes('widget')) resources.widget = { domains: [hostname], mode: 'managed' };
  return resources;
}

function singleHostname(site) {
  const hostname = site?.hostnames?.length === 1 ? site.hostnames[0] : null;
  if (typeof hostname !== 'string' || !/^[a-z0-9.-]{3,253}$/i.test(hostname)) {
    fail('site_hostname_required', 'The chatbot needs exactly one verified site hostname; it never guesses one');
  }
  return hostname;
}

function reviewOperations({ fence, option, resources, settings }) {
  const service = getServiceIfInstalled();
  const descriptors = service
    ? service.resources.filter(resource => option.resources.includes(resource.key) ||
      (resource.key === 'settings' && resources.settings !== undefined))
    : null;
  return Object.freeze(CHATBOT_RESOURCE_KEYS
    .filter(key => resources[key] !== undefined)
    .map(key => {
      const params = resources[key];
      if (!descriptors) {
        return Object.freeze({ resourceKey: key, operationId: null, params: Object.freeze({ ...params }), providerName: null });
      }
      const descriptor = descriptors.find(candidate => candidate.key === key);
      const identity = resourceIdentity({
        fence,
        serviceId: CHATBOT_SERVICE_ID,
        descriptor,
        params
      });
      return Object.freeze({
        resourceKey: key,
        operationId: descriptor.operations.apply,
        providerName: identity.providerName,
        identityDigest: identity.identityDigest,
        params: Object.freeze({ ...params })
      });
    }));
}

function getServiceIfInstalled() {
  try {
    return getService(CHATBOT_SERVICE_ID);
  } catch {
    return null;
  }
}

/** The deterministic AI Search instance name from the reviewed name template. */
function instanceNameFor(fence) {
  const template = CHATBOT_NAME_TEMPLATES['chatbot-instance'];
  const name = template.build(siteNames(fence));
  if (typeof name !== 'string' || name.length > template.max || !template.pattern.test(name)) {
    fail('chatbot_instance_name_invalid', 'The AI Search instance name is not valid', { name });
  }
  return name;
}

function workerVarsFor(settings, { hostname, planDigest, compatibilityDate, sourceSha256, instanceName }) {
  if (!settings.routes.includes(CHATBOT_ROUTES[0])) return null;
  return Object.freeze({
    CHATBOT_VERSION: '0.2.0',
    CHATBOT_SCOPE: settings.scope,
    CHATBOT_PLAN_DIGEST: planDigest,
    CHATBOT_SOURCE_SHA256: sourceSha256,
    AI_SEARCH_INSTANCE: instanceName,
    CHATBOT_SITE_ORIGIN: 'https://' + hostname,
    CHATBOT_ALLOWED_ORIGINS: 'https://' + hostname,
    AI_MODEL: settings.model,
    // The site key exists only after the widget operation has run; every other
    // deployment value is derived from the approved plan.
    TURNSTILE_SITE_KEY: '<Turnstile site key from the created widget>',
    DAILY_QUESTION_LIMIT: String(settings.limits.dailyQuestions),
    MONTHLY_QUESTION_LIMIT: String(settings.limits.monthlyQuestions),
    PER_MINUTE_LIMIT: String(settings.limits.perMinute),
    DAILY_NEURON_BUDGET: String(settings.limits.dailyNeurons),
    RETENTION_DAYS: String(settings.retentionDays),
    compatibilityDate
  });
}

/**
 * Build the canonical plan. Every value is derived from the trusted site, the
 * server-held fence, the build pin and the owner decision; nothing comes from
 * the caller's chosen resources.
 */
export function chatbotPlan({
  site,
  fence,
  decision,
  providerPlan = 'free',
  compatibilityDate = DEFAULT_COMPATIBILITY_DATE,
  today = todayIso(),
  model = null,
  limits = {},
  sourceSha256 = chatbotSourceSha256(),
  schemaSha256 = chatbotSchemaSha256(),
  build = null
} = {}) {
  if (fence === undefined || fence === null) fail('fence_required', 'The plan needs the server-held tenant fence');
  if (!ISO_DATE.test(String(today))) fail('plan_date_invalid', 'today must be an ISO date');
  if (!ISO_DATE.test(String(compatibilityDate))) {
    fail('chatbot_compatibility_date_invalid', 'compatibilityDate must be YYYY-MM-DD');
  }
  const option = getScopeOption(decision?.option);
  assertOwnerScopeDecision(decision, { option: option.id, today });
  const evidence = verifyProviderEvidence({ today });
  if (!evidence.ok) {
    fail('provider_evidence_unverified', 'Provider evidence is not usable on ' + today,
      { problems: evidence.problems });
  }
  const hostname = singleHostname(site);
  if (!/^[a-f0-9]{64}$/.test(sourceSha256) || !/^[a-f0-9]{64}$/.test(schemaSha256)) {
    fail('chatbot_build_pin_invalid', 'The chatbot build pin must be two sha256 digests');
  }
  const instanceName = instanceNameFor(fence);
  const settings = chatbotSettings({
    option: option.id,
    monthlyQuestions: decision.monthlyQuestions,
    limits: { ...limits, model: model ?? limits.model }
  });
  const resources = resourcesForPlan(option, settings, { hostname, sourceSha256, schemaSha256, compatibilityDate });
  const estimate = assertWithinOwnerCeiling(estimateMonthlyCost({
    option: option.id,
    questionsPerMonth: decision.monthlyQuestions,
    model: settings.generates ? settings.model : null
  }), decision);
  const buildPin = build ?? {
    sourceSha256,
    schemaSha256,
    bindingsDigest: chatbotBindingsDigest(settings),
    files: null
  };
  const catalogue = installationStatus();
  const payload = {
    v: CHATBOT_PLAN_VERSION,
    kind: CHATBOT_PLAN_KIND,
    service: CHATBOT_SERVICE_ID,
    option: option.id,
    hostname,
    providerPlan,
    compatibilityDate,
    decision,
    decisionDigest: decision.digest,
    monthlyQuestions: decision.monthlyQuestions,
    settings,
    resources,
    facts: chatbotFacts(option.id, providerPlan),
    manualSteps: Object.freeze(CHATBOT_MANUAL_STEPS.map(step => Object.freeze({
      id: step.id,
      description: step.description,
      acknowledged: true,
      acknowledgedIn: 'scope-decision'
    }))),
    estimate,
    evidence: Object.freeze({
      checkedAt: PROVIDER_EVIDENCE.checkedAt,
      digest: evidence.digest,
      evaluatedAt: today,
      maxAgeDays: EVIDENCE_MAX_AGE_DAYS
    }),
    build: Object.freeze({
      sourceSha256,
      schemaSha256,
      bindingsDigest: buildPin.bindingsDigest
    }),
    catalogue: Object.freeze({
      installed: catalogue.installed,
      service: CHATBOT_SERVICE_ID,
      missing: catalogue.missing
    })
  };
  const planDigest = stableDigest(payload);
  return Object.freeze({
    ...payload,
    operations: reviewOperations({ fence, option, resources, settings }),
    workerVars: workerVarsFor(settings, { hostname, planDigest, compatibilityDate, sourceSha256, instanceName }),
    planDigest
  });
}

/**
 * Re-derive and re-check the plan against today's evidence and the real WS2
 * registry. Returns a report with per-check results; it never throws, so the
 * demo can print every problem.
 */
export function verifyChatbotPlan(plan, { today = todayIso(), fence } = {}) {
  const checks = [];
  const add = (id, ok, detail = null) => checks.push(Object.freeze({ id, ok: Boolean(ok), detail }));
  if (!plan || plan.kind !== CHATBOT_PLAN_KIND || plan.v !== CHATBOT_PLAN_VERSION) {
    add('plan_shape', false, 'not a chatbot plan');
    return Object.freeze({ ok: false, runnable: false, checks: Object.freeze(checks), problems: Object.freeze(['plan_shape']) });
  }
  const { planDigest, operations, workerVars, ...payload } = plan;
  add('plan_digest', stableDigest(payload) === planDigest, planDigest);
  const option = (() => {
    try { return getScopeOption(payload.option); } catch { return null; }
  })();
  add('option_known', option !== null, payload.option);

  let decisionOk = false;
  try {
    assertOwnerScopeDecision(payload.decision, { option: payload.option, today });
    decisionOk = true;
  } catch (error) {
    add('owner_decision', false, error.code ?? error.message);
  }
  if (decisionOk) add('owner_decision', true, today);

  add('monthly_questions_recorded', payload.monthlyQuestions === payload.decision?.monthlyQuestions &&
    payload.settings?.limits?.monthlyQuestions === payload.monthlyQuestions);

  const evidence = verifyProviderEvidence({ today });
  add('provider_evidence_fresh', evidence.ok,
    evidence.problems.map(problem => problem.code).join(',') || evidence.checkedAt);

  let ceilingOk = false;
  try {
    assertWithinOwnerCeiling(payload.estimate, payload.decision);
    ceilingOk = true;
  } catch (error) {
    add('owner_ceiling', false, error.code ?? error.message);
  }
  if (ceilingOk) add('owner_ceiling', true, String(payload.estimate?.totalUsd));

  if (option) {
    add('settings_bound_to_option', payload.settings?.scope === option.id &&
      payload.settings?.turnstile === (option.embed.turnstile === true) &&
      payload.settings?.retentionDays === option.limits.transcriptRetentionDays &&
      JSON.stringify(payload.settings?.publicEndpoints) === JSON.stringify(publicEndpointModes(option)));
    add('resources_stay_in_scope',
      Object.keys(payload.resources ?? {}).every(key => option.resources.includes(key) || key === 'settings'));
  }

  const catalogue = installationStatus();
  add('catalogue_installed', catalogue.installed,
    catalogue.installed ? 'installed' : catalogue.missing.map(item => item.file + ':' + item.what).join(','));

  if (catalogue.installed) {
    let checkedFence = fence;
    if (!checkedFence) {
      // Without a fence the names cannot be re-derived; that is a caller error,
      // not a plan failure.
      add('fence_supplied', false, 'verifyChatbotPlan needs the fence to re-derive identities');
    } else {
      add('fence_supplied', true);
      for (const entry of operations ?? []) {
        if (!entry.operationId) {
          add('operation:' + entry.resourceKey, false, 'no operation');
          continue;
        }
        try {
          assertOperationParams(entry.operationId, entry.params);
          add('operation:' + entry.resourceKey, true, entry.operationId);
        } catch (error) {
          add('operation:' + entry.resourceKey, false,
            (error.code ?? error.message) + (error.details?.issues ? ':' + JSON.stringify(error.details.issues) : ''));
        }
      }
    }
  } else {
    add('operations_declared', (operations ?? []).every(entry => typeof entry.resourceKey === 'string'));
  }

  // A proposed plan is still a valid plan; installation is what makes it
  // runnable. So installation state is reported, not counted as a failure.
  const problems = checks
    .filter(check => !check.ok && check.id !== 'catalogue_installed')
    .map(check => check.id);
  return Object.freeze({
    ok: problems.length === 0,
    runnable: problems.length === 0 && catalogue.installed,
    catalogue: Object.freeze({ installed: catalogue.installed, missing: catalogue.missing }),
    evidence: Object.freeze({ checkedAt: PROVIDER_EVIDENCE.checkedAt, digest: evidence.digest, evaluatedAt: today }),
    checks: Object.freeze(checks),
    problems: Object.freeze(problems)
  });
}

export function assertChatbotPlanReady(plan, options = {}) {
  const report = verifyChatbotPlan(plan, options);
  if (!report.catalogue.installed) {
    fail('catalogue_revision_not_installed',
      'The chatbot catalogue revision is not installed in the shared catalogue yet',
      { missing: report.catalogue.missing });
  }
  if (!report.ok) {
    fail('chatbot_plan_invalid', 'The chatbot plan is not valid for the shared lifecycle',
      { problems: report.problems, checks: report.checks });
  }
  return report;
}

/** The exact fields a deployed Worker must report before it is called reachable. */
export function expectedProvenance(plan) {
  return Object.freeze({
    scope: plan.settings.scope,
    model: plan.settings.model,
    routes: plan.settings.routes,
    retentionDays: plan.settings.retentionDays,
    transcriptStore: plan.settings.retentionDays > 0,
    monthlyQuestionLimit: plan.settings.limits.monthlyQuestions,
    sourceSha256: plan.build.sourceSha256,
    planDigest: plan.planDigest
  });
}

export { evidenceDigest };
