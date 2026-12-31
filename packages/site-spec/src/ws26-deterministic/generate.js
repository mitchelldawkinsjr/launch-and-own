// WS26 deterministic generation and exact preview from approved modular output.
//
// Pure ESM core (no Node built-ins, filesystem writes or network calls). It
// consumes WS25 approved modular output, runs the existing WS24 review/export
// gate and reuses the existing WS6 static composition exporter (composeSite).
// The returned preview is frozen in memory; writing to disk belongs to
// ./exporter.js and approved exports go through WS24 exportApproved().

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { utf8ByteLength } from '../../../../src/ws3-define/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  validateRoutes
} from '../ws5-implement/index.mjs';
import { composeSite } from '../ws6-implement/index.mjs';
import {
  canonicalJson,
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import { review, exportApproved } from '../ws24-security/index.js';
import {
  WS25_APPROVED_SCOPE,
  WS25_ADAPTER_SCHEMA,
  WS25_ADAPTER_VERSION,
  adaptBriefToSiteSpec
} from '../ws25-approved/index.js';
import {
  WS26_APPROVED_OUTPUT_POLICY,
  WS26_APPROVED_SCOPE,
  WS26_LIMITS,
  WS26_NOTICE,
  WS26_PREVIEW_SCHEMA,
  WS26_PREVIEW_VERSION,
  WS26_VERIFICATION_SCHEMA,
  WS26_VERIFICATION_VERSION
} from './contract.js';
import {
  errorFromList,
  formatWs26Errors,
  makeWs26Error,
  Ws26Error
} from './errors.js';
import {
  buildExactBuildManifest,
  contentDigest,
  fileManifest,
  manifestDigest as digestManifest,
  manifestJsonBytes,
  isSha256Hex
} from './manifest.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const GENERATE_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson']);
const VERIFY_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'manifest']);
const EXPORT_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'sink']);
const BRIEF_KEYS = Object.freeze(['host', 'brief', 'useAi', 'env']);

const APPROVED_OUTPUT_KEYS = Object.freeze([
  'schema', 'version', 'notice', 'ok', 'adapter', 'approvedScope', 'source',
  'importedZipSeparate', 'mode', 'aiRequested', 'aiUsed', 'preset',
  'colorMode', 'density', 'layout', 'spec', 'specJson', 'specDigest',
  'validation', 'errors'
]);

const HOST_KEYS = Object.freeze([
  'session', 'site', 'config', 'approval', 'report', 'decision'
]);

// Exact-preview verification treats a missing or stripped WS26 evidence field
// as a refusal rather than silently skipping it. The raw WS24 review preview
// (plan/digest/files only, no signal key) stays verifiable for compatibility.
const WS26_PREVIEW_SIGNAL_KEYS = Object.freeze([
  'schema', 'version', 'approvedScope', 'adapter', 'source', 'importedZipSeparate',
  'previewOnly', 'approvalRecorded', 'publication', 'ownerApprovalRequired',
  'specJson', 'manifest', 'manifestDigest', 'previewManifestBytes', 'contentHash',
  'buildHash', 'routes', 'routePlan', 'assets', 'seo', 'identityDigest',
  'planDigest', 'specDigest'
]);
const WS26_PREVIEW_REQUIRED_KEYS = Object.freeze([
  'schema', 'version', 'ok', 'approvedScope', 'adapter', 'source', 'importedZipSeparate',
  'previewOnly', 'approvalRecorded', 'publication', 'ownerApprovalRequired', 'specDigest',
  'specJson', 'planDigest', 'digest', 'plan', 'identityDigest', 'manifest', 'manifestDigest',
  'previewManifestBytes', 'contentHash', 'buildHash', 'routes', 'routePlan', 'assets',
  'files', 'seo', 'errors'
]);

function readOptions(options, allowedKeys, label = 'WS26') {
  if (!isPlainObject(options)) {
    throw new Ws26Error('invalid_options', label + ' options must be a plain object');
  }
  for (const key of Object.keys(options)) {
    if (FORBIDDEN_KEYS.has(key) || !allowedKeys.includes(key)) {
      throw new Ws26Error('unknown_option', 'Unknown ' + label + ' option');
    }
  }
  return options;
}

function rejectCallbacksInOptions(options, allowedFunctionKeys = []) {
  const inspectable = {};
  for (const [key, value] of Object.entries(options)) {
    if (!allowedFunctionKeys.includes(key)) inspectable[key] = value;
  }
  if (containsFunction(inspectable)) {
    throw new Ws26Error('callback_not_accepted',
      'Structured data only; callback-like values are not accepted');
  }
}

function parseSpecJsonObject(specJson, path = 'specJson') {
  if (typeof specJson !== 'string' || specJson.length === 0) {
    throw new Ws26Error('invalid_approved_output', 'Approved modular output must include a canonical spec JSON string', [
      makeWs26Error({ code: 'invalid_approved_output', path, message: 'Spec JSON string is required' })
    ]);
  }
  if (utf8ByteLength(specJson) > WS26_LIMITS.maxSpecBytes) {
    throw new Ws26Error('invalid_approved_output', 'Approved modular spec JSON exceeds the 64 KiB limit', [
      makeWs26Error({ code: 'invalid_approved_output', path, message: 'Spec JSON exceeds the size limit' })
    ]);
  }
  let parsed;
  try {
    parsed = JSON.parse(specJson);
  } catch {
    throw new Ws26Error('invalid_approved_output', 'Approved modular spec JSON could not be parsed', [
      makeWs26Error({ code: 'invalid_approved_output', path, message: 'Spec JSON could not be parsed' })
    ]);
  }
  if (!isPlainObject(parsed)) {
    throw new Ws26Error('invalid_approved_output', 'Approved modular spec must be a JSON object', [
      makeWs26Error({ code: 'invalid_approved_output', path, message: 'Spec must be a JSON object' })
    ]);
  }
  return parsed;
}

function invalidOutput(message, path = 'approvedOutput') {
  return new Ws26Error('invalid_approved_output', message, [
    makeWs26Error({ code: 'invalid_approved_output', path, message })
  ]);
}

export function normalizeApprovedModularOutput({ approvedOutput, specJson } = {}) {
  const hasOutput = approvedOutput !== undefined;
  const hasSpec = specJson !== undefined;
  if (!hasOutput && !hasSpec) {
    throw invalidOutput('Approved WS25 modular output or an explicit validated spec JSON is required');
  }
  let normalized = null;

  if (hasOutput) {
    if (!isPlainObject(approvedOutput)) throw invalidOutput('Approved modular output must be a plain object');
    if (containsFunction(approvedOutput)) {
      throw new Ws26Error('callback_not_accepted', 'Approved modular output must contain structured data only');
    }
    for (const key of Object.keys(approvedOutput)) {
      if (FORBIDDEN_KEYS.has(key) || !APPROVED_OUTPUT_KEYS.includes(key)) {
        throw invalidOutput('Unknown field in approved modular output');
      }
    }
    if (approvedOutput.schema !== WS25_ADAPTER_SCHEMA ||
      approvedOutput.version !== WS25_ADAPTER_VERSION ||
      approvedOutput.ok !== true ||
      approvedOutput.adapter !== 'native-site-spec' ||
      approvedOutput.approvedScope !== WS26_APPROVED_SCOPE ||
      approvedOutput.approvedScope !== WS25_APPROVED_SCOPE ||
      approvedOutput.source !== WS26_APPROVED_OUTPUT_POLICY.requiresSource ||
      approvedOutput.importedZipSeparate !== true) {
      throw invalidOutput('Approved modular output does not match the WS25/WS24 approved scope');
    }
    if (Array.isArray(approvedOutput.errors) && approvedOutput.errors.length > 0) {
      throw invalidOutput('Approved modular output must not contain errors');
    }
    const validation = approvedOutput.validation;
    if (!isPlainObject(validation) || validation.ok !== true ||
      validation.registryId !== WS26_APPROVED_OUTPUT_POLICY.requiresRegistry ||
      validation.registryDigest !== DEFAULT_MODULE_REGISTRY.digest ||
      validation.specVersion !== 2 || validation.mode !== 'typed-validated') {
      throw invalidOutput('Approved modular output is not bound to the reviewed default registry');
    }
    const parsed = parseSpecJsonObject(approvedOutput.specJson);
    const canonical = canonicalJson(parsed);
    const digest = sha256Hex(canonical);
    if (parsed.version !== 2 || !isPlainObject(approvedOutput.spec) ||
      canonicalJson(approvedOutput.spec) !== canonical ||
      approvedOutput.specDigest !== digest ||
      !isSha256Hex(approvedOutput.specDigest)) {
      throw invalidOutput('Approved modular spec and specDigest do not match');
    }
    const layout = parsed.layout ?? 'single-page';
    if (approvedOutput.preset !== parsed.preset ||
      approvedOutput.colorMode !== parsed.colorMode ||
      approvedOutput.density !== parsed.density ||
      approvedOutput.layout !== layout) {
      throw invalidOutput('Approved modular output metadata does not match its spec');
    }
    normalized = {
      specJson: canonical,
      spec: parsed,
      specDigest: digest,
      adapter: 'native-site-spec',
      source: 'site-spec',
      approvedScope: WS26_APPROVED_SCOPE,
      importedZipSeparate: true,
      preset: parsed.preset,
      colorMode: parsed.colorMode,
      density: parsed.density,
      layout,
      hasApprovedResult: true
    };
  }

  if (hasSpec) {
    if (containsFunction(specJson)) {
      throw new Ws26Error('callback_not_accepted', 'Spec JSON must contain structured data only');
    }
    const parsed = parseSpecJsonObject(specJson, 'specJson');
    if (parsed.version !== 2) {
      throw new Ws26Error('invalid_approved_output', 'Only typed version 2 modular specs are accepted', [
        makeWs26Error({ code: 'invalid_approved_output', path: 'specJson', message: 'Spec version must be 2' })
      ]);
    }
    const canonical = canonicalJson(parsed);
    const digest = sha256Hex(canonical);
    if (normalized && normalized.specJson !== canonical) {
      throw new Ws26Error('approved_output_mismatch',
        'Provided spec JSON does not match the approved WS25 output');
    }
    if (!normalized) {
      normalized = {
        specJson: canonical,
        spec: parsed,
        specDigest: digest,
        adapter: 'native-site-spec',
        source: 'site-spec',
        approvedScope: WS26_APPROVED_SCOPE,
        importedZipSeparate: true,
        preset: parsed.preset,
        colorMode: parsed.colorMode,
        density: parsed.density,
        layout: parsed.layout ?? 'single-page',
        hasApprovedResult: false
      };
    }
  }

  return freezeDeep(normalized);
}

function validateHostObject(host, { allowFunctions = false } = {}) {
  if (host === undefined || host === null) {
    throw new Ws26Error('host_required', 'A trusted host context is required', [
      makeWs26Error({ code: 'host_required', path: 'host', message: 'Host context is required' })
    ]);
  }
  if (!isPlainObject(host)) {
    throw new Ws26Error('invalid_host', 'Host context must be a plain object', [
      makeWs26Error({ code: 'invalid_host', path: 'host', message: 'Host context must be an object' })
    ]);
  }
  if (!allowFunctions && containsFunction(host)) {
    throw new Ws26Error('callback_not_accepted', 'Host context must contain structured data only');
  }
  for (const key of Object.keys(host)) {
    if (!HOST_KEYS.includes(key)) {
      throw new Ws26Error('invalid_host', 'Host context contains an unsupported field', [
        makeWs26Error({ code: 'invalid_host', path: 'host', message: 'Unsupported host context field' })
      ]);
    }
  }
  return host;
}

function wrapGateError(error) {
  if (error instanceof Ws26Error) return error;
  const code = typeof error?.message === 'string' && error.message.length > 0 && error.message.length <= 120
    ? error.message
    : 'ws24_gate_failed';
  const message = typeof error?.message === 'string' && error.message.length > 0
    ? error.message
    : 'Existing WS24 gate refused the operation';
  return new Ws26Error(code, message, [makeWs26Error({ code, message })]);
}

function runReview(host, specJson) {
  try {
    return review(host, specJson);
  } catch (error) {
    throw wrapGateError(error);
  }
}

function verifyPreviewShape({ preview, spec }) {
  if (!isPlainObject(preview) || !isPlainObject(preview.plan) ||
    !Array.isArray(preview.files) || typeof preview.digest !== 'string') {
    throw new Ws26Error('preview_mismatch', 'Existing WS24 review returned an unexpected preview shape', [
      makeWs26Error({ code: 'preview_mismatch', path: 'preview', message: 'Unexpected preview shape' })
    ]);
  }
  if (!Array.isArray(preview.plan.manifest) ||
    canonicalJson(preview.plan.manifest) !== canonicalJson(fileManifest(preview.files))) {
    throw new Ws26Error('preview_mismatch', 'Existing WS24 preview manifest does not match its exact files', [
      makeWs26Error({ code: 'preview_mismatch', path: 'preview.plan.manifest', message: 'Preview manifest mismatch' })
    ]);
  }
  for (let index = 0; index < preview.files.length; index += 1) {
    const reviewed = preview.files[index];
    if (!isPlainObject(reviewed) || typeof reviewed.content !== 'string' ||
      sha256Hex(reviewed.content) !== reviewed.sha256 ||
      utf8ByteLength(reviewed.content) !== reviewed.bytes) {
      throw new Ws26Error('preview_mismatch', 'Existing WS24 preview file hash or byte count does not match its content', [
        makeWs26Error({ code: 'preview_mismatch', path: 'preview.files[' + index + ']', message: 'Preview file mismatch' })
      ]);
    }
  }
  if (preview.plan.specHash !== sha256Hex(canonicalJson(spec))) {
    throw new Ws26Error('preview_mismatch', 'Preview plan does not bind the exact approved spec', [
      makeWs26Error({ code: 'preview_mismatch', path: 'preview.plan.specHash', message: 'Preview spec hash mismatch' })
    ]);
  }
}

function verifyPreviewMatchesComposition({ preview, bundle, spec }) {
  verifyPreviewShape({ preview, spec });
  if (!Array.isArray(bundle.files) || bundle.files.length !== preview.files.length) {
    throw new Ws26Error('preview_mismatch', 'Existing WS6 exporter output does not match the reviewed preview', [
      makeWs26Error({ code: 'preview_mismatch', path: 'files', message: 'Preview file count mismatch' })
    ]);
  }
  for (let index = 0; index < preview.files.length; index += 1) {
    const reviewed = preview.files[index];
    const exported = bundle.files[index];
    if (!isPlainObject(reviewed) || !isPlainObject(exported) ||
      reviewed.path !== exported.path ||
      reviewed.localPath !== exported.localPath ||
      reviewed.sha256 !== exported.sha256 ||
      reviewed.bytes !== exported.bytes ||
      reviewed.content !== exported.content ||
      sha256Hex(exported.content) !== exported.sha256 ||
      utf8ByteLength(exported.content) !== exported.bytes) {
      throw new Ws26Error('preview_mismatch', 'Existing WS6 exporter bytes do not match the reviewed preview', [
        makeWs26Error({ code: 'preview_mismatch', path: 'files[' + index + ']', message: 'Preview byte mismatch' })
      ]);
    }
  }
}

export function generateExactPreview(options = {}) {
  const opts = readOptions(options, GENERATE_KEYS, 'generateExactPreview');
  rejectCallbacksInOptions(opts);
  const host = validateHostObject(opts.host);
  const normalized = normalizeApprovedModularOutput({
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson
  });

  const preview = runReview(host, normalized.specJson);
  verifyPreviewShape({ preview, spec: normalized.spec });

  const site = host.site;
  const identity = {
    tenantId: site.tenantId,
    ownerId: site.ownerId,
    siteId: site.id,
    revision: site.revision
  };
  const identityDigest = sha256Hex(canonicalJson(identity));
  const scopeKey = 'site:' + identityDigest;
  if (preview.plan.scope !== WS26_APPROVED_SCOPE ||
    preview.plan.tenantId !== identity.tenantId ||
    preview.plan.ownerId !== identity.ownerId ||
    preview.plan.siteId !== identity.siteId ||
    preview.plan.revision !== identity.revision ||
    preview.plan.specHash !== normalized.specDigest) {
    throw new Ws26Error('preview_mismatch', 'Existing WS24 preview identity does not match the trusted host', [
      makeWs26Error({ code: 'preview_mismatch', path: 'preview.plan', message: 'Preview identity mismatch' })
    ]);
  }

  const routeCheck = validateRoutes(normalized.spec.layout ?? 'single-page');
  if (!routeCheck.ok) {
    const first = routeCheck.errors[0];
    throw new Ws26Error('manifest_invalid', 'Route plan validation failed: ' + (first?.code ?? 'route_error'), [
      makeWs26Error({
        code: first?.code ?? 'route_error',
        path: 'routes',
        message: 'Route plan validation failed'
      })
    ]);
  }

  let bundle;
  try {
    bundle = composeSite(normalized.spec, {
      registry: DEFAULT_MODULE_REGISTRY,
      scopeKey
    });
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
      ? error.code
      : 'composition_failed';
    throw new Ws26Error(code, 'Existing WS6 static composition failed', [
      makeWs26Error({ code, path: 'approvedOutput', message: 'Existing WS6 static composition failed' })
    ]);
  }
  verifyPreviewMatchesComposition({ preview, bundle, spec: normalized.spec });

  const manifest = buildExactBuildManifest({
    approvedOutput: normalized,
    preview,
    bundle,
    spec: normalized.spec,
    scopeKey,
    identityDigest,
    routePlan: routeCheck.plan
  });
  const manifestDigest = digestManifest(manifest);
  const previewManifestBytes = manifestJsonBytes(manifest);

  return freezeDeep({
    schema: WS26_PREVIEW_SCHEMA,
    version: WS26_PREVIEW_VERSION,
    ok: true,
    notice: WS26_NOTICE,
    approvedScope: WS26_APPROVED_SCOPE,
    adapter: normalized.adapter,
    source: normalized.source,
    importedZipSeparate: true,
    previewOnly: true,
    approvalRecorded: false,
    publication: false,
    ownerApprovalRequired: true,
    specDigest: normalized.specDigest,
    specJson: normalized.specJson,
    planDigest: preview.digest,
    digest: preview.digest,
    plan: preview.plan,
    identityDigest,
    manifest,
    manifestDigest,
    previewManifestBytes,
    contentHash: manifest.contentHash,
    buildHash: manifest.buildHash,
    routes: manifest.routes,
    routePlan: manifest.routePlan,
    assets: manifest.assets,
    files: preview.files,
    seo: manifest.seo,
    errors: []
  });
}

export async function generateBriefExactPreview(brief, options = {}) {
  const opts = readOptions(options, BRIEF_KEYS, 'generateBriefExactPreview');
  // env may legitimately carry the existing provider binding (env.AI.run) and
  // is passed only to the existing WS25 adapter; everything else is data.
  rejectCallbacksInOptions(opts, ['env']);
  const host = validateHostObject(opts.host);
  const inputBrief = brief !== undefined ? brief : opts.brief;
  const adapted = await adaptBriefToSiteSpec(inputBrief, {
    config: host.config,
    useAi: opts.useAi,
    env: opts.env
  });
  return generateExactPreview({ host, approvedOutput: adapted });
}

function pushVerificationError(errors, code, path, message) {
  if (errors.some(entry => entry.code === code && entry.path === path)) return;
  errors.push(makeWs26Error({ code, path, message }));
}

function filesExactlyEqual(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (!isPlainObject(a) || !isPlainObject(b) ||
      a.path !== b.path || a.localPath !== b.localPath ||
      a.sha256 !== b.sha256 || a.bytes !== b.bytes ||
      a.content !== b.content) return false;
  }
  return true;
}

export function verifyExactPreview(options = {}) {
  const opts = readOptions(options, VERIFY_KEYS, 'verifyExactPreview');
  rejectCallbacksInOptions(opts);
  const host = validateHostObject(opts.host);
  if (!isPlainObject(opts.preview) || containsFunction(opts.preview)) {
    throw new Ws26Error('invalid_options', 'preview must be a structured preview object', [
      makeWs26Error({ code: 'invalid_options', path: 'preview', message: 'Preview object is required' })
    ]);
  }
  if (opts.manifest !== undefined && (!isPlainObject(opts.manifest) || containsFunction(opts.manifest))) {
    throw new Ws26Error('invalid_options', 'manifest must be a structured manifest object', [
      makeWs26Error({ code: 'invalid_options', path: 'manifest', message: 'Manifest must be an object' })
    ]);
  }
  const preview = opts.preview;
  const fallbackSpecJson = opts.approvedOutput === undefined && opts.specJson === undefined &&
    typeof preview.specJson === 'string'
    ? preview.specJson
    : undefined;
  const fresh = generateExactPreview({
    host,
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson ?? fallbackSpecJson
  });
  const errors = [];

  const claimsWs26Preview = WS26_PREVIEW_SIGNAL_KEYS.some(key => Object.hasOwn(preview, key));
  if (claimsWs26Preview) {
    const requiredMeta = {
      schema: WS26_PREVIEW_SCHEMA,
      version: WS26_PREVIEW_VERSION,
      ok: true,
      approvedScope: fresh.approvedScope,
      adapter: fresh.adapter,
      source: fresh.source,
      importedZipSeparate: true,
      previewOnly: true,
      approvalRecorded: false,
      publication: false,
      ownerApprovalRequired: true
    };
    for (const key of WS26_PREVIEW_REQUIRED_KEYS) {
      if (!Object.hasOwn(preview, key) || preview[key] === undefined) {
        pushVerificationError(errors, 'stale_preview', 'preview.' + key,
          'Preview is missing required exact-preview evidence');
      }
    }
    for (const [key, expected] of Object.entries(requiredMeta)) {
      if (Object.hasOwn(preview, key) && preview[key] !== undefined && preview[key] !== expected) {
        pushVerificationError(errors, 'preview_mismatch', 'preview.' + key,
          'Preview metadata does not match deterministic output');
      }
    }
    if (Object.hasOwn(preview, 'errors') && preview.errors !== undefined &&
      (!Array.isArray(preview.errors) || preview.errors.length > 0)) {
      pushVerificationError(errors, 'preview_mismatch', 'preview.errors',
        'Preview must not carry substituted error evidence');
    }
    if (Object.hasOwn(preview, 'specJson') && preview.specJson !== undefined &&
      preview.specJson !== fresh.specJson) {
      pushVerificationError(errors, 'stale_preview', 'preview.specJson',
        'Preview spec JSON is stale or substituted');
    }
    if (Object.hasOwn(preview, 'identityDigest') && preview.identityDigest !== undefined &&
      preview.identityDigest !== fresh.identityDigest) {
      pushVerificationError(errors, 'stale_preview', 'preview.identityDigest',
        'Preview identity digest is stale or substituted');
    }
  }

  if (preview.digest !== fresh.digest) {
    pushVerificationError(errors, 'stale_preview', 'preview.digest', 'Preview digest is stale or substituted');
  }
  if (!isPlainObject(preview.plan) ||
    canonicalJson(preview.plan) !== canonicalJson(fresh.plan)) {
    pushVerificationError(errors, 'stale_preview', 'preview.plan', 'Preview plan is stale or substituted');
  }
  if (!filesExactlyEqual(preview.files, fresh.files)) {
    pushVerificationError(errors, 'preview_content_mismatch', 'preview.files', 'Preview files do not match deterministic output bytes');
  } else {
    for (let index = 0; index < preview.files.length; index += 1) {
      const file = preview.files[index];
      if (sha256Hex(file.content) !== file.sha256 ||
        utf8ByteLength(file.content) !== file.bytes) {
        pushVerificationError(errors, 'artifact_mismatch', 'preview.files[' + index + ']', 'Preview file hash or byte count does not match its content');
      }
    }
  }

  if (opts.manifest !== undefined) {
    if (canonicalJson(opts.manifest) !== canonicalJson(fresh.manifest)) {
      pushVerificationError(errors, 'manifest_mismatch', 'manifest', 'Manifest does not match deterministic build output');
    }
  }
  if (preview.manifest !== undefined) {
    if (!isPlainObject(preview.manifest) ||
      canonicalJson(preview.manifest) !== canonicalJson(fresh.manifest)) {
      pushVerificationError(errors, 'manifest_mismatch', 'preview.manifest', 'Preview manifest does not match deterministic build output');
    }
  }
  if (preview.manifestDigest !== undefined && preview.manifestDigest !== fresh.manifestDigest) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.manifestDigest', 'Preview manifest digest is stale or substituted');
  }
  if (preview.previewManifestBytes !== undefined &&
    preview.previewManifestBytes !== fresh.previewManifestBytes) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.previewManifestBytes', 'Preview manifest bytes are stale or substituted');
  }
  if (preview.contentHash !== undefined && preview.contentHash !== fresh.contentHash) {
    pushVerificationError(errors, 'preview_content_mismatch', 'preview.contentHash', 'Preview content hash is stale or substituted');
  }
  if (preview.buildHash !== undefined && preview.buildHash !== fresh.buildHash) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.buildHash', 'Preview build hash is stale or substituted');
  }
  if (preview.routes !== undefined && canonicalJson(preview.routes) !== canonicalJson(fresh.routes)) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.routes', 'Preview routes do not match deterministic output');
  }
  if (preview.routePlan !== undefined && canonicalJson(preview.routePlan) !== canonicalJson(fresh.routePlan)) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.routePlan', 'Preview route plan does not match deterministic output');
  }
  if (preview.assets !== undefined && canonicalJson(preview.assets) !== canonicalJson(fresh.assets)) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.assets', 'Preview assets do not match deterministic output');
  }
  if (preview.seo !== undefined && canonicalJson(preview.seo) !== canonicalJson(fresh.seo)) {
    pushVerificationError(errors, 'manifest_mismatch', 'preview.seo', 'Preview SEO metadata does not match deterministic output');
  }
  if (preview.specDigest !== undefined && preview.specDigest !== fresh.specDigest) {
    pushVerificationError(errors, 'stale_preview', 'preview.specDigest', 'Preview spec digest is stale or substituted');
  }
  if (preview.planDigest !== undefined && preview.planDigest !== fresh.planDigest) {
    pushVerificationError(errors, 'stale_preview', 'preview.planDigest', 'Preview plan digest is stale or substituted');
  }

  const frozenErrors = Object.freeze(errors);
  return freezeDeep({
    schema: WS26_VERIFICATION_SCHEMA,
    version: WS26_VERIFICATION_VERSION,
    ok: errors.length === 0,
    errors: frozenErrors,
    formattedErrors: formatWs26Errors(frozenErrors),
    previewDigest: fresh.digest,
    manifestDigest: fresh.manifestDigest,
    contentHash: fresh.contentHash,
    buildHash: fresh.buildHash,
    reproduced: errors.length === 0
  });
}

export function exportApprovedModular(options = {}) {
  const opts = readOptions(options, EXPORT_KEYS, 'exportApprovedModular');
  if (typeof opts.sink !== 'function') {
    throw new Ws26Error('invalid_options', 'An explicit trusted export sink function is required', [
      makeWs26Error({ code: 'invalid_options', path: 'sink', message: 'Export sink function is required' })
    ]);
  }
  rejectCallbacksInOptions(opts, ['sink']);
  const host = validateHostObject(opts.host);
  if (opts.preview === undefined) {
    throw new Ws26Error('invalid_options', 'An exact preview is required for approved export', [
      makeWs26Error({ code: 'invalid_options', path: 'preview', message: 'Exact preview is required' })
    ]);
  }
  if (containsFunction(opts.preview)) {
    throw new Ws26Error('callback_not_accepted', 'Preview must contain structured data only');
  }
  const fallbackSpecJson = opts.approvedOutput === undefined && opts.specJson === undefined &&
    typeof opts.preview.specJson === 'string'
    ? opts.preview.specJson
    : undefined;
  const verification = verifyExactPreview({
    host,
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson ?? fallbackSpecJson,
    preview: opts.preview
  });
  if (!verification.ok) {
    const first = verification.errors[0];
    throw errorFromList(verification.errors, first?.code ?? 'stale_preview',
      'Exact preview verification failed before approved export');
  }
  if (!isPlainObject(opts.preview.manifest)) {
    throw new Ws26Error('manifest_invalid', 'Exact preview must include its build manifest before approved export', [
      makeWs26Error({ code: 'manifest_invalid', path: 'preview.manifest', message: 'Build manifest is required' })
    ]);
  }
  const normalized = normalizeApprovedModularOutput({
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson ?? fallbackSpecJson
  });
  const expectedFiles = opts.preview.files;
  const expectedManifest = opts.preview.manifest;
  const sink = opts.sink;

  try {
    return exportApproved(host, normalized.specJson, opts.preview, freshFiles => {
      if (!filesExactlyEqual(freshFiles, expectedFiles) ||
        canonicalJson(fileManifest(freshFiles)) !== canonicalJson(expectedManifest.files)) {
        throw new Ws26Error('preview_publication_mismatch',
          'Fresh approved export files do not match the exact preview and build manifest');
      }
      if (contentDigest(freshFiles) !== expectedManifest.contentHash) {
        throw new Ws26Error('preview_publication_mismatch',
          'Fresh approved export content hash does not match the build manifest');
      }
      for (let index = 0; index < freshFiles.length; index += 1) {
        const file = freshFiles[index];
        if (sha256Hex(file.content) !== file.sha256 ||
          utf8ByteLength(file.content) !== file.bytes) {
          throw new Ws26Error('artifact_mismatch',
            'Fresh approved export file hash or byte count does not match its content');
        }
      }
      return sink(freshFiles);
    });
  } catch (error) {
    throw wrapGateError(error);
  }
}

// Convenience aliases for the wiring/consumers that describe the existing
// exporter consuming approved modular output.
export const prepareExactPreview = generateExactPreview;
export const verifyModularPreview = verifyExactPreview;
export const exportApprovedModularOutput = exportApprovedModular;
