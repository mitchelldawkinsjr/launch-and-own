// WS23 contract, opt-in adapter, allowed paths and rollback tests
// (M5 hub #313, workstream BC). Verifies frozen contract data, default-disabled
// opt-in adapter resolution, imported-ZIP separation, callback refusal and
// rollback plan validation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws23 from '../../src/ws23-verify/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SRC = join(ROOT, 'packages/site-spec/src/ws23-verify');
const read = path => readFileSync(join(ROOT, path), 'utf8');

test('contract exposes exact scopes, boundary map, allowed paths and wiring proposal', () => {
  assert.equal(ws23.WS23_SCHEMA, 'launch-and-own/ws23-verify');
  assert.equal(ws23.WS23_VERSION, 1);
  assert.equal(ws23.WS23_CONTRACT.schema, ws23.WS23_SCHEMA);
  assert.equal(ws23.WS23_CONTRACT.productionWired, false);
  assert.equal(ws23.WS23_SCOPE.productionSideEffects, false);
  assert.match(ws23.WS23_NOTICE, /no provider, export, publication, mutation/i);
  assert.equal(ws23.WS23_CONTRACT_VERSIONS.length, 22);
  assert.deepEqual(
    [...new Set(ws23.WS23_CONTRACT_VERSIONS.map(entry => entry.stream.split('-')[0]))].sort(),
    ['M0', 'M1', 'M2', 'M3', 'M4']
  );
  assert.deepEqual([...ws23.WS23_BOUNDARY_IDS], [
    'manual-site',
    'brief-copy-draft',
    'offline-exporter',
    'zip-import',
    'exact-preview',
    'plan-digest',
    'github-cloudflare-publication',
    'maintenance',
    'native-site-spec-adapter'
  ]);
  assert.equal(Object.keys(ws23.WS23_BOUNDARY_DIGESTS).length, 21);
  for (const entry of ws23.WS23_BOUNDARIES) {
    for (const file of entry.files) {
      assert.match(ws23.WS23_BOUNDARY_DIGESTS[file.path], /^[a-f0-9]{64}$/, file.path + ' pinned');
    }
  }
  assert.deepEqual([...ws23.WS23_ALLOWED_PATHS.ownedGlobs], [
    'packages/site-spec/src/ws23-verify/**',
    'packages/site-spec/test/ws23-verify/**'
  ]);
  assert.deepEqual([...ws23.WS23_ALLOWED_PATHS.writes], []);
  assert.ok(ws23.WS23_ALLOWED_PATHS.productionPathsUntouched.includes('onboarding/worker.mjs'));
  assert.ok(ws23.WS23_ALLOWED_PATHS.productionPathsUntouched.includes('onboarding/wrangler.jsonc'));
  assert.ok(ws23.WS23_ALLOWED_PATHS.productionPathsUntouched.includes('onboarding/website-zip.mjs'));
  assert.equal(ws23.WS23_ALLOWED_PATHS.productionPathsUntouched.includes('packages/site-spec/src/ws23-verify/index.js'), false);
  assert.equal(ws23.WS23_DEPENDENCIES.externalRuntimeDependencies.length, 0);
  assert.equal(ws23.WS23_DEPENDENCIES.secondPublishingStack, false);
  assert.equal(ws23.WS23_DEPENDENCIES.providerCalls.length, 0);
  const patch = ws23.WS23_WIRING_PATCH;
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs' && entry.after.includes("export * from './ws23-verify/index.js'")));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/package.json' && entry.after.includes('"./ws23": "./src/ws23-verify/index.js"')));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/package.json' && entry.after.includes('"ws23": "node ./src/ws23-verify/cli.js"')));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/ws10-independent/review.mjs' && entry.after.includes('ws23-verify')));
  assert.ok(patch.some(entry => entry.file === '.github/workflows/test.yml' && entry.action === 'none-required'));
});

test('native site-spec adapter is default disabled and opt-in only behind validated config', () => {
  assert.equal(ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG.enabled, false);
  assert.equal(ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG.importedZip, 'separate-unchanged');
  assert.equal(ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG.allowImportedZipConversion, false);

  const defaultValidation = ws23.validateNativeSiteSpecAdapterConfig(undefined);
  assert.equal(defaultValidation.ok, true);
  assert.equal(defaultValidation.enabled, false);
  assert.equal(defaultValidation.defaultDisabled, true);

  const defaultResolution = ws23.resolveNativeSiteSpecAdapter();
  assert.equal(defaultResolution.schema, ws23.WS23_ADAPTER_RESOLUTION_SCHEMA);
  assert.equal(defaultResolution.ok, true);
  assert.equal(defaultResolution.active, false);
  assert.equal(defaultResolution.status, 'disabled');
  assert.equal(defaultResolution.reason, 'opt-in-required');
  assert.equal(defaultResolution.adapter, null);
  assert.equal(defaultResolution.productionWired, false);
  assert.equal(defaultResolution.importedZipSeparate, true);

  const disabledResolution = ws23.resolveNativeSiteSpecAdapter({
    config: { ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: false }
  });
  assert.equal(disabledResolution.active, false);
  assert.equal(disabledResolution.status, 'disabled');

  const optInResolution = ws23.resolveNativeSiteSpecAdapter({
    config: { ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
  });
  assert.equal(optInResolution.ok, true, JSON.stringify(optInResolution.errors));
  assert.equal(optInResolution.active, true);
  assert.equal(optInResolution.status, 'enabled-opt-in');
  assert.equal(optInResolution.productionWired, false);
  assert.equal(optInResolution.adapter.implemented, false);
  assert.equal(optInResolution.adapter.productionWired, false);
  assert.equal(optInResolution.adapter.importedZip, 'separate-unchanged');
  assert.equal(optInResolution.adapter.importedZipConversionAllowed, false);
  assert.equal(optInResolution.adapter.publication, 'existing-github-cloudflare');
  assert.equal(optInResolution.adapter.preview, 'exact-offline');
  assert.equal(optInResolution.adapter.providerCalls.length, 0);
  assert.equal(optInResolution.adapter.exportWrites.length, 0);
  assert.equal(optInResolution.adapter.futureSlices.length, 5);
  assert.deepEqual(optInResolution.adapter.futureSlices.map(entry => entry.id), ['WS24', 'WS25', 'WS26', 'WS27', 'WS28']);
  assert.ok(optInResolution.adapter.futureSlices.every(entry => entry.implemented === false));

  const importedZipResolution = ws23.resolveNativeSiteSpecAdapter({ source: 'imported-zip' });
  assert.equal(importedZipResolution.ok, false);
  assert.equal(importedZipResolution.active, false);
  assert.equal(importedZipResolution.status, 'refused');
  assert.equal(importedZipResolution.importedZipSeparate, true);
  assert.ok(importedZipResolution.errors.some(error => error.code === 'imported_zip_separate'));

  const unknownSource = ws23.resolveNativeSiteSpecAdapter({ source: 'manual-html' });
  assert.equal(unknownSource.ok, false);
  assert.ok(unknownSource.errors.some(error => error.code === 'unknown_adapter_source'));
});

test('adapter config refuses imported ZIP conversion, unknown fields, callbacks and bad values without invoking callbacks', () => {
  let callbackCalls = 0;
  const callbackConfig = {
    ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
    enabled: true,
    onPublish: () => { callbackCalls += 1; },
    onApprove: () => { callbackCalls += 1; }
  };
  const callbackResult = ws23.resolveNativeSiteSpecAdapter({ config: callbackConfig });
  assert.equal(callbackResult.ok, false);
  assert.equal(callbackResult.status, 'refused');
  assert.ok(callbackResult.errors.some(error => error.code === 'unknown_adapter_config_field' && error.path === 'onPublish'));
  assert.equal(callbackCalls, 0, 'adapter resolution must never invoke callback-like fields');

  const forbiddenFieldCallback = {
    ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
    enabled: true,
    preview: () => { callbackCalls += 1; }
  };
  const forbiddenFieldResult = ws23.resolveNativeSiteSpecAdapter({ config: forbiddenFieldCallback });
  assert.equal(forbiddenFieldResult.ok, false);
  assert.ok(forbiddenFieldResult.errors.some(error => error.code === 'callback_not_accepted' || error.code === 'invalid_preview_boundary'));
  assert.equal(callbackCalls, 0);

  const conversion = ws23.resolveNativeSiteSpecAdapter({
    config: {
      ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
      enabled: true,
      allowImportedZipConversion: true
    }
  });
  assert.equal(conversion.ok, false);
  assert.ok(conversion.errors.some(error => error.code === 'imported_zip_conversion_refused'));

  const sourceZip = ws23.resolveNativeSiteSpecAdapter({
    config: { ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true, source: 'imported-zip' }
  });
  assert.equal(sourceZip.ok, false);
  assert.ok(sourceZip.errors.some(error => error.code === 'imported_zip_separate'));

  const badBoundary = ws23.resolveNativeSiteSpecAdapter({
    config: { ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true, importedZip: 'merged' }
  });
  assert.equal(badBoundary.ok, false);
  assert.ok(badBoundary.errors.some(error => error.code === 'invalid_imported_zip_boundary'));

  const nonBoolean = ws23.validateNativeSiteSpecAdapterConfig({ enabled: 'yes' });
  assert.equal(nonBoolean.ok, false);
  assert.ok(nonBoolean.errors.some(error => error.code === 'invalid_adapter_enabled'));

  const invalidSchema = ws23.validateNativeSiteSpecAdapterConfig({ schema: 'other', version: 2, enabled: true });
  assert.equal(invalidSchema.ok, false);
  assert.ok(invalidSchema.errors.some(error => error.code === 'invalid_adapter_config_schema'));
  assert.ok(invalidSchema.errors.some(error => error.code === 'invalid_adapter_config_version'));

  assert.throws(() => ws23.resolveNativeSiteSpecAdapter({ config: undefined, onPublish: () => {} }), /Unknown resolveNativeSiteSpecAdapter option/);
  assert.equal(callbackCalls, 0);
});

test('rollback plan is non-destructive, allowed-path only and refuses tampering', () => {
  const plan = ws23.WS23_ROLLBACK_PLAN;
  assert.equal(plan.productionSideEffects, false);
  assert.equal(plan.productionRollbackRequired, false);
  assert.equal(plan.dataRollbackRequired, false);
  assert.equal(plan.providerCleanupRequired, false);
  assert.equal(plan.defaultAdapterEnabled, false);
  assert.equal(plan.allowedPathsOnly, true);
  assert.equal(plan.steps.length, 4);
  assert.deepEqual(plan.steps.map(step => step.id), [
    'keep-adapter-disabled',
    'reverse-wiring',
    'remove-owned-slice',
    'verify-existing-boundaries'
  ]);
  assert.ok(plan.steps.every(step => step.destroysData === false));
  assert.ok(plan.verificationCommands.includes('npm test'));
  // `verify` is the acceptance gate, so it cannot be a rollback health check.
  assert.ok(plan.verificationCommands.includes('node packages/site-spec/src/ws23-verify/cli.js rollback'));
  assert.ok(!plan.verificationCommands.includes('node packages/site-spec/src/ws23-verify/cli.js verify'));

  const baseline = ws23.evaluateRollbackPlan(plan);
  assert.equal(baseline.ok, true, baseline.formattedErrors.join('\n'));

  const clone = value => JSON.parse(JSON.stringify(value));
  const withProductionEffects = clone(plan);
  withProductionEffects.productionSideEffects = true;
  const productionResult = ws23.evaluateRollbackPlan(withProductionEffects);
  assert.equal(productionResult.ok, false);
  assert.ok(productionResult.errors.some(error => error.code === 'rollback_boundary_changed'));

  const withData = clone(plan);
  withData.dataRollbackRequired = true;
  assert.equal(ws23.evaluateRollbackPlan(withData).ok, false);

  const outsidePath = clone(plan);
  outsidePath.steps[2].paths = ['packages/site-spec/src/ws23-verify', 'onboarding/worker.mjs'];
  const outsideResult = ws23.evaluateRollbackPlan(outsidePath);
  assert.equal(outsideResult.ok, false);
  assert.ok(outsideResult.errors.some(error => error.code === 'rollback_production_mutation_refused'));

  const missingStep = clone(plan);
  missingStep.steps = missingStep.steps.filter(step => step.id !== 'reverse-wiring');
  const missingResult = ws23.evaluateRollbackPlan(missingStep);
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(error => error.code === 'rollback_step_missing'));

  const destroys = clone(plan);
  destroys.steps[0].destroysData = true;
  assert.equal(ws23.evaluateRollbackPlan(destroys).ok, false);

  assert.equal(ws23.evaluateRollbackPlan(null).ok, false);
});

test('WS23 source modules stay pure ESM or named Node adapters and never call network or dynamic imports', () => {
  const files = readdirSync(SRC).filter(name => name.endsWith('.js')).sort();
  assert.ok(files.includes('index.js'));
  assert.ok(files.includes('cli.js'));
  assert.ok(files.includes('repository.js'));
  for (const name of files) {
    const source = read(join('packages/site-spec/src/ws23-verify', name));
    assert.doesNotMatch(source, /\bfetch\s*\(/, name + ' must not make network calls');
    assert.doesNotMatch(source, /\bimport\s*\(/, name + ' must not use dynamic imports');
    if (name === 'cli.js' || name === 'repository.js') continue;
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, name + ' core must not import Node built-ins');
    assert.doesNotMatch(source, /\bimport\s+['"]node:/, name + ' core must not import Node built-ins');
  }
});

test('F-001: historical M4 accepted baseline stays pinned while the WS35 and WS36 candidates are versioned separately', () => {
  const historical = ws23.WS23_M4_ACCEPTED_BASELINE;
  assert.equal(historical.schema, 'launch-and-own/ws23-m4-baseline');
  assert.equal(historical.version, 1);
  assert.equal(historical.handoffDigest, '652208db6de161e068148066ed9d24d1f738408246f2e95f710256ba2669ce2a');
  assert.equal(historical.matrixDigest, '1eedae7022481484');
  assert.equal(historical.reviewDigest, '1d6bbcc17611d561608a411ec201921c5f29f9e8022bf967d33acc8195c0885f');
  assert.equal(historical.performanceDigest, '6f2321cb3d68da422eb9cbad52b01925cd02eb3640e4c33c5b781a0b7d664f92');
  assert.equal(historical.catalogRevision.ws20CatalogDigest, 'bcd76831dab6cdfe82f9838a492ed5f6ff91d854439a3f666463fce72e38a747');
  assert.equal(historical.catalogRevision.ws20ConfigDigest, '92eb5b2fecc7121ecd19baf0989599a480efcebe0698786a7130f6cf519919ef');
  assert.equal(historical.catalogRevision.ws20RegistryDigest, '67f30aef4af55e389cb9a5b1eae1ae28d8cf49472a114766eae393d6c83f17eb');
  assert.equal(historical.catalogRevision.ws20PreviewDigest, '3026128d240d420ab0ac22ecbf737983a664b60522968a7022d46287746bc4b1');
  assert.equal(historical.selfApproved, false);
  assert.equal(historical.acceptanceRecorded, false);

  const candidate = ws23.WS23_M4_WS35_CANDIDATE;
  assert.equal(candidate.schema, 'launch-and-own/ws23-m4-candidate');
  assert.equal(candidate.version, 1);
  assert.equal(candidate.candidateId, 'WS35');
  assert.equal(candidate.handoffDigest, '9eeaff1fe8a6cba97b027f15dd7af81aa56cd4f9e26dbbf92592e6178f8685f3');
  assert.equal(candidate.catalogRevision.ws20PreviewDigest, '473ef9bd25397382084f2eaa0fca2fc7fd2c550b09644146aa44c762111b76a7');
  assert.notEqual(candidate.handoffDigest, historical.handoffDigest);
  assert.notEqual(candidate.catalogRevision.ws20PreviewDigest, historical.catalogRevision.ws20PreviewDigest);
  assert.equal(candidate.selfApproved, false);
  assert.equal(candidate.acceptanceRecorded, false);
  const active = ws23.WS23_M4_WS36_CANDIDATE;
  assert.equal(active.candidateId, 'WS36');
  assert.equal(active.handoffDigest, 'b650ba8dfd9d885d1ff72fe6adb95727fae698ae3015ae02375d5ee822c8c11a');
  assert.equal(active.catalogRevision.ws20PreviewDigest, 'ead2f510127634754292ca3c1fa415d9a802a38c0be14887f000f893ce6b34e2');
  assert.equal(active.selfApproved, false);
  assert.equal(active.acceptanceRecorded, false);
  assert.equal(ws23.WS23_M4_ACTIVE_BASELINE, active);
  assert.equal(ws23.WS23_M4_APPROVAL_BASELINES.historical, historical);
  assert.equal(ws23.WS23_M4_APPROVAL_BASELINES.ws35, candidate);
  assert.equal(ws23.WS23_M4_APPROVAL_BASELINES.ws36, active);
  assert.equal(ws23.WS23_CONTRACT.m4AcceptedBaseline, historical);
  assert.equal(ws23.WS23_CONTRACT.m4ActiveBaseline, active);
  assert.equal(ws23.WS23_CONTRACT.m4AcceptancePolicy.historicalApprovalCarriesOver, false);
  assert.equal(ws23.WS23_CONTRACT.m4AcceptancePolicy.freshOwnerApprovalRequiredForChangedBytes, true);
});
