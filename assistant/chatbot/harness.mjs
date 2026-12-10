// Offline harness for the chatbot Worker and the WS11 demonstration.
//
// Not loaded by the deployed Worker. It provides:
//   - a real SQLite database through `node:sqlite`, so the shipped schema.sql
//     and every guarded statement actually execute;
//   - a real loopback Turnstile verification server, so the Worker's own
//     `fetch` path is exercised rather than stubbed at the call site;
//   - a real loopback HTTP server in front of `handle()`, so `demo.mjs` and the
//     tests speak HTTP to the Worker the same way a browser does. The request
//     body is passed to the Worker as a live stream, so the Worker's own byte
//     budget — not the harness — decides how much is read.

import { readFileSync } from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { TURNSTILE_VERIFY_URL, handle } from './worker.mjs';

export const SITE_ORIGIN = 'https://willow.example';
export const OTHER_ORIGIN = 'https://not-willow.example';
export const SITE_KEY = '1x00000000000000000000AA';
export const TURNSTILE_SECRET = '0x4AAAAAAAtest-secret-value';
export const GOOD_TOKEN = 'good-token';
export const PLAN_DIGEST = 'c'.repeat(64);

export function readSchema() {
  return readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
}

/** A D1-compatible facade over node:sqlite with the shipped schema applied. */
export function createD1({ file = ':memory:', schema = readSchema() } = {}) {
  const raw = new DatabaseSync(file);
  raw.exec(schema);
  const terminal = (statement, params) => ({
    first: async () => statement.get(...params) ?? null,
    run: async () => {
      const result = statement.run(...params);
      return { meta: { changes: Number(result.changes ?? 0), lastRowId: Number(result.lastInsertRowid ?? 0) } };
    },
    all: async () => ({ results: statement.all(...params) })
  });
  return {
    raw,
    exec: sql => raw.exec(sql),
    prepare(sql) {
      const statement = raw.prepare(sql);
      const bound = terminal(statement, []);
      return { ...bound, bind: (...params) => terminal(statement, params) };
    }
  };
}

export function createClock(iso = '2026-12-09T10:00:00.000Z') {
  let ms = Date.parse(iso);
  return {
    now: () => ms,
    advance: delta => { ms += delta; },
    set: value => { ms = value; }
  };
}

/**
 * Worker bindings. `chunks` may be a value or a function of the search args;
 * `answer` may be a string, an object (a raw binding response) or a function of
 * the generation args.
 */
export function createChatbotEnv({
  db,
  chunks = [],
  answer = 'We open at 9am on weekdays.',
  siteOrigin = SITE_ORIGIN,
  allowedOrigins = [SITE_ORIGIN],
  model = '@cf/openai/gpt-oss-120b',
  planDigest = PLAN_DIGEST,
  overrides = {}
} = {}) {
  const calls = { search: [], generate: [] };
  const env = {
    DB: db,
    AI: {
      async run(modelId, options) {
        calls.generate.push({ model: modelId, options });
        const value = typeof answer === 'function' ? await answer(options) : answer;
        return typeof value === 'string' ? { response: value } : value;
      }
    },
    AI_SEARCH: {
      get(instanceId) {
        return {
          async search(args) {
            calls.search.push({ instanceId, args });
            const value = typeof chunks === 'function' ? await chunks(args) : chunks;
            if (value instanceof Error) throw value;
            return { chunks: value ?? [], instanceId };
          }
        };
      }
    },
    CHATBOT_VERSION: '0.2.0',
    CHATBOT_SCOPE: 'grounded_chat_worker',
    CHATBOT_SOURCE_SHA256: 'a'.repeat(64),
    CHATBOT_PLAN_DIGEST: planDigest,
    CHATBOT_SITE_ORIGIN: siteOrigin,
    CHATBOT_ALLOWED_ORIGINS: allowedOrigins.join(','),
    AI_SEARCH_INSTANCE: 'lo-chatbot-willow-studio',
    AI_MODEL: model,
    TURNSTILE_SITE_KEY: SITE_KEY,
    TURNSTILE_SECRET: TURNSTILE_SECRET,
    DAILY_QUESTION_LIMIT: '300',
    MONTHLY_QUESTION_LIMIT: '5000',
    PER_MINUTE_LIMIT: '6',
    DAILY_NEURON_BUDGET: '8000',
    RETENTION_DAYS: '7',
    RATE_SALT: 'test-rate-salt-16',
    ...overrides
  };
  return { env, calls };
}

/** A GPT-OSS Chat Completions response, selected by sending `messages`. */
export function chatCompletionsAnswer(text) {
  return {
    choices: [
      { index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }
    ]
  };
}

/** A real loopback Turnstile verification endpoint plus the fetch shim the Worker uses. */
export async function startTurnstileStub({ validTokens = [GOOD_TOKEN], unavailable = false } = {}) {
  const state = { verifications: 0, lastBody: null };
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      state.verifications += 1;
      const params = new URLSearchParams(body);
      state.lastBody = { keys: [...params.keys()], response: params.get('response') };
      if (unavailable) {
        response.writeHead(503, { 'content-type': 'text/plain' });
        response.end('unavailable');
        return;
      }
      const success = validTokens.includes(params.get('response'));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ success }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const fetchFn = async (url, init) => {
    if (url !== TURNSTILE_VERIFY_URL) throw new Error('Unexpected outbound fetch: ' + url);
    const target = 'http://127.0.0.1:' + port + '/siteverify';
    return fetch(target, init);
  };
  return {
    fetchFn,
    state,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

/** A real HTTP server in front of the Worker handler. */
export async function startChatbotServer({ env, fetchFn, now }) {
  const stats = { bytesRead: 0, requests: 0 };
  const server = http.createServer(async (request, response) => {
    stats.requests += 1;
    const headers = new Headers();
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers.set(key, value);
    }
    const bodyless = request.method === 'GET' || request.method === 'HEAD';
    // Forward the body as a live web stream and count only the chunks the
    // Worker actually pulls. The Worker's own byte budget therefore decides
    // how much is read, exactly as it does behind Cloudflare's front door.
    const iterator = request[Symbol.asyncIterator]();
    const body = new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await iterator.next();
          if (done) {
            controller.close();
            return;
          }
          stats.bytesRead += value.byteLength;
          controller.enqueue(value);
        } catch (error) {
          controller.error(error);
        }
      },
      cancel() {
        // Stop pulling new chunks but keep the connection alive so the 413 can
        // be written. The remainder is drained after the response is sent.
        request.pause();
      }
    });
    const origin = 'http://127.0.0.1';
    const workerRequest = new Request(origin + request.url, {
      method: request.method,
      headers,
      ...(bodyless ? {} : { body, duplex: 'half' })
    });
    let workerResponse;
    try {
      workerResponse = await handle(workerRequest, env, { fetchFn, now });
    } catch (error) {
      workerResponse = new Response(JSON.stringify({ error: 'harness_failure', message: String(error?.message) }), {
        status: 500,
        headers: { 'content-type': 'application/json' }
      });
    }
    const payload = Buffer.from(await workerResponse.arrayBuffer());
    const outHeaders = {};
    workerResponse.headers.forEach((value, key) => { outHeaders[key] = value; });
    response.writeHead(workerResponse.status, outHeaders);
    response.end(payload);
    request.resume();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = 'http://127.0.0.1:' + port;
  return {
    base,
    stats,
    close: () => new Promise(resolve => server.close(resolve)),
    async request(path, init = {}) {
      const response = await fetch(base + path, init);
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: response.status, headers: response.headers, text, json };
    },
    /**
     * POST a body with `Transfer-Encoding: chunked` (no Content-Length), so a
     * test can prove the Worker stops reading at its own budget instead of
     * trusting a declared size.
     */
    chatStreamed(chunks, { token = GOOD_TOKEN, origin = SITE_ORIGIN, chunkSize = 256 } = {}) {
      const payload = JSON.stringify({ message: chunks, turnstileToken: token });
      return new Promise((resolve, reject) => {
        const target = new URL(base + '/chat');
        const request = http.request({
          hostname: target.hostname,
          port: target.port,
          path: target.pathname,
          method: 'POST',
          headers: {
            origin,
            'content-type': 'application/json',
            'transfer-encoding': 'chunked'
          }
        }, response => {
          const parts = [];
          response.on('data', chunk => parts.push(chunk));
          response.on('end', () => {
            const text = Buffer.concat(parts).toString('utf8');
            let json = null;
            try { json = JSON.parse(text); } catch { /* not JSON */ }
            resolve({ status: response.statusCode, text, json });
          });
        });
        request.on('error', reject);
        (async () => {
          for (let offset = 0; offset < payload.length; offset += chunkSize) {
            const chunk = payload.slice(offset, offset + chunkSize);
            if (!request.write(chunk)) {
              await new Promise(resolveDrain => request.once('drain', resolveDrain));
            }
          }
          request.end();
        })().catch(reject);
      });
    },
    async chat(message, { token = GOOD_TOKEN, origin = SITE_ORIGIN, raw = null, headers = {} } = {}) {
      const response = await fetch(base + '/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, ...headers },
        body: raw ?? JSON.stringify({ message, turnstileToken: token })
      });
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: response.status, headers: response.headers, text, json };
    }
  };
}
