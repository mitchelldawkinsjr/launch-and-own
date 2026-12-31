// WS19 route plan, route validation, generated breadcrumbs and link validation
// (M4 hub #313).
//
// Routes are generated from the layout and validated collections rather than
// from hardcoded demo links. Supports the home/about/services/service-detail/
// contact/blog/article-detail page universe and single-page home-only output.
// Pure ESM: no Node built-ins, DOM globals, network or callbacks.

import { validateUrl } from '../../../../src/ws3-define/index.mjs';
import { makeError, safeLabel, formatValidationErrors } from '../ws5-implement/index.mjs';
import {
  WS19_DETAIL_ROUTE_KINDS,
  WS19_FORBIDDEN_HOSTING_SEGMENTS,
  WS19_LIMITS,
  WS19_PAGE_LABELS,
  WS19_PAGE_TYPES,
  WS19_RESERVED_SLUGS,
  WS19_ROUTE_PATTERNS,
  WS19_ROUTE_PLAN_SCHEMA,
  WS19_ROUTE_PLAN_VERSION,
  WS19_SLUG_PATTERN
} from './contract.mjs';

const SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const SEGMENT_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FRAGMENT_PATTERN = /^#(?:main|lo-[a-f0-9]{12})$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeText(value) {
  return String(value).trim().replace(/\s+/g, ' ');
}

export function validateWs19Slug(slug, { path = 'slug', field = 'slug' } = {}) {
  const errors = [];
  const push = (code, message, hint = null) => errors.push(makeError({
    code,
    message,
    path,
    field,
    hint
  }));
  if (typeof slug !== 'string') {
    push('invalid_slug', 'Slug must be lowercase kebab-case text');
    return Object.freeze({ ok: false, slug: null, errors: Object.freeze(errors) });
  }
  if (slug.length === 0 || slug.length > WS19_LIMITS.maxSlugLength) {
    push('invalid_slug_length', 'Slug must be 1-' + WS19_LIMITS.maxSlugLength + ' characters');
  }
  if (!WS19_SLUG_PATTERN.test(slug)) {
    push(
      'invalid_slug',
      'Slug must use lowercase letters, digits and single hyphens without leading or trailing hyphens',
      'Example: morning-pastries'
    );
  }
  if (WS19_RESERVED_SLUGS.includes(slug)) {
    push('reserved_slug', 'Slug is reserved and cannot be used as a route segment: ' + safeLabel(slug));
  }
  return Object.freeze({
    ok: errors.length === 0,
    slug: errors.length === 0 ? slug : null,
    errors: Object.freeze(errors)
  });
}

export function isSafeWs19UrlPath(urlPath) {
  if (typeof urlPath !== 'string' || urlPath.length === 0 || urlPath.length > 260) return false;
  if (!urlPath.startsWith('/') || !urlPath.endsWith('/')) return false;
  if (urlPath === '/') return true;
  if (/[?#\\%]/.test(urlPath) || urlPath.includes('..') || urlPath.includes('//')) return false;
  if (urlPath !== urlPath.toLowerCase()) return false;
  const segments = urlPath.slice(1, -1).split('/');
  if (segments.length === 0 || segments.some(segment => !SEGMENT_PATTERN.test(segment))) return false;
  if (segments.some(segment => WS19_RESERVED_SLUGS.includes(segment))) return false;
  return !segments.some(segment => WS19_FORBIDDEN_HOSTING_SEGMENTS.includes(segment));
}

export function isSafeWs19FilePath(filePath) {
  if (typeof filePath !== 'string' || filePath.length === 0 || filePath.length > 260) return false;
  if (!filePath.startsWith('public/') || !filePath.endsWith('/index.html') && filePath !== 'public/index.html') {
    return false;
  }
  if (filePath !== filePath.toLowerCase()) return false;
  if (filePath.startsWith('/') || filePath.includes('\\') || filePath.includes('..') || filePath.includes('//')) {
    return false;
  }
  if (/[?#%]/.test(filePath)) return false;
  const segments = filePath.split('/');
  if (segments.some(segment => segment.length === 0 || segment === '.' || segment === '..')) return false;
  return !segments.some(segment => WS19_FORBIDDEN_HOSTING_SEGMENTS.includes(segment));
}

function baseRoute(pageType, entries) {
  if (pageType === 'home') {
    return {
      pageId: 'home',
      pageType: 'home',
      parentPageId: null,
      collection: null,
      slug: null,
      label: WS19_PAGE_LABELS.home,
      filePath: WS19_ROUTE_PATTERNS.home.filePath,
      urlPath: WS19_ROUTE_PATTERNS.home.urlPath,
      urlAliases: [WS19_ROUTE_PATTERNS.home.alias],
      localPath: 'index.html',
      slotPrefix: 'home'
    };
  }
  const pattern = WS19_ROUTE_PATTERNS[pageType];
  return {
    pageId: pageType,
    pageType,
    parentPageId: null,
    collection: null,
    slug: null,
    label: WS19_PAGE_LABELS[pageType],
    filePath: pattern.filePath,
    urlPath: pattern.urlPath,
    urlAliases: [pattern.alias],
    localPath: pattern.filePath.slice('public/'.length),
    slotPrefix: pageType
  };
}

function detailRoutes(pageType, entries) {
  const collectionKey = WS19_DETAIL_ROUTE_KINDS[pageType];
  const parentPageType = pageType === 'service-detail' ? 'services' : 'blog';
  const parentSlug = pageType === 'service-detail' ? 'services' : 'blog';
  const collection = Array.isArray(entries) ? entries : [];
  return collection.map(entry => {
    const slug = entry.slug;
    const name = pageType === 'service-detail' ? entry.name : entry.title;
    return {
      pageId: pageType + ':' + slug,
      pageType,
      parentPageId: parentPageType,
      collection: collectionKey,
      slug,
      label: normalizeText(name ?? ''),
      filePath: 'public/' + parentSlug + '/' + slug + '/index.html',
      urlPath: '/' + parentSlug + '/' + slug + '/',
      urlAliases: ['/' + parentSlug + '/' + slug + '/index.html'],
      localPath: parentSlug + '/' + slug + '/index.html',
      slotPrefix: pageType + '-' + slug
    };
  });
}

export function buildWs19RoutePlan({ layout = 'multi-page', services = [], articles = [] } = {}) {
  if (layout !== 'single-page' && layout !== 'multi-page') {
    throw new TypeError('Unsupported WS19 layout: ' + safeLabel(layout));
  }
  if (layout === 'single-page') {
    return Object.freeze({
      schema: WS19_ROUTE_PLAN_SCHEMA,
      version: WS19_ROUTE_PLAN_VERSION,
      layout,
      routes: Object.freeze([Object.freeze(baseRoute('home'))])
    });
  }
  const routes = [
    baseRoute('home'),
    baseRoute('about'),
    baseRoute('services'),
    ...detailRoutes('service-detail', services),
    baseRoute('contact'),
    baseRoute('blog'),
    ...detailRoutes('article-detail', articles)
  ];
  return Object.freeze({
    schema: WS19_ROUTE_PLAN_SCHEMA,
    version: WS19_ROUTE_PLAN_VERSION,
    layout,
    routes: Object.freeze(routes.map(route => Object.freeze({
      ...route,
      urlAliases: Object.freeze([...route.urlAliases])
    })))
  });
}

function routeFingerprint(route) {
  return JSON.stringify({
    pageId: route?.pageId,
    pageType: route?.pageType,
    parentPageId: route?.parentPageId ?? null,
    collection: route?.collection ?? null,
    slug: route?.slug ?? null,
    label: route?.label,
    filePath: route?.filePath,
    urlPath: route?.urlPath,
    urlAliases: route?.urlAliases,
    localPath: route?.localPath,
    slotPrefix: route?.slotPrefix
  });
}

export function validateWs19RoutePlan(plan, {
  layout = plan?.layout,
  services = null,
  articles = null,
  path = 'routePlan'
} = {}) {
  const errors = [];
  const push = (code, message, entryPath, field = null, route = null) => errors.push(makeError({
    code,
    message,
    path: entryPath,
    field,
    page: route?.pageId ?? null,
    hint: null
  }));

  if (!isPlainObject(plan)) {
    push('invalid_route_plan', 'Route plan must be an object', path, 'routePlan');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (plan.schema !== WS19_ROUTE_PLAN_SCHEMA) {
    push('invalid_route_plan_schema', 'Invalid WS19 route plan schema', path + '.schema', 'schema');
  }
  if (plan.version !== WS19_ROUTE_PLAN_VERSION) {
    push('invalid_route_plan_version', 'Unsupported WS19 route plan version', path + '.version', 'version');
  }
  if (plan.layout !== 'single-page' && plan.layout !== 'multi-page') {
    push('unsupported_layout', 'Route plan layout must be single-page or multi-page', path + '.layout', 'layout');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (layout !== undefined && plan.layout !== layout) {
    push('route_plan_layout_mismatch', 'Route plan layout does not match the requested layout', path + '.layout', 'layout');
  }
  if (!Array.isArray(plan.routes) || plan.routes.length === 0) {
    push('invalid_routes', 'Route plan requires a non-empty routes array', path + '.routes', 'routes');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }

  const seenPageIds = new Set();
  const seenPaths = new Set();
  const seenUrlPaths = new Set();
  const seenAliases = new Set();
  const seenSlots = new Set();

  plan.routes.forEach((route, index) => {
    const routePath = path + '.routes[' + index + ']';
    if (!isPlainObject(route)) {
      push('invalid_route', 'Route entry must be an object', routePath);
      return;
    }
    if (typeof route.pageId !== 'string' || route.pageId.length === 0) {
      push('invalid_route_page_id', 'Route pageId is required', routePath + '.pageId', 'pageId');
    } else if (seenPageIds.has(route.pageId)) {
      push('duplicate_route_page_id', 'Duplicate route pageId: ' + safeLabel(route.pageId), routePath + '.pageId', 'pageId', route);
    } else {
      seenPageIds.add(route.pageId);
    }
    if (!WS19_PAGE_TYPES.includes(route.pageType)) {
      push('unknown_page_type', 'Unknown route page type', routePath + '.pageType', 'pageType', route);
    }
    if (typeof route.urlPath !== 'string' || !isSafeWs19UrlPath(route.urlPath)) {
      push('unsafe_route_url_path', 'Route URL path is unsafe or not canonical', routePath + '.urlPath', 'urlPath', route);
    } else if (seenUrlPaths.has(route.urlPath)) {
      push('duplicate_route_url_path', 'Duplicate route URL path: ' + safeLabel(route.urlPath), routePath + '.urlPath', 'urlPath', route);
    } else {
      seenUrlPaths.add(route.urlPath);
    }
    if (typeof route.filePath !== 'string' || !isSafeWs19FilePath(route.filePath)) {
      push('unsafe_route_file_path', 'Route output path is unsafe or not canonical', routePath + '.filePath', 'filePath', route);
    } else if (seenPaths.has(route.filePath)) {
      push('duplicate_route_file_path', 'Duplicate route output path: ' + safeLabel(route.filePath), routePath + '.filePath', 'filePath', route);
    } else {
      seenPaths.add(route.filePath);
    }
    if (!Array.isArray(route.urlAliases) || route.urlAliases.length === 0) {
      push('invalid_route_aliases', 'Route must provide canonical URL aliases', routePath + '.urlAliases', 'urlAliases', route);
    } else {
      route.urlAliases.forEach((alias, aliasIndex) => {
        if (typeof alias !== 'string' || !alias.startsWith('/') || !alias.endsWith('index.html') ||
          alias.includes('..') || alias.includes('\\') || alias.includes('?') || alias.includes('#')) {
          push('unsafe_route_alias', 'Route alias is not a safe index.html URL alias', routePath + '.urlAliases[' + aliasIndex + ']', 'urlAliases', route);
        } else if (seenAliases.has(alias) || seenUrlPaths.has(alias)) {
          push('duplicate_route_alias', 'Duplicate route alias: ' + safeLabel(alias), routePath + '.urlAliases[' + aliasIndex + ']', 'urlAliases', route);
        } else {
          seenAliases.add(alias);
        }
      });
    }
    if (typeof route.localPath !== 'string' || route.localPath.startsWith('/') || route.localPath.includes('..') ||
      route.localPath.includes('\\')) {
      push('unsafe_local_path', 'Route local path must be relative and traversal-free', routePath + '.localPath', 'localPath', route);
    }
    if (typeof route.slotPrefix !== 'string' || !/^[a-z][a-z0-9-]*$/.test(route.slotPrefix)) {
      push('invalid_slot_prefix', 'Route slot prefix is invalid', routePath + '.slotPrefix', 'slotPrefix', route);
    } else if (seenSlots.has(route.slotPrefix)) {
      push('duplicate_slot_prefix', 'Route slot prefix is duplicated', routePath + '.slotPrefix', 'slotPrefix', route);
    } else {
      seenSlots.add(route.slotPrefix);
    }
    if (route.slug !== null && route.slug !== undefined) {
      const slugCheck = validateWs19Slug(route.slug, { path: routePath + '.slug', field: 'slug' });
      for (const entry of slugCheck.errors) errors.push(entry);
    }
  });

  let expected = null;
  if (plan.layout === 'single-page' || (plan.layout === 'multi-page' && Array.isArray(services) && Array.isArray(articles))) {
    try {
      expected = buildWs19RoutePlan({
        layout: plan.layout,
        services: plan.layout === 'multi-page' ? services : [],
        articles: plan.layout === 'multi-page' ? articles : []
      });
    } catch {
      expected = null;
    }
  }
  if (expected) {
    if (plan.routes.length !== expected.routes.length) {
      push(
        'route_count_mismatch',
        'Route plan must contain exactly ' + expected.routes.length + ' route(s) for this layout and collection',
        path + '.routes',
        'routes'
      );
    }
    expected.routes.forEach((wanted, index) => {
      const actual = plan.routes[index];
      if (!actual) return;
      if (routeFingerprint(actual) !== routeFingerprint(wanted)) {
        push(
          'route_mismatch',
          'Route entry does not match the generated route plan for ' + safeLabel(wanted.pageId),
          path + '.routes[' + index + ']',
          'route',
          actual
        );
      }
    });
    for (let index = expected.routes.length; index < plan.routes.length; index += 1) {
      push('unexpected_route', 'Route plan contains an unexpected extra route', path + '.routes[' + index + ']', 'routes');
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function resolveWs19Route(plan, href) {
  if (!isPlainObject(plan) || !Array.isArray(plan.routes)) return null;
  if (typeof href !== 'string') return null;
  return plan.routes.find(route => route.urlPath === href || (route.urlAliases ?? []).includes(href)) ?? null;
}

export function routeForPageType(plan, pageType) {
  if (!isPlainObject(plan) || !Array.isArray(plan.routes)) return null;
  return plan.routes.find(route => route.pageType === pageType) ?? null;
}

export function routeForPageId(plan, pageId) {
  if (!isPlainObject(plan) || !Array.isArray(plan.routes)) return null;
  return plan.routes.find(route => route.pageId === pageId) ?? null;
}

export function routeForCollectionEntry(plan, collection, slug) {
  if (!isPlainObject(plan) || !Array.isArray(plan.routes)) return null;
  return plan.routes.find(route => route.collection === collection && route.slug === slug) ?? null;
}

export function buildBreadcrumbs({ route, routes, labelsByPageId = {} } = {}) {
  if (!isPlainObject(route)) return Object.freeze([]);
  if (route.pageType === 'home') return Object.freeze([]);
  const list = Array.isArray(routes) ? routes : [];
  const home = list.find(entry => entry.pageId === 'home') ?? null;
  const trail = [];
  if (home) {
    trail.push(Object.freeze({
      label: 'Home',
      href: home.urlPath,
      current: false
    }));
  }
  if (route.parentPageId) {
    const parent = list.find(entry =>
      entry.pageId === route.parentPageId || entry.pageType === route.parentPageId
    ) ?? null;
    if (parent) {
      const parentLabel = labelsByPageId[parent.pageId] ?? labelsByPageId[parent.pageType] ?? parent.label;
      trail.push(Object.freeze({
        label: parentLabel,
        href: parent.urlPath,
        current: false
      }));
    }
  }
  const currentLabel = labelsByPageId[route.pageId] ?? labelsByPageId[route.pageType] ?? route.label;
  trail.push(Object.freeze({
    label: currentLabel,
    href: null,
    current: true
  }));
  return Object.freeze(trail);
}

export function validateWs19Link(href, {
  plan = null,
  pageHtml = null,
  allowMailto = true,
  context = {}
} = {}) {
  const errors = [];
  const ctx = isPlainObject(context) ? context : {};
  const push = (code, message, hint = null) => errors.push(makeError({
    code,
    message,
    path: typeof ctx.path === 'string' && ctx.path.length > 0 ? ctx.path : 'href',
    field: typeof ctx.field === 'string' && ctx.field.length > 0 ? ctx.field : 'href',
    page: typeof ctx.page === 'string' ? ctx.page : null,
    moduleIndex: Number.isInteger(ctx.moduleIndex) ? ctx.moduleIndex : null,
    moduleId: typeof ctx.moduleId === 'string' ? ctx.moduleId : null,
    hint
  }));
  const base = (extra = {}) => Object.freeze({
    ok: errors.length === 0,
    href: typeof href === 'string' ? href : null,
    kind: extra.kind ?? null,
    normalized: extra.normalized ?? null,
    targetPageId: extra.targetPageId ?? null,
    anchorId: extra.anchorId ?? null,
    errors: Object.freeze(errors)
  });

  if (typeof href !== 'string' || href.length === 0) {
    push('invalid_link', 'Link href must be a non-empty string');
    return base();
  }
  if (href.length > 2048 || /[\s\u0000-\u001f\u007f<>"'\\]/.test(href)) {
    push('invalid_link_characters', 'Link contains whitespace, control or forbidden characters');
    return base();
  }
  if (href.startsWith('#')) {
    if (!FRAGMENT_PATTERN.test(href)) {
      push('invalid_fragment', 'Fragment must target #main or a derived #lo-<12 hex> anchor');
      return base({ kind: 'fragment' });
    }
    const target = href.slice(1);
    if (typeof pageHtml === 'string' && !pageHtml.includes('id="' + target + '"')) {
      push('fragment_target_missing', 'Fragment link targets an anchor id missing from the rendered page: #' + target);
      return base({ kind: 'fragment', anchorId: target });
    }
    return base({ kind: 'fragment', normalized: href, anchorId: target });
  }
  if (href.startsWith('mailto:')) {
    if (!allowMailto) {
      push('mailto_not_allowed', 'mailto links are only allowed for the validated contact email');
      return base({ kind: 'mailto' });
    }
    const checked = validateUrl(href, { kind: 'mailto', path: 'href' });
    if (!checked.ok) {
      for (const entry of checked.errors) push(entry.code, entry.message, entry.hint ?? null);
      return base({ kind: 'mailto' });
    }
    return base({ kind: 'mailto', normalized: href });
  }
  if (href.startsWith('//')) {
    push('external_link_not_allowed', 'Protocol-relative external links are not allowed');
    return base({ kind: 'external' });
  }
  const scheme = SCHEME_PATTERN.exec(href);
  if (scheme) {
    push('external_link_not_allowed', 'External or scheme links are not allowed in generated WS19 pages');
    return base({ kind: 'external' });
  }
  if (!href.startsWith('/')) {
    push('route_not_allowlisted', 'Internal links must be root-relative generated routes, #fragments or validated mailto links');
    return base({ kind: 'route' });
  }
  if (href.includes('?') || href.includes('#')) {
    push('route_query_or_hash_forbidden', 'Route links must not include query strings or fragments');
    return base({ kind: 'route' });
  }
  if (href.includes('..') || href.includes('\\') || href.includes('%')) {
    push('unsafe_route_path', 'Route links must not contain traversal, backslashes or percent-encoding');
    return base({ kind: 'route' });
  }
  if (!plan) {
    push('route_plan_required', 'Route link validation requires the emitted WS19 route plan');
    return base({ kind: 'route' });
  }
  const route = resolveWs19Route(plan, href);
  if (!route) {
    push(
      'route_not_emitted',
      'Route link does not match any emitted WS19 route or alias: ' + safeLabel(href),
      'Emitted routes: ' + plan.routes.map(entry => entry.urlPath).join(', ')
    );
    return base({ kind: 'route' });
  }
  return base({
    kind: 'route',
    normalized: route.urlPath,
    targetPageId: route.pageId
  });
}

export function formatWs19Errors(errors) {
  return formatValidationErrors(errors);
}
