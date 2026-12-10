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
//                            the onboarding Worker does not import any M1-M3
//                            module, so none of this is live;
//   harness_independence     the WS14 harness imports production entry points
//                            and none of the implementer's scenario fixtures;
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

// The M1-M3 modules that must not be bound into the hosted Worker until a
// separate release approval.
export const PROVISIONING_MODULE_FRAGMENTS = Object.freeze([
  'ws4-orchestration',
  'ws5-lifecycle',
  'activation-shell',
  'ws7-forms',
  'ws8-existing',
  'ws10-catalog',
  'ws12-operational',
  'ws13-friction',
  'ws14-security'
]);

// Implementer-owned scenario/test harnesses the independent QA stream must not
// build on. Contract fixtures under `tests/fixtures/` are shared inputs, but
// these scenario builders are the implementation's own happy path.
export const IMPLEMENTER_HARNESS_FRAGMENTS = Object.freeze([
  'tests/ws4-orchestration/scenario',
  'tests/ws5-lifecycle/scenario',
  'tests/ws6-browser/scenario',
  'tests/ws13-friction/support',
  'onboarding/ws13-friction'
]);

export const INDEPENDENCE_CHECKS = Object.freeze([
  { id: 'no_network_io', label: 'No network I/O in the shared provisioning path' },
  { id: 'no_env_credentials', label: 'No credential environment reads in the shared path' },
  { id: 'no_route_binding', label: 'No worker route bound by the shared path' },
  { id: 'worker_has_no_provisioning_import', label: 'Onboarding Worker imports no M1-M3 module' },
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
  const worker = files.find(file => file.path === 'onboarding/worker.mjs') ?? null;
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

  if (!worker) {
    checks.push(Object.freeze({
      id: 'worker_has_no_provisioning_import',
      label: 'Onboarding Worker imports no M1-M3 module',
      ok: false,
      detail: 'onboarding/worker.mjs was not supplied to the scan'
    }));
  } else {
    const imports = specifiersOf(worker.text);
    const offending = imports.filter(specifier =>
      PROVISIONING_MODULE_FRAGMENTS.some(fragment => specifier.includes(fragment)));
    checks.push(Object.freeze({
      id: 'worker_has_no_provisioning_import',
      label: 'Onboarding Worker imports no M1-M3 module',
      ok: offending.length === 0,
      detail: offending.length === 0
        ? 'checked ' + imports.length + ' worker import(s)'
        : offending.join(', ')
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
    const imports = harness.flatMap(file => specifiersOf(file.text).map(specifier => ({ file: file.path, specifier })));
    const implementer = imports.filter(({ specifier }) =>
      IMPLEMENTER_HARNESS_FRAGMENTS.some(fragment => specifier.includes(fragment)));
    const production = new Set(imports
      .filter(({ specifier }) => /(?:src\/ws2-provisioning|src\/ws3-security|onboarding\/ws4-orchestration|onboarding\/ws5-lifecycle|onboarding\/ws8-existing|onboarding\/ws10-catalog|onboarding\/ws12-operational)/.test(specifier))
      .map(({ specifier }) => specifier));
    const ok = implementer.length === 0 && production.size >= 2;
    checks.push(Object.freeze({
      id: 'harness_independence',
      label: 'WS14 harness uses production entry points only',
      ok,
      detail: ok
        ? production.size + ' production entry point(s), 0 implementer fixtures'
        : (implementer.length
            ? 'implementer fixture import: ' + implementer.slice(0, 5)
              .map(item => item.file + ' -> ' + item.specifier).join(', ')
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
