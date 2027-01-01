// Shared fixtures and builders for the M1 design-cleanup acceptance tests
// (hub #433, workstream E).
//
// Everything here goes through public entry points: the six bundled samples are
// composed through the live WS20 `composeWs20Preview()` / `getWs20BundledSiteInputs()`
// API, the preview server serves the exact composed files (including any shared
// local stylesheet added by WS36), and the alignment evaluator only reads the
// rendered DOM boxes in a real browser.

import { createServer } from 'node:http';

import {
  composeWs20Preview,
  getWs20BundledSiteInputs
} from '../../packages/site-spec/src/ws20-local/index.mjs';

export const M1_ACCEPTANCE_VIEWPORTS = Object.freeze([
  Object.freeze({ id: 'mobile', width: 375, height: 900 }),
  Object.freeze({ id: 'tablet', width: 768, height: 1024 }),
  Object.freeze({ id: 'desktop', width: 1440, height: 1000 })
]);

export const M1_BUNDLED_SAMPLE_IDS = Object.freeze([
  'industry-nonprofit',
  'industry-home-services',
  'industry-wellness-creator',
  'industry-professional-services',
  'site-multi-page-fieldnote',
  'site-single-page-signal'
]);

// Fixed renderer captions/labels and engine vocabulary that must not reach a
// bundled sample. The patterns deliberately target engine language, not the
// intentionally fictional demo copy required by the existing fixture contract.
export const M1_ENGINE_WORDING_PATTERNS = Object.freeze([
  Object.freeze({ id: 'workstream-id', source: '\\bWS-?\\d{1,2}\\b', flags: 'i' }),
  Object.freeze({ id: 'composition-contract', source: '\\b(?:multi|one)-page composition contract\\b', flags: 'i' }),
  Object.freeze({ id: 'css-only', source: '\\bCSS-only\\b', flags: 'i' }),
  Object.freeze({ id: 'local-responsive-visual', source: '\\blocal responsive\\b', flags: 'i' }),
  Object.freeze({ id: 'visual-panel-band-frame', source: '\\bvisual (?:panel|band|frame)\\b', flags: 'i' }),
  Object.freeze({ id: 'visual-study', source: '\\bvisual study\\b', flags: 'i' }),
  Object.freeze({ id: 'story-study', source: '\\bstory study\\b', flags: 'i' }),
  Object.freeze({ id: 'editorial-rail', source: '\\beditorial rail\\b', flags: 'i' }),
  Object.freeze({ id: 'feature-detail', source: '\\bfeature detail\\b', flags: 'i' }),
  Object.freeze({ id: 'process-study', source: '\\bprocess study\\b', flags: 'i' }),
  Object.freeze({ id: 'local-visual-caption', source: '\\ba local (?:css-only )?visual (?:panel|band|frame) for\\b', flags: 'i' }),
  Object.freeze({ id: 'fixture-guidance', source: '\\bfixture (?:answer|copy|detail|notice|panel|case|data|feedback|scenario|entry)\\b', flags: 'i' }),
  Object.freeze({ id: 'neutral-fixture-panel', source: '\\bneutral fixture panel\\b', flags: 'i' }),
  Object.freeze({ id: 'static-progress-cards', source: '\\bstatic progress cards\\b', flags: 'i' }),
  Object.freeze({ id: 'alternating-feature-rows', source: '\\balternating feature rows\\b', flags: 'i' }),
  Object.freeze({ id: 'service-visual-name', source: '^Service visual for\\b', flags: 'i' }),
  Object.freeze({ id: 'editorial-visual-rail-name', source: '^Editorial visual rail for\\b', flags: 'i' }),
  Object.freeze({ id: 'illustrate-component', source: '\\billustrate the (?:metrics component|credentials panel|plan grid component|features grid)\\b', flags: 'i' }),
  Object.freeze({ id: 'featured-person-layout', source: '\\bfeatured-person layout\\b', flags: 'i' }),
  Object.freeze({ id: 'hero-slider', source: '\\bhero slider\\b', flags: 'i' }),
  Object.freeze({ id: 'carousel-controls', source: '\\bmanual carousel controls\\b', flags: 'i' }),
  Object.freeze({ id: 'quote-grid-wraps', source: '\\bquote grid wraps\\b', flags: 'i' }),
  Object.freeze({ id: 'form-adapter', source: '\\bapproved form adapter\\b', flags: 'i' }),
  Object.freeze({ id: 'contact-panel', source: '\\bcontact panel shows\\b', flags: 'i' }),
  Object.freeze({ id: 'unavailable-notice', source: '\\bunavailable notice\\b', flags: 'i' }),
  Object.freeze({ id: 'internal-anchors', source: '\\b(?:generated )?internal anchors\\b', flags: 'i' }),
  Object.freeze({ id: 'generated-collection', source: '\\bgenerated collection (?:links|routes)\\b', flags: 'i' }),
  Object.freeze({ id: 'detail-routes', source: '\\b(?:emitted detail routes|(?:service|article) detail route|detail routes generated)\\b', flags: 'i' }),
  Object.freeze({ id: 'home-route', source: '\\bemits only the home route\\b', flags: 'i' }),
  Object.freeze({ id: 'detail-links', source: '\\b(?:no detail links are emitted|without detail links)\\b', flags: 'i' }),
  Object.freeze({ id: 'validated-contact', source: '\\b(?:validated contact details|fictional and validated)\\b', flags: 'i' }),
  Object.freeze({ id: 'css-artwork', source: '\\bCSS artwork\\b', flags: 'i' }),
  Object.freeze({ id: 'preset-name', source: '\\b(?:demo|professional|professional-services|home-services|wellness and creator) preset\\b', flags: 'i' }),
  // Fixed renderer panel labels that are ordinary words elsewhere, so they only
  // count as the eyebrow of a picture panel.
  Object.freeze({ id: 'fixed-panel-label', source: '^(?:Service|Slide \\d+)$', flags: 'i', panelLabel: true }),
  Object.freeze({ id: 'placeholder-engine-wording', source: '\\b(?:lorem ipsum|dummy text|image placeholder|placeholder image|no image available|coming soon placeholder)\\b', flags: 'i' })
]);

const ENTITY_MAP = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
});

export function decodeM1Entities(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);?/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITY_MAP[name.toLowerCase()] ?? match);
}

function withoutNonVisibleMarkup(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
}

function bodyMarkup(html) {
  const body = /<body\b[^>]*>([\s\S]*)<\/body\s*>/i.exec(String(html));
  return body ? body[1] : String(html);
}

export function extractM1VisibleText(html) {
  const markup = withoutNonVisibleMarkup(bodyMarkup(html));
  return decodeM1Entities(markup.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function extractM1AccessibleWording(html) {
  const markup = withoutNonVisibleMarkup(bodyMarkup(html));
  const values = [];
  for (const match of markup.matchAll(/\b(?:aria-label|alt|title|placeholder)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const value = decodeM1Entities(match[1] ?? match[2] ?? '').trim();
    if (value.length > 0) values.push(value);
  }
  return values;
}

export function extractM1CssGeneratedContent(css) {
  const values = [];
  const source = String(css);
  for (const match of source.matchAll(/content\s*:\s*(["'])((?:\\.|(?!\1)[\s\S])*?)\1/g)) {
    const value = match[2].replace(/\\(["'])/g, '$1').trim();
    if (value.length > 0 && !/^attr\(/i.test(value)) values.push(value);
  }
  return values;
}

function excerptsFor(value, patterns) {
  const findings = [];
  for (const pattern of patterns) {
    if (pattern.panelLabel) continue;
    const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    for (const match of value.matchAll(regex)) {
      const start = Math.max(0, (match.index ?? 0) - 40);
      const end = Math.min(value.length, (match.index ?? 0) + match[0].length + 40);
      findings.push({
        id: pattern.id,
        match: match[0],
        excerpt: value.slice(start, end).trim()
      });
    }
  }
  return findings;
}

// Pure engine-wording detector. It scans visible body text, accessible-name
// attributes and CSS generated `content` strings.
export function findM1EngineWording(html, { label = 'page', css = '' } = {}) {
  const markup = String(html);
  const inlineCss = [...markup.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)]
    .map(match => match[1])
    .join('\n');
  const text = extractM1VisibleText(markup);
  const attributes = extractM1AccessibleWording(markup);
  const content = extractM1CssGeneratedContent([inlineCss, css].filter(Boolean).join('\n'));
  const findings = [];
  for (const entry of excerptsFor(text, M1_ENGINE_WORDING_PATTERNS)) {
    findings.push({ label, where: 'visible-text', ...entry });
  }
  for (const value of attributes) {
    for (const entry of excerptsFor(value, M1_ENGINE_WORDING_PATTERNS)) {
      findings.push({ label, where: 'accessible-name', ...entry });
    }
  }
  for (const value of content) {
    for (const entry of excerptsFor(value, M1_ENGINE_WORDING_PATTERNS)) {
      findings.push({ label, where: 'css-content', ...entry });
    }
  }
  const panelLabel = M1_ENGINE_WORDING_PATTERNS.find(pattern => pattern.panelLabel);
  for (const match of withoutNonVisibleMarkup(markup).matchAll(/\brole="region"[^>]*>\s*<span class="lo-eyebrow">([^<]*)<\/span>/g)) {
    const value = decodeM1Entities(match[1]).trim();
    if (new RegExp(panelLabel.source, panelLabel.flags).test(value)) {
      findings.push({ label, where: 'panel-label', id: panelLabel.id, match: value, excerpt: value });
    }
  }
  return findings;
}

let cachedPreview = null;

// The exact six bundled samples composed through the public WS20 entry point.
export function loadM1BundledPreview() {
  if (cachedPreview === null) cachedPreview = composeWs20Preview();
  return cachedPreview;
}

export function listM1BundledSampleInputs() {
  return getWs20BundledSiteInputs();
}

// Every rendered page of the six bundled samples with the preview URL path used
// by the real browser test server.
export function listM1BundledPages(preview = loadM1BundledPreview()) {
  const sites = new Map((preview.config?.sites ?? []).map(site => [site.id, site]));
  const pages = [];
  for (const file of preview.files ?? []) {
    if (file.kind !== 'page') continue;
    const match = /^sites\/([^/]+)\/(.+\.html)$/.exec(file.localPath);
    if (!match) continue;
    const sampleId = file.siteId ?? match[1];
    const relativeLocalPath = match[2];
    const site = sites.get(sampleId);
    const route = site?.routes?.find(entry => entry.localPath === relativeLocalPath || entry.pageId === file.page);
    pages.push(Object.freeze({
      sampleId,
      label: site?.label ?? sampleId,
      pageId: file.page ?? route?.pageId ?? null,
      urlPath: route?.urlPath ?? null,
      localPath: file.localPath,
      servedPath: '/' + file.localPath,
      html: file.content
    }));
  }
  return pages;
}

export function auditM1PreviewForEngineWording(preview = loadM1BundledPreview()) {
  const pages = listM1BundledPages(preview);
  const sharedCss = (preview.files ?? [])
    .filter(file => /\.css$/i.test(file.localPath) || /text\/css/i.test(file.contentType ?? ''))
    .map(file => file.content)
    .join('\n');
  const findings = [];
  for (const page of pages) {
    findings.push(...findM1EngineWording(page.html, {
      label: page.sampleId + ':' + page.pageId + ':' + page.urlPath
    }));
  }
  if (sharedCss.length > 0) {
    findings.push(...findM1EngineWording('', { label: 'shared-local-stylesheet', css: sharedCss }));
  }
  return {
    ok: findings.length === 0,
    pageCount: pages.length,
    sampleIds: [...new Set(pages.map(page => page.sampleId))],
    sharedCssFileCount: (preview.files ?? []).filter(file => /\.css$/i.test(file.localPath)).length,
    findings
  };
}

// Generated bad/good wording probes for the detector's negative controls.
export function buildM1EngineWordingProbeCases() {
  const badPhrases = [
    'A local CSS-only visual panel for Lantern Square Community Trust.',
    'Local responsive visual band for Copper Latch Home Services',
    'Visual study',
    'Story study',
    'Visual band',
    'Editorial rail',
    'Feature detail',
    'Process study',
    'WS19 multi-page composition contract',
    'A local CSS-only frame.',
    'Fixture answer: yes, this is test copy.',
    'Neutral fixture panel for a paused sample review',
    'Lorem ipsum placeholder image'
  ];
  const wrappers = [
    phrase => '<p>' + phrase + '</p>',
    phrase => '<span class="lo-eyebrow">' + phrase.toUpperCase() + '</span>',
    phrase => '<div aria-label="' + phrase + '"></div>',
    phrase => '<style>.lo-panel::after { content: "' + phrase.replace(/"/g, '\\"') + '"; }</style>'
  ];
  const cases = [];
  for (const phrase of badPhrases) {
    for (const wrap of wrappers) {
      cases.push({ html: '<html><body>' + wrap(phrase) + '</body></html>', expectedFinding: true, phrase });
    }
  }
  const safePhrases = [
    'Fixture and trim repairs for older homes',
    'Our story',
    'Seasonal neighborhood workshops',
    'Contact details are available on request.',
    'Workshop drafting grid',
    'A fictional demo workshop session.',
    'Email us'
  ];
  for (const phrase of safePhrases) {
    cases.push({ html: '<html><body><p>' + phrase + '</p></body></html>', expectedFinding: false, phrase });
  }
  return cases;
}

const M1_CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
});

function contentTypeFor(localPath) {
  const lower = String(localPath).toLowerCase();
  for (const [extension, type] of Object.entries(M1_CONTENT_TYPES)) {
    if (lower.endsWith(extension)) return type;
  }
  return 'application/octet-stream';
}

// Loopback server over the exact composed preview files. Unlike the WS20
// preview server it sends no Content-Security-Policy header so the page's own
// meta CSP (updated by WS36 for the shared local stylesheet) is what the
// browser enforces.
export function startM1PreviewServer(preview = loadM1BundledPreview()) {
  const files = new Map();
  for (const file of preview.files ?? []) files.set('/' + file.localPath.replace(/^\/+/, ''), file);
  const server = createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end('Method not allowed');
      return;
    }
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
      if (pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }
      let key = pathname;
      if (key === '/') key = '/index.html';
      else if (key.endsWith('/')) key += 'index.html';
      let file = files.get(key);
      if (!file) file = files.get(key.replace(/\/index\.html$/, '')) ?? files.get(key + '/index.html') ?? files.get(key + '.html');
      if (!file) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      const body = typeof file.content === 'string' ? file.content : String(file.content ?? '');
      response.writeHead(200, {
        'Content-Type': file.contentType ?? contentTypeFor(file.localPath),
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      response.end(request.method === 'HEAD' ? '' : body);
    } catch {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Bad request');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        baseUrl: 'http://127.0.0.1:' + address.port,
        port: address.port,
        close: () => new Promise((closeResolve, closeReject) => {
          server.close(error => (error ? closeReject(error) : closeResolve()));
        })
      });
    });
  });
}

// Browser-side evaluator (serialisable: Playwright can pass this function to
// page.evaluate). It measures the union box of each top-level section's direct
// visible children and the main page title in the rendered layout.
export function M1_ALIGNMENT_EVALUATOR() {
  const round = value => Math.round(value * 100) / 100;
  const isVisible = element => {
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const main = document.querySelector('main#main') || document.querySelector('main');
  if (!main) return { ok: false, failures: ['missing_main'], sections: [] };
  const isRendered = element => {
    for (let node = element; node; node = node.parentElement) {
      if (getComputedStyle(node).display === 'none') return false;
    }
    return getComputedStyle(element).visibility === 'visible';
  };
  // Rendered boxes of a node's content. display:contents and zero-size wrappers
  // have no box of their own, so look through them.
  const contentBoxes = node => [...node.childNodes].flatMap(child => {
    if (child.nodeType === Node.TEXT_NODE) {
      if (!child.textContent.trim() || getComputedStyle(node).visibility !== 'visible') return [];
      const range = document.createRange();
      range.selectNodeContents(child);
      return [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return [];
    const style = getComputedStyle(child);
    if (style.display === 'none' || style.position === 'fixed') return [];
    return style.display !== 'contents' && isVisible(child) ? [child.getBoundingClientRect()] : contentBoxes(child);
  });
  const allSections = [...main.querySelectorAll('.lo-section')];
  const topSections = allSections.filter(section => !section.parentElement?.closest('.lo-section'));
  const rows = topSections.filter(isRendered).map((section, index) => {
    const boxes = contentBoxes(section);
    const measured = boxes.length > 0;
    const left = measured ? round(Math.min(...boxes.map(box => box.left))) : null;
    const right = measured ? round(Math.max(...boxes.map(box => box.right))) : null;
    return {
      index,
      id: section.id || null,
      tag: section.tagName.toLowerCase(),
      classes: [...section.classList].join(' '),
      measured,
      left,
      right,
      width: measured ? round(right - left) : null
    };
  });
  const tolerance = 1;
  const failures = [];
  if (rows.length === 0) failures.push('no_sections');
  const measuredRows = rows.filter(row => row.measured);
  if (measuredRows.length < rows.length) failures.push('section_unmeasurable');
  const lefts = measuredRows.map(row => row.left);
  const rights = measuredRows.map(row => row.right);
  const leftSpread = lefts.length > 0 ? round(Math.max(...lefts) - Math.min(...lefts)) : 0;
  const rightSpread = rights.length > 0 ? round(Math.max(...rights) - Math.min(...rights)) : 0;
  const referenceLeft = lefts.length > 0 ? Math.min(...lefts) : null;
  const referenceRight = rights.length > 0 ? Math.max(...rights) : null;
  if (leftSpread > tolerance) failures.push('left_edges_misaligned');
  if (rightSpread > tolerance) failures.push('right_edges_misaligned');
  const misalignedSections = rows
    .filter(row => !row.measured || row.left - referenceLeft > tolerance || referenceRight - row.right > tolerance)
    .map(row => row.id ?? row.index);
  const heading = main.querySelector('h1');
  let title = null;
  if (heading && isVisible(heading)) {
    const rect = heading.getBoundingClientRect();
    title = { left: round(rect.left), right: round(rect.right), width: round(rect.width) };
    if (referenceLeft !== null && Math.abs(title.left - referenceLeft) > tolerance) {
      failures.push('page_title_not_aligned');
    }
  }
  return {
    ok: failures.length === 0,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    tolerance,
    sectionCount: rows.length,
    leftSpread,
    rightSpread,
    referenceLeft,
    misalignedSections,
    title,
    failures,
    sections: rows
  };
}

// Browser-side engine-wording evaluator over rendered text, accessible names
// and CSS pseudo-element content. Serialisable for page.evaluate.
export function M1_RENDERED_WORDING_EVALUATOR(patterns) {
  const regexes = patterns.map(pattern => ({
    id: pattern.id,
    panelLabel: pattern.panelLabel === true,
    regex: new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
  }));
  const values = [];
  if (document.body) {
    values.push({ where: 'rendered-text', value: document.body.innerText ?? '' });
    values.push({ where: 'dom-text', value: document.body.textContent ?? '' });
  }
  for (const element of document.querySelectorAll('[aria-label],[alt],[title],[placeholder]')) {
    for (const attribute of ['aria-label', 'alt', 'title', 'placeholder']) {
      const value = element.getAttribute(attribute);
      if (typeof value === 'string' && value.trim().length > 0) {
        values.push({ where: 'accessible-name:' + attribute, value });
      }
    }
  }
  for (const element of document.querySelectorAll('body *')) {
    for (const pseudo of ['::before', '::after']) {
      const content = getComputedStyle(element, pseudo).content;
      if (typeof content === 'string' && content.length > 0 &&
        content !== 'none' && content !== 'normal' && content !== '""' && content !== "''") {
        values.push({ where: 'css-content:' + pseudo, value: content.replace(/^["']|["']$/g, '') });
      }
    }
  }
  for (const element of document.querySelectorAll('[role="region"] > .lo-eyebrow')) {
    values.push({ where: 'panel-label', value: (element.textContent ?? '').trim() });
  }
  const findings = [];
  for (const entry of values) {
    for (const { id, regex, panelLabel } of regexes) {
      if (panelLabel && entry.where !== 'panel-label') continue;
      regex.lastIndex = 0;
      for (const match of entry.value.matchAll(regex)) {
        const start = Math.max(0, (match.index ?? 0) - 40);
        findings.push({
          id,
          where: entry.where,
          match: match[0],
          excerpt: entry.value.slice(start, Math.min(entry.value.length, (match.index ?? 0) + match[0].length + 40)).trim()
        });
      }
    }
  }
  return findings;
}

export function formatM1AlignmentFailures(results) {
  const failures = [];
  for (const entry of results) {
    if (entry.report?.ok === true) continue;
    failures.push({
      sampleId: entry.sampleId,
      pageId: entry.pageId,
      urlPath: entry.urlPath,
      viewport: entry.viewport,
      failures: entry.report?.failures ?? ['missing_report'],
      leftSpread: entry.report?.leftSpread ?? null,
      rightSpread: entry.report?.rightSpread ?? null,
      title: entry.report?.title ?? null,
      misalignedSections: entry.report?.misalignedSections ?? [],
      sections: entry.report?.sections ?? []
    });
  }
  return failures;
}
