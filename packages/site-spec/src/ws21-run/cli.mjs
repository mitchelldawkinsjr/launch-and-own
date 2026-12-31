#!/usr/bin/env node
// WS21 CLI adapter (Node-only, M4 hub #313).
//
// Commands: matrix, verify, gate, browser, ci. Pure validation logic lives in
// the entry point; browser/ci orchestration is delegated to sibling adapters.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS21_CLI_SCHEMA,
  WS21_CLI_VERSION,
  WS21_NOTICE,
  buildWs21Matrix,
  evaluateWs21Acceptance,
  formatWs21MatrixSummary,
  validateWs21BrowserReport,
  validateWs21VisualReview
} from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const DEFAULT_EVIDENCE_DIR = join(ROOT, 'packages/site-spec/test/ws21-run/evidence');

export const WS21_CLI_COMMANDS = Object.freeze(['matrix', 'verify', 'gate', 'browser', 'ci']);
export const WS21_CLI_USAGE = Object.freeze({
  matrix: 'node packages/site-spec/src/ws21-run/cli.mjs matrix [--json]',
  verify: 'node packages/site-spec/src/ws21-run/cli.mjs verify [--evidence-dir <dir>]',
  gate: 'node packages/site-spec/src/ws21-run/cli.mjs gate [--evidence-dir <dir>]',
  browser: 'node packages/site-spec/src/ws21-run/cli.mjs browser [--evidence-dir <dir>] [--keep-all-screenshots]',
  ci: 'node packages/site-spec/src/ws21-run/cli.mjs ci [--out <file>]'
});

export class Ws21CliError extends Error {
  constructor(message) {
    super(message);
    this.name = 'Ws21CliError';
  }
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') {
      args.help = true;
      continue;
    }
    if (raw === '--json' || raw === '--keep-all-screenshots' || raw === '--no-screenshots') {
      args[raw.slice(2)] = true;
      continue;
    }
    if (raw === '--evidence-dir' || raw === '--out' || raw === '--expected-revision') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Ws21CliError('Missing value for ' + raw);
      args[raw.slice(2)] = value;
      index += 1;
      continue;
    }
    if (raw.startsWith('-')) throw new Ws21CliError('Unknown option: ' + raw);
    args._.push(raw);
  }
  return args;
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function readJson(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Ws21CliError('Missing file: ' + filePath);
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws21CliError('Invalid JSON: ' + filePath);
  }
}

async function verifyEvidence(evidenceDir, { requireAccepted = false } = {}) {
  const matrix = buildWs21Matrix();
  const reportPath = join(evidenceDir, 'browser-report.json');
  const reviewPath = join(evidenceDir, 'visual-review.json');
  const report = await readJson(reportPath);
  const review = await readJson(reviewPath);
  const reportValidation = validateWs21BrowserReport(report, {
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest
  });
  const reviewValidation = validateWs21VisualReview(review, { report });
  const fileErrors = [];
  // Verify retained screenshot files and contact sheets against recorded digests.
  for (const audit of report.audits ?? []) {
    if (audit.screenshot?.retained !== true) continue;
    const filePath = join(evidenceDir, audit.screenshot.path);
    let buffer;
    try {
      buffer = await readFile(filePath);
    } catch {
      fileErrors.push({ code: 'missing_retained_screenshot', path: audit.screenshot.path });
      continue;
    }
    if (buffer.byteLength !== audit.screenshot.bytes || sha256(buffer) !== audit.screenshot.sha256) {
      fileErrors.push({ code: 'retained_screenshot_digest_mismatch', path: audit.screenshot.path });
    }
  }
  for (const sheet of report.contactSheets ?? []) {
    const filePath = join(evidenceDir, sheet.path);
    let buffer;
    try {
      buffer = await readFile(filePath);
    } catch {
      fileErrors.push({ code: 'missing_contact_sheet', path: sheet.path });
      continue;
    }
    if (buffer.byteLength !== sheet.bytes || sha256(buffer) !== sheet.sha256) {
      fileErrors.push({ code: 'contact_sheet_digest_mismatch', path: sheet.path });
    }
  }
  const sheetManifest = await readJson(join(evidenceDir, 'contact-sheets', 'manifest.json'));
  for (const sheet of sheetManifest.sheets ?? []) {
    const recorded = (report.contactSheets ?? []).find(entry => entry.path === sheet.path);
    if (!recorded || recorded.sha256 !== sheet.sha256 || recorded.bytes !== sheet.bytes) {
      fileErrors.push({ code: 'contact_sheet_manifest_mismatch', path: sheet.path });
    }
  }
  const browserOk = reportValidation.ok;
  const reviewOk = reviewValidation.ok;
  const acceptance = evaluateWs21Acceptance({
    matrix,
    report,
    review,
    reportValidation,
    reviewValidation
  });
  const evidenceValid = browserOk && reviewOk && fileErrors.length === 0;
  const result = {
    schema: WS21_CLI_SCHEMA,
    version: WS21_CLI_VERSION,
    notice: WS21_NOTICE,
    command: requireAccepted ? 'gate' : 'verify',
    evidenceDir,
    evidenceValid,
    browserValidation: {
      ok: browserOk,
      reportDigest: reportValidation.reportDigest,
      errors: browserValidationErrors(reportValidation)
    },
    reviewValidation: {
      ok: reviewOk,
      status: reviewValidation.status,
      errors: reviewValidation.formattedErrors
    },
    fileErrors,
    acceptance,
    matrixDigest: matrix.matrixDigest,
    measuredCatalogRevision: matrix.catalogRevision
  };
  const exitCode = requireAccepted
    ? (evidenceValid && acceptance.ok ? 0 : 1)
    : (evidenceValid ? 0 : 1);
  return { result, exitCode };
}

function browserValidationErrors(validation) {
  return validation.errors.map(entry => entry.code + (entry.path ? ':' + entry.path : ''));
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const command = args._[0];
  if (args.help || !command) {
    console.log([
      'Usage: node packages/site-spec/src/ws21-run/cli.mjs <command> [options]',
      '',
      ...WS21_CLI_COMMANDS.map(id => '  ' + id.padEnd(8) + WS21_CLI_USAGE[id].replace(/^node \S+ \S+ /, '')),
      '',
      'Offline QA evidence and independent visual review; not accessibility certification.'
    ].join('\n'));
    return 0;
  }
  if (args._.length > 1) throw new Ws21CliError('Unexpected argument: ' + args._[1]);
  if (!WS21_CLI_COMMANDS.includes(command)) throw new Ws21CliError('Unknown command: ' + command);
  if (command === 'matrix') {
    const matrix = buildWs21Matrix();
    if (args.json) console.log(JSON.stringify(matrix, null, 2));
    else console.log(formatWs21MatrixSummary(matrix));
    return matrix.ok ? 0 : 1;
  }
  if (command === 'browser') {
    const forwarded = argv.slice(1);
    const result = spawnSync(process.execPath, [join(ROOT, 'packages/site-spec/test/ws21-run/browser-qa.mjs'), ...forwarded], {
      cwd: ROOT,
      stdio: 'inherit'
    });
    return result.status ?? 1;
  }
  if (command === 'ci') {
    const forwarded = argv.slice(1);
    const result = spawnSync(process.execPath, [join(HERE, 'run-checks.mjs'), ...forwarded], {
      cwd: ROOT,
      stdio: 'inherit'
    });
    return result.status ?? 1;
  }
  const evidenceDir = args['evidence-dir'] ? resolve(args['evidence-dir']) : DEFAULT_EVIDENCE_DIR;
  if (command === 'verify' || command === 'gate') {
    const { result, exitCode } = await verifyEvidence(evidenceDir, { requireAccepted: command === 'gate' });
    console.log(JSON.stringify({
      evidenceValid: result.evidenceValid,
      browserValidation: result.browserValidation,
      reviewValidation: result.reviewValidation,
      fileErrors: result.fileErrors,
      acceptance: result.acceptance,
      matrixDigest: result.matrixDigest,
      measuredCatalogRevision: result.measuredCatalogRevision
    }, null, 2));
    return exitCode;
  }
  return 0;
}

if (import.meta.url === new URL('file://' + process.argv[1]).href) {
  main().then(code => {
    process.exitCode = code;
  }).catch(error => {
    console.error(error instanceof Ws21CliError ? error.message : (error?.stack ?? String(error)));
    process.exitCode = 1;
  });
}

export { main, verifyEvidence };
