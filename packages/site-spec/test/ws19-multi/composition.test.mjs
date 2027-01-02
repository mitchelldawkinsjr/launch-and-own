// WS19 deterministic composition, reuse, collection routes, SEO, exact
// preview, contact form and refusal-path tests (M4 hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws19 from '../../src/ws19-multi/index.mjs';
import { validateRenderedHtml } from '../../../../src/ws3-define/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, '../../src/ws19-multi/fixtures');
const fixture = name => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const multi = fixture('multi-page-fieldnote.json');
const single = fixture('single-page-signal.json');
const SCOPE = 'site:ws19-test';
const ORIGIN = 'https://cedar-lane.example';
const FORM = Object.freeze({
  workerUrl: 'https://demo-form.acct.workers.dev',
  sitekey: 'sitekey-12345678'
});

function pageFor(bundle, path) {
  return bundle.renderResult.pages.find(page => page.path === path);
}

function hrefsIn(html) {
  return [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(match => match[1]);
}

function assertSafeComposedHtml(html, path) {
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]+">/);
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1, path + ' must have exactly one h1');
  assert.equal((html.match(/<main\b/g) ?? []).length, 1);
  assert.equal((html.match(/<header\b/g) ?? []).length, 1);
  assert.equal((html.match(/<footer\b/g) ?? []).length, 1);
  assert.match(html, /href="#main"/);
  const markup = html.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  const scopeIds = [...markup.matchAll(/data-lo-scope="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(scopeIds).size, scopeIds.length, path + ' scope ids must be unique');
  assert.ok(scopeIds.every(id => /^lo-[a-f0-9]{12}$/.test(id)));
}

test('multi-page composition emits all seven page types with collection routes, breadcrumbs and SEO', () => {
  const bundle = ws19.composeWs19Site(multi, { scopeKey: SCOPE, origin: ORIGIN });
  assert.equal(bundle.ok, true);
  assert.equal(bundle.schema, ws19.WS19_COMPOSITION_SCHEMA);
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.renderResult.pages.length, 9);
  assert.deepEqual(bundle.renderResult.pages.map(page => page.urlPath), [
    '/',
    '/about/',
    '/services/',
    '/services/workshops/',
    '/services/custom-print/',
    '/contact/',
    '/blog/',
    '/blog/paper-notes/',
    '/blog/studio-rhythm/'
  ]);
  for (const page of bundle.renderResult.pages) {
    assertSafeComposedHtml(page.html, page.path);
    const mapped = page.html.replace(/(<a\b[^>]*\bhref=")(\/[^"]*)(")/g, '$1/$3');
    const check = validateRenderedHtml(mapped, { requireCsp: true, maxBytes: 32768 });
    assert.equal(check.ok, true, page.path + ' invalid: ' + JSON.stringify(check.errors.slice(0, 3)));
  }

  const byUrl = url => bundle.renderResult.pages.find(page => page.urlPath === url);
  assert.equal(byUrl('/').html.includes('aria-label="Breadcrumb"'), false);
  for (const url of ['/about/', '/services/', '/contact/', '/blog/']) {
    const html = byUrl(url).html;
    assert.match(html, /aria-label="Breadcrumb"/);
    assert.match(html, /<li><a href="\/">Home<\/a><\/li>/);
    assert.match(html, /<span aria-current="page">/);
  }
  const detailHtml = byUrl('/services/workshops/').html;
  assert.match(detailHtml, /<li><a href="\/">Home<\/a><\/li><li><a href="\/services\/">Services<\/a><\/li><li><span aria-current="page">Printmaking workshops<\/span><\/li>/);
  assert.match(detailHtml, /<h1 class="lo-heading">Printmaking workshops<\/h1>/);
  const articleHtml = byUrl('/blog/paper-notes/').html;
  assert.match(articleHtml, /<li><a href="\/">Home<\/a><\/li><li><a href="\/blog\/">Studio journal<\/a><\/li><li><span aria-current="page">Notes on choosing paper<\/span><\/li>/);
  assert.match(articleHtml, /<h1 class="lo-heading">Notes on choosing paper<\/h1>/);

  // Generated collection links point at the emitted collection detail routes.
  assert.ok(hrefsIn(byUrl('/services/').html).includes('/services/workshops/'));
  assert.ok(hrefsIn(byUrl('/services/').html).includes('/services/custom-print/'));
  assert.ok(hrefsIn(byUrl('/blog/').html).includes('/blog/paper-notes/'));
  assert.ok(hrefsIn(byUrl('/blog/').html).includes('/blog/studio-rhythm/'));
  assert.ok(hrefsIn(byUrl('/blog/').html).includes('/contact/'));

  // All generated links are emitted routes/aliases, valid local anchors or mailto.
  const emitted = new Set(bundle.routes.flatMap(route => [route.urlPath, ...route.urlAliases]));
  for (const page of bundle.renderResult.pages) {
    const ids = new Set([...page.html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
    for (const href of hrefsIn(page.html)) {
      if (href.startsWith('mailto:')) {
        assert.equal(href, 'mailto:hello@cedar-lane.example');
      } else if (href.startsWith('#')) {
        assert.ok(ids.has(href.slice(1)), page.path + ' missing anchor target ' + href);
      } else {
        assert.ok(emitted.has(href), page.path + ' link is not an emitted route: ' + href);
      }
    }
  }

  // SEO / canonical / sitemap only with explicit origin.
  assert.equal(bundle.seo.origin, ORIGIN);
  assert.equal(bundle.seo.pages.length, 9);
  assert.ok(bundle.seo.pages.every(entry => entry.canonicalUrl.startsWith(ORIGIN + '/')));
  assert.equal(bundle.seo.pages.find(entry => entry.urlPath === '/services/workshops/').canonicalUrl, ORIGIN + '/services/workshops/');
  const sitemap = bundle.seo.files.find(file => file.kind === 'seo-sitemap');
  const robots = bundle.seo.files.find(file => file.kind === 'seo-robots');
  assert.ok(sitemap && robots);
  for (const route of bundle.routes) {
    assert.ok(sitemap.content.includes('<loc>' + ORIGIN + route.urlPath + '</loc>'), 'sitemap missing ' + route.urlPath);
  }
  assert.match(robots.content, /Sitemap: https:\/\/cedar-lane\.example\/sitemap\.xml/);
  assert.equal(bundle.files.length, 12);
  assert.equal(bundle.exportManifest.pageCount, 9);
  assert.equal(ws19.validateWs19ExportManifest(bundle.exportManifest, {
    pages: bundle.renderResult.pages,
    model: ws19.validateWs19Spec(multi).normalized
  }).ok, true);

  // No scopeKey leak anywhere in serialized output.
  assert.equal(JSON.stringify(bundle.files).includes(SCOPE), false);
  assert.equal(JSON.stringify(bundle.exportManifest).includes(SCOPE), false);
  assert.equal(JSON.stringify(bundle.preview).includes(SCOPE), false);

  // Without an origin no canonical URL, sitemap or robots file is emitted.
  const noOrigin = ws19.composeWs19Site(multi, { scopeKey: SCOPE });
  assert.equal(noOrigin.seo.origin, null);
  assert.ok(noOrigin.seo.pages.every(entry => entry.canonicalUrl === null));
  assert.equal(noOrigin.seo.sitemap, null);
  assert.equal(noOrigin.seo.robots, null);
  assert.equal(noOrigin.files.some(file => file.kind === 'seo-sitemap' || file.kind === 'seo-robots'), false);
});

test('modules are reused across pages and twice on one page with unique derived instance anchors', () => {
  const bundle = ws19.composeWs19Site(multi, { scopeKey: SCOPE });
  assert.deepEqual(bundle.summary.repeatedModulesOnPage, [
    { moduleId: 'faq.accordion', pageId: 'home', count: 2 }
  ]);
  const homeAnchors = bundle.anchors.home;
  const faqAnchors = homeAnchors.filter(anchor => anchor.moduleId === 'faq.accordion');
  assert.equal(faqAnchors.length, 2);
  assert.notEqual(faqAnchors[0].instanceId, faqAnchors[1].instanceId);
  assert.deepEqual(faqAnchors.map(anchor => anchor.key), ['faq-visiting', 'faq-access']);
  const homeHtml = pageFor(bundle, 'public/index.html').html;
  for (const anchor of faqAnchors) {
    assert.ok(homeHtml.includes('id="' + anchor.instanceId + '"'));
    assert.ok(homeHtml.includes('data-lo-scope="' + anchor.instanceId + '"'));
  }
  assert.ok(homeHtml.includes('Visiting questions'));
  assert.ok(homeHtml.includes('Access questions'));

  // Same module across pages: page-introduction.breadcrumb-banner appears on 4 pages.
  const banner = bundle.summary.repeatedModulesAcrossPages.find(entry => entry.moduleId === 'page-introduction.breadcrumb-banner');
  assert.equal(banner.pageCount, 4);
  const bannerIds = ['public/about/index.html', 'public/services/index.html', 'public/contact/index.html', 'public/blog/index.html']
    .map(path => bundle.anchors[bundle.renderResult.pages.find(page => page.path === path).pageId]
      .find(anchor => anchor.moduleId === 'page-introduction.breadcrumb-banner').instanceId);
  assert.equal(new Set(bannerIds).size, 4);

  // Reused cta.split on home + every service detail template with distinct ids.
  const ctaIds = bundle.renderResult.pages
    .filter(page => page.pageType === 'home' || page.pageType === 'service-detail')
    .map(page => bundle.anchors[page.pageId].find(anchor => anchor.moduleId === 'cta.split').instanceId);
  assert.equal(ctaIds.length, 3);
  assert.equal(new Set(ctaIds).size, 3);
  for (const page of bundle.renderResult.pages) {
    for (const anchor of bundle.anchors[page.pageId]) {
      assert.ok(page.html.includes('id="' + anchor.instanceId + '"'), page.path + ' missing anchor ' + anchor.id);
    }
  }
});

test('sections are opt-in: omitted sections render nothing and empty pages keep one shell heading', () => {
  const reduced = clone(multi);
  reduced.pages.home.sections = [{ key: 'welcome', module: 'hero.split' }];
  reduced.pages.about.sections = [];
  const bundle = ws19.composeWs19Site(reduced, { scopeKey: 'site:ws19-optin' });
  const home = pageFor(bundle, 'public/index.html');
  assert.equal(home.html.includes('Visiting questions'), false);
  assert.equal(home.html.includes('Access questions'), false);
  assert.equal(home.html.includes('Ask about this service'), false);
  assert.equal(bundle.anchors.home.length, 1);
  assert.deepEqual(bundle.breadcrumbs.home, []);
  const about = pageFor(bundle, 'public/about/index.html');
  assertSafeComposedHtml(about.html, about.path);
  assert.ok(about.html.includes('<h1 class="lo-heading">About the studio</h1>'));
  assert.equal(bundle.anchors.about.length, 0);
  assert.equal(bundle.routes.length, 9);
});

test('single-page composition emits only home, internal anchors resolve, and collection entries stay unlinked', () => {
  const bundle = ws19.composeWs19Site(single, { scopeKey: 'site:ws19-single' });
  assert.equal(bundle.mode, 'single-page');
  assert.deepEqual(bundle.routes.map(route => route.urlPath), ['/']);
  assert.equal(bundle.renderResult.pages.length, 1);
  assert.deepEqual(bundle.files.map(file => file.kind), ['page', 'stylesheet']);
  const page = bundle.renderResult.pages[0];
  assertSafeComposedHtml(page.html, page.path);
  assert.equal(page.html.includes('aria-label="Breadcrumb"'), false);
  const anchors = bundle.anchors.home;
  assert.equal(anchors.length, 7);
  const byFamily = family => anchors.find(anchor => anchor.family === family);
  for (const family of ['about', 'services', 'contact']) {
    const anchor = byFamily(family);
    assert.ok(anchor);
    assert.ok(hrefsIn(page.html).includes(anchor.href), 'single-page nav should link ' + family + ' anchor');
    assert.ok(page.html.includes('id="' + anchor.instanceId + '"'));
  }
  // Collection-index renders entries without detail links on a one-page layout.
  assert.equal(page.html.includes('/services/repairs/'), false);
  assert.equal(page.html.includes('/services/fabrication/'), false);
  assert.ok(page.html.includes('Fictional repairs'));
  assert.ok(page.html.includes('Fictional fabrication'));
  for (const href of hrefsIn(page.html)) {
    if (!href.startsWith('#') && !href.startsWith('mailto:')) assert.equal(href, '/');
  }
});

test('links are generated from the route plan and there are no hardcoded demo links', () => {
  for (const name of ['multi-page-fieldnote.json', 'single-page-signal.json']) {
    const raw = readFileSync(join(FIXTURES, name), 'utf8');
    assert.equal(/"href"\s*:/.test(raw), false, name + ' must not hardcode hrefs');
  }
  const sourceFiles = ['renderers.mjs', 'compose.mjs', 'seo.mjs'];
  for (const file of sourceFiles) {
    const source = readFileSync(resolve(HERE, '../../src/ws19-multi', file), 'utf8');
    assert.equal(source.includes('/services/workshops/'), false);
    assert.equal(source.includes('/blog/paper-notes/'), false);
  }
  const mutated = clone(multi);
  mutated.collections.services[0].slug = 'studio-lab';
  const bundle = ws19.composeWs19Site(mutated, { scopeKey: SCOPE, origin: ORIGIN });
  const allHtml = bundle.renderResult.pages.map(page => page.html).join('\n');
  assert.ok(allHtml.includes('/services/studio-lab/'));
  assert.equal(allHtml.includes('/services/workshops/'), false);
  assert.ok(bundle.seo.files.find(file => file.kind === 'seo-sitemap').content.includes(ORIGIN + '/services/studio-lab/'));
  assert.equal(bundle.seo.files.find(file => file.kind === 'seo-sitemap').content.includes('/services/workshops/'), false);
});

test('composition is deterministic, scope-sensitive and refuses bad options/inputs without echoing secrets', () => {
  const a = ws19.composeWs19Site(multi, { scopeKey: SCOPE, origin: ORIGIN });
  const b = ws19.composeWs19Site(multi, { scopeKey: SCOPE, origin: ORIGIN });
  assert.equal(a.summary.approvalDigest, b.summary.approvalDigest);
  assert.equal(a.summary.previewDigest, b.summary.previewDigest);
  assert.deepEqual(a.files.map(file => [file.path, file.sha256, file.content]), b.files.map(file => [file.path, file.sha256, file.content]));
  const otherScope = ws19.composeWs19Site(multi, { scopeKey: 'site:ws19-other', origin: ORIGIN });
  assert.notEqual(a.summary.approvalDigest, otherScope.summary.approvalDigest);
  assert.notEqual(a.anchors.home[0].instanceId, otherScope.anchors.home[0].instanceId);

  const noScope = ws19.validateWs19ForComposition(multi, {});
  assert.equal(noScope.ok, false);
  assert.ok(noScope.errors.some(entry => entry.code === 'scope_key_required'));
  const noScopeValidate = ws19.validateWs19ForComposition(multi, { requireScope: false });
  assert.equal(noScopeValidate.ok, true);

  const badScope = ws19.validateWs19ForComposition(multi, { scopeKey: 'not a scope @' });
  assert.equal(badScope.ok, false);
  assert.ok(badScope.errors.some(entry => entry.code === 'invalid_scope_key'));

  const badOrigin = ws19.validateWs19ForComposition(multi, { scopeKey: SCOPE, origin: 'http://cedar-lane.example' });
  assert.equal(badOrigin.ok, false);
  assert.ok(badOrigin.errors.some(entry => entry.code === 'invalid_canonical_origin'));

  assert.throws(() => ws19.composeWs19Site(multi, {}), error => {
    assert.equal(error instanceof ws19.Ws19CompositionError, true);
    assert.equal(error.code, 'invalid_site_composition');
    assert.ok(error.errors.some(entry => entry.code === 'scope_key_required'));
    return true;
  });
  assert.throws(() => ws19.composeWs19Site(multi, { scopeKey: SCOPE, nope: true }), TypeError);

  const token = 'ghp_' + 'z'.repeat(36);
  const secretSpec = clone(multi);
  secretSpec.site.name = token;
  assert.throws(() => ws19.composeWs19Site(secretSpec, { scopeKey: SCOPE }), error => {
    assert.equal(error instanceof ws19.Ws19CompositionError, true);
    assert.equal(JSON.stringify(error.errors).includes(token), false);
    assert.equal(String(error.message).includes(token), false);
    return true;
  });
});

test('exact preview matches composed bytes and refuses tampered preview or manifest evidence', () => {
  const bundle = ws19.composeWs19Site(multi, { scopeKey: SCOPE, origin: ORIGIN });
  assert.equal(bundle.preview.exact, true);
  assert.equal(bundle.preview.pageCount, 9);
  assert.equal(bundle.preview.fileCount, 12);
  assert.equal(bundle.preview.sourceDigest, bundle.exportManifest.approvalDigest);
  assert.equal(ws19.verifyWs19ExactPreview(bundle.preview, bundle).ok, true);
  const pageFile = bundle.files.find(file => file.kind === 'page');
  const previewPage = bundle.preview.pages.find(page => page.path === pageFile.path);
  assert.equal(previewPage.html, pageFile.content);
  assert.equal(ws19.createWs19ExactPreview({ files: bundle.files, exportManifest: bundle.exportManifest }).digest, bundle.preview.digest);

  const tamperedPage = clone(bundle.preview);
  tamperedPage.pages[0].html = tamperedPage.pages[0].html.replace('Cedar', 'Tampered');
  const tamperedPageCheck = ws19.verifyWs19ExactPreview(tamperedPage, bundle);
  assert.equal(tamperedPageCheck.ok, false);
  assert.ok(tamperedPageCheck.errors.some(entry => entry.code === 'stale_page_preview'));

  const tamperedDigest = clone(bundle.preview);
  tamperedDigest.digest = '0'.repeat(64);
  const tamperedDigestCheck = ws19.verifyWs19ExactPreview(tamperedDigest, bundle);
  assert.equal(tamperedDigestCheck.ok, false);
  assert.ok(tamperedDigestCheck.errors.some(entry => entry.code === 'preview_digest_mismatch'));

  const tamperedManifest = clone(bundle.exportManifest);
  tamperedManifest.pages[0].sha256 = '0'.repeat(64);
  const manifestCheck = ws19.validateWs19ExportManifest(tamperedManifest, { pages: bundle.renderResult.pages });
  assert.equal(manifestCheck.ok, false);
  assert.ok(manifestCheck.errors.some(entry => entry.code === 'stale_page_evidence'));

  const tamperedEvidence = bundle.renderResult.pages.map(page => ({ ...page }));
  tamperedEvidence[0].html = tamperedEvidence[0].html.replace('Cedar', 'Substituted');
  const evidenceCheck = ws19.validateWs19ExportManifest(bundle.exportManifest, { pages: tamperedEvidence });
  assert.equal(evidenceCheck.ok, false);
  assert.ok(evidenceCheck.errors.some(entry => entry.code === 'approval_digest_mismatch'));
});

test('contact.split-form uses a validated attachment or renders the honest unavailable notice', () => {
  const spec = clone(single);
  spec.pages.home.sections = [
    { key: 'hero', module: 'hero.centered' },
    { key: 'contact', module: 'contact.split-form', props: { heading: 'Contact the fictional studio' } }
  ];
  const withForm = ws19.composeWs19Site(spec, { scopeKey: 'site:ws19-form', contactForm: FORM });
  const html = withForm.renderResult.pages[0].html;
  assert.match(html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(html, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
  assert.match(html, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
  assert.match(html, /data-sitekey="sitekey-12345678"/);

  const withoutForm = ws19.composeWs19Site(spec, { scopeKey: 'site:ws19-form' });
  const unavailable = withoutForm.renderResult.pages[0].html;
  assert.equal(/<form\b/.test(unavailable), false);
  assert.equal(unavailable.includes('turnstile/v0/api.js'), false);
  assert.ok(unavailable.includes('The online contact form is currently unavailable.'));

  const invalid = ws19.validateWs19Spec(spec, { contactForm: { workerUrl: 'http://bad.example', sitekey: 'x' } });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.some(entry => entry.code === 'invalid_worker_url'));
  assert.throws(() => ws19.composeWs19Site(spec, {
    scopeKey: 'site:ws19-form',
    contactForm: { workerUrl: 'http://bad.example', sitekey: 'x' }
  }), error => error instanceof ws19.Ws19CompositionError && error.code === 'invalid_site_composition');
});

test('other slice libraries compose on one page, including a repeated WS13 module twice', () => {
  const spec = {
    schema: ws19.MULTI_PAGE_SPEC_SCHEMA,
    version: 1,
    site: {
      name: 'Trust Demo',
      tagline: 'Validated module reuse',
      about: 'A fictional demo used to verify slice style contributions.',
      preset: 'signal',
      colorMode: 'dark',
      density: 'compact',
      layout: 'single-page'
    },
    shell: { header: { module: 'navigation.centered' }, footer: { module: 'footer.multi-column' } },
    collections: {
      services: [{ slug: 'one', name: 'One', summary: 'Summary one.', body: 'Body one.' }]
    },
    pages: {
      home: {
        sections: [
          { key: 'hero', module: 'hero.centered' },
          {
            key: 'features-one',
            module: 'features.card-grid',
            props: { heading: 'Features one', items: [{ title: 'A', description: 'Desc A' }] }
          },
          {
            key: 'features-two',
            module: 'features.card-grid',
            props: { heading: 'Features two', items: [{ title: 'B', description: 'Desc B' }] }
          },
          {
            key: 'metrics',
            module: 'statistics.metrics-grid',
            props: { items: [{ value: '2', label: 'Panels', source: 'Fictional sample' }] }
          },
          {
            key: 'trust',
            module: 'trust.logo-strip',
            props: { items: [{ label: 'Fictional Co', alt: 'Fictional logo frame', rights: 'owned' }] }
          },
          {
            key: 'quotes',
            module: 'testimonials.carousel',
            props: {
              items: [
                { quote: 'Fictional quote one.', attribution: 'Person A' },
                { quote: 'Fictional quote two.', attribution: 'Person B' }
              ]
            }
          },
          {
            key: 'plans',
            module: 'pricing.plan-grid',
            props: {
              plans: [{
                name: 'Basic',
                price: '10',
                billingPeriod: 'per month',
                terms: 'Fictional terms apply.',
                features: ['One thing']
              }]
            }
          },
          { key: 'contact', module: 'contact.contact-details' }
        ]
      }
    }
  };
  const validation = ws19.validateWs19Spec(spec);
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.ok(validation.summary.repeatedModulesOnPage.some(entry => entry.moduleId === 'features.card-grid' && entry.count === 2));
  const bundle = ws19.composeWs19Site(spec, { scopeKey: 'site:trust-demo' });
  const html = bundle.renderResult.pages[0].html;
  assertSafeComposedHtml(html, 'public/index.html');
  assert.ok(html.includes('Features one'));
  assert.ok(html.includes('Features two'));
  assert.ok(html.includes('Fictional quote one.'));
  assert.ok(html.includes('Basic'));
  const featuresAnchors = bundle.anchors.home.filter(anchor => anchor.moduleId === 'features.card-grid');
  assert.equal(featuresAnchors.length, 2);
  assert.notEqual(featuresAnchors[0].instanceId, featuresAnchors[1].instanceId);
  assert.ok(bundle.renderResult.stylesheet.content.includes('prefers-reduced-motion: reduce'));
  assert.ok(bundle.renderResult.stylesheet.content.includes('--lo-focus-ring'));
});

test('single-page navigation links Services and Blog when only collection indexes provide them', () => {
  const spec = clone(single);
  spec.collections.articles = [{ slug: 'note', title: 'Fictional note', summary: 'A fictional article summary.', body: 'A fictional article body.' }];
  spec.pages.home.sections = [
    { key: 'welcome', module: 'hero.centered' },
    { key: 'service-index', module: 'ws19.collection-index', props: { collection: 'services' } },
    { key: 'article-index', module: 'ws19.collection-index', props: { collection: 'articles' } }
  ];
  const bundle = ws19.composeWs19Site(spec, { scopeKey: SCOPE });
  const [, services, articles] = bundle.anchors[bundle.routes[0].pageId];
  const html = bundle.renderResult.pages[0].html;
  for (const element of ['header', 'footer']) {
    const shell = html.match(new RegExp('<' + element + '\\b[\\s\\S]*?</' + element + '>'))[0];
    assert.ok(shell.includes('href="' + services.href + '">Services</a>'), element + ' Services link');
    assert.ok(shell.includes('href="' + articles.href + '">Blog</a>'), element + ' Blog link');
  }
});

test('exact preview refuses file content that no longer matches its digest, and altered metadata', () => {
  const bundle = ws19.composeWs19Site(multi, { scopeKey: SCOPE, origin: ORIGIN });
  assert.equal(ws19.verifyWs19ExactPreview(bundle.preview, bundle).ok, true);
  for (const [index, file] of bundle.files.entries()) {
    const files = bundle.files.map((entry, at) => at === index ? { ...entry, content: entry.content + ' ' } : entry);
    const tampered = { ...bundle, files };
    assert.equal(ws19.verifyWs19ExactPreview(bundle.preview, tampered).ok, false, file.path);
    assert.throws(() => ws19.createWs19ExactPreview(tampered), /digest/, file.path);
  }
  for (const [list, key] of [['files', 'contentType'], ['files', 'pageId'], ['files', 'urlPath'], ['pages', 'pageId'], ['pages', 'pageType']]) {
    const preview = clone(bundle.preview);
    preview[list][0][key] = 'substituted';
    assert.equal(ws19.verifyWs19ExactPreview(preview, bundle).ok, false, list + '.' + key);
  }
  assert.equal(ws19.verifyWs19ExactPreview({ ...clone(bundle.preview), notice: 'substituted' }, bundle).ok, false);
});
