#!/usr/bin/env node
// WS22 real mobile performance measurement runner (M4 hub #313, work thread
// #383). Test tooling, so it lives under test/: the WS10 gate keeps Node,
// Playwright and browser tooling out of src/.
//
// Serves the exact WS20 local preview bundle read-only from a loopback
// temporary directory and runs Lighthouse mobile (default npm package 13.9.1
// via ephemeral npx, not a project dependency) against Playwright's cached
// Chromium on each representative landing page. Records the full test
// conditions, per-run observations, recomputed target checks and exceptions.
// When Chromium/Lighthouse is unavailable it records explicit unmeasured
// exceptions instead of claiming metrics.
//
// Usage (from repository root, after `npm ci`):
//   node packages/site-spec/test/ws22-independent/performance-qa.mjs \
//     [--evidence-dir <dir>] [--runs <1-3>] [--lighthouse-version <semver>]

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { cpus, homedir, platform, arch, release, tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS22_LIMITS,
  WS22_NOTICE,
  WS22_PERFORMANCE_CONDITIONS_POLICY,
  WS22_PERFORMANCE_SCHEMA,
  WS22_PERFORMANCE_TARGETS,
  WS22_PERFORMANCE_VERSION
} from '../../src/ws22-independent/contract.mjs';
import {
  buildWs22LandingPages,
  buildWs22PerformanceSummary,
  computePerformanceChecks,
  computePerformanceExceptions,
  computeWs22PerformanceDigest,
  formatWs22PerformanceSummary,
  summarizePerformanceRuns,
  validateWs22PerformanceReport
} from '../../src/ws22-independent/index.mjs';
import { ws20 } from '../../src/ws22-independent/repository.mjs';
import { buildWs21Matrix } from '../../src/ws21-run/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const DEFAULT_EVIDENCE_DIR = join(ROOT, 'packages/site-spec/test/ws22-independent/evidence');

function parseArgs(argv) {
  const args = {
    evidenceDir: DEFAULT_EVIDENCE_DIR,
    runs: WS22_PERFORMANCE_CONDITIONS_POLICY.runsPerPage,
    lighthouseVersion: WS22_PERFORMANCE_CONDITIONS_POLICY.lighthouseVersion
  };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') {
      console.log('Usage: node packages/site-spec/test/ws22-independent/performance-qa.mjs [--evidence-dir <dir>] [--runs <1-3>] [--lighthouse-version <semver>]');
      process.exit(0);
    }
    if (raw === '--evidence-dir' || raw === '--runs' || raw === '--lighthouse-version') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Missing value for ' + raw);
      if (raw === '--evidence-dir') args.evidenceDir = resolve(value);
      if (raw === '--runs') {
        const runs = Number(value);
        if (!Number.isInteger(runs) || runs < 1 || runs > WS22_LIMITS.maxRunsPerPage) {
          throw new Error('--runs must be an integer between 1 and ' + WS22_LIMITS.maxRunsPerPage);
        }
        args.runs = runs;
      }
      if (raw === '--lighthouse-version') args.lighthouseVersion = value;
      index += 1;
      continue;
    }
    throw new Error('Unknown argument: ' + raw);
  }
  if (!/^\d+\.\d+\.\d+$/.test(args.lighthouseVersion)) throw new Error('--lighthouse-version must be a semver string');
  return args;
}

function scrub(value) {
  return String(value ?? '')
    .replaceAll(ROOT, '.')
    .replaceAll(homedir(), '~')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function contentTypeFor(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.xml') return 'application/xml; charset=utf-8';
  if (ext === '.txt') return 'text/plain; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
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

async function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  if (process.env.WS22_CHROME_PATH && existsSync(process.env.WS22_CHROME_PATH)) return process.env.WS22_CHROME_PATH;
  try {
    const playwright = await import('playwright');
    const executable = playwright.chromium.executablePath();
    if (typeof executable === 'string' && existsSync(executable)) return executable;
  } catch {
    // Playwright is optional for measurement; CHROME_PATH remains supported.
  }
  return null;
}

// Async spawn keeps this process's loopback static server responsive while
// Lighthouse runs in a child process.
function runLighthouse({ url, outputPath, chromePath, lighthouseVersion }) {
  const args = [
    '--yes',
    'lighthouse@' + lighthouseVersion,
    url,
    '--quiet',
    '--output=json',
    '--output-path=' + outputPath,
    '--only-categories=performance',
    '--form-factor=mobile',
    '--throttling-method=simulate',
    '--max-wait-for-load=45000',
    '--chrome-flags=--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage'
  ];
  return new Promise(resolveRun => {
    let settled = false;
    let timer = null;
    let stdout = '';
    let stderr = '';
    const finish = result => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      resolveRun(result);
    };
    const parseResult = (status, signal) => {
      if (status !== 0) {
        const detail = scrub((stderr || stdout || '').split('\n').slice(-2).join(' '));
        finish({ ok: false, reason: 'lighthouse_exit_' + String(status ?? signal ?? 'unknown') + ': ' + detail });
        return;
      }
      let report;
      try {
        report = JSON.parse(readFileSync(outputPath, 'utf8'));
      } catch (error) {
        finish({ ok: false, reason: 'lighthouse_report_unreadable: ' + scrub(error?.message ?? String(error)) });
        return;
      }
      const score = report?.categories?.performance?.score;
      const auditValue = id => report?.audits?.[id]?.numericValue;
      const numeric = {
        lighthousePerformanceScore: typeof score === 'number' ? Math.round(score * 100) : null,
        lcpMs: auditValue('largest-contentful-paint'),
        cls: auditValue('cumulative-layout-shift'),
        fcpMs: auditValue('first-contentful-paint'),
        totalBlockingTimeMs: auditValue('total-blocking-time'),
        speedIndexMs: auditValue('speed-index'),
        totalByteWeight: auditValue('total-byte-weight')
      };
      for (const [key, value] of Object.entries(numeric)) {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          finish({ ok: false, reason: 'lighthouse_metric_missing: ' + key });
          return;
        }
      }
      const benchmarkIndex = report?.environment?.benchmarkIndex;
      if (typeof benchmarkIndex !== 'number' || !Number.isFinite(benchmarkIndex) || benchmarkIndex <= 0) {
        finish({ ok: false, reason: 'lighthouse_benchmark_index_missing' });
        return;
      }
      if (typeof report.lighthouseVersion !== 'string' || typeof report.fetchTime !== 'string') {
        finish({ ok: false, reason: 'lighthouse_metadata_missing' });
        return;
      }
      finish({
        ok: true,
        run: {
          fetchTime: report.fetchTime,
          lighthouseVersion: report.lighthouseVersion,
          lighthousePerformanceScore: numeric.lighthousePerformanceScore,
          lcpMs: roundTo(numeric.lcpMs, 2),
          cls: roundTo(numeric.cls, 4),
          fcpMs: roundTo(numeric.fcpMs, 2),
          totalBlockingTimeMs: roundTo(numeric.totalBlockingTimeMs, 2),
          speedIndexMs: roundTo(numeric.speedIndexMs, 2),
          totalByteWeight: Math.round(numeric.totalByteWeight),
          benchmarkIndex
        },
        configSettings: report.configSettings,
        environment: report.environment
      });
    };
    let child;
    try {
      child = spawn('npx', args, {
        cwd: ROOT,
        env: { ...process.env, CHROME_PATH: chromePath },
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (error) {
      finish({ ok: false, reason: 'lighthouse_spawn_failed: ' + scrub(error?.message ?? String(error)) });
      return;
    }
    timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* child already exited */ }
      finish({ ok: false, reason: 'lighthouse_timeout_after_120000ms' });
    }, 120000);
    child.stdout.on('data', chunk => {
      if (stdout.length < 16384) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', chunk => {
      if (stderr.length < 16384) stderr += chunk.toString('utf8');
    });
    child.on('error', error => {
      finish({ ok: false, reason: 'lighthouse_spawn_failed: ' + scrub(error?.message ?? String(error)) });
    });
    child.on('close', (status, signal) => parseResult(status, signal));
  });
}

function fallbackConditions({ lighthouseVersion, runs, command, reason }) {
  const policy = WS22_PERFORMANCE_CONDITIONS_POLICY;
  return {
    tool: 'lighthouse',
    toolAvailable: false,
    lighthouseVersion,
    formFactor: policy.formFactor,
    screenEmulation: {
      mobile: policy.screenEmulation.mobile,
      width: policy.screenEmulation.width,
      height: policy.screenEmulation.height,
      deviceScaleFactor: policy.screenEmulation.deviceScaleFactor
    },
    throttlingMethod: policy.throttlingMethod,
    throttling: {
      rttMs: policy.throttling.rttMs,
      throughputKbps: policy.throttling.throughputKbps,
      cpuSlowdownMultiplier: policy.throttling.cpuSlowdownMultiplier,
      requestLatencyMs: 562.5,
      downloadThroughputKbps: 1474.56,
      uploadThroughputKbps: 675
    },
    runsPerPage: runs,
    server: { ...policy.server },
    recordedAt: new Date().toISOString(),
    command,
    nodeVersion: process.version,
    platform: platform() + ' ' + arch() + ' ' + release(),
    cpuModel: cpus()[0]?.model ?? 'unknown',
    browserUserAgent: 'unavailable',
    networkUserAgent: 'unavailable',
    pageSource: 'WS20 local preview bundle served read-only from a loopback temporary directory',
    toolNote: reason
  };
}

function measuredConditions({ firstSuccess, runs, command }) {
  const settings = firstSuccess.configSettings ?? {};
  const throttling = settings.throttling ?? {};
  const screen = settings.screenEmulation ?? {};
  return {
    tool: 'lighthouse',
    toolAvailable: true,
    lighthouseVersion: firstSuccess.run.lighthouseVersion,
    formFactor: settings.formFactor,
    screenEmulation: {
      mobile: screen.mobile,
      width: screen.width,
      height: screen.height,
      deviceScaleFactor: screen.deviceScaleFactor
    },
    throttlingMethod: settings.throttlingMethod,
    throttling: {
      rttMs: throttling.rttMs,
      throughputKbps: throttling.throughputKbps,
      cpuSlowdownMultiplier: throttling.cpuSlowdownMultiplier,
      requestLatencyMs: throttling.requestLatencyMs,
      downloadThroughputKbps: throttling.downloadThroughputKbps,
      uploadThroughputKbps: throttling.uploadThroughputKbps
    },
    runsPerPage: runs,
    server: { ...WS22_PERFORMANCE_CONDITIONS_POLICY.server },
    recordedAt: new Date().toISOString(),
    command,
    nodeVersion: process.version,
    platform: platform() + ' ' + arch() + ' ' + release(),
    cpuModel: cpus()[0]?.model ?? 'unknown',
    browserUserAgent: typeof firstSuccess.environment?.hostUserAgent === 'string' ? firstSuccess.environment.hostUserAgent : 'unavailable',
    networkUserAgent: typeof firstSuccess.environment?.networkUserAgent === 'string' ? firstSuccess.environment.networkUserAgent : 'unavailable',
    pageSource: 'WS20 local preview bundle composed live from WS18/WS19 fixtures and served read-only from a loopback temporary directory'
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const preview = ws20.composeWs20Preview();
  const matrix = buildWs21Matrix();
  const landingPages = buildWs22LandingPages(preview);
  const tempRoot = await mkdtemp(join(tmpdir(), 'ws22-performance-'));
  let server = null;
  try {
    await writeFiles(tempRoot, preview.files);
    const started = await startStaticServer(tempRoot);
    server = started.server;
    const baseUrl = started.baseUrl;
    const chromePath = await findChrome();
    const command = 'npx --yes lighthouse@' + args.lighthouseVersion +
      ' <loopback-preview-url> --quiet --output=json --only-categories=performance --form-factor=mobile --throttling-method=simulate --chrome-flags="--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage"';
    let firstSuccess = null;
    const pages = [];
    for (const landing of landingPages) {
      const url = baseUrl + '/' + landing.localPath;
      const runs = [];
      let failureReason = null;
      if (!chromePath) {
        failureReason = 'chromium_unavailable: set CHROME_PATH or install Playwright Chromium with npm ci';
      } else {
        for (let runIndex = 0; runIndex < args.runs; runIndex += 1) {
          const outputPath = join(tempRoot, 'lighthouse-' + landing.siteId + '-' + landing.pageId + '-' + runIndex + '.json');
          const result = await runLighthouse({ url, outputPath, chromePath, lighthouseVersion: args.lighthouseVersion });
          if (!result.ok) {
            failureReason = result.reason;
            break;
          }
          runs.push(result.run);
          if (!firstSuccess) firstSuccess = result;
        }
      }
      if (failureReason !== null || runs.length !== args.runs) {
        const reason = scrub(failureReason ?? 'lighthouse_run_failed').slice(0, WS22_LIMITS.maxMessageChars);
        pages.push({
          id: landing.id,
          siteId: landing.siteId,
          pageId: landing.pageId,
          urlPath: landing.urlPath,
          localPath: landing.localPath,
          pageSha256: landing.pageSha256,
          measured: false,
          status: 'unmeasured',
          metrics: null,
          checks: null,
          exceptions: [{
            metric: 'measurement',
            measured: null,
            threshold: 'lighthouse-mobile',
            operator: null,
            reason
          }],
          unmeasuredReason: reason,
          runs: []
        });
        continue;
      }
      const metrics = summarizePerformanceRuns(runs);
      const checks = computePerformanceChecks(metrics);
      const exceptions = computePerformanceExceptions(metrics, checks);
      const passed = checks.lighthousePerformance && checks.lcp && checks.cls;
      pages.push({
        id: landing.id,
        siteId: landing.siteId,
        pageId: landing.pageId,
        urlPath: landing.urlPath,
        localPath: landing.localPath,
        pageSha256: landing.pageSha256,
        measured: true,
        status: passed ? 'pass' : 'exception',
        metrics,
        checks,
        exceptions,
        unmeasuredReason: null,
        runs
      });
    }
    const conditions = firstSuccess
      ? measuredConditions({ firstSuccess, runs: args.runs, command })
      : fallbackConditions({
        lighthouseVersion: args.lighthouseVersion,
        runs: args.runs,
        command,
        reason: chromePath ? 'no_lighthouse_run_completed' : 'chromium_unavailable'
      });
    const summary = buildWs22PerformanceSummary(pages);
    const report = {
      schema: WS22_PERFORMANCE_SCHEMA,
      version: WS22_PERFORMANCE_VERSION,
      ok: summary.targetMet,
      notice: WS22_NOTICE,
      catalogRevision: matrix.catalogRevision,
      matrixDigest: matrix.matrixDigest,
      targets: {
        tool: WS22_PERFORMANCE_TARGETS.tool,
        lighthousePerformanceMin: WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin,
        lcpMsMax: WS22_PERFORMANCE_TARGETS.lcpMsMax,
        clsMax: WS22_PERFORMANCE_TARGETS.clsMax,
        formFactor: WS22_PERFORMANCE_TARGETS.formFactor,
        representativePageIds: [...WS22_PERFORMANCE_TARGETS.representativePageIds]
      },
      conditions,
      pages,
      exceptions: pages.flatMap(page => page.exceptions.map(exception => ({ pageId: page.id, ...exception }))),
      summary
    };
    report.performanceDigest = computeWs22PerformanceDigest(report);
    const validation = validateWs22PerformanceReport(report, {
      expectedCatalogRevision: matrix.catalogRevision,
      expectedMatrixDigest: matrix.matrixDigest,
      expectedLandingPages: landingPages
    });
    if (!validation.ok) {
      console.error('WS22 performance report failed its own validator: ' + validation.formattedErrors.join('; '));
      process.exitCode = 1;
      return;
    }
    await mkdir(args.evidenceDir, { recursive: true });
    const outPath = join(args.evidenceDir, 'performance-report.json');
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(formatWs22PerformanceSummary(report));
    console.log('conditions: lighthouse ' + report.conditions.lighthouseVersion +
      ' · formFactor ' + report.conditions.formFactor +
      ' · ' + report.conditions.screenEmulation.width + 'x' + report.conditions.screenEmulation.height +
      ' @' + report.conditions.screenEmulation.deviceScaleFactor +
      ' · ' + report.conditions.throttlingMethod + ' throttling ' +
      report.conditions.throttling.rttMs + 'ms/' + report.conditions.throttling.throughputKbps + 'kbps/' +
      report.conditions.throttling.cpuSlowdownMultiplier + 'x CPU · runs ' + report.conditions.runsPerPage);
    console.log('report: ' + outPath);
    console.log('performance digest: ' + report.performanceDigest);
    // Valid evidence exits 0 even when exceptions are recorded; the report
    // status and handoff carry the honest target/exceptions state.
    process.exitCode = 0;
  } finally {
    if (server) server.close();
    await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

// node --test also loads every module under test/; only run the measurement
// when this script is launched directly outside the test runner.
if (!process.env.NODE_TEST_CONTEXT && import.meta.url === new URL('file://' + process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.stack ?? String(error));
    process.exit(1);
  });
}

export { main };
