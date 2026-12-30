// WS12 original shell and hero renderers (M3 hub #313, work thread #356).
//
// Five renderers output only frozen WS3-allowlisted tags, classes and
// attributes inside the WS12 instance wrapper:
//   navigation.centered, navigation.overlay, footer.multi-column,
//   hero.centered, hero.slider.
// All copy is validated/escaped; all URLs are validated; no scripts, inline
// styles, raw HTML, remote assets, callbacks or fabricated business facts.
// The slider is manual-only: it never autoplays, never loops or advances by
// timer and never emits a fake pause control. Pure ESM.

import {
  renderBrand,
  renderButton,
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
import {
  sha256Hex,
  validateInstanceId
} from '../../../../src/ws2-define/index.mjs';
import { WS12_VARIANT_IDS, WS12_VARIANT_SET } from './contract.mjs';

function truncate(value, maxChars) {
  if (typeof value !== 'string') return '';
  return Array.from(value).slice(0, maxChars).join('').trim();
}

function pick(primary, fallback = '') {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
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
  const checked = validateUrl(value, { path, kind });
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

function mailtoHref(value, path) {
  return safeUrl(value, { path, kind: 'mailto' });
}

function mediaAlt(context) {
  const name = pick(context.props?.name, context.normalized?.name) || 'this business';
  return truncate('Local responsive visual band for ' + name, 120);
}

function mediaCaption(context) {
  const name = pick(context.props?.name, context.normalized?.name) || 'this business';
  return truncate('A local CSS-only visual band for ' + name + '.', 650);
}

export function heroSlideAnchorId(instanceId, index) {
  if (!validateInstanceId(instanceId)) {
    const error = new Error('Slide anchors require a valid derived instance id');
    error.code = 'invalid_instance_id';
    throw error;
  }
  if (!Number.isInteger(index) || index < 0 || index > 99) {
    const error = new Error('Slide index must be a non-negative integer');
    error.code = 'invalid_slide_index';
    throw error;
  }
  const seed = 'launch-and-own/ws12-hero-slide/v1\n' + instanceId + '\n' + index;
  let candidate = 'lo-' + sha256Hex(seed).slice(0, 12);
  if (candidate === instanceId) {
    candidate = 'lo-' + sha256Hex(seed + '\nalt').slice(0, 12);
  }
  return candidate;
}

function resolveSectionAnchors(context) {
  const anchors = context.sectionAnchors && typeof context.sectionAnchors === 'object'
    ? context.sectionAnchors
    : {};
  const resolved = {};
  for (const key of ['about', 'services', 'contact']) {
    if (typeof anchors[key] === 'string' && anchors[key].length > 0) resolved[key] = anchors[key];
  }
  return resolved;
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
  if (anchors.contact) {
    items.push({ label: 'Contact', href: fragmentHref(anchors.contact, 'sectionAnchors.contact'), current: false });
  }
  return items;
}

function navigationLinksMarkup(items) {
  return items.map(item => {
    const current = item.current ? ' aria-current="page"' : '';
    return '<a href="' + escapeHtml(item.href) + '"' + current + '>' + escapeHtml(item.label) + '</a>';
  }).join('');
}

function navigationMarkup(context, { centered }) {
  const name = requireSafeText(pick(context.props?.name, context.normalized?.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80,
    allowEmpty: false
  });
  const items = navigationItems(context);
  const links = navigationLinksMarkup(items);
  const inline = '<div class="lo-actions">' + links + '</div>';
  const disclosure = '<details class="lo-card"><summary>Menu</summary>' +
    '<div class="lo-stack">' + links + '</div></details>';
  return {
    tag: 'header',
    classes: centered ? ['lo-header', 'lo-header-centered'] : ['lo-header', 'lo-header-bar'],
    html: '<nav class="lo-nav" aria-label="Main navigation">' +
      renderBrand({ text: name, href: '/' }) + inline + disclosure +
      '</nav>'
  };
}

export function renderNavigationCentered(context) {
  return navigationMarkup(context, { centered: true });
}

export function renderNavigationOverlay(context) {
  return navigationMarkup(context, { centered: false });
}

function footerGroups(context) {
  const layout = context.layout;
  const pages = Array.isArray(context.navPages) ? context.navPages : [];
  const groups = [];
  if (layout === 'multi-page' && pages.length > 0) {
    const links = pages
      .filter(entry => entry.page !== context.page)
      .map((entry, index) => ({
        label: requireSafeText(entry.label, { path: 'footerPages[' + index + '].label', maxChars: 40 }),
        href: routeHref(entry.href, 'footerPages[' + index + '].href')
      }));
    if (links.length > 0) groups.push({ label: 'Pages', links });
  }
  const anchors = resolveSectionAnchors(context);
  const sectionLinks = [];
  if (anchors.about) sectionLinks.push({ label: 'About', href: fragmentHref(anchors.about, 'sectionAnchors.about') });
  if (anchors.services) sectionLinks.push({ label: 'Services', href: fragmentHref(anchors.services, 'sectionAnchors.services') });
  if (anchors.contact) sectionLinks.push({ label: 'Contact', href: fragmentHref(anchors.contact, 'sectionAnchors.contact') });
  if (sectionLinks.length > 0) groups.push({ label: 'Sections', links: sectionLinks });

  const email = typeof context.normalized?.contactEmail === 'string'
    ? context.normalized.contactEmail.trim()
    : '';
  if (email.length > 0) {
    const href = mailtoHref('mailto:' + email, 'normalized.contactEmail');
    groups.push({ label: 'Contact', links: [{ label: 'Email us', href }] });
  }
  return groups;
}

export function renderFooterMultiColumn(context) {
  const name = requireSafeText(pick(context.props?.name, context.normalized?.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80,
    allowEmpty: false
  });
  const groups = footerGroups(context);
  const columns = groups.map(group =>
    '<div class="lo-stack">' +
      renderHeading({ text: group.label, level: 3 }) +
      '<div class="lo-stack">' +
        group.links.map(link => renderButton({ label: link.label, href: link.href })).join('') +
      '</div>' +
    '</div>'
  ).join('');
  const columnMarkup = groups.length > 0 ? '<div class="lo-grid">' + columns + '</div>' : '';
  return {
    tag: 'footer',
    classes: ['lo-footer', 'lo-footer-columns'],
    html: renderBrand({ text: name, href: '/' }) + columnMarkup
  };
}

export function renderHeroCentered(context) {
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
    renderEyebrow(name),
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
    label: 'Visual band'
  });
  return {
    tag: 'section',
    classes: ['lo-hero', 'lo-hero-editorial', 'lo-section'],
    html: renderStack({ children: parts.join('') + media })
  };
}

function normalizedSlides(context) {
  const raw = context.props?.slides;
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 4) {
    const error = new Error('hero.slider requires 2-4 validated slides');
    error.code = 'slides_required';
    throw error;
  }
  return raw.map((slide, index) => ({
    title: requireSafeText(slide?.title, { path: 'props.slides[' + index + '].title', minChars: 1, maxChars: 100 }),
    body: requireSafeText(slide?.body, { path: 'props.slides[' + index + '].body', minChars: 1, maxChars: 260 }),
    alt: requireSafeText(slide?.alt, { path: 'props.slides[' + index + '].alt', minChars: 1, maxChars: 120 })
  }));
}

export function renderHeroSlider(context) {
  const slides = normalizedSlides(context);
  const headingText = pick(context.props?.heading, slides[0].title);
  const heading = requireSafeText(headingText, {
    path: 'props.heading',
    minChars: 1,
    maxChars: 120,
    allowEmpty: false
  });
  const introRaw = pick(context.props?.intro, '');
  const intro = introRaw
    ? requireSafeText(introRaw, { path: 'props.intro', minChars: 1, maxChars: 260, allowEmpty: false })
    : '';
  const anchors = slides.map((_, index) => heroSlideAnchorId(context.instanceId, index));
  const pad = value => String(value + 1).padStart(2, '0');

  const jumpControls = '<nav class="lo-actions" aria-label="Hero slide controls">' +
    slides.map((_, index) =>
      '<a class="lo-action" href="#' + anchors[index] + '">Slide ' + pad(index) + '</a>'
    ).join('') +
    '</nav>';

  const parts = [
    renderHeading({ text: heading, level: 1 })
  ];
  if (intro) parts.push(renderCopy({ text: intro }));
  parts.push(jumpControls);

  const slideMarkup = slides.map((slide, index) => {
    const previous = index > 0
      ? '<a class="lo-action" href="#' + anchors[index - 1] + '">Previous slide</a>'
      : '';
    const next = index < slides.length - 1
      ? '<a class="lo-action" href="#' + anchors[index + 1] + '">Next slide</a>'
      : '';
    const controls = previous || next
      ? '<div class="lo-actions">' + previous + next + '</div>'
      : '';
    const media = context.media({
      alt: slide.alt,
      label: 'Slide ' + pad(index)
    });
    return '<article class="lo-card" id="' + anchors[index] + '">' +
      renderEyebrow('Slide ' + pad(index)) +
      renderHeading({ text: slide.title, level: 2 }) +
      renderProse({ text: slide.body }) +
      media +
      controls +
      '</article>';
  }).join('');

  parts.push('<div class="lo-grid">' + slideMarkup + '</div>');
  return {
    tag: 'section',
    classes: ['lo-hero', 'lo-section'],
    html: renderStack({ children: parts.join('') })
  };
}

export const WS12_RENDERERS = Object.freeze({
  'navigation.centered': renderNavigationCentered,
  'navigation.overlay': renderNavigationOverlay,
  'footer.multi-column': renderFooterMultiColumn,
  'hero.centered': renderHeroCentered,
  'hero.slider': renderHeroSlider
});

export const WS12_RENDERER_IDS = Object.freeze(Object.keys(WS12_RENDERERS));

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveRendererRegistry(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS12_RENDERERS)) {
    resolved[id] = renderer;
  }
  if (overrides !== undefined) {
    let entries;
    if (overrides instanceof Map) entries = [...overrides.entries()];
    else if (isPlainObject(overrides)) entries = Object.entries(overrides);
    else throw new TypeError('renderers must be a Map or plain object of WS12 variant id -> function');
    for (const [id, renderer] of entries) {
      if (!WS12_VARIANT_SET.has(id)) {
        throw new TypeError('Renderer override is outside the WS12 variant scope: ' + String(id));
      }
      if (typeof renderer !== 'function') {
        throw new TypeError('Each WS12 renderer override must be a function');
      }
      resolved[id] = renderer;
    }
  }
  return Object.freeze(resolved);
}

export const WS12_VARIANT_IDS_FOR_RENDERERS = WS12_VARIANT_IDS;
