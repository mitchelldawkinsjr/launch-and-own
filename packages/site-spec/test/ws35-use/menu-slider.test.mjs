// WS35 regression tests (hub #433, work thread #436): every navigation variant
// uses one Menu button disclosure pattern on phones with shared styles, and
// hero.slider shows one slide at a time on desktop as well as mobile. Pure Node
// checks over the live composed preview and public renderers so the site-spec
// CI job runs without a browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as design from '../../design-system/index.mjs';
import * as ws6 from '../../src/ws6-implement/index.mjs';
import * as ws7 from '../../src/ws7-implement/index.mjs';
import * as ws12 from '../../src/ws12-shell/index.mjs';
import * as ws19 from '../../src/ws19-multi/index.mjs';
import * as ws20 from '../../src/ws20-local/index.mjs';
import {
  M1_BUNDLED_SAMPLE_IDS,
  listM1BundledPages,
  loadM1BundledPreview
} from '../../../../tests/m1-acceptance/fixtures.mjs';

const MENU_PATTERN = '<details class="lo-card"><summary>Menu</summary><div class="lo-stack">';

function cssFor(page, preview) {
  return preview.files.find(file => file.localPath === 'sites/' + page.sampleId + '/site.css').content;
}

function headerOf(html) {
  const match = /<header\b[\s\S]*?<\/header>/.exec(html);
  assert.ok(match, 'page must contain a header landmark');
  return match[0];
}

function assertMenuPattern(header, label) {
  assert.equal((header.match(/<details\b/g) ?? []).length, 1, label + ' must have exactly one Menu disclosure');
  assert.ok(header.includes(MENU_PATTERN), label + ' must use the shared Menu disclosure markup');
  assert.match(header, /<summary>Menu<\/summary>/, label + ' must label the disclosure Menu');
  const inline = /<div class="lo-actions">([\s\S]*?)<\/div>/.exec(header);
  const stacked = /<details class="lo-card"><summary>Menu<\/summary><div class="lo-stack">([\s\S]*?)<\/div><\/details>/.exec(header);
  assert.ok(inline, label + ' must keep inline desktop navigation links');
  assert.ok(stacked, label + ' must keep Menu disclosure links');
  assert.equal(stacked[1], inline[1], label + ' inline and Menu links must match exactly');
}

test('WS35: every bundled sample page uses the same Menu button pattern in its header', () => {
  const preview = loadM1BundledPreview();
  const pages = listM1BundledPages(preview);
  assert.deepEqual(
    [...new Set(pages.map(page => page.sampleId))].sort(),
    [...M1_BUNDLED_SAMPLE_IDS].sort()
  );
  for (const page of pages) {
    assertMenuPattern(headerOf(page.html), page.sampleId + ':' + page.pageId);
    const css = cssFor(page, preview);
    // Shared phone-first Menu pattern: inline actions hidden below 720px and
    // the same disclosure revealed, then reversed on desktop.
    assert.match(css, /\.lo-header \.lo-nav \.lo-actions\s*\{\s*display: none/);
    assert.match(css, /\.lo-header \.lo-nav details summary\s*\{/);
    assert.match(css, /\.lo-header-centered \.lo-nav details,[^{]*\.lo-header-bar \.lo-nav details\s*\{\s*display: block/);
    assert.match(css, /@media \(min-width: 720px\)[\s\S]*\.lo-header-centered \.lo-nav \.lo-actions,[^{]*\.lo-header-bar \.lo-nav \.lo-actions\s*\{[^}]*display: flex/);
    assert.match(css, /@media \(min-width: 720px\)[\s\S]*\.lo-header-centered \.lo-nav details,[^{]*\.lo-header-bar \.lo-nav details\s*\{\s*display: none/);
    assert.doesNotMatch(css, /\.lo-header-bar \.lo-nav a\s*\{[^}]*width: 100%/);
  }
});

test('WS35: every navigation variant renderer emits the same Menu button pattern', () => {
  const navContext = {
    instanceId: 'lo-0123456789ab',
    layout: 'single-page',
    page: 'index',
    normalized: { name: 'Alder & Rye' },
    props: { name: 'Alder & Rye' },
    navPages: [],
    sectionAnchors: { about: '#lo-111111111111', services: '#lo-222222222222' }
  };
  const classic = ws7.renderNavigationClassic(navContext);
  const centered = ws12.renderNavigationCentered(navContext);
  const overlay = ws12.renderNavigationOverlay(navContext);
  for (const [label, result] of [
    ['navigation.classic', classic],
    ['navigation.centered', centered],
    ['navigation.overlay', overlay]
  ]) {
    assertMenuPattern(result.html, label);
  }

  for (const moduleId of ['navigation.classic', 'navigation.centered', 'navigation.overlay']) {
    const header = ws19.renderWs19Header({
      moduleId,
      props: { name: 'Alder & Rye' },
      site: { name: 'Alder & Rye' },
      route: { pageId: 'home', pageType: 'home' },
      navPages: [],
      sectionAnchors: { about: '#lo-111111111111', services: '#lo-222222222222' },
      layout: 'single-page'
    });
    assertMenuPattern(header.html, 'ws19 ' + moduleId);
  }

  for (const moduleId of ['header.centered', 'header.bar']) {
    const rendered = ws6.DEFAULT_MODULE_RENDERERS[moduleId]({
      page: 'index',
      layout: 'single-page',
      props: { name: 'Alder & Rye' },
      normalized: { name: 'Alder & Rye' },
      navPages: [{ page: 'index', label: 'Home', href: '/' }]
    });
    assertMenuPattern(rendered.html, 'ws6 ' + moduleId);
  }

  for (const variant of ['centered', 'bar']) {
    const markup = design.renderHeader({
      brand: 'Alder & Rye',
      variant,
      navItems: [{ label: 'Home', href: '/', current: true }]
    });
    assert.ok(markup.includes(MENU_PATTERN), 'design-system header.' + variant + ' must use the shared Menu pattern');
  }
});

test('WS35: hero.slider shows one slide at a time at every breakpoint, including desktop', () => {
  const preview = loadM1BundledPreview();
  const wellness = listM1BundledPages(preview).find(page =>
    page.sampleId === 'industry-wellness-creator' && page.pageId === 'index');
  assert.ok(wellness, 'wellness-creator index must exist');
  assert.ok(wellness.html.includes('lo-hero lo-section'), 'wellness index renders hero.slider');
  assert.equal((wellness.html.match(/<article class="lo-card" id="lo-[a-f0-9]{12}">/g) ?? []).length, 2);
  const css = cssFor(wellness, preview);
  assert.match(css, /\.lo-hero \.lo-grid\s*\{[^}]*grid-template-columns: none[^}]*grid-auto-flow: column[^}]*grid-auto-columns: 100%/);
  assert.match(css, /\.lo-hero \.lo-grid\.lo-grid\s*\{[^}]*grid-template-columns: none[^}]*grid-auto-columns: 100%/);
  assert.doesNotMatch(css, /grid-auto-columns:\s*(?:minmax\(0,\s*(?:55|70)%\)|(?:55|70)%|minmax\(0,\s*[0-9.]+(?:fr|%)\))/);
  assert.match(css, /\.lo-hero \.lo-grid \.lo-card\s*\{[^}]*scroll-snap-align: start/);

  const signalFixture = JSON.parse(readFileSync(
    new URL('../../src/ws12-shell/fixtures/site-spec.ws12.signal.json', import.meta.url), 'utf8'));
  const bundle = ws12.composeWs12Site(signalFixture, { scopeKey: 'site:ws35-slider' });
  const about = bundle.renderResult.pages.find(page => page.path.includes('about')).html;
  const aboutCss = [...about.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]).join('\n');
  assert.match(aboutCss, /\.lo-hero \.lo-grid\s*\{[^}]*grid-auto-columns: 100%/);
  assert.doesNotMatch(aboutCss, /grid-auto-columns:\s*minmax\(0,\s*(?:55|70)%\)/);
  assert.match(about, /<nav class="lo-actions" aria-label="Hero slide controls">/);
  // The catalog preset still uses hero.slider as one of its original sections.
  const preset = ws20.getWs20BundledSiteInputs().find(entry => entry.id === 'industry-wellness-creator');
  assert.ok(JSON.stringify(preset.spec).includes('hero.slider'),
    'wellness-creator preset keeps hero.slider');
});
