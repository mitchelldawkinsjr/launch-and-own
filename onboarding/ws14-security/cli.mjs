#!/usr/bin/env node
// WS14 — command line entry point.
//
//   node onboarding/ws14-security/cli.mjs --list
//   node onboarding/ws14-security/cli.mjs --scan [--json]
//   node onboarding/ws14-security/cli.mjs --report tests/ws14-security/report.json
//
// The probe run itself needs the in-process mock providers and lives in
// `tests/ws14-security/run.mjs`. This CLI exists so a release job can inspect
// the categories and re-run the static independence scan without the harness.

import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import {
  REQUIRED_CATEGORY_IDS,
  THREAT_CATEGORIES
} from './criteria.mjs';
import { scanIndependence } from './independence.mjs';
import { buildSecurityReview, isSecurityReviewError } from './review.mjs';
import { formatReview, reviewExitCode } from './report.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', '.wrangler', 'dist', 'coverage']);
// Every directory the onboarding Worker's import graph can reach. The walk
// resolves every relative import and fails on one it cannot resolve, so
// supplying fewer roots than the graph can leave through would fail closed —
// which is the point — but a release scan must see the whole real graph.
const SOURCE_DIRS = Object.freeze([
  'src',
  'onboarding',
  'pipeline',
  'imported',
  'assistant',
  'site',
  'integration',
  join('tests', 'ws14-security')
]);

async function collectSourceFiles(root) {
  const files = [];
  async function walk(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
        continue;
      }
      if (!/\.(?:mjs|js|jsonc|json)$/.test(entry.name)) continue;
      const info = await stat(path);
      // Large enough for the generated asset sources the onboarding Worker
      // really imports; a smaller cap would silently hide a reachable module.
      if (info.size > 4 * 1024 * 1024) continue;
      files.push({
        path: path.slice(root.length + 1),
        text: await readFile(path, 'utf8')
      });
    }
  }
  for (const directory of SOURCE_DIRS) await walk(join(root, directory));
  return files;
}

function printList() {
  for (const category of THREAT_CATEGORIES) {
    process.stdout.write(category.id + '  ' + category.label + '\n');
    process.stdout.write('  ' + category.requirement + '\n');
    process.stdout.write('  minimum passing probes: ' + category.minimumProbes + '\n\n');
  }
  process.stdout.write('categories: ' + REQUIRED_CATEGORY_IDS.length + '\n');
}

async function runScan(root, json) {
  const files = await collectSourceFiles(root);
  const scan = scanIndependence({ files });
  if (json) {
    process.stdout.write(JSON.stringify(scan, null, 2) + '\n');
  } else {
    process.stdout.write('Independence scan: ' + (scan.ok ? 'PASS' : 'FAIL') + '\n');
    for (const check of scan.checks) {
      process.stdout.write('  ' + (check.ok ? 'ok  ' : 'FAIL') + ' ' + check.id +
        ' — ' + check.detail + '\n');
    }
    process.stdout.write('  scanned ' + scan.scanned.files + ' file(s); shared path ' +
      scan.scanned.sharedPath + '\n');
  }
  return scan.ok ? 0 : 1;
}

async function readReport(path) {
  const text = await readFile(path, 'utf8');
  const parsed = JSON.parse(text);
  // Validate through the same review builder path: a report must carry the
  // complete probe and independence records, not just a verdict string.
  const rebuilt = buildSecurityReview({
    probes: parsed.probes,
    independence: parsed.independence,
    generatedAt: parsed.generatedAt
  });
  return rebuilt;
}

async function main(argv) {
  const args = argv.slice(2);
  const root = resolve(args.find(arg => arg.startsWith('--root='))?.slice('--root='.length) ?? '.');
  if (args.includes('--help') || args.length === 0) {
    process.stdout.write('usage: cli.mjs --list | --scan [--json] | --report <review.json>\n');
    return 0;
  }
  if (args.includes('--list')) {
    printList();
    return 0;
  }
  if (args.includes('--scan')) {
    return runScan(root, args.includes('--json'));
  }
  const reportIndex = args.indexOf('--report');
  if (reportIndex >= 0) {
    const path = args[reportIndex + 1];
    if (!path) {
      process.stderr.write('--report needs a path\n');
      return 2;
    }
    const review = await readReport(path);
    process.stdout.write(formatReview(review));
    return reviewExitCode(review);
  }
  process.stderr.write('unknown arguments: ' + args.join(' ') + '\n');
  return 2;
}

main(process.argv).then(code => {
  process.exitCode = code;
}).catch(error => {
  if (isSecurityReviewError(error)) {
    process.stderr.write(error.code + ': ' + error.message + '\n');
    process.exitCode = 1;
    return;
  }
  process.stderr.write(String(error && error.stack ? error.stack : error) + '\n');
  process.exitCode = 1;
});
