// The closed adapter operation registry.
//
// A service manifest may name a resource and supply typed *values*. It may never
// name an HTTP method, URL, endpoint, header, body or credential: those live only
// in an adapter implementation selected by the wiring stream. This registry is
// the complete set of operations the contract can ask for. An unknown operation,
// an operation from the wrong provider, an unexpected parameter, or a forbidden
// call-shaped key is rejected before any adapter is reachable.
//
// IDs are stable. Renaming one is a breaking contract change and needs a new
// manifest version.

import { fail } from './errors.mjs';
import { isDigest } from './canonical.mjs';

export const OPERATION_VERSION = 1;

const PATTERN = Object.freeze({
  BRANCH: /^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,253}[A-Za-z0-9])?$/,
  // Public files may start with `_` (public/_redirects, public/_headers) and
  // must stay under public/, with no `.`/`..` segment and no doubled slash.
  SITE_PATH: /^public\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9_.-]+(?:\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9_.-]+)*$/,
  HOSTNAME: /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
  EMAIL: /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
  DATE: /^\d{4}-\d{2}-\d{2}$/,
  RESOURCE_KEY: /^[a-z][a-z0-9_]{0,63}$/,
  SHA40: /^[a-f0-9]{40}$/,
  SHA256: /^[a-f0-9]{64}$/
});

const string = (pattern, { max = 2048 } = {}) => Object.freeze({ type: 'string', pattern, max });
const integer = (min, max) => Object.freeze({ type: 'integer', min, max });
const boolean = () => Object.freeze({ type: 'boolean' });
const literal = value => Object.freeze({ type: 'literal', value });
const strEnum = values => Object.freeze({ type: 'enum', values: Object.freeze([...values]) });
const array = (items, { min = 1, max = 128 } = {}) => Object.freeze({ type: 'array', items, min, max });
const object = fields => Object.freeze({
  type: 'object', fields: Object.freeze({ ...fields }), exact: true
});
const sha40 = () => string(PATTERN.SHA40, { max: 40 });
const sha256 = () => string(PATTERN.SHA256, { max: 64 });
const branch = () => string(PATTERN.BRANCH, { max: 255 });
const hostname = () => string(PATTERN.HOSTNAME, { max: 253 });
const sitePath = () => string(PATTERN.SITE_PATH, { max: 255 });

const fileEntry = object({
  path: sitePath(),
  sha256: sha256(),
  bytes: integer(1, 2 * 1024 * 1024)
});

const empty = object({});

function operation(id, provider, resourceKinds, effect, input, summary) {
  return Object.freeze({
    v: OPERATION_VERSION,
    id,
    provider,
    resourceKinds: Object.freeze([...resourceKinds]),
    effect,
    mutating: effect !== 'read',
    requiresApproval: effect !== 'read',
    input,
    summary
  });
}

export const OPERATIONS = Object.freeze({
  'github.repository.create': operation(
    'github.repository.create', 'github', ['github-repository'], 'create',
    object({ private: literal(true), description: string(/^[A-Za-z0-9 .,:_-]{1,160}$/, { max: 160 }) }),
    'Create one private repository in the owner account. The name comes from the deterministic identity, never from params.'
  ),
  'github.files.commit': operation(
    'github.files.commit', 'github', ['github-files'], 'mutate',
    object({
      branch: branch(),
      expectedHeadOid: sha40(),
      message: string(/^[A-Za-z0-9 .,:_()\/-]{1,160}$/, { max: 160 }),
      files: array(fileEntry, { min: 1, max: 128 })
    }),
    'One atomic commit for every approved file, guarded by expectedHeadOid. No per-file partial commit is permitted.'
  ),
  'cloudflare.pages.project.create': operation(
    'cloudflare.pages.project.create', 'cloudflare', ['pages-project'], 'create',
    object({
      productionBranch: branch(),
      analytics: boolean(),
      buildCommand: literal(''),
      destinationDir: literal('public'),
      rootDir: literal('/')
    }),
    'Create one Pages project connected to the repository recorded by the dependency receipt.'
  ),
  'cloudflare.pages.project.delete': operation(
    'cloudflare.pages.project.delete', 'cloudflare', ['pages-project'], 'delete',
    empty,
    'Delete the recorded Pages project. Destructive and only valid in an approved uninstall plan.'
  ),
  'cloudflare.pages.domain.attach': operation(
    'cloudflare.pages.domain.attach', 'cloudflare', ['pages-domain'], 'mutate',
    object({ hostname: hostname() }),
    'Attach exactly one reviewed hostname to the recorded Pages project.'
  ),
  'cloudflare.pages.domain.detach': operation(
    'cloudflare.pages.domain.detach', 'cloudflare', ['pages-domain'], 'delete',
    empty,
    'Detach the recorded hostname from the recorded Pages project.'
  ),
  'cloudflare.analytics.site.register': operation(
    'cloudflare.analytics.site.register', 'cloudflare', ['analytics-site'], 'create',
    object({ hostname: hostname() }),
    'Register one Web Analytics site for the recorded project hostname.'
  ),
  'cloudflare.analytics.site.delete': operation(
    'cloudflare.analytics.site.delete', 'cloudflare', ['analytics-site'], 'delete',
    empty,
    'Delete the recorded analytics site.'
  ),
  'cloudflare.d1.database.create': operation(
    'cloudflare.d1.database.create', 'cloudflare', ['d1-database'], 'create',
    empty,
    'Create one dedicated customer D1 database. The name comes from the deterministic identity.'
  ),
  'cloudflare.d1.database.delete': operation(
    'cloudflare.d1.database.delete', 'cloudflare', ['d1-database'], 'delete',
    empty,
    'Delete the recorded customer D1 database. Data destruction needs the uninstall acknowledgement.'
  ),
  'cloudflare.d1.schema.apply': operation(
    'cloudflare.d1.schema.apply', 'cloudflare', ['d1-schema'], 'mutate',
    object({ databaseKey: string(PATTERN.RESOURCE_KEY, { max: 64 }), schemaSha256: sha256() }),
    'Apply one exact reviewed schema to the recorded customer database.'
  ),
  'cloudflare.workers.script.upload': operation(
    'cloudflare.workers.script.upload', 'cloudflare', ['worker-script'], 'create',
    object({
      sourceSha256: sha256(),
      bindingsDigest: sha256(),
      compatibilityDate: string(PATTERN.DATE, { max: 10 })
    }),
    'Upload one exact reviewed Worker module. Secret values are never in the manifest or the digest.'
  ),
  'cloudflare.workers.script.delete': operation(
    'cloudflare.workers.script.delete', 'cloudflare', ['worker-script'], 'delete',
    empty,
    'Delete the recorded customer Worker script.'
  ),
  'cloudflare.turnstile.widget.create': operation(
    'cloudflare.turnstile.widget.create', 'cloudflare', ['turnstile-widget'], 'create',
    object({ domains: array(hostname(), { min: 1, max: 10 }), mode: literal('managed') }),
    'Create one managed Turnstile widget restricted to the recorded hostnames.'
  ),
  'cloudflare.turnstile.widget.delete': operation(
    'cloudflare.turnstile.widget.delete', 'cloudflare', ['turnstile-widget'], 'delete',
    empty,
    'Delete the recorded Turnstile widget.'
  ),
  'cloudflare.email.routing.rule.create': operation(
    'cloudflare.email.routing.rule.create', 'cloudflare', ['email-rule'], 'create',
    object({
      hostname: hostname(),
      alias: literal('contact'),
      destination: string(PATTERN.EMAIL, { max: 254 })
    }),
    'Create only the fixed contact@hostname forwarding rule to a verified destination. It never writes MX or nameservers.'
  ),
  'cloudflare.email.routing.rule.delete': operation(
    'cloudflare.email.routing.rule.delete', 'cloudflare', ['email-rule'], 'delete',
    empty,
    'Delete the recorded fixed forwarding rule. Email Routing enablement and MX stay owner-managed.'
  ),
  'cloudflare.pages.preview_policy.verify': operation(
    'cloudflare.pages.preview_policy.verify', 'cloudflare', ['pages-preview-policy'], 'read',
    empty,
    'Read and verify the recorded project preview policy. This operation writes nothing.'
  )
});

export const OPERATION_IDS = Object.freeze(Object.keys(OPERATIONS));

export function getOperation(id) {
  const entry = OPERATIONS[id];
  if (!entry) fail('unknown_operation', 'Unknown adapter operation: ' + String(id));
  return entry;
}

export function operationsForProvider(provider) {
  return OPERATION_IDS.filter(id => OPERATIONS[id].provider === provider);
}

// ---------------------------------------------------------------------------
// Typed parameter validation
// ---------------------------------------------------------------------------

function matches(schema, value) {
  if (schema.type === 'string') {
    return typeof value === 'string' && value.length <= schema.max && schema.pattern.test(value);
  }
  if (schema.type === 'integer') {
    return Number.isSafeInteger(value) && value >= schema.min && value <= schema.max;
  }
  if (schema.type === 'boolean') return typeof value === 'boolean';
  if (schema.type === 'literal') return value === schema.value;
  if (schema.type === 'enum') return schema.values.includes(value);
  if (schema.type === 'array') return Array.isArray(value);
  if (schema.type === 'object') return value && typeof value === 'object' && !Array.isArray(value);
  return false;
}

function explain(schema) {
  switch (schema.type) {
    case 'string': return 'a string matching ' + String(schema.pattern);
    case 'integer': return 'an integer between ' + schema.min + ' and ' + schema.max;
    case 'boolean': return 'a boolean';
    case 'literal': return JSON.stringify(schema.value);
    case 'enum': return 'one of ' + schema.values.join(', ');
    case 'array': return 'an array';
    case 'object': return 'an object with exactly ' + Object.keys(schema.fields).join(', ');
    default: return schema.type;
  }
}

function validateValue(schema, value, path, issues) {
  if (schema.type === 'object') {
    if (!matches(schema, value)) {
      issues.push({ path, code: 'type_mismatch', expected: explain(schema) });
      return;
    }
    const fields = Object.keys(schema.fields);
    for (const key of Object.keys(value)) {
      if (!fields.includes(key)) issues.push({ path: path + '.' + key, code: 'unknown_field' });
    }
    for (const key of fields) {
      if (!Object.hasOwn(value, key)) {
        issues.push({ path: path + '.' + key, code: 'missing_field' });
        continue;
      }
      validateValue(schema.fields[key], value[key], path + '.' + key, issues);
    }
    return;
  }
  if (schema.type === 'array') {
    if (!matches(schema, value)) {
      issues.push({ path, code: 'type_mismatch', expected: explain(schema) });
      return;
    }
    if (value.length < schema.min || value.length > schema.max) {
      issues.push({ path, code: 'length_out_of_range', min: schema.min, max: schema.max });
    }
    value.forEach((item, index) => validateValue(schema.items, item, path + '[' + index + ']', issues));
    return;
  }
  if (!matches(schema, value)) {
    issues.push({ path, code: schema.type === 'enum' ? 'enum_mismatch' : 'type_mismatch', expected: explain(schema) });
  }
}

export function validateOperationParams(id, params) {
  const operation = getOperation(id);
  const issues = [];
  validateValue(operation.input, params, '$', issues);
  return Object.freeze({
    ok: issues.length === 0,
    issues: Object.freeze(issues.map(issue => Object.freeze(issue)))
  });
}

export function assertOperationParams(id, params) {
  const result = validateOperationParams(id, params);
  if (!result.ok) {
    fail('invalid_operation_params', 'Parameters do not match the typed contract for ' + id,
      { operation: id, issues: result.issues });
  }
  return params;
}

export const PARAM_PATTERNS = PATTERN;
