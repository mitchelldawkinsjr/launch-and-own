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
// - a live tenant/site authorization fence re-checked immediately before every
//   provider mutation — publish, merge and revert — and again after the write;
// - a trusted GitHub readback of the exact pull request, head commit and blob
//   bytes: a head changed after the publisher opened the pull request is
//   refused (`published_content_changed`), never stored as the applied head;
// - a deployment check that reads the applied receipt from the trusted tenant
//   store and the Pages deployment from the adapter's configured authenticated
//   reader: the observed origin must be an alias of that exact deployment, and
//   the deployed revision must equal the receipt's head (or merge commit);
// - an HTTP check on that origin: served bytes for SEO files, the reviewed 301
//   for redirects, plus a `/_redirects` request — a host that serves the
//   directive must serve the exact reviewed bytes, and when the platform
//   consumes the file instead (Cloudflare Pages documents that `_redirects`
//   "will not itself be served as a static asset"), the digest is verified
//   through the deployment's trusted source read;
// - truthful recovery of an interrupted attempt from verified provider
//   progress, bound to the stored review and decision kind, with the resumed
//   write re-claiming its decision before it runs.
import { base64Decode, gitBlobSha, sha256Bytes, sha256Text } from '../../imported/bytes.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';
import { verifyPublicationDecision } from './decisions.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { requireStore, readState } from './activation.mjs';
import { sameReviewedSite, SHA40 } from './site.mjs';
import { pagesOrigin } from './pages-deployment.mjs';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const nowSeconds = () => Math.floor(Date.now() / 1000);
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const positive = value => Number.isSafeInteger(value) && value > 0;
const fenceOf = review => ({ service: review.service, jobId: review.site.jobId });

const BRANCH_PREFIX = 'launch-and-own/site-files-';
const DIRECTIVE_PATH = 'public/_redirects';

function fileUrl(origin, path) {
  return origin.replace(/\/$/, '') + '/' + path.replace(/^public\//, '');
}

function branchFor(review) {
  return BRANCH_PREFIX + review.publication.proposalDigest.slice(0, 20);
}

function repoRoot(review) {
  return '/repos/' + encodeURIComponent(review.publication.owner) + '/' +
    encodeURIComponent(review.publication.repository);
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
      typeof authorizations.decisionStore?.assertCurrentDecision !== 'function' ||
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

function validateDecision(stored, decisionId, decisionKind, review, receipt) {
  if (stored?.decisionId !== decisionId) refuse('publication_decision_changed');
  const verified = verifyPublicationDecision({ decision: stored, review, expected: decisionKind, receipt });
  if (!verified.ok) refuse(verified.code);
  return verified;
}

async function assertClaim({ authority, review, decision, claimId, receipt }) {
  const site = await liveFence(authority, review);
  if (await authority.decisionStore.assertCurrentDecision({
    decisionId: decision.decisionId, decision: decision.decision, review, claimId,
    envelopeDigest: decision.approvalDigest, owner: review.owner, site
  }) !== true) refuse('publication_decision_changed');
  validateDecision(decision, decision.decisionId, decision.decision, review, receipt);
}

function guardedGithubFetch(fetchFn, review, check) {
  const transport = fetchFn ?? fetch;
  return async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = (options?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.origin !== 'https://api.github.com' || url.username || url.password ||
        (url.pathname !== repoRoot(review) && !url.pathname.startsWith(repoRoot(review) + '/')))
      refuse('publication_provider_target_changed');
    if (method !== 'GET' && method !== 'HEAD') await check();
    return transport(input, { ...options, redirect: 'manual' });
  };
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
 * Read one commit from GitHub and prove it is exactly the reviewed addition:
 * a single parent (the approved base commit), only `added` files at exactly the
 * reviewed paths, and — decisive for the stored head — the exact reviewed
 * bytes. Every blob at the head is read back: its Git blob identity is
 * recomputed from the served content and its SHA-256 must equal the reviewed
 * file digest. A head changed after the publisher opened the pull request is
 * refused here (`published_content_changed` / `unrelated_change`) instead of
 * being recorded as the applied head.
 */
async function readReviewedHeadCommit({ read, root, review, headSha }) {
  if (typeof headSha !== 'string' || !SHA40.test(headSha)) refuse('unrelated_change');
  const commit = await read(root + '/commits/' + lower(headSha));
  const expected = review.publication.files.map(file => file.path);
  const files = Array.isArray(commit?.files) ? commit.files : [];
  const added = new Map(files
    .filter(file => file?.status === 'added')
    .map(file => [file.filename, file.sha]));
  if (lower(commit?.sha) !== lower(headSha) ||
      !Array.isArray(commit?.parents) || commit.parents.length !== 1 ||
      lower(commit.parents[0]?.sha) !== review.site.baseCommitSha ||
      files.length !== expected.length || added.size !== expected.length ||
      !expected.every(path => added.has(path)))
    refuse('unrelated_change');
  for (const file of review.publication.files) {
    const blobSha = lower(added.get(file.path) || '');
    if (!SHA40.test(blobSha)) refuse('unrelated_change');
    const blob = await read(root + '/git/blobs/' + blobSha, { allow404: true });
    if (!blob || blob.encoding !== 'base64' || typeof blob.content !== 'string')
      refuse('published_content_changed');
    const bytes = base64Decode(blob.content);
    if (lower(await gitBlobSha(bytes)) !== blobSha)
      refuse('published_content_changed');
    if (lower(await sha256Bytes(bytes)) !== lower(file.sha256))
      refuse('published_content_changed');
  }
  return lower(headSha);
}

/**
 * Read the exact pull request and its head commit from GitHub and verify the
 * reviewed additions byte-for-byte. This is the only source for the stored
 * head sha and merged flag; the publisher's own return value is not authority.
 */
async function readPublishedPullRequest({ review, number, githubToken, fetchFn } = {}) {
  if (!Number.isSafeInteger(number) || number < 1) refuse('publication_unconfirmed');
  const read = githubClient({ githubToken, fetchFn });
  const root = repoRoot(review);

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

  const verifiedHead = await readReviewedHeadCommit({ read, root, review, headSha });

  const merged = pull.merged === true || pull.merged_at != null;
  const mergeCommitSha = merged && SHA40.test(pull?.merge_commit_sha || '')
    ? lower(pull.merge_commit_sha)
    : null;
  if (merged && !mergeCommitSha) refuse('publication_merge_unconfirmed');

  return Object.freeze({
    number,
    url: pull.html_url,
    headSha: verifiedHead,
    mergeCommitSha,
    baseCommitSha: review.site.baseCommitSha,
    files: Object.freeze([...review.publication.files.map(file => file.path)]),
    merged
  });
}

/**
 * Verified provider progress for an interrupted attempt, read by this adapter
 * through GitHub — never accepted from the caller of `reconcile`. Read-only:
 * it looks for the deterministic branch and a pull request whose head is that
 * commit. `absent` means no branch and no pull request exist, so a resume
 * cannot open a duplicate; `partial` means a branch exists without a pull
 * request.
 */
async function readPublicationProgress({ review, githubToken, fetchFn } = {}) {
  const read = githubClient({ githubToken, fetchFn });
  const root = repoRoot(review);
  const branch = branchFor(review);
  const base = {
    readBy: 'github-publication-read',
    verifiedAt: nowSeconds(),
    repositoryId: review.publication.repositoryId,
    baseCommitSha: review.site.baseCommitSha
  };

  const ref = await read(root + '/git/ref/heads/' + encodeURIComponent(branch), { allow404: true });
  const branchSha = lower(ref?.object?.sha);
  if (ref && !SHA40.test(branchSha)) refuse('publication_readback_required');

  const query = new URLSearchParams({
    state: 'all', head: review.publication.owner + ':' + branch, base: 'main', per_page: '100'
  });
  const pulls = await read(root + '/pulls?' + query);
  if (!Array.isArray(pulls) || pulls.length >= 100) refuse('publication_readback_required');
  const matching = pulls.filter(pull => pull?.head?.ref === branch &&
    pull.head.repo?.id === review.publication.repositoryId);
  if (matching.length !== pulls.length || matching.length > 1)
    refuse('publication_readback_required');
  const [candidate] = matching;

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

/**
 * The deployment record must come from the adapter's configured authenticated
 * reader, name this exact Pages project and account, prove the observed origin
 * serves this deployment, and
 * carry the exact deployed revision: the receipt's merge commit when merged,
 * its head otherwise.
 */
function assertDeployment(review, receipt, deployment) {
  if (!deployment || typeof deployment !== 'object' ||
      !positive(deployment.verifiedAt) || deployment.status !== 'success' ||
      deployment.cloudflareAccountId !== review.owner.cloudflareAccountId ||
      deployment.pagesProjectId !== review.site.pagesProjectId ||
      deployment.pagesProjectName !== review.site.pagesProjectName ||
      typeof deployment.deploymentId !== 'string' || !deployment.deploymentId ||
      !SHA40.test(deployment.commitSha || ''))
    refuse('deployment_readback_required');
  const deployedRevision = receipt.merged === true ? receipt.mergeCommitSha : receipt.headSha;
  if (typeof deployedRevision !== 'string' || !SHA40.test(deployedRevision))
    refuse('published_head_required');
  if (lower(deployment.commitSha) !== lower(deployedRevision))
    refuse('deployment_commit_mismatch');
  if (pagesOrigin(deployment.origin) !== deployment.origin ||
      deployment.servedAlias?.origin !== deployment.origin ||
      deployment.servedAlias?.deploymentId !== deployment.deploymentId ||
      (review.publication.kind === 'seo' && deployment.origin !== review.publication.origin))
    refuse('deployment_origin_mismatch');
  return deployment;
}

/** The deployed source must carry the exact reviewed directive digest. */
function assertDeployedDirective(review, deployment) {
  if (!Array.isArray(deployment?.sourceFiles)) refuse('deployed_directive_readback_required');
  for (const file of review.publication.files) {
    const observed = deployment.sourceFiles.find(candidate => candidate?.path === file.path);
    if (!observed || lower(observed.sha256) !== lower(file.sha256))
      refuse('deployed_directive_changed', { path: file.path });
  }
  return true;
}

export function createPublicationAdapter({
  store, publisher, remover = null, authorizations, deploymentReader = null
} = {}) {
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
    review, authority, decision, claimId, githubToken, fetchFn
  }) {
    // The decision claim and the lifecycle record are awaited store
    // operations. A revocation that lands anywhere in that window must stop
    // the write, so the live tenant/site authorization is re-checked
    // immediately before the provider mutation — publish or merge.
    const { decisionId, decision: decisionKind } = decision;
    const check = () => assertClaim({ authority, review, decision, claimId });
    try {
      await check();
    } catch (error) {
      await store.record({ ...fenceOf(review),
        status: 'refused',
        code: error?.code || 'authorization_changed',
        decisionId,
        decisionKind,
        finishedAt: nowSeconds()
      });
      throw error;
    }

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
      }, { githubToken, fetchFn: guardedGithubFetch(fetchFn, review, check) });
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
      await check();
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
        decisionId, decision: decisionKind, claimId, status: 'applied', receipt
      });
    } catch {
      // The provider write and its receipt are already recorded. A failed
      // finish leaves the stored decision single-use; a repeat answers from the
      // receipt and reconcile can re-finish it.
    }
    return Object.freeze(await answer(review, receipt, false));
  }

  /**
   * Recover one interrupted or failed attempt from verified provider progress
   * read through GitHub, never from a caller-supplied readback. The recovery
   * is bound to the stored review digest and decision kind: an unmerged pull
   * request cannot be marked applied under a merge decision, a merged one
   * cannot be adopted under a publish decision, and a partial branch is either
   * proven to be the exact reviewed addition — leaving a defined owner
   * recovery path — or refused outright. A verified pre-PR absence resumes the
   * stored decision and claims it again before the write runs.
   */
  async function recoverInterruptedAttempt({
    review, authority, state, githubToken, fetchFn
  }) {
    if (state.reviewDigest !== review.reviewDigest) refuse('publication_review_changed');
    const previous = state.decisionId;
    const decisionKind = state.decisionKind;
    if (typeof previous !== 'string' || !/^[a-f0-9]{32}$/.test(previous) ||
        !['publish', 'merge'].includes(decisionKind) || typeof state.claimId !== 'string' ||
        (decisionKind === 'merge' && review.publication.merge !== true))
      refuse('publication_reconcile_required');
    const stored = await authority.decisionStore.readDecision({
      decisionId: previous, decision: decisionKind, review
    });
    if (!stored) refuse('publication_reconcile_required');
    const verified = validateDecision(stored, previous, decisionKind, review);
    const check = () => assertClaim({ authority, review, decision: stored, claimId: state.claimId });
    await check();

    const progress = assertProgress(
      await readPublicationProgress({ review, githubToken, fetchFn }), review);
    await check();

    if (progress.status === 'pull-request') {
      if (decisionKind === 'merge' && progress.merged !== true)
        refuse('publication_merge_unconfirmed');
      if (decisionKind !== 'merge' && progress.merged === true)
        refuse('merge_not_approved');
      const receipt = buildReceipt(review, progress);
      await store.record({ ...fenceOf(review),
        status: 'applied', code: null, receipt, decisionId: previous,
        decisionKind, claimId: state.claimId, reviewDigest: review.reviewDigest, finishedAt: nowSeconds()
      });
      try {
        await authority.decisionStore.finishDecision({
          decisionId: previous, decision: decisionKind, claimId: state.claimId, status: 'applied', receipt
        });
      } catch {}
      return Object.freeze(await answer(review, receipt, false));
    }

    if (progress.status === 'partial') {
      // A branch exists without a pull request. Never guess at its content and
      // never open a second publication over it: verify the branch head is
      // exactly the reviewed addition, then leave a defined owner recovery
      // path — open the pull request yourself, or delete the branch and
      // reconcile again so the stored decision resumes.
      let reviewedHead = false;
      try {
        const read = githubClient({ githubToken, fetchFn });
        await readReviewedHeadCommit({
          read, root: repoRoot(review), review, headSha: progress.headSha
        });
        reviewedHead = true;
      } catch {
        reviewedHead = false;
      }
      refuse('publication_branch_recovery_required', {
        branch: progress.branch,
        headSha: progress.headSha,
        reviewedHead,
        manualStep: Object.freeze({
          id: 'recover-publication-branch',
          action: reviewedHead ? 'open-or-delete-branch' : 'resolve-branch-manually',
          paths: Object.freeze(review.publication.files.map(file => file.path)),
          note: reviewedHead
            ? 'The branch head is exactly the reviewed addition. Open its pull request in GitHub ' +
              'or delete the branch, then reconcile again.'
            : 'The branch head is not the reviewed addition. Resolve the branch in GitHub, ' +
              'then reconcile again.'
        })
      });
    }

    // Verified absence: the decision is re-read, re-verified, resumed and —
    // only for the single winner of a fresh claim — re-run. A resumed write
    // never starts under an unclaimed decision.
    if (typeof authority.decisionStore.resumeDecision !== 'function')
      refuse('publication_resume_requires_new_decision');
    const resumed = await authority.decisionStore.resumeDecision({
      decisionId: previous, decision: decisionKind, review, claimId: state.claimId,
      envelopeDigest: verified.approvalDigest, evidence: progress
    });
    if (resumed !== true) refuse('publication_decision_changed');
    const claimId = crypto.randomUUID();
    const claimed = await authority.decisionStore.claimDecision({
      decisionId: previous, decision: decisionKind, review, claimId, envelopeDigest: verified.approvalDigest
    });
    if (claimed !== true) refuse('publication_decision_already_claimed');

    await store.record({ ...fenceOf(review),
      status: 'applying', decisionId: previous, decisionKind, claimId,
      reviewDigest: review.reviewDigest, startedAt: nowSeconds()
    });
    return publishUnderDecision({
      review, authority, decision: stored, claimId, githubToken, fetchFn
    });
  }

  /**
   * Check the exact deployed revision, the reviewed files and the reviewed
   * redirects on the authorized Pages origin. The applied receipt is read from
   * the trusted tenant store and the deployment from the adapter's configured
   * authenticated reader; neither is accepted from the caller of this check.
   */
  async function verifyPublication({ review, fetchFn, timeoutMs = 5000 } = {}) {
    assertExistingReviewUnchanged(review);
    if (typeof fetchFn !== 'function') refuse('publication_reader_required');
    const state = await readState(store, review);
    if (state?.status !== 'applied' || !state.receipt) refuse('publication_receipt_required');
    if (state.reviewDigest !== review.reviewDigest) refuse('publication_review_changed');
    const receipt = state.receipt;
    if (!sameFiles(receipt.files, review.publication.files.map(file => file.path)))
      refuse('publication_receipt_changed');

    if (typeof deploymentReader !== 'function') refuse('deployment_reader_required');
    const readDeployment = async () => {
      let observed;
      try {
        observed = await deploymentReader({ review, receipt, branch: branchFor(review) });
      } catch (error) {
        if (error instanceof ExistingAdapterError) throw error;
        refuse('deployment_readback_required');
      }
      return assertDeployment(review, receipt, observed);
    };
    const deployment = await readDeployment();

    const problems = [];
    const files = [];
    const redirects = [];
    const directives = [];
    const rules = review.publication.kind === 'redirects'
      ? review.publication.payload.pathRules ?? []
      : [];

    if (review.publication.kind === 'redirects') {
      const directive = review.publication.files.find(file => file.path === DIRECTIVE_PATH);
      if (!directive) refuse('publication_receipt_changed');
      // Request the directive as a served asset. Cloudflare Pages documents
      // that `_redirects` "will not itself be served as a static asset, but
      // will instead be parsed by Cloudflare Pages", so a non-200 is the
      // documented platform behavior and the digest is then verified through
      // the deployment's trusted source read. A host that does serve the file
      // must serve the exact reviewed bytes.
      let served = false;
      let servedMatch = false;
      try {
        const response = await fetchFn(fileUrl(deployment.origin, DIRECTIVE_PATH), {
          redirect: 'manual', signal: AbortSignal.timeout(timeoutMs)
        });
        if (response?.status === 200) {
          served = true;
          servedMatch = await sha256Text(await response.text()) === lower(directive.sha256);
        }
      } catch {
        served = false;
        servedMatch = false;
      }
      if (served) {
        directives.push(Object.freeze({ path: DIRECTIVE_PATH, served: true, verified: servedMatch }));
        if (!servedMatch) problems.push('deployed_directive_changed');
      } else {
        let sourceProblem = null;
        try {
          assertDeployedDirective(review, deployment);
        } catch (error) {
          // A source read that disagrees is a changed directive; no read is unverified.
          sourceProblem = error?.code === 'deployed_directive_changed'
            ? 'deployed_directive_changed' : 'deployed_directive_readback_required';
        }
        directives.push(Object.freeze({
          path: DIRECTIVE_PATH, served: false, verified: sourceProblem === null
        }));
        if (sourceProblem) problems.push(sourceProblem);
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

    const current = await readDeployment();
    if (current.deploymentId !== deployment.deploymentId || current.origin !== deployment.origin)
      refuse('deployment_origin_mismatch');
    return Object.freeze({
      verified: problems.length === 0,
      problems: Object.freeze(problems),
      files: Object.freeze(files),
      redirects: Object.freeze(redirects),
      directives: Object.freeze(directives),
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
      await liveFence(authority, review);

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
        if (decisionId !== state.decisionId || (merge === true) !== (state.decisionKind === 'merge'))
          refuse('publication_decision_changed');
        return recoverInterruptedAttempt({ review, authority, state, githubToken, fetchFn });
      }

      const decisionKind = merge === true ? 'merge' : 'publish';
      if (merge === true && review.publication.merge !== true) refuse('merge_not_approved');
      if (typeof decisionId !== 'string' || !/^[a-f0-9]{32}$/.test(decisionId))
        refuse('publication_decision_required');
      const stored = await authority.decisionStore.readDecision({
        decisionId, decision: decisionKind, review
      });
      if (!stored) refuse('publication_decision_required');
      const verified = validateDecision(stored, decisionId, decisionKind, review);
      const claimId = crypto.randomUUID();
      const claimed = await authority.decisionStore.claimDecision({
        decisionId, decision: decisionKind, review, claimId, envelopeDigest: verified.approvalDigest
      });
      if (claimed !== true) refuse('publication_decision_already_claimed');

      await store.record({ ...fenceOf(review),
        service: review.service,
        jobId: review.site.jobId,
        status: 'applying',
        decisionId,
        decisionKind,
        claimId,
        reviewDigest: review.reviewDigest,
        startedAt: nowSeconds()
      });
      return publishUnderDecision({
        review, authority, decision: stored, claimId, githubToken, fetchFn
      });
    },

    /**
     * Adopt or resume an interrupted or failed attempt. The branch, the pull
     * request and the head bytes are rechecked through GitHub by this adapter;
     * no caller-supplied progress or absence claim is evidence. `partial`
     * never completes here: it leaves the defined owner recovery path.
     */
    async reconcile({ review, githubToken, fetchFn } = {}) {
      assertExistingReviewUnchanged(review);
      const authority = requireAuthority(authorizations);
      await liveFence(authority, review);
      const state = await readState(store, review);
      if (!state || !['failed', 'applying'].includes(state.status))
        refuse('publication_reconcile_required');
      if (state.reviewDigest !== review.reviewDigest) refuse('publication_review_changed');
      return recoverInterruptedAttempt({ review, authority, state, githubToken, fetchFn });
    },

    /**
     * Withdraw is the default: published files are owner history, so no delete
     * happens unless the wiring supplies a reviewed revert publisher *and* a
     * stored single-use revert decision bound to the exact applied receipt.
     */
    async revoke({ review, revertDecisionId, revertPublisher, fetchFn, githubFetchFn } = {}) {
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
      if (state.reviewDigest !== review.reviewDigest) refuse('publication_review_changed');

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
      await liveFence(authority, review);
      if (typeof revertDecisionId !== 'string' || !/^[a-f0-9]{32}$/.test(revertDecisionId))
        refuse('revert_decision_required');
      const stored = await authority.decisionStore.readDecision({
        decisionId: revertDecisionId, decision: 'revert', review
      });
      if (!stored) refuse('revert_decision_required');
      const verified = validateDecision(stored, revertDecisionId, 'revert', review, state.receipt);
      const claimId = crypto.randomUUID();
      const claimed = await authority.decisionStore.claimDecision({
        decisionId: revertDecisionId, decision: 'revert', review, claimId,
        envelopeDigest: verified.approvalDigest
      });
      if (claimed !== true) refuse('revert_decision_already_claimed');

      const check = await verifyPublication({ review, fetchFn });
      if (!check.verified) refuse('published_content_changed', { problems: check.problems });

      // The deployment check above awaits HTTP reads. Re-fence immediately
      // before the revert write so a revocation in that window stops it.
      const checkClaim = () => assertClaim({ authority, review, decision: stored, claimId, receipt: state.receipt });
      await checkClaim();
      const out = await removal({
        owner: review.publication.owner,
        repoName: review.publication.repository,
        repositoryId: review.publication.repositoryId,
        paths: state.receipt.files,
        baseCommitSha: review.site.baseCommitSha,
        async assertCurrentAuthorization() {
          await checkClaim();
          return true;
        }
      }, { fetchFn: guardedGithubFetch(githubFetchFn, review, checkClaim) });
      if (!out || !sameFiles(out.removed, state.receipt.files)) refuse('revert_unconfirmed');
      await checkClaim();
      await store.record({ ...fenceOf(review), status: 'revoked', finishedAt: nowSeconds() });
      await authority.decisionStore.finishDecision({
        decisionId: revertDecisionId, decision: 'revert', claimId, status: 'revoked',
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
