import { MAX_PAGE_HTML_BYTES } from '../../../../src/ws3-define/render-contract.mjs';
import { stylesheetLink } from '../../../../src/ws3-define/safety.mjs';
// WS27 pure validation: path traversal refusal, exact output/source allowlists,
// malicious link/markup refusal, secret/customer-data scanning and archive size
// limits. No Node built-ins, no network, no writes and no callback invocation.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import {
  WS27_ERROR_CODES as EC,
  WS27_ENGINE_SOURCE_PATHS,
  WS27_ENGINE_SOURCE_SHA256,
  WS27_LIMITS,
  WS27_SOURCE_FIXED_FILES,
  WS27_SOURCE_ROLE_BY_FILE,
  WS27_STATIC_OUTPUT_EXTENSIONS
} from './contract.js';
import { formatWs27Errors, makeWs27Error, Ws27Error, errorFromList } from './errors.js';
import { buildScriptSource, packageJsonSource, packageLockSource } from './templates.js';
import { containsFunction, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';

const encoder = new TextEncoder();
const byteLength = value => encoder.encode(value).length;

// Every file Node or npm executes or takes commands from, pinned to reviewed bytes.
const EXECUTABLE_SOURCE_SHA256 = new Map([
  ...Object.entries(WS27_ENGINE_SOURCE_SHA256),
  ['build.mjs', sha256Hex(buildScriptSource())],
  ['package.json', sha256Hex(packageJsonSource())],
  ['package-lock.json', sha256Hex(packageLockSource())]
]);

const SECRET_PATTERNS = Object.freeze([
  Object.freeze({ reason: 'github_token', pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ }),
  Object.freeze({ reason: 'github_pat', pattern: /github_pat_[A-Za-z0-9_]{20,}/ }),
  Object.freeze({ reason: 'cloudflare_token', pattern: /cf(?:at|ut|k)_[A-Za-z0-9_-]{20,}/ }),
  Object.freeze({ reason: 'origin_ca_key', pattern: /v1\.0-[0-9a-f]{24}-[A-Za-z0-9_-]{16,}/ }),
  Object.freeze({ reason: 'turnstile_secret', pattern: /0x4AAAAAAA[A-Za-z0-9_-]{8,}/ }),
  Object.freeze({ reason: 'aws_access_key', pattern: /AKIA[0-9A-Z]{16}/ }),
  Object.freeze({ reason: 'api_secret_key', pattern: /sk-[A-Za-z0-9]{16,}/ }),
  Object.freeze({ reason: 'private_key', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ }),
  Object.freeze({ reason: 'bearer_token', pattern: /Bearer\s+[A-Za-z0-9._-]{20,}/ }),
  Object.freeze({
    reason: 'labelled_secret',
    pattern: /(?:api[_-]?key|client_secret|token_encryption_key|access_token|auth_token|password)\s*[:=]\s*["'][^"']{8,}["']/i
  })
]);

const CUSTOMER_DATA_PATTERNS = Object.freeze([
  Object.freeze({ reason: 'sql_dump', pattern: /\b(?:INSERT\s+INTO|CREATE\s+TABLE|DROP\s+TABLE|ALTER\s+TABLE)\b/i }),
  Object.freeze({ reason: 'sqlite_database', pattern: /SQLite format 3/ }),
  Object.freeze({ reason: 'submission_record', pattern: /"(?:submissions|form_submissions|formSubmissions|leads|customers|customer_data|orders|email_list|mailing_list)"\s*:/i }),
  Object.freeze({ reason: 'private_customer_field', pattern: /\b(?:customer|client|subscriber)[_-]?(?:email|phone|address|name|id|record|data)\b\s*[:=]/i }),
  Object.freeze({ reason: 'sensitive_personal_field', pattern: /\b(?:ssn|social[_-]?security|credit[_-]?card|card[_-]?number|date[_-]?of[_-]?birth)\b\s*[:=]/i }),
  Object.freeze({ reason: 'form_submission_table', pattern: /(?:^|\n)\s*(?:submission_id|respondent|customer_email|lead_email)\s*[,|]/i })
]);

const CUSTOMER_DATA_PATH = /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.dev\.vars|wrangler\.(?:toml|jsonc?)|[^/]*\.(?:sql|sqlite|sqlite3|db|pem|key|p12|pfx|csv|tsv|log|bak|dump))$/i;
const CUSTOMER_DATA_DIR = /(?:^|\/)(?:submissions|leads|customers|customer-data|private|backups|secrets)(?:\/|$)/i;

const DANGEROUS_TAGS = new Set([
  'script', 'iframe', 'object', 'embed', 'applet', 'frame', 'frameset', 'form', 'input',
  'textarea', 'select', 'option', 'base', 'link', 'img', 'picture', 'source', 'video',
  'audio', 'track', 'svg', 'math', 'canvas', 'template', 'portal', 'noscript'
]);

function pushError(errors, code, path, message) {
  if (errors.some(entry => entry.code === code && entry.path === path)) return;
  errors.push(makeWs27Error({ code, path, message }));
}

export function pathSafetyError(path) {
  if (typeof path !== 'string' || path.length === 0) {
    return { code: EC.unsafePath, message: 'A non-empty relative path string is required' };
  }
  if (path.length > WS27_LIMITS.maxPathLength) {
    return { code: EC.unsafePath, message: 'Path exceeds the maximum length' };
  }
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\\') || path.includes('\0') ||
    /[\u0000-\u001f\u007f]/.test(path) || path.includes('%')) {
    return { code: EC.pathTraversal, message: 'Absolute, encoded or control-character paths are refused' };
  }
  const parts = path.split('/');
  if (parts.some(part => part.length === 0 || part === '.' || part === '..')) {
    return { code: EC.pathTraversal, message: 'Path traversal or empty path segments are refused' };
  }
  if (parts.some(part => !/^[A-Za-z0-9._-]+$/.test(part))) {
    return { code: EC.unsafePath, message: 'Path contains unsupported characters' };
  }
  if (parts.some(part => part.startsWith('.'))) {
    return { code: EC.unsafePath, message: 'Dotfiles and hidden paths are refused' };
  }
  return null;
}

function decodeHtmlEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);?/g, (_, decimal) => {
      const code = Number.parseInt(decimal, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&sol;/gi, '/');
}

function checkUrl(raw, path, label, errors) {
  const decoded = decodeHtmlEntities(raw).trim();
  const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
  if (compact.length === 0) return;
  if (compact.startsWith('//') || decoded.includes('\\') || /[\u0000-\u001f\u007f]/.test(decoded)) {
    pushError(errors, EC.maliciousLink, path, 'Protocol-relative, backslash or control-character URL refused (' + label + ')');
    return;
  }
  if (compact.startsWith('#')) return;
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/.exec(compact);
  if (schemeMatch) {
    if (schemeMatch[1] !== 'mailto') {
      pushError(errors, EC.maliciousLink, path, 'URL scheme is not allowed in static output (' + label + ')');
      return;
    }
    if (!/^mailto:[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(compact)) {
      pushError(errors, EC.maliciousLink, path, 'Mailto link is malformed (' + label + ')');
    }
    return;
  }
  if (!compact.startsWith('/') && !/^[a-z0-9._~-]+(?:\/|$)/i.test(compact)) {
    pushError(errors, EC.maliciousLink, path, 'Unsafe relative URL refused (' + label + ')');
  }
}

function scanHtmlLinks(html, path, errors) {
  const tagPattern = /<([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let tagMatch;
  while ((tagMatch = tagPattern.exec(html)) !== null) {
    const tag = tagMatch[1].toLowerCase();
    const attrs = tagMatch[2];
    if (tagMatch[0].match(/^<link rel="stylesheet" href="site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">$/)) continue;
    if (DANGEROUS_TAGS.has(tag) || tag.startsWith('on')) {
      pushError(errors, EC.forbiddenMarkup, path, 'Disallowed HTML tag or asset element refused: ' + tag);
    }
    if (/(?:^|\s)on[a-z0-9_-]+\s*=/i.test(attrs)) {
      pushError(errors, EC.forbiddenMarkup, path, 'Inline event handler attribute refused');
    }
    if (/(?:^|\s)srcdoc\s*=/i.test(attrs)) {
      pushError(errors, EC.forbiddenMarkup, path, 'srcdoc attribute refused');
    }
    const attrPattern = /(?:^|\s)(href|src|action|formaction|poster|srcset|data|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    let attrMatch;
    while ((attrMatch = attrPattern.exec(attrs)) !== null) {
      const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      if (attrMatch[1].toLowerCase() === 'srcset') {
        for (const candidate of value.split(',')) {
          const url = candidate.trim().split(/\s+/)[0];
          if (url) checkUrl(url, path, 'srcset', errors);
        }
      } else {
        checkUrl(value, path, attrMatch[1].toLowerCase(), errors);
      }
    }
  }
  const stylePattern = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let styleMatch;
  while ((styleMatch = stylePattern.exec(html)) !== null) {
    const css = styleMatch[1];
    if (/@import\b/i.test(css)) {
      pushError(errors, EC.maliciousLink, path, 'CSS @import is refused');
    }
    if (/expression\s*\(/i.test(css)) {
      pushError(errors, EC.forbiddenMarkup, path, 'CSS expression() is refused');
    }
    const urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
    let urlMatch;
    while ((urlMatch = urlPattern.exec(css)) !== null) {
      const value = (urlMatch[1] ?? urlMatch[2] ?? urlMatch[3] ?? '').trim();
      checkUrl(value, path, 'css url()', errors);
    }
  }
}

export function scanStandaloneContent(path, content) {
  const errors = [];
  if (CUSTOMER_DATA_PATH.test(path) || CUSTOMER_DATA_DIR.test(path)) {
    pushError(errors, EC.customerDataDetected, path, 'Customer-data, secret or backup file path refused');
  }
  for (const entry of SECRET_PATTERNS) {
    if (entry.pattern.test(content)) {
      pushError(errors, EC.secretDetected, path, 'Secret-like token or credential refused (' + entry.reason + ')');
    }
  }
  for (const entry of CUSTOMER_DATA_PATTERNS) {
    if (entry.pattern.test(content)) {
      pushError(errors, EC.customerDataDetected, path, 'Customer/private data pattern refused (' + entry.reason + ')');
    }
  }
  const lowerPath = String(path).toLowerCase();
  if (lowerPath.endsWith('.html') || lowerPath.endsWith('.htm')) {
    scanHtmlLinks(content, path, errors);
  }
  return Object.freeze(errors);
}

function staticExtension(path) {
  const match = /\.([A-Za-z0-9]+)$/.exec(path);
  return match ? match[1].toLowerCase() : '';
}

export function validateStandaloneOutputFiles(files, { expectedLocalPaths } = {}) {
  const errors = [];
  if (!Array.isArray(files) || files.length === 0) {
    pushError(errors, EC.emptyOutput, 'files', 'At least one static output file is required');
  } else {
    if (files.length > WS27_LIMITS.maxStaticFiles) {
      pushError(errors, EC.tooManyFiles, 'files', 'Static output exceeds the 128 file limit');
    }
    const expected = Array.isArray(expectedLocalPaths) ? new Set(expectedLocalPaths) : null;
    const seen = new Set();
    let total = 0;
    let hasIndex = false;
    const records = [];
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const label = 'files[' + index + ']';
      if (!isPlainObject(file) || typeof file.path !== 'string' || typeof file.content !== 'string' ||
        containsFunction(file)) {
        pushError(errors, EC.invalidOptions, label, 'Static output entry must contain only path and text content');
        continue;
      }
      const path = file.path;
      const pathError = pathSafetyError(path);
      if (pathError) {
        pushError(errors, pathError.code, path, pathError.message);
        continue;
      }
      if (seen.has(path)) {
        pushError(errors, EC.duplicatePath, path, 'Duplicate output path refused');
        continue;
      }
      seen.add(path);
      const ext = staticExtension(path);
      if (!WS27_STATIC_OUTPUT_EXTENSIONS.includes(ext)) {
        pushError(errors, EC.unauthorizedAsset, path, 'Output extension is not in the static output allowlist');
        continue;
      }
      if (expected && !expected.has(path)) {
        pushError(errors, EC.outputNotAllowed, path, 'Output path is not in the approved preview manifest allowlist');
      }
      const bytes = byteLength(file.content);
      if (ext === 'html' && bytes > MAX_PAGE_HTML_BYTES) {
        pushError(errors, EC.fileTooLarge, path, 'Static HTML exceeds the page byte limit');
      }
      if (bytes > WS27_LIMITS.maxStaticFileBytes) {
        pushError(errors, EC.fileTooLarge, path, 'Static output file exceeds the 2 MiB limit');
      }
      total += bytes;
      if (file.sha256 !== undefined && file.sha256 !== sha256Hex(file.content)) {
        pushError(errors, EC.outputMismatch, path, 'Output file SHA-256 does not match its content');
      }
      if (file.bytes !== undefined && file.bytes !== bytes) {
        pushError(errors, EC.outputMismatch, path, 'Output file byte count does not match its content');
      }
      for (const finding of scanStandaloneContent(path, file.content)) errors.push(finding);
      if (path.endsWith('.css') && (path !== 'site.css' ||
          /[<>\\]|@import|@font-face|url\s*\(|expression\s*\(/i.test(file.content))) {
        pushError(errors, EC.unsafePath, path, 'Only the generated local stylesheet is allowed');
      }
      if (path === 'index.html') hasIndex = true;
      records.push(Object.freeze({
        path,
        sha256: sha256Hex(file.content),
        bytes
      }));
    }
    const stylesheet = records.find(record => record.path === 'site.css');
    for (const file of files) {
      if (typeof file?.content !== 'string' || typeof file.path !== 'string' || !file.path.endsWith('.html')) continue;
      if (!stylesheet && !/<link\b/i.test(file.content)) continue;
      const expectedLink = stylesheet && stylesheetLink('public/' + file.path, stylesheet.sha256);
      if (!expectedLink || !file.content.includes(expectedLink) ||
          file.content.indexOf(expectedLink) > file.content.indexOf('</head>') ||
          /<style\b|<link\b/i.test(file.content.replace(expectedLink, ''))) {
        pushError(errors, EC.outputMismatch, file.path, 'Expected exactly one matching local stylesheet');
      }
    }
    if (!hasIndex) pushError(errors, EC.missingIndex, 'files', 'Static output must include index.html at its top level');
    if (expected) {
      for (const expectedPath of expected) {
        if (!seen.has(expectedPath)) {
          pushError(errors, EC.outputMismatch, expectedPath, 'Approved preview output file is missing');
        }
      }
    }
    if (total > WS27_LIMITS.maxStaticTotalBytes) {
      pushError(errors, EC.archiveTooLarge, 'files', 'Static output total size exceeds the 8 MiB limit');
    }
    const frozenErrors = Object.freeze(errors);
    return freezeDeep({
      ok: frozenErrors.length === 0,
      errors: frozenErrors,
      formattedErrors: formatWs27Errors(frozenErrors),
      files: records
    });
  }
  const frozenErrors = Object.freeze(errors);
  return freezeDeep({
    ok: false,
    errors: frozenErrors,
    formattedErrors: formatWs27Errors(frozenErrors),
    files: []
  });
}

export function validateStandaloneSourceFiles(files, { enginePaths = WS27_ENGINE_SOURCE_PATHS } = {}) {
  const errors = [];
  const engineSet = new Set(enginePaths);
  const fixedSet = new Set(WS27_SOURCE_FIXED_FILES);
  const allowed = new Set([...fixedSet, ...engineSet]);
  if (!Array.isArray(files) || files.length === 0) {
    pushError(errors, EC.emptyOutput, 'files', 'Source files are required');
  } else {
    if (files.length > WS27_LIMITS.maxSourceFiles) {
      pushError(errors, EC.tooManyFiles, 'files', 'Source archive exceeds the 128 file limit');
    }
    const seen = new Set();
    let total = 0;
    let engineTotal = 0;
    const records = [];
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const label = 'files[' + index + ']';
      if (!isPlainObject(file) || typeof file.path !== 'string' || typeof file.content !== 'string' ||
        containsFunction(file)) {
        pushError(errors, EC.invalidOptions, label, 'Source entry must contain only path and text content');
        continue;
      }
      const path = file.path;
      const pathError = pathSafetyError(path);
      if (pathError) {
        pushError(errors, pathError.code, path, pathError.message);
        continue;
      }
      if (seen.has(path)) {
        pushError(errors, EC.duplicatePath, path, 'Duplicate source path refused');
        continue;
      }
      seen.add(path);
      if (!allowed.has(path)) {
        pushError(errors, EC.unauthorizedSourcePath, path, 'Source path is not in the standalone source allowlist');
        continue;
      }
      const isEngine = engineSet.has(path);
      const bytes = byteLength(file.content);
      if (bytes > WS27_LIMITS.maxSourceFileBytes || (isEngine && bytes > WS27_LIMITS.maxEngineFileBytes)) {
        pushError(errors, EC.fileTooLarge, path, 'Source file exceeds the size limit');
      }
      total += bytes;
      if (isEngine) engineTotal += bytes;
      if (!isEngine) {
        for (const finding of scanStandaloneContent(path, file.content)) errors.push(finding);
      }
      const digest = sha256Hex(file.content);
      if ((isEngine || EXECUTABLE_SOURCE_SHA256.has(path)) && EXECUTABLE_SOURCE_SHA256.get(path) !== digest) {
        pushError(errors, EC.engineSourceMismatch, path, 'Executable source does not match its reviewed SHA-256 pin');
      }
      records.push(Object.freeze({
        path,
        role: WS27_SOURCE_ROLE_BY_FILE[path] ?? (isEngine ? 'engine' : 'source'),
        sha256: digest,
        bytes
      }));
    }
    if (total > WS27_LIMITS.maxSourceTotalBytes) {
      pushError(errors, EC.archiveTooLarge, 'files', 'Source archive total size exceeds the 4 MiB limit');
    }
    if (engineTotal > WS27_LIMITS.maxEngineTotalBytes) {
      pushError(errors, EC.archiveTooLarge, 'engineSources', 'Engine source total size exceeds the 2 MiB limit');
    }
    for (const required of fixedSet) {
      if (!seen.has(required)) pushError(errors, EC.outputMismatch, required, 'Required source file is missing');
    }
    for (const required of engineSet) {
      if (!seen.has(required)) pushError(errors, EC.engineSourceMismatch, required, 'Required engine source file is missing');
    }
    const frozenErrors = Object.freeze(errors);
    return freezeDeep({
      ok: frozenErrors.length === 0,
      errors: frozenErrors,
      formattedErrors: formatWs27Errors(frozenErrors),
      files: records
    });
  }
  const frozenErrors = Object.freeze(errors);
  return freezeDeep({
    ok: false,
    errors: frozenErrors,
    formattedErrors: formatWs27Errors(frozenErrors),
    files: []
  });
}

export function assertValidOutputFiles(files, options) {
  const result = validateStandaloneOutputFiles(files, options);
  if (!result.ok) {
    throw errorFromList(result.errors, result.errors[0]?.code ?? EC.outputNotAllowed,
      'Standalone static output validation failed');
  }
  return result;
}

export function assertValidSourceFiles(files, options) {
  const result = validateStandaloneSourceFiles(files, options);
  if (!result.ok) {
    throw errorFromList(result.errors, result.errors[0]?.code ?? EC.unauthorizedSourcePath,
      'Standalone source validation failed');
  }
  return result;
}

export function wrapperError(error) {
  if (error instanceof Ws27Error) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : EC.unexpectedError;
  const raw = typeof error?.message === 'string' && error.message.length > 0 && error.message.length <= 240
    ? error.message
    : 'Standalone export operation failed';
  return new Ws27Error(code, raw, [makeWs27Error({ code, message: raw })]);
}
