import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sha256Hex } from '../../src/ws2-provisioning/index.mjs';
import {
  CHATBOT_EXTENSION_INPUT,
  chatbotDescriptor,
  chatbotManifestFor,
  chatbotManifestInput,
  chatbotPlanFor,
  createChatbotAdapter,
  describeChatbotPlan
} from '../../assistant/chatbot/adapter.mjs';
import { chatbotBuildPin, chatbotBindingsDigest, chatbotSchemaSha256, chatbotSourceSha256 } from '../../assistant/chatbot/build.mjs';
import { assertChatbotRuntimeIsolation, inspectChatbotRuntime } from '../../assistant/chatbot/isolation.mjs';
import { CHATBOT_ROUTES } from '../../assistant/chatbot/limits.mjs';
import { SCOPE_OPTIONS } from '../../assistant/chatbot/scope.mjs';
import { FENCE, SITE_PROFILE, TODAY, ownerDecision } from './support.mjs';

test('the build pin is deterministic and covers the effective settings', () => {
  const pin = chatbotBuildPin();
  assert.match(pin.sourceSha256, /^[a-f0-9]{64}$/);
  assert.match(pin.schemaSha256, /^[a-f0-9]{64}$/);
  assert.match(pin.bindingsDigest, /^[a-f0-9]{64}$/);
  assert.equal(chatbotSourceSha256(), pin.sourceSha256);
  assert.equal(chatbotSchemaSha256(), pin.schemaSha256);
  assert.deepEqual([...pin.files], ['worker.mjs', 'store.mjs', 'prompt.mjs', 'usage.mjs', 'widget.mjs', 'limits.mjs']);

  const schema = readFileSync(new URL('../../assistant/chatbot/schema.sql', import.meta.url), 'utf8');
  assert.equal(pin.schemaSha256, sha256Hex(schema.replace(/\r\n/g, '\n')));

  // The bindings digest is not a hash of generic binding types: routes, model,
  // public endpoints, retention and caps all move it.
  const base = chatbotBindingsDigest({});
  assert.notEqual(chatbotBindingsDigest({ routes: ['/other'] }), base);
  assert.notEqual(chatbotBindingsDigest({ model: '@cf/google/gemma-4-26b-a4b-it' }), base);
  assert.notEqual(chatbotBindingsDigest({ limits: { monthlyQuestions: 1000 } }), base);
  assert.notEqual(chatbotBindingsDigest({ publicEndpoints: ['search'] }), base);
  assert.equal(chatbotBindingsDigest({}), base);
});

test('the public runtime is isolated from the private assistant', () => {
  const report = inspectChatbotRuntime();
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.deepEqual([...report.files], ['worker.mjs', 'store.mjs', 'prompt.mjs', 'usage.mjs', 'widget.mjs', 'limits.mjs']);
  for (const entry of report.imports) assert.match(entry.specifier, /^\.\//);
  assert.deepEqual(assertChatbotRuntimeIsolation(), report);
});

test('the isolation check catches a private-assistant import, route or credential', () => {
  const sources = {
    'worker.mjs': "import { verifyAccessJwt } from '../access.mjs';\nconst route = '/status';\nconst key = 'GH_APP_PRIVATE_KEY';\nconsole.error('x');\nconst url = 'challenges.cloudflare.com/turnstile/v0/siteverify';\nconst chat = '/chat'; const prov = '/chatbot/provenance';",
    'store.mjs': '',
    'prompt.mjs': '',
    'usage.mjs': '',
    'widget.mjs': '',
    'limits.mjs': ''
  };
  const report = inspectChatbotRuntime({ read: name => sources[name] });
  assert.equal(report.ok, false);
  const codes = new Set(report.problems.map(problem => problem.code));
  assert.ok(codes.has('forbidden_import'));
  assert.ok(codes.has('forbidden_route'));
  assert.ok(codes.has('forbidden_identifier'));
  assert.ok(codes.has('console_logging_forbidden'));
  assert.throws(() => assertChatbotRuntimeIsolation({ read: name => sources[name] }),
    error => error.code === 'chatbot_runtime_not_isolated');
});

test('the manifest input is derived only from the site, decision and pin', () => {
  const pin = chatbotBuildPin();
  const input = chatbotManifestInput({
    site: SITE_PROFILE,
    decision: ownerDecision(),
    sourceSha256: pin.sourceSha256,
    schemaSha256: pin.schemaSha256
  });
  assert.equal(input.service, 'chatbot');
  assert.equal(input.option, 'grounded_chat_worker');
  assert.equal(input.hostname, 'willow.example');
  assert.deepEqual(Object.keys(input.resources).sort(), ['database', 'index', 'schema', 'settings', 'widget', 'worker']);
  assert.deepEqual(input.resources.index, { sourceHostname: 'willow.example', maxPages: 300, crawl: 'sitemap' });
  assert.deepEqual(input.resources.widget, { domains: ['willow.example'], mode: 'managed' });
  assert.equal(input.resources.worker.sourceSha256, pin.sourceSha256);
  assert.equal(input.resources.worker.bindingsDigest, chatbotBindingsDigest(input.settings));
  assert.equal(input.resources.schema.schemaSha256, pin.schemaSha256);
  assert.equal(input.resources.settings.monthlyQuestions, 1000);
  assert.deepEqual(input.resources.settings.routes, [...CHATBOT_ROUTES]);
  assert.equal(input.facts.dataClassification, 'personal');
  assert.equal(input.facts.retentionDays, 7);
  assert.equal(input.facts.deletionPlan, 'time-bound');
  assert.equal(input.facts.privacyReviewed, true);
  assert.equal(input.facts.durableCentralCredentials, false);

  const search = chatbotManifestInput({
    site: SITE_PROFILE,
    decision: ownerDecision('search_widget'),
    sourceSha256: pin.sourceSha256,
    schemaSha256: pin.schemaSha256
  });
  assert.deepEqual(Object.keys(search.resources).sort(), ['index', 'settings']);
  assert.deepEqual(search.resources.settings.publicEndpoints, ['search']);
  assert.deepEqual(search.resources.settings.routes, []);
  assert.equal(search.facts.dataClassification, 'none');
  assert.equal(search.facts.retentionDays, 0);
  assert.equal(search.facts.deletionPlan, 'none');

  // The managed option stores nothing, so it may not claim a time-bound plan.
  const managed = chatbotManifestInput({
    site: SITE_PROFILE,
    decision: ownerDecision('managed_chat_endpoint'),
    sourceSha256: pin.sourceSha256,
    schemaSha256: pin.schemaSha256
  });
  assert.deepEqual(Object.keys(managed.resources).sort(), ['index', 'settings']);
  assert.equal(managed.facts.dataClassification, 'none');
  assert.equal(managed.facts.retentionDays, 0);
  assert.equal(managed.facts.deletionPlan, 'none');
  assert.equal(managed.facts.privacyReviewed, false);
});

test('the manifest input refuses a missing decision, a guessed host and a bad pin', () => {
  const pin = chatbotBuildPin();
  const good = {
    site: SITE_PROFILE,
    decision: ownerDecision(),
    sourceSha256: pin.sourceSha256,
    schemaSha256: pin.schemaSha256
  };

  assert.throws(() => chatbotManifestInput({ ...good, decision: null }), error => error.code === 'scope_decision_required');
  assert.throws(() => chatbotManifestInput({ ...good, decision: { option: 'nope' } }),
    error => error.code === 'scope_option_unknown');
  assert.throws(() => chatbotManifestInput({ ...good, site: { hostnames: [] } }),
    error => error.code === 'site_hostname_required');
  assert.throws(() => chatbotManifestInput({ ...good, site: { hostnames: ['a.example', 'b.example'] } }),
    error => error.code === 'site_hostname_required');
  assert.throws(() => chatbotManifestInput({ ...good, sourceSha256: 'short' }),
    error => error.code === 'chatbot_build_pin_invalid');
  assert.throws(() => chatbotManifestInput({ ...good, compatibilityDate: '9/12/26' }),
    error => error.code === 'chatbot_compatibility_date_invalid');
});

test('the descriptor, plan and manifest are refused until the revision is installed', () => {
  assert.throws(() => chatbotDescriptor(), error => error.code === 'catalogue_revision_not_installed');
  assert.throws(() => chatbotManifestFor({ site: SITE_PROFILE, fence: FENCE, decision: ownerDecision(), today: TODAY }),
    error => error.code === 'catalogue_revision_not_installed');
  assert.equal(CHATBOT_EXTENSION_INPUT.service, 'chatbot');
  assert.equal(CHATBOT_EXTENSION_INPUT.availability, 'planned');
  assert.deepEqual([...CHATBOT_EXTENSION_INPUT.resourceKeys],
    ['index', 'database', 'schema', 'worker', 'widget', 'settings']);
  assert.ok(!Object.keys(CHATBOT_EXTENSION_INPUT).some(key => /fetch|url|token|provider/i.test(key)));
});

test('the adapter cannot be built without the catalogue, a manager or an owner decision', () => {
  const manager = {
    beginActivation() {}, reviewJob() {}, authorizeJob() {}, runJob() {}, verifyJob() {}, stateOf() {}
  };
  assert.throws(() => createChatbotAdapter({
    manager, consentFor: () => ({}), readSite: () => SITE_PROFILE, authenticateOwner: () => ({}),
    scopeDecision: ownerDecision(), fence: FENCE
  }), error => error.code === 'catalogue_revision_not_installed');
});

test('the canonical plan is available without the catalogue and is settings-complete', () => {
  const plan = chatbotPlanFor({
    site: SITE_PROFILE,
    fence: FENCE,
    decision: ownerDecision(),
    today: TODAY
  });
  assert.equal(plan.option, 'grounded_chat_worker');
  assert.equal(plan.settings.limits.monthlyQuestions, 1000);
  assert.equal(plan.operations.length, 6);
  assert.equal(plan.workerVars.MONTHLY_QUESTION_LIMIT, '1000');
  assert.equal(plan.manualSteps.length, 3);
  assert.match(plan.planDigest, /^[a-f0-9]{64}$/);
});

test('the shipped deployment template, migration and README are complete', () => {
  const dir = new URL('../../assistant/chatbot/', import.meta.url);
  const schema = readFileSync(new URL('schema.sql', dir), 'utf8');
  const migration = readFileSync(new URL('migrations/0001_init.sql', dir), 'utf8');
  assert.equal(migration, schema, 'the D1 migration must match the schema the Worker uses');
  assert.match(schema, /chatbot_usage_month/);

  const config = readFileSync(new URL('wrangler.example.jsonc', dir), 'utf8');
  assert.match(config, /"main": "worker\.mjs"/);
  assert.match(config, /"migrations_dir": "migrations"/);
  assert.match(config, /"routes"/);
  assert.match(config, /"crons"/, 'transcript expiration needs a scheduled trigger');
  assert.match(config, /TURNSTILE_SECRET/);
  assert.match(config, /MONTHLY_QUESTION_LIMIT/);
  assert.match(config, /CHATBOT_PLAN_DIGEST/);
  assert.match(config, /"ai_search_namespaces"/);
  // The template must stay parseable JSONC (only full-line // comments here).
  const parsed = JSON.parse(config.replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(parsed.main, 'worker.mjs');
  assert.deepEqual(parsed.routes.map(route => route.pattern), [
    '<site-hostname>/chat',
    '<site-hostname>/widget.js',
    '<site-hostname>/chatbot/healthz',
    '<site-hostname>/chatbot/provenance'
  ]);
  assert.deepEqual(parsed.triggers.crons, ['17 3 * * *']);
  assert.equal(parsed.workers_dev, false);
  assert.equal(parsed.preview_urls, false);
  assert.ok(readFileSync(new URL('worker.mjs', dir), 'utf8').includes('export default'));

  const readme = readFileSync(new URL('README.md', dir), 'utf8');
  assert.match(readme, /grounded_chat_worker/);
  assert.match(readme, /20 widgets/);
  assert.match(readme, /\/chatbot\/healthz/);
  assert.match(readme, /preview-catalogue/);
});

test('the wiring entry point exports the plan and manifest inputs', async () => {
  const entry = await import('../../assistant/chatbot/index.mjs');
  assert.equal(typeof entry.chatbotManifestInput, 'function');
  assert.equal(typeof entry.chatbotPlan, 'function');
  assert.equal(typeof entry.verifyChatbotPlan, 'function');
  assert.equal(typeof entry.createChatbotAdapter, 'function');
  assert.equal(typeof entry.verifyChatbotReachability, 'function');
});

test('the plan card is truthful about availability, catalogue state and settings', () => {
  const card = describeChatbotPlan({ option: 'grounded_chat_worker', monthlyQuestions: 1000 });
  assert.equal(card.option, 'grounded_chat_worker');
  assert.equal(card.availability, 'not_available');
  assert.equal(card.catalogue, 'proposed');
  assert.equal(card.recommended, true);
  assert.deepEqual([...card.resources], SCOPE_OPTIONS.grounded_chat_worker.resources);
  assert.equal(card.estimate.totalUsd > 0, true);
  assert.equal(card.settings.limits.monthlyQuestions, 1000);
  assert.ok(card.notClaimed.length > 0);
});
