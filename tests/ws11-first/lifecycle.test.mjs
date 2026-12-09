import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { PREVIEW_PATCH_FILES, runPreviewLifecycle } from '../../assistant/chatbot/preview-catalogue.mjs';
import { chatbotBuildPin } from '../../assistant/chatbot/build.mjs';
import { chatbotPlan } from '../../assistant/chatbot/plan.mjs';
import { verifyChatbotReachability } from '../../assistant/chatbot/reachability.mjs';
import {
  createChatbotEnv,
  createClock,
  createD1,
  startChatbotServer,
  startTurnstileStub
} from '../../assistant/chatbot/harness.mjs';
import { FENCE, SITE_ORIGIN, SITE_PROFILE, TODAY, ownerDecision } from './support.mjs';

// The lifecycle proof is a real process run, so give it room on a cold machine.
test('the chatbot runs the shared WS4/WS5 lifecycle and is reachable', { timeout: 180000 }, async () => {
  const preview = runPreviewLifecycle({});
  const evidence = preview.evidence;

  assert.deepEqual([...preview.patched], [...PREVIEW_PATCH_FILES]);
  assert.equal(existsSync(preview.root), false, 'the disposable preview tree is removed');

  assert.equal(evidence.ok, true, JSON.stringify(evidence.error ?? evidence.reachability?.problems ?? []));
  assert.equal(evidence.catalogue.installed, true);
  assert.equal(evidence.lifecycle.phase, 'live');
  assert.equal(evidence.lifecycle.verified, true);

  // The approved mutation plan is the chatbot's own, not the WS10 fixture's.
  const operations = new Map(evidence.lifecycle.planPreview.map(step => [step.resourceKey, step.operationId]));
  assert.deepEqual([...operations.keys()].sort(),
    ['database', 'index', 'schema', 'settings', 'widget', 'worker']);
  assert.equal(operations.get('index'), 'cloudflare.aisearch.instance.create');
  assert.equal(operations.get('settings'), 'cloudflare.chatbot.settings.create');
  assert.equal(operations.get('worker'), 'cloudflare.workers.script.upload');
  assert.equal(evidence.lifecycle.providerWrites.length, 6);

  // The plan carries the selected scope and the effective settings.
  assert.equal(evidence.plan.option, 'grounded_chat_worker');
  assert.equal(evidence.plan.monthlyQuestions, 1000);
  assert.equal(evidence.plan.settings.model, '@cf/openai/gpt-oss-120b');
  assert.deepEqual(evidence.plan.settings.routes, ['/chat', '/widget.js', '/chatbot/healthz', '/chatbot/provenance']);
  assert.equal(evidence.plan.settings.retentionDays, 7);
  assert.equal(evidence.plan.settings.limits.monthlyQuestions, 1000);
  assert.equal(evidence.plan.workerVars.MONTHLY_QUESTION_LIMIT, '1000');
  const indexStep = evidence.lifecycle.planPreview.find(step => step.resourceKey === 'index');
  assert.equal(evidence.plan.workerVars.AI_SEARCH_INSTANCE, indexStep.providerName);
  assert.match(evidence.plan.workerVars.CHATBOT_SOURCE_SHA256, /^[a-f0-9]{64}$/);
  assert.equal(evidence.plan.manualSteps.length, 3);
  assert.equal(evidence.planReport.runnable, true);
  assert.equal(evidence.planReport.checks.filter(check => !check.ok).length, 0);

  // All three owner-selectable scopes produce operations the installed registry
  // accepts, and Turnstile follows the scope rather than being assumed on.
  const matrix = new Map(evidence.scopeMatrix.map(entry => [entry.option, entry]));
  assert.deepEqual([...matrix.keys()].sort(),
    ['grounded_chat_worker', 'managed_chat_endpoint', 'search_widget']);
  for (const entry of matrix.values()) {
    const issues = entry.operations.flatMap(operation => operation.issues);
    assert.equal(entry.operationsOk, true, entry.option + ':' + JSON.stringify(issues));
  }
  assert.deepEqual(matrix.get('search_widget').resources, ['index', 'settings']);
  assert.deepEqual(matrix.get('managed_chat_endpoint').resources, ['index', 'settings']);
  assert.equal(matrix.get('search_widget').turnstile, false);
  assert.equal(matrix.get('managed_chat_endpoint').turnstile, false);
  assert.equal(matrix.get('grounded_chat_worker').turnstile, true);
  assert.equal(matrix.get('grounded_chat_worker').operations.length, 6);
  assert.equal(matrix.get('grounded_chat_worker').generates, true);
  assert.equal(matrix.get('search_widget').generates, false);

  // The catalogue being installed does not remove the owner-decision gate.
  assert.equal(evidence.adapterWithoutDecision, 'scope_decision_required');

  // Reachability: the configured Worker answers on the approved paths and
  // reports the approved plan digest.
  assert.equal(evidence.reachability.ok, true, evidence.reachability.problems.join(','));
  assert.equal(evidence.reachability.planDigest, evidence.plan.planDigest);
  const reachable = new Set(evidence.reachability.checks.filter(check => check.ok).map(check => check.id));
  for (const id of ['health_route', 'provenance_route', 'provenance_plan_digest', 'provenance_settings', 'widget_route', 'chat_route', 'chat_citations_same_site']) {
    assert.ok(reachable.has(id), id);
  }
});

test('reachability refuses a deployment that reports another plan', async () => {
  const pin = chatbotBuildPin();
  const plan = chatbotPlan({
    site: SITE_PROFILE,
    fence: FENCE,
    decision: ownerDecision(),
    today: TODAY,
    sourceSha256: pin.sourceSha256,
    schemaSha256: pin.schemaSha256
  });
  const clock = createClock();
  const db = createD1();
  const { env } = createChatbotEnv({
    db,
    planDigest: 'd'.repeat(64),
    model: plan.settings.model,
    chunks: [{ text: 'Willow opens at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
    answer: 'Willow opens at 9am.'
  });
  const turnstile = await startTurnstileStub({});
  const server = await startChatbotServer({ env, fetchFn: turnstile.fetchFn, now: clock.now });
  try {
    const report = await verifyChatbotReachability({
      plan,
      base: server.base,
      origin: SITE_ORIGIN,
      token: 'good-token'
    });
    assert.equal(report.ok, false);
    assert.ok(report.problems.includes('provenance_plan_digest'));
  } finally {
    await server.close();
    await turnstile.close();
  }
});
