// WS29 pure verification helpers (M6 hub #313).
//
// Pure ESM: no Node built-ins, filesystem writes, network calls, callbacks or
// provider bindings. This module audits already-composed WS18/WS19 bundles, the
// WS26 preview and WS27 standalone export manifests and WS28 contact outputs.
// Node-only orchestration (reading fixtures, temp preview/export directories,
// clean-environment build spawn) lives in ./runner.js and ./cli.js.

import { sha256Hex, validateScopedCss } from '../../../../src/ws2-define/index.mjs';
import { utf8ByteLength } from '../../../../src/ws3-define/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import * as ws19 from '../ws19-multi/index.mjs';
import * as ws28 from '../ws28-contact/index.js';
import { canonicalJson } from '../ws23-verify/shared.js';

export const WS29_CHECK_SCHEMA = 'launch-and-own/ws29-integration-check';
export const WS29_CHECK_VERSION = 1;
export const WS29_MANIFEST_COMPARISON_SCHEMA = 'launch-and-own/ws29-manifest-comparison';
export const WS29_MANIFEST_COMPARISON_VERSION = 1;

export function createCheckCollector() {
  const checks = [];
  return {
    checks,
    add(group, id, ok, details = null) {
      checks.push({
        schema: WS29_CHECK_SCHEMA,
        version: WS29_CHECK_VERSION,
        group,
        id,
        ok: Boolean(ok),
        ...(details !== null ? { details } : {})
      });
      return Boolean(ok);
    }
  };
}

function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);?/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function stripStyleBlocks(html) {
  return String(html).replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
}

const FORBIDDEN_CLAIM_PATTERNS = Object.freeze([
  Object.freeze({
    id: 'checkout-action',
    pattern: /\b(?:buy\s+now|add\s+to\s+cart|proceed\s+to\s+checkout|checkout\s+now|secure\s+checkout|complete\s+purchase|place\s+order|pay\s+now|payment\s+successful|order\s+confirmed|purchase\s+complete|start\s+free\s+trial)\b/i
  }),
  Object.freeze({
    id: 'form-send-claim',
    pattern: /\b(?:message|form|enquiry|inquiry|request)\s+(?:has\s+been\s+)?(?:sent|submitted|received)\b/i
  }),
  Object.freeze({
    id: 'thanks-for-send',
    pattern: /\bthank(?:s| you)\s+for\s+(?:your\s+)?(?:message|order|purchase|payment|subscribing|enquiry|inquiry)\b/i
  }),
  Object.freeze({
    id: 'submitted-success',
    pattern: /\bsubmitted\s+successfully\b/i
  }),
  Object.freeze({
    id: 'checkout-link',
    pattern: /href\s*=\s*["'][^"']*(?:\/checkout\b|\/cart\b|stripe\.com|paypal\.com)[^"']*["']/i
  }),
  Object.freeze({
    id: 'checkout-action-attr',
    pattern: /action\s*=\s*["'][^"']*(?:\/checkout\b|\/pay\b|stripe\.com|paypal\.com)[^"']*["']/i
  })
]);

// Refuses an interactive checkout/form claim and a positive send/checkout
// message. Honest policy notes such as "no real payment is collected" and
// "nothing was sent" do not match. Configured WS28 idle form markup is allowed
// only when allowApprovedForm is true.
export function scanForUnsupportedClaims(html, {
  allowApprovedForm = false,
  allowSubmittedNotice = false
} = {}) {
  const markup = stripStyleBlocks(html);
  const findings = [];
  if (!allowApprovedForm) {
    for (const [code, pattern] of [
      ['form_markup', /<form\b/i],
      ['input_markup', /<(?:input|textarea|select)\b/i],
      ['button_markup', /<button\b/i],
      ['form_action', /\baction\s*=/i]
    ]) {
      if (pattern.test(markup)) findings.push({ code, detail: 'Interactive form/checkout markup found in static output' });
    }
  }
  for (const entry of FORBIDDEN_CLAIM_PATTERNS) {
    if (allowSubmittedNotice && (entry.id === 'form-send-claim' || entry.id === 'thanks-for-send')) continue;
    const match = entry.pattern.exec(markup);
    if (match) {
      findings.push({
        code: entry.id,
        detail: 'Unsupported claim matched: ' + match[0].slice(0, 80)
      });
    }
  }
  return { ok: findings.length === 0, findings };
}

function findStyleBlocks(html) {
  const blocks = [];
  for (const match of html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi)) {
    blocks.push({ attributes: match[1], css: match[2] });
  }
  return blocks;
}

function rootScopeId(html) {
  const explicit = /<div class="lo-root" data-lo-scope="(lo-[a-f0-9]{12})">/.exec(html);
  if (explicit) return explicit[1];
  const any = /data-lo-scope="(lo-[a-f0-9]{12})"/.exec(html);
  return any ? any[1] : null;
}

// Proves the frozen WS2 scoped-CSS contract plus responsive/focus/touch/reduced
// motion rules for one composed page. allowedVars comes from the validated
// appearance/brand tokens, never caller input.
export function auditScopedCssHtml(html, { appearance, stylesheet, label = 'page' } = {}) {
  const failures = [];
  const authenticAppearance = resolveAppearance({
    preset: appearance?.preset,
    colorMode: appearance?.colorMode,
    density: appearance?.density,
    branding: appearance?.branding
  });
  const rootId = rootScopeId(html);
  if (!rootId) failures.push('missing_root_scope_id');
  const blocks = findStyleBlocks(html);
  if (stylesheet && html.includes('rel="stylesheet"')) {
    blocks.push({ attributes: '', css: stylesheet.content });
  }
  if (blocks.length === 0) failures.push('missing_style_block');
  const allCss = blocks.map(block => block.css).join('\n');
  for (const block of blocks) {
    if (block.attributes.trim() !== '') failures.push('style_block_attributes_forbidden');
    if (rootId) {
      const check = validateScopedCss(block.css, {
        instanceId: rootId,
        allowedVars: authenticAppearance.cssVars
      });
      if (!check.ok) {
        failures.push('validate_scoped_css:' + check.errors.slice(0, 4).join(','));
      }
    }
  }
  const mediaQueries = [...new Set([...allCss.matchAll(/@media\s*\(([^)]+)\)\s*\{/g)].map(match => match[1].trim()))];
  const hasResponsive640 = /@media\s*\(max-width:\s*640px\)/.test(allCss);
  const hasResponsive720 = /@media\s*\(min-width:\s*720px\)/.test(allCss);
  const hasResponsive1024 = /@media\s*\(min-width:\s*1024px\)/.test(allCss);
  const hasFocusVisible = /:focus-visible/.test(allCss);
  const hasTouchTarget = /min-height:\s*var\(--lo-density-touch-target\)/.test(allCss);
  const hasReducedMotion = /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(allCss);
  const hasUrl = /url\s*\(/i.test(allCss);
  const hasImport = /@import\b/i.test(allCss);
  if (!hasResponsive640 || !hasResponsive720 || !hasResponsive1024) failures.push('missing_responsive_breakpoints');
  if (!hasFocusVisible) failures.push('missing_focus_visible');
  if (!hasTouchTarget) failures.push('missing_touch_target');
  if (!hasReducedMotion) failures.push('missing_reduced_motion');
  if (hasUrl) failures.push('css_url_forbidden');
  if (hasImport) failures.push('css_import_forbidden');
  if (!hasReducedMotion) failures.push('reduced_motion_missing');
  return {
    ok: failures.length === 0,
    label,
    rootId,
    failures,
    styleBlockCount: blocks.length,
    mediaQueries,
    hasResponsive640,
    hasResponsive720,
    hasResponsive1024,
    hasFocusVisible,
    hasTouchTarget,
    hasReducedMotion
  };
}

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

// Proves responsive/keyboard-a11y markup contracts without launching a browser:
// landmarks, one h1, skip link, responsive native disclosure navigation,
// aria-current, visible focus rules, touch targets, reduced motion, no scripts,
// remote assets, inline handlers or positive tabindex.
export function auditMarkupA11y(html, {
  label = 'page',
  layout = 'single-page',
  responsiveNav = false
} = {}) {
  const failures = [];
  if (!/^<!doctype html>/i.test(html)) failures.push('doctype_missing');
  if (!/<html\b[^>]*\blang="en"/i.test(html)) failures.push('lang_missing');
  if (!/<meta\s+charset="utf-8">/i.test(html)) failures.push('charset_missing');
  if (!/<meta\s+name="viewport"\s+content="width=device-width,initial-scale=1">/i.test(html)) failures.push('viewport_missing');
  if (!/<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]+">/i.test(html)) failures.push('csp_missing');
  if (!/<header\b/i.test(html)) failures.push('header_missing');
  if (countMatches(html, /<main\b/gi) !== 1) failures.push('main_count_invalid');
  if (!/<main\b[^>]*\bid="main"/i.test(html)) failures.push('main_id_missing');
  if (countMatches(html, /<footer\b/gi) !== 1) failures.push('footer_missing');
  if (countMatches(html, /<h1\b/gi) !== 1) failures.push('h1_count_invalid');
  if (!/<a\b[^>]*\bhref="#main"[^>]*>/i.test(html)) failures.push('skip_link_missing');
  if (!/<nav\b[^>]*\baria-label="Main navigation"/i.test(html)) failures.push('nav_label_missing');
  if (layout === 'multi-page' && !/\baria-current="page"/i.test(html)) failures.push('aria_current_missing');
  const summaryCount = countMatches(html, /<summary\b/gi);
  const detailsCount = countMatches(html, /<details\b/gi);
  if (summaryCount < detailsCount) failures.push('details_without_summary');
  if (responsiveNav && !/<details\b[^>]*>[\s\S]{0,200}?<summary\b[^>]*>\s*Menu\s*<\/summary>/i.test(html)) {
    failures.push('responsive_menu_summary_missing');
  }
  for (const [code, pattern] of [
    ['script_forbidden', /<script\b/i],
    ['img_forbidden', /<img\b/i],
    ['picture_forbidden', /<picture\b/i],
    ['iframe_forbidden', /<iframe\b/i],
    ['link_tag_forbidden', /<\/?link\b/i],
    ['src_attribute_forbidden', /\bsrc\s*=/i],
    ['inline_style_forbidden', /\bstyle\s*=/i],
    ['inline_event_handler_forbidden', /<[^>]+\son[a-z]+\s*=/i],
    // Attribute-aware so "inert" inside a quoted value does not match.
    ['inert_forbidden', /<[a-z][^\s/>]*(?:\s+(?!inert[\s=/>])[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s+inert(?=[\s=/>])/i],
    ['form_forbidden', /<form\b/i],
    ['input_forbidden', /<(?:input|textarea|select|button)\b/i],
    ['css_url_forbidden', /url\s*\(/i],
    ['css_import_forbidden', /@import\b/i],
    ['javascript_url_forbidden', /javascript:/i],
    ['positive_tabindex', /\btabindex\s*=\s*["']?[1-9]/i]
  ]) {
    if (pattern.test(html.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/, ''))) failures.push(code);
  }
  return {
    ok: failures.length === 0,
    label,
    layout,
    responsiveNav,
    failures,
    detailsCount,
    summaryCount,
    ariaCurrentCount: countMatches(html, /\baria-current="page"/gi)
  };
}

function idsIn(html) {
  const ids = new Set();
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) ids.add(decodeHtmlEntities(match[1]));
  return ids;
}

function resolveUrlPath(baseUrlPath, pathPart) {
  if (pathPart.startsWith('/')) return pathPart;
  const baseParts = baseUrlPath.split('/').slice(0, -1);
  for (const part of pathPart.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (baseParts.length === 0) return null;
      baseParts.pop();
      continue;
    }
    baseParts.push(part);
  }
  return '/' + baseParts.filter(Boolean).join('/') + (pathPart.endsWith('/') ? '/' : '');
}

// Every generated <a href> must resolve to an emitted route/file, an id on the
// target page, or the validated .example contact mailto; no external schemes,
// remote assets, query strings, traversal or protocol-relative URLs.
export function auditLinks({ pages, routeMap, filesByLocalPath, contactEmail }) {
  const failures = [];
  let linkCount = 0;
  let fragmentCount = 0;
  for (const page of pages) {
    const pageHtml = page.html;
    const pageIds = idsIn(pageHtml);
    const baseUrl = page.urlPath ?? '/';
    for (const match of pageHtml.matchAll(/<a\b[^>]*\bhref="([^"]*)"/gi)) {
      const raw = decodeHtmlEntities(match[1]);
      linkCount += 1;
      if (raw.length === 0) {
        failures.push({ page: page.label, href: raw, reason: 'empty_href' });
        continue;
      }
      if (raw.startsWith('mailto:')) {
        if (raw !== 'mailto:' + contactEmail) {
          failures.push({ page: page.label, href: raw, reason: 'contact_email_mismatch' });
        }
        if (!contactEmail.endsWith('.example')) {
          failures.push({ page: page.label, href: raw, reason: 'demo_email_not_example' });
        }
        continue;
      }
      if (raw.startsWith('tel:')) {
        failures.push({ page: page.label, href: raw, reason: 'phone_link_forbidden' });
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) {
        failures.push({ page: page.label, href: raw, reason: 'external_or_scheme_href' });
        continue;
      }
      if (raw.includes('?') || raw.includes('%') || raw.includes('\\') || raw.includes('..')) {
        failures.push({ page: page.label, href: raw, reason: 'unsafe_href' });
        continue;
      }
      const hashIndex = raw.indexOf('#');
      const pathPart = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
      const fragment = hashIndex === -1 ? '' : decodeHtmlEntities(raw.slice(hashIndex + 1));
      let targetUrlPath = baseUrl;
      if (pathPart.length > 0) {
        targetUrlPath = resolveUrlPath(baseUrl, pathPart);
        if (!targetUrlPath || !routeMap.has(targetUrlPath)) {
          failures.push({ page: page.label, href: raw, reason: 'missing_route_target' });
          continue;
        }
      }
      const target = routeMap.get(targetUrlPath);
      if (!target || !filesByLocalPath.has(target.localPath)) {
        failures.push({ page: page.label, href: raw, reason: 'missing_target_file' });
        continue;
      }
      if (fragment.length > 0) {
        fragmentCount += 1;
        const targetHtml = filesByLocalPath.get(target.localPath);
        if (!idsIn(targetHtml).has(fragment)) {
          failures.push({ page: page.label, href: raw, reason: 'missing_target_fragment' });
        }
      }
    }
  }
  return {
    ok: failures.length === 0,
    linkCount,
    fragmentCount,
    failures
  };
}

function repeatedOccurrencesForBundle(bundle) {
  const occurrences = new Map();
  for (const pageSlot of bundle.renderResult.slots.pages) {
    for (const slot of pageSlot.slots) {
      if (!occurrences.has(slot.moduleId)) occurrences.set(slot.moduleId, []);
      occurrences.get(slot.moduleId).push({
        page: pageSlot.page,
        path: pageSlot.path,
        instanceId: slot.instanceId,
        slot: slot.slot
      });
    }
  }
  return occurrences;
}

function repeatedOccurrencesForWs19(bundle) {
  const occurrences = new Map();
  for (const page of bundle.renderResult.pages) {
    const anchors = bundle.anchors[page.pageId] ?? [];
    for (const anchor of anchors) {
      if (!occurrences.has(anchor.moduleId)) occurrences.set(anchor.moduleId, []);
      occurrences.get(anchor.moduleId).push({
        pageId: page.pageId,
        path: page.path,
        instanceId: anchor.instanceId,
        slot: anchor.slot,
        html: page.html
      });
    }
  }
  return occurrences;
}

function appearanceFromBundle(bundle) {
  return {
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    branding: bundle.branding
  };
}

function manifestPageRoutes(bundle) {
  const map = new Map();
  for (const page of bundle.exportManifest.pages) {
    map.set(page.urlPath, { localPath: page.localPath, path: page.path });
    for (const alias of page.urlAliases ?? []) {
      map.set(alias, { localPath: page.localPath, path: page.path });
    }
  }
  return map;
}

function pageHtmlByPath(pages) {
  return new Map(pages.map(page => [page.path, page.html]));
}

export function auditIndustryPreset({
  preset,
  presetMeta,
  spec,
  bundle,
  repeatedExpectations
}) {
  const checks = [];
  const add = (group, id, ok, details = null) => checks.push({
    schema: WS29_CHECK_SCHEMA,
    version: WS29_CHECK_VERSION,
    group,
    id: `${preset.id}:${id}`,
    ok: Boolean(ok),
    ...(details !== null ? { details } : {})
  });

  const validation = ws18.validateWs18Spec(spec, { scopeKey: presetMeta.scopeKey });
  add('vertical-presets', 'spec-valid', validation.ok, {
    mode: validation.mode,
    specVersion: validation.specVersion,
    errors: validation.errors.map(entry => entry.code)
  });
  const pages = bundle.renderResult.pages;
  const pagePaths = pages.map(page => page.path);
  const routeMatches = preset.layout === bundle.mode &&
    bundle.summary.pageCount === preset.pageCount &&
    canonicalJson(pagePaths) === canonicalJson([...preset.routePaths]);
  add('vertical-presets', 'layout-pages', routeMatches, {
    layout: bundle.mode,
    pageCount: pages.length,
    routePaths: pagePaths
  });
  const renderCheck = ws18.validateWs18RenderResult(bundle.renderResult, {
    spec,
    scopeKey: presetMeta.scopeKey
  });
  add('vertical-presets', 'render-result', renderCheck.ok, {
    errors: renderCheck.errors.map(entry => entry.code)
  });
  const manifestCheck = ws18.validateWs18ExportManifest(bundle.exportManifest, {
    spec,
    pages
  });
  add('vertical-presets', 'export-manifest', manifestCheck.ok &&
    bundle.exportManifest.pageCount === pages.length &&
    bundle.exportManifest.approvalDigest === bundle.renderResult.digest, {
    errors: manifestCheck.errors.map(entry => entry.code),
    pageCount: bundle.exportManifest.pageCount,
    approvalDigestMatches: bundle.exportManifest.approvalDigest === bundle.renderResult.digest
  });
  let fileIntegrity = true;
  for (const file of bundle.files) {
    if (typeof file.content !== 'string' || sha256Hex(file.content) !== file.sha256 ||
      utf8ByteLength(file.content) !== file.bytes) fileIntegrity = false;
  }
  add('vertical-presets', 'file-digests', fileIntegrity, {
    fileCount: bundle.files.length
  });

  // Repeated module proof: exact expected repeated module ids/counts and
  // distinct deterministic instance IDs with anchors present in page HTML.
  const occurrences = repeatedOccurrencesForBundle(bundle);
  for (const expected of repeatedExpectations) {
    const instances = occurrences.get(expected.moduleId) ?? [];
    const uniqueIds = [...new Set(instances.map(entry => entry.instanceId))];
    const anchorsPresent = instances.every(entry => {
      const html = pageHtmlByPath(pages).get(entry.path) ?? '';
      return html.includes('id="' + entry.instanceId + '"') ||
        html.includes('data-lo-scope="' + entry.instanceId + '"');
    });
    const scopeOk = expected.scope === 'same-page'
      ? new Set(instances.map(entry => entry.path)).size === 1
      : new Set(instances.map(entry => entry.path)).size >= 2;
    add('repeated-modules', `repeated:${expected.moduleId}`, instances.length === expected.count &&
      uniqueIds.length === instances.length && anchorsPresent && scopeOk, {
      moduleId: expected.moduleId,
      expectedCount: expected.count,
      observedCount: instances.length,
      uniqueInstanceIds: uniqueIds.length,
      anchorsPresent,
      scope: expected.scope
    });
  }
  const allContentIds = bundle.renderResult.slots.pages
    .flatMap(pageSlot => pageSlot.slots.map(slot => slot.instanceId));
  const allContentSlots = allContentIds.length;
  add('repeated-modules', 'slot-instance-ids', new Set(allContentIds).size === allContentSlots, {
    contentSlots: allContentSlots,
    uniqueInstanceIds: new Set(allContentIds).size
  });

  // Links resolve to emitted files, local anchors or the validated demo mailto.
  const manifestByPath = new Map(bundle.exportManifest.pages.map(page => [page.path, page]));
  const linkPages = pages.map(page => ({
    label: `${preset.id}:${page.path}`,
    html: page.html,
    urlPath: manifestByPath.get(page.path)?.urlPath ?? '/'
  }));
  const routeMap = manifestPageRoutes(bundle);
  const filesByLocalPath = new Map(bundle.files.map(file => [file.localPath, file.content]));
  const linkAudit = auditLinks({
    pages: linkPages,
    routeMap,
    filesByLocalPath,
    contactEmail: spec.contactEmail
  });
  add('links', 'all-links-resolve', linkAudit.ok, {
    linkCount: linkAudit.linkCount,
    fragmentCount: linkAudit.fragmentCount,
    failures: linkAudit.failures.slice(0, 8)
  });

  // Scoped CSS proof per page using the frozen WS2 validator.
  const appearance = appearanceFromBundle(bundle);
  const cssAudits = pages.map(page => auditScopedCssHtml(page.html, {
    appearance,
    stylesheet: bundle.renderResult.stylesheet,
    label: `${preset.id}:${page.path}`
  }));
  add('scoped-css', 'scoped-css-valid', cssAudits.every(entry => entry.ok), {
    pageCount: cssAudits.length,
    rootScopeIds: cssAudits.map(entry => entry.rootId),
    mediaQueries: [...new Set(cssAudits.flatMap(entry => entry.mediaQueries))],
    hasFocusVisible: cssAudits.every(entry => entry.hasFocusVisible),
    hasTouchTarget: cssAudits.every(entry => entry.hasTouchTarget),
    hasReducedMotion: cssAudits.every(entry => entry.hasReducedMotion),
    failures: cssAudits.flatMap(entry => entry.failures.map(failure => entry.label + ':' + failure)).slice(0, 8)
  });

  // Responsive/keyboard markup proof.
  const responsiveNav = presetMeta.shell.some(id => id.startsWith('navigation.'));
  const a11yAudits = pages.map(page => auditMarkupA11y(page.html, {
    label: `${preset.id}:${page.path}`,
    layout: preset.layout,
    responsiveNav
  }));
  add('responsive-keyboard-a11y', 'responsive-keyboard-markup', a11yAudits.every(entry => entry.ok), {
    pageCount: a11yAudits.length,
    responsiveNav,
    detailsSummary: a11yAudits.reduce((total, entry) => total + entry.detailsCount, 0),
    ariaCurrent: a11yAudits.reduce((total, entry) => total + entry.ariaCurrentCount, 0),
    failures: a11yAudits.flatMap(entry => entry.failures.map(failure => entry.label + ':' + failure)).slice(0, 8)
  });

  // No functional checkout or form-send claim on static preset output.
  const claimFindings = [];
  let pricingPolicyNote = 0;
  for (const page of pages) {
    const scanned = scanForUnsupportedClaims(page.html);
    if (!scanned.ok) {
      claimFindings.push(...scanned.findings.map(finding => ({
        page: page.path,
        code: finding.code,
        detail: finding.detail
      })));
    }
    pricingPolicyNote += countMatches(stripStyleBlocks(page.html), /no real payment is collected/gi);
  }
  const honestPricingOk = !['wellness-creator', 'professional-services'].includes(preset.id) ||
    pricingPolicyNote > 0;
  add('no-checkout-or-form-claims', 'static-no-checkout-or-form', claimFindings.length === 0 && honestPricingOk, {
    formsFound: countMatches(pages.map(page => page.html).join('\n'), /<form\b/gi),
    checkoutClaimFindings: claimFindings.slice(0, 8),
    honestPricingPolicyNotes: pricingPolicyNote
  });

  return {
    checks,
    summary: {
      id: preset.id,
      layout: bundle.mode,
      pageCount: pages.length,
      fileCount: bundle.files.length,
      specDigest: bundle.exportManifest.specDigest,
      approvalDigest: bundle.renderResult.digest,
      assetRights: bundle.assetRights.ownedCount,
      fileDigests: bundle.files.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      }))
    }
  };
}

export function auditRouteBundle({
  fixture,
  spec,
  bundle,
  origin
}) {
  const checks = [];
  const add = (group, id, ok, details = null) => checks.push({
    schema: WS29_CHECK_SCHEMA,
    version: WS29_CHECK_VERSION,
    group,
    id: `${fixture.id}:${id}`,
    ok: Boolean(ok),
    ...(details !== null ? { details } : {})
  });

  const validation = ws19.validateWs19Spec(spec);
  add('route-layouts', 'spec-valid', validation.ok, {
    mode: validation.mode,
    errors: validation.errors.map(entry => entry.code)
  });
  const routeUrls = bundle.routes.map(route => route.urlPath);
  const layoutOk = bundle.mode === fixture.layout &&
    canonicalJson(routeUrls) === canonicalJson([...fixture.routes]) &&
    bundle.routes.length === fixture.pageCount &&
    bundle.renderResult.pages.length === fixture.pageCount &&
    bundle.files.length === fixture.fileCount &&
    bundle.summary.collectionRouteCount === fixture.expectedCollectionRoutes &&
    bundle.exportManifest.mode === fixture.layout;
  add('route-layouts', 'routes-pages-files', layoutOk, {
    layout: bundle.mode,
    routeCount: routeUrls.length,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    collectionRouteCount: bundle.summary.collectionRouteCount,
    routes: routeUrls
  });
  const previewCheck = ws19.verifyWs19ExactPreview(bundle.preview, bundle);
  add('route-layouts', 'exact-preview', previewCheck.ok, {
    errors: previewCheck.errors.map(entry => entry.code),
    previewDigest: bundle.preview.digest
  });
  const manifestCheck = ws19.validateWs19ExportManifest(bundle.exportManifest, {
    pages: bundle.renderResult.pages,
    model: validation.normalized
  });
  add('route-layouts', 'export-manifest', manifestCheck.ok, {
    errors: manifestCheck.errors.map(entry => entry.code),
    pageCount: bundle.exportManifest.pageCount,
    approvalDigest: bundle.exportManifest.approvalDigest
  });
  let fileIntegrity = true;
  for (const file of bundle.files) {
    if (typeof file.content !== 'string' || sha256Hex(file.content) !== file.sha256 ||
      utf8ByteLength(file.content) !== file.bytes) fileIntegrity = false;
  }
  add('route-layouts', 'file-digests', fileIntegrity, {
    fileCount: bundle.files.length
  });
  if (origin) {
    const sitemap = bundle.seo.files.find(file => file.kind === 'seo-sitemap');
    const robots = bundle.seo.files.find(file => file.kind === 'seo-robots');
    const allRoutesInSitemap = bundle.routes.every(route =>
      sitemap?.content.includes('<loc>' + origin + route.urlPath + '</loc>'));
    add('route-layouts', 'seo-origin', bundle.seo.origin === origin &&
      bundle.seo.pages.length === bundle.routes.length &&
      Boolean(sitemap) && Boolean(robots) && allRoutesInSitemap &&
      bundle.seo.pages.every(entry => typeof entry.canonicalUrl === 'string' &&
        entry.canonicalUrl.startsWith(origin + '/')), {
      origin: bundle.seo.origin,
      sitemapPresent: Boolean(sitemap),
      robotsPresent: Boolean(robots),
      allRoutesInSitemap
    });
  }

  // Repeated modules: same module twice on one page plus reuse across pages
  // with distinct deterministic anchors present in rendered HTML.
  const onPageActual = (bundle.summary.repeatedModulesOnPage ?? []).map(entry => ({
    moduleId: entry.moduleId,
    pageId: entry.pageId,
    count: entry.count
  }));
  add('repeated-modules', 'same-page-repeats', canonicalJson(onPageActual) ===
    canonicalJson(fixture.expectedRepeatedOnPage), {
    expected: fixture.expectedRepeatedOnPage,
    actual: onPageActual
  });
  const acrossActual = (bundle.summary.repeatedModulesAcrossPages ?? []).map(entry => ({
    moduleId: entry.moduleId,
    pageCount: entry.pageCount
  })).sort((left, right) => left.moduleId < right.moduleId ? -1 : left.moduleId > right.moduleId ? 1 : 0);
  const acrossExpected = [...fixture.expectedRepeatedAcrossPages]
    .map(entry => ({ moduleId: entry.moduleId, pageCount: entry.pageCount }))
    .sort((left, right) => left.moduleId < right.moduleId ? -1 : left.moduleId > right.moduleId ? 1 : 0);
  add('repeated-modules', 'across-page-repeats', canonicalJson(acrossActual) === canonicalJson(acrossExpected), {
    expected: acrossExpected,
    actual: acrossActual
  });
  const occurrences = repeatedOccurrencesForWs19(bundle);
  const repeatedIds = new Set([
    ...fixture.expectedRepeatedOnPage.map(entry => entry.moduleId),
    ...fixture.expectedRepeatedAcrossPages.map(entry => entry.moduleId)
  ]);
  let repeatedInstancesOk = true;
  for (const moduleId of repeatedIds) {
    const instances = occurrences.get(moduleId) ?? [];
    const unique = new Set(instances.map(entry => entry.instanceId));
    if (unique.size !== instances.length || instances.length < 2 ||
      !instances.every(entry => entry.html.includes('id="' + entry.instanceId + '"') ||
        entry.html.includes('data-lo-scope="' + entry.instanceId + '"'))) {
      repeatedInstancesOk = false;
    }
  }
  add('repeated-modules', 'distinct-anchors', repeatedInstancesOk, {
    repeatedModuleIds: [...repeatedIds].sort(),
    occurrenceCounts: [...repeatedIds].sort().map(moduleId => ({
      moduleId,
      count: (occurrences.get(moduleId) ?? []).length
    }))
  });

  // Links resolve to emitted routes, local anchors or validated demo mailto.
  const routeMap = new Map();
  for (const route of bundle.routes) {
    routeMap.set(route.urlPath, { localPath: route.localPath, path: route.filePath });
    for (const alias of route.urlAliases ?? []) {
      routeMap.set(alias, { localPath: route.localPath, path: route.filePath });
    }
  }
  const filesByLocalPath = new Map(bundle.files.map(file => [file.localPath, file.content]));
  const linkPages = bundle.renderResult.pages.map(page => ({
    label: `${fixture.id}:${page.urlPath}`,
    html: page.html,
    urlPath: page.urlPath
  }));
  const linkAudit = auditLinks({
    pages: linkPages,
    routeMap,
    filesByLocalPath,
    contactEmail: spec.site.contactEmail
  });
  add('links', 'all-links-resolve', linkAudit.ok, {
    linkCount: linkAudit.linkCount,
    fragmentCount: linkAudit.fragmentCount,
    failures: linkAudit.failures.slice(0, 8)
  });

  const appearance = {
    preset: spec.site.preset,
    colorMode: spec.site.colorMode,
    density: spec.site.density,
    branding: spec.site.branding
  };
  const cssAudits = bundle.renderResult.pages.map(page => auditScopedCssHtml(page.html, {
    appearance,
    stylesheet: bundle.renderResult.stylesheet,
    label: `${fixture.id}:${page.path}`
  }));
  add('scoped-css', 'scoped-css-valid', cssAudits.every(entry => entry.ok), {
    pageCount: cssAudits.length,
    rootScopeIds: [...new Set(cssAudits.map(entry => entry.rootId))],
    mediaQueries: [...new Set(cssAudits.flatMap(entry => entry.mediaQueries))],
    hasFocusVisible: cssAudits.every(entry => entry.hasFocusVisible),
    hasTouchTarget: cssAudits.every(entry => entry.hasTouchTarget),
    hasReducedMotion: cssAudits.every(entry => entry.hasReducedMotion),
    failures: cssAudits.flatMap(entry => entry.failures.map(failure => entry.label + ':' + failure)).slice(0, 8)
  });

  const responsiveNav = spec.shell.header.module.startsWith('navigation.');
  const a11yAudits = bundle.renderResult.pages.map(page => auditMarkupA11y(page.html, {
    label: `${fixture.id}:${page.path}`,
    layout: fixture.layout,
    responsiveNav
  }));
  add('responsive-keyboard-a11y', 'responsive-keyboard-markup', a11yAudits.every(entry => entry.ok), {
    pageCount: a11yAudits.length,
    responsiveNav,
    detailsSummary: a11yAudits.reduce((total, entry) => total + entry.detailsCount, 0),
    ariaCurrent: a11yAudits.reduce((total, entry) => total + entry.ariaCurrentCount, 0),
    failures: a11yAudits.flatMap(entry => entry.failures.map(failure => entry.label + ':' + failure)).slice(0, 8)
  });

  const claimFindings = [];
  for (const page of bundle.renderResult.pages) {
    const scanned = scanForUnsupportedClaims(page.html);
    if (!scanned.ok) {
      claimFindings.push(...scanned.findings.map(finding => ({
        page: page.path,
        code: finding.code,
        detail: finding.detail
      })));
    }
  }
  add('no-checkout-or-form-claims', 'static-no-checkout-or-form', claimFindings.length === 0, {
    formsFound: countMatches(bundle.renderResult.pages.map(page => page.html).join('\n'), /<form\b/gi),
    checkoutClaimFindings: claimFindings.slice(0, 8)
  });

  return {
    checks,
    summary: {
      id: fixture.id,
      layout: bundle.mode,
      preset: bundle.preset,
      colorMode: bundle.colorMode,
      density: bundle.density,
      routeCount: bundle.routes.length,
      pageCount: bundle.renderResult.pages.length,
      fileCount: bundle.files.length,
      routes: routeUrls,
      specDigest: bundle.exportManifest.specDigest,
      approvalDigest: bundle.renderResult.digest,
      previewDigest: bundle.preview.digest,
      fileDigests: bundle.files.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      }))
    }
  };
}

function filesConsistent(files) {
  return Array.isArray(files) && files.every(file =>
    typeof file.content === 'string' &&
    sha256Hex(file.content) === file.sha256 &&
    utf8ByteLength(file.content) === file.bytes);
}

function fileManifestConsistent(manifestFiles, files) {
  if (!Array.isArray(manifestFiles) || !Array.isArray(files) ||
    manifestFiles.length !== files.length) return false;
  const byLocal = new Map(files.map(file => [file.localPath, file]));
  return manifestFiles.every(entry => {
    const file = byLocal.get(entry.localPath);
    return Boolean(file) && file.path === entry.path && file.sha256 === entry.sha256 &&
      file.bytes === entry.bytes;
  });
}

// Compares the WS26 preview manifest with the WS27 standalone manifest, both
// archives, the written directories and the clean-environment rebuild result.
export function auditPreviewExportIntegrity({
  preview,
  previewVerification,
  standaloneBundle,
  standaloneVerification,
  writtenPreview,
  previewDirectoryVerification,
  writtenExport,
  previewExportDirectoryVerification,
  cleanBuild,
  cleanBuildFromDirectory,
  zipContract,
  staticArchiveEntries
}) {
  const checks = [];
  const add = (group, id, ok, details = null) => checks.push({
    schema: WS29_CHECK_SCHEMA,
    version: WS29_CHECK_VERSION,
    group,
    id,
    ok: Boolean(ok),
    ...(details !== null ? { details } : {})
  });

  const previewFiles = preview.files;
  const exportFiles = standaloneBundle.staticBuild.files;
  const previewManifestFiles = preview.manifest.files;
  const previewExportContentMatch = previewFiles.length === exportFiles.length &&
    previewFiles.every((file, index) => {
      const exported = exportFiles[index];
      return exported.path === file.localPath &&
        exported.sourcePath === file.path &&
        exported.sha256 === file.sha256 &&
        exported.bytes === file.bytes &&
        exported.content === file.content;
    });
  const archiveEntries = staticArchiveEntries.map(entry => ({
    path: entry.path,
    content: new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes)
  }));
  const staticArchiveMatches = archiveEntries.length === exportFiles.length &&
    archiveEntries.every((entry, index) => {
      const expected = exportFiles[index];
      return entry.path === expected.path &&
        expected.content === entry.content &&
        sha256Hex(entry.content) === expected.sha256 &&
        utf8ByteLength(entry.content) === expected.bytes;
    });

  const hashMatches = {
    specDigest: preview.specDigest === standaloneBundle.specDigest &&
      standaloneBundle.specDigest === standaloneBundle.manifest.specDigest,
    planDigest: preview.planDigest === preview.digest &&
      preview.digest === standaloneBundle.previewDigest &&
      standaloneBundle.previewDigest === standaloneBundle.planDigest,
    previewDigest: standaloneBundle.preview.digest === preview.digest &&
      standaloneBundle.preview.manifestDigest === preview.manifestDigest,
    manifestDigest: preview.manifestDigest === standaloneBundle.manifestDigest &&
      standaloneBundle.manifest.manifestDigest === standaloneBundle.manifestDigest,
    contentHash: preview.contentHash === preview.manifest.contentHash &&
      preview.contentHash === standaloneBundle.contentHash &&
      standaloneBundle.contentHash === standaloneBundle.manifest.contentHash,
    buildHash: preview.buildHash === preview.manifest.buildHash &&
      preview.buildHash === standaloneBundle.buildHash &&
      standaloneBundle.buildHash === standaloneBundle.manifest.buildHash,
    identityDigest: preview.identityDigest === standaloneBundle.identityDigest &&
      standaloneBundle.identityDigest === standaloneBundle.manifest.identityDigest
  };
  const allHashesMatch = Object.values(hashMatches).every(Boolean);

  const previewVerificationOk = previewVerification?.ok === true &&
    previewVerification.reproduced === true &&
    previewVerification.previewDigest === preview.digest &&
    previewVerification.manifestDigest === preview.manifestDigest &&
    previewVerification.contentHash === preview.contentHash &&
    previewVerification.buildHash === preview.buildHash;
  const standaloneVerificationOk = standaloneVerification?.ok === true &&
    standaloneVerification.matches === true &&
    standaloneVerification.specDigest === preview.specDigest &&
    standaloneVerification.contentHash === preview.contentHash &&
    standaloneVerification.buildHash === preview.buildHash &&
    standaloneVerification.sourceArchiveSha256 === standaloneBundle.sourcePackage.archive.sha256 &&
    standaloneVerification.staticArchiveSha256 === standaloneBundle.staticBuild.archive.sha256;

  const previewWrittenOk = writtenPreview?.ok === true &&
    writtenPreview.approvalRecorded === false &&
    writtenPreview.publication === false &&
    writtenPreview.manifestDigest === preview.manifestDigest &&
    writtenPreview.buildHash === preview.buildHash &&
    previewDirectoryVerification?.ok === true &&
    previewDirectoryVerification.manifestMatches === true;
  const exportWrittenOk = writtenExport?.ok === true &&
    writtenExport.approvalRecorded === false &&
    writtenExport.publication === false &&
    writtenExport.published === false &&
    writtenExport.sourceArchiveSha256 === standaloneBundle.sourcePackage.archive.sha256 &&
    writtenExport.staticArchiveSha256 === standaloneBundle.staticBuild.archive.sha256 &&
    canonicalJson(writtenExport.manifest) === canonicalJson(standaloneBundle.manifest) &&
    previewExportDirectoryVerification?.ok === true &&
    previewExportDirectoryVerification.manifestVerified === true &&
    previewExportDirectoryVerification.matchesStaticArchive === true;
  const zipContractOk = zipContract?.ok === true &&
    zipContract.matchesStaticBuild === true &&
    zipContract.matchesExistingZipContract === true &&
    zipContract.publicationPathsValid === true &&
    zipContract.noNewPublicationCode === true;

  add('preview-export-manifests', 'preview-manifest-files', fileManifestConsistent(previewManifestFiles, previewFiles), {
    previewFileCount: previewFiles.length,
    manifestFileCount: previewManifestFiles.length
  });
  add('preview-export-manifests', 'preview-exact-verification', previewVerificationOk, {
    ok: previewVerification?.ok,
    reproduced: previewVerification?.reproduced,
    errors: (previewVerification?.errors ?? []).map(entry => entry.code)
  });
  add('preview-export-manifests', 'standalone-exact-verification', standaloneVerificationOk, {
    ok: standaloneVerification?.ok,
    matches: standaloneVerification?.matches,
    errors: (standaloneVerification?.errors ?? []).map(entry => entry.code)
  });
  add('preview-export-manifests', 'preview-export-content-match', previewExportContentMatch &&
    filesConsistent(previewFiles) && filesConsistent(exportFiles), {
    previewFileCount: previewFiles.length,
    exportFileCount: exportFiles.length,
    sha256: exportFiles.map(file => ({
      path: file.path,
      sourcePath: file.sourcePath,
      sha256: file.sha256,
      bytes: file.bytes
    }))
  });
  add('preview-export-manifests', 'sha-manifest-hashes-match', allHashesMatch, hashMatches);
  add('preview-export-manifests', 'static-archive-entries-match', staticArchiveMatches, {
    archiveEntryCount: archiveEntries.length,
    staticFileCount: exportFiles.length
  });
  add('preview-export-manifests', 'preview-directory-exact', previewWrittenOk, {
    manifestMatches: previewDirectoryVerification?.manifestMatches,
    filesChecked: previewDirectoryVerification?.filesChecked,
    errors: (previewDirectoryVerification?.errors ?? []).map(entry => entry.code)
  });
  add('preview-export-manifests', 'export-directory-exact', exportWrittenOk, {
    manifestVerified: previewExportDirectoryVerification?.manifestVerified,
    matchesStaticArchive: previewExportDirectoryVerification?.matchesStaticArchive,
    sourceFileCount: previewExportDirectoryVerification?.sourceFileCount
  });
  add('preview-export-manifests', 'existing-zip-contract-roundtrip', zipContractOk, {
    ok: zipContract?.ok,
    matchesStaticBuild: zipContract?.matchesStaticBuild,
    publicationPathsValid: zipContract?.publicationPathsValid,
    extractedFiles: zipContract?.extractedFiles
  });

  const cleanDirectOk = cleanBuild?.ok === true &&
    cleanBuild.cleanEnvironment === true &&
    cleanBuild.centralServicesRequired === false &&
    cleanBuild.networkUsed === false &&
    cleanBuild.matchesStaticArchive === true &&
    cleanBuild.matchesExpectedStaticFiles === true &&
    cleanBuild.tempRemoved === true &&
    cleanBuild.contentHash === preview.contentHash &&
    cleanBuild.buildHash === preview.buildHash &&
    canonicalJson(cleanBuild.builtFiles) === canonicalJson(exportFiles.map(file => ({
      path: file.path,
      sha256: file.sha256,
      bytes: file.bytes
    })));
  add('clean-environment-build', 'minimal-environment-rebuild', cleanDirectOk, {
    ok: cleanBuild?.ok,
    cleanEnvironment: cleanBuild?.cleanEnvironment,
    networkUsed: cleanBuild?.networkUsed,
    centralServicesRequired: cleanBuild?.centralServicesRequired,
    commandsRun: cleanBuild?.commandsRun,
    contentHash: cleanBuild?.contentHash,
    buildHash: cleanBuild?.buildHash,
    builtFiles: cleanBuild?.builtFiles
  });
  const cleanDirectoryOk = cleanBuildFromDirectory?.ok === true &&
    cleanBuildFromDirectory.manifestVerified === true &&
    cleanBuildFromDirectory.cleanEnvironment === true &&
    cleanBuildFromDirectory.matchesStaticArchive === true &&
    cleanBuildFromDirectory.contentHash === preview.contentHash &&
    cleanBuildFromDirectory.buildHash === preview.buildHash;
  add('clean-environment-build', 'directory-rebuild', cleanDirectoryOk, {
    ok: cleanBuildFromDirectory?.ok,
    manifestVerified: cleanBuildFromDirectory?.manifestVerified,
    cleanEnvironment: cleanBuildFromDirectory?.cleanEnvironment,
    matchesStaticArchive: cleanBuildFromDirectory?.matchesStaticArchive,
    sourceFileCount: cleanBuildFromDirectory?.sourceFileCount,
    staticFileCount: cleanBuildFromDirectory?.staticFileCount
  });

  return {
    checks,
    comparison: {
      schema: WS29_MANIFEST_COMPARISON_SCHEMA,
      version: WS29_MANIFEST_COMPARISON_VERSION,
      specDigest: preview.specDigest,
      previewDigest: preview.digest,
      manifestDigest: preview.manifestDigest,
      contentHash: preview.contentHash,
      buildHash: preview.buildHash,
      identityDigest: preview.identityDigest,
      hashesMatch: hashMatches,
      allHashesMatch,
      previewFiles: previewFiles.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      })),
      exportFiles: exportFiles.map(file => ({
        path: file.path,
        sourcePath: file.sourcePath,
        sha256: file.sha256,
        bytes: file.bytes
      })),
      sourceArchiveSha256: standaloneBundle.sourcePackage.archive.sha256,
      staticArchiveSha256: standaloneBundle.staticBuild.archive.sha256,
      sourceFileCount: standaloneBundle.sourcePackage.files.length,
      staticFileCount: exportFiles.length,
      cleanBuild: {
        contentHash: cleanBuild?.contentHash,
        buildHash: cleanBuild?.buildHash,
        builtFiles: cleanBuild?.builtFiles,
        commandsRun: cleanBuild?.commandsRun
      }
    }
  };
}

// WS28 contact claim/state checks: unconfigured and demo never render a form or
// fake success; configured mock acceptance is explicitly submitted/unverified
// and never claims delivery; serialized "verified" evidence is refused; no
// provider/network call is made.
export function auditContactClaims({
  config,
  demoConfig,
  fields,
  now
}) {
  const checks = [];
  const add = (group, id, ok, details = null) => checks.push({
    schema: WS29_CHECK_SCHEMA,
    version: WS29_CHECK_VERSION,
    group,
    id,
    ok: Boolean(ok),
    ...(details !== null ? { details } : {})
  });

  const unconfigured = ws28.resolveContactIntegration();
  const demo = ws28.resolveContactIntegration({ config: demoConfig });
  const live = ws28.resolveContactIntegration({ config });
  const unconfiguredPage = ws28.renderContactPage({ integration: unconfigured });
  const demoPage = ws28.renderContactPage({ integration: demo });
  const idlePage = ws28.renderContactPage({ integration: live });
  const demoSubmit = ws28.simulateContactSubmission({
    integration: demo,
    input: { fields, turnstileToken: 'tok_valid_00000001' },
    now
  });
  const mockResult = ws28.simulateContactSubmission({
    integration: live,
    store: ws28.createContactMockStore({ day: '2026-12-31' }),
    input: { fields, turnstileToken: 'tok_valid_00000001' },
    now
  });
  const submittedPage = ws28.renderContactPage({
    integration: live,
    view: 'submitted',
    submission: mockResult
  });
  let serializedVerified = null;
  let serializedThrew = false;
  try {
    serializedVerified = ws28.renderContactFragment({
      integration: live,
      view: 'verified',
      submission: { ...mockResult, verified: true, status: 'verified' }
    });
  } catch {
    serializedThrew = true;
  }
  const wrongVerification = ws28.verifyContactSubmission({
    integration: live,
    submission: mockResult,
    evidence: { kind: 'launch-and-own-forms-live-evidence', source: 'live-cloudflare', liveProvider: true },
    now
  });

  const unconfiguredClaims = scanForUnsupportedClaims(unconfiguredPage.html);
  const demoClaims = scanForUnsupportedClaims(demoPage.html);
  const idleClaims = scanForUnsupportedClaims(idlePage.html, { allowApprovedForm: true });
  const submittedClaims = scanForUnsupportedClaims(submittedPage.html, {
    allowApprovedForm: true,
    allowSubmittedNotice: true
  });
  const unconfiguredOk = unconfigured.ok === true && unconfigured.state === 'unconfigured' &&
    unconfigured.canSubmit === false && unconfiguredPage.formPresent === false &&
    unconfiguredPage.successShown === false && unconfiguredClaims.ok &&
    unconfiguredPage.html.includes('currently unavailable');
  const demoOk = demo.ok === true && demo.state === 'demo' && demo.canSubmit === false &&
    demoPage.formPresent === false && demoPage.successShown === false && demoClaims.ok &&
    demoPage.html.includes('Demo only') && demoSubmit.ok === false &&
    demoSubmit.providerCalled === false && demoSubmit.externalSend === false;
  const liveOk = live.ok === true && live.state === 'configured' && live.canSubmit === true &&
    idlePage.formPresent === true && idlePage.successShown === false && idleClaims.ok &&
    idlePage.html.includes('action="' + live.contactForm.workerUrl + '/submit"') &&
    live.createsWorker === false && live.providerCalled === false && live.externalSend === false;
  const mockOk = mockResult.ok === true && mockResult.status === 'submitted' &&
    mockResult.verified === false && mockResult.simulated === true &&
    mockResult.providerCalled === false && mockResult.externalSend === false &&
    mockResult.createsWorker === false && submittedPage.formPresent === false &&
    submittedPage.successShown === true && submittedClaims.ok &&
    submittedPage.html.includes('Delivery is not verified yet') &&
    submittedPage.html.includes('nothing was sent and no provider was called');
  const serializedRefused = serializedThrew || serializedVerified?.ok === false;
  const wrongVerificationRefused = wrongVerification.ok === false &&
    wrongVerification.verified === false &&
    wrongVerification.providerCalled === false &&
    wrongVerification.externalSend === false;

  add('no-checkout-or-form-claims', 'ws28-unconfigured-no-form', unconfiguredOk, {
    state: unconfigured.state,
    formPresent: unconfiguredPage.formPresent,
    successShown: unconfiguredPage.successShown,
    claimFindings: unconfiguredClaims.findings
  });
  add('no-checkout-or-form-claims', 'ws28-demo-no-form-or-send', demoOk, {
    state: demo.state,
    formPresent: demoPage.formPresent,
    mockStatus: demoSubmit.status,
    providerCalled: demoSubmit.providerCalled,
    externalSend: demoSubmit.externalSend
  });
  add('no-checkout-or-form-claims', 'ws28-configured-idle-no-success', liveOk, {
    state: live.state,
    formPresent: idlePage.formPresent,
    successShown: idlePage.successShown,
    providerCalled: live.providerCalled,
    externalSend: live.externalSend,
    createsWorker: live.createsWorker,
    claimFindings: idleClaims.findings
  });
  add('no-checkout-or-form-claims', 'ws28-mock-submitted-unverified', mockOk, {
    status: mockResult.status,
    verified: mockResult.verified,
    simulated: mockResult.simulated,
    providerCalled: mockResult.providerCalled,
    externalSend: mockResult.externalSend,
    successShown: submittedPage.successShown,
    claimFindings: submittedClaims.findings
  });
  add('no-checkout-or-form-claims', 'ws28-serialized-verified-refused', serializedRefused, {
    serializedVerifiedAccepted: !serializedRefused
  });
  add('no-checkout-or-form-claims', 'ws28-wrong-evidence-refused', wrongVerificationRefused, {
    ok: wrongVerification.ok,
    verified: wrongVerification.verified,
    code: wrongVerification.code,
    providerCalled: wrongVerification.providerCalled,
    externalSend: wrongVerification.externalSend
  });

  return {
    checks,
    summary: {
      unconfiguredState: unconfigured.state,
      demoState: demo.state,
      liveState: live.state,
      mockStatus: mockResult.status,
      mockVerified: mockResult.verified,
      mockSimulated: mockResult.simulated,
      providerCalled: mockResult.providerCalled,
      externalSend: mockResult.externalSend
    }
  };
}
