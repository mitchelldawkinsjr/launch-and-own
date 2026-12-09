// SEO and redirects adapter.
//
// Both features share the repository's existing atomic site-files publication:
// `buildSiteFilesProposal` decides the exact new files and `publishSiteFiles`
// commits them, opens one pull request and verifies the head commit adds
// exactly those files. WS8 does not implement a second publishing stack; it
// adds the review digest, the local publication check and a truthful
// repeat/withdraw/revert lifecycle.
import { sha256Text } from '../../imported/bytes.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { requireStore, readState } from './activation.mjs';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const nowSeconds = () => Math.floor(Date.now() / 1000);
const fenceOf = review => ({ service: review.service, jobId: review.site.jobId });

function fileUrl(origin, path) {
  return origin.replace(/\/$/, '') + '/' + path.replace(/^public\//, '');
}

function answer(review, receipt, alreadyComplete) {
  return {
    kind: 'files-publication',
    service: review.service,
    publicationKind: review.publication.kind,
    files: receipt.files,
    pullRequest: receipt.url,
    pullRequestNumber: receipt.number,
    merged: receipt.merged,
    changedPaths: receipt.files,
    alreadyComplete,
    availability: 'not_available',
    promotion: {
      available: false,
      reason: 'live_provider_evidence_required',
      note: 'A merged pull request is not proof the page is served. Published bytes and the ' +
        'redirect response must be observed on the exact commit before promotion.'
    }
  };
}

function sameFiles(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

export function createPublicationAdapter({ store, publisher, remover = null } = {}) {
  requireStore(store);
  if (typeof publisher !== 'function') refuse('publisher_not_configured');

  function proposeFor(review) {
    return paths => buildSiteFilesProposal({
      kind: review.publication.kind,
      payload: review.publication.payload,
      paths,
      origin: review.publication.origin ?? undefined
    });
  }

  /**
   * Check the served bytes (and, for redirects, the response) against the
   * exact reviewed content. This is a real HTTP observation, not a claim.
   */
  async function verifyPublication({
    review, publication, fetchFn, origin, timeoutMs = 5000
  } = {}) {
    assertExistingReviewUnchanged(review);
    const receipt = publication ?? (await readState(store, review))?.receipt;
    if (!receipt) refuse('publication_receipt_required');
    if (!sameFiles(receipt.files, review.publication.files.map(file => file.path)))
      refuse('publication_receipt_changed');
    const base = origin ?? 'https://' + review.site.pagesProjectName + '.pages.dev';
    if (typeof fetchFn !== 'function' || typeof base !== 'string' ||
        !/^https?:\/\//.test(base)) refuse('publication_reader_required');

    const problems = [];
    const files = [];
    for (const file of review.publication.files) {
      const url = fileUrl(base, file.path);
      let ok = false;
      try {
        const response = await fetchFn(url, {
          redirect: 'manual', signal: AbortSignal.timeout(timeoutMs)
        });
        ok = response?.status === 200 && await sha256Text(await response.text()) === file.sha256;
      } catch {
        ok = false;
      }
      files.push(Object.freeze({ path: file.path, ok }));
      if (!ok) problems.push('served_bytes_mismatch:' + file.path);
    }

    const redirects = [];
    const rules = review.publication.kind === 'redirects'
      ? review.publication.payload.pathRules ?? []
      : [];
    for (const rule of rules) {
      let ok = false;
      let observed = null;
      try {
        const response = await fetchFn(base.replace(/\/$/, '') + rule.from, {
          redirect: 'manual', signal: AbortSignal.timeout(timeoutMs)
        });
        const location = response?.headers?.get?.('location') ?? null;
        observed = { status: response?.status ?? null, location };
        let locationOk = false;
        try {
          const target = new URL(location, base);
          locationOk = target.origin === new URL(base).origin && target.pathname === rule.to;
        } catch {
          locationOk = false;
        }
        ok = response?.status === 301 && locationOk;
      } catch {
        ok = false;
      }
      redirects.push(Object.freeze({ from: rule.from, to: rule.to, ok, observed }));
      if (!ok) problems.push('redirect_not_observed:' + rule.from);
    }

    return Object.freeze({
      verified: problems.length === 0,
      problems: Object.freeze(problems),
      files: Object.freeze(files),
      redirects: Object.freeze(redirects),
      checkedAt: nowSeconds(),
      origin: base
    });
  }

  return Object.freeze({
    v: 1,
    service: 'redirects|seo',

    async apply({
      review, githubToken, fetchFn, merge, approvedBaseSha
    } = {}) {
      assertExistingReviewUnchanged(review);
      if (review.publication.kind !== 'redirects' && review.publication.kind !== 'seo')
        refuse('publication_review_required');
      const state = await readState(store, review);
      if (state?.status === 'revoked' || state?.status === 'withdrawn')
        refuse('publication_withdrawn_requires_new_review');
      if (state?.status === 'applied') {
        if (state.reviewDigest !== review.reviewDigest) refuse('publication_review_changed');
        if ((merge === true) !== (state.receipt?.merged === true))
          refuse('publication_already_complete');
        return Object.freeze(await answer(review, state.receipt, true));
      }
      if (state?.status === 'applying') refuse('publication_in_progress');
      if (state?.status === 'failed') refuse('publication_reconcile_required');

      const shouldMerge = merge === true;
      if (shouldMerge && review.publication.merge !== true) refuse('merge_not_approved');
      if (approvedBaseSha !== undefined && approvedBaseSha !== review.site.baseCommitSha)
        refuse('base_commit_changed');

      await store.record({ ...fenceOf(review),
        service: review.service,
        jobId: review.site.jobId,
        status: 'applying',
        reviewDigest: review.reviewDigest,
        startedAt: nowSeconds()
      });

      let out;
      try {
        out = await publisher({
          owner: review.publication.owner,
          repoName: review.publication.repository,
          repositoryId: review.publication.repositoryId,
          propose: proposeFor(review),
          approvedDigest: review.publication.proposalDigest,
          approvedBaseSha: review.site.baseCommitSha,
          merge: shouldMerge
        }, { githubToken, fetchFn });
      } catch (error) {
        const code = error?.code || 'publication_failed';
        await store.record({ ...fenceOf(review),
          status: code === 'approval_digest_mismatch' || code === 'credentials_revoked' ||
            code === 'repository_mismatch' ? 'refused' : 'failed',
          code,
          finishedAt: nowSeconds()
        });
        throw error;
      }
      const expected = review.publication.files.map(file => file.path);
      if (!out || !Number.isSafeInteger(out.number) || out.number < 1 ||
          typeof out.url !== 'string' || !/^https:\/\/github\.com\//.test(out.url) ||
          !sameFiles(out.files, expected) || out.merged !== shouldMerge)
        refuse('publication_unconfirmed');
      const receipt = Object.freeze({
        number: out.number,
        url: out.url,
        merged: out.merged === true,
        files: Object.freeze([...expected]),
        headSha: typeof out.headSha === 'string' ? out.headSha.toLowerCase() : null,
        baseCommitSha: review.site.baseCommitSha
      });
      await store.record({ ...fenceOf(review),
        status: 'applied',
        code: null,
        receipt,
        reviewDigest: review.reviewDigest,
        finishedAt: nowSeconds()
      });
      return Object.freeze(await answer(review, receipt, false));
    },

    /**
     * Adopt a publication the wiring read back from GitHub after a failed
     * attempt. The facts must be an authoritative pull-request read (not a
     * client payload), match the exact reviewed files and base commit, and
     * agree on whether it merged. A blind retry is refused, so a failed
     * attempt cannot open a second pull request.
     *
     * @param {object} input
     * @param {object} input.review
     * @param {object} input.readback `{readBy, verifiedAt, repositoryId, baseCommitSha, number, url, files, merged, headSha}`
     */
    async reconcile({ review, readback } = {}) {
      assertExistingReviewUnchanged(review);
      const state = await readState(store, review);
      if (!state || state.status !== 'failed') refuse('publication_reconcile_required');
      if (!readback || readback.readBy !== 'github-pull-request-read' ||
          !Number.isSafeInteger(readback.verifiedAt) || readback.verifiedAt < 1)
        refuse('publication_readback_required');
      if (readback.repositoryId !== review.publication.repositoryId ||
          readback.baseCommitSha !== review.site.baseCommitSha)
        refuse('publication_readback_changed');
      const expected = review.publication.files.map(file => file.path);
      if (!sameFiles(readback.files, expected) ||
          !Number.isSafeInteger(readback.number) || readback.number < 1 ||
          typeof readback.url !== 'string' || !/^https:\/\/github\.com\//.test(readback.url) ||
          (readback.headSha !== null && !/^[a-f0-9]{40}$/i.test(readback.headSha)) ||
          typeof readback.merged !== 'boolean')
        refuse('publication_readback_unconfirmed');
      if (readback.merged === true && review.publication.merge !== true)
        refuse('merge_not_approved');
      const receipt = Object.freeze({
        number: readback.number,
        url: readback.url,
        merged: readback.merged,
        files: Object.freeze([...expected]),
        headSha: readback.headSha ? readback.headSha.toLowerCase() : null,
        baseCommitSha: review.site.baseCommitSha,
        reconciled: true
      });
      await store.record({ ...fenceOf(review),
        status: 'applied',
        code: null,
        receipt,
        reviewDigest: review.reviewDigest,
        finishedAt: nowSeconds()
      });
      return Object.freeze(await answer(review, receipt, false));
    },

    /**
     * Withdraw is the default: published files are owner history, so no delete
     * happens unless the wiring supplies a reviewed revert publisher.
     */
    async revoke({ review, revertPublisher, fetchFn, origin } = {}) {
      assertExistingReviewUnchanged(review);
      const state = await readState(store, review);
      if (state?.status === 'revoked' || state?.status === 'withdrawn') {
        return Object.freeze({
          kind: 'files-withdrawal',
          service: review.service,
          alreadyWithdrawn: true,
          reverted: state.status === 'revoked',
          historyRetained: true
        });
      }
      if (state?.status !== 'applied' || !state.receipt)
        refuse('publication_not_applied');

      const removal = typeof remover === 'function' ? remover : revertPublisher;
      if (typeof removal !== 'function') {
        await store.record({ ...fenceOf(review), status: 'withdrawn', finishedAt: nowSeconds() });
        return Object.freeze({
          kind: 'files-withdrawal',
          service: review.service,
          withdrawn: true,
          reverted: false,
          historyRetained: true,
          mutationApplied: false,
          manualStep: Object.freeze({
            id: review.publication.kind + '-revert',
            action: 'open-reviewed-revert-commit',
            paths: Object.freeze(state.receipt.files),
            note: 'Published files are owner history. A revert is a new reviewed commit; this ' +
              'adapter never deletes or rewrites history.'
          })
        });
      }

      if (typeof fetchFn === 'function') {
        const check = await verifyPublication({ review, publication: state.receipt, fetchFn, origin });
        if (!check.verified) refuse('published_content_changed', { problems: check.problems });
      }
      const out = await removal({
        owner: review.publication.owner,
        repoName: review.publication.repository,
        repositoryId: review.publication.repositoryId,
        paths: state.receipt.files,
        baseCommitSha: review.site.baseCommitSha
      });
      if (!out || !sameFiles(out.removed, state.receipt.files)) refuse('revert_unconfirmed');
      await store.record({ ...fenceOf(review), status: 'revoked', finishedAt: nowSeconds() });
      return Object.freeze({
        kind: 'files-withdrawal',
        service: review.service,
        reverted: true,
        withdrawn: false,
        removed: Object.freeze([...state.receipt.files]),
        headSha: typeof out.headSha === 'string' ? out.headSha.toLowerCase() : null,
        historyRetained: true,
        mutationApplied: true
      });
    },

    verifyPublication
  });
}
