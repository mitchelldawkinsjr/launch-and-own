// WS10 independent review engine tests over the real repository snapshot and
// negative mutations (M2 hub #313, work thread #336).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildReviewReport,
  evaluateArchitectureReview,
  evaluateM0ContractReview
} from '../../src/ws10-independent/index.mjs';
import {
  collectRepositorySnapshot,
  proofInputsFromSnapshot
} from '../../src/ws10-independent/repository.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const snapshot = collectRepositorySnapshot();

function runReview(customSnapshot, options = {}) {
  return buildReviewReport({
    snapshot: customSnapshot,
    proofInputs: proofInputsFromSnapshot(customSnapshot),
    checkEvidence: options.checkEvidence ?? null,
    requireCheckEvidence: options.requireCheckEvidence ?? false
  });
}

function findFinding(report, sectionName, code) {
  const section = report.sections[sectionName];
  return (section.checks ?? []).some(entry => (entry.findings ?? []).some(finding => finding.code === code));
}

test('offline review passes M0 contract, architecture, licenses, manifests, assets, proof sites and markup on the real repository', () => {
  const report = runReview(snapshot);
  assert.equal(report.schema, 'launch-and-own/ws10-review-report');
  assert.equal(report.version, 2);
  assert.equal(report.ok, true, JSON.stringify(report.summary));
  assert.equal(report.sections.m0Contract.ok, true);
  assert.equal(report.sections.architecture.ok, true);
  assert.equal(report.sections.licenses.ok, true);
  assert.equal(report.sections.dependenciesAndSecurity.ok, true);
  assert.equal(report.sections.assets.ok, true);
  assert.equal(report.sections.proofSites.ok, true);
  assert.equal(report.sections.checkEvidence.status, 'not-provided');
  assert.equal(report.sections.checkEvidence.ok, true);
  assert.equal(report.summary.failedSections, 0);
  assert.equal(report.summary.failedChecks, 0);
  assert.ok(report.summary.checkCount >= 30);
  assert.equal(report.sections.licenses.checkCount, 7);
  assert.equal(report.sections.dependenciesAndSecurity.checkCount, 6);
  assert.equal(report.sections.assets.checkCount, 2);
  assert.equal(report.sections.proofSites.checkCount, 10);
  assert.equal(report.sections.licenses.ok && report.sections.licenses.checks.every(entry => entry.ok), true);
  assert.equal(report.sections.proofSites.proofs.nonprofit.ok, true);
  assert.equal(report.sections.proofSites.proofs['home-services'].ok, true);
  assert.equal(report.sections.proofSites.proofs.nonprofit.markup.errorCount, 0);
  assert.equal(report.sections.proofSites.proofs['home-services'].markup.errorCount, 0);
  assert.equal(report.sections.proofSites.proofs.nonprofit.evidenceMatched, true);
  assert.equal(report.sections.proofSites.proofs['home-services'].evidenceMatched, true);
  assert.equal(report.sections.proofSites.proofs.nonprofit.specDigest, snapshot.browserEvidence.proofs[0].specDigest);
  assert.equal(report.sections.proofSites.proofs['home-services'].approvalDigest, snapshot.browserEvidence.proofs[1].approvalDigest);
  assert.equal(report.sections.proofSites.browserEvidence.passed, 15);
  assert.equal(report.sections.proofSites.browserEvidence.failed, 0);

  const again = runReview(snapshot);
  assert.equal(JSON.stringify(again), JSON.stringify(report));
  assert.equal(evaluateM0ContractReview(snapshot).ok, true);
  assert.equal(evaluateArchitectureReview(snapshot).ok, true);
});

test('required check evidence must be attached when requested and missing evidence fails the review', () => {
  const report = runReview(snapshot, { requireCheckEvidence: true });
  assert.equal(report.ok, false);
  assert.equal(report.sections.checkEvidence.ok, false);
  assert.equal(report.sections.checkEvidence.status, 'checks-missing');
  assert.ok(report.sections.checkEvidence.errors.some(error => error.code === 'check_evidence_missing'));
  assert.ok(report.summary.failedCheckIds.includes('checkEvidence.required-check-evidence-present'));
});

test('M0 documentation and source purity mutations are refused', () => {
  const missingDoc = clone(snapshot);
  missingDoc.present['docs/contracts/WS1-READ.md'] = false;
  const missingReport = runReview(missingDoc);
  assert.equal(missingReport.sections.m0Contract.ok, false);
  assert.ok(findFinding(missingReport, 'm0Contract', 'missing_m0_doc'));

  const staleDoc = clone(snapshot);
  staleDoc.documents['docs/contracts/WS1-READ.md'] = staleDoc.documents['docs/contracts/WS1-READ.md'].split('ADR-WS1-READ-001').join('ADR-OTHER');
  const staleReport = runReview(staleDoc);
  assert.equal(staleReport.sections.m0Contract.ok, false);
  assert.ok(findFinding(staleReport, 'm0Contract', 'm0_doc_marker_missing'));

  const impureContract = clone(snapshot);
  impureContract.contractSourceFiles['src/ws2-define/evil.mjs'] = "import fs from 'node:fs';\nexport const x = 1;\n";
  const contractReport = runReview(impureContract);
  assert.equal(contractReport.sections.m0Contract.ok, false);
  assert.ok(findFinding(contractReport, 'm0Contract', 'contract_node_builtin'));

  const impurePackage = clone(snapshot);
  impurePackage.sourceFiles['packages/site-spec/src/ws5-implement/evil.mjs'] = "import fs from 'node:fs';\nexport const x = 1;\n";
  const packageReport = runReview(impurePackage);
  assert.equal(packageReport.sections.architecture.ok, false);
  assert.ok(findFinding(packageReport, 'architecture', 'core_node_builtin'));

  const secondStack = clone(snapshot);
  secondStack.sourceFiles['packages/site-spec/src/ws5-implement/evil.mjs'] = "import { x } from '../../../pipeline/provision-site.mjs';\nexport { x };\n";
  const stackReport = runReview(secondStack);
  assert.equal(stackReport.sections.architecture.ok, false);
  assert.ok(findFinding(stackReport, 'architecture', 'core_unexpected_import'));
});

test('production, workflow, config and migration boundary mutations are refused', () => {
  const production = clone(snapshot);
  production.productionFiles['onboarding/worker.mjs'] += "\nimport '../packages/site-spec/src/ws9-compose/index.mjs';\n";
  const productionReport = runReview(production);
  assert.equal(productionReport.sections.dependenciesAndSecurity.ok, false);
  assert.equal(productionReport.sections.architecture.ok, false);
  assert.ok(findFinding(productionReport, 'dependenciesAndSecurity', 'production_design_reference'));
  assert.ok(findFinding(productionReport, 'architecture', 'production_imports_design'));

  const unpinned = clone(snapshot);
  unpinned.workflow = unpinned.workflow.replace(/uses: actions\/checkout@[a-f0-9]{40}/, 'uses: actions/checkout@v4');
  const unpinnedReport = runReview(unpinned);
  assert.equal(unpinnedReport.sections.dependenciesAndSecurity.ok, false);
  assert.ok(findFinding(unpinnedReport, 'dependenciesAndSecurity', 'workflow_action_not_sha_pinned'));

  const installStep = clone(snapshot);
  installStep.workflow += '\n      - run: npm ci\n';
  assert.ok(findFinding(runReview(installStep), 'dependenciesAndSecurity', 'workflow_install_step_added'));

  const secretRef = clone(snapshot);
  secretRef.workflow += '\n# ${{ secrets.TOKEN }}\n';
  assert.ok(findFinding(runReview(secretRef), 'dependenciesAndSecurity', 'workflow_secret_reference'));

  const wranglerRoute = clone(snapshot);
  wranglerRoute.wrangler.routes.push({ pattern: 'design.example' });
  const routeReport = runReview(wranglerRoute);
  assert.equal(routeReport.sections.dependenciesAndSecurity.ok, false);
  assert.ok(findFinding(routeReport, 'dependenciesAndSecurity', 'wrangler_routes_changed'));

  const wranglerDesign = clone(snapshot);
  wranglerDesign.wrangler.vars.NOTE = 'ws9-compose';
  assert.ok(findFinding(runReview(wranglerDesign), 'dependenciesAndSecurity', 'wrangler_design_reference'));

  const matrixDesign = clone(snapshot);
  matrixDesign.releaseMatrix.surfaces['ws9-compose'] = { implementation: 'merged' };
  assert.ok(findFinding(runReview(matrixDesign), 'dependenciesAndSecurity', 'release_matrix_design_reference'));

  const migration = clone(snapshot);
  migration.migrations.push('0018_design_sites.sql');
  assert.ok(findFinding(runReview(migration), 'dependenciesAndSecurity', 'design_migration_added'));
});

test('license, dependency and vendor hash mutations are refused', () => {
  const lock = clone(snapshot);
  lock.packageLock.packages['node_modules/evil-package'] = {
    version: '1.0.0',
    dev: true,
    license: 'GPL-3.0',
    resolved: 'https://registry.npmjs.org/evil-package/-/evil-package-1.0.0.tgz',
    integrity: 'sha512-eA=='
  };
  const lockReport = runReview(lock);
  assert.equal(lockReport.sections.licenses.ok, false);
  assert.ok(findFinding(lockReport, 'licenses', 'unexpected_locked_package_set'));
  assert.ok(findFinding(lockReport, 'licenses', 'license_not_allowlisted'));

  const runtimeDep = clone(snapshot);
  runtimeDep.packageJson.dependencies = { evil: '1.0.0' };
  const runtimeReport = runReview(runtimeDep);
  assert.equal(runtimeReport.sections.licenses.ok, false);
  assert.ok(findFinding(runtimeReport, 'licenses', 'unexpected_root_dependency_field'));

  const integrity = clone(snapshot);
  integrity.packageLock.packages['node_modules/playwright'].integrity = 'md5-bad';
  assert.ok(findFinding(runReview(integrity), 'licenses', 'missing_lock_integrity'));

  const vendorHash = clone(snapshot);
  vendorHash.vendor.fileHashes['lucide.min.js'] = 'f'.repeat(64);
  const vendorReport = runReview(vendorHash);
  assert.equal(vendorReport.sections.licenses.ok, false);
  assert.ok(findFinding(vendorReport, 'licenses', 'vendor_file_hash_mismatch'));

  const vendorLicense = clone(snapshot);
  vendorLicense.vendor.license = 'Copyright (c) 2026 mncoleman\nAll rights reserved.\n';
  const licenseReport = runReview(vendorLicense);
  assert.equal(licenseReport.sections.licenses.ok, false);
  assert.ok(findFinding(licenseReport, 'licenses', 'vendor_license_missing_mit'));

  const vendorPin = clone(snapshot);
  vendorPin.vendor.libs.pins.lucide = '9.9.9';
  assert.ok(findFinding(runReview(vendorPin), 'licenses', 'vendor_pins_mismatch'));

  const skillUnpinned = clone(snapshot);
  skillUnpinned.skillsLock.skills['design-taste-frontend'].commit = 'main';
  assert.ok(findFinding(runReview(skillUnpinned), 'licenses', 'invalid_skill_commit_pin'));
});

test('proof-site, browser evidence, screenshot hash and fixture markup mutations are refused', () => {
  const staleEvidence = clone(snapshot);
  staleEvidence.browserEvidence.proofs[0].approvalDigest = 'f'.repeat(64);
  const staleReport = runReview(staleEvidence);
  assert.equal(staleReport.sections.proofSites.ok, false);
  assert.ok(findFinding(staleReport, 'proofSites', 'browser_evidence_stale_field'));

  const staleScreenshot = clone(snapshot);
  staleScreenshot.screenshots['screenshots/nonprofit/index-375.png'].sha256 = 'f'.repeat(64);
  const screenshotReport = runReview(staleScreenshot);
  assert.equal(screenshotReport.sections.proofSites.ok, false);
  assert.ok(findFinding(screenshotReport, 'proofSites', 'browser_screenshot_hash'));

  const missingScreenshot = clone(snapshot);
  delete missingScreenshot.screenshots['screenshots/home-services/contact-768.png'];
  assert.ok(findFinding(runReview(missingScreenshot), 'proofSites', 'browser_screenshot_missing'));

  const failedBrowser = clone(snapshot);
  failedBrowser.browserEvidence.results[0].passed = false;
  assert.ok(findFinding(runReview(failedBrowser), 'proofSites', 'browser_case_failed'));

  const staleProof = clone(snapshot);
  staleProof.proofFixtures.nonprofit.tagline = 'A substituted tagline that no longer matches committed evidence';
  const staleProofReport = runReview(staleProof);
  assert.equal(staleProofReport.sections.proofSites.ok, false);
  assert.ok(findFinding(staleProofReport, 'proofSites', 'browser_evidence_stale_field'));

  const fakeContact = clone(snapshot);
  fakeContact.proofFixtures.nonprofit.contactEmail = 'fake-owner@example.com';
  const fakeContactReport = runReview(fakeContact);
  assert.equal(fakeContactReport.sections.proofSites.ok, false);
  assert.ok(findFinding(fakeContactReport, 'proofSites', 'proof_fake_contact_in_spec') ||
    findFinding(fakeContactReport, 'proofSites', 'proof_contact_email_set'));

  const unsafeFixture = clone(snapshot);
  unsafeFixture.proofFixtures.nonprofit.modules[5].props.items[0].question = '<script>alert(1)</script>';
  const unsafeReport = runReview(unsafeFixture);
  assert.equal(unsafeReport.sections.proofSites.ok, false);
  assert.ok(findFinding(unsafeReport, 'proofSites', 'unsafe_markup_tag') ||
    findFinding(unsafeReport, 'proofSites', 'proof_composition_failed'));

  const assetsUnavailable = runReview((() => {
    const copy = clone(snapshot);
    copy.proofFixtures.nonprofit = null;
    return copy;
  })());
  assert.equal(assetsUnavailable.sections.assets.ok, false);
  assert.ok(findFinding(assetsUnavailable, 'assets', 'proof_sites_unavailable'));
});

test('browser review rejects repeated cases and screenshots swapped between cases', () => {
  const repeated = clone(snapshot);
  const rows = repeated.browserEvidence.results;
  rows.fill(rows[0]);
  assert.equal(runReview(repeated).ok, false);

  const swapped = clone(snapshot);
  const [first, second] = swapped.browserEvidence.results;
  for (const key of ['screenshot', 'screenshotBytes', 'screenshotSha256']) {
    [first[key], second[key]] = [second[key], first[key]];
  }
  assert.equal(runReview(swapped).ok, false);
});
