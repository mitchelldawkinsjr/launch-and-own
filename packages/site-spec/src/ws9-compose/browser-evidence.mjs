#!/usr/bin/env node
// WS9 real-browser evidence adapter (Node-only, M2 hub #313, work thread #335).
//
// Builds both proof sites offline, serves them from loopback temporary
// directories, and drives Chromium (Playwright devDependency at repository
// root) at 375/768/1440 widths. Asserts no horizontal overflow, no console or
// page errors, no failed or external requests, keyboard skip/focus/FAQ
// behavior, reduced-motion styles, and no fake contact or testimonial text.
// Captures full-page screenshot evidence plus a deterministic JSON report.
//
// Usage (from repository root, after `npm ci` and `npx playwright install chromium`):
//   node packages/site-spec/src/ws9-compose/browser-evidence.mjs

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import * as ws9 from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const FIXTURE_DIR = join(HERE, 'fixtures');
const DEFAULT_EVIDENCE_DIR = join(ROOT, 'packages/site-spec/test/ws9-compose/evidence');

const PROOFS = Object.freeze([
  Object.freeze({
    id: 'nonprofit',
    file: 'proof-nonprofit.json',
    scopeKey: 'site:ws9-nonprofit',
    origin: 'https://cedar-ring.example'
  }),
  Object.freeze({
    id: 'home-services',
    file: 'proof-home-services.json',
    scopeKey: 'site:ws9-home-services',
    origin: 'https://copper-latch.example'
  })
]);

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/;
const PHONE_PATTERN = /\+?\d[\d().-]{7,}\d/;

function parseEvidenceDir(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return DEFAULT_EVIDENCE_DIR;
  if (argv.length === 2 && argv[0] === '--evidence-dir' && argv[1].length > 0) return resolve(argv[1]);
  throw new Error('Usage: node packages/site-spec/src/ws9-compose/browser-evidence.mjs [--evidence-dir <dir>]');
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function contentTypeFor(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.xml') return 'application/xml; charset=utf-8';
  if (ext === '.txt') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

async function writeSite(root, files) {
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
          'cache-control': 'no-store'
        });
        res.end(content);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolveServer({ server, port: address.port });
    });
  });
}

function pageSlug(manifestPage) {
  return manifestPage.localPath === 'index.html'
    ? 'index'
    : manifestPage.localPath.replace(/\/index\.html$/, '').replace(/\//g, '-');
}

async function auditCase(browser, { baseUrl, siteId, manifestPage, width, height, evidenceDir, screenshotRel }) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: 'no-preference'
  });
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

  const url = baseUrl + manifestPage.urlPath;
  const response = await page.goto(url, { waitUntil: 'load' });
  const status = response ? response.status() : null;
  const measurements = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const links = [...document.querySelectorAll('a')];
    const text = body.innerText || '';
    const skip = document.querySelector('.lo-skip');
    const summary = document.querySelector('summary');
    const activeBefore = document.activeElement;
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      htmlScrollWidth: doc.scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      headerCount: document.querySelectorAll('header').length,
      mainCount: document.querySelectorAll('main').length,
      footerCount: document.querySelectorAll('footer').length,
      h1Count: document.querySelectorAll('h1').length,
      navCount: document.querySelectorAll('nav').length,
      skipHref: skip?.getAttribute('href') ?? null,
      skipText: skip?.textContent ?? null,
      mainId: document.querySelector('main')?.getAttribute('id') ?? null,
      detailCount: document.querySelectorAll('details').length,
      summaryCount: document.querySelectorAll('summary').length,
      faqSummaryCount: document.querySelectorAll('main details summary').length,
      mailtoLinks: links.filter(link => (link.getAttribute('href') ?? '').startsWith('mailto:')).length,
      telLinks: links.filter(link => (link.getAttribute('href') ?? '').startsWith('tel:')).length,
      externalLinks: links.filter(link => /^https?:/i.test(link.getAttribute('href') ?? '')).length,
      mediaImages: document.querySelectorAll('img,picture,iframe,video,audio,object,embed').length,
      scripts: document.querySelectorAll('script').length,
      forms: document.querySelectorAll('form').length,
      visibleText: text,
      hasContactFallback: text.includes('Contact details are available on request.'),
      testimonialMarkers: document.querySelectorAll('[class*="testimonial"], blockquote').length,
      currentPageLinks: links.filter(link => link.getAttribute('aria-current') === 'page').length,
      noInlineStyle: ![...document.querySelectorAll('*')].some(el => el.hasAttribute('style')),
      noTabindex: document.querySelectorAll('[tabindex]').length === 0,
      noHiddenContent: document.querySelectorAll('[hidden]').length === 0,
      activeTagBefore: activeBefore?.tagName ?? null
    };
  });

  await mkdir(dirname(join(evidenceDir, screenshotRel)), { recursive: true });
  const screenshotPath = join(evidenceDir, screenshotRel);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  const screenshotStat = await readFile(screenshotPath);

  // Keyboard: first Tab lands on the skip link with a visible focus ring;
  // Enter moves to #main; native summary activation toggles the first FAQ.
  await page.keyboard.press('Tab');
  const skipFocus = await page.evaluate(() => {
    const active = document.activeElement;
    const style = active ? getComputedStyle(active) : null;
    return {
      tag: active?.tagName ?? null,
      className: active?.className ?? null,
      href: active?.getAttribute('href') ?? null,
      outlineStyle: style?.outlineStyle ?? null,
      outlineWidth: style?.outlineWidth ?? null
    };
  });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.location.hash === '#main', null, { timeout: 2000 }).catch(() => {});
  const skipActivation = await page.evaluate(() => ({
    hash: window.location.hash,
    mainExists: Boolean(document.querySelector('#main'))
  }));
  let faq = { applicable: measurements.faqSummaryCount > 0, opened: null, closed: null };
  if (measurements.faqSummaryCount > 0) {
    const summary = page.locator('main details summary').first();
    const details = page.locator('main details').first();
    await summary.focus();
    const beforeOpen = await details.evaluate(el => el.hasAttribute('open'));
    await page.keyboard.press('Enter');
    const afterOpen = await details.evaluate(el => el.hasAttribute('open'));
    await page.keyboard.press('Enter');
    const afterClose = await details.evaluate(el => el.hasAttribute('open'));
    faq = {
      applicable: true,
      beforeOpen,
      opened: beforeOpen === false && afterOpen === true,
      closed: afterOpen === true && afterClose === false
    };
  }
  const focusRing = await page.evaluate(() => {
    const target = document.querySelector('.lo-brand') || document.querySelector('.lo-nav a') || document.querySelector('.lo-action');
    if (!target) return { found: false };
    target.focus();
    const style = getComputedStyle(target);
    return {
      found: true,
      tag: target.tagName,
      className: target.className,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineOffset: style.outlineOffset
    };
  });

  // Reduced motion: emulate and verify transition/animation durations are zero.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedMotion = await page.evaluate(() => {
    const targets = ['.lo-action', '.lo-nav a', '.lo-brand', '.lo-skip', '.lo-footer-minimal .lo-action'];
    const durations = [];
    for (const selector of targets) {
      for (const el of document.querySelectorAll(selector)) {
        const style = getComputedStyle(el);
        durations.push({
          selector,
          transitionDuration: style.transitionDuration,
          animationDuration: style.animationDuration
        });
        break;
      }
    }
    const seconds = value => String(value)
      .split(',')
      .map(part => Number.parseFloat(part.trim()))
      .filter(Number.isFinite);
    const allZero = durations.every(entry =>
      seconds(entry.transitionDuration).every(value => value <= 0.001) &&
      seconds(entry.animationDuration).every(value => value <= 0.001)
    );
    return {
      matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      durations,
      allZero,
      activeAnimations: document.getAnimations().length
    };
  });

  const externalRequests = requests.filter(requestUrl => !requestUrl.startsWith(baseUrl));
  const visibleText = measurements.visibleText;
  const noEmailText = !EMAIL_PATTERN.test(visibleText);
  const noPhoneText = !PHONE_PATTERN.test(visibleText);
  const noTestimonialCopy = !/what people say|testimonial|quote grid/i.test(visibleText);
  const checks = {
    statusOk: status === 200,
    noHorizontalOverflow: measurements.htmlScrollWidth <= measurements.innerWidth &&
      measurements.bodyScrollWidth <= measurements.innerWidth,
    noConsoleErrors: consoleErrors.length === 0,
    noPageErrors: pageErrors.length === 0,
    noRequestFailures: requestFailures.length === 0,
    noExternalRequests: externalRequests.length === 0,
    landmarks: measurements.headerCount === 1 && measurements.mainCount === 1 &&
      measurements.footerCount === 1 && measurements.navCount === 1 && measurements.mainId === 'main',
    oneH1: measurements.h1Count === 1,
    skipLink: measurements.skipHref === '#main' && skipFocus.href === '#main',
    skipActivation: skipActivation.hash === '#main' && skipActivation.mainExists,
    focusRing: focusRing.found &&
      focusRing.outlineStyle !== 'none' &&
      Number.parseFloat(focusRing.outlineWidth) >= 2,
    keyboardFaq: !faq.applicable || (faq.opened === true && faq.closed === true),
    reducedMotion: reducedMotion.matches === true && reducedMotion.allZero === true && reducedMotion.activeAnimations === 0,
    noFakeContact: measurements.mailtoLinks === 0 && measurements.telLinks === 0 &&
      measurements.externalLinks === 0 && noEmailText && noPhoneText,
    safeContactFallback: siteId === 'nonprofit'
      ? measurements.hasContactFallback === true
      : manifestPage.urlPath !== '/contact/' || measurements.hasContactFallback === true,
    noTestimonials: measurements.testimonialMarkers === 0 && noTestimonialCopy,
    selfContained: measurements.mediaImages === 0 && measurements.scripts === 0 &&
      measurements.forms === 0 && measurements.noInlineStyle && measurements.noTabindex && measurements.noHiddenContent,
    // Navigation renders the current page once in inline desktop links and
    // once in the shared phone Menu disclosure.
    currentPageNav: measurements.currentPageLinks >= 1 && measurements.currentPageLinks <= 2
  };
  const passed = Object.values(checks).every(Boolean);
  await context.close();

  return {
    site: siteId,
    page: manifestPage.page,
    urlPath: manifestPage.urlPath,
    width,
    height,
    screenshot: screenshotRel,
    screenshotBytes: screenshotStat.byteLength,
    screenshotSha256: sha256(screenshotStat),
    passed,
    checks,
    measurements: {
      scrollWidth: Math.max(measurements.htmlScrollWidth, measurements.bodyScrollWidth),
      innerWidth: measurements.innerWidth,
      headerCount: measurements.headerCount,
      mainCount: measurements.mainCount,
      footerCount: measurements.footerCount,
      h1Count: measurements.h1Count,
      detailCount: measurements.detailCount,
      currentPageLinks: measurements.currentPageLinks,
      hasContactFallback: measurements.hasContactFallback
    },
    keyboard: {
      skipFocus,
      skipActivation,
      focusRing,
      faq
    },
    reducedMotion,
    consoleErrors,
    pageErrors,
    requestFailures,
    externalRequests
  };
}

async function main() {
  const evidenceDir = parseEvidenceDir(process.argv.slice(2));
  const tempRoot = await mkdtemp(join(tmpdir(), 'ws9-browser-evidence-'));
  const servers = [];
  let browser = null;
  try {
    const siteResults = [];
    const harness = [];
    for (const proof of PROOFS) {
      const spec = JSON.parse(await readFile(join(FIXTURE_DIR, proof.file), 'utf8'));
      const bundle = ws9.composeWs9Site(spec, { scopeKey: proof.scopeKey, origin: proof.origin });
      const siteRoot = join(tempRoot, proof.id);
      await writeSite(siteRoot, bundle.files);
      const { server, port } = await startStaticServer(siteRoot);
      servers.push(server);
      harness.push({
        proof,
        bundle,
        siteRoot,
        baseUrl: 'http://127.0.0.1:' + port
      });
      siteResults.push({
        id: proof.id,
        name: spec.name,
        mode: bundle.mode,
        preset: bundle.preset,
        colorMode: bundle.colorMode,
        density: bundle.density,
        branding: bundle.branding,
        brandName: bundle.brandName,
        specDigest: bundle.summary.specDigest,
        approvalDigest: bundle.summary.approvalDigest,
        moduleOrder: bundle.composition.moduleOrder,
        pageOrders: bundle.composition.pageOrders,
        repeatedModuleIds: bundle.composition.repeatedModuleIds,
        repeatedInstances: bundle.composition.repeatedInstances,
        omittedOriginalVariants: bundle.composition.omittedOriginalVariants,
        pages: bundle.exportManifest.pages.map(entry => ({
          page: entry.page,
          urlPath: entry.urlPath,
          localPath: entry.localPath,
          sha256: entry.sha256,
          bytes: entry.bytes
        })),
        localAssetCount: bundle.localAssets.count,
        files: bundle.files.map(file => ({
          path: file.path,
          localPath: file.localPath,
          sha256: file.sha256,
          bytes: file.bytes
        }))
      });
    }

    browser = await chromium.launch({ headless: true });
    const results = [];
    for (const entry of harness) {
      for (const manifestPage of entry.bundle.exportManifest.pages) {
        const slug = pageSlug(manifestPage);
        for (const viewport of ws9.WS9_VIEWPORTS) {
          const screenshotRel = 'screenshots/' + entry.proof.id + '/' + slug + '-' + viewport.width + '.png';
          const result = await auditCase(browser, {
            baseUrl: entry.baseUrl,
            siteId: entry.proof.id,
            manifestPage,
            width: viewport.width,
            height: viewport.height,
            evidenceDir,
            screenshotRel
          });
          results.push(result);
        }
      }
    }

    const failures = results.filter(result => !result.passed);
    const evidence = {
      schema: 'launch-and-own/ws9-browser-evidence',
      version: 1,
      ok: failures.length === 0,
      browser: Object.freeze({
        name: 'chromium',
        version: browser.version()
      }),
      viewports: ws9.WS9_VIEWPORTS,
      screenshotsDirectory: 'screenshots',
      proofs: siteResults,
      results,
      summary: {
        caseCount: results.length,
        passed: results.length - failures.length,
        failed: failures.length,
        widths: ws9.WS9_VIEWPORTS.map(viewport => viewport.width),
        pagesPerSite: Object.fromEntries(siteResults.map(site => [site.id, site.pages.length])),
        screenshotCount: results.length,
        generatedBy: 'packages/site-spec/src/ws9-compose/browser-evidence.mjs'
      }
    };
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(join(evidenceDir, 'browser-evidence.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(evidence, null, 2));
    if (!evidence.ok) process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    for (const server of servers) await new Promise(resolveServer => server.close(() => resolveServer()));
    await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch(error => {
  process.stderr.write('WS9 browser evidence error: ' + (error?.stack || error?.message || String(error)) + '\n');
  process.exitCode = 1;
});
