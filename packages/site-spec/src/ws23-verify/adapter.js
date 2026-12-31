// WS23 native site-spec adapter contract behind opt-in configuration.
//
// Pure ESM. Default is disabled. The adapter descriptor is a contract for the
// later WS24-WS28 slices only; resolving it performs no provider call, export,
// publication, file write or mutation, and refuses callback-like fields
// without invoking them. Imported ZIP sources remain separate and unchanged.

import {
  WS23_ADAPTER_RESOLUTION_SCHEMA,
  WS23_ADAPTER_RESOLUTION_VERSION,
  WS23_NATIVE_ADAPTER_ALLOWED_KEYS,
  WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
  WS23_NATIVE_ADAPTER_FUTURE_SLICES,
  WS23_NATIVE_ADAPTER_SCHEMA,
  WS23_NATIVE_ADAPTER_VERSION,
  WS23_NOTICE,
  WS23_SCHEMA,
  WS23_VERSION
} from './contract.js';
import {
  checkOptions,
  containsFunction,
  freezeDeep,
  isPlainObject,
  makeError
} from './shared.js';

const ALLOWED_SOURCES = Object.freeze(['site-spec', 'imported-zip']);

function normalizeConfig(config) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (config === undefined || config === null) {
    return {
      ok: true,
      enabled: false,
      config: { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG },
      errors
    };
  }
  if (!isPlainObject(config)) {
    push('invalid_adapter_config', 'config', 'Adapter configuration must be a plain object');
    return { ok: false, enabled: false, config: null, errors };
  }
  if (containsFunction(config)) {
    push('callback_not_accepted', 'config', 'Adapter configuration must not contain callback-like values');
  }
  for (const key of Object.keys(config)) {
    if (!WS23_NATIVE_ADAPTER_ALLOWED_KEYS.includes(key)) {
      push('unknown_adapter_config_field', key, 'Unknown adapter configuration field: ' + String(key).slice(0, 80));
    }
  }
  const read = (key) => Object.hasOwn(config, key) ? config[key] : WS23_NATIVE_ADAPTER_DEFAULT_CONFIG[key];
  const schema = read('schema');
  if (schema !== WS23_NATIVE_ADAPTER_SCHEMA) {
    push('invalid_adapter_config_schema', 'schema', 'Adapter config schema must be ' + WS23_NATIVE_ADAPTER_SCHEMA);
  }
  const version = read('version');
  if (version !== WS23_NATIVE_ADAPTER_VERSION) {
    push('invalid_adapter_config_version', 'version', 'Adapter config version must be ' + WS23_NATIVE_ADAPTER_VERSION);
  }
  const enabled = read('enabled');
  if (typeof enabled !== 'boolean') {
    push('invalid_adapter_enabled', 'enabled', 'Adapter enabled flag must be a boolean');
  }
  const checkExact = (key, expected, code) => {
    const value = read(key);
    if (value !== expected) push(code, key, key + ' must be ' + JSON.stringify(expected));
  };
  checkExact('adapter', 'native-site-spec', 'invalid_adapter_identity');
  checkExact('source', 'site-spec', 'imported_zip_separate');
  checkExact('importedZip', 'separate-unchanged', 'invalid_imported_zip_boundary');
  checkExact('allowImportedZipConversion', false, 'imported_zip_conversion_refused');
  checkExact('publication', 'existing-github-cloudflare', 'invalid_publication_boundary');
  checkExact('preview', 'exact-offline', 'invalid_preview_boundary');
  if (errors.length > 0) return { ok: false, enabled: false, config: null, errors };
  return {
    ok: true,
    enabled,
    config: {
      schema,
      version,
      enabled,
      adapter: 'native-site-spec',
      source: 'site-spec',
      importedZip: 'separate-unchanged',
      allowImportedZipConversion: false,
      publication: 'existing-github-cloudflare',
      preview: 'exact-offline'
    },
    errors
  };
}

export function validateNativeSiteSpecAdapterConfig(config) {
  const result = normalizeConfig(config);
  return freezeDeep({
    schema: WS23_NATIVE_ADAPTER_SCHEMA,
    version: WS23_NATIVE_ADAPTER_VERSION,
    ok: result.ok,
    enabled: result.ok ? result.enabled : false,
    defaultDisabled: !(result.ok && result.enabled === true),
    optInRequired: true,
    config: result.ok ? result.config : null,
    errors: result.errors
  });
}

export function resolveNativeSiteSpecAdapter(options) {
  const opts = checkOptions(options, 'resolveNativeSiteSpecAdapter', ['config', 'source']);
  const source = opts.source === undefined ? 'site-spec' : opts.source;
  const errors = [];
  if (typeof source !== 'string' || !ALLOWED_SOURCES.includes(source)) {
    errors.push(makeError({
      code: 'unknown_adapter_source',
      path: 'source',
      message: 'Adapter source must be "site-spec" or "imported-zip"'
    }));
  } else if (source === 'imported-zip') {
    errors.push(makeError({
      code: 'imported_zip_separate',
      path: 'source',
      message: 'Imported ZIP remains on its existing separate path and is never converted or adapted by the native site-spec adapter'
    }));
  }
  const configResult = normalizeConfig(opts.config);
  errors.push(...configResult.errors);
  if (errors.length > 0) {
    return freezeDeep({
      schema: WS23_ADAPTER_RESOLUTION_SCHEMA,
      version: WS23_ADAPTER_RESOLUTION_VERSION,
      notice: WS23_NOTICE,
      ok: false,
      active: false,
      status: 'refused',
      source: typeof source === 'string' ? source : null,
      productionWired: false,
      defaultDisabled: true,
      importedZipSeparate: true,
      adapter: null,
      config: null,
      errors
    });
  }
  const base = {
    schema: WS23_ADAPTER_RESOLUTION_SCHEMA,
    version: WS23_ADAPTER_RESOLUTION_VERSION,
    notice: WS23_NOTICE,
    ok: true,
    source,
    productionWired: false,
    defaultDisabled: true,
    importedZipSeparate: true,
    importedZipConversionAllowed: false,
    config: configResult.config,
    errors: []
  };
  if (configResult.enabled !== true) {
    return freezeDeep({
      ...base,
      active: false,
      status: 'disabled',
      reason: 'opt-in-required',
      adapter: null
    });
  }
  return freezeDeep({
    ...base,
    active: true,
    status: 'enabled-opt-in',
    reason: 'explicit-opt-in-config',
    adapter: {
      id: 'native-site-spec',
      contractSchema: WS23_SCHEMA,
      contractVersion: WS23_VERSION,
      implemented: false,
      productionWired: false,
      source: 'site-spec',
      entryPoint: 'packages/site-spec/src/ws23-verify/adapter.js',
      importedZip: 'separate-unchanged',
      importedZipConversionAllowed: false,
      publication: 'existing-github-cloudflare',
      preview: 'exact-offline',
      planDigestBoundary: 'pipeline/plan-customer.mjs + onboarding/launch-jobs.mjs',
      publicationBoundary: 'pipeline/provision-site.mjs + pipeline/verify-site.mjs + pipeline/launch-site.mjs',
      providerCalls: [],
      exportWrites: [],
      mutationCallbacks: [],
      futureSlices: WS23_NATIVE_ADAPTER_FUTURE_SLICES.map(entry => ({ ...entry }))
    }
  });
}
