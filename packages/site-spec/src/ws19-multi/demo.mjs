// WS19 offline runnable demo (Node-only adapter, M4 hub #313).
// Validates and composes the bundled multi-page and one-page fixtures, checks
// deterministic exact preview output and prints deterministic JSON evidence.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS19_DEMO_SCHEMA,
  WS19_DEMO_VERSION,
  WS19_EXPORT_NOTICE,
  composeWs19Site,
  validateWs19Spec,
  verifyWs19ExactPreview
} from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = Object.freeze({
  multi: join(HERE, 'fixtures', 'multi-page-fieldnote.json'),
  single: join(HERE, 'fixtures', 'single-page-signal.json')
});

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

async function writeBundle(root, bundle) {
  for (const file of bundle.files) {
    if (file.localPath.startsWith('/') || file.localPath.includes('..') || file.localPath.includes('\\')) {
      throw new Error('Refusing unsafe demo output path');
    }
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Refusing output outside demo directory');
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

function summarize(mode, spec, scopeKey, origin) {
  const validation = validateWs19Spec(spec);
  if (!validation.ok) {
    return { mode, ok: false, errors: validation.errors };
  }
  const first = composeWs19Site(spec, { scopeKey, origin });
  const second = composeWs19Site(spec, { scopeKey, origin });
  const deterministic = first.preview.digest === second.preview.digest &&
    first.files.every((file, index) => file.sha256 === second.files[index].sha256);
  const previewCheck = verifyWs19ExactPreview(first.preview, first);
  return {
    mode,
    ok: deterministic && previewCheck.ok,
    layout: first.mode,
    routeCount: first.routes.length,
    collectionRouteCount: first.summary.collectionRouteCount,
    pageCount: first.summary.pageCount,
    sectionCount: first.summary.authoredSectionCount,
    repeatedModulesOnPage: first.summary.repeatedModulesOnPage,
    repeatedModulesAcrossPages: first.summary.repeatedModulesAcrossPages,
    breadcrumbCount: Object.values(first.breadcrumbs).filter(trail => trail.length > 0).length,
    anchorCount: Object.values(first.anchors).reduce((sum, list) => sum + list.length, 0),
    origin: first.seo.origin,
    approvalDigest: first.summary.approvalDigest,
    previewDigest: first.summary.previewDigest,
    deterministic,
    exactPreview: previewCheck.ok
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node packages/site-spec/src/ws19-multi/demo.mjs [--out <new-dir>]');
    console.log(WS19_EXPORT_NOTICE);
    return 0;
  }
  const multiSpec = JSON.parse(await readFile(FIXTURES.multi, 'utf8'));
  const singleSpec = JSON.parse(await readFile(FIXTURES.single, 'utf8'));
  const multi = summarize('multi-page', multiSpec, 'site:ws19-demo-multi', 'https://cedar-lane.example');
  const single = summarize('single-page', singleSpec, 'site:ws19-demo-single', 'https://northline-works.example');
  const ok = multi.ok && single.ok;

  console.log(WS19_DEMO_SCHEMA + ' v' + WS19_DEMO_VERSION);
  console.log('notice: ' + WS19_EXPORT_NOTICE);
  console.log(JSON.stringify({ multiPage: multi, singlePage: single, ok }, null, 2));

  if (args.out) {
    const root = resolve(args.out);
    await mkdir(root);
    const multiBundle = composeWs19Site(multiSpec, {
      scopeKey: 'site:ws19-demo-multi',
      origin: 'https://cedar-lane.example'
    });
    const singleBundle = composeWs19Site(singleSpec, {
      scopeKey: 'site:ws19-demo-single',
      origin: 'https://northline-works.example'
    });
    await mkdir(join(root, 'multi-page'));
    await mkdir(join(root, 'single-page'));
    await writeBundle(join(root, 'multi-page'), multiBundle);
    await writeBundle(join(root, 'single-page'), singleBundle);
    await writeFile(
      join(root, 'export-manifest.json'),
      JSON.stringify({ multiPage: multiBundle.exportManifest, singlePage: singleBundle.exportManifest }, null, 2) + '\n',
      { encoding: 'utf8', flag: 'wx' }
    );
    console.log('wrote: ' + join(root, 'multi-page') + ', ' + join(root, 'single-page') + ', ' + join(root, 'export-manifest.json'));
  }
  return ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'WS19 demo failed');
  process.exitCode = 1;
}
