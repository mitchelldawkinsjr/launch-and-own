// Synthetic fixtures for WS28 contact adapter tests. No real credentials,
// provider calls or live accounts are used or claimed.

import { buildTurnstileFormReviewPlan } from '../../../../pipeline/turnstile-form-review.mjs';
import { buildFormsAdapterReview } from '../../../../onboarding/ws7-forms/review.mjs';

export const ACCOUNT = 'abcdef0123456789abcdef0123456789';
export const PROJECT = 'esp-willow-site';
export const HOST = PROJECT + '.pages.dev';
export const DBID = '11111111-2222-3333-4444-555555555555';
export const GITHUB_USER = 42;
export const LOGIN = 'tester';
export const REPOSITORY = 'esp-willow';
export const REPOSITORY_ID = 101;
export const PAGES_PROJECT_ID = 'pages-project-101';
export const SITE_NAME = 'Willow';
export const OWNER_EMAIL = 'owner@example.net';
export const BASE = 'a'.repeat(40);
export const JOB = '11111111-1111-4111-8111-111111111111';
export const GATE = 'f2345678-1234-4234-8234-123456789abc';
export const WORKER_URL = 'https://esp-willow-site-form.acct.workers.dev';
export const SITEKEY = 'sitekey-12345678';
export const LIMITS = Object.freeze({
  retentionDays: 30,
  maxSubmissionsPerDay: 20,
  maxBodyBytes: 8192
});
export const CONSENT = Object.freeze({
  costApproved: true,
  privacyApproved: true
});
export const SUBMITTED_AT = 1800000000;
export const READ_AT = 1800000005;
export const NOW = 1800000100;

export function liveConfig(overrides = {}) {
  return {
    schema: 'launch-and-own/ws28-contact-config',
    version: 1,
    enabled: true,
    mode: 'live',
    provider: 'customer-forms',
    contactForm: { workerUrl: WORKER_URL, sitekey: SITEKEY },
    limits: { ...LIMITS },
    consent: { ...CONSENT },
    ...overrides
  };
}

export function validFields(overrides = {}) {
  return {
    name: 'Ada Example',
    email: 'ada@example.net',
    message: 'Hello from the WS28 offline mock.',
    ...overrides
  };
}

const encoder = new TextEncoder();

export function contactSiteFiles() {
  return [
    {
      path: 'index.html',
      bytes: encoder.encode('<!doctype html><html><head><title>Willow</title></head><body><main><h1>Willow Studio</h1>' +
        '<form id="booking-form"><label for="name">Name</label><input id="name" name="name">' +
        '<label for="email">Email</label><input id="email" name="email" type="email">' +
        '<label for="message">Message</label><textarea id="message" name="message"></textarea>' +
        '<button type="submit" disabled>Send</button></form></main></body></html>')
    }
  ];
}

export function formsDigest() {
  const plan = buildTurnstileFormReviewPlan({
    name: SITE_NAME,
    accountId: ACCOUNT,
    githubOwner: LOGIN,
    forms: true,
    formsConsent: true,
    ownerEmail: OWNER_EMAIL,
    hostname: HOST
  });
  if (plan.status !== 'review_only' || !plan.approvalDigest) {
    throw new Error('Synthetic #88 forms plan did not produce a review digest');
  }
  return plan.approvalDigest;
}

export function syntheticReview() {
  return buildFormsAdapterReview({
    jobId: JOB,
    owner: { githubUserId: GITHUB_USER, cloudflareAccountId: ACCOUNT },
    site: {
      pagesProjectName: PROJECT,
      githubLogin: LOGIN,
      repositoryName: REPOSITORY,
      repositoryId: REPOSITORY_ID,
      pagesProjectId: PAGES_PROJECT_ID,
      name: SITE_NAME,
      ownerEmail: OWNER_EMAIL,
      productionBranch: 'main',
      baseCommitSha: BASE
    },
    files: contactSiteFiles(),
    formsDigest: formsDigest(),
    consent: { ...LIMITS, ...CONSENT },
    costPrivacyApprovalId: GATE
  });
}

export function syntheticEvidenceBundle({ review = syntheticReview(), submission, overrides = {} } = {}) {
  const submissionId = submission?.id ?? 'sub-synthetic-1';
  const productionSha = 'b'.repeat(40);
  const evidence = {
    kind: 'launch-and-own-forms-live-evidence',
    source: 'live-cloudflare',
    liveProvider: true,
    reviewDigest: review.reviewDigest,
    siteUrl: 'https://' + HOST + '/contact',
    workerUrl: WORKER_URL,
    submission: { status: 303, submittedAt: SUBMITTED_AT, submissionId },
    siteverify: { endpoint: 'https://challenges.cloudflare.com/turnstile/v0/siteverify', accepted: true },
    ownerReadback: {
      authenticated: true,
      accountId: ACCOUNT,
      databaseId: DBID,
      count: 1,
      submissionId,
      readAt: READ_AT
    },
    consent: {
      approvalId: review.gate.approvalId,
      approvalDigest: review.gate.approvalDigest,
      formsDigest: review.gate.formsDigest,
      approvedAt: SUBMITTED_AT
    },
    deployedCommitSha: productionSha,
    ...overrides.evidence
  };
  const receipt = {
    gateApprovalId: review.gate.approvalId,
    workerUrl: WORKER_URL,
    databaseId: DBID,
    ...overrides.receipt
  };
  const publication = {
    reviewDigest: review.reviewDigest,
    baseCommitSha: review.site.baseCommitSha,
    approvedCommitSha: productionSha,
    productionCommitSha: productionSha,
    submissionEndpoint: WORKER_URL + '/submit',
    ...overrides.publication
  };
  return { evidence, review, receipt, publication };
}
