// WS19 page metadata and SEO/canonical/sitemap generation (M4 hub #313).
//
// Every emitted route gets deterministic safe title, description and heading
// derived only from validated spec content and collection entries. Canonical
// URLs, sitemap.xml and robots.txt are emitted only when an explicit strict
// https origin is supplied. Pure ESM: no Node built-ins, network or callbacks.

import {
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  validateSafeText,
  utf8ByteLength
} from '../../../../src/ws3-define/index.mjs';
import {
  buildRobotsTxt,
  buildSitemapXml,
  normalizeCanonicalOrigin,
  truncateText
} from '../ws6-implement/index.mjs';
import {
  WS19_SEO_SCHEMA,
  WS19_SEO_VERSION
} from './contract.mjs';

function checkedMetadataText(value, maxChars, path) {
  const truncated = truncateText(typeof value === 'string' ? value : '', maxChars);
  const checked = validateSafeText(truncated, {
    path,
    allowEmpty: false,
    minChars: 1,
    maxChars
  });
  if (!checked.ok) {
    const error = new Error('Generated WS19 page metadata failed safe-text validation');
    error.code = 'invalid_page_metadata';
    error.errors = checked.errors;
    throw error;
  }
  return checked.value;
}

function listNames(entries) {
  return entries.map(entry =>
    typeof entry.name === 'string' && entry.name.length > 0
      ? entry.name
      : entry.title
  ).filter(value => typeof value === 'string' && value.length > 0);
}

export function buildWs19PageMetadata(model, route) {
  if (!model || !route) throw new TypeError('buildWs19PageMetadata requires a validated model and route');
  const site = model.site;
  const name = site.name;
  const tagline = site.tagline || '';
  const about = site.about || '';
  const contactEmail = site.contactEmail || '';
  const config = (model.pages && model.pages[route.pageType]) || { sections: [] };
  const services = model.collections?.services ?? [];
  const articles = model.collections?.articles ?? [];
  let title;
  let description;
  let heading;
  if (route.pageType === 'home') {
    title = config.title || (tagline ? name + ' | ' + tagline : name);
    description = config.description || about || (tagline ? name + ': ' + tagline : name);
    heading = config.heading || tagline || name;
  } else if (route.pageType === 'about') {
    title = config.title || name + ' | About';
    description = config.description || about || tagline || name;
    heading = config.heading || 'About';
  } else if (route.pageType === 'services') {
    const names = listNames(services);
    title = config.title || name + ' | Services';
    description = config.description || (names.length > 0
      ? 'Services from ' + name + ': ' + names.join(', ')
      : 'Services from ' + name);
    heading = config.heading || 'Services';
  } else if (route.pageType === 'contact') {
    title = config.title || name + ' | Contact';
    description = config.description || (contactEmail
      ? 'Contact ' + name + ' at ' + contactEmail + '.'
      : 'Contact ' + name + '.');
    heading = config.heading || 'Contact';
  } else if (route.pageType === 'blog') {
    const titles = listNames(articles);
    title = config.title || name + ' | Blog';
    description = config.description || (titles.length > 0
      ? 'Articles from ' + name + ': ' + titles.join(', ')
      : 'Articles from ' + name);
    heading = config.heading || 'Blog';
  } else if (route.pageType === 'service-detail') {
    const entry = services.find(item => item.slug === route.slug);
    if (!entry) throw new Error('Missing service entry for route ' + route.urlPath);
    title = entry.name + ' | ' + name;
    description = entry.summary;
    heading = entry.name;
  } else if (route.pageType === 'article-detail') {
    const entry = articles.find(item => item.slug === route.slug);
    if (!entry) throw new Error('Missing article entry for route ' + route.urlPath);
    title = entry.title + ' | ' + name;
    description = entry.summary;
    heading = entry.title;
  } else {
    throw new Error('Unknown WS19 route page type: ' + String(route.pageType));
  }
  return Object.freeze({
    pageId: route.pageId,
    pageType: route.pageType,
    title: checkedMetadataText(title, 120, 'metadata.title'),
    description: checkedMetadataText(description, 200, 'metadata.description'),
    heading: checkedMetadataText(heading, 120, 'metadata.heading')
  });
}

export function buildWs19Seo(model, routePlan, { origin = null } = {}) {
  if (!model || !routePlan || !Array.isArray(routePlan.routes)) {
    throw new TypeError('buildWs19Seo requires a validated model and route plan');
  }
  let normalizedOrigin = null;
  if (origin !== null && origin !== undefined) {
    const checkedOrigin = normalizeCanonicalOrigin(origin);
    if (!checkedOrigin.ok) {
      const error = new Error(checkedOrigin.errors[0].message);
      error.code = 'invalid_canonical_origin';
      error.errors = checkedOrigin.errors;
      throw error;
    }
    normalizedOrigin = checkedOrigin.value;
  }
  const pages = routePlan.routes.map(route => {
    const metadata = buildWs19PageMetadata(model, route);
    return Object.freeze({
      pageId: route.pageId,
      pageType: route.pageType,
      routeId: route.pageId,
      urlPath: route.urlPath,
      filePath: route.filePath,
      canonicalUrl: normalizedOrigin ? normalizedOrigin + route.urlPath : null,
      title: metadata.title,
      description: metadata.description
    });
  });
  const files = [];
  if (normalizedOrigin) {
    const sitemapContent = buildSitemapXml(pages);
    const robotsContent = buildRobotsTxt(normalizedOrigin);
    files.push(Object.freeze({
      path: 'public/sitemap.xml',
      localPath: 'sitemap.xml',
      kind: 'seo-sitemap',
      contentType: 'application/xml; charset=utf-8',
      content: sitemapContent,
      sha256: sha256Hex(sitemapContent),
      bytes: utf8ByteLength(sitemapContent)
    }));
    files.push(Object.freeze({
      path: 'public/robots.txt',
      localPath: 'robots.txt',
      kind: 'seo-robots',
      contentType: 'text/plain; charset=utf-8',
      content: robotsContent,
      sha256: sha256Hex(robotsContent),
      bytes: utf8ByteLength(robotsContent)
    }));
  }
  return Object.freeze({
    schema: WS19_SEO_SCHEMA,
    version: WS19_SEO_VERSION,
    origin: normalizedOrigin,
    canonicalLinkEmitted: false,
    canonicalLinkPolicy:
      'Frozen WS3 validateRenderedHtml has no link element or meta property attribute; canonical URLs are recorded in sitemap.xml and this manifest when an explicit verified origin is supplied.',
    pages: Object.freeze(pages),
    sitemap: normalizedOrigin
      ? Object.freeze({
        path: 'public/sitemap.xml',
        localPath: 'sitemap.xml',
        url: normalizedOrigin + '/sitemap.xml',
        sha256: files[0].sha256
      })
      : null,
    robots: normalizedOrigin
      ? Object.freeze({
        path: 'public/robots.txt',
        localPath: 'robots.txt',
        url: normalizedOrigin + '/robots.txt',
        sha256: files[1].sha256
      })
      : null,
    files: Object.freeze(files),
    notice: normalizedOrigin
      ? 'Canonical URLs and sitemap are generated from the explicit supplied origin; this output is not an approval or deployed website.'
      : 'No canonical origin supplied; canonical URLs, sitemap.xml and robots.txt are intentionally not generated.'
  });
}
