#!/usr/bin/env node
// WS11 runnable confirmation demo (Node-only, hub #313).
// Confirms the live M2 baseline and conventions, builds the 35-variant /
// 18-family catalog matrix and scoped plan, and prints structured JSON
// evidence. Never records owner approval itself.

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  WS11_APPEARANCE_DIRECTION,
  WS11_DEMO_SCHEMA,
  WS11_DEMO_VERSION,
  WS11_OWNER_APPROVAL_CONTRACT,
  WS11_PLAN_STATUS,
  buildM2BaselineReport,
  buildOwnerApprovalRequirements,
  buildScopedPlan,
  buildWs11Catalog,
  collectM2ConventionObservations,
  computeBaselineDigest,
  confirmM2Conventions
} from './index.mjs';
import {
  collectRepositoryEvidence
} from './repository.mjs';

function parseOut(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return null;
  if (argv.length !== 2 || argv[0] !== '--out' || argv[1].length === 0) {
    throw new Error('Usage: node packages/site-spec/src/ws11-confirm/demo.mjs [--out <new-dir>]');
  }
  return resolve(argv[1]);
}

const outDir = parseOut(process.argv.slice(2));
const repository = collectRepositoryEvidence();
const baseline = buildM2BaselineReport();
const conventions = confirmM2Conventions(collectM2ConventionObservations(), repository);
const catalog = buildWs11Catalog({ repositoryEvidence: repository });
const plan = baseline.ok && conventions.ok
  ? buildScopedPlan({ baselineReport: baseline, conventionsReport: conventions, repositoryEvidence: repository })
  : null;
const approvalRequirements = plan ? buildOwnerApprovalRequirements(plan) : null;

const checks = {
  repositoryEvidenceOk: repository.ok,
  baselineConfirmed: baseline.ok,
  allFoundationVariantsConfirmed: baseline.foundationVariants.length === 10,
  conventionsConfirmed: conventions.ok,
  registryConventionsOk: conventions.sections.registry.ok,
  schemaConventionsOk: conventions.sections.schema.ok,
  assetConventionsOk: conventions.sections.assets.ok,
  testConventionsOk: conventions.sections.tests.ok && conventions.sections.repository.ok,
  catalogMatrixValid: catalog.catalogMatrix.validation.ok,
  catalogHas35Variants: catalog.catalogMatrix.totalVariants === 35,
  catalogHas18Families: catalog.catalogMatrix.totalFamilies === 18,
  catalogHas10AcceptedAnd25Planned:
    catalog.catalogMatrix.acceptedCount === 10 && catalog.catalogMatrix.plannedCount === 25,
  streamsAssignedWs12ToWs17: catalog.pathAssignments.validation.ok && catalog.streams.length === 6,
  appearanceDirectionCovers18Families: Object.keys(WS11_APPEARANCE_DIRECTION.familyDirections).length === 18,
  planBuilt: Boolean(plan),
  planPendingOwnerApproval: plan?.status === WS11_PLAN_STATUS,
  planCannotSelfApprove: plan?.canSelfApprove === false,
  ownerApprovalNotAutomated: approvalRequirements?.status === 'blocked-pending-m2-acceptance' &&
    WS11_OWNER_APPROVAL_CONTRACT.ownerGate.includes('never creates an approval')
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: WS11_DEMO_SCHEMA,
  version: WS11_DEMO_VERSION,
  ok,
  checks,
  repository: {
    ok: repository.ok,
    summary: repository.summary
  },
  baseline: {
    ok: baseline.ok,
    status: baseline.status,
    digest: computeBaselineDigest(baseline),
    summary: baseline.summary,
    acceptedVersions: baseline.acceptedVersions,
    foundationVariantIds: baseline.foundationVariants.map(entry => entry.id)
  },
  conventions: {
    ok: conventions.ok,
    status: conventions.status,
    summary: conventions.summary,
    sections: Object.fromEntries(Object.entries(conventions.sections).map(([name, section]) => [name, {
      ok: section.ok,
      status: section.status,
      checkCount: section.checkCount,
      failed: section.failed
    }]))
  },
  catalog: {
    totalVariants: catalog.catalogMatrix.totalVariants,
    totalFamilies: catalog.catalogMatrix.totalFamilies,
    acceptedCount: catalog.catalogMatrix.acceptedCount,
    plannedCount: catalog.catalogMatrix.plannedCount,
    streamCounts: catalog.catalogMatrix.streamCounts,
    families: catalog.catalogMatrix.families.map(family => ({
      family: family.family,
      total: family.total,
      accepted: family.accepted,
      planned: family.planned
    })),
    streams: catalog.streams.map(stream => ({
      id: stream.id,
      name: stream.name,
      slug: stream.slug,
      variantCount: stream.variantCount,
      sourceGlob: stream.sourceGlob,
      testGlob: stream.testGlob,
      dependsOn: stream.dependsOn
    }))
  },
  appearanceDirection: {
    status: WS11_APPEARANCE_DIRECTION.status,
    presets: Object.keys(WS11_APPEARANCE_DIRECTION.presetDirections),
    familyDirectionCount: Object.keys(WS11_APPEARANCE_DIRECTION.familyDirections).length
  },
  plan: plan
    ? {
      status: plan.status,
      scope: plan.scope,
      planDigest: plan.planDigest,
      canSelfApprove: plan.canSelfApprove,
      streamCount: plan.streams.length,
      plannedVariantCount: plan.catalog.plannedCount
    }
    : null,
  ownerApproval: {
    required: true,
    status: approvalRequirements?.status ?? 'plan-invalid',
    schema: WS11_OWNER_APPROVAL_CONTRACT.schema,
    version: WS11_OWNER_APPROVAL_CONTRACT.version,
    scope: WS11_OWNER_APPROVAL_CONTRACT.scope,
    fields: WS11_OWNER_APPROVAL_CONTRACT.requiredRecordFields,
    decisions: WS11_OWNER_APPROVAL_CONTRACT.decisions,
    note: 'Run cli.mjs plan, then have the repository owner record approval for the exact planDigest.'
  }
};

if (outDir) {
  await mkdir(outDir);
  await writeFile(join(outDir, 'baseline-report.json'), JSON.stringify(baseline, null, 2) + '\n', 'utf8');
  await writeFile(join(outDir, 'conventions-report.json'), JSON.stringify(conventions, null, 2) + '\n', 'utf8');
  await writeFile(join(outDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  if (plan) await writeFile(join(outDir, 'plan.json'), JSON.stringify(plan, null, 2) + '\n', 'utf8');
  await writeFile(join(outDir, 'demo-summary.json'), JSON.stringify({ ...evidence, outputDirectory: outDir }, null, 2) + '\n', 'utf8');
  evidence.outputDirectory = outDir;
}

console.log(JSON.stringify(evidence, null, 2));
if (!ok) process.exitCode = 1;
