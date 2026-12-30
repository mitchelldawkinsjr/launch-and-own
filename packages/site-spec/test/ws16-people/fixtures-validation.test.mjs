// WS16 fixture and validation tests: five people/editorial variants, typed
// collections, link semantics, media attribution/rights, registry isolation,
// descriptive errors and secret redaction (hub #313, work thread #360).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws16 from '../../src/ws16-people/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixturePath = name => join(ROOT, 'packages/site-spec/test/ws16-people/fixtures', name);
const fixture = name => JSON.parse(readFileSync(fixturePath(name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnote = fixture('site-spec-ws16.fieldnote.json');
const signal = fixture('site-spec-ws16.signal.json');
const moduleFixtures = fixture('module-fixtures.json');

const codes = result => result.errors.map(error => error.code);

test('WS16 module fixtures validate for all five variants in both presets', () => {
  const result = ws16.validateWs16ModuleFixtures(moduleFixtures);
  assert.equal(result.ok, true, ws16.formatWs16CompositionErrors(result.errors));
  assert.equal(result.schema, ws16.WS16_MODULE_FIXTURES_SCHEMA);
  assert.equal(result.version, ws16.WS16_MODULE_FIXTURES_VERSION);
  assert.deepEqual(result.errors, []);
  const counts = ws16.fixtureCaseCounts(moduleFixtures);
  for (const id of ws16.WS16_MODULE_IDS) {
    assert.ok((counts[id] ?? 0) >= 2, 'fieldnote and signal fixture cases required for ' + id);
  }
  assert.deepEqual(ws16.WS16_MODULE_IDS, [
    'team.people-grid',
    'team.featured-person',
    'blog.article-grid',
    'blog.article-list',
    'page-introduction.breadcrumb-banner'
  ]);
  const presets = new Set(moduleFixtures.cases.map(entry => entry.preset));
  assert.deepEqual([...presets].sort(), ['fieldnote', 'signal']);
});

test('WS16 typed collections declare bounded items, media attribution and rights fields', () => {
  const people = ws16.WS16_FIELD_SCHEMAS['team.people-grid'].items;
  assert.equal(people.type, 'objectList');
  assert.equal(people.minItems, 1);
  assert.equal(people.maxItems, 8);
  assert.equal(people.fields.alt.required, true);
  assert.equal(people.fields.attribution.maxChars, 80);
  assert.deepEqual(people.fields.rights.values, ['owned', 'licensed', 'permission-granted']);
  assert.equal(people.fields.rights.defaultValue, 'owned');

  const featured = ws16.WS16_FIELD_SCHEMAS['team.featured-person'];
  assert.equal(featured.name.required, true);
  assert.equal(featured.role.required, true);
  assert.equal(featured.bio.maxChars, 500);
  assert.equal(featured.alt.required, true);
  assert.equal(featured.highlights.type, 'textArray');
  assert.equal(featured.highlights.required, false);
  assert.equal(featured.highlights.maxItems, 4);
  assert.equal(featured.rights.defaultValue, 'owned');

  const grid = ws16.WS16_FIELD_SCHEMAS['blog.article-grid'].items;
  assert.equal(grid.minItems, 1);
  assert.equal(grid.maxItems, 9);
  assert.equal(grid.fields.alt.required, true);
  assert.equal(grid.fields.href.maxChars, 120);
  assert.equal(grid.fields.rights.defaultValue, 'owned');

  const list = ws16.WS16_FIELD_SCHEMAS['blog.article-list'].items;
  assert.equal(list.minItems, 1);
  assert.equal(list.maxItems, 9);
  assert.equal(Object.hasOwn(list.fields, 'alt'), false, 'article-list has no media frame fields');
  assert.equal(list.fields.href.maxChars, 120);

  const banner = ws16.WS16_FIELD_SCHEMAS['page-introduction.breadcrumb-banner'];
  assert.equal(banner.bannerAlt.maxChars, 120);
  assert.equal(banner.bannerLabel.maxChars, 60);
  assert.equal(Object.hasOwn(banner, 'href'), false, 'breadcrumb links are derived, never supplied');
});

test('WS16 module fixtures refuse unknown, unsafe, missing, oversized, secret and duplicate inputs', () => {
  const mutate = fn => {
    const copy = clone(moduleFixtures);
    fn(copy);
    return ws16.validateWs16ModuleFixtures(copy);
  };

  assert.ok(codes(mutate(doc => { doc.cases[0].moduleId = 'carousel.auto'; })).includes('unknown_ws16_module_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.unknown = 'x'; })).includes('unknown_prop'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.items[0].name = '<script>alert(1)</script>'; }))
    .includes('forbidden_markup'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.items[0].attribution = 'ghp_' + 'a'.repeat(36); }))
    .includes('secret_detected'));
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props.items[0].alt; })).includes('alt_required'));
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props.items[0].name; })).includes('name_required'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props.items[0].rights = 'unknown-rights'; }))
    .includes('rights_invalid_value'));
  assert.ok(codes(mutate(doc => {
    const base = doc.cases[0].props.items[0];
    doc.cases[0].props.items = Array.from({ length: 9 }, (_, index) => ({ ...base, name: 'Fixture ' + index }));
  })).includes('items_too_many'));
  assert.ok(codes(mutate(doc => { doc.cases[2].props.highlights = ['A', 'B', 'C', 'D', 'E']; }))
    .includes('highlights_too_many'));
  assert.ok(codes(mutate(doc => {
    const base = doc.cases[4].props.items[0];
    doc.cases[4].props.items = Array.from({ length: 10 }, (_, index) => ({ ...base, title: 'Fixture ' + index }));
  })).includes('items_too_many'));
  assert.ok(codes(mutate(doc => { doc.cases[4].props.items[0].href = '//example.com/outside'; }))
    .includes('external_link_not_allowed'));
  assert.ok(codes(mutate(doc => { doc.cases[4].props.items[0].href = 'mailto:hello@example.com'; }))
    .includes('mailto_not_allowed'));
  assert.ok(codes(mutate(doc => { doc.cases[4].props.items[0].href = '/assets/abc.png'; }))
    .includes('assets_disabled'));
  assert.ok(codes(mutate(doc => { doc.cases[4].props.items[0].href = '/about/?q=1'; })).length > 0);
  assert.ok(codes(mutate(doc => { doc.cases[4].props.items[0].href = '/pricing/'; }))
    .includes('route_not_allowlisted'));
  assert.ok(codes(mutate(doc => { doc.cases[7].props.items[0].href = '#fragment'; }))
    .includes('invalid_fragment'));
  assert.ok(codes(mutate(doc => { doc.cases[0].scopeKey = 'user@example.com'; })).includes('invalid_fixture_scope_key'));
  assert.ok(codes(mutate(doc => { doc.cases[0].slot = 'bad slot'; })).includes('invalid_fixture_slot'));
  assert.ok(codes(mutate(doc => { doc.cases[0].instanceId = 'lo-000000000000'; })).includes('fixture_instance_id_mismatch'));
  assert.ok(codes(mutate(doc => { doc.cases[1].id = doc.cases[0].id; })).includes('duplicate_fixture_id'));
  assert.ok(codes(mutate(doc => { doc.cases[0].extra = true; })).includes('unknown_module_fixture_case_field'));
  assert.ok(codes(mutate(doc => { doc.schema = 'wrong'; })).includes('invalid_module_fixture_schema'));
  assert.ok(codes(mutate(doc => { doc.version = 2; })).includes('module_fixture_version_unsupported'));
  assert.ok(codes(mutate(doc => { delete doc.cases[0].props; })).includes('fixture_props_required'));
  assert.ok(codes(mutate(doc => { doc.cases[0].props = null; })).includes('fixture_props_invalid_type'));
});

test('fieldnote and signal WS16 site fixtures validate with typed module props and instance plans', () => {
  const fieldnoteResult = ws16.validateWs16Spec(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(fieldnoteResult.ok, true, ws16.formatWs16CompositionErrors(fieldnoteResult.errors));
  assert.equal(fieldnoteResult.specVersion, 2);
  assert.equal(fieldnoteResult.mode, 'typed-validated');
  assert.equal(fieldnoteResult.modules.length, 10);
  assert.equal(fieldnoteResult.pages.length, 4);
  const people = fieldnoteResult.modules.find(entry => entry.id === 'team.people-grid');
  assert.equal(people.props.items.length, 2);
  assert.equal(people.props.items[0].attribution, 'Fixture Studio portrait frame');
  assert.equal(people.props.items[0].rights, 'owned');
  assert.equal(people.props.items[1].rights, 'permission-granted');
  const featured = fieldnoteResult.modules.find(entry => entry.id === 'team.featured-person');
  assert.equal(featured.props.highlights.length, 2);
  assert.equal(fieldnoteResult.normalized.modules.find(entry => entry.id === 'blog.article-grid').props.heading, 'Notes from the counter');
  assert.ok(fieldnoteResult.ws16.validatedPropModules.length >= 5);

  const signalResult = ws16.validateWs16Spec(signal, { scopeKey: 'site:northline' });
  assert.equal(signalResult.ok, true, ws16.formatWs16CompositionErrors(signalResult.errors));
  assert.equal(signalResult.pages.length, 4);
  assert.deepEqual(signalResult.pages.map(page => page.page), ['index', 'about', 'services', 'contact']);
  assert.equal(signalResult.instancePlan.pages.length, 4);
  const ids = signalResult.instancePlan.instances.map(entry => entry.instanceId);
  assert.equal(new Set(ids).size, ids.length);
  const signalFeatured = signalResult.modules.find(entry => entry.id === 'team.featured-person');
  assert.equal(signalFeatured.props.rights, 'owned', 'rights defaults to owned for generated CSS-only local frames');
  assert.deepEqual(signalFeatured.props.highlights, []);
  const banner = signalResult.modules.find(entry => entry.id === 'page-introduction.breadcrumb-banner');
  assert.equal(banner.page, 'about');
});

test('WS16 registry is an explicit extension and leaves the frozen default registry unchanged', () => {
  assert.equal(ws5.DEFAULT_MODULE_REGISTRY.moduleIds.length, 14);
  for (const id of ws16.WS16_MODULE_IDS) {
    assert.equal(ws5.DEFAULT_MODULE_REGISTRY.has(id), false);
  }
  assert.equal(ws16.WS16_MODULE_REGISTRY.moduleIds.length, 19);
  assert.deepEqual(ws16.WS16_MODULE_REGISTRY.moduleIds.slice(14), ws16.WS16_MODULE_IDS);
  assert.equal(ws16.WS16_MODULE_REGISTRY.id, ws16.WS16_REGISTRY_ID);
  assert.notEqual(ws16.WS16_MODULE_REGISTRY.digest, ws5.DEFAULT_MODULE_REGISTRY.digest);
  assert.ok(Object.isFrozen(ws16.WS16_MODULE_REGISTRY));
  assert.equal(ws5.validateModuleRegistry(ws16.WS16_MODULE_REGISTRY).ok, true);
  assert.equal(ws16.WS16_MODULE_DESCRIPTORS.every(descriptor => descriptor.version === 1 &&
    descriptor.contractVersion === 1 && descriptor.propSchema.version === 1 &&
    descriptor.presetSupport.join(',') === 'fieldnote,signal'), true);

  const defaultRefusal = ws5.validateSiteSpec(fieldnote, { registry: ws5.DEFAULT_MODULE_REGISTRY });
  assert.equal(defaultRefusal.ok, false);
  assert.ok(defaultRefusal.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'team.people-grid'));
});

test('WS16 spec validation returns descriptive page/module/field errors and redacts secrets', () => {
  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'carousel.auto' });
  const unknownResult = ws16.validateWs16Spec(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'carousel.auto'));

  const builtinProps = clone(fieldnote);
  builtinProps.modules[1].props = { heading: 'Not allowed' };
  const builtinResult = ws16.validateWs16Spec(builtinProps, { scopeKey: 'site:alder-rye' });
  assert.equal(builtinResult.ok, false);
  const builtinError = builtinResult.errors.find(error => error.code === 'props_not_allowed_for_builtin');
  assert.ok(builtinError);
  assert.equal(builtinError.moduleId, 'hero.editorial');
  assert.equal(builtinError.page, 'index');
  assert.equal(builtinError.path, 'spec.modules[1].props');

  const badPeople = clone(fieldnote);
  const peopleIndex = badPeople.modules.findIndex(entry => entry.id === 'team.people-grid');
  badPeople.modules[peopleIndex].props.items[1].name = '<b>unsafe</b>';
  const badPeopleResult = ws16.validateWs16Spec(badPeople, { scopeKey: 'site:alder-rye' });
  assert.equal(badPeopleResult.ok, false);
  const peopleError = badPeopleResult.errors.find(error => error.code === 'forbidden_markup');
  assert.ok(peopleError);
  assert.equal(peopleError.moduleId, 'team.people-grid');
  assert.equal(peopleError.page, 'index');
  assert.equal(peopleError.field, 'items[1].name');
  assert.match(peopleError.path, /^spec\.modules\[\d+\]\.props\.items\[1\]\.name$/);

  const missingItems = clone(fieldnote);
  missingItems.modules[peopleIndex].props = { heading: 'Missing items' };
  const missingResult = ws16.validateWs16Spec(missingItems, { scopeKey: 'site:alder-rye' });
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(error =>
    error.moduleId === 'team.people-grid' && error.field === 'items' && error.code.includes('required')
  ));

  const token = 'ghp_' + 'a'.repeat(36);
  const secret = clone(fieldnote);
  secret.modules[peopleIndex].props.items[0].bio = 'Bio with ' + token;
  const secretResult = ws16.validateWs16Spec(secret, { scopeKey: 'site:alder-rye' });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(error => error.code === 'secret_detected'));
  assert.ok(!JSON.stringify(secretResult).includes(token), 'errors must not echo secret-like values');

  const badPropsShape = clone(fieldnote);
  badPropsShape.modules[peopleIndex].props = 'not an object';
  const badPropsResult = ws16.validateWs16Spec(badPropsShape, { scopeKey: 'site:alder-rye' });
  assert.equal(badPropsResult.ok, false);
  assert.ok(badPropsResult.errors.some(error => error.code === 'props_invalid_type' && error.moduleId === 'team.people-grid'));

  const display = ws16.formatWs16CompositionErrors(badPeopleResult.errors);
  assert.match(display, /page index/);
  assert.match(display, /module \d+ \(team\.people-grid\)/);
  assert.match(display, /field items\[1\]\.name/);
});

for (const id of ['blog.article-grid', 'blog.article-list']) {
  test('F-001 omitted layout refuses unavailable routes before rendering ' + id, () => {
    const spec = clone(fieldnote);
    delete spec.layout;
    const props = spec.modules.find(entry => entry.id === id).props;
    props.items[0].href = '/about/';
    spec.modules = [
      { id: 'header.centered' },
      { id: 'hero.editorial' },
      { id, props },
      { id: 'footer.minimal' }
    ];
    const options = { scopeKey: 'site:single' };
    const result = ws16.validateWs16Spec(spec, options);
    let rendered = false;
    assert.throws(() => ws16.composeWs16Site(spec, {
      ...options,
      renderers: { [id]: () => { rendered = true; } }
    }), error => error.code === 'invalid_site_composition');
    assert.equal(rendered, false);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(error => error.code === 'route_not_emitted' && error.moduleId === id));
  });
}

test('internal link semantics are validated for layout, route, fragment, asset and scheme refusals', () => {
  const singlePage = clone(fieldnote);
  singlePage.layout = 'single-page';
  const gridIndex = singlePage.modules.findIndex(entry => entry.id === 'blog.article-grid');
  singlePage.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'blog.article-grid', props: clone(fieldnote.modules[gridIndex].props) },
    { id: 'footer.minimal' }
  ];
  const routeNotEmitted = ws16.validateWs16Spec(singlePage, { scopeKey: 'site:single' });
  assert.equal(routeNotEmitted.ok, false);
  assert.ok(routeNotEmitted.errors.some(error => error.code === 'route_not_emitted' && error.moduleId === 'blog.article-grid'));

  const allowedFragment = clone(singlePage);
  allowedFragment.modules[2].props.items[0].href = '#main';
  allowedFragment.modules[2].props.items[1].href = '/';
  const allowed = ws16.validateWs16Spec(allowedFragment, { scopeKey: 'site:single' });
  assert.equal(allowed.ok, true, ws16.formatWs16CompositionErrors(allowed.errors));

  const refusals = [
    ['//example.com/x', 'external_link_not_allowed'],
    ['https://example.com/x', 'forbidden_url_in_copy'],
    ['mailto:hello@example.com', 'mailto_not_allowed'],
    ['/assets/abc.png', 'assets_disabled'],
    ['/about/../contact/', 'unsafe_route_path'],
    ['/about/?x=1', 'route_query_or_hash_forbidden'],
    ['#fragment', 'invalid_fragment']
  ];
  for (const [href, expectedCode] of refusals) {
    const spec = clone(fieldnote);
    spec.modules[gridIndex].props.items[0].href = href;
    const result = ws16.validateWs16Spec(spec, { scopeKey: 'site:alder-rye' });
    assert.equal(result.ok, false, 'href must be refused: ' + href);
    assert.ok(result.errors.some(error => error.code === expectedCode),
      'expected ' + expectedCode + ' for ' + href + ', got ' + result.errors.map(error => error.code).join(','));
  }
});

test('standalone module prop validation accepts 8 people and 9 articles and refuses 9 people and 10 articles', () => {
  const peopleProps = clone(moduleFixtures.cases[0].props);
  const person = peopleProps.items[0];
  peopleProps.items = Array.from({ length: 8 }, (_, index) => ({
    ...person,
    name: 'Fixture Person ' + (index + 1),
    alt: 'Fixture portrait panel ' + (index + 1)
  }));
  assert.equal(ws16.validateWs16ModuleProps('team.people-grid', peopleProps).ok, true);
  peopleProps.items.push({ ...person, name: 'Fixture Person 9' });
  const tooManyPeople = ws16.validateWs16ModuleProps('team.people-grid', peopleProps);
  assert.equal(tooManyPeople.ok, false);
  assert.ok(tooManyPeople.errors.some(error => error.code === 'items_too_many'));

  const articleProps = clone(moduleFixtures.cases[4].props);
  const article = articleProps.items[0];
  articleProps.items = Array.from({ length: 9 }, (_, index) => ({
    ...article,
    title: 'Fixture Article ' + (index + 1),
    alt: 'Fixture article frame ' + (index + 1)
  }));
  assert.equal(ws16.validateWs16ModuleProps('blog.article-grid', articleProps).ok, true);
  articleProps.items.push({ ...article, title: 'Fixture Article 10' });
  const tooManyArticles = ws16.validateWs16ModuleProps('blog.article-grid', articleProps);
  assert.equal(tooManyArticles.ok, false);
  assert.ok(tooManyArticles.errors.some(error => error.code === 'items_too_many'));
});
