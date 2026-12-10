#!/usr/bin/env node
// WS13 — runnable friction parity QA.
//
//   node tests/ws13-friction/run.mjs
//   node tests/ws13-friction/run.mjs --json
//
// Re-runs the existing ZIP launch trace, drives every supported service
// activation for an already-launched site and an already-connected account,
// measures both with the same method, and prints the parity report. Exits
// non-zero if any measured service fails a criterion.
//
// No network, no credential, no secret material.

import {
  buildFrictionReport,
  formatFrictionReport,
  reportToJson
} from '../../onboarding/ws13-friction/index.mjs';
import {
  measureSupportedServices,
  measureZipLaunchBaseline
} from './support.mjs';

async function main() {
  const wantsJson = process.argv.includes('--json');
  const strict = process.argv.includes('--strict');
  const zip = await measureZipLaunchBaseline();
  const services = await measureSupportedServices();

  // The report is always printed, including measured failures: a service that
  // exceeds the already-connected baseline is evidence, not a harness crash.
  const report = buildFrictionReport({
    zip,
    services,
    generatedAt: new Date().toISOString()
  });

  if (wantsJson) {
    console.log(reportToJson(report));
  } else {
    console.log(formatFrictionReport(report));
  }

  if (report.verdicts.fail > 0 || (strict && report.verdicts.blocked > 0)) {
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error('WS13 friction parity QA failed:', error.message);
  if (error.details) console.error(JSON.stringify(error.details, null, 2));
  process.exitCode = 1;
});
