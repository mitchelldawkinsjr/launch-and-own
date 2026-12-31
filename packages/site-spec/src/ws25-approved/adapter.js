// WS25 approved offline adapter: onboarding/business brief -> site-spec v2.
//
// Pure ESM core. Manual configuration works without AI. Optional AI drafting
// reuses the existing site/draft-site.mjs provider abstraction
// (aiDraftConfigured + draftSiteFromBrief + SITE_DRAFT_SCHEMA) and treats all
// model output as untrusted structured data. The result is validated with the
// WS5 registry/validator and WS6 composition dependency checks before it is
// returned. No filesystem, network, publication, Worker or config mutation
// lives in this module.

import {
  PRESETS,
  PRESET_IDS,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  validateSiteSpec,
  validateModuleRegistry,
  DEFAULT_MODULE_REGISTRY
} from '../ws5-implement/index.mjs';
import { validateForComposition } from '../ws6-implement/index.mjs';
import { resolveNativeSiteSpecAdapter } from '../ws23-verify/adapter.js';
import {
  canonicalJson,
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  aiDraftConfigured,
  draftSiteFromBrief
} from '../../../../site/draft-site.mjs';
import {
  WS25_ADAPTER_SCHEMA,
  WS25_ADAPTER_VERSION,
  WS25_APPROVED_SCOPE,
  WS25_ERROR_CODES as EC,
  WS25_NOTICE,
  WS25_OPTION_ALLOWED_KEYS,
  WS25_LIMITS
} from './contract.js';
import {
  Ws25AdapterError,
  errorFromList,
  makeWs25Error
} from './errors.js';
import {
  isApprovedRegistry,
  normalizeBriefForAdapter,
  resolveDefaultModules,
  validateBusinessBrief
} from './brief.js';

const FORBIDDEN_OPTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function readOptions(options) {
  const opts = options === undefined ? {} : options;
  if (!isPlainObject(opts)) {
    throw new Ws25AdapterError(EC.invalidOptions, 'Adapter options must be a plain object');
  }
  // Callback-like values are refused without invoking them. env is the trusted
  // provider binding shape (env.AI.run) read by site/draft-site.mjs, and a
  // module registry descriptor legitimately carries has/get/list methods; both
  // are validated separately and never treated as arbitrary callbacks.
  const inspectable = {};
  for (const [key, value] of Object.entries(opts)) {
    if (key !== 'env' && key !== 'registry') inspectable[key] = value;
  }
  if (containsFunction(inspectable)) {
    throw new Ws25AdapterError(EC.callbackNotAccepted, 'Adapter options must be structured data; callback-like values are not accepted');
  }
  for (const key of Object.keys(opts)) {
    if (FORBIDDEN_OPTION_KEYS.has(key) || !WS25_OPTION_ALLOWED_KEYS.includes(key)) {
      throw new Ws25AdapterError(EC.unknownOption, 'Unknown WS25 adapter option', [
        makeWs25Error({
          code: EC.unknownOption,
          path: String(key).slice(0, 80),
          message: 'Unknown WS25 adapter option'
        })
      ]);
    }
  }
  let source = 'site-spec';
  if (opts.source !== undefined) {
    if (opts.source === 'imported-zip') {
      throw new Ws25AdapterError(EC.importedZipSeparate,
        'Imported ZIP remains on its existing separate path and is never converted by the native site-spec adapter');
    }
    if (opts.source !== 'site-spec') {
      throw new Ws25AdapterError(EC.unknownSource, 'Adapter source must be "site-spec"');
    }
    source = opts.source;
  }
  let useAi = false;
  if (opts.useAi !== undefined) {
    if (typeof opts.useAi !== 'boolean') {
      throw new Ws25AdapterError(EC.invalidOption, 'useAi must be a boolean');
    }
    useAi = opts.useAi;
  }
  return {
    config: opts.config,
    registry: opts.registry,
    env: opts.env,
    useAi,
    source
  };
}

function resolveAdapterConfig(config, source) {
  let resolution;
  try {
    resolution = resolveNativeSiteSpecAdapter({ config, source });
  } catch {
    throw new Ws25AdapterError(EC.adapterConfigInvalid, 'WS23 native site-spec adapter configuration could not be resolved');
  }
  if (resolution.errors && resolution.errors.length > 0) {
    const first = resolution.errors[0];
    throw new Ws25AdapterError(
      typeof first.code === 'string' ? first.code : EC.adapterConfigInvalid,
      typeof first.message === 'string' ? first.message : 'WS23 native site-spec adapter configuration is invalid',
      resolution.errors
    );
  }
  if (!resolution.active) {
    throw new Ws25AdapterError(EC.adapterDisabled,
      'Native site-spec adapter requires explicit WS23 opt-in configuration (enabled: true)');
  }
  return resolution;
}

function resolveRegistry(registryInput) {
  const registry = registryInput === undefined ? DEFAULT_MODULE_REGISTRY : registryInput;
  let checked;
  try {
    checked = validateModuleRegistry(registry);
  } catch {
    checked = null;
  }
  if (!checked || !checked.ok) {
    const list = checked && Array.isArray(checked.errors) && checked.errors.length > 0
      ? checked.errors.map(entry => makeWs25Error({
        code: EC.invalidRegistry,
        path: entry.path ?? 'registry',
        message: 'Module registry could not be validated'
      }))
      : [makeWs25Error({
        code: EC.invalidRegistry,
        path: 'registry',
        message: 'Module registry could not be validated'
      })];
    throw errorFromList(list, EC.invalidRegistry);
  }
  if (!isApprovedRegistry(registry)) {
    throw new Ws25AdapterError(EC.registryNotApproved,
      'Only the reviewed default WS5 module registry is approved for the offline adapter');
  }
  return registry;
}

async function draftCopyWithAi({ brief, env, registry }) {
  if (!isPlainObject(env) || !aiDraftConfigured(env)) {
    throw new Ws25AdapterError(EC.aiNotConfigured,
      'AI drafting is not configured; provide manual copy or configure the existing env.AI binding and SITE_AI_MODEL');
  }
  if (!brief.description || brief.description.length < WS25_LIMITS.descriptionMinChars) {
    throw new Ws25AdapterError(EC.descriptionRequiredForAi,
      'AI drafting requires a business description between ' +
      WS25_LIMITS.descriptionMinChars + ' and ' + WS25_LIMITS.descriptionMaxChars + ' characters');
  }
  let draft;
  try {
    // Existing provider abstraction. Only name and description (plus the
    // legacy theme selector) enter the prompt; contactEmail never does.
    draft = await draftSiteFromBrief({
      ai: env.AI,
      model: env.SITE_AI_MODEL,
      name: brief.name,
      description: brief.description,
      theme: brief.theme ?? 'ocean',
      contactEmail: brief.contactEmail
    });
  } catch {
    throw new Ws25AdapterError(EC.aiProviderFailed,
      'AI drafting is unavailable or returned an invalid draft; use manual copy or try again');
  }
  // Treat model output as untrusted structured data: validate every copy field
  // with the same brief rules before it reaches the site-spec. Never echo values.
  const checked = validateBusinessBrief({
    name: brief.name,
    tagline: draft?.tagline,
    about: draft?.about,
    services: draft?.services,
    contactEmail: brief.contactEmail
  });
  if (!checked.ok) {
    const errors = checked.errors.map(entry => makeWs25Error({
      code: entry.code,
      path: entry.path,
      message: entry.code === EC.secretDetected
        ? 'Secret-like content is not allowed'
        : 'AI draft copy failed validation'
    }));
    throw errorFromList(errors, EC.aiProviderFailed);
  }
  return {
    tagline: checked.normalized.tagline ?? '',
    about: checked.normalized.about ?? '',
    services: [...(checked.normalized.services ?? [])]
  };
}

function buildSpec(brief, provided, copy, registry) {
  const services = provided.services
    ? [...(brief.services ?? [])]
    : copy
      ? [...copy.services]
      : [];
  const tagline = provided.tagline ? brief.tagline : copy ? copy.tagline : undefined;
  const about = provided.about ? brief.about : copy ? copy.about : undefined;
  const modules = brief.modules ?? resolveDefaultModules(brief.preset, services, registry);
  const spec = {
    version: 2,
    name: brief.name,
    services,
    contactEmail: brief.contactEmail,
    preset: brief.preset,
    colorMode: brief.colorMode,
    density: brief.density,
    layout: brief.layout,
    modules: modules.map(entry => (
      entry.page === undefined ? { id: entry.id } : { id: entry.id, page: entry.page }
    ))
  };
  if (tagline !== undefined) spec.tagline = tagline;
  if (about !== undefined) spec.about = about;
  return spec;
}

function validateSpec(spec, registry) {
  const validation = validateSiteSpec(spec, { registry });
  if (!validation.ok) {
    throw errorFromList(validation.errors, EC.siteSpecInvalid);
  }
  if (validation.specVersion !== 2 || validation.mode !== 'typed-validated') {
    throw new Ws25AdapterError(EC.siteSpecInvalid, 'Adapter output must be a validated version 2 typed site-spec');
  }
  const composition = validateForComposition(spec, {
    registry,
    scopeKey: 'site:ws25-adapter-validate'
  });
  if (!composition.ok) {
    throw errorFromList(composition.errors, EC.siteSpecInvalid);
  }
  return validation;
}

function finishResult({ brief, provided, copy, registry, useAi, aiUsed }) {
  const spec = buildSpec(brief, provided, copy, registry);
  const validation = validateSpec(spec, registry);
  const canonicalSpec = canonicalJson(spec);
  return freezeDeep({
    schema: WS25_ADAPTER_SCHEMA,
    version: WS25_ADAPTER_VERSION,
    notice: WS25_NOTICE,
    ok: true,
    adapter: 'native-site-spec',
    approvedScope: WS25_APPROVED_SCOPE,
    source: 'site-spec',
    importedZipSeparate: true,
    mode: aiUsed ? 'ai-assisted' : 'manual',
    aiRequested: useAi === true,
    aiUsed: aiUsed === true,
    preset: brief.preset,
    colorMode: brief.colorMode,
    density: brief.density,
    layout: brief.layout,
    spec,
    specJson: canonicalSpec,
    specDigest: sha256Hex(canonicalSpec),
    validation: {
      ok: true,
      registryId: registry.id,
      registryDigest: registry.digest,
      specVersion: validation.specVersion,
      mode: validation.mode,
      moduleCount: spec.modules.length
    },
    errors: []
  });
}

function prepareManual(input, options) {
  const opts = readOptions(options);
  if (opts.useAi) {
    throw new Ws25AdapterError(EC.aiRequiresAsync,
      'AI drafting requires the async adaptBriefToSiteSpec entry point; use adaptManualBriefToSiteSpec only for manual configuration');
  }
  resolveAdapterConfig(opts.config, opts.source);
  const registry = resolveRegistry(opts.registry);
  const result = normalizeBriefForAdapter(input, registry);
  if (result.errors.length > 0) throw errorFromList(result.errors, EC.invalidBrief);
  return { opts, registry, brief: result.normalized, provided: result.provided };
}

export function adaptManualBriefToSiteSpec(input, options) {
  const { opts, registry, brief, provided } = prepareManual(input, options);
  return finishResult({
    brief,
    provided,
    copy: null,
    registry,
    useAi: opts.useAi,
    aiUsed: false
  });
}

export async function adaptBriefToSiteSpec(input, options) {
  const opts = readOptions(options);
  resolveAdapterConfig(opts.config, opts.source);
  const registry = resolveRegistry(opts.registry);
  const result = normalizeBriefForAdapter(input, registry);
  if (result.errors.length > 0) throw errorFromList(result.errors, EC.invalidBrief);
  const brief = result.normalized;
  const provided = result.provided;
  const missingCopy = !provided.tagline || !provided.about || !provided.services;
  let copy = null;
  let aiUsed = false;
  if (opts.useAi && missingCopy) {
    copy = await draftCopyWithAi({ brief, env: opts.env, registry });
    aiUsed = true;
  }
  return finishResult({
    brief,
    provided,
    copy,
    registry,
    useAi: opts.useAi,
    aiUsed
  });
}

// Convenience helper for callers that want to know whether AI would be needed
// without invoking a provider. Pure and offline.
export function describeBriefAdapterPlan(input, options = {}) {
  const opts = readOptions(options);
  resolveAdapterConfig(opts.config, opts.source);
  const registry = resolveRegistry(opts.registry);
  const result = normalizeBriefForAdapter(input, registry);
  if (result.errors.length > 0) throw errorFromList(result.errors, EC.invalidBrief);
  const provided = result.provided;
  const missing = ['tagline', 'about', 'services'].filter(field => !provided[field]);
  const preset = result.normalized.preset;
  return freezeDeep({
    schema: 'launch-and-own/ws25-adapter-plan',
    version: 1,
    ok: true,
    preset: PRESET_IDS.includes(preset) ? preset : PRESETS.fieldnote.id,
    useAiRequested: opts.useAi,
    manualComplete: missing.length === 0,
    missingCopyFields: missing,
    willUseAi: opts.useAi === true && missing.length > 0,
    importsProviderAbstraction: 'site/draft-site.mjs'
  });
}
