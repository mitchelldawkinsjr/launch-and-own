// WS26 deterministic build manifest helpers (pure ESM, no Node built-ins).
//
// Produces the content/build hash manifest for the exact files emitted by the
// existing WS6 static composition exporter under the existing WS24 review gate.
// Routes, inline CSS assets and local CSS-only responsive asset records are all
// included and digest-bound so preview and approved export bytes cannot drift.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { utf8ByteLength } from '../../../../src/ws3-define/index.mjs';
import { validateRoutePlan } from '../ws5-implement/index.mjs';
import { canonicalJson, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  WS26_APPROVED_SCOPE,
  WS26_ASSET_MANIFEST_SCHEMA,
  WS26_ASSET_MANIFEST_VERSION,
  WS26_BUILD_HASH_SCHEMA,
  WS26_BUILD_HASH_VERSION,
  WS26_BUILD_MANIFEST_SCHEMA,
  WS26_BUILD_MANIFEST_VERSION,
  WS26_NOTICE,
  WS26_ROUTE_MANIFEST_SCHEMA,
  WS26_ROUTE_MANIFEST_VERSION
} from './contract.js';
import { makeWs26Error, Ws26Error } from './errors.js';

const HEX64 = /^[a-f0-9]{64}$/;
const STYLE_BLOCK = /<style>([\s\S]*?)<\/style>/;

export function isSha256Hex(value) {
  return typeof value === 'string' && HEX64.test(value);
}

export function sha256Text(value) {
  if (typeof value !== 'string') throw new TypeError('sha256Text requires a string');
  return sha256Hex(value);
}

export function fileManifest(files) {
  if (!Array.isArray(files)) throw new TypeError('files must be an array');
  return Object.freeze(files.map(file => {
    if (!isPlainObject(file)) throw new TypeError('file entry must be an object');
    return Object.freeze({
      path: file.path,
      localPath: file.localPath,
      sha256: file.sha256,
      bytes: file.bytes
    });
  }));
}

export function contentDigest(files) {
  return sha256Hex(canonicalJson(fileManifest(files)));
}

function routeEntriesFor({ routePlan, files }) {
  const checked = validateRoutePlan(routePlan);
  if (!checked.ok) {
    const first = checked.errors[0];
    throw new Ws26Error('manifest_invalid', 'Generated route plan failed route validation', [
      makeWs26Error({
        code: first?.code ?? 'manifest_invalid',
        path: 'routes',
        message: 'Generated route plan failed route validation'
      })
    ]);
  }
  const byPath = new Map(fileManifest(files).map(file => [file.path, file]));
  const entries = routePlan.pages.map(page => {
    const file = byPath.get(page.filePath);
    if (!file) {
      throw new Ws26Error('manifest_invalid', 'Every emitted route must include an exact page file', [
        makeWs26Error({
          code: 'manifest_invalid',
          path: 'routes',
          message: 'Every emitted route must include an exact page file'
        })
      ]);
    }
    return Object.freeze({
      page: page.page,
      routeId: page.routeId,
      filePath: page.filePath,
      path: file.path,
      localPath: file.localPath,
      urlPath: page.urlPath,
      urlAliases: Object.freeze([...(page.urlAliases ?? [])]),
      sha256: file.sha256,
      bytes: file.bytes
    });
  });
  return Object.freeze(entries);
}

function inlineStyleEntries({ routeEntries, files }) {
  const byPath = new Map(files.map(file => [file.path, file]));
  return Object.freeze(routeEntries.map(route => {
    const file = byPath.get(route.filePath);
    if (!file || typeof file.content !== 'string') {
      throw new Ws26Error('manifest_invalid', 'Route file content is unavailable for asset digesting', [
        makeWs26Error({
          code: 'manifest_invalid',
          path: 'assets',
          message: 'Route file content is unavailable for asset digesting'
        })
      ]);
    }
    const match = STYLE_BLOCK.exec(file.content);
    if (!match) {
      throw new Ws26Error('manifest_invalid', 'Composed page is missing its inline scoped style block', [
        makeWs26Error({
          code: 'manifest_invalid',
          path: 'assets',
          message: 'Composed page is missing its inline scoped style block'
        })
      ]);
    }
    const css = match[1];
    return Object.freeze({
      page: route.page,
      path: route.path,
      localPath: route.localPath,
      storage: 'inline-scoped-css',
      bytes: utf8ByteLength(css),
      sha256: sha256Hex(css)
    });
  }));
}

function assetManifestFor({ bundle, routeEntries, files }) {
  const localAssets = bundle.localAssets;
  const items = Array.isArray(localAssets?.items) ? [...localAssets.items] : [];
  const inlineStyles = inlineStyleEntries({ routeEntries, files });
  const payload = {
    schema: WS26_ASSET_MANIFEST_SCHEMA,
    version: WS26_ASSET_MANIFEST_VERSION,
    sourceSchema: localAssets?.schema ?? null,
    sourceVersion: localAssets?.version ?? null,
    assetPipeline: localAssets?.contract?.assetPipeline ?? null,
    count: items.length,
    items,
    inlineStyles,
    fileAssets: [],
    externalRequests: []
  };
  const digest = sha256Hex(canonicalJson(payload));
  return Object.freeze({
    ...payload,
    itemCount: items.length,
    itemDigest: sha256Hex(canonicalJson(items)),
    digest
  });
}

export function computeBuildHash(input) {
  return sha256Hex(canonicalJson({
    schema: WS26_BUILD_HASH_SCHEMA,
    version: WS26_BUILD_HASH_VERSION,
    approvedScope: input.approvedScope,
    specDigest: input.specDigest,
    planDigest: input.planDigest,
    contentHash: input.contentHash,
    routeHash: input.routeHash,
    assetHash: input.assetHash,
    layout: input.layout,
    preset: input.preset,
    colorMode: input.colorMode,
    density: input.density,
    fileCount: input.fileCount,
    routeCount: input.routeCount,
    assetCount: input.assetCount
  }));
}

export function buildExactBuildManifest({
  approvedOutput,
  preview,
  bundle,
  spec,
  scopeKey,
  identityDigest,
  routePlan
}) {
  if (!isPlainObject(approvedOutput) || !isPlainObject(preview) || !isPlainObject(bundle) || !isPlainObject(spec)) {
    throw new TypeError('buildExactBuildManifest requires approvedOutput, preview, bundle and spec objects');
  }
  const files = fileManifest(preview.plan.manifest);
  const routes = routeEntriesFor({ routePlan, files });
  const assets = assetManifestFor({ bundle, routeEntries: routes, files: preview.files });
  const contentHash = contentDigest(files);
  const routeHash = sha256Hex(canonicalJson(routes));
  const assetHash = assets.digest;
  const layout = spec.layout ?? 'single-page';
  const buildHash = computeBuildHash({
    approvedScope: WS26_APPROVED_SCOPE,
    specDigest: approvedOutput.specDigest,
    planDigest: preview.digest,
    contentHash,
    routeHash,
    assetHash,
    layout,
    preset: spec.preset,
    colorMode: spec.colorMode,
    density: spec.density,
    fileCount: files.length,
    routeCount: routes.length,
    assetCount: assets.count
  });
  const seo = {
    origin: bundle.seo?.origin ?? null,
    canonicalLinkEmitted: false,
    files: Object.freeze((bundle.seo?.files ?? []).map(file => Object.freeze({
      path: file.path,
      localPath: file.localPath,
      sha256: file.sha256,
      bytes: file.bytes
    })))
  };
  return freezeDeep({
    schema: WS26_BUILD_MANIFEST_SCHEMA,
    version: WS26_BUILD_MANIFEST_VERSION,
    notice: WS26_NOTICE,
    approvedScope: WS26_APPROVED_SCOPE,
    adapter: approvedOutput.adapter,
    source: approvedOutput.source,
    importedZipSeparate: true,
    previewOnly: true,
    approvalRecorded: false,
    publication: false,
    ownerApprovalRequired: true,
    scopeKeyDigest: sha256Hex(scopeKey),
    identityDigest,
    specDigest: approvedOutput.specDigest,
    planDigest: preview.digest,
    scope: preview.plan.scope,
    layout,
    preset: spec.preset,
    colorMode: spec.colorMode,
    density: spec.density,
    generator: {
      renderer: 'existing-ws6-composeSite',
      compositionSchema: bundle.schema,
      compositionVersion: bundle.version,
      compositionMode: bundle.mode,
      assetPipeline: bundle.localAssets?.contract?.assetPipeline ?? null
    },
    routes,
    routePlan: {
      schema: routePlan.schema,
      version: routePlan.version,
      layout: routePlan.layout,
      pages: routePlan.pages,
      allowedRoutePaths: routePlan.allowedRoutePaths,
      pageIds: routePlan.pageIds,
      digest: sha256Hex(canonicalJson({
        schema: routePlan.schema,
        version: routePlan.version,
        layout: routePlan.layout,
        pages: routePlan.pages,
        allowedRoutePaths: routePlan.allowedRoutePaths,
        pageIds: routePlan.pageIds
      }))
    },
    assets,
    files,
    seo,
    counts: {
      files: files.length,
      routes: routes.length,
      assets: assets.count,
      inlineStyles: assets.inlineStyles.length
    },
    contentHash,
    routeHash,
    assetHash,
    buildHash
  });
}

export function manifestJsonBytes(manifest) {
  if (!isPlainObject(manifest)) throw new TypeError('manifest must be an object');
  return JSON.stringify(manifest, null, 2) + '\n';
}

export function manifestDigest(manifest) {
  if (!isPlainObject(manifest)) throw new TypeError('manifest must be an object');
  return sha256Hex(canonicalJson(manifest));
}
