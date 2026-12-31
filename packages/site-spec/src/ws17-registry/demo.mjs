// WS17 offline runnable demo (Node-only adapter, M3 hub #313, work thread #361).
// Validates the 70-case both-preset fixture set, renders every variant alone
// through the reconciled registry and prints deterministic evidence.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS17_DEMO_SCHEMA,
  WS17_DEMO_VERSION,
  WS17_EXPORT_NOTICE,
  buildWs17Catalog,
  buildWs17ReconciliationReport,
  formatWs17Errors,
  renderIsolatedModule,
  validateWs17ModuleFixtures
} from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures', 'module-fixtures.ws17.json');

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

async function writeDemoOutput(out, report, catalog) {
  const root = resolve(out);
  await mkdir(root);
  await writeFile(join(root, 'reconciliation-report.json'), JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  await writeFile(join(root, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return root;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node packages/site-spec/src/ws17-registry/demo.mjs [--out <new-dir>]');
    console.log(WS17_EXPORT_NOTICE);
    return 0;
  }
  const fixtureSet = JSON.parse(await readFile(FIXTURES, 'utf8'));
  const fixtureValidation = validateWs17ModuleFixtures(fixtureSet);
  const catalog = buildWs17Catalog();
  const report = buildWs17ReconciliationReport(fixtureSet);

  console.log(WS17_DEMO_SCHEMA + ' v' + WS17_DEMO_VERSION);
  console.log('notice: ' + WS17_EXPORT_NOTICE);
  console.log(
    'registry: ' + report.summary.variantCount + ' variants / ' + report.summary.familyCount +
    ' families (' + report.summary.foundationCount + ' foundation + ' + report.summary.newVariantCount + ' new)'
  );
  console.log(
    'registryDigest: ' + report.summary.registryDigest + '\n' +
    'catalogDigest: ' + report.summary.catalogDigest + '\n' +
    'fixtures: ' + report.summary.fixtureCaseCount + ' cases valid=' + fixtureValidation.ok + '\n' +
    'sections: ' + Object.entries(report.sections).map(([name, value]) => name + '=' + (value.ok ? 'ok' : 'failed')).join(' ')
  );
  if (fixtureValidation.ok) {
    for (const fixtureCase of fixtureValidation.cases) {
      const result = renderIsolatedModule(fixtureCase);
      const checkOk = Object.values(result.checks).every(Boolean);
      console.log([
        result.preset.padEnd(9),
        result.moduleId.padEnd(38),
        'html=' + String(result.counts.htmlBytes).padStart(5),
        'css=' + String(result.counts.cssBytes).padStart(5),
        'instance=' + result.instanceId,
        'checks=' + (checkOk ? 'ok' : 'failed')
      ].join(' '));
      if (!checkOk) {
        console.error('checks failed for ' + fixtureCase.id + ': ' +
          Object.entries(result.checks).filter(([, ok]) => !ok).map(([key]) => key).join(', '));
      }
    }
  }
  console.log('report: ok=' + report.ok + ' errors=' + report.errors.length + ' digest=' + report.digest);
  if (!report.ok) {
    console.error(formatWs17Errors(report.errors));
  }
  if (args.out) {
    const root = await writeDemoOutput(args.out, report, catalog);
    console.log('wrote: ' + join(root, 'reconciliation-report.json') + ', ' + join(root, 'catalog.json'));
  }
  return report.ok && fixtureValidation.ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'WS17 demo failed');
  process.exitCode = 1;
}
