// WS21 QA evidence, independent visual-review and acceptance-gate validators.
// Pure ESM: no Node built-ins, DOM globals or network calls.

import {
  WS21_ACCESSIBILITY_TARGET,
  WS21_BROWSER_SCHEMA,
  WS21_BROWSER_VERSION,
  WS21_BUNDLED_EXAMPLE_IDS,
  WS21_CHECKS,
  WS21_INDUSTRY_DIRECTIONS,
  WS21_LIMITS,
  WS21_REVIEW_SCHEMA,
  WS21_REVIEW_VERSION,
  WS21_VIEWPORTS
} from './contract.mjs';
import { ws17 } from './repository.mjs';
import {
  boundedString,
  canonicalJson,
  checkOptions,
  digestText,
  finalizeValidation,
  freezeDeep,
  isHex64,
  isPlainObject,
  makeError
} from './shared.mjs';

const EXPECTED_VIEWPORT_WIDTHS = Object.freeze(WS21_VIEWPORTS.map(viewport => viewport.width));
const EXPECTED_TARGET_COUNTS = Object.freeze({ examples: 23, modulePreviews: 70, catalog: 1, total: 94 });
const INDUSTRY_EXAMPLE_IDS = Object.freeze(Object.keys(WS21_INDUSTRY_DIRECTIONS).map(id => 'industry-' + id));

function validateCatalogRevision(revision, errors, path) {
  if (!isPlainObject(revision)) {
    errors.push(makeError({ code: 'missing_catalog_revision', path, message: 'Evidence must pin the measured WS20 catalog revision' }));
    return;
  }
  for (const key of ['ws20CatalogDigest', 'ws20ConfigDigest', 'ws20RegistryDigest', 'ws20PreviewDigest']) {
    if (!isHex64(revision[key])) {
      errors.push(makeError({ code: 'invalid_catalog_digest', path: path + '.' + key, message: key + ' must be a 64-character digest' }));
    }
  }
  if (revision.variantCount !== 35 || revision.familyCount !== 18) {
    errors.push(makeError({ code: 'catalog_revision_count_mismatch', path, message: 'Catalog revision must record 35 variants / 18 families' }));
  }
  if (canonicalJson(revision.bundledSiteIds) !== canonicalJson([...WS21_BUNDLED_EXAMPLE_IDS])) {
    errors.push(makeError({ code: 'catalog_revision_sites_mismatch', path: path + '.bundledSiteIds', message: 'Catalog revision must pin the six bundled examples' }));
  }
}

function matchesExpectedCatalogRevision(revision, expected) {
  if (!isPlainObject(expected)) return true;
  return Object.keys(expected).every(key => canonicalJson(revision?.[key]) === canonicalJson(expected[key]));
}

export function validateWs21BrowserReport(report, options) {
  const opts = checkOptions(options, 'validateWs21BrowserReport', [
    'expectedCatalogRevision', 'expectedMatrixDigest'
  ]);
  const errors = [];
  if (!isPlainObject(report)) {
    return finalizeValidation([makeError({ code: 'invalid_report', path: 'report', message: 'Browser report must be an object' })]);
  }
  if (report.schema !== WS21_BROWSER_SCHEMA) {
    errors.push(makeError({ code: 'invalid_report_schema', path: 'schema', message: 'Invalid WS21 browser report schema' }));
  }
  if (report.version !== WS21_BROWSER_VERSION) {
    errors.push(makeError({ code: 'invalid_report_version', path: 'version', message: 'Unsupported WS21 browser report version' }));
  }
  if (!boundedString(report.notice, 600)) {
    errors.push(makeError({ code: 'missing_notice', path: 'notice', message: 'Report must carry the WS21 evidence notice' }));
  }
  validateCatalogRevision(report.catalogRevision, errors, 'catalogRevision');
  if (opts.expectedCatalogRevision !== undefined &&
    !matchesExpectedCatalogRevision(report.catalogRevision, opts.expectedCatalogRevision)) {
    errors.push(makeError({ code: 'stale_catalog_revision', path: 'catalogRevision', message: 'Report catalog revision does not match the expected measured revision' }));
  }
  if (!isHex64(report.catalogRevision?.ws20PreviewDigest)) {
    // already reported
  }
  if (opts.expectedMatrixDigest !== undefined && report.matrixDigest !== opts.expectedMatrixDigest) {
    errors.push(makeError({ code: 'stale_matrix_digest', path: 'matrixDigest', message: 'Report matrix digest is stale' }));
  }
  if (!isPlainObject(report.targets) ||
    report.targets.examples !== EXPECTED_TARGET_COUNTS.examples ||
    report.targets.modulePreviews !== EXPECTED_TARGET_COUNTS.modulePreviews ||
    report.targets.catalog !== EXPECTED_TARGET_COUNTS.catalog ||
    report.targets.total !== EXPECTED_TARGET_COUNTS.total) {
    errors.push(makeError({ code: 'target_count_mismatch', path: 'targets', message: 'Browser report must cover 23 example pages, 70 module previews and 1 catalog index' }));
  }
  if (canonicalJson(report.viewports?.map(viewport => viewport.width)) !== canonicalJson([...EXPECTED_VIEWPORT_WIDTHS])) {
    errors.push(makeError({ code: 'viewport_mismatch', path: 'viewports', message: 'Browser report must cover 375/768/1440 viewports' }));
  }
  if (report.auditCount !== EXPECTED_TARGET_COUNTS.total * EXPECTED_VIEWPORT_WIDTHS.length) {
    errors.push(makeError({ code: 'audit_count_mismatch', path: 'auditCount', message: 'Browser report must contain 282 audits (94 targets x 3 viewports)' }));
  }
  if (canonicalJson(report.checks) !== canonicalJson([...WS21_CHECKS])) {
    errors.push(makeError({ code: 'checks_mismatch', path: 'checks', message: 'Browser report checks must match the frozen WS21 check list' }));
  }
  if (!Array.isArray(report.audits)) {
    errors.push(makeError({ code: 'missing_audits', path: 'audits', message: 'Browser report requires an audits array' }));
  } else {
    const seen = new Set();
    const failureCounts = {};
    const violationRuleCounts = {};
    let passed = 0;
    let violationCount = 0;
    let retainedScreenshots = 0;
    for (let index = 0; index < report.audits.length; index += 1) {
      const audit = report.audits[index];
      const path = 'audits[' + index + ']';
      if (!isPlainObject(audit)) {
        errors.push(makeError({ code: 'invalid_audit', path, message: 'Audit entry must be an object' }));
        continue;
      }
      if (!['example', 'module', 'catalog'].includes(audit.kind)) {
        errors.push(makeError({ code: 'invalid_audit_kind', path: path + '.kind', message: 'Audit kind must be example, module or catalog' }));
      }
      const key = audit.targetId + '@' + audit.width;
      if (seen.has(key)) errors.push(makeError({ code: 'duplicate_audit', path, message: 'Duplicate audit target/viewport: ' + key }));
      seen.add(key);
      if (!EXPECTED_VIEWPORT_WIDTHS.includes(audit.width)) {
        errors.push(makeError({ code: 'invalid_audit_width', path: path + '.width', message: 'Audit width must be 375, 768 or 1440' }));
      }
      if (!isPlainObject(audit.checks)) {
        errors.push(makeError({ code: 'missing_checks', path: path + '.checks', message: 'Audit requires checks' }));
      } else {
        let auditPassed = true;
        for (const check of WS21_CHECKS) {
          if (typeof audit.checks[check] !== 'boolean') {
            errors.push(makeError({ code: 'missing_check', path: path + '.checks.' + check, message: 'Audit check must be boolean: ' + check }));
          } else if (audit.checks[check] !== true) {
            auditPassed = false;
            failureCounts[check] = (failureCounts[check] ?? 0) + 1;
          }
        }
        if (audit.passed !== auditPassed) {
          errors.push(makeError({ code: 'audit_passed_mismatch', path: path + '.passed', message: 'Audit passed flag does not match its check results' }));
        }
        if (auditPassed) passed += 1;
      }
      if (!isPlainObject(audit.screenshot) || !Number.isInteger(audit.screenshot.bytes) || !isHex64(audit.screenshot.sha256)) {
        errors.push(makeError({ code: 'missing_screenshot_metadata', path: path + '.screenshot', message: 'Audit requires screenshot bytes and sha256 metadata' }));
      } else if (audit.screenshot.retained === true) {
        retainedScreenshots += 1;
        if (typeof audit.screenshot.path !== 'string' || !audit.screenshot.path.startsWith('screenshots/')) {
          errors.push(makeError({ code: 'unsafe_screenshot_path', path: path + '.screenshot.path', message: 'Retained screenshot path must stay under screenshots/' }));
        }
      }
      if (audit.checks?.axeWcag22Aa === false) {
        if (!Array.isArray(audit.violations) || audit.violations.length === 0) {
          errors.push(makeError({ code: 'missing_axe_violations', path: path + '.violations', message: 'Failed axe check requires recorded violations' }));
        } else {
          for (const violation of audit.violations) {
            const nodeCount = Array.isArray(violation.nodes) ? violation.nodes.length : 0;
            violationRuleCounts[violation.id] = (violationRuleCounts[violation.id] ?? 0) + nodeCount;
            violationCount += nodeCount;
          }
        }
      }
    }
    if (report.auditCount !== report.audits.length) {
      errors.push(makeError({ code: 'audit_count_mismatch', path: 'auditCount', message: 'Audit count does not match the audits array length' }));
    }
    if (report.passedAudits !== passed || report.failedAudits !== report.audits.length - passed) {
      errors.push(makeError({ code: 'pass_count_mismatch', path: 'passedAudits', message: 'Passed/failed audit counts do not match the audits array' }));
    }
    if (canonicalJson(report.checkFailures ?? {}) !== canonicalJson(failureCounts)) {
      errors.push(makeError({ code: 'check_failure_count_mismatch', path: 'checkFailures', message: 'checkFailures does not match per-audit failures' }));
    }
    const accessibility = report.accessibility;
    if (!isPlainObject(accessibility) || accessibility.certificationClaim !== false || accessibility.automatedOnly !== true) {
      errors.push(makeError({ code: 'unsupported_accessibility_claim', path: 'accessibility', message: 'Accessibility evidence must stay automated-only and must not claim certification' }));
    } else {
      if (accessibility.violationCount !== violationCount) {
        errors.push(makeError({ code: 'violation_count_mismatch', path: 'accessibility.violationCount', message: 'Accessibility violation count does not match audits' }));
      }
      if (canonicalJson(accessibility.violationsByRule ?? {}) !== canonicalJson(violationRuleCounts)) {
        errors.push(makeError({ code: 'violation_rule_mismatch', path: 'accessibility.violationsByRule', message: 'violationsByRule does not match audits' }));
      }
      if (accessibility.target?.standard !== WS21_ACCESSIBILITY_TARGET.standard) {
        errors.push(makeError({ code: 'accessibility_target_mismatch', path: 'accessibility.target', message: 'Accessibility target must be WCAG 2.2 AA' }));
      }
    }
    const expectedFindings = Object.keys(failureCounts).length;
    if (!Array.isArray(report.findings)) {
      errors.push(makeError({ code: 'missing_findings', path: 'findings', message: 'Report requires a findings array' }));
    } else if (canonicalJson(report.findings.flatMap(finding => (finding?.targets ?? []).map(target => finding.check + '|' + target)).sort()) !==
      canonicalJson(report.audits.flatMap(audit => WS21_CHECKS.filter(check => audit?.checks?.[check] === false)
        .map(check => check + '|' + audit.targetId + '@' + audit.width)).sort())) {
      errors.push(makeError({ code: 'findings_mismatch', path: 'findings', message: 'Findings must group every failing check/target' }));
    }
    const expectedOk = expectedFindings === 0 && passed === report.audits.length;
    if (report.ok !== expectedOk) {
      errors.push(makeError({ code: 'report_ok_mismatch', path: 'ok', message: 'Report ok flag does not match recorded findings/audits' }));
    }
    if (report.screenshots?.retainedCount !== retainedScreenshots) {
      errors.push(makeError({ code: 'retained_screenshot_count_mismatch', path: 'screenshots.retainedCount', message: 'Retained screenshot count does not match audit metadata' }));
    }
  }
  if (JSON.stringify(report).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'report', message: 'Browser report must not contain scopeKey' }));
  }
  const reportDigest = isPlainObject(report) ? digestText(canonicalJson({
    catalogRevision: report.catalogRevision,
    matrixDigest: report.matrixDigest,
    auditCount: report.auditCount,
    passedAudits: report.passedAudits,
    findings: report.findings?.map(finding => ({
      id: finding.id,
      check: finding.check,
      targets: finding.targets
    })),
    accessibility: report.accessibility,
    contactSheets: report.contactSheets?.map(sheet => ({ path: sheet.path, sha256: sheet.sha256 }))
  })) : null;
  return finalizeValidation(errors, {
    ok: errors.length === 0,
    reportDigest,
    failedAudits: Array.isArray(report.audits) ? report.audits.filter(audit => audit.passed !== true).length : 0
  });
}

export function validateWs21VisualReview(review, options) {
  const opts = checkOptions(options, 'validateWs21VisualReview', [
    'report', 'expectedMatrixDigest', 'expectedCatalogRevision'
  ]);
  const errors = [];
  if (!isPlainObject(review)) {
    return finalizeValidation([makeError({ code: 'invalid_review', path: 'review', message: 'Visual review must be an object' })]);
  }
  if (review.schema !== WS21_REVIEW_SCHEMA) {
    errors.push(makeError({ code: 'invalid_review_schema', path: 'schema', message: 'Invalid WS21 visual review schema' }));
  }
  if (review.version !== WS21_REVIEW_VERSION) {
    errors.push(makeError({ code: 'invalid_review_version', path: 'version', message: 'Unsupported WS21 visual review version' }));
  }
  if (!isPlainObject(review.reviewer) ||
    !boundedString(review.reviewer.identity, 120) ||
    review.reviewer.independent !== true ||
    !Array.isArray(review.reviewer.capabilities) ||
    !review.reviewer.capabilities.includes('vision') ||
    review.reviewer.identity === 'implementer') {
    errors.push(makeError({ code: 'invalid_independent_reviewer', path: 'reviewer', message: 'Visual review requires an independent vision-capable reviewer identity' }));
  }
  if (!boundedString(review.method, WS21_LIMITS.maxNoteChars)) {
    errors.push(makeError({ code: 'missing_review_method', path: 'method', message: 'Visual review requires a method description' }));
  }
  validateCatalogRevision(review.catalogRevision, errors, 'catalogRevision');
  if (opts.expectedCatalogRevision !== undefined &&
    !matchesExpectedCatalogRevision(review.catalogRevision, opts.expectedCatalogRevision)) {
    errors.push(makeError({ code: 'stale_catalog_revision', path: 'catalogRevision', message: 'Visual review catalog revision is stale' }));
  }
  if (opts.expectedMatrixDigest !== undefined && review.matrixDigest !== opts.expectedMatrixDigest) {
    errors.push(makeError({ code: 'stale_matrix_digest', path: 'matrixDigest', message: 'Visual review matrix digest is stale' }));
  }
  const report = opts.report;
  if (report !== undefined) {
    if (!isPlainObject(report)) {
      errors.push(makeError({ code: 'invalid_report_option', path: 'report', message: 'report option must be a browser report object' }));
    } else {
      if (canonicalJson(review.catalogRevision) !== canonicalJson(report.catalogRevision)) {
        errors.push(makeError({ code: 'review_catalog_revision_mismatch', path: 'catalogRevision', message: 'Visual review does not match the browser report catalog revision' }));
      }
      if (review.matrixDigest !== report.matrixDigest) {
        errors.push(makeError({ code: 'review_matrix_digest_mismatch', path: 'matrixDigest', message: 'Visual review does not match the browser report matrix digest' }));
      }
      const reportSheets = (report.contactSheets ?? []).map(sheet => ({ path: sheet.path, sha256: sheet.sha256 }));
      if (canonicalJson(review.inspection?.contactSheets ?? []) !== canonicalJson(reportSheets)) {
        errors.push(makeError({ code: 'review_sheets_mismatch', path: 'inspection.contactSheets', message: 'Visual review must bind to the exact contact sheet digests in the browser report' }));
      }
    }
  }
  if (!Array.isArray(review.examples)) {
    errors.push(makeError({ code: 'missing_example_reviews', path: 'examples', message: 'Visual review requires per-example verdicts' }));
  } else {
    const ids = review.examples.map(entry => entry?.id);
    if (canonicalJson(ids) !== canonicalJson([...WS21_BUNDLED_EXAMPLE_IDS])) {
      errors.push(makeError({ code: 'example_review_ids_mismatch', path: 'examples', message: 'Visual review must list each bundled example exactly once in order' }));
    }
    for (const entry of review.examples) {
      if (!entry || !['pass', 'needs-fix'].includes(entry.verdict)) {
        errors.push(makeError({ code: 'invalid_example_verdict', path: 'examples', message: 'Example verdict must be pass or needs-fix: ' + String(entry?.id) }));
        continue;
      }
      if (!boundedString(entry.notes, WS21_LIMITS.maxNoteChars)) {
        errors.push(makeError({ code: 'missing_example_notes', path: 'examples.' + entry.id + '.notes', message: 'Example review requires bounded notes' }));
      }
      if (INDUSTRY_EXAMPLE_IDS.includes(entry.id)) {
        // false is an honest, valid verdict (it blocks); only an uncompared or contradictory entry is invalid.
        if (typeof entry.directionMatch !== 'boolean' || (entry.verdict === 'pass' && !entry.directionMatch)) {
          errors.push(makeError({ code: 'visual_direction_mismatch', path: 'examples.' + entry.id + '.directionMatch', message: 'Industry example must record its direction comparison and cannot pass on a mismatch' }));
        }
        if (!boundedString(entry.direction, WS21_LIMITS.maxNoteChars)) {
          errors.push(makeError({ code: 'missing_direction_reference', path: 'examples.' + entry.id + '.direction', message: 'Industry example review must quote the approved direction it was compared against' }));
        }
      }
    }
  }
  if (!Array.isArray(review.variants)) {
    errors.push(makeError({ code: 'missing_variant_reviews', path: 'variants', message: 'Visual review requires per-variant verdicts' }));
  } else {
    const expectedIds = [...ws17.WS17_VARIANT_IDS];
    const ids = review.variants.map(entry => entry?.id);
    if (canonicalJson(ids) !== canonicalJson(expectedIds)) {
      errors.push(makeError({ code: 'variant_review_ids_mismatch', path: 'variants', message: 'Visual review must cover all 35 WS17 variants exactly once in order' }));
    }
    for (const entry of review.variants) {
      if (!entry || !['pass', 'needs-fix'].includes(entry.verdict)) {
        errors.push(makeError({ code: 'invalid_variant_verdict', path: 'variants', message: 'Variant verdict must be pass or needs-fix: ' + String(entry?.id) }));
      }
      if (!boundedString(entry?.notes, WS21_LIMITS.maxNoteChars)) {
        errors.push(makeError({ code: 'missing_variant_notes', path: 'variants.' + entry?.id + '.notes', message: 'Variant review requires bounded notes' }));
      }
    }
  }
  const findings = Array.isArray(review.findings) ? review.findings : [];
  if (!Array.isArray(review.findings)) {
    errors.push(makeError({ code: 'missing_review_findings', path: 'findings', message: 'Visual review requires a findings array' }));
  } else if (findings.length > WS21_LIMITS.maxReviewFindings) {
    errors.push(makeError({ code: 'too_many_review_findings', path: 'findings', message: 'Visual review exceeds the finding limit' }));
  }
  for (let index = 0; index < findings.length; index += 1) {
    const finding = findings[index];
    if (!isPlainObject(finding) ||
      !['serious', 'minor'].includes(finding.severity) ||
      !['open', 'resolved', 'upstream'].includes(finding.status ?? 'open') ||
      !boundedString(finding.target, 160) ||
      !boundedString(finding.observation, WS21_LIMITS.maxNoteChars) ||
      !boundedString(finding.evidence, WS21_LIMITS.maxNoteChars)) {
      errors.push(makeError({ code: 'invalid_review_finding', path: 'findings[' + index + ']', message: 'Review finding requires severity, target, observation, evidence and status' }));
    }
  }
  const examplesOk = Array.isArray(review.examples) &&
    review.examples.every(entry => entry?.verdict === 'pass' &&
      (!INDUSTRY_EXAMPLE_IDS.includes(entry?.id) || entry.directionMatch === true));
  const variantsOk = Array.isArray(review.variants) && review.variants.every(entry => entry?.verdict === 'pass');
  const openSerious = findings.filter(finding => finding?.severity === 'serious' && (finding.status ?? 'open') === 'open');
  const computedStatus = examplesOk && variantsOk && openSerious.length === 0 ? 'accepted' : 'blocked';
  if (review.status !== computedStatus) {
    errors.push(makeError({ code: 'review_status_mismatch', path: 'status', message: 'Visual review status must be ' + computedStatus + ' based on verdicts and open serious findings' }));
  }
  if (review.notice === undefined || !boundedString(review.notice, 600)) {
    errors.push(makeError({ code: 'missing_notice', path: 'notice', message: 'Visual review must carry the WS21 notice' }));
  }
  return finalizeValidation(errors, {
    ok: errors.length === 0,
    status: computedStatus,
    openSeriousFindings: openSerious.length
  });
}

export function evaluateWs21Acceptance({ matrix, report, review, reviewValidation, reportValidation } = {}) {
  const blockers = [];
  if (!isPlainObject(matrix) || matrix.ok !== true) {
    blockers.push({ source: 'matrix', code: 'matrix_failed', message: 'Offline QA matrix did not pass' });
  }
  if (!isPlainObject(report)) {
    blockers.push({ source: 'browser', code: 'missing_browser_report', message: 'Browser report is required' });
  } else {
    const check = reportValidation ?? validateWs21BrowserReport(report, {
      expectedCatalogRevision: matrix?.catalogRevision,
      expectedMatrixDigest: matrix?.matrixDigest
    });
    if (!check.ok) blockers.push({ source: 'browser', code: 'invalid_browser_evidence', message: check.formattedErrors.join('; ') });
    for (const finding of report.findings ?? []) {
      blockers.push({
        source: 'browser',
        code: finding.check,
        target: finding.target,
        message: finding.check + ' failed on ' + finding.target
      });
    }
  }
  if (!isPlainObject(review)) {
    blockers.push({ source: 'visual-review', code: 'missing_visual_review', message: 'Independent visual review is required' });
  } else {
    const check = reviewValidation ?? validateWs21VisualReview(review, { report });
    if (!check.ok) blockers.push({ source: 'visual-review', code: 'invalid_visual_review', message: check.formattedErrors.join('; ') });
    if (check.status !== 'accepted') {
      blockers.push({ source: 'visual-review', code: 'visual_review_blocked', message: 'Independent visual review is not accepted' });
    }
  }
  const accepted = blockers.length === 0;
  return freezeDeep({
    ok: accepted,
    acceptedStatus: accepted ? 'accepted' : 'blocked',
    acceptedCatalogRevision: accepted ? matrix.catalogRevision : null,
    measuredCatalogRevision: matrix?.catalogRevision ?? null,
    blockerCount: blockers.length,
    blockers
  });
}
