// Consented live-evidence gate for promotion.
//
// A local contract proof, a green unit test or an injected fake is never live
// evidence. Promotion needs owner-consented, provider-observed evidence for the
// exact review: the same tenant, hostname, mailbox, file digest or policy, and
// the same applied activation receipt. A claim the service cannot support
// (mailbox hosting, message delivery, Access protection, measured traffic) is
// refused instead of being repeated as copy.
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import { ExistingAdapterError } from './errors.mjs';

export const EXISTING_EVIDENCE_VERSION = 1;
export const EXISTING_EVIDENCE_SOURCE = 'owner-live';
export const MAX_EVIDENCE_AGE_SECONDS = 30 * 24 * 60 * 60;

const ACCOUNT = /^[a-f0-9]{32}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const SHA40 = /^[a-f0-9]{40}$/i;
const MX_TARGETS = Object.freeze([
  'route1.mx.cloudflare.net', 'route2.mx.cloudflare.net', 'route3.mx.cloudflare.net'
]);

const refuse = code => { throw new ExistingAdapterError(code); };
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const positive = value => Number.isSafeInteger(value) && value > 0;
const nowSeconds = () => Math.floor(Date.now() / 1000);

// The claim vocabulary mirrors each descriptor's `evidence` list in
// `catalog.mjs`, plus the two email claims that need their own record
// (`message_delivery`, `mailbox_hosting`). A claim here is only granted when the
// correlation below proves it.
const CLAIMS = Object.freeze({
  domain: ['hostname_active', 'served_commit_match', 'dns_untouched'],
  email_routing: ['rule_recorded', 'mx_ready', 'destination_verified', 'mailbox_hosting', 'message_delivery'],
  analytics: ['tag_registered', 'beacon_observed', 'metrics_measured'],
  redirects: ['files_published', 'redirect_301', 'served_commit_match'],
  seo: ['files_published', 'served_commit_match'],
  previews: ['policy_scoped', 'access_protected']
});

function commonProblems(service, review, evidence, now) {
  const problems = [];
  if (!evidence || evidence.v !== EXISTING_EVIDENCE_VERSION || evidence.service !== service)
    return ['evidence_invalid'];
  if (evidence.jobId !== review.site.jobId ||
      evidence.githubUserId !== review.owner.githubUserId ||
      lower(evidence.cloudflareAccountId) !== review.owner.cloudflareAccountId)
    problems.push('evidence_fence_mismatch');
  if (evidence.liveProvider !== true) problems.push('source_not_live');
  if (evidence.source !== EXISTING_EVIDENCE_SOURCE) problems.push('source_not_owner_live');
  const consent = evidence.consented;
  if (!consent || consent.ownerAccepted !== true ||
      typeof consent.consentId !== 'string' || consent.consentId.length < 8 ||
      !positive(consent.consentedAt))
    problems.push('owner_consent_required');
  if (!positive(evidence.observedAt)) problems.push('evidence_time_invalid');
  else {
    if (evidence.observedAt > now + 300) problems.push('evidence_from_future');
    if (now - evidence.observedAt > MAX_EVIDENCE_AGE_SECONDS) problems.push('evidence_too_old');
    if (positive(consent?.consentedAt) && evidence.observedAt < consent.consentedAt)
      problems.push('evidence_before_consent');
  }
  if (!Array.isArray(evidence.claims) || evidence.claims.some(claim => typeof claim !== 'string'))
    problems.push('claims_invalid');
  // Evidence must name this exact review. A tenant fence alone is not enough.
  if (typeof evidence.reviewDigest !== 'string' || evidence.reviewDigest !== review.reviewDigest)
    problems.push('evidence_review_changed');
  return problems;
}

/**
 * Evidence is only considered for promotion when it names the applied
 * activation receipt. Without this, a caller could supply a source and consent
 * that never belonged to the operation that actually ran.
 */
function activationProblems(review, evidence, activation) {
  const problems = [];
  if (!activation || typeof activation !== 'object' || Array.isArray(activation) ||
      activation.status !== 'applied' || activation.service !== review.service ||
      activation.jobId !== review.site.jobId ||
      activation.reviewDigest !== review.reviewDigest ||
      !activation.receipt || typeof activation.receipt !== 'object' ||
      Array.isArray(activation.receipt)) {
    problems.push('applied_activation_required');
    return problems;
  }
  if (typeof evidence?.receiptDigest !== 'string' ||
      evidence.receiptDigest !== digestOf(activation.receipt))
    problems.push('evidence_receipt_mismatch');
  return problems;
}

function exactMxTargets(targets) {
  if (!Array.isArray(targets) || targets.length !== MX_TARGETS.length) return false;
  const remaining = new Set(MX_TARGETS);
  for (const target of targets) {
    if (typeof target !== 'string' || !remaining.delete(lower(target).replace(/\.$/, ''))) return false;
  }
  return remaining.size === 0;
}

function deliveryEvidence(evidence, review, activation) {
  const delivery = evidence.correlation?.deliveryEvidence;
  if (!delivery) return null;
  const receipt = activation?.receipt ?? {};
  if (typeof delivery.messageId !== 'string' || delivery.messageId.length < 4 ||
      !positive(delivery.receivedAt) ||
      lower(delivery.receivedAtHost) !== review.hostname ||
      typeof delivery.headersDigest !== 'string' || !SHA256.test(delivery.headersDigest) ||
      lower(delivery.to) !== lower(receipt.alias ?? review.consent.alias) ||
      lower(delivery.deliveredTo) !== lower(receipt.mailbox ?? review.consent.mailbox))
    return null;
  return Object.freeze({
    messageId: delivery.messageId,
    receivedAt: delivery.receivedAt,
    receivedAtHost: lower(delivery.receivedAtHost),
    headersDigest: lower(delivery.headersDigest),
    to: lower(delivery.to),
    deliveredTo: lower(delivery.deliveredTo)
  });
}

function publicationHead(publication) {
  return typeof publication?.headSha === 'string' && SHA40.test(publication.headSha)
    ? publication.headSha.toLowerCase()
    : null;
}

/**
 * The published head and merge commit must come from the applied activation
 * receipt the store returned, not from a caller-supplied object. A caller can
 * still pass its own publication read for convenience, but when it disagrees
 * with the receipt the verdict records `publication_receipt_mismatch` and the
 * trusted receipt is what the deployment is checked against.
 */
function boundPublication(activation, publication) {
  const receipt = activation?.receipt;
  const trusted = receipt && typeof receipt === 'object' && !Array.isArray(receipt) &&
    typeof receipt.headSha === 'string' && SHA40.test(receipt.headSha)
    ? receipt
    : null;
  if (publication == null) return Object.freeze({ publication: trusted, problems: [] });
  const problems = [];
  if (trusted) {
    if (lower(publication.headSha) !== lower(trusted.headSha) ||
        (publication.merged === true) !== (trusted.merged === true) ||
        (trusted.merged === true &&
          lower(publication.mergeCommitSha ?? '') !== lower(trusted.mergeCommitSha ?? '')))
      problems.push('publication_receipt_mismatch');
  }
  return Object.freeze({
    publication: trusted ?? publication,
    problems: Object.freeze(problems)
  });
}

function deployedRevision(publication) {
  const head = publicationHead(publication);
  if (!head) return null;
  if (publication.merged !== true) return head;
  return typeof publication.mergeCommitSha === 'string' && SHA40.test(publication.mergeCommitSha)
    ? publication.mergeCommitSha.toLowerCase()
    : null;
}

function deploymentOriginAllowed(review, origin) {
  const origins = new Set(['https://' + review.site.pagesProjectName + '.pages.dev']);
  if (review.hostname) origins.add('https://' + review.hostname);
  if (review.publication?.origin) origins.add(review.publication.origin);
  return origins.has(origin);
}

function serviceProblems(service, review, evidence, publication, activation, now) {
  const correlation = evidence.correlation;
  if (!correlation || typeof correlation !== 'object' || Array.isArray(correlation))
    return ['correlation_required'];
  const problems = [];

  if (service === 'domain') {
    if (correlation.hostname !== review.hostname) problems.push('hostname_mismatch');
    if (correlation.pagesProjectId !== review.site.pagesProjectId)
      problems.push('project_mismatch');
    if (correlation.pagesDomainStatus !== 'active') problems.push('hostname_not_active');
    if (lower(correlation.servedCommitSha) !== review.site.baseCommitSha)
      problems.push('served_commit_mismatch');
    if (correlation.httpsResponded !== true) problems.push('hostname_not_serving');
    if (correlation.dnsRecordsChanged !== false) problems.push('dns_change_unverified');
  }

  if (service === 'email_routing') {
    const receipt = activation?.receipt ?? {};
    const alias = receipt.alias ?? review.consent.alias;
    const mailbox = receipt.mailbox ?? review.consent.mailbox;
    if (lower(correlation.alias) !== lower(alias)) problems.push('alias_mismatch');
    if (lower(correlation.mailbox) !== lower(mailbox)) problems.push('mailbox_mismatch');
    if (typeof correlation.ruleId !== 'string' || !correlation.ruleId) problems.push('rule_missing');
    else if (receipt.ruleId && correlation.ruleId !== receipt.ruleId) problems.push('rule_mismatch');
    if (typeof correlation.zoneId !== 'string' || !ACCOUNT.test(correlation.zoneId))
      problems.push('zone_missing');
    else if (receipt.zoneId && lower(correlation.zoneId) !== lower(receipt.zoneId))
      problems.push('zone_mismatch');
    if (correlation.routingEnabled !== true) problems.push('routing_not_enabled');
    if (!exactMxTargets(correlation.mxTargets)) problems.push('mx_not_ready');
    if (correlation.destinationVerified !== true) problems.push('destination_unverified');
    if (correlation.mailboxHosting === true &&
        (!correlation.hostedMailbox || typeof correlation.hostedMailbox.address !== 'string' ||
          !correlation.hostedMailbox.provider))
      problems.push('mailbox_hosting_evidence_missing');
  }

  if (service === 'analytics') {
    if (correlation.hostname !== review.hostname) problems.push('hostname_mismatch');
    if (typeof correlation.siteTag !== 'string' || !ACCOUNT.test(correlation.siteTag))
      problems.push('site_tag_missing');
    if (lower(correlation.servedCommitSha) !== review.site.baseCommitSha)
      problems.push('served_commit_mismatch');
    const claims = new Set(evidence.claims ?? []);
    if (claims.has('beacon_observed') && correlation.beaconObserved !== true)
      problems.push('beacon_not_observed');
    if (claims.has('metrics_measured')) {
      const metrics = correlation.metrics;
      if (!metrics || metrics.status !== 'queried' || !positive(metrics.queriedAt) ||
          !Number.isSafeInteger(metrics.visitors) || metrics.visitors < 0 ||
          !Number.isSafeInteger(metrics.pageviews) || metrics.pageviews < 0)
        problems.push('metrics_not_measured');
    }
  }

  if (service === 'redirects' || service === 'seo') {
    const expected = review.publication.files;
    const observed = Array.isArray(correlation.files) ? correlation.files : [];
    const servedExactly = expected.every(file => observed.some(candidate =>
      candidate?.path === file.path && typeof candidate.sha256 === 'string' &&
      lower(candidate.sha256) === lower(file.sha256)));
    if (observed.length !== expected.length || !servedExactly)
      problems.push('files_not_served');
    const head = publicationHead(publication);
    const deployed = deployedRevision(publication);
    if (!head) problems.push('published_head_required');
    else {
      if (lower(correlation.publishedHeadSha) !== head) problems.push('published_head_mismatch');
      if (!deployed) problems.push('published_head_required');
      else if (lower(correlation.deployedCommitSha) !== deployed)
        problems.push('deployed_commit_mismatch');
    }
    if (correlation.pagesProjectId !== review.site.pagesProjectId)
      problems.push('deployment_project_mismatch');
    if (correlation.pagesProjectName !== review.site.pagesProjectName)
      problems.push('deployment_project_mismatch');
    if (typeof correlation.deploymentOrigin !== 'string' ||
        !deploymentOriginAllowed(review, correlation.deploymentOrigin))
      problems.push('deployment_origin_mismatch');
    if (service === 'redirects') {
      const rule = review.publication.payload.pathRules?.[0];
      if (!rule) problems.push('redirect_rule_missing');
      else {
        if (correlation.path !== rule.from) problems.push('redirect_path_mismatch');
        if (correlation.status !== 301) problems.push('redirect_not_301');
        const locationOk = typeof correlation.location === 'string' &&
          (correlation.location === rule.to || (() => {
            try {
              const target = new URL(correlation.location);
              return target.host === review.hostname && target.pathname === rule.to;
            } catch {
              return false;
            }
          })());
        if (!locationOk) problems.push('redirect_location_mismatch');
        if (correlation.externalTarget === true) problems.push('external_redirect_observed');
      }
    }
  }

  if (service === 'previews') {
    if (correlation.policyState === 'unsafe-configuration' ||
        correlation.policyState === 'unsafe_custom' ||
        correlation.policyState === 'unsafe_all')
      problems.push('preview_policy_unsafe');
    else if (correlation.policyState !== 'disabled' &&
        correlation.policyState !== 'configured-unverified')
      problems.push('preview_policy_unknown');
    if (correlation.pagesProjectId !== review.site.pagesProjectId)
      problems.push('preview_project_mismatch');
    if (correlation.previewProjectName !== review.site.pagesProjectName)
      problems.push('preview_project_mismatch');
    const previewOrigin = correlation.previewOrigin;
    if (typeof previewOrigin !== 'string' ||
        !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev$/.test(previewOrigin) ||
        !previewOrigin.endsWith('.' + review.site.pagesProjectName + '.pages.dev'))
      problems.push('preview_origin_mismatch');
    if (correlation.accessProtection === 'verified') {
      const application = correlation.accessApplication;
      if (!application || typeof application.teamDomain !== 'string' || !application.teamDomain ||
          typeof application.aud !== 'string' || application.aud.length < 8 ||
          typeof application.ownerSub !== 'string' || !application.ownerSub ||
          application.previewOrigin !== previewOrigin)
        problems.push('access_application_unverified');
      if (!positive(correlation.accessVerifiedAt))
        problems.push('access_verification_time_required');
      else if (now - correlation.accessVerifiedAt > MAX_EVIDENCE_AGE_SECONDS)
        problems.push('access_evidence_too_old');
    } else if (evidence.claims?.includes('access_protected')) {
      problems.push('access_protection_unverified');
    }
  }

  return problems;
}

function claimProblems(service, review, evidence, activation) {
  const allowed = new Set(CLAIMS[service] ?? []);
  const problems = [];
  const claims = Array.isArray(evidence.claims) ? evidence.claims : [];
  for (const claim of claims) {
    if (!allowed.has(claim)) problems.push('claim_not_recognized:' + claim);
  }
  let delivery = null;
  if (service === 'email_routing') {
    delivery = deliveryEvidence(evidence, review, activation);
    if (claims.includes('message_delivery') && !delivery)
      problems.push('delivery_evidence_missing');
    if (claims.includes('mailbox_hosting') &&
        (!evidence.correlation?.hostedMailbox || evidence.correlation.mailboxHosting !== true))
      problems.push('mailbox_hosting_evidence_missing');
  }
  return { problems, delivery };
}

function grantedClaims(service, evidence, delivery) {
  const claims = new Set(Array.isArray(evidence.claims) ? evidence.claims : []);
  const allowed = new Set(CLAIMS[service] ?? []);
  const granted = [...claims].filter(claim => allowed.has(claim));
  if (service === 'email_routing' && claims.has('message_delivery') && delivery)
    granted.push('message_delivery');
  return Object.freeze([...new Set(granted)]);
}

/**
 * @param {object} input
 * @param {string} input.service one WS8 service id
 * @param {object} input.review the exact review that was activated
 * @param {object} input.evidence owner-consented live evidence
 * @param {object} input.activation trusted applied activation record from the store
 * @param {object} [input.publication] applied publication receipt (head sha required)
 * @param {number} [input.now] epoch seconds, tests only
 */
export function verifyExistingLiveEvidence({
  service, review, evidence, publication = null, activation = null, now = nowSeconds()
} = {}) {
  if (!review || typeof review.reviewDigest !== 'string' || review.service !== service)
    refuse('review_required');
  if (!Object.hasOwn(CLAIMS, service)) refuse('unknown_existing_service');
  const bound = evidence
    ? boundPublication(activation, publication)
    : Object.freeze({ publication: null, problems: [] });
  const problems = [
    ...commonProblems(service, review, evidence, now),
    ...(evidence ? activationProblems(review, evidence, activation) : []),
    ...bound.problems,
    ...(evidence ? serviceProblems(service, review, evidence, bound.publication, activation, now) : [])
  ];
  const { problems: claimIssue, delivery } = evidence
    ? claimProblems(service, review, evidence, activation)
    : { problems: [], delivery: null };
  problems.push(...claimIssue);

  const unique = [...new Set(problems)];
  const ok = unique.length === 0;
  return Object.freeze({
    v: 1,
    kind: 'launch-and-own-existing-live-evidence-verdict',
    service,
    reviewDigest: review.reviewDigest,
    receiptDigest: activation?.receipt ? digestOf(activation.receipt) : null,
    ok,
    problems: Object.freeze(unique),
    grantedClaims: ok && evidence ? grantedClaims(service, evidence, delivery) : Object.freeze([]),
    delivery: delivery ?? null,
    promotion: Object.freeze({
      eligible: ok,
      requiresOwnerAcceptance: true,
      note: ok
        ? 'Evidence matches the exact reviewed tenant and applied receipt. Availability still ' +
          'follows distribution/release-matrix.json and needs owner acceptance.'
        : 'Promotion blocked: ' + unique.join(', ')
    })
  });
}
