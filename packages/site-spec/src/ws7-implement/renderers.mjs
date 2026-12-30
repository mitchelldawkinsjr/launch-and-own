// WS7 original variant renderers (M2 hub #313, work thread #333).
//
// Five renderers output only frozen WS3-allowlisted tags, classes and
// attributes inside the WS7 instance wrapper:
//   navigation.classic, footer.simple, hero.split, about.split-story,
//   services.icon-grid.
// All copy is validated/escaped; all URLs are validated; no scripts, inline
// styles, raw HTML, remote assets, callbacks or fabricated business facts.
// Pure ESM.

import {
  renderActions,
  renderBrand,
  renderButton,
  renderColumns,
  renderCopy,
  renderEyebrow,
  renderHeading,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import {
  escapeHtml,
  validateSafeText,
  validateUrl
} from '../../../../src/ws3-define/index.mjs';
import { WS7_VARIANT_IDS, WS7_VARIANT_SET } from './contract.mjs';

function truncate(value, maxChars) {
  if (typeof value !== 'string') return '';
  return Array.from(value).slice(0, maxChars).join('').trim();
}

function pick(primary, fallback) {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (Array.isArray(primary) && primary.length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  if (Array.isArray(fallback) && fallback.length > 0) return fallback;
  return '';
}

function requireSafeText(value, { path, minChars = 1, maxChars = 140, allowEmpty = false }) {
  const checked = validateSafeText(value, { path, minChars, maxChars, allowEmpty });
  if (!checked.ok) {
    const first = checked.errors[0];
    const error = new Error(path + ': ' + (first?.message ?? 'Invalid text'));
    error.code = first?.code ?? 'invalid_text';
    throw error;
  }
  return checked.value;
}

function safeUrl(value, { path, kind }) {
  const checked = validateUrl(value, { kind, path });
  if (!checked.ok) {
    const first = checked.errors[0];
    const error = new Error(path + ': ' + (first?.message ?? 'Invalid URL'));
    error.code = first?.code ?? 'invalid_url';
    throw error;
  }
  return checked.value;
}

function routeHref(value, path) {
  return safeUrl(value, { path, kind: 'route' });
}

function fragmentHref(value, path) {
  return safeUrl(value, { path, kind: 'fragment' });
}

function serviceTexts(services) {
  if (!Array.isArray(services) || services.length === 0) {
    const error = new Error('services.icon-grid requires at least one validated service');
    error.code = 'services_required';
    throw error;
  }
  return services.map((service, index) => requireSafeText(service, {
    path: 'services[' + index + ']',
    minChars: 1,
    maxChars: 85,
    allowEmpty: false
  }));
}

function mediaAlt(context) {
  const name = pick(context.props?.name, context.normalized?.name) || 'this business';
  return truncate('Local responsive visual panel for ' + name, 120);
}

function mediaCaption(context) {
  const name = pick(context.props?.name, context.normalized?.name) || 'this business';
  return truncate('A local CSS-only visual panel for ' + name + '.', 650);
}

function resolveSectionAnchors(context) {
  const anchors = context.sectionAnchors && typeof context.sectionAnchors === 'object'
    ? context.sectionAnchors
    : {};
  return {
    about: typeof anchors.about === 'string' ? anchors.about : null,
    services: typeof anchors.services === 'string' ? anchors.services : null
  };
}

function navigationItems(context) {
  const layout = context.layout;
  const pages = Array.isArray(context.navPages) ? context.navPages : [];
  if (layout === 'multi-page' && pages.length > 0) {
    return pages.map((entry, index) => ({
      label: requireSafeText(entry.label, { path: 'navPages[' + index + '].label', maxChars: 40 }),
      href: routeHref(entry.href, 'navPages[' + index + '].href'),
      current: entry.page === context.page
    }));
  }
  const items = [{ label: 'Home', href: '/', current: true }];
  const anchors = resolveSectionAnchors(context);
  if (anchors.about) {
    items.push({ label: 'About', href: fragmentHref(anchors.about, 'sectionAnchors.about'), current: false });
  }
  if (anchors.services) {
    items.push({ label: 'Services', href: fragmentHref(anchors.services, 'sectionAnchors.services'), current: false });
  }
  return items;
}

function footerActions(context) {
  const layout = context.layout;
  const pages = Array.isArray(context.navPages) ? context.navPages : [];
  if (layout === 'multi-page' && pages.length > 0) {
    return pages
      .filter(entry => entry.page !== context.page)
      .map((entry, index) => ({
        label: requireSafeText(entry.label, { path: 'footerPages[' + index + '].label', maxChars: 40 }),
        href: routeHref(entry.href, 'footerPages[' + index + '].href')
      }));
  }
  const anchors = resolveSectionAnchors(context);
  const actions = [];
  if (anchors.about) {
    actions.push({ label: 'About', href: fragmentHref(anchors.about, 'sectionAnchors.about') });
  }
  if (anchors.services) {
    actions.push({ label: 'Services', href: fragmentHref(anchors.services, 'sectionAnchors.services') });
  }
  return actions;
}

export function renderNavigationClassic(context) {
  const name = requireSafeText(pick(context.props?.name, context.normalized?.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80,
    allowEmpty: false
  });
  const items = navigationItems(context);
  const links = items.map(item => {
    const current = item.current ? ' aria-current="page"' : '';
    return '<a href="' + escapeHtml(item.href) + '"' + current + '>' + escapeHtml(item.label) + '</a>';
  }).join('');
  return {
    tag: 'header',
    classes: ['lo-header', 'lo-header-bar'],
    html: '<nav class="lo-nav" aria-label="Main navigation">' +
      renderBrand({ text: name, href: '/' }) + links +
      '</nav>'
  };
}

export function renderFooterSimple(context) {
  const name = requireSafeText(pick(context.props?.name, context.normalized?.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80,
    allowEmpty: false
  });
  const actions = footerActions(context);
  const actionMarkup = actions.length === 0
    ? ''
    : renderActions({
      children: actions.map(action => renderButton({
        label: action.label,
        href: action.href
      })).join('')
    });
  return {
    tag: 'footer',
    classes: ['lo-footer', 'lo-footer-minimal'],
    html: renderBrand({ text: name, href: '/' }) + actionMarkup
  };
}

export function renderHeroSplit(context) {
  const name = requireSafeText(pick(context.props?.name, context.normalized?.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80,
    allowEmpty: false
  });
  const tagline = pick(context.props?.tagline, context.normalized?.tagline) || name;
  const heading = requireSafeText(tagline, {
    path: 'props.tagline',
    minChars: 1,
    maxChars: 140,
    allowEmpty: false
  });
  const about = pick(context.props?.about, context.normalized?.about);
  const parts = [
    renderEyebrow('Welcome'),
    renderHeading({ text: heading, level: 1 })
  ];
  if (about) {
    const copy = requireSafeText(about, {
      path: 'props.about',
      minChars: 1,
      maxChars: 650,
      allowEmpty: false
    });
    parts.push(renderCopy({ text: copy }));
  }
  const media = context.media({
    alt: mediaAlt(context),
    caption: mediaCaption(context),
    label: 'Visual study'
  });
  return {
    tag: 'section',
    classes: ['lo-hero', 'lo-hero-split', 'lo-section'],
    html: renderColumns({
      children: [
        renderStack({ children: parts.join('') }),
        media
      ].join('')
    })
  };
}

export function renderAboutSplitStory(context) {
  const name = requireSafeText(pick(context.props?.name, context.normalized?.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80,
    allowEmpty: false
  });
  const about = pick(context.props?.about, context.normalized?.about);
  const parts = [
    renderEyebrow('Our story'),
    renderHeading({ text: 'About ' + name, level: 2 })
  ];
  if (about) {
    const copy = requireSafeText(about, {
      path: 'props.about',
      minChars: 1,
      maxChars: 650,
      allowEmpty: false
    });
    parts.push(renderProse({ text: copy }));
  }
  const media = context.media({
    alt: mediaAlt(context),
    caption: mediaCaption(context),
    label: 'Story study'
  });
  return {
    tag: 'section',
    classes: ['lo-about', 'lo-about-split', 'lo-section'],
    html: renderColumns({
      children: [
        renderStack({ children: parts.join('') }),
        media
      ].join('')
    })
  };
}

export function renderServicesIconGrid(context) {
  const services = serviceTexts(pick(context.props?.services, context.normalized?.services));
  const cards = services.map((service, index) => {
    const badge = String(index + 1).padStart(2, '0');
    return '<li class="lo-card">' +
      '<span class="lo-eyebrow">' + escapeHtml(badge) + '</span>' +
      '<p class="lo-prose">' + escapeHtml(service) + '</p>' +
      '</li>';
  }).join('');
  return {
    tag: 'section',
    classes: ['lo-services', 'lo-services-grid', 'lo-section'],
    html: [
      renderHeading({ text: 'Services', level: 2 }),
      '<ul class="lo-list lo-grid">' + cards + '</ul>'
    ].join('')
  };
}

export const WS7_RENDERERS = Object.freeze({
  'navigation.classic': renderNavigationClassic,
  'footer.simple': renderFooterSimple,
  'hero.split': renderHeroSplit,
  'about.split-story': renderAboutSplitStory,
  'services.icon-grid': renderServicesIconGrid
});

export const WS7_RENDERER_IDS = Object.freeze(Object.keys(WS7_RENDERERS));

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveVariantRenderers(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS7_RENDERERS)) {
    resolved[id] = renderer;
  }
  if (overrides !== undefined) {
    let entries;
    if (overrides instanceof Map) entries = [...overrides.entries()];
    else if (isPlainObject(overrides)) entries = Object.entries(overrides);
    else throw new TypeError('renderers must be a Map or plain object of WS7 variant id -> function');
    for (const [id, renderer] of entries) {
      if (!WS7_VARIANT_SET.has(id)) {
        throw new TypeError('Renderer override is outside the WS7 variant scope: ' + String(id));
      }
      if (typeof renderer !== 'function') {
        throw new TypeError('Each WS7 renderer override must be a function');
      }
      resolved[id] = renderer;
    }
  }
  return Object.freeze(resolved);
}

export const WS7_VARIANT_IDS_FOR_RENDERERS = WS7_VARIANT_IDS;
