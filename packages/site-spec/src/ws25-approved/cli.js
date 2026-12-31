// WS25 offline CLI adapter (Node-only entry). Reads a local JSON brief and
// prints the adapted site-spec result. Requires explicit --enable to opt in to
// the WS23 native site-spec adapter config. Performs no network, provider,
// filesystem write, export or publication action.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { WS23_NATIVE_ADAPTER_DEFAULT_CONFIG } from '../ws23-verify/index.js';
import {
  WS25_CLI_SCHEMA,
  WS25_CLI_VERSION,
  WS25_NOTICE,
  adaptBriefToSiteSpec,
  Ws25AdapterError
} from './index.js';

function parseArgs(argv) {
  const args = { brief: null, enable: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--enable') {
      args.enable = true;
    } else if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--brief') {
      const value = argv[index + 1];
      if (typeof value !== 'string' || value.length === 0) throw new Error('--brief requires a JSON file path');
      args.brief = value;
      index += 1;
    } else {
      throw new Error('Unknown argument: ' + String(token).slice(0, 80));
    }
  }
  return args;
}

const usage = [
  'Usage: node packages/site-spec/src/ws25-approved/cli.js --brief <brief.json> [--enable]',
  '',
  'Without --enable the WS23 native site-spec adapter opt-in config is omitted,',
  'so the adapter refuses with adapter_disabled. With --enable it performs the',
  'offline manual/structured adaptation only; AI drafting is never invoked.',
  'The CLI prints JSON to stdout and writes no files.'
].join('\n');

function fail(code, message, errors = [], exitCode = 1) {
  const payload = {
    schema: WS25_CLI_SCHEMA,
    version: WS25_CLI_VERSION,
    notice: WS25_NOTICE,
    ok: false,
    code,
    message,
    errors
  };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  process.exitCode = exitCode;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    fail('invalid_arguments', error instanceof Error ? error.message : 'Invalid arguments', [], 2);
    return;
  }
  if (args.help) {
    process.stdout.write(usage + '\n');
    return;
  }
  if (!args.brief) {
    fail('brief_required', 'Provide --brief <brief.json>', [], 2);
    return;
  }
  let brief;
  try {
    const text = readFileSync(resolve(args.brief), 'utf8');
    brief = JSON.parse(text);
  } catch {
    fail('invalid_brief_file', 'Brief file could not be read as JSON', [], 2);
    return;
  }
  const config = args.enable
    ? { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
    : undefined;
  try {
    const result = await adaptBriefToSiteSpec(brief, { config });
    process.stdout.write(JSON.stringify({
      schema: WS25_CLI_SCHEMA,
      version: WS25_CLI_VERSION,
      notice: WS25_NOTICE,
      ok: true,
      result
    }, null, 2) + '\n');
  } catch (error) {
    if (error instanceof Ws25AdapterError) {
      fail(error.code, error.message, error.errors);
    } else {
      fail('unexpected_error', 'The WS25 adapter failed without exposing internal details', []);
    }
  }
}

await main();
