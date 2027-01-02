// WS18 contract, catalog, purity, fixtures and composition safety tests
// (M4 hub #313). Proves the slice is pure ESM, reuses the exact WS17 catalog
// and frozen WS4 tokens, composes all four editable industry specs with valid
// HTML/CSS safety contracts, fictional demo data and licensed asset metadata.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws18 from '../../src/ws18-industry/index.mjs';
import * as ws17 from '../../src/ws17-registry/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import {
  ALLOWED_CLASSES,
  MAX_PAGE_HTML_BYTES,
  validateClassTokens,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BASE = join(ROOT, 'packages/site-spec/src/ws18-industry');
const read = path => readFileSync(join(ROOT, path), 'utf8');
const readJson = path => JSON.parse(read(path));
const clone = value => JSON.parse(JSON.stringify(value));

const CORE_FILES = [
  'index.mjs',
  'contract.mjs',
  'renderers.mjs',
  'validation.mjs',
  'compose.mjs',
  'catalog.mjs'
];
const NODE_ADAPTERS = ['cli.mjs', 'demo.mjs'];

const fixtures = Object.fromEntries(ws18.WS18_INDUSTRY_PRESETS.map(preset => [
  preset.id,
  readJson('packages/site-spec/src/ws18-industry/' + preset.fixture)
]));

function assertCleanPage(html, { css, appearance, rootId, plan, pagePath }) {
  const check = validateRenderedHtml(html, {
    contactForm: false,
    requireCsp: true,
    maxBytes: MAX_PAGE_HTML_BYTES
  });
  assert.equal(check.ok, true, pagePath + ': ' + check.errors.map(error => error.code + '@' + error.path).join(', '));
  assert.doesNotMatch(html, /<style>/);
  assert.match(html, /<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/);
  const cssCheck = validateScopedCss(css, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  assert.equal(cssCheck.ok, true, pagePath + ' css: ' + cssCheck.errors.join(', '));
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    const tokens = match[1].split(/\s+/).filter(Boolean);
    const classCheck = validateClassTokens(tokens);
    assert.equal(classCheck.ok, true, pagePath + ' classes: ' + classCheck.errors.map(error => error.message).join(', '));
    for (const token of tokens) assert.ok(ALLOWED_CLASSES.includes(token), 'class must be allowlisted: ' + token);
  }
  assert.doesNotMatch(html, /\sstyle="/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /\btabindex\s*=/i);
  assert.doesNotMatch(html.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/, ''), /<script\b|<img\b|<picture\b|<link\b|<iframe\b|url\s*\(/i);
  assert.doesNotMatch(html, /<form\b/i);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /--lo-motion-reduced-duration/);
  assert.match(css, /min-height: var\(--lo-density-touch-target\)/);
  assert.equal(validateNoSecrets(html, { path: pagePath }).ok, true);
  const markup = html.replace(/<style>[\s\S]*?<\/style>/g, '');
  const scopeIds = [...markup.matchAll(/data-lo-scope="(lo-[a-f0-9]{12})"/g)].map(match => match[1]);
  assert.equal(new Set(scopeIds).size, scopeIds.length, 'scope ids must be unique on page');
  assert.equal(scopeIds.length, plan.slotOrder.length);
}

test('WS18 contract exposes four distinct industry presets, policies and truthful boundaries', () => {
  assert.equal(ws18.WS18_SCHEMA, 'launch-and-own/ws18-industry');
  assert.equal(ws18.WS18_VERSION, 1);
  assert.equal(ws18.WS18_CONTRACT.schema, ws18.WS18_SCHEMA);
  assert.equal(ws18.WS18_CONTRACT.status, 'implemented-offline-slice');
  assert.equal(ws18.WS18_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws18.WS18_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.equal(ws18.WS18_CONTRACT.boundaries.secondPublishingStack, false);
  assert.deepEqual(ws18.WS18_CONTRACT.boundaries.runtimeChanges, []);
  assert.deepEqual(ws18.WS18_CONTRACT.boundaries.providerCalls, []);
  assert.equal(ws18.WS18_CONTRACT.boundaries.networkRequired, false);
  assert.deepEqual(ws18.WS18_INDUSTRY_IDS, [
    'nonprofit', 'home-services', 'wellness-creator', 'professional-services'
  ]);
  assert.equal(ws18.WS18_INDUSTRY_PRESETS.length, 4);
  assert.deepEqual(ws18.WS18_VIEWPORTS.map(entry => entry.width), [375, 768, 1440]);
  assert.deepEqual(ws18.WS18_ACCESSIBILITY_CONTRACT.widths, [375, 768, 1440]);
  assert.equal(ws18.WS18_ASSET_POLICY.requiredRightsValue, 'owned');
  assert.equal(ws18.WS18_ASSET_POLICY.noRemoteFiles, true);
  assert.equal(ws18.WS18_DEMO_DATA_POLICY.fictional, true);
  assert.equal(ws18.WS18_DEMO_DATA_POLICY.reservedEmailDomain, '.example');
  assert.match(ws18.WS18_EXPORT_NOTICE, /offline editable demo|not an approval/i);

  const appearances = new Set();
  const directions = new Set();
  const accents = new Set();
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const key = preset.appearance.preset + '/' + preset.appearance.colorMode + '/' + preset.appearance.density;
    appearances.add(key);
    directions.add(preset.visualDirection);
    accents.add(preset.branding.accent);
    const resolved = resolveAppearance({ ...preset.appearance, branding: preset.branding });
    assert.equal(resolved.contrast.passes, true, preset.id + ' must pass WCAG contrast');
    assert.equal(Object.keys(resolved.cssVars).length, 63);
    assert.equal(resolved.cssVars['--lo-text-accent'], preset.branding.accent);
    assert.equal(resolved.cssVars['--lo-focus-ring'], preset.branding.focusRing);
    assert.equal(preset.demoEmail.endsWith('.example'), true);
    assert.equal(preset.origin.endsWith('.example'), true);
  }
  assert.equal(appearances.size, 4, 'every industry preset must use a distinct appearance combination');
  assert.equal(directions.size, 4, 'every industry preset must have a distinct visual direction');
  assert.equal(accents.size, 4, 'every industry preset must use a distinct brand accent');

  assert.equal(ws18.WS18_DEPENDENCIES.coreNodeBuiltins, false);
  assert.equal(ws18.WS18_DEPENDENCIES.networkRequiredForRendering, false);
  assert.equal(ws18.WS18_DEPENDENCIES.assetPipeline, 'disabled-pending-asset-contract');
  assert.deepEqual(ws18.WS18_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws18.WS18_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws18.WS18_CI_INTEGRATION.ciEditRequired, false);
  const patch = ws18.WS18_WIRING_PATCH;
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/src/index.mjs' &&
    entry.after.includes("export * from './ws18-industry/index.mjs';")));
  assert.ok(patch.some(entry => entry.file === 'packages/site-spec/package.json' &&
    entry.after.includes('"./ws18": "./src/ws18-industry/index.mjs"') &&
    entry.after.includes('"ws18": "node ./src/ws18-industry/cli.mjs"')));
});

test('WS18 core files are pure ESM and Node-only adapters stay isolated', () => {
  const actual = readdirSync(BASE).filter(name => name.endsWith('.mjs')).sort();
  assert.deepEqual(actual, [...CORE_FILES, ...NODE_ADAPTERS].sort());
  for (const file of CORE_FILES) {
    const source = readFileSync(join(BASE, file), 'utf8');
    assert.doesNotMatch(source, /\b(?:from|import)\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    assert.doesNotMatch(source, /\b(?:window|document)\s*\./, file + ' must not use DOM globals');
    const specifiers = [...source.matchAll(/^(?:import\s+(?:[^'"]*?\sfrom\s+)?|export\s+(?:\*|\{[^}]*\})\s+from\s+)['"]([^'"]+)['"]/gm)]
      .map(match => match[1]);
    for (const specifier of specifiers) {
      assert.doesNotMatch(specifier, /node:/);
      assert.match(specifier, /^(?:\.\/|\.\.\/)/, file + ' has unexpected import: ' + specifier);
    }
  }
  for (const adapter of NODE_ADAPTERS) {
    const source = readFileSync(join(BASE, adapter), 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(/, adapter + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, adapter + ' must not dynamically import');
    const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(match => match[1]);
    assert.ok(imports.includes('./index.mjs'), adapter + ' must import the pure entry point');
    for (const specifier of imports) {
      assert.match(specifier, /^(?:\.\/index\.mjs|node:(?:fs\/promises|path|url))$/, adapter + ' has unexpected import: ' + specifier);
    }
  }
  assert.equal(existsSync(join(BASE, 'README.md')), true);
  const readme = read('packages/site-spec/src/ws18-industry/README.md');
  for (const phrase of [
    'nonprofit', 'home services', 'wellness', 'professional services',
    '35-variant catalog', 'fictional', 'owned artwork', 'editable', 'responsive',
    'primary CTA', 'npm --prefix packages/site-spec test', 'demo.mjs', 'cli.mjs'
  ]) {
    assert.match(readme, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), 'README must document ' + phrase);
  }
});

test('WS18 reuses the exact WS17 catalog and renderers without mutating shared registries', () => {
  assert.equal(ws18.WS18_RENDERER_IDS.length, 35);
  for (const id of ws17.WS17_VARIANT_IDS) {
    assert.equal(ws18.WS18_RENDERERS[id], ws17.WS17_RENDERERS[id], id + ' must reuse the WS17 renderer');
    assert.equal(ws18.WS18_RENDERER_IDS.includes(id), true);
  }
  assert.equal(ws18.buildWs18Catalog().sharedCatalog.id, ws17.WS17_MODULE_REGISTRY.id);
  assert.equal(ws18.buildWs18Catalog().sharedCatalog.variantCount, 35);
  assert.equal(ws18.buildWs18Catalog().sharedCatalog.familyCount, 18);
  assert.equal(Object.getPrototypeOf(ws18.resolveWs18Renderers()), null);
  assert.throws(() => ws18.resolveWs18Renderers({ 'unknown.variant': () => ({}) }), /outside the WS17 catalog scope/);
  assert.throws(() => ws18.resolveWs18Renderers({ 'hero.split': 'not-a-function' }), /must be a function/);
});

test('WS18 catalog is deterministic and lists all four presets with shared catalog identity', () => {
  const a = ws18.buildWs18Catalog();
  const b = ws18.buildWs18Catalog();
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.schema, ws18.WS18_CATALOG_SCHEMA);
  assert.equal(a.version, ws18.WS18_CATALOG_VERSION);
  assert.equal(a.industryCount, 4);
  assert.deepEqual(a.industryIds, ws18.WS18_INDUSTRY_IDS);
  assert.equal(a.presets.length, 4);
  assert.equal(a.sharedCatalog.variantCount, 35);
  assert.deepEqual([...a.sharedCatalog.variantIds], [...ws17.WS17_VARIANT_IDS]);
  assert.equal(Object.isFrozen(a), true);
});

test('all four editable industry specs validate and compose into clean deterministic static pages', () => {
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const spec = fixtures[preset.id];
    assert.equal(spec.version, 2);
    assert.equal(spec.industry, preset.id);
    const validation = ws18.validateWs18Spec(spec, { scopeKey: preset.scopeKey });
    assert.equal(validation.ok, true, preset.id + ': ' +
      validation.errors.map(entry => entry.code + '@' + entry.path).join(', '));
    assert.equal(validation.mode, 'typed-validated');
    assert.equal(validation.appearance.contrastPasses, true);
    assert.equal(validation.composition.catalog, ws17.WS17_MODULE_REGISTRY.id);

    const bundle = ws18.composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
    const again = ws18.composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
    assert.equal(JSON.stringify(bundle), JSON.stringify(again), preset.id + ' must compose deterministically');
    assert.equal(bundle.ok, true);
    assert.equal(bundle.schema, ws18.WS18_COMPOSITION_SCHEMA);
    assert.equal(bundle.version, ws18.WS18_COMPOSITION_VERSION);
    assert.equal(bundle.mode, preset.layout);
    assert.equal(bundle.preset, preset.appearance.preset);
    assert.equal(bundle.colorMode, preset.appearance.colorMode);
    assert.equal(bundle.density, preset.appearance.density);
    assert.equal(bundle.brandName, preset.branding.name);
    assert.equal(bundle.appearance.contrastPasses, true);
    assert.equal(bundle.catalog.id, ws17.WS17_MODULE_REGISTRY.id);
    assert.equal(bundle.catalog.variantCount, 35);
    assert.equal(bundle.renderResult.pages.length, preset.layout === 'single-page' ? 1 : 4);
    assert.equal(bundle.seo.origin, preset.origin);
    assert.equal(bundle.seo.pages.length, bundle.renderResult.pages.length);
    assert.ok(bundle.files.some(file => file.localPath === 'sitemap.xml'));
    assert.ok(bundle.files.some(file => file.localPath === 'robots.txt'));
    assert.equal(bundle.dependencies.missing.length, 0);
    assert.equal(bundle.dependencies.summary.missingCount, 0);
    assert.ok(Object.isFrozen(bundle));
    assert.ok(Object.isFrozen(bundle.renderResult));
    assert.ok(Object.isFrozen(bundle.files));
    assert.equal(JSON.stringify(bundle).includes(preset.scopeKey), false);
    assert.equal(JSON.stringify(bundle).includes('scopeKey'), false);

    const exportCheck = ws18.validateWs18ExportManifest(bundle.exportManifest, {
      spec,
      pages: bundle.renderResult.pages
    });
    assert.equal(exportCheck.ok, true, exportCheck.errors.map(entry => entry.code).join(', '));
    const renderCheck = ws18.validateWs18RenderResult(bundle.renderResult, {
      spec,
      scopeKey: preset.scopeKey
    });
    assert.equal(renderCheck.ok, true, renderCheck.errors.map(entry => entry.code).join(', '));

    const appearance = resolveAppearance({
      preset: bundle.preset,
      colorMode: bundle.colorMode,
      density: bundle.density,
      branding: bundle.branding
    });
    assert.equal(Object.keys(appearance.cssVars).length, 63);
    bundle.renderResult.pages.forEach((page, index) => {
      const pageSlot = bundle.renderResult.slots.pages[index];
      const plan = {
        ...bundle.renderResult.slots,
        slotOrder: [
          bundle.renderResult.slots.root.instanceId,
          bundle.renderResult.slots.header.instanceId,
          ...pageSlot.slots.map(slot => slot.instanceId),
          bundle.renderResult.slots.footer.instanceId
        ]
      };
      assertCleanPage(page.html, {
        css: bundle.renderResult.stylesheet.content,
        appearance,
        rootId: bundle.renderResult.slots.root.instanceId,
        plan,
        pagePath: page.path
      });
      assert.equal(Buffer.byteLength(page.html, 'utf8') <= MAX_PAGE_HTML_BYTES, true, page.path + ' exceeds page byte limit');
      assert.match(bundle.renderResult.stylesheet.content, new RegExp('--lo-text-accent:\\s*' + preset.branding.accent));
      assert.match(bundle.renderResult.stylesheet.content, new RegExp('--lo-focus-ring:\\s*' + preset.branding.focusRing));
    });

    assert.ok(bundle.localAssets.count > 0);
    assert.ok(bundle.localAssets.items.every(item =>
      item.remote === false && item.src === null && item.file === null && item.networkRequired === false
    ));
    assert.ok(bundle.assetRights.count > 0);
    assert.ok(bundle.assetRights.ownedCount > 0, preset.id + ' must include owned demo asset metadata');
    assert.ok(bundle.assetRights.items.every(item => item.rights === 'owned'));
    for (const item of bundle.assetRights.items) {
      assert.ok(ws18.WS18_ASSET_POLICY.rightsValues.includes(item.rights), 'rights must be a known value');
      assert.ok(item.alt && item.alt.length > 0, 'licensed demo asset must include alt text');
    }
  }
});

test('catalog coverage spans all 35 WS17 variants across the four demos', () => {
  const covered = new Set();
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const spec = fixtures[preset.id];
    const validation = ws18.validateWs18Spec(spec, { scopeKey: preset.scopeKey });
    assert.equal(validation.ok, true);
    for (const entry of validation.modules) covered.add(entry.id);
  }
  const missing = ws17.WS17_VARIANT_IDS.filter(id => !covered.has(id));
  assert.deepEqual(missing, [], 'all 35 catalog variants must appear across the four industry demos');
  assert.equal(covered.size, 35);
});
