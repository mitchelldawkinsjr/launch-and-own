// WS29 F-001: real-browser keyboard and layout checks on the generated pages.
import {test, expect} from '@playwright/test';
import {buildWs29Pages, checkPageInBrowser, WS29_BROWSER_VIEWPORTS} from '../packages/site-spec/test/ws29-integration/browser-check.mjs';

const pages = buildWs29Pages();
const [mobile, desktop] = WS29_BROWSER_VIEWPORTS;
const inertHeader = entry => ({...entry, html: entry.html.replace('<header', '<header inert')});

for (const viewport of WS29_BROWSER_VIEWPORTS) {
  test(`WS29 generated pages are keyboard operable without overflow at ${viewport.width}px`, async ({browser}) => {
    test.setTimeout(180_000);
    expect(pages.some(entry => entry.responsiveNav)).toBe(true);
    const failures = [];
    for (const entry of pages) {
      for (const code of await checkPageInBrowser(browser, entry, viewport)) failures.push(entry.label + ' ' + code);
    }
    expect(failures).toEqual([]);
  });
}

test('WS29 browser checks fail on inert-header and overflowing copies', async ({browser}) => {
  const sample = pages.find(entry => entry.responsiveNav);
  expect(inertHeader(sample).html).not.toBe(sample.html);
  expect(await checkPageInBrowser(browser, inertHeader(sample), mobile)).toEqual(['menu_not_tab_reachable']);
  expect(await checkPageInBrowser(browser, inertHeader(sample), desktop)).toEqual(['nav_links_not_tab_reachable']);
  // Skip link and Menu both inside the inert header (the reviewer's case).
  const skipLink = sample.html.match(/<a class="lo-skip"[^>]*>[^<]*<\/a>/)[0];
  const both = inertHeader({...sample, html: sample.html.replace(skipLink, '').replace(/<header\b[^>]*>/, '$&' + skipLink)});
  expect(await checkPageInBrowser(browser, both, mobile))
    .toEqual(['skip_link_not_first_tab_stop', 'menu_not_tab_reachable']);
  const wide = {...sample, html: sample.html.replace('<header', '<div style="width:2000px;height:1px"></div><header')};
  expect(await checkPageInBrowser(browser, wide, mobile)).toContain('horizontal_overflow');
});
