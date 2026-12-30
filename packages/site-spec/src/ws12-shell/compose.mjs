// WS12 deterministic static composition for the five shell/hero variants
// (M3 hub #313, work thread #356).
//
// Builds on the frozen WS2/WS3 safety and digest helpers plus the WS4 design
// system, WS5 typed validator/instance planner/link validator and WS6 metadata,
// dependency and local-asset helpers. Because the frozen WS2/WS3 render
// contract lists only the 14 base variants, WS12 composes its five explicit
// variants through WS12_MODULE_REGISTRY and still verifies every page with
// WS3 validateRenderedHtml, WS2 validateScopedCss, WS5 link validation and
// WS3 export-manifest stale-evidence checks. Pure ESM: no Node built-ins,
// filesystem, network, provider calls or mutation callbacks.

import {
  PRESETS,
  PROVENANCE_SCHEMA,
  PROVENANCE_VERSION,
  RENDERER_VERSION,
  ROUTES,
  CSP_CONTRACT,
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
  resolveAppearance,
  renderMedia,
  renderSkipLink
} from '../../design-system/index.mjs';
import {
  buildInstancePlan,
  validateInstancePlan,
  validateInternalLink,
  validateModuleRegistry,
  makeError,
  safeLabel,
  formatValidationErrors
} from '../ws5-implement/index.mjs';
import {
  buildModuleDependencyPlan,
  buildPageMetadata,
  buildSeo,
  normalizeCanonicalOrigin,
  createLocalAssetRecorder,
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION,
  LOCAL_RESPONSIVE_ASSET_CONTRACT,
  PAGE_LABELS
} from '../ws6-implement/index.mjs';
import {
  WS12_VALIDATION_SCHEMA,
  WS12_VALIDATION_VERSION,
  WS12_COMPOSITION_SCHEMA,
  WS12_COMPOSITION_VERSION,
  WS12_RENDER_RESULT_SCHEMA,
  WS12_RENDER_RESULT_VERSION,
  WS12_VARIANT_IDS,
  WS12_VARIANT_SET
} from './contract.mjs';
import {
  WS12_MODULE_REGISTRY
} from './descriptors.mjs';
import { validateWs12Spec } from './validation.mjs';
import {
  WS12_RENDERER_IDS,
  heroSlideAnchorId,
  resolveRendererRegistry
} from './renderers.mjs';
import { buildWs12Css } from './styles.mjs';

export const WS12_ERROR_SCHEMA = 'launch-and-own/ws12-composition-error';
export const WS12_ERROR_VERSION = 1;

const ALLOWED_OPTIONS = Object.freeze([
  'scopeKey',
  'renderers',
  'origin',
  'requireScope'
]);

export class Ws12CompositionError extends Error {
  constructor(code, message, errors = []) {
    const normalized = Array.isArray(errors) ? errors : [];
    super(message);
    this.name = 'Ws12CompositionError';
    this.code = code;
    this.schema = WS12_ERROR_SCHEMA;
    this.version = WS12_ERROR_VERSION;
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

function normalizeError(entry, fallbackCode = 'composition_error') {
  if (!entry || typeof entry !== 'object') {
    return makeError({ code: fallbackCode, message: 'Composition error', path: '' });
  }
  return makeError({
    code: typeof entry.code === 'string' && entry.code.length > 0 ? entry.code : fallbackCode,
    message: typeof entry.message === 'string' && entry.message.length > 0
      ? entry.message
      : fallbackCode,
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

function errorKey(error) {
  return [
    error.code,
    error.path ?? '',
    error.field ?? '',
    error.page ?? '',
    error.moduleIndex ?? '',
    error.moduleId ?? ''
  ].join('|');
}

function createErrorCollector() {
  const errors = [];
  const seen = new Set();
  return {
    errors,
    push(entry, fallbackCode) {
      const normalized = normalizeError(entry, fallbackCode);
      const key = errorKey(normalized);
      if (seen.has(key)) return;
      seen.add(key);
      errors.push(normalized);
    }
  };
}

function safeErrorMessage(error, fallback) {
  if (error instanceof Error && typeof error.message === 'string' &&
    error.message.length > 0 && error.message.length <= 240 &&
    validateNoSecrets(error.message).ok) {
    return error.message;
  }
  return fallback;
}

export function validateWs12ForComposition(input, options = {}) {
  const opts = checkOptions(options, 'validateWs12ForComposition');
  const collector = createErrorCollector();
  const registryCheck = validateModuleRegistry(WS12_MODULE_REGISTRY);
  if (!registryCheck.ok) {
    for (const entry of registryCheck.errors) collector.push(entry, 'invalid_registry');
    return Object.freeze({
      schema: WS12_VALIDATION_SCHEMA,
      version: WS12_VALIDATION_VERSION,
      ok: false,
      errors: Object.freeze(collector.errors),
      validation: null,
      dependencies: null,
      origin: null,
      rendererIds: Object.freeze([...WS12_RENDERER_IDS]),
      scopeKeyProvided: opts.scopeKey !== undefined
    });
  }

  let renderers = null;
  try {
    renderers = resolveRendererRegistry(opts.renderers);
  } catch {
    collector.push(makeError({
      code: 'invalid_renderers',
      message: 'Renderers must be a Map or plain object mapping WS12 variant ids to renderer functions',
      path: 'renderers',
      field: 'renderers'
    }));
  }

  const requireScope = opts.requireScope !== false;
  if (requireScope && opts.scopeKey === undefined) {
    collector.push(makeError({
      code: 'scope_key_required',
      message: 'A runtime scopeKey is required for deterministic WS12 variant composition',
      path: 'scopeKey',
      field: 'scopeKey',
      hint: 'Pass an opaque scope such as site:<slug>; never a customer name, email or token.'
    }));
  }

  const validationOptions = {};
  if (opts.scopeKey !== undefined) validationOptions.scopeKey = opts.scopeKey;
  const validation = validateWs12Spec(input, validationOptions);

  let legacy = false;
  if (!validation.ok) {
    for (const entry of validation.errors) collector.push(entry, 'invalid_site_spec');
  } else if (validation.mode !== 'typed-validated' || validation.specVersion !== 2) {
    legacy = true;
    collector.push(makeError({
      code: 'legacy_spec_not_composable',
      message: 'Legacy v1 specs stay on site/render-site.mjs; WS12 composes explicit version:2 typed variant specs only',
      path: 'spec.version',
      field: 'version',
      hint: 'Set version: 2 explicitly or keep using the unchanged legacy renderer.'
    }));
  }

  let origin = null;
  if (opts.origin !== undefined) {
    const originCheck = normalizeCanonicalOrigin(opts.origin, { path: 'origin' });
    if (!originCheck.ok) {
      for (const entry of originCheck.errors) collector.push(entry, 'invalid_canonical_origin');
    } else {
      origin = originCheck.value;
    }
  }

  if (!legacy && renderers && validation.mode === 'typed-validated') {
    const modules = Array.isArray(validation.modules) ? validation.modules : [];
    for (const entry of modules) {
      if (!WS12_VARIANT_SET.has(entry.id)) {
        collector.push(makeError({
          code: 'module_outside_ws12_scope',
          message: 'Module is outside the WS12 variant scope: ' + safeLabel(entry.id),
          path: 'spec.modules[' + entry.index + '].id',
          field: 'id',
          page: entry.page ?? null,
          moduleIndex: entry.index,
          moduleId: entry.id
        }));
      } else if (typeof renderers[entry.id] !== 'function') {
        collector.push(makeError({
          code: 'unregistered_module_renderer',
          message: 'WS12 module has no composition renderer: ' + safeLabel(entry.id),
          path: 'spec.modules[' + entry.index + '].id',
          field: 'id',
          page: entry.page ?? null,
          moduleIndex: entry.index,
          moduleId: entry.id
        }));
      }
    }
  }

  let dependencies = null;
  if (validation.ok && validation.mode === 'typed-validated' && validation.specVersion === 2) {
    dependencies = buildModuleDependencyPlan(validation, { registry: WS12_MODULE_REGISTRY });
    for (const entry of dependencies.errors) collector.push(entry, 'missing_module_dependency');
  }

  return Object.freeze({
    schema: WS12_VALIDATION_SCHEMA,
    version: WS12_VALIDATION_VERSION,
    ok: collector.errors.length === 0,
    errors: Object.freeze(collector.errors),
    validation,
    dependencies,
    origin,
    rendererIds: renderers
      ? Object.freeze(Object.keys(renderers).filter(id => typeof renderers[id] === 'function'))
      : Object.freeze([...WS12_RENDERER_IDS]),
    scopeKeyProvided: opts.scopeKey !== undefined
  });
}

export function buildWs12Provenance(spec, normalized) {
  const presetDef = PRESETS[spec.preset];
  const modules = (Array.isArray(normalized?.modules) ? normalized.modules : spec.modules).map(entry => {
    const descriptor = WS12_MODULE_REGISTRY.get(entry.id);
    const defaultPage = descriptor?.defaultPage ?? 'index';
    return Object.freeze({ id: entry.id, page: entry.page ?? defaultPage });
  });
  return Object.freeze({
    schema: PROVENANCE_SCHEMA,
    version: PROVENANCE_VERSION,
    specVersion: 2,
    preset: spec.preset,
    colorMode: spec.colorMode ?? presetDef.defaultColorMode,
    density: spec.density ?? presetDef.defaultDensity,
    layout: spec.layout ?? 'single-page',
    modules: Object.freeze(modules),
    renderer: 'launch-and-own/design-renderer',
    rendererVersion: RENDERER_VERSION,
    assetStatus: 'none',
    source: 'generated',
    specDigest: specDigest(spec)
  });
}

function composeDocument({
  rootId,
  rootCss,
  metadata,
  csp,
  header,
  main,
  footer
}) {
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
    throw new Ws12CompositionError('invalid_renderer_result', 'Variant renderer must return { tag, classes, html }', [
      makeError({
        code: 'invalid_renderer_result',
        message: 'Variant renderer must return { tag, classes, html }',
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })
    ]);
  }
  const expectedTags = kind === 'header' ? ['header'] : kind === 'footer' ? ['footer'] : ['section', 'article'];
  if (typeof result.tag !== 'string' || !expectedTags.includes(result.tag)) {
    throw new Ws12CompositionError('invalid_renderer_tag', 'Variant renderer returned a disallowed element tag', [
      makeError({
        code: 'invalid_renderer_tag',
        message: 'Variant renderer returned a disallowed element tag for ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })
    ]);
  }
  const classes = Array.isArray(result.classes) ? result.classes : [];
  const checkedClasses = validateClassTokens(classes, { path: 'classes' });
  if (!checkedClasses.ok) {
    throw new Ws12CompositionError('invalid_renderer_classes', 'Variant renderer returned classes outside the closed lo-* allowlist', [
      makeError({
        code: 'invalid_renderer_classes',
        message: 'Variant renderer returned classes outside the closed lo-* allowlist for ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })
    ]);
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
    throw new Ws12CompositionError('unregistered_module_renderer', 'WS12 module has no composition renderer: ' + safeLabel(context.moduleId), [
      makeError({
        code: 'unregistered_module_renderer',
        message: 'WS12 module has no composition renderer: ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'id',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })
    ]);
  }
  let result;
  try {
    result = renderer(context);
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
      ? error.code
      : 'module_render_failed';
    const message = safeErrorMessage(error, 'Variant renderer failed for ' + safeLabel(context.moduleId));
    throw new Ws12CompositionError(code, message, [
      makeError({
        code,
        message,
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId
      })
    ]);
  }
  return wrapElement(result, context.kind, context.instanceId, context);
}

function slideAnchorsForPage(pageSlot, validatedByIndex) {
  const anchors = new Set();
  for (const slot of pageSlot.slots) {
    if (slot.moduleId !== 'hero.slider') continue;
    const moduleEntry = validatedByIndex.get(slot.moduleIndex);
    const slides = Array.isArray(moduleEntry?.props?.slides) ? moduleEntry.props.slides : [];
    for (let index = 0; index < slides.length; index += 1) {
      const anchor = heroSlideAnchorId(slot.instanceId, index);
      if (anchors.has(anchor)) {
        throw new Ws12CompositionError('slide_anchor_collision', 'Slide anchor ids must be unique on a page', [
          makeError({
            code: 'slide_anchor_collision',
            message: 'Slide anchor id collision for ' + safeLabel(slot.moduleId),
            path: 'spec.modules[' + slot.moduleIndex + ']',
            field: 'props.slides',
            page: pageSlot.page,
            moduleIndex: slot.moduleIndex,
            moduleId: slot.moduleId
          })
        ]);
      }
      anchors.add(anchor);
    }
  }
  return anchors;
}

function linkErrorsForPage(pageHtml, pageInfo, { spec, plan, layout, normalized, slideAnchors }) {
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
        return;
      }
    }
    if (href.startsWith('#')) {
      const target = href.slice(1);
      if (slideAnchors && slideAnchors.has(target)) {
        if (!/^lo-[a-f0-9]{12}$/.test(target)) {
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
      allowMailto: href.startsWith('mailto:'),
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

export function buildWs12ExportManifest({ spec, pages, provenance }) {
  const layout = spec.layout ?? 'single-page';
  const manifestPages = pages.map(page => {
    const route = ROUTES.find(entry => entry.filePath === page.path);
    if (!route) {
      throw new Ws12CompositionError('route_mismatch', 'Page path is not in the static route allowlist: ' + page.path);
    }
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
    provenance,
    pageCount: manifestPages.length,
    pages: Object.freeze(manifestPages),
    approvalDigest: computeApprovalDigest(pages),
    notice: EXPORT_NOTICE
  });
}

export function validateWs12ExportManifest(manifest, { spec, pages } = {}) {
  const errors = [];
  const push = entry => errors.push(normalizeError(entry));
  const base = pages !== undefined
    ? validateExportManifest(manifest, { pages })
    : validateExportManifest(manifest);
  for (const entry of base.errors) push(entry);
  if (spec !== undefined) {
    const validation = validateWs12Spec(spec);
    if (!validation.ok) {
      for (const entry of validation.errors) push(entry);
    } else if (validation.mode === 'typed-validated' && validation.specVersion === 2) {
      if (isPlainObject(manifest) && manifest.specDigest !== specDigest(spec)) {
        push(makeError({
          code: 'export_spec_digest_mismatch',
          message: 'Export manifest specDigest does not match the WS12 variant spec',
          path: 'specDigest',
          field: 'specDigest'
        }));
      }
      const layout = spec.layout ?? 'single-page';
      if (isPlainObject(manifest) && manifest.mode !== layout) {
        push(makeError({
          code: 'layout_mismatch',
          message: 'Export manifest mode does not match the WS12 variant spec layout',
          path: 'mode',
          field: 'mode'
        }));
      }
      try {
        const expected = buildWs12Provenance(spec, validation.normalized);
        if (isPlainObject(manifest) && canonicalJson(manifest.provenance) !== canonicalJson(expected)) {
          push(makeError({
            code: 'stale_provenance',
            message: 'Export manifest provenance is stale or substituted for this WS12 variant spec',
            path: 'provenance',
            field: 'provenance'
          }));
        }
      } catch {
        push(makeError({
          code: 'stale_provenance',
          message: 'Export manifest provenance could not be verified for this WS12 variant spec',
          path: 'provenance',
          field: 'provenance'
        }));
      }
    } else {
      push(makeError({
        code: 'unsupported_spec_mode',
        message: 'WS12 export manifests require an explicit version:2 typed variant spec',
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
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validateWs12RenderResult(renderResult, { spec, validation, scopeKey } = {}) {
  const errors = [];
  const push = entry => errors.push(normalizeError(entry));
  if (!isPlainObject(renderResult)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([normalizeError(makeError({ code: 'invalid_render_result', message: 'Render result must be an object', path: '' }))])
    });
  }
  if (renderResult.schema !== WS12_RENDER_RESULT_SCHEMA) push(makeError({ code: 'invalid_render_schema', message: 'Invalid WS12 render result schema', path: 'schema' }));
  if (renderResult.version !== WS12_RENDER_RESULT_VERSION) push(makeError({ code: 'invalid_render_version', message: 'Unsupported WS12 render result version', path: 'version' }));
  if (renderResult.specVersion !== 2) push(makeError({ code: 'spec_version_unsupported', message: 'WS12 render result requires specVersion 2', path: 'specVersion' }));
  if (!Array.isArray(renderResult.pages) || renderResult.pages.length === 0) {
    push(makeError({ code: 'render_pages_required', message: 'WS12 render result requires rendered pages', path: 'pages' }));
  } else {
    renderResult.pages.forEach((page, index) => {
      if (!isPlainObject(page) || typeof page.path !== 'string' || typeof page.html !== 'string') {
        push(makeError({ code: 'invalid_render_page', message: 'Render page must have path and html', path: 'pages[' + index + ']' }));
      }
    });
    if (renderResult.pages.every(page => isPlainObject(page) && typeof page.path === 'string' && typeof page.html === 'string')) {
      if (computeApprovalDigest(renderResult.pages) !== renderResult.digest) {
        push(makeError({ code: 'approval_digest_mismatch', message: 'Render result digest does not match pages', path: 'digest' }));
      }
    }
  }
  if (spec !== undefined) {
    const checked = validation ?? validateWs12Spec(spec);
    if (!checked.ok) {
      for (const entry of checked.errors) push(entry);
    } else if (checked.mode === 'typed-validated' && checked.specVersion === 2) {
      try {
        const expected = buildWs12Provenance(spec, checked.normalized);
        if (canonicalJson(renderResult.provenance) !== canonicalJson(expected)) {
          push(makeError({ code: 'stale_provenance', message: 'Render result provenance is stale or substituted for this spec', path: 'provenance' }));
        }
      } catch {
        push(makeError({ code: 'stale_provenance', message: 'Render result provenance could not be verified', path: 'provenance' }));
      }
      const layout = spec.layout ?? 'single-page';
      if (renderResult.mode !== layout) push(makeError({ code: 'layout_mismatch', message: 'Render result mode does not match spec layout', path: 'mode' }));
    }
  }
  if (typeof scopeKey === 'string' && JSON.stringify(renderResult).includes(scopeKey)) {
    push(makeError({ code: 'scope_key_leak', message: 'Render result must not contain scopeKey', path: 'renderResult' }));
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function composeWs12Site(input, options = {}) {
  const opts = checkOptions(options, 'composeWs12Site');
  const checked = validateWs12ForComposition(input, { ...opts, requireScope: true });
  if (!checked.ok) {
    const first = checked.errors[0];
    throw new Ws12CompositionError(
      'invalid_site_composition',
      'WS12 variant composition validation failed: ' + (first?.message ?? 'invalid input'),
      checked.errors
    );
  }
  const registry = WS12_MODULE_REGISTRY;
  const rendererMap = resolveRendererRegistry(opts.renderers);
  const validated = checked.validation;
  const normalized = validated.normalized;
  const scopeKey = opts.scopeKey;

  let instancePlan = validated.instancePlan;
  if (!instancePlan) {
    try {
      instancePlan = buildInstancePlan(input, { scopeKey, registry });
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'instance_plan_failed';
      throw new Ws12CompositionError(code, error.message, [makeError({ code, message: error.message, path: 'spec.modules' })]);
    }
  }
  const planCheck = validateInstancePlan(instancePlan, { spec: input, scopeKey, registry });
  if (!planCheck.ok) {
    throw new Ws12CompositionError(
      'instance_plan_invalid',
      'WS12 instance plan failed validation',
      planCheck.errors
    );
  }

  let appearance;
  try {
    appearance = resolveAppearance({
      preset: normalized.preset,
      colorMode: normalized.colorMode,
      density: normalized.density
    });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'appearance_failed';
    throw new Ws12CompositionError(code, error.message, [makeError({ code, message: error.message, path: 'spec.preset' })]);
  }

  const rootId = instancePlan.root.instanceId;
  let rootCss;
  try {
    rootCss = buildWs12Css({ appearance, instanceId: rootId });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'scoped_css_failed';
    throw new Ws12CompositionError(code, error.message, [makeError({ code, message: error.message, path: 'css' })]);
  }
  const cssCheck = validateScopedCss(rootCss, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  if (!cssCheck.ok) {
    throw new Ws12CompositionError(
      'invalid_scoped_css',
      'WS12 variant CSS failed the WS2 scoped CSS contract',
      cssCheck.errors.map(entry => makeError({ code: 'invalid_scoped_css', message: String(entry), path: 'css' }))
    );
  }

  const recorder = createLocalAssetRecorder();
  const emittedPages = instancePlan.pages.map(page => Object.freeze({
    page: page.page,
    path: page.path,
    urlPath: page.urlPath
  }));
  const navPages = Object.freeze(emittedPages.map(entry => Object.freeze({
    page: entry.page,
    label: PAGE_LABELS[entry.page],
    href: entry.urlPath
  })));
  const csp = renderCspDirectives(CSP_CONTRACT.baseDirectives);
  const validatedByIndex = new Map(validated.modules.map(entry => [entry.index, entry]));
  const renderedPages = [];

  for (const pageSlot of instancePlan.pages) {
    const pageValidated = validated.pages.find(page => page.page === pageSlot.page);
    if (!pageValidated) {
      throw new Ws12CompositionError('page_validation_missing', 'Validated page summary is missing for ' + safeLabel(pageSlot.page), [
        makeError({
          code: 'page_validation_missing',
          message: 'Validated page summary is missing for ' + safeLabel(pageSlot.page),
          path: 'spec.layout',
          field: 'layout',
          page: pageSlot.page
        })
      ]);
    }
    const metadata = buildPageMetadata(normalized, pageSlot.page);
    const sectionAnchors = {};
    for (const slot of pageSlot.slots) {
      if (slot.family === 'about') sectionAnchors.about = '#' + slot.instanceId;
      if (slot.family === 'services') sectionAnchors.services = '#' + slot.instanceId;
      if (slot.family === 'contact') sectionAnchors.contact = '#' + slot.instanceId;
    }
    Object.freeze(sectionAnchors);
    const email = typeof normalized.contactEmail === 'string' ? normalized.contactEmail : '';
    const emailHref = email ? 'mailto:' + email : null;
    const destinations = Object.freeze({
      homeHref: '/',
      emailHref,
      pageHrefs: Object.freeze(Object.fromEntries(emittedPages.map(entry => [entry.page, entry.urlPath]))),
      servicesPageHref: normalized.layout === 'multi-page'
        ? emittedPages.find(entry => entry.page === 'services')?.urlPath ?? null
        : null
    });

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

    const headerEntry = validatedByIndex.get(instancePlan.header.moduleIndex);
    const footerEntry = validatedByIndex.get(instancePlan.footer.moduleIndex);
    const headerDescriptor = registry.get(instancePlan.header.moduleId);
    const footerDescriptor = registry.get(instancePlan.footer.moduleId);
    if (!headerEntry || !footerEntry || !headerDescriptor || !footerDescriptor) {
      throw new Ws12CompositionError('shell_module_missing', 'Composition requires validated WS12 header and footer modules', [
        makeError({
          code: 'shell_module_missing',
          message: 'Composition requires validated WS12 header and footer modules',
          path: 'spec.modules'
        })
      ]);
    }

    const headerMarkup = invokeRenderer(rendererMap, makeContext({
      moduleId: instancePlan.header.moduleId,
      descriptor: headerDescriptor,
      slotInfo: instancePlan.header,
      moduleEntry: headerEntry,
      kind: 'header'
    }));
    const footerMarkup = invokeRenderer(rendererMap, makeContext({
      moduleId: instancePlan.footer.moduleId,
      descriptor: footerDescriptor,
      slotInfo: instancePlan.footer,
      moduleEntry: footerEntry,
      kind: 'footer'
    }));

    const sectionMarkup = [];
    pageSlot.slots.forEach((slotInfo, position) => {
      const moduleEntry = pageValidated.modules[position];
      if (!moduleEntry || moduleEntry.id !== slotInfo.moduleId) {
        throw new Ws12CompositionError('module_props_mismatch', 'Validated module props do not match the instance plan', [
          makeError({
            code: 'module_props_mismatch',
            message: 'Validated module props do not match the instance plan for ' + safeLabel(slotInfo.moduleId),
            path: 'spec.modules[' + (moduleEntry?.index ?? '') + ']',
            field: 'id',
            page: pageSlot.page,
            moduleIndex: Number.isInteger(moduleEntry?.index) ? moduleEntry.index : null,
            moduleId: slotInfo.moduleId
          })
        ]);
      }
      const entry = validatedByIndex.get(moduleEntry.index);
      const descriptor = registry.get(slotInfo.moduleId);
      if (!entry || !descriptor) {
        throw new Ws12CompositionError('unknown_module_id', 'WS12 module is not registered: ' + safeLabel(slotInfo.moduleId), [
          makeError({
            code: 'unknown_module_id',
            message: 'WS12 module is not registered: ' + safeLabel(slotInfo.moduleId),
            path: 'spec.modules[' + moduleEntry.index + ']',
            field: 'id',
            page: pageSlot.page,
            moduleIndex: moduleEntry.index,
            moduleId: slotInfo.moduleId
          })
        ]);
      }
      const context = makeContext({
        moduleId: slotInfo.moduleId,
        descriptor,
        slotInfo,
        moduleEntry: entry,
        kind: 'content'
      });
      sectionMarkup.push(invokeRenderer(rendererMap, context));
    });

    const expectedIds = [
      rootId,
      instancePlan.header.instanceId,
      ...pageSlot.slots.map(slot => slot.instanceId),
      instancePlan.footer.instanceId
    ];
    const slideAnchors = slideAnchorsForPage(pageSlot, validatedByIndex);
    for (const anchor of slideAnchors) {
      if (expectedIds.includes(anchor)) {
        throw new Ws12CompositionError('slide_anchor_collision', 'Slide anchor must not collide with a page instance id', [
          makeError({
            code: 'slide_anchor_collision',
            message: 'Slide anchor collides with an instance id on ' + safeLabel(pageSlot.page),
            path: 'spec.modules',
            field: 'props.slides',
            page: pageSlot.page
          })
        ]);
      }
    }

    const hasHero = pageSlot.slots.some(slot => slot.family === 'hero');
    const pageHeading = hasHero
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
      throw new Ws12CompositionError(
        'render_contract_failed',
        'WS12 composed page failed the WS3 HTML safety contract: ' +
          htmlCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
        htmlCheck.errors.map(entry => normalizeError(entry, 'render_contract_failed'))
      );
    }
    const scopeErrors = validatePageScopeIds(html, expectedIds, pageSlot.path, scopeKey);
    if (scopeErrors.length > 0) {
      throw new Ws12CompositionError(
        'scope_ids_invalid',
        'WS12 composed page scope IDs do not match the deterministic instance plan',
        scopeErrors
      );
    }
    const linkErrors = linkErrorsForPage(html, {
      page: pageSlot.page,
      path: pageSlot.path
    }, {
      spec: input,
      plan: instancePlan,
      layout: normalized.layout,
      normalized,
      slideAnchors
    });
    if (linkErrors.length > 0) {
      throw new Ws12CompositionError(
        'link_validation_failed',
        'WS12 composed page contains invalid internal links: ' + linkErrors[0].code,
        linkErrors
      );
    }

    renderedPages.push(Object.freeze({ path: pageSlot.path, html }));
  }

  const pages = Object.freeze(renderedPages);
  const provenance = buildWs12Provenance(input, normalized);
  const digest = computeApprovalDigest(pages);
  let exportManifest;
  try {
    exportManifest = buildWs12ExportManifest({ spec: input, pages, provenance });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'export_manifest_failed';
    const message = safeErrorMessage(error, 'WS12 export manifest could not be built');
    throw new Ws12CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
  }
  const exportCheck = validateWs12ExportManifest(exportManifest, { spec: input, pages });
  if (!exportCheck.ok) {
    throw new Ws12CompositionError(
      'export_contract_failed',
      'WS12 export manifest failed validation: ' +
        exportCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      exportCheck.errors
    );
  }

  let seo;
  try {
    seo = buildSeo(input, validated, { origin: checked.origin });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'seo_generation_failed';
    const message = safeErrorMessage(error, 'WS12 SEO generation failed');
    throw new Ws12CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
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
  const dependencies = Object.freeze({
    schema: checked.dependencies.schema,
    version: checked.dependencies.version,
    modules: checked.dependencies.modules,
    missing: checked.dependencies.missing,
    summary: checked.dependencies.summary
  });
  const renderResult = Object.freeze({
    schema: WS12_RENDER_RESULT_SCHEMA,
    version: WS12_RENDER_RESULT_VERSION,
    specVersion: 2,
    mode: normalized.layout,
    pages,
    digest,
    provenance,
    slots: instancePlan
  });
  const renderCheck = validateWs12RenderResult(renderResult, { spec: input, validation: validated, scopeKey });
  if (!renderCheck.ok) {
    throw new Ws12CompositionError(
      'render_contract_failed',
      'WS12 render result failed validation: ' +
        renderCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      renderCheck.errors
    );
  }

  return freezeBundle({
    schema: WS12_COMPOSITION_SCHEMA,
    version: WS12_COMPOSITION_VERSION,
    ok: true,
    mode: normalized.layout,
    preset: normalized.preset,
    colorMode: normalized.colorMode,
    density: normalized.density,
    locale: 'en',
    variants: Object.freeze([...new Set(normalized.modules.map(entry => entry.id))].filter(id => WS12_VARIANT_IDS.includes(id))),
    renderResult,
    exportManifest,
    seo,
    localAssets,
    dependencies,
    files,
    summary: Object.freeze({
      pageCount: pages.length,
      fileCount: files.length,
      moduleCount: validated.modules.length,
      localAssetCount: recorder.count,
      approvalDigest: digest,
      specDigest: exportManifest.specDigest,
      variantCount: new Set(normalized.modules.map(entry => entry.id)).size
    }),
    notice: 'WS12 shell/hero composition is offline static output; it is not an approval or a deployed website.'
  });
}

export const composeStaticWs12Site = composeWs12Site;

export function formatWs12Errors(errors) {
  return formatValidationErrors(errors);
}

export function wrapWs12CompositionError(error) {
  if (error instanceof Ws12CompositionError) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : 'composition_failed';
  const message = safeErrorMessage(error, 'WS12 variant composition failed');
  return new Ws12CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
}
