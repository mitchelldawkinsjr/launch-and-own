import { hasValidStylesheetBytes, stylesheetLink } from '../../../../src/ws3-define/safety.mjs';
import { siteStylesheet } from '../ws6-implement/local-assets.mjs';
// WS19 deterministic multi-page / single-page composition (M4 hub #313).
//
// Composes the WS19 owned site document through the validated WS17 module
// renderers, generated routes, breadcrumbs, anchors, SEO/sitemap and exact
// preview. Reuses WS2/WS3/WS4/WS5/WS6/WS17 primitives and safety checks; any
// extended WS19 route href is validated against the emitted route plan and
// mapped to '/' for the frozen WS3 HTML allowlist pass so every remaining
// HTML/CSS/CSP rule still runs through validateRenderedHtml/validateScopedCss.
// Pure ESM: no Node built-ins, filesystem, network, provider calls or callbacks.

import {
  CSP_CONTRACT,
  canonicalJson,
  deriveInstanceId,
  isValidScopeKey,
  isValidSlot,
  renderCspDirectives,
  sha256Hex,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';
import {
  TURNSTILE_SCRIPT_TAG,
  computeApprovalDigest,
  escapeHtml,
  utf8ByteLength,
  validateClassTokens,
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
  safeLabel
} from '../ws5-implement/index.mjs';
import {
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION,
  LOCAL_RESPONSIVE_ASSET_CONTRACT,
  createLocalAssetRecorder,
  normalizeCanonicalOrigin
} from '../ws6-implement/index.mjs';
import {
  WS17_LIBRARY_BY_ID,
  getWs17Descriptor,
  getWs17Renderer,
  getWs17StyleContribution
} from '../ws17-registry/index.mjs';
import { buildWs12SupplementalCss } from '../ws12-shell/index.mjs';
import { buildWs13SupplementalCss } from '../ws13-service/index.mjs';
import { buildWs15SupplementalCss } from '../ws15-conversion/index.mjs';
import { buildWs16StyleCss } from '../ws16-people/index.mjs';
import {
  WS19_COLLECTION_DETAIL_MODULE,
  WS19_COLLECTION_INDEX_MODULE,
  WS19_COMPOSITION_SCHEMA,
  WS19_COMPOSITION_VALIDATION_SCHEMA,
  WS19_COMPOSITION_VALIDATION_VERSION,
  WS19_COMPOSITION_VERSION,
  WS19_DETAIL_PAGE_TYPES,
  WS19_ERROR_SCHEMA,
  WS19_ERROR_VERSION,
  WS19_EXPORT_MANIFEST_SCHEMA,
  WS19_EXPORT_MANIFEST_VERSION,
  WS19_EXPORT_NOTICE,
  WS19_NAV_PAGE_TYPES,
  WS19_PAGE_LABELS,
  WS19_PREVIEW_NOTICE,
  WS19_PREVIEW_SCHEMA,
  WS19_PREVIEW_VERSION,
  WS19_PROVENANCE_SCHEMA,
  WS19_PROVENANCE_VERSION,
  WS19_RENDER_RESULT_SCHEMA,
  WS19_RENDER_RESULT_VERSION
} from './contract.mjs';
import {
  buildBreadcrumbs,
  buildWs19RoutePlan,
  routeForCollectionEntry,
  routeForPageType,
  validateWs19Link
} from './routes.mjs';
import {
  buildWs19PageMetadata,
  buildWs19Seo
} from './seo.mjs';
import {
  renderWs19Breadcrumbs,
  renderWs19CollectionDetail,
  renderWs19CollectionIndex,
  renderWs19Footer,
  renderWs19Header,
  renderWs19PageHeading
} from './renderers.mjs';
import {
  validateWs19Spec,
  ws19SpecDigest
} from './validation.mjs';

export const WS19_COMPOSITION_ERROR_SCHEMA = WS19_ERROR_SCHEMA;
export const WS19_COMPOSITION_ERROR_VERSION = WS19_ERROR_VERSION;
export const WS19_BUNDLE_SCHEMA = WS19_COMPOSITION_SCHEMA;
export const WS19_BUNDLE_VERSION = WS19_COMPOSITION_VERSION;

const ALLOWED_OPTIONS = Object.freeze(['scopeKey', 'contactForm', 'origin', 'requireScope']);
const MAX_PAGE_HTML_BYTES = 32768;

export class Ws19CompositionError extends Error {
  constructor(code, message, errors = []) {
    const normalized = Array.isArray(errors) ? errors : [];
    super(message);
    this.name = 'Ws19CompositionError';
    this.code = code;
    this.schema = WS19_COMPOSITION_ERROR_SCHEMA;
    this.version = WS19_COMPOSITION_ERROR_VERSION;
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

function normalizeError(entry, fallbackCode = 'ws19_composition_error') {
  if (!entry || typeof entry !== 'object') {
    return makeError({ code: fallbackCode, message: 'WS19 composition error', path: '' });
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

function errorKey(entry) {
  return [
    entry.code,
    entry.path ?? '',
    entry.field ?? '',
    entry.page ?? '',
    entry.moduleIndex ?? '',
    entry.moduleId ?? ''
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

export function validateWs19ForComposition(input, options = {}) {
  const opts = checkOptions(options, 'validateWs19ForComposition');
  const collector = createErrorCollector();
  const requireScope = opts.requireScope !== false;
  if (requireScope && opts.scopeKey === undefined) {
    collector.push(makeError({
      code: 'scope_key_required',
      message: 'A runtime scopeKey is required for deterministic WS19 static composition',
      path: 'scopeKey',
      field: 'scopeKey',
      hint: 'Pass an opaque scope such as site:<slug>; never a customer name, email or token.'
    }), 'scope_key_required');
  }
  if (opts.scopeKey !== undefined && !isValidScopeKey(opts.scopeKey)) {
    collector.push(makeError({
      code: 'invalid_scope_key',
      message: 'scopeKey must be an opaque lowercase identifier (a-z, 0-9, :, _, -), 3-80 characters, with no @, whitespace, email or secret-like value',
      path: 'scopeKey',
      field: 'scopeKey'
    }), 'invalid_scope_key');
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
  const validation = validateWs19Spec(input, {
    ...(opts.contactForm !== undefined ? { contactForm: opts.contactForm } : {})
  });
  if (!validation.ok) {
    for (const entry of validation.errors) collector.push(entry, 'invalid_site_spec');
  }
  return Object.freeze({
    schema: WS19_COMPOSITION_VALIDATION_SCHEMA,
    version: WS19_COMPOSITION_VALIDATION_VERSION,
    ok: collector.errors.length === 0,
    errors: Object.freeze(collector.errors),
    validation,
    origin,
    scopeKeyProvided: opts.scopeKey !== undefined
  });
}

export const validateWs19Composition = validateWs19ForComposition;

function moduleContextPage(pageType) {
  if (pageType === 'home' || pageType === 'blog' ||
    pageType === 'service-detail' || pageType === 'article-detail') {
    return 'index';
  }
  return pageType;
}

function shellNeedsWs12Css(shell) {
  return shell.header.module === 'navigation.centered' ||
    shell.header.module === 'navigation.overlay' ||
    shell.footer.module === 'footer.multi-column';
}

function buildPageCss({ appearance, rootId, model, sections }) {
  const pieces = [generateScopedCss({ appearance, instanceId: rootId })];
  const ws12Needed = shellNeedsWs12Css(model.shell) ||
    sections.some(section => WS17_LIBRARY_BY_ID[section.module] === 'ws12-shell');
  if (ws12Needed) pieces.push(buildWs12SupplementalCss({ instanceId: rootId }));
  const ws13VariantIds = [...new Set(sections
    .filter(section => WS17_LIBRARY_BY_ID[section.module] === 'ws13-service')
    .map(section => section.module))];
  if (ws13VariantIds.length > 0) {
    pieces.push(buildWs13SupplementalCss({ instanceId: rootId, variantIds: ws13VariantIds }));
  }
  const ws15Modules = sections
    .filter(section => WS17_LIBRARY_BY_ID[section.module] === 'ws15-conversion')
    .map(section => ({ moduleId: section.module, instanceId: section.instanceId, props: section.props }));
  if (ws15Modules.length > 0) {
    pieces.push(buildWs15SupplementalCss({ rootInstanceId: rootId, modules: ws15Modules }));
  }
  const ws16Modules = sections
    .filter(section => WS17_LIBRARY_BY_ID[section.module] === 'ws16-people')
    .map(section => ({ moduleId: section.module, instanceId: section.instanceId }));
  if (ws16Modules.length > 0) {
    pieces.push(buildWs16StyleCss({ rootId, modules: ws16Modules }));
  }
  const css = pieces.filter(Boolean).join('\n') + '\n';
  const checked = validateScopedCss(css, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    throw new Ws19CompositionError(
      'invalid_scoped_css',
      'Generated WS19 scoped CSS failed the WS2 scoped CSS contract: ' + checked.errors.slice(0, 4).join(', '),
      [makeError({
        code: 'invalid_scoped_css',
        message: 'Generated WS19 scoped CSS failed the WS2 scoped CSS contract',
        path: 'css',
        hint: checked.errors.slice(0, 4).join(', ')
      })]
    );
  }
  for (const section of sections) {
    if (section.kind !== 'content') continue;
    const contribution = getWs17StyleContribution(section.module);
    for (const marker of contribution?.markers ?? []) {
      if (!css.includes(marker)) {
        throw new Ws19CompositionError(
          'missing_style_marker',
          'Generated WS19 scoped CSS is missing style marker ' + marker + ' for ' + section.module,
          [makeError({
            code: 'missing_style_marker',
            message: 'Generated WS19 scoped CSS is missing a required style marker',
            path: 'css',
            page: section.pageId ?? null,
            moduleId: section.module
          })]
        );
      }
    }
  }
  return css;
}

function buildCsp(hasForm, contactForm) {
  if (!hasForm) return renderCspDirectives({ ...CSP_CONTRACT.baseDirectives, 'style-src': ["'self'"] });
  if (!isPlainObject(contactForm) || typeof contactForm.workerUrl !== 'string') {
    throw new Ws19CompositionError(
      'missing_contact_form_attachment',
      'Contact form page requires a validated contactForm attachment',
      [makeError({
        code: 'missing_contact_form_attachment',
        message: 'Contact form page requires a validated contactForm attachment',
        path: 'contactForm',
        field: 'contactForm'
      })]
    );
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

function wrapSection(result, kind, instanceId, context) {
  if (!isPlainObject(result) || typeof result.html !== 'string') {
    throw new Ws19CompositionError('invalid_renderer_result', 'Section renderer must return { tag, classes, html }', [
      makeError({
        code: 'invalid_renderer_result',
        message: 'Section renderer must return { tag, classes, html }',
        path: context.path,
        page: context.page,
        moduleIndex: context.moduleIndex,
        moduleId: context.moduleId
      })
    ]);
  }
  const expectedTags = kind === 'detail' ? ['article'] : ['section', 'article'];
  if (typeof result.tag !== 'string' || !expectedTags.includes(result.tag)) {
    throw new Ws19CompositionError('invalid_renderer_tag', 'Section renderer returned a disallowed element tag', [
      makeError({
        code: 'invalid_renderer_tag',
        message: 'Section renderer returned a disallowed element tag for ' + safeLabel(context.moduleId),
        path: context.path,
        page: context.page,
        moduleIndex: context.moduleIndex,
        moduleId: context.moduleId
      })
    ]);
  }
  const classes = Array.isArray(result.classes) ? result.classes : [];
  const checked = validateClassTokens(classes, { path: 'classes' });
  if (!checked.ok) {
    throw new Ws19CompositionError('invalid_renderer_classes', 'Section renderer returned classes outside the closed lo-* allowlist', [
      makeError({
        code: 'invalid_renderer_classes',
        message: 'Section renderer returned classes outside the closed lo-* allowlist for ' + safeLabel(context.moduleId),
        path: context.path,
        page: context.page,
        moduleIndex: context.moduleIndex,
        moduleId: context.moduleId
      })
    ]);
  }
  const classAttr = checked.classes.length > 0
    ? ' class="' + escapeHtml(checked.classes.join(' ')) + '"'
    : '';
  return '<' + result.tag + ' id="' + escapeHtml(instanceId) + '"' + classAttr +
    ' data-lo-scope="' + escapeHtml(instanceId) + '">' + result.html + '</' + result.tag + '>';
}

function wrapShell(result, expectedTag, instanceId, context) {
  if (!isPlainObject(result) || typeof result.html !== 'string' || result.tag !== expectedTag) {
    throw new Ws19CompositionError('invalid_shell_result', 'Shell renderer must return the expected landmark tag', [
      makeError({
        code: 'invalid_shell_result',
        message: 'Shell renderer must return the expected landmark tag',
        path: context.path,
        page: context.page
      })
    ]);
  }
  const classes = Array.isArray(result.classes) ? result.classes : [];
  const checked = validateClassTokens(classes, { path: 'classes' });
  if (!checked.ok) {
    throw new Ws19CompositionError('invalid_shell_classes', 'Shell renderer returned classes outside the closed lo-* allowlist', [
      makeError({
        code: 'invalid_shell_classes',
        message: 'Shell renderer returned classes outside the closed lo-* allowlist',
        path: context.path,
        page: context.page
      })
    ]);
  }
  const classAttr = checked.classes.length > 0
    ? ' class="' + escapeHtml(checked.classes.join(' ')) + '"'
    : '';
  return '<' + result.tag + classAttr + ' data-lo-scope="' + escapeHtml(instanceId) + '">' +
    result.html + '</' + result.tag + '>';
}

function composeDocument({
  rootId,
  pagePath, stylesheet,
  metadata,
  headerMarkup,
  mainMarkup,
  footerMarkup,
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
    headerMarkup,
    '<main id="main" class="lo-main">',
    mainMarkup,
    '</main>',
    footerMarkup,
    '</div>',
    ...(hasForm ? [TURNSTILE_SCRIPT_TAG] : []),
    '</body>',
    '</html>',
    ''
  ];
  return lines.join('\n');
}

function mapRouteHrefsForSafety(html) {
  return html.replace(/(<a\b[^>]*\bhref=")([^"]*)(")/g, (match, before, href, after) => {
    if (href.startsWith('/') && !href.startsWith('//')) return before + '/' + after;
    return match;
  });
}

function linkErrorsForPage(html, { plan, route, contactEmail }) {
  const errors = [];
  const matches = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)];
  matches.forEach((match, index) => {
    const href = match[1];
    const context = {
      page: route.pageId,
      path: route.filePath + '.links[' + index + '].href',
      field: 'href'
    };
    if (href.startsWith('mailto:')) {
      if (!contactEmail || href !== 'mailto:' + contactEmail) {
        errors.push(makeError({
          code: 'contact_email_mismatch',
          message: 'Generated mailto links must match the validated contactEmail exactly',
          path: context.path,
          field: 'href',
          page: route.pageId
        }));
        return;
      }
    }
    const checked = validateWs19Link(href, {
      plan,
      pageHtml: html,
      allowMailto: href.startsWith('mailto:'),
      context
    });
    for (const entry of checked.errors) errors.push(entry);
  });
  return errors;
}

function expandRoutes({ model, routePlan, scopeKey }) {
  const metadataByRouteId = new Map();
  for (const route of routePlan.routes) {
    metadataByRouteId.set(route.pageId, buildWs19PageMetadata(model, route));
  }
  const labelsByPageId = {};
  for (const route of routePlan.routes) {
    labelsByPageId[route.pageId] = route.pageType === 'home'
      ? 'Home'
      : metadataByRouteId.get(route.pageId).heading;
  }
  const expanded = [];
  const seenSlots = new Set();
  const seenIds = new Set();
  for (const route of routePlan.routes) {
    const metadata = metadataByRouteId.get(route.pageId);
    const breadcrumbs = buildBreadcrumbs({
      route,
      routes: routePlan.routes,
      labelsByPageId
    });
    const template = model.pages[route.pageType]?.sections ?? [];
    const rawSections = [];
    if (route.collection) {
      const entry = (model.collections[route.collection] ?? []).find(item => item.slug === route.slug);
      if (!entry) {
        throw new Ws19CompositionError('missing_collection_entry', 'No collection entry exists for route ' + route.urlPath, [
          makeError({
            code: 'missing_collection_entry',
            message: 'No collection entry exists for generated route',
            path: route.filePath,
            page: route.pageId
          })
        ]);
      }
      rawSections.push({
        key: 'collection-detail',
        module: WS19_COLLECTION_DETAIL_MODULE,
        family: 'collection-detail',
        variant: 'detail',
        kind: 'detail',
        index: -1,
        editable: false,
        props: { collection: route.collection, entry }
      });
    }
    template.forEach(section => {
      rawSections.push({ ...section, editable: true });
    });
    const sections = rawSections.map((section, position) => {
      const slot = route.slotPrefix + ':' + String(position + 1).padStart(2, '0');
      if (!isValidSlot(slot)) {
        throw new Ws19CompositionError('invalid_content_slot', 'Generated content slot is invalid: ' + slot, [
          makeError({
            code: 'invalid_content_slot',
            message: 'Generated content slot is invalid',
            path: route.filePath,
            page: route.pageId,
            moduleId: section.module
          })
        ]);
      }
      if (seenSlots.has(slot)) {
        throw new Ws19CompositionError('duplicate_slot', 'Generated content slot is duplicated: ' + slot, [
          makeError({
            code: 'duplicate_slot',
            message: 'Generated content slot is duplicated',
            path: route.filePath,
            page: route.pageId
          })
        ]);
      }
      seenSlots.add(slot);
      const instanceId = deriveInstanceId({ scopeKey, slot, moduleId: section.module });
      if (seenIds.has(instanceId)) {
        throw new Ws19CompositionError('duplicate_instance_id', 'Derived instance id collision at slot ' + slot, [
          makeError({
            code: 'duplicate_instance_id',
            message: 'Derived instance id collision',
            path: route.filePath,
            page: route.pageId,
            moduleId: section.module
          })
        ]);
      }
      seenIds.add(instanceId);
      return Object.freeze({
        ...section,
        slot,
        instanceId,
        position: position + 1,
        anchorHref: '#' + instanceId
      });
    });
    const anchors = sections.map(section => Object.freeze({
      key: section.key,
      moduleId: section.module,
      family: section.family,
      slot: section.slot,
      instanceId: section.instanceId,
      href: '#' + section.instanceId,
      editable: section.editable,
      position: section.position
    }));
    expanded.push(Object.freeze({
      ...route,
      metadata,
      breadcrumbs,
      sections: Object.freeze(sections),
      anchors: Object.freeze(anchors)
    }));
  }
  return Object.freeze({
    expanded: Object.freeze(expanded),
    metadataByRouteId,
    labelsByPageId: Object.freeze(labelsByPageId)
  });
}

function buildNavPages(model, routePlan) {
  if (model.site.layout === 'multi-page') {
    const pages = [];
    for (const pageType of WS19_NAV_PAGE_TYPES) {
      const route = routeForPageType(routePlan, pageType);
      if (!route) continue;
      pages.push(Object.freeze({
        pageId: route.pageId,
        pageType: route.pageType,
        label: WS19_PAGE_LABELS[pageType],
        href: route.urlPath
      }));
    }
    return Object.freeze(pages);
  }
  const home = routeForPageType(routePlan, 'home');
  return Object.freeze([Object.freeze({
    pageId: home.pageId,
    pageType: 'home',
    label: WS19_PAGE_LABELS.home,
    href: home.urlPath
  })]);
}

function buildSectionAnchors(route) {
  const anchors = {};
  for (const key of ['about', 'services', 'blog', 'contact']) {
    const collection = key === 'blog' ? 'articles' : key;
    const found = route.sections.find(section => section.family === key ||
      (section.family === 'collection' && section.props.collection === collection));
    if (found) anchors[key] = '#' + found.instanceId;
  }
  return Object.freeze(anchors);
}

function buildDestinations({ model, routePlan, route }) {
  const multi = model.site.layout === 'multi-page';
  const email = model.site.contactEmail;
  const emailHref = email ? 'mailto:' + email : null;
  const contactRoute = multi ? routeForPageType(routePlan, 'contact') : null;
  const servicesRoute = multi ? routeForPageType(routePlan, 'services') : null;
  const blogRoute = multi ? routeForPageType(routePlan, 'blog') : null;
  const contactSection = route.sections.find(section => section.family === 'contact');
  const contactAnchorHref = contactSection ? '#' + contactSection.instanceId : null;
  const contactActionHref = contactRoute?.urlPath ?? emailHref ?? contactAnchorHref ?? null;
  return Object.freeze({
    homeHref: '/',
    emailHref,
    contactPageHref: contactRoute?.urlPath ?? null,
    servicesPageHref: servicesRoute?.urlPath ?? null,
    articlesPageHref: blogRoute?.urlPath ?? null,
    contactAnchorHref,
    contactActionHref,
    pageHrefs: Object.freeze(Object.fromEntries(
      routePlan.routes
        .filter(entry => !entry.collection)
        .map(entry => [entry.pageType, entry.urlPath])
    ))
  });
}

function renderPage({
  model,
  routePlan,
  route,
  knowledge,
  routeExpanded,
  appearance,
  rootId,
  headerId,
  footerId,
  contactForm,
  recorder,
  stylesheet,
  scopeKey
}) {
  const { expanded, labelsByPageId } = knowledge;
  const layout = model.site.layout;
  const previewPages = expanded.map(entry => Object.freeze({
    page: moduleContextPage(entry.pageType),
    pageId: entry.pageId,
    pageType: entry.pageType,
    path: entry.filePath,
    urlPath: entry.urlPath
  }));
  const navPages = routeExpanded.navPages;
  const sectionAnchors = buildSectionAnchors(route);
  const destinations = buildDestinations({ model, routePlan, route });
  const hasHero = route.sections.some(section => section.family === 'hero');
  const firstBannerIndex = route.sections.findIndex(section => section.module === 'page-introduction.breadcrumb-banner');
  const isDetail = WS19_DETAIL_PAGE_TYPES.includes(route.pageType);
  const injectsHeading = !isDetail && !hasHero && firstBannerIndex === -1;
  const moduleNavPages = Object.freeze([
    ...navPages.map(entry => Object.freeze({
      page: moduleContextPage(entry.pageType),
      label: entry.label,
      href: entry.href
    }))
  ]);
  const headerResult = renderWs19Header({
    moduleId: model.shell.header.module,
    props: model.shell.header.props,
    site: model.site,
    route,
    navPages,
    sectionAnchors,
    layout
  });
  const footerResult = renderWs19Footer({
    moduleId: model.shell.footer.module,
    props: model.shell.footer.props,
    site: model.site,
    route,
    navPages,
    sectionAnchors,
    layout
  });
  const headerMarkup = wrapShell(headerResult, 'header', headerId, {
    path: route.filePath + '.header',
    page: route.pageId
  });
  const footerMarkup = wrapShell(footerResult, 'footer', footerId, {
    path: route.filePath + '.footer',
    page: route.pageId
  });

  const normalizedForModules = Object.freeze({
    ...model.site,
    services: Object.freeze(model.collections.services.map(entry => entry.name)),
    articles: Object.freeze(model.collections.articles.map(entry => entry.title))
  });
  const sectionMarkup = [];
  for (const section of route.sections) {
    let result;
    const context = {
      path: route.filePath + '.sections[' + (section.position - 1) + ']',
      page: route.pageId,
      moduleIndex: section.index >= 0 ? section.index : 0,
      moduleId: section.module
    };
    if (section.kind === 'detail') {
      result = renderWs19CollectionDetail({
        route,
        collection: section.props.collection,
        entry: section.props.entry
      });
    } else if (section.module === WS19_COLLECTION_INDEX_MODULE) {
      const collection = section.props.collection === 'articles' ? 'articles' : 'services';
      const entries = collection === 'articles' ? model.collections.articles : model.collections.services;
      const collectionRoutes = {};
      if (layout === 'multi-page') {
        for (const entry of entries) {
          const target = routeForCollectionEntry(routePlan, collection, entry.slug);
          if (target) collectionRoutes[entry.slug] = target.urlPath;
        }
      }
      result = renderWs19CollectionIndex({
        props: section.props,
        entries,
        collectionRoutes: layout === 'multi-page' ? collectionRoutes : null
      });
    } else {
      const descriptor = getWs17Descriptor(section.module);
      const renderer = getWs17Renderer(section.module);
      if (!descriptor || typeof renderer !== 'function') {
        throw new Ws19CompositionError('unregistered_module_renderer', 'No live WS17 renderer is available for ' + safeLabel(section.module), [
          makeError({
            code: 'unregistered_module_renderer',
            message: 'No live WS17 renderer is available for ' + safeLabel(section.module),
            path: context.path,
            page: context.page,
            moduleIndex: context.moduleIndex,
            moduleId: section.module
          })
        ]);
      }
      const ownsH1 = section.module === 'page-introduction.breadcrumb-banner' &&
        !hasHero && !isDetail && section.position - 1 === firstBannerIndex;
      // A banner only knows home and the current page; detail routes need the generated trail.
      const hideTrail = section.module === 'page-introduction.breadcrumb-banner' &&
        (isDetail || section.position - 1 !== firstBannerIndex);
      const moduleContext = Object.freeze({
        spec: normalizedForModules,
        normalized: normalizedForModules,
        props: section.props,
        moduleId: section.module,
        family: section.family,
        variant: section.variant,
        kind: 'content',
        page: moduleContextPage(route.pageType),
        routePageId: route.pageId,
        routePageType: route.pageType,
        slot: section.slot,
        instanceId: section.instanceId,
        index: section.position - 1,
        key: section.key,
        layout,
        preset: model.site.preset,
        colorMode: model.site.colorMode,
        density: model.site.density,
        appearance,
        contactForm: contactForm ?? null,
        metadata: route.metadata,
        navPages: hideTrail ? [] : moduleNavPages,
        pages: hideTrail ? [] : previewPages,
        destinations,
        sectionAnchors,
        hasHero,
        ownsH1,
        escapeHtml,
        media(mediaOptions = {}) {
          const html = renderMedia(mediaOptions);
          recorder.record({
            page: route.pageId,
            slot: section.slot,
            instanceId: section.instanceId,
            alt: mediaOptions.alt,
            label: mediaOptions.label ?? null,
            caption: mediaOptions.caption ?? null
          });
          return html;
        }
      });
      try {
        result = renderer(moduleContext);
      } catch (error) {
        const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
          ? error.code
          : 'module_render_failed';
        const message = safeErrorMessage(error, 'WS17 renderer failed for ' + safeLabel(section.module));
        throw new Ws19CompositionError(code, message, [
          makeError({
            code,
            message,
            path: context.path,
            page: context.page,
            moduleIndex: context.moduleIndex,
            moduleId: section.module
          })
        ]);
      }
    }
    sectionMarkup.push(wrapSection(result, section.kind, section.instanceId, context));
  }

  const bannerHasTrail = !isDetail && firstBannerIndex !== -1;
  const breadcrumbMarkup = bannerHasTrail ? '' : renderWs19Breadcrumbs(route.breadcrumbs);
  const headingMarkup = injectsHeading ? renderWs19PageHeading(route.metadata.heading) : '';
  const mainMarkup = [breadcrumbMarkup, headingMarkup, ...sectionMarkup]
    .filter(part => typeof part === 'string' && part.length > 0)
    .join('\n');
  const hasForm = route.sections.some(section => section.module === 'contact.split-form') &&
    isPlainObject(contactForm) && typeof contactForm.workerUrl === 'string';
  const html = composeDocument({
    rootId,
    pagePath: route.filePath, stylesheet,
    metadata: route.metadata,
    headerMarkup,
    mainMarkup,
    footerMarkup,
    hasForm,
    contactForm
  });

  if (utf8ByteLength(html) > MAX_PAGE_HTML_BYTES) {
    throw new Ws19CompositionError('page_too_large', 'Composed page exceeds ' + MAX_PAGE_HTML_BYTES + ' UTF-8 bytes', [
      makeError({
        code: 'page_too_large',
        message: 'Composed page exceeds ' + MAX_PAGE_HTML_BYTES + ' UTF-8 bytes',
        path: route.filePath,
        page: route.pageId
      })
    ]);
  }
  if (html.includes(scopeKey)) {
    throw new Ws19CompositionError('scope_key_leak', 'Composed page contains the runtime scopeKey', [
      makeError({
        code: 'scope_key_leak',
        message: 'Composed page contains the runtime scopeKey',
        path: route.filePath,
        page: route.pageId
      })
    ]);
  }

  const linkErrors = linkErrorsForPage(html, {
    plan: routePlan,
    route,
    contactEmail: model.site.contactEmail
  });
  if (linkErrors.length > 0) {
    throw new Ws19CompositionError(
      'link_validation_failed',
      'Composed pages contain invalid internal links: ' + linkErrors[0].code,
      linkErrors.map(entry => normalizeError(entry, 'link_validation_failed'))
    );
  }

  const safetyHtml = mapRouteHrefsForSafety(html);
  const htmlCheck = validateRenderedHtml(safetyHtml, {
    contactForm: hasForm ? contactForm : false,
    requireCsp: true,
    pagePath: route.filePath, stylesheetHash: stylesheet.sha256,
    maxBytes: MAX_PAGE_HTML_BYTES
  });
  if (!htmlCheck.ok) {
    throw new Ws19CompositionError(
      'render_contract_failed',
      'Composed page failed the WS3 HTML safety contract: ' +
        htmlCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      htmlCheck.errors.map(entry => normalizeError({
        ...entry,
        path: route.filePath + '.' + (entry.path || 'html')
      }, 'render_contract_failed'))
    );
  }
  const expectedIds = [
    rootId,
    headerId,
    footerId,
    ...route.sections.map(section => section.instanceId)
  ];
  const actualIds = htmlCheck.scopeIds;
  const uniqueActual = new Set(actualIds);
  if (uniqueActual.size !== actualIds.length ||
    expectedIds.some(id => !uniqueActual.has(id)) ||
    actualIds.some(id => !expectedIds.includes(id))) {
    throw new Ws19CompositionError(
      'scope_id_mismatch',
      'Rendered page scope ids do not exactly match derived root/header/footer/section instance ids',
      [makeError({
        code: 'scope_id_mismatch',
        message: 'Rendered page scope ids do not exactly match derived instance ids',
        path: route.filePath + '.html',
        page: route.pageId
      })]
    );
  }
  return Object.freeze({
    path: route.filePath,
    urlPath: route.urlPath,
    pageId: route.pageId,
    pageType: route.pageType,
    html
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

export function buildWs19Provenance(model, routePlan) {
  if (!model || !routePlan) throw new Error('WS19 provenance requires a validated model and route plan');
  const moduleIds = new Set();
  for (const route of routePlan.routes) {
    if (route.collection) moduleIds.add(WS19_COLLECTION_DETAIL_MODULE);
    for (const section of model.pages[route.pageType]?.sections ?? []) moduleIds.add(section.module);
  }
  return Object.freeze({
    schema: WS19_PROVENANCE_SCHEMA,
    version: WS19_PROVENANCE_VERSION,
    specSchema: model.schema,
    specVersion: model.version,
    specDigest: ws19SpecDigest(model),
    layout: model.site.layout,
    preset: model.site.preset,
    colorMode: model.site.colorMode,
    density: model.site.density,
    routeCount: routePlan.routes.length,
    moduleIds: Object.freeze([...moduleIds].sort()),
    renderer: Object.freeze({ id: 'launch-and-own/ws19-multi', version: 1 }),
    assets: 'none'
  });
}

export function createWs19ExactPreview(bundle) {
  if (!isPlainObject(bundle) || !Array.isArray(bundle.files)) {
    throw new TypeError('createWs19ExactPreview requires a composed WS19 bundle');
  }
  for (const file of bundle.files) {
    if (typeof file.content !== 'string' || sha256Hex(file.content) !== file.sha256 ||
      utf8ByteLength(file.content) !== file.bytes) {
      const message = 'File content does not match its digest: ' + file.path;
      throw new Ws19CompositionError('stale_file_content', message, [
        makeError({ code: 'stale_file_content', message, path: file.path })
      ]);
    }
  }
  const stylesheets = bundle.files.filter(file => file.kind === 'stylesheet' || file.localPath === 'site.css');
  const stylesheet = stylesheets[0];
  if (stylesheets.length !== 1 || !hasValidStylesheetBytes(stylesheet) ||
      bundle.files.some(file => file.kind === 'page' &&
        !file.content.includes(stylesheetLink(file.path, stylesheet.sha256)))) {
    throw new Ws19CompositionError('stale_file_content', 'Preview pages must bind the exact site stylesheet');
  }
  const files = bundle.files.map(file => Object.freeze({
    path: file.path,
    localPath: file.localPath,
    kind: file.kind,
    contentType: file.contentType,
    sha256: file.sha256,
    bytes: file.bytes,
    ...(file.pageId ? { pageId: file.pageId, pageType: file.pageType, urlPath: file.urlPath } : {})
  }));
  const pages = bundle.files
    .filter(file => file.kind === 'page')
    .map(file => Object.freeze({
      pageId: file.pageId,
      pageType: file.pageType,
      urlPath: file.urlPath,
      path: file.path,
      localPath: file.localPath,
      sha256: file.sha256,
      bytes: file.bytes,
      html: file.content
    }));
  const digest = sha256Hex(JSON.stringify(files.map(file => [file.path, file.sha256, file.bytes])));
  return Object.freeze({
    schema: WS19_PREVIEW_SCHEMA,
    version: WS19_PREVIEW_VERSION,
    notice: WS19_PREVIEW_NOTICE,
    exact: true,
    sourceDigest: bundle.exportManifest?.approvalDigest ?? null,
    digest,
    pageCount: pages.length,
    fileCount: files.length,
    pages: Object.freeze(pages),
    files: Object.freeze(files)
  });
}

export function verifyWs19ExactPreview(preview, bundle) {
  const errors = [];
  const push = (code, path, message) => errors.push(Object.freeze({ code, path, message }));
  if (!isPlainObject(preview)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([Object.freeze({ code: 'invalid_preview', path: 'preview', message: 'Preview must be an object' })])
    });
  }
  let expected;
  try {
    expected = createWs19ExactPreview(bundle);
  } catch (error) {
    const stale = error?.code === 'stale_file_content';
    const code = stale ? error.code : 'invalid_bundle';
    const message = stale ? error.message : 'Bundle is not a composed WS19 bundle';
    return Object.freeze({
      ok: false,
      errors: Object.freeze([Object.freeze({ code, path: 'bundle', message })])
    });
  }
  if (preview.schema !== WS19_PREVIEW_SCHEMA) push('invalid_preview_schema', 'preview.schema', 'Preview schema mismatch');
  if (preview.notice !== expected.notice) push('preview_notice_mismatch', 'preview.notice', 'Preview notice does not match');
  if (preview.version !== WS19_PREVIEW_VERSION) push('invalid_preview_version', 'preview.version', 'Preview version mismatch');
  if (preview.exact !== true) push('preview_not_exact', 'preview.exact', 'Preview must declare exact: true');
  if (preview.digest !== expected.digest) push('preview_digest_mismatch', 'preview.digest', 'Preview digest does not match the composed files');
  if (preview.sourceDigest !== expected.sourceDigest) push('preview_source_digest_mismatch', 'preview.sourceDigest', 'Preview source digest does not match the export manifest');
  if (preview.pageCount !== expected.pageCount || preview.fileCount !== expected.fileCount) {
    push('preview_count_mismatch', 'preview.counts', 'Preview page/file counts do not match');
  }
  if (!Array.isArray(preview.pages) || preview.pages.length !== expected.pages.length) {
    push('preview_pages_mismatch', 'preview.pages', 'Preview pages do not match composed pages');
  } else {
    expected.pages.forEach((wanted, index) => {
      const actual = preview.pages[index];
      if (!isPlainObject(actual) || canonicalJson(actual) !== canonicalJson(wanted)) {
        push('stale_page_preview', 'preview.pages[' + index + ']', 'Preview page content is stale or substituted');
      }
    });
  }
  if (!Array.isArray(preview.files) || preview.files.length !== expected.files.length) {
    push('preview_files_mismatch', 'preview.files', 'Preview file summaries do not match composed files');
  } else {
    expected.files.forEach((wanted, index) => {
      const actual = preview.files[index];
      if (!isPlainObject(actual) || canonicalJson(actual) !== canonicalJson(wanted)) {
        push('stale_preview_file', 'preview.files[' + index + ']', 'Preview file summary is stale or substituted');
      }
    });
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validateWs19ExportManifest(manifest, { pages = undefined, model = undefined } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeError({ code, path, message }));
  if (!isPlainObject(manifest)) {
    push('invalid_export_manifest', 'manifest', 'Export manifest must be an object');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (manifest.schema !== WS19_EXPORT_MANIFEST_SCHEMA) push('invalid_export_manifest_schema', 'manifest.schema', 'Invalid export manifest schema');
  if (manifest.version !== WS19_EXPORT_MANIFEST_VERSION) push('invalid_export_manifest_version', 'manifest.version', 'Unsupported export manifest version');
  if (!Array.isArray(manifest.pages) || manifest.pages.length === 0) {
    push('invalid_export_pages', 'manifest.pages', 'Export manifest requires pages');
  } else {
    if (manifest.pageCount !== manifest.pages.length) push('page_count_mismatch', 'manifest.pageCount', 'Page count does not match pages');
    const seenPaths = new Set();
    manifest.pages.forEach((page, index) => {
      const path = 'manifest.pages[' + index + ']';
      if (!isPlainObject(page) || typeof page.path !== 'string' || typeof page.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(page.sha256) || !Number.isInteger(page.bytes) || page.bytes <= 0) {
        push('invalid_export_page', path, 'Export page summary is malformed');
        return;
      }
      if (seenPaths.has(page.path)) push('duplicate_export_page', path, 'Duplicate export page path');
      seenPaths.add(page.path);
      if (typeof page.urlPath !== 'string' || !page.urlPath.startsWith('/')) push('invalid_export_url_path', path + '.urlPath', 'Export page URL path is invalid');
      if (typeof page.localPath !== 'string' || page.localPath.startsWith('/') || page.localPath.includes('..')) push('unsafe_local_path', path + '.localPath', 'Export local path is unsafe');
    });
  }
  if (model !== undefined) {
    const validation = validateWs19Spec(model);
    if (validation.ok && manifest.specDigest !== ws19SpecDigest(validation.normalized)) {
      push('export_spec_digest_mismatch', 'manifest.specDigest', 'Export manifest specDigest does not match the model');
    }
  }
  if (pages !== undefined) {
    if (!Array.isArray(pages) || pages.length !== (manifest.pages?.length ?? -1)) {
      push('page_count_mismatch', 'pages', 'Pages do not match export manifest page count');
    } else {
      pages.forEach((page, index) => {
        const manifestPage = manifest.pages[index];
        if (!manifestPage || !page || typeof page.html !== 'string' || typeof page.path !== 'string') {
          push('invalid_page_html', 'pages[' + index + ']', 'Provided page html/path must be strings');
          return;
        }
        if (sha256Hex(page.html) !== manifestPage.sha256 || utf8ByteLength(page.html) !== manifestPage.bytes) {
          push('stale_page_evidence', 'pages[' + index + ']', 'Page digest/bytes do not match manifest (stale or substituted pages)');
        }
      });
      if (pages.every(page => page && typeof page.path === 'string' && typeof page.html === 'string')) {
        if (computeApprovalDigest(pages) !== manifest.approvalDigest) {
          push('approval_digest_mismatch', 'manifest.approvalDigest', 'Approval digest does not match provided pages');
        }
      }
    }
  }
  if (JSON.stringify(manifest).includes('scopeKey')) push('scope_key_leak', 'manifest', 'Export manifest must not contain scopeKey');
  for (const entry of validateNoSecrets(manifest, { path: 'manifest' }).errors) push(entry.code, entry.path, entry.message);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function composeWs19Site(input, options = {}) {
  const opts = checkOptions(options, 'composeWs19Site');
  const checked = validateWs19ForComposition(input, { ...opts, requireScope: true });
  if (!checked.ok) {
    const first = checked.errors[0];
    throw new Ws19CompositionError(
      'invalid_site_composition',
      'WS19 site composition validation failed: ' + (first?.message ?? 'invalid input'),
      checked.errors
    );
  }
  const validation = checked.validation;
  const model = validation.normalized;
  const routePlan = validation.routePlan;
  const scopeKey = opts.scopeKey;
  const contactForm = model.contactForm ?? null;
  let appearance;
  try {
    appearance = resolveAppearance({
      preset: model.site.preset,
      colorMode: model.site.colorMode,
      density: model.site.density,
      branding: model.site.branding
    });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'appearance_failed';
    const message = safeErrorMessage(error, 'Appearance resolution failed');
    throw new Ws19CompositionError(code, message, [makeError({ code, message, path: 'site.preset' })]);
  }
  const rootId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
  const headerId = deriveInstanceId({ scopeKey, slot: 'header', moduleId: model.shell.header.module });
  const footerId = deriveInstanceId({ scopeKey, slot: 'footer', moduleId: model.shell.footer.module });
  const [baseRoute] = routePlan.routes;
  const baseExpansion = expandRoutes({ model, routePlan, scopeKey });
  const navPages = buildNavPages(model, routePlan);
  const knowledge = {
    expanded: baseExpansion.expanded,
    metadataByRouteId: baseExpansion.metadataByRouteId,
    labelsByPageId: baseExpansion.labelsByPageId
  };
  const expandedByPageId = new Map(baseExpansion.expanded.map(route => [route.pageId, route]));

  const recorder = createLocalAssetRecorder();
  const sections = baseExpansion.expanded.flatMap(route =>
    route.sections.map(section => ({ ...section, pageId: route.pageId })));
  const stylesheet = siteStylesheet(buildPageCss({ appearance, rootId, model, sections }));
  if (stylesheet.content.includes(scopeKey)) {
    throw new Ws19CompositionError('scope_key_leak', 'Generated scoped CSS contains the runtime scopeKey', [
      makeError({ code: 'scope_key_leak', message: 'Generated scoped CSS contains the runtime scopeKey', path: stylesheet.path })
    ]);
  }
  const renderedPages = [];
  for (const route of routePlan.routes) {
    const routeExpanded = expandedByPageId.get(route.pageId);
    const page = renderPage({
      model,
      routePlan,
      route: routeExpanded,
      knowledge,
      routeExpanded: { ...routeExpanded, navPages },
      appearance,
      rootId,
      headerId,
      footerId,
      contactForm,
      recorder,
      stylesheet,
      scopeKey
    });
    renderedPages.push(page);
  }
  const pages = Object.freeze(renderedPages);
  const provenance = buildWs19Provenance(model, routePlan);
  const renderResult = Object.freeze({
    schema: WS19_RENDER_RESULT_SCHEMA,
    version: WS19_RENDER_RESULT_VERSION,
    specVersion: 1,
    mode: model.site.layout,
    pages,
    stylesheet,
    digest: computeApprovalDigest(pages),
    provenance,
    routes: Object.freeze(routePlan.routes.map(route => Object.freeze({
      pageId: route.pageId,
      pageType: route.pageType,
      urlPath: route.urlPath,
      filePath: route.filePath
    })))
  });
  const specDigest = ws19SpecDigest(model);
  const manifestPages = pages.map(page => {
    const route = routePlan.routes.find(entry => entry.pageId === page.pageId);
    const metadata = baseExpansion.metadataByRouteId.get(page.pageId);
    return Object.freeze({
      pageId: page.pageId,
      pageType: page.pageType,
      parentPageId: route.parentPageId ?? null,
      collection: route.collection ?? null,
      slug: route.slug ?? null,
      path: route.filePath,
      urlPath: route.urlPath,
      urlAliases: route.urlAliases,
      localPath: route.localPath,
      title: metadata.title,
      description: metadata.description,
      sha256: sha256Hex(page.html),
      bytes: utf8ByteLength(page.html)
    });
  });
  const exportManifest = Object.freeze({
    schema: WS19_EXPORT_MANIFEST_SCHEMA,
    version: WS19_EXPORT_MANIFEST_VERSION,
    specSchema: model.schema,
    specVersion: model.version,
    mode: model.site.layout,
    specDigest,
    provenance,
    pageCount: manifestPages.length,
    pages: Object.freeze(manifestPages),
    approvalDigest: renderResult.digest,
    notice: WS19_EXPORT_NOTICE
  });
  const exportCheck = validateWs19ExportManifest(exportManifest, { pages });
  if (!exportCheck.ok) {
    throw new Ws19CompositionError(
      'export_contract_failed',
      'Composed export manifest failed validation: ' +
        exportCheck.errors.map(entry => entry.code).slice(0, 4).join(', '),
      exportCheck.errors.map(entry => normalizeError(entry, 'export_contract_failed'))
    );
  }
  let seo;
  try {
    seo = buildWs19Seo(model, routePlan, { origin: checked.origin });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'seo_generation_failed';
    const message = safeErrorMessage(error, 'SEO generation failed');
    throw new Ws19CompositionError(code, message, [makeError({ code, message, path: 'seo' })]);
  }
  const pageFiles = pages.map((page, index) => {
    const manifestPage = manifestPages[index];
    return Object.freeze({
      path: manifestPage.path,
      localPath: manifestPage.localPath,
      kind: 'page',
      contentType: 'text/html; charset=utf-8',
      content: page.html,
      sha256: manifestPage.sha256,
      bytes: manifestPage.bytes,
      pageId: page.pageId,
      pageType: page.pageType,
      urlPath: page.urlPath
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
  for (const file of files) {
    if (file.content.includes(scopeKey)) {
      throw new Ws19CompositionError('scope_key_leak', 'Composed file contains the runtime scopeKey', [
        makeError({
          code: 'scope_key_leak',
          message: 'Composed file contains the runtime scopeKey',
          path: file.path
        })
      ]);
    }
  }
  const localAssets = Object.freeze({
    schema: LOCAL_RESPONSIVE_ASSETS_SCHEMA,
    version: LOCAL_RESPONSIVE_ASSETS_VERSION,
    contract: LOCAL_RESPONSIVE_ASSET_CONTRACT,
    items: recorder.list(),
    count: recorder.count
  });
  const breadcrumbs = Object.freeze(Object.fromEntries(
    baseExpansion.expanded.map(route => [route.pageId, route.breadcrumbs])
  ));
  const anchors = Object.freeze(Object.fromEntries(
    baseExpansion.expanded.map(route => [route.pageId, route.anchors])
  ));
  const prePreviewBundle = { files, exportManifest };
  const preview = createWs19ExactPreview(prePreviewBundle);
  const previewCheck = verifyWs19ExactPreview(preview, prePreviewBundle);
  if (!previewCheck.ok) {
    throw new Ws19CompositionError('preview_verification_failed', 'Exact preview verification failed', previewCheck.errors);
  }

  const summary = Object.freeze({
    layout: model.site.layout,
    preset: model.site.preset,
    colorMode: model.site.colorMode,
    density: model.site.density,
    routeCount: routePlan.routes.length,
    pageCount: pages.length,
    fileCount: files.length,
    collectionRouteCount: routePlan.routes.filter(route => Boolean(route.collection)).length,
    authoredSectionCount: validation.summary.sectionCount,
    generatedDetailSectionCount: routePlan.routes.filter(route => Boolean(route.collection)).length,
    localAssetCount: recorder.count,
    approvalDigest: renderResult.digest,
    specDigest,
    previewDigest: preview.digest,
    origin: seo.origin,
    repeatedModulesOnPage: validation.summary.repeatedModulesOnPage,
    repeatedModulesAcrossPages: validation.summary.repeatedModulesAcrossPages,
    usedModules: validation.summary.usedModules
  });

  return freezeBundle({
    schema: WS19_COMPOSITION_SCHEMA,
    version: WS19_COMPOSITION_VERSION,
    ok: true,
    mode: model.site.layout,
    preset: model.site.preset,
    colorMode: model.site.colorMode,
    density: model.site.density,
    locale: 'en',
    renderResult,
    exportManifest,
    seo,
    routes: routePlan.routes,
    breadcrumbs,
    anchors,
    localAssets,
    files,
    preview,
    summary,
    notice: WS19_EXPORT_NOTICE
  });
}

export const composeMultiPageSite = composeWs19Site;

export function formatWs19CompositionErrors(errors) {
  return formatValidationErrors(errors);
}

export function wrapWs19CompositionError(error) {
  if (error instanceof Ws19CompositionError) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : 'composition_failed';
  const message = safeErrorMessage(error, 'WS19 static composition failed');
  return new Ws19CompositionError(code, message, [makeError({ code, message, path: 'spec' })]);
}

export function utf8Bytes(value) {
  return utf8ByteLength(value);
}

export function digestText(value) {
  return sha256Hex(value);
}

export { canonicalJson };
