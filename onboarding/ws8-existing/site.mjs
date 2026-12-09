// Trusted owner/site binding shared by the WS8 adapters.
//
// Both values must come from the server-side session and live launch job. They
// are never accepted from a browser, a model or a stored toolkit card: every
// adapter re-derives its exact review from them and re-checks the provider
// identity before a write.
import { refuse } from './errors.mjs';

export const ACCOUNT = /^[a-f0-9]{32}$/i;
export const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export const DIGEST = /^[a-f0-9]{64}$/i;
export const SHA40 = /^[a-f0-9]{40}$/i;
export const LOGIN = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
export const REPOSITORY = /^esp-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PROJECT_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const HOST = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)+$/;
export const MAILBOX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const positive = value => Number.isSafeInteger(value) && value > 0;

export function bindOwner(owner) {
  if (!owner || !positive(owner.githubUserId) ||
      typeof owner.githubLogin !== 'string' || !LOGIN.test(owner.githubLogin) ||
      typeof owner.cloudflareAccountId !== 'string' || !ACCOUNT.test(owner.cloudflareAccountId))
    refuse('verified_owner_required');
  return Object.freeze({
    githubUserId: owner.githubUserId,
    githubLogin: owner.githubLogin,
    cloudflareAccountId: owner.cloudflareAccountId.toLowerCase()
  });
}

/**
 * A managed site as recorded by the live launch job. `baseCommitSha` is the
 * exact commit the owner reviewed; every review digest binds it so a later
 * edit cannot be published under an older approval.
 */
export function bindSite(site) {
  if (!site || typeof site.jobId !== 'string' || !UUID.test(site.jobId) ||
      !positive(site.repositoryId) ||
      typeof site.repositoryName !== 'string' || !REPOSITORY.test(site.repositoryName) ||
      site.pagesProjectName !== site.repositoryName + '-site' ||
      typeof site.pagesProjectId !== 'string' || !PROJECT_ID.test(site.pagesProjectId) ||
      (site.productionBranch ?? 'main') !== 'main' ||
      typeof site.baseCommitSha !== 'string' || !SHA40.test(site.baseCommitSha))
    refuse('verified_site_required');
  return Object.freeze({
    jobId: site.jobId,
    repositoryId: site.repositoryId,
    repositoryName: site.repositoryName,
    pagesProjectId: site.pagesProjectId,
    pagesProjectName: site.pagesProjectName,
    productionBranch: 'main',
    baseCommitSha: site.baseCommitSha.toLowerCase()
  });
}

/** True when the live site fence is exactly the site the review was built for. */
export function sameReviewedSite(review, site) {
  if (!review?.site || !review?.owner || !site) return false;
  const commit = site.expectedCommitSha ?? site.baseCommitSha;
  return site.jobId === review.site.jobId &&
    site.githubUserId === review.owner.githubUserId &&
    lower(site.githubLogin) === lower(review.owner.githubLogin) &&
    lower(site.cloudflareAccountId) === review.owner.cloudflareAccountId &&
    site.repositoryId === review.site.repositoryId &&
    site.repositoryName === review.site.repositoryName &&
    site.pagesProjectId === review.site.pagesProjectId &&
    site.pagesProjectName === review.site.pagesProjectName &&
    site.productionBranch === 'main' &&
    typeof commit === 'string' && commit.toLowerCase() === review.site.baseCommitSha &&
    site.status === 'live';
}

/** Hostname rules for a custom domain, shared by domain and email reviews. */
export function bindHostname(raw) {
  if (typeof raw !== 'string' || raw !== raw.trim()) refuse('hostname_required');
  const host = raw.toLowerCase();
  if (!HOST.test(host) || host.length > 253 || host.endsWith('.pages.dev') ||
      /(?:^|\.)(?:localhost|local|internal|invalid|test)$/.test(host))
    refuse('verified_custom_hostname_required');
  return host;
}
