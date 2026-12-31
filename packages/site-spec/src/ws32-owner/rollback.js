// WS32 rollback confirmation (M6 hub #313, work thread #421).
//
// Pure ESM. Confirms the exact WS31 artifact keeps safe default feature flags,
// an intact non-destructive rollback procedure, an unchanged release matrix,
// zero production/provider/spend/OAuth effects and that the live WS23
// rollback plan and default-disabled adapter posture still hold. Also
// validates the narrow WS32 own rollback plan. No Node built-ins, network,
// provider calls or file writes live here.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import {
  evaluateNativeAdapterPosture,
  evaluateRollbackPlan,
  WS23_ROLLBACK_PLAN
} from '../ws23-verify/index.js';
import { canonicalJson, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  WS31_EXTERNAL_INTEGRATIONS,
  WS31_FEATURE_FLAGS,
  WS31_PRODUCTION_BLOCKERS,
  WS31_ROLLBACK_PROCEDURE
} from '../ws31-write/contract.js';
import {
  WS32_RELEASE_MATRIX_PATH,
  WS32_ROLLBACK_CHECK_IDS,
  WS32_ROLLBACK_PLAN,
  WS32_ROLLBACK_REVIEW_SCHEMA,
  WS32_ROLLBACK_REVIEW_VERSION
} from './contract.js';

const isHex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function checkRow(id, ok, detail) {
  return { id, ok: ok === true, detail: detail ?? null };
}

const OWNED_PREFIXES = Object.freeze([
  'packages/site-spec/src/ws32-owner/',
  'packages/site-spec/test/ws32-owner/'
]);
const OWNED_DIRS = Object.freeze([
  'packages/site-spec/src/ws32-owner',
  'packages/site-spec/test/ws32-owner'
]);
const SHARED_WIRING_PATHS = Object.freeze([
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/package.json',
  'packages/site-spec/src/ws10-independent/review.mjs',
  'packages/site-spec/test/scaffold/skeleton.test.mjs',
  'docs/M6_WEBSITE_WIRING.md',
  'tests/m6-website-wiring-check.mjs'
]);
const FORBIDDEN_ROLLBACK_PATHS = Object.freeze([
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'distribution/release-matrix.json',
  'onboarding/migrations'
]);

function isAllowedRollbackPath(path) {
  if (typeof path !== 'string' || path.length === 0) return false;
  if (OWNED_PREFIXES.some(prefix => path.startsWith(prefix))) return true;
  if (OWNED_DIRS.includes(path)) return true;
  if (SHARED_WIRING_PATHS.includes(path)) return true;
  for (const boundary of [
    WS32_RELEASE_MATRIX_PATH,
    'onboarding/wrangler.jsonc',
    'onboarding/worker.mjs',
    'packages/site-spec/src/router.mjs',
    'packages/site-spec/config.mjs'
  ]) {
    if (path === boundary) return true;
  }
  return false;
}

export function evaluateWs32RollbackPlan(plan = WS32_ROLLBACK_PLAN) {
  const errors = [];
  const push = (code, path, message) => errors.push({ code, path, message });
  if (!isPlainObject(plan)) {
    return freezeDeep({
      ok: false,
      errors: [{ code: 'invalid_ws32_rollback_plan', path: 'plan', message: 'WS32 rollback plan must be an object' }],
      formattedErrors: ['plan: invalid_ws32_rollback_plan - WS32 rollback plan must be an object']
    });
  }
  for (const field of [
    'productionRollbackRequired',
    'dataRollbackRequired',
    'providerCleanupRequired',
    'releaseMatrixTouched',
    'autoPromotionRequired'
  ]) {
    if (plan[field] !== false) push('rollback_boundary_changed', field, field + ' must be false');
  }
  for (const field of ['preservesExistingBoundaries', 'removesOnlyOwnedPaths']) {
    if (plan[field] !== true) push('rollback_boundary_changed', field, field + ' must be true');
  }
  if (!Array.isArray(plan.steps) || plan.steps.length !== 4) {
    push('rollback_steps_invalid', 'steps', 'WS32 rollback plan requires four ordered steps');
  } else {
    const ids = [];
    plan.steps.forEach((step, index) => {
      const stepPath = 'steps[' + index + ']';
      if (!isPlainObject(step)) {
        push('invalid_rollback_step', stepPath, 'Rollback step must be an object');
        return;
      }
      if (step.order !== index + 1) push('rollback_step_order', stepPath + '.order', 'Rollback steps must be ordered 1..4');
      if (typeof step.id !== 'string' || step.id.length === 0) push('invalid_rollback_step_id', stepPath + '.id', 'Rollback step requires an id');
      else ids.push(step.id);
      if (step.destroysData !== false) push('rollback_data_destruction', stepPath + '.destroysData', 'Rollback steps must not destroy data');
      if (typeof step.action !== 'string' || step.action.length === 0) push('rollback_action_missing', stepPath + '.action', 'Rollback step requires an action');
      if (typeof step.verification !== 'string' || step.verification.length === 0) push('rollback_verification_missing', stepPath + '.verification', 'Rollback step requires verification');
      if (!Array.isArray(step.paths) || step.paths.length === 0) {
        push('rollback_step_paths_missing', stepPath + '.paths', 'Rollback step requires at least one allowed path');
      } else {
        for (const path of step.paths) {
          if (!isAllowedRollbackPath(path)) {
            push('rollback_path_not_allowed', stepPath + '.paths', 'Rollback path is outside allowed WS32/shared read-only paths: ' + String(path).slice(0, 120));
          }
          if (FORBIDDEN_ROLLBACK_PATHS.some(prefix => path === prefix || path.startsWith(prefix + '/'))) {
            push('rollback_production_mutation_refused', stepPath + '.paths', 'Rollback must not mutate production paths: ' + path);
          }
        }
      }
    });
    for (const required of [
      'confirm-no-production-effects',
      'reverse-wiring-patch',
      'remove-owned-slice-and-local-outputs',
      'verify-existing-boundaries-and-matrix'
    ]) {
      if (!ids.includes(required)) push('rollback_step_missing', 'steps', 'WS32 rollback plan is missing step ' + required);
    }
  }
  if (!Array.isArray(plan.verificationCommands) || plan.verificationCommands.length === 0 ||
    plan.verificationCommands.some(command => typeof command !== 'string' || command.length === 0)) {
    push('rollback_verification_commands_missing', 'verificationCommands', 'Rollback plan requires verification commands');
  }
  return freezeDeep({
    ok: errors.length === 0,
    errors,
    formattedErrors: errors.map(entry => (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message)
  });
}

function reviewFeatureFlags(handoff) {
  const flags = Array.isArray(handoff?.featureFlags) ? handoff.featureFlags : [];
  const expected = canonicalJson(WS31_FEATURE_FLAGS);
  const exact = canonicalJson(flags) === expected;
  const byId = new Map(flags.map(flag => [flag?.id, flag]));
  const expectedDefaults = {
    'native-site-spec-adapter': 'disabled',
    'contact-form-integration': 'unconfigured',
    'optional-ai-brief-copy': 'manual-only',
    'm6-handoff-production-wiring': 'offline-only-not-production-wired'
  };
  const defaultsSafe = Object.entries(expectedDefaults).every(([id, state]) => {
    const flag = byId.get(id);
    return isPlainObject(flag) &&
      flag.defaultState === state &&
      flag.enabledByHandoff === false &&
      flag.ownerControlled === true &&
      flag.requiresOptIn === true &&
      Array.isArray(flag.allowedStates) &&
      flag.allowedStates.includes(state);
  });
  const registrySafe = handoff?.registry?.contracts?.nativeAdapterDefault?.enabled === false &&
    handoff?.registry?.contracts?.contactDefault?.enabled === false &&
    handoff?.registry?.contracts?.optionalAiPolicy?.manualWorksWithoutAi === true;
  const ok = flags.length === WS31_FEATURE_FLAGS.length && exact && defaultsSafe && registrySafe;
  return checkRow('feature-flags-remain-safe-defaults', ok, {
    flagCount: flags.length,
    exactMatch: exact,
    defaultsSafe,
    registrySafe,
    flags: flags.map(flag => ({ id: flag?.id ?? null, defaultState: flag?.defaultState ?? null, enabledByHandoff: flag?.enabledByHandoff ?? null }))
  });
}

function reviewWs31Procedure(handoff) {
  const rollback = handoff?.rollback;
  const exact = canonicalJson(rollback) === canonicalJson(WS31_ROLLBACK_PROCEDURE);
  const steps = Array.isArray(rollback?.steps) ? rollback.steps : [];
  const ordered = steps.length === 5 &&
    steps.every((step, index) => isPlainObject(step) && step.order === index + 1 &&
      step.destroysData === false &&
      typeof step.id === 'string' && step.id.length > 0 &&
      typeof step.verification === 'string' && step.verification.length > 0 &&
      Array.isArray(step.paths) && step.paths.length > 0);
  const expectedIds = [
    'confirm-defaults-and-no-production-effects',
    'disable-flags',
    'revert-wiring-patch',
    'remove-owned-slice',
    'verify-existing-boundaries'
  ];
  const idsMatch = canonicalJson(steps.map(step => step?.id)) === canonicalJson(expectedIds);
  const safe = isPlainObject(rollback) &&
    rollback.productionRollbackRequired === false &&
    rollback.dataRollbackRequired === false &&
    rollback.providerCleanupRequired === false &&
    rollback.releaseMatrixTouched === false &&
    rollback.preservesExistingBoundaries === true &&
    Array.isArray(rollback.verificationCommands) &&
    rollback.verificationCommands.includes('npm test') &&
    rollback.verificationCommands.includes('npm run qa:distribution');
  const ok = exact && ordered && idsMatch && safe;
  return checkRow('ws31-rollback-procedure-intact', ok, {
    exactMatch: exact,
    stepCount: steps.length,
    orderedNonDestructive: ordered,
    stepIdsMatch: idsMatch,
    safeFlags: safe
  });
}

function reviewOwnBoundary() {
  const evaluation = evaluateWs32RollbackPlan(WS32_ROLLBACK_PLAN);
  const ok = evaluation.ok === true &&
    WS32_ROLLBACK_PLAN.productionRollbackRequired === false &&
    WS32_ROLLBACK_PLAN.dataRollbackRequired === false &&
    WS32_ROLLBACK_PLAN.providerCleanupRequired === false &&
    WS32_ROLLBACK_PLAN.releaseMatrixTouched === false &&
    WS32_ROLLBACK_PLAN.autoPromotionRequired === false &&
    WS32_ROLLBACK_PLAN.steps.every(step => step.destroysData === false);
  return checkRow('ws32-rollback-boundary-safe', ok, {
    ownPlanValid: evaluation.ok === true,
    stepIds: WS32_ROLLBACK_PLAN.steps.map(step => step.id),
    errors: evaluation.errors
  });
}

function reviewNoProductionEffects(handoff, liveReleaseMatrix) {
  const matrix = handoff?.releaseMatrix;
  const matrixPinned = isPlainObject(matrix) &&
    matrix.path === WS32_RELEASE_MATRIX_PATH &&
    typeof matrix.sha256 === 'string' && isHex64(matrix.sha256) &&
    Number.isInteger(matrix.bytes) && matrix.bytes > 0 &&
    matrix.changed === false;
  const liveMatrixMatch = !liveReleaseMatrix ||
    (isPlainObject(liveReleaseMatrix) &&
      liveReleaseMatrix.sha256 === matrix?.sha256 &&
      liveReleaseMatrix.bytes === matrix?.bytes);
  const integrations = Array.isArray(handoff?.externalIntegrations) ? handoff.externalIntegrations : [];
  const integrationsSafe = integrations.length === WS31_EXTERNAL_INTEGRATIONS.length &&
    integrations.every(entry =>
      isPlainObject(entry) &&
      entry.consentRequired === true &&
      entry.invokedByThisHandoff === false &&
      entry.providerCalls === false &&
      entry.externalSend === false &&
      entry.liveVerified === false);
  const blockers = Array.isArray(handoff?.productionReadiness?.blockers)
    ? handoff.productionReadiness.blockers
    : [];
  const blockersSafe = handoff?.productionReadiness?.productionReady === false &&
    blockers.length === WS31_PRODUCTION_BLOCKERS.length &&
    blockers.some(blocker => blocker?.code === 'owner_acceptance_missing');
  const proposalsSafe = handoff?.pilotProposal?.startsAutomatically === false &&
    handoff?.pilotProposal?.started === false &&
    handoff?.independentAcceptanceProposal?.startsAutomatically === false &&
    handoff?.independentAcceptanceProposal?.started === false &&
    handoff?.independentAcceptanceProposal?.requiresSeparateReleaseIssue === true &&
    handoff?.independentAcceptanceProposal?.ownerPilotDoesNotCount === true;
  const scopeSafe = handoff?.scope?.productionWired === false &&
    handoff?.scope?.productionSideEffects === false &&
    handoff?.scope?.deploymentImplemented === false &&
    handoff?.scope?.publicationImplemented === false &&
    handoff?.scope?.providerCalls === false &&
    handoff?.scope?.releaseMatrixChanged === false &&
    handoff?.scope?.ownerAcceptanceRecorded === false &&
    handoff?.scope?.pilotStarted === false;
  const flagsSafe = handoff?.productionReady === false &&
    handoff?.productionWired === false &&
    handoff?.deployment === false &&
    handoff?.publication === false &&
    handoff?.providerCalls === false &&
    handoff?.releaseMatrixChanged === false &&
    handoff?.ownerAcceptanceRecorded === false &&
    handoff?.selfApproved === false;
  const ok = matrixPinned && liveMatrixMatch && integrationsSafe && blockersSafe &&
    proposalsSafe && scopeSafe && flagsSafe;
  return checkRow('no-production-spend-oauth-or-release-matrix-effects', ok, {
    matrixPinned,
    liveMatrixMatch,
    integrationsSafe,
    blockersSafe,
    proposalsSafe,
    scopeSafe,
    flagsSafe,
    releaseMatrixSha256: matrix?.sha256 ?? null
  });
}

function reviewLiveWs23(handoff) {
  const rollback = evaluateRollbackPlan(WS23_ROLLBACK_PLAN);
  const posture = evaluateNativeAdapterPosture();
  const contracts = handoff?.registry?.contracts;
  const handoffContractsSafe = contracts?.nativeAdapterDefault?.enabled === false &&
    contracts?.nativeAdapterDefault?.allowImportedZipConversion === false &&
    contracts?.nativeAdapterDefault?.importedZip === 'separate-unchanged' &&
    contracts?.contactDefault?.enabled === false &&
    contracts?.optionalAiPolicy?.manualWorksWithoutAi === true &&
    contracts?.optionalAiPolicy?.optional === true &&
    contracts?.recordedM4?.ownerApprovalRecorded === false;
  const ok = rollback.ok === true &&
    posture.ok === true &&
    posture.defaultStatus === 'disabled' &&
    posture.optInStatus === 'enabled-opt-in' &&
    posture.importedZipStatus === 'refused' &&
    posture.productionWired === false &&
    posture.importedZipSeparate === true &&
    handoffContractsSafe;
  return checkRow('live-ws23-rollback-and-adapter-posture', ok, {
    ws23RollbackOk: rollback.ok === true,
    ws23AdapterOk: posture.ok === true,
    defaultStatus: posture.defaultStatus,
    optInStatus: posture.optInStatus,
    importedZipStatus: posture.importedZipStatus,
    productionWired: posture.productionWired,
    importedZipSeparate: posture.importedZipSeparate,
    handoffContractsSafe
  });
}

export function buildRollbackReview(handoff, options = {}) {
  const liveReleaseMatrix = options.liveReleaseMatrix ?? null;
  const checks = [
    reviewFeatureFlags(handoff),
    reviewWs31Procedure(handoff),
    reviewOwnBoundary(),
    reviewNoProductionEffects(handoff, liveReleaseMatrix),
    reviewLiveWs23(handoff)
  ];
  const ids = checks.map(entry => entry.id);
  const ok = checks.every(entry => entry.ok) &&
    ids.length === WS32_ROLLBACK_CHECK_IDS.length &&
    WS32_ROLLBACK_CHECK_IDS.every(id => ids.includes(id));
  const ws32Rollback = {
    schema: WS32_ROLLBACK_PLAN.schema,
    version: WS32_ROLLBACK_PLAN.version,
    productionRollbackRequired: WS32_ROLLBACK_PLAN.productionRollbackRequired,
    dataRollbackRequired: WS32_ROLLBACK_PLAN.dataRollbackRequired,
    providerCleanupRequired: WS32_ROLLBACK_PLAN.providerCleanupRequired,
    releaseMatrixTouched: WS32_ROLLBACK_PLAN.releaseMatrixTouched,
    autoPromotionRequired: WS32_ROLLBACK_PLAN.autoPromotionRequired,
    preservesExistingBoundaries: WS32_ROLLBACK_PLAN.preservesExistingBoundaries,
    removesOnlyOwnedPaths: WS32_ROLLBACK_PLAN.removesOnlyOwnedPaths,
    steps: WS32_ROLLBACK_PLAN.steps.map(step => ({
      order: step.order,
      id: step.id,
      action: step.action,
      paths: [...step.paths],
      verification: step.verification,
      destroysData: step.destroysData
    })),
    verificationCommands: [...WS32_ROLLBACK_PLAN.verificationCommands]
  };
  const data = {
    ws31FeatureFlags: WS31_FEATURE_FLAGS.map(flag => ({
      id: flag.id,
      defaultState: flag.defaultState,
      enabledByHandoff: flag.enabledByHandoff,
      ownerControlled: flag.ownerControlled,
      requiresOptIn: flag.requiresOptIn
    })),
    ws31RollbackStepIds: WS31_ROLLBACK_PROCEDURE.steps.map(step => step.id),
    ws32Rollback,
    liveReleaseMatrix: liveReleaseMatrix
      ? { sha256: liveReleaseMatrix.sha256, bytes: liveReleaseMatrix.bytes }
      : null
  };
  const rollbackDigest = sha256Hex(canonicalJson({ data, checks }));
  return freezeDeep({
    schema: WS32_ROLLBACK_REVIEW_SCHEMA,
    version: WS32_ROLLBACK_REVIEW_VERSION,
    ok,
    rollbackConfirmed: ok,
    rollbackDigest,
    ...data,
    checks,
    summary: {
      checkCount: checks.length,
      passed: checks.filter(entry => entry.ok).length,
      failed: checks.filter(entry => !entry.ok).length,
      ok
    }
  });
}
