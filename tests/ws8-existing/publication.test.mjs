import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  createPublicationAdapter
} from '../../onboarding/ws8-existing/index.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import {
  BASE, HOSTNAME, OWNER, PROJECT, SITE,
  createDeploymentRecord, createGitHubHarness, createMemoryStore,
  createPublicationHarness, loopbackFetch, startPublicationServer
} from './support.mjs';

const PATHS = ['public/index.html', 'public/about.html'];
const HEAD = '4'.repeat(40);
const PUBLISH_ID = '1'.repeat(32);
const MERGE_ID = '2'.repeat(32);
const REVERT_ID = '3'.repeat(32);
const PAGES_ORIGIN = 'https://' + PROJECT + '.pages.dev';

function redirectsSetup({ merge = false } = {}) {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const reviewPromise = buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none',
    redirectConsent: true, merge
  });
  return reviewPromise.then(review => {
    const harness = createPublicationHarness({ review });
    harness.grant({ decision: merge ? 'merge' : 'publish',
      decisionId: merge ? MERGE_ID : PUBLISH_ID });
    const adapter = createPublicationAdapter({
      store, publisher: github.publisher, authorizations: harness.authorizations
    });
    return { store, github, adapter, review, harness };
  });
}

test('redirects publish only from a stored single-use decision and repeat without a second pull request', async () => {
  const { store, github, adapter, review, harness } = await redirectsSetup();
  assert.equal(review.publication.proposalDigest, review.approval.digest);

  const applied = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(applied.kind, 'files-publication');
  assert.equal(applied.merged, false);
  assert.equal(applied.pullRequest, 'https://github.com/tester/esp-willow/pull/7');
  assert.deepEqual(applied.files, ['public/_redirects']);
  assert.equal(applied.headSha, HEAD);
  assert.equal(applied.availability, 'not_available');
  assert.equal(store.value.status, 'applied');
  assert.equal(store.value.receipt.headSha, HEAD);
  assert.equal(github.state.pulls.length, 1);
  assert.equal(harness.decisions.get(PUBLISH_ID).status, 'applied');

  const repeat = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(github.state.pulls.length, 1, 'a repeat opens no second pull request');
  await assert.rejects(adapter.apply({
    review, decisionId: MERGE_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn, merge: true
  }), error => error.code === 'publication_already_complete');
});

test('publication refuses without a stored decision or current tenant authorization', async () => {
  const { adapter, github, review, harness } = await redirectsSetup();
  await assert.rejects(adapter.apply({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_decision_required');
  assert.equal(github.state.pulls.length, 0);

  // A locally built decision id that was never stored is not authority.
  await assert.rejects(adapter.apply({
    review, decisionId: '9'.repeat(32), githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_decision_required');
  assert.equal(github.state.pulls.length, 0);

  harness.setAuthorization(false);
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'authorization_changed');
  assert.equal(github.state.pulls.length, 0);
});

test('a decision cannot be reused for a second publication', async () => {
  const first = await redirectsSetup();
  await first.adapter.apply({
    review: first.review, decisionId: PUBLISH_ID,
    githubToken: 'ghs_demo', fetchFn: first.github.fetchFn
  });
  const second = await redirectsSetup();
  // Move the same decision id to the second adapter's store but mark it used.
  second.harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  second.harness.decisions.get(PUBLISH_ID).status = 'applied';
  await assert.rejects(second.adapter.apply({
    review: second.review, decisionId: PUBLISH_ID,
    githubToken: 'ghs_demo', fetchFn: second.github.fetchFn
  }), error => error.code === 'publication_decision_already_claimed');
  assert.equal(second.github.state.pulls.length, 0);
});

test('an approval-bound base commit and a changed review are refused before publishing', async () => {
  const { adapter, github, review } = await redirectsSetup();
  const tampered = { ...review, hostname: 'other.example' };
  await assert.rejects(adapter.apply({
    review: tampered, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'review_changed');
  assert.equal(github.state.pulls.length, 0);

  const stale = { ...review, site: { ...review.site, baseCommitSha: 'b'.repeat(40) } };
  await assert.rejects(adapter.apply({
    review: stale, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'review_changed');
  assert.equal(github.state.pulls.length, 0);
});

test('the publication check binds the deployed revision and observes the 301, never the directive asset', async () => {
  const { adapter, github, review } = await redirectsSetup();
  const applied = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });

  const server = await startPublicationServer({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }],
    redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const deployment = createDeploymentRecord({
      review, publication: applied, origin: PAGES_ORIGIN,
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
    });
    const verdict = await adapter.verifyPublication({
      review, publication: applied, deployment, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.equal(verdict.redirects[0].ok, true);
    assert.equal(verdict.redirects[0].observed.status, 301);
    assert.equal(server.requests.includes('/_redirects'), false,
      'Pages consumes _redirects as configuration; it is not a served asset');
    assert.equal(server.requests.includes('/old'), true);
    assert.equal(verdict.deployment.commitSha, HEAD);
  } finally {
    await server.close();
  }

  const wrongDirective = createDeploymentRecord({
    review, publication: applied, origin: PAGES_ORIGIN,
    files: review.publication.files.map(file => ({ path: file.path, sha256: 'a'.repeat(64) }))
  });
  const wrong = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  try {
    const verdict = await adapter.verifyPublication({
      review, publication: applied, deployment: wrongDirective,
      fetchFn: loopbackFetch(wrong.origin)
    });
    assert.equal(verdict.verified, false);
    assert.deepEqual(verdict.problems, ['deployed_directive_changed']);
  } finally {
    await wrong.close();
  }

  const tampered = await startPublicationServer({ redirects: [{ from: '/old', to: '/other' }] });
  try {
    const deployment = createDeploymentRecord({
      review, publication: applied, origin: PAGES_ORIGIN,
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
    });
    const verdict = await adapter.verifyPublication({
      review, publication: applied, deployment, fetchFn: loopbackFetch(tampered.origin)
    });
    assert.equal(verdict.verified, false);
    assert.deepEqual(verdict.problems, ['redirect_not_observed:/old']);
  } finally {
    await tampered.close();
  }
});

test('the deployment must name the authorized Pages origin and the exact published head', async () => {
  const { adapter, github, review } = await redirectsSetup();
  const applied = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  try {
    await assert.rejects(adapter.verifyPublication({
      review, publication: applied,
      deployment: createDeploymentRecord({
        review, publication: applied, origin: 'https://elsewhere.example',
        files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
      }),
      fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_readback_required');

    await assert.rejects(adapter.verifyPublication({
      review, publication: applied,
      deployment: createDeploymentRecord({
        review, publication: applied, origin: PAGES_ORIGIN, commitSha: BASE,
        files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
      }),
      fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_commit_mismatch');
  } finally {
    await server.close();
  }
});

test('withdrawing keeps published files; a stored revert decision is the only removal', async () => {
  const { store, adapter, github, review } = await redirectsSetup();
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });

  const withdrawn = await adapter.revoke({ review });
  assert.equal(withdrawn.withdrawn, true);
  assert.equal(withdrawn.mutationApplied, false);
  assert.equal(withdrawn.historyRetained, true);
  assert.deepEqual(withdrawn.manualStep.paths, ['public/_redirects']);
  assert.equal(store.value.status, 'withdrawn');

  const again = await adapter.revoke({ review });
  assert.equal(again.alreadyWithdrawn, true);

  // A fresh publication can be reverted in a new reviewed commit, but only
  // under a stored revert decision bound to that exact receipt.
  const second = await redirectsSetup();
  const secondApplied = await second.adapter.apply({
    review: second.review, decisionId: PUBLISH_ID,
    githubToken: 'ghs_demo', fetchFn: second.github.fetchFn
  });
  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  const deployment = createDeploymentRecord({
    review: second.review, publication: secondApplied, origin: PAGES_ORIGIN,
    files: second.review.publication.files.map(file => ({
      path: file.path, sha256: file.sha256
    }))
  });
  const calls = [];
  const revertPublisher = async input => {
    calls.push(input);
    return { removed: ['public/_redirects'], headSha: '9'.repeat(40) };
  };
  try {
    await assert.rejects(second.adapter.revoke({
      review: second.review, revertPublisher, deployment,
      fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'revert_decision_required');

    second.harness.grant({
      decision: 'revert', decisionId: REVERT_ID, receipt: second.store.value.receipt
    });
    const reverted = await second.adapter.revoke({
      review: second.review, revertDecisionId: REVERT_ID, revertPublisher, deployment,
      fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(reverted.reverted, true);
    assert.equal(reverted.mutationApplied, true);
    assert.deepEqual(reverted.removed, ['public/_redirects']);
    assert.equal(reverted.historyRetained, true);
    assert.deepEqual(calls[0].paths, ['public/_redirects']);
    assert.equal(calls[0].baseCommitSha, BASE);
    assert.equal(second.store.value.status, 'revoked');
  } finally {
    await server.close();
  }
});

test('SEO publishes only the missing robots and sitemap files on the reviewed origin', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    origin: 'https://' + HOSTNAME, seoConsent: true
  });
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations
  });
  assert.deepEqual(review.publication.files.map(file => file.path).sort(),
    ['public/robots.txt', 'public/sitemap.xml']);

  const applied = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.deepEqual([...applied.files].sort(), ['public/robots.txt', 'public/sitemap.xml']);
  assert.equal(applied.merged, false);

  const proposal = await buildSiteFilesProposal({
    kind: 'seo', payload: {}, paths: PATHS, origin: 'https://' + HOSTNAME
  });
  const server = await startPublicationServer({ files: proposal.files });
  try {
    const deployment = createDeploymentRecord({
      review, publication: applied, origin: 'https://' + HOSTNAME
    });
    const verdict = await adapter.verifyPublication({
      review, publication: applied, deployment, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.deepEqual(verdict.redirects, []);
  } finally {
    await server.close();
  }

  await assert.rejects(adapter.verifyPublication({
    review, publication: applied,
    deployment: createDeploymentRecord({
      review, publication: applied, origin: 'https://' + HOSTNAME, commitSha: BASE
    }),
    fetchFn: async () => new Response('ok')
  }), error => error.code === 'deployment_commit_mismatch');
});

test('a failed publication is reconciled from an authoritative PR read, never retried blind', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none', redirectConsent: true
  });
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const losingPublisher = async (input, options) => {
    await github.publisher(input, options);
    throw Object.assign(new Error('response lost'), { code: 'publication_receipt_lost' });
  };
  const adapter = createPublicationAdapter({
    store, publisher: losingPublisher, authorizations: harness.authorizations
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_receipt_lost');
  assert.equal(store.value.status, 'failed');
  assert.equal(github.state.pulls.length, 1);

  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_reconcile_required');
  assert.equal(github.state.pulls.length, 1, 'a blind retry would have opened a second PR');

  await assert.rejects(adapter.reconcile({ review, readback: {
    readBy: 'github-publication-read', verifiedAt: Math.floor(Date.now() / 1000),
    repositoryId: review.publication.repositoryId, baseCommitSha: review.site.baseCommitSha,
    status: 'pull-request',
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7',
    files: ['public/other.txt'], merged: false, headSha: HEAD
  } }), error => error.code === 'publication_readback_unconfirmed');

  // A base-only proof is not a published head.
  await assert.rejects(adapter.reconcile({ review, readback: {
    readBy: 'github-publication-read', verifiedAt: Math.floor(Date.now() / 1000),
    repositoryId: review.publication.repositoryId, baseCommitSha: review.site.baseCommitSha,
    status: 'pull-request',
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7',
    files: ['public/_redirects'], merged: false, headSha: null
  } }), error => error.code === 'publication_readback_unconfirmed');

  const reconciled = await adapter.reconcile({ review, readback: {
    readBy: 'github-publication-read', verifiedAt: Math.floor(Date.now() / 1000),
    repositoryId: review.publication.repositoryId, baseCommitSha: review.site.baseCommitSha,
    status: 'pull-request',
    number: 7, url: 'https://github.com/tester/esp-willow/pull/7',
    files: ['public/_redirects'], merged: false, headSha: HEAD
  } });
  assert.equal(reconciled.alreadyComplete, false);
  assert.equal(reconciled.pullRequestNumber, 7);
  assert.equal(reconciled.headSha, HEAD);
  assert.equal(store.value.receipt.reconciled, true);
  const repeat = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(github.state.pulls.length, 1);
});

test('verified pre-PR absence resumes the same decision without a duplicate pull request', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none', redirectConsent: true
  });
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  let failOnce = true;
  const publisher = async (input, options) => {
    if (failOnce) {
      failOnce = false;
      throw Object.assign(new Error('crashed before any write'), { code: 'publication_crashed' });
    }
    return github.publisher(input, options);
  };
  const adapter = createPublicationAdapter({
    store, publisher, authorizations: harness.authorizations
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_crashed');
  assert.equal(github.state.pulls.length, 0);
  assert.equal(github.state.branch, null);

  const resumed = await adapter.reconcile({ review, readback: {
    readBy: 'github-publication-read', verifiedAt: Math.floor(Date.now() / 1000),
    repositoryId: review.publication.repositoryId, baseCommitSha: review.site.baseCommitSha,
    status: 'absent', branch: 'launch-and-own/site-files-' +
      review.publication.proposalDigest.slice(0, 20)
  }, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  assert.equal(resumed.pullRequestNumber, 7);
  assert.equal(github.state.pulls.length, 1);
  assert.equal(store.value.status, 'applied');
});

test('an interrupted apply is recovered from verified provider progress, not left applying', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none', redirectConsent: true
  });
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  harness.decisions.get(PUBLISH_ID).status = 'applying';
  await store.record({
    service: review.service, jobId: review.site.jobId, status: 'applying',
    decisionId: PUBLISH_ID, decisionKind: 'publish', reviewDigest: review.reviewDigest
  });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations
  });
  const recovered = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(recovered.pullRequestNumber, 7);
  assert.equal(github.state.pulls.length, 1);
  assert.equal(store.value.status, 'applied');
});

test('an invalid publisher response is recorded failed, not left applying', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none', redirectConsent: true
  });
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const adapter = createPublicationAdapter({
    store, publisher: async () => ({}), authorizations: harness.authorizations
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_unconfirmed');
  assert.equal(store.value.status, 'failed');
  assert.equal(store.value.code, 'publication_unconfirmed');
});

test('an approved merge publishes exactly the reviewed head, and a stale base is refused', async () => {
  const { adapter, github, review } = await redirectsSetup({ merge: true });
  assert.equal(review.publication.merge, true);
  const applied = await adapter.apply({
    review, decisionId: MERGE_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn, merge: true
  });
  assert.equal(applied.merged, true);
  assert.equal(applied.headSha, HEAD);
  assert.equal(applied.mergeCommitSha, '7'.repeat(40));
  assert.equal(github.state.merged, true);

  // A merged publication is deployed as the merge commit, not the PR head.
  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  try {
    const mergedDeployment = createDeploymentRecord({
      review, publication: applied, origin: PAGES_ORIGIN, commitSha: applied.mergeCommitSha,
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
    });
    const verdict = await adapter.verifyPublication({
      review, publication: applied, deployment: mergedDeployment,
      fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));

    await assert.rejects(adapter.verifyPublication({
      review, publication: applied,
      deployment: createDeploymentRecord({
        review, publication: applied, origin: PAGES_ORIGIN, commitSha: HEAD,
        files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
      }),
      fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_commit_mismatch');
  } finally {
    await server.close();
  }

  const stale = await redirectsSetup({ merge: true });
  stale.github.state.base = 'c'.repeat(40);
  await assert.rejects(stale.adapter.apply({
    review: stale.review, decisionId: MERGE_ID,
    githubToken: 'ghs_demo', fetchFn: stale.github.fetchFn, merge: true
  }), error => error.code === 'approval_digest_mismatch' ||
    error.code === 'review_site_changed' || error.code === 'review_changed');
});
