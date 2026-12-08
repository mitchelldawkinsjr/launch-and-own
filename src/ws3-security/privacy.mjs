// Privacy, data location and retention policy.
//
// The contract is intentionally about placement, not adjectives. Form
// submissions and assistant conversations stay in the customer's own D1 and
// Worker; the onboarding database never becomes a second customer data store.
// Every retained class needs a deletion plan and a bounded retention window.
//
// Personal data is never written to a log. The log check below is a last
// defence, not permission to log a record that merely changes a key name.

import { deepFreeze, digestOf } from '../ws2-provisioning/canonical.mjs';
import { getService, SERVICE_IDS } from '../ws2-provisioning/services.mjs';
import { fail } from './errors.mjs';

export const PRIVACY_POLICY_VERSION = 1;
export const MAX_RETENTION_DAYS = 365;

const DATA_CLASSES = deepFreeze({
  none: {
    personal: false,
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    note: 'No stored customer data.'
  },
  public: {
    personal: false,
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    note: 'A provider-side aggregate with no account-level personal record.'
  },
  personal: {
    personal: true,
    retentionDays: [1, 365],
    deletionPlans: ['time-bound'],
    note: 'Contact-form submissions and the owner recipient address.'
  },
  private: {
    personal: true,
    retentionDays: [1, 365],
    deletionPlans: ['owner-delete', 'time-bound'],
    note: 'Assistant conversation and approval history in the customer account.'
  }
});

export const SERVICE_PRIVACY_POLICY = deepFreeze({
  zip_launch: {
    classification: 'none',
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    privacyReviewed: false,
    locations: ['platform-r2-staging', 'customer-github', 'cloudflare-pages'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'not_applicable',
    note: 'The platform R2 bucket stages the owner ZIP only; it is never reused for customer form or assistant data.'
  },
  forms: {
    classification: 'personal',
    retentionDays: [1, 365],
    deletionPlans: ['time-bound'],
    privacyReviewed: true,
    locations: ['customer-d1', 'customer-worker', 'owner-email'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'owner-d1-export',
    limits: { submissionsPerDay: [1, 1000], bodyBytes: [256, 65536] },
    note: 'A submission belongs in the dedicated customer D1. The onboarding D1 must never receive it.'
  },
  domain: {
    classification: 'none',
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    privacyReviewed: false,
    locations: ['cloudflare-zone'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'not_applicable',
    note: 'The hostname is configuration, not a customer data store.'
  },
  redirects: {
    classification: 'none',
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    privacyReviewed: false,
    locations: ['customer-github'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'not_applicable',
    note: 'The rule is a reviewed file in the owner repository.'
  },
  email_routing: {
    classification: 'none',
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    privacyReviewed: false,
    locations: ['cloudflare-email-routing', 'owner-mailbox'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'not_applicable',
    note: 'The destination mailbox and any delivered mail stay with the owner; Launch & Own stores no copy.'
  },
  analytics: {
    classification: 'public',
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    privacyReviewed: true,
    locations: ['cloudflare-web-analytics'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'provider-dashboard',
    note: 'Web Analytics is provider-side and included in the launch approval. The optional toolkit path repeats that disclosure.'
  },
  previews: {
    classification: 'none',
    retentionDays: [0, 0],
    deletionPlans: ['none'],
    privacyReviewed: false,
    locations: ['customer-github', 'cloudflare-pages'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'not_applicable',
    note: 'A preview can be public by default. The owner acknowledges that before requesting a policy review; this contract returns no URL.'
  },
  assistant: {
    classification: 'private',
    retentionDays: [1, 365],
    deletionPlans: ['owner-delete', 'time-bound'],
    privacyReviewed: true,
    locations: ['customer-d1', 'customer-worker', 'customer-access'],
    centralStore: false,
    onboardingDatabase: false,
    ownerExport: 'owner-d1-export',
    note: 'Conversation and approval history stay in the customer D1. Launch & Own holds no assistant key and no conversation copy.'
  }
});

// Audit events are a closed schema of operational fields. Form rows and other
// arbitrary payloads (including fields_json and reply_email) are not audit
// events and must never be passed to the logger.
const LOG_CODE = /^[A-Za-z][A-Za-z0-9._:-]{0,127}$/;
const LOG_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const LOG_HEX32 = /^[a-f0-9]{32}$/i;
const LOG_HEX64 = /^[a-f0-9]{64}$/i;

const logField = (name, validate, required = false) =>
  Object.freeze({ name, validate, required });

export const AUDIT_EVENT_FIELDS = deepFreeze({
  event: logField('event', value => LOG_CODE.test(value), true),
  code: logField('code', value => LOG_CODE.test(value)),
  errorCode: logField('errorCode', value => LOG_CODE.test(value)),
  messageCode: logField('messageCode', value => LOG_CODE.test(value)),
  stage: logField('stage', value => LOG_CODE.test(value)),
  service: logField('service', value => LOG_CODE.test(value)),
  status: logField('status', value => LOG_CODE.test(value)),
  severity: logField('severity', value => LOG_CODE.test(value)),
  outcome: logField('outcome', value => LOG_CODE.test(value)),
  provider: logField('provider', value => LOG_CODE.test(value)),
  resourceKey: logField('resourceKey', value => LOG_CODE.test(value)),
  operationId: logField('operationId', value => LOG_CODE.test(value)),
  requestId: logField('requestId', value => LOG_ID.test(value)),
  jobId: logField('jobId', value => LOG_ID.test(value)),
  receiptId: logField('receiptId', value => LOG_ID.test(value)),
  siteId: logField('siteId', value => LOG_ID.test(value)),
  approvalId: logField('approvalId', value => LOG_HEX32.test(value)),
  executionId: logField('executionId', value => LOG_HEX32.test(value)),
  permitId: logField('permitId', value => LOG_HEX64.test(value)),
  sessionHash: logField('sessionHash', value => LOG_HEX64.test(value)),
  accountId: logField('accountId', value => LOG_HEX32.test(value)),
  ownerId: logField('ownerId', value => Number.isSafeInteger(value) && value >= 0),
  durationMs: logField('durationMs', value => Number.isFinite(value) && value >= 0),
  count: logField('count', value => Number.isSafeInteger(value) && value >= 0),
  bytes: logField('bytes', value => Number.isSafeInteger(value) && value >= 0),
  retryable: logField('retryable', value => typeof value === 'boolean'),
  at: logField('at', value => Number.isSafeInteger(value) && value >= 1),
  observedAt: logField('observedAt', value => Number.isSafeInteger(value) && value >= 1)
});

const PERSONAL_LOG_KEY = /^(?:e?mail|reply_?email|owner_?email|customer_?email|recipient_?email|message|messages|submission|submissions|conversation|conversations|prompt|prompts|response|responses|phone|telephone|postal_?address|full_?name|customer_?name|form_?body|request_?body|response_?body|form_?data|fields_?json|payload|body)$/i;

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function finding(code, severity, detail) {
  return Object.freeze({ code, severity, detail });
}

function policyFor(serviceId) {
  getService(serviceId);
  const policy = SERVICE_PRIVACY_POLICY[serviceId];
  if (!policy) fail('privacy_policy_missing', 'No WS3 privacy policy for ' + serviceId);
  return policy;
}

export function dataClass(classification) {
  const found = Object.hasOwn(DATA_CLASSES, classification) ? DATA_CLASSES[classification] : null;
  if (!found) fail('invalid_data_classification', 'Unknown data classification: ' + String(classification));
  return found;
}

export function planPrivacyReview({
  serviceId,
  classification,
  retentionDays,
  deletionPlan,
  acknowledged = false,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  const policy = policyFor(serviceId);
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_privacy_time', 'now must be an epoch second');
  const findings = [];
  const data = (() => {
    try {
      return dataClass(classification);
    } catch {
      findings.push(finding('invalid_data_classification', 'high', 'The data classification is unknown'));
      return null;
    }
  })();

  if (classification !== policy.classification) {
    findings.push(finding('privacy_classification_mismatch', 'high',
      serviceId + ' uses ' + policy.classification + ', not ' + String(classification)));
  }
  if (!Number.isSafeInteger(retentionDays) || retentionDays < 0 || retentionDays > MAX_RETENTION_DAYS) {
    findings.push(finding('invalid_retention', 'high',
      'Retention must be an integer from 0 to 365 days'));
  } else if (retentionDays < policy.retentionDays[0] || retentionDays > policy.retentionDays[1]) {
    findings.push(finding('retention_out_of_range', 'high',
      serviceId + ' allows retention ' + policy.retentionDays[0] + '-' + policy.retentionDays[1] + ' days'));
  }
  if (!policy.deletionPlans.includes(deletionPlan)) {
    findings.push(finding('deletion_plan_mismatch', 'high',
      serviceId + ' requires deletion plan ' + policy.deletionPlans.join(' or ')));
  }
  if (data?.personal && retentionDays === 0) {
    findings.push(finding('personal_data_needs_retention', 'high',
      'Personal data needs a bounded, non-zero retention window'));
  }
  if (data?.personal && deletionPlan === 'none') {
    findings.push(finding('personal_data_needs_deletion', 'high',
      'Personal data needs a deletion plan'));
  }
  if (!data?.personal && retentionDays > 0) {
    findings.push(finding('retention_without_personal_data', 'medium',
      'This service stores no personal data and should retain nothing'));
  }

  const needsAcknowledgement = data?.personal === true;
  const accepted = acknowledged === true ||
    (isPlainObject(acknowledged) && acknowledged.accepted === true);
  if (needsAcknowledgement && !accepted) {
    findings.push(finding('privacy_acknowledgement_required', 'high',
      'The owner must acknowledge personal-data placement, retention and deletion'));
  }

  const canProvision = findings.length === 0;
  const payload = {
    v: PRIVACY_POLICY_VERSION,
    kind: 'launch-and-own-privacy-review',
    serviceId,
    status: canProvision ? 'ready' : 'blocked',
    classification,
    retentionDays,
    deletionPlan,
    locations: policy.locations,
    centralStore: policy.centralStore,
    onboardingDatabase: policy.onboardingDatabase,
    ownerExport: policy.ownerExport,
    findings,
    acknowledged: accepted,
    requiresOwnerConsent: needsAcknowledgement,
    canProvision
  };
  return deepFreeze({ ...payload, digest: digestOf(payload) });
}

export function assertPrivacyReviewReady(review) {
  if (!review || review.kind !== 'launch-and-own-privacy-review') {
    fail('invalid_privacy_review', 'A privacy review is required');
  }
  if (!review.canProvision) {
    fail('privacy_review_not_ready', 'The privacy review is not ready',
      { status: review.status, findings: review.findings });
  }
  return true;
}

export function privacyConsentCopy(review) {
  if (!review || review.kind !== 'launch-and-own-privacy-review') {
    fail('invalid_privacy_review', 'A privacy review is required');
  }
  return deepFreeze({
    v: PRIVACY_POLICY_VERSION,
    kind: 'launch-and-own-privacy-consent',
    serviceId: review.serviceId,
    heading: 'Where will this data live?',
    body: 'Data is stored in ' + review.locations.join(', ') + '. It is kept for ' +
      (review.retentionDays === 0 ? 'no retention period' : review.retentionDays + ' days') +
      ' and deleted by the ' + review.deletionPlan + ' plan. Launch & Own does not copy it into the onboarding database.',
    locations: review.locations,
    retentionDays: review.retentionDays,
    deletionPlan: review.deletionPlan,
    ownerExport: review.ownerExport,
    acknowledged: review.acknowledged
  });
}

export function retentionExpiry({ approvedAt, retentionDays } = {}) {
  if (!Number.isSafeInteger(approvedAt) || approvedAt < 1) {
    fail('invalid_privacy_time', 'approvedAt must be an epoch second');
  }
  if (!Number.isSafeInteger(retentionDays) || retentionDays < 0 || retentionDays > MAX_RETENTION_DAYS) {
    fail('invalid_retention', 'Retention must be 0-365 days');
  }
  if (retentionDays === 0) return null;
  return approvedAt + retentionDays * 86400;
}

export function isRetentionExpired({ approvedAt, retentionDays, now = Math.floor(Date.now() / 1000) } = {}) {
  const expiry = retentionExpiry({ approvedAt, retentionDays });
  return expiry !== null && now >= expiry;
}

export function assertNoPersonalDataInLogs(record) {
  if (!isPlainObject(record)) {
    fail('invalid_audit_event', 'An audit event must be a plain object');
  }
  if (typeof record.event !== 'string' || !AUDIT_EVENT_FIELDS.event.validate(record.event)) {
    fail('audit_event_missing', 'An audit event needs a stable event code');
  }
  for (const [key, value] of Object.entries(record)) {
    if (PERSONAL_LOG_KEY.test(key)) {
      fail('personal_data_in_log', 'Logs cannot contain personal data (' + key + ')', { field: key });
    }
    const field = Object.hasOwn(AUDIT_EVENT_FIELDS, key) ? AUDIT_EVENT_FIELDS[key] : null;
    if (!field) {
      fail('log_field_forbidden', 'The audit-event schema does not allow field ' + key, { field: key });
    }
    if (value === null || value === undefined) {
      fail('log_value_forbidden', 'Audit event field ' + key + ' cannot be empty', { field: key });
    }
    if (typeof value === 'object' || Array.isArray(value)) {
      fail('log_payload_forbidden', 'Audit event field ' + key + ' must be a primitive', { field: key });
    }
    if (!field.validate(value)) {
      fail('log_value_forbidden', 'Audit event field ' + key + ' has an invalid value', { field: key });
    }
  }
  return true;
}

export function assertDataLocation({ serviceId, location } = {}) {
  const policy = policyFor(serviceId);
  if (typeof location !== 'string' || !policy.locations.includes(location)) {
    fail('data_location_forbidden',
      'Data for ' + serviceId + ' may not be stored at ' + String(location),
      { serviceId, allowed: policy.locations });
  }
  return true;
}

export function auditPrivacyFacts({ serviceId, facts } = {}) {
  const service = getService(serviceId);
  const policy = service.factPolicy;
  const codes = [];
  if (!policy.dataClassifications.includes(facts?.dataClassification)) {
    codes.push('privacy_classification_mismatch');
  }
  if (!Number.isSafeInteger(facts?.retentionDays) ||
      facts.retentionDays < policy.retentionDays.min ||
      facts.retentionDays > policy.retentionDays.max) {
    codes.push('retention_out_of_range');
  }
  if (!policy.deletionPlans.includes(facts?.deletionPlan)) {
    codes.push('deletion_plan_mismatch');
  }
  if (!policy.privacyReviewed.includes(facts?.privacyReviewed)) {
    codes.push('privacy_review_required');
  }
  if (facts?.durableCentralCredentials !== false) {
    codes.push('durable_central_credentials_forbidden');
  }
  return deepFreeze({ ok: codes.length === 0, codes });
}

export function validatePrivacyPolicy() {
  const problems = [];
  const add = (code, detail) => problems.push(Object.freeze({ code, detail }));

  for (const serviceId of SERVICE_IDS) {
    const policy = SERVICE_PRIVACY_POLICY[serviceId];
    if (!policy) {
      add('privacy_policy_missing', serviceId);
      continue;
    }
    const service = getService(serviceId);
    if (!service.factPolicy.dataClassifications.includes(policy.classification)) {
      add('classification_drift', serviceId + ': ' + policy.classification);
    }
    if (service.factPolicy.retentionDays.min !== policy.retentionDays[0] ||
        service.factPolicy.retentionDays.max !== policy.retentionDays[1]) {
      add('retention_drift', serviceId);
    }
    if (service.factPolicy.privacyReviewed.length !== 1 ||
        service.factPolicy.privacyReviewed[0] !== policy.privacyReviewed) {
      add('privacy_review_drift', serviceId);
    }
    for (const plan of policy.deletionPlans) {
      if (!service.factPolicy.deletionPlans.includes(plan)) {
        add('deletion_plan_drift', serviceId + ': ' + plan);
      }
    }
    if (policy.centralStore) add('customer_data_marked_central', serviceId);
    if (policy.onboardingDatabase) add('customer_data_in_onboarding_database', serviceId);
  }

  if (SERVICE_PRIVACY_POLICY.forms.locations.includes('onboarding-d1')) {
    add('forms_data_in_onboarding_d1', 'forms');
  }
  if (SERVICE_PRIVACY_POLICY.assistant.locations.includes('onboarding-d1')) {
    add('assistant_data_in_onboarding_d1', 'assistant');
  }
  if (SERVICE_PRIVACY_POLICY.forms.limits.bodyBytes[1] !== 65536) {
    add('forms_body_limit_changed', 'forms');
  }
  return Object.freeze(problems);
}
