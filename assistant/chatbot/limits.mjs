// Shared chatbot limits, routes and binding names.
//
// This module is imported by the deployed Worker *and* by the Node-only plan
// builder, so it must stay dependency-free: no `node:` imports, no shared
// canonicalizer, no provider evidence. Everything here is a constant the
// approved plan, the Wrangler template and the runtime all read from the same
// place, so a limit shown to the owner cannot drift from the limit enforced at
// request time.

export const CHATBOT_ROUTE_PATHS = Object.freeze({
  chat: '/chat',
  widget: '/widget.js',
  health: '/chatbot/healthz',
  provenance: '/chatbot/provenance'
});

// The exact routes the customer deployment must send to the chatbot Worker.
// Every one of them is a same-origin path on the verified site hostname; no
// workers.dev or preview URL is enabled.
export const CHATBOT_ROUTES = Object.freeze([
  CHATBOT_ROUTE_PATHS.chat,
  CHATBOT_ROUTE_PATHS.widget,
  CHATBOT_ROUTE_PATHS.health,
  CHATBOT_ROUTE_PATHS.provenance
]);

export const CHATBOT_BINDINGS = Object.freeze({
  DB: 'd1',
  AI: 'workers-ai',
  AI_SEARCH: 'ai-search-namespace'
});

export const MAX_BODY_BYTES = 2048;
export const MAX_QUESTION_CHARS = 500;
export const MAX_ANSWER_CHARS = 1200;

export const DEFAULT_DAILY_QUESTIONS = 300;
export const MAX_DAILY_QUESTIONS = 1000;
export const DEFAULT_MONTHLY_QUESTIONS = 5000;
export const MAX_MONTHLY_QUESTIONS = 5000;
export const DEFAULT_PER_MINUTE = 6;
export const MAX_PER_MINUTE = 60;
export const DEFAULT_DAILY_NEURONS = 8000;
export const MAX_DAILY_NEURONS = 100000;
export const DEFAULT_RETENTION_DAYS = 7;
export const MAX_RETENTION_DAYS = 30;

// The reviewed defaults a plan approves before the owner deploys. The Worker
// clamps an environment value to the matching MAX_*; it never raises a cap.
export const DEFAULT_CHATBOT_LIMITS = Object.freeze({
  dailyQuestions: DEFAULT_DAILY_QUESTIONS,
  monthlyQuestions: DEFAULT_MONTHLY_QUESTIONS,
  perMinute: DEFAULT_PER_MINUTE,
  dailyNeurons: DEFAULT_DAILY_NEURONS,
  bodyBytes: MAX_BODY_BYTES,
  maxAnswerChars: MAX_ANSWER_CHARS
});
