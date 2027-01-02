// WS7 composition, safety, keyboard/mobile behavior and stale-evidence tests
// (M2 hub #313, work thread #333).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws7 from '../../src/ws7-implement/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';
import {
  ALLOWED_CLASSES,
  computeApprovalDigest,
  validateClassTokens,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const WS7_DIR = join(ROOT, 'packages/site-spec/src/ws7-implement');
const readJson = relative => JSON.parse(readFileSync(join(WS7_DIR, relative), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnoteSpec = readJson('fixtures/site-spec.ws7.fieldnote.json');
const signalSpec = readJson('fixtures/site-spec.ws7.signal.json');

function styleBlock(html) {
  const match = html.match(/<style>([\s\S]*?)<\/style>/);
  assert.ok(match, 'page must have one inline style block');
  return match[1];
}

function assertValidBundle(bundle, spec, scopeKey) {
  assert.equal(bundle.ok, true);
  assert.equal(bundle.schema, ws7.WS7_BUNDLE_SCHEMA);
  assert.equal(bundle.version, ws7.WS7_BUNDLE_VERSION);
  assert.equal(bundle.renderResult.schema, ws7.WS7_RENDER_RESULT_SCHEMA);
  assert.equal(bundle.renderResult.digest, computeApprovalDigest(bundle.renderResult.pages));
  assert.equal(bundle.exportManifest.approvalDigest, bundle.renderResult.digest);
  assert.equal(bundle.exportManifest.pageCount, bundle.renderResult.pages.length);
  assert.equal(bundle.summary.pageCount, bundle.renderResult.pages.length);

  const appearance = resolveAppearance({
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density
  });
  const expectedIdsAll = new Set();
  for (const page of bundle.renderResult.pages) {
    const check = validateRenderedHtml(page.html, {
      contactForm: false,
      requireCsp: true,
      maxBytes: 32768
    });
    assert.equal(check.ok, true, page.path + ': ' + check.errors.map(error => error.code + '@' + error.path).join(', '));
    assert.equal(page.html.includes(scopeKey), false, 'scopeKey must not be emitted');
    assert.equal(validateNoSecrets(page.html, { path: page.path }).ok, true);

    const css = styleBlock(page.html);
    const cssCheck = validateScopedCss(css, {
      instanceId: bundle.renderResult.slots.root.instanceId,
      allowedVars: appearance.cssVars
    });
    assert.equal(cssCheck.ok, true, page.path + ' css: ' + cssCheck.errors.join(', '));
    assert.ok(!css.includes('<') && !css.includes('>'), 'style content must not contain markup characters');
    assert.match(css, /:focus-visible/);
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /--lo-motion-reduced-duration/);
    assert.match(css, /--lo-density-touch-target/);
    assert.match(css, /@media \(max-width: 640px\)/);
    assert.match(css, /@media \(min-width: 720px\)/);
    assert.match(css, /@media \(min-width: 1024px\)/);

    for (const match of page.html.matchAll(/\bclass="([^"]*)"/g)) {
      const tokens = match[1].split(/\s+/).filter(Boolean);
      const classCheck = validateClassTokens(tokens);
      assert.equal(classCheck.ok, true, 'class must be allowlisted: ' + match[1]);
      for (const token of tokens) assert.ok(ALLOWED_CLASSES.includes(token));
    }
    assert.doesNotMatch(page.html, /\sstyle="/i);
    assert.doesNotMatch(page.html, /\son[a-z]+\s*=/i);
    assert.doesNotMatch(page.html, /\btabindex\s*=/i);
    assert.doesNotMatch(page.html, /<script\b/i);
    assert.doesNotMatch(page.html, /<img\b|<link\b|<iframe\b|url\s*\(/i);
    assert.doesNotMatch(page.html, /data-lo-scope="(?!lo-[a-f0-9]{12}")/);
  }

  const pageEntry = bundle.renderResult.slots.pages[0];
  expectedIdsAll.add(bundle.renderResult.slots.root.instanceId);
  expectedIdsAll.add(bundle.renderResult.slots.header.instanceId);
  expectedIdsAll.add(bundle.renderResult.slots.footer.instanceId);
  for (const slot of pageEntry.slots) expectedIdsAll.add(slot.instanceId);
  const html = bundle.renderResult.pages[0].html;
  for (const id of expectedIdsAll) assert.ok(html.includes('data-lo-scope="' + id + '"'), 'missing scope id ' + id);

  const exportCheck = ws7.validateVariantExportManifest(bundle.exportManifest, {
    spec,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult.pages));
  assert.ok(Object.isFrozen(bundle.exportManifest));
  assert.ok(Object.isFrozen(bundle.files));
}

test('fieldnote and signal fixtures compose deterministically and pass frozen safety contracts', () => {
  const scopeKey = 'site:ws7-alder-rye';
  const fieldnote = ws7.composeVariantSite(fieldnoteSpec, { scopeKey });
  assertValidBundle(fieldnote, fieldnoteSpec, scopeKey);
  assert.equal(fieldnote.preset, 'fieldnote');
  assert.equal(fieldnote.colorMode, 'light');
  assert.equal(fieldnote.density, 'comfortable');
  assert.equal(fieldnote.mode, 'single-page');
  assert.deepEqual(fieldnote.variants, [
    'navigation.classic',
    'hero.split',
    'services.icon-grid',
    'about.split-story',
    'footer.simple'
  ]);
  assert.equal(fieldnote.renderResult.pages[0].path, 'public/index.html');
  assert.equal(fieldnote.summary.moduleCount, 5);
  assert.equal(fieldnote.summary.variantCount, 5);
  assert.equal(fieldnote.summary.localAssetCount, 0);
  assert.equal(fieldnote.localAssets.count, 0);
  assert.deepEqual(fieldnote.localAssets.items, []);
  assert.deepEqual(fieldnote.exportManifest.provenance.modules.map(entry => entry.id), [
    'navigation.classic',
    'hero.split',
    'services.icon-grid',
    'about.split-story',
    'footer.simple'
  ]);

  const signal = ws7.composeVariantSite(signalSpec, { scopeKey: 'site:ws7-northline' });
  assertValidBundle(signal, signalSpec, 'site:ws7-northline');
  assert.equal(signal.preset, 'signal');
  assert.equal(signal.colorMode, 'dark');
  assert.equal(signal.density, 'compact');
  assert.notEqual(signal.renderResult.pages[0].html, fieldnote.renderResult.pages[0].html);
  assert.notEqual(signal.exportManifest.specDigest, fieldnote.exportManifest.specDigest);

  const again = ws7.composeVariantSite(fieldnoteSpec, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(fieldnote));
  assert.equal(again.renderResult.digest, fieldnote.renderResult.digest);

  const otherScope = ws7.composeVariantSite(fieldnoteSpec, { scopeKey: 'site:ws7-other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, fieldnote.renderResult.pages[0].html);
  assert.equal(otherScope.exportManifest.specDigest, fieldnote.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, fieldnote.renderResult.digest);

  for (const [bundle, scope] of [[fieldnote, scopeKey], [signal, 'site:ws7-northline']]) {
    assert.equal(JSON.stringify(bundle).includes(scope), false, 'scopeKey must never be emitted in the bundle');
    const provenanceCopy = JSON.stringify(bundle.exportManifest.provenance);
    assert.equal(provenanceCopy.includes('Alder & Rye'), false);
    assert.equal(provenanceCopy.includes('Northline Works'), false);
    assert.equal(provenanceCopy.includes('Morning pastries'), false);
  }
  assert.equal(ws7.composeVariantSite(signalSpec, { scopeKey: 'site:ws7-northline', origin: 'https://northline.example' }).seo.files.length, 2);
});

test('all five original variants emit their distinctive accessible markup', () => {
  const bundle = ws7.composeVariantSite(fieldnoteSpec, { scopeKey: 'site:ws7-markup' });
  const html = bundle.renderResult.pages[0].html;
  const css = styleBlock(html);

  // navigation.classic
  assert.match(html, /<header class="lo-header lo-header-bar" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<nav class="lo-nav" aria-label="Main navigation">/);
  assert.match(html, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
  assert.match(html, /<div class="lo-actions"><a href="\/" aria-current="page">Home<\/a>/);
  assert.match(html, /<a href="#lo-[a-f0-9]{12}">About<\/a>/);
  assert.match(html, /<a href="#lo-[a-f0-9]{12}">Services<\/a>/);
  assert.match(html, /<details class="lo-card"><summary>Menu<\/summary><div class="lo-stack">/);
  assert.match(html, /<details class="lo-card"><summary>Menu<\/summary>[\s\S]*<a href="\/" aria-current="page">Home<\/a>/);
  assert.match(css, /\.lo-header-bar \.lo-nav a\[aria-current="page"\]/);
  assert.match(css, /\.lo-header-bar \.lo-nav a:focus-visible/);
  assert.match(css, /\.lo-header \.lo-nav details summary/);
  assert.match(css, /\.lo-header \.lo-nav \.lo-actions\s*\{\s*display: none/);

  // footer.simple
  assert.match(html, /<footer class="lo-footer lo-footer-minimal" data-lo-scope="lo-[a-f0-9]{12}">/);
  const footer = html.slice(html.indexOf('<footer'));
  assert.match(footer, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
  assert.ok((footer.match(/class="lo-action"/g) || []).length >= 2, 'footer exposes validated section actions');
  assert.match(css, /\.lo-footer-minimal \.lo-action:focus-visible/);

  // hero.split (no picture input: single-column text layout, no fixed panel)
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-hero lo-hero-split lo-section"/);
  assert.match(html, /<h1 class="lo-heading">Slow meals, baked in the neighborhood<\/h1>/);
  assert.equal(/<div class="lo-panel" role="region"/.test(html), false);
  assert.doesNotMatch(html, /Local responsive visual|CSS-only visual|Visual study|Story study/);
  assert.match(css, /\.lo-hero-split \.lo-columns/);

  // services.icon-grid
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-services lo-services-grid lo-section"/);
  assert.match(html, /<ul class="lo-list lo-grid">/);
  assert.equal((html.match(/<li class="lo-card">/g) || []).length, 3);
  assert.match(html, /<span class="lo-eyebrow">01<\/span><p class="lo-prose">Morning pastries<\/p>/);
  assert.match(html, /<span class="lo-eyebrow">03<\/span><p class="lo-prose">Catering boxes<\/p>/);
  assert.match(css, /\.lo-services-grid \.lo-card \.lo-eyebrow/);

  // about.split-story
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-about lo-about-split lo-section"/);
  assert.match(html, /<span class="lo-eyebrow">Our story<\/span>/);
  assert.match(html, /<h2 class="lo-heading">About Alder &amp; Rye<\/h2>/);
  assert.match(css, /\.lo-about-split \.lo-prose/);

  // One h1, exact landmarks and section anchors exist.
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  for (const match of html.matchAll(/href="#(lo-[a-f0-9]{12})"/g)) {
    assert.ok(html.includes('id="' + match[1] + '"'), 'fragment target must exist: ' + match[1]);
  }

  // Signal orders about before services and still emits all five variants.
  const signalHtml = ws7.composeVariantSite(signalSpec, { scopeKey: 'site:ws7-markup-signal' }).renderResult.pages[0].html;
  assert.ok(signalHtml.indexOf('lo-about lo-about-split') < signalHtml.indexOf('lo-services lo-services-grid'));
  assert.match(signalHtml, /<h1 class="lo-heading">Fabrication and repair for small studios<\/h1>/);
});

test('keyboard and mobile behavior is guaranteed by markup and scoped CSS', () => {
  const bundle = ws7.composeVariantSite(fieldnoteSpec, { scopeKey: 'site:ws7-behavior' });
  const html = bundle.renderResult.pages[0].html;
  const css = styleBlock(html);

  const skipIndex = html.indexOf('<a class="lo-skip" href="#main">Skip to content</a>');
  const headerIndex = html.indexOf('<header');
  assert.ok(skipIndex >= 0 && headerIndex > skipIndex, 'skip link must come before the header landmark');
  assert.equal((html.match(/<a\b/g) || []).length, (html.match(/href="[^"]+"/g) || []).length, 'every link must have a validated href');
  assert.match(html, /aria-current="page">Home<\/a>/);
  assert.doesNotMatch(html, /tabindex/i);
  assert.doesNotMatch(html, /role="button"/);

  assert.match(css, /outline: 3px solid var\(--lo-focus-ring\)/);
  assert.match(css, /outline: 3px solid var\(--lo-text-inverse\)/);
  assert.match(css, /min-height: var\(--lo-density-touch-target\)/);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*\.lo-footer-minimal[\s\S]*flex-direction: column/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*\.lo-header-centered \.lo-nav \.lo-actions[\s\S]*display: flex/);
  assert.doesNotMatch(css, /\.lo-header-bar \.lo-nav a\s*\{[^}]*width: 100%/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(min-width: 1024px\)[\s\S]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*--lo-motion-reduced-duration/);
  assert.match(css, /transition-timing-function: var\(--lo-motion-reduced-ease\)/);
  assert.match(css, /min-width: 0/);
  assert.match(css, /overflow-wrap: anywhere/);
  assert.deepEqual(bundle.localAssets.items, [], 'no-picture sections record no media frames');
});

test('optional content degrades safely without fabricating facts or emails', () => {
  const optional = clone(fieldnoteSpec);
  delete optional.tagline;
  delete optional.about;
  const bundle = ws7.composeVariantSite(optional, { scopeKey: 'site:ws7-optional' });
  assertValidBundle(bundle, optional, 'site:ws7-optional');
  const html = bundle.renderResult.pages[0].html;
  assert.match(html, /<h1 class="lo-heading">A welcoming place to discover what we do<\/h1>/);
  assert.match(html, /A welcoming place to discover what we do/);
  assert.ok(!html.includes('mailto:'));
  assert.ok(!html.includes('<form'));
  assert.match(html, /About Alder &amp; Rye/);

  const center = clone(fieldnoteSpec);
  center.services = [];
  assert.throws(
    () => ws7.composeVariantSite(center, { scopeKey: 'site:ws7-optional' }),
    error => error.code === 'invalid_site_composition' && error.errors.some(entry => entry.code === 'services_required_for_module')
  );
});

test('canonical origin is opt-in and validated; invalid origins are refused', () => {
  const withoutOrigin = ws7.composeVariantSite(fieldnoteSpec, { scopeKey: 'site:ws7-origin' });
  assert.equal(withoutOrigin.seo.origin, null);
  assert.equal(withoutOrigin.seo.pages[0].canonicalUrl, null);
  assert.equal(withoutOrigin.files.some(file => file.kind !== 'page'), false);

  const withOrigin = ws7.composeVariantSite(fieldnoteSpec, {
    scopeKey: 'site:ws7-origin',
    origin: 'https://alder-rye.example'
  });
  assert.equal(withOrigin.seo.origin, 'https://alder-rye.example');
  assert.equal(withOrigin.seo.pages[0].canonicalUrl, 'https://alder-rye.example/');
  const paths = withOrigin.files.map(file => file.path);
  assert.deepEqual(paths, ['public/index.html', 'public/sitemap.xml', 'public/robots.txt']);
  assert.match(withOrigin.files.find(file => file.path === 'public/sitemap.xml').content, /https:\/\/alder-rye\.example\//);
  assert.match(withOrigin.files.find(file => file.path === 'public/robots.txt').content, /Sitemap: https:\/\/alder-rye\.example\/sitemap\.xml/);

  for (const origin of ['http://alder-rye.example', 'https://ALDER-rye.example', 'https://alder-rye.example/path', 'not-a-url']) {
    assert.throws(
      () => ws7.composeVariantSite(fieldnoteSpec, { scopeKey: 'site:ws7-origin', origin }),
      error => error.code === 'invalid_site_composition' &&
        error.errors.some(entry => entry.code === 'invalid_canonical_origin')
    );
  }
});

test('trust boundaries refuse stale/substituted evidence and never invoke callbacks', () => {
  const scopeKey = 'site:ws7-evidence';
  const bundle = ws7.composeVariantSite(fieldnoteSpec, { scopeKey });
  const pages = bundle.renderResult.pages;

  let callbackCalls = 0;
  const callback = () => { callbackCalls += 1; };

  assert.throws(
    () => ws7.composeVariantSite(fieldnoteSpec, { scopeKey, onWrite: callback }),
    /Unknown composeVariantSite option/
  );
  assert.equal(callbackCalls, 0);

  const invalidSpec = clone(fieldnoteSpec);
  invalidSpec.modules.push({ id: 'faq.accordion' });
  assert.throws(
    () => ws7.composeVariantSite(invalidSpec, {
      scopeKey,
      renderers: { 'hero.split': () => { callbackCalls += 1; return { tag: 'section', classes: ['lo-section'], html: '' }; } }
    }),
    error => error.code === 'invalid_site_composition'
  );
  assert.equal(callbackCalls, 0, 'renderer must not run for an invalid spec');

  let validRendererCalls = 0;
  const overridden = ws7.composeVariantSite(fieldnoteSpec, {
    scopeKey,
    renderers: {
      'hero.split': context => {
        validRendererCalls += 1;
        assert.equal(context.moduleId, 'hero.split');
        return {
          tag: 'section',
          classes: ['lo-hero', 'lo-hero-split', 'lo-section'],
          html: '<h1 class="lo-heading">' + context.escapeHtml(context.props.tagline) + '</h1>'
        };
      }
    }
  });
  assert.equal(validRendererCalls, 1);
  assert.match(overridden.renderResult.pages[0].html, /<h1 class="lo-heading">Slow meals, baked in the neighborhood<\/h1>/);
  assertValidBundle(overridden, fieldnoteSpec, scopeKey);

  assert.throws(
    () => ws7.composeVariantSite(fieldnoteSpec, {
      scopeKey,
      renderers: { 'hero.split': () => ({ tag: 'section', classes: ['evil-class'], html: '' }) }
    }),
    error => error.code === 'invalid_renderer_classes'
  );
  assert.throws(
    () => ws7.composeVariantSite(fieldnoteSpec, {
      scopeKey,
      renderers: { 'hero.split': () => ({ tag: 'article', classes: ['lo-section'], html: '<script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );
  assert.throws(
    () => ws7.composeVariantSite(fieldnoteSpec, {
      scopeKey,
      renderers: { 'hero.split': () => ({ tag: 'div', classes: ['lo-section'], html: '' }) }
    }),
    error => error.code === 'invalid_renderer_tag'
  );

  // Stale page evidence and approval digest.
  const tamperedPages = [{ path: pages[0].path, html: pages[0].html.replace('Alder &amp; Rye', 'Tampered') }];
  const tamperedCheck = ws7.validateVariantExportManifest(bundle.exportManifest, {
    spec: fieldnoteSpec,
    pages: tamperedPages
  });
  assert.equal(tamperedCheck.ok, false);
  assert.ok(tamperedCheck.errors.some(error => error.code === 'stale_page_evidence'));
  assert.ok(tamperedCheck.errors.some(error => error.code === 'approval_digest_mismatch'));

  // Substituted manifest from a different preset/spec.
  const signalBundle = ws7.composeVariantSite(signalSpec, { scopeKey: 'site:ws7-evidence-signal' });
  const substituted = ws7.validateVariantExportManifest(signalBundle.exportManifest, {
    spec: fieldnoteSpec,
    pages
  });
  assert.equal(substituted.ok, false);
  assert.ok(substituted.errors.some(error => error.code === 'export_spec_digest_mismatch'));
  assert.ok(substituted.errors.some(error => error.code === 'stale_provenance'));
  assert.ok(substituted.errors.some(error => error.code === 'stale_page_evidence'));

  // Stale provenance in an otherwise matching manifest.
  const staleProvenance = clone(bundle.exportManifest);
  staleProvenance.provenance.density = 'compact';
  const staleProvenanceCheck = ws7.validateVariantExportManifest(staleProvenance, {
    spec: fieldnoteSpec,
    pages
  });
  assert.equal(staleProvenanceCheck.ok, false);
  assert.ok(staleProvenanceCheck.errors.some(error => error.code === 'stale_provenance'));

  // Stale spec digest after the spec changes.
  const mutatedSpec = clone(fieldnoteSpec);
  mutatedSpec.name = 'Alder & Rye Studio';
  const staleSpecCheck = ws7.validateVariantExportManifest(bundle.exportManifest, {
    spec: mutatedSpec,
    pages
  });
  assert.equal(staleSpecCheck.ok, false);
  assert.ok(staleSpecCheck.errors.some(error => error.code === 'export_spec_digest_mismatch'));

  // Unknown/callback fields are refused and never invoked.
  const withCallback = { ...bundle.exportManifest, onWrite: callback };
  const callbackCheck = ws7.validateVariantExportManifest(withCallback, {
    spec: fieldnoteSpec,
    pages
  });
  assert.equal(callbackCheck.ok, false);
  assert.ok(callbackCheck.errors.some(error => error.code === 'unknown_export_field'));
  assert.equal(callbackCalls, 0);

  // scopeKey leakage is refused in evidence.
  const leaked = { ...bundle.exportManifest, notice: 'scopeKey' };
  const leakCheck = ws7.validateVariantExportManifest(leaked, { pages });
  assert.equal(leakCheck.ok, false);
  assert.ok(leakCheck.errors.some(error => error.code === 'scope_key_leak'));
});

test('CSS and renderer helper boundaries reject tampered style and unsafe context', () => {
  const appearance = resolveAppearance({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' });
  const instanceId = 'lo-0123456789ab';
  const css = ws7.buildVariantCss({ appearance, instanceId });
  assert.equal(ws7.validateVariantCss(css, { appearance, instanceId }).ok, true);
  const tampered = css.replace(/\[data-lo-scope="lo-0123456789ab"\] \.lo-services-grid/, '.lo-services-grid');
  assert.ok(ws7.validateVariantCss(tampered, { appearance, instanceId }).errors.length > 0);
  const rawColor = css + '\n[data-lo-scope="lo-0123456789ab"] .lo-hero-split { color: #ff0000; }\n';
  assert.ok(ws7.validateVariantCss(rawColor, { appearance, instanceId }).errors.length > 0);

  assert.throws(
    () => ws7.renderServicesIconGrid({ props: { services: [] }, normalized: { services: [] } }),
    error => error.code === 'services_required'
  );
  assert.throws(
    () => ws7.resolveVariantRenderers({ 'cta.banner': () => ({}) }),
    /outside the WS7 variant scope/
  );
  assert.throws(
    () => ws7.resolveVariantRenderers('not-a-map'),
    /Map or plain object/
  );
});
