// WS2-DEFINE — original visual direction, semantic token contract, module
// family/variant IDs, site-spec versioning, route/asset rules, fixtures,
// authoring standards, privacy/provenance and scoped CSS/instance IDs
// (hub #313, work thread #317).
//
// Pure contract data/helpers only: no Node built-ins, no runtime imports, no
// route/Worker/config/provider change. Verification: tests/ws2-define-check.mjs

export {
  CONTRACT_VERSION,
  CONTRACT_DATE,
  HUB_ISSUE,
  WORK_THREAD,
  STATUS,
  MILESTONE,
  SCOPE,
  PRIVACY_CONTRACT,
  AUTHORING_STANDARDS,
  AUTHORING_RULE_IDS,
  REVIEW_CHECKLIST
} from './contract.mjs';

export {
  COLOR_MODES,
  DENSITY_MODES,
  TOKEN_GROUPS,
  TOKEN_DEFINITIONS,
  TOKEN_NAMES,
  TOKEN_INDEX,
  DENSITY_TOKENS,
  MOTION_SAFETY,
  CONTRAST_CONTRACT,
  PRESETS,
  PRESET_IDS,
  cssVarFor,
  contrastRatio,
  resolveTokens,
  evaluateContrast,
  findPreset
} from './presets.mjs';

export {
  MODULE_ID_PATTERN,
  MODULE_FAMILY_PATTERN,
  MODULE_FAMILIES,
  MODULE_VARIANTS,
  MODULE_VARIANT_INDEX,
  MODULE_IDS,
  MODULE_FAMILY_IDS,
  MODULE_RULES,
  findModuleVariant,
  findModuleFamily
} from './modules.mjs';

export {
  PAGE_IDS,
  ROUTES,
  ROUTE_RULES,
  ASSET_RULES,
  CSP_CONTRACT,
  renderCspDirectives,
  classifyOutputPath,
  isAllowedAssetPath,
  routeForPage
} from './routes-assets.mjs';

export {
  SITE_SPEC_SCHEMA,
  LEGACY_SITE_SPEC_VERSION,
  CURRENT_SITE_SPEC_VERSION,
  LEGACY_DEFAULTS,
  SITE_SPEC_V2_FIELDS,
  SITE_SPEC_V2_ALLOWED_KEYS,
  SITE_SPEC_V2_DEFAULTS,
  SITE_SPEC_VERSIONS,
  VERSION_DISPATCH_RULES,
  SiteSpecVersionError,
  classifySiteSpecVersion,
  validateSiteSpecV2,
  canonicalJson,
  canonicalSpecJson,
  specDigest,
  PROVENANCE_SCHEMA,
  PROVENANCE_VERSION,
  RENDERER_VERSION,
  PROVENANCE_CONTRACT,
  buildProvenance
} from './site-spec.mjs';

export {
  SCOPE_SEED_VERSION,
  INSTANCE_ID_PATTERN,
  SCOPE_KEY_PATTERN,
  SLOT_PATTERN,
  SCOPE_ATTRIBUTE,
  isValidScopeKey,
  isValidSlot,
  validateInstanceId,
  scopeSeed,
  deriveInstanceId,
  scopeSelector,
  SCOPED_CSS_RULES,
  validateScopedCss
} from './scoped-css.mjs';

export { sha256Hex } from './sha256.mjs';
