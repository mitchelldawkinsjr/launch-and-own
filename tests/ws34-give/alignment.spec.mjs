// WS34 rendered regression: every bundled sample lines up at 375, 768 and
// 1440px, card rows fit their card counts, headings are spaced from cards and
// page titles sit on the same content edge.

import { test, expect } from '@playwright/test';

import {
  M1_ACCEPTANCE_VIEWPORTS,
  M1_ALIGNMENT_EVALUATOR,
  formatM1AlignmentFailures,
  listM1BundledPages,
  loadM1BundledPreview,
  startM1PreviewServer
} from '../m1-acceptance/fixtures.mjs';

function WS34_LAYOUT_EVALUATOR() {
  const grids = [];
  for (const grid of document.querySelectorAll('main .lo-grid')) {
    const children = [...grid.children];
    if (children.length === 0 || !children.every(child => child.classList.contains('lo-card'))) continue;
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(/\s+/).filter(Boolean).length;
    grids.push({
      id: grid.closest('.lo-section')?.id ?? null,
      count: children.length,
      columns
    });
  }
  const gaps = [];
  for (const section of document.querySelectorAll('main .lo-section')) {
    const grid = [...section.children].find(child => child.classList.contains('lo-grid'));
    if (!grid) continue;
    const before = [...section.children]
      .slice(0, [...section.children].indexOf(grid))
      .filter(child => /^H[1-6]$/.test(child.tagName) || child.classList.contains('lo-copy') || child.classList.contains('lo-heading') || child.classList.contains('lo-eyebrow'));
    if (before.length === 0) continue;
    const last = before[before.length - 1].getBoundingClientRect();
    const next = grid.getBoundingClientRect();
    gaps.push({ id: section.id || null, gap: Math.round((next.top - last.bottom) * 100) / 100 });
  }
  return {
    grids,
    gaps,
    emptyTracks: grids.filter(grid => grid.columns > grid.count),
    crampedHeadings: gaps.filter(entry => !(entry.gap > 0))
  };
}

for (const viewport of M1_ACCEPTANCE_VIEWPORTS) {
  test(`WS34: sections, titles, card rows and heading spacing line up at ${viewport.width}px`, async ({ browser }, testInfo) => {
    testInfo.setTimeout(180_000);
    const preview = loadM1BundledPreview();
    const pages = listM1BundledPages(preview);
    const server = await startM1PreviewServer(preview);
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const alignmentResults = [];
    const layoutFailures = [];
    try {
      for (const entry of pages) {
        const page = await context.newPage();
        try {
          const response = await page.goto(server.baseUrl + entry.servedPath, { waitUntil: 'load' });
          expect(response?.status(), entry.sampleId + ':' + entry.pageId).toBe(200);
          const alignment = await page.evaluate(M1_ALIGNMENT_EVALUATOR);
          alignmentResults.push({ sampleId: entry.sampleId, pageId: entry.pageId, urlPath: entry.urlPath, viewport: viewport.width, report: alignment });
          const layout = await page.evaluate(WS34_LAYOUT_EVALUATOR);
          if (layout.emptyTracks.length > 0 || layout.crampedHeadings.length > 0) {
            layoutFailures.push({
              sampleId: entry.sampleId,
              pageId: entry.pageId,
              urlPath: entry.urlPath,
              emptyTracks: layout.emptyTracks,
              crampedHeadings: layout.crampedHeadings
            });
          }
          if (entry.sampleId === 'industry-nonprofit' && viewport.width === 375) {
            const screenshot = await page.screenshot({ fullPage: true });
            expect(screenshot.byteLength).toBeGreaterThan(0);
            await testInfo.attach('ws34-nonprofit-375px', { body: screenshot, contentType: 'image/png' });
          }
        } finally {
          await page.close();
        }
      }
    } finally {
      await context.close();
      await server.close();
    }
    const alignmentFailures = formatM1AlignmentFailures(alignmentResults);
    expect(alignmentFailures, JSON.stringify(alignmentFailures.slice(0, 5), null, 2)).toEqual([]);
    expect(layoutFailures, JSON.stringify(layoutFailures.slice(0, 5), null, 2)).toEqual([]);
  });
}
