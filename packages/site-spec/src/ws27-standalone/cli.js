#!/usr/bin/env node
// WS27 offline CLI adapter (Node-only). Reads local JSON brief/input/host files
// and prints deterministic JSON. `export --out` writes brand-new source/static
// archives and a manifest directory; `clean-build` extracts the source archive
// to a fresh temp directory, runs its own build.mjs with a minimal environment
// and checks exact bytes against the static archive. Never calls an AI
// provider, never publishes and never contacts a central service.

import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS27_CLI_SCHEMA,
  WS27_CLI_VERSION,
  WS27_LIMITS,
  WS27_NOTICE,
  Ws27Error
} from './index.js';
import {
  createStandaloneExportFromRepository,
  verifyStaticArchiveThroughExistingZipContract
} from './repository.js';
import {
  verifyCleanBuildFromDirectory,
  writeStandaloneExportDirectory
} from './exporter.js';
import {
  WS25_CLI_SCHEMA,
  adaptManualBriefToSiteSpec
} from '../ws25-approved/index.js';
import { WS23_NATIVE_ADAPTER_DEFAULT_CONFIG } from '../ws23-verify/index.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_HOST_PATH = resolve(MODULE_DIR, './fixtures/host.json');
const DEFAULT_BRIEF_PATH = resolve(MODULE_DIR, '../ws25-approved/fixtures/sample-brief.json');

const USAGE = [
  'Usage:',
  '  node packages/site-spec/src/ws27-standalone/cli.js export --brief <brief.json> --host <host.json> [--enable] [--out <new-dir>]',
  '  node packages/site-spec/src/ws27-standalone/cli.js export --input <ws25-result.json> --host <host.json> [--enable] [--out <new-dir>]',
  '  node packages/site-spec/src/ws27-standalone/cli.js clean-build --dir <export-dir>',
  '  node packages/site-spec/src/ws27-standalone/cli.js demo [--host <host.json>] [--brief <brief.json>] [--out <new-dir>]',
  '',
  'All commands are offline. Export is not owner approval, publication or deployment.',
  'The static archive uses the existing static ZIP import/staging/publication contracts.'
].join('\n');

const VALUE_FLAGS = Object.freeze(['--brief', '--input', '--host', '--out', '--dir']);
const BOOLEAN_FLAGS = Object.freeze(['--enable', '--help', '-h']);

class CliUsageError extends Error {}

function parseArgs(argv) {
  const parsed = { help: false, enable: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      parsed.help = true;
      continue;
    }
    if (token === '--enable') {
      parsed.enable = true;
      continue;
    }
    if (VALUE_FLAGS.includes(token)) {
      const value = argv[index + 1];
      if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
        throw new CliUsageError(token + ' requires a value');
      }
      const key = token.slice(2);
      if (Object.hasOwn(parsed, key)) throw new CliUsageError('Duplicate flag: ' + token);
      parsed[key] = value;
      index += 1;
      continue;
    }
    throw new CliUsageError('Unknown argument; see --help');
  }
  return parsed;
}

async function readJsonFile(filePath, maxBytes) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new CliUsageError('A JSON file path is required');
  }
  let text;
  try {
    text = await readFile(resolve(filePath), 'utf8');
  } catch {
    throw new Ws27Error('invalid_input_file', 'Input file could not be read');
  }
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Ws27Error('invalid_input_file', 'Input JSON exceeds the size limit');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Ws27Error('invalid_input_file', 'Input file is not valid JSON');
  }
}

async function loadHost(parsed, { allowDefault = false } = {}) {
  let hostPath = parsed.host;
  if (hostPath === undefined) {
    if (!allowDefault) {
      throw new CliUsageError('--host <host.json> is required (trusted session/site/config context)');
    }
    hostPath = DEFAULT_HOST_PATH;
  }
  const host = await readJsonFile(hostPath, 32768);
  if (!host || typeof host !== 'object' || Array.isArray(host)) {
    throw new Ws27Error('invalid_host_file', 'Host file must contain a JSON object');
  }
  if (parsed.enable) {
    return {
      ...host,
      config: { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
    };
  }
  return host;
}

async function loadApprovedOutput(parsed, host, { allowDefault = false } = {}) {
  const hasBrief = parsed.brief !== undefined;
  const hasInput = parsed.input !== undefined;
  if (!hasBrief && !hasInput && allowDefault) {
    const brief = await readJsonFile(DEFAULT_BRIEF_PATH, WS27_LIMITS.maxSpecBytes);
    return adaptManualBriefToSiteSpec(brief, { config: host.config });
  }
  if (hasBrief === hasInput) {
    throw new CliUsageError('Provide exactly one of --brief <brief.json> or --input <ws25-result.json>');
  }
  if (hasBrief) {
    const brief = await readJsonFile(parsed.brief, WS27_LIMITS.maxSpecBytes);
    return adaptManualBriefToSiteSpec(brief, { config: host.config });
  }
  const loaded = await readJsonFile(parsed.input, WS27_LIMITS.maxSpecBytes);
  if (loaded && typeof loaded === 'object' && !Array.isArray(loaded) &&
    loaded.schema === WS25_CLI_SCHEMA && loaded.result && typeof loaded.result === 'object') {
    return loaded.result;
  }
  return loaded;
}

function summarizeBundle(bundle, written, existingContract) {
  return {
    schema: bundle.schema,
    version: bundle.version,
    ok: bundle.ok,
    notice: bundle.notice,
    approvedScope: bundle.approvedScope,
    adapter: bundle.adapter,
    source: bundle.source,
    importedZipSeparate: bundle.importedZipSeparate,
    offlineExport: true,
    approvalRecorded: false,
    publication: false,
    published: false,
    ownerApprovalRequired: true,
    centralServicesRequired: false,
    independentBuild: true,
    specDigest: bundle.specDigest,
    planDigest: bundle.planDigest,
    previewDigest: bundle.previewDigest,
    contentHash: bundle.contentHash,
    buildHash: bundle.buildHash,
    manifestDigest: bundle.manifestDigest,
    sourcePackage: {
      file: bundle.sourcePackage.file,
      format: bundle.sourcePackage.format,
      fileCount: bundle.sourcePackage.files.length,
      engineFileCount: bundle.sourcePackage.engineFiles.length,
      lockfile: bundle.sourcePackage.lockfile,
      archive: {
        sha256: bundle.sourcePackage.archive.sha256,
        bytes: bundle.sourcePackage.archive.size
      }
    },
    staticBuild: {
      file: bundle.staticBuild.file,
      format: bundle.staticBuild.format,
      fileCount: bundle.staticBuild.fileCount,
      totalBytes: bundle.staticBuild.totalBytes,
      files: bundle.staticBuild.files.map(file => ({
        path: file.path,
        sourcePath: file.sourcePath,
        sha256: file.sha256,
        bytes: file.bytes
      })),
      archive: {
        sha256: bundle.staticBuild.archive.sha256,
        bytes: bundle.staticBuild.archive.size
      }
    },
    sourceAllowlistCount: bundle.manifest.sourceAllowlist.length,
    staticAllowlist: bundle.manifest.staticAllowlist,
    commands: bundle.sourcePackage.commands,
    directory: written?.directory ?? null,
    writtenFiles: written?.files ?? null,
    existingStaticZipContract: existingContract
  };
}

function cliOutput(command, payload) {
  return JSON.stringify({
    schema: WS27_CLI_SCHEMA,
    version: WS27_CLI_VERSION,
    command,
    ...payload
  }, null, 2) + '\n';
}

async function exportCommand(parsed, options = {}) {
  const host = await loadHost(parsed, { allowDefault: options.allowDefault === true });
  const approvedOutput = await loadApprovedOutput(parsed, host, { allowDefault: options.allowDefault === true });
  const bundle = createStandaloneExportFromRepository({ host, approvedOutput });
  const existingContract = await verifyStaticArchiveThroughExistingZipContract(bundle);
  let written = null;
  if (parsed.out !== undefined) {
    written = await writeStandaloneExportDirectory({
      host,
      approvedOutput,
      outputDirectory: parsed.out
    });
  }
  return { bundle, written, existingContract };
}

async function cleanBuildCommand(parsed) {
  if (parsed.dir === undefined) {
    throw new CliUsageError('--dir <export-dir> is required');
  }
  return verifyCleanBuildFromDirectory(parsed.dir);
}

async function demoCommand(parsed) {
  let tempRoot = null;
  let result;
  try {
    let out = parsed.out;
    if (out === undefined) {
      tempRoot = await mkdtemp(join(tmpdir(), 'ws27-cli-demo-'));
      out = join(tempRoot, 'export');
    }
    const exported = await exportCommand({ ...parsed, out }, { allowDefault: true });
    const clean = await verifyCleanBuildFromDirectory(out);
    result = {
      exported: summarizeBundle(exported.bundle, exported.written, exported.existingContract),
      cleanBuild: clean,
      tempRemoved: tempRoot !== null
    };
  } finally {
    if (tempRoot !== null) await rm(tempRoot, { recursive: true, force: true });
  }
  return result;
}

export async function run(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (!command || command === '--help' || command === '-h') {
    if (!command) {
      throw new CliUsageError('A command is required; see --help');
    }
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const parsed = parseArgs(argv.slice(1));
  if (parsed.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (command === 'export') {
    const result = await exportCommand(parsed);
    process.stdout.write(cliOutput('export', summarizeBundle(result.bundle, result.written, result.existingContract)));
    return 0;
  }
  if (command === 'clean-build') {
    const clean = await cleanBuildCommand(parsed);
    process.stdout.write(cliOutput('clean-build', { ok: true, cleanBuild: clean }));
    return 0;
  }
  if (command === 'demo') {
    const demo = await demoCommand(parsed);
    process.stdout.write(cliOutput('demo', { ok: true, ...demo }));
    return 0;
  }
  throw new CliUsageError('Unknown command; see --help');
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  run().then(code => {
    process.exitCode = code;
  }).catch(error => {
    const code = typeof error?.code === 'string' ? error.code : 'unexpected_error';
    const message = error instanceof Error ? error.message : 'WS27 CLI failed';
    process.stdout.write(cliOutput('error', {
      ok: false,
      notice: WS27_NOTICE,
      error: {
        code,
        message: message.length > 240 ? message.slice(0, 240) : message,
        ...(Array.isArray(error?.errors) ? { errors: error.errors } : {})
      }
    }));
    process.exitCode = 1;
  });
}
