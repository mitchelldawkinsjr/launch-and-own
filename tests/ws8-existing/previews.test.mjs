import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreviewAdapterReview,
  createPreviewAdapter,
  createToolkitPreviewReader
} from '../../onboarding/ws8-existing/index.mjs';
import {
  ACCOUNT, GITHUB_USER, LOGIN, OWNER, SITE, createMemoryStore
} from './support.mjs';

function review() {
  return buildPreviewAdapterReview({
    owner: OWNER, site: SITE, previewConsent: true, acknowledgePublicPreviews: true
  });
}

test('the preview adapter reads the policy and never writes or publishes a preview URL', async () => {
  const store = createMemoryStore();
  let calls = 0;
  const adapter = createPreviewAdapter({
    store,
    reader: async () => { calls += 1; return { state: 'configured-unverified' }; }
  });
  const applied = await adapter.apply({ review: review(), principal: {
    githubUserId: GITHUB_USER, githubLogin: LOGIN, cloudflareAccountId: ACCOUNT
  } });
  assert.equal(applied.kind, 'previews-verification');
  assert.equal(applied.policyState, 'configured-unverified');
  assert.equal(applied.writesPerformed, false);
  assert.equal(applied.previewUrl, null);
  assert.equal(applied.accessProtection, 'unverified');
  assert.equal(applied.availability, 'not_available');
  assert.equal(applied.promotion.available, false);
  assert.equal(store.value.status, 'applied');

  const repeat = await adapter.apply({ review: review() });
  assert.equal(repeat.alreadyComplete, true);
  assert.equal(calls, 1, 'a repeat does not read the provider again');
});

test('an unsafe preview configuration cannot be promoted', async () => {
  const adapter = createPreviewAdapter({
    store: createMemoryStore(),
    reader: async () => ({ state: 'unsafe-configuration' })
  });
  const applied = await adapter.apply({ review: review() });
  assert.equal(applied.promotion.reason, 'preview_policy_unsafe');
  assert.equal(applied.promotion.available, false);
});

test('an unknown policy state or a failed read is refused and recorded', async () => {
  const store = createMemoryStore();
  const invalid = createPreviewAdapter({
    store, reader: async () => ({ state: 'open-to-the-world' })
  });
  await assert.rejects(invalid.apply({ review: review() }),
    error => error.code === 'preview_status_invalid');
  assert.equal(store.value.status, 'failed', 'an invalid read is not left applying');
  assert.equal(store.value.code, 'preview_status_invalid');

  const failingStore = createMemoryStore();
  const failing = createPreviewAdapter({
    store: failingStore,
    reader: async () => { throw Object.assign(new Error('nope'), { code: 'provider_unavailable' }); }
  });
  await assert.rejects(failing.apply({ review: review() }),
    error => error.code === 'provider_unavailable');
  assert.equal(failingStore.value.status, 'failed');
});

test('permission, reauthorization and unavailable reads stay retryable', async () => {
  for (const state of ['permission-required', 'reauthorization-required', 'unavailable']) {
    const store = createMemoryStore();
    let calls = 0;
    const adapter = createPreviewAdapter({
      store,
      reader: async () => {
        calls += 1;
        return calls === 1 ? { state } : { state: 'disabled' };
      }
    });
    const first = await adapter.apply({ review: review() });
    assert.equal(first.policyState, state);
    assert.equal(store.value.status, 'retryable', state + ' is not a completed check');

    const recovered = await adapter.apply({ review: review() });
    assert.equal(recovered.policyState, 'disabled', state + ' recovers after the provider does');
    assert.equal(recovered.alreadyComplete, false);
    assert.equal(store.value.status, 'applied');

    const repeat = await adapter.apply({ review: review() });
    assert.equal(repeat.alreadyComplete, true);
    assert.equal(calls, 2, 'the recovered result is reused');
  }
});

test('an interrupted read is recovered by re-reading, never left applying', async () => {
  const store = createMemoryStore();
  let calls = 0;
  const adapter = createPreviewAdapter({
    store,
    reader: async () => {
      calls += 1;
      return { state: 'configured-unverified' };
    }
  });
  const prepared = review();
  await store.record({
    service: prepared.service, jobId: prepared.site.jobId, status: 'applying',
    reviewDigest: prepared.reviewDigest
  });
  const recovered = await adapter.apply({ review: prepared });
  assert.equal(recovered.policyState, 'configured-unverified');
  assert.equal(store.value.status, 'applied');
  assert.equal(calls, 1);
});

test('withdrawal keeps the request record and leaves the Pages setting to the owner', async () => {
  const store = createMemoryStore();
  const adapter = createPreviewAdapter({
    store, reader: async () => ({ state: 'disabled' })
  });
  const prepared = review();
  await adapter.apply({ review: prepared });
  const withdrawn = await adapter.revoke({ review: prepared });
  assert.equal(withdrawn.withdrawn, true);
  assert.equal(withdrawn.mutationApplied, false);
  assert.equal(withdrawn.retained, true);
  assert.equal(withdrawn.manualStep.action, 'disable-preview-builds');
  assert.equal(withdrawn.accessProtection, 'unverified');

  const again = await adapter.revoke({ review: prepared });
  assert.equal(again.alreadyWithdrawn, true);
  await assert.rejects(adapter.apply({ review: prepared }),
    error => error.code === 'preview_request_withdrawn_requires_new_review');
});

test('the shipped preview reader refuses without a live session token', async () => {
  const prepared = review();
  const reader = createToolkitPreviewReader({
    cloudflareAccessToken: '',
    assertCurrentAuthorization: async () => true
  });
  const result = await reader({
    review: prepared,
    principal: { githubUserId: GITHUB_USER, githubLogin: LOGIN, cloudflareAccountId: ACCOUNT }
  });
  assert.deepEqual(result, { state: 'reauthorization-required' });
});
