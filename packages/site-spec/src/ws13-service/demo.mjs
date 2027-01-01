#!/usr/bin/env node
// WS13 runnable demo adapter (Node-only, M3 hub #313, work thread #357).
// Validates the WS13 module and site fixtures, composes both fixture sites,
// optionally writes static output to a new --out directory, and prints
// deterministic JSON evidence. Offline; no provider calls or callbacks.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ws13 from './index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/test/ws13-service/fixtures');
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
    throw new Error('Usage: node packages/site-spec/src/ws13-service/demo.mjs [--out <new-dir>]');
  }
  return argv[1];
}

const outDir = parseOut(process.argv.slice(2));
const fieldnote = await readJson('site-spec-ws13.fieldnote.json');
const signal = await readJson('site-spec-ws13.signal.json');
const moduleFixtures = await readJson('module-fixtures.json');

const fixtureValidation = ws13.validateWs13ModuleFixtures(moduleFixtures);
const counts = ws13.fixtureCaseCounts(moduleFixtures);
const fieldnoteValidation = ws13.validateWs13Spec(fieldnote, { scopeKey: 'site:alder-rye' });
const signalValidation = ws13.validateWs13Spec(signal, { scopeKey: 'site:northline' });
const fieldnoteBundle = ws13.composeWs13Site(fieldnote, { scopeKey: 'site:alder-rye' });
const fieldnoteAgain = ws13.composeWs13Site(fieldnote, { scopeKey: 'site:alder-rye' });
const signalBundle = ws13.composeWs13Site(signal, { scopeKey: 'site:northline' });
const withOrigin = ws13.composeWs13Site(signal, {
  scopeKey: 'site:northline',
  origin: 'https://northline.example'
});

const fieldnoteHtml = fieldnoteBundle.renderResult.pages[0].html;
const signalHtml = signalBundle.renderResult.pages.map(page => page.html).join('\n');

const unknownModule = clone(fieldnote);
unknownModule.modules.splice(2, 0, { id: 'carousel.auto' });
const unknownValidation = ws13.validateWs13Spec(unknownModule, { scopeKey: 'site:alder-rye' });

const unsafeProps = clone(fieldnote);
unsafeProps.modules[4].props.items[0].title = '<script>alert(1)</script>';
const unsafeValidation = ws13.validateWs13Spec(unsafeProps, { scopeKey: 'site:alder-rye' });

const specBoundProps = clone(fieldnote);
specBoundProps.modules[2].props = { name: 'Not allowed' };
const specBoundPropsValidation = ws13.validateWs13Spec(specBoundProps, { scopeKey: 'site:alder-rye' });

const missingServices = clone(fieldnote);
missingServices.services = [];
const missingServicesValidation = ws13.validateWs13Spec(missingServices, { scopeKey: 'site:alder-rye' });

const checks = {
  moduleFixturesValid: fixtureValidation.ok &&
    Object.keys(counts).length === 5 &&
    ws13.WS13_MODULE_IDS.every(id => (counts[id] ?? 0) >= 2),
  fieldnoteValid: fieldnoteValidation.ok,
  signalValid: signalValidation.ok,
  fieldnoteComposed: fieldnoteBundle.ok &&
    fieldnoteBundle.renderResult.pages.length === 1 &&
    fieldnoteBundle.localAssets.count === 0,
  signalComposed: signalBundle.ok &&
    signalBundle.renderResult.pages.length === 4 &&
    signalBundle.localAssets.count === 2,
  deterministic: JSON.stringify(fieldnoteBundle) === JSON.stringify(fieldnoteAgain),
  originSeo: withOrigin.seo.origin === 'https://northline.example' &&
    withOrigin.files.some(file => file.localPath === 'sitemap.xml') &&
    withOrigin.files.some(file => file.localPath === 'robots.txt'),
  accessibleMarkup: fieldnoteHtml.includes('lo-about lo-content lo-section') &&
    fieldnoteHtml.includes('lo-services lo-services-grid lo-content lo-section') &&
    fieldnoteHtml.includes('lo-facts') &&
    !/<div class="lo-panel" role="region"/.test(fieldnoteHtml) &&
    !fieldnoteHtml.includes('Service visual') &&
    fieldnoteHtml.includes('Morning pastries') &&
    signalHtml.includes('lo-services lo-services-stack lo-content lo-section') &&
    signalHtml.includes('aria-current="page"') &&
    signalHtml.includes('role="region" aria-label="Measured shop fixture diagram in mineral tones"') &&
    !fieldnoteHtml.includes('<img') &&
    !fieldnoteHtml.includes('<script'),
  scopedStyles: fieldnoteHtml.includes('.lo-about.lo-content') &&
    fieldnoteHtml.includes('.lo-services.lo-services-grid.lo-content') &&
    fieldnoteHtml.includes('.lo-services.lo-services-stack.lo-content') &&
    fieldnoteHtml.includes('.lo-facts .lo-grid') &&
    fieldnoteHtml.includes('.lo-facts .lo-columns') &&
    fieldnoteHtml.includes('prefers-reduced-motion: reduce') &&
    fieldnoteHtml.includes('data-lo-scope="lo-'),
  noScopeKeyLeak: !JSON.stringify(fieldnoteBundle).includes('site:alder-rye') &&
    !JSON.stringify(signalBundle).includes('site:northline'),
  refusals: !unknownValidation.ok &&
    unknownValidation.errors.some(error => error.code === 'unknown_module_id') &&
    !unsafeValidation.ok &&
    !specBoundPropsValidation.ok &&
    specBoundPropsValidation.errors.some(error => error.code === 'props_not_allowed_for_spec_bound') &&
    !missingServicesValidation.ok
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: ws13.WS13_DEMO_SCHEMA,
  version: ws13.WS13_DEMO_VERSION,
  ok,
  checks,
  registry: ws13.ws13RegistrySummary(),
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
    specBoundProps: specBoundPropsValidation.errors.map(error => error.code),
    missingServices: missingServicesValidation.errors.map(error => error.code)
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
