// Runtime isolation for the public chatbot Worker.
//
// The requirement is that the customer chatbot is *distinct* from the private
// website maintenance assistant. A comment cannot enforce that: a later change
// could import `assistant/access.mjs` or add `/status` and quietly turn the
// public Worker into an owner surface. This module reads the shipped files and
// refuses if that happens. It is a real check on real source, run by the test
// suite and by `demo.mjs`.

import { readFileSync } from 'node:fs';
import { CHATBOT_ROUTES } from './limits.mjs';

export const CHATBOT_RUNTIME_FILES = Object.freeze([
  'worker.mjs', 'store.mjs', 'prompt.mjs', 'usage.mjs', 'widget.mjs', 'limits.mjs'
]);

// Anything that belongs to the private assistant or the publishing stack.
const FORBIDDEN_IMPORTS = Object.freeze([
  '../access.mjs',
  '../worker.mjs',
  '../github-app.mjs',
  '../edit-flow.mjs',
  '../budget.mjs',
  '../visual-preview-store.mjs',
  '../../imported/',
  '../../pipeline/',
  '../../onboarding/'
]);

// Routes that would expose owner state. `/chatbot/provenance` is ours and public.
const FORBIDDEN_ROUTES = Object.freeze([
  '/status',
  '/self-check',
  '/visual-preview',
  '/site-editor',
  '/manifest',
  '/setup'
]);

const FORBIDDEN_IDENTIFIERS = Object.freeze([
  'GH_APP_PRIVATE_KEY',
  'GH_INSTALLATION_ID',
  'ACCESS_AUD',
  'ACCESS_TEAM_DOMAIN',
  'verifyAccessJwt',
  'mintInstallationToken',
  'publishSiteFiles'
]);

const IMPORT_SPECIFIER = /(?:^|\n)\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

// The Turnstile verification URL is the one signal that this Worker really is
// the public front door and not a copy of the private one.
const TURNSTILE_ENDPOINT = 'challenges.cloudflare.com/turnstile/v0/siteverify';

function source(name) {
  return readFileSync(new URL('./' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}

/**
 * @param {{read?: (name: string) => string}} [options] inject a reader in tests
 */
export function inspectChatbotRuntime({ read = source } = {}) {
  const files = {};
  const problems = [];
  const imports = [];

  for (const name of CHATBOT_RUNTIME_FILES) {
    const text = read(name);
    files[name] = text;
    let match;
    const pattern = new RegExp(IMPORT_SPECIFIER.source, 'g');
    while ((match = pattern.exec(text)) !== null) {
      imports.push({ file: name, specifier: match[1] });
    }
  }

  for (const entry of imports) {
    for (const forbidden of FORBIDDEN_IMPORTS) {
      if (entry.specifier.startsWith(forbidden)) {
        problems.push({ code: 'forbidden_import', file: entry.file, specifier: entry.specifier });
      }
    }
    // The public runtime may only load its own local modules and nothing else.
    if (!entry.specifier.startsWith('./')) {
      problems.push({ code: 'external_import', file: entry.file, specifier: entry.specifier });
    }
  }

  const worker = files['worker.mjs'];
  const limits = files['limits.mjs'] ?? '';
  for (const route of FORBIDDEN_ROUTES) {
    if (worker.includes("'" + route + "'") || worker.includes('"' + route + '"')) {
      problems.push({ code: 'forbidden_route', route });
    }
  }
  for (const identifier of FORBIDDEN_IDENTIFIERS) {
    if (worker.includes(identifier)) problems.push({ code: 'forbidden_identifier', identifier });
  }
  // The route literals live in limits.mjs (shared with the plan builder), so
  // check both the runtime constants and that the Worker dispatches on them.
  for (const route of CHATBOT_ROUTES) {
    if (!limits.includes("'" + route + "'")) {
      problems.push({ code: 'required_route_missing', route });
    }
  }
  for (const name of ['chat', 'widget', 'health', 'provenance']) {
    if (!worker.includes('CHATBOT_ROUTE_PATHS.' + name) && !worker.includes('WIDGET_PATH')) {
      problems.push({ code: 'required_route_missing', route: name });
    }
  }
  if (!worker.includes(TURNSTILE_ENDPOINT)) {
    problems.push({ code: 'turnstile_missing' });
  }
  if (/console\.(log|error|warn)\(/.test(worker)) {
    problems.push({ code: 'console_logging_forbidden' });
  }
  for (const [name, text] of Object.entries(files)) {
    if (/process\.env/.test(text)) problems.push({ code: 'process_env_forbidden', file: name });
  }

  return Object.freeze({
    ok: problems.length === 0,
    files: Object.freeze(Object.keys(files)),
    imports: Object.freeze(imports.map(entry => Object.freeze(entry))),
    problems: Object.freeze(problems.map(problem => Object.freeze(problem)))
  });
}

export function assertChatbotRuntimeIsolation(options = {}) {
  const report = inspectChatbotRuntime(options);
  if (!report.ok) {
    const error = new Error('The public chatbot runtime is not isolated from the private assistant: ' +
      report.problems.map(problem => problem.code).join(', '));
    error.code = 'chatbot_runtime_not_isolated';
    error.details = report;
    throw error;
  }
  return report;
}
