// Site-spec package scaffold verification (M2, hub #313).
//
// Proves the runnable skeleton exists without implementing or asserting any
// feature slice: manifest, config, entry point, router, start command and the
// src/<area>/ + test/<area>/ layout convention.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as entry from '../../index.mjs';
import {
  AREA_CONVENTION,
  PACKAGE_CONFIG,
  PACKAGE_CONFIG_SCHEMA,
  PACKAGE_CONFIG_VERSION
} from '../../config.mjs';
import {
  ROUTER_SCHEMA,
  ROUTER_VERSION,
  createRouter,
  listAreas,
  resolveArea,
  router
} from '../../src/router.mjs';
import { startStatus } from '../../start.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFileSync(join(ROOT, path), 'utf8');

test('package manifest declares a private zero-dependency ESM package with start and test commands', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.equal(manifest.name, '@launch-and-own/site-spec');
  assert.equal(manifest.private, true);
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.main, './index.mjs');
  assert.deepEqual(manifest.exports, {
    '.': './index.mjs',
    './config': './config.mjs',
    './ws5': './src/ws5-implement/index.mjs',
    './ws6': './src/ws6-implement/index.mjs',
    './ws7': './src/ws7-implement/index.mjs',
    './ws8': './src/ws8-implement/index.mjs',
    './ws9': './src/ws9-compose/index.mjs',
    './ws10': './src/ws10-independent/index.mjs',
    './ws11': './src/ws11-confirm/index.mjs',
    './ws12': './src/ws12-shell/index.mjs',
    './ws13': './src/ws13-service/index.mjs',
    './ws14': './src/ws14-trust/index.mjs',
    './ws15': './src/ws15-conversion/index.mjs',
    './ws16': './src/ws16-people/index.mjs',
    './ws17': './src/ws17-registry/index.mjs',
    './ws18': './src/ws18-industry/index.mjs',
    './ws19': './src/ws19-multi/index.mjs',
    './ws20': './src/ws20-local/index.mjs',
    './ws21': './src/ws21-run/index.mjs',
    './ws22': './src/ws22-independent/index.mjs',
    './ws23': './src/ws23-verify/index.js',
    './ws24': './src/ws24-security/index.js',
    './ws25': './src/ws25-approved/index.js',
    './ws26': './src/ws26-deterministic/index.js',
    './ws27': './src/ws27-standalone/index.js',
    './ws28': './src/ws28-contact/index.js',
    './ws29': './src/ws29-integration/index.js',
    './ws30': './src/ws30-independent/review.js',
    './ws31': './src/ws31-write/index.js',
    './ws32': './src/ws32-owner/index.js'
  });
  assert.equal(manifest.engines.node, '>=22.5.0');
  assert.equal(manifest.scripts.start, 'node ./start.mjs');
  assert.equal(manifest.scripts.test, 'node --test');
  assert.equal(manifest.scripts.ws5, 'node ./src/ws5-implement/demo.mjs');
  for (const slice of ['ws6', 'ws7', 'ws8', 'ws9', 'ws10', 'ws11', 'ws12', 'ws13', 'ws15', 'ws16', 'ws17', 'ws18', 'ws19', 'ws20', 'ws21', 'ws22']) {
    assert.match(manifest.scripts[slice], new RegExp('^node \\./src/ws' + slice.slice(2) + '-[a-z-]+/cli\\.mjs$'));
  }
  assert.equal(manifest.scripts.ws14, 'node ./src/ws14-trust/demo.mjs');
  assert.equal(manifest.scripts.ws23, 'node ./src/ws23-verify/cli.js');
  assert.equal(manifest.scripts.ws24, 'node ./src/ws24-security/index.js');
  for (const [slice, slug] of [['ws25', 'ws25-approved'], ['ws26', 'ws26-deterministic'], ['ws27', 'ws27-standalone'], ['ws28', 'ws28-contact']]) {
    assert.equal(manifest.scripts[slice], 'node ./src/' + slug + '/cli.js');
  }
  for (const [slice, slug] of [['ws29', 'ws29-integration'], ['ws31', 'ws31-write'], ['ws32', 'ws32-owner']]) {
    assert.equal(manifest.scripts[slice], 'node ./src/' + slug + '/cli.js');
  }
  assert.equal(Object.hasOwn(manifest.scripts, 'ws30'), false, 'WS30 has no CLI; its Node-only review module stays outside the pure entry');
  assert.equal(Object.hasOwn(manifest, 'dependencies'), false);
  assert.equal(Object.hasOwn(manifest, 'workspaces'), false);
});

test('config and entry point expose the empty scaffold boundary with no feature areas', () => {
  assert.equal(PACKAGE_CONFIG.schema, PACKAGE_CONFIG_SCHEMA);
  assert.equal(PACKAGE_CONFIG.version, PACKAGE_CONFIG_VERSION);
  assert.equal(PACKAGE_CONFIG.name, '@launch-and-own/site-spec');
  assert.equal(PACKAGE_CONFIG.entryPoint, './index.mjs');
  assert.equal(PACKAGE_CONFIG.sourceDirectory, './src');
  assert.equal(PACKAGE_CONFIG.testDirectory, './test');
  assert.equal(PACKAGE_CONFIG.areaConvention, AREA_CONVENTION);
  assert.equal(AREA_CONVENTION, 'src/<area>/ and test/<area>/');
  assert.ok(Array.isArray(PACKAGE_CONFIG.areas));
  assert.ok(Object.isFrozen(PACKAGE_CONFIG));
  assert.ok(Object.isFrozen(PACKAGE_CONFIG.areas));
  assert.strictEqual(entry.PACKAGE_CONFIG, PACKAGE_CONFIG);
  assert.equal(typeof entry.router.resolve, 'function');
  assert.equal(typeof entry.createDesignSystem, 'function');
  for (const exported of [
    'validateSiteSpec', 'composeSite', 'composeVariantSite', 'composeWs8Site', 'composeWs9Site', 'buildReviewReport',
    'verifyOwnerApproval', 'validateWs12Spec', 'validateWs13Spec', 'renderWs14Module', 'validateWs15Spec',
    'composeWs16Site', 'reconcileWs17Registry', 'validateWs18Spec', 'composeWs18Site',
    'validateWs19Spec', 'composeWs19Site', 'buildWs20Catalog', 'composeWs20Preview',
    'buildWs21Matrix', 'evaluateWs21Acceptance', 'buildWs22Review', 'validateWs22ReleaseHandoff',
    'validateNativeSiteSpecAdapterConfig', 'resolveNativeSiteSpecAdapter', 'buildWs23VerificationReport', 'evaluateBoundaryMap',
    'review', 'exportApproved', 'adaptManualBriefToSiteSpec', 'adaptBriefToSiteSpec',
    'generateExactPreview', 'verifyExactPreview', 'exportApprovedModular',
    'createStandaloneExport', 'verifyStandaloneExport', 'exportApprovedStandalone',
    'resolveContactIntegration', 'validateContactIntegrationConfig', 'simulateContactSubmission', 'renderContactPage',
    'auditContactClaims', 'auditIndustryPreset', 'auditLinks', 'auditMarkupA11y', 'auditPreviewExportIntegrity',
    'auditRouteBundle', 'auditScopedCssHtml', 'runNegativeChecks', 'scanForUnsupportedClaims',
    'auditApprovalBoundary', 'auditUnavailableContact', 'auditStandaloneArtifacts',
    'buildWs31OwnerReviewRegistry', 'buildWs31CompatibilityReport', 'buildWs31PerformanceReport',
    'buildWs31Handoff', 'validateWs31Handoff', 'renderWs31HandoffMarkdown', 'computeWs31HandoffDigest',
    'buildOriginalDesignFacts', 'computeOriginalDesignDigest', 'buildOriginalDesignReview',
    'buildCustomerOwnershipReview', 'evaluateWs32RollbackPlan', 'buildRollbackReview',
    'buildWs32Review', 'validateWs32Review', 'validateWs32OwnerDecision', 'buildWs32DecisionRecord',
    'validateWs32DecisionRecord', 'buildWs32ReleaseIssueRequest', 'renderWs32ReviewMarkdown',
    'renderWs32DecisionMarkdown'
  ]) {
    assert.equal(typeof entry[exported], 'function', 'package entry must expose wired slice export ' + exported);
  }

  for (const path of ['src', 'test', 'src/README.md', 'test/README.md']) {
    assert.ok(existsSync(join(ROOT, path)), path + ' must exist as part of the scaffold layout');
  }
});

test('area router starts empty and validates future slice mounts without side effects', () => {
  assert.equal(router.schema, ROUTER_SCHEMA);
  assert.equal(router.version, ROUTER_VERSION);
  assert.deepEqual(router.listAreas(), []);
  assert.deepEqual(listAreas(), []);
  assert.equal(router.has('validator'), false);
  assert.equal(resolveArea('validator'), null);

  const mount = () => 'mounted';
  const custom = createRouter([{ id: 'example-area', mount }]);
  assert.deepEqual(custom.listAreas(), ['example-area']);
  assert.equal(custom.has('example-area'), true);
  assert.equal(custom.resolve('example-area'), mount);
  assert.equal(custom.resolve('missing'), null);

  assert.throws(() => createRouter('not-an-array'), /areas must be an array/);
  assert.throws(() => createRouter([{ id: 'Bad Name', mount }]), /area id/);
  assert.throws(() => createRouter([{ id: 'missing-mount' }]), /must be a function or module namespace/);
  assert.throws(() => createRouter([{ id: 'ok', mount: 1 }]), /must be a function or module namespace/);
  assert.throws(
    () => createRouter([{ id: 'dup', mount }, { id: 'dup', mount }]),
    /duplicate router area/
  );
});

test('start command loads the entry point and reports ready without implementing features', () => {
  const result = spawnSync(process.execPath, ['start.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const status = JSON.parse(result.stdout);
  assert.equal(status.schema, 'launch-and-own/site-spec-start');
  assert.equal(status.version, 1);
  assert.equal(status.status, 'ready');
  assert.equal(status.package, '@launch-and-own/site-spec');
  assert.equal(status.configSchema, PACKAGE_CONFIG_SCHEMA);
  assert.equal(status.routerSchema, ROUTER_SCHEMA);
  assert.deepEqual(status.areas, []);
  assert.equal(status.designSystemLoaded, true);
  assert.deepEqual(startStatus(), status);
});
