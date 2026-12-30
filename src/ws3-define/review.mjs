// WS3-DEFINE owner review gate and plan digest (hub #313, work thread #318).
//
// Pure contract helpers: build the deterministic plan descriptor/digest for
// owner review and verify owner records against fresh evidence. Verification
// accepts no provider, export or mutation callback and writes nothing.

import { canonicalJson, sha256Hex } from '../ws2-define/index.mjs';
import {
  CONTRACT_VERSION,
  CONTRACT_DATE,
  HUB_ISSUE,
  WORK_THREAD,
  STATUS,
  SCOPE,
  PROJECT_BOUNDARIES,
  CI_GATE_COMMANDS,
  CI_GATE_POLICY,
  MODULE_FIXTURE_FORMAT,
  PACKAGE_SCOPES,
  OWNER_REVIEW_CONTRACT,
  SAFETY_CONTRACT,
  REVIEW_CHECKLIST
} from './contract.mjs';
import { PROP_TYPES, MODULE_PROP_SCHEMAS } from './props.mjs';
import {
  DESIGN_MANIFEST,
  DESIGN_MANIFEST_SCHEMA,
  DESIGN_MANIFEST_VERSION,
  designManifestDigest
} from './manifest.mjs';
import { SHELL_SLOTS, SHELL_SLOTS_SCHEMA, SHELL_SLOTS_VERSION } from './shell-slots.mjs';
import { ASSET_RIGHTS_CONTRACT } from './assets.mjs';
import {
  RENDER_CONTRACT,
  EXPORT_CONTRACT
} from './render-contract.mjs';
import { validateSafeText, validateNoSecrets } from './safety.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

export const PLAN_DESCRIPTOR_SCHEMA = 'launch-and-own/ws3-plan';
export const PLAN_DESCRIPTOR_VERSION = 1;

export function buildPlanDescriptor() {
  return Object.freeze({
    schema: PLAN_DESCRIPTOR_SCHEMA,
    version: PLAN_DESCRIPTOR_VERSION,
    contract: Object.freeze({
      version: CONTRACT_VERSION,
      date: CONTRACT_DATE,
      status: STATUS,
      hub: HUB_ISSUE,
      thread: WORK_THREAD
    }),
    scope: SCOPE,
    projectBoundaries: PROJECT_BOUNDARIES,
    reviewChecklist: REVIEW_CHECKLIST,
    propTypes: PROP_TYPES,
    propSchemas: MODULE_PROP_SCHEMAS,
    moduleFixtureFormat: MODULE_FIXTURE_FORMAT,
    designManifest: Object.freeze({
      schema: DESIGN_MANIFEST_SCHEMA,
      version: DESIGN_MANIFEST_VERSION,
      manifest: DESIGN_MANIFEST,
      digest: designManifestDigest(DESIGN_MANIFEST)
    }),
    shellSlots: Object.freeze({
      schema: SHELL_SLOTS_SCHEMA,
      version: SHELL_SLOTS_VERSION,
      contract: SHELL_SLOTS
    }),
    safetyContract: SAFETY_CONTRACT,
    assetContract: ASSET_RIGHTS_CONTRACT,
    renderContract: RENDER_CONTRACT,
    exportContract: EXPORT_CONTRACT,
    ciGateCommands: CI_GATE_COMMANDS,
    ciGatePolicy: CI_GATE_POLICY,
    packageScopes: PACKAGE_SCOPES,
    ownerReviewContract: OWNER_REVIEW_CONTRACT
  });
}

export function computePlanDigest() {
  return sha256Hex(canonicalJson(buildPlanDescriptor()));
}

export function computeContractDigests() {
  const digestOf = value => sha256Hex(canonicalJson(value));
  const descriptor = buildPlanDescriptor();
  return Object.freeze({
    planDigest: digestOf(descriptor),
    propSchemasDigest: digestOf(MODULE_PROP_SCHEMAS),
    manifestDigest: designManifestDigest(DESIGN_MANIFEST),
    fixtureFormatDigest: digestOf(MODULE_FIXTURE_FORMAT),
    shellSlotsDigest: digestOf(SHELL_SLOTS),
    safetyDigest: digestOf(SAFETY_CONTRACT),
    assetDigest: digestOf(ASSET_RIGHTS_CONTRACT),
    renderContractDigest: digestOf(RENDER_CONTRACT),
    exportContractDigest: digestOf(EXPORT_CONTRACT),
    ciGatesDigest: digestOf(CI_GATE_COMMANDS),
    packageScopesDigest: digestOf(PACKAGE_SCOPES)
  });
}

export function verifyOwnerReview(record, { expectedPlanDigest = computePlanDigest(), expectedArtifacts } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return Object.freeze({
      ok: false,
      status: 'refused',
      errors: Object.freeze([error('invalid_owner_review', '', 'Owner review record must be an object')])
    });
  }
  const requiredFields = OWNER_REVIEW_CONTRACT.requiredRecordFields;
  for (const key of Object.keys(record)) {
    if (!requiredFields.includes(key)) push('unknown_review_field', key, 'Unknown owner review field: ' + key);
  }
  for (const key of requiredFields) {
    if (!Object.hasOwn(record, key)) push('missing_review_field', key, 'Owner review is missing field: ' + key);
  }
  for (const [field, maxChars] of [['reviewer', 120], ['role', 120], ['notes', 1000]]) {
    if (record[field] === undefined) continue;
    const checked = validateSafeText(record[field], {
      path: field,
      allowEmpty: false,
      minChars: 1,
      maxChars
    });
    for (const item of checked.errors) errors.push(item);
  }
  if (record.recordedAt !== undefined &&
    (typeof record.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.recordedAt))) {
    push('invalid_review_date', 'recordedAt', 'Owner review date must be YYYY-MM-DD');
  }
  if (record.decision !== undefined) {
    if (!OWNER_REVIEW_CONTRACT.decisions.includes(record.decision)) {
      push('invalid_review_decision', 'decision', 'Unsupported owner decision');
    } else if (record.decision !== 'approved') {
      push('owner_not_approved', 'decision', 'Owner decision is not approved: ' + record.decision);
    }
  }
  if (record.planDigest !== undefined) {
    if (typeof record.planDigest !== 'string' || !/^[a-f0-9]{64}$/.test(record.planDigest)) {
      push('invalid_plan_digest', 'planDigest', 'Plan digest must be 64 lowercase hex characters');
    } else if (record.planDigest !== expectedPlanDigest) {
      push('stale_or_substituted_plan_digest', 'planDigest', 'Plan digest does not match the current contract plan');
    }
  }
  const requiredArtifacts = OWNER_REVIEW_CONTRACT.reviewArtifacts;
  if (record.artifacts !== undefined) {
    if (!Array.isArray(record.artifacts)) {
      push('invalid_review_artifacts', 'artifacts', 'Owner review artifacts must be an array');
    } else {
      if (record.artifacts.length !== requiredArtifacts.length) {
        push('review_artifact_count_mismatch', 'artifacts', 'Owner review must cover exactly ' + requiredArtifacts.length + ' artifacts');
      }
      const expectedById = Object.fromEntries(requiredArtifacts.map(entry => [entry.id, entry.path]));
      const seen = new Set();
      record.artifacts.forEach((entry, index) => {
        const path = 'artifacts[' + index + ']';
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          push('invalid_review_artifact', path, 'Review artifact must be an object');
          return;
        }
        for (const key of Object.keys(entry)) {
          if (!OWNER_REVIEW_CONTRACT.artifactRecordFields.includes(key)) {
            push('unknown_review_artifact_field', path + '.' + key, 'Unknown review artifact field: ' + key);
          }
        }
        for (const key of OWNER_REVIEW_CONTRACT.artifactRecordFields) {
          if (!Object.hasOwn(entry, key)) push('missing_review_artifact_field', path + '.' + key, 'Missing review artifact field');
        }
        if (entry.id !== undefined) {
          if (!Object.hasOwn(expectedById, entry.id)) {
            push('unknown_review_artifact', path + '.id', 'Unknown review artifact id: ' + String(entry.id));
          } else if (entry.path !== expectedById[entry.id]) {
            push('review_artifact_path_mismatch', path + '.path', 'Review artifact path must match contract');
          }
          if (seen.has(entry.id)) push('duplicate_review_artifact', path + '.id', 'Duplicate review artifact id: ' + entry.id);
          seen.add(entry.id);
        }
        if (entry.digest !== undefined && (typeof entry.digest !== 'string' || !/^[a-f0-9]{64}$/.test(entry.digest))) {
          push('invalid_artifact_digest', path + '.digest', 'Artifact digest must be 64 lowercase hex characters');
        }
        if (expectedArtifacts && entry.id !== undefined && Object.hasOwn(expectedArtifacts, entry.id)) {
          if (entry.digest !== expectedArtifacts[entry.id]) {
            push('stale_or_substituted_artifact_digest', path + '.digest', 'Artifact digest is stale or substituted for ' + entry.id);
          }
        }
      });
      for (const required of requiredArtifacts) {
        if (!seen.has(required.id)) push('missing_review_artifact', 'artifacts', 'Owner review is missing artifact ' + required.id);
      }
      if (expectedArtifacts) {
        for (const required of requiredArtifacts) {
          if (!Object.hasOwn(expectedArtifacts, required.id)) {
            push('missing_expected_artifact_digest', 'expectedArtifacts', 'Expected artifact digest missing for ' + required.id);
          }
        }
      }
    }
  }
  for (const finding of validateNoSecrets(record, { path: 'ownerReview' }).errors) errors.push(finding);
  return Object.freeze({
    ok: errors.length === 0,
    status: errors.length === 0 ? 'approved-plan-verified' : 'refused',
    planDigest: expectedPlanDigest,
    errors: Object.freeze(errors)
  });
}
