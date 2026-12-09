// WS10 discovered-site detection.
//
// Compatible-site detection starts from evidence the onboarding flow already
// recorded: a verified launch row, a managed-site inventory record or an
// imported-site summary. This module normalises those shapes into one fenced
// site profile, derives only facts the record can support, and leaves anything
// it cannot prove as `null` (unknown) instead of guessing.
//
// It never reads a provider, a file, a secret or a URL. A caller that needs a
// fact the record does not hold gets `unknown`, and the compatibility layer
// asks for it (`needs_site_detail`) rather than claiming compatibility.

import { deepFreeze, digestOf } from '../../src/ws2-provisioning/index.mjs';
import { refuse } from './errors.mjs';

export const SITE_PROFILE_VERSION = 1;
export const SITE_PROFILE_KIND = 'launch-and-own-site-profile';
export const SITE_SOURCE_KINDS = Object.freeze(['zip', 'managed-existing', 'imported', 'unknown']);

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const SHA40 = /^[a-f0-9]{40}$/;
const ACCOUNT = /^[a-f0-9]{32}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const BRANCH = /^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,253}[A-Za-z0-9])?$/;
const FILE_PATH = /^(?!\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

const PROFILE_KEYS = Object.freeze([
  'digest', 'facts', 'files', 'hostnames', 'kind', 'owner', 'pagesProject',
  'pins', 'productionBranch', 'repository', 'siteId', 'sourceKind', 'v'
]);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const positive = value => Number.isSafeInteger(value) && value > 0;

function sha(value, label, { optional = true } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null;
    refuse('invalid_site_profile', label + ' is required');
  }
  if (typeof value !== 'string' || !SHA40.test(value.toLowerCase())) {
    refuse('invalid_site_profile', label + ' must be a 40-character commit SHA');
  }
  return value.toLowerCase();
}

function name(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !NAME.test(value)) {
    refuse('invalid_site_profile', label + ' is not a valid provider name');
  }
  return value;
}

function identityPair(id, display, label) {
  if (id === undefined || id === null) {
    if (display !== undefined && display !== null) {
      refuse('invalid_site_profile', label + ' has a name but no id');
    }
    return null;
  }
  if (!positive(id) && (typeof id !== 'string' || !NAME.test(id))) {
    refuse('invalid_site_profile', label + ' id is invalid');
  }
  const resolvedName = name(display, label + ' name');
  if (resolvedName === null) {
    refuse('invalid_site_profile', label + ' needs both an id and a name');
  }
  return Object.freeze({ id, name: resolvedName });
}

function normalizePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
    refuse('invalid_site_profile', 'A site file path is invalid');
  }
  const trimmed = value.startsWith('./') ? value.slice(2) : value;
  if (/^[a-z]+:\/\//i.test(trimmed) || !FILE_PATH.test(trimmed)) {
    refuse('invalid_site_profile', 'A site file path must be a relative source path');
  }
  return trimmed;
}

/**
 * Detect what a source-file listing proves about a site. This is a pure
 * listing read: it never opens a file and never calls a provider.
 */
export function detectSiteFiles(paths) {
  if (!Array.isArray(paths)) {
    refuse('invalid_site_files', 'Site files must be an array of source paths');
  }
  const files = Object.freeze([...new Set(paths.map(normalizePath))]);
  const lower = files.map(path => path.toLowerCase());
  const publicIndexHtml = lower.includes('public/index.html') ||
    lower.includes('index.html') || lower.includes('public/index.htm');
  const hasRedirectsFile = lower.includes('public/_redirects');
  const dynamic = lower.some(path =>
    path.startsWith('functions/') || /(^|\/)_worker\.(js|mjs)$/.test(path));
  return deepFreeze({
    v: 1,
    kind: 'launch-and-own-site-file-detection',
    fileCount: files.length,
    publicIndexHtml,
    hasRedirectsFile,
    staticOnly: files.length === 0 ? null : !dynamic
  });
}

function readHostnames(raw) {
  const source = raw.hostnames ?? raw.domains ?? raw.verifiedHostnames ?? [];
  if (!Array.isArray(source)) {
    refuse('invalid_site_profile', 'hostnames must be an array');
  }
  const collected = new Set();
  for (const item of source) {
    const candidate = typeof item === 'string' ? item
      : isPlainObject(item) && item.verified === true ? item.hostname : null;
    if (candidate === null) continue;
    if (typeof candidate !== 'string' || !HOSTNAME.test(candidate.toLowerCase())) {
      refuse('invalid_site_profile', 'A hostname is invalid');
    }
    collected.add(candidate.toLowerCase());
  }
  return Object.freeze([...collected].sort());
}

function booleanFact(...values) {
  for (const value of values) {
    if (value === true || value === false) return value;
  }
  return null;
}

function revisionEvidence(raw) {
  const source = [raw.baseCommitSha, raw.expectedCommitSha, raw.commitSha, raw.lastCommitSha]
    .filter(value => value != null).map(value => sha(value, 'source commit'));
  const production = [
    raw.productionCommitSha, raw.deployment?.productionCommitSha,
    raw.deployment?.lastVerified?.commitSha, raw.publicationCheck?.productionCommitSha,
    raw.publicationCheck?.commitSha, raw.publicationCheck?.lastVerified?.commitSha,
    raw.verification?.commitSha
  ].filter(value => value != null).map(value => sha(value, 'production commit'));
  return {
    pins: Object.freeze({ baseCommitSha: source[0] ?? null, productionCommitSha: production[0] ?? null }),
    contradictory: new Set([...source, ...production]).size > 1
  };
}

function commitVerifiedFor({ raw, pins, contradictory, verifiedLaunch }) {
  if (pins.baseCommitSha === null) return null;
  if (contradictory || raw.publicationVerified === false) return false;
  const explicit = [raw.facts?.commitVerified, raw.verification?.commitVerified, raw.commitVerified];
  if (explicit.includes(false)) return false;
  // Persisted ZIP launch rows reach live only after the expected commit is verified.
  if (verifiedLaunch) return true;
  if (pins.productionCommitSha === null) return false;
  return explicit.includes(true) || raw.publicationVerified === true ||
    ['verified_deployment', 'verified'].includes(raw.deployment?.state) ||
    raw.publicationCheck?.state === 'verified_homepage';
}

function inferSourceKind(raw) {
  const declared = raw.sourceKind;
  if (declared !== undefined && declared !== null) {
    if (!SITE_SOURCE_KINDS.includes(declared) || declared === 'unknown') {
      refuse('invalid_site_source_kind', 'Unknown site source kind ' + String(declared));
    }
    return declared;
  }
  if (typeof raw.siteId === 'string' && raw.siteId.startsWith('managed_')) return 'managed-existing';
  if (raw.imported === true || raw.kind === 'imported') return 'imported';
  if (raw.status === 'live' && typeof raw.jobId === 'string' && raw.jobId.length > 0) return 'zip';
  return 'unknown';
}

/**
 * Normalise a discovered site record into the single profile every catalogue
 * decision uses. Extraneous database columns are ignored; every identity and
 * revision it keeps is validated.
 */
export function detectSiteProfile(raw) {
  if (!isPlainObject(raw)) refuse('invalid_site_profile', 'A site record is required');
  const githubUserId = raw.githubUserId;
  if (!positive(githubUserId)) {
    refuse('site_owner_required', 'The site record needs a GitHub user id');
  }
  const accountId = raw.cloudflareAccountId;
  if (typeof accountId !== 'string' || !ACCOUNT.test(accountId.toLowerCase())) {
    refuse('site_owner_required', 'The site record needs a Cloudflare account id');
  }
  const login = raw.githubLogin ?? raw.githubOwner ?? null;
  if (login !== null && (typeof login !== 'string' || !NAME.test(login))) {
    refuse('invalid_site_profile', 'The GitHub login is invalid');
  }
  if (typeof raw.githubLogin === 'string' && typeof raw.githubOwner === 'string' &&
      raw.githubLogin.toLowerCase() !== raw.githubOwner.toLowerCase()) {
    refuse('site_owner_mismatch', 'The site record has two different GitHub owners');
  }
  const siteId = raw.siteId ?? raw.jobId ?? null;
  if (typeof siteId !== 'string' || siteId.length === 0 || siteId.length > 128) {
    refuse('site_identity_required', 'The site record needs a site id');
  }

  const repository = identityPair(raw.repositoryId, raw.repositoryName, 'repository');
  const pagesProject = identityPair(raw.pagesProjectId, raw.pagesProjectName, 'pages project');
  const productionBranch = raw.productionBranch ?? raw.branch ?? null;
  if (productionBranch !== null &&
      (typeof productionBranch !== 'string' || !BRANCH.test(productionBranch))) {
    refuse('invalid_site_profile', 'The production branch is invalid');
  }
  const revision = revisionEvidence(raw);
  const sourceKind = inferSourceKind(raw);
  const verifiedLaunch = sourceKind === 'zip' && raw.status === 'live' &&
    typeof raw.jobId === 'string' && raw.jobId.length > 0;
  const pins = {
    ...revision.pins,
    productionCommitSha: revision.pins.productionCommitSha ??
      (verifiedLaunch ? revision.pins.baseCommitSha : null)
  };
  const hostnames = readHostnames(raw);
  const files = Array.isArray(raw.files)
    ? Object.freeze([...new Set(raw.files.map(normalizePath))].sort())
    : null;
  const fileFacts = files === null ? null : detectSiteFiles(files);
  const explicitFacts = isPlainObject(raw.facts) ? raw.facts : {};
  const explicitCapabilities = isPlainObject(raw.capabilities) ? raw.capabilities : {};

  // A detected dynamic handler is real evidence about the site's build, so it
  // wins over the "Pages project exists" inference even when the record also
  // carries a commit pin.
  const staticOnly = fileFacts?.staticOnly === false ? false
    : booleanFact(explicitFacts.staticOnly, fileFacts?.staticOnly);
  const pagesProveStatic = pagesProject !== null &&
    (pins.baseCommitSha !== null || pins.productionCommitSha !== null) &&
    staticOnly !== false;
  const staticHosting = staticOnly === false ? false : booleanFact(
    explicitFacts.staticHosting, raw.staticHosting, explicitCapabilities.static_hosting,
    pagesProveStatic ? true : null
  );
  const publicIndexHtml = booleanFact(
    explicitFacts.publicIndexHtml, raw.publicIndexHtml, raw.hasIndexHtml,
    fileFacts === null ? null : fileFacts.publicIndexHtml,
    typeof raw.homepageHtmlSha256 === 'string' && SHA256.test(raw.homepageHtmlSha256.toLowerCase())
      ? true
      : null
  );
  const commitVerified = commitVerifiedFor({
    raw, pins, contradictory: revision.contradictory, verifiedLaunch
  });

  const payload = {
    v: SITE_PROFILE_VERSION,
    kind: SITE_PROFILE_KIND,
    siteId,
    owner: Object.freeze({
      githubUserId,
      githubLogin: typeof login === 'string' ? login : null,
      cloudflareAccountId: accountId.toLowerCase()
    }),
    repository,
    pagesProject,
    productionBranch,
    sourceKind,
    pins,
    hostnames,
    files,
    facts: Object.freeze({ staticHosting, publicIndexHtml, staticOnly, commitVerified })
  };
  return deepFreeze({ ...payload, digest: digestOf(payload) });
}

/**
 * Re-validate a profile before a compatibility or display decision. A caller
 * cannot change a field without changing the digest. The SDK compares the
 * profile with the server discovery record before starting a job.
 */
export function assertSiteProfile(profile) {
  if (!isPlainObject(profile) ||
      Object.keys(profile).sort().join(',') !== [...PROFILE_KEYS].sort().join(',')) {
    refuse('invalid_site_profile', 'A normalised site profile is required');
  }
  if (profile.v !== SITE_PROFILE_VERSION || profile.kind !== SITE_PROFILE_KIND) {
    refuse('invalid_site_profile', 'Unsupported site profile version');
  }
  const rebuilt = detectSiteProfile({
    siteId: profile.siteId,
    githubUserId: profile.owner?.githubUserId,
    githubLogin: profile.owner?.githubLogin,
    cloudflareAccountId: profile.owner?.cloudflareAccountId,
    repositoryId: profile.repository?.id,
    repositoryName: profile.repository?.name,
    pagesProjectId: profile.pagesProject?.id,
    pagesProjectName: profile.pagesProject?.name,
    productionBranch: profile.productionBranch,
    ...(profile.sourceKind === 'unknown' ? {} : { sourceKind: profile.sourceKind }),
    baseCommitSha: profile.pins?.baseCommitSha,
    productionCommitSha: profile.pins?.productionCommitSha,
    hostnames: profile.hostnames,
    ...(profile.files === null ? {} : { files: profile.files }),
    facts: profile.facts
  });
  const { digest, ...payload } = profile;
  if (rebuilt.digest !== digest || digestOf(payload) !== digest) {
    refuse('site_profile_tampered',
      'The site profile facts do not match its recorded digest');
  }
  return profile;
}

export function sameSite(left, right) {
  return Boolean(left && right) && left.digest === right.digest;
}
