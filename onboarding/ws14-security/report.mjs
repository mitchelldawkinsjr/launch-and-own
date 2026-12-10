// WS14 — one redacted report for the independent security/resilience review.
//
// Markdown for a human, JSON for a release artifact. Both are derived from the
// validated review record, so a report cannot invent a result the probes did
// not produce, and `assertRedacted` runs again over the rendered text.

import { assertRedacted } from './review.mjs';

export const SECURITY_REPORT_VERSION = 1;

function evidenceLine(entry) {
  if (entry.kind === 'refusal') return 'refused `' + entry.code + '` at ' + entry.at;
  if (entry.kind === 'status') return entry.name + ' = ' + entry.value;
  if (entry.kind === 'count') return entry.name + ' = ' + entry.value;
  if (entry.kind === 'check') return entry.name + ' = ' + (entry.ok ? 'ok' : 'failed');
  return entry.text;
}

export function formatEvidence(evidence) {
  return evidence.map(evidenceLine).join('; ');
}

const STATUS_MARK = Object.freeze({ pass: 'PASS', fail: 'FAIL', blocked: 'BLOCKED' });

export function formatReview(review) {
  if (!review || review.kind !== 'launch-and-own-security-resilience-review') {
    throw new TypeError('A security review record is required');
  }
  assertRedacted(review, '$review');
  const lines = [];
  lines.push('# WS14 — security and resilience QA');
  lines.push('');
  lines.push('Verdict: **' + review.verdict.toUpperCase() + '** · ' +
    review.counts.passed + '/' + review.counts.probes + ' probes passed · ' +
    review.counts.covered + '/' + review.counts.categories + ' categories covered · ' +
    review.generatedAt);
  lines.push('');
  lines.push('## Categories');
  lines.push('');
  lines.push('| Category | Requirement | Probes | Passed | Status |');
  lines.push('| --- | --- | ---: | ---: | --- |');
  for (const category of review.categories) {
    lines.push('| ' + category.label + ' (`' + category.id + '`) | ' +
      category.requirement.replace(/\|/g, '\\|') + ' | ' + category.probes + '/' +
      category.minimumProbes + ' | ' + category.passed + ' | ' + category.status + ' |');
  }
  lines.push('');
  lines.push('## Probes');
  lines.push('');
  for (const category of review.categories) {
    const probes = review.probes.filter(probe => probe.category === category.id);
    if (probes.length === 0) {
      lines.push('### ' + category.label + ' — no probe executed');
      lines.push('');
      continue;
    }
    lines.push('### ' + category.label);
    lines.push('');
    for (const probe of probes) {
      lines.push('- **' + STATUS_MARK[probe.status] + '** `' + probe.id + '` — ' +
        probe.requirement);
      lines.push('  - ' + formatEvidence(probe.evidence));
      if (probe.note) lines.push('  - note: ' + probe.note);
    }
    lines.push('');
  }
  lines.push('## Independence');
  lines.push('');
  lines.push(review.independence.ok ? 'Independence scan passed.' : 'Independence scan FAILED.');
  lines.push('');
  lines.push('| Check | Result | Detail |');
  lines.push('| --- | --- | --- |');
  for (const check of review.independence.checks) {
    lines.push('| ' + check.label + ' (`' + check.id + '`) | ' +
      (check.ok ? 'ok' : 'FAILED') + ' | ' + check.detail.replace(/\|/g, '\\|') + ' |');
  }
  lines.push('');
  lines.push('## Findings');
  lines.push('');
  if (review.findings.length === 0) {
    lines.push('No findings.');
  } else {
    for (const finding of review.findings) {
      lines.push('- `' + finding.code + '` · ' + finding.category +
        (finding.probe ? ' · `' + finding.probe + '`' : '') + ' — ' + finding.detail);
    }
  }
  lines.push('');
  lines.push('## Disclosure');
  lines.push('');
  for (const [key, value] of Object.entries(review.disclosure)) {
    lines.push('- **' + key + ':** ' + value);
  }
  lines.push('');
  lines.push('Result and verdict are reproducible with `node --test tests/ws14-security/*.test.mjs` ' +
    'and `node tests/ws14-security/run.mjs`.');
  lines.push('');
  const text = lines.join('\n');
  assertRedacted(text, '$report');
  return text;
}

export function reviewToJson(review) {
  assertRedacted(review, '$review');
  return JSON.stringify(review, null, 2);
}

export function reviewExitCode(review) {
  if (!review || typeof review.verdict !== 'string') return 2;
  if (review.verdict === 'passed') return 0;
  return review.verdict === 'failed' ? 1 : 2;
}
