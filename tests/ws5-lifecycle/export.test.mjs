// WS5 explicit data export for uninstall.
//
// The promise under test: before an uninstall destroys a resource the
// catalogue marks as holding customer data, the owner either holds a fresh
// verifiable export record covering exactly those resources, or gave the
// explicit data-deletion acknowledgement. The gate is belt and braces on top
// of WS2's manifest rule, it is re-asserted before every destructive dispatch,
// and it is fenced per tenant. The export itself runs through an injected
// server function and records digests and counts — never content.
//
// No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APPROVAL_IDS,
  FENCE,
  NOW,
  createLifecycleHarness,
  defaultExportData,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from './scenario.mjs';
import { formsConsentInputs } from '../ws4-orchestration/scenario.mjs';
import {
  DEFAULT_EXPORT_TTL_SECONDS,
  assertDataDisposalSafe,
  buildExportObligation,
  createExportLedger,
  dataDisposalResources,
  runDataExport,
  validateExportRecord
} from '../../onboarding/ws5-lifecycle/export.mjs';

function throwsCode(promise, code) {
  return assert.rejects(promise, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function throwsCodeSync(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

// A forms uninstall that deletes the customer D1 (and cascades its schema).
function formsUninstall(base, { deleteData = false, approvalDigest = 'd'.repeat(64) } = {}) {
  return makeUninstallManifest(base, {
    dispositions: {
      turnstile_widget: 'delete', database: 'delete', schema: 'cascade',
      worker: 'delete', site_connection: 'retain'
    },
    facts: { deleteData },
    approvalDigest
  });
}

// Drive a forms service from one Add click to a verified live state.
async function liveForms(h, { jobId, clickKey, approvalId }) {
  const manifest = makeManifest('forms');
  const begin = await h.manager.beginActivation({ jobId, manifest, snapshot: makeSnapshot(), clickKey });
  const consent = await h.consentFor(manifest, formsConsentInputs());
  const review = await h.manager.reviewJob({
    jobId, manifest, preflight: begin.report, approvalId, consent
  });
  const authorize = await h.manager.authorizeJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  const run = await h.manager.runJob({
    jobId, manifest, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected()
  });
  const verify = await h.manager.verifyJob({
    jobId, manifest, preflight: begin.report, approval: review.result.approvalRequest
  });
  assert.equal(verify.result.checkpoint.phase, 'live', 'the forms service must reach live');
  return { begin, review, manifest, consent };
}

test('the disposal obligation is derived from the manifest and the catalogue', () => {
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);
  assert.deepEqual(dataDisposalResources({ manifest: uninstall }), ['database']);

  // A retained database owes no disposal.
  const retained = makeUninstallManifest(base, {
    dispositions: {
      turnstile_widget: 'delete', database: 'retain', schema: 'retain',
      worker: 'delete', site_connection: 'retain'
    },
    approvalDigest: 'd'.repeat(64)
  });
  assert.deepEqual(dataDisposalResources({ manifest: retained }), []);

  // A service that holds no data never owes one.
  const zip = makeManifest('zip_launch');
  const zipUninstall = makeUninstallManifest(zip, {
    dispositions: {
      repository: 'retain', files: 'retain',
      pages_project: 'delete', analytics_site: 'delete'
    },
    approvalDigest: 'd'.repeat(64)
  });
  assert.deepEqual(dataDisposalResources({ manifest: zipUninstall }), []);
});

test('the review obligation tells the owner what destruction is on the table', () => {
  const base = makeManifest('forms');
  const obligation = buildExportObligation({ manifest: formsUninstall(base) });
  assert.equal(obligation.destructive, true);
  assert.equal(obligation.acknowledgementRequired, true);
  assert.equal(obligation.exportAvailable, true);
  assert.deepEqual(obligation.resourceKeys, ['database']);
  assert.equal(obligation.dataClassification, 'personal');
  assert.equal(obligation.retentionDays, 30);
  assert.equal(obligation.siteId, FENCE.site.id);

  const zip = makeManifest('zip_launch');
  const zipObligation = buildExportObligation({ manifest: makeUninstallManifest(zip, {
    dispositions: { repository: 'retain', files: 'retain', pages_project: 'delete', analytics_site: 'delete' },
    approvalDigest: 'd'.repeat(64)
  }) });
  assert.equal(zipObligation.destructive, false);
  assert.equal(zipObligation.acknowledgementRequired, false);
  assert.deepEqual(zipObligation.resourceKeys, []);
});

test('an export runs through the injected server function and records digests, never content', async () => {
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);
  const record = await runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: defaultExportData, now: NOW
  });
  assert.equal(record.service, 'forms');
  assert.deepEqual(record.resourceKeys, ['database']);
  assert.equal(record.delivery, 'Downloaded from your own provider account');
  assert.ok(record.digest.length === 64);
  assert.equal(record.bytes, 4096);
  assert.equal(record.fileCount, 3);
  assert.equal(record.exportedAt, NOW);
  assert.equal(record.expiresAt, NOW + DEFAULT_EXPORT_TTL_SECONDS);
  assert.ok(validateExportRecord(record));
  assert.ok(!JSON.stringify(record).match(/(token|secret|bearer)/i),
    'the record carries no credential-shaped material');

  // The manager's export lands in the ledger behind the gate.
  const h = createLifecycleHarness({});
  const exported = await h.manager.runExport({
    manifest: uninstall, baseManifest: base, resourceKeys: ['database']
  });
  assert.equal(exported.record.resourceKeys.length, 1);
  assert.equal(h.manager.exportLedger.list().length, 1);
  const obligation = h.manager.exportObligationFor({ manifest: uninstall });
  assert.deepEqual(obligation.resourceKeys, exported.record.resourceKeys);
});

test('export scope and results are validated before anything is recorded', async () => {
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);

  // A resource that holds no catalogue-marked data is not exportable scope.
  await throwsCode(runDataExport({
    manifest: uninstall, resourceKeys: ['worker'],
    exportData: defaultExportData, now: NOW
  }), 'invalid_export_scope');
  await throwsCode(runDataExport({
    manifest: uninstall, resourceKeys: [],
    exportData: defaultExportData, now: NOW
  }), 'invalid_export_scope');
  await throwsCode(runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: null, now: NOW
  }), 'invalid_export_binding');

  // The trusted function reports digests and counts, or the record is refused.
  await throwsCode(runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: async () => ({ digest: 'x'.repeat(64), bytes: 'lots', fileCount: 1, delivery: 'ok' }),
    now: NOW
  }), 'invalid_export_result');
  await throwsCode(runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: async () => ({ digest: 'a'.repeat(64), bytes: 1, fileCount: 1, delivery: 'DROP TABLE users;' }),
    now: NOW
  }), 'invalid_export_result');

  // A record with smuggled fields is refused.
  const record = await runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: defaultExportData, now: NOW
  });
  assert.throws(() => validateExportRecord({ ...record, content: 'customer data' }),
    error => error.code === 'invalid_export_record');

  // The ledger never stores the same record twice.
  const ledger = createExportLedger();
  ledger.save(record);
  assert.throws(() => ledger.save(record), error => error.code === 'export_record_duplicate');
});

test('the disposal gate demands a fresh export or the explicit acknowledgement', async () => {
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);
  const ledger = createExportLedger();

  // No export, no acknowledgement: the destructive dispatch is refused.
  throwsCodeSync(() => assertDataDisposalSafe({ manifest: uninstall, ledger, now: NOW }),
    'export_or_acknowledgement_required');

  // The explicit acknowledgement the manifest carries satisfies it.
  const acknowledged = formsUninstall(base, { deleteData: true });
  const viaAcknowledgement = assertDataDisposalSafe({
    manifest: acknowledged, ledger, now: NOW
  });
  assert.equal(viaAcknowledgement.safe, true);
  assert.equal(viaAcknowledgement.via, 'acknowledgement');

  // A fresh export covering exactly the destructive resources satisfies it.
  const record = await runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: defaultExportData, now: NOW
  });
  ledger.save(record);
  const viaExport = assertDataDisposalSafe({ manifest: uninstall, ledger, now: NOW });
  assert.equal(viaExport.safe, true);
  assert.equal(viaExport.via, 'export');
  assert.equal(viaExport.recordDigest, record.digest);
  assert.equal(viaExport.exportedAt, NOW);

  // A service without data-holding resources is always safe to dispose.
  const zip = makeManifest('zip_launch');
  const zipUninstall = makeUninstallManifest(zip, {
    dispositions: { repository: 'retain', files: 'retain', pages_project: 'delete', analytics_site: 'delete' },
    approvalDigest: 'd'.repeat(64)
  });
  const none = assertDataDisposalSafe({ manifest: zipUninstall, ledger, now: NOW });
  assert.equal(none.safe, true);
  assert.equal(none.via, 'none');
});

test('an export record expires; the gate re-arms honestly', async () => {
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);
  const ledger = createExportLedger();
  const record = await runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: defaultExportData, now: NOW, ttlSeconds: 1
  });
  ledger.save(record);
  assert.equal(assertDataDisposalSafe({ manifest: uninstall, ledger, now: NOW }).via, 'export');
  throwsCodeSync(() => assertDataDisposalSafe({ manifest: uninstall, ledger, now: NOW + 2 }),
    'export_or_acknowledgement_required');
});

test('an export record is fenced to the tenant it was taken for', async () => {
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);
  const ledger = createExportLedger();
  const record = await runDataExport({
    manifest: uninstall, resourceKeys: ['database'],
    exportData: defaultExportData, now: NOW
  });
  ledger.save(record);

  // Another site's uninstall of the same service cannot ride this record.
  const otherFence = { ...FENCE, site: { id: 'site_cedar', slug: 'cedar-grove' } };
  const otherBase = makeManifest('forms', { fence: otherFence });
  const otherUninstall = formsUninstall(otherBase);
  throwsCodeSync(() => assertDataDisposalSafe({ manifest: otherUninstall, ledger, now: NOW }),
    'export_or_acknowledgement_required');
});

test('an uninstall that deletes customer data cannot even authorize without an export', async () => {
  const h = createLifecycleHarness({});
  const live = await liveForms(h, {
    jobId: 'ws5-export-forms', clickKey: 'click-0001', approvalId: APPROVAL_IDS.forms
  });
  const uninstall = formsUninstall(live.manifest, {
    deleteData: false,
    approvalDigest: live.review.result.approvalRequest.approvalDigest
  });

  const jobId = 'ws5-export-uninstall';
  const begin = await h.manager.beginActivation({
    jobId, manifest: uninstall, snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  const consent = await h.consentFor(uninstall, formsConsentInputs());
  const review = await h.manager.reviewJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approvalId: APPROVAL_IDS.uninstall, consent, baseManifest: live.manifest
  });

  // The review tells the owner exactly which destruction needs a decision.
  assert.equal(review.exportObligation.destructive, true);
  assert.deepEqual(review.exportObligation.resourceKeys, ['database']);

  // Without an export or acknowledgement, authorization is refused — and it
  // is non-destructive: no execution starts, no approval is consumed.
  await throwsCode(h.manager.authorizeJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected(),
    baseManifest: live.manifest
  }), 'export_or_acknowledgement_required');
  const checkpoint = h.store.readJob(jobId);
  assert.equal(checkpoint.phase, 'live');
  assert.equal(checkpoint.executionId, null);
  assert.equal(h.store.consumedApprovals().includes(APPROVAL_IDS.uninstall), false);

  // The owner exports first; the same decision then authorizes and runs.
  const exported = await h.manager.runExport({
    manifest: uninstall, baseManifest: live.manifest, resourceKeys: ['database']
  });
  assert.ok(exported.record.digest);

  const authorize = await h.manager.authorizeJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected(),
    baseManifest: live.manifest
  });
  assert.equal(authorize.status, 'applied');
  const run = await h.manager.runJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected(),
    baseManifest: live.manifest, baseApproval: live.review.result.approvalRequest
  });
  assert.equal(run.result.checkpoint.phase, 'uninstalled');

  // Provider truth: the deletable resources are gone; the owner's site
  // connection commit is retained.
  const receipts = h.store.receiptsForApproval(review.result.approvalRequest.approvalDigest);
  assert.deepEqual(receipts.map(receipt => receipt.resourceKey).sort(),
    ['database', 'turnstile_widget', 'worker']);
  assert.ok(receipts.every(receipt => receipt.outcome === 'deleted'));
});

test('the explicit acknowledgement path authorizes a data-deleting uninstall without an export', async () => {
  const h = createLifecycleHarness({});
  const live = await liveForms(h, {
    jobId: 'ws5-export-ack-forms', clickKey: 'click-0001', approvalId: APPROVAL_IDS.forms
  });
  // The owner chose deletion over export: the manifest says so explicitly.
  const uninstall = formsUninstall(live.manifest, {
    deleteData: true,
    approvalDigest: live.review.result.approvalRequest.approvalDigest
  });
  const jobId = 'ws5-export-ack-uninstall';
  const begin = await h.manager.beginActivation({
    jobId, manifest: uninstall, snapshot: makeSnapshot(), clickKey: 'click-0002'
  });
  const consent = await h.consentFor(uninstall, formsConsentInputs());
  const review = await h.manager.reviewJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approvalId: APPROVAL_IDS.uninstall, consent, baseManifest: live.manifest
  });
  assert.equal(review.exportObligation.acknowledgementRequired, true);

  const authorize = await h.manager.authorizeJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approval: review.result.approvalRequest, consent, expected: h.expected(),
    baseManifest: live.manifest
  });
  assert.equal(authorize.status, 'applied');
  const run = await h.manager.runJob({
    jobId, manifest: uninstall, preflight: begin.report,
    approval: review.result.approvalRequest,
    execution: authorize.result.execution, expected: h.expected(),
    baseManifest: live.manifest, baseApproval: live.review.result.approvalRequest
  });
  assert.equal(run.result.checkpoint.phase, 'uninstalled');
  assert.equal(h.manager.exportLedger.list().length, 0,
    'no export was needed or taken on the acknowledgement path');
});

test('the obligation and the gate only speak for uninstall manifests', () => {
  const provision = makeManifest('forms');
  assert.throws(() => buildExportObligation({ manifest: provision }),
    error => error.code === 'invalid_export_manifest');
  assert.throws(() => dataDisposalResources({ manifest: provision }),
    error => error.code === 'invalid_export_manifest');
  assert.throws(() => assertDataDisposalSafe({
    manifest: provision, ledger: createExportLedger(), now: NOW
  }), error => error.code === 'invalid_export_manifest');

  // An obligation cannot be narrated against another service's base.
  const base = makeManifest('forms');
  const uninstall = formsUninstall(base);
  assert.throws(() => buildExportObligation({
    manifest: uninstall, baseManifest: makeManifest('zip_launch')
  }), error => error.code === 'invalid_export_manifest');
});
