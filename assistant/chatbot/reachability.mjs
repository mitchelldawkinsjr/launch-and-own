// Reachability proof for one configured chatbot deployment.
//
// A plan or a green mock suite is not a running chatbot. This module asks the
// deployed Worker itself, over HTTP, the four questions that decide whether the
// reviewed configuration is actually reachable:
//
//   1. the health route answers on the approved path;
//   2. `/chatbot/provenance` reports the approved plan digest, model, routes,
//      retention and monthly cap — and no secret;
//   3. the widget script is served from the same origin;
//   4. one grounded question returns an answer with same-site citations.
//
// It is used offline against the loopback harness and, unchanged, against a
// customer deployment by passing its `base` URL and the Turnstile test token.

import { CHATBOT_ROUTE_PATHS } from './limits.mjs';
import { expectedProvenance } from './plan.mjs';

const SECRET_FIELDS = ['TURNSTILE_SECRET', 'secret', 'token'];

function join(base, path) {
  return String(base).replace(/\/+$/, '') + path;
}

function sameList(a, b) {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

export async function verifyChatbotReachability({
  plan,
  base,
  fetchFn = fetch,
  origin,
  token,
  question = 'When are you open?',
  probeChat = true
} = {}) {
  if (!plan || !plan.planDigest) {
    const error = new Error('Reachability needs the approved plan it is verifying');
    error.code = 'reachability_plan_required';
    throw error;
  }
  if (typeof base !== 'string' || !/^https?:\/\//.test(base)) {
    const error = new Error('Reachability needs the deployment base URL');
    error.code = 'reachability_base_required';
    throw error;
  }
  const expected = expectedProvenance(plan);
  const checks = [];
  const add = (id, ok, detail = null) => checks.push(Object.freeze({ id, ok: Boolean(ok), detail }));

  const health = await fetchFn(join(base, CHATBOT_ROUTE_PATHS.health));
  const healthText = await health.text();
  add('health_route', health.status === 200 && healthText.trim() === 'ok',
    String(health.status));

  const provenanceResponse = await fetchFn(join(base, CHATBOT_ROUTE_PATHS.provenance));
  const provenance = await provenanceResponse.json().catch(() => null);
  add('provenance_route', provenanceResponse.status === 200 && provenance !== null,
    String(provenanceResponse.status));
  if (provenance) {
    const serialized = JSON.stringify(provenance);
    add('provenance_no_secret', !SECRET_FIELDS.some(field => serialized.includes(field)));
    add('provenance_configured', provenance.configured === true);
    add('provenance_not_overclaimed', provenance.verified === false);
    add('provenance_plan_digest', provenance.planDigest === expected.planDigest, provenance.planDigest);
    add('provenance_settings',
      provenance.scope === expected.scope &&
      provenance.model === expected.model &&
      provenance.retentionDays === expected.retentionDays &&
      provenance.transcriptStore === expected.transcriptStore &&
      provenance.monthlyQuestionLimit === expected.monthlyQuestionLimit &&
      provenance.sourceSha256 === expected.sourceSha256 &&
      sameList(provenance.routes, expected.routes));
  }

  const widget = await fetchFn(join(base, CHATBOT_ROUTE_PATHS.widget));
  const widgetText = await widget.text();
  add('widget_route',
    widget.status === 200 &&
    String(widget.headers.get('content-type') ?? '').startsWith('text/javascript') &&
    widgetText.includes('data-lo-chatbot'),
    String(widget.status));

  if (probeChat) {
    const chat = await fetchFn(join(base, CHATBOT_ROUTE_PATHS.chat), {
      method: 'POST',
      headers: { origin: origin ?? '', 'content-type': 'application/json' },
      body: JSON.stringify({ message: question, turnstileToken: token ?? '' })
    });
    const body = await chat.json().catch(() => null);
    add('chat_route', chat.status === 200 && body?.grounded === true && typeof body.answer === 'string',
      String(chat.status));
    add('chat_citations_same_site',
      Array.isArray(body?.citations) &&
      body.citations.every(cite => {
        try { return new URL(cite.url).hostname === new URL(origin).hostname; } catch { return false; }
      }));
  }

  const problems = checks.filter(check => !check.ok).map(check => check.id);
  return Object.freeze({
    ok: problems.length === 0,
    kind: 'launch-and-own-chatbot-reachability',
    planDigest: plan.planDigest,
    base,
    verifiedAt: new Date().toISOString(),
    checks: Object.freeze(checks),
    problems: Object.freeze(problems),
    provenance
  });
}
