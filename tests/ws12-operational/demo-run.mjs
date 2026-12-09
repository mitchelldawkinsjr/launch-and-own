// WS12 operational UX — runnable end-to-end demonstration.
//
// Run: node tests/ws12-operational/demo-run.mjs
//
// Shows the whole operational surface against the shared WS5 lifecycle harness
// (in-memory store, truthful mock providers, no network, no credential):
//
//   - the installed-service inventory for one site, with provisioned,
//     connected and live verified kept as three separate facts;
//   - the verified open/manage links and the published-only limits;
//   - an applied-but-unverified service that is never shown as live;
//   - the staged update and staged uninstall reviews (nothing written or
//     deleted before the owner decides) and the finished removal;
//   - provider revocation that reports a summary and deletes nothing;
//   - the rendered inventory/detail HTML bodies, including escaping.
//
// Every check exits non-zero on the first dishonest outcome.

import {
  createOperationalActions,
  createOperationalInventory,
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
  LAUNCH_HREF,
  LAUNCH_SITE,
  checksFor,
  createUpdateController,
  makeSnapshot,
  providerWrites,
  provisionFixture,
  provisionZipLaunch,
  updateManifestFor,
  ws12Harness
} from './support.mjs';

const record = { passed: 0, failed: 0 };
const phase = label => console.log('\n== ' + label);

function check(label, condition, detail = '') {
  if (condition) {
    record.passed += 1;
    console.log('  PASS  ' + label + (detail ? '  [' + detail + ']' : ''));
    return true;
  }
  record.failed += 1;
  console.log('  FAIL  ' + label + (detail ? '  [' + detail + ']' : ''));
  throw new Error('demonstration check failed: ' + label);
}

const indent = (text, pad = '        ') => text.split('\n').map(line => pad + line).join('\n');

// ---------------------------------------------------------------- inventory
phase('one site has one installed-service inventory built from real lifecycle runs');
const h = ws12Harness();
const zip = await provisionZipLaunch(h.lifecycle);
const analytics = await provisionFixture(h, {
  jobId: 'ws12-demo-analytics',
  clickKey: 'ws12-demo-click-analytics-1',
  approvalId: 'ab'.repeat(16)
});
const inventory = h.inventory.list({ fence: FENCE });
{
  console.log(indent(formatInventory(inventory)));
  check('the foundation and the added service are both listed',
    inventory.records.map(entry => entry.service).join(',') === 'analytics,zip_launch',
    inventory.records.length + ' records');
  const zipRecord = inventory.records.find(entry => entry.service === 'zip_launch');
  check('created resources are provisioned, the edited file is connected, and the read-back is live verified',
    zipRecord.levels.provisioned.state === 'yes' &&
    zipRecord.levels.provisioned.resources.join(',') === 'analytics_site,pages_project,repository' &&
    zipRecord.levels.connected.resources.join(',') === 'files' &&
    zipRecord.levels.live_verified.state === 'yes',
    'three separate facts');
  const analyticsRecord = inventory.records.find(entry => entry.service === 'analytics');
  check('a created service can be provisioned and live verified with no connection fact',
    analyticsRecord.levels.provisioned.state === 'yes' &&
    analyticsRecord.levels.connected.state === 'no' &&
    analyticsRecord.levels.live_verified.state === 'yes');
  check('the platform release status is reported next to the installed facts, never blended',
    zipRecord.status === 'live_verified' && zipRecord.releaseAvailability === 'not_available',
    zipRecord.status + ' / release ' + zipRecord.releaseAvailability);
}

// ------------------------------------------------------- open/manage + limits
phase('open and manage links come from the verified action table, never invented');
{
  const zipRecord = inventory.records.find(entry => entry.service === 'zip_launch');
  console.log('        open    ' + zipRecord.links.open.label + ' — ' + zipRecord.links.open.href);
  for (const link of zipRecord.links.manage) {
    console.log('        manage  ' + link.label + ' — ' + link.href);
  }
  check('the verified site address is the open link',
    zipRecord.links.open.href === 'https://esp-willow-studio-site.pages.dev');
  check('the Cloudflare Pages and GitHub manage links point at the owner\'s own accounts',
    zipRecord.links.manage.some(link => link.href.includes('/pages/view/esp-willow-studio-site')) &&
    zipRecord.links.manage.some(link => link.href === 'https://github.com/willow-owner/esp-willow-studio'));
  check('limits are the reviewed published policy and never a measured usage',
    zipRecord.limits.review === 'not_required' &&
    zipRecord.limits.usage === null &&
    zipRecord.limits.limits.files === 128,
    'files limit ' + zipRecord.limits.limits.files + ', usage ' + zipRecord.limits.usage);
}

// -------------------------------------------------------- applied, not live
phase('an applied run waiting for the provider read-back is never live verified');
const pending = ws12Harness();
{
  const manifest = (await import('./support.mjs')).makeManifest('analytics');
  const jobId = 'ws12-demo-pending';
  const begun = await pending.lifecycle.manager.beginActivation({
    jobId, manifest, snapshot: makeSnapshot(), clickKey: 'ws12-demo-click-pending-1'
  });
  const consent = await pending.lifecycle.consentFor(manifest);
  const reviewed = await pending.lifecycle.manager.reviewJob({
    jobId, manifest, preflight: begun.report, approvalId: APPROVAL_IDS.alt, consent
  });
  const authorized = await pending.lifecycle.manager.authorizeJob({
    jobId, manifest, preflight: begun.report,
    approval: reviewed.result.approvalRequest, consent, expected: pending.expected()
  });
  await pending.lifecycle.manager.runJob({
    jobId, manifest, preflight: begun.report,
    approval: reviewed.result.approvalRequest,
    execution: authorized.result.execution, expected: pending.expected()
  });
  const pendingRecord = pending.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  console.log(indent(formatServiceRecord(pendingRecord)));
  check('the record reads provisioned, not live verified',
    pendingRecord.status === 'provisioned' &&
    pendingRecord.levels.live_verified.state === 'no' &&
    pendingRecord.evidence.verification === 'pending');
  check('no open link is offered before the provider read-back',
    pendingRecord.links.open === null && pendingRecord.pendingVerification === true);
  check('update and removal are refused until the run is verified',
    pendingRecord.actions.update.code === 'verify_current_run_first' &&
    pendingRecord.actions.uninstall.code === 'verify_current_run_first');
}

// ------------------------------------------------------------ update staging
phase('the update path stages a reviewed change and writes nothing');
{
  Object.assign(h.controller, createUpdateController(h.lifecycle));
  const zipRecord = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  console.log('        update action: ' + zipRecord.actions.update.label + ' — available ' +
    zipRecord.actions.update.available);
  const before = providerWrites(h.lifecycle).length;
  const staged = await h.actions.beginUpdate({
    record: zipRecord,
    input: {
      manifest: updateManifestFor(zip.manifest, zip.authorization),
      snapshot: makeSnapshot(),
      baseManifest: zip.manifest,
      baseApproval: zip.authorization,
      currentManifest: zip.manifest,
      jobId: 'ws12-demo-update',
      clickKey: 'ws12-demo-click-update-1',
      approvalId: APPROVAL_IDS.updateAlt
    }
  });
  console.log('        staged ' + staged.kind + ' / job ' + staged.jobId +
    ' / next action ' + staged.checkpoint.nextAction);
  check('the update stops at an approval request the owner still has to decide',
    staged.checkpoint.nextAction === 'await_approval' &&
    staged.checkpoint.executionId === null &&
    staged.requiresOwnerDecision === true && staged.wroteNothing === true);
  check('the drift gate read the provider but wrote nothing',
    providerWrites(h.lifecycle).length === before,
    [...staged.updateTouches].join(',') + ' touched, 0 writes');
  const busy = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  check('a second change cannot stack on an open review',
    busy.actions.update.code === 'service_busy' &&
    busy.actions.continue.label === 'Continue this change',
    busy.attention.code);
}

// --------------------------------------------------------- uninstall staging
phase('the uninstall path stages a reviewed removal, then deletes only after the decision');
{
  const analyticsRecord = h.inventory.detail({ serviceId: 'analytics', fence: FENCE });
  const before = providerWrites(h.lifecycle).length;
  const staged = await h.actions.beginUninstall({
    record: analyticsRecord,
    input: {
      jobId: 'ws12-demo-uninstall',
      clickKey: 'ws12-demo-click-uninstall-1',
      site: h.site,
      baseManifest: analytics.started.manifest,
      baseApproval: analytics.reviewed.approvalRequest,
      snapshot: h.snapshot,
      checks: checksFor()
    }
  });
  console.log('        staged ' + staged.kind + ' / next action ' + staged.checkpoint.nextAction +
    ' / destructive ' + staged.destructive);
  check('the removal stops at its review with nothing deleted',
    staged.checkpoint.nextAction === 'await_approval' && staged.wroteNothing === true &&
    providerWrites(h.lifecycle).length === before);

  const { completeStagedUninstall } = await import('./support.mjs');
  const completed = await completeStagedUninstall(h, staged, {
    baseManifest: analytics.started.manifest,
    baseApproval: analytics.reviewed.approvalRequest
  });
  check('the decided removal deletes through the same shared lifecycle',
    completed.ran.checkpoint.phase === 'uninstalled',
    providerWrites(h.lifecycle).length + ' total provider writes');

  const active = h.inventory.list({ fence: FENCE });
  check('a removed service leaves the active inventory',
    active.records.every(entry => entry.service !== 'analytics'));
  const removed = h.inventory.list({ fence: FENCE, includeRemoved: true })
    .records.find(entry => entry.service === 'analytics');
  console.log('        removed ' + removed.statusLabel + ' / was live verified: ' +
    removed.levels.live_verified.state + ' / update: ' + removed.actions.update.code);
  check('the removed record keeps its honest history and offers no links',
    removed.status === 'removed' &&
    removed.levels.live_verified.state === 'yes' &&
    removed.evidence.verification === 'previously_verified' &&
    removed.links.open === null && removed.links.manage.length === 0 &&
    removed.resources[0].state === 'deleted');
}

// ----------------------------------------------------------------- revocation
phase('disconnecting provider access reports a summary and deletes nothing');
{
  const zipRecord = h.inventory.detail({ serviceId: 'zip_launch', fence: FENCE });
  const before = providerWrites(h.lifecycle).length;
  const revoked = await h.actions.revokeAccess({ record: zipRecord });
  console.log('        revocation github ' + revoked.statuses.github +
    ' / cloudflare ' + revoked.statuses.cloudflare + ' / fully revoked ' + revoked.fullyRevoked);
  check('only the summarized provider outcome leaves the action',
    revoked.statuses.github === 'revoked' && revoked.statuses.cloudflare === 'revoked' &&
    revoked.deletesResources === false && !JSON.stringify(revoked).includes('token'));
  check('revocation is not an uninstall: no provider write happened',
    providerWrites(h.lifecycle).length === before);
}

// -------------------------------------------------------------- launch-only
phase('a verified launch with no lifecycle job is listed honestly, not invented');
{
  const launchOnly = ws12Harness();
  const listed = launchOnly.inventory.list({
    fence: FENCE, launchEvidence: LAUNCH_EVIDENCE, site: LAUNCH_SITE
  });
  const foundation = listed.records[0];
  console.log(indent(formatServiceRecord(foundation)));
  check('the launch flow created the foundation without per-resource detail',
    foundation.service === 'zip_launch' && foundation.status === 'live_verified' &&
    foundation.levels.provisioned.state === 'unknown' &&
    foundation.levels.connected.state === 'unknown' &&
    foundation.levels.live_verified.state === 'yes');
  check('its open link is derived from the verified site and its updates belong to the launch flow',
    foundation.links.open.href === LAUNCH_HREF &&
    foundation.actions.update.code === 'no_lifecycle_job');
}

// ------------------------------------------------------------------- screens
phase('the rendered inventory and detail bodies separate the three facts');
{
  const listed = h.inventory.list({ fence: FENCE, includeRemoved: true });
  const paths = {
    inventory: '/services/inventory',
    service: serviceId => '/services/inventory/' + encodeURIComponent(serviceId),
    job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
    board: '/services'
  };
  const listHtml = inventoryBody({ inventory: listed, paths, csrf: 'csrf-demo-token' });
  console.log('        inventory body ' + listHtml.length + ' bytes, ' +
    (listHtml.match(/class="inv-card"/g) ?? []).length + ' cards');
  check('the legend names provisioned, connected and live verified as separate facts',
    listHtml.includes('<dt>Provisioned</dt>') &&
    listHtml.includes('<dt>Connected</dt>') &&
    listHtml.includes('<dt>Live verified</dt>') &&
    listHtml.includes('These are separate facts, not one badge'));

  const zipRecord = listed.records.find(entry => entry.service === 'zip_launch');
  const detail = detailBody({ record: zipRecord, paths, csrf: 'csrf-demo-token' });
  console.log('        detail body ' + detail.length + ' bytes');
  check('the detail page shows the resource evidence, the limits and the three action gates',
    detail.includes('What we recorded') &&
    detail.includes('Limits and cost') &&
    detail.includes('A fresh review and your explicit decision') &&
    detail.includes('What live verified does not mean'));

  const hostile = structuredClone(zipRecord);
  hostile.label = '<img src=x onerror="alert(1)">';
  hostile.providers = ['<script>alert(2)</script>'];
  const hostileHtml = detailBody({ record: hostile, paths, csrf: 'csrf-demo-token' });
  check('owner-facing values are escaped, never injected as markup',
    hostileHtml.includes('&lt;img src=x') &&
    !hostileHtml.includes('<img src=x') &&
    !hostileHtml.includes('<script>alert(2)</script>'));

  const unavailableAction = servicePaths({ record: zipRecord, paths }).update;
  check('an unwired path renders as unavailable copy, not a live button',
    unavailableAction.available === false &&
    detail.includes('is unavailable.') &&
    detail.includes(unavailableAction.code));
}

// ------------------------------------------------------------------- summary
console.log('\n== summary');
console.log('  ' + record.passed + ' passed, ' + record.failed + ' failed');
console.log('  The operational inventory is route-less and offline: no network, no provider');
console.log('  credential and no stored D1 row was read or written by this demonstration.');
if (record.failed > 0) process.exitCode = 1;
