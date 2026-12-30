#!/usr/bin/env node
// WS10 runnable independent review demo (Node-only, M2 hub #313, work thread
// #336). Runs the offline M0/architecture/license/manifest/proof-site/markup
// review and prints structured JSON evidence. Required repository checks are
// listed and must be run explicitly with `cli.mjs checks` or `cli.mjs proof`.
// Never records owner acceptance itself.

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  WS10_DEMO_SCHEMA,
  WS10_DEMO_VERSION,
  WS10_OWNER_ACCEPTANCE_CONTRACT,
  WS10_REQUIRED_CHECK_COMMANDS,
  buildReviewReport,
  buildWs10Catalog
} from './index.mjs';
import {
  collectRepositorySnapshot,
  proofInputsFromSnapshot
} from './repository.mjs';

function parseOut(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return null;
  if (argv.length !== 2 || argv[0] !== '--out' || argv[1].length === 0) {
    throw new Error('Usage: node packages/site-spec/src/ws10-independent/demo.mjs [--out <new-dir>]');
  }
  return resolve(argv[1]);
}

const outDir = parseOut(process.argv.slice(2));
const snapshot = collectRepositorySnapshot();
const report = buildReviewReport({
  snapshot,
  proofInputs: proofInputsFromSnapshot(snapshot),
  checkEvidence: null,
  requireCheckEvidence: false
});
const catalog = buildWs10Catalog();

const proofSites = report.sections.proofSites;
const proofs = Object.fromEntries(Object.entries(proofSites.proofs).map(([id, proof]) => [id, {
  ok: proof.ok,
  mode: proof.mode,
  preset: proof.preset,
  colorMode: proof.colorMode,
  density: proof.density,
  pageCount: proof.pageCount,
  fileCount: proof.fileCount,
  specDigest: proof.specDigest,
  approvalDigest: proof.approvalDigest,
  markupErrorCount: proof.markup.errorCount,
  browserEvidenceMatched: proof.evidenceMatched
}]));

const checks = {
  staticReviewOk: report.ok,
  m0ContractOk: report.sections.m0Contract.ok,
  architectureOk: report.sections.architecture.ok,
  licensesOk: report.sections.licenses.ok,
  dependenciesAndSecurityOk: report.sections.dependenciesAndSecurity.ok,
  assetsOk: report.sections.assets.ok,
  proofSitesOk: proofSites.ok,
  moduleExamplesComplete: proofSites.checks.some(entry => entry.id === 'module-examples-complete' && entry.ok),
  fixtureMarkupSafe: proofSites.checks.some(entry => entry.id === 'fixture-markup-safety' && entry.ok),
  browserEvidenceVerified: proofSites.checks.some(entry => entry.id === 'browser-evidence-committed' && entry.ok),
  proofsDistinctAndUnfabricated: proofSites.checks.some(entry => entry.id === 'proof-distinction-and-no-fabrication' && entry.ok),
  noUnsafeMarkup: Object.values(proofSites.proofs).every(proof => proof.markup.errorCount === 0),
  requiredCheckEvidenceNotFaked: report.sections.checkEvidence.status === 'not-provided',
  ownerAcceptanceNotAutomated: catalog.contract.boundaries.canSelfApprove === false
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: WS10_DEMO_SCHEMA,
  version: WS10_DEMO_VERSION,
  ok,
  commit: snapshot.commit,
  checks,
  summary: report.summary,
  sections: Object.fromEntries(Object.entries(report.sections).map(([name, section]) => [name, {
    ok: section.ok,
    checkCount: section.checkCount ?? section.checks?.length ?? 0,
    failed: section.failed ?? 0,
    status: section.status ?? null
  }])),
  proofs,
  licenses: {
    dependencyCount: Object.keys(snapshot.packageLock?.packages ?? {}).length - 1,
    devDependencies: Object.keys(snapshot.packageJson?.devDependencies ?? {}),
    vendorPins: Object.keys(snapshot.vendor?.libs?.pins ?? {}),
    vendorFileCount: Object.keys(snapshot.vendor?.fileHashes ?? {}).length,
    skills: Object.keys(snapshot.skillsLock?.skills ?? {})
  },
  requiredChecks: WS10_REQUIRED_CHECK_COMMANDS.map(entry => ({
    id: entry.id,
    command: entry.command,
    kind: entry.kind,
    required: entry.required
  })),
  ownerAcceptance: {
    required: true,
    status: 'pending-owner-acceptance',
    fields: WS10_OWNER_ACCEPTANCE_CONTRACT.requiredRecordFields,
    note: 'Run cli.mjs proof after checks, then have the repository owner record acceptance for that exact commit and proof digest.'
  }
};

if (outDir) {
  await mkdir(outDir);
  await writeFile(join(outDir, 'review-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  await writeFile(join(outDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  await writeFile(join(outDir, 'demo-summary.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  evidence.outputDirectory = outDir;
}

console.log(JSON.stringify(evidence, null, 2));
if (!ok) process.exitCode = 1;
