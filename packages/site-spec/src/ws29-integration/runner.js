// WS29 Node-only integration QA runner (M6 hub #313).
//
// Runs the live M4/M5 surfaces end to end: the four WS18 vertical presets plus
// a repeated-module variant, both WS19 one-page/multi-page route fixtures, the
// WS25 -> WS26 preview -> WS27 standalone export/clean build chain, WS28
// contact claim checks, negative config/asset/ZIP/URL/approval probes and
// backwards-compatibility checks. Uses fresh temp directories only and removes
// them before returning (unless keep is true). No network, provider, Worker,
// publication, deployment or owner-acceptance action exists here.

import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WS17_VARIANT_IDS, WS17_MODULE_REGISTRY } from '../ws17-registry/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import * as ws19 from '../ws19-multi/index.mjs';
import * as ws23 from '../ws23-verify/index.js';
import { collectWs23Snapshot } from '../ws23-verify/cli.js';
import { canonicalJson } from '../ws23-verify/shared.js';
import * as ws10 from '../ws10-independent/index.mjs';
import { collectRepositorySnapshot, proofInputsFromSnapshot } from '../ws10-independent/repository.mjs';
import * as ws25 from '../ws25-approved/index.js';
import * as ws26 from '../ws26-deterministic/index.js';
import {
  verifyLocalPreviewDirectory,
  writeLocalPreviewDirectory
} from '../ws26-deterministic/exporter.js';
import * as ws27 from '../ws27-standalone/index.js';
import {
  collectEngineSourceFiles,
  verifyStaticArchiveThroughExistingZipContract
} from '../ws27-standalone/repository.js';
import {
  verifyCleanBuildFromDirectory,
  verifyCleanStandaloneBuild,
  writeStandaloneExportDirectory
} from '../ws27-standalone/exporter.js';
import * as ws28 from '../ws28-contact/index.js';
import { DEFAULT_MODULE_REGISTRY } from '../ws5-implement/index.mjs';
import { extractWebsiteZip } from '../../../../onboarding/website-zip.mjs';
import { renderSite } from '../../../../site/render-site.mjs';
import {
  WS29_APPROVED_SCOPE,
  WS29_CONTRACT,
  WS29_GROUP_IDS,
  WS29_GROUP_SCHEMA,
  WS29_GROUP_VERSION,
  WS29_LIMITATIONS,
  WS29_M5_FIXTURES,
  WS29_NOTICE,
  WS29_REPEATED_PRESET,
  WS29_REPORT_SCHEMA,
  WS29_REPORT_VERSION,
  WS29_ROUTE_FIXTURES,
  WS29_SCOPE,
  WS29_VERTICAL_PRESETS
} from './contract.js';
import { runNegativeChecks } from './negatives.js';
import {
  auditContactClaims,
  auditIndustryPreset,
  auditPreviewExportIntegrity,
  auditRouteBundle,
  createCheckCollector,
  scanForUnsupportedClaims
} from './verify.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const cloneJson = value => JSON.parse(JSON.stringify(value));

function readJson(root, path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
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
  const proof = ws10.buildIntegrationProof({ commit, report });
  const record = {
    reviewer: 'WS29 synthetic test owner',
    role: 'Repository owner',
    decision: 'approved',
    recordedAt: '2026-12-31',
    notes: 'Synthetic WS29 stale-approval probe only; not real acceptance.'
  };
  const { handoffDigest, catalogRevision } = ws23.WS23_M4_ACCEPTED_BASELINE;
  return ws23.buildWs23VerificationReport({
    snapshot: {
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
    }
  });
}

function errorInfo(error) {
  const code = typeof error?.code === 'string' && error.code.length > 0
    ? error.code
    : 'error';
  return {
    code,
    message: typeof error?.message === 'string' ? error.message.slice(0, 200) : String(error)
  };
}

function matchesError(info, pattern) {
  return pattern.test(info.code) || pattern.test(info.message);
}

async function rejectionCase(group, id, expected, pattern, fn) {
  try {
    await fn();
    return {
      schema: 'launch-and-own/ws29-integration-case',
      version: 1,
      group,
      id,
      expected,
      ok: false,
      observed: { code: 'no-error', message: 'Operation unexpectedly resolved' }
    };
  } catch (error) {
    const info = errorInfo(error);
    return {
      schema: 'launch-and-own/ws29-integration-case',
      version: 1,
      group,
      id,
      expected,
      ok: matchesError(info, pattern),
      observed: info
    };
  }
}

export function buildRepeatedPresetSpec(baseSpec) {
  const spec = cloneJson(baseSpec);
  const contactIndex = spec.modules.findIndex(entry => entry.id.startsWith('contact.'));
  if (contactIndex === -1) {
    throw new Error('WS29 repeated preset requires a contact module in the nonprofit fixture');
  }
  spec.modules.splice(contactIndex, 0, cloneJson(WS29_REPEATED_PRESET.insertedModule));
  return spec;
}

function fileDigestSummary(files) {
  return files.map(file => ({
    path: file.path,
    localPath: file.localPath,
    sha256: file.sha256,
    bytes: file.bytes
  }));
}

function filesEqual(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return entry.path === other.path &&
      entry.localPath === other.localPath &&
      entry.sha256 === other.sha256 &&
      entry.bytes === other.bytes &&
      entry.content === other.content;
  });
}

function groupsFromChecks(checks) {
  return WS29_GROUP_IDS.map(id => {
    const entries = checks.filter(entry => entry.group === id);
    const failed = entries.filter(entry => !entry.ok);
    return {
      schema: WS29_GROUP_SCHEMA,
      version: WS29_GROUP_VERSION,
      id,
      ok: entries.length > 0 && failed.length === 0,
      checkCount: entries.length,
      passed: entries.length - failed.length,
      failed: failed.length,
      checks: entries
    };
  });
}

export async function runWs29Integration(options = {}) {
  const root = options.root ? resolve(options.root) : ROOT;
  const collector = createCheckCollector();
  const add = (group, id, ok, details = null) => collector.add(group, id, ok, details);
  const tempDirectory = await mkdtemp(join(tmpdir(), 'ws29-integration-'));
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (...args) => {
    fetchCalls += 1;
    throw new Error('Network fetch is forbidden in WS29 integration QA: ' + String(args[0] ?? ''));
  };
  const compatibility = {};
  try {
    // ---- 4 vertical presets + repeated-module variant ------------------
    const presetMetaById = new Map(ws18.WS18_INDUSTRY_PRESETS.map(preset => [preset.id, preset]));
    const presetSpecs = new Map();
    const presetBundles = new Map();
    const verticalSummaries = [];
    for (const preset of WS29_VERTICAL_PRESETS) {
      const meta = presetMetaById.get(preset.id);
      const spec = readJson(root, preset.fixture);
      presetSpecs.set(preset.id, spec);
      const bundle = ws18.composeWs18Site(spec, {
        scopeKey: meta.scopeKey,
        origin: meta.origin
      });
      presetBundles.set(preset.id, bundle);
      const audit = auditIndustryPreset({
        preset,
        presetMeta: { scopeKey: meta.scopeKey, shell: meta.shell, origin: meta.origin },
        spec,
        bundle,
        repeatedExpectations: preset.expectedRepeatedModules
      });
      for (const entry of audit.checks) collector.checks.push(entry);
      verticalSummaries.push(audit.summary);
    }
    const repeatedBaseSpec = presetSpecs.get(WS29_REPEATED_PRESET.baseId);
    const repeatedMeta = presetMetaById.get(WS29_REPEATED_PRESET.baseId);
    const repeatedSpec = buildRepeatedPresetSpec(repeatedBaseSpec);
    const repeatedBundle = ws18.composeWs18Site(repeatedSpec, {
      scopeKey: 'site:ws29-nonprofit-repeated',
      origin: repeatedMeta.origin
    });
    const repeatedAudit = auditIndustryPreset({
      preset: WS29_REPEATED_PRESET,
      presetMeta: {
        scopeKey: 'site:ws29-nonprofit-repeated',
        shell: repeatedMeta.shell,
        origin: repeatedMeta.origin
      },
      spec: repeatedSpec,
      bundle: repeatedBundle,
      repeatedExpectations: WS29_REPEATED_PRESET.expectedRepeatedModules
    });
    for (const entry of repeatedAudit.checks) collector.checks.push(entry);
    verticalSummaries.push(repeatedAudit.summary);
    const catalog = ws18.buildWs18Catalog();
    add('vertical-presets', 'ws18-catalog-presets',
      catalog.presets.length === 4 &&
      WS29_VERTICAL_PRESETS.every(preset =>
        catalog.presets.some(entry => entry.id === preset.id)), {
        presetCount: catalog.presets.length,
        industryIds: catalog.presets.map(entry => entry.id)
      });

    // ---- one-page / multi-page routes ---------------------------------
    const routeSummaries = [];
    const routeBundles = new Map();
    const routeSpecs = new Map();
    for (const fixture of WS29_ROUTE_FIXTURES) {
      const spec = readJson(root, fixture.fixture);
      routeSpecs.set(fixture.id, spec);
      const origin = fixture.id === 'multi-page-fieldnote'
        ? 'https://cedar-lane.example'
        : 'https://northline-works.example';
      const bundle = ws19.composeWs19Site(spec, {
        scopeKey: 'site:ws29-' + fixture.id,
        origin
      });
      routeBundles.set(fixture.id, bundle);
      const audit = auditRouteBundle({ fixture, spec, bundle, origin });
      for (const entry of audit.checks) collector.checks.push(entry);
      routeSummaries.push({ ...audit.summary, origin });
    }

    // ---- M5 preview -> standalone export -> clean build ----------------
    const host = readJson(root, WS29_M5_FIXTURES.host);
    const brief = readJson(root, WS29_M5_FIXTURES.brief);
    const contactConfig = readJson(root, WS29_M5_FIXTURES.contactConfig);
    const contactDemoConfig = readJson(root, WS29_M5_FIXTURES.contactDemoConfig);
    const contactFields = readJson(root, WS29_M5_FIXTURES.contactFields);
    const approvedOutput = ws25.adaptManualBriefToSiteSpec(brief, { config: host.config });
    const preview = ws26.generateExactPreview({ host, approvedOutput });
    const previewVerification = ws26.verifyExactPreview({ host, approvedOutput, preview });
    const engineSources = collectEngineSourceFiles();
    const standaloneBundle = ws27.createStandaloneExport({
      host,
      approvedOutput,
      engineSources
    });
    const standaloneVerification = ws27.verifyStandaloneExport({
      host,
      approvedOutput,
      bundle: standaloneBundle,
      engineSources
    });
    const previewDirectory = join(tempDirectory, 'preview');
    const writtenPreview = await writeLocalPreviewDirectory({
      host,
      approvedOutput,
      outputDirectory: previewDirectory
    });
    const previewDirectoryVerification = await verifyLocalPreviewDirectory({
      host,
      approvedOutput,
      preview,
      directory: previewDirectory
    });
    const exportDirectory = join(tempDirectory, 'standalone-export');
    const writtenExport = await writeStandaloneExportDirectory({
      host,
      approvedOutput,
      outputDirectory: exportDirectory,
      engineSources
    });
    const exportDirectoryVerification = await verifyCleanBuildFromDirectory(exportDirectory);
    const cleanBuild = await verifyCleanStandaloneBuild({
      sourceZipBytes: standaloneBundle.sourcePackage.archive.bytes,
      staticZipBytes: standaloneBundle.staticBuild.archive.bytes,
      expectedStaticFiles: standaloneBundle.staticBuild.files
    });
    const zipContract = await verifyStaticArchiveThroughExistingZipContract(standaloneBundle);
    const staticArchiveEntries = ws27.readStoreZip(standaloneBundle.staticBuild.archive.bytes);
    const manifestAudit = auditPreviewExportIntegrity({
      preview,
      previewVerification,
      standaloneBundle,
      standaloneVerification,
      writtenPreview,
      previewDirectoryVerification,
      writtenExport,
      previewExportDirectoryVerification: exportDirectoryVerification,
      cleanBuild,
      cleanBuildFromDirectory: exportDirectoryVerification,
      zipContract,
      staticArchiveEntries
    });
    for (const entry of manifestAudit.checks) collector.checks.push(entry);

    // ---- WS28 contact claims/state separation --------------------------
    const contactAudit = auditContactClaims({
      config: contactConfig,
      demoConfig: contactDemoConfig,
      fields: contactFields,
      now: 1800000100
    });
    for (const entry of contactAudit.checks) collector.checks.push(entry);

    // Preview/export static pages also carry no checkout/form claim.
    const staticClaimFindings = [];
    for (const file of preview.files) {
      if (!file.path.endsWith('.html')) continue;
      const scanned = scanForUnsupportedClaims(file.content);
      if (!scanned.ok) {
        staticClaimFindings.push({
          file: file.path,
          findings: scanned.findings
        });
      }
    }
    for (const file of standaloneBundle.staticBuild.files) {
      if (!file.path.endsWith('.html')) continue;
      const scanned = scanForUnsupportedClaims(file.content);
      if (!scanned.ok) {
        staticClaimFindings.push({
          file: 'export:' + file.path,
          findings: scanned.findings
        });
      }
    }
    add('no-checkout-or-form-claims', 'preview-export-no-checkout-or-form',
      staticClaimFindings.length === 0, {
        scannedPreviewFiles: preview.files.length,
        scannedExportFiles: standaloneBundle.staticBuild.files.length,
        findings: staticClaimFindings
      });

    // ---- Negative config/asset/ZIP/URL/stale-approval probes -----------
    const accepted = acceptedReport();
    const negative = runNegativeChecks({
      host,
      config: contactConfig,
      brief,
      fields: contactFields,
      approvedOutput,
      preview,
      standaloneBundle,
      engineSources,
      acceptedReport: accepted,
      malformedAssetSpec: repeatedBaseSpec,
      industryValidationSpec: repeatedBaseSpec
    });
    const negativeCases = [...negative.cases];

    negativeCases.push(await rejectionCase(
      'malformed-zip', 'zip-existing-website-extract-malformed',
      'existing onboarding/website-zip.mjs extractWebsiteZip refuses corrupt bytes',
      /invalid|corrupt/i,
      () => extractWebsiteZip(new Uint8Array([1, 2, 3, 4]))
    ));
    negativeCases.push(await rejectionCase(
      'malformed-zip', 'zip-existing-website-extract-truncated',
      'existing extractWebsiteZip refuses truncated archive bytes',
      /invalid|corrupt/i,
      () => extractWebsiteZip(standaloneBundle.staticBuild.archive.bytes.slice(0, -5))
    ));
    const substitutedStatic = ws27.writeStoreZip([{
      path: 'index.html',
      content: '<!doctype html><html><head><meta charset="utf-8"></head><body><p>substituted</p></body></html>'
    }]);
    negativeCases.push(await rejectionCase(
      'malformed-zip', 'zip-clean-build-substituted-static',
      'clean-environment build refuses a substituted static ZIP (clean_build_mismatch)',
      /clean_build_mismatch/,
      () => verifyCleanStandaloneBuild({
        sourceZipBytes: standaloneBundle.sourcePackage.archive.bytes,
        staticZipBytes: substitutedStatic
      })
    ));
    const sourceEntries = ws27.readStoreZip(standaloneBundle.sourcePackage.archive.bytes);
    const tamperedEngineEntries = sourceEntries.map(entry => {
      const content = Buffer.from(entry.bytes).toString('utf8');
      if (entry.path !== 'packages/site-spec/src/ws6-implement/compose.mjs') {
        return { path: entry.path, content };
      }
      return { path: entry.path, content: content + '\n// tampered engine probe\n' };
    });
    negativeCases.push(await rejectionCase(
      'malformed-zip', 'zip-clean-build-tampered-source-engine',
      'clean-environment build refuses tampered engine source before running it (engine_source_mismatch)',
      /engine_source_mismatch/,
      () => verifyCleanStandaloneBuild({
        sourceZipBytes: ws27.writeStoreZip(tamperedEngineEntries),
        staticZipBytes: standaloneBundle.staticBuild.archive.bytes
      })
    ));
    const tamperedConfigEntries = sourceEntries.map(entry => {
      const content = Buffer.from(entry.bytes).toString('utf8');
      if (entry.path !== 'build-config.json') return { path: entry.path, content };
      return {
        path: entry.path,
        content: content.replace(/"contentHash": "[a-f0-9]{64}"/, '"contentHash": "' + '0'.repeat(64) + '"')
      };
    });
    negativeCases.push(await rejectionCase(
      'malformed-zip', 'zip-clean-build-tampered-config',
      'clean-environment build fails with tampered build config (clean_build_failed)',
      /clean_build_failed/,
      () => verifyCleanStandaloneBuild({
        sourceZipBytes: ws27.writeStoreZip(tamperedConfigEntries),
        staticZipBytes: standaloneBundle.staticBuild.archive.bytes
      })
    ));
    for (const entry of negativeCases) {
      // Negative case checks join the group summary while retaining their own
      // observed evidence in report.negativeCases.
      collector.checks.push({
        schema: entry.schema,
        version: entry.version,
        group: entry.group,
        id: 'case:' + entry.id,
        ok: entry.ok,
        details: {
          expected: entry.expected,
          observed: entry.observed,
          ...(Object.hasOwn(entry, 'sinkCalls') ? { sinkCalls: entry.sinkCalls } : {})
        }
      });
    }

    // ---- Backwards compatibility --------------------------------------
    const presetRecomposeChecks = [];
    for (const preset of WS29_VERTICAL_PRESETS) {
      const meta = presetMetaById.get(preset.id);
      const again = ws18.composeWs18Site(presetSpecs.get(preset.id), {
        scopeKey: meta.scopeKey,
        origin: meta.origin
      });
      presetRecomposeChecks.push({
        id: preset.id,
        equal: filesEqual(presetBundles.get(preset.id).files, again.files) &&
          presetBundles.get(preset.id).renderResult.digest === again.renderResult.digest &&
          presetBundles.get(preset.id).exportManifest.specDigest === again.exportManifest.specDigest
      });
    }
    const repeatedAgain = ws18.composeWs18Site(repeatedSpec, {
      scopeKey: 'site:ws29-nonprofit-repeated',
      origin: repeatedMeta.origin
    });
    presetRecomposeChecks.push({
      id: WS29_REPEATED_PRESET.id,
      equal: filesEqual(repeatedBundle.files, repeatedAgain.files)
    });
    add('backwards-compatibility', 'ws18-recompose-deterministic',
      presetRecomposeChecks.every(entry => entry.equal), {
        presets: presetRecomposeChecks
      });

    const routeRecomposeChecks = [];
    for (const fixture of WS29_ROUTE_FIXTURES) {
      const origin = fixture.id === 'multi-page-fieldnote'
        ? 'https://cedar-lane.example'
        : 'https://northline-works.example';
      const again = ws19.composeWs19Site(routeSpecs.get(fixture.id), {
        scopeKey: 'site:ws29-' + fixture.id,
        origin
      });
      const original = routeBundles.get(fixture.id);
      routeRecomposeChecks.push({
        id: fixture.id,
        equal: filesEqual(original.files, again.files) &&
          original.preview.digest === again.preview.digest &&
          original.exportManifest.approvalDigest === again.exportManifest.approvalDigest &&
          original.exportManifest.specDigest === again.exportManifest.specDigest
      });
    }
    add('backwards-compatibility', 'ws19-recompose-deterministic',
      routeRecomposeChecks.every(entry => entry.equal), {
        routes: routeRecomposeChecks
      });

    const legacyInput = {
      name: brief.name,
      tagline: brief.tagline,
      about: brief.about,
      services: brief.services,
      contactEmail: brief.contactEmail,
      theme: brief.theme
    };
    const legacyHtml = renderSite(legacyInput);
    const legacyHtmlAgain = renderSite(legacyInput);
    const legacyClaims = scanForUnsupportedClaims(legacyHtml);
    const legacyWithForm = renderSite({ ...legacyInput, contactEmail: 'hello@alder-rye.example' }, {
      contactForm: {
        workerUrl: 'https://demo-form.acct.workers.dev',
        sitekey: 'sitekey-12345678'
      }
    });
    const legacyWithBadForm = renderSite(legacyInput, {
      contactForm: {
        workerUrl: 'http://insecure.example',
        sitekey: 'sitekey-12345678'
      }
    });
    const legacyOk = legacyHtml === legacyHtmlAgain &&
      legacyClaims.ok &&
      /<h1\b/i.test(legacyHtml) &&
      !/<form\b/i.test(legacyHtml) &&
      legacyWithForm.includes('<form class="lo-form" action="https://demo-form.acct.workers.dev/submit"') &&
      !legacyWithBadForm.includes('<form');
    add('backwards-compatibility', 'legacy-site-renderer',
      legacyOk, {
        deterministic: legacyHtml === legacyHtmlAgain,
        noDefaultForm: !/<form\b/i.test(legacyHtml),
        claimFindings: legacyClaims.findings,
        approvedAttachmentRendersForm: legacyWithForm.includes('<form class="lo-form"'),
        invalidAttachmentNoForm: !legacyWithBadForm.includes('<form')
      });

    add('backwards-compatibility', 'manual-brief-without-ai',
      approvedOutput.mode === 'manual' && approvedOutput.aiUsed === false &&
      approvedOutput.aiRequested === false && approvedOutput.validation.ok === true &&
      approvedOutput.importedZipSeparate === true, {
        mode: approvedOutput.mode,
        aiUsed: approvedOutput.aiUsed,
        aiRequested: approvedOutput.aiRequested,
        specDigest: approvedOutput.specDigest
      });
    const defaultAdapter = ws23.resolveNativeSiteSpecAdapter();
    add('backwards-compatibility', 'native-adapter-default-disabled',
      defaultAdapter.ok === true && defaultAdapter.active === false &&
      defaultAdapter.status === 'disabled' && defaultAdapter.importedZipSeparate === true, {
        ok: defaultAdapter.ok,
        active: defaultAdapter.active,
        status: defaultAdapter.status,
        importedZipSeparate: defaultAdapter.importedZipSeparate
      });
    const defaultContact = ws28.resolveContactIntegration();
    add('backwards-compatibility', 'unconfigured-contact-default',
      defaultContact.ok === true && defaultContact.state === 'unconfigured' &&
      defaultContact.canSubmit === false, {
        state: defaultContact.state,
        canSubmit: defaultContact.canSubmit
      });

    const staticImportFiles = ws27.toStaticZipImportFiles(standaloneBundle);
    const publicationFiles = ws27.toPublicationFiles(standaloneBundle);
    const staticFilePaths = standaloneBundle.staticBuild.files.map(file => file.path).sort();
    const importPaths = staticImportFiles.map(entry => entry.path).sort();
    const zipShapeOk = zipContract.ok === true &&
      staticImportFiles.every(entry => entry.bytes instanceof Uint8Array) &&
      canonicalJson(importPaths) === canonicalJson(staticFilePaths);
    const publicationPaths = publicationFiles.map(entry => entry.path).sort();
    const expectedPublicationPaths = standaloneBundle.staticBuild.files
      .map(file => 'public/' + file.path).sort();
    const publicationShapeOk = canonicalJson(publicationPaths) === canonicalJson(expectedPublicationPaths) &&
      publicationFiles.every(entry => typeof entry.content === 'string');
    add('backwards-compatibility', 'zip-staging-publication-shape',
      zipShapeOk && publicationShapeOk, {
        importFileCount: staticImportFiles.length,
        publicationFileCount: publicationFiles.length,
        publicationPaths,
        existingZipContract: zipContract.matchesExistingZipContract,
        publicationPathsValid: zipContract.publicationPathsValid
      });

    const catalogVariants = [...WS17_VARIANT_IDS];
    const defaultModules = DEFAULT_MODULE_REGISTRY.list().map(entry => entry.id);
    const forbiddenCheckout = /(?:^|[.-])(?:checkout|cart|payment|stripe|paypal)(?:[.-]|$)/i;
    const registriesOk = catalogVariants.length === 35 &&
      new Set(catalogVariants.map(id => id.split('.')[0])).size === 18 &&
      catalogVariants.every(id => !forbiddenCheckout.test(id)) &&
      defaultModules.length === 14 &&
      defaultModules.every(id => !forbiddenCheckout.test(id)) &&
      WS17_MODULE_REGISTRY.moduleIds.length === 35;
    add('backwards-compatibility', 'registries-unchanged-no-checkout',
      registriesOk, {
        ws17VariantCount: catalogVariants.length,
        ws17FamilyCount: new Set(catalogVariants.map(id => id.split('.')[0])).size,
        defaultRegistryCount: defaultModules.length,
        checkoutOrPaymentIds: [
          ...catalogVariants.filter(id => forbiddenCheckout.test(id)),
          ...defaultModules.filter(id => forbiddenCheckout.test(id))
        ]
      });

    const previewAgain = ws26.generateExactPreview({ host, approvedOutput });
    const bundleAgain = ws27.createStandaloneExport({ host, approvedOutput, engineSources });
    const pipelineDeterministic = previewAgain.manifestDigest === preview.manifestDigest &&
      previewAgain.previewManifestBytes === preview.previewManifestBytes &&
      previewAgain.buildHash === preview.buildHash &&
      bundleAgain.sourcePackage.archive.sha256 === standaloneBundle.sourcePackage.archive.sha256 &&
      bundleAgain.staticBuild.archive.sha256 === standaloneBundle.staticBuild.archive.sha256 &&
      Buffer.compare(
        Buffer.from(bundleAgain.sourcePackage.archive.bytes),
        Buffer.from(standaloneBundle.sourcePackage.archive.bytes)
      ) === 0 &&
      Buffer.compare(
        Buffer.from(bundleAgain.staticBuild.archive.bytes),
        Buffer.from(standaloneBundle.staticBuild.archive.bytes)
      ) === 0;
    add('backwards-compatibility', 'm5-pipeline-deterministic',
      pipelineDeterministic, {
        previewManifestDigest: preview.manifestDigest === previewAgain.manifestDigest,
        previewManifestBytesEqual: preview.previewManifestBytes === previewAgain.previewManifestBytes,
        sourceArchiveEqual: bundleAgain.sourcePackage.archive.sha256 ===
          standaloneBundle.sourcePackage.archive.sha256,
        staticArchiveEqual: bundleAgain.staticBuild.archive.sha256 ===
          standaloneBundle.staticBuild.archive.sha256
      });

    compatibility.recomposedDeterministically = presetRecomposeChecks.every(entry => entry.equal) &&
      routeRecomposeChecks.every(entry => entry.equal) && pipelineDeterministic;
    compatibility.legacySiteRenderer = legacyOk;
    compatibility.registriesUnchanged = registriesOk;

    // ---- Provider/network non-invocation check ------------------------
    add('no-checkout-or-form-claims', 'no-provider-network-calls',
      fetchCalls === 0, { fetchCalls });

    const groups = groupsFromChecks(collector.checks);
    const nonNegativeChecks = collector.checks.filter(entry =>
      !entry.id.startsWith('case:'));
    const failedGroups = groups.filter(group => !group.ok);
    const negativeFailed = negativeCases.filter(entry => !entry.ok);
    const ok = failedGroups.length === 0 && negativeFailed.length === 0 &&
      negative.summary.failed === 0 && fetchCalls === 0;
    return {
      schema: WS29_REPORT_SCHEMA,
      version: WS29_REPORT_VERSION,
      ok,
      notice: WS29_NOTICE,
      approvedScope: WS29_APPROVED_SCOPE,
      scope: WS29_SCOPE,
      environment: {
        node: process.version,
        platform: process.platform,
        cleanBuildMinimalEnvironment: cleanBuild.cleanEnvironment === true,
        centralServicesRequired: cleanBuild.centralServicesRequired === true
      },
      summary: {
        groupCount: groups.length,
        groupPassed: groups.filter(group => group.ok).length,
        groupFailed: failedGroups.map(group => group.id),
        checkCount: nonNegativeChecks.length,
        checkPassed: nonNegativeChecks.filter(entry => entry.ok).length,
        checkFailed: nonNegativeChecks.filter(entry => !entry.ok).length,
        presetCount: WS29_VERTICAL_PRESETS.length,
        routeFixtureCount: WS29_ROUTE_FIXTURES.length,
        negativeCaseCount: negativeCases.length,
        negativePassed: negativeCases.filter(entry => entry.ok).length,
        negativeFailed: negativeFailed.length,
        refusalSinkCalls: negative.summary.refusalSinkCalls,
        manifestHashesMatch: manifestAudit.comparison.allHashesMatch,
        cleanEnvironmentBuild: cleanBuild.ok === true && cleanBuild.cleanEnvironment === true,
        fetchCalls,
        tempDirectoryCleaned: true
      },
      verticalPresets: verticalSummaries,
      routes: routeSummaries,
      manifestComparison: manifestAudit.comparison,
      negativeCases,
      contactClaims: contactAudit.summary,
      compatibility,
      groups,
      limitations: [...WS29_LIMITATIONS],
      contract: {
        schema: WS29_CONTRACT.schema,
        version: WS29_CONTRACT.version,
        approvalRecorded: false,
        publication: false,
        deployment: false
      }
    };
  } finally {
    globalThis.fetch = originalFetch;
    if (options.keep !== true) {
      await rm(tempDirectory, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export function formatWs29ReportSummary(report) {
  const lines = [
    'WS29 integration QA: ' + (report.ok ? 'PASS' : 'FAIL'),
    '  vertical presets: ' + report.verticalPresets.length +
      ' (includes repeated-module variant)',
    '  route fixtures: ' + report.routes.length,
    '  checks: ' + report.summary.checkPassed + '/' + report.summary.checkCount +
      ' passed across ' + report.summary.groupCount + ' groups',
    '  negative cases: ' + report.summary.negativePassed + '/' +
      report.summary.negativeCaseCount + ' passed; refusal sink calls=' +
      report.summary.refusalSinkCalls,
    '  manifest hashes match: ' + (report.summary.manifestHashesMatch ? 'yes' : 'no') +
      '; clean build: ' + (report.summary.cleanEnvironmentBuild ? 'passed' : 'failed') +
      '; fetch calls: ' + report.summary.fetchCalls,
    '  preview/export manifestDigest: ' + report.manifestComparison.manifestDigest,
    '  contentHash: ' + report.manifestComparison.contentHash,
    '  buildHash: ' + report.manifestComparison.buildHash
  ];
  if (report.summary.groupFailed.length > 0) {
    lines.push('  failed groups: ' + report.summary.groupFailed.join(', '));
  }
  return lines.join('\n');
}
