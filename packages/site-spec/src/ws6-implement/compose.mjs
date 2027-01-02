import { stylesheetLink } from '../../../../src/ws3-define/safety.mjs';
import { siteStylesheet } from './local-assets.mjs';
// WS6 deterministic static composition target (M2 hub #313, work thread #332).
//
// Validates a v2 spec through WS5, resolves required/optional module
// dependencies, renders the page shell and all registered modules with WS4
// primitives, builds the WS3 render result and export manifest, and adds
// optional SEO files and a local responsive asset manifest. Pure ESM: renders
// offline from the spec and options without network, filesystem or callbacks.

import {
  CSP_CONTRACT,
  renderCspDirectives,
  scopeSelector,
  sha256Hex,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';
import {
  MODULE_MANIFEST_INDEX,
  RENDER_RESULT_SCHEMA,
  RENDER_RESULT_VERSION,
  buildExportManifest,
  buildRenderPlan,
  computeApprovalDigest,
  escapeHtml,
  scanSecrets,
  TURNSTILE_SCRIPT_TAG,
  utf8ByteLength,
  validateClassTokens,
  validateExportManifest,
  validateRenderResult
} from '../../../../src/ws3-define/index.mjs';
import {
  generateScopedCss,
  renderMedia,
  renderSkipLink,
  resolveAppearance
} from '../../design-system/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  formatValidationErrors,
  makeError,
  safeLabel,
  validateInternalLink,
  validateModuleRegistry,
  validateSiteSpec
} from '../ws5-implement/index.mjs';
import {
  COMPOSITION_SCHEMA,
  COMPOSITION_VERSION,
  COMPOSITION_VALIDATION_SCHEMA,
  COMPOSITION_VALIDATION_VERSION,
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION
} from './contract.mjs';
import {
  buildModuleDependencyPlan
} from './dependencies.mjs';
import {
  createLocalAssetRecorder,
  LOCAL_RESPONSIVE_ASSET_CONTRACT
} from './local-assets.mjs';
import {
  buildPageMetadata,
  buildSeo,
  normalizeCanonicalOrigin,
  PAGE_LABELS
} from './metadata.mjs';
import {
  resolveRendererRegistry
} from './renderers.mjs';

export const COMPOSITION_ERROR_SCHEMA = 'launch-and-own/composition-error';
export const COMPOSITION_ERROR_VERSION = 1;
export const BUNDLE_SCHEMA = 'launch-and-own/static-composition';
export const BUNDLE_VERSION = COMPOSITION_VERSION;

const ALLOWED_OPTIONS = Object.freeze([
  'scopeKey',
  'contactForm',
  'registry',
  'renderers',
  'origin',
  'requireScope'
]);

export class SiteCompositionError extends Error {
  constructor(code, message, errors = []) {
    const normalized = Array.isArray(errors) ? errors : [];
    super(message);
    this.name = 'SiteCompositionError';
    this.code = code;
    this.schema = COMPOSITION_ERROR_SCHEMA;
    this.version = COMPOSITION_ERROR_VERSION;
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
  if (error instanceof Error && typeof error.message === 'string' && error.message.length > 0 && error.message.length <= 240) {
    if (scanSecrets(error.message).length === 0) return error.message;
  }
  return fallback;
}

export function validateForComposition(input, options = {}) {
  const opts = checkOptions(options, 'validateForComposition');
  const collector = createErrorCollector();
  const registry = opts.registry ?? DEFAULT_MODULE_REGISTRY;
  const registryCheck = validateModuleRegistry(registry);
  if (!registryCheck.ok) {
    for (const entry of registryCheck.errors) collector.push(entry, 'invalid_registry');
    return Object.freeze({
      schema: COMPOSITION_VALIDATION_SCHEMA,
      version: COMPOSITION_VALIDATION_VERSION,
      ok: false,
      errors: Object.freeze(collector.errors),
      validation: null,
      dependencies: null,
      origin: null,
      rendererIds: Object.freeze([]),
      scopeKeyProvided: opts.scopeKey !== undefined
    });
  }

  let rendererRegistry = null;
  try {
    rendererRegistry = resolveRendererRegistry(opts.renderers);
  } catch {
    collector.push(makeError({
      code: 'invalid_renderers',
      message: 'Renderers must be a Map or plain object mapping module ids to renderer functions',
      path: 'renderers',
      field: 'renderers'
    }));
  }

  const requireScope = opts.requireScope !== false;
  if (requireScope && opts.scopeKey === undefined) {
    collector.push(makeError({
      code: 'scope_key_required',
      message: 'A runtime scopeKey is required for deterministic static composition',
      path: 'scopeKey',
      field: 'scopeKey',
      hint: 'Pass an opaque scope such as site:<slug>; never a customer name, email or token.'
    }));
  }

  const validationOptions = { registry };
  if (opts.scopeKey !== undefined) validationOptions.scopeKey = opts.scopeKey;
  if (opts.contactForm !== undefined) validationOptions.contactForm = opts.contactForm;
  const validation = validateSiteSpec(input, validationOptions);

  let legacy = false;
  if (!validation.ok) {
    for (const entry of validation.errors) collector.push(entry, 'invalid_site_spec');
  } else if (validation.mode !== 'typed-validated' || validation.specVersion !== 2) {
    legacy = true;
    collector.push(makeError({
      code: 'legacy_spec_not_composable',
      message: 'Legacy v1 specs remain on site/render-site.mjs; WS6 composes explicit version:2 typed specs only',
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

  if (!legacy && rendererRegistry && validation.mode === 'typed-validated') {
    const modules = Array.isArray(validation.modules) ? validation.modules : [];
    for (const entry of modules) {
      if (!Object.hasOwn(MODULE_MANIFEST_INDEX, entry.id)) {
        collector.push(makeError({
          code: 'module_not_in_render_contract',
          message: 'Registered module is not part of the frozen WS3 render manifest: ' + safeLabel(entry.id),
          path: 'spec.modules[' + entry.index + ']',
          field: 'id',
          page: entry.page ?? null,
          moduleIndex: entry.index,
          moduleId: entry.id,
          hint: 'Only modules present in the reviewed WS2/WS3 design manifest can be composed in this slice.'
        }));
      } else if (typeof rendererRegistry[entry.id] !== 'function') {
        collector.push(makeError({
          code: 'unregistered_module_renderer',
          message: 'Registered module has no composition renderer: ' + safeLabel(entry.id),
          path: 'spec.modules[' + entry.index + ']',
          field: 'id',
          page: entry.page ?? null,
          moduleIndex: entry.index,
          moduleId: entry.id,
          hint: 'Use a built-in variant or supply an explicit renderer through options.renderers.'
        }));
      }
    }
  }

  let dependencies = null;
  if (validation.ok && validation.mode === 'typed-validated' && validation.specVersion === 2) {
    const dependencyOptions = { registry };
    if (opts.contactForm !== undefined) dependencyOptions.contactForm = opts.contactForm;
    dependencies = buildModuleDependencyPlan(validation, dependencyOptions);
    for (const entry of dependencies.errors) collector.push(entry, 'missing_module_dependency');
  }

  return Object.freeze({
    schema: COMPOSITION_VALIDATION_SCHEMA,
    version: COMPOSITION_VALIDATION_VERSION,
    ok: collector.errors.length === 0,
    errors: Object.freeze(collector.errors),
    validation,
    dependencies,
    origin,
    rendererIds: rendererRegistry
      ? Object.freeze(Object.keys(rendererRegistry).filter(id => typeof rendererRegistry[id] === 'function'))
      : Object.freeze([]),
    scopeKeyProvided: opts.scopeKey !== undefined
  });
}

function buildRootCss(appearance, rootId) {
  let baseCss;
  try {
    baseCss = generateScopedCss({ appearance, instanceId: rootId });
  } catch (error) {
    throw new SiteCompositionError(
      typeof error?.code === 'string' ? error.code : 'scoped_css_failed',
      safeErrorMessage(error, 'Scoped CSS generation failed'),
      [makeError({
        code: typeof error?.code === 'string' ? error.code : 'scoped_css_failed',
        message: safeErrorMessage(error, 'Scoped CSS generation failed'),
        path: 'css'
      })]
    );
  }
  const scope = scopeSelector(rootId);
  const supplemental = [
    scope + ' .lo-form {\n  display: grid;\n  gap: var(--lo-space-sm);\n  max-width: var(--lo-spacing-prose-measure);\n  margin-top: var(--lo-space-sm);\n}',
    scope + ' .lo-form-field {\n  font-family: var(--lo-type-body-family);\n  font-weight: var(--lo-type-strong-weight);\n  color: var(--lo-text-primary);\n}',
    scope + ' .lo-form input,\n' + scope + ' .lo-form textarea {\n  font-family: var(--lo-type-body-family);\n  font-size: var(--lo-type-body-size);\n  padding: var(--lo-space-xs);\n  border: 1px solid var(--lo-border-strong);\n  border-radius: var(--lo-radius-xs);\n  background: var(--lo-surface-card);\n  color: var(--lo-text-primary);\n}',
    scope + ' .lo-form-note {\n  margin-top: var(--lo-space-xs);\n  color: var(--lo-text-secondary);\n}'
  ].join('\n\n');
  const css = baseCss + '\n' + supplemental + '\n';
  const checked = validateScopedCss(css, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    throw new SiteCompositionError(
      'invalid_scoped_css',
      'Generated scoped CSS failed the WS2 scoped CSS contract: ' + checked.errors.join(', '),
      [makeError({
        code: 'invalid_scoped_css',
        message: 'Generated scoped CSS failed the WS2 scoped CSS contract',
        path: 'css',
        hint: checked.errors.slice(0, 4).join(', ')
      })]
    );
  }
  return css;
}

function buildCsp(hasForm, contactForm) {
  if (!hasForm) return renderCspDirectives({ ...CSP_CONTRACT.baseDirectives, 'style-src': ["'self'"] });
  if (!isPlainObject(contactForm) || typeof contactForm.workerUrl !== 'string') {
    throw new SiteCompositionError('missing_contact_form_attachment', 'Contact form page requires a validated contactForm attachment', [
      makeError({
        code: 'missing_contact_form_attachment',
        message: 'Contact form page requires a validated contactForm attachment',
        path: 'contactForm',
        field: 'contactForm'
      })
    ]);
  }
  const additions = CSP_CONTRACT.contactFormAdditions;
  const directives = {
    'default-src': CSP_CONTRACT.baseDirectives['default-src'],
    'style-src': ["'self'"],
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
    throw new SiteCompositionError('invalid_renderer_result', 'Module renderer must return { tag, classes, html }', [
      makeError({
        code: 'invalid_renderer_result',
        message: 'Module renderer must return { tag, classes, html }',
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
    throw new SiteCompositionError('invalid_renderer_tag', 'Module renderer returned a disallowed element tag', [
      makeError({
        code: 'invalid_renderer_tag',
        message: 'Module renderer returned a disallowed element tag for ' + safeLabel(context.moduleId),
        path: 'spec.modules[' + context.index + ']',
        field: 'renderer',
        page: context.page,
        moduleIndex: context.index,
        moduleId: context.moduleId,
        hint: 'Content renderers may use section or article; shell renderers must use their header/footer tag.'
      })
    ]);
  }
  const classes = Array.isArray(result.classes) ? result.classes : [];
  const checkedClasses = validateClassTokens(classes, { path: 'classes' });
  if (!checkedClasses.ok) {
    throw new SiteCompositionError('invalid_renderer_classes', 'Module renderer returned classes outside the closed lo-* allowlist', [
      makeError({
        code: 'invalid_renderer_classes',
        message: 'Module renderer returned classes outside the closed lo-* allowlist for ' + safeLabel(context.moduleId),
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
    throw new SiteCompositionError('unregistered_module_renderer', 'Registered module has no composition renderer: ' + safeLabel(context.moduleId), [
      makeError({
        code: 'unregistered_module_renderer',
        message: 'Registered module has no composition renderer: ' + safeLabel(context.moduleId),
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
    const message = safeErrorMessage(error, 'Module renderer failed for ' + safeLabel(context.moduleId));
    throw new SiteCompositionError(code, message, [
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

function composeDocument({
  rootId,
  pagePath, stylesheet,
  metadata,
  header,
  main,
  footer,
  hasForm,
  contactForm
}) {
  const csp = buildCsp(hasForm, contactForm);
  const lines = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="description" content="' + escapeHtml(metadata.description) + '">',
    '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(csp) + '">',
    '<title>' + escapeHtml(metadata.title) + '</title>',
    stylesheetLink(pagePath, stylesheet.sha256),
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
  ];
  return lines.join('\n');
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
          message: 'Fragment link targets an anchor id missing from the rendered page: #' + target,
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

export function composeSite(input, options = {}) {
  const opts = checkOptions(options, 'composeSite');
  const checked = validateForComposition(input, { ...opts, requireScope: true });
  if (!checked.ok) {
    const first = checked.errors[0];
    throw new SiteCompositionError(
      'invalid_site_composition',
      'Site composition validation failed: ' + (first?.message ?? 'invalid input'),
      checked.errors
    );
  }
  const registry = opts.registry ?? DEFAULT_MODULE_REGISTRY;
  const rendererMap = resolveRendererRegistry(opts.renderers);
  const validated = checked.validation;
  const normalized = validated.normalized;
  const scopeKey = opts.scopeKey;
  const contactForm = opts.contactForm;

  let renderPlan;
  try {
    renderPlan = buildRenderPlan(input, { scopeKey, contactForm });
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
      ? error.code
      : 'render_plan_failed';
    const message = safeErrorMessage(error, 'WS3 render plan could not be built');
    throw new SiteCompositionError(code, message, [
      makeError({ code, message, path: 'spec' })
    ]);
  }
  const slots = renderPlan.slots;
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
    throw new SiteCompositionError(code, message, [makeError({ code, message, path: 'spec.preset' })]);
  }
  const rootId = slots.root.instanceId;
  const stylesheet = siteStylesheet(buildRootCss(appearance, rootId));
  const recorder = createLocalAssetRecorder();

  const headerDescriptor = registry.get(slots.header.moduleId);
  const footerDescriptor = registry.get(slots.footer.moduleId);
  const headerModule = validated.modules.find(entry =>
    entry.id === slots.header.moduleId && entry.kind === 'shell'
  );
  const footerModule = validated.modules.find(entry =>
    entry.id === slots.footer.moduleId && entry.kind === 'shell'
  );
  if (!headerDescriptor || !footerDescriptor || !headerModule || !footerModule) {
    throw new SiteCompositionError('shell_module_missing', 'Composition requires validated header and footer shell modules', [
      makeError({
        code: 'shell_module_missing',
        message: 'Composition requires validated header and footer shell modules',
        path: 'spec.modules'
      })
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
    const validatedPage = validated.pages.find(page => page.page === pageSlot.page);
    if (!validatedPage) {
      throw new SiteCompositionError('page_validation_missing', 'Validated page summary is missing for ' + safeLabel(pageSlot.page), [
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
    const destinations = buildPageDestinations(normalized, pageSlot, emittedPages);

    const makeContext = ({ moduleId, descriptor, slotInfo, moduleEntry, kind }) => {
      const variant = descriptor.variant;
      return Object.freeze({
        spec: normalized,
        normalized,
        props: moduleEntry.props,
        moduleId,
        family: descriptor.family,
        variant,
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
        contactForm: contactForm ?? null,
        metadata,
        navPages,
        pages: Object.freeze(emittedPages.map(entry => Object.freeze({ ...entry }))),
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
    };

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
      const moduleEntry = validatedPage.modules[position];
      if (!moduleEntry || moduleEntry.id !== slotInfo.moduleId) {
        throw new SiteCompositionError('module_props_mismatch', 'Validated module props do not match the slot plan for ' + safeLabel(slotInfo.moduleId), [
          makeError({
            code: 'module_props_mismatch',
            message: 'Validated module props do not match the slot plan for ' + safeLabel(slotInfo.moduleId),
            path: 'spec.modules[' + (moduleEntry?.index ?? '') + ']',
            field: 'id',
            page: pageSlot.page,
            moduleIndex: Number.isInteger(moduleEntry?.index) ? moduleEntry.index : null,
            moduleId: slotInfo.moduleId
          })
        ]);
      }
      const descriptor = registry.get(slotInfo.moduleId);
      if (!descriptor) {
        throw new SiteCompositionError('unknown_module_id', 'Module is not registered: ' + safeLabel(slotInfo.moduleId), [
          makeError({
            code: 'unknown_module_id',
            message: 'Module is not registered: ' + safeLabel(slotInfo.moduleId),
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
    const hasForm = pageSlot.slots.some(slot => slot.moduleId === 'contact.form');
    const html = composeDocument({
      rootId,
      pagePath: pageSlot.path, stylesheet,
      metadata,
      header: headerMarkup,
      main: mainMarkup,
      footer: footerMarkup,
      hasForm,
      contactForm
    });
    renderedPages.push(Object.freeze({ path: pageSlot.path, html }));
  }

  const pages = Object.freeze(renderedPages);
  const renderResult = Object.freeze({
    schema: RENDER_RESULT_SCHEMA,
    version: RENDER_RESULT_VERSION,
    specVersion: 2,
    mode: renderPlan.mode,
    pages,
    stylesheet,
    digest: computeApprovalDigest(pages),
    provenance: renderPlan.provenance,
    slots: renderPlan.slots
  });

  const renderCheck = validateRenderResult(renderResult, { spec: input, scopeKey, contactForm });
  if (!renderCheck.ok) {
    throw new SiteCompositionError(
      'render_contract_failed',
      'Composed pages failed the WS3 render contract: ' +
        renderCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      renderCheck.errors.map(entry => normalizeError(entry, 'render_contract_failed'))
    );
  }

  const linkErrors = [];
  for (let index = 0; index < pages.length; index += 1) {
    const pageInfo = {
      page: slots.pages[index].page,
      path: pages[index].path
    };
    linkErrors.push(...linkErrorsForPage(pages[index].html, pageInfo, {
      spec: input,
      plan: slots,
      layout: renderPlan.mode,
      normalized
    }));
  }
  if (linkErrors.length > 0) {
    throw new SiteCompositionError(
      'link_validation_failed',
      'Composed pages contain invalid internal links: ' + linkErrors[0].code,
      linkErrors.map(entry => normalizeError(entry, 'link_validation_failed'))
    );
  }

  let exportManifest;
  try {
    exportManifest = buildExportManifest({ spec: input, pages });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'export_manifest_failed';
    const message = safeErrorMessage(error, 'WS3 export manifest could not be built');
    throw new SiteCompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
  }
  const exportCheck = validateExportManifest(exportManifest, { spec: input, pages });
  if (!exportCheck.ok) {
    throw new SiteCompositionError(
      'export_contract_failed',
      'Composed export manifest failed the WS3 export contract: ' +
        exportCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      exportCheck.errors.map(entry => normalizeError(entry, 'export_contract_failed'))
    );
  }

  let seo;
  try {
    seo = buildSeo(input, validated, { origin: checked.origin });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'seo_generation_failed';
    const message = safeErrorMessage(error, 'SEO generation failed');
    throw new SiteCompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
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
  const files = Object.freeze([...pageFiles, stylesheet, ...seoFiles]);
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
    schema: BUNDLE_SCHEMA,
    version: BUNDLE_VERSION,
    ok: true,
    mode: renderPlan.mode,
    preset: normalized.preset,
    colorMode: normalized.colorMode,
    density: normalized.density,
    locale: 'en',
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
    notice: 'Static composition output is not an approval or a deployed website.'
  });
}

export const composeStaticSite = composeSite;
export const validateComposition = validateForComposition;

export function formatCompositionErrors(errors) {
  return formatValidationErrors(errors);
}

export function wrapCompositionError(error) {
  if (error instanceof SiteCompositionError) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : 'composition_failed';
  const message = safeErrorMessage(error, 'Static composition failed');
  return new SiteCompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
}

export function utf8Bytes(value) {
  return utf8ByteLength(value);
}

export function digestText(value) {
  return sha256Hex(value);
}
