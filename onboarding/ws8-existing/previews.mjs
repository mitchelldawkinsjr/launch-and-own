// Preview-access adapter.
//
// This feature is read-only. It records the owner's request, reads the Pages
// preview policy through the existing trusted reader and never returns a
// preview URL, never claims Cloudflare Access protection and never creates an
// Access application. Withdrawal leaves the Pages setting to the owner and
// returns the exact manual step.
import { readToolkitPreviewStatus } from '../toolkit-preview.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { readState, requireStore } from './activation.mjs';

const refuse = code => { throw new ExistingAdapterError(code); };
const nowSeconds = () => Math.floor(Date.now() / 1000);
const fenceOf = review => ({ service: review.service, jobId: review.site.jobId });

const POLICY_STATES = Object.freeze([
  'disabled', 'configured-unverified', 'unsafe-configuration',
  'unknown-configuration', 'permission-required', 'reauthorization-required',
  'unavailable'
]);

// A read that failed for permission, authorization or availability is not a
// completed check. Keep it retryable so a repeat re-reads after the provider or
// the owner recovers, instead of returning a stale result forever.
const RETRYABLE_STATES = Object.freeze([
  'permission-required', 'reauthorization-required', 'unavailable'
]);

function answer(review, receipt, alreadyComplete) {
  return {
    kind: 'previews-verification',
    service: 'previews',
    jobId: review.site.jobId,
    policyState: receipt.state,
    writesPerformed: false,
    previewUrl: null,
    accessProtection: 'unverified',
    acknowledgement: review.consent.acknowledgePublicPreviews === true,
    exposureNotice: 'Cloudflare Pages previews are public by default. Confirm Access protection ' +
      'before building a preview.',
    alreadyComplete,
    availability: 'not_available',
    promotion: {
      available: false,
      reason: receipt.state === 'unsafe-configuration'
        ? 'preview_policy_unsafe'
        : 'live_provider_evidence_required',
      note: 'A scoped policy still needs verified Access evidence and owner acceptance.'
    }
  };
}

/** Adapter for the shipped trusted reader, so the wiring does not reimplement it. */
export function createToolkitPreviewReader({
  cloudflareAccessToken, assertCurrentAuthorization, fetchFn = fetch
} = {}) {
  return async function read({ review, principal } = {}) {
    return readToolkitPreviewStatus({
      site: {
        githubUserId: review.owner.githubUserId,
        githubOwner: review.owner.githubLogin,
        cloudflareAccountId: review.owner.cloudflareAccountId,
        repositoryId: review.site.repositoryId,
        repositoryName: review.site.repositoryName,
        pagesProjectId: review.site.pagesProjectId,
        pagesProjectName: review.site.pagesProjectName,
        branch: 'main'
      },
      principal,
      cloudflareAccessToken,
      assertCurrentAuthorization,
      fetchFn
    });
  };
}

export function createPreviewAdapter({ store, reader } = {}) {
  requireStore(store);
  if (typeof reader !== 'function') refuse('preview_reader_required');

  return Object.freeze({
    v: 1,
    service: 'previews',

    async apply({ review, principal } = {}) {
      assertExistingReviewUnchanged(review);
      const state = await readState(store, review);
      if (state?.status === 'withdrawn') refuse('preview_request_withdrawn_requires_new_review');
      if (state && typeof state.reviewDigest === 'string' &&
          state.reviewDigest !== review.reviewDigest) refuse('preview_review_changed');
      if (state?.status === 'applied') {
        if (!RETRYABLE_STATES.includes(state.receipt?.state))
          return Object.freeze(await answer(review, state.receipt, true));
        // A retryable result is not complete: fall through and read again.
      }
      // `applying` can be left by an interrupted read, and a `failed` or
      // `retryable` record is retryable by nature. This adapter writes
      // nothing, so re-reading is always safe and recovers the request.
      // An invalid response is persisted as `failed`, never left applying.

      await store.record({ ...fenceOf(review),
        service: review.service,
        jobId: review.site.jobId,
        status: 'applying',
        reviewDigest: review.reviewDigest,
        startedAt: nowSeconds()
      });
      let result;
      try {
        result = await reader({ review, principal });
      } catch (error) {
        await store.record({ ...fenceOf(review), status: 'failed', code: error?.code || 'preview_read_failed',
          finishedAt: nowSeconds() });
        throw error;
      }
      if (!result || typeof result.state !== 'string' || !POLICY_STATES.includes(result.state)) {
        await store.record({ ...fenceOf(review), status: 'failed', code: 'preview_status_invalid',
          finishedAt: nowSeconds() });
        refuse('preview_status_invalid');
      }
      const receipt = Object.freeze({ state: result.state });
      const retryable = RETRYABLE_STATES.includes(result.state);
      await store.record({ ...fenceOf(review),
        status: retryable ? 'retryable' : 'applied',
        code: retryable ? result.state : null,
        receipt,
        reviewDigest: review.reviewDigest,
        finishedAt: nowSeconds()
      });
      return Object.freeze(await answer(review, receipt, false));
    },

    async revoke({ review } = {}) {
      assertExistingReviewUnchanged(review);
      const state = await readState(store, review);
      if (state?.status === 'withdrawn') {
        return Object.freeze({ kind: 'previews-withdrawal', alreadyWithdrawn: true,
          mutationApplied: false, retained: true });
      }
      if (!state) refuse('preview_request_not_found');
      await store.record({ ...fenceOf(review), status: 'withdrawn', withdrawn: true, finishedAt: nowSeconds() });
      return Object.freeze({
        kind: 'previews-withdrawal',
        withdrawn: true,
        mutationApplied: false,
        retained: true,
        accessProtection: 'unverified',
        manualStep: Object.freeze({
          id: 'pages-preview-policy-disable',
          action: 'disable-preview-builds',
          path: 'cloudflare-pages:' + review.site.pagesProjectName,
          note: 'Turning preview builds off is an owner Pages action. Existing preview ' +
            'deployments stay reachable until the owner reviews their Access protection.'
        })
      });
    }
  });
}
