// WS6 — the screen audit behind "zero terminal commands, copied
// credentials/IDs or repeated known account info".
//
// The requirement is only real if it is checked. Every screen the shell
// renders in the normal supported flow is passed through this audit, which
// refuses the shapes the flow promised never to show:
//
//   terminal_command   shell/CLI/command text the owner would have to run
//   credential_material token, key or password-shaped strings, and any
//                      password/secret input at all
//   raw_identifier     long opaque identifiers (32+ hex) outside the
//                      verbatim WS3 consent copy, which is reviewed contract
//                      text and stays byte-for-byte
//   account_reentry    an input field that asks again for a fact the signed-in
//                      session or site discovery already knows (GitHub login,
//                      account id, repository or project names, API tokens)
//   secret_label       visible copy that instructs copying or pasting a
//                      credential
//
// Scope ids shown inside consent copy (`page.read`, `d1.write`) are
// permission names from the reviewed WS3 catalogue, not credentials; the
// audit allows them only where the consent copy put them.

// Instrument names are only commands when followed by a command-shaped word.
// `export` additionally needs `NAME=` so the ordinary English "without an
// export" is not mistaken for a shell builtin.
const TERMINAL_COMMAND = /(?:^|[\s>`*])(?:npx|npm|pnpm|yarn|wrangler|git|curl|ssh|sudo|python|pip)\s+[A-Za-z0-9_./-]|(?:^|[\s>`*])node\s+(?:[.~/]|[\w-]+\.(?:mjs|cjs|js))|(?:^|[\s>`*])export\s+[A-Za-z_][A-Za-z0-9_]*=/;
const CREDENTIAL_SHAPE = /(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:api[_-]?|access[_-]?|secret[_-]?)token\s*[:=])/i;
const RAW_ID = /[a-f0-9]{32,}/i;
const REENTRY_NAMES = /^(?:github[_-]?(?:login|user(?:_?id)?|name)|owner|account(?:[_-]?id)?|cf[_-]?account|cloudflare[_-]?account|repo(?:sitory)?(?:[_-]?name|[_-]?id)?|project(?:[_-]?name|[_-]?id)?|pages[_-]?project|token|api[_-]?token|secret|password|credential)$/i;
const COPY_PASTE = /\b(?:paste|copy)\b[^.]{0,60}\b(?:token|key|secret|password|id|command)\b/i;

function textOf(html) {
  return String(html)
    // Verbatim WS3 consent copy stays untouched; mark it so the raw-id rule
    // can skip exactly those blocks.
    .replace(/<section class="was-consent"[\s\S]*?<\/section>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function attributesOf(html, tagName, attr) {
  const out = [];
  const pattern = new RegExp('<' + tagName + '\\b[^>]*>', 'gi');
  for (const tag of String(html).match(pattern) ?? []) {
    const match = new RegExp(attr + '="([^"]*)"', 'i').exec(tag);
    if (match) out.push(match[1]);
  }
  return out;
}

const NATIVE_UNLABELLED_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

// Accessibility structure the browser surface must keep, checked on the same
// rendered HTML the owner receives: one page heading, every visible input has
// a label, every control has an accessible name, images carry alt text, and no
// element id is duplicated (duplicates break label/for and aria references).
function structureViolations(html) {
  const violations = [];
  const source = String(html);
  const labelsFor = new Set([...source.matchAll(/<label\b[^>]*\bfor="([^"]+)"/gi)]
    .map(match => match[1]));
  const wrappedInputs = new Set();
  for (const label of source.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)) {
    for (const input of label[1].matchAll(/<input\b[^>]*>/gi)) wrappedInputs.add(input[0]);
  }
  for (const input of source.matchAll(/<input\b[^>]*>/gi)) {
    const tag = input[0];
    const type = (/\btype="([^"]*)"/i.exec(tag)?.[1] ?? 'text').toLowerCase();
    if (NATIVE_UNLABELLED_TYPES.has(type)) continue;
    const id = /\bid="([^"]+)"/i.exec(tag)?.[1] ?? null;
    if (!wrappedInputs.has(tag) && !(id && labelsFor.has(id))) {
      violations.push({ rule: 'unlabelled_control', evidence: tag.slice(0, 80) });
    }
  }
  for (const control of source.matchAll(/<(a|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = textOf(control[2]).trim();
    const named = /\baria-label(?:ledby)?="/i.test(control[0]);
    if (!text && !named) {
      violations.push({ rule: 'unlabelled_control', evidence: control[0].slice(0, 80) });
    }
  }
  for (const img of source.matchAll(/<img\b[^>]*>/gi)) {
    if (!/\balt="/i.test(img[0])) {
      violations.push({ rule: 'missing_alt', evidence: img[0].slice(0, 80) });
    }
  }
  const headings = [...source.matchAll(/<h2\b/gi)].length;
  if (headings !== 1) {
    violations.push({ rule: 'heading_structure', evidence: headings + ' h2 headings' });
  }
  const ids = [...source.matchAll(/\bid="([^"]+)"/gi)].map(match => match[1]);
  const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicate) violations.push({ rule: 'duplicate_id', evidence: duplicate });
  return violations;
}

/**
 * @param {string} html one rendered screen body (the shell's HTML output)
 * @param {object} [options]
 * @param {boolean} [options.allowRawIdsInForms] reserved for screens that
 *   legitimately echo a submitted hostname; default false
 * @returns {{violations:Array<{rule:string,evidence:string}>}} empty when the
 *   screen keeps the zero-command / zero-credential / zero-re-entry promise
 */
export function auditScreen(html, options = {}) {
  const violations = [];
  const text = textOf(html);

  if (TERMINAL_COMMAND.test(text)) {
    violations.push({ rule: 'terminal_command', evidence: TERMINAL_COMMAND.exec(text)[0] });
  }
  if (CREDENTIAL_SHAPE.test(text)) {
    violations.push({ rule: 'credential_material', evidence: CREDENTIAL_SHAPE.exec(text)[0] });
  }
  if (COPY_PASTE.test(text)) {
    violations.push({ rule: 'secret_label', evidence: COPY_PASTE.exec(text)[0] });
  }

  if (!options.allowRawIdsInForms) {
    for (const found of text.match(new RegExp(RAW_ID.source, 'gi')) ?? []) {
      violations.push({ rule: 'raw_identifier', evidence: found.slice(0, 40) });
    }
  }

  for (const tagName of ['input', 'select', 'textarea']) {
    for (const name of attributesOf(html, tagName, 'name')) {
      if (REENTRY_NAMES.test(name.trim())) {
        violations.push({ rule: 'account_reentry', evidence: name });
      }
    }
  }
  for (const input of attributesOf(html, 'input', 'type')) {
    if (/password|secret/i.test(input)) {
      violations.push({ rule: 'credential_material', evidence: 'type="' + input + '"' });
    }
  }
  for (const value of attributesOf(html, 'input', 'value')) {
    if (CREDENTIAL_SHAPE.test(value)) {
      violations.push({ rule: 'credential_material', evidence: value.slice(0, 40) });
    }
  }
  violations.push(...structureViolations(html));
  return { violations };
}

export function assertScreenHonest(html, label = 'screen') {
  const { violations } = auditScreen(html);
  if (violations.length) {
    const evidence = violations.map(item => item.rule + ': ' + item.evidence).join('; ');
    throw new Error(label + ' broke the activation shell promise: ' + evidence);
  }
  return true;
}
