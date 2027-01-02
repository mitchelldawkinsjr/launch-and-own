// WS10 unsafe markup and asset-safety review (M2 hub #313, work thread #336).
//
// Pure ESM independent scan over generated proof pages and source fixtures.
// Combines the frozen WS3 HTML/secret validators and WS2 scoped-CSS validator
// with explicit refusal rules for scripts, embedded elements, event handlers,
// inline styles, dangerous schemes, external assets/links, CSS injection and
// unsafe fixture copy. No network, Node built-ins, DOM globals or callbacks.

import {
  ALLOWED_CLASSES,
  MAX_PAGE_HTML_BYTES,
  validateClassTokens,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import { validateInternalLink } from '../ws5-implement/index.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });
const HEX_ID = /^lo-[a-f0-9]{12}$/;

export const WS10_UNSAFE_HTML_RULES = Object.freeze([
  Object.freeze({ code: 'unsafe_script_tag', regex: /<\s*script\b/i, message: 'Script tags are forbidden in proof markup' }),
  Object.freeze({
    code: 'unsafe_embedded_element',
    regex: /<\s*(?:iframe|object|embed|svg|math|form|input|textarea|select|option|base|link|img|picture|source|track|video|audio|template|canvas)\b/i,
    message: 'Embedded, form, media or remote-asset elements are forbidden in proof markup'
  }),
  Object.freeze({ code: 'unsafe_event_handler', regex: /\son[a-z]+\s*=/i, message: 'Inline event handler attributes are forbidden' }),
  Object.freeze({ code: 'unsafe_inline_style', regex: /\sstyle\s*=/i, message: 'Inline style attributes are forbidden; styles must be scoped in the one style block' }),
  Object.freeze({ code: 'unsafe_srcdoc', regex: /\bsrcdoc\s*=/i, message: 'srcdoc attributes are forbidden' }),
  Object.freeze({ code: 'unsafe_tabindex', regex: /\btabindex\s*=/i, message: 'tabindex attributes are forbidden in proof markup' }),
  Object.freeze({
    code: 'unsafe_scheme',
    regex: /(?:javascript|vbscript|data|file|blob)\s*:/i,
    message: 'Dangerous URL schemes are forbidden'
  }),
  Object.freeze({ code: 'unsafe_html_comment', regex: /<!--|-->/, message: 'HTML comments are forbidden in proof markup' }),
  Object.freeze({ code: 'unsafe_id_script', regex: /<style\b[^>]*\s[^>]*>/i, message: 'The style element must have no attributes' })
]);

export const WS10_UNSAFE_CSS_RULES = Object.freeze([
  Object.freeze({ code: 'unsafe_css_import', regex: /@import\b/i, message: '@import is forbidden' }),
  Object.freeze({ code: 'unsafe_css_url', regex: /\burl\s*\(/i, message: 'url() references are forbidden' }),
  Object.freeze({ code: 'unsafe_css_font_face', regex: /@font-face\b/i, message: '@font-face and remote fonts are forbidden' }),
  Object.freeze({ code: 'unsafe_css_expression', regex: /\bexpression\s*\(/i, message: 'CSS expression() is forbidden' }),
  Object.freeze({ code: 'unsafe_css_behavior', regex: /\bbehavior\s*:/i, message: 'CSS behavior is forbidden' }),
  Object.freeze({ code: 'unsafe_css_scheme', regex: /(?:javascript|vbscript)\s*:/i, message: 'Script schemes in CSS are forbidden' }),
  Object.freeze({ code: 'unsafe_css_important', regex: /!important\b/i, message: '!important is forbidden' }),
  Object.freeze({ code: 'unsafe_css_style_close', regex: /<\/style/i, message: 'Style close sequences are forbidden inside CSS' }),
  Object.freeze({ code: 'unsafe_css_keyframes', regex: /@(?:keyframes|-webkit-keyframes)\b/i, message: 'Keyframe animations are forbidden' })
]);

function pushUnique(errors, seen, entry) {
  const key = entry.code + '|' + entry.path + '|' + entry.message;
  if (seen.has(key)) return;
  seen.add(key);
  errors.push(entry);
}

export function scanUnsafeMarkup(html, options = {}) {
  const path = typeof options.path === 'string' && options.path.length > 0 ? options.path : 'html';
  if (typeof html !== 'string' || html.length === 0) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([error('invalid_markup_input', path, 'Markup must be a non-empty string')])
    });
  }
  const errors = [];
  const seen = new Set();
  const add = (code, at, message) => pushUnique(errors, seen, error(code, at, message));

  const markup = html.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/, '');
  for (const rule of WS10_UNSAFE_HTML_RULES) {
    if (rule.regex.test(markup)) add(rule.code, path, rule.message);
  }

  for (const match of markup.matchAll(/\b(href|src|action|poster|srcset)\s*=\s*"([^"]*)"/gi)) {
    const attribute = match[1].toLowerCase();
    const value = match[2];
    if (attribute === 'src' || attribute === 'poster' || attribute === 'srcset') {
      add('unsafe_asset_reference', path, 'Asset reference attribute is forbidden: ' + attribute);
      continue;
    }
    if (attribute === 'action') {
      add('unsafe_form_action', path, 'Form action attributes are forbidden');
      continue;
    }
    if (attribute === 'href') {
      const isFragment = value.startsWith('#');
      const isRoute = value.startsWith('/') && !value.startsWith('//');
      const isMailto = value.toLowerCase().startsWith('mailto:');
      if (isMailto) {
        if (options.allowMailto !== true) add('unsafe_external_link', path, 'mailto links are forbidden in proof markup');
      } else if (!isFragment && !isRoute) {
        add('unsafe_external_link', path, 'External or non-route link is forbidden: ' + value);
      }
    }
  }

  for (const match of html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi)) {
    const attributes = match[1].trim();
    const css = match[2];
    if (attributes.length > 0) add('unsafe_style_attributes', path, 'Style tags must not have attributes');
    for (const rule of WS10_UNSAFE_CSS_RULES) {
      if (rule.regex.test(css)) add(rule.code, path, rule.message);
    }
    if (options.instanceId !== undefined && options.allowedVars !== undefined) {
      const cssCheck = validateScopedCss(css, {
        instanceId: options.instanceId,
        allowedVars: options.allowedVars
      });
      if (!cssCheck.ok) {
        for (const message of cssCheck.errors) add('unsafe_scoped_css', path, String(message));
      }
    }
  }

  for (const match of html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
    const tag = match[1].toLowerCase();
    const attrs = match[2];
    if (tag === 'html' || tag === 'meta' || tag === 'link') continue;
    if (/\bclass\s*=\s*"([^"]*)"/i.test(attrs)) {
      const classMatch = attrs.match(/\bclass\s*=\s*"([^"]*)"/i);
      const tokens = classMatch[1].split(/\s+/).filter(Boolean);
      const classCheck = validateClassTokens(tokens);
      if (!classCheck.ok) add('unsafe_class_token', path, 'Invalid class tokens: ' + classCheck.errors.map(entry => entry.message).join(', '));
      for (const token of tokens) {
        if (!ALLOWED_CLASSES.includes(token)) add('unsafe_class_token', path, 'Class is not allowlisted: ' + token);
      }
    }
  }

  for (const match of html.matchAll(/\bdata-lo-scope="([^"]*)"/g)) {
    if (!HEX_ID.test(match[1])) add('invalid_scope_id', path, 'Scope id must match lo-<12 hex>');
  }

  const rendered = validateRenderedHtml(html, {
    contactForm: false,
    requireCsp: true,
    maxBytes: typeof options.maxBytes === 'number' ? options.maxBytes : MAX_PAGE_HTML_BYTES
  });
  if (!rendered.ok) {
    for (const entry of rendered.errors) add(entry.code || 'rendered_html_invalid', path, entry.message || 'Rendered HTML validation failed');
  }

  if (options.validateLinks === true && options.spec && options.plan && options.layout) {
    for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)) {
      const checked = validateInternalLink(match[1], {
        spec: options.spec,
        plan: options.plan,
        layout: options.layout,
        currentPage: options.currentPage,
        allowMailto: options.allowMailto === true
      });
      if (!checked.ok) {
        const codes = checked.errors.map(entry => entry.code).join(', ');
        add('invalid_internal_link', path, 'Link is invalid: ' + match[1] + ' (' + codes + ')');
      }
    }
  }

  const secrets = validateNoSecrets(html, { path });
  if (!secrets.ok) {
    for (const entry of secrets.errors) add(entry.code || 'secret_detected', path, entry.message || 'Secret detected');
  }

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    errorCount: errors.length
  });
}

const FIXTURE_STRING_RULES = Object.freeze([
  Object.freeze({
    code: 'unsafe_markup_tag',
    regex: /<\s*\/?\s*[a-z][a-z0-9-]*\b/i,
    message: 'Fixture copy must not contain HTML/XML tags'
  }),
  Object.freeze({
    code: 'unsafe_event_handler',
    regex: /(?:^|\s)on[a-z]+\s*=/i,
    message: 'Fixture copy must not contain event handler syntax'
  }),
  Object.freeze({
    code: 'unsafe_scheme',
    regex: /(?:javascript|vbscript|data)\s*:/i,
    message: 'Fixture copy must not contain dangerous URL schemes'
  }),
  Object.freeze({
    code: 'unsafe_template_syntax',
    regex: /\{\{|\$\{/,
    message: 'Fixture copy must not contain template interpolation syntax'
  }),
  Object.freeze({
    code: 'unsafe_html_comment',
    regex: /<!--|-->/,
    message: 'Fixture copy must not contain HTML comments'
  }),
  Object.freeze({
    code: 'unsafe_control_character',
    regex: /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/,
    message: 'Fixture copy must not contain control characters'
  })
]);

export function scanFixtureMarkup(value, { path = 'fixture' } = {}) {
  const errors = [];
  const seen = new Set();
  const add = (code, at, message) => pushUnique(errors, seen, error(code, at, message));
  const visit = (current, at) => {
    if (typeof current === 'string') {
      for (const rule of FIXTURE_STRING_RULES) {
        if (rule.regex.test(current)) add(rule.code, at, rule.message);
      }
      return;
    }
    if (Array.isArray(current)) {
      current.forEach((entry, index) => visit(entry, at + '[' + index + ']'));
      return;
    }
    if (current && typeof current === 'object') {
      for (const [key, entry] of Object.entries(current)) {
        visit(entry, at + '.' + key);
      }
    }
  };
  visit(value, path);
  const secrets = validateNoSecrets(value, { path });
  if (!secrets.ok) {
    for (const entry of secrets.errors) add(entry.code || 'secret_detected', entry.path || path, entry.message || 'Secret detected');
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    errorCount: errors.length
  });
}

export function scanNonHtmlArtifact(text, { path = 'artifact' } = {}) {
  const errors = [];
  if (typeof text !== 'string') {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([error('invalid_artifact_input', path, 'Artifact text must be a string')])
    });
  }
  if (/<\s*script\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i.test(text)) {
    errors.push(error('unsafe_artifact_markup', path, 'Artifact contains unsafe script/markup content'));
  }
  if (/<\s*(?:iframe|object|embed|form|img|svg|math)\b/i.test(text)) {
    errors.push(error('unsafe_embedded_element', path, 'Artifact contains forbidden embedded elements'));
  }
  const secrets = validateNoSecrets(text, { path });
  if (!secrets.ok) {
    for (const entry of secrets.errors) errors.push(error(entry.code || 'secret_detected', path, entry.message || 'Secret detected'));
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    errorCount: errors.length
  });
}
