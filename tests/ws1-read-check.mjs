// WS1-READ verification.
//
// Keeps the read-only baseline honest against the real repository: every cited
// path/export/test exists, spec limits and renderer output match the captured
// fixture, preview security invariants still hold, and the proposed ADR stays
// linked to its evidence. No provider call, no route, no shared-file mutation.
//
// Run: node --test tests/ws1-read-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws1read from '../src/ws1-read/index.mjs';
import {
  BASELINE_VERSION,
  BASELINE_DATE,
  BASELINE_COMMIT,
  HUB_ISSUE,
  EVIDENCE_FIXTURE,
  REPRESENTATIVE_FIXTURE,
  REPRESENTATIVE_INPUT,
  SCOPE,
  SITE_SPEC,
  RENDER_PIPELINE,
  IMPORT_EXPORT,
  PREVIEW_BOUNDARIES,
  COMPATIBILITY_RISKS,
  EXISTING_TESTS,
  OWNERSHIP,
  ADR,
  findPreview,
  findRisk,
  findTest,
  summarizeBaseline,
  renderMarkdownSummary
} from '../src/ws1-read/baseline.mjs';
import { normalizeSite, renderSite } from '../site/render-site.mjs';
import { BUNDLE_PATHS, renderSiteBundle, siteBundleApprovalSha256 } from '../site/render-site-bundle.mjs';
import { prepareLocalPreview } from '../scripts/export-preview.mjs';
import {
  MAX_ZIP_BYTES,
  MAX_SITE_BYTES,
  MAX_FILE_BYTES,
  MAX_SITE_FILES,
  isSitePath,
  contentType
} from '../onboarding/website-zip.mjs';
import {
  SCRIPT_FREE_SITE_CSP,
  scriptFreePreviewHeaders,
  isolatePreview,
  previewResponse,
  previewCredentialKeys
} from '../imported/preview.mjs';
import { validateToolCall } from '../integration/tool-contract.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const text = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(text(path));
const evidence = json(EVIDENCE_FIXTURE);
const representative = json(REPRESENTATIVE_FIXTURE);
const packageJson = json('package.json');
const workflow = text('.github/workflows/test.yml');

const SOURCE_EXPORT = name => ({
  declaration: new RegExp('export\\s+(?:async\\s+)?(?:function|const|let|class|var)\\s+' + name + '\\b'),
  list: new RegExp('export\\s*\\{[^}]*\\b' + name + '\\b[^}]*\\}')
});
function hasExport(path, name) {
  const source = text(path);
  if (name === 'default') return /export\s+default\b/.test(source);
  const patterns = SOURCE_EXPORT(name);
  return patterns.declaration.test(source) || patterns.list.test(source);
}

test('baseline metadata is versioned, dated and anchored to a commit and hub', () => {
  assert.equal(BASELINE_VERSION, 1);
  assert.match(BASELINE_DATE, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(BASELINE_COMMIT, /^[a-f0-9]{40}$/);
  assert.equal(HUB_ISSUE, 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313');
  assert.equal(evidence.v, BASELINE_VERSION);
  assert.equal(evidence.recordedAt, BASELINE_DATE);
  assert.equal(evidence.baselineCommit, BASELINE_COMMIT);
  assert.equal(evidence.hub, HUB_ISSUE);
  assert.equal(representative.v, 1);
  assert.equal(representative.recordedAt, BASELINE_DATE);
  assert.equal(existsSync(join(ROOT, REPRESENTATIVE_INPUT)), true);
  assert.equal(existsSync(join(ROOT, EVIDENCE_FIXTURE)), true);
  assert.equal(existsSync(join(ROOT, REPRESENTATIVE_FIXTURE)), true);
  assert.equal(SCOPE.own.includes('docs/contracts/WS1-READ.md'), true);
  assert.ok(!SCOPE.own.includes('package.json'), 'scope must not claim shared package.json');
  for (const path of SCOPE.notTouched) {
    assert.equal(existsSync(join(ROOT, path)), true, 'notTouched path missing: ' + path);
  }
});

test('WS1-READ module is pure data: no node:* or provider imports, no Worker wiring', () => {
  const dir = join(ROOT, 'src/ws1-read');
  const files = readdirSync(dir).filter(name => name.endsWith('.mjs'));
  assert.ok(files.length >= 2);
  for (const name of files) {
    const source = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, name + ' must not import node builtins');
    assert.doesNotMatch(source, /\bfrom\s+['"]\.\.\//, name + ' must not import runtime modules');
    assert.doesNotMatch(source, /\bimport\s*\(/, name + ' must not dynamically import');
  }
  const worker = text('onboarding/worker.mjs');
  assert.doesNotMatch(worker, /ws1-read/, 'worker must not import WS1-READ');
  const wiringFree = ['onboarding/wrangler.jsonc', 'distribution/release-matrix.json'];
  for (const path of wiringFree) assert.doesNotMatch(text(path), /ws1-read/, path + ' must not mention WS1-READ');
});

test('every cited module, export, consumer, preview entry and test exists', () => {
  for (const module of RENDER_PIPELINE.modules) {
    assert.equal(existsSync(join(ROOT, module.path)), true, module.path);
    for (const name of module.exports) assert.ok(hasExport(module.path, name), module.path + ' missing export ' + name);
    for (const testPath of module.tests) assert.equal(existsSync(join(ROOT, testPath)), true, testPath);
    for (const imported of module.imports) assert.equal(existsSync(join(ROOT, imported)), true, imported);
  }
  for (const consumer of RENDER_PIPELINE.consumers) {
    assert.equal(existsSync(join(ROOT, consumer.path)), true, consumer.path);
    assert.ok(consumer.role.length > 10, consumer.path + ' needs a role');
    for (const testPath of consumer.tests) assert.equal(existsSync(join(ROOT, testPath)), true, testPath);
  }
  for (const group of ['generated', 'zipImport', 'importedEditing']) {
    assert.ok(IMPORT_EXPORT[group], 'missing import/export group ' + group);
  }
  for (const step of IMPORT_EXPORT.zipImport.chain) {
    assert.equal(existsSync(join(ROOT, step.path)), true, step.path);
  }
  for (const module of IMPORT_EXPORT.importedEditing.modules) {
    assert.equal(existsSync(join(ROOT, module.path)), true, module.path);
    for (const name of module.exports) assert.ok(hasExport(module.path, name), module.path + ' missing export ' + name);
  }
  for (const path of IMPORT_EXPORT.zipImport.contracts) assert.equal(existsSync(join(ROOT, path)), true, path);
  for (const preview of PREVIEW_BOUNDARIES) {
    assert.ok(preview.id && preview.entry && preview.origin && preview.serves && preview.headers && preview.credentials && preview.approvalBinding);
    for (const testPath of preview.tests) assert.equal(existsSync(join(ROOT, testPath)), true, testPath);
    const paths = preview.entry.match(/[\w./-]+\.mjs/g) ?? [];
    assert.ok(paths.length > 0, preview.id + ' entry must cite a module path');
    for (const path of paths) assert.equal(existsSync(join(ROOT, path)), true, preview.id + ' missing ' + path);
  }
  for (const risk of COMPATIBILITY_RISKS) {
    assert.ok(['high', 'medium', 'low'].includes(risk.severity), risk.id);
    assert.ok(risk.summary.length > 20 && risk.impact.length > 30, risk.id);
    assert.ok(Array.isArray(risk.evidence) && risk.evidence.length > 0, risk.id);
    for (const path of risk.evidence) {
      assert.equal(existsSync(join(ROOT, path)), true, risk.id + ' missing evidence ' + path);
    }
  }
  for (const entry of OWNERSHIP.outside) {
    assert.ok(entry.issue && entry.owner && entry.owns && entry.boundary, 'incomplete ownership entry');
  }
});

test('every recorded existing test exists and still contains tests', () => {
  assert.ok(EXISTING_TESTS.length >= 20);
  assert.equal(new Set(EXISTING_TESTS.map(entry => entry.path)).size, EXISTING_TESTS.length);
  for (const entry of EXISTING_TESTS) {
    assert.equal(existsSync(join(ROOT, entry.path)), true, entry.path);
    const source = text(entry.path);
    assert.match(source, /\b(?:test|it)\s*\(/, entry.path + ' has no test cases');
    assert.ok(entry.covers.length > 15, entry.path);
  }
});

test('site spec fields, limits, themes and defaults match normalizeSite', () => {
  const fields = Object.fromEntries(SITE_SPEC.fields.map(field => [field.name, field]));
  assert.deepEqual(Object.keys(fields), ['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']);

  for (const theme of fields.theme.values) {
    assert.equal(normalizeSite({ name: 'Studio', theme }).theme, theme);
  }
  assert.equal(fields.theme.values.length, 4);
  assert.throws(() => normalizeSite({ name: 'Studio', theme: 'neon' }));

  assert.equal(normalizeSite({ name: '  New   Studio  ' }).name, 'New Studio');
  assert.throws(() => normalizeSite({ name: '' }));
  assert.throws(() => normalizeSite({ name: 'N'.repeat(fields.name.maxChars + 1) }));
  assert.equal(normalizeSite({ name: 'Studio' }).tagline, fields.tagline.defaultValue);
  assert.throws(() => normalizeSite({ name: 'Studio', tagline: 'T'.repeat(fields.tagline.maxChars + 1) }));
  assert.equal(normalizeSite({ name: 'Studio' }).about, fields.about.defaultValue);
  assert.throws(() => normalizeSite({ name: 'Studio', about: 'A'.repeat(fields.about.maxChars + 1) }));

  const services = normalizeSite({ name: 'Studio', services: 'One\nTwo\n\nThree' });
  assert.deepEqual(services.services, ['One', 'Two', 'Three']);
  assert.throws(() => normalizeSite({
    name: 'Studio',
    services: Array.from({ length: fields.services.maxItems + 1 }, (_, i) => 'Service ' + i)
  }));
  assert.throws(() => normalizeSite({
    name: 'Studio', services: ['S'.repeat(fields.services.itemMaxChars + 1)]
  }));

  assert.equal(normalizeSite({ name: 'Studio', contactEmail: '' }).contactEmail, '');
  assert.equal(normalizeSite({ name: 'Studio', contactEmail: 'hi@example.com' }).contactEmail, 'hi@example.com');
  assert.throws(() => normalizeSite({ name: 'Studio', contactEmail: 'javascript:alert(1)' }));

  // Unknown keys such as layout are silently dropped by the canonical normalizer.
  const normalized = normalizeSite({ name: 'Studio', layout: 'multi-page' });
  assert.deepEqual(Object.keys(normalized), ['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']);
  assert.equal(SITE_SPEC.canonical.versionField, null);
});

test('documented layout outputs match the real renderers', async () => {
  const single = SITE_SPEC.layouts.find(layout => layout.id === 'single-page');
  const multi = SITE_SPEC.layouts.find(layout => layout.id === 'multi-page');
  assert.deepEqual(single.outputs, ['public/index.html']);
  assert.deepEqual(multi.outputs, [...BUNDLE_PATHS]);
  assert.equal(multi.contactFormSupported, false);
  assert.equal(multi.hostedOnboardingSupported, false);
  assert.equal(single.contactFormSupported, true);
  assert.equal(single.hostedOnboardingSupported, true);

  const bundle = renderSiteBundle({ name: 'Willow Studio', layout: 'multi-page' });
  assert.equal(bundle.pageCount, 4);
  assert.deepEqual(bundle.pages.map(page => page.path), [...BUNDLE_PATHS]);
  assert.match(await siteBundleApprovalSha256({ name: 'Willow Studio', layout: 'multi-page' }), /^[a-f0-9]{64}$/);
  assert.throws(() => renderSiteBundle({ name: 'Willow Studio', layout: 'other' }));
  assert.doesNotMatch(renderSite({ name: 'Willow Studio' }), /<script\b/i);
});

test('recorded compatibility risks are real and match the current code', () => {
  // Unversioned spec: normalizeSite drops unknown version/layout/module fields.
  assert.doesNotMatch(text('site/render-site.mjs'), /version\s*[:=]/i);

  // Bridge schema limits are larger than the renderer, and bridge schema accepts them.
  const principal = {
    authenticated: true,
    audience: 'launch-and-own-mcp',
    subject: 'user_ws1read',
    clientId: 'client_ws1read',
    expiresAt: 4102444800,
    linkedOwner: {
      githubUserId: 12345,
      cloudflareAccountId: 'a'.repeat(32),
      authorizationEpoch: 1,
      reauthorized: true
    }
  };
  const oversizedSpec = {
    name: 'N'.repeat(100),
    headline: 'H'.repeat(160),
    about: 'A'.repeat(900),
    services: ['S'.repeat(90)]
  };
  const validated = validateToolCall({ name: 'prepare_site', arguments: { site_spec: oversizedSpec } }, principal, { nowSeconds: 1000 });
  assert.equal(validated.arguments.site_spec.about.length, 900);
  assert.throws(() => normalizeSite({
    name: oversizedSpec.name,
    tagline: oversizedSpec.headline,
    about: oversizedSpec.about,
    services: oversizedSpec.services
  }));
  assert.ok(SITE_SPEC.bridgeSiteSpec.limits.about > fieldsFromSpec('about').maxChars);

  // Hosted onboarding/approval is single-page only and rejects >32 KiB HTML.
  const provision = text('pipeline/provision-site.mjs');
  assert.match(provision, /if\(approved&&multiPage\)throw Error/);
  assert.match(text('onboarding/worker.mjs'), /renderSite\(site\)/);
  assert.match(text('onboarding/worker.mjs'), /preview_html/);
  assert.match(text('onboarding/launch-jobs.mjs'), /Buffer\.byteLength\(html\)\s*>\s*32768/);
  assert.match(text('onboarding/site-update-flow.mjs'), /stored\.site\.layout==='multi-page'/);

  // Fixed route sets are duplicated across renderer/export/server/redirect proposal.
  const server = text('scripts/serve-preview.mjs');
  assert.match(server, /\["\/about\/","about\/index\.html"\]/);
  const exporter = text('scripts/export-preview.mjs');
  assert.match(exporter, /new Set\(\["index\.html","about\/index\.html","services\/index\.html","contact\/index\.html"\]\)/);
  assert.match(text('site/redirect-review-proposal.mjs'), /public\/about\/index\.html/);

  // Themes are duplicated across the validators/renderers listed in the baseline.
  assert.equal(SITE_SPEC.themeDuplication.length, 7);
  for (const path of SITE_SPEC.themeDuplication) {
    assert.equal(existsSync(join(ROOT, path)), true, path);
    assert.match(text(path), /ocean/, path + ' no longer uses the shared theme vocabulary');
  }

  // Preview server is loopback-only and fixed-route CSP.
  assert.match(server, /server\.listen\(params\.port,"127\.0\.0\.1"/);
  assert.match(server, /default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'/);
  assert.match(server, /Cache-Control/);
});

function fieldsFromSpec(name) {
  return SITE_SPEC.fields.find(field => field.name === name);
}

test('ZIP import limits and preview constants match the baseline', () => {
  const limits = IMPORT_EXPORT.zipImport.limits;
  assert.equal(limits.maxZipBytes, MAX_ZIP_BYTES);
  assert.equal(limits.maxSiteBytes, MAX_SITE_BYTES);
  assert.equal(limits.maxFileBytes, MAX_FILE_BYTES);
  assert.equal(limits.maxSiteFiles, MAX_SITE_FILES);
  assert.equal(isSitePath('index.html'), true);
  assert.equal(isSitePath('_worker.js'), false);
  assert.equal(isSitePath('wrangler.jsonc'), false);
  assert.equal(contentType('index.html'), 'text/html; charset=utf-8');

  const worker = text('onboarding/zip-preview-worker.mjs');
  assert.match(worker, /bundledPolicy\s*=\s*"sandbox allow-same-origin; default-src 'none'; "/);
  assert.match(worker, /script-src 'none'/);
  assert.match(worker, /interactivePolicy\s*=\s*"sandbox allow-scripts allow-same-origin; default-src 'none'; "/);
  assert.match(worker, /verifyZipPreview/);
  assert.match(worker, /__Host-website_zip_preview/);
  assert.match(text('onboarding/zip-preview-access.mjs'), /ZIP_PREVIEW_KEY/);
  assert.match(text('onboarding/zip-preview-access.mjs'), /ticketLifetimeSeconds\s*=\s*15\s*\*\s*60/);
});

test('imported isolated preview serves exact credential-free script-free files', async () => {
  assert.match(SCRIPT_FREE_SITE_CSP, /^sandbox allow-same-origin; default-src 'none'; script-src 'none';/);
  const headers = scriptFreePreviewHeaders();
  assert.equal(headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(headers['cache-control'], 'private, no-store');
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);

  const files = [{ path: 'index.html', bytes: new TextEncoder().encode('<h1>Hello</h1>') }];
  const preview = await isolatePreview({
    files, baseCommitSha: 'a'.repeat(40), githubUserId: 42, repositoryId: 99, ownerLogin: 'owner'
  });
  assert.equal(preview.origin, 'isolated-preview');
  assert.equal(preview.credentialsIncluded, false);
  assert.match(preview.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(previewCredentialKeys(preview), []);

  const ok = previewResponse(preview, '/index.html');
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['content-security-policy'].includes("script-src 'none'"), true);
  assert.equal(previewResponse(preview, '/../secret').status, 404);
  assert.equal(previewResponse({ ...preview, credentialsIncluded: true }, '/index.html').status, 404);
  assert.equal(previewResponse(preview, '/missing.html').status, 404);
});

test('representative Willow Studio export matches the captured manifest exactly', async () => {
  const input = JSON.parse(readFileSync(join(ROOT, REPRESENTATIVE_INPUT), 'utf8'));
  const result = await prepareLocalPreview(input);
  assert.deepEqual(result.manifest, representative.expected);
  assert.equal(result.pages.length, 4);
  for (const page of result.pages) {
    assert.equal(typeof page.html, 'string');
    assert.match(page.html, /<!doctype html>/);
  }
  assert.equal(
    result.manifest.approvedBundleSha256,
    await siteBundleApprovalSha256(input),
    'representative bundle digest must match the renderer'
  );
});

test('captured baseline evidence records current product and QA commands honestly', () => {
  const commands = Object.fromEntries(evidence.commands.map(command => [command.id, command]));
  for (const id of ['npm-test', 'ws1-read-check', 'qa-distribution', 'qa-rehearse', 'representative-export', 'preflight-onboarding', 'worker-syntax', 'qa-rehearse-recovery']) {
    assert.ok(commands[id], 'missing baseline command ' + id);
    assert.equal(typeof commands[id].command, 'string');
    assert.ok(Number.isInteger(commands[id].exitCode));
    assert.ok(commands[id].summary.length > 10);
  }
  assert.equal(commands['npm-test'].exitCode, 0);
  assert.match(commands['npm-test'].summary, /tests 1866, suites 0, pass 1866, fail 0, cancelled 0, skipped 0, todo 0/);
  assert.equal(commands['ws1-read-check'].exitCode, 0);
  assert.match(commands['ws1-read-check'].summary, /tests 15, suites 0, pass 15, fail 0/);
  assert.equal(commands['qa-distribution'].exitCode, 0);
  assert.match(commands['qa-distribution'].summary, /VALID/);
  assert.equal(commands['qa-rehearse'].exitCode, 0);
  assert.match(commands['qa-rehearse'].summary, /providerRequests 0/);
  assert.equal(commands['preflight-onboarding'].exitCode, 0);
  assert.equal(commands['worker-syntax'].exitCode, 0);
  assert.equal(commands['qa-rehearse-recovery'].exitCode, 1);
  assert.match(commands['qa-rehearse-recovery'].summary, /esbuild/);
  assert.equal(commands['representative-export'].exitCode, 0);
  assert.match(commands['representative-export'].summary, new RegExp(representative.expected.approvedBundleSha256));
  assert.equal(commands['representative-export'].fixture, REPRESENTATIVE_FIXTURE);
  assert.ok(Array.isArray(evidence.notRun) && evidence.notRun.length >= 1);
  assert.ok(evidence.ciWorkflow.steps.includes('npm test'));
  assert.ok(!/npm\s+(?:ci|install)\b/.test(workflow), 'CI workflow must remain install-free for this baseline');
  assert.ok(!packageJson.dependencies || Object.keys(packageJson.dependencies).length === 0);
  assert.ok(packageJson.scripts && packageJson.scripts.test);
});

test('no-overlap ownership covers #165, #237, #83 and #43 with non-empty boundaries', () => {
  const issues = new Map(OWNERSHIP.outside.map(entry => [entry.issue, entry]));
  for (const issue of ['#165', '#237', '#83', '#43']) {
    assert.ok(issues.has(issue), 'missing ownership boundary for ' + issue);
    assert.ok(issues.get(issue).boundary.length > 40, issue + ' boundary too vague');
  }
  assert.match(issues.get('#165').boundary, /imported\/preview\.mjs/);
  assert.match(issues.get('#237').boundary, /provision-site\.mjs/);
  assert.match(issues.get('#43').boundary, /site_spec/);
  assert.match(issues.get('#83').boundary, /route|binding|Worker/i);
  assert.equal(OWNERSHIP.downstreamSeams.length >= 2, true);
});

test('ADR proposes isolated pure package, keeps Node/Worker renderer and defines seam', () => {
  assert.equal(ADR.id, 'ADR-WS1-READ-001');
  assert.equal(ADR.status, 'proposed');
  assert.match(ADR.approval, /awaiting owner approval/i);
  const decisions = Object.fromEntries(ADR.decisions.map(decision => [decision.id, decision]));
  assert.ok(decisions['isolated-packages']);
  assert.match(decisions['isolated-packages'].decision, /zero-dependency pure ESM package boundary/i);
  assert.match(decisions['isolated-packages'].decision, /do not introduce npm workspaces/i);
  assert.match(decisions['isolated-packages'].rationale.join(' '), /no install step/i);

  assert.ok(decisions['renderer-runtime']);
  assert.match(decisions['renderer-runtime'].decision, /do not adopt Astro/i);
  assert.match(decisions['renderer-runtime'].decision, /deterministic static renderer/i);
  assert.match(decisions['renderer-runtime'].rationale.join(' '), /ZIP import.*rejects unbuilt framework source|astro\.config/i);

  assert.ok(decisions['integration-seam']);
  assert.match(decisions['integration-seam'].decision, /versioned validated SiteSpec/i);
  assert.match(decisions['integration-seam'].decision, /second publishing or preview stack/i);
  assert.deepEqual(
    decisions['integration-seam'].seam.map(layer => layer.layer),
    ['Input', 'Render', 'Approval', 'Publication', 'Preview', 'Post-launch update']
  );
  assert.ok(ADR.alternativesConsidered.some(item => item.id === 'astro-local-build'));
  assert.ok(ADR.alternativesConsidered.some(item => item.id === 'npm-workspaces-package'));
  assert.ok(ADR.alternativesConsidered.some(item => item.id === 'second-preview-or-publish-stack'));
  for (const alternative of ADR.alternativesConsidered) {
    assert.ok(alternative.rejectedBecause.length >= 2 && alternative.revisitWhen.length > 20);
  }
});

test('lookups and markdown summary are derived from the same baseline data', () => {
  assert.equal(findPreview('zip-private-preview').id, 'zip-private-preview');
  assert.equal(findPreview('missing'), null);
  assert.equal(findRisk('unversioned-site-spec').severity, 'high');
  assert.equal(findRisk('missing'), null);
  assert.equal(findTest('site/render-site.test.mjs').path, 'site/render-site.test.mjs');
  assert.equal(findTest('missing'), null);

  const summary = summarizeBaseline();
  assert.equal(summary.version, BASELINE_VERSION);
  assert.deepEqual(summary.siteSpecFields, ['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']);
  assert.equal(summary.existingTests, EXISTING_TESTS.length);
  assert.equal(summary.adr, 'ADR-WS1-READ-001 (proposed)');
  assert.equal(summary.previewBoundaries.length, PREVIEW_BOUNDARIES.length);

  const markdown = renderMarkdownSummary();
  assert.match(markdown, /WS1-READ baseline summary/);
  for (const risk of COMPATIBILITY_RISKS) assert.ok(markdown.includes('`' + risk.id + '`'), 'summary missing risk ' + risk.id);
  assert.equal(typeof ws1read.findPreview, 'function');
});

test('contract document exists and links the baseline, ADR and required boundaries', () => {
  const path = 'docs/contracts/WS1-READ.md';
  assert.equal(existsSync(join(ROOT, path)), true, path);
  const doc = text(path);
  for (const needle of [
    HUB_ISSUE,
    'ADR-WS1-READ-001',
    'src/ws1-read/baseline.mjs',
    'tests/ws1-read-check.mjs',
    'site/render-site.mjs',
    'site/render-site-bundle.mjs',
    'scripts/export-preview.mjs',
    'scripts/serve-preview.mjs',
    'onboarding/zip-preview-worker.mjs',
    'imported/preview.mjs',
    'pipeline/provision-site.mjs',
    'Astro',
    'isolated',
    '#165',
    '#237',
    '#83',
    '#43',
    'npm test',
    'qa:distribution',
    'qa:rehearse',
    'fcc271cb31a0139b059e777685427365dac0b368b29b48d4a09d46a6c55421b2'
  ]) {
    assert.ok(doc.includes(needle), 'WS1-READ.md missing ' + needle);
  }
  for (const preview of PREVIEW_BOUNDARIES) assert.ok(doc.includes(preview.id), 'doc missing preview ' + preview.id);
  for (const risk of COMPATIBILITY_RISKS) assert.ok(doc.includes(risk.id), 'doc missing risk ' + risk.id);
});

test('approval binds stored HTML and target, rendering only for a missing snapshot', async () => {
  const { approvalSnapshot } = await import('../onboarding/launch-jobs.mjs');
  const { planCustomer } = await import('../pipeline/plan-customer.mjs');
  const { createHash } = await import('node:crypto');
  const input = { name: 'Example Studio', githubOwner: 'example', accountId: 'a'.repeat(32), forms: false };
  const plan = planCustomer(input);
  const item = {
    id: '00000000-0000-0000-0000-000000000001',
    customer_name: input.name,
    github_login: input.githubOwner,
    cloudflare_account_id: input.accountId,
    plan_json: JSON.stringify(plan),
    approved_html: '<p>Stored café</p>'
  };
  const snapshot = await approvalSnapshot(item, 1);
  assert.equal(snapshot.html, item.approved_html);
  const payload = [1, item.id, null, 1, input.githubOwner, input.accountId, input.name, item.plan_json, item.approved_html];
  assert.equal(snapshot.digest, createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
  assert.notEqual((await approvalSnapshot(item, 2)).digest, snapshot.digest);
  const fallback = await approvalSnapshot({ ...item, approved_html: null }, 1);
  assert.equal(fallback.html, renderSite({ ...plan.site, name: input.name }));
  assert.notEqual(fallback.digest, snapshot.digest);
  assert.match(RENDER_PIPELINE.consumers.find(entry => entry.path === 'onboarding/launch-jobs.mjs').role,
    /approved_html.*preview_html.*fallback.*target/);
});
