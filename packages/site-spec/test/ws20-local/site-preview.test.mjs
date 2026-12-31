// WS20 site preview composition, brand controls and trust-boundary refusal
// tests (M4 hub #313). Exercises the real pure entry points with edited WS18
// and WS19 specs, brand overrides, stale/executable input and secret refusals.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws20 from '../../src/ws20-local/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const readJson = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const codes = result => result.errors.map(entry => entry.code);

const industry = readJson('packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json');
const homeServices = readJson('packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json');
const multi = readJson('packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json');
const single = readJson('packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json');

test('brand controls list frozen WS4 presets, modes, fields, tokens, contrast pairs and validate overrides', () => {
  const controls = ws20.buildWs20BrandControls();
  assert.equal(controls.schema, ws20.WS20_BRAND_CONTROLS_SCHEMA);
  assert.equal(controls.version, ws20.WS20_BRAND_CONTROLS_VERSION);
  assert.equal(controls.tokenCount, 63);
  assert.equal(controls.tokenNames.length, 63);
  assert.equal(controls.contrastStandard, 'WCAG 2.2 AA');
  assert.equal(controls.contrastPairCount, 12);
  assert.equal(controls.contrastPairs.length, 12);
  assert.deepEqual(controls.presetIds, ['fieldnote', 'signal']);
  assert.deepEqual(controls.colorModes, ['light', 'dark']);
  assert.deepEqual(controls.densities, ['comfortable', 'compact']);
  assert.deepEqual(controls.brandingFields, ['name', 'accent', 'accentForeground', 'focusRing']);
  assert.equal(controls.requiresContrast, true);
  assert.equal(controls.presets.every(preset => preset.palettes.light && preset.palettes.dark && preset.direction.length > 0), true);
  assert.equal(controls.validationRules.length >= 5, true);

  const valid = ws20.validateWs20BrandControls({
    preset: 'signal',
    colorMode: 'dark',
    density: 'compact',
    branding: { name: 'Demo Brand', accent: '#d9652b', accentForeground: '#141414', focusRing: '#7fd4ff' }
  });
  assert.equal(valid.ok, true, codes(valid).join(', '));
  assert.equal(valid.appearance.preset, 'signal');
  assert.equal(valid.appearance.colorMode, 'dark');
  assert.equal(valid.appearance.brandName, 'Demo Brand');
  assert.equal(valid.appearance.contrastPasses, true);
  assert.equal(valid.appearance.tokenCount, 63);
  assert.equal(JSON.stringify(valid.controls), JSON.stringify({
    preset: 'signal', colorMode: 'dark', density: 'compact',
    branding: { name: 'Demo Brand', accent: '#d9652b', accentForeground: '#141414', focusRing: '#7fd4ff' }
  }));

  const contrastFailure = ws20.validateWs20BrandControls({
    branding: { accent: '#f0f0f0', accentForeground: '#ffffff', focusRing: '#ffffff' }
  });
  assert.equal(contrastFailure.ok, false);
  assert.ok(codes(contrastFailure).includes('branding_contrast_failed'));

  const unknown = ws20.validateWs20BrandControls({ script: 'x' });
  assert.equal(unknown.ok, false);
  assert.ok(codes(unknown).includes('unknown_brand_control'));
  assert.equal(codes(ws20.validateWs20BrandControls({ branding: { accent: 'red' } })).includes('invalid_color'), true);
  assert.equal(codes(ws20.validateWs20BrandControls({ branding: { accentForeground: '#ffffff' } })).includes('accent_foreground_without_accent'), true);
  assert.equal(codes(ws20.validateWs20BrandControls({ preset: 'neon' })).includes('unknown_preset'), true);
  assert.equal(codes(ws20.validateWs20BrandControls({ colorMode: 'sepia' })).includes('unsupported_color_mode'), true);
  assert.equal(codes(ws20.validateWs20BrandControls({ density: 'roomy' })).includes('unsupported_density'), true);
  assert.equal(ws20.validateWs20BrandControls({ script: 'x' }).ok, false);
  assert.equal(ws20.validateWs20BrandControls({ branding: { accent: '#777777', accentForeground: '#888888' } }, {
    base: { preset: 'signal', colorMode: 'dark', density: 'compact' }
  }).ok, false);
  let called = 0;
  assert.throws(() => ws20.validateWs20BrandControls({}, { onValid: () => { called += 1; } }), /Unknown validateWs20BrandControls option/);
  assert.equal(called, 0);
});

test('applyWs20BrandControls edits WS18/WS19 appearance without mutating the input spec', () => {
  const controls = {
    preset: 'signal',
    colorMode: 'light',
    density: 'compact',
    branding: { name: 'Edited Demo', accent: '#0b3a67', accentForeground: '#ffffff', focusRing: '#0b5cad' }
  };
  const originalIndustry = JSON.stringify(industry);
  const appliedIndustry = ws20.applyWs20BrandControls(industry, 'industry', controls);
  assert.equal(appliedIndustry.ok, true);
  assert.equal(JSON.stringify(industry), originalIndustry);
  assert.equal(appliedIndustry.spec.preset, 'signal');
  assert.equal(appliedIndustry.spec.colorMode, 'light');
  assert.equal(appliedIndustry.spec.density, 'compact');
  assert.equal(appliedIndustry.spec.branding.name, 'Edited Demo');
  assert.equal(appliedIndustry.spec.modules.length, industry.modules.length);
  const composedIndustry = ws20.composeWs20SitePreview({
    id: 'edited-industry',
    kind: 'industry',
    spec: industry,
    scopeKey: 'site:ws20-edited-industry',
    origin: 'https://lantern-square.example',
    brandControls: controls
  });
  assert.equal(composedIndustry.appearance.preset, 'signal');
  assert.equal(composedIndustry.appearance.colorMode, 'light');
  assert.equal(composedIndustry.appearance.brandName, 'Edited Demo');
  assert.equal(composedIndustry.files.find(file => file.localPath === 'index.html').content.includes('#0b3a67'), true);
  assert.equal(composedIndustry.files.some(file => file.content.includes('site:ws20-edited-industry')), false);

  const originalSite = JSON.stringify(multi);
  const appliedSite = ws20.applyWs20BrandControls(multi, 'site', controls);
  assert.equal(appliedSite.ok, true);
  assert.equal(JSON.stringify(multi), originalSite);
  assert.equal(appliedSite.spec.site.preset, 'signal');
  assert.equal(appliedSite.spec.site.branding.name, 'Edited Demo');
  const composedSite = ws20.composeWs20SitePreview({
    id: 'edited-site',
    kind: 'site',
    spec: multi,
    scopeKey: 'site:ws20-edited-site',
    origin: 'https://cedar-lane.example',
    brandControls: controls
  });
  assert.equal(composedSite.appearance.preset, 'signal');
  assert.equal(composedSite.appearance.colorMode, 'light');
  assert.equal(composedSite.appearance.brandName, 'Edited Demo');

  const invalid = ws20.applyWs20BrandControls(industry, 'industry', {
    branding: { accent: '#f0f0f0', accentForeground: '#ffffff', focusRing: '#ffffff' }
  });
  assert.equal(invalid.ok, false);
  assert.ok(codes(invalid).includes('branding_contrast_failed'));
  const unknownControl = ws20.applyWs20BrandControls(industry, 'industry', { script: 'x' });
  assert.equal(unknownControl.ok, false);
  assert.ok(codes(unknownControl).includes('unknown_brand_control'));
});

test('composeWs20SitePreview accepts edited WS18 and WS19 specs and validates their exact output', () => {
  const editedIndustry = clone(industry);
  editedIndustry.name = 'Edited Fictional Trust';
  editedIndustry.tagline = 'Edited fictional tagline for local preview';
  editedIndustry.modules.find(entry => entry.id === 'cta.banner').props.actionLabel = 'Open edited demo contact';
  const industryPreview = ws20.composeWs20SitePreview({
    id: 'edited-nonprofit',
    kind: 'industry',
    spec: editedIndustry,
    scopeKey: 'site:ws20-edited-nonprofit',
    origin: 'https://lantern-square.example',
    fixturePath: 'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json'
  });
  assert.equal(industryPreview.ok, true);
  assert.equal(industryPreview.kind, 'industry');
  assert.equal(industryPreview.layout, 'single-page');
  assert.equal(industryPreview.pageCount, 1);
  assert.equal(industryPreview.routeCount, 1);
  assert.equal(industryPreview.appearance.contrastPasses, true);
  assert.equal(industryPreview.pages[0].urlPath, '/');
  assert.equal(industryPreview.routes[0].urlPath, '/');
  const industryHtml = industryPreview.files.find(file => file.localPath === 'index.html').content;
  assert.match(industryHtml, /Edited Fictional Trust/);
  assert.match(industryHtml, /Edited fictional tagline for local preview/);
  assert.match(industryHtml, /Open edited demo contact/);
  assert.equal(JSON.stringify(industryPreview).includes('site:ws20-edited-nonprofit'), false);
  assert.equal(industryPreview.filesDigest.length, 64);
  assert.equal(industryPreview.previewDigest.length, 64);

  const editedMulti = clone(multi);
  editedMulti.site.name = 'Edited Cedar Studio';
  const multiPreview = ws20.composeWs20SitePreview({
    id: 'edited-multi',
    kind: 'site',
    spec: editedMulti,
    scopeKey: 'site:ws20-edited-multi',
    origin: 'https://cedar-lane.example',
    fixturePath: 'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json'
  });
  assert.equal(multiPreview.ok, true);
  assert.equal(multiPreview.kind, 'site');
  assert.equal(multiPreview.layout, 'multi-page');
  assert.equal(multiPreview.pageCount, 9);
  assert.equal(multiPreview.routeCount, 9);
  assert.equal(multiPreview.routes.some(route => route.urlPath === '/services/workshops/'), true);
  assert.equal(multiPreview.routes.some(route => route.urlPath === '/blog/paper-notes/'), true);
  assert.equal(multiPreview.files.find(file => file.localPath === 'index.html').content.includes('Edited Cedar Studio'), true);
  assert.equal(multiPreview.exactPreview, true);
  assert.equal(ws20.validateWs20PreviewPolicy({ files: multiPreview.files }).ok, true);

  const singlePreview = ws20.composeWs20SitePreview({
    id: 'single-demo',
    kind: 'site',
    spec: single,
    scopeKey: 'site:ws20-single-demo',
    origin: 'https://northline-works.example'
  });
  assert.equal(singlePreview.layout, 'single-page');
  assert.equal(singlePreview.pageCount, 1);
  assert.equal(singlePreview.routes.length, 1);
  assert.equal(singlePreview.files.some(file => file.localPath === 'services/workshops/index.html'), false);

  const detected = ws20.validateWs20SiteInput(editedMulti, { scopeKey: 'site:ws20-validate' });
  assert.equal(detected.ok, true);
  assert.equal(detected.kind, 'site');
  assert.equal(detected.layout, 'multi-page');
  assert.equal(detected.contrastPasses, true);
  assert.equal(detected.pageCount, 9);
  assert.equal(ws20.detectWs20SiteKind(editedIndustry), 'industry');
  assert.equal(ws20.detectWs20SiteKind(editedMulti), 'site');
  assert.equal(ws20.detectWs20SiteKind({}), null);

  const kindMismatch = ws20.validateWs20SiteInput(editedIndustry, { kind: 'site', scopeKey: 'site:ws20-mismatch' });
  assert.equal(kindMismatch.ok, false);
  assert.ok(codes(kindMismatch).includes('site_kind_mismatch'));
  const unsupported = ws20.validateWs20SiteInput({ version: 1, name: 'Legacy' });
  assert.equal(unsupported.ok, false);
  assert.ok(codes(unsupported).includes('unsupported_site_kind'));
  const unsupportedKind = ws20.validateWs20SiteInput(editedIndustry, { kind: 'blog' });
  assert.equal(unsupportedKind.ok, false);
  assert.ok(codes(unsupportedKind).includes('unsupported_site_kind'));
});

test('edited brand controls flow through real validate and preview entry points and refuse contrast failures', () => {
  const valid = ws20.validateWs20SiteInput(homeServices, {
    kind: 'industry',
    scopeKey: 'site:ws20-home',
    origin: 'https://copper-latch.example',
    brandControls: { branding: { name: 'Edited Home Brand' } }
  });
  assert.equal(valid.ok, true, valid.formattedErrors);
  assert.equal(valid.brandName, 'Edited Home Brand');
  assert.equal(valid.controlsApplied.branding.name, 'Edited Home Brand');

  const contrast = ws20.validateWs20SiteInput(industry, {
    scopeKey: 'site:ws20-contrast',
    brandControls: { branding: { accent: '#f0f0f0', accentForeground: '#ffffff', focusRing: '#ffffff' } }
  });
  assert.equal(contrast.ok, false);
  assert.ok(codes(contrast).includes('branding_contrast_failed'));
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'bad-brand',
    kind: 'industry',
    spec: industry,
    scopeKey: 'site:ws20-bad-brand',
    brandControls: { branding: { accent: '#f0f0f0', accentForeground: '#ffffff', focusRing: '#ffffff' } }
  }), error => error.code === 'branding_contrast_failed' || codes(error).includes('branding_contrast_failed'));

  const resolved = resolveAppearance({ preset: 'signal', colorMode: 'dark', density: 'compact', branding: { name: 'Edited Home Brand' } });
  assert.equal(resolved.contrast.passes, true);
});

test('site preview refuses executable values, scripts, arbitrary fields, secrets and callbacks without invoking them', () => {
  let called = 0;
  const executableSpec = clone(industry);
  executableSpec.onRender = () => { called += 1; };
  const executableFunction = clone(industry);
  executableFunction.modules[0].props = { name: () => { called += 1; } };
  const functionResult = ws20.validateWs20SiteInput(executableSpec);
  assert.equal(functionResult.ok, false);
  assert.ok(codes(functionResult).includes('executable_value_refused'));
  assert.equal(called, 0);
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'executable',
    kind: 'industry',
    spec: executableSpec,
    scopeKey: 'site:ws20-executable'
  }), error => error.code === 'executable_value_refused');
  assert.equal(called, 0);
  assert.throws(() => ws20.applyWs20BrandControls(executableSpec, 'industry'), error => error.code === 'executable_value_refused');
  assert.equal(called, 0);

  const unknownField = clone(industry);
  unknownField.script = '<script>alert(1)</script>';
  assert.ok(codes(ws20.validateWs20SiteInput(unknownField)).includes('unknown_field'));
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'unknown-field',
    kind: 'industry',
    spec: unknownField,
    scopeKey: 'site:ws20-unknown'
  }), error => codes(error).includes('unknown_field'));

  const scriptCopy = clone(industry);
  scriptCopy.tagline = '<script>alert(1)</script>';
  assert.ok(codes(ws20.validateWs20SiteInput(scriptCopy)).includes('forbidden_markup'));
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'script-copy',
    kind: 'industry',
    spec: scriptCopy,
    scopeKey: 'site:ws20-script'
  }), error => codes(error).includes('forbidden_markup'));

  const arbitraryModule = clone(industry);
  arbitraryModule.modules.splice(2, 0, { id: 'custom.html', props: { html: '<script>alert(1)</script>' } });
  assert.ok(codes(ws20.validateWs20SiteInput(arbitraryModule)).includes('unknown_module_id'));

  const secret = 'ghp_' + 's'.repeat(36);
  const secretSpec = clone(industry);
  secretSpec.name = secret;
  const secretResult = ws20.validateWs20SiteInput(secretSpec);
  assert.equal(secretResult.ok, false);
  assert.ok(codes(secretResult).includes('secret_detected'));
  assert.equal(JSON.stringify(secretResult).includes(secret), false);
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'secret',
    kind: 'industry',
    spec: secretSpec,
    scopeKey: 'site:ws20-secret'
  }), error => !JSON.stringify(error).includes(secret) && codes(error).includes('secret_detected'));

  const badUrl = clone(multi);
  badUrl.site.about = 'Visit https://live-service.example for a real quote';
  assert.ok(codes(ws20.validateWs20SiteInput(badUrl)).includes('forbidden_url_in_copy'));

  const contactFormSpec = clone(multi);
  contactFormSpec.pages.contact.sections = [{
    key: 'contact',
    module: 'contact.split-form',
    props: {
      heading: 'Fictional contact panel',
      intro: 'Use the sample address for this local preview.',
      note: 'No live form submission is enabled.',
      submitLabel: 'Send demo note'
    }
  }];
  const contactPreview = ws20.composeWs20SitePreview({
    id: 'contact-preview',
    kind: 'site',
    spec: contactFormSpec,
    scopeKey: 'site:ws20-contact'
  });
  const contactHtml = contactPreview.files.find(file => file.localPath === 'contact/index.html').content;
  assert.doesNotMatch(contactHtml, /<form\b|<script\b|\bsrc\s*=|\bhref\s*=\s*["']https?:|sendBeacon/i);
  assert.match(contactHtml, /currently unavailable/i);
  assert.match(contactHtml, /mailto:hello@cedar-lane\.example/);

  assert.throws(() => ws20.validateWs20SiteInput(industry, { onValid: () => { called += 1; } }), /Unknown validateWs20SiteInput option/);
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'callback',
    kind: 'industry',
    spec: industry,
    scopeKey: 'site:ws20-callback',
    onRender: () => { called += 1; }
  }), /Unknown composeWs20SitePreview option/);
  assert.equal(called, 0);

  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'Bad ID',
    kind: 'industry',
    spec: industry,
    scopeKey: 'site:ws20-bad-id'
  }), error => error.code === 'invalid_preview_site_id');
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'no-scope',
    kind: 'industry',
    spec: industry
  }), error => error.code === 'scope_key_required');
  assert.throws(() => ws20.composeWs20SitePreview({
    id: 'bad-fixture',
    kind: 'industry',
    spec: industry,
    scopeKey: 'site:ws20-fixture',
    fixturePath: '../outside.json'
  }), error => error.code === 'unsafe_fixture_path');
});
