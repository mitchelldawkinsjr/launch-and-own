// WS31 live handoff, validation refusal, bundle writer and verifier tests
// (M6 hub #313, work thread #420).
//
// Exercises the real WS29/WS30/WS25/WS26/WS27 entry points once through
// runWs31Handoff, then proves tamper/stale/substituted evidence refusals and
// brand-new-directory-only bundle writes with no network/provider/matrix edit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { canonicalJson } from '../../src/ws23-verify/shared.js';
import * as ws25 from '../../src/ws25-approved/index.js';
import * as ws26 from '../../src/ws26-deterministic/index.js';
import * as ws27 from '../../src/ws27-standalone/index.js';
import { collectEngineSourceFiles } from '../../src/ws27-standalone/repository.js';
import {
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SOURCE_FIXED_FILES,
  WS27_SOURCE_PATHS,
  WS27_SOURCE_ROLE_BY_FILE
} from '../../src/ws27-standalone/contract.js';
import { cleanSnapshot } from './snapshot.mjs';
import {
  WS31_EXTERNAL_INTEGRATIONS,
  WS31_FEATURE_FLAGS,
  WS31_HOST_PATH,
  WS31_NOTICE,
  WS31_PRODUCTION_BLOCKERS,
  WS31_RELEASE_MATRIX_PATH,
  WS31_REQUIRED_COMPATIBILITY_CHECKS,
  WS31_REQUIRED_PERFORMANCE_MEASUREMENTS,
  WS31_REQUIRED_WS29_GROUPS,
  WS31_ROLLBACK_PROCEDURE,
  WS31_SCHEMA,
  WS31_SOURCE_BRIEF_PATH,
  WS31_VERSION
} from '../../src/ws31-write/contract.js';

const ROOT = cleanSnapshot();
const load = name => import(pathToFileURL(join(ROOT, 'packages/site-spec/src/ws31-write', name)));
const { computeWs31HandoffDigest, renderWs31HandoffMarkdown, validateWs31Handoff } = await load('handoff.js');
const { writeWs31HandoffBundle } = await load('exporter.js');
const { formatWs31HandoffSummary, runWs31Handoff } = await load('runner.js');
const { verifyWs31Bundle } = await load('verify.js');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const MATRIX_BYTES = readFileSync(join(ROOT, WS31_RELEASE_MATRIX_PATH));
const MATRIX_SHA256 = sha256(MATRIX_BYTES);
const HEAD = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

let handoffPromise = null;
function getHandoff() {
  if (!handoffPromise) handoffPromise = runWs31Handoff({ root: ROOT });
  return handoffPromise;
}

async function withTemp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ws31-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function clonePreviewFixture() {
  const host = JSON.parse(readFileSync(join(ROOT, WS31_HOST_PATH), 'utf8'));
  const brief = JSON.parse(readFileSync(join(ROOT, WS31_SOURCE_BRIEF_PATH), 'utf8'));
  const approvedOutput = ws25.adaptManualBriefToSiteSpec(brief, { config: host.config });
  const preview = ws26.generateExactPreview({ host, approvedOutput });
  const engineSources = collectEngineSourceFiles({ root: ROOT });
  const standaloneBundle = ws27.createStandaloneExport({ host, approvedOutput, engineSources });
  return { host, brief, approvedOutput, preview, engineSources, standaloneBundle };
}

function expectInvalid(mutate, pattern, options = {}) {
  const copy = clone(globalThis.__ws31HandoffForTests ?? null);
  assert.ok(copy, 'handoff fixture must be loaded');
  mutate(copy);
  if (typeof pattern === 'object' && pattern.resign) {
    copy.handoffDigest = computeWs31HandoffDigest(copy);
  }
  const validation = validateWs31Handoff(copy, options);
  assert.equal(validation.ok, false, 'expected validation refusal');
  const text = validation.formattedErrors.join('\n');
  assert.match(text, new RegExp(typeof pattern === 'string' ? pattern : pattern.code));
  return validation;
}

test('WS31 generates a complete, digest-bound owner review handoff from live evidence', async () => {
  const handoff = await getHandoff();
  globalThis.__ws31HandoffForTests = handoff;
  assert.equal(handoff.schema, WS31_SCHEMA);
  assert.equal(handoff.version, WS31_VERSION);
  assert.equal(handoff.notice, WS31_NOTICE);
  assert.equal(handoff.status, 'ready-for-owner-review');
  assert.equal(handoff.ok, true);
  assert.equal(handoff.selfApproved, false);
  assert.equal(handoff.ownerAcceptanceRequired, true);
  assert.equal(handoff.ownerAcceptanceRecorded, false);
  assert.equal(handoff.approvalRecorded, false);
  assert.equal(handoff.productionReady, false);
  assert.equal(handoff.productionWired, false);
  assert.equal(handoff.deployment, false);
  assert.equal(handoff.publication, false);
  assert.equal(handoff.providerCalls, false);
  assert.equal(handoff.releaseMatrixChanged, false);
  assert.equal(handoff.exactCommit, HEAD);
  assert.equal(handoff.commit.sha, HEAD);
  assert.equal(handoff.commit.short, HEAD.slice(0, 7));
  assert.match(handoff.exactCommit, /^[a-f0-9]{40}$/);
  assert.equal(handoff.commit.worktreeClean, true);
  assert.equal(handoff.releaseMatrix.path, WS31_RELEASE_MATRIX_PATH);
  assert.equal(handoff.releaseMatrix.sha256, MATRIX_SHA256);
  assert.equal(handoff.releaseMatrix.bytes, MATRIX_BYTES.byteLength);
  assert.equal(handoff.releaseMatrix.changed, false);
  assert.equal(handoff.handoffDigest, computeWs31HandoffDigest(handoff));
  assert.match(handoff.handoffDigest, /^[a-f0-9]{64}$/);
  assert.equal(handoff.registryDigest, sha256(canonicalJson(handoff.registry)));
  assert.equal(handoff.registry.schema, 'launch-and-own/ws31-owner-review-registry');
  assert.equal(handoff.registry.catalog.variantCount, 35);
  assert.equal(handoff.registry.catalog.familyCount, 18);
  assert.equal(handoff.registry.catalog.defaultRegistryCount, 14);
  assert.equal(handoff.deliverables.length, 14);

  const validation = validateWs31Handoff(handoff, {
    expectedCommit: HEAD,
    expectedMatrixSha256: MATRIX_SHA256
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.productionReady, false);
  assert.equal(validation.ownerAcceptanceRecorded, false);

  // WS29 evidence summary and manifest comparison.
  const ws29 = handoff.evidence.ws29;
  assert.equal(ws29.ok, true);
  assert.equal(ws29.reportDigest.length, 64);
  assert.equal(ws29.summary.groupCount, 15);
  assert.equal(ws29.summary.groupPassed, 15);
  assert.equal(ws29.summary.checkFailed, 0);
  assert.equal(ws29.summary.negativeFailed, 0);
  assert.equal(ws29.summary.refusalSinkCalls, 0);
  assert.equal(ws29.summary.fetchCalls, 0);
  assert.equal(ws29.summary.manifestHashesMatch, true);
  assert.equal(ws29.summary.cleanEnvironmentBuild, true);
  assert.deepEqual(ws29.groups.map(group => group.id), [...WS31_REQUIRED_WS29_GROUPS]);
  assert.ok(ws29.groups.every(group => group.ok === true && group.failed === 0));
  assert.ok(ws29.negative.total > 0);
  assert.equal(ws29.negative.passed, ws29.negative.total);
  assert.equal(ws29.negative.failed, 0);
  assert.equal(ws29.negative.refusalSinkCalls, 0);
  assert.deepEqual(ws29.negative.successSinkCases, [
    { id: 'ws26-approved-export-valid', sinkCalls: 1 },
    { id: 'ws27-approved-export-valid', sinkCalls: 1 }
  ]);
  assert.equal(ws29.manifest.allHashesMatch, true);
  for (const key of ['specDigest', 'planDigest', 'previewDigest', 'manifestDigest', 'contentHash', 'buildHash', 'identityDigest', 'sourceArchiveSha256', 'staticArchiveSha256']) {
    assert.match(ws29.manifest[key], /^[a-f0-9]{64}$/, key);
  }
  assert.equal(ws29.manifest.sourceFileCount, WS27_SOURCE_PATHS.length);
  assert.equal(ws29.verticalPresets.length, 5);
  assert.equal(ws29.routes.length, 2);
  assert.equal(ws29.contactClaims.mockStatus, 'submitted');
  assert.equal(ws29.contactClaims.mockVerified, false);
  assert.equal(ws29.contactClaims.mockSimulated, true);
  assert.equal(ws29.contactClaims.providerCalled, false);
  assert.equal(ws29.contactClaims.externalSend, false);

  // WS30 independent review evidence with tenant/duplicate refusals.
  const ws30 = handoff.evidence.ws30;
  assert.equal(ws30.ok, true);
  assert.deepEqual(ws30.functions.map(entry => [entry.id, entry.ok]), [
    ['auditApprovalBoundary', true],
    ['auditUnavailableContact', true],
    ['auditStandaloneArtifacts', true]
  ]);
  assert.equal(ws30.evidenceDigest, sha256(canonicalJson({
    approvalBoundary: ws30.approvalBoundary,
    unavailableContact: ws30.unavailableContact,
    standaloneArtifacts: ws30.standaloneArtifacts,
    tenantProbes: ws30.tenantProbes,
    duplicateProbes: ws30.duplicateProbes
  })));
  assert.equal(ws30.approvalBoundary.refusalSinkCalls, 0);
  assert.equal(ws30.approvalBoundary.fetchCalls, 0);
  assert.equal(ws30.approvalBoundary.allCaseSinkCallsCorrect, true);
  assert.equal(ws30.unavailableContact.unconfigured.canSubmit, false);
  assert.equal(ws30.unavailableContact.demo.canSubmit, false);
  assert.equal(ws30.unavailableContact.demo.providerCalled, false);
  assert.equal(ws30.tenantProbes.length, 3);
  assert.ok(ws30.tenantProbes.every(probe => probe.status === 'pass' && probe.providerWrites === 0));
  assert.deepEqual(ws30.tenantProbes.map(probe => probe.refusalCodes[0]), [
    'checkpoint_binding_mismatch', 'tenant_account_mismatch', 'tenant_owner_mismatch'
  ]);
  assert.deepEqual(ws30.duplicateProbes, [
    { id: 'clicks.duplicate-authorize', status: 'pass', secondCode: 'authorize_duplicate', executions: 1 },
    { id: 'clicks.duplicate-apply', status: 'pass', secondCode: 'apply_duplicate', providerWrites: 1 }
  ]);

  // Preview example.
  const preview = handoff.previewExample;
  assert.equal(preview.previewOnly, true);
  assert.equal(preview.approvalRecorded, false);
  assert.equal(preview.publication, false);
  assert.equal(preview.verified, true);
  assert.equal(preview.fileCount, preview.files.length);
  assert.equal(preview.totalBytes, preview.files.reduce((sum, file) => sum + file.bytes, 0));
  assert.ok(preview.files.length > 0);
  assert.deepEqual(preview.routeUrls, ['/']);
  assert.equal(preview.specDigest, ws29.manifest.specDigest);
  assert.equal(preview.previewDigest, ws29.manifest.previewDigest);
  assert.equal(preview.manifestDigest, ws29.manifest.manifestDigest);
  for (const file of preview.files) {
    assert.equal(sha256(file.content), file.sha256);
    assert.equal(Buffer.byteLength(file.content, 'utf8'), file.bytes);
    assert.doesNotMatch(file.content, /<script\b|<iframe\b|<form\b|launch-and-own/i);
  }
  assert.doesNotMatch(JSON.stringify(preview), /demo-tenant|demo-owner|demo-site|scopeKey/);

  // Generated source example.
  const source = handoff.sourceExample;
  assert.equal(source.centralServicesRequired, false);
  assert.equal(source.offlineExport, true);
  assert.equal(source.approvalRecorded, false);
  assert.equal(source.publication, false);
  assert.equal(source.published, false);
  assert.equal(source.verified, true);
  assert.equal(source.fixtureIdentityCheck.passed, true);
  assert.equal(source.fixtureIdentityCheck.markerCount, 3);
  assert.equal(source.sourceArchive.file, 'site-source.zip');
  assert.equal(source.staticArchive.file, 'site-static.zip');
  assert.equal(source.sourceArchive.sha256, ws29.manifest.sourceArchiveSha256);
  assert.equal(source.staticArchive.sha256, ws29.manifest.staticArchiveSha256);
  assert.deepEqual(source.sourceArchive.entries.map(entry => entry.path), [...WS27_SOURCE_PATHS].sort());
  for (const entry of source.sourceArchive.entries) {
    assert.equal(entry.role, WS27_SOURCE_ROLE_BY_FILE[entry.path]);
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
  }
  assert.deepEqual(source.fixedFiles, [...WS27_SOURCE_FIXED_FILES]);
  assert.deepEqual(source.reproducibleCommands, [...WS27_REPRODUCIBLE_COMMANDS]);
  assert.equal(source.sourceFileCount, WS27_SOURCE_PATHS.length);
  assert.deepEqual(source.packageManifest.dependencies, {});
  assert.deepEqual(source.packageManifest.devDependencies, {});
  assert.equal(source.packageManifest.private, true);
  assert.equal(source.packageManifest.type, 'module');
  assert.equal(source.packageManifest.scripts.build, 'node ./build.mjs --out ./dist');
  assert.equal(source.packageManifest.scripts.verify, 'node ./build.mjs --check');
  assert.ok(source.cleanBuild.ok && source.cleanBuild.cleanEnvironment);
  assert.equal(source.cleanBuild.networkUsed, false);
  assert.equal(source.cleanBuild.centralServicesRequired, false);
  assert.equal(source.cleanBuild.tempRemoved, true);
  assert.ok(source.cleanBuild.commandsRun.includes('node build.mjs --out dist'));
  assert.ok(source.cleanBuild.commandsRun.includes('node build.mjs --check'));
  assert.equal(source.zipContract.ok, true);
  assert.equal(source.zipContract.matchesExistingZipContract, true);
  assert.equal(source.zipContract.publicationPathsValid, true);
  assert.equal(source.zipContract.noNewPublicationCode, true);
  assert.deepEqual(
    source.staticArchive.entries.map(entry => ({ path: entry.path, sha256: entry.sha256, bytes: entry.bytes })),
    preview.files.map(file => ({ path: file.localPath, sha256: file.sha256, bytes: file.bytes }))
  );
  for (const key of ['specDigest', 'planDigest', 'previewDigest', 'identityDigest', 'contentHash', 'buildHash', 'manifestDigest']) {
    assert.equal(source[key], preview[key], key);
  }
  assert.doesNotMatch(JSON.stringify(source), /demo-tenant|demo-owner|demo-site|scopeKey/);

  // Compatibility and performance reports.
  const compatibility = handoff.compatibility;
  assert.equal(compatibility.ok, true);
  assert.deepEqual(compatibility.checks.map(entry => entry.id), [...WS31_REQUIRED_COMPATIBILITY_CHECKS]);
  assert.ok(compatibility.checks.every(entry => entry.ok === true));
  assert.equal(compatibility.ws29Compatibility.recomposedDeterministically, true);
  assert.equal(compatibility.ws29Compatibility.legacySiteRenderer, true);
  assert.equal(compatibility.ws29Compatibility.registriesUnchanged, true);

  const performance = handoff.performance;
  assert.equal(performance.ok, true);
  assert.deepEqual(performance.measurements.map(entry => entry.id), [...WS31_REQUIRED_PERFORMANCE_MEASUREMENTS]);
  for (const entry of performance.measurements) {
    assert.ok(Number.isFinite(entry.ms) && entry.ms >= 0 && entry.ms <= 600000, entry.id);
    assert.equal(entry.kind, 'local-node-runtime-observation');
  }
  assert.ok(performance.assertions.length >= 8);
  assert.ok(performance.assertions.every(entry => entry.ok === true));
  assert.equal(performance.recordedM4Lighthouse.performanceDigest, '526a0eb7106249abb2480c807e1a7b8a49f7765822899eda9ebe1e991c5b15fe');
  assert.equal(performance.recordedM4Lighthouse.matrixDigest, 'b1bee8b5e968b2bb');
  assert.equal(performance.recordedM4Lighthouse.status, 'target-met');
  assert.equal(performance.recordedM4Lighthouse.summary.pageCount, 6);
  assert.equal(performance.recordedM4Lighthouse.summary.passCount, 6);
  assert.equal(performance.recordedM4Lighthouse.conditions.server.loopbackOnly, true);
  assert.equal(performance.sizes.previewFileCount, preview.fileCount);
  assert.equal(performance.sizes.previewBytes, preview.totalBytes);
  assert.equal(performance.sizes.sourceArchiveBytes, source.sourceArchive.bytes);

  // Consent, flags, rollback, blockers and proposals.
  assert.deepEqual(handoff.externalIntegrations, clone(WS31_EXTERNAL_INTEGRATIONS));
  assert.ok(handoff.externalIntegrations.every(entry => entry.consentRequired === true &&
    entry.invokedByThisHandoff === false && entry.providerCalls === false && entry.liveVerified === false));
  assert.deepEqual(handoff.featureFlags, clone(WS31_FEATURE_FLAGS));
  assert.ok(handoff.featureFlags.every(flag => flag.enabledByHandoff === false));
  assert.deepEqual(handoff.rollback, clone(WS31_ROLLBACK_PROCEDURE));
  assert.equal(handoff.rollback.releaseMatrixTouched, false);
  assert.equal(handoff.productionReadiness.productionReady, false);
  assert.equal(handoff.productionReadiness.blockerCount, WS31_PRODUCTION_BLOCKERS.length);
  assert.deepEqual(handoff.productionReadiness.blockers, clone(WS31_PRODUCTION_BLOCKERS));
  assert.equal(handoff.pilotProposal.status, 'proposed-awaiting-owner-signoff');
  assert.equal(handoff.pilotProposal.started, false);
  assert.equal(handoff.pilotProposal.startsAutomatically, false);
  assert.equal(handoff.independentAcceptanceProposal.status, 'proposed-only-after-owner-signoff-and-pilot');
  assert.equal(handoff.independentAcceptanceProposal.ownerPilotDoesNotCount, true);
  assert.equal(handoff.independentAcceptanceProposal.startsAutomatically, false);
  assert.equal(handoff.independentAcceptanceProposal.scheduled, false);

  // Deterministic Markdown includes all owner review sections and no leaks.
  const markdown = renderWs31HandoffMarkdown(handoff);
  assert.equal(markdown, renderWs31HandoffMarkdown(clone(handoff)));
  for (const heading of [
    '## Review pin and boundary', '## Deliverables checklist', '## Registry, CLI and docs',
    '## Live integration QA and adversarial review evidence', '## Preview example',
    '## Generated customer-owned source example', '## Compatibility report', '## Performance report',
    '## External integrations requiring consent', '## Feature flags and rollback procedure',
    '## Production readiness blockers', '## Separate owner-controlled disposable pilot (proposed only)',
    '## Separate independent customer acceptance (proposed only after signoff)', '## Limitations',
    '## Owner review next step (WS32)'
  ]) {
    assert.ok(markdown.includes(heading), heading);
  }
  assert.ok(markdown.includes(handoff.exactCommit));
  assert.ok(markdown.includes(handoff.handoffDigest));
  assert.ok(markdown.includes(handoff.releaseMatrix.sha256));
  assert.doesNotMatch(markdown, /demo-tenant|demo-owner|demo-site|scopeKey/);
  const summary = formatWs31HandoffSummary(handoff);
  assert.match(summary, /WS31 owner review handoff: READY FOR OWNER REVIEW/);
  assert.match(summary, /production ready: false/);
  assert.match(summary, /no deployment, publication, provider call/);
});

test('WS31 validation refuses tampered, stale, substituted, self-approving and leaking handoffs', async () => {
  const handoff = await getHandoff();
  globalThis.__ws31HandoffForTests = handoff;

  // Stale/substituted options.
  expectInvalid(copy => {
    copy.exactCommit = '0'.repeat(40);
    copy.commit.sha = '0'.repeat(40);
    copy.commit.short = '0000000';
    copy.handoffDigest = computeWs31HandoffDigest(copy);
  }, 'stale_commit', { expectedCommit: HEAD });
  expectInvalid(() => {}, { code: 'stale_matrix_digest' }, { expectedMatrixSha256: 'f'.repeat(64) });
  expectInvalid(() => {}, { code: 'stale_handoff_digest' }, { expectedHandoffDigest: 'f'.repeat(64) });
  expectInvalid(() => {}, { code: 'stale_preview_digest' }, { expectedPreviewDigest: 'f'.repeat(64) });
  expectInvalid(() => {}, { code: 'stale_source_archive_sha256' }, { expectedSourceArchiveSha256: 'f'.repeat(64) });
  expectInvalid(() => {}, { code: 'stale_registry_digest' }, { expectedRegistryDigest: 'f'.repeat(64) });

  // Self-approval, acceptance, production, deployment, publication, provider and matrix claims.
  const resign = code => ({ code, resign: true });
  expectInvalid(copy => { copy.selfApproved = true; }, resign('handoff_self_approval'));
  expectInvalid(copy => { copy.ownerAcceptanceRecorded = true; }, resign('owner_acceptance_recorded'));
  expectInvalid(copy => { copy.ownerAcceptanceRequired = false; }, resign('owner_acceptance_requirement_missing'));
  expectInvalid(copy => { copy.approvalRecorded = true; }, resign('approval_recorded'));
  expectInvalid(copy => { copy.productionReady = true; }, resign('production_ready_claim'));
  expectInvalid(copy => { copy.productionWired = true; }, resign('production_wired_claim'));
  expectInvalid(copy => { copy.deployment = true; }, resign('deployment_claim'));
  expectInvalid(copy => { copy.publication = true; }, resign('publication_claim'));
  expectInvalid(copy => { copy.providerCalls = true; }, resign('provider_claim'));
  expectInvalid(copy => { copy.releaseMatrixChanged = true; }, resign('release_matrix_changed_claim'));
  expectInvalid(copy => { copy.releaseMatrix.changed = true; }, resign('invalid_release_matrix_pin'));
  expectInvalid(copy => { copy.releaseMatrix.sha256 = 'not-a-sha'; }, resign('invalid_release_matrix_pin'));
  expectInvalid(copy => { copy.releaseMatrix.sha256 = 'f'.repeat(64); }, resign('stale_matrix_digest'), { expectedMatrixSha256: MATRIX_SHA256 });

  // Proposals must never auto-start or count owner pilot as independent acceptance.
  expectInvalid(copy => { copy.pilotProposal.startsAutomatically = true; }, resign('fixed_section_mismatch'));
  expectInvalid(copy => { copy.pilotProposal.started = true; }, resign('fixed_section_mismatch'));
  expectInvalid(copy => { copy.independentAcceptanceProposal.ownerPilotDoesNotCount = false; }, resign('proposal_gate_invalid'));
  expectInvalid(copy => { copy.independentAcceptanceProposal.scheduled = true; }, resign('fixed_section_mismatch'));
  expectInvalid(copy => { copy.featureFlags[0].enabledByHandoff = true; }, resign('fixed_section_mismatch'));
  expectInvalid(copy => { copy.externalIntegrations[0].consentRequired = false; }, resign('fixed_section_mismatch'));
  expectInvalid(copy => { copy.externalIntegrations[0].invokedByThisHandoff = true; }, resign('fixed_section_mismatch'));
  expectInvalid(copy => { copy.productionReadiness.blockers.pop(); }, resign('production_readiness_invalid'));
  expectInvalid(copy => { copy.productionReadiness.productionReady = true; }, resign('production_readiness_invalid'));

  // Registry, evidence, preview/source examples, compatibility and performance substitution.
  expectInvalid(copy => {
    copy.registry.catalog.variantCount = 34;
    copy.registryDigest = sha256(canonicalJson(copy.registry));
  }, resign('registry_mismatch'));
  expectInvalid(copy => { copy.registryDigest = 'f'.repeat(64); }, resign('registry_digest_mismatch'));
  expectInvalid(copy => { copy.evidence.ws29.summary.groupPassed = 14; }, resign('ws29_group_summary_mismatch'));
  expectInvalid(copy => { copy.evidence.ws29.summary.negativeFailed = 1; }, resign('ws29_negative_summary_mismatch'));
  expectInvalid(copy => { copy.evidence.ws29.negative.refusalSinkCalls = 1; }, resign('ws29_negative_evidence_mismatch'));
  expectInvalid(copy => { copy.evidence.ws29.negative.caseIds.shift(); }, resign('ws29_negative_case_ids_invalid'));
  expectInvalid(copy => { copy.evidence.ws30.approvalBoundary.successes[0].sinkCalls = 0; }, resign('ws30_approval_boundary_invalid'));
  expectInvalid(copy => { copy.evidence.ws29.negative.successSinkCases[0].sinkCalls = 0; }, resign('ws29_success_sink_mismatch'));
  expectInvalid(copy => { copy.evidence.ws29.manifest.allHashesMatch = false; }, resign('ws29_manifest_hash_mismatch'));
  expectInvalid(copy => { copy.evidence.ws29.manifest.previewFiles[0].sha256 = 'f'.repeat(64); }, resign('ws29_manifest_file_mismatch'));
  expectInvalid(copy => { copy.evidence.ws30.tenantProbes[0].providerWrites = 1; }, resign('ws30_tenant_probes_invalid'));
  expectInvalid(copy => { copy.evidence.ws30.duplicateProbes[0].executions = 2; }, resign('ws30_duplicate_probes_invalid'));
  expectInvalid(copy => { copy.evidence.ws30.approvalBoundary.refusalSinkCalls = 1; }, resign('ws30_approval_boundary_invalid'));
  expectInvalid(copy => { copy.evidence.ws30.unavailableContact.demo.canSubmit = true; }, resign('ws30_unavailable_contact_invalid'));
  expectInvalid(copy => { copy.evidence.ws30.standaloneArtifacts.centralServicesRequired = true; }, resign('ws30_standalone_artifacts_invalid'));
  expectInvalid(copy => { copy.evidence.ws30.evidenceDigest = 'f'.repeat(64); }, resign('ws30_evidence_digest_mismatch'));
  expectInvalid(copy => { copy.previewExample.files[0].content = copy.previewExample.files[0].content + '<!-- x -->'; }, resign('preview_example_file_invalid'));
  expectInvalid(copy => { copy.previewExample.previewDigest = 'f'.repeat(64); }, resign('preview_example_digest_mismatch'));
  expectInvalid(copy => {
    copy.sourceExample.sourceArchive.entries[0].sha256 = 'f'.repeat(64);
  }, resign('source_example_entries_digest_mismatch'));
  expectInvalid(copy => {
    copy.sourceExample.sourceArchive.entries[0].sha256 = 'not-hex';
  }, resign('source_example_entry_invalid'));
  expectInvalid(copy => { copy.sourceExample.sourceArchive.entries.reverse(); }, resign('source_example_entries_mismatch'));
  expectInvalid(copy => { copy.sourceExample.packageManifest.dependencies.leftpad = '1.0.0'; }, resign('source_example_package_invalid'));
  expectInvalid(copy => { copy.sourceExample.cleanBuild.networkUsed = true; }, resign('source_example_clean_build_invalid'));
  expectInvalid(copy => { copy.sourceExample.zipContract.matchesExistingZipContract = false; }, resign('source_example_zip_contract_invalid'));
  expectInvalid(copy => { copy.compatibility.checks[0].ok = false; }, resign('compatibility_checks_invalid'));
  expectInvalid(copy => { copy.performance.measurements[0].ms = -1; }, resign('performance_measurement_invalid'));
  expectInvalid(copy => { copy.performance.recordedM4Lighthouse.performanceDigest = 'f'.repeat(64); }, resign('performance_recorded_m4_invalid'));
  expectInvalid(copy => { copy.performance.sizes.previewFileCount = 99; }, resign('performance_sizes_mismatch'));

  // Malformed shape, notice/schema/version and privacy/secret leaks.
  expectInvalid(copy => { copy.notice = 'changed'; }, resign('invalid_notice'));
  expectInvalid(copy => { copy.schema = 'other'; }, resign('invalid_schema'));
  expectInvalid(copy => { copy.version = 99; }, resign('invalid_version'));
  expectInvalid(copy => { copy.commit.branch = 'demo-tenant'; }, resign('privacy_marker_leak'));
  expectInvalid(copy => { copy.commit.branch = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'; }, resign('secret_leak'));
  expectInvalid(copy => { copy.registry.streams.push({ milestone: 'X' }); }, resign('registry_mismatch'));
  assert.equal(validateWs31Handoff(null).ok, false);
  assert.equal(validateWs31Handoff({}).ok, false);

  // Recompute proof: a structurally valid re-signed handoff still validates.
  const resigned = clone(handoff);
  resigned.performance.measurements[0].ms += 1;
  resigned.handoffDigest = computeWs31HandoffDigest(resigned);
  assert.equal(validateWs31Handoff(resigned, { expectedCommit: HEAD }).ok, true);
});

test('WS31 bundle writer and verifier read-only enforce examples, digest, commit and matrix pins', async (t) => {
  const handoff = await getHandoff();
  assert.equal(sha256(readFileSync(join(ROOT, WS31_RELEASE_MATRIX_PATH))), MATRIX_SHA256);
  const matrixBefore = readFileSync(join(ROOT, WS31_RELEASE_MATRIX_PATH));
  const temp = await withTemp(t);
  const bundleDir = join(temp, 'owner-review');
  const fixture = clonePreviewFixture();
  const written = await writeWs31HandoffBundle({
    handoff,
    outputDirectory: bundleDir,
    preview: fixture.preview,
    standaloneBundle: fixture.standaloneBundle
  });
  assert.equal(written.ok, true);
  assert.equal(written.handoffDigest, handoff.handoffDigest);
  assert.equal(written.exactCommit, HEAD);
  assert.equal(written.approvalRecorded, false);
  assert.equal(written.publication, false);
  assert.equal(written.deployment, false);
  assert.equal(written.providerCalls, false);
  assert.equal(written.releaseMatrixChanged, false);
  for (const path of [
    'handoff.json', 'handoff.md', 'registry.json', 'reports/compatibility.json',
    'reports/performance.json', 'examples/preview-manifest.json',
    'examples/preview/index.html', 'examples/site-source.zip', 'examples/site-static.zip',
    'examples/source/package.json', 'examples/source/package-lock.json',
    'examples/source/build.mjs', 'examples/source/build-config.json',
    'examples/source/site-spec.json', 'examples/source/README.md',
    'examples/example-manifest.json'
  ]) {
    assert.ok(existsSync(join(bundleDir, path)), path);
  }
  assert.equal(await readFile(join(bundleDir, 'handoff.md'), 'utf8'), renderWs31HandoffMarkdown(handoff));
  assert.equal(await readFile(join(bundleDir, 'examples/preview/index.html'), 'utf8'),
    handoff.previewExample.files[0].content);
  assert.equal(sha256(await readFile(join(bundleDir, 'examples/site-source.zip'))),
    handoff.sourceExample.sourceArchive.sha256);
  const sourceManifest = JSON.parse(await readFile(join(bundleDir, 'examples/source/package.json'), 'utf8'));
  assert.deepEqual(sourceManifest.dependencies, {});
  assert.deepEqual(sourceManifest.devDependencies, {});

  const verified = await verifyWs31Bundle({ directory: bundleDir, root: ROOT });
  assert.equal(verified.ok, true, verified.formattedErrors.join('\n'));
  assert.equal(verified.bundleVerified, true);
  assert.equal(verified.manifestVerified, true);
  assert.ok(verified.filesChecked > 50);
  assert.equal(verified.handoffDigest, handoff.handoffDigest);
  assert.equal(verified.exactCommit, HEAD);
  assert.equal(verified.expectedCommit, HEAD);
  assert.equal(verified.expectedMatrixSha256, MATRIX_SHA256);
  assert.equal(verified.approvalRecorded, false);
  assert.equal(verified.productionReady, false);

  // Stale/substituted expected pins refuse without modifying the bundle.
  const wrongCommit = await verifyWs31Bundle({ directory: bundleDir, root: ROOT, expectedCommit: '0'.repeat(40) });
  assert.equal(wrongCommit.ok, false);
  assert.match(wrongCommit.formattedErrors.join('\n'), /stale_commit/);
  const wrongDigest = await verifyWs31Bundle({ directory: bundleDir, root: ROOT, expectedHandoffDigest: 'f'.repeat(64) });
  assert.equal(wrongDigest.ok, false);
  assert.match(wrongDigest.formattedErrors.join('\n'), /stale_handoff_digest/);
  const wrongMatrix = await verifyWs31Bundle({ directory: bundleDir, root: ROOT, expectedMatrixSha256: 'f'.repeat(64) });
  assert.equal(wrongMatrix.ok, false);
  assert.match(wrongMatrix.formattedErrors.join('\n'), /stale_matrix_digest/);

  // Writer refuses an existing directory and does not modify its files.
  const handoffBefore = await readFile(join(bundleDir, 'handoff.json'));
  await assert.rejects(writeWs31HandoffBundle({
    handoff,
    outputDirectory: bundleDir,
    preview: fixture.preview,
    standaloneBundle: fixture.standaloneBundle
  }), { code: 'output_exists' });
  assert.deepEqual(await readFile(join(bundleDir, 'handoff.json')), handoffBefore);

  // Writer refuses invalid/stale handoff or mismatched live examples before creating output.
  const refusedOne = join(temp, 'refused-invalid');
  const tamperedHandoff = clone(handoff);
  tamperedHandoff.previewExample.files[0].content += '<!-- tamper -->';
  await assert.rejects(writeWs31HandoffBundle({
    handoff: tamperedHandoff,
    outputDirectory: refusedOne,
    preview: fixture.preview,
    standaloneBundle: fixture.standaloneBundle
  }), { code: 'invalid_handoff' });
  assert.equal(existsSync(refusedOne), false);

  const refusedTwo = join(temp, 'refused-mismatch');
  const mismatchedPreview = {
    ...fixture.preview,
    files: fixture.preview.files.map(file => ({ ...file, content: file.content + '<!-- x -->' }))
  };
  await assert.rejects(writeWs31HandoffBundle({
    handoff,
    outputDirectory: refusedTwo,
    preview: mismatchedPreview,
    standaloneBundle: fixture.standaloneBundle
  }), { code: 'bundle_invalid' });
  assert.equal(existsSync(refusedTwo), false);

  // Unknown callback-like options are refused without invocation.
  let callbackCalls = 0;
  await assert.rejects(writeWs31HandoffBundle({
    handoff,
    outputDirectory: join(temp, 'refused-callback'),
    preview: fixture.preview,
    standaloneBundle: fixture.standaloneBundle,
    sink: () => { callbackCalls += 1; }
  }), { code: 'unknown_option' });
  assert.equal(callbackCalls, 0);
  assert.equal(existsSync(join(temp, 'refused-callback')), false);
  await assert.rejects(runWs31Handoff({ root: ROOT, sink: () => { callbackCalls += 1; } }), { code: 'unknown_option' });
  assert.equal(callbackCalls, 0);
  const verifyCallback = await verifyWs31Bundle({ directory: bundleDir, root: ROOT, callback: () => { callbackCalls += 1; } });
  assert.equal(verifyCallback.ok, false);
  assert.equal(callbackCalls, 0);

  // Tampered bundle artifacts are refused and nothing is overwritten.
  const previewPath = join(bundleDir, 'examples/preview/index.html');
  const originalPreview = await readFile(previewPath);
  await writeFile(previewPath, Buffer.concat([originalPreview, Buffer.from('<!-- tamper -->')]));
  const tamperedPreview = await verifyWs31Bundle({ directory: bundleDir, root: ROOT });
  assert.equal(tamperedPreview.ok, false);
  assert.match(tamperedPreview.formattedErrors.join('\n'), /bundle_file_mismatch|bundle_preview_mismatch/);
  await writeFile(previewPath, originalPreview);

  const handoffPath = join(bundleDir, 'handoff.json');
  const originalHandoffText = await readFile(handoffPath, 'utf8');
  const parsedHandoff = JSON.parse(originalHandoffText);
  parsedHandoff.commit.branch = 'tampered';
  await writeFile(handoffPath, JSON.stringify(parsedHandoff, null, 2) + '\n');
  const tamperedHandoffResult = await verifyWs31Bundle({ directory: bundleDir, root: ROOT });
  assert.equal(tamperedHandoffResult.ok, false);
  assert.match(tamperedHandoffResult.formattedErrors.join('\n'), /handoff_digest_mismatch|bundle_manifest_mismatch/);
  await writeFile(handoffPath, originalHandoffText);

  const sourceReadmePath = join(bundleDir, 'examples/source/README.md');
  const originalReadme = await readFile(sourceReadmePath);
  await unlink(sourceReadmePath);
  const missingSource = await verifyWs31Bundle({ directory: bundleDir, root: ROOT });
  assert.equal(missingSource.ok, false);
  assert.match(missingSource.formattedErrors.join('\n'), /bundle_file_missing/);
  await writeFile(sourceReadmePath, originalReadme);

  const staticZipPath = join(bundleDir, 'examples/site-static.zip');
  const originalStaticZip = await readFile(staticZipPath);
  await writeFile(staticZipPath, Buffer.concat([originalStaticZip, Buffer.from('x')]));
  const tamperedArchive = await verifyWs31Bundle({ directory: bundleDir, root: ROOT });
  assert.equal(tamperedArchive.ok, false);
  assert.match(tamperedArchive.formattedErrors.join('\n'), /bundle_archive_mismatch|bundle_file_mismatch/);
  await writeFile(staticZipPath, originalStaticZip);

  // Restored bundle verifies again and the release matrix stayed untouched.
  const verifiedAgain = await verifyWs31Bundle({ directory: bundleDir, root: ROOT });
  assert.equal(verifiedAgain.ok, true, verifiedAgain.formattedErrors.join('\n'));
  assert.equal(sha256(readFileSync(join(ROOT, WS31_RELEASE_MATRIX_PATH))), MATRIX_SHA256);
  assert.deepEqual(readFileSync(join(ROOT, WS31_RELEASE_MATRIX_PATH)), matrixBefore);
});

test('WS31 refuses dirty checkouts for exact-commit readiness before writing anything', async (t) => {
  const dirty = clone(await getHandoff());
  dirty.commit.worktreeClean = false;
  dirty.handoffDigest = computeWs31HandoffDigest(dirty);
  assert.match(validateWs31Handoff(dirty).formattedErrors.join('\n'), /dirty_worktree/);

  const temp = await withTemp(t);
  const output = join(temp, 'bundle');
  const fixture = clonePreviewFixture();
  await assert.rejects(writeWs31HandoffBundle({
    handoff: dirty,
    outputDirectory: output,
    preview: fixture.preview,
    standaloneBundle: fixture.standaloneBundle
  }), { code: 'invalid_handoff' });

  // Tracked edit, then untracked file, in the checkout that runs the generator.
  const tracked = join(ROOT, 'packages/site-spec/src/ws31-write/README.md');
  const original = await readFile(tracked);
  const untracked = join(ROOT, 'packages/site-spec/src/ws31-write/untracked.js');
  await writeFile(tracked, Buffer.concat([original, Buffer.from('dirty\n')]));
  await assert.rejects(runWs31Handoff({ root: ROOT, outputDirectory: output }), { code: 'dirty_worktree' });
  // A clean --root must not launder a dirty generator checkout.
  const otherRoot = cleanSnapshot();
  await assert.rejects(runWs31Handoff({ root: otherRoot, outputDirectory: output }), { code: 'dirty_worktree' });
  await writeFile(tracked, original);
  await writeFile(untracked, 'export {};\n');
  await assert.rejects(runWs31Handoff({ root: ROOT, outputDirectory: output }), { code: 'dirty_worktree' });
  await rm(untracked);
  assert.equal(existsSync(output), false);
});
