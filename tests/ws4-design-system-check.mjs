// WS4 design-system verification (hub #313, work thread #328).
//
// Proves the original design tokens, two contrasting appearance presets,
// light/dark color modes, configurable branding, scoped styles and accessible
// reusable primitives work and satisfy responsive, contrast and safety
// contracts. Runs offline with Node built-ins only; no provider, route or
// shared runtime change.
//
// Run: node --test tests/ws4-design-system-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as design from '../packages/site-spec/index.mjs';
import {
  ALLOWED_CLASSES,
  validateRenderedHtml,
  scanSecrets
} from '../src/ws3-define/index.mjs';
import {
  COLOR_MODES,
  DENSITY_MODES,
  PRESET_IDS,
  TOKEN_NAMES,
  TOKEN_DEFINITIONS,
  CONTRAST_CONTRACT,
  deriveInstanceId,
  scopeSelector,
  validateScopedCss
} from '../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const CORE_FILES = [
  'packages/site-spec/index.mjs',
  'packages/site-spec/design-system/index.mjs',
  'packages/site-spec/design-system/tokens.mjs',
  'packages/site-spec/design-system/styles.mjs',
  'packages/site-spec/design-system/primitives.mjs',
  'packages/site-spec/design-system/system.mjs'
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

function assertAllClassesAllowed(html) {
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    for (const className of match[1].split(/\s+/).filter(Boolean)) {
      assert.ok(ALLOWED_CLASSES.includes(className), 'class must be WS3-allowlisted: ' + className);
    }
  }
}

function styleContent(html) {
  const match = html.match(/<style>([\s\S]*?)<\/style>/);
  assert.ok(match, 'rendered page must contain one inline style block');
  return match[1];
}

function mediaBlock(css, query) {
  const header = '@media ' + query + ' {';
  const start = css.indexOf(header);
  if (start < 0) return '';
  let index = start + header.length;
  let depth = 1;
  while (index < css.length && depth > 0) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}') depth -= 1;
    index += 1;
  }
  return css.slice(start, index);
}

test('design-system metadata, required primitive families and pure core package', () => {
  assert.equal(design.DESIGN_SYSTEM_SCHEMA, 'launch-and-own/design-system');
  assert.equal(design.DESIGN_SYSTEM_VERSION, 1);
  assert.deepEqual(design.PRESET_IDS, ['fieldnote', 'signal']);
  assert.deepEqual(design.COLOR_MODES, ['light', 'dark']);
  assert.deepEqual(design.DENSITY_MODES, ['comfortable', 'compact']);
  assert.deepEqual([...design.PRIMITIVE_FAMILIES].sort(), [
    'button',
    'cards',
    'focus',
    'layout',
    'media',
    'reduced-motion',
    'surface',
    'typography'
  ]);
  assert.deepEqual(design.CLASS_CONTRACT.classes, ALLOWED_CLASSES);
  assert.ok(design.DESIGN_TOKENS.every(entry => entry.cssVar.startsWith('--lo-')));

  for (const name of design.PRIMITIVE_NAMES) {
    assert.equal(typeof design[name], 'function', 'missing exported primitive ' + name);
  }
  for (const family of design.PRIMITIVE_FAMILIES) {
    assert.ok(Object.hasOwn(design.PRIMITIVES, family), 'missing primitive family ' + family);
    assert.ok(Object.keys(design.PRIMITIVES[family]).length >= 1, family + ' must expose a primitive');
  }

  for (const file of CORE_FILES) {
    assert.ok(existsSync(join(ROOT, file)), file + ' must exist');
    const source = read(file);
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      assert.match(
        specifier,
        /^(?:\.\/(?:[\w-]+\.mjs|[\w-]+\/index\.mjs)|\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/,
        file + ' has an unexpected import: ' + specifier
      );
    }
  }
});

test('two contrasting original presets resolve light/dark modes, densities and defaults', () => {
  const fieldnote = design.resolveAppearance({ preset: 'fieldnote' });
  const signal = design.resolveAppearance({ preset: 'signal' });
  assert.equal(fieldnote.colorMode, 'light');
  assert.equal(fieldnote.density, 'comfortable');
  assert.equal(signal.colorMode, 'dark');
  assert.equal(signal.density, 'compact');
  assert.equal(fieldnote.presetName, 'Fieldnote');
  assert.equal(signal.presetName, 'Signal');
  assert.notEqual(fieldnote.direction, signal.direction);
  assert.notDeepEqual(fieldnote.tokens, signal.tokens);
  assert.notEqual(
    fieldnote.tokens['surface.page'].toUpperCase(),
    signal.tokens['surface.page'].toUpperCase()
  );
  assert.notEqual(
    fieldnote.tokens['type.lineHeightTight'],
    signal.tokens['type.lineHeightTight']
  );
  assert.ok(Number(fieldnote.tokens['radius.md'].replace('px', '')) >
    Number(signal.tokens['radius.md'].replace('px', '')));
  const darkFieldnote = design.resolveAppearance({ preset: 'fieldnote', colorMode: 'dark' });
  const lightFieldnote = design.resolveAppearance({ preset: 'fieldnote', colorMode: 'light' });
  assert.notEqual(darkFieldnote.tokens['surface.page'], lightFieldnote.tokens['surface.page']);
  assert.notEqual(darkFieldnote.tokens['text.primary'], lightFieldnote.tokens['text.primary']);

  assert.equal(design.resolveAppearance().preset, 'fieldnote');
  assert.equal(Object.keys(fieldnote.tokens).length, TOKEN_NAMES.length);
  assert.equal(Object.keys(fieldnote.cssVars).length, TOKEN_DEFINITIONS.length);
  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      for (const density of DENSITY_MODES) {
        const appearance = design.resolveAppearance({ preset, colorMode, density });
        assert.deepEqual(Object.keys(appearance.tokens), [...TOKEN_NAMES]);
        assert.deepEqual(Object.keys(appearance.cssVars), TOKEN_DEFINITIONS.map(entry => entry.cssVar));
        assert.equal(appearance.contrast.passes, true);
        assert.equal(appearance.contrast.pairs.length, CONTRAST_CONTRACT.pairs.length);
        const tokens = design.resolveTokens({ preset, colorMode, density });
        assert.deepEqual(appearance.tokens, tokens.tokens);
        assert.deepEqual(appearance.cssVars, tokens.cssVars);
        for (const name of ['motion.durationFast', 'motion.durationBase', 'motion.durationSlow']) {
          assert.ok(Number(appearance.tokens[name].replace('ms', '')) <= 420);
        }
        assert.equal(appearance.tokens['motion.reducedDuration'], '0ms');
        assert.equal(appearance.tokens['motion.reducedEase'], 'linear');
        assert.ok(Number(appearance.tokens['density.touchTarget'].replace('px', '')) >= 44);
      }
    }
  }
  for (const name of ['type.displaySize', 'type.h2Size']) {
    for (const preset of PRESET_IDS) {
      assert.match(design.PRESETS[preset].tokens[name], /^clamp\(/, name + ' must be fluid');
    }
  }
});

test('appearance validation rejects invalid presets, modes, densities and fields', () => {
  assert.throws(() => design.resolveAppearance({ preset: 'neon' }), error => {
    assert.equal(error.name, 'DesignSystemError');
    assert.equal(error.code, 'unknown_preset');
    return true;
  });
  assert.throws(
    () => design.resolveAppearance({ preset: 'fieldnote', colorMode: 'sepia' }),
    error => error.code === 'unsupported_color_mode'
  );
  assert.throws(
    () => design.resolveAppearance({ preset: 'fieldnote', density: 'cozy' }),
    error => error.code === 'unsupported_density'
  );
  assert.throws(
    () => design.resolveAppearance({ preset: 'fieldnote', extra: true }),
    error => error.code === 'unknown_appearance_field'
  );
  assert.equal(design.validateAppearance({ preset: 'neon' }).ok, false);
  assert.equal(design.validateAppearance({ preset: 'fieldnote', branding: 'gold' }).ok, false);
  assert.throws(
    () => design.resolveAppearance({
      preset: 'fieldnote',
      branding: { name: 'Bad <script>', accent: '#123456' }
    }),
    error => ['forbidden_markup', 'invalid_branding', 'branding_contrast_failed'].includes(error.code)
  );
  assert.throws(
    () => design.resolveAppearance({ preset: 'fieldnote', branding: { accent: '#abc' } }),
    error => error.code === 'invalid_color'
  );
  assert.throws(
    () => design.resolveAppearance({ preset: 'fieldnote', branding: { accentForeground: '#ffffff' } }),
    error => error.code === 'accent_foreground_without_accent'
  );
  assert.throws(
    () => design.resolveAppearance({ preset: 'fieldnote', branding: { unknown: 'x' } }),
    error => error.code === 'unknown_branding_field'
  );
});

test('configurable branding overrides only semantic tokens and rejects low-contrast brands', () => {
  const branded = design.resolveAppearance({
    preset: 'fieldnote',
    colorMode: 'light',
    branding: {
      name: 'Harbor & Pine',
      accent: '#235c4a',
      accentForeground: '#ffffff',
      focusRing: '#1d4f7a'
    }
  });
  assert.equal(branded.brandName, 'Harbor & Pine');
  assert.equal(branded.tokens['text.accent'], '#235c4a');
  assert.equal(branded.tokens['action.background'], '#235c4a');
  assert.equal(branded.tokens['action.foreground'], '#ffffff');
  assert.equal(branded.tokens['focus.ring'], '#1d4f7a');
  assert.equal(branded.cssVars['--lo-text-accent'], '#235c4a');
  assert.equal(branded.cssVars['--lo-action-background'], '#235c4a');
  assert.equal(branded.cssVars['--lo-action-foreground'], '#ffffff');
  assert.equal(branded.cssVars['--lo-focus-ring'], '#1d4f7a');
  assert.equal(branded.contrast.passes, true);
  assert.equal(Object.keys(branded.tokens).length, TOKEN_NAMES.length);

  const autoForeground = design.resolveAppearance({
    preset: 'signal',
    colorMode: 'dark',
    branding: { name: 'Studio North', accent: '#7fb2ff' }
  });
  assert.equal(autoForeground.tokens['action.background'], '#7fb2ff');
  assert.ok(['#ffffff', '#000000'].includes(autoForeground.tokens['action.foreground']));
  assert.equal(autoForeground.contrast.passes, true);

  const sample = design.resolveAppearance({ preset: 'fieldnote', colorMode: 'light' });
  const rejected = design.validateAppearance({
    preset: 'fieldnote',
    colorMode: 'light',
    branding: { name: 'Too Bright', accent: '#ffff00', accentForeground: '#ffffff' }
  });
  assert.equal(rejected.ok, false);
  assert.ok(rejected.errors.some(entry => entry.code === 'branding_contrast_failed'));
  assert.throws(
    () => design.resolveAppearance({
      preset: 'fieldnote',
      colorMode: 'light',
      branding: { accent: '#ffff00' }
    }),
    error => {
      assert.equal(error.code, 'branding_contrast_failed');
      assert.match(error.message, /text\.accent\/surface\.page/);
      return true;
    }
  );
  assert.notEqual(branded.tokens['action.background'], sample.tokens['action.background']);
});

test('inverse footer and CTA focus outlines contrast at least 3:1 with and without branding', () => {
  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      const focusRing = colorMode === 'dark' ? '#ffffff' : '#000000';
      for (const branding of [undefined, { focusRing }]) {
        const appearance = design.resolveAppearance({ preset, colorMode, branding });
        const css = design.generateScopedCss({ appearance, scopeKey: 'site:ws4-focus' });
        for (const selector of ['.lo-footer .lo-brand', '.lo-footer .lo-action', '.lo-cta-band .lo-action']) {
          const focused = selector + ':focus-visible';
          const rule = css.split('}').find(block => block.split('{')[0].includes(focused));
          const outline = rule ?? css.split('}').find(block => block.includes(focused.split(' ')[1]));
          const variable = outline.match(/outline: 3px solid var\((--lo-[\w-]+)\)/)[1];
          const ratio = localContrast(appearance.cssVars[variable], appearance.tokens['surface.inverse']);
          assert.ok(ratio >= 3, `${preset} ${colorMode} ${focused} ${ratio.toFixed(2)}:1`);
        }
      }
    }
  }
});

test('every preset, mode, density and accessible branding meets WCAG AA contrast independently', () => {
  assert.equal(CONTRAST_CONTRACT.standard, 'WCAG 2.2 AA');
  assert.equal(CONTRAST_CONTRACT.pairs.length, 12);
  const configs = [];
  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      for (const density of DENSITY_MODES) configs.push({ preset, colorMode, density });
    }
  }
  configs.push({
    preset: 'fieldnote',
    colorMode: 'light',
    density: 'comfortable',
    branding: {
      name: 'Harbor & Pine',
      accent: '#235c4a',
      accentForeground: '#ffffff',
      focusRing: '#1d4f7a'
    }
  });
  configs.push({
    preset: 'signal',
    colorMode: 'dark',
    density: 'compact',
    branding: { name: 'Studio North', accent: '#7fb2ff' }
  });

  for (const config of configs) {
    const appearance = design.resolveAppearance(config);
    const report = design.evaluateAppearanceContrast(appearance);
    assert.equal(report.passes, true, JSON.stringify(config));
    for (const pair of report.pairs) {
      const foreground = appearance.tokens[pair.foreground];
      const background = appearance.tokens[pair.background];
      assert.match(foreground, /^#[0-9a-f]{6}$/);
      assert.match(background, /^#[0-9a-f]{6}$/);
      const expected = localContrast(foreground, background);
      const rounded = Math.round(expected * 100) / 100;
      assert.ok(Math.abs(pair.ratio - rounded) < 0.011, pair.id + ' ratio mismatch');
      assert.ok(expected >= pair.min, pair.id + ' failed local contrast ' + expected);
      assert.ok(expected >= (pair.min >= 4.5 ? 4.5 : 3), pair.id + ' threshold');
      if (pair.id.startsWith('text.') || pair.id.startsWith('action.') ||
        pair.id === 'text.inverse/surface.inverse') {
        assert.equal(pair.min, 4.5);
      } else {
        assert.equal(pair.min, 3);
      }
    }
  }
  const localBlackWhite = localContrast('#000000', '#ffffff');
  assert.ok(Math.abs(localBlackWhite - 21) < 0.001);
});

test('scoped styles pass the WS2 contract for every appearance and reject tampering', () => {
  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      for (const density of DENSITY_MODES) {
        const scopeKey = 'site:ws4-scope-' + preset + '-' + colorMode + '-' + density;
        const appearance = design.resolveAppearance({ preset, colorMode, density });
        const css = design.generateScopedCss({
          appearance,
          scopeKey,
          slot: 'root',
          moduleId: ''
        });
        const instanceId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
        assert.equal(design.resolveInstanceId({ scopeKey }), instanceId);
        const checked = validateScopedCss(css, {
          instanceId,
          allowedVars: appearance.cssVars
        });
        assert.deepEqual(checked, { ok: true, errors: [] }, preset + '.' + colorMode);
        assert.ok(css.startsWith(scopeSelector(instanceId) + ' {'));
        assert.ok(!css.includes(scopeKey), 'scopeKey must never appear in CSS');
        for (const definition of TOKEN_DEFINITIONS) {
          assert.ok(
            css.includes('  ' + definition.cssVar + ': ' + appearance.cssVars[definition.cssVar] + ';'),
            'missing root token declaration ' + definition.cssVar
          );
        }
        assert.doesNotMatch(css, /\bfrom\b|@import|@font-face|url\s*\(|!important|expression\s*\(|javascript\s*:/i);
        const rootEnd = css.indexOf('\n}');
        assert.doesNotMatch(css.slice(rootEnd + 2), /#[0-9a-f]{3,8}/i, 'CSS must not contain raw hex outside token declarations');
        assert.doesNotMatch(css, /<\/style/i);
        assert.ok(css.length > 4000);
      }
    }
  }

  const scopeKey = 'site:ws4-tamper';
  const appearance = design.resolveAppearance({ preset: 'fieldnote', colorMode: 'light' });
  const css = design.generateScopedCss({ appearance, scopeKey });
  const instanceId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
  assert.equal(
    design.generateScopedCss({ appearance, scopeKey }),
    css,
    'scoped CSS must be deterministic'
  );
  const otherScope = design.generateScopedCss({ appearance, scopeKey: 'site:ws4-other' });
  assert.notEqual(otherScope, css);
  assert.ok(!otherScope.includes('site:ws4-tamper'));

  // Substituted/stale appearance token maps are re-resolved, never trusted.
  const staleAppearance = {
    ...appearance,
    tokens: { ...appearance.tokens, 'surface.page': '#000000' },
    cssVars: { ...appearance.cssVars, '--lo-surface-page': '#000000' }
  };
  const staleCss = design.generateScopedCss({ appearance: staleAppearance, scopeKey });
  assert.equal(staleCss, css);
  assert.ok(!staleCss.includes('--lo-surface-page: #000000;'));

  const unscoped = css.replace(scopeSelector(instanceId) + ' .lo-action', '.lo-action');
  assert.equal(
    validateScopedCss(unscoped, { instanceId, allowedVars: appearance.cssVars }).ok,
    false,
    'unscoped selector must be rejected'
  );
  const tamperedToken = css.replace('--lo-surface-page: #f7f1e5', '--lo-surface-page: #000000');
  const tamperResult = validateScopedCss(tamperedToken, { instanceId, allowedVars: appearance.cssVars });
  assert.equal(tamperResult.ok, false);
  assert.ok(tamperResult.errors.some(entry => entry.startsWith('token_value_mismatch:')));

  const branded = design.resolveAppearance({
    preset: 'fieldnote',
    colorMode: 'light',
    branding: { name: 'Harbor & Pine', accent: '#235c4a', accentForeground: '#ffffff' }
  });
  const brandedCss = design.generateScopedCss({ appearance: branded, scopeKey });
  assert.equal(validateScopedCss(brandedCss, { instanceId, allowedVars: branded.cssVars }).ok, true);
  assert.equal(validateScopedCss(brandedCss, { instanceId, allowedVars: appearance.cssVars }).ok, false);

  assert.throws(
    () => design.generateScopedCss({ appearance, instanceId: 'lo-000000000000', scopeKey }),
    error => error.code === 'instance_id_mismatch'
  );
  assert.throws(
    () => design.generateScopedCss({ appearance }),
    error => error.code === 'scope_required'
  );
  assert.throws(
    () => design.generateScopedCss({ appearance, instanceId: 'bad-id' }),
    error => error.code === 'invalid_instance_id'
  );
});

test('scoped styles include focus, reduced-motion and responsive rules', () => {
  assert.equal(design.BREAKPOINTS.narrowMaxPx, 640);
  assert.equal(design.BREAKPOINTS.mediumMinPx, 720);
  assert.equal(design.BREAKPOINTS.wideMinPx, 1024);
  assert.equal(design.FOCUS_CONTRACT.ringToken, 'focus.ring');
  assert.equal(design.REDUCED_MOTION_CONTRACT.mediaQuery, '(prefers-reduced-motion: reduce)');
  assert.ok(design.RESPONSIVE_CONTRACT.touchTarget.includes('44px'));

  const scopeKey = 'site:ws4-responsive';
  const appearance = design.resolveAppearance({ preset: 'signal', colorMode: 'dark', density: 'compact' });
  const css = design.generateScopedCss({ appearance, scopeKey });
  const instanceId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
  const scope = scopeSelector(instanceId);

  // Focus styles use the contrast-checked focus ring.
  assert.ok(css.includes(scope + ' .lo-action:focus-visible'));
  assert.ok(css.includes('outline: 3px solid var(--lo-focus-ring);'));
  assert.ok(css.includes('outline-offset: 3px;'));
  assert.ok(css.includes(scope + ' .lo-skip:focus'));
  assert.match(css, /min-height: var\(--lo-density-touch-target\);/);
  assert.match(css, /min-width: var\(--lo-density-touch-target\);/);

  // Reduced motion forces 0ms/linear and removes transformed interaction.
  const reduced = mediaBlock(css, '(prefers-reduced-motion: reduce)');
  assert.ok(reduced.includes(scope + ' .lo-action'));
  assert.ok(reduced.includes('transition-duration: var(--lo-motion-reduced-duration);'));
  assert.ok(reduced.includes('transition-timing-function: var(--lo-motion-reduced-ease);'));
  assert.ok(reduced.includes('transform: none;'));
  assert.doesNotMatch(css, /animation|infinite|autoplay|@keyframes/i);

  // Mobile-first base + widening breakpoints + narrow-screen adjustments.
  const base = css.slice(0, css.indexOf('@media'));
  assert.ok(base.includes(scope + ' .lo-columns'));
  assert.ok(base.includes('grid-template-columns: 1fr;'));
  assert.ok(base.includes('max-width: var(--lo-spacing-container-max);'));
  assert.ok(base.includes('aspect-ratio: 16 / 9;'));
  assert.ok(base.includes('font-size: var(--lo-type-body-size);'));
  assert.ok(base.includes('overflow-wrap: break-word;'));

  const medium = mediaBlock(css, '(min-width: 720px)');
  assert.ok(medium.includes(scope + ' .lo-grid'));
  assert.ok(medium.includes(scope + ' .lo-columns'));
  assert.ok(medium.includes(scope + ' .lo-hero-split'));
  assert.ok(medium.includes(scope + ' .lo-about-split'));
  assert.ok(medium.includes(scope + ' .lo-footer-columns'));
  assert.ok(medium.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'));

  const wide = mediaBlock(css, '(min-width: 1024px)');
  assert.ok(wide.includes(scope + ' .lo-grid'));
  assert.ok(wide.includes('grid-template-columns: repeat(3, minmax(0, 1fr));'));

  const narrow = mediaBlock(css, '(max-width: 640px)');
  assert.ok(narrow.includes(scope + ' .lo-section'));
  assert.ok(narrow.includes('padding-top: var(--lo-space-2xl);'));
  assert.ok(narrow.includes(scope + ' .lo-actions'));
  assert.ok(narrow.includes('flex-direction: column;'));
  assert.ok(narrow.includes(scope + ' .lo-action'));
  assert.ok(narrow.includes('width: 100%;'));
  assert.ok(narrow.includes(scope + ' .lo-panel[role="region"]'));
  assert.ok(narrow.includes('aspect-ratio: 4 / 3;'));

  // Every media block still satisfies the scoped CSS contract.
  assert.equal(validateScopedCss(css, { instanceId, allowedVars: appearance.cssVars }).ok, true);
});

test('typography and layout primitives emit escaped, allowlisted accessible markup', () => {
  assert.equal(
    design.renderEyebrow('Fieldnote & Co'),
    '<span class="lo-eyebrow">Fieldnote &amp; Co</span>'
  );
  assert.throws(
    () => design.renderHeading({ text: 'A <script>', level: 2 }),
    error => error.code === 'forbidden_markup'
  );
  assert.equal(
    design.renderHeading({ text: 'A & B', level: 2 }),
    '<h2 class="lo-heading">A &amp; B</h2>'
  );
  assert.throws(
    () => design.renderHeading({ text: 'Token ghp_abcdefghijklmnopqrstuvwxyz123456', level: 1 }),
    error => error.code === 'secret_detected'
  );
  assert.throws(
    () => design.renderHeading({ text: 'Too deep', level: 4 }),
    error => error.code === 'invalid_heading_level'
  );
  assert.equal(
    design.renderHeading({ text: 'Headline', level: 1 }),
    '<h1 class="lo-heading">Headline</h1>'
  );
  assert.equal(
    design.renderCopy({ text: 'Body & more' }),
    '<p class="lo-copy">Body &amp; more</p>'
  );
  assert.equal(
    design.renderProse({ text: 'Prose copy' }),
    '<p class="lo-prose">Prose copy</p>'
  );
  assert.equal(
    design.renderBrand({ text: 'Alder & Rye', href: '/' }),
    '<a class="lo-brand" href="/">Alder &amp; Rye</a>'
  );
  assert.throws(
    () => design.renderBrand({ text: 'Alder', href: 'https://evil.example' }),
    error => error.code === 'route_not_allowlisted'
  );

  assert.equal(
    design.renderContainer({ children: '<p class="lo-copy">Hi</p>' }),
    '<div class="lo-container"><p class="lo-copy">Hi</p></div>'
  );
  assert.ok(design.renderStack({ children: 'x' }).includes('lo-stack'));
  assert.ok(design.renderGrid({ children: 'x' }).includes('lo-grid'));
  assert.ok(design.renderColumns({ children: 'x' }).includes('lo-columns'));
  const section = design.renderSection({
    eyebrow: 'Services',
    heading: 'What we do',
    headingLevel: 2,
    copy: 'A short line',
    children: '<div class="lo-stack">Body</div>',
    classes: ['lo-services', 'lo-services-stack']
  });
  assert.ok(section.startsWith('<section class="lo-section lo-services lo-services-stack">'));
  assert.ok(section.includes('<span class="lo-eyebrow">Services</span>'));
  assert.ok(section.includes('<h2 class="lo-heading">What we do</h2>'));
  assert.ok(section.includes('<p class="lo-copy">A short line</p>'));
  assert.ok(section.includes('<div class="lo-stack">Body</div>'));
  assert.throws(
    () => design.renderSection({ heading: 'X', classes: ['evil'] }),
    error => error.code === 'invalid_class_name'
  );
  assert.throws(
    () => design.renderSection({ heading: 'X', classes: ['lo-evil'] }),
    error => error.code === 'class_not_allowlisted'
  );
  assert.throws(
    () => design.renderSection({ heading: 'X', headingLevel: 5 }),
    error => error.code === 'invalid_heading_level'
  );
});

test('surface, cards and media primitives stay allowlisted and accessible', () => {
  assert.equal(
    design.renderPanel({ children: 'Panel body' }),
    '<div class="lo-panel">Panel body</div>'
  );
  assert.equal(design.renderSurface({ children: 'Surface body' }), design.renderPanel({ children: 'Surface body' }));
  const card = design.renderCard({
    eyebrow: 'Service',
    heading: 'Fixture repair',
    headingLevel: 3,
    copy: 'Measured and documented.'
  });
  assert.ok(card.startsWith('<article class="lo-card">'));
  assert.ok(card.includes('<span class="lo-eyebrow">Service</span>'));
  assert.ok(card.includes('<h3 class="lo-heading">Fixture repair</h3>'));
  assert.ok(card.includes('<p class="lo-copy">Measured and documented.</p>'));
  const grid = design.renderCardGrid({
    items: [
      { heading: 'One', copy: 'First card' },
      { heading: 'Two', copy: 'Second card' }
    ]
  });
  assert.ok(grid.startsWith('<div class="lo-grid">'));
  assert.equal((grid.match(/<article class="lo-card">/g) ?? []).length, 2);
  const list = design.renderList({
    items: ['A & B', 'Second'],
    classes: ['lo-stack'],
    itemClasses: ['lo-card']
  });
  assert.equal(
    list,
    '<ul class="lo-list lo-stack"><li class="lo-card">A &amp; B</li><li class="lo-card">Second</li></ul>'
  );

  const media = design.renderMedia({
    alt: 'Warm paper and clay composition',
    caption: 'Calm texture.',
    label: 'Surface study'
  });
  assert.ok(media.includes('<div class="lo-panel" role="region" aria-label="Warm paper and clay composition">'));
  assert.ok(media.includes('<span class="lo-eyebrow">Surface study</span>'));
  assert.ok(media.includes('<p class="lo-copy">Calm texture.</p>'));
  assert.doesNotMatch(media, /<img|<video|<iframe|src=|https?:/i);
  assert.throws(
    () => design.renderMedia({ alt: '' }),
    error => error.code === 'text_required'
  );
  assert.throws(
    () => design.renderMedia({ alt: 'x'.repeat(121) }),
    error => error.code === 'text_too_long'
  );
  assert.throws(
    () => design.renderMedia({ alt: 'Image <script>' }),
    error => error.code === 'forbidden_markup'
  );
  assert.throws(
    () => design.renderCardGrid({ items: 'not-an-array' }),
    error => error.code === 'invalid_card_grid'
  );
});

test('button, focus and shell primitives validate URLs and emit accessible structure', () => {
  assert.equal(
    design.renderButton({ label: 'Email us', href: 'mailto:hello@alder-rye.example' }),
    '<a class="lo-action" href="mailto:hello@alder-rye.example">Email us</a>'
  );
  assert.equal(
    design.renderButton({ label: 'Contact', href: '/contact/' }),
    '<a class="lo-action" href="/contact/">Contact</a>'
  );
  assert.equal(
    design.renderButton({ label: 'Send message' }),
    '<button class="lo-action" type="submit">Send message</button>'
  );
  assert.equal(
    design.renderButton({ label: 'Home', href: '/', ariaLabel: 'Back to home' }),
    '<a class="lo-action" href="/" aria-label="Back to home">Home</a>'
  );
  assert.equal(design.renderAction({ label: 'Go', href: '/' }), design.renderButton({ label: 'Go', href: '/' }));
  assert.throws(
    () => design.renderButton({ label: 'Bad', href: 'javascript:alert(1)' }),
    error => ['invalid_url_characters', 'route_not_allowlisted'].includes(error.code)
  );
  assert.throws(
    () => design.renderButton({ label: 'Bad', href: 'https://evil.example/' }),
    error => error.code === 'route_not_allowlisted'
  );
  assert.throws(
    () => design.renderButton({ label: 'Bad', href: '#evil' }),
    error => error.code === 'invalid_fragment'
  );
  assert.throws(
    () => design.renderButton({ label: 'Bad', type: 'button' }),
    error => error.code === 'unsupported_button_type'
  );
  assert.throws(
    () => design.renderButton({ label: 'Bad <script>' }),
    error => error.code === 'forbidden_markup'
  );
  const actions = design.renderActions({ children: design.renderButton({ label: 'Go', href: '/' }) });
  assert.ok(actions.startsWith('<div class="lo-actions"><a class="lo-action"'));

  assert.equal(
    design.renderSkipLink(),
    '<a class="lo-skip" href="#main">Skip to content</a>'
  );
  assert.throws(
    () => design.renderSkipLink({ target: '#other' }),
    error => error.code === 'invalid_skip_target'
  );
  assert.throws(
    () => design.renderSkipLink({ label: '<script>' }),
    error => error.code === 'forbidden_markup'
  );

  const header = design.renderHeader({
    brand: 'Alder & Rye',
    variant: 'centered',
    navItems: [
      { label: 'Home', href: '/', current: true },
      { label: 'Contact', href: '/contact/' }
    ]
  });
  assert.ok(header.includes('class="lo-header lo-header-centered"'));
  assert.ok(header.includes('class="lo-nav"'));
  assert.ok(header.includes('<nav class="lo-nav" aria-label="Main navigation">'));
  assert.ok(header.includes('<a class="lo-brand" href="/">Alder &amp; Rye</a>'));
  assert.ok(header.includes('<a href="/" aria-current="page">Home</a>'));
  assert.throws(
    () => design.renderHeader({ brand: 'A', navItems: [{ label: 'Bad', href: 'https://evil.example' }] }),
    error => error.code === 'route_not_allowlisted'
  );
  assert.throws(
    () => design.renderHeader({ brand: 'A', variant: 'floating' }),
    error => error.code === 'invalid_header_variant'
  );
  const footer = design.renderFooter({
    brand: 'Northline Works',
    variant: 'columns',
    actions: [{ label: 'Contact', href: '/contact/' }]
  });
  assert.ok(footer.includes('class="lo-footer lo-footer-columns"'));
  assert.ok(footer.includes('<a class="lo-action" href="/contact/">Contact</a>'));
  assert.throws(
    () => design.renderFooter({ brand: 'A', actions: [{ label: 'Bad', href: 'javascript:x' }] }),
    error => ['invalid_url_characters', 'route_not_allowlisted'].includes(error.code)
  );
});

test('renderDocument and all preview presets pass WS3 HTML and WS2 scoped CSS validation', () => {
  const scopeKeys = [];
  for (const preset of PRESET_IDS) {
    for (const colorMode of COLOR_MODES) {
      for (const density of DENSITY_MODES) {
        const scopeKey = 'site:ws4-preview-' + preset + '-' + colorMode + '-' + density;
        scopeKeys.push(scopeKey);
        const config = { preset, colorMode, density, scopeKey };
        const appearance = design.resolveAppearance({ preset, colorMode, density });
        const html = design.renderPreview(config);
        assert.ok(Buffer.byteLength(html, 'utf8') <= 32768);
        const checked = validateRenderedHtml(html);
        assert.deepEqual(checked.errors, [], preset + '.' + colorMode + '.' + density);
        assert.equal(checked.ok, true);
        assertAllClassesAllowed(html);
        assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
        assert.equal((html.match(/<style>/g) ?? []).length, 1);
        assert.equal((html.match(/<main\b/g) ?? []).length, 1);
        assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;;/);
        assert.doesNotMatch(
          html,
          /<script|<img|<iframe|<link|(?:^|\s)(?:style|on[a-z]+)\s*=|\burl\s*\(/i
        );
        assert.deepEqual(scanSecrets(html), []);
        const instanceId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
        assert.ok(html.includes('data-lo-scope="' + instanceId + '"'));
        assert.ok(!html.includes(scopeKey), 'scopeKey must never appear in HTML');
        const scoped = validateScopedCss(styleContent(html), {
          instanceId,
          allowedVars: appearance.cssVars
        });
        assert.deepEqual(scoped, { ok: true, errors: [] });
        assert.equal(html, design.renderPreview(config), 'preview must be deterministic');
      }
    }
  }
  assert.equal(new Set(scopeKeys).size, 8);

  const branded = design.resolveAppearance({
    preset: 'fieldnote',
    colorMode: 'light',
    branding: {
      name: 'Harbor & Pine',
      accent: '#235c4a',
      accentForeground: '#ffffff',
      focusRing: '#1d4f7a'
    }
  });
  const brandedHtml = design.renderPreview({
    preset: 'fieldnote',
    colorMode: 'light',
    branding: {
      name: 'Harbor & Pine',
      accent: '#235c4a',
      accentForeground: '#ffffff',
      focusRing: '#1d4f7a'
    },
    scopeKey: 'site:ws4-branded'
  });
  assert.ok(brandedHtml.includes('Harbor &amp; Pine'));
  assert.ok(brandedHtml.includes('--lo-action-background: #235c4a;'));
  assert.ok(brandedHtml.includes('--lo-focus-ring: #1d4f7a;'));
  assert.equal(validateRenderedHtml(brandedHtml).ok, true);
  const brandedId = deriveInstanceId({ scopeKey: 'site:ws4-branded', slot: 'root', moduleId: '' });
  assert.equal(
    validateScopedCss(styleContent(brandedHtml), {
      instanceId: brandedId,
      allowedVars: branded.cssVars
    }).ok,
    true
  );

  // Dark mode visibly changes the generated document.
  const light = design.renderPreview({ preset: 'fieldnote', colorMode: 'light', scopeKey: 'site:ws4-mode' });
  const dark = design.renderPreview({ preset: 'fieldnote', colorMode: 'dark', scopeKey: 'site:ws4-mode' });
  assert.notEqual(light, dark);
  assert.ok(dark.includes('--lo-surface-page: #151b17;'));

  // Configurable factory binds preset/branding and lets callers switch dark mode.
  const system = design.createDesignSystem({
    preset: 'signal',
    branding: { name: 'Studio North' }
  });
  const darkSystem = system.appearance({ colorMode: 'dark' });
  const lightSystem = system.appearance({ colorMode: 'light' });
  assert.equal(darkSystem.preset, 'signal');
  assert.equal(darkSystem.colorMode, 'dark');
  assert.equal(lightSystem.colorMode, 'light');
  assert.equal(darkSystem.brandName, 'Studio North');
  assert.equal(lightSystem.brandName, 'Studio North');
  assert.equal(darkSystem.tokens['surface.page'], '#0b1019');
  assert.equal(lightSystem.tokens['surface.page'], '#f4f7fb');
  const customDark = system.appearance({
    colorMode: 'dark',
    branding: { name: 'Studio North', accent: '#7fb2ff' }
  });
  assert.equal(customDark.tokens['action.background'], '#7fb2ff');
  assert.ok(system.scopedCss({
    colorMode: 'dark',
    branding: { name: 'Studio North', accent: '#7fb2ff' },
    scopeKey: 'site:ws4-factory'
  }).includes('--lo-action-background: #7fb2ff;'));
  assert.equal(validateRenderedHtml(system.preview({ colorMode: 'dark', scopeKey: 'site:ws4-factory' })).ok, true);

  assert.throws(
    () => design.renderDocument({
      title: 'Bad',
      description: 'Bad',
      lang: 'english!',
      scopeKey: 'site:ws4-doc',
      main: '<section class="lo-section"><h1 class="lo-heading">Hi</h1></section>'
    }),
    error => error.code === 'invalid_lang'
  );
  assert.throws(
    () => design.renderDocument({
      title: 'Bad',
      description: 'Bad',
      scopeKey: 'site:ws4-doc',
      main: '<section class="lo-section"><p class="lo-copy">No heading</p></section>'
    }),
    error => error.code === 'invalid_rendered_document'
  );
});

test('runnable demo writes validated preview pages and reports contrast evidence', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws4-design-system-demo-'));
  try {
    const result = spawnSync(
      process.execPath,
      ['packages/site-spec/design-system/demo.mjs', '--out', directory],
      { cwd: ROOT, encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr);
    const summary = JSON.parse(result.stdout);
    assert.equal(summary.schema, 'launch-and-own/design-system-demo');
    assert.equal(summary.version, 1);
    assert.equal(summary.previews.length, 5);
    assert.equal(summary.breakpoints.narrowMaxPx, 640);
    for (const entry of summary.previews) {
      assert.equal(entry.contrastPasses, true);
      assert.equal(entry.contrastPairs, 12);
      assert.equal(entry.scopedStyleBlocks, 1);
      const file = join(directory, entry.file);
      assert.ok(existsSync(file), entry.file + ' must be written');
      const html = readFileSync(file, 'utf8');
      assert.equal(Buffer.byteLength(html, 'utf8'), entry.htmlBytes);
      assert.equal(validateRenderedHtml(html).ok, true);
      assertAllClassesAllowed(html);
    }
    assert.ok(summary.previews.some(entry => entry.brandName === 'Harbor & Pine'));
    assert.ok(summary.previews.filter(entry => entry.preset === 'fieldnote').length >= 2);
    assert.ok(summary.previews.filter(entry => entry.preset === 'signal').length >= 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
