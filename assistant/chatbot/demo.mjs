// WS11 end-to-end demonstration.
//
//   node assistant/chatbot/demo.mjs
//
// Sections
//   1. Provider verification (dated, source-linked) and the limits it proves.
//   2. The three owner-selectable scopes, the required decision, cap and cost.
//   3. The reviewed catalogue revision, the canonical plan and what it carries.
//   4. Runtime isolation from the private assistant.
//   5. The customer Worker over real HTTP: decoding, grounding, source
//      allowlist, abuse controls, monthly cap, retention and expiry, provenance.
//   6. The real WS4/WS5 lifecycle over the preview-installed catalogue: the
//      chatbot manifest, its approved mutation plan and a reachability probe.
//
// Every failure prints its code and makes the process exit non-zero.

import { describeChatbotPlan } from './adapter.mjs';
import { chatbotBuildPin } from './build.mjs';
import {
  CHATBOT_COST_POLICY,
  CHATBOT_MANUAL_STEPS,
  CHATBOT_PRIVACY_POLICY,
  CHATBOT_SERVICE,
  WIRING_PATCH,
  assertCatalogueRevision,
  installationStatus,
  validateCatalogueRevision
} from './catalogue-revision.mjs';
import { assertChatbotRuntimeIsolation, inspectChatbotRuntime } from './isolation.mjs';
import { chatbotPlan, verifyChatbotPlan } from './plan.mjs';
import { REFUSAL_ANSWER } from './prompt.mjs';
import { runPreviewLifecycle } from './preview-catalogue.mjs';
import {
  GOOD_TOKEN,
  OTHER_ORIGIN,
  PLAN_DIGEST,
  SITE_KEY,
  SITE_ORIGIN,
  TURNSTILE_SECRET,
  chatCompletionsAnswer,
  createChatbotEnv,
  createClock,
  createD1,
  startChatbotServer,
  startTurnstileStub
} from './harness.mjs';
import { PROVIDER_EVIDENCE, renderProviderEvidence, verifyProviderEvidence } from './provider-evidence.mjs';
import {
  SCOPE_OPTION_IDS,
  assertOwnerScopeDecision,
  createOwnerScopeDecision,
  estimateMonthlyCost,
  formatScopeOptions,
  getScopeOption
} from './scope.mjs';
import { scheduled } from './worker.mjs';

const results = [];
const FENCE = Object.freeze({
  owner: Object.freeze({ provider: 'github', id: 4242, login: 'willow-owner' }),
  account: Object.freeze({ provider: 'cloudflare', accountId: 'a'.repeat(32) }),
  site: Object.freeze({ id: 'site-willow', slug: 'willow-studio' })
});
const SITE = Object.freeze({ siteId: 'site-willow', hostnames: Object.freeze(['willow.example']), productionBranch: 'main' });
const TODAY = '2026-12-09';

function heading(text) {
  process.stdout.write('\n' + text + '\n' + '─'.repeat(text.length) + '\n');
}

function line(text = '') {
  process.stdout.write(text + '\n');
}

function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  line((condition ? '  PASS ' : '  FAIL ') + name + (detail ? '  [' + detail + ']' : ''));
}

function expectRefusal(name, fn, code) {
  try {
    fn();
    results.push({ name, ok: false, detail: 'expected ' + code });
    line('  FAIL ' + name + '  [expected ' + code + ', nothing was thrown]');
  } catch (error) {
    const ok = error?.code === code;
    results.push({ name, ok, detail: error?.code ?? String(error?.message) });
    line((ok ? '  PASS ' : '  FAIL ') + name + '  [' + (error?.code ?? error?.message) + ']');
  }
}

async function expectAsyncRefusal(name, fn, code) {
  try {
    await fn();
    results.push({ name, ok: false, detail: 'expected ' + code });
    line('  FAIL ' + name + '  [expected ' + code + ', nothing was thrown]');
  } catch (error) {
    const ok = error?.code === code;
    results.push({ name, ok, detail: error?.code ?? String(error?.message) });
    line((ok ? '  PASS ' : '  FAIL ') + name + '  [' + (error?.code ?? error?.message) + ']');
  }
}

async function withServer(options, fn) {
  const clock = createClock();
  const db = createD1();
  const { env, calls } = createChatbotEnv({ db, ...options });
  const turnstile = await startTurnstileStub(options.turnstile ?? {});
  const server = await startChatbotServer({ env, fetchFn: turnstile.fetchFn, now: clock.now });
  try {
    return await fn({ server, db, env, calls, clock, turnstile });
  } finally {
    await server.close();
    await turnstile.close();
  }
}

function count(db, sql) {
  return db.raw.prepare(sql).get().n;
}

function decision(overrides = {}) {
  return createOwnerScopeDecision({
    option: 'grounded_chat_worker',
    selectedBy: 'owner@willow.example',
    selectedAt: TODAY,
    acknowledgements: getScopeOption('grounded_chat_worker').acknowledgements,
    monthlyQuestions: 1000,
    monthlyCeilingUsd: 5,
    ...overrides
  });
}

// --------------------------------------------------------------------------
heading('1. Provider verification');
// --------------------------------------------------------------------------
const evidence = verifyProviderEvidence({ today: TODAY });
check('provider evidence verified on ' + PROVIDER_EVIDENCE.checkedAt, evidence.ok,
  evidence.problems.map(problem => problem.code).join(',') || evidence.digest.slice(0, 12));
const stale = verifyProviderEvidence({ today: '2027-12-31' });
check('stale evidence is refused', !stale.ok && stale.problems.some(p => p.code === 'evidence_stale'),
  stale.problems.map(p => p.code).join(','));

const search = PROVIDER_EVIDENCE.products['cloudflare.ai_search'];
const workersAi = PROVIDER_EVIDENCE.products['cloudflare.workers_ai'];
line('');
line('AI Search  status=' + search.status + '  plans=all  billing since ' + search.billingStartedOn);
line('  instances  Free ' + search.limits.instancesPerAccountFree + ' / Paid ' + search.limits.instancesPerAccountPaidDefault);
line('  pages/day  Free ' + search.limits.pagesCrawledPerDayFree + ' / Paid unlimited');
line('  included   5M ingestion tokens, 10 GB-month, 1,000 semantic + 1,000 full-text queries per month');
line('  public     ' + search.embed.publicEndpoints.join(', ') + ' — unauthenticated; CORS is not access control');
line('Workers AI  ' + workersAi.limits.freeNeuronsPerDay + ' Neurons/day free, then $' +
  workersAi.limits.paidUsdPerThousandNeurons + '/1,000; text generation ' +
  workersAi.limits.textGenerationRequestsPerMinute + '/min');
line('');
line('Sources: ' + Object.values(PROVIDER_EVIDENCE.products)
  .reduce((sum, product) => sum + product.sources.length, 0) + ' provider pages (see --evidence)');

// --------------------------------------------------------------------------
heading('2. Owner scope selection, monthly cap and cost');
// --------------------------------------------------------------------------
line(formatScopeOptions().split('\n').slice(0, 6).join('\n'));
const option = getScopeOption('grounded_chat_worker');
line('Owner must acknowledge: ' + option.acknowledgements.join(', '));
expectRefusal('a scope decision without acknowledgements is refused', () => createOwnerScopeDecision({
  option: 'grounded_chat_worker', selectedBy: 'owner@willow.example', selectedAt: TODAY, monthlyQuestions: 1000
}), 'scope_decision_acknowledgement_missing');
expectRefusal('there is no default scope', () => createOwnerScopeDecision({
  selectedBy: 'owner@willow.example', selectedAt: TODAY, acknowledgements: [], monthlyQuestions: 1000
}), 'scope_option_unknown');
expectRefusal('a decision without a monthly cap is refused', () => createOwnerScopeDecision({
  option: 'grounded_chat_worker', selectedBy: 'owner@willow.example', selectedAt: TODAY,
  acknowledgements: option.acknowledgements
}), 'scope_decision_monthly_questions_invalid');
expectRefusal('a cap above the scope limit is refused', () => decision({ monthlyQuestions: 5001 }),
  'scope_decision_monthly_questions_invalid');

const owner = decision();
check('owner decision is digest-bound', owner.digest.length === 64, owner.digest.slice(0, 12));
check('the decision records the monthly runtime cap', owner.monthlyQuestions === 1000);
check('decision names the selected option', owner.option === 'grounded_chat_worker');
expectRefusal('a decision for another option is refused', () => assertOwnerScopeDecision(owner, {
  option: 'managed_chat_endpoint', today: TODAY
}), 'scope_decision_option_mismatch');
const tampered = { ...owner, option: 'search_widget' };
expectRefusal('a tampered decision is refused', () => assertOwnerScopeDecision(tampered, { today: TODAY }),
  'scope_decision_tampered');
expectRefusal('a stale decision is refused', () => assertOwnerScopeDecision(owner, { today: '2028-12-09' }),
  'scope_decision_stale');

line('');
line('Monthly estimate at 1,000 questions (AI Search included allowances applied):');
for (const id of SCOPE_OPTION_IDS) {
  const estimate = estimateMonthlyCost({ option: id, questionsPerMonth: 1000 });
  line('  ' + id.padEnd(22) + '$' + estimate.totalUsd.toFixed(4) +
    (estimate.model ? '   model ' + estimate.model : '   no generation'));
}
const cap = (() => {
  try { return estimateMonthlyCost({ option: 'grounded_chat_worker', questionsPerMonth: 99999 }); } catch (error) { return error.code; }
})();
check('a volume above the scope cap is refused', cap === 'cost_scope_cap_exceeded', String(cap));

// --------------------------------------------------------------------------
heading('3. Reviewed catalogue revision and the canonical plan');
// --------------------------------------------------------------------------
const revision = validateCatalogueRevision();
check('the revision is conformant', revision.ok,
  revision.problems.map(problem => problem.code).join(',') || revision.serviceDigest.slice(0, 12));
assertCatalogueRevision();
line('');
line('service ' + CHATBOT_SERVICE.id + '  resources: ' + CHATBOT_SERVICE.resources.map(r => r.key).join(', '));
line('manual steps: ' + CHATBOT_MANUAL_STEPS.map(step => step.id).join(', '));
line('cost policy: ' + CHATBOT_COST_POLICY.products.join(', ') + ' review=' + CHATBOT_COST_POLICY.review);
line('privacy policy: ' + CHATBOT_PRIVACY_POLICY.classification + ' ' +
  CHATBOT_PRIVACY_POLICY.retentionDays.join('-') + ' days, ' + CHATBOT_PRIVACY_POLICY.deletionPlans.join('/'));
line('');
const status = installationStatus();
check('the shared catalogue is not installed in the working tree', status.installed === false);
line('Wiring stream adds:');
for (const patch of WIRING_PATCH) line('  ' + patch.file + ' — ' + patch.what);

const pin = chatbotBuildPin();
const plan = chatbotPlan({
  site: SITE,
  fence: FENCE,
  decision: owner,
  today: TODAY,
  sourceSha256: pin.sourceSha256,
  schemaSha256: pin.schemaSha256
});
check('the plan carries the scope and every effective setting', plan.settings.scope === 'grounded_chat_worker' &&
  plan.settings.model === '@cf/openai/gpt-oss-120b' &&
  plan.settings.routes.join(',') === '/chat,/widget.js,/chatbot/healthz,/chatbot/provenance' &&
  plan.settings.publicEndpoints.length === 0 &&
  plan.settings.retentionDays === 7 &&
  plan.settings.limits.monthlyQuestions === 1000);
check('the plan lists the reviewed operations with typed params',
  plan.operations.length === 6 && plan.operations.every(entry => entry.resourceKey) &&
  plan.operations.find(entry => entry.resourceKey === 'settings')?.params.monthlyQuestions === 1000);
check('the plan names the explicit owner steps',
  plan.manualSteps.length === CHATBOT_MANUAL_STEPS.length &&
  plan.manualSteps.every(step => step.acknowledged === true));
check('the plan carries the provider-evidence date and the monthly ceiling',
  plan.evidence.evaluatedAt === TODAY && plan.estimate.totalUsd <= owner.monthlyCeilingUsd);
line('');
line('plan digest ' + plan.planDigest.slice(0, 12) + '  monthly cap ' + plan.settings.limits.monthlyQuestions +
  '  retention ' + plan.settings.retentionDays + 'd  model ' + plan.settings.model);
line('operations:');
for (const entry of plan.operations) {
  line('  ' + entry.resourceKey.padEnd(9) + ' ' + (entry.operationId ?? '(proposed, installed by wiring)'));
}
line('worker vars (secrets omitted): ' + Object.keys(plan.workerVars).length + ' keys');
const proposedReport = verifyChatbotPlan(plan, { today: TODAY, fence: FENCE });
check('the plan verifies against current evidence and the recorded ceiling', proposedReport.ok,
  proposedReport.problems.join(','));
check('it is not yet runnable because the registrations are proposed', proposedReport.runnable === false);

line('');
line('Adapter build pin source=' + pin.sourceSha256.slice(0, 12) +
  ' schema=' + pin.schemaSha256.slice(0, 12) +
  ' bindings=' + pin.bindingsDigest.slice(0, 12));
const planCard = describeChatbotPlan({ option: 'grounded_chat_worker', monthlyQuestions: 1000 });
line('plan card: ' + planCard.label + '  resources=' + planCard.resources.join(',') +
  '  catalogue=' + planCard.catalogue + '  availability=' + planCard.availability);

// --------------------------------------------------------------------------
heading('4. Runtime isolation from the private assistant');
// --------------------------------------------------------------------------
const isolation = inspectChatbotRuntime();
check('the public runtime imports only its own modules', isolation.ok,
  isolation.problems.map(problem => problem.code).join(',') || isolation.files.join(','));
assertChatbotRuntimeIsolation();
check('worker has no /status, /self-check or GitHub App code',
  !isolation.problems.some(p => p.code === 'forbidden_route'));

// --------------------------------------------------------------------------
heading('5. Customer Worker over real HTTP');
// --------------------------------------------------------------------------
await withServer({
  chunks: [
    { text: 'Willow Studio opens at 9am on weekdays and closes at 5pm.', score: 0.82, url: SITE_ORIGIN + '/hours' },
    { text: 'We are closed on public holidays.', score: 0.41, url: SITE_ORIGIN + '/holidays' }
  ],
  // GPT-OSS with `messages` answers in the Chat Completions shape.
  answer: chatCompletionsAnswer('Willow Studio opens at 9am on weekdays and closes at 5pm.')
}, async ({ server, db, calls, clock, env }) => {
  const health = await server.request('/chatbot/healthz');
  check('GET /chatbot/healthz is 200', health.status === 200, health.text.slice(0, 12));

  const provenance = await server.request('/chatbot/provenance');
  check('GET /chatbot/provenance is public and configured',
    provenance.status === 200 && provenance.json.configured === true);
  check('provenance reports the approved routes and plan digest',
    provenance.json.routes.includes('/chatbot/healthz') && provenance.json.planDigest === PLAN_DIGEST);
  check('provenance carries no secret', !JSON.stringify(provenance.json).includes(TURNSTILE_SECRET) &&
    !JSON.stringify(provenance.json).includes(SITE_KEY));

  const widget = await server.request('/widget.js');
  check('GET /widget.js serves the embed script', widget.status === 200 &&
    widget.headers.get('content-type').startsWith('text/javascript') && widget.text.includes('data-lo-chatbot'));
  check('the widget honours the hidden attribute', widget.text.includes('.lo-panel[hidden]{display:none!important}'));
  check('the widget reuses one Turnstile instance', widget.text.includes('if (widgetId !== null)'));
  check('the widget exposes the public site key, never the secret',
    widget.text.includes(SITE_KEY) && !widget.text.includes(TURNSTILE_SECRET));

  const answer = await server.chat('When do you open?');
  check('a Chat Completions answer is decoded, not treated as failure',
    answer.status === 200 && answer.json.grounded === true, String(answer.status));
  check('the answer is the model output', answer.json.answer === 'Willow Studio opens at 9am on weekdays and closes at 5pm.');
  check('citations are same-site only', answer.json.citations.length === 2 &&
    answer.json.citations.every(cite => new URL(cite.url).hostname === 'willow.example'));
  check('the model was called once', calls.generate.length === 1);
  check('the question was retrieved once', calls.search.length === 1);
  check('the transcript is stored with the retention window',
    count(db, 'SELECT COUNT(*) AS n FROM chatbot_transcripts') === 1 && answer.json.retentionDays === 7);

  const noOrigin = await server.chat('When do you open?', { origin: null });
  check('a request without an allowed origin is refused', noOrigin.status === 403 && noOrigin.json.error === 'origin_not_allowed');
  const otherOrigin = await server.chat('When do you open?', { origin: OTHER_ORIGIN });
  check('another site may not use the chat', otherOrigin.status === 403 && otherOrigin.json.error === 'origin_not_allowed');

  const noToken = await server.chat('When do you open?', { token: 'not-a-real-token' });
  check('an unverified Turnstile token is refused', noToken.status === 403 && noToken.json.error === 'turnstile_failed');

  const streamed = await server.chatStreamed('x'.repeat(5000));
  check('a chunked body without Content-Length is refused after the byte budget',
    streamed.status === 413 && streamed.json.error === 'payload_too_large' &&
    server.stats.bytesRead <= 4096, 'read=' + server.stats.bytesRead);

  const notJson = await server.chat('ignored', { raw: 'message=hi', headers: { 'content-type': 'text/plain' } });
  check('a non-JSON body is refused', notJson.status === 415 && notJson.json.error === 'unsupported_media_type');

  const missingToken = await server.chat('When do you open?', { raw: JSON.stringify({ message: 'hi' }) });
  check('a body without a Turnstile token is refused', missingToken.status === 422 && missingToken.json.error === 'invalid_request');

  const preflight = await server.request('/chat', {
    method: 'OPTIONS',
    headers: { origin: SITE_ORIGIN, 'access-control-request-method': 'POST' }
  });
  check('CORS preflight is answered for the site only',
    preflight.status === 204 && preflight.headers.get('access-control-allow-origin') === SITE_ORIGIN);

  clock.advance(8 * 86_400_000);
  const expiry = await scheduled(null, env, { now: clock.now });
  check('the scheduled job deletes transcripts outside the window without a new question',
    expiry.transcriptsDeleted === 1 && count(db, 'SELECT COUNT(*) AS n FROM chatbot_transcripts') === 0,
    'deleted=' + expiry.transcriptsDeleted);
});

await withServer({
  chunks: [],
  answer: 'This must never be generated.'
}, async ({ server, calls, db }) => {
  const ungrounded = await server.chat('Do you sell bicycles?');
  check('no grounding produces the fixed refusal', ungrounded.status === 200 &&
    ungrounded.json.grounded === false && ungrounded.json.answer === REFUSAL_ANSWER);
  check('no grounding spends no Neuron', calls.generate.length === 0);
  check('the refusal is stored as an ungrounded transcript',
    count(db, 'SELECT COUNT(*) AS n FROM chatbot_transcripts WHERE grounded = 0') === 1);
});

await withServer({
  chunks: [{ text: 'Willow opens at 9am.', score: 0.9, url: 'https://attacker.example/notes' }],
  answer: 'We open at 9am.'
}, async ({ server, calls }) => {
  const offsite = await server.chat('one');
  check('a foreign-only source is refused before inference',
    offsite.status === 200 && offsite.json.grounded === false &&
    offsite.json.answer === REFUSAL_ANSWER && calls.generate.length === 0);
});

await withServer({
  chunks: [{ text: 'Willow opens at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
  answer: 'Willow opens at 9am.',
  overrides: { MONTHLY_QUESTION_LIMIT: '1' }
}, async ({ server }) => {
  const first = await server.chat('one');
  const second = await server.chat('two');
  check('the monthly cap stops the second request even below the daily cap',
    first.status === 200 && second.status === 429 && second.json.error === 'monthly_limit_reached');
});

await withServer({
  chunks: [{ text: 'Willow opens at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
  answer: 'Willow opens at 9am.',
  overrides: { RETENTION_DAYS: '0' }
}, async ({ server, db }) => {
  const zero = await server.chat('one');
  check('zero-day retention writes no transcript at all',
    zero.status === 200 && zero.json.retentionDays === 0 &&
    count(db, 'SELECT COUNT(*) AS n FROM chatbot_transcripts') === 0);
});

await withServer({
  chunks: [{ text: 'We open at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
  overrides: { PER_MINUTE_LIMIT: '2' }
}, async ({ server }) => {
  await server.chat('one');
  await server.chat('two');
  const limited = await server.chat('three');
  check('the per-client rate limit stops the third request in a minute',
    limited.status === 429 && limited.json.error === 'rate_limited' && limited.headers.get('retry-after') === '60');
});

await withServer({
  chunks: [{ text: 'We open at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
  overrides: { DAILY_NEURON_BUDGET: '1' }
}, async ({ server, calls }) => {
  const budgeted = await server.chat('one');
  check('the Neuron budget is reserved before the model call',
    budgeted.status === 429 && budgeted.json.error === 'budget_exhausted' && calls.generate.length === 0);
});

await withServer({
  chunks: [{ text: 'We open at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
  turnstile: { unavailable: true }
}, async ({ server }) => {
  const unavailable = await server.chat('one');
  check('an unreachable Turnstile fails closed', unavailable.status === 503 && unavailable.json.error === 'turnstile_unavailable');
});

await withServer({
  chunks: [{ text: 'We open at 9am.', score: 0.9, url: SITE_ORIGIN + '/hours' }],
  overrides: { DB: null, TURNSTILE_SECRET: '' }
}, async ({ server }) => {
  const unconfigured = await server.chat('one', { token: GOOD_TOKEN });
  check('a missing binding is reported honestly', unconfigured.status === 503 &&
    unconfigured.json.error === 'chat_not_configured' &&
    unconfigured.json.reasons.includes('d1_binding'));
});

await expectAsyncRefusal('the scheduled job reports a missing database instead of swallowing it',
  () => scheduled(null, { RETENTION_DAYS: '7' }), 'd1_binding_missing');

// --------------------------------------------------------------------------
heading('6. Real WS4/WS5 lifecycle over the preview-installed catalogue');
// --------------------------------------------------------------------------
line('Preview-installing the reviewed registrations into a disposable copy of');
line('the repository, then running the shared engine and manager for the chatbot.');
const preview = runPreviewLifecycle({});
const life = preview.evidence;
line('');
line('patched files: ' + preview.patched.length + '  catalogue installed: ' +
  (life.catalogue?.installed === true));
line('lifecycle phase: ' + life.lifecycle?.phase + '  verified: ' + life.lifecycle?.verified);
line('approved mutation plan:');
for (const step of life.lifecycle?.planPreview ?? []) {
  line('  ' + step.resourceKey.padEnd(9) + ' ' + step.operationId);
}
line('provider writes: ' + (life.lifecycle?.providerWrites ?? []).length);
line('reachability: ' + (life.reachability?.problems?.length === 0 ? 'all approved routes answered' : life.reachability?.problems.join(',')));
check('the chatbot manifest runs the shared lifecycle to live',
  life.ok === true && life.lifecycle.phase === 'live' && life.lifecycle.verified === true);
check('the approved mutation plan carries every reviewed operation',
  (life.lifecycle.planPreview ?? []).length === 6 &&
  life.lifecycle.planPreview.some(step => step.operationId === 'cloudflare.chatbot.settings.create'));
check('the plan is runnable against the installed registrations',
  life.planReport?.ok === true && life.planReport?.runnable === true);
check('the deployed Worker reports the approved plan and answers a grounded question',
  life.reachability?.ok === true && life.reachability.planDigest === life.plan.planDigest);
line('owner-selectable scopes against the installed registry:');
for (const scope of life.scopeMatrix ?? []) {
  line('  ' + scope.option.padEnd(21) + ' turnstile=' + String(scope.turnstile).padEnd(5) +
    ' resources=' + scope.resources.join(',') + '  operations=' + (scope.operationsOk ? 'valid' : 'INVALID'));
}
check('every owner-selectable scope produces valid installed operations',
  (life.scopeMatrix ?? []).length === 3 && life.scopeMatrix.every(scope => scope.operationsOk));
check('Turnstile follows the scope instead of being assumed on',
  life.scopeMatrix?.find(scope => scope.option === 'grounded_chat_worker')?.turnstile === true &&
  life.scopeMatrix?.find(scope => scope.option === 'search_widget')?.turnstile === false &&
  life.scopeMatrix?.find(scope => scope.option === 'managed_chat_endpoint')?.turnstile === false);
check('the installed catalogue still refuses an adapter without an owner decision',
  life.adapterWithoutDecision === 'scope_decision_required');

// --------------------------------------------------------------------------
heading('Summary');
// --------------------------------------------------------------------------
const failed = results.filter(result => !result.ok);
line(results.length - failed.length + '/' + results.length + ' checks passed');
if (failed.length > 0) {
  for (const result of failed) line('  FAILED: ' + result.name + ' [' + result.detail + ']');
  process.exitCode = 1;
}
line('');
line('Availability: not_available. This demonstration is offline; no AI Search instance,');
line('Worker, database or Turnstile widget was created in a Cloudflare account and no page was crawled.');
line('The preview lifecycle runs the real WS4/WS5 modules over mock providers in a patched copy.');
if (process.argv.includes('--evidence')) {
  line('');
  line(renderProviderEvidence());
}
