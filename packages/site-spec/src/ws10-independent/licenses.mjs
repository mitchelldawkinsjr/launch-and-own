// WS10 source license, dependency, security and asset-manifest review
// (M2 hub #313, work thread #336).
//
// Pure ESM: consumes the repository snapshot collected by the Node adapter
// (package.json, package-lock.json, package manifests, vendor LICENSE and
// LIBS.json hashes, skills-lock.json, workflow, Wrangler config, release
// matrix, migrations and production file text). No filesystem, network,
// provider call or callback is used here.

import { ASSET_RULES, CSP_CONTRACT } from '../../../../src/ws2-define/index.mjs';
import {
  ASSET_RIGHTS_CONTRACT,
  admitAssets,
  validateNoSecrets
} from '../../../../src/ws3-define/index.mjs';
import {
  WS10_FORBIDDEN_PATHS,
  WS10_REQUIRED_PATHS,
  WS10_REVIEWED_LICENSES,
  WS10_SECURITY_POLICY
} from './contract.mjs';

const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function check(id, title, body) {
  const findings = [];
  const push = (code, path, message) => findings.push(error(code, path, message));
  try {
    body({ push });
  } catch (caught) {
    push('check_exception', '', caught instanceof Error ? caught.message : 'Unexpected check error');
  }
  return Object.freeze({
    id,
    title,
    ok: findings.length === 0,
    findings: Object.freeze(findings)
  });
}

function summarize(checks) {
  const failed = checks.filter(entry => !entry.ok);
  return Object.freeze({
    ok: failed.length === 0,
    checkCount: checks.length,
    passed: checks.length - failed.length,
    failed: failed.length,
    checks
  });
}

function sortedKeys(object) {
  return Object.keys(object ?? {}).sort();
}

export function evaluateLicenseReview(snapshot = {}) {
  const licenses = WS10_REVIEWED_LICENSES;
  const pkg = snapshot.packageJson;
  const lock = snapshot.packageLock;
  const vendor = snapshot.vendor ?? {};
  const checks = [];

  checks.push(check('root-package-metadata', 'Root package is private, zero-runtime-dependency ESM with only reviewed devDependencies', ({ push }) => {
    if (!isPlainObject(pkg)) {
      push('missing_package_json', 'package.json', 'package.json must be an object');
      return;
    }
    if (pkg.private !== true) push('root_package_not_private', 'package.json.private', 'Root package must stay private');
    if (pkg.type !== 'module') push('root_package_not_esm', 'package.json.type', 'Root package must be ESM (type: module)');
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'workspaces']) {
      if (Object.hasOwn(pkg, field)) push('unexpected_root_dependency_field', 'package.json.' + field, 'Root package must not declare ' + field);
    }
    if (!isPlainObject(pkg.scripts) || typeof pkg.scripts.test !== 'string' || !pkg.scripts.test.includes('node --test')) {
      push('missing_root_test_script', 'package.json.scripts.test', 'Root package must keep the node --test command');
    }
    if (!isPlainObject(pkg.scripts) || pkg.scripts['qa:distribution'] !== 'node distribution/release-gates.mjs') {
      push('missing_distribution_script', 'package.json.scripts.qa:distribution', 'qa:distribution must stay the existing distribution release gate');
    }
    const dev = isPlainObject(pkg.devDependencies) ? pkg.devDependencies : {};
    const expectedDev = licenses.rootDevDependencies;
    const expectedNames = sortedKeys(expectedDev);
    const actualNames = sortedKeys(dev);
    if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
      push('unexpected_dev_dependency_set', 'package.json.devDependencies', 'Dev dependencies must be exactly the reviewed Playwright/axe set');
    }
    for (const name of expectedNames) {
      if (dev[name] !== expectedDev[name].range) {
        push('dev_dependency_range_mismatch', 'package.json.devDependencies.' + name, 'Expected reviewed range ' + expectedDev[name].range);
      }
    }
  }));

  checks.push(check('lockfile-license-allowlist', 'Lockfile keeps only reviewed dev-only packages with allowed OSI licenses and integrity pins', ({ push }) => {
    if (!isPlainObject(lock)) {
      push('missing_package_lock', 'package-lock.json', 'package-lock.json must be an object');
      return;
    }
    if (lock.lockfileVersion !== 3) push('unsupported_lockfile_version', 'package-lock.json.lockfileVersion', 'Expected lockfileVersion 3');
    if (isPlainObject(pkg)) {
      if (lock.name !== pkg.name) push('lock_name_mismatch', 'package-lock.json.name', 'Lockfile name must match package.json');
      if (lock.version !== pkg.version) push('lock_version_mismatch', 'package-lock.json.version', 'Lockfile version must match package.json');
    }
    const packages = isPlainObject(lock.packages) ? lock.packages : {};
    const root = isPlainObject(packages['']) ? packages[''] : {};
    if (isPlainObject(pkg)) {
      if (JSON.stringify(root.devDependencies ?? {}) !== JSON.stringify(pkg.devDependencies ?? {})) {
        push('lock_root_dev_dependencies_mismatch', 'package-lock.json.packages[""]', 'Lock root devDependencies must match package.json');
      }
    }
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'workspaces']) {
      if (Object.hasOwn(root, field)) push('lock_root_runtime_dependency', 'package-lock.json.packages[""].' + field, 'Lock root must not add ' + field);
    }
    const expected = licenses.expectedLockPackages;
    const actualKeys = sortedKeys(packages).filter(key => key !== '');
    if (JSON.stringify(actualKeys) !== JSON.stringify(sortedKeys(expected))) {
      push('unexpected_locked_package_set', 'package-lock.json.packages', 'Locked package set changed from the reviewed dependency manifest');
    }
    for (const key of actualKeys) {
      const entry = packages[key];
      if (!isPlainObject(entry)) continue;
      if (entry.dev !== true) push('runtime_dependency_forbidden', 'package-lock.json.packages.' + key + '.dev', 'Locked packages must stay dev-only');
      if (!licenses.allowedLicenses.includes(entry.license)) {
        push('license_not_allowlisted', 'package-lock.json.packages.' + key + '.license', 'License is not allowlisted: ' + String(entry.license));
      }
      if (typeof entry.resolved !== 'string' || !entry.resolved.startsWith('https://registry.npmjs.org/')) {
        push('unexpected_registry', 'package-lock.json.packages.' + key + '.resolved', 'Locked package must come from the reviewed npm registry');
      }
      if (typeof entry.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(entry.integrity)) {
        push('missing_lock_integrity', 'package-lock.json.packages.' + key + '.integrity', 'Locked package must retain a sha512 integrity hash');
      }
    }
    for (const [key, expectedEntry] of Object.entries(expected)) {
      const entry = packages[key];
      if (!isPlainObject(entry)) {
        push('missing_locked_package', 'package-lock.json.packages.' + key, 'Reviewed locked package is missing');
        continue;
      }
      if (entry.version !== expectedEntry.version) push('locked_version_mismatch', 'package-lock.json.packages.' + key + '.version', 'Locked version must match reviewed manifest');
      if (entry.license !== expectedEntry.license) {
        push('license_mismatch', 'package-lock.json.packages.' + key + '.license', 'Expected reviewed license ' + expectedEntry.license);
      }
    }
  }));

  checks.push(check('package-manifests-zero-dependency', 'Every package manifest stays private, zero-dependency and workspace-free', ({ push }) => {
    const manifests = snapshot.packageManifests;
    if (!isPlainObject(manifests) || Object.keys(manifests).length === 0) {
      push('missing_package_manifests', 'packages', 'At least the site-spec package manifest must be inspected');
      return;
    }
    if (!Object.hasOwn(manifests, 'packages/site-spec/package.json')) {
      push('missing_site_spec_manifest', 'packages/site-spec/package.json', 'site-spec package manifest must be inspected');
    }
    for (const [path, manifest] of Object.entries(manifests)) {
      if (!isPlainObject(manifest)) {
        push('invalid_package_manifest', path, 'Package manifest must be an object');
        continue;
      }
      if (manifest.private !== true) push('workspace_package_not_private', path + '.private', 'Package manifest must stay private');
      if (manifest.type !== 'module') push('workspace_package_not_esm', path + '.type', 'Package manifest must stay ESM');
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'workspaces']) {
        if (Object.hasOwn(manifest, field)) push('workspace_dependency_field_forbidden', path + '.' + field, 'Package manifest must not declare ' + field);
      }
    }
  }));

  checks.push(check('vendor-license', 'Vendored site-editor bundle retains its MIT license text', ({ push }) => {
    const text = typeof vendor.license === 'string' ? vendor.license : '';
    if (!text.includes('MIT License')) push('vendor_license_missing_mit', 'vendor/launch-and-own-site-editor/LICENSE', 'Vendor LICENSE must declare MIT');
    if (!text.includes('Copyright (c) 2026 mncoleman')) push('vendor_copyright_missing', 'vendor/launch-and-own-site-editor/LICENSE', 'Vendor LICENSE copyright line changed');
    if (!text.includes('Permission is hereby granted, free of charge')) push('vendor_license_grant_missing', 'vendor/launch-and-own-site-editor/LICENSE', 'MIT permission grant missing');
    if (!text.includes('THE SOFTWARE IS PROVIDED "AS IS"')) push('vendor_license_as_is_missing', 'vendor/launch-and-own-site-editor/LICENSE', 'MIT AS-IS warranty clause missing');
    if (licenses.vendor.licenseId !== 'MIT') push('vendor_license_id_mismatch', 'contract.vendor.licenseId', 'Reviewed vendor license id must be MIT');
    if (/(?:GNU General Public|AGPL|SSPL|Commons Clause)/i.test(text)) {
      push('vendor_license_contradiction', 'vendor/launch-and-own-site-editor/LICENSE', 'Vendor license contains a contradictory copyleft clause');
    }
  }));

  checks.push(check('vendor-pins-and-hashes', 'Vendored library pins, licenses and LIBS.json file hashes match the reviewed manifest', ({ push }) => {
    const pinned = typeof vendor.pinnedSha === 'string' ? vendor.pinnedSha.trim() : '';
    if (!HEX40.test(pinned)) push('invalid_vendor_pin', 'vendor/launch-and-own-site-editor/PINNED_SHA', 'Pinned SHA must be 40 lowercase hex characters');
    if (vendor.siteEditorSourcePinnedSha !== undefined && vendor.siteEditorSourcePinnedSha !== pinned) {
      push('vendor_pin_source_mismatch', 'onboarding/site-editor-assets-source.mjs', 'Generated editor asset source pin must match PINNED_SHA');
    }
    const libs = isPlainObject(vendor.libs) ? vendor.libs : {};
    const expectedPins = licenses.vendor.expectedPins;
    if (JSON.stringify(libs.pins) !== JSON.stringify(expectedPins)) {
      push('vendor_pins_mismatch', 'vendor/launch-and-own-site-editor/lib/LIBS.json.pins', 'Pinned library versions changed from the reviewed manifest');
    }
    for (const [name, license] of Object.entries(licenses.vendor.pinLicenses)) {
      if (!Object.hasOwn(expectedPins, name)) push('vendor_pin_license_orphan', 'contract.vendor.pinLicenses.' + name, 'License entry has no matching pin');
      if (!licenses.allowedLicenses.includes(license)) {
        push('vendor_license_not_allowlisted', 'contract.vendor.pinLicenses.' + name, 'Pinned library license is not allowlisted: ' + license);
      }
    }
    for (const name of Object.keys(expectedPins)) {
      if (!Object.hasOwn(licenses.vendor.pinLicenses, name)) push('vendor_pin_license_missing', 'contract.vendor.pinLicenses.' + name, 'Pinned library is missing a reviewed license entry');
    }
    const files = isPlainObject(libs.files) ? libs.files : {};
    const actualHashes = isPlainObject(vendor.fileHashes) ? vendor.fileHashes : {};
    const expectedFiles = licenses.vendor.expectedFiles;
    if (JSON.stringify(sortedKeys(files)) !== JSON.stringify([...expectedFiles].sort())) {
      push('vendor_file_list_mismatch', 'vendor/launch-and-own-site-editor/lib/LIBS.json.files', 'LIBS.json file list changed from the reviewed manifest');
    }
    if (JSON.stringify(sortedKeys(actualHashes)) !== JSON.stringify([...expectedFiles].sort())) {
      push('vendor_directory_file_set_mismatch', 'vendor/launch-and-own-site-editor/lib', 'Vendored lib directory contains unexpected or missing library files');
    }
    for (const name of expectedFiles) {
      const declared = files[name];
      if (typeof declared !== 'string' || !HEX64.test(declared)) {
        push('invalid_vendor_file_hash', 'LIBS.json.files.' + name, 'Vendored file hash must be 64 lowercase hex characters');
      }
      if (declared !== actualHashes[name]) {
        push('vendor_file_hash_mismatch', 'vendor/launch-and-own-site-editor/lib/' + name, 'Vendored library bytes do not match LIBS.json');
      }
    }
    const notices = isPlainObject(vendor.notices) ? vendor.notices : {};
    for (const marker of ['lucideIsc', 'bundledSafeBufferMit', 'bundledBsd3Notice']) {
      if (notices[marker] !== true) push('vendor_license_notice_missing', 'vendor/launch-and-own-site-editor/lib', 'Vendored library license notice missing: ' + marker);
    }
  }));

  checks.push(check('skills-lock-pins', 'Installed agent skill instructions remain pinned and source-reviewed', ({ push }) => {
    const lockFile = snapshot.skillsLock;
    if (!isPlainObject(lockFile)) {
      push('missing_skills_lock', 'skills-lock.json', 'skills-lock.json must be an object');
      return;
    }
    if (lockFile.version !== 2) push('skills_lock_version_mismatch', 'skills-lock.json.version', 'Expected skills-lock version 2');
    const skills = isPlainObject(lockFile.skills) ? lockFile.skills : {};
    const expectedIds = licenses.skillsLock.expectedSkillIds;
    if (JSON.stringify(sortedKeys(skills)) !== JSON.stringify([...expectedIds].sort())) {
      push('unexpected_skill_set', 'skills-lock.json.skills', 'Skill lock set changed from the reviewed instructions-only manifest');
    }
    for (const id of expectedIds) {
      const entry = skills[id];
      if (!isPlainObject(entry)) {
        push('missing_locked_skill', 'skills-lock.json.skills.' + id, 'Reviewed skill entry is missing');
        continue;
      }
      const expected = licenses.skillsLock.expectedSources[id];
      if (entry.source !== expected.source) push('skill_source_mismatch', 'skills-lock.json.skills.' + id + '.source', 'Skill source changed');
      if (entry.sourceType !== expected.sourceType) push('skill_source_type_mismatch', 'skills-lock.json.skills.' + id + '.sourceType', 'Skill source type changed');
      if (entry.skillPath !== expected.skillPath) push('skill_path_mismatch', 'skills-lock.json.skills.' + id + '.skillPath', 'Skill path changed');
      if (typeof entry.commit !== 'string' || !HEX40.test(entry.commit)) push('invalid_skill_commit_pin', 'skills-lock.json.skills.' + id + '.commit', 'Skill commit must be a 40-hex SHA pin');
      if (typeof entry.computedHash !== 'string' || !HEX64.test(entry.computedHash)) push('invalid_skill_hash', 'skills-lock.json.skills.' + id + '.computedHash', 'Skill computedHash must be 64 lowercase hex');
    }
    if (snapshot.present && snapshot.present['.cursor/skills/design-taste-frontend.md'] !== true) {
      push('missing_installed_skill_doc', '.cursor/skills/design-taste-frontend.md', 'Reviewed installed skill instructions file is missing');
    }
  }));

  checks.push(check('license-secret-scan', 'Manifests, license lock and vendor metadata contain no secrets', ({ push }) => {
    const scan = validateNoSecrets({
      packageJson: snapshot.packageJson,
      packageLock: snapshot.packageLock,
      packageManifests: snapshot.packageManifests,
      skillsLock: snapshot.skillsLock,
      vendorLicense: vendor.license,
      vendorPins: vendor.libs
    }, { path: 'manifests' });
    for (const entry of scan.errors) push(entry.code, entry.path, entry.message);
  }));

  return summarize(Object.freeze(checks));
}

export function evaluateDependencySecurityReview(snapshot = {}) {
  const policy = WS10_SECURITY_POLICY;
  const checks = [];

  checks.push(check('required-surfaces-present', 'Required M0 contract and architecture surfaces exist and forbidden duplicate packages stay absent', ({ push }) => {
    const present = isPlainObject(snapshot.present) ? snapshot.present : {};
    for (const path of WS10_REQUIRED_PATHS) {
      if (present[path] !== true) push('required_path_missing', path, 'Required reviewed surface is missing');
    }
    for (const path of WS10_FORBIDDEN_PATHS) {
      if (present[path] === true) push('forbidden_duplicate_package', path, 'Duplicate design/engine package path must remain absent');
    }
  }));

  checks.push(check('workflow-security-pins', 'CI workflow keeps SHA-pinned actions, read-only permissions and existing gate commands', ({ push }) => {
    const workflow = typeof snapshot.workflow === 'string' ? snapshot.workflow : '';
    if (workflow.length === 0) {
      push('missing_workflow', '.github/workflows/test.yml', 'Workflow text must be inspected');
      return;
    }
    const uses = [...workflow.matchAll(/^\s*(?:-\s+)?uses:\s*([^\s#]+)(?:\s*#.*)?$/gm)].map(match => match[1].trim());
    if (uses.length < 2) push('workflow_actions_missing', '.github/workflows/test.yml', 'Expected checkout and setup-node actions');
    for (const use of uses) {
      const match = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([a-f0-9]{40})$/.exec(use);
      if (!match) {
        push('workflow_action_not_sha_pinned', '.github/workflows/test.yml', 'Action must be pinned to a full 40-hex commit: ' + use);
        continue;
      }
      if (!policy.allowedWorkflowActions.includes(match[1])) {
        push('workflow_action_not_reviewed', '.github/workflows/test.yml', 'Unexpected workflow action: ' + match[1]);
      }
    }
    for (const action of policy.allowedWorkflowActions) {
      if (!workflow.includes('uses: ' + action + '@')) push('workflow_action_missing', '.github/workflows/test.yml', 'Expected action missing: ' + action);
    }
    if (/pull_request_target\s*:/.test(workflow)) push('unsafe_pull_request_target', '.github/workflows/test.yml', 'pull_request_target is forbidden');
    if (/\b(?:npm\s+(?:ci|install)|yarn\s+install|pnpm\s+install)\b/.test(workflow)) {
      push('workflow_install_step_added', '.github/workflows/test.yml', 'CI must stay zero-install as reviewed');
    }
    if (!/permissions:\s*\n\s*contents:\s*read\b/.test(workflow)) {
      push('workflow_permissions_not_readonly', '.github/workflows/test.yml', 'Workflow must retain contents: read permissions');
    }
    if (!workflow.includes('persist-credentials: false')) {
      push('workflow_credentials_persisted', '.github/workflows/test.yml', 'Checkout must keep persist-credentials: false');
    }
    for (const command of policy.requiredWorkflowCommands) {
      if (!workflow.includes(command)) push('workflow_command_missing', '.github/workflows/test.yml', 'Required existing command missing: ' + command);
    }
    if (!/working-directory:\s*packages\/site-spec/.test(workflow)) {
      push('workflow_site_spec_job_missing', '.github/workflows/test.yml', 'Existing site-spec package job must remain');
    }
    if (/\$\{\{\s*secrets\./.test(workflow)) push('workflow_secret_reference', '.github/workflows/test.yml', 'Workflow must not reference repository secrets');
  }));

  checks.push(check('production-files-isolated', 'Production Worker, legacy renderers and publishing pipeline stay isolated from design slices', ({ push }) => {
    const files = isPlainObject(snapshot.productionFiles) ? snapshot.productionFiles : {};
    for (const path of policy.productionFiles) {
      if (typeof files[path] !== 'string') {
        push('missing_production_file', path, 'Production file must be inspected');
        continue;
      }
      for (const forbidden of policy.forbiddenProductionReferences) {
        if (files[path].includes(forbidden)) {
          push('production_design_reference', path, 'Production file must not reference ' + forbidden);
        }
      }
    }
  }));

  checks.push(check('config-and-release-matrix-isolated', 'Wrangler config, release matrix and migrations do not add design slice behavior', ({ push }) => {
    const wrangler = snapshot.wrangler;
    if (!isPlainObject(wrangler)) {
      push('missing_wrangler_config', 'onboarding/wrangler.jsonc', 'Wrangler config must parse as an object');
    } else {
      if (wrangler.main !== 'worker.mjs') push('wrangler_main_changed', 'onboarding/wrangler.jsonc.main', 'Worker entry point must remain worker.mjs');
      if (!isPlainObject(wrangler.assets) || wrangler.assets.directory !== '../vendor/launch-and-own-site-editor') {
        push('wrangler_assets_changed', 'onboarding/wrangler.jsonc.assets', 'ASSETS directory must remain the vendored site editor');
      }
      const d1 = Array.isArray(wrangler.d1_databases) ? wrangler.d1_databases : [];
      if (d1.length !== 1 || d1[0].migrations_dir !== 'migrations') {
        push('wrangler_migrations_changed', 'onboarding/wrangler.jsonc.d1_databases', 'Existing D1 migration directory must remain unchanged');
      }
      const routes = Array.isArray(wrangler.routes) ? wrangler.routes : [];
      if (routes.length !== 1 || routes[0].pattern !== 'onboard.360web.cloud') {
        push('wrangler_routes_changed', 'onboarding/wrangler.jsonc.routes', 'No new Worker route may be added by the design milestone');
      }
      const serialized = JSON.stringify(wrangler);
      for (const forbidden of policy.forbiddenConfigReferences) {
        if (serialized.includes(forbidden)) push('wrangler_design_reference', 'onboarding/wrangler.jsonc', 'Wrangler config must not reference ' + forbidden);
      }
    }
    const matrix = snapshot.releaseMatrix;
    if (!isPlainObject(matrix)) {
      push('missing_release_matrix', 'distribution/release-matrix.json', 'Release matrix must parse as an object');
    } else {
      if (matrix.schemaVersion !== 1) push('release_matrix_version_changed', 'distribution/release-matrix.json.schemaVersion', 'Release matrix schemaVersion must remain 1');
      if (!isPlainObject(matrix.surfaces)) push('release_matrix_surfaces_missing', 'distribution/release-matrix.json.surfaces', 'Release matrix must keep its surfaces object');
      const serialized = JSON.stringify(matrix);
      for (const forbidden of policy.forbiddenConfigReferences) {
        if (serialized.includes(forbidden)) push('release_matrix_design_reference', 'distribution/release-matrix.json', 'Release matrix must not mention ' + forbidden);
      }
    }
    const migrations = Array.isArray(snapshot.migrations) ? snapshot.migrations : [];
    if (!migrations.includes('0001_initial.sql')) push('migration_baseline_missing', 'onboarding/migrations', 'Existing onboarding migration baseline must remain');
    for (const fileName of migrations) {
      if (policy.forbiddenMigrationPattern.test(fileName)) {
        push('design_migration_added', 'onboarding/migrations/' + fileName, 'Design milestone must not add a D1 migration');
      }
    }
  }));

  checks.push(check('export-manifest-boundary', 'Export manifest remains product-only with no customer resources or path escapes', ({ push }) => {
    const manifest = snapshot.exportManifest;
    if (!isPlainObject(manifest)) {
      push('missing_export_manifest', 'EXPORT-MANIFEST.json', 'EXPORT-MANIFEST.json must be inspected');
      return;
    }
    if (manifest.product !== 'Launch & Own') push('export_manifest_product_changed', 'EXPORT-MANIFEST.json.product', 'Product name changed');
    if (manifest.customerResourcesIncluded !== false) {
      push('customer_resources_included', 'EXPORT-MANIFEST.json.customerResourcesIncluded', 'Export manifest must not include customer resources');
    }
    if (!Array.isArray(manifest.sourceFiles) || manifest.sourceFiles.length === 0) {
      push('export_source_files_missing', 'EXPORT-MANIFEST.json.sourceFiles', 'Export manifest must list product source files');
    } else {
      for (const file of manifest.sourceFiles) {
        if (typeof file !== 'string' || file.startsWith('/') || file.includes('..') || file.includes('\\')) {
          push('unsafe_export_source_path', 'EXPORT-MANIFEST.json.sourceFiles', 'Export source path must be relative and safe');
        }
        if (typeof file === 'string' && /(?:^|\/)(?:\.env|node_modules|\.git)(?:\/|$)/.test(file)) {
          push('unsafe_export_source_path', 'EXPORT-MANIFEST.json.sourceFiles', 'Export source path must not reference secrets or dependencies');
        }
      }
    }
    const scan = validateNoSecrets(manifest, { path: 'EXPORT-MANIFEST.json' });
    for (const entry of scan.errors) push(entry.code, entry.path, entry.message);
  }));

  checks.push(check('workflow-and-config-secret-scan', 'Workflow and configuration text contain no committed secrets', ({ push }) => {
    const scan = validateNoSecrets({
      workflow: snapshot.workflow,
      wrangler: snapshot.wrangler,
      releaseMatrix: snapshot.releaseMatrix
    }, { path: 'config' });
    for (const entry of scan.errors) push(entry.code, entry.path, entry.message);
  }));

  return summarize(Object.freeze(checks));
}

export function evaluateAssetManifestReview(snapshot = {}, proofSites = null) {
  const checks = [];

  checks.push(check('asset-pipeline-disabled', 'Generated-site asset pipeline remains disabled with no upload or admission path', ({ push }) => {
    if (ASSET_RULES.enabled !== false) push('asset_pipeline_enabled', 'ASSET_RULES.enabled', 'Generated assets must stay disabled');
    if (ASSET_RULES.status !== 'disabled-pending-asset-contract') {
      push('asset_pipeline_status_changed', 'ASSET_RULES.status', 'Asset pipeline status changed from disabled-pending-asset-contract');
    }
    if (!isPlainObject(ASSET_RIGHTS_CONTRACT.pipeline) || ASSET_RIGHTS_CONTRACT.pipeline.enabled !== false) {
      push('asset_rights_pipeline_enabled', 'ASSET_RIGHTS_CONTRACT.pipeline.enabled', 'WS3 asset rights pipeline must stay disabled');
    }
    const admission = admitAssets([]);
    if (admission.ok !== false || !Array.isArray(admission.admitted) || admission.admitted.length !== 0 ||
      !admission.errors.some(entry => entry.code === 'assets_disabled')) {
      push('asset_admission_not_refused', 'admitAssets', 'Asset admission must always refuse with assets_disabled');
    }
    if (CSP_CONTRACT.styleSource !== "'unsafe-inline'" || CSP_CONTRACT.defaultSource !== "'none'") {
      push('csp_contract_changed', 'CSP_CONTRACT', 'Base CSP must remain default-src none + inline scoped styles only');
    }
    const base = CSP_CONTRACT.baseDirectives;
    if (JSON.stringify(base['script-src']) !== JSON.stringify(['https://static.cloudflareinsights.com']) ||
      JSON.stringify(base['connect-src']) !== JSON.stringify(["'self'", 'https://cloudflareinsights.com'])) {
      push('csp_origins_changed', 'CSP_CONTRACT.baseDirectives', 'Base CSP origins changed from the existing renderer shape');
    }
  }));

  checks.push(check('proof-assets-are-local-css-only', 'Proof site local assets record no remote, file or media assets', ({ push }) => {
    if (!proofSites || proofSites.ok !== true) {
      push('proof_sites_unavailable', 'proofSites', 'Proof site asset summary is not available');
      return;
    }
    for (const [id, proof] of Object.entries(proofSites.proofs ?? {})) {
      if (!proof || proof.localAssets?.count !== proof.expectedLocalAssetCount) {
        push('proof_asset_count_mismatch', id, 'Proof local asset count changed from the reviewed manifest');
      }
      const items = Array.isArray(proof?.localAssets?.items) ? proof.localAssets.items : [];
      for (const item of items) {
        if (item.remote !== false || item.src !== null || item.file !== null) {
          push('proof_remote_asset', id, 'Proof assets must be CSS-only records with no remote/file source');
        }
      }
      const files = Array.isArray(proof?.files) ? proof.files : [];
      for (const file of files) {
        if (file.localPath !== 'site.css' && !/\.(?:html|xml|txt)$/.test(file.localPath)) {
          push('proof_unexpected_asset_file', id + '/' + file.localPath, 'Proof output must contain only HTML/XML/TXT files and site.css');
        }
      }
    }
  }));

  return summarize(Object.freeze(checks));
}
