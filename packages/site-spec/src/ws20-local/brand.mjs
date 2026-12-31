// WS20 brand controls: machine-readable control surface and validated
// appearance/branding overrides over the frozen WS4 63-token system.
// Pure ESM: no Node built-ins, DOM globals, dynamic imports or network calls.

import { ws4 } from './repository.mjs';
import {
  WS20_BRAND_CONTROLS_SCHEMA,
  WS20_BRAND_CONTROLS_VERSION
} from './contract.mjs';
import {
  Ws20LocalError,
  checkOptions,
  cloneJson,
  freezeDeep,
  isPlainObject,
  makeError,
  normalizeErrors,
  safeLabel,
  scanExecutableValues
} from './shared.mjs';

const BRAND_CONTROL_KEYS = Object.freeze(['preset', 'colorMode', 'density', 'branding']);
const BRANDING_FIELDS = Object.freeze(['name', 'accent', 'accentForeground', 'focusRing']);

function validateControlOptions(options) {
  return checkOptions(options, 'validateWs20BrandControls', ['base']);
}

function normalizeDesignErrors(errors) {
  if (!Array.isArray(errors)) return normalizeErrors([], 'invalid_brand_controls');
  return normalizeErrors(errors.map(entry => ({
    code: typeof entry?.code === 'string' && entry.code.length > 0 ? entry.code : 'invalid_brand_controls',
    path: typeof entry?.path === 'string' ? entry.path : 'brandControls',
    message: typeof entry?.message === 'string' && entry.message.length > 0
      ? entry.message
      : 'Invalid brand control value'
  })), 'invalid_brand_controls');
}

function pickBaseAppearance(base) {
  if (!isPlainObject(base)) return {};
  const picked = {};
  if (base.preset !== undefined) picked.preset = base.preset;
  if (base.colorMode !== undefined) picked.colorMode = base.colorMode;
  if (base.density !== undefined) picked.density = base.density;
  if (base.branding !== undefined) picked.branding = base.branding;
  return picked;
}

export function buildWs20BrandControls() {
  const presetIds = [...ws4.PRESET_IDS];
  const presets = presetIds.map(presetId => {
    const preset = ws4.APPEARANCE_PRESETS[presetId];
    return cloneJson({
      id: preset.id ?? presetId,
      name: preset.name,
      direction: preset.direction,
      keywords: [...(preset.keywords ?? [])],
      signatureMoves: [...(preset.signatureMoves ?? [])],
      avoid: [...(preset.avoid ?? [])],
      defaultColorMode: preset.defaultColorMode,
      defaultDensity: preset.defaultDensity,
      palettes: preset.palettes
    }, 'preset ' + presetId);
  });
  const body = {
    schema: WS20_BRAND_CONTROLS_SCHEMA,
    version: WS20_BRAND_CONTROLS_VERSION,
    appearanceFields: Object.freeze([...ws4.APPEARANCE_FIELDS]),
    brandingFields: Object.freeze([...BRANDING_FIELDS]),
    brandingLimits: cloneJson(ws4.BRANDING_LIMITS, 'branding limits'),
    brandingContract: cloneJson(ws4.BRANDING_CONTRACT, 'branding contract'),
    colorOverrides: cloneJson(ws4.BRANDING_CONTRACT.colorOverrides, 'color overrides'),
    requiresContrast: true,
    contrastStandard: ws4.CONTRAST_CONTRACT.standard,
    contrastPairCount: ws4.CONTRAST_CONTRACT.pairs.length,
    contrastPairs: cloneJson(ws4.CONTRAST_CONTRACT.pairs, 'contrast pairs'),
    tokenCount: ws4.TOKEN_NAMES.length,
    tokenNames: Object.freeze([...ws4.TOKEN_NAMES]),
    colorModes: Object.freeze([...ws4.COLOR_MODES]),
    densities: Object.freeze([...ws4.DENSITY_MODES]),
    presetIds: Object.freeze(presetIds),
    presets: Object.freeze(presets),
    defaultBrandNames: Object.freeze({
      fieldnote: ws4.brandingDefaultsFor('fieldnote'),
      signal: ws4.brandingDefaultsFor('signal')
    }),
    overrideKeys: BRAND_CONTROL_KEYS,
    validationRules: Object.freeze([
      'Only preset, colorMode, density and branding override keys are accepted.',
      'branding accepts name, accent, accentForeground and focusRing only.',
      'Colors must be #rrggbb hex and names are bounded safe text.',
      'accentForeground requires a valid accent.',
      'Every resolved appearance must pass all WCAG 2.2 AA token contrast pairs; failures are refused with branding_contrast_failed.',
      'Overrides stay inside the frozen 63-token --lo-* vocabulary; no raw colors or new tokens are added.'
    ]),
    note:
      'Brand controls list valid preset, mode, density and branding override fields for authors and AI tools; apply them through validated specs or preview --brand-* flags.'
  };
  return freezeDeep(body);
}

export function validateWs20BrandControls(controls, options) {
  const opts = validateControlOptions(options);
  const errors = [];
  const value = controls === undefined ? {} : controls;
  if (!isPlainObject(value)) {
    return freezeDeep({
      ok: false,
      controls: null,
      appearance: null,
      errors: normalizeErrors([makeError({
        code: 'invalid_brand_controls',
        path: 'brandControls',
        message: 'Brand controls must be a closed object'
      })])
    });
  }
  const executable = scanExecutableValues(value, 'brandControls');
  if (executable.length > 0) {
    return freezeDeep({
      ok: false,
      controls: null,
      appearance: null,
      errors: normalizeErrors(executable)
    });
  }
  for (const key of Object.keys(value)) {
    if (!BRAND_CONTROL_KEYS.includes(key)) {
      errors.push(makeError({
        code: 'unknown_brand_control',
        path: 'brandControls.' + safeLabel(key),
        message: 'Unknown brand control field: ' + safeLabel(key),
        field: safeLabel(key)
      }));
    }
  }
  if (value.branding !== undefined && !isPlainObject(value.branding)) {
    errors.push(makeError({
      code: 'invalid_branding',
      path: 'brandControls.branding',
      message: 'Branding must be an object',
      field: 'branding'
    }));
  }
  if (errors.length > 0) {
    return freezeDeep({
      ok: false,
      controls: null,
      appearance: null,
      errors: normalizeErrors(errors)
    });
  }
  const base = pickBaseAppearance(opts.base);
  const baseBranding = isPlainObject(base.branding) ? base.branding : {};
  const overrideBranding = isPlainObject(value.branding) ? value.branding : {};
  const mergedBranding = { ...baseBranding, ...overrideBranding };
  const config = {};
  const preset = value.preset ?? base.preset;
  const colorMode = value.colorMode ?? base.colorMode;
  const density = value.density ?? base.density;
  if (preset !== undefined) config.preset = preset;
  if (colorMode !== undefined) config.colorMode = colorMode;
  if (density !== undefined) config.density = density;
  if (Object.keys(mergedBranding).length > 0) config.branding = mergedBranding;
  const checked = ws4.validateAppearance(config);
  if (!checked.ok) {
    return freezeDeep({
      ok: false,
      controls: null,
      appearance: null,
      errors: normalizeDesignErrors(checked.errors)
    });
  }
  const appearance = {
    preset: checked.value.preset,
    presetName: checked.value.presetName,
    direction: checked.value.direction,
    colorMode: checked.value.colorMode,
    density: checked.value.density,
    brandName: checked.value.brandName,
    branding: cloneJson(checked.value.branding, 'resolved branding'),
    contrastPasses: checked.value.contrast.passes,
    tokenCount: Object.keys(checked.value.cssVars).length
  };
  return freezeDeep({
    ok: true,
    controls: cloneJson(value, 'brand controls'),
    appearance,
    errors: Object.freeze([])
  });
}

export function extractWs20AppearanceBase(spec, kind) {
  if (!isPlainObject(spec)) return {};
  if (kind === 'industry') {
    const base = {};
    if (spec.preset !== undefined) base.preset = spec.preset;
    if (spec.colorMode !== undefined) base.colorMode = spec.colorMode;
    if (spec.density !== undefined) base.density = spec.density;
    if (spec.branding !== undefined) base.branding = spec.branding;
    return base;
  }
  if (kind === 'site' && isPlainObject(spec.site)) {
    return pickBaseAppearance(spec.site);
  }
  return {};
}

export function applyWs20BrandControls(spec, kind, controls) {
  if (kind !== 'industry' && kind !== 'site') {
    throw new Ws20LocalError('unsupported_site_kind', 'Site kind must be industry or site', [makeError({
      code: 'unsupported_site_kind',
      path: 'kind',
      message: 'Site kind must be industry or site'
    })]);
  }
  if (!isPlainObject(spec)) {
    throw new Ws20LocalError('invalid_site_spec', 'Site spec must be an object', [makeError({
      code: 'invalid_site_spec',
      path: 'spec',
      message: 'Site spec must be an object'
    })]);
  }
  const executable = scanExecutableValues(spec, 'spec');
  if (executable.length > 0) {
    throw new Ws20LocalError('executable_value_refused', 'Site spec contains executable or non-JSON values', executable);
  }
  if (controls === undefined) {
    return freezeDeep({
      ok: true,
      spec: cloneJson(spec, 'site spec'),
      controlsApplied: null
    });
  }
  const checked = validateWs20BrandControls(controls);
  if (!checked.ok) {
    return freezeDeep({
      ok: false,
      spec: null,
      controlsApplied: null,
      errors: checked.errors
    });
  }
  const cloned = cloneJson(spec, 'site spec');
  const target = kind === 'industry' ? cloned : cloned.site;
  if (!isPlainObject(target)) {
    throw new Ws20LocalError('invalid_site_spec', 'WS19 site spec requires a site object', [makeError({
      code: 'invalid_site_spec',
      path: kind === 'site' ? 'spec.site' : 'spec',
      message: 'WS19 site spec requires a site object'
    })]);
  }
  for (const key of ['preset', 'colorMode', 'density']) {
    if (Object.hasOwn(checked.controls, key)) target[key] = checked.controls[key];
  }
  if (Object.hasOwn(checked.controls, 'branding')) {
    const existing = isPlainObject(target.branding) ? cloneJson(target.branding, 'branding') : {};
    target.branding = { ...existing, ...cloneJson(checked.controls.branding, 'branding override') };
  }
  return freezeDeep({
    ok: true,
    spec: cloned,
    controlsApplied: cloneJson(checked.controls, 'applied controls')
  });
}

export const WS20_BRAND_CONTROL_KEYS = BRAND_CONTROL_KEYS;
