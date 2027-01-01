// M1 design-cleanup rendered acceptance checks (hub #433): AC-001 at
// 375, 768 and 1440px across the six bundled samples.
//
// Verification-first: every test is skipped until WS33-WS36 land. Each enabled
// test serves the exact WS20 preview bundle (including any shared local
// stylesheet), renders every sample page in Chromium, captures a full-page
// screenshot attachment, checks rendered engine wording and measures that all
// sections and page titles share the same rendered container edges.
//
// Run (after npm ci && npx playwright install chromium):
//   npx playwright test tests/m1-acceptance/browser.spec.mjs

import { test, expect } from '@playwright/test';

import {
  M1_ACCEPTANCE_VIEWPORTS,
  M1_ALIGNMENT_EVALUATOR,
  M1_ENGINE_WORDING_PATTERNS,
  M1_RENDERED_WORDING_EVALUATOR,
  formatM1AlignmentFailures,
  listM1BundledPages,
  loadM1BundledPreview,
  startM1PreviewServer
} from './fixtures.mjs';

const serialisablePatterns = M1_ENGINE_WORDING_PATTERNS.map(({ id, source, flags }) => ({ id, source, flags }));

for (const viewport of M1_ACCEPTANCE_VIEWPORTS) {
  test.skip(`AC-001: all sections line up and no engine wording renders at ${viewport.width}px`, async ({ browser }, testInfo) => {
    testInfo.setTimeout(180_000);
    const preview = loadM1BundledPreview();
    const pages = listM1BundledPages(preview);
    const server = await startM1PreviewServer(preview);
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height }
    });
    const alignmentResults = [];
    const wordingFailures = [];
    try {
      for (const entry of pages) {
        const page = await context.newPage();
        try {
          const response = await page.goto(server.baseUrl + entry.servedPath, { waitUntil: 'load' });
          expect(response?.status(), entry.sampleId + ':' + entry.pageId + ' should return 200').toBe(200);
          const report = await page.evaluate(M1_ALIGNMENT_EVALUATOR);
          const renderedWording = await page.evaluate(M1_RENDERED_WORDING_EVALUATOR, serialisablePatterns);
          for (const finding of renderedWording) {
            wordingFailures.push({
              sampleId: entry.sampleId,
              pageId: entry.pageId,
              urlPath: entry.urlPath,
              viewport: viewport.width,
              ...finding
            });
          }
          alignmentResults.push({
            sampleId: entry.sampleId,
            pageId: entry.pageId,
            urlPath: entry.urlPath,
            viewport: viewport.width,
            report
          });
          const screenshot = await page.screenshot({ fullPage: true });
          expect(screenshot.byteLength, 'rendered screenshot should not be empty').toBeGreaterThan(0);
          await testInfo.attach(
            'm1-ac-' + entry.sampleId + '-' + (entry.pageId ?? 'page') + '-' + viewport.width + 'px',
            { body: screenshot, contentType: 'image/png' }
          );
        } finally {
          await page.close();
        }
      }
    } finally {
      await context.close();
      await server.close();
    }
    expect(
      wordingFailures,
      'engine wording rendered at ' + viewport.width + 'px:\n' +
        JSON.stringify(wordingFailures.slice(0, 20), null, 2)
    ).toEqual([]);
    const alignmentFailures = formatM1AlignmentFailures(alignmentResults);
    expect(
      alignmentFailures,
      'section/page-title edges did not line up at ' + viewport.width + 'px:\n' +
        JSON.stringify(alignmentFailures.slice(0, 5), null, 2)
    ).toEqual([]);
  });
}
