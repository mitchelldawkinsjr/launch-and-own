// WS36 rendered regression: every bundled page loads its one shared site.css
// under the page's own CSP, fills the screen edge to edge, and starts its
// breadcrumb on the same edge as the page title.

import { test, expect } from '@playwright/test';

import {
  M1_ACCEPTANCE_VIEWPORTS,
  listM1BundledPages,
  loadM1BundledPreview,
  startM1PreviewServer
} from '../m1-acceptance/fixtures.mjs';

for (const { width, height } of M1_ACCEPTANCE_VIEWPORTS) {
  test(`WS36: shared stylesheet loads under CSP and pages are full-bleed at ${width}px`, async ({ browser }, testInfo) => {
    testInfo.setTimeout(180_000);
    const preview = loadM1BundledPreview();
    const server = await startM1PreviewServer(preview);
    const context = await browser.newContext({ viewport: { width, height } });
    try {
      let breadcrumbs = 0;
      for (const entry of listM1BundledPages(preview)) {
        const label = entry.sampleId + ':' + entry.pageId;
        const page = await context.newPage();
        const errors = [];
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        await page.goto(server.baseUrl + entry.servedPath, { waitUntil: 'load' });
        const result = await page.evaluate(() => {
          const root = document.querySelector('.lo-root').getBoundingClientRect();
          const crumb = document.querySelector('main nav .lo-list a');
          const text = crumb && document.createRange();
          text?.selectNodeContents(crumb);
          return {
            sheets: [...document.styleSheets].map(sheet => [sheet.href, sheet.cssRules.length > 0]),
            edges: [root.left, root.top, document.documentElement.clientWidth - root.right,
              document.documentElement.scrollHeight - root.bottom],
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            crumbOffset: crumb && Math.abs(text.getBoundingClientRect().left - document.querySelector('h1').getBoundingClientRect().left)
          };
        });
        expect(result.sheets, label).toEqual([[`${server.baseUrl}/sites/${entry.sampleId}/site.css`, true]]);
        for (const edge of result.edges) expect(Math.abs(edge), label + ' gap at the page edge').toBeLessThan(1);
        expect(result.overflow, label).toBe(false);
        if (result.crumbOffset !== null) {
          breadcrumbs += 1;
          expect(result.crumbOffset, label + ' breadcrumb edge').toBeLessThanOrEqual(1);
        }
        expect(errors, label).toEqual([]);
        await page.close();
      }
      expect(breadcrumbs).toBeGreaterThan(0);
    } finally {
      await context.close();
      await server.close();
    }
  });
}
