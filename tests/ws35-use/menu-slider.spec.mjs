// WS35 rendered regression: every navigation variant shows one Menu button
// disclosure on phones with inline links on tablet/desktop, and hero.slider
// shows one slide at a time at every viewport.

import { test, expect } from '@playwright/test';

import {
  M1_ACCEPTANCE_VIEWPORTS,
  listM1BundledPages,
  loadM1BundledPreview,
  startM1PreviewServer
} from '../m1-acceptance/fixtures.mjs';

for (const viewport of M1_ACCEPTANCE_VIEWPORTS) {
  test(`WS35: one Menu button pattern and single-slide slider at ${viewport.width}px`, async ({ browser }, testInfo) => {
    testInfo.setTimeout(180_000);
    const preview = loadM1BundledPreview();
    const pages = listM1BundledPages(preview);
    const server = await startM1PreviewServer(preview);
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    try {
      for (const entry of pages) {
        const page = await context.newPage();
        try {
          const response = await page.goto(server.baseUrl + entry.servedPath, { waitUntil: 'load' });
          expect(response?.status(), entry.sampleId + ':' + entry.pageId).toBe(200);
          const summary = page.locator('header nav details summary');
          const details = page.locator('header nav details');
          const actions = page.locator('header nav .lo-actions');
          await expect(details).toHaveCount(1);
          await expect(summary).toHaveText('Menu');
          if (viewport.width < 720) {
            await expect(summary).toBeVisible();
            await expect(actions).toBeHidden();
            expect(await details.evaluate(el => el.open)).toBe(false);
            await summary.click();
            expect(await details.evaluate(el => el.open)).toBe(true);
            await expect(page.locator('header nav details a').first()).toBeVisible();
            const overflows = await page.evaluate(() =>
              document.documentElement.scrollWidth > document.documentElement.clientWidth);
            expect(overflows, entry.sampleId + ':' + entry.pageId + ' overflows with Menu open').toBe(false);
          } else {
            await expect(summary).toBeHidden();
            await expect(actions).toBeVisible();
            await expect(actions.locator('a').first()).toBeVisible();
          }
          if (entry.sampleId === 'industry-wellness-creator' && entry.pageId === 'index') {
            const slider = await page.evaluate(() => {
              const grid = document.querySelector('main .lo-hero .lo-grid');
              if (!grid) return null;
              const gridRect = grid.getBoundingClientRect();
              const cards = [...grid.children];
              const visible = cards.filter(card => {
                const rect = card.getBoundingClientRect();
                return rect.right > gridRect.left + 1 && rect.left < gridRect.right - 1;
              }).length;
              return {
                gridWidth: grid.clientWidth,
                scrollWidth: grid.scrollWidth,
                columns: getComputedStyle(grid).gridAutoColumns,
                cardWidths: cards.map(card => card.getBoundingClientRect().width),
                snapAlign: cards.map(card => getComputedStyle(card).scrollSnapAlign),
                visible
              };
            });
            expect(slider).not.toBeNull();
            expect(slider.cardWidths.length).toBeGreaterThanOrEqual(2);
            for (const width of slider.cardWidths) {
              expect(Math.abs(width - slider.gridWidth)).toBeLessThanOrEqual(1);
            }
            expect(slider.scrollWidth).toBeGreaterThan(slider.gridWidth);
            expect(slider.visible).toBe(1);
            expect(slider.snapAlign.every(value => value === 'start')).toBe(true);
            if (viewport.width === 1440) {
              const screenshot = await page.screenshot({ fullPage: true });
              await testInfo.attach('ws35-slider-1440px', { body: screenshot, contentType: 'image/png' });
            }
          }
        } finally {
          await page.close();
        }
      }
    } finally {
      await context.close();
      await server.close();
    }
  });
}
