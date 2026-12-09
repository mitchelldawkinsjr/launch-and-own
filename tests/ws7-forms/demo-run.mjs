// WS7 forms adapter — runnable end-to-end demonstration.
//
// Run: node tests/ws7-forms/demo-run.mjs
//
// Shows the exact reviewed mutation list, an idempotent/resumable activation,
// the existing-form and standard-form connections, the pull request opened
// through the existing imported-edit path (never merged), a real deployable
// Worker submission with server-side Siteverify and owner readback from a real
// SQLite D1, and revocation that retains customer data without an explicit
// acknowledgement. No network provider or credential is used; the single
// Siteverify call is intercepted at the HTTP boundary.
import { bindApproval } from '../../imported/approval.mjs';
import { memoryApprovalStore } from '../../imported/approval-store.mjs';
import { isolatePreview } from '../../imported/preview.mjs';
import { proposeImportedPullRequest } from '../../imported/pull-request.mjs';
import { createFormsAdapter } from '../../onboarding/ws7-forms/adapter.mjs';
import { buildFormsAdapterReview } from '../../onboarding/ws7-forms/review.mjs';
import { planFormConnection } from '../../onboarding/ws7-forms/site-connection.mjs';
import {
  createCustomerFormDatabase,
  proveFormsSubmissionAndReadback
} from '../../onboarding/ws7-forms/proof.mjs';
import {
  ACCOUNT,
  BASE,
  CONSENT,
  DBID,
  GATE,
  GITHUB_USER,
  HOST,
  LOGIN,
  REPOSITORY,
  SITEKEY,
  TURNSTILE_SECRET,
  WORKER_URL,
  contactSiteFiles,
  createFakeProvider,
  createGitHubHarness,
  createMemoryReceiptStore,
  createMemoryRevocationStore,
  noFormSiteFiles,
  reviewInput
} from './support.mjs';

const record = { passed: 0, failed: 0 };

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

function phase(label) {
  console.log('\n== ' + label);
}

async function refuse(promise, code, label) {
  try {
    await promise;
    check(label, false, 'expected refusal ' + code);
  } catch (error) {
    check(label, error.code === code || new RegExp(code).test(String(error.code)), 'refused with ' + error.code);
  }
}

const review = buildFormsAdapterReview(reviewInput());
const provider = createFakeProvider();
const receipts = createMemoryReceiptStore();
const revocations = createMemoryRevocationStore();
const adapter = createFormsAdapter({ provider, receipts, revocations });

// --------------------------------------------------------------- exact review
phase('the owner reviews every exact mutation before anything runs');
{
  check('seven Cloudflare writes are listed in order',
    review.steps.length === 7 &&
    review.steps.map(step => step.step).join(',') ===
      'turnstile_widget,customer_d1,customer_schema,turnstile_secret,form_worker,worker_subdomain,worker_schedule');
  for (const step of review.steps) {
    console.log('        ' + step.method.padEnd(4) + ' ' + step.path + ' — ' + step.summary);
  }
  check('the review binds the #89 cost/privacy row and its digest',
    review.gate.approvalDigest === review.costPrivacy.row.approval_digest &&
    review.gate.formsDigest === reviewInput().formsDigest,
    'gate ' + review.gate.approvalId);
  check('the review digest covers the plan without carrying a secret',
    /^[a-f0-9]{64}$/.test(review.reviewDigest) &&
    !JSON.stringify(review).includes(TURNSTILE_SECRET) &&
    review.steps.find(step => step.step === 'turnstile_secret').secret === true,
    'review ' + review.reviewDigest.slice(0, 12) + '…');
  check('the owner sees the one site change: the existing contact form',
    review.connection.mode === 'existing' && review.connection.path === 'index.html' &&
    review.connection.fields.join(',') === 'name,email,message');
}

// ------------------------------------------------------------------ activation
phase('one activation performs each approved write once and records each step');
let activated;
{
  activated = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  check('the activation dispatches the seven steps',
    activated.dispatched.length === 7 && activated.alreadyComplete === false);
  check('the Worker address and customer D1 are recorded in receipts',
    activated.receipt.workerUrl === WORKER_URL &&
    activated.receipt.databaseId === DBID &&
    activated.receipt.schemaApplied === true,
    activated.receipt.workerUrl);
  check('the secret is not in the receipt or the result',
    !JSON.stringify(activated).includes(TURNSTILE_SECRET) &&
    !JSON.stringify(receipts.value).includes(TURNSTILE_SECRET));
  check('the site connection is still pending the owner merge',
    activated.workingForm === false && activated.siteConnectionPending === true);

  const calls = provider.calls.length;
  const repeated = await adapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  check('a repeated click is answered from receipts with no provider call',
    repeated.alreadyComplete === true && repeated.dispatched.length === 0 &&
    provider.calls.length === calls);
}

// --------------------------------------------------------------- resume
phase('a provider failure resumes from its receipts, not from the beginning');
{
  const resumeProvider = createFakeProvider();
  resumeProvider.failOnce('form_worker');
  const resumeReceipts = createMemoryReceiptStore();
  const resumeAdapter = createFormsAdapter({
    provider: resumeProvider, receipts: resumeReceipts, revocations: createMemoryRevocationStore()
  });
  await refuse(resumeAdapter.apply({ review, costPrivacyRow: review.costPrivacy.row }),
    'provider_temporarily_unavailable', 'the Worker upload fails honestly');
  check('the widget, database and schema receipts survived',
    resumeReceipts.value.widgetSitekey === SITEKEY &&
    resumeReceipts.value.databaseId === DBID &&
    resumeReceipts.value.schemaApplied === true &&
    resumeReceipts.value.workerDeployed !== true);
  const resumed = await resumeAdapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  check('the retry continues from the failed step',
    resumed.dispatched[0] === 'turnstile_secret' && resumed.dispatched.includes('worker_schedule'));
  check('the widget and database are never recreated',
    resumeProvider.calls.filter(call => call.step === 'turnstile_widget').length === 1 &&
    resumeProvider.calls.filter(call => call.step === 'customer_d1').length === 1 &&
    resumeProvider.calls.filter(call => call.step === 'customer_schema').length === 1);
}

// ----------------------------------------------------------- site connection
phase('the connection is the existing reviewed pull request, for both site shapes');
{
  const existing = await adapter.connect({
    review, receipt: activated.receipt, files: contactSiteFiles()
  });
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
  for (const line of standard.summary) console.log('        - ' + line);

  const harness = createGitHubHarness({ files: contactSiteFiles() });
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
      githubToken: 'ghs_demo_token', fetchFn: harness.fetchFn, approvalStore: memoryApprovalStore()
    });
  check('the existing imported path opens one pull request and never merges or publishes',
    pull.status === 'pr_open' && pull.live === false && pull.merged === false &&
    pull.pullRequest === 'https://github.com/' + LOGIN + '/' + REPOSITORY + '/pull/7',
    pull.pullRequest);
  check('only the one approved site file changed',
    existing.changed.length === 1 && existing.changed[0].path === 'public/index.html');
}

// ------------------------------------------------------- submission evidence
phase('a real submission is server-verified and the owner reads it back');
{
  const database = createCustomerFormDatabase();
  try {
    const evidence = await proveFormsSubmissionAndReadback({
      database,
      hostname: HOST,
      gateApprovalId: GATE,
      limits: CONSENT,
      turnstileSecret: TURNSTILE_SECRET,
      accountId: ACCOUNT,
      databaseId: DBID
    });
    check('the deployable Worker answers health and accepts one real form post',
      evidence.healthStatus === 200 && evidence.acceptedStatus === 303 &&
      evidence.acceptedLocation === 'https://' + HOST + '/contact?form=sent#form-sent',
      evidence.acceptedLocation);
    check('the server called Turnstile Siteverify exactly once',
      evidence.serverSiteverify === true && evidence.siteverifyCalls === 1);
    check('the submission is stored in the customer D1 only',
      evidence.customerD1Bound === true && evidence.storedSubmissions === 1);
    check('a replayed Turnstile token is refused before another Siteverify',
      evidence.replayRejected === true &&
      evidence.replayLocation.includes('turnstile_token_reuse') &&
      evidence.siteverifyCallsAfterReplay === 1);
    check('the owner inbox reads the message back from the same D1',
      evidence.ownerReadback.count === 1 &&
      evidence.ownerReadback.html.includes('Hello from the Launch &amp; Own forms acceptance probe.'),
      evidence.ownerReadback.firstEntries.map(entry => entry.key).join(', '));
    check('the evidence carries no Turnstile secret',
      !JSON.stringify(evidence).includes(TURNSTILE_SECRET));
  } finally {
    database.close();
  }
}

// ----------------------------------------------------------------- tamper
phase('a changed review or consent never reaches a provider');
{
  const tampered = JSON.parse(JSON.stringify(review));
  tampered.gate.maxBodyBytes = 65536;
  const freshProvider = createFakeProvider();
  const freshAdapter = createFormsAdapter({
    provider: freshProvider, receipts: createMemoryReceiptStore(), revocations: createMemoryRevocationStore()
  });
  await refuse(freshAdapter.apply({ review: tampered, costPrivacyRow: review.costPrivacy.row }),
    'forms_review_changed', 'a changed mutation plan is refused');
  const changedRow = { ...review.costPrivacy.row, approval_digest: 'f'.repeat(64) };
  await refuse(freshAdapter.apply({ review, costPrivacyRow: changedRow }),
    'cost_privacy|forms_consent', 'a changed consent row is refused');
  check('nothing was dispatched', freshProvider.calls.length === 0);
}

// ---------------------------------------------------------------- revocation
phase('revocation deletes only created resources and retains customer data');
{
  const revoked = await adapter.revoke({ review, receipt: activated.receipt });
  check('the Worker and widget are deleted; the database is retained',
    revoked.deleted.join(',') === 'worker,widget' &&
    revoked.retained[0].resourceKey === 'database' &&
    revoked.dataRetained === true,
    'retained: ' + revoked.retained[0].reason);
  check('the site change is owner code and stays',
    revoked.siteConnection === 'retained' && revoked.workerUrlRemoved === true);
  const calls = provider.calls.length;
  const again = await adapter.revoke({ review, receipt: activated.receipt });
  check('a repeated revoke is a no-op',
    again.alreadyRevoked === true && provider.calls.length === calls);

  const ackProvider = createFakeProvider();
  const ackAdapter = createFormsAdapter({
    provider: ackProvider, receipts: createMemoryReceiptStore(), revocations: createMemoryRevocationStore()
  });
  const ackActivated = await ackAdapter.apply({ review, costPrivacyRow: review.costPrivacy.row });
  const acknowledged = await ackAdapter.revoke({
    review, receipt: ackActivated.receipt, deleteDataAcknowledgement: true
  });
  check('an explicit acknowledgement deletes the customer database too',
    acknowledged.deleted.join(',') === 'worker,widget,database' &&
    acknowledged.dataDeleted === true && ackProvider.live.database === false);
}

console.log('\nWS7 forms adapter demonstration: ' + record.passed + ' passed, ' + record.failed + ' failed');
if (record.failed > 0) process.exitCode = 1;
