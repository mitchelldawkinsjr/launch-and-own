import { stylesheetLink } from '../../../../src/ws3-define/safety.mjs';
// WS20 validation: site input validation, brand control overrides, catalog /
// registry / generated config / preview bundle and content policy checks.
// Pure ESM: no Node built-ins, DOM globals, dynamic imports or network calls.

import { ws3, ws4, ws17, ws18, ws19 } from './repository.mjs';
import {
  WS20_CATALOG_SCHEMA,
  WS20_CATALOG_VERSION,
  WS20_PREVIEW_CONFIG_SCHEMA,
  WS20_PREVIEW_CONFIG_VERSION,
  WS20_PREVIEW_SCHEMA,
  WS20_PREVIEW_VERSION,
  WS20_REGISTRY_SCHEMA,
  WS20_REGISTRY_VERSION,
  WS20_SECURITY_POLICY,
  WS20_VALIDATION_SCHEMA,
  WS20_VALIDATION_VERSION,
  WS20_LIMITS,
  WS20_BREAKPOINTS,
  WS20_DEVICE_WIDTHS
} from './contract.mjs';
import { applyWs20BrandControls, buildWs20BrandControls } from './brand.mjs';
import {
  Ws20LocalError,
  assertSafeRelativePath,
  checkOptions,
  cloneJson,
  digestCanonical,
  formatErrors,
  freezeDeep,
  isPlainObject,
  makeError,
  normalizeErrors,
  safeErrorMessage,
  safeLabel,
  scanExecutableValues,
  sha256Text,
  utf8Bytes,
  validateSiteId
} from './shared.mjs';

const HEX64 = /^[a-f0-9]{64}$/;
const SITE_KINDS = Object.freeze(['industry', 'site']);

function finalizeValidation(result) {
  const errors = normalizeErrors(result.errors ?? []);
  return freezeDeep({
    schema: WS20_VALIDATION_SCHEMA,
    version: WS20_VALIDATION_VERSION,
    ok: errors.length === 0,
    kind: typeof result.kind === 'string' ? result.kind : null,
    layout: typeof result.layout === 'string' ? result.layout : null,
    preset: typeof result.preset === 'string' ? result.preset : null,
    colorMode: typeof result.colorMode === 'string' ? result.colorMode : null,
    density: typeof result.density === 'string' ? result.density : null,
    branding: isPlainObject(result.branding) ? cloneJson(result.branding, 'branding') : {},
    brandName: typeof result.brandName === 'string' ? result.brandName : null,
    contrastPasses: result.contrastPasses === true,
    moduleCount: Number.isInteger(result.moduleCount) ? result.moduleCount : 0,
    pageCount: Number.isInteger(result.pageCount) ? result.pageCount : 0,
    routeCount: Number.isInteger(result.routeCount) ? result.routeCount : 0,
    usedModules: Array.isArray(result.usedModules) ? Object.freeze([...result.usedModules]) : Object.freeze([]),
    origin: typeof result.origin === 'string' ? result.origin : null,
    controlsApplied: isPlainObject(result.controlsApplied) ? cloneJson(result.controlsApplied, 'controlsApplied') : null,
    dependencies: isPlainObject(result.dependencies) ? cloneJson(result.dependencies, 'dependencies') : null,
    errors,
    formattedErrors: formatErrors(errors)
  });
}

export function detectWs20SiteKind(spec) {
  if (!isPlainObject(spec)) return null;
  if (spec.schema === ws19.MULTI_PAGE_SPEC_SCHEMA && spec.version === ws19.MULTI_PAGE_SPEC_VERSION) return 'site';
  if (spec.version === 2 && Array.isArray(spec.modules)) return 'industry';
  return null;
}

function selfMismatch(kind, detected) {
  return finalizeValidation({
    kind,
    errors: [makeError({
      code: 'site_kind_mismatch',
      path: 'kind',
      message: 'Requested preview kind ' + safeLabel(kind) + ' does not match detected ' + safeLabel(detected)
    })]
  });
}

export function validateWs20SiteInput(spec, options) {
  const opts = checkOptions(options, 'validateWs20SiteInput', [
    'kind', 'scopeKey', 'origin', 'brandControls', 'requireScope'
  ]);
  const executable = scanExecutableValues(spec, 'spec');
  if (executable.length > 0) {
    return finalizeValidation({ kind: opts.kind ?? null, errors: executable });
  }
  if (!isPlainObject(spec)) {
    return finalizeValidation({
      kind: opts.kind ?? null,
      errors: [makeError({
        code: 'invalid_site_spec',
        path: 'spec',
        message: 'Site spec must be a closed JSON object'
      })]
    });
  }
  const detected = detectWs20SiteKind(spec);
  let kind = opts.kind;
  if (kind !== undefined) {
    if (kind !== 'industry' && kind !== 'site') {
      return finalizeValidation({
        kind: null,
        errors: [makeError({
          code: 'unsupported_site_kind',
          path: 'kind',
          message: 'Preview kind must be industry or site'
        })]
      });
    }
    if (detected !== null && detected !== kind) return selfMismatch(kind, detected);
  } else {
    kind = detected;
  }
  if (kind === null) {
    return finalizeValidation({
      kind: null,
      errors: [makeError({
        code: 'unsupported_site_kind',
        path: 'spec',
        message: 'Spec must be a WS18 version:2 industry spec or a WS19 multi-page-site version:1 document'
      })]
    });
  }
  let workingSpec = spec;
  let controlsApplied = null;
  if (opts.brandControls !== undefined) {
    let applied;
    try {
      applied = applyWs20BrandControls(spec, kind, opts.brandControls);
    } catch (error) {
      const errors = error instanceof Ws20LocalError && error.errors.length > 0
        ? error.errors
        : [makeError({
          code: typeof error?.code === 'string' ? error.code : 'invalid_brand_controls',
          path: 'brandControls',
          message: safeErrorMessage(error, 'Brand controls are invalid')
        })];
      return finalizeValidation({ kind, errors });
    }
    if (!applied.ok) return finalizeValidation({ kind, errors: applied.errors });
    workingSpec = applied.spec;
    controlsApplied = applied.controlsApplied;
  }
  const requireScope = opts.requireScope !== undefined ? Boolean(opts.requireScope) : opts.scopeKey !== undefined;
  const baseOptions = {
    requireScope,
    ...(opts.scopeKey !== undefined ? { scopeKey: opts.scopeKey } : {}),
    ...(opts.origin !== undefined ? { origin: opts.origin } : {})
  };
  let checked;
  try {
    checked = kind === 'industry'
      ? ws18.validateWs18ForComposition(workingSpec, baseOptions)
      : ws19.validateWs19ForComposition(workingSpec, baseOptions);
  } catch (error) {
    return finalizeValidation({
      kind,
      errors: [makeError({
        code: typeof error?.code === 'string' ? error.code : 'validation_failed',
        path: 'spec',
        message: safeErrorMessage(error, 'Site validation failed')
      })]
    });
  }
  if (!checked.ok) {
    return finalizeValidation({
      kind,
      origin: checked.origin ?? null,
      controlsApplied,
      errors: checked.errors
    });
  }
  if (kind === 'industry') {
    const validation = checked.validation;
    const normalized = validation.normalized;
    const appearance = validation.appearance;
    return finalizeValidation({
      kind,
      layout: normalized?.layout ?? null,
      preset: normalized?.preset ?? null,
      colorMode: normalized?.colorMode ?? null,
      density: normalized?.density ?? null,
      branding: normalized?.branding ?? {},
      brandName: appearance?.brandName ?? null,
      contrastPasses: appearance?.contrastPasses === true,
      moduleCount: Array.isArray(validation.modules) ? validation.modules.length : 0,
      pageCount: Array.isArray(validation.pages) ? validation.pages.length : 0,
      routeCount: Array.isArray(validation.pages) ? validation.pages.length : 0,
      usedModules: validation.composition?.usedCatalogVariants ?? [],
      origin: checked.origin ?? null,
      controlsApplied,
      dependencies: checked.dependencies?.summary ?? null,
      errors: []
    });
  }
  const validation = checked.validation;
  const normalized = validation.normalized;
  const summary = validation.summary;
  let resolvedAppearance = null;
  if (normalized?.site) {
    try {
      resolvedAppearance = ws4.resolveAppearance({
        preset: normalized.site.preset,
        colorMode: normalized.site.colorMode,
        density: normalized.site.density,
        branding: normalized.site.branding
      });
    } catch {
      resolvedAppearance = null;
    }
  }
  const appearance = resolvedAppearance ?? normalized?.appearance ?? null;
  return finalizeValidation({
    kind,
    layout: summary?.layout ?? normalized?.site?.layout ?? null,
    preset: normalized?.site?.preset ?? null,
    colorMode: normalized?.site?.colorMode ?? null,
    density: normalized?.site?.density ?? null,
    branding: normalized?.site?.branding ?? {},
    brandName: typeof resolvedAppearance?.brandName === 'string'
      ? resolvedAppearance.brandName
      : (typeof appearance?.brandName === 'string'
        ? appearance.brandName
        : (normalized?.site ? ws4.brandingDefaultsFor(normalized.site.preset) : null)),
    contrastPasses: resolvedAppearance
      ? resolvedAppearance.contrast.passes === true
      : appearance?.contrastPasses === true,
    moduleCount: Object.values(summary?.moduleCounts ?? {}).reduce((sum, count) => sum + (Number.isInteger(count) ? count : 0), 0),
    pageCount: summary?.pageCount ?? 0,
    routeCount: summary?.routeCount ?? 0,
    usedModules: summary?.usedModules ?? [],
    origin: checked.origin ?? null,
    controlsApplied,
    dependencies: null,
    errors: []
  });
}

export function formatWs20Errors(errors) {
  return formatErrors(errors);
}

function digestOption(options, label, allowed) {
  const opts = checkOptions(options, label, allowed);
  const expected = opts.expectedDigest;
  if (expected !== undefined && (typeof expected !== 'string' || !HEX64.test(expected))) {
    return {
      opts,
      invalid: true,
      error: makeError({
        code: 'invalid_expected_digest',
        path: 'expectedDigest',
        message: 'expectedDigest must be a 64-character lowercase hex digest'
      })
    };
  }
  return { opts, invalid: false, error: null };
}

function checkDigestMatches(actual, expected, code, path, label) {
  if (typeof expected !== 'string') return null;
  if (actual === expected) return null;
  return makeError({
    code,
    path,
    message: label + ' does not match the expected digest; evidence is stale or substituted'
  });
}

function validateDeviceWidths(value, errors) {
  if (!Array.isArray(value) || value.length !== WS20_DEVICE_WIDTHS.length) {
    errors.push(makeError({
      code: 'invalid_device_widths',
      path: 'deviceWidths',
      message: 'Device widths must list mobile, tablet and desktop viewports'
    }));
    return;
  }
  WS20_DEVICE_WIDTHS.forEach((expected, index) => {
    const actual = value[index];
    if (!isPlainObject(actual) || actual.id !== expected.id || actual.width !== expected.width ||
      actual.height !== expected.height || actual.label !== expected.label) {
      errors.push(makeError({
        code: 'invalid_device_width',
        path: 'deviceWidths[' + index + ']',
        message: 'Device width entry does not match the approved viewport contract'
      }));
    }
  });
}

function validateBreakpoints(value, errors) {
  if (!isPlainObject(value) || value.narrowMaxPx !== WS20_BREAKPOINTS.narrowMaxPx ||
    value.mediumMinPx !== WS20_BREAKPOINTS.mediumMinPx || value.wideMinPx !== WS20_BREAKPOINTS.wideMinPx ||
    Object.keys(value).length !== 3) {
    errors.push(makeError({
      code: 'invalid_breakpoints',
      path: 'breakpoints',
      message: 'Breakpoints must match the approved 640/720/1024 responsive contract'
    }));
  }
}

function validateSitePageEntry(entry, path, errors) {
  if (!isPlainObject(entry)) {
    errors.push(makeError({ code: 'invalid_preview_page', path, message: 'Preview page entry must be an object' }));
    return;
  }
  const allowed = ['pageId', 'pageType', 'parentPageId', 'collection', 'slug', 'urlPath', 'urlAliases', 'path', 'localPath', 'title', 'description', 'sha256', 'bytes'];
  for (const key of Object.keys(entry)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({ code: 'unknown_page_field', path: path + '.' + safeLabel(key), message: 'Unknown preview page field: ' + safeLabel(key) }));
    }
  }
  for (const key of ['pageId', 'pageType', 'urlPath', 'path', 'localPath', 'sha256']) {
    if (typeof entry[key] !== 'string' || entry[key].length === 0) {
      errors.push(makeError({ code: 'invalid_preview_page', path: path + '.' + key, message: 'Preview page requires #' + key }));
    }
  }
  if (!Array.isArray(entry.urlAliases) || entry.urlAliases.some(alias => typeof alias !== 'string')) {
    errors.push(makeError({ code: 'invalid_preview_page', path: path + '.urlAliases', message: 'Preview page urlAliases must be a string array' }));
  }
  if (typeof entry.localPath === 'string') {
    const pathError = assertSafeRelativePath(entry.localPath, { path: path + '.localPath', maxLength: WS20_LIMITS.maxPathLength });
    if (pathError) errors.push(pathError);
    if (!entry.localPath.endsWith('.html')) {
      errors.push(makeError({ code: 'invalid_preview_page', path: path + '.localPath', message: 'Preview page localPath must end with .html' }));
    }
  }
  if (typeof entry.urlPath === 'string' && (!entry.urlPath.startsWith('/') || /[?#\\%]/.test(entry.urlPath) || entry.urlPath.includes('..'))) {
    errors.push(makeError({ code: 'unsafe_url_path', path: path + '.urlPath', message: 'Preview page urlPath must be a safe absolute path' }));
  }
  if (typeof entry.sha256 !== 'string' || !HEX64.test(entry.sha256)) {
    errors.push(makeError({ code: 'invalid_preview_page_digest', path: path + '.sha256', message: 'Preview page sha256 must be 64 lowercase hex' }));
  }
  if (!Number.isInteger(entry.bytes) || entry.bytes <= 0) {
    errors.push(makeError({ code: 'invalid_preview_page_bytes', path: path + '.bytes', message: 'Preview page bytes must be a positive integer' }));
  }
}

function validateSiteRouteEntry(entry, path, errors) {
  if (!isPlainObject(entry)) {
    errors.push(makeError({ code: 'invalid_preview_route', path, message: 'Preview route entry must be an object' }));
    return;
  }
  const allowed = ['pageId', 'pageType', 'urlPath', 'filePath', 'localPath', 'urlAliases'];
  for (const key of Object.keys(entry)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({ code: 'unknown_route_field', path: path + '.' + safeLabel(key), message: 'Unknown preview route field: ' + safeLabel(key) }));
    }
  }
  for (const key of ['pageId', 'pageType', 'urlPath', 'filePath', 'localPath']) {
    if (typeof entry[key] !== 'string' || entry[key].length === 0) {
      errors.push(makeError({ code: 'invalid_preview_route', path: path + '.' + key, message: 'Preview route requires #' + key }));
    }
  }
  if (typeof entry.urlPath === 'string' && (!entry.urlPath.startsWith('/') || /[?#\\%]/.test(entry.urlPath) || entry.urlPath.includes('..'))) {
    errors.push(makeError({ code: 'unsafe_url_path', path: path + '.urlPath', message: 'Preview route urlPath must be a safe absolute path' }));
  }
  if (typeof entry.localPath === 'string') {
    const pathError = assertSafeRelativePath(entry.localPath, { path: path + '.localPath', maxLength: WS20_LIMITS.maxPathLength });
    if (pathError) errors.push(pathError);
  }
  if (!Array.isArray(entry.urlAliases) || entry.urlAliases.some(alias => typeof alias !== 'string')) {
    errors.push(makeError({ code: 'invalid_preview_route', path: path + '.urlAliases', message: 'Preview route urlAliases must be a string array' }));
  }
}

function validateSiteConfigEntry(site, path, errors) {
  if (!isPlainObject(site)) {
    errors.push(makeError({ code: 'invalid_preview_site', path, message: 'Preview site entry must be an object' }));
    return;
  }
  const allowed = [
    'id', 'kind', 'source', 'label', 'editableSpecSchema', 'editableSpecVersion', 'fixturePath',
    'layout', 'appearance', 'origin', 'specDigest', 'approvalDigest', 'previewDigest', 'filesDigest',
    'pageCount', 'routeCount', 'fileCount', 'previewRoot', 'pages', 'routes', 'usedModules', 'usedCatalogVariants'
  ];
  for (const key of Object.keys(site)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({ code: 'unknown_preview_site_field', path: path + '.' + safeLabel(key), message: 'Unknown preview site field: ' + safeLabel(key) }));
    }
  }
  if (!validateSiteId(site.id)) {
    errors.push(makeError({ code: 'invalid_preview_site_id', path: path + '.id', message: 'Preview site id must be a bounded lowercase kebab identifier' }));
  }
  if (!SITE_KINDS.includes(site.kind)) {
    errors.push(makeError({ code: 'invalid_preview_site_kind', path: path + '.kind', message: 'Preview site kind must be industry or site' }));
  }
  if (site.source !== 'ws18-industry' && site.source !== 'ws19-multi') {
    errors.push(makeError({ code: 'invalid_preview_site_source', path: path + '.source', message: 'Preview site source must be ws18-industry or ws19-multi' }));
  }
  if ((site.kind === 'industry' && site.source !== 'ws18-industry') ||
    (site.kind === 'site' && site.source !== 'ws19-multi')) {
    errors.push(makeError({ code: 'preview_site_source_mismatch', path: path + '.source', message: 'Preview site source does not match kind' }));
  }
  if (typeof site.label !== 'string' || site.label.length === 0 || site.label.length > WS20_LIMITS.maxLabelChars) {
    errors.push(makeError({ code: 'invalid_preview_label', path: path + '.label', message: 'Preview site label must be 1-' + WS20_LIMITS.maxLabelChars + ' characters' }));
  }
  if (site.layout !== 'single-page' && site.layout !== 'multi-page') {
    errors.push(makeError({ code: 'invalid_preview_layout', path: path + '.layout', message: 'Preview layout must be single-page or multi-page' }));
  }
  if (!isPlainObject(site.appearance) || site.appearance.contrastPasses !== true ||
    !['fieldnote', 'signal'].includes(site.appearance.preset) ||
    !['light', 'dark'].includes(site.appearance.colorMode) ||
    !['comfortable', 'compact'].includes(site.appearance.density) ||
    typeof site.appearance.brandName !== 'string' || site.appearance.brandName.length === 0 ||
    !isPlainObject(site.appearance.branding)) {
    errors.push(makeError({ code: 'invalid_preview_appearance', path: path + '.appearance', message: 'Preview site appearance must resolve an approved preset/mode/density and pass contrast' }));
  }
  if (site.fixturePath !== null) {
    const fixtureError = assertSafeRelativePath(site.fixturePath, { path: path + '.fixturePath', maxLength: WS20_LIMITS.maxPathLength });
    if (fixtureError) errors.push(fixtureError);
    else if (!site.fixturePath.startsWith('packages/site-spec/')) {
      errors.push(makeError({ code: 'unsafe_fixture_path', path: path + '.fixturePath', message: 'Fixture path must stay inside packages/site-spec' }));
    }
  }
  if (site.origin !== null && (typeof site.origin !== 'string' || !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(site.origin))) {
    errors.push(makeError({ code: 'invalid_preview_origin', path: path + '.origin', message: 'Preview origin must be null or an explicit https origin' }));
  }
  for (const key of ['specDigest', 'approvalDigest', 'previewDigest', 'filesDigest']) {
    if (typeof site[key] !== 'string' || !HEX64.test(site[key])) {
      errors.push(makeError({ code: 'invalid_preview_digest', path: path + '.' + key, message: 'Preview site digest #' + key + ' must be 64 lowercase hex' }));
    }
  }
  if (site.previewRoot !== 'sites/' + site.id + '/') {
    errors.push(makeError({ code: 'invalid_preview_root', path: path + '.previewRoot', message: 'Preview root must be sites/<id>/' }));
  }
  if (!Array.isArray(site.pages) || !Array.isArray(site.routes)) {
    errors.push(makeError({ code: 'invalid_preview_site_lists', path, message: 'Preview site requires pages and routes arrays' }));
    return;
  }
  if (site.pages.length === 0 || site.routes.length === 0) {
    errors.push(makeError({ code: 'preview_site_empty', path, message: 'Preview site requires at least one page and route' }));
  }
  if (site.pageCount !== site.pages.length || site.routeCount !== site.routes.length ||
    !Number.isInteger(site.fileCount) || site.fileCount < site.pages.length) {
    errors.push(makeError({ code: 'preview_site_count_mismatch', path, message: 'Preview site counts must match pages/routes/files' }));
  }
  site.pages.forEach((page, index) => validateSitePageEntry(page, path + '.pages[' + index + ']', errors));
  site.routes.forEach((route, index) => validateSiteRouteEntry(route, path + '.routes[' + index + ']', errors));
  if (!Array.isArray(site.usedModules) || !Array.isArray(site.usedCatalogVariants)) {
    errors.push(makeError({ code: 'invalid_preview_modules', path, message: 'Preview site requires usedModules and usedCatalogVariants arrays' }));
  }
}

export function validateWs20PreviewConfig(config, options) {
  const digestCheck = digestOption(options, 'validateWs20PreviewConfig', ['expectedDigest']);
  if (digestCheck.invalid) {
    return freezeDeep({ ok: false, errors: Object.freeze([digestCheck.error]), digest: null });
  }
  const errors = [];
  if (!isPlainObject(config)) {
    return freezeDeep({
      ok: false,
      errors: Object.freeze([makeError({
        code: 'invalid_preview_config',
        path: 'config',
        message: 'Preview config must be an object'
      })]),
      digest: null
    });
  }
  const allowed = [
    'schema', 'version', 'notice', 'catalogRevision', 'deviceWidths', 'breakpoints',
    'brandControls', 'securityPolicy', 'preview', 'modulePreviews', 'sites', 'summary', 'configDigest'
  ];
  for (const key of Object.keys(config)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({
        code: 'unknown_preview_config_field',
        path: safeLabel(key),
        message: 'Unknown generated preview config field: ' + safeLabel(key)
      }));
    }
  }
  if (config.schema !== WS20_PREVIEW_CONFIG_SCHEMA) {
    errors.push(makeError({ code: 'invalid_preview_config_schema', path: 'schema', message: 'Invalid generated preview config schema' }));
  }
  if (config.version !== WS20_PREVIEW_CONFIG_VERSION) {
    errors.push(makeError({ code: 'invalid_preview_config_version', path: 'version', message: 'Invalid generated preview config version' }));
  }
  if (typeof config.notice !== 'string' || config.notice.length === 0) {
    errors.push(makeError({ code: 'missing_preview_notice', path: 'notice', message: 'Generated preview config requires a notice' }));
  }
  if (!isPlainObject(config.catalogRevision) || typeof config.catalogRevision.ws17RegistryDigest !== 'string' ||
    !HEX64.test(config.catalogRevision.ws17RegistryDigest) || !Number.isInteger(config.catalogRevision.variantCount) ||
    config.catalogRevision.variantCount !== 35 || config.catalogRevision.familyCount !== 18) {
    errors.push(makeError({ code: 'invalid_catalog_revision', path: 'catalogRevision', message: 'Generated preview config requires the exact WS17 catalog revision' }));
  }
  validateDeviceWidths(config.deviceWidths, errors);
  validateBreakpoints(config.breakpoints, errors);
  const expectedBrandControls = buildWs20BrandControls();
  if (!isPlainObject(config.brandControls) ||
    digestCanonical(config.brandControls) !== digestCanonical(expectedBrandControls)) {
    errors.push(makeError({ code: 'tampered_brand_controls', path: 'brandControls', message: 'Brand controls must match the frozen WS4 63-token control surface' }));
  }
  if (!isPlainObject(config.securityPolicy) ||
    digestCanonical(config.securityPolicy) !== digestCanonical(WS20_SECURITY_POLICY)) {
    errors.push(makeError({ code: 'tampered_security_policy', path: 'securityPolicy', message: 'Security policy must keep every no-executable/no-network/no-paid-or-live flag enabled' }));
  }
  if (!isPlainObject(config.preview) || config.preview.host !== '127.0.0.1' ||
    !Array.isArray(config.preview.methods) || config.preview.methods.join(',') !== 'GET,HEAD' ||
    config.preview.readOnly !== true || config.preview.exact !== true || config.preview.network !== false) {
    errors.push(makeError({ code: 'invalid_preview_server_policy', path: 'preview', message: 'Preview server must be loopback-only, read-only, exact and offline' }));
  }
  if (!isPlainObject(config.modulePreviews) || config.modulePreviews.schema !== 'launch-and-own/ws20-module-preview' ||
    config.modulePreviews.version !== 1 || config.modulePreviews.variantCount !== 35 ||
    config.modulePreviews.caseCount !== 70 || config.modulePreviews.pathTemplate !== 'modules/<variant-id>/<preset>/index.html') {
    errors.push(makeError({ code: 'invalid_module_previews', path: 'modulePreviews', message: 'Generated preview config must describe 35 variants / 70 isolated module cases' }));
  }
  if (!Array.isArray(config.sites) || config.sites.length === 0) {
    errors.push(makeError({ code: 'invalid_preview_sites', path: 'sites', message: 'Generated preview config requires a non-empty sites array' }));
  } else {
    if (config.sites.length > WS20_LIMITS.maxSitesPerPreview) {
      errors.push(makeError({ code: 'too_many_preview_sites', path: 'sites', message: 'Preview config exceeds the site limit' }));
    }
    const seenIds = new Set();
    config.sites.forEach((site, index) => {
      validateSiteConfigEntry(site, 'sites[' + index + ']', errors);
      if (isPlainObject(site) && typeof site.id === 'string') {
        if (seenIds.has(site.id)) {
          errors.push(makeError({ code: 'duplicate_preview_site_id', path: 'sites[' + index + '].id', message: 'Preview site ids must be unique' }));
        }
        seenIds.add(site.id);
      }
    });
  }
  if (!isPlainObject(config.summary) || !Array.isArray(config.sites)) {
    errors.push(makeError({ code: 'invalid_preview_summary', path: 'summary', message: 'Generated preview config requires a summary' }));
  } else {
    const validSites = config.sites.filter(isPlainObject);
    const expectedPageCount = validSites.reduce((sum, site) => sum + (Number.isInteger(site.pageCount) ? site.pageCount : 0), 0);
    const expectedRouteCount = validSites.reduce((sum, site) => sum + (Number.isInteger(site.routeCount) ? site.routeCount : 0), 0);
    if (config.summary.siteCount !== config.sites.length ||
      config.summary.pageCount !== expectedPageCount ||
      config.summary.routeCount !== expectedRouteCount ||
      config.summary.moduleCount !== 35 || config.summary.moduleCaseCount !== 70 ||
      !Array.isArray(config.summary.siteIds) ||
      config.summary.siteIds.length !== config.sites.length) {
      errors.push(makeError({ code: 'preview_summary_mismatch', path: 'summary', message: 'Generated preview config summary does not match listed sites and module previews' }));
    }
  }
  if (typeof config.configDigest !== 'string' || !HEX64.test(config.configDigest)) {
    errors.push(makeError({ code: 'invalid_config_digest', path: 'configDigest', message: 'Generated preview config requires a 64-character digest' }));
  } else {
    const { configDigest, ...body } = config;
    const expectedDigest = digestCanonical(body);
    if (configDigest !== expectedDigest) {
      errors.push(makeError({ code: 'config_digest_mismatch', path: 'configDigest', message: 'Generated preview config digest does not match its content' }));
    }
    const stale = checkDigestMatches(
      configDigest,
      digestCheck.opts.expectedDigest,
      'stale_preview_config_digest',
      'configDigest',
      'Preview config'
    );
    if (stale) errors.push(stale);
  }
  if (JSON.stringify(config).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'config', message: 'Generated preview config must not contain scopeKey' }));
  }
  for (const finding of ws3.validateNoSecrets(config, { path: 'config' }).errors) {
    errors.push(makeError({
      code: 'secret_detected',
      path: typeof finding.path === 'string' ? finding.path : 'config',
      message: typeof finding.message === 'string' ? finding.message : 'Secret-like value is not allowed'
    }));
  }
  return freezeDeep({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    digest: typeof config.configDigest === 'string' ? config.configDigest : null
  });
}

const CATALOG_REQUIRED_KEYS = Object.freeze([
  'schema', 'version', 'notice', 'contract', 'ai', 'catalogRevision', 'deviceWidths', 'breakpoints',
  'brandControls', 'variantCount', 'variantIds', 'familyCount', 'families', 'variants', 'fixtures',
  'industryPresets', 'pageComposition', 'preview', 'generatedConfig', 'catalogDigest'
]);

function validateVariantEntry(variant, index, errors) {
  const path = 'variants[' + index + ']';
  if (!isPlainObject(variant)) {
    errors.push(makeError({ code: 'invalid_catalog_variant', path, message: 'Catalog variant must be an object' }));
    return;
  }
  const allowed = [
    'id', 'family', 'variant', 'kind', 'shellSlot', 'order', 'label', 'description', 'library', 'streamId',
    'sourceDir', 'foundation', 'version', 'contractVersion', 'descriptorVersion', 'schemaVersion', 'propsMode',
    'defaultPage', 'bindings', 'presetSupport', 'requires', 'dependencies', 'propSchema', 'props', 'fixture',
    'renderer', 'style', 'descriptorDigest'
  ];
  for (const key of Object.keys(variant)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({ code: 'unknown_variant_field', path: path + '.' + safeLabel(key), message: 'Unknown variant field: ' + safeLabel(key) }));
    }
  }
  if (typeof variant.id !== 'string' || !/^[a-z0-9-]+\.[a-z0-9-]+$/.test(variant.id)) {
    errors.push(makeError({ code: 'invalid_variant_id', path: path + '.id', message: 'Variant id must be a catalog id' }));
  }
  if (variant.version !== 1 || variant.contractVersion !== 1 || variant.descriptorVersion !== 1 || variant.schemaVersion !== 1) {
    errors.push(makeError({ code: 'invalid_variant_version', path, message: 'Catalog variant versions must be 1/1/1/1' }));
  }
  if (!isPlainObject(variant.propSchema) || variant.propSchema.schema !== 'launch-and-own/typed-schema' ||
    variant.propSchema.version !== 1 || variant.propSchema.id !== variant.id ||
    !isPlainObject(variant.propSchema.fields) || !Array.isArray(variant.propSchema.fieldNames)) {
    errors.push(makeError({ code: 'invalid_variant_schema', path: path + '.propSchema', message: 'Catalog variant requires its typed prop schema' }));
  }
  if (!isPlainObject(variant.props) || !Array.isArray(variant.props.fieldNames) ||
    !Array.isArray(variant.props.requiredFields) || !Array.isArray(variant.props.optionalFields) ||
    !isPlainObject(variant.props.fields)) {
    errors.push(makeError({ code: 'invalid_variant_props', path: path + '.props', message: 'Catalog variant requires props field summary' }));
  }
  if (!isPlainObject(variant.fixture) || !Array.isArray(variant.fixture.cases) || variant.fixture.cases.length !== 2) {
    errors.push(makeError({ code: 'invalid_variant_fixture', path: path + '.fixture', message: 'Catalog variant requires both preset fixture cases' }));
  } else {
    const presets = variant.fixture.cases.map(entry => entry?.preset).sort().join(',');
    if (presets !== 'fieldnote,signal') {
      errors.push(makeError({ code: 'invalid_variant_fixture_presets', path: path + '.fixture.cases', message: 'Catalog variant fixture must cover fieldnote and signal' }));
    }
    variant.fixture.cases.forEach((entry, caseIndex) => {
      const casePath = path + '.fixture.cases[' + caseIndex + ']';
      if (!isPlainObject(entry) || typeof entry.id !== 'string' || typeof entry.moduleId !== 'string' ||
        entry.moduleId !== variant.id || !isPlainObject(entry.props) ||
        typeof entry.previewPath !== 'string' || entry.previewPath !== 'modules/' + variant.id + '/' + entry.preset + '/index.html') {
        errors.push(makeError({ code: 'invalid_variant_fixture_case', path: casePath, message: 'Catalog fixture case must be valid and point to its isolated preview' }));
      }
    });
  }
  if (typeof variant.descriptorDigest !== 'string' || !HEX64.test(variant.descriptorDigest)) {
    errors.push(makeError({ code: 'invalid_descriptor_digest', path: path + '.descriptorDigest', message: 'Catalog variant requires its WS17 descriptor digest' }));
  }
}

export function validateWs20Catalog(catalog, options) {
  const digestCheck = digestOption(options, 'validateWs20Catalog', ['expectedDigest']);
  if (digestCheck.invalid) {
    return freezeDeep({ ok: false, errors: Object.freeze([digestCheck.error]), digest: null });
  }
  const errors = [];
  if (!isPlainObject(catalog)) {
    return freezeDeep({
      ok: false,
      errors: Object.freeze([makeError({ code: 'invalid_catalog', path: 'catalog', message: 'Catalog must be an object' })]),
      digest: null
    });
  }
  for (const key of Object.keys(catalog)) {
    if (!CATALOG_REQUIRED_KEYS.includes(key)) {
      errors.push(makeError({ code: 'unknown_catalog_field', path: safeLabel(key), message: 'Unknown catalog field: ' + safeLabel(key) }));
    }
  }
  for (const key of CATALOG_REQUIRED_KEYS) {
    if (!Object.hasOwn(catalog, key)) {
      errors.push(makeError({ code: 'missing_catalog_field', path: key, message: 'Catalog is missing field: ' + key }));
    }
  }
  if (catalog.schema !== WS20_CATALOG_SCHEMA) {
    errors.push(makeError({ code: 'invalid_catalog_schema', path: 'schema', message: 'Invalid WS20 catalog schema' }));
  }
  if (catalog.version !== WS20_CATALOG_VERSION) {
    errors.push(makeError({ code: 'invalid_catalog_version', path: 'version', message: 'Invalid WS20 catalog version' }));
  }
  if (catalog.variantCount !== 35 || !Array.isArray(catalog.variantIds) || catalog.variantIds.length !== 35 ||
    !Array.isArray(catalog.variants) || catalog.variants.length !== 35) {
    errors.push(makeError({ code: 'invalid_catalog_variant_count', path: 'variants', message: 'Catalog must list exactly 35 variants' }));
  } else {
    const expectedIds = [...ws17.WS17_VARIANT_IDS];
    if (catalog.variantIds.join('|') !== expectedIds.join('|')) {
      errors.push(makeError({ code: 'catalog_variant_ids_mismatch', path: 'variantIds', message: 'Catalog variant ids must match the reconciled WS17 registry' }));
    }
    catalog.variants.forEach((variant, index) => validateVariantEntry(variant, index, errors));
    if (catalog.variants.map(entry => entry?.id).join('|') !== expectedIds.join('|')) {
      errors.push(makeError({ code: 'catalog_variant_order_mismatch', path: 'variants', message: 'Catalog variants must match WS17 order and ids' }));
    }
  }
  if (catalog.familyCount !== 18 || !Array.isArray(catalog.families) || catalog.families.length !== 18) {
    errors.push(makeError({ code: 'invalid_catalog_families', path: 'families', message: 'Catalog must list 18 families' }));
  }
  validateDeviceWidths(catalog.deviceWidths, errors);
  validateBreakpoints(catalog.breakpoints, errors);
  if (!isPlainObject(catalog.brandControls) ||
    digestCanonical(catalog.brandControls) !== digestCanonical(buildWs20BrandControls())) {
    errors.push(makeError({ code: 'tampered_brand_controls', path: 'brandControls', message: 'Catalog brand controls must match the frozen WS4 control surface' }));
  }
  if (!isPlainObject(catalog.fixtures) || catalog.fixtures.schema !== ws17.WS17_FIXTURE_SCHEMA ||
    catalog.fixtures.version !== ws17.WS17_FIXTURE_VERSION || catalog.fixtures.caseCount !== 70 ||
    catalog.fixtures.expectedCaseCount !== 70) {
    errors.push(makeError({ code: 'invalid_catalog_fixtures', path: 'fixtures', message: 'Catalog must record the 70-case WS17 fixture set' }));
  }
  if (!isPlainObject(catalog.ai) || typeof catalog.ai.purpose !== 'string' ||
    !Array.isArray(catalog.ai.workflow) || !isPlainObject(catalog.ai.entryPoints)) {
    errors.push(makeError({ code: 'invalid_ai_guide', path: 'ai', message: 'Catalog requires a machine-readable AI guide' }));
  }
  if (!isPlainObject(catalog.generatedConfig)) {
    errors.push(makeError({ code: 'missing_generated_config', path: 'generatedConfig', message: 'Catalog requires generated preview config' }));
  } else {
    const configCheck = validateWs20PreviewConfig(catalog.generatedConfig, {
      expectedDigest: catalog.generatedConfig.configDigest
    });
    for (const entry of configCheck.errors) {
      errors.push(makeError({
        code: entry.code,
        path: 'generatedConfig.' + (entry.path || '$'),
        message: entry.message
      }));
    }
  }
  if (typeof catalog.catalogDigest !== 'string' || !HEX64.test(catalog.catalogDigest)) {
    errors.push(makeError({ code: 'invalid_catalog_digest', path: 'catalogDigest', message: 'Catalog requires a 64-character digest' }));
  } else {
    const { catalogDigest, ...body } = catalog;
    if (catalogDigest !== digestCanonical(body)) {
      errors.push(makeError({ code: 'catalog_digest_mismatch', path: 'catalogDigest', message: 'Catalog digest does not match its content' }));
    }
    const stale = checkDigestMatches(
      catalogDigest,
      digestCheck.opts.expectedDigest,
      'stale_catalog_digest',
      'catalogDigest',
      'Catalog'
    );
    if (stale) errors.push(stale);
  }
  if (JSON.stringify(catalog).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'catalog', message: 'Catalog must not contain scopeKey' }));
  }
  for (const finding of ws3.validateNoSecrets(catalog, { path: 'catalog' }).errors) {
    errors.push(makeError({
      code: 'secret_detected',
      path: typeof finding.path === 'string' ? finding.path : 'catalog',
      message: typeof finding.message === 'string' ? finding.message : 'Secret-like value is not allowed'
    }));
  }
  return freezeDeep({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    digest: typeof catalog.catalogDigest === 'string' ? catalog.catalogDigest : null
  });
}

export function validateWs20Registry(registry, options) {
  const opts = checkOptions(options, 'validateWs20Registry', ['expectedDigest', 'expectedCatalogDigest']);
  const errors = [];
  const catalogResult = isPlainObject(registry) && isPlainObject(registry.catalog)
    ? validateWs20Catalog(registry.catalog, {
      ...(typeof opts.expectedCatalogDigest === 'string' ? { expectedDigest: opts.expectedCatalogDigest } : {})
    })
    : { ok: false, errors: [makeError({ code: 'missing_registry_catalog', path: 'registry.catalog', message: 'Registry requires a catalog object' })], digest: null };
  for (const entry of catalogResult.errors) errors.push(entry);
  if (!isPlainObject(registry)) {
    return freezeDeep({ ok: false, errors: Object.freeze([makeError({ code: 'invalid_registry', path: 'registry', message: 'Registry must be an object' })]), digest: null });
  }
  const allowed = ['schema', 'version', 'notice', 'ai', 'catalog', 'catalogDigest', 'registryDigest'];
  for (const key of Object.keys(registry)) {
    if (!allowed.includes(key)) {
      errors.push(makeError({ code: 'unknown_registry_field', path: safeLabel(key), message: 'Unknown registry field: ' + safeLabel(key) }));
    }
  }
  if (registry.schema !== WS20_REGISTRY_SCHEMA) {
    errors.push(makeError({ code: 'invalid_registry_schema', path: 'schema', message: 'Invalid WS20 registry schema' }));
  }
  if (registry.version !== WS20_REGISTRY_VERSION) {
    errors.push(makeError({ code: 'invalid_registry_version', path: 'version', message: 'Invalid WS20 registry version' }));
  }
  if (registry.catalogDigest !== registry.catalog?.catalogDigest) {
    errors.push(makeError({ code: 'registry_catalog_digest_mismatch', path: 'catalogDigest', message: 'Registry catalogDigest must match the embedded catalog' }));
  }
  if (JSON.stringify(registry).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'registry', message: 'Registry must not contain scopeKey' }));
  }
  for (const finding of ws3.validateNoSecrets(registry, { path: 'registry' }).errors) {
    errors.push(makeError({
      code: 'secret_detected',
      path: typeof finding.path === 'string' ? finding.path : 'registry',
      message: typeof finding.message === 'string' ? finding.message : 'Secret-like value is not allowed'
    }));
  }
  if (typeof registry.registryDigest !== 'string' || !HEX64.test(registry.registryDigest)) {
    errors.push(makeError({ code: 'invalid_registry_digest', path: 'registryDigest', message: 'Registry requires a 64-character digest' }));
  } else {
    const { registryDigest, ...body } = registry;
    const expected = digestCanonical(body);
    if (registryDigest !== expected) {
      errors.push(makeError({ code: 'registry_digest_mismatch', path: 'registryDigest', message: 'Registry digest does not match its content' }));
    }
    if (typeof opts.expectedDigest === 'string') {
      if (!HEX64.test(opts.expectedDigest)) {
        errors.push(makeError({ code: 'invalid_expected_digest', path: 'expectedDigest', message: 'expectedDigest must be 64 lowercase hex' }));
      } else if (registryDigest !== opts.expectedDigest) {
        errors.push(makeError({ code: 'stale_registry_digest', path: 'registryDigest', message: 'Registry does not match the expected digest; evidence is stale or substituted' }));
      }
    }
  }
  return freezeDeep({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    digest: typeof registry.registryDigest === 'string' ? registry.registryDigest : null
  });
}

const HTML_FORBIDDEN = Object.freeze([
  ['script_element', /<script\b/i],
  ['iframe_or_embed', /<(?:iframe|object|embed|applet|frame|frameset)\b/i],
  ['form_element', /<form\b/i],
  ['link_or_base', /<(?:link|base)\b/i],
  ['media_or_image', /<(?:img|picture|video|audio|svg|canvas)\b/i],
  ['inline_event_handler', /\son[a-z]+\s*=/i],
  ['script_url', /\b(?:javascript|vbscript)\s*:/i],
  ['html_data_url', /data\s*:\s*text\/html/i],
  ['remote_css_url', /url\s*\(/i],
  ['src_attribute', /\bsrc\s*=/i],
  ['form_action', /\b(?:formaction|action)\s*=/i],
  ['external_href', /\bhref\s*=\s*["'](?:https?:)?\/\//i],
  ['meta_refresh', /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i],
  ['dynamic_code', /\b(?:eval\s*\(|new\s+Function\s*\(|fetch\s*\(|XMLHttpRequest|WebSocket|importScripts\s*\(|document\s*\.\s*cookie|localStorage|sessionStorage|sendBeacon)/i],
  ['dangerous_import', /\bimport\s*\(/i]
]);

// Judge URLs as a browser reads them: character references decoded, then ASCII
// whitespace and controls dropped. Only these named references can shape a scheme.
const NAMED_REFERENCES = Object.freeze({ colon: ':', sol: '/', tab: '\t', newline: '\n' });

function decodeAttribute(value) {
  return value.replace(/&(?:#x([0-9a-f]+);?|#([0-9]+);?|(colon|sol|tab|newline);)/gi, (match, hex, decimal, name) => {
    if (name) return NAMED_REFERENCES[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  }).replace(/[\u0000-\u0020]/g, '');
}

function encodedUrlFindings(html) {
  const codes = new Set();
  for (const [, name, raw] of html.matchAll(/\b(href|src|action|formaction|http-equiv)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) {
    const value = decodeAttribute(raw.replace(/^["']|["']$/g, ''));
    if (name.toLowerCase() === 'http-equiv') {
      if (/^refresh$/i.test(value)) codes.add('meta_refresh');
    } else if (/^(?:javascript|vbscript|data):/i.test(value)) {
      codes.add('script_url');
    } else if (/^(?:https?:)?\/\//i.test(value)) {
      codes.add('external_href');
    }
  }
  return codes;
}

const TEXT_FORBIDDEN = Object.freeze([
  ['script_element', /<script\b/i],
  ['iframe_or_embed', /<(?:iframe|object|embed)\b/i],
  ['inline_event_handler', /\son[a-z]+\s*=/i],
  ['script_url', /\b(?:javascript|vbscript)\s*:/i],
  ['dynamic_code', /\b(?:eval\s*\(|new\s+Function\s*\(|fetch\s*\(|XMLHttpRequest|WebSocket)/i]
]);

function fileExtension(localPath) {
  const index = localPath.lastIndexOf('.');
  return index >= 0 ? localPath.slice(index).toLowerCase() : '';
}

function expectedContentType(extension) {
  if (extension === '.css') return 'text/css; charset=utf-8';
  if (extension === '.html') return 'text/html; charset=utf-8';
  if (extension === '.xml') return 'application/xml; charset=utf-8';
  if (extension === '.txt') return 'text/plain; charset=utf-8';
  if (extension === '.json') return 'application/json; charset=utf-8';
  return null;
}

export function validateWs20PreviewPolicy(preview, options) {
  const opts = checkOptions(options, 'validateWs20PreviewPolicy', ['forbiddenLiterals']);
  const forbiddenLiterals = opts.forbiddenLiterals === undefined ? [] : opts.forbiddenLiterals;
  const errors = [];
  if (!Array.isArray(forbiddenLiterals) || forbiddenLiterals.some(value => typeof value !== 'string' || value.length === 0 || value.length > 120)) {
    throw new TypeError('forbiddenLiterals must be an array of bounded strings');
  }
  if (!isPlainObject(preview) || !Array.isArray(preview.files)) {
    return freezeDeep({
      ok: false,
      errors: Object.freeze([makeError({ code: 'invalid_preview_files', path: 'files', message: 'Preview policy expects an object with a files array' })]),
      summary: null
    });
  }
  if (preview.files.length === 0) {
    errors.push(makeError({ code: 'empty_preview_files', path: 'files', message: 'Preview must contain at least one file' }));
  }
  if (preview.files.length > WS20_LIMITS.maxPreviewFiles) {
    errors.push(makeError({ code: 'too_many_preview_files', path: 'files', message: 'Preview exceeds the file limit' }));
  }
  const seenPaths = new Set();
  const counts = { html: 0, data: 0, bytes: 0, forbiddenExecutable: 0, forbiddenRemote: 0, secrets: 0 };
  preview.files.forEach((file, index) => {
    const basePath = 'files[' + index + ']';
    if (!isPlainObject(file)) {
      errors.push(makeError({ code: 'invalid_preview_file', path: basePath, message: 'Preview file must be an object' }));
      return;
    }
    const localPath = file.localPath;
    if (typeof localPath !== 'string') {
      errors.push(makeError({ code: 'unsafe_path', path: basePath + '.localPath', message: 'Preview file requires a relative localPath' }));
      return;
    }
    const pathError = assertSafeRelativePath(localPath, { path: basePath + '.localPath', maxLength: WS20_LIMITS.maxPathLength });
    if (pathError) {
      errors.push(pathError);
      return;
    }
    if (seenPaths.has(localPath)) {
      errors.push(makeError({ code: 'duplicate_preview_file', path: basePath + '.localPath', message: 'Preview file paths must be unique: ' + localPath }));
    }
    seenPaths.add(localPath);
    const extension = fileExtension(localPath);
    if (!WS20_SECURITY_POLICY.allowedFileExtensions.includes(extension)) {
      errors.push(makeError({ code: 'disallowed_file_extension', path: basePath + '.localPath', message: 'Preview file extension is not allowlisted: ' + extension }));
    }
    if (typeof file.kind !== 'string' || file.kind.length === 0) {
      errors.push(makeError({ code: 'missing_file_kind', path: basePath + '.kind', message: 'Preview file requires a kind' }));
    }
    if (typeof file.content !== 'string') {
      errors.push(makeError({ code: 'invalid_file_content', path: basePath + '.content', message: 'Preview file content must be text' }));
      return;
    }
    if (typeof file.contentType !== 'string' || file.contentType !== expectedContentType(extension)) {
      errors.push(makeError({ code: 'invalid_content_type', path: basePath + '.contentType', message: 'Preview file contentType must match its allowlisted extension' }));
    }
    const bytes = utf8Bytes(file.content);
    counts.bytes += bytes;
    if (Number.isInteger(file.bytes) && file.bytes !== bytes) {
      errors.push(makeError({ code: 'preview_file_bytes_mismatch', path: basePath + '.bytes', message: 'Preview file byte count does not match content' }));
    }
    if (typeof file.sha256 === 'string' && file.sha256 !== sha256Text(file.content)) {
      errors.push(makeError({ code: 'preview_file_digest_mismatch', path: basePath + '.sha256', message: 'Preview file digest does not match content' }));
    }
    if (typeof file.sha256 === 'string' && !HEX64.test(file.sha256)) {
      errors.push(makeError({ code: 'invalid_preview_file_digest', path: basePath + '.sha256', message: 'Preview file sha256 must be 64 lowercase hex' }));
    }
    if (ifPresentAndNotString(file.sha256)) {
      errors.push(makeError({ code: 'invalid_preview_file_digest', path: basePath + '.sha256', message: 'Preview file sha256 must be text' }));
    }
    if (bytes > WS20_LIMITS.maxPreviewFileBytes) {
      errors.push(makeError({ code: 'preview_file_too_large', path: basePath + '.content', message: 'Preview file exceeds the local file size limit' }));
    }
    if (extension === '.html') {
      counts.html += 1;
      const root = localPath.match(/^sites\/[^/]+\//)?.[0] ?? '';
      const css = preview.files.find(entry => entry?.localPath === root + 'site.css');
      let markup = file.content;
      if (root || css || /<link\b/i.test(markup)) {
        const expected = css && typeof css.content === 'string' &&
          stylesheetLink('public/' + localPath.slice(root.length), sha256Text(css.content));
        if (bytes > ws3.MAX_PAGE_HTML_BYTES) errors.push(makeError({ code: 'preview_file_too_large', path: basePath, message: 'Site HTML exceeds 32768 UTF-8 bytes' }));
        if (!expected || !markup.includes(expected) || markup.indexOf(expected) < markup.indexOf('<head>') ||
            markup.indexOf(expected) > markup.indexOf('</head>') ||
            /<style\b/i.test(markup)) {
          errors.push(makeError({ code: 'invalid_stylesheet', path: basePath, message: 'Missing or substituted local stylesheet' }));
        } else {
          markup = markup.replace(expected, '');
        }
      }
      const encoded = encodedUrlFindings(markup);
      for (const [code, pattern] of HTML_FORBIDDEN) {
        if (encoded.has(code) || pattern.test(markup)) {
          errors.push(makeError({ code: 'policy_' + code, path: basePath + '.content', message: 'HTML preview file contains forbidden executable or remote content: ' + code }));
          if (code === 'external_href' || code === 'remote_css_url' || code === 'src_attribute' || code === 'media_or_image') counts.forbiddenRemote += 1;
          else counts.forbiddenExecutable += 1;
        }
      }
    } else if (extension === '.css') {
      counts.data += 1;
      if (!/^(?:sites\/[a-z0-9-]+\/)?site\.css$/.test(localPath) ||
          /[<>\\@]|url\s*\(|expression\s*\(/i.test(file.content.replace(/@media\b/g, ''))) {
        errors.push(makeError({ code: 'invalid_stylesheet', path: basePath, message: 'Unsafe local stylesheet' }));
      }
    } else if (extension === '.xml' || extension === '.txt') {
      counts.data += 1;
      for (const [code, pattern] of TEXT_FORBIDDEN) {
        if (pattern.test(file.content)) {
          errors.push(makeError({ code: 'policy_' + code, path: basePath + '.content', message: 'Preview data file contains forbidden executable content: ' + code }));
          counts.forbiddenExecutable += 1;
        }
      }
    } else if (extension === '.json') {
      counts.data += 1;
      let parsed = null;
      try {
        parsed = JSON.parse(file.content);
      } catch {
        errors.push(makeError({ code: 'invalid_json_preview_file', path: basePath + '.content', message: 'JSON preview file must be valid JSON' }));
      }
      for (const [code, pattern] of TEXT_FORBIDDEN) {
        if (pattern.test(file.content)) {
          errors.push(makeError({ code: 'policy_' + code, path: basePath + '.content', message: 'JSON preview file contains forbidden executable content: ' + code }));
          counts.forbiddenExecutable += 1;
        }
      }
      if (parsed !== null && typeof parsed !== 'object') {
        errors.push(makeError({ code: 'invalid_json_preview_file', path: basePath + '.content', message: 'JSON preview file must contain an object or array' }));
      }
    }
    for (const literal of forbiddenLiterals) {
      if (file.content.includes(literal)) {
        errors.push(makeError({ code: 'forbidden_literal_leak', path: basePath + '.content', message: 'Preview file contains a value that must not be emitted' }));
      }
    }
    for (const finding of ws3.validateNoSecrets(file.content, { path: localPath }).errors) {
      errors.push(makeError({
        code: 'secret_detected',
        path: basePath + '.content',
        message: typeof finding.message === 'string' ? finding.message : 'Secret-like value is not allowed'
      }));
      counts.secrets += 1;
    }
  });
  return freezeDeep({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    summary: {
      fileCount: preview.files.length,
      htmlFileCount: counts.html,
      dataFileCount: counts.data,
      totalBytes: counts.bytes,
      noExecutableContent: counts.forbiddenExecutable === 0,
      noRemoteAssets: counts.forbiddenRemote === 0,
      noSecrets: counts.secrets === 0,
      noPaidOrLiveServices: true,
      networkRequired: false
    }
  });
}

function ifPresentAndNotString(value) {
  return value !== undefined && value !== null && typeof value !== 'string';
}

export function validateWs20PreviewBundle(bundle, options) {
  const digestCheck = digestOption(options, 'validateWs20PreviewBundle', ['expectedPreviewDigest', 'forbiddenLiterals']);
  if (digestCheck.invalid) {
    return freezeDeep({ ok: false, errors: Object.freeze([digestCheck.error]), previewDigest: null });
  }
  const errors = [];
  if (!isPlainObject(bundle)) {
    return freezeDeep({
      ok: false,
      errors: Object.freeze([makeError({ code: 'invalid_preview_bundle', path: 'bundle', message: 'Preview bundle must be an object' })]),
      previewDigest: null
    });
  }
  if (bundle.schema !== WS20_PREVIEW_SCHEMA) {
    errors.push(makeError({ code: 'invalid_preview_schema', path: 'schema', message: 'Invalid WS20 preview schema' }));
  }
  if (bundle.version !== WS20_PREVIEW_VERSION) {
    errors.push(makeError({ code: 'invalid_preview_version', path: 'version', message: 'Invalid WS20 preview version' }));
  }
  if (bundle.ok !== true || bundle.exact !== true) {
    errors.push(makeError({ code: 'preview_not_exact', path: 'exact', message: 'Preview bundle must declare ok and exact true' }));
  }
  const configCheck = isPlainObject(bundle.config)
    ? validateWs20PreviewConfig(bundle.config, { expectedDigest: bundle.config.configDigest })
    : { ok: false, errors: [makeError({ code: 'missing_preview_config', path: 'config', message: 'Preview bundle requires generated config' })] };
  for (const entry of configCheck.errors) {
    errors.push(makeError({ code: entry.code, path: 'config.' + (entry.path || '$'), message: entry.message }));
  }
  const catalogCheck = isPlainObject(bundle.catalog)
    ? validateWs20Catalog(bundle.catalog, { expectedDigest: bundle.catalog.catalogDigest })
    : { ok: false, errors: [makeError({ code: 'missing_preview_catalog', path: 'catalog', message: 'Preview bundle requires catalog' })] };
  for (const entry of catalogCheck.errors) {
    errors.push(makeError({ code: entry.code, path: 'catalog.' + (entry.path || '$'), message: entry.message }));
  }
  const policyOptions = {};
  if (Array.isArray(digestCheck.opts.forbiddenLiterals)) {
    policyOptions.forbiddenLiterals = digestCheck.opts.forbiddenLiterals;
  }
  const policy = validateWs20PreviewPolicy(bundle, policyOptions);
  for (const entry of policy.errors) errors.push(entry);
  if (!Array.isArray(bundle.files)) {
    errors.push(makeError({ code: 'missing_preview_files', path: 'files', message: 'Preview bundle requires files' }));
  } else {
    const byPath = new Map(bundle.files.filter(isPlainObject).map(file => [file.localPath, file]));
    const configFile = byPath.get('preview-config.json');
    if (!configFile || typeof configFile.content !== 'string') {
      errors.push(makeError({ code: 'missing_config_file', path: 'files', message: 'Preview bundle must include preview-config.json' }));
    } else {
      try {
        const parsed = JSON.parse(configFile.content);
        if (digestCanonical(parsed) !== digestCanonical(bundle.config)) {
          errors.push(makeError({ code: 'config_file_mismatch', path: 'files.preview-config.json', message: 'preview-config.json content must equal the generated config' }));
        }
      } catch {
        errors.push(makeError({ code: 'invalid_config_file', path: 'files.preview-config.json', message: 'preview-config.json must contain valid JSON' }));
      }
    }
    const registryFile = byPath.get('registry.json');
    if (!registryFile || typeof registryFile.content !== 'string') {
      errors.push(makeError({ code: 'missing_registry_file', path: 'files', message: 'Preview bundle must include registry.json' }));
    } else {
      try {
        const parsed = JSON.parse(registryFile.content);
        if (parsed?.catalog?.catalogDigest !== bundle.catalog?.catalogDigest ||
          digestCanonical(parsed?.catalog) !== digestCanonical(bundle.catalog)) {
          errors.push(makeError({ code: 'registry_file_mismatch', path: 'files.registry.json', message: 'registry.json must embed the preview catalog' }));
        }
      } catch {
        errors.push(makeError({ code: 'invalid_registry_file', path: 'files.registry.json', message: 'registry.json must contain valid JSON' }));
      }
    }
    if (!byPath.has('index.html')) {
      errors.push(makeError({ code: 'missing_index_file', path: 'files', message: 'Preview bundle must include index.html' }));
    }
  }
  if (typeof bundle.previewDigest !== 'string' || !HEX64.test(bundle.previewDigest)) {
    errors.push(makeError({ code: 'invalid_preview_bundle_digest', path: 'previewDigest', message: 'Preview bundle requires a 64-character digest' }));
  } else if (Array.isArray(bundle.files)) {
    const summaries = bundle.files.filter(isPlainObject).map(file => ({
      localPath: file.localPath,
      kind: file.kind,
      sha256: file.sha256,
      bytes: file.bytes
    }));
    if (digestCanonical(summaries) !== bundle.previewDigest) {
      errors.push(makeError({ code: 'preview_bundle_digest_mismatch', path: 'previewDigest', message: 'Preview bundle digest does not match ordered file summaries' }));
    }
    const stale = checkDigestMatches(
      bundle.previewDigest,
      digestCheck.opts.expectedPreviewDigest,
      'stale_preview_bundle_digest',
      'previewDigest',
      'Preview bundle'
    );
    if (stale) errors.push(stale);
  }
  if (JSON.stringify(bundle).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'bundle', message: 'Preview bundle must not contain scopeKey' }));
  }
  return freezeDeep({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    previewDigest: typeof bundle.previewDigest === 'string' ? bundle.previewDigest : null
  });
}
