import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { adaptManualBriefToSiteSpec } from '../ws25-approved/index.js';
import { generateExactPreview } from '../ws26-deterministic/index.js';
import { readStoreZip, WS27_SOURCE_PATHS } from '../ws27-standalone/index.js';
import { createStandaloneExportFromRepository } from '../ws27-standalone/repository.js';
import { verifyCleanStandaloneBuild } from '../ws27-standalone/exporter.js';
import { resolveContactIntegration, simulateContactSubmission } from '../ws28-contact/index.js';
import { runWs29Integration } from '../ws29-integration/runner.js';

export async function auditApprovalBoundary() {
  const report = await runWs29Integration();
  assert.equal(report.ok, true);
  assert.equal(report.summary.fetchCalls, 0);
  assert.equal(report.summary.refusalSinkCalls, 0);
  for (const id of ['ws27-path-traversal-asset', 'ws27-forbidden-markup-asset',
    'ws27-secret-asset-content', 'ws27-unauthorized-extension']) {
    assert.equal(report.negativeCases.find(entry => entry.id === id)?.ok, true, id);
  }
  const cases = report.negativeCases.filter(entry => entry.group === 'stale-approval');
  const successes = ['ws26-approved-export-valid', 'ws27-approved-export-valid'];
  for (const id of [...successes, 'ws26-wrong-tenant-export', 'ws26-unauthenticated-export',
    'ws26-wrong-owner-approval', 'ws26-substituted-report', 'ws26-stale-report-hash',
    'ws27-stale-approval-digest', 'ws27-stale-preview-revision', 'ws27-tampered-preview-files']) {
    assert.equal(cases.filter(entry => entry.id === id).length, 1, id);
  }
  for (const entry of cases) {
    assert.equal(entry.ok, true, entry.id);
    assert.equal(entry.sinkCalls, successes.includes(entry.id) ? 1 : 0, entry.id);
  }
}

export function auditUnavailableContact() {
  for (const options of [{}, { config: { enabled: true, mode: 'demo' } }]) {
    const integration = resolveContactIntegration(options);
    assert.equal(integration.canSubmit, false);
    const result = simulateContactSubmission({
      integration,
      input: { fields: { name: 'Example', email: 'owner@example.test', message: 'Hello' } }
    });
    assert.equal(result.ok, false);
    assert.equal(result.providerCalled, false);
    assert.equal(result.externalSend, false);
    assert.equal(result.verified, false);
  }
}

const fixture = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export async function auditStandaloneArtifacts() {
  const host = fixture('../ws27-standalone/fixtures/host.json');
  const brief = fixture('../ws25-approved/fixtures/sample-brief.json');
  const approvedOutput = adaptManualBriefToSiteSpec(brief, { config: host.config });
  const preview = generateExactPreview({ host, approvedOutput });
  const bundle = createStandaloneExportFromRepository({ host, approvedOutput, preview });
  assert.equal(bundle.previewDigest, preview.digest);
  assert.equal(bundle.centralServicesRequired, false);
  const source = bundle.sourcePackage.archive;
  const output = bundle.staticBuild.archive;
  for (const archive of [source, output]) {
    assert.equal(hash(archive.bytes), archive.sha256);
    for (const entry of readStoreZip(archive.bytes)) {
      for (const id of [host.site.id, host.session.userId, host.session.tenantId]) {
        assert.ok(!entry.path.includes(id) && !Buffer.from(entry.bytes).includes(id), entry.path);
      }
    }
  }
  assert.deepEqual(readStoreZip(source.bytes).map(entry => entry.path), [...WS27_SOURCE_PATHS].sort());
  const pages = readStoreZip(output.bytes);
  assert.equal(pages.length, preview.files.length);
  for (const page of pages) {
    const file = preview.files.find(entry => entry.path === 'public/' + page.path);
    assert.equal(hash(page.bytes), hash(file.content));
    assert.doesNotMatch(Buffer.from(page.bytes).toString(), /<script\b|<iframe\b|<form\b|launch-and-own/i);
  }
  const clean = await verifyCleanStandaloneBuild({
    sourceZipBytes: source.bytes,
    staticZipBytes: output.bytes,
    expectedStaticFiles: bundle.staticBuild.files
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.cleanEnvironment, true);
  assert.equal(clean.matchesStaticArchive, true);
}
