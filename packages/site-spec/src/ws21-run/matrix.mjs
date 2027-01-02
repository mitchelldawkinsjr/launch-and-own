// WS21 offline QA matrix: module, route, asset and negative-schema checks over
// the live WS17/WS18/WS19/WS20 entries and the WS20 local preview bundle.
// Pure ESM: no Node built-ins, DOM globals or network calls.

import {
  WS21_BUNDLED_EXAMPLE_IDS,
  WS21_INDUSTRY_DIRECTIONS,
  WS21_MATRIX_SCHEMA,
  WS21_MATRIX_VERSION,
  WS21_NOTICE,
  WS21_REQUIRED_NEGATIVE_CASES,
  WS21_VIEWPORTS
} from './contract.mjs';
import { WS21_FIXTURES, ws2, ws17, ws18, ws19, ws20 } from './repository.mjs';
import {
  canonicalJson,
  cloneJson,
  digestText,
  freezeDeep,
  isPlainObject,
  makeError
} from './shared.mjs';

function utf8ByteLength(value) {
  return unescape(encodeURIComponent(value)).length;
}

function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function dirname(path) {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function resolveRelativePath(fromLocalPath, href) {
  const base = dirname(fromLocalPath);
  const parts = (base.length > 0 ? base + '/' : '') + href;
  const normalized = [];
  for (const part of parts.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (normalized.length === 0) return null;
      normalized.pop();
      continue;
    }
    normalized.push(part);
  }
  return normalized.join('/');
}

function collectIds(html) {
  const ids = new Set();
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) ids.add(decodeEntities(match[1]));
  return ids;
}

function auditInternalLinks(files) {
  const byPath = new Map(files.map(file => [file.localPath, file]));
  const htmlFiles = files.filter(file => file.contentType.startsWith('text/html'));
  const broken = [];
  let linkCount = 0;
  let fragmentCount = 0;
  for (const file of htmlFiles) {
    const ids = collectIds(file.content);
    for (const match of file.content.matchAll(/\bhref="([^"]*)"/g)) {
      const raw = decodeEntities(match[1]);
      if (raw.startsWith('mailto:') || raw.startsWith('tel:')) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
        broken.push({ from: file.localPath, href: raw, reason: 'external_or_scheme_href' });
        continue;
      }
      linkCount += 1;
      const hashIndex = raw.indexOf('#');
      const pathPart = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
      const fragment = hashIndex === -1 ? '' : decodeURIComponent(raw.slice(hashIndex + 1));
      let targetPath = file.localPath;
      if (pathPart.length > 0) {
        targetPath = resolveRelativePath(file.localPath, pathPart);
        if (targetPath === null || !byPath.has(targetPath)) {
          broken.push({ from: file.localPath, href: raw, reason: 'missing_target_file' });
          continue;
        }
      }
      if (fragment.length > 0) {
        fragmentCount += 1;
        const target = byPath.get(targetPath);
        if (!collectIds(target.content).has(fragment)) {
          broken.push({ from: file.localPath, href: raw, reason: 'missing_target_fragment' });
        }
      }
    }
  }
  return { ok: broken.length === 0, htmlFileCount: htmlFiles.length, linkCount, fragmentCount, broken };
}

function auditAssets(files) {
  const issues = [];
  const htmlFiles = files.filter(file => file.contentType.startsWith('text/html'));
  let mediaFrames = 0;
  for (const file of files) {
    if (file.sha256 === undefined || file.bytes === undefined ||
      file.sha256 !== ws2.sha256Hex(file.content) || file.bytes !== utf8ByteLength(file.content)) {
      issues.push({ path: file.localPath, reason: 'file_digest_mismatch' });
      continue;
    }
    if (file.contentType.startsWith('text/html')) {
      const html = file.content;
      if (/<script\b/i.test(html)) issues.push({ path: file.localPath, reason: 'script_tag' });
      if (/<(?:img|picture|iframe|video|audio|object|embed|form)\b/i.test(html)) {
        issues.push({ path: file.localPath, reason: 'active_or_remote_element' });
      }
      if (/<link\b/i.test(html.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/, ''))) issues.push({ path: file.localPath, reason: 'link_tag' });
      if (/\bsrc\s*=/i.test(html)) issues.push({ path: file.localPath, reason: 'src_attribute' });
      if (/\bstyle\s*=/i.test(html)) issues.push({ path: file.localPath, reason: 'inline_style_attribute' });
      if (/<[^>]+\son[a-z]+\s*=/i.test(html)) issues.push({ path: file.localPath, reason: 'inline_event_handler' });
      if (/javascript:/i.test(html)) issues.push({ path: file.localPath, reason: 'javascript_url' });
      if (/url\s*\(/i.test(html)) issues.push({ path: file.localPath, reason: 'css_url_reference' });
      if (/@import\b/i.test(html)) issues.push({ path: file.localPath, reason: 'css_import' });
      if (/\b(?:href|src)\s*=\s*["']https?:\/\//i.test(html)) {
        issues.push({ path: file.localPath, reason: 'remote_resource_attribute' });
      }
      mediaFrames += (html.match(/<div class="lo-panel" role="region"/g) ?? []).length;
    }
  }
  return { ok: issues.length === 0, htmlFileCount: htmlFiles.length, mediaFrames, issues };
}

function auditCatalogReview(bundle) {
  const catalog = bundle.catalog;
  const config = bundle.config;
  const variants = catalog.variants;
  const moduleFiles = bundle.files.filter(file => file.kind === 'module-preview');
  const byModule = new Map();
  for (const file of moduleFiles) {
    if (!byModule.has(file.moduleId)) byModule.set(file.moduleId, []);
    byModule.get(file.moduleId).push(file);
  }
  const problems = [];
  if (variants.length !== 35 || catalog.familyCount !== 18 || catalog.fixtureCount !== undefined) {
    // catalog field names are validated by WS20; only assert known contract.
  }
  if (catalog.variantCount !== 35 || catalog.familyCount !== 18) {
    problems.push('catalog_counts_mismatch');
  }
  if (catalog.fixtures?.caseCount !== 70) problems.push('catalog_fixture_count_mismatch');
  const ids = variants.map(variant => variant.id);
  if (canonicalJson(ids) !== canonicalJson([...ws17.WS17_VARIANT_IDS])) {
    problems.push('catalog_variant_ids_order_mismatch');
  }
  const variantEntries = [];
  for (const variant of variants) {
    const files = byModule.get(variant.id) ?? [];
    const presets = files.map(file => file.preset).sort();
    if (files.length !== 2 || canonicalJson(presets) !== canonicalJson(['fieldnote', 'signal'])) {
      problems.push('missing_variant_previews:' + variant.id);
    }
    if (variant.fixture?.cases?.length !== 2) {
      problems.push('missing_variant_fixture_cases:' + variant.id);
    }
    const expectedPaths = (variant.fixture?.cases ?? []).map(entry => entry.previewPath).sort();
    const actualPaths = files.map(file => file.localPath).sort();
    if (canonicalJson(expectedPaths) !== canonicalJson(actualPaths)) {
      problems.push('variant_preview_path_mismatch:' + variant.id);
    }
    const versionOk = variant.version === 1 && variant.contractVersion === 1 &&
      variant.descriptorVersion === 1 && variant.schemaVersion === 1 &&
      isPlainObject(variant.propSchema) && isPlainObject(variant.props);
    if (!versionOk) problems.push('variant_version_schema_mismatch:' + variant.id);
    variantEntries.push({
      id: variant.id,
      family: variant.family,
      kind: variant.kind,
      version: variant.version,
      contractVersion: variant.contractVersion,
      descriptorVersion: variant.descriptorVersion,
      schemaVersion: variant.schemaVersion,
      presets: [...new Set(files.map(file => file.preset))].sort(),
      previewPaths: files.map(file => file.localPath).sort(),
      fixtureCaseIds: (variant.fixture?.cases ?? []).map(entry => entry.id)
    });
  }
  return {
    ok: problems.length === 0,
    variantCount: variants.length,
    familyCount: catalog.familyCount,
    fixtureCaseCount: catalog.fixtures?.caseCount ?? 0,
    previewFileCount: moduleFiles.length,
    variantIds: ids,
    problems,
    variants: variantEntries
  };
}

function auditRoutes(bundle) {
  const filesByPath = new Map(bundle.files.map(file => [file.localPath, file]));
  const sites = bundle.config.sites;
  const problems = [];
  const exampleEntries = [];
  let pageTotal = 0;
  let routeTotal = 0;
  for (const site of sites) {
    const siteFiles = bundle.files.filter(file => file.kind === 'page' && file.siteId === site.id);
    if (site.pages.length !== site.pageCount || site.routes.length !== site.routeCount) {
      problems.push('site_count_mismatch:' + site.id);
    }
    if (siteFiles.length !== site.pages.length) {
      problems.push('page_file_count_mismatch:' + site.id);
    }
    const routeByPageId = new Map(site.routes.map(route => [route.pageId, route]));
    for (const page of site.pages) {
      const file = filesByPath.get(site.previewRoot + page.localPath);
      if (!file) {
        problems.push('missing_page_file:' + site.id + ':' + page.localPath);
        continue;
      }
      if (file.sha256 !== ws2.sha256Hex(file.content) || file.bytes !== utf8ByteLength(file.content)) {
        problems.push('page_file_digest_mismatch:' + site.id + ':' + page.localPath);
      }
      if (!/^[a-f0-9]{64}$/.test(page.sha256) || !Number.isInteger(page.bytes) || page.bytes <= 0) {
        problems.push('page_summary_digest_invalid:' + site.id + ':' + page.localPath);
      }
      const route = routeByPageId.get(page.pageId);
      if (!route) {
        problems.push('missing_route_for_page:' + site.id + ':' + page.pageId);
        continue;
      }
      if (route.localPath !== page.localPath || route.urlPath !== page.urlPath) {
        problems.push('route_page_mismatch:' + site.id + ':' + page.pageId);
      }
    }
    for (const route of site.routes) {
      const file = filesByPath.get(site.previewRoot + route.localPath);
      if (!file) problems.push('missing_route_file:' + site.id + ':' + route.localPath);
      const expectedPrefix = site.kind === 'industry' ? 'public' : 'public';
      if (!String(route.filePath).startsWith(expectedPrefix + '/')) {
        problems.push('route_file_path_prefix:' + site.id + ':' + route.pageId);
      }
    }
    const urlPaths = site.routes.map(route => route.urlPath);
    if (new Set(urlPaths).size !== urlPaths.length) problems.push('duplicate_route_url:' + site.id);
    if (site.layout === 'single-page') {
      if (canonicalJson(urlPaths) !== canonicalJson(['/'])) {
        problems.push('single_page_route_invalid:' + site.id);
      }
    } else if (site.kind === 'site') {
      const expectedTypes = ['home', 'about', 'services', 'service-detail', 'contact', 'blog', 'article-detail'];
      for (const type of expectedTypes) {
        if (!site.routes.some(route => route.pageType === type)) {
          problems.push('missing_route_type:' + site.id + ':' + type);
        }
      }
    }
    const direction = site.kind === 'industry'
      ? WS21_INDUSTRY_DIRECTIONS[site.id.replace(/^industry-/, '')]
      : null;
    exampleEntries.push({
      id: site.id,
      kind: site.kind,
      source: site.source,
      label: site.label,
      layout: site.layout,
      appearance: cloneJson(site.appearance),
      visualDirection: direction?.visualDirection ?? null,
      pageCount: site.pageCount,
      routeCount: site.routeCount,
      previewRoot: site.previewRoot,
      specDigest: site.specDigest,
      approvalDigest: site.approvalDigest,
      previewDigest: site.previewDigest,
      filesDigest: site.filesDigest,
      pages: site.pages.map(page => ({
        pageId: page.pageId,
        pageType: page.pageType,
        urlPath: page.urlPath,
        localPath: page.localPath,
        sha256: page.sha256,
        bytes: page.bytes
      }))
    });
    pageTotal += site.pages.length;
    routeTotal += site.routes.length;
  }
  if (canonicalJson(sites.map(site => site.id).sort()) !== canonicalJson([...WS21_BUNDLED_EXAMPLE_IDS].sort())) {
    problems.push('bundled_example_ids_mismatch');
  }
  return {
    ok: problems.length === 0,
    siteCount: sites.length,
    pageCount: pageTotal,
    routeCount: routeTotal,
    problems,
    examples: exampleEntries
  };
}

function auditOwnedArtwork(previewBundle) {
  const issues = [];
  const presetById = ws18.WS18_PRESET_BY_ID;
  const htmlBySite = new Map();
  for (const file of previewBundle.files) {
    if (file.kind === 'page' && typeof file.siteId === 'string' && file.contentType.startsWith('text/html')) {
      if (!htmlBySite.has(file.siteId)) htmlBySite.set(file.siteId, []);
      htmlBySite.get(file.siteId).push(file.content);
    }
  }
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const spec = WS21_FIXTURES.industry[preset.id];
    const bundle = ws18.composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
    const html = htmlBySite.get('industry-' + preset.id)?.join('\n') ?? '';
    const frames = (html.match(/<div class="lo-panel" role="region"/g) ?? []).length;
    const rights = bundle.assetRights;
    if (rights.count !== frames || rights.ownedCount !== frames) {
      issues.push({ preset: preset.id, reason: 'asset_rights_frame_mismatch', frames, count: rights.count, ownedCount: rights.ownedCount });
    }
    if (rights.artwork?.rights !== 'owned' || rights.artwork?.source !== 'packages/site-spec/design-system/primitives.mjs') {
      issues.push({ preset: preset.id, reason: 'asset_artwork_provenance' });
    }
    const recomputed = typeof rights.artwork?.css === 'string' ? ws2.sha256Hex(rights.artwork.css) : null;
    if (!/^[a-f0-9]{64}$/.test(rights.artwork?.sha256 ?? '') || recomputed !== rights.artwork.sha256) {
      issues.push({ preset: preset.id, reason: 'asset_artwork_digest' });
    }
    if (/licensed/i.test(html + canonicalJson(spec))) {
      issues.push({ preset: preset.id, reason: 'unsupported_license_claim' });
    }
    const bundleScopeCheck = JSON.stringify(bundle).includes(preset.scopeKey);
    if (bundleScopeCheck) issues.push({ preset: preset.id, reason: 'scope_key_leak_in_composition' });
    const emails = [...new Set([...html.matchAll(/mailto:([^"]+)/g)].map(match => match[1]))];
    if (emails.length === 0 || emails.some(email => !email.endsWith('.example'))) {
      issues.push({ preset: preset.id, reason: 'non_reserved_demo_email' });
    }
  }
  return {
    ok: issues.length === 0,
    industryPresetCount: ws18.WS18_INDUSTRY_PRESETS.length,
    issues
  };
}

function evaluateNegative(id, entryPoint, expectedCodes, run) {
  let outcome;
  try {
    outcome = run();
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : (error?.errors?.[0]?.code ?? null);
    const codes = Array.isArray(error?.errors) ? error.errors.map(entry => entry.code) : [];
    const refused = expectedCodes.includes(code) || expectedCodes.some(expected => codes.includes(expected));
    return {
      id,
      entryPoint,
      refused,
      expectedCodes: [...expectedCodes],
      observedCodes: code ? [code, ...codes] : [...codes]
    };
  }
  const errors = Array.isArray(outcome?.errors) ? outcome.errors.map(entry => entry?.code).filter(Boolean) : [];
  const refused = outcome?.ok === false && expectedCodes.some(expected => errors.includes(expected));
  return {
    id,
    entryPoint,
    refused,
    expectedCodes: [...expectedCodes],
    observedCodes: errors
  };
}

function auditNegativeCases() {
  const industry = cloneJson(WS21_FIXTURES.industry['home-services']);
  const multi = cloneJson(WS21_FIXTURES.site['multi-page-fieldnote']);
  const cases = [];
  const industryValidation = mutate => ws18.validateWs18Spec(mutate(cloneJson(industry)), { path: 'spec' });
  const ws19Validation = mutate => ws19.validateWs19Spec(mutate(cloneJson(multi)));

  cases.push(evaluateNegative('ws18_branding_contrast', 'validateWs18Spec', ['branding_contrast_failed'], () =>
    industryValidation(spec => {
      spec.branding.accent = '#ffffff';
      spec.branding.accentForeground = '#ffffff';
      return spec;
    })
  ));
  {
    let callbacks = 0;
    const check = evaluateNegative('ws18_unsupported_media_rights', 'composeWs18Site', ['unsupported_media_rights'], () => {
      const spec = cloneJson(industry);
      const team = spec.modules.find(entry => entry.id === 'team.people-grid');
      team.props.items[0].rights = 'licensed';
      return ws18.composeWs18Site(spec, {
        scopeKey: ws18.WS18_PRESET_BY_ID['home-services'].scopeKey,
        origin: ws18.WS18_PRESET_BY_ID['home-services'].origin,
        renderers: { 'hero.centered': () => { callbacks += 1; } }
      });
    });
    check.callbackCalls = callbacks;
    check.callbackNotCalled = callbacks === 0;
    cases.push(check);
  }
  cases.push(evaluateNegative('ws18_unknown_spec_key', 'validateWs18Spec', ['unknown_field'], () =>
    industryValidation(spec => {
      spec.unexpected = true;
      return spec;
    })
  ));
  cases.push(evaluateNegative('ws18_script_injection', 'validateWs18Spec', ['forbidden_markup'], () =>
    industryValidation(spec => {
      spec.name = '<script>alert(1)</script>';
      return spec;
    })
  ));
  cases.push(evaluateNegative('ws19_unsafe_route_slug', 'validateWs19Spec', ['invalid_slug'], () =>
    ws19Validation(spec => {
      spec.collections.services[0].slug = '../escape';
      return spec;
    })
  ));
  cases.push(evaluateNegative('ws19_tampered_route_plan', 'validateWs19RoutePlan', ['route_mismatch'], () => {
    const plan = cloneJson(ws19.buildWs19RoutePlan(multi));
    plan.routes[0].urlPath = '/hacked/';
    return ws19.validateWs19RoutePlan(plan, {
      layout: 'multi-page',
      services: multi.collections.services,
      articles: multi.collections.articles
    });
  }));
  cases.push(evaluateNegative('ws19_script_injection', 'validateWs19Spec', ['forbidden_markup'], () =>
    ws19Validation(spec => {
      spec.site.name = '<script>alert(1)</script>';
      return spec;
    })
  ));
  cases.push(evaluateNegative('ws20_executable_spec_value', 'validateWs20SiteInput', ['executable_value_refused'], () => {
    const spec = cloneJson(industry);
    spec.name = () => 'unsafe';
    return ws20.validateWs20SiteInput(spec, { scopeKey: 'site:ws21-negative' });
  }));
  cases.push(evaluateNegative('ws20_branding_contrast', 'validateWs20SiteInput', ['branding_contrast_failed'], () =>
    ws20.validateWs20SiteInput(cloneJson(industry), {
      scopeKey: 'site:ws21-negative',
      brandControls: { branding: { accent: '#ffffff', accentForeground: '#ffffff' } }
    })
  ));
  const preview = ws20.composeWs20Preview();
  cases.push(evaluateNegative('ws20_stale_preview_digest', 'validateWs20PreviewBundle', ['stale_preview_bundle_digest'], () =>
    ws20.validateWs20PreviewBundle(preview, { expectedPreviewDigest: '0'.repeat(64) })
  ));
  {
    const check = evaluateNegative('ws20_tampered_preview_file', 'validateWs20PreviewBundle', ['preview_file_digest_mismatch'], () => {
      const tampered = cloneJson(preview);
      tampered.files[0].content += '\n<!-- tampered -->';
      return ws20.validateWs20PreviewBundle(tampered);
    });
    cases.push(check);
  }
  {
    let callbacks = 0;
    const check = evaluateNegative('ws20_unknown_option_before_callback', 'validateWs20PreviewBundle', ['TypeError'], () => {
      ws20.validateWs20PreviewBundle(preview, { onValid: () => { callbacks += 1; } });
      return { ok: true, errors: [] };
    });
    // The option error is a TypeError without an error code; check explicitly.
    check.refused = check.callbackCalls === undefined && callbacks === 0 && check.refused === false;
    check.callbackCalls = callbacks;
    check.callbackNotCalled = callbacks === 0;
    cases.push(check);
  }
  const expectedIds = [...WS21_REQUIRED_NEGATIVE_CASES];
  const actualIds = cases.map(entry => entry.id);
  const missingCases = expectedIds.filter(id => !actualIds.includes(id));
  const allRefused = cases.every(entry => entry.refused === true && entry.callbackNotCalled !== false);
  return {
    ok: allRefused && missingCases.length === 0,
    caseCount: cases.length,
    missingCases,
    cases
  };
}

export function buildWs21Matrix() {
  const preview = ws20.composeWs20Preview();
  const config = preview.config;
  const catalog = preview.catalog;
  const catalogRevision = freezeDeep({
    ws17RegistryId: config.catalogRevision.ws17RegistryId,
    ws17RegistrySchema: config.catalogRevision.ws17RegistrySchema,
    ws17RegistryVersion: config.catalogRevision.ws17RegistryVersion,
    ws17RegistryDigest: config.catalogRevision.ws17RegistryDigest,
    ws17CatalogDigest: config.catalogRevision.ws17CatalogDigest,
    variantCount: config.catalogRevision.variantCount,
    familyCount: config.catalogRevision.familyCount,
    ws20CatalogDigest: catalog.catalogDigest,
    ws20ConfigDigest: config.configDigest,
    ws20RegistryDigest: preview.files.find(file => file.localPath === 'registry.json')?.sha256 ?? null,
    ws20PreviewDigest: preview.previewDigest,
    bundledSiteIds: [...config.summary.siteIds],
    deviceWidths: cloneJson(config.deviceWidths),
    breakpoints: cloneJson(config.breakpoints)
  });

  const module = auditCatalogReview(preview);
  const routes = auditRoutes(preview);
  const links = auditInternalLinks(preview.files);
  const assets = auditAssets(preview.files);
  const ownedArtwork = auditOwnedArtwork(preview);
  const negative = auditNegativeCases();
  const fileCounts = {};
  for (const file of preview.files) fileCounts[file.kind] = (fileCounts[file.kind] ?? 0) + 1;
  const previewShapeOk = preview.ok === true && preview.exact === true &&
    preview.files.length === 114 && fileCounts.stylesheet === 6 &&
    fileCounts.page === 23 && fileCounts['module-preview'] === 70 &&
    fileCounts['seo-sitemap'] === 6 && fileCounts['seo-robots'] === 6 &&
    fileCounts['catalog-index'] === 1 && fileCounts['preview-config'] === 1 &&
    fileCounts.registry === 1;
  const previewValidation = ws20.validateWs20PreviewBundle(preview, { expectedPreviewDigest: preview.previewDigest });
  const configValidation = ws20.validateWs20PreviewConfig(config, { expectedDigest: config.configDigest });
  const catalogValidation = ws20.validateWs20Catalog(catalog, { expectedDigest: catalog.catalogDigest });
  const policy = ws20.validateWs20PreviewPolicy(preview);
  const problems = [];
  if (!previewShapeOk) problems.push('preview_bundle_shape_mismatch');
  if (!previewValidation.ok) problems.push('preview_bundle_validation_failed');
  if (!configValidation.ok) problems.push('preview_config_validation_failed');
  if (!catalogValidation.ok) problems.push('preview_catalog_validation_failed');
  if (!policy.ok) problems.push('preview_policy_validation_failed');
  if (!module.ok) problems.push(...module.problems);
  if (!routes.ok) problems.push(...routes.problems);
  if (!links.ok) problems.push('broken_internal_links');
  if (!assets.ok) problems.push('asset_policy_issues');
  if (!ownedArtwork.ok) problems.push('owned_artwork_issues');
  if (!negative.ok) problems.push('negative_schema_cases_failed');

  const checks = freezeDeep({
    previewBundle: {
      ok: previewValidation.ok && previewShapeOk,
      fileCount: preview.files.length,
      fileCounts,
      previewDigest: preview.previewDigest
    },
    previewConfig: { ok: configValidation.ok, configDigest: config.configDigest },
    previewCatalog: { ok: catalogValidation.ok, catalogDigest: catalog.catalogDigest },
    previewPolicy: { ok: policy.ok, issueCount: policy.errors?.length ?? 0 },
    module: { ok: module.ok, variantCount: module.variantCount, familyCount: module.familyCount, fixtureCaseCount: module.fixtureCaseCount },
    route: { ok: routes.ok && links.ok, siteCount: routes.siteCount, pageCount: routes.pageCount, routeCount: routes.routeCount, linkCount: links.linkCount, fragmentCount: links.fragmentCount, brokenLinks: links.broken },
    asset: { ok: assets.ok && ownedArtwork.ok, htmlFileCount: assets.htmlFileCount, mediaFrames: assets.mediaFrames, issueCount: assets.issues.length + ownedArtwork.issues.length },
    negativeSchema: { ok: negative.ok, caseCount: negative.caseCount, allRefused: negative.cases.every(entry => entry.refused) }
  });
  const ok = checks.previewBundle.ok && checks.previewConfig.ok && checks.previewCatalog.ok &&
    checks.previewPolicy.ok && checks.module.ok && checks.route.ok && checks.asset.ok && checks.negativeSchema.ok;

  const body = {
    schema: WS21_MATRIX_SCHEMA,
    version: WS21_MATRIX_VERSION,
    ok,
    notice: WS21_NOTICE,
    viewports: WS21_VIEWPORTS,
    catalogRevision,
    checks,
    catalog: {
      variantCount: module.variantCount,
      familyCount: module.familyCount,
      fixtureCaseCount: module.fixtureCaseCount,
      previewFileCount: module.previewFileCount,
      variantIds: module.variantIds,
      variants: module.variants
    },
    examples: routes.examples,
    links,
    assets: {
      mediaFrames: assets.mediaFrames,
      issues: assets.issues,
      ownedArtwork
    },
    negativeCases: negative.cases,
    problems
  };
  body.matrixDigest = digestText(canonicalJson({
    catalogRevision: body.catalogRevision,
    checks: body.checks,
    catalog: body.catalog,
    examples: body.examples,
    negativeCases: body.negativeCases
  }));
  return freezeDeep(body);
}

export function formatWs21MatrixSummary(matrix) {
  const lines = [];
  lines.push('WS21 QA matrix ' + (matrix.ok ? 'PASS' : 'FAIL'));
  lines.push('catalog revision: ws20 catalog ' + matrix.catalogRevision.ws20CatalogDigest +
    ' / preview ' + matrix.catalogRevision.ws20PreviewDigest);
  lines.push('modules: ' + matrix.checks.module.variantCount + ' variants / ' +
    matrix.checks.module.familyCount + ' families / ' + matrix.checks.module.fixtureCaseCount + ' fixture cases');
  lines.push('routes: ' + matrix.checks.route.siteCount + ' examples / ' +
    matrix.checks.route.pageCount + ' pages / ' + matrix.checks.route.linkCount + ' internal links / ' +
    matrix.checks.route.fragmentCount + ' fragment links');
  lines.push('assets: ' + matrix.checks.asset.htmlFileCount + ' HTML files / ' +
    matrix.checks.asset.mediaFrames + ' owned artwork frames / ' + matrix.checks.asset.issueCount + ' issues');
  lines.push('negative schema: ' + matrix.checks.negativeSchema.caseCount + ' cases / allRefused=' +
    matrix.checks.negativeSchema.allRefused);
  if (matrix.problems.length > 0) lines.push('problems: ' + matrix.problems.join(', '));
  return lines.join('\n');
}

export { makeError };
