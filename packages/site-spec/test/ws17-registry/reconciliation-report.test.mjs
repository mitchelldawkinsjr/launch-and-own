// WS17 reconciliation report tests: eight validation sections, token contrast
// across every preset/mode/density, duplicate detection, deterministic digest,
// stale/substituted report refusal and negative fixture evidence
// (hub #313, work thread #361).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws17 from '../../src/ws17-registry/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_PATH = join(ROOT, 'packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');
const fixtures = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const report = ws17.buildWs17ReconciliationReport(fixtures);

test('reconciliation report passes all eight sections and is deterministic', () => {
  assert.equal(report.schema, ws17.WS17_REPORT_SCHEMA);
  assert.equal(report.version, ws17.WS17_REPORT_VERSION);
  assert.equal(report.ok, true);
  assert.equal(report.notice, ws17.WS17_EXPORT_NOTICE);
  assert.match(report.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(
    Object.keys(report.sections),
    ['registry', 'schemaFixtures', 'dependencies', 'versioning', 'ids', 'tokenContrast', 'duplication', 'isolatedRendering']
  );
  for (const [name, section] of Object.entries(report.sections)) {
    assert.equal(section.ok, true, name + ' section must be ok');
    assert.equal(section.errorCount, 0, name + ' must have no errors');
    assert.deepEqual(section.errors, []);
  }
  assert.equal(report.summary.ok, true);
  assert.equal(report.summary.variantCount, 35);
  assert.equal(report.summary.familyCount, 18);
  assert.equal(report.summary.foundationCount, 10);
  assert.equal(report.summary.newVariantCount, 25);
  assert.equal(report.summary.fixtureCaseCount, 70);
  assert.equal(report.summary.isolatedRenderCount, 70);
  assert.equal(report.summary.sectionCount, 8);
  assert.equal(report.summary.failedSectionCount, 0);
  assert.equal(report.summary.errorCount, 0);
  assert.equal(report.summary.registryDigest, ws17.WS17_MODULE_REGISTRY.digest);
  assert.equal(report.summary.catalogDigest, ws17.buildWs17Catalog().catalogDigest);
  assert.equal(JSON.stringify(report).includes(ws17.WS17_ISOLATION.scopeKey), false);

  const again = ws17.buildWs17ReconciliationReport(clone(fixtures));
  assert.equal(JSON.stringify(again), JSON.stringify(report));
  assert.equal(again.digest, report.digest);

  const check = ws17.validateWs17ReconciliationReport(report, { expectedDigest: report.digest });
  assert.equal(check.ok, true, check.errors.map(e => e.code + '@' + e.path).join(', '));
  assert.equal(check.digest, report.digest);
  assert.deepEqual(check.errors, []);
});

test('report sections verify registry, fixtures, dependencies, versions, ids, contrast and duplication', () => {
  const { sections } = report;
  assert.equal(sections.registry.variantCount, 35);
  assert.equal(sections.registry.familyCount, 18);
  assert.equal(sections.registry.foundationCount, 10);
  assert.equal(sections.registry.newVariantCount, 25);
  assert.equal(sections.registry.catalogMatchesWs11, true);
  assert.equal(sections.registry.slices.length, 7);
  assert.equal(sections.registry.defaultRegistry.moduleCount, 14);
  assert.equal(sections.registry.slices.every(entry => entry.valid), true);

  assert.equal(sections.schemaFixtures.caseCount, 70);
  assert.equal(sections.schemaFixtures.countsByPreset.fieldnote, 35);
  assert.equal(sections.schemaFixtures.countsByPreset.signal, 35);
  assert.equal(sections.schemaFixtures.casesValidated, true);
  assert.equal(Object.keys(sections.schemaFixtures.countsByVariant).length, 35);

  assert.equal(sections.dependencies.descriptorCount, 35);
  assert.equal(sections.dependencies.declaredSliceContracts.length, 6);
  assert.deepEqual(sections.dependencies.undeclaredSliceContracts, ['ws14-trust']);
  assert.equal(sections.dependencies.ws14SourceCount, 6);
  for (const contract of sections.dependencies.declaredSliceContracts) {
    assert.equal(contract.version, 1);
    assert.ok(contract.requires.includes('ws2-define@1'));
    assert.ok(contract.requires.includes('ws5-implement@1'));
  }

  assert.equal(sections.versioning.moduleVersion, 1);
  assert.equal(sections.versioning.contractVersion, 1);
  assert.equal(sections.versioning.schemaVersion, 1);
  assert.equal(sections.versioning.descriptors.length, 35);
  assert.equal(sections.versioning.descriptors.every(entry => entry.compatible), true);
  assert.equal(sections.versioning.fixtureSchemaVersion, 1);

  assert.equal(sections.ids.variantIds.length, 35);
  assert.equal(sections.ids.familyCount, 18);
  assert.equal(sections.ids.instanceIds.length, 35);
  assert.equal(new Set(sections.ids.instanceIds.map(entry => entry.instanceId)).size, 35);
  assert.equal(sections.ids.instanceIds.every(entry => /^lo-[a-f0-9]{12}$/.test(entry.instanceId)), true);
  assert.equal(sections.ids.instanceIds.every(entry => /^lo-[a-f0-9]{12}$/.test(entry.rootId)), true);

  assert.equal(sections.tokenContrast.standard, 'WCAG 2.2 AA');
  assert.equal(sections.tokenContrast.tokenCount, 63);
  assert.equal(sections.tokenContrast.expectedTokenCount, 63);
  assert.equal(sections.tokenContrast.pairCount, 12);
  assert.equal(sections.tokenContrast.appearances.length, 8);
  for (const appearance of sections.tokenContrast.appearances) {
    assert.equal(appearance.passes, true);
    assert.equal(appearance.pairCount, 12);
    assert.equal(appearance.tokenCount, 63);
    assert.ok(appearance.minRatio >= 4.5, 'minimum contrast must stay >= 4.5');
  }
  const combos = new Set(sections.tokenContrast.appearances.map(entry =>
    entry.preset + '/' + entry.colorMode + '/' + entry.density));
  assert.equal(combos.size, 8);

  assert.equal(sections.duplication.rendererCount, 35);
  assert.equal(sections.duplication.rendererFunctionsUnique, true);
  assert.equal(sections.duplication.descriptorShapesUnique, true);
  assert.equal(sections.duplication.layoutsUnique, true);
  assert.deepEqual(sections.duplication.duplicateLayouts, []);
  assert.deepEqual(sections.duplication.rendererMissing, []);
  assert.equal(sections.duplication.styleContributionCount, 35);
  assert.ok(sections.duplication.styleContributionSources.includes('packages/site-spec/src/ws12-shell/styles.mjs'));
  assert.ok(sections.duplication.styleContributionSources.includes('packages/site-spec/src/ws13-service/styles.mjs'));
  assert.ok(sections.duplication.styleContributionSources.includes('packages/site-spec/src/ws15-conversion/styles.mjs'));
  assert.ok(sections.duplication.styleContributionSources.includes('packages/site-spec/src/ws16-people/styles.mjs'));
  assert.ok(sections.duplication.styleContributionSources.includes('packages/site-spec/design-system/styles.mjs'));

  assert.equal(sections.isolatedRendering.caseCount, 70);
  assert.equal(sections.isolatedRendering.variantCount, 35);
  assert.deepEqual(sections.isolatedRendering.presets, ['fieldnote', 'signal']);
  assert.equal(sections.isolatedRendering.cases.every(entry => entry.deterministic), true);
  assert.equal(sections.isolatedRendering.cases.every(entry => Object.values(entry.checks).every(Boolean)), true);
});

test('stale, substituted or malformed reports are refused without mutation or callbacks', () => {
  const originalJson = JSON.stringify(report);
  const check = ws17.validateWs17ReconciliationReport(report, { expectedDigest: report.digest });
  assert.equal(check.ok, true);

  const staleDigest = ws17.validateWs17ReconciliationReport(report, {
    expectedDigest: '0'.repeat(64)
  });
  assert.equal(staleDigest.ok, false);
  assert.ok(staleDigest.errors.some(entry => entry.code === 'stale_report_digest'));

  const tampered = clone(report);
  tampered.summary.variantCount = 34;
  const tamperedCheck = ws17.validateWs17ReconciliationReport(tampered);
  assert.equal(tamperedCheck.ok, false);
  assert.ok(tamperedCheck.errors.some(entry => entry.code === 'report_digest_mismatch'));
  assert.ok(tamperedCheck.errors.some(entry => entry.code === 'summary_count_mismatch'));

  const substitutedCatalog = clone(report);
  substitutedCatalog.catalog.catalogDigest = 'f'.repeat(64);
  const catalogCheck = ws17.validateWs17ReconciliationReport(substitutedCatalog);
  assert.equal(catalogCheck.ok, false);
  assert.ok(catalogCheck.errors.some(entry => entry.code === 'catalog_digest_mismatch'));

  const notOk = clone(report);
  notOk.ok = false;
  const notOkCheck = ws17.validateWs17ReconciliationReport(notOk);
  assert.equal(notOkCheck.ok, false);
  assert.ok(notOkCheck.errors.some(entry => entry.code === 'report_not_ok'));

  const withCallback = {
    ...report,
    extraCallback: () => {
      throw new Error('callback must never be invoked');
    }
  };
  const callbackCheck = ws17.validateWs17ReconciliationReport(withCallback);
  assert.equal(callbackCheck.ok, false);
  assert.ok(callbackCheck.errors.some(entry => entry.code === 'unknown_report_field'));

  assert.equal(JSON.stringify(report), originalJson, 'validation must not mutate the report');
  assert.equal(ws17.validateWs17ReconciliationReport(null).ok, false);
  assert.equal(ws17.validateWs17ReconciliationReport('not-a-report').ok, false);
});

test('invalid fixtures produce a failing report and duplicate helpers detect copied layouts/renderers', () => {
  const badFixtures = clone(fixtures);
  badFixtures.cases[0].props.name = '<script>alert(1)</script>';
  const badReport = ws17.buildWs17ReconciliationReport(badFixtures);
  assert.equal(badReport.ok, false);
  assert.ok(badReport.errors.some(entry => entry.section === 'schemaFixtures' && entry.code === 'forbidden_markup'));
  assert.ok(badReport.errors.some(entry => entry.section === 'isolatedRendering' && entry.code === 'fixtures_invalid'));
  assert.equal(badReport.sections.schemaFixtures.ok, false);
  assert.equal(badReport.sections.isolatedRendering.ok, false);
  assert.equal(badReport.sections.registry.ok, true);
  const badCheck = ws17.validateWs17ReconciliationReport(badReport);
  assert.equal(badCheck.ok, false);

  const wrongVersion = clone(fixtures);
  wrongVersion.version = 2;
  const versionReport = ws17.buildWs17ReconciliationReport(wrongVersion);
  assert.ok(versionReport.errors.some(entry => entry.section === 'versioning' && entry.code === 'fixture_schema_version_unsupported'));

  const secretFixtures = clone(fixtures);
  const secret = 'ghp_' + 'c'.repeat(36);
  secretFixtures.cases[0].props.name = secret;
  const secretReport = ws17.buildWs17ReconciliationReport(secretFixtures);
  assert.equal(secretReport.ok, false);
  assert.equal(JSON.stringify(secretReport).includes(secret), false);

  const shared = () => '<div></div>';
  assert.deepEqual(ws17.findDuplicateRendererFunctions({ 'a.one': shared, 'b.two': shared, 'c.three': () => '' }),
    [['a.one', 'b.two']]);
  assert.deepEqual(ws17.findDuplicateRendererFunctions({ 'a.one': shared, 'b.two': () => '' }), []);
  const duplicateLayouts = ws17.findDuplicateLayouts([
    { moduleId: 'a.one', preset: 'fieldnote', skeleton: 'section.lo-section>h2' },
    { moduleId: 'b.two', preset: 'fieldnote', skeleton: 'section.lo-section>h2' },
    { moduleId: 'c.three', preset: 'signal', skeleton: 'section.lo-section>h2' }
  ]);
  assert.equal(duplicateLayouts.length, 1);
  assert.deepEqual(duplicateLayouts[0].moduleIds, ['a.one', 'b.two']);
  assert.equal(duplicateLayouts[0].preset, 'fieldnote');
});

test('failed reports never echo rejected fixture metadata', () => {
  const secret = 'ghp_' + 'SyntheticNotARealToken0123456789';
  const mutations = {
    header: doc => { doc.schema = secret; doc.version = secret; },
    headerWithoutCases: doc => { doc.schema = secret; doc.version = secret; doc.cases = []; },
    nonArrayCases: doc => { doc.schema = { token: secret }; doc.version = [secret]; doc.cases = secret; },
    topLevelKey: doc => { doc[secret] = true; },
    caseKey: doc => { doc.cases[0][secret] = true; },
    moduleId: doc => { doc.cases[0].moduleId = secret; },
    caseId: doc => { doc.cases[0].id = secret; doc.cases[1].id = secret; doc.cases[0].props = {}; },
    propKey: doc => { doc.cases[0].props[secret] = true; },
    preset: doc => { doc.cases[0].preset = secret; }
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    const doc = clone(fixtures);
    mutate(doc);
    const failed = ws17.buildWs17ReconciliationReport(doc);
    assert.equal(failed.ok, false, name);
    assert.equal(failed.summary.isolatedRenderCount, 0, name + ': rejected fixtures must not render');
    assert.equal(JSON.stringify(failed).includes(secret), false, name + ' leaked');
    assert.equal(JSON.stringify(ws17.validateWs17ModuleFixtures(doc)).includes(secret), false, name + ' leaked from validator');
  }
});
