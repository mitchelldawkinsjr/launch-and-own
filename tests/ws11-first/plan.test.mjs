import test from 'node:test';
import assert from 'node:assert/strict';
import { chatbotBuildPin } from '../../assistant/chatbot/build.mjs';
import { CHATBOT_ROUTES } from '../../assistant/chatbot/limits.mjs';
import {
  DEFAULT_COMPATIBILITY_DATE,
  assertChatbotPlanReady,
  chatbotFacts,
  chatbotPlan,
  chatbotSettings,
  expectedProvenance,
  verifyChatbotPlan
} from '../../assistant/chatbot/plan.mjs';
import { estimateMonthlyCost } from '../../assistant/chatbot/scope.mjs';
import { SITE_PROFILE, TODAY, FENCE, ownerDecision } from './support.mjs';

function planFor(optionId = 'grounded_chat_worker', overrides = {}) {
  const pin = chatbotBuildPin();
  return chatbotPlan({
    site: SITE_PROFILE,
    fence: FENCE,
    decision: ownerDecision(optionId),
    today: TODAY,
    sourceSha256: pin.sourceSha256,
    schemaSha256: pin.schemaSha256,
    ...overrides
  });
}

test('the canonical plan carries the selected scope and every effective setting', () => {
  const plan = planFor();
  assert.equal(plan.kind, 'launch-and-own-chatbot-plan');
  assert.equal(plan.option, 'grounded_chat_worker');
  assert.equal(plan.monthlyQuestions, 1000);
  assert.match(plan.planDigest, /^[a-f0-9]{64}$/);

  assert.equal(plan.settings.scope, 'grounded_chat_worker');
  assert.equal(plan.settings.model, '@cf/openai/gpt-oss-120b');
  assert.deepEqual([...plan.settings.routes], [...CHATBOT_ROUTES]);
  assert.deepEqual([...plan.settings.publicEndpoints], []);
  assert.equal(plan.settings.turnstile, true);
  assert.equal(plan.settings.retentionDays, 7);
  assert.equal(plan.settings.limits.monthlyQuestions, 1000);
  assert.equal(plan.settings.limits.dailyQuestions, 300);
  assert.equal(plan.settings.limits.bodyBytes, 2048);

  // The reviewed operation list includes the settings record itself.
  const operations = new Map(plan.operations.map(entry => [entry.resourceKey, entry]));
  assert.deepEqual([...operations.keys()].sort(),
    ['database', 'index', 'schema', 'settings', 'widget', 'worker']);
  assert.equal(operations.get('settings').params.monthlyQuestions, 1000);
  assert.equal(operations.get('settings').params.retentionDays, 7);
  assert.deepEqual(operations.get('settings').params.routes, [...CHATBOT_ROUTES]);
  assert.deepEqual(operations.get('widget').params.domains, ['willow.example']);

  // Worker vars are derived from the same settings, so the deployment cannot
  // drift from the approved cap, model or retention.
  assert.equal(plan.workerVars.MONTHLY_QUESTION_LIMIT, '1000');
  assert.equal(plan.workerVars.AI_MODEL, '@cf/openai/gpt-oss-120b');
  assert.equal(plan.workerVars.RETENTION_DAYS, '7');
  assert.equal(plan.workerVars.CHATBOT_PLAN_DIGEST, plan.planDigest);
  assert.equal(plan.workerVars.CHATBOT_SOURCE_SHA256, plan.build.sourceSha256);
  assert.equal(plan.workerVars.AI_SEARCH_INSTANCE, 'lo-chatbot-willow-studio');
  assert.ok(!plan.workerVars.AI_SEARCH_INSTANCE.includes('<'));
  assert.ok(!JSON.stringify(plan.workerVars).includes('TURNSTILE_SECRET'));

  assert.equal(plan.estimate.model, '@cf/openai/gpt-oss-120b');
  assert.equal(plan.estimate.totalUsd, estimateMonthlyCost({
    option: 'grounded_chat_worker', questionsPerMonth: 1000, model: '@cf/openai/gpt-oss-120b'
  }).totalUsd);
  assert.equal(plan.evidence.evaluatedAt, TODAY);
  assert.equal(plan.compatibilityDate, DEFAULT_COMPATIBILITY_DATE);
});

test('each option produces its own settings, routes and honest data facts', () => {
  const worker = planFor('grounded_chat_worker');
  assert.equal(worker.facts.dataClassification, 'personal');
  assert.equal(worker.facts.retentionDays, 7);
  assert.equal(worker.facts.deletionPlan, 'time-bound');
  assert.equal(worker.facts.privacyReviewed, true);

  const search = planFor('search_widget');
  assert.deepEqual([...search.settings.publicEndpoints], ['search']);
  assert.deepEqual([...search.settings.routes], []);
  assert.equal(search.settings.turnstile, false);
  assert.deepEqual(Object.keys(search.resources).sort(), ['index', 'settings']);
  assert.equal(search.facts.dataClassification, 'none');
  assert.equal(search.facts.retentionDays, 0);
  assert.equal(search.facts.deletionPlan, 'none');
  assert.equal(search.facts.privacyReviewed, false);
  // A no-store option has no worker vars and no bindings to a Worker.
  assert.equal(search.workerVars, null);
  assert.deepEqual(Object.keys(search.settings.bindings), ['AI_SEARCH']);

  const managed = planFor('managed_chat_endpoint');
  assert.deepEqual([...managed.settings.publicEndpoints], ['chat']);
  assert.equal(managed.settings.turnstile, false);
  assert.equal(managed.facts.dataClassification, 'none');
  assert.equal(managed.facts.retentionDays, 0);
  assert.equal(managed.facts.deletionPlan, 'none');

  // Policy-valid means zero retention never claims a deletion plan.
  for (const id of ['search_widget', 'managed_chat_endpoint', 'grounded_chat_worker']) {
    const facts = chatbotFacts(id);
    assert.ok(!(facts.retentionDays === 0 && facts.deletionPlan !== 'none'), id);
    assert.ok(!(facts.dataClassification === 'personal' && facts.deletionPlan !== 'time-bound'), id);
  }
});

test('the plan refuses stale evidence, a stale decision, an exceeded ceiling and a bad cap', () => {
  assert.throws(() => planFor('grounded_chat_worker', { today: '2028-12-31' }),
    error => error.code === 'scope_decision_stale' || error.code === 'provider_evidence_unverified');
  assert.throws(() => chatbotSettings({ option: 'grounded_chat_worker', monthlyQuestions: 5001 }),
    error => error.code === 'scope_decision_monthly_questions_invalid');
  assert.throws(() => chatbotSettings({
    option: 'grounded_chat_worker', monthlyQuestions: 1000, limits: { model: '@cf/not-offered' }
  }), error => error.code === 'cost_model_not_in_scope');

  const decision = ownerDecision('grounded_chat_worker', { monthlyCeilingUsd: 0.01 });
  const pin = chatbotBuildPin();
  assert.throws(() => chatbotPlan({
    site: SITE_PROFILE, fence: FENCE, decision, today: TODAY,
    sourceSha256: pin.sourceSha256, schemaSha256: pin.schemaSha256
  }), error => error.code === 'cost_ceiling_exceeded');
});

test('verification reports the proposed registrations instead of claiming it is runnable', () => {
  const plan = planFor();
  const report = verifyChatbotPlan(plan, { today: TODAY, fence: FENCE });
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.equal(report.runnable, false);
  assert.equal(report.catalogue.installed, false);
  const installed = report.checks.find(check => check.id === 'catalogue_installed');
  assert.equal(installed.ok, false);
  assert.ok(installed.detail.includes('src/ws2-provisioning/operations.mjs'));
  assert.throws(() => assertChatbotPlanReady(plan, { today: TODAY, fence: FENCE }),
    error => error.code === 'catalogue_revision_not_installed');
});

test('a tampered plan and a mismatched settings record are refused', () => {
  const plan = planFor();
  const tampered = { ...plan, monthlyQuestions: 2000 };
  const report = verifyChatbotPlan(tampered, { today: TODAY, fence: FENCE });
  assert.equal(report.ok, false);
  assert.ok(report.problems.includes('plan_digest'));

  const stale = verifyChatbotPlan(plan, { today: '2028-12-31', fence: FENCE });
  assert.equal(stale.ok, false);
  assert.ok(stale.problems.includes('owner_decision'));

  // A settings record cannot claim Turnstile for a scope that has no front door.
  const turnstileOff = { ...plan, settings: { ...plan.settings, turnstile: false } };
  const turnstileReport = verifyChatbotPlan(turnstileOff, { today: TODAY, fence: FENCE });
  assert.equal(turnstileReport.ok, false);
  assert.ok(turnstileReport.problems.includes('settings_bound_to_option'));
  assert.ok(turnstileReport.problems.includes('plan_digest'));
});

test('expected provenance is exactly what the deployment must report', () => {
  const plan = planFor();
  const expected = expectedProvenance(plan);
  assert.equal(expected.planDigest, plan.planDigest);
  assert.equal(expected.scope, 'grounded_chat_worker');
  assert.equal(expected.model, '@cf/openai/gpt-oss-120b');
  assert.deepEqual([...expected.routes], [...CHATBOT_ROUTES]);
  assert.equal(expected.retentionDays, 7);
  assert.equal(expected.transcriptStore, true);
  assert.equal(expected.monthlyQuestionLimit, 1000);
  assert.equal(expected.sourceSha256, plan.build.sourceSha256);
});
