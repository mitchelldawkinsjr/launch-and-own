// WS31 contract, registry and wiring-patch tests (M6 hub #313, work thread #420).
// Fast offline pure checks; no live runner or network is used here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws31 from '../../src/ws31-write/index.js';
import {
  WS31_ACCEPTANCE_SCHEMA,
  WS31_APPROVED_SCOPE,
  WS31_CI_INTEGRATION,
  WS31_CONTRACT,
  WS31_DELIVERABLES,
  WS31_DEPENDENCIES,
  WS31_ERROR_CODES,
  WS31_EXTERNAL_INTEGRATIONS,
  WS31_FEATURE_FLAGS,
  WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL,
  WS31_LIMITATIONS,
  WS31_NOTICE,
  WS31_PILOT_PROPOSAL,
  WS31_PILOT_SCHEMA,
  WS31_PRODUCTION_BLOCKERS,
  WS31_REGISTRY_SCHEMA,
  WS31_REGISTRY_VERSION,
  WS31_RELEASE_MATRIX_PATH,
  WS31_REQUIRED_COMPATIBILITY_CHECKS,
  WS31_REQUIRED_PERFORMANCE_MEASUREMENTS,
  WS31_ROLLBACK_PROCEDURE,
  WS31_ROLLBACK_SCHEMA,
  WS31_SCHEMA,
  WS31_SCOPE,
  WS31_VERIFICATION_COMMANDS,
  WS31_VERSION,
  WS31_WIRING_PATCH
} from '../../src/ws31-write/contract.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SRC = resolve(ROOT, 'packages/site-spec/src/ws31-write');

test('WS31 contract pins the offline owner review handoff boundary and deliverables', () => {
  assert.equal(WS31_SCHEMA, 'launch-and-own/ws31-owner-review-handoff');
  assert.equal(WS31_VERSION, 1);
  assert.equal(WS31_APPROVED_SCOPE, 'ws24/v1:offline-ws6-static-only');
  assert.match(WS31_NOTICE, /does not record owner acceptance, start a pilot, deploy, publish, call a provider/i);
  assert.match(WS31_NOTICE, /release-matrix\.json/i);
  assert.equal(WS31_SCOPE.productionWired, false);
  assert.equal(WS31_SCOPE.productionSideEffects, false);
  assert.equal(WS31_SCOPE.deploymentImplemented, false);
  assert.equal(WS31_SCOPE.publicationImplemented, false);
  assert.equal(WS31_SCOPE.providerCalls, false);
  assert.equal(WS31_SCOPE.releaseMatrixChanged, false);
  assert.equal(WS31_SCOPE.ownerAcceptanceRecorded, false);
  assert.equal(WS31_SCOPE.pilotStarted, false);
  assert.equal(WS31_DEPENDENCIES.releaseMatrixChanged, false);
  assert.equal(WS31_DEPENDENCIES.networkRequired, false);
  assert.equal(WS31_DEPENDENCIES.centralServicesRequired, false);
  assert.deepEqual(WS31_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(WS31_DEPENDENCIES.packageDependenciesAdded, []);
  assert.ok(WS31_DEPENDENCIES.requires.includes('ws29-integration@1'));
  assert.ok(WS31_DEPENDENCIES.requires.includes('ws30-independent@1'));
  for (const adapter of ['./runner.js', './exporter.js', './verify.js', './cli.js']) {
    assert.ok(WS31_DEPENDENCIES.nodeOnlyAdapters.includes(adapter));
  }
  assert.equal(WS31_RELEASE_MATRIX_PATH, 'distribution/release-matrix.json');

  const deliverableIds = WS31_DELIVERABLES.map(entry => entry.id);
  for (const id of [
    'registry', 'cli', 'docs', 'preview-example', 'generated-source-example',
    'compatibility-report', 'performance-report', 'external-integrations-consent',
    'feature-flag-rollback', 'production-readiness-blockers', 'exact-commit',
    'owner-disposable-pilot-proposal', 'independent-customer-acceptance-proposal', 'release-matrix-unchanged'
  ]) {
    assert.ok(deliverableIds.includes(id), id);
  }
  assert.equal(new Set(deliverableIds).size, deliverableIds.length);
  assert.ok(WS31_DELIVERABLES.every(entry => entry.title && entry.section && entry.description));
  assert.equal(WS31_CONTRACT.requirement.includes('registry/CLI/docs'), true);
  assert.equal(WS31_REQUIRED_COMPATIBILITY_CHECKS.length, 11);
  assert.equal(WS31_REQUIRED_PERFORMANCE_MEASUREMENTS.length, 5);
  assert.ok(WS31_LIMITATIONS.some(line => /no owner acceptance, pilot start, deployment/i.test(line)));
  assert.ok(WS31_LIMITATIONS.some(line => /never starts or schedules/i.test(line)));
  assert.equal(WS31_ERROR_CODES.releaseMatrixChanged, undefined);
  assert.equal(typeof WS31_ERROR_CODES.outputExists, 'string');
});

test('WS31 external integrations all require explicit consent and are not invoked', () => {
  const ids = WS31_EXTERNAL_INTEGRATIONS.map(entry => entry.id);
  for (const id of [
    'customer-contact-form', 'owner-approved-export', 'github-cloudflare-publication',
    'optional-ai-brief-copy', 'existing-toolkit-services', 'customer-ai-chatbot',
    'hosted-oauth-onboarding'
  ]) {
    assert.ok(ids.includes(id), id);
  }
  for (const integration of WS31_EXTERNAL_INTEGRATIONS) {
    assert.equal(integration.consentRequired, true, integration.id);
    assert.equal(integration.invokedByThisHandoff, false, integration.id);
    assert.equal(integration.providerCalls, false, integration.id);
    assert.equal(integration.externalSend, false, integration.id);
    assert.equal(integration.liveVerified, false, integration.id);
    assert.ok(Array.isArray(integration.consentRequirements) && integration.consentRequirements.length > 0, integration.id);
    assert.ok(Array.isArray(integration.consentKeys) && integration.consentKeys.length > 0, integration.id);
    assert.equal(typeof integration.defaultState, 'string');
    assert.ok(integration.defaultState.length > 0);
  }
  const contact = WS31_EXTERNAL_INTEGRATIONS.find(entry => entry.id === 'customer-contact-form');
  assert.deepEqual(contact.consentKeys, ['costApproved', 'privacyApproved']);
  assert.equal(contact.provider, 'customer-forms');
  assert.match(contact.notes, /No Worker is created and no message is sent/i);
  const ai = WS31_EXTERNAL_INTEGRATIONS.find(entry => entry.id === 'optional-ai-brief-copy');
  assert.match(ai.notes, /manual WS25 brief adapter only/i);
  const oauth = WS31_EXTERNAL_INTEGRATIONS.find(entry => entry.id === 'hosted-oauth-onboarding');
  assert.match(oauth.notes, /not claimed live/i);
});

test('WS31 feature flags default safe and rollback procedure is non-destructive and complete', () => {
  const flagIds = WS31_FEATURE_FLAGS.map(flag => flag.id);
  assert.deepEqual(flagIds, [
    'native-site-spec-adapter',
    'contact-form-integration',
    'optional-ai-brief-copy',
    'm6-handoff-production-wiring'
  ]);
  const byId = new Map(WS31_FEATURE_FLAGS.map(flag => [flag.id, flag]));
  assert.equal(byId.get('native-site-spec-adapter').defaultState, 'disabled');
  assert.equal(byId.get('contact-form-integration').defaultState, 'unconfigured');
  assert.equal(byId.get('optional-ai-brief-copy').defaultState, 'manual-only');
  assert.equal(byId.get('m6-handoff-production-wiring').defaultState, 'offline-only-not-production-wired');
  for (const flag of WS31_FEATURE_FLAGS) {
    assert.equal(flag.enabledByHandoff, false, flag.id);
    assert.equal(flag.ownerControlled, true, flag.id);
    assert.equal(flag.requiresOptIn, true, flag.id);
    assert.ok(Array.isArray(flag.enablementRequirements) && flag.enablementRequirements.length > 0, flag.id);
    assert.ok(flag.allowedStates.includes(flag.defaultState), flag.id);
  }

  assert.equal(WS31_ROLLBACK_PROCEDURE.schema, WS31_ROLLBACK_SCHEMA);
  assert.equal(WS31_ROLLBACK_PROCEDURE.productionRollbackRequired, false);
  assert.equal(WS31_ROLLBACK_PROCEDURE.dataRollbackRequired, false);
  assert.equal(WS31_ROLLBACK_PROCEDURE.providerCleanupRequired, false);
  assert.equal(WS31_ROLLBACK_PROCEDURE.releaseMatrixTouched, false);
  assert.equal(WS31_ROLLBACK_PROCEDURE.preservesExistingBoundaries, true);
  assert.deepEqual(WS31_ROLLBACK_PROCEDURE.steps.map(step => step.order), [1, 2, 3, 4, 5]);
  assert.deepEqual(WS31_ROLLBACK_PROCEDURE.steps.map(step => step.id), [
    'confirm-defaults-and-no-production-effects',
    'disable-flags',
    'revert-wiring-patch',
    'remove-owned-slice',
    'verify-existing-boundaries'
  ]);
  assert.ok(WS31_ROLLBACK_PROCEDURE.steps.every(step => step.destroysData === false && step.verification));
  assert.ok(WS31_ROLLBACK_PROCEDURE.steps.some(step => step.paths.includes('packages/site-spec/src/ws31-write') &&
    step.paths.includes('packages/site-spec/test/ws31-write')));
  assert.ok(WS31_ROLLBACK_PROCEDURE.verificationCommands.includes('npm test'));
  assert.ok(WS31_VERIFICATION_COMMANDS.includes('npm run qa:distribution'));
});

test('WS31 records honest production blockers and signoff-gated proposals only', () => {
  const blockerCodes = WS31_PRODUCTION_BLOCKERS.map(blocker => blocker.code);
  for (const code of [
    'owner_acceptance_missing',
    'production_wiring_absent',
    'native_adapter_default_disabled',
    'contact_live_submission_not_wired',
    'hosted_oauth_not_live_verified',
    'independent_customer_acceptance_missing',
    'browser_evidence_limited',
    'm2_m4_owner_approval_pending',
    'performance_evidence_loopback_only',
    'archive_provenance_unsigned'
  ]) {
    assert.ok(blockerCodes.includes(code), code);
  }
  assert.equal(new Set(blockerCodes).size, blockerCodes.length);
  for (const blocker of WS31_PRODUCTION_BLOCKERS) {
    assert.equal(blocker.severity, 'blocking');
    assert.equal(blocker.requiredBeforeProduction, true);
    assert.ok(blocker.summary && blocker.ownerAction && blocker.area);
  }

  assert.equal(WS31_PILOT_PROPOSAL.schema, WS31_PILOT_SCHEMA);
  assert.equal(WS31_PILOT_PROPOSAL.status, 'proposed-awaiting-owner-signoff');
  assert.equal(WS31_PILOT_PROPOSAL.ownerControlled, true);
  assert.equal(WS31_PILOT_PROPOSAL.disposableOnly, true);
  assert.equal(WS31_PILOT_PROPOSAL.startsAutomatically, false);
  assert.equal(WS31_PILOT_PROPOSAL.started, false);
  assert.equal(WS31_PILOT_PROPOSAL.requiresOwnerSignoff, true);
  assert.match(WS31_PILOT_PROPOSAL.signoffGate, /WS32 owner acceptance gate bound to this exact handoffDigest and commit/);
  assert.ok(WS31_PILOT_PROPOSAL.prohibited.some(line => /production deployment|spend|OAuth scopes/i.test(line)));
  assert.ok(WS31_PILOT_PROPOSAL.prohibited.some(line => /independent customer acceptance/i.test(line)));

  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.schema, WS31_ACCEPTANCE_SCHEMA);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.status, 'proposed-only-after-owner-signoff-and-pilot');
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.requiresOwnerSignoff, true);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.requiresSeparateReleaseIssue, true);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.independentCustomerRequired, true);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.ownerPilotDoesNotCount, true);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.startsAutomatically, false);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.scheduled, false);
  assert.equal(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL.started, false);
});

test('WS31 registry summarizes the live catalog, streams, CLI and docs without mutation claims', () => {
  const registry = ws31.buildWs31OwnerReviewRegistry();
  assert.equal(registry.schema, WS31_REGISTRY_SCHEMA);
  assert.equal(registry.version, WS31_REGISTRY_VERSION);
  assert.equal(registry.catalog.variantCount, 35);
  assert.equal(registry.catalog.familyCount, 18);
  assert.equal(registry.catalog.variantIds.length, 35);
  assert.equal(new Set(registry.catalog.variantIds).size, 35);
  assert.equal(registry.catalog.defaultRegistryCount, 14);
  assert.equal(registry.catalog.industryPresets.length, 4);
  assert.equal(registry.catalog.routeFixtures.length, 2);
  assert.deepEqual(registry.catalog.deviceWidths.map(entry => entry.width), [375, 768, 1440]);
  assert.equal(registry.catalog.breakpoints.narrowMaxPx, 640);
  assert.equal(registry.streams.at(-1).milestone, 'M6');
  assert.ok(registry.streams.at(-1).streams.includes('WS31-write'));
  assert.ok(registry.streams.at(-1).streams.includes('WS32-owner-acceptance'));
  assert.match(registry.streams.at(-1).notes, /WS32 owner acceptance gate is pending/);
  assert.ok(registry.streams.every(entry => entry.productionWired === false));
  assert.ok(registry.cli.some(entry => entry.id === 'ws31-run'));
  assert.ok(registry.cli.some(entry => entry.id === 'ws31-run-out'));
  assert.ok(registry.cli.some(entry => entry.id === 'ws31-verify'));
  assert.ok(registry.cli.every(entry => entry.network === false && entry.mutatesExistingFiles === false));
  assert.ok(registry.docs.some(entry => entry.path === 'packages/site-spec/src/ws31-write/README.md' &&
    entry.existsInThisSlice === true));
  assert.ok(registry.docs.some(entry => entry.path === 'docs/M6_WEBSITE_WIRING.md' &&
    entry.kind === 'proposed-wiring-record'));
  assert.equal(registry.releaseMatrix.path, 'distribution/release-matrix.json');
  assert.equal(registry.releaseMatrix.readOnly, true);
  assert.equal(registry.releaseMatrix.changedByWs31, false);
  assert.equal(registry.contracts.nativeAdapterDefault.enabled, false);
  assert.equal(registry.contracts.contactDefault.enabled, false);
  assert.equal(registry.contracts.optimalAiPolicy, undefined);
  assert.equal(registry.contracts.optionalAiPolicy.manualWorksWithoutAi, true);
  assert.equal(registry.productionWired, false);
  assert.equal(registry.ownerAcceptanceRecorded, false);
});

test('WS31 wiring patch is narrow and preserves the release matrix and shared boundaries', () => {
  const files = WS31_WIRING_PATCH.map(entry => entry.file);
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
  const manifestPatch = WS31_WIRING_PATCH.find(entry => entry.file === 'packages/site-spec/package.json');
  assert.match(manifestPatch.after, /"\.\/ws31": "\.\/src\/ws31-write\/index\.js"/);
  assert.match(manifestPatch.after, /"ws31": "node \.\/src\/ws31-write\/cli\.js"/);
  assert.doesNotMatch(manifestPatch.after, /dependencies|workspaces/);
  const releasePatch = WS31_WIRING_PATCH.find(entry => entry.file === 'distribution/release-matrix.json');
  assert.equal(releasePatch.action, 'none');
  const ciPatch = WS31_WIRING_PATCH.find(entry => entry.file === '.github/workflows/test.yml');
  assert.equal(ciPatch.action, 'none-required');
  assert.equal(WS31_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(WS31_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws31-write/*.test.mjs');
  assert.ok(WS31_CI_INTEGRATION.verificationCommands.includes('npm --prefix packages/site-spec test'));
  assert.ok(WS31_CI_INTEGRATION.verificationCommands.includes('npm test'));
});

test('WS31 pure core modules avoid Node built-ins and docs exist in the owned slice', () => {
  for (const file of ['contract.js', 'registry.js', 'reports.js', 'handoff.js', 'index.js']) {
    const path = resolve(SRC, file);
    assert.ok(existsSync(path), file);
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:/, file);
    assert.doesNotMatch(source, /\bcreateHash\b|\bexecFileSync\b|\bwriteFile\b|\breadFileSync\b/, file);
  }
  for (const file of ['runner.js', 'exporter.js', 'verify.js', 'cli.js', 'README.md']) {
    assert.ok(existsSync(resolve(SRC, file)), file);
  }
  assert.equal(typeof ws31.buildWs31Handoff, 'function');
  assert.equal(typeof ws31.validateWs31Handoff, 'function');
  assert.equal(typeof ws31.renderWs31HandoffMarkdown, 'function');
  assert.equal(typeof ws31.buildWs31CompatibilityReport, 'function');
  assert.equal(typeof ws31.buildWs31PerformanceReport, 'function');
  assert.equal(typeof ws31.computeWs31HandoffDigest, 'function');
});
