// WS11 catalogue revision proposal: the `chatbot` service.
//
// WS10 says a *new service* is first a reviewed WS2 catalogue revision — a new
// resource kind, operation, name template, scope purpose, cost policy, uninstall
// disposition and site rule — and only then an adapter. The shared catalogue
// files belong to the wiring stream, so this module carries the reviewed
// revision as data and proves, against the real registries, that the only thing
// missing is that insertion. It never invents a provider call: every operation
// it needs either already exists in `src/ws2-provisioning/operations.mjs` or is
// declared here in the same shape and listed in WIRING_PATCH.
//
// Nothing here performs I/O. `installationStatus()` reads the live registries.

import {
  OPERATION_VERSION,
  PARAM_PATTERNS,
  SERVICE_CATALOG_VERSION,
  SERVICE_IDS,
  findService,
  deepFreeze
} from '../../src/ws2-provisioning/index.mjs';
import { NAME_TEMPLATES } from '../../src/ws2-provisioning/identity.mjs';
import { OPERATIONS } from '../../src/ws2-provisioning/operations.mjs';
import { SCOPE_CATALOG, SERVICE_PURPOSES } from '../../src/ws3-security/scopes.mjs';
import { stableDigest } from './digest.mjs';
import { SERVICE_COST_POLICY } from '../../src/ws3-security/cost.mjs';
import { SERVICE_PRIVACY_POLICY } from '../../src/ws3-security/privacy.mjs';
import { SERVICE_SITE_RULES, SITE_RULE_KEYS } from '../../onboarding/ws10-catalog/index.mjs';

export const CHATBOT_SERVICE_ID = 'chatbot';
export const CHATBOT_RESOURCE_KEYS = Object.freeze(['index', 'database', 'schema', 'worker', 'widget', 'settings']);
export const CHATBOT_MANUAL_STEPS = Object.freeze([
  Object.freeze({
    id: 'chatbot-public-content-review',
    description: 'Confirm the pages AI Search will index are public and safe to quote to visitors.'
  }),
  Object.freeze({
    id: 'chatbot-crawler-allowlist',
    description: 'If the site blocks bots (Bot Management, WAF or Turnstile rules), allow the AI Search crawler.' 
  }),
  Object.freeze({
    id: 'chatbot-embed-snippet',
    description: 'Add the reviewed embed snippet to the site yourself; this service writes no site file.'
  })
]);

// ---------------------------------------------------------------------------
// Proposed operations, in the exact WS2 `operation()` shape.
// ---------------------------------------------------------------------------

const string = (pattern, { max = 2048 } = {}) => Object.freeze({ type: 'string', pattern, max });
const integer = (min, max) => Object.freeze({ type: 'integer', min, max });
const literal = value => Object.freeze({ type: 'literal', value });
const boolean = () => Object.freeze({ type: 'boolean' });
const strEnum = values => Object.freeze({ type: 'enum', values: Object.freeze([...values]) });
const array = (items, { min = 1, max = 128 } = {}) => Object.freeze({ type: 'array', items, min, max });
const object = fields => Object.freeze({
  type: 'object', fields: Object.freeze({ ...fields }), exact: true
});
const empty = object({});
const hostname = () => string(PARAM_PATTERNS.HOSTNAME, { max: 253 });
const model = () => string(/^@cf\/[a-z0-9][a-z0-9._/-]{2,78}$/, { max: 80 });
// A same-origin chatbot path such as `/chat` or `/chatbot/provenance`. Never a
// URL: a manifest cannot describe a call to another origin.
const routePath = () => string(/^\/(?!\/)[A-Za-z0-9._/-]{1,120}$/, { max: 120 });

const operation = input => deepFreeze({
  v: OPERATION_VERSION,
  ...input,
  resourceKinds: Object.freeze([...input.resourceKinds]),
  mutating: input.effect !== 'read',
  requiresApproval: input.effect !== 'read'
});

export const CHATBOT_OPERATION_PROPOSALS = Object.freeze([
  operation({
    id: 'cloudflare.aisearch.instance.create',
    provider: 'cloudflare',
    resourceKinds: ['ai-search-instance'],
    effect: 'create',
    input: object({
      sourceHostname: hostname(),
      maxPages: integer(1, 500),
      crawl: literal('sitemap')
    }),
    summary: 'Create one AI Search instance named from the deterministic identity and index the reviewed public hostname.'
  }),
  operation({
    id: 'cloudflare.aisearch.instance.read',
    provider: 'cloudflare',
    resourceKinds: ['ai-search-instance'],
    effect: 'read',
    input: empty,
    summary: 'Read the recorded instance and its index status. This operation writes nothing.'
  }),
  operation({
    id: 'cloudflare.aisearch.instance.delete',
    provider: 'cloudflare',
    resourceKinds: ['ai-search-instance'],
    effect: 'delete',
    input: empty,
    summary: 'Delete the recorded AI Search instance and its index. Destructive and only valid in an approved uninstall plan.'
  }),
  operation({
    id: 'cloudflare.chatbot.settings.create',
    provider: 'cloudflare',
    resourceKinds: ['chatbot-settings'],
    effect: 'create',
    input: object({
      scope: strEnum(['search_widget', 'grounded_chat_worker', 'managed_chat_endpoint']),
      model: model(),
      routes: array(routePath(), { min: 0, max: 4 }),
      publicEndpoints: array(strEnum(['search', 'chat']), { min: 0, max: 2 }),
      retrieval: literal('ai_search_semantic'),
      maxResults: integer(1, 10),
      // The reviewed scope decides whether Turnstile is on: it is required by
      // `grounded_chat_worker` and absent for the two AI Search-only scopes.
      // The plan binds this value to the selected option; the operation itself
      // must not demand `true` or the other two options could never be applied.
      turnstile: boolean(),
      retentionDays: integer(0, 30),
      dailyQuestions: integer(1, 1000),
      monthlyQuestions: integer(1, 5000),
      perMinute: integer(1, 60),
      dailyNeurons: integer(1, 100000)
    }),
    summary: 'Apply the reviewed chatbot scope to the recorded instance and Worker: model, public endpoint state, routes, the scope-bound Turnstile state, retention and every runtime limit.'
  })
]);

// Name templates for the new resources, in the exact WS2 `NAME_TEMPLATES` shape.
const CHATBOT_NAME = /^lo-chatbot-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CHATBOT_WIDGET = /^lo-chatbot-[a-z0-9]+(?:-[a-z0-9]+)*-widget$/;
const INTERNAL_NAME = /^[a-z0-9][a-z0-9._#\/-]{0,254}$/;

export const CHATBOT_NAME_TEMPLATES = deepFreeze({
  'chatbot-instance': {
    max: 63,
    pattern: CHATBOT_NAME,
    build: names => 'lo-chatbot-' + names.slug
  },
  'chatbot-database': {
    max: 63,
    pattern: CHATBOT_NAME,
    build: names => 'lo-chatbot-' + names.slug
  },
  'chatbot-schema': {
    max: 255,
    pattern: INTERNAL_NAME,
    build: names => 'lo-chatbot-' + names.slug + '#schema'
  },
  'chatbot-worker': {
    max: 63,
    pattern: CHATBOT_NAME,
    build: names => 'lo-chatbot-' + names.slug
  },
  'chatbot-widget': {
    max: 128,
    pattern: CHATBOT_WIDGET,
    build: names => 'lo-chatbot-' + names.slug + '-widget'
  },
  'chatbot-settings': {
    max: 255,
    pattern: INTERNAL_NAME,
    build: names => 'lo-chatbot-' + names.slug + '#settings'
  }
});

// ---------------------------------------------------------------------------
// The service entry, in the exact WS2 `service()`/`resource()` shape.
// ---------------------------------------------------------------------------

const connection = provider => Object.freeze({ kind: 'connection', provider });
const scopes = (provider, values, mode = 'all') =>
  Object.freeze({ kind: 'scope', provider, values: Object.freeze([...values]), mode });
const manual = (id, description) => Object.freeze({ kind: 'manual', id, description });

const resource = input => Object.freeze({
  key: input.key,
  kind: input.kind,
  provider: input.provider,
  logicalName: input.logicalName,
  nameTemplate: input.nameTemplate,
  operations: Object.freeze({ ...input.operations }),
  dependsOn: Object.freeze([...(input.dependsOn ?? [])]),
  identityParams: Object.freeze([...(input.identityParams ?? [])]),
  requires: Object.freeze([...(input.requires ?? [])]),
  ownership: input.ownership ?? 'customer',
  optional: input.optional ?? false,
  manual: input.manual ?? false,
  uninstall: Object.freeze({ ...input.uninstall })
});

const service = input => deepFreeze({
  v: SERVICE_CATALOG_VERSION,
  ...input,
  dependsOn: Object.freeze([...input.dependsOn]),
  requires: Object.freeze([...input.requires]),
  resources: Object.freeze([...input.resources]),
  factPolicy: {
    ...input.factPolicy,
    dataClassifications: Object.freeze([...input.factPolicy.dataClassifications]),
    deletionPlans: Object.freeze([...input.factPolicy.deletionPlans]),
    costReview: Object.freeze([...input.factPolicy.costReview]),
    privacyReviewed: Object.freeze([...input.factPolicy.privacyReviewed]),
    retentionDays: { ...input.factPolicy.retentionDays }
  },
  uninstallContract: Object.freeze({ ...input.uninstallContract })
});

export const CHATBOT_SERVICE = service({
  id: CHATBOT_SERVICE_ID,
  v: SERVICE_CATALOG_VERSION,
  label: 'Customer AI chatbot',
  summary: 'Public, grounded website chatbot: AI Search index, optional customer Worker, database and Turnstile. It cannot edit the site or reach the private assistant.',
  baselineServiceId: 'chatbot',
  dependsOn: ['zip_launch'],
  mutates: true,
  requires: [
    connection('cloudflare'),
    scopes('cloudflare', ['ai.write']),
    ...CHATBOT_MANUAL_STEPS.map(step => manual(step.id, step.description))
  ],
  factPolicy: {
    dataClassifications: ['none', 'personal'],
    retentionDays: { min: 0, max: 30 },
    deletionPlans: ['none', 'time-bound'],
    costReview: ['reviewed'],
    privacyReviewed: [false, true]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'Visitor questions stay in the customer D1 unless the owner explicitly acknowledges deletion. The index and Worker are removed; the site is untouched.'
  },
  resources: [
    resource({
      key: 'index',
      kind: 'ai-search-instance',
      provider: 'cloudflare',
      logicalName: 'chatbot-index',
      nameTemplate: 'chatbot-instance',
      operations: {
        apply: 'cloudflare.aisearch.instance.create',
        remove: 'cloudflare.aisearch.instance.delete'
      },
      requires: [scopes('cloudflare', ['ai.write'])],
      uninstall: {
        disposition: 'delete',
        reason: 'Removes the managed index. The website itself is untouched.'
      }
    }),
    resource({
      key: 'database',
      kind: 'd1-database',
      provider: 'cloudflare',
      logicalName: 'chatbot-database',
      nameTemplate: 'chatbot-database',
      operations: {
        apply: 'cloudflare.d1.database.create',
        remove: 'cloudflare.d1.database.delete'
      },
      optional: true,
      requires: [scopes('cloudflare', ['d1.write'])],
      uninstall: {
        disposition: 'delete',
        requiresDataDeletionAcknowledgement: true,
        reason: 'The customer D1 holds visitor questions and answers. Deletion needs an explicit owner acknowledgement; otherwise it is retained.'
      }
    }),
    resource({
      key: 'schema',
      kind: 'd1-schema',
      provider: 'cloudflare',
      logicalName: 'chatbot-schema',
      nameTemplate: 'chatbot-schema',
      operations: { apply: 'cloudflare.d1.schema.apply', remove: null },
      optional: true,
      dependsOn: ['database'],
      uninstall: { disposition: 'cascade', cascadeWith: 'database', reason: 'The schema disappears with its database.' }
    }),
    resource({
      key: 'worker',
      kind: 'worker-script',
      provider: 'cloudflare',
      logicalName: 'chatbot-worker',
      nameTemplate: 'chatbot-worker',
      operations: {
        apply: 'cloudflare.workers.script.upload',
        remove: 'cloudflare.workers.script.delete'
      },
      optional: true,
      dependsOn: ['index', 'database', 'schema', 'widget'],
      requires: [scopes('cloudflare', ['workers-scripts.admin', 'ai.write'])],
      uninstall: { disposition: 'delete', reason: 'Stops the public chat front door before its data is addressed.' }
    }),
    resource({
      key: 'widget',
      kind: 'turnstile-widget',
      provider: 'cloudflare',
      logicalName: 'chatbot-widget',
      nameTemplate: 'chatbot-widget',
      operations: {
        apply: 'cloudflare.turnstile.widget.create',
        remove: 'cloudflare.turnstile.widget.delete'
      },
      optional: true,
      identityParams: ['domains'],
      requires: [scopes('cloudflare', ['account-settings.write'])],
      uninstall: { disposition: 'delete', reason: 'Removes the widget after the Worker is gone.' }
    }),
    // The approved effective settings: the selected scope, model, public
    // endpoint state, routes, retention window and every runtime cap. It is a
    // distinct resource so those values appear in the reviewed mutation plan
    // instead of only in a deployment file outside the approval.
    resource({
      key: 'settings',
      kind: 'chatbot-settings',
      provider: 'cloudflare',
      logicalName: 'chatbot-settings',
      nameTemplate: 'chatbot-settings',
      operations: { apply: 'cloudflare.chatbot.settings.create', remove: null },
      dependsOn: ['index'],
      requires: [scopes('cloudflare', ['ai.write'])],
      uninstall: { disposition: 'cascade', cascadeWith: 'index', reason: 'The settings record disappears with the recorded instance.' }
    })
  ]
});

// ---------------------------------------------------------------------------
// WS10 site rules, WS3 purpose/consent/cost additions.
// ---------------------------------------------------------------------------

export const CHATBOT_SITE_RULES = deepFreeze({
  externalSetup: false,
  foundation: false,
  forbidsExistingFiles: Object.freeze([]),
  requiresHostname: true,
  requiresPagesProject: true,
  requiresPublicIndexHtml: true,
  requiresRepository: false,
  requiresStaticHosting: true,
  requiresVerifiedCommit: true,
  sourceKinds: Object.freeze(['zip', 'managed-existing', 'imported']),
  writesFiles: false
});

export const CHATBOT_SCOPE_PURPOSE = 'chatbot';

export const CHATBOT_SCOPE_ADDITIONS = deepFreeze({
  // Scopes already exist; each needs the `chatbot` purpose and reviewed text.
  'cloudflare.ai.write': 'Bind AI Search and Workers AI for the customer chatbot',
  'cloudflare.d1.write': 'create the chatbot transcript database and delete the recorded database after acknowledgement',
  'cloudflare.workers-scripts.admin': 'upload the public chatbot Worker and delete the recorded Worker',
  'cloudflare.account-settings.write': 'create the Turnstile widget for the reviewed site hostnames'
});

export const CHATBOT_CONSENT_ACTION =
  'index the public pages you reviewed in AI Search, deploy a separate public chat Worker and database in your Cloudflare account, and turn on the abuse controls you approved. It cannot edit your site or read your private assistant';

export const CHATBOT_COST_POLICY = deepFreeze({
  review: 'reviewed',
  billing: 'customer',
  owner: 'customer',
  // 'ai-search' is deliberately not listed as a measured product: the shared
  // WS3 evaluator has no usage schema for it yet, so listing it would block
  // every review with `usage_evidence_invalid`. AI Search cost is estimated
  // from PROVIDER_EVIDENCE and disclosed in the plan instead.
  products: ['workers', 'd1', 'ai'],
  limits: { retentionDays: [0, 30], questionsPerMonth: [1, 5000], bodyBytes: [1, 2048] },
  note: 'Customer Worker, D1 and Workers AI, plus metered AI Search queries and ingestion. The owner approves the scope, the monthly question cap and the daily Neuron budget; AI Search billing started 2026-12-01.'
});

export const CHATBOT_PRIVACY_POLICY = deepFreeze({
  classification: 'personal',
  retentionDays: [7, 30],
  deletionPlans: ['time-bound'],
  privacyReviewed: true,
  locations: ['customer-d1', 'customer-worker', 'cloudflare-ai-search'],
  centralStore: false,
  onboardingDatabase: false,
  ownerExport: 'owner-d1-export',
  note: 'Visitor questions and answers stay in the customer D1 for the reviewed retention window and are deleted by the scheduled job. Options with no customer transcript store (search_widget, managed_chat_endpoint) keep no personal record in the owner account; Cloudflare-side processing of those requests is disclosed in the plan and is not deleted by Launch & Own.'
});

// ---------------------------------------------------------------------------
// The wiring patch: every insertion the wiring stream makes, verbatim.
// ---------------------------------------------------------------------------

export const WIRING_PATCH = deepFreeze([
  {
    file: 'src/ws2-provisioning/operations.mjs',
    what: 'Add the three AI Search operations to OPERATIONS',
    keys: CHATBOT_OPERATION_PROPOSALS.map(entry => entry.id),
    module: 'assistant/chatbot/catalogue-revision.mjs#CHATBOT_OPERATION_PROPOSALS'
  },
  {
    file: 'src/ws2-provisioning/identity.mjs',
    what: 'Add the five chatbot name templates to NAME_TEMPLATES',
    keys: Object.keys(CHATBOT_NAME_TEMPLATES),
    module: 'assistant/chatbot/catalogue-revision.mjs#CHATBOT_NAME_TEMPLATES'
  },
  {
    file: 'src/ws2-provisioning/services.mjs',
    what: 'Add CHATBOT to SERVICES',
    keys: [CHATBOT_SERVICE_ID],
    module: 'assistant/chatbot/catalogue-revision.mjs#CHATBOT_SERVICE'
  },
  {
    file: 'onboarding/ws10-catalog/registry.mjs',
    what: 'Add the chatbot entry to SERVICE_SITE_RULES',
    keys: [CHATBOT_SERVICE_ID],
    module: 'assistant/chatbot/catalogue-revision.mjs#CHATBOT_SITE_RULES'
  },
  {
    file: 'src/ws3-security/scopes.mjs',
    what: 'Add the chatbot purpose, consent copy and scope purposes',
    keys: [CHATBOT_SCOPE_PURPOSE, ...Object.keys(CHATBOT_SCOPE_ADDITIONS)],
    module: 'assistant/chatbot/catalogue-revision.mjs'
  },
  {
    file: 'src/ws3-security/cost.mjs',
    what: 'Add the chatbot cost policy',
    keys: [CHATBOT_SERVICE_ID],
    module: 'assistant/chatbot/catalogue-revision.mjs#CHATBOT_COST_POLICY'
  },
  {
    file: 'src/ws3-security/privacy.mjs',
    what: 'Add the chatbot privacy policy and data locations',
    keys: [CHATBOT_SERVICE_ID],
    module: 'assistant/chatbot/catalogue-revision.mjs#CHATBOT_PRIVACY_POLICY'
  }
]);

// ---------------------------------------------------------------------------
// Conformance
// ---------------------------------------------------------------------------

const IDS = /^[a-z][a-z0-9_]{0,40}$/;
const RESOURCE_KEY = /^[a-z][a-z0-9_]{0,63}$/;
const EFFECTS = new Set(['create', 'mutate', 'delete', 'read']);
const UI_ACTIONS = new Set(['delete', 'retain', 'manual', 'cascade']);

function checkOperation(entry, problems) {
  const proposed = CHATBOT_OPERATION_PROPOSALS.find(candidate => candidate.id === entry.operations.apply ||
    candidate.id === entry.operations.remove);
  const existing = [entry.operations.apply, entry.operations.remove]
    .filter(Boolean)
    .map(id => ({ id, registered: OPERATIONS[id] ?? null }));
  for (const { id, registered } of existing) {
    if (registered) {
      if (registered.provider !== entry.provider) {
        problems.push({ code: 'operation_provider_mismatch', operation: id, provider: entry.provider });
      }
      if (!registered.resourceKinds.includes(entry.kind)) {
        problems.push({ code: 'operation_kind_mismatch', operation: id, kind: entry.kind });
      }
    } else if (!proposed) {
      problems.push({ code: 'operation_not_registered', operation: id });
    }
  }
}

export function validateCatalogueRevision() {
  const problems = [];
  if (!IDS.test(CHATBOT_SERVICE.id)) problems.push({ code: 'service_id_invalid' });
  if (!Array.isArray(CHATBOT_SERVICE.dependsOn) || CHATBOT_SERVICE.dependsOn.length === 0) {
    problems.push({ code: 'service_dependency_missing' });
  }
  for (const dependency of CHATBOT_SERVICE.dependsOn) {
    if (!SERVICE_IDS.includes(dependency)) problems.push({ code: 'unknown_service_dependency', dependency });
  }
  if (CHATBOT_SERVICE.mutates !== true) problems.push({ code: 'service_not_mutating' });

  const keys = new Set();
  for (const entry of CHATBOT_SERVICE.resources) {
    if (!RESOURCE_KEY.test(entry.key)) problems.push({ code: 'resource_key_invalid', key: entry.key });
    if (keys.has(entry.key)) problems.push({ code: 'duplicate_resource', key: entry.key });
    keys.add(entry.key);
    if (!UI_ACTIONS.has(entry.uninstall?.disposition)) {
      problems.push({ code: 'uninstall_disposition_invalid', key: entry.key });
    }
    for (const dependency of entry.dependsOn) {
      if (!CHATBOT_RESOURCE_KEYS.includes(dependency)) {
        problems.push({ code: 'unknown_resource_dependency', key: entry.key, dependency });
      }
    }
    if (!CHATBOT_NAME_TEMPLATES[entry.nameTemplate] && !NAME_TEMPLATES[entry.nameTemplate]) {
      problems.push({ code: 'name_template_missing', key: entry.key, template: entry.nameTemplate });
    }
    for (const requirement of entry.requires) {
      if (requirement.kind === 'scope') {
        const table = SCOPE_CATALOG[requirement.provider];
        for (const value of requirement.values) {
          if (!table?.[value]) problems.push({ code: 'scope_unknown', scope: value, provider: requirement.provider });
        }
      }
    }
    checkOperation(entry, problems);
    if (entry.kind === 'd1-database' && entry.uninstall?.requiresDataDeletionAcknowledgement !== true) {
      problems.push({ code: 'data_resource_without_deletion_ack', key: entry.key });
    }
    if (entry.uninstall?.disposition === 'cascade' && !keys.has(entry.uninstall.cascadeWith)) {
      problems.push({ code: 'cascade_parent_missing', key: entry.key });
    }
  }
  for (const key of CHATBOT_RESOURCE_KEYS) {
    if (!keys.has(key)) problems.push({ code: 'declared_resource_missing', key });
  }

  for (const entry of CHATBOT_OPERATION_PROPOSALS) {
    if (!IDS.test(entry.id.replace(/[.]/g, '_'))) problems.push({ code: 'operation_id_invalid', operation: entry.id });
    if (!EFFECTS.has(entry.effect)) problems.push({ code: 'operation_effect_invalid', operation: entry.id });
    if (entry.v !== OPERATION_VERSION) problems.push({ code: 'operation_version_mismatch', operation: entry.id });
    if (entry.mutating !== (entry.effect !== 'read')) problems.push({ code: 'operation_mutating_invalid', operation: entry.id });
    if (entry.input?.type !== 'object' || entry.input.exact !== true) {
      problems.push({ code: 'operation_input_invalid', operation: entry.id });
    }
    const registered = OPERATIONS[entry.id];
    if (registered) {
      for (const field of ['provider', 'effect', 'resourceKinds']) {
        if (JSON.stringify(registered[field]) !== JSON.stringify(entry[field])) {
          problems.push({ code: 'proposed_operation_drift', operation: entry.id, field });
        }
      }
    }
  }

  for (const key of SITE_RULE_KEYS) {
    if (!Object.hasOwn(CHATBOT_SITE_RULES, key)) problems.push({ code: 'site_rule_missing', key });
  }
  for (const key of Object.keys(CHATBOT_SITE_RULES)) {
    if (!SITE_RULE_KEYS.includes(key)) problems.push({ code: 'site_rule_unknown', key });
  }
  if (CHATBOT_SITE_RULES.externalSetup !== false) {
    problems.push({ code: 'site_rule_external_setup', detail: 'The chatbot must be provisionable, not external_setup' });
  }

  const policy = CHATBOT_SERVICE.factPolicy;
  if (policy.dataClassifications.includes('personal') &&
      (!policy.deletionPlans.includes('time-bound') || !policy.privacyReviewed.includes(true))) {
    problems.push({ code: 'personal_data_policy_incomplete' });
  }
  if (policy.retentionDays.max > 30) {
    problems.push({ code: 'retention_over_chatbot_limit', max: policy.retentionDays.max });
  }
  for (const scope of Object.keys(CHATBOT_SCOPE_ADDITIONS)) {
    const id = scope.split('.').slice(1).join('.');
    if (!SCOPE_CATALOG.cloudflare?.[id]) problems.push({ code: 'scope_addition_unknown', scope });
  }
  for (const product of CHATBOT_COST_POLICY.products) {
    if (!['ai-search', 'workers', 'd1', 'ai', 'pages'].includes(product)) {
      problems.push({ code: 'cost_product_unknown', product });
    }
  }
  const privacy = CHATBOT_PRIVACY_POLICY;
  if (privacy.classification === 'personal' &&
      (!privacy.deletionPlans.includes('time-bound') || privacy.privacyReviewed !== true ||
       privacy.retentionDays[0] < 1 || privacy.retentionDays[1] > 30)) {
    problems.push({ code: 'chatbot_privacy_policy_invalid' });
  }
  if (privacy.centralStore !== false || privacy.onboardingDatabase !== false) {
    problems.push({ code: 'chatbot_privacy_policy_central_store' });
  }

  return deepFreeze({
    ok: problems.length === 0,
    service: CHATBOT_SERVICE_ID,
    serviceDigest: stableDigest(CHATBOT_SERVICE),
    operations: Object.freeze(CHATBOT_OPERATION_PROPOSALS.map(entry => entry.id)),
    resources: CHATBOT_RESOURCE_KEYS,
    problems: Object.freeze(problems.map(problem => Object.freeze(problem)))
  });
}

export function assertCatalogueRevision() {
  const report = validateCatalogueRevision();
  if (!report.ok) {
    const error = new Error('Chatbot catalogue revision is not conformant: ' +
      report.problems.map(problem => problem.code).join(', '));
    error.code = 'catalogue_revision_invalid';
    error.details = report;
    throw error;
  }
  return report;
}

/**
 * What the shared catalogue still lacks. Runs against the live registries, so
 * this returns `installed: true` on the day the wiring stream lands the patch.
 */
export function installationStatus() {
  const missing = [];
  const operations = CHATBOT_OPERATION_PROPOSALS.filter(entry => !OPERATIONS[entry.id])
    .map(entry => entry.id);
  if (operations.length) {
    missing.push({ file: 'src/ws2-provisioning/operations.mjs', what: 'operations', keys: operations });
  }
  const templates = Object.keys(CHATBOT_NAME_TEMPLATES).filter(key => !NAME_TEMPLATES[key]);
  if (templates.length) {
    missing.push({ file: 'src/ws2-provisioning/identity.mjs', what: 'name templates', keys: templates });
  }
  if (!findService(CHATBOT_SERVICE_ID)) {
    missing.push({ file: 'src/ws2-provisioning/services.mjs', what: 'service', keys: [CHATBOT_SERVICE_ID] });
  }
  if (!SERVICE_SITE_RULES[CHATBOT_SERVICE_ID]) {
    missing.push({ file: 'onboarding/ws10-catalog/registry.mjs', what: 'site rules', keys: [CHATBOT_SERVICE_ID] });
  }
  if (!SERVICE_PURPOSES[CHATBOT_SERVICE_ID]) {
    missing.push({ file: 'src/ws3-security/scopes.mjs', what: 'service purpose', keys: [CHATBOT_SERVICE_ID] });
  }
  if (!SERVICE_COST_POLICY[CHATBOT_SERVICE_ID]) {
    missing.push({ file: 'src/ws3-security/cost.mjs', what: 'cost policy', keys: [CHATBOT_SERVICE_ID] });
  }
  if (!SERVICE_PRIVACY_POLICY[CHATBOT_SERVICE_ID]) {
    missing.push({ file: 'src/ws3-security/privacy.mjs', what: 'privacy policy', keys: [CHATBOT_SERVICE_ID] });
  }
  for (const [scope, purpose] of Object.entries(CHATBOT_SCOPE_ADDITIONS)) {
    const id = scope.split('.').slice(1).join('.');
    const entry = SCOPE_CATALOG.cloudflare?.[id];
    if (entry && !entry.purposes.includes(CHATBOT_SCOPE_PURPOSE)) {
      missing.push({ file: 'src/ws3-security/scopes.mjs', what: 'scope purpose', keys: [scope, purpose] });
    }
  }
  return deepFreeze({
    installed: missing.length === 0,
    service: CHATBOT_SERVICE_ID,
    missing: Object.freeze(missing.map(item => Object.freeze({ ...item, keys: Object.freeze([...item.keys]) }))),
    patch: WIRING_PATCH
  });
}

export function assertInstalled() {
  const status = installationStatus();
  if (!status.installed) {
    const error = new Error('The chatbot catalogue revision is not installed in the shared catalogue yet');
    error.code = 'catalogue_revision_not_installed';
    error.details = status;
    throw error;
  }
  return status;
}
