// WS5 implementation entry point (M2 hub #313, work thread #331).
//
// Typed schema/registry/validator for site specs, descriptive page/module/field
// errors, version compatibility, unique instance IDs, route/internal-link and
// asset validation, and registered-modules-only resolution. Pure ESM: consumers
// (WS6/WS7/WS8 and the wiring stream) import this slice directly or re-export
// it from the shared package entry once wired.

export {
  VALIDATION_ERROR_SCHEMA,
  VALIDATION_ERROR_VERSION,
  ERROR_SEVERITIES,
  safeLabel,
  describeValue,
  makeError,
  specContext,
  moduleContext,
  pageContext,
  formatValidationError,
  formatValidationErrors
} from './errors.mjs';

export {
  VERSION_COMPATIBILITY_SCHEMA,
  VERSION_COMPATIBILITY_VERSION,
  VALIDATOR_VERSION,
  CONTRACT_VERSION,
  SCHEMA_VERSION,
  REGISTRY_VERSION,
  MODULE_VERSION,
  SUPPORTED_VALIDATOR_VERSIONS,
  SUPPORTED_CONTRACT_VERSIONS,
  SUPPORTED_SCHEMA_VERSIONS,
  SUPPORTED_REGISTRY_VERSIONS,
  SUPPORTED_MODULE_VERSIONS,
  SUPPORTED_SPEC_VERSIONS,
  VERSION_COMPATIBILITY,
  classifyRequestedVersion,
  checkVersionCompatibility
} from './version.mjs';

export {
  TYPED_SCHEMA_SCHEMA,
  TYPED_SCHEMA_VERSION,
  FIELD_TYPE_IDS,
  FIELD_TYPES,
  defineField,
  textField,
  textArrayField,
  emailField,
  contactFormField,
  booleanField,
  enumField,
  objectListField,
  compileFieldSchema,
  defineFieldSchema,
  validateSchemaValue,
  describeTypedSchema
} from './schema.mjs';

export {
  MODULE_REGISTRY_SCHEMA,
  MODULE_REGISTRY_VERSION,
  MODULE_DESCRIPTOR_SCHEMA,
  MODULE_DESCRIPTOR_VERSION,
  DEFAULT_REGISTRY_ID,
  MODULE_KINDS,
  SHELL_SLOTS,
  MODULE_ORDER_VALUES,
  SPEC_CONTENT_FIELDS,
  MODULE_REQUIRES_KEYS,
  ModuleRegistrationError,
  validateModuleDescriptor,
  defineModuleDescriptor,
  BUILT_IN_MODULES,
  registryDigest,
  createModuleRegistry,
  DEFAULT_MODULE_REGISTRY,
  validateModuleRegistry,
  isModuleRegistry,
  describeRegistry,
  getRegisteredModule,
  listRegisteredModules,
  extendModuleRegistry,
  describeModuleDescriptor
} from './registry.mjs';

export {
  INSTANCE_PLAN_SCHEMA,
  INSTANCE_PLAN_VERSION,
  CONTENT_SLOT_PATTERN,
  buildInstancePlan,
  validateInstancePlan,
  pageAnchorIds,
  allInstanceIds
} from './instances.mjs';

export {
  ROUTE_PLAN_SCHEMA,
  ROUTE_PLAN_VERSION,
  LINK_RESULT_SCHEMA,
  LINK_RESULT_VERSION,
  buildRoutePlan,
  validateRoutePlan,
  validateRoutes,
  resolveRoute,
  validateInternalLink,
  validateLinkSet
} from './routes.mjs';

export {
  ASSET_VALIDATION_SCHEMA,
  ASSET_VALIDATION_VERSION,
  ASSET_VALIDATION_CONTRACT,
  validateSpecAssets,
  validateAssetReference,
  validateAssetMetadata,
  validateAssets
} from './assets.mjs';

export {
  SITE_SPEC_VALIDATION_SCHEMA,
  SITE_SPEC_VALIDATION_VERSION,
  VALIDATION_MODES,
  EMAIL_PATTERN,
  validateSiteSpec,
  validateDesignSpec,
  validateSpec,
  createValidator
} from './validator.mjs';
