#!/usr/bin/env node
// WS23 CLI adapter (Node-only, M5 hub #313, workstream BC).
//
// Commands: verify, map, adapter, rollback. Offline and read-only: collects
// local repository/evidence snapshots, prints WS23 verification/adapter/rollback
// JSON and never calls a provider, writes files, exports or mutates anything.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS23_BOUNDARY_DIGESTS,
  WS23_CLI_SCHEMA,
  WS23_CLI_VERSION,
  WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
  WS23_NOTICE,
  WS23_ROLLBACK_PLAN
} from './contract.js';
import {
  buildWs23VerificationReport,
  evaluateBoundaryMap,
  evaluateRollbackPlan,
  formatWs23VerificationSummary
} from './verify.js';
import { resolveNativeSiteSpecAdapter } from './adapter.js';
import { collectWs22Snapshot } from '../ws22-independent/cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const WS23_ROOT = resolve(HERE, '../../../..');
const EVIDENCE_RELATIVE = 'packages/site-spec/test/ws22-independent/evidence';

export const WS23_CLI_COMMANDS = Object.freeze(['verify', 'map', 'adapter', 'rollback']);

export const WS23_CLI_USAGE = Object.freeze({
  verify: 'node packages/site-spec/src/ws23-verify/cli.js verify [--m2-proof <file> --m2-acceptance <file> --commit <40-hex> --digest <64-hex>] [--m4-approval <file>] [--summary]',
  map: 'node packages/site-spec/src/ws23-verify/cli.js map',
  adapter: 'node packages/site-spec/src/ws23-verify/cli.js adapter [--enable] [--source site-spec|imported-zip]',
  rollback: 'node packages/site-spec/src/ws23-verify/cli.js rollback'
});

export class Ws23CliError extends Error {
  constructor(message) {
    super(message);
    this.name = 'Ws23CliError';
  }
}

function parseArgs(argv) {
  const args = { _: [] };
  const valueFlags = new Set(['--source', '--m2-proof', '--m2-acceptance', '--m4-approval', '--commit', '--digest']);
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') {
      args.help = true;
      continue;
    }
    if (raw === '--json' || raw === '--enable' || raw === '--summary') {
      args[raw.slice(2)] = true;
      continue;
    }
    if (valueFlags.has(raw)) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Ws23CliError('Missing value for ' + raw);
      args[raw.slice(2)] = value;
      index += 1;
      continue;
    }
    if (raw.startsWith('-')) throw new Ws23CliError('Unknown option: ' + raw);
    args._.push(raw);
  }
  return args;
}

function readTextFile(filePath) {
  try {
    return readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readJsonFile(filePath) {
  const text = readTextFile(filePath);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseJsonc(text) {
  if (typeof text !== 'string' || text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    let output = '';
    let inString = false;
    let escaped = false;
    let index = 0;
    while (index < text.length) {
      const char = text[index];
      const next = text[index + 1];
      if (inString) {
        output += char;
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        index += 1;
        continue;
      }
      if (char === '"') {
        inString = true;
        output += char;
        index += 1;
        continue;
      }
      if (char === '/' && next === '/') {
        while (index < text.length && text[index] !== '\n') index += 1;
        continue;
      }
      if (char === '/' && next === '*') {
        index += 2;
        while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
        index += 2;
        continue;
      }
      output += char;
      index += 1;
    }
    try {
      return JSON.parse(output);
    } catch {
      return null;
    }
  }
}

function loadRequiredJsonFlag(filePath, label) {
  if (typeof filePath !== 'string' || filePath.length === 0) throw new Ws23CliError('A ' + label + ' path is required');
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) throw new Ws23CliError('Cannot read ' + label + ' file: ' + filePath);
  const value = readJsonFile(resolved);
  if (value === null) throw new Ws23CliError('Invalid JSON in ' + label + ' file: ' + filePath);
  return value;
}

export function collectWs23Snapshot(root = WS23_ROOT, options = {}) {
  const base = resolve(root);
  const files = {};
  for (const relativePath of Object.keys(WS23_BOUNDARY_DIGESTS)) {
    const absolute = join(base, relativePath);
    if (!existsSync(absolute)) {
      files[relativePath] = { exists: false, sha256: null, bytes: 0, text: null };
      continue;
    }
    const buffer = readFileSync(absolute);
    files[relativePath] = {
      exists: true,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      bytes: buffer.byteLength,
      text: buffer.toString('utf8')
    };
  }
  const worker = readTextFile(join(base, 'onboarding/worker.mjs')) ?? '';
  const wranglerRaw = readTextFile(join(base, 'onboarding/wrangler.jsonc')) ?? '';
  const releaseMatrixRaw = readTextFile(join(base, 'distribution/release-matrix.json')) ?? '';
  const production = {
    worker,
    wranglerRaw,
    wrangler: parseJsonc(wranglerRaw),
    releaseMatrixRaw,
    releaseMatrix: parseJsonc(releaseMatrixRaw),
    router: readTextFile(join(base, 'packages/site-spec/src/router.mjs')) ?? '',
    packageConfig: readTextFile(join(base, 'packages/site-spec/config.mjs')) ?? ''
  };
  const docs = {
    'm2-wiring': readTextFile(join(base, 'docs/M2_ENGINE_WIRING.md')) ?? '',
    'm4-wiring': readTextFile(join(base, 'docs/M4_WEBSITE_WIRING.md')) ?? ''
  };
  const evidenceDir = join(base, EVIDENCE_RELATIVE);
  const m4 = {
    performanceReport: readJsonFile(join(evidenceDir, 'performance-report.json')),
    reviewReport: readJsonFile(join(evidenceDir, 'review-report.json')),
    handoff: readJsonFile(join(evidenceDir, 'release-handoff.json')),
    handoffMarkdown: readTextFile(join(evidenceDir, 'release-handoff.md'))
  };
  if (options.approvalPath !== undefined) m4.ownerApproval = loadRequiredJsonFlag(options.approvalPath, 'M4 owner approval');
  const m2 = {};
  if (options.proofPath !== undefined) m2.proof = loadRequiredJsonFlag(options.proofPath, 'M2 proof');
  if (options.acceptancePath !== undefined) m2.ownerAcceptance = loadRequiredJsonFlag(options.acceptancePath, 'M2 owner acceptance');
  if (options.expectedCommit !== undefined) m2.expectedCommit = options.expectedCommit;
  if (options.expectedProofDigest !== undefined) m2.expectedProofDigest = options.expectedProofDigest;
  let ws22Snapshot = null;
  try {
    ws22Snapshot = collectWs22Snapshot(base);
  } catch {
    ws22Snapshot = null;
  }
  return { files, production, docs, m2, m4, ws22Snapshot };
}

function usageText() {
  return [
    'Usage: node packages/site-spec/src/ws23-verify/cli.js <command> [options]',
    '',
    ...WS23_CLI_COMMANDS.map(id => '  ' + id.padEnd(9) + WS23_CLI_USAGE[id].replace(/^node \S+ \S+ /, '')),
    '',
    WS23_NOTICE
  ].join('\n');
}

export function runWs23Command(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const name = args._[0];
  if (args.help || !name) {
    console.log(usageText());
    return 0;
  }
  if (args._.length > 1) throw new Ws23CliError('Unexpected argument: ' + args._[1]);
  if (!WS23_CLI_COMMANDS.includes(name)) throw new Ws23CliError('Unknown command: ' + name);

  if (name === 'verify') {
    const snapshot = collectWs23Snapshot(WS23_ROOT, {
      proofPath: args['m2-proof'],
      acceptancePath: args['m2-acceptance'],
      approvalPath: args['m4-approval'],
      expectedCommit: args.commit,
      expectedProofDigest: args.digest
    });
    const report = buildWs23VerificationReport({ snapshot });
    if (args.summary) {
      console.log(formatWs23VerificationSummary(report));
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    return report.ok ? 0 : 1;
  }

  if (name === 'map') {
    const snapshot = collectWs23Snapshot(WS23_ROOT);
    const map = evaluateBoundaryMap(snapshot);
    console.log(JSON.stringify(map, null, 2));
    return map.ok ? 0 : 1;
  }

  if (name === 'adapter') {
    const input = {};
    if (args.enable) input.config = { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true };
    if (args.source !== undefined) input.source = args.source;
    const resolution = resolveNativeSiteSpecAdapter(input);
    console.log(JSON.stringify({
      schema: WS23_CLI_SCHEMA,
      version: WS23_CLI_VERSION,
      command: 'adapter',
      notice: WS23_NOTICE,
      ...resolution
    }, null, 2));
    return resolution.ok ? 0 : 1;
  }

  if (name === 'rollback') {
    const snapshot = collectWs23Snapshot(WS23_ROOT);
    const boundaries = evaluateBoundaryMap(snapshot);
    const validation = evaluateRollbackPlan(WS23_ROLLBACK_PLAN);
    const ok = validation.ok && boundaries.ok;
    console.log(JSON.stringify({
      schema: WS23_CLI_SCHEMA,
      version: WS23_CLI_VERSION,
      command: 'rollback',
      notice: WS23_NOTICE,
      ok,
      rollbackPlan: WS23_ROLLBACK_PLAN,
      validation,
      boundaries: {
        ok: boundaries.ok,
        boundaryCount: boundaries.boundaryCount,
        boundaryFileCount: boundaries.boundaryFileCount,
        productionIsolationOk: boundaries.productionIsolation.ok,
        errors: boundaries.errors
      }
    }, null, 2));
    return ok ? 0 : 1;
  }
  return 1;
}

export function main(argv = process.argv.slice(2)) {
  try {
    return runWs23Command(argv);
  } catch (error) {
    console.error(error instanceof Ws23CliError ? error.message : (error?.stack ?? String(error)));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
