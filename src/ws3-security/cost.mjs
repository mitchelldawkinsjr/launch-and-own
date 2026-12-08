// Provider plan, quota and cost consent policy.
//
// The contract never estimates a dollar amount and never enables billing. It
// checks current plan evidence against published allowances, blocks a known
// overrun, and requires an explicit owner acknowledgement bound to the exact
// service, account and limits. A plan digest is not consent.
//
// Values come from docs/OPTIONAL_SERVICE_BUDGETS.md (checked 2026-11-22) and
// the assistant threat model. They are account-wide allowances, not remaining
// capacity, and other projects consume the same budget.

import { deepFreeze, digestOf } from '../ws2-provisioning/canonical.mjs';
import { getService, SERVICE_IDS } from '../ws2-provisioning/services.mjs';
import { fail } from './errors.mjs';

export const COST_POLICY_VERSION = 1;
export const PLAN_EVIDENCE_MAX_AGE_SECONDS = 900;

const ACCOUNT = /^[a-f0-9]{32}$/;

export const PROVIDER_LIMITS = deepFreeze({
  'workers-free': {
    product: 'workers',
    requestsPerDay: 100000,
    cpuMsPerInvocation: 10,
    note: 'CPU is a per-invocation cap, not a summed allowance. Workers Paid starts at $5 USD/account/month.'
  },
  'workers-paid': {
    product: 'workers',
    startingMonthlyUsd: 5,
    note: 'Paid requests and CPU have their own overage prices and spending settings.'
  },
  'd1-free': {
    product: 'd1',
    rowsReadPerDay: 5000000,
    rowsWrittenPerDay: 100000,
    storageGbTotal: 5,
    storageMbPerDatabase: 500,
    databases: 10,
    note: 'Daily row limits can stop queries; reads can scan more rows than they return.'
  },
  'kv-free': {
    product: 'kv',
    readsPerDay: 100000,
    writesPerDay: 1000,
    deletesPerDay: 1000,
    listRequestsPerDay: 1000,
    storageGb: 1,
    namespaces: 1000,
    note: 'Dashboard and CLI operations count too.'
  },
  'r2-standard': {
    product: 'r2',
    storageGbMonth: 10,
    classAOpsPerMonth: 1000000,
    classBOpsPerMonth: 10000000,
    requiresSubscription: true,
    note: 'R2 needs a separate customer subscription even inside the included Standard allowance. Infrequent Access is not covered.'
  },
  'workers-ai-free': {
    product: 'ai',
    neuronsPerDay: 10000,
    note: 'The assistant checks a daily Neuron budget before inference; a Free account fails rather than bills.'
  },
  'pages-account': {
    product: 'pages',
    note: 'Preview builds and deployments share the account Pages allowance. This contract does not assert a fixed number.'
  }
});

export const SERVICE_COST_POLICY = deepFreeze({
  zip_launch: {
    review: 'not_required',
    billing: 'included',
    owner: 'customer',
    products: ['pages'],
    limits: { zipBytes: 6 * 1024 * 1024, siteBytes: 8 * 1024 * 1024, fileBytes: 2 * 1024 * 1024, files: 128 },
    note: 'Static Pages hosting rides the launch. The ZIP Worker still has to fit the account Workers CPU cap.'
  },
  forms: {
    review: 'reviewed',
    billing: 'customer',
    owner: 'customer',
    products: ['d1', 'workers'],
    limits: { retentionDays: [1, 365], submissionsPerDay: [1, 1000], bodyBytes: [256, 65536] },
    note: 'Dedicated customer D1 and form Worker. The owner must acknowledge the free/paid limits, retention and deletion.'
  },
  domain: {
    review: 'not_required',
    billing: 'external',
    owner: 'customer',
    products: [],
    note: 'Domain registration and any paid registrar service stay outside Launch & Own.'
  },
  redirects: {
    review: 'not_required',
    billing: 'customer',
    owner: 'customer',
    products: [],
    note: 'One reviewed _redirects file; no optional paid resource.'
  },
  email_routing: {
    review: 'not_required',
    billing: 'external',
    owner: 'customer',
    products: [],
    note: 'Cloudflare Email Routing setup and any mailbox billing stay with the owner.'
  },
  analytics: {
    review: 'not_required',
    billing: 'included',
    owner: 'customer',
    products: [],
    note: 'Web Analytics is included in the launch decision and disclosed in the approval.'
  },
  previews: {
    review: 'not_required',
    billing: 'customer',
    owner: 'customer',
    products: ['pages'],
    note: 'Preview builds consume the account Pages allowance. The owner separately acknowledges that previews can be public.'
  },
  assistant: {
    review: 'reviewed',
    billing: 'customer',
    owner: 'customer',
    products: ['d1', 'workers', 'ai'],
    limits: { retentionDays: [1, 365] },
    note: 'Customer D1, Worker and Workers AI. The owner approves the daily Neuron budget and the paid-plan consequence.'
  }
});

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function finding(code, severity, detail, extra = {}) {
  return Object.freeze({ code, severity, detail, ...extra });
}

function validatePlan(planEvidence, now, expectedAccountId) {
  const findings = [];
  if (typeof expectedAccountId !== 'string' || !ACCOUNT.test(expectedAccountId)) {
    findings.push(finding('expected_account_missing', 'high',
      'The executing account must be named before plan evidence can be judged'));
  }
  if (!planEvidence) {
    findings.push(finding('plan_evidence_missing', 'high', 'No current provider plan evidence was supplied'));
    return { findings, plan: null };
  }
  if (!isPlainObject(planEvidence)) {
    findings.push(finding('plan_evidence_missing', 'high', 'Provider plan evidence is malformed'));
    return { findings, plan: null };
  }
  if (planEvidence.provider !== 'cloudflare') {
    findings.push(finding('plan_provider_mismatch', 'high', 'Plan evidence must come from Cloudflare'));
  }
  if (!['free', 'paid'].includes(planEvidence.plan)) {
    findings.push(finding('plan_unknown', 'high', 'The provider plan is neither free nor paid'));
  }
  if (!Number.isSafeInteger(planEvidence.observedAt) || !Number.isSafeInteger(planEvidence.expiresAt)) {
    findings.push(finding('plan_evidence_missing', 'high', 'Plan evidence needs observedAt and expiresAt'));
    return { findings, plan: null };
  }
  if (planEvidence.observedAt > now) {
    findings.push(finding('plan_evidence_future', 'high', 'Plan evidence is future-dated'));
  } else if (now - planEvidence.observedAt > PLAN_EVIDENCE_MAX_AGE_SECONDS) {
    findings.push(finding('plan_evidence_stale', 'high', 'Plan evidence is older than 15 minutes'));
  }
  if (planEvidence.expiresAt <= now) {
    findings.push(finding('plan_evidence_expired', 'high', 'Plan evidence has expired'));
  }
  if (typeof planEvidence.accountId !== 'string' || !ACCOUNT.test(planEvidence.accountId)) {
    findings.push(finding('plan_account_missing', 'high', 'Plan evidence must name the 32-hex Cloudflare account'));
  } else if (ACCOUNT.test(expectedAccountId ?? '') && planEvidence.accountId !== expectedAccountId) {
    findings.push(finding('plan_account_mismatch', 'high', 'Plan evidence belongs to another Cloudflare account'));
  }
  return { findings, plan: planEvidence };
}

function usageFor(usage, product) {
  if (!isPlainObject(usage)) return null;
  const value = usage[product];
  return isPlainObject(value) ? value : null;
}

const USAGE_FIELDS = Object.freeze({
  workers: Object.freeze(['invocationsPerDay', 'cpuMsMax']),
  d1: Object.freeze([
    'rowsReadPerDay', 'rowsWrittenPerDay', 'storageMbMax', 'storageGbTotal', 'databases'
  ]),
  ai: Object.freeze(['neuronsPerDay']),
  kv: Object.freeze(['writesPerDay']),
  r2: Object.freeze(['subscribed'])
});

function validMeasurement(product, field, value) {
  if (product === 'r2' && field === 'subscribed') return typeof value === 'boolean';
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function exceed(code, product, label, observed, limit) {
  return finding('plan_limit_exceeded', 'high',
    product + ' ' + label + ' is ' + observed + ' against a published limit of ' + limit,
    { reason: code, product, observed, limit });
}

function checkFreeLimits(policy, usage) {
  const findings = [];
  for (const product of policy.products) {
    const observed = usageFor(usage, product);
    if (product === 'pages') continue;
    if (!observed) {
      findings.push(finding('usage_evidence_missing', 'medium',
        'No current ' + product + ' usage evidence was supplied', { product }));
      continue;
    }
    const fields = USAGE_FIELDS[product] ?? [];
    const invalid = fields.filter(field => !validMeasurement(product, field, observed[field]));
    if (!fields.length || invalid.length) {
      findings.push(finding('usage_evidence_invalid', 'high',
        'The ' + product + ' usage evidence needs non-negative ' + fields.join(', '),
        { product, invalid }));
      continue;
    }
    if (product === 'workers') {
      const limits = PROVIDER_LIMITS['workers-free'];
      if (observed.invocationsPerDay > limits.requestsPerDay) {
        findings.push(exceed('workers_requests_exceeded', product, 'requests/day',
          observed.invocationsPerDay, limits.requestsPerDay));
      }
      if (observed.cpuMsMax > limits.cpuMsPerInvocation) {
        findings.push(finding('plan_limit_exceeded', 'high',
          'workers CPU per invocation is ' + observed.cpuMsMax + ' ms against the Free 10 ms cap',
          { reason: 'workers_cpu_exceeded', product, observed: observed.cpuMsMax, limit: limits.cpuMsPerInvocation }));
      }
    } else if (product === 'd1') {
      const limits = PROVIDER_LIMITS['d1-free'];
      if (observed.rowsReadPerDay > limits.rowsReadPerDay) {
        findings.push(exceed('d1_rows_read_exceeded', product, 'rows read/day',
          observed.rowsReadPerDay, limits.rowsReadPerDay));
      }
      if (observed.rowsWrittenPerDay > limits.rowsWrittenPerDay) {
        findings.push(exceed('d1_rows_written_exceeded', product, 'rows written/day',
          observed.rowsWrittenPerDay, limits.rowsWrittenPerDay));
      }
      if (observed.storageMbMax > limits.storageMbPerDatabase) {
        findings.push(exceed('d1_storage_per_database_exceeded', product, 'storage MB/database',
          observed.storageMbMax, limits.storageMbPerDatabase));
      }
      if (observed.storageGbTotal > limits.storageGbTotal) {
        findings.push(exceed('d1_storage_total_exceeded', product, 'storage GB total',
          observed.storageGbTotal, limits.storageGbTotal));
      }
      if (observed.databases > limits.databases) {
        findings.push(exceed('d1_database_count_exceeded', product, 'database count',
          observed.databases, limits.databases));
      }
    } else if (product === 'ai') {
      const limits = PROVIDER_LIMITS['workers-ai-free'];
      if (observed.neuronsPerDay > limits.neuronsPerDay) {
        findings.push(exceed('ai_neurons_exceeded', product, 'Neurons/day',
          observed.neuronsPerDay, limits.neuronsPerDay));
      }
    } else if (product === 'r2') {
      const limits = PROVIDER_LIMITS['r2-standard'];
      if (limits.requiresSubscription && observed.subscribed !== true) {
        findings.push(finding('subscription_required', 'high',
          'R2 needs a separate customer subscription before any bucket is used',
          { product }));
      }
    } else if (product === 'kv') {
      const limits = PROVIDER_LIMITS['kv-free'];
      if (observed.writesPerDay > limits.writesPerDay) {
        findings.push(exceed('kv_writes_exceeded', product, 'writes/day',
          observed.writesPerDay, limits.writesPerDay));
      }
    }
  }
  return findings;
}

export function evaluateCostReview({
  serviceId,
  planEvidence,
  usage = {},
  acknowledgement = false,
  budgetAcknowledged = false,
  expectedAccountId,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  const service = getService(serviceId);
  const policy = SERVICE_COST_POLICY[service.id];
  if (!policy) fail('cost_policy_missing', 'No WS3 cost policy for ' + serviceId);
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_cost_time', 'now must be an epoch second');

  const acknowledged = acknowledgement === true ||
    (isPlainObject(acknowledgement) && acknowledgement.accepted === true);

  if (policy.review === 'not_required') {
    const payload = {
      v: COST_POLICY_VERSION,
      kind: 'launch-and-own-cost-review',
      serviceId,
      status: 'included',
      review: policy.review,
      billing: policy.billing,
      owner: policy.owner,
      products: policy.products,
      limits: policy.limits ?? null,
      findings: [],
      requiresOwnerConsent: false,
      acknowledged: true,
      canProvision: true,
      estimatedMonthlyCostUsd: null
    };
    return deepFreeze({ ...payload, digest: digestOf(payload) });
  }

  const planCheck = validatePlan(planEvidence, now, expectedAccountId);
  const findings = [...planCheck.findings];
  if (planCheck.plan && findings.length === 0) {
    if (planCheck.plan.plan === 'free') {
      findings.push(...checkFreeLimits(policy, usage));
    } else if (!budgetAcknowledged) {
      findings.push(finding('paid_plan_review_required', 'high',
        'The account is on a paid plan; review the overage rate and spending limit before enabling'));
    }
  }
  if (!acknowledged) {
    findings.push(finding('cost_acknowledgement_required', 'high',
      'The owner must acknowledge the exact service, account and limits'));
  }

  const hard = new Set([
    'plan_evidence_missing', 'plan_evidence_future', 'plan_evidence_stale', 'plan_evidence_expired',
    'plan_provider_mismatch', 'plan_unknown', 'expected_account_missing', 'plan_account_missing',
    'plan_account_mismatch', 'subscription_required', 'plan_limit_exceeded',
    'paid_plan_review_required', 'usage_evidence_missing', 'usage_evidence_invalid'
  ]);
  const overLimit = findings.some(item => item.code === 'plan_limit_exceeded');
  const blocked = findings.some(item => hard.has(item.code));
  const status = overLimit ? 'over_limit' : (blocked ? 'blocked' : (acknowledged ? 'ready' : 'review_required'));
  const payload = {
    v: COST_POLICY_VERSION,
    kind: 'launch-and-own-cost-review',
    serviceId,
    status,
    review: policy.review,
    billing: policy.billing,
    owner: policy.owner,
    products: policy.products,
    limits: policy.limits ?? null,
    plan: planCheck.plan ? {
      provider: planCheck.plan.provider,
      plan: planCheck.plan.plan,
      accountId: planCheck.plan.accountId,
      observedAt: planCheck.plan.observedAt,
      expiresAt: planCheck.plan.expiresAt
    } : null,
    findings,
    requiresOwnerConsent: true,
    acknowledged,
    canProvision: status === 'ready',
    estimatedMonthlyCostUsd: null
  };
  return deepFreeze({ ...payload, digest: digestOf(payload) });
}

export function costConsentCopy(review) {
  if (!review || review.kind !== 'launch-and-own-cost-review') {
    fail('invalid_cost_review', 'A cost review is required');
  }
  const account = review.plan?.accountId ?? 'the selected account';
  return deepFreeze({
    v: COST_POLICY_VERSION,
    kind: 'launch-and-own-cost-consent',
    serviceId: review.serviceId,
    heading: 'Review cost and plan limits for ' + review.serviceId.replace(/_/g, ' ') + '?',
    body: 'This uses ' + (review.products.length ? review.products.join(', ') : 'no optional paid product') +
      ' in Cloudflare account ' + account + '. Published free allowances are account-wide; other projects consume the same budget. ' +
      'No dollar estimate is made and no billing is enabled. You must acknowledge the limits, retention and charges before anything is created.',
    limits: review.limits,
    findings: review.findings,
    acknowledged: review.acknowledged,
    estimatedMonthlyCostUsd: null
  });
}

export function assertCostReviewReady(review) {
  if (!review || review.kind !== 'launch-and-own-cost-review') {
    fail('invalid_cost_review', 'A cost review is required');
  }
  if (!review.canProvision || !['ready', 'included'].includes(review.status)) {
    fail('cost_review_not_ready', 'The cost review is not ready: ' + review.status,
      { status: review.status, findings: review.findings });
  }
  return true;
}

export function assessZipCpu({
  planEvidence, observedCpuMs, expectedAccountId, now = Math.floor(Date.now() / 1000)
} = {}) {
  const planCheck = validatePlan(planEvidence, now, expectedAccountId);
  if (planCheck.findings.length) {
    return deepFreeze({ ok: false, code: planCheck.findings[0].code, findings: planCheck.findings });
  }
  if (planCheck.plan.plan === 'paid') {
    return deepFreeze({ ok: true, code: null, plan: 'paid', observedCpuMs, limit: null });
  }
  const limit = PROVIDER_LIMITS['workers-free'].cpuMsPerInvocation;
  if (!Number.isFinite(observedCpuMs) || observedCpuMs < 0) {
    return deepFreeze({ ok: false, code: 'workers_cpu_unmeasured', plan: 'free', limit });
  }
  if (observedCpuMs > limit) {
    return deepFreeze({
      ok: false,
      code: 'workers_cpu_limit_exceeded',
      plan: 'free',
      observedCpuMs,
      limit,
      findings: [finding('plan_limit_exceeded', 'high',
        'The ZIP Worker used ' + observedCpuMs + ' ms against the Free ' + limit + ' ms per-invocation cap',
        { code: 'workers_cpu_limit_exceeded', observed: observedCpuMs, limit })]
    });
  }
  return deepFreeze({ ok: true, code: null, plan: 'free', observedCpuMs, limit });
}

export function auditCostFacts({ serviceId, facts } = {}) {
  const service = getService(serviceId);
  const policy = SERVICE_COST_POLICY[service.id];
  if (!policy) fail('cost_policy_missing', 'No WS3 cost policy for ' + serviceId);
  const codes = [];
  if (policy.review === 'reviewed' && facts?.costReview !== 'reviewed') {
    codes.push('cost_review_required');
  }
  if (policy.review === 'not_required' && facts?.costReview !== 'not_required') {
    codes.push('cost_review_unexpected');
  }
  if (!['free', 'paid'].includes(facts?.providerPlan)) {
    codes.push('provider_plan_missing');
  }
  return deepFreeze({ ok: codes.length === 0, codes });
}

export function validateCostPolicy() {
  const problems = [];
  const add = (code, detail) => problems.push(Object.freeze({ code, detail }));

  for (const serviceId of SERVICE_IDS) {
    const policy = SERVICE_COST_POLICY[serviceId];
    if (!policy) {
      add('cost_policy_missing', serviceId);
      continue;
    }
    const service = getService(serviceId);
    const expected = service.factPolicy.costReview;
    if (expected.length !== 1 || expected[0] !== policy.review) {
      add('cost_review_drift', serviceId + ': WS2 ' + expected.join(',') + ' vs WS3 ' + policy.review);
    }
    for (const product of policy.products) {
      if (product !== 'pages' && !Object.values(PROVIDER_LIMITS).some(limit => limit.product === product)) {
        add('cost_product_unknown', serviceId + ': ' + product);
      }
    }
    if (policy.review === 'reviewed' && policy.products.length === 0) {
      add('review_without_product', serviceId);
    }
  }
  if (SERVICE_COST_POLICY.forms.limits.retentionDays[0] !== 1 ||
      SERVICE_COST_POLICY.forms.limits.retentionDays[1] !== 365) {
    add('forms_retention_changed', 'forms');
  }
  if (SERVICE_COST_POLICY.forms.limits.bodyBytes[1] !== 65536) {
    add('forms_body_limit_changed', 'forms');
  }
  if (PROVIDER_LIMITS['workers-free'].cpuMsPerInvocation !== 10) {
    add('workers_cpu_limit_changed', 'workers-free');
  }
  return Object.freeze(problems);
}
