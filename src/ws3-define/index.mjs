// WS3-DEFINE — validation/render/export contracts, typed props, manifest/
// version/dependencies, deterministic IDs and static routing, shell slots,
// asset rights/status, escaped content/validated URLs, safety, CI gates,
// module fixture format, package scopes and owner review plan digest
// (hub #313, work thread #318).
//
// Pure contract data/helpers only: no Node built-ins, no runtime imports outside
// the frozen WS2 design contract, no route/Worker/config/provider change.
// Verification: tests/ws3-define-check.mjs

export {
  CONTRACT_VERSION,
  CONTRACT_DATE,
  HUB_ISSUE,
  WORK_THREAD,
  STATUS,
  MILESTONE,
  SCOPE,
  PROJECT_BOUNDARIES,
  CI_GATE_COMMANDS,
  CI_GATE_POLICY,
  MODULE_FIXTURE_FORMAT,
  PACKAGE_SCOPES,
  OWNER_REVIEW_CONTRACT,
  SAFETY_CONTRACT,
  REVIEW_CHECKLIST
} from './contract.mjs';

export {
  PROP_CONTRACT_VERSION,
  PROP_TYPES,
  MODULE_PROP_SCHEMAS,
  MODULE_PROP_SCHEMA_IDS,
  PROP_SCHEMA_IDS,
  findPropSchema,
  validateModuleProps,
  resolveModuleProps,
  validateSpecTypedProps
} from './props.mjs';

export {
  DESIGN_MANIFEST_SCHEMA,
  DESIGN_MANIFEST_VERSION,
  MODULE_MANIFEST_VERSION,
  DESIGN_RENDERER_ID,
  DESIGN_RENDERER_VERSION,
  MODULE_MANIFESTS,
  MODULE_MANIFEST_INDEX,
  DESIGN_DEPENDENCIES,
  DESIGN_MANIFEST,
  buildDesignManifest,
  designManifestDigest,
  validateDesignManifest,
  checkSpecDependencies
} from './manifest.mjs';

export {
  SHELL_SLOTS_SCHEMA,
  SHELL_SLOTS_VERSION,
  SLOT_PLAN_SCHEMA,
  SLOT_PLAN_VERSION,
  CONTENT_SLOT_PATTERN,
  SHELL_SLOTS,
  anchorIdForInstance,
  fragmentForInstance,
  buildSlotPlan,
  planShellSlots,
  validateSlotPlan
} from './shell-slots.mjs';

export {
  ASSET_CONTRACT_SCHEMA,
  ASSET_CONTRACT_VERSION,
  ASSET_RIGHTS_CONTRACT,
  validateAssetRecord,
  validateAssetSet,
  admitAssets,
  assetRecordDigest,
  assetSetDigest
} from './assets.mjs';

export {
  normalizeText,
  escapeHtml,
  SECRET_PATTERNS,
  scanSecrets,
  validateNoSecrets,
  validateSafeText,
  validateEmailAddress,
  URL_KINDS,
  TURNSTILE_SCRIPT_URL,
  FORM_SITEKEY_PATTERN,
  validateUrl,
  validateContactFormAttachment,
  ALLOWED_CLASSES,
  validateClassTokens,
  ALLOWED_HTML_TAGS,
  TURNSTILE_SCRIPT_TAG,
  utf8ByteLength,
  validateRenderedHtml,
  SAFETY_CONSTANTS
} from './safety.mjs';

export {
  RENDER_PLAN_SCHEMA,
  RENDER_PLAN_VERSION,
  RENDER_RESULT_SCHEMA,
  RENDER_RESULT_VERSION,
  EXPORT_MANIFEST_SCHEMA,
  EXPORT_MANIFEST_VERSION,
  MAX_PAGE_HTML_BYTES,
  EXPORT_NOTICE,
  RENDER_CONTRACT,
  EXPORT_CONTRACT,
  exportPathsForLayout,
  toLocalExportPath,
  computeApprovalDigest,
  computeRenderPlanDigest,
  buildRenderPlan,
  validateRenderPlan,
  validateRenderResult,
  buildExportManifest,
  validateExportManifest
} from './render-contract.mjs';

export {
  MODULE_FIXTURE_SCHEMA,
  MODULE_FIXTURE_VERSION,
  MODULE_FIXTURE_METADATA,
  validateModuleFixtureCase,
  validateModuleFixtureSet,
  moduleFixtureSetDigest
} from './fixtures.mjs';

export {
  PLAN_DESCRIPTOR_SCHEMA,
  PLAN_DESCRIPTOR_VERSION,
  buildPlanDescriptor,
  computePlanDigest,
  computeContractDigests,
  verifyOwnerReview
} from './review.mjs';
