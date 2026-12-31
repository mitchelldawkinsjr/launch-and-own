// WS20 snapshot tests (M4 hub #313): pin the machine-readable catalog summary,
// generated preview config, isolated module previews and preview file manifest.
// Stale or substituted snapshot evidence is refused by the pure validators.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws20 from '../../src/ws20-local/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));
const snapshots = ws20.buildWs20Snapshots();
const catalog = ws20.buildWs20Catalog();
const registry = ws20.buildWs20Registry({ catalog });
const config = catalog.generatedConfig;
const bundle = ws20.composeWs20Preview();
const clone = value => JSON.parse(JSON.stringify(value));

function stableStringify(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

test('catalog summary snapshot matches the committed deterministic evidence', () => {
  const committed = readJson('packages/site-spec/test/ws20-local/snapshots/catalog-summary.snapshot.json');
  const current = snapshots.catalogSummary;
  assert.equal(stableStringify(current), read('packages/site-spec/test/ws20-local/snapshots/catalog-summary.snapshot.json'));
  assert.deepEqual(current, committed);
  assert.equal(committed.variants.length, 35);
  assert.equal(committed.fixtures.caseCount, 70);
  assert.equal(committed.variantCount, 35);
  assert.equal(committed.catalogDigest, catalog.catalogDigest);
  assert.equal(committed.registryDigest, registry.registryDigest);
});

test('generated preview config snapshot matches the committed deterministic evidence', () => {
  const committed = readJson('packages/site-spec/test/ws20-local/snapshots/preview-config.snapshot.json');
  assert.equal(stableStringify(config), read('packages/site-spec/test/ws20-local/snapshots/preview-config.snapshot.json'));
  assert.deepEqual(config, committed);
  assert.equal(committed.configDigest, config.configDigest);
  assert.equal(committed.sites.length, 6);
  assert.equal(committed.summary.pageCount, 23);
  assert.equal(ws20.validateWs20PreviewConfig(committed, { expectedDigest: committed.configDigest }).ok, true);
});

test('isolated module preview snapshot matches all 70 deterministic fixture renders', () => {
  const committed = readJson('packages/site-spec/test/ws20-local/snapshots/module-previews.snapshot.json');
  const current = snapshots.modulePreviews;
  assert.equal(stableStringify(current), read('packages/site-spec/test/ws20-local/snapshots/module-previews.snapshot.json'));
  assert.equal(committed.caseCount, 70);
  assert.equal(committed.variantCount, 35);
  assert.equal(committed.previews.length, 70);
  assert.equal(committed.previews.every(entry => Object.values(entry.checks).every(Boolean)), true);
  assert.deepEqual([...new Set(committed.previews.map(entry => entry.moduleId))].length, 35);
});

test('preview file manifest snapshot matches the exact composed local preview bundle', () => {
  const committed = readJson('packages/site-spec/test/ws20-local/snapshots/preview-files.snapshot.json');
  const current = snapshots.previewFiles;
  assert.equal(stableStringify(current), read('packages/site-spec/test/ws20-local/snapshots/preview-files.snapshot.json'));
  assert.equal(committed.previewDigest, bundle.previewDigest);
  assert.equal(committed.summary.fileCount, bundle.files.length);
  assert.equal(committed.files.length, bundle.files.length);
  assert.equal(committed.files.filter(entry => entry.kind === 'page').length, 23);
  assert.equal(committed.files.filter(entry => entry.kind === 'module-preview').length, 70);
  assert.equal(committed.files.filter(entry => entry.kind === 'seo-sitemap').length, 6);
  assert.equal(committed.files.filter(entry => entry.kind === 'seo-robots').length, 6);
  assert.equal(ws20.validateWs20PreviewBundle(bundle, { expectedPreviewDigest: committed.previewDigest }).ok, true);
});

test('snapshot evidence refuses stale, substituted or tampered snapshots without callbacks', () => {
  const staleConfig = ws20.validateWs20PreviewConfig(config, { expectedDigest: 'f'.repeat(64) });
  assert.equal(staleConfig.ok, false);
  assert.ok(staleConfig.errors.some(entry => entry.code === 'stale_preview_config_digest'));

  const tamperedConfig = clone(config);
  tamperedConfig.sites[0].label = 'Substituted label';
  const tamperedResult = ws20.validateWs20PreviewConfig(tamperedConfig);
  assert.equal(tamperedResult.ok, false);
  assert.ok(tamperedResult.errors.some(entry => entry.code === 'config_digest_mismatch'));

  const substitutedBundle = clone(bundle);
  substitutedBundle.files[0].content = substitutedBundle.files[0].content.replace('WS20 local', 'Changed');
  substitutedBundle.files[0].sha256 = '0'.repeat(64);
  const bundleResult = ws20.validateWs20PreviewBundle(substitutedBundle);
  assert.equal(bundleResult.ok, false);
  assert.ok(bundleResult.errors.some(entry => entry.code === 'preview_file_digest_mismatch'));
  assert.ok(bundleResult.errors.some(entry => entry.code === 'preview_bundle_digest_mismatch'));

  let called = 0;
  const staleBundle = ws20.validateWs20PreviewBundle(bundle, { expectedPreviewDigest: '0'.repeat(64) });
  assert.equal(staleBundle.ok, false);
  assert.ok(staleBundle.errors.some(entry => entry.code === 'stale_preview_bundle_digest'));
  assert.throws(() => ws20.validateWs20PreviewBundle(bundle, {
    onValid: () => { called += 1; }
  }), /Unknown validateWs20PreviewBundle option/);
  assert.equal(called, 0);
});
