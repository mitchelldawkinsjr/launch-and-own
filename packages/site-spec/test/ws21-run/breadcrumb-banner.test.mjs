// F-001 regression: a breadcrumb banner on a detail route must not drop the collection parent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { composeWs19Site } from '../../src/ws19-multi/index.mjs';

const multi = JSON.parse(readFileSync(
  new URL('../../src/ws19-multi/fixtures/multi-page-fieldnote.json', import.meta.url), 'utf8'));

test('a breadcrumb banner on a detail template keeps one trail with the full route hierarchy', () => {
  const input = structuredClone(multi);
  const banner = input.pages.blog.sections.find(s => s.module === 'page-introduction.breadcrumb-banner');
  for (const type of ['service-detail', 'article-detail']) {
    input.pages[type].sections.push({ ...banner, key: 'banner' }, { ...banner, key: 'banner-again' });
  }
  const bundle = composeWs19Site(input, { scopeKey: 'site:ws21-test', origin: 'https://cedar-lane.example' });
  const details = bundle.renderResult.pages.filter(p => /^\/(services|blog)\/[^/]+\/$/.test(p.urlPath));
  assert.equal(details.length, 4);
  for (const page of details) {
    const navs = [...page.html.matchAll(/<nav\b[^>]*aria-label="Breadcrumb"[^>]*>([\s\S]*?)<\/nav>/g)];
    assert.equal(navs.length, 1, page.urlPath);
    const trail = bundle.breadcrumbs[page.pageId];
    assert.equal(trail.length, 3);
    const hrefs = [...navs[0][1].matchAll(/href="([^"]*)"/g)].map(match => match[1]);
    assert.deepEqual(hrefs, trail.slice(0, -1).map(item => item.href), page.urlPath);
    assert.equal(navs[0][1].match(/aria-current="page">([^<]*)</)[1], trail.at(-1).label);
  }
});
