// WS29 integration QA tests (M6 hub #313).
//
// Executes the full offline integration harness against the live M4/M5 entries:
// four vertical presets, one-page/multi-page routes, repeated modules, links,
// scoped CSS, responsive/keyboard markup, preview/export SHA manifest
// comparisons, a clean-environment standalone build, malformed
// config/asset/zip/URL and stale-approval refusals, contact mock/state
// separation and backwards compatibility. No network, provider, Worker,
// publication or deployment is performed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WS29_GROUP_IDS,
  WS29_REPORT_SCHEMA,
  WS29_REPORT_VERSION,
  WS29_SCHEMA,
  WS29_VERSION
} from '../../src/ws29-integration/index.js';
import { runWs29Integration } from '../../src/ws29-integration/runner.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
let reportPromise = null;
function getReport() {
  if (!reportPromise) {
    reportPromise = runWs29Integration({ root: ROOT });
  }
  return reportPromise;
}

function checkById(report, id) {
  for (const group of report.groups) {
    const found = group.checks.find(entry => entry.id === id);
    if (found) return found;
  }
  return null;
}

test('WS29 runs all 15 integration groups green over the live M4/M5 surfaces', async () => {
  const report = await getReport();
  assert.equal(report.schema, WS29_REPORT_SCHEMA);
  assert.equal(report.version, WS29_REPORT_VERSION);
  assert.equal(report.ok, true, JSON.stringify({
    failedGroups: report.summary.groupFailed,
    negativeFailed: report.negativeCases.filter(entry => !entry.ok)
  }));
  assert.equal(report.contract.schema, WS29_SCHEMA);
  assert.equal(report.contract.version, WS29_VERSION);
  assert.equal(report.contract.approvalRecorded, false);
  assert.equal(report.contract.publication, false);
  assert.equal(report.contract.deployment, false);
  assert.deepEqual(report.groups.map(group => group.id), [...WS29_GROUP_IDS]);
  for (const group of report.groups) {
    assert.equal(group.ok, true, group.id + ' failed: ' +
      JSON.stringify(group.checks.filter(entry => !entry.ok)));
    assert.ok(group.checkCount > 0, group.id + ' must have checks');
  }
  assert.equal(report.summary.groupCount, 15);
  assert.equal(report.summary.groupPassed, 15);
  assert.equal(report.summary.checkFailed, 0);
  assert.equal(report.summary.negativeFailed, 0);
  assert.equal(report.summary.fetchCalls, 0);
});

test('four vertical presets compose deterministically with their layouts, routes and owned assets', async () => {
  const report = await getReport();
  assert.deepEqual(report.verticalPresets.map(entry => entry.id), [
    'nonprofit',
    'home-services',
    'wellness-creator',
    'professional-services',
    'nonprofit-repeated'
  ]);
  const byId = new Map(report.verticalPresets.map(entry => [entry.id, entry]));
  assert.equal(byId.get('nonprofit').layout, 'single-page');
  assert.equal(byId.get('nonprofit').pageCount, 1);
  assert.equal(byId.get('home-services').layout, 'multi-page');
  assert.equal(byId.get('home-services').pageCount, 4);
  assert.equal(byId.get('wellness-creator').layout, 'multi-page');
  assert.equal(byId.get('wellness-creator').pageCount, 4);
  assert.equal(byId.get('professional-services').layout, 'multi-page');
  assert.equal(byId.get('professional-services').pageCount, 4);
  assert.equal(byId.get('nonprofit-repeated').pageCount, 1);
  for (const preset of report.verticalPresets) {
    assert.match(preset.specDigest, /^[a-f0-9]{64}$/);
    assert.match(preset.approvalDigest, /^[a-f0-9]{64}$/);
    assert.ok(preset.fileCount >= 3);
    assert.ok(preset.fileDigests.every(file =>
      /^[a-f0-9]{64}$/.test(file.sha256) &&
      Number.isInteger(file.bytes) && file.bytes > 0));
  }
  assert.ok(byId.get('nonprofit').assetRights > 0);
  assert.ok(checkById(report, 'ws18-catalog-presets')?.ok);
  assert.ok(checkById(report, 'professional-services:export-manifest')?.ok);
  assert.ok(checkById(report, 'nonprofit-repeated:export-manifest')?.ok);
});

test('one-page and multi-page route plans emit exact routes, SEO files and preview manifests', async () => {
  const report = await getReport();
  const byId = new Map(report.routes.map(entry => [entry.id, entry]));
  const multi = byId.get('multi-page-fieldnote');
  const single = byId.get('single-page-signal');
  assert.equal(multi.layout, 'multi-page');
  assert.equal(multi.pageCount, 9);
  assert.equal(multi.fileCount, 12);
  assert.deepEqual(multi.routes, [
    '/',
    '/about/',
    '/services/',
    '/services/workshops/',
    '/services/custom-print/',
    '/contact/',
    '/blog/',
    '/blog/paper-notes/',
    '/blog/studio-rhythm/'
  ]);
  assert.equal(single.layout, 'single-page');
  assert.equal(single.pageCount, 1);
  assert.equal(single.fileCount, 4);
  assert.deepEqual(single.routes, ['/']);
  assert.match(multi.previewDigest, /^[a-f0-9]{64}$/);
  assert.match(single.previewDigest, /^[a-f0-9]{64}$/);
  for (const route of [multi, single]) {
    assert.ok(route.fileDigests.every(file => /^[a-f0-9]{64}$/.test(file.sha256)));
  }
  assert.ok(checkById(report, 'multi-page-fieldnote:exact-preview')?.ok);
  assert.ok(checkById(report, 'multi-page-fieldnote:seo-origin')?.ok);
  assert.ok(checkById(report, 'single-page-signal:seo-origin')?.ok);
  assert.ok(checkById(report, 'multi-page-fieldnote:routes-pages-files')?.ok);
  assert.ok(checkById(report, 'single-page-signal:routes-pages-files')?.ok);
});

test('repeated modules, links, scoped CSS and responsive/keyboard accessibility are proven', async () => {
  const report = await getReport();
  const repeatedGroup = report.groups.find(group => group.id === 'repeated-modules');
  assert.equal(repeatedGroup.ok, true);
  const samePage = checkById(report, 'nonprofit-repeated:repeated:faq.accordion');
  assert.equal(samePage.ok, true);
  assert.equal(samePage.details.expectedCount, 2);
  assert.equal(samePage.details.observedCount, 2);
  assert.equal(samePage.details.uniqueInstanceIds, 2);
  assert.equal(samePage.details.scope, 'same-page');
  assert.ok(checkById(report, 'professional-services:repeated:pricing.plan-grid')?.ok);
  assert.ok(checkById(report, 'professional-services:repeated:page-introduction.breadcrumb-banner')?.ok);
  const multiRepeats = checkById(report, 'multi-page-fieldnote:same-page-repeats');
  assert.equal(multiRepeats.ok, true);
  assert.deepEqual(multiRepeats.details.actual, [
    { moduleId: 'faq.accordion', pageId: 'home', count: 2 }
  ]);
  assert.equal(checkById(report, 'multi-page-fieldnote:distinct-anchors')?.ok, true);

  for (const preset of ['nonprofit', 'home-services', 'wellness-creator', 'professional-services',
    'nonprofit-repeated']) {
    const link = checkById(report, preset + ':all-links-resolve');
    assert.equal(link.ok, true, preset);
    assert.ok(link.details.linkCount > 0);
    const css = checkById(report, preset + ':scoped-css-valid');
    assert.equal(css.ok, true, preset);
    assert.equal(css.details.hasFocusVisible, true);
    assert.equal(css.details.hasTouchTarget, true);
    assert.equal(css.details.hasReducedMotion, true);
    for (const breakpoint of ['640px', '720px', '1024px']) {
      assert.ok(css.details.mediaQueries.some(query => query.includes(breakpoint)),
        preset + ' media query ' + breakpoint);
    }
    const a11y = checkById(report, preset + ':responsive-keyboard-markup');
    assert.equal(a11y.ok, true, preset);
    assert.ok(a11y.details.ariaCurrent > 0);
    assert.ok(a11y.details.detailsSummary > 0);
  }
  for (const route of ['multi-page-fieldnote', 'single-page-signal']) {
    const link = checkById(report, route + ':all-links-resolve');
    assert.equal(link.ok, true, route);
    assert.ok(link.details.linkCount > 0);
    const css = checkById(report, route + ':scoped-css-valid');
    assert.equal(css.ok, true, route);
    const a11y = checkById(report, route + ':responsive-keyboard-markup');
    assert.equal(a11y.ok, true, route);
  }
  assert.ok(checkById(report, 'home-services:responsive-keyboard-markup')?.details.responsiveNav);
  assert.ok(checkById(report, 'professional-services:responsive-keyboard-markup')?.details.responsiveNav);
  assert.ok(checkById(report, 'nonprofit:responsive-keyboard-markup')?.details.responsiveNav);
});

test('preview and standalone export SHA manifests match and clean-environment build is byte-exact', async () => {
  const report = await getReport();
  const comparison = report.manifestComparison;
  assert.equal(comparison.allHashesMatch, true);
  assert.equal(comparison.hashesMatch.specDigest, true);
  assert.equal(comparison.hashesMatch.planDigest, true);
  assert.equal(comparison.hashesMatch.previewDigest, true);
  assert.equal(comparison.hashesMatch.manifestDigest, true);
  assert.equal(comparison.hashesMatch.contentHash, true);
  assert.equal(comparison.hashesMatch.buildHash, true);
  assert.equal(comparison.hashesMatch.identityDigest, true);
  assert.deepEqual(
    comparison.previewFiles.map(file => ({
      localPath: file.localPath,
      sourcePath: file.path,
      sha256: file.sha256,
      bytes: file.bytes
    })),
    comparison.exportFiles.map(file => ({
      localPath: file.path,
      sourcePath: file.sourcePath,
      sha256: file.sha256,
      bytes: file.bytes
    }))
  );
  assert.equal(comparison.cleanBuild.contentHash, comparison.contentHash);
  assert.equal(comparison.cleanBuild.buildHash, comparison.buildHash);
  assert.ok(comparison.cleanBuild.commandsRun.includes('node build.mjs --out dist'));
  assert.ok(comparison.cleanBuild.commandsRun.includes('node build.mjs --check'));
  assert.ok(comparison.cleanBuild.builtFiles.every(file => /^[a-f0-9]{64}$/.test(file.sha256)));
  for (const id of [
    'preview-manifest-files',
    'preview-exact-verification',
    'standalone-exact-verification',
    'preview-export-content-match',
    'sha-manifest-hashes-match',
    'static-archive-entries-match',
    'preview-directory-exact',
    'export-directory-exact',
    'existing-zip-contract-roundtrip',
    'minimal-environment-rebuild',
    'directory-rebuild'
  ]) {
    assert.equal(checkById(report, id)?.ok, true, id);
  }
  const cleanCheck = checkById(report, 'minimal-environment-rebuild');
  assert.equal(cleanCheck.details.cleanEnvironment, true);
  assert.equal(cleanCheck.details.networkUsed, false);
  assert.equal(cleanCheck.details.centralServicesRequired, false);
  const exportCheck = checkById(report, 'export-directory-exact');
  assert.equal(exportCheck.details.manifestVerified, true);
  assert.equal(exportCheck.details.matchesStaticArchive, true);
});

test('malformed config, asset, zip, URL and stale approval probes fail closed without invoking sinks', async () => {
  const report = await getReport();
  const groups = new Set(report.negativeCases.map(entry => entry.group));
  for (const group of ['malformed-config', 'malformed-asset', 'malformed-zip', 'malformed-url', 'stale-approval']) {
    assert.ok(groups.has(group), 'missing negative group ' + group);
  }
  for (const entry of report.negativeCases) {
    assert.equal(entry.ok, true, entry.group + '/' + entry.id + ': ' + JSON.stringify(entry.observed));
    assert.equal(typeof entry.expected, 'string');
    assert.ok(entry.observed && typeof entry.observed === 'object');
  }
  assert.equal(report.summary.negativeFailed, 0);
  assert.equal(report.summary.refusalSinkCalls, 0);
  const byId = new Map(report.negativeCases.map(entry => [entry.id, entry]));
  for (const id of [
    'ws23-adapter-imported-zip-conversion',
    'ws25-invalid-theme',
    'ws28-unsupported-provider',
    'ws28-callback-not-invoked',
    'ws27-unauthorized-extension',
    'ws27-path-traversal-asset',
    'ws27-engine-tampered-source',
    'ws18-branding-contrast',
    'ws18-media-rights',
    'ws27-javascript-link',
    'ws27-entity-obfuscated-link',
    'ws28-worker-http',
    'zip-corrupt-bytes',
    'zip-truncated-archive',
    'zip-crc-tampered',
    'zip-existing-website-extract-malformed',
    'zip-clean-build-substituted-static',
    'zip-clean-build-tampered-source-engine',
    'zip-clean-build-tampered-config',
    'ws26-stale-approval-digest',
    'ws26-stale-report-hash',
    'ws26-stale-revision-preview',
    'ws26-unauthenticated-export',
    'ws26-wrong-tenant-export',
    'ws27-stale-approval-digest',
    'ws27-stale-preview-revision',
    'ws27-unauthenticated-export',
    'ws27-tampered-preview-files'
  ]) {
    assert.ok(byId.has(id), 'missing negative case ' + id);
    assert.equal(byId.get(id).ok, true, id);
  }
  assert.equal(byId.get('ws26-approved-export-valid').sinkCalls, 1);
  assert.equal(byId.get('ws27-approved-export-valid').sinkCalls, 1);
  for (const entry of report.negativeCases) {
    if (entry.id === 'ws26-approved-export-valid' || entry.id === 'ws27-approved-export-valid') continue;
    if (Object.hasOwn(entry, 'sinkCalls')) {
      assert.equal(entry.sinkCalls, 0, entry.id + ' must not call the export sink');
    }
  }
  assert.equal(byId.get('ws28-callback-not-invoked').callbacks ?? 0, 0);
  assert.equal(byId.get('ws25-callback-not-invoked').callbacks ?? 0, 0);
});

test('no functional unauthenticated checkout or form send is claimed and contact mock never delivers', async () => {
  const report = await getReport();
  const group = report.groups.find(entry => entry.id === 'no-checkout-or-form-claims');
  assert.equal(group.ok, true);
  for (const preset of ['nonprofit', 'home-services', 'wellness-creator', 'professional-services',
    'nonprofit-repeated', 'multi-page-fieldnote', 'single-page-signal']) {
    const check = checkById(report, preset + ':static-no-checkout-or-form');
    assert.equal(check?.ok, true, preset);
    assert.equal(check.details.formsFound, 0);
    assert.deepEqual(check.details.checkoutClaimFindings, []);
  }
  assert.equal(checkById(report, 'ws28-unconfigured-no-form')?.ok, true);
  assert.equal(checkById(report, 'ws28-demo-no-form-or-send')?.ok, true);
  assert.equal(checkById(report, 'ws28-configured-idle-no-success')?.ok, true);
  assert.equal(checkById(report, 'ws28-mock-submitted-unverified')?.ok, true);
  assert.equal(checkById(report, 'ws28-serialized-verified-refused')?.ok, true);
  assert.equal(checkById(report, 'ws28-wrong-evidence-refused')?.ok, true);
  assert.equal(checkById(report, 'preview-export-no-checkout-or-form')?.ok, true);
  assert.equal(checkById(report, 'no-provider-network-calls')?.ok, true);
  assert.equal(checkById(report, 'no-provider-network-calls')?.details.fetchCalls, 0);
  assert.equal(report.contactClaims.mockStatus, 'submitted');
  assert.equal(report.contactClaims.mockVerified, false);
  assert.equal(report.contactClaims.mockSimulated, true);
  assert.equal(report.contactClaims.providerCalled, false);
  assert.equal(report.contactClaims.externalSend, false);
  assert.equal(report.summary.fetchCalls, 0);
});

test('backwards compatibility holds and honest limitations are recorded', async () => {
  const report = await getReport();
  const group = report.groups.find(entry => entry.id === 'backwards-compatibility');
  assert.equal(group.ok, true);
  for (const id of [
    'ws18-recompose-deterministic',
    'ws19-recompose-deterministic',
    'legacy-site-renderer',
    'manual-brief-without-ai',
    'native-adapter-default-disabled',
    'unconfigured-contact-default',
    'zip-staging-publication-shape',
    'registries-unchanged-no-checkout',
    'm5-pipeline-deterministic'
  ]) {
    assert.equal(checkById(report, id)?.ok, true, id);
  }
  assert.equal(report.compatibility.recomposedDeterministically, true);
  assert.equal(report.compatibility.legacySiteRenderer, true);
  assert.equal(report.compatibility.registriesUnchanged, true);
  assert.ok(report.limitations.some(line => /Real-browser Chromium\/axe-core audits are not launched/i.test(line)));
  assert.ok(report.limitations.some(line => /no deployment, publication, provider call/i.test(line)));
});
