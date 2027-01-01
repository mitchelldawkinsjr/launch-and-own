#!/usr/bin/env node
// WS8 runnable demo adapter (Node-only, M2 hub #313, work thread #334).
// Validates the WS8 module and site fixtures, composes both fixture sites,
// optionally writes static output to a new --out directory, and prints
// deterministic JSON evidence. Offline; no provider calls or callbacks.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ws8 from './index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/test/ws8-implement/fixtures');
const readJson = async name => JSON.parse(await readFile(join(FIXTURE_DIR, name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

async function writeBundle(outDir, files, manifest) {
  for (const file of files) {
    const destination = join(outDir, file.localPath);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, 'utf8');
  }
  await writeFile(join(outDir, 'design-export.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function parseOut(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return null;
  if (argv.length !== 2 || argv[0] !== '--out' || argv[1].length === 0) {
    throw new Error('Usage: node packages/site-spec/src/ws8-implement/demo.mjs [--out <new-dir>]');
  }
  return argv[1];
}

const outDir = parseOut(process.argv.slice(2));
const fieldnote = await readJson('site-spec-ws8.fieldnote.json');
const signal = await readJson('site-spec-ws8.signal.json');
const moduleFixtures = await readJson('module-fixtures.json');

const fixtureValidation = ws8.validateWs8ModuleFixtures(moduleFixtures);
const counts = ws8.fixtureCaseCounts(moduleFixtures);
const fieldnoteValidation = ws8.validateWs8Spec(fieldnote, { scopeKey: 'site:alder-rye' });
const signalValidation = ws8.validateWs8Spec(signal, { scopeKey: 'site:northline' });
const fieldnoteBundle = ws8.composeWs8Site(fieldnote, { scopeKey: 'site:alder-rye' });
const fieldnoteAgain = ws8.composeWs8Site(fieldnote, { scopeKey: 'site:alder-rye' });
const signalBundle = ws8.composeWs8Site(signal, { scopeKey: 'site:northline' });
const withOrigin = ws8.composeWs8Site(signal, {
  scopeKey: 'site:northline',
  origin: 'https://northline.example'
});

const fieldnoteHtml = fieldnoteBundle.renderResult.pages[0].html;
const signalHtml = signalBundle.renderResult.pages.map(page => page.html).join('\n');

const unknownModule = clone(fieldnote);
unknownModule.modules.push({ id: 'carousel.auto' });
const unknownValidation = ws8.validateWs8Spec(unknownModule, { scopeKey: 'site:alder-rye' });

const unsafeProps = clone(fieldnote);
unsafeProps.modules[2].props.items[0].question = '<script>alert(1)</script>';
const unsafeValidation = ws8.validateWs8Spec(unsafeProps, { scopeKey: 'site:alder-rye' });

const builtinProps = clone(fieldnote);
builtinProps.modules[1].props = { heading: 'Not allowed on built-ins' };
const builtinPropsValidation = ws8.validateWs8Spec(builtinProps, { scopeKey: 'site:alder-rye' });

const checks = {
  moduleFixturesValid: fixtureValidation.ok &&
    ws8.WS8_MODULE_IDS.every(id => (counts[id] ?? 0) >= 1),
  fieldnoteValid: fieldnoteValidation.ok,
  signalValid: signalValidation.ok,
  fieldnoteComposed: fieldnoteBundle.ok &&
    fieldnoteBundle.renderResult.pages.length === 1 &&
    fieldnoteBundle.localAssets.count === 2,
  signalComposed: signalBundle.ok &&
    signalBundle.renderResult.pages.length === 4 &&
    signalBundle.localAssets.count === 3,
  deterministic: JSON.stringify(fieldnoteBundle) === JSON.stringify(fieldnoteAgain),
  originSeo: withOrigin.seo.origin === 'https://northline.example' &&
    withOrigin.files.some(file => file.localPath === 'sitemap.xml') &&
    withOrigin.files.some(file => file.localPath === 'robots.txt'),
  accessibleMarkup: fieldnoteHtml.includes('>Send a note</a>') &&
    fieldnoteHtml.includes('<details class="lo-card"><summary>') &&
    fieldnoteHtml.includes('>Email us</a>') &&
    fieldnoteHtml.includes('mailto:hello@alder-rye.example') &&
    fieldnoteHtml.includes('role="region" aria-label="Warm bread shelf illustration in clay tones"') &&
    signalHtml.includes('aria-current="page"') &&
    !fieldnoteHtml.includes('<img') &&
    !fieldnoteHtml.includes('<script'),
  noScopeKeyLeak: !JSON.stringify(fieldnoteBundle).includes('site:alder-rye') &&
    !JSON.stringify(signalBundle).includes('site:northline'),
  refusals: !unknownValidation.ok &&
    unknownValidation.errors.some(error => error.code === 'unknown_module_id') &&
    !unsafeValidation.ok &&
    !builtinPropsValidation.ok &&
    builtinPropsValidation.errors.some(error => error.code === 'props_not_allowed_for_builtin')
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: 'launch-and-own/ws8-demo',
  version: 1,
  ok,
  checks,
  registry: ws8.ws8RegistrySummary(),
  fixtureCounts: counts,
  fieldnote: {
    ok: fieldnoteBundle.ok,
    mode: fieldnoteBundle.mode,
    moduleCount: fieldnoteBundle.summary.moduleCount,
    pageCount: fieldnoteBundle.summary.pageCount,
    localAssetCount: fieldnoteBundle.summary.localAssetCount,
    approvalDigest: fieldnoteBundle.summary.approvalDigest,
    specDigest: fieldnoteBundle.summary.specDigest,
    files: fieldnoteBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
  },
  signal: {
    ok: signalBundle.ok,
    mode: signalBundle.mode,
    moduleCount: signalBundle.summary.moduleCount,
    pageCount: signalBundle.summary.pageCount,
    localAssetCount: signalBundle.summary.localAssetCount,
    approvalDigest: signalBundle.summary.approvalDigest,
    specDigest: signalBundle.summary.specDigest,
    originFiles: withOrigin.files.filter(file => file.kind !== 'page').map(file => file.path),
    files: signalBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
  },
  refusals: {
    unknownModule: unknownValidation.errors.map(error => error.code),
    unsafeProps: unsafeValidation.errors.map(error => error.code),
    builtinProps: builtinPropsValidation.errors.map(error => error.code)
  }
};

if (outDir) {
  const root = resolve(outDir);
  await mkdir(root);
  const fieldnoteOut = join(root, 'fieldnote');
  const signalOut = join(root, 'signal');
  await mkdir(fieldnoteOut);
  await mkdir(signalOut);
  await writeBundle(fieldnoteOut, fieldnoteBundle.files, fieldnoteBundle.exportManifest);
  await writeBundle(signalOut, withOrigin.files, withOrigin.exportManifest);
  await writeFile(join(root, 'demo-summary.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  evidence.outputDirectory = root;
}

console.log(JSON.stringify(evidence, null, 2));
if (!ok) process.exitCode = 1;
