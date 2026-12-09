// Shared fixtures for the WS11 tests. Everything is offline: a real SQLite
// database through node:sqlite, a real loopback Turnstile endpoint, and a real
// HTTP server in front of the Worker handler.

import {
  SITE_ORIGIN,
  createChatbotEnv,
  createClock,
  createD1,
  startChatbotServer,
  startTurnstileStub
} from '../../assistant/chatbot/harness.mjs';
import { createOwnerScopeDecision, getScopeOption } from '../../assistant/chatbot/scope.mjs';

export { SITE_ORIGIN };
export const SITE_HOSTNAME = 'willow.example';
export const OTHER_ORIGIN = 'https://not-willow.example';
export const TODAY = '2026-12-09';
export const GROUNDED_ANSWER = 'Willow Studio opens at 9am on weekdays.';

export const SITE_PROFILE = Object.freeze({
  siteId: 'site-willow',
  hostnames: Object.freeze([SITE_HOSTNAME]),
  productionBranch: 'main'
});

export const FENCE = Object.freeze({
  owner: Object.freeze({ provider: 'github', id: 4242, login: 'willow-owner' }),
  account: Object.freeze({ provider: 'cloudflare', accountId: 'a'.repeat(32) }),
  site: Object.freeze({ id: 'site-willow', slug: 'willow-studio' })
});

export function ownerDecision(optionId = 'grounded_chat_worker', overrides = {}) {
  return createOwnerScopeDecision({
    option: optionId,
    selectedBy: 'owner@willow.example',
    selectedAt: TODAY,
    acknowledgements: getScopeOption(optionId).acknowledgements,
    monthlyQuestions: 1000,
    monthlyCeilingUsd: 5,
    ...overrides
  });
}

export function groundedChunks() {
  return [
    { text: 'Willow Studio opens at 9am on weekdays.', score: 0.82, url: SITE_ORIGIN + '/hours' },
    { text: 'We are closed on public holidays.', score: 0.41, url: SITE_ORIGIN + '/holidays' }
  ];
}

/**
 * Run a Worker instance over real HTTP and always close the servers.
 */
export async function withChatbot(options, fn) {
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

export function rowCount(db, sql) {
  return db.raw.prepare(sql).get().n;
}
