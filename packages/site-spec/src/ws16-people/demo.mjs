#!/usr/bin/env node
// WS16 runnable demo adapter (Node-only, M3 hub #313, work thread #360).
// Validates the WS16 module and site fixtures, composes both fixture sites,
// optionally writes static output to a new --out directory, and prints
// deterministic JSON evidence. Offline; no provider calls or callbacks.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ws16 from './index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/test/ws16-people/fixtures');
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
    throw new Error('Usage: node packages/site-spec/src/ws16-people/demo.mjs [--out <new-dir>]');
  }
  return argv[1];
}

const outDir = parseOut(process.argv.slice(2));
const fieldnote = await readJson('site-spec-ws16.fieldnote.json');
const signal = await readJson('site-spec-ws16.signal.json');
const moduleFixtures = await readJson('module-fixtures.json');

const fixtureValidation = ws16.validateWs16ModuleFixtures(moduleFixtures);
const counts = ws16.fixtureCaseCounts(moduleFixtures);
const fieldnoteValidation = ws16.validateWs16Spec(fieldnote, { scopeKey: 'site:alder-rye' });
const signalValidation = ws16.validateWs16Spec(signal, { scopeKey: 'site:northline' });
const fieldnoteBundle = ws16.composeWs16Site(fieldnote, { scopeKey: 'site:alder-rye' });
const fieldnoteAgain = ws16.composeWs16Site(fieldnote, { scopeKey: 'site:alder-rye' });
const signalBundle = ws16.composeWs16Site(signal, { scopeKey: 'site:northline' });
const withOrigin = ws16.composeWs16Site(signal, {
  scopeKey: 'site:northline',
  origin: 'https://northline.example'
});

const fieldnoteHtml = fieldnoteBundle.renderResult.pages.map(page => page.html).join('\n');
const signalHtml = signalBundle.renderResult.pages.map(page => page.html).join('\n');

function mutateSpec(spec, mutate) {
  const copy = clone(spec);
  mutate(copy);
  return copy;
}

const unknownModule = mutateSpec(fieldnote, spec => {
  spec.modules.push({ id: 'carousel.auto' });
});
const unsafeProps = mutateSpec(fieldnote, spec => {
  const index = spec.modules.findIndex(entry => entry.id === 'team.people-grid');
  spec.modules[index].props.items[0].name = '<script>alert(1)</script>';
});
const externalHref = mutateSpec(fieldnote, spec => {
  const index = spec.modules.findIndex(entry => entry.id === 'blog.article-grid');
  spec.modules[index].props.items[0].href = '//example.com/outside';
});
const missingAlt = mutateSpec(fieldnote, spec => {
  const index = spec.modules.findIndex(entry => entry.id === 'team.people-grid');
  delete spec.modules[index].props.items[0].alt;
});
const tooManyPeople = mutateSpec(fieldnote, spec => {
  const index = spec.modules.findIndex(entry => entry.id === 'team.people-grid');
  const base = spec.modules[index].props.items[0];
  spec.modules[index].props.items = Array.from({ length: 9 }, (_, item) => ({
    ...base,
    name: 'Fixture Person ' + (item + 1)
  }));
});

const unknownValidation = ws16.validateWs16Spec(unknownModule, { scopeKey: 'site:alder-rye' });
const unsafeValidation = ws16.validateWs16Spec(unsafeProps, { scopeKey: 'site:alder-rye' });
const externalValidation = ws16.validateWs16Spec(externalHref, { scopeKey: 'site:alder-rye' });
const missingAltValidation = ws16.validateWs16Spec(missingAlt, { scopeKey: 'site:alder-rye' });
const tooManyValidation = ws16.validateWs16Spec(tooManyPeople, { scopeKey: 'site:alder-rye' });

const checks = {
  moduleFixturesValid: fixtureValidation.ok &&
    ws16.WS16_MODULE_IDS.every(id => (counts[id] ?? 0) >= 1),
  fieldnoteValid: fieldnoteValidation.ok,
  signalValid: signalValidation.ok,
  fieldnoteComposed: fieldnoteBundle.ok &&
    fieldnoteBundle.renderResult.pages.length === 4 &&
    fieldnoteBundle.localAssets.count === 6,
  signalComposed: signalBundle.ok &&
    signalBundle.renderResult.pages.length === 4 &&
    signalBundle.localAssets.count === 4,
  deterministic: JSON.stringify(fieldnoteBundle) === JSON.stringify(fieldnoteAgain),
  originSeo: withOrigin.seo.origin === 'https://northline.example' &&
    withOrigin.files.some(file => file.localPath === 'sitemap.xml') &&
    withOrigin.files.some(file => file.localPath === 'robots.txt'),
  mediaAttribution: fieldnoteBundle.ws16.mediaRecords.some(record =>
    record.attribution === 'Fixture Studio portrait frame' && record.rights === 'owned') &&
    fieldnoteBundle.ws16.mediaRecords.some(record => record.rights === 'permission-granted') &&
    signalBundle.ws16.mediaRecords.some(record => record.rights === 'licensed'),
  scopedStyles: fieldnoteBundle.ws16.styleContract.styledVariants.length === 5 &&
    fieldnoteHtml.includes('@media (min-width: 1440px)') &&
    fieldnoteHtml.includes('@media (min-width: 720px)') &&
    fieldnoteHtml.includes('@media (max-width: 640px)') &&
    fieldnoteHtml.includes('@media (prefers-reduced-motion: reduce)'),
  accessibleMarkup: fieldnoteHtml.includes('aria-label="Breadcrumb"') &&
    fieldnoteHtml.includes('aria-current="page"') &&
    fieldnoteHtml.includes('role="region" aria-label="Warm illustrated portrait panel for fixture baker Mara Ellison"') &&
    fieldnoteHtml.includes('href="/about/"') &&
    fieldnoteHtml.includes('>Read the fixture morning note</a>') &&
    fieldnoteHtml.includes('>Fixture list entry two</h3>') &&
    signalHtml.includes('aria-current="page"') &&
    !fieldnoteHtml.includes('<img') &&
    !fieldnoteHtml.includes('<script'),
  noScopeKeyLeak: !JSON.stringify(fieldnoteBundle).includes('site:alder-rye') &&
    !JSON.stringify(signalBundle).includes('site:northline'),
  refusals: !unknownValidation.ok &&
    unknownValidation.errors.some(error => error.code === 'unknown_module_id') &&
    !unsafeValidation.ok &&
    !externalValidation.ok &&
    !missingAltValidation.ok &&
    !tooManyValidation.ok
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: 'launch-and-own/ws16-demo',
  version: 1,
  ok,
  checks,
  registry: ws16.ws16RegistrySummary(),
  fixtureCounts: counts,
  fieldnote: {
    ok: fieldnoteBundle.ok,
    mode: fieldnoteBundle.mode,
    moduleCount: fieldnoteBundle.summary.moduleCount,
    pageCount: fieldnoteBundle.summary.pageCount,
    localAssetCount: fieldnoteBundle.summary.localAssetCount,
    mediaRecordCount: fieldnoteBundle.ws16.mediaRecords.length,
    styledVariants: fieldnoteBundle.ws16.styleContract.styledVariants,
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
    mediaRecordCount: signalBundle.ws16.mediaRecords.length,
    styledVariants: signalBundle.ws16.styleContract.styledVariants,
    approvalDigest: signalBundle.summary.approvalDigest,
    specDigest: signalBundle.summary.specDigest,
    originFiles: withOrigin.files.filter(file => file.kind !== 'page').map(file => file.path),
    files: signalBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
  },
  refusals: {
    unknownModule: unknownValidation.errors.map(error => error.code),
    unsafeProps: unsafeValidation.errors.map(error => error.code),
    externalHref: externalValidation.errors.map(error => error.code),
    missingAlt: missingAltValidation.errors.map(error => error.code),
    tooManyPeople: tooManyValidation.errors.map(error => error.code)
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
