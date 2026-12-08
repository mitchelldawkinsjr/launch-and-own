// Deterministic resource identity.
//
// Identity answers three separate questions:
//   1. Which logical resource is this?       -> identityDigest
//   2. Is this the same mutation as before?  -> idempotencyKey
//   3. What name does the provider see?      -> providerName
//
// The digest includes the tenant fence, service, resource key, kind and the
// resource's declared identity params. Artifact bytes, costs and unrelated
// options are deliberately excluded: changing a site's HTML must not create a
// second repository. Renaming a resource, changing the owner/account/site, or
// changing an identity param (for example a custom hostname) does.

import { canonicalJson, digestOf, sha256Hex, isDigest, deepFreeze } from './canonical.mjs';
import { fail } from './errors.mjs';
import { PARAM_PATTERNS } from './operations.mjs';

export const IDENTITY_VERSION = 1;

// Shared adapter/receipt boundary for provider-returned ids and names. One
// definition so both boundaries cannot drift. resourceId stays independently
// capped; resourceName covers the full catalogue name-template range (up to
// 255, including `@` in email rules). URL-shaped values are still refused by
// the credential scan.
export const PROVIDER_RESOURCE_ID = /^[A-Za-z0-9._:/#@-]{1,200}$/;
export const PROVIDER_RESOURCE_NAME = /^[A-Za-z0-9._:/#@-]{1,255}$/;

const LOGIN = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const ACCOUNT = /^[a-f0-9]{32}$/;
const OPAQUE = /^[a-z0-9_-]{1,128}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const INTERNAL_NAME = /^[a-z0-9][a-z0-9._#\/-]{0,254}$/;
const REPOSITORY = /^esp-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROJECT = /^esp-[a-z0-9]+(?:-[a-z0-9]+)*-site$/;
const ASSISTANT_REPOSITORY = /^[a-z0-9]+(?:-[a-z0-9]+)*-assistant$/;
const ASSISTANT_NAME = /^lo-assistant-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const NAME_TEMPLATES = Object.freeze({
  repository: Object.freeze({
    max: 100, pattern: REPOSITORY,
    build: names => 'esp-' + names.slug
  }),
  'pages-project': Object.freeze({
    max: 58, pattern: PROJECT,
    build: names => names.repo + '-site'
  }),
  'site-files': Object.freeze({
    max: 255, pattern: INTERNAL_NAME,
    build: (names, params) => names.repo + '#' + params.branch
  }),
  'analytics-site': Object.freeze({
    max: 253, pattern: PARAM_PATTERNS.HOSTNAME,
    build: (names, params) => params.hostname ?? names.project + '.pages.dev'
  }),
  'forms-widget': Object.freeze({
    max: 128, pattern: INTERNAL_NAME,
    build: names => 'launch-and-own-form-' + names.project
  }),
  'forms-database': Object.freeze({
    max: 128, pattern: INTERNAL_NAME,
    build: names => names.project + '-forms'
  }),
  'forms-schema': Object.freeze({
    max: 255, pattern: INTERNAL_NAME,
    build: names => names.project + '-forms#schema'
  }),
  'forms-worker': Object.freeze({
    max: 128, pattern: INTERNAL_NAME,
    build: names => names.project + '-form'
  }),
  'forms-site-connection': Object.freeze({
    max: 255, pattern: INTERNAL_NAME,
    build: (names, params) => names.project + '#' + params.branch
  }),
  'redirects-file': Object.freeze({
    max: 255, pattern: INTERNAL_NAME,
    build: names => names.repo + '#public/_redirects'
  }),
  'pages-domain': Object.freeze({
    max: 253, pattern: PARAM_PATTERNS.HOSTNAME,
    build: (names, params) => params.hostname
  }),
  'email-rule': Object.freeze({
    max: 254, pattern: PARAM_PATTERNS.EMAIL,
    build: (names, params) => 'contact@' + params.hostname
  }),
  'preview-policy': Object.freeze({
    max: 255, pattern: INTERNAL_NAME,
    build: names => names.project + '#preview-policy'
  }),
  'assistant-repository': Object.freeze({
    max: 100, pattern: ASSISTANT_REPOSITORY,
    build: names => names.slug + '-assistant'
  }),
  'assistant-database': Object.freeze({
    max: 63, pattern: ASSISTANT_NAME,
    build: names => 'lo-assistant-' + names.slug
  }),
  'assistant-worker': Object.freeze({
    max: 63, pattern: ASSISTANT_NAME,
    build: names => 'lo-assistant-' + names.slug
  }),
  'assistant-github-app': Object.freeze({
    max: 100, pattern: INTERNAL_NAME,
    build: names => names.slug + '-assistant-app'
  }),
  'assistant-access-application': Object.freeze({
    max: 63, pattern: ASSISTANT_NAME,
    build: names => 'lo-assistant-' + names.slug
  })
});

export function validateFence(fence) {
  if (!fence || typeof fence !== 'object' || Array.isArray(fence)) {
    fail('invalid_fence', 'A tenant fence is required');
  }
  const keys = Object.keys(fence).sort();
  if (keys.join(',') !== 'account,owner,site') {
    fail('invalid_fence', 'A tenant fence has exactly owner, account and site');
  }
  const { owner, account, site } = fence;
  if (!owner || typeof owner !== 'object' || Array.isArray(owner)) fail('invalid_fence', 'owner is required');
  if (Object.keys(owner).sort().join(',') !== 'id,login,provider') {
    fail('invalid_fence', 'owner has exactly provider, id and login');
  }
  if (owner.provider !== 'github') fail('invalid_fence', 'The owner provider must be github');
  if (!Number.isSafeInteger(owner.id) || owner.id < 1) fail('invalid_fence', 'owner.id must be a positive integer');
  if (typeof owner.login !== 'string' || !LOGIN.test(owner.login)) fail('invalid_fence', 'owner.login is invalid');

  if (!account || typeof account !== 'object' || Array.isArray(account)) fail('invalid_fence', 'account is required');
  if (Object.keys(account).sort().join(',') !== 'accountId,provider') {
    fail('invalid_fence', 'account has exactly provider and accountId');
  }
  if (account.provider !== 'cloudflare') fail('invalid_fence', 'The account provider must be cloudflare');
  if (typeof account.accountId !== 'string' || !ACCOUNT.test(account.accountId)) {
    fail('invalid_fence', 'account.accountId must be 32 lowercase hex characters');
  }

  if (!site || typeof site !== 'object' || Array.isArray(site)) fail('invalid_fence', 'site is required');
  if (Object.keys(site).sort().join(',') !== 'id,slug') fail('invalid_fence', 'site has exactly id and slug');
  if (typeof site.id !== 'string' || !OPAQUE.test(site.id)) fail('invalid_fence', 'site.id is invalid');
  if (typeof site.slug !== 'string' || !SLUG.test(site.slug) || site.slug.length > 40) {
    fail('invalid_fence', 'site.slug must be a lowercase hyphenated slug of at most 40 characters');
  }
  return deepFreeze({
    owner: { provider: 'github', id: owner.id, login: owner.login },
    account: { provider: 'cloudflare', accountId: account.accountId },
    site: { id: site.id, slug: site.slug }
  });
}

export function fenceDigest(fence) {
  return digestOf({ v: IDENTITY_VERSION, kind: 'tenant-fence', fence: validateFence(fence) });
}

export function sameFence(a, b) {
  try {
    return canonicalJson(validateFence(a)) === canonicalJson(validateFence(b));
  } catch {
    return false;
  }
}

export function siteNames(fence) {
  const { site } = validateFence(fence);
  return Object.freeze({
    slug: site.slug,
    repo: 'esp-' + site.slug,
    project: 'esp-' + site.slug + '-site',
    hostname: 'esp-' + site.slug + '-site.pages.dev'
  });
}

function pickIdentityParams(descriptor, params) {
  const picked = {};
  for (const key of descriptor.identityParams) {
    if (!Object.hasOwn(params, key)) {
      fail('missing_identity_param',
        'Resource ' + descriptor.key + ' requires identity param ' + key);
    }
    picked[key] = params[key];
  }
  return picked;
}

export function resolveProviderName(descriptor, params, fence) {
  const template = NAME_TEMPLATES[descriptor.nameTemplate];
  if (!template) fail('unknown_name_template', 'Unknown name template: ' + String(descriptor.nameTemplate));
  const names = siteNames(fence);
  let value;
  try {
    value = template.build(names, params);
  } catch {
    fail('invalid_provider_name', 'Cannot derive a provider name for ' + descriptor.key);
  }
  if (typeof value !== 'string' || value.length < 1 || value.length > template.max ||
      !template.pattern.test(value)) {
    fail('invalid_provider_name', 'Derived provider name is not valid for ' + descriptor.key, { value });
  }
  return value;
}

export function resourceIdentity({ fence, serviceId, descriptor, params }) {
  if (!descriptor || typeof descriptor !== 'object') fail('invalid_resource', 'A resource descriptor is required');
  const normalizedFence = validateFence(fence);
  if (typeof serviceId !== 'string' || !serviceId) {
    fail('invalid_resource', 'serviceId is required');
  }
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    fail('invalid_resource', 'Resource params must be an object');
  }
  const identityParams = pickIdentityParams(descriptor, params);
  const providerName = resolveProviderName(descriptor, params, normalizedFence);
  const payload = {
    v: IDENTITY_VERSION,
    kind: 'resource-identity',
    fence: normalizedFence,
    service: serviceId,
    key: descriptor.key,
    resourceKind: descriptor.kind,
    logicalName: descriptor.logicalName,
    nameTemplate: descriptor.nameTemplate,
    identityParams
  };
  const identityDigest = digestOf(payload);
  const idempotencyKey = sha256Hex('launch-and-own-idempotency-v1:' + identityDigest);
  return deepFreeze({
    v: IDENTITY_VERSION,
    service: serviceId,
    resourceKey: descriptor.key,
    resourceKind: descriptor.kind,
    provider: descriptor.provider,
    providerName,
    identityDigest,
    idempotencyKey,
    identityParams
  });
}

export function identityScope({ fence, serviceId, descriptors, paramsByKey }) {
  const identities = descriptors.map(descriptor =>
    resourceIdentity({ fence, serviceId, descriptor, params: paramsByKey[descriptor.key] ?? {} }));
  identities.sort((a, b) => a.resourceKey.localeCompare(b.resourceKey));
  return deepFreeze({
    v: IDENTITY_VERSION,
    fence: validateFence(fence),
    service: serviceId,
    identities,
    scopeDigest: digestOf({ v: IDENTITY_VERSION, kind: 'identity-scope', identities })
  });
}

export function scopeDigest(identities) {
  const ordered = [...identities].sort((a, b) => a.resourceKey.localeCompare(b.resourceKey));
  return digestOf({ v: IDENTITY_VERSION, kind: 'identity-scope', identities: ordered });
}

export function assertIdentityStable(previous, next) {
  if (!previous || !next) fail('identity_missing', 'Two resource identities are required');
  for (const field of ['identityDigest', 'idempotencyKey', 'providerName', 'resourceKind', 'provider']) {
    if (previous[field] !== next[field]) {
      fail('identity_changed',
        'Resource identity changed (' + field + '); this is a new resource, not an update',
        { resourceKey: previous.resourceKey, field });
    }
  }
  return true;
}

export function isIdentity(value) {
  return Boolean(value) && typeof value === 'object' &&
    typeof value.resourceKey === 'string' &&
    isDigest(value.identityDigest) && isDigest(value.idempotencyKey) &&
    typeof value.providerName === 'string';
}
