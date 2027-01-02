// WS9 deterministic composition, proof-site distinction, accessibility,
// branding, no-fake-contact/testimonial and stale-evidence tests
// (M2 hub #313, work thread #335).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws9 from '../../src/ws9-compose/index.mjs';
import { validateInternalLink } from '../../src/ws5-implement/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import {
  ALLOWED_CLASSES,
  EXPORT_MANIFEST_SCHEMA,
  computeApprovalDigest,
  validateClassTokens,
  validateExportManifest,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(
  join(ROOT, 'packages/site-spec/src/ws9-compose/fixtures', name),
  'utf8'
));
const clone = value => JSON.parse(JSON.stringify(value));
const nonprofit = fixture('proof-nonprofit.json');
const homeServices = fixture('proof-home-services.json');

function assertCleanHtml(html, { css, appearance, pagePath, spec, plan, layout, currentPage }) {
  const check = validateRenderedHtml(html, { contactForm: false, requireCsp: true, maxBytes: 32768 });
  assert.equal(check.ok, true, pagePath + ': ' + check.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.doesNotMatch(html, /<style>/);
  assert.match(html, /<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/);
  const cssCheck = validateScopedCss(css, {
    instanceId: plan.root.instanceId,
    allowedVars: appearance.cssVars
  });
  assert.equal(cssCheck.ok, true, pagePath + ' css: ' + cssCheck.errors.join(', '));
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    const tokens = match[1].split(/\s+/).filter(Boolean);
    const classCheck = validateClassTokens(tokens);
    assert.equal(classCheck.ok, true, pagePath + ' classes: ' + classCheck.errors.map(error => error.message).join(', '));
    for (const token of tokens) assert.ok(ALLOWED_CLASSES.includes(token), 'class must be allowlisted: ' + token);
  }
  assert.doesNotMatch(html, /\sstyle="/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /\btabindex\s*=/i);
  assert.doesNotMatch(html.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/, ''), /<script\b|<img\b|<picture\b|<link\b|<iframe\b|url\s*\(/i);
  assert.doesNotMatch(html, /data-lo-scope="(?!lo-[a-f0-9]{12}")/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /--lo-motion-reduced-duration/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /@media \(min-width: 720px\)/);
  assert.match(css, /@media \(min-width: 1024px\)/);
  assert.match(css, /min-height: var\(--lo-density-touch-target\)/);
  for (const match of html.matchAll(/<a\b[^>]*href="([^"]*)"/g)) {
    const href = match[1];
    const checked = validateInternalLink(href, {
      spec,
      plan,
      layout,
      currentPage,
      allowMailto: false
    });
    assert.equal(checked.ok, true, pagePath + ' link invalid: ' + href + ' -> ' + checked.errors.map(error => error.code).join(', '));
    if (href.startsWith('#') && href !== '#main') {
      assert.ok(html.includes('id="' + href.slice(1) + '"'), 'fragment target must exist: ' + href);
    }
  }
  assert.equal(validateNoSecrets(html, { path: pagePath }).ok, true);
}

function assertProofHtml(html, { hasFaq, hasGallery, expectContactFallback }) {
  // No fake contact or testimonials can exist in proof output.
  assert.doesNotMatch(html, /mailto:/i);
  assert.doesNotMatch(html, /tel:/i);
  assert.doesNotMatch(html, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/);
  assert.doesNotMatch(html, /<a\b[^>]*\bhref="https?:/i);
  assert.doesNotMatch(html, /\bsrc="https?:/i);
  assert.doesNotMatch(html, /<blockquote\b/i);
  assert.doesNotMatch(html, /what people say/i);
  assert.equal(html.includes('>Email us</a>'), false);
  if (expectContactFallback) assert.match(html, /Contact details are available on request\./);
  if (hasFaq) {
    assert.match(html, /<details class="lo-card"><summary>/);
    assert.match(html, /<\/summary><p class="lo-copy">/);
  }
  if (hasGallery) {
    assert.match(html, /role="region" aria-label="/);
  }
}

test('nonprofit proof sites compose deterministically with valid safety contracts and evidence', () => {
  const scopeKey = 'site:ws9-nonprofit';
  const bundle = ws9.composeWs9Site(nonprofit, { scopeKey, origin: 'https://cedar-ring.example' });
  assert.equal(bundle.ok, true);
  assert.equal(bundle.schema, ws9.WS9_COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws9.WS9_COMPOSITION_VERSION);
  assert.equal(bundle.mode, 'single-page');
  assert.equal(bundle.preset, 'fieldnote');
  assert.equal(bundle.colorMode, 'light');
  assert.equal(bundle.density, 'comfortable');
  assert.equal(bundle.brandName, 'Cedar Ring Learning Garden');
  assert.equal(bundle.branding.accent, '#1f5d46');
  assert.equal(bundle.appearance.contrastPasses, true);
  assert.equal(bundle.renderResult.pages.length, 1);
  assert.equal(bundle.renderResult.pages[0].path, 'public/index.html');
  assert.equal(bundle.renderResult.digest, computeApprovalDigest(bundle.renderResult.pages));
  assert.equal(bundle.exportManifest.approvalDigest, bundle.renderResult.digest);
  assert.equal(bundle.exportManifest.pageCount, 1);
  assert.equal(bundle.exportManifest.schema, EXPORT_MANIFEST_SCHEMA);
  assert.equal(bundle.seo.origin, 'https://cedar-ring.example');
  assert.equal(bundle.seo.pages[0].canonicalUrl, 'https://cedar-ring.example/');
  assert.ok(bundle.files.some(file => file.localPath === 'sitemap.xml'));
  assert.ok(bundle.files.some(file => file.localPath === 'robots.txt'));
  assert.equal(bundle.files.length, 4);
  assert.equal(bundle.localAssets.count, 2);
  assert.ok(bundle.localAssets.items.every(item =>
    item.remote === false && item.src === null && item.file === null && item.networkRequired === false
  ));
  assert.equal(bundle.dependencies.missing.length, 0);
  assert.equal(bundle.dependencies.summary.missingCount, 0);
  assert.equal(bundle.dependencies.summary.modulesSatisfied, 10);
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult));
  assert.ok(Object.isFrozen(bundle.files));
  assert.equal(JSON.stringify(bundle).includes(scopeKey), false);

  assert.deepEqual(bundle.composition.moduleOrder, [
    'navigation.classic',
    'hero.split',
    'about.split-story',
    'services.icon-grid',
    'gallery.grid',
    'faq.accordion',
    'faq.accordion',
    'cta.banner',
    'contact.contact-details',
    'footer.simple'
  ]);
  assert.deepEqual(bundle.composition.repeatedModuleIds, ['faq.accordion']);
  assert.deepEqual(bundle.composition.omittedOriginalVariants, ['testimonials.quote-grid']);
  assert.equal(bundle.composition.repeatedInstances[0].count, 2);
  assert.equal(bundle.composition.slotInstances[0].slots.length, 8);

  const appearance = resolveAppearance({
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    branding: bundle.branding
  });
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html, {
    css: bundle.renderResult.stylesheet.content,
    appearance,
    pagePath: 'public/index.html',
    spec: nonprofit,
    plan: bundle.renderResult.slots,
    layout: bundle.mode,
    currentPage: 'index'
  });
  assertProofHtml(html, { hasFaq: true, hasGallery: true, expectContactFallback: true });
  assert.match(bundle.renderResult.stylesheet.content, /--lo-text-accent:\s*#1f5d46/);
  assert.match(bundle.renderResult.stylesheet.content, /--lo-focus-ring:\s*#0b5cad/);
  assert.match(html, /<title>Cedar Ring Learning Garden \| Growing curious neighbors, one garden bed at a time<\/title>/);
  assert.match(html, /<header class="lo-header lo-header-bar"/);
  assert.match(html, /<footer class="lo-footer lo-footer-minimal"/);
  assert.match(html, /<h1 class="lo-heading">Growing curious neighbors, one garden bed at a time<\/h1>/);
  assert.equal((html.match(/Planning a first visit/g) || []).length, 1);
  assert.equal((html.match(/Workshops and volunteer mornings/g) || []).length, 1);
  assert.equal((html.match(/<section id="lo-[a-f0-9]{12}" class="lo-section lo-content"/g) || []).length, 2);
  assert.match(html, /class="lo-about lo-about-split lo-section"/);
  assert.match(html, /class="lo-services lo-services-grid lo-section"/);
  assert.match(html, /class="lo-cta lo-cta-band lo-section"/);
  assert.match(html, />See contact options<\/a>/);
  assert.match(html, /id="lo-[a-f0-9]{12}" class="lo-contact lo-contact-direct lo-section"/);
  assert.ok(html.indexOf('lo-about lo-about-split') < html.indexOf('lo-services lo-services-grid'));

  // Verify all internal links in the page against the actual instance plan.
  const hrefs = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(match => match[1]);
  for (const href of hrefs) {
    const checked = validateInternalLink(href, {
      spec: nonprofit,
      plan: bundle.renderResult.slots,
      layout: bundle.mode,
      currentPage: 'index',
      allowMailto: false
    });
    assert.equal(checked.ok, true, 'link must validate: ' + href + ' -> ' + checked.errors.map(error => error.code).join(', '));
  }

  const renderCheck = ws9.validateWs9RenderResult(bundle.renderResult, { spec: nonprofit, scopeKey });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = ws9.validateWs9ExportManifest(bundle.exportManifest, {
    spec: nonprofit,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(validateExportManifest(bundle.exportManifest, { pages: bundle.renderResult.pages }).ok, true);

  const again = ws9.composeWs9Site(nonprofit, { scopeKey, origin: 'https://cedar-ring.example' });
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  const otherScope = ws9.composeWs9Site(nonprofit, { scopeKey: 'site:ws9-other' });
  assert.notEqual(otherScope.renderResult.pages[0].html, html);
  assert.equal(otherScope.exportManifest.specDigest, bundle.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, bundle.renderResult.digest);
  assert.equal(otherScope.seo.origin, null);
  assert.equal(otherScope.seo.sitemap, null);
  assert.equal(otherScope.files.some(file => file.localPath === 'sitemap.xml'), false);

  const provenanceText = JSON.stringify(bundle.exportManifest.provenance);
  for (const forbidden of ['Cedar Ring Learning Garden', 'Growing curious', 'Seasonal growing beds', 'contactEmail', scopeKey]) {
    assert.equal(provenanceText.includes(forbidden), false, 'provenance must not include ' + forbidden);
  }
  assert.deepEqual(bundle.exportManifest.provenance.modules.map(entry => entry.id), bundle.composition.moduleOrder);
  assert.match(bundle.exportManifest.notice, /not an approval/i);
});

test('home-services multi-page proof is distinct, uses the same components and emits no fake contact or testimonials', () => {
  const scopeKey = 'site:ws9-home-services';
  const bundle = ws9.composeWs9Site(homeServices, { scopeKey, origin: 'https://copper-latch.example' });
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.preset, 'signal');
  assert.equal(bundle.colorMode, 'dark');
  assert.equal(bundle.density, 'compact');
  assert.equal(bundle.brandName, 'Copper Latch Home Services');
  assert.equal(bundle.branding.accent, '#d9652b');
  assert.match(bundle.summary.specDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(bundle.renderResult.pages.map(page => page.path), [
    'public/index.html',
    'public/about/index.html',
    'public/services/index.html',
    'public/contact/index.html'
  ]);
  assert.deepEqual(bundle.exportManifest.pages.map(page => page.urlPath), ['/', '/about/', '/services/', '/contact/']);
  assert.equal(bundle.files.length, 7);
  assert.equal(bundle.seo.files.length, 2);
  assert.equal(bundle.localAssets.count, 4);
  assert.ok(bundle.localAssets.items.every(item => item.remote === false && item.src === null && item.file === null));
  assert.deepEqual(bundle.composition.repeatedModuleIds, ['services.icon-grid', 'faq.accordion', 'gallery.grid']);
  assert.equal(bundle.composition.repeatedInstances.length, 1);
  assert.equal(bundle.composition.repeatedInstances[0].moduleId, 'gallery.grid');
  assert.equal(bundle.composition.repeatedInstances[0].count, 2);
  assert.deepEqual(bundle.composition.omittedOriginalVariants, ['testimonials.quote-grid']);

  const appearance = resolveAppearance({
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    branding: bundle.branding
  });
  const [indexHtml, aboutHtml, servicesHtml, contactHtml] = bundle.renderResult.pages.map(page => page.html);
  const pageNames = ['index', 'about', 'services', 'contact'];
  const routePaths = ['/', '/about/', '/services/', '/contact/'];
  bundle.renderResult.pages.forEach((page, pageIndex) => {
    assertCleanHtml(page.html, {
      css: bundle.renderResult.stylesheet.content,
      appearance,
      pagePath: page.path,
      spec: homeServices,
      plan: bundle.renderResult.slots,
      layout: bundle.mode,
      currentPage: pageNames[pageIndex]
    });
    assertProofHtml(page.html, {
      hasFaq: pageNames[pageIndex] === 'index' || pageNames[pageIndex] === 'about',
      hasGallery: pageNames[pageIndex] === 'index',
      expectContactFallback: pageNames[pageIndex] === 'contact'
    });
    assert.ok(page.html.includes('<a href="' + routePaths[pageIndex] + '" aria-current="page">'));
    assert.equal(page.html.includes('copper-latch.example'), false);
  });
  assert.match(bundle.renderResult.stylesheet.content, /--lo-text-accent:\s*#d9652b/);
  assert.match(bundle.renderResult.stylesheet.content, /--lo-focus-ring:\s*#7fd4ff/);
  assert.match(indexHtml, /<h1 class="lo-heading">Careful repairs and seasonal upkeep for older homes<\/h1>/);
  assert.match(indexHtml, /aria-current="page">Home<\/a>/);
  assert.match(aboutHtml, /aria-current="page">About<\/a>/);
  assert.match(servicesHtml, /aria-current="page">Services<\/a>/);
  assert.match(contactHtml, /aria-current="page">Contact<\/a>/);
  assert.equal((indexHtml.match(/class="lo-grid"/g) || []).length, 2);
  assert.equal((indexHtml.match(/<details class="lo-card"><summary>(?!Menu<)/g) || []).length, 2);
  assert.match(indexHtml, /Typical work areas/);
  assert.match(indexHtml, /Seasonal checklist panels/);
  assert.match(aboutHtml, /About Copper Latch Home Services/);
  assert.match(aboutHtml, /About the crew/);
  assert.equal((aboutHtml.match(/<h1\b/g) || []).length, 1);
  assert.match(servicesHtml, /Plan a seasonal visit/);
  assert.match(servicesHtml, /href="\/contact\/">Open contact page<\/a>/);
  assert.match(contactHtml, /<h1 class="lo-heading">Contact<\/h1>/);
  assert.match(contactHtml, /<h3 class="lo-heading">Copper Latch Home Services<\/h3>/);
  assert.match(contactHtml, /Contact details are available on request\./);
  assert.match(contactHtml, /No email address, phone number or street address is published in this proof site\./);

  const hrefsPerPage = { index: [], about: [], services: [], contact: [] };
  bundle.renderResult.pages.forEach((page, index) => {
    const currentPage = pageNames[index];
    for (const match of page.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)) {
      hrefsPerPage[currentPage].push(match[1]);
      const checked = validateInternalLink(match[1], {
        spec: homeServices,
        plan: bundle.renderResult.slots,
        layout: bundle.mode,
        currentPage,
        allowMailto: false
      });
      assert.equal(checked.ok, true, currentPage + ' link invalid: ' + match[1] + ' -> ' + checked.errors.map(error => error.code).join(', '));
      if (match[1].startsWith('#')) assert.ok(page.html.includes('id="' + match[1].slice(1) + '"'));
    }
  });
  assert.ok(hrefsPerPage.index.includes('/about/'));
  assert.ok(hrefsPerPage.about.includes('/contact/'));
  assert.ok(hrefsPerPage.services.includes('/contact/'));

  const renderCheck = ws9.validateWs9RenderResult(bundle.renderResult, { spec: homeServices, scopeKey });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = ws9.validateWs9ExportManifest(bundle.exportManifest, {
    spec: homeServices,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.equal(JSON.stringify(bundle).includes(scopeKey), false);
});

test('both proof sites share the same original components while differing in order, repetition and brand', () => {
  const non = ws9.composeWs9Site(nonprofit, { scopeKey: 'site:ws9-nonprofit' });
  const home = ws9.composeWs9Site(homeServices, { scopeKey: 'site:ws9-home-services' });
  assert.deepEqual(non.composition.usedOriginalVariants, ws9.WS9_PROOF_POLICY.requiredSharedComponents);
  assert.deepEqual(home.composition.usedOriginalVariants, ws9.WS9_PROOF_POLICY.requiredSharedComponents);
  assert.equal(non.composition.omittedOriginalVariants.includes('testimonials.quote-grid'), true);
  assert.equal(home.composition.omittedOriginalVariants.includes('testimonials.quote-grid'), true);
  assert.equal(non.composition.repeatedModuleIds.includes('faq.accordion'), true);
  assert.equal(home.composition.repeatedModuleIds.includes('gallery.grid'), true);
  assert.notDeepEqual(non.composition.pageOrders.index, home.composition.pageOrders.index);
  assert.notEqual(non.preset, home.preset);
  assert.notEqual(non.colorMode, home.colorMode);
  assert.notEqual(non.density, home.density);
  assert.notDeepEqual(non.branding, home.branding);
  assert.notEqual(non.renderResult.pages[0].html, home.renderResult.pages[0].html);
  assert.notEqual(non.summary.approvalDigest, home.summary.approvalDigest);
  assert.notEqual(non.summary.specDigest, home.summary.specDigest);
  assert.equal(non.appearance.contrastPasses && home.appearance.contrastPasses, true);
  for (const proof of [non, home]) {
    for (const item of proof.localAssets.items) {
      assert.equal(item.remote, false);
      assert.equal(item.src, null);
      assert.equal(item.file, null);
      assert.equal(item.kind, 'css-only-responsive-frame');
    }
  }
});

test('stale or substituted export/render evidence and invalid options are refused', () => {
  const scopeKey = 'site:ws9-stale';
  const bundle = ws9.composeWs9Site(nonprofit, { scopeKey });
  const pages = bundle.renderResult.pages;

  const tamperedPages = [{ path: pages[0].path, html: pages[0].html.replace('Cedar Ring', 'Other Ring') }];
  const stalePage = ws9.validateWs9ExportManifest(bundle.exportManifest, { spec: nonprofit, pages: tamperedPages });
  assert.equal(stalePage.ok, false);
  assert.ok(stalePage.errors.some(error => error.code === 'stale_page_evidence'));
  assert.ok(stalePage.errors.some(error => error.code === 'approval_digest_mismatch'));

  const staleRender = ws9.validateWs9RenderResult({
    ...bundle.renderResult,
    pages: tamperedPages
  }, { spec: nonprofit, scopeKey });
  assert.equal(staleRender.ok, false);
  assert.ok(staleRender.errors.some(error => error.code === 'approval_digest_mismatch'));

  const otherSpec = clone(nonprofit);
  otherSpec.tagline = 'A different tagline for stale evidence';
  const staleSpec = ws9.validateWs9ExportManifest(bundle.exportManifest, { spec: otherSpec, pages });
  assert.equal(staleSpec.ok, false);
  assert.ok(staleSpec.errors.some(error => error.code === 'export_spec_digest_mismatch'));
  assert.ok(staleSpec.errors.some(error => error.code === 'stale_provenance'));

  const badProvenance = clone(bundle.exportManifest);
  badProvenance.provenance.preset = 'signal';
  assert.ok(ws9.validateWs9ExportManifest(badProvenance, { spec: nonprofit, pages }).errors
    .some(error => error.code === 'stale_provenance'));
  const badNotice = clone(bundle.exportManifest);
  badNotice.notice = 'Approved website';
  assert.ok(ws9.validateWs9ExportManifest(badNotice, { spec: nonprofit, pages }).errors
    .some(error => error.code === 'export_notice_invalid'));
  const unknownField = clone(bundle.exportManifest);
  unknownField.approved = true;
  assert.ok(ws9.validateWs9ExportManifest(unknownField, { spec: nonprofit, pages }).errors
    .some(error => error.code === 'unknown_export_field'));
  const scopeLeak = clone(bundle.exportManifest);
  scopeLeak.scopeKey = scopeKey;
  assert.ok(ws9.validateWs9ExportManifest(scopeLeak, { spec: nonprofit, pages }).errors
    .some(error => error.code === 'scope_key_leak'));

  let calls = 0;
  assert.throws(
    () => ws9.composeWs9Site(nonprofit, { scopeKey, onWrite: () => { calls += 1; } }),
    error => error instanceof TypeError && /Unknown composeWs9Site option/.test(error.message)
  );
  assert.equal(calls, 0);
  assert.throws(
    () => ws9.composeWs9Site(nonprofit, { scopeKey, onCompose: () => { calls += 1; } }),
    error => error instanceof TypeError && /Unknown composeWs9Site option/.test(error.message)
  );
  assert.equal(calls, 0);
  assert.throws(
    () => ws9.composeWs9Site(nonprofit, { scopeKey, renderers: { 'carousel.auto': () => ({}) } }),
    error => error.code === 'invalid_site_composition'
  );

  // Explicit renderer overrides remain bounded by the closed tag/class contract.
  assert.throws(() => ws9.composeWs9Site(nonprofit, {
    scopeKey,
    renderers: {
      'cta.banner': () => ({ tag: 'div', classes: ['lo-cta'], html: '<p>Bad tag</p>' })
    }
  }), error => error.code === 'invalid_renderer_tag' && error.errors.some(entry => entry.moduleId === 'cta.banner'));
  assert.throws(() => ws9.composeWs9Site(nonprofit, {
    scopeKey,
    renderers: {
      'cta.banner': () => ({ tag: 'section', classes: ['lo-cta', 'evil-class'], html: '<p>Bad class</p>' })
    }
  }), error => error.code === 'invalid_renderer_classes');

  // Invalid origin is refused and never inferred.
  assert.throws(() => ws9.composeWs9Site(nonprofit, { scopeKey, origin: 'http://cedar-ring.example' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'invalid_canonical_origin'));
  assert.throws(() => ws9.composeWs9Site(nonprofit, { scopeKey, origin: 'cedar-ring.example' }),
    error => error.code === 'invalid_site_composition');
  assert.throws(() => ws9.composeWs9Site(nonprofit, { scopeKey: 'site:has space' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'invalid_scope_key'));
  assert.throws(() => ws9.composeWs9Site(nonprofit, { scopeKey, renderers: 'nope' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'invalid_renderers'));

  // Legacy and unsafe specs are refused before any output.
  const legacy = clone(nonprofit);
  delete legacy.version;
  assert.throws(() => ws9.composeWs9Site(legacy, { scopeKey }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'legacy_spec_not_composable'));
  const unsafe = clone(nonprofit);
  unsafe.modules[5].props.items[0].question = '<script>alert(1)</script>';
  assert.throws(() => ws9.composeWs9Site(unsafe, { scopeKey }),
    error => error.code === 'invalid_site_composition');
});

test('generic WS9 composition keeps validated contact email behavior and optional omission', () => {
  const spec = clone(nonprofit);
  spec.contactEmail = 'hello@cedar-ring.example';
  const bundle = ws9.composeWs9Site(spec, { scopeKey: 'site:ws9-email' });
  const html = bundle.renderResult.pages[0].html;
  assert.match(html, /<a class="lo-action" href="mailto:hello@cedar-ring\.example">Email us<\/a>/);
  assert.equal(bundle.exportManifest.provenance.modules.some(entry => entry.id === 'contact.contact-details'), true);

  const withoutContact = clone(nonprofit);
  withoutContact.modules = withoutContact.modules.filter(entry => entry.id !== 'contact.contact-details');
  const noContactBundle = ws9.composeWs9Site(withoutContact, { scopeKey: 'site:ws9-no-contact' });
  const noContactHtml = noContactBundle.renderResult.pages[0].html;
  assert.doesNotMatch(noContactHtml, /lo-contact-direct/);
  assert.doesNotMatch(noContactHtml, /See contact options/);
  assert.equal(noContactBundle.composition.omittedOriginalVariants.includes('contact.contact-details'), true);

  const testimonialsSpec = clone(nonprofit);
  testimonialsSpec.modules.push({
    id: 'testimonials.quote-grid',
    page: 'index',
    key: 'sample-quotes',
    props: {
      heading: 'Sample noted feedback',
      items: [{
        quote: 'A fixture-only composition sample quote.',
        attribution: 'Fixture reviewer',
        context: 'Composition test'
      }]
    }
  });
  // Contact must remain last; insert before contact.
  const contactIndex = testimonialsSpec.modules.findIndex(entry => entry.id === 'contact.contact-details');
  const added = testimonialsSpec.modules.pop();
  testimonialsSpec.modules.splice(contactIndex, 0, added);
  const testimonialBundle = ws9.composeWs9Site(testimonialsSpec, { scopeKey: 'site:ws9-testimonials' });
  assert.match(testimonialBundle.renderResult.pages[0].html, /Sample noted feedback/);
  assert.deepEqual(testimonialBundle.composition.omittedOriginalVariants, []);
});
