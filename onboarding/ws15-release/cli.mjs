#!/usr/bin/env node
// WS15 — release and documentation CLI.
//
//   node onboarding/ws15-release/cli.mjs --list
//   node onboarding/ws15-release/cli.mjs --guides
//   node onboarding/ws15-release/cli.mjs --guides --service forms
//   node onboarding/ws15-release/cli.mjs --pilot pilot.json
//   node onboarding/ws15-release/cli.mjs --plan plan.json
//   node onboarding/ws15-release/cli.mjs --proposal proposal.json
//   node onboarding/ws15-release/cli.mjs --report release.json
//
// Reads local JSON only. It never writes the release matrix, calls a provider or
// reads a credential.

import { readFileSync } from 'node:fs';
import {
  SERVICE_IDS,
  getService
} from '../../src/ws2-provisioning/index.mjs';
import {
  buildAllGuides,
  buildServiceGuide,
  formatGuideIndex,
  formatGuideMarkdown,
  formatReleaseReport,
  formatRolloutPlan,
  isReleaseError,
  recordPilot,
  releaseToJson,
  validateMatrixProposal,
  validateReleaseRecord,
  validateRolloutPlan,
  pilotDigest
} from './index.mjs';

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function usage() {
  return [
    'WS15 release and documentation',
    '',
    '  --list                     services and guide coverage',
    '  --guides [--service <id>]  print the generated support/uninstall guides',
    '  --pilot <file>             validate one pilot record and print its digest',
    '  --plan <file>              validate one rollout plan',
    '  --proposal <file>          validate one release-matrix proposal',
    '  --report <file>            format one release record as Markdown',
    '  --json                     JSON output where it applies',
    '  --help                     this message',
    ''
  ].join('\n');
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] ?? null : null;
}

const wantsJson = process.argv.includes('--json');
const guides = process.argv.includes('--guides');
const list = process.argv.includes('--list');
const pilotFile = argument('--pilot');
const planFile = argument('--plan');
const proposalFile = argument('--proposal');
const reportFile = argument('--report');
const service = argument('--service');

if (process.argv.includes('--help') || process.argv.length < 3) {
  process.stdout.write(usage());
  process.exit(0);
}

try {
  if (list) {
    const rows = SERVICE_IDS.map(serviceId => {
      const entry = getService(serviceId);
      const guide = buildServiceGuide({ serviceId });
      return {
        service: serviceId,
        label: entry.label,
        destructiveUninstall: guide.uninstall.destructive,
        ownerSteps: guide.ownerSteps.length
      };
    });
    if (wantsJson) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
    } else {
      process.stdout.write('| Service | Label | Uninstall deletes data | Owner steps |\n');
      process.stdout.write('| --- | --- | --- | --- |\n');
      for (const row of rows) {
        process.stdout.write('| `' + row.service + '` | ' + row.label + ' | ' +
          (row.destructiveUninstall ? 'yes' : 'no') + ' | ' + row.ownerSteps + ' |\n');
      }
    }
  } else if (guides) {
    const built = buildAllGuides();
    const selected = service ? built.filter(item => item.service === service) : built;
    if (selected.length === 0) {
      process.stderr.write('unknown service: ' + String(service) + '\n');
      process.exit(1);
    }
    if (wantsJson) {
      process.stdout.write(JSON.stringify(selected, null, 2) + '\n');
    } else {
      process.stdout.write(formatGuideIndex(selected) + '\n');
      if (service) process.stdout.write('\n' + formatGuideMarkdown(selected[0]) + '\n');
    }
  } else if (pilotFile) {
    const pilot = recordPilot(readJson(pilotFile));
    process.stdout.write(JSON.stringify({
      service: pilot.service,
      source: pilot.source,
      provenance: pilot.provenance,
      outcome: pilot.outcome,
      verifiedLive: pilot.verifiedLive,
      digest: pilotDigest(pilot)
    }, null, 2) + '\n');
  } else if (planFile) {
    process.stdout.write(formatRolloutPlan(validateRolloutPlan(readJson(planFile))));
  } else if (proposalFile) {
    const proposal = validateMatrixProposal(readJson(proposalFile));
    process.stdout.write(JSON.stringify({
      service: proposal.service,
      surface: proposal.surface,
      before: proposal.before,
      after: proposal.after,
      digest: proposal.digest,
      requiresReview: proposal.requiresReview
    }, null, 2) + '\n');
  } else if (reportFile) {
    const report = readJson(reportFile);
    validateReleaseRecord(report);
    process.stdout.write(wantsJson ? releaseToJson(report) : formatReleaseReport(report));
  } else {
    process.stdout.write(usage());
    process.exit(1);
  }
} catch (error) {
  if (isReleaseError(error)) {
    process.stderr.write('WS15 refused: ' + error.code + ' — ' + error.message + '\n');
    if (error.details) process.stderr.write(JSON.stringify(error.details, null, 2) + '\n');
  } else {
    process.stderr.write('WS15 failed: ' + (error?.message ?? String(error)) + '\n');
  }
  process.exitCode = 1;
}
