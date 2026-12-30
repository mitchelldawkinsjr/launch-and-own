// WS2-DEFINE verification.
//
// Checks the original visual direction (two presets + light/dark modes),
// semantic token contract, module family/variant IDs, site-spec versioning,
// route/asset rules, fixtures, authoring standards, privacy/provenance and
// scoped CSS/instance IDs against the real repository. No provider call, no
// route, no shared-file mutation.
//
// Run: node --test tests/ws2-define-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws2define from '../src/ws2-define/index.mjs';
import {
  CONTRACT_VERSION,
  CONTRACT_DATE,
  HUB_ISSUE,
  WORK_THREAD,
  STATUS,
  SCOPE,
  PRIVACY_CONTRACT,
  AUTHORING_STANDARDS,
  AUTHORING_RULE_IDS,
  REVIEW_CHECKLIST,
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
  findPreset,
  MODULE_ID_PATTERN,
  MODULE_FAMILIES,
  MODULE_VARIANTS,
  MODULE_VARIANT_INDEX,
  MODULE_IDS,
  MODULE_FAMILY_IDS,
  MODULE_RULES,
  findModuleVariant,
  findModuleFamily,
  PAGE_IDS,
  ROUTES,
  ROUTE_RULES,
  ASSET_RULES,
  CSP_CONTRACT,
  renderCspDirectives,
  classifyOutputPath,
  isAllowedAssetPath,
  routeForPage,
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
  PROVENANCE_CONTRACT,
  buildProvenance,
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
  validateScopedCss,
  sha256Hex
} from '../src/ws2-define/index.mjs';
import { normalizeSite, renderSite } from '../site/render-site.mjs';
import { BUNDLE_PATHS } from '../site/render-site-bundle.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DIR = 'tests/fixtures/ws2-define';
const text = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(text(path));

const fieldnoteSpec = json(FIXTURE_DIR + '/site-spec-v2.fieldnote.json');
const signalSpec = json(FIXTURE_DIR + '/site-spec-v2.signal.json');
const legacySpec = json(FIXTURE_DIR + '/site-spec-legacy.json');
const resolvedFixture = json(FIXTURE_DIR + '/resolved-tokens.json');
const scopeFixture = json(FIXTURE_DIR + '/scope-ids.json');
const provenanceFixture = json(FIXTURE_DIR + '/provenance.json');
const scopedCssFixture = text(FIXTURE_DIR + '/scoped-css.fieldnote.css');
const doc = text('docs/contracts/WS2-DEFINE.md');

const COLOR_TOKEN_NAMES = TOKEN_DEFINITIONS
  .filter(entry => entry.group === 'surfaces' || entry.group === 'contrast')
  .map(entry => entry.name);
const REQUIRED_FIXTURES = [
  'site-spec-v2.fieldnote.json',
  'site-spec-v2.signal.json',
  'site-spec-legacy.json',
  'resolved-tokens.json',
  'scope-ids.json',
  'provenance.json',
  'scoped-css.fieldnote.css'
];

function localLuminance(hex) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function localContrast(a, b) {
  const la = localLuminance(a);
  const lb = localLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function nodeSha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
const px = value => Number(String(value).replace('px', ''));
const codes = result => result.errors.map(error => error.code);
const clone = value => JSON.parse(JSON.stringify(value));

test('contract metadata is versioned, dated, anchored and scoped', () => {
  assert.equal(CONTRACT_VERSION, 1);
  assert.match(CONTRACT_DATE, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(HUB_ISSUE, 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313');
  assert.equal(WORK_THREAD, 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/317');
  assert.match(STATUS, /proposed/);
  assert.match(STATUS, /awaiting-owner-approval/);
  assert.deepEqual([...SCOPE.own].sort(), [
    'docs/contracts/WS2-DEFINE.md',
    'src/ws2-define/**',
    'tests/fixtures/ws2-define/**',
    'tests/ws2-define-check.mjs'
  ]);
  assert.ok(!SCOPE.own.includes('package.json'));
  assert.ok(SCOPE.notTouched.includes('package.json'));
  assert.ok(SCOPE.notTouched.includes('onboarding/worker.mjs'));
  assert.ok(SCOPE.notTouched.includes('distribution/release-matrix.json'));
  for (const path of SCOPE.notTouched) {
    assert.equal(existsSync(join(ROOT, path)), true, 'notTouched path missing: ' + path);
  }
  for (const name of REQUIRED_FIXTURES) {
    assert.equal(existsSync(join(ROOT, FIXTURE_DIR, name)), true, 'missing fixture ' + name);
  }
  for (const fixture of [resolvedFixture, scopeFixture, provenanceFixture]) {
    assert.equal(fixture.v, 1);
    assert.equal(fixture.recordedAt, CONTRACT_DATE);
  }
  assert.equal(existsSync(join(ROOT, 'docs/contracts/WS2-DEFINE.md')), true);
  assert.ok(Object.keys(ws2define).length >= 60, 'index should re-export the contract surface');
});

test('ws2-define module is pure and not wired into routes, Worker or release matrix', () => {
  const dir = join(ROOT, 'src/ws2-define');
  const files = readdirSync(dir).filter(name => name.endsWith('.mjs'));
  assert.ok(files.length >= 6);
  for (const name of files) {
    const source = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, name + ' must not import node builtins');
    assert.doesNotMatch(source, /\bfrom\s+['"]\.\.\//, name + ' must not import runtime modules');
    assert.doesNotMatch(source, /\bimport\s*\(/, name + ' must not dynamically import');
    assert.doesNotMatch(source, /\bfetch\s*\(/, name + ' must not call fetch');
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(match[1], /^\.\/[\w-]+\.mjs$/, name + ' may only import sibling contract files: ' + match[1]);
    }
  }
  for (const path of ['onboarding/worker.mjs', 'onboarding/wrangler.jsonc', 'distribution/release-matrix.json']) {
    assert.doesNotMatch(text(path), /ws2-define/, path + ' must not mention ws2-define');
  }
});

test('two distinct original presets provide light and dark color modes', () => {
  assert.deepEqual(PRESET_IDS, ['fieldnote', 'signal']);
  assert.deepEqual(COLOR_MODES, ['light', 'dark']);
  assert.deepEqual(DENSITY_MODES, ['comfortable', 'compact']);
  assert.equal(new Set(PRESET_IDS).size, 2);
  for (const id of PRESET_IDS) {
    const preset = PRESETS[id];
    assert.equal(preset.id, id);
    assert.ok(preset.name.length > 2);
    assert.ok(preset.direction.length > 60);
    assert.ok(preset.keywords.length >= 3);
    assert.ok(preset.signatureMoves.length >= 3);
    assert.ok(preset.avoid.length >= 2);
    assert.ok(COLOR_MODES.includes(preset.defaultColorMode));
    assert.ok(DENSITY_MODES.includes(preset.defaultDensity));
    assert.deepEqual(Object.keys(preset.palettes).sort(), [...COLOR_MODES].sort());
    for (const mode of COLOR_MODES) {
      assert.deepEqual(Object.keys(preset.palettes[mode]).sort(), [...COLOR_TOKEN_NAMES].sort(),
        id + '.' + mode + ' palette must cover exactly the semantic color tokens');
      for (const value of Object.values(preset.palettes[mode])) {
        assert.match(value, /^#[0-9a-f]{6}$/, id + '.' + mode + ' palette hex');
      }
    }
    assert.deepEqual([...new Set(preset.supportedModuleIds)].sort(), [...preset.supportedModuleIds].sort());
    for (const moduleId of preset.supportedModuleIds) assert.ok(MODULE_IDS.includes(moduleId), id + ': ' + moduleId);
    for (const moduleId of preset.defaultModules) {
      assert.ok(preset.supportedModuleIds.includes(moduleId), id + ' default module unsupported: ' + moduleId);
    }
    const families = new Set(preset.supportedModuleIds.map(moduleId => MODULE_VARIANT_INDEX[moduleId].family));
    assert.deepEqual([...families].sort(), [...MODULE_FAMILY_IDS].sort(), id + ' must support every module family');
    assert.equal(findPreset(id), preset);
  }
  assert.equal(findPreset('neon'), null);
  assert.notEqual(PRESETS.fieldnote.name, PRESETS.signal.name);
  assert.notEqual(PRESETS.fieldnote.direction, PRESETS.signal.direction);
  assert.notDeepEqual(PRESETS.fieldnote.palettes.light, PRESETS.signal.palettes.light);
  assert.notDeepEqual(PRESETS.fieldnote.palettes.dark, PRESETS.signal.palettes.dark);
  assert.notDeepEqual(PRESETS.fieldnote.tokens, PRESETS.signal.tokens);

  // Originality: neither preset reuses the legacy four-theme palette.
  const legacyThemes = new Set((text('site/render-site.mjs').match(/#[0-9a-f]{6}/gi) ?? []).map(value => value.toLowerCase()));
  assert.ok(legacyThemes.size >= 12, 'legacy theme palette should be discoverable');
  for (const id of PRESET_IDS) {
    for (const mode of COLOR_MODES) {
      for (const value of Object.values(PRESETS[id].palettes[mode])) {
        assert.ok(!legacyThemes.has(value.toLowerCase()), id + '.' + mode + ' reuses legacy theme color ' + value);
      }
    }
  }

  // System fonts only; no remote font/URL strings in any preset token.
  for (const id of PRESET_IDS) {
    const resolved = resolveTokens({ preset: id });
    for (const name of ['type.displayFamily', 'type.bodyFamily', 'type.monoFamily', 'type.labelFamily']) {
      assert.doesNotMatch(resolved.tokens[name], /https?:|url\(|@import/i, id + ' remote font in ' + name);
      assert.match(resolved.tokens[name], /system-ui|Georgia|Palatino|monospace|sans-serif|serif/, id + ' system stack ' + name);
    }
  }
});

test('semantic token contract covers every required group and resolves deterministically', () => {
  assert.deepEqual(TOKEN_GROUPS, ['surfaces', 'contrast', 'spacing', 'type', 'motion', 'radius', 'density']);
  assert.equal(new Set(TOKEN_NAMES).size, TOKEN_NAMES.length);
  assert.equal(new Set(TOKEN_DEFINITIONS.map(entry => entry.cssVar)).size, TOKEN_DEFINITIONS.length);
  for (const group of TOKEN_GROUPS) {
    const entries = TOKEN_DEFINITIONS.filter(entry => entry.group === group);
    assert.ok(entries.length >= 4, group + ' should have a substantive token set');
  }
  for (const entry of TOKEN_DEFINITIONS) {
    assert.equal(TOKEN_INDEX[entry.name], entry);
    assert.equal(entry.cssVar, cssVarFor(entry.name));
    assert.match(entry.cssVar, /^--lo-[a-z0-9-]+$/);
    assert.ok(entry.description.length > 8);
    assert.ok(['color', 'dimension', 'length', 'fontFamily', 'number', 'duration', 'easing'].includes(entry.type));
  }
  assert.equal(cssVarFor('density.controlHeight'), '--lo-density-control-height');
  assert.equal(cssVarFor('motion.reducedDuration'), '--lo-motion-reduced-duration');

  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      for (const density of DENSITY_MODES) {
        const resolved = resolveTokens({ preset, colorMode, density });
        assert.deepEqual(Object.keys(resolved.tokens), [...TOKEN_NAMES]);
        assert.deepEqual(Object.keys(resolved.cssVars), TOKEN_DEFINITIONS.map(entry => entry.cssVar));
        assert.equal(resolved.preset, preset);
        assert.equal(resolved.colorMode, colorMode);
        assert.equal(resolved.density, density);
        for (const entry of TOKEN_DEFINITIONS) {
          const value = resolved.tokens[entry.name];
          assert.equal(typeof value, 'string', entry.name);
          assert.equal(resolved.cssVars[entry.cssVar], value);
          if (entry.type === 'color') assert.match(value, /^#[0-9a-f]{6}$/);
          if (entry.type === 'number') assert.match(value, /^-?\d+(?:\.\d+)?$/);
          if (entry.type === 'duration') assert.match(value, /^\d+ms$/);
          if (entry.type === 'easing') assert.match(value, /^(?:cubic-bezier\([^)]+\)|linear)$/);
          if (entry.type === 'fontFamily') assert.ok(value.length > 4);
          if (entry.type === 'dimension' || entry.type === 'length') {
            assert.match(value, /^(?:-?\d+(?:\.\d+)?(?:px|rem|em|ch|ms)|clamp\([^)]+\))$/);
          }
        }
        // Resolved token snapshot fixture matches exactly.
        const key = [preset, colorMode, density].join('.');
        assert.deepEqual(resolvedFixture.combos[key], {
          preset,
          colorMode,
          density,
          tokens: resolved.tokens,
          cssVars: resolved.cssVars
        }, 'fixture mismatch for ' + key);
      }
    }
  }
  assert.equal(Object.keys(resolvedFixture.combos).length, PRESET_IDS.length * COLOR_MODES.length * DENSITY_MODES.length);
  assert.throws(() => resolveTokens({ preset: 'neon' }), /Unknown design preset/);
  assert.throws(() => resolveTokens({ preset: 'fieldnote', colorMode: 'sepia' }), /Unsupported color mode/);
  assert.throws(() => resolveTokens({ preset: 'fieldnote', density: 'cozy' }), /Unsupported density/);

  // Spacing scale is monotonic; radius scale is ordered; density scales differ.
  const base = resolveTokens({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' });
  const spacing = ['space.2xs', 'space.xs', 'space.sm', 'space.md', 'space.lg', 'space.xl', 'space.2xl', 'space.3xl', 'space.4xl']
    .map(name => px(base.tokens[name]));
  for (let i = 1; i < spacing.length; i += 1) assert.ok(spacing[i] > spacing[i - 1], 'spacing scale must increase');
  const radii = ['radius.none', 'radius.xs', 'radius.sm', 'radius.md', 'radius.lg']
    .map(name => px(base.tokens[name]));
  for (let i = 1; i < radii.length; i += 1) assert.ok(radii[i] > radii[i - 1], 'radius scale must increase');
  assert.ok(px(PRESETS.fieldnote.tokens['radius.md']) > px(PRESETS.signal.tokens['radius.md']));
  assert.ok(PRESETS.fieldnote.tokens['type.lineHeightBody'] !== PRESETS.signal.tokens['type.lineHeightBody']);

  for (const density of DENSITY_MODES) {
    const tokens = DENSITY_TOKENS[density];
    assert.ok(px(tokens['density.touchTarget']) >= 44, density + ' touch target >= 44px');
    assert.ok(px(tokens['density.controlHeight']) >= 40, density + ' control height >= 40px');
  }
  assert.ok(px(DENSITY_TOKENS.compact['density.sectionPad']) < px(DENSITY_TOKENS.comfortable['density.sectionPad']));
  assert.equal(base.tokens['motion.reducedDuration'], '0ms');
  assert.equal(base.tokens['motion.reducedEase'], 'linear');
  assert.equal(MOTION_SAFETY.reducedDuration, '0ms');
  assert.equal(MOTION_SAFETY.reducedEase, 'linear');
  assert.equal(MOTION_SAFETY.forbidInfiniteAnimation, true);
  assert.equal(MOTION_SAFETY.forbidAutoplay, true);
  assert.match(MOTION_SAFETY.reducedMotionQuery, /prefers-reduced-motion/);
  for (const preset of PRESET_IDS) {
    const resolved = resolveTokens({ preset });
    for (const name of ['motion.durationFast', 'motion.durationBase', 'motion.durationSlow']) {
      assert.ok(Number(resolved.tokens[name].replace('ms', '')) <= MOTION_SAFETY.maxDurationMs);
    }
  }
});

test('every preset and color mode satisfies the WCAG AA contrast contract', () => {
  assert.equal(CONTRAST_CONTRACT.standard, 'WCAG 2.2 AA');
  assert.equal(CONTRAST_CONTRACT.textMinimum, 4.5);
  assert.equal(CONTRAST_CONTRACT.uiMinimum, 3);
  assert.equal(CONTRAST_CONTRACT.pairs.length, 12);
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.001);
  assert.ok(Math.abs(contrastRatio('#000000', '#000000') - 1) < 0.001);

  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      for (const density of DENSITY_MODES) {
        const report = evaluateContrast({ preset, colorMode, density });
        assert.equal(report.passes, true, preset + '.' + colorMode + '.' + density + ' contrast');
        assert.equal(report.pairs.length, CONTRAST_CONTRACT.pairs.length);
        const resolved = resolveTokens({ preset, colorMode, density });
        for (const pair of report.pairs) {
          assert.ok(TOKEN_NAMES.includes(pair.foreground) && TOKEN_NAMES.includes(pair.background));
          assert.ok(pair.ratio >= pair.min, pair.id + ' ratio ' + pair.ratio + ' < ' + pair.min);
          const expected = localContrast(resolved.tokens[pair.foreground], resolved.tokens[pair.background]);
          assert.ok(Math.abs(pair.ratio - Math.round(expected * 100) / 100) < 0.011);
          if (pair.id.startsWith('text.') || pair.id.startsWith('action.') || pair.id.startsWith('text.inverse')) {
            assert.ok(pair.min >= 4.5, pair.id + ' text minimum');
          } else {
            assert.ok(pair.min >= 3, pair.id + ' UI minimum');
          }
        }
      }
    }
  }
});

test('module family/variant IDs are stable, unique and preset-scoped', () => {
  assert.deepEqual(MODULE_FAMILY_IDS, ['header', 'hero', 'services', 'about', 'contact', 'cta', 'footer']);
  assert.equal(MODULE_FAMILIES.length, 7);
  assert.equal(MODULE_VARIANTS.length, 14);
  assert.equal(MODULE_IDS.length, 14);
  assert.equal(new Set(MODULE_IDS).size, MODULE_IDS.length);
  for (const family of MODULE_FAMILIES) {
    assert.match(family.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(family.variants.length >= 2, family.id + ' needs variants');
    assert.ok(['shell', 'content'].includes(family.kind));
    assert.ok(family.bindings.length >= 1);
    assert.equal(family.defaultPage, family.kind === 'shell' ? 'all' : 'index');
    assert.equal(family.required, family.id === 'header' || family.id === 'footer');
    for (const variant of family.variants) {
      assert.match(variant.id, MODULE_ID_PATTERN);
      assert.equal(variant.id, family.id + '.' + variant.variant);
      assert.equal(MODULE_VARIANT_INDEX[variant.id], variant);
      assert.ok(variant.label.length > 2 && variant.description.length > 10);
      assert.equal(findModuleVariant(variant.id), variant);
      for (const binding of variant.bindings) {
        assert.ok(['name', 'tagline', 'about', 'services', 'contactEmail', 'contactForm'].includes(binding),
          'unexpected module binding: ' + binding);
      }
    }
    assert.equal(findModuleFamily(family.id), family);
  }
  assert.equal(findModuleVariant('hero.missing'), null);
  assert.equal(findModuleFamily('missing'), null);
  assert.equal(MODULE_RULES.maxModulesPerSpec, 12);
  assert.deepEqual(MODULE_RULES.requiredFamilies, ['header', 'footer']);
  assert.equal(MODULE_RULES.heroPosition, 'first-content');
  assert.equal(MODULE_RULES.contactPosition, 'last-content');
  assert.equal(MODULE_RULES.maxFamilyPerPage, 1);
  assert.deepEqual(MODULE_RULES.pageIds, PAGE_IDS);

  for (const preset of PRESET_IDS) {
    const defaults = PRESETS[preset].defaultModules;
    assert.equal(defaults[0], preset === 'fieldnote' ? 'header.centered' : 'header.bar');
    assert.equal(defaults[defaults.length - 1], preset === 'fieldnote' ? 'footer.minimal' : 'footer.columns');
    const spec = {
      ...clone(preset === 'fieldnote' ? fieldnoteSpec : { ...signalSpec, layout: 'single-page', modules: clone(fieldnoteSpec.modules) }),
      version: 2,
      preset,
      modules: defaults.map(id => ({ id }))
    };
    assert.equal(validateSiteSpecV2(spec).ok, true, preset + ' default modules should validate');
  }
});

test('site-spec versioning keeps legacy v1 frozen and gates v2 explicitly', () => {
  assert.equal(SITE_SPEC_SCHEMA, 'launch-and-own/site-spec');
  assert.equal(LEGACY_SITE_SPEC_VERSION, 1);
  assert.equal(CURRENT_SITE_SPEC_VERSION, 2);
  assert.deepEqual(Object.keys(SITE_SPEC_VERSIONS).sort(), ['1', '2']);
  assert.deepEqual(SITE_SPEC_VERSIONS[1].fields, ['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']);
  assert.equal(SITE_SPEC_VERSIONS[2].versionField, 'required');
  assert.equal(SITE_SPEC_VERSIONS[2].unknownKeys, 'rejected');
  assert.deepEqual(SITE_SPEC_V2_ALLOWED_KEYS, [
    'version', 'name', 'tagline', 'about', 'services', 'contactEmail',
    'preset', 'colorMode', 'density', 'layout', 'modules'
  ]);
  assert.deepEqual(SITE_SPEC_V2_FIELDS.map(field => field.name), SITE_SPEC_V2_ALLOWED_KEYS);
  assert.ok(VERSION_DISPATCH_RULES.length >= 5);
  assert.ok(VERSION_DISPATCH_RULES.some(rule => /never silently upgraded/i.test(rule)));
  assert.equal(LEGACY_DEFAULTS.tagline, 'A welcoming place to discover what we do');
  assert.equal(SITE_SPEC_V2_DEFAULTS.layout, 'single-page');

  const legacyClassification = classifySiteSpecVersion(legacySpec);
  assert.equal(legacyClassification.version, 1);
  assert.equal(legacyClassification.family, 'legacy');
  assert.equal(legacyClassification.explicit, false);
  assert.equal(legacyClassification.renderer, 'site/render-site.mjs');
  const explicitV1 = classifySiteSpecVersion({ version: 1, ...legacySpec });
  assert.equal(explicitV1.version, 1);
  assert.equal(explicitV1.explicit, true);
  for (const spec of [fieldnoteSpec, signalSpec]) {
    const classified = classifySiteSpecVersion(spec);
    assert.equal(classified.version, 2);
    assert.equal(classified.family, 'design');
    assert.equal(classified.explicit, true);
    assert.equal(validateSiteSpecV2(spec).ok, true);
  }
  for (const bad of [0, 3, '2', null, true, {}]) {
    assert.throws(
      () => classifySiteSpecVersion({ name: 'Studio', version: bad }),
      error => error instanceof SiteSpecVersionError && error.code === 'unsupported_site_spec_version'
    );
  }
  assert.throws(
    () => classifySiteSpecVersion(null),
    error => error instanceof SiteSpecVersionError && error.code === 'invalid_site_spec'
  );

  // Legacy fixture still renders through the unchanged legacy renderer.
  const normalized = normalizeSite(legacySpec);
  assert.deepEqual(Object.keys(normalized), ['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']);
  const html = renderSite(legacySpec);
  assert.equal(html, renderSite(legacySpec));
  assert.match(html, /Juniper Note/);
  assert.doesNotMatch(html, /<script\b/i);
  // Legacy normalizeSite would silently drop v2 fields; version dispatch avoids that path.
  const dropped = normalizeSite(fieldnoteSpec);
  assert.equal(Object.hasOwn(dropped, 'preset'), false);
  assert.equal(Object.hasOwn(dropped, 'modules'), false);
  // A v2 fixture is rejected by the v2 validator if it lacks version:2.
  assert.ok(codes(validateSiteSpecV2(legacySpec)).includes('unsupported_site_spec_version'));
});

test('v2 validation enforces module order, preset support, layout and authoring limits', () => {
  const base = clone(fieldnoteSpec);
  const mutate = (fn, expectedCode) => {
    const spec = clone(base);
    fn(spec);
    const result = validateSiteSpecV2(spec);
    assert.equal(result.ok, false, 'expected failure for ' + expectedCode);
    assert.ok(codes(result).includes(expectedCode),
      'expected ' + expectedCode + ', got ' + codes(result).join(', '));
  };

  mutate(spec => { spec.extra = true; }, 'unknown_field');
  mutate(spec => { spec.preset = 'neon'; }, 'unknown_preset');
  mutate(spec => { spec.colorMode = 'sepia'; }, 'unsupported_color_mode');
  mutate(spec => { spec.density = 'cozy'; }, 'unsupported_density');
  mutate(spec => { spec.layout = 'grid'; }, 'unsupported_layout');
  mutate(spec => { spec.name = ''; }, 'name_required');
  mutate(spec => { spec.name = 'N'.repeat(81); }, 'name_too_long');
  mutate(spec => { spec.tagline = 'T'.repeat(141); }, 'tagline_too_long');
  mutate(spec => { spec.about = 'A'.repeat(651); }, 'about_too_long');
  mutate(spec => { spec.services = 'One\nTwo'; }, 'services_invalid_type');
  mutate(spec => { spec.services = Array.from({ length: 7 }, (_, i) => 'Service ' + i); }, 'services_too_many');
  mutate(spec => { spec.services = ['']; }, 'service_empty');
  mutate(spec => { spec.services = ['S'.repeat(86)]; }, 'service_too_long');
  mutate(spec => { spec.contactEmail = 'not-an-email'; }, 'contact_email_invalid');
  mutate(spec => { spec.contactEmail = 'a'.repeat(250) + '@x.example'; }, 'contact_email_too_long');
  mutate(spec => { spec.modules = []; }, 'modules_required');
  mutate(spec => { spec.modules[1].id = 'hero.missing'; }, 'unknown_module_id');
  mutate(spec => { spec.modules[1].id = 'hero.split'; }, 'module_not_supported_by_preset');
  mutate(spec => { spec.modules[1].extra = true; }, 'unknown_module_field');
  mutate(spec => { spec.modules = spec.modules.filter(entry => entry.id !== 'header.centered'); }, 'required_shell_count');
  mutate(spec => { spec.modules = spec.modules.filter(entry => entry.id !== 'footer.minimal'); }, 'required_shell_count');
  mutate(spec => { spec.modules = [spec.modules[1], spec.modules[0], ...spec.modules.slice(2)]; }, 'header_must_be_first');
  mutate(spec => { spec.modules = [spec.modules[0], spec.modules[1], spec.modules[2], spec.modules[3], spec.modules[5], spec.modules[4]]; }, 'footer_must_be_last');
  mutate(spec => { spec.modules.splice(2, 0, { id: 'hero.editorial' }); }, 'duplicate_module');
  mutate(spec => { spec.modules.splice(2, 0, { id: 'services.stack' }); }, 'duplicate_module_family_on_page');
  mutate(spec => {
    spec.modules = [spec.modules[0], spec.modules[2], spec.modules[1], spec.modules[3], spec.modules[4], spec.modules[5]];
  }, 'hero_must_be_first_content');
  mutate(spec => {
    spec.modules = [spec.modules[0], spec.modules[1], spec.modules[2], spec.modules[4], spec.modules[3], spec.modules[5]];
  }, 'contact_must_be_last_content');
  mutate(spec => {
    spec.modules = [spec.modules[0], spec.modules[1], spec.modules[2], spec.modules[3], spec.modules[4], { id: 'cta.inline' }, spec.modules[5]];
  }, 'contact_must_be_last_content');
  mutate(spec => { spec.services = []; }, 'services_required_for_module');
  mutate(spec => { spec.modules.splice(2, 0, { id: 'about.prose', page: 'about' }); }, 'page_not_available_in_single_page');
  mutate(spec => { spec.modules[0].page = 'index'; }, 'shell_page_must_be_all');
  mutate(spec => {
    spec.layout = 'multi-page';
  }, 'missing_page_content');
  mutate(spec => {
    spec.modules = Array.from({ length: 13 }, () => ({ id: 'about.prose' }));
  }, 'too_many_modules');

  const multi = clone(signalSpec);
  assert.equal(validateSiteSpecV2(multi).ok, true);
  assert.equal(validateSiteSpecV2({ ...multi, modules: multi.modules.filter(entry => entry.page !== 'contact') }).ok, false);
  assert.ok(codes(validateSiteSpecV2({ ...multi, modules: multi.modules.filter(entry => entry.page !== 'contact') })).includes('missing_page_content'));

  // CTA ordering: a CTA after contact is rejected; a CTA before contact is valid.
  const withCta = clone(base);
  withCta.modules.splice(4, 0, { id: 'cta.inline' });
  assert.equal(validateSiteSpecV2(withCta).ok, true);
  const badCta = clone(base);
  badCta.modules.splice(5, 0, { id: 'cta.inline' });
  assert.ok(codes(validateSiteSpecV2(badCta)).includes('contact_must_be_last_content'));
});

test('route and asset rules stay within the fixed static allowlist and existing CSP', () => {
  assert.deepEqual(PAGE_IDS, ['index', 'about', 'services', 'contact']);
  assert.equal(ROUTES.length, 4);
  assert.deepEqual(ROUTE_RULES.canonicalFilePaths, [...BUNDLE_PATHS]);
  assert.deepEqual(ROUTE_RULES.outputsByLayout['single-page'], ['public/index.html']);
  assert.deepEqual(ROUTE_RULES.outputsByLayout['multi-page'], [...BUNDLE_PATHS]);
  assert.equal(ROUTE_RULES.maxPages, 4);
  assert.equal(ROUTE_RULES.hostedOnboardingSupported['single-page'], true);
  assert.equal(ROUTE_RULES.hostedOnboardingSupported['multi-page'], false);
  assert.ok(ROUTE_RULES.pathRules.length >= 5);
  assert.ok(ROUTE_RULES.forbiddenNames.includes('_worker.js'));
  assert.ok(ROUTE_RULES.forbiddenNames.includes('_redirects'));
  assert.equal(routeForPage('about').filePath, 'public/about/index.html');
  assert.equal(routeForPage('missing'), null);

  for (const route of ROUTES) {
    assert.equal(classifyOutputPath(route.filePath).allowed, true, route.filePath);
    assert.equal(classifyOutputPath(route.filePath).routeId, route.id);
    assert.ok(ROUTE_RULES.allowedUrlPaths.includes(route.urlPath));
    for (const alias of route.urlAliases) assert.ok(ROUTE_RULES.allowedUrlPaths.includes(alias));
  }
  for (const [path, kind, reason] of [
    ['../index.html', 'forbidden', 'unsafe_path'],
    ['/public/index.html', 'forbidden', 'unsafe_path'],
    ['public/Index.html', 'forbidden', 'uppercase_path'],
    ['public/_worker.js', 'forbidden', 'hosting_config_name'],
    ['public/functions/index.js', 'forbidden', 'hosting_config_name'],
    ['public/extra/index.html', 'forbidden', 'route_not_allowlisted'],
    ['public/assets/' + 'a'.repeat(64) + '.png', 'reserved-asset', 'assets_disabled'],
    ['', 'forbidden', 'empty_path']
  ]) {
    const result = classifyOutputPath(path);
    assert.equal(result.allowed, false, path);
    assert.equal(result.kind, kind, path);
    assert.equal(result.reason, reason, path);
  }

  assert.equal(ASSET_RULES.enabled, false);
  assert.equal(ASSET_RULES.status, 'disabled-pending-asset-contract');
  assert.equal(ASSET_RULES.contentAddressed, true);
  assert.equal(ASSET_RULES.requiresDigestMatch, true);
  assert.equal(ASSET_RULES.rightsStatusOwner, 'WS3');
  assert.deepEqual(ASSET_RULES.remoteOriginsAllowed, []);
  assert.ok(ASSET_RULES.forbiddenSchemes.includes('https:'));
  assert.ok(ASSET_RULES.forbiddenSchemes.includes('data:'));
  assert.ok(ASSET_RULES.forbiddenSchemes.includes('javascript:'));
  assert.ok(ASSET_RULES.forbiddenPatterns.includes('url('));
  assert.ok(ASSET_RULES.forbiddenPatterns.includes('@import'));
  assert.ok(ASSET_RULES.excludedExtensions.includes('svg'));
  const assetPattern = new RegExp(ASSET_RULES.futurePathPattern);
  assert.equal(assetPattern.test('/assets/' + 'a'.repeat(64) + '.png'), true);
  assert.equal(assetPattern.test('/assets/' + 'a'.repeat(64) + '.webp'), true);
  assert.equal(assetPattern.test('/assets/' + 'a'.repeat(63) + '.png'), false);
  assert.equal(assetPattern.test('/assets/' + 'A'.repeat(64) + '.png'), false);
  assert.equal(assetPattern.test('/assets/' + 'a'.repeat(64) + '.svg'), false);
  assert.equal(assetPattern.test('/assets/../' + 'a'.repeat(64) + '.png'), false);
  assert.equal(assetPattern.test('https://example.com/' + 'a'.repeat(64) + '.png'), false);
  assert.equal(isAllowedAssetPath('/assets/' + 'a'.repeat(64) + '.png'), false, 'assets disabled in M0/M1');

  assert.equal(CSP_CONTRACT.defaultSource, "'none'");
  assert.equal(CSP_CONTRACT.styleSource, "'unsafe-inline'");
  assert.deepEqual(CSP_CONTRACT.baseDirectives['script-src'], ['https://static.cloudflareinsights.com']);
  assert.ok(CSP_CONTRACT.contactFormAdditions['script-src'].includes('https://challenges.cloudflare.com'));
  const rendered = renderCspDirectives(CSP_CONTRACT.baseDirectives);
  assert.match(rendered, /default-src 'none'/);
  assert.match(rendered, /style-src 'unsafe-inline'/);
  assert.match(rendered, /form-action 'none'/);
  const legacyHtml = renderSite(legacySpec);
  assert.match(legacyHtml, /default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; script-src https:\/\/static\.cloudflareinsights\.com/);
  assert.match(legacyHtml, /connect-src &#39;self&#39; https:\/\/cloudflareinsights\.com/);
  const formHtml = renderSite(legacySpec, {
    contactForm: { workerUrl: 'https://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' }
  });
  assert.match(formHtml, /https:\/\/challenges\.cloudflare\.com/);
  assert.match(formHtml, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
});

test('scoped CSS and deterministic instance IDs are opaque and validated', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  for (const sample of ['café ☕', 'a'.repeat(1000), 'launch-and-own/scope/v1\nsite:alder-rye-fixture\nroot\n']) {
    assert.equal(sha256Hex(sample), nodeSha256(sample));
  }

  assert.equal(SCOPE_SEED_VERSION, 'launch-and-own/scope/v1');
  assert.equal(SCOPE_ATTRIBUTE, 'data-lo-scope');
  assert.ok(INSTANCE_ID_PATTERN.test('lo-0123456789ab'));
  assert.ok(SCOPE_KEY_PATTERN.test('site:ok'));
  assert.ok(SLOT_PATTERN.test('root'));
  assert.equal(isValidScopeKey('site:alder-rye-fixture'), true);
  assert.equal(isValidScopeKey('job:abc-123'), true);
  for (const bad of ['hello@alder-rye.example', 'Site:Upper', 'has space', 'ab', 'site:token-123', 'site:secret', 'ghp_abcdef', '']) {
    assert.equal(isValidScopeKey(bad), false, 'must reject scope key: ' + bad);
  }
  assert.equal(isValidSlot('root'), true);
  assert.equal(isValidSlot('header'), true);
  assert.equal(isValidSlot('footer'), true);
  assert.equal(isValidSlot('index:01'), true);
  assert.equal(isValidSlot('main'), false);
  assert.equal(isValidSlot('index:1'), false);
  assert.throws(() => scopeSeed({ scopeKey: 'hello@example.com', slot: 'root' }));
  assert.throws(() => scopeSeed({ scopeKey: 'site:ok', slot: 'main' }));
  assert.throws(() => scopeSeed({ scopeKey: 'site:ok', slot: 'root', moduleId: 42 }));

  const seen = new Set();
  for (const item of scopeFixture.cases) {
    const derived = deriveInstanceId({ scopeKey: item.scopeKey, slot: item.slot, moduleId: item.moduleId });
    assert.equal(derived, item.instanceId, item.id);
    assert.match(derived, INSTANCE_ID_PATTERN);
    assert.equal(validateInstanceId(derived), true);
    assert.equal(seen.has(derived), false, 'duplicate instance id for ' + item.id);
    seen.add(derived);
    const independent = 'lo-' + nodeSha256(
      [SCOPE_SEED_VERSION, item.scopeKey, item.slot, item.moduleId].join('\n')
    ).slice(0, 12);
    assert.equal(derived, independent, 'independent SHA-256 mismatch for ' + item.id);
    assert.equal(derived.includes('alder') || derived.includes('northline'), false, 'instance ID must not leak scope key');
    assert.equal(scopeSelector(derived), '[data-lo-scope="' + derived + '"]');
  }
  assert.throws(() => scopeSelector('lo-xyz'));
  assert.equal(validateInstanceId('lo-ABCDEF012345'), false);
  assert.equal(validateInstanceId('lo-0123456789ab'), true);

  const rootId = scopeFixture.cases.find(item => item.id === 'fieldnote.root').instanceId;
  assert.ok(scopedCssFixture.includes(scopeSelector(rootId)), 'scoped CSS fixture must use derived root ID');
  assert.doesNotMatch(scopedCssFixture, /lo-PLACEHOLDER/);
  const vars = resolveTokens({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' }).cssVars;
  const valid = validateScopedCss(scopedCssFixture, { instanceId: rootId, allowedVars: vars });
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.ok, true);

  const expectErrors = (css, instanceId, expectedCode, options = {}) => {
    const result = validateScopedCss(css, { instanceId, ...options });
    assert.equal(result.ok, false, 'expected failure ' + expectedCode);
    assert.ok(result.errors.some(error => error.startsWith(expectedCode)),
      'expected ' + expectedCode + ', got ' + result.errors.join(', '));
  };
  const scope = scopeSelector(rootId);
  expectErrors('.lo-x{color:var(--lo-text-primary)}', rootId, 'unscoped_selector');
  expectErrors(':root{--lo-text-primary:#000000}', rootId, 'unscoped_selector');
  expectErrors(scope + '{color:var(--lo-text-primary)!important}', rootId, 'forbidden_important');
  expectErrors(scope + '{background:url(https://example.com/a.png)}', rootId, 'forbidden_url');
  expectErrors('@import url(https://example.com/a.css);' + scope + '{color:var(--lo-text-primary)}', rootId, 'forbidden_at_import');
  expectErrors(scope + '{color:#ffffff}', rootId, 'raw_color_outside_tokens');
  expectErrors(scope + '{color:var(--custom)}', rootId, 'non_token_var');
  expectErrors(scope + '{--custom:1px}', rootId, 'non_token_custom_property');
  expectErrors(scope + '{color:var(--lo-unknown-token)}', rootId, 'unknown_token', { allowedVars: vars });
  expectErrors(scope + '{--lo-unknown-token:#ffffff}', rootId, 'unknown_token', { allowedVars: vars });
  expectErrors('@font-face{font-family:x;src:local(x)}' + scope + '{color:var(--lo-text-primary)}', rootId, 'forbidden_font_face');
  expectErrors(scope + 'x{color:var(--lo-text-primary)}', rootId, 'malformed_scope_prefix');
  expectErrors('', rootId, 'empty_css');
  expectErrors(scope + '{color:var(--lo-text-primary)}', 'lo-bad', 'invalid_instance_id');
  expectErrors(scope + '{color:var(--lo-text-primary)}', rootId, 'unknown_token', { allowedVars: {} });
  expectErrors(scope + '{color:var(--lo-unknown-token)}', rootId, 'unknown_token', { allowedVars: {} });
  assert.ok(SCOPED_CSS_RULES.rules.length >= 6);
  assert.match(SCOPED_CSS_RULES.instanceIdDerivation, /SHA-256/);
  assert.ok(SCOPED_CSS_RULES.rules.some(rule => /prefers-reduced-motion/.test(rule)));
  assert.ok(SCOPED_CSS_RULES.rules.some(rule => /data-lo-scope/.test(rule)));
  assert.ok(SCOPED_CSS_RULES.rules.some(rule => /var\(--lo-\*\)/.test(rule)));
});

const scopedCssProbe = () => {
  const instanceId = scopeFixture.cases.find(item => item.id === 'fieldnote.root').instanceId;
  const allowedVars = resolveTokens({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' }).cssVars;
  const check = css => validateScopedCss(css, { instanceId, allowedVars });
  return {
    scope: scopeSelector(instanceId),
    instanceId,
    allowedVars,
    accepts: css => assert.deepEqual(check(css).errors, [], css),
    rejects: (css, code) => {
      const result = check(css);
      assert.equal(result.ok, false, 'must reject: ' + css);
      assert.ok(result.errors.some(error => error.startsWith(code)),
        css + ' expected ' + code + ', got ' + result.errors.join(', '));
    }
  };
};

test('F-001: scoped CSS cannot terminate the inline style element', () => {
  const { scope, accepts, rejects } = scopedCssProbe();
  for (const tag of ['</style>', '</STYLE>', '</StYlE >', '</style/', '</sTyLe\n>']) {
    rejects(scope + '{content:"' + tag + '<p>outside"}', 'forbidden_style_terminator');
    rejects('/* ' + tag + '<p>outside */' + scope + '{color:var(--lo-text-primary)}', 'forbidden_style_terminator');
  }
  accepts("/* it's fine */" + scope + ' .a::before{content:"/* a; b */"}');
});

test('scoped CSS strings and escapes cannot hide rules from the validator', () => {
  const { scope, rejects } = scopedCssProbe();
  rejects(scope + '{content:"/*"} .outside{color:red} ' + scope + '{content:"*/"}', 'unscoped_selector');
  rejects(scope + '{content:"{" } .outside{color:red}}', 'forbidden_string');
  rejects(scope + '{content:"a\n}', 'forbidden_string');
  rejects(scope + '{background:\\75rl(https://example.com/a.png)}', 'forbidden_escape');
});

test('F-002: scoped selectors only match the instance root or its descendants', () => {
  const { scope, accepts, rejects } = scopedCssProbe();
  const body = '{color:var(--lo-text-primary)}';
  for (const rest of [
    ' + .outside', ' ~ .outside', '+.outside', '~.outside', ':hover + .outside', '.a ~ .outside',
    '[title="]"] + .outside', ':not(:is(.a)) ~ .outside', ' + .outside .child', '/**/ + .outside'
  ]) {
    rejects(scope + rest + body, 'selector_escapes_scope');
    rejects('@media (min-width: 1px){' + scope + ' .a, ' + scope + rest + body + '}', 'selector_escapes_scope');
  }
  rejects(scope + ':is(.a,' + scope + ' ) + .outside' + body, 'malformed_selector');
  rejects(scope + '{a:has(&){color:red}}', 'nested_rule');
  for (const rest of [
    '', ' .a', ' > .a', '>.a', ':hover > .a', '.a .b', ' .a + .b', ' > .a ~ .b',
    '[title="a + b"] .c', ':not(.a + .b) .c'
  ]) accepts(scope + rest + body);
});

test('F-003: token declarations need the exact scope root and the resolved value', () => {
  const { scope, instanceId, allowedVars, accepts, rejects } = scopedCssProbe();
  const resolved = '--lo-text-primary:' + allowedVars['--lo-text-primary'];
  rejects(scope + '{--lo-text-primary:#ffffff}', 'token_value_mismatch');
  rejects(scope + '{--lo-text-primary:var(--lo-surface-page)}', 'token_value_mismatch');
  rejects('@media (min-width: 1px){' + scope + '{--lo-text-primary:#ffffff}}', 'token_value_mismatch');
  for (const rest of [' .a', ' > .a', ':hover', '.a', ', ' + scope + ' .a']) {
    rejects(scope + rest + '{' + resolved + '}', 'token_outside_scope_root');
    rejects(scope + rest + '{--lo-text-primary:#ffffff}', 'token_outside_scope_root');
  }
  rejects(scope + '{a:hover{--lo-text-primary:white}}', 'nested_rule');
  accepts(scope + '{' + resolved + '}');
  accepts(scope + '{' + Object.entries(allowedVars).map(([name, value]) => name + ':' + value).join(';') + '}');
  const unverified = validateScopedCss(scope + '{' + resolved + '}', { instanceId });
  assert.deepEqual(unverified.errors, ['unverified_token:--lo-text-primary']);
});

test('fixtures are valid, fictional, version-appropriate and free of secrets', () => {
  for (const spec of [fieldnoteSpec, signalSpec]) {
    const result = validateSiteSpecV2(spec);
    assert.deepEqual(result.errors, [], JSON.stringify(result.errors));
    assert.equal(spec.version, 2);
    assert.ok(PRESET_IDS.includes(spec.preset));
    assert.ok(COLOR_MODES.includes(spec.colorMode));
    assert.ok(DENSITY_MODES.includes(spec.density));
    assert.ok(ROUTE_RULES.allowedLayouts.includes(spec.layout));
    assert.ok(spec.services.length >= 1 && spec.services.length <= 6);
    assert.match(spec.contactEmail, /@[a-z0-9-]+\.example$/);
    for (const value of [spec.name, spec.tagline, spec.about, ...spec.services]) {
      assert.doesNotMatch(value, /<[^>]+>|https?:\/\//i, 'fixture copy must be plain text without URLs/HTML');
    }
    assert.equal(PRESETS[spec.preset].supportedModuleIds.includes(spec.modules[0].id), true);
  }
  assert.equal(fieldnoteSpec.layout, 'single-page');
  assert.deepEqual(fieldnoteSpec.modules.map(entry => entry.id), PRESETS.fieldnote.defaultModules);
  assert.equal(signalSpec.layout, 'multi-page');
  assert.deepEqual(ROUTE_RULES.outputsByLayout[signalSpec.layout], [...BUNDLE_PATHS]);
  for (const page of PAGE_IDS) {
    assert.ok(signalSpec.modules.some(entry => entry.page === page && MODULE_VARIANT_INDEX[entry.id].kind === 'content'),
      'signal multi-page fixture must cover page ' + page);
  }
  assert.equal(classifySiteSpecVersion(legacySpec).version, 1);
  assert.equal(normalizeSite(legacySpec).name, legacySpec.name);

  const serialized = JSON.stringify({ fieldnoteSpec, signalSpec, legacySpec, resolvedFixture, scopeFixture, provenanceFixture });
  assert.doesNotMatch(serialized, /gh[pousr]_[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(serialized, /github_pat_[A-Za-z0-9_]{20,}/);
  assert.doesNotMatch(serialized, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(serialized, /(?:client_secret|token_encryption_key|api_token|password)\s*[:=]\s*["'][^"']+/i);
  assert.doesNotMatch(serialized, /Bearer\s+[A-Za-z0-9._-]{20,}/);
  const emails = serialized.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}/g) ?? [];
  assert.ok(emails.length >= 3);
  for (const email of emails) assert.match(email, /\.example$/, 'fixtures must use fictional .example emails: ' + email);
});

test('provenance is deterministic, digest-bound and excludes customer copy and scope keys', () => {
  assert.equal(PROVENANCE_SCHEMA, 'launch-and-own/design-provenance');
  assert.equal(PROVENANCE_VERSION, 1);
  assert.equal(PROVENANCE_CONTRACT.schema, PROVENANCE_SCHEMA);
  assert.deepEqual([...PROVENANCE_CONTRACT.exclusions].sort(), [
    'contactEmail values', 'name', 'owner/account ids', 'provider tokens', 'scopeKey',
    'services', 'tagline', 'about', 'form submissions'
  ].sort());
  assert.match(PROVENANCE_CONTRACT.digestRule, /SHA-256/);
  assert.match(PROVENANCE_CONTRACT.digestRule, /canonical JSON/);

  const expected = provenanceFixture.fixtures;
  for (const [name, spec] of [
    ['site-spec-v2.fieldnote.json', fieldnoteSpec],
    ['site-spec-v2.signal.json', signalSpec]
  ]) {
    const provenance = buildProvenance(spec);
    assert.deepEqual(provenance, expected[name]);
    assert.deepEqual(Object.keys(provenance).sort(), [...PROVENANCE_CONTRACT.fields].sort());
    assert.equal(provenance.specVersion, 2);
    assert.equal(provenance.assetStatus, 'none');
    assert.equal(provenance.source, 'generated');
    assert.equal(provenance.renderer, PROVENANCE_CONTRACT.renderer);
    assert.equal(provenance.rendererVersion, PROVENANCE_CONTRACT.rendererVersion);
    assert.match(provenance.specDigest, /^[a-f0-9]{64}$/);
    const canonical = canonicalJson(spec);
    assert.equal(canonicalSpecJson(spec), canonical);
    assert.equal(provenance.specDigest, specDigest(spec));
    assert.equal(provenance.specDigest, nodeSha256(canonical));
    assert.equal(JSON.stringify(provenance).includes(spec.contactEmail), false);
    assert.equal(JSON.stringify(provenance).includes(spec.name), false);
    assert.equal(JSON.stringify(provenance).includes('scopeKey'), false);
    assert.equal(JSON.stringify(provenance).includes('alder-rye-fixture'), false);
    // Modules carry normalized pages.
    assert.ok(provenance.modules.every(entry => entry.id && entry.page));
  }
  // Key order does not change canonical JSON/digest.
  const reversed = Object.fromEntries(Object.entries(fieldnoteSpec).reverse());
  assert.equal(canonicalJson(reversed), canonicalJson(fieldnoteSpec));
  assert.equal(specDigest(reversed), specDigest(fieldnoteSpec));
  // Any content change changes the digest.
  assert.notEqual(specDigest({ ...fieldnoteSpec, tagline: 'Changed' }), specDigest(fieldnoteSpec));
  assert.throws(() => buildProvenance({ ...fieldnoteSpec, preset: 'neon' }), /invalid v2 site spec/);
  assert.ok(PRIVACY_CONTRACT.dataMinimisation.length >= 4);
  assert.ok(PRIVACY_CONTRACT.dataMinimisation.some(rule => /cookies|localStorage/i.test(rule)));
  assert.ok(PRIVACY_CONTRACT.dataMinimisation.some(rule => /remote fonts/i.test(rule)));
  assert.match(PRIVACY_CONTRACT.scopeKey.rule, /SHA-256/);
  assert.deepEqual(PRIVACY_CONTRACT.externalRequests.default, []);
  assert.ok(PRIVACY_CONTRACT.externalRequests.analytics.includes('https://static.cloudflareinsights.com'));
  assert.ok(PRIVACY_CONTRACT.externalRequests.contactForm.includes('https://challenges.cloudflare.com'));
  assert.match(PRIVACY_CONTRACT.fixtures.rule, /fictional/i);
});

test('authoring standards and review checklist cover the WS2 requirement', () => {
  for (const section of ['content', 'structure', 'visual', 'accessibility', 'routesAndAssets', 'privacyAndProvenance']) {
    assert.ok(Array.isArray(AUTHORING_STANDARDS[section]) && AUTHORING_STANDARDS[section].length >= 2,
      'missing/empty standards section: ' + section);
    for (const rule of AUTHORING_STANDARDS[section]) {
      assert.ok(rule.id && rule.rule.length > 20 && rule.enforcement.length > 10, section + ' incomplete rule');
    }
  }
  assert.equal(new Set(AUTHORING_RULE_IDS).size, AUTHORING_RULE_IDS.length);
  for (const id of ['plain-text-only', 'bounded-copy', 'explicit-v2', 'required-shell', 'single-hero',
    'tokens-only', 'contrast-aa', 'motion-restraint', 'scoped-css', 'route-allowlist', 'no-assets-yet',
    'no-secrets-in-spec', 'provenance-excludes-copy']) {
    assert.ok(AUTHORING_RULE_IDS.includes(id), 'missing authoring rule ' + id);
  }
  assert.equal(new Set(REVIEW_CHECKLIST.map(item => item.id)).size, REVIEW_CHECKLIST.length);
  for (const id of ['two-distinct-presets', 'semantic-tokens', 'module-ids', 'site-spec-versioning',
    'route-asset-rules', 'fixtures', 'authoring-standards', 'privacy-provenance', 'scoped-css-instance-ids',
    'no-shared-edits', 'owner-approval-gate']) {
    const item = REVIEW_CHECKLIST.find(entry => entry.id === id);
    assert.ok(item, 'missing checklist item ' + id);
    assert.ok(item.requirement.length > 15 && item.evidence.length > 5);
  }
  // Fixtures satisfy the content authoring limits.
  for (const spec of [fieldnoteSpec, signalSpec]) {
    assert.ok(spec.name.length <= 80 && spec.name.length >= 1);
    assert.ok(spec.tagline.length <= 140);
    assert.ok(spec.about.length <= 650);
    assert.ok(spec.services.every(service => service.length <= 85));
    assert.ok(spec.modules.length <= MODULE_RULES.maxModulesPerSpec);
  }
});

test('documentation records direction, contract boundaries and verification', () => {
  assert.match(doc, /^# WS2/m);
  assert.match(doc, /proposed/i);
  assert.match(doc, /awaiting owner approval/i);
  assert.ok(doc.includes('issues/313'));
  assert.ok(doc.includes('issues/317'));
  assert.ok(doc.includes('src/ws2-define'));
  assert.ok(doc.includes('tests/ws2-define-check.mjs'));
  for (const name of REQUIRED_FIXTURES) assert.ok(doc.includes(name), 'doc missing fixture ' + name);
  for (const preset of PRESET_IDS) assert.ok(doc.includes(preset), 'doc missing preset ' + preset);
  for (const mode of COLOR_MODES) assert.ok(doc.includes(mode), 'doc missing color mode ' + mode);
  for (const group of TOKEN_GROUPS) assert.ok(doc.includes(group), 'doc missing token group ' + group);
  for (const moduleId of ['header.bar', 'header.centered', 'hero.editorial', 'hero.split', 'services.stack',
    'services.grid', 'about.prose', 'about.split', 'contact.direct', 'contact.form', 'cta.inline', 'cta.band',
    'footer.minimal', 'footer.columns']) {
    assert.ok(doc.includes(moduleId), 'doc missing module id ' + moduleId);
  }
  assert.ok(doc.includes('version: 2'));
  assert.ok(doc.includes('single-page'));
  assert.ok(doc.includes('multi-page'));
  assert.ok(doc.includes('/assets/'));
  assert.ok(doc.includes('data-lo-scope'));
  assert.ok(doc.includes('--lo-'));
  assert.ok(doc.includes('SHA-256'));
  assert.ok(doc.includes('privacy') || doc.includes('Privacy'));
  assert.ok(doc.includes('provenance') || doc.includes('Provenance'));
  assert.ok(doc.includes('authoring') || doc.includes('Authoring'));
  assert.ok(doc.includes('node --test tests/ws2-define-check.mjs'));
  assert.match(doc, /no implementation/i);
  assert.match(doc, /WS3/);
  assert.match(doc, /owner/i);
  assert.match(doc, /no shared|shared files|not edited|untouched/i);
});
