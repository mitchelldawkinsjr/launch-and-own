// WS34 regression tests (hub #433, work thread #435): every section shares the
// same container edges, card rows fit their card count, headings are spaced
// from card rows and page titles sit on the content edge. Pure Node checks over
// the live composed preview so the site-spec CI job runs without a browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  M1_ALIGNMENT_EVALUATOR,
  M1_BUNDLED_SAMPLE_IDS,
  listM1BundledPages,
  loadM1BundledPreview
} from '../../../../tests/m1-acceptance/fixtures.mjs';

const preview = loadM1BundledPreview();
const pages = listM1BundledPages(preview);

function cssFor(page, preview) {
  return preview.files.find(file => file.localPath === 'sites/' + page.sampleId + '/site.css').content;
}

test('WS34: every bundled section uses the shared container edge and content sections do not shrink', () => {
  assert.deepEqual(
    [...new Set(pages.map(page => page.sampleId))].sort(),
    [...M1_BUNDLED_SAMPLE_IDS].sort()
  );
  const css = cssFor(pages[0], preview);
  assert.match(css, /\.lo-section\s*\{[^}]*padding-left:\s*max\(var\(--lo-density-gutter\), calc\(\(100% - var\(--lo-spacing-container-max\)\) \/ 2\)\)/);
  assert.match(css, /\.lo-section\s*\{[^}]*padding-right:\s*max\(var\(--lo-density-gutter\), calc\(\(100% - var\(--lo-spacing-container-max\)\) \/ 2\)\)/);
  assert.match(css, /\.lo-section\.lo-content[^{]*\{[^}]*max-width: none[^}]*margin-left: 0[^}]*margin-right: 0/);
  assert.match(css, /\.lo-section\.lo-container[^{]*\{[^}]*max-width: none/);
  // Every page keeps a single main landmark and an h1 title for the aligned title check.
  for (const page of pages) {
    assert.equal((page.html.match(/<main\b/g) ?? []).length, 1, page.sampleId + ':' + page.pageId);
    assert.match(page.html, /<h1\b/, page.sampleId + ':' + page.pageId);
  }
});

test('WS34: card rows have count-fit rules and sections space headings from card rows', () => {
  const css = cssFor(pages[0], preview);
  assert.match(css, /\.lo-section:not\(\.lo-stack\) \.lo-grid:not\(:first-child\),[^{]*\.lo-columns:not\(:first-child\)\s*\{\s*margin-top:\s*var\(--lo-space-lg\)/);
  // Card-row count fit selectors cover one, two, three, four and five-plus cards.
  for (const pseudo of [':only-child', ':nth-child(2):last-child', ':nth-child(3):last-child', ':nth-child(4):last-child', ':nth-child(n+5):last-child']) {
    assert.ok(css.includes('.lo-grid:where(:has(.lo-card' + pseudo + '))'), 'missing card fit selector ' + pseudo);
  }
  // Nearly all bundled card grids contain card articles and stay within the page size budget.
  const withCards = pages.filter(page => /class="lo-card"/.test(page.html));
  assert.ok(withCards.length >= 10);
  for (const page of pages) {
    assert.ok(Buffer.byteLength(page.html, 'utf8') <= 32768, page.sampleId + ':' + page.pageId + ' exceeds page size budget');
  }
});

test('WS34: browser alignment evaluator is exported for rendered acceptance', () => {
  assert.equal(typeof M1_ALIGNMENT_EVALUATOR, 'function');
  const source = M1_ALIGNMENT_EVALUATOR.toString();
  assert.match(source, /left_edges_misaligned/);
  assert.match(source, /right_edges_misaligned/);
  assert.match(source, /page_title_not_aligned/);
});
