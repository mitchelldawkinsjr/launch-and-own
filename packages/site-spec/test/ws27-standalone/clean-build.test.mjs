// WS27 standalone export directory writer, independent clean-environment build
// verification, pinned lockfile commands and offline CLI tests. Uses fresh temp
// directories only; never touches production files, routes or hosted resources.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws27 from '../../src/ws27-standalone/index.js';
import {
  createStandaloneExportFromRepository
} from '../../src/ws27-standalone/repository.js';
import {
  verifyCleanBuildFromDirectory,
  verifyCleanStandaloneBuild,
  writeStandaloneExportDirectory
} from '../../src/ws27-standalone/exporter.js';
import * as ws25 from '../../src/ws25-approved/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = resolve(ROOT, 'packages/site-spec/src/ws27-standalone/cli.js');
const HOST_FIXTURE = resolve(ROOT, 'packages/site-spec/src/ws27-standalone/fixtures/host.json');
const BRIEF_FIXTURE = resolve(ROOT, 'packages/site-spec/src/ws25-approved/fixtures/sample-brief.json');
const hostFixture = JSON.parse(readFileSync(HOST_FIXTURE, 'utf8'));
const briefFixture = JSON.parse(readFileSync(BRIEF_FIXTURE, 'utf8'));

function makeHost(overrides = {}) {
  return {
    session: { ...hostFixture.session, ...(overrides.session ?? {}) },
    site: { ...hostFixture.site, ...(overrides.site ?? {}) },
    config: Object.hasOwn(overrides, 'config') ? overrides.config : { ...hostFixture.config }
  };
}

function approvedOutput() {
  return ws25.adaptManualBriefToSiteSpec(briefFixture, { config: { ...hostFixture.config } });
}

async function withTempDir(t, prefix = 'ws27-test-') {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function cleanEnv(home) {
  const env = { PATH: process.env.PATH ?? '' };
  if (home) {
    env.HOME = home;
    env.npm_config_cache = join(home, '.npm-cache');
  }
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

function runNodeCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: cleanEnv(),
    encoding: 'utf8',
    timeout: 60000
  });
}

test('writes standalone source/static artifacts into a brand-new directory only and refuses overwrite', async (t) => {
  const temp = await withTempDir(t);
  const host = makeHost();
  const approved = approvedOutput();
  const out = join(temp, 'export');
  const written = await writeStandaloneExportDirectory({
    host,
    approvedOutput: approved,
    outputDirectory: out
  });
  const bundle = createStandaloneExportFromRepository({ host, approvedOutput: approved });

  assert.equal(written.schema, ws27.WS27_DIRECTORY_SCHEMA);
  assert.equal(written.ok, true);
  assert.equal(written.directory, out);
  assert.equal(written.approvalRecorded, false);
  assert.equal(written.publication, false);
  assert.equal(written.published, false);
  assert.equal(written.ownerApprovalRequired, true);
  assert.equal(written.centralServicesRequired, false);
  assert.equal(written.sourceArchiveSha256, bundle.sourcePackage.archive.sha256);
  assert.equal(written.staticArchiveSha256, bundle.staticBuild.archive.sha256);
  assert.deepEqual(written.files.map(file => file.path), [
    'site-source.zip',
    'site-static.zip',
    'standalone-manifest.json'
  ]);
  const entries = await readdir(out);
  assert.deepEqual(entries.sort(), [
    'site-source.zip',
    'site-static.zip',
    'standalone-manifest.json'
  ]);
  const sourceBytes = await readFile(join(out, 'site-source.zip'));
  const staticBytes = await readFile(join(out, 'site-static.zip'));
  assert.equal(sha256Bytes(sourceBytes), bundle.sourcePackage.archive.sha256);
  assert.equal(sha256Bytes(staticBytes), bundle.staticBuild.archive.sha256);
  assert.equal(Buffer.compare(sourceBytes, Buffer.from(bundle.sourcePackage.archive.bytes)), 0);
  assert.equal(Buffer.compare(staticBytes, Buffer.from(bundle.staticBuild.archive.bytes)), 0);
  const manifestText = await readFile(join(out, 'standalone-manifest.json'), 'utf8');
  assert.equal(manifestText, JSON.stringify(bundle.manifest, null, 2) + '\n');
  assert.deepEqual(JSON.parse(manifestText), bundle.manifest);

  // Existing directory is never overwritten.
  await assert.rejects(writeStandaloneExportDirectory({
    host,
    approvedOutput: approved,
    outputDirectory: out
  }), { code: 'output_exists' });
  assert.equal(sha256Bytes(await readFile(join(out, 'site-static.zip'))), bundle.staticBuild.archive.sha256);

  // Refused/disabled input never creates the output directory.
  const refusedOut = join(temp, 'refused');
  await assert.rejects(writeStandaloneExportDirectory({
    host: makeHost({ config: { ...host.config, enabled: false } }),
    approvedOutput: approved,
    outputDirectory: refusedOut
  }), { code: 'disabled' });
  await assert.rejects(lstat(refusedOut));

  // Directory verification checks manifest hashes and clean rebuild.
  const clean = await verifyCleanBuildFromDirectory(out);
  assert.equal(clean.ok, true);
  assert.equal(clean.manifestVerified, true);
  assert.equal(clean.matchesStaticArchive, true);
  assert.equal(clean.sourceFileCount, ws27.WS27_SOURCE_PATHS.length);
  assert.equal(clean.builtFiles.length, 1);
  assert.equal(clean.builtFiles[0].sha256, bundle.staticBuild.files[0].sha256);

  // Tampering with the written static archive is detected via manifest hash.
  await writeFile(join(out, 'site-static.zip'), Buffer.from(bundle.staticBuild.archive.bytes).subarray(0, 10));
  await assert.rejects(verifyCleanBuildFromDirectory(out), { code: 'manifest_mismatch' });
});

test('clean temp environment rebuilds the standalone source archive byte-exact and detects tampering', async () => {
  const host = makeHost();
  const approved = approvedOutput();
  const bundle = createStandaloneExportFromRepository({ host, approvedOutput: approved });
  const clean = await verifyCleanStandaloneBuild({
    sourceZipBytes: bundle.sourcePackage.archive.bytes,
    staticZipBytes: bundle.staticBuild.archive.bytes,
    expectedStaticFiles: bundle.staticBuild.files
  });
  assert.equal(clean.schema, ws27.WS27_CLEAN_BUILD_SCHEMA);
  assert.equal(clean.ok, true);
  assert.equal(clean.cleanEnvironment, true);
  assert.equal(clean.centralServicesRequired, false);
  assert.equal(clean.networkUsed, false);
  assert.equal(clean.sourceFileCount, ws27.WS27_SOURCE_PATHS.length);
  assert.equal(clean.staticFileCount, 1);
  assert.equal(clean.matchesStaticArchive, true);
  assert.equal(clean.matchesExpectedStaticFiles, true);
  assert.equal(clean.tempRemoved, true);
  assert.deepEqual(clean.builtFiles, [{
    path: 'index.html',
    sha256: bundle.staticBuild.files[0].sha256,
    bytes: bundle.staticBuild.files[0].bytes
  }]);
  assert.equal(clean.contentHash, bundle.contentHash);
  assert.equal(clean.buildHash, bundle.buildHash);
  assert.deepEqual(clean.commandsRun, [
    'node build.mjs --out dist',
    'node build.mjs --check'
  ]);

  // A substituted static expectation is refused before/at comparison.
  await assert.rejects(verifyCleanStandaloneBuild({
    sourceZipBytes: bundle.sourcePackage.archive.bytes,
    staticZipBytes: bundle.staticBuild.archive.bytes,
    expectedStaticFiles: [{
      path: 'index.html',
      content: '<p>substituted</p>',
      sha256: sha256Bytes(Buffer.from('<p>substituted</p>')),
      bytes: Buffer.byteLength('<p>substituted</p>')
    }]
  }), { code: 'clean_build_mismatch' });

  // A substituted static ZIP with different content fails exact build match.
  const substitutedStatic = ws27.writeStoreZip([{ path: 'index.html', content: '<p>different</p>' }]);
  await assert.rejects(verifyCleanStandaloneBuild({
    sourceZipBytes: bundle.sourcePackage.archive.bytes,
    staticZipBytes: substitutedStatic
  }), { code: 'clean_build_mismatch' });

  // A tampered pinned build config in the source archive fails the independent build.
  const entries = ws27.readStoreZip(bundle.sourcePackage.archive.bytes);
  const tamperedEntries = entries.map(entry => {
    const content = Buffer.from(entry.bytes).toString('utf8');
    if (entry.path !== 'build-config.json') return { path: entry.path, content };
    return {
      path: entry.path,
      content: content.replace(/"contentHash": "[a-f0-9]{64}"/, '"contentHash": "' + '0'.repeat(64) + '"')
    };
  });
  const tamperedSource = ws27.writeStoreZip(tamperedEntries);
  await assert.rejects(verifyCleanStandaloneBuild({
    sourceZipBytes: tamperedSource,
    staticZipBytes: bundle.staticBuild.archive.bytes
  }), { code: 'clean_build_failed' });

  // A tampered engine module in the source archive is refused before the build runs.
  const engineTampered = entries.map(entry => {
    const content = Buffer.from(entry.bytes).toString('utf8');
    if (entry.path !== 'packages/site-spec/src/ws6-implement/compose.mjs') return { path: entry.path, content };
    return { path: entry.path, content: content + '\n// tampered\n' };
  });
  await assert.rejects(verifyCleanStandaloneBuild({
    sourceZipBytes: ws27.writeStoreZip(engineTampered),
    staticZipBytes: bundle.staticBuild.archive.bytes
  }), { code: 'engine_source_mismatch' });
});

test('F-001: substituted executable source is refused before Node runs, even with regenerated hashes', async (t) => {
  const temp = await withTempDir(t);
  const bundle = createStandaloneExportFromRepository({ host: makeHost(), approvedOutput: approvedOutput() });
  const original = ws27.readStoreZip(bundle.sourcePackage.archive.bytes)
    .map(entry => ({ path: entry.path, content: Buffer.from(entry.bytes).toString('utf8') }));
  const marker = join(temp, 'executed');
  const payload = `import { writeFileSync as ws27Marker } from 'node:fs';\nws27Marker(${JSON.stringify(marker)}, 'x');\n`;
  const enginePath = 'packages/site-spec/src/ws6-implement/index.mjs';
  const edits = {
    'build.mjs': () => payload + 'console.log(123);\n',
    [enginePath]: content => payload + content,
    'package.json': content => content.replace('node ./build.mjs --check', 'node ./other.mjs')
  };
  for (const [index, [target, edit]] of Object.entries(edits).entries()) {
    const files = original.map(file => file.path === target ? { ...file, content: edit(file.content) } : { ...file });
    // Self-consistent attacker: regenerate the hashes the archive pins for itself.
    const config = files.find(file => file.path === 'build-config.json');
    const parsed = JSON.parse(config.content);
    for (const engine of parsed.engineFiles) {
      const { content } = files.find(file => file.path === engine.path);
      engine.sha256 = sha256Bytes(content);
      engine.bytes = Buffer.byteLength(content);
    }
    config.content = JSON.stringify(parsed, null, 2) + '\n';
    const sourceZipBytes = ws27.writeStoreZip(files);
    const staticZipBytes = bundle.staticBuild.archive.bytes;
    await assert.rejects(verifyCleanStandaloneBuild({ sourceZipBytes, staticZipBytes }),
      { code: 'engine_source_mismatch' }, target);

    const dir = join(temp, 'export-' + index);
    await mkdir(dir);
    const manifest = structuredClone(bundle.manifest);
    manifest.sourceArchive.sha256 = sha256Bytes(sourceZipBytes);
    manifest.sourceArchive.bytes = sourceZipBytes.length;
    await writeFile(join(dir, 'site-source.zip'), sourceZipBytes);
    await writeFile(join(dir, 'site-static.zip'), staticZipBytes);
    await writeFile(join(dir, 'standalone-manifest.json'), JSON.stringify(manifest));
    await assert.rejects(verifyCleanBuildFromDirectory(dir), { code: 'engine_source_mismatch' }, target);
    const cli = runNodeCli(['clean-build', '--dir', dir]);
    assert.equal(cli.status, 1);
    assert.equal(JSON.parse(cli.stdout).error.code, 'engine_source_mismatch');
    await assert.rejects(lstat(marker), { code: 'ENOENT' }, target + ' must never execute');
  }

  // build-config.json cannot point the trusted build script at other host files.
  const redirected = original.map(file => file.path === 'build-config.json'
    ? { ...file, content: file.content.replace(enginePath, '../../../etc/hosts') }
    : file);
  await assert.rejects(verifyCleanStandaloneBuild({
    sourceZipBytes: ws27.writeStoreZip(redirected),
    staticZipBytes: bundle.staticBuild.archive.bytes
  }), { code: 'engine_source_mismatch' });
});

test('F-004: directory verification refuses symlinked and oversized artifacts without reading them', async (t) => {
  const temp = await withTempDir(t);
  const options = { host: makeHost(), approvedOutput: approvedOutput() };
  for (const [index, name] of ['site-source.zip', 'site-static.zip', 'standalone-manifest.json'].entries()) {
    const linked = join(temp, 'linked-' + index);
    await writeStandaloneExportDirectory({ ...options, outputDirectory: linked });
    // The target is the genuine artifact, so only the link itself can cause refusal.
    await rename(join(linked, name), join(temp, 'target-' + index));
    await symlink(join(temp, 'target-' + index), join(linked, name));
    await assert.rejects(verifyCleanBuildFromDirectory(linked), { code: 'unsafe_path' }, name);

    const oversized = join(temp, 'oversized-' + index);
    await writeStandaloneExportDirectory({ ...options, outputDirectory: oversized });
    await truncate(join(oversized, name), 1024 ** 3);
    const before = process.resourceUsage().maxRSS;
    await assert.rejects(verifyCleanBuildFromDirectory(oversized), {
      code: name.endsWith('.zip') ? 'archive_too_large' : 'file_too_large'
    }, name);
    assert.ok(process.resourceUsage().maxRSS - before < 256 * 1024, name + ' must not be read into memory');
  }
  const nonRegular = join(temp, 'non-regular');
  await writeStandaloneExportDirectory({ ...options, outputDirectory: nonRegular });
  await rm(join(nonRegular, 'site-source.zip'));
  await mkdir(join(nonRegular, 'site-source.zip'));
  await assert.rejects(verifyCleanBuildFromDirectory(nonRegular), { code: 'unsafe_path' });
});

test('pinned lockfile and npm scripts build independently in a clean temp directory offline', async (t) => {
  const temp = await withTempDir(t, 'ws27-npm-');
  const host = makeHost();
  const approved = approvedOutput();
  const bundle = createStandaloneExportFromRepository({ host, approvedOutput: approved });
  const entries = ws27.readStoreZip(bundle.sourcePackage.archive.bytes);
  const src = join(temp, 'source');
  await mkdir(src);
  for (const entry of entries) {
    const destination = join(src, entry.path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, entry.bytes, { flag: 'wx' });
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const env = cleanEnv(temp);
  const ci = spawnSync(npm, ['ci', '--offline', '--ignore-scripts'], {
    cwd: src, env, encoding: 'utf8', timeout: 60000
  });
  assert.equal(ci.status, 0, ci.stderr || ci.stdout);
  const build = spawnSync(npm, ['run', '--silent', 'build'], {
    cwd: src, env, encoding: 'utf8', timeout: 60000
  });
  assert.equal(build.status, 0, build.stderr || build.stdout);
  const buildResult = JSON.parse(build.stdout);
  assert.equal(buildResult.ok, true);
  assert.equal(buildResult.contentHash, bundle.contentHash);
  const builtIndex = await readFile(join(src, 'dist', 'index.html'));
  assert.equal(sha256Bytes(builtIndex), bundle.staticBuild.files[0].sha256);
  assert.equal(builtIndex.toString('utf8'), bundle.staticBuild.files[0].content);
  const verify = spawnSync(npm, ['run', '--silent', 'verify'], {
    cwd: src, env, encoding: 'utf8', timeout: 60000
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const verifyResult = JSON.parse(verify.stdout);
  assert.equal(verifyResult.ok, true);
  assert.equal(verifyResult.check, true);
  assert.equal(verifyResult.contentHash, bundle.contentHash);
});

test('offline CLI demo/export/clean-build prove independent rebuild and JSON refusals', async (t) => {
  const demo = runNodeCli(['demo']);
  assert.equal(demo.status, 0, demo.stderr || demo.stdout);
  const demoJson = JSON.parse(demo.stdout);
  assert.equal(demoJson.schema, ws27.WS27_CLI_SCHEMA);
  assert.equal(demoJson.command, 'demo');
  assert.equal(demoJson.ok, true);
  assert.equal(demoJson.exported.ok, true);
  assert.equal(demoJson.exported.publication, false);
  assert.equal(demoJson.exported.existingStaticZipContract.ok, true);
  assert.equal(demoJson.cleanBuild.ok, true);
  assert.equal(demoJson.cleanBuild.matchesStaticArchive, true);
  assert.equal(demoJson.tempRemoved, true);

  const temp = await withTempDir(t);
  const out = join(temp, 'cli-export');
  const exported = runNodeCli([
    'export',
    '--brief', BRIEF_FIXTURE,
    '--host', HOST_FIXTURE,
    '--out', out
  ]);
  assert.equal(exported.status, 0, exported.stderr || exported.stdout);
  const exportJson = JSON.parse(exported.stdout);
  assert.equal(exportJson.command, 'export');
  assert.equal(exportJson.ok, true);
  assert.equal(exportJson.offlineExport, true);
  assert.equal(exportJson.publication, false);
  assert.equal(exportJson.writtenFiles.length, 3);
  assert.equal(exportJson.existingStaticZipContract.ok, true);

  const clean = runNodeCli(['clean-build', '--dir', out]);
  assert.equal(clean.status, 0, clean.stderr || clean.stdout);
  const cleanJson = JSON.parse(clean.stdout);
  assert.equal(cleanJson.command, 'clean-build');
  assert.equal(cleanJson.ok, true);
  assert.equal(cleanJson.cleanBuild.ok, true);
  assert.equal(cleanJson.cleanBuild.matchesStaticArchive, true);
  assert.equal(cleanJson.cleanBuild.cleanEnvironment, true);

  const missing = runNodeCli(['clean-build', '--dir', join(temp, 'missing')]);
  assert.equal(missing.status, 1);
  const missingJson = JSON.parse(missing.stdout);
  assert.equal(missingJson.ok, false);
  assert.equal(missingJson.error.code, 'directory_mismatch');
});
