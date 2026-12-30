// WS6 page metadata and SEO/canonical/sitemap generation (M2 hub #313, work
// thread #332).
//
// Every page gets a deterministic, safe title and meta description derived
// only from validated spec content and the page identity. Canonical URLs are
// emitted only when an explicit, strict https origin is supplied; no origin is
// ever inferred from customer text, scope keys or preview URLs. Sitemap and
// robots files are pure deterministic text. Pure ESM: no Node built-ins,
// network or provider calls.

import {
  routeForPage,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  validateSafeText,
  utf8ByteLength
} from '../../../../src/ws3-define/index.mjs';
import {
  SEO_SCHEMA,
  SEO_VERSION
} from './contract.mjs';

export const PAGE_LABELS = Object.freeze({
  index: 'Home',
  about: 'About',
  services: 'Services',
  contact: 'Contact'
});

export const PAGE_HEADINGS = Object.freeze({
  index: 'Home',
  about: 'About',
  services: 'Services',
  contact: 'Contact'
});

export function truncateText(value, maxChars) {
  if (typeof value !== 'string') return '';
  return Array.from(value).slice(0, maxChars).join('').trim();
}

function checkedMetadataText(value, maxChars) {
  const checked = validateSafeText(value, {
    path: 'pageMetadata',
    allowEmpty: false,
    minChars: 1,
    maxChars
  });
  if (!checked.ok) {
    const error = new Error('Generated page metadata failed safe-text validation');
    error.code = 'invalid_page_metadata';
    throw error;
  }
  return checked.value;
}

function listServices(services) {
  return Array.isArray(services) ? services.filter(item => typeof item === 'string' && item.length > 0) : [];
}

export function buildPageMetadata(normalized, page) {
  if (!normalized || typeof normalized !== 'object') {
    throw new TypeError('buildPageMetadata requires a normalized v2 spec');
  }
  if (!Object.hasOwn(PAGE_LABELS, page)) {
    throw new TypeError('Unknown page id for metadata: ' + String(page));
  }
  const name = typeof normalized.name === 'string' ? normalized.name : '';
  const tagline = typeof normalized.tagline === 'string' ? normalized.tagline : '';
  const about = typeof normalized.about === 'string' ? normalized.about : '';
  const contactEmail = typeof normalized.contactEmail === 'string' ? normalized.contactEmail : '';
  const services = listServices(normalized.services);

  let title;
  let description;
  let heading;
  if (page === 'index') {
    title = tagline ? name + ' | ' + tagline : name;
    description = about || (tagline ? name + ': ' + tagline : name);
    heading = tagline || name;
  } else if (page === 'about') {
    title = name + ' | About';
    description = about || tagline || name;
    heading = PAGE_HEADINGS.about;
  } else if (page === 'services') {
    title = name + ' | Services';
    description = services.length > 0
      ? 'Services from ' + name + ': ' + services.join(', ')
      : 'Services from ' + name;
    heading = PAGE_HEADINGS.services;
  } else {
    title = name + ' | Contact';
    description = contactEmail ? 'Contact ' + name + ' at ' + contactEmail + '.' : 'Contact ' + name + '.';
    heading = PAGE_HEADINGS.contact;
  }

  return Object.freeze({
    page,
    title: checkedMetadataText(truncateText(title, 115), 120),
    description: checkedMetadataText(truncateText(description, 195), 200),
    heading: checkedMetadataText(truncateText(heading, 110), 120)
  });
}

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED_SUFFIXES = Object.freeze(['localhost', 'local', 'internal', 'invalid', 'test']);
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

export function normalizeCanonicalOrigin(input, { path = 'origin' } = {}) {
  if (input === undefined || input === null || input === '') {
    return Object.freeze({ ok: true, value: null, origin: null, errors: Object.freeze([]) });
  }
  const fail = (message) => Object.freeze({
    ok: false,
    value: null,
    origin: null,
    errors: Object.freeze([Object.freeze({
      code: 'invalid_canonical_origin',
      path,
      field: 'origin',
      message
    })])
  });
  if (typeof input !== 'string') {
    return fail('Canonical origin must be a strict https origin string');
  }
  if (input.length > 260) return fail('Canonical origin is too long');
  if (/[\s\u0000-\u001f\u007f<>"'\\]/.test(input)) {
    return fail('Canonical origin contains whitespace, control or forbidden characters');
  }
  if (!input.startsWith('https://')) {
    return fail('Canonical origin must start with https://');
  }
  let host = input.slice('https://'.length);
  if (host.endsWith('/')) host = host.slice(0, -1);
  if (host.length === 0 || host.length > 253) return fail('Canonical origin host is missing or too long');
  if (/[/?#@:]/.test(host)) {
    return fail('Canonical origin must be an origin only: no credentials, port, path, query or fragment');
  }
  if (host !== host.toLowerCase()) {
    return fail('Canonical origin host must be lowercase to stay canonical');
  }
  if (IPV4_PATTERN.test(host) || host.includes('[') || host.includes(']')) {
    return fail('Canonical origin must use a DNS hostname, not an IP literal');
  }
  const labels = host.split('.');
  if (labels.length < 2 || labels.some(label => !HOST_LABEL.test(label))) {
    return fail('Canonical origin host must be a valid multi-label DNS hostname');
  }
  if (labels.some(label => RESERVED_SUFFIXES.includes(label))) {
    return fail('Canonical origin must not use a local, internal, invalid or test domain');
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld)) {
    return fail('Canonical origin top-level domain must contain letters');
  }
  return Object.freeze({
    ok: true,
    value: 'https://' + host,
    origin: 'https://' + host,
    errors: Object.freeze([])
  });
}

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  })[character]);
}

export function buildSitemapXml(pageUrls) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  ];
  for (const entry of pageUrls) {
    lines.push('  <url><loc>' + escapeXml(entry.canonicalUrl) + '</loc></url>');
  }
  lines.push('</urlset>');
  return lines.join('\n') + '\n';
}

export function buildRobotsTxt(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    'Sitemap: ' + origin + '/sitemap.xml'
  ].join('\n') + '\n';
}

export function buildSeo(spec, validation, { origin = null } = {}) {
  const normalized = validation?.normalized;
  if (!normalized) {
    throw new TypeError('buildSeo requires a successful typed validation result');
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
  const pages = (Array.isArray(validation.pages) ? validation.pages : []).map(page => {
    const metadata = buildPageMetadata(normalized, page.page);
    const route = routeForPage(page.page);
    const urlPath = page.urlPath ?? route?.urlPath ?? '/';
    return Object.freeze({
      page: page.page,
      routeId: page.routeId ?? route?.id ?? page.page,
      urlPath,
      canonicalUrl: normalizedOrigin ? normalizedOrigin + urlPath : null,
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
    schema: SEO_SCHEMA,
    version: SEO_VERSION,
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
