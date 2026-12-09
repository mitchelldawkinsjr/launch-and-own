#!/usr/bin/env node
// WS6 — a runnable walk through the browser activation shell.
//
//   node tests/ws6-browser/demo-run.mjs
//
// Drives the real request surface (board → Add → missing provider consent →
// re-check → review → approve → run → verified live) against the mocked
// WS4/WS5 providers, then the failure path (rollback with its data-export
// gate). Every rendered screen is audited before it is printed, so the demo
// fails loudly if a command, credential or re-entry field ever appears.
//
// No network, no credential, no secret material.

import {
  createShellHarness,
  formsConsentMissingSession,
  seedLiveFoundation
} from './scenario.mjs';
import { createMockAdapter } from '../ws4-orchestration/scenario.mjs';
import { assertScreenHonest } from '../../onboarding/activation-shell/audit.mjs';

const text = html => String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const firstSentence = html => (text(html).match(/^.*?\./) ?? [text(html)])[0];

function show(label, screen) {
  assertScreenHonest(screen.body, label);
  console.log('  ' + label.padEnd(34) + screen.title);
  console.log('    ' + firstSentence(screen.body).slice(0, 150));
}

async function main() {
  console.log('WS6 activation shell — normal supported flow\n');
  const h = createShellHarness({ providerSession: formsConsentMissingSession() });
  await seedLiveFoundation(h);

  const board = await h.shell.board();
  show('board (site discovered)', board);
  const formsCard = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(board.body)?.[0] ?? '';
  console.log('    forms state: ' + (text(formsCard).match(/^Contact forms (.*?) Turnstile/) ?? [])[1]);

  const consent = await h.shell.add({
    form: h.form({
      site: 'managed_4242_pages-proj-01',
      service: 'forms',
      'ack_forms-cost-privacy-acknowledgement': 'yes'
    })
  });
  show('Add (missing provider consent)', consent);
  console.log('    asks for: ' + (text(consent.body).match(/must still allow:([^A]*)/) ?? [])[1]?.trim());

  h.grant('cloudflare', ['d1.write', 'workers-scripts.admin']);
  const review = await h.shell.recheck({ form: h.form({ job: h.jobIdOf(consent) }) });
  show('re-check (owner allowed it)', review);
  const jobId = h.jobIdOf(review);

  const approved = await h.shell.approve({ form: h.form({ job: jobId, review: h.reviewId(jobId) }) });
  show('approve (exact review)', approved);
  const live = await h.shell.apply({ form: h.form({ job: jobId }) });
  show('apply + verify', live);
  console.log('    open/manage: ' + (text(live.body).match(/Open your website.*?Cloudflare/) ?? ['none'])[0]);

  const after = await h.shell.board();
  const formsAfter = /<article class="was-card" id="forms">[\s\S]*?<\/article>/.exec(after.body)?.[0] ?? '';
  console.log('\n  board after live: ' + text(formsAfter).slice(0, 80));

  console.log('\nWS6 activation shell — failed run and rollback\n');
  const cloudflare = createMockAdapter('cloudflare', {
    outcomes: { 'cloudflare.workers.script.upload': [{ code: 'mock_refused', retryable: false }] }
  });
  const failing = createShellHarness({ cloudflare });
  await seedLiveFoundation(failing);
  await failing.shell.board();
  const add = await failing.shell.add({
    form: failing.form({
      site: 'managed_4242_pages-proj-01',
      service: 'forms',
      'ack_forms-cost-privacy-acknowledgement': 'yes'
    })
  });
  const failedJob = failing.jobIdOf(add);
  await failing.shell.approve({ form: failing.form({ job: failedJob, review: failing.reviewId(failedJob) }) });
  const failed = await failing.shell.apply({ form: failing.form({ job: failedJob }) });
  show('apply (provider refused a step)', failed);
  console.log('    checkpoint: ' + failing.store.readJob(failedJob).phase +
    ' / ' + failing.store.readJob(failedJob).nextAction);

  const rollback = await failing.shell.rollback({ form: failing.form({ job: failedJob }) });
  show('rollback review', rollback);
  const rollbackId = failing.jobIdOf(rollback);
  const blocked = await failing.shell.rollbackApprove({ form: failing.form({ job: rollbackId, review: failing.reviewId(rollbackId) }) });
  show('rollback blocked (data gate)', blocked);
  const exported = await failing.shell.exportData({ form: failing.form({ job: rollbackId }) });
  show('export recorded', exported);
  const done = await failing.shell.rollbackApprove({ form: failing.form({ job: rollbackId, review: failing.reviewId(rollbackId) }) });
  show('rollback complete', done);
  console.log('    source checkpoint: ' + failing.store.readJob(failedJob).phase +
    ' / ' + failing.store.readJob(failedJob).lastCode);

  const audited = h.auditJourney() + failing.auditJourney();
  console.log('\n' + audited + ' screens audited: 0 terminal commands, 0 credentials, ' +
    '0 re-entry fields, 0 structural accessibility errors.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
