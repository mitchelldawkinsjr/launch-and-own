// WS20 local preview bundle: index HTML, generated config, machine registry,
// exact composed site files and isolated module previews. Pure ESM only.

import { WS20_BUNDLED_SITE_DEFINITIONS } from './contract.mjs';
import {
  WS20_BUNDLED_FIXTURE_DATA,
  ws17
} from './repository.mjs';
import {
  WS20_PREVIEW_NOTICE,
  WS20_PREVIEW_SCHEMA,
  WS20_PREVIEW_VERSION
} from './contract.mjs';
import {
  buildWs20Catalog,
  buildWs20Registry
} from './catalog.mjs';
import {
  buildWs20PreviewConfigFromSitePreviews,
  composeWs20SitePreview,
  getWs20BundledSiteInputs,
  renderWs20ModulePreviews
} from './preview.mjs';
import { validateWs20PreviewBundle } from './validation.mjs';
import {
  Ws20LocalError,
  checkOptions,
  digestCanonical,
  escapeHtml,
  freezeDeep,
  isPlainObject,
  makeError,
  sha256Text,
  utf8Bytes
} from './shared.mjs';

const MAX_INDEX_NOTES = 120;

function fileEntry(localPath, kind, contentType, content, extra = {}) {
  return {
    localPath,
    path: extra.path ?? localPath,
    kind,
    contentType,
    content,
    sha256: sha256Text(content),
    bytes: utf8Bytes(content),
    ...extra
  };
}

// Composed pages link from the site root, but the preview nests them, so the viewing
// copy gets relative file links that work over loopback and from disk.
function relativeLinks(html, localPath, targetFor) {
  const up = '../'.repeat(localPath.split('/').length - 1);
  return html.replace(/(<a\b[^>]*?\shref=")(\/[^"#?]*)/g, (match, start, urlPath) => {
    const target = targetFor(urlPath);
    return target === undefined ? match : start + up + target;
  });
}

function renderVariantTable(catalog) {
  const rows = catalog.variants.map(variant => {
    const fields = variant.props.fieldNames.length > 0
      ? variant.props.fieldNames.map(field => escapeHtml(field)).join(', ')
      : 'none';
    const required = variant.props.requiredFields.length > 0
      ? variant.props.requiredFields.map(field => escapeHtml(field)).join(', ')
      : 'none';
    const fixtureLinks = variant.fixture.cases.map(entry =>
      '<a href="' + escapeHtml(entry.previewPath) + '">' + escapeHtml(entry.preset) + ' (' + escapeHtml(entry.id) + ')</a>'
    ).join(' · ');
    return '<tr>' +
      '<td data-label="Variant ID"><code>' + escapeHtml(variant.id) + '</code></td>' +
      '<td data-label="Family / kind">' + escapeHtml(variant.family) + ' / ' + escapeHtml(variant.kind) + '</td>' +
      '<td data-label="Version / schema">v' + variant.version + ' / c' + variant.contractVersion + ' / s' + variant.schemaVersion +
      ' / descriptor ' + variant.descriptorVersion + '</td>' +
      '<td data-label="Props">' + escapeHtml(variant.propsMode) + '<br>fields: ' + fields + '<br>required: ' + required + '</td>' +
      '<td data-label="Fixture cases">' + fixtureLinks + '</td>' +
      '</tr>';
  }).join('\n');
  return [
    '<table>',
    '<thead><tr><th>Variant ID</th><th>Family / kind</th><th>Version / schema</th><th>Props</th><th>Fixture cases</th></tr></thead>',
    '<tbody>',
    rows,
    '</tbody>',
    '</table>'
  ].join('\n');
}

function renderSiteList(config) {
  return config.sites.map(site => {
    const pageLinks = site.pages.map(page =>
      '<li><a href="' + escapeHtml(site.previewRoot + page.localPath) + '">' + escapeHtml(page.urlPath) + '</a>' +
      ' <small>(' + escapeHtml(page.localPath) + ', ' + escapeHtml(page.sha256.slice(0, 12)) + ', ' + page.bytes + ' bytes)</small></li>'
    ).join('');
    return [
      '<article>',
      '<h3>' + escapeHtml(site.id) + ' — ' + escapeHtml(site.label) + '</h3>',
      '<p>kind=' + escapeHtml(site.kind) + ' · layout=' + escapeHtml(site.layout) +
        ' · preset=' + escapeHtml(site.appearance.preset) +
        ' · colorMode=' + escapeHtml(site.appearance.colorMode) +
        ' · density=' + escapeHtml(site.appearance.density) +
        ' · brand=' + escapeHtml(site.appearance.brandName) +
        ' · contrastPasses=' + site.appearance.contrastPasses + '</p>',
      '<p>pages=' + site.pageCount + ' · routes=' + site.routeCount + ' · files=' + site.fileCount +
        ' · spec=' + escapeHtml(site.specDigest.slice(0, 16)) +
        ' · approval=' + escapeHtml(site.approvalDigest.slice(0, 16)) +
        ' · preview=' + escapeHtml(site.previewDigest.slice(0, 16)) + '</p>',
      '<p>editable spec: <code>' + escapeHtml(site.editableSpecSchema) + '</code> v' + site.editableSpecVersion +
        (site.fixturePath ? ' · fixture: <code>' + escapeHtml(site.fixturePath) + '</code>' : '') + '</p>',
      '<ul>' + pageLinks + '</ul>',
      '</article>'
    ].join('\n');
  }).join('\n');
}

function renderBrandControls(brandControls) {
  const presets = brandControls.presets.map(preset =>
    '<li><strong>' + escapeHtml(preset.id) + '</strong> — ' + escapeHtml(preset.name) +
    ' (default ' + escapeHtml(preset.defaultColorMode) + ' / ' + escapeHtml(preset.defaultDensity) + '): ' +
    escapeHtml(preset.direction) + '</li>'
  ).join('');
  return [
    '<ul>',
    presets,
    '</ul>',
    '<p>Appearance fields: ' + brandControls.appearanceFields.map(escapeHtml).join(', ') + '</p>',
    '<p>Branding fields: ' + brandControls.brandingFields.map(escapeHtml).join(', ') +
      ' · colors ' + escapeHtml(brandControls.brandingLimits.colorFormat) +
      ' · name max ' + brandControls.brandingLimits.nameMaxChars + ' chars</p>',
    '<p>Color modes: ' + brandControls.colorModes.map(escapeHtml).join(', ') +
      ' · Densities: ' + brandControls.densities.map(escapeHtml).join(', ') + '</p>',
    '<p>Frozen token count: ' + brandControls.tokenCount +
      ' · Contrast: ' + escapeHtml(brandControls.contrastStandard) +
      ' across ' + brandControls.contrastPairCount + ' pairs · requiresContrast=' + brandControls.requiresContrast + '</p>',
    '<p>Overrides: ' + brandControls.validationRules.map(escapeHtml).join(' ') + '</p>'
  ].join('\n');
}

function renderModulePreviewList(previews) {
  const grouped = new Map();
  for (const preview of previews) {
    if (!grouped.has(preview.moduleId)) grouped.set(preview.moduleId, []);
    grouped.get(preview.moduleId).push(preview);
  }
  return [...grouped.entries()].map(([moduleId, cases]) =>
    '<li><code>' + escapeHtml(moduleId) + '</code>: ' +
    cases.map(entry => '<a href="' + escapeHtml(entry.previewPath) + '">' +
      escapeHtml(entry.preset) + '</a>').join(' · ') + '</li>'
  ).join('\n');
}

function metaSafeCsp(csp) {
  // frame-ancestors is ignored (and logs a console error) in a meta CSP; it
  // remains enforced as an HTTP header by the loopback preview server.
  return String(csp)
    .split(';')
    .map(part => part.trim())
    .filter(part => part.length > 0 && !/^frame-ancestors\b/i.test(part))
    .join('; ');
}

export function buildWs20PreviewIndexHtml({ catalog, config, modulePreviews }) {
  if (!isPlainObject(catalog) || !isPlainObject(config)) {
    throw new Ws20LocalError('invalid_index_input', 'Preview index requires catalog and config');
  }
  const previews = Array.isArray(modulePreviews)
    ? modulePreviews
    : renderWs20ModulePreviews();
  const deviceRows = config.deviceWidths.map(device =>
    '<tr><td>' + escapeHtml(device.id) + '</td><td>' + device.width + ' × ' + device.height + '</td></tr>'
  ).join('');
  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(metaSafeCsp(config.preview.csp)) + '">',
    '<meta name="description" content="WS20 local module catalog and website preview">',
    '<title>WS20 local module catalog and website preview</title>',
    '<style>',
    'body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; line-height: 1.5; color: #17201b; background: #f7f5ef; }',
    'main { max-width: 1120px; margin: 0 auto; padding: 24px; }',
    'h1, h2, h3 { line-height: 1.2; }',
    'table { width: 100%; max-width: 100%; table-layout: fixed; border-collapse: collapse; margin: 12px 0 24px; font-size: 0.9rem; }',
    'th, td { border: 1px solid #b9c0b8; padding: 6px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }',
    'code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.85em; overflow-wrap: anywhere; word-break: break-word; }',
    'p, li, td, th, h1, h2, h3 { overflow-wrap: anywhere; }',
    '@media (max-width: 760px) {',
    'table, tbody, tr, td { display: block; width: 100%; }',
    'table { table-layout: auto; }',
    'thead { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }',
    'tr { margin: 0 0 12px; padding: 8px 10px; border: 1px solid #b9c0b8; border-radius: 8px; background: #fffdf7; }',
    'td { border: 0; padding: 4px 0; }',
    'td::before { content: attr(data-label); display: block; margin-bottom: 2px; font-size: 0.78rem; font-weight: 700; color: #3b443e; }',
    '}',
    'a { color: #174f3a; }',
    'article { border: 1px solid #b9c0b8; border-radius: 8px; padding: 12px 16px; margin: 12px 0; background: #fffdf7; }',
    '.meta { font-size: 0.9rem; }',
    '</style>',
    '</head>',
    '<body>',
    '<main id="main">',
    '<h1>WS20 local module catalog and website preview</h1>',
    '<p>' + escapeHtml(config.notice) + '</p>',
    '<p class="meta">Catalog digest: <code>' + escapeHtml(catalog.catalogDigest) + '</code> · Config digest: <code>' +
      escapeHtml(config.configDigest) + '</code> · Preview files: ' + escapeHtml(config.summary.siteCount) +
      ' sites / ' + escapeHtml(config.summary.pageCount) + ' pages / ' + escapeHtml(config.modulePreviews.caseCount) +
      ' module fixtures</p>',
    '<p><a href="registry.json">registry.json</a> · <a href="preview-config.json">preview-config.json</a> · ' +
      '<a href="sites/' + escapeHtml(config.sites[0].id) + '/index.html">first site preview</a></p>',
    '<h2>Generated config</h2>',
    '<p>schema=<code>' + escapeHtml(config.schema) + '</code> v' + config.version +
      ' · host=' + escapeHtml(config.preview.host) +
      ' · methods=' + config.preview.methods.map(escapeHtml).join(', ') +
      ' · readOnly=' + config.preview.readOnly + ' · exact=' + config.preview.exact +
      ' · network=' + config.preview.network + '</p>',
    '<p>Security policy: noArbitraryExecutableContent=' + config.securityPolicy.noArbitraryExecutableContent +
      ' · noScripts=' + config.securityPolicy.noScripts +
      ' · noRemoteAssets=' + config.securityPolicy.noRemoteAssets +
      ' · noNetworkRequests=' + config.securityPolicy.noNetworkRequests +
      ' · noPaidServices=' + config.securityPolicy.noPaidServices +
      ' · noLiveServices=' + config.securityPolicy.noLiveServices + '</p>',
    '<h2>Device widths</h2>',
    '<table><thead><tr><th>Device</th><th>Viewport</th></tr></thead><tbody>' + deviceRows + '</tbody></table>',
    '<p>Breakpoints: narrow max ' + config.breakpoints.narrowMaxPx + 'px · medium min ' +
      config.breakpoints.mediumMinPx + 'px · wide min ' + config.breakpoints.wideMinPx + 'px</p>',
    '<h2>Brand controls</h2>',
    renderBrandControls(config.brandControls),
    '<h2>Website previews</h2>',
    renderSiteList(config),
    '<h2>Module catalog (' + catalog.variantCount + ' variants / ' + catalog.familyCount + ' families)</h2>',
    '<p>Registry for AI tools: <a href="registry.json">registry.json</a>. Fixture cases: ' +
      catalog.fixtures.caseCount + ' (' + catalog.fixtures.presets.map(escapeHtml).join(', ') + ').</p>',
    renderVariantTable(catalog),
    '<h2>Isolated module previews</h2>',
    '<ul>' + renderModulePreviewList(previews) + '</ul>',
    '<p class="meta">' + escapeHtml(WS20_PREVIEW_NOTICE) + '</p>',
    '</main>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
  return html;
}

function modulePreviewFiles() {
  const previews = renderWs20ModulePreviews();
  return {
    previews,
    files: previews.map(preview => fileEntry(
      preview.previewPath,
      'module-preview',
      'text/html; charset=utf-8',
      // An isolated module has no other pages: its page links stay on the module.
      relativeLinks(preview.html, 'index.html', () => 'index.html'),
      {
        moduleId: preview.moduleId,
        preset: preview.preset,
        caseId: preview.caseId
      }
    ))
  };
}

function siteFiles(sitePreview) {
  const pages = new Map(sitePreview.routes.flatMap(route =>
    [route.urlPath, ...route.urlAliases].map(urlPath => [urlPath, route.localPath])));
  return sitePreview.files.map(file => {
    const localPath = sitePreview.previewRoot + file.localPath;
    const extra = {
      path: file.path,
      siteId: sitePreview.id
    };
    if (file.pageId !== undefined) {
      extra.pageId = file.pageId;
      extra.pageType = file.pageType;
      extra.urlPath = file.urlPath;
    }
    if (file.page !== undefined) extra.page = file.page;
    const content = file.contentType.startsWith('text/html')
      ? relativeLinks(file.content, file.localPath, urlPath => pages.get(urlPath))
      : file.content;
    return fileEntry(localPath, file.kind, file.contentType, content, extra);
  });
}

export function composeWs20Preview(options) {
  const opts = checkOptions(options, 'composeWs20Preview', ['sites']);
  let siteInputs;
  if (opts.sites !== undefined) {
    if (!Array.isArray(opts.sites) || opts.sites.length === 0) {
      throw new Ws20LocalError('invalid_preview_sites', 'composeWs20Preview sites must be a non-empty array', [makeError({
        code: 'invalid_preview_sites',
        path: 'sites',
        message: 'composeWs20Preview sites must be a non-empty array'
      })]);
    }
    siteInputs = opts.sites;
  } else {
    siteInputs = getWs20BundledSiteInputs();
  }
  const sitePreviews = [];
  const seenIds = new Set();
  for (const input of siteInputs) {
    const preview = composeWs20SitePreview(input);
    if (seenIds.has(preview.id)) {
      throw new Ws20LocalError('duplicate_preview_site_id', 'Preview site ids must be unique', [makeError({
        code: 'duplicate_preview_site_id',
        path: 'sites',
        message: 'Preview site ids must be unique: ' + preview.id
      })]);
    }
    seenIds.add(preview.id);
    sitePreviews.push(preview);
  }
  const config = buildWs20PreviewConfigFromSitePreviews(sitePreviews);
  const catalog = buildWs20Catalog({ previewConfig: config });
  const registry = buildWs20Registry({ catalog });
  const modulePreviewResult = modulePreviewFiles();
  const indexHtml = buildWs20PreviewIndexHtml({
    catalog,
    config,
    modulePreviews: modulePreviewResult.previews
  });
  const files = [];
  const seenPaths = new Set();
  const pushFile = file => {
    if (seenPaths.has(file.localPath)) {
      throw new Ws20LocalError('duplicate_preview_file', 'Preview file paths must be unique: ' + file.localPath);
    }
    seenPaths.add(file.localPath);
    files.push(file);
  };
  pushFile(fileEntry('index.html', 'catalog-index', 'text/html; charset=utf-8', indexHtml));
  pushFile(fileEntry(
    'preview-config.json',
    'preview-config',
    'application/json; charset=utf-8',
    JSON.stringify(config, null, 2) + '\n'
  ));
  pushFile(fileEntry(
    'registry.json',
    'registry',
    'application/json; charset=utf-8',
    JSON.stringify(registry, null, 2) + '\n'
  ));
  for (const preview of sitePreviews) {
    for (const file of siteFiles(preview)) pushFile(file);
  }
  for (const file of modulePreviewResult.files) pushFile(file);
  const previewDigest = digestCanonical(files.map(file => ({
    localPath: file.localPath,
    kind: file.kind,
    sha256: file.sha256,
    bytes: file.bytes
  })));
  const summary = {
    siteCount: config.summary.siteCount,
    pageCount: config.summary.pageCount,
    routeCount: config.summary.routeCount,
    fileCount: files.length,
    moduleCount: catalog.variantCount,
    moduleFamilyCount: catalog.familyCount,
    modulePreviewCount: catalog.variantCount,
    modulePreviewCaseCount: modulePreviewResult.previews.length,
    siteIds: [...config.summary.siteIds],
    indexBytes: files[0].bytes,
    configDigest: config.configDigest,
    catalogDigest: catalog.catalogDigest,
    registryDigest: registry.registryDigest,
    previewDigest,
    noExecutableContent: true,
    noRemoteAssets: true,
    noPaidOrLiveServices: true,
    exact: true
  };
  const bundle = {
    schema: WS20_PREVIEW_SCHEMA,
    version: WS20_PREVIEW_VERSION,
    ok: true,
    exact: true,
    notice: WS20_PREVIEW_NOTICE,
    config,
    catalog,
    files,
    summary,
    previewDigest
  };
  const scopeKeys = siteInputs
    .map(input => (isPlainObject(input) ? input.scopeKey : null))
    .filter(value => typeof value === 'string' && value.length > 0);
  const checked = validateWs20PreviewBundle(bundle, {
    expectedPreviewDigest: previewDigest,
    ...(scopeKeys.length > 0 ? { forbiddenLiterals: [...new Set(scopeKeys)] } : {})
  });
  if (!checked.ok) {
    throw new Ws20LocalError('preview_bundle_invalid', 'Local preview bundle failed validation: ' +
      checked.errors.map(entry => entry.code).slice(0, 4).join(', '), checked.errors);
  }
  return freezeDeep(bundle);
}

export function buildWs20PreviewRouteMap(bundle) {
  if (!isPlainObject(bundle) || !Array.isArray(bundle.files)) {
    throw new Ws20LocalError('invalid_preview_bundle', 'buildWs20PreviewRouteMap requires a composed preview bundle');
  }
  const routes = new Map();
  const add = (route, localPath) => {
    if (typeof route !== 'string' || !route.startsWith('/') || /[?#\\%]/.test(route) || route.includes('..') || route.includes('//') && route !== '/') {
      throw new Ws20LocalError('unsafe_preview_route', 'Refusing unsafe preview route: ' + String(route));
    }
    if (routes.has(route) && routes.get(route) !== localPath) {
      throw new Ws20LocalError('preview_route_collision', 'Preview route collision: ' + route);
    }
    routes.set(route, localPath);
  };
  add('/', 'index.html');
  add('/index.html', 'index.html');
  add('/preview-config.json', 'preview-config.json');
  add('/registry.json', 'registry.json');
  add('/catalog.json', 'registry.json');
  for (const file of bundle.files) {
    if (!isPlainObject(file) || typeof file.localPath !== 'string') continue;
    const localPath = file.localPath;
    if (localPath === 'index.html' || localPath === 'preview-config.json' || localPath === 'registry.json') continue;
    if (localPath.startsWith('sites/')) {
      const segments = localPath.split('/');
      if (segments.length < 3) continue;
      const siteId = segments[1];
      const rest = segments.slice(2).join('/');
      const absolute = '/sites/' + siteId + '/' + rest;
      add(absolute, localPath);
      if (rest.endsWith('index.html')) {
        const prefix = rest.slice(0, -'index.html'.length);
        add('/sites/' + siteId + '/' + prefix, localPath);
      }
      continue;
    }
    if (localPath.startsWith('modules/')) {
      const absolute = '/' + localPath;
      add(absolute, localPath);
      if (localPath.endsWith('/index.html')) {
        add('/' + localPath.slice(0, -'index.html'.length), localPath);
      }
    }
  }
  return routes;
}
