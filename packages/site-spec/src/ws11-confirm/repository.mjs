#!/usr/bin/env node
// WS11 Node-only repository evidence adapter (hub #313).
//
// Reads the existing M2 fixture, test, package and CI layout without writing,
// network access or provider calls. Pure convention/plan decisions stay in the
// sibling core modules.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS11_FOUNDATION_EXPECTATIONS,
  WS11_REPOSITORY_EVIDENCE_SCHEMA,
  WS11_REPOSITORY_EVIDENCE_VERSION,
  WS11_STREAM_PATHS
} from './contract.mjs';
import {
  validateStreamPathAssignments
} from './variants.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const WS11_REPOSITORY_ROOT = resolve(HERE, '../../../..');

const M2_SLICES = Object.freeze([
  { id: 'WS5', slug: 'ws5-implement', testDir: 'packages/site-spec/test/ws5-implement' },
  { id: 'WS6', slug: 'ws6-implement', testDir: 'packages/site-spec/test/ws6-implement' },
  { id: 'WS7', slug: 'ws7-implement', testDir: 'packages/site-spec/test/ws7-implement' },
  { id: 'WS8', slug: 'ws8-implement', testDir: 'packages/site-spec/test/ws8-implement' },
  { id: 'WS9', slug: 'ws9-compose', testDir: 'packages/site-spec/test/ws9-compose' },
  { id: 'WS10', slug: 'ws10-independent', testDir: 'packages/site-spec/test/ws10-independent' }
]);

const NODE_ADAPTER_FILES = new Set([
  'cli.mjs',
  'demo.mjs',
  'repository.mjs',
  'run-checks.mjs',
  'browser-evidence.mjs'
]);

function readText(root, relativePath) {
  try {
    return readFileSync(join(root, relativePath), 'utf8');
  } catch {
    return '';
  }
}

function readJson(root, relativePath) {
  const text = readText(root, relativePath);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function walkFiles(root, relativeDir, predicate = () => true) {
  const start = join(root, relativeDir);
  if (!existsSync(start)) return [];
  const out = [];
  const visit = absolute => {
    let stats;
    try {
      stats = statSync(absolute);
    } catch {
      return;
    }
    if (stats.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        if (name === 'node_modules' || name === '.git') continue;
        visit(join(absolute, name));
      }
      return;
    }
    if (!stats.isFile()) return;
    const relativePath = relative(root, absolute).split(sep).join('/');
    if (predicate(relativePath, absolute)) out.push(relativePath);
  };
  visit(start);
  return out.sort();
}

function check(id, ok, detail) {
  return Object.freeze({ id, ok: Boolean(ok), detail });
}

export function collectRepositoryEvidence(root = WS11_REPOSITORY_ROOT) {
  const checks = [];

  const missingSlices = [];
  for (const slice of M2_SLICES) {
    const sourceDir = 'packages/site-spec/src/' + slice.slug;
    const hasSource = existsSync(join(root, sourceDir, 'index.mjs')) &&
      existsSync(join(root, sourceDir, 'README.md'));
    const tests = walkFiles(root, slice.testDir, path => path.endsWith('.test.mjs'));
    if (!hasSource || tests.length === 0) missingSlices.push(slice.id);
  }
  checks.push(check(
    'm2-slices-layout',
    missingSlices.length === 0,
    missingSlices.length === 0
      ? 'WS5-WS10 source index/README and test suites exist'
      : 'Missing M2 slice layout for: ' + missingSlices.join(', ')
  ));

  const ws7Fixture = readJson(root, 'packages/site-spec/src/ws7-implement/fixtures/module-fixtures.ws7.json');
  const ws7Fieldnote = readJson(root, 'packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.fieldnote.json');
  const ws7Signal = readJson(root, 'packages/site-spec/src/ws7-implement/fixtures/site-spec.ws7.signal.json');
  const ws7Cases = Array.isArray(ws7Fixture?.cases) ? ws7Fixture.cases : [];
  const ws7Ids = [...new Set(ws7Cases.map(entry => entry.moduleId))];
  const expectedWs7 = WS11_FOUNDATION_EXPECTATIONS.filter(entry => entry.library === 'ws7-implement').map(entry => entry.id);
  const ws7FixturesOk = ws7Cases.length === 5 && expectedWs7.every(id => ws7Ids.includes(id)) &&
    Boolean(ws7Fieldnote) && Boolean(ws7Signal);

  const ws8Fixture = readJson(root, 'packages/site-spec/test/ws8-implement/fixtures/module-fixtures.json');
  const ws8Fieldnote = readJson(root, 'packages/site-spec/test/ws8-implement/fixtures/site-spec-ws8.fieldnote.json');
  const ws8Signal = readJson(root, 'packages/site-spec/test/ws8-implement/fixtures/site-spec-ws8.signal.json');
  const ws8Cases = Array.isArray(ws8Fixture?.cases) ? ws8Fixture.cases : [];
  const ws8Ids = [...new Set(ws8Cases.map(entry => entry.moduleId))];
  const expectedWs8 = WS11_FOUNDATION_EXPECTATIONS.filter(entry => entry.library === 'ws8-implement').map(entry => entry.id);
  const ws8FixturesOk = expectedWs8.every(id => ws8Ids.includes(id)) &&
    Boolean(ws8Fieldnote) && Boolean(ws8Signal);

  const ws9Examples = readJson(root, 'packages/site-spec/src/ws9-compose/fixtures/module-examples.json');
  const ws9Nonprofit = readJson(root, 'packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json');
  const ws9Home = readJson(root, 'packages/site-spec/src/ws9-compose/fixtures/proof-home-services.json');
  const browserEvidence = readJson(root, 'packages/site-spec/test/ws9-compose/evidence/browser-evidence.json');
  const screenshots = walkFiles(root, 'packages/site-spec/test/ws9-compose/evidence/screenshots', path => path.endsWith('.png'));
  const allFoundationIds = WS11_FOUNDATION_EXPECTATIONS.map(entry => entry.id);
  const ws9FixturesOk = ws9Examples?.variantCount === 10 &&
    Array.isArray(ws9Examples?.variantIds) && allFoundationIds.every(id => ws9Examples.variantIds.includes(id)) &&
    Boolean(ws9Nonprofit) && Boolean(ws9Home) &&
    browserEvidence?.ok === true &&
    browserEvidence?.summary?.caseCount === 15 &&
    browserEvidence?.summary?.passed === 15 &&
    browserEvidence?.summary?.failed === 0 &&
    browserEvidence?.summary?.screenshotCount === 15 &&
    screenshots.length === 15;

  checks.push(check(
    'm2-fixtures-and-evidence',
    ws7FixturesOk && ws8FixturesOk && ws9FixturesOk,
    ws7FixturesOk && ws8FixturesOk && ws9FixturesOk
      ? 'WS7/WS8 module fixtures, both-preset specs, WS9 examples, both proof fixtures and 15 committed browser screenshots exist'
      : 'M2 fixture/evidence coverage is incomplete (ws7=' + ws7FixturesOk + ', ws8=' + ws8FixturesOk + ', ws9=' + ws9FixturesOk + ')'
  ));

  const packageManifest = readJson(root, 'packages/site-spec/package.json');
  const rootManifest = readJson(root, 'package.json');
  const expectedExports = {
    './ws5': './src/ws5-implement/index.mjs',
    './ws6': './src/ws6-implement/index.mjs',
    './ws7': './src/ws7-implement/index.mjs',
    './ws8': './src/ws8-implement/index.mjs',
    './ws9': './src/ws9-compose/index.mjs',
    './ws10': './src/ws10-independent/index.mjs'
  };
  const exportsOk = Boolean(packageManifest) &&
    Object.entries(expectedExports).every(([key, value]) => packageManifest.exports?.[key] === value);
  const packageOk = Boolean(packageManifest) &&
    packageManifest.private === true &&
    packageManifest.type === 'module' &&
    packageManifest.scripts?.test === 'node --test' &&
    exportsOk &&
    !Object.hasOwn(packageManifest, 'dependencies') &&
    !Object.hasOwn(packageManifest, 'workspaces') &&
    !Object.hasOwn(packageManifest, 'devDependencies');
  const rootTestOk = typeof rootManifest?.scripts?.test === 'string' &&
    rootManifest.scripts.test.includes('tests/*-check.mjs');
  checks.push(check(
    'package-conventions',
    packageOk && rootTestOk,
    packageOk && rootTestOk
      ? 'Site-spec package stays private zero-dependency ESM with ws5-ws10 exports and node --test; root test keeps the check glob'
      : 'Site-spec package or root test convention mismatch'
  ));

  const workflow = readText(root, '.github/workflows/test.yml');
  const workflowOk = workflow.includes('site-spec:') &&
    workflow.includes('working-directory: packages/site-spec') &&
    workflow.includes('run: npm start') &&
    workflow.includes('run: npm test');
  checks.push(check(
    'ci-conventions',
    workflowOk,
    workflowOk
      ? 'Existing site-spec CI job runs npm start and npm test in packages/site-spec without an install step'
      : 'Existing site-spec CI job commands are missing'
  ));

  const impureCore = [];
  for (const slice of M2_SLICES) {
    const base = 'packages/site-spec/src/' + slice.slug;
    for (const file of walkFiles(root, base, path => path.endsWith('.mjs'))) {
      const fileName = file.split('/').pop();
      if (NODE_ADAPTER_FILES.has(fileName)) continue;
      const source = readText(root, file);
      if (/from\s+['"]node:/.test(source) || /\bfetch\s*\(/.test(source)) impureCore.push(file);
    }
  }
  checks.push(check(
    'm2-pure-core-boundary',
    impureCore.length === 0,
    impureCore.length === 0
      ? 'M2 core modules stay pure ESM with Node built-ins/fetch limited to adapters'
      : 'Unexpected Node/fetch usage in core modules: ' + impureCore.join(', ')
  ));

  const streamValidation = validateStreamPathAssignments();
  checks.push(check(
    'planned-path-isolation',
    streamValidation.ok &&
      WS11_STREAM_PATHS.WS11.sourceGlob === 'packages/site-spec/src/ws11-confirm/**' &&
      WS11_STREAM_PATHS.WS11.testGlob === 'packages/site-spec/test/ws11-confirm/**',
    streamValidation.ok
      ? 'WS11-WS17 source and test path globs are unique and nonoverlapping'
      : 'Stream path overlap or assignment failure'
  ));

  const ws11Present = existsSync(join(root, 'packages/site-spec/src/ws11-confirm/index.mjs')) &&
    existsSync(join(root, 'packages/site-spec/src/ws11-confirm/cli.mjs')) &&
    existsSync(join(root, 'packages/site-spec/src/ws11-confirm/demo.mjs')) &&
    existsSync(join(root, 'packages/site-spec/src/ws11-confirm/README.md'));
  checks.push(check(
    'ws11-slice-present',
    ws11Present,
    ws11Present
      ? 'WS11 pure entry, CLI, demo and README exist under its assigned path'
      : 'WS11 slice entry/README files are missing from the assigned path'
  ));

  const testFiles = walkFiles(root, 'packages/site-spec/test/ws11-confirm', path => path.endsWith('.test.mjs'));
  checks.push(check(
    'ws11-tests-present',
    testFiles.length > 0,
    testFiles.length > 0
      ? 'WS11 tests exist under packages/site-spec/test/ws11-confirm'
      : 'WS11 test suite is missing'
  ));

  const failed = checks.filter(entry => !entry.ok);
  return Object.freeze({
    schema: WS11_REPOSITORY_EVIDENCE_SCHEMA,
    version: WS11_REPOSITORY_EVIDENCE_VERSION,
    ok: failed.length === 0,
    checks: Object.freeze(checks),
    summary: Object.freeze({
      checkCount: checks.length,
      failed: failed.length,
      missingSlices: Object.freeze(missingSlices),
      ws7FixtureCaseCount: ws7Cases.length,
      ws8FixtureDistinctVariantCount: ws8Ids.length,
      ws9ExampleVariantCount: ws9Examples?.variantCount ?? 0,
      screenshotCount: screenshots.length,
      browserEvidencePassed: browserEvidence?.summary?.passed ?? 0,
      ws11TestFileCount: testFiles.length
    })
  });
}

export function requireWs11RepositoryEvidence() {
  const evidence = collectRepositoryEvidence();
  if (!evidence.ok) {
    const failed = evidence.checks.filter(entry => !entry.ok).map(entry => entry.id);
    throw new Error('WS11 repository evidence failed: ' + failed.join(', '));
  }
  return evidence;
}
