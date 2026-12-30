import { verifyOwnerAcceptance } from '../ws10-independent/index.mjs';
// WS11 scoped M3 plan and owner approval gate (hub #313).
//
// Pure ESM. Builds the deterministic scoped plan from the live M2 baseline and
// convention reports, binds it with a canonical SHA-256 planDigest, and keeps
// the plan at pending-owner-approval. A separate owner approval record must
// approve the exact plan digest. Verification accepts no callback, writes
// nothing and refuses stale, substituted, non-approved or callback-bearing
// records.

import {
  canonicalJson,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  validateNoSecrets,
  validateSafeText
} from '../../../../src/ws3-define/index.mjs';
import {
  WS11_APPEARANCE_DIRECTION,
  WS11_APPROVAL_NOTICE,
  WS11_CONVENTIONS,
  WS11_HUB_ISSUE,
  WS11_OWNED_GLOBS,
  WS11_OWNER_APPROVAL_CONTRACT,
  WS11_OWNER_APPROVAL_SCHEMA,
  WS11_OWNER_APPROVAL_VERSION,
  WS11_PLAN_NOTICE,
  WS11_PLAN_SCHEMA,
  WS11_PLAN_SCOPE,
  WS11_PLAN_STATUS,
  WS11_PLAN_VERSION,
  WS11_REPOSITORY,
  WS11_RECORD_DATE,
  WS11_STREAM_PATHS
} from './contract.mjs';
import {
  buildM2BaselineReport,
  computeBaselineDigest
} from './baseline.mjs';
import {
  collectM2ConventionObservations,
  confirmM2Conventions
} from './conventions.mjs';
import {
  buildCatalogCompletionMatrix,
  buildStreamPlan,
  validateCatalogCompletionMatrix,
  validateStreamPathAssignments
} from './variants.mjs';

const HEX64 = /^[a-f0-9]{64}$/;
const PLAN_FIELDS = Object.freeze([
  'schema',
  'version',
  'notice',
  'status',
  'scope',
  'repository',
  'hubIssue',
  'date',
  'canSelfApprove',
  'baseline',
  'conventions',
  'appearanceDirection',
  'catalog',
  'streams',
  'pathAssignments',
  'ownerApproval',
  'evidence',
  'planDigest'
]);

const APPROVAL_FIELDS = WS11_OWNER_APPROVAL_CONTRACT.requiredRecordFields;

function error(code, path, message) {
  return Object.freeze({ code, path: path ?? '', message });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export class Ws11PlanError extends Error {
  constructor(code, message, errors = []) {
    super(message);
    this.name = 'Ws11PlanError';
    this.code = code;
    this.errors = Object.freeze([...errors]);
  }
}

function unsafeMembers(value, path = '', seen = new WeakSet(), found = []) {
  if (value === null || typeof value !== 'object') return found;
  if (seen.has(value)) return found;
  seen.add(value);
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== 'string') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) continue;
    const childPath = path ? path + '.' + key : key;
    if (typeof descriptor.get === 'function' || typeof descriptor.set === 'function' ||
      typeof descriptor.value === 'function') {
      found.push(childPath);
      continue;
    }
    if (descriptor.value && typeof descriptor.value === 'object') {
      unsafeMembers(descriptor.value, childPath, seen, found);
    }
  }
  return found;
}

export function computePlanDigest(plan) {
  if (!isPlainObject(plan)) throw new TypeError('Plan must be an object to compute digest');
  const { planDigest: ignored, ...withoutDigest } = plan;
  return sha256Hex(canonicalJson(withoutDigest));
}

// The caller supplies independent WS10 pins. Only the verified identifiers
// enter the plan. Approval must recheck the original evidence.
function verifyM2(m2) {
  if (!m2) return null;
  if (unsafeMembers(m2, 'm2').length) return null;
  const { proof, record, expectedCommit, expectedProofDigest } = m2;
  if (typeof expectedCommit !== 'string' || !/^[a-f0-9]{40}$/.test(expectedCommit) ||
      typeof expectedProofDigest !== 'string' || !HEX64.test(expectedProofDigest)) return null;
  const result = verifyOwnerAcceptance(record, { proof, expectedCommit, expectedProofDigest });
  return result.ok ? { commit: result.commit, proofDigest: result.proofDigest } : null;
}

export function buildScopedPlan({
  repositoryEvidence = null,
  snapshot,
  observations,
  m2,
  baselineReport,
  conventionsReport
} = {}) {
  const baseline = baselineReport ?? buildM2BaselineReport(snapshot ? { snapshot } : {});
  const conventions = conventionsReport ?? confirmM2Conventions(
    observations ?? collectM2ConventionObservations(),
    repositoryEvidence
  );
  const pathValidation = validateStreamPathAssignments();
  if (!baseline.ok) {
    throw new Ws11PlanError('baseline_not_confirmed', 'Cannot build WS11 scoped plan from an unconfirmed M2 baseline', baseline.errors);
  }
  if (!conventions.ok) {
    throw new Ws11PlanError('conventions_not_confirmed', 'Cannot build WS11 scoped plan from unconfirmed conventions', conventions.errors);
  }
  if (!pathValidation.ok) {
    throw new Ws11PlanError('overlapping_stream_paths', 'Cannot build WS11 scoped plan with overlapping stream paths', pathValidation.errors);
  }
  const catalog = buildCatalogCompletionMatrix({ foundationVariants: baseline.foundationVariants });
  const streams = buildStreamPlan();
  const baselineDigest = computeBaselineDigest(baseline);
  const conventionsDigest = sha256Hex(canonicalJson(conventions));
  const acceptance = verifyM2(m2);
  const planWithoutDigest = {
    schema: WS11_PLAN_SCHEMA,
    version: WS11_PLAN_VERSION,
    notice: WS11_PLAN_NOTICE,
    status: acceptance ? 'pending-owner-approval' : WS11_PLAN_STATUS,
    scope: WS11_PLAN_SCOPE,
    repository: WS11_REPOSITORY,
    hubIssue: WS11_HUB_ISSUE,
    date: WS11_RECORD_DATE,
    canSelfApprove: false,
    baseline: {
      report: baseline,
      digest: baselineDigest,
      acceptedVersions: baseline.acceptedVersions,
      foundationVariants: baseline.foundationVariants,
      summary: baseline.summary
    },
    conventions: {
      contract: WS11_CONVENTIONS,
      report: conventions,
      digest: conventionsDigest
    },
    appearanceDirection: WS11_APPEARANCE_DIRECTION,
    catalog,
    streams,
    pathAssignments: {
      ownedGlobs: WS11_OWNED_GLOBS,
      streamPaths: WS11_STREAM_PATHS,
      validation: pathValidation
    },
    ownerApproval: WS11_OWNER_APPROVAL_CONTRACT,
    evidence: {
      repository: repositoryEvidence,
      m2: acceptance
    }
  };
  const plan = {
    ...planWithoutDigest,
    planDigest: sha256Hex(canonicalJson(planWithoutDigest))
  };
  const validation = validateScopedPlan(plan);
  if (!validation.ok) {
    throw new Ws11PlanError('invalid_scoped_plan', 'Built WS11 scoped plan failed validation', validation.errors);
  }
  return Object.freeze(plan);
}

export function validateScopedPlan(plan, {
  expectedPlanDigest = null,
  expectedBaselineDigest = null
} = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!isPlainObject(plan)) {
    return Object.freeze({
      ok: false,
      status: 'refused',
      scope: null,
      planDigest: null,
      computedDigest: null,
      errors: Object.freeze([error('invalid_scoped_plan', '', 'Scoped plan must be an object')])
    });
  }
  const unsafe = unsafeMembers(plan);
  if (unsafe.length > 0) {
    return Object.freeze({
      ok: false,
      status: 'refused',
      scope: null,
      planDigest: null,
      computedDigest: null,
      errors: Object.freeze(unsafe.map(path => error(
        'callback_not_allowed',
        path,
        'Plan verification accepts no function or accessor callback'
      )))
    });
  }
  for (const key of Object.keys(plan)) {
    if (!PLAN_FIELDS.includes(key)) push('unknown_plan_field', key, 'Unknown scoped plan field: ' + key);
  }
  for (const key of PLAN_FIELDS) {
    if (!Object.hasOwn(plan, key)) push('missing_plan_field', key, 'Scoped plan is missing field: ' + key);
  }
  if (plan.schema !== undefined && plan.schema !== WS11_PLAN_SCHEMA) {
    push('invalid_plan_schema', 'schema', 'Plan schema must be ' + WS11_PLAN_SCHEMA);
  }
  if (plan.version !== undefined && plan.version !== WS11_PLAN_VERSION) {
    push('invalid_plan_version', 'version', 'Plan version must be ' + WS11_PLAN_VERSION);
  }
  if (plan.notice !== undefined && plan.notice !== WS11_PLAN_NOTICE) {
    push('invalid_plan_notice', 'notice', 'Plan notice must state the pending owner approval contract');
  }
  if (plan.status !== undefined && plan.status !== (plan.evidence?.m2 ? 'pending-owner-approval' : WS11_PLAN_STATUS)) {
    push('invalid_plan_status', 'status', 'Plan status must match the M2 prerequisite');
  }
  if (plan.scope !== undefined && plan.scope !== WS11_PLAN_SCOPE) {
    push('invalid_plan_scope', 'scope', 'Plan scope must be ' + WS11_PLAN_SCOPE);
  }
  if (plan.repository !== undefined && plan.repository !== WS11_REPOSITORY) {
    push('invalid_plan_repository', 'repository', 'Plan repository mismatch');
  }
  if (plan.hubIssue !== undefined && plan.hubIssue !== WS11_HUB_ISSUE) {
    push('invalid_plan_hub', 'hubIssue', 'Plan hub issue mismatch');
  }
  if (plan.date !== undefined && plan.date !== WS11_RECORD_DATE) {
    push('invalid_plan_date', 'date', 'Plan date mismatch');
  }
  if (plan.canSelfApprove !== undefined && plan.canSelfApprove !== false) {
    push('self_approval_forbidden', 'canSelfApprove', 'Scoped plan cannot self-approve');
  }
  if (plan.baseline !== undefined) {
    if (!isPlainObject(plan.baseline) || !isPlainObject(plan.baseline.report) ||
      plan.baseline.report.ok !== true || plan.baseline.report.status !== 'baseline-confirmed') {
      push('invalid_baseline', 'baseline', 'Plan requires a confirmed baseline report');
    } else {
      const computedBaseline = computeBaselineDigest(plan.baseline.report);
      if (computedBaseline !== plan.baseline.digest) {
        push('stale_or_substituted_baseline_digest', 'baseline.digest', 'Baseline digest does not match the canonical baseline report');
      }
      if (typeof expectedBaselineDigest === 'string' && plan.baseline.digest !== expectedBaselineDigest) {
        push('stale_or_substituted_baseline', 'baseline.digest', 'Baseline digest does not match the expected current baseline');
      }
    }
  }
  if (plan.conventions !== undefined) {
    if (!isPlainObject(plan.conventions) || !isPlainObject(plan.conventions.report) ||
      plan.conventions.report.ok !== true || plan.conventions.report.status !== 'conventions-confirmed') {
      push('invalid_conventions', 'conventions', 'Plan requires confirmed conventions');
    } else {
      const computedConventions = sha256Hex(canonicalJson(plan.conventions.report));
      if (computedConventions !== plan.conventions.digest) {
        push('stale_or_substituted_conventions_digest', 'conventions.digest', 'Conventions digest does not match the canonical conventions report');
      }
    }
  }
  if (plan.catalog !== undefined) {
    const catalogValidation = validateCatalogCompletionMatrix(plan.catalog);
    for (const entry of catalogValidation.errors) {
      push(entry.code, 'catalog.' + entry.path, entry.message);
    }
  }
  const assignments = {
    ownedGlobs: WS11_OWNED_GLOBS,
    streamPaths: WS11_STREAM_PATHS,
    validation: validateStreamPathAssignments()
  };
  const current = buildM2BaselineReport();
  const { foundationVariants } = current;
  if (!current.ok || plan.baseline?.digest !== computeBaselineDigest(current) ||
      canonicalJson(plan.baseline?.foundationVariants) !== canonicalJson(foundationVariants) ||
      canonicalJson(plan.baseline?.acceptedVersions) !== canonicalJson(current.acceptedVersions)) {
    push('stale_or_substituted_baseline', 'baseline', 'Baseline must match the observed M2 modules');
  }
  if (canonicalJson(plan.appearanceDirection) !== canonicalJson(WS11_APPEARANCE_DIRECTION)) {
    push('invalid_appearance_direction', 'appearanceDirection', 'Appearance must match the final M3 direction');
  }
  if (canonicalJson(plan.streams) !== canonicalJson(buildStreamPlan()) ||
      canonicalJson(plan.pathAssignments) !== canonicalJson(assignments) ||
      canonicalJson(plan.catalog) !== canonicalJson(buildCatalogCompletionMatrix({ foundationVariants }))) {
    push('invalid_stream_plan', 'streams', 'Streams, paths and catalog must match the canonical WS12–WS17 assignments');
  }
  if (plan.planDigest !== undefined) {
    if (typeof plan.planDigest !== 'string' || !HEX64.test(plan.planDigest)) {
      push('invalid_plan_digest', 'planDigest', 'Plan digest must be 64 lowercase hex characters');
    } else {
      const computed = computePlanDigest(plan);
      if (computed !== plan.planDigest) {
        push('stale_or_substituted_plan_digest', 'planDigest', 'Plan digest does not match the canonical plan bytes');
      }
      if (typeof expectedPlanDigest === 'string' && plan.planDigest !== expectedPlanDigest) {
        push('stale_or_substituted_plan_digest', 'planDigest', 'Plan digest does not match the expected reviewed plan');
      }
    }
  }
  for (const finding of validateNoSecrets(plan, { path: 'plan' }).errors) {
    push(finding.code || 'secret_detected', finding.path || 'plan', finding.message || 'Secret detected in plan');
  }
  let computedDigest = null;
  if (typeof plan.planDigest === 'string' && HEX64.test(plan.planDigest)) {
    try {
      computedDigest = computePlanDigest(plan);
    } catch {
      computedDigest = null;
    }
  }
  const ok = errors.length === 0;
  return Object.freeze({
    ok,
    status: ok ? 'plan-verified' : 'refused',
    scope: typeof plan.scope === 'string' ? plan.scope : null,
    planDigest: typeof plan.planDigest === 'string' ? plan.planDigest : null,
    computedDigest,
    errors: Object.freeze(errors)
  });
}

export function buildOwnerApprovalRequirements(plan) {
  const validation = validateScopedPlan(plan);
  return Object.freeze({
    required: true,
    status: validation.ok ? plan.status : 'plan-invalid',
    schema: WS11_OWNER_APPROVAL_SCHEMA,
    version: WS11_OWNER_APPROVAL_VERSION,
    notice: WS11_APPROVAL_NOTICE,
    scope: WS11_PLAN_SCOPE,
    planDigest: validation.planDigest,
    requiredRecordFields: WS11_OWNER_APPROVAL_CONTRACT.requiredRecordFields,
    decisions: WS11_OWNER_APPROVAL_CONTRACT.decisions,
    errors: validation.errors,
    note: 'Only the repository owner may record an approval for this exact scoped plan digest.'
  });
}

export function verifyOwnerApproval(record, {
  m2,
  plan,
  expectedPlanDigest = null,
  expectedBaselineDigest = null
} = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  const unsafeRecord = unsafeMembers(record, 'ownerApproval');
  const unsafePlan = plan === undefined ? [] : unsafeMembers(plan, 'plan');
  if (unsafeRecord.length > 0 || unsafePlan.length > 0) {
    return Object.freeze({
      ok: false,
      status: 'refused',
      scope: null,
      planDigest: null,
      errors: Object.freeze([
        ...unsafeRecord.map(path => error(
          'callback_not_allowed',
          path,
          'Owner approval verification accepts no function or accessor callback'
        )),
        ...unsafePlan.map(path => error(
          'callback_not_allowed',
          path,
          'Plan verification accepts no function or accessor callback'
        ))
      ])
    });
  }
  let planValidation;
  if (plan !== undefined) {
    planValidation = validateScopedPlan(plan, { expectedPlanDigest, expectedBaselineDigest });
    for (const entry of planValidation.errors) {
      push(entry.code, 'plan.' + entry.path, entry.message);
    }
  } else {
    planValidation = Object.freeze({
      ok: false,
      status: 'refused',
      errors: Object.freeze([error('missing_plan', 'plan', 'Scoped plan is required for owner approval verification')])
    });
    push('missing_plan', 'plan', 'Scoped plan is required for owner approval verification');
  }
  if (!isPlainObject(record)) {
    push('invalid_owner_approval', '', 'Owner approval record must be an object');
  } else {
    for (const key of Object.keys(record)) {
      if (!APPROVAL_FIELDS.includes(key)) push('unknown_approval_field', key, 'Unknown owner approval field: ' + key);
    }
    for (const key of APPROVAL_FIELDS) {
      if (!Object.hasOwn(record, key)) push('missing_approval_field', key, 'Owner approval is missing field: ' + key);
    }
    for (const [field, maxChars] of [['reviewer', 120], ['role', 120], ['notes', 1000]]) {
      if (record[field] === undefined) continue;
      if (typeof record[field] !== 'string') {
        push('invalid_approval_text', field, field + ' must be a string');
        continue;
      }
      const checked = validateSafeText(record[field], {
        path: field,
        allowEmpty: false,
        minChars: 1,
        maxChars
      });
      for (const entry of checked.errors) errors.push(entry);
    }
    if (record.schema !== undefined && record.schema !== WS11_OWNER_APPROVAL_SCHEMA) {
      push('invalid_approval_schema', 'schema', 'Owner approval schema must be ' + WS11_OWNER_APPROVAL_SCHEMA);
    }
    if (record.version !== undefined && record.version !== WS11_OWNER_APPROVAL_VERSION) {
      push('invalid_approval_version', 'version', 'Owner approval version must be ' + WS11_OWNER_APPROVAL_VERSION);
    }
    if (record.notice !== undefined && record.notice !== WS11_APPROVAL_NOTICE) {
      push('invalid_approval_notice', 'notice', 'Owner approval notice must stay the reviewed notice');
    }
    if (record.scope !== undefined && record.scope !== WS11_PLAN_SCOPE) {
      push('invalid_approval_scope', 'scope', 'Owner approval scope must be ' + WS11_PLAN_SCOPE);
    }
    if (record.recordedAt !== undefined &&
      (typeof record.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.recordedAt))) {
      push('invalid_approval_date', 'recordedAt', 'Owner approval date must be YYYY-MM-DD');
    }
    if (record.decision !== undefined) {
      if (!WS11_OWNER_APPROVAL_CONTRACT.decisions.includes(record.decision)) {
        push('invalid_approval_decision', 'decision', 'Unsupported owner approval decision');
      } else if (record.decision !== 'approved') {
        push('owner_not_approved', 'decision', 'Owner decision is not approved: ' + record.decision);
      }
    }
    if (record.planDigest !== undefined) {
      if (typeof record.planDigest !== 'string' || !HEX64.test(record.planDigest)) {
        push('invalid_approval_plan_digest', 'planDigest', 'Owner approval planDigest must be 64 lowercase hex characters');
      } else {
        if (typeof plan?.planDigest === 'string' && record.planDigest !== plan.planDigest) {
          push('plan_digest_mismatch', 'planDigest', 'Owner approval planDigest does not match the reviewed plan');
        }
        if (typeof expectedPlanDigest === 'string' && record.planDigest !== expectedPlanDigest) {
          push('stale_or_substituted_plan_digest', 'planDigest', 'Owner approval planDigest does not match the expected exact plan');
        }
      }
    }
    for (const finding of validateNoSecrets(record, { path: 'ownerApproval' }).errors) {
      push(finding.code || 'secret_detected', finding.path || 'ownerApproval', finding.message || 'Secret detected in owner approval');
    }
  }
  if (planValidation.ok) {
    const acceptance = verifyM2(m2);
    if (!acceptance || canonicalJson(acceptance) !== canonicalJson(plan.evidence?.m2)) {
      push('m2_acceptance_required', 'plan.evidence.m2', 'Verify WS10 owner acceptance for the exact reviewed commit and proof digest before M3 approval');
    }
  }
  const ok = errors.length === 0 && planValidation.ok;
  return Object.freeze({
    ok,
    status: ok ? 'owner-approved' : 'refused',
    scope: WS11_PLAN_SCOPE,
    planDigest: typeof plan?.planDigest === 'string' ? plan.planDigest : null,
    errors: Object.freeze(errors)
  });
}
