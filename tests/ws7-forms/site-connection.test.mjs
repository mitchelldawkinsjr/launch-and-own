import test from 'node:test';
import assert from 'node:assert/strict';
import { bindApproval } from '../../imported/approval.mjs';
import { memoryApprovalStore } from '../../imported/approval-store.mjs';
import { gitBlobSha, jcs, sha256Bytes, sha256Text } from '../../imported/bytes.mjs';
import { isolatePreview } from '../../imported/preview.mjs';
import { proposeImportedPullRequest } from '../../imported/pull-request.mjs';
import { detectContactForm } from '../../onboarding/form-detection.mjs';
import {
  describeFormConnection,
  planFormConnection
} from '../../onboarding/ws7-forms/site-connection.mjs';
import {
  BASE,
  GITHUB_USER,
  LOGIN,
  REPOSITORY,
  SITEKEY,
  WORKER_URL,
  contactSiteFiles,
  createGitHubHarness,
  noFormSiteFiles
} from './support.mjs';

const connect = files => planFormConnection({
  files, workerUrl: WORKER_URL, sitekey: SITEKEY, baseCommitSha: BASE
});

test('the existing contact form is connected; a search box is left alone', async () => {
  const files = contactSiteFiles();
  const detected = detectContactForm(files);
  assert.equal(detected.formIndex, 1);
  const plan = await connect(files);

  assert.equal(plan.added, false);
  assert.equal(plan.target.path, 'index.html');
  assert.equal(plan.target.formIndex, 1);
  assert.equal(plan.changed.length, 1);
  assert.equal(plan.changed[0].path, 'public/index.html');
  assert.equal(plan.changed[0].beforeBlobSha, await gitBlobSha(files[0].bytes));
  assert.equal(plan.changed[0].afterSha256, await sha256Bytes(new TextEncoder().encode(plan.html)));
  assert.match(plan.html, /<form class="search" role="search"><input type="search" name="q"><\/form>/);
  assert.match(plan.html, new RegExp('action="' + WORKER_URL.replace(/\./g, '\\.') + '/submit"'));
  assert.match(plan.html, /cf-turnstile" data-sitekey="0x4AAAAAAAtestkey"/);
  assert.match(plan.html, /<button type="submit">Send<\/button>/);
  assert.match(plan.html, /form-action https:\/\/esp-willow-site-form\.acct\.workers\.dev/);
  assert.equal(plan.where, '/');
  assert.match(plan.summary[0], /existing contact form on \/ is the one connected/);
  assert.equal(plan.proposalDigest,
    await sha256Text(jcs({ v: 1, kind: 'form_connect', baseCommitSha: BASE, path: 'index.html',
      formIndex: 1, workerUrl: WORKER_URL, sitekey: SITEKEY })));
});

test('a site with no contact form gets one fixed standard form and the same connection path', async () => {
  const files = noFormSiteFiles();
  const description = describeFormConnection(files);
  assert.equal(description.mode, 'standard');
  assert.equal(description.standardForm, true);
  assert.deepEqual(description.fields, ['name', 'email', 'message']);

  const plan = await connect(files);
  assert.equal(plan.added, true);
  assert.equal(plan.target.path, 'index.html');
  assert.equal(plan.target.formIndex, 0);
  assert.equal(plan.changed[0].beforeBlobSha, await gitBlobSha(files[0].bytes),
    'the before blob is the published file, not the intermediate insertion');
  assert.equal(plan.changed[0].afterSha256, await sha256Bytes(new TextEncoder().encode(plan.html)));
  assert.match(plan.html, /<section class="lo-contact" id="contact">/);
  assert.match(plan.html, /<input id="lo-name" name="name"/);
  assert.match(plan.html, /<input id="lo-email" name="email" type="email"/);
  assert.match(plan.html, /<textarea id="lo-message" name="message"/);
  assert.match(plan.html, new RegExp('action="' + WORKER_URL.replace(/\./g, '\\.') + '/submit"'));
  assert.match(plan.html, /<div class="cf-turnstile" data-sitekey="0x4AAAAAAAtestkey"><\/div>/);
  assert.doesNotMatch(plan.html, /Content-Security-Policy/, 'a page without a policy gets none added');
  assert.match(plan.summary[0], /had no contact form, so one standard form/);
  assert.equal(plan.summary.length, 5);
});

test('a footer form after the insertion point does not shift the connected form', async () => {
  const page = '<!doctype html><html><body><main><h1>Willow</h1></main>' +
    '<footer><form class="search" role="search"><input type="search" name="q"></form></footer></body></html>';
  const files = [{ path: 'index.html', bytes: new TextEncoder().encode(page) }];
  const plan = await connect(files);
  assert.equal(plan.added, true);
  assert.equal(plan.target.formIndex, 0, 'the inserted form is first, before the footer form');
  assert.match(plan.html, /<form class="lo-form" id="contact-form" action="/);
  assert.match(plan.html, /action="https:\/\/esp-willow-site-form\.acct\.workers\.dev\/submit"/);
  assert.match(plan.html, /<form class="search" role="search"><input type="search" name="q"><\/form>/,
    'the footer form is preserved and never connected');
  const connectedForms = [...plan.html.matchAll(/<form\b[^>]*>/gi)].map(match => match[0]);
  assert.match(connectedForms[0], /action="https:\/\/esp-willow-site-form\.acct\.workers\.dev\/submit"/);
  assert.doesNotMatch(connectedForms[1], /action=/);
});

test('unsafe or unready inputs are refused before any site change', async () => {
  const files = contactSiteFiles();
  await assert.rejects(planFormConnection({ files, workerUrl: WORKER_URL, sitekey: SITEKEY,
    baseCommitSha: 'bad' }), /base_commit_required/);
  await assert.rejects(planFormConnection({ files, workerUrl: 'https://evil.example', sitekey: SITEKEY, baseCommitSha: BASE }),
    /form_service_not_ready/);
  await assert.rejects(planFormConnection({ files, workerUrl: WORKER_URL, sitekey: '<script>', baseCommitSha: BASE }),
    /form_service_not_ready/);
  await assert.rejects(connect([{ path: 'notes.txt', bytes: new TextEncoder().encode('hi') }]), /page_body_missing/);
  await assert.rejects(connect([{ path: 'index.html', bytes: new Uint8Array([0xff, 0xfe]) }]), /page_not_utf8|page_body_missing/);
});

test('the standard-form plan is accepted by the shared PR path', async () => {
  const files = noFormSiteFiles();
  const plan = await connect(files);
  const harness = createGitHubHarness({ files });
  const preview = await isolatePreview({
    files: plan.files, baseCommitSha: BASE, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN
  });
  const receipt = await bindApproval({
    explicitlyApproved: true, preview, changed: plan.changed, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN, repository: LOGIN + '/' + REPOSITORY,
    baseCommitSha: BASE, proposalDigest: plan.proposalDigest, approvalId: 'c'.repeat(32)
  });
  const pull = await proposeImportedPullRequest(receipt, { baseFiles: files, nextFiles: plan.files }, {
    githubToken: 'ghs_test_token', fetchFn: harness.fetchFn, approvalStore: memoryApprovalStore()
  });
  assert.equal(pull.status, 'pr_open');
  assert.equal(pull.live, false);
  assert.equal(pull.merged, false);
  assert.equal(harness.state.pulls.length, 1);
});

test('the change opens one reviewable pull request through the existing imported path — never a merge', async () => {
  const files = contactSiteFiles();
  const plan = await connect(files);
  const harness = createGitHubHarness({ files });
  const preview = await isolatePreview({
    files: plan.files, baseCommitSha: BASE, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN
  });
  const receipt = await bindApproval({
    explicitlyApproved: true, preview, changed: plan.changed, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN, repository: LOGIN + '/' + REPOSITORY,
    baseCommitSha: BASE, proposalDigest: plan.proposalDigest, approvalId: 'e'.repeat(32)
  });
  const store = memoryApprovalStore();
  const first = await proposeImportedPullRequest(receipt, { baseFiles: files, nextFiles: plan.files }, {
    githubToken: 'ghs_test_token', fetchFn: harness.fetchFn, approvalStore: store
  });
  assert.equal(first.status, 'pr_open');
  assert.equal(first.live, false);
  assert.equal(first.merged, false);
  assert.equal(first.reused, false);
  assert.equal(first.pullRequest, 'https://github.com/' + LOGIN + '/' + REPOSITORY + '/pull/7');
  assert.equal(harness.state.pulls.length, 1);
  assert.equal(harness.state.writes, 1, 'one exact branch change');

  const receipt2 = await bindApproval({
    explicitlyApproved: true, preview, changed: plan.changed, githubUserId: GITHUB_USER,
    repositoryId: 101, ownerLogin: LOGIN, repository: LOGIN + '/' + REPOSITORY,
    baseCommitSha: BASE, proposalDigest: plan.proposalDigest, approvalId: 'f'.repeat(32)
  });
  const again = await proposeImportedPullRequest(receipt2,
    { baseFiles: files, nextFiles: plan.files }, {
      githubToken: 'ghs_test_token', fetchFn: harness.fetchFn, approvalStore: store
    });
  assert.equal(again.reused, true);
  assert.equal(again.pullRequest, first.pullRequest);
  assert.equal(harness.state.pulls.length, 1);
});
