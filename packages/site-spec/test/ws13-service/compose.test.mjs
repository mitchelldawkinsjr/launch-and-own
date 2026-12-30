// WS13 deterministic composition tests: shell, accessible markup, scoped
// styles, local assets, SEO, contact/CTA destinations, refusals, stale
// evidence and callback isolation (M3 hub #313, work thread #357).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws13 from '../../src/ws13-service/index.mjs';
import {
  ALLOWED_CLASSES,
  validateRenderedHtml,
  validateClassTokens
} from '../../../../src/ws3-define/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(
  join(ROOT, 'packages/site-spec/test/ws13-service/fixtures', name),
  'utf8'
));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-ws13.fieldnote.json');
const signal = fixture('site-spec-ws13.signal.json');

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

function assertScopedCss(html, { preset, colorMode, density, rootId }) {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  assert.ok(style, 'page must carry one inline scoped style block');
  const appearance = resolveAppearance({ preset, colorMode, density });
  const checked = validateScopedCss(style, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  assert.equal(checked.ok, true, checked.errors.join(', '));
  assert.ok(style.includes('[data-lo-scope="' + rootId + '"]'));
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /focus-visible/);
  assert.match(style, /--lo-density-touch-target/);
}

test('fieldnote single-page composes service and story variants with scoped styles and accessible frames', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws13.composeWs13Site(fieldnote, { scopeKey });
  assert.equal(bundle.schema, ws13.WS13_COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws13.WS13_COMPOSITION_VERSION);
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
  assert.deepEqual(bundle.ws13.variantIds, ws13.WS13_MODULE_IDS);
  assert.deepEqual(bundle.ws13.rendererIds, ws13.WS13_MODULE_IDS);
  assert.deepEqual(bundle.ws13.styleIds, ws13.WS13_MODULE_IDS);

  const renderCheck = ws13.validateWs13RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = ws13.validateWs13ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));

  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Alder &amp; Rye \| Slow meals, baked in the neighborhood<\/title>/);
  assert.match(html, /<div class="lo-root" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<header class="lo-header lo-header-centered" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<main id="main" class="lo-main">/);
  assert.match(html, /<footer class="lo-footer lo-footer-minimal" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.doesNotMatch(html, /<img\b|<picture\b|<link\b|<video\b|url\s*\(/i);
  assert.doesNotMatch(html, /src="http/i);
  assert.doesNotMatch(html, /<script\b/i);
  assert.ok(!html.includes('style="'));

  // Variant-specific scoped content and class markers.
  assert.match(html, /<section [^>]*class="lo-about lo-content lo-section"/);
  assert.match(html, /<h2 class="lo-heading">Alder &amp; Rye<\/h2>/);
  assert.match(html, /<p class="lo-prose">Alder &amp; Rye is a fictional neighborhood bakery/);
  assert.match(html, /role="region" aria-label="Editorial visual rail for Alder &amp; Rye"/);

  assert.match(html, /<section [^>]*class="lo-services lo-services-grid lo-content lo-section"/);
  assert.match(html, /<ul class="lo-list lo-grid">/);
  assert.match(html, /role="region" aria-label="Service visual for Morning pastries"/);
  assert.match(html, /<span class="lo-eyebrow">01<\/span>/);
  assert.match(html, /<h3 class="lo-heading">Morning pastries<\/h3>/);
  assert.match(html, /<h3 class="lo-heading">Catering boxes<\/h3>/);

  assert.match(html, /<section [^>]*class="lo-section lo-facts"/);
  assert.match(html, /<h2 class="lo-heading">How the fixture bakery works<\/h2>/);
  assert.match(html, /<p class="lo-copy">A fictional fixture set of feature cards\.<\/p>/);
  assert.equal((html.match(/<article class="lo-card">/g) || []).length, 3);
  assert.match(html, /<h3 class="lo-heading">Local pickup<\/h3>/);

  assert.match(html, /@media \(min-width: 720px\)/);
  assert.match(html, /@media \(min-width: 1024px\)/);
  assert.match(html, /@media \(max-width: 640px\)/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(html, /\.lo-about\.lo-content/);
  assert.match(html, /\.lo-services\.lo-services-grid\.lo-content/);
  assert.match(html, /\.lo-facts \.lo-grid/);
  assertScopedCss(html, {
    preset: 'fieldnote',
    colorMode: 'light',
    density: 'comfortable',
    rootId: bundle.renderResult.slots.root.instanceId
  });

  // Local responsive frames are CSS-only and recorded with no remote/file asset.
  assert.equal(bundle.localAssets.count, 4);
  for (const item of bundle.localAssets.items) {
    assert.equal(item.kind, 'css-only-responsive-frame');
    assert.equal(item.page, 'index');
    assert.equal(item.remote, false);
    assert.equal(item.src, null);
    assert.equal(item.file, null);
    assert.equal(item.networkRequired, false);
  }
  assert.equal(bundle.localAssets.contract.assetPipeline, 'disabled-pending-asset-contract');

  const again = ws13.composeWs13Site(fieldnote, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  assert.equal(again.renderResult.digest, bundle.renderResult.digest);
  const otherScope = ws13.composeWs13Site(fieldnote, { scopeKey: 'site:other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, html);
  assert.equal(otherScope.exportManifest.specDigest, bundle.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, bundle.renderResult.digest);
  const serialized = JSON.stringify(bundle);
  assert.ok(!serialized.includes(scopeKey), 'scopeKey must never be emitted in the bundle');
});

test('signal multi-page composes four pages with list rows, alternating rows and per-page scoped CSS', () => {
  const scopeKey = 'site:northline';
  const bundle = ws13.composeWs13Site(signal, { scopeKey });
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.preset, 'signal');
  assert.equal(bundle.colorMode, 'dark');
  assert.equal(bundle.density, 'compact');
  assert.deepEqual(
    bundle.renderResult.pages.map(page => page.path),
    ['public/index.html', 'public/about/index.html', 'public/services/index.html', 'public/contact/index.html']
  );
  assert.equal(ws13.validateWs13RenderResult(bundle.renderResult, { spec: signal, scopeKey }).ok, true);
  assert.equal(ws13.validateWs13ExportManifest(bundle.exportManifest, {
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
    assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(html, /\.lo-services\.lo-services-stack\.lo-content/);
    assert.match(html, /\.lo-facts \.lo-columns/);
  }
  for (let indexPage = 0; indexPage < bundle.renderResult.pages.length; indexPage += 1) {
    assertScopedCss(bundle.renderResult.pages[indexPage].html, {
      preset: 'signal',
      colorMode: 'dark',
      density: 'compact',
      rootId: bundle.renderResult.slots.root.instanceId
    });
  }
  assert.match(index, /<h1 class="lo-heading">Fabrication and repair for small studios<\/h1>/);
  assert.match(index, /class="lo-hero lo-hero-split lo-section"/);
  assert.match(index, /class="lo-section lo-facts"/);
  assert.equal((index.match(/<article class="lo-columns">/g) || []).length, 2);
  assert.match(index, /role="region" aria-label="Measured shop fixture diagram in mineral tones"/);
  assert.match(index, /role="region" aria-label="Compact welding bench illustration in cobalt tones"/);
  assert.match(index, /aria-current="page">Home<\/a>/);
  assert.match(about, /aria-current="page">About<\/a>/);
  assert.match(services, /aria-current="page">Services<\/a>/);
  assert.match(contact, /aria-current="page">Contact<\/a>/);

  assert.match(about, /<section [^>]*class="lo-about lo-content lo-section"/);
  assert.match(about, /<h2 class="lo-heading">Northline Works<\/h2>/);
  assert.match(services, /<section [^>]*class="lo-services lo-services-stack lo-content lo-section"/);
  assert.match(services, /<ul class="lo-list">/);
  assert.equal((services.match(/<li class="lo-columns">/g) || []).length, 4);
  assert.match(services, /<h3 class="lo-heading">Fixture repair<\/h3>/);
  assert.match(services, /not available yet|Shop consultations/);
  const servicesBody = services.replace(/<style>[\s\S]*?<\/style>/, '');
  assert.equal(servicesBody.includes('role="region"'), false, 'service list emits no media frames');
  assert.match(contact, /href="mailto:studio@northline\.example"/);

  assert.equal(bundle.localAssets.count, 4);
  assert.deepEqual(
    bundle.localAssets.items.map(item => item.page),
    ['index', 'index', 'index', 'about']
  );
  assert.ok(bundle.localAssets.items.every(item => item.remote === false && item.src === null && item.file === null));
  assert.ok(bundle.localAssets.items.some(item => item.alt === 'Measured shop fixture diagram in mineral tones'));
});

test('canonical origin emits deterministic sitemap/robots and canonical URLs only when explicit', () => {
  const origin = 'https://northline.example';
  const bundle = ws13.composeWs13Site(signal, { scopeKey: 'site:northline', origin });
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
  assert.equal(ws13.validateWs13ExportManifest(bundle.exportManifest, {
    spec: signal,
    pages: bundle.renderResult.pages
  }).ok, true);

  const noOrigin = ws13.composeWs13Site(signal, { scopeKey: 'site:northline' });
  assert.equal(noOrigin.seo.origin, null);
  assert.equal(noOrigin.files.some(file => file.localPath === 'sitemap.xml'), false);
  assert.equal(noOrigin.files.some(file => file.localPath === 'robots.txt'), false);

  assert.throws(
    () => ws13.composeWs13Site(signal, { scopeKey: 'site:northline', origin: 'http://northline.example' }),
    error => error instanceof ws13.Ws13CompositionError &&
      error.errors.some(entry => entry.code === 'invalid_canonical_origin')
  );
});

test('explicit blank about omits invented prose and blank contactEmail omits mailto links', () => {
  const blankAbout = clone(fieldnote);
  blankAbout.about = '';
  const aboutBundle = ws13.composeWs13Site(blankAbout, { scopeKey: 'site:alder-rye' });
  const aboutHtml = aboutBundle.renderResult.pages[0].html;
  assertCleanHtml(aboutHtml);
  assert.ok(!aboutHtml.includes('<p class="lo-prose">'), 'blank about must not invent story copy');
  assert.match(aboutHtml, /role="region" aria-label="Editorial visual rail for Alder &amp; Rye"/);

  const noEmail = clone(fieldnote);
  delete noEmail.contactEmail;
  const noEmailBundle = ws13.composeWs13Site(noEmail, { scopeKey: 'site:no-email' });
  const html = noEmailBundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assert.ok(!html.includes('mailto:'));
  assert.match(html, /<h2 class="lo-heading">Contact<\/h2>/);
  assert.equal(ws13.validateWs13RenderResult(noEmailBundle.renderResult, {
    spec: noEmail,
    scopeKey: 'site:no-email'
  }).ok, true);
});

test('contact.form compatibility still requires and validates an attachment through WS13 composition', () => {
  const formSpec = clone(fieldnote);
  formSpec.modules = formSpec.modules.map(entry =>
    entry.id === 'contact.direct' ? { id: 'contact.form' } : entry
  );
  const missing = ws13.validateWs13ForComposition(formSpec, { scopeKey: 'site:form' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some(error => error.code === 'contact_form_required' || error.code === 'invalid_contact_form'));

  let callbackCalls = 0;
  const bad = ws13.validateWs13ForComposition(formSpec, {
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
  const bundle = ws13.composeWs13Site(formSpec, {
    scopeKey: 'site:form',
    contactForm: form
  });
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html, { contactForm: form });
  assert.match(html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(html, /data-sitekey="sitekey-12345678"/);
  assert.match(html, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
  assert.match(html, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
  assert.equal(ws13.validateWs13RenderResult(bundle.renderResult, {
    spec: formSpec,
    scopeKey: 'site:form',
    contactForm: form
  }).ok, true);
  assert.equal(ws13.validateWs13ExportManifest(bundle.exportManifest, {
    spec: formSpec,
    pages: bundle.renderResult.pages,
    contactForm: form
  }).ok, true);
});

test('invalid WS13 specs refuse composition with structured page/module/field errors and no output', () => {
  const missingItems = clone(fieldnote);
  missingItems.modules[4].props = { heading: 'No items' };
  assert.throws(
    () => ws13.composeWs13Site(missingItems, { scopeKey: 'site:alder-rye' }),
    error => error instanceof ws13.Ws13CompositionError &&
      error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'items_required' && entry.moduleId === 'features.card-grid')
  );

  const unsafe = clone(fieldnote);
  unsafe.modules[4].props.items[0].title = 'javascript:alert(1)';
  const unsafeResult = ws13.validateWs13ForComposition(unsafe, { scopeKey: 'site:alder-rye' });
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.moduleId === 'features.card-grid' && error.code === 'forbidden_scheme'));

  const specBoundProps = clone(fieldnote);
  specBoundProps.modules[2].props = { name: 'Wrong' };
  const specBoundResult = ws13.validateWs13ForComposition(specBoundProps, { scopeKey: 'site:alder-rye' });
  assert.equal(specBoundResult.ok, false);
  assert.ok(specBoundResult.errors.some(error => error.code === 'props_not_allowed_for_spec_bound'));

  const blankAlt = clone(signal);
  delete blankAlt.modules[2].props.items[0].alt;
  const blankAltResult = ws13.validateWs13ForComposition(blankAlt, { scopeKey: 'site:northline' });
  assert.equal(blankAltResult.ok, false);
  assert.ok(blankAltResult.errors.some(error => error.moduleId === 'features.alternating' && error.code === 'alt_required'));

  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'carousel.auto' });
  const unknownResult = ws13.validateWs13ForComposition(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'carousel.auto'));

  const builtin = clone(fieldnote);
  builtin.modules[1].props = { heading: 'Nope' };
  assert.throws(
    () => ws13.composeWs13Site(builtin, { scopeKey: 'site:alder-rye' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'props_not_allowed_for_builtin')
  );

  const legacy = { name: 'Legacy', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws13.validateWs13ForComposition(legacy, { scopeKey: 'site:legacy' });
  assert.equal(legacyResult.ok, false);
  assert.ok(legacyResult.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const missingScope = ws13.validateWs13ForComposition(fieldnote, {});
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const withoutScope = ws13.validateWs13ForComposition(fieldnote, { requireScope: false });
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.validation.instancePlan, null);
});

test('renderer overrides remain bounded by WS3/WS5 safety and never leak secrets or invoke callbacks', () => {
  assert.throws(
    () => ws13.composeWs13Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'services.image-grid': () => ({ tag: 'section', classes: ['evil-class'], html: '<h2 class="lo-heading">X</h2>' }) }
    }),
    error => error instanceof ws13.Ws13CompositionError && error.code === 'invalid_renderer_classes'
  );
  assert.throws(
    () => ws13.composeWs13Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'services.image-grid': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2><script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );
  assert.throws(
    () => ws13.composeWs13Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: {
        'contact.direct': () => ({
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
    ws13.composeWs13Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'services.image-grid': () => { throw new Error('failed with ' + token); } }
    });
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown);
  assert.ok(!JSON.stringify(thrown).includes(token));
  assert.ok(!JSON.stringify(thrown.errors).includes(token));

  let optionCalls = 0;
  assert.throws(
    () => ws13.composeWs13Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      onCompose: () => { optionCalls += 1; }
    }),
    error => error instanceof TypeError && /Unknown composeWs13Site option/.test(error.message)
  );
  assert.equal(optionCalls, 0);
});

test('stale or substituted render/export evidence is refused without invoking mutation callbacks', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws13.composeWs13Site(fieldnote, { scopeKey });

  const tamperedRender = clone(bundle.renderResult);
  tamperedRender.pages[0].html = tamperedRender.pages[0].html.replace('Morning pastries', 'Tampered');
  const staleRender = ws13.validateWs13RenderResult(tamperedRender, { spec: fieldnote, scopeKey });
  assert.equal(staleRender.ok, false);
  assert.ok(staleRender.errors.some(error => error.code === 'approval_digest_mismatch' || error.code === 'stale_page_evidence'));

  const wrongProvenance = clone(bundle.renderResult);
  wrongProvenance.provenance.specDigest = '0'.repeat(64);
  const badProvenance = ws13.validateWs13RenderResult(wrongProvenance, { spec: fieldnote, scopeKey });
  assert.equal(badProvenance.ok, false);
  assert.ok(badProvenance.errors.some(error => error.code === 'provenance_mismatch'));

  const wrongScope = ws13.validateWs13RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey: 'site:other' });
  assert.equal(wrongScope.ok, false);
  assert.ok(wrongScope.errors.some(error => error.code === 'slot_plan_mismatch'));

  const tamperedCss = clone(bundle.renderResult);
  tamperedCss.pages[0].html = tamperedCss.pages[0].html.replace('.lo-about.lo-content', '.lo-about.lo-content { color: #ff0000; } .lo-about.lo-content');
  const badCss = ws13.validateWs13RenderResult(tamperedCss, { spec: fieldnote, scopeKey });
  assert.equal(badCss.ok, false);
  assert.ok(badCss.errors.some(error => error.code === 'scoped_css_invalid'));

  const tamperedExport = clone(bundle.exportManifest);
  tamperedExport.pages[0].sha256 = '0'.repeat(64);
  const staleExport = ws13.validateWs13ExportManifest(tamperedExport, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(staleExport.ok, false);
  assert.ok(staleExport.errors.some(error => error.code === 'stale_page_evidence'));

  const substitutedSpec = clone(fieldnote);
  substitutedSpec.name = 'Other Bakery';
  const staleSpec = ws13.validateWs13ExportManifest(bundle.exportManifest, { spec: substitutedSpec });
  assert.equal(staleSpec.ok, false);
  assert.ok(staleSpec.errors.some(error => error.code === 'export_spec_digest_mismatch'));
  assert.ok(staleSpec.errors.some(error => error.code === 'stale_provenance'));

  let callbacks = 0;
  const attempted = {
    onExport: () => { callbacks += 1; },
    onWrite: () => { callbacks += 1; }
  };
  assert.equal(ws13.validateWs13ExportManifest(bundle.exportManifest, {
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
    const bundle = ws13.composeWs13Site(signal, {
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
    const again = ws13.composeWs13Site(signal, { scopeKey, origin: 'https://northline.example' });
    assert.equal(JSON.stringify(again), serialized);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
