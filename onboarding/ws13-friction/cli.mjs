#!/usr/bin/env node
// WS13 — measure a redacted owner live trace.
//
//   node onboarding/ws13-friction/cli.mjs --template
//   node onboarding/ws13-friction/cli.mjs --trace owner-trace.json
//   node onboarding/ws13-friction/cli.mjs --trace owner-trace.json --json
//
// This is the only path that can move the five-minute target from
// "not measured" to a measured pass or fail: a rehearsal cannot stand in for
// owner time. The command is offline; it reads a trace file and prints a
// redacted report. It never calls a provider and never holds a credential.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { manualRequirements } from '../../src/ws2-provisioning/index.mjs';
import {
  MANUAL_PROVIDER_STEPS,
  buildFrictionReport,
  compareParity,
  formatFrictionReport,
  liveTraceTemplate,
  measureLiveTrace,
  parseLiveTrace,
  reportToJson,
  zipBaseline
} from './index.mjs';

function expectedProviderStepsFor(service) {
  const steps = manualRequirements(service)
    .map(requirement => requirement.id)
    .filter(id => Object.hasOwn(MANUAL_PROVIDER_STEPS, id))
    .sort();
  return { steps, approvals: [] };
}

function usage() {
  return [
    'WS13 friction parity — measure an owner live trace',
    '',
    '  node onboarding/ws13-friction/cli.mjs --template',
    '  node onboarding/ws13-friction/cli.mjs --trace <owner-trace.json> [--json]',
    '',
    'The trace records stable labels and monotonic atMs only. Provider steps carry',
    'durationMs so provider page time can be subtracted and reported separately.'
  ].join('\n');
}

/**
 * @param {string[]} argv arguments after the script path
 * @param {object} [options]
 * @param {(path:string)=>string} [options.readFile]
 * @param {() => Date} [options.now]
 * @param {(text:string)=>void} [options.write]
 * @returns {{exitCode:number, output:string}}
 */
export function runFrictionQa(argv, {
  readFile = path => readFileSync(path, 'utf8'),
  now = () => new Date(),
  write = () => {}
} = {}) {
  const args = [...argv];
  const traceIndex = args.indexOf('--trace');
  const wantsJson = args.includes('--json');
  const wantsTemplate = args.includes('--template');

  if (wantsTemplate) {
    const output = JSON.stringify(liveTraceTemplate(), null, 2);
    write(output);
    return { exitCode: 0, output };
  }
  if (traceIndex === -1) {
    const output = usage();
    write(output);
    return { exitCode: 1, output };
  }
  const path = args[traceIndex + 1];
  if (!path || path.startsWith('--')) {
    const output = usage();
    write(output);
    return { exitCode: 1, output };
  }

  const trace = parseLiveTrace(readFile(path));
  const baseline = zipBaseline();
  const summary = measureLiveTrace(trace, {
    expectedProviderSteps: expectedProviderStepsFor(trace.service)
  });
  const parity = compareParity({ baseline, candidate: summary });
  const report = buildFrictionReport({
    zip: { baseline, measurement: null },
    services: [{ service: trace.service, label: trace.label, summary, parity }],
    generatedAt: now().toISOString()
  });
  const output = wantsJson ? reportToJson(report) : formatFrictionReport(report);
  write(output);
  return { exitCode: parity.verdict === 'fail' ? 1 : 0, output, report, trace };
}

// The rehearsal harness compares the re-run ZIP trace with this same baseline;
// the CLI keeps the measured baseline in one place so a live trace is never
// compared against a hand-written number.

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const result = runFrictionQa(process.argv.slice(2), {
      write: text => console.log(text)
    });
    process.exitCode = result.exitCode;
  } catch (error) {
    console.error('WS13 friction measurement failed:', error.message);
    if (error.details?.drift) console.error(JSON.stringify(error.details.drift));
    process.exitCode = 1;
  }
}
