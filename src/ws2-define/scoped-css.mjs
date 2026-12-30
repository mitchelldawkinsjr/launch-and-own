// WS2 scoped CSS and deterministic instance IDs (hub #313, work thread #317).
//
// Every rendered design/module gets deterministic instance IDs derived from an
// opaque runtime scope key, never from customer text, email or provider data.
// All CSS is inline and scoped under [data-lo-scope="lo-<12 hex>"]; modules
// consume semantic tokens via var(--lo-*), never raw colors or global selectors.

import { sha256Hex } from './sha256.mjs';

export const SCOPE_SEED_VERSION = 'launch-and-own/scope/v1';
export const INSTANCE_ID_PATTERN = /^lo-[a-f0-9]{12}$/;
export const SCOPE_KEY_PATTERN = /^[a-z][a-z0-9:_-]{2,79}$/;
export const SLOT_PATTERN = /^(root|header|footer|[a-z][a-z0-9-]*:[0-9]{2})$/;
export const SCOPE_ATTRIBUTE = 'data-lo-scope';

const SENSITIVE_SCOPE_KEY = /(?:token|secret|password|bearer|ghp_|github_pat_)/;

export function isValidScopeKey(scopeKey) {
  return typeof scopeKey === 'string' &&
    SCOPE_KEY_PATTERN.test(scopeKey) &&
    !SENSITIVE_SCOPE_KEY.test(scopeKey);
}

export function isValidSlot(slot) {
  return typeof slot === 'string' && SLOT_PATTERN.test(slot);
}

export function validateInstanceId(instanceId) {
  return typeof instanceId === 'string' && INSTANCE_ID_PATTERN.test(instanceId);
}

export function scopeSeed({ scopeKey, slot, moduleId = '' } = {}) {
  if (!isValidScopeKey(scopeKey)) {
    throw new Error(
      'Scope key must be an opaque lowercase identifier (a-z, 0-9, :, _, -), 3-80 chars, ' +
      'with no @, whitespace, email or secret-like value'
    );
  }
  if (!isValidSlot(slot)) {
    throw new Error(
      'Scope slot must be root, header, footer or <page>:<two-digit index> (for example index:01)'
    );
  }
  if (typeof moduleId !== 'string') throw new Error('moduleId must be a string');
  return [SCOPE_SEED_VERSION, scopeKey, slot, moduleId].join('\n');
}

export function deriveInstanceId({ scopeKey, slot, moduleId = '' } = {}) {
  const digest = sha256Hex(scopeSeed({ scopeKey, slot, moduleId }));
  return 'lo-' + digest.slice(0, 12);
}

export function scopeSelector(instanceId) {
  if (!validateInstanceId(instanceId)) {
    throw new Error('Invalid instance id; expected lo- followed by 12 lowercase hex chars');
  }
  return '[' + SCOPE_ATTRIBUTE + '="' + instanceId + '"]';
}

export const SCOPED_CSS_RULES = Object.freeze({
  instanceIdPattern: INSTANCE_ID_PATTERN.source,
  instanceIdDerivation:
    "lo- + first 12 lowercase hex of SHA-256('launch-and-own/scope/v1\\n<scopeKey>\\n<slot>\\n<moduleId>')",
  rootAttribute: SCOPE_ATTRIBUTE,
  selectorPrefix: '[data-lo-scope="lo-<12 hex>"]',
  slotExamples: Object.freeze(['root', 'header', 'footer', 'index:01', 'about:01']),
  scopeKeyPolicy: Object.freeze([
    'Opaque runtime identifier only (for example site:<id> or job:<id>).',
    'Never customer name, email, free text, provider token or secret.',
    'Lowercase a-z, 0-9, colon, underscore, hyphen; 3-80 chars; no @ or whitespace.',
    'Never emitted verbatim in HTML/CSS; only its SHA-256 prefix becomes an instance ID.'
  ]),
  rules: Object.freeze([
    'Every selector must start with [data-lo-scope="<instanceId>"] (comma lists must each start with it).',
    'Selectors match only the scope root or its descendants: no + or ~ from the root, no nested rules.',
    'No bare html, body, :root, * or global element selectors.',
    'Token custom properties are declared only on the exact scope selector, with --lo-* names and exact values from resolveTokens.',
    'Module declarations consume var(--lo-*) tokens; raw hex colors are allowed only in token declarations.',
    'No @import, @font-face, url(), expression(), javascript:, behavior:, !important or external origins.',
    'No </style sequence (even in strings or comments), backslash escapes, or strings containing braces or newlines.',
    'Only @media blocks may wrap scoped rules; other at-rules are forbidden.',
    'Motion must honor prefers-reduced-motion using motion.reducedDuration/motion.reducedEase.'
  ])
});

const CSS_STRING = /"[^"\n\r\f]*"|'[^'\n\r\f]*'/g;
const CSS_STRING_OR_COMMENT = /"[^"\n\r\f]*"|'[^'\n\r\f]*'|\/\*[\s\S]*?\*\//g;

// Checks what follows the scope root in a selector. Only the first top-level
// combinator matters: a sibling one there leaves the instance.
function selectorTailError(rest) {
  const masked = rest.replace(CSS_STRING, '""');
  let depth = 0;
  let combinator = null;
  for (let i = 0; i < masked.length; i += 1) {
    if ('(['.includes(masked[i])) depth += 1;
    else if (')]'.includes(masked[i])) depth -= 1;
    else if (depth === 0 && combinator === null && /[\s>+~]/.test(masked[i])) {
      combinator = masked.slice(i).trim()[0];
    }
    if (depth < 0) break;
  }
  if (depth !== 0) return 'malformed_selector:';
  return combinator === '+' || combinator === '~' ? 'selector_escapes_scope:' : null;
}

function splitDeclarations(body) {
  const declarations = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (const char of body) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ';' && depth === 0) {
      if (current.trim()) declarations.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) declarations.push(current.trim());
  return declarations;
}

export function validateScopedCss(css, { instanceId, allowedVars } = {}) {
  const errors = [];
  if (!validateInstanceId(instanceId)) {
    return Object.freeze({ ok: false, errors: Object.freeze(['invalid_instance_id']) });
  }
  if (typeof css !== 'string' || css.trim().length === 0) {
    return Object.freeze({ ok: false, errors: Object.freeze(['empty_css']) });
  }
  const allowed = allowedVars ? new Set(Object.keys(allowedVars)) : null;
  const scope = scopeSelector(instanceId);
  // HTML ends a style element here even inside a CSS string or comment, so check the original input.
  if (/<\/style/i.test(css)) errors.push('forbidden_style_terminator');
  // Escapes and braces in strings would make this parser disagree with the browser's.
  if (css.includes('\\')) errors.push('forbidden_escape');
  const stripped = css.replace(CSS_STRING_OR_COMMENT, match => (match.startsWith('/*') ? '' : match));
  if ((stripped.match(CSS_STRING) ?? []).some(string => /[{}]/.test(string)) ||
    /["']/.test(stripped.replace(CSS_STRING, ''))) errors.push('forbidden_string');
  if (/@import\b/i.test(stripped)) errors.push('forbidden_at_import');
  if (/@font-face\b/i.test(stripped)) errors.push('forbidden_font_face');
  if (/url\s*\(/i.test(stripped)) errors.push('forbidden_url');
  if (/expression\s*\(/i.test(stripped)) errors.push('forbidden_expression');
  if (/javascript\s*:/i.test(stripped)) errors.push('forbidden_javascript_uri');
  if (/behavior\s*:/i.test(stripped)) errors.push('forbidden_behavior');
  if (/!important\b/i.test(stripped)) errors.push('forbidden_important');

  function checkSelector(prelude) {
    const selectors = prelude.split(',').map(part => part.trim()).filter(Boolean);
    if (selectors.length === 0) {
      errors.push('empty_selector');
      return;
    }
    for (const selector of selectors) {
      if (!selector.startsWith(scope)) {
        errors.push('unscoped_selector:' + selector);
        continue;
      }
      const rest = selector.slice(scope.length);
      if (rest.length > 0) {
        const next = rest[0];
        if (!/\s/.test(next) && !'>+~.:[#'.includes(next)) {
          errors.push('malformed_scope_prefix:' + selector);
        }
        const tailError = selectorTailError(rest);
        if (tailError) errors.push(tailError + selector);
      }
    }
  }

  function checkDeclarations(body, isScopeRoot) {
    if (body.includes('{')) {
      errors.push('nested_rule');
      return;
    }
    const declarations = splitDeclarations(body);
    if (declarations.length === 0) {
      errors.push('empty_declaration_block');
      return;
    }
    for (const declaration of declarations) {
      const colon = declaration.indexOf(':');
      if (colon <= 0) {
        errors.push('malformed_declaration:' + declaration.slice(0, 32));
        continue;
      }
      const property = declaration.slice(0, colon).trim();
      const value = declaration.slice(colon + 1).trim();
      if (!value) {
        errors.push('empty_value:' + property);
        continue;
      }
      if (property.startsWith('--')) {
        if (!property.startsWith('--lo-')) {
          errors.push('non_token_custom_property:' + property);
          continue;
        }
        if (!isScopeRoot) errors.push('token_outside_scope_root:' + property);
        if (!allowed) errors.push('unverified_token:' + property);
        else if (!allowed.has(property)) errors.push('unknown_token:' + property);
        else if (value !== String(allowedVars[property])) errors.push('token_value_mismatch:' + property);
        continue;
      }
      if (!/^-?[a-z][a-z0-9-]*$/i.test(property)) {
        errors.push('invalid_property:' + property);
        continue;
      }
      if (/#[0-9a-f]{3,8}\b/i.test(value)) errors.push('raw_color_outside_tokens:' + property);
      for (const match of value.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
        const name = match[1];
        if (!name.startsWith('--lo-')) {
          errors.push('non_token_var:' + name);
        } else if (allowed && !allowed.has(name)) {
          errors.push('unknown_token:' + name);
        }
      }
    }
  }

  let index = 0;
  function parseBlock(expectClose) {
    while (index < stripped.length) {
      while (index < stripped.length && /\s/.test(stripped[index])) index += 1;
      if (index >= stripped.length) break;
      if (stripped[index] === '}') {
        if (expectClose) {
          index += 1;
          return;
        }
        errors.push('unbalanced_close_brace');
        index += 1;
        continue;
      }
      const start = index;
      while (index < stripped.length && !['{', '}', ';'].includes(stripped[index])) index += 1;
      const prelude = stripped.slice(start, index).trim();
      if (index >= stripped.length) {
        if (prelude) errors.push('trailing_tokens');
        return;
      }
      if (stripped[index] === ';') {
        index += 1;
        if (prelude) errors.push('top_level_statement:' + prelude.slice(0, 32));
        continue;
      }
      if (stripped[index] === '}') {
        if (prelude) errors.push('trailing_tokens');
        continue;
      }
      index += 1; // consume '{'
      if (prelude.startsWith('@media')) {
        if (!/^@media\s*\(/.test(prelude)) errors.push('malformed_media_rule');
        parseBlock(true);
        continue;
      }
      if (prelude.startsWith('@')) {
        errors.push('forbidden_at_rule:' + prelude.split(/\s/)[0]);
        let depth = 1;
        while (index < stripped.length && depth > 0) {
          if (stripped[index] === '{') depth += 1;
          else if (stripped[index] === '}') depth -= 1;
          index += 1;
        }
        continue;
      }
      const bodyStart = index;
      let depth = 1;
      while (index < stripped.length && depth > 0) {
        if (stripped[index] === '{') depth += 1;
        else if (stripped[index] === '}') depth -= 1;
        if (depth > 0) index += 1;
      }
      const body = stripped.slice(bodyStart, index);
      if (index < stripped.length && stripped[index] === '}') index += 1;
      else errors.push('unclosed_rule');
      checkSelector(prelude);
      checkDeclarations(body, prelude === scope);
    }
  }
  parseBlock(false);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}
