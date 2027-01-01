// WS33 regression tests (hub #433): renderers must not invent fixed media
// captions or panel labels, and sections with no picture input render a
// text-only layout instead of an empty/placeholder media frame.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws7 from '../../packages/site-spec/src/ws7-implement/index.mjs';
import * as ws12 from '../../packages/site-spec/src/ws12-shell/index.mjs';
import * as ws13 from '../../packages/site-spec/src/ws13-service/index.mjs';
import {
  M1_BUNDLED_SAMPLE_IDS,
  auditM1PreviewForEngineWording,
  listM1BundledPages,
  loadM1BundledPreview
} from '../m1-acceptance/fixtures.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

const FIXED_RENDERER_WORDING = /Local responsive visual|CSS-only visual|Visual study|Story study|Visual band|Editorial visual rail|Editorial rail|Service visual|Feature detail|Process study/;

function assertNoInventedPanels(html, label) {
  assert.doesNotMatch(html, FIXED_RENDERER_WORDING, label + ' must not contain fixed renderer captions or labels');
  assert.equal(/<div class="lo-panel" role="region"/.test(html), false, label + ' has no picture input and must not emit a media panel');
}

test('WS33: no-picture renderer sections use text layouts without invented media panels', () => {
  const fieldnote7 = readJson('packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.fieldnote.json');
  const bundle7 = ws7.composeVariantSite(fieldnote7, { scopeKey: 'site:ws33-ws7' });
  const html7 = bundle7.renderResult.pages.map(page => page.html).join('\n');
  assertNoInventedPanels(html7, 'ws7 fieldnote');
  assert.equal(bundle7.localAssets.count, 0);
  assert.match(html7, /class="lo-hero lo-hero-split lo-section"/);
  assert.equal(bundle7.renderResult.pages[0].html.includes('<div class="lo-columns">'), false,
    'hero.split without a picture uses a text layout, not an empty two-column media layout');

  const fieldnote12 = readJson('packages/site-spec/src/ws12-shell/fixtures/site-spec.ws12.fieldnote.json');
  const bundle12 = ws12.composeWs12Site(fieldnote12, { scopeKey: 'site:ws33-ws12' });
  const html12 = bundle12.renderResult.pages.map(page => page.html).join('\n');
  assertNoInventedPanels(html12, 'ws12 fieldnote');
  assert.equal(bundle12.localAssets.count, 0);

  const fieldnote13 = readJson('packages/site-spec/test/ws13-service/fixtures/site-spec-ws13.fieldnote.json');
  const bundle13 = ws13.composeWs13Site(fieldnote13, { scopeKey: 'site:ws33-ws13' });
  const html13 = bundle13.renderResult.pages.map(page => page.html).join('\n');
  assertNoInventedPanels(html13, 'ws13 fieldnote');
  assert.equal(bundle13.localAssets.count, 0);
  assert.doesNotMatch(html13, />Service</);
});

test('WS33: renderers only call media for content-supplied pictures and never pass fixed labels/captions', () => {
  const calls = [];
  const media = options => {
    calls.push(options);
    return '<div class="lo-stack"><div class="lo-panel" role="region" aria-label="' +
      String(options.alt).replace(/&/g, '&amp;') + '"></div></div>';
  };

  const hero = ws12.renderHeroCentered({
    instanceId: 'lo-0123456789ab',
    layout: 'single-page',
    page: 'index',
    normalized: { name: 'Alder & Rye', tagline: 'Slow mornings', about: 'A fictional bakery.' },
    props: {},
    navPages: [],
    sectionAnchors: {},
    media
  });
  assertNoInventedPanels(hero.html, 'hero.centered');
  assert.equal(calls.length, 0);

  const about = ws13.renderAboutEditorial({
    normalized: { name: 'Alder & Rye', about: 'A fictional bakery.' },
    props: {},
    media
  });
  assertNoInventedPanels(about.html, 'about.editorial');
  assert.equal(calls.length, 0);

  const grid = ws13.renderServicesImageGrid({
    normalized: { name: 'Alder & Rye', services: ['Morning pastries', 'Seasonal loaves'] },
    props: {},
    media
  });
  assertNoInventedPanels(grid.html, 'services.image-grid');
  assert.equal(calls.length, 0);

  // Content-supplied pictures reach the media renderer with their own alt and no
  // fixed renderer label/caption attached.
  calls.length = 0;
  const alternating = ws13.renderFeaturesAlternating({
    normalized: { name: 'Alder & Rye' },
    props: {
      heading: 'How it works',
      items: [{
        eyebrow: 'Step 01',
        title: 'Measure',
        description: 'We confirm dims.',
        alt: 'Measured shop fixture diagram in mineral tones'
      }]
    },
    media
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].alt, 'Measured shop fixture diagram in mineral tones');
  assert.equal(Object.hasOwn(calls[0], 'label'), false);
  assert.equal(Object.hasOwn(calls[0], 'caption'), false);
  assert.ok(alternating.html.includes('role="region" aria-label="Measured shop fixture diagram in mineral tones"'));
});

test('WS33: none of the six bundled samples contains fixed renderer captions or panel labels', () => {
  const preview = loadM1BundledPreview();
  const audit = auditM1PreviewForEngineWording(preview);
  assert.equal(audit.ok, true, JSON.stringify(audit.findings.slice(0, 20), null, 2));
  const pages = listM1BundledPages(preview);
  assert.deepEqual([...new Set(pages.map(page => page.sampleId))].sort(), [...M1_BUNDLED_SAMPLE_IDS].sort());
  for (const page of pages) {
    assert.doesNotMatch(page.html, FIXED_RENDERER_WORDING, page.sampleId + ':' + page.pageId);
  }
});
