// WS12 composition, safety, keyboard/mobile/reduced-motion behavior and
// stale-evidence tests (M3 hub #313, work thread #356).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws12 from '../../src/ws12-shell/index.mjs';
import { resolveAppearance, evaluateTokenContrast } from '../../design-system/index.mjs';
import {
  ALLOWED_CLASSES,
  computeApprovalDigest,
  validateClassTokens,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const WS12_DIR = join(ROOT, 'packages/site-spec/src/ws12-shell');
const readJson = relative => JSON.parse(readFileSync(join(WS12_DIR, relative), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnoteSpec = readJson('fixtures/site-spec.ws12.fieldnote.json');
const signalSpec = readJson('fixtures/site-spec.ws12.signal.json');

function styleBlock(html) {
  const match = html.match(/<style>([\s\S]*?)<\/style>/);
  assert.ok(match, 'page must have one inline style block');
  return match[1];
}

function assertValidBundle(bundle, spec, scopeKey) {
  assert.equal(bundle.ok, true);
  assert.equal(bundle.schema, ws12.WS12_COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws12.WS12_COMPOSITION_VERSION);
  assert.equal(bundle.renderResult.schema, ws12.WS12_RENDER_RESULT_SCHEMA);
  assert.equal(bundle.renderResult.digest, computeApprovalDigest(bundle.renderResult.pages));
  assert.equal(bundle.exportManifest.approvalDigest, bundle.renderResult.digest);
  assert.equal(bundle.exportManifest.pageCount, bundle.renderResult.pages.length);
  assert.equal(bundle.summary.pageCount, bundle.renderResult.pages.length);

  const appearance = resolveAppearance({
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density
  });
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
    assert.match(css, /min-width: 0/);
    assert.match(css, /overflow-wrap: anywhere/);
    assert.match(css, /scroll-snap-type: x mandatory/);
    assert.match(css, /overflow-x: auto/);
    assert.doesNotMatch(css, /animation\s*:/i);
    assert.doesNotMatch(css, /@keyframes/i);
    assert.doesNotMatch(css, /\bbehavior\s*:/i);
    assert.doesNotMatch(css, /scroll-behavior/i);
    assert.doesNotMatch(css, /autoplay/i);
    assert.doesNotMatch(css, /url\s*\(/i);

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
    assert.doesNotMatch(page.html, /autoplay|>Pause<|>Play</i);
    assert.doesNotMatch(page.html, /data-lo-scope="(?!lo-[a-f0-9]{12}")/);
    assert.equal((page.html.match(/<h1\b/g) || []).length, 1, 'each page has exactly one h1');
    assert.equal((page.html.match(/<main\b/g) || []).length, 1);
    assert.equal((page.html.match(/<header\b/g) || []).length, 1);
    assert.equal((page.html.match(/<footer\b/g) || []).length, 1);
  }

  const pageEntry = bundle.renderResult.slots.pages[0];
  const expectedIds = new Set([
    bundle.renderResult.slots.root.instanceId,
    bundle.renderResult.slots.header.instanceId,
    bundle.renderResult.slots.footer.instanceId
  ]);
  for (const slot of pageEntry.slots) expectedIds.add(slot.instanceId);
  const html = bundle.renderResult.pages[0].html;
  for (const id of expectedIds) assert.ok(html.includes('data-lo-scope="' + id + '"'), 'missing scope id ' + id);

  const exportCheck = ws12.validateWs12ExportManifest(bundle.exportManifest, {
    spec,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const renderCheck = ws12.validateWs12RenderResult(bundle.renderResult, { spec, scopeKey });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult.pages));
  assert.ok(Object.isFrozen(bundle.exportManifest));
  assert.ok(Object.isFrozen(bundle.files));
}

test('fieldnote and signal fixtures compose deterministically and pass frozen safety contracts', () => {
  const scopeKey = 'site:ws12-alder-rye';
  const fieldnote = ws12.composeWs12Site(fieldnoteSpec, { scopeKey });
  assertValidBundle(fieldnote, fieldnoteSpec, scopeKey);
  assert.equal(fieldnote.preset, 'fieldnote');
  assert.equal(fieldnote.colorMode, 'light');
  assert.equal(fieldnote.density, 'comfortable');
  assert.equal(fieldnote.mode, 'single-page');
  assert.deepEqual(fieldnote.variants, [
    'navigation.centered',
    'hero.centered',
    'footer.multi-column'
  ]);
  assert.equal(fieldnote.renderResult.pages[0].path, 'public/index.html');
  assert.equal(fieldnote.summary.moduleCount, 3);
  assert.equal(fieldnote.summary.variantCount, 3);
  assert.equal(fieldnote.summary.localAssetCount, 0);
  assert.equal(fieldnote.localAssets.count, 0);
  assert.deepEqual(fieldnote.localAssets.items, []);
  assert.deepEqual(fieldnote.exportManifest.provenance.modules.map(entry => entry.id), [
    'navigation.centered',
    'hero.centered',
    'footer.multi-column'
  ]);

  const signal = ws12.composeWs12Site(signalSpec, { scopeKey: 'site:ws12-northline' });
  assertValidBundle(signal, signalSpec, 'site:ws12-northline');
  assert.equal(signal.preset, 'signal');
  assert.equal(signal.colorMode, 'dark');
  assert.equal(signal.density, 'compact');
  assert.equal(signal.mode, 'multi-page');
  assert.deepEqual(signal.renderResult.pages.map(page => page.path), [
    'public/index.html',
    'public/about/index.html',
    'public/services/index.html',
    'public/contact/index.html'
  ]);
  assert.equal(signal.summary.moduleCount, 6);
  assert.equal(signal.summary.variantCount, 4);
  assert.equal(signal.summary.localAssetCount, 3);
  assert.equal(signal.localAssets.count, 3);
  assert.equal(signal.localAssets.items.every(item => item.remote === false && item.src === null && item.file === null), true);
  assert.notEqual(signal.renderResult.pages[0].html, fieldnote.renderResult.pages[0].html);
  assert.notEqual(signal.exportManifest.specDigest, fieldnote.exportManifest.specDigest);

  const again = ws12.composeWs12Site(fieldnoteSpec, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(fieldnote));
  assert.equal(again.renderResult.digest, fieldnote.renderResult.digest);

  const otherScope = ws12.composeWs12Site(fieldnoteSpec, { scopeKey: 'site:ws12-other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, fieldnote.renderResult.pages[0].html);
  assert.equal(otherScope.exportManifest.specDigest, fieldnote.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, fieldnote.renderResult.digest);

  for (const [bundle, scope] of [[fieldnote, scopeKey], [signal, 'site:ws12-northline']]) {
    assert.equal(JSON.stringify(bundle).includes(scope), false, 'scopeKey must never be emitted in the bundle');
    const provenanceCopy = JSON.stringify(bundle.exportManifest.provenance);
    assert.equal(provenanceCopy.includes('Alder & Rye'), false);
    assert.equal(provenanceCopy.includes('Northline Works'), false);
    assert.equal(provenanceCopy.includes('Fabrication in three passes'), false);
  }
  assert.equal(ws12.composeWs12Site(signalSpec, {
    scopeKey: 'site:ws12-northline',
    origin: 'https://northline.example'
  }).seo.files.length, 2);
});

test('all five original variants emit their distinctive accessible markup', () => {
  const fieldnote = ws12.composeWs12Site(fieldnoteSpec, { scopeKey: 'site:ws12-markup' });
  const html = fieldnote.renderResult.pages[0].html;
  const css = styleBlock(html);

  // navigation.centered
  assert.match(html, /<header class="lo-header lo-header-centered" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<nav class="lo-nav" aria-label="Main navigation">/);
  assert.match(html, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
  assert.match(html, /<div class="lo-actions"><a href="\/" aria-current="page">Home<\/a><\/div>/);
  assert.match(html, /<details class="lo-card"><summary>Menu<\/summary><div class="lo-stack"><a href="\/" aria-current="page">Home<\/a><\/div><\/details>/);
  assert.match(css, /\.lo-header-centered \.lo-nav details summary:focus-visible/);
  assert.match(css, /\.lo-header-centered \.lo-nav a\[aria-current="page"\]/);
  assert.match(css, /\.lo-header-centered \.lo-nav \.lo-actions/);
  assert.match(css, /\.lo-header-centered \.lo-nav details\s*\{[\s\S]*?display: none/);

  // hero.centered
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-hero lo-hero-editorial lo-section"/);
  assert.match(html, /<h1 class="lo-heading">Slow mornings, centered at the neighborhood table<\/h1>/);
  assert.match(html, /<p class="lo-copy">Alder &amp; Rye is a fictional neighborhood bakery/);
  assert.equal(/<div class="lo-panel" role="region"/.test(html), false, 'hero.centered has no picture input and emits no panel');
  assert.doesNotMatch(html, /Local responsive visual|Visual band|CSS-only visual/);
  assert.match(css, /\.lo-hero-editorial \.lo-stack/);

  // footer.multi-column
  assert.match(html, /<footer class="lo-footer lo-footer-columns" data-lo-scope="lo-[a-f0-9]{12}">/);
  const footer = html.slice(html.indexOf('<footer'));
  assert.match(footer, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
  assert.match(footer, /<h3 class="lo-heading">Contact<\/h3>/);
  assert.match(footer, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Email us<\/a>/);
  assert.match(css, /\.lo-footer-columns \.lo-action:focus-visible/);
  assert.match(css, /outline: 3px solid var\(--lo-text-inverse\)/);

  // Signal multi-page: navigation.overlay and hero.slider.
  const signal = ws12.composeWs12Site(signalSpec, { scopeKey: 'site:ws12-markup-signal' });
  const signalCss = styleBlock(signal.renderResult.pages[0].html);
  const aboutHtml = signal.renderResult.pages.find(page => page.path.includes('about')).html;
  assert.match(aboutHtml, /<header class="lo-header lo-header-bar" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(aboutHtml, /<a href="\/about\/" aria-current="page">About<\/a>/);
  assert.match(aboutHtml, /<details class="lo-card"><summary>Menu<\/summary>/);
  assert.match(signalCss, /\.lo-header-bar \.lo-nav details \.lo-stack/);
  assert.match(signalCss, /position: absolute/);
  assert.match(aboutHtml, /<section id="lo-[a-f0-9]{12}" class="lo-hero lo-section"/);
  assert.match(aboutHtml, /<h1 class="lo-heading">Fabrication in three passes<\/h1>/);
  assert.match(aboutHtml, /<nav class="lo-actions" aria-label="Hero slide controls">/);
  assert.match(aboutHtml, /<h2 class="lo-heading">Measure<\/h2>/);
  assert.match(aboutHtml, /<h2 class="lo-heading">Build<\/h2>/);
  assert.match(aboutHtml, /<h2 class="lo-heading">Verify<\/h2>/);
  assert.equal((aboutHtml.match(/<article class="lo-card" id="lo-[a-f0-9]{12}">/g) || []).length, 3);
  assert.match(aboutHtml, />Previous slide<\/a>/);
  assert.match(aboutHtml, />Next slide<\/a>/);
  assert.match(aboutHtml, /role="region" aria-label="Measured fixture diagram in mineral tones"/);
  assert.match(signalCss, /\.lo-hero \.lo-grid/);
  assert.match(styleBlock(aboutHtml),
    /\.lo-hero \.lo-grid\s*\{[^}]*grid-template-columns: none;[^}]*grid-auto-flow: column/);
  assert.match(signalCss, /\.lo-hero \.lo-grid \.lo-card/);

  for (const match of aboutHtml.matchAll(/href="#(lo-[a-f0-9]{12})"/g)) {
    assert.ok(aboutHtml.includes('id="' + match[1] + '"'), 'slide fragment target must exist: ' + match[1]);
  }
  assert.match(aboutHtml, /<footer class="lo-footer lo-footer-columns"[\s\S]*?<h3 class="lo-heading">Pages<\/h3>[\s\S]*?<h3 class="lo-heading">Contact<\/h3>/);
});

test('keyboard, mobile, touch-target, contrast and reduced-motion behavior is guaranteed by markup and CSS', () => {
  const bundle = ws12.composeWs12Site(fieldnoteSpec, { scopeKey: 'site:ws12-behavior' });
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
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*\.lo-footer-columns[\s\S]*grid-template-columns: 1fr/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*\.lo-header-centered \.lo-nav \.lo-actions[\s\S]*display: flex/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*\.lo-header-centered \.lo-nav details[\s\S]*display: none/);
  assert.match(css, /\.lo-header-centered \.lo-nav details summary:focus-visible/);
  assert.match(css, /@media \(min-width: 720px\)[\s\S]*\.lo-footer-columns \.lo-grid[\s\S]*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(min-width: 1024px\)[\s\S]*\.lo-footer-columns \.lo-grid[\s\S]*repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*--lo-motion-reduced-duration/);
  assert.match(css, /transition-timing-function: var\(--lo-motion-reduced-ease\)/);
  assert.match(css, /transform: none/);
  assert.ok(bundle.localAssets.items.every(item => item.responsive.touchTarget.includes('44px')));

  const signal = ws12.composeWs12Site(signalSpec, { scopeKey: 'site:ws12-behavior-signal' });
  const signalCss = styleBlock(signal.renderResult.pages[0].html);
  const aboutHtml = signal.renderResult.pages.find(page => page.path.includes('about')).html;
  assert.match(signalCss, /@media \(min-width: 720px\)[\s\S]*\.lo-header-bar \.lo-nav details[\s\S]*display: none/);
  // WS35: hero.slider shows one slide at a time at every breakpoint.
  assert.match(signalCss, /\.lo-hero \.lo-grid\s*\{[^}]*grid-auto-columns: 100%/);
  assert.doesNotMatch(signalCss, /grid-auto-columns: minmax\(0, (?:70|55)%\)/);
  assert.match(signalCss, /\.lo-hero \.lo-action:focus-visible/);
  assert.match(signalCss, /\.lo-hero \.lo-action/);
  assert.equal((aboutHtml.match(/<nav class="lo-actions" aria-label="Hero slide controls">/g) || []).length, 1);
  assert.ok(!aboutHtml.includes('aria-pressed'));
  assert.ok(!aboutHtml.includes('autoplay'));
  assert.ok(!aboutHtml.includes('>Pause'));
  assert.ok(!aboutHtml.includes('>Play'));

  for (const [preset, colorMode, density] of [
    ['fieldnote', 'light', 'comfortable'],
    ['signal', 'dark', 'compact']
  ]) {
    const appearance = resolveAppearance({ preset, colorMode, density });
    const contrast = evaluateTokenContrast(appearance.tokens);
    assert.equal(contrast.passes, true, preset + ' contrast pairs must pass');
    const inversePair = contrast.pairs.find(pair => pair.id === 'text.inverse');
    if (inversePair) assert.equal(inversePair.passes, true);
  }
});

test('optional content degrades safely without fabricating facts or emails', () => {
  const optional = clone(fieldnoteSpec);
  delete optional.tagline;
  delete optional.about;
  delete optional.contactEmail;
  const bundle = ws12.composeWs12Site(optional, { scopeKey: 'site:ws12-optional' });
  assertValidBundle(bundle, optional, 'site:ws12-optional');
  const html = bundle.renderResult.pages[0].html;
  assert.match(html, /<h1 class="lo-heading">A welcoming place to discover what we do<\/h1>/);
  assert.ok(!html.includes('mailto:'));
  assert.ok(!html.includes('<form'));
  assert.match(html, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
  const footerHtml = html.slice(html.indexOf('<footer'));
  assert.ok(!footerHtml.includes('lo-grid'), 'empty footer groups are omitted');
  assert.ok(!footerHtml.includes('lo-action'));

  const blank = clone(fieldnoteSpec);
  blank.tagline = '';
  blank.about = '';
  const blankBundle = ws12.composeWs12Site(blank, { scopeKey: 'site:ws12-blank' });
  assertValidBundle(blankBundle, blank, 'site:ws12-blank');
  assert.match(blankBundle.renderResult.pages[0].html, /<h1 class="lo-heading">Alder &amp; Rye<\/h1>/);
});

test('canonical origin is opt-in and validated; invalid origins are refused', () => {
  const withoutOrigin = ws12.composeWs12Site(fieldnoteSpec, { scopeKey: 'site:ws12-origin' });
  assert.equal(withoutOrigin.seo.origin, null);
  assert.equal(withoutOrigin.seo.pages[0].canonicalUrl, null);
  assert.equal(withoutOrigin.files.some(file => file.kind !== 'page'), false);

  const withOrigin = ws12.composeWs12Site(fieldnoteSpec, {
    scopeKey: 'site:ws12-origin',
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
      () => ws12.composeWs12Site(fieldnoteSpec, { scopeKey: 'site:ws12-origin', origin }),
      error => error.code === 'invalid_site_composition' &&
        error.errors.some(entry => entry.code === 'invalid_canonical_origin')
    );
  }
});

test('trust boundaries refuse stale/substituted evidence, slide fragments and callbacks', () => {
  const scopeKey = 'site:ws12-evidence';
  const bundle = ws12.composeWs12Site(fieldnoteSpec, { scopeKey });
  const pages = bundle.renderResult.pages;

  let callbackCalls = 0;
  const callback = () => { callbackCalls += 1; };

  assert.throws(
    () => ws12.composeWs12Site(fieldnoteSpec, { scopeKey, onWrite: callback }),
    /Unknown composeWs12Site option/
  );
  assert.equal(callbackCalls, 0);

  const invalidSpec = clone(fieldnoteSpec);
  invalidSpec.modules.push({ id: 'faq.accordion' });
  assert.throws(
    () => ws12.composeWs12Site(invalidSpec, {
      scopeKey,
      renderers: { 'hero.centered': () => { callbackCalls += 1; return { tag: 'section', classes: ['lo-section'], html: '' }; } }
    }),
    error => error.code === 'invalid_site_composition'
  );
  assert.equal(callbackCalls, 0, 'renderer must not run for an invalid spec');

  let validRendererCalls = 0;
  const overridden = ws12.composeWs12Site(fieldnoteSpec, {
    scopeKey,
    renderers: {
      'hero.centered': context => {
        validRendererCalls += 1;
        assert.equal(context.moduleId, 'hero.centered');
        return {
          tag: 'section',
          classes: ['lo-hero', 'lo-hero-editorial', 'lo-section'],
          html: '<h1 class="lo-heading">' + context.escapeHtml(context.props.tagline) + '</h1>'
        };
      }
    }
  });
  assert.equal(validRendererCalls, 1);
  assert.match(overridden.renderResult.pages[0].html, /<h1 class="lo-heading">Slow mornings, centered at the neighborhood table<\/h1>/);
  assertValidBundle(overridden, fieldnoteSpec, scopeKey);

  assert.throws(
    () => ws12.composeWs12Site(fieldnoteSpec, {
      scopeKey,
      renderers: { 'hero.centered': () => ({ tag: 'section', classes: ['evil-class'], html: '' }) }
    }),
    error => error.code === 'invalid_renderer_classes'
  );
  assert.throws(
    () => ws12.composeWs12Site(fieldnoteSpec, {
      scopeKey,
      renderers: { 'hero.centered': () => ({ tag: 'article', classes: ['lo-section'], html: '<script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );
  assert.throws(
    () => ws12.composeWs12Site(fieldnoteSpec, {
      scopeKey,
      renderers: { 'hero.centered': () => ({ tag: 'div', classes: ['lo-section'], html: '' }) }
    }),
    error => error.code === 'invalid_renderer_tag'
  );

  // Arbitrary fragments not derived from validated slide props are refused.
  const signalScope = 'site:ws12-evidence-signal';
  assert.throws(
    () => ws12.composeWs12Site(signalSpec, {
      scopeKey: signalScope,
      renderers: {
        'hero.slider': () => ({
          tag: 'section',
          classes: ['lo-hero', 'lo-section'],
          html: '<h1 class="lo-heading">Tampered</h1><a class="lo-action" href="#lo-999999999999">Jump</a>'
        })
      }
    }),
    error => error.code === 'link_validation_failed' &&
      error.errors.some(entry => entry.code === 'fragment_anchor_not_found')
  );

  // Stale page evidence and approval digest.
  const tamperedPages = [{ path: pages[0].path, html: pages[0].html.replace('Alder &amp; Rye', 'Tampered') }];
  const tamperedCheck = ws12.validateWs12ExportManifest(bundle.exportManifest, {
    spec: fieldnoteSpec,
    pages: tamperedPages
  });
  assert.equal(tamperedCheck.ok, false);
  assert.ok(tamperedCheck.errors.some(error => error.code === 'stale_page_evidence'));
  assert.ok(tamperedCheck.errors.some(error => error.code === 'approval_digest_mismatch'));

  // Substituted manifest from a different preset/spec.
  const signalBundle = ws12.composeWs12Site(signalSpec, { scopeKey: signalScope });
  const substituted = ws12.validateWs12ExportManifest(signalBundle.exportManifest, {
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
  const staleProvenanceCheck = ws12.validateWs12ExportManifest(staleProvenance, {
    spec: fieldnoteSpec,
    pages
  });
  assert.equal(staleProvenanceCheck.ok, false);
  assert.ok(staleProvenanceCheck.errors.some(error => error.code === 'stale_provenance'));

  // Stale spec digest after the spec changes.
  const mutatedSpec = clone(fieldnoteSpec);
  mutatedSpec.name = 'Alder & Rye Studio';
  const staleSpecCheck = ws12.validateWs12ExportManifest(bundle.exportManifest, {
    spec: mutatedSpec,
    pages
  });
  assert.equal(staleSpecCheck.ok, false);
  assert.ok(staleSpecCheck.errors.some(error => error.code === 'export_spec_digest_mismatch'));

  // Unknown/callback fields are refused and never invoked.
  const withCallback = { ...bundle.exportManifest, onWrite: callback };
  const callbackCheck = ws12.validateWs12ExportManifest(withCallback, {
    spec: fieldnoteSpec,
    pages
  });
  assert.equal(callbackCheck.ok, false);
  assert.ok(callbackCheck.errors.some(error => error.code === 'unknown_export_field'));
  assert.equal(callbackCalls, 0);

  // scopeKey leakage is refused in evidence.
  const leaked = { ...bundle.exportManifest, notice: 'scopeKey' };
  const leakCheck = ws12.validateWs12ExportManifest(leaked, { pages });
  assert.equal(leakCheck.ok, false);
  assert.ok(leakCheck.errors.some(error => error.code === 'scope_key_leak'));

  // Stale render result evidence is refused.
  const staleRender = clone(bundle.renderResult);
  staleRender.pages[0].html = staleRender.pages[0].html.replace('Alder &amp; Rye', 'Tampered');
  const staleRenderCheck = ws12.validateWs12RenderResult(staleRender, { spec: fieldnoteSpec, scopeKey });
  assert.equal(staleRenderCheck.ok, false);
  assert.ok(staleRenderCheck.errors.some(error => error.code === 'approval_digest_mismatch'));
});

test('CSS and renderer helper boundaries reject tampered style and unsafe context', () => {
  const appearance = resolveAppearance({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' });
  const instanceId = 'lo-0123456789ab';
  const css = ws12.buildWs12Css({ appearance, instanceId });
  assert.equal(ws12.validateWs12Css(css, { appearance, instanceId }).ok, true);
  const tampered = css.replace(/\[data-lo-scope="lo-0123456789ab"\] \.lo-footer-columns/, '.lo-footer-columns');
  assert.ok(ws12.validateWs12Css(tampered, { appearance, instanceId }).errors.length > 0);
  const rawColor = css + '\n[data-lo-scope="lo-0123456789ab"] .lo-hero { color: #ff0000; }\n';
  assert.ok(ws12.validateWs12Css(rawColor, { appearance, instanceId }).errors.length > 0);

  assert.throws(
    () => ws12.renderHeroSlider({
      instanceId,
      props: { slides: [] },
      media: () => ''
    }),
    error => error.code === 'slides_required'
  );
  assert.throws(
    () => ws12.resolveRendererRegistry({ 'faq.accordion': () => ({}) }),
    /outside the WS12 variant scope/
  );
  assert.throws(
    () => ws12.resolveRendererRegistry('not-a-map'),
    /Map or plain object/
  );
});
