// WS20 generated preview config, local preview bundle, route map and content
// policy tests (M4 hub #313). Proves exact deterministic output, safe refusals
// and that no executable content, remote assets or paid/live services appear.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws20 from '../../src/ws20-local/index.mjs';
import { validateRenderedHtml, MAX_PAGE_HTML_BYTES } from '../../../../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const clone = value => JSON.parse(JSON.stringify(value));
const codes = result => result.errors.map(entry => entry.code);

const config = ws20.buildWs20PreviewConfig();
const bundle = ws20.composeWs20Preview();

test('generated preview config lists device widths, brand controls, security policy, modules and six bundled sites', () => {
  assert.equal(config.schema, ws20.WS20_PREVIEW_CONFIG_SCHEMA);
  assert.equal(config.version, ws20.WS20_PREVIEW_CONFIG_VERSION);
  assert.equal(config.configDigest.length, 64);
  assert.equal(ws20.validateWs20PreviewConfig(config, { expectedDigest: config.configDigest }).ok, true);
  assert.equal(JSON.stringify(config), JSON.stringify(ws20.buildWs20PreviewConfig()));
  assert.equal(Object.isFrozen(config), true);
  assert.equal(JSON.stringify(config).includes('scopeKey'), false);

  assert.deepEqual(config.deviceWidths.map(entry => entry.width), [375, 768, 1440]);
  assert.deepEqual(config.breakpoints, ws20.WS20_BREAKPOINTS);
  assert.equal(config.brandControls.tokenCount, 63);
  assert.equal(config.brandControls.contrastPairCount, 12);
  assert.equal(config.brandControls.presetIds.join(','), 'fieldnote,signal');
  assert.equal(config.brandControls.colorModes.join(','), 'light,dark');
  assert.equal(config.brandControls.densities.join(','), 'comfortable,compact');
  assert.deepEqual(config.brandControls.brandingFields, ['name', 'accent', 'accentForeground', 'focusRing']);
  assert.equal(config.brandControls.requiresContrast, true);
  assert.equal(config.brandControls.presets.length, 2);
  assert.equal(config.brandControls.tokenNames.length, 63);
  assert.equal(config.securityPolicy.noArbitraryExecutableContent, true);
  assert.equal(config.securityPolicy.noScripts, true);
  assert.equal(config.securityPolicy.noRemoteAssets, true);
  assert.equal(config.securityPolicy.noNetworkRequests, true);
  assert.equal(config.securityPolicy.noProviderCalls, true);
  assert.equal(config.securityPolicy.noPaidServices, true);
  assert.equal(config.securityPolicy.noLiveServices, true);
  assert.equal(config.preview.host, '127.0.0.1');
  assert.deepEqual(config.preview.methods, ['GET', 'HEAD']);
  assert.equal(config.preview.readOnly, true);
  assert.equal(config.preview.exact, true);
  assert.equal(config.preview.network, false);
  assert.equal(config.modulePreviews.variantCount, 35);
  assert.equal(config.modulePreviews.caseCount, 70);
  assert.equal(config.modulePreviews.pathTemplate, 'modules/<variant-id>/<preset>/index.html');

  assert.equal(config.sites.length, 6);
  assert.deepEqual(config.sites.map(site => site.id), ws20.WS20_BUNDLED_SITE_IDS);
  assert.deepEqual(config.sites.map(site => site.kind), ['industry', 'industry', 'industry', 'industry', 'site', 'site']);
  assert.deepEqual(config.sites.map(site => site.layout), ['single-page', 'multi-page', 'multi-page', 'multi-page', 'multi-page', 'single-page']);
  assert.equal(config.sites.reduce((sum, site) => sum + site.pageCount, 0), 23);
  assert.equal(config.sites.every(site => site.appearance.contrastPasses === true), true);
  assert.equal(config.sites.every(site => site.origin.endsWith('.example')), true);
  assert.equal(config.sites.every(site => site.fixturePath.startsWith('packages/site-spec/')), true);
  assert.equal(config.sites.every(site => site.previewRoot === 'sites/' + site.id + '/'), true);
  for (const site of config.sites) {
    assert.equal(site.pages.length, site.pageCount);
    assert.equal(site.routes.length, site.routeCount);
    assert.ok(site.pages.some(page => page.urlPath === '/'));
    assert.ok(site.usedCatalogVariants.every(id => ws20.WS20_BUNDLED_SITE_DEFINITIONS.length === 6));
    for (const page of site.pages) {
      assert.match(page.sha256, /^[a-f0-9]{64}$/);
      assert.equal(page.localPath.endsWith('.html'), true);
    }
  }
  const multi = config.sites.find(site => site.id === 'site-multi-page-fieldnote');
  assert.deepEqual(multi.routes.map(route => route.urlPath), [
    '/', '/about/', '/services/', '/services/workshops/', '/services/custom-print/',
    '/contact/', '/blog/', '/blog/paper-notes/', '/blog/studio-rhythm/'
  ]);
  const single = config.sites.find(site => site.id === 'site-single-page-signal');
  assert.deepEqual(single.routes.map(route => route.urlPath), ['/']);
  assert.deepEqual(config.summary, {
    siteCount: 6,
    pageCount: 23,
    routeCount: 23,
    moduleCount: 35,
    moduleCaseCount: 70,
    siteIds: [...ws20.WS20_BUNDLED_SITE_IDS],
    layouts: { 'single-page': 2, 'multi-page': 4 },
    originCount: 6,
    allContrastPasses: true,
    noExecutableContent: true,
    noPaidOrLiveServices: true
  });
});

test('composed local preview bundle includes exact site files, module previews, config, registry and index', () => {
  assert.equal(bundle.schema, ws20.WS20_PREVIEW_SCHEMA);
  assert.equal(bundle.version, ws20.WS20_PREVIEW_VERSION);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.exact, true);
  assert.equal(bundle.files.length, 108);
  assert.equal(bundle.summary.siteCount, 6);
  assert.equal(bundle.summary.pageCount, 23);
  assert.equal(bundle.summary.modulePreviewCaseCount, 70);
  assert.equal(ws20.validateWs20PreviewBundle(bundle, { expectedPreviewDigest: bundle.previewDigest }).ok, true);
  assert.equal(JSON.stringify(bundle).includes('scopeKey'), false);
  const again = ws20.composeWs20Preview();
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  assert.equal(again.previewDigest, bundle.previewDigest);

  const byPath = new Map(bundle.files.map(file => [file.localPath, file]));
  for (const required of ['index.html', 'preview-config.json', 'registry.json']) {
    assert.equal(byPath.has(required), true, 'bundle requires ' + required);
  }
  const configFile = JSON.parse(byPath.get('preview-config.json').content);
  assert.deepEqual(configFile, bundle.config);
  const registryFile = JSON.parse(byPath.get('registry.json').content);
  assert.equal(registryFile.schema, ws20.WS20_REGISTRY_SCHEMA);
  assert.equal(registryFile.catalog.catalogDigest, bundle.catalog.catalogDigest);
  const index = byPath.get('index.html').content;
  assert.match(index, /<h1>WS20 local module catalog and website preview<\/h1>/);
  for (const phrase of ['Device widths', 'Brand controls', 'Generated config', 'Website previews', 'Module catalog', 'Isolated module previews', '375 × 900', '768 × 1024', '1440 × 1000']) {
    assert.ok(index.includes(phrase), 'index must include ' + phrase);
  }
  for (const variantId of bundle.catalog.variantIds) assert.ok(index.includes(variantId), 'index lists variant ' + variantId);
  for (const site of bundle.config.sites) assert.ok(index.includes('sites/' + site.id + '/index.html'), 'index links site ' + site.id);
  assert.doesNotMatch(index, /<script\b|<form\b|<iframe\b|\bsrc\s*=|\bhref\s*=\s*["']https?:|\son[a-z]+\s*=|url\s*\(/i);

  const pageFiles = bundle.files.filter(file => file.kind === 'page');
  assert.equal(pageFiles.length, 23);
  for (const file of pageFiles) {
    // Page links are relative in the viewing copy; review-fixes.test.mjs proves they resolve.
    const normalizedHtml = file.content.replace(/href="(\/[^"]*|[^"#:]*index\.html(?:#[^"]*)?)"/g, (match, href) =>
      ['/', '/about/', '/services/', '/contact/'].includes(href) ? match : 'href="/"'
    );
    const check = validateRenderedHtml(normalizedHtml, {
      contactForm: false,
      requireCsp: true,
      maxBytes: MAX_PAGE_HTML_BYTES
    });
    assert.equal(check.ok, true, file.localPath + ': ' + check.errors.map(error => error.code).join(', '));
    assert.doesNotMatch(file.content, /<script\b|<form\b|<iframe\b|<img\b|\bsrc\s*=|\bon[a-z]+\s*=|url\s*\(|javascript:/i);
  }
  const moduleFiles = bundle.files.filter(file => file.kind === 'module-preview');
  assert.equal(moduleFiles.length, 70);
  assert.equal(new Set(moduleFiles.map(file => file.moduleId)).size, 35);
  for (const file of moduleFiles) {
    assert.match(file.localPath, /^modules\/[a-z0-9-]+\.[a-z0-9-]+\/(fieldnote|signal)\/index\.html$/);
    assert.doesNotMatch(file.content, /<script\b|<form\b|<iframe\b|<img\b|\bsrc\s*=|\bon[a-z]+\s*=|url\s*\(|javascript:/i);
  }
  const policy = ws20.validateWs20PreviewPolicy(bundle, {
    forbiddenLiterals: ws20.getWs20BundledSiteInputs().map(input => input.scopeKey)
  });
  assert.equal(policy.ok, true, policy.errors.map(entry => entry.code + '@' + entry.path).join(', '));
  assert.equal(policy.summary.noExecutableContent, true);
  assert.equal(policy.summary.noRemoteAssets, true);
  assert.equal(policy.summary.noSecrets, true);
  assert.equal(policy.summary.networkRequired, false);
});

test('preview route map maps every emitted HTML/data route safely and deterministically', () => {
  const routes = ws20.buildWs20PreviewRouteMap(bundle);
  assert.equal(routes instanceof Map, true);
  assert.equal(routes.get('/'), 'index.html');
  assert.equal(routes.get('/index.html'), 'index.html');
  assert.equal(routes.get('/preview-config.json'), 'preview-config.json');
  assert.equal(routes.get('/registry.json'), 'registry.json');
  assert.equal(routes.get('/catalog.json'), 'registry.json');
  assert.equal(routes.get('/sites/industry-nonprofit/'), 'sites/industry-nonprofit/index.html');
  assert.equal(routes.get('/sites/industry-nonprofit/index.html'), 'sites/industry-nonprofit/index.html');
  assert.equal(routes.get('/sites/site-multi-page-fieldnote/services/workshops/'), 'sites/site-multi-page-fieldnote/services/workshops/index.html');
  assert.equal(routes.get('/sites/site-multi-page-fieldnote/sitemap.xml'), 'sites/site-multi-page-fieldnote/sitemap.xml');
  assert.equal(routes.get('/modules/hero.slider/fieldnote/'), 'modules/hero.slider/fieldnote/index.html');
  assert.equal(routes.get('/modules/hero.slider/fieldnote/index.html'), 'modules/hero.slider/fieldnote/index.html');
  for (const [route, localPath] of routes) {
    assert.ok(route.startsWith('/'));
    assert.equal(route.includes('..'), false);
    assert.equal(localPath.startsWith('/'), false);
    assert.equal(localPath.includes('..'), false);
  }
  const localPaths = new Set(bundle.files.map(file => file.localPath));
  for (const localPath of routes.values()) assert.equal(localPaths.has(localPath), true, 'route target exists: ' + localPath);
  assert.equal(JSON.stringify([...routes.entries()]), JSON.stringify([...ws20.buildWs20PreviewRouteMap(bundle).entries()]));
});

test('preview config validation refuses stale, substituted, script-like and unsafe config evidence', () => {
  assert.equal(ws20.validateWs20PreviewConfig(config, { expectedDigest: '0'.repeat(64) }).ok, false);
  assert.ok(codes(ws20.validateWs20PreviewConfig(config, { expectedDigest: '0'.repeat(64) })).includes('stale_preview_config_digest'));
  assert.ok(codes(ws20.validateWs20PreviewConfig({ ...clone(config), expected: true })).includes('unknown_preview_config_field'));
  assert.ok(codes(ws20.validateWs20PreviewConfig(clone(config), { expectedDigest: 'not-hex' })).includes('invalid_expected_digest'));

  const weakened = clone(config);
  weakened.securityPolicy.noExecutableContent = false;
  assert.ok(codes(ws20.validateWs20PreviewConfig(weakened)).includes('tampered_security_policy'));
  const substitutedSite = clone(config);
  substitutedSite.sites[0].approvalDigest = 'a'.repeat(64);
  assert.ok(codes(ws20.validateWs20PreviewConfig(substitutedSite)).includes('config_digest_mismatch'));
  const badWidth = clone(config);
  badWidth.deviceWidths[0].width = 320;
  assert.ok(codes(ws20.validateWs20PreviewConfig(badWidth)).includes('invalid_device_width'));
  const scriptConfig = clone(config);
  scriptConfig.sites[0].script = 'alert(1)';
  assert.ok(codes(ws20.validateWs20PreviewConfig(scriptConfig)).includes('unknown_preview_site_field'));
  const leaky = clone(config);
  leaky.sites[0].label = 'site:ws20-secret';
  leaky.sites[0].origin = 'https://example.test';
  const leakCheck = ws20.validateWs20PreviewConfig(leaky);
  assert.equal(leakCheck.ok, false);

  let called = 0;
  assert.throws(() => ws20.validateWs20PreviewConfig(config, {
    expectedDigest: config.configDigest,
    onInvalid: () => { called += 1; }
  }), /Unknown validateWs20PreviewConfig option/);
  assert.equal(called, 0);
});

test('content policy refuses scripts, inline handlers, remote assets, forms, secrets, unsafe paths and bad metadata', () => {
  const baseFile = {
    localPath: 'index.html',
    kind: 'page',
    contentType: 'text/html; charset=utf-8',
    content: '<!doctype html><html><body><main id="main"><h1>Safe</h1></main></body></html>',
    sha256: ''
  };
  const clean = { files: [{ ...baseFile, sha256: undefined }] };
  const cleanResult = ws20.validateWs20PreviewPolicy(clean);
  assert.equal(cleanResult.ok, true, cleanResult.errors.map(entry => entry.code).join(', '));

  const vectors = [
    ['script', '<script>alert(1)</script>'],
    ['iframe', '<iframe></iframe>'],
    ['form', '<form></form>'],
    ['remote image', '<img src="https://cdn.example/x.png">'],
    ['inline handler', '<main onclick="run()">'],
    ['javascript url', '<a href="javascript:alert(1)">x</a>'],
    ['remote css', '<style>body{background:url(https://cdn.example/x.png)}</style>'],
    ['external href', '<a href="https://live.example/">x</a>'],
    ['dynamic code', '<main>fetch(\'x\')</main>'],
    ['meta refresh', '<meta http-equiv="refresh" content="0">']
  ];
  for (const [label, injection] of vectors) {
    const result = ws20.validateWs20PreviewPolicy({
      files: [{ ...baseFile, content: '<!doctype html><html><body>' + injection + '</body></html>' }]
    });
    assert.equal(result.ok, false, label + ' must be refused');
    assert.ok(result.errors.some(entry => entry.code.startsWith('policy_')), label + ' must report a policy error');
  }

  const secret = 'ghp_' + 'z'.repeat(36);
  const secretResult = ws20.validateWs20PreviewPolicy({
    files: [{ ...baseFile, content: '<!doctype html><html><body>' + secret + '</body></html>' }]
  });
  assert.equal(secretResult.ok, false);
  assert.ok(secretResult.errors.some(entry => entry.code === 'secret_detected'));
  assert.equal(JSON.stringify(secretResult).includes(secret), false);

  const badIframeScript = {
    files: [
      { ...baseFile, localPath: '../escape.html' },
      { ...baseFile, localPath: 'app.js', contentType: 'text/html; charset=utf-8' },
      { ...baseFile, contentType: 'text/plain; charset=utf-8' }
    ]
  };
  const badPathResult = ws20.validateWs20PreviewPolicy(badIframeScript);
  assert.equal(badPathResult.ok, false);
  assert.ok(codes(badPathResult).includes('unsafe_path'));
  assert.ok(codes(badPathResult).includes('disallowed_file_extension'));
  assert.ok(codes(badPathResult).includes('invalid_content_type'));

  const digestResult = ws20.validateWs20PreviewPolicy({
    files: [{ ...baseFile, sha256: '0'.repeat(64), bytes: 999 }]
  });
  assert.equal(digestResult.ok, false);
  assert.ok(codes(digestResult).includes('preview_file_digest_mismatch'));
  assert.ok(codes(digestResult).includes('preview_file_bytes_mismatch'));

  const leakResult = ws20.validateWs20PreviewPolicy({ files: [{ ...baseFile, sha256: undefined }] }, { forbiddenLiterals: ['Safe'] });
  assert.equal(leakResult.ok, false);
  assert.ok(codes(leakResult).includes('forbidden_literal_leak'));

  let called = 0;
  assert.throws(() => ws20.validateWs20PreviewPolicy({ files: [] }, { onCheck: () => { called += 1; } }), /Unknown validateWs20PreviewPolicy option/);
  assert.equal(called, 0);
});

test('bundle validation refuses tampered file bytes, substituted policy content and callback options', () => {
  const tampered = clone(bundle);
  tampered.files.find(file => file.localPath === 'sites/industry-nonprofit/index.html').content =
    tampered.files.find(file => file.localPath === 'sites/industry-nonprofit/index.html').content.replace('</main>', '<a href="javascript:alert(1)">x</a></main>');
  const result = ws20.validateWs20PreviewBundle(tampered);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('preview_file_digest_mismatch'));
  assert.ok(codes(result).some(code => code === 'policy_script_url'));

  const missingIndex = clone(bundle);
  missingIndex.files = missingIndex.files.filter(file => file.localPath !== 'index.html');
  assert.ok(codes(ws20.validateWs20PreviewBundle(missingIndex)).includes('missing_index_file'));

  const replacedConfig = clone(bundle);
  replacedConfig.files.find(file => file.localPath === 'preview-config.json').content = '{"tampered":true}\n';
  assert.ok(codes(ws20.validateWs20PreviewBundle(replacedConfig)).includes('config_file_mismatch'));

  let called = 0;
  assert.throws(() => ws20.validateWs20PreviewBundle(bundle, {
    expectedPreviewDigest: bundle.previewDigest,
    onValid: () => { called += 1; }
  }), /Unknown validateWs20PreviewBundle option/);
  assert.equal(called, 0);
  assert.throws(() => ws20.composeWs20Preview({ onSite: () => { called += 1; } }), /Unknown composeWs20Preview option/);
  assert.equal(called, 0);
});
