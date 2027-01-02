import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { review, exportApproved, artifactManifest, scope } from '../../src/ws24-security/index.js';
import { canonicalJson } from '../../src/ws23-verify/shared.js';
import { collectWs23Snapshot } from '../../src/ws23-verify/cli.js';
import * as ws23 from '../../src/ws23-verify/index.js';
import * as ws10 from '../../src/ws10-independent/index.mjs';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../../src/ws10-independent/repository.mjs';

const json = readFileSync(new URL('../../../../tests/fixtures/ws2-define/site-spec-v2.fieldnote.json', import.meta.url), 'utf8');
const host = {
  session: { authenticated: true, tenantId: 't', userId: 'u' },
  site: { tenantId: 't', ownerId: 'u', id: 's', revision: '1' },
  config: { ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
};

test('private deterministic preview binds exact UTF-8 bytes to owner and revision', () => {
  const preview = review(host, json);
  assert.deepEqual(review(host, json), preview);
  assert.ok(Object.isFrozen(preview.files[0]));
  assert.equal(preview.plan.manifest[0].sha256, createHash('sha256').update(preview.files[0].content).digest('hex'));
  assert.match(preview.files[0].content, /Alder &amp; Rye/);
  for (const session of [{}, { ...host.session, tenantId: 'other' }, { ...host.session, userId: 'other' }]) {
    assert.throws(() => review({ ...host, session }, json), /forbidden/);
  }
  assert.throws(() => review({ ...host, config: undefined }, json), /disabled/);
});

test('untrusted data and unsafe paths never reach the sink', () => {
  const preview = review(host, json);
  const spec = JSON.parse(json);
  let calls = 0;
  for (const changes of [
    { version: 1 }, { modules: [{ id: 'unknown' }] }, { modules: [{ id: 'contact.form' }] },
    { name: '<img onerror=alert(1)>' }, { about: 'javascript:alert(1)' },
    { href: '//example.org' }, { assets: [] }, { provider: 'fetch' }, { apiKey: 'private' },
    { tagline: 'ghp_example' }, { extra: true }, { contactEmail: 'a@b.test?cc=x' },
    { name: '\ud800' }, { ['__proto__']: {} }, { modules: [{ id: 'hero.editorial', props: { html: 'x' } }] }
  ]) {
    assert.throws(() => exportApproved(host, JSON.stringify({ ...spec, ...changes }), preview, () => calls++),
      /invalid_spec|invalid_selection|unsafe_field|unsafe_content/);
  }
  for (const path of ['../index.html', 'public/../index.html', 'public/%2e%2e.html', 'public/_redirects', 'public/a.js']) {
    assert.throws(() => artifactManifest([{ ...preview.files[0], path }]), /unsafe_path/);
  }
  assert.equal(calls, 0);
});

// Synthetic test records only. Run the real milestone validators.
function acceptedReport() {
  const snapshot = collectWs23Snapshot();
  const source = collectRepositorySnapshot();
  const commit = 'a'.repeat(40);
  const checkEvidence = ws10.buildCheckEvidence(ws10.WS10_REQUIRED_CHECK_COMMANDS.map(({ id, required }) => ({
    id, status: required ? 'passed' : 'skipped', exitCode: required ? 0 : 1,
    stdoutSha256: 'c'.repeat(64), stdoutBytes: 64, stderrSha256: 'd'.repeat(64), stderrBytes: 0,
    reason: required ? null : 'Optional browser test'
  })), commit);
  const report = ws10.buildReviewReport({
    snapshot: { ...source, commit }, proofInputs: proofInputsFromSnapshot(source), checkEvidence, requireCheckEvidence: true
  });
  assert.ok(report.ok, JSON.stringify(report.summary));
  const proof = ws10.buildIntegrationProof({ commit, report });
  const record = { reviewer: 'Test owner', role: 'Repository owner', decision: 'approved', recordedAt: '2026-12-30', notes: 'Synthetic test' };
  const { handoffDigest, catalogRevision } = ws23.WS23_M4_ACTIVE_BASELINE;
  return ws23.buildWs23VerificationReport({ snapshot: {
    ...snapshot,
    m2: { proof, expectedCommit: commit, expectedProofDigest: proof.proofDigest, ownerAcceptance: { ...record, schema: ws10.WS10_OWNER_ACCEPTANCE_SCHEMA,
      version: ws10.WS10_OWNER_ACCEPTANCE_VERSION, notice: ws10.WS10_ACCEPTANCE_NOTICE, commit, proofDigest: proof.proofDigest } },
    m4: { ...snapshot.m4, ownerApproval: { ...record, schema: ws23.WS23_M4_ACCEPTANCE_POLICY.ownerApprovalSchema,
      version: 1, handoffDigest, catalogRevision } }
  } });
}

test('only exact approved bytes reach the export callback', () => {
  const preview = review(host, json);
  const report = acceptedReport();
  assert.equal(report.ok, true, JSON.stringify([report.summary, report.acceptance.m2.errors, report.acceptance.m4.errors, report.boundaries.errors]));
  const approval = { ownerId: 'u', action: 'export', scope, digest: preview.digest,
    reportHash: createHash('sha256').update(canonicalJson(report)).digest('hex') };
  const trusted = { ...host, approval, report, decision: { adr: 'ADR-WS24-001', scope, status: 'owner-approved' } };
  const writes = [];
  const write = files => writes.push(files);
  for (const changes of [
    { decision: null }, { approval: null }, { approval: { ...approval, digest: 'old' } },
    { report: { ...report, status: 'substituted' } }, { site: { ...host.site, revision: '2' } },
    { session: { ...host.session, tenantId: 'other' } }
  ]) assert.throws(() => exportApproved({ ...trusted, ...changes }, json, preview, write));
  assert.throws(() => exportApproved(trusted, json.replace('Alder', 'Oak'), preview, write), /stale_preview/);
  const files = [{ ...preview.files[0], content: 'changed' }];
  assert.throws(() => exportApproved(trusted, json, { ...preview, files }, write), /artifact_mismatch/);
  const css = preview.files.find(file => file.localPath === 'site.css');
  const content = css.content + ' ';
  const replacement = { ...css, content, bytes: Buffer.byteLength(content),
    sha256: createHash('sha256').update(content).digest('hex') };
  for (const files of [[preview.files[0]], [preview.files[0], replacement]]) {
    assert.throws(() => exportApproved(trusted, json, { ...preview, files }, write), /stale_preview/);
  }
  assert.equal(writes.length, 0);
  exportApproved(trusted, json, preview, write);
  assert.deepEqual(writes, [preview.files]);

  writes.length = 0;
  const base = JSON.parse(json);
  // Synthetic Cloudflare credential shapes, not real ones.
  for (const secret of ['cfat_' + 'a'.repeat(40), 'cfut_' + 'a'.repeat(40), 'cfk_' + 'a'.repeat(40),
    `v1.0-${'a'.repeat(24)}-${'b'.repeat(146)}`, '0x4AAAAAAA' + 'a'.repeat(25)]) {
    for (const changes of [
      { name: secret }, { tagline: secret }, { about: `Call us ${secret} today` }, { services: [secret] },
      { contactEmail: `${secret}@alder-rye.example` }, { modules: [{ id: 'hero.editorial', props: { tagline: secret } }] }
    ]) {
      const input = JSON.stringify({ ...base, ...changes });
      assert.throws(() => review(host, input), { message: 'unsafe_content' });
      assert.throws(() => exportApproved(trusted, input, preview, write), { message: 'unsafe_content' });
    }
  }
  assert.equal(writes.length, 0);
  assert.ok(review(host, JSON.stringify({ ...base, about: 'Menu v1.0-beta from our cafe' })));
});
