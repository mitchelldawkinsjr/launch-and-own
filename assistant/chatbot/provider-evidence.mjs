// Provider verification for the customer-owned AI customer chatbot (WS11).
//
// The workstream requires the provider availability, limits, plan, scope and
// embed/security model to be verified *before* implementation. This module is
// that record: it holds only facts that were read from the provider's own
// documentation on `EVIDENCE_CHECKED_AT`, with the exact source URL for each
// one, plus the checks that stop the adapter from claiming anything else.
//
// Everything here is offline and deterministic. Nothing fetches at runtime:
// a human re-checks the sources and bumps EVIDENCE_CHECKED_AT, and
// `verifyProviderEvidence()` then fails once the record is older than the
// allowed age or a scope option depends on a product/limit that is not in it.
//
// Node-only (the shared canonicalizer uses node:crypto). The Worker does not
// import this module.

import { deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { stableDigest } from './digest.mjs';

export const EVIDENCE_VERSION = 1;
export const EVIDENCE_KIND = 'launch-and-own-chatbot-provider-evidence';
export const EVIDENCE_CHECKED_AT = '2026-12-09';
export const EVIDENCE_MAX_AGE_DAYS = 120;

const DAY_MS = 86_400_000;

const source = (title, url) => Object.freeze({ title, url, checkedAt: EVIDENCE_CHECKED_AT });

const AI_SEARCH_SOURCES = Object.freeze([
  source('AI Search — Overview', 'https://developers.cloudflare.com/ai-search/'),
  source('AI Search — Limits & pricing', 'https://developers.cloudflare.com/ai-search/platform/limits-pricing/'),
  source('AI Search — Public endpoint settings', 'https://developers.cloudflare.com/ai-search/configuration/retrieval/public-endpoint/'),
  source('AI Search — Website data source', 'https://developers.cloudflare.com/ai-search/configuration/data-source/website/'),
  source('AI Search — Workers binding', 'https://developers.cloudflare.com/ai-search/get-started/workers/'),
  source('AI Search — UI snippets', 'https://developers.cloudflare.com/ai-search/configuration/retrieval/public-endpoint/embed-search-snippets/')
]);

const WORKERS_AI_SOURCES = Object.freeze([
  source('Workers AI — Pricing', 'https://developers.cloudflare.com/workers-ai/platform/pricing/'),
  source('Workers AI — Limits', 'https://developers.cloudflare.com/workers-ai/platform/limits/')
]);

// Rates are US dollars. They are the only source the cost estimator reads, so a
// price change and a cost estimate cannot drift apart silently.
const model = (id, inputPerMillionUsd, outputPerMillionUsd, note) => Object.freeze({
  id, inputPerMillionUsd, outputPerMillionUsd, note
});

export const PROVIDER_EVIDENCE = deepFreeze({
  v: EVIDENCE_VERSION,
  kind: EVIDENCE_KIND,
  checkedAt: EVIDENCE_CHECKED_AT,
  products: {
    'cloudflare.ai_search': {
      product: 'Cloudflare AI Search',
      status: 'generally_available',
      availability: 'all_plans',
      summary: 'Managed retrieval over indexed content, queryable from a Workers binding, REST API or public endpoint.',
      billingStartedOn: '2026-12-01',
      planRequirements: {
        worksOnWorkersFree: true,
        worksOnWorkersPaid: true,
        freeInstanceCeiling: 100,
        paidDefaultInstanceCeiling: 5000,
        note: 'Workers Free is capped at 100 instances; Workers Paid defaults to 5,000 with $0.10 per instance above that. Crawling and file limits also differ by plan; generation uses your own Workers AI allowance.'
      },
      limits: {
        instancesPerAccountFree: 100,
        instancesPerAccountPaidDefault: 5000,
        namespacesPerAccount: 100,
        filesPerInstanceFree: 100000,
        filesPerInstancePaid: 1000000,
        filesPerInstancePaidHybrid: 500000,
        pagesPerCrawlDiscover: 100000,
        pagesCrawledPerDayFree: 500,
        pagesCrawledPerDayPaid: null,
        maxPdfBytesWithOcr: 10 * 1024 * 1024,
        maxTextBytes: 10 * 1024 * 1024,
        maxOtherFileBytes: 4 * 1024 * 1024,
        metadataFieldsPerInstance: 5,
        metadataBytesPerVector: 10 * 1024,
        filterableStringBytes: 64,
        crossInstanceSearchInstances: 10,
        websiteSpecificSitemaps: 10,
        websiteAuthenticationHeaders: 5,
        websiteContentSelectors: 10,
        websiteDiscoverDefaultDepth: 5,
        websiteCachedPageAgeSeconds: 604800
      },
      includedMonthly: {
        ingestionTokens: 5_000_000,
        storageGbMonths: 10,
        semanticQueries: 1000,
        fullTextQueries: 1000
      },
      overage: {
        ingestionUsdPerMillionTokens: 0.75,
        imageProcessingUsdPerMillionTokens: 0.5,
        storageUsdPerGbMonth: 2.0,
        semanticQueryUsdPerThousand: 0.75,
        fullTextQueryUsdPerThousand: 0.1,
        instanceUsdPerMonthAbove5000: 0.1
      },
      includedEmbeddingUsage: 'Workers AI embedding and reranking usage is included in AI Search and is not billed separately.',
      generationBilling: 'Generation, query rewriting, file summaries and external models use your account and are billed through Workers AI or the connected AI Gateway.',
      embed: {
        publicEndpoints: ['/mcp', '/chat/completions', '/search'],
        hostnameFormat: '<publicEndpointId>.search.ai.cloudflare.com',
        hostnameIsNotInstanceName: true,
        publicEndpointIsUnauthenticated: true,
        uiSnippets: 'Pre-built search and chat web components are published for AI Search instances.',
        workerBinding: 'An ai_search_namespaces binding lets a Worker query an instance without a token.',
        bindingConfigKey: 'ai_search_namespaces'
      },
      security: {
        corsDefaultForWebsiteSource: 'source domain only',
        corsDefaultForOtherSources: '*',
        corsIsAccessControl: false,
        corsNote: 'Allowed origins only set browser CORS headers; a script or curl ignores them.',
        publicEndpointRateLimitDefaultPerMinute: 120,
        publicEndpointRateLimitConfigurable: true,
        accessRequiresCustomDomain: true,
        disableUnusedEndpointsRecommended: true,
        publicEndpointWarning: 'Anyone who knows the public endpoint URL can query the indexed content.',
        crawlerAllowlist: {
          neededWhen: 'the site has Bot Management, WAF or Turnstile rules that block bots',
          radarBotDetectionId: 122933950,
          allowlistAction: 'skip'
        },
        websiteSourceRequiresSameAccountDomain: true
      },
      sources: AI_SEARCH_SOURCES
    },
    'cloudflare.workers_ai': {
      product: 'Cloudflare Workers AI',
      status: 'generally_available',
      availability: 'all_plans',
      summary: 'Serverless inference on Cloudflare GPUs, billed in Neurons, bound to a Worker with no token in the browser.',
      planRequirements: {
        worksOnWorkersFree: true,
        worksOnWorkersPaid: true,
        frontierModelsRequirePaidOrGatewayCredits: true
      },
      limits: {
        freeNeuronsPerDay: 10000,
        paidUsdPerThousandNeurons: 0.011,
        textGenerationRequestsPerMinute: 300,
        paidModelRequestsPerMinute: 20,
        paidModelRequestsPerMinuteWithGatewayCredits: 50,
        textEmbeddingRequestsPerMinute: 3000,
        resetWindow: 'daily at 00:00 UTC'
      },
      overage: { freeTierFailsRatherThanBills: true },
      embed: { browserToken: null, binding: 'ai', note: 'The browser never receives a Workers AI token; the Worker calls env.AI.run().' },
      security: {
        noBrowserToken: true,
        modelReceivesNoToolAccess: true,
        dailyBudgetEnforcedBeforeCall: true
      },
      sources: WORKERS_AI_SOURCES
    },
    'cloudflare.d1': {
      product: 'Cloudflare D1',
      status: 'generally_available',
      availability: 'all_plans',
      summary: 'Customer-owned SQLite database used for the transcript retention window, rate buckets and the daily cap.',
      planRequirements: { worksOnWorkersFree: true, worksOnWorkersPaid: true },
      limits: {
        databasesFree: 10,
        databasesPaidIncluded: 100000,
        storageFreeGb: 5,
        databaseSizeFreeMb: 500,
        rowsReadFreePerDay: 5000000,
        rowsWrittenFreePerDay: 100000
      },
      embed: { browserToken: null, binding: 'd1' },
      security: { customerOwned: true, centralStore: false },
      sources: Object.freeze([
        source('D1 — Limits', 'https://developers.cloudflare.com/d1/platform/limits/'),
        source('D1 — Pricing (rows read/written allowances)', 'https://developers.cloudflare.com/d1/platform/pricing/')
      ])
    },
    'cloudflare.turnstile': {
      product: 'Cloudflare Turnstile',
      status: 'generally_available',
      availability: 'all_plans',
      summary: 'Managed challenge that gates the public chat POST; the secret stays in the customer Worker.',
      planRequirements: { worksOnWorkersFree: true, worksOnWorkersPaid: true },
      limits: { widgetsPerAccountFree: 20, widgetsPerAccountEnterprise: null, hostnamesPerWidgetFree: 10 },
      embed: { siteKeyInBrowser: true, secretInBrowser: false, serverVerification: 'https://challenges.cloudflare.com/turnstile/v0/siteverify' },
      security: { verifyServerSide: true, siteKeyIsPublic: true, secretIsCustomerOwned: true },
      sources: Object.freeze([
        source('Turnstile — Plans (widget and hostname limits)', 'https://developers.cloudflare.com/turnstile/plans/'),
        source('Turnstile — Server-side validation', 'https://developers.cloudflare.com/turnstile/get-started/server-side-validation/')
      ])
    }
  },
  models: {
    '@cf/openai/gpt-oss-120b': model('@cf/openai/gpt-oss-120b', 0.35, 0.75,
      'Assistant default; meets the 95% valid / 90% correct bar on the 8-case set (2026-11-26).'),
    '@cf/google/gemma-4-26b-a4b-it': model('@cf/google/gemma-4-26b-a4b-it', 0.1, 0.3,
      'Cheaper fallback for short grounded answers.'),
    '@cf/baai/bge-small-en-v1.5': model('@cf/baai/bge-small-en-v1.5', 0.02, 0.02,
      'Embedding model; AI Search includes embedding usage.')
  },
  // Claims this workstream deliberately does not make. The runtime and README
  // must keep saying exactly this.
  unsupportedClaims: Object.freeze([
    'No customer chatbot has been accepted on a live account.',
    'No page has been crawled, no transcript has been stored and no answer has been delivered outside the offline rehearsal.',
    'AI Search billing started on 2026-12-01; the free monthly allowances are not a guarantee for every site size.',
    'A public AI Search endpoint is not an access control, even with an origin allowlist.',
    'Workers AI on a Workers Free account fails above the daily Neuron grant instead of billing.',
    'Deploying the Worker does not prove the AI Search index is populated or that answers are correct.'
  ])
});

export function evidenceDigest(evidence = PROVIDER_EVIDENCE) {
  return stableDigest(evidence);
}

function daysBetween(fromIso, toIso) {
  const from = Date.parse(fromIso + 'T00:00:00Z');
  const to = Date.parse(toIso + 'T00:00:00Z');
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.floor((to - from) / DAY_MS);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Re-checks the record itself. Returns a report; it never throws, so a CLI can
 * print every problem at once.
 */
export function verifyProviderEvidence({
  evidence = PROVIDER_EVIDENCE,
  today = EVIDENCE_CHECKED_AT,
  maxAgeDays = EVIDENCE_MAX_AGE_DAYS
} = {}) {
  const problems = [];
  const products = evidence?.products ?? {};
  const required = ['cloudflare.ai_search', 'cloudflare.workers_ai', 'cloudflare.d1', 'cloudflare.turnstile'];
  for (const id of required) {
    if (!products[id]) problems.push({ code: 'product_missing', product: id });
  }
  for (const [id, product] of Object.entries(products)) {
    const sources = product.sources ?? [];
    if (sources.length === 0) problems.push({ code: 'source_missing', product: id });
    for (const entry of sources) {
      if (!/^https:\/\//.test(entry.url ?? '')) problems.push({ code: 'source_not_https', product: id, url: entry.url ?? null });
      if (entry.checkedAt !== evidence.checkedAt) {
        problems.push({ code: 'source_date_mismatch', product: id, url: entry.url ?? null });
      }
    }
    if (!['generally_available', 'beta', 'unavailable'].includes(product.status)) {
      problems.push({ code: 'status_unknown', product: id });
    }
    if (product.status !== 'generally_available') {
      problems.push({ code: 'product_not_available', product: id, status: product.status });
    }
  }

  const models = evidence?.models ?? {};
  for (const [id, entry] of Object.entries(models)) {
    for (const field of ['inputPerMillionUsd', 'outputPerMillionUsd']) {
      const value = entry[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        problems.push({ code: 'invalid_rate', model: id, field });
      }
    }
  }

  const search = products['cloudflare.ai_search'];
  if (search) {
    const { includedMonthly, overage, limits } = search;
    for (const field of ['ingestionTokens', 'semanticQueries', 'fullTextQueries']) {
      if (!Number.isSafeInteger(includedMonthly?.[field]) || includedMonthly[field] < 0) {
        problems.push({ code: 'invalid_included_monthly', field });
      }
    }
    for (const field of ['semanticQueryUsdPerThousand', 'fullTextQueryUsdPerThousand', 'storageUsdPerGbMonth']) {
      if (!(overage?.[field] > 0)) problems.push({ code: 'invalid_overage_rate', field });
    }
    if (!(limits?.pagesCrawledPerDayFree > 0)) problems.push({ code: 'invalid_limit', field: 'pagesCrawledPerDayFree' });
    if (search.security?.corsIsAccessControl !== false) {
      problems.push({ code: 'cors_access_control_claim', product: 'cloudflare.ai_search' });
    }
    if (search.embed?.publicEndpointIsUnauthenticated !== true) {
      problems.push({ code: 'public_endpoint_auth_claim', product: 'cloudflare.ai_search' });
    }
    if (search.planRequirements?.freeInstanceCeiling !== limits?.instancesPerAccountFree) {
      problems.push({ code: 'plan_limit_mismatch', field: 'instancesPerAccountFree' });
    }
    if (!ISO_DATE.test(String(search.billingStartedOn ?? ''))) {
      problems.push({ code: 'billing_date_missing', product: 'cloudflare.ai_search' });
    }
  }

  const ai = products['cloudflare.workers_ai'];
  if (ai) {
    if (!(ai.limits?.freeNeuronsPerDay > 0)) problems.push({ code: 'invalid_limit', field: 'freeNeuronsPerDay' });
    if (!(ai.limits?.paidUsdPerThousandNeurons > 0)) problems.push({ code: 'invalid_rate', field: 'paidUsdPerThousandNeurons' });
    if (ai.embed?.browserToken !== null) problems.push({ code: 'browser_token_claim', product: 'cloudflare.workers_ai' });
  }

  const d1 = products['cloudflare.d1'];
  if (d1) {
    if (!(d1.limits?.databasesFree > 0)) problems.push({ code: 'invalid_limit', field: 'databasesFree' });
    if (!(d1.limits?.rowsWrittenFreePerDay > 0)) problems.push({ code: 'invalid_limit', field: 'rowsWrittenFreePerDay' });
    if (d1.embed?.browserToken !== null) problems.push({ code: 'browser_token_claim', product: 'cloudflare.d1' });
  }

  const turnstile = products['cloudflare.turnstile'];
  if (turnstile) {
    if (!(turnstile.limits?.widgetsPerAccountFree > 0)) {
      problems.push({ code: 'invalid_limit', field: 'widgetsPerAccountFree' });
    }
    if (turnstile.embed?.secretInBrowser !== false) {
      problems.push({ code: 'secret_in_browser_claim', product: 'cloudflare.turnstile' });
    }
    if (turnstile.security?.verifyServerSide !== true) {
      problems.push({ code: 'turnstile_not_verified_server_side' });
    }
  }

  if (!ISO_DATE.test(String(evidence?.checkedAt ?? ''))) {
    problems.push({ code: 'checked_at_invalid' });
  } else if (ISO_DATE.test(String(today ?? ''))) {
    const age = daysBetween(evidence.checkedAt, today);
    if (age === null || age < 0) problems.push({ code: 'checked_at_in_future', checkedAt: evidence.checkedAt, today });
    else if (age > maxAgeDays) problems.push({ code: 'evidence_stale', ageDays: age, maxAgeDays });
  } else {
    problems.push({ code: 'today_invalid' });
  }

  return deepFreeze({
    ok: problems.length === 0,
    status: problems.length === 0 ? 'verified' : 'refused',
    checkedAt: evidence?.checkedAt ?? null,
    evaluatedAt: today,
    maxAgeDays,
    digest: evidenceDigest(evidence),
    problems: Object.freeze(problems.map(problem => Object.freeze(problem)))
  });
}

export function assertProviderEvidence(options = {}) {
  const report = verifyProviderEvidence(options);
  if (!report.ok) {
    const error = new Error('Provider evidence is not usable: ' + report.problems.map(p => p.code).join(', '));
    error.code = 'provider_evidence_unverified';
    error.details = report;
    throw error;
  }
  return report;
}

/** The exact provider facts a scope option depends on must exist before it can be offered. */
export function assertScopeSupported(option) {
  const products = PROVIDER_EVIDENCE.products;
  for (const id of option.providerProducts ?? []) {
    if (!products[id]) {
      const error = new Error('Scope ' + option.id + ' needs unverified product ' + id);
      error.code = 'scope_product_unverified';
      error.details = { option: option.id, product: id };
      throw error;
    }
  }
  for (const modelId of option.models ?? []) {
    if (!PROVIDER_EVIDENCE.models[modelId]) {
      const error = new Error('Scope ' + option.id + ' needs an unverified model ' + modelId);
      error.code = 'scope_model_unverified';
      error.details = { option: option.id, model: modelId };
      throw error;
    }
  }
  return true;
}

export function renderProviderEvidence() {
  const search = PROVIDER_EVIDENCE.products['cloudflare.ai_search'];
  const ai = PROVIDER_EVIDENCE.products['cloudflare.workers_ai'];
  const lines = [
    '# Provider evidence — customer AI chatbot (WS11)',
    '',
    'Checked: ' + PROVIDER_EVIDENCE.checkedAt,
    'Digest: ' + evidenceDigest(),
    '',
    '## Cloudflare AI Search — ' + search.status + ' (' + search.availability + ')',
    '- Billing started: ' + search.billingStartedOn,
    '- Instances: ' + search.limits.instancesPerAccountFree + ' (Free) / ' +
      search.limits.instancesPerAccountPaidDefault + ' default (Paid)',
    '- Files per instance: ' + search.limits.filesPerInstanceFree + ' (Free) / ' +
      search.limits.filesPerInstancePaid + ' (Paid, ' + search.limits.filesPerInstancePaidHybrid + ' hybrid)',
    '- Pages crawled per day: ' + search.limits.pagesCrawledPerDayFree + ' (Free) / unlimited (Paid)',
    '- Included each month: ' + search.includedMonthly.ingestionTokens + ' ingestion tokens, ' +
      search.includedMonthly.storageGbMonths + ' GB-month storage, ' +
      search.includedMonthly.semanticQueries + ' semantic queries, ' +
      search.includedMonthly.fullTextQueries + ' full-text queries',
    '- Overage: $' + search.overage.semanticQueryUsdPerThousand + '/1,000 semantic queries, $' +
      search.overage.fullTextQueryUsdPerThousand + '/1,000 full-text queries, $' +
      search.overage.ingestionUsdPerMillionTokens + '/1M ingestion tokens, $' +
      search.overage.storageUsdPerGbMonth + '/GB-month',
    '- Public endpoints: ' + search.embed.publicEndpoints.join(', ') + ' — unauthenticated',
    '- CORS is not access control; Access needs a custom domain; default public rate limit ' +
      search.security.publicEndpointRateLimitDefaultPerMinute + '/min',
    '',
    '## Cloudflare Workers AI — ' + ai.status + ' (' + ai.availability + ')',
    '- Free: ' + ai.limits.freeNeuronsPerDay + ' Neurons/day; then $' + ai.limits.paidUsdPerThousandNeurons + '/1,000 Neurons',
    '- Text generation: ' + ai.limits.textGenerationRequestsPerMinute + ' req/min; frontier models ' +
      ai.limits.paidModelRequestsPerMinute + ' req/min',
    '- Browser never receives a token; the Worker calls env.AI.run()',
    '',
    '## Cloudflare D1 — customer transcript database',
    '- Free: ' + PROVIDER_EVIDENCE.products['cloudflare.d1'].limits.databasesFree + ' databases, ' +
      PROVIDER_EVIDENCE.products['cloudflare.d1'].limits.storageFreeGb + ' GB stored, ' +
      PROVIDER_EVIDENCE.products['cloudflare.d1'].limits.rowsWrittenFreePerDay + ' rows written/day',
    '',
    '## Cloudflare Turnstile — public chat challenge',
    '- Free: ' + PROVIDER_EVIDENCE.products['cloudflare.turnstile'].limits.widgetsPerAccountFree +
      ' widgets per account, ' +
      PROVIDER_EVIDENCE.products['cloudflare.turnstile'].limits.hostnamesPerWidgetFree + ' hostnames per widget',
    '- Site key is public; the secret stays in the customer Worker and is verified server-side',
    '',
    '## Sources'
  ];
  for (const [id, product] of Object.entries(PROVIDER_EVIDENCE.products)) {
    lines.push('', '### ' + id);
    for (const entry of product.sources) lines.push('- [' + entry.title + '](' + entry.url + ')');
  }
  lines.push('', '## Not claimed');
  for (const claim of PROVIDER_EVIDENCE.unsupportedClaims) lines.push('- ' + claim);
  return lines.join('\n');
}
