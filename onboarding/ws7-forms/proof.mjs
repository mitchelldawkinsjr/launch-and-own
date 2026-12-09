// End-to-end evidence for the forms adapter.
//
// This runs the *deployable* customer Worker source against a real SQLite D1
// with the reviewed schema, submits an actual form body, intercepts only the
// Turnstile Siteverify HTTP call, then reads the owner inbox back through
// `readFormMessages` from the same database. No provider is claimed live: the
// evidence is explicitly "server Siteverify executed, customer D1 bound".
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { CUSTOMER_FORM_WORKER_SOURCE } from '../../pipeline/customer-form-worker-source.mjs';
import { CUSTOMER_FORM_SCHEMA_SQL, isCustomerFormsDatabaseId } from '../../pipeline/forms-provider-plan.mjs';
import { MESSAGES_SQL, readFormMessages, renderFormMessages } from '../form-messages.mjs';
import { FormsAdapterError } from './errors.mjs';

const HOST = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)+$/i;
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

function refuse(code) {
  throw new FormsAdapterError(code);
}

const escape = value => String(value).replace(/[&<>"']/g,
  character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

/** Real in-memory D1 shape (async prepare/bind/first/run + batch) over node:sqlite. */
export function createCustomerFormDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(CUSTOMER_FORM_SCHEMA_SQL);
  const statement = (sql, bound = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...bound) ?? null,
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...bound).changes) } }),
    all: async () => ({ results: sqlite.prepare(sql).all(...bound) }),
    _exec: () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...bound).changes) } })
  });
  const db = {
    sqlite,
    prepare: sql => statement(sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(item => item._exec());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return Object.freeze({ db, sqlite, close: () => sqlite.close() });
}

let workerPromise;
/** Load the deployable Worker exactly as uploaded by the provider. */
export function loadDeployableFormWorker() {
  workerPromise ??= import('data:text/javascript;base64,' +
    Buffer.from(CUSTOMER_FORM_WORKER_SOURCE).toString('base64')).then(module => module.default);
  return workerPromise;
}

async function withFetch(fetchFn, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

/**
 * Prove a real submission is server-verified and the owner can read it back.
 *
 * @param {object} input
 * @param {{db: object, sqlite: object}} input.database from createCustomerFormDatabase()
 * @param {string} input.hostname site hostname bound to the Worker
 * @param {string} input.gateApprovalId approved #89 gate id
 * @param {{retentionDays: number, maxSubmissionsPerDay: number, maxBodyBytes: number}} input.limits
 * @param {string} input.turnstileSecret test secret (never returned)
 * @param {string} input.accountId 32-hex owner Cloudflare account id
 * @param {string} input.databaseId customer D1 UUID
 * @param {Function} [input.siteverifyFetch] intercept for the single Siteverify call
 * @param {{name?: string, email?: string, message?: string}} [input.fields]
 */
export async function proveFormsSubmissionAndReadback({
  database,
  hostname,
  gateApprovalId,
  limits,
  turnstileSecret,
  accountId,
  databaseId,
  siteverifyFetch,
  useRealSiteverify = false,
  token: providedToken,
  fields = {}
} = {}) {
  if (!database?.db || !database?.sqlite) refuse('customer_d1_required');
  if (!HOST.test(hostname || '')) refuse('forms_hostname_required');
  if (typeof gateApprovalId !== 'string' || gateApprovalId.length < 8) refuse('cost_privacy_gate_required');
  if (typeof turnstileSecret !== 'string' || turnstileSecret.length < 16) refuse('turnstile_secret_required');
  if (!/^[a-f0-9]{32}$/i.test(accountId || '') || !isCustomerFormsDatabaseId(databaseId))
    refuse('customer_d1_required');
  if (!limits || !Number.isSafeInteger(limits.retentionDays) ||
      !Number.isSafeInteger(limits.maxSubmissionsPerDay) || !Number.isSafeInteger(limits.maxBodyBytes) ||
      limits.retentionDays < 1 || limits.retentionDays > 365 ||
      limits.maxSubmissionsPerDay < 1 || limits.maxSubmissionsPerDay > 1000 ||
      limits.maxBodyBytes < 256 || limits.maxBodyBytes > 65536)
    refuse('forms_limits_required');

  const worker = await loadDeployableFormWorker();
  const realFetch = globalThis.fetch;
  const origin = 'https://' + hostname;
  const token = providedToken ||
    'tok_' + randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '').slice(0, 8);
  const payload = {
    name: 'Ada Example',
    email: 'ada@example.net',
    message: 'Hello from the Launch & Own forms acceptance probe.',
    ...fields,
    'cf-turnstile-response': token
  };
  const env = {
    DB: database.db,
    TURNSTILE_SECRET: turnstileSecret,
    SITE_HOSTNAME: hostname,
    MAX_BODY_BYTES: String(limits.maxBodyBytes),
    MAX_SUBMISSIONS_PER_DAY: String(limits.maxSubmissionsPerDay),
    RETENTION_DAYS: String(limits.retentionDays),
    GATE_APPROVAL_ID: gateApprovalId
  };

  let siteverifyCalls = 0;
  const siteverify = async (url, init) => {
    siteverifyCalls += 1;
    if (url !== SITEVERIFY) refuse('turnstile_siteverify_url_unexpected');
    if (siteverifyFetch) return siteverifyFetch(url, init);
    if (useRealSiteverify) return realFetch(url, init);
    const body = new URLSearchParams(init?.body);
    if (body.get('secret') !== turnstileSecret || body.get('response') !== token)
      refuse('turnstile_siteverify_payload_invalid');
    return Response.json({ success: true, hostname });
  };

  const submit = () => new Request('https://' + hostname.replace(/\.pages\.dev$/, '') + '-form.acct.workers.dev/submit', {
    method: 'POST',
    headers: {
      origin,
      referer: origin + '/contact',
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'text/html'
    },
    body: new URLSearchParams(payload)
  });

  const health = await worker.fetch(new Request('https://worker.example/health'), env);
  const accepted = await withFetch(siteverify, () => worker.fetch(submit(), env));
  const acceptedLocation = accepted.headers.get('location') || '';
  if (accepted.status !== 303 || !acceptedLocation.includes('form=sent') || !acceptedLocation.endsWith('#form-sent'))
    throw new FormsAdapterError('forms_submission_not_accepted', { status: accepted.status });

  const stored = Number(database.sqlite.prepare('SELECT COUNT(*) AS n FROM contact_submissions').get().n);
  if (stored !== 1) refuse('forms_submission_not_stored');

  // Replaying the same Turnstile token must be refused before another Siteverify.
  const replay = await withFetch(siteverify, () => worker.fetch(submit(), env));
  const replayLocation = replay.headers.get('location') || '';
  if (replay.status !== 303 || !replayLocation.includes('form=error') || !replayLocation.includes('turnstile_token_reuse'))
    refuse('turnstile_token_reuse_not_refused');

  const callsAfterReplay = siteverifyCalls;
  const d1ReadFetch = async (url, init) => {
    if (!url.includes('/d1/database/' + databaseId + '/query')) refuse('owner_readback_url_unexpected');
    const body = JSON.parse(init?.body || '{}');
    if (body.sql !== MESSAGES_SQL) refuse('owner_readback_query_changed');
    return Response.json({
      success: true,
      result: [{ results: database.sqlite.prepare(MESSAGES_SQL).all() }]
    });
  };
  const messages = await readFormMessages({
    accountId, databaseId, cloudflareToken: 'owner-readback-token', fetchFn: d1ReadFetch
  });
  const inboxHtml = renderFormMessages(messages, {
    escape, databaseName: 'customer-forms-database'
  });
  if (messages.length !== 1 || !inboxHtml.includes('Hello from the Launch &amp; Own forms acceptance probe.'))
    refuse('owner_readback_missing');
  if (Number(database.sqlite.prepare('SELECT COUNT(*) AS n FROM turnstile_token_uses').get().n) !== 1)
    refuse('turnstile_replay_state_missing');

  return Object.freeze({
    ok: true,
    kind: 'forms-local-contract-proof',
    source: 'injected-customer-d1',
    liveProvider: false,
    promotionEligible: false,
    serverSiteverify: siteverifyCalls === 1,
    siteverifyCalls,
    siteverifyCallsAfterReplay: callsAfterReplay,
    customerD1Bound: true,
    workingForm: true,
    healthStatus: health.status,
    acceptedStatus: accepted.status,
    acceptedLocation,
    replayRejected: true,
    replayLocation,
    storedSubmissions: stored,
    storedTokenUses: 1,
    ownerReadback: Object.freeze({
      count: messages.length,
      firstEntries: Object.freeze(messages[0].entries.map(([key, value]) => Object.freeze({ key, value }))),
      html: inboxHtml
    })
  });
}

/**
 * A live acceptance record must come from the approved deployed site and the
 * customer's own Worker/D1. The local contract proof above is deliberately not
 * accepted here; promotion stays gated until this passes.
 */
export function verifyFormsLiveEvidence({
  evidence, review, receipt, publication, now = Math.floor(Date.now() / 1000)
} = {}) {
  const problems = [];
  const fail = code => Object.freeze({ ok: false, code, problems: Object.freeze([...problems]) });
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence))
    return fail('live_evidence_required');
  if (evidence.kind !== 'launch-and-own-forms-live-evidence' ||
      evidence.source !== 'live-cloudflare' || evidence.liveProvider !== true)
    problems.push('source_not_live');
  if (!review || evidence.reviewDigest !== review.reviewDigest) problems.push('review_changed');
  if (evidence.consent?.approvalId !== review?.gate?.approvalId ||
      evidence.consent?.approvalDigest !== review?.gate?.approvalDigest ||
      evidence.consent?.formsDigest !== review?.gate?.formsDigest)
    problems.push('consent_mismatch');
  if (!Number.isSafeInteger(evidence.consent?.approvedAt) ||
      evidence.consent.approvedAt < 1 || evidence.consent.approvedAt > now)
    problems.push('consent_time_invalid');
  try {
    const site = new URL(evidence.siteUrl);
    if (site.origin !== 'https://' + review?.site?.hostname || site.username || site.password)
      problems.push('site_url_invalid');
  } catch { problems.push('site_url_invalid'); }
  if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(evidence.workerUrl || ''))
    problems.push('worker_url_invalid');
  if (!Number.isSafeInteger(evidence.submission?.status) ||
      ![200, 303].includes(evidence.submission.status) ||
      !Number.isSafeInteger(evidence.submission?.submittedAt) ||
      evidence.submission.submittedAt < evidence.consent?.approvedAt || evidence.submission.submittedAt > now ||
      typeof evidence.submission?.submissionId !== 'string' ||
      !evidence.submission.submissionId)
    problems.push('submission_invalid');
  if (evidence.siteverify?.endpoint !== SITEVERIFY || evidence.siteverify?.accepted !== true)
    problems.push('siteverify_not_accepted');
  if (evidence.ownerReadback?.authenticated !== true ||
      evidence.ownerReadback?.accountId !== review?.owner?.cloudflareAccountId ||
      !isCustomerFormsDatabaseId(evidence.ownerReadback?.databaseId) ||
      !Number.isSafeInteger(evidence.ownerReadback?.count) || evidence.ownerReadback.count < 1 ||
      evidence.ownerReadback?.submissionId !== evidence.submission?.submissionId ||
      !Number.isSafeInteger(evidence.ownerReadback?.readAt) ||
      evidence.ownerReadback.readAt < evidence.submission?.submittedAt || evidence.ownerReadback.readAt > now)
    problems.push('owner_readback_invalid');
  if (evidence.workerUrl && review?.worker?.scriptName &&
      !evidence.workerUrl.startsWith('https://' + review.worker.scriptName + '.'))
    problems.push('worker_review_mismatch');
  if (!receipt || receipt.gateApprovalId !== review?.gate?.approvalId ||
      receipt.workerUrl !== evidence.workerUrl ||
      evidence.ownerReadback?.databaseId !== receipt.databaseId)
    problems.push('activation_receipt_mismatch');
  if (!publication || publication.reviewDigest !== review?.reviewDigest ||
      publication.baseCommitSha !== review?.site?.baseCommitSha ||
      !/^[a-f0-9]{40}$/.test(publication.approvedCommitSha || '') ||
      publication.productionCommitSha !== publication.approvedCommitSha ||
      evidence.deployedCommitSha !== publication.approvedCommitSha ||
      publication.submissionEndpoint !== receipt?.workerUrl + '/submit')
    problems.push('publication_mismatch');
  if (problems.length) return fail(problems[0]);
  return Object.freeze({
    ok: true,
    // This checks correlation. Only the owner acceptance workflow can attest
    // to the underlying provider reads and approve service availability.
    promotion: 'requires_owner_acceptance',
    reviewDigest: evidence.reviewDigest,
    submissionId: evidence.submission.submissionId
  });
}
