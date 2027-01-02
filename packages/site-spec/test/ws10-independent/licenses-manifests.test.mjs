// WS10 direct source-license, dependency/security and asset manifest tests
// (M2 hub #313, work thread #336).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { admitAssets, ASSET_RIGHTS_CONTRACT } from '../../../../src/ws3-define/index.mjs';
import { ASSET_RULES } from '../../../../src/ws2-define/index.mjs';
import {
  evaluateArchitectureReview,
  evaluateAssetManifestReview,
  evaluateDependencySecurityReview,
  evaluateLicenseReview,
  evaluateM0ContractReview,
  evaluateProofSites
} from '../../src/ws10-independent/index.mjs';
import {
  collectRepositorySnapshot,
  proofInputsFromSnapshot
} from '../../src/ws10-independent/repository.mjs';

const snapshot = collectRepositorySnapshot();

test('source license review verifies root deps, lockfile licenses, vendor LICENSE, LIBS hashes and skills lock', () => {
  assert.equal(snapshot.packageJson.devDependencies['@playwright/test'], '^1.65.1');
  assert.equal(snapshot.skillsLock.skills['design-taste-frontend'].source, 'Leonxlnx/taste-skill');
  assert.match(snapshot.vendor.pinnedSha, /^[a-f0-9]{40}$/);
  assert.equal(snapshot.vendor.siteEditorSourcePinnedSha, snapshot.vendor.pinnedSha);
  assert.equal(Object.keys(snapshot.vendor.fileHashes).length, 13);
  assert.equal(Object.keys(snapshot.vendor.libs.pins).length, 10);
  assert.equal(snapshot.vendor.libs.files['lucide.min.js'], snapshot.vendor.fileHashes['lucide.min.js']);
  assert.equal(snapshot.vendor.notices.lucideIsc, true);
  assert.equal(snapshot.vendor.notices.bundledSafeBufferMit, true);
  assert.equal(snapshot.vendor.notices.bundledBsd3Notice, true);

  const review = evaluateLicenseReview(snapshot);
  assert.equal(review.ok, true, JSON.stringify(review.checks.filter(entry => !entry.ok)));
  assert.equal(review.checkCount, 7);
  assert.deepEqual(review.checks.map(entry => entry.id), [
    'root-package-metadata',
    'lockfile-license-allowlist',
    'package-manifests-zero-dependency',
    'vendor-license',
    'vendor-pins-and-hashes',
    'skills-lock-pins',
    'license-secret-scan'
  ]);

  const locked = Object.values(snapshot.packageLock.packages).slice(1);
  assert.equal(locked.length, 5);
  for (const entry of locked) {
    assert.equal(entry.dev, true);
    assert.ok(['Apache-2.0', 'MPL-2.0'].includes(entry.license));
    assert.match(entry.integrity, /^sha512-/);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
  }
});

test('dependency, security, architecture and M0 reviews pass on the real snapshot and expose all area ids', () => {
  const dependency = evaluateDependencySecurityReview(snapshot);
  assert.equal(dependency.ok, true, JSON.stringify(dependency.checks.filter(entry => !entry.ok)));
  assert.equal(dependency.checkCount, 6);
  assert.ok(dependency.checks.some(entry => entry.id === 'workflow-security-pins' && entry.ok));
  assert.ok(dependency.checks.some(entry => entry.id === 'production-files-isolated' && entry.ok));
  assert.ok(dependency.checks.some(entry => entry.id === 'config-and-release-matrix-isolated' && entry.ok));
  assert.ok(dependency.checks.some(entry => entry.id === 'export-manifest-boundary' && entry.ok));

  const architecture = evaluateArchitectureReview(snapshot);
  assert.equal(architecture.ok, true, JSON.stringify(architecture.checks.filter(entry => !entry.ok)));
  assert.equal(architecture.checkCount, 3);

  const m0 = evaluateM0ContractReview(snapshot);
  assert.equal(m0.ok, true, JSON.stringify(m0.checks.filter(entry => !entry.ok)));
  assert.equal(m0.checkCount, 3);

  const workflow = snapshot.workflow;
  const uses = [...workflow.matchAll(/^\s*(?:-\s+)?uses:\s*([^\s#]+)/gm)].map(match => match[1]);
  assert.equal(uses.length, 4);
  for (const use of uses) assert.match(use, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[a-f0-9]{40}$/);
  assert.equal(workflow.includes('pull_request_target'), false);
});

test('asset manifest review proves generated assets stay disabled and proof assets are CSS-only local records', () => {
  assert.equal(ASSET_RULES.enabled, false);
  assert.equal(ASSET_RULES.status, 'disabled-pending-asset-contract');
  assert.equal(ASSET_RIGHTS_CONTRACT.pipeline.enabled, false);
  const refused = admitAssets([]);
  assert.equal(refused.ok, false);
  assert.deepEqual([...refused.admitted], []);
  assert.ok(refused.errors.some(error => error.code === 'assets_disabled'));

  const proofSites = evaluateProofSites({
    ...proofInputsFromSnapshot(snapshot),
    browserEvidence: snapshot.browserEvidence,
    screenshots: snapshot.screenshots
  });
  assert.equal(proofSites.ok, true, JSON.stringify(proofSites.checks.filter(entry => !entry.ok)));
  const assets = evaluateAssetManifestReview(snapshot, proofSites);
  assert.equal(assets.ok, true, JSON.stringify(assets.checks.filter(entry => !entry.ok)));
  assert.equal(assets.checkCount, 2);

  for (const [id, proof] of Object.entries(proofSites.proofs)) {
    assert.ok(proof.localAssets.count >= 2, id + ' must record CSS-only local assets');
    assert.ok(proof.localAssets.items.every(item =>
      item.remote === false && item.src === null && item.file === null && item.networkRequired === false
    ));
    assert.ok(proof.files.every(file => file.localPath === 'site.css' || /\.(?:html|xml|txt)$/.test(file.localPath)));
    assert.equal(proof.files.filter(file => file.localPath === 'site.css').length, 1);
    assert.equal(proof.markup.errorCount, 0);
  }
  assert.equal(proofSites.proofs.nonprofit.localAssets.count, 2);
  assert.equal(proofSites.proofs['home-services'].localAssets.count, 4);
  assert.equal(evaluateAssetManifestReview(snapshot, null).ok, false);
});
