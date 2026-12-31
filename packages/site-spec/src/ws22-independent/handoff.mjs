// WS22 release handoff builder, validator and deterministic Markdown renderer
// (M4 hub #313, work thread #383).
//
// The handoff packages the independent integration review, the exact accepted
// catalog revision, recorded mobile performance evidence and explicit
// limitations for owner release review. It never self-approves, never records
// acceptance and never claims deployment or live-service acceptance. Pure ESM:
// no Node built-ins, DOM globals or network calls.

import {
  WS22_HANDOFF_NOTICE,
  WS22_HANDOFF_SCHEMA,
  WS22_HANDOFF_VERSION,
  WS22_LIMITS,
  WS22_PERFORMANCE_TARGETS,
  WS22_REVIEWER,
  WS22_REVIEW_AREAS,
  WS22_REVIEW_AREA_IDS,
  WS22_WIRING_PATCH
} from './contract.mjs';
import {
  validateWs22PerformanceReport
} from './performance.mjs';
import {
  validateWs22ReviewReport
} from './review.mjs';
import {
  boundedString,
  canonicalJson,
  checkOptions,
  digestText,
  finalizeValidation,
  freezeDeep,
  isHex16,
  isHex64,
  isPlainObject,
  makeError,
  roundTo
} from './shared.mjs';

export const WS22_HANDOFF_LIMITATIONS = Object.freeze([
  'Offline bundled demos only: no production route, Worker import, Wrangler binding, D1 migration or release-matrix entry was added.',
  'Performance was measured with Lighthouse mobile on a loopback-only static server under simulated throttling, not on production hosting, a CDN or a physical device.',
  'WS21 visual and axe-core evidence targets WCAG 2.2 AA for the bundled demos and is not WCAG certification, owner acceptance or live-service acceptance.',
  'Demo assets remain owned CSS-only artwork through the disabled asset pipeline; no third-party license or uploaded media is claimed.',
  'Contact forms render the honest unavailable notice because no approved submission adapter is attached.',
  'This handoff is ready for owner release review only: it does not record owner approval, deployment or live-service acceptance.'
]);

export const WS22_HANDOFF_COMMANDS = Object.freeze([
  'node packages/site-spec/src/ws22-independent/cli.mjs review',
  'node packages/site-spec/src/ws22-independent/cli.mjs verify',
  'node packages/site-spec/src/ws22-independent/cli.mjs gate',
  'node packages/site-spec/test/ws22-independent/performance-qa.mjs',
  'node packages/site-spec/src/ws22-independent/cli.mjs handoff --out <dir>',
  'node --test packages/site-spec/test/ws22-independent/*.test.mjs',
  'npm --prefix packages/site-spec test',
  'npm test',
  'npm run qa:distribution',
  'node packages/site-spec/src/ws22-independent/cli.mjs ci'
]);

function reviewedAreasSummary(review) {
  return freezeDeep(WS22_REVIEW_AREA_IDS.map(id => {
    const area = review.areas[id];
    return {
      id: area.id,
      title: area.title,
      ok: area.ok,
      checkCount: area.checkCount,
      passed: area.passed,
      failed: area.failed
    };
  }));
}

function compactPerformance(performance) {
  const summary = performance.summary ?? null;
  return {
    ok: performance.ok === true,
    validationOk: performance.validationOk === true,
    targetMet: performance.targetMet === true,
    status: summary?.targetMet ? 'target-met' : 'exceptions-recorded',
    performanceDigest: performance.performanceDigest,
    summary,
    exceptions: performance.exceptions ?? [],
    pages: Array.isArray(performance.pages)
      ? performance.pages.map(page => ({
        id: page.id,
        siteId: page.siteId,
        pageId: page.pageId,
        urlPath: page.urlPath,
        localPath: page.localPath,
        pageSha256: page.pageSha256,
        status: page.status,
        measured: page.measured,
        metrics: page.measured ? page.metrics : null,
        exceptions: page.exceptions
      }))
      : []
  };
}

function computeBlockers(review, reviewValidation, performanceValidation) {
  const blockers = [];
  if (!reviewValidation.ok) {
    blockers.push({
      source: 'review',
      code: 'invalid_review_evidence',
      message: 'Review report failed validation: ' + (reviewValidation.formattedErrors?.[0] ?? 'invalid review')
    });
  }
  if (!isPlainObject(review) || review.ok !== true) {
    const failedIds = review?.summary?.failedCheckIds ?? [];
    for (const checkId of failedIds) {
      blockers.push({ source: 'review', code: 'review_check_failed', message: 'Failed review check: ' + checkId });
    }
    if (failedIds.length === 0) blockers.push({ source: 'review', code: 'review_blocked', message: 'Integration review is not passing' });
  }
  if (!isPlainObject(review?.ws21Gate) || review.ws21Gate.ok !== true || review.ws21Gate.acceptedStatus !== 'accepted') {
    const gateBlockers = review?.ws21Gate?.blockers ?? [];
    for (const blocker of gateBlockers) {
      blockers.push({ source: 'ws21', code: blocker.code, message: blocker.message });
    }
    if (gateBlockers.length === 0) {
      blockers.push({ source: 'ws21', code: 'ws21_gate_blocked', message: 'WS21 visual/accessibility acceptance gate is not accepted' });
    }
  }
  if (!performanceValidation.ok) {
    for (const error of performanceValidation.errors.slice(0, 8)) {
      blockers.push({ source: 'performance', code: error.code, message: error.message });
    }
  } else if (performanceValidation.targetMet !== true) {
    for (const exception of performanceValidation.exceptions ?? []) {
      blockers.push({
        source: 'performance',
        code: exception.metric === 'measurement' ? 'performance_unmeasured' : 'performance_target_exception',
        message: exception.pageId + ' ' + exception.metric + ': ' +
          (exception.metric === 'measurement'
            ? exception.reason
            : 'measured ' + exception.measured + ' misses ' + exception.operator + ' ' + exception.threshold)
      });
    }
  }
  return blockers;
}

export function computeWs22HandoffDigest(handoff) {
  const copy = { ...handoff };
  delete copy.handoffDigest;
  return digestText(canonicalJson(copy));
}

export function buildWs22ReleaseHandoff(options) {
  const opts = checkOptions(options, 'buildWs22ReleaseHandoff', ['review', 'performanceReport']);
  const review = opts.review;
  const performanceReport = opts.performanceReport;
  const reviewValidation = validateWs22ReviewReport(review, { performanceReport });
  const performanceValidation = validateWs22PerformanceReport(performanceReport, {
    expectedCatalogRevision: review?.catalogRevision
  });
  const blockers = computeBlockers(review, reviewValidation, performanceValidation);
  const ready = blockers.length === 0 && isPlainObject(review) && review.ok === true;
  const performance = isPlainObject(review?.performance)
    ? compactPerformance({
      ...review.performance,
      pages: performanceReport?.pages
    })
    : null;
  const body = {
    schema: WS22_HANDOFF_SCHEMA,
    version: WS22_HANDOFF_VERSION,
    notice: WS22_HANDOFF_NOTICE,
    status: ready ? 'ready-for-owner-release-review' : 'blocked',
    selfApproved: false,
    ownerReleaseApprovalRequired: true,
    acceptanceRecorded: false,
    acceptedCatalogRevision: ready ? review.catalogRevision : null,
    measuredCatalogRevision: review?.catalogRevision ?? null,
    reviewDigest: review?.reviewDigest ?? null,
    reviewer: review?.reviewer ?? WS22_REVIEWER,
    reviewedAreas: isPlainObject(review?.areas) ? reviewedAreasSummary(review) : [],
    ws21Gate: review?.ws21Gate ?? null,
    performance: performance ? {
      ...performance,
      targets: WS22_PERFORMANCE_TARGETS
    } : null,
    blockers,
    releaseSections: {
      verified: isPlainObject(review?.areas)
        ? WS22_REVIEW_AREAS.map(area => {
          const entry = review.areas[area.id];
          return {
            area: area.id,
            title: area.title,
            ok: entry.ok,
            passed: entry.passed,
            checkCount: entry.checkCount
          };
        })
        : [],
      limitations: [...WS22_HANDOFF_LIMITATIONS],
      integrationSteps: WS22_WIRING_PATCH.map(entry => ({
        file: entry.file,
        action: entry.action,
        what: entry.what
      })),
      commands: [...WS22_HANDOFF_COMMANDS],
      evidence: {
        reviewDigest: review?.reviewDigest ?? null,
        performanceDigest: performanceReport?.performanceDigest ?? review?.performance?.performanceDigest ?? null,
        matrixDigest: review?.matrixDigest ?? null,
        ws17RegistryDigest: review?.catalogRevision?.ws17RegistryDigest ?? null,
        ws17CatalogDigest: review?.catalogRevision?.ws17CatalogDigest ?? null,
        ws20CatalogDigest: review?.catalogRevision?.ws20CatalogDigest ?? null,
        ws20ConfigDigest: review?.catalogRevision?.ws20ConfigDigest ?? null,
        ws20RegistryDigest: review?.catalogRevision?.ws20RegistryDigest ?? null,
        ws20PreviewDigest: review?.catalogRevision?.ws20PreviewDigest ?? null
      },
      ownerReleaseChecklist: [
        'Confirm the accepted catalog revision digests match the release target.',
        'Confirm the review and performance evidence digests match this handoff.',
        'Review the recorded performance conditions, target results and any exceptions.',
        'Record a separate owner release approval bound to this exact handoff digest; deployment and live-service acceptance remain separate.'
      ]
    }
  };
  body.handoffDigest = computeWs22HandoffDigest(body);
  return freezeDeep(body);
}

export function validateWs22ReleaseHandoff(handoff, options) {
  const opts = checkOptions(options, 'validateWs22ReleaseHandoff', [
    'review', 'performanceReport', 'expectedCatalogRevision', 'expectedMatrixDigest'
  ]);
  const errors = [];
  if (!isPlainObject(handoff)) {
    return finalizeValidation([makeError({ code: 'invalid_handoff', path: 'handoff', message: 'Release handoff must be an object' })]);
  }
  if (handoff.schema !== WS22_HANDOFF_SCHEMA) errors.push(makeError({ code: 'invalid_handoff_schema', path: 'schema', message: 'Invalid WS22 handoff schema' }));
  if (handoff.version !== WS22_HANDOFF_VERSION) errors.push(makeError({ code: 'invalid_handoff_version', path: 'version', message: 'Unsupported WS22 handoff version' }));
  if (!boundedString(handoff.notice, 600)) errors.push(makeError({ code: 'missing_notice', path: 'notice', message: 'Handoff must carry the WS22 handoff notice' }));
  if (handoff.selfApproved !== false) errors.push(makeError({ code: 'handoff_self_approval', path: 'selfApproved', message: 'Release handoff must never self-approve' }));
  if (handoff.ownerReleaseApprovalRequired !== true) errors.push(makeError({ code: 'owner_approval_requirement_missing', path: 'ownerReleaseApprovalRequired', message: 'Handoff must require owner release approval' }));
  if (handoff.acceptanceRecorded !== false) errors.push(makeError({ code: 'handoff_records_acceptance', path: 'acceptanceRecorded', message: 'Release handoff must not record owner acceptance' }));
  if (!['ready-for-owner-release-review', 'blocked'].includes(handoff.status)) {
    errors.push(makeError({ code: 'invalid_handoff_status', path: 'status', message: 'Handoff status must be ready-for-owner-release-review or blocked' }));
  }
  const readiness = handoff.status === 'ready-for-owner-release-review';
  if (readiness) {
    if (!isPlainObject(handoff.acceptedCatalogRevision) || canonicalJson(handoff.acceptedCatalogRevision) !== canonicalJson(handoff.measuredCatalogRevision)) {
      errors.push(makeError({ code: 'handoff_revision_mismatch', path: 'acceptedCatalogRevision', message: 'Ready handoff must accept the exact measured catalog revision' }));
    }
    if (!Array.isArray(handoff.blockers) || handoff.blockers.length !== 0) {
      errors.push(makeError({ code: 'handoff_blockers_mismatch', path: 'blockers', message: 'Ready handoff must have no blockers' }));
    }
    if (!isHex64(handoff.reviewDigest) || !isHex64(handoff.performance?.performanceDigest)) {
      errors.push(makeError({ code: 'handoff_evidence_missing', path: 'releaseSections.evidence', message: 'Ready handoff requires valid review and performance digests' }));
    }
    if (handoff.ws21Gate?.ok !== true || handoff.performance?.targetMet !== true) {
      errors.push(makeError({ code: 'handoff_ready_without_gate_or_performance', path: 'status', message: 'Ready handoff requires the accepted WS21 gate and target-met performance' }));
    }
  } else if (handoff.status === 'blocked') {
    if (handoff.acceptedCatalogRevision !== null) {
      errors.push(makeError({ code: 'blocked_handoff_accepts_revision', path: 'acceptedCatalogRevision', message: 'Blocked handoff must not accept a catalog revision' }));
    }
    if (!Array.isArray(handoff.blockers) || handoff.blockers.length === 0) {
      errors.push(makeError({ code: 'blocked_handoff_missing_blockers', path: 'blockers', message: 'Blocked handoff must list its blockers or recorded exceptions' }));
    }
  }
  for (const blocker of Array.isArray(handoff.blockers) ? handoff.blockers : []) {
    if (!isPlainObject(blocker) || !boundedString(blocker.source, 60) || !boundedString(blocker.code, 120) ||
      !boundedString(blocker.message, WS22_LIMITS.maxMessageChars)) {
      errors.push(makeError({ code: 'invalid_handoff_blocker', path: 'blockers', message: 'Blocker requires source, code and bounded message' }));
    }
  }
  const reviewer = handoff.reviewer;
  if (!isPlainObject(reviewer) || reviewer.independent !== true ||
    !boundedString(reviewer.identity, 160) || reviewer.identity === 'implementer' ||
    !Array.isArray(reviewer.capabilities) || !WS22_REVIEWER.capabilities.every(capability => reviewer.capabilities.includes(capability))) {
    errors.push(makeError({ code: 'invalid_independent_reviewer', path: 'reviewer', message: 'Handoff requires the independent read-only reviewer identity' }));
  }
  if (!Array.isArray(handoff.reviewedAreas) || handoff.reviewedAreas.length !== WS22_REVIEW_AREA_IDS.length) {
    errors.push(makeError({ code: 'missing_reviewed_areas', path: 'reviewedAreas', message: 'Handoff must summarize all nine reviewed areas' }));
  } else {
    const ids = handoff.reviewedAreas.map(entry => entry?.id);
    if (canonicalJson(ids) !== canonicalJson(WS22_REVIEW_AREA_IDS)) {
      errors.push(makeError({ code: 'reviewed_area_ids_mismatch', path: 'reviewedAreas', message: 'Handoff reviewed areas must follow the WS22 area order' }));
    }
    for (const entry of handoff.reviewedAreas) {
      if (!isPlainObject(entry) || typeof entry.ok !== 'boolean' || !boundedString(entry.title, 300) ||
        !Number.isInteger(entry.checkCount) || !Number.isInteger(entry.passed) || !Number.isInteger(entry.failed) ||
        entry.passed + entry.failed !== entry.checkCount || entry.ok !== (entry.failed === 0)) {
        errors.push(makeError({ code: 'invalid_reviewed_area', path: 'reviewedAreas.' + String(entry?.id), message: 'Reviewed area summary counts are inconsistent' }));
      }
    }
  }
  const sections = handoff.releaseSections;
  if (!isPlainObject(sections)) {
    errors.push(makeError({ code: 'missing_release_sections', path: 'releaseSections', message: 'Handoff requires releaseSections' }));
  } else {
    for (const key of ['verified', 'limitations', 'integrationSteps', 'commands', 'ownerReleaseChecklist']) {
      if (!Array.isArray(sections[key]) || sections[key].length === 0) {
        errors.push(makeError({ code: 'missing_handoff_section', path: 'releaseSections.' + key, message: 'Handoff section requires non-empty ' + key }));
      }
    }
    const evidence = sections.evidence;
    if (!isPlainObject(evidence) ||
      !isHex64(evidence.reviewDigest) || !isHex64(evidence.performanceDigest) ||
      !isHex16(evidence.matrixDigest) ||
      !isHex64(evidence.ws20CatalogDigest) || !isHex64(evidence.ws20ConfigDigest) ||
      !isHex64(evidence.ws20RegistryDigest) || !isHex64(evidence.ws20PreviewDigest) ||
      !isHex64(evidence.ws17RegistryDigest) || !isHex64(evidence.ws17CatalogDigest)) {
      errors.push(makeError({ code: 'invalid_handoff_evidence', path: 'releaseSections.evidence', message: 'Handoff evidence section requires pinned review, performance, matrix and catalog digests' }));
    }
    if (isPlainObject(sections.evidence) && isHex64(handoff.reviewDigest) && sections.evidence.reviewDigest !== handoff.reviewDigest) {
      errors.push(makeError({ code: 'handoff_evidence_digest_mismatch', path: 'releaseSections.evidence.reviewDigest', message: 'Handoff evidence review digest must match reviewDigest' }));
    }
    if (isPlainObject(sections.evidence) && isHex64(handoff.performance?.performanceDigest) &&
      sections.evidence.performanceDigest !== handoff.performance.performanceDigest) {
      errors.push(makeError({ code: 'handoff_evidence_digest_mismatch', path: 'releaseSections.evidence.performanceDigest', message: 'Handoff evidence performance digest must match the performance summary' }));
    }
  }
  if (isPlainObject(sections) && Array.isArray(handoff.reviewedAreas)) {
    const rows = handoff.reviewedAreas.map(entry => ({
      area: entry?.id, title: entry?.title, ok: entry?.ok, passed: entry?.passed, checkCount: entry?.checkCount
    }));
    if (canonicalJson(sections.verified) !== canonicalJson(rows)) {
      errors.push(makeError({ code: 'handoff_verified_mismatch', path: 'releaseSections.verified', message: 'Verified rows must match the reviewed areas' }));
    }
  }
  if (isPlainObject(sections?.evidence)) {
    for (const key of Object.keys(sections.evidence).filter(name => /^ws(17|20)/.test(name))) {
      if (sections.evidence[key] !== handoff.measuredCatalogRevision?.[key]) {
        errors.push(makeError({ code: 'handoff_evidence_digest_mismatch', path: 'releaseSections.evidence.' + key, message: 'Handoff catalog pin must match the measured catalog revision' }));
      }
    }
  }
  if (!isPlainObject(handoff.performance)) {
    errors.push(makeError({ code: 'missing_handoff_performance', path: 'performance', message: 'Handoff requires the performance summary' }));
  } else if (handoff.performance.targets?.lighthousePerformanceMin !== WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin ||
    handoff.performance.targets?.lcpMsMax !== WS22_PERFORMANCE_TARGETS.lcpMsMax ||
    handoff.performance.targets?.clsMax !== WS22_PERFORMANCE_TARGETS.clsMax ||
    handoff.performance.targets?.formFactor !== WS22_PERFORMANCE_TARGETS.formFactor) {
    errors.push(makeError({ code: 'handoff_performance_targets_mismatch', path: 'performance.targets', message: 'Handoff performance targets must match the fixed WS22 thresholds' }));
  }
  const review = opts.review;
  const performanceReport = opts.performanceReport;
  if (review !== undefined || performanceReport !== undefined) {
    if (!isPlainObject(review)) {
      errors.push(makeError({ code: 'invalid_review_option', path: 'options.review', message: 'Review option must be a review report object' }));
    } else {
      const reviewValidation = validateWs22ReviewReport(review, { performanceReport });
      if (!reviewValidation.ok) {
        errors.push(makeError({ code: 'handoff_review_invalid', path: 'review', message: reviewValidation.formattedErrors.slice(0, 2).join('; ') }));
      }
      if (handoff.reviewDigest !== review.reviewDigest) {
        errors.push(makeError({ code: 'handoff_review_digest_mismatch', path: 'reviewDigest', message: 'Handoff review digest does not match the supplied review report' }));
      }
      if (canonicalJson(handoff.measuredCatalogRevision) !== canonicalJson(review.catalogRevision)) {
        errors.push(makeError({ code: 'handoff_revision_mismatch', path: 'measuredCatalogRevision', message: 'Handoff catalog revision does not match the supplied review report' }));
      }
      if (isPlainObject(review.areas) && canonicalJson(handoff.reviewedAreas) !== canonicalJson(reviewedAreasSummary(review))) {
        errors.push(makeError({ code: 'handoff_areas_mismatch', path: 'reviewedAreas', message: 'Handoff reviewed areas do not match the supplied review report' }));
      }
      if (canonicalJson(handoff.ws21Gate) !== canonicalJson(review.ws21Gate)) {
        errors.push(makeError({ code: 'handoff_ws21_gate_mismatch', path: 'ws21Gate', message: 'Handoff WS21 gate does not match the supplied review report' }));
      }
      if (handoff.performance?.performanceDigest !== review.performance?.performanceDigest ||
        canonicalJson(handoff.performance?.summary) !== canonicalJson(review.performance?.summary) ||
        canonicalJson(handoff.performance?.exceptions) !== canonicalJson(review.performance?.exceptions)) {
        errors.push(makeError({ code: 'handoff_performance_mismatch', path: 'performance', message: 'Handoff performance summary does not match the supplied review report' }));
      }
      if (isPlainObject(performanceReport) && Array.isArray(performanceReport.pages) &&
        canonicalJson(handoff.performance?.pages) !== canonicalJson(compactPerformance({ ...review.performance, pages: performanceReport.pages }).pages)) {
        errors.push(makeError({ code: 'handoff_performance_pages_mismatch', path: 'performance.pages', message: 'Handoff performance pages do not match the supplied performance report' }));
      }
      const performanceValidation = validateWs22PerformanceReport(performanceReport, {
        expectedCatalogRevision: review.catalogRevision
      });
      const expectedBlockers = computeBlockers(review, reviewValidation, performanceValidation);
      const expectedReady = expectedBlockers.length === 0 && review.ok === true;
      if (handoff.status !== (expectedReady ? 'ready-for-owner-release-review' : 'blocked')) {
        errors.push(makeError({ code: 'handoff_status_mismatch', path: 'status', message: 'Handoff status must be recomputed from the review and performance evidence' }));
      }
      if (canonicalJson(handoff.blockers) !== canonicalJson(expectedBlockers)) {
        errors.push(makeError({ code: 'handoff_blockers_mismatch', path: 'blockers', message: 'Handoff blockers must match the recomputed review and performance state' }));
      }
      if (reviewValidation.ok && canonicalJson(handoff.releaseSections) !==
        canonicalJson(buildWs22ReleaseHandoff({ review, performanceReport }).releaseSections)) {
        errors.push(makeError({ code: 'handoff_release_sections_mismatch', path: 'releaseSections', message: 'Handoff release sections must match the supplied review and performance evidence' }));
      }
      const expectedAccepted = expectedReady ? review.catalogRevision : null;
      if (canonicalJson(handoff.acceptedCatalogRevision) !== canonicalJson(expectedAccepted)) {
        errors.push(makeError({ code: 'handoff_accepted_revision_mismatch', path: 'acceptedCatalogRevision', message: 'Handoff accepted revision must match the recomputed readiness state' }));
      }
    }
  }
  if (opts.expectedCatalogRevision !== undefined && isPlainObject(opts.expectedCatalogRevision)) {
    for (const key of Object.keys(opts.expectedCatalogRevision)) {
      if (canonicalJson(handoff.measuredCatalogRevision?.[key]) !== canonicalJson(opts.expectedCatalogRevision[key]) ||
        (readiness && canonicalJson(handoff.acceptedCatalogRevision?.[key]) !== canonicalJson(opts.expectedCatalogRevision[key]))) {
        errors.push(makeError({ code: 'stale_catalog_revision', path: 'catalogRevision.' + key, message: 'Handoff catalog revision does not match the expected measured revision' }));
      }
    }
  }
  if (opts.expectedMatrixDigest !== undefined && handoff.releaseSections?.evidence?.matrixDigest !== opts.expectedMatrixDigest) {
    errors.push(makeError({ code: 'stale_matrix_digest', path: 'releaseSections.evidence.matrixDigest', message: 'Handoff matrix digest is stale' }));
  }
  const expectedDigest = computeWs22HandoffDigest(handoff);
  if (!isHex64(handoff.handoffDigest)) {
    errors.push(makeError({ code: 'missing_handoff_digest', path: 'handoffDigest', message: 'Handoff requires a 64-character handoffDigest' }));
  } else if (handoff.handoffDigest !== expectedDigest) {
    errors.push(makeError({ code: 'handoff_digest_mismatch', path: 'handoffDigest', message: 'Handoff digest does not match its content' }));
  }
  if (JSON.stringify(handoff).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'handoff', message: 'Handoff must not contain scopeKey' }));
  }
  return finalizeValidation(errors, {
    ok: errors.length === 0,
    status: handoff.status,
    handoffDigest: typeof handoff.handoffDigest === 'string' ? handoff.handoffDigest : null,
    acceptedCatalogRevision: handoff.acceptedCatalogRevision ?? null
  });
}

function performanceLine(page) {
  if (!page.measured || !page.metrics) {
    return '| `' + page.id + '` | unmeasured | — | — | — | ' + (page.exceptions?.[0]?.reason ?? 'unmeasured') + ' |';
  }
  return '| `' + page.id + '` | ' + roundTo(page.metrics.lighthousePerformanceScore, 2) +
    ' | ' + roundTo(page.metrics.lcpMs, 2) + ' ms | ' + roundTo(page.metrics.cls, 4) +
    ' | ' + page.metrics.totalByteWeight + ' B | ' + page.status + ' |';
}

export function renderWs22ReleaseHandoffMarkdown(handoff) {
  const lines = [];
  lines.push('# WS22 Release Handoff — M4 Industry Presets, Multi-page Content, Catalog and Visual QA');
  lines.push('');
  lines.push('> ' + handoff.notice);
  lines.push('');
  lines.push('- **Status:** `' + handoff.status + '`');
  lines.push('- **Self-approved:** `' + handoff.selfApproved + '`');
  lines.push('- **Owner release approval required:** `' + handoff.ownerReleaseApprovalRequired + '`');
  lines.push('- **Acceptance recorded:** `' + handoff.acceptanceRecorded + '`');
  lines.push('- **Handoff digest:** `' + handoff.handoffDigest + '`');
  lines.push('- **Review digest:** `' + handoff.reviewDigest + '`');
  lines.push('- **Matrix digest:** `' + handoff.releaseSections.evidence.matrixDigest + '`');
  lines.push('');
  lines.push('## Accepted catalog revision');
  lines.push('');
  const revision = handoff.acceptedCatalogRevision ?? handoff.measuredCatalogRevision;
  if (!revision) {
    lines.push('No catalog revision measured.');
  } else {
    lines.push('| Field | Digest / value |');
    lines.push('| --- | --- |');
    lines.push('| WS17 registry | `' + revision.ws17RegistryDigest + '` |');
    lines.push('| WS17 catalog | `' + revision.ws17CatalogDigest + '` |');
    lines.push('| WS20 catalog | `' + revision.ws20CatalogDigest + '` |');
    lines.push('| WS20 config | `' + revision.ws20ConfigDigest + '` |');
    lines.push('| WS20 registry | `' + revision.ws20RegistryDigest + '` |');
    lines.push('| WS20 preview | `' + revision.ws20PreviewDigest + '` |');
    lines.push('| Catalog size | ' + revision.variantCount + ' variants / ' + revision.familyCount + ' families |');
    lines.push('| Bundled examples | ' + (revision.bundledSiteIds ?? []).map(id => '`' + id + '`').join(', ') + ' |');
  }
  lines.push('');
  lines.push('## Independent integration review');
  lines.push('');
  lines.push('Reviewer: `' + handoff.reviewer.identity + '` (independent: `' + handoff.reviewer.independent + '`)');
  lines.push('');
  lines.push('| Area | Result | Checks |');
  lines.push('| --- | --- | --- |');
  for (const area of handoff.reviewedAreas) {
    lines.push('| ' + area.title + ' (`' + area.id + '`) | ' + (area.ok ? 'PASS' : 'FAIL') + ' | ' + area.passed + '/' + area.checkCount + ' |');
  }
  lines.push('');
  lines.push('## WS21 visual and accessibility gate');
  lines.push('');
  lines.push('- Accepted status: `' + (handoff.ws21Gate?.acceptedStatus ?? 'missing') + '`');
  lines.push('- Accepted exact revision: `' + (handoff.ws21Gate?.acceptedCatalogRevision ? 'matches measured revision' : 'none') + '`');
  lines.push('- Blockers: ' + (handoff.ws21Gate?.blockerCount ?? 'n/a'));
  lines.push('');
  lines.push('## Measured mobile performance');
  lines.push('');
  lines.push('- Targets: mobile Lighthouse performance >= ' + WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin +
    ', LCP <= ' + WS22_PERFORMANCE_TARGETS.lcpMsMax + ' ms, CLS <= ' + WS22_PERFORMANCE_TARGETS.clsMax + '.');
  lines.push('- Result: `' + (handoff.performance?.status ?? 'missing') + '` · performance digest `' + (handoff.performance?.performanceDigest ?? 'none') + '`');
  lines.push('');
  lines.push('| Representative landing page | Lighthouse | LCP | CLS | Bytes | Status |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const page of handoff.performance?.pages ?? []) {
    lines.push(performanceLine(page));
  }
  lines.push('');
  if ((handoff.performance?.exceptions ?? []).length === 0) {
    lines.push('No performance exceptions recorded.');
  } else {
    lines.push('### Recorded exceptions');
    lines.push('');
    for (const exception of handoff.performance.exceptions) {
      lines.push('- `' + exception.pageId + '` · `' + exception.metric + '`: ' +
        (exception.metric === 'measurement'
          ? exception.reason
          : 'measured ' + exception.measured + ' misses ' + exception.operator + ' ' + exception.threshold + ' (' + exception.reason + ')'));
    }
  }
  lines.push('');
  if ((handoff.blockers ?? []).length > 0) {
    lines.push('## Blockers');
    lines.push('');
    for (const blocker of handoff.blockers) {
      lines.push('- `' + blocker.source + '/' + blocker.code + '`: ' + blocker.message);
    }
    lines.push('');
  }
  lines.push('## Verified evidence');
  lines.push('');
  for (const item of handoff.releaseSections.verified) {
    lines.push('- `' + item.area + '`: ' + (item.ok ? 'PASS' : 'FAIL') + ' (' + item.passed + '/' + item.checkCount + ')');
  }
  lines.push('');
  lines.push('## Limitations and residual risks');
  lines.push('');
  for (const item of handoff.releaseSections.limitations) lines.push('- ' + item);
  lines.push('');
  lines.push('## Integration steps for the wiring stream');
  lines.push('');
  for (const step of handoff.releaseSections.integrationSteps) {
    lines.push('- `' + step.file + '` (' + step.action + '): ' + step.what);
  }
  lines.push('');
  lines.push('## Reproduce and verify');
  lines.push('');
  lines.push('```sh');
  for (const command of handoff.releaseSections.commands) lines.push(command);
  lines.push('```');
  lines.push('');
  lines.push('## Owner release checklist');
  lines.push('');
  for (const item of handoff.releaseSections.ownerReleaseChecklist) lines.push('- [ ] ' + item);
  lines.push('');
  return lines.join('\n');
}
