// WS28 contact integration adapter slice entry point (M5 hub #313, work
// thread #402; depends on WS24 and WS25).
//
// Pure ESM core: contract, explicit errors, opt-in config resolution,
// validated fields, accessible state rendering, offline mock submission and
// WS7 live-evidence correlation. Node-only helpers live in ./toolkit.js and
// ./cli.js and are not part of this pure re-export.

export {
  WS28_SCHEMA,
  WS28_VERSION,
  WS28_CONFIG_SCHEMA,
  WS28_CONFIG_VERSION,
  WS28_INTEGRATION_SCHEMA,
  WS28_INTEGRATION_VERSION,
  WS28_CONFIG_VALIDATION_SCHEMA,
  WS28_CONFIG_VALIDATION_VERSION,
  WS28_FIELDS_SCHEMA,
  WS28_FIELDS_VERSION,
  WS28_SUBMISSION_SCHEMA,
  WS28_SUBMISSION_VERSION,
  WS28_STORE_SCHEMA,
  WS28_STORE_VERSION,
  WS28_STATE_SCHEMA,
  WS28_STATE_VERSION,
  WS28_PAGE_SCHEMA,
  WS28_PAGE_VERSION,
  WS28_VERIFICATION_SCHEMA,
  WS28_VERIFICATION_VERSION,
  WS28_ERROR_SCHEMA,
  WS28_ERROR_VERSION,
  WS28_TOOLKIT_SCHEMA,
  WS28_TOOLKIT_VERSION,
  WS28_CLI_SCHEMA,
  WS28_CLI_VERSION,
  WS28_NOTICE,
  WS28_APPROVED_SCOPE,
  WS28_SCOPE,
  WS28_FIELDS,
  WS28_FIELD_LIMITS,
  WS28_LIMIT_RANGES,
  WS28_LIMIT_KEYS,
  WS28_CONSENT_KEYS,
  WS28_CONFIG_ALLOWED_KEYS,
  WS28_DEFAULT_CONFIG,
  WS28_MODES,
  WS28_STATES,
  WS28_VIEW_STATES,
  WS28_SUBMISSION_STATES,
  WS28_DELIVERY_STATES,
  WS28_LIFECYCLE_STATES,
  WS28_TURNSTILE_TOKEN_FIELD,
  WS28_SITEVERIFY_ENDPOINT,
  WS28_PROVIDERS,
  WS28_SUPPORTED_PROVIDERS,
  WS28_COPY,
  WS28_ERROR_CODES,
  WS28_INTERFACES,
  WS28_POLICY,
  WS28_DEPENDENCIES,
  WS28_CONTRACT,
  WS28_WIRING_PATCH,
  WS28_CI_INTEGRATION
} from './contract.js';

export {
  makeWs28Error,
  formatWs28Errors,
  Ws28ContactError,
  errorFromList
} from './errors.js';

export {
  describeContactProtections,
  validateContactIntegrationConfig,
  resolveContactIntegration
} from './adapter.js';

export {
  WS28_CONTACT_FIELDS,
  validateContactFields
} from './fields.js';

export {
  createContactMockStore,
  validateContactMockStore,
  simulateContactSubmission
} from './mock.js';

export {
  renderContactFragment,
  renderContactPage
} from './render.js';

export {
  verifyContactSubmission
} from './verify.js';
