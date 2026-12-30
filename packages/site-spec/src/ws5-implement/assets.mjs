// WS5 asset validation (M2 hub #313, work thread #331).
//
// Reuses the frozen WS3 asset rights/status contract while the asset pipeline
// stays disabled. Declared spec assets, remote/uploaded asset references and
// asset admission are refused; metadata records are validated without any file
// write, upload, provider call or callback. Pure ESM.

import {
  ASSET_RULES
} from '../../../../src/ws2-define/index.mjs';
import {
  ASSET_RIGHTS_CONTRACT,
  validateAssetSet,
  admitAssets,
  scanSecrets
} from '../../../../src/ws3-define/index.mjs';
import { makeError, redactSecrets, safeLabel } from './errors.mjs';

export const ASSET_VALIDATION_SCHEMA = 'launch-and-own/asset-validation';
export const ASSET_VALIDATION_VERSION = 1;

const ALLOWED_EXTENSIONS = new Set(ASSET_RULES.extensionAllowlist);
const PATH_PATTERN = new RegExp(ASSET_RULES.futurePathPattern);
const SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

export const ASSET_VALIDATION_CONTRACT = Object.freeze({
  schema: ASSET_VALIDATION_SCHEMA,
  version: ASSET_VALIDATION_VERSION,
  pipelineEnabled: false,
  status: ASSET_RULES.status,
  rules: Object.freeze([
    'The asset pipeline is disabled: declared spec.assets fields are rejected with assets_not_supported.',
    'Any /assets/... reference is refused with assets_disabled even when its content-addressed path shape is valid.',
    'Remote URLs (http/https/data/blob/javascript/file/vbscript/protocol-relative) are refused as asset references.',
    'Asset metadata records validate through WS3 validateAssetSet; admission always returns admitted: [] with assets_disabled.',
    'Validation is pure: it performs no writes, uploads, fetch or callback invocation.'
  ]),
  allowedExtensions: ASSET_RULES.extensionAllowlist,
  excludedExtensions: ASSET_RULES.excludedExtensions,
  futurePathPattern: ASSET_RULES.futurePathPattern,
  maxAssetBytes: ASSET_RULES.maxAssetBytes,
  maxAssetsPerSite: ASSET_RULES.maxAssetsPerSite,
  admissionResult: 'always refused while assets are disabled'
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateSpecAssets(spec, { path = 'spec' } = {}) {
  const errors = [];
  if (isPlainObject(spec) && Object.hasOwn(spec, 'assets')) {
    errors.push(makeError({
      code: 'assets_not_supported',
      message: 'Asset declarations are not supported: the asset pipeline is disabled pending an owner-approved asset contract.',
      path: path + '.assets',
      field: 'assets',
      page: null,
      moduleIndex: null,
      moduleId: null,
      hint: 'Remove spec.assets; generated designs use text and inline scoped CSS only.'
    }));
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validateAssetReference(reference, { path = 'asset', collectErrors = true } = {}) {
  const errors = [];
  const push = (code, message, hint = null) => {
    errors.push(makeError({
      code,
      message,
      path,
      field: 'asset',
      page: null,
      moduleIndex: null,
      moduleId: null,
      hint
    }));
  };
  if (typeof reference !== 'string' || reference.length === 0) {
    push('invalid_asset_reference', 'Asset reference must be a non-empty string');
    return Object.freeze({ ok: false, disabled: true, admitted: false, code: 'invalid_asset_reference', errors: Object.freeze(errors) });
  }
  if (reference.length > 2048) {
    push('asset_reference_too_long', 'Asset reference exceeds 2048 characters');
  }
  if (/[\s\u0000-\u001f\u007f<>"'\\]/.test(reference)) {
    push('invalid_asset_reference', 'Asset reference contains whitespace, control or forbidden characters');
  }
  if (scanSecrets(reference).length > 0) {
    push('secret_detected', 'Secret-like value rejected in asset reference');
  }
  if (ASSET_RULES.forbiddenPatterns.some(pattern => reference.toLowerCase().includes(pattern.toLowerCase()))) {
    push('forbidden_asset_pattern', 'Asset reference contains a forbidden CSS/asset pattern');
  }
  if (reference.startsWith('//')) {
    push('remote_asset_not_allowed', 'Remote or protocol-relative asset URLs are not allowed');
  } else {
    const scheme = SCHEME_PATTERN.exec(reference);
    if (scheme) {
      const name = scheme[1].toLowerCase();
      if (name === 'http' || name === 'https') {
        push('remote_asset_not_allowed', 'Remote asset URLs are not allowed; the asset pipeline is disabled');
      } else {
        push('forbidden_asset_scheme', 'Forbidden asset URL scheme: ' + safeLabel(name));
      }
    }
  }
  if (reference.startsWith('/assets/')) {
    const match = /^\/assets\/([a-f0-9]{64})\.([a-z0-9]+)$/.exec(reference);
    const extension = reference.includes('.') ? reference.slice(reference.lastIndexOf('.') + 1) : '';
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      push(
        'asset_extension_forbidden',
        'Asset extension is not allowlisted: ' + safeLabel(extension || '(none)'),
        'Allowed asset extensions are: ' + ASSET_RULES.extensionAllowlist.join(', ')
      );
    }
    if (!match || !PATH_PATTERN.test(reference)) {
      push('invalid_asset_path', 'Asset path must be content-addressed /assets/<64 hex>.<allowed extension>');
    }
    push(
      'assets_disabled',
      'Asset reference refused: the asset pipeline is disabled pending an owner-approved asset contract',
      'Remove the asset reference; generated designs may not reference uploaded or remote assets.'
    );
  } else if (!SCHEME_PATTERN.test(reference) && !reference.startsWith('//')) {
    push('invalid_asset_path', 'Asset references must use the content-addressed /assets/ path prefix');
  }
  return Object.freeze({
    ok: errors.length === 0,
    disabled: true,
    admitted: false,
    code: errors[0]?.code ?? null,
    errors: Object.freeze(errors)
  });
}

export function validateAssetMetadata(records, { path = 'assets', requireApproved = false } = {}) {
  const result = validateAssetSet(records, { path, requireApproved });
  return Object.freeze({
    ok: result.ok,
    schema: ASSET_RIGHTS_CONTRACT.schema,
    version: ASSET_RIGHTS_CONTRACT.version,
    pipelineEnabled: false,
    errors: redactSecrets(result.errors)
  });
}

export function validateAssets(records, { path = 'assets' } = {}) {
  const metadata = validateAssetSet(records, { path, requireApproved: true });
  const admission = admitAssets(records);
  const errors = [];
  const disabled = makeError({
    code: 'assets_disabled',
    message: 'Asset pipeline is disabled: no assets are admitted, uploaded or served',
    path,
    field: 'assets',
    page: null,
    moduleIndex: null,
    moduleId: null,
    hint: 'Keep assets out of generated designs until an owner-approved asset contract enables the pipeline.'
  });
  errors.push(disabled);
  for (const entry of metadata.errors) {
    if (entry.code === 'assets_disabled') continue;
    errors.push(makeError({
      code: entry.code,
      message: entry.message,
      path: entry.path,
      field: entry.path,
      page: null,
      moduleIndex: null,
      moduleId: null
    }));
  }
  return Object.freeze({
    ok: false,
    disabled: true,
    admitted: Object.freeze([]),
    admission: Object.freeze({
      ok: admission.ok,
      admitted: admission.admitted,
      errorCodes: Object.freeze(admission.errors.map(entry => entry.code))
    }),
    metadataOk: metadata.ok,
    errors: Object.freeze(errors)
  });
}
