// WS20 deterministic snapshot builders (pure ESM). Consumed by the CLI
// snapshots command and the snapshot tests; pins catalog summary, generated
// preview config, module preview digests/checks and the exact preview manifest.

import { ws2 } from './repository.mjs';
import {
  WS20_CATALOG_SCHEMA,
  WS20_CATALOG_VERSION,
  WS20_SNAPSHOT_NOTICE
} from './contract.mjs';
import { buildWs20Catalog, buildWs20Registry } from './catalog.mjs';
import { renderWs20ModulePreviews } from './preview.mjs';
import { composeWs20Preview } from './bundle.mjs';
import { freezeDeep } from './shared.mjs';

function snapshotDigest(value) {
  return ws2.sha256Hex(typeof value === 'string' ? value : JSON.stringify(value));
}

export function buildWs20Snapshots(options = {}) {
  const catalog = options.catalog ?? buildWs20Catalog();
  const registry = options.registry ?? buildWs20Registry({ catalog });
  const config = catalog.generatedConfig;
  const modulePreviews = options.modulePreviews ?? renderWs20ModulePreviews();
  const bundle = options.bundle ?? composeWs20Preview();
  const catalogSummary = {
    schema: 'launch-and-own/ws20-catalog-snapshot',
    version: 1,
    notice: WS20_SNAPSHOT_NOTICE,
    catalogSchema: WS20_CATALOG_SCHEMA,
    catalogVersion: WS20_CATALOG_VERSION,
    catalogDigest: catalog.catalogDigest,
    registryDigest: registry.registryDigest,
    variantCount: catalog.variantCount,
    familyCount: catalog.familyCount,
    deviceWidths: catalog.deviceWidths,
    breakpoints: catalog.breakpoints,
    brandControls: {
      schema: catalog.brandControls.schema,
      version: catalog.brandControls.version,
      presetIds: catalog.brandControls.presetIds,
      colorModes: catalog.brandControls.colorModes,
      densities: catalog.brandControls.densities,
      brandingFields: catalog.brandControls.brandingFields,
      tokenCount: catalog.brandControls.tokenCount,
      contrastStandard: catalog.brandControls.contrastStandard,
      contrastPairCount: catalog.brandControls.contrastPairCount
    },
    fixtures: {
      schema: catalog.fixtures.schema,
      version: catalog.fixtures.version,
      caseCount: catalog.fixtures.caseCount,
      countsByPreset: catalog.fixtures.countsByPreset
    },
    configSummary: {
      configDigest: config.configDigest,
      siteIds: config.summary.siteIds,
      siteCount: config.summary.siteCount,
      pageCount: config.summary.pageCount,
      routeCount: config.summary.routeCount,
      modulePreviews: config.modulePreviews
    },
    variants: catalog.variants.map(variant => ({
      id: variant.id,
      family: variant.family,
      kind: variant.kind,
      version: variant.version,
      contractVersion: variant.contractVersion,
      descriptorVersion: variant.descriptorVersion,
      schemaVersion: variant.schemaVersion,
      propsMode: variant.propsMode,
      fieldNames: variant.props.fieldNames,
      requiredFields: variant.props.requiredFields,
      descriptorDigest: variant.descriptorDigest,
      fixtureCases: variant.fixture.cases.map(entry => ({
        id: entry.id,
        preset: entry.preset,
        colorMode: entry.colorMode,
        density: entry.density,
        previewPath: entry.previewPath,
        propsDigest: snapshotDigest(entry.props)
      }))
    }))
  };
  const modulePreviewSnapshot = {
    schema: 'launch-and-own/ws20-module-previews-snapshot',
    version: 1,
    notice: WS20_SNAPSHOT_NOTICE,
    variantCount: new Set(modulePreviews.map(entry => entry.moduleId)).size,
    caseCount: modulePreviews.length,
    digest: snapshotDigest(modulePreviews.map(entry => ({
      moduleId: entry.moduleId,
      caseId: entry.caseId,
      preset: entry.preset,
      sha256: entry.sha256,
      skeletonDigest: entry.skeletonDigest
    }))),
    previews: modulePreviews.map(entry => ({
      moduleId: entry.moduleId,
      caseId: entry.caseId,
      preset: entry.preset,
      colorMode: entry.colorMode,
      density: entry.density,
      previewPath: entry.previewPath,
      skeletonDigest: entry.skeletonDigest,
      sha256: entry.sha256,
      bytes: entry.bytes,
      checks: entry.checks
    }))
  };
  const previewFilesSnapshot = {
    schema: 'launch-and-own/ws20-preview-files-snapshot',
    version: 1,
    notice: WS20_SNAPSHOT_NOTICE,
    previewDigest: bundle.previewDigest,
    catalogDigest: bundle.catalog.catalogDigest,
    configDigest: bundle.config.configDigest,
    registryDigest: bundle.summary.registryDigest,
    summary: bundle.summary,
    files: bundle.files.map(file => ({
      localPath: file.localPath,
      kind: file.kind,
      contentType: file.contentType,
      sha256: file.sha256,
      bytes: file.bytes,
      ...(file.siteId ? { siteId: file.siteId } : {}),
      ...(file.moduleId ? { moduleId: file.moduleId, preset: file.preset, caseId: file.caseId } : {})
    }))
  };
  return freezeDeep({
    registry,
    catalogSummary,
    previewConfig: config,
    modulePreviews: modulePreviewSnapshot,
    previewFiles: previewFilesSnapshot
  });
}

export const WS20_SNAPSHOT_FILES = Object.freeze({
  registry: 'registry.ws20.json',
  catalogSummary: 'catalog-summary.snapshot.json',
  previewConfig: 'preview-config.snapshot.json',
  modulePreviews: 'module-previews.snapshot.json',
  previewFiles: 'preview-files.snapshot.json'
});
