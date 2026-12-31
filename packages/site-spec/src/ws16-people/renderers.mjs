// WS16 accessible renderers for the five people/editorial variants (M3 hub
// #313, work thread #360).
//
// Renderers use only WS4 accessible primitives and existing WS3-allowlisted
// classes/tags/attributes so rendered HTML passes WS3 validateRenderedHtml.
// They never emit a script, inline event, external URL, image or fabricated
// person/article metadata. Pure ESM.

import { escapeHtml, validateSafeText } from '../../../../src/ws3-define/index.mjs';
import {
  renderActions,
  renderButton,
  renderCard,
  renderColumns,
  renderCopy,
  renderEyebrow,
  renderGrid,
  renderHeading,
  renderList,
  renderMedia,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import { validateInternalLink } from '../ws5-implement/index.mjs';
import { DEFAULT_MODULE_RENDERERS } from '../ws6-implement/index.mjs';

function pick(primary, fallback = '') {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  return '';
}

function bounded(value, maxChars) {
  return Array.from(typeof value === 'string' ? value : '').slice(0, maxChars).join('').trim();
}

function safeText(value, maxChars, fallback = '') {
  const raw = pick(value, fallback);
  if (!raw) return '';
  const checked = validateSafeText(raw, { allowEmpty: true, maxChars });
  return checked.ok ? checked.value : raw.slice(0, maxChars);
}

function mediaMarkup(context, options) {
  if (typeof context.media === 'function') return context.media(options);
  return renderMedia(options);
}

function metadataLine(parts) {
  const values = parts
    .map(part => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean);
  return values.join(' · ');
}

// Validate an article href with the same WS5 internal-link semantics used by
// the slice validator. Missing or invalid destinations never produce anchors.
function safeArticleHref(href, context) {
  if (typeof href !== 'string' || href.length === 0) return null;
  const checked = validateInternalLink(href, {
    layout: context.layout,
    currentPage: context.page,
    requireAnchor: false
  });
  return checked.ok ? checked.normalized : null;
}

function articleLinkMarkup(item, context) {
  const href = safeArticleHref(item.href, context);
  if (!href) return '';
  const label = safeText(pick(item.linkLabel, item.title), 80, item.title);
  if (!label) return '';
  return renderActions({
    children: renderButton({ label, href })
  });
}

const MISSING_NOTE = 'This section is not available yet.';

export function renderTeamPeopleGrid(context) {
  const props = context.props ?? {};
  const heading = safeText(props.heading, 120, 'People');
  const intro = safeText(props.intro, 260);
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (intro) parts.push(renderCopy({ text: intro }));
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    parts.push(renderGrid({
      children: items.map(item => {
        const name = safeText(item.name, 80, 'Team member');
        const role = safeText(item.role, 80);
        const alt = safeText(item.alt, 120, name);
        const attribution = safeText(item.attribution, 80);
        const mediaOptions = { alt, attribution, rights: item.rights ?? 'owned' };
        if (attribution) mediaOptions.caption = attribution;
        const children = [
          mediaMarkup(context, mediaOptions),
          renderHeading({ text: name, level: 3 })
        ];
        if (role) children.push(renderEyebrow(role));
        const bio = safeText(item.bio, 260);
        if (bio) children.push(renderCopy({ text: bio }));
        return renderCard({ children: children.join('') });
      }).join('')
    }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export function renderTeamFeaturedPerson(context) {
  const props = context.props ?? {};
  const heading = safeText(props.heading, 120, 'Featured person');
  const name = safeText(props.name, 80, 'Featured person');
  const role = safeText(props.role, 80);
  const bio = safeText(props.bio, 500);
  const alt = safeText(props.alt, 120, name);
  const attribution = safeText(props.attribution, 80);
  const highlights = Array.isArray(props.highlights) ? props.highlights.filter(entry => typeof entry === 'string' && entry.trim().length > 0) : [];
  const mediaOptions = { alt, attribution, rights: props.rights ?? 'owned' };
  if (attribution) mediaOptions.caption = attribution;
  const copy = [renderHeading({ text: name, level: 3 })];
  if (role) copy.push(renderEyebrow(role));
  if (bio) copy.push(renderProse({ text: bio }));
  if (highlights.length > 0) copy.push(renderList({ items: highlights }));
  const parts = [
    renderHeading({ text: heading, level: 2 }),
    renderColumns({
      children: [
        mediaMarkup(context, mediaOptions),
        renderStack({ children: copy.join('') })
      ].join('')
    })
  ];
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export function renderBlogArticleGrid(context) {
  const props = context.props ?? {};
  const heading = safeText(props.heading, 120, 'Articles');
  const intro = safeText(props.intro, 260);
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (intro) parts.push(renderCopy({ text: intro }));
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    parts.push(renderGrid({
      children: items.map(item => {
        const title = safeText(item.title, 120, 'Article');
        const summary = safeText(item.summary, 260);
        const alt = safeText(item.alt, 120, title);
        const attribution = safeText(item.attribution, 80);
        const meta = metadataLine([
          safeText(item.category, 60),
          safeText(item.date, 40),
          safeText(item.readTime, 40)
        ]);
        const mediaOptions = { alt, attribution, rights: item.rights ?? 'owned' };
        if (attribution) mediaOptions.caption = attribution;
        const children = [mediaMarkup(context, mediaOptions)];
        if (meta) children.push(renderCopy({ text: meta }));
        children.push(renderHeading({ text: title, level: 3 }));
        if (summary) children.push(renderProse({ text: summary }));
        const link = articleLinkMarkup(item, context);
        if (link) children.push(link);
        return renderCard({ children: children.join('') });
      }).join('')
    }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export function renderBlogArticleList(context) {
  const props = context.props ?? {};
  const heading = safeText(props.heading, 120, 'Articles');
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    const entries = items.map(item => {
      const title = safeText(item.title, 120, 'Article');
      const summary = safeText(item.summary, 260);
      const meta = metadataLine([
        safeText(item.date, 40),
        safeText(item.category, 60),
        safeText(item.author, 80)
      ]);
      const children = [
        renderHeading({ text: title, level: 3 }),
        renderProse({ text: summary })
      ];
      if (meta) children.push(renderCopy({ text: meta }));
      const link = articleLinkMarkup(item, context);
      if (link) children.push(link);
      return '<article class="lo-stack">' + children.join('') + '</article>';
    }).join('');
    parts.push(renderStack({ children: entries }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

function pageLabel(page, navPages) {
  if (Array.isArray(navPages)) {
    const entry = navPages.find(item => item && item.page === page);
    if (entry && typeof entry.label === 'string' && entry.label.trim().length > 0) return entry.label.trim();
  }
  const raw = typeof page === 'string' && page.length > 0 ? page : 'Home';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function breadcrumbMarkup(context) {
  const current = typeof context.routePageId === 'string'
    ? context.routePageId
    : (typeof context.page === 'string' ? context.page : 'index');
  let emitted = Array.isArray(context.pages) ? context.pages : [];
  if (emitted.length === 0 && Array.isArray(context.navPages)) {
    emitted = context.navPages.map(entry => ({
      page: entry.page,
      urlPath: entry.href
    }));
  }
  const unique = [];
  const seen = new Set();
  for (const entry of emitted) {
    if (!entry || typeof entry.page !== 'string') continue;
    const key = typeof entry.pageId === 'string' ? entry.pageId : entry.page;
    if (seen.has(key)) continue;
    if (typeof entry.urlPath !== 'string' || !entry.urlPath.startsWith('/')) continue;
    if (entry.urlPath.startsWith('//') || entry.urlPath.includes('..') || entry.urlPath.includes('\\')) continue;
    seen.add(key);
    unique.push({ ...entry, key });
  }
  if (unique.length === 0) return '';
  const currentEntry = unique.find(entry => entry.key === current || entry.page === current);
  if (!currentEntry) return '';
  const home = unique.find(entry => entry.key === 'index' || entry.key === 'home' ||
    entry.page === 'index' || entry.pageId === 'home');
  const trail = [];
  if (home && home.key !== currentEntry.key) {
    trail.push(
      '<li><a href="' + escapeHtml(home.urlPath) + '">' +
      escapeHtml(pageLabel('index', context.navPages)) + '</a></li>'
    );
  }
  const metadataHeading = typeof context.routePageId === 'string' && typeof context.metadata?.heading === 'string'
    ? context.metadata.heading.trim()
    : '';
  const currentLabel = metadataHeading.length > 0
    ? metadataHeading
    : pageLabel(current, context.navPages);
  trail.push(
    '<li><span aria-current="page">' +
    escapeHtml(currentLabel) + '</span></li>'
  );
  return '<nav class="lo-nav" aria-label="Breadcrumb"><ul class="lo-list">' +
    trail.join('') + '</ul></nav>';
}

export function renderBreadcrumbBanner(context) {
  const props = context.props ?? {};
  const normalized = context.normalized ?? {};
  const metadata = context.metadata ?? {};
  const eyebrow = safeText(props.eyebrow, 60);
  const heading = safeText(pick(props.heading, pick(metadata.heading, normalized.name)), 120, 'Page introduction');
  const intro = safeText(props.intro, 260);
  const bannerLabel = safeText(props.bannerLabel, 60);
  const bannerAlt = safeText(props.bannerAlt, 120);
  const hasHero = context.hasHero === true;
  const ownsH1 = context.ownsH1 === undefined ? !hasHero : context.ownsH1 === true;
  const headingLevel = ownsH1 ? 1 : 2;

  const parts = [];
  const breadcrumbs = breadcrumbMarkup(context);
  if (breadcrumbs) parts.push(breadcrumbs);
  const copy = [];
  if (eyebrow) copy.push(renderEyebrow(eyebrow));
  copy.push(renderHeading({ text: heading, level: headingLevel }));
  if (intro) copy.push(renderCopy({ text: intro }));

  if (bannerAlt) {
    const mediaOptions = { alt: bannerAlt };
    if (bannerLabel) mediaOptions.label = bannerLabel;
    parts.push(renderColumns({
      children: [
        renderStack({ children: copy.join('') }),
        mediaMarkup(context, mediaOptions)
      ].join('')
    }));
  } else {
    parts.push(renderStack({ children: copy.join('') }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export const WS16_MODULE_RENDERERS = Object.freeze({
  'team.people-grid': renderTeamPeopleGrid,
  'team.featured-person': renderTeamFeaturedPerson,
  'blog.article-grid': renderBlogArticleGrid,
  'blog.article-list': renderBlogArticleList,
  'page-introduction.breadcrumb-banner': renderBreadcrumbBanner
});

export const WS16_RENDERER_IDS = Object.freeze(Object.keys(WS16_MODULE_RENDERERS));

export const WS16_DEFAULT_RENDERERS = Object.freeze({
  ...DEFAULT_MODULE_RENDERERS,
  ...WS16_MODULE_RENDERERS
});

export const WS16_DEFAULT_RENDERER_IDS = Object.freeze(Object.keys(WS16_DEFAULT_RENDERERS));

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveRendererRegistry(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS16_DEFAULT_RENDERERS)) {
    resolved[id] = renderer;
  }
  if (overrides !== undefined) {
    let entries;
    if (overrides instanceof Map) entries = [...overrides.entries()];
    else if (isPlainObject(overrides)) entries = Object.entries(overrides);
    else throw new TypeError('renderers must be a Map or plain object of moduleId -> function');
    for (const [id, renderer] of entries) {
      if (typeof id !== 'string' || id.length === 0 || typeof renderer !== 'function') {
        throw new TypeError('Each renderer entry must map a non-empty module id to a function');
      }
      resolved[id] = renderer;
    }
  }
  return Object.freeze(resolved);
}
