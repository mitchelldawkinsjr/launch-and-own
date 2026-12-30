// WS15 deterministic static composition adapter (M3 hub #313, work thread #359).
//
// Frozen WS3/WS6 currently reject module ids outside the 14 frozen WS2/WS3
// variants. This adapter composes WS15-extended v2 specs offline while reusing
// the shared WS4 design system, WS5 validator/link rules, WS6 shell renderers,
// metadata, dependency plan and SEO helpers, and WS3 HTML/CSS safety checks.
// It does not edit or fork shared files and it is not a publishing stack.
// Pure ESM: no Node built-ins, DOM globals, network or callbacks.

import {
  CSP_CONTRACT,
  renderCspDirectives,
  sha256Hex,
  canonicalJson,
  specDigest
} from '../../../../src/ws2-define/index.mjs';
import {
  computeApprovalDigest,
  escapeHtml,
  scanSecrets,
  validateClassTokens,
  validateContactFormAttachment,
  validateRenderedHtml,
  TURNSTILE_SCRIPT_TAG,
  utf8ByteLength
} from '../../../../src/ws3-define/index.mjs';
import {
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
  buildModuleDependencyPlan,
  buildPageMetadata,
  buildSeo,
  createLocalAssetRecorder,
  LOCAL_RESPONSIVE_ASSET_CONTRACT,
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION,
  normalizeCanonicalOrigin,
  PAGE_LABELS
} from '../ws6-implement/index.mjs';
import {
  WS15_COMPOSITION_SCHEMA,
  WS15_COMPOSITION_VERSION,
  WS15_EXPORT_MANIFEST_SCHEMA,
  WS15_EXPORT_MANIFEST_VERSION,
  WS15_EXPORT_NOTICE,
  WS15_MODULE_IDS,
  WS15_RENDER_RESULT_SCHEMA,
  WS15_RENDER_RESULT_VERSION
} from './contract.mjs';
import {
  WS15_MODULE_REGISTRY,
  getWs15Descriptor
} from './descriptors.mjs';
import { resolveRendererRegistry } from './renderers.mjs';
import { buildWs15Css } from './styles.mjs';
import { validateWs15Spec } from './validation.mjs';

export const WS15_COMPOSITION_ERROR_SCHEMA = 'launch-and-own/ws15-composition-error';
export const WS15_COMPOSITION_ERROR_VERSION = 1;
export const WS15_COMPOSITION_VALIDATION_SCHEMA = 'launch-and-own/ws15-composition-validation';
export const WS15_COMPOSITION_VALIDATION_VERSION = 1;
export const WS15_BUNDLE_SCHEMA = WS15_COMPOSITION_SCHEMA;
export const WS15_BUNDLE_VERSION = WS15_COMPOSITION_VERSION;

const ALLOWED_COMPOSE_OPTIONS = Object.freeze([
  'scopeKey',
  'contactForm',
  'renderers',
  'origin',
  'requireScope'
]);

export class Ws15CompositionError extends Error {
  constructor(code, message, errors = []) {
    const normalized = Array.isArray(errors) ? errors : [];
    super(message);
    this.name = 'Ws15CompositionError';
    this.code = code;
    this.schema = WS15_COMPOSITION_ERROR_SCHEMA;
    this.version = WS15_COMPOSITION_ERROR_VERSION;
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
    if (!ALLOWED_COMPOSE_OPTIONS.includes(key)) {
      throw new TypeError('Unknown ' + label + ' option: ' + safeLabel(key));
    }
  }
  return opts;
}

function normalizeError(entry, fallbackCode = 'ws15_composition_error') {
  if (!entry || typeof entry !== 'object') {
    return makeError({ code: fallbackCode, message: 'WS15 composition error', path: '' });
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
    scanSecrets(error.message).length === 0) {
    return error.message;
  }
  return fallback;
}

function pageHasForm(slotsForPage, contactForm) {
  if (!Array.isArray(slotsForPage?.slots)) return false;
  return slotsForPage.slots.some(slot =>
    slot.moduleId === 'contact.form' ||
    (slot.moduleId === 'contact.split-form' && contactForm !== null && contactForm !== undefined)
  );
}

export function validateWs15ForComposition(input, options = {}) {
  const opts = checkOptions(options, 'validateWs15ForComposition');
  const collector = createErrorCollector();
  let rendererRegistry = null;
  try {
    rendererRegistry = resolveRendererRegistry(opts.renderers);
  } catch {
    collector.push(makeError({
      code: 'invalid_renderers',
      message: 'Renderers must be a Map or plain object mapping module ids to renderer functions',
      path: 'renderers',
      field: 'renderers'
    }), 'invalid_renderers');
  }
  const requireScope = opts.requireScope !== false;
  if (requireScope && opts.scopeKey === undefined) {
    collector.push(makeError({
      code: 'scope_key_required',
      message: 'A runtime scopeKey is required for deterministic WS15 static composition',
      path: 'scopeKey',
      field: 'scopeKey',
      hint: 'Pass an opaque scope such as site:<slug>; never a customer name, email or token.'
    }), 'scope_key_required');
  }

  const validationOptions = {};
  if (opts.scopeKey !== undefined) validationOptions.scopeKey = opts.scopeKey;
  if (opts.contactForm !== undefined) validationOptions.contactForm = opts.contactForm;
  const validation = validateWs15Spec(input, validationOptions);

  if (!validation.ok) {
    for (const entry of validation.errors) collector.push(entry, 'invalid_site_spec');
  } else if (validation.mode !== 'typed-validated' || validation.specVersion !== 2) {
    collector.push(makeError({
      code: 'legacy_spec_not_composable',
      message: 'Legacy v1 specs remain on site/render-site.mjs; WS15 composes explicit version:2 typed specs only',
      path: 'spec.version',
      field: 'version',
      hint: 'Set version: 2 explicitly or keep using the unchanged legacy renderer.'
    }), 'legacy_spec_not_composable');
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

  if (validation.ok && validation.mode === 'typed-validated' && rendererRegistry) {
    for (const entry of validation.modules) {
      if (typeof rendererRegistry[entry.id] !== 'function') {
        collector.push(makeError({
          code: 'unregistered_module_renderer',
          message: 'Registered module has no WS15 composition renderer: ' + safeLabel(entry.id),
          path: 'spec.modules[' + entry.index + ']',
          field: 'id',
          page: entry.page ?? null,
          moduleIndex: entry.index,
          moduleId: entry.id,
          hint: 'Use a built-in/WS15 variant or supply an explicit renderer through options.renderers.'
        }), 'unregistered_module_renderer');
      }
    }
  }

  let dependencies = null;
  if (validation.ok && validation.mode === 'typed-validated' && validation.specVersion === 2) {
    const dependencyOptions = { registry: WS15_MODULE_REGISTRY };
    if (opts.contactForm !== undefined) dependencyOptions.contactForm = opts.contactForm;
    dependencies = buildModuleDependencyPlan(validation, dependencyOptions);
    for (const entry of dependencies.errors) collector.push(entry, 'missing_module_dependency');
  }

  const contactForm = validation.contactForm ?? null;

  return Object.freeze({
    schema: WS15_COMPOSITION_VALIDATION_SCHEMA,
    version: WS15_COMPOSITION_VALIDATION_VERSION,
    ok: collector.errors.length === 0,
    errors: Object.freeze(collector.errors),
    validation,
    dependencies,
    origin,
    contactForm,
    rendererIds: rendererRegistry
      ? Object.freeze(Object.keys(rendererRegistry).filter(id => typeof rendererRegistry[id] === 'function'))
      : Object.freeze([]),
    scopeKeyProvided: opts.scopeKey !== undefined
  });
}

export function validateWs15Composition(input, options = {}) {
  return validateWs15ForComposition(input, options);
}

function buildCsp(hasForm, contactForm) {
  if (!hasForm) return renderCspDirectives(CSP_CONTRACT.baseDirectives);
  if (!isPlainObject(contactForm) || typeof contactForm.workerUrl !== 'string') {
    throw new Ws15CompositionError(
      'missing_contact_form_attachment',
      'Contact form rendering requires a validated contactForm attachment',
      [makeError({
        code: 'missing_contact_form_attachment',
        message: 'Contact form rendering requires a validated contactForm attachment',
        path: 'contactForm',
        field: 'contactForm'
      })]
    );
  }
  const additions = CSP_CONTRACT.contactFormAdditions;
  const directives = {
    'default-src': CSP_CONTRACT.baseDirectives['default-src'],
    'style-src': CSP_CONTRACT.baseDirectives['style-src'],
    'script-src': additions['script-src'],
    'connect-src': additions['connect-src'],
    'base-uri': CSP_CONTRACT.baseDirectives['base-uri'],
    'form-action': [contactForm.workerUrl],
    'frame-src': additions['frame-src']
  };
  return renderCspDirectives(directives);
}

function wrapElement(result, kind, instanceId, context) {
  if (!isPlainObject(result) || typeof result.html !== 'string') {
    throw new Ws15CompositionError(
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
    throw new Ws15CompositionError(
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
    throw new Ws15CompositionError(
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
    throw new Ws15CompositionError(
      'unregistered_module_renderer',
      'Registered module has no WS15 composition renderer: ' + safeLabel(context.moduleId),
      [makeError({
        code: 'unregistered_module_renderer',
        message: 'Registered module has no WS15 composition renderer: ' + safeLabel(context.moduleId),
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
    throw new Ws15CompositionError(code, message, [makeError({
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

function composeDocument({ rootId, rootCss, metadata, header, main, footer, hasForm, contactForm }) {
  const csp = buildCsp(hasForm, contactForm);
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
    ...(hasForm ? [TURNSTILE_SCRIPT_TAG] : []),
    '</body>',
    '</html>',
    ''
  ].join('\n');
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
        return;
      }
    }
    const checked = validateInternalLink(href, {
      spec,
      plan,
      layout,
      currentPage: pageInfo.page,
      allowMailto: href.startsWith('mailto:'),
      // WS15 carousel slide anchors are owned sub-anchors inside the rendered
      // module; verify their format here and their actual DOM id below.
      requireAnchor: !href.startsWith('#'),
      context
    });
    if (!checked.ok) {
      for (const entry of checked.errors) errors.push(entry);
      return;
    }
    if (href.startsWith('#')) {
      const target = href.slice(1);
      if (!pageHtml.includes('id="' + target + '"')) {
        errors.push(makeError({
          code: 'fragment_target_missing',
          message: 'Fragment link target is missing from the rendered page: #' + target,
          path: context.path,
          field: 'href',
          page: pageInfo.page
        }));
      }
    }
  });
  return errors;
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
  return Object.freeze({
    emailHref,
    contactPageHref,
    servicesPageHref,
    contactAnchorHref,
    contactActionHref,
    homeHref: '/'
  });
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

export function buildWs15Provenance(spec, validation) {
  const normalized = validation?.normalized;
  if (!normalized) throw new Error('Cannot build WS15 provenance without a validated v2 spec');
  const modules = normalized.modules.map(entry => Object.freeze({
    id: entry.id,
    page: entry.page
  }));
  return Object.freeze({
    schema: 'launch-and-own/design-provenance',
    version: 1,
    specVersion: 2,
    preset: normalized.preset,
    colorMode: normalized.colorMode,
    density: normalized.density,
    layout: normalized.layout,
    modules: Object.freeze(modules),
    renderer: 'launch-and-own/design-renderer',
    rendererVersion: 1,
    assetStatus: 'none',
    source: 'generated',
    specDigest: specDigest(spec)
  });
}

export function buildWs15ExportManifest({ spec, validation, pages } = {}) {
  if (!validation || !validation.normalized) {
    throw new Error('WS15 export manifest requires a validated v2 spec');
  }
  const layout = validation.normalized.layout ?? 'single-page';
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('WS15 export manifest requires rendered pages');
  }
  const manifestPages = pages.map(page => Object.freeze({
    page: validation.pages.find(entry => entry.path === page.path)?.page ?? page.page,
    routeId: validation.pages.find(entry => entry.path === page.path)?.routeId ?? page.page,
    path: page.path,
    urlPath: validation.pages.find(entry => entry.path === page.path)?.urlPath ?? '/',
    localPath: page.path.startsWith('public/') ? page.path.slice('public/'.length) : page.path,
    sha256: sha256Hex(page.html),
    bytes: utf8ByteLength(page.html)
  }));
  return Object.freeze({
    schema: WS15_EXPORT_MANIFEST_SCHEMA,
    version: WS15_EXPORT_MANIFEST_VERSION,
    specVersion: 2,
    mode: layout,
    specDigest: specDigest(spec),
    provenance: buildWs15Provenance(spec, validation),
    pageCount: manifestPages.length,
    pages: Object.freeze(manifestPages),
    approvalDigest: computeApprovalDigest(pages),
    notice: WS15_EXPORT_NOTICE
  });
}

export function validateWs15ExportManifest(manifest, { spec, pages, contactForm } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!isPlainObject(manifest)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({ code: 'invalid_export_manifest', path: '', message: 'WS15 export manifest must be an object' })])
    });
  }
  const expectedKeys = [
    'schema', 'version', 'specVersion', 'mode', 'specDigest', 'provenance',
    'pageCount', 'pages', 'approvalDigest', 'notice'
  ];
  for (const key of Object.keys(manifest)) {
    if (!expectedKeys.includes(key)) push('unknown_export_field', key, 'Unknown WS15 export manifest field: ' + safeLabel(key));
  }
  for (const key of expectedKeys) {
    if (!Object.hasOwn(manifest, key)) push('missing_export_field', key, 'WS15 export manifest is missing field: ' + key);
  }
  if (manifest.schema !== WS15_EXPORT_MANIFEST_SCHEMA) push('invalid_export_schema', 'schema', 'Invalid WS15 export schema');
  if (manifest.version !== WS15_EXPORT_MANIFEST_VERSION) push('export_version_unsupported', 'version', 'Unsupported WS15 export version');
  if (manifest.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'WS15 export must target spec version 2');
  if (manifest.notice !== WS15_EXPORT_NOTICE) push('export_notice_invalid', 'notice', 'WS15 export manifest must carry the non-approval notice');
  if (typeof manifest.specDigest !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.specDigest)) {
    push('invalid_spec_digest', 'specDigest', 'WS15 export requires a 64-hex specDigest');
  }
  if (typeof manifest.approvalDigest !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.approvalDigest)) {
    push('invalid_approval_digest', 'approvalDigest', 'WS15 export requires a 64-hex approvalDigest');
  }
  if (!Array.isArray(manifest.pages)) {
    push('invalid_pages', 'pages', 'WS15 export pages must be an array');
  } else {
    if (manifest.pageCount !== manifest.pages.length) push('page_count_mismatch', 'pageCount', 'pageCount must equal pages length');
    manifest.pages.forEach((page, index) => {
      const path = 'pages[' + index + ']';
      if (!isPlainObject(page)) {
        push('invalid_export_page', path, 'WS15 export page must be an object');
        return;
      }
      if (typeof page.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(page.sha256)) {
        push('invalid_page_digest', path + '.sha256', 'Page sha256 must be 64 lowercase hex');
      }
      if (!Number.isInteger(page.bytes) || page.bytes < 1) push('invalid_page_bytes', path + '.bytes', 'Page bytes must be positive');
    });
  }
  let adapter = null;
  if (contactForm !== undefined) {
    const checkedAdapter = validateContactFormAttachment(contactForm, { path: 'contactForm' });
    if (checkedAdapter.ok) adapter = checkedAdapter.value;
    else for (const entry of checkedAdapter.errors) push(entry.code, entry.path, entry.message);
  }
  let plannedPages = null;
  if (spec !== undefined) {
    const validation = validateWs15Spec(spec, contactForm !== undefined ? { contactForm } : {});
    if (!validation.ok) {
      push('invalid_spec', 'spec', 'Provided spec is not a valid WS15 v2 spec');
    } else {
      plannedPages = validation.pages;
      if (specDigest(spec) !== manifest.specDigest) push('export_spec_digest_mismatch', 'specDigest', 'Export specDigest does not match spec');
      const expectedProvenance = buildWs15Provenance(spec, validation);
      if (canonicalJson(expectedProvenance) !== canonicalJson(manifest.provenance)) {
        push('stale_provenance', 'provenance', 'WS15 export provenance is stale or substituted for this spec');
      }
      const layout = validation.normalized.layout ?? 'single-page';
      if (manifest.mode !== layout) push('layout_mismatch', 'mode', 'WS15 export mode does not match spec layout');
    }
  }
  if (pages !== undefined) {
    if (!Array.isArray(pages)) {
      push('invalid_pages', 'pages', 'Provided pages must be an array');
    } else if (Array.isArray(manifest.pages)) {
      if (pages.length !== manifest.pages.length) push('export_page_count_mismatch', 'pages', 'Provided pages count does not match manifest');
      if (plannedPages && pages.length !== plannedPages.length) {
        push('route_count_mismatch', 'pages', 'WS15 export must contain exactly the emitted pages');
      }
      pages.forEach((page, index) => {
        const manifestPage = manifest.pages[index];
        if (!manifestPage || !page || page.path !== manifestPage.path) {
          push('export_page_mismatch', 'pages[' + index + ']', 'Provided page path/order does not match manifest');
          return;
        }
        if (typeof page.html !== 'string') {
          push('invalid_page_html', 'pages[' + index + ']', 'Provided page html must be a string');
          return;
        }
        if (sha256Hex(page.html) !== manifestPage.sha256 || utf8ByteLength(page.html) !== manifestPage.bytes) {
          push('stale_page_evidence', 'pages[' + index + ']', 'Page digest/bytes do not match manifest (stale or substituted pages)');
        }
        const path = 'pages[' + index + ']';
        const planned = plannedPages?.[index];
        if (plannedPages && page.path !== planned?.path) {
          push('export_route_mismatch', path + '.path', 'Provided page path/order must match the route plan');
        }
        // Without a spec there is no slot plan, so the page's own form decides.
        const needsForm = plannedPages
          ? pageHasForm({ slots: planned?.modules.map(module => ({ moduleId: module.id })) }, adapter)
          : /<form\b/i.test(page.html);
        const hasForm = needsForm && adapter !== null;
        if (needsForm && !hasForm) {
          push('missing_contact_form_attachment', path, 'A contact form page requires its approved contactForm adapter');
        }
        const htmlCheck = validateRenderedHtml(page.html, {
          contactForm: hasForm ? adapter : false,
          requireCsp: true,
          maxBytes: 32768
        });
        for (const entry of htmlCheck.errors) push(entry.code, path + '.' + (entry.path || 'html'), entry.message);
        const cspMeta = '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(buildCsp(hasForm, adapter)) + '">';
        if (!page.html.includes(cspMeta)) {
          push('export_csp_mismatch', path + '.html', 'Page CSP must equal the policy for its contact form state');
        }
      });
      if (pages.every(page => page && typeof page.path === 'string' && typeof page.html === 'string')) {
        if (computeApprovalDigest(pages) !== manifest.approvalDigest) {
          push('approval_digest_mismatch', 'approvalDigest', 'Approval digest does not match provided pages');
        }
      }
    }
  }
  if (JSON.stringify(manifest).includes('scopeKey')) push('scope_key_leak', 'manifest', 'WS15 manifest must not contain scopeKey');
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function composeWs15Site(input, options = {}) {
  const opts = checkOptions(options, 'composeWs15Site');
  const checked = validateWs15ForComposition(input, { ...opts, requireScope: true });
  if (!checked.ok) {
    const first = checked.errors[0];
    throw new Ws15CompositionError(
      'invalid_site_composition',
      'WS15 site composition validation failed: ' + (first?.message ?? 'invalid input'),
      checked.errors
    );
  }
  const rendererMap = resolveRendererRegistry(opts.renderers);
  const validated = checked.validation;
  const normalized = validated.normalized;
  const scopeKey = opts.scopeKey;
  const contactForm = checked.contactForm;
  const slots = validated.instancePlan;
  if (!slots || !Array.isArray(slots.pages)) {
    throw new Ws15CompositionError('instance_plan_missing', 'WS15 composition requires an instance plan', [
      makeError({ code: 'instance_plan_missing', message: 'WS15 composition requires an instance plan', path: 'spec.modules' })
    ]);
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
    const message = safeErrorMessage(error, 'Appearance resolution failed');
    throw new Ws15CompositionError(code, message, [makeError({ code, message, path: 'spec.preset' })]);
  }
  const rootId = slots.root.instanceId;
  const moduleByIndex = new Map(validated.modules.map(entry => [entry.index, entry]));
  const cssModules = [];
  for (const page of slots.pages) {
    for (const slotInfo of page.slots) {
      const moduleEntry = moduleByIndex.get(slotInfo.moduleIndex);
      cssModules.push({
        instanceId: slotInfo.instanceId,
        moduleId: slotInfo.moduleId,
        props: moduleEntry?.props ?? {}
      });
    }
  }
  let rootCss;
  try {
    rootCss = buildWs15Css({ appearance, rootInstanceId: rootId, modules: cssModules });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'scoped_css_failed';
    const message = safeErrorMessage(error, 'Scoped CSS generation failed');
    throw new Ws15CompositionError(code, message, [makeError({ code, message, path: 'css' })]);
  }
  const recorder = createLocalAssetRecorder();

  const headerDescriptor = WS15_MODULE_REGISTRY.get(slots.header.moduleId);
  const footerDescriptor = WS15_MODULE_REGISTRY.get(slots.footer.moduleId);
  const headerModule = moduleByIndex.get(slots.header.moduleIndex);
  const footerModule = moduleByIndex.get(slots.footer.moduleIndex);
  if (!headerDescriptor || !footerDescriptor || !headerModule || !footerModule) {
    throw new Ws15CompositionError('shell_module_missing', 'WS15 composition requires validated header and footer shell modules', [
      makeError({ code: 'shell_module_missing', message: 'WS15 composition requires validated header and footer shell modules', path: 'spec.modules' })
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
  const renderedPages = [];

  for (const pageSlot of slots.pages) {
    const metadata = buildPageMetadata(normalized, pageSlot.page);
    const destinations = buildPageDestinations(normalized, pageSlot, emittedPages);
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
      contactForm,
      metadata,
      navPages,
      pages: emittedPages,
      destinations,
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

    const headerContext = makeContext({
      moduleId: slots.header.moduleId,
      descriptor: headerDescriptor,
      slotInfo: slots.header,
      moduleEntry: headerModule,
      kind: 'header'
    });
    const headerMarkup = invokeRenderer(rendererMap, headerContext);
    const footerContext = makeContext({
      moduleId: slots.footer.moduleId,
      descriptor: footerDescriptor,
      slotInfo: slots.footer,
      moduleEntry: footerModule,
      kind: 'footer'
    });
    const footerMarkup = invokeRenderer(rendererMap, footerContext);

    const sectionMarkup = [];
    pageSlot.slots.forEach((slotInfo, position) => {
      const moduleEntry = moduleByIndex.get(slotInfo.moduleIndex) ??
        validated.modules.find(entry => entry.id === slotInfo.moduleId && entry.page === pageSlot.page);
      if (!moduleEntry || moduleEntry.id !== slotInfo.moduleId) {
        throw new Ws15CompositionError(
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
      const descriptor = WS15_MODULE_REGISTRY.get(slotInfo.moduleId) ?? getWs15Descriptor(slotInfo.moduleId);
      if (!descriptor) {
        throw new Ws15CompositionError(
          'unknown_module_id',
          'Module is not registered in the WS15 registry: ' + safeLabel(slotInfo.moduleId),
          [makeError({
            code: 'unknown_module_id',
            message: 'Module is not registered in the WS15 registry: ' + safeLabel(slotInfo.moduleId),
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

    const hasHero = pageSlot.slots.some(slot => slot.family === 'hero');
    const pageHeading = hasHero
      ? ''
      : '<div class="lo-section lo-container"><h1 class="lo-heading">' +
        escapeHtml(metadata.heading) + '</h1></div>';
    const mainMarkup = (pageHeading ? [pageHeading] : []).concat(sectionMarkup).join('\n');
    const hasForm = pageHasForm(pageSlot, contactForm);
    const html = composeDocument({
      rootId,
      rootCss,
      metadata,
      header: headerMarkup,
      main: mainMarkup,
      footer: footerMarkup,
      hasForm,
      contactForm
    });
    const htmlCheck = validateRenderedHtml(html, {
      contactForm: hasForm ? contactForm : false,
      requireCsp: true,
      maxBytes: 32768
    });
    if (!htmlCheck.ok) {
      throw new Ws15CompositionError(
        'render_contract_failed',
        'Composed page failed the WS3 HTML safety contract: ' +
          htmlCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
        htmlCheck.errors.map(entry => normalizeError({
          ...entry,
          path: pageSlot.path + '.' + (entry.path || 'html')
        }, 'render_contract_failed'))
      );
    }
    const expectedIds = [
      slots.root.instanceId,
      slots.header.instanceId,
      slots.footer.instanceId,
      ...pageSlot.slots.map(slot => slot.instanceId)
    ];
    const actualIds = htmlCheck.scopeIds;
    const uniqueActual = new Set(actualIds);
    if (uniqueActual.size !== actualIds.length) {
      throw new Ws15CompositionError('duplicate_scope_id', 'Each instance ID must occur on exactly one element', [
        makeError({ code: 'duplicate_scope_id', message: 'Each instance ID must occur on exactly one element', path: pageSlot.path + '.html' })
      ]);
    }
    for (const id of expectedIds) {
      if (!uniqueActual.has(id)) {
        throw new Ws15CompositionError('missing_scope_id', 'Rendered page is missing expected instance ID ' + id, [
          makeError({ code: 'missing_scope_id', message: 'Rendered page is missing expected instance ID ' + id, path: pageSlot.path + '.html' })
        ]);
      }
    }
    for (const id of uniqueActual) {
      if (!expectedIds.includes(id)) {
        throw new Ws15CompositionError('unexpected_scope_id', 'Rendered page contains unexpected instance ID ' + id, [
          makeError({ code: 'unexpected_scope_id', message: 'Rendered page contains unexpected instance ID ' + id, path: pageSlot.path + '.html' })
        ]);
      }
    }
    if (html.includes(scopeKey)) {
      throw new Ws15CompositionError('scope_key_leak', 'Rendered page must not contain the scopeKey', [
        makeError({ code: 'scope_key_leak', message: 'Rendered page must not contain the scopeKey', path: pageSlot.path + '.html' })
      ]);
    }
    renderedPages.push(Object.freeze({ path: pageSlot.path, html }));
  }

  const pages = Object.freeze(renderedPages);
  const provenance = buildWs15Provenance(input, validated);
  const renderResult = Object.freeze({
    schema: WS15_RENDER_RESULT_SCHEMA,
    version: WS15_RENDER_RESULT_VERSION,
    specVersion: 2,
    mode: normalized.layout,
    pages,
    digest: computeApprovalDigest(pages),
    provenance,
    slots
  });
  const renderCheck = validateWs15RenderResult(renderResult, {
    spec: input,
    scopeKey,
    ...(contactForm !== null ? { contactForm } : {})
  });
  if (!renderCheck.ok) {
    throw new Ws15CompositionError(
      'render_contract_failed',
      'Composed pages failed the WS15 render contract: ' +
        renderCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      renderCheck.errors.map(entry => normalizeError(entry, 'render_contract_failed'))
    );
  }

  const linkErrors = [];
  for (let index = 0; index < pages.length; index += 1) {
    linkErrors.push(...linkErrorsForPage(pages[index].html, {
      page: slots.pages[index].page,
      path: pages[index].path
    }, {
      spec: input,
      plan: slots,
      layout: normalized.layout,
      normalized
    }));
  }
  if (linkErrors.length > 0) {
    throw new Ws15CompositionError(
      'link_validation_failed',
      'Composed pages contain invalid internal links: ' + linkErrors[0].code,
      linkErrors.map(entry => normalizeError(entry, 'link_validation_failed'))
    );
  }

  const exportManifest = buildWs15ExportManifest({ spec: input, validation: validated, pages });
  const exportCheck = validateWs15ExportManifest(exportManifest, {
    spec: input,
    pages,
    ...(contactForm !== null ? { contactForm } : {})
  });
  if (!exportCheck.ok) {
    throw new Ws15CompositionError(
      'export_contract_failed',
      'WS15 export manifest failed validation: ' + exportCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      exportCheck.errors.map(entry => normalizeError(entry, 'export_contract_failed'))
    );
  }

  let seo;
  try {
    seo = buildSeo(input, validated, { origin: checked.origin });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'seo_generation_failed';
    const message = safeErrorMessage(error, 'SEO generation failed');
    throw new Ws15CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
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

  return freezeBundle({
    schema: WS15_BUNDLE_SCHEMA,
    version: WS15_BUNDLE_VERSION,
    ok: true,
    mode: normalized.layout,
    preset: normalized.preset,
    colorMode: normalized.colorMode,
    density: normalized.density,
    locale: 'en',
    ws15: Object.freeze({
      variantIds: WS15_MODULE_IDS,
      rendererIds: WS15_MODULE_IDS.filter(id => typeof rendererMap[id] === 'function'),
      contactFormState: contactForm !== null ? 'approved-adapter' : 'unavailable'
    }),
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
      approvalDigest: renderResult.digest,
      specDigest: exportManifest.specDigest
    }),
    notice: 'WS15 static composition output is not an approval or a deployed website.'
  });
}

export function validateWs15RenderResult(result, { spec, scopeKey, contactForm } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!isPlainObject(result)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({ code: 'invalid_render_result', path: '', message: 'WS15 render result must be an object' })])
    });
  }
  const allowedKeys = ['schema', 'version', 'specVersion', 'mode', 'pages', 'digest', 'provenance', 'slots'];
  for (const key of Object.keys(result)) {
    if (!allowedKeys.includes(key)) push('unknown_result_field', key, 'Unknown WS15 render result field: ' + safeLabel(key));
  }
  for (const key of allowedKeys) {
    if (!Object.hasOwn(result, key)) push('missing_result_field', key, 'WS15 render result is missing field: ' + key);
  }
  if (result.schema !== WS15_RENDER_RESULT_SCHEMA) push('invalid_result_schema', 'schema', 'Invalid WS15 render result schema');
  if (result.version !== WS15_RENDER_RESULT_VERSION) push('invalid_result_version', 'version', 'Invalid WS15 render result version');
  if (result.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'WS15 render result must target spec version 2');
  if (!scopeKey || typeof scopeKey !== 'string') {
    push('scope_key_required', 'scopeKey', 'A runtime scopeKey is required to verify WS15 deterministic output');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const validation = validateWs15Spec(spec, {
    scopeKey,
    ...(contactForm !== undefined ? { contactForm } : {})
  });
  if (!validation.ok) {
    for (const entry of validation.errors) errors.push(entry);
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const adapterValue = validation.contactForm ?? null;
  if (result.mode !== validation.normalized.layout) push('layout_mismatch', 'mode', 'WS15 render result mode must match spec layout');
  const expectedProvenance = buildWs15Provenance(spec, validation);
  if (canonicalJson(result.provenance) !== canonicalJson(expectedProvenance)) {
    push('provenance_mismatch', 'provenance', 'WS15 render result provenance must match the spec');
  }
  if (canonicalJson(result.slots) !== canonicalJson(validation.instancePlan)) {
    push('slot_plan_mismatch', 'slots', 'WS15 render result slots must equal the deterministic instance plan');
  }
  if (!Array.isArray(result.pages)) {
    push('invalid_pages', 'pages', 'WS15 render result pages must be an array');
  } else {
    const expectedPages = validation.pages;
    if (result.pages.length !== expectedPages.length) {
      push('route_count_mismatch', 'pages', 'WS15 render result must contain exactly the emitted pages');
    }
    result.pages.forEach((page, index) => {
      const path = 'pages[' + index + ']';
      if (!isPlainObject(page) || typeof page.html !== 'string') {
        push('invalid_page', path, 'WS15 rendered page must be { path, html }');
        return;
      }
      const expectedPath = expectedPages[index]?.path;
      if (page.path !== expectedPath) push('render_page_mismatch', path + '.path', 'WS15 rendered page path/order must match the route plan');
      const hasForm = pageHasForm(validation.instancePlan.pages[index], adapterValue);
      const htmlCheck = validateRenderedHtml(page.html, {
        contactForm: hasForm ? adapterValue : false,
        requireCsp: true,
        maxBytes: 32768
      });
      for (const entry of htmlCheck.errors) {
        push(entry.code, path + '.' + (entry.path || 'html'), entry.message);
      }
      const expectedIds = new Set([
        validation.instancePlan.root.instanceId,
        validation.instancePlan.header.instanceId,
        validation.instancePlan.footer.instanceId,
        ...(validation.instancePlan.pages[index]?.slots.map(slot => slot.instanceId) ?? [])
      ]);
      const actualIds = new Set(htmlCheck.scopeIds);
      if (actualIds.size !== htmlCheck.scopeIds.length) push('duplicate_scope_id', path + '.html', 'Each instance ID must occur exactly once');
      for (const id of expectedIds) {
        if (!actualIds.has(id)) push('missing_scope_id', path + '.html', 'Rendered page is missing expected instance ID ' + id);
      }
      for (const id of actualIds) {
        if (!expectedIds.has(id)) push('unexpected_scope_id', path + '.html', 'Rendered page contains unexpected instance ID ' + id);
      }
      if (page.html.includes(scopeKey)) push('scope_key_leak', path + '.html', 'Rendered page must not contain scopeKey');
    });
    if (result.digest !== computeApprovalDigest(result.pages)) {
      push('approval_digest_mismatch', 'digest', 'WS15 render result digest must match ordered pages');
    }
  }
  if (JSON.stringify(result).includes(scopeKey)) push('scope_key_leak', 'result', 'WS15 render result must not contain scopeKey');
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function formatWs15CompositionErrors(errors) {
  return formatValidationErrors(errors);
}

export function wrapWs15CompositionError(error) {
  if (error instanceof Ws15CompositionError) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : 'composition_failed';
  const message = safeErrorMessage(error, 'WS15 static composition failed');
  return new Ws15CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
}

export { normalizeError as normalizeWs15ModuleError };
