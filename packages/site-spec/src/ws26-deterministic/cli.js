#!/usr/bin/env node
// WS26 offline CLI adapter (Node-only). Reads local JSON brief/host/input files
// and prints deterministic JSON. `preview --out` writes a brand-new local
// preview directory (exclusive create) with exact files + preview-manifest.json;
// `--serve` reuses the existing WS6 loopback server on 127.0.0.1 only. Never
// calls a provider, exports through an approval sink or publishes anything.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  WS26_CLI_SCHEMA,
  WS26_CLI_VERSION,
  WS26_LIMITS,
  WS26_LOCAL_PREVIEW_NOTICE,
  WS26_NOTICE,
  generateExactPreview,
  verifyExactPreview,
  Ws26Error
} from './index.js';
import {
  serveLocalPreview,
  verifyLocalPreviewDirectory,
  writeLocalPreviewDirectory
} from './exporter.js';
import {
  WS25_CLI_SCHEMA,
  adaptManualBriefToSiteSpec,
  Ws25AdapterError
} from '../ws25-approved/index.js';
import { WS23_NATIVE_ADAPTER_DEFAULT_CONFIG } from '../ws23-verify/index.js';

const USAGE = [
  'Usage:',
  '  node packages/site-spec/src/ws26-deterministic/cli.js preview --brief <brief.json> --host <host.json> [--enable] [--out <new-dir>] [--serve] [--port 4173]',
  '  node packages/site-spec/src/ws26-deterministic/cli.js preview --input <ws25-result.json> --host <host.json> [--enable] [--out <new-dir>] [--serve] [--port 4173]',
  '  node packages/site-spec/src/ws26-deterministic/cli.js verify --brief <brief.json> --host <host.json> [--enable] --dir <preview-dir>',
  '  node packages/site-spec/src/ws26-deterministic/cli.js demo [--host <host.json>] [--out <new-dir>]',
  '',
  'All commands are offline except the loopback-only preview server bound to 127.0.0.1.',
  'Preview files are local only, not owner approval, export or publication.'
].join('\n');

const VALUE_FLAGS = Object.freeze([
  '--brief', '--input', '--host', '--out', '--dir', '--port'
]);
const BOOLEAN_FLAGS = Object.freeze(['--enable', '--serve', '--help', '-h']);

class CliUsageError extends Error {}

function parseArgs(argv) {
  const parsed = { help: false, enable: false, serve: false };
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
    if (token === '--serve') {
      parsed.serve = true;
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
    throw new Ws26Error('invalid_input_file', 'Input file could not be read');
  }
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Ws26Error('invalid_input_file', 'Input JSON exceeds the size limit');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Ws26Error('invalid_input_file', 'Input file is not valid JSON');
  }
}

async function loadHost(parsed) {
  if (parsed.host === undefined) {
    throw new CliUsageError('--host <host.json> is required (trusted session/site/config context)');
  }
  const host = await readJsonFile(parsed.host, WS26_LIMITS.maxHostBytes);
  if (!host || typeof host !== 'object' || Array.isArray(host)) {
    throw new Ws26Error('invalid_host_file', 'Host file must contain a JSON object');
  }
  if (parsed.enable) {
    return {
      ...host,
      config: { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
    };
  }
  return host;
}

async function loadApprovedOutput(parsed, host) {
  const hasBrief = parsed.brief !== undefined;
  const hasInput = parsed.input !== undefined;
  if (hasBrief === hasInput) {
    throw new CliUsageError('Provide exactly one of --brief <brief.json> or --input <ws25-result.json>');
  }
  if (hasBrief) {
    const brief = await readJsonFile(parsed.brief, WS26_LIMITS.maxBriefBytes);
    return adaptManualBriefToSiteSpec(brief, { config: host.config });
  }
  const loaded = await readJsonFile(parsed.input, WS26_LIMITS.maxSpecBytes);
  if (loaded && typeof loaded === 'object' && !Array.isArray(loaded) &&
    loaded.schema === WS25_CLI_SCHEMA && loaded.result && typeof loaded.result === 'object') {
    return loaded.result;
  }
  return loaded;
}

function summarizePreview(preview) {
  return {
    schema: preview.schema,
    version: preview.version,
    notice: preview.notice,
    approvedScope: preview.approvedScope,
    previewOnly: true,
    approvalRecorded: false,
    publication: false,
    ownerApprovalRequired: true,
    specDigest: preview.specDigest,
    planDigest: preview.planDigest,
    previewDigest: preview.digest,
    identityDigest: preview.identityDigest,
    manifestDigest: preview.manifestDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    counts: preview.manifest.counts,
    routes: preview.routes,
    assets: preview.assets,
    files: preview.manifest.files
  };
}

function cliOutput(command, payload) {
  return JSON.stringify({
    schema: WS26_CLI_SCHEMA,
    version: WS26_CLI_VERSION,
    command,
    ...payload
  }, null, 2) + '\n';
}

async function previewCommand(parsed) {
  const host = await loadHost(parsed);
  const approvedOutput = await loadApprovedOutput(parsed, host);
  let written = null;
  let preview;
  if (parsed.out !== undefined) {
    written = await writeLocalPreviewDirectory({
      host,
      approvedOutput,
      outputDirectory: parsed.out
    });
    preview = written.preview;
  } else {
    preview = generateExactPreview({ host, approvedOutput });
  }
  if (parsed.serve) {
    if (written === null) {
      throw new CliUsageError('--serve requires --out <new-dir> so the existing loopback server can serve exact preview files');
    }
    let port = 4173;
    if (parsed.port !== undefined) {
      port = Number(parsed.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new CliUsageError('Port must be between 1 and 65535');
      }
    }
    const serving = await serveLocalPreview({ directory: written.directory, port });
    const payload = {
      ok: true,
      notice: WS26_NOTICE,
      outputDirectory: written.directory,
      manifestFile: written.manifestFile,
      manifestDigest: written.manifestDigest,
      contentHash: written.contentHash,
      buildHash: written.buildHash,
      localPreview: WS26_LOCAL_PREVIEW_NOTICE,
      serve: {
        host: serving.host,
        port: serving.port,
        url: serving.url,
        notice: serving.notice
      },
      preview: summarizePreview(preview),
      manifest: preview.manifest
    };
    return { output: payload, keepAlive: serving.server };
  }
  const payload = {
    ok: true,
    notice: WS26_NOTICE,
    ...(written !== null ? {
      outputDirectory: written.directory,
      manifestFile: written.manifestFile,
      localPreview: WS26_LOCAL_PREVIEW_NOTICE
    } : {}),
    preview: summarizePreview(preview),
    manifest: preview.manifest
  };
  return { output: payload };
}

async function verifyCommand(parsed) {
  const host = await loadHost(parsed);
  if (parsed.dir === undefined) throw new CliUsageError('--dir <preview-dir> is required');
  const approvedOutput = await loadApprovedOutput(parsed, host);
  const result = await verifyLocalPreviewDirectory({
    host,
    approvedOutput,
    directory: parsed.dir
  });
  return {
    exitCode: result.ok ? 0 : 1,
    output: {
      ok: result.ok,
      notice: WS26_NOTICE,
      verification: result
    }
  };
}

async function demoCommand(parsed) {
  const hostPath = parsed.host ??
    fileURLToPath(new URL('./fixtures/host.json', import.meta.url));
  const briefPath = fileURLToPath(new URL('../ws25-approved/fixtures/sample-brief.json', import.meta.url));
  const host = await loadHost({ ...parsed, host: hostPath, enable: parsed.host ? parsed.enable : true });
  const brief = await readJsonFile(briefPath, WS26_LIMITS.maxBriefBytes);
  const approvedOutput = adaptManualBriefToSiteSpec(brief, { config: host.config });
  const first = generateExactPreview({ host, approvedOutput });
  const second = generateExactPreview({ host, approvedOutput });
  const verification = verifyExactPreview({ host, approvedOutput, preview: first });
  const reproducible = first.manifestDigest === second.manifestDigest &&
    first.buildHash === second.buildHash &&
    first.contentHash === second.contentHash &&
    first.previewManifestBytes === second.previewManifestBytes &&
    first.files.length === second.files.length &&
    first.files.every((file, index) => file.content === second.files[index].content);
  let written = null;
  if (parsed.out !== undefined) {
    written = await writeLocalPreviewDirectory({ host, approvedOutput, outputDirectory: parsed.out });
  }
  const ok = verification.ok && reproducible && second.ok;
  return {
    exitCode: ok ? 0 : 1,
    output: {
      ok,
      notice: WS26_NOTICE,
      reproducible,
      verificationOk: verification.ok,
      ...(written ? { outputDirectory: written.directory, localPreview: WS26_LOCAL_PREVIEW_NOTICE } : {}),
      preview: summarizePreview(first),
      manifest: first.manifest
    }
  };
}

export async function runCli(argv = process.argv.slice(2), io = {
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text)
}) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    io.stdout(USAGE + '\n');
    return args.length === 0 ? 2 : 0;
  }
  const command = args[0];
  if (!['preview', 'verify', 'demo'].includes(command)) {
    io.stderr('WS26 CLI error: Unknown command: ' + command + '\n' + USAGE + '\n');
    return 2;
  }
  try {
    const parsed = parseArgs(args.slice(1));
    if (parsed.help) {
      io.stdout(USAGE + '\n');
      return 0;
    }
    let result;
    if (command === 'preview') result = await previewCommand(parsed);
    else if (command === 'verify') result = await verifyCommand(parsed);
    else result = await demoCommand(parsed);
    io.stdout(cliOutput(command, result.output));
    return result.exitCode ?? 0;
  } catch (error) {
    if (error instanceof CliUsageError) {
      const payload = {
        ok: false,
        code: 'invalid_arguments',
        message: error.message,
        errors: []
      };
      io.stdout(cliOutput(command, payload));
      return 2;
    }
    if (error instanceof Ws26Error || error instanceof Ws25AdapterError) {
      const payload = {
        ok: false,
        code: error.code,
        message: error.message,
        errors: error.errors ?? []
      };
      io.stdout(cliOutput(command, payload));
      return 1;
    }
    const payload = {
      ok: false,
      code: 'unexpected_error',
      message: 'The WS26 CLI failed without exposing internal details',
      errors: []
    };
    io.stdout(cliOutput(command, payload));
    return 1;
  }
}

function isDirectRun() {
  return Boolean(process.argv[1]) &&
    pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
}

if (isDirectRun()) {
  runCli(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  }).catch(() => {
    process.stderr.write('WS26 CLI error: unexpected failure\n');
    process.exitCode = 1;
  });
}
