// WS3-DEFINE safety contract: escaped content, validated URLs, closed classes,
// secret scanning and rendered HTML allowlist (hub #313, work thread #318).
//
// Pure contract helpers only: no Node built-ins, no network, no DOM mutation,
// no provider or export callback. Verification: tests/ws3-define-check.mjs

import {
  ROUTE_RULES,
  CSP_CONTRACT,
  ASSET_RULES,
  MODULE_IDS,
  validateInstanceId,
  sha256Hex
} from '../ws2-define/index.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

export function normalizeText(value) {
  return String(value).trim().replace(/\s+/g, ' ');
}

export function escapeHtml(value) {
  if (typeof value !== 'string') throw new Error('escapeHtml expects a string');
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

export const SECRET_PATTERNS = Object.freeze([
  Object.freeze({ code: 'github_token', pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ }),
  Object.freeze({ code: 'github_pat', pattern: /github_pat_[A-Za-z0-9_]{20,}/ }),
  Object.freeze({ code: 'private_key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ }),
  Object.freeze({
    code: 'labelled_secret',
    pattern: /(?:client_secret|token_encryption_key|api_token|password|secret)\s*[:=]\s*["'][^"']+/i
  }),
  Object.freeze({ code: 'bearer_token', pattern: /Bearer\s+[A-Za-z0-9._-]{20,}/ })
]);

export function scanSecrets(value) {
  const findings = [];
  const seen = new WeakSet();
  const visit = (current, path) => {
    if (typeof current === 'string') {
      for (const entry of SECRET_PATTERNS) {
        if (entry.pattern.test(current)) findings.push(Object.freeze({ code: 'secret_detected', reason: entry.code, path }));
      }
      return;
    }
    if (!current || typeof current !== 'object') return;
    if (seen.has(current)) return;
    seen.add(current);
    if (Array.isArray(current)) {
      current.forEach((item, index) => visit(item, path + '[' + index + ']'));
      return;
    }
    for (const [key, item] of Object.entries(current)) visit(item, path + '.' + key);
  };
  visit(value, '$');
  return findings;
}

export function validateNoSecrets(value, { path = '$' } = {}) {
  const findings = scanSecrets(value).map(finding =>
    error('secret_detected', path + finding.path.slice(1), 'Secret-like value or token is not allowed (' + finding.reason + ')')
  );
  return Object.freeze({ ok: findings.length === 0, errors: Object.freeze(findings) });
}

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const SAFE_TEXT_PATTERNS = Object.freeze([
  Object.freeze({ code: 'forbidden_markup', pattern: /[<>]/ }),
  Object.freeze({ code: 'forbidden_scheme', pattern: /(?:javascript|vbscript|data)\s*:/i }),
  Object.freeze({ code: 'forbidden_event_handler', pattern: /\bon[a-z]+\s*=/i }),
  Object.freeze({ code: 'forbidden_template_syntax', pattern: /\{\{|\}\}|\$\{/ }),
  Object.freeze({ code: 'forbidden_css_injection', pattern: /expression\s*\(|url\s*\(|@import|behavior\s*:/i }),
  Object.freeze({ code: 'forbidden_url_in_copy', pattern: /\b(?:https?|ftp):\/\//i }),
  Object.freeze({ code: 'forbidden_class_syntax', pattern: /\bclass\s*=/i })
]);

export function validateSafeText(value, {
  path = '',
  minChars = 0,
  maxChars = 100000,
  allowEmpty = true
} = {}) {
  const errors = [];
  if (typeof value !== 'string') {
    return Object.freeze({ ok: false, value: '', errors: Object.freeze([error('not_text', path, 'Value must be plain text')]) });
  }
  if (CONTROL_CHARS.test(value)) errors.push(error('control_character', path, 'Control characters are not allowed'));
  const normalized = normalizeText(value);
  if (!normalized) {
    if (!allowEmpty) errors.push(error('text_required', path, 'Text is required'));
  } else {
    if (normalized.length < minChars) errors.push(error('text_too_short', path, 'Text is shorter than the minimum'));
    if (normalized.length > maxChars) errors.push(error('text_too_long', path, 'Text exceeds ' + maxChars + ' characters'));
  }
  for (const entry of SAFE_TEXT_PATTERNS) {
    if (entry.pattern.test(normalized)) errors.push(error(entry.code, path, 'Unsafe content rejected: ' + entry.code));
  }
  for (const finding of scanSecrets(normalized)) {
    errors.push(error('secret_detected', path, 'Secret-like value rejected (' + finding.reason + ')'));
  }
  return Object.freeze({ ok: errors.length === 0, value: normalized, errors: Object.freeze(errors) });
}

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/;

export function validateEmailAddress(value, {
  path = '',
  maxChars = 254,
  allowEmpty = false
} = {}) {
  const errors = [];
  if (typeof value !== 'string') {
    return Object.freeze({ ok: false, value: '', errors: Object.freeze([error('invalid_email', path, 'Email must be text')]) });
  }
  if (CONTROL_CHARS.test(value)) errors.push(error('invalid_email', path, 'Email must not contain control characters'));
  const normalized = normalizeText(value);
  if (!normalized) {
    if (!allowEmpty) errors.push(error('email_required', path, 'Email is required'));
    return Object.freeze({ ok: errors.length === 0, value: '', errors: Object.freeze(errors) });
  }
  if (normalized.length > maxChars) errors.push(error('email_too_long', path, 'Email exceeds ' + maxChars + ' characters'));
  if (/[<>"'\\\s]/.test(normalized) || normalized.includes('..')) {
    errors.push(error('invalid_email', path, 'Email contains forbidden characters'));
  } else if (!EMAIL_PATTERN.test(normalized)) {
    errors.push(error('invalid_email', path, 'Email is not valid'));
  }
  for (const finding of scanSecrets(normalized)) {
    errors.push(error('secret_detected', path, 'Secret-like value rejected (' + finding.reason + ')'));
  }
  return Object.freeze({ ok: errors.length === 0, value: normalized, errors: Object.freeze(errors) });
}

function isValidWorkerLabel(label) {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label);
}

function isValidWorkerUrl(value) {
  if (typeof value !== 'string' || value.length > 260) return false;
  if (!value.startsWith('https://') || value.includes('@') || value.includes(':443')) return false;
  const host = value.slice('https://'.length);
  if (!host.endsWith('.workers.dev')) return false;
  const labels = host.slice(0, -'.workers.dev'.length).split('.');
  if (labels.length !== 2) return false;
  return labels.every(isValidWorkerLabel);
}

export const URL_KINDS = Object.freeze([
  'route',
  'fragment',
  'mailto',
  'worker-url',
  'form-action',
  'turnstile-script'
]);

export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
export const FORM_SITEKEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function validateUrl(value, { kind, path = '' } = {}) {
  const errors = [];
  if (!URL_KINDS.includes(kind)) {
    return Object.freeze({
      ok: false,
      kind,
      errors: Object.freeze([error('unsupported_url_kind', path, 'Unsupported URL kind: ' + String(kind))])
    });
  }
  if (typeof value !== 'string' || value.length === 0) {
    return Object.freeze({ ok: false, kind, errors: Object.freeze([error('invalid_url', path, 'URL must be non-empty text')]) });
  }
  if (value.length > 2048) errors.push(error('url_too_long', path, 'URL exceeds 2048 characters'));
  if (/[\s\u0000-\u001f\u007f<>"'\\]/.test(value)) {
    errors.push(error('invalid_url_characters', path, 'URL contains whitespace, control or forbidden characters'));
  }
  for (const finding of scanSecrets(value)) {
    errors.push(error('secret_detected', path, 'Secret-like value rejected in URL (' + finding.reason + ')'));
  }
  if (errors.length === 0) {
    if (kind === 'route') {
      if (!ROUTE_RULES.allowedUrlPaths.includes(value)) {
        errors.push(error('route_not_allowlisted', path, 'Route is not in the static allowlist'));
      }
    } else if (kind === 'fragment') {
      if (!/^#(?:main|lo-[a-f0-9]{12})$/.test(value)) {
        errors.push(error('invalid_fragment', path, 'Fragment must be #main or #lo-<12 hex>'));
      }
    } else if (kind === 'mailto') {
      if (!value.startsWith('mailto:')) {
        errors.push(error('invalid_mailto', path, 'mailto link must use lowercase mailto:'));
      } else {
        const address = value.slice('mailto:'.length);
        if (/[?#,%]/.test(address)) {
          errors.push(error('invalid_mailto', path, 'mailto link must not include query, headers, fragments or multiple recipients'));
        } else {
          const email = validateEmailAddress(address, { path });
          for (const entry of email.errors) errors.push(error('invalid_mailto', path, entry.message));
        }
      }
    } else if (kind === 'worker-url') {
      if (!isValidWorkerUrl(value)) errors.push(error('invalid_worker_url', path, 'Worker URL must be https://<label>.<label>.workers.dev'));
    } else if (kind === 'form-action') {
      if (!value.endsWith('/submit') || !isValidWorkerUrl(value.slice(0, -'/submit'.length))) {
        errors.push(error('invalid_form_action', path, 'Form action must be a validated worker URL plus /submit'));
      }
    } else if (kind === 'turnstile-script') {
      if (value !== TURNSTILE_SCRIPT_URL) {
        errors.push(error('invalid_turnstile_url', path, 'Only the fixed Turnstile API script URL is allowed'));
      }
    }
  }
  return Object.freeze({
    ok: errors.length === 0,
    kind,
    value: errors.length === 0 ? value : undefined,
    errors: Object.freeze(errors)
  });
}

export function validateContactFormAttachment(input, { path = 'contactForm' } = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([error('invalid_contact_form', path, 'Contact form attachment must be an object')])
    });
  }
  for (const key of Object.keys(input)) {
    if (!['workerUrl', 'sitekey'].includes(key)) {
      errors.push(error('unknown_contact_form_field', path + '.' + key, 'Unknown contact form field: ' + key));
    }
  }
  if (input.workerUrl === undefined) {
    errors.push(error('worker_url_required', path + '.workerUrl', 'Validated workerUrl is required'));
  } else {
    const worker = validateUrl(input.workerUrl, { kind: 'worker-url', path: path + '.workerUrl' });
    errors.push(...worker.errors);
  }
  if (input.sitekey === undefined) {
    errors.push(error('sitekey_required', path + '.sitekey', 'Turnstile sitekey is required'));
  } else if (typeof input.sitekey !== 'string' || !FORM_SITEKEY_PATTERN.test(input.sitekey)) {
    errors.push(error('invalid_sitekey', path + '.sitekey', 'Sitekey must be 8-64 letters, digits, underscore or hyphen'));
  } else if (validateNoSecrets(input.sitekey).errors.length > 0) {
    errors.push(error('secret_detected', path + '.sitekey', 'Sitekey must not look like a secret'));
  }
  return Object.freeze({
    ok: errors.length === 0,
    value: errors.length === 0 ? Object.freeze({ workerUrl: input.workerUrl, sitekey: input.sitekey }) : undefined,
    errors: Object.freeze(errors)
  });
}

export const ALLOWED_CLASSES = Object.freeze([
  'lo-root',
  'lo-skip',
  'lo-header',
  'lo-header-bar',
  'lo-header-centered',
  'lo-main',
  'lo-footer',
  'lo-footer-minimal',
  'lo-footer-columns',
  'lo-nav',
  'lo-brand',
  'lo-hero',
  'lo-hero-editorial',
  'lo-hero-split',
  'lo-services',
  'lo-services-stack',
  'lo-services-grid',
  'lo-about',
  'lo-about-prose',
  'lo-about-split',
  'lo-contact',
  'lo-contact-direct',
  'lo-contact-form',
  'lo-cta',
  'lo-cta-inline',
  'lo-cta-band',
  'lo-section',
  'lo-container',
  'lo-eyebrow',
  'lo-heading',
  'lo-copy',
  'lo-list',
  'lo-card',
  'lo-grid',
  'lo-stack',
  'lo-panel',
  'lo-facts',
  'lo-action',
  'lo-actions',
  'lo-form',
  'lo-form-field',
  'lo-form-note',
  'lo-form-error',
  'lo-prose',
  'lo-columns',
  'lo-visually-hidden',
  'lo-content'
]);

const ALLOWED_CLASS_SET = new Set(ALLOWED_CLASSES);

export function validateClassTokens(input, { path = 'classes', allowEmpty = false } = {}) {
  const errors = [];
  let tokens;
  if (typeof input === 'string') tokens = input.trim() ? input.trim().split(/\s+/) : [];
  else if (Array.isArray(input)) tokens = input;
  else {
    return Object.freeze({
      ok: false,
      classes: Object.freeze([]),
      errors: Object.freeze([error('invalid_classes', path, 'Classes must be a list or space-separated string')])
    });
  }
  if (tokens.length === 0 && !allowEmpty) {
    errors.push(error('classes_required', path, 'At least one allowlisted class is required'));
  }
  const seen = new Set();
  const classes = [];
  for (const token of tokens) {
    if (typeof token !== 'string' || !/^lo-[a-z0-9-]+$/.test(token)) {
      errors.push(error('invalid_class_name', path, 'Class must match lo-[a-z0-9-]+'));
      continue;
    }
    if (seen.has(token)) {
      errors.push(error('duplicate_class', path, 'Duplicate class: ' + token));
      continue;
    }
    seen.add(token);
    if (!ALLOWED_CLASS_SET.has(token)) {
      errors.push(error('class_not_allowlisted', path, 'Class is not in the closed allowlist: ' + token));
      continue;
    }
    classes.push(token);
  }
  return Object.freeze({ ok: errors.length === 0, classes: Object.freeze(classes), errors: Object.freeze(errors) });
}

export const ALLOWED_HTML_TAGS = Object.freeze([
  'html', 'head', 'meta', 'title', 'style', 'body',
  'header', 'nav', 'main', 'section', 'article',
  'h1', 'h2', 'h3', 'p', 'ul', 'li',
  'a', 'div', 'span', 'footer',
  'details', 'summary',
  'form', 'label', 'input', 'textarea', 'button'
]);

const VOID_TAGS = new Set(['meta', 'input']);
const ALLOWED_HTML_ATTRIBUTES = new Set([
  'lang', 'charset', 'name', 'content', 'http-equiv', 'rel',
  'href', 'id', 'class', 'type', 'for', 'action', 'method',
  'autocomplete', 'required', 'maxlength', 'rows', 'src', 'async', 'defer',
  'data-sitekey', 'data-lo-scope', 'aria-label', 'aria-current', 'role'
]);
const ALLOWED_ROLES = new Set(['banner', 'navigation', 'main', 'contentinfo', 'region', 'status', 'alert', 'form']);
const ALLOWED_FORM_IDS = new Set(['lo-name', 'lo-email', 'lo-message', 'lo-form-sent', 'lo-form-error']);
const META_NAMES = new Set(['viewport', 'description']);
const FIELD_NAMES = new Set(['name', 'email', 'message']);
const INPUT_TYPES = new Set(['text', 'email', 'submit']);
const CSP_DIRECTIVES = new Set([
  'default-src', 'style-src', 'script-src', 'connect-src', 'base-uri', 'form-action', 'frame-src'
]);

export function utf8ByteLength(value) {
  let bytes = 0;
  for (const character of String(value)) {
    const codePoint = character.codePointAt(0);
    bytes += codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export const TURNSTILE_SCRIPT_TAG =
  '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>';

function decodeBasicEntities(value) {
  return value
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function hasValidStylesheetBytes(file) {
  return file?.path === 'public/site.css' && file.localPath === 'site.css' &&
    file.kind === 'stylesheet' && file.contentType === 'text/css; charset=utf-8' &&
    typeof file.content === 'string' && sha256Hex(file.content) === file.sha256 &&
    utf8ByteLength(file.content) === file.bytes;
}

export function stylesheetLink(path, hash) {
  const depth = path.split('/').length - 2;
  const integrity = btoa(String.fromCharCode(...hash.match(/../g).map(pair => parseInt(pair, 16))));
  return '<link rel="stylesheet" href="' + '../'.repeat(depth) + 'site.css" integrity="sha256-' + integrity + '">';
}

function validateCspContent(content, { contactForm, workerOrigin, path, linked }) {
  const errors = [];
  const decoded = decodeBasicEntities(content);
  const parts = decoded.split(';').map(part => part.trim()).filter(Boolean);
  const directives = new Map();
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    const name = tokens.shift();
    if (!CSP_DIRECTIVES.has(name)) {
      errors.push(error('csp_directive_not_allowed', path, 'CSP directive not allowed: ' + name));
      continue;
    }
    if (directives.has(name)) errors.push(error('csp_duplicate_directive', path, 'Duplicate CSP directive: ' + name));
    directives.set(name, tokens);
  }
  const allowedOrigins = new Set([
    "'self'",
    "'none'",
    "'unsafe-inline'",
    'https://static.cloudflareinsights.com',
    'https://cloudflareinsights.com'
  ]);
  if (contactForm) {
    allowedOrigins.add('https://challenges.cloudflare.com');
    if (workerOrigin) allowedOrigins.add(workerOrigin);
  }
  for (const [name, tokens] of directives) {
    for (const token of tokens) {
      if (!allowedOrigins.has(token)) {
        errors.push(error('csp_origin_not_allowed', path, 'CSP origin/token not allowed: ' + token));
      }
      if (token === "'unsafe-eval'" || token === '*' || token === 'http:' || token === 'https:') {
        errors.push(error('csp_unsafe_token', path, 'Unsafe CSP token: ' + token));
      }
    }
    if (name === 'script-src' && tokens.includes("'unsafe-inline'")) {
      errors.push(error('csp_unsafe_script', path, 'script-src must not allow unsafe-inline'));
    }
  }
  const required = [
    ['default-src', ["'none'"]],
    ['style-src', [linked ? "'self'" : "'unsafe-inline'"]],
    ['base-uri', ["'none'"]]
  ];
  for (const [name, expected] of required) {
    const tokens = directives.get(name);
    if (!tokens || tokens.join(' ') !== expected.join(' ')) {
      errors.push(error('csp_required_directive', path, 'CSP must include ' + name + ' ' + expected.join(' ')));
    }
  }
  const scriptTokens = directives.get('script-src') ?? [];
  if (!scriptTokens.includes('https://static.cloudflareinsights.com')) {
    errors.push(error('csp_script_origin_missing', path, 'script-src must keep the Cloudflare insights origin'));
  }
  if (contactForm && !scriptTokens.includes('https://challenges.cloudflare.com')) {
    errors.push(error('csp_turnstile_origin_missing', path, 'Contact form requires the Turnstile script origin'));
  }
  const formAction = directives.get('form-action');
  if (!contactForm) {
    if (!formAction || formAction.join(' ') !== "'none'") {
      errors.push(error('csp_form_action_invalid', path, "form-action must be 'none' without a contact form"));
    }
  } else if (workerOrigin) {
    if (!formAction || formAction.length !== 1 || formAction[0] !== workerOrigin) {
      errors.push(error('csp_form_action_invalid', path, 'form-action must equal the validated worker URL'));
    }
  }
  return errors;
}

function parseAttributes(source, path) {
  const errors = [];
  const attributes = [];
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let lastIndex = 0;
  for (const match of source.matchAll(pattern)) {
    const between = source.slice(lastIndex, match.index);
    if (between.trim() !== '') errors.push(error('malformed_attribute', path, 'Malformed attribute syntax'));
    lastIndex = match.index + match[0].length;
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4];
    attributes.push({ name, value });
  }
  if (source.slice(lastIndex).trim() !== '') errors.push(error('malformed_attribute', path, 'Malformed trailing attribute syntax'));
  return { attributes, errors };
}

export function validateRenderedHtml(html, {
  contactForm = false,
  requireCsp = true,
  pagePath,
  stylesheetHash,
  maxBytes = 32768
} = {}) {
  const errors = [];
  if (typeof html !== 'string' || html.length === 0) {
    return Object.freeze({ ok: false, bytes: 0, errors: Object.freeze([error('invalid_html', 'html', 'Rendered HTML must be a non-empty string')]) });
  }
  const bytes = utf8ByteLength(html);
  if (bytes > maxBytes) errors.push(error('html_too_large', 'html', 'Rendered HTML exceeds ' + maxBytes + ' UTF-8 bytes'));
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(html)) {
    errors.push(error('control_character', 'html', 'Rendered HTML contains control characters'));
  }
  for (const finding of scanSecrets(html)) {
    errors.push(error('secret_detected', 'html' + finding.path.slice(1), 'Secret-like value rejected (' + finding.reason + ')'));
  }
  if (html.includes('<!--')) errors.push(error('html_comment_forbidden', 'html', 'HTML comments are not allowed'));

  // Check text bodies before extracting permitted styles and scripts.
  for (const match of html.matchAll(/<(title|textarea)(?=[\t\n\f\r />])[^<>]*>[^<]*/gi)) {
    const end = match.index + match[0].length;
    const closing = html.slice(end).match(/^<\/(title|textarea)\s*>/i);
    if (closing?.[1].toLowerCase() !== match[1].toLowerCase()) {
      errors.push(error('unescaped_text_markup', 'html', 'Text elements must contain only escaped text'));
    }
  }
  let working = html;
  // Only one exact Turnstile tag is allowed, and only with a validated form.
  let turnstileCount = 0;
  if (working.includes(TURNSTILE_SCRIPT_TAG)) {
    turnstileCount = working.split(TURNSTILE_SCRIPT_TAG).length - 1;
    working = working.split(TURNSTILE_SCRIPT_TAG).join('');
  }
  if (/<\/?script\b/i.test(working) || turnstileCount > 0) {
    const validTurnstile = contactForm && turnstileCount === 1 && !/<\/?script\b/i.test(working);
    if (!validTurnstile) errors.push(error('script_not_allowed', 'html', 'Scripts are not allowed except one exact validated Turnstile tag with contactForm'));
  }

  const link = /<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/;
  const linked = link.test(working);
  if (linked) {
    const tag = working.match(link)[0];
    const position = working.indexOf(tag);
    const validPath = typeof pagePath === 'string' && /^public\/(?:[a-z0-9-]+\/){0,2}[a-z0-9-]+\.html$/.test(pagePath);
    if (position < working.indexOf('<head>') || position > working.indexOf('</head>') ||
        (stylesheetHash !== undefined && (!validPath || !/^[a-f0-9]{64}$/.test(stylesheetHash) ||
          tag !== stylesheetLink(pagePath, stylesheetHash)))) {
      errors.push(error('invalid_stylesheet', 'link', 'Expected the exact local stylesheet in the head'));
    }
    working = working.replace(tag, '');
  }
  const styleBlocks = [];
  working = working.replace(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi, (match, attributes, content) => {
    if (attributes.trim() !== '') errors.push(error('style_attributes_forbidden', 'style', 'Style element must not have attributes'));
    styleBlocks.push(content);
    return '';
  });
  if (/<\/?style\b/i.test(working)) errors.push(error('malformed_style_element', 'style', 'Malformed style element'));
  for (const css of styleBlocks) {
    if (css.includes('<') || css.includes('>')) errors.push(error('style_markup_forbidden', 'style', 'Style content must not contain markup characters'));
    if (/<\/style/i.test(css)) errors.push(error('forbidden_style_terminator', 'style', 'Style terminator is forbidden'));
    if (/@import\b/i.test(css)) errors.push(error('forbidden_at_import', 'style', '@import is forbidden'));
    if (/@font-face\b/i.test(css)) errors.push(error('forbidden_font_face', 'style', '@font-face is forbidden'));
    if (/url\s*\(/i.test(css)) errors.push(error('forbidden_url', 'style', 'url() is forbidden'));
    if (/expression\s*\(/i.test(css)) errors.push(error('forbidden_expression', 'style', 'expression() is forbidden'));
    if (/javascript\s*:/i.test(css)) errors.push(error('forbidden_javascript_uri', 'style', 'javascript: is forbidden'));
    if (/behavior\s*:/i.test(css)) errors.push(error('forbidden_behavior', 'style', 'behavior: is forbidden'));
    if (/!important\b/i.test(css)) errors.push(error('forbidden_important', 'style', '!important is forbidden'));
    if (css.includes('\\')) errors.push(error('forbidden_escape', 'style', 'Backslash escapes are forbidden'));
  }

  if (!/^<!doctype html>/i.test(working)) errors.push(error('doctype_required', 'html', 'Document must begin with <!doctype html>'));
  working = working.replace(/^<!doctype html>/i, '');

  const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>/g;
  let cursor = 0;
  const tagCounts = {};
  const stack = [];
  const seenClasses = new Set();
  const cspContents = [];
  const formActions = [];
  let hasPostMethod = false;
  const sitekeys = [];
  const scopeIds = [];
  let hasCharset = false;
  let hasViewport = false;
  let hasDescription = false;

  const checkText = segment => {
    if (!segment) return;
    if (/[<>]/.test(segment)) errors.push(error('unescaped_text_markup', 'html', 'Text contains raw < or >; escape content'));
    if (/&(?!(?:amp|lt|gt|quot|#39|#x[0-9a-fA-F]+|#\d+);)/.test(segment)) {
      errors.push(error('unescaped_text_ampersand', 'html', 'Text contains an unescaped ampersand'));
    }
  };

  for (const match of working.matchAll(tagPattern)) {
    checkText(working.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    const raw = match[0];
    const closing = raw.startsWith('</');
    const tag = match[1].toLowerCase();
    const attributeSource = match[2] ?? '';
    const parent = stack.at(-1);
    if ((parent === 'title' || parent === 'textarea') && !(closing && tag === parent)) {
      checkText(raw);
      continue;
    }
    if (!ALLOWED_HTML_TAGS.includes(tag)) {
      errors.push(error('tag_not_allowed', tag, 'HTML tag not allowed: ' + tag));
      continue;
    }
    if (closing) {
      if (attributeSource.trim() !== '') errors.push(error('malformed_closing_tag', tag, 'Closing tag must not have attributes'));
      const top = stack.pop();
      if (top !== tag) errors.push(error('mismatched_tag', tag, 'Mismatched closing tag: ' + tag));
      continue;
    }
    tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
    if (!VOID_TAGS.has(tag) && (!raw.endsWith('/>') || tag === 'title' || tag === 'textarea')) stack.push(tag);
    const parsed = parseAttributes(attributeSource, tag);
    errors.push(...parsed.errors);
    const names = new Set();
    let cspContent = null;
    let httpEquiv = null;
    let isSubmitButton = false;
    for (const attribute of parsed.attributes) {
      const name = attribute.name;
      const value = attribute.value;
      if (names.has(name)) errors.push(error('duplicate_attribute', tag, 'Duplicate attribute: ' + name));
      names.add(name);
      if (name.startsWith('on') || name === 'style' || name === 'srcdoc') {
        errors.push(error('attribute_not_allowed', tag + '.' + name, 'Unsafe attribute not allowed: ' + name));
        continue;
      }
      if (!ALLOWED_HTML_ATTRIBUTES.has(name)) {
        errors.push(error('attribute_not_allowed', tag + '.' + name, 'Attribute not allowed: ' + name));
        continue;
      }
      if (value === undefined) {
        if (!['required', 'async', 'defer'].includes(name)) {
          errors.push(error('attribute_value_required', tag + '.' + name, 'Attribute requires a value: ' + name));
        }
        continue;
      }
      if (name === 'lang') {
        if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(value)) errors.push(error('invalid_lang', tag + '.lang', 'Invalid lang value'));
      } else if (name === 'charset') {
        if (value.toLowerCase() !== 'utf-8' || tag !== 'meta') errors.push(error('invalid_charset', tag + '.charset', 'Charset must be utf-8 on meta'));
        else hasCharset = true;
      } else if (name === 'name') {
        if (tag === 'meta' && !META_NAMES.has(value)) errors.push(error('invalid_meta_name', tag + '.name', 'Meta name not allowed'));
        if (tag === 'meta' && value === 'viewport') hasViewport = true;
        if (tag === 'meta' && value === 'description') hasDescription = true;
        if (tag === 'input' || tag === 'textarea') {
          if (!FIELD_NAMES.has(value)) errors.push(error('invalid_field_name', tag + '.name', 'Form field name not allowed'));
        }
      } else if (name === 'content') {
        if (tag !== 'meta') errors.push(error('attribute_not_allowed', tag + '.content', 'content is only allowed on meta'));
        if (/[<>]/.test(value) || CONTROL_CHARS.test(value)) errors.push(error('invalid_meta_content', tag + '.content', 'Meta content contains forbidden characters'));
        if (tag === 'meta' && value.trim() === '') errors.push(error('invalid_meta_content', tag + '.content', 'Meta content must not be blank'));
      } else if (name === 'http-equiv') {
        if (tag !== 'meta' || value.toLowerCase() !== 'content-security-policy') {
          errors.push(error('invalid_http_equiv', tag + '.http-equiv', 'Only Content-Security-Policy meta is allowed'));
        } else {
          httpEquiv = 'csp';
        }
      } else if (name === 'rel') {
        if (tag !== 'html' && tag !== 'form') errors.push(error('attribute_not_allowed', tag + '.rel', 'rel only allowed where declared'));
      } else if (name === 'href') {
        if (tag !== 'a') errors.push(error('attribute_not_allowed', tag + '.href', 'href is only allowed on links'));
        const kind = value.startsWith('#') ? 'fragment' : value.startsWith('mailto:') ? 'mailto' : 'route';
        for (const entry of validateUrl(value, { kind, path: tag + '.href' }).errors) errors.push(entry);
      } else if (name === 'id') {
        if (!/^(?:main|lo-[a-f0-9]{12}|lo-(?:name|email|message|form-sent|form-error))$/.test(value)) {
          errors.push(error('invalid_id', tag + '.id', 'id must be main, lo-<12 hex> or a fixed form id'));
        }
      } else if (name === 'class') {
        // Only the implicit widget inside the attached POST form may use this class.
        if (contactForm && parent === 'form' && tag === 'div' && value === 'cf-turnstile' &&
            parsed.attributes.length === 2 && parsed.attributes.some(attr => attr.name === 'data-sitekey') &&
            !raw.endsWith('/>')) {
          seenClasses.add(value);
          continue;
        }
        const result = validateClassTokens(value, { path: tag + '.class' });
        for (const entry of result.errors) errors.push(entry);
        for (const token of result.classes) seenClasses.add(token);
      } else if (name === 'type') {
        if (tag === 'input' && !INPUT_TYPES.has(value)) errors.push(error('invalid_input_type', tag + '.type', 'Input type not allowed'));
        else if (tag === 'button' && value !== 'submit') errors.push(error('invalid_button_type', tag + '.type', 'Button type must be submit'));
        else if (tag === 'a') errors.push(error('attribute_not_allowed', tag + '.type', 'type not allowed on a'));
      } else if (name === 'for') {
        if (tag !== 'label' || !ALLOWED_FORM_IDS.has(value)) errors.push(error('invalid_for', tag + '.for', 'Label for must reference a fixed form field id'));
      } else if (name === 'action') {
        if (tag !== 'form') errors.push(error('attribute_not_allowed', tag + '.action', 'action is only allowed on form'));
        if (!contactForm) errors.push(error('contact_form_not_allowed', tag + '.action', 'Contact form requires a validated contactForm attachment'));
        formActions.push(value);
        for (const entry of validateUrl(value, { kind: 'form-action', path: tag + '.action' }).errors) errors.push(entry);
      } else if (name === 'method') {
        if (tag === 'form') hasPostMethod = true;
        if (tag !== 'form' || value.toLowerCase() !== 'post') errors.push(error('invalid_method', tag + '.method', 'Form method must be post'));
      } else if (name === 'autocomplete') {
        if (!['name', 'email', 'off', 'on'].includes(value)) errors.push(error('invalid_autocomplete', tag + '.autocomplete', 'Autocomplete value not allowed'));
      } else if (name === 'maxlength') {
        if ((tag !== 'input' && tag !== 'textarea') || !/^\d{1,4}$/.test(value)) errors.push(error('invalid_maxlength', tag + '.maxlength', 'maxlength must be digits on a field'));
      } else if (name === 'rows') {
        if (tag !== 'textarea' || !/^\d{1,2}$/.test(value)) errors.push(error('invalid_rows', tag + '.rows', 'rows must be digits on textarea'));
      } else if (name === 'src') {
        errors.push(error('remote_asset_not_allowed', tag + '.src', 'Only the exact Turnstile script tag may use src'));
      } else if (name === 'data-sitekey') {
        sitekeys.push(value);
        if (tag !== 'div' || !contactForm) errors.push(error('contact_form_not_allowed', tag + '.data-sitekey', 'Turnstile sitekey requires a validated contactForm attachment'));
        if (!FORM_SITEKEY_PATTERN.test(value)) errors.push(error('invalid_sitekey', tag + '.data-sitekey', 'Invalid Turnstile sitekey'));
      } else if (name === 'data-lo-scope') {
        scopeIds.push(value);
        if (!validateInstanceId(value)) errors.push(error('invalid_scope_attribute', tag + '.data-lo-scope', 'Scope attribute must be a derived lo-<12 hex> id'));
      } else if (name === 'aria-label') {
        const checked = validateSafeText(value, { path: tag + '.aria-label', maxChars: 120 });
        for (const entry of checked.errors) errors.push(entry);
      } else if (name === 'aria-current') {
        if (value !== 'page') errors.push(error('invalid_aria_current', tag + '.aria-current', 'aria-current must be page'));
      } else if (name === 'role') {
        if (!ALLOWED_ROLES.has(value)) errors.push(error('invalid_role', tag + '.role', 'Role not allowed'));
      }
    }
    if (tag === 'meta' && httpEquiv === 'csp') {
      cspContent = parsed.attributes.find(attribute => attribute.name === 'content')?.value ?? '';
      if (cspContent === '') errors.push(error('invalid_meta_content', 'meta.content', 'CSP meta requires content'));
      else cspContents.push(cspContent);
    }
    if (tag === 'button' && isSubmitButton !== true && parsed.attributes.find(attribute => attribute.name === 'type')?.value === 'submit') {
      isSubmitButton = true;
    }
  }
  checkText(working.slice(cursor));
  if (stack.length > 0) errors.push(error('unclosed_tag', stack[stack.length - 1], 'Unclosed tag: ' + stack[stack.length - 1]));

  if (!tagCounts.html) errors.push(error('structure_required', 'html', 'Document requires html element'));
  if (!tagCounts.head) errors.push(error('structure_required', 'head', 'Document requires head element'));
  if (!tagCounts.body) errors.push(error('structure_required', 'body', 'Document requires body element'));
  if (!tagCounts.header) errors.push(error('structure_required', 'header', 'Document requires a header landmark'));
  if ((tagCounts.main ?? 0) !== 1) errors.push(error('structure_required', 'main', 'Document requires exactly one main landmark'));
  if (!tagCounts.footer) errors.push(error('structure_required', 'footer', 'Document requires a footer landmark'));
  if ((tagCounts.h1 ?? 0) !== 1) errors.push(error('heading_order', 'h1', 'Document requires exactly one h1'));
  if ((tagCounts.title ?? 0) !== 1) errors.push(error('structure_required', 'title', 'Document requires a title'));
  if (!hasCharset) errors.push(error('structure_required', 'meta.charset', 'Document requires meta charset utf-8'));
  if (!hasViewport) errors.push(error('structure_required', 'meta.viewport', 'Document requires meta viewport'));
  if (!hasDescription) errors.push(error('structure_required', 'meta.description', 'Document requires meta description'));
  if (linked ? styleBlocks.length > 0 : stylesheetHash !== undefined || styleBlocks.length === 0) errors.push(error('style_required', 'style', 'Expected one local stylesheet or legacy scoped styles'));

  if (contactForm) {
    if (tagCounts.form !== 1 || formActions.length !== 1 || !hasPostMethod) {
      errors.push(error('invalid_contact_form', 'form', 'Expected exactly one form with an explicit POST method and action'));
    }
    if (sitekeys.length !== 1 || (contactForm !== true && sitekeys[0] !== contactForm.sitekey)) {
      errors.push(error('sitekey_mismatch', 'form', 'Expected exactly one matching Turnstile sitekey'));
    }
    if (contactForm !== true && formActions[0] !== contactForm.workerUrl + '/submit') {
      errors.push(error('form_action_mismatch', 'form.action', 'Form action must match the trusted attachment'));
    }
  } else if (tagCounts.form) {
    errors.push(error('contact_form_not_allowed', 'form', 'Page has no contact form slot'));
  }
  if (contactForm && turnstileCount !== 1) {
    errors.push(error('turnstile_script_required', 'script', 'Contact form requires one exact validated Turnstile script tag'));
  }
  if (requireCsp) {
    if (cspContents.length !== 1) errors.push(error('csp_meta_required', 'meta', 'Exactly one CSP meta element is required'));
    else {
      const workerBase = formActions.length === 1
        ? formActions[0].slice(0, -'/submit'.length)
        : formActions.length === 0
          ? null
          : undefined;
      errors.push(...validateCspContent(cspContents[0], {
        contactForm,
        workerOrigin: contactForm?.workerUrl ?? workerBase ?? null,
        linked,
        path: 'meta.content'
      }));
    }
  }
  return Object.freeze({ ok: errors.length === 0, bytes, scopeIds: Object.freeze(scopeIds), classes: Object.freeze([...seenClasses]), errors: Object.freeze(errors) });
}

export const SAFETY_CONSTANTS = Object.freeze({
  allowedTags: ALLOWED_HTML_TAGS,
  allowedClasses: ALLOWED_CLASSES,
  turnstileScriptUrl: TURNSTILE_SCRIPT_URL,
  maxRenderedHtmlBytes: 32768,
  allowedCspOrigins: Object.freeze([
    'https://static.cloudflareinsights.com',
    'https://cloudflareinsights.com',
    'https://challenges.cloudflare.com'
  ]),
  formSitekeyPattern: FORM_SITEKEY_PATTERN.source,
  assetRulesDisabled: ASSET_RULES.enabled === false,
  cspContractStyleSource: CSP_CONTRACT.styleSource,
  moduleIds: MODULE_IDS
});
