// SEO and redirects adapter.
//
// Both features share the repository's existing atomic site-files publication:
// `buildSiteFilesProposal` decides the exact new files and `publishSiteFiles`
// commits them, opens one pull request and verifies the head commit adds
// exactly those files. WS8 does not implement a second publishing stack.
//
// What this module adds:
// - one stored, single-use owner decision bound to the exact review, proposal,
//   repository, base commit and file digests before any publish/merge/revert;
// - a live tenant/site authorization fence before and after the write;
// - a trusted GitHub readback of the exact pull request and head commit, so a
//   publisher response is never trusted for the head sha or merged flag;
// - an HTTP/deployment check bound to the authorized Pages origin and the exact
//   deployed revision (never an arbitrary origin);
// - truthful recovery of an interrupted attempt from verified provider progress.
import { sha256Text } from '../../imported/bytes.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';
import { verifyPublicationDecision } from './decisions.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { requireStore, readState } from './activation.mjs';
import { sameReviewedSite, SHA40 } from './site.mjs';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const nowSeconds = () => Math.floor(Date.now() / 1000);
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const positive = value => Number.isSafeInteger(value) && value > 0;
const fenceOf = review => ({ service: review.service, jobId: review.site.jobId });

const PAGES_ORIGIN = projectName => 'https://' + projectName + '.pages.dev';
const BRANCH_PREFIX = 'launch-and-own/site-files-';

function fileUrl(origin, path) {
  return origin.replace(/\/$/, '') + '/' + path.replace(/^public\//, '');
}

function authorizedOrigins(review) {
  const origins = new Set([PAGES_ORIGIN(review.site.pagesProjectName)]);
  if (review.hostname) origins.add('https://' + review.hostname);
  if (review.publication?.origin) origins.add(review.publication.origin);
  return origins;
}

function branchFor(review) {
  return BRANCH_PREFIX + review.publication.proposalDigest.slice(0, 20);
}

function answer(review, receipt, alreadyComplete) {
  return {
    kind: 'files-publication',
    service: review.service,
    publicationKind: review.publication.kind,
    files: receipt.files,
    pullRequest: receipt.url,
    pullRequestNumber: receipt.number,
    headSha: receipt.headSha,
    mergeCommitSha: receipt.mergeCommitSha ?? null,
    baseCommitSha: receipt.baseCommitSha,
    merged: receipt.merged,
    changedPaths: receipt.files,
    alreadyComplete,
    availability: 'not_available',
    promotion: {
      available: false,
      reason: 'live_provider_evidence_required',
      note: 'A merged pull request is not proof the page is served. The exact deployed revision, ' +
        'the deployed directive/served bytes and the redirect response must be observed on the ' +
        'authorized Pages origin before promotion.'
    }
  };
}

function sameFiles(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

function requireAuthority(authorizations) {
  if (!authorizations || typeof authorizations !== 'object' ||
      typeof authorizations.decisionStore?.readDecision !== 'function' ||
      typeof authorizations.decisionStore?.claimDecision !== 'function' ||
      typeof authorizations.decisionStore?.finishDecision !== 'function' ||
      typeof authorizations.siteStore?.readLiveSite !== 'function' ||
      typeof authorizations.assertCurrentAuthorization !== 'function')
    refuse('publication_authorization_store_required');
  return authorizations;
}

async function liveFence(authority, review) {
  const site = await authority.siteStore.readLiveSite({
    jobId: review.site.jobId,
    githubUserId: review.owner.githubUserId,
    cloudflareAccountId: review.owner.cloudflareAccountId
  });
  if (!sameReviewedSite(review, site)) refuse('review_site_changed');
  if (await authority.assertCurrentAuthorization({ owner: review.owner, site }) !== true)
    refuse('authorization_changed');
  return site;
}

async function assertCurrent(authority, review, site) {
  if (await authority.assertCurrentAuthorization({ owner: review.owner, site }) !== true)
    refuse('authorization_changed');
}

/** Read-only GitHub metadata client. It never writes. */
function githubClient({ githubToken, fetchFn } = {}) {
  if (typeof githubToken !== 'string' || !githubToken) refuse('github_access_required');
  if (typeof fetchFn !== 'function') refuse('publication_reader_required');
  return async function read(path, { allow404 = false } = {}) {
    let response;
    try {
      response = await fetchFn('https://api.github.com' + path, {
        method: 'GET', redirect: 'manual',
        headers: {
          authorization: 'Bearer ' + githubToken,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'launch-and-own'
        },
        signal: AbortSignal.timeout(8000)
      });
    } catch (error) {
      throw new ExistingAdapterError(error?.code || 'github_read_failed');
    }
    if (response?.status === 404 && allow404) return null;
    if (response?.status === 401 || response?.status === 403 || response?.status === 404)
      refuse('credentials_revoked');
    if (!response?.ok) refuse('github_read_failed');
    try { return await response.json(); } catch { refuse('github_read_failed'); }
  };
}

/**
 * Read the exact pull request and head commit from GitHub and verify the
 * reviewed additions. This is the only source for the stored head sha and
 * merged flag; the publisher's own return value is not authority.
 */
async function readPublishedPullRequest({ review, number, githubToken, fetchFn } = {}) {
  if (!Number.isSafeInteger(number) || number < 1) refuse('publication_unconfirmed');
  const read = githubClient({ githubToken, fetchFn });
  const root = '/repos/' + encodeURIComponent(review.publication.owner) + '/' +
    encodeURIComponent(review.publication.repository);

  const repo = await read(root);
  if (repo?.id !== review.publication.repositoryId || repo?.private !== true ||
      repo?.name !== review.publication.repository || repo?.default_branch !== 'main' ||
      lower(repo?.owner?.login) !== lower(review.publication.owner))
    refuse('repository_mismatch');

  const pull = await read(root + '/pulls/' + number);
  const headSha = lower(pull?.head?.sha);
  if (!Number.isSafeInteger(pull?.number) || pull.number !== number ||
      typeof pull?.html_url !== 'string' ||
      !/^https:\/\/github\.com\//.test(pull.html_url) ||
      pull?.base?.ref !== review.publication.baseBranch ||
      lower(pull?.base?.sha) !== review.site.baseCommitSha ||
      (pull?.head?.repo != null && pull.head.repo.id !== review.publication.repositoryId) ||
      !SHA40.test(headSha))
    refuse('publication_unconfirmed');

  const commit = await read(root + '/commits/' + headSha);
  const expected = review.publication.files.map(file => file.path);
  const files = Array.isArray(commit?.files) ? commit.files : [];
  const added = new Set(files.filter(file => file?.status === 'added').map(file => file.filename));
  if (lower(commit?.sha) !== headSha ||
      !Array.isArray(commit?.parents) || commit.parents.length !== 1 ||
      lower(commit.parents[0]?.sha) !== review.site.baseCommitSha ||
      files.length !== expected.length || added.size !== expected.length ||
      !expected.every(path => added.has(path)))
    refuse('unrelated_change');

  const merged = pull.merged === true || pull.merged_at != null;
  const mergeCommitSha = merged && SHA40.test(pull?.merge_commit_sha || '')
    ? lower(pull.merge_commit_sha)
    : null;
  if (merged && !mergeCommitSha) refuse('publication_merge_unconfirmed');

  return Object.freeze({
    number,
    url: pull.html_url,
    headSha,
    mergeCommitSha,
    baseCommitSha: review.site.baseCommitSha,
    files: Object.freeze([...expected]),
    merged
  });
}

/**
 * Verified provider progress for an interrupted attempt. Read-only: it looks
 * for the deterministic branch and a pull request whose head is that commit.
 * `absent` means no branch and no pull request exist, so re-running cannot open
 * a duplicate; `partial` means a branch exists without a pull request.
 */
async function readPublicationProgress({ review, githubToken, fetchFn } = {}) {
  const read = githubClient({ githubToken, fetchFn });
  const root = '/repos/' + encodeURIComponent(review.publication.owner) + '/' +
    encodeURIComponent(review.publication.repository);
  const branch = branchFor(review);
  const base = {
    readBy: 'github-publication-read',
    verifiedAt: nowSeconds(),
    repositoryId: review.publication.repositoryId,
    baseCommitSha: review.site.baseCommitSha
  };

  let ref = null;
  ref = await read(root + '/git/ref/heads/' + encodeURIComponent(branch), { allow404: true });
  const branchSha = lower(ref?.object?.sha);

  const pulls = await read(root + '/pulls?state=all&per_page=100');
  const list = Array.isArray(pulls) ? pulls : [];
  const candidate = list.find(pull =>
    (lower(pull?.head?.ref) === lower(branch) || lower(pull?.head?.sha) === branchSha) &&
    lower(pull?.base?.sha) === review.site.baseCommitSha);

  if (candidate) {
    const exact = await readPublishedPullRequest({
      review, number: candidate.number, githubToken, fetchFn
    });
    return Object.freeze({ ...base, status: 'pull-request', ...exact });
  }
  if (SHA40.test(branchSha)) return Object.freeze({ ...base, status: 'partial', branch, headSha: branchSha });
  return Object.freeze({ ...base, status: 'absent', branch });
}

function assertProgress(progress, review) {
  if (!progress || progress.readBy !== 'github-publication-read' ||
      !positive(progress.verifiedAt) ||
      progress.repositoryId !== review.publication.repositoryId ||
      progress.baseCommitSha !== review.site.baseCommitSha ||
      !['absent', 'partial', 'pull-request'].includes(progress.status))
    refuse('publication_readback_required');
  return progress;
}

function deploymentOriginAllowed(review, origin) {
  return authorizedOrigins(review).has(origin);
}

/**
 * Verify the exact deployed revision and, for redirects, the deployed directive
 * file digest, then observe the reviewed outcome on the authorized Pages
 * origin. A loopback or arbitrary origin is refused unless a trusted deployment
 * record names it for this exact project and commit.
 */
function assertDeployment(review, publication, deployment) {
  if (!deployment || deployment.readBy !== 'cloudflare-pages-deployment-read' ||
      !positive(deployment.verifiedAt) || deployment.status !== 'success' ||
      deployment.pagesProjectId !== review.site.pagesProjectId ||
      deployment.pagesProjectName !== review.site.pagesProjectName ||
      typeof deployment.deploymentId !== 'string' || !deployment.deploymentId ||
      typeof deployment.origin !== 'string' || !/^https:\/\//.test(deployment.origin) ||
      !deploymentOriginAllowed(review, deployment.origin) ||
      !SHA40.test(deployment.commitSha || ''))
    refuse('deployment_readback_required');
  if (typeof publication?.headSha !== 'string' || !SHA40.test(publication.headSha))
    refuse('published_head_required');
  const deployedRevision = publication.merged === true
    ? publication.mergeCommitSha
    : publication.headSha;
  if (typeof deployedRevision !== 'string' || !SHA40.test(deployedRevision))
    refuse('published_head_required');
  if (lower(deployment.commitSha) !== lower(deployedRevision))
    refuse('deployment_commit_mismatch');
  return deployment;
}

function assertDeployedDirective(review, deployment) {
  if (deployment.filesReadBy !== 'github-deployed-source-read' ||
      !Array.isArray(deployment.files))
    refuse('deployed_directive_readback_required');
  for (const file of review.publication.files) {
    const observed = deployment.files.find(candidate => candidate?.path === file.path);
    if (!observed || lower(observed.sha256) !== lower(file.sha256))
      refuse('deployed_directive_changed', { path: file.path });
  }
  return true;
}

export function createPublicationAdapter({ store, publisher, remover = null, authorizations } = {}) {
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

  function buildReceipt(review, readback) {
    return Object.freeze({
      number: readback.number,
      url: readback.url,
      merged: readback.merged === true,
      files: Object.freeze([...review.publication.files.map(file => file.path)]),
      headSha: readback.headSha,
      mergeCommitSha: readback.mergeCommitSha ?? null,
      baseCommitSha: review.site.baseCommitSha
    });
  }

  async function publishUnderDecision({
    review, authority, site, decisionId, decisionKind, githubToken, fetchFn
  }) {
    let out;
    try {
      out = await publisher({
        owner: review.publication.owner,
        repoName: review.publication.repository,
        repositoryId: review.publication.repositoryId,
        propose: proposeFor(review),
        approvedDigest: review.publication.proposalDigest,
        approvedBaseSha: review.site.baseCommitSha,
        merge: decisionKind === 'merge'
      }, { githubToken, fetchFn });
    } catch (error) {
      const code = error?.code || 'publication_failed';
      await store.record({ ...fenceOf(review),
        status: code === 'approval_digest_mismatch' || code === 'credentials_revoked' ||
          code === 'repository_mismatch' ? 'refused' : 'failed',
        code,
        decisionId,
        decisionKind,
        finishedAt: nowSeconds()
      });
      throw error;
    }

    const expected = review.publication.files.map(file => file.path);
    if (!out || !Number.isSafeInteger(out.number) || out.number < 1 ||
        typeof out.url !== 'string' || !/^https:\/\/github\.com\//.test(out.url) ||
        !sameFiles(out.files, expected)) {
      await store.record({ ...fenceOf(review),
        status: 'failed', code: 'publication_unconfirmed', decisionId, decisionKind,
        finishedAt: nowSeconds()
      });
      refuse('publication_unconfirmed');
    }

    let readback;
    try {
      readback = await readPublishedPullRequest({
        review, number: out.number, githubToken, fetchFn
      });
    } catch (error) {
      await store.record({ ...fenceOf(review),
        status: 'failed', code: error?.code || 'publication_readback_failed',
        decisionId, decisionKind, finishedAt: nowSeconds()
      });
      throw error;
    }

    const receipt = buildReceipt(review, readback);
    if (decisionKind === 'merge' && readback.merged !== true) {
      await store.record({ ...fenceOf(review),
        status: 'failed', code: 'publication_merge_unconfirmed',
        decisionId, decisionKind, receipt, finishedAt: nowSeconds()
      });
      refuse('publication_merge_unconfirmed');
    }
    if (decisionKind !== 'merge' && readback.merged === true) {
      await store.record({ ...fenceOf(review),
        status: 'failed', code: 'merge_not_approved',
        decisionId, decisionKind, receipt, finishedAt: nowSeconds()
      });
      refuse('merge_not_approved');
    }

    try {
      await assertCurrent(authority, review, site);
    } catch (error) {
      await store.record({ ...fenceOf(review),
        status: 'failed', code: error?.code || 'authorization_changed',
        decisionId, decisionKind, receipt, finishedAt: nowSeconds()
      });
      throw error;
    }

    await store.record({ ...fenceOf(review),
      status: 'applied',
      code: null,
      receipt,
      decisionId,
      decisionKind,
      reviewDigest: review.reviewDigest,
      finishedAt: nowSeconds()
    });
    try {
      await authority.decisionStore.finishDecision({
        decisionId, decision: decisionKind, status: 'applied', receipt
      });
    } catch {
      // The provider write and its receipt are already recorded. A failed
      // finish leaves the stored decision single-use; a repeat answers from the
      // receipt and reconcile can re-finish it.
    }
    return Object.freeze(await answer(review, receipt, false));
  }

  /**
   * Check the exact deployed revision and the reviewed outcome on the
   * authorized Pages origin. Redirects are configuration: `_redirects` is not
   * served as a static asset, so its digest is verified in the deployed source
   * and only the reviewed 301 is observed over HTTP.
   */
  async function verifyPublication({
    review, publication, deployment, fetchFn, timeoutMs = 5000
  } = {}) {
    assertExistingReviewUnchanged(review);
    const receipt = publication ?? (await readState(store, review))?.receipt;
    if (!receipt) refuse('publication_receipt_required');
    if (!sameFiles(receipt.files, review.publication.files.map(file => file.path)))
      refuse('publication_receipt_changed');
    if (typeof fetchFn !== 'function') refuse('publication_reader_required');
    assertDeployment(review, receipt, deployment);

    const problems = [];
    const files = [];
    const redirects = [];
    const rules = review.publication.kind === 'redirects'
      ? review.publication.payload.pathRules ?? []
      : [];

    if (review.publication.kind === 'redirects') {
      try {
        assertDeployedDirective(review, deployment);
      } catch (error) {
        problems.push(error?.code || 'deployed_directive_changed');
      }
    } else {
      for (const file of review.publication.files) {
        const url = fileUrl(deployment.origin, file.path);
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
    }

    for (const rule of rules) {
      let ok = false;
      let observed = null;
      try {
        const response = await fetchFn(deployment.origin.replace(/\/$/, '') + rule.from, {
          redirect: 'manual', signal: AbortSignal.timeout(timeoutMs)
        });
        const location = response?.headers?.get?.('location') ?? null;
        observed = { status: response?.status ?? null, location };
        let locationOk = false;
        try {
          const target = new URL(location, deployment.origin);
          locationOk = target.origin === new URL(deployment.origin).origin &&
            target.pathname === rule.to;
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
      origin: deployment.origin,
      deployment: Object.freeze({
        deploymentId: deployment.deploymentId,
        commitSha: lower(deployment.commitSha),
        pagesProjectId: deployment.pagesProjectId
      })
    });
  }

  return Object.freeze({
    v: 1,
    service: 'redirects|seo',

    async apply({ review, decisionId, githubToken, fetchFn, merge } = {}) {
      assertExistingReviewUnchanged(review);
      if (review.publication.kind !== 'redirects' && review.publication.kind !== 'seo')
        refuse('publication_review_required');
      const authority = requireAuthority(authorizations);
      const site = await liveFence(authority, review);

      const state = await readState(store, review);
      if (state?.status === 'revoked' || state?.status === 'withdrawn')
        refuse('publication_withdrawn_requires_new_review');
      if (state?.status === 'applied') {
        if (state.reviewDigest !== review.reviewDigest) refuse('publication_review_changed');
        if ((merge === true) !== (state.receipt?.merged === true))
          refuse('publication_already_complete');
        return Object.freeze(await answer(review, state.receipt, true));
      }
      if (state?.status === 'failed') refuse('publication_reconcile_required');

      if (state?.status === 'applying') {
        const previous = state.decisionId;
        if (typeof previous !== 'string' || !/^[a-f0-9]{32}$/.test(previous) ||
            !['publish', 'merge'].includes(state.decisionKind))
          refuse('publication_reconcile_required');
        const progress = assertProgress(await readPublicationProgress({
          review, githubToken, fetchFn
        }), review);
        if (progress.status === 'pull-request') {
          const receipt = buildReceipt(review, progress);
          await store.record({ ...fenceOf(review),
            status: 'applied', code: null, receipt, decisionId: previous,
            decisionKind: state.decisionKind, reviewDigest: review.reviewDigest,
            finishedAt: nowSeconds()
          });
          try {
            await authority.decisionStore.finishDecision({
              decisionId: previous, decision: state.decisionKind,
              status: 'applied', receipt
            });
          } catch {}
          return Object.freeze(await answer(review, receipt, false));
        }
        if (progress.status !== 'absent') refuse('publication_reconcile_required');
        if (typeof authority.decisionStore.resumeDecision !== 'function')
          refuse('publication_resume_requires_new_decision');
        const resumed = await authority.decisionStore.resumeDecision({
          decisionId: previous, decision: state.decisionKind, review, evidence: progress
        });
        if (resumed !== true) refuse('publication_decision_changed');
        return publishUnderDecision({
          review, authority, site, decisionId: previous,
          decisionKind: state.decisionKind, githubToken, fetchFn
        });
      }

      const decisionKind = merge === true ? 'merge' : 'publish';
      if (merge === true && review.publication.merge !== true) refuse('merge_not_approved');
      if (typeof decisionId !== 'string' || !/^[a-f0-9]{32}$/.test(decisionId))
        refuse('publication_decision_required');
      const stored = await authority.decisionStore.readDecision({
        decisionId, decision: decisionKind, review
      });
      if (!stored) refuse('publication_decision_required');
      const verified = verifyPublicationDecision({
        decision: stored, review, expected: decisionKind
      });
      if (!verified.ok) refuse(verified.code);
      const claimed = await authority.decisionStore.claimDecision({
        decisionId, decision: decisionKind, review, envelopeDigest: verified.approvalDigest
      });
      if (claimed !== true) refuse('publication_decision_already_claimed');

      await store.record({ ...fenceOf(review),
        service: review.service,
        jobId: review.site.jobId,
        status: 'applying',
        decisionId,
        decisionKind,
        reviewDigest: review.reviewDigest,
        startedAt: nowSeconds()
      });
      return publishUnderDecision({
        review, authority, site, decisionId, decisionKind, githubToken, fetchFn
      });
    },

    /**
     * Adopt a verified provider state after an interrupted or failed attempt.
     * A readback of `pull-request` is adopted; a verified `absent` re-arms the
     * single-use decision and resumes without opening a duplicate pull request.
     * A `partial` branch is never guessed at.
     */
    async reconcile({ review, readback, githubToken, fetchFn } = {}) {
      assertExistingReviewUnchanged(review);
      const authority = requireAuthority(authorizations);
      const site = await liveFence(authority, review);
      const state = await readState(store, review);
      if (!state || !['failed', 'applying'].includes(state.status))
        refuse('publication_reconcile_required');
      if (!readback || readback.readBy !== 'github-publication-read' ||
          !positive(readback.verifiedAt) ||
          readback.repositoryId !== review.publication.repositoryId ||
          readback.baseCommitSha !== review.site.baseCommitSha)
        refuse('publication_readback_required');

      const status = readback.status ?? (readback.number ? 'pull-request' : undefined);
      if (status === 'partial') refuse('publication_resume_required');
      if (status === 'absent') {
        if (typeof state.decisionId !== 'string' || !/^[a-f0-9]{32}$/.test(state.decisionId) ||
            typeof authority.decisionStore.resumeDecision !== 'function')
          refuse('publication_resume_requires_new_decision');
        const resumed = await authority.decisionStore.resumeDecision({
          decisionId: state.decisionId, decision: state.decisionKind, review, evidence: readback
        });
        if (resumed !== true) refuse('publication_decision_changed');
        await store.record({ ...fenceOf(review),
          status: 'applying', decisionId: state.decisionId,
          decisionKind: state.decisionKind, reviewDigest: review.reviewDigest,
          startedAt: nowSeconds()
        });
        return publishUnderDecision({
          review, authority, site, decisionId: state.decisionId,
          decisionKind: state.decisionKind, githubToken, fetchFn
        });
      }
      if (status !== 'pull-request') refuse('publication_readback_required');

      const expected = review.publication.files.map(file => file.path);
      if (!sameFiles(readback.files, expected) ||
          !Number.isSafeInteger(readback.number) || readback.number < 1 ||
          typeof readback.url !== 'string' || !/^https:\/\/github\.com\//.test(readback.url) ||
          !SHA40.test(readback.headSha || '') ||
          typeof readback.merged !== 'boolean')
        refuse('publication_readback_unconfirmed');
      if (readback.merged === true && review.publication.merge !== true)
        refuse('merge_not_approved');

      const receipt = Object.freeze({
        number: readback.number,
        url: readback.url,
        merged: readback.merged,
        files: Object.freeze([...expected]),
        headSha: lower(readback.headSha),
        mergeCommitSha: readback.merged === true && SHA40.test(readback.mergeCommitSha || '')
          ? lower(readback.mergeCommitSha)
          : null,
        baseCommitSha: review.site.baseCommitSha,
        reconciled: true
      });
      await store.record({ ...fenceOf(review),
        status: 'applied',
        code: null,
        receipt,
        decisionId: state.decisionId ?? null,
        decisionKind: state.decisionKind ?? null,
        reviewDigest: review.reviewDigest,
        finishedAt: nowSeconds()
      });
      if (typeof state.decisionId === 'string' && state.decisionKind) {
        try {
          await authority.decisionStore.finishDecision({
            decisionId: state.decisionId, decision: state.decisionKind,
            status: 'applied', receipt
          });
        } catch {}
      }
      return Object.freeze(await answer(review, receipt, false));
    },

    /**
     * Withdraw is the default: published files are owner history, so no delete
     * happens unless the wiring supplies a reviewed revert publisher *and* a
     * stored single-use revert decision bound to the exact applied receipt.
     */
    async revoke({ review, revertDecisionId, revertPublisher, fetchFn, deployment } = {}) {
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

      const authority = requireAuthority(authorizations);
      const site = await liveFence(authority, review);
      if (typeof revertDecisionId !== 'string' || !/^[a-f0-9]{32}$/.test(revertDecisionId))
        refuse('revert_decision_required');
      const stored = await authority.decisionStore.readDecision({
        decisionId: revertDecisionId, decision: 'revert', review
      });
      if (!stored) refuse('revert_decision_required');
      const verified = verifyPublicationDecision({
        decision: stored, review, receipt: state.receipt, expected: 'revert'
      });
      if (!verified.ok) refuse(verified.code);
      const claimed = await authority.decisionStore.claimDecision({
        decisionId: revertDecisionId, decision: 'revert', review,
        envelopeDigest: verified.approvalDigest
      });
      if (claimed !== true) refuse('revert_decision_already_claimed');

      const check = await verifyPublication({
        review, publication: state.receipt, deployment, fetchFn
      });
      if (!check.verified) refuse('published_content_changed', { problems: check.problems });

      const out = await removal({
        owner: review.publication.owner,
        repoName: review.publication.repository,
        repositoryId: review.publication.repositoryId,
        paths: state.receipt.files,
        baseCommitSha: review.site.baseCommitSha
      });
      if (!out || !sameFiles(out.removed, state.receipt.files)) refuse('revert_unconfirmed');
      await assertCurrent(authority, review, site);
      await store.record({ ...fenceOf(review), status: 'revoked', finishedAt: nowSeconds() });
      await authority.decisionStore.finishDecision({
        decisionId: revertDecisionId, decision: 'revert', status: 'revoked',
        receipt: state.receipt
      });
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
