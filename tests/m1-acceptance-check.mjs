// M1 design-cleanup acceptance harness check (hub #433, workstream E).
//
// Guards the verification-first acceptance fixtures for AC-001 and AC-002:
// the test files exist and are named by AC id, the six bundled samples compose
// through the public WS20 entry point, the engine-wording detector catches
// generated bad wording without flagging normal copy, the loopback preview
// server serves the composed bundle, and the skipped node acceptance tests run
// green today so feature streams can enable them as they implement.
//
// Run: node --test tests/m1-acceptance-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  M1_ACCEPTANCE_VIEWPORTS,
  M1_BUNDLED_SAMPLE_IDS,
  buildM1EngineWordingProbeCases,
  findM1EngineWording,
  listM1BundledPages,
  loadM1BundledPreview,
  startM1PreviewServer
} from './m1-acceptance/fixtures.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(resolve(ROOT, path), 'utf8');

test('AC-001/AC-002 acceptance harness: test files exist and carry their AC ids', () => {
  for (const path of [
    'tests/m1-acceptance/fixtures.mjs',
    'tests/m1-acceptance.test.mjs',
    'tests/m1-acceptance/browser.spec.mjs'
  ]) {
    assert.equal(existsSync(resolve(ROOT, path)), true, 'missing ' + path);
  }
  const nodeSuite = read('tests/m1-acceptance.test.mjs');
  assert.match(nodeSuite, /AC-001:/);
  assert.match(nodeSuite, /AC-002:/);
  assert.match(nodeSuite, /test\.skip\(/);
  const browserSuite = read('tests/m1-acceptance/browser.spec.mjs');
  assert.match(browserSuite, /AC-001:/);
  assert.doesNotMatch(browserSuite, /test\.skip\(/);
  assert.match(browserSuite, /375|M1_ACCEPTANCE_VIEWPORTS/);
});

test('AC-001 acceptance harness: three viewports and six bundled samples compose publicly', () => {
  assert.deepEqual(M1_ACCEPTANCE_VIEWPORTS.map(viewport => viewport.width), [375, 768, 1440]);
  const preview = loadM1BundledPreview();
  assert.equal(preview.ok, true);
  assert.deepEqual([...preview.summary.siteIds], [...M1_BUNDLED_SAMPLE_IDS]);
  const pages = listM1BundledPages(preview);
  assert.equal(pages.length, preview.summary.pageCount);
  assert.equal(new Set(pages.map(page => page.sampleId)).size, 6);
  for (const sampleId of M1_BUNDLED_SAMPLE_IDS) {
    assert.ok(pages.some(page => page.sampleId === sampleId), 'missing sample ' + sampleId);
  }
  for (const page of pages) {
    assert.match(page.servedPath, /^\/sites\//);
    assert.equal(typeof page.html, 'string');
    assert.ok(page.html.includes('<main'));
  }
});

test('AC-001 acceptance harness: wording detector catches generated bad cases and ignores safe copy', () => {
  const cases = buildM1EngineWordingProbeCases();
  assert.ok(cases.length >= 20);
  for (const entry of cases) {
    const findings = findM1EngineWording(entry.html, { label: 'probe' });
    assert.equal(
      findings.length > 0,
      entry.expectedFinding,
      JSON.stringify({ phrase: entry.phrase, findings })
    );
  }
  const cssOnlyInStyleBlock = findM1EngineWording(
    '<html><body><style>.lo-panel { background: url("x"); }</style><p>Welcome</p></body></html>'
  );
  assert.deepEqual(cssOnlyInStyleBlock, []);
});

// F-001: each bundled engine phrase must be detected on its own.
const ENGINE_PROBES = [
  '<div aria-label="Service visual for Seasonal gutter clearing"></div>',
  '<div aria-label="Editorial visual rail for Copper Latch Home Services"></div>',
  '<div class="lo-panel" role="region" aria-label="x"><span class="lo-eyebrow">Service</span></div>',
  '<div class="lo-panel" role="region" aria-label="x"><span class="lo-eyebrow">Slide 01</span></div>',
  ...[
    'Fictional project states shown to illustrate static progress cards.',
    'Two sample steps that illustrate the alternating feature rows.',
    'Fictional figures shown only to illustrate the metrics component.',
    'Fictional credentials shown only to illustrate the credentials panel.',
    'Fictional pricing shown only to illustrate the plan grid component.',
    'Sample cards that illustrate the features grid without real client claims.',
    'A demo profile created to show the featured-person layout.',
    'A manual-only fictional hero slider with two sample slides.',
    'A testimonial checks that the manual carousel controls work clearly.',
    'A quote checks that the quote grid wraps cleanly.',
    'This demo has no approved form adapter.',
    'So the contact panel shows a notice.',
    'An honest unavailable notice.',
    'With generated internal anchors.',
    'Generated collection links point elsewhere.',
    'Listed alongside generated collection routes.',
    'Links point to emitted detail routes.',
    'Reused across every service detail route.',
    'Reused across every article detail route.',
    'Are detail routes generated?',
    'Single-page output emits only the home route.',
    'No detail links are emitted here.',
    'A listing rendered without detail links.',
    'This page uses validated contact details only.',
    'Contact details are fictional and validated.',
    'Using original CSS artwork.',
    'Sample answers for the nonprofit demo preset.',
    'Used for the home-services preset.',
    'Created for the professional-services preset.',
    'Sample answers for the wellness and creator preset.',
    'Wraps cleanly in the professional preset.'
  ].map(sentence => '<p>' + sentence + '</p>')
];
const CUSTOMER_COPY = [
  '<p>We print progress cards and lay out feature walls in alternating rows.</p>',
  '<p>Full service visual for your event, plus an editorial visual rail for magazines.</p>',
  '<div aria-label="Our service visual for menus"></div>',
  '<p>Service</p><span class="lo-eyebrow">Service</span>',
  '<p>Our garbage collection routes and service detail sheets.</p>',
  '<p>Lightroom preset packs, CSS lessons and slide decks.</p>'
];

test('AC-001 acceptance harness: every bundled engine phrase is detected, customer copy is not', () => {
  const missed = ENGINE_PROBES.filter(html => findM1EngineWording(html).length === 0);
  assert.deepEqual(missed, []);
  assert.deepEqual(CUSTOMER_COPY.flatMap(html => findM1EngineWording(html)), []);
});

test('AC-001 acceptance harness: loopback preview server serves exact composed pages', async () => {
  const preview = loadM1BundledPreview();
  const first = listM1BundledPages(preview)[0];
  const server = await startM1PreviewServer(preview);
  try {
    const response = await fetch(server.baseUrl + first.servedPath);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    const body = await response.text();
    assert.ok(body.includes('<main'));
  } finally {
    await server.close();
  }
});

test('AC-001/AC-002 acceptance harness: skipped node acceptance suite runs green', () => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', 'tests/m1-acceptance.test.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    env,
    maxBuffer: 16 * 1024 * 1024
  });
  assert.equal(result.status, 0, String(result.stdout ?? '') + String(result.stderr ?? ''));
  assert.match(String(result.stdout ?? '') + String(result.stderr ?? ''), /skipped\s+[1-9]\d*/);
});
