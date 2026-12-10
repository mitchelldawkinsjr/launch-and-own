// WS14 — independence scan.
//
// The review has to be able to say *why* it is independent, not just assert it.
// This module inspects the repository's own source (passed in as
// `{ path, text }` records, so the scan stays pure and works from the CLI, a
// test or a release job) and reports a closed set of checks:
//
//   no_network_io            the shared provisioning path performs no fetch,
//                            HTTP client call or WebSocket write;
//   no_env_credentials       it reads no credential environment variable;
//   no_route_binding         it binds no worker route (`fetch` handler);
//   worker_has_no_provisioning_import
//                            nothing reachable from the onboarding Worker's
//                            import graph is an M1-M4 module, so none of this is
//                            live. The walk is transitive over *every* supplied
//                            source directory, resolves every relative import
//                            (an import that cannot be resolved fails the check)
//                            and names the reviewed exception exactly: the five
//                            `onboarding/ws7-forms/` modules the existing
//                            option-execution store already binds (`review`,
//                            `site-connection`, `standard-form`, `mutations`,
//                            `errors`). The walk continues *through* them, so a
//                            sixth ws7-forms module is caught like any other
//                            M1-M4 module;
//   harness_independence     the WS14 harness imports production entry points
//                            and none of the implementer's scenario fixtures —
//                            including the WS11 author's offline chatbot demo
//                            harness — with every relative specifier resolved
//                            against the importing file's own path;
//   no_second_publishing_stack
//                            no provider API endpoint or git client in the
//                            shared path: publication still belongs to the
//                            reviewed adapters and the existing publisher.
//
// A check that cannot be evaluated (its files are absent) fails closed: an
// independence claim with no evidence is not a claim.

export const INDEPENDENCE_VERSION = 1;
export const INDEPENDENCE_KIND = 'launch-and-own-independence-scan';

export const SHARED_PATH_PREFIXES = Object.freeze([
  'src/ws2-provisioning/',
  'src/ws3-security/',
  'onboarding/ws4-orchestration/',
  'onboarding/ws5-lifecycle/',
  'onboarding/activation-shell/',
  'onboarding/ws10-catalog/',
  'onboarding/ws12-operational/',
  'onboarding/ws13-friction/',
  'onboarding/ws14-security/'
]);

// The M1-M4 modules that must not be bound into the hosted Worker until a
// separate release approval. The fragments are matched against the resolved
// import path, so they catch relative imports from inside `onboarding/`
// (`./ws15-release/redaction.mjs`) as well as from any other directory.
export const PROVISIONING_MODULE_FRAGMENTS = Object.freeze([
  'ws4-orchestration',
  'ws5-lifecycle',
  'activation-shell',
  'ws7-forms',
  'ws8-existing',
  'assistant/provisioning/',
  'ws10-catalog',
  'assistant/chatbot/',
  'ws12-operational',
  'ws13-friction',
  'ws14-security',
  'ws15-release'
]);

// Implementer-owned scenario/test harnesses the independent QA stream must not
// build on. Contract fixtures under `tests/fixtures/` are shared inputs, but
// these scenario builders are the implementation's own happy path — including
// the WS11 author's offline chatbot demo harness, whose D1 and environment
// builders the WS14 chatbot probe deliberately does not reuse. Fragments are
// matched against a specifier *resolved* against the importing file's path, so
// `../ws4-orchestration/scenario.mjs` from `tests/ws14-security/` is
// `tests/ws4-orchestration/scenario.mjs` here.
export const IMPLEMENTER_HARNESS_FRAGMENTS = Object.freeze([
  'tests/ws4-orchestration/scenario',
  'tests/ws4-orchestration/demo-run',
  'tests/ws5-lifecycle/scenario',
  'tests/ws5-lifecycle/demo-run',
  'tests/ws6-browser/scenario',
  'tests/ws7-forms/support',
  'tests/ws7-forms/demo-run',
  'tests/ws8-existing/support',
  'tests/ws8-existing/demo-run',
  'tests/ws9-assistant/scenario',
  'tests/ws11-first/support',
  'tests/ws11-first/preview-lifecycle',
  'tests/ws13-friction/support',
  'onboarding/ws13-friction',
  'assistant/chatbot/harness'
]);

// The M1-M4 modules the shipped onboarding Worker already binds through the
// existing option-execution store:
//   onboarding/worker.mjs → execute-option.mjs → option-execution-store.mjs
//     → ws7-forms/review.mjs → site-connection.mjs → standard-form.mjs
//     and review.mjs → mutations.mjs, errors.mjs
// They are reviewed, they perform no provider call, and they are an exact
// allowlist: the walk continues *through* them, so any other ws7-forms module
// (or any other M1-M4 module) reachable from the Worker fails the check.
export const WORKER_ALLOWED_PROVISIONING_IMPORTS = Object.freeze([
  'onboarding/ws7-forms/review.mjs',
  'onboarding/ws7-forms/site-connection.mjs',
  'onboarding/ws7-forms/standard-form.mjs',
  'onboarding/ws7-forms/mutations.mjs',
  'onboarding/ws7-forms/errors.mjs'
]);

export const INDEPENDENCE_CHECKS = Object.freeze([
  { id: 'no_network_io', label: 'No network I/O in the shared provisioning path' },
  { id: 'no_env_credentials', label: 'No credential environment reads in the shared path' },
  { id: 'no_route_binding', label: 'No worker route bound by the shared path' },
  {
    id: 'worker_has_no_provisioning_import',
    label: 'Onboarding Worker reaches no M1-M4 module (allowed: the 5 reviewed ' +
      'ws7-forms modules named in the check detail)'
  },
  { id: 'harness_independence', label: 'WS14 harness uses production entry points only' },
  { id: 'no_second_publishing_stack', label: 'No second publishing stack in the shared path' }
]);

export const REQUIRED_CHECK_IDS = Object.freeze(INDEPENDENCE_CHECKS.map(check => check.id));

const NETWORK_PATTERNS = Object.freeze([
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bnew\s+WebSocket\s*\(/,
  /\bfrom\s+['"](?:node:)?https?['"]/,
  /\brequire\(\s*['"](?:node:)?https?['"]\s*\)/,
  /\bfrom\s+['"]undici['"]/,
  /\bfrom\s+['"]axios['"]/
]);

const ENV_PATTERN = /process\s*\.\s*env|import\s*\.\s*meta\s*\.\s*env/;
const ROUTE_PATTERNS = Object.freeze([
  /addEventListener\(\s*['"]fetch['"]/,
  /export\s+default\s*\{[\s\S]{0,200}?\bfetch\s*[:(]/
]);
const PROVIDER_ENDPOINT = /api\.github\.com|api\.cloudflare\.com|githubusercontent\.com/;
const GIT_CLIENT = /\bgit\s+(?:push|commit|merge)\b|simple-git|isomorphic-git/;

function specifiersOf(text) {
  const found = new Set();
  for (const match of text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) found.add(match[1]);
  for (const match of text.matchAll(/\bimport\s+['"]([^'"]+)['"]/g)) found.add(match[1]);
  for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) found.add(match[1]);
  for (const match of text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) found.add(match[1]);
  return [...found];
}

// A pure POSIX path normaliser, so matching never depends on the host platform.
function normalisePath(path) {
  const parts = [];
  for (const part of String(path).split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

/**
 * Resolve a relative specifier against the file that wrote it. A bare or
 * absolute specifier is returned normalised and otherwise untouched.
 */
export function resolveSpecifier(fromPath, specifier) {
  if (typeof fromPath !== 'string' || typeof specifier !== 'string') {
    throw new TypeError('resolveSpecifier needs a path and a specifier');
  }
  if (!specifier.startsWith('.')) return normalisePath(specifier);
  const directory = fromPath.split('/').slice(0, -1).join('/');
  return normalisePath(directory + '/' + specifier);
}

// Walk the import graph from the onboarding Worker over the supplied sources.
// The walk is transitive through the reviewed ws7-forms allowlist (it does not
// stop at its boundary), records every relative import it cannot resolve, and
// fails the check on either condition: an M1-M4 module outside the allowlist, or
// an unresolved import that could be hiding one.
function workerGraph(workerPath, byPath) {
  const visited = new Set();
  const queue = [workerPath];
  const offending = [];
  const allowed = [];
  const unresolved = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    const file = byPath.get(current);
    if (!file) {
      unresolved.push(current);
      continue;
    }
    for (const specifier of specifiersOf(file.text)) {
      const resolved = resolveSpecifier(current, specifier);
      if (WORKER_ALLOWED_PROVISIONING_IMPORTS.includes(resolved)) {
        allowed.push(resolved);
        if (byPath.has(resolved)) {
          if (!visited.has(resolved)) queue.push(resolved);
        } else {
          // An allowed module that was not supplied cannot be walked past, so
          // the graph would silently stop at its boundary. Fail closed.
          unresolved.push(resolved);
        }
        continue;
      }
      if (PROVISIONING_MODULE_FRAGMENTS.some(fragment => resolved.includes(fragment))) {
        offending.push(resolved);
        continue;
      }
      if (!specifier.startsWith('.')) continue;
      if (byPath.has(resolved)) {
        if (!visited.has(resolved)) queue.push(resolved);
      } else {
        unresolved.push(resolved);
      }
    }
  }
  return Object.freeze({
    visited: Object.freeze([...visited]),
    offending: Object.freeze([...new Set(offending)].sort()),
    allowed: Object.freeze([...new Set(allowed)].sort()),
    unresolved: Object.freeze([...new Set(unresolved)].sort())
  });
}

function check(id, label, files, test) {
  const hits = [];
  for (const file of files) {
    if (test(file)) hits.push(file.path);
  }
  return Object.freeze({
    id,
    label,
    ok: hits.length === 0,
    detail: hits.length === 0
      ? 'no matching source found in ' + files.length + ' file(s)'
      : hits.slice(0, 5).join(', ')
  });
}

function fileList(files, prefixes) {
  return files.filter(file => prefixes.some(prefix => file.path.startsWith(prefix)) &&
    /\.(?:mjs|js|jsonc|json)$/.test(file.path));
}

// The scan's own pattern definitions are not production code.
const SCAN_DEFINITION = 'onboarding/ws14-security/independence.mjs';

export function scanIndependence({ files = [] } = {}) {
  if (!Array.isArray(files) || files.some(file =>
    !file || typeof file.path !== 'string' || typeof file.text !== 'string')) {
    throw new TypeError('scanIndependence needs { path, text } records');
  }
  const shared = fileList(files, SHARED_PATH_PREFIXES);
  const byPath = new Map(files.map(file => [normalisePath(file.path), file]));
  const worker = byPath.get('onboarding/worker.mjs') ?? null;
  const harness = files.filter(file => file.path.startsWith('tests/ws14-security/') &&
    /\.mjs$/.test(file.path));
  const checks = [];

  // Every check must be evaluable. An empty scan is a failed check, not a pass.
  if (shared.length === 0) {
    checks.push(Object.freeze({
      id: 'no_network_io', label: 'No network I/O in the shared provisioning path',
      ok: false, detail: 'no shared-path source files were supplied to the scan'
    }));
  } else {
    checks.push(check('no_network_io', 'No network I/O in the shared provisioning path',
      shared, file => NETWORK_PATTERNS.some(pattern => pattern.test(file.text))));
    checks.push(check('no_env_credentials', 'No credential environment reads in the shared path',
      shared, file => ENV_PATTERN.test(file.text)));
    checks.push(check('no_route_binding', 'No worker route bound by the shared path',
      shared, file => ROUTE_PATTERNS.some(pattern => pattern.test(file.text))));
    checks.push(check('no_second_publishing_stack', 'No second publishing stack in the shared path',
      shared.filter(file => file.path !== SCAN_DEFINITION),
      file => PROVIDER_ENDPOINT.test(file.text) || GIT_CLIENT.test(file.text)));
  }

  const WORKER_CHECK_LABEL = 'Onboarding Worker reaches no M1-M4 module (allowed: the 5 reviewed ' +
    'ws7-forms modules named in the check detail)';

  if (!worker) {
    checks.push(Object.freeze({
      id: 'worker_has_no_provisioning_import',
      label: WORKER_CHECK_LABEL,
      ok: false,
      detail: 'onboarding/worker.mjs was not supplied to the scan'
    }));
  } else {
    const graph = workerGraph('onboarding/worker.mjs', byPath);
    const allowedNamed = graph.allowed.length > 0
      ? graph.allowed.join(', ')
      : 'none imported';
    const ok = graph.offending.length === 0 && graph.unresolved.length === 0;
    const detailParts = [];
    if (graph.offending.length > 0) {
      detailParts.push('M1-M4 module reachable from onboarding/worker.mjs: ' +
        graph.offending.join(', ') + ' (only the reviewed ws7-forms allowlist is allowed)');
    }
    if (graph.unresolved.length > 0) {
      detailParts.push(graph.unresolved.length + ' relative import(s) could not be resolved ' +
        'from the supplied sources: ' + graph.unresolved.slice(0, 5).join(', ') +
        (graph.unresolved.length > 5 ? ', …' : ''));
    }
    checks.push(Object.freeze({
      id: 'worker_has_no_provisioning_import',
      label: WORKER_CHECK_LABEL,
      ok,
      detail: ok
        ? 'walked ' + graph.visited.length + ' module(s) from onboarding/worker.mjs; every ' +
          'relative import resolved; allowed ws7-forms modules: ' + allowedNamed
        : detailParts.join('; ')
    }));
  }

  if (harness.length === 0) {
    checks.push(Object.freeze({
      id: 'harness_independence',
      label: 'WS14 harness uses production entry points only',
      ok: false,
      detail: 'no tests/ws14-security sources were supplied to the scan'
    }));
  } else {
    const imports = harness.flatMap(file => specifiersOf(file.text).map(specifier => ({
      file: file.path,
      specifier,
      resolved: resolveSpecifier(file.path, specifier)
    })));
    const implementer = imports.filter(({ resolved }) =>
      IMPLEMENTER_HARNESS_FRAGMENTS.some(fragment => resolved.includes(fragment)));
    const production = new Set(imports
      .filter(({ resolved }) => /(?:^|\/)(?:src\/ws2-provisioning\/|src\/ws3-security\/|onboarding\/ws4-orchestration\/|onboarding\/ws5-lifecycle\/|onboarding\/ws8-existing\/|onboarding\/ws10-catalog\/|onboarding\/ws12-operational\/)/.test(resolved))
      .map(({ resolved }) => resolved));
    const ok = implementer.length === 0 && production.size >= 2;
    checks.push(Object.freeze({
      id: 'harness_independence',
      label: 'WS14 harness uses production entry points only',
      ok,
      detail: ok
        ? production.size + ' production entry point(s), 0 implementer fixtures'
        : (implementer.length
            ? 'implementer fixture import: ' + implementer.slice(0, 5)
              .map(item => item.file + ' -> ' + item.specifier + ' (resolved: ' + item.resolved + ')')
              .join(', ')
            : 'no production entry point imports found')
    }));
  }

  const problems = checks.filter(item => !item.ok).map(item => ({
    code: 'independence_check_failed',
    check: item.id,
    detail: item.detail
  }));

  return Object.freeze({
    v: INDEPENDENCE_VERSION,
    kind: INDEPENDENCE_KIND,
    ok: problems.length === 0,
    checks: Object.freeze(checks),
    problems: Object.freeze(problems),
    scanned: Object.freeze({
      files: files.length,
      sharedPath: shared.length,
      harness: harness.length,
      workerPresent: Boolean(worker)
    })
  });
}

export function assertIndependenceScan(scan) {
  if (!scan || scan.kind !== INDEPENDENCE_KIND || scan.v !== INDEPENDENCE_VERSION) {
    throw new TypeError('An independence scan record is required');
  }
  const ids = new Set((scan.checks ?? []).map(item => item.id));
  for (const required of REQUIRED_CHECK_IDS) {
    if (!ids.has(required)) {
      throw new TypeError('The independence scan is missing check ' + required);
    }
  }
  for (const item of scan.checks) {
    if (typeof item.ok !== 'boolean' || typeof item.detail !== 'string') {
      throw new TypeError('Independence check ' + item.id + ' is malformed');
    }
  }
  return scan;
}
