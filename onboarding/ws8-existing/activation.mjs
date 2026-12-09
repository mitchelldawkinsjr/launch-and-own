// Shared activation lifecycle for the existing-toolkit adapters.
//
// The provider write itself stays in the shipped `consumeStoredToolkitApproval`
// path: one stored approval, one single-winner claim, a live owner/site fence,
// the provider's own exact-mutation gate and a fail-closed outcome. WS8 adds:
//
// - a review-digest and service/resource binding on the stored row;
// - a fenced per-service state record so a repeat is answered without a
//   provider call;
// - a failure that must be reconciled or resumed under a distinct approval;
// - revocation through an exact removal envelope.
//
// No adapter here holds a durable credential. The provider is injected.
import { consumeStoredToolkitApproval } from '../../pipeline/approved-extension-consumer.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';
import { sameReviewedSite, UUID } from './site.mjs';
import { verifyExistingRemovalAuthorization } from './removal.mjs';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const nowSeconds = () => Math.floor(Date.now() / 1000);
// Every state record carries the tenant fence so a store that replaces (rather
// than merges) a record still cannot be read back for another service or job.
const fenceOf = review => ({ service: review.service, jobId: review.site.jobId });

// Refusals raised before the shared consumer claims the row and before any
// provider write. Recording these as `refused` keeps the service retryable
// without pretending a write may have happened.
const NO_WRITE_CODES = new Set([
  'owned_approved_row_required', 'invalid_review_payload', 'current_owner_required',
  'trusted_store_required', 'current_owned_site_required', 'hostname_required',
  'email_review_invalid', 'external_mailbox_required', 'approval_digest_mismatch',
  'authorization_changed', 'authorization_fence_required', 'provider_read_fence_required',
  'provider_source_sha_fence_required', 'provider_resource_mismatch',
  'analytics_site_mismatch', 'analytics_provider_permissions_required',
  'approval_already_claimed_or_changed', 'pages_domain_conflict',
  'domain_permission_required', 'email_permissions_required',
  'applied_domain_row_required', 'matching_applied_domain_required',
  'domain_not_active_on_owned_pages', 'owned_zone_required',
  'email_routing_dns_not_ready', 'email_hostname_mx_not_ready',
  'verified_existing_destination_required', 'existing_email_rule_conflict',
  'approval_fence_mismatch', 'approval_payload_invalid', 'approval_review_mismatch',
  'review_site_changed', 'review_changed', 'review_required', 'stored_approval_required',
  'activation_store_required', 'activation_fence_mismatch', 'email_zone_changed'
]);

function requireAuthorizations(authorizations) {
  if (!authorizations || typeof authorizations !== 'object' ||
      typeof authorizations.approvalStore?.readApproved !== 'function' ||
      typeof authorizations.approvalStore?.claimApproved !== 'function' ||
      typeof authorizations.approvalStore?.finish !== 'function' ||
      typeof authorizations.siteStore?.readLiveSite !== 'function' ||
      typeof authorizations.assertCurrentAuthorization !== 'function')
    refuse('authorization_store_required');
  return authorizations;
}

export function requireStore(store) {
  if (!store || typeof store.read !== 'function' || typeof store.record !== 'function')
    refuse('activation_store_required');
  return store;
}

export async function readState(store, review) {
  requireStore(store);
  const state = await store.read();
  if (state && (state.service !== review.service || state.jobId !== review.site.jobId))
    refuse('activation_fence_mismatch');
  return state;
}

async function assertNotWithdrawn(store, review) {
  const state = await readState(store, review);
  if (state?.status === 'revoked' || state?.status === 'withdrawn' || state?.revoked === true)
    refuse('activation_withdrawn_requires_new_review');
  return state;
}

/**
 * Wrap the shared approval store so a row for another review, service, job or
 * tenant can never authorize this adapter. The payload must carry this exact
 * review digest; the review digest covers the base commit and every typed value.
 */
export function wrapAuthorizations({ authorizations, review, expectPayload } = {}) {
  const { approvalStore, siteStore } = authorizations;
  return Object.freeze({
    approvalStore: Object.freeze({
      async readApproved(input) {
        const raw = await approvalStore.readApproved(input);
        if (!raw) return null;
        if (raw.id !== input.id || raw.job_id !== review.site.jobId ||
            raw.kind !== review.approval.kind ||
            raw.github_user_id !== review.owner.githubUserId ||
            lower(raw.cloudflare_account_id) !== review.owner.cloudflareAccountId ||
            lower(raw.approval_digest) !== review.approval.digest)
          refuse('approval_fence_mismatch');
        let payload;
        try { payload = JSON.parse(raw.payload_json); } catch { refuse('approval_payload_invalid'); }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
            payload.ws8ReviewDigest !== review.reviewDigest ||
            payload.ws8Version !== review.v || payload.service !== review.service ||
            payload.resourceKey !== review.resourceKey)
          refuse('approval_review_mismatch');
        if (typeof expectPayload === 'function' && expectPayload(payload) !== true)
          refuse('approval_review_mismatch');
        return raw;
      },
      claimApproved: row => approvalStore.claimApproved(row),
      finish: (row, result) => approvalStore.finish(row, result),
      ...(typeof approvalStore.readAppliedDomain === 'function'
        ? { readAppliedDomain: input => approvalStore.readAppliedDomain(input) }
        : {}),
      ...(typeof approvalStore.fail === 'function'
        ? { fail: (row, details) => approvalStore.fail(row, details) }
        : {})
    }),
    siteStore: Object.freeze({
      async readLiveSite(input) {
        const site = await siteStore.readLiveSite(input);
        if (!sameReviewedSite(review, site)) refuse('review_site_changed');
        return site;
      }
    })
  });
}

/**
 * Run one stored approval through the shared consumer for an exact review.
 *
 * @param {object} input
 * @param {object} input.review exact WS8 review
 * @param {string} input.authorizationId stored approval id (UUID)
 * @param {string} [input.resumesAuthorizationId] the failed attempt being resumed
 * @param {object} input.store fenced `{read, record}` state record
 * @param {object} input.authorizations stored approval, live site and fence
 * @param {object} input.provider existing Cloudflare extension provider
 * @param {(payload) => boolean} [input.expectPayload] service payload binding
 * @param {(result, context) => Promise<object>} input.accept validate the provider result
 * @param {(receipt, alreadyComplete) => Promise<object>} input.buildResult owner result
 */
export async function applyExisting({
  review, authorizationId, resumesAuthorizationId, store, authorizations, provider,
  expectPayload, accept, buildResult
} = {}) {
  assertExistingReviewUnchanged(review);
  if (!UUID.test(authorizationId || '')) refuse('stored_approval_required');
  const state = await readState(store, review);
  if (state?.status === 'revoked' || state?.status === 'withdrawn' || state?.revoked === true)
    refuse('activation_withdrawn_requires_new_review');
  if (state?.status === 'applied') {
    if (state.reviewDigest !== review.reviewDigest) refuse('activation_review_changed');
    return Object.freeze(await buildResult(state.receipt, true));
  }
  if (state?.status === 'applying') refuse('activation_in_progress');
  if (state?.status === 'failed') {
    if (authorizationId === state.authorizationId || resumesAuthorizationId !== state.authorizationId)
      refuse('reconcile_required');
    const progress = typeof authorizations?.readVerifiedActivationProgress === 'function'
      ? await authorizations.readVerifiedActivationProgress({
        authorizationId: state.authorizationId, review
      })
      : null;
    if (!progress || progress.authorizationId !== state.authorizationId ||
        progress.reviewDigest !== review.reviewDigest || progress.unresolved !== false)
      refuse('verified_recovery_evidence_required');
  }

  const authority = requireAuthorizations(authorizations);
  const wrapped = wrapAuthorizations({ authorizations: authority, review, expectPayload });
  await store.record({ ...fenceOf(review),
    service: review.service,
    jobId: review.site.jobId,
    status: 'applying',
    authorizationId,
    // Keep the resume lineage: a retry after a failure must name the attempt it
    // recovered from, so the lifecycle record can be audited later.
    ...(resumesAuthorizationId ? { resumesAuthorizationId } : {}),
    reviewDigest: review.reviewDigest,
    approvalDigest: review.approval.digest,
    startedAt: nowSeconds()
  });

  let result;
  try {
    result = await consumeStoredToolkitApproval({
      approvalId: authorizationId,
      principal: {
        githubUserId: review.owner.githubUserId,
        githubLogin: review.owner.githubLogin,
        cloudflareAccountId: review.owner.cloudflareAccountId
      },
      approvalStore: wrapped.approvalStore,
      siteStore: wrapped.siteStore,
      provider,
      async assertCurrentAuthorization(input) {
        await assertNotWithdrawn(store, review);
        return authority.assertCurrentAuthorization(input);
      }
    });
  } catch (error) {
    const code = error?.code || 'provider_write_unconfirmed';
    await store.record({ ...fenceOf(review),
      status: NO_WRITE_CODES.has(code) ? 'refused' : 'failed',
      code,
      authorizationId,
      finishedAt: nowSeconds()
    });
    throw error;
  }

  let receipt;
  try {
    receipt = await accept(result, { provider, review });
  } catch (error) {
    await store.record({ ...fenceOf(review),
      status: 'failed',
      code: error?.code || 'receipt_unverified',
      authorizationId,
      finishedAt: nowSeconds()
    });
    throw error;
  }
  await store.record({ ...fenceOf(review),
    status: 'applied',
    code: null,
    authorizationId,
    receipt,
    reviewDigest: review.reviewDigest,
    approvalDigest: review.approval.digest,
    finishedAt: nowSeconds()
  });
  return Object.freeze(await buildResult(receipt, false));
}

/**
 * Restore completion facts only from provider observation plus a verified
 * execution progress record. A provider lookup alone cannot prove this
 * adapter created the resource, so a reconciling caller must pass both.
 *
 * A state left `applying` by a crashed process is recoverable the same way: the
 * verified progress record is what proves the attempt finished or aborted.
 */
export async function reconcileExisting({
  review, authorizationId, store, authorizations, provider, observe, accept, buildResult
} = {}) {
  assertExistingReviewUnchanged(review);
  const state = await readState(store, review);
  if (!state || !['failed', 'applying'].includes(state.status) ||
      state.authorizationId !== authorizationId)
    refuse('reconcile_evidence_required');
  if (typeof authorizations?.readVerifiedActivationProgress !== 'function')
    refuse('reconcile_evidence_required');
  const progress = await authorizations.readVerifiedActivationProgress({ authorizationId, review });
  if (!progress || progress.authorizationId !== authorizationId ||
      progress.reviewDigest !== review.reviewDigest || progress.unresolved !== false)
    refuse('reconcile_evidence_required');

  const observation = await observe({ review, receipt: state.receipt ?? null, progress, provider });
  const receipt = await accept(observation, { review, reconciled: true });
  await store.record({ ...fenceOf(review),
    status: 'applied',
    code: null,
    reconciled: true,
    receipt,
    reviewDigest: review.reviewDigest,
    finishedAt: nowSeconds()
  });
  return Object.freeze(await buildResult(receipt, false));
}

/**
 * Revoke exactly the resources a stored removal decision names.
 *
 * The authorization is never accepted as a caller-built object. Destructive
 * removal requires all three of:
 *
 * 1. a stored removal decision — `consumeRemoval` must atomically consume one
 *    stored envelope: exactly one caller wins the claim and receives the
 *    envelope; every other caller is refused. Only the winner may proceed.
 * 2. a mandatory current-authorization callback — `assertCurrentRemoval` is
 *    re-run immediately before the destructive call.
 * 3. a fenced deletion — `remove(receipt, { assertCurrent })` receives the
 *    fence callback and must invoke it after its final identity read and
 *    immediately before the DELETE. A deletion reported without that fence is
 *    refused (`removal_fence_required`) and never recorded as revoked.
 *
 * A missing store is a refusal, not an implicit "authorized".
 *
 * @param {string} input.removalAuthorizationId stored, single-use approval id
 * @param {(receipt) => Promise<boolean>} input.observe true when the resource exists
 * @param {(receipt, {assertCurrent: () => Promise<void>}) => Promise<{deleted: boolean}>} input.remove
 *   exact deletion; must call `assertCurrent` immediately before the DELETE
 * @param {(receipt) => Array<object>} input.expectedResources
 * @param {(input) => Promise<object>} input.buildResult owner result
 */
export async function revokeExisting({
  review, removalAuthorizationId, store, authorizations, expectedResources,
  observe, remove, buildResult
} = {}) {
  assertExistingReviewUnchanged(review);
  const state = await readState(store, review);
  if (state?.status === 'revoked') {
    return Object.freeze({
      ...(await buildResult({ receipt: state.receipt, deleted: [], alreadyAbsent: [], alreadyRevoked: true })),
      alreadyRevoked: true
    });
  }
  if (state?.status !== 'applied' || !state.receipt || state.reviewDigest !== review.reviewDigest)
    refuse('activation_not_applied');

  if (!authorizations || typeof authorizations !== 'object' ||
      typeof authorizations.consumeRemoval !== 'function' ||
      typeof authorizations.assertCurrentRemoval !== 'function' ||
      typeof authorizations.siteStore?.readLiveSite !== 'function' ||
      typeof authorizations.assertCurrentAuthorization !== 'function')
    refuse('removal_authorization_store_required');
  if (typeof removalAuthorizationId !== 'string' || !/^[a-f0-9]{32}$/.test(removalAuthorizationId))
    refuse('removal_authorization_required');

  const owner = review.owner;
  const assertLiveOwner = async () => {
    const site = await authorizations.siteStore.readLiveSite({
      jobId: review.site.jobId,
      githubUserId: owner.githubUserId,
      cloudflareAccountId: owner.cloudflareAccountId
    });
    if (!sameReviewedSite(review, site)) refuse('review_site_changed');
    if (await authorizations.assertCurrentAuthorization({ owner, site }) !== true)
      refuse('removal_authorization_changed');
    return site;
  };
  const site = await assertLiveOwner();

  let stored;
  try {
    stored = await authorizations.consumeRemoval({
      authorizationId: removalAuthorizationId, review, receipt: state.receipt
    });
  } catch (error) {
    refuse(error?.code || 'removal_authorization_required');
  }
  const verified = verifyExistingRemovalAuthorization({
    authorization: stored, review, receipt: state.receipt
  });
  if (!verified.ok || verified.approvalId !== removalAuthorizationId)
    refuse(verified.code || 'removal_authorization_invalid');

  const expected = expectedResources(state.receipt);
  if (!Array.isArray(expected) || expected.length !== verified.resources.length ||
      expected.some((item, index) => {
        const approved = verified.resources[index];
        return !approved || approved.resourceKey !== item.resourceKey ||
          approved.providerName !== item.providerName ||
          approved.providerId !== item.providerId;
      }))
    refuse('removal_resources_changed');

  const assertCurrentRemoval = async () => {
    await assertLiveOwner();
    if (await authorizations.assertCurrentRemoval({
      authorizationId: removalAuthorizationId,
      approvalDigest: verified.approvalDigest,
      review,
      receipt: state.receipt,
      site,
      owner
    }) !== true) refuse('removal_authorization_changed');
    const current = verifyExistingRemovalAuthorization({
      authorization: stored, review, receipt: state.receipt
    });
    if (!current.ok) refuse(current.code);
  };

  const present = await observe(state.receipt);
  let deleted = false;
  if (present) {
    await assertCurrentRemoval();
    // Only the winner of the stored decision claim reaches the destructive
    // call, and the callback receives the fence so the DELETE can be fenced
    // immediately before it runs — after any final identity read inside the
    // callback, so an authorization change during that read stops the delete.
    let fenceCalls = 0;
    const outcome = await remove(state.receipt, {
      assertCurrent: async () => {
        fenceCalls += 1;
        await assertCurrentRemoval();
      }
    });
    if (outcome?.deleted !== true) refuse('removal_unconfirmed');
    if (fenceCalls === 0) refuse('removal_fence_required');
    deleted = true;
  }
  await store.record({ ...fenceOf(review),
    status: 'revoked',
    revoked: true,
    removedApprovalId: verified.approvalId,
    removedApprovalDigest: verified.approvalDigest,
    finishedAt: nowSeconds()
  });
  return Object.freeze(await buildResult({
    receipt: state.receipt,
    deleted: deleted ? expected.map(item => item.resourceKey) : [],
    alreadyAbsent: deleted ? [] : expected.map(item => item.resourceKey),
    alreadyRevoked: false
  }));
}

export { NO_WRITE_CODES, nowSeconds, requireAuthorizations };
