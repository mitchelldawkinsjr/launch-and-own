// WS8 deterministic composition tests: shell, accessible markup, local
// assets, SEO, contact/CTA destinations, refusals, stale evidence and callback
// isolation (hub #313, work thread #334).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws8 from '../../src/ws8-implement/index.mjs';
import {
  ALLOWED_CLASSES,
  validateRenderedHtml,
  validateClassTokens
} from '../../../../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(
  join(ROOT, 'packages/site-spec/test/ws8-implement/fixtures', name),
  'utf8'
));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-ws8.fieldnote.json');
const signal = fixture('site-spec-ws8.signal.json');

function assertCleanHtml(html, { contactForm = false } = {}) {
  const check = validateRenderedHtml(html, { contactForm });
  assert.equal(check.ok, true, check.errors.map(error => error.code + '@' + error.path).join(', '));
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    if (contactForm && match[1] === 'cf-turnstile') continue;
    for (const token of match[1].split(/\s+/).filter(Boolean)) {
      assert.ok(ALLOWED_CLASSES.includes(token), 'class must be allowlisted: ' + token);
    }
  }
  const classNames = [...new Set([...html.matchAll(/\bclass="([^"]*)"/g)]
    .flatMap(match => match[1].split(/\s+/).filter(Boolean))
    .filter(token => token !== 'cf-turnstile'))];
  assert.equal(classNames.length > 0, true);
  const checked = validateClassTokens(classNames);
  assert.equal(checked.ok, true, checked.errors.map(error => error.code).join(', '));
}

test('fieldnote single-page composes all five WS8 variants deterministically with accessible controls', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws8.composeWs8Site(fieldnote, { scopeKey });
  assert.equal(bundle.schema, ws8.WS8_COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws8.WS8_COMPOSITION_VERSION);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.mode, 'single-page');
  assert.equal(bundle.preset, 'fieldnote');
  assert.equal(bundle.renderResult.pages.length, 1);
  assert.equal(bundle.renderResult.pages[0].path, 'public/index.html');
  assert.equal(bundle.exportManifest.pageCount, 1);
  assert.equal(bundle.seo.origin, null);
  assert.equal(bundle.seo.pages[0].canonicalUrl, null);
  assert.equal(bundle.files.length, 1);
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult));
  assert.ok(Object.isFrozen(bundle.files));
  assert.deepEqual(bundle.ws8.variantIds, ws8.WS8_MODULE_IDS);
  assert.deepEqual(bundle.ws8.rendererIds, ws8.WS8_MODULE_IDS);

  const renderCheck = ws8.validateWs8RenderResult(bundle.renderResult, {
    spec: fieldnote,
    scopeKey
  });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = ws8.validateWs8ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));

  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Alder &amp; Rye \| Slow meals, baked in the neighborhood<\/title>/);
  assert.match(html, /<meta name="description" content="Alder &amp; Rye is a fictional neighborhood bakery/);
  assert.match(html, /<div class="lo-root" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<header class="lo-header lo-header-centered" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<main id="main" class="lo-main">/);
  assert.match(html, /<footer class="lo-footer lo-footer-minimal" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.ok(!(html.match(/<h1\b[\s\S]*?<\/h1>/)?.[0] || '').includes('WS8'));
  assert.match(html, /@media \(min-width: 720px\)/);
  assert.match(html, /@media \(min-width: 1024px\)/);
  assert.match(html, /@media \(max-width: 640px\)/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(html, /\.lo-action:focus-visible/);
  assert.match(html, /min-height: var\(--lo-density-touch-target\)/);
  assert.doesNotMatch(html, /<img\b|<picture\b|<link\b|url\s*\(/i);
  assert.doesNotMatch(html, /src="http/i);
  assert.doesNotMatch(html, /<script\b/i);
  assert.ok(!html.includes('style="'));

  // Variant-specific accessible content.
  assert.match(html, /class="lo-section lo-content"[^>]*><h2 class="lo-heading">Questions from the counter<\/h2>/);
  assert.equal((html.match(/<details class="lo-card"><summary>/g) || []).length, 2);
  assert.match(html, /Fixture answer: two days ahead is plenty for a standard box\./);
  assert.match(html, /Kind words from the fixture/);
  assert.equal((html.match(/<article class="lo-card"><p class="lo-prose">/g) || []).length, 2);
  assert.match(html, /Sample Neighbor, Fixture reviewer/);
  assert.match(html, /Inside the fixture bakery/);
  assert.match(html, /role="region" aria-label="Warm bread shelf illustration in clay tones"/);
  assert.match(html, /role="region" aria-label="Calm counter scene illustration in paper tones"/);
  assert.match(html, /<span class="lo-eyebrow">Morning<\/span>/);
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-cta lo-cta-band lo-section"/);
  assert.match(html, />Send a note<\/a>/);
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-contact lo-contact-direct lo-section"/);
  assert.match(html, /<h2 class="lo-heading">Visit or write<\/h2>/);
  assert.match(html, /<h3 class="lo-heading">Alder &amp; Rye<\/h3>/);
  assert.match(html, />Email us<\/a>/);
  assert.match(html, /Fixture note: replies usually happen within two business days\./);
  assert.match(html, /href="mailto:hello@alder-rye\.example"/);

  // Local responsive frames are CSS-only and recorded with no remote/file asset.
  assert.equal(bundle.localAssets.count, 2);
  for (const item of bundle.localAssets.items) {
    assert.equal(item.kind, 'css-only-responsive-frame');
    assert.equal(item.page, 'index');
    assert.equal(item.remote, false);
    assert.equal(item.src, null);
    assert.equal(item.file, null);
    assert.equal(item.networkRequired, false);
    assert.equal(item.responsive.aspectRatio.medium, '16 / 9');
  }
  assert.equal(bundle.localAssets.contract.assetPipeline, 'disabled-pending-asset-contract');

  const again = ws8.composeWs8Site(fieldnote, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  assert.equal(again.renderResult.digest, bundle.renderResult.digest);
  const otherScope = ws8.composeWs8Site(fieldnote, { scopeKey: 'site:other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, html);
  assert.equal(otherScope.exportManifest.specDigest, bundle.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, bundle.renderResult.digest);
  const serialized = JSON.stringify(bundle);
  assert.ok(!serialized.includes(scopeKey), 'scopeKey must never be emitted in the bundle');
});

test('signal multi-page composes four pages with shell navigation, focused CTA and accessible pages', () => {
  const scopeKey = 'site:northline';
  const bundle = ws8.composeWs8Site(signal, { scopeKey });
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.preset, 'signal');
  assert.equal(bundle.colorMode, 'dark');
  assert.equal(bundle.density, 'compact');
  assert.deepEqual(
    bundle.renderResult.pages.map(page => page.path),
    ['public/index.html', 'public/about/index.html', 'public/services/index.html', 'public/contact/index.html']
  );
  assert.equal(ws8.validateWs8RenderResult(bundle.renderResult, { spec: signal, scopeKey }).ok, true);
  assert.equal(ws8.validateWs8ExportManifest(bundle.exportManifest, {
    spec: signal,
    pages: bundle.renderResult.pages
  }).ok, true);
  const [index, about, services, contact] = bundle.renderResult.pages.map(page => page.html);
  for (const html of [index, about, services, contact]) {
    assertCleanHtml(html);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.match(html, /class="lo-header lo-header-bar"/);
    assert.match(html, /class="lo-footer lo-footer-columns"/);
    assert.match(html, /data-lo-scope="lo-[a-f0-9]{12}"/);
    assert.match(html, /class="lo-main"/);
    assert.ok(!html.includes('site:northline'));
  }
  assert.match(index, /<h1 class="lo-heading">Fabrication and repair for small studios<\/h1>/);
  assert.match(index, /class="lo-hero lo-hero-split lo-section"/);
  assert.match(index, /class="lo-cta lo-cta-band lo-section"/);
  assert.match(index, /class="lo-grid"/);
  assert.match(index, /href="\/contact\/"/);
  assert.ok(!index.includes('aria-current="page"') || index.includes('<a href="/" aria-current="page">Home</a>'));
  assert.match(index, /aria-current="page">Home<\/a>/);
  assert.match(about, /aria-current="page">About<\/a>/);
  assert.match(services, /aria-current="page">Services<\/a>/);
  assert.match(contact, /aria-current="page">Contact<\/a>/);
  assert.match(about, /Fixture notes/);
  assert.match(about, /Studio Fixture, Sample client/);
  assert.match(services, /Fixture service questions/);
  assert.match(contact, /Contact the fixture studio/);
  assert.match(contact, /mailto:studio@northline\.example/);
  assert.ok(!index.includes('Studio Fixture'));
  assert.equal(bundle.localAssets.count, 5);
  assert.deepEqual(
    bundle.localAssets.items.map(item => item.page),
    ['index', 'index', 'index', 'index', 'about']
  );
  assert.ok(bundle.localAssets.items.every(item => item.remote === false && item.src === null));

  assert.match(about, /href="\/about\/" aria-current="page">About<\/a>/);
  assert.ok(!about.includes('href="\/contact\/" aria-current'));
});

test('canonical origin emits deterministic sitemap/robots and canonical URLs only when explicit', () => {
  const origin = 'https://northline.example';
  const bundle = ws8.composeWs8Site(signal, { scopeKey: 'site:northline', origin });
  assert.equal(bundle.seo.origin, origin);
  assert.deepEqual(bundle.seo.pages.map(page => page.canonicalUrl), [
    'https://northline.example/',
    'https://northline.example/about/',
    'https://northline.example/services/',
    'https://northline.example/contact/'
  ]);
  assert.equal(bundle.files.length, 6);
  const sitemap = bundle.files.find(file => file.localPath === 'sitemap.xml');
  const robots = bundle.files.find(file => file.localPath === 'robots.txt');
  assert.ok(sitemap && robots);
  assert.equal(sitemap.path, 'public/sitemap.xml');
  assert.equal(robots.content, 'User-agent: *\nAllow: /\nSitemap: https://northline.example/sitemap.xml\n');
  assert.equal((sitemap.content.match(/<loc>/g) || []).length, 4);
  for (const file of bundle.files) assert.ok(!file.content.includes('site:northline'));
  assert.equal(ws8.validateWs8ExportManifest(bundle.exportManifest, {
    spec: signal,
    pages: bundle.renderResult.pages
  }).ok, true);

  const noOrigin = ws8.composeWs8Site(signal, { scopeKey: 'site:northline' });
  assert.equal(noOrigin.seo.origin, null);
  assert.equal(noOrigin.files.some(file => file.localPath === 'sitemap.xml'), false);
  assert.equal(noOrigin.files.some(file => file.localPath === 'robots.txt'), false);

  assert.throws(
    () => ws8.composeWs8Site(signal, { scopeKey: 'site:northline', origin: 'http://northline.example' }),
    error => error instanceof ws8.Ws8CompositionError &&
      error.errors.some(entry => entry.code === 'invalid_canonical_origin')
  );
});

test('blank contactEmail omits invented mailto, falls back to the contact anchor and keeps links valid', () => {
  const spec = clone(fieldnote);
  delete spec.contactEmail;
  spec.modules = spec.modules.filter(entry => entry.id !== 'testimonials.quote-grid' && entry.id !== 'services.stack');
  // Add a services module requirement? services.stack removed; hero + faq + gallery + cta + contact = 5 content, valid.
  const bundle = ws8.composeWs8Site(spec, { scopeKey: 'site:no-email' });
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assert.ok(!html.includes('mailto:'));
  assert.match(html, /Contact details are available on request\./);
  const contactId = html.match(/<section id="(lo-[a-f0-9]{12})" class="lo-contact lo-contact-direct lo-section"/)?.[1];
  assert.ok(contactId, 'contact detail section carries a deterministic anchor id');
  assert.match(html, new RegExp('href="#' + contactId + '"'));
  assert.match(html, />Send a note<\/a>/);
  assert.equal(ws8.validateWs8RenderResult(bundle.renderResult, {
    spec,
    scopeKey: 'site:no-email'
  }).ok, true);
});

test('contact.form compatibility still requires and validates an attachment through WS8 composition', () => {
  const formSpec = clone(fieldnote);
  formSpec.modules = formSpec.modules.map(entry =>
    entry.id === 'contact.contact-details' ? { id: 'contact.form' } : entry
  );
  const missing = ws8.validateWs8ForComposition(formSpec, { scopeKey: 'site:form' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some(error => error.code === 'contact_form_required' || error.code === 'invalid_contact_form'));

  let callbackCalls = 0;
  const bad = ws8.validateWs8ForComposition(formSpec, {
    scopeKey: 'site:form',
    contactForm: {
      workerUrl: 'https://demo-form.acct.workers.dev',
      sitekey: 'sitekey-12345678',
      onSubmit: () => { callbackCalls += 1; }
    }
  });
  assert.equal(bad.ok, false);
  assert.equal(callbackCalls, 0, 'contact form callback fields must never be invoked');

  const form = {
    workerUrl: 'https://demo-form.acct.workers.dev',
    sitekey: 'sitekey-12345678'
  };
  const bundle = ws8.composeWs8Site(formSpec, {
    scopeKey: 'site:form',
    contactForm: form
  });
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html, { contactForm: form });
  assert.match(html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(html, /data-sitekey="sitekey-12345678"/);
  assert.match(html, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
  assert.match(html, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
  assert.equal(ws8.validateWs8RenderResult(bundle.renderResult, {
    spec: formSpec,
    scopeKey: 'site:form',
    contactForm: form
  }).ok, true);
  assert.equal(ws8.validateWs8ExportManifest(bundle.exportManifest, {
    spec: formSpec,
    pages: bundle.renderResult.pages,
    contactForm: form
  }).ok, true);
});

test('invalid WS8 specs refuse composition with structured page/module/field errors and no output', () => {
  const missingItems = clone(fieldnote);
  missingItems.modules[2].props = { heading: 'No items' };
  assert.throws(
    () => ws8.composeWs8Site(missingItems, { scopeKey: 'site:alder-rye' }),
    error => error instanceof ws8.Ws8CompositionError &&
      error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'items_required' && entry.moduleId === 'faq.accordion')
  );

  const unsafe = clone(fieldnote);
  unsafe.modules[3].props.items[0].quote = 'javascript:alert(1)';
  const unsafeResult = ws8.validateWs8ForComposition(unsafe, { scopeKey: 'site:alder-rye' });
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.moduleId === 'testimonials.quote-grid' && error.code === 'forbidden_scheme'));

  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'carousel.auto' });
  const unknownResult = ws8.validateWs8ForComposition(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'carousel.auto'));

  const builtin = clone(fieldnote);
  builtin.modules[1].props = { heading: 'Nope' };
  assert.throws(
    () => ws8.composeWs8Site(builtin, { scopeKey: 'site:alder-rye' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'props_not_allowed_for_builtin')
  );

  const legacy = { name: 'Legacy', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws8.validateWs8ForComposition(legacy, { scopeKey: 'site:legacy' });
  assert.equal(legacyResult.ok, false);
  assert.ok(legacyResult.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const missingScope = ws8.validateWs8ForComposition(fieldnote, {});
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const withoutScope = ws8.validateWs8ForComposition(fieldnote, { requireScope: false });
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.validation.instancePlan, null);
});

test('renderer overrides remain bounded by WS3/WS5 safety and never leak secrets or invoke callbacks', () => {
  assert.throws(
    () => ws8.composeWs8Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'faq.accordion': () => ({ tag: 'section', classes: ['evil-class'], html: '<h2 class="lo-heading">X</h2>' }) }
    }),
    error => error instanceof ws8.Ws8CompositionError && error.code === 'invalid_renderer_classes'
  );
  assert.throws(
    () => ws8.composeWs8Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'faq.accordion': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2><script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );
  assert.throws(
    () => ws8.composeWs8Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: {
        'contact.contact-details': () => ({
          tag: 'section',
          classes: ['lo-section'],
          html: '<h2 class="lo-heading">Contact</h2><a class="lo-action" href="mailto:fake@evil.example">Email</a>'
        })
      }
    }),
    error => error.code === 'link_validation_failed' &&
      error.errors.some(entry => entry.code === 'contact_email_mismatch')
  );

  const token = 'ghp_' + 'b'.repeat(36);
  let thrown;
  try {
    ws8.composeWs8Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'faq.accordion': () => { throw new Error('failed with ' + token); } }
    });
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown);
  assert.ok(!JSON.stringify(thrown).includes(token));
  assert.ok(!JSON.stringify(thrown.errors).includes(token));

  let optionCalls = 0;
  assert.throws(
    () => ws8.composeWs8Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      onCompose: () => { optionCalls += 1; }
    }),
    error => error instanceof TypeError && /Unknown composeWs8Site option/.test(error.message)
  );
  assert.equal(optionCalls, 0);
});

test('stale or substituted render/export evidence is refused without invoking mutation callbacks', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws8.composeWs8Site(fieldnote, { scopeKey });

  const tamperedRender = clone(bundle.renderResult);
  tamperedRender.pages[0].html = tamperedRender.pages[0].html.replace('Visit or write', 'Tampered');
  const staleRender = ws8.validateWs8RenderResult(tamperedRender, { spec: fieldnote, scopeKey });
  assert.equal(staleRender.ok, false);
  assert.ok(staleRender.errors.some(error => error.code === 'approval_digest_mismatch' || error.code === 'stale_page_evidence'));

  const wrongProvenance = clone(bundle.renderResult);
  wrongProvenance.provenance.specDigest = '0'.repeat(64);
  const badProvenance = ws8.validateWs8RenderResult(wrongProvenance, { spec: fieldnote, scopeKey });
  assert.equal(badProvenance.ok, false);
  assert.ok(badProvenance.errors.some(error => error.code === 'provenance_mismatch'));

  const wrongScope = ws8.validateWs8RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey: 'site:other' });
  assert.equal(wrongScope.ok, false);
  assert.ok(wrongScope.errors.some(error => error.code === 'slot_plan_mismatch'));

  const tamperedExport = clone(bundle.exportManifest);
  tamperedExport.pages[0].sha256 = '0'.repeat(64);
  const staleExport = ws8.validateWs8ExportManifest(tamperedExport, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(staleExport.ok, false);
  assert.ok(staleExport.errors.some(error => error.code === 'stale_page_evidence'));

  const substitutedSpec = clone(fieldnote);
  substitutedSpec.name = 'Other Bakery';
  const staleSpec = ws8.validateWs8ExportManifest(bundle.exportManifest, { spec: substitutedSpec });
  assert.equal(staleSpec.ok, false);
  assert.ok(staleSpec.errors.some(error => error.code === 'export_spec_digest_mismatch'));
  assert.ok(staleSpec.errors.some(error => error.code === 'stale_provenance'));

  let callbacks = 0;
  const attempted = {
    onExport: () => { callbacks += 1; },
    onWrite: () => { callbacks += 1; }
  };
  assert.equal(ws8.validateWs8ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages,
    ...attempted
  }).ok, true);
  assert.equal(callbacks, 0, 'validation must ignore unknown callback options and never invoke them');
});

test('composition never uses the network or emits a scopeKey', () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => {
    fetchCalls += 1;
    throw new Error('network must not be used');
  };
  try {
    const scopeKey = 'site:alpha-scope-marker';
    const bundle = ws8.composeWs8Site(signal, {
      scopeKey,
      origin: 'https://northline.example'
    });
    assert.equal(fetchCalls, 0);
    const serialized = JSON.stringify(bundle);
    assert.ok(!serialized.includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.seo).includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.localAssets).includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.exportManifest).includes(scopeKey));
    for (const file of bundle.files) {
      assert.ok(!file.content.includes(scopeKey), file.path + ' must not contain scopeKey');
    }
    const again = ws8.composeWs8Site(signal, { scopeKey, origin: 'https://northline.example' });
    assert.equal(JSON.stringify(again), serialized);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Fieldnote FAQ exposes its visible label through native controls', () => {
  const html = ws8.composeWs8Site(fieldnote, { scopeKey: 'site:alder-rye' }).renderResult.pages[0].html;
  const items = fieldnote.modules.find(module => module.id === 'faq.accordion').props.items;
  for (const { question, answer } of items) {
    assert.ok(html.includes('<details class="lo-card"><summary>' + question +
      '</summary><p class="lo-copy">' + answer + '</p></details>'));
  }
});

test('Fieldnote CTA exposes its visible label through native controls', () => {
  const html = ws8.composeWs8Site(fieldnote, { scopeKey: 'site:alder-rye' }).renderResult.pages[0].html;
  assert.match(html, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Send a note<\/a>/);
});

test('Fieldnote Contact exposes its visible label through native controls', () => {
  const html = ws8.composeWs8Site(fieldnote, { scopeKey: 'site:alder-rye' }).renderResult.pages[0].html;
  assert.equal((html.match(/>Email us<\/a>/g) || []).length, 2);
  assert.doesNotMatch(html, /<a [^>]*aria-label="[^"]*"[^>]*>Email us<\/a>/);
});
