// WS11 — customer AI chatbot. Wiring entry point.
//
// Everything here is offline except the Worker itself, which runs in the
// customer's Cloudflare account. Nothing in this module is imported by the
// deployed Worker.
//
//   provider-evidence.mjs   dated, source-linked provider verification
//   scope.mjs               the three owner-selectable scopes, decision and cost
//   catalogue-revision.mjs  the reviewed WS2/WS3/WS10 revision + wiring patch
//   build.mjs               the pinned source/schema/bindings digests
//   limits.mjs              shared routes, bindings and clamped limits
//   plan.mjs                the canonical plan: settings, operations, verification
//   isolation.mjs           proof the public runtime is not the private assistant
//   adapter.mjs             the descriptor + plan/manifest builders over the WS10 SDK
//   reachability.mjs        proof a configured deployment is actually reachable
//   worker.mjs              the customer-owned public Worker
//   harness.mjs, demo.mjs   offline rehearsal (not deployed)
//   preview-catalogue.mjs   preview-install of the wiring patch (not deployed)

export {
  EVIDENCE_CHECKED_AT,
  EVIDENCE_MAX_AGE_DAYS,
  PROVIDER_EVIDENCE,
  assertProviderEvidence,
  assertScopeSupported,
  evidenceDigest,
  renderProviderEvidence,
  verifyProviderEvidence
} from './provider-evidence.mjs';

export {
  SCOPE_DECISION_KIND,
  SCOPE_DECISION_MAX_AGE_DAYS,
  SCOPE_DECISION_VERSION,
  SCOPE_OPTIONS,
  SCOPE_OPTION_IDS,
  assertOwnerScopeDecision,
  assertWithinOwnerCeiling,
  createOwnerScopeDecision,
  estimateMonthlyCost,
  formatScopeOptions,
  getScopeOption,
  recommendedScopeOption
} from './scope.mjs';

export {
  SELECTION_USAGE,
  buildSelection,
  parseSelectionArgs,
  readSelection,
  writeSelection
} from './select-scope.mjs';

export {
  CHATBOT_BUILD_VERSION,
  chatbotBindingsDigest,
  chatbotBindingsProjection,
  chatbotBuildPin,
  chatbotSchemaSha256,
  chatbotSourceDigest,
  chatbotSourceSha256
} from './build.mjs';

export {
  CHATBOT_CONSENT_ACTION,
  CHATBOT_COST_POLICY,
  CHATBOT_MANUAL_STEPS,
  CHATBOT_NAME_TEMPLATES,
  CHATBOT_OPERATION_PROPOSALS,
  CHATBOT_PRIVACY_POLICY,
  CHATBOT_RESOURCE_KEYS,
  CHATBOT_SCOPE_ADDITIONS,
  CHATBOT_SCOPE_PURPOSE,
  CHATBOT_SERVICE,
  CHATBOT_SERVICE_ID,
  CHATBOT_SITE_RULES,
  WIRING_PATCH,
  assertCatalogueRevision,
  assertInstalled,
  installationStatus,
  validateCatalogueRevision
} from './catalogue-revision.mjs';

export {
  CHATBOT_PLAN_KIND,
  CHATBOT_PLAN_VERSION,
  SETTINGS_OPERATION_ID,
  assertChatbotPlanReady,
  chatbotFacts,
  chatbotPlan,
  chatbotSettings,
  expectedProvenance,
  todayIso,
  verifyChatbotPlan
} from './plan.mjs';

export {
  CHATBOT_BINDINGS,
  CHATBOT_ROUTE_PATHS,
  CHATBOT_ROUTES,
  MAX_BODY_BYTES,
  MAX_MONTHLY_QUESTIONS
} from './limits.mjs';

export {
  assertChatbotRuntimeIsolation,
  inspectChatbotRuntime,
  CHATBOT_RUNTIME_FILES
} from './isolation.mjs';

export {
  CHATBOT_EXTENSION_ID,
  CHATBOT_EXTENSION_INPUT,
  DEFAULT_COMPATIBILITY_DATE,
  chatbotDescriptor,
  chatbotManifestFor,
  chatbotManifestInput,
  chatbotPlanAndManifestFor,
  chatbotPlanFor,
  createChatbotAdapter,
  describeChatbotPlan
} from './adapter.mjs';

export { verifyChatbotReachability } from './reachability.mjs';

export {
  CHATBOT_WORKER_VERSION,
  DEFAULT_DAILY_NEURONS,
  DEFAULT_DAILY_QUESTIONS,
  DEFAULT_MONTHLY_QUESTIONS,
  DEFAULT_PER_MINUTE,
  DEFAULT_RETENTION_DAYS,
  PROVENANCE_KIND,
  chatbotConfig,
  handle,
  readBodyWithLimit,
  scheduled
} from './worker.mjs';

export {
  REFUSAL_ANSWER,
  SYSTEM_PROMPT,
  modelAnswer,
  selectGroundedChunks
} from './prompt.mjs';
export { MODEL_NEURONS, estimateNeurons, neuronsToUsd } from './usage.mjs';
