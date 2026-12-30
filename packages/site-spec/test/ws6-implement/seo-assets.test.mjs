// WS6 SEO/canonical/sitemap and local responsive asset tests (hub #313, work
// thread #332). Proves strict origin handling, title/description metadata,
// canonical sitemap/robots files only with an explicit origin, CSS-only local
// responsive frames, and that basic composition never needs the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws6 from '../../src/ws6-implement/index.mjs';
import { ASSET_RULES } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/ws2-define', name), 'utf8'));
const fieldnote = fixture('site-spec-v2.fieldnote.json');
const signal = fixture('site-spec-v2.signal.json');

test('page metadata derives bounded safe titles, descriptions and headings', () => {
  const validation = ws6.validateForComposition(fieldnote, { scopeKey: 'site:alder-rye' }).validation;
  const normalized = validation.normalized;
  const index = ws6.buildPageMetadata(normalized, 'index');
  assert.equal(index.title, 'Alder & Rye | Slow meals, baked in the neighborhood');
  assert.match(index.description, /^Alder & Rye is a fictional neighborhood bakery/);
  assert.equal(index.heading, 'Slow meals, baked in the neighborhood');
  const about = ws6.buildPageMetadata(normalized, 'about');
  assert.equal(about.title, 'Alder & Rye | About');
  assert.equal(about.heading, 'About');
  const services = ws6.buildPageMetadata(normalized, 'services');
  assert.equal(services.title, 'Alder & Rye | Services');
  assert.match(services.description, /^Services from Alder & Rye: Morning pastries, Seasonal loaves, Catering boxes$/);
  const contact = ws6.buildPageMetadata(normalized, 'contact');
  assert.equal(contact.title, 'Alder & Rye | Contact');
  assert.equal(contact.description, 'Contact Alder & Rye at hello@alder-rye.example.');

  const longNormalized = {
    ...normalized,
    name: 'N'.repeat(80),
    tagline: 'T'.repeat(140),
    about: 'A'.repeat(650),
    services: ['S'.repeat(85)],
    contactEmail: ''
  };
  for (const page of ['index', 'about', 'services', 'contact']) {
    const meta = ws6.buildPageMetadata(longNormalized, page);
    assert.ok(Array.from(meta.title).length <= 120, page + ' title bounded');
    assert.ok(Array.from(meta.description).length <= 200, page + ' description bounded');
    assert.ok(meta.title.length > 0 && meta.description.length > 0);
  }
  assert.equal(ws6.buildPageMetadata(longNormalized, 'contact').description,
    'Contact ' + 'N'.repeat(80) + '.');
  assert.throws(() => ws6.buildPageMetadata(normalized, 'missing'), /Unknown page/);
});

test('canonical origin validation accepts only explicit strict https DNS origins', () => {
  assert.equal(ws6.normalizeCanonicalOrigin(undefined).value, null);
  assert.equal(ws6.normalizeCanonicalOrigin(null).value, null);
  assert.equal(ws6.normalizeCanonicalOrigin('').value, null);
  const accepted = ws6.normalizeCanonicalOrigin('https://alder-rye.example');
  assert.equal(accepted.ok, true);
  assert.equal(accepted.value, 'https://alder-rye.example');
  assert.equal(ws6.normalizeCanonicalOrigin('https://alder-rye.example/').value, 'https://alder-rye.example');
  assert.equal(ws6.normalizeCanonicalOrigin('https://shop.sub.example.com').value, 'https://shop.sub.example.com');

  const refused = [
    'http://alder-rye.example',
    'https://localhost',
    'https://alder.local',
    'https://alder.internal',
    'https://alder.test',
    'https://alder.invalid',
    'https://127.0.0.1',
    'https://192.168.1.10',
    'https://user:pass@alder-rye.example',
    'https://alder-rye.example:443',
    'https://alder-rye.example/about/',
    'https://alder-rye.example?x=1',
    'https://alder-rye.example#frag',
    'https://ALDER-RYE.example',
    'https://-bad.example',
    'https://bad-.example',
    'https://singlelabel',
    'https://alder-rye.123',
    'https://alder rye.example',
    'HTTPS://alder-rye.example',
    'https://alder-rye.example\\evil',
    42
  ];
  for (const origin of refused) {
    const result = ws6.normalizeCanonicalOrigin(origin);
    assert.equal(result.ok, false, String(origin));
    assert.equal(result.errors[0].code, 'invalid_canonical_origin');
    assert.ok(!result.errors[0].message.includes(String(origin)) || String(origin).length === 0 || !String(origin).includes('@'));
  }
});

test('without an origin only title/description SEO is emitted and no sitemap or robots are invented', () => {
  const bundle = ws6.composeSite(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(bundle.seo.origin, null);
  assert.equal(bundle.seo.sitemap, null);
  assert.equal(bundle.seo.robots, null);
  assert.deepEqual(bundle.seo.files, []);
  assert.equal(bundle.seo.canonicalLinkEmitted, false);
  assert.equal(bundle.seo.pages.length, 1);
  assert.equal(bundle.seo.pages[0].canonicalUrl, null);
  assert.match(bundle.seo.notice, /No canonical origin supplied/);
  assert.ok(!bundle.files.some(file => file.localPath === 'sitemap.xml' || file.localPath === 'robots.txt'));
  assert.equal(bundle.files.length, 1);

  const html = bundle.renderResult.pages[0].html;
  assert.ok(html.includes('<title>Alder &amp; Rye | Slow meals, baked in the neighborhood</title>'));
  assert.ok(html.includes('<meta name="description"'));
  assert.ok(!html.includes('rel="canonical"'));
  assert.ok(!html.includes('sitemap.xml'));
});

test('explicit origin emits canonical sitemap/robots for every emitted route deterministically', () => {
  const origin = 'https://northline.example';
  const bundle = ws6.composeSite(signal, { scopeKey: 'site:northline', origin });
  assert.equal(bundle.seo.origin, origin);
  assert.equal(bundle.seo.canonicalLinkEmitted, false);
  assert.deepEqual(
    bundle.seo.pages.map(page => page.canonicalUrl),
    [
      'https://northline.example/',
      'https://northline.example/about/',
      'https://northline.example/services/',
      'https://northline.example/contact/'
    ]
  );
  for (const page of bundle.seo.pages) {
    assert.ok(page.title.length > 0);
    assert.ok(page.description.length > 0);
  }
  const sitemapFile = bundle.files.find(file => file.localPath === 'sitemap.xml');
  const robotsFile = bundle.files.find(file => file.localPath === 'robots.txt');
  assert.ok(sitemapFile);
  assert.ok(robotsFile);
  assert.equal(sitemapFile.path, 'public/sitemap.xml');
  assert.equal(robotsFile.path, 'public/robots.txt');
  assert.equal(sitemapFile.sha256, bundle.seo.sitemap.sha256);
  assert.equal(robotsFile.sha256, bundle.seo.robots.sha256);
  assert.match(sitemapFile.content, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.equal((sitemapFile.content.match(/<loc>/g) || []).length, 4);
  for (const page of bundle.seo.pages) {
    assert.ok(sitemapFile.content.includes('<loc>' + page.canonicalUrl + '</loc>'));
  }
  assert.equal(robotsFile.content, 'User-agent: *\nAllow: /\nSitemap: https://northline.example/sitemap.xml\n');
  assert.equal((sitemapFile.content.match(/<loc>https:\/\/northline\.example\//g) || []).length, 4);
  assert.ok(!sitemapFile.content.includes('scopeKey'));
  assert.ok(bundle.exportManifest.pages.every(page => page.path.endsWith('.html')));
  for (const page of bundle.renderResult.pages) {
    assert.ok(!page.html.includes('rel="canonical"'));
    assert.ok(!page.html.includes('<link'));
  }

  const single = ws6.composeSite(fieldnote, { scopeKey: 'site:alder-rye', origin: 'https://alder-rye.example/' });
  assert.equal(single.seo.origin, 'https://alder-rye.example');
  assert.deepEqual(single.seo.pages.map(page => page.canonicalUrl), ['https://alder-rye.example/']);
  assert.equal(single.seo.files.length, 2);

  assert.equal(
    ws6.buildSitemapXml([{ canonicalUrl: 'https://example.com/?a=1&b=2' }]).includes('https://example.com/?a=1&amp;b=2'),
    true
  );
  assert.throws(
    () => ws6.buildSeo(signal, ws6.validateForComposition(signal, { scopeKey: 'site:northline' }).validation, { origin: 'http://northline.example' }),
    error => error.code === 'invalid_canonical_origin'
  );
});

test('local responsive assets are CSS-only inline frames with no remote or file dependencies', () => {
  assert.equal(ASSET_RULES.enabled, false);
  const field = ws6.composeSite(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(field.localAssets.schema, ws6.LOCAL_RESPONSIVE_ASSETS_SCHEMA);
  assert.equal(field.localAssets.version, ws6.LOCAL_RESPONSIVE_ASSETS_VERSION);
  assert.equal(field.localAssets.count, 1);
  assert.equal(field.localAssets.items.length, 1);
  const item = field.localAssets.items[0];
  assert.equal(item.schema, ws6.LOCAL_RESPONSIVE_ASSET_SCHEMA);
  assert.equal(item.kind, 'css-only-responsive-frame');
  assert.equal(item.page, 'index');
  assert.equal(item.remote, false);
  assert.equal(item.src, null);
  assert.equal(item.file, null);
  assert.equal(item.networkRequired, false);
  assert.equal(item.responsive.breakpoints.narrowMaxPx, 640);
  assert.equal(item.responsive.breakpoints.mediumMinPx, 720);
  assert.equal(item.responsive.breakpoints.wideMinPx, 1024);
  assert.equal(item.responsive.aspectRatio.base, '4 / 3');
  assert.equal(item.responsive.aspectRatio.medium, '16 / 9');

  assert.equal(field.localAssets.contract.externalRequests.length, 0);
  assert.equal(field.localAssets.contract.fileAssets.length, 0);
  assert.equal(field.localAssets.contract.assetPipeline, 'disabled-pending-asset-contract');
  assert.equal(field.localAssets.contract.breakpoints.wideMinPx, 1024);

  const multi = ws6.composeSite(signal, { scopeKey: 'site:northline' });
  assert.equal(multi.localAssets.count, 2);
  assert.deepEqual(multi.localAssets.items.map(entry => entry.page), ['index', 'about']);
  assert.ok(multi.localAssets.items.every(entry => entry.kind === 'css-only-responsive-frame' && !entry.remote));

  const html = field.renderResult.pages[0].html;
  const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.match(css, /@media \(min-width: 720px\)/);
  assert.match(css, /@media \(min-width: 1024px\)/);
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /aspect-ratio: 16 \/ 9/);
  assert.match(css, /aspect-ratio: 4 \/ 3/);
  assert.doesNotMatch(css, /url\s*\(|@import|@font-face/i);
  assert.doesNotMatch(html, /<img\b|<picture\b|<source\b|<link\b/i);
  assert.doesNotMatch(html, /\bsrc="http/i);
  assert.match(html, /role="region" aria-label="Local responsive visual panel for Alder &amp; Rye"/);

  const catalog = ws6.buildCatalog();
  assert.equal(catalog.assets.enabled, false);
  assert.equal(catalog.assets.pipeline, 'disabled-pending-asset-contract');
  assert.equal(catalog.assets.localResponsive.assetPipeline, 'disabled-pending-asset-contract');
});

test('composition and SEO generation never call fetch or require the network and leak no scopeKey', () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => { fetchCalls += 1; throw new Error('network must not be used'); };
  try {
    const scopeKey = 'site:alpha-scope-marker';
    const bundle = ws6.composeSite(signal, {
      scopeKey,
      origin: 'https://northline.example'
    });
    assert.equal(fetchCalls, 0);
    const serialized = JSON.stringify(bundle);
    assert.ok(!serialized.includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.seo).includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.localAssets).includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.exportManifest).includes(scopeKey));
    for (const file of bundle.files) {
      assert.ok(!file.content.includes(scopeKey), file.path + ' must not contain scopeKey');
    }
    const again = ws6.composeSite(signal, { scopeKey, origin: 'https://northline.example' });
    assert.equal(JSON.stringify(again), serialized);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
