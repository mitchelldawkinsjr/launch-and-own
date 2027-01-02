// WS26 deterministic generation and exact preview tests.
// Proves the existing WS24 review/export gate and WS6 static composition
// exporter consume approved WS25 modular output deterministically, manifests
// include routes/assets/content/build hashes, preview bytes are reproducible,
// stale/substituted previews and approvals are refused without calling the
// sink, and untrusted callbacks are never invoked.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws26 from '../../src/ws26-deterministic/index.js';
import * as ws25 from '../../src/ws25-approved/index.js';
import * as ws24 from '../../src/ws24-security/index.js';
import * as ws23 from '../../src/ws23-verify/index.js';
import * as ws10 from '../../src/ws10-independent/index.mjs';
import { collectWs23Snapshot } from '../../src/ws23-verify/cli.js';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../../src/ws10-independent/repository.mjs';
import { canonicalJson } from '../../src/ws23-verify/shared.js';
import { composeSite } from '../../src/ws6-implement/index.mjs';
import { DEFAULT_MODULE_REGISTRY } from '../../src/ws5-implement/index.mjs';
import { sha256Hex } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const hostFixture = JSON.parse(readFileSync(
  new URL('../../src/ws26-deterministic/fixtures/host.json', import.meta.url), 'utf8'));
const briefFixture = JSON.parse(readFileSync(
  new URL('../../src/ws25-approved/fixtures/sample-brief.json', import.meta.url), 'utf8'));

function makeHost(overrides = {}) {
  return {
    session: { ...hostFixture.session, ...(overrides.session ?? {}) },
    site: { ...hostFixture.site, ...(overrides.site ?? {}) },
    config: Object.hasOwn(overrides, 'config')
      ? overrides.config
      : { ...hostFixture.config }
  };
}

function approvedOutput() {
  return ws25.adaptManualBriefToSiteSpec(briefFixture, { config: { ...hostFixture.config } });
}

function acceptedReport(m4Binding = {}) {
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
        catalogRevision,
        ...m4Binding
      }
    }
  } });
}

test('approved modular output deterministically generates exact WS6 files, routes, assets and hash manifest', async () => {
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });

  assert.equal(preview.schema, ws26.WS26_PREVIEW_SCHEMA);
  assert.equal(preview.version, ws26.WS26_PREVIEW_VERSION);
  assert.equal(preview.ok, true);
  assert.equal(preview.approvedScope, ws26.WS26_APPROVED_SCOPE);
  assert.equal(preview.source, 'site-spec');
  assert.equal(preview.importedZipSeparate, true);
  assert.equal(preview.previewOnly, true);
  assert.equal(preview.approvalRecorded, false);
  assert.equal(preview.publication, false);
  assert.equal(preview.ownerApprovalRequired, true);
  assert.equal(preview.specDigest, approved.specDigest);
  assert.equal(preview.planDigest, preview.digest);
  assert.equal(Object.isFrozen(preview), true);
  assert.equal(Object.isFrozen(preview.files), true);

  const manifest = preview.manifest;
  assert.equal(manifest.schema, ws26.WS26_BUILD_MANIFEST_SCHEMA);
  assert.equal(manifest.version, ws26.WS26_BUILD_MANIFEST_VERSION);
  assert.equal(manifest.approvedScope, ws26.WS26_APPROVED_SCOPE);
  assert.equal(manifest.approvalRecorded, false);
  assert.equal(manifest.publication, false);
  assert.equal(manifest.ownerApprovalRequired, true);
  assert.equal(manifest.specDigest, approved.specDigest);
  assert.equal(manifest.planDigest, preview.digest);
  assert.equal(manifest.scope, ws26.WS26_APPROVED_SCOPE);
  assert.equal(manifest.layout, 'single-page');
  assert.equal(manifest.generator.renderer, 'existing-ws6-composeSite');

  assert.equal(manifest.routes.length, 1);
  assert.deepEqual(manifest.routes.map(route => route.page), ['index']);
  assert.equal(manifest.routes[0].filePath, 'public/index.html');
  assert.equal(manifest.routes[0].localPath, 'index.html');
  assert.equal(manifest.routes[0].urlPath, '/');
  assert.deepEqual([...manifest.routes[0].urlAliases], ['/index.html']);
  assert.equal(manifest.routes[0].sha256, preview.files[0].sha256);
  assert.equal(manifest.routes[0].bytes, preview.files[0].bytes);
  assert.equal(manifest.routePlan.layout, 'single-page');
  assert.equal(manifest.routePlan.pages.length, 1);
  assert.match(manifest.routePlan.digest, /^[a-f0-9]{64}$/);

  assert.equal(manifest.assets.count, 0);
  assert.equal(manifest.assets.items.length, 0);
  assert.deepEqual([...manifest.assets.items], []);
  assert.deepEqual([...manifest.assets.externalRequests], []);
  assert.deepEqual(manifest.assets.fileAssets, [manifest.files[1]]);
  assert.equal(manifest.assets.inlineStyles.length, 0);
  assert.equal(manifest.files[1].path, 'public/site.css');
  assert.equal(manifest.files[1].sha256, preview.files[1].sha256);
  assert.equal(manifest.files[1].bytes, preview.files[1].bytes);
  assert.match(manifest.assets.digest, /^[a-f0-9]{64}$/);

  assert.equal(manifest.files.length, 2);
  assert.deepEqual(manifest.files, [{
    path: preview.files[0].path,
    localPath: preview.files[0].localPath,
    sha256: preview.files[0].sha256,
    bytes: preview.files[0].bytes
  }, manifest.assets.fileAssets[0]]);
  assert.deepEqual(manifest.counts, { files: 2, routes: 1, assets: 0, inlineStyles: 0 });
  for (const hash of [preview.contentHash, preview.buildHash, manifest.contentHash,
    manifest.routeHash, manifest.assetHash, manifest.buildHash, preview.manifestDigest]) {
    assert.match(hash, /^[a-f0-9]{64}$/);
  }
  assert.equal(manifest.contentHash, ws26.contentDigest(preview.files));
  assert.equal(manifest.buildHash, ws26.computeBuildHash({
    approvedScope: manifest.approvedScope,
    specDigest: manifest.specDigest,
    planDigest: manifest.planDigest,
    contentHash: manifest.contentHash,
    routeHash: manifest.routeHash,
    assetHash: manifest.assetHash,
    layout: manifest.layout,
    preset: manifest.preset,
    colorMode: manifest.colorMode,
    density: manifest.density,
    fileCount: manifest.files.length,
    routeCount: manifest.routes.length,
    assetCount: manifest.assets.count
  }));
  assert.equal(preview.manifestDigest, ws26.manifestDigest(manifest));
  assert.equal(preview.previewManifestBytes, JSON.stringify(manifest, null, 2) + '\n');
  assert.deepEqual(JSON.parse(preview.previewManifestBytes), manifest);

  // Existing WS24 review and WS6 composeSite produce the exact same bytes.
  const reviewed = ws24.review(host, approved.specJson);
  assert.equal(preview.digest, reviewed.digest);
  assert.deepEqual(preview.plan, reviewed.plan);
  assert.deepEqual(preview.files, reviewed.files);

  const identity = {
    tenantId: host.site.tenantId,
    ownerId: host.site.ownerId,
    siteId: host.site.id,
    revision: host.site.revision
  };
  const scopeKey = 'site:' + sha256Hex(canonicalJson(identity));
  const bundle = composeSite(approved.spec, { registry: DEFAULT_MODULE_REGISTRY, scopeKey });
  assert.equal(bundle.files.length, preview.files.length);
  assert.equal(bundle.files[0].content, preview.files[0].content);
  assert.equal(bundle.files[0].sha256, preview.files[0].sha256);
  assert.deepEqual(bundle.localAssets.items, manifest.assets.items);
  assert.equal(bundle.exportManifest.specDigest, approved.specDigest);

  // Reproducible preview bytes across repeated generation and raw spec input.
  const again = ws26.generateExactPreview({ host, approvedOutput: approved });
  assert.equal(again.manifestDigest, preview.manifestDigest);
  assert.equal(again.buildHash, preview.buildHash);
  assert.equal(again.previewManifestBytes, preview.previewManifestBytes);
  assert.deepEqual(again.manifest, preview.manifest);
  assert.deepEqual(again.files, preview.files);
  const rawSpec = ws26.generateExactPreview({ host, specJson: approved.specJson });
  assert.equal(rawSpec.manifestDigest, preview.manifestDigest);
  assert.equal(rawSpec.buildHash, preview.buildHash);
  assert.equal(rawSpec.previewManifestBytes, preview.previewManifestBytes);
  const fromBrief = await ws26.generateBriefExactPreview(briefFixture, { host });
  assert.equal(fromBrief.manifestDigest, preview.manifestDigest);
  assert.deepEqual(fromBrief.files, preview.files);

  // Host, opt-in, ownership and ZIP separation boundaries hold.
  assert.throws(() => ws26.generateExactPreview({
    host: makeHost({ config: { ...hostFixture.config, enabled: false } }),
    approvedOutput: approved
  }), { message: 'disabled' });
  assert.throws(() => ws26.generateExactPreview({
    host: makeHost({ config: undefined }),
    approvedOutput: approved
  }), { message: 'disabled' });
  assert.throws(() => ws26.generateExactPreview({
    host: makeHost({ session: { authenticated: false } }),
    approvedOutput: approved
  }), { message: 'forbidden' });
  assert.throws(() => ws26.generateExactPreview({
    host: makeHost({ session: { tenantId: 'other-tenant' } }),
    approvedOutput: approved
  }), { message: 'forbidden' });
  assert.throws(() => ws26.generateExactPreview({
    host: makeHost({ site: { ownerId: 'other-owner' } }),
    approvedOutput: approved
  }), { message: 'forbidden' });
  assert.throws(() => ws25.adaptManualBriefToSiteSpec(
    { ...briefFixture, source: 'imported-zip' },
    { config: { ...hostFixture.config } }
  ), { code: 'imported_zip_separate' });

  // Revision changes alter the exact preview bytes and hashes.
  const nextRevision = ws26.generateExactPreview({
    host: makeHost({ site: { revision: '2' } }),
    approvedOutput: approved
  });
  assert.notEqual(nextRevision.digest, preview.digest);
  assert.notEqual(nextRevision.buildHash, preview.buildHash);
  assert.notEqual(nextRevision.files[0].content, preview.files[0].content);
  assert.ok(ROOT.length > 0);
});

test('untrusted approved output, callbacks and tampering are refused without invoking callbacks', () => {
  const host = makeHost();
  const approved = approvedOutput();
  let calls = 0;

  for (const mutant of [
    { ...approved, specDigest: 'f'.repeat(64) },
    { ...approved, specJson: approved.specJson.replace('Alder', 'Other') },
    { ...approved, extra: 'unknown' },
    { ...approved, source: 'imported-zip' },
    { ...approved, approvedScope: 'other-scope' },
    { ...approved, importZipSeparate: true },
    { ...approved, validation: { ...approved.validation, registryDigest: '0'.repeat(64) } },
    { ...approved, validation: { ...approved.validation, ok: false } }
  ]) {
    assert.throws(() => ws26.generateExactPreview({ host, approvedOutput: mutant }),
      /invalid_approved_output|approved_output_mismatch/);
  }

  const forgedSecret = {
    ...approved,
    spec: { ...approved.spec, name: 'cfat_' + 'a'.repeat(40) },
    specJson: canonicalJson({ ...approved.spec, name: 'cfat_' + 'a'.repeat(40) }),
    specDigest: sha256Hex(canonicalJson({ ...approved.spec, name: 'cfat_' + 'a'.repeat(40) }))
  };
  assert.throws(() => ws26.generateExactPreview({ host, approvedOutput: forgedSecret }),
    { message: 'unsafe_content' });

  const forgedContactForm = (() => {
    const spec = { ...approved.spec, modules: [...approved.spec.modules, { id: 'contact.form' }] };
    const specJson = canonicalJson(spec);
    return { ...approved, spec, specJson, specDigest: sha256Hex(specJson) };
  })();
  assert.throws(() => ws26.generateExactPreview({ host, approvedOutput: forgedContactForm }),
    { message: 'invalid_selection' });

  const callbackHost = makeHost();
  callbackHost.session.onLogin = () => { calls += 1; };
  assert.throws(() => ws26.generateExactPreview({ host: callbackHost, approvedOutput: approved }),
    { code: 'callback_not_accepted' });
  const callbackOutput = { ...approved, hook: () => { calls += 1; } };
  assert.throws(() => ws26.generateExactPreview({ host, approvedOutput: callbackOutput }),
    { code: 'callback_not_accepted' });
  assert.throws(() => ws26.generateExactPreview({ host, approvedOutput: approved, onReady: () => { calls += 1; } }),
    { code: 'unknown_option' });
  assert.throws(() => ws26.generateExactPreview({ host: { ...host, callback: () => { calls += 1; } }, approvedOutput: approved }),
    { code: 'callback_not_accepted' });
  assert.equal(calls, 0);
});

test('exact preview verification refuses stale, substituted or mismatched evidence', () => {
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });

  const ok = ws26.verifyExactPreview({ host, approvedOutput: approved, preview });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.equal(ok.reproduced, true);
  assert.equal(ok.previewDigest, preview.digest);
  assert.equal(ok.manifestDigest, preview.manifestDigest);
  assert.equal(ok.contentHash, preview.contentHash);
  assert.equal(ok.buildHash, preview.buildHash);

  // WS24 review preview (no manifest fields yet) verifies against exact output.
  const reviewed = ws24.review(host, approved.specJson);
  assert.equal(ws26.verifyExactPreview({ host, approvedOutput: approved, preview: reviewed }).ok, true);
  // Generated preview carries its canonical spec, so verification/export can
  // omit the repeated approved output argument.
  assert.equal(ws26.verifyExactPreview({ host, preview }).ok, true);

  const freshHost = makeHost({ site: { revision: '2' } });
  const stale = ws26.verifyExactPreview({ host: freshHost, approvedOutput: approved, preview });
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(entry => entry.code === 'stale_preview'));
  assert.ok(stale.errors.some(entry => entry.code === 'preview_content_mismatch'));

  const modifiedFile = {
    ...preview,
    files: [{ ...preview.files[0], content: preview.files[0].content + '<!-- changed -->' }]
  };
  const fileCheck = ws26.verifyExactPreview({ host, approvedOutput: approved, preview: modifiedFile });
  assert.equal(fileCheck.ok, false);
  assert.ok(fileCheck.errors.some(entry => entry.code === 'preview_content_mismatch'));

  const modifiedDigest = { ...preview, digest: 'b'.repeat(64) };
  assert.ok(ws26.verifyExactPreview({ host, approvedOutput: approved, preview: modifiedDigest })
    .errors.some(entry => entry.code === 'stale_preview'));

  const modifiedManifest = { ...preview, manifest: { ...preview.manifest, buildHash: 'b'.repeat(64) } };
  assert.ok(ws26.verifyExactPreview({ host, approvedOutput: approved, preview: modifiedManifest })
    .errors.some(entry => entry.code === 'manifest_mismatch'));

  const wrongManifest = { ...preview.manifest, contentHash: 'b'.repeat(64) };
  assert.ok(ws26.verifyExactPreview({ host, approvedOutput: approved, preview, manifest: wrongManifest })
    .errors.some(entry => entry.code === 'manifest_mismatch'));

  const modifiedRoutes = {
    ...preview,
    routes: [{ ...preview.routes[0], urlPath: '/changed/' }]
  };
  assert.ok(ws26.verifyExactPreview({ host, approvedOutput: approved, preview: modifiedRoutes })
    .errors.some(entry => entry.code === 'manifest_mismatch'));

  const modifiedBytes = { ...preview, previewManifestBytes: preview.previewManifestBytes + ' ' };
  assert.ok(ws26.verifyExactPreview({ host, approvedOutput: approved, preview: modifiedBytes })
    .errors.some(entry => entry.code === 'manifest_mismatch'));

  // Stripping required exact-preview evidence is a refusal, not an implicit pass.
  for (const key of ['manifest', 'manifestDigest', 'previewManifestBytes', 'contentHash',
    'buildHash', 'routes', 'routePlan', 'assets', 'seo', 'specDigest', 'planDigest',
    'specJson', 'identityDigest', 'files', 'plan', 'digest']) {
    const stripped = { ...preview };
    delete stripped[key];
    const result = ws26.verifyExactPreview({ host, approvedOutput: approved, preview: stripped });
    assert.equal(result.ok, false, 'stripped ' + key + ' must not verify');
    assert.ok(result.errors.some(entry => entry.path === 'preview.' + key));
  }

  // Substituted semantic flags, spec JSON, errors and unknown schema are refused.
  for (const tampered of [
    { ...preview, previewOnly: false },
    { ...preview, approvalRecorded: true },
    { ...preview, publication: true },
    { ...preview, ownerApprovalRequired: false },
    { ...preview, schema: 'launch-and-own/other-preview' },
    { ...preview, version: 2 },
    { ...preview, errors: [{ code: 'forged' }] },
    { ...preview, specJson: approved.specJson + ' ' },
    { ...preview, identityDigest: 'b'.repeat(64) },
    { ...preview, planDigest: 'b'.repeat(64) },
    { ...preview, specDigest: 'b'.repeat(64) }
  ]) {
    const result = ws26.verifyExactPreview({ host, approvedOutput: approved, preview: tampered });
    assert.equal(result.ok, false);
  }
});

test('F-001: the historical and WS35 M4 baselines stay pinned and their approvals never authorize WS36 export', () => {
  // Historical accepted baseline preserved independently of regenerated
  // WS35 and WS36 candidate evidence.
  const historical = ws23.WS23_M4_ACCEPTED_BASELINE;
  assert.equal(historical.handoffDigest, '652208db6de161e068148066ed9d24d1f738408246f2e95f710256ba2669ce2a');
  assert.equal(historical.matrixDigest, '1eedae7022481484');
  assert.equal(historical.reviewDigest, '1d6bbcc17611d561608a411ec201921c5f29f9e8022bf967d33acc8195c0885f');
  assert.equal(historical.performanceDigest, '6f2321cb3d68da422eb9cbad52b01925cd02eb3640e4c33c5b781a0b7d664f92');
  assert.deepEqual(historical.catalogRevision, {
    ws17RegistryId: 'launch-and-own/ws17-reconciled-registry',
    ws17RegistrySchema: 'launch-and-own/module-registry',
    ws17RegistryVersion: 1,
    ws17RegistryDigest: '91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405',
    ws17CatalogDigest: '5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5',
    variantCount: 35,
    familyCount: 18,
    ws20CatalogDigest: 'bcd76831dab6cdfe82f9838a492ed5f6ff91d854439a3f666463fce72e38a747',
    ws20ConfigDigest: '92eb5b2fecc7121ecd19baf0989599a480efcebe0698786a7130f6cf519919ef',
    ws20RegistryDigest: '67f30aef4af55e389cb9a5b1eae1ae28d8cf49472a114766eae393d6c83f17eb',
    ws20PreviewDigest: '3026128d240d420ab0ac22ecbf737983a664b60522968a7022d46287746bc4b1',
    bundledSiteIds: [
      'industry-nonprofit',
      'industry-home-services',
      'industry-wellness-creator',
      'industry-professional-services',
      'site-multi-page-fieldnote',
      'site-single-page-signal'
    ],
    deviceWidths: [
      { id: 'mobile', label: 'Mobile', width: 375, height: 900 },
      { id: 'tablet', label: 'Tablet', width: 768, height: 1024 },
      { id: 'desktop', label: 'Desktop', width: 1440, height: 1000 }
    ],
    breakpoints: { narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 }
  });
  const ws35 = ws23.WS23_M4_WS35_CANDIDATE;
  assert.equal(ws35.candidateId, 'WS35');
  assert.equal(ws35.handoffDigest, '9eeaff1fe8a6cba97b027f15dd7af81aa56cd4f9e26dbbf92592e6178f8685f3');
  const candidate = ws23.WS23_M4_WS36_CANDIDATE;
  assert.equal(candidate.candidateId, 'WS36');
  assert.equal(candidate.handoffDigest, 'b650ba8dfd9d885d1ff72fe6adb95727fae698ae3015ae02375d5ee822c8c11a');
  assert.notEqual(candidate.handoffDigest, ws35.handoffDigest);
  assert.notEqual(candidate.handoffDigest, historical.handoffDigest);
  assert.notEqual(candidate.catalogRevision.ws20PreviewDigest,
    historical.catalogRevision.ws20PreviewDigest);
  assert.equal(ws23.WS23_M4_ACTIVE_BASELINE, candidate);
  assert.equal(historical.selfApproved, false);
  assert.equal(historical.acceptanceRecorded, false);
  assert.equal(candidate.selfApproved, false);
  assert.equal(candidate.acceptanceRecorded, false);

  // Revision-specific approval paths: the historical approval is valid only
  // for the historical baseline, and each candidate approval only for its own revision.
  const record = {
    schema: ws23.WS23_M4_ACCEPTANCE_POLICY.ownerApprovalSchema,
    version: 1,
    reviewer: 'Test owner',
    role: 'Repository owner',
    decision: 'approved',
    recordedAt: '2026-12-30',
    notes: 'Synthetic test'
  };
  const historicalApproval = {
    ...record,
    handoffDigest: historical.handoffDigest,
    catalogRevision: historical.catalogRevision
  };
  const candidateApproval = {
    ...record,
    handoffDigest: candidate.handoffDigest,
    catalogRevision: candidate.catalogRevision
  };
  assert.equal(ws23.validateM4OwnerApproval(historicalApproval, { baseline: 'historical' }).ok, true);
  assert.equal(ws23.validateM4OwnerApproval(historicalApproval, { baseline: 'candidate' }).ok, false);
  assert.deepEqual(
    ws23.validateM4OwnerApproval(historicalApproval, { baseline: 'candidate' }).errors.map(entry => entry.code),
    ['stale_or_substituted_handoff_digest', 'stale_or_substituted_catalog_revision']);
  assert.equal(ws23.validateM4OwnerApproval(candidateApproval, { baseline: 'candidate' }).ok, true);
  assert.equal(ws23.validateM4OwnerApproval(candidateApproval, { baseline: 'historical' }).ok, false);
  const ws35Approval = { ...record, handoffDigest: ws35.handoffDigest, catalogRevision: ws35.catalogRevision };
  assert.equal(ws23.validateM4OwnerApproval(ws35Approval, { baseline: 'ws35' }).ok, true);
  assert.equal(ws23.validateM4OwnerApproval(ws35Approval, { baseline: 'candidate' }).ok, false);
  assert.equal(ws23.validateM4OwnerApproval(candidateApproval, { baseline: 'ws35' }).ok, false);
  assert.equal(ws23.validateM4OwnerApproval(candidateApproval, { baseline: 'ws36' }).ok, true);

  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });

  // A superseded approval never authorizes the WS36 candidate report or export.
  for (const superseded of [historical, ws35]) {
    const report = acceptedReport({
      handoffDigest: superseded.handoffDigest,
      catalogRevision: superseded.catalogRevision
    });
    assert.equal(report.ok, false);
    assert.equal(report.acceptance.m4.accepted, false);
    assert.equal(report.acceptance.m4.baseline.handoffDigest, candidate.handoffDigest);
    assert.deepEqual(report.acceptance.m4.errors.map(entry => entry.code),
      ['stale_or_substituted_handoff_digest', 'stale_or_substituted_catalog_revision']);

    let calls = 0;
    assert.throws(() => ws26.exportApprovedModular({
      host: {
        ...host,
        report,
        approval: {
          ownerId: host.site.ownerId,
          action: 'export',
          scope: ws26.WS26_APPROVED_SCOPE,
          digest: preview.digest,
          reportHash: createHash('sha256').update(canonicalJson(report)).digest('hex')
        },
        decision: { adr: 'ADR-WS24-001', scope: ws26.WS26_APPROVED_SCOPE, status: 'owner-approved' }
      },
      approvedOutput: approved,
      preview,
      sink: () => { calls += 1; }
    }), /approval_required/);
    assert.equal(calls, 0);
  }

  // Fresh candidate approval is accepted and reaches the sink exactly once.
  const freshReport = acceptedReport();
  assert.equal(freshReport.ok, true, JSON.stringify(freshReport.acceptance.m4.errors));
  assert.equal(freshReport.acceptance.m4.accepted, true);
  assert.equal(freshReport.acceptance.m4.baseline.handoffDigest, candidate.handoffDigest);
  let freshCalls = 0;
  ws26.exportApprovedModular({
    host: {
      ...host,
      report: freshReport,
      approval: {
        ownerId: host.site.ownerId,
        action: 'export',
        scope: ws26.WS26_APPROVED_SCOPE,
        digest: preview.digest,
        reportHash: createHash('sha256').update(canonicalJson(freshReport)).digest('hex')
      },
      decision: { adr: 'ADR-WS24-001', scope: ws26.WS26_APPROVED_SCOPE, status: 'owner-approved' }
    },
    approvedOutput: approved,
    preview,
    sink: () => { freshCalls += 1; }
  });
  assert.equal(freshCalls, 1);
});

test('only exact approved bytes reach the sink and every stale approval is refused', () => {
  const host = makeHost();
  const approved = approvedOutput();
  const preview = ws26.generateExactPreview({ host, approvedOutput: approved });
  const report = acceptedReport();
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  const approval = {
    ownerId: host.site.ownerId,
    action: 'export',
    scope: ws26.WS26_APPROVED_SCOPE,
    digest: preview.digest,
    reportHash: createHash('sha256').update(canonicalJson(report)).digest('hex')
  };
  const trusted = {
    ...host,
    approval,
    report,
    decision: {
      adr: 'ADR-WS24-001',
      scope: ws26.WS26_APPROVED_SCOPE,
      status: 'owner-approved'
    }
  };

  const writes = [];
  const returned = ws26.exportApprovedModular({
    host: trusted,
    approvedOutput: approved,
    preview,
    sink: files => {
      writes.push(files);
      return 'written';
    }
  });
  assert.equal(returned, 'written');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], preview.files);
  assert.deepEqual(ws26.fileManifest(writes[0]), preview.manifest.files);
  assert.equal(writes[0][0].content, preview.files[0].content);
  assert.equal(ws26.contentDigest(writes[0]), preview.manifest.contentHash);
  const inferredWrites = [];
  assert.equal(ws26.exportApprovedModular({
    host: trusted,
    preview,
    sink: files => {
      inferredWrites.push(files);
      return 'inferred';
    }
  }), 'inferred');
  assert.equal(inferredWrites.length, 1);
  assert.deepEqual(inferredWrites[0], preview.files);

  const refusals = [
    [{ ...trusted, decision: null }, /scope_required/],
    [{ ...trusted, approval: null }, /approval_required/],
    [{ ...trusted, approval: { ...approval, digest: 'old' } }, /approval_required/],
    [{ ...trusted, approval: { ...approval, reportHash: '0'.repeat(64) } }, /approval_required/],
    [{ ...trusted, approval: { ...approval, ownerId: 'other' } }, /approval_required/],
    [{ ...trusted, report: { ...report, status: 'substituted' } }, /approval_required/],
    [{ ...trusted, session: { ...trusted.session, tenantId: 'other' } }, /forbidden/],
    [{ ...trusted, site: { ...trusted.site, revision: '2' } }, /stale_preview|preview_content_mismatch/]
  ];
  for (const [mutatedHost, pattern] of refusals) {
    writes.length = 0;
    assert.throws(() => ws26.exportApprovedModular({
      host: mutatedHost,
      approvedOutput: approved,
      preview,
      sink: files => writes.push(files)
    }), pattern);
    assert.equal(writes.length, 0);
  }

  for (const modifiedPreview of [
    { ...preview, files: [{ ...preview.files[0], content: preview.files[0].content + 'x' }] },
    { ...preview, manifest: { ...preview.manifest, buildHash: 'b'.repeat(64) } },
    { ...preview, digest: 'b'.repeat(64) },
    { ...preview, manifestDigest: 'b'.repeat(64) },
    { ...preview, buildHash: 'b'.repeat(64) },
    { ...preview, routes: [] },
    { ...preview, assets: { ...preview.assets, count: preview.assets.count + 1 } },
    { ...preview, previewOnly: false },
    { ...preview, publication: true },
    { ...preview, specJson: approved.specJson + ' ' },
    { ...preview, identityDigest: 'b'.repeat(64) }
  ]) {
    writes.length = 0;
    assert.throws(() => ws26.exportApprovedModular({
      host: trusted,
      approvedOutput: approved,
      preview: modifiedPreview,
      sink: files => writes.push(files)
    }));
    assert.equal(writes.length, 0);
  }

  let callbackCalls = 0;
  writes.length = 0;
  assert.throws(() => ws26.exportApprovedModular({
    host: { ...trusted, hook: () => { callbackCalls += 1; } },
    approvedOutput: approved,
    preview,
    sink: files => writes.push(files)
  }), { code: 'callback_not_accepted' });
  assert.throws(() => ws26.exportApprovedModular({
    host: trusted,
    approvedOutput: approved,
    preview: { ...preview, hook: () => { callbackCalls += 1; } },
    sink: files => writes.push(files)
  }), { code: 'callback_not_accepted' });
  assert.throws(() => ws26.exportApprovedModular({
    host: trusted,
    approvedOutput: approved,
    preview: { ...preview, manifest: undefined },
    sink: files => writes.push(files)
  }), /stale_preview|manifest_invalid/);
  for (const key of ['manifestDigest', 'previewManifestBytes', 'buildHash', 'contentHash',
    'routes', 'routePlan', 'assets', 'identityDigest', 'specDigest', 'planDigest', 'specJson']) {
    const stripped = { ...preview };
    delete stripped[key];
    assert.throws(() => ws26.exportApprovedModular({
      host: trusted,
      approvedOutput: approved,
      preview: stripped,
      sink: files => writes.push(files)
    }), 'stripped ' + key + ' must be refused before export');
    assert.equal(writes.length, 0);
  }
  assert.equal(callbackCalls, 0);
  assert.equal(writes.length, 0);
});
