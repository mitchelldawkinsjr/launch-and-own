// WS32 contract, pure review builders and wiring-patch tests (M6 hub #313,
// work thread #421). Fast offline pure checks; no live WS31 artifact is needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws32 from '../../src/ws32-owner/index.js';
import {
  WS32_APPROVED_SCOPE,
  WS32_CI_INTEGRATION,
  WS32_CONTRACT,
  WS32_DECISION_NOTICE,
  WS32_DECISION_SCOPE,
  WS32_DELIVERABLES,
  WS32_DEPENDENCIES,
  WS32_DESIGN_CHECK_IDS,
  WS32_EFFECTS_POLICY,
  WS32_ERROR_CODES,
  WS32_LIMITATIONS,
  WS32_NOTICE,
  WS32_ORIGINAL_DESIGN_SOURCES,
  WS32_OWNER_DECISION_CONTRACT,
  WS32_OWNERSHIP_CHECK_IDS,
  WS32_RELEASE_ISSUE_POLICY,
  WS32_RELEASE_MATRIX_PATH,
  WS32_ROLLBACK_CHECK_IDS,
  WS32_ROLLBACK_PLAN,
  WS32_SCOPE,
  WS32_WIRING_PATCH
} from '../../src/ws32-owner/contract.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SRC = resolve(ROOT, 'packages/site-spec/src/ws32-owner');

test('WS32 contract pins the offline owner acceptance gate boundary and deliverables', () => {
  assert.equal(WS32_CONTRACT.schema, 'launch-and-own/ws32-owner-acceptance-gate');
  assert.equal(WS32_CONTRACT.version, 1);
  assert.equal(WS32_APPROVED_SCOPE, 'ws24/v1:offline-ws6-static-only');
  assert.equal(WS32_DECISION_SCOPE, 'M6-website-release-acceptance');
  assert.equal(WS32_RELEASE_MATRIX_PATH, 'distribution/release-matrix.json');
  assert.match(WS32_NOTICE, /does not auto-promote, deploy, publish, provision, call a provider, incur spend, broaden OAuth scopes/i);
  assert.match(WS32_NOTICE, /release issue is only drafted when the owner explicitly requests it/i);
  assert.match(WS32_DECISION_NOTICE, /does not auto-promote anything/i);
  assert.equal(WS32_SCOPE.productionWired, false);
  assert.equal(WS32_SCOPE.productionSideEffects, false);
  assert.equal(WS32_SCOPE.deploymentImplemented, false);
  assert.equal(WS32_SCOPE.publicationImplemented, false);
  assert.equal(WS32_SCOPE.providerCalls, false);
  assert.equal(WS32_SCOPE.spend, false);
  assert.equal(WS32_SCOPE.oauthScopeChanges, false);
  assert.equal(WS32_SCOPE.releaseMatrixChanged, false);
  assert.equal(WS32_SCOPE.autoPromotion, false);
  assert.equal(WS32_SCOPE.pilotStarted, false);
  assert.equal(WS32_SCOPE.releaseIssueCreated, false);
  assert.equal(WS32_DEPENDENCIES.networkRequired, false);
  assert.equal(WS32_DEPENDENCIES.centralServicesRequired, false);
  assert.equal(WS32_DEPENDENCIES.spendActions, false);
  assert.equal(WS32_DEPENDENCIES.oauthScopeChanges, false);
  assert.equal(WS32_DEPENDENCIES.releaseIssueCreation, false);
  assert.equal(WS32_DEPENDENCIES.releaseMatrixChanged, false);
  assert.deepEqual(WS32_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(WS32_DEPENDENCIES.packageDependenciesAdded, []);
  assert.ok(WS32_DEPENDENCIES.requires.includes('ws31-write@1'));
  assert.ok(WS32_DEPENDENCIES.requires.includes('ws23-verify@1'));
  for (const adapter of ['./runner.js', './recorder.js', './verify.js', './cli.js']) {
    assert.ok(WS32_DEPENDENCIES.nodeOnlyAdapters.includes(adapter), adapter);
  }
  const ids = WS32_DELIVERABLES.map(entry => entry.id);
  for (const id of [
    'exact-artifact-review', 'original-design-review', 'customer-ownership-confirmation',
    'rollback-confirmation', 'owner-decision-record', 'no-auto-promotion',
    'owner-requested-release-issue'
  ]) {
    assert.ok(ids.includes(id), id);
  }
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(WS32_DELIVERABLES.every(entry => entry.title && entry.section && entry.description));
  assert.equal(WS32_ORIGINAL_DESIGN_SOURCES.length, 6);
  assert.equal(WS32_DESIGN_CHECK_IDS.length, 4);
  assert.equal(WS32_OWNERSHIP_CHECK_IDS.length, 4);
  assert.equal(WS32_ROLLBACK_CHECK_IDS.length, 5);
  assert.ok(WS32_LIMITATIONS.some(line => /does not auto-promote, deploy/i.test(line)));
  assert.ok(WS32_LIMITATIONS.some(line => /unsigned local JSON artifact/i.test(line)));
});

test('WS32 effects, decision contract and release issue policy forbid automatic side effects', () => {
  for (const key of [
    'autoPromoted', 'deployed', 'published', 'provisioned', 'providerCalls', 'spend',
    'oauthScopesBroadened', 'oauthScopeChanges', 'pilotStarted', 'releaseMatrixChanged',
    'releaseIssueCreated', 'productionWired', 'filesWrittenOutsideNewOutputDirectory',
    'existingFilesModified'
  ]) {
    assert.equal(WS32_EFFECTS_POLICY[key], false, key);
  }
  assert.deepEqual(WS32_OWNER_DECISION_CONTRACT.decisions, ['approved', 'changes-requested', 'rejected']);
  assert.ok(WS32_OWNER_DECISION_CONTRACT.requiredRecordFields.includes('exactCommit'));
  assert.ok(WS32_OWNER_DECISION_CONTRACT.requiredRecordFields.includes('handoffDigest'));
  assert.ok(WS32_OWNER_DECISION_CONTRACT.requiredRecordFields.includes('reviewDigest'));
  assert.ok(WS32_OWNER_DECISION_CONTRACT.requiredRecordFields.includes('requestSeparateReleaseIssue'));
  assert.match(WS32_OWNER_DECISION_CONTRACT.ownerGate, /never creates a decision/i);
  assert.match(WS32_OWNER_DECISION_CONTRACT.ownerGate, /does not promote, deploy, spend or broaden OAuth scopes/i);
  assert.equal(WS32_RELEASE_ISSUE_POLICY.automaticCreation, false);
  assert.equal(WS32_RELEASE_ISSUE_POLICY.onlyWhenOwnerExplicitlyRequests, true);
  assert.equal(WS32_RELEASE_ISSUE_POLICY.requiresApprovedDecision, true);
  assert.equal(WS32_RELEASE_ISSUE_POLICY.createsIssue, false);
  assert.equal(WS32_RELEASE_ISSUE_POLICY.providerCalls, false);
  assert.equal(WS32_RELEASE_ISSUE_POLICY.manualFilingRequired, true);
  assert.ok(WS32_RELEASE_ISSUE_POLICY.prohibited.some(line => /auto-creating/i.test(line)));
  assert.ok(WS32_RELEASE_ISSUE_POLICY.prohibited.some(line => /OAuth scopes/i.test(line)));
});

test('WS32 rollback plan is narrow, ordered and non-destructive; mutated plans are refused', () => {
  assert.equal(WS32_ROLLBACK_PLAN.productionRollbackRequired, false);
  assert.equal(WS32_ROLLBACK_PLAN.dataRollbackRequired, false);
  assert.equal(WS32_ROLLBACK_PLAN.providerCleanupRequired, false);
  assert.equal(WS32_ROLLBACK_PLAN.releaseMatrixTouched, false);
  assert.equal(WS32_ROLLBACK_PLAN.autoPromotionRequired, false);
  assert.equal(WS32_ROLLBACK_PLAN.preservesExistingBoundaries, true);
  assert.equal(WS32_ROLLBACK_PLAN.removesOnlyOwnedPaths, true);
  assert.deepEqual(WS32_ROLLBACK_PLAN.steps.map(step => step.order), [1, 2, 3, 4]);
  assert.deepEqual(WS32_ROLLBACK_PLAN.steps.map(step => step.id), [
    'confirm-no-production-effects',
    'reverse-wiring-patch',
    'remove-owned-slice-and-local-outputs',
    'verify-existing-boundaries-and-matrix'
  ]);
  assert.ok(WS32_ROLLBACK_PLAN.steps.every(step => step.destroysData === false && step.verification));
  assert.ok(WS32_ROLLBACK_PLAN.steps.some(step =>
    step.paths.includes('packages/site-spec/src/ws32-owner') &&
    step.paths.includes('packages/site-spec/test/ws32-owner')));
  assert.equal(ws32.evaluateWs32RollbackPlan(WS32_ROLLBACK_PLAN).ok, true);

  const clone = value => JSON.parse(JSON.stringify(value));
  const destructive = clone(WS32_ROLLBACK_PLAN);
  destructive.steps[0].destroysData = true;
  destructive.steps[0].paths.push('onboarding/worker.mjs');
  const refused = ws32.evaluateWs32RollbackPlan(destructive);
  assert.equal(refused.ok, false);
  assert.ok(refused.errors.some(error => error.code === 'rollback_data_destruction'));
  assert.ok(refused.errors.some(error => error.code === 'rollback_production_mutation_refused'));

  const badBoundary = clone(WS32_ROLLBACK_PLAN);
  badBoundary.productionRollbackRequired = true;
  badBoundary.dataRollbackRequired = true;
  assert.equal(ws32.evaluateWs32RollbackPlan(badBoundary).ok, false);
});

test('WS32 original design facts, ownership and rollback review builders fail closed on empty input', () => {
  const facts = ws32.buildOriginalDesignFacts();
  assert.deepEqual(facts.presets.ids, ['fieldnote', 'signal']);
  assert.deepEqual(facts.presets.colorModes, ['light', 'dark']);
  assert.deepEqual(facts.presets.densityModes, ['comfortable', 'compact']);
  assert.equal(facts.presets.tokenCount, 63);
  assert.equal(facts.designSystem.tokenCount, 63);
  assert.equal(facts.presets.definitions.fieldnote.tokens['radius.md'], '14px');
  assert.equal(facts.presets.definitions.signal.tokens['radius.md'], '6px');
  assert.equal(facts.catalog.variantCount, 35);
  assert.equal(facts.catalog.familyCount, 18);
  assert.deepEqual(facts.industryPresets.map(entry => entry.id), [
    'nonprofit', 'home-services', 'wellness-creator', 'professional-services'
  ]);
  assert.equal(facts.appearanceDirection.schema, 'launch-and-own/ws11-appearance-direction');
  const digest = ws32.computeOriginalDesignDigest(facts);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(digest, ws32.computeOriginalDesignDigest(ws32.buildOriginalDesignFacts()));

  const design = ws32.buildOriginalDesignReview({});
  assert.equal(design.schema, 'launch-and-own/ws32-original-design-review');
  assert.equal(design.ok, false);
  assert.equal(design.originalDesignDigest, digest);
  assert.deepEqual(design.checks.map(entry => entry.id), [...WS32_DESIGN_CHECK_IDS]);

  const ownership = ws32.buildCustomerOwnershipReview({});
  assert.equal(ownership.schema, 'launch-and-own/ws32-customer-ownership-review');
  assert.equal(ownership.ok, false);
  assert.equal(ownership.customerOwnershipConfirmed, false);
  assert.deepEqual(ownership.checks.map(entry => entry.id), [...WS32_OWNERSHIP_CHECK_IDS]);

  const rollback = ws32.buildRollbackReview({});
  assert.equal(rollback.schema, 'launch-and-own/ws32-rollback-review');
  assert.equal(rollback.ok, false);
  assert.equal(rollback.rollbackConfirmed, false);
  assert.deepEqual(rollback.checks.map(entry => entry.id), [...WS32_ROLLBACK_CHECK_IDS]);

  assert.equal(ws32.validateWs32Review({}).ok, false);
  assert.equal(ws32.validateWs32OwnerDecision({}, {}).ok, false);
  assert.equal(ws32.validateWs32OwnerDecision({}, { review: {} }).ok, false);
  assert.equal(ws32.validateWs32DecisionRecord({}, {}).ok, false);
});

test('WS32 pure validation refuses callbacks and accessors without invoking them', () => {
  let invoked = 0;
  const callbackDecision = {
    schema: WS32_OWNER_DECISION_CONTRACT.schema,
    get notes() {
      invoked += 1;
      return 'should never be read';
    }
  };
  const decisionResult = ws32.validateWs32OwnerDecision(callbackDecision, {});
  assert.equal(decisionResult.ok, false);
  assert.ok(decisionResult.errors.some(entry => entry.code === 'callback_not_allowed'));
  assert.equal(invoked, 0);

  const functionReview = {
    schema: 'launch-and-own/ws32-owner-review',
    version: 1,
    ok: true,
    reviewDigest: () => {
      invoked += 1;
      return 'f'.repeat(64);
    }
  };
  const reviewResult = ws32.validateWs32Review(functionReview);
  assert.equal(reviewResult.ok, false);
  assert.ok(reviewResult.errors.some(entry => entry.code === 'callback_not_allowed'));
  assert.equal(invoked, 0);

  const callbackRecord = {
    schema: 'launch-and-own/ws32-owner-decision-record',
    version: 1,
    compute: () => {
      invoked += 1;
    }
  };
  const recordResult = ws32.validateWs32DecisionRecord(callbackRecord, {});
  assert.equal(recordResult.ok, false);
  assert.ok(recordResult.errors.some(entry => entry.code === 'callback_not_allowed'));
  assert.equal(invoked, 0);
});

test('WS32 wiring patch is narrow and preserves shared and production boundaries', () => {
  const files = WS32_WIRING_PATCH.map(entry => entry.file);
  for (const file of [
    'packages/site-spec/src/index.mjs',
    'packages/site-spec/package.json',
    'packages/site-spec/src/ws10-independent/review.mjs',
    'packages/site-spec/test/scaffold/skeleton.test.mjs',
    'docs/M6_WEBSITE_WIRING.md',
    'tests/m6-website-wiring-check.mjs',
    '.github/workflows/test.yml',
    'distribution/release-matrix.json'
  ]) {
    assert.ok(files.includes(file), file);
  }
  const manifestPatch = WS32_WIRING_PATCH.find(entry => entry.file === 'packages/site-spec/package.json');
  assert.match(manifestPatch.after, /"\.\/ws32": "\.\/src\/ws32-owner\/index\.js"/);
  assert.match(manifestPatch.after, /"ws32": "node \.\/src\/ws32-owner\/cli\.js"/);
  assert.doesNotMatch(manifestPatch.after, /dependencies|workspaces/);
  const allowlistPatch = WS32_WIRING_PATCH.find(entry => entry.file === 'packages/site-spec/src/ws10-independent/review.mjs');
  assert.match(allowlistPatch.after, /ws32-owner/);
  const releasePatch = WS32_WIRING_PATCH.find(entry => entry.file === 'distribution/release-matrix.json');
  assert.equal(releasePatch.action, 'none');
  const ciPatch = WS32_WIRING_PATCH.find(entry => entry.file === '.github/workflows/test.yml');
  assert.equal(ciPatch.action, 'none-required');
  assert.equal(WS32_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(WS32_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws32-owner/*.test.mjs');
  assert.ok(WS32_CI_INTEGRATION.verificationCommands.includes('npm --prefix packages/site-spec test'));
  assert.ok(WS32_CI_INTEGRATION.verificationCommands.includes('npm test'));
});

test('WS32 pure core modules avoid Node built-ins and docs exist in the owned slice', () => {
  for (const file of ['contract.js', 'design-review.js', 'ownership.js', 'rollback.js', 'gate.js', 'index.js']) {
    const path = resolve(SRC, file);
    assert.ok(existsSync(path), file);
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:/, file);
    assert.doesNotMatch(source, /\bcreateHash\b|\bexecFileSync\b|\bwriteFile\b|\breadFileSync\b/, file);
    assert.doesNotMatch(source, /\bfetch\s*\(/, file);
  }
  for (const file of ['runner.js', 'recorder.js', 'verify.js', 'cli.js', 'README.md']) {
    assert.ok(existsSync(resolve(SRC, file)), file);
  }
  assert.equal(typeof ws32.buildWs32Review, 'function');
  assert.equal(typeof ws32.validateWs32Review, 'function');
  assert.equal(typeof ws32.validateWs32OwnerDecision, 'function');
  assert.equal(typeof ws32.buildWs32DecisionRecord, 'function');
  assert.equal(typeof ws32.validateWs32DecisionRecord, 'function');
  assert.equal(typeof ws32.buildWs32ReleaseIssueRequest, 'function');
  assert.equal(typeof ws32.renderWs32ReviewMarkdown, 'function');
  assert.equal(typeof ws32.renderWs32DecisionMarkdown, 'function');
  assert.equal(WS32_ERROR_CODES.outputExists, 'output_exists');
});
