// Unskipped regressions for the browser evaluators behind AC-001 (hub #433).
// Runs in the browser workflow through `npm run test:browser`.
import { test, expect } from '@playwright/test';

import {
  M1_ACCEPTANCE_VIEWPORTS,
  M1_ALIGNMENT_EVALUATOR,
  M1_ENGINE_WORDING_PATTERNS,
  M1_RENDERED_WORDING_EVALUATOR
} from './fixtures.mjs';

const shell = body => '<!doctype html><style>body{margin:0}main{margin:0 auto;max-width:900px}' +
  '.lo-section{padding:16px}.box{height:40px}</style><main id="main">' + body + '</main>';
const section = (id, body) => '<section class="lo-section" id="' + id + '">' + body + '</section>';

for (const viewport of M1_ACCEPTANCE_VIEWPORTS) {
  test(`AC-001 evaluator: wrapped or unmeasurable sections are not skipped at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const measure = async second => {
      await page.setContent(shell(section('first', '<div class="box">a</div>') + second));
      return page.evaluate(M1_ALIGNMENT_EVALUATOR);
    };
    const wrapped = inner => section('second', '<div style="display:contents">' + inner + '</div>');

    expect((await measure(wrapped('<div class="box">b</div>'))).ok).toBe(true);

    const offset = await measure(wrapped('<div class="box" style="margin:0 20px">b</div>'));
    expect(offset.ok).toBe(false);
    expect(offset.sectionCount).toBe(2);
    expect(offset.misalignedSections).toEqual(['second']);

    const empty = await measure(section('second', ''));
    expect(empty.failures).toContain('section_unmeasurable');
    expect(empty.misalignedSections).toEqual(['second']);

    const hidden = await measure('<section class="lo-section" style="display:none"></section>');
    expect(hidden.ok).toBe(true);
    expect(hidden.sectionCount).toBe(1);
  });
}

test('AC-001 evaluator: rendered wording flags engine phrases, not customer copy', async ({ page }) => {
  const find = async body => {
    await page.setContent(shell(body));
    return page.evaluate(M1_RENDERED_WORDING_EVALUATOR, M1_ENGINE_WORDING_PATTERNS);
  };
  for (const probe of [
    '<p>Shown to illustrate static progress cards.</p>',
    '<p>Steps that illustrate the alternating feature rows.</p>',
    '<div aria-label="Service visual for Gutter clearing"></div>',
    '<div aria-label="Editorial visual rail for Copper Latch"></div>',
    '<div role="region"><span class="lo-eyebrow">Service</span></div>'
  ]) {
    expect((await find(probe)).length, probe).toBeGreaterThan(0);
  }
  expect(await find('<p>Service</p><div aria-label="Our service visual for menus">We print progress cards.</div>')).toEqual([]);
});
