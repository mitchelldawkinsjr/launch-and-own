// WS11 end-to-end demonstration.
//
//   node assistant/chatbot/demo.mjs
//
// Sections
//   1. Provider verification (dated, source-linked) and the limits it proves.
//   2. The three owner-selectable scopes, the required owner decision, and cost.
//   3. The reviewed WS2 catalogue revision and exactly what the wiring stream adds.
//   4. Runtime isolation from the private assistant.
//   5. The customer Worker over real HTTP: grounding, refusals, abuse controls,
//      budget, retention and provenance.
//   6. The shared WS4/WS5 lifecycle the adapter binds to (WS10 fixture, same
//      manager), so the phase order is visible.
//
// Every failure prints its code and makes the process exit non-zero.

import { fixtureHarness, provisionFixture, providerWrites } from '../../tests/ws10-catalog/support.mjs';
import {
  CHATBOT_COST_POLICY,
  CHATBOT_SERVICE,
  CHATBOT_SITE_RULES,
  CHATBOT_SCOPE_ADDITIONS,
  WIRING_PATCH,
  assertCatalogueRevision,
  assertInstalled,
  installationStatus,
  validateCatalogueRevision
} from './catalogue-revision.mjs';
import {
  CHATBOT_EXTENSION_INPUT,
  chatbotDescriptor,
  createChatbotAdapter,
  describeChatbotPlan
} from './adapter.mjs';
import { chatbotBuildPin } from './build.mjs';
import { assertChatbotRuntimeIsolation, inspectChatbotRuntime } from './isolation.mjs';
import { REFUSAL_ANSWER } from './prompt.mjs';
import {
  GOOD_TOKEN,
  OTHER_ORIGIN,
  SITE_KEY,
  SITE_ORIGIN,
  TURNSTILE_SECRET,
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

const results = [];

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

// --------------------------------------------------------------------------
heading('1. Provider verification');
// --------------------------------------------------------------------------
const evidence = verifyProviderEvidence();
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
heading('2. Owner scope selection and cost');
// --------------------------------------------------------------------------
line(formatScopeOptions().split('\n').slice(0, 6).join('\n'));
const option = getScopeOption('grounded_chat_worker');
line('Owner must acknowledge: ' + option.acknowledgements.join(', '));
expectRefusal('a scope decision without acknowledgements is refused', () => createOwnerScopeDecision({
  option: 'grounded_chat_worker', selectedBy: 'owner@willow.example', selectedAt: '2026-12-09'
}), 'scope_decision_acknowledgement_missing');
expectRefusal('there is no default scope', () => createOwnerScopeDecision({
  selectedBy: 'owner@willow.example', selectedAt: '2026-12-09', acknowledgements: []
}), 'scope_option_unknown');

const decision = createOwnerScopeDecision({
  option: 'grounded_chat_worker',
  selectedBy: 'owner@willow.example',
  selectedAt: '2026-12-09',
  acknowledgements: option.acknowledgements,
  monthlyCeilingUsd: 5
});
check('owner decision is digest-bound', decision.digest.length === 64, decision.digest.slice(0, 12));
check('decision names the selected option', decision.option === 'grounded_chat_worker');
expectRefusal('a decision for another option is refused', () => assertOwnerScopeDecision(decision, {
  option: 'managed_chat_endpoint'
}), 'scope_decision_option_mismatch');
const tampered = { ...decision, option: 'search_widget' };
expectRefusal('a tampered decision is refused', () => assertOwnerScopeDecision(tampered), 'scope_decision_tampered');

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
heading('3. Reviewed catalogue revision');
// --------------------------------------------------------------------------
const revision = validateCatalogueRevision();
check('the revision is conformant', revision.ok,
  revision.problems.map(problem => problem.code).join(',') || revision.serviceDigest.slice(0, 12));
assertCatalogueRevision();
line('');
line('service ' + CHATBOT_SERVICE.id + '  resources: ' + CHATBOT_SERVICE.resources.map(r => r.key).join(', '));
line('manual steps: ' + CHATBOT_SERVICE.requires.filter(r => r.kind === 'manual').map(r => r.id).join(', '));
line('site rules: requiresHostname=' + CHATBOT_SITE_RULES.requiresHostname +
  ' writesFiles=' + CHATBOT_SITE_RULES.writesFiles + ' externalSetup=' + CHATBOT_SITE_RULES.externalSetup);
line('scopes: ' + Object.keys(CHATBOT_SCOPE_ADDITIONS).join(', '));
line('cost policy: ' + CHATBOT_COST_POLICY.products.join(', ') + ' review=' + CHATBOT_COST_POLICY.review);
line('');
const status = installationStatus();
check('the shared catalogue is not installed yet', status.installed === false);
line('Wiring stream adds:');
for (const patch of WIRING_PATCH) line('  ' + patch.file + ' — ' + patch.what);
expectRefusal('the adapter refuses before the revision is installed', () => chatbotDescriptor(),
  'catalogue_revision_not_installed');
expectRefusal('no chatbot manifest exists without the catalogue entry', () => assertInstalled(),
  'catalogue_revision_not_installed');
line('');
line('Adapter build pin source=' + chatbotBuildPin().sourceSha256.slice(0, 12) +
  ' schema=' + chatbotBuildPin().schemaSha256.slice(0, 12) +
  ' bindings=' + chatbotBuildPin().bindingsDigest.slice(0, 12));
check('the descriptor declares no executable fields',
  !/fetch|endpoint|token|provider/i.test(Object.keys(CHATBOT_EXTENSION_INPUT).join(' ')));

const planCard = describeChatbotPlan({ option: 'grounded_chat_worker', questionsPerMonth: 1000 });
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
  answer: 'Willow Studio opens at 9am on weekdays and closes at 5pm.'
}, async ({ server, db, calls, clock }) => {
  const health = await server.request('/healthz');
  check('GET /healthz is 200', health.status === 200, health.text.slice(0, 12));

  const provenance = await server.request('/provenance');
  check('GET /provenance is public and configured', provenance.status === 200 && provenance.json.configured === true);
  check('provenance carries no secret', !JSON.stringify(provenance.json).includes(TURNSTILE_SECRET) &&
    !JSON.stringify(provenance.json).includes(SITE_KEY));

  const widget = await server.request('/widget.js');
  check('GET /widget.js serves the embed script', widget.status === 200 &&
    widget.headers.get('content-type').startsWith('text/javascript') && widget.text.includes('data-lo-chatbot'));
  check('the widget exposes the public site key, never the secret',
    widget.text.includes(SITE_KEY) && !widget.text.includes(TURNSTILE_SECRET));

  const answer = await server.chat('When do you open?');
  check('a grounded question is answered', answer.status === 200 && answer.json.grounded === true,
    String(answer.status));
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

  const tooLong = await server.chat('x'.repeat(4000));
  check('an oversized body is refused', tooLong.status === 413 && tooLong.json.error === 'payload_too_large');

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

  const generateBefore = calls.generate.length;
  clock.advance(8 * 86_400_000);
  const purge = await server.chat('When do you open?');
  check('a request after the retention window purges old transcripts',
    purge.status === 200 && count(db, 'SELECT COUNT(*) AS n FROM chatbot_transcripts') === 1,
    'generateBefore=' + generateBefore);
});

await withServer({ chunks: [], answer: 'This must never be generated.' }, async ({ server, calls, db }) => {
  const ungrounded = await server.chat('Do you sell bicycles?');
  check('no grounding produces the fixed refusal', ungrounded.status === 200 &&
    ungrounded.json.grounded === false && ungrounded.json.answer === REFUSAL_ANSWER);
  check('no grounding spends no Neuron', calls.generate.length === 0);
  check('the refusal is stored as an ungrounded transcript',
    count(db, 'SELECT COUNT(*) AS n FROM chatbot_transcripts WHERE grounded = 0') === 1);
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
  overrides: { DAILY_QUESTION_LIMIT: '1' }
}, async ({ server }) => {
  const first = await server.chat('one');
  const second = await server.chat('two');
  check('the daily question cap stops the second request',
    first.status === 200 && second.status === 429 && second.json.error === 'daily_limit_reached');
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
  chunks: [{ text: 'We open at 9am.', score: 0.9, url: 'https://attacker.example/notes' }],
  answer: 'We open at 9am.'
}, async ({ server }) => {
  const offsite = await server.chat('one');
  check('an off-site citation is dropped', offsite.status === 200 && offsite.json.citations.length === 0);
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

// --------------------------------------------------------------------------
heading('6. Shared lifecycle the adapter binds to');
// --------------------------------------------------------------------------
const harness = fixtureHarness();
const provisioned = await provisionFixture(harness, {});
const lifecycleState = provisioned.verified?.checkpoint?.phase ?? null;
const writes = providerWrites(harness.lifecycle).length;
line('One WS5 manager, one WS4 engine, one store — the same objects the chatbot adapter receives.');
line('fixture phases: begin -> review -> owner decision -> authorize -> apply -> verify');
line('provider writes: ' + writes + '  final lifecycle: ' + lifecycleState);
check('the shared lifecycle reaches live for a reviewed extension',
  provisioned.verified?.verified === true && lifecycleState === 'live', String(lifecycleState));
line('The chatbot adapter exposes the identical phase surface: ' +
  ['begin', 'review', 'recordOwnerDecision', 'authorize', 'apply', 'verify'].join(' -> '));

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
line('Worker, database or Turnstile widget was created and no page was crawled.');
if (process.argv.includes('--evidence')) {
  line('');
  line(renderProviderEvidence());
}
