// WS29 real-browser keyboard and layout checks over the generated WS18/WS19
// pages. No side effects and no Playwright import: the caller passes a browser.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws18 from '../../src/ws18-industry/index.mjs';
import * as ws19 from '../../src/ws19-multi/index.mjs';
import {
  WS29_REPEATED_PRESET,
  WS29_ROUTE_FIXTURES,
  WS29_VERTICAL_PRESETS
} from '../../src/ws29-integration/index.js';
import { buildRepeatedPresetSpec } from '../../src/ws29-integration/runner.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const readJson = path => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));

export const WS29_BROWSER_VIEWPORTS = Object.freeze([
  Object.freeze({ width: 375, height: 800 }),
  Object.freeze({ width: 1440, height: 1000 })
]);

export function buildWs29Pages() {
  const pages = [];
  const collect = (id, responsiveNav, bundle) => {
    const css = bundle.files.find(file => file.localPath === 'site.css').content;
    for (const page of bundle.renderResult.pages) {
      pages.push({ label: id + ':' + page.path, html: page.html, css, responsiveNav });
    }
  };
  for (const preset of [...WS29_VERTICAL_PRESETS, WS29_REPEATED_PRESET]) {
    const meta = ws18.WS18_INDUSTRY_PRESETS.find(entry => entry.id === (preset.baseId ?? preset.id));
    const base = readJson(preset.fixture);
    const spec = preset.baseId ? buildRepeatedPresetSpec(base) : base;
    collect(preset.id, preset.responsiveNav === true, ws18.composeWs18Site(spec, {
      scopeKey: preset.baseId ? 'site:ws29-nonprofit-repeated' : meta.scopeKey,
      origin: meta.origin
    }));
  }
  for (const fixture of WS29_ROUTE_FIXTURES) {
    collect(fixture.id, fixture.responsiveNav, ws19.composeWs19Site(readJson(fixture.fixture), {
      scopeKey: 'site:ws29-' + fixture.id
    }));
  }
  return pages;
}

const overflows = page => page.evaluate(() =>
  document.documentElement.scrollWidth > document.documentElement.clientWidth);

// Presses Tab until the focused element satisfies `selector`; false if never.
async function tabTo(page, selector, limit = 40) {
  for (let step = 0; step < limit; step += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(sel => Boolean(document.activeElement?.matches(sel)), selector)) return true;
  }
  return false;
}

// Returns the failure codes for one page at one viewport.
export async function checkPageInBrowser(browser, { html, css, responsiveNav }, viewport) {
  // The negative control injects an inline style that the page CSP would block.
  // CSP stays enforced in the WS21, M1, WS34 and WS35 browser checks.
  const context = await browser.newContext({ viewport, bypassCSP: true });
  try {
    const page = await context.newPage();
    await page.route('**/*', route => route.fulfill(new URL(route.request().url()).pathname.endsWith('/site.css')
      ? { contentType: 'text/css; charset=utf-8', body: css }
      : { contentType: 'text/html; charset=utf-8', body: html }));
    const load = () => page.goto('http://ws29.test/');
    const failures = [];
    await load();
    if (!await page.evaluate(() => [...document.styleSheets].some(sheet => sheet.href?.endsWith('/site.css') && sheet.cssRules.length > 0))) {
      failures.push('stylesheet_not_loaded');
    }
    if (await overflows(page)) failures.push('horizontal_overflow');

    await page.keyboard.press('Tab');
    // The skip link slides into view on focus, so wait out its transition.
    const onSkip = await page.evaluate(() => document.activeElement.matches('a.lo-skip[href="#main"]')) &&
      await page.waitForFunction(() => document.activeElement.getBoundingClientRect().top >= 0, null,
        { timeout: 2000 }).then(() => true, () => false);
    if (!onSkip) {
      failures.push('skip_link_not_first_tab_stop');
    } else {
      await page.keyboard.press('Enter');
      const arrived = await page.evaluate(() => location.hash === '#main' &&
        document.querySelector('main#main').getBoundingClientRect().top < innerHeight);
      // The next Tab must continue from main, not fall back into the header.
      await page.keyboard.press('Tab');
      const pastHeader = await page.evaluate(() => {
        const main = document.querySelector('main#main');
        const active = document.activeElement;
        return active === document.body || main.contains(active) ||
          Boolean(main.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      if (!arrived || !pastHeader) failures.push('skip_link_destination_wrong');
    }

    await load();
    if (responsiveNav && viewport.width < 720) {
      const menu = 'header nav summary';
      if (!await tabTo(page, menu) ||
        (await page.evaluate(() => document.activeElement.textContent.trim())) !== 'Menu') {
        failures.push('menu_not_tab_reachable');
      } else {
        const isOpen = () => page.evaluate(() => document.activeElement.parentElement.open);
        await page.keyboard.press('Enter');
        const opened = await isOpen();
        if (await overflows(page)) failures.push('horizontal_overflow_menu_open');
        await page.keyboard.press('Enter');
        const closed = !await isOpen();
        await page.keyboard.press('Enter');
        if (!opened || !closed) failures.push('menu_enter_does_not_toggle');
        else if (!await tabTo(page, 'header nav details a[href]', 1)) failures.push('menu_links_not_tab_reachable');
      }
    } else if (!await tabTo(page, 'header nav a[href]')) {
      failures.push('nav_links_not_tab_reachable');
    }
    return failures;
  } finally {
    await context.close();
  }
}
