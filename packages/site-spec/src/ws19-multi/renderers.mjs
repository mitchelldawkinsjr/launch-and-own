// WS19 native shell, breadcrumb, collection-index and collection-detail
// renderers (M4 hub #313).
//
// These four renderers own the route surfaces that the frozen WS3 route
// allowlist and WS17 shell renderers cannot link to (/blog/ and generated
// collection detail routes). They emit only WS3-allowlisted tags/classes and
// validated text, use WS4 primitives wherever no extended href is required,
// and derive every link from the generated WS19 route plan or section anchors.
// Pure ESM: no Node built-ins, DOM globals, network or callbacks.

import {
  renderCard,
  renderContainer,
  renderCopy,
  renderGrid,
  renderHeading,
  renderList,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import { escapeHtml, validateSafeText } from '../../../../src/ws3-define/index.mjs';

function safeText(value, maxChars, fallback = '') {
  const raw = typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
  if (!raw) return '';
  const checked = validateSafeText(raw, { allowEmpty: true, maxChars });
  return checked.ok ? checked.value : raw.slice(0, maxChars);
}

function anchorMarkup({ href, label, className = null, ariaCurrent = false }) {
  if (typeof href !== 'string' || !(href.startsWith('/') || href.startsWith('#') || href.startsWith('mailto:'))) {
    throw new Error('WS19 anchor requires a generated root-relative, fragment or mailto href');
  }
  if (/\s|["'<>\\]/.test(href)) {
    throw new Error('WS19 anchor href contains forbidden characters');
  }
  const labelChecked = validateSafeText(label, { allowEmpty: false, minChars: 1, maxChars: 80 });
  if (!labelChecked.ok) throw new Error('WS19 anchor label failed safe-text validation');
  const classAttr = className ? ' class="' + escapeHtml(className) + '"' : '';
  const currentAttr = ariaCurrent ? ' aria-current="page"' : '';
  return '<a' + classAttr + ' href="' + escapeHtml(href) + '"' + currentAttr + '>' +
    escapeHtml(labelChecked.value) + '</a>';
}

function navItemsForRoute({ route, navPages, sectionAnchors, layout }) {
  if (layout === 'multi-page' && Array.isArray(navPages) && navPages.length > 0) {
    return navPages.map(entry => ({
      label: safeText(entry.label, 40, 'Page'),
      href: entry.href,
      current: entry.pageId === route.pageId
    }));
  }
  const items = [{ label: 'Home', href: '/', current: route.pageType === 'home' }];
  const anchors = sectionAnchors && typeof sectionAnchors === 'object' ? sectionAnchors : {};
  for (const [key, label] of [
    ['about', 'About'],
    ['services', 'Services'],
    ['blog', 'Blog'],
    ['contact', 'Contact']
  ]) {
    if (typeof anchors[key] === 'string' && anchors[key].startsWith('#')) {
      items.push({ label, href: anchors[key], current: false });
    }
  }
  return items;
}

function navigationLinks(items) {
  return items.map(item => anchorMarkup({
    href: item.href,
    label: item.label,
    ariaCurrent: item.current === true
  })).join('');
}

export function renderWs19Header({ moduleId, props, site, route, navPages, sectionAnchors, layout }) {
  const brand = safeText(props?.name, 80, safeText(site?.name, 80, 'Website'));
  const items = navItemsForRoute({ route, navPages, sectionAnchors, layout });
  const links = navigationLinks(items);
  const centered = moduleId === 'navigation.centered';
  const className = centered ? 'lo-header lo-header-centered' : 'lo-header lo-header-bar';
  const brandLink = '<a class="lo-brand" href="/">' + escapeHtml(brand) + '</a>';
  const inline = '<div class="lo-actions">' + links + '</div>';
  const disclosure = '<details class="lo-card"><summary>Menu</summary>' +
    '<div class="lo-stack">' + links + '</div></details>';
  const navBody = brandLink + inline + disclosure;
  const navMarkup = '<nav class="lo-nav" aria-label="Main navigation">' + navBody + '</nav>';
  return {
    tag: 'header',
    classes: className.split(' '),
    html: moduleId === 'navigation.classic'
      ? '<div class="lo-container">' + navMarkup + '</div>'
      : navMarkup
  };
}

function footerGroups({ route, navPages, sectionAnchors, site, layout }) {
  const groups = [];
  if (layout === 'multi-page' && Array.isArray(navPages) && navPages.length > 0) {
    const links = navPages
      .filter(entry => entry.pageId !== route.pageId)
      .map(entry => ({
        label: safeText(entry.label, 40, 'Page'),
        href: entry.href
      }));
    if (links.length > 0) groups.push({ label: 'Pages', links });
  } else {
    const anchors = sectionAnchors && typeof sectionAnchors === 'object' ? sectionAnchors : {};
    const links = [];
    for (const [key, label] of [
      ['about', 'About'],
      ['services', 'Services'],
      ['blog', 'Blog'],
      ['contact', 'Contact']
    ]) {
      if (typeof anchors[key] === 'string' && anchors[key].startsWith('#')) {
        links.push({ label, href: anchors[key] });
      }
    }
    if (links.length > 0) groups.push({ label: 'Sections', links });
  }
  const email = typeof site?.contactEmail === 'string' ? site.contactEmail.trim() : '';
  if (email.length > 0) {
    groups.push({
      label: 'Contact',
      links: [{ label: 'Email us', href: 'mailto:' + email }]
    });
  }
  return groups;
}

export function renderWs19Footer({ moduleId, props, site, route, navPages, sectionAnchors, layout }) {
  const brand = safeText(props?.name, 80, safeText(site?.name, 80, 'Website'));
  const groups = footerGroups({ route, navPages, sectionAnchors, site, layout });
  const brandLink = '<a class="lo-brand" href="/">' + escapeHtml(brand) + '</a>';
  const columns = moduleId === 'footer.multi-column';
  if (!columns) {
    const actions = groups.flatMap(group => group.links);
    const actionMarkup = actions.length === 0
      ? ''
      : '<div class="lo-actions">' + actions.map(link => anchorMarkup({
        href: link.href,
        label: link.label,
        className: 'lo-action'
      })).join('') + '</div>';
    return {
      tag: 'footer',
      classes: ['lo-footer', 'lo-footer-minimal'],
      html: brandLink + actionMarkup
    };
  }
  const columnsMarkup = groups.length === 0
    ? ''
    : '<div class="lo-grid">' + groups.map(group =>
      '<div class="lo-stack">' +
      renderHeading({ text: group.label, level: 3 }) +
      '<div class="lo-stack">' +
      group.links.map(link => anchorMarkup({
        href: link.href,
        label: link.label,
        className: 'lo-action'
      })).join('') +
      '</div></div>'
    ).join('') + '</div>';
  return {
    tag: 'footer',
    classes: ['lo-footer', 'lo-footer-columns'],
    html: brandLink + columnsMarkup
  };
}

export function renderWs19Breadcrumbs(trail) {
  if (!Array.isArray(trail) || trail.length === 0) return '';
  const items = trail.map(item => {
    const label = safeText(item.label, 120, 'Page');
    if (item.current === true) {
      return '<li><span aria-current="page">' + escapeHtml(label) + '</span></li>';
    }
    return '<li><a href="' + escapeHtml(item.href) + '">' + escapeHtml(label) + '</a></li>';
  }).join('');
  return '<nav class="lo-nav lo-section" aria-label="Breadcrumb"><ul class="lo-list">' +
    items + '</ul></nav>';
}

export function renderWs19PageHeading(heading) {
  const text = safeText(heading, 120, 'Page');
  return renderContainer({
    classes: ['lo-section'],
    children: renderHeading({ text, level: 1 })
  });
}

export function renderWs19CollectionIndex({ props, entries, collectionRoutes = null }) {
  const collection = props?.collection === 'articles' ? 'articles' : 'services';
  const heading = safeText(
    props?.heading,
    120,
    collection === 'services' ? 'Services' : 'Articles'
  );
  const intro = safeText(props?.intro, 260);
  const layout = props?.layout === 'list' ? 'list' : 'grid';
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (intro) parts.push(renderCopy({ text: intro }));
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) {
    parts.push(renderCopy({ text: 'No entries are available yet.' }));
  } else {
    const cards = list.map(entry => {
      const title = collection === 'services' ? entry.name : entry.title;
      const href = collectionRoutes && typeof collectionRoutes[entry.slug] === 'string'
        ? collectionRoutes[entry.slug]
        : null;
      const children = [];
      if (collection === 'articles') {
        const meta = [entry.date, entry.category, entry.readTime]
          .filter(value => typeof value === 'string' && value.trim().length > 0)
          .join(' · ');
        if (meta) children.push(renderCopy({ text: safeText(meta, 140) }));
      }
      children.push(renderHeading({ text: safeText(title, collection === 'services' ? 80 : 120, 'Entry'), level: 3 }));
      const summary = safeText(entry.summary, 260);
      if (summary) children.push(renderCopy({ text: summary }));
      if (href) {
        children.push('<div class="lo-actions">' + anchorMarkup({
          href,
          label: collection === 'services' ? 'View service' : 'Read article',
          className: 'lo-action'
        }) + '</div>');
      }
      return renderCard({ children: children.join('') });
    }).join('');
    parts.push(layout === 'list' ? renderStack({ children: cards }) : renderGrid({ children: cards }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export function renderWs19CollectionDetail({ route, collection, entry }) {
  if (!entry) throw new Error('WS19 collection detail renderer requires a collection entry');
  const parts = [];
  if (route.pageType === 'service-detail') {
    parts.push(renderHeading({ text: safeText(entry.name, 80, 'Service'), level: 1 }));
    parts.push(renderCopy({ text: safeText(entry.summary, 260) }));
    parts.push(renderProse({ text: safeText(entry.body, 650) }));
    if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
      parts.push(renderList({ items: entry.highlights.map(item => safeText(item, 100)).filter(Boolean) }));
    }
  } else {
    const meta = [entry.date, entry.category, entry.author, entry.readTime]
      .filter(value => typeof value === 'string' && value.trim().length > 0)
      .join(' · ');
    if (meta) parts.push(renderCopy({ text: safeText(meta, 200) }));
    parts.push(renderHeading({ text: safeText(entry.title, 120, 'Article'), level: 1 }));
    parts.push(renderCopy({ text: safeText(entry.summary, 260) }));
    parts.push(renderProse({ text: safeText(entry.body, 650) }));
  }
  return {
    tag: 'article',
    classes: ['lo-section', 'lo-stack'],
    html: parts.join('')
  };
}
