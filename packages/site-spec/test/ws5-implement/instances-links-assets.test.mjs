// WS5 instance IDs, route/internal link and asset validation tests
// (hub #313, #331).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws5 from '../../src/ws5-implement/index.mjs';
import { deriveInstanceId, ROUTE_RULES } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/ws2-define', name), 'utf8'));
const FIELDS = fixture('site-spec-v2.fieldnote.json');
const SIGNAL = fixture('site-spec-v2.signal.json');
const ASSETS = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/ws3-define/asset-records.json'), 'utf8')).records;

const clone = value => JSON.parse(JSON.stringify(value));
const codes = result => result.errors.map(error => error.code);

test('instance plans derive deterministic unique IDs from scopeKey and never emit it', () => {
  const plan = ws5.buildInstancePlan(SIGNAL, { scopeKey: 'site:northline' });
  assert.equal(plan.schema, ws5.INSTANCE_PLAN_SCHEMA);
  assert.equal(plan.version, ws5.INSTANCE_PLAN_VERSION);
  assert.equal(plan.layout, 'multi-page');
  const ids = plan.instances.map(entry => entry.instanceId);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 1 + 1 + plan.pages.reduce((sum, page) => sum + page.slots.length, 0) + 1);
  assert.equal(plan.root.instanceId, deriveInstanceId({ scopeKey: 'site:northline', slot: 'root', moduleId: '' }));
  assert.equal(plan.header.instanceId, deriveInstanceId({ scopeKey: 'site:northline', slot: 'header', moduleId: 'header.bar' }));
  assert.equal(plan.footer.instanceId, deriveInstanceId({ scopeKey: 'site:northline', slot: 'footer', moduleId: 'footer.columns' }));
  assert.equal(plan.pages[0].slots[0].slots, undefined);
  assert.equal(plan.pages[0].slots[0].slot, 'index:01');
  assert.equal(plan.pages[0].slots[0].instanceId, deriveInstanceId({
    scopeKey: 'site:northline',
    slot: 'index:01',
    moduleId: 'hero.split'
  }));
  assert.equal(plan.pages[0].slots[0].headingLevel, 1);
  assert.equal(plan.pages[0].slots[1].headingLevel, 2);
  assert.equal(plan.pages[1].slots[0].moduleId, 'about.split');
  assert.equal(plan.pages[1].slots[0].page, 'about');
  assert.equal(plan.pages[1].slots[0].anchorId, plan.pages[1].slots[0].instanceId);
  assert.equal(plan.pages[1].slots[0].fragment, '#' + plan.pages[1].slots[0].instanceId);
  assert.ok(!JSON.stringify(plan).includes('site:northline'));
  assert.ok(!JSON.stringify(plan).includes('scopeKey'));
  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.instances));

  const second = ws5.buildInstancePlan(SIGNAL, { scopeKey: 'site:northline' });
  assert.deepEqual(second, plan, 'same scopeKey must produce identical plan');
  const other = ws5.buildInstancePlan(SIGNAL, { scopeKey: 'site:other' });
  assert.notEqual(other.root.instanceId, plan.root.instanceId);
  assert.notEqual(other.pages[0].slots[0].instanceId, plan.pages[0].slots[0].instanceId);

  const validated = ws5.validateInstancePlan(plan, { spec: SIGNAL, scopeKey: 'site:northline' });
  assert.equal(validated.ok, true, ws5.formatValidationErrors(validated.errors));
  assert.deepEqual(validated.instanceIds, ids);
  const fieldnote = ws5.buildInstancePlan(FIELDS, { scopeKey: 'site:alder-rye' });
  assert.equal(fieldnote.layout, 'single-page');
  assert.equal(fieldnote.pages.length, 1);
  assert.deepEqual(ws5.pageAnchorIds(fieldnote).index, [
    fieldnote.root.instanceId,
    fieldnote.header.instanceId,
    ...fieldnote.pages[0].slots.map(slot => slot.instanceId),
    fieldnote.footer.instanceId
  ]);
  assert.equal(ws5.allInstanceIds(fieldnote).length, fieldnote.instances.length);
});

test('instance plan validation refuses duplicates, substituted IDs, leaks and route/slot mismatches', () => {
  const base = ws5.buildInstancePlan(SIGNAL, { scopeKey: 'site:northline' });

  const duplicate = clone(base);
  const indexSlot = duplicate.pages[0].slots[1];
  const duplicateOf = duplicate.pages[0].slots[0];
  indexSlot.instanceId = duplicateOf.instanceId;
  indexSlot.anchorId = duplicateOf.instanceId;
  indexSlot.fragment = '#' + duplicateOf.instanceId;
  const duplicateResult = ws5.validateInstancePlan(duplicate, { spec: SIGNAL, scopeKey: 'site:northline' });
  assert.equal(duplicateResult.ok, false);
  const duplicateError = duplicateResult.errors.find(error => error.code === 'duplicate_instance_id');
  assert.ok(duplicateError, 'duplicate ID must be refused');
  assert.equal(duplicateError.page, 'index');
  assert.equal(duplicateError.moduleId, 'services.grid');
  assert.equal(duplicateError.moduleIndex, 2);
  assert.ok(duplicateResult.errors.some(error => error.code === 'instance_id_mismatch'));

  const substituted = clone(base);
  substituted.pages[1].slots[0].instanceId = 'lo-000000000000';
  substituted.pages[1].slots[0].anchorId = 'lo-000000000000';
  substituted.pages[1].slots[0].fragment = '#lo-000000000000';
  const substitutedResult = ws5.validateInstancePlan(substituted, { spec: SIGNAL, scopeKey: 'site:northline' });
  assert.equal(substitutedResult.ok, false);
  const mismatch = substitutedResult.errors.find(error => error.code === 'instance_id_mismatch');
  assert.ok(mismatch);
  assert.equal(mismatch.page, 'about');
  assert.equal(mismatch.moduleId, 'about.split');
  assert.equal(mismatch.field, 'instanceId');
  assert.equal(mismatch.path, 'pages[1].slots[0].instanceId');

  const leakedKey = clone(base);
  leakedKey.scopeKey = 'site:northline';
  const leak = ws5.validateInstancePlan(leakedKey, { spec: SIGNAL, scopeKey: 'site:northline' });
  assert.ok(codes(leak).includes('scope_key_leak'));
  const leakedValue = clone(base);
  leakedValue.extra = 'site:northline';
  assert.ok(codes(ws5.validateInstancePlan(leakedValue, { spec: SIGNAL, scopeKey: 'site:northline' })).includes('scope_key_leak'));

  const wrongModule = clone(base);
  wrongModule.pages[0].slots[0].moduleId = 'hero.editorial';
  const swapped = ws5.validateInstancePlan(wrongModule, { spec: SIGNAL, scopeKey: 'site:northline' });
  assert.ok(codes(swapped).includes('slot_module_mismatch'));

  const missingSlot = clone(base);
  missingSlot.pages[0].slots.pop();
  delete missingSlot.instances;
  const missing = ws5.validateInstancePlan(missingSlot, { spec: SIGNAL, scopeKey: 'site:northline' });
  assert.ok(codes(missing).includes('slot_count_mismatch'));
  assert.ok(codes(missing).includes('missing_slot'));

  const extraSlot = clone(base);
  extraSlot.pages[0].slots.push({ ...extraSlot.pages[0].slots[0], slot: 'index:03' });
  delete extraSlot.instances;
  assert.ok(codes(ws5.validateInstancePlan(extraSlot, { spec: SIGNAL, scopeKey: 'site:northline' })).includes('unexpected_slot'));

  const wrongRoute = clone(base);
  wrongRoute.pages[0].path = 'public/contact/index.html';
  assert.ok(codes(ws5.validateInstancePlan(wrongRoute, { spec: SIGNAL, scopeKey: 'site:northline' })).includes('route_mismatch'));

  const badSelector = clone(base);
  badSelector.root.selector = '[data-lo-scope="lo-000000000000"]';
  assert.ok(codes(ws5.validateInstancePlan(badSelector, { spec: SIGNAL, scopeKey: 'site:northline' })).includes('invalid_root_selector'));

  const missingInstances = clone(base);
  missingInstances.instances.pop();
  assert.ok(codes(ws5.validateInstancePlan(missingInstances, { spec: SIGNAL, scopeKey: 'site:northline' })).includes('missing_instance'));

  const badScope = ws5.validateSiteSpec(FIELDS, { scopeKey: 'user@example.com' });
  assert.equal(badScope.ok, false);
  const scopeError = badScope.errors.find(error => error.code === 'invalid_scope_key');
  assert.ok(scopeError);
  assert.equal(scopeError.field, 'scopeKey');
  assert.ok(!scopeError.message.includes('user@example.com'));
  assert.ok(!JSON.stringify(badScope).includes('user@example.com'));
  const secretScope = ws5.validateSiteSpec(FIELDS, { scopeKey: 'site:token-ghp_aaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(secretScope.ok, false);
  assert.equal(secretScope.errors.find(error => error.code === 'invalid_scope_key').field, 'scopeKey');
  assert.ok(!JSON.stringify(secretScope.errors).includes('ghp_'));
});

test('flat instance entries must match the identity of their own canonical slot', () => {
  const base = ws5.buildInstancePlan(SIGNAL, { scopeKey: 'site:northline' });
  const options = { spec: SIGNAL, scopeKey: 'site:northline' };
  assert.equal(ws5.validateInstancePlan(clone(base), options).ok, true);

  const swap = (left, right, field) => {
    const plan = clone(base);
    const [a, b] = [plan.instances[left], plan.instances[right]];
    [a[field], b[field]] = [b[field], a[field]];
    return plan;
  };
  const swappedIds = ws5.validateInstancePlan(swap(0, 1, 'instanceId'), options);
  assert.equal(swappedIds.ok, false);
  assert.deepEqual(swappedIds.errors.map(error => [error.code, error.path]), [
    ['instance_slot_mismatch', 'instances[0].instanceId'],
    ['instance_slot_mismatch', 'instances[1].instanceId']
  ]);
  assert.equal(ws5.validateInstancePlan(swap(0, 1, 'instanceId')).ok, false, 'refused without spec or scopeKey too');
  assert.equal(ws5.validateInstancePlan(swap(2, 3, 'instanceId'), options).ok, false);
  assert.equal(ws5.validateInstancePlan(swap(2, 3, 'slot'), options).ok, false);

  for (const field of ['moduleId', 'moduleIndex', 'page', 'kind', 'family', 'landmark', 'headingLevel']) {
    for (const index of base.instances.keys()) {
      const plan = clone(base);
      plan.instances[index][field] = 'tampered';
      const result = ws5.validateInstancePlan(plan, options);
      assert.deepEqual(codes(result), ['instance_slot_mismatch'], field + ' at ' + index);
      assert.equal(result.errors[0].path, 'instances[' + index + '].' + field);
    }
  }
});

test('asset metadata errors redact secret-like values', () => {
  const token = 'ghp_' + 'a'.repeat(36);
  const record = { ...clone(ASSETS[0]), path: token };
  const result = ws5.validateAssetMetadata([record, record]);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('duplicate_asset_path'));
  assert.ok(!JSON.stringify(result).includes(token));
});

test('route plans enforce the static allowlist per layout', () => {
  const single = ws5.buildRoutePlan('single-page');
  assert.equal(single.schema, ws5.ROUTE_PLAN_SCHEMA);
  assert.equal(single.pages.length, 1);
  assert.deepEqual(single.pages.map(page => page.filePath), ['public/index.html']);
  assert.equal(single.pages[0].localPath, 'index.html');
  assert.equal(ws5.validateRoutePlan(single).ok, true);

  const multi = ws5.buildRoutePlan('multi-page');
  assert.deepEqual(multi.pages.map(page => page.filePath), ROUTE_RULES.outputsByLayout['multi-page']);
  assert.deepEqual(multi.pages.map(page => page.urlPath), ['/', '/about/', '/services/', '/contact/']);
  assert.equal(ws5.validateRoutePlan(multi).ok, true);
  assert.equal(ws5.validateRoutes('multi-page').ok, true);
  assert.equal(ws5.validateRoutes({ layout: 'single-page' }).plan.pages.length, 1);
  assert.equal(ws5.validateRoutes('tri-page').errors[0].code, 'unsupported_layout');
  assert.throws(() => ws5.buildRoutePlan('tri-page'), error => error.code === 'unsupported_layout');

  const tampered = clone(multi);
  tampered.pages.pop();
  const countErrors = codes(ws5.validateRoutePlan(tampered));
  assert.ok(countErrors.includes('route_count_mismatch'));
  const unsafe = clone(multi);
  unsafe.pages[1].filePath = 'public/../x.html';
  unsafe.pages[1].urlPath = '/about/?x=1';
  const unsafeCodes = codes(ws5.validateRoutePlan(unsafe));
  assert.ok(unsafeCodes.includes('route_not_allowlisted'));
  assert.ok(unsafeCodes.includes('route_mismatch'));
  const badLayout = ws5.validateRoutePlan({ ...clone(multi), layout: 'tri-page' });
  assert.ok(codes(badLayout).includes('unsupported_layout'));
});

test('internal route, fragment and mailto links validate positive and negative cases', () => {
  const multiPlan = ws5.buildInstancePlan(SIGNAL, { scopeKey: 'site:northline' });
  const aboutRoute = ws5.validateInternalLink('/about/', { layout: 'multi-page', currentPage: 'index' });
  assert.equal(aboutRoute.ok, true);
  assert.equal(aboutRoute.kind, 'route');
  assert.equal(aboutRoute.targetPage, 'about');
  assert.equal(aboutRoute.routeId, 'about');
  const alias = ws5.validateInternalLink('/about/index.html', { layout: 'multi-page', currentPage: 'index' });
  assert.equal(alias.ok, true);
  assert.equal(alias.aliasUsed, true);
  assert.equal(alias.normalized, '/about/');
  assert.equal(ws5.validateInternalLink('/', { layout: 'single-page', currentPage: 'index' }).ok, true);
  assert.equal(ws5.validateInternalLink('/index.html', { layout: 'single-page', currentPage: 'index' }).ok, true);

  const main = ws5.validateInternalLink('#main', { layout: 'single-page', currentPage: 'index' });
  assert.equal(main.ok, true);
  assert.equal(main.anchorId, 'main');
  const contentAnchor = '#' + multiPlan.pages[1].slots[0].instanceId;
  const anchored = ws5.validateInternalLink(contentAnchor, { plan: multiPlan, currentPage: 'about' });
  assert.equal(anchored.ok, true, ws5.formatValidationErrors(anchored.errors));
  assert.equal(anchored.anchorId, multiPlan.pages[1].slots[0].instanceId);
  const sharedHeader = '#' + multiPlan.header.instanceId;
  assert.equal(ws5.validateInternalLink(sharedHeader, { plan: multiPlan, currentPage: 'contact' }).ok, true);
  const fieldnotePlan = ws5.buildInstancePlan(FIELDS, { scopeKey: 'site:alder-rye' });
  assert.equal(
    ws5.validateInternalLink('#' + fieldnotePlan.pages[0].slots[2].instanceId, { plan: fieldnotePlan, currentPage: 'index' }).ok,
    true
  );

  const mailto = ws5.validateInternalLink('mailto:hello@alder-rye.example', { allowMailto: true });
  assert.equal(mailto.ok, true);
  assert.equal(mailto.kind, 'mailto');

  const negatives = [
    ['/', { layout: 'single-page', currentPage: 'index' }, null],
    ['/about/', { layout: 'single-page', currentPage: 'index' }, 'route_not_emitted'],
    ['/pricing/', { layout: 'multi-page', currentPage: 'index' }, 'route_not_allowlisted'],
    ['/about/?x=1', { layout: 'multi-page', currentPage: 'index' }, 'route_query_or_hash_forbidden'],
    ['/about/#main', { layout: 'multi-page', currentPage: 'index' }, 'route_query_or_hash_forbidden'],
    ['/../index.html', { layout: 'multi-page', currentPage: 'index' }, 'unsafe_route_path'],
    ['/%2e%2e/index.html', { layout: 'multi-page', currentPage: 'index' }, 'unsafe_route_path'],
    ['https://evil.example/', { layout: 'single-page', currentPage: 'index' }, 'external_link_not_allowed'],
    ['//evil.example/', { layout: 'single-page', currentPage: 'index' }, 'external_link_not_allowed'],
    ['javascript:alert(1)', { layout: 'single-page', currentPage: 'index' }, 'forbidden_scheme'],
    ['data:text/html,hi', { layout: 'single-page', currentPage: 'index' }, 'forbidden_scheme'],
    ['/assets/' + 'a'.repeat(64) + '.png', { layout: 'single-page', currentPage: 'index' }, 'assets_disabled'],
    ['#nav', { layout: 'single-page', currentPage: 'index' }, 'invalid_fragment'],
    ['#lo-000000000000', { layout: 'single-page', currentPage: 'index' }, 'fragment_anchor_unresolved'],
    ['#lo-000000000000', { plan: multiPlan, currentPage: 'index' }, 'fragment_anchor_not_found'],
    [contentAnchor, { plan: multiPlan, currentPage: 'services' }, 'fragment_anchor_not_found'],
    ['mailto:hello@alder-rye.example', { layout: 'single-page', currentPage: 'index' }, 'mailto_not_allowed'],
    ['mailto:bad@', { layout: 'single-page', currentPage: 'index', allowMailto: true }, 'invalid_mailto'],
    ['about/', { layout: 'multi-page', currentPage: 'index' }, 'route_not_allowlisted'],
    ['/about/ /', { layout: 'multi-page', currentPage: 'index' }, 'invalid_link_characters'],
    ['', { layout: 'single-page', currentPage: 'index' }, 'invalid_link']
  ];
  for (const [href, options, expectedCode] of negatives) {
    const result = ws5.validateInternalLink(href, options);
    if (expectedCode === null) {
      assert.equal(result.ok, true, href);
      continue;
    }
    assert.equal(result.ok, false, href + ' should be refused');
    assert.ok(result.errors.some(error => error.code === expectedCode), href + ' expected ' + expectedCode + ' got ' + result.errors.map(error => error.code).join(','));
  }
  const secret = ws5.validateInternalLink('https://evil.example/ghp_aaaaaaaaaaaaaaaaaaaaaaaa', { layout: 'single-page' });
  assert.equal(secret.ok, false);
  assert.equal(secret.href, null);
  assert.equal(secret.errors[0].code, 'secret_detected');
  assert.ok(!JSON.stringify(secret).includes('ghp_'));
});

test('link sets and spec-integrated link validation aggregate descriptive errors', () => {
  const plan = ws5.buildInstancePlan(FIELDS, { scopeKey: 'site:alder-rye' });
  const anchor = '#' + plan.pages[0].slots[1].instanceId;
  const good = ws5.validateLinkSet([
    { page: 'index', href: '/', field: 'nav.home', moduleIndex: 0, moduleId: 'header.centered' },
    { page: 'index', href: '#main', field: 'skip' },
    { page: 'index', href: anchor, field: 'cta.link', moduleIndex: 3, moduleId: 'about.prose' }
  ], { spec: FIELDS, plan, layout: 'single-page' });
  assert.equal(good.ok, true, ws5.formatValidationErrors(good.errors));
  assert.equal(good.results.length, 3);

  const mixed = ws5.validateLinkSet([
    { page: 'index', href: '/about/', field: 'nav.about', moduleIndex: 0, moduleId: 'header.centered' },
    { page: 'index', href: 'https://evil.example', field: 'cta.action', moduleIndex: 3, moduleId: 'about.prose' },
    { page: 'about', href: '#main', field: 'nav.about' },
    { page: 'index', href: '#main', field: 'ok', extra: true }
  ], { spec: FIELDS, layout: 'single-page' });
  assert.equal(mixed.ok, false);
  const notEmitted = mixed.errors.find(error => error.code === 'route_not_emitted');
  assert.ok(notEmitted);
  assert.equal(notEmitted.page, 'index');
  assert.equal(notEmitted.moduleIndex, 0);
  assert.equal(notEmitted.moduleId, 'header.centered');
  assert.equal(notEmitted.field, 'nav.about');
  assert.equal(notEmitted.path, 'links[0].href');
  const external = mixed.errors.find(error => error.code === 'external_link_not_allowed');
  assert.ok(external);
  assert.equal(external.moduleIndex, 3);
  assert.equal(external.page, 'index');
  assert.ok(mixed.errors.some(error => error.code === 'page_not_emitted' && error.page === 'about'));
  assert.ok(mixed.errors.some(error => error.code === 'unknown_link_field'));
  assert.equal(ws5.validateLinkSet('nope').errors[0].code, 'invalid_links');
  assert.equal(ws5.validateLinkSet(['nope']).errors[0].code, 'invalid_link_entry');

  const withLinks = ws5.validateSiteSpec(FIELDS, {
    scopeKey: 'site:alder-rye',
    links: [
      { page: 'index', href: '/', field: 'nav.home' },
      { page: 'index', href: 'https://evil.example', field: 'footer.cta' }
    ]
  });
  assert.equal(withLinks.ok, false);
  const linkError = withLinks.errors.find(error => error.code === 'external_link_not_allowed');
  assert.ok(linkError);
  assert.equal(linkError.page, 'index');
  assert.equal(linkError.field, 'footer.cta');
  assert.equal(linkError.path, 'spec.links[1].href');
  assert.equal(withLinks.linkResults.length, 2);
  assert.equal(withLinks.instancePlan !== null, true);

  const noScope = ws5.validateSiteSpec(FIELDS, {
    links: [{ page: 'index', href: '#lo-000000000000', field: 'cta.link' }]
  });
  assert.ok(noScope.errors.some(error => error.code === 'fragment_anchor_unresolved'));
});

test('asset declarations, references and admission are refused while metadata validates', () => {
  assert.equal(ws5.validateSpecAssets({ assets: [] }).errors[0].code, 'assets_not_supported');
  assert.equal(ws5.validateSpecAssets({ assets: [] }).errors[0].field, 'assets');
  assert.equal(ws5.validateSpecAssets({ assets: [] }).errors[0].path, 'spec.assets');
  assert.equal(ws5.validateSpecAssets({ name: 'ok' }).ok, true);
  const specWithAssets = { ...clone(FIELDS), assets: [{ path: '/assets/' + 'a'.repeat(64) + '.png' }] };
  const result = ws5.validateSiteSpec(specWithAssets);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.code === 'assets_not_supported' && error.field === 'assets'));
  assert.ok(result.errors.some(error => error.code === 'unknown_field' && error.field === 'assets'));

  const validPath = '/assets/' + 'a'.repeat(64) + '.png';
  const disabled = ws5.validateAssetReference(validPath);
  assert.equal(disabled.ok, false);
  assert.equal(disabled.disabled, true);
  assert.equal(disabled.admitted, false);
  assert.ok(codes(disabled).includes('assets_disabled'));
  const svg = ws5.validateAssetReference('/assets/' + 'a'.repeat(64) + '.svg');
  assert.ok(codes(svg).includes('asset_extension_forbidden'));
  assert.ok(codes(svg).includes('assets_disabled'));
  const remote = ws5.validateAssetReference('https://cdn.example/image.png');
  assert.equal(remote.ok, false);
  assert.ok(codes(remote).includes('remote_asset_not_allowed'));
  assert.ok(!JSON.stringify(remote).includes('cdn.example'));
  assert.ok(codes(ws5.validateAssetReference('//cdn.example/image.png')).includes('remote_asset_not_allowed'));
  assert.ok(codes(ws5.validateAssetReference('data:image/png;base64,AAAA')).includes('forbidden_asset_scheme'));
  assert.ok(codes(ws5.validateAssetReference('javascript:alert(1)')).includes('forbidden_asset_scheme'));
  assert.ok(codes(ws5.validateAssetReference('/assets/x.png background:url(x)')).includes('forbidden_asset_pattern'));
  assert.ok(codes(ws5.validateAssetReference('/assets/' + 'a'.repeat(64) + '.png?token=ghp_aaaaaaaaaaaaaaaaaaaaaaaa')).includes('secret_detected'));
  assert.ok(codes(ws5.validateAssetReference('image.png')).includes('invalid_asset_path'));
  assert.ok(codes(ws5.validateAssetReference('')).includes('invalid_asset_reference'));

  const metadata = ws5.validateAssetMetadata(ASSETS);
  assert.equal(metadata.ok, true, ws5.formatValidationErrors(metadata.errors));
  assert.equal(metadata.pipelineEnabled, false);
  const badRecords = clone(ASSETS);
  badRecords[0].extension = 'svg';
  badRecords[0].sha256 = 'b'.repeat(64);
  badRecords[1].rights.basis = 'scraped';
  badRecords.push({
    path: validPath,
    sha256: 'a'.repeat(64),
    bytes: 99999999,
    mediaType: 'image/png',
    extension: 'png',
    altText: '<b>bad</b>',
    rights: { basis: 'original', holder: 'x', license: 'own-work', evidence: null },
    status: 'pending',
    provenance: { source: 'x', recordedAt: '2026-12-30' },
    remoteUrl: 'https://evil.example/x.png'
  });
  const badMetadata = ws5.validateAssetMetadata(badRecords);
  assert.equal(badMetadata.ok, false);
  const badCodes = codes(badMetadata);
  for (const code of ['asset_extension_forbidden', 'asset_digest_mismatch', 'invalid_rights_basis', 'asset_too_large', 'unknown_asset_field']) {
    assert.ok(badCodes.includes(code), 'expected ' + code + ' in ' + badCodes.join(','));
  }

  let callbacks = 0;
  const withCallback = clone(ASSETS);
  withCallback[0].onAdmit = () => { callbacks += 1; return true; };
  const admission = ws5.validateAssets(withCallback);
  assert.equal(admission.ok, false);
  assert.equal(admission.disabled, true);
  assert.deepEqual(admission.admitted, []);
  assert.ok(codes(admission).includes('assets_disabled'));
  assert.ok(codes(admission).includes('unknown_asset_field'));
  assert.equal(callbacks, 0, 'validation must never invoke an object callback');
  const approvedOnly = ws5.validateAssets(ASSETS);
  assert.equal(approvedOnly.ok, false);
  assert.deepEqual(approvedOnly.admitted, []);
  assert.ok(codes(approvedOnly).includes('assets_disabled'));
  assert.ok(codes(approvedOnly).includes('asset_not_approved'));
  assert.equal(ws5.validateAssets(ASSETS).metadataOk, false, 'pending asset is not approved');
  assert.equal(ws5.validateAssets([ASSETS[1]]).metadataOk, true);
});
