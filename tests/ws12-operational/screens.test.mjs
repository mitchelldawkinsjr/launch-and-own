// WS12 rendered-body tests.
//
// The inventory and detail bodies are server-rendered strings: this file proves
// they keep the three evidence facts separate, render honest unavailable copy,
// carry the owner's links and limits, and escape every value that came from a
// record. The page frame, routes and session stay with the wiring stream.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INVENTORY_CSS,
  STATUS_DETAILS,
  detailBody,
  formatInventory,
  formatServiceRecord,
  inventoryBody,
  servicePaths
} from '../../onboarding/ws12-operational/index.mjs';
import {
  APPROVAL_IDS,
  FENCE,
  LAUNCH_EVIDENCE,
  LAUNCH_SITE,
  PROVIDER_CONNECTIONS,
  makeManifest,
  makeSnapshot,
  provisionZipLaunch,
  ws12Harness
} from './support.mjs';

const PATHS = Object.freeze({
  inventory: '/services/inventory',
  service: serviceId => '/services/inventory/' + encodeURIComponent(serviceId),
  job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
  board: '/services'
});

const CONTROLLER = Object.freeze({
  beginUpdate: async () => ({}),
  beginUninstall: async () => ({}),
  revokeAccess: async () => ({})
});

async function liveHarness() {
  const h = ws12Harness();
  await provisionZipLaunch(h.lifecycle);
  return h;
}

/** A real run that applied every write but has not been read back yet. */
async function pendingHarness() {
  const h = ws12Harness();
  const manifest = makeManifest('analytics');
  const jobId = 'ws12-screen-pending';
  const begun = await h.lifecycle.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'ws12-screen-pending-1'
  });
  const consent = await h.lifecycle.consentFor(manifest);
  const review = await h.lifecycle.manager.reviewJob({
    jobId, manifest, preflight: begun.report, approvalId: APPROVAL_IDS.alt, consent
  });
  const authorized = await h.lifecycle.manager.authorizeJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest, consent, expected: h.expected()
  });
  await h.lifecycle.manager.runJob({
    jobId, manifest, preflight: begun.report,
    approval: review.result.approvalRequest,
    execution: authorized.result.execution, expected: h.expected()
  });
  return h;
}

test('the inventory body lists one card per installed service with three separate level rows', async () => {
  const h = await liveHarness();
  const inventory = h.inventory.list({ fence: FENCE });
  const html = inventoryBody({ inventory, paths: PATHS, csrf: 'csrf-1' });

  assert.equal((html.match(/class="inv-card"/g) ?? []).length, 1);
  assert.match(html, /<h2 class="inv-head">Your installed services<\/h2>/);
  for (const label of ['Provisioned', 'Connected', 'Live verified']) {
    assert.ok(html.includes('<span class="inv-level-name">' + label + '</span>'), label);
  }
  assert.ok(html.includes('These are separate facts, not one badge'));
  assert.ok(html.includes('Installed · live verified'));
  assert.equal(INVENTORY_CSS.includes('.inv-levels'), true);
});

test('an unverified service is rendered as not live, with the reason and no live claim', async () => {
  const h = await pendingHarness();
  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  assert.equal(record.status, 'provisioned');

  const html = detailBody({ record, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(html.includes('Provisioned · not yet live verified'));
  assert.ok(html.includes('Do not treat it as live yet'));
  assert.ok(html.includes(STATUS_DETAILS.provisioned));
  assert.ok(!/class="inv-pill is-live_verified"/.test(html.slice(
    html.indexOf('inv-pill is-'), html.indexOf('inv-pill is-') + 60)));
  // The level row says "No" for live verification, never a green yes.
  assert.ok(html.includes('<span class="inv-level-name">Live verified</span>' +
    '<span class="inv-level-value">No'));
  assert.ok(html.includes('is-no'));
});

test('an available action renders a posting form; a missing session renders sign-in copy', async () => {
  const h = await liveHarness();
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  const withController = await h.inventory.actionsFor(record);
  assert.equal(withController.update.code, 'update_path_not_wired');

  // The screens read the record's own action descriptors, so bind a record the
  // fully wired paths produced.
  const wired = {
    ...record,
    actions: servicePaths({
      record, controller: CONTROLLER, paths: PATHS,
      providerConnections: PROVIDER_CONNECTIONS
    })
  };
  const html = detailBody({ record: wired, paths: PATHS, csrf: 'csrf-9' });
  assert.ok(html.includes('<form method="post" action="/services/update">'));
  assert.ok(html.includes('<input type="hidden" name="csrf" value="csrf-9">'));
  assert.ok(html.includes('<input type="hidden" name="service" value="zip_launch">'));
  assert.ok(html.includes('<input type="hidden" name="job" value="ws12-zip-launch">'));
  assert.ok(html.includes('<form method="post" action="/services/uninstall">'));
  assert.ok(html.includes('<form method="post" action="/services/revoke-access">'));

  const anonymous = detailBody({ record: wired, paths: PATHS });
  assert.ok(anonymous.includes('Sign in again to review an update.'));
  assert.ok(!anonymous.includes('<form method="post" action="/services/update">'));
});

test('an unavailable action renders its code and reason instead of a disabled dead end', async () => {
  const h = await pendingHarness();
  const record = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  const html = detailBody({ record, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(html.includes('is unavailable.'));
  assert.ok(html.includes('<code>verify_current_run_first</code>'));
  assert.ok(!html.includes('<form method="post" action="/services/update">'));
});

test('the inventory body carries the verified open and manage links', async () => {
  const h = await liveHarness();
  const inventory = h.inventory.list({ fence: FENCE });
  const html = inventoryBody({ inventory, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(html.includes('href="https://esp-willow-studio-site.pages.dev" rel="noopener"'));
  assert.ok(html.includes('Manage hosting in Cloudflare'));
  assert.ok(html.includes('/pages/view/esp-willow-studio-site'));
  assert.ok(html.includes('href="/services/job?job=ws12-zip-launch"'));
  assert.ok(html.includes('href="/services/inventory/zip_launch"'));
  assert.ok(html.includes('Published provider limits only; this inventory holds no measured usage.'));
});

test('the detail body shows resources, history, limits and the limits of the live claim', async () => {
  const h = await liveHarness();
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  const html = detailBody({ record, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(html.includes('What we recorded'));
  assert.ok(html.includes('Your website hosting'));
  assert.ok(html.includes('Attempt history'));
  assert.ok(html.includes('Limits and cost'));
  assert.ok(html.includes('files: 128'));
  assert.ok(html.includes('This inventory holds no measured usage'));
  assert.ok(html.includes('What live verified does not mean'));
  const card = inventoryBody({ inventory: h.inventory.list({ fence: FENCE }), paths: PATHS, csrf: 'c' });
  assert.ok(card.includes('files=128'));
});

test('a launch-only foundation is rendered without inventing per-resource detail', async () => {
  const h = ws12Harness();
  const record = h.inventory.list({
    fence: FENCE, launchEvidence: LAUNCH_EVIDENCE, site: LAUNCH_SITE
  }).records[0];
  const html = detailBody({ record, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(html.includes('Verified launch record from the existing launch flow'));
  assert.ok(html.includes('Not recorded by the launch flow'));
  assert.ok(html.includes('Not recorded'));
  assert.ok(html.includes('no_lifecycle_job'));
  assert.ok(html.includes('href="https://esp-willow-studio-site.pages.dev"'));
});

test('a removed service is rendered honestly when it is asked for', async () => {
  const h = await liveHarness();
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  const removed = { ...record, status: 'removed', statusLabel: 'Removed', links: { open: null, manage: [] } };
  const html = detailBody({ record: removed, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(html.includes('Removed'));
  assert.ok(html.includes(STATUS_DETAILS.removed));
  assert.ok(html.includes('is unavailable.'));
  assert.ok(!html.includes('href="https://esp-willow-studio-site.pages.dev"'));
  assert.ok(!html.includes('Manage hosting in Cloudflare'));
  assert.ok(html.includes('Service details'));
});

test('every owner-facing value is escaped in both bodies and in the plain-text view', async () => {
  const h = await liveHarness();
  const record = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  const hostile = {
    ...record,
    label: '<img src=x onerror="alert(1)">',
    summary: '<script>alert(2)</script>',
    siteId: '" onmouseover="alert(3)'
  };
  const html = detailBody({ record: hostile, paths: PATHS, csrf: '"><script>' });
  assert.ok(html.includes('&lt;img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(2)&lt;/script&gt;'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>alert(2)</script>'));
  assert.ok(!html.includes('value="">'));

  const inventory = { records: [hostile], siteId: hostile.siteId, generatedAt: record.generatedAt, ignoredJobs: 0 };
  const list = inventoryBody({ inventory, paths: PATHS, csrf: 'csrf-1' });
  assert.ok(!list.includes('<img src=x'));
  assert.ok(list.includes('&lt;img src=x'));

  // The plain-text view is terminal text, so it carries the record's literal
  // words and never renders HTML: a real inventory contains no markup at all.
  const text = formatInventory(h.inventory.list({ fence: FENCE }));
  assert.ok(!/<[a-z][^>]*>/i.test(text));
  assert.ok(text.includes('Installed services — site'));
  assert.ok(formatServiceRecord(record).includes('Live verified: Yes'));
  assert.equal(formatServiceRecord(null), 'No installed service.');
  assert.equal(formatInventory(null), 'Service inventory unavailable.');
});
