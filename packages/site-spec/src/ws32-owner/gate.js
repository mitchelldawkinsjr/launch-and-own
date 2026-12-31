// WS32 owner acceptance gate core (M6 hub #313, work thread #421).
//
// Pure ESM. Builds the digest-bound owner review packet over an exact WS31
// artifact, validates it, validates a separate owner-supplied decision record,
// builds the recorded decision and optional owner-requested release issue
// draft, and renders deterministic Markdown. No Node built-ins, network,
// provider calls, file writes, auto-promotion, deployment, spend or OAuth
// scope changes live here.

import {
  canonicalJson,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  validateNoSecrets,
  validateSafeText
} from '../../../../src/ws3-define/index.mjs';
import { freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  buildOriginalDesignFacts,
  buildOriginalDesignReview,
  computeOriginalDesignDigest
} from './design-review.js';
import { buildCustomerOwnershipReview } from './ownership.js';
import { buildRollbackReview } from './rollback.js';
import {
  WS32_APPROVED_SCOPE,
  WS32_DECISION_NOTICE,
  WS32_DECISION_RECORD_SCHEMA,
  WS32_DECISION_RECORD_VERSION,
  WS32_DECISION_SCOPE,
  WS32_DESIGN_CHECK_IDS,
  WS32_EFFECTS_POLICY,
  WS32_ERROR_CODES,
  WS32_HUB_ISSUE,
  WS32_LIMITATIONS,
  WS32_LIMITS,
  WS32_NOTICE,
  WS32_ORIGINAL_DESIGN_SOURCES,
  WS32_OWNER_DECISION_CONTRACT,
  WS32_OWNER_DECISION_SCHEMA,
  WS32_OWNER_DECISION_VERSION,
  WS32_OWNERSHIP_CHECK_IDS,
  WS32_RELEASE_ISSUE_SCHEMA,
  WS32_RELEASE_ISSUE_VERSION,
  WS32_RELEASE_ISSUE_POLICY,
  WS32_RELEASE_MATRIX_PATH,
  WS32_REPOSITORY,
  WS32_RECORD_NOTICE,
  WS32_REVIEW_SCHEMA,
  WS32_REVIEW_VERSION,
  WS32_ROLLBACK_CHECK_IDS,
  WS32_ROLLBACK_REVIEW_SCHEMA,
  WS32_ROLLBACK_REVIEW_VERSION,
  WS32_VALIDATION_SCHEMA,
  WS32_VALIDATION_VERSION,
  WS32_WORK_THREAD
} from './contract.js';

const encoder = new TextEncoder();
const utf8Length = value => encoder.encode(value).length;
const clone = value => JSON.parse(JSON.stringify(value));
const isHex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isCommitSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const isNonEmptyString = value => typeof value === 'string' && value.trim().length > 0;
const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const REVIEW_FIELDS = Object.freeze([
  'schema',
  'version',
  'notice',
  'status',
  'ok',
  'selfApproved',
  'ownerDecisionRequired',
  'ownerDecisionRecorded',
  'productionReady',
  'productionWired',
  'deployment',
  'publication',
  'providerCalls',
  'spend',
  'oauthScopeChanges',
  'releaseMatrixChanged',
  'autoPromoted',
  'approvedScope',
  'hubIssue',
  'workThread',
  'exactCommit',
  'commit',
  'artifact',
  'artifactVerification',
  'reviewSections',
  'decisionContract',
  'releaseIssuePolicy',
  'effects',
  'reviewChecklist',
  'limitations',
  'reviewDigest'
]);

const DECISION_FIELDS = WS32_OWNER_DECISION_CONTRACT.requiredRecordFields;

const RECORD_FIELDS = Object.freeze([
  'schema',
  'version',
  'notice',
  'status',
  'ok',
  'decision',
  'approved',
  'ownerDecisionRecorded',
  'selfApproved',
  'requiresOwnerSuppliedDecision',
  'decisionScope',
  'hubIssue',
  'workThread',
  'approvedScope',
  'exactCommit',
  'commit',
  'artifact',
  'reviewDigest',
  'ownerDecision',
  'releaseIssue',
  'effects',
  'approvedDoesNotAutoPromote',
  'limitations',
  'recordDigest'
]);

function pushError(errors, code, path, message) {
  errors.push({ code, path, message });
}

function finalize(errors, extra = {}) {
  const list = errors.map(entry => ({
    code: typeof entry?.code === 'string' && entry.code.length > 0 ? entry.code : 'ws32_error',
    path: typeof entry?.path === 'string' ? entry.path : '',
    message: typeof entry?.message === 'string' && entry.message.length > 0 ? entry.message : 'WS32 validation error'
  }));
  return freezeDeep({
    schema: WS32_VALIDATION_SCHEMA,
    version: WS32_VALIDATION_VERSION,
    ok: list.length === 0,
    ...extra,
    errors: list,
    formattedErrors: list.map(entry => (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message)
  });
}

function findUnsafeMembers(value, path = '', seen = new WeakSet(), found = []) {
  if (value === null || value === undefined) return found;
  if (typeof value === 'function') {
    found.push(path || 'value');
    return found;
  }
  if (typeof value !== 'object') return found;
  if (seen.has(value)) return found;
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) continue;
    const childPath = path ? path + '.' + key : key;
    if (typeof descriptor.get === 'function' || typeof descriptor.set === 'function') {
      found.push(childPath);
      continue;
    }
    if (typeof descriptor.value === 'function') {
      found.push(childPath);
      continue;
    }
    if (descriptor.value && typeof descriptor.value === 'object') {
      findUnsafeMembers(descriptor.value, childPath, seen, found);
    }
  }
  return found;
}

function unsafeValidation(errors, result) {
  for (const path of result) {
    pushError(errors, 'callback_not_allowed', path, 'WS32 accepts no function or accessor callback');
  }
}

function checkListChecks(checks, expectedIds, label, errors) {
  if (!Array.isArray(checks) || checks.length !== expectedIds.length) {
    pushError(errors, 'invalid_review_checks', label + '.checks', 'Review checks must match the required check list');
    return false;
  }
  const ids = checks.map(entry => entry?.id);
  if (canonicalJson(ids) !== canonicalJson([...expectedIds])) {
    pushError(errors, 'invalid_review_check_ids', label + '.checks', 'Review check ids/order must match the WS32 contract');
    return false;
  }
  let ok = true;
  for (const entry of checks) {
    if (!isPlainObject(entry) || entry.ok !== true) {
      pushError(errors, 'review_check_failed', label + '.checks.' + String(entry?.id ?? 'unknown'), 'Every WS32 review check must pass');
      ok = false;
    }
  }
  return ok;
}

function checkSummary(summary, checkCount, label, errors) {
  if (!isPlainObject(summary) ||
    summary.checkCount !== checkCount ||
    summary.passed !== checkCount ||
    summary.failed !== 0 ||
    summary.ok !== true) {
    pushError(errors, 'invalid_review_summary', label + '.summary', 'Review summary must record all checks passing');
  }
}

export function computeWs32ReviewDigest(review) {
  const copy = { ...review };
  delete copy.reviewDigest;
  return sha256Hex(canonicalJson(copy));
}

export function computeWs32DecisionRecordDigest(record) {
  const copy = { ...record };
  delete copy.recordDigest;
  return sha256Hex(canonicalJson(copy));
}

export function buildWs32Review({ handoff, artifactVerification, liveReleaseMatrix } = {}) {
  const design = buildOriginalDesignReview(handoff);
  const ownership = buildCustomerOwnershipReview(handoff);
  const rollback = buildRollbackReview(handoff, { liveReleaseMatrix });
  const verification = {
    mode: artifactVerification?.mode === 'bundle' ? 'bundle' : 'handoff',
    ok: artifactVerification?.ok === true,
    bundleVerified: artifactVerification?.bundleVerified === true,
    manifestVerified: artifactVerification?.manifestVerified === true,
    filesChecked: Number.isInteger(artifactVerification?.filesChecked)
      ? artifactVerification.filesChecked
      : 0,
    complete: artifactVerification?.complete === true
  };
  const artifact = {
    source: 'WS31 owner review handoff',
    handoffSchema: handoff?.schema ?? null,
    handoffVersion: handoff?.version ?? null,
    handoffStatus: handoff?.status ?? null,
    handoffOk: handoff?.ok === true,
    exactCommit: handoff?.exactCommit ?? null,
    handoffDigest: handoff?.handoffDigest ?? null,
    registryDigest: handoff?.registryDigest ?? null,
    releaseMatrix: isPlainObject(handoff?.releaseMatrix)
      ? {
        path: handoff.releaseMatrix.path ?? null,
        sha256: handoff.releaseMatrix.sha256 ?? null,
        bytes: handoff.releaseMatrix.bytes ?? null,
        changed: handoff.releaseMatrix.changed === true
      }
      : null,
    previewDigest: handoff?.previewExample?.previewDigest ?? null,
    manifestDigest: handoff?.previewExample?.manifestDigest ?? null,
    contentHash: handoff?.previewExample?.contentHash ?? null,
    buildHash: handoff?.previewExample?.buildHash ?? null,
    identityDigest: handoff?.previewExample?.identityDigest ?? null,
    previewManifestSha256: handoff?.previewExample?.previewManifestSha256 ?? null,
    previewFileCount: handoff?.previewExample?.fileCount ?? null,
    sourceArchiveSha256: handoff?.sourceExample?.sourceArchive?.sha256 ?? null,
    staticArchiveSha256: handoff?.sourceExample?.staticArchive?.sha256 ?? null,
    sourceFileCount: handoff?.sourceExample?.sourceFileCount ?? null,
    staticEntryCount: handoff?.sourceExample?.staticArchive?.entryCount ?? null,
    ws29ReportDigest: handoff?.evidence?.ws29?.reportDigest ?? null,
    ws30EvidenceDigest: handoff?.evidence?.ws30?.evidenceDigest ?? null,
    artifactOwnerAcceptanceRecorded: handoff?.ownerAcceptanceRecorded === true,
    artifactApprovalRecorded: handoff?.approvalRecorded === true
  };
  const ok = handoff?.ok === true &&
    handoff?.status === 'ready-for-owner-review' &&
    handoff?.ownerAcceptanceRecorded === false &&
    handoff?.approvalRecorded === false &&
    artifactVerification?.ok === true &&
    artifactVerification?.complete === true &&
    design.ok === true &&
    ownership.ok === true &&
    rollback.ok === true;
  const reviewChecklist = [
    { id: 'exact-artifact', required: true, section: 'artifact', ok: artifact.handoffDigest !== null && verification.ok === true },
    { id: 'original-designs', required: true, section: 'reviewSections.originalDesigns', ok: design.ok === true },
    { id: 'customer-ownership', required: true, section: 'reviewSections.customerOwnership', ok: ownership.ok === true },
    { id: 'rollback', required: true, section: 'reviewSections.rollback', ok: rollback.ok === true },
    { id: 'owner-decision', required: true, section: 'decisionContract', ok: true }
  ];
  const body = {
    schema: WS32_REVIEW_SCHEMA,
    version: WS32_REVIEW_VERSION,
    notice: WS32_NOTICE,
    status: ok ? 'pending-owner-decision' : 'review-blocked',
    ok,
    selfApproved: false,
    ownerDecisionRequired: true,
    ownerDecisionRecorded: false,
    productionReady: false,
    productionWired: false,
    deployment: false,
    publication: false,
    providerCalls: false,
    spend: false,
    oauthScopeChanges: false,
    releaseMatrixChanged: false,
    autoPromoted: false,
    approvedScope: WS32_APPROVED_SCOPE,
    hubIssue: WS32_HUB_ISSUE,
    workThread: WS32_WORK_THREAD,
    exactCommit: handoff?.exactCommit ?? null,
    commit: isPlainObject(handoff?.commit) ? clone(handoff.commit) : null,
    artifact,
    artifactVerification: verification,
    reviewSections: {
      originalDesigns: design,
      customerOwnership: ownership,
      rollback
    },
    decisionContract: clone(WS32_OWNER_DECISION_CONTRACT),
    releaseIssuePolicy: clone(WS32_RELEASE_ISSUE_POLICY),
    effects: clone(WS32_EFFECTS_POLICY),
    reviewChecklist,
    limitations: clone(WS32_LIMITATIONS)
  };
  body.reviewDigest = computeWs32ReviewDigest(body);
  return freezeDeep(body);
}

export function validateWs32Review(review, options = {}) {
  const errors = [];
  const expected = isPlainObject(options) ? options : {};
  if (!isPlainObject(review)) {
    return finalize([{ code: 'invalid_review', path: 'review', message: 'WS32 review must be an object' }], {
      status: 'refused',
      reviewDigest: null,
      exactCommit: null,
      handoffDigest: null,
      ownerDecisionRecorded: false
    });
  }
  const unsafe = findUnsafeMembers(review, 'review');
  if (unsafe.length > 0) {
    unsafeValidation(errors, unsafe);
    return finalize(errors, { status: 'refused', reviewDigest: null, exactCommit: null, handoffDigest: null, ownerDecisionRecorded: false });
  }
  for (const key of Object.keys(review)) {
    if (!REVIEW_FIELDS.includes(key)) pushError(errors, 'unknown_review_field', key, 'Unknown WS32 review field');
  }
  for (const key of REVIEW_FIELDS) {
    if (!Object.hasOwn(review, key)) pushError(errors, 'missing_review_field', key, 'WS32 review is missing field');
  }
  if (review.schema !== WS32_REVIEW_SCHEMA) pushError(errors, 'invalid_review_schema', 'schema', 'Review schema must be ' + WS32_REVIEW_SCHEMA);
  if (review.version !== WS32_REVIEW_VERSION) pushError(errors, 'invalid_review_version', 'version', 'Unsupported WS32 review version');
  if (review.notice !== WS32_NOTICE) pushError(errors, 'invalid_review_notice', 'notice', 'Review must carry the WS32 notice');
  if (review.ok !== true) pushError(errors, 'review_not_ok', 'ok', 'Review must be complete before owner decision');
  if (review.status !== 'pending-owner-decision') pushError(errors, 'invalid_review_status', 'status', 'Review status must be pending-owner-decision');
  for (const field of [
    'selfApproved',
    'ownerDecisionRecorded',
    'productionReady',
    'productionWired',
    'deployment',
    'publication',
    'providerCalls',
    'spend',
    'oauthScopeChanges',
    'releaseMatrixChanged',
    'autoPromoted'
  ]) {
    if (review[field] !== false) pushError(errors, 'review_effect_claim', field, field + ' must be false');
  }
  if (review.ownerDecisionRequired !== true) pushError(errors, 'owner_decision_required_missing', 'ownerDecisionRequired', 'Review must require a separate owner decision');
  if (review.approvedScope !== WS32_APPROVED_SCOPE) pushError(errors, 'approved_scope_mismatch', 'approvedScope', 'Review approved scope mismatch');
  if (review.hubIssue !== WS32_HUB_ISSUE) pushError(errors, 'hub_issue_mismatch', 'hubIssue', 'Review hub issue mismatch');
  if (review.workThread !== WS32_WORK_THREAD) pushError(errors, 'work_thread_mismatch', 'workThread', 'Review work thread mismatch');

  if (!isCommitSha(review.exactCommit)) {
    pushError(errors, 'invalid_exact_commit', 'exactCommit', 'Review exactCommit must be 40 lowercase hex characters');
  }
  const commit = review.commit;
  if (!isPlainObject(commit) ||
    commit.sha !== review.exactCommit ||
    commit.short !== String(review.exactCommit).slice(0, 7) ||
    !isNonEmptyString(commit.committedAt) || commit.committedAt.length > 80 ||
    typeof commit.worktreeClean !== 'boolean' ||
    !isNonEmptyString(commit.branch) || commit.branch.length > 200) {
    pushError(errors, 'invalid_commit_metadata', 'commit', 'Review commit metadata must match exactCommit');
  }
  if (commit?.worktreeClean !== true) pushError(errors, 'dirty_worktree', 'commit.worktreeClean', 'Review requires evidence from a clean checkout');

  const artifact = review.artifact;
  if (!isPlainObject(artifact)) {
    pushError(errors, 'missing_artifact', 'artifact', 'Review must bind the exact WS31 artifact');
  } else {
    if (artifact.source !== 'WS31 owner review handoff' ||
      artifact.handoffSchema !== 'launch-and-own/ws31-owner-review-handoff' ||
      artifact.handoffVersion !== 1 ||
      artifact.handoffStatus !== 'ready-for-owner-review' ||
      artifact.handoffOk !== true) {
      pushError(errors, 'invalid_artifact_identity', 'artifact', 'Artifact must be a complete WS31 owner review handoff');
    }
    if (artifact.exactCommit !== review.exactCommit) pushError(errors, 'artifact_commit_mismatch', 'artifact.exactCommit', 'Artifact commit must match review commit');
    for (const key of [
      'handoffDigest',
      'registryDigest',
      'previewDigest',
      'manifestDigest',
      'contentHash',
      'buildHash',
      'identityDigest',
      'previewManifestSha256',
      'sourceArchiveSha256',
      'staticArchiveSha256',
      'ws29ReportDigest',
      'ws30EvidenceDigest'
    ]) {
      if (!isHex64(artifact[key])) pushError(errors, 'invalid_artifact_digest', 'artifact.' + key, 'Artifact binding digest must be 64 hex characters');
    }
    if (!isPlainObject(artifact.releaseMatrix) ||
      artifact.releaseMatrix.path !== WS32_RELEASE_MATRIX_PATH ||
      !isHex64(artifact.releaseMatrix.sha256) ||
      !Number.isInteger(artifact.releaseMatrix.bytes) || artifact.releaseMatrix.bytes <= 0 ||
      artifact.releaseMatrix.changed !== false) {
      pushError(errors, 'invalid_artifact_release_matrix', 'artifact.releaseMatrix', 'Artifact release matrix pin must be read-only and unchanged');
    }
    if (isNonEmptyString(expected.expectedMatrixSha256) && artifact.releaseMatrix?.sha256 !== expected.expectedMatrixSha256) {
      pushError(errors, 'stale_matrix_digest', 'artifact.releaseMatrix.sha256', 'Review release matrix digest does not match the live matrix');
    }
    if (!Number.isInteger(artifact.previewFileCount) || artifact.previewFileCount <= 0 ||
      !Number.isInteger(artifact.sourceFileCount) || artifact.sourceFileCount <= 0 ||
      !Number.isInteger(artifact.staticEntryCount) || artifact.staticEntryCount <= 0) {
      pushError(errors, 'invalid_artifact_counts', 'artifact', 'Artifact file counts must be positive integers');
    }
    if (artifact.artifactOwnerAcceptanceRecorded !== false || artifact.artifactApprovalRecorded !== false) {
      pushError(errors, 'artifact_already_approved', 'artifact', 'WS31 artifact must not already record owner acceptance or approval');
    }
    if (isNonEmptyString(expected.expectedHandoffDigest) && artifact.handoffDigest !== expected.expectedHandoffDigest) {
      pushError(errors, 'stale_handoff_digest', 'artifact.handoffDigest', 'Review handoff digest does not match the expected exact artifact');
    }
  }
  if (isNonEmptyString(expected.expectedCommit) && review.exactCommit !== expected.expectedCommit) {
    pushError(errors, 'stale_commit', 'exactCommit', 'Review exactCommit does not match the expected exact commit');
  }

  const verification = review.artifactVerification;
  if (!isPlainObject(verification) ||
    verification.ok !== true ||
    verification.complete !== true ||
    !['bundle', 'handoff'].includes(verification.mode) ||
    typeof verification.bundleVerified !== 'boolean' ||
    typeof verification.manifestVerified !== 'boolean' ||
    !Number.isInteger(verification.filesChecked) || verification.filesChecked < 0) {
    pushError(errors, 'invalid_artifact_verification', 'artifactVerification', 'Review requires passing exact artifact verification');
  } else if (verification.mode === 'bundle' &&
    (verification.bundleVerified !== true || verification.manifestVerified !== true || verification.filesChecked <= 0)) {
    pushError(errors, 'bundle_not_verified', 'artifactVerification', 'Bundle mode requires verified bundle manifest and files');
  } else if (verification.mode === 'handoff' &&
    (verification.bundleVerified !== false || verification.manifestVerified !== false || verification.filesChecked !== 0)) {
    pushError(errors, 'handoff_mode_mismatch', 'artifactVerification', 'Handoff-only mode must not claim bundle/manifest verification');
  }

  const sections = review.reviewSections;
  if (!isPlainObject(sections)) {
    pushError(errors, 'missing_review_sections', 'reviewSections', 'Review requires original design, ownership and rollback sections');
  } else {
    const design = sections.originalDesigns;
    if (!isPlainObject(design) ||
      design.schema !== 'launch-and-own/ws32-original-design-review' ||
      design.version !== 1 ||
      design.ok !== true) {
      pushError(errors, 'invalid_design_review', 'reviewSections.originalDesigns', 'Original design review section is invalid or failed');
    } else {
      const liveDigest = computeOriginalDesignDigest(buildOriginalDesignFacts());
      if (design.originalDesignDigest !== liveDigest) {
        pushError(errors, 'stale_original_design_digest', 'reviewSections.originalDesigns.originalDesignDigest', 'Review original design digest does not match the live M0-M4 design contracts');
      }
      if (!Array.isArray(design.sources) || !WS32_ORIGINAL_DESIGN_SOURCES.every(source => design.sources.includes(source))) {
        pushError(errors, 'invalid_design_sources', 'reviewSections.originalDesigns.sources', 'Design review must record all original design sources');
      }
      if (design.originalDesigns?.tokenCount !== 63 ||
        canonicalJson(design.originalDesigns?.presetIds) !== canonicalJson(['fieldnote', 'signal']) ||
        design.originalDesigns?.designSystemVersion !== 1 ||
        design.originalDesigns?.appearanceDirectionStatus !== 'final-original-appearance-direction-for-M3' ||
        !isHex64(design.originalDesigns?.appearanceDirectionDigest)) {
        pushError(errors, 'invalid_original_designs', 'reviewSections.originalDesigns.originalDesigns', 'Original design summary must preserve fieldnote/signal, 63 tokens and WS11 appearance direction');
      }
      checkListChecks(design.checks, WS32_DESIGN_CHECK_IDS, 'reviewSections.originalDesigns', errors);
      checkSummary(design.summary, WS32_DESIGN_CHECK_IDS.length, 'reviewSections.originalDesigns', errors);
    }

    const ownership = sections.customerOwnership;
    if (!isPlainObject(ownership) ||
      ownership.schema !== 'launch-and-own/ws32-customer-ownership-review' ||
      ownership.version !== 1 ||
      ownership.ok !== true ||
      ownership.customerOwnershipConfirmed !== true) {
      pushError(errors, 'invalid_ownership_review', 'reviewSections.customerOwnership', 'Customer ownership review section is invalid or failed');
    } else {
      checkListChecks(ownership.checks, WS32_OWNERSHIP_CHECK_IDS, 'reviewSections.customerOwnership', errors);
      checkSummary(ownership.summary, WS32_OWNERSHIP_CHECK_IDS.length, 'reviewSections.customerOwnership', errors);
      const own = ownership.ownership;
      if (!isPlainObject(own) ||
        own.customerOwnsSource !== true ||
        own.customerOwnsStaticOutput !== true ||
        own.customerControlsSiteSpec !== true ||
        own.centralRuntimeDependency !== false ||
        own.providerCredentialsRequired !== false ||
        !isHex64(own.sourceArchiveSha256) ||
        !isHex64(own.staticArchiveSha256) ||
        own.sourceArchiveSha256 !== artifact?.sourceArchiveSha256 ||
        own.staticArchiveSha256 !== artifact?.staticArchiveSha256) {
        pushError(errors, 'invalid_ownership_confirmation', 'reviewSections.customerOwnership.ownership', 'Customer ownership confirmation must match the artifact and be self-contained');
      } else {
        const expectedDigest = sha256Hex(canonicalJson({
          ownership: {
            customerOwnsSource: own.customerOwnsSource,
            customerOwnsStaticOutput: own.customerOwnsStaticOutput,
            customerControlsSiteSpec: own.customerControlsSiteSpec,
            centralRuntimeDependency: own.centralRuntimeDependency,
            providerCredentialsRequired: own.providerCredentialsRequired,
            sourceFileCount: own.sourceFileCount,
            engineFileCount: own.engineFileCount,
            sourceArchiveSha256: own.sourceArchiveSha256,
            staticArchiveSha256: own.staticArchiveSha256,
            fixtureIdentityMarkerCount: own.fixtureIdentityMarkerCount
          },
          checks: ownership.checks
        }));
        if (ownership.ownershipDigest !== expectedDigest) {
          pushError(errors, 'ownership_digest_mismatch', 'reviewSections.customerOwnership.ownershipDigest', 'Customer ownership digest does not match its content');
        }
      }
    }

    const rollback = sections.rollback;
    if (!isPlainObject(rollback) ||
      rollback.schema !== WS32_ROLLBACK_REVIEW_SCHEMA ||
      rollback.version !== WS32_ROLLBACK_REVIEW_VERSION ||
      rollback.ok !== true ||
      rollback.rollbackConfirmed !== true) {
      pushError(errors, 'invalid_rollback_review', 'reviewSections.rollback', 'Rollback review section is invalid or failed');
    } else {
      checkListChecks(rollback.checks, WS32_ROLLBACK_CHECK_IDS, 'reviewSections.rollback', errors);
      checkSummary(rollback.summary, WS32_ROLLBACK_CHECK_IDS.length, 'reviewSections.rollback', errors);
      const ws32Rollback = rollback.ws32Rollback;
      if (!isPlainObject(ws32Rollback) ||
        ws32Rollback.productionRollbackRequired !== false ||
        ws32Rollback.dataRollbackRequired !== false ||
        ws32Rollback.providerCleanupRequired !== false ||
        ws32Rollback.releaseMatrixTouched !== false ||
        ws32Rollback.autoPromotionRequired !== false ||
        ws32Rollback.preservesExistingBoundaries !== true ||
        ws32Rollback.removesOnlyOwnedPaths !== true ||
        !Array.isArray(ws32Rollback.steps) || ws32Rollback.steps.length !== 4 ||
        !ws32Rollback.steps.every((step, index) => step?.order === index + 1 && step?.destroysData === false)) {
        pushError(errors, 'invalid_ws32_rollback', 'reviewSections.rollback.ws32Rollback', 'WS32 rollback confirmation must remain non-destructive and narrow');
      }
      const liveMatrix = rollback.liveReleaseMatrix;
      if (liveMatrix !== null) {
        if (!isPlainObject(liveMatrix) ||
          liveMatrix.sha256 !== artifact?.releaseMatrix?.sha256 ||
          liveMatrix.bytes !== artifact?.releaseMatrix?.bytes) {
          pushError(errors, 'rollback_matrix_mismatch', 'reviewSections.rollback.liveReleaseMatrix', 'Rollback live matrix pin must match the artifact release matrix pin');
        }
      }
      const expectedRollbackDigest = sha256Hex(canonicalJson({
        data: {
          ws31FeatureFlags: rollback.ws31FeatureFlags,
          ws31RollbackStepIds: rollback.ws31RollbackStepIds,
          ws32Rollback: rollback.ws32Rollback,
          liveReleaseMatrix: rollback.liveReleaseMatrix
        },
        checks: rollback.checks
      }));
      if (rollback.rollbackDigest !== expectedRollbackDigest) {
        pushError(errors, 'rollback_digest_mismatch', 'reviewSections.rollback.rollbackDigest', 'Rollback digest does not match its content');
      }
    }
  }

  if (!isPlainObject(review.decisionContract) ||
    canonicalJson(review.decisionContract) !== canonicalJson(WS32_OWNER_DECISION_CONTRACT)) {
    pushError(errors, 'decision_contract_mismatch', 'decisionContract', 'Decision contract must match the WS32 owner decision contract');
  }
  if (!isPlainObject(review.releaseIssuePolicy) ||
    canonicalJson(review.releaseIssuePolicy) !== canonicalJson(WS32_RELEASE_ISSUE_POLICY)) {
    pushError(errors, 'release_issue_policy_mismatch', 'releaseIssuePolicy', 'Release issue policy must remain owner-requested and non-automatic');
  }
  if (!isPlainObject(review.effects) || canonicalJson(review.effects) !== canonicalJson(WS32_EFFECTS_POLICY)) {
    pushError(errors, 'effects_policy_mismatch', 'effects', 'Review effects policy must keep every side effect false');
  }
  if (!Array.isArray(review.reviewChecklist) || review.reviewChecklist.length === 0 ||
    review.reviewChecklist.some(entry => !isPlainObject(entry) || entry.ok !== true || entry.required !== true)) {
    pushError(errors, 'review_checklist_invalid', 'reviewChecklist', 'Review checklist must record all required checks passing');
  }
  if (!Array.isArray(review.limitations) || review.limitations.length === 0 ||
    !review.limitations.some(line => /auto-promote|does not auto-promote/i.test(String(line)))) {
    pushError(errors, 'limitations_missing', 'limitations', 'Review must carry honest WS32 limitations');
  }

  if (!isHex64(review.reviewDigest)) {
    pushError(errors, 'invalid_review_digest', 'reviewDigest', 'Review digest must be 64 lowercase hex characters');
  } else {
    const computed = computeWs32ReviewDigest(review);
    if (computed !== review.reviewDigest) {
      pushError(errors, 'stale_or_substituted_review_digest', 'reviewDigest', 'Review digest does not match its canonical content');
    }
    if (isNonEmptyString(expected.expectedReviewDigest) && review.reviewDigest !== expected.expectedReviewDigest) {
      pushError(errors, 'stale_review_digest', 'reviewDigest', 'Review digest does not match the expected exact review');
    }
  }
  for (const finding of validateNoSecrets(review, { path: 'review' }).errors) {
    pushError(errors, finding.code || 'secret_detected', finding.path || 'review', finding.message || 'Secret detected in review');
  }
  if (utf8Length(JSON.stringify(review)) > WS32_LIMITS.maxReviewBytes) {
    pushError(errors, 'review_too_large', 'review', 'WS32 review exceeds the bounded size');
  }
  const ok = errors.length === 0;
  return finalize(errors, {
    status: ok ? 'review-verified' : 'refused',
    reviewDigest: typeof review.reviewDigest === 'string' ? review.reviewDigest : null,
    exactCommit: typeof review.exactCommit === 'string' ? review.exactCommit : null,
    handoffDigest: typeof artifact?.handoffDigest === 'string' ? artifact.handoffDigest : null,
    ownerDecisionRecorded: false,
    productionReady: false,
    effects: clone(WS32_EFFECTS_POLICY)
  });
}

export function validateWs32OwnerDecision(record, options = {}) {
  const errors = [];
  const opts = isPlainObject(options) ? options : {};
  const review = opts.review;
  if (!isPlainObject(record)) {
    return finalize([{ code: 'invalid_owner_decision', path: 'ownerDecision', message: 'Owner decision record must be an object' }], {
      status: 'refused',
      decision: null,
      approved: false,
      effects: clone(WS32_EFFECTS_POLICY)
    });
  }
  const unsafe = findUnsafeMembers(record, 'ownerDecision');
  if (unsafe.length > 0) {
    unsafeValidation(errors, unsafe);
    return finalize(errors, { status: 'refused', decision: null, approved: false, effects: clone(WS32_EFFECTS_POLICY) });
  }
  let reviewValid = false;
  if (!isPlainObject(review)) {
    pushError(errors, 'missing_review', 'review', 'A validated WS32 review is required for owner decision verification');
  } else {
    const reviewValidation = validateWs32Review(review, {
      expectedCommit: opts.expectedCommit,
      expectedHandoffDigest: opts.expectedHandoffDigest,
      expectedReviewDigest: opts.expectedReviewDigest,
      expectedMatrixSha256: opts.expectedMatrixSha256
    });
    reviewValid = reviewValidation.ok === true;
    for (const entry of reviewValidation.errors) {
      pushError(errors, entry.code, 'review.' + entry.path, entry.message);
    }
  }
  for (const key of Object.keys(record)) {
    if (!DECISION_FIELDS.includes(key)) pushError(errors, 'unknown_decision_field', key, 'Unknown owner decision field: ' + key);
  }
  for (const key of DECISION_FIELDS) {
    if (!Object.hasOwn(record, key)) pushError(errors, 'missing_decision_field', key, 'Owner decision is missing field: ' + key);
  }
  for (const [field, maxChars] of [['reviewer', WS32_LIMITS.maxReviewerChars], ['role', WS32_LIMITS.maxRoleChars], ['notes', WS32_LIMITS.maxNotesChars]]) {
    if (record[field] === undefined) continue;
    if (typeof record[field] !== 'string') {
      pushError(errors, 'invalid_decision_text', field, field + ' must be a string');
      continue;
    }
    const checked = validateSafeText(record[field], {
      path: field,
      allowEmpty: false,
      minChars: 1,
      maxChars
    });
    for (const entry of checked.errors) pushError(errors, entry.code || 'invalid_decision_text', entry.path || field, entry.message || 'Invalid decision text');
  }
  if (record.schema !== WS32_OWNER_DECISION_SCHEMA) {
    pushError(errors, 'invalid_decision_schema', 'schema', 'Owner decision schema must be ' + WS32_OWNER_DECISION_SCHEMA);
  }
  if (record.version !== WS32_OWNER_DECISION_VERSION) {
    pushError(errors, 'invalid_decision_version', 'version', 'Owner decision version must be ' + WS32_OWNER_DECISION_VERSION);
  }
  if (record.notice !== WS32_DECISION_NOTICE) {
    pushError(errors, 'invalid_decision_notice', 'notice', 'Owner decision notice must stay the reviewed notice');
  }
  if (record.scope !== WS32_DECISION_SCOPE) {
    pushError(errors, 'invalid_decision_scope', 'scope', 'Owner decision scope must be ' + WS32_DECISION_SCOPE);
  }
  if (typeof record.recordedAt !== 'string' || !DATE.test(record.recordedAt)) {
    pushError(errors, 'invalid_decision_date', 'recordedAt', 'Owner decision date must be YYYY-MM-DD');
  } else {
    const parsed = new Date(record.recordedAt + 'T00:00:00.000Z');
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== record.recordedAt) {
      pushError(errors, 'invalid_decision_date', 'recordedAt', 'Owner decision date must be a real calendar date');
    }
  }
  if (!WS32_OWNER_DECISION_CONTRACT.decisions.includes(record.decision)) {
    pushError(errors, 'invalid_decision', 'decision', 'Unsupported owner decision');
  }
  if (typeof record.requestSeparateReleaseIssue !== 'boolean') {
    pushError(errors, 'invalid_release_issue_request', 'requestSeparateReleaseIssue', 'requestSeparateReleaseIssue must be an explicit boolean');
  } else if (record.requestSeparateReleaseIssue && record.decision !== 'approved') {
    pushError(errors, 'release_issue_requires_approved_decision', 'requestSeparateReleaseIssue', 'A separate release issue follow-up can only be requested for an approved decision');
  }
  if (typeof record.exactCommit !== 'string' || !HEX40.test(record.exactCommit)) {
    pushError(errors, 'invalid_decision_commit', 'exactCommit', 'Owner decision exactCommit must be 40 lowercase hex characters');
  } else {
    if (isPlainObject(review) && record.exactCommit !== review.exactCommit) {
      pushError(errors, 'commit_mismatch', 'exactCommit', 'Owner decision exactCommit does not match the reviewed artifact commit');
    }
    if (isNonEmptyString(opts.expectedCommit) && record.exactCommit !== opts.expectedCommit) {
      pushError(errors, 'stale_commit', 'exactCommit', 'Owner decision exactCommit does not match the expected exact commit');
    }
  }
  if (typeof record.handoffDigest !== 'string' || !HEX64.test(record.handoffDigest)) {
    pushError(errors, 'invalid_decision_handoff_digest', 'handoffDigest', 'Owner decision handoffDigest must be 64 lowercase hex characters');
  } else {
    if (isPlainObject(review) && record.handoffDigest !== review.artifact?.handoffDigest) {
      pushError(errors, 'handoff_digest_mismatch', 'handoffDigest', 'Owner decision handoffDigest does not match the reviewed artifact');
    }
    if (isNonEmptyString(opts.expectedHandoffDigest) && record.handoffDigest !== opts.expectedHandoffDigest) {
      pushError(errors, 'stale_handoff_digest', 'handoffDigest', 'Owner decision handoffDigest does not match the expected exact artifact');
    }
  }
  if (typeof record.reviewDigest !== 'string' || !HEX64.test(record.reviewDigest)) {
    pushError(errors, 'invalid_decision_review_digest', 'reviewDigest', 'Owner decision reviewDigest must be 64 lowercase hex characters');
  } else {
    if (isPlainObject(review) && record.reviewDigest !== review.reviewDigest) {
      pushError(errors, 'review_digest_mismatch', 'reviewDigest', 'Owner decision reviewDigest does not match the reviewed review packet');
    }
    if (isNonEmptyString(opts.expectedReviewDigest) && record.reviewDigest !== opts.expectedReviewDigest) {
      pushError(errors, 'stale_review_digest', 'reviewDigest', 'Owner decision reviewDigest does not match the expected exact review');
    }
  }
  for (const finding of validateNoSecrets(record, { path: 'ownerDecision' }).errors) {
    pushError(errors, finding.code || 'secret_detected', finding.path || 'ownerDecision', finding.message || 'Secret detected in owner decision');
  }
  const ok = errors.length === 0 && reviewValid;
  const approved = ok && record.decision === 'approved';
  return finalize(errors, {
    status: ok
      ? (approved ? 'owner-approved-offline-only' : 'owner-recorded-' + record.decision)
      : 'refused',
    decision: typeof record.decision === 'string' ? record.decision : null,
    approved,
    ownerDecisionRecorded: ok,
    ownerDecisionRequired: !ok,
    exactCommit: typeof record.exactCommit === 'string' ? record.exactCommit : null,
    handoffDigest: typeof record.handoffDigest === 'string' ? record.handoffDigest : null,
    reviewDigest: typeof record.reviewDigest === 'string' ? record.reviewDigest : null,
    requestSeparateReleaseIssue: record.requestSeparateReleaseIssue === true,
    releaseIssueCreated: false,
    promotionAllowedByThisRecord: false,
    effects: clone(WS32_EFFECTS_POLICY)
  });
}

export function buildWs32ReleaseIssueRequest(review, ownerDecision) {
  if (!isPlainObject(ownerDecision) || ownerDecision.requestSeparateReleaseIssue !== true) return null;
  if (ownerDecision.decision !== 'approved') return null;
  const short = String(review?.exactCommit ?? '').slice(0, 7);
  const exactCommit = review?.exactCommit ?? null;
  const handoffDigest = review?.artifact?.handoffDigest ?? null;
  const reviewDigest = review?.reviewDigest ?? null;
  const body = [
    'Owner-approved offline artifact for M6 owner acceptance gate WS32.',
    '',
    '- Exact commit: `' + exactCommit + '`',
    '- WS31 handoff digest: `' + handoffDigest + '`',
    '- WS32 review digest: `' + reviewDigest + '`',
    '- Owner decision: `approved` (recorded offline by the WS32 owner acceptance gate; this is not deployment or release approval)',
    '',
    'This separate release issue request exists ONLY because the owner explicitly set requestSeparateReleaseIssue:true on an approved WS32 decision. WS32 did not create this issue, promote the release matrix, deploy, publish, provision, incur spend, broaden OAuth scopes or start a pilot.',
    '',
    'Proposed scope for separate owner review and explicit approval:',
    '- production wiring review for the offline WS23-WS32 site-spec slices',
    '- optional owner-controlled disposable pilot with explicit approval, cleanup plan and spend ceiling',
    '- independent customer acceptance only after owner signoff and pilot, tracked separately',
    '',
    'Out of scope by default: deployment, publication, DNS/MX changes, spend, paid services, OAuth scope broadening, central customer credentials, release-matrix edits or claiming general availability.'
  ].join('\n');
  return freezeDeep({
    schema: WS32_RELEASE_ISSUE_SCHEMA,
    version: WS32_RELEASE_ISSUE_VERSION,
    notice:
      'WS32 drafted this separate release issue request only because the owner explicitly requested it on an approved decision. It has not been created; WS32 performs no GitHub/API/network call and the owner must file it manually.',
    status: 'requested-by-owner-not-created',
    requestedByOwner: true,
    created: false,
    autoCreated: false,
    providerCalls: false,
    networkRequired: false,
    requiresManualOwnerFiling: true,
    repository: WS32_REPOSITORY,
    repositoryUrl: 'https://github.com/mitchelldawkinsjr/launch-and-own',
    title: 'Release follow-up: M6 site-spec artifact ' + short + ' owner-approved (separate release process)',
    body,
    labels: ['release', 'owner-approved', 'needs-owner-approval'],
    exactCommit,
    handoffDigest,
    reviewDigest,
    decision: 'approved',
    requestedScope: [
      'production wiring review for offline WS23-WS32 site-spec slices',
      'optional owner-controlled disposable pilot (separate explicit approval)',
      'independent customer acceptance after owner signoff and pilot'
    ],
    excludedScope: [
      'auto-promotion or release-matrix change',
      'deployment, publication or DNS/MX changes without separate approval',
      'spend or paid services without separate approval',
      'OAuth scope broadening or central customer credentials',
      'treating owner evidence as independent customer acceptance'
    ],
    manualFilingInstructions: 'The owner may copy this draft into a new issue manually. WS32 creates, comments on or labels nothing.',
    releaseMatrixChange: false
  });
}

export function buildWs32DecisionRecord({ review, ownerDecision } = {}) {
  const reviewValidation = validateWs32Review(review);
  if (!reviewValidation.ok) {
    const error = new Error('Cannot record owner decision over an invalid WS32 review: ' +
      reviewValidation.formattedErrors.slice(0, 3).join('; '));
    error.code = WS32_ERROR_CODES.invalidReview;
    error.validation = reviewValidation;
    throw error;
  }
  const decisionValidation = validateWs32OwnerDecision(ownerDecision, { review });
  if (!decisionValidation.ok) {
    const error = new Error('Owner decision is invalid: ' +
      decisionValidation.formattedErrors.slice(0, 3).join('; '));
    error.code = WS32_ERROR_CODES.invalidOwnerDecision;
    error.validation = decisionValidation;
    throw error;
  }
  const releaseIssueDraft = buildWs32ReleaseIssueRequest(review, ownerDecision);
  const body = {
    schema: WS32_DECISION_RECORD_SCHEMA,
    version: WS32_DECISION_RECORD_VERSION,
    notice: WS32_RECORD_NOTICE,
    status: 'owner-decision-recorded',
    ok: true,
    decision: ownerDecision.decision,
    approved: ownerDecision.decision === 'approved',
    ownerDecisionRecorded: true,
    selfApproved: false,
    requiresOwnerSuppliedDecision: true,
    decisionScope: WS32_DECISION_SCOPE,
    hubIssue: WS32_HUB_ISSUE,
    workThread: WS32_WORK_THREAD,
    approvedScope: WS32_APPROVED_SCOPE,
    exactCommit: review.exactCommit,
    commit: clone(review.commit),
    artifact: clone(review.artifact),
    reviewDigest: review.reviewDigest,
    ownerDecision: clone(ownerDecision),
    releaseIssue: {
      requestedByOwner: ownerDecision.requestSeparateReleaseIssue === true,
      created: false,
      draft: releaseIssueDraft
    },
    effects: clone(WS32_EFFECTS_POLICY),
    approvedDoesNotAutoPromote: true,
    limitations: clone(WS32_LIMITATIONS)
  };
  body.recordDigest = computeWs32DecisionRecordDigest(body);
  return freezeDeep(body);
}

export function validateWs32DecisionRecord(record, options = {}) {
  const errors = [];
  const opts = isPlainObject(options) ? options : {};
  const review = opts.review;
  if (!isPlainObject(record)) {
    return finalize([{ code: 'invalid_decision_record', path: 'decisionRecord', message: 'WS32 decision record must be an object' }], {
      status: 'refused',
      approved: false,
      effects: clone(WS32_EFFECTS_POLICY)
    });
  }
  const unsafe = findUnsafeMembers(record, 'decisionRecord');
  if (unsafe.length > 0) {
    unsafeValidation(errors, unsafe);
    return finalize(errors, { status: 'refused', approved: false, effects: clone(WS32_EFFECTS_POLICY) });
  }
  let reviewValid = false;
  if (!isPlainObject(review)) {
    pushError(errors, 'missing_review', 'review', 'WS32 decision record verification requires the exact review packet');
  } else {
    const reviewValidation = validateWs32Review(review, {
      expectedCommit: opts.expectedCommit,
      expectedHandoffDigest: opts.expectedHandoffDigest,
      expectedReviewDigest: opts.expectedReviewDigest,
      expectedMatrixSha256: opts.expectedMatrixSha256
    });
    reviewValid = reviewValidation.ok === true;
    for (const entry of reviewValidation.errors) {
      pushError(errors, entry.code, 'review.' + entry.path, entry.message);
    }
  }
  for (const key of Object.keys(record)) {
    if (!RECORD_FIELDS.includes(key)) pushError(errors, 'unknown_decision_record_field', key, 'Unknown decision record field: ' + key);
  }
  for (const key of RECORD_FIELDS) {
    if (!Object.hasOwn(record, key)) pushError(errors, 'missing_decision_record_field', key, 'WS32 decision record is missing field');
  }
  if (record.schema !== WS32_DECISION_RECORD_SCHEMA) pushError(errors, 'invalid_decision_record_schema', 'schema', 'Decision record schema must be ' + WS32_DECISION_RECORD_SCHEMA);
  if (record.version !== WS32_DECISION_RECORD_VERSION) pushError(errors, 'invalid_decision_record_version', 'version', 'Unsupported decision record version');
  if (record.notice !== WS32_RECORD_NOTICE) pushError(errors, 'invalid_decision_record_notice', 'notice', 'Decision record notice must stay the reviewed notice');
  if (record.status !== 'owner-decision-recorded') pushError(errors, 'invalid_decision_record_status', 'status', 'Decision record status must be owner-decision-recorded');
  if (record.ok !== true) pushError(errors, 'decision_record_not_ok', 'ok', 'Decision record must be complete');
  if (record.selfApproved !== false) pushError(errors, 'self_approval_claim', 'selfApproved', 'Decision record must not self-approve');
  if (record.requiresOwnerSuppliedDecision !== true) pushError(errors, 'owner_decision_requirement_missing', 'requiresOwnerSuppliedDecision', 'Decision record must require an owner-supplied decision');
  if (record.ownerDecisionRecorded !== true) pushError(errors, 'decision_not_recorded', 'ownerDecisionRecorded', 'Decision record must record the supplied owner decision');
  if (record.decisionScope !== WS32_DECISION_SCOPE) pushError(errors, 'decision_scope_mismatch', 'decisionScope', 'Decision scope mismatch');
  if (record.hubIssue !== WS32_HUB_ISSUE) pushError(errors, 'hub_issue_mismatch', 'hubIssue', 'Hub issue mismatch');
  if (record.workThread !== WS32_WORK_THREAD) pushError(errors, 'work_thread_mismatch', 'workThread', 'Work thread mismatch');
  if (record.approvedScope !== WS32_APPROVED_SCOPE) pushError(errors, 'approved_scope_mismatch', 'approvedScope', 'Approved scope mismatch');
  if (record.approvedDoesNotAutoPromote !== true) pushError(errors, 'auto_promotion_claim', 'approvedDoesNotAutoPromote', 'Approved decision must explicitly not auto-promote');
  if (!isCommitSha(record.exactCommit)) pushError(errors, 'invalid_record_commit', 'exactCommit', 'Decision record exactCommit must be 40 lowercase hex characters');
  const commit = record.commit;
  if (!isPlainObject(commit) ||
    commit.sha !== record.exactCommit ||
    commit.short !== String(record.exactCommit).slice(0, 7) ||
    !isNonEmptyString(commit.committedAt) || commit.committedAt.length > 80 ||
    commit.worktreeClean !== true ||
    !isNonEmptyString(commit.branch) || commit.branch.length > 200) {
    pushError(errors, 'invalid_record_commit_metadata', 'commit', 'Decision record commit metadata must match exactCommit');
  }
  if (isPlainObject(review)) {
    if (record.exactCommit !== review.exactCommit) pushError(errors, 'commit_mismatch', 'exactCommit', 'Decision record commit does not match the review');
    if (canonicalJson(record.commit) !== canonicalJson(review.commit)) pushError(errors, 'commit_metadata_mismatch', 'commit', 'Decision record commit metadata does not match the review');
    if (canonicalJson(record.artifact) !== canonicalJson(review.artifact)) pushError(errors, 'artifact_mismatch', 'artifact', 'Decision record artifact binding does not match the review');
    if (record.reviewDigest !== review.reviewDigest) pushError(errors, 'review_digest_mismatch', 'reviewDigest', 'Decision record reviewDigest does not match the review');
  }
  if (isNonEmptyString(opts.expectedCommit) && record.exactCommit !== opts.expectedCommit) {
    pushError(errors, 'stale_commit', 'exactCommit', 'Decision record exactCommit does not match the expected exact commit');
  }
  if (isNonEmptyString(opts.expectedReviewDigest) && record.reviewDigest !== opts.expectedReviewDigest) {
    pushError(errors, 'stale_review_digest', 'reviewDigest', 'Decision record reviewDigest does not match the expected exact review');
  }
  if (isNonEmptyString(opts.expectedHandoffDigest) && record.artifact?.handoffDigest !== opts.expectedHandoffDigest) {
    pushError(errors, 'stale_handoff_digest', 'artifact.handoffDigest', 'Decision record handoff digest does not match the expected exact artifact');
  }
  if (isNonEmptyString(opts.expectedMatrixSha256) && record.artifact?.releaseMatrix?.sha256 !== opts.expectedMatrixSha256) {
    pushError(errors, 'stale_matrix_digest', 'artifact.releaseMatrix.sha256', 'Decision record release matrix digest does not match the live matrix');
  }
  if (!WS32_OWNER_DECISION_CONTRACT.decisions.includes(record.decision)) {
    pushError(errors, 'invalid_record_decision', 'decision', 'Unsupported recorded owner decision');
  }
  if (record.approved !== (record.decision === 'approved')) {
    pushError(errors, 'approved_flag_mismatch', 'approved', 'Approved flag must match the recorded decision');
  }
  if (!isPlainObject(record.effects) || canonicalJson(record.effects) !== canonicalJson(WS32_EFFECTS_POLICY)) {
    pushError(errors, 'effects_policy_mismatch', 'effects', 'Decision record effects must keep every side effect false');
  }
  if (!Array.isArray(record.limitations) || record.limitations.length === 0) {
    pushError(errors, 'limitations_missing', 'limitations', 'Decision record must carry honest WS32 limitations');
  }
  let decisionValid = false;
  if (!isPlainObject(record.ownerDecision)) {
    pushError(errors, 'missing_owner_decision', 'ownerDecision', 'Decision record must embed the owner-supplied decision');
  } else if (isPlainObject(review)) {
    const decisionValidation = validateWs32OwnerDecision(record.ownerDecision, {
      review,
      expectedCommit: opts.expectedCommit,
      expectedHandoffDigest: opts.expectedHandoffDigest,
      expectedReviewDigest: opts.expectedReviewDigest,
      expectedMatrixSha256: opts.expectedMatrixSha256
    });
    decisionValid = decisionValidation.ok === true;
    for (const entry of decisionValidation.errors) {
      pushError(errors, entry.code, 'ownerDecision.' + entry.path, entry.message);
    }
    if (decisionValidation.decision !== record.decision) {
      pushError(errors, 'decision_mismatch', 'ownerDecision.decision', 'Recorded decision must match the embedded owner decision');
    }
  }
  const releaseIssue = record.releaseIssue;
  if (!isPlainObject(releaseIssue) ||
    typeof releaseIssue.requestedByOwner !== 'boolean' ||
    releaseIssue.created !== false ||
    !Object.hasOwn(releaseIssue, 'draft')) {
    pushError(errors, 'invalid_release_issue_record', 'releaseIssue', 'Decision record releaseIssue must record owner request state with created:false');
  } else if (isPlainObject(record.ownerDecision) && isPlainObject(review)) {
    const requested = record.ownerDecision.requestSeparateReleaseIssue === true;
    if (releaseIssue.requestedByOwner !== requested) {
      pushError(errors, 'release_issue_request_mismatch', 'releaseIssue.requestedByOwner', 'Release issue request flag must match the owner decision');
    }
    const expectedDraft = requested ? buildWs32ReleaseIssueRequest(review, record.ownerDecision) : null;
    if (requested) {
      if (!isPlainObject(releaseIssue.draft) ||
        releaseIssue.draft.schema !== WS32_RELEASE_ISSUE_SCHEMA ||
        releaseIssue.draft.version !== WS32_RELEASE_ISSUE_VERSION ||
        releaseIssue.draft.created !== false ||
        releaseIssue.draft.autoCreated !== false ||
        releaseIssue.draft.requestedByOwner !== true ||
        releaseIssue.draft.requiresManualOwnerFiling !== true ||
        releaseIssue.draft.providerCalls !== false ||
        releaseIssue.draft.releaseMatrixChange !== false ||
        releaseIssue.draft.exactCommit !== review.exactCommit ||
        releaseIssue.draft.handoffDigest !== review.artifact?.handoffDigest ||
        releaseIssue.draft.reviewDigest !== review.reviewDigest ||
        canonicalJson(releaseIssue.draft) !== canonicalJson(expectedDraft)) {
        pushError(errors, 'release_issue_draft_mismatch', 'releaseIssue.draft', 'Release issue draft must match the deterministic owner-requested draft and remain uncreated');
      }
    } else if (releaseIssue.draft !== null) {
      pushError(errors, 'release_issue_unrequested_draft', 'releaseIssue.draft', 'No release issue draft is allowed unless the owner explicitly requested it');
    }
  }
  if (!isHex64(record.recordDigest)) {
    pushError(errors, 'invalid_record_digest', 'recordDigest', 'Decision record digest must be 64 lowercase hex characters');
  } else {
    const computed = computeWs32DecisionRecordDigest(record);
    if (computed !== record.recordDigest) {
      pushError(errors, 'stale_or_substituted_record_digest', 'recordDigest', 'Decision record digest does not match its canonical content');
    }
    if (isNonEmptyString(opts.expectedRecordDigest) && record.recordDigest !== opts.expectedRecordDigest) {
      pushError(errors, 'stale_record_digest', 'recordDigest', 'Decision record digest does not match the expected exact record');
    }
  }
  for (const finding of validateNoSecrets(record, { path: 'decisionRecord' }).errors) {
    pushError(errors, finding.code || 'secret_detected', finding.path || 'decisionRecord', finding.message || 'Secret detected in decision record');
  }
  if (utf8Length(JSON.stringify(record)) > WS32_LIMITS.maxDecisionRecordBytes) {
    pushError(errors, 'decision_record_too_large', 'decisionRecord', 'WS32 decision record exceeds the bounded size');
  }
  const ok = errors.length === 0 && reviewValid && decisionValid;
  return finalize(errors, {
    status: ok ? 'decision-record-verified' : 'refused',
    ok,
    decision: typeof record.decision === 'string' ? record.decision : null,
    approved: ok && record.approved === true,
    ownerDecisionRecorded: ok,
    exactCommit: typeof record.exactCommit === 'string' ? record.exactCommit : null,
    handoffDigest: typeof record.artifact?.handoffDigest === 'string' ? record.artifact.handoffDigest : null,
    reviewDigest: typeof record.reviewDigest === 'string' ? record.reviewDigest : null,
    recordDigest: typeof record.recordDigest === 'string' ? record.recordDigest : null,
    releaseIssueRequested: record.releaseIssue?.requestedByOwner === true,
    releaseIssueCreated: false,
    productionReady: false,
    effects: clone(WS32_EFFECTS_POLICY)
  });
}

function list(items) {
  return (items ?? []).map(item => '- ' + item);
}

export function renderWs32ReviewMarkdown(review) {
  const lines = [];
  lines.push('# WS32 owner acceptance gate review');
  lines.push('');
  lines.push('Status: `' + review.status + '`');
  lines.push('Exact commit: `' + review.exactCommit + '`');
  lines.push('WS31 handoff digest: `' + review.artifact.handoffDigest + '`');
  lines.push('WS32 review digest: `' + review.reviewDigest + '`');
  lines.push('');
  lines.push('> ' + review.notice);
  lines.push('');
  lines.push('## Exact artifact');
  lines.push('');
  lines.push('- WS31 schema: `' + review.artifact.handoffSchema + '` v' + review.artifact.handoffVersion);
  lines.push('- Registry digest: `' + review.artifact.registryDigest + '`');
  lines.push('- Release matrix: `' + review.artifact.releaseMatrix.path + '` sha256 `' + review.artifact.releaseMatrix.sha256 + '` (changed: ' + review.artifact.releaseMatrix.changed + ')');
  lines.push('- Preview digest: `' + review.artifact.previewDigest + '`');
  lines.push('- Source archive sha256: `' + review.artifact.sourceArchiveSha256 + '`');
  lines.push('- Static archive sha256: `' + review.artifact.staticArchiveSha256 + '`');
  lines.push('- Artifact verification: mode `' + review.artifactVerification.mode + '`, bundleVerified `' + review.artifactVerification.bundleVerified + '`, manifestVerified `' + review.artifactVerification.manifestVerified + '`, filesChecked `' + review.artifactVerification.filesChecked + '`');
  lines.push('');
  lines.push('## Original designs');
  lines.push('');
  lines.push('- Original design digest: `' + review.reviewSections.originalDesigns.originalDesignDigest + '`');
  lines.push('- Presets: ' + review.reviewSections.originalDesigns.originalDesigns.presetIds.map(id => '`' + id + '`').join(', ') + '; tokens: ' + review.reviewSections.originalDesigns.originalDesigns.tokenCount);
  lines.push('- Appearance direction: `' + review.reviewSections.originalDesigns.originalDesigns.appearanceDirectionStatus + '`');
  for (const check of review.reviewSections.originalDesigns.checks) {
    lines.push('- [' + (check.ok ? 'x' : ' ') + '] `' + check.id + '`');
  }
  lines.push('');
  lines.push('## Customer ownership');
  lines.push('');
  lines.push('- Customer owns source: ' + review.reviewSections.customerOwnership.ownership.customerOwnsSource);
  lines.push('- Customer owns static output: ' + review.reviewSections.customerOwnership.ownership.customerOwnsStaticOutput);
  lines.push('- Central runtime dependency: ' + review.reviewSections.customerOwnership.ownership.centralRuntimeDependency);
  lines.push('- Provider credentials required: ' + review.reviewSections.customerOwnership.ownership.providerCredentialsRequired);
  lines.push('- Ownership digest: `' + review.reviewSections.customerOwnership.ownershipDigest + '`');
  for (const check of review.reviewSections.customerOwnership.checks) {
    lines.push('- [' + (check.ok ? 'x' : ' ') + '] `' + check.id + '`');
  }
  lines.push('');
  lines.push('## Rollback');
  lines.push('');
  lines.push('- Rollback confirmed: ' + review.reviewSections.rollback.rollbackConfirmed);
  lines.push('- WS32 rollback: productionRollbackRequired ' + review.reviewSections.rollback.ws32Rollback.productionRollbackRequired +
    ', dataRollbackRequired ' + review.reviewSections.rollback.ws32Rollback.dataRollbackRequired +
    ', providerCleanupRequired ' + review.reviewSections.rollback.ws32Rollback.providerCleanupRequired +
    ', releaseMatrixTouched ' + review.reviewSections.rollback.ws32Rollback.releaseMatrixTouched);
  lines.push('- Rollback digest: `' + review.reviewSections.rollback.rollbackDigest + '`');
  for (const check of review.reviewSections.rollback.checks) {
    lines.push('- [' + (check.ok ? 'x' : ' ') + '] `' + check.id + '`');
  }
  lines.push('');
  lines.push('## Owner decision required');
  lines.push('');
  lines.push('This review is complete but records no owner decision. The owner must supply a separate `' + WS32_OWNER_DECISION_SCHEMA + '` record with fields: ' +
    review.decisionContract.requiredRecordFields.map(field => '`' + field + '`').join(', ') + '.');
  lines.push('Decisions: ' + review.decisionContract.decisions.map(decision => '`' + decision + '`').join(', ') + '.');
  lines.push('A separate release issue is drafted only when the owner sets `requestSeparateReleaseIssue: true` on an `approved` decision; it is never created automatically.');
  lines.push('');
  lines.push('## Effects');
  lines.push('');
  for (const [key, value] of Object.entries(review.effects)) {
    lines.push('- `' + key + '`: ' + value);
  }
  lines.push('');
  lines.push('## Limitations');
  lines.push('');
  lines.push(...list(review.limitations));
  lines.push('');
  return lines.join('\n');
}

export function renderWs32DecisionMarkdown(record) {
  const lines = [];
  lines.push('# WS32 owner decision record');
  lines.push('');
  lines.push('Status: `' + record.status + '`');
  lines.push('Decision: `' + record.decision + '`');
  lines.push('Approved (offline only): ' + record.approved);
  lines.push('Exact commit: `' + record.exactCommit + '`');
  lines.push('WS31 handoff digest: `' + record.artifact.handoffDigest + '`');
  lines.push('WS32 review digest: `' + record.reviewDigest + '`');
  lines.push('WS32 record digest: `' + record.recordDigest + '`');
  lines.push('');
  lines.push('> ' + record.notice);
  lines.push('');
  lines.push('## Owner-supplied decision');
  lines.push('');
  lines.push('- Reviewer: ' + record.ownerDecision.reviewer);
  lines.push('- Role: ' + record.ownerDecision.role);
  lines.push('- Decision: `' + record.ownerDecision.decision + '`');
  lines.push('- Recorded at: `' + record.ownerDecision.recordedAt + '`');
  lines.push('- Request separate release issue: ' + record.ownerDecision.requestSeparateReleaseIssue);
  lines.push('- Notes: ' + record.ownerDecision.notes);
  lines.push('');
  lines.push('## Separate release issue follow-up');
  lines.push('');
  if (record.releaseIssue.requestedByOwner && record.releaseIssue.draft) {
    lines.push('Owner requested this separate release issue draft. It has **not** been created; WS32 performs no GitHub/API/network call and the owner must file it manually.');
    lines.push('');
    lines.push('Title: ' + record.releaseIssue.draft.title);
    lines.push('');
    lines.push('```markdown');
    lines.push(record.releaseIssue.draft.body);
    lines.push('```');
  } else {
    lines.push('No separate release issue was requested by the owner, so no issue draft was produced or created.');
  }
  lines.push('');
  lines.push('## Effects');
  lines.push('');
  for (const [key, value] of Object.entries(record.effects)) {
    lines.push('- `' + key + '`: ' + value);
  }
  lines.push('');
  lines.push('## Limitations');
  lines.push('');
  lines.push(...list(record.limitations));
  lines.push('');
  return lines.join('\n');
}
