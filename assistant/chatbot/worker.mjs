// Customer-owned AI customer chatbot Worker (WS11).
//
// This is the public front door for one website's visitor questions. It is
// deliberately *not* the private owner assistant: it has no Access dependency,
// no GitHub App, no repository access, no editor, no publish path and no route
// that reads owner state. `assistant/chatbot/isolation.mjs` enforces that by
// reading this file's imports and routes.
//
// Request path for one question:
//   origin allowlist -> body cap -> per-client rate -> Turnstile -> daily and
//   monthly caps -> AI Search retrieval -> approved-source filter -> grounding
//   threshold -> Neuron budget -> Workers AI -> decode -> sanitize -> citations
//   -> short-lived transcript (or none, when retention is 0)
//
// Fail closed everywhere: a missing binding, an unreachable challenge, a source
// outside the approved site or an empty retrieval set produces a refusal, never
// an ungrounded answer.
//
// Retention is bounded by a scheduled job (`scheduled`), not by a later visitor
// question. A quiet site therefore still deletes its transcripts, and a failure
// is reported to Cloudflare instead of being swallowed.

import {
  MAX_ANSWER_CHARS,
  MAX_ANSWER_TOKENS,
  MAX_CONTEXT_CHUNKS,
  MAX_QUESTION_CHARS,
  REFUSAL_ANSWER,
  SYSTEM_PROMPT,
  buildUserPrompt,
  citationsFrom,
  modelAnswer,
  sanitizeAnswer,
  selectGroundedChunks
} from './prompt.mjs';
import {
  CHATBOT_ROUTE_PATHS,
  CHATBOT_ROUTES,
  DEFAULT_DAILY_NEURONS,
  DEFAULT_DAILY_QUESTIONS,
  DEFAULT_MONTHLY_QUESTIONS,
  DEFAULT_PER_MINUTE,
  DEFAULT_RETENTION_DAYS,
  MAX_BODY_BYTES,
  MAX_DAILY_NEURONS,
  MAX_DAILY_QUESTIONS,
  MAX_MONTHLY_QUESTIONS,
  MAX_PER_MINUTE,
  MAX_RETENTION_DAYS
} from './limits.mjs';
import {
  consumeRate,
  purgeExpired,
  reserveNeurons,
  reserveQuestion,
  saveTranscript,
  usedMonthQuestions,
  usedQuestions
} from './store.mjs';
import { approximateTokens, estimateNeurons } from './usage.mjs';
import { WIDGET_PATH, widgetScript } from './widget.mjs';

export const CHATBOT_WORKER_VERSION = 2;
export const PROVENANCE_KIND = 'launch-and-own-chatbot-provenance';
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export {
  CHATBOT_ROUTE_PATHS,
  CHATBOT_ROUTES,
  MAX_BODY_BYTES,
  MAX_DAILY_QUESTIONS,
  MAX_MONTHLY_QUESTIONS,
  MAX_PER_MINUTE,
  MAX_RETENTION_DAYS,
  DEFAULT_DAILY_NEURONS,
  DEFAULT_DAILY_QUESTIONS,
  DEFAULT_MONTHLY_QUESTIONS,
  DEFAULT_PER_MINUTE,
  DEFAULT_RETENTION_DAYS
} from './limits.mjs';
export { MAX_ANSWER_CHARS, MAX_QUESTION_CHARS } from './prompt.mjs';

const HEX_64 = /^[a-f0-9]{64}$/;
const SITE_KEY = /^[A-Za-z0-9_-]{10,64}$/;

const BASE_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY'
});

function intOr(value, fallback, max) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

function originList(value) {
  return String(value ?? '')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
    .map(entry => {
      try {
        const parsed = new URL(entry);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.origin === 'null' ? null : parsed.origin;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function response(status, body, { type = 'application/json', extra = {} } = {}) {
  const headers = new Headers({ ...BASE_HEADERS, 'content-type': type.endsWith('json') ? type + '; charset=utf-8' : type, ...extra });
  const nullBody = status === 204 || status === 205 || status === 304;
  return new Response(nullBody ? null : (typeof body === 'string' ? body : JSON.stringify(body)), { status, headers });
}

function withCors(origin, allowedOrigins, extra = {}) {
  if (!origin || !allowedOrigins.includes(origin)) return extra;
  return { ...extra, 'access-control-allow-origin': origin, vary: 'Origin' };
}

/**
 * Reads and clamps the Worker configuration. A missing or malformed value is a
 * configuration problem, never a silently weaker limit.
 */
export function chatbotConfig(env = {}) {
  const allowedOrigins = originList(env.CHATBOT_ALLOWED_ORIGINS);
  const siteOrigin = typeof env.CHATBOT_SITE_ORIGIN === 'string' && /^https?:\/\//.test(env.CHATBOT_SITE_ORIGIN)
    ? new URL(env.CHATBOT_SITE_ORIGIN).origin
    : (allowedOrigins[0] ?? null);
  const reasons = [];
  if (!env.DB) reasons.push('d1_binding');
  if (!env.AI) reasons.push('workers_ai_binding');
  if (!env.AI_SEARCH) reasons.push('ai_search_binding');
  if (typeof env.AI_SEARCH_INSTANCE !== 'string' || env.AI_SEARCH_INSTANCE.length < 1) reasons.push('ai_search_instance');
  if (!SITE_KEY.test(String(env.TURNSTILE_SITE_KEY ?? ''))) reasons.push('turnstile_site_key');
  if (typeof env.TURNSTILE_SECRET !== 'string' || env.TURNSTILE_SECRET.length < 8) reasons.push('turnstile_secret');
  if (typeof env.RATE_SALT !== 'string' || env.RATE_SALT.length < 16) reasons.push('rate_salt');
  if (allowedOrigins.length === 0) reasons.push('allowed_origins');
  const model = typeof env.AI_MODEL === 'string' && env.AI_MODEL.length > 0 ? env.AI_MODEL : '@cf/openai/gpt-oss-120b';
  const scope = typeof env.CHATBOT_SCOPE === 'string' && env.CHATBOT_SCOPE.length > 0
    ? env.CHATBOT_SCOPE
    : 'grounded_chat_worker';
  if (scope !== 'grounded_chat_worker') reasons.push('scope_mismatch');
  const retentionDays = Number.isSafeInteger(Number(env.RETENTION_DAYS)) && Number(env.RETENTION_DAYS) >= 0
    ? Math.min(Number(env.RETENTION_DAYS), MAX_RETENTION_DAYS)
    : DEFAULT_RETENTION_DAYS;

  return Object.freeze({
    configured: reasons.length === 0,
    reasons: Object.freeze(reasons),
    version: typeof env.CHATBOT_VERSION === 'string' ? env.CHATBOT_VERSION : 'unknown',
    scope,
    sourceSha256: HEX_64.test(String(env.CHATBOT_SOURCE_SHA256 ?? '')) ? env.CHATBOT_SOURCE_SHA256 : null,
    planDigest: HEX_64.test(String(env.CHATBOT_PLAN_DIGEST ?? '')) ? env.CHATBOT_PLAN_DIGEST : null,
    model,
    instance: typeof env.AI_SEARCH_INSTANCE === 'string' ? env.AI_SEARCH_INSTANCE : null,
    siteOrigin,
    routes: CHATBOT_ROUTES,
    allowedOrigins: Object.freeze(allowedOrigins),
    siteKey: SITE_KEY.test(String(env.TURNSTILE_SITE_KEY ?? '')) ? env.TURNSTILE_SITE_KEY : null,
    retentionDays,
    // Zero retention means the Worker writes no visitor text at all.
    transcriptStore: retentionDays > 0,
    dailyQuestionLimit: intOr(env.DAILY_QUESTION_LIMIT, DEFAULT_DAILY_QUESTIONS, MAX_DAILY_QUESTIONS),
    monthlyQuestionLimit: intOr(env.MONTHLY_QUESTION_LIMIT, DEFAULT_MONTHLY_QUESTIONS, MAX_MONTHLY_QUESTIONS),
    perMinuteLimit: intOr(env.PER_MINUTE_LIMIT, DEFAULT_PER_MINUTE, MAX_PER_MINUTE),
    dailyNeuronBudget: intOr(env.DAILY_NEURON_BUDGET, DEFAULT_DAILY_NEURONS, MAX_DAILY_NEURONS)
  });
}

async function hashClient(request, env) {
  const address = request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown';
  // configured() refuses to serve /chat without RATE_SALT; keep the same rule here.
  if (typeof env.RATE_SALT !== 'string' || env.RATE_SALT.length < 16) {
    throw Object.assign(new Error('RATE_SALT is required'), { code: 'rate_salt' });
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.RATE_SALT + ':' + address));
  return [...new Uint8Array(digest)].slice(0, 16).map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function verifyTurnstile(token, env, fetchFn) {
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
    const result = await fetchFn(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body
    });
    if (!result.ok) return { ok: false, unavailable: true };
    const payload = await result.json().catch(() => null);
    return { ok: payload?.success === true, unavailable: false };
  } catch {
    return { ok: false, unavailable: true };
  }
}

function searchInstance(env) {
  const instance = env.AI_SEARCH.get(env.AI_SEARCH_INSTANCE);
  if (!instance || typeof instance.search !== 'function') {
    throw Object.assign(new Error('AI Search instance binding is not usable'), { code: 'ai_search_unavailable' });
  }
  return instance;
}

function allowedHosts(config) {
  const hosts = new Set();
  for (const origin of config.allowedOrigins) {
    try { hosts.add(new URL(origin).hostname.toLowerCase()); } catch { /* ignore */ }
  }
  if (config.siteOrigin) {
    try { hosts.add(new URL(config.siteOrigin).hostname.toLowerCase()); } catch { /* ignore */ }
  }
  return [...hosts];
}

async function recordTranscript(db, config, entry, now) {
  if (!config.transcriptStore) return false;
  await saveTranscript(db, { ...entry, now });
  return true;
}

async function answerQuestion({ message, request, env, config, fetchFn, now }) {
  const clientHash = await hashClient(request, env);
  const allowed = await consumeRate(env.DB, clientHash, { perMinute: config.perMinuteLimit, now });
  if (!allowed) {
    return response(429, {
      error: 'rate_limited',
      message: 'Too many questions from this connection. Try again in a minute.'
    }, { extra: { 'retry-after': '60' } });
  }

  const turnstile = await verifyTurnstile(message.turnstileToken, env, fetchFn);
  if (turnstile.unavailable) {
    return response(503, { error: 'turnstile_unavailable', message: 'Verification is unavailable right now.' });
  }
  if (!turnstile.ok) {
    return response(403, { error: 'turnstile_failed', message: 'Verification failed. Reload the page and try again.' });
  }

  const reserved = await reserveQuestion(env.DB, {
    limit: config.dailyQuestionLimit,
    monthlyLimit: config.monthlyQuestionLimit,
    now
  });
  if (!reserved.ok) {
    const monthly = reserved.reason === 'monthly_limit';
    return response(429, {
      error: monthly ? 'monthly_limit_reached' : 'daily_limit_reached',
      message: monthly
        ? 'The site chat has reached its monthly limit. Please contact the business directly.'
        : 'The site chat has reached its daily limit. Please contact the business directly.'
    }, { extra: { 'retry-after': '3600' } });
  }

  let chunks = [];
  try {
    const result = await searchInstance(env).search({
      messages: [{ role: 'user', content: message.text }],
      ai_search_options: { retrieval: { max_num_results: MAX_CONTEXT_CHUNKS } }
    });
    chunks = Array.isArray(result?.chunks) ? result.chunks : [];
  } catch {
    return response(503, { error: 'chat_unavailable', message: 'The chat is unavailable right now.' });
  }

  // The approved site is the only source the model may read. A chunk whose
  // source cannot be resolved to that site is dropped before generation.
  const grounded = selectGroundedChunks(chunks, {
    allowedHosts: allowedHosts(config),
    siteOrigin: config.siteOrigin
  });
  const remainingToday = Math.max(0, config.dailyQuestionLimit -
    await usedQuestions(env.DB, { now }).catch(() => config.dailyQuestionLimit));
  const remainingThisMonth = Math.max(0, config.monthlyQuestionLimit -
    await usedMonthQuestions(env.DB, { now }).catch(() => config.monthlyQuestionLimit));

  if (grounded.length === 0) {
    await recordTranscript(env.DB, config, {
      question: message.text,
      answer: REFUSAL_ANSWER,
      citations: [],
      grounded: false,
      model: null
    }, now);
    return response(200, {
      answer: REFUSAL_ANSWER,
      grounded: false,
      citations: [],
      model: null,
      remainingToday,
      remainingThisMonth,
      retentionDays: config.retentionDays
    });
  }

  const userPrompt = buildUserPrompt(message.text, grounded);
  const neurons = estimateNeurons({
    model: config.model,
    inputTokens: approximateTokens(SYSTEM_PROMPT) + approximateTokens(userPrompt),
    outputTokens: MAX_ANSWER_TOKENS
  });
  const budget = await reserveNeurons(env.DB, neurons, { limit: config.dailyNeuronBudget, now });
  if (!budget) {
    return response(429, {
      error: 'budget_exhausted',
      message: 'The site chat has reached today\'s answer budget. Please contact the business directly.'
    }, { extra: { 'retry-after': '3600' } });
  }

  let generated;
  try {
    generated = await env.AI.run(config.model, {
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt }
      ],
      max_tokens: MAX_ANSWER_TOKENS,
      temperature: 0.2
    });
  } catch {
    return response(503, { error: 'chat_unavailable', message: 'The chat is unavailable right now.' });
  }

  const answer = sanitizeAnswer(modelAnswer(generated));
  if (answer.length === 0) {
    return response(502, { error: 'generation_failed', message: 'The chat could not answer that right now.' });
  }

  const citations = citationsFrom(grounded, { allowedHosts: allowedHosts(config), siteOrigin: config.siteOrigin });
  await recordTranscript(env.DB, config, {
    question: message.text,
    answer: answer.slice(0, MAX_ANSWER_CHARS),
    citations,
    grounded: true,
    model: config.model
  }, now);

  return response(200, {
    answer,
    grounded: true,
    citations,
    model: config.model,
    remainingToday,
    remainingThisMonth,
    retentionDays: config.retentionDays
  });
}

/**
 * Read the request body under a hard byte budget. The stream is cancelled as
 * soon as it exceeds the limit, so a request that omits Content-Length cannot
 * make the Worker buffer an arbitrarily large body.
 */
export async function readBodyWithLimit(request, maxBytes = MAX_BODY_BYTES) {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { tooLarge: true, text: null };
  }
  if (!request.body) return { tooLarge: false, text: '' };
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => null);
        return { tooLarge: true, text: null };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { tooLarge: false, text };
  } finally {
    if (typeof reader.releaseLock === 'function') reader.releaseLock();
  }
}

function parseBody(raw) {
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const message = typeof parsed.message === 'string' ? parsed.message.trim() : '';
  const turnstileToken = typeof parsed.turnstileToken === 'string' ? parsed.turnstileToken : '';
  if (message.length < 1 || message.length > MAX_QUESTION_CHARS) return null;
  if (turnstileToken.length < 1 || turnstileToken.length > 2048) return null;
  return { text: message, turnstileToken };
}

export async function handle(request, env = {}, { fetchFn = fetch, now = () => Date.now() } = {}) {
  const url = new URL(request.url);
  const config = chatbotConfig(env);

  if (url.pathname === CHATBOT_ROUTE_PATHS.health && request.method === 'GET') {
    return response(200, 'ok', { type: 'text/plain' });
  }

  if (url.pathname === CHATBOT_ROUTE_PATHS.provenance && request.method === 'GET') {
    return response(200, {
      v: 1,
      kind: PROVENANCE_KIND,
      version: config.version,
      scope: config.scope,
      model: config.model,
      instance: config.instance,
      sourceSha256: config.sourceSha256,
      planDigest: config.planDigest,
      routes: config.routes,
      retentionDays: config.retentionDays,
      transcriptStore: config.transcriptStore,
      monthlyQuestionLimit: config.monthlyQuestionLimit,
      configured: config.configured,
      verified: false,
      limits: {
        dailyQuestions: config.dailyQuestionLimit,
        monthlyQuestions: config.monthlyQuestionLimit,
        perMinute: config.perMinuteLimit,
        dailyNeurons: config.dailyNeuronBudget
      }
    });
  }

  if (url.pathname === WIDGET_PATH && request.method === 'GET') {
    // A half-configured Worker must not hand out a widget that cannot post.
    if (!config.configured || !config.siteKey) {
      return response(503, 'Chatbot is not configured', { type: 'text/plain' });
    }
    return response(200, widgetScript({ siteKey: config.siteKey }), {
      type: 'text/javascript',
      extra: { 'cache-control': 'public, max-age=300' }
    });
  }

  if (url.pathname === CHATBOT_ROUTE_PATHS.chat && request.method === 'OPTIONS') {
    const origin = request.headers.get('origin');
    return response(204, '', {
      type: 'text/plain',
      extra: withCors(origin, config.allowedOrigins, {
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
        'access-control-max-age': '600'
      })
    });
  }

  if (url.pathname !== CHATBOT_ROUTE_PATHS.chat || request.method !== 'POST') {
    return response(404, { error: 'not_found', message: 'Not found' });
  }

  const origin = request.headers.get('origin');
  if (!origin || !config.allowedOrigins.includes(origin)) {
    return response(403, { error: 'origin_not_allowed', message: 'This origin may not use the chat.' });
  }
  if (!config.configured) {
    return response(503, {
      error: 'chat_not_configured',
      message: 'The chat is not configured yet.',
      reasons: config.reasons
    }, { extra: withCors(origin, config.allowedOrigins) });
  }

  const contentType = String(request.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    return response(415, { error: 'unsupported_media_type', message: 'Send JSON.' },
      { extra: withCors(origin, config.allowedOrigins) });
  }
  const body = await readBodyWithLimit(request, MAX_BODY_BYTES);
  if (body.tooLarge) {
    return response(413, { error: 'payload_too_large', message: 'That question is too long.' },
      { extra: withCors(origin, config.allowedOrigins) });
  }
  const message = parseBody(body.text ?? '');
  if (!message) {
    return response(422, { error: 'invalid_request', message: 'Ask one question up to 500 characters.' },
      { extra: withCors(origin, config.allowedOrigins) });
  }

  let result;
  try {
    result = await answerQuestion({ message, request, env, config, fetchFn, now });
  } catch {
    result = response(503, { error: 'chat_unavailable', message: 'The chat is unavailable right now.' });
  }

  const headers = new Headers(result.headers);
  for (const [key, value] of Object.entries(withCors(origin, config.allowedOrigins))) {
    if (key.toLowerCase() === 'vary') headers.append('vary', value);
    else headers.set(key, value);
  }
  return new Response(result.body, { status: result.status, headers });
}

/**
 * Scheduled handler for the customer deployment. It is the authoritative
 * expiration path: it runs on the Wrangler cron schedule, deletes transcripts
 * outside the retention window (or all of them when retention is 0) and lets a
 * failure reject the invocation so Cloudflare reports it.
 */
export async function scheduled(controller, env = {}, { now = () => Date.now() } = {}) {
  if (!env.DB) {
    throw Object.assign(new Error('The chatbot scheduled job needs the D1 binding'), { code: 'd1_binding_missing' });
  }
  const config = chatbotConfig(env);
  const result = await purgeExpired(env.DB, { retentionDays: config.retentionDays, now });
  return Object.freeze({ v: 1, kind: 'launch-and-own-chatbot-expiry', ...result });
}

export default {
  fetch: (request, env) => handle(request, env),
  scheduled: (controller, env, ctx) => scheduled(controller, env)
};
