// WS17 per-module isolated rendering (M3 hub #313, work thread #361).
//
// Renders one reconciled variant in isolation using the owning slice renderer
// and style builder, wraps it in a derived scope/document scaffold, and checks
// the WS3 rendered HTML contract and WS2 scoped CSS contract. No templates are
// copied: every variant calls its live slice renderer and CSS builder.

import {
  deriveInstanceId,
  scopeSelector,
  sha256Hex,
  validateInstanceId,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';
import {
  TURNSTILE_SCRIPT_TAG,
  escapeHtml,
  utf8ByteLength,
  validateClassTokens,
  validateNoSecrets,
  validateRenderedHtml
} from '../../../../src/ws3-define/index.mjs';
import {
  generateScopedCss,
  renderMedia,
  resolveAppearance
} from '../../design-system/index.mjs';
import {
  ws12,
  ws13,
  ws15,
  ws16
} from './repository.mjs';
import {
  WS17_ERROR_SCHEMA,
  WS17_ERROR_VERSION,
  WS17_ISOLATION,
  WS17_PRESET_APPEARANCES,
  WS17_RENDER_RESULT_SCHEMA,
  WS17_RENDER_RESULT_VERSION
} from './contract.mjs';
import {
  WS17_LIBRARY_BY_ID,
  getWs17Descriptor,
  getWs17Renderer,
  isWs17ModuleId,
  validateWs17ModuleProps
} from './registry.mjs';
import {
  getWs17StyleContribution
} from './styles.mjs';

export class Ws17RegistryError extends Error {
  constructor(code, message, errors = []) {
    super(message);
    this.name = 'Ws17RegistryError';
    this.code = code;
    this.schema = WS17_ERROR_SCHEMA;
    this.version = WS17_ERROR_VERSION;
    this.errors = Object.freeze([...errors]);
  }
}

function fail(code, message, errors = []) {
  throw new Ws17RegistryError(code, message, errors);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function presetDefaults(preset) {
  const entry = WS17_PRESET_APPEARANCES.find(item => item.preset === preset);
  return entry ?? null;
}

export function isolatedSlotFor(moduleId) {
  const descriptor = getWs17Descriptor(moduleId);
  if (!descriptor) return null;
  if (descriptor.kind === 'shell') return descriptor.shellSlot;
  return WS17_ISOLATION.contentSlot;
}

export function buildIsolatedContext(fixtureCase, {
  contactForm = null
} = {}) {
  const moduleId = fixtureCase?.moduleId;
  const descriptor = getWs17Descriptor(moduleId);
  if (!descriptor) {
    fail('unknown_module_id', 'Module is not part of the WS17 reconciled registry: ' + String(moduleId));
  }
  const preset = fixtureCase.preset ?? 'fieldnote';
  const presetEntry = presetDefaults(preset);
  if (!presetEntry) {
    fail('unknown_preset', 'Isolated rendering requires preset fieldnote or signal: ' + String(preset));
  }
  const colorMode = fixtureCase.colorMode ?? presetEntry.colorMode;
  const density = fixtureCase.density ?? presetEntry.density;
  let appearance;
  try {
    appearance = resolveAppearance({ preset, colorMode, density });
  } catch (error) {
    fail(
      typeof error?.code === 'string' ? error.code : 'invalid_appearance',
      error instanceof Error ? error.message : 'Invalid appearance'
    );
  }
  const normalized = {
    ...WS17_ISOLATION.normalized,
    services: [...WS17_ISOLATION.normalized.services],
    preset,
    colorMode,
    density,
    layout: 'multi-page'
  };
  for (const [fieldName, field] of Object.entries(descriptor.propSchema.fields)) {
    if (typeof field.source !== 'string' || !field.source.startsWith('spec.')) continue;
    const sourceName = field.source.slice('spec.'.length);
    if (fixtureCase.props && Object.hasOwn(fixtureCase.props, fieldName)) {
      normalized[sourceName] = fixtureCase.props[fieldName];
    }
  }
  const pages = [
    { page: 'index', path: 'public/index.html', urlPath: '/' },
    { page: 'about', path: 'public/about/index.html', urlPath: '/about/' },
    { page: 'services', path: 'public/services/index.html', urlPath: '/services/' },
    { page: 'contact', path: 'public/contact/index.html', urlPath: '/contact/' }
  ];
  const navPages = [
    { page: 'index', label: 'Home', href: '/' },
    { page: 'about', label: 'About', href: '/about/' },
    { page: 'services', label: 'Services', href: '/services/' },
    { page: 'contact', label: 'Contact', href: '/contact/' }
  ];
  const email = typeof normalized.contactEmail === 'string' && normalized.contactEmail.length > 0
    ? normalized.contactEmail
    : null;
  const destinations = {
    homeHref: '/',
    emailHref: email ? 'mailto:' + email : null,
    pageHrefs: Object.fromEntries(pages.map(entry => [entry.page, entry.urlPath])),
    servicesPageHref: '/services/',
    contactPageHref: '/contact/',
    contactAnchorHref: null,
    contactActionHref: email ? 'mailto:' + email : '/contact/'
  };
  return {
    descriptor,
    normalized,
    appearance,
    context: {
      spec: normalized,
      normalized,
      props: fixtureCase.props ?? {},
      moduleId,
      family: descriptor.family,
      variant: descriptor.variant,
      kind: descriptor.kind,
      page: 'index',
      layout: 'multi-page',
      preset,
      colorMode,
      density,
      appearance,
      metadata: {
        heading: typeof fixtureCase.props?.heading === 'string' && fixtureCase.props.heading.length > 0
          ? fixtureCase.props.heading
          : 'Isolated fixture page'
      },
      navPages,
      pages,
      destinations,
      sectionAnchors: {},
      hasHero: false,
      ownsH1: moduleId === 'page-introduction.breadcrumb-banner',
      contactForm: contactForm ?? null,
      media(mediaOptions = {}) {
        return renderMedia(mediaOptions);
      }
    }
  };
}

function buildSupplementalCss({ moduleId, library, rootId, instanceId, props }) {
  if (library === 'ws12-shell') {
    return ws12.buildWs12SupplementalCss({ instanceId: rootId });
  }
  if (library === 'ws13-service') {
    return ws13.buildWs13SupplementalCss({ instanceId: rootId, variantIds: [moduleId] });
  }
  if (library === 'ws15-conversion') {
    return ws15.buildWs15SupplementalCss({
      rootInstanceId: rootId,
      modules: [{ moduleId, instanceId, props }]
    });
  }
  if (library === 'ws16-people') {
    return ws16.buildWs16StyleCss({
      rootId,
      modules: [{ moduleId, instanceId }]
    });
  }
  return '';
}

export function buildIsolatedCss({
  moduleId,
  library = WS17_LIBRARY_BY_ID[moduleId],
  appearance,
  rootId,
  instanceId,
  props = {}
}) {
  if (!appearance || typeof appearance !== 'object') {
    fail('invalid_appearance', 'Isolated CSS generation requires a resolved appearance');
  }
  if (!validateInstanceId(rootId) || !validateInstanceId(instanceId)) {
    fail('invalid_instance_id', 'Isolated CSS requires derived lo-<12 hex> root and module instance ids');
  }
  const baseCss = generateScopedCss({ appearance, instanceId: rootId });
  const supplemental = buildSupplementalCss({ moduleId, library, rootId, instanceId, props });
  const css = supplemental.length > 0 ? baseCss + '\n' + supplemental : baseCss;
  const cssCheck = validateScopedCss(css, {
    instanceId: rootId,
    allowedVars: appearance.cssVars
  });
  if (!cssCheck.ok) {
    fail('invalid_scoped_css', 'Isolated CSS failed WS2 validateScopedCss: ' + cssCheck.errors.join(', '), cssCheck.errors.map(code => ({
      code: 'invalid_scoped_css',
      path: 'css',
      message: String(code)
    })));
  }
  const style = getWs17StyleContribution(moduleId);
  for (const marker of style?.markers ?? []) {
    if (!css.includes(marker)) {
      fail('missing_style_marker', 'Isolated CSS is missing marker ' + marker + ' for ' + moduleId);
    }
  }
  return { css, supplemental, style, cssCheck };
}

function moduleSkeleton(html) {
  const tokens = [];
  for (const match of html.matchAll(/<([a-z][a-z0-9-]*)((?:\s+[^<>]*?)?)>/gi)) {
    const tag = match[1].toLowerCase();
    const attrs = match[2] ?? '';
    const classMatch = attrs.match(/\bclass="([^"]*)"/);
    const classes = classMatch
      ? [...new Set(classMatch[1].split(/\s+/).filter(Boolean))].sort()
      : [];
    const role = attrs.match(/\brole="([^"]*)"/);
    const ariaCurrent = attrs.match(/\baria-current="([^"]*)"/);
    const type = attrs.match(/\btype="([^"]*)"/);
    const parts = [tag + (classes.length > 0 ? '.' + classes.join('.') : '')];
    if (role) parts.push('role=' + role[1]);
    if (ariaCurrent) parts.push('aria=' + ariaCurrent[1]);
    if (type) parts.push('type=' + type[1]);
    tokens.push(parts.join('|'));
  }
  return tokens.join('>');
}

function wrapModule(moduleId, descriptor, instanceId, result) {
  if (!isPlainObject(result) || typeof result.html !== 'string') {
    fail('invalid_renderer_result', 'Variant renderer must return { tag, classes, html }', [{
      code: 'invalid_renderer_result',
      path: moduleId,
      message: 'Variant renderer must return { tag, classes, html }'
    }]);
  }
  const expectedTags = descriptor.kind === 'shell'
    ? (descriptor.shellSlot === 'header' ? ['header'] : ['footer'])
    : ['section', 'article'];
  if (typeof result.tag !== 'string' || !expectedTags.includes(result.tag)) {
    fail('invalid_renderer_tag', 'Variant renderer returned a disallowed tag for ' + moduleId, [{
      code: 'invalid_renderer_tag',
      path: moduleId,
      message: 'Expected tag ' + expectedTags.join(' or ') + ' but received ' + String(result.tag)
    }]);
  }
  const classes = Array.isArray(result.classes) ? result.classes : [];
  const classCheck = validateClassTokens(classes, { path: 'classes' });
  if (!classCheck.ok) {
    fail('invalid_renderer_classes', 'Variant renderer returned classes outside the closed allowlist', classCheck.errors);
  }
  const isShell = descriptor.kind === 'shell';
  const idAttr = isShell ? '' : ' id="' + escapeHtml(instanceId) + '"';
  const classAttr = classCheck.classes.length > 0
    ? ' class="' + escapeHtml(classCheck.classes.join(' ')) + '"'
    : '';
  const wrapped = '<' + result.tag + idAttr + classAttr +
    ' data-lo-scope="' + escapeHtml(instanceId) + '">' + result.html + '</' + result.tag + '>';
  return { wrapped, classes: classCheck.classes };
}

function buildDocument({ rootId, css, moduleMarkup, descriptor, hasForm }) {
  const hasH1 = /<h1\b/i.test(moduleMarkup);
  const scaffoldH1 = '<h1 class="lo-heading">Isolated module fixture</h1>';
  let body;
  if (descriptor.kind === 'shell' && descriptor.shellSlot === 'header') {
    body = moduleMarkup +
      '<main id="main" class="lo-main">' + scaffoldH1 + '</main>' +
      '<footer class="lo-footer"></footer>';
  } else if (descriptor.kind === 'shell' && descriptor.shellSlot === 'footer') {
    body = '<header class="lo-header">' + scaffoldH1 + '</header>' +
      '<main id="main" class="lo-main"></main>' + moduleMarkup;
  } else {
    const headerInner = hasH1
      ? '<p class="lo-copy">Isolated module fixture</p>'
      : scaffoldH1;
    body = '<header class="lo-header">' + headerInner + '</header>' +
      '<main id="main" class="lo-main">' + moduleMarkup + '</main>' +
      '<footer class="lo-footer"></footer>';
  }
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="description" content="Isolated WS17 module fixture">',
    '<title>Isolated WS17 module fixture</title>',
    '<style>' + css + '</style>',
    '</head>',
    '<body>',
    '<div class="lo-root" data-lo-scope="' + escapeHtml(rootId) + '">',
    body,
    '</div>',
    ...(hasForm ? [TURNSTILE_SCRIPT_TAG] : []),
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

export function renderIsolatedModule(input, options = {}) {
  if (!isPlainObject(input)) {
    fail('invalid_fixture', 'renderIsolatedModule expects a fixture case object');
  }
  const moduleId = input.moduleId ?? input.id;
  if (!isWs17ModuleId(moduleId)) {
    fail('unknown_module_id', 'Module is not part of the WS17 reconciled registry: ' + String(moduleId));
  }
  const descriptor = getWs17Descriptor(moduleId);
  const renderer = getWs17Renderer(moduleId);
  if (typeof renderer !== 'function') {
    fail('unknown_renderer', 'No live slice renderer is registered for ' + moduleId);
  }
  const props = input.props ?? {};
  if (!isPlainObject(props)) {
    fail('invalid_module_props', 'Module props must be an object for ' + moduleId, [{
      code: 'props_invalid_type',
      path: 'props',
      message: 'Module props must be an object'
    }]);
  }
  const checked = validateWs17ModuleProps(moduleId, props, { path: 'props' });
  if (!checked.ok) {
    fail('invalid_module_props', 'Module props failed validation for ' + moduleId, checked.errors);
  }
  const scopeKey = options.scopeKey ?? input.scopeKey ?? WS17_ISOLATION.scopeKey;
  let rootId;
  let instanceId;
  try {
    rootId = deriveInstanceId({ scopeKey, slot: WS17_ISOLATION.rootSlot, moduleId: '' });
    instanceId = deriveInstanceId({ scopeKey, slot: isolatedSlotFor(moduleId), moduleId });
  } catch (error) {
    fail('invalid_scope_key', error instanceof Error ? error.message : 'Invalid scope key');
  }
  const { context, appearance } = buildIsolatedContext({
    ...input,
    moduleId,
    props
  }, { contactForm: options.contactForm ?? null });
  context.instanceId = instanceId;
  context.rootId = rootId;
  let rendered;
  try {
    rendered = renderer(context);
  } catch (error) {
    fail(
      typeof error?.code === 'string' ? error.code : 'module_render_failed',
      error instanceof Error ? error.message : 'Variant renderer failed for ' + moduleId,
      [{
        code: typeof error?.code === 'string' ? error.code : 'module_render_failed',
        path: 'props',
        message: error instanceof Error ? error.message : 'Variant renderer failed'
      }]
    );
  }
  const { wrapped, classes } = wrapModule(moduleId, descriptor, instanceId, rendered);
  const { css, supplemental, style, cssCheck } = buildIsolatedCss({
    moduleId,
    library: WS17_LIBRARY_BY_ID[moduleId],
    appearance,
    rootId,
    instanceId,
    props: checked.values ?? props
  });
  const hasForm = /<form\b/i.test(wrapped);
  const html = buildDocument({
    rootId,
    css,
    moduleMarkup: wrapped,
    descriptor,
    hasForm
  });
  const htmlCheck = validateRenderedHtml(html, {
    contactForm: hasForm ? context.contactForm : false,
    requireCsp: false,
    maxBytes: 32768
  });
  if (!htmlCheck.ok) {
    fail(
      'render_contract_failed',
      'Isolated HTML failed WS3 validateRenderedHtml for ' + moduleId + ': ' +
        htmlCheck.errors.map(entry => entry.code).slice(0, 5).join(', '),
      htmlCheck.errors
    );
  }
  const secretCheck = validateNoSecrets(html, { path: 'html' });
  if (!secretCheck.ok) {
    fail('secret_detected', 'Isolated output contains a secret-like value', secretCheck.errors);
  }
  if (html.includes(scopeKey)) {
    fail('scope_key_leak', 'Isolated output must not contain the scopeKey');
  }
  const skeleton = moduleSkeleton(wrapped);
  const h1Count = (html.match(/<h1\b/g) || []).length;
  const cssHasFocus = css.includes(':focus-visible');
  const cssHasReducedMotion = css.includes('prefers-reduced-motion: reduce');
  const cssHasTouchTarget = css.includes('--lo-density-touch-target');
  const noRemoteAssets = !/<img\b|<picture\b|<video\b|<iframe\b|<link\b|\bsrc\s*=|\burl\s*\(/i.test(html);
  const noScript = !/<script\b/i.test(html) || (hasForm && html.split(TURNSTILE_SCRIPT_TAG).length === 2);
  const checks = Object.freeze({
    htmlContract: htmlCheck.ok,
    cssContract: cssCheck.ok,
    oneH1: h1Count === 1,
    deterministicIds: validateInstanceId(rootId) && validateInstanceId(instanceId) && rootId !== instanceId,
    scopeIsolation: html.includes('data-lo-scope="' + rootId + '"') &&
      html.includes('data-lo-scope="' + instanceId + '"') &&
      css.includes(scopeSelector(rootId)) &&
      validateScopedCss(css, { instanceId: rootId, allowedVars: appearance.cssVars }).ok,
    focusVisible: cssHasFocus,
    reducedMotion: cssHasReducedMotion,
    touchTarget: cssHasTouchTarget,
    noRemoteAssets,
    noScript,
    noScopeKeyLeak: !html.includes(scopeKey)
  });
  const result = {
    schema: WS17_RENDER_RESULT_SCHEMA,
    version: WS17_RENDER_RESULT_VERSION,
    moduleId,
    library: WS17_LIBRARY_BY_ID[moduleId],
    preset: appearance.preset,
    colorMode: appearance.colorMode,
    density: appearance.density,
    rootId,
    instanceId,
    scopeSelector: scopeSelector(rootId),
    tag: rendered.tag,
    classes: Object.freeze([...classes]),
    html,
    moduleHtml: wrapped,
    css,
    skeleton,
    skeletonDigest: sha256Hex(skeleton),
    checks,
    counts: Object.freeze({
      htmlBytes: utf8ByteLength(html),
      cssBytes: css.length,
      supplementalCssBytes: supplemental.length,
      h1Count,
      elementCount: (wrapped.match(/<[a-z][a-z0-9-]*\b/gi) || []).length
    }),
    style: Object.freeze({
      strategy: style.strategy,
      supplemental: style.supplemental,
      markers: style.markers,
      source: style.source
    })
  };
  return Object.freeze(result);
}
