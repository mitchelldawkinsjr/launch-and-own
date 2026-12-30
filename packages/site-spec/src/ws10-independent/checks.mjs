// WS10 required check evidence contract (M2 hub #313, work thread #336).
//
// Pure ESM validation for the check evidence recorded when the independent
// review runs the repository's normal commands. It validates shape, command
// identity, required coverage, exit status and secret-free metadata without
// executing anything or invoking callbacks.

import { validateNoSecrets } from '../../../../src/ws3-define/index.mjs';
import {
  WS10_CHECK_BY_ID,
  WS10_CHECK_COMMAND_IDS,
  WS10_CHECK_EVIDENCE_SCHEMA,
  WS10_CHECK_EVIDENCE_VERSION,
  WS10_REQUIRED_CHECK_COMMANDS,
  WS10_REQUIRED_CHECK_IDS
} from './contract.mjs';

const CHECK_FIELDS = Object.freeze([
  'id',
  'command',
  'kind',
  'required',
  'status',
  'exitCode',
  'stdoutSha256',
  'stdoutBytes',
  'stderrSha256',
  'stderrBytes',
  'reason'
]);
const TOP_FIELDS = Object.freeze(['schema', 'version', 'commit', 'ok', 'checks']);
const STATUSES = Object.freeze(['passed', 'failed', 'skipped']);
const HEX64 = /^[a-f0-9]{64}$/;

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function expectedOk(entries) {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  return WS10_REQUIRED_CHECK_IDS.every(id => {
    const entry = byId.get(id);
    return Boolean(entry) && entry.status === 'passed' && entry.exitCode === 0;
  });
}

export function summarizeCheckEvidence(evidence) {
  const entries = Array.isArray(evidence?.checks) ? evidence.checks : [];
  const byStatus = { passed: 0, failed: 0, skipped: 0 };
  for (const entry of entries) {
    if (Object.hasOwn(byStatus, entry?.status)) byStatus[entry.status] += 1;
  }
  const seen = new Set(entries.map(entry => entry?.id));
  return Object.freeze({
    total: entries.length,
    requiredTotal: WS10_REQUIRED_CHECK_IDS.length,
    requiredPresent: WS10_REQUIRED_CHECK_IDS.filter(id => seen.has(id)).length,
    passed: byStatus.passed,
    failed: byStatus.failed,
    skipped: byStatus.skipped
  });
}

export function buildCheckEvidence(results, commit) {
  if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit)) {
    throw new TypeError('Check evidence requires a full commit SHA');
  }
  const list = Array.isArray(results) ? results : [];
  const byId = new Map();
  for (const entry of list) {
    if (!isPlainObject(entry) || typeof entry.id !== 'string') {
      throw new TypeError('Each check evidence result must be an object with an id');
    }
    if (!Object.hasOwn(WS10_CHECK_BY_ID, entry.id)) {
      throw new TypeError('Unknown check id: ' + entry.id);
    }
    if (byId.has(entry.id)) throw new TypeError('Duplicate check id: ' + entry.id);
    byId.set(entry.id, entry);
  }
  const checks = [];
  for (const definition of WS10_REQUIRED_CHECK_COMMANDS) {
    const result = byId.get(definition.id);
    if (!result) {
      if (definition.required) {
        checks.push({
          id: definition.id,
          command: definition.command,
          kind: definition.kind,
          required: true,
          status: 'failed',
          exitCode: null,
          stdoutSha256: '0'.repeat(64),
          stdoutBytes: 0,
          stderrSha256: '0'.repeat(64),
          stderrBytes: 0,
          reason: 'Command was not executed'
        });
      }
      continue;
    }
    checks.push({
      id: definition.id,
      command: definition.command,
      kind: definition.kind,
      required: definition.required,
      status: result.status,
      exitCode: Number.isInteger(result.exitCode) ? result.exitCode : null,
      stdoutSha256: result.stdoutSha256,
      stdoutBytes: result.stdoutBytes,
      stderrSha256: result.stderrSha256,
      stderrBytes: result.stderrBytes,
      reason: typeof result.reason === 'string' && result.reason.length > 0 ? result.reason : null
    });
  }
  return {
    schema: WS10_CHECK_EVIDENCE_SCHEMA,
    version: WS10_CHECK_EVIDENCE_VERSION,
    commit,
    ok: expectedOk(checks),
    checks
  };
}

export function validateCheckEvidence(evidence, expectedCommit = null) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!isPlainObject(evidence)) {
    return Object.freeze({
      ok: false,
      status: 'checks-failed',
      summary: summarizeCheckEvidence(null),
      errors: Object.freeze([error('invalid_check_evidence', '', 'Check evidence must be an object')])
    });
  }
  for (const key of Object.keys(evidence)) {
    if (!TOP_FIELDS.includes(key)) push('unknown_check_evidence_field', key, 'Unknown check evidence field: ' + key);
  }
  for (const key of TOP_FIELDS) {
    if (!Object.hasOwn(evidence, key)) push('missing_check_evidence_field', key, 'Check evidence is missing field: ' + key);
  }
  if (evidence.schema !== undefined && evidence.schema !== WS10_CHECK_EVIDENCE_SCHEMA) {
    push('invalid_check_evidence_schema', 'schema', 'Check evidence schema must be ' + WS10_CHECK_EVIDENCE_SCHEMA);
  }
  if (evidence.version !== undefined && evidence.version !== WS10_CHECK_EVIDENCE_VERSION) {
    push('invalid_check_evidence_version', 'version', 'Check evidence version must be ' + WS10_CHECK_EVIDENCE_VERSION);
  }
  if (typeof evidence.commit !== 'string' || !/^[a-f0-9]{40}$/.test(evidence.commit)) {
    push('invalid_check_commit', 'commit', 'Check evidence requires a full commit SHA');
  } else if (expectedCommit !== null && evidence.commit !== expectedCommit) {
    push('check_commit_mismatch', 'commit', 'Check evidence must match the reviewed checkout');
  }
  if (typeof evidence.ok !== 'boolean') push('invalid_check_evidence_ok', 'ok', 'Check evidence ok must be boolean');
  if (!Array.isArray(evidence.checks)) {
    push('invalid_check_evidence_checks', 'checks', 'Check evidence checks must be an array');
  } else {
    const seen = new Set();
    evidence.checks.forEach((entry, index) => {
      const path = 'checks[' + index + ']';
      if (!isPlainObject(entry)) {
        push('invalid_check_entry', path, 'Check entry must be an object');
        return;
      }
      for (const key of Object.keys(entry)) {
        if (!CHECK_FIELDS.includes(key)) push('unknown_check_entry_field', path + '.' + key, 'Unknown check entry field: ' + key);
      }
      for (const key of CHECK_FIELDS) {
        if (!Object.hasOwn(entry, key)) push('missing_check_entry_field', path + '.' + key, 'Check entry is missing field: ' + key);
      }
      if (typeof entry.id !== 'string' || !Object.hasOwn(WS10_CHECK_BY_ID, entry.id)) {
        push('unknown_check_id', path + '.id', 'Unknown check id: ' + String(entry.id));
        return;
      }
      if (seen.has(entry.id)) {
        push('duplicate_check_id', path + '.id', 'Duplicate check id: ' + entry.id);
        return;
      }
      seen.add(entry.id);
      const definition = WS10_CHECK_BY_ID[entry.id];
      if (entry.command !== undefined && entry.command !== definition.command) {
        push('check_command_mismatch', path + '.command', 'Check command must be exactly: ' + definition.command);
      }
      if (entry.kind !== undefined && entry.kind !== definition.kind) {
        push('check_kind_mismatch', path + '.kind', 'Check kind must be ' + definition.kind);
      }
      if (entry.required !== undefined && entry.required !== definition.required) {
        push('check_required_mismatch', path + '.required', 'Check required flag must be ' + definition.required);
      }
      if (entry.status !== undefined && !STATUSES.includes(entry.status)) {
        push('invalid_check_status', path + '.status', 'Check status must be passed, failed or skipped');
      }
      if (entry.exitCode !== undefined && entry.exitCode !== null && !Number.isInteger(entry.exitCode)) {
        push('invalid_check_exit_code', path + '.exitCode', 'Check exitCode must be an integer or null');
      }
      for (const field of ['stdoutSha256', 'stderrSha256']) {
        if (entry[field] !== undefined && (typeof entry[field] !== 'string' || !HEX64.test(entry[field]))) {
          push('invalid_check_digest', path + '.' + field, field + ' must be 64 lowercase hex characters');
        }
      }
      for (const field of ['stdoutBytes', 'stderrBytes']) {
        if (entry[field] !== undefined && (!Number.isInteger(entry[field]) || entry[field] < 0)) {
          push('invalid_check_bytes', path + '.' + field, field + ' must be a non-negative integer');
        }
      }
      if (entry.status === 'passed' && entry.exitCode !== 0) {
        push('check_passed_with_nonzero_exit', path + '.exitCode', 'Passed check must have exitCode 0');
      }
      if (entry.status === 'failed' && entry.exitCode === 0) {
        push('check_failed_with_zero_exit', path + '.exitCode', 'Failed check cannot have exitCode 0');
      }
      if (entry.status === 'skipped' && entry.required === true) {
        push('required_check_skipped', path + '.status', 'Required check may not be skipped');
      }
      if (entry.status === 'failed' && entry.required === true) {
        push('required_check_failed', path + '.status', 'Required check failed: ' + entry.id);
      }
      if (entry.status === 'passed' && entry.reason !== undefined && entry.reason !== null) {
        push('check_passed_with_reason', path + '.reason', 'Passed check must have null reason');
      }
      if (entry.reason !== undefined && entry.reason !== null && typeof entry.reason !== 'string') {
        push('invalid_check_reason', path + '.reason', 'Check reason must be a string or null');
      }
    });
    for (const id of WS10_REQUIRED_CHECK_IDS) {
      if (!seen.has(id)) push('missing_required_check', 'checks', 'Required check is missing: ' + id);
    }
    if (typeof evidence.ok === 'boolean' && evidence.ok !== expectedOk(evidence.checks)) {
      push('check_evidence_ok_mismatch', 'ok', 'Check evidence ok flag does not match the recorded check statuses');
    }
  }
  for (const finding of validateNoSecrets(evidence, { path: 'checkEvidence' }).errors) errors.push(finding);
  return Object.freeze({
    ok: errors.length === 0,
    status: errors.length === 0 ? 'checks-passed' : 'checks-failed',
    summary: summarizeCheckEvidence(evidence),
    errors: Object.freeze(errors)
  });
}

export const WS10_CHECKS_CONTRACT = Object.freeze({
  schema: WS10_CHECK_EVIDENCE_SCHEMA,
  version: WS10_CHECK_EVIDENCE_VERSION,
  commandIds: WS10_CHECK_COMMAND_IDS,
  requiredIds: WS10_REQUIRED_CHECK_IDS,
  commandCount: WS10_REQUIRED_CHECK_COMMANDS.length,
  requiredCount: WS10_REQUIRED_CHECK_IDS.length
});
