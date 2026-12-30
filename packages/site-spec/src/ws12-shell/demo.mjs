#!/usr/bin/env node
// WS12 runnable demo (Node-only adapter, M3 hub #313, work thread #356).
//
// Loads the two validated WS12 fixtures, composes both through the pure WS12
// slice, prints deterministic JSON evidence and optionally writes the static
// output into a new --out directory. Offline: no network, provider calls or
// shared-file writes. Run: node packages/site-spec/src/ws12-shell/demo.mjs

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  WS12_DEMO_SCHEMA,
  WS12_DEMO_VERSION,
  WS12_VARIANT_IDS,
  buildWs12Catalog,
  composeWs12Site,
  validateWs12ModuleFixtureSet
} from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

function deterministicStrings(value) {
  if (typeof value === 'string') return value.replace(/\r\n/g, '\n');
  if (Array.isArray(value)) return value.map(deterministicStrings);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = deterministicStrings(value[key]);
    return out;
  }
  return value;
}

export const DEMO_SCOPE_KEYS = Object.freeze({
  fieldnote: 'site:ws12-demo-fieldnote',
  signal: 'site:ws12-demo-signal'
});

async function readJson(relativePath) {
  return JSON.parse(await readFile(join(HERE, relativePath), 'utf8'));
}

export async function runDemo({ outDir = null } = {}) {
  const fieldnoteSpec = await readJson('fixtures/site-spec.ws12.fieldnote.json');
  const signalSpec = await readJson('fixtures/site-spec.ws12.signal.json');
  const moduleFixtures = await readJson('fixtures/module-fixtures.ws12.json');
  const fixtureCheck = validateWs12ModuleFixtureSet(moduleFixtures);
  const fieldnote = composeWs12Site(fieldnoteSpec, { scopeKey: DEMO_SCOPE_KEYS.fieldnote });
  const signal = composeWs12Site(signalSpec, { scopeKey: DEMO_SCOPE_KEYS.signal });
  const catalog = buildWs12Catalog();
  const fieldnoteHtml = fieldnote.renderResult.pages[0].html;
  const signalAbout = signal.renderResult.pages.find(page => page.path.includes('about')).html;
  const checks = {
    moduleFixturesValid: fixtureCheck.ok && moduleFixtures.cases.length === WS12_VARIANT_IDS.length,
    fieldnoteComposed: fieldnote.ok && fieldnote.renderResult.pages.length === 1 && fieldnote.localAssets.count === 1,
    signalComposed: signal.ok && signal.renderResult.pages.length === 4 && signal.localAssets.count === 6,
    mobileNavigationDisclosure:
      fieldnoteHtml.includes('<details class="lo-card"><summary>Menu</summary>') &&
      signalAbout.includes('<details class="lo-card"><summary>Menu</summary>'),
    currentPageState:
      fieldnoteHtml.includes('aria-current="page">Home</a>') &&
      signalAbout.includes('aria-current="page">About</a>'),
    manualSlider:
      signalAbout.includes('aria-label="Hero slide controls"') &&
      signalAbout.includes('href="#lo-') &&
      !/autoplay|animation\s*:|@keyframes|>Pause<|>Play</i.test(signalAbout),
    noRemoteAssets:
      !fieldnoteHtml.includes('<img') && !fieldnoteHtml.includes('<script') &&
      fieldnote.localAssets.items.every(item => item.remote === false && item.src === null && item.file === null),
    noScopeKeyLeak:
      !JSON.stringify(fieldnote).includes(DEMO_SCOPE_KEYS.fieldnote) &&
      !JSON.stringify(signal).includes(DEMO_SCOPE_KEYS.signal)
  };
  const ok = Object.values(checks).every(Boolean);
  const output = {
    schema: WS12_DEMO_SCHEMA,
    version: WS12_DEMO_VERSION,
    ok,
    checks,
    variantIds: WS12_VARIANT_IDS,
    catalog: {
      variantCount: catalog.variantCount,
      rendererIds: catalog.rendererIds,
      registry: catalog.registry
    },
    fixtures: {
      moduleFixturesValid: fixtureCheck.ok,
      moduleFixtureCases: moduleFixtures.cases.length,
      moduleFixtureErrors: fixtureCheck.errors
    },
    composed: [
      {
        fixture: 'site-spec.ws12.fieldnote.json',
        scopeKeyAlias: 'fieldnote',
        preset: fieldnote.preset,
        colorMode: fieldnote.colorMode,
        density: fieldnote.density,
        mode: fieldnote.mode,
        variants: fieldnote.variants,
        pages: fieldnote.files.filter(file => file.kind === 'page').map(file => ({
          path: file.path,
          bytes: file.bytes,
          sha256: file.sha256
        })),
        approvalDigest: fieldnote.summary.approvalDigest,
        specDigest: fieldnote.summary.specDigest,
        localAssetCount: fieldnote.localAssets.count,
        exportManifest: fieldnote.exportManifest
      },
      {
        fixture: 'site-spec.ws12.signal.json',
        scopeKeyAlias: 'signal',
        preset: signal.preset,
        colorMode: signal.colorMode,
        density: signal.density,
        mode: signal.mode,
        variants: signal.variants,
        pages: signal.files.filter(file => file.kind === 'page').map(file => ({
          path: file.path,
          bytes: file.bytes,
          sha256: file.sha256
        })),
        approvalDigest: signal.summary.approvalDigest,
        specDigest: signal.summary.specDigest,
        localAssetCount: signal.localAssets.count,
        exportManifest: signal.exportManifest
      }
    ]
  };
  if (outDir !== null) {
    const root = resolve(outDir);
    await mkdir(root, { recursive: false });
    for (const [name, bundle] of [['fieldnote', fieldnote], ['signal', signal]]) {
      for (const file of bundle.files) {
        const destination = join(root, name, file.localPath);
        const rel = relative(root, destination);
        if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Refusing demo output outside --out');
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
      }
      await writeFile(
        join(root, name, 'ws12-export-manifest.json'),
        JSON.stringify(bundle.exportManifest, null, 2) + '\n',
        { encoding: 'utf8', flag: 'wx' }
      );
    }
    output.outDir = root;
  }
  return deterministicStrings(output);
}

async function main() {
  const args = process.argv.slice(2);
  let outDir = null;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--out') {
      outDir = args[index + 1];
      index += 1;
    } else if (args[index] === '--help' || args[index] === '-h') {
      process.stdout.write('Usage: node packages/site-spec/src/ws12-shell/demo.mjs [--out <new-dir>]\n');
      return;
    } else {
      process.stderr.write('Unknown option: ' + args[index] + '\n');
      process.exitCode = 2;
      return;
    }
  }
  const output = await runDemo({ outDir });
  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  if (!output.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
