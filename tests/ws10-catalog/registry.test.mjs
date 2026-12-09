import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVAILABILITIES,
  FIXTURE_EXTENSION,
  REGISTRY_VERSION,
  SERVICE_SITE_RULES,
  SITE_RULE_KEYS,
  createFixtureRegistry,
  createServiceRegistry,
  defineExtension,
  isTrustedExtension,
  refuseUploadedManifest
} from '../../onboarding/ws10-catalog/index.mjs';
import {
  OPERATION_VERSION,
  SERVICE_CATALOG_VERSION,
  SERVICE_IDS,
  SERVICES
} from '../../src/ws2-provisioning/index.mjs';
import {
  COST_POLICY_VERSION,
  SCOPE_POLICY_VERSION
} from '../../src/ws3-security/index.mjs';

const base = overrides => ({
  kind: 'launch-and-own-service-extension',
  id: 'fixture.notifications',
  service: 'analytics',
  resourceKeys: ['analytics_site'],
  label: 'Notifications (test)',
  summary: 'A test-only extension descriptor.',
  availability: 'planned',
  notes: [],
  ownerActions: [],
  ...overrides
});

const refusal = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code);
  return true;
});

test('the registry covers every WS2 service, pins the contract versions and stays aligned', () => {
  const registry = createFixtureRegistry();
  assert.equal(registry.v, REGISTRY_VERSION);
  assert.equal(registry.kind, 'launch-and-own-service-registry');
  assert.deepEqual(registry.pin, {
    registryVersion: REGISTRY_VERSION,
    serviceCatalogVersion: SERVICE_CATALOG_VERSION,
    operationVersion: OPERATION_VERSION,
    scopePolicyVersion: SCOPE_POLICY_VERSION,
    costPolicyVersion: COST_POLICY_VERSION
  });
  const platform = registry.list({ kind: 'platform' });
  assert.deepEqual(platform.map(entry => entry.id).sort(), [...SERVICE_IDS].sort());
  assert.equal(platform.length, SERVICES.length);
  assert.equal(registry.list({ kind: 'extension' }).length, 1);
  const aligned = registry.assertAligned();
  assert.equal(aligned.ok, true);
  assert.equal(aligned.entries, SERVICES.length + 1);
  assert.equal(aligned.digest, registry.digest);
});

test('every service has reviewed site rules with the exact closed shape', () => {
  assert.deepEqual(Object.keys(SERVICE_SITE_RULES).sort(), [...SERVICE_IDS].sort());
  for (const [service, rules] of Object.entries(SERVICE_SITE_RULES)) {
    assert.deepEqual(Object.keys(rules).sort(), [...SITE_RULE_KEYS].sort(), service);
    assert.ok(Array.isArray(rules.sourceKinds), service + ' sourceKinds');
    assert.ok(Array.isArray(rules.forbidsExistingFiles), service + ' forbidsExistingFiles');
  }
});

test('the fixture binds to one WS2 resource and is never a live service', () => {
  const registry = createFixtureRegistry();
  const entry = registry.get('fixture.visitor-insights');
  assert.equal(entry.kind, 'extension');
  assert.equal(entry.service, 'analytics');
  assert.equal(entry.availability, 'fixture_only');
  assert.ok(AVAILABILITIES.includes(entry.availability));
  assert.deepEqual(entry.resourceKeys, ['analytics_site']);
  assert.deepEqual(entry.operations, [{
    resourceKey: 'analytics_site',
    apply: 'cloudflare.analytics.site.register',
    remove: 'cloudflare.analytics.site.delete'
  }]);
  assert.equal(entry.write, true);
  assert.ok(entry.ownerActions.some(action => action.id === 'analytics-privacy-acknowledgement'));
  assert.ok(isTrustedExtension(FIXTURE_EXTENSION));
});

test('registry construction is deterministic and immutable', () => {
  const first = createFixtureRegistry();
  const second = createFixtureRegistry();
  assert.equal(first.digest, second.digest);
  assert.equal(first.get('fixture.visitor-insights').digest,
    second.get('fixture.visitor-insights').digest);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.entries), true);
  refusal(() => first.register(base()), 'registry_immutable');
  assert.throws(() => { first.entries.push({}); }, TypeError);
});

test('a descriptor must be created in reviewed code, not uploaded or cloned', () => {
  refusal(() => createServiceRegistry({ extensions: [JSON.parse(JSON.stringify(FIXTURE_EXTENSION))] }),
    'untrusted_extension_descriptor');
  refusal(() => createServiceRegistry({ extensions: [{ ...FIXTURE_EXTENSION }] }),
    'untrusted_extension_descriptor');
  refusal(() => createServiceRegistry({ extensions: [base()] }), 'untrusted_extension_descriptor');
  refusal(() => createServiceRegistry({ extensions: 'not-an-array' }), 'extension_list_invalid');
  refusal(() => refuseUploadedManifest(), 'uploaded_service_manifest_forbidden');
});

test('a descriptor cannot carry executable, provider-call, URL or credential fields', () => {
  refusal(() => defineExtension(base({ code: 'run()' })), 'extension_executable_forbidden');
  refusal(() => defineExtension(base({ operations: [] })), 'extension_executable_forbidden');
  refusal(() => defineExtension(base({ provider: 'cloudflare' })), 'extension_executable_forbidden');
  refusal(() => defineExtension(base({ handler: () => {} })), 'extension_executable_forbidden');
  refusal(() => defineExtension(base({ label: () => 'callable' })), 'extension_executable_forbidden');
  refusal(() => defineExtension(base({ summary: 'https://example.test/manifest.json' })),
    'extension_executable_forbidden');
  refusal(() => defineExtension(base({ token: 'secret' })), 'extension_secret_forbidden');
});

test('a descriptor cannot add a service, shadow a service id, resource or owner step', () => {
  refusal(() => defineExtension(base({ id: 'analytics' })), 'extension_id_shadows_service');
  refusal(() => defineExtension(base({ service: 'not_a_service' })), 'unknown_service');
  refusal(() => defineExtension(base({ resourceKeys: ['no_such_resource'] })), 'extension_resource_unknown');
  refusal(() => defineExtension(base({ resourceKeys: [] })), 'extension_descriptor_invalid');
  refusal(() => defineExtension(base({ ownerActions: ['not-a-real-step'] })),
    'extension_owner_action_unknown');
  refusal(() => defineExtension(base({ unknownField: true })), 'extension_descriptor_invalid');
  refusal(() => defineExtension(base({ kind: 'launch-and-own-service-registry' })),
    'extension_descriptor_invalid');
  refusal(() => defineExtension(base({ availability: 'live' })), 'extension_descriptor_invalid');
});

test('a valid descriptor is frozen and cannot be promoted to live by its own fields', () => {
  const descriptor = defineExtension(base());
  assert.equal(Object.isFrozen(descriptor), true);
  assert.equal(descriptor.v, REGISTRY_VERSION);
  assert.equal(descriptor.availability, 'planned');
  assert.throws(() => { descriptor.availability = 'fixture_only'; }, TypeError);
  refusal(() => createServiceRegistry({ extensions: [descriptor, descriptor] }), 'duplicate_service_id');
});
