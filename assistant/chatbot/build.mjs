// The pinned chatbot build: source digest, schema digest and bindings digest.
//
// These are the only values a WS2 manifest may carry for the Worker and schema
// resources. They are derived from the files in this directory, so the thing
// the owner approves is the thing that gets deployed — changing the Worker
// changes the manifest and the approval digest.
//
// The bindings digest is not a hash of generic binding *types*. It covers the
// exact binding names, the approved route set, the selected model, the public
// endpoint state, the retention window and every runtime limit. A deployment
// that moved a route, changed the model or raised a cap would no longer match
// the approved manifest.

import { readFileSync } from 'node:fs';
import { digestOf, sha256Hex } from '../../src/ws2-provisioning/index.mjs';
import { CHATBOT_BINDINGS, CHATBOT_ROUTES } from './limits.mjs';

export const CHATBOT_BUILD_VERSION = 2;
export const CHATBOT_SOURCE_SALT = 'launch-and-own-chatbot-source-v2:';

// Exactly the modules the Worker loads. `harness`, `demo`, `adapter`, `plan`,
// `preview-catalogue` and the catalogue proposal are Node-only and are
// deliberately excluded.
export const CHATBOT_SOURCE_FILES = Object.freeze([
  'worker.mjs',
  'store.mjs',
  'prompt.mjs',
  'usage.mjs',
  'widget.mjs',
  'limits.mjs'
]);

const normalise = text => String(text).replace(/\r\n/g, '\n');

function readModule(name) {
  return normalise(readFileSync(new URL('./' + name, import.meta.url), 'utf8'));
}

export function chatbotSourceDigest() {
  const files = {};
  for (const name of CHATBOT_SOURCE_FILES) files[name] = sha256Hex(readModule(name));
  return { v: CHATBOT_BUILD_VERSION, kind: 'launch-and-own-chatbot-build', files };
}

export function chatbotSourceSha256() {
  const artifact = chatbotSourceDigest();
  return sha256Hex(CHATBOT_SOURCE_SALT + digestOf(artifact));
}

export function chatbotSchemaSha256() {
  return sha256Hex(normalise(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')));
}

/**
 * The effective-settings projection a bindings digest covers. Only reviewed,
 * non-secret values: binding names, routes, model, endpoint mode, retention and
 * limits. No token, key or URL value is ever hashed here.
 */
export function chatbotBindingsProjection(settings = {}) {
  const limits = settings.limits ?? {};
  return {
    v: CHATBOT_BUILD_VERSION,
    bindings: { ...CHATBOT_BINDINGS },
    scope: settings.scope ?? 'grounded_chat_worker',
    model: settings.model ?? null,
    routes: [...(settings.routes ?? CHATBOT_ROUTES)],
    publicEndpoints: [...(settings.publicEndpoints ?? [])],
    retrieval: settings.retrieval ?? null,
    turnstile: settings.turnstile === true,
    retentionDays: settings.retentionDays ?? 0,
    limits: {
      dailyQuestions: limits.dailyQuestions ?? null,
      monthlyQuestions: limits.monthlyQuestions ?? null,
      perMinute: limits.perMinute ?? null,
      dailyNeurons: limits.dailyNeurons ?? null,
      bodyBytes: limits.bodyBytes ?? null
    }
  };
}

export function chatbotBindingsDigest(settings = {}) {
  return digestOf(chatbotBindingsProjection(settings));
}

/** The owner-visible pin: digest plus a human-readable file list. */
export function chatbotBuildPin({ settings = {} } = {}) {
  return Object.freeze({
    v: CHATBOT_BUILD_VERSION,
    sourceSha256: chatbotSourceSha256(),
    schemaSha256: chatbotSchemaSha256(),
    bindingsDigest: chatbotBindingsDigest(settings),
    bindings: Object.freeze(chatbotBindingsProjection(settings)),
    files: CHATBOT_SOURCE_FILES
  });
}
