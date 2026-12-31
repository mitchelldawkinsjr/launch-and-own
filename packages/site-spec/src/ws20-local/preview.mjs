// WS20 local website preview composition and generated config (M4 hub #313).
//
// Composes bundled or caller-supplied closed WS18/WS19 specs through their
// live pure composition entry points, applies validated WS4 brand controls,
// summarizes exact local previews and builds the deterministic generated
// preview config. Pure ESM: no Node built-ins, DOM globals or network calls.

import {
  ws3,
  ws4,
  ws17,
  ws18,
  ws19,
  WS20_BUNDLED_FIXTURE_DATA
} from './repository.mjs';
import {
  WS20_BREAKPOINTS,
  WS20_BUNDLED_SITE_DEFINITIONS,
  WS20_DEVICE_WIDTHS,
  WS20_EXPORT_NOTICE,
  WS20_LIMITS,
  WS20_MODULE_PREVIEW_POLICY,
  WS20_MODULE_PREVIEW_SCHEMA,
  WS20_MODULE_PREVIEW_VERSION,
  WS20_PREVIEW_CONFIG_SCHEMA,
  WS20_PREVIEW_CONFIG_VERSION,
  WS20_PREVIEW_NOTICE,
  WS20_SECURITY_POLICY,
  WS20_SITE_PREVIEW_SCHEMA,
  WS20_SITE_PREVIEW_VERSION
} from './contract.mjs';
import {
  applyWs20BrandControls,
  buildWs20BrandControls
} from './brand.mjs';
import { detectWs20SiteKind, validateWs20PreviewPolicy } from './validation.mjs';
import {
  Ws20LocalError,
  assertSafeRelativePath,
  checkOptions,
  cloneJson,
  digestCanonical,
  freezeDeep,
  isPlainObject,
  makeError,
  safeErrorMessage,
  safeLabel,
  scanExecutableValues,
  sha256Text,
  utf8Bytes,
  validateSiteId
} from './shared.mjs';

const SITE_PREVIEW_INPUT_KEYS = Object.freeze([
  'id', 'kind', 'spec', 'scopeKey', 'origin', 'brandControls', 'fixturePath', 'label'
]);

function bundledSpec(definition) {
  if (definition.kind === 'industry') {
    const spec = WS20_BUNDLED_FIXTURE_DATA.industry[definition.fixtureKey];
    if (!spec) throw new Ws20LocalError('missing_bundled_fixture', 'Missing bundled industry fixture: ' + definition.fixtureKey);
    return cloneJson(spec, 'bundled industry fixture');
  }
  const spec = WS20_BUNDLED_FIXTURE_DATA.site[definition.fixtureKey];
  if (!spec) throw new Ws20LocalError('missing_bundled_fixture', 'Missing bundled site fixture: ' + definition.fixtureKey);
  return cloneJson(spec, 'bundled site fixture');
}

export function getWs20BundledSiteInputs() {
  return freezeDeep(WS20_BUNDLED_SITE_DEFINITIONS.map(definition => ({
    id: definition.id,
    kind: definition.kind,
    label: definition.label,
    fixturePath: definition.fixturePath,
    scopeKey: definition.scopeKey,
    origin: definition.origin,
    spec: bundledSpec(definition)
  })));
}

function previewOutputPath(localPath) {
  return 'sites/' + localPath;
}

function validateLabel(value, fallbackLabel) {
  const candidate = typeof value === 'string' && value.trim().length > 0 ? value.trim().replace(/\s+/g, ' ') : fallbackLabel;
  const checked = ws3.validateSafeText(candidate, {
    path: 'preview.label',
    minChars: 1,
    maxChars: WS20_LIMITS.maxLabelChars,
    allowEmpty: false
  });
  if (!checked.ok) {
    throw new Ws20LocalError('invalid_preview_label', 'Preview label must be safe bounded text', checked.errors);
  }
  return checked.value;
}

function validateFixturePath(value) {
  if (value === undefined || value === null) return null;
  const pathError = assertSafeRelativePath(value, { path: 'preview.fixturePath', maxLength: WS20_LIMITS.maxPathLength });
  if (pathError) {
    throw new Ws20LocalError('unsafe_fixture_path', 'Preview fixturePath must stay inside packages/site-spec', [pathError]);
  }
  if (!value.startsWith('packages/site-spec/')) {
    throw new Ws20LocalError('unsafe_fixture_path', 'Preview fixturePath must stay inside packages/site-spec', [makeError({
      code: 'unsafe_fixture_path',
      path: 'preview.fixturePath',
      message: 'Preview fixturePath must stay inside packages/site-spec'
    })]);
  }
  return value;
}

function wrapCompositionError(error, label) {
  if (error instanceof Ws20LocalError) return error;
  const code = typeof error?.code === 'string' && /^[a-z0-9_]+$/.test(error.code) ? error.code : 'composition_failed';
  const message = safeErrorMessage(error, label + ' composition failed');
  const errors = Array.isArray(error?.errors) && error.errors.length > 0
    ? error.errors
    : [makeError({ code, path: 'spec', message })];
  return new Ws20LocalError(code, message, errors);
}

function appearanceFromIndustryBundle(bundle) {
  const appearance = bundle.appearance;
  return {
    preset: appearance.preset,
    presetName: appearance.presetName,
    direction: appearance.direction,
    colorMode: appearance.colorMode,
    density: appearance.density,
    brandName: appearance.brandName,
    branding: cloneJson(appearance.branding, 'branding'),
    contrastPasses: appearance.contrastPasses === true
  };
}

function appearanceFromSiteBundle(bundle, workingSpec) {
  let resolved;
  try {
    resolved = ws4.resolveAppearance({
      preset: bundle.preset,
      colorMode: bundle.colorMode,
      density: bundle.density,
      branding: workingSpec.site.branding
    });
  } catch (error) {
    throw wrapCompositionError(error, 'Appearance');
  }
  return {
    preset: resolved.preset,
    presetName: resolved.presetName,
    direction: resolved.direction,
    colorMode: resolved.colorMode,
    density: resolved.density,
    brandName: resolved.brandName,
    branding: cloneJson(resolved.branding, 'branding'),
    contrastPasses: resolved.contrast.contrastPasses === undefined
      ? resolved.contrast.passes === true
      : resolved.contrast.contrastPasses === true
  };
}

function summarizeFiles(files) {
  const mapped = files.map(file => {
    const content = file.content;
    const sha256 = sha256Text(content);
    const bytes = utf8Bytes(content);
    if (file.sha256 !== sha256 || file.bytes !== bytes) {
      throw new Ws20LocalError('preview_file_integrity_failed', 'Composed file digest or byte count did not match its content', [makeError({
        code: 'preview_file_integrity_failed',
        path: file.localPath,
        message: 'Composed file digest or byte count did not match its content'
      })]);
    }
    const entry = {
      localPath: file.localPath,
      path: file.path,
      kind: file.kind,
      contentType: file.contentType,
      content,
      sha256,
      bytes
    };
    if (file.pageId !== undefined) {
      entry.pageId = file.pageId;
      entry.pageType = file.pageType;
      entry.urlPath = file.urlPath;
    }
    if (file.page !== undefined) entry.page = file.page;
    return entry;
  });
  const digest = digestCanonical(mapped.map(entry => ({
    localPath: entry.localPath,
    kind: entry.kind,
    sha256: entry.sha256,
    bytes: entry.bytes
  })));
  return { files: mapped, filesDigest: digest };
}

function validatePreviewInputShape(input) {
  if (!isPlainObject(input)) {
    throw new Ws20LocalError('invalid_preview_input', 'composeWs20SitePreview expects an input object', [makeError({
      code: 'invalid_preview_input',
      path: 'input',
      message: 'composeWs20SitePreview expects an input object'
    })]);
  }
  for (const key of Object.keys(input)) {
    if (!SITE_PREVIEW_INPUT_KEYS.includes(key)) {
      throw new TypeError('Unknown composeWs20SitePreview option: ' + safeLabel(key));
    }
  }
  return input;
}

export function composeWs20SitePreview(input) {
  const opts = validatePreviewInputShape(input);
  const spec = opts.spec;
  if (!isPlainObject(spec)) {
    throw new Ws20LocalError('invalid_site_spec', 'Preview requires a closed JSON site spec object', [makeError({
      code: 'invalid_site_spec',
      path: 'spec',
      message: 'Preview requires a closed JSON site spec object'
    })]);
  }
  const executable = scanExecutableValues(spec, 'spec');
  if (executable.length > 0) {
    throw new Ws20LocalError('executable_value_refused', 'Site spec contains executable or non-JSON values', executable);
  }
  const detected = detectWs20SiteKind(spec);
  let kind = opts.kind;
  if (kind !== undefined) {
    if (kind !== 'industry' && kind !== 'site') {
      throw new Ws20LocalError('unsupported_site_kind', 'Preview kind must be industry or site', [makeError({
        code: 'unsupported_site_kind',
        path: 'kind',
        message: 'Preview kind must be industry or site'
      })]);
    }
    if (detected !== null && detected !== kind) {
      throw new Ws20LocalError('site_kind_mismatch', 'Requested preview kind does not match the spec schema', [makeError({
        code: 'site_kind_mismatch',
        path: 'kind',
        message: 'Requested preview kind ' + safeLabel(kind) + ' does not match detected ' + safeLabel(detected)
      })]);
    }
  } else {
    kind = detected;
  }
  if (kind === null) {
    throw new Ws20LocalError('unsupported_site_kind', 'Spec must be a WS18 version:2 industry spec or a WS19 multi-page-site version:1 document', [makeError({
      code: 'unsupported_site_kind',
      path: 'spec',
      message: 'Spec must be a WS18 version:2 industry spec or a WS19 multi-page-site version:1 document'
    })]);
  }
  if (typeof opts.scopeKey !== 'string' || opts.scopeKey.length === 0) {
    throw new Ws20LocalError('scope_key_required', 'A runtime scopeKey is required for local preview composition', [makeError({
      code: 'scope_key_required',
      path: 'scopeKey',
      message: 'A runtime scopeKey is required for local preview composition'
    })]);
  }
  const scopeKey = opts.scopeKey;
  const id = opts.id === undefined ? 'preview-site' : opts.id;
  if (!validateSiteId(id)) {
    throw new Ws20LocalError('invalid_preview_site_id', 'Preview id must be a bounded lowercase kebab identifier', [makeError({
      code: 'invalid_preview_site_id',
      path: 'id',
      message: 'Preview id must be a bounded lowercase kebab identifier'
    })]);
  }
  const fixturePath = validateFixturePath(opts.fixturePath);
  let workingSpec = spec;
  let brandControlsApplied = null;
  if (opts.brandControls !== undefined) {
    let applied;
    try {
      applied = applyWs20BrandControls(spec, kind, opts.brandControls);
    } catch (error) {
      throw wrapCompositionError(error, 'Brand controls');
    }
    if (!applied.ok) {
      const first = applied.errors[0];
      throw new Ws20LocalError(first?.code ?? 'invalid_brand_controls', 'Brand controls failed validation', applied.errors);
    }
    workingSpec = applied.spec;
    brandControlsApplied = applied.controlsApplied;
  } else {
    workingSpec = freezeDeep(cloneJson(spec, 'site spec'));
  }
  const baseLabel = kind === 'industry'
    ? (typeof workingSpec.name === 'string' ? workingSpec.name : id)
    : (isPlainObject(workingSpec.site) && typeof workingSpec.site.name === 'string' ? workingSpec.site.name : id);
  const label = validateLabel(opts.label, baseLabel);
  const originOption = opts.origin !== undefined ? { origin: opts.origin } : {};
  let bundle;
  if (kind === 'industry') {
    try {
      bundle = ws18.composeWs18Site(workingSpec, { scopeKey, ...originOption });
    } catch (error) {
      throw wrapCompositionError(error, 'WS18 industry preview');
    }
    const renderCheck = ws18.validateWs18RenderResult(bundle.renderResult, { spec: workingSpec, scopeKey });
    if (!renderCheck.ok) {
      throw new Ws20LocalError('render_verification_failed', 'WS18 preview render verification failed', renderCheck.errors);
    }
    const manifestCheck = ws18.validateWs18ExportManifest(bundle.exportManifest, {
      spec: workingSpec,
      pages: bundle.renderResult.pages
    });
    if (!manifestCheck.ok) {
      throw new Ws20LocalError('export_manifest_failed', 'WS18 preview export manifest verification failed', manifestCheck.errors);
    }
  } else {
    try {
      bundle = ws19.composeWs19Site(workingSpec, { scopeKey, ...originOption });
    } catch (error) {
      throw wrapCompositionError(error, 'WS19 site preview');
    }
    const previewCheck = ws19.verifyWs19ExactPreview(bundle.preview, bundle);
    if (!previewCheck.ok) {
      throw new Ws20LocalError('preview_verification_failed', 'WS19 exact preview verification failed', previewCheck.errors);
    }
  }
  const manifestPages = bundle.exportManifest.pages;
  const pages = kind === 'industry'
    ? manifestPages.map(page => ({
      pageId: page.page,
      pageType: page.page,
      parentPageId: null,
      collection: null,
      slug: null,
      urlPath: page.urlPath,
      urlAliases: [],
      path: page.path,
      localPath: page.localPath,
      title: null,
      description: null,
      sha256: page.sha256,
      bytes: page.bytes
    }))
    : manifestPages.map(page => ({
      pageId: page.pageId,
      pageType: page.pageType,
      parentPageId: page.parentPageId ?? null,
      collection: page.collection ?? null,
      slug: page.slug ?? null,
      urlPath: page.urlPath,
      urlAliases: [...(page.urlAliases ?? [])],
      path: page.path,
      localPath: page.localPath,
      title: page.title ?? null,
      description: page.description ?? null,
      sha256: page.sha256,
      bytes: page.bytes
    }));
  const routes = kind === 'industry'
    ? manifestPages.map(page => ({
      pageId: page.page,
      pageType: page.page,
      urlPath: page.urlPath,
      filePath: page.path,
      localPath: page.localPath,
      urlAliases: []
    }))
    : bundle.routes.map(route => {
      const manifestPage = pages.find(page => page.pageId === route.pageId);
      const localPath = manifestPage?.localPath ?? String(route.filePath).replace(/^public\//, '');
      return {
        pageId: route.pageId,
        pageType: route.pageType,
        urlPath: route.urlPath,
        filePath: route.filePath,
        localPath,
        urlAliases: [...(route.urlAliases ?? [])]
      };
    });
  const summarized = summarizeFiles(bundle.files);
  const files = summarized.files;
  const appearance = kind === 'industry'
    ? appearanceFromIndustryBundle(bundle)
    : appearanceFromSiteBundle(bundle, workingSpec);
  if (appearance.contrastPasses !== true) {
    throw new Ws20LocalError('branding_contrast_failed', 'Preview appearance did not pass WCAG 2.2 AA contrast', [makeError({
      code: 'branding_contrast_failed',
      path: 'appearance',
      message: 'Preview appearance did not pass WCAG 2.2 AA contrast'
    })]);
  }
  const policy = validateWs20PreviewPolicy({ files }, { forbiddenLiterals: [scopeKey] });
  if (!policy.ok) {
    throw new Ws20LocalError('preview_policy_failed', 'Composed site preview failed the local content policy', policy.errors);
  }
  const usedModules = kind === 'industry'
    ? [...bundle.variants]
    : [...bundle.summary.usedModules];
  const usedCatalogVariants = usedModules.filter(moduleId => ws17.isWs17ModuleId(moduleId));
  const specDigest = bundle.exportManifest.specDigest;
  const approvalDigest = bundle.exportManifest.approvalDigest;
  const previewDigest = kind === 'site' ? bundle.preview.digest : summarized.filesDigest;
  const result = {
    schema: WS20_SITE_PREVIEW_SCHEMA,
    version: WS20_SITE_PREVIEW_VERSION,
    ok: true,
    id,
    kind,
    source: kind === 'industry' ? 'ws18-industry' : 'ws19-multi',
    label,
    editableSpecSchema: kind === 'industry' ? ws18.WS18_SCHEMA : ws19.MULTI_PAGE_SPEC_SCHEMA,
    editableSpecVersion: kind === 'industry' ? 2 : ws19.MULTI_PAGE_SPEC_VERSION,
    fixturePath,
    layout: kind === 'industry' ? bundle.mode : bundle.mode,
    appearance,
    origin: bundle.seo.origin ?? null,
    specDigest,
    approvalDigest,
    previewDigest,
    filesDigest: summarized.filesDigest,
    pageCount: pages.length,
    routeCount: routes.length,
    fileCount: files.length,
    previewRoot: previewOutputPath(id + '/'),
    pages,
    routes,
    usedModules,
    usedCatalogVariants,
    controlsApplied: brandControlsApplied,
    exactPreview: true,
    notice: WS20_PREVIEW_NOTICE,
    files
  };
  return freezeDeep(result);
}

function catalogRevisionSummary() {
  const ws17Catalog = ws17.buildWs17Catalog();
  return {
    ws17RegistryId: ws17.WS17_MODULE_REGISTRY.id,
    ws17RegistrySchema: ws17.WS17_MODULE_REGISTRY.schema,
    ws17RegistryVersion: ws17.WS17_MODULE_REGISTRY.version,
    ws17RegistryDigest: ws17.WS17_MODULE_REGISTRY.digest,
    ws17CatalogDigest: ws17Catalog.catalogDigest,
    ws18Schema: ws18.WS18_SCHEMA,
    ws18Version: ws18.WS18_VERSION,
    ws19Schema: ws19.WS19_SCHEMA,
    ws19Version: ws19.WS19_VERSION,
    multiPageSpecSchema: ws19.MULTI_PAGE_SPEC_SCHEMA,
    multiPageSpecVersion: ws19.MULTI_PAGE_SPEC_VERSION,
    variantCount: ws17.WS17_VARIANT_IDS.length,
    familyCount: ws17.WS17_FAMILY_IDS.length,
    industryPresetIds: [...ws18.WS18_INDUSTRY_IDS],
    pageTypes: [...ws19.WS19_PAGE_TYPES],
    deviceWidths: cloneJson(WS20_DEVICE_WIDTHS, 'device widths'),
    breakpoints: cloneJson(WS20_BREAKPOINTS, 'breakpoints')
  };
}

function siteConfigFromPreview(preview) {
  return {
    id: preview.id,
    kind: preview.kind,
    source: preview.source,
    label: preview.label,
    editableSpecSchema: preview.editableSpecSchema,
    editableSpecVersion: preview.editableSpecVersion,
    fixturePath: preview.fixturePath,
    layout: preview.layout,
    appearance: cloneJson(preview.appearance, 'appearance'),
    origin: preview.origin,
    specDigest: preview.specDigest,
    approvalDigest: preview.approvalDigest,
    previewDigest: preview.previewDigest,
    filesDigest: preview.filesDigest,
    pageCount: preview.pageCount,
    routeCount: preview.routeCount,
    fileCount: preview.fileCount,
    previewRoot: preview.previewRoot,
    pages: cloneJson(preview.pages, 'pages'),
    routes: cloneJson(preview.routes, 'routes'),
    usedModules: [...preview.usedModules],
    usedCatalogVariants: [...preview.usedCatalogVariants]
  };
}

export function buildWs20PreviewConfigFromSitePreviews(sitePreviews) {
  if (!Array.isArray(sitePreviews) || sitePreviews.length === 0) {
    throw new Ws20LocalError('invalid_preview_sites', 'Preview config requires a non-empty site preview array', [makeError({
      code: 'invalid_preview_sites',
      path: 'sitePreviews',
      message: 'Preview config requires a non-empty site preview array'
    })]);
  }
  if (sitePreviews.length > WS20_LIMITS.maxSitesPerPreview) {
    throw new Ws20LocalError('too_many_preview_sites', 'Preview config exceeds the site limit');
  }
  const seen = new Set();
  const sites = sitePreviews.map((preview, index) => {
    if (!isPlainObject(preview) || preview.schema !== WS20_SITE_PREVIEW_SCHEMA ||
      preview.version !== WS20_SITE_PREVIEW_VERSION || preview.ok !== true) {
      throw new Ws20LocalError('invalid_site_preview', 'Preview config requires composed site previews', [makeError({
        code: 'invalid_site_preview',
        path: 'sitePreviews[' + index + ']',
        message: 'Preview config requires composed site previews'
      })]);
    }
    if (seen.has(preview.id)) {
      throw new Ws20LocalError('duplicate_preview_site_id', 'Preview site ids must be unique', [makeError({
        code: 'duplicate_preview_site_id',
        path: 'sitePreviews[' + index + '].id',
        message: 'Preview site ids must be unique'
      })]);
    }
    seen.add(preview.id);
    return siteConfigFromPreview(preview);
  });
  const pageCount = sites.reduce((sum, site) => sum + site.pageCount, 0);
  const routeCount = sites.reduce((sum, site) => sum + site.routeCount, 0);
  const singlePage = sites.filter(site => site.layout === 'single-page').length;
  const multiPage = sites.filter(site => site.layout === 'multi-page').length;
  const origins = [...new Set(sites.map(site => site.origin).filter(origin => typeof origin === 'string'))];
  const body = {
    schema: WS20_PREVIEW_CONFIG_SCHEMA,
    version: WS20_PREVIEW_CONFIG_VERSION,
    notice: WS20_PREVIEW_NOTICE,
    catalogRevision: catalogRevisionSummary(),
    deviceWidths: cloneJson(WS20_DEVICE_WIDTHS, 'device widths'),
    breakpoints: cloneJson(WS20_BREAKPOINTS, 'breakpoints'),
    brandControls: buildWs20BrandControls(),
    securityPolicy: cloneJson(WS20_SECURITY_POLICY, 'security policy'),
    preview: {
      host: '127.0.0.1',
      methods: Object.freeze(['GET', 'HEAD']),
      readOnly: true,
      exact: true,
      network: false,
      maxPreviewFileBytes: WS20_LIMITS.maxPreviewFileBytes,
      csp: WS20_SECURITY_POLICY.csp
    },
    modulePreviews: {
      schema: WS20_MODULE_PREVIEW_SCHEMA,
      version: WS20_MODULE_PREVIEW_VERSION,
      variantCount: WS20_MODULE_PREVIEW_POLICY.variantCount,
      familyCount: WS20_MODULE_PREVIEW_POLICY.familyCount,
      caseCount: WS20_MODULE_PREVIEW_POLICY.requiredCaseCount,
      presetIds: [...WS20_MODULE_PREVIEW_POLICY.presetIds],
      pathTemplate: WS20_MODULE_PREVIEW_POLICY.pathTemplate
    },
    sites,
    summary: {
      siteCount: sites.length,
      pageCount,
      routeCount,
      moduleCount: WS20_MODULE_PREVIEW_POLICY.variantCount,
      moduleCaseCount: WS20_MODULE_PREVIEW_POLICY.requiredCaseCount,
      siteIds: sites.map(site => site.id),
      layouts: {
        'single-page': singlePage,
        'multi-page': multiPage
      },
      originCount: origins.length,
      allContrastPasses: sites.every(site => site.appearance.contrastPasses === true),
      noExecutableContent: true,
      noPaidOrLiveServices: true
    }
  };
  const configDigest = digestCanonical(body);
  return freezeDeep({ ...body, configDigest });
}

export function buildWs20PreviewConfig(options) {
  const opts = checkOptions(options, 'buildWs20PreviewConfig', ['sitePreviews']);
  const previews = opts.sitePreviews !== undefined
    ? opts.sitePreviews
    : getWs20BundledSiteInputs().map(input => composeWs20SitePreview(input));
  return buildWs20PreviewConfigFromSitePreviews(previews);
}

export function renderWs20ModulePreviews(options) {
  const opts = checkOptions(options, 'renderWs20ModulePreviews', ['fixtureSet']);
  const fixtureSet = opts.fixtureSet === undefined ? WS20_BUNDLED_FIXTURE_DATA.ws17Fixtures : opts.fixtureSet;
  const checked = ws17.validateWs17ModuleFixtures(fixtureSet);
  if (!checked.ok) {
    throw new Ws20LocalError('invalid_module_fixtures', 'WS17 module fixtures failed validation', checked.errors);
  }
  const casesByVariant = new Map(ws17.WS17_VARIANT_IDS.map(id => [id, []]));
  for (const entry of checked.cases) {
    if (casesByVariant.has(entry.moduleId)) casesByVariant.get(entry.moduleId).push(entry);
  }
  const previews = [];
  for (const moduleId of ws17.WS17_VARIANT_IDS) {
    const cases = casesByVariant.get(moduleId);
    if (cases.length !== 2) {
      throw new Ws20LocalError('missing_variant_fixture', 'Each variant requires both preset fixture cases: ' + safeLabel(moduleId));
    }
    for (const fixtureCase of cases) {
      let rendered;
      try {
        rendered = ws17.renderIsolatedModule({
          ...fixtureCase,
          props: cloneJson(fixtureCase.props, 'fixture props')
        }, { scopeKey: 'fixture:ws20:' + fixtureCase.id });
      } catch (error) {
        throw wrapCompositionError(error, 'Isolated module preview');
      }
      if (!Object.values(rendered.checks ?? {}).every(Boolean)) {
        throw new Ws20LocalError('module_preview_checks_failed', 'Isolated module preview failed a safety check for ' + safeLabel(moduleId));
      }
      previews.push({
        schema: WS20_MODULE_PREVIEW_SCHEMA,
        version: WS20_MODULE_PREVIEW_VERSION,
        moduleId,
        caseId: fixtureCase.id,
        preset: fixtureCase.preset,
        colorMode: fixtureCase.colorMode,
        density: fixtureCase.density,
        previewPath: 'modules/' + moduleId + '/' + fixtureCase.preset + '/index.html',
        html: rendered.html,
        skeletonDigest: rendered.skeletonDigest,
        checks: cloneJson(rendered.checks, 'module preview checks'),
        bytes: utf8Bytes(rendered.html),
        sha256: sha256Text(rendered.html)
      });
    }
  }
  return freezeDeep(previews);
}

export { WS20_EXPORT_NOTICE };
