#!/usr/bin/env node
// WS15 — runnable release readiness report.
//
//   node tests/ws15-release/run.mjs
//   node tests/ws15-release/run.mjs --json
//   node tests/ws15-release/run.mjs --self-check-only
//
// Re-runs the measured WS13 friction report and the WS14 security review,
// generates every service guide, reads the current release matrix and prints
// the per-service release record. It also runs a clearly labelled synthetic
// gate self-check so the pilot, matrix-review and rollback gates are visible
// working without pretending a live customer pilot happened.
//
// No network, no credential, no provider call, no matrix write.

import * as release from '../../onboarding/ws15-release/index.mjs';
import {
  NOW,
  PUBLIC_EVIDENCE,
  acceptance,
  buildInputs,
  disposablePilot,
  independentPilot,
  matrixReview,
  proposal,
  realInputs,
  rehearsalPilot,
  syntheticFriction
} from './support.mjs';

const args = new Set(process.argv.slice(2));
const wantsJson = args.has('--json');
const selfCheckOnly = args.has('--self-check-only');

function check(name, fn) {
  try {
    fn();
    return { name, ok: true, detail: 'refused or accepted exactly as documented' };
  } catch (error) {
    return { name, ok: false, detail: error.code ? error.code + ': ' + error.message : String(error) };
  }
}

function expectRefusal(fn) {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error('expected a refusal but the gate accepted the input');
}

function expectAcceptance(fn) {
  fn();
}

/**
 * Synthetic gate self-check. Every record here is a fixture: it proves the
 * gates behave, not that a customer ran anything.
 */
async function gateSelfCheck() {
  const inputs = await realInputs();
  const disposable = disposablePilot();
  const independent = independentPilot();
  const review = acceptance(independent);
  const matrixProposal = proposal(inputs.matrix);
  const approved = matrixReview(matrixProposal);

  return [
    check('a consented disposable pilot is live evidence but not independent', () => {
      const summary = release.pilotSummary([disposable], 'domain');
      if (summary.disposable.status !== 'live_completed') throw new Error('disposable status');
      if (summary.independent.accepted) throw new Error('a disposable run became acceptance');
      expectRefusal(() => release.assertPilotAccepted(disposable, acceptance(disposable)));
    }),
    check('a rehearsal is refused for independent acceptance', () => {
      const rehearsal = rehearsalPilot();
      const summary = release.pilotSummary([rehearsal], 'domain');
      if (summary.independent.status !== 'rehearsed') throw new Error('rehearsal status');
      expectRefusal(() => release.assertPilotAccepted(rehearsal, acceptance(rehearsal)));
    }),
    check('an accepted independent pilot passes its exact evidence gate', () => {
      expectAcceptance(() => release.assertPilotAccepted(independent, review));
    }),
    check('a matrix proposal applies only with an approved orchestration review', () => {
      expectRefusal(() => release.applyMatrixProposal({
        proposal: matrixProposal,
        review: null,
        matrix: inputs.matrix
      }));
      const application = release.applyMatrixProposal({
        proposal: matrixProposal,
        review: approved,
        matrix: inputs.matrix
      });
      if (application.wrote !== false) throw new Error('the gate wrote the shared matrix');
      if (application.verification.valid !== true) throw new Error('the resulting matrix is invalid');
    }),
    check('public access needs the owner release approval, not the orchestration review', () => {
      const publicProposal = proposal(inputs.matrix, {
        target: {
          implementation: 'deployed',
          access: 'public',
          verification: 'independent_live'
        }
      });
      const publicReview = matrixReview(publicProposal);
      expectRefusal(() => release.applyMatrixProposal({
        proposal: publicProposal,
        review: publicReview,
        matrix: inputs.matrix
      }));
      const application = release.applyMatrixProposal({
        proposal: publicProposal,
        review: publicReview,
        matrix: inputs.matrix,
        ownerReleaseApproval: {
          evidence: PUBLIC_EVIDENCE[0],
          approvedAt: NOW,
          proposalDigest: publicProposal.digest
        }
      });
      const approval = application.matrix.surfaces.service_activation.releaseApproval;
      if (!approval || approval.evidence !== PUBLIC_EVIDENCE[0]) {
        throw new Error('the owner approval was not copied into the public surface');
      }
    }),
    check('copied ids, bare domains and phone numbers are refused at record time', () => {
      for (const note of [
        'Account 0123456789abcdef0123456789abcdef',
        'Database 123e4567-e89b-12d3-a456-426614174000',
        'Visit acme-plumbing.com',
        'Call me on 555-123-4567'
      ]) {
        expectRefusal(() => release.assertRedacted({ note }));
      }
    }),
    check('a rollback plan gates destructive data on an owner export', () => {
      const plan = release.planRollback({
        service: 'forms',
        stage: 'hosted_beta',
        surface: 'service_activation',
        guide: inputs.guides.find(guide => guide.service === 'forms')
      });
      if (!plan.dataGate.destructive) throw new Error('forms uninstall should destroy data');
      if (!plan.steps.some(step => step.safety === 'owner_export_first')) {
        throw new Error('no export gate');
      }
      if (plan.availability.access !== 'not_available') throw new Error('rollback availability');
    }),
    check('the release gate refuses a released state without a matrix review', () => {
      const record = release.buildReleaseRecord(buildInputs({
        generatedAt: '2026-12-09T12:00:00.000Z',
        friction: syntheticFriction({ passing: ['domain'] }),
        security: inputs.security,
        guides: inputs.guides,
        matrix: inputs.matrix,
        services: ['domain'],
        pilots: [disposable, independent],
        pilotReviews: [review]
      }));
      const service = record.services[0];
      if (service.state !== 'independent_verified') throw new Error('state=' + service.state);
      if (record.verdict === 'released') throw new Error('released without a matrix review');
    })
  ];
}

function printSelfCheck(results) {
  process.stdout.write('\n## Synthetic gate self-check (not live evidence)\n\n');
  for (const result of results) {
    process.stdout.write((result.ok ? 'PASS' : 'FAIL') + '  ' + result.name + '\n');
    if (!result.ok) process.stdout.write('      ' + result.detail + '\n');
  }
  process.stdout.write('\nThese records are fixtures. They prove the gates, not a customer pilot.\n');
}

async function main() {
  const results = await gateSelfCheck();
  const failed = results.filter(result => !result.ok);

  if (selfCheckOnly) {
    printSelfCheck(results);
    process.exitCode = failed.length === 0 ? 0 : 1;
    return;
  }

  const inputs = await realInputs();
  const record = release.buildReleaseRecord(buildInputs({
    generatedAt: new Date().toISOString(),
    friction: inputs.friction,
    security: inputs.security,
    guides: inputs.guides,
    matrix: inputs.matrix
  }));

  if (wantsJson) {
    process.stdout.write(release.releaseToJson(record) + '\n');
  } else {
    process.stdout.write(release.formatReleaseReport(record));
    printSelfCheck(results);
    process.stdout.write('\nRelease exit code: ' + release.releaseExitCode(record) +
      ' (0 released, 1 partial, 2 blocked). Today the measured friction fails every ' +
      'release-scope service, so the verdict is blocked and no availability changed.\n');
  }

  if (failed.length > 0) {
    process.stderr.write('\nsynthetic gate self-check failed\n');
    process.exitCode = 1;
    return;
  }
  process.exitCode = release.releaseExitCode(record);
}

main().catch(error => {
  console.error('WS15 release report failed:', error.code ?? error.message);
  if (error.details) console.error(JSON.stringify(error.details, null, 2));
  process.exitCode = 1;
});
