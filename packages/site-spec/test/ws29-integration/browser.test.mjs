// WS29 opt-in live browser checks. The site-spec CI job installs no
// dependencies: after `npm ci` and `npx playwright install chromium` at the
// repository root, run `node <this file> --live`.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { auditMarkupA11y } from '../../src/ws29-integration/index.js';
import { buildWs29Pages, checkPageInBrowser, WS29_BROWSER_VIEWPORTS } from './browser-check.mjs';

const inertHeader = entry => ({ ...entry, html: entry.html.replace('<header', '<header inert') });

test('static audit refuses an inert header and ignores the word inside a value', () => {
  for (const entry of buildWs29Pages()) {
    const options = { responsiveNav: entry.responsiveNav };
    assert.equal(auditMarkupA11y(entry.html, options).ok, true, entry.label);
    const mutated = inertHeader(entry);
    assert.notEqual(mutated.html, entry.html, entry.label);
    assert.ok(auditMarkupA11y(mutated.html, options).failures.includes('inert_forbidden'), entry.label);
    const quoted = entry.html.replace('<header', '<header title="an inert gas"');
    assert.equal(auditMarkupA11y(quoted, options).ok, true, entry.label);
  }
});

test('generated pages are keyboard operable without overflow at 375 and 1440', {
  skip: !process.argv.includes('--live') && 'run this file with --live (needs Playwright and Chromium)'
}, async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const pages = buildWs29Pages();
    const failures = [];
    for (const viewport of WS29_BROWSER_VIEWPORTS) {
      for (const entry of pages) {
        for (const code of await checkPageInBrowser(browser, entry, viewport)) {
          failures.push(viewport.width + ' ' + entry.label + ' ' + code);
        }
      }
    }
    assert.deepEqual(failures, []);

    // Negative controls: the same checks must fail on broken copies.
    const sample = pages.find(entry => entry.responsiveNav);
    const [mobile, desktop] = WS29_BROWSER_VIEWPORTS;
    assert.deepEqual(await checkPageInBrowser(browser, inertHeader(sample), mobile), ['menu_not_tab_reachable']);
    assert.deepEqual(await checkPageInBrowser(browser, inertHeader(sample), desktop), ['nav_links_not_tab_reachable']);
    // Skip link and Menu both inside the inert header (the reviewer's case).
    const skipLink = sample.html.match(/<a class="lo-skip"[^>]*>[^<]*<\/a>/)[0];
    const both = inertHeader({ ...sample, html: sample.html.replace(skipLink, '').replace(/<header\b[^>]*>/, '$&' + skipLink) });
    assert.deepEqual(await checkPageInBrowser(browser, both, mobile),
      ['skip_link_not_first_tab_stop', 'menu_not_tab_reachable']);
    const wide = { ...sample, html: sample.html.replace('<header', '<div style="width:2000px;height:1px"></div><header') };
    assert.ok((await checkPageInBrowser(browser, wide, mobile)).includes('horizontal_overflow'));
    console.log(`ws29 browser: ${pages.length} pages x ${WS29_BROWSER_VIEWPORTS.length} viewports, 0 failures`);
  } finally {
    await browser.close();
  }
});
