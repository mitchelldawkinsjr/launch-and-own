// Preview-install of the WS11 wiring patch.
//
// The chatbot is the first *new* WS2 service. Adding it needs reviewed
// insertions in shared catalogue files that belong to the wiring stream
// (`WIRING_PATCH` in catalogue-revision.mjs). This module applies those exact
// insertions to a disposable copy of the repository, so the shared WS4 engine
// and WS5 lifecycle can be exercised for the chatbot *today*, unchanged, in the
// same shape they will have once the wiring stream lands the patch.
//
// It is a rehearsal tool, not a second provisioning path:
//
// - it never runs in the deployed Worker and is not imported by production code;
// - it does not replace the shared catalogue at runtime — it copies the tree,
//   patches the copy from the reviewed data, and runs the real modules there;
// - every insertion is generated from catalogue-revision.mjs, so the preview
//   cannot drift from what the wiring stream is asked to install;
// - it refuses to patch twice, and it reports the exact files it changed.
//
// Node-only.

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHATBOT_COST_POLICY,
  CHATBOT_CONSENT_ACTION,
  CHATBOT_NAME_TEMPLATES,
  CHATBOT_OPERATION_PROPOSALS,
  CHATBOT_PRIVACY_POLICY,
  CHATBOT_SCOPE_ADDITIONS,
  CHATBOT_SERVICE,
  CHATBOT_SITE_RULES
} from './catalogue-revision.mjs';

export const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const PREVIEW_PATCH_FILES = Object.freeze([
  'src/ws2-provisioning/operations.mjs',
  'src/ws2-provisioning/identity.mjs',
  'src/ws2-provisioning/services.mjs',
  'onboarding/ws10-catalog/registry.mjs',
  'src/ws3-security/scopes.mjs',
  'src/ws3-security/cost.mjs',
  'src/ws3-security/privacy.mjs'
]);

const COPY_ENTRIES = ['src', 'onboarding', 'assistant', 'tests', 'package.json'];

function mustReplace(source, needle, replacement, label) {
  const index = source.indexOf(needle);
  if (index < 0) {
    const error = new Error('Preview patch anchor missing: ' + label);
    error.code = 'preview_patch_anchor_missing';
    throw error;
  }
  if (source.indexOf(needle, index + 1) >= 0) {
    const error = new Error('Preview patch anchor is not unique: ' + label);
    error.code = 'preview_patch_anchor_duplicate';
    throw error;
  }
  return source.slice(0, index) + replacement + source.slice(index + needle.length);
}

function js(value) {
  return JSON.stringify(value);
}

function regexSource(pattern) {
  return pattern instanceof RegExp ? String(pattern) : String(pattern);
}

/** Render one WS2 parameter schema as source inside operations.mjs. */
function schemaSource(schema) {
  switch (schema.type) {
    case 'string':
      return 'string(' + regexSource(schema.pattern) + ', { max: ' + schema.max + ' })';
    case 'integer':
      return 'integer(' + schema.min + ', ' + schema.max + ')';
    case 'boolean':
      return 'boolean()';
    case 'literal':
      return 'literal(' + js(schema.value) + ')';
    case 'enum':
      return 'strEnum(' + js([...schema.values]) + ')';
    case 'array':
      return 'array(' + schemaSource(schema.items) + ', { min: ' + schema.min + ', max: ' + schema.max + ' })';
    case 'object':
      return 'object({ ' + Object.entries(schema.fields)
        .map(([key, value]) => js(key) + ': ' + schemaSource(value)).join(', ') + ' })';
    default:
      throw Object.assign(new Error('Unsupported schema type ' + schema.type), { code: 'preview_schema_unsupported' });
  }
}

function operationsSource() {
  const entries = CHATBOT_OPERATION_PROPOSALS.map(entry =>
    '  ' + js(entry.id) + ': operation(' +
      [js(entry.id), js(entry.provider), js([...entry.resourceKinds]), js(entry.effect),
        schemaSource(entry.input), js(entry.summary)].join(', ') + ')'
  ).join(',\n');
  return 'const __CHATBOT_OPERATIONS = {\n' + entries + '\n};';
}

function templatesSource() {
  const entries = Object.entries(CHATBOT_NAME_TEMPLATES).map(([key, template]) =>
    '  ' + js(key) + ': Object.freeze({ max: ' + template.max +
    ', pattern: ' + regexSource(template.pattern) +
    ', build: (' + template.build.toString() + ') })'
  ).join(',\n');
  return 'const __CHATBOT_NAME_TEMPLATES = {\n' + entries + '\n};';
}

function scopesSource() {
  const purposes = Object.fromEntries(Object.entries(CHATBOT_SCOPE_ADDITIONS).map(([key, note]) => {
    const id = key.split('.').slice(1).join('.');
    return [id, note];
  }));
  return [
    'const __CHATBOT_SCOPE_PURPOSES = ' + js(purposes) + ';',
    'function __withChatbotScopes(catalog) {',
    '  const clone = {};',
    '  for (const [provider, entries] of Object.entries(catalog)) {',
    '    clone[provider] = {};',
    '    for (const [id, value] of Object.entries(entries)) {',
    '      const extra = provider === "cloudflare" ? __CHATBOT_SCOPE_PURPOSES[id] : null;',
    '      clone[provider][id] = extra',
    '        ? Object.freeze({ ...value, purposes: Object.freeze([...value.purposes, "chatbot"].sort()) })',
    '        : value;',
    '    }',
    '  }',
    '  return Object.freeze(clone);',
    '}'
  ].join('\n');
}

/**
 * Apply the reviewed wiring patch to one source file. Returns the patched text;
 * a second call on already-patched text throws instead of duplicating entries.
 */
export function patchSource(file, source) {
  if (file === 'src/ws2-provisioning/operations.mjs') {
    let patched = mustReplace(source, 'export const OPERATIONS = Object.freeze({',
      'const __BASE_OPERATIONS = {', 'operations open');
    patched = mustReplace(patched, '\n});\n\nexport const OPERATION_IDS',
      '\n};\n' + operationsSource() +
      '\nexport const OPERATIONS = Object.freeze({ ...__BASE_OPERATIONS, ...__CHATBOT_OPERATIONS });\n\nexport const OPERATION_IDS',
      'operations close');
    return patched;
  }
  if (file === 'src/ws2-provisioning/identity.mjs') {
    let patched = mustReplace(source, 'export const NAME_TEMPLATES = Object.freeze({',
      'const __BASE_NAME_TEMPLATES = {', 'identity open');
    patched = mustReplace(patched, '\n});\n\nexport function validateFence(fence) {',
      '\n};\n' + templatesSource() +
      '\nexport const NAME_TEMPLATES = Object.freeze({ ...__BASE_NAME_TEMPLATES, ...__CHATBOT_NAME_TEMPLATES });\n\nexport function validateFence(fence) {',
      'identity close');
    return patched;
  }
  if (file === 'src/ws2-provisioning/services.mjs') {
    let patched = mustReplace(source, 'export const SERVICES = Object.freeze([',
      'const __BASE_SERVICES = [', 'services open');
    patched = mustReplace(patched, '\n]);\n\nexport const SERVICE_IDS',
      '\n];\nconst __CHATBOT_SERVICE = ' + js(CHATBOT_SERVICE) + ';\n' +
      'export const SERVICES = Object.freeze([...__BASE_SERVICES, __CHATBOT_SERVICE]);\n\nexport const SERVICE_IDS',
      'services close');
    return patched;
  }
  if (file === 'onboarding/ws10-catalog/registry.mjs') {
    let patched = mustReplace(source, 'export const SERVICE_SITE_RULES = Object.freeze({',
      'const __BASE_SITE_RULES = {', 'site rules open');
    patched = mustReplace(patched, '\n});\n\nfunction isPlainObject(value) {',
      '\n};\nexport const SERVICE_SITE_RULES = Object.freeze({ ...__BASE_SITE_RULES, chatbot: ' +
      js(CHATBOT_SITE_RULES) + ' });\n\nfunction isPlainObject(value) {',
      'site rules close');
    return patched;
  }
  if (file === 'src/ws3-security/scopes.mjs') {
    let patched = mustReplace(source, "  'edits'\n]);", "  'edits',\n  'chatbot'\n]);", 'purposes');
    patched = mustReplace(patched, 'export const SCOPE_CATALOG = Object.freeze({',
      'const __BASE_SCOPE_CATALOG = {', 'scope catalog open');
    patched = mustReplace(patched, '\n});\n\nObject.freeze(SCOPE_CATALOG.cloudflare);',
      '\n};\n' + scopesSource() +
      '\nexport const SCOPE_CATALOG = __withChatbotScopes(__BASE_SCOPE_CATALOG);\n\nObject.freeze(SCOPE_CATALOG.cloudflare);',
      'scope catalog close');
    patched = mustReplace(patched, 'export const SERVICE_PURPOSES = Object.freeze({',
      'const __BASE_SERVICE_PURPOSES = {', 'service purposes open');
    patched = mustReplace(patched, '\n});\n\nconst CONSENT_ACTIONS',
      '\n};\nexport const SERVICE_PURPOSES = Object.freeze({ ...__BASE_SERVICE_PURPOSES, chatbot: "chatbot" });\n\nconst CONSENT_ACTIONS',
      'service purposes close');
    patched = mustReplace(patched,
      "  assistant: 'create the assistant database and Worker in your account; the GitHub App and Access application stay yours'\n});",
      "  assistant: 'create the assistant database and Worker in your account; the GitHub App and Access application stay yours',\n  chatbot: " +
      js(CHATBOT_CONSENT_ACTION) + '\n});',
      'consent actions');
    return patched;
  }
  if (file === 'src/ws3-security/cost.mjs') {
    let patched = mustReplace(source, 'export const SERVICE_COST_POLICY = deepFreeze({',
      'const __BASE_COST_POLICY = {', 'cost policy open');
    patched = mustReplace(patched, '\n});\n\nfunction isPlainObject(value) {',
      '\n};\nexport const SERVICE_COST_POLICY = deepFreeze({ ...__BASE_COST_POLICY, chatbot: ' +
      js(CHATBOT_COST_POLICY) + ' });\n\nfunction isPlainObject(value) {',
      'cost policy close');
    return patched;
  }
  if (file === 'src/ws3-security/privacy.mjs') {
    let patched = mustReplace(source, 'export const SERVICE_PRIVACY_POLICY = deepFreeze({',
      'const __BASE_PRIVACY_POLICY = {', 'privacy policy open');
    patched = mustReplace(patched, '\n});\n\n// Audit events',
      '\n};\nexport const SERVICE_PRIVACY_POLICY = deepFreeze({ ...__BASE_PRIVACY_POLICY, chatbot: ' +
      js(CHATBOT_PRIVACY_POLICY) + ' });\n\n// Audit events',
      'privacy policy close');
    return patched;
  }
  throw Object.assign(new Error('No preview patch for ' + file), { code: 'preview_patch_unknown' });
}

/**
 * Copy the repository into a fresh temporary directory and apply the reviewed
 * wiring patch there. Returns the directory and the files it changed.
 */
export function installPreviewCatalogue({ sourceRoot = REPO_ROOT, parent = tmpdir() } = {}) {
  const root = mkdtempSync(join(parent, 'lo-chatbot-preview-'));
  for (const entry of COPY_ENTRIES) {
    cpSync(join(sourceRoot, entry), join(root, entry), { recursive: true });
  }
  const patched = [];
  for (const file of PREVIEW_PATCH_FILES) {
    const target = join(root, file);
    const before = readFileSync(target, 'utf8');
    const after = patchSource(file, before);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, after);
    patched.push(file);
  }
  return Object.freeze({ root, patched: Object.freeze(patched) });
}

export function removePreviewCatalogue(root) {
  rmSync(root, { recursive: true, force: true });
}

/**
 * Run the full chatbot lifecycle in the preview tree and return its evidence.
 * The child process is the real WS4 engine and WS5 manager over the mock
 * providers; it prints one JSON document on stdout.
 */
export function runPreviewLifecycle({
  sourceRoot = REPO_ROOT,
  keep = process.env.LO_KEEP_CHATBOT_PREVIEW === '1',
  timeout = 120000
} = {}) {
  const preview = installPreviewCatalogue({ sourceRoot });
  try {
    const stdout = execFileSync(process.execPath, [join(preview.root, 'tests/ws11-first/preview-lifecycle.mjs')], {
      cwd: preview.root,
      encoding: 'utf8',
      timeout,
      env: { ...process.env, LO_CHATBOT_PREVIEW: '1' }
    });
    const start = stdout.indexOf('{');
    if (start < 0) {
      throw Object.assign(new Error('The preview lifecycle printed no evidence'), { code: 'preview_no_evidence' });
    }
    return Object.freeze({
      root: preview.root,
      patched: preview.patched,
      evidence: JSON.parse(stdout.slice(start))
    });
  } finally {
    if (!keep) removePreviewCatalogue(preview.root);
  }
}
