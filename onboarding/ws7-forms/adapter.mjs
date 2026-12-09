// The forms service adapter used by the shared orchestration path.
//
// It owns no route, credential or provider client. It receives the existing
// Cloudflare extension provider (the same methods the legacy forms flow uses),
// the existing D1 forms receipt store and the reviewed plan, then:
//   - re-checks the owner consent row and review digest,
//   - refuses any write outside `isApprovedFormsMutation`,
//   - records every completed step before the next one,
//   - resumes from those receipts after a failure,
//   - never stores or returns the Turnstile secret.
//
// Revocation deletes only the resources this receipt proves were created. The
// customer D1 is retained unless the owner explicitly acknowledges data
// deletion; the site change is owner code and is never rewritten here.
import {
  buildFormWorkerReview,
  isCustomerFormsDatabaseId,
  formsResourceNames
} from '../../pipeline/forms-provider-plan.mjs';
import { verifyStoredFormsCostPrivacyApproval } from '../../pipeline/forms-cost-privacy-approval.mjs';
import { FormsAdapterError } from './errors.mjs';
import { assertApprovedFormsMutation, FORMS_STEP_KEYS } from './mutations.mjs';
import { assertFormsReviewUnchanged } from './review.mjs';
import { planFormConnection } from './site-connection.mjs';

const SITEKEY = /^[A-Za-z0-9_-]{8,64}$/;
const WORKER = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;
const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const APPLY_METHODS = Object.freeze([
  'createTurnstileWidget', 'createCustomerD1', 'applyCustomerSchema',
  'rotateTurnstileSecret', 'uploadFormWorker', 'readWorkersSubdomain',
  'enableFormWorkerSubdomain', 'setFormWorkerSchedule'
]);

function refuse(code, details) {
  throw new FormsAdapterError(code, details);
}

function requireMethods(provider) {
  if (!provider || typeof provider !== 'object') refuse('forms_provider_required');
  const missing = APPLY_METHODS.filter(name => typeof provider[name] !== 'function');
  if (missing.length) refuse('forms_provider_unsupported', { missing });
  return provider;
}

function finished(receipt, stepKey) {
  switch (stepKey) {
    case 'turnstile_widget': return Boolean(receipt?.widgetSitekey);
    case 'customer_d1': return Boolean(receipt?.databaseId);
    case 'customer_schema': return receipt?.schemaApplied === true;
    case 'turnstile_secret':
    case 'form_worker': return receipt?.workerDeployed === true;
    case 'worker_subdomain': return receipt?.workerSubdomainEnabled === true;
    case 'worker_schedule': return receipt?.workerScheduleSet === true;
    default: return refuse('forms_step_unknown');
  }
}

function providerSite(review) {
  return Object.freeze({
    cloudflareAccountId: review.owner.cloudflareAccountId,
    githubUserId: review.owner.githubUserId,
    githubLogin: review.site.githubLogin,
    pagesProjectName: review.site.pagesProjectName,
    repositoryName: review.site.repositoryName,
    productionBranch: review.site.productionBranch
  });
}

function verifyGate(review, costPrivacyRow) {
  let gate;
  try {
    gate = verifyStoredFormsCostPrivacyApproval(costPrivacyRow, {
      jobId: review.jobId,
      githubUserId: review.owner.githubUserId,
      cloudflareAccountId: review.owner.cloudflareAccountId,
      pagesProjectId: review.site.pagesProjectName,
      formsDigest: review.gate.formsDigest
    });
  } catch (error) {
    throw new FormsAdapterError(error?.code || error?.message || 'forms_consent_required');
  }
  if (gate.approvalId !== review.gate.approvalId ||
      gate.retentionDays !== review.gate.retentionDays ||
      gate.maxSubmissionsPerDay !== review.gate.maxSubmissionsPerDay ||
      gate.maxBodyBytes !== review.gate.maxBodyBytes ||
      String(costPrivacyRow?.approval_digest || costPrivacyRow?.digest || '').toLowerCase() !==
        review.gate.approvalDigest)
    refuse('forms_consent_changed');
  return gate;
}

/**
 * @param {object} options
 * @param {object} options.provider the existing Cloudflare extension provider
 * @param {{read: Function, record: Function}} options.receipts forms receipt store
 * @param {{read?: Function, record?: Function}} [options.revocations] optional revocation store
 */
export function createFormsAdapter({ provider, receipts, revocations } = {}) {
  requireMethods(provider);
  if (!receipts || typeof receipts.read !== 'function' || typeof receipts.record !== 'function')
    refuse('forms_receipt_store_required');

  const save = async (review, gate, fields) => {
    const saved = await receipts.record({ gateApprovalId: gate.approvalId, ...fields });
    if (!saved) refuse('forms_receipt_not_saved');
    for (const [key, value] of Object.entries(fields)) {
      if (saved[key] !== value) refuse('forms_receipt_not_saved');
    }
    return saved;
  };

  async function apply({ review, costPrivacyRow } = {}) {
    assertFormsReviewUnchanged(review);
    const gate = verifyGate(review, costPrivacyRow);
    const site = providerSite(review);
    const names = formsResourceNames(review.site.pagesProjectName);
    const hostname = review.site.hostname;
    const context = {
      accountId: review.owner.cloudflareAccountId,
      pagesProjectName: review.site.pagesProjectName,
      hostname,
      gate
    };

    let receipt = await receipts.read();
    if (receipt && receipt.gateApprovalId !== gate.approvalId)
      refuse('forms_gate_changed_reconcile');
    if (!receipt) receipt = await save(review, gate, {});

    const dispatched = [];
    let pendingSecret = null;
    let workerReview = null;

    for (const stepKey of FORMS_STEP_KEYS) {
      if (finished(receipt, stepKey)) continue;

      if (stepKey === 'form_worker') {
        workerReview = await buildFormWorkerReview({
          pagesProjectName: review.site.pagesProjectName,
          hostname,
          databaseId: receipt.databaseId,
          maxBodyBytes: gate.maxBodyBytes,
          maxSubmissionsPerDay: gate.maxSubmissionsPerDay,
          retentionDays: gate.retentionDays,
          gateApprovalId: gate.approvalId
        });
        if (workerReview.scriptName !== review.worker.scriptName ||
            workerReview.moduleSha256 !== review.worker.moduleSha256)
          refuse('forms_worker_review_changed');
      }

      assertApprovedFormsMutation(stepKey, { ...context, receipt });
      switch (stepKey) {
        case 'turnstile_widget': {
          const widget = await provider.createTurnstileWidget(site, { hostname });
          if (!SITEKEY.test(widget?.sitekey || '')) refuse('turnstile_widget_unverified');
          receipt = await save(review, gate, { widgetSitekey: widget.sitekey });
          break;
        }
        case 'customer_d1': {
          const database = await provider.createCustomerD1(site, { hostname });
          if (!isCustomerFormsDatabaseId(database?.id)) refuse('customer_d1_required');
          receipt = await save(review, gate, { databaseId: database.id });
          break;
        }
        case 'customer_schema': {
          await provider.applyCustomerSchema(site, { hostname, databaseId: receipt.databaseId });
          receipt = await save(review, gate, { schemaApplied: true });
          break;
        }
        case 'turnstile_secret': {
          const secret = await provider.rotateTurnstileSecret(site, {
            hostname, sitekey: receipt.widgetSitekey
          });
          if (typeof secret !== 'string' || secret.length < 16) refuse('turnstile_secret_unverified');
          pendingSecret = secret;
          break;
        }
        case 'form_worker': {
          // A retry after a failed upload has no in-memory secret; rotate again
          // rather than ever persisting one.
          if (!pendingSecret) {
            pendingSecret = await provider.rotateTurnstileSecret(site, {
              hostname, sitekey: receipt.widgetSitekey
            });
            if (typeof pendingSecret !== 'string' || pendingSecret.length < 16)
              refuse('turnstile_secret_unverified');
          }
          const uploaded = await provider.uploadFormWorker(site, {
            hostname, databaseId: receipt.databaseId, gate, secret: pendingSecret
          });
          pendingSecret = null;
          if (!uploaded || uploaded.script !== names.script) refuse('form_worker_unverified');
          receipt = await save(review, gate, { workerDeployed: true });
          break;
        }
        case 'worker_subdomain': {
          const subdomain = await provider.readWorkersSubdomain();
          if (typeof subdomain !== 'string' || !SUBDOMAIN.test(subdomain)) refuse('workers_subdomain_required');
          const enabled = await provider.enableFormWorkerSubdomain(site, { hostname });
          if (enabled?.enabled !== true) refuse('form_worker_address_unverified');
          const workerUrl = 'https://' + names.script + '.' + subdomain + '.workers.dev';
          if (!WORKER.test(workerUrl)) refuse('form_worker_address_unverified');
          receipt = await save(review, gate, { workerSubdomainEnabled: true, workerUrl });
          break;
        }
        case 'worker_schedule': {
          const schedule = await provider.setFormWorkerSchedule(site, { hostname });
          if (schedule?.cron !== review.worker.retentionCron) refuse('form_worker_schedule_unverified');
          receipt = await save(review, gate, { workerScheduleSet: true });
          break;
        }
        default:
          refuse('forms_step_unknown');
      }
      dispatched.push(stepKey);
    }

    if (!receipt.workerScheduleSet || !WORKER.test(receipt.workerUrl || '') || !receipt.databaseId ||
        !SITEKEY.test(receipt.widgetSitekey || ''))
      refuse('forms_receipt_incomplete');

    return Object.freeze({
      kind: 'forms-activation',
      jobId: review.jobId,
      reviewDigest: review.reviewDigest,
      gateApprovalId: gate.approvalId,
      receipt,
      workingForm: false,
      siteConnectionPending: true,
      availability: 'not_available',
      promotion: Object.freeze({
        available: false,
        reason: 'live_provider_evidence_required',
        note: 'The local proof covers server Siteverify and owner readback. Promotion still needs a consented live Cloudflare run and owner acceptance.'
      }),
      alreadyComplete: dispatched.length === 0,
      dispatched: Object.freeze(dispatched),
      workerReview: workerReview ?? await buildFormWorkerReview({
        pagesProjectName: review.site.pagesProjectName,
        hostname,
        databaseId: receipt.databaseId,
        maxBodyBytes: gate.maxBodyBytes,
        maxSubmissionsPerDay: gate.maxSubmissionsPerDay,
        retentionDays: gate.retentionDays,
        gateApprovalId: gate.approvalId
      })
    });
  }

  /**
   * Build the one reviewed site change using the Worker address and sitekey the
   * activation receipts recorded. It does not open or merge a pull request.
   */
  async function connect({ review, receipt, files } = {}) {
    assertFormsReviewUnchanged(review);
    if (!receipt || receipt.gateApprovalId !== review.gate.approvalId)
      refuse('forms_gate_changed_reconcile');
    if (!WORKER.test(receipt.workerUrl || '') || !SITEKEY.test(receipt.widgetSitekey || ''))
      refuse('forms_receipt_incomplete');
    const plan = await planFormConnection({
      files,
      workerUrl: receipt.workerUrl,
      sitekey: receipt.widgetSitekey,
      baseCommitSha: review.site.baseCommitSha
    });
    if (plan.target.path !== review.connection.path ||
        plan.added !== review.connection.standardForm)
      refuse('forms_connection_changed', {
        reviewedPath: review.connection.path,
        observedPath: plan.target.path
      });
    return plan;
  }

  /**
   * Remove what this activation created. Repeating a completed revocation is a
   * no-op; a repeated disable with a different site is refused by the receipt.
   */
  async function revoke({ review, receipt, deleteDataAcknowledgement = false } = {}) {
    assertFormsReviewUnchanged(review);
    if (!receipt || typeof receipt !== 'object' || !WORKER.test(receipt.workerUrl || '') ||
        !SITEKEY.test(receipt.widgetSitekey || '') || !UUID.test(receipt.databaseId || ''))
      refuse('forms_receipt_incomplete');
    if (receipt.gateApprovalId !== review.gate.approvalId) refuse('forms_gate_changed_reconcile');

    const names = formsResourceNames(review.site.pagesProjectName);
    const canRecord = revocations && typeof revocations.read === 'function' &&
      typeof revocations.record === 'function';
    let state = canRecord ? await revocations.read() : null;
    if (state?.revoked === true) {
      const databaseStillPresent = state.databaseDeleted !== true && state.dataDeleted !== true;
      if (deleteDataAcknowledgement !== true || !databaseStillPresent) {
        return Object.freeze({ ...state, alreadyRevoked: true });
      }
      // The owner first kept the submissions, then later acknowledged deletion.
      // Continue below to remove exactly the remaining customer D1.
    }

    const observe = typeof provider.observeFormsResources === 'function'
      ? await provider.observeFormsResources({
        scriptName: names.script,
        sitekey: receipt.widgetSitekey,
        databaseId: receipt.databaseId
      })
      : null;
    if (!canRecord && !observe) refuse('forms_revoke_state_required');

    const present = observe ?? { worker: true, widget: true, database: true };

    const deleters = {
      worker: ['deleteFormWorker', { scriptName: names.script }],
      widget: ['deleteTurnstileWidget', { sitekey: receipt.widgetSitekey }],
      database: ['deleteCustomerD1', { databaseId: receipt.databaseId }]
    };

    const deleted = [];
    const alreadyAbsent = [];
    const retained = [];
    const record = async fields => {
      if (canRecord) state = await revocations.record({ ...state, ...fields });
      else state = { ...state, ...fields };
    };

    for (const key of ['worker', 'widget', 'database']) {
      if (state?.[key + 'Deleted'] === true) {
        alreadyAbsent.push(key);
        continue;
      }
      if (!present[key]) {
        alreadyAbsent.push(key);
        await record({ [key + 'Deleted']: true });
        continue;
      }
      if (key === 'database' && deleteDataAcknowledgement !== true) {
        retained.push({
          resourceKey: 'database',
          reason: 'customer_data_retained',
          detail: 'Submissions are personal data. Delete the database only after an explicit owner acknowledgement or export.'
        });
        continue;
      }
      const [method, args] = deleters[key];
      if (typeof provider[method] !== 'function')
        refuse('forms_revoke_unsupported', { resource: key, missing: method });
      await provider[method](args);
      deleted.push(key);
      await record({ [key + 'Deleted']: true });
    }

    const dataRetained = retained.some(entry => entry.resourceKey === 'database');
    const result = {
      kind: 'forms-revocation',
      jobId: review.jobId,
      gateApprovalId: receipt.gateApprovalId,
      workerUrlRemoved: deleted.includes('worker') || alreadyAbsent.includes('worker'),
      deleted: Object.freeze(deleted),
      alreadyAbsent: Object.freeze(alreadyAbsent),
      retained: Object.freeze(retained),
      dataRetained,
      dataDeleted: deleted.includes('database'),
      siteConnection: 'retained',
      siteConnectionReason: 'The site form change is owner code. Revert it with a new reviewed commit; this adapter never rewrites the site.',
      revoked: true
    };
    if (canRecord) state = await revocations.record({ ...state, ...result });
    return Object.freeze({ ...result, ...(state || {}) });
  }

  return Object.freeze({ v: 1, apply, connect, revoke });
}
