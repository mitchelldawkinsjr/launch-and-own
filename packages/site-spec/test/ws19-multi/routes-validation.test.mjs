// WS19 route, breadcrumb, link and spec validation tests (M4 hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws19 from '../../src/ws19-multi/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, '../../src/ws19-multi/fixtures');
const fixture = name => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const multi = fixture('multi-page-fieldnote.json');
const single = fixture('single-page-signal.json');

function errorCodes(result) {
  return result.errors.map(entry => entry.code);
}

test('route plan generates multi-page base and collection routes and single-page home only', () => {
  const multiPlan = ws19.buildWs19RoutePlan({
    layout: 'multi-page',
    services: multi.collections.services,
    articles: multi.collections.articles
  });
  assert.equal(multiPlan.schema, ws19.WS19_ROUTE_PLAN_SCHEMA);
  assert.equal(multiPlan.version, ws19.WS19_ROUTE_PLAN_VERSION);
  assert.deepEqual(multiPlan.routes.map(route => route.urlPath), [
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
  assert.deepEqual(multiPlan.routes.map(route => route.filePath), [
    'public/index.html',
    'public/about/index.html',
    'public/services/index.html',
    'public/services/workshops/index.html',
    'public/services/custom-print/index.html',
    'public/contact/index.html',
    'public/blog/index.html',
    'public/blog/paper-notes/index.html',
    'public/blog/studio-rhythm/index.html'
  ]);
  const detail = multiPlan.routes.find(route => route.urlPath === '/services/workshops/');
  assert.equal(detail.pageType, 'service-detail');
  assert.equal(detail.parentPageId, 'services');
  assert.equal(detail.collection, 'services');
  assert.equal(detail.slug, 'workshops');
  assert.equal(detail.label, 'Printmaking workshops');
  assert.deepEqual(detail.urlAliases, ['/services/workshops/index.html']);
  assert.equal(ws19.validateWs19RoutePlan(multiPlan, {
    layout: 'multi-page',
    services: multi.collections.services,
    articles: multi.collections.articles
  }).ok, true);

  const singlePlan = ws19.buildWs19RoutePlan({ layout: 'single-page' });
  assert.deepEqual(singlePlan.routes.map(route => route.urlPath), ['/']);
  assert.equal(ws19.validateWs19RoutePlan(singlePlan, { layout: 'single-page' }).ok, true);
  assert.throws(() => ws19.buildWs19RoutePlan({ layout: 'unknown' }), /Unsupported WS19 layout/);
});

test('route plan validation refuses stale, duplicate, unsafe and mismatched plans', () => {
  const plan = ws19.buildWs19RoutePlan({
    layout: 'multi-page',
    services: multi.collections.services,
    articles: multi.collections.articles
  });
  const opts = {
    layout: 'multi-page',
    services: multi.collections.services,
    articles: multi.collections.articles
  };

  const missingDetail = clone(plan);
  missingDetail.routes = missingDetail.routes.filter(route => route.pageType !== 'service-detail');
  const missingCheck = ws19.validateWs19RoutePlan(missingDetail, opts);
  assert.equal(missingCheck.ok, false);
  assert.ok(errorCodes(missingCheck).includes('route_count_mismatch'));

  const tampered = clone(plan);
  tampered.routes[1].urlPath = '/about-us/';
  const tamperedCheck = ws19.validateWs19RoutePlan(tampered, opts);
  assert.equal(tamperedCheck.ok, false);
  assert.ok(errorCodes(tamperedCheck).includes('route_mismatch'));

  const duplicate = clone(plan);
  duplicate.routes[2].urlPath = duplicate.routes[1].urlPath;
  const duplicateCheck = ws19.validateWs19RoutePlan(duplicate, opts);
  assert.equal(duplicateCheck.ok, false);
  assert.ok(errorCodes(duplicateCheck).includes('duplicate_route_url_path'));

  const unsafe = clone(plan);
  unsafe.routes[0].filePath = 'public/../_worker.js';
  const unsafeCheck = ws19.validateWs19RoutePlan(unsafe, opts);
  assert.equal(unsafeCheck.ok, false);
  assert.ok(errorCodes(unsafeCheck).includes('unsafe_route_file_path'));

  const uppercase = clone(plan);
  uppercase.routes[0].urlPath = '/Home/';
  const uppercaseCheck = ws19.validateWs19RoutePlan(uppercase, opts);
  assert.equal(uppercaseCheck.ok, false);
  assert.ok(errorCodes(uppercaseCheck).includes('unsafe_route_url_path'));

  assert.equal(ws19.isSafeWs19UrlPath('/blog/'), true);
  assert.equal(ws19.isSafeWs19UrlPath('/Services/'), false);
  assert.equal(ws19.isSafeWs19UrlPath('/services/../x/'), false);
  assert.equal(ws19.isSafeWs19UrlPath('/assets/'), false);
  assert.equal(ws19.isSafeWs19FilePath('public/blog/a/index.html'), true);
  assert.equal(ws19.isSafeWs19FilePath('public/functions/index.html'), false);
});

test('slug validation enforces lowercase kebab, bounds, reserved names and uniqueness', () => {
  assert.equal(ws19.validateWs19Slug('morning-pastries').ok, true);
  for (const bad of ['Morning-Pastries', 'with_underscore', 'double--dash', '-leading', 'trailing-', '', 'index', 'assets', 'a'.repeat(60)]) {
    const result = ws19.validateWs19Slug(bad);
    assert.equal(result.ok, false, 'expected slug to be rejected: ' + bad);
    assert.ok(result.errors.length > 0);
  }
  const duplicateService = clone(multi);
  duplicateService.collections.services[1].slug = duplicateService.collections.services[0].slug;
  const duplicateValidation = ws19.validateWs19Spec(duplicateService);
  assert.equal(duplicateValidation.ok, false);
  assert.ok(errorCodes(duplicateValidation).includes('duplicate_slug'));

  const badSlug = clone(multi);
  badSlug.collections.articles[0].slug = 'Bad Slug';
  const badSlugValidation = ws19.validateWs19Spec(badSlug);
  assert.equal(badSlugValidation.ok, false);
  assert.ok(errorCodes(badSlugValidation).includes('invalid_slug'));
});

test('breadcrumbs generate home > page and home > parent > detail trails', () => {
  const plan = ws19.buildWs19RoutePlan({
    layout: 'multi-page',
    services: multi.collections.services,
    articles: multi.collections.articles
  });
  const byUrl = url => plan.routes.find(route => route.urlPath === url);
  assert.deepEqual(ws19.buildBreadcrumbs({ route: byUrl('/'), routes: plan.routes }), []);
  const about = ws19.buildBreadcrumbs({ route: byUrl('/about/'), routes: plan.routes });
  assert.deepEqual(about.map(item => [item.label, item.href, item.current]), [
    ['Home', '/', false],
    ['About', null, true]
  ]);
  const service = ws19.buildBreadcrumbs({ route: byUrl('/services/workshops/'), routes: plan.routes });
  assert.deepEqual(service.map(item => [item.label, item.href, item.current]), [
    ['Home', '/', false],
    ['Services', '/services/', false],
    ['Printmaking workshops', null, true]
  ]);
  const article = ws19.buildBreadcrumbs({ route: byUrl('/blog/paper-notes/'), routes: plan.routes });
  assert.deepEqual(article.map(item => [item.label, item.href, item.current]), [
    ['Home', '/', false],
    ['Blog', '/blog/', false],
    ['Notes on choosing paper', null, true]
  ]);
});

test('link validation accepts emitted routes/aliases/fragments/mailto and refuses others', () => {
  const plan = ws19.buildWs19RoutePlan({
    layout: 'multi-page',
    services: multi.collections.services,
    articles: multi.collections.articles
  });
  const pageHtml = '<article id="lo-0123456789ab"></article>';
  assert.equal(ws19.validateWs19Link('/services/workshops/', { plan }).ok, true);
  const alias = ws19.validateWs19Link('/services/workshops/index.html', { plan });
  assert.equal(alias.ok, true);
  assert.equal(alias.normalized, '/services/workshops/');
  assert.equal(ws19.validateWs19Link('#lo-0123456789ab', { plan, pageHtml }).ok, true);
  assert.equal(ws19.validateWs19Link('#main', { plan, pageHtml: '<main id="main">' }).ok, true);
  assert.equal(ws19.validateWs19Link('mailto:hello@cedar-lane.example', { plan }).ok, true);

  const cases = [
    ['/services/missing/', 'route_not_emitted'],
    ['/not-a-route/', 'route_not_emitted'],
    ['https://example.com/', 'external_link_not_allowed'],
    ['//example.com/', 'external_link_not_allowed'],
    ['javascript:alert(1)', 'external_link_not_allowed'],
    ['/about/?x=1', 'route_query_or_hash_forbidden'],
    ['/about/#frag', 'route_query_or_hash_forbidden'],
    ['/about/../secret/', 'unsafe_route_path'],
    ['/assets/logo.png', 'route_not_emitted'],
    ['#lo-ffffffffffff', 'fragment_target_missing'],
    ['#other', 'invalid_fragment']
  ];
  for (const [href, code] of cases) {
    const result = ws19.validateWs19Link(href, { plan, pageHtml });
    assert.equal(result.ok, false, href + ' should be rejected');
    assert.ok(errorCodes(result).includes(code), href + ' expected ' + code + ' got ' + errorCodes(result).join(','));
  }
  const record = ws19.validateWs19Link('relative/path', { plan });
  assert.equal(record.ok, false);
  assert.ok(errorCodes(record).includes('route_not_allowlisted'));
  const noPlan = ws19.validateWs19Link('/about/', {});
  assert.equal(noPlan.ok, false);
  assert.ok(errorCodes(noPlan).includes('route_plan_required'));
});

test('valid fixtures produce complete route, breadcrumb and repeated-module summaries', () => {
  const multiResult = ws19.validateWs19Spec(multi);
  assert.equal(multiResult.ok, true, JSON.stringify(multiResult.errors));
  assert.equal(multiResult.normalized.site.layout, 'multi-page');
  assert.equal(multiResult.summary.routeCount, 9);
  assert.equal(multiResult.summary.collectionRouteCount, 4);
  assert.equal(multiResult.summary.serviceCount, 2);
  assert.equal(multiResult.summary.articleCount, 2);
  assert.equal(multiResult.summary.generatedBreadcrumbCount, 8);
  assert.deepEqual(multiResult.summary.repeatedModulesOnPage, [
    { moduleId: 'faq.accordion', pageId: 'home', count: 2 }
  ]);
  const repeatedIds = multiResult.summary.repeatedModulesAcrossPages.map(entry => entry.moduleId);
  assert.ok(repeatedIds.includes('faq.accordion'));
  assert.ok(repeatedIds.includes('page-introduction.breadcrumb-banner'));
  assert.ok(repeatedIds.includes('cta.split'));
  assert.ok(repeatedIds.includes('cta.banner'));
  assert.ok(repeatedIds.includes('ws19.collection-index'));
  assert.equal(Object.keys(multiResult.breadcrumbs).length, 9);
  assert.deepEqual(multiResult.breadcrumbs.home, []);
  assert.equal(multiResult.breadcrumbs['service-detail:workshops'].length, 3);
  assert.match(multiResult.summary.specDigest, /^[a-f0-9]{64}$/);

  const singleResult = ws19.validateWs19Spec(single);
  assert.equal(singleResult.ok, true, JSON.stringify(singleResult.errors));
  assert.equal(singleResult.normalized.site.layout, 'single-page');
  assert.equal(singleResult.summary.routeCount, 1);
  assert.equal(singleResult.summary.collectionRouteCount, 0);
  assert.deepEqual(singleResult.routePlan.routes.map(route => route.urlPath), ['/']);
  assert.deepEqual(singleResult.summary.repeatedModulesOnPage, []);
  assert.equal(singleResult.summary.sectionCount, 7);
});

test('WS19 core stays pure ESM and wiring patch is scoped to shared entries only', () => {
  const coreFiles = ['contract.mjs', 'routes.mjs', 'seo.mjs', 'renderers.mjs', 'validation.mjs', 'compose.mjs', 'catalog.mjs', 'index.mjs'];
  for (const file of coreFiles) {
    const source = readFileSync(resolve(HERE, '../../src/ws19-multi', file), 'utf8');
    assert.equal(/from\s+['"]node:/.test(source), false, file + ' must not import Node built-ins');
    assert.equal(/\bprocess\.(?:env|argv|cwd|exit)/.test(source), false, file + ' must not read Node process globals');
    assert.equal(/\bfetch\s*\(/.test(source), false, file + ' must not call fetch');
  }
  assert.ok(ws19.WS19_WIRING_PATCH.some(entry => entry.file === 'packages/site-spec/src/index.mjs' && entry.after.includes("'./ws19-multi/index.mjs'")));
  assert.ok(ws19.WS19_WIRING_PATCH.some(entry => entry.file === 'packages/site-spec/package.json' && entry.after.includes('./ws19')));
  assert.ok(ws19.WS19_WIRING_PATCH.some(entry => entry.file === '.github/workflows/test.yml' && entry.action === 'none-required'));
  assert.deepEqual(ws19.WS19_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws19.WS19_CONTRACT.boundaries.sharedFilesEdited, false);
});

test('validation refuses structural, ordering, dependency, secret and appearance problems', () => {
  const unknownModule = clone(multi);
  unknownModule.pages.home.sections[0].module = 'unknown.variant';
  assert.ok(errorCodes(ws19.validateWs19Spec(unknownModule)).includes('unknown_module_id'));

  const shellAsSection = clone(multi);
  shellAsSection.pages.home.sections[0].module = 'navigation.classic';
  assert.ok(errorCodes(ws19.validateWs19Spec(shellAsSection)).includes('module_not_allowed_as_section'));

  const missingPage = clone(multi);
  delete missingPage.pages.blog;
  assert.ok(errorCodes(ws19.validateWs19Spec(missingPage)).includes('missing_page_definition'));

  const extraSinglePage = clone(single);
  extraSinglePage.pages.about = { sections: [] };
  assert.ok(errorCodes(ws19.validateWs19Spec(extraSinglePage)).includes('page_not_available_in_single_page'));

  const detailHero = clone(multi);
  detailHero.pages['service-detail'].sections.unshift({ key: 'hero', module: 'hero.split' });
  assert.ok(errorCodes(ws19.validateWs19Spec(detailHero)).includes('hero_not_allowed_on_detail_template'));

  const detailHeading = clone(multi);
  detailHeading.pages['service-detail'].heading = 'Not allowed';
  assert.ok(errorCodes(ws19.validateWs19Spec(detailHeading)).includes('detail_page_field_not_allowed'));

  const heroSecond = clone(multi);
  heroSecond.pages.home.sections = [
    { key: 'first', module: 'services.list' },
    { key: 'hero', module: 'hero.split' }
  ];
  assert.ok(errorCodes(ws19.validateWs19Spec(heroSecond)).includes('hero_must_be_first_content'));

  const twoHeroes = clone(multi);
  twoHeroes.pages.home.sections.unshift({ key: 'hero-two', module: 'hero.centered' });
  assert.ok(errorCodes(ws19.validateWs19Spec(twoHeroes)).includes('duplicate_hero_on_page'));

  const contactNotLast = clone(multi);
  contactNotLast.pages.home.sections.push({ key: 'contact', module: 'contact.contact-details' });
  contactNotLast.pages.home.sections.push({ key: 'cta-after', module: 'cta.split' });
  assert.ok(errorCodes(ws19.validateWs19Spec(contactNotLast)).includes('contact_must_be_last_content'));

  const duplicateKey = clone(multi);
  duplicateKey.pages.home.sections[1].key = 'welcome';
  assert.ok(errorCodes(ws19.validateWs19Spec(duplicateKey)).includes('duplicate_section_key'));

  const missingServices = clone(multi);
  missingServices.collections.services = [];
  const missingServicesCodes = errorCodes(ws19.validateWs19Spec(missingServices));
  assert.ok(missingServicesCodes.includes('collection_empty'));

  const missingServiceContent = clone(single);
  missingServiceContent.collections.services = [];
  const missingContent = ws19.validateWs19Spec(missingServiceContent);
  assert.equal(missingContent.ok, false);
  assert.ok(errorCodes(missingContent).some(code =>
    code === 'services_required' || code === 'missing_content_dependency'
  ));

  const noSchema = clone(multi);
  noSchema.schema = 'wrong';
  noSchema.version = 2;
  const versionCodes = errorCodes(ws19.validateWs19Spec(noSchema));
  assert.ok(versionCodes.includes('invalid_schema'));
  assert.ok(versionCodes.includes('unsupported_version'));

  const token = 'ghp_' + 'a'.repeat(36);
  const secretSpec = clone(multi);
  secretSpec.site.name = token;
  const secretResult = ws19.validateWs19Spec(secretSpec);
  assert.equal(secretResult.ok, false);
  assert.ok(errorCodes(secretResult).includes('secret_detected'));
  assert.equal(JSON.stringify(secretResult).includes(token), false);

  const badOriginSpec = clone(multi);
  badOriginSpec.site.preset = 'neon';
  assert.ok(errorCodes(ws19.validateWs19Spec(badOriginSpec)).includes('invalid_enum_value'));

  const badBranding = clone(multi);
  badBranding.site.branding = { accent: '#ffff00', accentForeground: '#ffffff' };
  const brandingResult = ws19.validateWs19Spec(badBranding);
  assert.equal(brandingResult.ok, false);
  assert.ok(errorCodes(brandingResult).includes('branding_contrast_failed'));

  const badShell = clone(multi);
  badShell.shell.header.module = 'footer.simple';
  assert.ok(errorCodes(ws19.validateWs19Spec(badShell)).includes('shell_module_slot_mismatch'));

  const badProps = clone(multi);
  badProps.pages.home.sections[2].props.items = [];
  const badPropsResult = ws19.validateWs19Spec(badProps);
  assert.equal(badPropsResult.ok, false);
  assert.ok(errorCodes(badPropsResult).some(code => code !== 'invalid_site_spec'));
});
