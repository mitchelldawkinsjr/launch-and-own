// WS6 — the browser activation shell.
//
// These tests drive the exact request surface the wiring stream binds: the
// truthful service board, the Add → review → missing-provider-consent →
// progress → verified open/manage journey, and the recovery actions around a
// failure. Every screen rendered on the way is passed through the honesty
// audit (no terminal commands, credentials, raw account ids, re-entry fields
// or broken label/heading structure), and the adversarial cases cover
// duplicate clicks, crafted posts, foreign jobs and stale evidence.
//
// The shell never owns a provider call: everything below runs through the
// WS5 lifecycle manager over the WS4 engine with the same mock providers the
// WS4/WS5 suites use. No network, no credential, no secret material.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BASE_SESSION,
  DISCOVERED_SITES,
  createShellHarness,
  defaultProviderSession,
  formsConsentMissingSession,
  seedLiveFoundation,
  seedLiveService,
  snapshotFor
} from '../tests/ws6-browser/scenario.mjs';
import { createMockAdapter } from '../tests/ws4-orchestration/scenario.mjs';
import {
  EXTERNAL_SETUP_SERVICES,
  FOUNDATION_SERVICE,
  SHELL_STATES,
  fenceForSite,
  missingConsentFor,
  serviceBoard,
  verifiedActions,
  verifiedHostnames,
  verifiedLaunchEvidence
} from './activation-shell/index.mjs';
import { auditScreen } from './activation-shell/audit.mjs';
import { NOW } from '../tests/fixtures/ws2-provisioning/scenario.mjs';
import { getService } from '../src/ws2-provisioning/index.mjs';

const SITE = DISCOVERED_SITES[0];
const SITE_ID = SITE.siteId;
const PRINCIPAL = {
  githubUserId: BASE_SESSION.github_user_id,
  githubLogin: BASE_SESSION.github_login,
  cloudflareAccountId: BASE_SESSION.cloudflare_account_id
};

const labels = body => body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const jobIdIn = (screen, pattern = /name="job" value="([^"]+)"/) => {
  const match = pattern.exec(screen?.body ?? '');
  return match ? match[1] : null;
};
const addForm = (h, serviceId, extra = {}) => h.form({
  site: SITE_ID, service: serviceId, ...extra
});
// The approve form binds the exact review it was rendered from.
const approveForm = (h, jobId) => h.form({ job: jobId, review: h.reviewId(jobId) });
const formsAck = { 'ack_forms-cost-privacy-acknowledgement': 'yes' };
const analyticsAck = { 'ack_analytics-privacy-acknowledgement': 'yes' };

function assertAudited(harness) {
  const count = harness.auditJourney();
  assert.ok(count > 0);
  return count;
}

// ------------------------------------------------------------ truthful board

test('WS6 board states are derived from recorded evidence, not guesses', async () => {
  const h = createShellHarness();
  const fresh = snapshotFor(h.fence(), defaultProviderSession());

  const beforeLaunch = serviceBoard({ snapshot: fresh });
  const byId = Object.fromEntries(beforeLaunch.map(card => [card.id, card]));
  assert.equal(byId.zip_launch.state, 'needs_launch');
  assert.equal(byId.zip_launch.action.kind, 'launch');
  assert.equal(byId.forms.state, 'needs_site', 'a dependent service cannot claim ready before its base is live');
  assert.equal(byId.forms.action.kind, 'none');
  assert.equal(byId.assistant.state, 'needs_site');
  assert.equal(byId.assistant.action.kind, 'none', 'the external wizard is not offered before the site exists');

  // The same catalogue with the foundation verified live.
  const afterFoundation = serviceBoard({
    snapshot: fresh, liveServices: new Set([FOUNDATION_SERVICE])
  });
  const after = Object.fromEntries(afterFoundation.map(card => [card.id, card]));
  assert.equal(after.zip_launch.state, 'live');
  assert.equal(after.forms.state, 'ready');
  assert.equal(after.analytics.state, 'ready');
  assert.equal(after.assistant.state, 'ready');
  assert.equal(after.assistant.action.kind, 'external');
  assert.equal(after.assistant.action.label, 'Open assistant setup');

  // A snapshot is evidence only while it is there; without one the card says
  // so instead of claiming available or unavailable.
  const stale = serviceBoard({ snapshot: null, liveServices: new Set([FOUNDATION_SERVICE]) });
  assert.equal(stale.find(card => card.id === 'forms').state, 'stale');
  assert.equal(stale.find(card => card.id === 'forms').action.kind, 'refresh');

  assert.deepEqual(SHELL_STATES, [
    'live', 'in_flight', 'ready', 'needs_consent', 'needs_plan', 'needs_site',
    'needs_launch', 'stale', 'external_setup', 'needs_domain'
  ]);
});

test('WS6 a missing plan capability is not presented as a permission click', async () => {
  const noAnalytics = snapshotFor(fenceForSite(PRINCIPAL, SITE), defaultProviderSession());
  noAnalytics.providers.cloudflare.features.web_analytics = false;
  const missing = missingConsentFor('analytics', noAnalytics);
  assert.deepEqual(missing, [{
    provider: 'cloudflare', connection: false, scopes: [], features: ['web_analytics']
  }]);

  const cards = serviceBoard({
    snapshot: noAnalytics, liveServices: new Set([FOUNDATION_SERVICE])
  });
  const analytics = cards.find(card => card.id === 'analytics');
  assert.equal(analytics.state, 'needs_plan');
  assert.equal(analytics.action.kind, 'refresh');

  const h = createShellHarness({
    capabilities: ({ snapshot }) => {
      snapshot.providers.cloudflare.features.web_analytics = false;
      return snapshot;
    }
  });
  await seedLiveFoundation(h);
  const board = await h.shell.board();
  const card = /<article class="was-card" id="analytics">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(card, /Needs a provider plan capability/);
  assert.match(card, /must still enable/);
  assert.match(card, /Check again/);
  assert.doesNotMatch(card, /Add this service/);

  const direct = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  assert.equal(direct.status, 200);
  assert.match(direct.title, /Allow Visitor insights/);
  assert.match(direct.body, /belongs to your provider plan/);
  assert.doesNotMatch(direct.body, /Allow in Cloudflare/,
    'there is no allow-click that grants a plan capability');
  assertAudited(h);
});

test('WS6 board names each missing provider permission once, per provider', () => {
  const missing = missingConsentFor('forms', snapshotFor(
    fenceForSite(PRINCIPAL, SITE), formsConsentMissingSession()
  ));
  assert.equal(missing.length, 1);
  assert.equal(missing[0].provider, 'cloudflare');
  assert.deepEqual(missing[0].scopes, ['d1.write', 'workers-scripts.admin']);

  const disconnected = snapshotFor(fenceForSite(PRINCIPAL, SITE), defaultProviderSession());
  disconnected.providers.github.connected = false;
  const connection = missingConsentFor('forms', disconnected);
  assert.equal(connection[0].provider, 'github');
  assert.equal(connection[0].connection, true);
});

test('WS6 board renders the discovered site and available actions', async () => {
  const h = createShellHarness({ providerSession: formsConsentMissingSession() });
  await seedLiveFoundation(h);
  const board = await h.shell.board();
  assert.equal(board.status, 200);
  assert.match(board.body, /willow-studio/);
  assert.match(board.body, /@willow-owner/);
  assert.equal((board.body.match(/<h2\b/g) ?? []).length, 1);
  const formsCard = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.ok(formsCard);
  assert.match(formsCard, /Needs your provider permission/);
  assert.match(formsCard, /d1\.write/);
  assert.match(formsCard, /workers-scripts\.admin/);
  assert.equal((formsCard.match(/d1\.write/g) ?? []).length, 1,
    'one permission is spelled once, not once per catalogue group');
  assertAudited(h);
});

test('WS6 board asks which discovered site only when there is more than one', async () => {
  const sites = [
    SITE,
    { ...SITE, siteId: 'managed_4242_pages-proj-02', repositoryName: 'esp-maple-clinic',
      repositoryId: 919191, pagesProjectName: 'esp-maple-clinic-site' }
  ];
  const h = createShellHarness({ sites });
  const chooser = await h.shell.board();
  assert.match(chooser.body, /Choose one of your websites/);
  assert.match(chooser.body, /willow-studio/);
  assert.match(chooser.body, /maple-clinic/);
  assert.equal((chooser.body.match(/<input\b/g) ?? []).length, 0,
    'choosing a site never asks for typed identity');

  const second = await h.shell.board({ site: 'managed_4242_pages-proj-02' });
  assert.match(second.body, /Site: <strong>maple-clinic<\/strong>/);
  assertAudited(h);
});

// -------------------------------------------------------- normal supported flow

test('WS6 Add → review → approve → run → verified live, with no missing consent', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  const board = await h.shell.board();

  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  assert.equal(add.status, 200);
  assert.match(add.title, /Review: adding Visitor insights/);
  assert.match(add.body, /One approved decision creates exactly this plan/);
  assert.match(add.body, /Visitor insights for your site/);
  assert.match(add.body, /Approve and start/);
  const jobId = jobIdIn(add);
  assert.ok(jobId);

  const manifest = h.shell.jobContext.read(jobId).manifest;
  assert.equal(manifest.service, 'analytics');
  assert.equal(manifest.fence.site.id, SITE_ID);

  const approved = await h.shell.approve({ form: approveForm(h, jobId) });
  assert.equal(approved.status, 200);
  assert.match(approved.title, /Visitor insights activation/);

  const applied = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(applied.status, 200);
  assert.match(applied.title, /Visitor insights is live/);
  assert.match(applied.body, /Verified live from your provider/);
  assert.match(applied.body, /Open your website/);
  assert.match(applied.body, /href="https:\/\/esp-willow-studio-site\.pages\.dev"/);
  assert.match(applied.body, /https:\/\/dash\.cloudflare\.com\/a{32}\/web-analytics/);
  const checkpoint = h.store.readJob(jobId);
  assert.equal(checkpoint.phase, 'live');
  assert.equal(h.screen().title, 'Visitor insights is live');

  assertAudited(h);
  const after = await h.shell.board();
  assert.match(after.body, /id="analytics"[\s\S]*?Included in your accounts · verified/);
});

test('WS6 missing provider consent → allow at provider → re-check → exact review → live', async () => {
  const h = createShellHarness({ providerSession: formsConsentMissingSession() });
  await seedLiveFoundation(h);
  await h.shell.board();

  const consent = await h.shell.add({ form: addForm(h, 'forms', formsAck) });
  assert.equal(consent.status, 200);
  assert.match(consent.title, /Allow Contact forms in your own account/);
  assert.match(consent.body, /must still allow/);
  assert.match(consent.body, /Allow in Cloudflare/);
  assert.match(consent.body, /Nothing is pasted or typed here/);
  assert.match(consent.body, /I allowed it — check again/);
  assert.doesNotMatch(consent.body, /<input[^>]+type="password"/);
  const blockedId = jobIdIn(consent);
  assert.equal(h.store.readJob(blockedId).phase, 'draft');
  assert.equal(h.store.readJob(blockedId).executionId, null,
    'the blocked pre-execution job never received an execution');

  h.grant('cloudflare', ['d1.write', 'workers-scripts.admin']);
  const review = await h.shell.recheck({ form: h.form({ job: blockedId }) });
  assert.equal(review.status, 200);
  assert.match(review.title, /Review: adding Contact forms/);
  const reviewId = jobIdIn(review);
  assert.notEqual(reviewId, blockedId, 'the re-check starts one fresh activation');
  assert.equal(h.store.readJob(blockedId).phase, 'cancelled');

  const approved = await h.shell.approve({ form: approveForm(h, reviewId) });
  assert.equal(approved.status, 200);
  const applied = await h.shell.apply({ form: h.form({ job: reviewId }) });
  assert.equal(applied.status, 200);
  assert.match(applied.title, /Contact forms is live/);
  assert.match(applied.body, /The form database \(customer-owned\)/);
  assert.match(applied.body, /esp-willow-studio-site-forms/);
  assert.match(applied.body, /Open your files on GitHub|Manage the form in Cloudflare/);
  assert.equal(h.store.readJob(reviewId).phase, 'live');
  assertAudited(h);

  const after = await h.shell.board();
  assert.match(after.body, /id="forms"[\s\S]*?Included in your accounts · verified/);
  assert.match(after.body, /id="forms"[\s\S]*?Open &amp; manage/);
});

test('WS6 owner inputs are the closed list; crafted posts cannot smuggle facts', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);

  const missing = await h.shell.add({ form: addForm(h, 'domain') });
  assert.equal(missing.status, 400);
  assert.match(labels(missing.body), /Enter the website address you own/);

  const invalid = await h.shell.add({ form: addForm(h, 'domain', { hostname: 'not a host' }) });
  assert.equal(invalid.status, 400);
  assert.match(labels(invalid.body), /does not look valid/);

  const review = await h.shell.add({ form: addForm(h, 'domain', {
    hostname: 'www.willow-studio.com',
    'ack_dns-tls-completion': 'yes',
    // Every one of these is a known fact or a forbidden shape. All are
    // ignored: the manifest keeps only the closed input list.
    github_login: 'someone-else',
    github_user_id: '999',
    cloudflare_account_id: 'b'.repeat(32),
    repository_name: 'esp-attacker',
    pages_project: 'attacker-project',
    token: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
  }) });
  assert.equal(review.status, 200);
  const jobId = jobIdIn(review);
  const context = h.shell.jobContext.read(jobId);
  assert.equal(context.manifest.fence.site.id, SITE_ID);
  assert.equal(context.manifest.fence.owner.login, BASE_SESSION.github_login);
  assert.equal(context.manifest.fence.account.accountId, BASE_SESSION.cloudflare_account_id);
  assert.doesNotMatch(JSON.stringify(context.manifest), /attacker|someone-else|ghp_/);
  assert.match(JSON.stringify(context.manifest), /www\.willow-studio\.com/);
  assertAudited(h);
});

test('WS6 external setup and the foundation are never forked from the board', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();

  for (const serviceId of [FOUNDATION_SERVICE, ...EXTERNAL_SETUP_SERVICES]) {
    const refused = await h.shell.add({ form: addForm(h, serviceId) });
    assert.equal(refused.status, 400);
    assert.doesNotMatch(refused.body, /Review:/);
  }
  const assistant = await h.shell.add({ form: addForm(h, 'assistant') });
  assert.match(labels(assistant.body), /own setup wizard/);
  assertAudited(h);
});

// ----------------------------------------------------------- idempotency/adversarial

test('WS6 repeated and concurrent Add clicks keep one honest activation', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();

  const first = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const firstId = jobIdIn(first);
  const second = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  assert.equal(second.status, 400);
  assert.match(labels(second.body), /already open/);
  assert.match(second.body, /Continue the open activation/);
  assert.equal(h.store.snapshot().jobs.filter(job => job.service === 'analytics').length, 1);

  const approved = await h.shell.approve({ form: approveForm(h, firstId) });
  assert.equal(approved.status, 200);
  // A double-submitted approval is answered from the checkpoint (WS5's
  // serialized gateway returns the same applied outcome), never a second
  // execution.
  const firstExecution = h.store.readJob(firstId).executionId;
  const again = await h.shell.approve({ form: approveForm(h, firstId) });
  assert.equal(again.status, 200);
  const checkpoint = h.store.readJob(firstId);
  assert.equal(checkpoint.executionId, firstExecution);
  assert.equal(h.store.readJob(firstId).phase, 'queued',
    'the duplicate approval did not rewind or re-authorize the job');
  assertAudited(h);
});

test('WS6 CSRF, unknown services, bad ids and malformed bodies are refused without a crash', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);

  const noCsrf = await h.shell.add({ form: h.form({ site: SITE_ID, service: 'analytics' }) });
  assert.equal(noCsrf.status, 400);

  const wrongCsrf = await h.shell.add({ form: new URLSearchParams({
    csrf: 'not-the-token', site: SITE_ID, service: 'analytics'
  }) });
  assert.equal(wrongCsrf.status, 400);
  assert.match(labels(wrongCsrf.body), /form expired/i);

  const unknownService = await h.shell.add({ form: addForm(h, 'crypto_miner') });
  assert.equal(unknownService.status, 400);
  assert.match(labels(unknownService.body), /not supported here/);

  const malformed = await h.shell.add({ form: null });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.failed, true);

  for (const handler of ['job', 'approve', 'apply', 'verify', 'cancel', 'recheck',
    'reconcile', 'reauthorize', 'rollback', 'rollbackApprove', 'exportData']) {
    const result = await h.shell[handler]({ form: h.form({ job: '../../etc/passwd' }) });
    assert.equal(result.status, 404, handler + ' must refuse a malformed job id');
  }
  assertAudited(h);
});

test('WS6 a job from a site outside the signed-in discovery is not readable', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const jobId = jobIdIn(add);
  const original = h.store.readJob(jobId);

  const foreignId = 'was-foreign-0001';
  h.store.saveJob({ ...original, jobId: foreignId, siteId: 'managed_9999_someone-else' });

  const screen = await h.shell.job({ job: foreignId });
  assert.equal(screen.status, 404);
  assert.match(labels(screen.body), /no longer exists/);

  for (const handler of ['approve', 'apply', 'cancel', 'recheck']) {
    const result = await h.shell[handler]({ form: h.form({ job: foreignId }) });
    assert.equal(result.status, 404, handler + ' must not act on a foreign job');
  }
  assertAudited(h);
});

test('WS6 stale capability evidence is a retry, not a fake consent request', async () => {
  const h = createShellHarness({
    capabilities: ({ snapshot }) => ({ ...snapshot, expiresAt: NOW - 1 })
  });
  await seedLiveFoundation(h);
  const board = await h.shell.board();
  assert.match(board.body, /Availability could not be re-checked/);
  assert.match(board.body, /Could not check availability just now/);
  assert.doesNotMatch(board.body, /id="forms"[\s\S]*?<form action="\/services\/add"/,
    'a stale card does not post an Add that would write blind');

  // A direct Add (an old tab, a replayed form) re-reads and refuses honestly
  // instead of presenting permissions as missing.
  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  assert.equal(add.status, 400);
  const text = labels(add.body);
  assert.match(text, /permissions could not be re-read/i);
  assert.doesNotMatch(text, /must still allow/);
  assertAudited(h);
});

// ------------------------------------------------------------------- recovery

test('WS6 a re-keyed sign-in recovers through re-review, then completes', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const jobId = jobIdIn(add);
  await h.shell.approve({ form: approveForm(h, jobId) });

  h.rekeySession();
  const refused = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(refused.status, 400);
  const text = labels(refused.body);
  assert.match(text, /authorization changed after this approval/);
  assert.doesNotMatch(text, /authorization_epoch_changed: The live tenant fence/,
    'internal fence text is not shown to the owner');
  assert.match(refused.body, /Review the same plan again/);
  assert.equal(h.store.readJob(jobId).phase, 'needs_reauthorization');

  const review = await h.shell.reauthorize({ form: h.form({ job: jobId }) });
  assert.equal(review.status, 200);
  assert.match(review.title, /Review: adding Visitor insights/);

  const approved = await h.shell.approve({ form: approveForm(h, jobId) });
  assert.equal(approved.status, 200);
  const applied = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(applied.status, 200);
  assert.match(applied.title, /Visitor insights is live/);
  assertAudited(h);
});

test('WS6 a failed run is rolled back only after the data gate, and is retryable after', async () => {
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.workers.script.upload': [{ code: 'mock_refused', retryable: false }] }
  });
  const h = createShellHarness({ cloudflare });
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'forms', formsAck) });
  const jobId = jobIdIn(add);
  await h.shell.approve({ form: approveForm(h, jobId) });

  const applied = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(applied.status, 200);
  const failed = h.store.readJob(jobId);
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.nextAction, 'owner_decision');
  assert.match(applied.body, /Stopped at this step/);
  assert.match(applied.body, /Roll back what this run created/);

  const stoppedBoard = await h.shell.board();
  const stoppedCard = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(stoppedBoard.body)?.[0];
  assert.match(stoppedCard, /Activation stopped — your decision/,
    'a failed run is not called "in progress" on the board');
  assert.match(stoppedCard, /Decide what happens next/);

  const review = await h.shell.rollback({ form: h.form({ job: jobId }) });
  assert.equal(review.status, 200);
  assert.match(review.title, /Review: rolling back Contact forms/);
  assert.match(review.body, /would destroy customer data/);
  const rollbackId = jobIdIn(review);

  // A submission that does not name this rollback's exact review is refused
  // before the data gate or any provider write.
  const superseded = await h.shell.rollbackApprove({ form: h.form({ job: rollbackId }) });
  assert.equal(superseded.status, 400);
  assert.match(labels(superseded.body), /replaced by a newer one/);

  // Neither an export nor an acknowledgement: refused.
  const blocked = await h.shell.rollbackApprove({ form: approveForm(h, rollbackId) });
  assert.equal(blocked.status, 400);
  assert.match(labels(blocked.body), /Export it first/);

  const exported = await h.shell.exportData({ form: h.form({ job: rollbackId }) });
  assert.equal(exported.status, 200);
  assert.match(exported.body, /export was recorded/);

  const complete = await h.shell.rollbackApprove({ form: approveForm(h, rollbackId) });
  assert.equal(complete.status, 200);
  assert.match(complete.title, /Rollback complete/);
  assert.match(complete.body, /stayed yours/);
  assertAudited(h);

  const source = h.store.readJob(jobId);
  assert.equal(source.phase, 'failed');
  assert.equal(source.nextAction, 'none');
  assert.equal(source.lastCode, 'rolled_back', 'the failed run is resolved, not rewritten as a success');
  const after = await h.shell.board();
  assert.match(after.body, /id="forms"[\s\S]*?Available to add/);
});

test('WS6 rollback accepts the explicit data-deletion acknowledgement', async () => {
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.workers.script.upload': [{ code: 'mock_refused', retryable: false }] }
  });
  const h = createShellHarness({ cloudflare });
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'forms', formsAck) });
  const jobId = jobIdIn(add);
  await h.shell.approve({ form: approveForm(h, jobId) });
  await h.shell.apply({ form: h.form({ job: jobId }) });
  const review = await h.shell.rollback({ form: h.form({ job: jobId }) });
  const rollbackId = jobIdIn(review);

  const acknowledged = await h.shell.rollbackApprove({
    form: h.form({ job: rollbackId, review: h.reviewId(rollbackId), ack_delete_data: 'yes' })
  });
  assert.equal(acknowledged.status, 200);
  assert.match(acknowledged.title, /Rollback complete/);
  assertAudited(h);
});

test('WS6 an interrupted provider response reconciles, resumes and verifies', async () => {
  // The seeded launch consumes the first two scripted outcomes (its commit
  // apply and the observation of it). The owner's Add is the third and its
  // response is lost before the provider committed; the retry after
  // reconciliation lands normally.
  const github = createMockAdapter('github', {
    outcomes: { 'github.files.commit': ['applied', 'applied', 'unknown', 'applied'] }
  });
  const h = createShellHarness({ github });
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'redirects') });
  const jobId = jobIdIn(add);
  await h.shell.approve({ form: approveForm(h, jobId) });

  const interrupted = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(interrupted.status, 200);
  assert.match(labels(interrupted.body), /provider response was interrupted/);
  assert.match(interrupted.body, /Reconcile from the provider/);
  assert.equal(h.store.readJob(jobId).phase, 'reconciling');

  const reconciled = await h.shell.reconcile({ form: h.form({ job: jobId }) });
  assert.equal(reconciled.status, 200);
  assert.equal(h.store.readJob(jobId).nextAction, 'resume');
  assert.match(reconciled.body, /Resume the run/);

  const resumed = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(resumed.status, 200);
  const done = /is live/.test(resumed.title)
    ? resumed
    : await h.shell.verify({ form: h.form({ job: jobId }) });
  assert.match(done.title, /Same-host redirects is live/);
  assert.equal(h.store.readJob(jobId).phase, 'live');
  assertAudited(h);
});

test('WS6 cancelling an unstarted activation closes it and frees the board', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const jobId = jobIdIn(add);

  const cancelled = await h.shell.cancel({ form: h.form({ job: jobId }) });
  assert.equal(cancelled.status, 200);
  assert.match(cancelled.title, /Activation cancelled/);
  assert.equal(h.store.readJob(jobId).phase, 'cancelled');
  const after = await h.shell.board();
  assert.match(after.body, /id="analytics"[\s\S]*?Available to add/);
  assertAudited(h);
});

test('WS6 a missing connection is a consent step with the hosted connect page', async () => {
  // Removing the connection from the fresh read is what the board reports; it
  // then asks for the existing connect page, never a pasted token.
  const disconnected = createShellHarness({
    capabilities: ({ snapshot }) => {
      snapshot.providers.cloudflare.connected = false;
      snapshot.providers.cloudflare.scopes = [];
      return snapshot;
    }
  });
  await seedLiveFoundation(disconnected);
  const board = await disconnected.shell.board();
  const card = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(card, /Connect your/);
  assert.match(card, /cloudflare/);
  assert.doesNotMatch(board.body, /<input[^>]+type="password"/);
  assertAudited(disconnected);
});

test('WS6 a verified live record opens with actions even without in-process context', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  const board = await h.shell.board();
  const href = /\/services\/job\?job=([^"&]+)/.exec(board.body)?.[1];
  assert.ok(href, 'the live card links the recorded job');

  const live = await h.shell.job({ job: decodeURIComponent(href) });
  assert.equal(live.status, 200);
  assert.match(live.title, /ZIP launch is live/);
  assert.match(live.body, /Open your website/);
  assert.match(live.body, /Open your files on GitHub/);
  assert.match(live.body, /Manage hosting in Cloudflare/);
  assert.match(live.body, /href="https:\/\/github\.com\/willow-owner\/esp-willow-studio"/);
  assertAudited(h);
});

test('WS6 a live service refuses a second Add and points at manage', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();
  const refused = await h.shell.add({ form: addForm(h, FOUNDATION_SERVICE) });
  assert.equal(refused.status, 400);
  assert.match(labels(refused.body), /launch flow/);
});

// ------------------------------------------------------- honest empty/degraded

test('WS6 an owner with no discovered site is shown the launch path, not a retry loop', async () => {
  const h = createShellHarness({ sites: [] });
  const board = await h.shell.board();
  assert.equal(board.status, 200);
  assert.match(board.title, /Your website services/);
  assert.match(labels(board.body), /No website is discovered for @willow-owner yet/);
  assert.match(board.body, /href="\/">Launch your website</);
  assert.doesNotMatch(labels(board.body), /could not be re-read/,
    'a successful empty discovery is not reported as a failed read');
  assertAudited(h);
});

test('WS6 a stale card offers the re-read instead of a blind Add', async () => {
  const h = createShellHarness({
    capabilities: ({ snapshot }) => ({ ...snapshot, expiresAt: NOW - 1 })
  });
  await seedLiveFoundation(h);
  const board = await h.shell.board();
  const forms = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(forms, /Could not check availability just now/);
  assert.match(forms, /Check again/);
  assert.match(forms, /href="\/services\?site=managed_4242_pages-proj-01"/);
  assert.doesNotMatch(forms, /Add this service/);
  assert.doesNotMatch(forms, /<form action="\/services\/add"/);
  assertAudited(h);
});

test('WS6 losing the reviewed context mid-flow is stated, not shown as a dead end', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const jobId = jobIdIn(add);
  assert.match(add.title, /Review: adding Visitor insights/);

  // A restart (or sealed storage that did not survive) drops the reviewed
  // envelopes. The checkpoint is still owned and still awaiting approval.
  h.shell.jobContext.drop(jobId);

  const screen = await h.shell.job({ job: jobId });
  assert.equal(screen.status, 200);
  assert.match(screen.title, /Start Visitor insights again/);
  assert.match(labels(screen.body), /no longer held by this server session/);
  assert.match(labels(screen.body), /Nothing was created in your accounts/);
  assert.doesNotMatch(labels(screen.body), /this screen continues from it/,
    'a screen that cannot continue never claims it does');
  assert.match(screen.body, /Close this activation/);

  // A POST from the stale tab is answered with the same honest state, not a
  // 404 for a record the owner can still see.
  for (const handler of ['approve', 'apply', 'verify', 'reauthorize']) {
    const result = await h.shell[handler]({ form: h.form({ job: jobId }) });
    assert.equal(result.status, 200, handler + ' must explain the lost review');
    assert.match(labels(result.body), /no longer held by this server session/);
  }

  const closed = await h.shell.cancel({ form: h.form({ job: jobId }) });
  assert.match(closed.title, /Activation cancelled/);
  assert.equal(h.store.readJob(jobId).phase, 'cancelled');
  const after = await h.shell.board();
  assert.match(after.body, /id="analytics"[\s\S]*?Available to add/);
  assertAudited(h);
});

test('WS6 losing the reviewed context after a failed run never offers a rollback it cannot do', async () => {
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.workers.script.upload': [{ code: 'mock_refused', retryable: false }] }
  });
  const h = createShellHarness({ cloudflare });
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'forms', formsAck) });
  const jobId = jobIdIn(add);
  await h.shell.approve({ form: approveForm(h, jobId) });
  await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(h.store.readJob(jobId).phase, 'failed');

  h.shell.jobContext.drop(jobId);
  const screen = await h.shell.job({ job: jobId });
  assert.match(screen.title, /Contact forms activation stopped/);
  assert.match(labels(screen.body), /cannot be resumed or rolled back from here/);
  assert.match(labels(screen.body), /Nothing you changed yourself is touched/);
  assert.match(labels(screen.body), /kept for/);
  assert.doesNotMatch(screen.body, /Roll back what this run created/,
    'no button that would fail is offered');
  assert.match(screen.body, /Back to your services/);

  const attempted = await h.shell.rollback({ form: h.form({ job: jobId }) });
  assert.equal(attempted.status, 200);
  assert.match(labels(attempted.body), /cannot be resumed or rolled back from here/);
  assertAudited(h);
});

test('WS6 an owner-decided input survives review, approval and verification', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();

  const review = await h.shell.add({ form: addForm(h, 'domain', {
    hostname: 'www.willow-studio.com',
    'ack_dns-tls-completion': 'yes'
  }) });
  assert.equal(review.status, 200);
  assert.match(review.title, /Review: adding Custom domain attachment/);
  assert.match(review.body, /www\.willow-studio\.com/);
  const jobId = jobIdIn(review);

  await h.shell.approve({ form: approveForm(h, jobId) });
  const applied = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(applied.status, 200);
  assert.match(applied.title, /Custom domain attachment is live/);
  assert.match(labels(applied.body), /Your custom website address — www\.willow-studio\.com/);
  assert.match(applied.body, /Manage hosting in Cloudflare/);
  assert.equal(h.store.readJob(jobId).phase, 'live');
  assertAudited(h);
});

// ------------------------------------- existing launch evidence (no WS4 job)

function launchEvidenceFor({ commitSha = 'ab'.repeat(20), extra = {} } = {}) {
  return {
    status: 'live',
    siteId: SITE_ID,
    githubUserId: BASE_SESSION.github_user_id,
    githubLogin: BASE_SESSION.github_login,
    cloudflareAccountId: BASE_SESSION.cloudflare_account_id,
    repositoryId: SITE.repositoryId,
    pagesProjectId: SITE.pagesProjectId,
    expected_commit_sha: commitSha,
    productionCommitSha: commitSha,
    updated_at: NOW,
    ...extra
  };
}

test('WS6 an existing verified launch supports activation through the shared engine', async () => {
  const h = createShellHarness({ launchEvidence: () => launchEvidenceFor() });
  const board = await h.shell.board();
  assert.equal(board.status, 200);

  const launchCard = /<article class="was-card" id="zip_launch">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(launchCard, /Included in your accounts · verified/);
  assert.match(launchCard, /Open your website/);
  assert.match(launchCard, /href="https:\/\/esp-willow-studio-site\.pages\.dev"/);
  assert.doesNotMatch(launchCard, /Launch your website first/);

  const formsCard = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(formsCard, /Available to add/);
  assert.match(formsCard, /<form action="\/services\/add"/);

  const review = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  assert.equal(review.title, 'Review: adding Visitor insights');
  const jobId = jobIdIn(review);
  const approved = await h.shell.approve({ form: approveForm(h, jobId) });
  assert.equal(approved.title, 'Visitor insights activation');
  const applied = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(applied.title, 'Visitor insights is live');
  assert.match(applied.body, /Open your website/);
  assert.equal(h.store.readJob(jobId).phase, 'live');
  assert.ok(h.store.snapshot().jobs.every(job => job.service !== FOUNDATION_SERVICE));
  assertAudited(h);
});

test('WS6 launch drift after approval stops the shared engine before provider writes', async () => {
  const sites = [{ ...SITE, productionCommitSha: 'ab'.repeat(20) }];
  const h = createShellHarness({ sites, launchEvidence: () => launchEvidenceFor() });
  const review = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const jobId = jobIdIn(review);
  await h.shell.approve({ form: approveForm(h, jobId) });

  sites[0] = { ...sites[0], productionCommitSha: 'cd'.repeat(20) };
  await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(h.store.readJob(jobId).lastCode, 'service_dependency_missing');
  assert.equal(h.cloudflare.calls.length, 0);
  const board = await h.shell.board();
  assert.doesNotMatch(board.body, /Open your website/);
  assertAudited(h);
});

test('WS6 launch evidence from another owner, account, site or commit is ignored', async () => {
  const scopes = [
    { cloudflareAccountId: 'b'.repeat(32) },
    { githubUserId: 9999 },
    { githubLogin: 'someone-else' },
    { siteId: 'managed_9999_other' },
    { expected_commit_sha: 'not-a-sha' },
    { expected_commit_sha: 'ab'.repeat(20), productionCommitSha: 'cd'.repeat(20) }
  ];
  for (const extra of scopes) {
    const h = createShellHarness({ launchEvidence: () => launchEvidenceFor({ extra }) });
    const board = await h.shell.board();
    const launchCard = /<article class="was-card" id="zip_launch">[\s\S]*?<\/article>/.exec(board.body)?.[0];
    assert.match(launchCard, /Created during website launch/, JSON.stringify(extra));
    assert.doesNotMatch(launchCard, /Open your website/, JSON.stringify(extra));
    const formsCard = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
    assert.match(formsCard, /Needs your live website first/, JSON.stringify(extra));
    assertAudited(h);
  }

  const fence = fenceForSite(PRINCIPAL, SITE);
  assert.equal(verifiedLaunchEvidence({
    evidence: { ...launchEvidenceFor(), verifiedAt: NOW + 10_000 }, fence, site: SITE, now: NOW
  }), null, 'future-dated evidence is not a verified launch');
  assert.ok(verifiedLaunchEvidence({
    evidence: launchEvidenceFor(), fence, site: SITE, now: NOW + 1
  }));
});

test('WS6 launch evidence requires an independent pin and matching discovered identity', () => {
  const commitSha = 'ab'.repeat(20);
  const deployment = {
    state: 'verified_deployment', productionCommitSha: commitSha,
    lastVerified: { commitSha, verifiedAt: NOW }
  };
  const fence = fenceForSite(PRINCIPAL, SITE);
  const check = (evidence, site = SITE) => verifiedLaunchEvidence({ evidence, fence, site, now: NOW });
  const summary = launchEvidenceFor({ extra: {
    status: undefined, expected_commit_sha: undefined, deployment
  } });
  assert.equal(check(summary)?.commitSha, commitSha);
  assert.equal(check({ ...summary, deployment: { ...deployment, lastVerified: null } }), null);
  assert.equal(check(launchEvidenceFor(), { ...SITE, productionCommitSha: 'cd'.repeat(20) }), null);
  assert.equal(check(summary, { ...SITE, deployment: {
    ...deployment, productionCommitSha: 'cd'.repeat(20)
  } }), null);
  assert.equal(check({ ...summary, expected_commit_sha: 'cd'.repeat(20) }), null);

  const legacyRow = launchEvidenceFor({ extra: { siteId: undefined, pagesProjectId: undefined } });
  assert.equal(check(legacyRow)?.commitSha, commitSha);
  assert.equal(check(legacyRow, { ...SITE, repositoryId: undefined }), null);
});

test('WS6 a checkpoint from the same site under another fence is not shown or actionable', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  const own = h.store.readJob('was-seed-zip');
  assert.equal(own.phase, 'live');

  // Same site id, same service, different owner/account fence digest.
  h.store.saveJob({ ...own, fenceDigest: 'f'.repeat(64) });

  const board = await h.shell.board();
  const launchCard = /<article class="was-card" id="zip_launch">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(launchCard, /Created during website launch/);
  const formsCard = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(formsCard, /Needs your live website first/);

  const screen = await h.shell.job({ job: 'was-seed-zip' });
  assert.equal(screen.status, 404);
  const approve = await h.shell.approve({
    form: h.form({ job: 'was-seed-zip', review: 'a'.repeat(32) })
  });
  assert.equal(approve.status, 404);
  assertAudited(h);
});

test('WS6 availability older than the preflight maximum age is a recheck, not Ready', async () => {
  const h = createShellHarness({
    capabilities: ({ snapshot }) => ({ ...snapshot, observedAt: NOW - 901 })
  });
  await seedLiveFoundation(h);
  const board = await h.shell.board();
  const card = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(card, /Could not check availability just now/);
  assert.match(card, /Check again/);
  assert.doesNotMatch(card, /Available to add/);
  assert.doesNotMatch(card, /Needs your provider permission/);

  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  assert.equal(add.status, 400);
  assert.match(labels(add.body), /permissions could not be re-read/i);
  assertAudited(h);
});

test('WS6 unknown or inherited service ids are a controlled refusal with stale evidence too', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  for (const serviceId of ['constructor', 'toString', 'hasOwnProperty', 'crypto_miner']) {
    const refused = await h.shell.add({ form: addForm(h, serviceId) });
    assert.equal(refused.status, 400, serviceId);
    assert.match(labels(refused.body), /not supported here/, serviceId);
  }

  // The stale branch renders a refusal that looks the service up; an unknown
  // id must still be a 400, not a crash while rendering.
  const stale = createShellHarness({
    capabilities: ({ snapshot }) => ({ ...snapshot, observedAt: NOW - 901 })
  });
  await seedLiveFoundation(stale);
  for (const serviceId of ['constructor', 'crypto_miner']) {
    const refused = await stale.shell.add({ form: addForm(stale, serviceId) });
    assert.equal(refused.status, 400, serviceId);
    assert.match(labels(refused.body), /not supported here/, serviceId);
  }
  assertAudited(h);
  assertAudited(stale);
});

test('WS6 a historical live record shows its persisted verification time, not the render clock', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  const persisted = h.store.readJob('was-seed-zip').updatedAt;
  h.advance(180);

  const screen = await h.shell.job({ job: 'was-seed-zip' });
  assert.equal(screen.status, 200);
  assert.match(labels(screen.body), /Recorded as verified live from your provider/);
  const iso = value => new Date(value * 1000).toISOString().slice(0, 16).replace('T', ' ');
  assert.match(screen.body, new RegExp(iso(persisted)));
  assert.doesNotMatch(screen.body, new RegExp(iso(persisted + 180)),
    'rendering later must not claim a fresh provider verification');
  assertAudited(h);
});

test('WS6 an approval from a superseded review cannot authorize the newer one', async () => {
  const h = createShellHarness();
  await seedLiveFoundation(h);
  await h.shell.board();
  const add = await h.shell.add({ form: addForm(h, 'analytics', analyticsAck) });
  const jobId = jobIdIn(add);
  const staleReview = h.reviewId(jobId);

  const rereeview = await h.shell.reauthorize({ form: h.form({ job: jobId }) });
  assert.equal(rereeview.status, 200);
  assert.match(rereeview.title, /Review: adding Visitor insights/);
  const currentReview = h.reviewId(jobId);
  assert.notEqual(currentReview, staleReview, 'the re-review replaced the approval');

  const stale = await h.shell.approve({
    form: h.form({ job: jobId, review: staleReview })
  });
  assert.equal(stale.status, 200);
  assert.match(labels(stale.body), /replaced after you opened it/);
  assert.equal(h.store.readJob(jobId).executionId, null,
    'the superseded review authorized nothing');

  const earlyApply = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(earlyApply.status, 400,
    'the replaced decision cannot be run before the current review is approved');
  assert.equal(h.store.readJob(jobId).executionId, null);

  const missing = await h.shell.approve({ form: h.form({ job: jobId }) });
  assert.equal(missing.status, 200);
  assert.equal(h.store.readJob(jobId).executionId, null);

  const current = await h.shell.approve({
    form: h.form({ job: jobId, review: currentReview })
  });
  assert.equal(current.status, 200);
  assert.equal(current.title, 'Visitor insights activation');
  assert.ok(h.store.readJob(jobId).executionId);
  assertAudited(h);
});

// ------------------------------------------- reuse of verified site domains

test('WS6 email forwarding reuses the one verified address and asks only for the inbox', async () => {
  const h = createShellHarness({ siteDomains: () => ['www.willow-studio.com'] });
  await seedLiveFoundation(h);
  await seedLiveService(h, 'domain', {
    jobId: 'was-seed-domain',
    params: { pages_domain: { hostname: 'www.willow-studio.com' } }
  });
  const board = await h.shell.board();
  const card = /<article class="was-card" id="email_routing">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(card, /Using the address already verified on this site/);
  assert.match(card, /www\.willow-studio\.com/);
  assert.doesNotMatch(card, /The website address receiving email/,
    'the verified hostname is not asked for again');
  assert.match(card, /Your existing inbox/);

  const review = await h.shell.add({ form: addForm(h, 'email_routing', {
    destination: 'owner@example.com',
    'ack_cloudflare-email-routing-enablement': 'yes'
  }) });
  assert.equal(review.status, 200);
  assert.match(review.title, /Review: adding Email forwarding/);
  const jobId = jobIdIn(review);
  const context = h.shell.jobContext.read(jobId);
  const rule = context.manifest.resources.find(resource => resource.key === 'email_rule');
  assert.equal(rule.params.hostname, 'www.willow-studio.com');
  assert.equal(rule.params.destination, 'owner@example.com');

  await h.shell.approve({ form: approveForm(h, jobId) });
  const applied = await h.shell.apply({ form: h.form({ job: jobId }) });
  assert.equal(applied.status, 200);
  assert.match(applied.title, /Email forwarding is live/);
  assert.match(applied.body, /Manage email routing in Cloudflare/);
  assertAudited(h);
});

test('WS6 email forwarding carries the selected verified address through provider consent', async () => {
  const providerSession = defaultProviderSession();
  const scope = 'email-routing-rule.write';
  const h = createShellHarness({
    providerSession,
    siteDomains: () => ['www.willow-studio.com', 'shop.willow-studio.com']
  });
  await seedLiveFoundation(h);
  await seedLiveService(h, 'domain', {
    jobId: 'was-seed-domain',
    params: { pages_domain: { hostname: 'www.willow-studio.com' } }
  });
  providerSession.scopes.cloudflare = providerSession.scopes.cloudflare.filter(value => value !== scope);
  const board = await h.shell.board();
  const card = /<article class="was-card" id="email_routing">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(card, /Needs your provider permission/);
  assert.match(card, /<select[^>]+name="hostname"/);
  assert.match(card, /www\.willow-studio\.com/);
  assert.match(card, /shop\.willow-studio\.com/);

  const crafted = await h.shell.add({ form: addForm(h, 'email_routing', {
    hostname: 'attacker.example.com',
    destination: 'owner@example.com',
    'ack_cloudflare-email-routing-enablement': 'yes'
  }) });
  assert.equal(crafted.status, 400);
  assert.match(labels(crafted.body), /not verified on this site/);

  const consent = await h.shell.add({ form: addForm(h, 'email_routing', {
    hostname: 'shop.willow-studio.com',
    destination: 'owner@example.com',
    'ack_cloudflare-email-routing-enablement': 'yes'
  }) });
  assert.equal(consent.title, 'Allow Email forwarding in your own account');
  h.grant('cloudflare', [scope]);
  const review = await h.shell.recheck({ form: h.form({ job: jobIdIn(consent) }) });
  assert.equal(review.title, 'Review: adding Email forwarding');
  const jobId = jobIdIn(review);
  const rule = h.shell.jobContext.read(jobId).manifest.resources
    .find(resource => resource.key === 'email_rule');
  assert.equal(rule.params.hostname, 'shop.willow-studio.com');
  assert.equal(rule.params.destination, 'owner@example.com');
  assert.equal(verifiedHostnames([
    'www.willow-studio.com', 'WWW.Willow-Studio.com', 'not a host',
    { hostname: 'shop.willow-studio.com', verified: false }, 42
  ]).join(','), 'www.willow-studio.com');
  assertAudited(h);
});

test('WS6 email forwarding without a verified address points at the domain, never at a typed host', async () => {
  const h = createShellHarness({ siteDomains: () => [] });
  await seedLiveFoundation(h);
  await seedLiveService(h, 'domain', {
    jobId: 'was-seed-domain',
    params: { pages_domain: { hostname: 'www.willow-studio.com' } }
  });
  const board = await h.shell.board();
  const card = /<article class="was-card" id="email_routing">[\s\S]*?<\/article>/.exec(board.body)?.[0];
  assert.match(card, /Needs a verified domain/);
  assert.doesNotMatch(card, /Available to add/);
  assert.match(card, /Add a custom domain to this site first/);
  assert.doesNotMatch(card, /<form action="\/services\/add"/);
  assert.doesNotMatch(card, /name="hostname"/);

  const refused = await h.shell.add({ form: addForm(h, 'email_routing', {
    destination: 'owner@example.com',
    'ack_cloudflare-email-routing-enablement': 'yes'
  }) });
  assert.equal(refused.status, 400);
  assert.match(labels(refused.body), /Add a custom domain to this site first/);
  assertAudited(h);
});

// -------------------------------------------------------------- audit itself

test('WS6 honesty audit rejects the shapes the flow promises never to show', () => {
  const cases = [
    ['terminal_command', '<h2>x</h2><p>Run npx wrangler deploy now</p>'],
    ['terminal_command', '<h2>x</h2><p>export CLOUDFLARE_API_TOKEN=abc</p>'],
    ['credential_material', '<h2>x</h2><p>ghp_abcdefghijklmnopqrstuvwxyz0123456789</p>'],
    ['credential_material', '<h2>x</h2><label>Password <input type="password" name="pw"></label>'],
    ['secret_label', '<h2>x</h2><p>Copy the token into the box</p>'],
    ['raw_identifier', '<h2>x</h2><p>Account ' + 'a'.repeat(32) + '</p>'],
    ['account_reentry', '<h2>x</h2><p><input name="github_login"></p>'],
    ['unlabelled_control', '<h2>x</h2><p><input type="text" name="destination"></p>'],
    ['heading_structure', '<h2>a</h2><h2>b</h2>'],
    ['duplicate_id', '<h2>x</h2><input type="hidden" id="a"><input type="hidden" id="a">']
  ];
  for (const [rule, html] of cases) {
    const { violations } = auditScreen(html);
    assert.ok(violations.some(item => item.rule === rule),
      rule + ' not detected in ' + html);
  }

  const clean = auditScreen(
    '<h2>Your website services</h2><p>Site: willow-studio</p>' +
    '<label for="d">Your inbox<input id="d" name="destination" type="email"></label>' +
    '<button type="submit">Add Contact forms</button>'
  );
  assert.deepEqual(clean.violations, []);
});

test('WS6 every service in the board has a catalogue descriptor', () => {
  for (const card of serviceBoard({ snapshot: null })) {
    assert.equal(getService(card.id).label, card.label);
  }
});

// `verifiedActions` is exported for the wiring stream; keep its deterministic
// link derivation covered directly as well as through the live screen.
test('WS6 verified actions are derived from observed resources and the fence', () => {
  const fence = fenceForSite(PRINCIPAL, SITE);
  const forms = verifiedActions({
    serviceId: 'forms', fence,
    observedResourceKeys: ['database', 'worker'], foundationLive: true
  });
  assert.equal(forms.open.href, 'https://esp-willow-studio-site.pages.dev');
  assert.ok(forms.manage.some(entry => entry.href.includes('/workers-and-pages')));

  const nothing = verifiedActions({
    serviceId: 'forms', fence, observedResourceKeys: [], foundationLive: false
  });
  assert.equal(nothing.open, null);
  assert.deepEqual(nothing.manage, []);
});
