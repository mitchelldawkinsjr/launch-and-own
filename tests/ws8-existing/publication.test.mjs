import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRedirectsAdapterReview,
  buildSeoAdapterReview,
  createPagesDeploymentReader,
  createPublicationAdapter
} from '../../onboarding/ws8-existing/index.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import {
  ACCOUNT, BASE, HOSTNAME, OWNER, PROJECT, SITE, managedProject,
  createDeploymentRecord, createDeploymentReader, createGitHubHarness, createMemoryStore,
  createPublicationHarness, loopbackFetch, startPublicationServer
} from './support.mjs';

const PATHS = ['public/index.html', 'public/about.html'];
const HEAD = '4'.repeat(40);
const PUBLISH_ID = '1'.repeat(32);
const MERGE_ID = '2'.repeat(32);
const REVERT_ID = '3'.repeat(32);
const PAGES_ORIGIN = 'https://' + PROJECT + '.pages.dev';

async function redirectsReview({ merge = false } = {}) {
  return buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/new' }], wwwMode: 'none',
    redirectConsent: true, merge
  });
}

function redirectsSetup({ merge = false } = {}) {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  return redirectsReview({ merge }).then(review => {
    const harness = createPublicationHarness({ review });
    harness.grant({ decision: merge ? 'merge' : 'publish',
      decisionId: merge ? MERGE_ID : PUBLISH_ID });
    const deployment = createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN,
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
    });
    const adapter = createPublicationAdapter({
      store, publisher: github.publisher, authorizations: harness.authorizations,
      deploymentReader: createDeploymentReader(deployment)
    });
    return { store, github, adapter, review, harness, deployment };
  });
}

/** A second adapter over the same applied receipt, with its own reader. */
function adapterOverSetup(setup, record, { deploymentReader = createDeploymentReader(record) } = {}) {
  return createPublicationAdapter({
    store: setup.store, publisher: setup.github.publisher,
    authorizations: setup.harness.authorizations, deploymentReader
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

test('a revocation that lands between the claim and the write stops the publication', async () => {
  const setup = await redirectsSetup();
  const { store, github, review, harness } = setup;
  let publisherCalls = 0;
  const authority = {
    ...harness.authorizations,
    decisionStore: {
      ...harness.authorizations.decisionStore,
      async claimDecision(input) {
        const out = await harness.authorizations.decisionStore.claimDecision(input);
        // The tenant authorization is revoked after the decision is claimed
        // but before the provider write runs.
        if (out === true) harness.setAuthorization(false);
        return out;
      }
    }
  };
  const adapter = createPublicationAdapter({
    store,
    publisher: async (...args) => { publisherCalls += 1; return github.publisher(...args); },
    authorizations: authority,
    deploymentReader: createDeploymentReader(setup.deployment)
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'authorization_changed');
  assert.equal(publisherCalls, 0, 'the write never ran');
  assert.equal(github.state.pulls.length, 0);
  assert.equal(store.value.status, 'refused');
  assert.equal(store.value.code, 'authorization_changed');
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

test('the readback verifies the reviewed bytes at the head, not just the paths', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  // The pull request head is swapped for different content after the publisher
  // opens it: same paths, different bytes at the blob the head points to.
  const tamperingPublisher = async (input, options) => {
    const out = await github.publisher(input, options);
    const [blobSha] = github.blobs.keys();
    github.blobs.set(blobSha, new TextEncoder().encode('/hijacked /attacker 301\n'));
    return out;
  };
  const adapter = createPublicationAdapter({
    store, publisher: tamperingPublisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'published_content_changed');
  assert.equal(store.value.status, 'failed');
  assert.equal(store.value.code, 'published_content_changed');
  assert.equal(github.state.pulls.length, 1,
    'the pull request exists on GitHub, but it is not recorded as the applied head');
});

test('the publication check reads the receipt from the store and the deployment from the trusted reader', async () => {
  const setup = await redirectsSetup();
  const { store, adapter, review } = setup;
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: setup.github.fetchFn
  });

  const server = await startPublicationServer({
    files: [{ path: 'public/index.html', content: '<h1>Willow</h1>' }],
    redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const verdict = await adapter.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.equal(verdict.redirects[0].ok, true);
    assert.equal(verdict.redirects[0].observed.status, 301);
    assert.deepEqual(verdict.directives[0],
      { path: 'public/_redirects', served: false, verified: true });
    assert.equal(server.requests.includes('/old'), true);
    assert.equal(server.requests.includes('/_redirects'), true,
      'the directive is requested as a served asset before falling back to the source');
    assert.equal(verdict.deployment.commitSha, HEAD);
    assert.equal(verdict.origin, PAGES_ORIGIN);

    // Without a trusted deployment reader the check is refused, not guessed.
    const noReader = createPublicationAdapter({
      store, publisher: setup.github.publisher, authorizations: setup.harness.authorizations
    });
    await assert.rejects(noReader.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_reader_required');

    // A changed review cannot reuse the applied receipt.
    const changed = await buildRedirectsAdapterReview({
      owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
      pathRules: [{ from: '/old', to: '/other' }], wwwMode: 'none', redirectConsent: true
    });
    await assert.rejects(adapter.verifyPublication({
      review: changed, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'publication_review_changed');
  } finally {
    await server.close();
  }

  // An empty store has no applied receipt to verify.
  const emptyStore = createPublicationAdapter({
    store: createMemoryStore(), publisher: setup.github.publisher,
    authorizations: setup.harness.authorizations,
    deploymentReader: createDeploymentReader(setup.deployment)
  });
  await assert.rejects(emptyStore.verifyPublication({
    review, fetchFn: async () => new Response('ok')
  }), error => error.code === 'publication_receipt_required');
});

test('the deployment reader must name this project, a served origin and the exact revision', async () => {
  const setup = await redirectsSetup();
  const { adapter, review } = setup;
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: setup.github.fetchFn
  });
  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  const record = extra => createDeploymentRecord({
    review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN,
    files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 })),
    ...extra
  });
  try {
    // A deployment for another project is not readback for this one.
    const otherProject = adapterOverSetup(setup, { ...record({}), pagesProjectId: 'other-project' });
    await assert.rejects(otherProject.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_readback_required');

    // An origin the project does not serve is refused, even if it looks right.
    const foreignOrigin = adapterOverSetup(setup,
      record({ origin: 'https://elsewhere.example', origins: [PAGES_ORIGIN] }));
    await assert.rejects(foreignOrigin.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_origin_mismatch');

    // The deployed revision must be the applied head, never just any commit.
    const staleCommit = adapterOverSetup(setup, record({ commitSha: BASE }));
    await assert.rejects(staleCommit.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_commit_mismatch');

    // The pages.dev origin of the project itself is always authorized.
    const verdict = await adapterOverSetup(setup, record({})).verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
  } finally {
    await server.close();
  }
});

test('a served _redirects must carry the exact reviewed bytes; an unserved one falls back to the source', async () => {
  const setup = await redirectsSetup();
  const { adapter, review } = setup;
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: setup.github.fetchFn
  });

  const proposal = await buildSiteFilesProposal({
    kind: 'redirects', payload: review.publication.payload, paths: ['public/index.html']
  });
  const directive = proposal.files[0];
  assert.equal(directive.path, 'public/_redirects');

  // A host that serves the directive: the served bytes must be exact, and no
  // source read is needed.
  const serving = await startPublicationServer({
    files: [directive], redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const verdict = await adapterOverSetup(setup, createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    })).verifyPublication({ review, fetchFn: loopbackFetch(serving.origin) });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.deepEqual(verdict.directives[0], { path: 'public/_redirects', served: true, verified: true });
  } finally {
    await serving.close();
  }

  // Wrong served bytes are a changed directive, regardless of the source read.
  const tampered = await startPublicationServer({
    files: [{ path: 'public/_redirects', content: '/old /attacker 301\n' }],
    redirects: [{ from: '/old', to: '/new' }]
  });
  try {
    const verdict = await adapterOverSetup(setup, createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN,
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
    })).verifyPublication({ review, fetchFn: loopbackFetch(tampered.origin) });
    assert.equal(verdict.verified, false);
    assert.deepEqual(verdict.directives[0], { path: 'public/_redirects', served: true, verified: false });
    assert.deepEqual(verdict.problems, ['deployed_directive_changed']);
  } finally {
    await tampered.close();
  }

  // Not served and no trusted source read: the directive is unverified.
  const absent = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  try {
    const verdict = await adapterOverSetup(setup, createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    })).verifyPublication({ review, fetchFn: loopbackFetch(absent.origin) });
    assert.equal(verdict.verified, false);
    assert.deepEqual(verdict.directives[0], { path: 'public/_redirects', served: false, verified: false });
    assert.deepEqual(verdict.problems, ['deployed_directive_readback_required']);

    // Not served with a mismatching trusted source read: changed.
    const mismatched = await adapterOverSetup(setup, createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN,
      files: review.publication.files.map(file => ({ path: file.path, sha256: 'a'.repeat(64) }))
    })).verifyPublication({ review, fetchFn: loopbackFetch(absent.origin) });
    assert.equal(mismatched.verified, false);
    assert.deepEqual(mismatched.problems, ['deployed_directive_changed']);
  } finally {
    await absent.close();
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
  await second.adapter.apply({
    review: second.review, decisionId: PUBLISH_ID,
    githubToken: 'ghs_demo', fetchFn: second.github.fetchFn
  });
  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  const calls = [];
  const revertPublisher = async input => {
    calls.push(input);
    return { removed: ['public/_redirects'], headSha: '9'.repeat(40) };
  };
  try {
    await assert.rejects(second.adapter.revoke({
      review: second.review, revertPublisher, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'revert_decision_required');

    second.harness.grant({
      decision: 'revert', decisionId: REVERT_ID, receipt: second.store.value.receipt
    });
    const reverted = await second.adapter.revoke({
      review: second.review, revertDecisionId: REVERT_ID, revertPublisher,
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

test('a revocation during the revert deployment check stops the revert write', async () => {
  const second = await redirectsSetup();
  await second.adapter.apply({
    review: second.review, decisionId: PUBLISH_ID,
    githubToken: 'ghs_demo', fetchFn: second.github.fetchFn
  });
  second.harness.grant({
    decision: 'revert', decisionId: REVERT_ID, receipt: second.store.value.receipt
  });
  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  const calls = [];
  const revertPublisher = async input => {
    calls.push(input);
    return { removed: ['public/_redirects'], headSha: '9'.repeat(40) };
  };
  try {
    // The tenant authorization is revoked while the deployment check is still
    // awaiting its HTTP reads.
    const revokingFetch = async (url, options) => {
      second.harness.setAuthorization(false);
      return loopbackFetch(server.origin)(url, options);
    };
    await assert.rejects(second.adapter.revoke({
      review: second.review, revertDecisionId: REVERT_ID,
      revertPublisher, fetchFn: revokingFetch
    }), error => error.code === 'authorization_changed');
    assert.equal(calls.length, 0, 'the revert writer never ran');

    // After re-authorization the owner can revert under a fresh decision.
    second.harness.setAuthorization(true);
    const freshRevertId = '4'.repeat(32);
    second.harness.grant({
      decision: 'revert', decisionId: freshRevertId, receipt: second.store.value.receipt
    });
    const reverted = await second.adapter.revoke({
      review: second.review, revertDecisionId: freshRevertId,
      revertPublisher, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(reverted.reverted, true);
    assert.equal(calls.length, 1);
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
  const record = extra => createDeploymentRecord({
    review, publication: { headSha: HEAD }, origin: 'https://' + HOSTNAME, ...extra
  });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(record({}))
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
    const verdict = await adapter.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.deepEqual(verdict.redirects, []);
    assert.deepEqual(verdict.directives, []);

    // A reviewed origin the project does not serve is refused: the reader's
    // authenticated origins, not the review text, decide the allowlist.
    const unattached = createPublicationAdapter({
      store, publisher: github.publisher, authorizations: harness.authorizations,
      deploymentReader: createDeploymentReader(record({
        origin: PAGES_ORIGIN, origins: [PAGES_ORIGIN]
      }))
    });
    await assert.rejects(unattached.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    }), error => error.code === 'deployment_origin_mismatch');

    const stale = createPublicationAdapter({
      store, publisher: github.publisher, authorizations: harness.authorizations,
      deploymentReader: createDeploymentReader(record({ commitSha: BASE }))
    });
    await assert.rejects(stale.verifyPublication({
      review, fetchFn: async () => new Response('ok')
    }), error => error.code === 'deployment_commit_mismatch');
  } finally {
    await server.close();
  }
});

test('a failed publication is reconciled from a GitHub read the adapter makes itself', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const losingPublisher = async (input, options) => {
    await github.publisher(input, options);
    throw Object.assign(new Error('response lost'), { code: 'publication_receipt_lost' });
  };
  const adapter = createPublicationAdapter({
    store, publisher: losingPublisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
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

  // No caller-supplied readback is accepted: the adapter rereads GitHub.
  const reconciled = await adapter.reconcile({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(reconciled.alreadyComplete, false);
  assert.equal(reconciled.pullRequestNumber, 7);
  assert.equal(reconciled.headSha, HEAD);
  const repeat = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(github.state.pulls.length, 1);
});

test('verified pre-PR absence resumes and re-claims the same decision before the write', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  let observedStatus = null;
  let failOnce = true;
  const publisher = async (input, options) => {
    if (failOnce) {
      failOnce = false;
      throw Object.assign(new Error('crashed before any write'), { code: 'publication_crashed' });
    }
    observedStatus = harness.decisions.get(PUBLISH_ID).status;
    return github.publisher(input, options);
  };
  const adapter = createPublicationAdapter({
    store, publisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_crashed');
  assert.equal(github.state.pulls.length, 0);
  assert.equal(github.state.branch, null);

  const resumed = await adapter.reconcile({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(resumed.pullRequestNumber, 7);
  assert.equal(github.state.pulls.length, 1);
  assert.equal(store.value.status, 'applied');
  assert.equal(observedStatus, 'applying',
    'the resumed write runs only after the decision is claimed again');
});

test('recovery never marks an unmerged pull request applied under a merge decision', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview({ merge: true });
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'merge', decisionId: MERGE_ID });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  // The merge is interrupted after the pull request exists but before it lands.
  const interruptedFetch = async (url, options = {}) => {
    if (String(url).endsWith('/pulls/7/merge') && (options.method || 'GET') === 'PUT')
      throw Object.assign(new Error('interrupted'), { code: 'github_write_failed' });
    return github.fetchFn(url, options);
  };
  await assert.rejects(adapter.apply({
    review, decisionId: MERGE_ID, githubToken: 'ghs_demo', fetchFn: interruptedFetch, merge: true
  }), error => error.code === 'github_write_failed');
  assert.equal(store.value.status, 'failed');
  assert.equal(github.state.pulls.length, 1);
  assert.equal(github.state.merged, false);

  await assert.rejects(adapter.reconcile({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_merge_unconfirmed');
  assert.equal(store.value.status, 'failed', 'an unmerged PR is not recorded applied');
});

test('a merged pull request cannot be adopted under a publish-only decision', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  // The pull request was merged outside the adapter's authority while an
  // attempt looked interrupted.
  github.state.merged = true;
  await store.record({
    service: review.service, jobId: review.site.jobId, status: 'applying',
    decisionId: PUBLISH_ID, decisionKind: 'publish', reviewDigest: review.reviewDigest
  });
  harness.decisions.get(PUBLISH_ID).status = 'applying';
  await assert.rejects(adapter.reconcile({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'merge_not_approved');
  assert.equal(store.value.status, 'applying', 'the merged PR is not recorded applied');
});

test('an interrupted apply is recovered from verified provider progress, not left applying', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const claimId = 'interrupted-claim';
  await harness.authorizations.decisionStore.claimDecision({
    decisionId: PUBLISH_ID, decision: 'publish', claimId,
    envelopeDigest: harness.decisions.get(PUBLISH_ID).envelope.approvalDigest
  });
  await store.record({
    service: review.service, jobId: review.site.jobId, status: 'applying',
    decisionId: PUBLISH_ID, decisionKind: 'publish', claimId, reviewDigest: review.reviewDigest
  });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  const recovered = await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(recovered.pullRequestNumber, 7);
  assert.equal(github.state.pulls.length, 1);
  assert.equal(store.value.status, 'applied');
});

test('a branch left without a pull request gets a defined owner recovery path, never a guess', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const adapter = createPublicationAdapter({
    store, publisher: github.publisher, authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  // A previous attempt created the exact branch but no pull request exists.
  await adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  const pull = github.state.pulls[0];
  github.state.pulls = [];
  await store.record({
    service: review.service, jobId: review.site.jobId, status: 'applying',
    decisionId: PUBLISH_ID, decisionKind: 'publish', reviewDigest: review.reviewDigest
  });
  harness.decisions.get(PUBLISH_ID).status = 'applying';

  const refusal = await adapter.reconcile({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }).then(() => null, error => error);
  assert.equal(refusal.code, 'publication_branch_recovery_required');
  assert.equal(refusal.details.reviewedHead, true,
    'the branch head was verified to be the exact reviewed addition');
  assert.equal(refusal.details.manualStep.action, 'open-or-delete-branch');
  assert.equal(github.state.pulls.length, 0, 'the adapter never opens a second PR over it');

  // The owner recovery path is real: opening the pull request in GitHub lets
  // the next reconcile adopt the exact preexisting branch.
  github.state.pulls.push(pull);
  const adopted = await adapter.reconcile({
    review, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  });
  assert.equal(adopted.pullRequestNumber, 7);
  assert.equal(store.value.status, 'applied');
  assert.equal(github.state.pulls.length, 1);
});

test('an invalid publisher response is recorded failed, not left applying', async () => {
  const store = createMemoryStore();
  const github = createGitHubHarness({
    files: PATHS.map(path => ({ path, content: '<p>' + path + '</p>' }))
  });
  const review = await redirectsReview();
  const harness = createPublicationHarness({ review });
  harness.grant({ decision: 'publish', decisionId: PUBLISH_ID });
  const adapter = createPublicationAdapter({
    store, publisher: async () => ({}), authorizations: harness.authorizations,
    deploymentReader: createDeploymentReader(createDeploymentRecord({
      review, publication: { headSha: HEAD }, origin: PAGES_ORIGIN
    }))
  });
  await assert.rejects(adapter.apply({
    review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn
  }), error => error.code === 'publication_unconfirmed');
  assert.equal(store.value.status, 'failed');
  assert.equal(store.value.code, 'publication_unconfirmed');
});

test('an approved merge publishes exactly the reviewed head; the deployment is the merge commit', async () => {
  const setup = await redirectsSetup({ merge: true });
  const { github, review } = setup;
  assert.equal(review.publication.merge, true);
  const applied = await setup.adapter.apply({
    review, decisionId: MERGE_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn, merge: true
  });
  assert.equal(applied.merged, true);
  assert.equal(applied.headSha, HEAD);
  assert.equal(applied.mergeCommitSha, '7'.repeat(40));
  assert.equal(github.state.merged, true);

  const server = await startPublicationServer({ redirects: [{ from: '/old', to: '/new' }] });
  try {
    // A merged publication is deployed as the merge commit, not the PR head.
    const mergedAdapter = adapterOverSetup(setup, createDeploymentRecord({
      review, publication: applied, origin: PAGES_ORIGIN, commitSha: applied.mergeCommitSha,
      files: review.publication.files.map(file => ({ path: file.path, sha256: file.sha256 }))
    }));
    const verdict = await mergedAdapter.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
    });
    assert.equal(verdict.verified, true, JSON.stringify(verdict.problems));
    assert.equal(verdict.deployment.commitSha, '7'.repeat(40));

    // The setup reader still names the PR head: refused for a merged receipt.
    await assert.rejects(setup.adapter.verifyPublication({
      review, fetchFn: loopbackFetch(server.origin)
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

test('each shared publisher write rechecks tenant authorization and the exact merge claim', async () => {
  const first = await redirectsSetup();
  const writes = [];
  await assert.rejects(first.adapter.apply({
    review: first.review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo',
    async fetchFn(url, options) {
      if (options.method !== 'GET') writes.push(new URL(url).pathname);
      const result = await first.github.fetchFn(url, options);
      if (writes.length === 1) first.harness.setAuthorization(false);
      return result;
    }
  }), error => error.code === 'authorization_changed');
  assert.equal(writes.length, 1);
  assert.match(writes[0], /\/git\/blobs$/);
  assert.equal(first.github.state.pulls.length, 0);

  const second = await redirectsSetup({ merge: true });
  const entry = second.harness.decisions.get(MERGE_ID);
  await assert.rejects(second.adapter.apply({
    review: second.review, decisionId: MERGE_ID, merge: true, githubToken: 'ghs_demo',
    async fetchFn(url, options) {
      const result = await second.github.fetchFn(url, options);
      if (options.method === 'GET' && url.endsWith('/branches/main') && second.github.state.pulls.length)
        entry.claimId = 'replacement-claim';
      return result;
    }
  }), error => error.code === 'publication_decision_changed');
  assert.equal(second.github.state.pulls.length, 1);
  assert.equal(second.github.state.merged, false);
});

test('the revert writer can only use a mutation while its exact claim remains current', async () => {
  const setup = await redirectsSetup();
  const { review, adapter, store, harness, github } = setup;
  await adapter.apply({ review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  harness.grant({ decision: 'revert', decisionId: REVERT_ID, receipt: store.value.receipt });
  const githubRequests = [];
  const repo = 'https://api.github.com/repos/tester/esp-willow';
  await assert.rejects(adapter.revoke({
    review, revertDecisionId: REVERT_ID,
    fetchFn: async url => url.endsWith('/old')
      ? new Response(null, { status: 301, headers: { location: '/new' } })
      : new Response(null, { status: 404 }),
    githubFetchFn: async (url, options) => {
      githubRequests.push(options.method);
      harness.decisions.get(REVERT_ID).status = 'revoked';
      return Response.json({ ok: true });
    },
    revertPublisher: async (_input, { fetchFn }) => {
      await fetchFn(repo, { method: 'GET' });
      await fetchFn(repo + '/git/commits', { method: 'POST' });
      return { removed: ['public/_redirects'] };
    }
  }), error => error.code === 'publication_decision_changed');
  assert.deepEqual(githubRequests, ['GET']);
  assert.equal(store.value.status, 'applied');
});

test('apply refuses interrupted progress for another review or a missing decision before reading GitHub', async () => {
  const setup = await redirectsSetup();
  const { adapter, review, store, harness, github } = setup;
  await adapter.apply({ review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  await store.record({ status: 'applying' });
  const read = async () => assert.fail('unbound recovery must not read GitHub');
  const changed = await buildRedirectsAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    pathRules: [{ from: '/old', to: '/other' }], wwwMode: 'none', redirectConsent: true
  });
  await assert.rejects(adapter.apply({ review: changed, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: read }),
    error => error.code === 'publication_review_changed');
  harness.decisions.delete(PUBLISH_ID);
  await assert.rejects(adapter.apply({ review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: read }),
    error => error.code === 'publication_reconcile_required');
});

test('authenticated Pages GET binds the exact deployment to the reviewed SEO origin', async () => {
  const review = await buildSeoAdapterReview({
    owner: OWNER, site: SITE, hostname: HOSTNAME, paths: PATHS,
    origin: 'https://' + HOSTNAME, seoConsent: true, merge: true
  });
  const project = {
    ...managedProject(), canonical_deployment: { id: 'approved-deployment' },
    domains: [HOSTNAME, PROJECT + '.pages.dev']
  };
  const deployment = {
    id: 'approved-deployment', project_id: SITE.pagesProjectId, project_name: PROJECT,
    environment: 'production', latest_stage: { name: 'deploy', status: 'success' },
    short_id: 'abcd1234', url: 'https://abcd1234.' + PROJECT + '.pages.dev',
    deployment_trigger: { type: 'github:push', metadata: { branch: 'main', commit_hash: HEAD } },
    aliases: [HOSTNAME]
  };
  const root = '/accounts/' + ACCOUNT + '/pages/projects/' + PROJECT;
  const calls = [];
  const read = createPagesDeploymentReader({
    accountId: ACCOUNT,
    async request({ method, path }) {
      assert.equal(method, 'GET');
      calls.push(path);
      return { success: true, result: path === root ? project : deployment };
    }
  });
  const receipt = { headSha: BASE, mergeCommitSha: HEAD, merged: true };
  const observed = await read({ review, receipt });
  assert.deepEqual(calls, [root, root + '/deployments/approved-deployment']);
  assert.deepEqual(observed.servedAlias, { origin: 'https://' + HOSTNAME, deploymentId: deployment.id });
  deployment.aliases = ['https://other.example'];
  await assert.rejects(read({ review, receipt }), error => error.code === 'deployment_origin_mismatch');
  deployment.aliases = [HOSTNAME];
  deployment.deployment_trigger.metadata.commit_hash = BASE;
  await assert.rejects(read({ review, receipt }), error => error.code === 'deployment_commit_mismatch');
});

test('publication verification refuses an alias that moves while its content is being checked', async () => {
  const setup = await redirectsSetup();
  const { adapter, review, github, deployment } = setup;
  await adapter.apply({ review, decisionId: PUBLISH_ID, githubToken: 'ghs_demo', fetchFn: github.fetchFn });
  let current = deployment;
  const verifier = adapterOverSetup(setup, deployment, { deploymentReader: async () => current });
  await assert.rejects(verifier.verifyPublication({
    review,
    fetchFn: async url => {
      current = {
        ...deployment, deploymentId: 'new-deployment',
        servedAlias: { origin: deployment.origin, deploymentId: 'new-deployment' }
      };
      return url.endsWith('/old')
        ? new Response(null, { status: 301, headers: { location: '/new' } })
        : new Response(null, { status: 404 });
    }
  }), error => error.code === 'deployment_origin_mismatch');
});
