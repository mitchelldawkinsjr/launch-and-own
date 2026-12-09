// One exact, owner-reviewable plan per existing toolkit feature.
//
// A review is digest-bound: the adapter recomputes it immediately before a
// write, so a changed hostname, mailbox, redirect rule, analytics consent,
// preview acknowledgement or base commit is refused instead of being applied
// under an older approval. Reviews never record consent. They emit an
// `authorizationRequest` for the wiring stream to store and approve separately.
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import { sha256Text } from '../../imported/bytes.mjs';
import { buildDomainApprovalReview } from '../../pipeline/domain-approval-review.mjs';
import { buildEmailRoutingApprovalReview } from '../../pipeline/approved-extension-consumer.mjs';
import {
  buildAnalyticsOptInReview,
  buildPreviewOptInReview,
  buildRedirectOptInReview,
  buildSeoOptInReview
} from '../../pipeline/option-feature-review.mjs';
import { buildSiteFilesProposal } from '../../pipeline/site-files-proposal.mjs';
import { getExistingService } from './catalog.mjs';
import { ExistingAdapterError } from './errors.mjs';
import {
  analyticsSteps, assertNoForbiddenMutations,
  domainSteps, emailSteps, previewSteps, publicationSteps
} from './mutations.mjs';
import { bindHostname, bindOwner, bindSite } from './site.mjs';

export const EXISTING_REVIEW_VERSION = 1;
export const EXISTING_REVIEW_KIND = 'launch-and-own-existing-adapter-review';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';

function reviewBody(review) {
  return {
    v: review.v,
    kind: review.kind,
    service: review.service,
    resourceKey: review.resourceKey,
    provider: review.provider,
    owner: review.owner,
    site: review.site,
    hostname: review.hostname ?? null,
    zone: review.zone ?? null,
    steps: review.steps,
    approval: review.approval,
    consent: review.consent,
    guards: review.guards,
    publication: review.publication ?? null,
    evidenceRequirements: review.evidenceRequirements
  };
}

export function existingReviewDigest(review) {
  return digestOf(reviewBody(review));
}

function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item, seen);
  return value;
}

function authorizedRequest(review, { kind, digest, payload }) {
  return Object.freeze({
    kind,
    jobId: review.site.jobId,
    githubUserId: review.owner.githubUserId,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    approvalDigest: digest,
    payload: Object.freeze({
      ...payload,
      service: review.service,
      resourceKey: review.resourceKey,
      ws8Version: review.v,
      // Filled after the digest is known; the stored row binds both digests.
      ws8ReviewDigest: null
    })
  });
}

function finish(review) {
  review.reviewDigest = existingReviewDigest(review);
  review.authorizationRequest = Object.freeze({
    ...review.authorizationRequest,
    payload: Object.freeze({
      ...review.authorizationRequest.payload,
      ws8ReviewDigest: review.reviewDigest
    })
  });
  deepFreeze(review);
  assertNoForbiddenMutations(review.steps,
    getExistingService(review.service).forbidden);
  return review;
}

function baseReview({ service: serviceId, owner, site, hostname = null }) {
  const descriptor = getExistingService(serviceId);
  return {
    v: EXISTING_REVIEW_VERSION,
    kind: EXISTING_REVIEW_KIND,
    service: descriptor.id,
    resourceKey: descriptor.resourceKey,
    provider: descriptor.provider,
    label: descriptor.label,
    owner: bindOwner(owner),
    site: bindSite(site),
    hostname,
    steps: [],
    approval: null,
    consent: null,
    guards: null,
    evidenceRequirements: Object.freeze([...descriptor.evidence]),
    notes: descriptor.notes,
    availability: 'not_available',
    promotion: Object.freeze({
      available: false,
      reason: 'live_provider_evidence_required',
      note: 'A local contract proof is not live provider evidence and cannot promote the service.'
    })
  };
}

// ---------------------------------------------------------------------------
// Custom domain
// ---------------------------------------------------------------------------

export function buildDomainAdapterReview({ owner, site, hostname, domainConsent } = {}) {
  const review = baseReview({ service: 'domain', owner, site });
  const host = bindHostname(hostname);
  const planner = buildDomainApprovalReview({
    githubUserId: review.owner.githubUserId,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    hostname: host,
    domainConsent: domainConsent === true
  });
  if (planner.status !== 'awaiting_domain_approval' || !planner.approvalDigest)
    refuse(planner.reason || 'domain_owner_consent_required');

  review.hostname = host;
  review.steps = domainSteps({
    accountId: review.owner.cloudflareAccountId,
    projectName: review.site.pagesProjectName,
    hostname: host
  });
  review.approval = Object.freeze({
    kind: 'domain',
    status: planner.status,
    digest: lower(planner.approvalDigest),
    plan: planner.plan
  });
  review.consent = Object.freeze({ domainConsent: true });
  review.guards = Object.freeze({
    dnsWriteAuthorized: false,
    mxWriteAuthorized: false,
    nameserverChangeAuthorized: false,
    mailboxHosting: false,
    credentialsTouched: false,
    detachKeepsDns: true
  });
  review.authorizationRequest = authorizedRequest(review, {
    kind: 'domain',
    digest: review.approval.digest,
    payload: { hostname: host }
  });
  return finish(review);
}

// ---------------------------------------------------------------------------
// Email routing
// ---------------------------------------------------------------------------

const ZONE_ID = /^[a-f0-9]{32}$/i;

/**
 * Resolve the provider zone before the review. The wiring reads it with the
 * shipped `readOwnedZone` and passes it in; the reviewed zone id is then bound
 * into the review digest (via `zone`, the step path and the payload), so the
 * stored approval names the exact zone and a replacement zone found for the
 * same hostname at apply time is refused (`email_zone_changed`).
 */
function bindZone(zone, hostname) {
  if (!zone || typeof zone !== 'object' ||
      typeof zone.id !== 'string' || !ZONE_ID.test(zone.id) ||
      typeof zone.name !== 'string' || !zone.name) refuse('owned_zone_required');
  const name = zone.name.toLowerCase();
  if (hostname !== name && !hostname.endsWith('.' + name)) refuse('owned_zone_required');
  return Object.freeze({ id: zone.id.toLowerCase(), name });
}

export function buildEmailAdapterReview({
  owner, site, hostname, mailbox, zone, domainConsent
} = {}) {
  const review = baseReview({ service: 'email_routing', owner, site });
  const host = bindHostname(hostname);
  if (domainConsent !== true) refuse('domain_owner_consent_required');
  const reviewedZone = bindZone(zone, host);
  let planner;
  try {
    planner = buildEmailRoutingApprovalReview({
      githubUserId: review.owner.githubUserId,
      cloudflareAccountId: review.owner.cloudflareAccountId,
      hostname: host,
      mailbox
    });
  } catch (error) {
    refuse(error?.code === 'email_review_invalid' ? 'verified_external_mailbox_required' : 'email_review_invalid');
  }
  const destination = planner.plan.mailbox;

  review.hostname = host;
  review.zone = reviewedZone;
  review.steps = emailSteps({
    accountId: review.owner.cloudflareAccountId,
    zoneId: reviewedZone.id,
    hostname: host,
    mailbox: destination
  });
  review.approval = Object.freeze({
    kind: 'email',
    status: planner.status,
    digest: lower(planner.approvalDigest),
    plan: planner.plan
  });
  review.consent = Object.freeze({ domainConsent: true, mailbox: destination, alias: planner.plan.alias });
  review.guards = Object.freeze({
    alias: planner.plan.alias,
    sendingMailbox: false,
    mailboxHosting: false,
    dnsWriteAuthorized: false,
    mxWriteAuthorized: false,
    routingEnablementAuthorized: false,
    deliveryClaimed: false,
    credentialsTouched: false
  });
  review.authorizationRequest = authorizedRequest(review, {
    kind: 'email',
    digest: review.approval.digest,
    payload: {
      hostname: host, mailbox: destination, alias: planner.plan.alias, zoneId: reviewedZone.id
    }
  });
  return finish(review);
}

// ---------------------------------------------------------------------------
// Visitor insights
// ---------------------------------------------------------------------------

export function buildAnalyticsAdapterReview({
  owner, site, analyticsConsent, privacyBeaconConsent
} = {}) {
  const review = baseReview({ service: 'analytics', owner, site });
  if (privacyBeaconConsent !== true) refuse('privacy_beacon_consent_required');
  const planner = buildAnalyticsOptInReview({
    githubUserId: review.owner.githubUserId,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    pagesProjectName: review.site.pagesProjectName,
    analyticsConsent: analyticsConsent === true
  });
  if (planner.status !== 'awaiting_analytics_opt_in' || !planner.approvalDigest)
    refuse(planner.reason || 'analytics_owner_consent_required');

  review.hostname = review.site.pagesProjectName + '.pages.dev';
  review.steps = analyticsSteps({
    accountId: review.owner.cloudflareAccountId,
    projectName: review.site.pagesProjectName,
    hostname: review.hostname
  });
  review.approval = Object.freeze({
    kind: 'analytics',
    status: planner.status,
    digest: lower(planner.approvalDigest),
    plan: planner.plan
  });
  review.consent = Object.freeze({ analyticsConsent: true, privacyBeaconConsent: true });
  review.guards = Object.freeze({
    beaconClaimedLive: false,
    metricsClaimed: false,
    tokenExposed: false,
    dnsWriteAuthorized: false,
    credentialsTouched: false
  });
  review.authorizationRequest = authorizedRequest(review, {
    kind: 'analytics',
    digest: review.approval.digest,
    payload: {
      pagesProjectName: review.site.pagesProjectName,
      hostname: review.hostname,
      feature: 'cloudflare_web_analytics'
    }
  });
  return finish(review);
}

// ---------------------------------------------------------------------------
// SEO and redirects (one reviewed site-files publication)
// ---------------------------------------------------------------------------

async function publicationReview({
  service: serviceId, owner, site, kind, paths, origin, payload, merge, consent
}) {
  const review = baseReview({ service: serviceId, owner, site });
  if (!Array.isArray(paths) || paths.length === 0) refuse('tree_unreadable');
  const proposal = await buildSiteFilesProposal({ kind, payload, paths, origin });
  if (!proposal.ok) refuse(proposal.reason || 'proposal_refused');
  const files = [];
  for (const file of proposal.files) {
    files.push(Object.freeze({
      path: file.path,
      sha256: await sha256Text(file.content),
      bytes: new TextEncoder().encode(file.content).byteLength,
      content: file.content
    }));
  }
  review.steps = publicationSteps({
    kind,
    owner: review.owner.githubLogin,
    repository: review.site.repositoryName,
    baseBranch: 'main',
    files,
    merge: merge === true,
    proposalDigest: lower(proposal.digest)
  });
  review.approval = Object.freeze({
    kind,
    status: 'awaiting_publication_approval',
    digest: lower(proposal.digest)
  });
  review.consent = Object.freeze({ ...consent, merge: merge === true });
  review.publication = Object.freeze({
    kind,
    owner: review.owner.githubLogin,
    repository: review.site.repositoryName,
    repositoryId: review.site.repositoryId,
    baseBranch: 'main',
    baseCommitSha: review.site.baseCommitSha,
    paths: Object.freeze([...paths]),
    origin: origin ?? null,
    payload: Object.freeze({ ...(payload ?? {}) }),
    proposalDigest: lower(proposal.digest),
    files: Object.freeze(files.map(file => Object.freeze({
      path: file.path, sha256: file.sha256, bytes: file.bytes
    }))),
    merge: merge === true,
    addsOnly: true
  });
  review.guards = Object.freeze({
    dnsWriteAuthorized: false,
    pageRulesCreated: false,
    existingFilesReplaced: false,
    externalTargetsAllowed: false,
    historyRetained: true,
    credentialsTouched: false
  });
  review.authorizationRequest = authorizedRequest(review, {
    kind,
    digest: review.approval.digest,
    payload: {
      proposalDigest: review.publication.proposalDigest,
      baseCommitSha: review.site.baseCommitSha,
      files: review.publication.files,
      merge: merge === true
    }
  });
  return review;
}

export async function buildRedirectsAdapterReview({
  owner, site, hostname, paths, pathRules, wwwMode, redirectConsent, merge
} = {}) {
  const host = bindHostname(hostname);
  if (redirectConsent !== true) refuse('redirect_owner_consent_required');
  if ((wwwMode ?? 'none') !== 'none') refuse('www_redirect_unsupported');
  if (!Array.isArray(pathRules) || pathRules.length !== 1)
    refuse('redirect_rule_required');
  const planner = buildRedirectOptInReview({
    githubUserId: Number.isSafeInteger(owner?.githubUserId) ? owner.githubUserId : 0,
    cloudflareAccountId: owner?.cloudflareAccountId,
    hostname: host,
    redirectConsent: true,
    wwwMode: 'none',
    pathFrom: pathRules[0]?.from,
    pathTo: pathRules[0]?.to
  });
  if (planner.status !== 'awaiting_redirect_opt_in' || !planner.approvalDigest)
    refuse(planner.reason || 'redirect_review_refused');

  const review = await publicationReview({
    service: 'redirects',
    owner,
    site,
    kind: 'redirects',
    paths,
    origin: undefined,
    payload: { wwwMode: 'none', pathRules: planner.plan.proposed.pathRules },
    merge: merge === true,
    consent: { redirectConsent: true }
  });
  review.hostname = host;
  review.approval = Object.freeze({ ...review.approval, plannerDigest: lower(planner.approvalDigest) });
  return finish(review);
}

export async function buildSeoAdapterReview({
  owner, site, hostname, paths, origin, seoConsent, merge
} = {}) {
  const host = bindHostname(hostname);
  if (seoConsent !== true) refuse('seo_owner_consent_required');
  const planner = buildSeoOptInReview({
    githubUserId: Number.isSafeInteger(owner?.githubUserId) ? owner.githubUserId : 0,
    cloudflareAccountId: owner?.cloudflareAccountId,
    pagesProjectName: `${site?.repositoryName ?? ''}-site`,
    seoConsent: true
  });
  if (planner.status !== 'awaiting_seo_opt_in' || !planner.approvalDigest)
    refuse(planner.reason || 'seo_review_refused');
  if (typeof origin !== 'string' || !/^https:\/\/[a-z0-9.-]+$/.test(origin))
    refuse('origin_unverified');

  const review = await publicationReview({
    service: 'seo',
    owner,
    site,
    kind: 'seo',
    paths,
    origin,
    payload: {},
    merge: merge === true,
    consent: { seoConsent: true }
  });
  review.hostname = host;
  review.approval = Object.freeze({ ...review.approval, plannerDigest: lower(planner.approvalDigest) });
  return finish(review);
}

// ---------------------------------------------------------------------------
// Preview access
// ---------------------------------------------------------------------------

export function buildPreviewAdapterReview({
  owner, site, previewConsent, acknowledgePublicPreviews, hostname
} = {}) {
  const review = baseReview({ service: 'previews', owner, site });
  const planner = buildPreviewOptInReview({
    githubUserId: review.owner.githubUserId,
    cloudflareAccountId: review.owner.cloudflareAccountId,
    pagesProjectName: review.site.pagesProjectName,
    previewConsent: previewConsent === true,
    acknowledgePublicPreviews: acknowledgePublicPreviews === true
  });
  if (planner.status !== 'awaiting_preview_opt_in' || !planner.approvalDigest)
    refuse(planner.reason || 'preview_owner_consent_required');

  review.hostname = hostname ? bindHostname(hostname) : null;
  review.steps = previewSteps({
    accountId: review.owner.cloudflareAccountId,
    projectName: review.site.pagesProjectName
  });
  review.approval = Object.freeze({
    kind: 'pr_previews',
    status: planner.status,
    digest: lower(planner.approvalDigest),
    plan: planner.plan
  });
  review.consent = Object.freeze({ previewConsent: true, acknowledgePublicPreviews: true });
  review.guards = Object.freeze({
    writesPerformed: false,
    previewUrl: null,
    accessProtectionClaimed: false,
    accessApplicationCreated: false,
    credentialsTouched: false
  });
  review.authorizationRequest = authorizedRequest(review, {
    kind: 'pr_previews',
    digest: review.approval.digest,
    payload: {
      pagesProjectName: review.site.pagesProjectName,
      preview_deployment_setting: planner.plan.proposed.preview_deployment_setting,
      accessPolicyRequired: true
    }
  });
  return finish(review);
}

// ---------------------------------------------------------------------------

/** Recompute-and-compare before a write. A changed review is refused, not run. */
export function assertExistingReviewUnchanged(review) {
  if (!review || review.kind !== EXISTING_REVIEW_KIND ||
      typeof review.reviewDigest !== 'string' || !/^[a-f0-9]{64}$/.test(review.reviewDigest) ||
      typeof review.service !== 'string' || !review.site || !review.owner)
    refuse('review_required');
  if (existingReviewDigest(review) !== review.reviewDigest) refuse('review_changed');
  if (!Array.isArray(review.steps) || review.steps.length === 0) refuse('review_changed');
  assertNoForbiddenMutations(review.steps, getExistingService(review.service).forbidden);
  return review;
}

export { domainSteps, emailSteps, analyticsSteps, previewSteps, publicationSteps };
