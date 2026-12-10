// WS15 — one redacted release report.
//
// Markdown for a human, JSON for a release artifact. Both are derived from a
// validated release record, so the report cannot invent a verdict the evidence
// did not produce. The report says what a release record is not: it is not
// general availability, not independent acceptance unless the ledger says so,
// and not a replacement for the orchestration-owned release matrix.

import { validateReleaseRecord } from './release.mjs';
import { assertRedacted } from './redaction.mjs';
import { RELEASE_CRITERIA, RELEASE_REPORT_KIND, RELEASE_VERSION } from './criteria.mjs';

const STATE_MARK = Object.freeze({
  blocked: 'BLOCKED',
  prerequisites_ready: 'PREREQUISITES READY',
  disposable_pilot_complete: 'DISPOSABLE PILOT COMPLETE',
  independent_verified: 'INDEPENDENT VERIFIED',
  released: 'RELEASED'
});

const CRITERION_MARK = Object.freeze({
  pass: 'pass',
  pending: 'pending',
  fail: 'FAIL',
  not_applicable: 'n/a'
});

function cell(value) {
  return String(value).replace(/\|/g, '\\|');
}

export function formatReleaseReport(record) {
  validateReleaseRecord(record);
  const report = {
    v: RELEASE_VERSION,
    kind: RELEASE_REPORT_KIND,
    generatedAt: record.generatedAt,
    verdict: record.verdict,
    counts: record.counts,
    services: record.services,
    inputs: record.inputs,
    disclosure: record.disclosure
  };
  assertRedacted(report, '$report');

  const lines = [];
  lines.push('# WS15 — release readiness');
  lines.push('');
  lines.push('Verdict: **' + String(record.verdict).toUpperCase() + '** · ' +
    record.counts.released + '/' + record.counts.releaseScope + ' services released · ' +
    record.counts.blocked + ' blocked · ' + record.generatedAt);
  lines.push('');
  lines.push('A release record is evidence, not general availability. The release matrix still ' +
    'governs every service and changes only after the orchestration review recorded here.');
  lines.push('');
  lines.push('## Inputs');
  lines.push('');
  lines.push('| Input | Value |');
  lines.push('| --- | --- |');
  lines.push('| WS13 friction | ' +
    (record.inputs.friction
      ? cell(record.inputs.friction.verdict ?? 'unknown') + ' (' +
        cell(record.inputs.friction.generatedAt ?? 'undated') + ')'
      : 'not supplied') + ' |');
  lines.push('| WS14 security | ' +
    (record.inputs.security
      ? cell(record.inputs.security.verdict) + ' · ' +
        String(record.inputs.security.probes ?? 0) + ' probes (' +
        cell(record.inputs.security.generatedAt ?? 'undated') + ')'
      : 'not supplied') + ' |');
  lines.push('| Guides | ' + record.inputs.guides.count + ' (' +
    record.inputs.guides.destructive + ' destructive uninstall) |');
  lines.push('| Pilot ledger | ' + record.inputs.pilots.records + ' records · ' +
    record.inputs.pilots.live + ' live · ' + record.inputs.pilots.rehearsal + ' rehearsal |');
  lines.push('| Release matrix | ' + record.inputs.matrix.surfaces + ' surfaces · ' +
    record.inputs.matrix.proposals + ' proposal(s) · ' + record.inputs.matrix.reviews + ' review(s) |');
  lines.push('');
  lines.push('## Services');
  lines.push('');
  lines.push('| Service | Coverage | State | ' +
    RELEASE_CRITERIA.map(entry => entry.id).join(' | ') + ' |');
  lines.push('| --- | --- | --- | ' + RELEASE_CRITERIA.map(() => '---').join(' | ') + ' |');
  for (const service of record.services) {
    const byId = Object.fromEntries(service.criteria.map(entry => [entry.id, entry.status]));
    lines.push('| ' + cell(service.label) + ' (`' + service.service + '`) | ' +
      service.coverage + ' | ' + STATE_MARK[service.state] + ' | ' +
      RELEASE_CRITERIA.map(entry => CRITERION_MARK[byId[entry.id]] ?? byId[entry.id]).join(' | ') +
      ' |');
  }
  lines.push('');
  for (const service of record.services) {
    lines.push('### ' + service.label + ' (`' + service.service + '`)');
    lines.push('');
    lines.push('State: **' + STATE_MARK[service.state] + '** · availability ' +
      service.availability.access + ' / ' + service.availability.verification);
    lines.push('');
    lines.push('| Criterion | Status | Basis |');
    lines.push('| --- | --- | --- |');
    for (const entry of service.criteria) {
      lines.push('| ' + cell(entry.label) + ' | ' + CRITERION_MARK[entry.status] + ' | ' +
        cell(entry.detail) + ' |');
    }
    lines.push('');
    if (service.findings.length > 0) {
      lines.push('Findings:');
      lines.push('');
      for (const finding of service.findings) {
        lines.push('- `' + finding.code + '` · ' + finding.status +
          (finding.criterion ? ' · ' + finding.criterion : '') + ' — ' + cell(finding.detail));
      }
      lines.push('');
    }
    if (service.rollout) {
      lines.push('Rollout: ' + service.rollout.from.stage + ' → ' + service.rollout.to.stage +
        ' · ' + (service.rollout.ready ? 'ready for review' : 'blocked by ' +
          (service.rollout.unmet.join(', ') || 'unknown gate')));
      lines.push('');
      lines.push('Rollback: ' + service.rollout.rollback.steps.length + ' steps · data gate ' +
        (service.rollout.rollback.dataGate.destructive
          ? 'requires export or acknowledgement'
          : 'no customer data deleted'));
      lines.push('');
    }
  }
  lines.push('## Disclosure');
  lines.push('');
  for (const [key, value] of Object.entries(record.disclosure)) {
    lines.push('- **' + key + ':** ' + value);
  }
  lines.push('');
  lines.push('Reproduce the measured inputs with `node --test tests/ws13-friction/*.test.mjs` and ' +
    '`node --test tests/ws14-security/*.test.mjs`, then rebuild this record with ' +
    '`node tests/ws15-release/run.mjs`.');
  lines.push('');
  const text = lines.join('\n');
  assertRedacted(text, '$reportText');
  return text;
}

export function releaseToJson(record) {
  validateReleaseRecord(record);
  assertRedacted(record, '$release');
  return JSON.stringify(record, null, 2);
}
