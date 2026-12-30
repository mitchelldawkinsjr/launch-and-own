// WS11 registry/schema/asset/test convention confirmation tests (hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WS11_CONVENTIONS_REPORT_SCHEMA,
  WS11_CONVENTIONS_REPORT_VERSION,
  collectM2ConventionObservations,
  confirmM2Conventions
} from '../../src/ws11-confirm/index.mjs';
import {
  collectRepositoryEvidence
} from '../../src/ws11-confirm/repository.mjs';

const clone = value => JSON.parse(JSON.stringify(value));

test('live M2 observations confirm registry, schema, asset and test conventions without exposing secrets', () => {
  const observations = collectM2ConventionObservations();
  const report = confirmM2Conventions(observations);
  assert.equal(report.schema, WS11_CONVENTIONS_REPORT_SCHEMA);
  assert.equal(report.version, WS11_CONVENTIONS_REPORT_VERSION);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.status, 'conventions-confirmed');
  assert.equal(report.sections.registry.ok, true);
  assert.equal(report.sections.schema.ok, true);
  assert.equal(report.sections.assets.ok, true);
  assert.equal(report.sections.tests.ok, true);
  assert.equal(report.sections.repository.status, 'not-provided-pure-core');
  assert.equal(report.sections.repository.ok, true);
  assert.equal(report.summary.registryChecks, 6);
  assert.equal(report.summary.schemaChecks, 7);
  assert.equal(report.summary.assetChecks, 5);
  assert.equal(report.summary.testChecks, 3);
  assert.equal(report.summary.failed, 0);
  for (const section of ['registry', 'schema', 'assets', 'tests']) {
    assert.equal(report.sections[section].checks.every(check => check.ok), true, section + ' check failed');
  }
  const serialized = JSON.stringify(observations);
  assert.equal(serialized.includes('ghp_' + 'a'.repeat(24)), false);
  assert.equal(observations.schema.markupRejected, true);
  assert.equal(observations.schema.secretRejected, true);
  assert.equal(observations.schema.secretRedacted, true);
  assert.equal(observations.assets.mediaHasImg, false);
  assert.equal(observations.assets.mediaHasRoleRegion, true);
  assert.equal(report.contract.registry.rules.length >= 4, true);
});

test('confirmed conventions include real repository evidence and fail closed on bad repository evidence', () => {
  const observations = collectM2ConventionObservations();
  const repository = collectRepositoryEvidence();
  const report = confirmM2Conventions(observations, repository);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.sections.repository.ok, true);
  assert.equal(report.sections.repository.status, 'confirmed');
  assert.equal(report.sections.repository.failed, 0);
  assert.equal(report.sections.repository.checks.length, repository.checks.length + 1);
  assert.equal(report.sections.repository.checks.some(check => check.id === 'repository.m2-fixtures-and-evidence'), true);
  assert.equal(report.summary.repositoryChecks, repository.checks.length + 1);

  const failedRepo = clone(repository);
  failedRepo.checks[0].ok = false;
  const failedReport = confirmM2Conventions(observations, failedRepo);
  assert.equal(failedReport.ok, false);
  assert.equal(failedReport.sections.repository.ok, false);
  assert.ok(failedReport.errors.some(entry => entry.path.startsWith('repository.')));

  const badShape = confirmM2Conventions(observations, { schema: 'wrong', version: 1, checks: [] });
  assert.equal(badShape.ok, false);
  assert.equal(badShape.sections.repository.ok, false);
  assert.ok(badShape.errors.some(entry => entry.path === 'repository.evidence-shape'));
});

test('convention confirmations refuse registry drift, unsafe schema/asset behavior and missing test commands', () => {
  const base = collectM2ConventionObservations();

  const drifts = [
    ['registry.default-frozen-count', obs => { obs.registry.defaultModuleCount = 13; }],
    ['registry.default-has-no-m3-variants', obs => { obs.registry.defaultRegistryIdsContainPlanned = ['features.card-grid']; }],
    ['registry.ws8-extends-default', obs => { obs.registry.ws8ModuleCount = 18; }],
    ['registry.ws7-five', obs => { obs.registry.ws7ModuleIds = obs.registry.ws7ModuleIds.slice(0, 4); }],
    ['schema.safe-text-refusals', obs => { obs.schema.markupRejected = false; }],
    ['schema.safe-text-refusals', obs => { obs.schema.secretRedacted = false; }],
    ['schema.module-props-validation', obs => { obs.schema.unknownPropsRefused = false; }],
    ['schema.field-types', obs => { obs.schema.fieldTypeIds = obs.schema.fieldTypeIds.filter(type => type !== 'objectList'); }],
    ['schema.ws8-binding-layer', obs => { obs.schema.ws8UnknownPropsRefused = false; }],
    ['assets.pipeline-disabled', obs => { obs.assets.ws2AssetRulesEnabled = true; }],
    ['assets.admit-refused', obs => { obs.assets.admitAssetsOk = true; }],
    ['assets.no-media-tags', obs => { obs.assets.allowedTagsIncludeImg = true; }],
    ['assets.css-only-media', obs => { obs.assets.mediaHasImg = true; }],
    ['assets.local-asset-record', obs => { obs.assets.assetRecordRemote = true; }],
    ['tests.required-commands', obs => { obs.tests.hasPackageSuite = false; }],
    ['tests.browser-optional', obs => { obs.tests.liveBrowserOptional = false; }],
    ['tests.viewports', obs => { obs.tests.ws9ViewportWidths = [375, 768]; }]
  ];

  for (const [expectedId, mutate] of drifts) {
    const observations = clone(base);
    mutate(observations);
    const report = confirmM2Conventions(observations);
    assert.equal(report.ok, false, 'mutation should be refused: ' + expectedId);
    assert.ok(
      report.errors.some(entry => entry.path === expectedId),
      'expected failed check ' + expectedId + ', got ' + report.errors.map(entry => entry.path).join(', ')
    );
  }

  const report = confirmM2Conventions({});
  assert.equal(report.ok, false);
  assert.equal(report.summary.failed > 0, true);
});
