// Typed provider allowlists (WS4).
//
// The allowlist is the orchestration layer's answer to "which provider may
// this deployment dispatch through, for which closed-registry operation?".
// Every refusal below is a deployment boundary, not a provider error.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createInertAdapter } from '../../src/ws2-provisioning/index.mjs';
import {
  createProviderRegistry,
  isOrchestrationError,
  PROVIDER_IDS
} from '../../onboarding/ws4-orchestration/index.mjs';
import { createMockAdapter, mockRegistry } from './scenario.mjs';

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

test('the allowlist is exactly the two providers the WS2 catalogue knows', () => {
  assert.deepEqual([...PROVIDER_IDS], ['github', 'cloudflare']);
});

test('a fully wired registry describes both providers and their operations', () => {
  const github = createMockAdapter('github');
  const cloudflare = createMockAdapter('cloudflare');
  const registry = createProviderRegistry({ adapters: { github: github.adapter, cloudflare: cloudflare.adapter } });
  assert.deepEqual(registry.providers(), ['cloudflare', 'github']);
  const description = registry.describe();
  assert.equal(description.kind, 'launch-and-own-provider-allowlist');
  assert.equal(description.registrySize, 18);
  assert.equal(description.providers.github.wired, true);
  assert.ok(description.providers.github.operations.includes('github.repository.create'));
  assert.ok(description.providers.cloudflare.operations.includes('cloudflare.pages.project.create'));
  assert.equal(registry.adapterFor('github'), github.adapter);
});

test('an unknown provider key is refused at assembly', () => {
  const gitlab = createMockAdapter('github');
  throwsCode(() => createProviderRegistry({ adapters: { gitlab: gitlab.adapter } }),
    'allowlist_provider_unknown');
});

test('an adapter serving another provider cannot be registered under a key', () => {
  const github = createMockAdapter('github');
  throwsCode(() => createProviderRegistry({ adapters: { cloudflare: github.adapter } }),
    'allowlist_provider_mismatch');
});

test('a malformed adapter is refused at assembly with the underlying code', () => {
  throwsCode(() => createProviderRegistry({
    adapters: { github: { v: 1, id: 'broken', provider: 'github', implementations: { nonsense: {} } } }
  }), 'allowlist_adapter_invalid');
});

test('an unwired provider stays on the allowlist and fails closed at dispatch', () => {
  const github = createMockAdapter('github');
  const registry = createProviderRegistry({ adapters: { github: github.adapter, cloudflare: null } });
  assert.deepEqual(registry.providers(), ['cloudflare', 'github']);
  assert.equal(registry.describe().providers.cloudflare.wired, false);
  assert.deepEqual(registry.implementedOperations('cloudflare'), []);
  throwsCode(() => registry.adapterFor('cloudflare'), 'allowlist_provider_missing');
});

test('a provider absent from the registry is forbidden, not silently missing', () => {
  const github = createMockAdapter('github');
  const registry = createProviderRegistry({ adapters: { github: github.adapter } });
  throwsCode(() => registry.adapterFor('cloudflare'), 'allowlist_provider_forbidden');
});

test('an operation from another provider is refused', () => {
  const registry = mockRegistry({});
  throwsCode(() => registry.assertOperationAllowed('github', 'cloudflare.pages.project.create'),
    'allowlist_operation_provider_mismatch');
});

test('an operation outside the WS2 registry is refused', () => {
  const registry = mockRegistry({});
  throwsCode(() => registry.assertOperationAllowed('github', 'github.repo.spawn'),
    'allowlist_operation_unknown');
});

test('a registered operation the adapter does not implement fails closed', () => {
  const github = createMockAdapter('github');
  const stripped = Object.freeze({
    v: 1,
    id: 'github-partial',
    provider: 'github',
    implementations: Object.freeze({
      'github.repository.create': github.adapter.implementations['github.repository.create']
    })
  });
  const registry = createProviderRegistry({ adapters: { github: stripped, cloudflare: null } });
  assert.equal(registry.assertOperationAllowed('github', 'github.repository.create').effect, 'create');
  throwsCode(() => registry.assertOperationAllowed('github', 'github.files.commit'),
    'allowlist_operation_unimplemented');
});

test('the WS2 inert adapter is a valid, fails-closed allowlist member', async () => {
  const registry = createProviderRegistry({
    adapters: { github: createInertAdapter('github'), cloudflare: createInertAdapter('cloudflare') }
  });
  const operation = registry.assertOperationAllowed('github', 'github.repository.create');
  assert.equal(operation.provider, 'github');
  const adapter = registry.adapterFor('github');
  await assert.rejects(() => adapter.implementations['github.repository.create'].apply({
    v: 1,
    operationId: 'github.repository.create',
    identity: { resourceKey: 'repository', providerName: 'esp-willow-studio', identityDigest: '0'.repeat(64), idempotencyKey: '1'.repeat(64) },
    params: { private: true, description: 'x' },
    manifestDigest: '2'.repeat(64),
    approvalDigest: '3'.repeat(64)
  }), error => {
    assert.equal(error.code, 'adapter_not_configured');
    return true;
  });
});

test('registry refusals are orchestration errors with stable codes', () => {
  try {
    createProviderRegistry({ adapters: { gitlab: createMockAdapter('github').adapter } });
    assert.fail('unreachable');
  } catch (error) {
    assert.equal(isOrchestrationError(error), true);
  }
});
