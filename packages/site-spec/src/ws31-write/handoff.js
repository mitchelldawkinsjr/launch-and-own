// WS31 owner review handoff builder, validator and deterministic Markdown
// renderer (M6 hub #313, work thread #420).
//
// Pure ESM: no Node built-ins, DOM globals, filesystem writes or network calls.
// The handoff binds registry, CLI/docs, live WS29/WS30 evidence, preview and
// generated source examples, compatibility/performance reports, external
// integrations requiring consent, feature-flag/rollback procedure, production
// readiness blockers and the exact commit into one SHA-256 digest. It never
// self-approves, never records acceptance, never starts the proposed pilot and
// never edits the release matrix.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { canonicalJson, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  WS29_GROUP_IDS,
  WS29_REPORT_SCHEMA,
  WS29_REPORT_VERSION
} from '../ws29-integration/contract.js';
import {
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SOURCE_FIXED_FILES,
  WS27_SOURCE_PATHS,
  WS27_SOURCE_ROLE_BY_FILE
} from '../ws27-standalone/contract.js';
import {
  WS22_PERFORMANCE_CONDITIONS_POLICY,
  WS22_PERFORMANCE_TARGETS
} from '../ws22-independent/contract.mjs';
import {
  WS31_ACCEPTANCE_SCHEMA,
  WS31_APPROVED_SCOPE,
  WS31_COMPATIBILITY_SCHEMA,
  WS31_COMPATIBILITY_VERSION,
  WS31_DELIVERABLES,
  WS31_EXTERNAL_INTEGRATIONS,
  WS31_FEATURE_FLAGS,
  WS31_HOST_PATH,
  WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL,
  WS31_LIMITATIONS,
  WS31_NOTICE,
  WS31_PERFORMANCE_SCHEMA,
  WS31_PERFORMANCE_VERSION,
  WS31_PILOT_PROPOSAL,
  WS31_PRODUCTION_BLOCKERS,
  WS31_RECORDED_M4_PERFORMANCE,
  WS31_RELEASE_MATRIX_PATH,
  WS31_REQUIRED_COMPATIBILITY_CHECKS,
  WS31_REQUIRED_PERFORMANCE_MEASUREMENTS,
  WS31_REQUIRED_WS29_GROUPS,
  WS31_ROLLBACK_PROCEDURE,
  WS31_SCHEMA,
  WS31_SCOPE,
  WS31_SOURCE_BRIEF_PATH,
  WS31_VALIDATION_SCHEMA,
  WS31_VALIDATION_VERSION,
  WS31_VERIFICATION_COMMANDS,
  WS31_VERSION
} from './contract.js';
import { buildWs31OwnerReviewRegistry } from './registry.js';

const encoder = new TextEncoder();
const utf8Length = value => encoder.encode(value).length;
const cloneJson = value => JSON.parse(JSON.stringify(value));
const isHex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isCommitSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const isNonEmptyString = value => typeof value === 'string' && value.trim().length > 0;
const isPlain = value => isPlainObject(value);
const PRIVACY_LEAK = /demo-tenant|demo-owner|demo-site|scopeKey/u;
const SECRET_LEAK = /(?:gh[pousr]_|github_pat_|cf(?:at|ut|k)_|v1\.0-[0-9a-f]{24}-|0x4AAAAAAA|sk-|AKIA|Bearer\s+|PRIVATE KEY)/u;
const FORBIDDEN_PREVIEW_HTML = /<(?:script|iframe|form)\b|launch-and-own/iu;
const SAFE_PREVIEW_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;
const SAFE_ARCHIVE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\)[A-Za-z0-9._/-]+$/;

function makeError({ code, path = '', message }) {
  return {
    code: typeof code === 'string' && code.length > 0 ? code : 'ws31_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS31 validation error'
  };
}

function finalizeValidation(errors, extra = {}) {
  const list = errors.map(entry => makeError(entry));
  return freezeDeep({
    schema: WS31_VALIDATION_SCHEMA,
    version: WS31_VALIDATION_VERSION,
    ok: list.length === 0,
    ...extra,
    errors: list,
    formattedErrors: list.map(entry =>
      (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message)
  });
}

export function computeWs31HandoffDigest(handoff) {
  const copy = { ...handoff };
  delete copy.handoffDigest;
  return sha256Hex(canonicalJson(copy));
}

export function buildWs31Handoff(parts = {}) {
  const registry = parts.registry ?? buildWs31OwnerReviewRegistry();
  const body = {
    schema: WS31_SCHEMA,
    version: WS31_VERSION,
    notice: WS31_NOTICE,
    status: 'ready-for-owner-review',
    ok: true,
    selfApproved: false,
    ownerAcceptanceRequired: true,
    ownerAcceptanceRecorded: false,
    approvalRecorded: false,
    productionReady: false,
    productionWired: false,
    deployment: false,
    publication: false,
    providerCalls: false,
    releaseMatrixChanged: false,
    approvedScope: WS31_APPROVED_SCOPE,
    scope: cloneJson(WS31_SCOPE),
    exactCommit: parts.exactCommit,
    commit: cloneJson(parts.commit),
    releaseMatrix: {
      path: WS31_RELEASE_MATRIX_PATH,
      sha256: parts.releaseMatrix?.sha256,
      bytes: parts.releaseMatrix?.bytes,
      changed: false
    },
    registry: cloneJson(registry),
    registryDigest: sha256Hex(canonicalJson(registry)),
    deliverables: cloneJson(WS31_DELIVERABLES),
    docs: {
      readmePath: 'packages/site-spec/src/ws31-write/README.md',
      generatedMarkdownFile: 'handoff.md',
      generatedJsonFile: 'handoff.json',
      registryFile: 'registry.json',
      compatibilityReportFile: 'reports/compatibility.json',
      performanceReportFile: 'reports/performance.json',
      examplesManifestFile: 'examples/example-manifest.json',
      previewDirectory: 'examples/preview',
      sourceDirectory: 'examples/source'
    },
    evidence: {
      ws29: cloneJson(parts.ws29),
      ws30: cloneJson(parts.ws30)
    },
    previewExample: cloneJson(parts.previewExample),
    sourceExample: cloneJson(parts.sourceExample),
    compatibility: cloneJson(parts.compatibility),
    performance: cloneJson(parts.performance),
    externalIntegrations: cloneJson(WS31_EXTERNAL_INTEGRATIONS),
    featureFlags: cloneJson(WS31_FEATURE_FLAGS),
    rollback: cloneJson(WS31_ROLLBACK_PROCEDURE),
    productionReadiness: {
      productionReady: false,
      readyForOwnerReview: true,
      blockerCount: WS31_PRODUCTION_BLOCKERS.length,
      blockers: cloneJson(WS31_PRODUCTION_BLOCKERS),
      summary:
        'This handoff is complete and internally consistent for owner review only. Production launch remains blocked by the recorded blockers and requires a separate owner decision and release process.'
    },
    pilotProposal: cloneJson(WS31_PILOT_PROPOSAL),
    independentAcceptanceProposal: cloneJson(WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL),
    commands: cloneJson(WS31_VERIFICATION_COMMANDS),
    limitations: cloneJson(WS31_LIMITATIONS)
  };
  body.handoffDigest = computeWs31HandoffDigest(body);
  return freezeDeep(body);
}

function validateWs29Evidence(ws29, push) {
  if (!isPlain(ws29)) {
    push('missing_ws29_evidence', 'evidence.ws29', 'Handoff requires WS29 integration evidence');
    return;
  }
  if (ws29.schema !== WS29_REPORT_SCHEMA || ws29.version !== WS29_REPORT_VERSION) {
    push('invalid_ws29_schema', 'evidence.ws29', 'WS29 evidence schema/version is invalid');
  }
  if (ws29.ok !== true) push('ws29_not_ok', 'evidence.ws29.ok', 'WS29 integration QA must pass');
  if (!isHex64(ws29.reportDigest)) {
    push('invalid_ws29_report_digest', 'evidence.ws29.reportDigest', 'WS29 report digest must be 64 hex characters');
  }
  if (!isPlain(ws29.environment) ||
    !isNonEmptyString(ws29.environment.node) ||
    !isNonEmptyString(ws29.environment.platform) ||
    ws29.environment.cleanBuildMinimalEnvironment !== true ||
    ws29.environment.centralServicesRequired !== false) {
    push('invalid_ws29_environment', 'evidence.ws29.environment', 'WS29 environment must record minimal clean build without central services');
  }
  const summary = ws29.summary;
  if (!isPlain(summary)) {
    push('missing_ws29_summary', 'evidence.ws29.summary', 'WS29 summary is required');
  } else {
    if (summary.groupCount !== WS31_REQUIRED_WS29_GROUPS.length ||
      summary.groupPassed !== WS31_REQUIRED_WS29_GROUPS.length ||
      !Array.isArray(summary.groupFailed) || summary.groupFailed.length !== 0) {
      push('ws29_group_summary_mismatch', 'evidence.ws29.summary', 'WS29 must pass all integration groups');
    }
    if (!Number.isInteger(summary.checkCount) || summary.checkCount <= 0 ||
      summary.checkPassed !== summary.checkCount || summary.checkFailed !== 0) {
      push('ws29_check_summary_mismatch', 'evidence.ws29.summary', 'WS29 checks must all pass');
    }
    if (summary.presetCount !== 4 || summary.routeFixtureCount !== 2) {
      push('ws29_surface_count_mismatch', 'evidence.ws29.summary', 'WS29 must cover four vertical presets and two route fixtures');
    }
    if (!Number.isInteger(summary.negativeCaseCount) || summary.negativeCaseCount <= 0 ||
      summary.negativePassed !== summary.negativeCaseCount || summary.negativeFailed !== 0 ||
      summary.refusalSinkCalls !== 0) {
      push('ws29_negative_summary_mismatch', 'evidence.ws29.summary', 'WS29 negative cases must all pass with zero refusal sink calls');
    }
    if (summary.manifestHashesMatch !== true || summary.cleanEnvironmentBuild !== true ||
      summary.fetchCalls !== 0 || summary.tempDirectoryCleaned !== true) {
      push('ws29_summary_flag_mismatch', 'evidence.ws29.summary', 'WS29 manifest, clean build, network and cleanup evidence must pass');
    }
  }
  if (!Array.isArray(ws29.groups) ||
    canonicalJson(ws29.groups.map(group => group?.id)) !== canonicalJson([...WS31_REQUIRED_WS29_GROUPS])) {
    push('ws29_groups_mismatch', 'evidence.ws29.groups', 'WS29 groups must match the 15 integration group ids in order');
  } else {
    for (const group of ws29.groups) {
      if (!isPlain(group) || group.ok !== true || !Number.isInteger(group.checkCount) ||
        group.checkCount <= 0 || group.passed !== group.checkCount || group.failed !== 0) {
        push('ws29_group_invalid', 'evidence.ws29.groups.' + String(group?.id), 'Each WS29 group must pass all its checks');
      }
    }
  }
  const negative = ws29.negative;
  const mandatoryNegativeIds = [
    'ws26-approved-export-valid',
    'ws27-approved-export-valid',
    'ws26-wrong-tenant-export',
    'ws26-unauthenticated-export',
    'ws27-stale-approval-digest',
    'ws27-tampered-preview-files',
    'ws27-path-traversal-asset',
    'ws27-unauthorized-extension',
    'ws28-callback-not-invoked'
  ];
  if (!isPlain(negative)) {
    push('missing_ws29_negative_evidence', 'evidence.ws29.negative', 'WS29 negative evidence is required');
  } else {
    if (negative.total !== summary?.negativeCaseCount ||
      negative.passed !== negative.total || negative.failed !== 0 ||
      negative.refusalSinkCalls !== 0 || negative.allRefusalSinksZero !== true) {
      push('ws29_negative_evidence_mismatch', 'evidence.ws29.negative', 'WS29 negative evidence must show every probe passed with zero refusal side effects');
    }
    if (!Array.isArray(negative.caseIds) ||
      negative.caseIds.length !== negative.total ||
      new Set(negative.caseIds).size !== negative.total ||
      !mandatoryNegativeIds.every(id => negative.caseIds.includes(id))) {
      push('ws29_negative_case_ids_invalid', 'evidence.ws29.negative.caseIds', 'WS29 negative case ids must be unique and include the mandatory refusal/success cases');
    }
    const requiredGroups = ['malformed-config', 'malformed-asset', 'malformed-zip', 'malformed-url', 'stale-approval'];
    if (!Array.isArray(negative.groups) ||
      !requiredGroups.every(id => negative.groups.some(group => group?.id === id && group.ok === true))) {
      push('ws29_negative_groups_invalid', 'evidence.ws29.negative.groups', 'WS29 negative groups must include all malformed and stale-approval groups');
    } else {
      const total = negative.groups.reduce((sum, group) => sum + (group.total ?? 0), 0);
      if (total !== negative.total ||
        !negative.groups.every(group => group.ok === true && group.passed === group.total && group.failed === 0)) {
        push('ws29_negative_groups_mismatch', 'evidence.ws29.negative.groups', 'WS29 negative group counts must match totals');
      }
    }
    const successes = [
      { id: 'ws26-approved-export-valid', sinkCalls: 1 },
      { id: 'ws27-approved-export-valid', sinkCalls: 1 }
    ];
    if (canonicalJson(negative.successSinkCases) !== canonicalJson(successes)) {
      push('ws29_success_sink_mismatch', 'evidence.ws29.negative.successSinkCases', 'WS29 approved export positive controls must each call the sink once');
    }
  }
  const manifest = ws29.manifest;
  if (!isPlain(manifest)) {
    push('missing_ws29_manifest', 'evidence.ws29.manifest', 'WS29 manifest evidence is required');
  } else {
    for (const key of ['specDigest', 'planDigest', 'previewDigest', 'manifestDigest', 'contentHash', 'buildHash', 'identityDigest', 'sourceArchiveSha256', 'staticArchiveSha256']) {
      if (!isHex64(manifest[key])) {
        push('invalid_ws29_manifest_digest', 'evidence.ws29.manifest.' + key, 'WS29 manifest digest must be 64 hex characters');
      }
    }
    if (manifest.allHashesMatch !== true) {
      push('ws29_manifest_hash_mismatch', 'evidence.ws29.manifest.allHashesMatch', 'Preview/export SHA manifests must match');
    }
    if (manifest.sourceFileCount !== WS27_SOURCE_PATHS.length ||
      !Number.isInteger(manifest.staticFileCount) || manifest.staticFileCount <= 0) {
      push('ws29_manifest_file_count_invalid', 'evidence.ws29.manifest', 'WS29 manifest file counts must match the standalone allowlist');
    }
    if (!Array.isArray(manifest.previewFiles) || manifest.previewFiles.length === 0 ||
      !Array.isArray(manifest.exportFiles) || manifest.exportFiles.length !== manifest.previewFiles.length) {
      push('ws29_manifest_files_invalid', 'evidence.ws29.manifest', 'WS29 preview/export file lists are required and equal');
    } else {
      for (let index = 0; index < manifest.previewFiles.length; index += 1) {
        const previewFile = manifest.previewFiles[index];
        const exportFile = manifest.exportFiles[index];
        if (!isPlain(previewFile) || !isPlain(exportFile) ||
          previewFile.localPath !== exportFile.path ||
          previewFile.path !== exportFile.sourcePath ||
          previewFile.sha256 !== exportFile.sha256 ||
          previewFile.bytes !== exportFile.bytes ||
          !isHex64(previewFile.sha256) || !Number.isInteger(previewFile.bytes) || previewFile.bytes <= 0) {
          push('ws29_manifest_file_mismatch', 'evidence.ws29.manifest.files[' + index + ']', 'Preview and exported static files must carry matching paths, digests and sizes');
        }
      }
    }
  }
  const compatibility = ws29.compatibility;
  if (!isPlain(compatibility) ||
    compatibility.recomposedDeterministically !== true ||
    compatibility.legacySiteRenderer !== true ||
    compatibility.registriesUnchanged !== true) {
    push('ws29_compatibility_incomplete', 'evidence.ws29.compatibility', 'WS29 backwards-compatibility checks must all pass');
  }
  if (!Array.isArray(ws29.verticalPresets) || ws29.verticalPresets.length !== 5) {
    push('ws29_vertical_presets_invalid', 'evidence.ws29.verticalPresets', 'WS29 must summarize four presets plus the repeated-module variant');
  } else {
    const ids = ws29.verticalPresets.map(entry => entry?.id);
    if (canonicalJson(ids) !== canonicalJson([
      'nonprofit', 'home-services', 'wellness-creator', 'professional-services', 'nonprofit-repeated'
    ])) {
      push('ws29_vertical_presets_ids_mismatch', 'evidence.ws29.verticalPresets', 'WS29 vertical preset summaries must cover the expected ids');
    }
    for (const preset of ws29.verticalPresets) {
      if (!isPlain(preset) || !isNonEmptyString(preset.layout) ||
        !Number.isInteger(preset.pageCount) || preset.pageCount <= 0 ||
        !Number.isInteger(preset.fileCount) || preset.fileCount < 3 ||
        !isHex64(preset.specDigest) || !isHex64(preset.approvalDigest)) {
        push('ws29_vertical_preset_invalid', 'evidence.ws29.verticalPresets.' + String(preset?.id), 'WS29 vertical preset summary is incomplete');
      }
    }
  }
  if (!Array.isArray(ws29.routes) || ws29.routes.length !== 2 ||
    canonicalJson(ws29.routes.map(entry => entry?.id)) !== canonicalJson(['multi-page-fieldnote', 'single-page-signal'])) {
    push('ws29_routes_invalid', 'evidence.ws29.routes', 'WS29 route evidence must cover multi-page and single-page fixtures');
  } else {
    for (const route of ws29.routes) {
      if (!isPlain(route) || !isNonEmptyString(route.layout) ||
        !Number.isInteger(route.pageCount) || route.pageCount <= 0 ||
        !Number.isInteger(route.fileCount) || route.fileCount <= 0 ||
        !Array.isArray(route.routes) || route.routes.length === 0 ||
        !route.routes.every(isNonEmptyString)) {
        push('ws29_route_invalid', 'evidence.ws29.routes.' + String(route?.id), 'WS29 route summary is incomplete');
      }
    }
  }
  const claims = ws29.contactClaims;
  if (!isPlain(claims) || claims.mockStatus !== 'submitted' ||
    claims.mockVerified !== false || claims.mockSimulated !== true ||
    claims.providerCalled !== false || claims.externalSend !== false) {
    push('ws29_contact_claims_invalid', 'evidence.ws29.contactClaims', 'WS29 contact claims must show mock-only submitted/unverified state without provider or send activity');
  }
}

function validateWs30Evidence(ws30, push) {
  if (!isPlain(ws30)) {
    push('missing_ws30_evidence', 'evidence.ws30', 'Handoff requires WS30 independent adversarial review evidence');
    return;
  }
  if (ws30.ok !== true || !isHex64(ws30.evidenceDigest)) {
    push('invalid_ws30_evidence', 'evidence.ws30', 'WS30 evidence must pass and carry a 64-hex evidence digest');
  }
  const expectedFunctions = ['auditApprovalBoundary', 'auditUnavailableContact', 'auditStandaloneArtifacts'];
  if (!Array.isArray(ws30.functions) || ws30.functions.length !== expectedFunctions.length ||
    canonicalJson(ws30.functions.map(entry => entry?.id)) !== canonicalJson(expectedFunctions) ||
    !ws30.functions.every(entry => entry?.ok === true)) {
    push('ws30_functions_invalid', 'evidence.ws30.functions', 'WS30 must record all three independent review audits passing');
  }
  const recomputed = sha256Hex(canonicalJson({
    approvalBoundary: ws30.approvalBoundary,
    unavailableContact: ws30.unavailableContact,
    standaloneArtifacts: ws30.standaloneArtifacts,
    tenantProbes: ws30.tenantProbes,
    duplicateProbes: ws30.duplicateProbes
  }));
  if (ws30.evidenceDigest !== recomputed) {
    push('ws30_evidence_digest_mismatch', 'evidence.ws30.evidenceDigest', 'WS30 evidence digest does not match its content');
  }
  const boundary = ws30.approvalBoundary;
  const mandatoryRefusals = [
    'ws26-wrong-tenant-export',
    'ws26-unauthenticated-export',
    'ws26-wrong-owner-approval',
    'ws26-substituted-report',
    'ws26-stale-report-hash',
    'ws27-stale-approval-digest',
    'ws27-stale-preview-revision',
    'ws27-tampered-preview-files'
  ];
  if (!isPlain(boundary) || boundary.ok !== true || boundary.ws29Ok !== true ||
    boundary.fetchCalls !== 0 || boundary.refusalSinkCalls !== 0 ||
    boundary.allCaseSinkCallsCorrect !== true ||
    canonicalJson(boundary.successes) !== canonicalJson([
      { id: 'ws26-approved-export-valid', sinkCalls: 1 },
      { id: 'ws27-approved-export-valid', sinkCalls: 1 }
    ]) ||
    !Array.isArray(boundary.checkedRefusals) ||
    !mandatoryRefusals.every(id => boundary.checkedRefusals.includes(id))) {
    push('ws30_approval_boundary_invalid', 'evidence.ws30.approvalBoundary', 'WS30 approval boundary must show zero refusal sink calls and exact positive-control sink calls');
  }
  const unavailable = ws30.unavailableContact;
  if (!isPlain(unavailable) || unavailable.ok !== true ||
    !isPlain(unavailable.unconfigured) || !isPlain(unavailable.demo) ||
    [unavailable.unconfigured, unavailable.demo].some(entry =>
      entry.canSubmit !== false || entry.providerCalled !== false ||
      entry.externalSend !== false || entry.verified !== false)) {
    push('ws30_unavailable_contact_invalid', 'evidence.ws30.unavailableContact', 'WS30 unavailable contact integrations must not submit, send, verify or call a provider');
  }
  const artifacts = ws30.standaloneArtifacts;
  if (!isPlain(artifacts) || artifacts.ok !== true ||
    artifacts.centralServicesRequired !== false ||
    artifacts.archivePrivacy !== true ||
    artifacts.previewProvenance !== true ||
    artifacts.cleanEnvironment !== true ||
    artifacts.cleanBuildOk !== true ||
    artifacts.matchesStaticArchive !== true ||
    artifacts.sourceEntryCount !== WS27_SOURCE_PATHS.length ||
    !Number.isInteger(artifacts.staticEntryCount) || artifacts.staticEntryCount <= 0) {
    push('ws30_standalone_artifacts_invalid', 'evidence.ws30.standaloneArtifacts', 'WS30 standalone artifact review must prove archive privacy, preview provenance and isolated rebuild');
  }
  const expectedTenant = [
    { id: 'tenant.foreign-approval-envelope', status: 'pass', refusalCodes: ['checkpoint_binding_mismatch'], providerWrites: 0 },
    { id: 'tenant.other-account-evidence', status: 'pass', refusalCodes: ['tenant_account_mismatch'], providerWrites: 0 },
    { id: 'tenant.other-owner-evidence', status: 'pass', refusalCodes: ['tenant_owner_mismatch'], providerWrites: 0 }
  ];
  if (canonicalJson(ws30.tenantProbes) !== canonicalJson(expectedTenant)) {
    push('ws30_tenant_probes_invalid', 'evidence.ws30.tenantProbes', 'WS30 tenant/account probes must refuse with the exact codes and zero provider writes');
  }
  const expectedDuplicates = [
    { id: 'clicks.duplicate-authorize', status: 'pass', secondCode: 'authorize_duplicate', executions: 1 },
    { id: 'clicks.duplicate-apply', status: 'pass', secondCode: 'apply_duplicate', providerWrites: 1 }
  ];
  if (canonicalJson(ws30.duplicateProbes) !== canonicalJson(expectedDuplicates)) {
    push('ws30_duplicate_probes_invalid', 'evidence.ws30.duplicateProbes', 'WS30 duplicate confirmation probes must refuse the second confirmation and execute/write once');
  }
}

function validateExamples(handoff, push) {
  const ws29Manifest = handoff.evidence?.ws29?.manifest;
  const preview = handoff.previewExample;
  if (!isPlain(preview)) {
    push('missing_preview_example', 'previewExample', 'Handoff requires a preview example');
  } else {
    if (preview.source !== 'WS25 manual brief -> WS26 deterministic exact preview' ||
      preview.sourceBriefPath !== WS31_SOURCE_BRIEF_PATH ||
      preview.hostFixturePath !== WS31_HOST_PATH) {
      push('preview_example_source_mismatch', 'previewExample', 'Preview example must use the approved WS25 brief and WS27 host fixtures');
    }
    if (preview.previewOnly !== true || preview.approvalRecorded !== false ||
      preview.publication !== false || preview.ownerApprovalRequired !== true ||
      preview.importedZipSeparate !== true || preview.verified !== true) {
      push('preview_example_flags_invalid', 'previewExample', 'Preview example must remain exact, offline, unapproved and un-published');
    }
    for (const key of ['specDigest', 'planDigest', 'previewDigest', 'manifestDigest', 'contentHash', 'buildHash', 'identityDigest', 'previewManifestSha256']) {
      if (!isHex64(preview[key])) {
        push('preview_example_digest_invalid', 'previewExample.' + key, 'Preview example digest must be 64 hex characters');
      }
      if (key !== 'previewManifestSha256' && ws29Manifest && preview[key] !== ws29Manifest[key]) {
        push('preview_example_digest_mismatch', 'previewExample.' + key, 'Preview example digest must match the WS29 manifest evidence');
      }
    }
    if (!Array.isArray(preview.files) || preview.files.length === 0 ||
      preview.fileCount !== preview.files.length ||
      preview.fileCount > 8192) {
      push('preview_example_files_invalid', 'previewExample.files', 'Preview example must list its files and file count');
    } else {
      let totalBytes = 0;
      const localPaths = new Set();
      for (let index = 0; index < preview.files.length; index += 1) {
        const file = preview.files[index];
        if (!isPlain(file) || !isNonEmptyString(file.path) ||
          !isNonEmptyString(file.localPath) ||
          !SAFE_PREVIEW_PATH.test(file.localPath) ||
          localPaths.has(file.localPath) ||
          typeof file.content !== 'string' ||
          !isHex64(file.sha256) ||
          !Number.isInteger(file.bytes) || file.bytes <= 0 ||
          sha256Hex(file.content) !== file.sha256 ||
          utf8Length(file.content) !== file.bytes ||
          FORBIDDEN_PREVIEW_HTML.test(file.content)) {
          push('preview_example_file_invalid', 'previewExample.files[' + index + ']', 'Preview example file must be safe, hash-consistent and free of scripts/forms/checkout claims');
          continue;
        }
        localPaths.add(file.localPath);
        totalBytes += file.bytes;
      }
      if (preview.totalBytes !== totalBytes) {
        push('preview_example_total_bytes_mismatch', 'previewExample.totalBytes', 'Preview example totalBytes must equal the sum of its files');
      }
      if (ws29Manifest && Array.isArray(ws29Manifest.previewFiles)) {
        const mapped = preview.files.map(file => ({
          path: file.path,
          localPath: file.localPath,
          sha256: file.sha256,
          bytes: file.bytes
        }));
        if (canonicalJson(mapped) !== canonicalJson(ws29Manifest.previewFiles)) {
          push('preview_example_manifest_mismatch', 'previewExample.files', 'Preview example files must match the WS29 preview manifest evidence');
        }
      }
    }
    if (!Array.isArray(preview.routeUrls) || preview.routeUrls.length === 0 ||
      !preview.routeUrls.every(isNonEmptyString)) {
      push('preview_example_routes_invalid', 'previewExample.routeUrls', 'Preview example must record its route URLs');
    }
  }

  const source = handoff.sourceExample;
  if (!isPlain(source)) {
    push('missing_source_example', 'sourceExample', 'Handoff requires a generated source example');
  } else {
    if (source.source !== 'WS27 standalone customer-owned source + static build' ||
      source.centralServicesRequired !== false ||
      source.offlineExport !== true ||
      source.approvalRecorded !== false ||
      source.publication !== false ||
      source.published !== false ||
      source.ownerApprovalRequired !== true ||
      source.importedZipSeparate !== true ||
      source.verified !== true ||
      source.cleanBuildOk !== true ||
      source.zipContractOk !== true ||
      source.fixtureIdentityCheck?.passed !== true ||
      source.fixtureIdentityCheck?.markerCount !== 3) {
      push('source_example_flags_invalid', 'sourceExample', 'Generated source example must remain offline, verified, unapproved and privacy-checked');
    }
    for (const key of ['specDigest', 'planDigest', 'previewDigest', 'identityDigest', 'contentHash', 'buildHash', 'manifestDigest']) {
      if (!isHex64(source[key])) {
        push('source_example_digest_invalid', 'sourceExample.' + key, 'Generated source example digest must be 64 hex characters');
      }
      if (ws29Manifest && source[key] !== ws29Manifest[key]) {
        push('source_example_digest_mismatch', 'sourceExample.' + key, 'Generated source example digest must match the WS29 manifest evidence');
      }
      if (isPlain(preview) && preview[key] !== source[key]) {
        push('source_preview_digest_mismatch', 'sourceExample.' + key, 'Generated source example digests must match the preview example');
      }
    }
    if (!isPlain(source.sourceArchive) || !isPlain(source.staticArchive)) {
      push('source_example_archives_missing', 'sourceExample', 'Generated source example requires source and static archive evidence');
    } else {
      const src = source.sourceArchive;
      const stat = source.staticArchive;
      if (src.file !== 'site-source.zip' || stat.file !== 'site-static.zip' ||
        !isHex64(src.sha256) || !isHex64(stat.sha256) ||
        !Number.isInteger(src.bytes) || src.bytes <= 0 ||
        !Number.isInteger(stat.bytes) || stat.bytes <= 0 ||
        src.entryCount !== WS27_SOURCE_PATHS.length ||
        !Array.isArray(src.entries) || src.entries.length !== src.entryCount ||
        !Array.isArray(stat.entries) || stat.entries.length !== stat.entryCount ||
        !Number.isInteger(stat.entryCount) || stat.entryCount <= 0 ||
        !isHex64(src.entriesDigest) ||
        !isHex64(stat.entriesDigest)) {
        push('source_example_archive_shape_invalid', 'sourceExample', 'Source/static archive metadata must match the WS27 standalone allowlist');
      } else {
        if (sha256Hex(canonicalJson(src.entries)) !== src.entriesDigest) {
          push('source_example_entries_digest_mismatch', 'sourceExample.sourceArchive.entriesDigest', 'Source archive entries digest does not match the entry list');
        }
        if (sha256Hex(canonicalJson(stat.entries)) !== stat.entriesDigest) {
          push('source_example_entries_digest_mismatch', 'sourceExample.staticArchive.entriesDigest', 'Static archive entries digest does not match the entry list');
        }
        if (ws29Manifest) {
          if (src.sha256 !== ws29Manifest.sourceArchiveSha256 ||
            stat.sha256 !== ws29Manifest.staticArchiveSha256) {
            push('source_example_archive_hash_mismatch', 'sourceExample', 'Source/static archive hashes must match WS29 manifest evidence');
          }
        }
        const expectedPaths = [...WS27_SOURCE_PATHS].sort();
        if (canonicalJson(src.entries.map(entry => entry?.path)) !== canonicalJson(expectedPaths)) {
          push('source_example_entries_mismatch', 'sourceExample.sourceArchive.entries', 'Source archive entries must exactly match the sorted WS27 allowlist');
        } else {
          for (const entry of src.entries) {
            if (!isPlain(entry) ||
              !SAFE_ARCHIVE_PATH.test(entry.path) ||
              !isHex64(entry.sha256) ||
              !Number.isInteger(entry.bytes) || entry.bytes < 0 ||
              entry.role !== WS27_SOURCE_ROLE_BY_FILE[entry.path]) {
              push('source_example_entry_invalid', 'sourceExample.sourceArchive.entries.' + String(entry?.path), 'Source archive entry hash, size or role is invalid');
            }
          }
        }
        if (!stat.entries.every(entry => isPlain(entry) &&
          isNonEmptyString(entry.path) && SAFE_ARCHIVE_PATH.test(entry.path) &&
          isHex64(entry.sha256) && Number.isInteger(entry.bytes) && entry.bytes > 0)) {
          push('source_example_static_entries_invalid', 'sourceExample.staticArchive.entries', 'Static archive entries require safe paths, hashes and sizes');
        } else if (ws29Manifest && Array.isArray(ws29Manifest.exportFiles)) {
          const mapped = stat.entries.map(entry => ({ path: entry.path, sha256: entry.sha256, bytes: entry.bytes }));
          const expected = ws29Manifest.exportFiles.map(entry => ({ path: entry.path, sha256: entry.sha256, bytes: entry.bytes }));
          if (canonicalJson(mapped) !== canonicalJson(expected)) {
            push('source_example_static_manifest_mismatch', 'sourceExample.staticArchive.entries', 'Static archive entries must match the WS29 export manifest evidence');
          }
        }
      }
    }
    const pkg = source.packageManifest;
    if (!isPlain(pkg) || pkg.private !== true || pkg.type !== 'module' ||
      !isNonEmptyString(pkg.name) || !isNonEmptyString(pkg.version) ||
      !isPlain(pkg.dependencies) || Object.keys(pkg.dependencies).length !== 0 ||
      !isPlain(pkg.devDependencies) || Object.keys(pkg.devDependencies).length !== 0 ||
      !isPlain(pkg.scripts) || !isNonEmptyString(pkg.scripts.build) || !isNonEmptyString(pkg.scripts.verify)) {
      push('source_example_package_invalid', 'sourceExample.packageManifest', 'Generated source package manifest must be private, zero-dependency and runnable');
    }
    if (canonicalJson(source.reproducibleCommands) !== canonicalJson([...WS27_REPRODUCIBLE_COMMANDS])) {
      push('source_example_commands_mismatch', 'sourceExample.reproducibleCommands', 'Generated source reproducible commands must match WS27');
    }
    if (canonicalJson(source.fixedFiles) !== canonicalJson([...WS27_SOURCE_FIXED_FILES]) ||
      source.sourceFileCount !== WS27_SOURCE_PATHS.length) {
      push('source_example_fixed_files_mismatch', 'sourceExample.fixedFiles', 'Generated source fixed files and file count must match WS27');
    }
    const sourceEntryByPath = new Map((source.sourceArchive?.entries ?? [])
      .filter(entry => isPlain(entry) && isNonEmptyString(entry.path))
      .map(entry => [entry.path, entry]));
    for (const [key, entryPath] of [
      ['readme', 'README.md'],
      ['buildScript', 'build.mjs'],
      ['buildConfig', 'build-config.json']
    ]) {
      const evidence = source[key];
      const entry = sourceEntryByPath.get(entryPath);
      if (!isPlain(evidence) || evidence.path !== entryPath ||
        !isHex64(evidence.sha256) || !Number.isInteger(evidence.bytes) || evidence.bytes <= 0 ||
        !entry || evidence.sha256 !== entry.sha256 || evidence.bytes !== entry.bytes) {
        push('source_example_file_evidence_mismatch', 'sourceExample.' + key, 'Generated source file evidence must match the source archive entry');
      }
    }
    if (!isPlain(source.cleanBuild) ||
      source.cleanBuild.ok !== true ||
      source.cleanBuild.cleanEnvironment !== true ||
      source.cleanBuild.networkUsed !== false ||
      source.cleanBuild.centralServicesRequired !== false ||
      source.cleanBuild.tempRemoved !== true ||
      source.cleanBuild.matchesStaticArchive !== true ||
      !Array.isArray(source.cleanBuild.commandsRun) ||
      !source.cleanBuild.commandsRun.includes('node build.mjs --out dist') ||
      !source.cleanBuild.commandsRun.includes('node build.mjs --check')) {
      push('source_example_clean_build_invalid', 'sourceExample.cleanBuild', 'Generated source example must record a clean minimal-environment rebuild');
    }
    if (!isPlain(source.zipContract) ||
      source.zipContract.ok !== true ||
      source.zipContract.matchesExistingZipContract !== true ||
      source.zipContract.publicationPathsValid !== true ||
      source.zipContract.noNewPublicationCode !== true) {
      push('source_example_zip_contract_invalid', 'sourceExample.zipContract', 'Generated source example must reuse the existing ZIP/publication contracts');
    }
  }

  if (isPlain(preview) && isPlain(source)) {
    if (preview.previewDigest !== source.previewDigest ||
      preview.manifestDigest !== source.manifestDigest ||
      preview.contentHash !== source.contentHash ||
      preview.buildHash !== source.buildHash ||
      preview.identityDigest !== source.identityDigest ||
      preview.specDigest !== source.specDigest ||
      preview.planDigest !== source.planDigest) {
      push('preview_source_digest_mismatch', 'previewExample', 'Preview and generated source example digests must match exactly');
    }
  }
}

function validateCompatibility(handoff, push) {
  const compatibility = handoff.compatibility;
  if (!isPlain(compatibility) ||
    compatibility.schema !== WS31_COMPATIBILITY_SCHEMA ||
    compatibility.version !== WS31_COMPATIBILITY_VERSION ||
    compatibility.ok !== true) {
    push('invalid_compatibility_report', 'compatibility', 'Compatibility report must be valid and passing');
    return;
  }
  if (!Array.isArray(compatibility.checks) ||
    canonicalJson(compatibility.checks.map(entry => entry?.id)) !== canonicalJson([...WS31_REQUIRED_COMPATIBILITY_CHECKS]) ||
    !compatibility.checks.every(entry => entry?.ok === true)) {
    push('compatibility_checks_invalid', 'compatibility.checks', 'Compatibility report must contain every required passing check in order');
  }
  if (!isPlain(compatibility.summary) ||
    compatibility.summary.checkCount !== WS31_REQUIRED_COMPATIBILITY_CHECKS.length ||
    compatibility.summary.passed !== WS31_REQUIRED_COMPATIBILITY_CHECKS.length ||
    compatibility.summary.failed !== 0 ||
    compatibility.summary.ok !== true) {
    push('compatibility_summary_invalid', 'compatibility.summary', 'Compatibility summary counts must match the required checks');
  }
  const ws29Compatibility = handoff.evidence?.ws29?.compatibility;
  if (canonicalJson(compatibility.ws29Compatibility) !== canonicalJson(ws29Compatibility)) {
    push('compatibility_ws29_mismatch', 'compatibility.ws29Compatibility', 'Compatibility report must reflect the WS29 compatibility evidence');
  }
}

function validatePerformance(handoff, push) {
  const performance = handoff.performance;
  if (!isPlain(performance) ||
    performance.schema !== WS31_PERFORMANCE_SCHEMA ||
    performance.version !== WS31_PERFORMANCE_VERSION ||
    performance.ok !== true) {
    push('invalid_performance_report', 'performance', 'Performance report must be valid and passing');
    return;
  }
  if (!Array.isArray(performance.measurements) ||
    canonicalJson(performance.measurements.map(entry => entry?.id)) !== canonicalJson([...WS31_REQUIRED_PERFORMANCE_MEASUREMENTS])) {
    push('performance_measurements_invalid', 'performance.measurements', 'Performance report must include every required local measurement');
  } else {
    for (const entry of performance.measurements) {
      if (!isPlain(entry) || typeof entry.ms !== 'number' || !Number.isFinite(entry.ms) ||
        entry.ms < 0 || entry.ms > 600000 ||
        entry.kind !== 'local-node-runtime-observation' ||
        !isNonEmptyString(entry.scope)) {
        push('performance_measurement_invalid', 'performance.measurements.' + String(entry?.id), 'Performance measurement must be a bounded local runtime observation');
      }
    }
  }
  if (!Array.isArray(performance.assertions) || performance.assertions.length === 0 ||
    !performance.assertions.every(entry => isPlain(entry) && isNonEmptyString(entry.id) && entry.ok === true)) {
    push('performance_assertions_invalid', 'performance.assertions', 'Performance report assertions must all pass');
  }
  if (!isPlain(performance.summary) ||
    performance.summary.ok !== true ||
    performance.summary.measurementCount !== WS31_REQUIRED_PERFORMANCE_MEASUREMENTS.length ||
    performance.summary.measurementOk !== true ||
    performance.summary.assertionsFailed !== 0 ||
    performance.summary.scope !== 'local-offline-observation-only') {
    push('performance_summary_invalid', 'performance.summary', 'Performance summary must pass and keep local-offline scope');
  }
  const sizes = performance.sizes;
  const preview = handoff.previewExample;
  const source = handoff.sourceExample;
  if (!isPlain(sizes) ||
    !isPlain(preview) || !isPlain(source) ||
    sizes.previewFileCount !== preview.fileCount ||
    sizes.previewBytes !== preview.totalBytes ||
    sizes.sourceArchiveBytes !== source.sourceArchive?.bytes ||
    sizes.staticArchiveBytes !== source.staticArchive?.bytes ||
    sizes.sourceEntryCount !== source.sourceArchive?.entryCount ||
    sizes.staticEntryCount !== source.staticArchive?.entryCount ||
    canonicalJson(sizes.reproducibleCommands) !== canonicalJson([...WS27_REPRODUCIBLE_COMMANDS])) {
    push('performance_sizes_mismatch', 'performance.sizes', 'Performance size observations must match the preview/source examples');
  }
  const recorded = performance.recordedM4Lighthouse;
  if (!isPlain(recorded) ||
    recorded.sourcePath !== WS31_RECORDED_M4_PERFORMANCE.sourcePath ||
    recorded.performanceDigest !== WS31_RECORDED_M4_PERFORMANCE.performanceDigest ||
    recorded.matrixDigest !== WS31_RECORDED_M4_PERFORMANCE.matrixDigest ||
    recorded.status !== WS31_RECORDED_M4_PERFORMANCE.status ||
    recorded.targetMet !== true ||
    recorded.validated !== true ||
    recorded.scope !== WS31_RECORDED_M4_PERFORMANCE.scope ||
    !isPlain(recorded.summary) ||
    recorded.summary.pageCount !== 6 ||
    recorded.summary.passCount !== 6 ||
    recorded.summary.exceptionCount !== 0 ||
    recorded.summary.unmeasuredCount !== 0 ||
    recorded.summary.targetMet !== true ||
    recorded.summary.status !== 'target-met' ||
    !isPlain(recorded.targets) ||
    recorded.targets.tool !== WS22_PERFORMANCE_TARGETS.tool ||
    recorded.targets.lighthousePerformanceMin !== WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin ||
    recorded.targets.lcpMsMax !== WS22_PERFORMANCE_TARGETS.lcpMsMax ||
    recorded.targets.clsMax !== WS22_PERFORMANCE_TARGETS.clsMax ||
    recorded.targets.formFactor !== WS22_PERFORMANCE_TARGETS.formFactor ||
    canonicalJson(recorded.targets.representativePageIds) !== canonicalJson([...WS22_PERFORMANCE_TARGETS.representativePageIds]) ||
    !isPlain(recorded.conditions) ||
    recorded.conditions.tool !== 'lighthouse' ||
    recorded.conditions.formFactor !== 'mobile' ||
    recorded.conditions.throttlingMethod !== WS22_PERFORMANCE_CONDITIONS_POLICY.throttlingMethod ||
    recorded.conditions.server?.loopbackOnly !== true ||
    recorded.conditions.server?.staticPreview !== true) {
    push('performance_recorded_m4_invalid', 'performance.recordedM4Lighthouse', 'Recorded M4 performance evidence must match the pinned loopback Lighthouse evidence');
  }
}

function validateFixedSections(handoff, push) {
  const comparisons = [
    ['deliverables', WS31_DELIVERABLES],
    ['externalIntegrations', WS31_EXTERNAL_INTEGRATIONS],
    ['featureFlags', WS31_FEATURE_FLAGS],
    ['rollback', WS31_ROLLBACK_PROCEDURE],
    ['pilotProposal', WS31_PILOT_PROPOSAL],
    ['independentAcceptanceProposal', WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL],
    ['commands', WS31_VERIFICATION_COMMANDS],
    ['limitations', WS31_LIMITATIONS]
  ];
  for (const [key, expected] of comparisons) {
    if (canonicalJson(handoff[key]) !== canonicalJson(cloneJson(expected))) {
      push('fixed_section_mismatch', key, 'Handoff ' + key + ' must match the reviewed WS31 contract');
    }
  }
  if (!isPlain(handoff.productionReadiness) ||
    handoff.productionReadiness.productionReady !== false ||
    handoff.productionReadiness.readyForOwnerReview !== true ||
    handoff.productionReadiness.blockerCount !== WS31_PRODUCTION_BLOCKERS.length ||
    canonicalJson(handoff.productionReadiness.blockers) !== canonicalJson(cloneJson(WS31_PRODUCTION_BLOCKERS))) {
    push('production_readiness_invalid', 'productionReadiness', 'Handoff must keep productionReady:false and record all fixed production readiness blockers');
  }
  if (!isPlain(handoff.pilotProposal) ||
    handoff.pilotProposal.startsAutomatically !== false ||
    handoff.pilotProposal.started !== false ||
    handoff.pilotProposal.requiresOwnerSignoff !== true ||
    !isPlain(handoff.independentAcceptanceProposal) ||
    handoff.independentAcceptanceProposal.startsAutomatically !== false ||
    handoff.independentAcceptanceProposal.started !== false ||
    handoff.independentAcceptanceProposal.requiresSeparateReleaseIssue !== true ||
    handoff.independentAcceptanceProposal.ownerPilotDoesNotCount !== true) {
    push('proposal_gate_invalid', 'pilotProposal', 'Pilot and independent acceptance proposals must remain separate, unstarted and signoff-gated');
  }
  if (canonicalJson(handoff.scope) !== canonicalJson(cloneJson(WS31_SCOPE))) {
    push('scope_mismatch', 'scope', 'Handoff scope must match the WS31 scope');
  }
  if (canonicalJson(handoff.registry) !== canonicalJson(buildWs31OwnerReviewRegistry())) {
    push('registry_mismatch', 'registry', 'Handoff registry must match the live WS31 owner review registry');
  }
}

export function validateWs31Handoff(handoff, options = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push({ code, path, message });
  if (!isPlain(handoff)) {
    return finalizeValidation([{ code: 'invalid_handoff', path: 'handoff', message: 'Handoff must be an object' }]);
  }
  if (handoff.schema !== WS31_SCHEMA) push('invalid_schema', 'schema', 'Invalid WS31 handoff schema');
  if (handoff.version !== WS31_VERSION) push('invalid_version', 'version', 'Unsupported WS31 handoff version');
  if (handoff.notice !== WS31_NOTICE) push('invalid_notice', 'notice', 'Handoff must carry the WS31 notice');
  if (handoff.status !== 'ready-for-owner-review') push('invalid_status', 'status', 'Handoff status must be ready-for-owner-review');
  if (handoff.ok !== true) push('handoff_not_ok', 'ok', 'Handoff evidence must be complete');
  if (handoff.selfApproved !== false) push('handoff_self_approval', 'selfApproved', 'Handoff must never self-approve');
  if (handoff.ownerAcceptanceRequired !== true) push('owner_acceptance_requirement_missing', 'ownerAcceptanceRequired', 'Handoff must require owner acceptance');
  if (handoff.ownerAcceptanceRecorded !== false) push('owner_acceptance_recorded', 'ownerAcceptanceRecorded', 'Handoff must not record owner acceptance');
  if (handoff.approvalRecorded !== false) push('approval_recorded', 'approvalRecorded', 'Handoff must not record approval');
  if (handoff.productionReady !== false) push('production_ready_claim', 'productionReady', 'Handoff must not claim production readiness');
  if (handoff.productionWired !== false) push('production_wired_claim', 'productionWired', 'Handoff must not claim production wiring');
  if (handoff.deployment !== false) push('deployment_claim', 'deployment', 'Handoff must not claim deployment');
  if (handoff.publication !== false) push('publication_claim', 'publication', 'Handoff must not claim publication');
  if (handoff.providerCalls !== false) push('provider_claim', 'providerCalls', 'Handoff must not claim provider calls');
  if (handoff.releaseMatrixChanged !== false) push('release_matrix_changed_claim', 'releaseMatrixChanged', 'Handoff must not change the release matrix');
  if (handoff.approvedScope !== WS31_APPROVED_SCOPE) push('approved_scope_mismatch', 'approvedScope', 'Handoff approved scope must match WS24 offline static scope');

  if (!isCommitSha(handoff.exactCommit)) {
    push('invalid_exact_commit', 'exactCommit', 'Handoff must pin a 40-character lowercase Git commit SHA');
  }
  const commit = handoff.commit;
  if (!isPlain(commit) ||
    commit.sha !== handoff.exactCommit ||
    commit.short !== String(handoff.exactCommit).slice(0, 7) ||
    !isNonEmptyString(commit.committedAt) || commit.committedAt.length > 80 ||
    typeof commit.worktreeClean !== 'boolean' ||
    !isNonEmptyString(commit.branch) || commit.branch.length > 200) {
    push('invalid_commit_metadata', 'commit', 'Handoff commit metadata must match the exact commit SHA');
  }
  if (commit?.worktreeClean !== true) {
    push('dirty_worktree', 'commit.worktreeClean', 'Exact-commit readiness requires evidence generated from a clean checkout');
  }
  if (isNonEmptyString(options.expectedCommit) && handoff.exactCommit !== options.expectedCommit) {
    push('stale_commit', 'exactCommit', 'Handoff exact commit does not match the expected commit');
  }

  const matrix = handoff.releaseMatrix;
  if (!isPlain(matrix) ||
    matrix.path !== WS31_RELEASE_MATRIX_PATH ||
    !isHex64(matrix.sha256) ||
    !Number.isInteger(matrix.bytes) || matrix.bytes <= 0 ||
    matrix.changed !== false) {
    push('invalid_release_matrix_pin', 'releaseMatrix', 'Handoff must pin the read-only release matrix SHA-256 and bytes with changed:false');
  }
  if (isNonEmptyString(options.expectedMatrixSha256) && matrix?.sha256 !== options.expectedMatrixSha256) {
    push('stale_matrix_digest', 'releaseMatrix.sha256', 'Handoff release matrix digest is stale or substituted');
  }

  if (!isPlain(handoff.releaseMatrix) || matrix.path === 'distribution/release-matrix.json') {
    // Path pin checked above; changed:false checked above.
  }

  const registryDigestSource = handoff.registry === undefined
    ? null
    : sha256Hex(canonicalJson(handoff.registry));
  if (!isHex64(handoff.registryDigest) || handoff.registryDigest !== registryDigestSource) {
    push('registry_digest_mismatch', 'registryDigest', 'Handoff registry digest does not match its registry content');
  }
  if (isNonEmptyString(options.expectedRegistryDigest) && handoff.registryDigest !== options.expectedRegistryDigest) {
    push('stale_registry_digest', 'registryDigest', 'Handoff registry digest does not match the expected digest');
  }

  if (!isPlain(handoff.evidence)) {
    push('missing_evidence', 'evidence', 'Handoff requires WS29/WS30 evidence');
  } else {
    validateWs29Evidence(handoff.evidence.ws29, push);
    validateWs30Evidence(handoff.evidence.ws30, push);
  }
  validateExamples(handoff, push);
  validateCompatibility(handoff, push);
  validatePerformance(handoff, push);
  validateFixedSections(handoff, push);

  const serialized = JSON.stringify(handoff);
  if (PRIVACY_LEAK.test(serialized)) {
    push('privacy_marker_leak', 'handoff', 'Handoff must not contain fixture identity markers or scopeKey');
  }
  if (SECRET_LEAK.test(serialized)) {
    push('secret_leak', 'handoff', 'Handoff must not contain secret-like credentials');
  }
  if (utf8Length(serialized) > 1024 * 1024) {
    push('handoff_too_large', 'handoff', 'Handoff exceeds the bounded handoff size');
  }

  if (isNonEmptyString(options.expectedPreviewDigest) && handoff.previewExample?.previewDigest !== options.expectedPreviewDigest) {
    push('stale_preview_digest', 'previewExample.previewDigest', 'Preview digest does not match the expected value');
  }
  if (isNonEmptyString(options.expectedSourceArchiveSha256) && handoff.sourceExample?.sourceArchive?.sha256 !== options.expectedSourceArchiveSha256) {
    push('stale_source_archive_sha256', 'sourceExample.sourceArchive.sha256', 'Source archive digest does not match the expected value');
  }

  if (!isHex64(handoff.handoffDigest)) {
    push('missing_handoff_digest', 'handoffDigest', 'Handoff requires a 64-character handoffDigest');
  } else {
    if (handoff.handoffDigest !== computeWs31HandoffDigest(handoff)) {
      push('handoff_digest_mismatch', 'handoffDigest', 'Handoff digest does not match its content');
    }
    if (isNonEmptyString(options.expectedHandoffDigest) && handoff.handoffDigest !== options.expectedHandoffDigest) {
      push('stale_handoff_digest', 'handoffDigest', 'Handoff digest does not match the expected digest');
    }
  }

  return finalizeValidation(errors, {
    status: handoff.status,
    handoffDigest: typeof handoff.handoffDigest === 'string' ? handoff.handoffDigest : null,
    exactCommit: handoff.exactCommit ?? null,
    productionReady: false,
    ownerAcceptanceRecorded: false
  });
}

function tableRow(cells) {
  return '| ' + cells.join(' | ') + ' |';
}

export function renderWs31HandoffMarkdown(handoff) {
  const lines = [];
  lines.push('# WS31 Owner Review Handoff — M6 Independent Integration QA and Release Acceptance');
  lines.push('');
  lines.push('> ' + handoff.notice);
  lines.push('');
  lines.push('## Review pin and boundary');
  lines.push('');
  lines.push('- **Status:** `' + handoff.status + '` (owner review only; not approval, release or production ready)');
  lines.push('- **Exact commit:** `' + handoff.exactCommit + '`');
  lines.push('- **Commit metadata:** branch `' + handoff.commit.branch + '`, committed `' + handoff.commit.committedAt + '`, worktree clean `' + handoff.commit.worktreeClean + '`');
  lines.push('- **Handoff digest:** `' + handoff.handoffDigest + '`');
  lines.push('- **Registry digest:** `' + handoff.registryDigest + '`');
  lines.push('- **Release matrix SHA-256:** `' + handoff.releaseMatrix.sha256 + '` (' + handoff.releaseMatrix.bytes + ' bytes, changed: `' + handoff.releaseMatrix.changed + '`)');
  lines.push('- **Self-approved:** `' + handoff.selfApproved + '` · **Owner acceptance required:** `' + handoff.ownerAcceptanceRequired + '` · **Owner acceptance recorded:** `' + handoff.ownerAcceptanceRecorded + '`');
  lines.push('- **Production ready:** `' + handoff.productionReady + '` · **Production wired:** `' + handoff.productionWired + '` · **Deployment:** `' + handoff.deployment + '` · **Publication:** `' + handoff.publication + '` · **Provider calls:** `' + handoff.providerCalls + '`');
  lines.push('');

  lines.push('## Deliverables checklist');
  lines.push('');
  lines.push(tableRow(['Deliverable', 'Section', 'Description']));
  lines.push(tableRow(['---', '---', '---']));
  for (const item of handoff.deliverables) {
    lines.push(tableRow(['`' + item.id + '`', '`' + item.section + '`', item.description]));
  }
  lines.push('');

  lines.push('## Registry, CLI and docs');
  lines.push('');
  const catalog = handoff.registry.catalog;
  lines.push('- **Catalog:** ' + catalog.variantCount + ' variants / ' + catalog.familyCount + ' families (`' + catalog.ws17RegistryId + '`); default registry ' + catalog.defaultRegistryCount + ' modules.');
  lines.push('- **Vertical presets:** ' + catalog.verticalPresetExpectations.map(p => '`' + p.id + '` (' + p.layout + ', ' + p.pageCount + ' page)').join(', '));
  lines.push('- **Route fixtures:** ' + catalog.routeFixtures.map(r => '`' + r.id + '` (' + r.layout + ', ' + r.pageCount + ' pages, ' + r.fileCount + ' files)').join(', '));
  lines.push('- **Device widths:** ' + catalog.deviceWidths.map(d => d.width + 'px').join(', '));
  lines.push('- **Streams:** ' + handoff.registry.streams.map(s => '`' + s.milestone + '` ' + s.status).join('; '));
  lines.push('');
  lines.push('### CLI entry points');
  lines.push('');
  lines.push(tableRow(['ID', 'Command', 'Purpose']));
  lines.push(tableRow(['---', '---', '---']));
  for (const entry of handoff.registry.cli) {
    lines.push(tableRow(['`' + entry.id + '`', '`' + entry.command + '`', entry.purpose]));
  }
  lines.push('');
  lines.push('### Docs');
  lines.push('');
  lines.push(tableRow(['Path', 'Kind', 'Title']));
  lines.push(tableRow(['---', '---', '---']));
  for (const entry of handoff.registry.docs) {
    lines.push(tableRow(['`' + entry.path + '`', '`' + entry.kind + '`', entry.title]));
  }
  lines.push('');

  lines.push('## Live integration QA and adversarial review evidence');
  lines.push('');
  const ws29 = handoff.evidence.ws29;
  lines.push('### WS29 integration QA (`' + ws29.schema + '` v' + ws29.version + ')');
  lines.push('');
  lines.push('- Result: `ok=' + ws29.ok + '` · report digest `' + ws29.reportDigest + '`');
  lines.push('- Groups: ' + ws29.summary.groupPassed + '/' + ws29.summary.groupCount + ' passing · checks ' + ws29.summary.checkPassed + '/' + ws29.summary.checkCount + ' passing');
  lines.push('- Negative cases: ' + ws29.summary.negativePassed + '/' + ws29.summary.negativeCaseCount + ' passing · refusal sink calls `' + ws29.summary.refusalSinkCalls + '` · fetch calls `' + ws29.summary.fetchCalls + '`');
  lines.push('- Manifest hashes match: `' + ws29.manifest.allHashesMatch + '` · clean environment build: `' + ws29.summary.cleanEnvironmentBuild + '`');
  lines.push('- Approved export positive controls: ' + ws29.negative.successSinkCases.map(entry => '`' + entry.id + '` sinkCalls=' + entry.sinkCalls).join(', '));
  lines.push('');
  lines.push('| Group | Passed | Checks |');
  lines.push('| --- | --- | --- |');
  for (const group of ws29.groups) {
    lines.push(tableRow(['`' + group.id + '`', String(group.ok), group.passed + '/' + group.checkCount]));
  }
  lines.push('');
  const ws30 = handoff.evidence.ws30;
  lines.push('### WS30 independent adversarial review');
  lines.push('');
  lines.push('- Result: `ok=' + ws30.ok + '` · evidence digest `' + ws30.evidenceDigest + '`');
  lines.push('- Approval boundary: refusal sink calls `' + ws30.approvalBoundary.refusalSinkCalls + '` · fetch calls `' + ws30.approvalBoundary.fetchCalls + '` · all case sink calls correct `' + ws30.approvalBoundary.allCaseSinkCallsCorrect + '`');
  lines.push('- Unavailable contact: unconfigured/demo `canSubmit=false`, `providerCalled=false`, `externalSend=false`, `verified=false`');
  lines.push('- Standalone artifacts: archive privacy `' + ws30.standaloneArtifacts.archivePrivacy + '` · preview provenance `' + ws30.standaloneArtifacts.previewProvenance + '` · clean environment `' + ws30.standaloneArtifacts.cleanEnvironment + '` · central services required `' + ws30.standaloneArtifacts.centralServicesRequired + '`');
  for (const probe of ws30.tenantProbes) {
    lines.push('- Tenant probe `' + probe.id + '`: `' + probe.status + '` refusal `' + probe.refusalCodes.join(',') + '` provider writes ' + probe.providerWrites);
  }
  for (const probe of ws30.duplicateProbes) {
    lines.push('- Duplicate probe `' + probe.id + '`: `' + probe.status + '` second code `' + probe.secondCode + '` ' + (Object.hasOwn(probe, 'executions') ? 'executions ' + probe.executions : 'provider writes ' + probe.providerWrites));
  }
  lines.push('');

  lines.push('## Preview example');
  lines.push('');
  const preview = handoff.previewExample;
  lines.push('- Source: ' + preview.source + ' (`' + preview.sourceBriefPath + '` -> `' + preview.hostFixturePath + '`)');
  lines.push('- Digests: spec `' + preview.specDigest + '` · plan `' + preview.planDigest + '` · preview `' + preview.previewDigest + '` · manifest `' + preview.manifestDigest + '`');
  lines.push('- Hashes: content `' + preview.contentHash + '` · build `' + preview.buildHash + '` · identity `' + preview.identityDigest + '`');
  lines.push('- Files: ' + preview.fileCount + ' · bytes: ' + preview.totalBytes + ' · routes: ' + preview.routeUrls.map(route => '`' + route + '`').join(', '));
  lines.push('');
  lines.push(tableRow(['Local path', 'SHA-256', 'Bytes']));
  lines.push(tableRow(['---', '---', '---']));
  for (const file of preview.files) {
    lines.push(tableRow(['`' + file.localPath + '`', '`' + file.sha256 + '`', String(file.bytes)]));
  }
  lines.push('');

  lines.push('## Generated customer-owned source example');
  lines.push('');
  const source = handoff.sourceExample;
  lines.push('- Source: ' + source.source);
  lines.push('- Source archive: `' + source.sourceArchive.file + '` ' + source.sourceArchive.sha256 + ' (' + source.sourceArchive.bytes + ' bytes, ' + source.sourceArchive.entryCount + ' entries)');
  lines.push('- Static archive: `' + source.staticArchive.file + '` ' + source.staticArchive.sha256 + ' (' + source.staticArchive.bytes + ' bytes, ' + source.staticArchive.entryCount + ' entries)');
  lines.push('- Package: `' + source.packageManifest.name + '@' + source.packageManifest.version + '` zero dependencies · fixed files ' + source.fixedFiles.length + ' · source files ' + source.sourceFileCount);
  lines.push('- Clean build: `ok=' + source.cleanBuild.ok + '` · clean environment `' + source.cleanBuild.cleanEnvironment + '` · network used `' + source.cleanBuild.networkUsed + '` · commands `' + source.cleanBuild.commandsRun.join('`, `') + '`');
  lines.push('- Existing ZIP/publication contract: `ok=' + source.zipContract.ok + '` · matches existing ZIP contract `' + source.zipContract.matchesExistingZipContract + '` · publication paths valid `' + source.zipContract.publicationPathsValid + '`');
  lines.push('- Reproducible commands: ' + source.reproducibleCommands.map(command => '`' + command + '`').join(', '));
  lines.push('- Fixture identity check: `passed=' + source.fixtureIdentityCheck.passed + '` across ' + source.fixtureIdentityCheck.markerCount + ' markers');
  lines.push('');
  lines.push('### Source archive entries');
  lines.push('');
  lines.push(tableRow(['Path', 'Role', 'SHA-256', 'Bytes']));
  lines.push(tableRow(['---', '---', '---', '---']));
  for (const entry of source.sourceArchive.entries) {
    lines.push(tableRow(['`' + entry.path + '`', '`' + entry.role + '`', '`' + entry.sha256 + '`', String(entry.bytes)]));
  }
  lines.push('');
  lines.push('### Static archive entries');
  lines.push('');
  lines.push(tableRow(['Path', 'SHA-256', 'Bytes']));
  lines.push(tableRow(['---', '---', '---']));
  for (const entry of source.staticArchive.entries) {
    lines.push(tableRow(['`' + entry.path + '`', '`' + entry.sha256 + '`', String(entry.bytes)]));
  }
  lines.push('');

  lines.push('## Compatibility report');
  lines.push('');
  lines.push('- Result: `ok=' + handoff.compatibility.ok + '` · ' + handoff.compatibility.summary.passed + '/' + handoff.compatibility.summary.checkCount + ' checks passing');
  lines.push('');
  lines.push(tableRow(['Check', 'Result', 'Source']));
  lines.push(tableRow(['---', '---', '---']));
  for (const check of handoff.compatibility.checks) {
    lines.push(tableRow(['`' + check.id + '`', check.ok ? 'PASS' : 'FAIL', '`' + check.source + '`']));
  }
  lines.push('');

  lines.push('## Performance report');
  lines.push('');
  const performance = handoff.performance;
  lines.push('> ' + performance.notice);
  lines.push('');
  lines.push('- Local observations: ' + performance.summary.measurementCount + ' · assertions ' + performance.summary.assertionsPassed + '/' + performance.summary.assertionCount + ' passing · scope `' + performance.summary.scope + '`');
  lines.push('');
  lines.push('| Measurement | Milliseconds | Scope |');
  lines.push('| --- | --- | --- |');
  for (const entry of performance.measurements) {
    lines.push(tableRow(['`' + entry.id + '`', String(entry.ms), entry.scope]));
  }
  lines.push('');
  const recorded = performance.recordedM4Lighthouse;
  lines.push('- Recorded M4 loopback Lighthouse: `' + recorded.status + '` · ' + recorded.summary.passCount + '/' + recorded.summary.pageCount + ' pages pass · exceptions ' + recorded.summary.exceptionCount + ' · unmeasured ' + recorded.summary.unmeasuredCount);
  lines.push('- Recorded performance digest: `' + recorded.performanceDigest + '` · matrix digest `' + recorded.matrixDigest + '`');
  lines.push('- Targets: ' + recorded.targets.tool + ' >= ' + recorded.targets.lighthousePerformanceMin + ', LCP <= ' + recorded.targets.lcpMsMax + ' ms, CLS <= ' + recorded.targets.clsMax + ' on ' + recorded.targets.representativePageIds.length + ' representative landing pages');
  lines.push('- Scope: ' + recorded.scope);
  lines.push('');
  lines.push('| Assertion | Result | Observed |');
  lines.push('| --- | --- | --- |');
  for (const assertion of performance.assertions) {
    lines.push(tableRow(['`' + assertion.id + '`', assertion.ok ? 'PASS' : 'FAIL', '`' + JSON.stringify(assertion.observed ?? null) + '`']));
  }
  lines.push('');

  lines.push('## External integrations requiring consent');
  lines.push('');
  lines.push('None of these integrations is invoked by this handoff; every entry records `consentRequired:true`, `invokedByThisHandoff:false`, `providerCalls:false` and `liveVerified:false`.');
  lines.push('');
  lines.push(tableRow(['Integration', 'Default state', 'Consent requirements', 'Notes']));
  lines.push(tableRow(['---', '---', '---', '---']));
  for (const integration of handoff.externalIntegrations) {
    lines.push(tableRow([
      '`' + integration.id + '` — ' + integration.label,
      '`' + integration.defaultState + '`',
      integration.consentRequirements.map(item => item.replace(/\|/g, '/')).join('; '),
      integration.notes.replace(/\|/g, '/')
    ]));
  }
  lines.push('');

  lines.push('## Feature flags and rollback procedure');
  lines.push('');
  lines.push('> ' + handoff.rollback.notice);
  lines.push('');
  lines.push('| Flag | Default state | Enabled by handoff | Allowed states |');
  lines.push('| --- | --- | --- | --- |');
  for (const flag of handoff.featureFlags) {
    lines.push(tableRow([
      '`' + flag.id + '`',
      '`' + flag.defaultState + '`',
      String(flag.enabledByHandoff),
      flag.allowedStates.map(state => '`' + state + '`').join(', ')
    ]));
  }
  lines.push('');
  lines.push('- Production rollback required: `' + handoff.rollback.productionRollbackRequired + '` · data rollback required: `' + handoff.rollback.dataRollbackRequired + '` · provider cleanup required: `' + handoff.rollback.providerCleanupRequired + '` · release matrix touched: `' + handoff.rollback.releaseMatrixTouched + '`');
  lines.push('');
  lines.push('| Order | Step | Action | Verification | Destroys data |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const step of handoff.rollback.steps) {
    lines.push(tableRow([
      String(step.order),
      '`' + step.id + '`',
      step.action.replace(/\|/g, '/'),
      '`' + step.verification + '`',
      String(step.destroysData)
    ]));
  }
  lines.push('');

  lines.push('## Production readiness blockers');
  lines.push('');
  lines.push('- **Production ready:** `' + handoff.productionReadiness.productionReady + '`');
  lines.push('- **Ready for owner review:** `' + handoff.productionReadiness.readyForOwnerReview + '`');
  lines.push('- **Blocker count:** ' + handoff.productionReadiness.blockerCount);
  lines.push('');
  lines.push(tableRow(['Code', 'Area', 'Summary', 'Owner action']));
  lines.push(tableRow(['---', '---', '---', '---']));
  for (const blocker of handoff.productionReadiness.blockers) {
    lines.push(tableRow([
      '`' + blocker.code + '`',
      blocker.area,
      blocker.summary.replace(/\|/g, '/'),
      blocker.ownerAction.replace(/\|/g, '/')
    ]));
  }
  lines.push('');

  lines.push('## Separate owner-controlled disposable pilot (proposed only)');
  lines.push('');
  const pilot = handoff.pilotProposal;
  lines.push('- Status: `' + pilot.status + '` · starts automatically: `' + pilot.startsAutomatically + '` · started: `' + pilot.started + '` · requires owner signoff: `' + pilot.requiresOwnerSignoff + '`');
  lines.push('- Signoff gate: ' + pilot.signoffGate);
  lines.push('- Preconditions: ' + pilot.preconditions.join('; '));
  lines.push('- Scope: ' + pilot.scope.join('; '));
  lines.push('- Prohibited: ' + pilot.prohibited.join('; '));
  lines.push('- Success criteria: ' + pilot.successCriteria.join('; '));
  lines.push('- Cleanup and rollback: ' + pilot.cleanupAndRollback.join('; '));
  lines.push('- Evidence to record: ' + pilot.evidenceToRecord.join('; '));
  lines.push('');

  lines.push('## Separate independent customer acceptance (proposed only after signoff)');
  lines.push('');
  const acceptance = handoff.independentAcceptanceProposal;
  lines.push('- Status: `' + acceptance.status + '` · starts automatically: `' + acceptance.startsAutomatically + '` · scheduled: `' + acceptance.scheduled + '` · started: `' + acceptance.started + '`');
  lines.push('- Requires owner signoff: `' + acceptance.requiresOwnerSignoff + '` · requires separate release issue: `' + acceptance.requiresSeparateReleaseIssue + '` · independent customer required: `' + acceptance.independentCustomerRequired + '` · owner pilot does not count: `' + acceptance.ownerPilotDoesNotCount + '`');
  lines.push('- Preconditions: ' + acceptance.preconditions.join('; '));
  lines.push('- Consent requirements: ' + acceptance.consentRequirements.join('; '));
  lines.push('- Exit criteria: ' + acceptance.exitCriteria.join('; '));
  lines.push('- Evidence to record: ' + acceptance.evidenceToRecord.join('; '));
  lines.push('');

  lines.push('## Verification commands');
  lines.push('');
  for (const command of handoff.commands) {
    lines.push('- `' + command + '`');
  }
  lines.push('');
  lines.push('## Limitations');
  lines.push('');
  for (const limitation of handoff.limitations) {
    lines.push('- ' + limitation);
  }
  lines.push('');
  lines.push('## Owner review next step (WS32)');
  lines.push('');
  lines.push('The owner reviews this exact commit, handoff digest, preview/source examples, compatibility/performance reports, consent list, rollback procedure and blockers in the separate WS32 acceptance gate. WS31 does not record approval, start a pilot, deploy, publish, spend, broaden OAuth scopes or change `distribution/release-matrix.json`. A separate owner-controlled disposable pilot and independent customer acceptance are proposed only after explicit owner signoff.');
  lines.push('');
  return lines.join('\n');
}
