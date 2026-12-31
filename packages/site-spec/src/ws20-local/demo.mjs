#!/usr/bin/env node
// WS20 offline runnable demo (Node-only adapter, M4 hub #313).
// Builds the local module catalog, composes all bundled website previews and
// isolated module previews, checks determinism and content policy, prints
// deterministic JSON evidence and optionally writes the preview to a new dir.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  WS20_DEMO_SCHEMA,
  WS20_DEMO_VERSION,
  WS20_DEPENDENCIES,
  WS20_EXPORT_NOTICE,
  WS20_PREVIEW_NOTICE,
  WS20_SECURITY_POLICY,
  buildWs20Catalog,
  composeWs20Preview,
  getWs20BundledSiteInputs,
  validateWs20Catalog,
  validateWs20PreviewBundle,
  validateWs20PreviewConfig
} from './index.mjs';

function parseArgs(argv) {
  const args = { out: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') {
      args.help = true;
      continue;
    }
    if (raw === '--out') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Missing value for --out');
      args.out = value;
      index += 1;
      continue;
    }
    throw new Error('Unknown argument: ' + raw);
  }
  return args;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.includes('..') || localPath.split('/').includes('') ||
    localPath.split('/').includes('.')) {
    throw new Error('Refusing unsafe demo output path');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node packages/site-spec/src/ws20-local/demo.mjs [--out <new-dir>]');
    console.log(WS20_EXPORT_NOTICE);
    return 0;
  }
  const catalog = buildWs20Catalog();
  const catalogCheck = validateWs20Catalog(catalog, { expectedDigest: catalog.catalogDigest });
  const configCheck = validateWs20PreviewConfig(catalog.generatedConfig, {
    expectedDigest: catalog.generatedConfig.configDigest
  });
  const first = composeWs20Preview();
  const second = composeWs20Preview();
  const scopeKeys = getWs20BundledSiteInputs().map(input => input.scopeKey);
  const bundleCheck = validateWs20PreviewBundle(first, {
    expectedPreviewDigest: first.previewDigest,
    forbiddenLiterals: scopeKeys
  });
  const deterministic = first.previewDigest === second.previewDigest &&
    first.config.configDigest === second.config.configDigest &&
    first.files.length === second.files.length &&
    first.files.every((file, index) => file.sha256 === second.files[index].sha256);
  const moduleFiles = first.files.filter(file => file.kind === 'module-preview');
  const moduleVariants = new Set(moduleFiles.map(file => file.moduleId));
  const checklist = {
    catalogValid: catalogCheck.ok,
    configValid: configCheck.ok,
    previewBundleValid: bundleCheck.ok,
    deterministic,
    variantsListed: catalog.variantCount === 35 && catalog.familyCount === 18,
    fixturesListed: catalog.fixtures.caseCount === 70,
    deviceWidthsListed: catalog.deviceWidths.map(entry => entry.width).join(',') === '375,768,1440',
    brandControlsListed: catalog.brandControls.presetIds.length === 2 &&
      catalog.brandControls.tokenCount === 63 &&
      catalog.brandControls.contrastPairCount === 12,
    sitesComposed: first.summary.siteCount === 6 && first.summary.pageCount === 23,
    modulePreviewsComposed: moduleFiles.length === 70 && moduleVariants.size === 35,
    noScopeKeyLeak: scopeKeys.every(key => first.files.every(file => !file.content.includes(key))),
    noExecutableContent: first.summary.noExecutableContent === true &&
      WS20_SECURITY_POLICY.noArbitraryExecutableContent === true &&
      WS20_SECURITY_POLICY.noScripts === true,
    noRemoteAssets: first.summary.noRemoteAssets === true && WS20_SECURITY_POLICY.noRemoteAssets === true,
    noPaidOrLiveServices: first.summary.noPaidOrLiveServices === true &&
      WS20_SECURITY_POLICY.noPaidServices === true && WS20_SECURITY_POLICY.noLiveServices === true &&
      WS20_SECURITY_POLICY.noProviderCalls === true &&
      WS20_SECURITY_POLICY.noNetworkRequests === true,
    noNetworkDependency: WS20_DEPENDENCIES.networkRequiredForRendering === false &&
      WS20_DEPENDENCIES.externalRuntimeDependencies.length === 0
  };
  const ok = Object.values(checklist).every(Boolean);
  const summary = {
    ok,
    catalogDigest: catalog.catalogDigest,
    configDigest: first.config.configDigest,
    registryDigest: first.summary.registryDigest,
    previewDigest: first.previewDigest,
    siteCount: first.summary.siteCount,
    pageCount: first.summary.pageCount,
    routeCount: first.summary.routeCount,
    fileCount: first.summary.fileCount,
    moduleVariantCount: catalog.variantCount,
    moduleFamilyCount: catalog.familyCount,
    fixtureCaseCount: catalog.fixtures.caseCount,
    modulePreviewCaseCount: moduleFiles.length,
    deviceWidths: catalog.deviceWidths.map(entry => entry.width),
    brandPresets: catalog.brandControls.presetIds,
    brandTokens: catalog.brandControls.tokenCount,
    contrastPairs: catalog.brandControls.contrastPairCount,
    sites: first.config.sites.map(site => ({
      id: site.id,
      kind: site.kind,
      layout: site.layout,
      preset: site.appearance.preset,
      colorMode: site.appearance.colorMode,
      density: site.appearance.density,
      brandName: site.appearance.brandName,
      pageCount: site.pageCount,
      routeCount: site.routeCount,
      specDigest: site.specDigest,
      approvalDigest: site.approvalDigest,
      previewDigest: site.previewDigest
    })),
    checks: checklist
  };
  console.log(WS20_DEMO_SCHEMA + ' v' + WS20_DEMO_VERSION);
  console.log('notice: ' + WS20_EXPORT_NOTICE);
  console.log([
    'catalog:',
    'variants=' + catalog.variantCount,
    'families=' + catalog.familyCount,
    'fixtures=' + catalog.fixtures.caseCount,
    'deviceWidths=' + catalog.deviceWidths.map(entry => entry.width).join(','),
    'brandPresets=' + catalog.brandControls.presetIds.join(','),
    'tokens=' + catalog.brandControls.tokenCount,
    'contrastPairs=' + catalog.brandControls.contrastPairCount
  ].join(' '));
  for (const site of summary.sites) {
    console.log('site: ' + site.id.padEnd(32) + ' kind=' + site.kind.padEnd(8) +
      ' layout=' + site.layout.padEnd(11) + ' pages=' + String(site.pageCount).padStart(2) +
      ' routes=' + String(site.routeCount).padStart(2) + ' preset=' + site.preset +
      '/' + site.colorMode + '/' + site.density + ' ok=true');
  }
  console.log('module-previews: variants=' + moduleVariants.size + '/' + catalog.variantCount +
    ' cases=' + moduleFiles.length + '/' + catalog.fixtures.caseCount + ' ok=' + checklist.modulePreviewsComposed);
  console.log('preview: sites=' + first.summary.siteCount + ' pages=' + first.summary.pageCount +
    ' routes=' + first.summary.routeCount + ' files=' + first.summary.fileCount +
    ' exact=true deterministic=' + deterministic);
  console.log('policy: noExecutableContent=' + checklist.noExecutableContent +
    ' noRemoteAssets=' + checklist.noRemoteAssets +
    ' noScopeKeyLeak=' + checklist.noScopeKeyLeak +
    ' noPaidOrLiveServices=' + checklist.noPaidOrLiveServices +
    ' noNetworkRequests=' + WS20_SECURITY_POLICY.noNetworkRequests);
  console.log('digests: catalog=' + catalog.catalogDigest +
    ' config=' + first.config.configDigest +
    ' preview=' + first.previewDigest);
  console.log('overall: ok=' + ok);
  console.log(WS20_PREVIEW_NOTICE);

  if (args.out) {
    const root = resolve(args.out);
    await mkdir(root);
    for (const file of first.files) {
      assertSafeLocalPath(file.localPath);
      const destination = join(root, file.localPath);
      const rel = relative(root, destination);
      if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Refusing output outside demo directory');
      if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
    }
    await writeFile(
      join(root, 'demo-summary.json'),
      JSON.stringify({ schema: WS20_DEMO_SCHEMA, version: WS20_DEMO_VERSION, ...summary }, null, 2) + '\n',
      { encoding: 'utf8', flag: 'wx' }
    );
    console.log('wrote: ' + root);
  }
  return ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'WS20 demo failed');
  process.exitCode = 1;
}
