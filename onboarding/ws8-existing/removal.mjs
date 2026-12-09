// Canonical removal envelope for one applied existing-toolkit resource.
//
// Revocation is not "delete everything": the envelope names the exact review,
// the exact applied receipt digest and the exact provider resources an owner
// approved removing. MX, DNS, nameservers, Email Routing enablement, the
// destination mailbox and site history are never in the envelope because no
// adapter for these features can remove them.
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { getExistingService } from './catalog.mjs';
import { DIGEST, UUID } from './site.mjs';
import { existingReviewDigest } from './review.mjs';

export const EXISTING_REMOVAL_VERSION = 1;
export const EXISTING_REMOVAL_KIND = 'launch-and-own-existing-removal';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';

/**
 * @param {object} input
 * @param {string} input.service one WS8 service id
 * @param {object} input.review the exact applied review
 * @param {object} input.receipt the applied adapter receipt
 * @param {Array<{resourceKey: string, providerName: string, providerId: string}>} input.resources
 * @param {string} input.approvalId 32 hex, single use
 * @param {number} input.issuedAt epoch seconds
 * @param {number} input.expiresAt epoch seconds, at most one hour later
 */
export function buildExistingRemovalAuthorization({
  service, review, receipt, resources, approvalId, issuedAt, expiresAt
} = {}) {
  const descriptor = getExistingService(service);
  if (!review || !receipt) refuse('removal_receipt_required');
  if (!UUID.test(review.site?.jobId ?? '')) refuse('removal_receipt_required');
  if (typeof approvalId !== 'string' || !/^[a-f0-9]{32}$/.test(approvalId))
    refuse('removal_approval_required');
  if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= issuedAt || expiresAt - issuedAt > 3600)
    refuse('removal_window_invalid');
  if (!Array.isArray(resources) || resources.length === 0) refuse('removal_resources_required');

  const envelope = {
    v: EXISTING_REMOVAL_VERSION,
    kind: EXISTING_REMOVAL_KIND,
    service: descriptor.id,
    resourceKey: descriptor.resourceKey,
    jobId: review.site.jobId,
    reviewDigest: existingReviewDigest(review),
    receiptDigest: digestOf(receipt),
    resources: resources.map(item => {
      if (!item || item.resourceKey !== descriptor.resourceKey ||
          typeof item.providerName !== 'string' || !item.providerName ||
          typeof item.providerId !== 'string' || !item.providerId)
        refuse('removal_resource_invalid');
      return {
        resourceKey: item.resourceKey,
        providerName: item.providerName,
        providerId: item.providerId
      };
    }),
    dataDeletion: false,
    dnsDeletion: false,
    mxDeletion: false,
    mailboxDeletion: false,
    historyRetention: 'new-reviewed-commit',
    approvalId,
    issuedAt,
    expiresAt,
    singleUse: true
  };
  const approvalDigest = digestOf(envelope);
  const authorization = Object.freeze({
    ...envelope,
    resources: Object.freeze(envelope.resources.map(item => Object.freeze({ ...item }))),
    approvalDigest
  });
  return authorization;
}

export function verifyExistingRemovalAuthorization({
  authorization, review, receipt, now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!authorization || authorization.v !== EXISTING_REMOVAL_VERSION ||
      authorization.kind !== EXISTING_REMOVAL_KIND)
    return { ok: false, code: 'removal_authorization_invalid' };
  if (typeof authorization.approvalId !== 'string' || !/^[a-f0-9]{32}$/.test(authorization.approvalId) ||
      typeof authorization.approvalDigest !== 'string' || !DIGEST.test(authorization.approvalDigest))
    return { ok: false, code: 'removal_authorization_invalid' };
  const { approvalDigest, ...body } = authorization;
  if (digestOf(body) !== approvalDigest)
    return { ok: false, code: 'removal_authorization_changed' };
  if (!Number.isSafeInteger(authorization.issuedAt) || !Number.isSafeInteger(authorization.expiresAt) ||
      authorization.expiresAt - authorization.issuedAt > 3600)
    return { ok: false, code: 'removal_window_invalid' };
  if (now < authorization.issuedAt) return { ok: false, code: 'removal_not_yet_valid' };
  if (now > authorization.expiresAt) return { ok: false, code: 'removal_expired' };
  if (!review || !receipt) return { ok: false, code: 'removal_receipt_required' };
  if (authorization.jobId !== review.site.jobId ||
      authorization.reviewDigest !== existingReviewDigest(review))
    return { ok: false, code: 'removal_review_changed' };
  if (authorization.receiptDigest !== digestOf(receipt))
    return { ok: false, code: 'removal_receipt_changed' };
  if (authorization.dataDeletion !== false || authorization.dnsDeletion !== false ||
      authorization.mxDeletion !== false || authorization.mailboxDeletion !== false)
    return { ok: false, code: 'removal_scope_invalid' };
  if (!Array.isArray(authorization.resources) || authorization.resources.length === 0)
    return { ok: false, code: 'removal_resources_required' };
  return {
    ok: true,
    approvalId: authorization.approvalId,
    approvalDigest: lower(approvalDigest),
    service: authorization.service,
    resources: authorization.resources,
    singleUse: true
  };
}
