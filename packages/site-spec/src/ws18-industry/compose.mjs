// WS18 deterministic static composition for the four industry demo presets
// (M4 hub #313).
//
// Composes editable version:2 industry specs from the reconciled WS17
// 35-variant catalog using the live slice renderers and scoped style builders,
// the frozen WS4 brand tokens/appearance contract, WS5 instance/link helpers,
// WS6 metadata/SEO/local-asset helpers and WS2/WS3 HTML/CSS/digest safety
// checks. Pure ESM: no Node built-ins, filesystem, network, provider calls or
// mutation callbacks.

import {
  CSP_CONTRACT,
  PROVENANCE_SCHEMA,
  PROVENANCE_VERSION,
  RENDERER_VERSION,
  ROUTES,
  canonicalJson,
  renderCspDirectives,
  sha256Hex,
  specDigest,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';
import {
  EXPORT_MANIFEST_SCHEMA,
  EXPORT_MANIFEST_VERSION,
  EXPORT_NOTICE,
  MAX_PAGE_HTML_BYTES,
  computeApprovalDigest,
  escapeHtml,
  toLocalExportPath,
  utf8ByteLength,
  validateClassTokens,
  validateExportManifest,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import {
  generateScopedCss,
  renderMedia,
  renderSkipLink,
  resolveAppearance
} from '../../design-system/index.mjs';
import {
  formatValidationErrors,
  makeError,
  safeLabel,
  validateInternalLink
} from '../ws5-implement/index.mjs';
import {
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION,
  LOCAL_RESPONSIVE_ASSET_CONTRACT,
  PAGE_LABELS,
  buildPageMetadata,
  buildSeo,
  createLocalAssetRecorder
} from '../ws6-implement/index.mjs';
import {
  buildVariantSupplementalCss
} from '../ws7-implement/index.mjs';
import {
  buildWs12SupplementalCss
} from '../ws12-shell/index.mjs';
import {
  buildWs13SupplementalCss
} from '../ws13-service/index.mjs';
import {
  buildWs15SupplementalCss
} from '../ws15-conversion/index.mjs';
import {
  buildWs16StyleCss
} from '../ws16-people/index.mjs';
import {
  WS17_LIBRARY_BY_ID,
  WS17_MODULE_REGISTRY,
  WS17_VARIANT_IDS,
  getWs17StyleContribution
} from '../ws17-registry/index.mjs';
import {
  WS18_ASSET_POLICY,
  WS18_COMPOSITION_SCHEMA,
  WS18_COMPOSITION_VERSION,
  WS18_DEMO_DATA_POLICY,
  WS18_EXPORT_NOTICE,
  WS18_RENDER_RESULT_SCHEMA,
  WS18_RENDER_RESULT_VERSION
} from './contract.mjs';
import { resolveWs18Renderers } from './renderers.mjs';
import {
  validateWs18ForComposition,
  validateWs18Spec
} from './validation.mjs';

export const WS18_COMPOSITION_ERROR_SCHEMA = 'launch-and-own/ws18-composition-error';
export const WS18_COMPOSITION_ERROR_VERSION = 1;

const ALLOWED_OPTIONS = Object.freeze(['scopeKey', 'renderers', 'origin', 'requireScope']);

export class Ws18CompositionError extends Error {
  constructor(code, message, errors = []) {
    const normalized = Array.isArray(errors) ? errors : [];
    super(message);
    this.name = 'Ws18CompositionError';
    this.code = code;
    this.schema = WS18_COMPOSITION_ERROR_SCHEMA;
    this.version = WS18_COMPOSITION_ERROR_VERSION;
    this.errors = Object.freeze([...normalized]);
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function checkOptions(options, label) {
  const opts = options === undefined ? {} : options;
  if (!isPlainObject(opts)) throw new TypeError(label + ' options must be an object');
  for (const key of Object.keys(opts)) {
    if (!ALLOWED_OPTIONS.includes(key)) {
      throw new TypeError('Unknown ' + label + ' option: ' + safeLabel(key));
    }
  }
  return opts;
}

function normalizeError(entry, fallbackCode = 'ws18_composition_error') {
  if (!entry || typeof entry !== 'object') {
    return makeError({ code: fallbackCode, message: 'WS18 composition error', path: '' });
  }
  return makeError({
    code: typeof entry.code === 'string' && entry.code.length > 0 ? entry.code : fallbackCode,
    message: typeof entry.message === 'string' && entry.message.length > 0 ? entry.message : fallbackCode,
    path: typeof entry.path === 'string' ? entry.path : '',
    field: typeof entry.field === 'string' && entry.field.length > 0
      ? entry.field
      : (typeof entry.path === 'string' && entry.path.length > 0 ? entry.path : null),
    page: typeof entry.page === 'string' ? entry.page : null,
    moduleIndex: Number.isInteger(entry.moduleIndex) ? entry.moduleIndex : null,
    moduleId: typeof entry.moduleId === 'string' ? entry.moduleId : null,
    hint: typeof entry.hint === 'string' || entry.hint === null ? (entry.hint ?? null) : null
  });
}

function safeErrorMessage(error, fallback) {
  if (error instanceof Error && typeof error.message === 'string' &&
    error.message.length > 0 && error.message.length <= 240 &&
    validateNoSecrets(error.message).ok) {
    return error.message;
  }
  return fallback;
}

function unique(values) {
  const result = [];
  for (const value of values) if (!result.includes(value)) result.push(value);
  return result;
}

function buildPageCss({ appearance, rootId, modules }) {
  const libraries = new Set(modules.map(entry => WS17_LIBRARY_BY_ID[entry.moduleId]));
  const parts = [generateScopedCss({ appearance, instanceId: rootId })];
  if (libraries.has('ws7-implement')) {
    parts.push(buildVariantSupplementalCss({ instanceId: rootId }));
  }
  if (libraries.has('ws12-shell')) {
    parts.push(buildWs12SupplementalCss({ instanceId: rootId }));
  }
  if (libraries.has('ws13-service')) {
    const variantIds = unique(modules
      .filter(entry => WS17_LIBRARY_BY_ID[entry.moduleId] === 'ws13-service')
      .map(entry => entry.moduleId));
    parts.push(buildWs13SupplementalCss({ instanceId: rootId, variantIds }));
  }
  if (libraries.has('ws15-conversion')) {
    const ws15Modules = modules
      .filter(entry => WS17_LIBRARY_BY_ID[entry.moduleId] === 'ws15-conversion')
      .map(entry => ({
        moduleId: entry.moduleId,
        instanceId: entry.instanceId,
        props: entry.props
      }));
    parts.push(buildWs15SupplementalCss({ rootInstanceId: rootId, modules: ws15Modules }));
  }
  if (libraries.has('ws16-people')) {
    const ws16Modules = modules
      .filter(entry => WS17_LIBRARY_BY_ID[entry.moduleId] === 'ws16-people')
      .map(entry => ({ moduleId: entry.moduleId, instanceId: entry.instanceId }));
    parts.push(buildWs16StyleCss({ rootId, modules: ws16Modules }));
  }
  const css = parts.filter(part => typeof part === 'string' && part.length > 0).join('\n');
  const cssCheck = validateScopedCss(css, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  if (!cssCheck.ok) {
    throw new Ws18CompositionError(
      'invalid_scoped_css',
      'Generated scoped CSS failed the WS2 scoped CSS contract: ' + cssCheck.errors.join(', '),
      [makeError({
        code: 'invalid_scoped_css',
        message: 'Generated scoped CSS failed the WS2 scoped CSS contract',
        path: 'css',
        hint: cssCheck.errors.slice(0, 4).join(', ')
      })]
    );
  }
  for (const moduleEntry of modules) {
    const contribution = getWs17StyleContribution(moduleEntry.moduleId);
    for (const marker of contribution?.markers ?? []) {
      if (!css.includes(marker)) {
        throw new Ws18CompositionError(
          'missing_style_marker',
          'Scoped CSS is missing marker ' + marker + ' for ' + safeLabel(moduleEntry.moduleId),
          [makeError({
            code: 'missing_style_marker',
            message: 'Scoped CSS is missing a style marker for ' + safeLabel(moduleEntry.moduleId),
            path: 'css'
          })]
        );
      }
    }
  }
  return css;
}

function composeDocument({ rootId, rootCss, metadata, csp, header, main, footer }) {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="description" content="' + escapeHtml(metadata.description) + '">',
    '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(csp) + '">',
    '<title>' + escapeHtml(metadata.title) + '</title>',
    '<style>' + rootCss + '</style>',
    '</head>',
    '<body>',
    '<div class="lo-root" data-lo-scope="' + escapeHtml(rootId) + '">',
    renderSkipLink(),
    header,
    '<main id="main" class="lo-main">',
    main,
    '</main>',
    footer,
    '</div>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

function wrapElement(result, kind, instanceId, context) {
  if (!isPlainObject(result) || typeof result.html !== 'string') {
    throw new Ws18CompositionError(
      'invalid_renderer_result',
      'Module renderer must return { tag, classes, html }',
      [makeError({
        code: 'invalid_renderer_result',
        message: 'Module renderer must return { tag, classes, html }',
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })]
    );
  }
  const expectedTags = kind === 'header' ? ['header'] : kind === 'footer' ? ['footer'] : ['section', 'article'];
  if (typeof result.tag !== 'string' || !expectedTags.includes(result.tag)) {
    throw new Ws18CompositionError(
      'invalid_renderer_tag',
      'Module renderer returned a disallowed element tag',
      [makeError({
        code: 'invalid_renderer_tag',
        message: 'Module renderer returned a disallowed element tag for ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })]
    );
  }
  const classes = Array.isArray(result.classes) ? result.classes : [];
  const checkedClasses = validateClassTokens(classes, { path: 'classes' });
  if (!checkedClasses.ok) {
    throw new Ws18CompositionError(
      'invalid_renderer_classes',
      'Module renderer returned classes outside the closed lo-* allowlist',
      [makeError({
        code: 'invalid_renderer_classes',
        message: 'Module renderer returned classes outside the closed lo-* allowlist for ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })]
    );
  }
  const classAttr = ' class="' + escapeHtml(checkedClasses.classes.join(' ')) + '"';
  const scopeAttr = ' data-lo-scope="' + escapeHtml(instanceId) + '"';
  const isShell = kind === 'header' || kind === 'footer';
  const idAttr = isShell ? '' : ' id="' + escapeHtml(instanceId) + '"';
  return '<' + result.tag + idAttr + classAttr + scopeAttr + '>' + result.html + '</' + result.tag + '>';
}

function invokeRenderer(rendererMap, context) {
  const renderer = rendererMap[context.moduleId];
  if (typeof renderer !== 'function') {
    throw new Ws18CompositionError(
      'unregistered_module_renderer',
      'Catalog module has no WS18 composition renderer: ' + safeLabel(context.moduleId),
      [makeError({
        code: 'unregistered_module_renderer',
        message: 'Catalog module has no WS18 composition renderer: ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'id',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })]
    );
  }
  let result;
  try {
    result = renderer(context);
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
      ? error.code
      : 'module_render_failed';
    const message = safeErrorMessage(error, 'Module renderer failed for ' + safeLabel(context.moduleId));
    throw new Ws18CompositionError(code, message, [makeError({
      code,
      message,
      path: 'spec.modules[' + context.index + ']',
      field: 'renderer',
      page: context.page,
      moduleIndex: context.index,
      moduleId: context.moduleId
    })]);
  }
  return wrapElement(result, context.kind, context.instanceId, context);
}

function buildPageDestinations(normalized, pageSlot, emittedPages) {
  const email = typeof normalized.contactEmail === 'string' ? normalized.contactEmail : '';
  const emailHref = email ? 'mailto:' + email : null;
  const contactPage = emittedPages.find(entry => entry.page === 'contact' && entry.path) ?? null;
  const contactPageHref = normalized.layout === 'multi-page' && contactPage ? contactPage.urlPath : null;
  const servicesPage = emittedPages.find(entry => entry.page === 'services') ?? null;
  const servicesPageHref = normalized.layout === 'multi-page' && servicesPage ? servicesPage.urlPath : null;
  const contactSlot = pageSlot.slots.find(slot => slot.family === 'contact') ?? null;
  const contactAnchorHref = contactSlot ? '#' + contactSlot.instanceId : null;
  const contactActionHref = contactPageHref ?? emailHref ?? contactAnchorHref ?? null;
  const pageHrefs = Object.fromEntries(emittedPages.map(entry => [entry.page, entry.urlPath]));
  return Object.freeze({
    emailHref,
    contactPageHref,
    servicesPageHref,
    contactAnchorHref,
    contactActionHref,
    pageHrefs,
    homeHref: '/'
  });
}

function linkErrorsForPage(pageHtml, pageInfo, { spec, plan, layout, normalized }) {
  const errors = [];
  const matches = [...pageHtml.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)];
  matches.forEach((match, index) => {
    const href = match[1];
    const context = {
      page: pageInfo.page,
      field: 'href',
      path: pageInfo.path + '.links[' + index + '].href'
    };
    if (href.startsWith('mailto:')) {
      if (!normalized.contactEmail || href !== 'mailto:' + normalized.contactEmail) {
        errors.push(makeError({
          code: 'contact_email_mismatch',
          message: 'Generated mailto links must match the validated contactEmail exactly',
          path: context.path,
          field: 'href',
          page: pageInfo.page
        }));
      }
      return;
    }
    if (href.startsWith('#')) {
      const target = href.slice(1);
      if (!/^(?:main|lo-[a-f0-9]{12})$/.test(target)) {
        errors.push(makeError({
          code: 'invalid_fragment',
          message: 'Fragment must be #main or #lo-<12 lowercase hex>',
          path: context.path,
          field: 'href',
          page: pageInfo.page
        }));
        return;
      }
      if (!pageHtml.includes('id="' + target + '"')) {
        errors.push(makeError({
          code: 'fragment_target_missing',
          message: 'Fragment link target is missing from the rendered page: #' + target,
          path: context.path,
          field: 'href',
          page: pageInfo.page
        }));
      }
      return;
    }
    const checked = validateInternalLink(href, {
      spec,
      plan,
      layout,
      currentPage: pageInfo.page,
      allowMailto: false,
      context
    });
    if (!checked.ok) {
      for (const entry of checked.errors) errors.push(entry);
    }
  });
  return errors;
}

function validatePageScopeIds(html, expectedIds, pagePath, scopeKey) {
  const errors = [];
  const markup = html.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  const found = [...markup.matchAll(/data-lo-scope="([^"]*)"/g)].map(match => match[1]);
  const counts = new Map();
  for (const id of found) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const id of expectedIds) {
    if (!counts.has(id)) {
      errors.push(makeError({
        code: 'missing_scope_id',
        message: 'Rendered page is missing expected instance ID ' + id,
        path: pagePath,
        field: 'html',
        page: pagePath
      }));
    }
  }
  for (const [id, count] of counts) {
    if (!expectedIds.includes(id)) {
      errors.push(makeError({
        code: 'unexpected_scope_id',
        message: 'Rendered page contains unexpected instance ID ' + id,
        path: pagePath,
        field: 'html',
        page: pagePath
      }));
    } else if (count > 1) {
      errors.push(makeError({
        code: 'duplicate_scope_id',
        message: 'Each instance ID must occur on exactly one element: ' + id,
        path: pagePath,
        field: 'html',
        page: pagePath
      }));
    }
  }
  if (typeof scopeKey === 'string' && html.includes(scopeKey)) {
    errors.push(makeError({
      code: 'scope_key_leak',
      message: 'Rendered page must not contain scopeKey',
      path: pagePath,
      field: 'html',
      page: pagePath
    }));
  }
  return errors;
}

function freezeBundle(bundle) {
  if (Array.isArray(bundle)) {
    bundle.forEach(freezeBundle);
  } else if (bundle && typeof bundle === 'object') {
    for (const value of Object.values(bundle)) freezeBundle(value);
  }
  if (bundle && typeof bundle === 'object') Object.freeze(bundle);
  return bundle;
}

export function buildWs18Provenance(spec, validation) {
  const normalized = validation?.normalized;
  if (!normalized) throw new Error('Cannot build WS18 provenance without a validated v2 spec');
  const modules = normalized.modules.map(entry => Object.freeze({
    id: entry.id,
    page: entry.page
  }));
  return Object.freeze({
    schema: PROVENANCE_SCHEMA,
    version: PROVENANCE_VERSION,
    specVersion: 2,
    preset: normalized.preset,
    colorMode: normalized.colorMode,
    density: normalized.density,
    layout: normalized.layout,
    modules: Object.freeze(modules),
    renderer: 'launch-and-own/design-renderer',
    rendererVersion: RENDERER_VERSION,
    assetStatus: 'none',
    source: 'generated',
    specDigest: specDigest(spec)
  });
}

export function buildWs18ExportManifest({ spec, validation, pages } = {}) {
  if (!validation || !validation.normalized) {
    throw new Error('WS18 export manifest requires a validated v2 spec');
  }
  const layout = validation.normalized.layout ?? 'single-page';
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('WS18 export manifest requires rendered pages');
  }
  const manifestPages = pages.map(page => {
    const route = ROUTES.find(entry => entry.filePath === page.path);
    if (!route) throw new Error('WS18 export page path is not in the static route allowlist: ' + page.path);
    return Object.freeze({
      page: route.page,
      routeId: route.id,
      path: page.path,
      urlPath: route.urlPath,
      localPath: toLocalExportPath(page.path),
      sha256: sha256Hex(page.html),
      bytes: utf8ByteLength(page.html)
    });
  });
  return Object.freeze({
    schema: EXPORT_MANIFEST_SCHEMA,
    version: EXPORT_MANIFEST_VERSION,
    specVersion: 2,
    mode: layout,
    specDigest: specDigest(spec),
    provenance: buildWs18Provenance(spec, validation),
    pageCount: manifestPages.length,
    pages: Object.freeze(manifestPages),
    approvalDigest: computeApprovalDigest(pages),
    notice: EXPORT_NOTICE
  });
}

export function validateWs18ExportManifest(manifest, { spec, pages } = {}) {
  const errors = [];
  const push = entry => errors.push(normalizeError(entry, 'export_manifest_error'));
  const base = pages !== undefined
    ? validateExportManifest(manifest, { pages })
    : validateExportManifest(manifest);
  for (const entry of base.errors) push(entry);
  if (spec !== undefined) {
    const validation = validateWs18Spec(spec);
    if (!validation.ok) {
      for (const entry of validation.errors) push(entry);
    } else if (validation.mode === 'typed-validated' && validation.specVersion === 2) {
      if (isPlainObject(manifest) && manifest.specDigest !== specDigest(spec)) {
        push(makeError({
          code: 'export_spec_digest_mismatch',
          message: 'Export manifest specDigest does not match the WS18 spec',
          path: 'specDigest',
          field: 'specDigest'
        }));
      }
      const layout = spec.layout ?? 'single-page';
      if (isPlainObject(manifest) && manifest.mode !== layout) {
        push(makeError({
          code: 'layout_mismatch',
          message: 'Export manifest mode does not match the WS18 spec layout',
          path: 'mode',
          field: 'mode'
        }));
      }
      try {
        const expected = buildWs18Provenance(spec, validation);
        if (isPlainObject(manifest) && canonicalJson(manifest.provenance) !== canonicalJson(expected)) {
          push(makeError({
            code: 'stale_provenance',
            message: 'Export manifest provenance is stale or substituted for this WS18 spec',
            path: 'provenance',
            field: 'provenance'
          }));
        }
      } catch {
        push(makeError({
          code: 'stale_provenance',
          message: 'Export manifest provenance could not be verified for this WS18 spec',
          path: 'provenance',
          field: 'provenance'
        }));
      }
    } else {
      push(makeError({
        code: 'unsupported_spec_mode',
        message: 'WS18 export manifests require an explicit version:2 typed WS18 spec',
        path: 'spec.version',
        field: 'version'
      }));
    }
  }
  if (manifest !== undefined && JSON.stringify(manifest).includes('scopeKey')) {
    push(makeError({
      code: 'scope_key_leak',
      message: 'Export manifest must not contain scopeKey',
      path: 'manifest',
      field: 'manifest'
    }));
  }
  if (manifest !== undefined) {
    for (const entry of validateNoSecrets(manifest, { path: 'manifest' }).errors) push(entry);
  }
  const deduped = [];
  const seen = new Set();
  for (const entry of errors) {
    const key = [entry.code, entry.path, entry.field, entry.page, entry.moduleIndex, entry.moduleId].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(entry);
  }
  return Object.freeze({ ok: deduped.length === 0, errors: Object.freeze(deduped) });
}

export function validateWs18RenderResult(result, { spec, scopeKey } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!isPlainObject(result)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({ code: 'invalid_render_result', path: '', message: 'WS18 render result must be an object' })])
    });
  }
  const allowedKeys = ['schema', 'version', 'specVersion', 'mode', 'pages', 'digest', 'provenance', 'slots'];
  for (const key of Object.keys(result)) {
    if (!allowedKeys.includes(key)) push('unknown_result_field', key, 'Unknown WS18 render result field: ' + safeLabel(key));
  }
  for (const key of allowedKeys) {
    if (!Object.hasOwn(result, key)) push('missing_result_field', key, 'WS18 render result is missing field: ' + key);
  }
  if (result.schema !== WS18_RENDER_RESULT_SCHEMA) push('invalid_result_schema', 'schema', 'Invalid WS18 render result schema');
  if (result.version !== WS18_RENDER_RESULT_VERSION) push('invalid_result_version', 'version', 'Invalid WS18 render result version');
  if (result.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'WS18 render result must target spec version 2');
  if (!scopeKey || typeof scopeKey !== 'string') {
    push('scope_key_required', 'scopeKey', 'A runtime scopeKey is required to verify WS18 deterministic output');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const validation = validateWs18Spec(spec, { scopeKey });
  if (!validation.ok) {
    for (const entry of validation.errors) errors.push(entry);
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (result.mode !== validation.normalized.layout) push('layout_mismatch', 'mode', 'WS18 render result mode must match spec layout');
  const expectedProvenance = buildWs18Provenance(spec, validation);
  if (canonicalJson(result.provenance) !== canonicalJson(expectedProvenance)) {
    push('provenance_mismatch', 'provenance', 'WS18 render result provenance must match the spec');
  }
  if (canonicalJson(result.slots) !== canonicalJson(validation.instancePlan)) {
    push('slot_plan_mismatch', 'slots', 'WS18 render result slots must equal the deterministic instance plan');
  }
  const appearance = resolveAppearance({
    preset: validation.normalized.preset,
    colorMode: validation.normalized.colorMode,
    density: validation.normalized.density,
    branding: validation.normalized.branding
  });
  if (!Array.isArray(result.pages)) {
    push('invalid_pages', 'pages', 'WS18 render result pages must be an array');
  } else {
    if (result.pages.length !== validation.pages.length) {
      push('route_count_mismatch', 'pages', 'WS18 render result must contain exactly the emitted pages');
    }
    result.pages.forEach((page, index) => {
      const path = 'pages[' + index + ']';
      if (!isPlainObject(page) || typeof page.html !== 'string') {
        push('invalid_page', path, 'WS18 rendered page must be { path, html }');
        return;
      }
      const expectedPath = validation.pages[index]?.path;
      if (page.path !== expectedPath) push('render_page_mismatch', path + '.path', 'WS18 rendered page path/order must match the route plan');
      const htmlCheck = validateRenderedHtml(page.html, {
        contactForm: false,
        requireCsp: true,
        maxBytes: MAX_PAGE_HTML_BYTES
      });
      for (const entry of htmlCheck.errors) {
        push(entry.code, path + '.' + (entry.path || 'html'), entry.message);
      }
      const styleMatch = page.html.match(/<style>([\s\S]*?)<\/style>/);
      if (!styleMatch) {
        push('scoped_css_missing', path + '.html', 'Rendered page must contain one inline scoped style block');
      } else {
        const cssCheck = validateScopedCss(styleMatch[1], {
          instanceId: validation.instancePlan.root.instanceId,
          allowedVars: appearance.cssVars
        });
        if (!cssCheck.ok) {
          for (const message of cssCheck.errors) push('scoped_css_invalid', path + '.html', String(message));
        }
      }
      const expectedIds = [
        validation.instancePlan.root.instanceId,
        validation.instancePlan.header.instanceId,
        ...(validation.instancePlan.pages[index]?.slots.map(slot => slot.instanceId) ?? []),
        validation.instancePlan.footer.instanceId
      ];
      const actualIds = htmlCheck.scopeIds;
      const counts = new Map();
      for (const id of actualIds) counts.set(id, (counts.get(id) ?? 0) + 1);
      for (const id of new Set(expectedIds)) {
        if (!counts.has(id)) push('missing_scope_id', path + '.html', 'Rendered page is missing expected instance ID ' + id);
      }
      for (const [id, count] of counts) {
        if (!expectedIds.includes(id)) push('unexpected_scope_id', path + '.html', 'Rendered page contains unexpected instance ID ' + id);
        else if (count > 1) push('duplicate_scope_id', path + '.html', 'Each instance ID must occur on exactly one element');
      }
      if (page.html.includes(scopeKey)) push('scope_key_leak', path + '.html', 'Rendered page must not contain scopeKey');
    });
    if (result.digest !== computeApprovalDigest(result.pages)) {
      push('approval_digest_mismatch', 'digest', 'WS18 render result digest must match ordered pages');
    }
  }
  if (JSON.stringify(result).includes(scopeKey)) push('scope_key_leak', 'result', 'WS18 render result must not contain scopeKey');
  for (const entry of validateNoSecrets(result, { path: 'result' }).errors) push(entry.code, entry.path, entry.message);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

function collectAssetRights(validation) {
  const items = [];
  for (const moduleEntry of validation.modules) {
    const props = moduleEntry.props ?? {};
    if (moduleEntry.id === 'team.featured-person') {
      items.push(Object.freeze({
        page: moduleEntry.page,
        moduleId: moduleEntry.id,
        index: 0,
        label: typeof props.name === 'string' ? props.name : null,
        alt: props.alt ?? null,
        attribution: props.attribution ?? null,
        rights: props.rights ?? 'owned'
      }));
      continue;
    }
    if (!Array.isArray(props.items)) continue;
    const mediaBearing = [
      'trust.logo-strip',
      'trust.credentials',
      'gallery.project-showcase',
      'projects.project-grid',
      'projects.progress-cards',
      'team.people-grid',
      'blog.article-grid'
    ].includes(moduleEntry.id);
    if (!mediaBearing) continue;
    props.items.forEach((item, index) => {
      const label = item.label ?? item.title ?? item.name ?? null;
      const alt = typeof item.alt === 'string' && item.alt.trim().length > 0 ? item.alt : null;
      const rights = item.rights ?? (mediaBearing ? 'owned' : null);
      if (!alt && !rights) return;
      items.push(Object.freeze({
        page: moduleEntry.page,
        moduleId: moduleEntry.id,
        index,
        label,
        alt,
        attribution: item.attribution ?? null,
        rights
      }));
    });
  }
  const licensedCount = items.filter(item => item.rights === 'licensed').length;
  return Object.freeze({
    schema: 'launch-and-own/ws18-asset-rights',
    version: 1,
    policy: WS18_ASSET_POLICY,
    items: Object.freeze(items),
    count: items.length,
    licensedCount,
    rightsCounts: Object.freeze(items.reduce((counts, item) => {
      const key = String(item.rights);
      counts[key] = (counts[key] ?? 0) + 1;
      return counts;
    }, {}))
  });
}

export function composeWs18Site(input, options = {}) {
  const opts = checkOptions(options, 'composeWs18Site');
  const checked = validateWs18ForComposition(input, { ...opts, requireScope: true });
  if (!checked.ok) {
    const first = checked.errors[0];
    throw new Ws18CompositionError(
      'invalid_site_composition',
      'WS18 industry composition validation failed: ' + (first?.message ?? 'invalid input'),
      checked.errors
    );
  }
  const rendererMap = resolveWs18Renderers(opts.renderers);
  const validated = checked.validation;
  const normalized = validated.normalized;
  const scopeKey = opts.scopeKey;
  const slots = validated.instancePlan;
  if (!slots || !Array.isArray(slots.pages)) {
    throw new Ws18CompositionError('instance_plan_missing', 'WS18 composition requires an instance plan', [
      makeError({ code: 'instance_plan_missing', message: 'WS18 composition requires an instance plan', path: 'spec.modules' })
    ]);
  }

  let appearance;
  try {
    appearance = resolveAppearance({
      preset: normalized.preset,
      colorMode: normalized.colorMode,
      density: normalized.density,
      branding: normalized.branding
    });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'appearance_failed';
    const message = safeErrorMessage(error, 'Appearance resolution failed');
    throw new Ws18CompositionError(code, message, [makeError({ code, message, path: 'spec.preset' })]);
  }
  const rootId = slots.root.instanceId;
  const recorder = createLocalAssetRecorder();
  const moduleByIndex = new Map(validated.modules.map(entry => [entry.index, entry]));

  const headerDescriptor = WS17_MODULE_REGISTRY.get(slots.header.moduleId);
  const footerDescriptor = WS17_MODULE_REGISTRY.get(slots.footer.moduleId);
  const headerModule = moduleByIndex.get(slots.header.moduleIndex);
  const footerModule = moduleByIndex.get(slots.footer.moduleIndex);
  if (!headerDescriptor || !footerDescriptor || !headerModule || !footerModule) {
    throw new Ws18CompositionError('shell_module_missing', 'WS18 composition requires validated header and footer shell modules', [
      makeError({ code: 'shell_module_missing', message: 'WS18 composition requires validated header and footer shell modules', path: 'spec.modules' })
    ]);
  }

  const emittedPages = slots.pages.map(pageSlot => Object.freeze({
    page: pageSlot.page,
    path: pageSlot.path,
    urlPath: pageSlot.urlPath
  }));
  const navPages = Object.freeze(emittedPages.map(entry => Object.freeze({
    page: entry.page,
    label: PAGE_LABELS[entry.page],
    href: entry.urlPath
  })));
  const csp = renderCspDirectives(CSP_CONTRACT.baseDirectives);
  const renderedPages = [];

  for (const pageSlot of slots.pages) {
    const metadata = buildPageMetadata(normalized, pageSlot.page);
    const sections = {};
    if (normalized.layout === 'single-page') {
      for (const slot of pageSlot.slots) {
        if (slot.family === 'about') sections.about = '#' + slot.instanceId;
        if (slot.family === 'services') sections.services = '#' + slot.instanceId;
        if (slot.family === 'contact') sections.contact = '#' + slot.instanceId;
      }
    }
    const sectionAnchors = Object.freeze(sections);
    const destinations = buildPageDestinations(normalized, pageSlot, emittedPages);
    const cssModules = [
      {
        moduleId: slots.header.moduleId,
        instanceId: slots.header.instanceId,
        props: headerModule.props
      },
      ...pageSlot.slots.map(slot => {
        const moduleEntry = moduleByIndex.get(slot.moduleIndex);
        return {
          moduleId: slot.moduleId,
          instanceId: slot.instanceId,
          props: moduleEntry?.props ?? {}
        };
      }),
      {
        moduleId: slots.footer.moduleId,
        instanceId: slots.footer.instanceId,
        props: footerModule.props
      }
    ];
    const rootCss = buildPageCss({ appearance, rootId, modules: cssModules });
    const hasHero = pageSlot.slots.some(slot => {
      const descriptor = WS17_MODULE_REGISTRY.get(slot.moduleId);
      return descriptor && (descriptor.family === 'hero' || descriptor.order === 'first-content');
    });
    const hasPageIntro = pageSlot.slots.some(slot => slot.moduleId === 'page-introduction.breadcrumb-banner');
    const makeContext = ({ moduleId, descriptor, slotInfo, moduleEntry, kind }) => Object.freeze({
      spec: normalized,
      normalized,
      props: moduleEntry.props,
      moduleId,
      family: descriptor.family,
      variant: descriptor.variant,
      kind,
      page: pageSlot.page,
      slot: slotInfo.slot,
      instanceId: slotInfo.instanceId,
      index: moduleEntry.index,
      key: moduleEntry.key ?? null,
      layout: normalized.layout,
      preset: normalized.preset,
      colorMode: normalized.colorMode,
      density: normalized.density,
      appearance,
      metadata,
      navPages,
      pages: emittedPages,
      destinations,
      sectionAnchors,
      hasHero,
      ownsH1: !hasHero,
      contactForm: null,
      escapeHtml,
      media(mediaOptions = {}) {
        const html = renderMedia(mediaOptions);
        recorder.record({
          page: pageSlot.page,
          slot: slotInfo.slot,
          instanceId: slotInfo.instanceId,
          alt: mediaOptions.alt,
          label: mediaOptions.label ?? null,
          caption: mediaOptions.caption ?? null
        });
        return html;
      }
    });

    const headerMarkup = invokeRenderer(rendererMap, makeContext({
      moduleId: slots.header.moduleId,
      descriptor: headerDescriptor,
      slotInfo: slots.header,
      moduleEntry: headerModule,
      kind: 'header'
    }));
    const footerMarkup = invokeRenderer(rendererMap, makeContext({
      moduleId: slots.footer.moduleId,
      descriptor: footerDescriptor,
      slotInfo: slots.footer,
      moduleEntry: footerModule,
      kind: 'footer'
    }));

    const sectionMarkup = [];
    pageSlot.slots.forEach((slotInfo, position) => {
      const moduleEntry = moduleByIndex.get(slotInfo.moduleIndex) ??
        validated.modules.find(entry => entry.id === slotInfo.moduleId && entry.page === pageSlot.page);
      if (!moduleEntry || moduleEntry.id !== slotInfo.moduleId) {
        throw new Ws18CompositionError(
          'module_props_mismatch',
          'Validated module props do not match the slot plan for ' + safeLabel(slotInfo.moduleId),
          [makeError({
            code: 'module_props_mismatch',
            message: 'Validated module props do not match the slot plan for ' + safeLabel(slotInfo.moduleId),
            path: 'spec.modules[' + (moduleEntry?.index ?? position) + ']',
            field: 'id',
            page: pageSlot.page,
            moduleIndex: Number.isInteger(moduleEntry?.index) ? moduleEntry.index : null,
            moduleId: slotInfo.moduleId
          })]
        );
      }
      const descriptor = WS17_MODULE_REGISTRY.get(slotInfo.moduleId);
      if (!descriptor) {
        throw new Ws18CompositionError(
          'unknown_module_id',
          'Module is not registered in the WS17 catalog: ' + safeLabel(slotInfo.moduleId),
          [makeError({
            code: 'unknown_module_id',
            message: 'Module is not registered in the WS17 catalog: ' + safeLabel(slotInfo.moduleId),
            path: 'spec.modules[' + moduleEntry.index + ']',
            field: 'id',
            page: pageSlot.page,
            moduleIndex: moduleEntry.index,
            moduleId: slotInfo.moduleId
          })]
        );
      }
      const context = makeContext({
        moduleId: slotInfo.moduleId,
        descriptor,
        slotInfo,
        moduleEntry,
        kind: 'content'
      });
      sectionMarkup.push(invokeRenderer(rendererMap, context));
    });

    const pageHeading = hasHero || hasPageIntro
      ? ''
      : '<div class="lo-section lo-container"><h1 class="lo-heading">' +
        escapeHtml(metadata.heading) + '</h1></div>';
    const mainMarkup = (pageHeading ? [pageHeading] : []).concat(sectionMarkup).join('\n');
    const html = composeDocument({
      rootId,
      rootCss,
      metadata,
      csp,
      header: headerMarkup,
      main: mainMarkup,
      footer: footerMarkup
    });
    const htmlCheck = validateRenderedHtml(html, {
      contactForm: false,
      requireCsp: true,
      maxBytes: MAX_PAGE_HTML_BYTES
    });
    if (!htmlCheck.ok) {
      throw new Ws18CompositionError(
        'render_contract_failed',
        'WS18 composed page failed the WS3 HTML safety contract: ' +
          htmlCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
        htmlCheck.errors.map(entry => normalizeError({
          ...entry,
          path: pageSlot.path + '.' + (entry.path || 'html')
        }, 'render_contract_failed'))
      );
    }
    const expectedIds = [
      rootId,
      slots.header.instanceId,
      ...pageSlot.slots.map(slot => slot.instanceId),
      slots.footer.instanceId
    ];
    const scopeErrors = validatePageScopeIds(html, expectedIds, pageSlot.path, scopeKey);
    if (scopeErrors.length > 0) {
      throw new Ws18CompositionError(
        'scope_ids_invalid',
        'WS18 composed page scope IDs do not match the deterministic instance plan',
        scopeErrors
      );
    }
    const linkErrors = linkErrorsForPage(html, {
      page: pageSlot.page,
      path: pageSlot.path
    }, {
      spec: input,
      plan: slots,
      layout: normalized.layout,
      normalized
    });
    if (linkErrors.length > 0) {
      throw new Ws18CompositionError(
        'link_validation_failed',
        'WS18 composed page contains invalid internal links: ' + linkErrors[0].code,
        linkErrors
      );
    }
    renderedPages.push(Object.freeze({ path: pageSlot.path, html }));
  }

  const pages = Object.freeze(renderedPages);
  const provenance = buildWs18Provenance(input, validated);
  const renderResult = Object.freeze({
    schema: WS18_RENDER_RESULT_SCHEMA,
    version: WS18_RENDER_RESULT_VERSION,
    specVersion: 2,
    mode: normalized.layout,
    pages,
    digest: computeApprovalDigest(pages),
    provenance,
    slots
  });
  const renderCheck = validateWs18RenderResult(renderResult, { spec: input, scopeKey });
  if (!renderCheck.ok) {
    throw new Ws18CompositionError(
      'render_contract_failed',
      'Composed pages failed the WS18 render contract: ' +
        renderCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      renderCheck.errors.map(entry => normalizeError(entry, 'render_contract_failed'))
    );
  }

  const exportManifest = buildWs18ExportManifest({ spec: input, validation: validated, pages });
  const exportCheck = validateWs18ExportManifest(exportManifest, { spec: input, pages });
  if (!exportCheck.ok) {
    throw new Ws18CompositionError(
      'export_contract_failed',
      'WS18 export manifest failed validation: ' + exportCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      exportCheck.errors.map(entry => normalizeError(entry, 'export_contract_failed'))
    );
  }

  let seo;
  try {
    seo = buildSeo(input, validated, { origin: checked.origin });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'seo_generation_failed';
    const message = safeErrorMessage(error, 'SEO generation failed');
    throw new Ws18CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
  }

  const pageFiles = pages.map((page, index) => {
    const manifestPage = exportManifest.pages[index];
    return Object.freeze({
      path: manifestPage.path,
      localPath: manifestPage.localPath,
      kind: 'page',
      contentType: 'text/html; charset=utf-8',
      content: page.html,
      sha256: manifestPage.sha256,
      bytes: manifestPage.bytes,
      page: manifestPage.page
    });
  });
  const seoFiles = seo.files.map(file => Object.freeze({
    path: file.path,
    localPath: file.localPath,
    kind: file.kind,
    contentType: file.contentType,
    content: file.content,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const files = Object.freeze([...pageFiles, ...seoFiles]);
  const localAssets = Object.freeze({
    schema: LOCAL_RESPONSIVE_ASSETS_SCHEMA,
    version: LOCAL_RESPONSIVE_ASSETS_VERSION,
    contract: LOCAL_RESPONSIVE_ASSET_CONTRACT,
    items: recorder.list(),
    count: recorder.count
  });
  const assetRights = collectAssetRights(validated);
  const dependencies = Object.freeze({
    schema: checked.dependencies.schema,
    version: checked.dependencies.version,
    modules: checked.dependencies.modules,
    missing: checked.dependencies.missing,
    summary: checked.dependencies.summary
  });
  const composition = validated.composition;
  const usedVariants = WS17_VARIANT_IDS.filter(id =>
    validated.modules.some(entry => entry.id === id)
  );

  return freezeBundle({
    schema: WS18_COMPOSITION_SCHEMA,
    version: WS18_COMPOSITION_VERSION,
    ok: true,
    mode: normalized.layout,
    industry: normalized.industry,
    preset: normalized.preset,
    colorMode: normalized.colorMode,
    density: normalized.density,
    branding: appearance.branding,
    brandName: appearance.brandName,
    appearance: Object.freeze({
      preset: appearance.preset,
      presetName: appearance.presetName,
      direction: appearance.direction,
      colorMode: appearance.colorMode,
      density: appearance.density,
      brandName: appearance.brandName,
      branding: appearance.branding,
      contrastPasses: appearance.contrast.passes
    }),
    locale: 'en',
    catalog: Object.freeze({
      id: WS17_MODULE_REGISTRY.id,
      variantCount: WS17_VARIANT_IDS.length,
      familyCount: 18
    }),
    variants: Object.freeze(usedVariants),
    renderResult,
    exportManifest,
    exportNotice: WS18_EXPORT_NOTICE,
    seo,
    localAssets,
    assetRights,
    assetPolicy: WS18_ASSET_POLICY,
    demoDataPolicy: WS18_DEMO_DATA_POLICY,
    dependencies,
    composition,
    files,
    summary: Object.freeze({
      pageCount: pages.length,
      fileCount: files.length,
      moduleCount: validated.modules.length,
      localAssetCount: recorder.count,
      licensedAssetCount: assetRights.licensedCount,
      approvalDigest: renderResult.digest,
      specDigest: exportManifest.specDigest,
      variantCount: usedVariants.length,
      repeatedModuleIds: composition.repeatedModuleIds
    }),
    notice: 'WS18 industry demo static composition output is an editable offline demo, not an approval or a deployed website.'
  });
}

export function formatWs18CompositionErrors(errors) {
  return formatValidationErrors(errors);
}

export function wrapWs18CompositionError(error) {
  if (error instanceof Ws18CompositionError) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : 'composition_failed';
  const message = safeErrorMessage(error, 'WS18 static composition failed');
  return new Ws18CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
}
