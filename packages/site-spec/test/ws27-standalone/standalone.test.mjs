// WS27 standalone source/static export core tests.
// Proves pinned source/static archive determinism, exact WS26/WS6 static
// bytes, existing static ZIP/staging contract integration, allowlist/path/
// link/secret/customer-data/asset/size refusals, and the exact WS24/WS26
// approval boundary with sink non-invocation on every refusal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws27 from '../../src/ws27-standalone/index.js';
import {
  collectEngineSourceFiles,
  verifyStaticArchiveThroughExistingZipContract
} from '../../src/ws27-standalone/repository.js';
import * as ws26 from '../../src/ws26-deterministic/index.js';
import * as ws25 from '../../src/ws25-approved/index.js';
import * as ws23 from '../../src/ws23-verify/index.js';
import * as ws10 from '../../src/ws10-independent/index.mjs';
import { collectWs23Snapshot } from '../../src/ws23-verify/cli.js';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../../src/ws10-independent/repository.mjs';
import { canonicalJson } from '../../src/ws23-verify/shared.js';
import { extractWebsiteZip } from '../../../../onboarding/website-zip.mjs';
import { stageZip, loadZipFiles } from '../../../../onboarding/zip-artifacts.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const hostFixture = JSON.parse(readFileSync(
  new URL('../../src/ws27-standalone/fixtures/host.json', import.meta.url), 'utf8'));
const briefFixture = JSON.parse(readFileSync(
  new URL('../../src/ws25-approved/fixtures/sample-brief.json', import.meta.url), 'utf8'));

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

function encoderBytes(text) {
  return new TextEncoder().encode(text);
}

function decodeStoreEntries(zipBytes) {
  return ws27.readStoreZip(zipBytes);
}

function acceptedReport() {
  const snapshot = collectWs23Snapshot();
  const source = collectRepositorySnapshot();
  const commit = 'a'.repeat(40);
  const checkEvidence = ws10.buildCheckEvidence(ws10.WS10_REQUIRED_CHECK_COMMANDS.map(({ id, required }) => ({
    id,
    status: required ? 'passed' : 'skipped',
    exitCode: required ? 0 : 1,
    stdoutSha256: 'c'.repeat(64),
    stdoutBytes: 64,
    stderrSha256: 'd'.repeat(64),
    stderrBytes: 0,
    reason: required ? null : 'Optional browser test'
  })), commit);
  const report = ws10.buildReviewReport({
    snapshot: { ...source, commit },
    proofInputs: proofInputsFromSnapshot(source),
    checkEvidence,
    requireCheckEvidence: true
  });
  assert.ok(report.ok, JSON.stringify(report.summary));
  const proof = ws10.buildIntegrationProof({ commit, report });
  const record = {
    reviewer: 'Test owner',
    role: 'Repository owner',
    decision: 'approved',
    recordedAt: '2026-12-30',
    notes: 'Synthetic test'
  };
  const { handoffDigest, catalogRevision } = ws23.WS23_M4_ACTIVE_BASELINE;
  return ws23.buildWs23VerificationReport({ snapshot: {
    ...snapshot,
    m2: {
      proof,
      expectedCommit: commit,
      expectedProofDigest: proof.proofDigest,
      ownerAcceptance: {
        ...record,
        schema: ws10.WS10_OWNER_ACCEPTANCE_SCHEMA,
        version: ws10.WS10_OWNER_ACCEPTANCE_VERSION,
        notice: ws10.WS10_ACCEPTANCE_NOTICE,
        commit,
        proofDigest: proof.proofDigest
      }
    },
    m4: {
      ...snapshot.m4,
      ownerApproval: {
        ...record,
        schema: ws23.WS23_M4_ACCEPTANCE_POLICY.ownerApprovalSchema,
        version: 1,
        handoffDigest,
        catalogRevision
      }
    }
  } });
}

function memoryBucket() {
  const store = new Map();
  return {
    store,
    async put(key, value) {
      const bytes = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value);
      store.set(key, bytes);
    },
    async get(key) {
      const bytes = store.get(key);
      if (!bytes) return null;
      return {
        size: bytes.byteLength,
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
        async json() {
          return JSON.parse(bytes.toString('utf8'));
        }
      };
    },
    async head(key) {
      return store.has(key) ? {} : null;
    },
    async delete(key) {
      store.delete(key);
    }
  };
}

test('reviewed engine source allowlist equals the WS6 transitive import closure', () => {
  const seen = new Set();
  const walk = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    const pattern = /(?:import|export)\s+(?:[^;]*?\s+from\s+)?["']([^"']+)["']/g;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const specifier = match[1];
      if (!specifier.startsWith('.')) continue;
      let target = resolve(dirname(file), specifier);
      if (existsSync(target) && statSync(target).isDirectory()) target = resolve(target, 'index.mjs');
      else if (!existsSync(target)) {
        if (existsSync(target + '.mjs')) target += '.mjs';
        else if (existsSync(target + '.js')) target += '.js';
        else continue;
      }
      walk(target);
    }
  };
  walk(resolve(ROOT, 'packages/site-spec/src/ws6-implement/index.mjs'));
  const closure = [...seen].map(file => file.slice(ROOT.length + 1)).sort();
  assert.deepEqual(closure, [...ws27.WS27_ENGINE_SOURCE_PATHS].sort());
  assert.equal(closure.length, 40);
  const collected = collectEngineSourceFiles();
  assert.equal(collected.length, 40);
  for (const file of collected) assert.ok(file.content.length > 0, file.path);
  assert.deepEqual(
    [...Object.keys(ws27.WS27_SOURCE_ROLE_BY_FILE)].sort(),
    [...ws27.WS27_SOURCE_PATHS].sort()
  );
  assert.deepEqual(
    [...ws27.WS27_SOURCE_PATHS].sort(),
    [...new Set(ws27.WS27_SOURCE_PATHS)].sort()
  );
});

test('pinned engine hashes match the reviewed checkout', () => {
  // After a reviewed engine change, update WS27_ENGINE_SOURCE_SHA256 in contract.js.
  assert.deepEqual(
    Object.fromEntries(collectEngineSourceFiles().map(file =>
      [file.path, createHash('sha256').update(file.content).digest('hex')])),
    { ...ws27.WS27_ENGINE_SOURCE_SHA256 }
  );
});

test('creates deterministic standalone source and exact static archives from approved preview', async () => {
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });
  const engineSources = collectEngineSourceFiles();
  const bundle = ws27.createStandaloneExport({ host, approvedOutput: approved, preview, engineSources });

  assert.equal(bundle.schema, ws27.WS27_SCHEMA);
  assert.equal(bundle.version, ws27.WS27_VERSION);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.approvedScope, ws27.WS27_APPROVED_SCOPE);
  assert.equal(bundle.source, 'site-spec');
  assert.equal(bundle.importedZipSeparate, true);
  assert.equal(bundle.offlineExport, true);
  assert.equal(bundle.approvalRecorded, false);
  assert.equal(bundle.publication, false);
  assert.equal(bundle.published, false);
  assert.equal(bundle.ownerApprovalRequired, true);
  assert.equal(bundle.centralServicesRequired, false);
  assert.equal(bundle.independentBuild, true);
  assert.equal(bundle.specDigest, preview.specDigest);
  assert.equal(bundle.previewDigest, preview.digest);
  assert.equal(bundle.contentHash, preview.contentHash);
  assert.equal(bundle.buildHash, preview.buildHash);
  assert.equal(Object.isFrozen(bundle), true);
  assert.equal(Object.isFrozen(bundle.manifest), true);

  assert.equal(bundle.staticBuild.files.length, preview.files.length);
  assert.equal(bundle.staticBuild.files[0].path, 'index.html');
  assert.equal(bundle.staticBuild.files[0].sourcePath, 'public/index.html');
  assert.equal(bundle.staticBuild.files[0].content, preview.files[0].content);
  assert.equal(bundle.staticBuild.files[0].sha256, preview.files[0].sha256);
  assert.equal(bundle.staticBuild.files[0].bytes, preview.files[0].bytes);
  assert.deepEqual(bundle.manifest.staticAllowlist, ['index.html', 'site.css']);
  assert.equal(bundle.manifest.staticArchive.fileCount, 2);
  assert.equal(bundle.manifest.sourceAllowlist.length, ws27.WS27_SOURCE_PATHS.length);

  // Deterministic repeated export and verification agreement.
  const again = ws27.createStandaloneExport({ host, approvedOutput: approved, preview, engineSources });
  assert.equal(again.sourcePackage.archive.sha256, bundle.sourcePackage.archive.sha256);
  assert.equal(again.staticBuild.archive.sha256, bundle.staticBuild.archive.sha256);
  assert.deepEqual(again.sourcePackage.archive.bytes, bundle.sourcePackage.archive.bytes);
  assert.deepEqual(again.staticBuild.archive.bytes, bundle.staticBuild.archive.bytes);
  const verified = ws27.verifyStandaloneExport({ host, approvedOutput: approved, preview, engineSources, bundle });
  assert.equal(verified.ok, true, JSON.stringify(verified.errors));
  assert.equal(verified.matches, true);
  const tamperedBundle = {
    ...bundle,
    staticBuild: {
      ...bundle.staticBuild,
      files: [{ ...bundle.staticBuild.files[0], content: bundle.staticBuild.files[0].content + '<!-- changed -->' }]
    }
  };
  const tamperedVerify = ws27.verifyStandaloneExport({
    host, approvedOutput: approved, preview, engineSources, bundle: tamperedBundle
  });
  assert.equal(tamperedVerify.ok, false);

  // F-002: substituted ZIP bytes behind the original archive metadata are refused.
  for (const key of ['sourcePackage', 'staticBuild']) {
    const flipped = bundle[key].archive.bytes.slice();
    flipped[Math.floor(flipped.length / 2)] ^= 1;
    for (const bytes of [flipped, bundle[key].archive.bytes.slice(0, -1), undefined]) {
      const result = ws27.verifyStandaloneExport({
        host, approvedOutput: approved, preview, engineSources,
        bundle: { ...bundle, [key]: { ...bundle[key], archive: { ...bundle[key].archive, bytes } } }
      });
      assert.equal(result.ok, false, key);
      assert.deepEqual(result.errors.map(error => error.path), ['bundle.' + key + '.archive.bytes']);
    }
  }

  // Static archive round-trips through the existing static ZIP contract.
  const extracted = await extractWebsiteZip(bundle.staticBuild.archive.bytes);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].path, 'index.html');
  assert.equal(extracted[1].path, 'site.css');
  assert.equal(Buffer.from(extracted[1].bytes).toString('utf8'), preview.files[1].content);
  assert.equal(Buffer.from(extracted[0].bytes).toString('utf8'), preview.files[0].content);
  const existingContract = await verifyStaticArchiveThroughExistingZipContract(bundle);
  assert.equal(existingContract.ok, true);
  assert.equal(existingContract.matchesStaticBuild, true);
  assert.equal(existingContract.publicationPathsValid, true);
  assert.equal(existingContract.noNewPublicationCode, true);

  // Existing staging contract accepts {path, bytes} files from the export.
  const bucket = memoryBucket();
  const staged = await stageZip(bucket, '11111111-1111-1111-1111-111111111111',
    ws27.toStaticZipImportFiles(bundle));
  assert.equal(staged.fileCount, 2);
  assert.equal(staged.totalBytes, preview.files[0].bytes + preview.files[1].bytes);
  const stagedFiles = await loadZipFiles(bucket, staged, 'draft');
  assert.equal(stagedFiles.length, 2);
  assert.equal(stagedFiles[0].path, 'index.html');
  assert.equal(stagedFiles[1].path, 'site.css');
  assert.deepEqual(Array.from(stagedFiles[1].bytes), Array.from(encoderBytes(preview.files[1].content)));
  assert.deepEqual(Array.from(stagedFiles[0].bytes), Array.from(encoderBytes(preview.files[0].content)));

  // Existing publication contract file shape (public/<path> + content).
  const publicationFiles = ws27.toPublicationFiles(bundle);
  assert.deepEqual(publicationFiles.map(file => file.path), ['public/index.html', 'public/site.css']);
  assert.equal(publicationFiles[0].content, preview.files[0].content);

  // Source archive allowlist, pinned lockfile, README/licenses/assets and identity hygiene.
  const sourceEntries = decodeStoreEntries(bundle.sourcePackage.archive.bytes);
  assert.deepEqual(sourceEntries.map(entry => entry.path), [...ws27.WS27_SOURCE_PATHS].sort());
  const sourceMap = new Map(sourceEntries.map(entry => [entry.path, Buffer.from(entry.bytes).toString('utf8')]));
  const packageJson = JSON.parse(sourceMap.get('package.json'));
  assert.equal(packageJson.type, 'module');
  assert.deepEqual(packageJson.dependencies, {});
  assert.equal(packageJson.scripts.build, 'node ./build.mjs --out ./dist');
  assert.equal(packageJson.scripts.verify, 'node ./build.mjs --check');
  const lockfile = JSON.parse(sourceMap.get('package-lock.json'));
  assert.equal(lockfile.lockfileVersion, 3);
  assert.equal(lockfile.requires, true);
  assert.deepEqual(lockfile.packages[''].dependencies, {});
  assert.deepEqual(lockfile.packages[''].devDependencies, {});
  assert.equal(Object.keys(lockfile.packages).length, 1);
  const readme = sourceMap.get('README.md');
  for (const command of [
    'npm ci --offline --ignore-scripts',
    'npm run build',
    'npm run verify',
    'node build.mjs --out <new-directory>',
    'node build.mjs --check'
  ]) {
    assert.ok(readme.includes(command), 'README missing command ' + command);
  }
  const buildConfig = JSON.parse(sourceMap.get('build-config.json'));
  assert.equal(buildConfig.schema, ws27.WS27_BUILD_CONFIG_SCHEMA);
  assert.equal(buildConfig.specDigest, preview.specDigest);
  assert.equal(buildConfig.contentHash, preview.contentHash);
  assert.equal(buildConfig.buildHash, preview.buildHash);
  assert.equal(buildConfig.scopeKey, 'site:' + preview.identityDigest);
  assert.equal(buildConfig.engineFiles.length, 40);
  assert.equal(buildConfig.staticFiles.length, 2);
  const assetsManifest = JSON.parse(sourceMap.get('assets/manifest.json'));
  assert.equal(assetsManifest.schema, ws27.WS27_ASSETS_MANIFEST_SCHEMA);
  assert.deepEqual(assetsManifest.fileAssets, preview.manifest.assets.fileAssets);
  assert.deepEqual(assetsManifest.externalRequests, []);
  assert.equal(assetsManifest.inlineStyles.length, 0);
  assert.match(sourceMap.get('licenses/SOURCE_MODULES.md'), /src\/ws3-define\/safety\.mjs/);
  assert.match(sourceMap.get('licenses/NOTICE.md'), /Source reuse license: not yet selected/);
  assert.match(sourceMap.get('licenses/THIRD_PARTY.md'), /Third-party runtime packages: none/);
  // Raw host identifiers are not embedded; only the opaque identity digest is pinned.
  for (const [path, content] of sourceMap) {
    for (const raw of [host.site.tenantId, host.site.ownerId, host.site.id]) {
      assert.equal(content.includes(raw), false, 'raw host identity leaked in ' + path);
    }
  }
  const sourceEntryCount = sourceEntries.length;
  assert.equal(bundle.sourcePackage.files.length, sourceEntryCount);
  assert.equal(bundle.sourcePackage.lockfile.lockfileVersion, 3);
  assert.equal(bundle.sourcePackage.lockfile.dependencies, 0);
});

test('output/source validation refuses path traversal, malicious links, secrets, customer data, unauthorized assets and oversized archives', () => {
  const base = [{
    path: 'index.html',
    content: '<!doctype html><html><head><meta charset="utf-8"></head><body><a href="/">Home</a><a href="mailto:hello@example.test">Email</a></body></html>'
  }];
  assert.equal(ws27.validateStandaloneOutputFiles(base).ok, true);
  const invalid = (files, code, options) => {
    const result = ws27.validateStandaloneOutputFiles(files, options);
    assert.equal(result.ok, false, JSON.stringify(files[0]?.path));
    assert.ok(result.errors.some(error => error.code === code),
      'expected ' + code + ' got ' + JSON.stringify(result.errors));
  };

  // Path traversal and duplicate/unsafe paths.
  for (const path of ['../index.html', 'a/../../index.html', '/abs/index.html', 'C:/index.html',
    'a\\index.html', 'index%2e%2e.html', 'a//b/index.html', '.hidden/index.html']) {
    invalid([{ path, content: '<p>x</p>' }], path.includes('..') || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\\') || path.includes('%') || path.includes('//')
      ? 'path_traversal' : 'unsafe_path');
  }
  invalid([base[0], { ...base[0], content: '<p>dup</p>' }], 'duplicate_path');
  invalid([], 'empty_output');

  // Unauthorized output types/assets and output allowlist mismatch.
  invalid([base[0], { path: 'app.js', content: 'alert(1)' }], 'unauthorized_asset');
  invalid([base[0], { path: 'logo.png', content: 'x' }], 'unauthorized_asset');
  invalid([base[0], { path: 'extra.html', content: '<p>x</p>' }], 'output_not_allowed',
    { expectedLocalPaths: ['index.html', 'site.css'] });
  invalid([{ path: 'about.html', content: '<p>x</p>' }], 'missing_index');

  // Malicious links/markup (including entity-obfuscated javascript:).
  for (const content of [
    '<a href="javascript:alert(1)">x</a>',
    '<a href="java&#115;cript:alert(1)">x</a>',
    '<a href="javascript&#58;alert(1)">x</a>',
    '<a href="data:text/html,<script>x</script>">x</a>',
    '<a href="//evil.example">x</a>',
    '<a href="https://evil.example">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<img src="/x.png" onerror="x">',
    '<script>alert(1)</script>',
    '<style>.x{background:url(javascript:alert(1))}</style>',
    '<style>@import url(https://evil.example/x.css);</style>',
    '<div onclick="alert(1)">x</div>'
  ]) {
    const result = ws27.validateStandaloneOutputFiles([{ path: 'index.html', content }]);
    assert.equal(result.ok, false, content);
    assert.ok(result.errors.some(error => error.code === 'malicious_link' || error.code === 'forbidden_markup'),
      content + ' => ' + JSON.stringify(result.errors));
  }

  // Secrets and customer data patterns.
  for (const content of [
    '<p>' + 'ghp_' + 'a'.repeat(30) + '</p>',
    '<p>' + 'cfat_' + 'b'.repeat(30) + '</p>',
    '<p>-----BEGIN PRIVATE KEY-----</p>',
    '<p>Bearer ' + 'c'.repeat(30) + '</p>',
    '<p>api_key: "1234567890abcdef"</p>'
  ]) {
    const result = ws27.validateStandaloneOutputFiles([{ path: 'index.html', content }]);
    assert.ok(result.errors.some(error => error.code === 'secret_detected'), content);
  }
  for (const [path, content] of [
    ['index.html', '<p>INSERT INTO submissions VALUES (1)</p>'],
    ['index.html', '<p>SQLite format 3</p>'],
    ['index.html', '<pre>"submissions": []</pre>'],
    ['index.html', '<p>customer_email=someone@example.test</p>'],
    ['submissions/index.html', '<p>x</p>'],
    ['private/index.html', '<p>x</p>']
  ]) {
    const result = ws27.validateStandaloneOutputFiles([{ path, content }]);
    assert.ok(result.errors.some(error => error.code === 'customer_data_detected'), path + ' ' + content);
  }

  // Oversized file / too many files / too many archive files.
  invalid([{ path: 'index.html', content: 'a'.repeat(ws27.WS27_LIMITS.maxStaticFileBytes + 1) }], 'file_too_large');
  invalid(Array.from({ length: ws27.WS27_LIMITS.maxStaticFiles + 1 }, (_, index) => ({
    path: index === 0 ? 'index.html' : 'p' + index + '.html',
    content: '<p>x</p>'
  })), 'too_many_files');
  assert.throws(() => ws27.writeStoreZip([{ path: '../evil.txt', content: 'x' }]), TypeError);
  assert.throws(() => ws27.writeStoreZip([{ path: 'a//b.txt', content: 'x' }]), TypeError);

  // Source validator: missing/extra/traversal/secret/customer data/oversize.
  const exported = new Map(ws27.readStoreZip(ws27.createStandaloneExport({
    host: makeHost(), approvedOutput: approvedOutput(), engineSources: collectEngineSourceFiles()
  }).sourcePackage.archive.bytes).map(entry => [entry.path, Buffer.from(entry.bytes).toString('utf8')]));
  const completeSource = [...ws27.WS27_ENGINE_SOURCE_PATHS, ...ws27.WS27_SOURCE_FIXED_FILES]
    .map(path => ({ path, content: exported.get(path) }));
  assert.equal(ws27.validateStandaloneSourceFiles(completeSource).ok, true);
  const sourceInvalid = (mutator, code) => {
    const copy = completeSource.map(file => ({ ...file }));
    mutator(copy);
    const result = ws27.validateStandaloneSourceFiles(copy);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(error => error.code === code), code + ' => ' + JSON.stringify(result.errors));
  };
  sourceInvalid(files => files.push({ path: '../evil.txt', content: 'x' }), 'path_traversal');
  sourceInvalid(files => files.push({ path: 'extra.txt', content: 'x' }), 'unauthorized_source_path');
  sourceInvalid(files => files.pop(), 'output_mismatch');
  sourceInvalid(files => files.splice(0, 1), 'engine_source_mismatch');
  sourceInvalid(files => {
    files.find(file => file.path === 'README.md').content = 'api_key: "1234567890abcdef"\n';
  }, 'secret_detected');
  sourceInvalid(files => {
    files.find(file => file.path === 'README.md').content = 'INSERT INTO submissions VALUES (1)\n';
  }, 'customer_data_detected');
  sourceInvalid(files => {
    files.find(file => file.path === 'README.md').content = 'x'.repeat(ws27.WS27_LIMITS.maxSourceFileBytes + 1);
  }, 'file_too_large');
});

test('createStandaloneExport refuses unauth/disabled/stale/tampered/callback evidence before any export', () => {
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });
  const engineSources = collectEngineSourceFiles();
  const expectCode = (fn, pattern) => {
    assert.throws(fn, error => {
      assert.match(error.code ?? '', pattern);
      return true;
    });
  };
  expectCode(() => ws27.createStandaloneExport({
    host: makeHost({ session: { authenticated: false } }), approvedOutput: approved, engineSources
  }), /^forbidden$/);
  expectCode(() => ws27.createStandaloneExport({
    host: makeHost({ session: { tenantId: 'other' } }), approvedOutput: approved, engineSources
  }), /^forbidden$/);
  expectCode(() => ws27.createStandaloneExport({
    host: makeHost({ config: { ...host.config, enabled: false } }), approvedOutput: approved, engineSources
  }), /^disabled$/);
  const staleHost = makeHost({ site: { revision: '2' } });
  expectCode(() => ws27.createStandaloneExport({
    host: staleHost, approvedOutput: approved, preview, engineSources
  }), /^(stale_preview|preview_content_mismatch|preview_mismatch|manifest_mismatch)$/);
  const tamperedPreview = {
    ...preview,
    files: [{ ...preview.files[0], content: preview.files[0].content + '<!-- changed -->' }, ...preview.files.slice(1)]
  };
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, preview: tamperedPreview, engineSources
  }), /^(preview_content_mismatch|preview_mismatch|artifact_mismatch|stale_preview)$/);
  expectCode(() => ws27.createStandaloneExport({ host, approvedOutput: approved }), /^engine_sources_required$/);
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources: [...engineSources, { path: '../evil.mjs', content: 'x' }]
  }), /^path_traversal$/);
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources: [...engineSources, { path: 'extra.mjs', content: 'x' }]
  }), /^unauthorized_source_path$/);
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources: engineSources.slice(1)
  }), /^engine_source_mismatch$/);
  const oversized = engineSources.map((file, index) => index === 0
    ? { ...file, content: 'x'.repeat(ws27.WS27_LIMITS.maxEngineFileBytes + 1) }
    : file);
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources: oversized
  }), /^engine_source_too_large$/);
  let callbackCalls = 0;
  const callback = () => {
    callbackCalls += 1;
    return 'called';
  };
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources, hook: callback
  }), /^unknown_option$/);
  expectCode(() => ws27.createStandaloneExport({
    host: { ...host, hook: callback }, approvedOutput: approved, engineSources
  }), /^(invalid_host|callback_not_accepted)$/);
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, preview: { ...preview, hook: callback }, engineSources
  }), /^callback_not_accepted$/);
  expectCode(() => ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources: [...engineSources.slice(0, -1), { ...engineSources.at(-1), hook: callback }]
  }), /^callback_not_accepted$/);
  assert.equal(callbackCalls, 0);
});

test('only exact approved evidence reaches the standalone export sink; every stale approval is refused', () => {
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });
  const engineSources = collectEngineSourceFiles();
  const report = acceptedReport();
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  const approval = {
    ownerId: host.site.ownerId,
    action: 'export',
    scope: ws27.WS27_APPROVED_SCOPE,
    digest: preview.digest,
    reportHash: createHash('sha256').update(canonicalJson(report)).digest('hex')
  };
  const trusted = {
    ...host,
    approval,
    report,
    decision: {
      adr: 'ADR-WS24-001',
      scope: ws27.WS27_APPROVED_SCOPE,
      status: 'owner-approved'
    }
  };

  const sinkCalls = [];
  const returned = ws27.exportApprovedStandalone({
    host: trusted,
    approvedOutput: approved,
    preview,
    engineSources,
    sink: bundle => {
      sinkCalls.push(bundle);
      return 'exported';
    }
  });
  assert.equal(returned, 'exported');
  assert.equal(sinkCalls.length, 1);
  assert.equal(sinkCalls[0].schema, ws27.WS27_SCHEMA);
  assert.equal(sinkCalls[0].staticBuild.files[0].content, preview.files[0].content);
  assert.equal(sinkCalls[0].sourcePackage.archive.sha256, ws27.createStandaloneExport({
    host, approvedOutput: approved, engineSources
  }).sourcePackage.archive.sha256);

  const refusals = [
    [{ ...trusted, decision: null }, /scope_required/],
    [{ ...trusted, approval: null }, /approval_required/],
    [{ ...trusted, approval: { ...approval, digest: 'old' } }, /approval_required/],
    [{ ...trusted, approval: { ...approval, reportHash: '0'.repeat(64) } }, /approval_required/],
    [{ ...trusted, approval: { ...approval, ownerId: 'other' } }, /approval_required/],
    [{ ...trusted, report: { ...report, status: 'substituted' } }, /approval_required/],
    [{ ...trusted, session: { ...trusted.session, tenantId: 'other' } }, /forbidden/],
    [{ ...trusted, site: { ...trusted.site, revision: '2' } }, /stale_preview|preview_content_mismatch|preview_mismatch/],
    [{ ...trusted, config: { ...trusted.config, enabled: false } }, /disabled/]
  ];
  for (const [mutatedHost, pattern] of refusals) {
    sinkCalls.length = 0;
    assert.throws(() => ws27.exportApprovedStandalone({
      host: mutatedHost,
      approvedOutput: approved,
      preview,
      engineSources,
      sink: bundle => sinkCalls.push(bundle)
    }), pattern);
    assert.equal(sinkCalls.length, 0);
  }

  for (const modifiedPreview of [
    { ...preview, files: [{ ...preview.files[0], content: preview.files[0].content + 'x' }] },
    { ...preview, manifest: { ...preview.manifest, buildHash: 'b'.repeat(64) } },
    { ...preview, digest: 'b'.repeat(64) },
    { ...preview, manifestDigest: 'b'.repeat(64) },
    { ...preview, buildHash: 'b'.repeat(64) },
    { ...preview, previewOnly: false },
    { ...preview, publication: true },
    { ...preview, specJson: approved.specJson + ' ' },
    { ...preview, identityDigest: 'b'.repeat(64) }
  ]) {
    sinkCalls.length = 0;
    assert.throws(() => ws27.exportApprovedStandalone({
      host: trusted,
      approvedOutput: approved,
      preview: modifiedPreview,
      engineSources,
      sink: bundle => sinkCalls.push(bundle)
    }));
    assert.equal(sinkCalls.length, 0);
  }
  for (const engineRefusal of [
    [...engineSources, { path: '../evil.mjs', content: 'x' }],
    [...engineSources, { path: 'extra.mjs', content: 'x' }],
    engineSources.slice(1)
  ]) {
    sinkCalls.length = 0;
    assert.throws(() => ws27.exportApprovedStandalone({
      host: trusted,
      approvedOutput: approved,
      preview,
      engineSources: engineRefusal,
      sink: bundle => sinkCalls.push(bundle)
    }));
    assert.equal(sinkCalls.length, 0);
  }
  // F-003: allowlisted paths with substituted contents never reach packaging or the sink.
  for (const suffix of ['\n// ghp_' + 'a'.repeat(36) + '\n', '\nconsole.log(123);\n']) {
    const substituted = engineSources.map((file, index) =>
      index === 0 ? { ...file, content: file.content + suffix } : file);
    const options = { host: trusted, approvedOutput: approved, preview, engineSources: substituted };
    sinkCalls.length = 0;
    assert.throws(() => ws27.exportApprovedStandalone({
      ...options, sink: bundle => sinkCalls.push(bundle)
    }), { code: 'engine_source_mismatch' });
    assert.equal(sinkCalls.length, 0);
    assert.throws(() => ws27.createStandaloneExport(options), { code: 'engine_source_mismatch' });
  }

  let callbackCalls = 0;
  const callback = () => {
    callbackCalls += 1;
    return 'called';
  };
  sinkCalls.length = 0;
  assert.throws(() => ws27.exportApprovedStandalone({
    host: { ...trusted, hook: callback },
    approvedOutput: approved,
    preview,
    engineSources,
    sink: bundle => sinkCalls.push(bundle)
  }), { code: 'callback_not_accepted' });
  assert.throws(() => ws27.exportApprovedStandalone({
    host: trusted,
    approvedOutput: approved,
    preview: { ...preview, hook: callback },
    engineSources,
    sink: bundle => sinkCalls.push(bundle)
  }), { code: 'callback_not_accepted' });
  assert.throws(() => ws27.exportApprovedStandalone({
    host: trusted,
    approvedOutput: approved,
    preview,
    engineSources,
    sink: 'not-a-function'
  }), { code: 'invalid_options' });
  assert.equal(callbackCalls, 0);
  assert.equal(sinkCalls.length, 0);
});
