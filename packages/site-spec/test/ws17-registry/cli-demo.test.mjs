// WS17 CLI and runnable demo tests: catalog/validate/render commands,
// deterministic JSON evidence, written reports, refusal paths and the offline
// demo script (hub #313, work thread #361).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws17 from '../../src/ws17-registry/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws17-registry/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws17-registry/demo.mjs');
const FIXTURES = join(ROOT, 'packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json');

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000
  });
}

function parseOk(result) {
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  return JSON.parse(result.stdout);
}

test('WS17 CLI catalog validates deterministically and can write a new report', () => {
  const catalogResult = parseOk(runCli(['catalog']));
  assert.equal(catalogResult.schema, ws17.WS17_CLI_SCHEMA);
  assert.equal(catalogResult.version, ws17.WS17_CLI_VERSION);
  assert.equal(catalogResult.command, 'catalog');
  assert.equal(catalogResult.ok, true);
  assert.equal(catalogResult.catalog.variantCount, 35);
  assert.equal(catalogResult.catalog.familyCount, 18);
  assert.equal(catalogResult.catalog.registry.defaultRegistry.moduleCount, 14);
  assert.equal(catalogResult.catalog.comparison.matchesWs11Catalog, true);
  assert.equal(runCli(['catalog']).stdout, runCli(['catalog']).stdout);

  const validated = parseOk(runCli(['validate']));
  assert.equal(validated.command, 'validate');
  assert.equal(validated.ok, true);
  assert.match(validated.digest, /^[a-f0-9]{64}$/);
  assert.equal(validated.summary.variantCount, 35);
  assert.equal(validated.summary.familyCount, 18);
  assert.equal(validated.summary.fixtureCaseCount, 70);
  assert.equal(validated.summary.isolatedRenderCount, 70);
  assert.deepEqual(validated.errors, []);
  assert.equal(validated.report.digest, validated.digest);
  assert.equal(ws17.validateWs17ReconciliationReport(validated.report, {
    expectedDigest: validated.digest
  }).ok, true);

  const rendered = parseOk(runCli(['render', '--module', 'hero.slider', '--preset', 'signal']));
  assert.equal(rendered.command, 'render');
  assert.equal(rendered.ok, true);
  assert.equal(rendered.render.moduleId, 'hero.slider');
  assert.equal(rendered.render.preset, 'signal');
  assert.equal(Object.values(rendered.render.checks).every(Boolean), true);
  assert.ok(rendered.render.css.includes('prefers-reduced-motion: reduce'));

  const directory = mkdtempSync(join(tmpdir(), 'ws17-cli-'));
  try {
    const reportPath = join(directory, 'report.json');
    const written = parseOk(runCli(['validate', '--out', reportPath]));
    assert.equal(written.writtenTo, reportPath);
    assert.equal(existsSync(reportPath), true);
    const saved = JSON.parse(readFileSync(reportPath, 'utf8'));
    assert.equal(saved.digest, written.digest);
    assert.equal(saved.ok, true);

    const again = runCli(['validate', '--out', reportPath]);
    assert.equal(again.status, 1);
    assert.equal(JSON.parse(again.stdout).ok, false);
    assert.match(JSON.parse(again.stdout).message, /already exists/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS17 CLI refusals and secret redaction stay structured', () => {
  const unknownCommand = runCli(['bogus']);
  assert.equal(unknownCommand.status, 1);
  assert.equal(JSON.parse(unknownCommand.stdout).ok, false);
  assert.equal(JSON.parse(unknownCommand.stdout).error, 'Unknown command');

  const unknownFlag = runCli(['validate', '--bogus', 'x']);
  assert.equal(unknownFlag.status, 1);
  assert.equal(JSON.parse(unknownFlag.stdout).code, 'cli_error');

  const missingModule = runCli(['render', '--preset', 'signal']);
  assert.equal(missingModule.status, 1);
  assert.equal(JSON.parse(missingModule.stdout).ok, false);

  const unknownModule = runCli(['render', '--module', 'unknown.variant']);
  assert.equal(unknownModule.status, 1);
  assert.equal(JSON.parse(unknownModule.stdout).ok, false);

  const badPreset = runCli(['render', '--module', 'hero.centered', '--preset', 'neon']);
  assert.equal(badPreset.status, 1);

  const directory = mkdtempSync(join(tmpdir(), 'ws17-cli-bad-'));
  try {
    const fixtureSet = JSON.parse(readFileSync(FIXTURES, 'utf8'));
    const secret = 'ghp_' + 'd'.repeat(36);
    fixtureSet.cases[0].props.name = secret;
    const badPath = join(directory, 'fixtures.json');
    writeFileSync(badPath, JSON.stringify(fixtureSet));
    const invalid = runCli(['validate', '--fixtures', badPath]);
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout.includes(secret), false);
    assert.equal(invalid.stderr.includes(secret), false);
    const parsed = JSON.parse(invalid.stdout);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.errors.some(entry => entry.code === 'secret_detected'));
    assert.match(parsed.formattedErrors, /secret_detected/);

    const invalidJson = join(directory, 'broken.json');
    writeFileSync(invalidJson, '{ not json');
    const broken = runCli(['validate', '--fixtures', invalidJson]);
    assert.equal(broken.status, 1);
    assert.equal(JSON.parse(broken.stdout).code, 'cli_error');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS17 offline demo renders all 70 cases and writes a new output directory only', () => {
  const result = spawnSync(process.execPath, [DEMO], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000
  });
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  assert.match(result.stdout, /launch-and-own\/ws17-demo v1/);
  assert.match(result.stdout, /registry: 35 variants \/ 18 families \(10 foundation \+ 25 new\)/);
  assert.match(result.stdout, /fixtures: 70 cases valid=true/);
  assert.match(result.stdout, /sections: registry=ok schemaFixtures=ok dependencies=ok versioning=ok ids=ok tokenContrast=ok duplication=ok isolatedRendering=ok/);
  const caseLines = result.stdout.split('\n').filter(line => /^(fieldnote|signal)\s+\S+\s+html=/.test(line));
  assert.equal(caseLines.length, 70);
  assert.equal(caseLines.every(line => line.endsWith('checks=ok')), true);
  assert.match(result.stdout, /report: ok=true errors=0 digest=[a-f0-9]{64}/);

  const directory = mkdtempSync(join(tmpdir(), 'ws17-demo-'));
  try {
    const outDir = join(directory, 'out');
    const wrote = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(wrote.status, 0, wrote.stderr);
    assert.equal(existsSync(join(outDir, 'reconciliation-report.json')), true);
    assert.equal(existsSync(join(outDir, 'catalog.json')), true);
    const savedReport = JSON.parse(readFileSync(join(outDir, 'reconciliation-report.json'), 'utf8'));
    assert.equal(savedReport.ok, true);
    assert.equal(ws17.validateWs17ReconciliationReport(savedReport, { expectedDigest: savedReport.digest }).ok, true);
    const savedCatalog = JSON.parse(readFileSync(join(outDir, 'catalog.json'), 'utf8'));
    assert.equal(savedCatalog.catalogDigest, ws17.buildWs17Catalog().catalogDigest);

    const existing = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(existing.status, 1);
    assert.match(existing.stderr, /EEXIST|exist/i);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
