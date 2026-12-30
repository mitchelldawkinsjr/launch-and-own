// WS4 design-system tokens and appearance resolution (hub #313, work thread #328).
//
// Builds on the frozen WS2-DEFINE semantic token contract: two original
// presets (fieldnote, signal), each with light and dark color modes and
// comfortable/compact densities. WS4 adds configurable branding overrides that
// stay inside the same closed 63-token vocabulary and must still pass every
// WCAG 2.2 AA contrast pair after overrides are applied.
//
// Pure ESM, zero dependencies, no Node built-ins, no DOM globals, no network.

import {
  COLOR_MODES,
  DENSITY_MODES,
  PRESETS,
  PRESET_IDS,
  TOKEN_GROUPS,
  TOKEN_DEFINITIONS,
  TOKEN_NAMES,
  TOKEN_INDEX,
  MOTION_SAFETY,
  CONTRAST_CONTRACT,
  cssVarFor,
  contrastRatio,
  resolveTokens,
  evaluateContrast
} from '../../../src/ws2-define/index.mjs';
import { validateSafeText } from '../../../src/ws3-define/index.mjs';

export {
  COLOR_MODES,
  DENSITY_MODES,
  PRESETS,
  PRESET_IDS,
  TOKEN_GROUPS,
  TOKEN_DEFINITIONS,
  TOKEN_NAMES,
  TOKEN_INDEX,
  MOTION_SAFETY,
  CONTRAST_CONTRACT,
  cssVarFor,
  contrastRatio,
  resolveTokens,
  evaluateContrast
};

export const DESIGN_SYSTEM_VERSION = 1;
export const DESIGN_SYSTEM_SCHEMA = 'launch-and-own/design-system';
export const DESIGN_TOKENS = TOKEN_DEFINITIONS;
export const DESIGN_TOKEN_NAMES = TOKEN_NAMES;
export const APPEARANCE_PRESETS = PRESETS;
export const BRANDING_FIELDS = Object.freeze([
  'name',
  'accent',
  'accentForeground',
  'focusRing'
]);
export const APPEARANCE_FIELDS = Object.freeze([
  'preset',
  'colorMode',
  'density',
  'branding'
]);
export const BRANDING_LIMITS = Object.freeze({
  nameMaxChars: 80,
  colorFormat: '#rrggbb'
});

export const BRANDING_CONTRACT = Object.freeze({
  fields: BRANDING_FIELDS,
  nameToken: 'branding.name',
  colorOverrides: Object.freeze({
    accent: Object.freeze(['text.accent', 'action.background']),
    accentForeground: Object.freeze(['action.foreground']),
    focusRing: Object.freeze(['focus.ring'])
  }),
  requiresContrast: true,
  note:
    'Branding can name the business and override accent/foreground/focus-ring colors only. ' +
    'Overrides stay in the closed --lo-* token vocabulary and must keep all WCAG 2.2 AA pairs passing.'
});

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/;
const DEFAULT_BRAND_NAME = Object.freeze({
  fieldnote: 'Alder & Rye',
  signal: 'Northline Works'
});

function error(code, path, message) {
  return Object.freeze({ code, path: path ?? '', message });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export class DesignSystemError extends Error {
  constructor(code, message, errors = []) {
    super(message);
    this.name = 'DesignSystemError';
    this.code = code;
    this.errors = Object.freeze([...errors]);
  }
}

function normalizeHex(value, path, errors) {
  if (typeof value !== 'string' || !HEX_COLOR_PATTERN.test(value.toLowerCase())) {
    errors.push(error('invalid_color', path, 'Color must be a lowercase or uppercase #rrggbb hex value'));
    return null;
  }
  return value.toLowerCase();
}

export function pickAccessibleForeground(background) {
  const parsed = normalizeHex(background, 'background', []);
  if (!parsed) throw new DesignSystemError('invalid_color', 'Expected #rrggbb color, got: ' + String(background));
  const white = contrastRatio('#ffffff', parsed);
  const black = contrastRatio('#000000', parsed);
  return white >= black ? '#ffffff' : '#000000';
}

export function validateBranding(branding, { path = 'branding' } = {}) {
  const errors = [];
  if (branding === undefined || branding === null) {
    return Object.freeze({ ok: true, value: Object.freeze({}), errors: Object.freeze([]) });
  }
  if (!isPlainObject(branding)) {
    return Object.freeze({
      ok: false,
      value: undefined,
      errors: Object.freeze([error('invalid_branding', path, 'Branding must be an object')])
    });
  }
  for (const key of Object.keys(branding)) {
    if (!BRANDING_FIELDS.includes(key)) {
      errors.push(error('unknown_branding_field', path + '.' + key, 'Unknown branding field: ' + key));
    }
  }
  const value = {};
  if (branding.name !== undefined) {
    const checked = validateSafeText(branding.name, {
      path: path + '.name',
      minChars: 1,
      maxChars: BRANDING_LIMITS.nameMaxChars,
      allowEmpty: false
    });
    if (!checked.ok) errors.push(...checked.errors);
    else value.name = checked.value;
  }
  let accent = null;
  if (branding.accent !== undefined) {
    accent = normalizeHex(branding.accent, path + '.accent', errors);
    if (accent) value.accent = accent;
  }
  if (branding.accentForeground !== undefined) {
    if (!accent) {
      errors.push(error(
        'accent_foreground_without_accent',
        path + '.accentForeground',
        'accentForeground requires a valid accent color'
      ));
    }
    const accentForeground = normalizeHex(branding.accentForeground, path + '.accentForeground', errors);
    if (accentForeground) value.accentForeground = accentForeground;
  }
  if (branding.focusRing !== undefined) {
    const focusRing = normalizeHex(branding.focusRing, path + '.focusRing', errors);
    if (focusRing) value.focusRing = focusRing;
  }
  return Object.freeze({
    ok: errors.length === 0,
    value: errors.length === 0 ? Object.freeze(value) : undefined,
    errors: Object.freeze(errors)
  });
}

function applyBranding(base, branding) {
  const tokens = { ...base.tokens };
  const cssVars = { ...base.cssVars };
  const setToken = (name, value) => {
    tokens[name] = value;
    cssVars[TOKEN_INDEX[name].cssVar] = value;
  };
  if (branding.accent) {
    setToken('text.accent', branding.accent);
    setToken('action.background', branding.accent);
    setToken(
      'action.foreground',
      branding.accentForeground ?? pickAccessibleForeground(branding.accent)
    );
  }
  if (branding.focusRing) setToken('focus.ring', branding.focusRing);
  return { tokens, cssVars };
}

export function evaluateTokenContrast(tokens) {
  const pairs = CONTRAST_CONTRACT.pairs.map(pair => {
    const ratio = contrastRatio(tokens[pair.foreground], tokens[pair.background]);
    return Object.freeze({
      id: pair.id,
      foreground: pair.foreground,
      background: pair.background,
      min: pair.min,
      ratio: Math.round(ratio * 100) / 100,
      passes: ratio >= pair.min
    });
  });
  return Object.freeze({
    standard: CONTRAST_CONTRACT.standard,
    passes: pairs.every(pair => pair.passes),
    pairs: Object.freeze(pairs)
  });
}

function validateAppearanceConfig(config) {
  const errors = [];
  if (!isPlainObject(config)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([error('invalid_appearance', '', 'Appearance configuration must be an object')])
    });
  }
  for (const key of Object.keys(config)) {
    if (!APPEARANCE_FIELDS.includes(key)) {
      errors.push(error('unknown_appearance_field', key, 'Unknown appearance field: ' + key));
    }
  }
  const preset = config.preset ?? 'fieldnote';
  if (!Object.hasOwn(PRESETS, preset)) {
    errors.push(error('unknown_preset', 'preset', 'Unknown design preset: ' + String(preset)));
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const presetDefinition = PRESETS[preset];
  const colorMode = config.colorMode ?? presetDefinition.defaultColorMode;
  if (!COLOR_MODES.includes(colorMode)) {
    errors.push(error('unsupported_color_mode', 'colorMode', 'Unsupported color mode: ' + String(colorMode)));
  }
  const density = config.density ?? presetDefinition.defaultDensity;
  if (!DENSITY_MODES.includes(density)) {
    errors.push(error('unsupported_density', 'density', 'Unsupported density: ' + String(density)));
  }
  const branding = validateBranding(config.branding);
  if (!branding.ok) errors.push(...branding.errors);
  if (errors.length > 0) {
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  return Object.freeze({
    ok: true,
    config: Object.freeze({ preset, colorMode, density, branding: branding.value }),
    errors: Object.freeze([])
  });
}

function buildAppearance(checked) {
  const { preset, colorMode, density, branding } = checked.config;
  const base = resolveTokens({ preset, colorMode, density });
  const applied = applyBranding(base, branding);
  const contrast = evaluateTokenContrast(applied.tokens);
  if (!contrast.passes) {
    const failed = contrast.pairs
      .filter(pair => !pair.passes)
      .map(pair => pair.id + ' (' + pair.ratio + ' < ' + pair.min + ')');
    const errors = Object.freeze([
      error(
        'branding_contrast_failed',
        'branding',
        'Branding overrides fail WCAG 2.2 AA contrast pairs: ' + failed.join(', ')
      )
    ]);
    return Object.freeze({
      ok: false,
      errors,
      contrast
    });
  }
  const definition = PRESETS[preset];
  return Object.freeze({
    ok: true,
    errors: Object.freeze([]),
    value: Object.freeze({
      schema: DESIGN_SYSTEM_SCHEMA,
      version: DESIGN_SYSTEM_VERSION,
      preset,
      presetName: definition.name,
      direction: definition.direction,
      colorMode,
      density,
      branding: branding,
      brandName: branding.name ?? DEFAULT_BRAND_NAME[preset],
      tokens: Object.freeze(applied.tokens),
      cssVars: Object.freeze(applied.cssVars),
      contrast
    })
  });
}

export function validateAppearance(config = {}) {
  const checked = validateAppearanceConfig(config);
  if (!checked.ok) return checked;
  return buildAppearance(checked);
}

export function normalizeAppearance(input = {}) {
  if (isPlainObject(input) &&
    input.schema === DESIGN_SYSTEM_SCHEMA &&
    input.tokens &&
    input.cssVars) {
    // Re-resolve from the configuration fields rather than trusting supplied
    // token maps, so a stale or substituted appearance object is refused or
    // corrected through the same validation and contrast path.
    return resolveAppearance({
      preset: input.preset,
      colorMode: input.colorMode,
      density: input.density,
      branding: input.branding
    });
  }
  return resolveAppearance(input);
}

export function resolveAppearance(config = {}) {
  const result = validateAppearance(config);
  if (!result.ok) {
    const first = result.errors[0];
    throw new DesignSystemError(
      first?.code ?? 'invalid_appearance',
      'Invalid design-system appearance: ' + result.errors.map(entry => entry.message).join('; '),
      result.errors
    );
  }
  return result.value;
}

export function evaluateAppearanceContrast(input = {}) {
  const appearance = normalizeAppearance(input);
  const report = evaluateTokenContrast(appearance.tokens);
  return Object.freeze({
    preset: appearance.preset,
    colorMode: appearance.colorMode,
    density: appearance.density,
    standard: report.standard,
    passes: report.passes,
    pairs: report.pairs
  });
}

export function brandingDefaultsFor(preset) {
  if (!Object.hasOwn(DEFAULT_BRAND_NAME, preset)) {
    throw new DesignSystemError('unknown_preset', 'Unknown design preset: ' + String(preset));
  }
  return DEFAULT_BRAND_NAME[preset];
}
