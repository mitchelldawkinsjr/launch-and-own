// WS5 version compatibility (M2 hub #313, work thread #331).
//
// Explicit version dispatch for site specs (v1 legacy passthrough, v2 typed
// design spec, anything else refused), plus compatibility checks for contract,
// typed-schema, registry, module and validator versions. Pure ESM.

import {
  classifySiteSpecVersion,
  SiteSpecVersionError,
  LEGACY_SITE_SPEC_VERSION,
  CURRENT_SITE_SPEC_VERSION
} from '../../../../src/ws2-define/index.mjs';
import { makeError, describeValue } from './errors.mjs';

export const VERSION_COMPATIBILITY_SCHEMA = 'launch-and-own/version-compatibility';
export const VERSION_COMPATIBILITY_VERSION = 1;

export const VALIDATOR_VERSION = 1;
export const CONTRACT_VERSION = 1;
export const SCHEMA_VERSION = 1;
export const REGISTRY_VERSION = 1;
export const MODULE_VERSION = 1;

export const SUPPORTED_VALIDATOR_VERSIONS = Object.freeze([1]);
export const SUPPORTED_CONTRACT_VERSIONS = Object.freeze([1]);
export const SUPPORTED_SCHEMA_VERSIONS = Object.freeze([1]);
export const SUPPORTED_REGISTRY_VERSIONS = Object.freeze([1]);
export const SUPPORTED_MODULE_VERSIONS = Object.freeze([1]);
export const SUPPORTED_SPEC_VERSIONS = Object.freeze({
  1: 'legacy-passthrough',
  2: 'typed-validated'
});

export const VERSION_COMPATIBILITY = Object.freeze({
  schema: VERSION_COMPATIBILITY_SCHEMA,
  version: VERSION_COMPATIBILITY_VERSION,
  validatorVersions: SUPPORTED_VALIDATOR_VERSIONS,
  contractVersions: SUPPORTED_CONTRACT_VERSIONS,
  schemaVersions: SUPPORTED_SCHEMA_VERSIONS,
  registryVersions: SUPPORTED_REGISTRY_VERSIONS,
  moduleVersions: SUPPORTED_MODULE_VERSIONS,
  specVersions: Object.freeze([
    Object.freeze({
      version: LEGACY_SITE_SPEC_VERSION,
      mode: 'legacy-passthrough',
      validation: 'Dispatches unchanged to site/render-site.mjs; never silently upgraded.',
      renderer: 'site/render-site.mjs'
    }),
    Object.freeze({
      version: CURRENT_SITE_SPEC_VERSION,
      mode: 'typed-validated',
      validation: 'Typed registry/schema/props/routes/links/assets/instance validation.',
      renderer: 'registered module composition (WS6+)'
    })
  ]),
  policies: Object.freeze([
    'Missing version or version:1 classifies as legacy v1 and is not typed-validated or upgraded.',
    'Explicit version:2 is typed-validated against the supplied module registry.',
    'Any other version value is refused with unsupported_site_spec_version.',
    'Module and registry contract/schema/module versions must match a supported version.'
  ])
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function classifyRequestedVersion(input) {
  if (!isPlainObject(input)) {
    const validationError = makeError({
      code: 'invalid_site_spec',
      message: 'Site spec must be an object before a version can be classified.',
      path: '',
      field: null
    });
    return Object.freeze({
      ok: false,
      version: null,
      mode: 'invalid',
      legacy: false,
      compatible: false,
      errors: Object.freeze([validationError])
    });
  }
  try {
    const classification = classifySiteSpecVersion(input);
    if (classification.version === LEGACY_SITE_SPEC_VERSION) {
      return Object.freeze({
        ok: true,
        version: LEGACY_SITE_SPEC_VERSION,
        mode: 'legacy-passthrough',
        legacy: true,
        explicit: classification.explicit,
        renderer: classification.renderer,
        bundleRenderer: classification.bundleRenderer,
        compatible: true,
        errors: Object.freeze([])
      });
    }
    return Object.freeze({
      ok: true,
      version: CURRENT_SITE_SPEC_VERSION,
      mode: 'typed-validated',
      legacy: false,
      explicit: true,
      renderer: 'registered module composition (WS6+)',
      bundleRenderer: null,
      compatible: true,
      errors: Object.freeze([])
    });
  } catch (error) {
    if (!(error instanceof SiteSpecVersionError)) throw error;
    const shown = Object.hasOwn(input, 'version') ? describeValue(input.version) : 'missing';
    const validationError = makeError({
      code: 'unsupported_site_spec_version',
      message:
        'Unsupported site spec version ' + shown +
        '. Supported versions are 1 (legacy passthrough) and 2 (typed design spec).',
      path: 'version',
      field: 'version',
      hint: 'Set version: 2 explicitly for the typed design spec, or omit version for the unchanged legacy v1 renderer.'
    });
    return Object.freeze({
      ok: false,
      version: null,
      mode: 'unsupported',
      legacy: false,
      compatible: false,
      errors: Object.freeze([validationError])
    });
  }
}

export function checkVersionCompatibility(input = {}) {
  if (!isPlainObject(input)) {
    throw new TypeError('checkVersionCompatibility expects an options object');
  }
  const allowed = [
    'specVersion',
    'contractVersion',
    'schemaVersion',
    'registryVersion',
    'validatorVersion',
    'moduleVersion'
  ];
  const errors = [];
  const push = (code, field, message) => {
    errors.push(makeError({
      code,
      message,
      path: field,
      field,
      page: null,
      moduleIndex: null,
      moduleId: null
    }));
  };
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) {
      push('unknown_compatibility_field', key, 'Unknown version compatibility field: ' + describeValue(key));
    }
  }
  const specVersion = input.specVersion ?? CURRENT_SITE_SPEC_VERSION;
  const contractVersion = input.contractVersion ?? CONTRACT_VERSION;
  const schemaVersion = input.schemaVersion ?? SCHEMA_VERSION;
  const registryVersion = input.registryVersion ?? REGISTRY_VERSION;
  const validatorVersion = input.validatorVersion ?? VALIDATOR_VERSION;
  const moduleVersion = input.moduleVersion ?? MODULE_VERSION;

  if (!Object.hasOwn(SUPPORTED_SPEC_VERSIONS, specVersion) || typeof specVersion !== 'number') {
    push(
      'spec_version_unsupported',
      'specVersion',
      'Site spec version ' + describeValue(specVersion) + ' is not supported (supported: 1, 2).'
    );
  }
  if (!SUPPORTED_CONTRACT_VERSIONS.includes(contractVersion)) {
    push(
      'contract_version_unsupported',
      'contractVersion',
      'Contract version ' + describeValue(contractVersion) + ' is not supported (supported: ' +
        SUPPORTED_CONTRACT_VERSIONS.join(', ') + ').'
    );
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(schemaVersion)) {
    push(
      'schema_version_unsupported',
      'schemaVersion',
      'Typed schema version ' + describeValue(schemaVersion) + ' is not supported (supported: ' +
        SUPPORTED_SCHEMA_VERSIONS.join(', ') + ').'
    );
  }
  if (!SUPPORTED_REGISTRY_VERSIONS.includes(registryVersion)) {
    push(
      'registry_version_unsupported',
      'registryVersion',
      'Registry version ' + describeValue(registryVersion) + ' is not supported (supported: ' +
        SUPPORTED_REGISTRY_VERSIONS.join(', ') + ').'
    );
  }
  if (!SUPPORTED_VALIDATOR_VERSIONS.includes(validatorVersion)) {
    push(
      'validator_version_unsupported',
      'validatorVersion',
      'Validator version ' + describeValue(validatorVersion) + ' is not supported (supported: ' +
        SUPPORTED_VALIDATOR_VERSIONS.join(', ') + ').'
    );
  }
  if (!SUPPORTED_MODULE_VERSIONS.includes(moduleVersion)) {
    push(
      'module_version_unsupported',
      'moduleVersion',
      'Module version ' + describeValue(moduleVersion) + ' is not supported (supported: ' +
        SUPPORTED_MODULE_VERSIONS.join(', ') + ').'
    );
  }
  return Object.freeze({
    schema: VERSION_COMPATIBILITY_SCHEMA,
    version: VERSION_COMPATIBILITY_VERSION,
    ok: errors.length === 0,
    compatible: errors.length === 0,
    supported: Object.freeze({
      specVersions: Object.freeze(Object.keys(SUPPORTED_SPEC_VERSIONS).map(Number)),
      contractVersions: SUPPORTED_CONTRACT_VERSIONS,
      schemaVersions: SUPPORTED_SCHEMA_VERSIONS,
      registryVersions: SUPPORTED_REGISTRY_VERSIONS,
      validatorVersions: SUPPORTED_VALIDATOR_VERSIONS,
      moduleVersions: SUPPORTED_MODULE_VERSIONS
    }),
    errors: Object.freeze(errors)
  });
}
