import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOPE_OPTIONS,
  SCOPE_OPTION_IDS,
  assertOwnerScopeDecision,
  assertWithinOwnerCeiling,
  createOwnerScopeDecision,
  estimateMonthlyCost,
  formatScopeOptions,
  getScopeOption,
  recommendedScopeOption
} from '../../assistant/chatbot/scope.mjs';
import { TODAY, ownerDecision } from './support.mjs';

test('three scopes are offered, exactly one is recommended, and none is a default', () => {
  assert.deepEqual([...SCOPE_OPTION_IDS], ['search_widget', 'grounded_chat_worker', 'managed_chat_endpoint']);
  assert.equal(SCOPE_OPTION_IDS.filter(id => SCOPE_OPTIONS[id].recommended).length, 1);
  assert.equal(recommendedScopeOption().id, 'grounded_chat_worker');
  assert.throws(() => getScopeOption(), error => error.code === 'scope_option_unknown');
  assert.throws(() => getScopeOption('anything'), error => error.code === 'scope_option_unknown');
});

test('each scope states its front door, abuse controls and what it does not claim', () => {
  for (const id of SCOPE_OPTION_IDS) {
    const option = SCOPE_OPTIONS[id];
    assert.ok(option.embed.frontDoor.length > 0);
    assert.equal(option.embed.apiTokenInBrowser, false);
    assert.ok(option.embed.abuseControls.length > 0);
    assert.ok(option.notClaimed.length > 0);
    assert.ok(option.limits.maxQuestionsPerMonth > 0);
    assert.ok(option.resources.includes('settings'), 'every option records its effective settings');
  }
  const worker = SCOPE_OPTIONS.grounded_chat_worker;
  assert.equal(worker.embed.turnstile, true);
  assert.equal(worker.embed.corsAllowlistRequired, true);
  assert.deepEqual(worker.embed.publicAiSearchEndpoints, []);
  assert.ok(worker.embed.abuseControls.includes('daily_neuron_budget'));

  // The two public-endpoint scopes must say plainly that the endpoint is open.
  for (const id of ['search_widget', 'managed_chat_endpoint']) {
    assert.ok(SCOPE_OPTIONS[id].embed.publicAiSearchEndpoints.length > 0);
    assert.ok(SCOPE_OPTIONS[id].notClaimed.some(text => /unauthenticated|access control/i.test(text)));
  }
  assert.ok(SCOPE_OPTIONS.managed_chat_endpoint.acknowledgements.includes('public-endpoint-unauthenticated'));
  assert.ok(SCOPE_OPTIONS.managed_chat_endpoint.notClaimed.some(text => /Cloudflare processes each question/i.test(text)));
});

test('an owner decision needs an option, an owner, a date, a monthly cap and every acknowledgement', () => {
  const base = {
    option: 'grounded_chat_worker',
    selectedBy: 'owner@willow.example',
    selectedAt: TODAY,
    monthlyQuestions: 1000,
    acknowledgements: getScopeOption('grounded_chat_worker').acknowledgements
  };
  assert.throws(() => createOwnerScopeDecision({ ...base, option: undefined }),
    error => error.code === 'scope_option_unknown');
  assert.throws(() => createOwnerScopeDecision({ ...base, selectedBy: '' }),
    error => error.code === 'scope_decision_owner_required');
  assert.throws(() => createOwnerScopeDecision({ ...base, selectedAt: '9/12/2026' }),
    error => error.code === 'scope_decision_date_invalid');
  assert.throws(() => createOwnerScopeDecision({ ...base, acknowledgements: ['public-content-reviewed'] }),
    error => error.code === 'scope_decision_acknowledgement_missing');
  assert.throws(() => createOwnerScopeDecision({ ...base, acknowledgements: [...base.acknowledgements, 'extra'] }),
    error => error.code === 'scope_decision_acknowledgement_unknown');
  assert.throws(() => createOwnerScopeDecision({ ...base, monthlyCeilingUsd: -1 }),
    error => error.code === 'scope_decision_ceiling_invalid');
  assert.throws(() => createOwnerScopeDecision({ ...base, monthlyQuestions: undefined }),
    error => error.code === 'scope_decision_monthly_questions_invalid');
  assert.throws(() => createOwnerScopeDecision({ ...base, monthlyQuestions: 5001 }),
    error => error.code === 'scope_decision_monthly_questions_invalid');
  assert.throws(() => createOwnerScopeDecision({ ...base, monthlyQuestions: 0 }),
    error => error.code === 'scope_decision_monthly_questions_invalid');
  // The provider record must still be current on the day the owner selects.
  assert.throws(() => createOwnerScopeDecision({ ...base, selectedAt: '2027-12-31' }),
    error => error.code === 'provider_evidence_unverified');

  const decision = createOwnerScopeDecision(base);
  assert.match(decision.digest, /^[a-f0-9]{64}$/);
  assert.equal(decision.option, 'grounded_chat_worker');
  assert.equal(decision.monthlyQuestions, 1000);
  assert.equal(decision.kind, 'launch-and-own-chatbot-scope-decision');
});

test('a decision is bound to its option, its digest and a freshness window', () => {
  const decision = ownerDecision();
  assert.equal(assertOwnerScopeDecision(decision, { option: 'grounded_chat_worker', today: TODAY }), decision);
  assert.throws(() => assertOwnerScopeDecision(decision, { option: 'search_widget', today: TODAY }),
    error => error.code === 'scope_decision_option_mismatch');
  assert.throws(() => assertOwnerScopeDecision({ ...decision, option: 'search_widget' }, { today: TODAY }),
    error => error.code === 'scope_decision_tampered');
  assert.throws(() => assertOwnerScopeDecision({ ...decision, scopeDigest: 'f'.repeat(64) }, { today: TODAY }),
    error => error.code === 'scope_decision_tampered');
  assert.throws(() => assertOwnerScopeDecision(decision, { today: '2028-12-09' }),
    error => error.code === 'scope_decision_stale');
  assert.throws(() => assertOwnerScopeDecision(null), error => error.code === 'scope_decision_required');
});

test('the monthly estimate uses the recorded allowances and rates exactly', () => {
  const search = estimateMonthlyCost({ option: 'search_widget', questionsPerMonth: 1000 });
  assert.equal(search.totalUsd, 0);
  assert.equal(search.model, null);

  const worker = estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: 1000 });
  // 1000 queries are included; 1000 * (1800 + 120) input tokens at $0.35/M
  // and 1000 * 200 output tokens at $0.75/M.
  const expectedInput = (1000 * 1920) / 1e6 * 0.35;
  const expectedOutput = (1000 * 200) / 1e6 * 0.75;
  assert.ok(Math.abs(worker.totalUsd - (expectedInput + expectedOutput)) < 0.0002,
    'expected ' + (expectedInput + expectedOutput) + ', got ' + worker.totalUsd);
  assert.equal(worker.model, '@cf/openai/gpt-oss-120b');

  const overIncluded = estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: 2000 });
  assert.ok(overIncluded.lines.some(line => line.label === 'AI Search semantic queries' && line.quantity === 1000));
  assert.ok(overIncluded.totalUsd > worker.totalUsd);

  const cheap = estimateMonthlyCost({
    option: 'grounded_chat_worker', questionsPerMonth: 1000, model: '@cf/google/gemma-4-26b-a4b-it'
  });
  assert.ok(cheap.totalUsd < worker.totalUsd);
});

test('the estimate refuses an out-of-scope model, an unverified volume and a breached ceiling', () => {
  assert.throws(() => estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: 5001 }),
    error => error.code === 'cost_scope_cap_exceeded');
  assert.throws(() => estimateMonthlyCost({ option: 'search_widget', questionsPerMonth: 10, model: '@cf/openai/gpt-oss-120b' }),
    error => error.code === 'cost_model_not_in_scope');
  assert.throws(() => estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: -1 }),
    error => error.code === 'cost_input_invalid');
  assert.throws(() => estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: 10, model: '@cf/nope' }),
    error => error.code === 'cost_model_unknown');

  const estimate = estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: 1000 });
  assert.equal(assertWithinOwnerCeiling(estimate, { monthlyCeilingUsd: 5 }), estimate);
  assert.throws(() => assertWithinOwnerCeiling(estimate, { monthlyCeilingUsd: 0.1 }),
    error => error.code === 'cost_ceiling_exceeded');
});

test('the option list renders as deterministic plain text', () => {
  const text = formatScopeOptions();
  assert.match(text, /grounded_chat_worker/);
  assert.match(text, /recommended/);
  assert.match(text, /Owner acknowledgements/);
});
