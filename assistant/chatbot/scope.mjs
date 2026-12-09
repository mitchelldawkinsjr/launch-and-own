// The owner-selectable scope for the customer AI chatbot (WS11).
//
// The requirement is explicit: verify the provider model first, then the *owner
// selects the exact scope*. So there is no default. Three scopes are offered,
// each with the exact provider surface it creates, its scopes, its request
// path, its abuse controls and its cost model. `createOwnerScopeDecision()`
// records one selection against a digest; the adapter refuses to build a
// manifest until that record exists and matches the option it was given.
//
// Everything here is offline. Nothing is created, called or billed.

import { deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { stableDigest } from './digest.mjs';
import { PROVIDER_EVIDENCE, assertProviderEvidence, assertScopeSupported } from './provider-evidence.mjs';

export const SCOPE_DECISION_VERSION = 1;
export const SCOPE_DECISION_KIND = 'launch-and-own-chatbot-scope-decision';
export const SCOPE_DECISION_MAX_AGE_DAYS = 180;

const option = input => deepFreeze({
  v: SCOPE_DECISION_VERSION,
  ...input,
  providerProducts: Object.freeze([...input.providerProducts]),
  models: Object.freeze([...input.models]),
  resources: Object.freeze([...input.resources]),
  manualSteps: Object.freeze([...input.manualSteps]),
  acknowledgements: Object.freeze([...input.acknowledgements]),
  notClaimed: Object.freeze([...input.notClaimed])
});

export const SCOPE_OPTIONS = deepFreeze({
  search_widget: option({
    id: 'search_widget',
    label: 'Search widget only',
    summary: 'Index the site with AI Search and embed the pre-built search components. No generated answers, no transcripts.',
    recommended: false,
    providerProducts: ['cloudflare.ai_search'],
    models: ['@cf/baai/bge-small-en-v1.5'],
    retrieval: 'ai_search_semantic',
    generates: false,
    resources: ['index', 'settings'],
    providerScopes: { cloudflare: ['ai.write'] },
    manualSteps: ['chatbot-public-content-review'],
    embed: {
      frontDoor: 'ai_search_public_search',
      apiTokenInBrowser: false,
      turnstile: false,
      corsAllowlistRequired: false,
      publicAiSearchEndpoints: ['/search'],
      abuseControls: ['ai_search_public_rate_limit']
    },
    limits: { maxQuestionsPerMonth: 5000, maxAnswerChars: 0, transcriptRetentionDays: 0 },
    acknowledgements: ['public-content-reviewed'],
    notClaimed: [
      'No generated answer is produced; visitors see ranked excerpts and links.',
      'The public search endpoint is unauthenticated; only the provider rate limit applies.'
    ]
  }),
  grounded_chat_worker: option({
    id: 'grounded_chat_worker',
    label: 'Grounded chatbot behind a customer Worker',
    summary: 'AI Search indexes the site; a customer-owned Worker is the only front door, with Turnstile, rate limits, a daily cap and a Neuron budget before every answer.',
    recommended: true,
    providerProducts: ['cloudflare.ai_search', 'cloudflare.workers_ai', 'cloudflare.d1', 'cloudflare.turnstile'],
    models: ['@cf/openai/gpt-oss-120b', '@cf/google/gemma-4-26b-a4b-it'],
    retrieval: 'ai_search_semantic',
    generates: true,
    resources: ['index', 'database', 'schema', 'worker', 'widget', 'settings'],
    providerScopes: { cloudflare: ['ai.write', 'd1.write', 'workers-scripts.admin', 'account-settings.write'] },
    manualSteps: ['chatbot-public-content-review', 'chatbot-crawler-allowlist'],
    embed: {
      frontDoor: 'customer_worker',
      apiTokenInBrowser: false,
      turnstile: true,
      corsAllowlistRequired: true,
      publicAiSearchEndpoints: [],
      abuseControls: ['turnstile_managed', 'per_client_rate_limit', 'daily_question_cap', 'daily_neuron_budget', 'body_size_limit']
    },
    limits: { maxQuestionsPerMonth: 5000, maxAnswerChars: 1200, transcriptRetentionDays: 7 },
    acknowledgements: ['public-content-reviewed', 'transcript-retention', 'model-cost-approved'],
    notClaimed: [
      'Answers are limited to indexed site content; the model has no tools and cannot edit the site.',
      'It is a separate Worker and database from the private owner assistant, with no shared route or credential.'
    ]
  }),
  managed_chat_endpoint: option({
    id: 'managed_chat_endpoint',
    label: 'Managed AI Search chat endpoint',
    summary: 'Enable the AI Search public /chat/completions endpoint and embed the chat snippet. Fewest moving parts, but no Turnstile and no customer front door.',
    recommended: false,
    providerProducts: ['cloudflare.ai_search', 'cloudflare.workers_ai'],
    models: ['@cf/openai/gpt-oss-120b'],
    retrieval: 'ai_search_semantic',
    generates: true,
    resources: ['index', 'settings'],
    providerScopes: { cloudflare: ['ai.write'] },
    manualSteps: ['chatbot-public-content-review'],
    embed: {
      frontDoor: 'ai_search_public_chat',
      apiTokenInBrowser: false,
      turnstile: false,
      corsAllowlistRequired: false,
      publicAiSearchEndpoints: ['/chat/completions'],
      abuseControls: ['ai_search_public_rate_limit']
    },
    limits: { maxQuestionsPerMonth: 5000, maxAnswerChars: 1200, transcriptRetentionDays: 0 },
    acknowledgements: ['public-content-reviewed', 'model-cost-approved', 'public-endpoint-unauthenticated'],
    notClaimed: [
      'The public chat endpoint is unauthenticated; anyone with the URL can spend your Neurons within the provider rate limit.',
      'There is no customer transcript store, no per-visitor rate limit of your own and no customer-side deletion control.',
      'Cloudflare processes each question and answer to run the endpoint; that provider-side handling is not controlled or deleted by Launch & Own.'
    ]
  })
});

export const SCOPE_OPTION_IDS = Object.freeze(Object.keys(SCOPE_OPTIONS));

export function getScopeOption(id) {
  const found = SCOPE_OPTIONS[id];
  if (!found) {
    const error = new Error('Unknown chatbot scope option: ' + String(id));
    error.code = 'scope_option_unknown';
    error.details = { option: id, known: SCOPE_OPTION_IDS };
    throw error;
  }
  return found;
}

export function recommendedScopeOption() {
  return SCOPE_OPTIONS[SCOPE_OPTION_IDS.find(id => SCOPE_OPTIONS[id].recommended)];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * One owner selection, bound to the exact scope it names. There is no default
 * and no "recommended unless told otherwise": `option` is required.
 */
export function createOwnerScopeDecision({
  option: optionId, selectedBy, selectedAt, acknowledgements = [],
  monthlyQuestions, monthlyCeilingUsd = null, note = ''
} = {}) {
  const chosen = getScopeOption(optionId);
  assertScopeSupported(chosen);
  if (typeof selectedBy !== 'string' || selectedBy.trim().length < 1 || selectedBy.length > 200) {
    const error = new Error('An owner scope decision must name who selected it');
    error.code = 'scope_decision_owner_required';
    throw error;
  }
  if (!ISO_DATE.test(String(selectedAt ?? ''))) {
    const error = new Error('selectedAt must be an ISO date (YYYY-MM-DD)');
    error.code = 'scope_decision_date_invalid';
    throw error;
  }
  // The provider facts must still be current on the day the owner selects, not
  // only when the plan is later built.
  assertProviderEvidence({ today: selectedAt });
  if (!Array.isArray(acknowledgements)) {
    const error = new Error('acknowledgements must be an array');
    error.code = 'scope_decision_acknowledgements_invalid';
    throw error;
  }
  const provided = [...new Set(acknowledgements)].sort();
  const missing = chosen.acknowledgements.filter(item => !provided.includes(item));
  if (missing.length > 0) {
    const error = new Error('The owner has not acknowledged: ' + missing.join(', '));
    error.code = 'scope_decision_acknowledgement_missing';
    error.details = { option: chosen.id, missing };
    throw error;
  }
  const unknown = provided.filter(item => !chosen.acknowledgements.includes(item));
  if (unknown.length > 0) {
    const error = new Error('Unknown acknowledgement(s): ' + unknown.join(', '));
    error.code = 'scope_decision_acknowledgement_unknown';
    error.details = { option: chosen.id, unknown };
    throw error;
  }
  if (monthlyCeilingUsd !== null &&
      (typeof monthlyCeilingUsd !== 'number' || !Number.isFinite(monthlyCeilingUsd) || monthlyCeilingUsd < 0)) {
    const error = new Error('monthlyCeilingUsd must be null or a non-negative number');
    error.code = 'scope_decision_ceiling_invalid';
    throw error;
  }
  // The monthly question cap is a runtime limit, so it must be recorded in the
  // decision rather than assumed. Nobody may deploy a cap the owner did not see.
  if (!Number.isSafeInteger(monthlyQuestions) || monthlyQuestions < 1 ||
      monthlyQuestions > chosen.limits.maxQuestionsPerMonth) {
    const error = new Error('monthlyQuestions must be an integer from 1 to ' +
      chosen.limits.maxQuestionsPerMonth);
    error.code = 'scope_decision_monthly_questions_invalid';
    error.details = { option: chosen.id, cap: chosen.limits.maxQuestionsPerMonth, monthlyQuestions };
    throw error;
  }
  const payload = {
    v: SCOPE_DECISION_VERSION,
    kind: SCOPE_DECISION_KIND,
    option: chosen.id,
    scopeDigest: stableDigest(chosen),
    selectedBy: selectedBy.trim(),
    selectedAt,
    acknowledgements: provided,
    monthlyQuestions,
    monthlyCeilingUsd,
    note: typeof note === 'string' ? note.slice(0, 500) : ''
  };
  return deepFreeze({ ...payload, digest: stableDigest(payload) });
}

export function assertOwnerScopeDecision(decision, {
  option: expectedOption = null, today = null, maxAgeDays = SCOPE_DECISION_MAX_AGE_DAYS
} = {}) {
  if (!isPlainObject(decision) || decision.kind !== SCOPE_DECISION_KIND) {
    const error = new Error('An owner scope decision is required before any chatbot resource is planned');
    error.code = 'scope_decision_required';
    throw error;
  }
  const { digest, ...payload } = decision;
  if (stableDigest(payload) !== digest) {
    const error = new Error('The owner scope decision does not match its digest');
    error.code = 'scope_decision_tampered';
    throw error;
  }
  const chosen = getScopeOption(decision.option);
  if (stableDigest(chosen) !== decision.scopeDigest) {
    const error = new Error('The scope definition changed after the owner selected it');
    error.code = 'scope_decision_drift';
    error.details = { option: chosen.id };
    throw error;
  }
  if (expectedOption !== null && expectedOption !== decision.option) {
    const error = new Error('This decision selected ' + decision.option + ', not ' + expectedOption);
    error.code = 'scope_decision_option_mismatch';
    error.details = { selected: decision.option, expected: expectedOption };
    throw error;
  }
  if (today !== null) {
    if (!ISO_DATE.test(String(today))) {
      const error = new Error('today must be an ISO date');
      error.code = 'scope_decision_date_invalid';
      throw error;
    }
    const age = Math.floor((Date.parse(today + 'T00:00:00Z') - Date.parse(decision.selectedAt + 'T00:00:00Z')) / 86_400_000);
    if (!Number.isFinite(age) || age < 0 || age > maxAgeDays) {
      const error = new Error('The owner scope decision is stale (age ' + age + ' days)');
      error.code = 'scope_decision_stale';
      error.details = { ageDays: age, maxAgeDays };
      throw error;
    }
  }
  return decision;
}

function requireCount(value, field) {
  if (!Number.isSafeInteger(value) || value < 0) {
    const error = new Error(field + ' must be a non-negative integer');
    error.code = 'cost_input_invalid';
    error.details = { field };
    throw error;
  }
  return value;
}

/**
 * Deterministic monthly cost for one scope. Every rate comes from
 * PROVIDER_EVIDENCE, so a provider price change breaks this estimate instead of
 * leaving a stale number in an owner decision.
 */
export function estimateMonthlyCost({
  option: optionId, questionsPerMonth, model = null, contextTokens = 1800, answerTokens = 200,
  storageGb = 0.05, ingestionTokens = 150000
} = {}) {
  const chosen = getScopeOption(optionId);
  requireCount(questionsPerMonth, 'questionsPerMonth');
  requireCount(contextTokens, 'contextTokens');
  requireCount(answerTokens, 'answerTokens');
  requireCount(ingestionTokens, 'ingestionTokens');
  if (questionsPerMonth > chosen.limits.maxQuestionsPerMonth) {
    const error = new Error('This scope is capped at ' + chosen.limits.maxQuestionsPerMonth + ' questions per month');
    error.code = 'cost_scope_cap_exceeded';
    error.details = { option: chosen.id, cap: chosen.limits.maxQuestionsPerMonth, requested: questionsPerMonth };
    throw error;
  }
  if (typeof storageGb !== 'number' || !Number.isFinite(storageGb) || storageGb < 0) {
    const error = new Error('storageGb must be a non-negative number');
    error.code = 'cost_input_invalid';
    throw error;
  }
  const search = PROVIDER_EVIDENCE.products['cloudflare.ai_search'];
  const lines = [];
  const add = (label, quantity, unit, unitPriceUsd, amountUsd) => lines.push({
    label, quantity, unit, unitPriceUsd, amountUsd: Math.round(amountUsd * 1e6) / 1e6
  });

  const includedSemantic = search.includedMonthly.semanticQueries;
  const billableQueries = Math.max(0, questionsPerMonth - includedSemantic);
  add('AI Search semantic queries', billableQueries, 'queries',
    search.overage.semanticQueryUsdPerThousand / 1000,
    billableQueries * (search.overage.semanticQueryUsdPerThousand / 1000));

  const billableIngestion = Math.max(0, ingestionTokens - search.includedMonthly.ingestionTokens);
  if (billableIngestion > 0) {
    add('AI Search ingestion tokens', billableIngestion, 'tokens',
      search.overage.ingestionUsdPerMillionTokens / 1e6,
      billableIngestion * (search.overage.ingestionUsdPerMillionTokens / 1e6));
  }
  const billableStorage = Math.max(0, storageGb - search.includedMonthly.storageGbMonths);
  if (billableStorage > 0) {
    add('AI Search storage', billableStorage, 'GB-month',
      search.overage.storageUsdPerGbMonth, billableStorage * search.overage.storageUsdPerGbMonth);
  }

  if (model !== null && !chosen.generates) {
    const error = new Error('Scope ' + chosen.id + ' does not generate answers with a model');
    error.code = 'cost_model_not_in_scope';
    error.details = { option: chosen.id, model };
    throw error;
  }

  let chosenModel = null;
  if (chosen.generates && questionsPerMonth > 0) {
    const modelId = model ?? chosen.models[0];
    const rates = PROVIDER_EVIDENCE.models[modelId];
    if (!rates) {
      const error = new Error('Unknown model for cost estimate: ' + modelId);
      error.code = 'cost_model_unknown';
      throw error;
    }
    if (!chosen.models.includes(modelId)) {
      const error = new Error('Scope ' + chosen.id + ' does not offer model ' + modelId);
      error.code = 'cost_model_not_in_scope';
      throw error;
    }
    chosenModel = modelId;
    const inputTokens = (contextTokens + 120) * questionsPerMonth;
    const outputTokens = answerTokens * questionsPerMonth;
    add('Workers AI input tokens', inputTokens, 'tokens', rates.inputPerMillionUsd / 1e6,
      inputTokens * (rates.inputPerMillionUsd / 1e6));
    add('Workers AI output tokens', outputTokens, 'tokens', rates.outputPerMillionUsd / 1e6,
      outputTokens * (rates.outputPerMillionUsd / 1e6));
  }

  const totalUsd = Math.round(lines.reduce((sum, line) => sum + line.amountUsd, 0) * 1e4) / 1e4;
  return deepFreeze({
    v: SCOPE_DECISION_VERSION,
    kind: 'launch-and-own-chatbot-cost-estimate',
    option: chosen.id,
    model: chosenModel,
    questionsPerMonth,
    contextTokens,
    answerTokens,
    storageGb,
    ingestionTokens,
    currency: 'USD',
    lines: Object.freeze(lines.map(line => Object.freeze(line))),
    totalUsd,
    basis: 'PROVIDER_EVIDENCE checked ' + PROVIDER_EVIDENCE.checkedAt +
      '; AI Search billing started ' + search.billingStartedOn,
    note: 'An estimate, not a bill. Generation and query-rewrite usage is billed through the owner account.'
  });
}

export function assertWithinOwnerCeiling(estimate, decision) {
  const ceiling = decision?.monthlyCeilingUsd ?? null;
  if (ceiling !== null && estimate.totalUsd > ceiling) {
    const error = new Error('Estimated $' + estimate.totalUsd + ' exceeds the owner ceiling of $' + ceiling);
    error.code = 'cost_ceiling_exceeded';
    error.details = { estimateUsd: estimate.totalUsd, ceilingUsd: ceiling };
    throw error;
  }
  return estimate;
}

export function formatScopeOptions() {
  const lines = ['# Chatbot scope options', ''];
  for (const id of SCOPE_OPTION_IDS) {
    const entry = SCOPE_OPTIONS[id];
    lines.push('## ' + entry.label + ' (' + entry.id + ')' + (entry.recommended ? ' — recommended' : ''));
    lines.push(entry.summary);
    lines.push('- Front door: ' + entry.embed.frontDoor);
    lines.push('- Enables generated answers: ' + (entry.generates ? 'yes' : 'no'));
    lines.push('- Turnstile: ' + (entry.embed.turnstile ? 'yes' : 'no') + '; CORS allowlist: ' +
      (entry.embed.corsAllowlistRequired ? 'yes' : 'no'));
    lines.push('- Public AI Search endpoints: ' +
      (entry.embed.publicAiSearchEndpoints.length ? entry.embed.publicAiSearchEndpoints.join(', ') : 'none'));
    lines.push('- Resources: ' + entry.resources.join(', '));
    lines.push('- Scopes: ' + Object.entries(entry.providerScopes)
      .map(([provider, values]) => provider + ':' + values.join('+')).join(', '));
    lines.push('- Owner acknowledgements: ' + entry.acknowledgements.join(', '));
    lines.push('');
  }
  return lines.join('\n');
}
