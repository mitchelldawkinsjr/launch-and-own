// WS16 deterministic composition tests: shells, accessible markup, extra
// scoped styles, media attribution records, local assets, SEO, refusals,
// stale/substituted evidence and callback isolation (hub #313, work thread
// #360).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws16 from '../../src/ws16-people/index.mjs';
import {
  ALLOWED_CLASSES,
  validateClassTokens,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(
  join(ROOT, 'packages/site-spec/test/ws16-people/fixtures', name),
  'utf8'
));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-ws16.fieldnote.json');
const signal = fixture('site-spec-ws16.signal.json');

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

test('fieldnote multi-page composes all five WS16 variants deterministically with scoped styles and media attribution', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws16.composeWs16Site(fieldnote, { scopeKey });
  assert.equal(bundle.schema, ws16.WS16_COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws16.WS16_COMPOSITION_VERSION);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.preset, 'fieldnote');
  assert.equal(bundle.renderResult.pages.length, 4);
  assert.deepEqual(bundle.renderResult.pages.map(page => page.path), [
    'public/index.html',
    'public/about/index.html',
    'public/services/index.html',
    'public/contact/index.html'
  ]);
  assert.equal(bundle.exportManifest.pageCount, 4);
  assert.equal(bundle.seo.origin, null);
  assert.equal(bundle.seo.pages[0].canonicalUrl, null);
  assert.equal(bundle.files.length, 4);
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult));
  assert.ok(Object.isFrozen(bundle.files));
  assert.deepEqual(bundle.ws16.variantIds, ws16.WS16_MODULE_IDS);
  assert.deepEqual(bundle.ws16.rendererIds, ws16.WS16_MODULE_IDS);
  assert.deepEqual(bundle.ws16.styleContract.styledVariants, [
    'team.people-grid', 'blog.article-grid', 'page-introduction.breadcrumb-banner',
    'team.featured-person', 'blog.article-list'
  ]);

  const renderCheck = ws16.validateWs16RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = ws16.validateWs16ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));

  const [index, about, services, contact] = bundle.renderResult.pages.map(page => page.html);
  for (const html of [index, about, services, contact]) {
    assertCleanHtml(html);
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<div class="lo-root" data-lo-scope="lo-[a-f0-9]{12}">/);
    assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
    assert.match(html, /<main id="main" class="lo-main">/);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.equal((html.match(/<main\b/g) || []).length, 1);
    assert.equal((html.match(/<header\b/g) || []).length, 1);
    assert.equal((html.match(/<footer\b/g) || []).length, 1);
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
    assert.ok(!html.includes(scopeKey));
  }

  // People grid on index.
  assert.match(index, /<h2 class="lo-heading">Meet the fixture team<\/h2>/);
  assert.equal((index.match(/<article class="lo-card">/g) || []).length, 4, 'two people cards plus two article cards');
  assert.match(index, /<h3 class="lo-heading">Mara Ellison<\/h3>/);
  assert.match(index, /<span class="lo-eyebrow">Fixture baker<\/span>/);
  assert.match(index, /role="region" aria-label="Warm illustrated portrait panel for fixture baker Mara Ellison"/);
  assert.match(index, /Fixture Studio portrait frame/);
  assert.ok(!index.includes('href="https://'), 'no external social or media links');
  // Article grid on index: one real internal link, one plain heading.
  assert.match(index, /<h2 class="lo-heading">Notes from the counter<\/h2>/);
  assert.match(index, /Fixture journal · 2026-02-02 · 3 min read/);
  assert.match(index, /<a class="lo-action" href="\/about\/">Read the fixture morning note<\/a>/);
  assert.match(index, /<h3 class="lo-heading">Plain heading fixture<\/h3>/);
  assert.equal((index.match(/>Plain heading fixture<\/h3>/g) || []).length, 1);
  assert.ok(!index.includes('<a class="lo-action" href="">'));
  assert.match(index, /@media \(min-width: 1440px\)/, 'people-grid adds 4-column extra-wide scoped style');

  // Breadcrumb banner on about (no hero) owns the h1; featured person split follows.
  assert.match(about, /<nav class="lo-nav" aria-label="Breadcrumb">/);
  assert.match(about, /<li><a href="\/">Home<\/a><\/li><li><span aria-current="page">About<\/span><\/li>/);
  assert.match(about, /<h1 class="lo-heading">Inside the fixture bakery<\/h1>/);
  assert.match(about, /<h2 class="lo-heading">A closer look<\/h2>/);
  assert.match(about, /<h3 class="lo-heading">Mara Ellison<\/h3>/);
  assert.match(about, /<ul class="lo-list"><li>Fictional fixture highlight one<\/li>/);
  assert.match(about, /role="region" aria-label="Warm editorial fixture panel for the Fieldnote bakery about page"/);

  // Breadcrumb banner on services has bannerLabel without bannerAlt: no frame; breadcrumb h1.
  assert.match(services, /<h1 class="lo-heading">Fixture menu notes<\/h1>/);
  assert.ok(!services.includes('Omitted fixture panel'), 'frame label is not emitted without alt');
  assert.ok(!services.includes('role="region" aria-label='), 'no banner frame without bannerAlt');
  assert.match(services, /<h2 class="lo-heading">Editorial index<\/h2>/);
  assert.match(services, /<article class="lo-stack">/);
  assert.match(services, /<a class="lo-action" href="\/contact\/">Read fixture entry one<\/a>/);
  assert.match(services, /<h3 class="lo-heading">Fixture list entry two<\/h3>/);
  assert.ok(!services.includes('role="region" aria-label='), 'article-list emits no media frames');

  // Local responsive frames are CSS-only and recorded with no remote/file asset.
  assert.equal(bundle.localAssets.count, 6);
  for (const item of bundle.localAssets.items) {
    assert.equal(item.kind, 'css-only-responsive-frame');
    assert.equal(item.remote, false);
    assert.equal(item.src, null);
    assert.equal(item.file, null);
    assert.equal(item.networkRequired, false);
  }
  assert.equal(bundle.ws16.mediaRecords.length, 6);
  for (const record of bundle.ws16.mediaRecords) {
    assert.equal(record.strategy, 'css-only-local-frame');
    assert.equal(record.remote, false);
    assert.equal(record.src, null);
    assert.equal(record.networkRequired, false);
    assert.ok(['owned', 'licensed', 'permission-granted'].includes(record.rights));
  }
  assert.ok(bundle.ws16.mediaRecords.some(record =>
    record.moduleId === 'team.people-grid' &&
    record.attribution === 'Fixture Studio portrait frame' &&
    record.rights === 'owned'));
  assert.ok(bundle.ws16.mediaRecords.some(record => record.rights === 'permission-granted'));

  const again = ws16.composeWs16Site(fieldnote, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  assert.equal(again.renderResult.digest, bundle.renderResult.digest);
  const otherScope = ws16.composeWs16Site(fieldnote, { scopeKey: 'site:other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, index);
  assert.equal(otherScope.exportManifest.specDigest, bundle.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, bundle.renderResult.digest);
  assert.ok(!JSON.stringify(bundle).includes(scopeKey), 'scopeKey must never be emitted in the bundle');
});

test('signal multi-page composes four pages with shell navigation and compact people/editorial content', () => {
  const scopeKey = 'site:northline';
  const bundle = ws16.composeWs16Site(signal, { scopeKey });
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.preset, 'signal');
  assert.equal(bundle.colorMode, 'dark');
  assert.equal(bundle.density, 'compact');
  assert.deepEqual(
    bundle.renderResult.pages.map(page => page.path),
    ['public/index.html', 'public/about/index.html', 'public/services/index.html', 'public/contact/index.html']
  );
  assert.equal(ws16.validateWs16RenderResult(bundle.renderResult, { spec: signal, scopeKey }).ok, true);
  assert.equal(ws16.validateWs16ExportManifest(bundle.exportManifest, {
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
  assert.match(index, /<h2 class="lo-heading">Fixture roster<\/h2>/);
  assert.match(index, /<h3 class="lo-heading">Sample Fabricator<\/h3>/);
  assert.match(index, /href="\/services\/">Open the fixture service route<\/a>/);
  assert.match(index, /aria-current="page">Home<\/a>/);
  assert.match(about, /aria-current="page">About<\/a>/);
  assert.match(services, /aria-current="page">Services<\/a>/);
  assert.match(contact, /aria-current="page">Contact<\/a>/);
  // Breadcrumb banner on about derives trail from emitted routes and owns the single h1.
  assert.match(about, /aria-label="Breadcrumb">/);
  assert.match(about, /<span aria-current="page">About<\/span>/);
  assert.match(about, /<h1 class="lo-heading">Inside the fixture studio<\/h1>/);
  assert.match(about, /<h2 class="lo-heading">Featured person<\/h2>/);
  assert.equal((about.match(/<ul\b/g) || []).length, 1, 'only the breadcrumb list is present; empty highlights are omitted');
  assert.match(about, /<h2 class="lo-heading">Fixture index<\/h2>/);
  assert.match(about, /<article class="lo-stack">/);
  assert.match(contact, /mailto:studio@northline\.example/);
  assert.ok(!index.includes('Fixture shop log'));
  assert.equal(bundle.localAssets.count, 5);
  assert.ok(bundle.localAssets.items.every(item => item.remote === false && item.src === null));
  assert.equal(bundle.ws16.mediaRecords.length, 4);
  assert.ok(bundle.ws16.mediaRecords.some(record => record.rights === 'licensed'));
});

test('breadcrumb-banner on a page with a hero uses h2 and keeps exactly one h1', () => {
  const spec = clone(signal);
  const index = spec.modules.findIndex(entry => entry.id === 'blog.article-grid');
  spec.modules.splice(index + 1, 0, {
    id: 'page-introduction.breadcrumb-banner',
    page: 'index',
    props: {
      eyebrow: 'Fixture index banner',
      heading: 'Hero-adjacent fixture banner',
      intro: 'Must not emit a second h1 beside the hero.'
    }
  });
  const bundle = ws16.composeWs16Site(spec, { scopeKey: 'site:northline' });
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /<h2 class="lo-heading">Hero-adjacent fixture banner<\/h2>/);
  assert.ok(!html.includes('<h1 class="lo-heading">Hero-adjacent fixture banner</h1>'));
});

test('canonical origin emits deterministic sitemap/robots and canonical URLs only when explicit', () => {
  const origin = 'https://northline.example';
  const bundle = ws16.composeWs16Site(signal, { scopeKey: 'site:northline', origin });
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
  assert.equal(ws16.validateWs16ExportManifest(bundle.exportManifest, {
    spec: signal,
    pages: bundle.renderResult.pages
  }).ok, true);

  const noOrigin = ws16.composeWs16Site(signal, { scopeKey: 'site:northline' });
  assert.equal(noOrigin.seo.origin, null);
  assert.equal(noOrigin.files.some(file => file.localPath === 'sitemap.xml'), false);
  assert.equal(noOrigin.files.some(file => file.localPath === 'robots.txt'), false);

  assert.throws(
    () => ws16.composeWs16Site(signal, { scopeKey: 'site:northline', origin: 'http://northline.example' }),
    error => error instanceof ws16.Ws16CompositionError &&
      error.errors.some(entry => entry.code === 'invalid_canonical_origin')
  );
});

test('WS16 scoped style contributions validate as token-only scoped CSS with responsive breakpoints', () => {
  // Build a composed page and extract its inline stylesheet; verify contract.
  const bundle = ws16.composeWs16Site(fieldnote, { scopeKey: 'site:alder-rye' });
  const html = bundle.renderResult.pages[0].html;
  const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>'));
  const rootId = html.match(/<div class="lo-root" data-lo-scope="(lo-[a-f0-9]{12})">/)[1];
  const checked = validateScopedCss(css, {
    instanceId: rootId,
    allowedVars: resolveAppearance({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' }).cssVars
  });
  assert.equal(checked.ok, true, checked.errors.slice(0, 5).join(', '));
  assert.equal(ws16.WS16_STYLE_CONTRACT.variants.length, 5);
  assert.equal(ws16.WS16_STYLE_CONTRACT.breakpoints.extraWideMinPx, 1440);
  for (const id of ws16.WS16_MODULE_IDS) {
    assert.ok(Object.hasOwn(ws16.WS16_STYLE_CONTRIBUTIONS, id));
    const source = JSON.stringify(ws16.WS16_STYLE_CONTRIBUTIONS[id]);
    assert.ok(!/#[0-9a-f]{3,8}/i.test(source), 'no raw colors in ' + id);
    assert.ok(!/url\s*\(/i.test(source), 'no url() in ' + id);
  }
});

test('WS16 style contributions are deterministic and omit unstyled modules', () => {
  const rootId = 'lo-0123456789ab';
  const cssA = ws16.buildWs16StyleCss({
    rootId,
    modules: [{ instanceId: 'lo-aaaaaaaaaaaa', moduleId: 'team.people-grid' }]
  });
  const cssB = ws16.buildWs16StyleCss({
    rootId,
    modules: [{ instanceId: 'lo-aaaaaaaaaaaa', moduleId: 'team.people-grid' }]
  });
  assert.equal(cssA, cssB);
  assert.match(cssA, /\[data-lo-scope="lo-0123456789ab"\] \[data-lo-scope="lo-aaaaaaaaaaaa"\] \.lo-grid/);
  assert.equal(ws16.buildWs16StyleCss({
    rootId,
    modules: [{ instanceId: 'lo-bbbbbbbbbbbb', moduleId: 'header.centered' }]
  }), '');
  assert.throws(() => ws16.buildWs16StyleCss({ rootId: 'bad', modules: [] }), /Invalid instance id/);
});

test('invalid WS16 specs refuse composition with structured page/module/field errors and no output', () => {
  const missingItems = clone(fieldnote);
  const peopleIndex = missingItems.modules.findIndex(entry => entry.id === 'team.people-grid');
  missingItems.modules[peopleIndex].props = { heading: 'No items' };
  assert.throws(
    () => ws16.composeWs16Site(missingItems, { scopeKey: 'site:alder-rye' }),
    error => error instanceof ws16.Ws16CompositionError &&
      error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'items_required' && entry.moduleId === 'team.people-grid')
  );

  const unsafe = clone(fieldnote);
  unsafe.modules[peopleIndex].props.items[0].bio = 'javascript:alert(1)';
  const unsafeResult = ws16.validateWs16ForComposition(unsafe, { scopeKey: 'site:alder-rye' });
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.moduleId === 'team.people-grid' && error.code === 'forbidden_scheme'));

  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'carousel.auto' });
  const unknownResult = ws16.validateWs16ForComposition(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'carousel.auto'));

  const builtin = clone(fieldnote);
  builtin.modules[1].props = { heading: 'Nope' };
  assert.throws(
    () => ws16.composeWs16Site(builtin, { scopeKey: 'site:alder-rye' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'props_not_allowed_for_builtin')
  );

  const legacy = { name: 'Legacy', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws16.validateWs16ForComposition(legacy, { scopeKey: 'site:legacy' });
  assert.equal(legacyResult.ok, false);
  assert.ok(legacyResult.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const missingScope = ws16.validateWs16ForComposition(fieldnote, {});
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const withoutScope = ws16.validateWs16ForComposition(fieldnote, { requireScope: false });
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.validation.instancePlan, null);

  const missingFragment = clone(fieldnote);
  const gridIndex = missingFragment.modules.findIndex(entry => entry.id === 'blog.article-grid');
  missingFragment.modules[gridIndex].props.items[0].href = '#lo-000000000000';
  assert.throws(
    () => ws16.composeWs16Site(missingFragment, { scopeKey: 'site:alder-rye' }),
    error => error instanceof ws16.Ws16CompositionError &&
      error.code === 'link_validation_failed' &&
      error.errors.some(entry => entry.code === 'fragment_anchor_not_found' || entry.code === 'fragment_target_missing')
  );
});

test('renderer overrides remain bounded by WS3/WS5 safety and never leak secrets or invoke callbacks', () => {
  assert.throws(
    () => ws16.composeWs16Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'team.people-grid': () => ({ tag: 'section', classes: ['evil-class'], html: '<h2 class="lo-heading">X</h2>' }) }
    }),
    error => error instanceof ws16.Ws16CompositionError && error.code === 'invalid_renderer_classes'
  );
  assert.throws(
    () => ws16.composeWs16Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'team.people-grid': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2><script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );
  assert.throws(
    () => ws16.composeWs16Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: {
        'blog.article-list': () => ({
          tag: 'section',
          classes: ['lo-section'],
          html: '<h2 class="lo-heading">Articles</h2><a class="lo-action" href="https://example.com/outside">Outside</a>'
        })
      }
    }),
    error => error.code === 'render_contract_failed' || error.code === 'link_validation_failed'
  );

  const token = 'ghp_' + 'b'.repeat(36);
  let thrown;
  try {
    ws16.composeWs16Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'team.people-grid': () => { throw new Error('failed with ' + token); } }
    });
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown);
  assert.ok(!JSON.stringify(thrown).includes(token));
  assert.ok(!JSON.stringify(thrown.errors).includes(token));

  let optionCalls = 0;
  assert.throws(
    () => ws16.composeWs16Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      onCompose: () => { optionCalls += 1; }
    }),
    error => error instanceof TypeError && /Unknown composeWs16Site option/.test(error.message)
  );
  assert.equal(optionCalls, 0);
});

test('stale or substituted render/export evidence is refused without invoking mutation callbacks', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws16.composeWs16Site(fieldnote, { scopeKey });

  const tamperedRender = clone(bundle.renderResult);
  tamperedRender.pages[0].html = tamperedRender.pages[0].html.replace('Meet the fixture team', 'Tampered');
  let mutationCalls = 0;
  const staleRender = ws16.validateWs16RenderResult(tamperedRender, {
    spec: fieldnote,
    scopeKey,
    onMutate: () => { mutationCalls += 1; }
  });
  assert.equal(staleRender.ok, false);
  assert.ok(staleRender.errors.some(error => error.code === 'approval_digest_mismatch' || error.code === 'stale_page_evidence'));
  assert.equal(mutationCalls, 0, 'verification never invokes supplied callbacks');

  const wrongProvenance = clone(bundle.renderResult);
  wrongProvenance.provenance.specDigest = '0'.repeat(64);
  const badProvenance = ws16.validateWs16RenderResult(wrongProvenance, { spec: fieldnote, scopeKey });
  assert.equal(badProvenance.ok, false);
  assert.ok(badProvenance.errors.some(error => error.code === 'provenance_mismatch'));

  const wrongScope = ws16.validateWs16RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey: 'site:other' });
  assert.equal(wrongScope.ok, false);
  assert.ok(wrongScope.errors.some(error => error.code === 'slot_plan_mismatch'));

  const tamperedExport = clone(bundle.exportManifest);
  tamperedExport.pages[0].sha256 = '0'.repeat(64);
  const stalePages = bundle.renderResult.pages.map((page, index) =>
    index === 0 ? { ...page, html: page.html.replace('Meet the fixture team', 'Substituted') } : page);
  const staleExport = ws16.validateWs16ExportManifest(tamperedExport, {
    spec: fieldnote,
    pages: stalePages
  });
  assert.equal(staleExport.ok, false);
  assert.ok(staleExport.errors.some(error => error.code === 'stale_page_evidence'));

  const substitutedSpec = clone(fieldnote);
  substitutedSpec.modules.find(entry => entry.id === 'blog.article-list').props.heading = 'Substituted heading';
  const specMismatch = ws16.validateWs16ExportManifest(bundle.exportManifest, {
    spec: substitutedSpec,
    pages: bundle.renderResult.pages
  });
  assert.equal(specMismatch.ok, false);
  assert.ok(specMismatch.errors.some(error => error.code === 'export_spec_digest_mismatch'));
  assert.equal(mutationCalls, 0);
});
