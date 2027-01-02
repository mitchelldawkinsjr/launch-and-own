#!/usr/bin/env node
// WS18 offline runnable demo (Node-only adapter, M4 hub #313).
// Validates and composes all four editable industry presets, checks
// determinism, responsive navigation, accessible primary CTA, fictional demo
// data, owned artwork metadata and 35/35 catalog coverage, and optionally
// writes static output to a new --out directory.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS18_DEMO_SCHEMA,
  WS18_DEMO_VERSION,
  WS18_EXPORT_NOTICE,
  WS18_INDUSTRY_PRESETS,
  WS18_RENDERER_IDS,
  composeWs18Site,
  validateWs18ForComposition
} from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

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
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new Error('Refusing unsafe output path');
  }
}

async function writeBundle(outDir, bundle, spec) {
  for (const file of bundle.files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(outDir, file.localPath);
    const rel = relative(outDir, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Refusing output outside --out');
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
  await writeFile(join(outDir, 'design-export.json'), JSON.stringify(bundle.exportManifest, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  await writeFile(join(outDir, 'site-spec.json'), JSON.stringify(spec, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
}

function hasResponsiveNavigation(html, bundle) {
  const hasNav = html.includes('aria-label="Main navigation"');
  const hasCurrentOrAnchor = html.includes('aria-current="page"') || /href="#lo-[a-f0-9]{12}"/.test(html);
  const hasResponsiveCss = bundle.renderResult.stylesheet.content.includes('@media (max-width: 640px)') &&
    (bundle.renderResult.stylesheet.content.includes('@media (min-width: 720px)') || bundle.renderResult.stylesheet.content.includes('@media (min-width: 1024px)'));
  const hasMobileDisclosure = html.includes('<details class="lo-card"><summary>Menu</summary>');
  const usesWs12Nav = bundle.variants.some(id => id === 'navigation.centered' || id === 'navigation.overlay');
  return hasNav && hasCurrentOrAnchor && hasResponsiveCss && (!usesWs12Nav || hasMobileDisclosure);
}

function hasAccessiblePrimaryCta(html, bundle, preset, spec) {
  const ctaModule = preset.primaryCtaModule;
  const ctaPresent = bundle.variants.includes(ctaModule);
  const ctaMarkup = /class="lo-cta[^"]*"/.test(html) && /<a class="lo-action" href="[^"]+"[^>]*>[^<]+<\/a>/.test(html);
  const ctaSpec = spec.modules.find(entry => entry.id === ctaModule && (entry.page ?? 'index') === 'index');
  const actionLabel = ctaSpec?.props?.actionLabel;
  const labelPresent = typeof actionLabel === 'string' && actionLabel.length > 0 && html.includes('>' + actionLabel + '</a>');
  const hrefValid = html.includes('href="/contact/"') || html.includes('href="mailto:' + preset.demoEmail + '"');
  return ctaPresent && ctaMarkup && labelPresent && hrefValid;
}

function allPages(bundle) {
  return bundle.renderResult.pages.map(page => page.html);
}

function checkPreset(preset, spec) {
  const checked = validateWs18ForComposition(spec, {
    scopeKey: preset.scopeKey,
    origin: preset.origin
  });
  const validationOk = checked.ok;
  let bundle = null;
  let composeError = null;
  try {
    bundle = composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
  } catch (error) {
    composeError = error;
  }
  if (!bundle) {
    return {
      id: preset.id,
      validationOk,
      composeOk: false,
      errors: checked.errors,
      composeError: composeError ? (composeError.code + ': ' + composeError.message) : 'unknown'
    };
  }
  const again = composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
  const htmls = allPages(bundle);
  const indexHtml = htmls[0];
  const pageChecks = htmls.map((html, index) => {
    const pagePath = bundle.renderResult.pages[index].path;
    const h1Count = (html.match(/<h1\b/g) || []).length;
    return {
      path: pagePath,
      bytes: Buffer.byteLength(html, 'utf8'),
      withinLimit: Buffer.byteLength(html, 'utf8') <= 32768,
      oneH1: h1Count === 1,
      hasLandmarks: html.includes('<header') && html.includes('<main id="main"') && html.includes('<footer'),
      hasSkipLink: html.includes('href="#main">Skip to content</a>'),
      noScript: !/<script\b/i.test(html),
      noRemoteMedia: !/<img\b|<picture\b|<iframe\b|\bsrc\s*=|url\s*\(/i.test(html),
      noScopeKeyLeak: !html.includes(preset.scopeKey),
      noHorizontalOverflowCss: bundle.renderResult.stylesheet.content.includes('min-width: 0') &&
        bundle.renderResult.stylesheet.content.includes('prefers-reduced-motion: reduce')
    };
  });
  const ownedRights = bundle.assetRights.items.filter(item => item.rights === 'owned');
  const emails = [...new Set(htmls.flatMap(html =>
    [...html.matchAll(/mailto:([^"]+)/g)].map(match => match[1])
  ))];
  const checks = {
    validationOk,
    composeOk: bundle.ok === true,
    deterministic: JSON.stringify(bundle) === JSON.stringify(again),
    scopeKeyNotLeaked: !JSON.stringify(bundle).includes(preset.scopeKey),
    allPagesWithinLimit: pageChecks.every(page => page.withinLimit),
    allPagesHaveOneH1AndLandmarks: pageChecks.every(page => page.oneH1 && page.hasLandmarks && page.hasSkipLink),
    allPagesSafeStaticMarkup: pageChecks.every(page => page.noScript && page.noRemoteMedia && page.noScopeKeyLeak),
    allPagesReducedMotionAndNoOverflowCss: pageChecks.every(page => page.noHorizontalOverflowCss),
    responsiveNavigation: htmls.every(html => hasResponsiveNavigation(html, bundle)),
    accessiblePrimaryCta: hasAccessiblePrimaryCta(indexHtml, bundle, preset, spec),
    fictionalDemoData: emails.length > 0 && emails.every(email => email.endsWith('.example')) &&
      bundle.brandName.length > 0 && htmls.some(html => /fictional/i.test(html)),
    ownedAssets: ownedRights.length > 0 &&
      bundle.localAssets.items.every(item => item.remote === false && item.src === null && item.file === null && item.networkRequired === false),
    contrastPasses: bundle.appearance.contrastPasses === true,
    seoOriginEmitted: bundle.seo.origin === preset.origin &&
      bundle.files.some(file => file.localPath === 'sitemap.xml') &&
      bundle.files.some(file => file.localPath === 'robots.txt'),
    shellMatchesPreset: preset.shell.every(id => bundle.variants.includes(id)),
    layoutMatchesPreset: bundle.mode === preset.layout
  };
  return {
    id: preset.id,
    label: preset.label,
    layout: bundle.mode,
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    brandName: bundle.brandName,
    accent: bundle.branding.accent,
    origin: preset.origin,
    pageCount: bundle.summary.pageCount,
    moduleCount: bundle.summary.moduleCount,
    variantCount: bundle.summary.variantCount,
    variants: bundle.variants,
    localAssetCount: bundle.summary.localAssetCount,
    ownedAssetCount: bundle.summary.ownedAssetCount,
    approvalDigest: bundle.summary.approvalDigest,
    specDigest: bundle.summary.specDigest,
    pages: pageChecks,
    files: bundle.files.map(file => ({
      path: file.path,
      localPath: file.localPath,
      kind: file.kind,
      sha256: file.sha256,
      bytes: file.bytes
    })),
    assetRights: bundle.assetRights,
    checks,
    ok: Object.values(checks).every(Boolean),
    bundle,
    spec
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node packages/site-spec/src/ws18-industry/demo.mjs [--out <new-dir>]');
    console.log(WS18_EXPORT_NOTICE);
    return 0;
  }
  const results = [];
  for (const preset of WS18_INDUSTRY_PRESETS) {
    const spec = JSON.parse(await readFile(join(HERE, preset.fixture), 'utf8'));
    results.push(checkPreset(preset, spec));
  }
  const covered = new Set();
  for (const result of results) for (const id of result.variants ?? []) covered.add(id);
  const missingCatalog = WS18_RENDERER_IDS.filter(id => !covered.has(id));
  const allOk = results.every(result => result.ok) && missingCatalog.length === 0;

  console.log(WS18_DEMO_SCHEMA + ' v' + WS18_DEMO_VERSION);
  console.log('notice: ' + WS18_EXPORT_NOTICE);
  for (const result of results) {
    console.log([
      'industry: ' + result.id.padEnd(22),
      'layout=' + String(result.layout).padEnd(11),
      'pages=' + String(result.pageCount).padStart(2),
      'modules=' + String(result.moduleCount).padStart(2),
      'variants=' + String(result.variantCount).padStart(2),
      'assets=' + String(result.localAssetCount).padStart(2),
      'owned=' + String(result.ownedAssetCount).padStart(2),
      'ok=' + result.ok
    ].join(' '));
  }
  console.log('catalogCoverage: ' + covered.size + '/' + WS18_RENDERER_IDS.length +
    (missingCatalog.length > 0 ? ' missing=' + missingCatalog.join(',') : ' all catalog variants used across the four demos'));
  console.log('checks: ' + results.map(result => result.id + '=' + (result.ok ? 'ok' : 'failed')).join(' '));
  console.log('overall: ok=' + allOk);

  if (args.out) {
    const root = resolve(args.out);
    await mkdir(root);
    for (const result of results) {
      const siteDir = join(root, result.id);
      await mkdir(siteDir);
      await writeBundle(siteDir, result.bundle, result.spec);
    }
    const summary = {
      schema: WS18_DEMO_SCHEMA,
      version: WS18_DEMO_VERSION,
      ok: allOk,
      notice: WS18_EXPORT_NOTICE,
      catalogCoverage: {
        covered: covered.size,
        total: WS18_RENDERER_IDS.length,
        missing: missingCatalog
      },
      industries: results.map(({ bundle, spec, assetRights, ...rest }) => rest),
      assetRightsReport: {
        schema: 'launch-and-own/ws18-demo-asset-rights',
        version: 1,
        policy: results[0]?.bundle?.assetPolicy ?? null,
        demoDataPolicy: results[0]?.bundle?.demoDataPolicy ?? null,
        items: results.flatMap(result => result.assetRights.items.map(item => ({
          industry: result.id,
          ...item
        })))
      }
    };
    await writeFile(join(root, 'demo-summary.json'), JSON.stringify(summary, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    await writeFile(join(root, 'asset-rights.json'), JSON.stringify(summary.assetRightsReport, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    console.log('wrote: ' + root);
  }
  return allOk ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'WS18 demo failed');
  process.exitCode = 1;
}
