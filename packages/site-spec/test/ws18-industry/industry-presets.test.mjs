// WS18 industry preset behavior tests (M4 hub #313): distinct visual
// directions, responsive navigation, accessible primary CTA, fictional demo
// data, licensed assets, editable specs, refusals, stale evidence and callback
// isolation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws18 from '../../src/ws18-industry/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const readJson = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const codes = result => result.errors.map(entry => entry.code);

const fixtures = Object.fromEntries(ws18.WS18_INDUSTRY_PRESETS.map(preset => [
  preset.id,
  readJson('packages/site-spec/src/ws18-industry/' + preset.fixture)
]));
const bundles = Object.fromEntries(ws18.WS18_INDUSTRY_PRESETS.map(preset => [
  preset.id,
  ws18.composeWs18Site(fixtures[preset.id], { scopeKey: preset.scopeKey, origin: preset.origin })
]));

test('each industry demo has responsive navigation and an accessible primary CTA on the index', () => {
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const bundle = bundles[preset.id];
    const spec = fixtures[preset.id];
    const pages = bundle.renderResult.pages;
    for (const page of pages) {
      assert.match(page.html, /<nav class="lo-nav" aria-label="Main navigation">/);
      assert.match(page.html, /aria-current="page"/);
      assert.match(bundle.renderResult.stylesheet.content, /@media \(max-width: 640px\)/);
      assert.match(bundle.renderResult.stylesheet.content, /@media \(min-width: 720px\)/);
      assert.match(bundle.renderResult.stylesheet.content, /@media \(min-width: 1024px\)/);
      assert.match(bundle.renderResult.stylesheet.content, /:focus-visible/);
      assert.match(bundle.renderResult.stylesheet.content, /min-height: var\(--lo-density-touch-target\)/);
    }
    if (preset.layout === 'multi-page') {
      for (const page of pages) {
        const pageSlot = bundle.renderResult.slots.pages.find(entry => entry.path === page.path);
        const label = pageSlot.page === 'index' ? 'Home'
          : pageSlot.page === 'about' ? 'About'
            : pageSlot.page === 'services' ? 'Services' : 'Contact';
        assert.ok(page.html.includes('aria-current="page">' + label + '</a>'), preset.id + ' current page nav for ' + page.path);
        for (const href of ['/', '/about/', '/services/', '/contact/']) {
          assert.ok(page.html.includes('href="' + href + '"'), preset.id + ' nav route ' + href);
        }
      }
    } else {
      const html = pages[0].html;
      assert.match(html, /href="#lo-[a-f0-9]{12}"/);
      assert.match(html, /href="#lo-[a-f0-9]{12}">About<\/a>/);
      assert.match(html, /href="#lo-[a-f0-9]{12}">Services<\/a>/);
    }
    if (preset.shell.some(id => id === 'navigation.centered' || id === 'navigation.overlay')) {
      for (const page of pages) {
        assert.match(page.html, /<details class="lo-card"><summary>Menu<\/summary>/);
        assert.match(bundle.renderResult.stylesheet.content, /\.lo-nav details \.lo-stack a/);
      }
    }

    const indexSpec = spec.modules.find(entry =>
      entry.id === preset.primaryCtaModule && (entry.page ?? 'index') === 'index'
    );
    assert.ok(indexSpec, preset.id + ' must declare an index primary CTA');
    const actionLabel = indexSpec.props.actionLabel;
    const indexHtml = pages[0].html;
    assert.match(indexHtml, /class="lo-cta[^"]*"/);
    assert.ok(indexHtml.includes('>' + actionLabel + '</a>'), preset.id + ' CTA label must render');
    assert.match(indexHtml, /<a class="lo-action" href="[^"]+"[^>]*>/);
    if (preset.layout === 'single-page') {
      assert.ok(indexHtml.includes('href="mailto:' + preset.demoEmail + '"'));
    } else {
      assert.ok(indexHtml.includes('href="/contact/"'));
    }
    const ctaMarkup = indexHtml.slice(indexHtml.indexOf('lo-cta'));
    assert.match(ctaMarkup, /<a class="lo-action"/);
    assert.doesNotMatch(ctaMarkup.slice(0, 400), /<button\b/);
  }
});

test('industry demos use clearly fictional demo data and owned asset metadata', () => {
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const spec = fixtures[preset.id];
    const bundle = bundles[preset.id];
    const serialized = JSON.stringify(spec);
    assert.match(serialized, /fictional/i, preset.id + ' must clearly label fictional demo data');
    assert.equal(spec.contactEmail.endsWith('.example'), true);
    assert.equal(preset.origin.endsWith('.example'), true);
    const pagesText = bundle.renderResult.pages.map(page => page.html).join('\n');
    assert.match(pagesText, /fictional/i);
    for (const email of pagesText.matchAll(/mailto:([^"]+)/g)) {
      assert.equal(email[1].endsWith('.example'), true, 'all demo emails must use .example');
    }
    assert.doesNotMatch(pagesText, /tel:/i);
    assert.doesNotMatch(pagesText, /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/);
    assert.equal(bundle.assetRights.ownedCount > 0, true, preset.id + ' must include owned demo assets');
    assert.ok(bundle.assetRights.items.some(item => item.rights === 'owned' && /demo artwork/i.test(item.alt)));
    assert.equal(bundle.assetRights.policy.requiredRightsValue, 'owned');
    assert.ok(bundle.localAssets.items.every(item =>
      item.remote === false && item.src === null && item.file === null && item.networkRequired === false
    ));
    assert.doesNotMatch(pagesText, /<img\b|<picture\b|<iframe\b|\bsrc\s*=|url\s*\(/i);
  }
});

test('contact.split-form renders the honest unavailable state and never fakes a live form', () => {
  for (const preset of ws18.WS18_INDUSTRY_PRESETS.filter(entry => entry.layout === 'multi-page')) {
    const bundle = bundles[preset.id];
    const spec = fixtures[preset.id];
    const contactPage = bundle.renderResult.pages.find(page => page.path === 'public/contact/index.html');
    assert.ok(contactPage, preset.id + ' contact page');
    assert.doesNotMatch(contactPage.html, /<form\b/i);
    assert.doesNotMatch(contactPage.html, /message sent|thank you|submitted successfully/i);
    assert.match(contactPage.html, /href="mailto:[^"]+\.example"/);
    if (spec.modules.some(entry => entry.id === 'contact.split-form')) {
      assert.match(contactPage.html, /The online contact form is currently unavailable\./);
    }
  }
});

test('each editable industry spec accepts safe edits and recomposes with new content and digests', () => {
  const original = fixtures.nonprofit;
  const originalBundle = bundles.nonprofit;
  const edited = clone(original);
  edited.name = 'Lantern Square Demo Edit';
  edited.tagline = 'An edited fictional tagline for the nonprofit demo';
  edited.branding.name = 'Lantern Square Demo Edit';
  const cta = edited.modules.find(entry => entry.id === 'cta.banner');
  cta.props.actionLabel = 'Start an edited demo chat';
  cta.props.heading = 'Edited fictional volunteer heading';

  const validation = ws18.validateWs18Spec(edited, { scopeKey: 'site:ws18-nonprofit-edit' });
  assert.equal(validation.ok, true, validation.errors.map(entry => entry.code + '@' + entry.path).join(', '));
  const bundle = ws18.composeWs18Site(edited, {
    scopeKey: 'site:ws18-nonprofit-edit',
    origin: 'https://lantern-square-edit.example'
  });
  const html = bundle.renderResult.pages[0].html;
  assert.match(html, /Lantern Square Demo Edit/);
  assert.match(html, /An edited fictional tagline for the nonprofit demo/);
  assert.match(html, /Edited fictional volunteer heading/);
  assert.match(html, /Start an edited demo chat/);
  assert.notEqual(bundle.summary.specDigest, originalBundle.summary.specDigest);
  assert.notEqual(bundle.summary.approvalDigest, originalBundle.summary.approvalDigest);
  assert.equal(html.includes('hello@lantern-square.example'), true);

  const layoutEdit = clone(fixtures['home-services']);
  layoutEdit.modules.find(entry => entry.id === 'services.image-grid').page = 'services';
  layoutEdit.modules.find(entry => entry.id === 'features.alternating').page = 'about';
  layoutEdit.modules.find(entry => entry.id === 'about.editorial').page = 'services';
  const layoutValidation = ws18.validateWs18Spec(layoutEdit, { scopeKey: 'site:ws18-home-edit' });
  assert.equal(layoutValidation.ok, true, layoutValidation.errors.map(entry => entry.code).join(', '));
  const layoutBundle = ws18.composeWs18Site(layoutEdit, { scopeKey: 'site:ws18-home-edit' });
  assert.notEqual(layoutBundle.summary.approvalDigest, bundles['home-services'].summary.approvalDigest);
});

test('invalid edits, secrets, unsafe markup and contrast failures are refused with structured codes', () => {
  const base = fixtures.nonprofit;
  const validate = mutate => {
    const copy = clone(base);
    mutate(copy);
    return ws18.validateWs18Spec(copy, { scopeKey: 'site:ws18-nonprofit' });
  };

  assert.ok(codes(validate(spec => { spec.modules.splice(2, 0, { id: 'unknown.variant' }); })).includes('unknown_module_id'));
  assert.ok(codes(validate(spec => { spec.tagline = '<script>alert(1)</script>'; })).includes('forbidden_markup'));
  assert.ok(codes(validate(spec => { spec.modules[1].props = { name: 'Not allowed' }; })).includes('props_not_allowed_for_spec_bound'));
  assert.ok(codes(validate(spec => { spec.services = []; })).includes('services_required_for_module'));
  assert.ok(codes(validate(spec => { spec.industry = 'unknown-industry'; })).includes('unknown_industry'));
  assert.ok(codes(validate(spec => {
    spec.modules.find(entry => entry.id === 'faq.accordion').key = 'story';
  })).includes('duplicate_module_key'));
  assert.ok(codes(validate(spec => {
    spec.branding = { name: 'Lantern', accent: '#f0f0f0', accentForeground: '#ffffff', focusRing: '#ffffff' };
  })).includes('branding_contrast_failed'));
  assert.ok(codes(validate(spec => {
    spec.modules.find(entry => entry.id === 'cta.banner').props.unknown = 'nope';
  })).includes('unknown_prop'));
  assert.ok(codes(validate(spec => {
    spec.modules.find(entry => entry.id === 'trust.logo-strip').props.items[0].rights = undefined;
  })).includes('media_rights_alt_mismatch'));

  const secret = 'ghp_' + 'z'.repeat(36);
  const secretResult = validate(spec => { spec.name = secret; });
  assert.equal(secretResult.ok, false);
  assert.ok(codes(secretResult).includes('secret_detected'));
  assert.equal(JSON.stringify(secretResult).includes(secret), false);

  const legacy = ws18.validateWs18Spec({ version: 1, name: 'Legacy' });
  assert.equal(legacy.mode, 'legacy-passthrough');
  const composition = ws18.validateWs18ForComposition({ version: 1, name: 'Legacy' }, { scopeKey: 'site:legacy' });
  assert.equal(composition.ok, false);
  assert.ok(codes(composition).includes('legacy_spec_not_composable'));
  assert.equal(ws18.validateWs18ForComposition(base).ok, false);
  assert.ok(codes(ws18.validateWs18ForComposition(base)).includes('scope_key_required'));
  assert.equal(ws18.validateWs18ForComposition(base, { requireScope: false }).ok, true);
});

test('stale or substituted render and export evidence is refused', () => {
  const preset = ws18.WS18_INDUSTRY_PRESETS.find(entry => entry.id === 'home-services');
  const spec = fixtures['home-services'];
  const bundle = bundles['home-services'];

  const badDigest = clone(bundle.renderResult);
  badDigest.digest = '0'.repeat(64);
  const digestCheck = ws18.validateWs18RenderResult(badDigest, { spec, scopeKey: preset.scopeKey });
  assert.equal(digestCheck.ok, false);
  assert.ok(digestCheck.errors.some(entry => entry.code === 'approval_digest_mismatch'));

  const badProvenance = clone(bundle.renderResult);
  badProvenance.provenance.colorMode = 'light';
  const provenanceCheck = ws18.validateWs18RenderResult(badProvenance, { spec, scopeKey: preset.scopeKey });
  assert.equal(provenanceCheck.ok, false);
  assert.ok(provenanceCheck.errors.some(entry => entry.code === 'provenance_mismatch'));

  const wrongSpec = clone(spec);
  wrongSpec.tagline = 'A different spec for stale evidence';
  const staleSpecCheck = ws18.validateWs18RenderResult(bundle.renderResult, {
    spec: wrongSpec,
    scopeKey: preset.scopeKey
  });
  assert.equal(staleSpecCheck.ok, false);

  const badManifestDigest = clone(bundle.exportManifest);
  badManifestDigest.specDigest = 'f'.repeat(64);
  const manifestDigestCheck = ws18.validateWs18ExportManifest(badManifestDigest, {
    spec,
    pages: bundle.renderResult.pages
  });
  assert.equal(manifestDigestCheck.ok, false);
  assert.ok(manifestDigestCheck.errors.some(entry => entry.code === 'export_spec_digest_mismatch'));

  const badManifestProvenance = clone(bundle.exportManifest);
  badManifestProvenance.provenance.colorMode = 'light';
  const manifestProvenanceCheck = ws18.validateWs18ExportManifest(badManifestProvenance, {
    spec,
    pages: bundle.renderResult.pages
  });
  assert.equal(manifestProvenanceCheck.ok, false);
  assert.ok(manifestProvenanceCheck.errors.some(entry =>
    entry.code === 'stale_provenance' || entry.code === 'invalid_provenance'
  ));

  const staleManifestSpec = ws18.validateWs18ExportManifest(bundle.exportManifest, {
    spec: wrongSpec,
    pages: bundle.renderResult.pages
  });
  assert.equal(staleManifestSpec.ok, false);
  assert.ok(staleManifestSpec.errors.some(entry => entry.code === 'export_spec_digest_mismatch'));
});

test('unknown options and renderer callbacks are refused without invoking them', () => {
  const spec = fixtures.nonprofit;
  let callbackCalls = 0;
  const callback = () => { callbackCalls += 1; };
  assert.throws(
    () => ws18.composeWs18Site(spec, { scopeKey: 'site:ws18-nonprofit', onCompose: callback }),
    /Unknown composeWs18Site option/
  );
  assert.throws(
    () => ws18.validateWs18ForComposition(spec, { scopeKey: 'site:ws18-nonprofit', onWrite: callback }),
    /Unknown validateWs18ForComposition option/
  );
  assert.throws(
    () => ws18.composeWs18Site(spec, {
      scopeKey: 'site:ws18-nonprofit',
      renderers: { 'unknown.variant': callback }
    }),
    /Renderers must be a Map|invalid_renderers/i
  );
  assert.throws(
    () => ws18.composeWs18Site(spec, {
      scopeKey: 'site:ws18-nonprofit',
      renderers: { 'hero.split': 'not-a-function' }
    }),
    /Renderers must be a Map|invalid_renderers/i
  );
  assert.equal(callbackCalls, 0);

  const scoped = ws18.composeWs18Site(spec, {
    scopeKey: 'site:ws18-nonprofit',
    renderers: { 'hero.split': ({ normalized, media }) => ({
      tag: 'section',
      classes: ['lo-hero', 'lo-hero-split', 'lo-section'],
      html: '<h1 class="lo-heading">' + normalized.name + '</h1>' + media({ alt: 'Licensed custom renderer frame' })
    }) }
  });
  assert.equal(scoped.ok, true);
  assert.match(scoped.renderResult.pages[0].html, /Licensed custom renderer frame/);
});
