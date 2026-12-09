// WS7 forms adapter — runnable end-to-end demonstration.
//
// Run: node tests/ws7-forms/demo-run.mjs
//
// Shows: the exact reviewed writes; activation through the shared stored
// approval contract (one claim, exact review/base fence, #89 consent); a
// provider side effect followed by a receipt failure that is recorded failed and
// reconciled, never silently retried; the existing/standard site connections;
// the existing imported pull request (opened, never merged); a real deployable
// Worker submission against local D1 (clearly not live evidence); the live
// promotion gate that rejects that local proof; and exact approved revocation
// with customer data retained unless a stored deletion consent says otherwise.
import { bindApproval } from '../../imported/approval.mjs';
import { memoryApprovalStore } from '../../imported/approval-store.mjs';
import { isolatePreview } from '../../imported/preview.mjs';
import { proposeImportedPullRequest } from '../../imported/pull-request.mjs';
import { createFormsAdapter } from '../../onboarding/ws7-forms/adapter.mjs';
import { buildFormsAdapterReview } from '../../onboarding/ws7-forms/review.mjs';
import { buildFormsRemovalAuthorization } from '../../onboarding/ws7-forms/removal.mjs';
import { planFormConnection } from '../../onboarding/ws7-forms/site-connection.mjs';
import {
  createCustomerFormDatabase,
  proveFormsSubmissionAndReadback,
  verifyFormsLiveEvidence
} from '../../onboarding/ws7-forms/proof.mjs';
import {
  ACCOUNT,
  AUTHORIZATION_ID,
  BASE,
  CONSENT,
  DBID,
  GATE,
  GITHUB_USER,
  HOST,
  LOGIN,
  REMOVAL_ID,
  REPOSITORY,
  SITEKEY,
  TURNSTILE_SECRET,
  WORKER_URL,
  approvedCostPrivacyRow,
  contactSiteFiles,
  createAuthorizationHarness,
  createCloudflareRevocationHarness,
  createFakeProvider,
  createGitHubHarness,
  createMemoryReceiptStore,
  createMemoryRevocationStore,
  noFormSiteFiles,
  reviewInput
} from './support.mjs';

const record = { passed: 0, failed: 0 };
const now = () => Math.floor(Date.now() / 1000);

function check(label, condition, detail = '') {
  if (condition) {
    record.passed += 1;
    console.log('  PASS  ' + label + (detail ? '  [' + detail + ']' : ''));
  } else {
    record.failed += 1;
    console.log('  FAIL  ' + label + (detail ? '  [' + detail + ']' : ''));
    throw new Error('demonstration check failed: ' + label);
  }
}

function phase(label) { console.log('\n== ' + label); }

async function refuse(promise, code, label) {
  try {
    await promise;
    check(label, false, 'expected refusal ' + code);
  } catch (error) {
    check(label, new RegExp(code).test(String(error.code || error.message)), 'refused with ' + (error.code || error.message));
  }
}

function fixture({ cloudflareLive } = {}) {
  const review = buildFormsAdapterReview(reviewInput());
  const costPrivacyRow = approvedCostPrivacyRow(review);
  const harness = createAuthorizationHarness({ review, costPrivacyRow });
  const cloudflare = createCloudflareRevocationHarness(cloudflareLive ? { live: cloudflareLive } : {});
  const provider = createFakeProvider();
  const receipts = createMemoryReceiptStore();
  const revocations = createMemoryRevocationStore();
  const adapter = createFormsAdapter({
    provider, receipts, revocations,
    authorizations: harness.authorizations,
    revocationProvider: cloudflare.provider
  });
  return { review, costPrivacyRow, harness, cloudflare, provider, receipts, revocations, adapter };
}

const review = buildFormsAdapterReview(reviewInput());
const harness = createAuthorizationHarness({ review, costPrivacyRow: approvedCostPrivacyRow(review) });
const cloudflare = createCloudflareRevocationHarness();
const provider = createFakeProvider();
const receipts = createMemoryReceiptStore();
const revocations = createMemoryRevocationStore();
const adapter = createFormsAdapter({
  provider, receipts, revocations,
  authorizations: harness.authorizations,
  revocationProvider: cloudflare.provider
});

// --------------------------------------------------------------- exact review
phase('the owner reviews every exact mutation before anything runs');
{
  check('seven Cloudflare writes are listed in order',
    review.steps.length === 7 &&
    review.steps.map(step => step.step).join(',') ===
      'turnstile_widget,customer_d1,customer_schema,turnstile_secret,form_worker,worker_subdomain,worker_schedule');
  for (const step of review.steps)
    console.log('        ' + step.method.padEnd(4) + ' ' + step.path + ' — ' + step.summary);
  check('the review binds the #89 plan but does not record consent itself',
    review.costPrivacy.status === 'awaiting_cost_privacy_storage' &&
    !('row' in review.costPrivacy) &&
    review.costPrivacy.approvalDigest === review.gate.approvalDigest);
  check('the stored approval request binds the exact review, base commit and site',
    review.authorizationRequest.payload.ws7ReviewDigest === review.reviewDigest &&
    review.authorizationRequest.payload.baseCommitSha === BASE &&
    review.authorizationRequest.payload.pagesProjectId === review.site.pagesProjectId,
    'review ' + review.reviewDigest.slice(0, 12) + '…');
  check('the review carries no Turnstile secret',
    !JSON.stringify(review).includes(TURNSTILE_SECRET) &&
    review.steps.find(step => step.step === 'turnstile_secret').secret === true);
}

// ------------------------------------------------------------------ activation
phase('one stored approval starts one activation through the shared contract');
let activated;
{
  activated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  check('the activation dispatches the seven steps',
    activated.dispatched.length === 7 && activated.alreadyComplete === false);
  check('the shared approval was claimed and finished',
    harness.state.status === 'applied');
  check('the Worker address and customer D1 are recorded in receipts',
    activated.receipt.workerUrl === WORKER_URL && activated.receipt.databaseId === DBID &&
    activated.receipt.schemaApplied === true);
  check('the secret is not in the receipt or the result',
    !JSON.stringify(activated).includes(TURNSTILE_SECRET) &&
    !JSON.stringify(receipts.value).includes(TURNSTILE_SECRET));
  check('the site connection is still pending the owner merge',
    activated.workingForm === false && activated.siteConnectionPending === true);
  check('promotion remains gated',
    activated.availability === 'not_available' && activated.promotion.available === false,
    activated.promotion.reason);

  const calls = provider.calls.length;
  const repeated = await adapter.apply({ review, authorizationId: AUTHORIZATION_ID });
  check('a repeat is answered from authoritative receipts/state with no provider call',
    repeated.alreadyComplete === true && provider.calls.length === calls);
}

// ------------------------------------------------------- unknown outcome/resume
phase('a provider side effect without a checkpoint is failed, reconciled, then resumed');
{
  const f = fixture({ cloudflareLive: {
    worker: false, widget: true, database: false, schema: false,
    subdomain: false, workersSubdomain: 'acct'
  } });
  f.receipts.failNextRecord('widgetSitekey');
  await refuse(f.adapter.apply({ review: f.review, authorizationId: AUTHORIZATION_ID }),
    'receipt_write_failed', 'the receipt write fails after the widget exists');
  check('the provider side effect happened but the receipt did not record it',
    f.provider.live.widget === true && f.receipts.value.widgetSitekey === undefined);
  check('the shared consumer records the execution failed',
    f.harness.state.status === 'failed');
  await refuse(f.adapter.apply({ review: f.review, authorizationId: AUTHORIZATION_ID }),
    'forms_reconcile_required', 'a retry is refused until reconciliation');

  f.harness.recordVerifiedProgress({ widgetSitekey: SITEKEY });
  const reconciled = await f.adapter.reconcileActivation({ review: f.review, authorizationId: AUTHORIZATION_ID });
  check('reconciliation adopts the existing widget without a provider write',
    reconciled.recovered.widgetSitekey === SITEKEY &&
    f.provider.calls.filter(call => call.step === 'turnstile_widget').length === 1 &&
    f.cloudflare.calls.filter(call => call.method === 'DELETE').length === 0);

  const freshId = f.harness.reauthorize();
  const resumed = await f.adapter.apply({ review: f.review, authorizationId: freshId });
  check('a fresh approval resumes without recreating the widget or database',
    resumed.receipt.widgetSitekey === SITEKEY &&
    f.provider.calls.filter(call => call.step === 'turnstile_widget').length === 1 &&
    f.provider.calls.filter(call => call.step === 'customer_d1').length === 1);
}

// ----------------------------------------------------------- site connection
phase('the connection is the existing reviewed pull request, for both site shapes');
{
  const existing = await adapter.connect({ review, files: contactSiteFiles() });
  check('the existing form is connected and the search box is untouched',
    existing.added === false && existing.target.formIndex === 1 &&
    existing.html.includes('action="' + WORKER_URL + '/submit"') &&
    existing.html.includes('<form class="search" role="search">'));
  for (const line of existing.summary) console.log('        - ' + line);

  const standard = await planFormConnection({
    files: noFormSiteFiles(), workerUrl: activated.receipt.workerUrl,
    sitekey: activated.receipt.widgetSitekey, baseCommitSha: BASE
  });
  check('a site with no form gets the fixed standard form and the same connection path',
    standard.added === true && standard.form.fields.join(',') === 'name,email,message' &&
    standard.html.includes('id="contact-form"') &&
    standard.html.includes('cf-turnstile" data-sitekey="' + SITEKEY + '"'));
  check('the standard plan hashes the published file as the before blob',
    standard.changed[0].beforeBlobSha !== undefined,
    'before ' + standard.changed[0].beforeBlobSha.slice(0, 12) + '…');
  for (const line of standard.summary) console.log('        - ' + line);

  const harnessGh = createGitHubHarness({ files: contactSiteFiles() });
  const preview = await isolatePreview({
    files: existing.files, baseCommitSha: BASE, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN
  });
  const receipt = await bindApproval({
    explicitlyApproved: true, preview, changed: existing.changed, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN, repository: LOGIN + '/' + REPOSITORY,
    baseCommitSha: BASE, proposalDigest: existing.proposalDigest, approvalId: 'e'.repeat(32)
  });
  const pull = await proposeImportedPullRequest(receipt,
    { baseFiles: contactSiteFiles(), nextFiles: existing.files }, {
      githubToken: 'ghs_demo_token', fetchFn: harnessGh.fetchFn, approvalStore: memoryApprovalStore()
    });
  check('the existing imported path opens one pull request and never merges or publishes',
    pull.status === 'pr_open' && pull.live === false && pull.merged === false &&
    pull.pullRequest === 'https://github.com/' + LOGIN + '/' + REPOSITORY + '/pull/7',
    pull.pullRequest);
  check('only the one approved site file changed',
    existing.changed.length === 1 && existing.changed[0].path === 'public/index.html');
}

// ------------------------------------------------------- local contract proof
phase('the deployable Worker path is proven locally and is not mistaken for live evidence');
{
  const database = createCustomerFormDatabase();
  try {
    const evidence = await proveFormsSubmissionAndReadback({
      database, hostname: HOST, gateApprovalId: GATE, limits: CONSENT,
      turnstileSecret: TURNSTILE_SECRET, accountId: ACCOUNT, databaseId: DBID
    });
    check('the deployable Worker accepts one real form post through local D1',
      evidence.healthStatus === 200 && evidence.acceptedStatus === 303 &&
      evidence.acceptedLocation === 'https://' + HOST + '/contact?form=sent#form-sent');
    check('the server called Siteverify once and refused the replay before a second call',
      evidence.serverSiteverify === true && evidence.siteverifyCalls === 1 &&
      evidence.replayRejected === true && evidence.siteverifyCallsAfterReplay === 1);
    check('the owner inbox reads the message back from the same D1',
      evidence.ownerReadback.count === 1 &&
      evidence.ownerReadback.html.includes('Hello from the Launch &amp; Own forms acceptance probe.'));
    const verdict = verifyFormsLiveEvidence({ evidence, review });
    check('this local proof cannot promote the service',
      evidence.liveProvider === false && evidence.promotionEligible === false &&
      verdict.ok === false && verdict.problems.includes('source_not_live'),
      verdict.problems.join(', '));
  } finally {
    database.close();
  }
}

// ----------------------------------------------------------------- tamper
phase('a changed review, consent, site or authorization never reaches a provider');
{
  const tampered = JSON.parse(JSON.stringify(review));
  tampered.gate.maxBodyBytes = 65536;
  const f = fixture();
  await refuse(f.adapter.apply({ review: tampered, authorizationId: AUTHORIZATION_ID }),
    'forms_review_changed', 'a changed mutation plan is refused');
  await refuse(f.adapter.apply({ review, authorizationId: 'f'.repeat(32) }),
    'owned_approved_row_required|forms_authorization', 'an unknown stored approval is refused');
  f.harness.liveSite.expectedCommitSha = 'b'.repeat(40);
  await refuse(f.adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
    'forms_review_site_changed', 'a changed live site fence is refused');
  check('no provider write happened in any refusal',
    f.provider.calls.filter(call => call.step !== 'read_pages' &&
      call.step !== 'read_repository' && call.step !== 'read_branch').length === 0);
}

// ---------------------------------------------------------------- revocation
phase('revocation needs an exact stored removal consent and retains customer data by default');
{
  const removal = buildFormsRemovalAuthorization({
    review, receipt: activated.receipt, dataDeletion: false,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  harness.storeRemoval(removal);
  const revoked = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  check('the Worker and widget are deleted; the database is retained',
    revoked.deleted.join(',') === 'worker,widget' &&
    revoked.retained[0].resourceKey === 'database' &&
    revoked.dataRetained === true && revoked.dataDeleted === false,
    'retained: ' + revoked.retained[0].reason);
  check('the site change is owner code and stays',
    revoked.siteConnection === 'retained' && revoked.workerUrlRemoved === true);
  const calls = cloudflare.calls.length;
  const again = await adapter.revoke({ review, removalAuthorizationId: REMOVAL_ID });
  check('a repeated revoke is a no-op',
    again.alreadyRevoked === true && cloudflare.calls.length === calls);
  await refuse(adapter.apply({ review, authorizationId: AUTHORIZATION_ID }),
    'forms_activation_revoked_requires_new_approval', 'a revoked activation cannot replay as complete');

  const ack = fixture();
  const ackActivated = await ack.adapter.apply({ review: ack.review, authorizationId: AUTHORIZATION_ID });
  const ackRemoval = buildFormsRemovalAuthorization({
    review: ack.review, receipt: ackActivated.receipt, dataDeletion: true,
    approvalId: REMOVAL_ID, issuedAt: now(), expiresAt: now() + 600
  });
  ack.harness.storeRemoval(ackRemoval);
  const acknowledged = await ack.adapter.revoke({
    review: ack.review, removalAuthorizationId: REMOVAL_ID
  });
  check('a stored data-deletion consent deletes the customer database too',
    acknowledged.deleted.join(',') === 'worker,widget,database' &&
    acknowledged.dataDeleted === true && ack.cloudflare.state.database === false);
}

console.log('\nWS7 forms adapter demonstration: ' + record.passed + ' passed, ' + record.failed + ' failed');
if (record.failed > 0) process.exitCode = 1;
