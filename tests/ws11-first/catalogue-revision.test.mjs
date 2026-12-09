import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHATBOT_COST_POLICY,
  CHATBOT_MANUAL_STEPS,
  CHATBOT_NAME_TEMPLATES,
  CHATBOT_OPERATION_PROPOSALS,
  CHATBOT_PRIVACY_POLICY,
  CHATBOT_RESOURCE_KEYS,
  CHATBOT_SCOPE_ADDITIONS,
  CHATBOT_SERVICE,
  CHATBOT_SERVICE_ID,
  CHATBOT_SITE_RULES,
  WIRING_PATCH,
  assertCatalogueRevision,
  assertInstalled,
  installationStatus,
  validateCatalogueRevision
} from '../../assistant/chatbot/catalogue-revision.mjs';
import {
  OPERATIONS,
  SERVICE_IDS,
  findService
} from '../../src/ws2-provisioning/index.mjs';
import { NAME_TEMPLATES } from '../../src/ws2-provisioning/identity.mjs';
import { SCOPE_CATALOG, SERVICE_PURPOSES } from '../../src/ws3-security/scopes.mjs';
import { SERVICE_COST_POLICY } from '../../src/ws3-security/cost.mjs';
import { SERVICE_PRIVACY_POLICY } from '../../src/ws3-security/privacy.mjs';
import { SERVICE_SITE_RULES, SITE_RULE_KEYS } from '../../onboarding/ws10-catalog/index.mjs';

test('the revision is conformant against the live WS2/WS3/WS10 registries', () => {
  const report = validateCatalogueRevision();
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.equal(report.service, 'chatbot');
  assert.match(report.serviceDigest, /^[a-f0-9]{64}$/);
  assert.equal(assertCatalogueRevision().ok, true);
});

test('it is a new service, not a rename or a second path to an existing one', () => {
  assert.equal(CHATBOT_SERVICE.id, CHATBOT_SERVICE_ID);
  assert.ok(!SERVICE_IDS.includes('chatbot'), 'the shared catalogue must not already contain it');
  assert.equal(findService('chatbot'), null);
  assert.deepEqual([...CHATBOT_SERVICE.dependsOn], ['zip_launch']);
  assert.equal(CHATBOT_SERVICE.mutates, true);
  assert.equal(CHATBOT_SERVICE.baselineServiceId, 'chatbot');
});

test('its resources reuse registered operations and declare only the missing ones', () => {
  assert.deepEqual([...CHATBOT_RESOURCE_KEYS], ['index', 'database', 'schema', 'worker', 'widget', 'settings']);
  const byKey = new Map(CHATBOT_SERVICE.resources.map(resource => [resource.key, resource]));

  for (const key of ['database', 'schema', 'worker', 'widget']) {
    const resource = byKey.get(key);
    for (const operationId of [resource.operations.apply, resource.operations.remove].filter(Boolean)) {
      const registered = OPERATIONS[operationId];
      assert.ok(registered, key + ' uses registered ' + operationId);
      assert.equal(registered.provider, resource.provider);
      assert.ok(registered.resourceKinds.includes(resource.kind));
    }
  }

  for (const key of ['index', 'settings']) {
    const resource = byKey.get(key);
    for (const operationId of [resource.operations.apply, resource.operations.remove].filter(Boolean)) {
      assert.equal(OPERATIONS[operationId], undefined, key + ' operations are still proposals');
      assert.ok(CHATBOT_OPERATION_PROPOSALS.some(entry => entry.id === operationId));
    }
  }
  assert.equal(CHATBOT_OPERATION_PROPOSALS.length, 4);
  for (const entry of CHATBOT_OPERATION_PROPOSALS) {
    assert.equal(entry.provider, 'cloudflare');
    assert.equal(entry.input.type, 'object');
    assert.equal(entry.input.exact, true);
    assert.equal(entry.mutating, entry.effect !== 'read');
    // WS4 checkpoints only accept operation ids matching /^[a-z][a-z0-9.]{3,80}$/.
    assert.match(entry.id, /^[a-z][a-z0-9.]{3,80}$/, entry.id);
  }
  const settingsInput = CHATBOT_OPERATION_PROPOSALS.find(entry => entry.id === 'cloudflare.chatbot.settings.create');
  for (const field of ['scope', 'model', 'routes', 'publicEndpoints', 'turnstile', 'retrieval', 'maxResults', 'retentionDays', 'monthlyQuestions', 'dailyQuestions', 'perMinute', 'dailyNeurons']) {
    assert.ok(settingsInput.input.fields[field], 'settings operation carries ' + field);
  }
  // Turnstile is decided by the selected scope: `grounded_chat_worker` turns it
  // on, the two AI Search-only scopes do not. A literal `true` here would make
  // those two owner-selectable scopes impossible to apply.
  assert.equal(settingsInput.input.fields.turnstile.type, 'boolean');

  // The database holds visitor questions, so its deletion needs the acknowledgement.
  assert.equal(byKey.get('database').uninstall.requiresDataDeletionAcknowledgement, true);
  assert.equal(byKey.get('schema').uninstall.disposition, 'cascade');
  assert.equal(byKey.get('worker').uninstall.disposition, 'delete');
  assert.equal(byKey.get('settings').uninstall.disposition, 'cascade');
  assert.deepEqual([...byKey.get('worker').dependsOn], ['index', 'database', 'schema', 'widget']);
});

test('every new name template is proposed as code and every scope it needs exists', () => {
  for (const resource of CHATBOT_SERVICE.resources) {
    const proposed = CHATBOT_NAME_TEMPLATES[resource.nameTemplate];
    const registered = NAME_TEMPLATES[resource.nameTemplate];
    assert.ok(proposed || registered, resource.nameTemplate);
  }
  assert.deepEqual(Object.keys(CHATBOT_NAME_TEMPLATES).sort(),
    ['chatbot-database', 'chatbot-instance', 'chatbot-schema', 'chatbot-settings', 'chatbot-widget', 'chatbot-worker']);
  for (const [key, template] of Object.entries(CHATBOT_NAME_TEMPLATES)) {
    assert.equal(typeof template.build, 'function', key + ' builds a name from code, not a template string');
    assert.ok(template.pattern instanceof RegExp, key + ' has a real pattern');
    assert.equal(template.build({ slug: 'willow-studio' }).startsWith('lo-chatbot-willow-studio'), true, key);
  }

  for (const resource of CHATBOT_SERVICE.resources) {
    for (const requirement of resource.requires) {
      if (requirement.kind !== 'scope') continue;
      for (const value of requirement.values) {
        assert.ok(SCOPE_CATALOG[requirement.provider]?.[value], requirement.provider + '.' + value);
      }
    }
  }
  for (const scope of Object.keys(CHATBOT_SCOPE_ADDITIONS)) {
    const id = scope.split('.').slice(1).join('.');
    assert.ok(SCOPE_CATALOG.cloudflare[id], scope);
  }
});

test('site rules are complete and the service is provisionable, not external setup', () => {
  assert.deepEqual(Object.keys(CHATBOT_SITE_RULES).sort(), [...SITE_RULE_KEYS].sort());
  assert.equal(CHATBOT_SITE_RULES.externalSetup, false);
  assert.equal(CHATBOT_SITE_RULES.requiresHostname, true);
  assert.equal(CHATBOT_SITE_RULES.requiresStaticHosting, true);
  assert.equal(CHATBOT_SITE_RULES.writesFiles, false);
  assert.deepEqual([...CHATBOT_SITE_RULES.forbidsExistingFiles], []);
  assert.equal(SERVICE_SITE_RULES.chatbot, undefined, 'the shared site rules do not have it yet');
});

test('the fact, cost and privacy policies are usable by the shared review', () => {
  const policy = CHATBOT_SERVICE.factPolicy;
  assert.deepEqual([...policy.dataClassifications], ['none', 'personal']);
  assert.deepEqual([...policy.deletionPlans], ['none', 'time-bound']);
  assert.deepEqual(policy.retentionDays, { min: 0, max: 30 });
  assert.deepEqual([...policy.costReview], ['reviewed']);
  assert.deepEqual([...policy.privacyReviewed], [false, true]);
  assert.equal(CHATBOT_COST_POLICY.review, 'reviewed');
  assert.deepEqual(CHATBOT_COST_POLICY.limits.retentionDays, [0, 30]);
  // The shared WS3 cost evaluator has no usage schema for AI Search, so listing
  // it as a measured product would block every review.
  assert.ok(!CHATBOT_COST_POLICY.products.includes('ai-search'));
  assert.deepEqual([...CHATBOT_COST_POLICY.products], ['workers', 'd1', 'ai']);
  // A per-service privacy policy can only describe the option that stores data;
  // the no-store options are recorded as storing nothing.
  assert.equal(CHATBOT_PRIVACY_POLICY.classification, 'personal');
  assert.deepEqual(CHATBOT_PRIVACY_POLICY.retentionDays, [7, 30]);
  assert.deepEqual([...CHATBOT_PRIVACY_POLICY.deletionPlans], ['time-bound']);
  assert.equal(CHATBOT_PRIVACY_POLICY.centralStore, false);
  assert.equal(CHATBOT_PRIVACY_POLICY.onboardingDatabase, false);
  assert.deepEqual([...CHATBOT_MANUAL_STEPS.map(step => step.id)], [
    'chatbot-public-content-review', 'chatbot-crawler-allowlist', 'chatbot-embed-snippet'
  ]);
  const manualIds = CHATBOT_SERVICE.requires.filter(item => item.kind === 'manual').map(item => item.id);
  assert.deepEqual(manualIds, CHATBOT_MANUAL_STEPS.map(step => step.id));
});

test('installation status names every shared file the wiring stream must edit', () => {
  const status = installationStatus();
  assert.equal(status.installed, false);
  const files = new Set(status.missing.map(entry => entry.file));
  assert.ok(files.has('src/ws2-provisioning/operations.mjs'));
  assert.ok(files.has('src/ws2-provisioning/identity.mjs'));
  assert.ok(files.has('src/ws2-provisioning/services.mjs'));
  assert.ok(files.has('onboarding/ws10-catalog/registry.mjs'));
  assert.ok(files.has('src/ws3-security/scopes.mjs'));
  assert.ok(files.has('src/ws3-security/cost.mjs'));
  assert.ok(files.has('src/ws3-security/privacy.mjs'));
  assert.deepEqual(status.patch.map(entry => entry.file), WIRING_PATCH.map(entry => entry.file));
  for (const patch of WIRING_PATCH) {
    assert.ok(patch.module.startsWith('assistant/chatbot/'));
  }
  assert.equal(SERVICE_PURPOSES.chatbot, undefined);
  assert.equal(SERVICE_COST_POLICY.chatbot, undefined);
  assert.equal(SERVICE_PRIVACY_POLICY.chatbot, undefined);
});

test('assertInstalled refuses with the precise missing list and the patch', () => {
  assert.throws(() => assertInstalled(), error => {
    assert.equal(error.code, 'catalogue_revision_not_installed');
    assert.equal(error.details.installed, false);
    assert.ok(error.details.missing.length >= 6);
    assert.ok(error.details.patch.length >= 6);
    return true;
  });
});
