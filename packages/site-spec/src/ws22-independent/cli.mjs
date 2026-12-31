#!/usr/bin/env node
// WS22 CLI adapter (Node-only, M4 hub #313, work thread #383).
//
// Commands: review, verify, gate, performance, handoff, ci. Pure review,
// performance validation and handoff logic lives in the entry point; this
// adapter only collects local repository snapshots, reads/writes evidence files
// and spawns the measurement runner, CI recorder and existing commands.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS22_CLI_SCHEMA,
  WS22_CLI_VERSION,
  WS22_NOTICE
} from './contract.mjs';
import {
  buildWs22LandingPages,
  buildWs22ReleaseHandoff,
  buildWs22Review,
  formatWs22PerformanceSummary,
  formatWs22ReviewSummary,
  renderWs22ReleaseHandoffMarkdown,
  validateWs22PerformanceReport,
  validateWs22ReleaseHandoff,
  validateWs22ReviewReport
} from './index.mjs';
import { ws20 } from './repository.mjs';
import { collectRepositorySnapshot } from '../ws10-independent/repository.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const DEFAULT_EVIDENCE_DIR = join(ROOT, 'packages/site-spec/test/ws22-independent/evidence');
const PERFORMANCE_RUNNER = join(ROOT, 'packages/site-spec/test/ws22-independent/performance-qa.mjs');

export const WS22_CLI_COMMANDS = Object.freeze(['review', 'verify', 'gate', 'performance', 'handoff', 'ci']);
export const WS22_CLI_USAGE = Object.freeze({
  review: 'node packages/site-spec/src/ws22-independent/cli.mjs review [--evidence-dir <dir>] [--json]',
  verify: 'node packages/site-spec/src/ws22-independent/cli.mjs verify [--evidence-dir <dir>]',
  gate: 'node packages/site-spec/src/ws22-independent/cli.mjs gate [--evidence-dir <dir>]',
  performance: 'node packages/site-spec/src/ws22-independent/cli.mjs performance [--evidence-dir <dir>] [--runs <1-3>]',
  handoff: 'node packages/site-spec/src/ws22-independent/cli.mjs handoff [--evidence-dir <dir>] [--out <dir>] [--json]',
  ci: 'node packages/site-spec/src/ws22-independent/cli.mjs ci [--out <file>]'
});

export class Ws22CliError extends Error {
  constructor(message) {
    super(message);
    this.name = 'Ws22CliError';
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
    if (raw === '--json') {
      args.json = true;
      continue;
    }
    if (raw === '--evidence-dir' || raw === '--out') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Ws22CliError('Missing value for ' + raw);
      args[raw.slice(2)] = value;
      index += 1;
      continue;
    }
    if (raw.startsWith('-')) throw new Ws22CliError('Unknown option: ' + raw);
    args._.push(raw);
  }
  return args;
}

function readJsonFile(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function readTextFile(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

export function collectWs22Snapshot(root = ROOT) {
  const base = collectRepositorySnapshot({ root });
  const snapshotDir = join(root, 'packages/site-spec/test/ws20-local/snapshots');
  return {
    ...base,
    ws22: {
      ws20Snapshots: {
        registry: readJsonFile(join(root, 'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json')),
        catalogSummary: readJsonFile(join(snapshotDir, 'catalog-summary.snapshot.json')),
        previewConfig: readJsonFile(join(snapshotDir, 'preview-config.snapshot.json')),
        modulePreviews: readJsonFile(join(snapshotDir, 'module-previews.snapshot.json')),
        previewFiles: readJsonFile(join(snapshotDir, 'preview-files.snapshot.json'))
      },
      ws21Evidence: {
        browserReport: readJsonFile(join(root, 'packages/site-spec/test/ws21-run/evidence/browser-report.json')),
        visualReview: readJsonFile(join(root, 'packages/site-spec/test/ws21-run/evidence/visual-review.json'))
      }
    }
  };
}

export function readWs22Evidence(evidenceDir = DEFAULT_EVIDENCE_DIR) {
  const resolved = resolve(evidenceDir);
  return {
    evidenceDir: resolved,
    performanceReport: readJsonFile(join(resolved, 'performance-report.json')),
    reviewReport: readJsonFile(join(resolved, 'review-report.json')),
    handoff: readJsonFile(join(resolved, 'release-handoff.json')),
    handoffMarkdown: readTextFile(join(resolved, 'release-handoff.md'))
  };
}

function buildLiveReview(evidenceDir) {
  const snapshot = collectWs22Snapshot();
  const evidence = readWs22Evidence(evidenceDir);
  const review = buildWs22Review({ snapshot, performanceReport: evidence.performanceReport });
  return { snapshot, evidence, review };
}

export function verifyWs22Evidence(evidenceDir = DEFAULT_EVIDENCE_DIR) {
  const resolved = resolve(evidenceDir);
  const snapshot = collectWs22Snapshot();
  const evidence = readWs22Evidence(resolved);
  const errors = [];
  if (evidence.performanceReport === null) errors.push({ code: 'missing_performance_report', path: 'performance-report.json' });
  if (evidence.reviewReport === null) errors.push({ code: 'missing_review_report', path: 'review-report.json' });
  if (evidence.handoff === null) errors.push({ code: 'missing_release_handoff', path: 'release-handoff.json' });
  if (evidence.handoffMarkdown === null) errors.push({ code: 'missing_release_handoff_markdown', path: 'release-handoff.md' });

  let liveReview = null;
  let liveReviewError = null;
  if (evidence.performanceReport !== null) {
    try {
      liveReview = buildWs22Review({ snapshot, performanceReport: evidence.performanceReport });
    } catch (error) {
      liveReviewError = error instanceof Error ? error.message : String(error);
      errors.push({ code: 'live_review_failed', path: 'review', message: liveReviewError });
    }
  }

  const preview = ws20.composeWs20Preview();
  const landingPages = buildWs22LandingPages(preview);
  const performanceValidation = validateWs22PerformanceReport(evidence.performanceReport, {
    expectedCatalogRevision: liveReview?.catalogRevision,
    expectedMatrixDigest: liveReview?.matrixDigest,
    expectedLandingPages: landingPages
  });
  const reviewValidation = validateWs22ReviewReport(evidence.reviewReport, {
    expectedCatalogRevision: liveReview?.catalogRevision,
    expectedMatrixDigest: liveReview?.matrixDigest,
    performanceReport: evidence.performanceReport
  });
  const expectedHandoff = liveReview && evidence.performanceReport
    ? buildWs22ReleaseHandoff({ review: liveReview, performanceReport: evidence.performanceReport })
    : null;
  const handoffValidation = validateWs22ReleaseHandoff(evidence.handoff, {
    review: liveReview,
    performanceReport: evidence.performanceReport,
    expectedCatalogRevision: liveReview?.catalogRevision,
    expectedMatrixDigest: liveReview?.matrixDigest
  });
  const liveFresh = Boolean(liveReview && evidence.reviewReport && evidence.reviewReport.reviewDigest === liveReview.reviewDigest);
  const handoffFresh = Boolean(expectedHandoff && evidence.handoff && evidence.handoff.handoffDigest === expectedHandoff.handoffDigest);
  const markdownFresh = Boolean(expectedHandoff && evidence.handoffMarkdown === renderWs22ReleaseHandoffMarkdown(expectedHandoff));
  if (evidence.reviewReport && liveReview && !liveFresh) {
    errors.push({ code: 'stale_review_report', path: 'review-report.json', message: 'Committed review report does not match the live recomputed review' });
  }
  if (evidence.handoff && expectedHandoff && !handoffFresh) {
    errors.push({ code: 'stale_release_handoff', path: 'release-handoff.json', message: 'Committed release handoff does not match the live recomputed handoff' });
  }
  if (evidence.handoffMarkdown !== null && expectedHandoff && !markdownFresh) {
    errors.push({ code: 'stale_release_handoff_markdown', path: 'release-handoff.md', message: 'Committed release handoff Markdown does not match the rendered handoff' });
  }
  const evidenceValid = errors.length === 0 &&
    performanceValidation.ok && reviewValidation.ok && handoffValidation.ok && liveFresh && handoffFresh && markdownFresh;
  const ready = evidenceValid && liveReview?.ok === true && performanceValidation.targetMet === true &&
    handoffValidation.status === 'ready-for-owner-release-review';
  return {
    schema: WS22_CLI_SCHEMA,
    version: WS22_CLI_VERSION,
    notice: WS22_NOTICE,
    command: 'verify',
    evidenceDir: resolved,
    evidenceValid,
    readyForOwnerReleaseReview: ready,
    errors,
    performanceValidation: {
      ok: performanceValidation.ok,
      targetMet: performanceValidation.targetMet,
      performanceDigest: performanceValidation.performanceDigest,
      summary: performanceValidation.summary,
      exceptions: performanceValidation.exceptions,
      errors: performanceValidation.formattedErrors
    },
    reviewValidation: {
      ok: reviewValidation.ok,
      reviewDigest: reviewValidation.reviewDigest,
      errors: reviewValidation.formattedErrors
    },
    handoffValidation: {
      ok: handoffValidation.ok,
      status: handoffValidation.status,
      handoffDigest: handoffValidation.handoffDigest,
      errors: handoffValidation.formattedErrors
    },
    freshness: { liveFresh, handoffFresh, markdownFresh },
    liveReview: liveReview ? {
      ok: liveReview.ok,
      reviewDigest: liveReview.reviewDigest,
      summary: liveReview.summary,
      catalogRevision: liveReview.catalogRevision,
      matrixDigest: liveReview.matrixDigest
    } : null
  };
}

function usageText() {
  return [
    'Usage: node packages/site-spec/src/ws22-independent/cli.mjs <command> [options]',
    '',
    ...WS22_CLI_COMMANDS.map(id => '  ' + id.padEnd(12) + WS22_CLI_USAGE[id].replace(/^node \S+ \S+ /, '')),
    '',
    'Offline independent integration review, loopback performance evidence and owner release handoff; never self-approving.'
  ].join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === 'performance') {
    const result = spawnSync(process.execPath, [PERFORMANCE_RUNNER, ...argv.slice(1)], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, NODE_TEST_CONTEXT: '' }
    });
    return result.status ?? 1;
  }
  if (command === 'ci') {
    const result = spawnSync(process.execPath, [join(HERE, 'run-checks.mjs'), ...argv.slice(1)], {
      cwd: ROOT,
      stdio: 'inherit'
    });
    return result.status ?? 1;
  }
  const args = parseArgs(argv);
  const name = args._[0];
  if (args.help || !name) {
    console.log(usageText());
    return 0;
  }
  if (args._.length > 1) throw new Ws22CliError('Unexpected argument: ' + args._[1]);
  if (!WS22_CLI_COMMANDS.includes(name)) throw new Ws22CliError('Unknown command: ' + name);
  const evidenceDir = args['evidence-dir'] ? resolve(args['evidence-dir']) : DEFAULT_EVIDENCE_DIR;

  if (name === 'review') {
    const { review } = buildLiveReview(evidenceDir);
    console.log(args.json ? JSON.stringify(review, null, 2) : formatWs22ReviewSummary(review));
    return review.ok ? 0 : 1;
  }
  if (name === 'verify' || name === 'gate') {
    const result = verifyWs22Evidence(evidenceDir);
    const gate = name === 'gate';
    result.command = name;
    if (gate) {
      result.gate = {
        ok: result.readyForOwnerReleaseReview,
        status: result.readyForOwnerReleaseReview ? 'ready-for-owner-release-review' : 'blocked',
        acceptedCatalogRevision: result.readyForOwnerReleaseReview ? result.liveReview?.catalogRevision ?? null : null,
        measuredCatalogRevision: result.liveReview?.catalogRevision ?? null
      };
      console.log(JSON.stringify(result, null, 2));
      return result.gate.ok ? 0 : 1;
    }
    console.log(JSON.stringify(result, null, 2));
    return result.evidenceValid ? 0 : 1;
  }
  if (name === 'handoff') {
    const { review, evidence } = buildLiveReview(evidenceDir);
    const handoff = buildWs22ReleaseHandoff({ review, performanceReport: evidence.performanceReport });
    if (args.out) {
      const outDir = resolve(args.out);
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, 'release-handoff.json'), JSON.stringify(handoff, null, 2) + '\n', 'utf8');
      writeFileSync(join(outDir, 'release-handoff.md'), renderWs22ReleaseHandoffMarkdown(handoff), 'utf8');
    }
    if (args.json) {
      console.log(JSON.stringify(handoff, null, 2));
    } else {
      console.log([
        'WS22 release handoff: ' + handoff.status,
        'handoff digest: ' + handoff.handoffDigest,
        'review digest: ' + handoff.reviewDigest,
        'reviewer: ' + handoff.reviewer.identity,
        'performance: ' + handoff.performance?.status + ' · ' + formatWs22PerformanceSummary({
          summary: handoff.performance?.summary,
          pages: handoff.performance?.pages
        }).split('\n')[1],
        'owner release approval required: ' + handoff.ownerReleaseApprovalRequired,
        'accepted catalog revision: ' + (handoff.acceptedCatalogRevision?.ws20PreviewDigest ?? 'none'),
        handoff.blockers.length > 0 ? 'blockers: ' + handoff.blockers.map(entry => entry.code).join(', ') : 'blockers: none',
        WS22_NOTICE
      ].join('\n'));
    }
    return handoff.status === 'ready-for-owner-release-review' ? 0 : 1;
  }
  return 0;
}

if (import.meta.url === new URL('file://' + process.argv[1]).href) {
  main().then(code => {
    process.exitCode = code;
  }).catch(error => {
    console.error(error instanceof Ws22CliError ? error.message : (error?.stack ?? String(error)));
    process.exitCode = 1;
  });
}
