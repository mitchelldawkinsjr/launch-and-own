// WS10 independent integration review engine (M2 hub #313, work thread #336).
//
// Pure ESM review over:
// - the frozen M0 contract modules and docs;
// - the original single-publishing architecture and package boundaries;
// - source licenses, dependency/security/asset manifests;
// - both WS9 proof sites recomposed and validated against WS2/WS3/WS5/WS9;
// - unsafe markup scanning for generated pages and source fixtures;
// - committed browser evidence and required check evidence.
//
// No Node built-ins, DOM globals, network, provider calls or callbacks.

import { validateNoSecrets } from '../../../../src/ws3-define/index.mjs';
import { validateExportManifest } from '../../../../src/ws3-define/index.mjs';
import * as ws1read from '../../../../src/ws1-read/index.mjs';
import * as ws2define from '../../../../src/ws2-define/index.mjs';
import * as ws3define from '../../../../src/ws3-define/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';
import * as ws9 from '../ws9-compose/index.mjs';
import {
  WS10_PROOF_NOTICE,
  WS10_PROOF_SPECS,
  WS10_REQUIRED_PATHS,
  WS10_REVIEW_AREAS,
  WS10_REVIEW_REPORT_SCHEMA,
  WS10_REVIEW_REPORT_VERSION,
  WS10_VIEWPORTS
} from './contract.mjs';
import { validateCheckEvidence } from './checks.mjs';
import {
  evaluateAssetManifestReview,
  evaluateDependencySecurityReview,
  evaluateLicenseReview
} from './licenses.mjs';
import {
  scanFixtureMarkup,
  scanNonHtmlArtifact,
  scanUnsafeMarkup
} from './markup.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });
const HEX64 = /^[a-f0-9]{64}$/;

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
  return Object.freeze({ id, title, ok: findings.length === 0, findings: Object.freeze(findings) });
}

function summarize(id, title, checks, extra = {}) {
  const failed = checks.filter(entry => !entry.ok);
  return Object.freeze({
    id,
    title,
    ok: failed.length === 0,
    checkCount: checks.length,
    passed: checks.length - failed.length,
    failed: failed.length,
    checks: Object.freeze(checks),
    ...extra
  });
}

function sourceImportSpecifiers(source) {
  return [...source.matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
}

const CORE_ALLOWED_SPECIFIER = /^(?:\.\/ws29-integration\/[a-z0-9-]+\.js|\.\.\/ws29-integration\/[a-z0-9-]+\.js|\.\/ws30-independent\/[a-z0-9-]+\.js|\.\.\/ws30-independent\/[a-z0-9-]+\.js|\.\/ws31-write\/[a-z0-9-]+\.js|\.\.\/ws31-write\/[a-z0-9-]+\.js|\.\/ws32-owner\/[a-z0-9-]+\.js|\.\.\/ws32-owner\/[a-z0-9-]+\.js|\.\/ws23-verify\/[a-z0-9-]+\.js|\.\.\/ws23-verify\/[a-z0-9-]+\.js|\.\/ws24-security\/[a-z0-9-]+\.js|\.\.\/ws24-security\/[a-z0-9-]+\.js|\.\/ws25-approved\/[a-z0-9-]+\.js|\.\.\/ws25-approved\/[a-z0-9-]+\.js|\.\/ws26-deterministic\/[a-z0-9-]+\.js|\.\.\/ws26-deterministic\/[a-z0-9-]+\.js|\.\/ws27-standalone\/[a-z0-9-]+\.js|\.\.\/ws27-standalone\/[a-z0-9-]+\.js|\.\/ws28-contact\/[a-z0-9-]+\.js|\.\.\/ws28-contact\/[a-z0-9-]+\.js|\.\.\/\.\.\/\.\.\/\.\.\/site\/draft-site\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/onboarding\/ws7-forms\/standard-form\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/onboarding\/ws7-forms\/proof\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/pipeline\/forms-provider-plan\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/pipeline\/forms-cost-privacy-approval\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/pipeline\/turnstile-form-review\.mjs|\.\/[a-z0-9-]+\.mjs|\.\/src\/index\.mjs|\.\/design-system\/index\.mjs|\.\/ws(?:5|6|7|8)-implement\/index\.mjs|\.\/ws9-compose\/index\.mjs|\.\/ws10-independent\/index\.mjs|\.\/ws(?:11-confirm|12-shell|13-service|14-trust|15-conversion|16-people|17-registry|18-industry|19-multi|20-local|21-run|22-independent)\/index\.mjs|\.\.\/ws(?:5|6|7|8|9)-implement\/index\.mjs|\.\.\/ws9-compose\/index\.mjs|\.\.\/ws10-independent\/index\.mjs|\.\.\/ws(?:11-confirm|12-shell|13-service|14-trust|15-conversion|16-people|17-registry|18-industry|19-multi|20-local|21-run|22-independent)\/index\.mjs|\.\.\/\.\.\/design-system\/index\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[123]-(?:define|read)\/index\.mjs|\.\.\/\.\.\/\.\.\/src\/ws[123]-(?:define|read)\/index\.mjs|\.\.\/config\.mjs)$/;
const CONTRACT_ALLOWED_SPECIFIER = /^(?:\.\/[a-z0-9-]+\.mjs|\.\.\/ws[123]-(?:define|read)\/index\.mjs)$/;
const NODE_BUILTIN = /\bfrom\s+['"]node:|\bimport\s*\(\s*['"]node:/;
const DOM_GLOBAL = /\b(?:window|globalThis)\s*\.|\bdocument\.(?:querySelector|querySelectorAll|createElement|createTextNode|getElementById|body|head|addEventListener|documentElement|write)\b/;

export function evaluateM0ContractReview(snapshot = {}) {
  const checks = [];
  const present = isPlainObject(snapshot.present) ? snapshot.present : {};
  const docs = isPlainObject(snapshot.documents) ? snapshot.documents : {};

  checks.push(check('m0-docs-present-and-current', 'M0 contract docs exist, stay proposed and record their handoff boundaries', ({ push }) => {
    const expectedDocs = [
      ['docs/contracts/WS1-READ.md', ['ADR-WS1-READ-001', 'Status:', 'proposed']],
      ['docs/contracts/WS2-DEFINE.md', ['Status: proposed', 'fieldnote', 'signal', 'validateScopedCss']],
      ['docs/contracts/WS3-DEFINE.md', ['Status: proposed', 'validateRenderedHtml', 'verifyOwnerReview', 'CI_GATE_COMMANDS']],
      ['docs/contracts/WS4-DESIGN-SYSTEM.md', ['Status: implemented offline design-system slice', 'resolveAppearance', 'validateScopedCss']],
      ['docs/M0_DEFINE_WIRING.md', ['Wired', 'no route', 'no migration', 'owner approval']]
    ];
    for (const [path, needles] of expectedDocs) {
      if (present[path] !== true) {
        push('missing_m0_doc', path, 'M0 document is missing');
        continue;
      }
      const text = typeof docs[path] === 'string' ? docs[path] : '';
      if (text.length === 0) push('unreadable_m0_doc', path, 'M0 document content is unavailable');
      for (const needle of needles) {
        if (!text.toLowerCase().includes(needle.toLowerCase())) {
          push('m0_doc_marker_missing', path, 'Expected marker missing: ' + needle);
        }
      }
    }
    for (const path of ['AGENTS.md', 'README.md', 'docs/README.md']) {
      if (present[path] !== true) push('missing_shared_doc', path, 'Shared architecture doc is missing');
    }
    const agents = typeof docs['AGENTS.md'] === 'string' ? docs['AGENTS.md'] : '';
    for (const phrase of ['M0 website architecture and design contracts', 'not a second publishing stack']) {
      if (!agents.toLowerCase().includes(phrase.toLowerCase())) {
        push('agents_architecture_marker_missing', 'AGENTS.md', 'AGENTS.md must keep architecture marker: ' + phrase);
      }
    }
    if (!agents.includes('issues/313') && !agents.includes('#313')) {
      push('agents_milestone_missing', 'AGENTS.md', 'AGENTS.md must link milestone #313');
    }
  }));

  checks.push(check('m0-contract-exports', 'Frozen M0 contract modules still export the reviewed tokens, safety, route and owner gates', ({ push }) => {
    if (ws1read.BASELINE_VERSION !== 1) push('ws1_version_changed', 'src/ws1-read', 'WS1 baseline version changed');
    if (!ws1read.SCOPE || !Array.isArray(ws1read.SCOPE.notTouched)) push('ws1_scope_missing', 'src/ws1-read', 'WS1 scope must expose notTouched');
    for (const path of ['README.md', 'AGENTS.md', 'package.json', 'docs/README.md', '.github/workflows/test.yml', 'onboarding/wrangler.jsonc', 'onboarding/worker.mjs', 'distribution/release-matrix.json']) {
      if (!ws1read.SCOPE?.notTouched?.includes(path)) push('ws1_not_touched_missing', 'src/ws1-read', 'WS1 notTouched missing ' + path);
    }
    if (ws1read.ADR?.id !== 'ADR-WS1-READ-001') push('ws1_adr_changed', 'src/ws1-read', 'ADR id changed');

    if (ws2define.CONTRACT_VERSION !== 1) push('ws2_version_changed', 'src/ws2-define', 'WS2 contract version changed');
    if (JSON.stringify(ws2define.PRESET_IDS) !== JSON.stringify(['fieldnote', 'signal'])) {
      push('ws2_presets_changed', 'src/ws2-define', 'WS2 presets must remain fieldnote and signal');
    }
    if (ws2define.TOKEN_NAMES?.length !== 63) push('ws2_token_count_changed', 'src/ws2-define', 'WS2 token count changed');
    if (ws2define.MODULE_IDS?.length !== 14) push('ws2_module_count_changed', 'src/ws2-define', 'WS2 module variant count changed');
    if (ws2define.ASSET_RULES?.enabled !== false) push('ws2_assets_enabled', 'src/ws2-define', 'WS2 asset pipeline changed');
    const allowedUrls = ws2define.ROUTE_RULES?.allowedUrlPaths ?? [];
    for (const route of ['/', '/about/', '/services/', '/contact/']) {
      if (!allowedUrls.includes(route)) push('ws2_route_missing', 'src/ws2-define', 'WS2 route allowlist missing ' + route);
    }
    for (const fn of ['validateSiteSpecV2', 'validateScopedCss', 'deriveInstanceId', 'specDigest']) {
      if (typeof ws2define[fn] !== 'function') push('ws2_export_missing', 'src/ws2-define', 'WS2 export missing: ' + fn);
    }
    const cssNegative = ws2define.validateScopedCss('body { color: red; }', { instanceId: 'lo-0123456789ab' });
    if (cssNegative.ok) push('ws2_scoped_css_refusal_broken', 'src/ws2-define', 'WS2 scoped CSS validator accepted a global selector');

    if (ws3define.CONTRACT_VERSION !== 1) push('ws3_version_changed', 'src/ws3-define', 'WS3 contract version changed');
    for (const fn of ['validateRenderedHtml', 'validateModuleProps', 'validateDesignManifest', 'buildRenderPlan', 'buildExportManifest', 'verifyOwnerReview', 'validateUrl', 'admitAssets']) {
      if (typeof ws3define[fn] !== 'function') push('ws3_export_missing', 'src/ws3-define', 'WS3 export missing: ' + fn);
    }
    const gateText = JSON.stringify(ws3define.CI_GATE_COMMANDS ?? []);
    if (!gateText.includes('npm test') || !gateText.includes('npm run qa:distribution')) {
      push('ws3_gate_commands_changed', 'src/ws3-define', 'WS3 CI gate commands changed');
    }
    const scopeText = JSON.stringify(ws3define.PACKAGE_SCOPES ?? {});
    for (const scopeId of ['design-contract', 'design-renderer', 'node-export-adapter', 'consumer-integration', 'legacy-v1-renderers', 'publishing-and-provisioning']) {
      if (!scopeText.includes(scopeId)) push('ws3_package_scope_missing', 'src/ws3-define', 'WS3 package scope missing: ' + scopeId);
    }
    if (typeof ws3define.OWNER_REVIEW_CONTRACT !== 'object' || ws3define.OWNER_REVIEW_CONTRACT?.reviewArtifacts?.length !== 3) {
      push('ws3_owner_review_changed', 'src/ws3-define', 'WS3 owner review must cover three artifacts');
    }
    let callbackCalls = 0;
    const refused = ws3define.verifyOwnerReview({
      reviewer: 'test',
      role: 'test',
      decision: 'approved',
      recordedAt: '2026-12-30',
      planDigest: '0'.repeat(64),
      artifacts: ws3define.OWNER_REVIEW_CONTRACT.reviewArtifacts.map(artifact => ({
        id: artifact.id,
        path: artifact.path,
        digest: '0'.repeat(64)
      })),
      notes: 'stale digest fixture',
      onApprove: () => { callbackCalls += 1; }
    });
    if (refused.ok) push('ws3_owner_review_accepted_stale', 'src/ws3-define', 'WS3 owner review accepted a stale digest');
    if (callbackCalls !== 0) push('ws3_owner_review_callback_invoked', 'src/ws3-define', 'WS3 owner review invoked a callback');
  }));

  checks.push(check('m0-contract-source-purity', 'M0 contract modules stay pure ESM siblings with no Node, DOM, network or production imports', ({ push }) => {
    const files = isPlainObject(snapshot.contractSourceFiles) ? snapshot.contractSourceFiles : {};
    if (Object.keys(files).length === 0) {
      push('missing_contract_sources', 'src/ws1-read', 'Contract source files must be inspected');
      return;
    }
    for (const [path, source] of Object.entries(files)) {
      if (NODE_BUILTIN.test(source)) push('contract_node_builtin', path, 'M0 contract module must not import Node built-ins');
      if (/\bfetch\s*\(/.test(source)) push('contract_fetch', path, 'M0 contract module must not call fetch');
      if (/\bimport\s*\(/.test(source)) push('contract_dynamic_import', path, 'M0 contract module must not dynamically import');
      if (DOM_GLOBAL.test(source)) push('contract_dom_global', path, 'M0 contract module must not use DOM globals');
      for (const specifier of sourceImportSpecifiers(source)) {
        if (!CONTRACT_ALLOWED_SPECIFIER.test(specifier)) {
          push('contract_unexpected_import', path, 'Unexpected contract import: ' + specifier);
        }
      }
    }
  }));

  return summarize('m0Contract', 'M0 contract and ADR review', checks);
}

export function evaluateArchitectureReview(snapshot = {}) {
  const checks = [];
  const files = isPlainObject(snapshot.sourceFiles) ? snapshot.sourceFiles : {};
  const production = isPlainObject(snapshot.productionFiles) ? snapshot.productionFiles : {};

  checks.push(check('package-slices-pure-esm', 'Package slices keep core modules pure ESM and isolate Node-only adapters', ({ push }) => {
    if (Object.keys(files).length === 0) {
      push('missing_package_sources', 'packages/site-spec', 'Package source files must be inspected');
      return;
    }
    for (const [path, source] of Object.entries(files)) {
      const isAdapter = /(?:^|\/)(?:cli|demo|browser-evidence|repository|run-checks)\.mjs$/.test(path);
      if (isAdapter) {
        if (/\bfetch\s*\(/.test(source)) push('adapter_fetch', path, 'Node adapter must not call fetch');
        if (/\bimport\s*\(/.test(source)) push('adapter_dynamic_import', path, 'Node adapter must not dynamically import');
        for (const specifier of sourceImportSpecifiers(source)) {
          const allowed = specifier.startsWith('./') || specifier.startsWith('../') ||
            specifier.startsWith('node:') || (path.endsWith('ws9-compose/browser-evidence.mjs') && specifier === 'playwright');
          if (!allowed) push('adapter_unexpected_import', path, 'Unexpected adapter import: ' + specifier);
        }
        continue;
      }
      if (NODE_BUILTIN.test(source)) push('core_node_builtin', path, 'Package core module must not import Node built-ins');
      if (/\bfetch\s*\(/.test(source)) push('core_fetch', path, 'Package core module must not call fetch');
      if (/\bimport\s*\(/.test(source)) push('core_dynamic_import', path, 'Package core module must not dynamically import');
      if (DOM_GLOBAL.test(source)) push('core_dom_global', path, 'Package core module must not use DOM globals');
      for (const specifier of sourceImportSpecifiers(source)) {
        if (!CORE_ALLOWED_SPECIFIER.test(specifier) &&
            !['../../../../src/ws3-define/safety.mjs', '../ws6-implement/local-assets.mjs'].includes(specifier)) {
          push('core_unexpected_import', path, 'Unexpected package core import: ' + specifier);
        }
      }
    }
    for (const requiredSlice of ['ws5-implement', 'ws6-implement', 'ws7-implement', 'ws8-implement', 'ws9-compose', 'ws10-independent']) {
      if (!Object.keys(files).some(path => path.includes('/src/' + requiredSlice + '/'))) {
        push('missing_slice_source', 'packages/site-spec/src/' + requiredSlice, 'Expected implemented slice source is missing');
      }
    }
  }));

  checks.push(check('single-publishing-path-isolated', 'Legacy renderers, Worker and provisioning pipeline stay on the single existing path', ({ push }) => {
    for (const [path, source] of Object.entries(production)) {
      for (const forbidden of ['packages/site-spec', 'ws9-compose', 'ws10-independent', 'design-renderer']) {
        if (source.includes(forbidden)) push('production_imports_design', path, 'Production file must not import design slice: ' + forbidden);
      }
    }
    const renderer = production['site/render-site.mjs'] ?? '';
    for (const marker of ['export function normalizeSite', 'export function renderSite']) {
      if (!renderer.includes(marker)) push('legacy_renderer_export_missing', 'site/render-site.mjs', 'Legacy renderer export missing: ' + marker);
    }
    const bundle = production['site/render-site-bundle.mjs'] ?? '';
    if (!bundle.includes('export const BUNDLE_PATHS')) push('legacy_bundle_export_missing', 'site/render-site-bundle.mjs', 'Legacy bundle export missing: BUNDLE_PATHS');
    if (!/export\s+(?:async\s+)?function\s+renderSiteBundle\b/.test(bundle)) push('legacy_bundle_export_missing', 'site/render-site-bundle.mjs', 'Legacy bundle export missing: renderSiteBundle');
    if (!/export\s+(?:async\s+)?function\s+siteBundleApprovalSha256\b/.test(bundle)) push('legacy_bundle_export_missing', 'site/render-site-bundle.mjs', 'Legacy bundle export missing: siteBundleApprovalSha256');
    const worker = production['onboarding/worker.mjs'] ?? '';
    if (worker.length === 0) push('missing_worker_source', 'onboarding/worker.mjs', 'Worker source must be inspected');
    if (typeof snapshot.packageManifests === 'object') {
      for (const path of Object.keys(snapshot.packageManifests)) {
        if (!path.startsWith('packages/site-spec/')) push('unexpected_package_manifest', path, 'Unexpected package manifest outside the reviewed site-spec package');
      }
    }
  }));

  checks.push(check('contract-and-package-runner-boundary', 'Workspace entry points expose no new route, config or duplicate package surface', ({ push }) => {
    const present = isPlainObject(snapshot.present) ? snapshot.present : {};
    for (const path of WS10_REQUIRED_PATHS) {
      if (present[path] !== true) push('required_surface_missing', path, 'Required reviewed path is missing');
    }
    const sourceIndex = files['packages/site-spec/src/index.mjs'];
    const packageEntry = files['packages/site-spec/index.mjs'];
    if (typeof sourceIndex !== 'string' || !sourceIndex.includes("export * from './router.mjs'")) {
      push('package_entry_changed', 'packages/site-spec/src/index.mjs', 'Package source entry must keep the router export');
    }
    if (typeof packageEntry !== 'string' || !packageEntry.includes("export * from './src/index.mjs'")) {
      push('package_entry_changed', 'packages/site-spec/index.mjs', 'Package entry must keep the source re-export');
    }
    if (snapshot.packageJson && Object.hasOwn(snapshot.packageJson, 'workspaces')) {
      push('workspaces_added', 'package.json.workspaces', 'No npm workspaces may be added by the design milestone');
    }
  }));

  return summarize('architecture', 'Original architecture and package boundary review', checks);
}

function proofPageName(localPath) {
  if (localPath === 'index.html') return 'index';
  const match = /^(about|services|contact)\/index\.html$/.exec(localPath);
  return match ? match[1] : null;
}

function proofHasNoFakeContact(spec) {
  const text = JSON.stringify(spec);
  return !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/.test(text) &&
    !/mailto:/i.test(text) &&
    !/tel:/i.test(text);
}

export function evaluateProofSites(inputs = {}) {
  const specs = {
    nonprofit: inputs.nonprofit,
    'home-services': inputs.homeServices
  };
  const moduleExamples = inputs.moduleExamples;
  const browserEvidence = inputs.browserEvidence;
  const screenshots = isPlainObject(inputs.screenshots) ? inputs.screenshots : {};

  const composed = {};
  for (const definition of WS10_PROOF_SPECS) {
    const spec = specs[definition.id];
    try {
      const validation = ws9.validateWs9Spec(spec, { scopeKey: definition.scopeKey });
      const bundle = ws9.composeWs9Site(spec, {
        scopeKey: definition.scopeKey,
        origin: definition.origin
      });
      const repeat = ws9.composeWs9Site(spec, {
        scopeKey: definition.scopeKey,
        origin: definition.origin
      });
      composed[definition.id] = { definition, spec, validation, bundle, repeat, error: null };
    } catch (caught) {
      composed[definition.id] = { definition, spec, error: caught };
    }
  }

  const checks = [];

  checks.push(check('module-examples-complete', 'Generated module examples cover all ten original variants and validate cleanly', ({ push }) => {
    if (!moduleExamples) {
      push('missing_module_examples', 'module-examples.json', 'Module examples fixture is unavailable');
      return;
    }
    const result = ws9.validateWs9ModuleExamples(moduleExamples);
    if (!result.ok) {
      for (const entry of result.errors) push(entry.code || 'module_examples_invalid', entry.path || 'module-examples', entry.message || 'Module examples failed validation');
    }
    if (moduleExamples.variantCount !== 10) push('module_example_count', 'module-examples.variantCount', 'Expected 10 module variants');
    if (JSON.stringify(moduleExamples.variantIds) !== JSON.stringify([...ws9.WS9_SUPPORTED_MODULE_IDS])) {
      push('module_example_ids', 'module-examples.variantIds', 'Variant ids must match the reviewed WS9 variant order');
    }
  }));

  checks.push(check('fixture-markup-safety', 'Proof and example source fixtures contain no unsafe markup or secrets', ({ push }) => {
    const entries = [
      ['fixtures/proof-nonprofit.json', specs.nonprofit],
      ['fixtures/proof-home-services.json', specs['home-services']],
      ['fixtures/module-examples.json', moduleExamples]
    ];
    for (const [path, value] of entries) {
      if (value === undefined) {
        push('missing_fixture', path, 'Fixture is unavailable');
        continue;
      }
      const scan = scanFixtureMarkup(value, { path });
      for (const finding of scan.errors) push(finding.code, finding.path, finding.message);
    }
  }));

  checks.push(check('browser-evidence-committed', 'Committed browser evidence and screenshot hashes verify at 375/768/1440 with zero failures', ({ push }) => {
    if (!browserEvidence || typeof browserEvidence !== 'object') {
      push('missing_browser_evidence', 'browser-evidence.json', 'Committed browser evidence is unavailable');
      return;
    }
    if (browserEvidence.schema !== 'launch-and-own/ws9-browser-evidence' || browserEvidence.version !== 1) {
      push('invalid_browser_evidence_schema', 'browser-evidence.json', 'Unexpected browser evidence schema/version');
    }
    if (browserEvidence.ok !== true) push('browser_evidence_failed', 'browser-evidence.json.ok', 'Browser evidence is not ok');
    if (JSON.stringify(browserEvidence.viewports?.map(entry => entry.width)) !== JSON.stringify(WS10_VIEWPORTS)) {
      push('browser_viewports_changed', 'browser-evidence.json.viewports', 'Browser viewports must remain 375/768/1440');
    }
    const summary = browserEvidence.summary ?? {};
    if (summary.caseCount !== 15 || summary.passed !== 15 || summary.failed !== 0 || summary.screenshotCount !== 15) {
      push('browser_summary_mismatch', 'browser-evidence.json.summary', 'Browser evidence summary must show 15/15 cases and screenshots');
    }
    if (JSON.stringify(summary.pagesPerSite) !== JSON.stringify({ nonprofit: 1, 'home-services': 4 })) {
      push('browser_pages_per_site_changed', 'browser-evidence.json.summary.pagesPerSite', 'Browser page counts changed');
    }
    const results = Array.isArray(browserEvidence.results) ? browserEvidence.results : [];
    if (results.length !== 15) push('browser_result_count', 'browser-evidence.json.results', 'Expected 15 browser results');
    const expected = new Map();
    for (const [site, entry] of Object.entries(composed)) {
      for (const page of entry.bundle?.exportManifest.pages ?? []) {
        const slug = page.localPath === 'index.html'
          ? 'index'
          : page.localPath.replace(/\/index\.html$/, '').replace(/\//g, '-');
        for (const { width, height } of ws9.WS9_VIEWPORTS) {
          const key = JSON.stringify([site, page.page, width]);
          expected.set(key, {
            urlPath: page.urlPath,
            height,
            screenshot: 'screenshots/' + site + '/' + slug + '-' + width + '.png'
          });
        }
      }
    }
    for (const result of results) {
      const label = String(result.site) + '/' + String(result.page) + '/' + String(result.width);
      const key = JSON.stringify([result.site, result.page, result.width]);
      const target = expected.get(key);
      expected.delete(key);
      if (!target || result.urlPath !== target.urlPath ||
          result.height !== target.height || result.screenshot !== target.screenshot) {
        push('browser_case_mismatch', label, 'Unexpected, repeated or mismatched browser case or screenshot');
      }
      if (result.passed !== true) push('browser_case_failed', label, 'Browser case did not pass');
      for (const [name, value] of Object.entries(result.checks ?? {})) {
        if (value !== true) push('browser_check_failed', label + '.' + name, 'Browser check failed: ' + name);
      }
      if (!result.measurements || result.measurements.scrollWidth > result.measurements.innerWidth) {
        push('browser_overflow', label, 'Browser measurement shows horizontal overflow');
      }
      for (const field of ['consoleErrors', 'pageErrors', 'requestFailures', 'externalRequests']) {
        if (!Array.isArray(result[field]) || result[field].length !== 0) {
          push('browser_runtime_error', label + '.' + field, field + ' must be empty');
        }
      }
      if (result.keyboard?.skipActivation?.hash !== '#main') push('browser_keyboard_skip', label, 'Skip link activation must target #main');
      if (result.keyboard?.focusRing?.outlineStyle !== 'solid' || Number.parseFloat(result.keyboard?.focusRing?.outlineWidth) < 2) {
        push('browser_focus_ring', label, 'Keyboard focus ring must be visible');
      }
      if (result.keyboard?.faq?.applicable && (result.keyboard.faq.opened !== true || result.keyboard.faq.closed !== true)) {
        push('browser_keyboard_faq', label, 'FAQ disclosure must open and close by keyboard');
      }
      if (result.reducedMotion?.matches !== true || result.reducedMotion?.allZero !== true || result.reducedMotion?.activeAnimations !== 0) {
        push('browser_reduced_motion', label, 'Reduced motion evidence must show zero animation/transition duration');
      }
      if (typeof result.screenshot !== 'string' || !result.screenshot.startsWith('screenshots/')) {
        push('browser_screenshot_path', label, 'Screenshot path must be relative under screenshots/');
        continue;
      }
      const shot = screenshots[result.screenshot];
      if (!shot) {
        push('browser_screenshot_missing', result.screenshot, 'Screenshot file is missing');
      } else {
        if (shot.bytes !== result.screenshotBytes) push('browser_screenshot_bytes', result.screenshot, 'Screenshot byte count mismatch');
        if (shot.sha256 !== result.screenshotSha256) push('browser_screenshot_hash', result.screenshot, 'Screenshot SHA-256 mismatch');
        if (!HEX64.test(result.screenshotSha256 ?? '') || result.screenshotBytes <= 10000) {
          push('browser_screenshot_invalid', result.screenshot, 'Screenshot hash/byte record is invalid');
        }
      }
    }
    if (expected.size) push('browser_cases_missing', 'browser-evidence.json.results', 'Missing composed page or viewport cases');
  }));

  const proofSummaries = {};
  for (const definition of WS10_PROOF_SPECS) {
    const entry = composed[definition.id];
    const prefix = 'proof-' + definition.id;
    const bundle = entry.bundle;
    const summary = {
      id: definition.id,
      ok: false,
      expectedLocalAssetCount: definition.expectedLocalAssets,
      expectedPages: definition.expectedPages,
      pageCount: 0,
      fileCount: 0,
      specDigest: null,
      approvalDigest: null,
      mode: null,
      preset: null,
      colorMode: null,
      density: null,
      branding: null,
      brandName: null,
      composition: null,
      localAssets: { count: 0, items: [] },
      files: [],
      pages: [],
      markup: { pageCount: 0, nonHtmlCount: 0, errorCount: 0 },
      evidenceMatched: false
    };
    proofSummaries[definition.id] = summary;

    checks.push(check(prefix + '-composition', definition.id + ' proof composes deterministically and satisfies WS2/WS3/WS5/WS9 validation', ({ push }) => {
      if (entry.error) {
        push('proof_composition_failed', definition.id, entry.error instanceof Error ? entry.error.message : 'WS9 composition failed');
        return;
      }
      const { validation, bundle: site, repeat, spec } = entry;
      if (!validation.ok) {
        for (const finding of validation.errors) push(finding.code || 'proof_validation_failed', finding.path || definition.id, finding.message || 'Proof validation failed');
      }
      if (!site.ok) push('proof_bundle_not_ok', definition.id, 'WS9 composition did not report ok');
      if (JSON.stringify(site) !== JSON.stringify(repeat)) push('proof_not_deterministic', definition.id, 'Repeated composition differs');
      if (site.renderResult.pages.length !== definition.expectedPages) {
        push('proof_page_count_mismatch', definition.id, 'Expected ' + definition.expectedPages + ' pages');
      }
      if (site.files.length !== definition.expectedFiles) {
        push('proof_file_count_mismatch', definition.id, 'Expected ' + definition.expectedFiles + ' output files');
      }
      if (site.localAssets.count !== definition.expectedLocalAssets) {
        push('proof_asset_count_mismatch', definition.id, 'Expected ' + definition.expectedLocalAssets + ' local CSS asset records');
      }
      if (site.exportManifest.pageCount !== definition.expectedPages) push('proof_export_page_count', definition.id, 'Export manifest page count mismatch');
      if (JSON.stringify(site).includes(definition.scopeKey)) push('proof_scope_key_leak', definition.id, 'Opaque scopeKey leaked into proof output');
      const renderCheck = ws9.validateWs9RenderResult(site.renderResult, { spec, scopeKey: definition.scopeKey });
      if (!renderCheck.ok) {
        for (const finding of renderCheck.errors) push(finding.code || 'proof_render_invalid', definition.id, finding.message || 'Render result validation failed');
      }
      const ws9ExportCheck = ws9.validateWs9ExportManifest(site.exportManifest, { spec, pages: site.renderResult.pages });
      if (!ws9ExportCheck.ok) {
        for (const finding of ws9ExportCheck.errors) push(finding.code || 'proof_export_invalid', definition.id, finding.message || 'Export manifest validation failed');
      }
      const frozenExportCheck = validateExportManifest(site.exportManifest, { pages: site.renderResult.pages });
      if (!frozenExportCheck.ok) {
        for (const finding of frozenExportCheck.errors) push(finding.code || 'proof_frozen_export_invalid', definition.id, finding.message || 'Frozen WS3 export validation failed');
      }
      if (site.composition.usedOriginalVariants.length !== 9 ||
        !ws9.WS9_PROOF_POLICY.requiredSharedComponents.every(id => site.composition.usedOriginalVariants.includes(id))) {
        push('proof_component_coverage', definition.id, 'Proof must use all nine shared non-testimonial original variants');
      }
      for (const repeated of definition.expectedRepeatedModuleIds) {
        if (!site.composition.repeatedModuleIds.includes(repeated)) {
          push('proof_repetition_missing', definition.id, 'Expected repeated module missing: ' + repeated);
        }
      }
      for (const omitted of definition.expectedOmitted) {
        if (!site.composition.omittedOriginalVariants.includes(omitted)) {
          push('proof_omission_missing', definition.id, 'Expected omitted module missing: ' + omitted);
        }
      }
      if (site.composition.repeatedInstances.length === 0) push('proof_no_repeated_instances', definition.id, 'Expected explicit repeated instance evidence');
      if (!isPlainObject(site.exportManifest.provenance) || site.exportManifest.provenance.assetStatus !== 'none') {
        push('proof_provenance_changed', definition.id, 'Provenance must record assetStatus none');
      }
      const provenanceText = JSON.stringify(site.exportManifest.provenance ?? {});
      for (const forbidden of [spec.name, spec.tagline, definition.scopeKey]) {
        if (forbidden && provenanceText.includes(forbidden)) push('proof_provenance_leak', definition.id, 'Provenance leaked copy or scopeKey');
      }

      summary.ok = true;
      summary.pageCount = site.renderResult.pages.length;
      summary.fileCount = site.files.length;
      summary.specDigest = site.exportManifest.specDigest;
      summary.approvalDigest = site.exportManifest.approvalDigest;
      summary.mode = site.mode;
      summary.preset = site.preset;
      summary.colorMode = site.colorMode;
      summary.density = site.density;
      summary.branding = site.branding;
      summary.brandName = site.brandName;
      summary.composition = {
        moduleOrder: site.composition.moduleOrder,
        pageOrders: site.composition.pageOrders,
        repeatedModuleIds: site.composition.repeatedModuleIds,
        repeatedInstances: site.composition.repeatedInstances,
        omittedOriginalVariants: site.composition.omittedOriginalVariants,
        usedOriginalVariants: site.composition.usedOriginalVariants
      };
      summary.localAssets = { count: site.localAssets.count, items: site.localAssets.items };
      summary.files = site.files.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      }));
      summary.pages = site.exportManifest.pages.map(page => ({
        page: page.page,
        urlPath: page.urlPath,
        localPath: page.localPath,
        sha256: page.sha256,
        bytes: page.bytes
      }));
    }));

    checks.push(check(prefix + '-markup-and-accessibility', definition.id + ' proof pages and artifacts contain no unsafe markup and keep accessibility CSS markers', ({ push }) => {
      if (entry.error || !bundle) {
        push('proof_unavailable', definition.id, 'Proof bundle is unavailable for markup inspection');
        return;
      }
      const { spec } = entry;
      const appearance = resolveAppearance({
        preset: bundle.preset,
        colorMode: bundle.colorMode,
        density: bundle.density,
        branding: bundle.branding
      });
      const rootId = bundle.renderResult.slots.root.instanceId;
      const pageNames = [];
      let pageErrors = 0;
      for (const page of bundle.renderResult.pages) {
        const localPath = page.path.replace(/^public\//, '');
        const currentPage = proofPageName(localPath);
        pageNames.push(currentPage);
        const scan = scanUnsafeMarkup(page.html, {
          path: page.path,
          spec,
          plan: bundle.renderResult.slots,
          layout: bundle.mode,
          currentPage,
          validateLinks: true,
          allowMailto: false,
          instanceId: rootId,
          allowedVars: appearance.cssVars
        });
        pageErrors += scan.errorCount;
        for (const finding of scan.errors) push(finding.code, finding.path, finding.message);
        const css = bundle.renderResult.stylesheet.content;
        const hasStyle = page.html.includes('rel="stylesheet"');
        const reduceMotion = /@media \(prefers-reduced-motion: reduce\)/.test(css);
        if (!hasStyle || !reduceMotion || !css.includes(':focus-visible') ||
          !css.includes('@media (max-width: 640px)') ||
          !css.includes('@media (min-width: 720px)') ||
          !css.includes('@media (min-width: 1024px)') ||
          !css.includes('min-height: var(--lo-density-touch-target)') ||
          !css.includes('--lo-motion-reduced-duration')) {
          push('proof_accessibility_css_missing', page.path, 'Proof page is missing required focus, reduced-motion, responsive or touch-target CSS');
        }
        if ((page.html.match(/<h1\b/g) || []).length !== 1 ||
          (page.html.match(/<main\b/g) || []).length !== 1 ||
          (page.html.match(/<header\b/g) || []).length !== 1 ||
          (page.html.match(/<footer\b/g) || []).length !== 1) {
          push('proof_landmark_heading_mismatch', page.path, 'Proof page must have one h1, header, main and footer');
        }
        if (!page.html.includes('<a class="lo-skip" href="#main">Skip to content</a>')) {
          push('proof_skip_link_missing', page.path, 'Proof page must keep the #main skip link');
        }
        if (/mailto:/i.test(page.html) || /tel:/i.test(page.html) ||
          /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/.test(page.html) ||
          /<blockquote\b/i.test(page.html) || /what people say/i.test(page.html) ||
          /<a\b[^>]*\bhref="https?:/i.test(page.html)) {
          push('proof_contact_or_testimonial_content', page.path, 'Proof page contains forbidden contact or testimonial content');
        }
      }
      if (!bundle.renderResult.pages.some(page => page.html.includes(ws9.WS9_PROOF_POLICY.safeContactFallback))) {
        push('proof_safe_contact_fallback_missing', definition.id, 'Proof must render the honest contact placeholder');
      }
      for (const file of bundle.files) {
        if (file.contentType === 'text/html; charset=utf-8') continue;
        const scan = scanNonHtmlArtifact(file.content, { path: file.path });
        for (const finding of scan.errors) push(finding.code, finding.path, finding.message);
      }
      summary.markup = {
        pageCount: bundle.renderResult.pages.length,
        nonHtmlCount: Math.max(0, bundle.files.length - bundle.renderResult.pages.length),
        errorCount: pageErrors
      };
      summary.pageNames = pageNames;
    }));

    checks.push(check(prefix + '-browser-evidence-binding', definition.id + ' proof digests, pages and files bind exactly to committed browser evidence', ({ push }) => {
      if (entry.error || !bundle) {
        push('proof_unavailable', definition.id, 'Proof bundle is unavailable for evidence binding');
        return;
      }
      if (!browserEvidence || !Array.isArray(browserEvidence.proofs)) {
        push('browser_evidence_unavailable', definition.id, 'Browser evidence proofs are unavailable');
        return;
      }
      const evidenceProof = browserEvidence.proofs.find(proof => proof.id === definition.id);
      if (!evidenceProof) {
        push('browser_proof_missing', definition.id, 'Committed browser evidence is missing proof ' + definition.id);
        return;
      }
      const { bundle: site } = entry;
      const expectedFields = {
        mode: site.mode,
        preset: site.preset,
        colorMode: site.colorMode,
        density: site.density,
        branding: site.branding,
        brandName: site.brandName,
        specDigest: site.exportManifest.specDigest,
        approvalDigest: site.exportManifest.approvalDigest,
        moduleOrder: site.composition.moduleOrder,
        repeatedModuleIds: site.composition.repeatedModuleIds,
        omittedOriginalVariants: site.composition.omittedOriginalVariants,
        localAssetCount: site.localAssets.count
      };
      for (const [field, expected] of Object.entries(expectedFields)) {
        if (JSON.stringify(evidenceProof[field]) !== JSON.stringify(expected)) {
          push('browser_evidence_stale_field', definition.id + '.' + field, 'Browser evidence field is stale or substituted: ' + field);
        }
      }
      const evidencePages = JSON.stringify(evidenceProof.pages);
      const expectedPages = JSON.stringify(site.exportManifest.pages.map(page => ({
        page: page.page,
        urlPath: page.urlPath,
        localPath: page.localPath,
        sha256: page.sha256,
        bytes: page.bytes
      })));
      if (evidencePages !== expectedPages) push('browser_evidence_stale_pages', definition.id + '.pages', 'Browser evidence page digests are stale or substituted');
      const evidenceFiles = JSON.stringify(evidenceProof.files);
      const expectedFiles = JSON.stringify(site.files.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      })));
      if (evidenceFiles !== expectedFiles) push('browser_evidence_stale_files', definition.id + '.files', 'Browser evidence file digests are stale or substituted');
      summary.evidenceMatched = true;
    }));
  }

  for (const definition of WS10_PROOF_SPECS) {
    const related = checks.filter(entry => entry.id.startsWith('proof-' + definition.id + '-'));
    proofSummaries[definition.id].ok = related.length === 3 && related.every(entry => entry.ok);
  }

  checks.push(check('proof-distinction-and-no-fabrication', 'Both proofs share the same components yet stay visibly distinct with no fabricated contact or testimonials', ({ push }) => {
    const nonprofit = composed.nonprofit.bundle;
    const home = composed['home-services'].bundle;
    if (!nonprofit || !home) {
      push('proofs_unavailable', 'proofSites', 'Both proof bundles are required for distinction checks');
      return;
    }
    for (const [id, entry] of Object.entries(composed)) {
      const spec = entry.spec;
      if (!spec || !proofHasNoFakeContact(spec)) {
        push('proof_fake_contact_in_spec', id, 'Proof spec must not contain email/mailto/tel contact details');
      }
      if (spec?.contactEmail && String(spec.contactEmail).length > 0) {
        push('proof_contact_email_set', id, 'Proof specs must omit contactEmail');
      }
      if ((spec?.modules ?? []).some(module => module.id === 'testimonials.quote-grid')) {
        push('proof_testimonials_present', id, 'Proof specs must omit testimonials.quote-grid');
      }
    }
    if (JSON.stringify(nonprofit.composition.usedOriginalVariants) !== JSON.stringify(ws9.WS9_PROOF_POLICY.requiredSharedComponents) ||
      JSON.stringify(home.composition.usedOriginalVariants) !== JSON.stringify(ws9.WS9_PROOF_POLICY.requiredSharedComponents)) {
      push('proof_shared_components_mismatch', 'proofSites', 'Both proofs must use the same nine original components');
    }
    for (const field of ['preset', 'colorMode', 'density']) {
      if (nonprofit[field] === home[field]) push('proof_not_distinct_' + field, 'proofSites', 'Proof sites must differ in ' + field);
    }
    if (JSON.stringify(nonprofit.branding) === JSON.stringify(home.branding)) push('proof_brand_not_distinct', 'proofSites', 'Proof brands must differ');
    if (JSON.stringify(nonprofit.composition.pageOrders.index) === JSON.stringify(home.composition.pageOrders.index)) {
      push('proof_order_not_distinct', 'proofSites', 'Proof index page order must differ');
    }
    if (nonprofit.renderResult.pages[0].html === home.renderResult.pages[0].html) {
      push('proof_html_not_distinct', 'proofSites', 'Proof output must be visibly distinct');
    }
    if (nonprofit.exportManifest.specDigest === home.exportManifest.specDigest ||
      nonprofit.renderResult.digest === home.renderResult.digest) {
      push('proof_digests_not_distinct', 'proofSites', 'Proof spec and approval digests must differ');
    }
    if (!nonprofit.appearance?.contrastPasses || !home.appearance?.contrastPasses) {
      push('proof_contrast_failed', 'proofSites', 'Both proofs must pass WCAG AA contrast');
    }
    if (nonprofit.renderResult.pages.length !== 1 || home.renderResult.pages.length !== 4) {
      push('proof_layout_counts_changed', 'proofSites', 'Nonprofit must be single-page and home-services multi-page');
    }
  }));

  return summarize('proofSites', 'Independent proof-site composition, markup and browser-evidence review', checks, {
    proofs: proofSummaries,
    examples: {
      variantCount: moduleExamples?.variantCount ?? 0,
      variantIds: moduleExamples?.variantIds ?? []
    },
    browserEvidence: {
      schema: browserEvidence?.schema ?? null,
      ok: browserEvidence?.ok ?? false,
      caseCount: browserEvidence?.summary?.caseCount ?? 0,
      passed: browserEvidence?.summary?.passed ?? 0,
      failed: browserEvidence?.summary?.failed ?? 0
    }
  });
}

export function sectionCounts(section) {
  const checks = Array.isArray(section?.checks) ? section.checks : [];
  const failedChecks = checks.filter(entry => !entry.ok);
  return Object.freeze({
    ok: section?.ok === true,
    checkCount: checks.length,
    passed: checks.length - failedChecks.length,
    failed: failedChecks.length,
    failedCheckIds: Object.freeze(failedChecks.map(entry => entry.id))
  });
}

export function buildReviewReport({ snapshot = {}, proofInputs = {}, checkEvidence = null, requireCheckEvidence = false } = {}) {
  const m0Contract = evaluateM0ContractReview(snapshot);
  const architecture = evaluateArchitectureReview(snapshot);
  const licenses = evaluateLicenseReview(snapshot);
  const dependenciesAndSecurity = evaluateDependencySecurityReview(snapshot);
  const proofSites = evaluateProofSites({
    nonprofit: proofInputs.nonprofit,
    homeServices: proofInputs.homeServices,
    moduleExamples: proofInputs.moduleExamples,
    browserEvidence: snapshot.browserEvidence,
    screenshots: snapshot.screenshots
  });
  const assets = evaluateAssetManifestReview(snapshot, proofSites);
  let checkEvidenceSection;
  if (checkEvidence === null || checkEvidence === undefined) {
    checkEvidenceSection = Object.freeze({
      id: 'checkEvidence',
      title: 'Required repository check evidence',
      ok: !requireCheckEvidence,
      status: requireCheckEvidence ? 'checks-missing' : 'not-provided',
      checkCount: 0,
      passed: 0,
      failed: requireCheckEvidence ? 1 : 0,
      checks: Object.freeze(requireCheckEvidence
        ? [Object.freeze({
          id: 'required-check-evidence-present',
          title: 'Required check evidence is attached to the proof',
          ok: false,
          findings: Object.freeze([error('check_evidence_missing', 'checkEvidence', 'Integration proof requires passing check evidence')])
        })]
        : []),
      errors: Object.freeze(requireCheckEvidence
        ? [error('check_evidence_missing', 'checkEvidence', 'Integration proof requires passing check evidence')]
        : []),
      summary: null
    });
  } else {
    const validation = validateCheckEvidence(checkEvidence, snapshot.commit ?? '');
    const passed = validation.ok && checkEvidence?.ok === true;
    checkEvidenceSection = Object.freeze({
      id: 'checkEvidence',
      title: 'Required repository check evidence',
      ok: passed,
      commit: checkEvidence?.commit ?? null,
      status: passed ? 'checks-passed' : 'checks-failed',
      checkCount: checkEvidence?.checks?.length ?? 0,
      passed: validation.summary.passed,
      failed: validation.summary.failed + validation.errors.length,
      checks: Object.freeze((checkEvidence?.checks ?? []).map(entry => Object.freeze({
        id: entry.id,
        title: entry.command,
        ok: entry.status === 'passed' || entry.status === 'skipped',
        findings: entry.status === 'passed' || entry.status === 'skipped'
          ? Object.freeze([])
          : Object.freeze([error('check_failed', entry.id, entry.reason || 'Check failed')])
      }))),
      errors: validation.errors,
      summary: validation.summary
    });
  }
  const sections = Object.freeze({
    m0Contract,
    architecture,
    licenses,
    dependenciesAndSecurity,
    assets,
    proofSites,
    checkEvidence: checkEvidenceSection
  });
  const sectionSummaries = Object.fromEntries(Object.entries(sections).map(([name, section]) => [name, sectionCounts(section)]));
  const failedSections = Object.entries(sectionSummaries).filter(([, value]) => !value.ok).map(([name]) => name);
  const failedCheckIds = Object.entries(sectionSummaries).flatMap(([sectionName, value]) =>
    value.failedCheckIds.map(checkId => sectionName + '.' + checkId)
  );
  const sectionList = Object.values(sectionSummaries);
  const report = {
    commit: snapshot.commit ?? null,
    schema: WS10_REVIEW_REPORT_SCHEMA,
    version: WS10_REVIEW_REPORT_VERSION,
    notice: WS10_PROOF_NOTICE,
    areas: WS10_REVIEW_AREAS,
    ok: failedSections.length === 0,
    sections,
    summary: {
      sectionCount: sectionList.length,
      passedSections: sectionList.length - failedSections.length,
      failedSections: failedSections.length,
      failedSectionIds: failedSections,
      checkCount: sectionList.reduce((total, entry) => total + entry.checkCount, 0),
      passedChecks: sectionList.reduce((total, entry) => total + entry.passed, 0),
      failedChecks: sectionList.reduce((total, entry) => total + entry.failed, 0),
      failedCheckIds
    }
  };
  const secrets = validateNoSecrets(report, { path: 'reviewReport' });
  if (!secrets.ok) {
    report.ok = false;
    report.summary.failedSections = report.summary.sectionCount;
    report.summary.failedSectionIds = [...report.summary.failedSectionIds, 'secretScan'];
    report.summary.failedChecks += secrets.errors.length;
    report.secretFindings = secrets.errors;
  }
  return Object.freeze(report);
}
