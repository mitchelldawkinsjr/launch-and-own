// The forms service adapter used by the shared orchestration path.
//
// It owns no route, credential or provider client. Activation is delegated to
// the shared stored-approval consumer (`consumeStoredToolkitApproval`), which
// provides one tenant-fenced executable approval, a single claim, the #89 gate,
// the provider's own exact mutation gate and a fail-closed no-retry outcome.
// This module adds the WS7 review/base-commit binding around that contract.
//
// The adapter never stores or returns the Turnstile secret. Revocation loads
// authoritative receipts from the tenant-fenced store, verifies an exact signed
// removal envelope and deletes only the provider resources it names through a
// narrow observe/delete boundary.
import {
  buildFormWorkerReview,
  formsResourceNames
} from '../../pipeline/forms-provider-plan.mjs';
import { consumeStoredToolkitApproval } from '../../pipeline/approved-extension-consumer.mjs';
import { FormsAdapterError } from './errors.mjs';
import { assertFormsReviewUnchanged } from './review.mjs';
import { verifyFormsRemovalAuthorization } from './removal.mjs';
import { planFormConnection } from './site-connection.mjs';

const SITEKEY = /^[A-Za-z0-9_-]{8,64}$/;
const WORKER = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const APPLY_METHODS = Object.freeze([
  'createTurnstileWidget', 'createCustomerD1', 'applyCustomerSchema',
  'rotateTurnstileSecret', 'uploadFormWorker', 'readWorkersSubdomain',
  'enableFormWorkerSubdomain', 'setFormWorkerSchedule',
  'readPagesProject', 'readGithubRepository', 'readGithubBranchHead'
]);
const REVOKE_METHODS = Object.freeze([
  'observeFormsResources', 'deleteFormWorker', 'deleteTurnstileWidget', 'deleteCustomerD1'
]);

function refuse(code, details) {
  throw new FormsAdapterError(code, details);
}

function requireMethods(provider, methods, code) {
  if (!provider || typeof provider !== 'object') refuse(code);
  const missing = methods.filter(name => typeof provider[name] !== 'function');
  if (missing.length) refuse(code, { missing });
  return provider;
}

function requireAuthorizations(authorizations) {
  if (!authorizations || typeof authorizations !== 'object' ||
      typeof authorizations.approvalStore?.readApproved !== 'function' ||
      typeof authorizations.approvalStore?.claimApproved !== 'function' ||
      typeof authorizations.approvalStore?.finish !== 'function' ||
      typeof authorizations.siteStore?.readLiveSite !== 'function' ||
      typeof authorizations.assertCurrentAuthorization !== 'function' ||
      typeof authorizations.verifyFormsCostPrivacyGate !== 'function')
    refuse('forms_authorization_store_required');
  return authorizations;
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

function receiptComplete(receipt) {
  return Boolean(receipt) && receipt.schemaApplied === true && receipt.workerDeployed === true &&
    receipt.workerSubdomainEnabled === true && receipt.workerScheduleSet === true &&
    WORKER.test(receipt.workerUrl || '') && SITEKEY.test(receipt.widgetSitekey || '') &&
    UUID.test(receipt.databaseId || '');
}

function exactSite(review, site) {
  return Boolean(site) &&
    site.jobId === review.jobId &&
    site.githubUserId === review.owner.githubUserId &&
    String(site.githubLogin || '').toLowerCase() === review.site.githubLogin.toLowerCase() &&
    site.cloudflareAccountId === review.owner.cloudflareAccountId &&
    site.repositoryId === review.site.repositoryId &&
    site.pagesProjectId === review.site.pagesProjectId &&
    site.pagesProjectName === review.site.pagesProjectName &&
    site.repositoryName === review.site.repositoryName &&
    site.productionBranch === 'main' &&
    String(site.expectedCommitSha || '').toLowerCase() === review.site.baseCommitSha &&
    site.status === 'live';
}

function sameReviewPayload(payload, review) {
  return payload &&
    payload.ws7ReviewDigest === review.reviewDigest &&
    payload.ws7Version === review.v &&
    payload.baseCommitSha === review.site.baseCommitSha &&
    payload.pagesProjectId === review.site.pagesProjectId &&
    payload.hostname === review.site.hostname &&
    payload.ownerEmail === review.site.ownerEmail &&
    payload.name === review.site.name;
}

function wrapAuthorization(authorizations, review) {
  const { approvalStore, siteStore } = authorizations;
  return {
    approvalStore: {
      async readApproved(input) {
        const raw = await approvalStore.readApproved(input);
        if (!raw) return null;
        if (raw.id !== input.id || raw.job_id !== review.jobId || raw.kind !== 'forms' ||
            raw.github_user_id !== review.owner.githubUserId ||
            raw.cloudflare_account_id !== review.owner.cloudflareAccountId ||
            String(raw.approval_digest || '').toLowerCase() !== review.gate.formsDigest)
          refuse('forms_authorization_fence_mismatch');
        let payload;
        try { payload = JSON.parse(raw.payload_json); } catch { refuse('forms_authorization_payload_invalid'); }
        if (!sameReviewPayload(payload, review)) refuse('forms_authorization_review_mismatch');
        return raw;
      },
      claimApproved: row => approvalStore.claimApproved(row),
      finish: (row, result) => approvalStore.finish(row, result),
      ...(typeof approvalStore.fail === 'function'
        ? { fail: (row, details) => approvalStore.fail(row, details) }
        : {})
    },
    siteStore: {
      async readLiveSite(input) {
        const site = await siteStore.readLiveSite(input);
        if (!exactSite(review, site)) refuse('forms_review_site_changed');
        return site;
      }
    },
    verifyFormsCostPrivacyGate: async ({ jobId, owner, site, formsDigest }) => {
      if (jobId !== review.jobId || formsDigest !== review.gate.formsDigest ||
          site.pagesProjectId !== review.site.pagesProjectId)
        refuse('forms_consent_changed');
      const gate = await authorizations.verifyFormsCostPrivacyGate({ jobId, owner, site, formsDigest });
      if (!gate || gate.authorized !== true || gate.approvalId !== review.gate.approvalId ||
          gate.jobId !== review.jobId || gate.githubUserId !== review.owner.githubUserId ||
          gate.cloudflareAccountId !== review.owner.cloudflareAccountId ||
          gate.pagesProjectId !== review.site.pagesProjectId ||
          gate.formsDigest !== review.gate.formsDigest ||
          gate.retentionDays !== review.gate.retentionDays ||
          gate.maxSubmissionsPerDay !== review.gate.maxSubmissionsPerDay ||
          gate.maxBodyBytes !== review.gate.maxBodyBytes)
        refuse('forms_consent_changed');
      return gate;
    }
  };
}

/**
 * @param {object} options
 * @param {object} options.provider the existing Cloudflare extension provider
 * @param {{read: Function, record: Function}} options.receipts fenced forms receipt store
 * @param {{read?: Function, record?: Function}} [options.revocations] fenced revocation state
 * @param {object} options.authorizations stored approval, live-site fence and #89 gate
 * @param {object} options.revocationProvider observe/delete boundary for removal
 */
export function createFormsAdapter({
  provider, receipts, revocations, authorizations, revocationProvider
} = {}) {
  requireMethods(provider, APPLY_METHODS, 'forms_provider_unsupported');
  if (!receipts || typeof receipts.read !== 'function' || typeof receipts.record !== 'function')
    refuse('forms_receipt_store_required');

  async function activationResult(review, receipt, { alreadyComplete, dispatched = [] } = {}) {
    const workerReview = await buildFormWorkerReview({
      pagesProjectName: review.site.pagesProjectName,
      hostname: review.site.hostname,
      databaseId: receipt.databaseId,
      maxBodyBytes: review.gate.maxBodyBytes,
      maxSubmissionsPerDay: review.gate.maxSubmissionsPerDay,
      retentionDays: review.gate.retentionDays,
      gateApprovalId: review.gate.approvalId
    });
    return Object.freeze({
      kind: 'forms-activation',
      jobId: review.jobId,
      reviewDigest: review.reviewDigest,
      gateApprovalId: review.gate.approvalId,
      receipt,
      workingForm: false,
      siteConnectionPending: true,
      availability: 'not_available',
      promotion: Object.freeze({
        available: false,
        reason: 'live_provider_evidence_required',
        note: 'Local contract proof does not replace a consented live submission and authenticated owner readback.'
      }),
      alreadyComplete,
      dispatched: Object.freeze([...dispatched]),
      workerReview
    });
  }

  /**
   * Consume exactly one stored approval for this exact review. The shared
   * consumer performs the single claim, live site fence, #89 gate, provider
   * gate and receipt writes; this adapter adds the WS7 digest/base binding.
   */
  async function apply({ review, authorizationId } = {}) {
    assertFormsReviewUnchanged(review);
    const authority = requireAuthorizations(authorizations);
    if (typeof authorizationId !== 'string' || !UUID.test(authorizationId))
      refuse('forms_authorization_required');

    if (revocations && typeof revocations.read === 'function') {
      const revocation = await revocations.read();
      if (revocation && (revocation.jobId !== review.jobId ||
          revocation.gateApprovalId !== review.gate.approvalId))
        refuse('forms_revocation_fence_mismatch');
      if (revocation?.revoked === true) refuse('forms_activation_revoked_requires_new_approval');
      if (revocation) refuse('forms_revocation_in_progress');
    }

    if (typeof authority.readAuthorizationState === 'function') {
      const state = await authority.readAuthorizationState({ authorizationId, review });
      if (state && (state.reviewDigest !== review.reviewDigest ||
          state.baseCommitSha !== review.site.baseCommitSha ||
          state.gateApprovalId !== review.gate.approvalId))
        refuse('forms_authorization_review_mismatch');
      if (state?.status === 'applied') {
        const receipt = await receipts.read();
        if (!receiptComplete(receipt) || receipt.gateApprovalId !== review.gate.approvalId)
          refuse('forms_authorization_state_mismatch');
        return activationResult(review, receipt, { alreadyComplete: true });
      }
      if (state?.status === 'applying') refuse('forms_activation_in_progress');
      if (state?.status === 'failed') refuse('forms_reconcile_required');
      if (state?.status === 'revoked') refuse('forms_activation_revoked_requires_new_approval');
    }

    const before = await receipts.read();
    if (before && before.gateApprovalId !== review.gate.approvalId)
      refuse('forms_gate_changed_reconcile');

    const wrapped = wrapAuthorization(authority, review);
    const result = await consumeStoredToolkitApproval({
      approvalId: authorizationId,
      principal: {
        githubUserId: review.owner.githubUserId,
        githubLogin: review.site.githubLogin,
        cloudflareAccountId: review.owner.cloudflareAccountId
      },
      approvalStore: wrapped.approvalStore,
      siteStore: wrapped.siteStore,
      provider,
      assertCurrentAuthorization: authority.assertCurrentAuthorization,
      verifyFormsCostPrivacyGate: wrapped.verifyFormsCostPrivacyGate,
      formsReceipts: receipts
    });
    const after = await receipts.read();
    if (!receiptComplete(after) || after.gateApprovalId !== review.gate.approvalId)
      refuse('forms_receipt_incomplete');

    const dispatched = ['turnstile_widget', 'customer_d1', 'customer_schema',
      'turnstile_secret', 'form_worker', 'worker_subdomain', 'worker_schedule']
      .filter(key => !wasFinished(before, key) && wasFinished(after, key));
    if (result?.kind !== 'forms' || result.workingForm !== false)
      refuse('forms_activation_unconfirmed');
    return activationResult(review, after, { alreadyComplete: false, dispatched });
  }

  function wasFinished(receipt, key) {
    switch (key) {
      case 'turnstile_widget': return Boolean(receipt?.widgetSitekey);
      case 'customer_d1': return Boolean(receipt?.databaseId);
      case 'customer_schema': return receipt?.schemaApplied === true;
      case 'turnstile_secret':
      case 'form_worker': return receipt?.workerDeployed === true;
      case 'worker_subdomain': return receipt?.workerSubdomainEnabled === true;
      case 'worker_schedule': return receipt?.workerScheduleSet === true;
      default: return false;
    }
  }

  /**
   * Observe the exact resource names and adopt what the provider already has
   * into the write-once receipt. This performs no provider write. A failed run
   * must be reconciled this way before a fresh approval can resume without
   * tripping the provider's existing-resource refusal.
   */
  async function reconcileActivation({ review } = {}) {
    assertFormsReviewUnchanged(review);
    const observer = requireMethods(revocationProvider, REVOKE_METHODS, 'forms_revoke_provider_required');
    let receipt = await receipts.read();
    if (!receipt || receipt.gateApprovalId !== review.gate.approvalId)
      refuse('forms_receipt_incomplete');

    const names = formsResourceNames(review.site.pagesProjectName);
    const observed = await observer.observeFormsResources({
      scriptName: names.script,
      sitekey: receipt.widgetSitekey,
      databaseId: receipt.databaseId,
      widgetName: names.widget,
      databaseName: names.database
    });
    const recovered = {};
    if (receipt.widgetSitekey && observed.widget?.sitekey &&
        observed.widget.sitekey !== receipt.widgetSitekey)
      refuse('forms_reconcile_mismatch');
    if (receipt.databaseId && observed.database?.id && observed.database.id !== receipt.databaseId)
      refuse('forms_reconcile_mismatch');
    if (observed.widget?.sitekey && !receipt.widgetSitekey) recovered.widgetSitekey = observed.widget.sitekey;
    if (observed.database?.id && !receipt.databaseId) recovered.databaseId = observed.database.id;
    if (observed.schema === true && receipt.schemaApplied !== true) recovered.schemaApplied = true;
    if (observed.worker === true && receipt.workerDeployed !== true) recovered.workerDeployed = true;
    if (observed.subdomainEnabled === true && receipt.workerSubdomainEnabled !== true)
      recovered.workerSubdomainEnabled = true;
    if (observed.workerUrl && !receipt.workerUrl) recovered.workerUrl = observed.workerUrl;
    if (Object.keys(recovered).length === 0) {
      return Object.freeze({ reconciled: false, receipt, recovered: Object.freeze({}) });
    }
    const saved = await receipts.record({ gateApprovalId: review.gate.approvalId, ...recovered });
    if (!saved) refuse('forms_reconcile_receipt_mismatch');
    return Object.freeze({
      reconciled: true,
      receipt: saved,
      recovered: Object.freeze(recovered),
      completed: receiptComplete(saved)
    });
  }

  /**
   * Build the one reviewed site change from authoritative receipts. No caller
   * supplies resource IDs or a Worker address.
   */
  async function connect({ review, files } = {}) {
    assertFormsReviewUnchanged(review);
    const receipt = await receipts.read();
    if (!receipt || receipt.gateApprovalId !== review.gate.approvalId ||
        !WORKER.test(receipt.workerUrl || '') || !SITEKEY.test(receipt.widgetSitekey || ''))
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
   * Revoke through an exact approved removal envelope. The receipt and the
   * resource IDs come only from the fenced store; the stored removal approval
   * decides whether the customer D1 may be deleted.
   */
  async function revoke({ review, removalAuthorizationId } = {}) {
    assertFormsReviewUnchanged(review);
    const authority = requireAuthorizations(authorizations);
    if (typeof authority.consumeRemoval !== 'function') refuse('forms_removal_authorization_required');
    const observer = requireMethods(revocationProvider, REVOKE_METHODS, 'forms_revoke_provider_required');
    if (!revocations || typeof revocations.read !== 'function' || typeof revocations.record !== 'function')
      refuse('forms_revoke_state_required');

    let state = await revocations.read();
    if (state && (state.jobId !== review.jobId ||
        state.gateApprovalId !== review.gate.approvalId))
      refuse('forms_revocation_fence_mismatch');
    if (state?.revoked === true) return Object.freeze({ ...state, alreadyRevoked: true });

    const receipt = await receipts.read();
    if (!receipt || receipt.gateApprovalId !== review.gate.approvalId ||
        !SITEKEY.test(receipt.widgetSitekey || '') || !UUID.test(receipt.databaseId || '') ||
        !WORKER.test(receipt.workerUrl || ''))
      refuse('forms_receipt_incomplete');
    if (typeof removalAuthorizationId !== 'string' || !/^[a-f0-9]{32}$/.test(removalAuthorizationId))
      refuse('forms_removal_authorization_required');

    const stored = await (async () => {
      try {
        return await authority.consumeRemoval({ authorizationId: removalAuthorizationId, review, receipt });
      } catch (error) {
        refuse(error?.code || 'forms_removal_authorization_required');
      }
    })();
    const verified = verifyFormsRemovalAuthorization({ authorization: stored, review, receipt });
    if (!verified.ok) refuse(verified.code || 'forms_removal_authorization_invalid');

    const names = formsResourceNames(review.site.pagesProjectName);
    const observed = await observer.observeFormsResources({
      scriptName: names.script,
      sitekey: receipt.widgetSitekey,
      databaseId: receipt.databaseId,
      widgetName: names.widget,
      databaseName: names.database
    });
    const authorized = new Set(verified.resources.map(item => item.resourceKey));
    const identities = {
      worker: names.script,
      widget: receipt.widgetSitekey,
      database: receipt.databaseId
    };
    const deleters = {
      worker: () => observer.deleteFormWorker({ scriptName: identities.worker }),
      widget: () => observer.deleteTurnstileWidget({ sitekey: identities.widget }),
      database: () => observer.deleteCustomerD1({ databaseId: identities.database })
    };
    const present = {
      worker: observed.worker === true,
      widget: Boolean(observed.widget?.found),
      database: Boolean(observed.database?.found)
    };

    const deleted = [];
    const alreadyAbsent = [];
    const retained = [];
    const record = async fields => {
      state = await revocations.record({
        ...(state || {}),
        jobId: review.jobId,
        gateApprovalId: review.gate.approvalId,
        ...fields
      });
    };

    for (const key of ['worker', 'widget', 'database']) {
      if (state?.[key + 'Deleted'] === true || !present[key]) {
        alreadyAbsent.push(key);
        if (state?.[key + 'Deleted'] !== true) await record({ [key + 'Deleted']: true });
        continue;
      }
      if (!authorized.has(key)) {
        retained.push({
          resourceKey: key,
          reason: key === 'database' ? 'customer_data_retained' : 'not_in_approved_removal',
          detail: key === 'database'
            ? 'The approved removal did not acknowledge deleting customer submissions.'
            : 'The approved removal names only the worker and widget.'
        });
        continue;
      }
      await deleters[key]();
      deleted.push(key);
      await record({ [key + 'Deleted']: true });
    }

    const result = {
      kind: 'forms-revocation',
      jobId: review.jobId,
      gateApprovalId: receipt.gateApprovalId,
      removalApprovalId: verified.approvalId,
      workerUrlRemoved: deleted.includes('worker') || alreadyAbsent.includes('worker'),
      deleted: Object.freeze(deleted),
      alreadyAbsent: Object.freeze(alreadyAbsent),
      retained: Object.freeze(retained),
      dataRetained: retained.some(entry => entry.resourceKey === 'database'),
      dataDeleted: deleted.includes('database'),
      dataAlreadyAbsent: alreadyAbsent.includes('database'),
      siteConnection: 'retained',
      siteConnectionReason: 'The site form change is owner code. Revert it with a new reviewed commit; this adapter never rewrites the site.',
      revoked: true
    };
    state = await revocations.record({
      ...(state || {}),
      jobId: review.jobId,
      gateApprovalId: review.gate.approvalId,
      ...result
    });
    return Object.freeze({ ...result, ...(state || {}) });
  }

  return Object.freeze({ v: 1, apply, reconcileActivation, connect, revoke });
}
