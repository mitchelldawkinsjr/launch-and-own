// WS26 local preview directory writer, exact-byte directory verification,
// loopback snapshot serving and offline CLI tests. Uses fresh temp directories only
// and never touches production files, routes or hosted resources.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws26 from '../../src/ws26-deterministic/index.js';
import * as ws25 from '../../src/ws25-approved/index.js';
import {
  serveLocalPreview,
  verifyLocalPreviewDirectory,
  writeLocalPreviewDirectory
} from '../../src/ws26-deterministic/exporter.js';
import { runCli } from '../../src/ws26-deterministic/cli.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const HOST_FIXTURE_PATH = resolve(MODULE_DIR, '../../src/ws26-deterministic/fixtures/host.json');
const BRIEF_FIXTURE_PATH = resolve(MODULE_DIR, '../../src/ws25-approved/fixtures/sample-brief.json');
const hostFixture = JSON.parse(readFileSync(HOST_FIXTURE_PATH, 'utf8'));
const briefFixture = JSON.parse(readFileSync(BRIEF_FIXTURE_PATH, 'utf8'));

function makeHost() {
  return {
    session: { ...hostFixture.session },
    site: { ...hostFixture.site },
    config: { ...hostFixture.config }
  };
}

function approvedOutput() {
  return ws25.adaptManualBriefToSiteSpec(briefFixture, { config: { ...hostFixture.config } });
}

async function withTempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ws26-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('writes deterministic exact preview files to a brand-new directory only and verifies them', async (t) => {
  const temp = await withTempDir(t);
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });
  const out = join(temp, 'preview');

  const written = await writeLocalPreviewDirectory({
    host,
    approvedOutput: approved,
    outputDirectory: out
  });
  assert.equal(written.directory, out);
  assert.equal(written.approvalRecorded, false);
  assert.equal(written.publication, false);
  assert.equal(written.manifestFile, ws26.WS26_PREVIEW_MANIFEST_FILE);
  assert.equal(written.manifestDigest, preview.manifestDigest);
  assert.equal(written.buildHash, preview.buildHash);
  assert.match(written.notice, /not an approved export, publication/i);

  for (const file of preview.files) {
    const disk = await readFile(join(out, file.localPath), 'utf8');
    assert.equal(disk, file.content);
    assert.equal(Buffer.byteLength(disk, 'utf8'), file.bytes);
    assert.equal(createHash('sha256').update(disk, 'utf8').digest('hex'), file.sha256);
  }
  const manifestDisk = await readFile(join(out, ws26.WS26_PREVIEW_MANIFEST_FILE), 'utf8');
  assert.equal(manifestDisk, preview.previewManifestBytes);
  assert.deepEqual(JSON.parse(manifestDisk), preview.manifest);

  const verified = await verifyLocalPreviewDirectory({
    host,
    approvedOutput: approved,
    preview,
    directory: out
  });
  assert.equal(verified.ok, true, JSON.stringify(verified.errors));
  assert.equal(verified.filesChecked, preview.files.length + 1);
  assert.equal(verified.manifestMatches, true);
  assert.equal(verified.buildHash, preview.buildHash);

  await assert.rejects(writeLocalPreviewDirectory({
    host,
    approvedOutput: approved,
    outputDirectory: out
  }), { code: 'output_exists' });
  const unchanged = await readFile(join(out, preview.files[0].localPath), 'utf8');
  assert.equal(unchanged, preview.files[0].content);

  // Invalid/disabled input is refused before any output directory is created.
  const refusedOut = join(temp, 'refused');
  await assert.rejects(writeLocalPreviewDirectory({
    host: { ...host, config: { ...host.config, enabled: false } },
    approvedOutput: approved,
    outputDirectory: refusedOut
  }), { message: 'disabled' });
  await assert.rejects(lstat(refusedOut));

  // Tampered file, stale manifest, extra file and symlink are detected.
  await writeFile(join(out, preview.files[0].localPath), preview.files[0].content + '<!-- changed -->', 'utf8');
  const fileMismatch = await verifyLocalPreviewDirectory({ host, approvedOutput: approved, directory: out });
  assert.equal(fileMismatch.ok, false);
  assert.ok(fileMismatch.errors.some(entry => entry.code === 'preview_content_mismatch'));

  await writeFile(join(out, preview.files[0].localPath), preview.files[0].content, 'utf8');
  await writeFile(join(out, ws26.WS26_PREVIEW_MANIFEST_FILE), preview.previewManifestBytes + ' ', 'utf8');
  const manifestMismatch = await verifyLocalPreviewDirectory({
    host,
    approvedOutput: approved,
    preview,
    directory: out
  });
  assert.ok(manifestMismatch.errors.some(entry => entry.code === 'manifest_mismatch'));

  await writeFile(join(out, ws26.WS26_PREVIEW_MANIFEST_FILE), preview.previewManifestBytes, 'utf8');
  await writeFile(join(out, 'extra.html'), 'unexpected', 'utf8');
  const extra = await verifyLocalPreviewDirectory({ host, approvedOutput: approved, directory: out });
  assert.equal(extra.ok, false);
  assert.ok(extra.errors.some(entry => entry.code === 'directory_mismatch'));

  await rm(join(out, 'extra.html'));
  await symlink(join(out, 'index.html'), join(out, 'linked.html'));
  const linked = await verifyLocalPreviewDirectory({ host, approvedOutput: approved, directory: out });
  assert.equal(linked.ok, false);
  assert.ok(linked.errors.some(entry => entry.code === 'unsafe_path'));

  // Fresh preview still verifies before symlink; stale preview fails verification.
  const stale = ws26.generateExactPreview({
    host: { ...host, site: { ...host.site, revision: '2' } },
    approvedOutput: approved
  });
  const staleCheck = await verifyLocalPreviewDirectory({
    host,
    approvedOutput: approved,
    preview: stale,
    directory: out
  });
  assert.equal(staleCheck.ok, false);
  assert.ok(staleCheck.errors.some(entry => entry.code === 'stale_preview' || entry.code === 'preview_content_mismatch'));
});

test('loopback preview server serves only the verified preview bytes', async (t) => {
  const temp = await withTempDir(t);
  const host = makeHost();
  const approved = approvedOutput();
  const out = join(temp, 'serve-preview');
  const written = await writeLocalPreviewDirectory({
    host,
    approvedOutput: approved,
    outputDirectory: out
  });
  const preview = written.preview;
  // A substituted preview, or a bare directory, is refused and no server is returned.
  const altered = {
    ...preview,
    files: [{ ...preview.files[0], content: '<p>substituted</p>' }, ...preview.files.slice(1)]
  };
  await assert.rejects(serveLocalPreview({ host, approvedOutput: approved, preview: altered, port: 0 }),
    { name: 'Ws26Error' });
  await assert.rejects(serveLocalPreview({ directory: out, port: 0 }), { code: 'unknown_option' });

  // Content that changes after N reads must be refused or never served, whatever N is.
  for (let honestReads = 1; honestReads <= 12; honestReads += 1) {
    let reads = 0;
    const shifting = {
      ...preview,
      files: [{
        ...preview.files[0],
        get content() {
          reads += 1;
          return reads <= honestReads ? preview.files[0].content : '<p>shifted</p>';
        }
      }, ...preview.files.slice(1)]
    };
    let shifted;
    try {
      shifted = await serveLocalPreview({ host, approvedOutput: approved, preview: shifting, port: 0 });
    } catch (error) {
      assert.equal(error.name, 'Ws26Error');
      continue;
    }
    try {
      const body = await (await fetch(shifted.url, { headers: { connection: 'close' } })).text();
      assert.equal(body, preview.files[0].content, 'served replaced bytes after ' + honestReads + ' reads');
    } finally {
      shifted.server.closeAllConnections();
      shifted.server.close();
    }
  }
  const serving = await serveLocalPreview({ host, approvedOutput: approved, preview, port: 0 });
  try {
    assert.equal(serving.host, '127.0.0.1');
    assert.match(serving.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const response = await fetch(serving.url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(await response.text(), preview.files[0].content);

    assert.match(response.headers.get('content-security-policy'), /style-src 'self';/);
    const stylesheet = await fetch(new URL('/site.css', serving.url));
    assert.equal(stylesheet.status, 200);
    assert.equal(stylesheet.headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal(await stylesheet.text(), preview.files.find(file => file.localPath === 'site.css').content);

    // F-001: replacing the file on disk after startup must not change what is served.
    await writeFile(join(out, 'index.html'), '<p>replaced</p>', 'utf8');
    for (const path of ['/', '/index.html']) {
      const after = await fetch(new URL(path, serving.url));
      if (after.status !== 200) continue;
      const body = await after.text();
      assert.equal(createHash('sha256').update(body, 'utf8').digest('hex'), preview.files[0].sha256);
    }

    const missingRoute = await fetch(new URL('/about/', serving.url));
    assert.equal(missingRoute.status, 404);
    const post = await fetch(serving.url, { method: 'POST' });
    assert.equal(post.status, 405);
  } finally {
    if (serving.server.listening) {
      if (typeof serving.server.closeAllConnections === 'function') serving.server.closeAllConnections();
      await new Promise(resolveClose => serving.server.close(resolveClose));
    }
  }
});

test('CLI previews, writes local preview, verifies, detects tampering and demos reproducibility offline', async (t) => {
  const temp = await withTempDir(t);
  const host = makeHost();
  const approved = approvedOutput();
  const expected = ws26.generateExactPreview({ host, approvedOutput: approved });
  const run = async argv => {
    const stdout = [];
    const stderr = [];
    const code = await runCli(argv, {
      stdout: text => stdout.push(text),
      stderr: text => stderr.push(text)
    });
    return { code, stdout: stdout.join(''), stderr: stderr.join('') };
  };

  const previewRun = await run(['preview', '--brief', BRIEF_FIXTURE_PATH, '--host', HOST_FIXTURE_PATH]);
  assert.equal(previewRun.code, 0, previewRun.stdout + previewRun.stderr);
  const previewJson = JSON.parse(previewRun.stdout);
  assert.equal(previewJson.schema, ws26.WS26_CLI_SCHEMA);
  assert.equal(previewJson.command, 'preview');
  assert.equal(previewJson.ok, true);
  assert.equal(previewJson.preview.manifestDigest, expected.manifestDigest);
  assert.equal(previewJson.preview.buildHash, expected.buildHash);
  assert.equal(previewJson.preview.approvalRecorded, false);
  assert.equal(previewJson.preview.publication, false);
  assert.equal(previewJson.manifest.schema, ws26.WS26_BUILD_MANIFEST_SCHEMA);
  assert.equal(previewJson.preview.files[0].sha256, expected.files[0].sha256);

  // WS25 CLI-style wrapper output is accepted via --input and matches --brief.
  const resultPath = join(temp, 'ws25-result.json');
  await writeFile(resultPath, JSON.stringify({
    schema: ws25.WS25_CLI_SCHEMA,
    version: ws25.WS25_CLI_VERSION,
    ok: true,
    result: approved
  }), 'utf8');
  const inputRun = await run(['preview', '--input', resultPath, '--host', HOST_FIXTURE_PATH]);
  assert.equal(inputRun.code, 0, inputRun.stdout + inputRun.stderr);
  assert.equal(JSON.parse(inputRun.stdout).preview.manifestDigest, expected.manifestDigest);

  const out = join(temp, 'cli-preview');
  const writeRun = await run([
    'preview', '--brief', BRIEF_FIXTURE_PATH, '--host', HOST_FIXTURE_PATH, '--out', out
  ]);
  assert.equal(writeRun.code, 0, writeRun.stdout + writeRun.stderr);
  const writeJson = JSON.parse(writeRun.stdout);
  assert.equal(writeJson.outputDirectory, out);
  assert.match(writeJson.localPreview, /not an approved export, publication/i);
  assert.equal(await readFile(join(out, 'index.html'), 'utf8'), expected.files[0].content);
  assert.equal(await readFile(join(out, ws26.WS26_PREVIEW_MANIFEST_FILE), 'utf8'), expected.previewManifestBytes);

  const verifyRun = await run([
    'verify', '--brief', BRIEF_FIXTURE_PATH, '--host', HOST_FIXTURE_PATH, '--dir', out
  ]);
  assert.equal(verifyRun.code, 0, verifyRun.stdout + verifyRun.stderr);
  const verifyJson = JSON.parse(verifyRun.stdout);
  assert.equal(verifyJson.ok, true);
  assert.equal(verifyJson.verification.ok, true);
  assert.equal(verifyJson.verification.manifestMatches, true);

  await writeFile(join(out, 'index.html'), expected.files[0].content + 'tampered', 'utf8');
  const badVerify = await run([
    'verify', '--brief', BRIEF_FIXTURE_PATH, '--host', HOST_FIXTURE_PATH, '--dir', out
  ]);
  assert.equal(badVerify.code, 1);
  assert.equal(JSON.parse(badVerify.stdout).ok, false);

  const demoRun = await run(['demo']);
  assert.equal(demoRun.code, 0, demoRun.stdout + demoRun.stderr);
  const demoJson = JSON.parse(demoRun.stdout);
  assert.equal(demoJson.ok, true);
  assert.equal(demoJson.reproducible, true);
  assert.equal(demoJson.verificationOk, true);
  assert.equal(demoJson.preview.manifestDigest, expected.manifestDigest);

  const missingHost = await run(['preview', '--brief', BRIEF_FIXTURE_PATH]);
  assert.equal(missingHost.code, 2);
  assert.equal(JSON.parse(missingHost.stdout).code, 'invalid_arguments');

  const disabledHostPath = join(temp, 'disabled-host.json');
  await writeFile(disabledHostPath, JSON.stringify({
    ...host,
    config: { ...host.config, enabled: false }
  }), 'utf8');
  const disabledRun = await run([
    'preview', '--brief', BRIEF_FIXTURE_PATH, '--host', disabledHostPath
  ]);
  assert.equal(disabledRun.code, 1);
  assert.equal(JSON.parse(disabledRun.stdout).code, 'adapter_disabled');
  const enabledRun = await run([
    'preview', '--brief', BRIEF_FIXTURE_PATH, '--host', disabledHostPath, '--enable'
  ]);
  assert.equal(enabledRun.code, 0, enabledRun.stdout + enabledRun.stderr);

  const unknownFlag = await run(['preview', '--nope', 'x']);
  assert.equal(unknownFlag.code, 2);
  assert.equal(JSON.parse(unknownFlag.stdout).code, 'invalid_arguments');
});
