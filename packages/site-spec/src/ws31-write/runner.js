// WS31 Node-only owner review handoff runner (M6 hub #313, work thread #420).
//
// Runs the live WS29 integration QA harness, WS30 independent adversarial
// review, WS14 tenant/duplicate guardrail probes, WS25/WS26 exact preview and
// WS27 standalone source/static export examples, validates the recorded M4
// performance evidence and writes the optional brand-new review bundle.
// No network, provider, publication, deployment, spend or release-matrix edit
// exists here.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws22 from '../ws22-independent/index.mjs';
import * as ws23 from '../ws23-verify/index.js';
import { canonicalJson } from '../ws23-verify/shared.js';
import * as ws25 from '../ws25-approved/index.js';
import * as ws26 from '../ws26-deterministic/index.js';
import * as ws27 from '../ws27-standalone/index.js';
import {
  collectEngineSourceFiles,
  verifyStaticArchiveThroughExistingZipContract
} from '../ws27-standalone/repository.js';
import {
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SOURCE_ROLE_BY_FILE
} from '../ws27-standalone/contract.js';
import { runWs29Integration } from '../ws29-integration/runner.js';
import {
  auditApprovalBoundary,
  auditStandaloneArtifacts,
  auditUnavailableContact
} from '../ws30-independent/review.js';
import {
  countValue,
  refusalCodes,
  runProbe,
  statusValue
} from '../../../../tests/ws14-security/assert-probes.mjs';
import {
  WS31_CONTACT_CONFIG_PATH,
  WS31_CONTACT_DEMO_CONFIG_PATH,
  WS31_CONTACT_FIELDS_PATH,
  WS31_ERROR_CODES,
  WS31_HOST_PATH,
  WS31_NOTICE,
  WS31_RECORDED_M4_PERFORMANCE,
  WS31_RELEASE_MATRIX_PATH,
  WS31_SCHEMA,
  WS31_SOURCE_BRIEF_PATH,
  WS31_VERSION
} from './contract.js';
import { buildWs31Handoff, renderWs31HandoffMarkdown, validateWs31Handoff } from './handoff.js';
import { buildWs31CompatibilityReport, buildWs31PerformanceReport } from './reports.js';
import { buildWs31OwnerReviewRegistry } from './registry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const decoder = new TextDecoder('utf-8', { fatal: true });

function sha256Hex(bytesOrText) {
  return createHash('sha256').update(bytesOrText).digest('hex');
}

function readJson(root, path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

function findCheck(report, id) {
  for (const group of report.groups ?? []) {
    for (const check of group.checks ?? []) {
      if (check.id === id) return check;
    }
  }
  return null;
}

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function readGitCommit(root) {
  let sha;
  try {
    sha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  } catch {
    throw makeError(WS31_ERROR_CODES.gitCommitUnavailable, 'Could not resolve the exact Git HEAD commit');
  }
  if (!/^[a-f0-9]{40}$/.test(sha)) {
    throw makeError(WS31_ERROR_CODES.gitCommitUnavailable, 'Git HEAD did not resolve to a 40-character commit SHA');
  }
  const committedAt = execFileSync('git', ['show', '-s', '--format=%cI', sha], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim() || 'HEAD';
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return {
    exactCommit: sha,
    commit: {
      sha,
      short: sha.slice(0, 7),
      committedAt: committedAt.slice(0, 80),
      branch: branch.slice(0, 200),
      worktreeClean: status.trim().length === 0
    }
  };
}

// Generator code loads from ROOT and inputs from root: both must be exactly the named commit.
function readCleanGitCommit(root) {
  const result = readGitCommit(root);
  const generator = root === ROOT ? result : readGitCommit(ROOT);
  if (!result.commit.worktreeClean || !generator.commit.worktreeClean ||
    generator.exactCommit !== result.exactCommit) {
    throw makeError(WS31_ERROR_CODES.dirtyWorktree,
      'Commit or remove local changes first: the handoff must be generated from a clean checkout of the named commit');
  }
  return result;
}

function buildPreviewExample({ root, host, approvedOutput, preview, previewVerification }) {
  assert.equal(previewVerification.ok, true, 'WS26 preview verification must pass');
  assert.equal(previewVerification.reproduced, true, 'WS26 preview must be reproducible');
  assert.equal(approvedOutput.aiUsed, false, 'WS31 preview example must use manual brief copy');
  assert.equal(approvedOutput.aiRequested, false, 'WS31 preview example must not request AI');
  const files = preview.files.map(file => ({
    path: file.path,
    localPath: file.localPath,
    kind: file.kind,
    contentType: file.contentType,
    content: file.content,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  return {
    source: 'WS25 manual brief -> WS26 deterministic exact preview',
    sourceBriefPath: WS31_SOURCE_BRIEF_PATH,
    hostFixturePath: WS31_HOST_PATH,
    adapter: preview.adapter,
    sourceKind: preview.source,
    previewOnly: true,
    approvalRecorded: false,
    publication: false,
    ownerApprovalRequired: true,
    importedZipSeparate: true,
    verified: true,
    specDigest: preview.specDigest,
    planDigest: preview.planDigest,
    previewDigest: preview.digest,
    manifestDigest: preview.manifestDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    identityDigest: preview.identityDigest,
    layout: preview.manifest.layout,
    preset: preview.manifest.preset,
    colorMode: preview.manifest.colorMode,
    density: preview.manifest.density,
    routeUrls: preview.routes.map(route => route.urlPath),
    fileCount: files.length,
    totalBytes,
    manifestCounts: preview.manifest.counts,
    seoOrigin: preview.seo?.origin ?? null,
    previewManifestSha256: sha256Hex(JSON.stringify(preview.manifest, null, 2) + '\n'),
    files
  };
}

function buildSourceExample({
  host,
  approvedOutput,
  bundle,
  standaloneVerification,
  zipContract,
  preview,
  cleanCheck,
  zipCheck,
  tempDirectoryCleaned
}) {
  assert.equal(standaloneVerification.ok, true, 'WS27 standalone verification must pass');
  assert.equal(standaloneVerification.matches, true, 'WS27 standalone verification must match');
  assert.equal(zipContract.ok, true, 'Existing ZIP contract check must pass');
  assert.equal(bundle.centralServicesRequired, false, 'Standalone source build must not require central services');
  const sourceZipEntries = ws27.readStoreZip(bundle.sourcePackage.archive.bytes);
  const sourceEntries = sourceZipEntries
    .map(entry => ({
      path: entry.path,
      sha256: sha256Hex(entry.bytes),
      bytes: entry.bytes.byteLength,
      role: WS27_SOURCE_ROLE_BY_FILE[entry.path] ?? 'unknown'
    }))
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  const staticEntries = bundle.staticBuild.files.map(file => ({
    path: file.path,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const packageEntry = sourceZipEntries.find(entry => entry.path === 'package.json');
  assert.ok(packageEntry, 'Standalone source archive must include package.json');
  const packageManifestFull = JSON.parse(decoder.decode(packageEntry.bytes));
  const packageManifest = {
    name: packageManifestFull.name,
    version: packageManifestFull.version,
    private: packageManifestFull.private,
    type: packageManifestFull.type,
    description: packageManifestFull.description,
    engines: packageManifestFull.engines,
    scripts: packageManifestFull.scripts,
    dependencies: packageManifestFull.dependencies,
    devDependencies: packageManifestFull.devDependencies
  };
  const readmeEntry = sourceZipEntries.find(entry => entry.path === 'README.md');
  assert.ok(readmeEntry, 'Standalone source archive must include README.md');
  const commands = [...bundle.sourcePackage.commands];
  assert.deepEqual(commands, [...WS27_REPRODUCIBLE_COMMANDS],
    'Standalone reproducible commands must match the WS27 contract');

  const previewText = preview.files.map(file => file.content).join('\n');
  const staticText = bundle.staticBuild.files.map(file => file.content).join('\n');
  const sourceText = sourceZipEntries.map(entry => decoder.decode(entry.bytes)).join('\n');
  const markers = [...new Set([host.site.id, host.site.tenantId, host.session.tenantId, host.session.userId])]
    .filter(value => typeof value === 'string' && value.length > 0);
  const markerLeak = markers.some(marker =>
    previewText.includes(marker) || staticText.includes(marker) || sourceText.includes(marker));
  assert.equal(markerLeak, false, 'Preview/source examples must not leak fixture identity markers');
  assert.equal(markers.length, 3, 'Fixture identity check must cover three distinct markers');

  assert.equal(cleanCheck?.ok, true, 'WS29 clean-environment build check must pass');
  assert.equal(zipCheck?.ok, true, 'WS29 ZIP contract roundtrip check must pass');

  return {
    source: 'WS27 standalone customer-owned source + static build',
    schema: bundle.schema,
    version: bundle.version,
    adapter: bundle.adapter,
    sourceKind: bundle.source,
    importedZipSeparate: bundle.importedZipSeparate,
    offlineExport: bundle.offlineExport,
    approvalRecorded: false,
    publication: false,
    published: false,
    ownerApprovalRequired: true,
    centralServicesRequired: false,
    independentBuild: bundle.independentBuild === true,
    verified: true,
    cleanBuildOk: true,
    zipContractOk: true,
    specDigest: bundle.specDigest,
    planDigest: bundle.planDigest,
    previewDigest: bundle.previewDigest,
    identityDigest: bundle.identityDigest,
    contentHash: bundle.contentHash,
    buildHash: bundle.buildHash,
    manifestDigest: bundle.manifestDigest,
    fixtureIdentityCheck: {
      passed: true,
      markerCount: markers.length
    },
    sourceArchive: {
      file: 'site-source.zip',
      sha256: bundle.sourcePackage.archive.sha256,
      bytes: bundle.sourcePackage.archive.bytes.byteLength,
      entryCount: sourceEntries.length,
      entriesDigest: sha256Hex(canonicalJson(sourceEntries)),
      entries: sourceEntries
    },
    staticArchive: {
      file: 'site-static.zip',
      sha256: bundle.staticBuild.archive.sha256,
      bytes: bundle.staticBuild.archive.bytes.byteLength,
      entryCount: staticEntries.length,
      entriesDigest: sha256Hex(canonicalJson(staticEntries)),
      entries: staticEntries
    },
    packageManifest,
    readme: {
      path: 'README.md',
      sha256: sha256Hex(readmeEntry.bytes),
      bytes: readmeEntry.bytes.byteLength
    },
    buildScript: (() => {
      const entry = sourceEntries.find(item => item.path === 'build.mjs');
      return { path: 'build.mjs', sha256: entry?.sha256 ?? null, bytes: entry?.bytes ?? null };
    })(),
    buildConfig: (() => {
      const entry = sourceEntries.find(item => item.path === 'build-config.json');
      return { path: 'build-config.json', sha256: entry?.sha256 ?? null, bytes: entry?.bytes ?? null };
    })(),
    fixedFiles: [...ws27.WS27_SOURCE_FIXED_FILES],
    sourceFileCount: ws27.WS27_SOURCE_PATHS.length,
    engineFileCount: ws27.WS27_ENGINE_SOURCE_PATHS.length,
    reproducibleCommands: commands,
    cleanBuild: {
      ok: cleanCheck.ok === true,
      cleanEnvironment: cleanCheck.details?.cleanEnvironment === true,
      networkUsed: cleanCheck.details?.networkUsed === true,
      centralServicesRequired: cleanCheck.details?.centralServicesRequired === true,
      tempRemoved: tempDirectoryCleaned === true,
      matchesStaticArchive: cleanCheck.ok === true &&
        standaloneVerification.sourceArchiveSha256 === bundle.sourcePackage.archive.sha256 &&
        standaloneVerification.staticArchiveSha256 === bundle.staticBuild.archive.sha256,
      commandsRun: Array.isArray(cleanCheck.details?.commandsRun) ? [...cleanCheck.details.commandsRun] : []
    },
    zipContract: {
      ok: zipCheck.ok === true && zipContract.ok === true,
      matchesExistingZipContract: zipContract.matchesExistingZipContract === true,
      publicationPathsValid: zipContract.publicationPathsValid === true,
      noNewPublicationCode: zipContract.noNewPublicationCode === true
    }
  };
}

function compactWs29Report(report, preview, previewExample, sourceExample) {
  const comparison = report.manifestComparison;
  const negativeCases = report.negativeCases;
  const successIds = new Set(['ws26-approved-export-valid', 'ws27-approved-export-valid']);
  const groupOrder = [];
  for (const entry of negativeCases) {
    if (!groupOrder.includes(entry.group)) groupOrder.push(entry.group);
  }
  const negativeGroups = groupOrder.map(group => {
    const entries = negativeCases.filter(entry => entry.group === group);
    const failed = entries.filter(entry => !entry.ok);
    return {
      id: group,
      total: entries.length,
      passed: entries.length - failed.length,
      failed: failed.length,
      ok: entries.length > 0 && failed.length === 0
    };
  });
  return {
    schema: report.schema,
    version: report.version,
    ok: report.ok === true,
    reportDigest: sha256Hex(canonicalJson(report)),
    environment: {
      node: report.environment.node,
      platform: report.environment.platform,
      cleanBuildMinimalEnvironment: report.environment.cleanBuildMinimalEnvironment === true,
      centralServicesRequired: report.environment.centralServicesRequired === true
    },
    summary: {
      groupCount: report.summary.groupCount,
      groupPassed: report.summary.groupPassed,
      groupFailed: [...report.summary.groupFailed],
      checkCount: report.summary.checkCount,
      checkPassed: report.summary.checkPassed,
      checkFailed: report.summary.checkFailed,
      presetCount: report.summary.presetCount,
      routeFixtureCount: report.summary.routeFixtureCount,
      negativeCaseCount: report.summary.negativeCaseCount,
      negativePassed: report.summary.negativePassed,
      negativeFailed: report.summary.negativeFailed,
      refusalSinkCalls: report.summary.refusalSinkCalls,
      manifestHashesMatch: report.summary.manifestHashesMatch === true,
      cleanEnvironmentBuild: report.summary.cleanEnvironmentBuild === true,
      fetchCalls: report.summary.fetchCalls,
      tempDirectoryCleaned: report.summary.tempDirectoryCleaned === true
    },
    groups: report.groups.map(group => ({
      id: group.id,
      ok: group.ok === true,
      checkCount: group.checkCount,
      passed: group.passed,
      failed: group.failed
    })),
    negative: {
      total: negativeCases.length,
      passed: negativeCases.filter(entry => entry.ok).length,
      failed: negativeCases.filter(entry => !entry.ok).length,
      refusalSinkCalls: report.summary.refusalSinkCalls,
      allRefusalSinksZero: negativeCases.every(entry =>
        !Object.hasOwn(entry, 'sinkCalls') ||
        (successIds.has(entry.id) ? entry.sinkCalls === 1 : entry.sinkCalls === 0)),
      caseIds: negativeCases.map(entry => entry.id),
      groups: negativeGroups,
      successSinkCases: ['ws26-approved-export-valid', 'ws27-approved-export-valid'].map(id => ({
        id,
        sinkCalls: negativeCases.find(entry => entry.id === id)?.sinkCalls ?? null
      }))
    },
    manifest: {
      specDigest: comparison.specDigest,
      planDigest: preview.planDigest,
      previewDigest: previewExample.previewDigest,
      manifestDigest: comparison.manifestDigest,
      contentHash: comparison.contentHash,
      buildHash: comparison.buildHash,
      identityDigest: comparison.identityDigest,
      allHashesMatch: comparison.allHashesMatch === true,
      sourceArchiveSha256: comparison.sourceArchiveSha256,
      staticArchiveSha256: comparison.staticArchiveSha256,
      sourceFileCount: comparison.sourceFileCount,
      staticFileCount: comparison.staticFileCount,
      previewFiles: comparison.previewFiles.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      })),
      exportFiles: comparison.exportFiles.map(file => ({
        path: file.path,
        sourcePath: file.sourcePath,
        sha256: file.sha256,
        bytes: file.bytes
      }))
    },
    compatibility: {
      recomposedDeterministically: report.compatibility.recomposedDeterministically === true,
      legacySiteRenderer: report.compatibility.legacySiteRenderer === true,
      registriesUnchanged: report.compatibility.registriesUnchanged === true
    },
    verticalPresets: report.verticalPresets.map(entry => ({
      id: entry.id,
      layout: entry.layout,
      pageCount: entry.pageCount,
      fileCount: entry.fileCount,
      specDigest: entry.specDigest,
      approvalDigest: entry.approvalDigest,
      assetRights: entry.assetRights ?? null
    })),
    routes: report.routes.map(entry => ({
      id: entry.id,
      layout: entry.layout,
      pageCount: entry.pageCount,
      fileCount: entry.fileCount,
      routes: [...entry.routes],
      specDigest: entry.specDigest,
      approvalDigest: entry.approvalDigest,
      previewDigest: entry.previewDigest
    })),
    contactClaims: {
      mockStatus: report.contactClaims.mockStatus,
      mockVerified: report.contactClaims.mockVerified,
      mockSimulated: report.contactClaims.mockSimulated,
      providerCalled: report.contactClaims.providerCalled,
      externalSend: report.contactClaims.externalSend
    }
  };
}

async function collectWs30Evidence(ws29Report) {
  await auditApprovalBoundary();
  await auditStandaloneArtifacts();
  await auditUnavailableContact();

  const tenantExpected = [
    ['tenant.foreign-approval-envelope', 'checkpoint_binding_mismatch'],
    ['tenant.other-account-evidence', 'tenant_account_mismatch'],
    ['tenant.other-owner-evidence', 'tenant_owner_mismatch']
  ];
  const tenantProbes = [];
  for (const [id, expectedCode] of tenantExpected) {
    const result = await runProbe(id);
    assert.equal(result.status, 'pass', id);
    const codes = refusalCodes(result);
    assert.deepEqual(codes, [expectedCode], id);
    const providerWrites = countValue(result, 'provider.writes');
    assert.equal(providerWrites, 0, id);
    tenantProbes.push({ id, status: 'pass', refusalCodes: codes, providerWrites });
  }

  const authorization = await runProbe('clicks.duplicate-authorize');
  assert.equal(authorization.status, 'pass');
  const secondAuthorize = statusValue(authorization, 'second_authorize.code');
  assert.equal(secondAuthorize, 'authorize_duplicate');
  const authorizeExecutions = countValue(authorization, 'executions');
  assert.equal(authorizeExecutions, 1);
  const apply = await runProbe('clicks.duplicate-apply');
  assert.equal(apply.status, 'pass');
  const secondApply = statusValue(apply, 'second_apply.code');
  assert.equal(secondApply, 'apply_duplicate');
  const applyWrites = countValue(apply, 'provider.writes');
  assert.equal(applyWrites, 1);
  const duplicateProbes = [
    { id: 'clicks.duplicate-authorize', status: 'pass', secondCode: secondAuthorize, executions: authorizeExecutions },
    { id: 'clicks.duplicate-apply', status: 'pass', secondCode: secondApply, providerWrites: applyWrites }
  ];

  const negative = ws29Report.negativeCases;
  const successIds = new Set(['ws26-approved-export-valid', 'ws27-approved-export-valid']);
  const checkedRefusals = negative
    .filter(entry => entry.group === 'stale-approval' && !successIds.has(entry.id))
    .map(entry => entry.id);
  const approvalBoundary = {
    ok: true,
    ws29Ok: ws29Report.ok === true,
    fetchCalls: ws29Report.summary.fetchCalls,
    refusalSinkCalls: ws29Report.summary.refusalSinkCalls,
    successes: ['ws26-approved-export-valid', 'ws27-approved-export-valid'].map(id => ({
      id,
      sinkCalls: negative.find(entry => entry.id === id)?.sinkCalls ?? null
    })),
    checkedRefusals,
    allCaseSinkCallsCorrect: negative.every(entry =>
      !Object.hasOwn(entry, 'sinkCalls') ||
      (successIds.has(entry.id) ? entry.sinkCalls === 1 : entry.sinkCalls === 0))
  };
  const unavailableContact = {
    ok: true,
    unconfigured: { canSubmit: false, providerCalled: false, externalSend: false, verified: false },
    demo: { canSubmit: false, providerCalled: false, externalSend: false, verified: false }
  };
  const standaloneArtifacts = {
    ok: true,
    centralServicesRequired: false,
    archivePrivacy: true,
    previewProvenance: true,
    cleanEnvironment: true,
    cleanBuildOk: true,
    matchesStaticArchive: true,
    sourceEntryCount: ws27.WS27_SOURCE_PATHS.length,
    staticEntryCount: ws29Report.manifestComparison.staticFileCount
  };
  const base = {
    approvalBoundary,
    unavailableContact,
    standaloneArtifacts,
    tenantProbes,
    duplicateProbes
  };
  return {
    ok: true,
    functions: [
      { id: 'auditApprovalBoundary', ok: true },
      { id: 'auditUnavailableContact', ok: true },
      { id: 'auditStandaloneArtifacts', ok: true }
    ],
    evidenceDigest: sha256Hex(canonicalJson(base)),
    ...base
  };
}

async function generateExamples(root) {
  const host = readJson(root, WS31_HOST_PATH);
  const brief = readJson(root, WS31_SOURCE_BRIEF_PATH);
  const previewStart = performance.now();
  const approvedOutput = ws25.adaptManualBriefToSiteSpec(brief, { config: host.config });
  const preview = ws26.generateExactPreview({ host, approvedOutput });
  const previewVerification = ws26.verifyExactPreview({ host, approvedOutput, preview });
  const previewMs = Math.max(0, performance.now() - previewStart);
  const previewExample = buildPreviewExample({ root, host, approvedOutput, preview, previewVerification });

  const exportStart = performance.now();
  const engineSources = collectEngineSourceFiles({ root });
  const standaloneBundle = ws27.createStandaloneExport({ host, approvedOutput, engineSources });
  const standaloneVerification = ws27.verifyStandaloneExport({
    host,
    approvedOutput,
    bundle: standaloneBundle,
    engineSources
  });
  const zipContract = await verifyStaticArchiveThroughExistingZipContract(standaloneBundle);
  const sourceMs = Math.max(0, performance.now() - exportStart);
  return {
    host,
    brief,
    approvedOutput,
    preview,
    previewVerification,
    standaloneBundle,
    standaloneVerification,
    zipContract,
    previewMs,
    sourceMs,
    previewExample
  };
}

export async function runWs31Handoff(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw makeError(WS31_ERROR_CODES.invalidOptions, 'runWs31Handoff options must be an object');
  }
  const allowedOptions = new Set(['root', 'outputDirectory']);
  for (const key of Object.keys(options)) {
    if (!allowedOptions.has(key)) {
      throw makeError(WS31_ERROR_CODES.unknownOption, 'Unknown runWs31Handoff option');
    }
  }
  const root = options.root ? resolve(options.root) : ROOT;
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (...args) => {
    fetchCalls += 1;
    throw new Error('Network fetch is forbidden in WS31 owner review handoff: ' + String(args[0] ?? ''));
  };
  try {
    const registryStart = performance.now();
    const registry = buildWs31OwnerReviewRegistry();
    const registryMs = Math.max(0, performance.now() - registryStart);

    const { exactCommit, commit } = readCleanGitCommit(root);
    const matrixBytes = readFileSync(join(root, WS31_RELEASE_MATRIX_PATH));
    const releaseMatrix = {
      sha256: sha256Hex(matrixBytes),
      bytes: matrixBytes.byteLength
    };

    const examples = await generateExamples(root);

    const ws29Start = performance.now();
    const ws29Report = await runWs29Integration({ root });
    const ws29Ms = Math.max(0, performance.now() - ws29Start);
    if (!ws29Report.ok) {
      throw makeError('ws29_failed', 'WS29 integration QA failed; owner review handoff cannot be generated');
    }

    const ws30Start = performance.now();
    const ws30 = await collectWs30Evidence(ws29Report);
    const ws30Ms = Math.max(0, performance.now() - ws30Start);

    const sourceExample = buildSourceExample({
      host: examples.host,
      approvedOutput: examples.approvedOutput,
      bundle: examples.standaloneBundle,
      standaloneVerification: examples.standaloneVerification,
      zipContract: examples.zipContract,
      preview: examples.preview,
      cleanCheck: findCheck(ws29Report, 'minimal-environment-rebuild'),
      zipCheck: findCheck(ws29Report, 'existing-zip-contract-roundtrip'),
      tempDirectoryCleaned: ws29Report.summary.tempDirectoryCleaned === true
    });

    const ws29 = compactWs29Report(
      ws29Report,
      examples.preview,
      examples.previewExample,
      sourceExample
    );

    assert.equal(fetchCalls, 0, 'WS31 handoff runner must not call fetch');

    const ws23ContractVersions = ws23.evaluateContractVersions();
    const ws23AdapterPosture = ws23.evaluateNativeAdapterPosture();
    const ws23Rollback = ws23.evaluateRollbackPlan(ws23.WS23_ROLLBACK_PLAN);
    const compatibility = buildWs31CompatibilityReport({
      ws29Report,
      ws23ContractVersions,
      ws23AdapterPosture,
      ws23Rollback
    });
    if (!compatibility.ok) {
      throw makeError('compatibility_failed', 'WS31 compatibility report has failing checks');
    }

    const recordedM4Report = readJson(root, WS31_RECORDED_M4_PERFORMANCE.sourcePath);
    const recordedM4Validation = ws22.validateWs22PerformanceReport(recordedM4Report);
    const performanceReport = buildWs31PerformanceReport({
      measurements: [
        { id: 'ws29-integration', ms: ws29Ms },
        { id: 'ws30-independent-review', ms: ws30Ms },
        { id: 'registry-build', ms: registryMs },
        { id: 'preview-generation', ms: examples.previewMs },
        { id: 'source-export', ms: examples.sourceMs }
      ],
      sizes: {
        previewFileCount: examples.previewExample.fileCount,
        previewBytes: examples.previewExample.totalBytes,
        sourceArchiveBytes: sourceExample.sourceArchive.bytes,
        staticArchiveBytes: sourceExample.staticArchive.bytes,
        sourceEntryCount: sourceExample.sourceArchive.entryCount,
        staticEntryCount: sourceExample.staticArchive.entryCount,
        reproducibleCommands: sourceExample.reproducibleCommands
      },
      recordedM4Report,
      recordedM4Validation
    });
    if (!performanceReport.ok) {
      throw makeError('performance_report_failed', 'WS31 performance report has failing assertions');
    }

    // Re-check: the checkout may have moved while the evidence was generated.
    if (readCleanGitCommit(root).exactCommit !== exactCommit) {
      throw makeError(WS31_ERROR_CODES.dirtyWorktree, 'HEAD changed while the handoff was being generated');
    }
    const handoff = buildWs31Handoff({
      exactCommit,
      commit,
      releaseMatrix,
      registry,
      ws29,
      ws30,
      previewExample: examples.previewExample,
      sourceExample,
      compatibility,
      performance: performanceReport
    });
    const validation = validateWs31Handoff(handoff);
    if (!validation.ok) {
      throw makeError(WS31_ERROR_CODES.invalidHandoff,
        'Generated WS31 handoff failed validation: ' + validation.formattedErrors.slice(0, 3).join('; '));
    }

    if (options.outputDirectory !== undefined) {
      const { writeWs31HandoffBundle } = await import('./exporter.js');
      await writeWs31HandoffBundle({
        handoff,
        outputDirectory: options.outputDirectory,
        preview: examples.preview,
        standaloneBundle: examples.standaloneBundle,
        sourceEntries: ws27.readStoreZip(examples.standaloneBundle.sourcePackage.archive.bytes),
        staticEntries: examples.standaloneBundle.staticBuild.files.map(file => ({
          path: file.path,
          bytes: new TextEncoder().encode(file.content)
        }))
      });
    }
    return handoff;
  } finally {
    globalThis.fetch = originalFetch;
  }
}

export function formatWs31HandoffSummary(handoff, options = {}) {
  const lines = [
    'WS31 owner review handoff: ' + (handoff.ok ? 'READY FOR OWNER REVIEW' : 'FAILED'),
    '  exact commit: ' + handoff.exactCommit,
    '  handoff digest: ' + handoff.handoffDigest,
    '  status: ' + handoff.status + '; self-approved: ' + handoff.selfApproved +
      '; owner acceptance recorded: ' + handoff.ownerAcceptanceRecorded +
      '; production ready: ' + handoff.productionReady,
    '  release matrix sha256: ' + handoff.releaseMatrix.sha256 + ' (changed: ' + handoff.releaseMatrix.changed + ')',
    '  WS29: ' + handoff.evidence.ws29.summary.groupPassed + '/' + handoff.evidence.ws29.summary.groupCount +
      ' groups, checks ' + handoff.evidence.ws29.summary.checkPassed + '/' + handoff.evidence.ws29.summary.checkCount +
      ', negative ' + handoff.evidence.ws29.summary.negativePassed + '/' + handoff.evidence.ws29.summary.negativeCaseCount +
      ', refusal sink calls ' + handoff.evidence.ws29.summary.refusalSinkCalls +
      ', fetch calls ' + handoff.evidence.ws29.summary.fetchCalls,
    '  WS30: independent audits ' + handoff.evidence.ws30.functions.map(entry => entry.id + '=' + entry.ok).join(', ') +
      '; tenant/duplicate probes pass; evidence digest ' + handoff.evidence.ws30.evidenceDigest,
    '  registry: ' + handoff.registry.catalog.variantCount + ' variants / ' +
      handoff.registry.catalog.familyCount + ' families; digest ' + handoff.registryDigest,
    '  preview example: ' + handoff.previewExample.fileCount + ' file(s), ' +
      handoff.previewExample.totalBytes + ' bytes, previewDigest ' + handoff.previewExample.previewDigest,
    '  source example: ' + handoff.sourceExample.sourceArchive.entryCount + ' source entries, ' +
      handoff.sourceExample.staticArchive.entryCount + ' static file(s), source ' +
      handoff.sourceExample.sourceArchive.sha256,
    '  compatibility: ' + handoff.compatibility.summary.passed + '/' +
      handoff.compatibility.summary.checkCount + ' checks pass; performance assertions ' +
      handoff.performance.summary.assertionsPassed + '/' + handoff.performance.summary.assertionCount + ' pass',
    '  external integrations requiring consent: ' + handoff.externalIntegrations.length +
      ' (none invoked); feature flags enabled by handoff: ' +
      handoff.featureFlags.filter(flag => flag.enabledByHandoff).length,
    '  production readiness blockers: ' + handoff.productionReadiness.blockerCount +
      '; pilot started: ' + handoff.pilotProposal.started +
      '; independent acceptance scheduled: ' + handoff.independentAcceptanceProposal.scheduled
  ];
  if (typeof options.outputDirectory === 'string' && options.outputDirectory.length > 0) {
    lines.push('  review bundle written to: ' + options.outputDirectory);
  }
  lines.push('  no deployment, publication, provider call, pilot start, owner acceptance or release-matrix change was performed.');
  return lines.join('\n');
}
