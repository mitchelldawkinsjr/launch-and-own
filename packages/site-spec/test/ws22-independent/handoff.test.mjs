// WS22 release handoff builder/validator/renderer tests (M4 hub #313, work
// thread #383). Verifies readiness, blocked exceptions, digest binding and
// that the handoff never self-approves or records acceptance.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws22 from '../../src/ws22-independent/index.mjs';
import { ws20 } from '../../src/ws22-independent/repository.mjs';
import { collectWs22Snapshot, readWs22Evidence } from '../../src/ws22-independent/cli.mjs';
import * as ws21 from '../../src/ws21-run/index.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const snapshot = collectWs22Snapshot();
const evidence = readWs22Evidence();
const performanceReport = evidence.performanceReport;
const review = ws22.buildWs22Review({ snapshot, performanceReport });
const handoff = ws22.buildWs22ReleaseHandoff({ review, performanceReport });
const preview = ws20.composeWs20Preview();
const landingPages = ws22.buildWs22LandingPages(preview);
const matrix = ws21.buildWs21Matrix();

function unmeasuredReport() {
  const policy = ws22.WS22_PERFORMANCE_CONDITIONS_POLICY;
  const reason = 'chromium_unavailable: test records unmeasured exceptions';
  const pages = landingPages.map(landing => ({
    id: landing.id,
    siteId: landing.siteId,
    pageId: landing.pageId,
    urlPath: landing.urlPath,
    localPath: landing.localPath,
    pageSha256: landing.pageSha256,
    measured: false,
    status: 'unmeasured',
    metrics: null,
    checks: null,
    exceptions: [{
      metric: 'measurement',
      measured: null,
      threshold: 'lighthouse-mobile',
      operator: null,
      reason
    }],
    unmeasuredReason: reason,
    runs: []
  }));
  const summary = ws22.buildWs22PerformanceSummary(pages);
  const report = {
    schema: ws22.WS22_PERFORMANCE_SCHEMA,
    version: ws22.WS22_PERFORMANCE_VERSION,
    ok: summary.targetMet,
    notice: ws22.WS22_NOTICE,
    catalogRevision: matrix.catalogRevision,
    matrixDigest: matrix.matrixDigest,
    targets: {
      tool: ws22.WS22_PERFORMANCE_TARGETS.tool,
      lighthousePerformanceMin: ws22.WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin,
      lcpMsMax: ws22.WS22_PERFORMANCE_TARGETS.lcpMsMax,
      clsMax: ws22.WS22_PERFORMANCE_TARGETS.clsMax,
      formFactor: ws22.WS22_PERFORMANCE_TARGETS.formFactor,
      representativePageIds: [...ws22.WS22_PERFORMANCE_TARGETS.representativePageIds]
    },
    conditions: {
      tool: 'lighthouse',
      toolAvailable: false,
      lighthouseVersion: policy.lighthouseVersion,
      formFactor: policy.formFactor,
      screenEmulation: { ...policy.screenEmulation },
      throttlingMethod: policy.throttlingMethod,
      throttling: { ...policy.throttling },
      runsPerPage: policy.runsPerPage,
      server: { ...policy.server },
      recordedAt: '2026-12-30T00:00:00.000Z',
      command: 'node packages/site-spec/test/ws22-independent/performance-qa.mjs',
      nodeVersion: 'v24.21.0',
      platform: 'test-platform',
      cpuModel: 'test-cpu',
      browserUserAgent: 'unavailable',
      networkUserAgent: 'unavailable',
      pageSource: 'WS20 local preview bundle served read-only from a loopback temporary directory'
    },
    pages,
    exceptions: pages.flatMap(page => page.exceptions.map(exception => ({ pageId: page.id, ...exception }))),
    summary
  };
  report.performanceDigest = ws22.computeWs22PerformanceDigest(report);
  return report;
}

test('handoff is ready for owner release review, digest-bound and never self-approving', () => {
  assert.equal(handoff.schema, ws22.WS22_HANDOFF_SCHEMA);
  assert.equal(handoff.version, ws22.WS22_HANDOFF_VERSION);
  assert.equal(handoff.status, 'ready-for-owner-release-review', JSON.stringify(handoff.blockers));
  assert.equal(handoff.selfApproved, false);
  assert.equal(handoff.ownerReleaseApprovalRequired, true);
  assert.equal(handoff.acceptanceRecorded, false);
  assert.deepEqual(handoff.blockers, []);
  assert.deepEqual(handoff.acceptedCatalogRevision, review.catalogRevision);
  assert.deepEqual(handoff.measuredCatalogRevision, review.catalogRevision);
  assert.equal(handoff.reviewDigest, review.reviewDigest);
  assert.equal(handoff.performance.performanceDigest, performanceReport.performanceDigest);
  assert.equal(handoff.performance.status, 'target-met');
  assert.equal(handoff.reviewedAreas.length, 9);
  assert.equal(handoff.releaseSections.verified.length, 9);
  assert.ok(handoff.releaseSections.limitations.length >= 5);
  assert.ok(handoff.releaseSections.integrationSteps.length >= 2);
  assert.ok(handoff.releaseSections.commands.includes('npm --prefix packages/site-spec test'));
  assert.ok(handoff.releaseSections.ownerReleaseChecklist.length >= 3);
  assert.match(handoff.notice, /not granted by this handoff/i);
  assert.equal(handoff.releaseSections.evidence.ws20PreviewDigest, review.catalogRevision.ws20PreviewDigest);
  assert.match(handoff.handoffDigest, /^[a-f0-9]{64}$/);
  assert.equal(ws22.computeWs22HandoffDigest(handoff), handoff.handoffDigest);

  const validation = ws22.validateWs22ReleaseHandoff(handoff, {
    review,
    performanceReport,
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.status, 'ready-for-owner-release-review');
  assert.deepEqual(validation.acceptedCatalogRevision, matrix.catalogRevision);

  const markdown = ws22.renderWs22ReleaseHandoffMarkdown(handoff);
  assert.equal(markdown, ws22.renderWs22ReleaseHandoffMarkdown(clone(handoff)));
  assert.match(markdown, /# WS22 Release Handoff/);
  assert.match(markdown, /ready-for-owner-release-review/);
  assert.match(markdown, /owner release approval.*not granted/i);
  assert.match(markdown, /does not record owner approval/i);
  assert.match(markdown, /Accepted catalog revision/);
  assert.match(markdown, /Measured mobile performance/);
  assert.match(markdown, /Owner release checklist/);
  assert.match(markdown, /Limitations and residual risks/);
  assert.match(markdown, new RegExp(handoff.handoffDigest));
});

test('unmeasured performance records exceptions and blocks handoff without accepting a revision', () => {
  const report = unmeasuredReport();
  const blockedReview = ws22.buildWs22Review({ snapshot, performanceReport: report });
  assert.equal(blockedReview.ok, false);
  assert.equal(blockedReview.performance.validationOk, true);
  assert.equal(blockedReview.performance.targetMet, false);
  assert.equal(blockedReview.performance.ok, false);
  assert.equal(blockedReview.performance.exceptions.length, 6);
  assert.equal(blockedReview.areas.performance.ok, false);

  const blocked = ws22.buildWs22ReleaseHandoff({ review: blockedReview, performanceReport: report });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.acceptedCatalogRevision, null);
  assert.equal(blocked.selfApproved, false);
  assert.equal(blocked.acceptanceRecorded, false);
  assert.ok(blocked.blockers.some(blocker => blocker.code === 'performance_unmeasured'));
  assert.ok(blocked.blockers.some(blocker => blocker.code === 'review_check_failed'));

  const validation = ws22.validateWs22ReleaseHandoff(blocked, {
    review: blockedReview,
    performanceReport: report
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.status, 'blocked');
  assert.equal(validation.acceptedCatalogRevision, null);

  const markdown = ws22.renderWs22ReleaseHandoffMarkdown(blocked);
  assert.match(markdown, /blocked/);
  assert.match(markdown, /Recorded exceptions/);
  assert.match(markdown, /Blockers/);
  assert.match(markdown, /unmeasured/);
});

test('handoff validator refuses verified rows and catalog pins that contradict the review', () => {
  const options = {
    review,
    performanceReport,
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest
  };
  // The first two are self-contradictions, so they are refused with no options too.
  const cases = [
    ['handoff_verified_mismatch', [options, undefined], draft => { draft.releaseSections.verified[0].ok = false; }],
    ['handoff_evidence_digest_mismatch', [options, undefined], draft => { draft.releaseSections.evidence.ws20CatalogDigest = '0'.repeat(64); }],
    ['handoff_release_sections_mismatch', [options], draft => { draft.releaseSections.limitations.pop(); }]
  ];
  for (const [code, suppliedList, mutate] of cases) {
    const draft = clone(handoff);
    mutate(draft);
    draft.handoffDigest = ws22.computeWs22HandoffDigest(draft);
    for (const supplied of suppliedList) {
      const result = ws22.validateWs22ReleaseHandoff(draft, supplied);
      assert.equal(result.ok, false, code);
      assert.ok(result.errors.some(entry => entry.code === code), code);
    }
  }
  assert.equal(ws22.validateWs22ReleaseHandoff(handoff, options).ok, true);
});

test('handoff validator refuses self-approval, acceptance claims, stale revisions and tampering', () => {
  const selfApproved = clone(handoff);
  selfApproved.selfApproved = true;
  selfApproved.handoffDigest = ws22.computeWs22HandoffDigest(selfApproved);
  const selfResult = ws22.validateWs22ReleaseHandoff(selfApproved);
  assert.equal(selfResult.ok, false);
  assert.ok(selfResult.errors.some(entry => entry.code === 'handoff_self_approval'));

  const accepted = clone(handoff);
  accepted.acceptanceRecorded = true;
  accepted.handoffDigest = ws22.computeWs22HandoffDigest(accepted);
  const acceptedResult = ws22.validateWs22ReleaseHandoff(accepted);
  assert.equal(acceptedResult.ok, false);
  assert.ok(acceptedResult.errors.some(entry => entry.code === 'handoff_records_acceptance'));

  const missingOwner = clone(handoff);
  missingOwner.ownerReleaseApprovalRequired = false;
  missingOwner.handoffDigest = ws22.computeWs22HandoffDigest(missingOwner);
  const ownerResult = ws22.validateWs22ReleaseHandoff(missingOwner);
  assert.equal(ownerResult.ok, false);
  assert.ok(ownerResult.errors.some(entry => entry.code === 'owner_approval_requirement_missing'));

  const tampered = clone(handoff);
  tampered.acceptedCatalogRevision.ws20PreviewDigest = '0'.repeat(64);
  tampered.handoffDigest = ws22.computeWs22HandoffDigest(tampered);
  const tamperedResult = ws22.validateWs22ReleaseHandoff(tampered, {
    review,
    performanceReport,
    expectedCatalogRevision: matrix.catalogRevision
  });
  assert.equal(tamperedResult.ok, false);
  assert.ok(tamperedResult.errors.some(entry => entry.code === 'stale_catalog_revision'));

  const staleMatrix = ws22.validateWs22ReleaseHandoff(handoff, {
    review,
    performanceReport,
    expectedMatrixDigest: '0'.repeat(16)
  });
  assert.equal(staleMatrix.ok, false);
  assert.ok(staleMatrix.errors.some(entry => entry.code === 'stale_matrix_digest'));

  const badDigest = clone(handoff);
  badDigest.handoffDigest = '0'.repeat(64);
  const digestResult = ws22.validateWs22ReleaseHandoff(badDigest);
  assert.equal(digestResult.ok, false);
  assert.ok(digestResult.errors.some(entry => entry.code === 'handoff_digest_mismatch'));

  const leaked = clone(handoff);
  leaked.scopeKey = 'secret';
  leaked.handoffDigest = ws22.computeWs22HandoffDigest(leaked);
  const leakResult = ws22.validateWs22ReleaseHandoff(leaked);
  assert.equal(leakResult.ok, false);
  assert.ok(leakResult.errors.some(entry => entry.code === 'scope_key_leak'));

  let calls = 0;
  assert.throws(() => ws22.buildWs22ReleaseHandoff({
    review,
    performanceReport,
    onReady: () => { calls += 1; }
  }), /Unknown buildWs22ReleaseHandoff option/);
  assert.throws(() => ws22.validateWs22ReleaseHandoff(handoff, {
    onValid: () => { calls += 1; }
  }), /Unknown validateWs22ReleaseHandoff option/);
  assert.equal(calls, 0);
});
