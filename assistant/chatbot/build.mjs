// The pinned chatbot build: source digest, schema digest and bindings digest.
//
// These are the only values a WS2 manifest may carry for the Worker and schema
// resources. They are derived from the files in this directory, so the thing
// the owner approves is the thing that gets deployed — changing the Worker
// changes the manifest and the approval digest.

import { readFileSync } from 'node:fs';
import { digestOf, sha256Hex } from '../../src/ws2-provisioning/index.mjs';

export const CHATBOT_BUILD_VERSION = 1;
export const CHATBOT_SOURCE_SALT = 'launch-and-own-chatbot-source-v1:';

// Exactly the modules the Worker loads. `harness`, `demo`, `adapter` and the
// catalogue proposal are Node-only and are deliberately excluded.
export const CHATBOT_SOURCE_FILES = Object.freeze([
  'worker.mjs',
  'store.mjs',
  'prompt.mjs',
  'usage.mjs',
  'widget.mjs'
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

export function chatbotBindingsDigest() {
  return digestOf({
    v: CHATBOT_BUILD_VERSION,
    bindings: {
      DB: 'd1',
      AI: 'workers-ai',
      AI_SEARCH: 'ai-search-namespace'
    }
  });
}

/** The owner-visible pin: digest plus a human-readable file list. */
export function chatbotBuildPin() {
  return Object.freeze({
    v: CHATBOT_BUILD_VERSION,
    sourceSha256: chatbotSourceSha256(),
    schemaSha256: chatbotSchemaSha256(),
    bindingsDigest: chatbotBindingsDigest(),
    files: CHATBOT_SOURCE_FILES
  });
}
