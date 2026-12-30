// WS11 accepted M2 baseline and repository evidence tests (hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  WS11_BASELINE_SCHEMA,
  WS11_BASELINE_VERSION,
  WS11_FOUNDATION_VARIANT_IDS,
  baselineFlattenedChecks,
  buildM2BaselineReport,
  computeBaselineDigest,
  evaluateM2Baseline,
  snapshotM2Baseline
} from '../../src/ws11-confirm/index.mjs';
import {
  collectRepositoryEvidence
} from '../../src/ws11-confirm/repository.mjs';

const clone = value => JSON.parse(JSON.stringify(value));

test('live M2 baseline confirms accepted versions, conventions facts and all first 10 variants', () => {
  const snapshot = snapshotM2Baseline();
  const report = buildM2BaselineReport();
  assert.equal(report.schema, WS11_BASELINE_SCHEMA);
  assert.equal(report.version, WS11_BASELINE_VERSION);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.status, 'baseline-confirmed');
  assert.equal(report.sections.versions.ok, true);
  assert.equal(report.sections.variants.ok, true);
  assert.equal(report.sections.versions.failed, 0);
  assert.equal(report.sections.variants.failed, 0);
  assert.equal(report.sections.variants.foundationVariantCount, 10);
  assert.equal(report.plannedVariantCount, 25);
  assert.deepEqual(report.foundationVariants.map(entry => entry.id), [...WS11_FOUNDATION_VARIANT_IDS]);
  assert.equal(report.summary.versionChecks, 57);
  assert.equal(report.summary.variantChecks, 85);
  assert.equal(report.summary.failed, 0);
  assert.equal(report.foundationVariants.every(entry => entry.library === 'ws7-implement' || entry.library === 'ws8-implement'), true);
  assert.equal(report.foundationVariants.every(entry => entry.bindings.length > 0 && entry.presetSupport.length === 2), true);
  assert.equal(snapshot.ws5.defaultRegistryModuleCount, 14);
  assert.equal(snapshot.ws8.registryModuleCount, 19);
  assert.equal(snapshot.ws9.viewportWidths.join(','), '375,768,1440');
  assert.equal(snapshot.ws10.ownerDecisions.includes('approved'), true);

  const frozen = clone(report);
  assert.equal(JSON.stringify(evaluateM2Baseline(snapshot)), JSON.stringify(frozen));
  assert.equal(computeBaselineDigest(report), computeBaselineDigest(evaluateM2Baseline(snapshot)));
  assert.match(computeBaselineDigest(report), /^[a-f0-9]{64}$/);
  const changed = clone(report);
  changed.summary.versionChecks = 1;
  assert.notEqual(computeBaselineDigest(report), computeBaselineDigest(changed));
  assert.throws(() => computeBaselineDigest(null), /digest requires/i);

  const flattened = baselineFlattenedChecks(report);
  assert.equal(flattened.length, report.sections.versions.checkCount + report.sections.variants.checkCount);
  assert.equal(flattened.every(check => check.ok), true);
});

test('baseline refuses version drift, missing or out-of-order variants, extra default registry modules and missing renderers', () => {
  const base = snapshotM2Baseline();

  const wrongVersion = clone(base);
  wrongVersion.ws7.version = 2;
  const wrongVersionReport = evaluateM2Baseline(wrongVersion);
  assert.equal(wrongVersionReport.ok, false);
  assert.equal(wrongVersionReport.sections.versions.ok, false);
  assert.ok(wrongVersionReport.errors.some(error => error.path === 'ws7-implement.version'));

  const wrongTokenCount = clone(base);
  wrongTokenCount.ws4.tokenCount = 62;
  assert.equal(evaluateM2Baseline(wrongTokenCount).ok, false);
  assert.ok(evaluateM2Baseline(wrongTokenCount).errors.some(error => error.path === 'ws4-design-system.tokenCount'));

  const wrongFields = clone(base);
  wrongFields.ws5.fieldTypeIds = wrongFields.ws5.fieldTypeIds.filter(type => type !== 'objectList');
  assert.equal(evaluateM2Baseline(wrongFields).sections.versions.ok, false);

  const wrongWorkflow = clone(base);
  wrongWorkflow.ws10.requiredCheckIds = wrongWorkflow.ws10.requiredCheckIds.filter(id => id !== 'full-existing-suite');
  assert.equal(evaluateM2Baseline(wrongWorkflow).sections.versions.ok, false);

  const missingDescriptor = clone(base);
  delete missingDescriptor.descriptors.ws8['faq.accordion'];
  const missingDescriptorReport = evaluateM2Baseline(missingDescriptor);
  assert.equal(missingDescriptorReport.ok, false);
  assert.equal(missingDescriptorReport.sections.variants.ok, false);
  assert.ok(missingDescriptorReport.errors.some(error => error.path.includes('faq.accordion.present')));

  const wrongOrder = clone(base);
  wrongOrder.descriptors.ws7['hero.split'].order = null;
  assert.ok(evaluateM2Baseline(wrongOrder).errors.some(error => error.path.includes('hero.split.slotOrder')));

  const wrongShellSlot = clone(base);
  wrongShellSlot.descriptors.ws7['navigation.classic'].shellSlot = 'footer';
  assert.ok(evaluateM2Baseline(wrongShellSlot).errors.some(error => error.path.includes('navigation.classic.slotOrder')));

  const extraDefault = clone(base);
  extraDefault.ws5.defaultRegistryModuleIds = [...extraDefault.ws5.defaultRegistryModuleIds, 'features.card-grid'];
  const extraDefaultReport = evaluateM2Baseline(extraDefault);
  assert.equal(extraDefaultReport.sections.variants.ok, false);
  assert.ok(extraDefaultReport.errors.some(error => error.path === 'variants.default-registry-frozen'));

  const missingRenderer = clone(base);
  missingRenderer.ws8.rendererIds = missingRenderer.ws8.rendererIds.filter(id => id !== 'gallery.grid');
  assert.ok(evaluateM2Baseline(missingRenderer).errors.some(error => error.path === 'variant.gallery.grid.renderer'));

  const wrongFoundationList = clone(base);
  wrongFoundationList.ws7.variantIds = wrongFoundationList.ws7.variantIds.filter(id => id !== 'footer.simple');
  assert.equal(evaluateM2Baseline(wrongFoundationList).sections.variants.ok, false);

  const wrongBindings = clone(base);
  wrongBindings.descriptors.ws7['navigation.classic'].bindings = [];
  assert.ok(evaluateM2Baseline(wrongBindings).errors.some(error => error.path.includes('navigation.classic.bindings')));

  const badAssets = clone(base);
  badAssets.descriptors.ws8['gallery.grid'].requires.assets = 'image';
  assert.ok(evaluateM2Baseline(badAssets).errors.some(error => error.path.includes('gallery.grid.assets')));

  const invalid = evaluateM2Baseline(null);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.length > 0);
});

test('repository evidence confirms M2 layouts, fixtures, browser evidence, package conventions and path isolation', () => {
  const first = collectRepositoryEvidence();
  const second = collectRepositoryEvidence();
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(first.ok, true, JSON.stringify(first.checks.filter(check => !check.ok)));
  assert.equal(first.schema, 'launch-and-own/ws11-repository-evidence');
  assert.equal(first.version, 1);
  assert.deepEqual(first.summary.missingSlices, []);
  assert.equal(first.summary.ws7FixtureCaseCount, 5);
  assert.equal(first.summary.ws8FixtureDistinctVariantCount, 5);
  assert.equal(first.summary.ws9ExampleVariantCount, 10);
  assert.equal(first.summary.screenshotCount, 15);
  assert.equal(first.summary.browserEvidencePassed, 15);
  assert.ok(first.summary.ws11TestFileCount >= 1);
  for (const id of [
    'm2-slices-layout',
    'm2-fixtures-and-evidence',
    'package-conventions',
    'ci-conventions',
    'm2-pure-core-boundary',
    'planned-path-isolation',
    'ws11-slice-present',
    'ws11-tests-present'
  ]) {
    assert.ok(first.checks.some(entry => entry.id === id && entry.ok), 'repository check missing or failed: ' + id);
  }
  assert.equal(first.summary.failed, 0);

  const temporary = mkdtempSync(join(tmpdir(), 'ws11-empty-root-'));
  try {
    const empty = collectRepositoryEvidence(temporary);
    assert.equal(empty.ok, false);
    assert.deepEqual(empty.summary.missingSlices, ['WS5', 'WS6', 'WS7', 'WS8', 'WS9', 'WS10']);
    assert.equal(empty.summary.ws9ExampleVariantCount, 0);
    assert.equal(empty.summary.screenshotCount, 0);
    assert.equal(empty.checks.find(entry => entry.id === 'package-conventions').ok, false);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
