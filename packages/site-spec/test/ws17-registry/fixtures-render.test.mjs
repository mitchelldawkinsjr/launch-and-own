// WS17 fixture and per-module isolated rendering tests: both-preset 70-case
// validation, real slice renderers, scoped CSS/HTML safety, deterministic IDs,
// unique layouts, no remote assets/scripts/scope-key leak and refusal paths
// (hub #313, work thread #361).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws17 from '../../src/ws17-registry/index.mjs';
import {
  ALLOWED_CLASSES,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import {
  resolveAppearance
} from '../../design-system/index.mjs';
import {
  deriveInstanceId,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_PATH = join(ROOT, 'packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');
const fixtures = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const codes = result => result.errors.map(entry => entry.code);

test('70 both-preset fixture cases validate for all 35 variants across both presets', () => {
  const validation = ws17.validateWs17ModuleFixtures(fixtures);
  assert.equal(validation.ok, true, validation.errors.map(e => e.code + '@' + e.path).join(', '));
  assert.equal(validation.schema, ws17.WS17_FIXTURE_SCHEMA);
  assert.equal(validation.version, ws17.WS17_FIXTURE_VERSION);
  assert.deepEqual(validation.errors, []);
  assert.equal(validation.caseCount, 70);
  assert.equal(validation.expectedCaseCount, 70);
  assert.deepEqual(validation.countsByPreset, { fieldnote: 35, signal: 35 });
  const counts = ws17.fixtureCaseCounts(fixtures);
  for (const id of ws17.WS17_VARIANT_IDS) {
    assert.equal(counts[id], 2, 'both presets required for ' + id);
    assert.equal(ws17.fixtureCasesForVariant(fixtures, id).length, 2);
  }
  for (const entry of fixtures.cases) {
    assert.equal(entry.preset, entry.preset === 'fieldnote' ? 'fieldnote' : 'signal');
    assert.equal(entry.colorMode, entry.preset === 'fieldnote' ? 'light' : 'dark');
    assert.equal(entry.density, entry.preset === 'fieldnote' ? 'comfortable' : 'compact');
  }
});

test('invalid fixture sets are refused with structured codes and redacted diagnostics', () => {
  const mutate = fn => {
    const copy = clone(fixtures);
    fn(copy);
    return ws17.validateWs17ModuleFixtures(copy);
  };
  assert.ok(codes(mutate(doc => { doc.cases[0].moduleId = 'unknown.variant'; })).includes('unknown_module_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.unknown = 'x'; })).includes('unknown_prop'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.name = '<script>alert(1)</script>'; }))
    .includes('forbidden_markup'));
  const secret = 'ghp_' + 'b'.repeat(36);
  const secretResult = mutate(doc => { doc.cases[0].props.name = secret; });
  assert.ok(codes(secretResult).includes('secret_detected'));
  assert.equal(JSON.stringify(secretResult).includes(secret), false);
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props.name; })).some(code => code.includes('required')));
  assert.ok(codes(mutate(doc => { doc.cases[0].preset = 'unknown'; })).includes('invalid_fixture_preset'));
  assert.ok(codes(mutate(doc => { doc.cases[0].colorMode = 'dark'; })).includes('fixture_appearance_mismatch'));
  assert.ok(codes(mutate(doc => { doc.cases[0].density = 'compact'; })).includes('fixture_appearance_mismatch'));
  assert.ok(codes(mutate(doc => { doc.cases[1].id = doc.cases[0].id; })).includes('duplicate_fixture_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].extra = true; })).includes('unknown_module_fixture_case_field'));
  assert.ok(codes(mutate(doc => { doc.extra = true; })).includes('unknown_module_fixture_field'));
  assert.ok(codes(mutate(doc => { doc.schema = 'wrong'; })).includes('invalid_module_fixture_schema'));
  assert.ok(codes(mutate(doc => { doc.version = 2; })).includes('module_fixture_version_unsupported'));
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props; })).includes('fixture_props_invalid_type'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props = null; })).includes('fixture_props_invalid_type'));
  assert.ok(codes(mutate(doc => {
    const entry = doc.cases.find(c => c.moduleId === 'services.image-grid' && c.preset === 'fieldnote');
    delete entry.props.services;
  })).some(code => code === 'services_required' || code === 'missing_declared_content_field'));
  assert.ok(codes(mutate(doc => {
    doc.cases = doc.cases.filter(c => !(c.moduleId === 'hero.centered' && c.preset === 'signal'));
  })).includes('missing_preset_fixture'));
  assert.ok(codes(mutate(doc => {
    doc.cases = doc.cases.filter(c => c.moduleId !== 'hero.centered');
  })).includes('missing_variant_fixture'));
  assert.ok(codes(mutate(doc => {
    const entry = doc.cases.find(c => c.moduleId === 'pricing.plan-grid' && c.preset === 'fieldnote');
    entry.props.plans = [];
  })).some(code => code.includes('plans')));
  assert.equal(mutate(doc => { doc.cases[0].props.name = 'A & B <Studio>'; }).ok, false);
});

test('every variant renders alone in both presets with deterministic IDs, valid HTML/CSS and unique layout', () => {
  const validation = ws17.validateWs17ModuleFixtures(fixtures);
  assert.equal(validation.ok, true);
  const results = [];
  const instanceIds = new Set();
  const skeletonsByPreset = { fieldnote: new Map(), signal: new Map() };
  for (const fixtureCase of validation.cases) {
    const result = ws17.renderIsolatedModule(fixtureCase);
    results.push(result);
    assert.equal(result.schema, ws17.WS17_RENDER_RESULT_SCHEMA);
    assert.equal(result.version, ws17.WS17_RENDER_RESULT_VERSION);
    assert.equal(result.moduleId, fixtureCase.moduleId);
    assert.equal(result.preset, fixtureCase.preset);
    assert.equal(result.colorMode, fixtureCase.colorMode);
    assert.equal(result.density, fixtureCase.density);
    assert.equal(result.library, ws17.WS17_LIBRARY_BY_ID[fixtureCase.moduleId]);
    assert.equal(result.instanceId, deriveInstanceId({
      scopeKey: ws17.WS17_ISOLATION.scopeKey,
      slot: ws17.isolatedSlotFor(fixtureCase.moduleId),
      moduleId: fixtureCase.moduleId
    }));
    assert.match(result.instanceId, /^lo-[a-f0-9]{12}$/);
    assert.match(result.rootId, /^lo-[a-f0-9]{12}$/);
    assert.notEqual(result.instanceId, result.rootId);
    instanceIds.add(result.instanceId);
    assert.deepEqual(
      Object.entries(result.checks).filter(([, ok]) => !ok),
      [],
      fixtureCase.id + ' failed checks'
    );
    assert.equal(validateRenderedHtml(result.html, {
      contactForm: false,
      requireCsp: false,
      maxBytes: 32768
    }).ok, true);
    const appearance = resolveAppearance({
      preset: result.preset,
      colorMode: result.colorMode,
      density: result.density
    });
    const cssCheck = validateScopedCss(result.css, {
      instanceId: result.rootId,
      allowedVars: appearance.cssVars
    });
    assert.equal(cssCheck.ok, true, fixtureCase.id + ': ' + cssCheck.errors.join(', '));
    assert.equal(validateNoSecrets(result.html).ok, true);
    assert.equal(validateNoSecrets(result.css).ok, true);
    assert.equal(result.html.includes(ws17.WS17_ISOLATION.scopeKey), false);
    assert.equal(result.css.includes(ws17.WS17_ISOLATION.scopeKey), false);
    assert.equal(result.html.includes('data-lo-scope="' + result.instanceId + '"'), true);
    assert.equal(result.html.includes('data-lo-scope="' + result.rootId + '"'), true);
    assert.ok(result.css.includes('[data-lo-scope="' + result.rootId + '"]'));
    assert.equal(result.css.includes(':focus-visible'), true);
    assert.equal(result.css.includes('prefers-reduced-motion: reduce'), true);
    assert.equal(result.css.includes('--lo-density-touch-target'), true);
    assert.equal(/<img\b|<script\b|<iframe\b|url\s*\(/i.test(result.html), false);
    assert.equal((result.html.match(/<h1\b/g) || []).length, 1);
    for (const match of result.html.matchAll(/\bclass="([^"]*)"/g)) {
      for (const token of match[1].split(/\s+/).filter(Boolean)) {
        if (token === 'cf-turnstile') continue;
        assert.ok(ALLOWED_CLASSES.includes(token), 'class must be allowlisted: ' + token);
      }
    }
    assert.equal(typeof result.style.strategy, 'string');
    assert.equal(Array.isArray(result.style.markers), true);
    assert.equal(result.style.source.length > 0, true);
    assert.ok(result.counts.htmlBytes > 1000);
    assert.ok(result.counts.cssBytes > 1000);
    assert.equal(result.counts.h1Count, 1);
    assert.equal(result.skeleton.length > 0, true);
    if (skeletonsByPreset[result.preset].has(result.skeleton)) {
      assert.fail('duplicate layout skeleton in ' + result.preset + ': ' +
        skeletonsByPreset[result.preset].get(result.skeleton) + ' and ' + result.moduleId);
    }
    skeletonsByPreset[result.preset].set(result.skeleton, result.moduleId);
    const again = ws17.renderIsolatedModule(fixtureCase);
    assert.equal(again.html, result.html);
    assert.equal(again.css, result.css);
    assert.equal(again.instanceId, result.instanceId);
    assert.equal(again.skeletonDigest, result.skeletonDigest);
  }
  assert.equal(results.length, 70);
  assert.equal(instanceIds.size, 35);
  assert.equal(skeletonsByPreset.fieldnote.size, 35);
  assert.equal(skeletonsByPreset.signal.size, 35);
  assert.deepEqual(ws17.findDuplicateLayouts(results.map(result => ({
    moduleId: result.moduleId,
    preset: result.preset,
    skeleton: result.skeleton
  }))), []);
  for (const id of ws17.WS17_VARIANT_IDS) {
    const fieldnote = results.find(result => result.moduleId === id && result.preset === 'fieldnote');
    const signal = results.find(result => result.moduleId === id && result.preset === 'signal');
    assert.notEqual(fieldnote.html, signal.html, 'preset outputs must differ for ' + id);
    assert.notEqual(fieldnote.css, signal.css, 'preset CSS must differ for ' + id);
    assert.equal(fieldnote.instanceId, signal.instanceId);
  }
});

test('isolated rendering refuses unknown modules, invalid props, invalid scope keys and bad raw inputs', () => {
  assert.throws(() => ws17.renderIsolatedModule({ moduleId: 'unknown.variant', props: {} }),
    error => error.code === 'unknown_module_id');
  assert.throws(() => ws17.renderIsolatedModule({ moduleId: 'hero.centered', props: { unknown: 'x' } }),
    error => error.code === 'invalid_module_props' && error.errors.some(e => e.code === 'unknown_prop'));
  assert.throws(() => ws17.renderIsolatedModule({
    moduleId: 'hero.centered',
    props: { name: 'A & B <Studio>' }
  }), error => error.code === 'invalid_module_props');
  assert.throws(() => ws17.renderIsolatedModule({
    moduleId: 'hero.centered',
    props: fixtures.cases.find(c => c.moduleId === 'hero.centered').props,
    scopeKey: 'user@example.com'
  }), error => error.code === 'invalid_scope_key');
  assert.throws(() => ws17.renderIsolatedModule(null), error => error.code === 'invalid_fixture');
  assert.throws(() => ws17.renderIsolatedModule({
    moduleId: 'hero.centered',
    props: fixtures.cases.find(c => c.moduleId === 'hero.centered').props,
    preset: 'unknown'
  }), error => error.code === 'unknown_preset');
  const changedScope = ws17.renderIsolatedModule({
    moduleId: 'hero.centered',
    props: fixtures.cases.find(c => c.moduleId === 'hero.centered').props,
    scopeKey: 'site:ws17-other'
  });
  const defaultScope = ws17.renderIsolatedModule(fixtures.cases.find(c => c.moduleId === 'hero.centered'));
  assert.notEqual(changedScope.instanceId, defaultScope.instanceId);
  assert.notEqual(changedScope.html, defaultScope.html);
});

test('contact.split-form renders an honest unavailable state by default and only submits with a validated adapter', () => {
  const fixtureCase = fixtures.cases.find(c => c.moduleId === 'contact.split-form' && c.preset === 'fieldnote');
  const unavailable = ws17.renderIsolatedModule(fixtureCase);
  assert.match(unavailable.html, /The online contact form is currently unavailable\./);
  assert.equal(unavailable.html.includes('<form'), false);
  assert.equal(unavailable.html.includes('cf-turnstile'), false);
  assert.equal(/success|submitted/i.test(unavailable.html), false);
  assert.equal(unavailable.checks.htmlContract, true);
  assert.equal(unavailable.checks.noScript, true);

  const contactForm = {
    workerUrl: 'https://demo-form.acct.workers.dev',
    sitekey: 'sitekey-12345678'
  };
  const withAdapter = ws17.renderIsolatedModule(fixtureCase, { contactForm });
  assert.match(withAdapter.html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(withAdapter.html, /data-sitekey="sitekey-12345678"/);
  assert.equal(withAdapter.html.split('https://challenges.cloudflare.com/turnstile/v0/api.js').length - 1, 1);
  assert.equal(withAdapter.html.includes('The online contact form is currently unavailable.'), false);
  assert.equal(withAdapter.checks.htmlContract, true);
  assert.equal(withAdapter.checks.noScript, true);
  assert.equal(/success|submitted/i.test(withAdapter.html), false);

  const invalidAdapter = ws17.renderIsolatedModule(fixtureCase, {
    contactForm: { workerUrl: 'http://insecure.example', sitekey: 'x', extra: true }
  });
  assert.equal(invalidAdapter.html.includes('<form'), false);
  assert.match(invalidAdapter.html, /The online contact form is currently unavailable\./);
});
