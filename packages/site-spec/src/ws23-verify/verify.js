// WS23 verification engine: exact M0-M4 contract versions, M2/M4 acceptance
// evidence, recorded existing boundaries, opt-in adapter posture, allowed
// paths and rollback plan. Pure ESM: no Node built-ins, DOM globals, network
// calls, dynamic imports or callback invocation.

import {
  WS23_ACCEPTANCE_DOCS,
  WS23_ADAPTER_RESOLUTION_SCHEMA,
  WS23_BOUNDARIES,
  WS23_BOUNDARY_DIGESTS,
  WS23_BOUNDARY_IDS,
  WS23_BOUNDARY_MAP_SCHEMA,
  WS23_BOUNDARY_MAP_VERSION,
  WS23_CONTRACT_VERSIONS,
  WS23_CONTRACT_VERSION_REPORT_SCHEMA,
  WS23_CONTRACT_VERSION_REPORT_VERSION,
  WS23_M2_ACCEPTANCE_POLICY,
  WS23_M2_ACCEPTANCE_SCHEMA,
  WS23_M2_ACCEPTANCE_VERSION,
  WS23_M4_ACCEPTED_BASELINE,
  WS23_M4_ACTIVE_BASELINE,
  WS23_M4_APPROVAL_BASELINES,
  WS23_M4_ACCEPTANCE_POLICY,
  WS23_M4_ACCEPTANCE_SCHEMA,
  WS23_M4_ACCEPTANCE_VERSION,
  WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
  WS23_NOTICE,
  WS23_PRODUCTION_ISOLATION,
  WS23_ROLLBACK_PLAN,
  WS23_ROLLBACK_SCHEMA,
  WS23_ROLLBACK_VALIDATION_SCHEMA,
  WS23_ROLLBACK_VALIDATION_VERSION,
  WS23_ROLLBACK_VERSION,
  WS23_SCHEMA,
  WS23_VALIDATION_SCHEMA,
  WS23_VALIDATION_VERSION,
  WS23_VERIFICATION_SCHEMA,
  WS23_VERIFICATION_VERSION,
  WS23_VERSION,
  WS23_WIRING_PATCH
} from './contract.js';
import {
  canonicalJson,
  checkOptions,
  containsFunction,
  digestText,
  finalizeValidation,
  freezeDeep,
  isPlainObject,
  makeError
} from './shared.js';
import {
  WS23_LIVE_CONTRACT_MODULES,
  ws10,
  ws20,
  ws21,
  ws22
} from './repository.js';
import {
  resolveNativeSiteSpecAdapter,
  validateNativeSiteSpecAdapterConfig
} from './adapter.js';

// Internal memoization for the expensive live WS22 recomposition. Keyed by
// the exact snapshot and performance-report object identities; any new or
// tampered evidence object recomputes from scratch.
const LIVE_REVIEW_CACHE = new WeakMap();

function cachedLiveReview(snapshot, performanceReport) {
  const cached = LIVE_REVIEW_CACHE.get(snapshot);
  if (cached && cached.performanceReport === performanceReport) return cached.review;
  const review = ws22.buildWs22Review({ snapshot, performanceReport });
  LIVE_REVIEW_CACHE.set(snapshot, { performanceReport, review });
  return review;
}

function errorsFromValidation(validation, prefix = '') {
  const list = Array.isArray(validation?.errors) ? validation.errors : [];
  return list.map(entry => makeError({
    code: entry?.code || 'validation_error',
    path: prefix && entry?.path ? prefix + '.' + entry.path : (entry?.path ?? ''),
    message: entry?.message || 'Validation failed'
  }));
}

export function computeWs23VerificationDigest(report) {
  const copy = { ...report };
  delete copy.verificationDigest;
  return digestText(canonicalJson(copy));
}

export function evaluateContractVersions(liveModules = WS23_LIVE_CONTRACT_MODULES) {
  const errors = [];
  let checkedConstants = 0;
  const streams = [];
  for (const entry of WS23_CONTRACT_VERSIONS) {
    const live = isPlainObject(liveModules) ? liveModules[entry.repositoryKey] : null;
    let streamOk = true;
    let constantCount = 0;
    if (!live || typeof live !== 'object') {
      errors.push(makeError({
        code: 'contract_module_missing',
        path: entry.module,
        message: 'Live module for ' + entry.stream + ' is unavailable: ' + entry.repositoryKey
      }));
      streamOk = false;
    } else {
      for (const [name, expected] of Object.entries(entry.expected)) {
        constantCount += 1;
        checkedConstants += 1;
        if (!Object.hasOwn(live, name)) {
          errors.push(makeError({
            code: 'contract_export_missing',
            path: entry.module + ':' + name,
            message: entry.stream + ' must export ' + name
          }));
          streamOk = false;
          continue;
        }
        const actual = live[name];
        if (typeof actual === 'function' || canonicalJson(actual) !== canonicalJson(expected)) {
          errors.push(makeError({
            code: 'contract_version_mismatch',
            path: entry.module + ':' + name,
            message: entry.stream + ' ' + name + ' does not match the pinned contract value'
          }));
          streamOk = false;
        }
      }
    }
    streams.push(freezeDeep({
      stream: entry.stream,
      module: entry.module,
      ok: streamOk,
      expectedConstants: constantCount
    }));
  }
  return freezeDeep({
    schema: WS23_CONTRACT_VERSION_REPORT_SCHEMA,
    version: WS23_CONTRACT_VERSION_REPORT_VERSION,
    ok: errors.length === 0,
    checkedStreams: streams.length,
    checkedConstants,
    streams,
    errors
  });
}

function hasForbiddenToken(text, tokens) {
  const source = String(text ?? '').toLowerCase();
  return tokens.filter(token => source.includes(String(token).toLowerCase()));
}

export function evaluateBoundaryMap(snapshot) {
  const errors = [];
  const boundaries = [];
  const files = isPlainObject(snapshot?.files) ? snapshot.files : null;
  if (!files) {
    errors.push(makeError({ code: 'missing_boundary_snapshot', path: 'files', message: 'Boundary snapshot files are required' }));
  }
  const seenBoundaryFiles = new Set();
  for (const boundary of WS23_BOUNDARIES) {
    let boundaryOk = true;
    const fileSummaries = [];
    for (const file of boundary.files) {
      seenBoundaryFiles.add(file.path);
      const expectedDigest = WS23_BOUNDARY_DIGESTS[file.path];
      const record = files ? files[file.path] : null;
      let fileOk = true;
      if (typeof expectedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedDigest)) {
        errors.push(makeError({
          code: 'boundary_digest_not_recorded',
          path: file.path,
          message: 'Boundary file has no recorded baseline digest'
        }));
        fileOk = false;
      }
      if (!record || record.exists !== true) {
        errors.push(makeError({
          code: 'boundary_file_missing',
          path: file.path,
          message: boundary.id + ' requires existing boundary file ' + file.path
        }));
        fileOk = false;
      } else {
        if (record.sha256 !== expectedDigest) {
          errors.push(makeError({
            code: 'boundary_file_changed',
            path: file.path,
            message: boundary.id + ' boundary file changed from its recorded baseline digest'
          }));
          fileOk = false;
        }
        const text = typeof record.text === 'string' ? record.text : '';
        for (const marker of file.markers) {
          if (!text.includes(marker)) {
            errors.push(makeError({
              code: 'boundary_marker_missing',
              path: file.path,
              message: boundary.id + ' boundary marker missing: ' + marker.slice(0, 100)
            }));
            fileOk = false;
          }
        }
      }
      if (!fileOk) boundaryOk = false;
      fileSummaries.push(freezeDeep({
        path: file.path,
        ok: fileOk,
        sha256: record?.sha256 ?? null
      }));
    }
    if (boundary.id === 'native-site-spec-adapter' && boundary.files.length !== 0) {
      errors.push(makeError({
        code: 'native_adapter_boundary_not_separate',
        path: 'boundaries.native-site-spec-adapter',
        message: 'Native adapter boundary must not claim existing files as its own'
      }));
      boundaryOk = false;
    }
    boundaries.push(freezeDeep({
      id: boundary.id,
      title: boundary.title,
      status: boundary.status,
      ok: boundaryOk,
      files: fileSummaries
    }));
  }
  for (const path of Object.keys(WS23_BOUNDARY_DIGESTS)) {
    if (!seenBoundaryFiles.has(path)) {
      errors.push(makeError({
        code: 'unused_boundary_digest',
        path,
        message: 'Recorded boundary digest is not mapped to any boundary entry'
      }));
    }
  }

  const production = isPlainObject(snapshot?.production) ? snapshot.production : null;
  const isolationChecks = [];
  if (!production) {
    errors.push(makeError({ code: 'missing_production_snapshot', path: 'production', message: 'Production isolation snapshot is required' }));
  } else {
    const workerText = typeof production.worker === 'string' ? production.worker : '';
    let workerOk = true;
    for (const marker of WS23_PRODUCTION_ISOLATION.worker.requiredMarkers) {
      if (!workerText.includes(marker)) {
        errors.push(makeError({
          code: 'production_marker_missing',
          path: 'onboarding/worker.mjs',
          message: 'Worker boundary marker missing: ' + marker.slice(0, 100)
        }));
        workerOk = false;
      }
    }
    const workerForbidden = hasForbiddenToken(workerText, WS23_PRODUCTION_ISOLATION.worker.forbiddenTokens);
    if (workerForbidden.length > 0) {
      errors.push(makeError({
        code: 'production_native_adapter_wired',
        path: 'onboarding/worker.mjs',
        message: 'Worker must not reference the native site-spec adapter wiring: ' + workerForbidden.join(', ')
      }));
      workerOk = false;
    }
    isolationChecks.push(freezeDeep({ id: 'worker', path: 'onboarding/worker.mjs', ok: workerOk }));

    const wranglerRaw = typeof production.wranglerRaw === 'string' ? production.wranglerRaw : '';
    const wrangler = production.wrangler;
    const wranglerRule = WS23_PRODUCTION_ISOLATION.wrangler;
    let wranglerOk = true;
    if (!wranglerRaw || !isPlainObject(wrangler)) {
      errors.push(makeError({ code: 'wrangler_snapshot_missing', path: wranglerRule.path, message: 'Wrangler configuration snapshot is required' }));
      wranglerOk = false;
    } else {
      const expected = wranglerRule.expected;
      const checks = [
        ['name', wrangler.name, expected.name],
        ['main', wrangler.main, expected.main],
        ['compatibility_date', wrangler.compatibility_date, expected.compatibility_date],
        ['routes', canonicalJson(wrangler.routes), canonicalJson(expected.routes)],
        ['assets.directory', wrangler.assets?.directory, expected.assetsDirectory],
        ['assets.binding', wrangler.assets?.binding, expected.assetsBinding],
        ['d1_databases[0].binding', wrangler.d1_databases?.[0]?.binding, expected.d1Binding],
        ['d1_databases[0].migrations_dir', wrangler.d1_databases?.[0]?.migrations_dir, expected.d1MigrationsDir],
        ['r2_buckets[0].binding', wrangler.r2_buckets?.[0]?.binding, expected.r2Binding]
      ];
      for (const [field, actual, wanted] of checks) {
        if (actual !== wanted) {
          errors.push(makeError({
            code: 'wrangler_baseline_changed',
            path: 'onboarding/wrangler.jsonc:' + field,
            message: 'Wrangler ' + field + ' changed from its recorded baseline'
          }));
          wranglerOk = false;
        }
      }
      const forbidden = hasForbiddenToken(wranglerRaw, wranglerRule.forbiddenTokens);
      if (forbidden.length > 0) {
        errors.push(makeError({
          code: 'production_native_adapter_wired',
          path: wranglerRule.path,
          message: 'Wrangler config must not add native adapter keys or flags: ' + forbidden.join(', ')
        }));
        wranglerOk = false;
      }
      const varNames = Object.keys(isPlainObject(wrangler.vars) ? wrangler.vars : {});
      if (varNames.some(name => /WS23|NATIVE_SITE_SPEC|SITE_SPEC_ADAPTER/i.test(name))) {
        errors.push(makeError({
          code: 'production_native_adapter_wired',
          path: 'onboarding/wrangler.jsonc:vars',
          message: 'Wrangler vars must not add a native site-spec adapter flag'
        }));
        wranglerOk = false;
      }
    }
    isolationChecks.push(freezeDeep({ id: 'wrangler', path: wranglerRule.path, ok: wranglerOk }));

    const matrixRaw = typeof production.releaseMatrixRaw === 'string' ? production.releaseMatrixRaw : '';
    let matrixOk = true;
    if (!matrixRaw || !isPlainObject(production.releaseMatrix)) {
      errors.push(makeError({ code: 'release_matrix_missing', path: 'distribution/release-matrix.json', message: 'Release matrix snapshot is required' }));
      matrixOk = false;
    } else {
      const forbidden = hasForbiddenToken(matrixRaw, WS23_PRODUCTION_ISOLATION.releaseMatrix.forbiddenTokens);
      if (forbidden.length > 0) {
        errors.push(makeError({
          code: 'production_native_adapter_wired',
          path: 'distribution/release-matrix.json',
          message: 'Release matrix must not add a native site-spec adapter surface: ' + forbidden.join(', ')
        }));
        matrixOk = false;
      }
    }
    isolationChecks.push(freezeDeep({ id: 'releaseMatrix', path: 'distribution/release-matrix.json', ok: matrixOk }));

    for (const [ruleId, rule] of [['router', WS23_PRODUCTION_ISOLATION.router], ['packageConfig', WS23_PRODUCTION_ISOLATION.packageConfig]]) {
      const text = typeof production[ruleId] === 'string' ? production[ruleId] : '';
      let ok = Boolean(text);
      if (!text) {
        errors.push(makeError({ code: 'production_snapshot_missing', path: rule.path, message: ruleId + ' snapshot is required' }));
      } else {
        for (const marker of rule.requiredMarkers) {
          if (!text.includes(marker)) {
            errors.push(makeError({
              code: 'production_marker_missing',
              path: rule.path,
              message: ruleId + ' baseline marker missing: ' + marker.slice(0, 100)
            }));
            ok = false;
          }
        }
        const forbidden = hasForbiddenToken(text, rule.forbiddenTokens);
        if (forbidden.length > 0) {
          errors.push(makeError({
            code: 'production_native_adapter_wired',
            path: rule.path,
            message: ruleId + ' must not register or mention the native adapter: ' + forbidden.join(', ')
          }));
          ok = false;
        }
      }
      isolationChecks.push(freezeDeep({ id: ruleId, path: rule.path, ok }));
    }
  }

  const docs = isPlainObject(snapshot?.docs) ? snapshot.docs : null;
  const docChecks = [];
  if (!docs) {
    errors.push(makeError({ code: 'missing_acceptance_docs_snapshot', path: 'docs', message: 'M2/M4 wiring docs snapshot is required' }));
  } else {
    for (const doc of WS23_ACCEPTANCE_DOCS) {
      const text = typeof docs[doc.id] === 'string' ? docs[doc.id] : '';
      let ok = Boolean(text);
      if (!text) {
        errors.push(makeError({ code: 'acceptance_doc_missing', path: doc.path, message: 'Acceptance record doc is missing: ' + doc.path }));
      } else {
        for (const marker of doc.markers) {
          if (!text.includes(marker)) {
            errors.push(makeError({
              code: 'acceptance_doc_marker_missing',
              path: doc.path,
              message: 'Acceptance doc marker missing: ' + marker.slice(0, 100)
            }));
            ok = false;
          }
        }
      }
      docChecks.push(freezeDeep({ id: doc.id, path: doc.path, ok }));
    }
  }

  return freezeDeep({
    schema: WS23_BOUNDARY_MAP_SCHEMA,
    version: WS23_BOUNDARY_MAP_VERSION,
    notice: WS23_NOTICE,
    ok: errors.length === 0,
    boundaryCount: boundaries.length,
    boundaryIds: WS23_BOUNDARY_IDS,
    boundaryFileCount: Object.keys(WS23_BOUNDARY_DIGESTS).length,
    boundaries,
    productionIsolation: {
      ok: isolationChecks.every(entry => entry.ok),
      checks: isolationChecks
    },
    acceptanceDocs: docChecks,
    errors
  });
}

export function verifyM2Acceptance(input) {
  const opts = checkOptions(input, 'verifyM2Acceptance', [
    'proof', 'ownerAcceptance', 'expectedCommit', 'expectedProofDigest'
  ]);
  const proof = opts.proof === undefined ? null : opts.proof;
  const ownerAcceptance = opts.ownerAcceptance === undefined ? null : opts.ownerAcceptance;
  const expectedCommit = opts.expectedCommit === undefined ? null : opts.expectedCommit;
  const expectedProofDigest = opts.expectedProofDigest === undefined ? null : opts.expectedProofDigest;
  const proofPresent = proof !== null;
  const ownerPresent = ownerAcceptance !== null;
  const base = {
    schema: WS23_M2_ACCEPTANCE_SCHEMA,
    version: WS23_M2_ACCEPTANCE_VERSION,
    notice: WS23_NOTICE,
    policy: WS23_M2_ACCEPTANCE_POLICY,
    proofPresent,
    ownerAcceptancePresent: ownerPresent
  };
  if (!proofPresent && !ownerPresent) {
    return freezeDeep({
      ...base,
      ok: true,
      status: WS23_M2_ACCEPTANCE_POLICY.liveStatusWithoutRecord,
      accepted: false,
      acceptanceRecorded: false,
      proofDigest: null,
      commit: null,
      errors: []
    });
  }
  let proofValidation = null;
  if (proofPresent) {
    proofValidation = ws10.validateIntegrationProof(proof, { expectedCommit, expectedProofDigest });
  } else {
    proofValidation = {
      ok: false,
      commit: null,
      proofDigest: null,
      errors: [makeError({ code: 'missing_proof', path: 'proof', message: 'Integration proof is required for owner acceptance verification' })]
    };
  }
  let ownerValidation = null;
  if (ownerPresent) {
    ownerValidation = ws10.verifyOwnerAcceptance(ownerAcceptance, {
      proof: proofPresent ? proof : undefined,
      expectedCommit,
      expectedProofDigest
    });
  }
  const errors = [];
  if (ownerPresent) {
    errors.push(...(ownerValidation.errors ?? []).map(entry => makeError(entry)));
  } else {
    errors.push(...(proofValidation.errors ?? []).map(entry => makeError(entry)));
  }
  if (ownerPresent && (expectedCommit === null || expectedProofDigest === null)) {
    errors.push(makeError({ code: 'missing_expected_binding', path: 'expectedProofDigest', message: 'Owner acceptance requires the expected reviewed commit and proof digest' }));
  }
  const accepted = ownerPresent && ownerValidation.ok === true && errors.length === 0;
  const ok = ownerPresent ? accepted : proofValidation.ok === true;
  return freezeDeep({
    ...base,
    ok,
    status: ownerPresent
      ? (accepted ? 'owner-accepted' : 'refused')
      : (proofValidation.ok ? 'proof-verified-pending-owner-acceptance' : 'refused'),
    accepted,
    acceptanceRecorded: accepted,
    proofDigest: ownerPresent ? ownerValidation.proofDigest : proofValidation.proofDigest,
    commit: ownerPresent ? ownerValidation.commit : proofValidation.commit,
    errors
  });
}

// Resolve a revision-specific M4 approval baseline. Historical, WS35
// and WS36 candidate baselines are distinct; an approval is only ever checked against
// the baseline selected for that exact evidence revision.
function resolveM4Baseline(value) {
  if (value === undefined || value === null) return WS23_M4_ACTIVE_BASELINE;
  if (typeof value === 'string') {
    if (value === 'historical' || value === 'accepted' || value === 'm4-accepted') return WS23_M4_ACCEPTED_BASELINE;
    if (value === 'ws35' || value === 'WS35') return WS23_M4_APPROVAL_BASELINES.ws35;
    if (value === 'ws36' || value === 'WS36') return WS23_M4_APPROVAL_BASELINES.ws36;
    if (value === 'candidate' || value === 'active') return WS23_M4_ACTIVE_BASELINE;
    return null;
  }
  if (isPlainObject(value)) {
    const json = canonicalJson(value);
    for (const baseline of Object.values(WS23_M4_APPROVAL_BASELINES)) {
      if (canonicalJson(baseline) === json) return baseline;
    }
  }
  return null;
}

function baselineSummary(baseline) {
  return freezeDeep({
    schema: baseline.schema,
    version: baseline.version,
    candidateId: baseline.candidateId ?? 'historical-m4',
    handoffDigest: baseline.handoffDigest,
    catalogRevision: baseline.catalogRevision
  });
}

// Validate an owner approval record against one exact revision baseline. The
// record is bound to the pinned baseline, never to caller-supplied evidence.
export function validateM4OwnerApproval(record, options) {
  const opts = checkOptions(options, 'validateM4OwnerApproval', ['baseline']);
  const resolved = resolveM4Baseline(opts.baseline);
  if (!resolved) {
    return freezeDeep({
      schema: 'launch-and-own/ws23-m4-owner-approval-validation',
      version: 1,
      ok: false,
      baseline: null,
      errors: [makeError({ code: 'invalid_m4_baseline', path: 'baseline', message: 'Unknown or invalid M4 acceptance baseline' })]
    });
  }
  const errors = ownerApprovalErrors(record, resolved);
  return freezeDeep({
    schema: 'launch-and-own/ws23-m4-owner-approval-validation',
    version: 1,
    ok: errors.length === 0,
    baseline: baselineSummary(resolved),
    errors
  });
}

function ownerApprovalErrors(record, baseline = WS23_M4_ACTIVE_BASELINE) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path: 'ownerApproval' + path, message }));
  if (!isPlainObject(record)) {
    push('invalid_owner_approval', '', 'Owner release approval must be an object');
    return errors;
  }
  const policy = WS23_M4_ACCEPTANCE_POLICY;
  const fields = policy.ownerApprovalFields;
  for (const key of Object.keys(record)) {
    if (!fields.includes(key)) push('unknown_approval_field', '.' + key, 'Unknown owner approval field');
  }
  for (const key of ['reviewer', 'role', 'notes']) {
    if (typeof record[key] !== 'string' || record[key].trim().length === 0 || record[key].length > 1000) {
      push('invalid_approval_text', '.' + key, key + ' must be a non-empty string');
    }
  }
  if (record.schema !== policy.ownerApprovalSchema || record.version !== policy.ownerApprovalVersion) {
    push('invalid_approval_schema', '.schema', 'Owner approval schema/version mismatch');
  }
  if (record.decision !== 'approved') push('owner_not_approved', '.decision', 'Owner decision is not approved');
  if (typeof record.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.recordedAt)) {
    push('invalid_approval_date', '.recordedAt', 'Owner approval date must be YYYY-MM-DD');
  }
  const automated = [ws22.WS22_REVIEWER.identity, ws22.WS22_REVIEWER.role];
  if (automated.includes(record.reviewer) || automated.includes(record.role)) {
    push('handoff_self_approval', '.reviewer', 'The automated WS22 reviewer cannot approve its own handoff');
  }
  if (record.handoffDigest !== baseline.handoffDigest) {
    push('stale_or_substituted_handoff_digest', '.handoffDigest', 'Owner approval is not bound to the pinned WS22 handoff');
  }
  if (canonicalJson(record.catalogRevision) !== canonicalJson(baseline.catalogRevision)) {
    push('stale_or_substituted_catalog_revision', '.catalogRevision', 'Owner approval is not bound to the pinned catalog revision');
  }
  return errors;
}

export function verifyM4Acceptance(input) {
  const opts = checkOptions(input, 'verifyM4Acceptance', [
    'performanceReport', 'reviewReport', 'handoff', 'handoffMarkdown', 'ws22Snapshot',
    'expectedCatalogRevision', 'expectedMatrixDigest', 'ownerApproval', 'baseline'
  ]);
  const resolvedBaseline = resolveM4Baseline(opts.baseline);
  if (!resolvedBaseline && opts.baseline !== undefined) {
    return freezeDeep({
      schema: WS23_M4_ACCEPTANCE_SCHEMA,
      version: WS23_M4_ACCEPTANCE_VERSION,
      notice: WS23_NOTICE,
      policy: WS23_M4_ACCEPTANCE_POLICY,
      ok: false,
      status: 'refused',
      evidencePresent: false,
      ownerApprovalPresent: opts.ownerApproval !== undefined,
      accepted: false,
      acceptanceRecorded: false,
      selfApproved: false,
      readyForOwnerReleaseReview: false,
      baseline: null,
      reviewDigest: null,
      performanceDigest: null,
      handoffDigest: null,
      catalogRevision: null,
      matrixDigest: null,
      freshness: { liveFresh: false, handoffFresh: false, markdownFresh: false },
      errors: [makeError({
        code: 'invalid_m4_baseline',
        path: 'baseline',
        message: 'Unknown or invalid M4 acceptance baseline'
      })]
    });
  }
  const baseline = resolvedBaseline ?? WS23_M4_ACTIVE_BASELINE;
  const ownerApproval = opts.ownerApproval === undefined ? null : opts.ownerApproval;
  const performanceReport = opts.performanceReport === undefined ? null : opts.performanceReport;
  const reviewReport = opts.reviewReport === undefined ? null : opts.reviewReport;
  const handoff = opts.handoff === undefined ? null : opts.handoff;
  const handoffMarkdown = opts.handoffMarkdown === undefined ? null : opts.handoffMarkdown;
  const ws22Snapshot = opts.ws22Snapshot === undefined ? null : opts.ws22Snapshot;
  const base = {
    schema: WS23_M4_ACCEPTANCE_SCHEMA,
    version: WS23_M4_ACCEPTANCE_VERSION,
    notice: WS23_NOTICE,
    policy: WS23_M4_ACCEPTANCE_POLICY
  };
  if (performanceReport === null && reviewReport === null && handoff === null && handoffMarkdown === null) {
    return freezeDeep({
      ...base,
      ok: false,
      status: 'missing-evidence',
      evidencePresent: false,
      ownerApprovalPresent: ownerApproval !== null,
      accepted: false,
      acceptanceRecorded: false,
      selfApproved: false,
      readyForOwnerReleaseReview: false,
      baseline: baselineSummary(baseline),
      reviewDigest: null,
      performanceDigest: null,
      handoffDigest: null,
      catalogRevision: null,
      matrixDigest: null,
      freshness: { liveFresh: false, handoffFresh: false, markdownFresh: false },
      errors: [makeError({
        code: 'missing_m4_evidence',
        path: 'm4',
        message: 'Committed M4 performance, review and handoff evidence is required'
      })]
    });
  }
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (containsFunction(performanceReport) || containsFunction(reviewReport) || containsFunction(handoff)) {
    push('callback_not_accepted', 'evidence', 'M4 acceptance evidence must not contain callback-like values');
  }
  if (performanceReport === null) push('missing_m4_evidence', 'performanceReport', 'Committed performance evidence is required');
  if (reviewReport === null) push('missing_m4_evidence', 'reviewReport', 'Committed review evidence is required');
  if (handoff === null) push('missing_m4_evidence', 'handoff', 'Committed release handoff is required');
  if (handoffMarkdown === null) push('missing_m4_evidence', 'handoffMarkdown', 'Committed release handoff Markdown is required');
  if (!isPlainObject(ws22Snapshot)) push('missing_ws22_snapshot', 'ws22Snapshot', 'Live WS22 snapshot is required to verify evidence freshness');

  let preview = null;
  let matrix = null;
  let landingPages = null;
  try {
    preview = ws20.composeWs20Preview();
    matrix = ws21.buildWs21Matrix();
    landingPages = ws22.buildWs22LandingPages(preview);
  } catch (caught) {
    push('live_ws20_ws21_unavailable', 'live', caught instanceof Error ? caught.message : 'Live WS20/WS21 composition failed');
  }
  const expectedCatalogRevision = opts.expectedCatalogRevision === undefined
    ? (matrix?.catalogRevision ?? null)
    : opts.expectedCatalogRevision;
  const expectedMatrixDigest = opts.expectedMatrixDigest === undefined
    ? (matrix?.matrixDigest ?? null)
    : opts.expectedMatrixDigest;
  if (expectedMatrixDigest !== null && matrix && matrix.matrixDigest !== baseline.matrixDigest) {
    push('m4_baseline_matrix_mismatch', 'matrixDigest', 'Live WS21 matrix digest differs from the pinned M4 acceptance baseline');
  }
  if (expectedCatalogRevision !== null && canonicalJson(expectedCatalogRevision) !== canonicalJson(baseline.catalogRevision)) {
    push('m4_baseline_catalog_revision_mismatch', 'catalogRevision', 'Live catalog revision differs from the pinned M4 acceptance baseline');
  }
  let performanceValidation = null;
  if (performanceReport !== null && landingPages) {
    const perfOptions = {};
    if (expectedCatalogRevision !== null) perfOptions.expectedCatalogRevision = expectedCatalogRevision;
    if (expectedMatrixDigest !== null) perfOptions.expectedMatrixDigest = expectedMatrixDigest;
    perfOptions.expectedLandingPages = landingPages;
    performanceValidation = ws22.validateWs22PerformanceReport(performanceReport, perfOptions);
    for (const error of errorsFromValidation(performanceValidation, 'performanceReport')) errors.push(error);
  }
  let reviewValidation = null;
  if (reviewReport !== null) {
    const reviewOptions = {};
    if (expectedCatalogRevision !== null) reviewOptions.expectedCatalogRevision = expectedCatalogRevision;
    if (expectedMatrixDigest !== null) reviewOptions.expectedMatrixDigest = expectedMatrixDigest;
    if (performanceReport !== null) reviewOptions.performanceReport = performanceReport;
    reviewValidation = ws22.validateWs22ReviewReport(reviewReport, reviewOptions);
    for (const error of errorsFromValidation(reviewValidation, 'reviewReport')) errors.push(error);
  }
  let handoffValidation = null;
  if (handoff !== null) {
    const handoffOptions = {};
    if (reviewReport !== null) handoffOptions.review = reviewReport;
    if (performanceReport !== null) handoffOptions.performanceReport = performanceReport;
    if (expectedCatalogRevision !== null) handoffOptions.expectedCatalogRevision = expectedCatalogRevision;
    if (expectedMatrixDigest !== null) handoffOptions.expectedMatrixDigest = expectedMatrixDigest;
    handoffValidation = ws22.validateWs22ReleaseHandoff(handoff, handoffOptions);
    for (const error of errorsFromValidation(handoffValidation, 'handoff')) errors.push(error);
  }
  let liveReview = null;
  const preValidationFailed = performanceValidation?.ok !== true ||
    reviewValidation?.ok !== true ||
    containsFunction(performanceReport) ||
    containsFunction(reviewReport) ||
    containsFunction(handoff);
  if (isPlainObject(ws22Snapshot) && performanceReport !== null && !preValidationFailed) {
    try {
      liveReview = cachedLiveReview(ws22Snapshot, performanceReport);
      if (liveReview.ok !== true) push('live_review_not_ok', 'liveReview', 'Live WS22 review is not passing');
    } catch (caught) {
      push('live_review_failed', 'liveReview', caught instanceof Error ? caught.message : 'Live WS22 review failed');
    }
  }
  const liveFresh = Boolean(liveReview && reviewReport && reviewReport.reviewDigest === liveReview.reviewDigest);
  if (liveReview && reviewReport && !liveFresh) {
    push('stale_review_report', 'reviewReport.reviewDigest', 'Committed review digest does not match live recomputation');
  }
  let expectedHandoff = null;
  if (liveReview && performanceReport !== null) {
    try {
      expectedHandoff = ws22.buildWs22ReleaseHandoff({ review: liveReview, performanceReport });
    } catch (caught) {
      push('expected_handoff_failed', 'handoff', caught instanceof Error ? caught.message : 'Expected handoff could not be built');
    }
  }
  const handoffFresh = Boolean(expectedHandoff && handoff && handoff.handoffDigest === expectedHandoff.handoffDigest);
  if (expectedHandoff && handoff && !handoffFresh) {
    push('stale_release_handoff', 'handoff.handoffDigest', 'Committed handoff digest does not match live recomputation');
  }
  const markdownFresh = Boolean(expectedHandoff && typeof handoffMarkdown === 'string' &&
    handoffMarkdown === ws22.renderWs22ReleaseHandoffMarkdown(expectedHandoff));
  if (expectedHandoff && typeof handoffMarkdown === 'string' && !markdownFresh) {
    push('stale_release_handoff_markdown', 'handoffMarkdown', 'Committed handoff Markdown does not match the rendered live handoff');
  }
  if (isPlainObject(liveReview)) {
    if (liveReview.reviewDigest !== baseline.reviewDigest) {
      push('m4_baseline_review_mismatch', 'liveReview.reviewDigest', 'Live review digest differs from the pinned M4 acceptance baseline');
    }
    if (canonicalJson(liveReview.catalogRevision) !== canonicalJson(baseline.catalogRevision)) {
      push('m4_baseline_catalog_revision_mismatch', 'liveReview.catalogRevision', 'Live review catalog revision differs from the pinned M4 acceptance baseline');
    }
    if (liveReview.matrixDigest !== baseline.matrixDigest) {
      push('m4_baseline_matrix_mismatch', 'liveReview.matrixDigest', 'Live review matrix digest differs from the pinned M4 acceptance baseline');
    }
  }
  if (performanceReport?.performanceDigest !== baseline.performanceDigest) {
    push('m4_baseline_performance_mismatch', 'performanceReport.performanceDigest', 'Performance evidence digest differs from the pinned M4 acceptance baseline');
  }
  if (reviewReport?.reviewDigest !== baseline.reviewDigest) {
    push('m4_baseline_review_mismatch', 'reviewReport.reviewDigest', 'Review evidence digest differs from the pinned M4 acceptance baseline');
  }
  if (handoff?.handoffDigest !== baseline.handoffDigest) {
    push('m4_baseline_handoff_mismatch', 'handoff.handoffDigest', 'Handoff digest differs from the pinned M4 acceptance baseline');
  }
  if (handoff !== null) {
    if (handoff.status !== baseline.status) {
      push('m4_status_mismatch', 'handoff.status', 'Handoff status must be ' + baseline.status);
    }
    if (handoff.selfApproved !== false) push('acceptance_claim_not_allowed', 'handoff.selfApproved', 'Handoff must never self-approve');
    if (handoff.acceptanceRecorded !== false) push('acceptance_claim_not_allowed', 'handoff.acceptanceRecorded', 'Handoff must never record owner acceptance');
    if (handoff.ownerReleaseApprovalRequired !== true) {
      push('owner_approval_requirement_missing', 'handoff.ownerReleaseApprovalRequired', 'Handoff must require owner release approval');
    }
  }
  const validationsOk = performanceValidation?.ok === true &&
    reviewValidation?.ok === true &&
    handoffValidation?.ok === true &&
    liveReview?.ok === true;
  const evidenceValid = errors.length === 0 && validationsOk && liveFresh && handoffFresh && markdownFresh;
  if (ownerApproval !== null) errors.push(...ownerApprovalErrors(ownerApproval, baseline));
  const ok = evidenceValid && errors.length === 0;
  const accepted = ok && ownerApproval !== null;
  return freezeDeep({
    ...base,
    ok,
    status: !ok ? 'refused' : accepted ? 'owner-accepted' : baseline.status,
    handoffStatus: handoff?.status ?? null,
    evidencePresent: performanceReport !== null || reviewReport !== null || handoff !== null,
    evidenceValid,
    ownerApprovalPresent: ownerApproval !== null,
    accepted,
    acceptanceRecorded: accepted,
    selfApproved: false,
    readyForOwnerReleaseReview: evidenceValid && handoff?.status === baseline.status,
    baseline: baselineSummary(baseline),
    reviewDigest: reviewReport?.reviewDigest ?? null,
    performanceDigest: performanceReport?.performanceDigest ?? null,
    handoffDigest: handoff?.handoffDigest ?? null,
    catalogRevision: reviewReport?.catalogRevision ?? null,
    matrixDigest: reviewReport?.matrixDigest ?? null,
    freshness: { liveFresh, handoffFresh, markdownFresh },
    errors
  });
}

export function evaluateNativeAdapterPosture() {
  const errors = [];
  const defaultConfig = validateNativeSiteSpecAdapterConfig(undefined);
  if (!defaultConfig.ok || defaultConfig.enabled !== false || defaultConfig.defaultDisabled !== true) {
    errors.push(makeError({ code: 'adapter_default_not_disabled', path: 'defaultConfig', message: 'Native adapter default must be disabled' }));
  }
  if (WS23_NATIVE_ADAPTER_DEFAULT_CONFIG.enabled !== false ||
    WS23_NATIVE_ADAPTER_DEFAULT_CONFIG.allowImportedZipConversion !== false ||
    WS23_NATIVE_ADAPTER_DEFAULT_CONFIG.importedZip !== 'separate-unchanged') {
    errors.push(makeError({ code: 'adapter_default_boundary_changed', path: 'nativeAdapter.defaultConfig', message: 'Native adapter default must disable conversion and keep imported ZIP separate' }));
  }
  const defaultResolution = resolveNativeSiteSpecAdapter();
  if (!defaultResolution.ok || defaultResolution.active !== false || defaultResolution.status !== 'disabled') {
    errors.push(makeError({ code: 'adapter_default_not_disabled', path: 'adapter.default', message: 'Resolved default adapter must be inactive and disabled' }));
  }
  const enabledResolution = resolveNativeSiteSpecAdapter({
    config: { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
  });
  if (!enabledResolution.ok || enabledResolution.active !== true || enabledResolution.status !== 'enabled-opt-in' ||
    enabledResolution.productionWired !== false || enabledResolution.adapter?.implemented !== false) {
    errors.push(makeError({ code: 'adapter_opt_in_resolution_failed', path: 'adapter.optIn', message: 'Explicit opt-in must resolve an inactive/unwired adapter contract descriptor' }));
  }
  const importedZipResolution = resolveNativeSiteSpecAdapter({ source: 'imported-zip' });
  if (importedZipResolution.ok || importedZipResolution.active || importedZipResolution.status !== 'refused' ||
    !importedZipResolution.errors.some(error => error.code === 'imported_zip_separate')) {
    errors.push(makeError({ code: 'imported_zip_not_separate', path: 'adapter.importedZip', message: 'Imported ZIP must be refused by the native site-spec adapter' }));
  }
  return freezeDeep({
    schema: WS23_ADAPTER_RESOLUTION_SCHEMA,
    version: 1,
    ok: errors.length === 0,
    defaultStatus: defaultResolution.status,
    optInStatus: enabledResolution.status,
    importedZipStatus: importedZipResolution.status,
    productionWired: false,
    importedZipSeparate: true,
    errors
  });
}

const OWNED_PATH_PREFIXES = Object.freeze([
  'packages/site-spec/src/ws23-verify/',
  'packages/site-spec/test/ws23-verify/'
]);
const OWNED_DIRECTORIES = Object.freeze([
  'packages/site-spec/src/ws23-verify',
  'packages/site-spec/test/ws23-verify'
]);
const SHARED_WIRING_PATHS = Object.freeze([
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/package.json',
  'packages/site-spec/src/ws10-independent/review.mjs',
  'packages/site-spec/test/scaffold/skeleton.test.mjs',
  'docs/M5_WEBSITE_WIRING.md',
  'docs/README.md',
  'README.md',
  'AGENTS.md',
  'tests/m5-website-wiring-check.mjs'
]);
const FORBIDDEN_ROLLBACK_MUTATIONS = Object.freeze([
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'distribution/release-matrix.json',
  'onboarding/migrations'
]);

function isRollbackAllowedPath(path) {
  if (typeof path !== 'string' || path.length === 0) return false;
  if (OWNED_PATH_PREFIXES.some(prefix => path.startsWith(prefix))) return true;
  if (OWNED_DIRECTORIES.includes(path)) return true;
  if (SHARED_WIRING_PATHS.includes(path)) return true;
  if (Object.hasOwn(WS23_BOUNDARY_DIGESTS, path)) return true;
  return false;
}

export function evaluateRollbackPlan(plan = WS23_ROLLBACK_PLAN) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!isPlainObject(plan)) {
    return freezeDeep({
      schema: WS23_ROLLBACK_VALIDATION_SCHEMA,
      version: WS23_ROLLBACK_VALIDATION_VERSION,
      ok: false,
      errors: [makeError({ code: 'invalid_rollback_plan', path: 'plan', message: 'Rollback plan must be an object' })],
      formattedErrors: ['plan: invalid_rollback_plan - Rollback plan must be an object']
    });
  }
  if (plan.schema !== WS23_ROLLBACK_SCHEMA) push('invalid_rollback_schema', 'schema', 'Rollback schema must be ' + WS23_ROLLBACK_SCHEMA);
  if (plan.version !== WS23_ROLLBACK_VERSION) push('invalid_rollback_version', 'version', 'Rollback plan version must be ' + WS23_ROLLBACK_VERSION);
  for (const field of ['productionSideEffects', 'productionRollbackRequired', 'dataRollbackRequired', 'providerCleanupRequired', 'defaultAdapterEnabled']) {
    if (plan[field] !== false) push('rollback_boundary_changed', field, field + ' must be false');
  }
  if (plan.allowedPathsOnly !== true) push('rollback_allowed_paths_missing', 'allowedPathsOnly', 'Rollback must be limited to allowed paths');
  if (!Array.isArray(plan.steps) || plan.steps.length < 4) {
    push('rollback_steps_missing', 'steps', 'Rollback plan requires at least four ordered steps');
  }
  if (Array.isArray(plan.steps)) {
    const ids = [];
    plan.steps.forEach((step, index) => {
      const stepPath = 'steps[' + index + ']';
      if (!isPlainObject(step)) {
        push('invalid_rollback_step', stepPath, 'Rollback step must be an object');
        return;
      }
      if (step.order !== index + 1) push('rollback_step_order', stepPath + '.order', 'Rollback steps must be ordered 1..n');
      if (typeof step.id !== 'string' || step.id.length === 0) push('invalid_rollback_step_id', stepPath + '.id', 'Rollback step requires an id');
      else ids.push(step.id);
      if (step.destroysData !== false) push('rollback_data_destruction', stepPath + '.destroysData', 'Rollback steps must not destroy data');
      if (!Array.isArray(step.paths) || step.paths.length === 0) {
        push('rollback_step_paths_missing', stepPath + '.paths', 'Rollback step requires at least one allowed path');
      } else {
        for (const path of step.paths) {
          if (!isRollbackAllowedPath(path)) push('rollback_path_not_allowed', stepPath + '.paths', 'Rollback path is outside owned/shared/boundary allowlist: ' + String(path).slice(0, 120));
          if (FORBIDDEN_ROLLBACK_MUTATIONS.some(prefix => path === prefix || path.startsWith(prefix + '/'))) {
            push('rollback_production_mutation_refused', stepPath + '.paths', 'Rollback must not mutate production paths: ' + path);
          }
        }
      }
      if (typeof step.verification !== 'string' || step.verification.length === 0) {
        push('rollback_verification_missing', stepPath + '.verification', 'Rollback step requires a verification command');
      }
      if (typeof step.action !== 'string' || step.action.length === 0) {
        push('rollback_action_missing', stepPath + '.action', 'Rollback step requires an action description');
      }
    });
    for (const required of ['keep-adapter-disabled', 'reverse-wiring', 'remove-owned-slice', 'verify-existing-boundaries']) {
      if (!ids.includes(required)) push('rollback_step_missing', 'steps', 'Rollback plan is missing step ' + required);
    }
  }
  if (!Array.isArray(plan.verificationCommands) || plan.verificationCommands.length === 0 ||
    plan.verificationCommands.some(command => typeof command !== 'string' || command.length === 0)) {
    push('rollback_verification_commands_missing', 'verificationCommands', 'Rollback plan requires verification commands');
  }
  for (const entry of WS23_WIRING_PATCH) {
    if (entry.action === 'replace' && (typeof entry.before !== 'string' || typeof entry.after !== 'string' || entry.before === entry.after)) {
      push('rollback_wiring_patch_not_reversible', 'wiringPatch', 'Wiring patch replacement must be reversible: ' + entry.file);
    }
  }
  return freezeDeep({
    schema: WS23_ROLLBACK_VALIDATION_SCHEMA,
    version: WS23_ROLLBACK_VALIDATION_VERSION,
    ok: errors.length === 0,
    errors,
    formattedErrors: errors.map(entry => (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message)
  });
}

export function buildWs23VerificationReport(input) {
  const opts = checkOptions(input, 'buildWs23VerificationReport', ['snapshot', 'liveModules']);
  const snapshot = opts.snapshot;
  if (!isPlainObject(snapshot)) throw new TypeError('buildWs23VerificationReport requires a collected snapshot object');
  const liveModules = opts.liveModules === undefined ? WS23_LIVE_CONTRACT_MODULES : opts.liveModules;
  const contractVersions = evaluateContractVersions(liveModules);
  const boundaries = evaluateBoundaryMap(snapshot);
  const m2Input = {};
  if (snapshot?.m2?.proof !== undefined) m2Input.proof = snapshot.m2.proof;
  if (snapshot?.m2?.ownerAcceptance !== undefined) m2Input.ownerAcceptance = snapshot.m2.ownerAcceptance;
  if (snapshot?.m2?.expectedCommit !== undefined) m2Input.expectedCommit = snapshot.m2.expectedCommit;
  if (snapshot?.m2?.expectedProofDigest !== undefined) m2Input.expectedProofDigest = snapshot.m2.expectedProofDigest;
  const m2 = verifyM2Acceptance(m2Input);
  const m4Input = {};
  if (snapshot?.m4?.performanceReport !== undefined) m4Input.performanceReport = snapshot.m4.performanceReport;
  if (snapshot?.m4?.reviewReport !== undefined) m4Input.reviewReport = snapshot.m4.reviewReport;
  if (snapshot?.m4?.handoff !== undefined) m4Input.handoff = snapshot.m4.handoff;
  if (snapshot?.m4?.handoffMarkdown !== undefined) m4Input.handoffMarkdown = snapshot.m4.handoffMarkdown;
  if (snapshot?.ws22Snapshot !== undefined) m4Input.ws22Snapshot = snapshot.ws22Snapshot;
  if (snapshot?.m4?.ownerApproval !== undefined) m4Input.ownerApproval = snapshot.m4.ownerApproval;
  const m4 = verifyM4Acceptance(m4Input);
  const nativeAdapter = evaluateNativeAdapterPosture();
  const rollback = evaluateRollbackPlan(WS23_ROLLBACK_PLAN);
  // Valid offline evidence is not dependency acceptance; `ok` needs both.
  const diagnosticsOk = contractVersions.ok && boundaries.ok && m2.ok && m4.ok && nativeAdapter.ok && rollback.ok;
  const prerequisitesAccepted = m2.accepted === true && m4.accepted === true;
  const ok = diagnosticsOk && prerequisitesAccepted;
  const body = {
    schema: WS23_VERIFICATION_SCHEMA,
    version: WS23_VERIFICATION_VERSION,
    notice: WS23_NOTICE,
    status: ok ? 'verified-offline' : diagnosticsOk ? 'pending-acceptance' : 'blocked',
    ok,
    diagnosticsOk,
    prerequisitesAccepted,
    contractVersions,
    boundaries,
    acceptance: {
      m2,
      m4
    },
    nativeAdapter,
    rollback,
    summary: {
      ok,
      contractStreams: contractVersions.checkedStreams,
      contractConstants: contractVersions.checkedConstants,
      boundaryCount: boundaries.boundaryCount,
      boundaryFiles: boundaries.boundaryFileCount,
      m2Status: m2.status,
      m2Accepted: m2.accepted,
      m4Status: m4.status,
      m4Accepted: m4.accepted,
      m4AcceptanceRecorded: m4.acceptanceRecorded,
      nativeAdapterStatus: nativeAdapter.defaultStatus,
      rollbackOk: rollback.ok
    }
  };
  body.verificationDigest = computeWs23VerificationDigest(body);
  return freezeDeep(body);
}

export function validateWs23VerificationReport(report, options) {
  const opts = checkOptions(options, 'validateWs23VerificationReport', []);
  void opts;
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!isPlainObject(report)) {
    return freezeDeep({
      ...finalizeValidation([makeError({ code: 'invalid_verification_report', path: 'report', message: 'Verification report must be an object' })]),
      verificationDigest: null
    });
  }
  if (containsFunction(report)) push('callback_not_accepted', 'report', 'Verification report must not contain callback-like values');
  if (report.schema !== WS23_VERIFICATION_SCHEMA) push('invalid_verification_schema', 'schema', 'Verification schema must be ' + WS23_VERIFICATION_SCHEMA);
  if (report.version !== WS23_VERIFICATION_VERSION) push('invalid_verification_version', 'version', 'Verification version must be ' + WS23_VERIFICATION_VERSION);
  if (report.notice !== WS23_NOTICE) push('invalid_verification_notice', 'notice', 'Verification notice must stay the WS23 notice');
  const sections = {
    contractVersions: isPlainObject(report.contractVersions),
    boundaries: isPlainObject(report.boundaries),
    m2: isPlainObject(report.acceptance?.m2),
    m4: isPlainObject(report.acceptance?.m4),
    nativeAdapter: isPlainObject(report.nativeAdapter),
    rollback: isPlainObject(report.rollback)
  };
  for (const [name, valid] of Object.entries(sections)) {
    if (!valid) push('missing_verification_section', name, 'Verification section is missing: ' + name);
  }
  for (const part of ['contractVersions', 'boundaries', 'nativeAdapter', 'rollback']) {
    if (sections[part] && (typeof report[part].ok !== 'boolean' || report[part].ok !== (Array.isArray(report[part].errors) && report[part].errors.length === 0))) {
      push('section_ok_mismatch', part, part + ' ok must match its error state');
    }
  }
  for (const part of ['m2', 'm4']) {
    const section = report.acceptance?.[part];
    if (sections[part] && (typeof section.ok !== 'boolean' || section.ok !== (Array.isArray(section.errors) && section.errors.length === 0))) {
      push('section_ok_mismatch', 'acceptance.' + part, 'acceptance.' + part + ' ok must match its error state');
    }
  }
  for (const [part, presentKey] of [['m2', 'ownerAcceptancePresent'], ['m4', 'ownerApprovalPresent']]) {
    if (!sections[part]) continue;
    const section = report.acceptance[part];
    const claimed = section.accepted !== false || section.acceptanceRecorded !== false;
    const backed = section.accepted === true && section.acceptanceRecorded === true &&
      section.ok === true && section.status === 'owner-accepted' && section[presentKey] === true;
    if ((claimed && !backed) || (!claimed && section.status === 'owner-accepted') ||
      (part === 'm4' && section.selfApproved !== false)) {
      push('acceptance_claim_not_allowed', 'acceptance.' + part, part + ' acceptance claim is not backed by an owner record');
    }
  }
  const diagnosticsOk = Object.values(sections).every(Boolean) &&
    report.contractVersions?.ok === true &&
    report.boundaries?.ok === true &&
    report.acceptance?.m2?.ok === true &&
    report.acceptance?.m4?.ok === true &&
    report.nativeAdapter?.ok === true &&
    report.rollback?.ok === true;
  const prerequisitesAccepted = report.acceptance?.m2?.accepted === true && report.acceptance?.m4?.accepted === true;
  const recomputedOk = diagnosticsOk && prerequisitesAccepted;
  if (report.ok !== recomputedOk) push('verification_ok_mismatch', 'ok', 'Verification ok flag must match the recomputed section state');
  if (report.diagnosticsOk !== diagnosticsOk || report.prerequisitesAccepted !== prerequisitesAccepted) {
    push('verification_ok_mismatch', 'prerequisitesAccepted', 'Diagnostics and acceptance flags must match the sections');
  }
  const expectedStatus = recomputedOk ? 'verified-offline' : diagnosticsOk ? 'pending-acceptance' : 'blocked';
  if (report.status !== expectedStatus) push('verification_status_mismatch', 'status', 'Verification status must match the recomputed state');
  if (!isPlainObject(report.summary)) {
    push('missing_verification_summary', 'summary', 'Verification summary is required');
  } else {
    if (report.summary.ok !== recomputedOk) push('verification_summary_mismatch', 'summary.ok', 'Summary ok must match recomputed state');
    if (report.summary.m2Accepted !== report.acceptance?.m2?.accepted ||
      report.summary.m4Accepted !== report.acceptance?.m4?.accepted ||
      report.summary.m4AcceptanceRecorded !== report.acceptance?.m4?.acceptanceRecorded) {
      push('acceptance_claim_not_allowed', 'summary', 'Summary acceptance flags must match the sections');
    }
    if (sections.contractVersions && report.summary.contractStreams !== report.contractVersions.checkedStreams) {
      push('verification_summary_mismatch', 'summary.contractStreams', 'Summary contract stream count is inconsistent');
    }
    if (sections.boundaries && report.summary.boundaryFiles !== report.boundaries.boundaryFileCount) {
      push('verification_summary_mismatch', 'summary.boundaryFiles', 'Summary boundary file count is inconsistent');
    }
  }
  let expectedDigest = null;
  if (containsFunction(report)) {
    push('invalid_verification_report', 'report', 'Verification digest cannot be computed for callback-bearing reports');
  } else {
    try {
      expectedDigest = computeWs23VerificationDigest(report);
    } catch {
      push('verification_digest_unreadable', 'verificationDigest', 'Verification digest could not be computed');
    }
    if (typeof report.verificationDigest !== 'string' || !/^[a-f0-9]{64}$/.test(report.verificationDigest)) {
      push('invalid_verification_digest', 'verificationDigest', 'Verification requires a 64-character digest');
    } else if (expectedDigest && report.verificationDigest !== expectedDigest) {
      push('verification_digest_mismatch', 'verificationDigest', 'Verification digest does not match its content');
    }
  }
  return freezeDeep({
    ...finalizeValidation(errors, { ok: errors.length === 0 }),
    verificationDigest: typeof report.verificationDigest === 'string' ? report.verificationDigest : null
  });
}

export function formatWs23VerificationSummary(report) {
  return [
    'WS23 verification ' + (report.ok ? 'PASS' : report.diagnosticsOk ? 'PENDING ACCEPTANCE' : 'BLOCKED'),
    'offline diagnostics: ' + (report.diagnosticsOk ? 'ok' : 'failed'),
    'contract versions: ' + report.contractVersions.checkedStreams + ' streams / ' + report.contractVersions.checkedConstants + ' constants',
    'boundaries: ' + report.boundaries.boundaryCount + ' boundaries / ' + report.boundaries.boundaryFileCount + ' pinned files',
    'M2 acceptance: ' + report.acceptance.m2.status,
    'M4 acceptance: ' + report.acceptance.m4.status + ' (acceptanceRecorded=' + report.acceptance.m4.acceptanceRecorded + ')',
    'native adapter: ' + report.nativeAdapter.defaultStatus + ' (imported ZIP ' + report.nativeAdapter.importedZipStatus + ')',
    'rollback plan: ' + (report.rollback.ok ? 'valid' : 'invalid'),
    'digest: ' + report.verificationDigest,
    WS23_NOTICE
  ].join('\n');
}
