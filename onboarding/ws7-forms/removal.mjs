// Exact removal authorization for a forms receipt.
//
// Revocation is not a boolean and not a caller-supplied resource list. It is a
// canonical envelope over the reviewed plan, the persisted tenant-fenced
// receipt, the exact provider resource identities and an explicit data-deletion
// decision. A stored approval/execution store is still required to issue and
// consume it; this module only defines and verifies the envelope.
import { digestOf, deepFreeze, isDigest } from '../../src/ws2-provisioning/index.mjs';
import { formsResourceNames } from '../../pipeline/forms-provider-plan.mjs';
import { assertFormsReviewUnchanged, formsReviewDigest } from './review.mjs';
import { FormsAdapterError } from './errors.mjs';

export const FORMS_REMOVAL_VERSION = 1;
export const FORMS_REMOVAL_KIND = 'launch-and-own-forms-removal-approval';
export const FORMS_REMOVAL_RESOURCES = Object.freeze(['worker', 'widget', 'database']);

const APPROVAL_ID = /^[a-f0-9]{32}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SITEKEY = /^[A-Za-z0-9_-]{8,64}$/;
const WORKER = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;
const BODY_KEYS = Object.freeze([
  'approvalId', 'approvalDigest', 'dataDeletion', 'expiresAt', 'issuedAt', 'jobId',
  'kind', 'receiptDigest', 'resources', 'reviewDigest', 'singleUse', 'v'
]);
const RESOURCE_KEYS = Object.freeze(['resourceId', 'resourceKey']);

function refuse(code, details) {
  throw new FormsAdapterError(code, details);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

export function formsReceiptDigest(receipt) {
  if (!isPlainObject(receipt)) refuse('forms_receipt_incomplete');
  return digestOf({
    gateApprovalId: receipt.gateApprovalId,
    widgetSitekey: receipt.widgetSitekey ?? null,
    databaseId: receipt.databaseId ?? null,
    schemaApplied: receipt.schemaApplied === true,
    workerDeployed: receipt.workerDeployed === true,
    workerSubdomainEnabled: receipt.workerSubdomainEnabled === true,
    workerScheduleSet: receipt.workerScheduleSet === true,
    workerUrl: receipt.workerUrl ?? null
  });
}

function assertReceipt(review, receipt) {
  if (!isPlainObject(receipt) || receipt.gateApprovalId !== review.gate.approvalId ||
      !SITEKEY.test(receipt.widgetSitekey || '') || !UUID.test(receipt.databaseId || '') ||
      !WORKER.test(receipt.workerUrl || ''))
    refuse('forms_receipt_incomplete');
}

function expectedResources(review, receipt, dataDeletion) {
  const names = formsResourceNames(review.site.pagesProjectName);
  const resources = [
    { resourceKey: 'worker', resourceId: names.script },
    { resourceKey: 'widget', resourceId: receipt.widgetSitekey }
  ];
  if (dataDeletion === true) resources.push({ resourceKey: 'database', resourceId: receipt.databaseId });
  return resources;
}

/** Build the exact removal envelope to be stored and approved out of band. */
export function buildFormsRemovalAuthorization({
  review, receipt, dataDeletion = false, approvalId, issuedAt, expiresAt
} = {}) {
  assertFormsReviewUnchanged(review);
  assertReceipt(review, receipt);
  if (typeof approvalId !== 'string' || !APPROVAL_ID.test(approvalId))
    refuse('forms_removal_approval_id_invalid');
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 1 ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= issuedAt || expiresAt - issuedAt > 3600)
    refuse('forms_removal_time_invalid');
  if (dataDeletion !== true && dataDeletion !== false) refuse('forms_removal_consent_invalid');
  const body = {
    v: FORMS_REMOVAL_VERSION,
    kind: FORMS_REMOVAL_KIND,
    approvalId,
    jobId: review.jobId,
    reviewDigest: formsReviewDigest(review),
    receiptDigest: formsReceiptDigest(receipt),
    resources: expectedResources(review, receipt, dataDeletion),
    dataDeletion,
    issuedAt,
    expiresAt,
    singleUse: true
  };
  return deepFreeze({ ...body, approvalDigest: digestOf(body) });
}

/** Recompute and verify the removal envelope against the exact review and receipt. */
export function verifyFormsRemovalAuthorization({
  authorization, review, receipt, now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1)
    return Object.freeze({ ok: false, code: 'invalid_removal_time' });
  if (!exactKeys(authorization, BODY_KEYS) || authorization.v !== FORMS_REMOVAL_VERSION ||
      authorization.kind !== FORMS_REMOVAL_KIND || authorization.singleUse !== true)
    return Object.freeze({ ok: false, code: 'invalid_removal_approval' });
  if (!APPROVAL_ID.test(authorization.approvalId || '') ||
      !isDigest(authorization.approvalDigest) || !isDigest(authorization.reviewDigest) ||
      !isDigest(authorization.receiptDigest))
    return Object.freeze({ ok: false, code: 'invalid_removal_approval' });
  if (now < authorization.issuedAt) return Object.freeze({ ok: false, code: 'removal_not_yet_valid' });
  if (now >= authorization.expiresAt) return Object.freeze({ ok: false, code: 'removal_expired' });
  if (authorization.expiresAt - authorization.issuedAt > 3600)
    return Object.freeze({ ok: false, code: 'invalid_removal_time' });
  try { assertFormsReviewUnchanged(review); } catch { return Object.freeze({ ok: false, code: 'review_changed' }); }
  if (authorization.jobId !== review.jobId ||
      authorization.reviewDigest !== formsReviewDigest(review))
    return Object.freeze({ ok: false, code: 'review_changed' });
  try { assertReceipt(review, receipt); } catch { return Object.freeze({ ok: false, code: 'receipt_changed' }); }
  if (authorization.receiptDigest !== formsReceiptDigest(receipt))
    return Object.freeze({ ok: false, code: 'receipt_changed' });
  if (typeof authorization.dataDeletion !== 'boolean')
    return Object.freeze({ ok: false, code: 'invalid_removal_consent' });
  const expected = expectedResources(review, receipt, authorization.dataDeletion);
  if (!Array.isArray(authorization.resources) ||
      authorization.resources.length !== expected.length ||
      authorization.resources.some((item, index) =>
        !exactKeys(item, RESOURCE_KEYS) ||
        item.resourceKey !== expected[index].resourceKey ||
        item.resourceId !== expected[index].resourceId))
    return Object.freeze({ ok: false, code: 'removal_resources_changed' });
  const { approvalDigest, ...body } = authorization;
  let computed;
  try { computed = digestOf(body); } catch { return Object.freeze({ ok: false, code: 'invalid_removal_approval' }); }
  if (approvalDigest !== computed) return Object.freeze({ ok: false, code: 'removal_approval_mismatch' });
  if (authorization.dataDeletion === false &&
      authorization.resources.some(item => item.resourceKey === 'database'))
    return Object.freeze({ ok: false, code: 'invalid_removal_consent' });
  return deepFreeze({
    ok: true,
    approvalId: authorization.approvalId,
    reviewDigest: authorization.reviewDigest,
    receiptDigest: authorization.receiptDigest,
    resources: authorization.resources.map(item => ({ ...item })),
    dataDeletion: authorization.dataDeletion
  });
}

export const FORMS_REMOVAL_BODY_KEYS = BODY_KEYS;
