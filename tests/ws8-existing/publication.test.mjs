import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  createPublicationAdapter
} from '../../onboarding/ws8-existing/index.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import {
  BASE, HOSTNAME, OWNER, SITE,
  createGitHubHarness, createMemoryStore, startPublicationServer
} from './support.mjs';

const PATHS = ['public/index.html', 'public/about.html'];

function redirectsSetup({ merge = false } = {}) {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const adapter = createPublicationAdapter({ store, publisher: github.publisher });
  const reviewPromise = buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none',
    redirectConsent: true, merge
  });
  return { store, github, adapter, reviewPromise };
}

test('redirects publish through the shipped site-files path and repeat without a second pull request', async () => {
  const { store, github, adapter, reviewPromise } = redirectsSetup();
  const review = await reviewPromise;
  assert.equal(review.publication.proposalDigest, review.approval.digest);

  const applied = await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  assert.equal(applied.kind, 'files-publication');
  assert.equal(applied.merged, false);
  assert.equal(applied.pullRequest, 'https://github.com/tester/esp-willow/pull/7');
  assert.deepEqual(applied.files, ['public/_redirects']);
  assert.equal(applied.availability, 'not_available');
  assert.equal(store.value.status, 'applied');
  assert.equal(store.value.receipt.headSha, '4'.repeat(40));
  assert.equal(github.state.pulls.length, 1);

  const repeat = await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(github.state.pulls.length, 1, 'a repeat opens no second pull request');
  await assert.rejects(adapter.apply({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn, merge: true
  }), error => error.code === 'publication_already_complete');
});

test('an approval-bound base commit and a changed review are refused before publishing', async () => {
  const { adapter, github, reviewPromise } = redirectsSetup();
  const review = await reviewPromise;
  await assert.rejects(adapter.apply({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn, approvedBaseSha: 'b'.repeat(40)
  }), error => error.code === 'base_commit_changed');
  assert.equal(github.state.pulls.length, 0);

  const tampered = { ...review, hostname: 'other.example' };
  await assert.rejects(adapter.apply({
    review: tampered, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'review_changed');
  assert.equal(github.state.pulls.length, 0);
});

test('the publication check observes the served bytes and the redirect response', async () => {
  const { adapter, github, reviewPromise } = redirectsSetup();
  const review = await reviewPromise;
  const applied = await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });

  const server = await startPublicationServer({
    files: [{ path: 'public/_redirects', content: '/old /new 301\n' }],
    redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, fetchFn: fetch, origin: server.origin
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.equal(verdict.files[0].path, 'public/_redirects');
    assert.equal(verdict.files[0].ok, true);
    assert.equal(verdict.redirects[0].ok, true);
    assert.equal(verdict.redirects[0].observed.status, 301);
    assert.equal(server.requests.includes('/_redirects'), true);
    assert.equal(server.requests.includes('/old'), true);
  } finally {
    await server.close();
  }

  const wrong = await startPublicationServer({
    files: [{ path: 'public/_redirects', content: '/old /somewhere-else 301\n' }],
    redirects: [{ from: '/old', to: '/somewhere-else' }]
  });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, fetchFn: fetch, origin: wrong.origin
    });
    assert.equal(verdict.verified, false);
    assert.deepEqual(verdict.problems, [
      'served_bytes_mismatch:public/_redirects', 'redirect_not_observed:/old'
    ]);
  } finally {
    await wrong.close();
  }
});

test('withdrawing keeps published files; a reviewed revert is the only removal', async () => {
  const { store, adapter, github, reviewPromise } = redirectsSetup();
  const review = await reviewPromise;
  await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });

  const withdrawn = await adapter.revoke({ review });
  assert.equal(withdrawn.withdrawn, true);
  assert.equal(withdrawn.mutationApplied, false);
  assert.equal(withdrawn.historyRetained, true);
  assert.deepEqual(withdrawn.manualStep.paths, ['public/_redirects']);
  assert.equal(store.value.status, 'withdrawn');

  const again = await adapter.revoke({ review });
  assert.equal(again.alreadyWithdrawn, true);

  // A fresh publication can be reverted in a new reviewed commit.
  const second = redirectsSetup();
  const secondReview = await second.reviewPromise;
  await second.adapter.apply({
    review: secondReview, githubToken: 'ghs_demo', fetchFn: second.github.fetchFn
  });
  const calls = [];
  const reverted = await second.adapter.revoke({
    review: secondReview,
    revertPublisher: async input => {
      calls.push(input);
      return { removed: ['public/_redirects'], headSha: '9'.repeat(40) };
    }
  });
  assert.equal(reverted.reverted, true);
  assert.equal(reverted.mutationApplied, true);
  assert.deepEqual(reverted.removed, ['public/_redirects']);
  assert.equal(reverted.historyRetained, true);
  assert.deepEqual(calls[0].paths, ['public/_redirects']);
  assert.equal(calls[0].baseCommitSha, BASE);
  assert.equal(second.store.value.status, 'revoked');
});

test('SEO publishes only the missing robots and sitemap files', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const adapter = createPublicationAdapter({ store, publisher: github.publisher });
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    origin: 'https://' + HOSTNAME, seoConsent: true
  });
  assert.deepEqual(review.publication.files.map(file => file.path).sort(),
    ['public/robots.txt', 'public/sitemap.xml']);

  const applied = await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  assert.deepEqual([...applied.files].sort(), ['public/robots.txt', 'public/sitemap.xml']);
  assert.equal(applied.merged, false);

  const proposal = await buildSiteFilesProposal({
    kind: 'seo', payload: {}, paths: PATHS, origin: 'https://' + HOSTNAME
  });
  const server = await startPublicationServer({ files: proposal.files });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, fetchFn: fetch, origin: server.origin
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.deepEqual(verdict.redirects, []);
  } finally {
    await server.close();
  }
});

test('a failed publication is reconciled from an authoritative PR read, never retried blind', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const losingPublisher = async (input, options) => {
    await github.publisher(input, options);
    throw Object.assign(new Error('response lost'), { code: 'publication_receipt_lost' });
  };
  const adapter = createPublicationAdapter({ store, publisher: losingPublisher });
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none', redirectConsent: true
  });
  await assert.rejects(adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn }),
    error => error.code === 'publication_receipt_lost');
  assert.equal(store.value.status, 'failed');
  assert.equal(github.state.pulls.length, 1);

  await assert.rejects(adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn }),
    error => error.code === 'publication_reconcile_required');
  assert.equal(github.state.pulls.length, 1, 'a blind retry would have opened a second PR');

  await assert.rejects(adapter.reconcile({ review, readback: {
    readBy: 'github-pull-request-read', verifiedAt: Math.floor(Date.now() / 1000),
    repositoryId: review.publication.repositoryId, baseCommitSha: review.site.baseCommitSha,
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7',
    files: ['public/other.txt'], merged: false, headSha: null
  } }), error => error.code === 'publication_readback_unconfirmed');

  const reconciled = await adapter.reconcile({ review, readback: {
    readBy: 'github-pull-request-read', verifiedAt: Math.floor(Date.now() / 1000),
    repositoryId: review.publication.repositoryId, baseCommitSha: review.site.baseCommitSha,
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7',
    files: ['public/_redirects'], merged: false, headSha: '4'.repeat(40)
  } });
  assert.equal(reconciled.alreadyComplete, false);
  assert.equal(reconciled.pullRequestNumber, 7);
  assert.equal(store.value.receipt.reconciled, true);
  const repeat = await adapter.apply({ review, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(github.state.pulls.length, 1);
});

test('an approved merge publishes exactly the reviewed head, and a stale base is refused', async () => {
  const { adapter, github, reviewPromise } = redirectsSetup({ merge: true });
  const review = await reviewPromise;
  assert.equal(review.publication.merge, true);
  const applied = await adapter.apply({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn, merge: true
  });
  assert.equal(applied.merged, true);
  assert.equal(github.state.merged, true);

  const stale = redirectsSetup({ merge: true });
  const staleReview = await stale.reviewPromise;
  stale.github.state.base = 'c'.repeat(40);
  await assert.rejects(stale.adapter.apply({
    review: staleReview,
    githubToken: 'ghs_demo', fetchFn: stale.github.fetchFn,
    approvedBaseSha: staleReview.site.baseCommitSha
  }), error => error.code === 'approval_digest_mismatch' || error.code === 'stale_base' ||
    error.code === 'github_write_failed');
});
