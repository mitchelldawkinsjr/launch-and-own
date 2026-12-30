// WS13 scoped style tests: token-only rules, root scoping, per-variant markers,
// responsive/reduced-motion/focus contracts and tamper refusals (M3 hub #313,
// work thread #357).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws13 from '../../src/ws13-service/index.mjs';
import { deriveInstanceId, validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';

const scopeKey = 'site:ws13-css';
const instanceId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
const fieldnote = resolveAppearance({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' });
const signal = resolveAppearance({ preset: 'signal', colorMode: 'dark', density: 'compact' });

test('WS13 supplemental CSS is root-scoped token-only per variant with responsive and motion rules', () => {
  const css = ws13.buildWs13SupplementalCss({ instanceId });
  const scope = '[data-lo-scope="' + instanceId + '"]';
  assert.ok(css.startsWith(scope + ' '), 'supplemental CSS selectors must start with the derived root scope');
  for (const marker of [
    '.lo-about.lo-content',
    '.lo-services.lo-services-grid.lo-content',
    '.lo-services.lo-services-stack.lo-content',
    '.lo-facts .lo-grid',
    '.lo-facts .lo-columns'
  ]) {
    assert.ok(css.includes(scope + ' ' + marker), 'missing scoped marker ' + marker);
  }
  assert.match(css, /var\(--lo-text-accent\)/);
  assert.match(css, /var\(--lo-focus-ring\)/);
  assert.match(css, /var\(--lo-density-touch-target\)/);
  assert.match(css, /@media \(min-width: 720px\)/);
  assert.match(css, /@media \(min-width: 1024px\)/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /var\(--lo-motion-reduced-duration\)/);
  assert.match(css, /var\(--lo-motion-reduced-ease\)/);
  assert.match(css, /transform: none/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, 'supplemental CSS must not hardcode raw colors');
  assert.doesNotMatch(css, /\b(?:url|expression)\s*\(/i);
  assert.doesNotMatch(css, /@import|@font-face/i);
  assert.doesNotMatch(css, /!/);
  assert.doesNotMatch(css, /</, 'style content must not contain markup characters');
  const checked = validateScopedCss(css, { instanceId, allowedVars: fieldnote.cssVars });
  assert.equal(checked.ok, true, checked.errors.join(', '));
  assert.equal(validateScopedCss(css, { instanceId, allowedVars: signal.cssVars }).ok, true);
});

test('per-variant style subsets keep distinct markers and refuse invalid selectors/ids', () => {
  const aboutOnly = ws13.buildWs13SupplementalCss({ instanceId, variantIds: ['about.editorial'] });
  assert.ok(aboutOnly.includes('.lo-about.lo-content'));
  assert.ok(!aboutOnly.includes('.lo-services'));
  assert.ok(!aboutOnly.includes('.lo-facts'));
  assert.equal(validateScopedCss(aboutOnly, { instanceId, allowedVars: fieldnote.cssVars }).ok, true);

  const featuresOnly = ws13.buildWs13SupplementalCss({ instanceId, variantIds: ['features.card-grid', 'features.alternating'] });
  assert.ok(featuresOnly.includes('.lo-facts .lo-grid'));
  assert.ok(featuresOnly.includes('.lo-facts .lo-columns'));
  assert.ok(!featuresOnly.includes('.lo-about'));
  assert.equal(validateScopedCss(featuresOnly, { instanceId, allowedVars: signal.cssVars }).ok, true);

  assert.throws(() => ws13.buildWs13SupplementalCss({ instanceId, variantIds: [] }), /non-empty array/);
  assert.throws(() => ws13.buildWs13SupplementalCss({ instanceId, variantIds: ['unknown.variant'] }), /Unknown WS13 style variant/);
  assert.throws(() => ws13.buildWs13SupplementalCss({ instanceId, variantIds: ['services.list', 'services.list'] }), /Duplicate WS13 style variant/);
  assert.throws(() => ws13.buildWs13SupplementalCss({ instanceId: 'lo-xyz' }), /Invalid instance id/);
  assert.deepEqual(ws13.normalizeWs13StyleVariantIds(), ws13.WS13_MODULE_IDS);

  for (const id of ws13.WS13_MODULE_IDS) {
    const markers = ws13.WS13_VARIANT_STYLE_MARKERS[id];
    assert.ok(Array.isArray(markers) && markers.length > 0);
    assert.ok(markers.every(marker => typeof marker === 'string' && marker.startsWith('.lo-')));
  }
  const described = ws13.describeWs13Styles();
  assert.equal(described.scopedUnderRoot, true);
  assert.equal(described.tokensOnly, true);
  assert.equal(described.reducedMotion, true);
  assert.deepEqual(described.variantIds, ws13.WS13_MODULE_IDS);
  assert.deepEqual(described.breakpoints, { narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 });
});

test('both presets build valid scoped variant CSS and tampered CSS is refused', () => {
  for (const [appearance, label] of [[fieldnote, 'fieldnote'], [signal, 'signal']]) {
    const css = ws13.buildWs13VariantCss({ appearance, instanceId });
    const checked = ws13.validateWs13VariantCss(css, { appearance, instanceId });
    assert.equal(checked.ok, true, label + ': ' + checked.errors.join(', '));
    assert.match(css, /@media \(min-width: 720px\)/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /--lo-surface-page:/);
    assert.match(css, /\.lo-services\.lo-services-grid\.lo-content/);
  }

  const tampered = ws13.buildWs13SupplementalCss({ instanceId }) + '\nbody { color: #ff0000; }\n';
  const refused = validateScopedCss(tampered, { instanceId, allowedVars: fieldnote.cssVars });
  assert.equal(refused.ok, false);
  assert.ok(refused.errors.some(entry => String(entry).startsWith('unscoped_selector')));
  assert.ok(refused.errors.some(entry => String(entry).startsWith('raw_color_outside_tokens')));

  assert.deepEqual(ws13.validateWs13VariantCss('x', {}), { ok: false, errors: ['missing_context'] });
  assert.throws(
    () => ws13.buildWs13VariantCss({ appearance: null, instanceId }),
    /requires a resolved appearance/
  );
  assert.throws(
    () => ws13.buildWs13VariantCss({ appearance: fieldnote, instanceId: 'lo-000000000000', variantIds: ['unknown'] }),
    /Unknown WS13 style variant/
  );
});
