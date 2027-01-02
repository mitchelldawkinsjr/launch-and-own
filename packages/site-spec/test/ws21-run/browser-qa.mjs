#!/usr/bin/env node
// WS21 real-browser QA runner (M4 hub #313, work thread #382). Test tooling, so it
// lives under test/: the WS10 gate keeps Playwright and DOM globals out of src/.
//
// Serves the exact WS20 local preview bundle from a loopback temporary
// directory and drives Chromium (Playwright devDependency at repository root)
// at 375/768/1440 widths across every example page, isolated module variant
// preview and the catalog index. Audits console/page/request errors, external
// requests, overflow, landmarks, headings, responsive navigation, accessible
// primary CTA, keyboard focus/skip/summary activation, reduced motion and
// axe-core WCAG 2.2 AA automated checks. Captures screenshots, contact sheets
// and a deterministic JSON report.
//
// Usage (from repository root, after `npm ci` and
// `npx playwright install chromium`):
//   node packages/site-spec/test/ws21-run/browser-qa.mjs [--evidence-dir <dir>]

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS21_AXE_TAGS,
  WS21_ACCESSIBILITY_TARGET,
  WS21_BROWSER_SCHEMA,
  WS21_BROWSER_VERSION,
  WS21_CHECKS,
  WS21_NOTICE,
  WS21_VIEWPORTS
} from '../../src/ws21-run/contract.mjs';
import { buildWs21Matrix } from '../../src/ws21-run/matrix.mjs';
import { ws20 } from '../../src/ws21-run/repository.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const DEFAULT_EVIDENCE_DIR = join(ROOT, 'packages/site-spec/test/ws21-run/evidence');

function parseArgs(argv) {
  let evidenceDir = DEFAULT_EVIDENCE_DIR;
  let skipScreenshots = false;
  let keepAllScreenshots = false;
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--evidence-dir') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Missing value for --evidence-dir');
      evidenceDir = resolve(value);
      index += 1;
      continue;
    }
    if (raw === '--no-screenshots') {
      skipScreenshots = true;
      continue;
    }
    if (raw === '--keep-all-screenshots') {
      keepAllScreenshots = true;
      continue;
    }
    if (raw === '--help' || raw === '-h') {
      console.log('Usage: node packages/site-spec/test/ws21-run/browser-qa.mjs[--evidence-dir <dir>] [--no-screenshots] [--keep-all-screenshots]');
      process.exit(0);
    }
    throw new Error('Unknown argument: ' + raw);
  }
  return { evidenceDir, skipScreenshots, keepAllScreenshots };
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function contentTypeFor(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.xml') return 'application/xml; charset=utf-8';
  if (ext === '.txt') return 'text/plain; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  return 'application/octet-stream';
}

async function writeFiles(root, files) {
  await mkdir(root, { recursive: true });
  for (const file of files) {
    const destination = join(root, file.localPath);
    if (!destination.startsWith(root + sep)) throw new Error('Unsafe output path: ' + file.localPath);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, 'utf8');
  }
}

function startStaticServer(root) {
  return new Promise((resolveServer, reject) => {
    const server = createServer(async (req, res) => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405);
          res.end('Method not allowed');
          return;
        }
        const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
        let pathname;
        try {
          pathname = decodeURIComponent(parsed.pathname);
        } catch {
          res.writeHead(400);
          res.end('Bad request');
          return;
        }
        if (pathname === '/favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }
        let relativePath = pathname.replace(/^\/+/, '');
        if (relativePath === '' || relativePath.endsWith('/')) relativePath += 'index.html';
        else if (!extname(relativePath)) relativePath += '/index.html';
        const filePath = resolve(root, relativePath);
        if (!filePath.startsWith(root + sep)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const content = await readFile(filePath);
        res.writeHead(200, {
          'content-type': contentTypeFor(filePath),
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff'
        });
        if (req.method === 'HEAD') res.end();
        else res.end(content);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolveServer({ server, baseUrl: 'http://127.0.0.1:' + server.address().port });
    });
  });
}

function slugForLocalPath(localPath) {
  if (localPath === 'index.html') return 'index';
  return localPath.replace(/\/index\.html$/, '').replace(/\//g, '-');
}

function buildTargets(preview, matrix) {
  const targets = [];
  for (const example of matrix.examples) {
    for (const page of example.pages) {
      const route = preview.config.sites.find(site => site.id === example.id).routes.find(entry => entry.pageId === page.pageId);
      const servedPath = example.previewRoot + page.localPath;
      targets.push({
        targetId: 'example:' + example.id + ':' + page.pageId,
        kind: 'example',
        siteId: example.id,
        label: example.label,
        layout: example.layout,
        pageId: page.pageId,
        pageType: route?.pageType ?? page.pageId,
        urlPath: page.urlPath,
        localPath: servedPath,
        screenshotGroup: 'examples/' + example.id,
        screenshotName: slugForLocalPath(page.localPath)
      });
    }
  }
  for (const file of preview.files.filter(entry => entry.kind === 'module-preview')) {
    targets.push({
      targetId: 'module:' + file.moduleId + ':' + file.preset,
      kind: 'module',
      variantId: file.moduleId,
      preset: file.preset,
      caseId: file.caseId,
      localPath: file.localPath,
      screenshotGroup: 'variants/' + file.moduleId,
      screenshotName: file.preset
    });
  }
  targets.push({
    targetId: 'catalog:index',
    kind: 'catalog',
    localPath: 'index.html',
    screenshotGroup: 'catalog',
    screenshotName: 'index'
  });
  return targets;
}

async function runPageAudit({ browser, context, baseUrl, target, viewport, evidenceDir, skipScreenshots, axeSource }) {
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];
  const requests = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => pageErrors.push(String(error?.message ?? error)));
  page.on('requestfailed', request => requestFailures.push(request.url() + ':' + (request.failure()?.errorText ?? 'failed')));
  page.on('request', request => requests.push(request.url()));

  const url = baseUrl + '/' + target.localPath;
  const response = await page.goto(url, { waitUntil: 'load' });
  const status = response ? response.status() : null;

  // Keyboard baseline before any programmatic focus: first Tab, skip link,
  // summary toggle and focus rings.
  const measurements = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const links = [...document.querySelectorAll('a[href]')];
    const skip = document.querySelector('.lo-skip');
    const visible = el => Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
    const focusableSelector = 'a[href],button,summary,input,select,textarea';
    const focusables = [...document.querySelectorAll(focusableSelector)];
    const nav = document.querySelector('nav');
    const navLinks = nav ? [...nav.querySelectorAll('a[href]')].filter(visible) : [];
    const visibleSummaries = [...document.querySelectorAll('summary')].filter(visible);
    const bodyStyle = getComputedStyle(body);
    // Detect words split across multiple line boxes in headings (for example
    // a double-split hero grid crushing a title column below one word width).
    const brokenHeadingWords = [];
    const narrowHeadings = [];
    for (const heading of document.querySelectorAll('h1,h2,h3')) {
      const rect = heading.getBoundingClientRect();
      const fontSize = Number.parseFloat(getComputedStyle(heading).fontSize);
      const text = (heading.textContent ?? '').trim();
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      if (rect.width > 0 && fontSize > 0 && wordCount >= 2 && rect.width / fontSize < 5) {
        narrowHeadings.push({
          heading: text.slice(0, 60),
          columnWidth: Math.round(rect.width),
          fontSize: Math.round(fontSize),
          ratio: Number((rect.width / fontSize).toFixed(1))
        });
      }
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.textContent ?? '';
        for (const match of text.matchAll(/[^\s-]{4,}/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
          if (new Set(rects.map(rect => Math.round(rect.top))).size > 1) {
            brokenHeadingWords.push({
              word: match[0],
              heading: (heading.textContent ?? '').trim().slice(0, 60),
              columnWidth: Math.round(heading.getBoundingClientRect().width)
            });
            break;
          }
        }
      }
    }
    return {
      brokenHeadingWords,
      narrowHeadings,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      htmlScrollWidth: doc.scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      headerCount: document.querySelectorAll('header').length,
      mainCount: document.querySelectorAll('main').length,
      footerCount: document.querySelectorAll('footer').length,
      navCount: document.querySelectorAll('nav').length,
      h1Count: document.querySelectorAll('h1').length,
      mainId: document.querySelector('main')?.getAttribute('id') ?? null,
      skipHref: skip?.getAttribute('href') ?? null,
      skipText: skip?.textContent ?? null,
      currentPageLinks: links.filter(link => link.getAttribute('aria-current') === 'page').length,
      currentPageCount: document.querySelectorAll('[aria-current="page"]').length,
      fragmentLinks: links.filter(link => (link.getAttribute('href') ?? '').startsWith('#')).length,
      primaryCtaCount: [...document.querySelectorAll('.lo-cta a.lo-action')].filter(visible).length,
      primaryCtaLabels: [...document.querySelectorAll('.lo-cta a.lo-action')].filter(visible).map(link => ({
        text: (link.textContent ?? '').trim(),
        href: link.getAttribute('href') ?? ''
      })),
      visibleNavLinkCount: navLinks.length,
      visibleSummaryCount: visibleSummaries.length,
      visibleFocusableCount: focusables.filter(visible).length,
      totalFocusableCount: focusables.length,
      detailsCount: document.querySelectorAll('details').length,
      summaryCount: document.querySelectorAll('summary').length,
      noInlineStyle: ![...document.querySelectorAll('*')].some(el => el.hasAttribute('style')),
      noTabindex: document.querySelectorAll('[tabindex]').length === 0,
      mediaImages: document.querySelectorAll('img,picture,iframe,video,audio,object,embed').length,
      scripts: document.querySelectorAll('script').length,
      forms: document.querySelectorAll('form').length,
      externalLinks: links.filter(link => /^https?:/i.test(link.getAttribute('href') ?? '')).length,
      bodyBackground: bodyStyle.backgroundColor
    };
  });

  let screenshotRel = null;
  let screenshotBytes = 0;
  let screenshotSha256 = null;
  if (!skipScreenshots) {
    screenshotRel = 'screenshots/' + target.screenshotGroup + '/' + target.screenshotName + '-' + viewport.width + '.jpg';
    const screenshotPath = join(evidenceDir, screenshotRel);
    await mkdir(dirname(screenshotPath), { recursive: true });
    const buffer = await page.screenshot({ type: 'jpeg', quality: 72, fullPage: true });
    await writeFile(screenshotPath, buffer);
    screenshotBytes = buffer.byteLength;
    screenshotSha256 = sha256(buffer);
  }

  // axe-core WCAG 2.2 AA automated checks.
  await page.evaluate(axeSource);
  const axeResult = await page.evaluate(async tags => {
    const result = await window.axe.run(document, {
      runOnly: { type: 'tag', values: tags }
    });
    return {
      violations: result.violations.map(violation => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        description: violation.description,
        nodes: violation.nodes.map(node => ({
          target: node.target,
          html: node.html,
          failureSummary: node.failureSummary
        }))
      })),
      incomplete: result.incomplete.map(entry => ({ id: entry.id, impact: entry.impact, nodes: entry.nodes.length }))
    };
  }, [...WS21_AXE_TAGS]);

  // Keyboard: first Tab / focus rings / summary activation.
  const focusStops = [];
  const readActiveStop = async () => page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body) return { body: true };
    const style = getComputedStyle(active);
    return {
      body: false,
      tag: active.tagName,
      className: typeof active.className === 'string' ? active.className : '',
      href: active.getAttribute?.('href') ?? null,
      text: (active.textContent ?? '').trim().slice(0, 60),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow
    };
  });
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press('Tab');
    const stop = await readActiveStop();
    if (stop.body) break;
    if (focusStops.some(entry => entry.tag === stop.tag && entry.text === stop.text && entry.href === stop.href)) break;
    focusStops.push(stop);
  }
  let skipActivation = { applicable: target.kind === 'example', hash: null, mainExists: null };
  if (target.kind === 'example') {
    await page.goto(url, { waitUntil: 'load' });
    await page.keyboard.press('Tab');
    const skipStop = await readActiveStop();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.location.hash === '#main', null, { timeout: 1500 }).catch(() => {});
    skipActivation = await page.evaluate(() => ({
      applicable: true,
      hash: window.location.hash,
      mainExists: Boolean(document.querySelector('#main')),
      skipHref: document.querySelector('.lo-skip')?.getAttribute('href') ?? null
    }));
    skipActivation.skipFocusHref = skipStop.href ?? null;
    skipActivation.skipFocusOutline = skipStop.outlineStyle ?? null;
  }

  let summaryToggle = { applicable: false, opened: null, closed: null };
  const visibleSummaryCount = await page.locator('summary:visible').count();
  if (visibleSummaryCount > 0) {
    const summary = page.locator('summary:visible').first();
    const details = summary.locator('xpath=ancestor::details[1]');
    if (await details.count()) {
      await summary.focus();
      const before = await details.evaluate(el => el.hasAttribute('open'));
      await page.keyboard.press('Enter');
      const afterOpen = await details.evaluate(el => el.hasAttribute('open'));
      await page.keyboard.press('Enter');
      const afterClose = await details.evaluate(el => el.hasAttribute('open'));
      summaryToggle = {
        applicable: true,
        beforeOpen: before,
        opened: before === false && afterOpen === true,
        closed: afterOpen === true && afterClose === false
      };
    }
  }

  // Reduced motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedMotion = await page.evaluate(() => {
    const parseSeconds = value => String(value)
      .split(',')
      .map(part => Number.parseFloat(part.trim()))
      .filter(Number.isFinite);
    let maxTransitionSeconds = 0;
    let maxAnimationSeconds = 0;
    for (const el of document.querySelectorAll('*')) {
      const style = getComputedStyle(el);
      for (const value of parseSeconds(style.transitionDuration)) {
        if (value > maxTransitionSeconds) maxTransitionSeconds = value;
      }
      for (const value of parseSeconds(style.animationDuration)) {
        if (value > maxAnimationSeconds) maxAnimationSeconds = value;
      }
    }
    return {
      matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      maxTransitionSeconds,
      maxAnimationSeconds,
      activeAnimations: document.getAnimations().length
    };
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const externalRequests = requests.filter(requestUrl => !requestUrl.startsWith(baseUrl));
  // WCAG 2.2 AA focus visible: every keyboard focus stop must show a visible
  // indicator (outline or box-shadow). The skip link and brand links keep the
  // stronger 3px brand ring asserted by the example keyboard check.
  const ringVisible = stop => (stop.outlineStyle !== 'none' && Number.parseFloat(stop.outlineWidth) >= 1) ||
    (typeof stop.boxShadow === 'string' && stop.boxShadow !== 'none');

  const isExample = target.kind === 'example';
  const isModule = target.kind === 'module';
  const isNavigationModule = isModule && target.variantId.startsWith('navigation.');
  const isCtaModule = isModule && target.variantId.startsWith('cta.');
  const isHomeExample = isExample && target.urlPath === '/';
  const landmarks = isExample
    ? measurements.headerCount === 1 && measurements.mainCount === 1 &&
      measurements.footerCount === 1 && measurements.navCount >= 1 &&
      measurements.mainId === 'main' && measurements.skipHref === '#main'
    : isModule
      ? measurements.headerCount >= 1 && measurements.mainCount === 1 &&
        measurements.footerCount >= 1 && measurements.mainId === 'main' &&
        (!isNavigationModule || measurements.navCount >= 1)
      : measurements.mainCount >= 1 && measurements.mainId === 'main';

  let responsiveNavigation = true;
  if (isExample || isNavigationModule) {
    const linksVisible = measurements.visibleNavLinkCount >= 2;
    const summaryVisible = measurements.visibleSummaryCount >= 1;
    const navVisible = viewport.width < 720
      ? (linksVisible || summaryVisible)
      : linksVisible;
    const currentState = isExample
      ? (target.layout === 'multi-page'
        ? measurements.currentPageCount >= 1
        : measurements.fragmentLinks >= 1)
      : true;
    responsiveNavigation = measurements.navCount >= 1 && navVisible && currentState;
  }

  let primaryCta = true;
  const primaryCtaRequired = (isHomeExample && target.siteId.startsWith('industry-')) || isCtaModule;
  if (primaryCtaRequired || measurements.primaryCtaCount > 0) {
    primaryCta = measurements.primaryCtaCount >= 1 &&
      measurements.primaryCtaLabels.every(entry => entry.text.length > 0 && entry.href.length > 0);
  }

  const focusableStops = focusStops.filter(stop => !stop.body);
  const focusRingOk = focusableStops.length > 0
    ? focusableStops.every(stop => ringVisible(stop))
    : target.kind === 'catalog' ? false : true;
  const skipStop = focusStops[0];
  const brandRingOk = isExample && skipStop
    ? skipStop.className.includes('lo-skip') &&
      skipStop.outlineStyle !== 'none' && Number.parseFloat(skipStop.outlineWidth) >= 2
    : true;
  const skipOk = isExample
    ? skipActivation.hash === '#main' && skipActivation.mainExists === true &&
      skipActivation.skipFocusHref === '#main' && skipActivation.skipFocusOutline !== 'none' && brandRingOk
    : true;
  const keyboardFocus = skipOk && focusRingOk &&
    (!summaryToggle.applicable || (summaryToggle.opened === true && summaryToggle.closed === true));

  const checks = {
    statusOk: status === 200,
    noHorizontalOverflow: Math.max(measurements.htmlScrollWidth, measurements.bodyScrollWidth) <= measurements.innerWidth,
    noBrokenHeadingWords: measurements.brokenHeadingWords.length === 0,
    noNarrowHeadingColumns: measurements.narrowHeadings.length === 0,
    noConsoleErrors: consoleErrors.length === 0,
    noPageErrors: pageErrors.length === 0,
    noRequestFailures: requestFailures.length === 0,
    noExternalRequests: externalRequests.length === 0,
    landmarks,
    oneH1: measurements.h1Count === 1,
    responsiveNavigation,
    primaryCta,
    keyboardFocus,
    reducedMotion: reducedMotion.matches === true &&
      reducedMotion.maxTransitionSeconds <= 0.001 &&
      reducedMotion.maxAnimationSeconds <= 0.001 &&
      reducedMotion.activeAnimations === 0,
    axeWcag22Aa: axeResult.violations.length === 0
  };
  const passed = WS21_CHECKS.every(name => checks[name] === true);
  await page.close();

  return {
    targetId: target.targetId,
    kind: target.kind,
    siteId: target.siteId ?? null,
    pageId: target.pageId ?? null,
    pageType: target.pageType ?? null,
    urlPath: target.urlPath ?? null,
    variantId: target.variantId ?? null,
    preset: target.preset ?? null,
    caseId: target.caseId ?? null,
    localPath: target.localPath,
    width: viewport.width,
    height: viewport.height,
    passed,
    checks,
    screenshot: screenshotRel === null ? null : {
      path: screenshotRel,
      bytes: screenshotBytes,
      sha256: screenshotSha256
    },
    measurements: {
      scrollWidth: Math.max(measurements.htmlScrollWidth, measurements.bodyScrollWidth),
      innerWidth: measurements.innerWidth,
      headerCount: measurements.headerCount,
      mainCount: measurements.mainCount,
      footerCount: measurements.footerCount,
      navCount: measurements.navCount,
      h1Count: measurements.h1Count,
      currentPageLinks: measurements.currentPageLinks,
      currentPageCount: measurements.currentPageCount,
      fragmentLinks: measurements.fragmentLinks,
      primaryCtaCount: measurements.primaryCtaCount,
      visibleNavLinkCount: measurements.visibleNavLinkCount,
      visibleSummaryCount: measurements.visibleSummaryCount,
      visibleFocusableCount: measurements.visibleFocusableCount,
      detailsCount: measurements.detailsCount,
      mediaImages: measurements.mediaImages,
      scripts: measurements.scripts,
      forms: measurements.forms,
      externalLinks: measurements.externalLinks,
      brokenHeadingWords: measurements.brokenHeadingWords.slice(0, 5),
      narrowHeadings: measurements.narrowHeadings.slice(0, 5)
    },
    keyboard: {
      focusStops: focusableStops,
      skipActivation,
      summaryToggle
    },
    reducedMotion,
    violations: axeResult.violations,
    incomplete: axeResult.incomplete,
    errors: {
      consoleErrors,
      pageErrors,
      requestFailures,
      externalRequests
    }
  };
}

function stableStringify(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

function buildFindings(audits) {
  const grouped = new Map();
  for (const audit of audits) {
    for (const check of WS21_CHECKS) {
      if (audit.checks[check] !== true) {
        const key = check + '|' + audit.kind + '|' + (audit.variantId ?? audit.siteId ?? 'catalog');
        if (!grouped.has(key)) {
          grouped.set(key, {
            id: check + ':' + audit.kind + ':' + (audit.variantId ?? audit.siteId ?? 'catalog'),
            severity: check === 'axeWcag22Aa' ? 'serious' : 'blocker',
            source: 'browser',
            check,
            target: audit.variantId ? audit.variantId + ' (' + audit.preset + ')' : (audit.siteId ? audit.siteId + ' / ' + audit.pageId : 'catalog index'),
            targets: [],
            detail: []
          });
        }
        const finding = grouped.get(key);
        finding.targets.push(audit.targetId + '@' + audit.width);
        if (check === 'axeWcag22Aa') {
          for (const violation of audit.violations) {
            for (const node of violation.nodes) {
              finding.detail.push({
                rule: violation.id,
                impact: violation.impact,
                help: violation.help,
                selector: node.target.join(' '),
                html: node.html.slice(0, 240),
                summary: node.failureSummary
              });
            }
          }
        } else if (check === 'noHorizontalOverflow') {
          finding.detail.push({
            scrollWidth: audit.measurements.scrollWidth,
            innerWidth: audit.measurements.innerWidth
          });
        } else if (check === 'noBrokenHeadingWords') {
          finding.detail.push({ brokenHeadingWords: audit.measurements.brokenHeadingWords });
        } else if (check === 'noNarrowHeadingColumns') {
          finding.detail.push({ narrowHeadings: audit.measurements.narrowHeadings });
        } else if (check === 'noConsoleErrors' || check === 'noPageErrors' || check === 'noRequestFailures' || check === 'noExternalRequests') {
          finding.detail.push({ errors: audit.errors });
        } else if (check === 'keyboardFocus') {
          finding.detail.push({ focusStops: audit.keyboard.focusStops, skipActivation: audit.keyboard.skipActivation, summaryToggle: audit.keyboard.summaryToggle });
        } else if (check === 'reducedMotion') {
          finding.detail.push(audit.reducedMotion);
        } else {
          finding.detail.push({ measurements: audit.measurements, errors: audit.errors });
        }
      }
    }
  }
  return [...grouped.values()].map(finding => ({
    ...finding,
    detail: finding.detail.slice(0, 12)
  }));
}

async function makeContactSheets({ evidenceDir, audits, browser }) {
  const imageUrl = relPath => '/' + relPath.split('/').map(segment => encodeURIComponent(segment)).join('/');
  const sheetRoot = join(evidenceDir, 'contact-sheets');
  await mkdir(sheetRoot, { recursive: true });
  const { server, baseUrl } = await startStaticServer(evidenceDir);
  const page = await browser.newPage({ viewport: { width: 1680, height: 1100 }, deviceScaleFactor: 1 });
  const sheets = [];
  const byScreenshot = new Map(audits.map(audit => [audit.screenshot?.path, audit]));
  const examples = [...new Set(audits.filter(audit => audit.kind === 'example').map(audit => audit.siteId))];
  const captureSheet = async (relPath, html) => {
    const full = join(evidenceDir, relPath);
    await mkdir(dirname(full), { recursive: true });
    // Serve sheet HTML via a route on a virtual location so local images work.
    await page.route('http://ws21-sheet.local/**', async route => {
      const requested = new URL(route.request().url()).pathname;
      if (requested.endsWith('/sheet.html')) {
        await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      } else {
        const image = join(evidenceDir, decodeURIComponent(requested.slice(1)));
        try {
          const content = await readFile(image);
          await route.fulfill({ status: 200, contentType: contentTypeFor(image), body: content });
        } catch {
          await route.fulfill({ status: 404, body: 'missing' });
        }
      }
    });
    await page.goto('http://ws21-sheet.local/sheet.html', { waitUntil: 'load' });
    await page.waitForTimeout(100);
    const buffer = await page.screenshot({ type: 'jpeg', quality: 70, fullPage: true });
    await writeFile(full, buffer);
    await page.unroute('http://ws21-sheet.local/**');
    sheets.push({ path: relPath, bytes: buffer.byteLength, sha256: sha256(buffer) });
  };
  const style = `body{margin:0;padding:18px;background:#e7e5df;font:13px/1.35 ui-sans-serif,system-ui,sans-serif;color:#141915}
main{display:grid;gap:14px}
.row{background:#fff;border:1px solid #b8b5aa;border-radius:8px;padding:10px}
.row h2{margin:0 0 8px;font-size:14px}
.tiles{display:grid;gap:10px}
.tiles.cols-1{grid-template-columns:minmax(0,1fr)}
.tiles.cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.tiles.cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}
.tiles.cols-4{grid-template-columns:repeat(4,minmax(0,1fr))}
.tile{min-width:0}
.tile .label{font-size:11px;font-weight:700;margin-bottom:4px;color:#3b443e}
.tile .shot{height:420px;overflow:hidden;border:1px solid #b8b5aa;border-radius:4px;background:#fff}
.tile img{display:block;width:100%;height:auto}`;
  for (const siteId of examples) {
    const siteAudits = audits.filter(audit => audit.kind === 'example' && audit.siteId === siteId);
    const rows = [];
    for (const width of [375, 768, 1440]) {
      const widthAudits = siteAudits.filter(audit => audit.width === width);
      const tiles = widthAudits
        .map(audit => `<div class="tile"><div class="label">${audit.pageId} @ ${width}</div><div class="shot"><img src="${imageUrl(audit.screenshot.path)}" alt=""></div></div>`)
        .join('');
      const cols = Math.min(Math.max(widthAudits.length, 1), 4);
      rows.push(`<section class="row"><h2>${siteId} — ${width}px</h2><div class="tiles cols-${cols}">${tiles}</div></section>`);
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${style}</style></head><body><main>${rows.join('')}</main></body></html>`;
    await captureSheet('contact-sheets/examples/' + siteId + '.jpg', html);
  }
  const variants = [...new Set(audits.filter(audit => audit.kind === 'module').map(audit => audit.variantId))];
  const chunkSize = 5;
  for (let index = 0; index < variants.length; index += chunkSize) {
    const chunk = variants.slice(index, index + chunkSize);
    const rows = chunk.map(variantId => {
      const variantAudits = audits.filter(audit => audit.kind === 'module' && audit.variantId === variantId);
      const cases = [...new Set(variantAudits.map(audit => audit.preset))];
      const tiles = [];
      for (const preset of cases) {
        for (const width of [375, 1440]) {
          const audit = variantAudits.find(entry => entry.preset === preset && entry.width === width);
          if (!audit) continue;
          tiles.push(`<div class="tile"><div class="label">${variantId} · ${preset} @ ${width}</div><div class="shot"><img src="${imageUrl(audit.screenshot.path)}" alt=""></div></div>`);
        }
      }
      const cols = Math.min(Math.max(tiles.length, 1), 4);
      return `<section class="row"><h2>${variantId}</h2><div class="tiles cols-${cols}">${tiles.join('')}</div></section>`;
    }).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${style}</style></head><body><main>${rows}</main></body></html>`;
    await captureSheet('contact-sheets/variants/sheet-' + String(index / chunkSize + 1).padStart(2, '0') + '.jpg', html);
  }
  await page.close();
  server.close();
  const manifest = { schema: 'launch-and-own/ws21-contact-sheets', version: 1, sheets };
  await writeFile(join(sheetRoot, 'manifest.json'), stableStringify(manifest), 'utf8');
  return { manifest, sheets };
}

async function main() {
  const { evidenceDir, skipScreenshots, keepAllScreenshots } = parseArgs(process.argv.slice(2));
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('Playwright is required for the WS21 browser QA run. Run `npm ci` and `npx playwright install chromium` at repository root.');
    process.exit(2);
  }
  let axeSource;
  try {
    axeSource = await readFile(join(ROOT, 'node_modules/axe-core/axe.min.js'), 'utf8');
  } catch {
    console.error('axe-core is required for the WS21 browser QA run. Run `npm ci` at repository root.');
    process.exit(2);
  }

  const matrix = buildWs21Matrix();
  const preview = ws20.composeWs20Preview();
  const targets = buildTargets(preview, matrix);
  const tempRoot = await mkdtemp(join(tmpdir(), 'ws21-browser-qa-'));
  let server = null;
  let browser = null;
  try {
    await writeFiles(tempRoot, preview.files);
    const started = await startStaticServer(tempRoot);
    server = started.server;
    const baseUrl = started.baseUrl;
    // Start from a clean screenshot tree so stale evidence cannot survive.
    if (!skipScreenshots) await rm(join(evidenceDir, 'screenshots'), { recursive: true, force: true });
    await rm(join(evidenceDir, 'contact-sheets'), { recursive: true, force: true });
    await mkdir(evidenceDir, { recursive: true });

    browser = await chromium.launch({ headless: true });
    const audits = [];
    for (const viewport of WS21_VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        reducedMotion: 'no-preference'
      });
      for (const target of targets) {
        const audit = await runPageAudit({
          browser,
          context,
          baseUrl,
          target,
          viewport,
          evidenceDir,
          skipScreenshots,
          axeSource
        });
        audits.push(audit);
      }
      await context.close();
    }

    const findings = buildFindings(audits);
    const checkFailures = {};
    for (const check of WS21_CHECKS) {
      const count = audits.filter(audit => audit.checks[check] !== true).length;
      if (count > 0) checkFailures[check] = count;
    }
    const violationsByRule = {};
    let violationCount = 0;
    for (const audit of audits) {
      for (const violation of audit.violations) {
        violationsByRule[violation.id] = (violationsByRule[violation.id] ?? 0) + violation.nodes.length;
        violationCount += violation.nodes.length;
      }
    }
    const passedAudits = audits.filter(audit => audit.passed).length;
    const sheets = skipScreenshots ? null : await makeContactSheets({ evidenceDir, audits, browser });
    let retainedScreenshotCount = 0;
    if (!skipScreenshots) {
      // Curated repository evidence: keep the full contact sheets for every
      // example and variant plus full-page screenshots for each example home
      // page at all widths and the 375px catalog index defect evidence.
      const shouldRetain = audit => keepAllScreenshots ||
        (audit.kind === 'example' && audit.urlPath === '/') ||
        (audit.kind === 'catalog' && audit.width === 375);
      for (const audit of audits) {
        if (!audit.screenshot) continue;
        if (shouldRetain(audit)) {
          audit.screenshot.retained = true;
          retainedScreenshotCount += 1;
        } else {
          await rm(join(evidenceDir, audit.screenshot.path), { force: true });
          audit.screenshot.retained = false;
        }
      }
    }
    const report = {
      schema: WS21_BROWSER_SCHEMA,
      version: WS21_BROWSER_VERSION,
      ok: findings.length === 0 && matrix.ok,
      notice: WS21_NOTICE,
      catalogRevision: matrix.catalogRevision,
      matrixDigest: matrix.matrixDigest,
      viewports: WS21_VIEWPORTS,
      targets: {
        examples: targets.filter(target => target.kind === 'example').length,
        modulePreviews: targets.filter(target => target.kind === 'module').length,
        catalog: targets.filter(target => target.kind === 'catalog').length,
        total: targets.length
      },
      auditCount: audits.length,
      passedAudits,
      failedAudits: audits.length - passedAudits,
      checks: WS21_CHECKS,
      checkFailures,
      accessibility: {
        target: WS21_ACCESSIBILITY_TARGET,
        axeTags: WS21_AXE_TAGS,
        automatedOnly: true,
        certificationClaim: false,
        statement: WS21_ACCESSIBILITY_TARGET.statement,
        violationCount,
        violationsByRule
      },
      findings,
      screenshots: {
        generatedCount: audits.filter(audit => audit.screenshot !== null).length,
        retainedCount: retainedScreenshotCount,
        retention: keepAllScreenshots ? 'all' : 'curated'
      },
      contactSheets: sheets === null ? null : sheets.sheets,
      audits
    };
    await writeFile(join(evidenceDir, 'browser-report.json'), stableStringify(report), 'utf8');
    const summary = {
      ok: report.ok,
      evidenceDir,
      auditCount: report.auditCount,
      passedAudits: report.passedAudits,
      failedAudits: report.failedAudits,
      checkFailures: report.checkFailures,
      findings: report.findings.map(finding => ({ id: finding.id, check: finding.check, target: finding.target, targets: finding.targets.length })),
      accessibility: { violationCount, violationsByRule },
      catalogRevision: report.catalogRevision,
      matrixDigest: report.matrixDigest,
      contactSheets: report.contactSheets?.map(sheet => sheet.path) ?? []
    };
    console.log(JSON.stringify(summary, null, 2));
    process.exitCode = report.ok ? 0 : 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.close();
    await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

// node --test also loads this file; only run the browser when launched directly.
if (!process.env.NODE_TEST_CONTEXT && import.meta.url === new URL('file://' + process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.stack ?? String(error));
    process.exit(1);
  });
}

export { main };
