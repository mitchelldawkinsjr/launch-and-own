#!/usr/bin/env node
// WS7 runnable demo (Node-only adapter, M2 hub #313, work thread #333).
//
// Loads the two validated WS7 fixtures, composes both through the pure WS7
// slice, prints deterministic JSON evidence and optionally writes the static
// output into a new --out directory. Offline: no network, provider calls or
// shared-file writes. Run: node packages/site-spec/src/ws7-implement/demo.mjs

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  WS7_VARIANT_IDS,
  buildVariantCatalog,
  composeVariantSite,
  validateVariantModuleFixtureSet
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
  fieldnote: 'site:ws7-demo-fieldnote',
  signal: 'site:ws7-demo-signal'
});

async function readJson(relativePath) {
  return JSON.parse(await readFile(join(HERE, relativePath), 'utf8'));
}

export async function runDemo({ outDir = null } = {}) {
  const fieldnoteSpec = await readJson('fixtures/site-spec.ws7.fieldnote.json');
  const signalSpec = await readJson('fixtures/site-spec.ws7.signal.json');
  const moduleFixtures = await readJson('fixtures/module-fixtures.ws7.json');
  const fixtureCheck = validateVariantModuleFixtureSet(moduleFixtures);
  const fieldnote = composeVariantSite(fieldnoteSpec, { scopeKey: DEMO_SCOPE_KEYS.fieldnote });
  const signal = composeVariantSite(signalSpec, { scopeKey: DEMO_SCOPE_KEYS.signal });
  const catalog = buildVariantCatalog();
  const output = {
    schema: 'launch-and-own/ws7-demo',
    version: 1,
    ok: fixtureCheck.ok,
    variantIds: WS7_VARIANT_IDS,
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
        fixture: 'site-spec.ws7.fieldnote.json',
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
        fixture: 'site-spec.ws7.signal.json',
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
        join(root, name, 'ws7-export-manifest.json'),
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
      process.stdout.write('Usage: node packages/site-spec/src/ws7-implement/demo.mjs [--out <new-dir>]\n');
      return;
    } else {
      process.stderr.write('Unknown option: ' + args[index] + '\n');
      process.exitCode = 2;
      return;
    }
  }
  const output = await runDemo({ outDir });
  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
