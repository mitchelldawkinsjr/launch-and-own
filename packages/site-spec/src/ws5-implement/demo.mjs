#!/usr/bin/env node
// WS5 runnable demo adapter (Node-only, M2 hub #313, work thread #331).
//
// Runs the pure WS5 validator/registry/schema/routes/assets slice against the
// repository's frozen WS2 fixtures and representative negative inputs, then
// prints deterministic JSON evidence. It performs no writes, network calls,
// provider calls or callbacks.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ws5 from './index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/ws2-define', name), 'utf8'));
const fixtures = {
  fieldnote: fixture('site-spec-v2.fieldnote.json'),
  signal: fixture('site-spec-v2.signal.json'),
  legacy: fixture('site-spec-legacy.json')
};
const clone = value => JSON.parse(JSON.stringify(value));

const fieldnote = ws5.validateSiteSpec(fixtures.fieldnote, { scopeKey: 'site:alder-rye' });
const signal = ws5.validateSiteSpec(fixtures.signal, {
  scopeKey: 'site:northline',
  links: [
    { page: 'index', href: '/about/', field: 'nav.about', moduleIndex: 0, moduleId: 'header.bar' },
    { page: 'about', href: '#main', field: 'skip' }
  ]
});
const legacy = ws5.validateSiteSpec(fixtures.legacy);
const unsupported = ws5.validateSiteSpec({ ...fixtures.fieldnote, version: 3 });

const invalidSpec = clone(fixtures.fieldnote);
invalidSpec.services = ['Morning pastries', 'x'.repeat(90)];
invalidSpec.contactEmail = 'not-an-email';
invalidSpec.modules[1] = { id: 'hero.editorial', extraField: true };
invalidSpec.modules.push({ id: 'carousel.auto' });
const invalid = ws5.validateSiteSpec(invalidSpec, { scopeKey: 'site:alder-rye' });

const badLinks = ws5.validateLinkSet([
  { page: 'index', href: '/about/', field: 'nav.about' },
  { page: 'index', href: 'https://evil.example', field: 'cta.action' },
  { page: 'index', href: '#lo-000000000000', field: 'anchor.missing' }
], { spec: fixtures.fieldnote, plan: fieldnote.instancePlan, layout: 'single-page' });

const assetRecords = JSON.parse(
  readFileSync(join(ROOT, 'tests/fixtures/ws3-define/asset-records.json'), 'utf8')
).records;
const assets = ws5.validateAssets(assetRecords);
const assetReference = ws5.validateAssetReference('https://cdn.example/image.png');

const badModuleError = invalid.errors.find(error =>
  error.code === 'service_too_long' && error.moduleId === 'services.stack'
);
const unknownModuleError = invalid.errors.find(error => error.code === 'unknown_module_id');

const checks = {
  fieldnoteValid: fieldnote.ok && fieldnote.errors.length === 0 && fieldnote.modules.length === 6,
  signalValid: signal.ok && signal.errors.length === 0 && signal.pages.length === 4,
  signalLinksValid: signal.linkResults.length === 2 && signal.linkResults.every(result => result.ok),
  legacyPassthrough: legacy.ok && legacy.mode === 'legacy-passthrough' && legacy.specVersion === 1,
  unsupportedVersionRefused: !unsupported.ok && unsupported.errors[0].code === 'unsupported_site_spec_version',
  invalidSpecRefused: !invalid.ok && Boolean(badModuleError) && Boolean(unknownModuleError),
  descriptiveContext: Boolean(badModuleError) &&
    badModuleError.page === 'index' &&
    badModuleError.moduleIndex === 2 &&
    badModuleError.moduleId === 'services.stack' &&
    badModuleError.field === 'services[1]' &&
    badModuleError.path === 'spec.modules[2].props.services[1]',
  badLinksRefused: !badLinks.ok &&
    badLinks.errors.some(error => error.code === 'route_not_emitted') &&
    badLinks.errors.some(error => error.code === 'external_link_not_allowed') &&
    badLinks.errors.some(error => error.code === 'fragment_anchor_not_found'),
  assetsRefused: !assets.ok && assets.admitted.length === 0 &&
    assets.errors.some(error => error.code === 'assets_disabled') &&
    !assetReference.ok && assetReference.errors.some(error => error.code === 'remote_asset_not_allowed')
};
const ok = Object.values(checks).every(Boolean);

const output = {
  schema: 'launch-and-own/ws5-demo',
  version: 1,
  ok,
  registry: ws5.describeRegistry(ws5.DEFAULT_MODULE_REGISTRY),
  checks,
  examples: {
    fieldnote: {
      ok: fieldnote.ok,
      specVersion: fieldnote.specVersion,
      mode: fieldnote.mode,
      modules: fieldnote.modules.map(entry => ({ index: entry.index, id: entry.id, page: entry.page })),
      pages: fieldnote.pages.map(page => page.page),
      uniqueInstanceIds: new Set(fieldnote.instancePlan.instances.map(entry => entry.instanceId)).size,
      instanceCount: fieldnote.instancePlan.instances.length
    },
    signal: {
      ok: signal.ok,
      specVersion: signal.specVersion,
      pages: signal.pages.map(page => page.page),
      routePlan: signal.routePlan.pages.map(page => page.filePath),
      instanceCount: signal.instancePlan.instances.length,
      linkResults: signal.linkResults.map(result => ({
        ok: result.ok,
        kind: result.kind,
        normalized: result.normalized,
        targetPage: result.targetPage
      }))
    },
    legacy: {
      ok: legacy.ok,
      mode: legacy.mode,
      specVersion: legacy.specVersion,
      renderer: legacy.renderer
    },
    unsupported: {
      ok: unsupported.ok,
      mode: unsupported.mode,
      code: unsupported.errors[0]?.code ?? null
    },
    invalid: {
      ok: invalid.ok,
      errorCount: invalid.errors.length,
      errors: invalid.errors.slice(0, 8).map(error => ({
        code: error.code,
        page: error.page,
        moduleIndex: error.moduleIndex,
        moduleId: error.moduleId,
        field: error.field,
        path: error.path
      })),
      formatted: invalid.errors.slice(0, 4).map(ws5.formatValidationError)
    },
    badLinks: {
      ok: badLinks.ok,
      codes: badLinks.errors.map(error => error.code)
    },
    assets: {
      ok: assets.ok,
      admitted: assets.admitted.length,
      codes: assets.errors.slice(0, 4).map(error => error.code),
      referenceCode: assetReference.errors[0]?.code ?? null
    }
  }
};

console.log(JSON.stringify(output, null, 2));
if (!ok) process.exitCode = 1;
