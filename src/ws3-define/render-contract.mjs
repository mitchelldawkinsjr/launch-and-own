// WS3-DEFINE render and export contracts (hub #313, work thread #318).
//
// Contract definition + pure validators only. No HTML renderer is implemented
// in M0; this module fixes deterministic slot/route plans, the page/result
// shape, approval digest convention, export manifest and stale-evidence
// refusal. No Node built-ins, no network, no provider or export callback.

import { hasValidStylesheetBytes } from './safety.mjs';
import {
  ROUTES,
  ROUTE_RULES,
  PRESETS,
  PROVENANCE_CONTRACT,
  validateSiteSpecV2,
  resolveTokens,
  buildProvenance,
  specDigest,
  sha256Hex,
  canonicalJson,
  classifyOutputPath,
  validateScopedCss
} from '../ws2-define/index.mjs';
import { CONTRACT_VERSION } from './contract.mjs';
import {
  DESIGN_MANIFEST,
  DESIGN_RENDERER_ID,
  DESIGN_RENDERER_VERSION,
  checkSpecDependencies
} from './manifest.mjs';
import { buildSlotPlan, validateSlotPlan, SLOT_PLAN_SCHEMA } from './shell-slots.mjs';
import {
  validateRenderedHtml,
  validateNoSecrets,
  utf8ByteLength
} from './safety.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

export const RENDER_PLAN_SCHEMA = 'launch-and-own/render-plan';
export const RENDER_PLAN_VERSION = 1;
export const RENDER_RESULT_SCHEMA = 'launch-and-own/render-result';
export const RENDER_RESULT_VERSION = 1;
export const EXPORT_MANIFEST_SCHEMA = 'launch-and-own/design-export';
export const EXPORT_MANIFEST_VERSION = 1;
export const MAX_PAGE_HTML_BYTES = 32768;
export const EXPORT_NOTICE = 'This design export manifest is not an approval or deployed website.';

export const RENDER_CONTRACT = Object.freeze({
  schema: 'launch-and-own/render-contract',
  version: 1,
  status: 'contract-only-proposed-awaiting-owner-approval',
  renderer: Object.freeze({ id: DESIGN_RENDERER_ID, version: DESIGN_RENDERER_VERSION }),
  input: Object.freeze({
    specVersion: 2,
    validation: Object.freeze([
      'validateSiteSpecV2 (WS2 shape/version/module rules)',
      'validateSpecTypedProps (WS3 closed typed props and safety)',
      'checkSpecDependencies (manifest/version/dependencies/contactForm attachment)'
    ]),
    scopeKey: 'Opaque runtime scope key (WS2 isValidScopeKey); used only to derive instance IDs and never emitted in plan, HTML, CSS or export manifest.',
    contactForm: 'Optional validated attachment (workerUrl + sitekey) required only for contact.form.'
  }),
  output: Object.freeze({
    fields: Object.freeze(['schema', 'version', 'specVersion', 'mode', 'pages', 'digest', 'provenance', 'slots']),
    pages: 'Ordered [{ path, html }] matching ROUTE_RULES.outputsByLayout[mode] exactly; path is canonical public/... and html is deterministic static HTML.',
    digestRule:
      'SHA-256 over JSON.stringify(pages.map(([path, html]))) in emitted page order, matching legacy siteBundleApprovalSha256 semantics. ' +
      'Any changed path, order, byte or page invalidates the digest.',
    pageLimitBytes: MAX_PAGE_HTML_BYTES,
    provenance: 'WS2 buildProvenance(spec); exact descriptor with specDigest and no customer copy or scopeKey.',
    slots: 'WS3 deterministic slot plan with derived instance IDs; every page must contain exactly its expected data-lo-scope IDs.'
  }),
  validation: Object.freeze({
    html: 'validateRenderedHtml: escaped text, validated URLs, closed classes/tags/attributes, allowed CSP and Turnstile only with contactForm.',
    css: 'Each <style> block must scope exactly one derived instance and pass WS2 validateScopedCss with the resolved token map.',
    noRendererImplemented: true,
    note:
      'M0 defines and verifies the render contract against a synthetic sample fixture; no production renderer, export adapter, ' +
      'route, binding or availability change is implemented until owner approval.'
  })
});

export const EXPORT_CONTRACT = Object.freeze({
  schema: 'launch-and-own/export-contract',
  version: 1,
  manifestSchema: EXPORT_MANIFEST_SCHEMA,
  manifestVersion: EXPORT_MANIFEST_VERSION,
  fields: Object.freeze([
    'schema', 'version', 'specVersion', 'mode', 'specDigest', 'provenance',
    'pageCount', 'pages', 'approvalDigest', 'notice'
  ]),
  pageFields: Object.freeze(['page', 'routeId', 'path', 'urlPath', 'localPath', 'sha256', 'bytes']),
  canonicalPaths: 'public/... from WS2 ROUTE_RULES only',
  localPaths: 'Local export adapter strips the leading public/ after classifyOutputPath; no traversal/hosting config names.',
  approvalDigest: 'SHA-256 over ordered [path, html] pairs for every emitted page; any changed page or order invalidates it.',
  exclusions: Object.freeze([
    'No HTML or customer copy in the manifest.',
    'No scopeKey, owner/account ids, provider tokens, secrets or form submissions.',
    'No provider write, deployment claim or approval claim; notice states it is not an approval or deployed website.'
  ]),
  staleEvidenceRule:
    'validateExportManifest refuses mismatched page digests/bytes, approval digest, page order/path, provenance or spec digest; ' +
    'it never accepts a write/export callback.'
});

function routeForFilePath(path) {
  return ROUTES.find(route => route.filePath === path) ?? null;
}

export function exportPathsForLayout(layout) {
  const canonical = ROUTE_RULES.outputsByLayout[layout];
  if (!canonical) throw new Error('Unsupported layout for export paths: ' + String(layout));
  const local = canonical.map(path => {
    const classified = classifyOutputPath(path);
    if (!classified.allowed || classified.kind !== 'page') throw new Error('Route is not allowlisted: ' + path);
    return path.slice('public/'.length);
  });
  return Object.freeze({ canonical: Object.freeze([...canonical]), local: Object.freeze(local) });
}

export function toLocalExportPath(path) {
  const classified = classifyOutputPath(path);
  if (path === 'public/site.css') return 'site.css';
  if (!classified.allowed || classified.kind !== 'page') throw new Error('Unsafe output path: ' + String(path));
  return path.slice('public/'.length);
}

export function computeApprovalDigest(pages) {
  if (!Array.isArray(pages)) throw new Error('Pages must be an array');
  return sha256Hex(JSON.stringify(pages.map(page => {
    if (!page || typeof page.path !== 'string' || typeof page.html !== 'string') {
      throw new Error('Each page requires string path and html');
    }
    return [page.path, page.html];
  })));
}

export function computeRenderPlanDigest(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('Render plan must be an object');
  const { planDigest: _ignored, ...rest } = plan;
  return sha256Hex(canonicalJson(rest));
}

export function buildRenderPlan(spec, { scopeKey, contactForm } = {}) {
  const dependencyCheck = checkSpecDependencies(spec, { contactForm });
  if (!dependencyCheck.ok) {
    throw new Error('Cannot build render plan for invalid v2 site spec: ' + dependencyCheck.errors.map(entry => entry.code).join(', '));
  }
  const layout = spec.layout ?? 'single-page';
  const preset = PRESETS[spec.preset];
  const colorMode = spec.colorMode ?? preset.defaultColorMode;
  const density = spec.density ?? preset.defaultDensity;
  const tokens = resolveTokens({ preset: spec.preset, colorMode, density });
  const slots = buildSlotPlan(spec, { scopeKey });
  const pages = slots.pages.map(page => Object.freeze({
    page: page.page,
    routeId: page.routeId,
    path: page.path,
    urlPath: page.urlPath,
    urlAliases: page.urlAliases,
    slotIds: Object.freeze(page.slots.map(slot => slot.slot)),
    moduleIds: Object.freeze(page.slots.map(slot => slot.moduleId))
  }));
  const body = {
    schema: RENDER_PLAN_SCHEMA,
    version: RENDER_PLAN_VERSION,
    contractVersion: CONTRACT_VERSION,
    specVersion: 2,
    mode: layout,
    preset: spec.preset,
    colorMode,
    density,
    specDigest: specDigest(spec),
    tokenDigest: sha256Hex(canonicalJson(tokens.cssVars)),
    provenance: buildProvenance(spec),
    slots,
    pages: Object.freeze(pages)
  };
  const planDigest = sha256Hex(canonicalJson(body));
  return Object.freeze({ ...body, planDigest });
}

export function validateRenderPlan(plan) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_render_plan', '', 'Render plan must be an object')]) });
  }
  if (plan.schema !== RENDER_PLAN_SCHEMA) push('invalid_render_plan_schema', 'schema', 'Invalid render plan schema');
  if (plan.version !== RENDER_PLAN_VERSION) push('invalid_render_plan_version', 'version', 'Invalid render plan version');
  if (plan.contractVersion !== CONTRACT_VERSION) push('invalid_contract_version', 'contractVersion', 'Invalid contract version');
  if (plan.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'Render plan must target spec version 2');
  if (!ROUTE_RULES.allowedLayouts.includes(plan.mode)) push('unsupported_layout', 'mode', 'Unsupported render layout');
  if (!Object.hasOwn(PRESETS, plan.preset)) push('unknown_preset', 'preset', 'Unknown render plan preset');
  const slotValidation = validateSlotPlan(plan.slots);
  for (const entry of slotValidation.errors) push(entry.code, 'slots.' + entry.path, entry.message);
  if (plan.slots && plan.mode !== undefined && plan.slots.layout !== plan.mode) {
    push('layout_mismatch', 'mode', 'Render plan mode must match slot plan layout');
  }
  if (typeof plan.specDigest !== 'string' || !/^[a-f0-9]{64}$/.test(plan.specDigest)) {
    push('invalid_spec_digest', 'specDigest', 'Render plan requires 64-hex specDigest');
  }
  if (typeof plan.tokenDigest !== 'string' || !/^[a-f0-9]{64}$/.test(plan.tokenDigest)) {
    push('invalid_token_digest', 'tokenDigest', 'Render plan requires 64-hex tokenDigest');
  }
  const provenance = plan.provenance;
  if (!provenance || provenance.schema !== PROVENANCE_CONTRACT.schema || provenance.version !== PROVENANCE_CONTRACT.version ||
    provenance.specVersion !== 2 || provenance.specDigest !== plan.specDigest ||
    provenance.renderer !== DESIGN_MANIFEST.renderer.id || provenance.rendererVersion !== DESIGN_MANIFEST.renderer.version) {
    push('invalid_provenance', 'provenance', 'Render plan provenance must match the design provenance contract');
  }
  if (!Array.isArray(plan.pages)) {
    push('invalid_pages', 'pages', 'Render plan pages must be an array');
  } else if (ROUTE_RULES.allowedLayouts.includes(plan.mode)) {
    const expectedPaths = ROUTE_RULES.outputsByLayout[plan.mode];
    if (plan.pages.length !== expectedPaths.length) {
      push('route_count_mismatch', 'pages', 'Render plan must contain exactly ' + expectedPaths.length + ' emitted page(s)');
    }
    const slotPages = plan.slots && Array.isArray(plan.slots.pages) ? plan.slots.pages : [];
    expectedPaths.forEach((filePath, index) => {
      const page = plan.pages[index];
      if (!page) return;
      const route = routeForFilePath(filePath);
      const path = 'pages[' + index + ']';
      if (page.path !== filePath || !route || page.page !== route.page || page.routeId !== route.id || page.urlPath !== route.urlPath) {
        push('route_mismatch', path, 'Render plan page must match static route allowlist ' + filePath);
      }
      if (JSON.stringify(page.urlAliases) !== JSON.stringify(route?.urlAliases)) {
        push('route_alias_mismatch', path + '.urlAliases', 'Page aliases must match WS2 route allowlist');
      }
      const slotPage = slotPages[index];
      if (!slotPage) return;
      if (JSON.stringify(page.slotIds) !== JSON.stringify(slotPage.slots.map(slot => slot.slot)) ||
        JSON.stringify(page.moduleIds) !== JSON.stringify(slotPage.slots.map(slot => slot.moduleId))) {
        push('page_slots_mismatch', path, 'Render plan page slots/modules must match slot plan order');
      }
    });
  }
  if (plan.planDigest !== computeRenderPlanDigest(plan)) {
    push('plan_digest_mismatch', 'planDigest', 'Render plan digest must match canonical plan content');
  }
  if (JSON.stringify(plan).includes('scopeKey')) push('scope_key_leak', 'plan', 'Render plan must not include scopeKey');
  for (const finding of validateNoSecrets(plan, { path: 'plan' }).errors) errors.push(finding);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

function validateScopedStyleBlocks(html, { pagePath, allowedVars }) {
  const errors = [];
  const stylePattern = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
  const blocks = [...html.matchAll(stylePattern)].map(match => match[1]);
  if (blocks.length === 0) {
    errors.push(error('style_block_required', pagePath, 'Rendered page requires at least one scoped style block'));
    return errors;
  }
  blocks.forEach((css, index) => {
    const scopeIds = [...css.matchAll(/\[data-lo-scope="(lo-[a-f0-9]{12})"\]/g)].map(match => match[1]);
    if (scopeIds.length === 0) {
      errors.push(error('unscoped_style_block', pagePath + '.style[' + index + ']', 'Style block must scope a derived instance'));
      return;
    }
    const unique = [...new Set(scopeIds)];
    if (unique.length !== 1) {
      errors.push(error('style_block_multi_instance', pagePath + '.style[' + index + ']', 'Each style block must scope exactly one instance'));
      return;
    }
    const validation = validateScopedCss(css, { instanceId: unique[0], allowedVars });
    if (!validation.ok) {
      for (const entry of validation.errors) {
        errors.push(error('scoped_css_invalid', pagePath + '.style[' + index + ']', entry));
      }
    }
  });
  return errors;
}

export function validateRenderResult(result, { spec, scopeKey, contactForm } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_render_result', '', 'Render result must be an object')]) });
  }
  const allowedKeys = RENDER_CONTRACT.output.fields;
  for (const key of Object.keys(result)) {
    if (!allowedKeys.includes(key) && key !== 'stylesheet') push('unknown_result_field', key, 'Unknown render result field: ' + key);
  }
  for (const key of allowedKeys) {
    if (!Object.hasOwn(result, key)) push('missing_result_field', key, 'Render result is missing field: ' + key);
  }
  if (result.schema !== RENDER_RESULT_SCHEMA) push('invalid_result_schema', 'schema', 'Invalid render result schema');
  if (result.version !== RENDER_RESULT_VERSION) push('invalid_result_version', 'version', 'Invalid render result version');
  if (result.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'Render result must target spec version 2');
  const specValidation = validateSiteSpecV2(spec);
  if (!specValidation.ok) {
    for (const entry of specValidation.errors) push(entry.code, 'spec.' + entry.path, entry.message);
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const layout = spec.layout ?? 'single-page';
  if (result.mode !== layout) push('layout_mismatch', 'mode', 'Render result mode must match spec layout ' + layout);
  if (!scopeKey || typeof scopeKey !== 'string') {
    push('scope_key_required', 'scopeKey', 'A runtime scopeKey is required to verify deterministic slot IDs');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  let plan;
  try {
    plan = buildRenderPlan(spec, { scopeKey, contactForm });
  } catch (caught) {
    push('invalid_render_input', 'spec', caught.message);
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (result.provenance === undefined) push('missing_result_field', 'provenance', 'Render result is missing provenance');
  else if (canonicalJson(result.provenance) !== canonicalJson(plan.provenance)) {
    push('provenance_mismatch', 'provenance', 'Render result provenance must match buildProvenance(spec)');
  }
  if (result.slots === undefined) push('missing_result_field', 'slots', 'Render result is missing slots');
  else if (canonicalJson(result.slots) !== canonicalJson(plan.slots)) {
    push('slot_plan_mismatch', 'slots', 'Render result slots must equal deterministic slot plan');
  } else {
    const slotValidation = validateSlotPlan(result.slots);
    for (const entry of slotValidation.errors) push(entry.code, 'slots.' + entry.path, entry.message);
  }
  if (!Array.isArray(result.pages)) {
    push('invalid_pages', 'pages', 'Render result pages must be an array');
  } else {
    const expectedPages = ROUTE_RULES.outputsByLayout[layout];
    if (result.pages.length !== expectedPages.length) {
      push('route_count_mismatch', 'pages', 'Render result must contain exactly ' + expectedPages.length + ' emitted page(s)');
    }
    const allowedPageKeys = ['path', 'html'];
    result.pages.forEach((page, index) => {
      const pagePath = 'pages[' + index + ']';
      if (!page || typeof page !== 'object' || Array.isArray(page)) {
        push('invalid_page', pagePath, 'Rendered page must be an object with path and html');
        return;
      }
      for (const key of Object.keys(page)) {
        if (!allowedPageKeys.includes(key)) push('unknown_page_field', pagePath + '.' + key, 'Unknown rendered page field: ' + key);
      }
      if (page.path !== expectedPages[index]) {
        push('render_page_mismatch', pagePath + '.path', 'Rendered page path/order must match static route allowlist');
      }
      if (typeof page.html !== 'string') {
        push('invalid_page_html', pagePath + '.html', 'Rendered page html must be a string');
        return;
      }
      const slotPage = plan.slots.pages.find(entry => entry.path === page.path);
      const hasForm = slotPage?.slots.some(slot => slot.moduleId === 'contact.form');
      const htmlCheck = validateRenderedHtml(page.html, {
        contactForm: hasForm ? contactForm : false,
        pagePath: page.path,
        stylesheetHash: result.stylesheet?.sha256,
        requireCsp: true,
        maxBytes: MAX_PAGE_HTML_BYTES
      });
      for (const entry of htmlCheck.errors) {
        push(entry.code, pagePath + '.' + (entry.path || 'html'), entry.message);
      }
      const tokenValues = resolveTokens({
        preset: spec.preset,
        colorMode: spec.colorMode ?? PRESETS[spec.preset].defaultColorMode,
        density: spec.density ?? PRESETS[spec.preset].defaultDensity
      }).cssVars;
      if (result.stylesheet) {
        const { content } = result.stylesheet;
        if (!hasValidStylesheetBytes(result.stylesheet) || content.includes(scopeKey)) {
          push('invalid_stylesheet', 'stylesheet', 'Invalid stylesheet evidence');
        } else if (index === 0) {
          const check = validateScopedCss(content, { instanceId: plan.slots.root.instanceId, allowedVars: tokenValues });
          for (const message of check.errors) push('scoped_css_invalid', 'stylesheet', message);
        }
      } else {
        if (page.html.includes('rel="stylesheet"')) push('invalid_stylesheet', 'stylesheet', 'Missing stylesheet evidence');
        errors.push(...validateScopedStyleBlocks(page.html, { pagePath, allowedVars: tokenValues }));
      }
      const expectedIds = new Set([
        plan.slots.root.instanceId,
        plan.slots.header.instanceId,
        plan.slots.footer.instanceId,
        ...(slotPage ? slotPage.slots.map(slot => slot.instanceId) : [])
      ]);
      const actualIds = new Set(htmlCheck.scopeIds);
      if (actualIds.size !== htmlCheck.scopeIds.length) {
        push('duplicate_scope_id', pagePath + '.html', 'Each instance ID must occur on exactly one element');
      }
      for (const id of expectedIds) {
        if (!actualIds.has(id)) push('missing_scope_id', pagePath + '.html', 'Rendered page is missing expected instance ID ' + id);
      }
      for (const id of actualIds) {
        if (!expectedIds.has(id)) push('unexpected_scope_id', pagePath + '.html', 'Rendered page contains unexpected instance ID ' + id);
      }
      if (page.html.includes(scopeKey)) push('scope_key_leak', pagePath + '.html', 'Rendered page must not contain scopeKey');
    });
    if (result.digest !== computeApprovalDigest(result.pages)) {
      push('approval_digest_mismatch', 'digest', 'Render result digest must equal SHA-256 over ordered [path, html] pairs');
    }
  }
  if (JSON.stringify(result).includes(scopeKey)) push('scope_key_leak', 'result', 'Render result must not contain scopeKey');
  for (const finding of validateNoSecrets(result, { path: 'result' }).errors) errors.push(finding);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function buildExportManifest({ spec, pages } = {}) {
  const specValidation = validateSiteSpecV2(spec);
  if (!specValidation.ok) {
    throw new Error('Cannot build export manifest for invalid v2 site spec: ' + specValidation.errors.map(entry => entry.code).join(', '));
  }
  const layout = spec.layout ?? 'single-page';
  const expectedPaths = ROUTE_RULES.outputsByLayout[layout];
  if (!Array.isArray(pages) || pages.length !== expectedPaths.length) {
    throw new Error('Export pages must contain exactly ' + expectedPaths.length + ' page(s) for ' + layout);
  }
  const manifestPages = pages.map((page, index) => {
    if (!page || typeof page.path !== 'string' || typeof page.html !== 'string' || page.html.length === 0) {
      throw new Error('Export page requires string path and non-empty html');
    }
    if (page.path !== expectedPaths[index]) {
      throw new Error('Export page path/order must match static route allowlist: ' + expectedPaths[index]);
    }
    const route = routeForFilePath(page.path);
    return Object.freeze({
      page: route.page,
      routeId: route.id,
      path: page.path,
      urlPath: route.urlPath,
      localPath: toLocalExportPath(page.path),
      sha256: sha256Hex(page.html),
      bytes: utf8ByteLength(page.html)
    });
  });
  return Object.freeze({
    schema: EXPORT_MANIFEST_SCHEMA,
    version: EXPORT_MANIFEST_VERSION,
    specVersion: 2,
    mode: layout,
    specDigest: specDigest(spec),
    provenance: buildProvenance(spec),
    pageCount: manifestPages.length,
    pages: Object.freeze(manifestPages),
    approvalDigest: computeApprovalDigest(pages),
    notice: EXPORT_NOTICE
  });
}

export function validateExportManifest(manifest, { spec, pages } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_export_manifest', '', 'Export manifest must be an object')]) });
  }
  const allowedKeys = EXPORT_CONTRACT.fields;
  for (const key of Object.keys(manifest)) {
    if (!allowedKeys.includes(key)) push('unknown_export_field', key, 'Unknown export manifest field: ' + key);
  }
  for (const key of allowedKeys) {
    if (!Object.hasOwn(manifest, key)) push('missing_export_field', key, 'Export manifest is missing field: ' + key);
  }
  if (manifest.schema !== EXPORT_MANIFEST_SCHEMA) push('invalid_export_schema', 'schema', 'Invalid export manifest schema');
  if (manifest.version !== EXPORT_MANIFEST_VERSION) push('export_version_unsupported', 'version', 'Unsupported export manifest version');
  if (manifest.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'Export manifest must target spec version 2');
  if (manifest.notice !== EXPORT_NOTICE) push('export_notice_invalid', 'notice', 'Export manifest must carry the non-approval notice');
  if (!ROUTE_RULES.allowedLayouts.includes(manifest.mode)) push('unsupported_layout', 'mode', 'Unsupported export layout');
  if (typeof manifest.specDigest !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.specDigest)) {
    push('invalid_spec_digest', 'specDigest', 'Export manifest requires 64-hex specDigest');
  }
  if (typeof manifest.approvalDigest !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.approvalDigest)) {
    push('invalid_approval_digest', 'approvalDigest', 'Export manifest requires 64-hex approvalDigest');
  }
  const provenance = manifest.provenance;
  if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) {
    push('invalid_provenance', 'provenance', 'Export manifest requires provenance descriptor');
  } else {
    const expectedFields = [...PROVENANCE_CONTRACT.fields].sort().join('|');
    if (Object.keys(provenance).sort().join('|') !== expectedFields) {
      push('invalid_provenance_fields', 'provenance', 'Provenance fields must match WS2 provenance contract');
    }
    if (provenance.schema !== PROVENANCE_CONTRACT.schema || provenance.version !== PROVENANCE_CONTRACT.version ||
      provenance.specVersion !== 2 || provenance.specDigest !== manifest.specDigest ||
      provenance.renderer !== DESIGN_MANIFEST.renderer.id || provenance.rendererVersion !== DESIGN_MANIFEST.renderer.version ||
      provenance.assetStatus !== 'none' || provenance.source !== 'generated') {
      push('invalid_provenance', 'provenance', 'Provenance must match the design provenance contract and spec digest');
    }
    if (Object.keys(provenance).some(key => ['name', 'tagline', 'about', 'services', 'contactEmail', 'scopeKey'].includes(key))) {
      push('provenance_contains_customer_copy', 'provenance', 'Provenance must not include customer copy or scopeKey');
    }
  }
  if (!Array.isArray(manifest.pages)) {
    push('invalid_pages', 'pages', 'Export manifest pages must be an array');
  } else {
    if (manifest.pageCount !== manifest.pages.length) {
      push('page_count_mismatch', 'pageCount', 'pageCount must equal pages length');
    }
    const expectedPaths = ROUTE_RULES.outputsByLayout[manifest.mode] ?? [];
    if (manifest.pages.length !== expectedPaths.length) {
      push('route_count_mismatch', 'pages', 'Export manifest must contain exactly ' + expectedPaths.length + ' page(s)');
    }
    manifest.pages.forEach((page, index) => {
      const path = 'pages[' + index + ']';
      if (!page || typeof page !== 'object' || Array.isArray(page)) {
        push('invalid_export_page', path, 'Export page must be an object');
        return;
      }
      const pageKeys = EXPORT_CONTRACT.pageFields;
      for (const key of Object.keys(page)) {
        if (!pageKeys.includes(key)) push('unknown_export_page_field', path + '.' + key, 'Unknown export page field: ' + key);
      }
      for (const key of pageKeys) {
        if (!Object.hasOwn(page, key)) push('missing_export_page_field', path + '.' + key, 'Export page is missing field: ' + key);
      }
      const expectedPath = expectedPaths[index];
      if (page.path !== expectedPath) {
        push('export_page_mismatch', path + '.path', 'Export page path/order must match static route allowlist');
      }
      const route = expectedPath ? routeForFilePath(expectedPath) : null;
      if (route) {
        if (page.page !== route.page || page.routeId !== route.id || page.urlPath !== route.urlPath) {
          push('route_mismatch', path, 'Export page route metadata must match WS2 allowlist');
        }
        if (page.localPath !== toLocalExportPath(expectedPath)) {
          push('local_path_mismatch', path + '.localPath', 'localPath must strip public/ from canonical path');
        }
      }
      if (typeof page.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(page.sha256)) {
        push('invalid_page_digest', path + '.sha256', 'Page sha256 must be 64 lowercase hex');
      }
      if (!Number.isInteger(page.bytes) || page.bytes < 1) {
        push('invalid_page_bytes', path + '.bytes', 'Page bytes must be a positive integer');
      }
    });
  }

  if (spec !== undefined) {
    const specValidation = validateSiteSpecV2(spec);
    if (!specValidation.ok) {
      push('invalid_spec', 'spec', 'Provided spec is not a valid v2 site spec');
    } else {
      if (specDigest(spec) !== manifest.specDigest) push('export_spec_digest_mismatch', 'specDigest', 'Export manifest specDigest does not match spec');
      const expectedProvenance = buildProvenance(spec);
      if (canonicalJson(expectedProvenance) !== canonicalJson(manifest.provenance)) {
        push('stale_provenance', 'provenance', 'Export manifest provenance is stale or substituted for this spec');
      }
      const layout = spec.layout ?? 'single-page';
      if (manifest.mode !== layout) push('layout_mismatch', 'mode', 'Export manifest mode does not match spec layout');
    }
  }
  if (pages !== undefined) {
    if (!Array.isArray(pages)) {
      push('invalid_pages', 'pages', 'Provided pages must be an array');
    } else if (manifest.pages && Array.isArray(manifest.pages)) {
      if (pages.length !== manifest.pages.length) {
        push('export_page_count_mismatch', 'pages', 'Provided pages count does not match export manifest');
      }
      pages.forEach((page, index) => {
        const manifestPage = manifest.pages[index];
        if (!manifestPage || !page || page.path !== manifestPage.path) {
          push('export_page_mismatch', 'pages[' + index + ']', 'Provided page path/order does not match export manifest');
          return;
        }
        if (typeof page.html !== 'string') {
          push('invalid_page_html', 'pages[' + index + ']', 'Provided page html must be a string');
          return;
        }
        const digest = sha256Hex(page.html);
        const bytes = utf8ByteLength(page.html);
        if (digest !== manifestPage.sha256 || bytes !== manifestPage.bytes) {
          push('stale_page_evidence', 'pages[' + index + ']', 'Page digest/bytes do not match export manifest (stale or substituted pages)');
        }
      });
      if (pages.every(page => page && typeof page.path === 'string' && typeof page.html === 'string')) {
        if (computeApprovalDigest(pages) !== manifest.approvalDigest) {
          push('approval_digest_mismatch', 'approvalDigest', 'Approval digest does not match provided pages');
        }
      }
    }
  }
  if (JSON.stringify(manifest).includes('scopeKey')) push('scope_key_leak', 'manifest', 'Export manifest must not contain scopeKey');
  for (const finding of validateNoSecrets(manifest, { path: 'manifest' }).errors) errors.push(finding);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}
