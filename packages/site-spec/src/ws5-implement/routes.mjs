// WS5 static route and internal link validation (M2 hub #313, work thread #331).
//
// Routes come only from the frozen WS2 ROUTE_RULES allowlist. Internal links are
// either emitted static routes (canonical or alias), #main, a derived instance
// anchor #lo-<12 hex> that exists in the instance plan for the page, or a
// validated mailto when explicitly allowed. External/remote URLs, query/hash
// route suffixes, traversal, encoded paths, reserved hosting names and asset
// references are refused. Pure ESM.

import {
  ROUTES,
  ROUTE_RULES,
  PAGE_IDS,
  classifyOutputPath
} from '../../../../src/ws2-define/index.mjs';
import { validateUrl, scanSecrets } from '../../../../src/ws3-define/index.mjs';
import { makeError, describeValue, safeLabel } from './errors.mjs';
import { pageAnchorIds } from './instances.mjs';

export const ROUTE_PLAN_SCHEMA = 'launch-and-own/route-plan';
export const ROUTE_PLAN_VERSION = 1;
export const LINK_RESULT_SCHEMA = 'launch-and-own/link-validation';
export const LINK_RESULT_VERSION = 1;

const FRAGMENT_PATTERN = /^#(?:lo-[a-f0-9]{12})$/;
const SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function fail(code, message, hint = null) {
  const error = new Error(message);
  error.code = code;
  if (hint) error.hint = hint;
  return error;
}

export function buildRoutePlan(layout = 'single-page') {
  if (!ROUTE_RULES.allowedLayouts.includes(layout)) {
    throw fail(
      'unsupported_layout',
      'Unsupported layout: ' + safeLabel(layout) + ' (supported: ' + ROUTE_RULES.allowedLayouts.join(', ') + ')'
    );
  }
  const outputs = ROUTE_RULES.outputsByLayout[layout];
  const pages = outputs.map(filePath => {
    const route = ROUTES.find(entry => entry.filePath === filePath);
    if (!route) throw fail('route_mismatch', 'Route allowlist is missing ' + filePath);
    const classified = classifyOutputPath(route.filePath);
    if (!classified.allowed || classified.kind !== 'page') {
      throw fail('route_not_allowlisted', 'Output path is not an allowlisted page: ' + filePath);
    }
    return Object.freeze({
      page: route.page,
      routeId: route.id,
      filePath: route.filePath,
      urlPath: route.urlPath,
      urlAliases: route.urlAliases,
      localPath: route.filePath.slice('public/'.length)
    });
  });
  return Object.freeze({
    schema: ROUTE_PLAN_SCHEMA,
    version: ROUTE_PLAN_VERSION,
    layout,
    pages: Object.freeze(pages),
    allowedRoutePaths: ROUTE_RULES.allowedUrlPaths,
    pageIds: Object.freeze(pages.map(page => page.page))
  });
}

export function validateRoutePlan(plan) {
  const errors = [];
  const push = (code, message, path, field = null) => {
    errors.push(makeError({ code, message, path, field }));
  };
  if (!isPlainObject(plan)) {
    push('invalid_route_plan', 'Route plan must be an object', 'routePlan');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (plan.schema !== ROUTE_PLAN_SCHEMA) push('invalid_route_plan_schema', 'Invalid route plan schema', 'routePlan.schema', 'schema');
  if (plan.version !== ROUTE_PLAN_VERSION) push('invalid_route_plan_version', 'Unsupported route plan version', 'routePlan.version', 'version');
  if (!ROUTE_RULES.allowedLayouts.includes(plan.layout)) {
    push('unsupported_layout', 'Unsupported route plan layout: ' + describeValue(plan.layout), 'routePlan.layout', 'layout');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const expected = buildRoutePlan(plan.layout);
  if (!Array.isArray(plan.pages)) {
    push('invalid_pages', 'Route plan pages must be an array', 'routePlan.pages', 'pages');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (plan.pages.length !== expected.pages.length) {
    push('route_count_mismatch', 'Route plan must contain exactly ' + expected.pages.length + ' page(s) for ' + plan.layout, 'routePlan.pages', 'pages');
  }
  expected.pages.forEach((wanted, index) => {
    const page = plan.pages[index];
    const path = 'routePlan.pages[' + index + ']';
    if (!isPlainObject(page)) {
      push('invalid_page', 'Route plan page must be an object', path);
      return;
    }
    if (page.page !== wanted.page || page.routeId !== wanted.routeId || page.filePath !== wanted.filePath ||
      page.urlPath !== wanted.urlPath) {
      push('route_mismatch', 'Route page must match the static allowlist for ' + wanted.page, path);
    }
    if (JSON.stringify(page.urlAliases) !== JSON.stringify(wanted.urlAliases)) {
      push('route_alias_mismatch', 'Route page aliases must match the static allowlist', path + '.urlAliases', 'urlAliases');
    }
    const classified = classifyOutputPath(page.filePath);
    if (!classified.allowed || classified.kind !== 'page') {
      push('route_not_allowlisted', 'Route output path is not allowlisted: ' + safeLabel(page.filePath), path + '.filePath', 'filePath');
    }
    if (typeof page.urlPath !== 'string' || /[?#\\]|\.\./.test(page.urlPath)) {
      push('invalid_route_path', 'Route URL path must not contain query, hash, backslash or traversal', path + '.urlPath', 'urlPath');
    }
  });
  if (Array.isArray(plan.pages) && plan.pages.length > expected.pages.length) {
    for (let index = expected.pages.length; index < plan.pages.length; index += 1) {
      push('unexpected_route', 'Route plan contains an unexpected extra page', 'routePlan.pages[' + index + ']', 'pages');
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validateRoutes(input = 'single-page') {
  let layout = input;
  if (isPlainObject(input)) layout = input.layout ?? 'single-page';
  if (typeof layout !== 'string' || !ROUTE_RULES.allowedLayouts.includes(layout)) {
    const error = makeError({
      code: 'unsupported_layout',
      message: 'Unsupported layout: ' + describeValue(layout) + ' (supported: ' + ROUTE_RULES.allowedLayouts.join(', ') + ')',
      path: 'layout',
      field: 'layout'
    });
    return Object.freeze({ ok: false, layout, plan: null, errors: Object.freeze([error]) });
  }
  let plan;
  try {
    plan = buildRoutePlan(layout);
  } catch (error) {
    return Object.freeze({
      ok: false,
      layout,
      plan: null,
      errors: Object.freeze([makeError({ code: error.code ?? 'route_error', message: error.message, path: 'routePlan' })])
    });
  }
  const checked = validateRoutePlan(plan);
  return Object.freeze({ ok: checked.ok, layout, plan, errors: checked.errors });
}

export function resolveRoute(href, { layout = 'multi-page' } = {}) {
  if (typeof href !== 'string' || href.length === 0) {
    return Object.freeze({ ok: false, errors: Object.freeze([makeError({ code: 'invalid_link', message: 'Route link must be a non-empty string', path: 'href', field: 'href' })]) });
  }
  if (!ROUTE_RULES.allowedLayouts.includes(layout)) {
    return Object.freeze({ ok: false, errors: Object.freeze([makeError({ code: 'unsupported_layout', message: 'Unsupported layout: ' + safeLabel(layout), path: 'layout', field: 'layout' })]) });
  }
  if (href.includes('?') || href.includes('#')) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({
        code: 'route_query_or_hash_forbidden',
        message: 'Internal route links must not include query strings or hashes: ' + safeLabel(href),
        path: 'href',
        field: 'href'
      })])
    });
  }
  if (href.includes('..') || href.includes('\\') || href.includes('%')) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({
        code: 'unsafe_route_path',
        message: 'Internal route links must not contain traversal, backslashes or percent-encoding: ' + safeLabel(href),
        path: 'href',
        field: 'href'
      })])
    });
  }
  const route = ROUTES.find(entry =>
    entry.urlPath === href || entry.urlAliases.includes(href)
  );
  if (!route) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({
        code: 'route_not_allowlisted',
        message: 'Route is not in the static allowlist: ' + safeLabel(href),
        path: 'href',
        field: 'href',
        hint: 'Allowed routes: ' + ROUTE_RULES.allowedUrlPaths.join(', ')
      })])
    });
  }
  const emitted = ROUTE_RULES.outputsByLayout[layout].includes(route.filePath);
  if (!emitted) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeError({
        code: 'route_not_emitted',
        message: 'Route ' + route.urlPath + ' is not emitted by layout ' + layout + ' (only ' +
          ROUTE_RULES.outputsByLayout[layout].join(', ') + ' are emitted)',
        path: 'href',
        field: 'href',
        page: route.page
      })])
    });
  }
  return Object.freeze({
    ok: true,
    href,
    routeId: route.id,
    page: route.page,
    canonicalUrlPath: route.urlPath,
    filePath: route.filePath,
    aliasUsed: href !== route.urlPath,
    errors: Object.freeze([])
  });
}

export function validateInternalLink(href, {
  spec = null,
  plan = null,
  layout = null,
  currentPage = 'index',
  allowMailto = false,
  requireAnchor = true,
  context = {}
} = {}) {
  const errors = [];
  let resolvedLayout = layout ?? (spec && typeof spec.layout === 'string' ? spec.layout : null) ??
    (plan && typeof plan.layout === 'string' ? plan.layout : 'single-page');
  if (!ROUTE_RULES.allowedLayouts.includes(resolvedLayout)) {
    resolvedLayout = null;
  }
  const ctx = isPlainObject(context) ? context : {};
  const push = (code, message, field = 'href', hint = null, pageOverride = undefined) => {
    const resolvedField = typeof ctx.field === 'string' && ctx.field.length > 0
      ? ctx.field
      : (typeof field === 'string' && field.length > 0 ? field : 'href');
    const resolvedPath = typeof ctx.path === 'string' && ctx.path.length > 0
      ? ctx.path
      : (resolvedField === 'href' ? 'href' : resolvedField);
    errors.push(makeError({
      code,
      message,
      path: resolvedPath,
      field: resolvedField,
      page: pageOverride !== undefined ? pageOverride : (ctx.page ?? null),
      moduleIndex: ctx.moduleIndex ?? null,
      moduleId: ctx.moduleId ?? null,
      hint
    }));
  };
  const resultBase = extra => Object.freeze({
    schema: LINK_RESULT_SCHEMA,
    version: LINK_RESULT_VERSION,
    ok: errors.length === 0,
    href: typeof href === 'string' && scanSecrets(href).length === 0 ? href : null,
    kind: extra.kind ?? null,
    normalized: extra.normalized ?? null,
    targetPage: extra.targetPage ?? null,
    routeId: extra.routeId ?? null,
    anchorId: extra.anchorId ?? null,
    aliasUsed: extra.aliasUsed ?? false,
    errors: Object.freeze(errors)
  });

  if (typeof href !== 'string' || href.length === 0) {
    push('invalid_link', 'Internal link must be a non-empty string');
    return resultBase({});
  }
  if (href.length > 2048) push('link_too_long', 'Internal link exceeds 2048 characters');
  if (/[\s\u0000-\u001f\u007f<>"'\\]/.test(href)) {
    push('invalid_link_characters', 'Internal link contains whitespace, control or forbidden characters');
  }
  if (scanSecrets(href).length > 0) {
    push('secret_detected', 'Secret-like value rejected in internal link');
    return resultBase({});
  }
  if (!resolvedLayout) {
    push('unsupported_layout', 'Internal link validation requires a supported layout');
    return resultBase({});
  }
  if (!PAGE_IDS.includes(currentPage)) {
    push('unknown_page', 'Source page must be one of: ' + PAGE_IDS.join(', '));
    return resultBase({});
  }
  const emittedPages = ROUTE_RULES.outputsByLayout[resolvedLayout].map(filePath =>
    ROUTES.find(route => route.filePath === filePath)?.page
  );
  if (!emittedPages.includes(currentPage)) {
    push('page_not_emitted', 'Source page ' + safeLabel(currentPage) + ' is not emitted by layout ' + resolvedLayout);
    return resultBase({});
  }
  if (errors.length > 0) return resultBase({});

  if (href.startsWith('#')) {
    if (href === '#main') {
      return resultBase({
        kind: 'fragment',
        normalized: '#main',
        targetPage: currentPage,
        anchorId: 'main'
      });
    }
    if (!FRAGMENT_PATTERN.test(href)) {
      push('invalid_fragment', 'Fragment must be #main or #lo-<12 lowercase hex>');
      return resultBase({ kind: 'fragment' });
    }
    const anchorId = href.slice(1);
    if (requireAnchor) {
      if (!plan || typeof plan !== 'object') {
        push(
          'fragment_anchor_unresolved',
          'Fragment ' + href + ' must be verified against derived instance IDs; supply an instance plan',
          'href',
          'Build an instance plan with a runtime scopeKey before validating #lo- fragments.'
        );
        return resultBase({ kind: 'fragment', anchorId });
      }
      const anchors = pageAnchorIds(plan);
      const allowed = anchors[currentPage];
      if (!Array.isArray(allowed)) {
        push('page_not_emitted', 'Instance plan has no anchors for page ' + currentPage, 'href');
        return resultBase({ kind: 'fragment', anchorId });
      }
      if (!allowed.includes(anchorId)) {
        push(
          'fragment_anchor_not_found',
          'Fragment ' + href + ' does not match any derived instance ID on page ' + currentPage,
          'href'
        );
        return resultBase({ kind: 'fragment', anchorId });
      }
    }
    return resultBase({
      kind: 'fragment',
      normalized: href,
      targetPage: currentPage,
      anchorId
    });
  }

  if (href.startsWith('mailto:')) {
    if (!allowMailto) {
      push('mailto_not_allowed', 'mailto links are only allowed where the caller permits a validated contact email');
      return resultBase({ kind: 'mailto' });
    }
    const checked = validateUrl(href, { kind: 'mailto', path: 'href' });
    for (const entry of checked.errors) push(entry.code, entry.message, 'href');
    if (!checked.ok) return resultBase({ kind: 'mailto' });
    return resultBase({
      kind: 'mailto',
      normalized: href,
      targetPage: null
    });
  }

  if (href.startsWith('//')) {
    push('external_link_not_allowed', 'Protocol-relative external links are not allowed');
    return resultBase({ kind: 'external' });
  }
  const scheme = SCHEME_PATTERN.exec(href);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name === 'http' || name === 'https') {
      push('external_link_not_allowed', 'External ' + name + ' links are not allowed in generated designs');
    } else {
      push('forbidden_scheme', 'Forbidden link scheme: ' + safeLabel(name));
    }
    return resultBase({ kind: 'external' });
  }

  if (href.startsWith('/assets/') || href.includes('/assets/')) {
    push(
      'assets_disabled',
      'Asset link references are refused: the asset pipeline is disabled pending an owner-approved asset contract'
    );
    return resultBase({ kind: 'asset' });
  }
  if (!href.startsWith('/')) {
    push('route_not_allowlisted', 'Internal links must be root-relative allowlisted routes, #fragments or permitted mailto links: ' + safeLabel(href));
    return resultBase({});
  }
  if (href.includes('..') || href.includes('\\') || href.includes('%')) {
    push('unsafe_route_path', 'Internal route links must not contain traversal, backslashes or percent-encoding: ' + safeLabel(href));
    return resultBase({});
  }
  const routeResult = resolveRoute(href, { layout: resolvedLayout });
  if (!routeResult.ok) {
    for (const entry of routeResult.errors) {
      push(entry.code, entry.message, 'href', entry.hint ?? null);
    }
    return resultBase({ kind: 'route' });
  }
  return resultBase({
    kind: 'route',
    normalized: routeResult.canonicalUrlPath,
    targetPage: routeResult.page,
    routeId: routeResult.routeId,
    aliasUsed: routeResult.aliasUsed
  });
}

export function validateLinkSet(links, {
  spec = null,
  plan = null,
  layout = null,
  basePath = 'links'
} = {}) {
  const errors = [];
  const results = [];
  if (!Array.isArray(links)) {
    errors.push(makeError({
      code: 'invalid_links',
      message: 'links must be an array of { href, page, field? } entries',
      path: basePath,
      field: 'links',
      page: null
    }));
    return Object.freeze({
      schema: LINK_RESULT_SCHEMA,
      version: LINK_RESULT_VERSION,
      ok: false,
      results: Object.freeze([]),
      errors: Object.freeze(errors)
    });
  }
  links.forEach((entry, index) => {
    const entryPath = basePath + '[' + index + ']';
    if (!isPlainObject(entry)) {
      errors.push(makeError({
        code: 'invalid_link_entry',
        message: 'Link entry must be an object with href and page',
        path: entryPath,
        field: 'link',
        page: null
      }));
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!['href', 'page', 'field', 'allowMailto', 'moduleIndex', 'moduleId', 'path'].includes(key)) {
        errors.push(makeError({
          code: 'unknown_link_field',
          message: 'Unknown link entry field: ' + safeLabel(key),
          path: entryPath + '.' + key,
          field: key,
          page: typeof entry.page === 'string' ? entry.page : null
        }));
      }
    }
    const page = entry.page ?? 'index';
    const field = typeof entry.field === 'string' && entry.field.length > 0 ? entry.field : 'href';
    const result = validateInternalLink(entry.href, {
      spec,
      plan,
      layout,
      currentPage: page,
      allowMailto: entry.allowMailto === true,
      context: {
        page,
        field,
        path: typeof entry.path === 'string' && entry.path.length > 0 ? entry.path : entryPath + '.href',
        moduleIndex: Number.isInteger(entry.moduleIndex) ? entry.moduleIndex : null,
        moduleId: typeof entry.moduleId === 'string' ? entry.moduleId : null
      }
    });
    results.push(result);
    for (const item of result.errors) errors.push(item);
  });
  return Object.freeze({
    schema: LINK_RESULT_SCHEMA,
    version: LINK_RESULT_VERSION,
    ok: errors.length === 0,
    results: Object.freeze(results),
    errors: Object.freeze(errors)
  });
}
