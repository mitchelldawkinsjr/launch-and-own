#!/usr/bin/env node
// WS14 — runnable security and resilience review.
//
//   node tests/ws14-security/run.mjs
//   node tests/ws14-security/run.mjs --json
//   node tests/ws14-security/run.mjs --category rollback_safety
//
// Executes every probe over the in-process mock providers, runs the static
// independence scan, builds the independent review record and prints the
// redacted report. Exits 0 only when the verdict is `passed`.

import {
  buildSecurityReview,
  formatReview,
  reviewExitCode,
  reviewToJson
} from '../../onboarding/ws14-security/index.mjs';
import { runProbes } from './runner.mjs';

const args = new Set(process.argv.slice(2));
const categoryIndex = process.argv.indexOf('--category');
const category = categoryIndex >= 0 ? process.argv[categoryIndex + 1] : null;
if (categoryIndex >= 0 && !category) {
  process.stderr.write('--category needs a category id\n');
  process.exit(2);
}

const { results, independence, selected } = await runProbes({
  only: category ? [category] : null
});
if (category && selected.length === 0) {
  process.stderr.write('unknown category: ' + category + '\n');
  process.exit(2);
}

if (category) {
  // A focused run is not a release verdict: it prints exactly the probes that
  // ran and exits on their results, never claiming full coverage.
  let failing = 0;
  for (const result of results) {
    process.stdout.write(result.status.toUpperCase().padEnd(7) + ' ' + result.id + '\n');
    for (const entry of result.evidence) {
      const line = entry.kind === 'refusal'
        ? 'refused ' + entry.code + ' at ' + entry.at
        : entry.kind === 'status'
          ? entry.name + ' = ' + entry.value
          : entry.kind === 'count'
            ? entry.name + ' = ' + entry.value
            : entry.kind === 'check'
              ? entry.name + ' = ' + (entry.ok ? 'ok' : 'failed')
              : entry.text;
      process.stdout.write('        ' + line + '\n');
    }
    if (result.status !== 'pass') failing += 1;
  }
  process.stdout.write('\nfocused run: ' + results.length + ' probe(s), ' +
    failing + ' not passing; this is not a full-coverage verdict\n');
  process.exitCode = failing === 0 ? 0 : 1;
} else {
  const review = buildSecurityReview({
    probes: results,
    independence,
    generatedAt: new Date().toISOString()
  });
  if (args.has('--json')) {
    process.stdout.write(reviewToJson(review) + '\n');
  } else {
    process.stdout.write(formatReview(review));
  }
  const code = reviewExitCode(review);
  if (code !== 0) {
    process.stderr.write('\nsecurity review verdict: ' + review.verdict + ' (' + code + ')\n');
  }
  process.exitCode = code;
}
