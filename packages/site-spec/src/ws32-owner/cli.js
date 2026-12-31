#!/usr/bin/env node
// WS32 offline owner acceptance gate CLI (Node-only).
//
// Commands:
//   review (--bundle <ws31-bundle-dir> | --handoff <ws31-handoff.json>) [--out <new-dir>]
//          [--root <repo-root>] [--expected-commit <sha>]
//   record (--bundle <dir> | --handoff <file>) --review <review.json> --decision <decision.json>
//          [--out <new-dir>] [--root <repo-root>] [--expected-commit <sha>]
//          [--expected-handoff-digest <digest>] [--expected-review-digest <digest>]
//   verify --out <decision-bundle-dir> [--bundle <dir> | --handoff <file>]
//          [--root <repo-root>] [--expected-commit <sha>] [--expected-handoff-digest <digest>]
//          [--expected-review-digest <digest>] [--expected-record-digest <digest>]
//   --help / -h
//
// No network, provider, publication, deployment, provisioning, spend, OAuth
// scope change, pilot start, release issue creation or release-matrix edit is
// performed.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WS32_CLI_SCHEMA,
  WS32_CLI_VERSION,
  WS32_ERROR_CODES
} from './contract.js';
import { reviewWs32Artifact } from './runner.js';
import { assertNewWs32OutputDirectory, recordWs32Decision, writeWs32ReviewPacket } from './recorder.js';
import { verifyWs32DecisionBundle } from './verify.js';

const USAGE = [
  'Usage:',
  '  node packages/site-spec/src/ws32-owner/cli.js review --bundle <ws31-bundle-dir> [--out <new-directory>] [--expected-commit <sha>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws32-owner/cli.js review --handoff <ws31-handoff.json> [--out <new-directory>] [--expected-commit <sha>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws32-owner/cli.js record --bundle <ws31-bundle-dir> --review <review.json> --decision <decision.json> [--out <new-directory>] [--expected-commit <sha>] [--expected-handoff-digest <digest>] [--expected-review-digest <digest>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws32-owner/cli.js record --handoff <ws31-handoff.json> --review <review.json> --decision <decision.json> [--out <new-directory>]',
  '  node packages/site-spec/src/ws32-owner/cli.js verify --out <decision-bundle-dir> [--bundle <ws31-bundle-dir> | --handoff <ws31-handoff.json>] [--expected-commit <sha>] [--expected-handoff-digest <digest>] [--expected-review-digest <digest>] [--expected-record-digest <digest>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws32-owner/cli.js --help',
  '',
  'Offline owner acceptance gate only: records a separate owner-supplied decision for an exact',
  'WS31 artifact. No auto-promotion, deployment, publication, provider call, spend, OAuth scope',
  'broadening, pilot start, release issue creation or distribution/release-matrix.json change.',
  'A separate release issue is drafted only when the owner decision explicitly requests it.'
].join('\n');

const VALUE_FLAGS = new Set([
  '--root',
  '--bundle',
  '--handoff',
  '--review',
  '--decision',
  '--out',
  '--expected-commit',
  '--expected-handoff-digest',
  '--expected-review-digest',
  '--expected-record-digest'
]);
const BOOLEAN_FLAGS = new Set(['--help', '-h']);

class CliUsageError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.isUsage = true;
  }
}

function parseArgs(argv) {
  const parsed = {
    command: null,
    help: false,
    root: undefined,
    bundle: undefined,
    handoff: undefined,
    review: undefined,
    decision: undefined,
    out: undefined,
    expectedCommit: undefined,
    expectedHandoffDigest: undefined,
    expectedReviewDigest: undefined,
    expectedRecordDigest: undefined
  };
  const tokens = [...argv];
  if (tokens.length > 0 && !tokens[0].startsWith('-')) parsed.command = tokens.shift();
  const seen = new Set();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (BOOLEAN_FLAGS.has(token)) {
      parsed.help = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const value = tokens[index + 1];
      if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
        throw new CliUsageError(WS32_ERROR_CODES.invalidOptions, token + ' requires a value');
      }
      if (seen.has(token)) {
        throw new CliUsageError(WS32_ERROR_CODES.invalidOptions, token + ' may only be provided once');
      }
      seen.add(token);
      if (token === '--root') parsed.root = value;
      else if (token === '--bundle') parsed.bundle = value;
      else if (token === '--handoff') parsed.handoff = value;
      else if (token === '--review') parsed.review = value;
      else if (token === '--decision') parsed.decision = value;
      else if (token === '--out') parsed.out = value;
      else if (token === '--expected-commit') parsed.expectedCommit = value;
      else if (token === '--expected-handoff-digest') parsed.expectedHandoffDigest = value;
      else if (token === '--expected-review-digest') parsed.expectedReviewDigest = value;
      else if (token === '--expected-record-digest') parsed.expectedRecordDigest = value;
      index += 1;
      continue;
    }
    throw new CliUsageError(WS32_ERROR_CODES.unknownOption, 'Unknown argument: ' + token.slice(0, 80));
  }
  if (parsed.help) return parsed;
  if (parsed.command === null) throw new CliUsageError(WS32_ERROR_CODES.unknownCommand, 'A command is required: review, record or verify');
  if (!['review', 'record', 'verify'].includes(parsed.command)) {
    throw new CliUsageError(WS32_ERROR_CODES.unknownCommand, 'Unknown command: ' + parsed.command.slice(0, 80));
  }
  if (parsed.command === 'verify') {
    if (parsed.bundle !== undefined && parsed.handoff !== undefined) {
      throw new CliUsageError(WS32_ERROR_CODES.artifactConflict, 'verify accepts either --bundle or --handoff, not both');
    }
  } else if ((parsed.bundle !== undefined) === (parsed.handoff !== undefined)) {
    throw new CliUsageError(WS32_ERROR_CODES.artifactRequired, 'Provide exactly one of --bundle or --handoff');
  }
  if (parsed.command === 'review') {
    for (const [name, value] of [['review', parsed.review], ['decision', parsed.decision], ['expectedHandoffDigest', parsed.expectedHandoffDigest], ['expectedReviewDigest', parsed.expectedReviewDigest], ['expectedRecordDigest', parsed.expectedRecordDigest]]) {
      if (value !== undefined) throw new CliUsageError(WS32_ERROR_CODES.unknownOption, 'review does not accept ' + name);
    }
  }
  if (parsed.command === 'record') {
    if (parsed.review === undefined) throw new CliUsageError(WS32_ERROR_CODES.invalidOptions, 'record requires --review <review.json>');
    if (parsed.decision === undefined) throw new CliUsageError(WS32_ERROR_CODES.invalidOptions, 'record requires --decision <decision.json>');
    if (parsed.expectedRecordDigest !== undefined) throw new CliUsageError(WS32_ERROR_CODES.unknownOption, 'record does not accept expectedRecordDigest');
  }
  if (parsed.command === 'verify') {
    if (parsed.out === undefined) throw new CliUsageError(WS32_ERROR_CODES.outputRequired, 'verify requires --out <decision-bundle-dir>');
    for (const [name, value] of [['review', parsed.review], ['decision', parsed.decision]]) {
      if (value !== undefined) throw new CliUsageError(WS32_ERROR_CODES.unknownOption, 'verify does not accept --' + name);
    }
  }
  return parsed;
}

function errorPayload(error) {
  return {
    schema: WS32_CLI_SCHEMA,
    version: WS32_CLI_VERSION,
    ok: false,
    error: {
      code: typeof error?.code === 'string' && error.code.length > 0 ? error.code : WS32_ERROR_CODES.unexpectedError,
      message: typeof error?.message === 'string' ? error.message.slice(0, 500) : 'WS32 command failed'
    }
  };
}

export async function runCli(argv = process.argv.slice(2), io = {
  stdout: process.stdout,
  stderr: process.stderr
}) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    io.stdout.write(JSON.stringify(errorPayload(error), null, 2) + '\n');
    return 1;
  }
  if (parsed.help) {
    io.stdout.write(USAGE + '\n');
    return 0;
  }
  try {
    if (parsed.command === 'review') {
      if (parsed.out !== undefined) {
        await assertNewWs32OutputDirectory(parsed.out);
      }
      const review = await reviewWs32Artifact({
        root: parsed.root,
        bundleDirectory: parsed.bundle,
        handoffPath: parsed.handoff,
        expectedCommit: parsed.expectedCommit
      });
      if (review.ok && parsed.out !== undefined) {
        await writeWs32ReviewPacket({ review, outputDirectory: parsed.out });
      }
      io.stdout.write(JSON.stringify(review, null, 2) + '\n');
      return review.ok ? 0 : 1;
    }
    if (parsed.command === 'record') {
      if (parsed.out !== undefined) {
        await assertNewWs32OutputDirectory(parsed.out);
      }
      const result = await recordWs32Decision({
        root: parsed.root,
        bundleDirectory: parsed.bundle,
        handoffPath: parsed.handoff,
        reviewPath: parsed.review,
        decisionPath: parsed.decision,
        outputDirectory: parsed.out,
        expectedCommit: parsed.expectedCommit,
        expectedHandoffDigest: parsed.expectedHandoffDigest,
        expectedReviewDigest: parsed.expectedReviewDigest
      });
      io.stdout.write(JSON.stringify(result, null, 2) + '\n');
      return result.ok ? 0 : 1;
    }
    const result = await verifyWs32DecisionBundle({
      directory: parsed.out,
      root: parsed.root,
      bundleDirectory: parsed.bundle,
      handoffPath: parsed.handoff,
      expectedCommit: parsed.expectedCommit,
      expectedHandoffDigest: parsed.expectedHandoffDigest,
      expectedReviewDigest: parsed.expectedReviewDigest,
      expectedRecordDigest: parsed.expectedRecordDigest
    });
    io.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return result.ok ? 0 : 1;
  } catch (error) {
    const payload = errorPayload(error);
    if (error?.detail?.formattedErrors) {
      payload.error.formattedErrors = error.detail.formattedErrors.slice(0, 10);
    }
    io.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    return 1;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli().then(code => {
    process.exitCode = code;
  });
}
