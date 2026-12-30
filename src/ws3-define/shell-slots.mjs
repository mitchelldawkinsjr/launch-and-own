// WS3-DEFINE shell slots and deterministic slot plan (hub #313, work thread #318).
//
// One root scope, one header slot, one main region, ordered per-page content
// slots and one footer slot. Every instance ID derives from WS2
// deriveInstanceId(scopeKey, slot, moduleId); the scopeKey is never emitted in
// the plan, HTML or CSS. Pure contract helpers only.

import {
  PAGE_IDS,
  ROUTES,
  ROUTE_RULES,
  MODULE_VARIANT_INDEX,
  PRESETS,
  validateSiteSpecV2,
  deriveInstanceId,
  validateInstanceId,
  isValidSlot,
  scopeSelector
} from '../ws2-define/index.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

export const SHELL_SLOTS_SCHEMA = 'launch-and-own/shell-slots';
export const SHELL_SLOTS_VERSION = 1;
export const SLOT_PLAN_SCHEMA = 'launch-and-own/shell-slot-plan';
export const SLOT_PLAN_VERSION = 1;
export const CONTENT_SLOT_PATTERN = /^(index|about|services|contact):[0-9]{2}$/;

export const SHELL_SLOTS = Object.freeze({
  schema: SHELL_SLOTS_SCHEMA,
  version: SHELL_SLOTS_VERSION,
  slots: Object.freeze([
    Object.freeze({
      id: 'root',
      kind: 'scope-root',
      order: 0,
      attribute: 'data-lo-scope',
      selector: '[data-lo-scope="lo-<12 hex>"]',
      description: 'Document/scope root; derives from slot root with empty moduleId.'
    }),
    Object.freeze({
      id: 'header',
      kind: 'shell',
      requiredFamily: 'header',
      order: 1,
      page: 'all',
      landmark: 'banner',
      description: 'Exactly one header shell module; before main.'
    }),
    Object.freeze({
      id: 'main',
      kind: 'content-region',
      order: 2,
      landmark: 'main',
      elementId: 'main',
      description: 'Single main landmark containing per-page content slots in module order.'
    }),
    Object.freeze({
      id: 'footer',
      kind: 'shell',
      requiredFamily: 'footer',
      order: 3,
      page: 'all',
      landmark: 'contentinfo',
      description: 'Exactly one footer shell module; after main.'
    })
  ]),
  documentSlots: Object.freeze(['root', 'header', 'main', 'footer']),
  contentSlotPattern: CONTENT_SLOT_PATTERN.source,
  contentSlotExample: 'index:01',
  shellLandmarks: Object.freeze({ header: 'banner', footer: 'contentinfo' }),
  contentLandmark: 'region',
  rules: Object.freeze([
    'Exactly one header shell module renders in the header slot and one footer shell module in the footer slot; both apply to page all.',
    'Content modules render under the single main landmark per page in module order; slot names are <page>:<two-digit index> starting at 01.',
    'Shell modules never render inside main; content modules never replace header or footer; no duplicate slots.',
    'Root, header and footer instance IDs are shared across emitted pages; content instance IDs are page/slot specific.',
    'Every slot instance ID derives from WS2 deriveInstanceId(scopeKey, slot, moduleId); the scopeKey is opaque and never emitted.',
    'Content module anchors use the deterministic instance ID as anchor id; allowed fragments are #main or #lo-<12 hex>.',
    'No dynamic slots, arbitrary slot names, query/hash routes, redirects or server routes are generated.'
  ])
});

export function anchorIdForInstance(instanceId) {
  if (!validateInstanceId(instanceId)) throw new Error('Invalid instance id for anchor');
  return instanceId;
}

export function fragmentForInstance(instanceId) {
  return '#' + anchorIdForInstance(instanceId);
}

function emittedRoutesForLayout(layout) {
  const allowedFiles = ROUTE_RULES.outputsByLayout[layout];
  if (!allowedFiles) return null;
  return allowedFiles.map(filePath => {
    const route = ROUTES.find(entry => entry.filePath === filePath);
    if (!route) throw new Error('Route allowlist mismatch for ' + filePath);
    return route;
  });
}

export function buildSlotPlan(spec, { scopeKey } = {}) {
  const validation = validateSiteSpecV2(spec);
  if (!validation.ok) {
    const codes = validation.errors.map(entry => entry.code).join(', ');
    throw new Error('Cannot build slot plan for invalid v2 site spec: ' + codes);
  }
  if (typeof scopeKey !== 'string') throw new Error('A runtime scopeKey is required for slot planning');
  const preset = PRESETS[spec.preset];
  const layout = spec.layout ?? 'single-page';
  const routes = emittedRoutesForLayout(layout);
  if (!routes) throw new Error('Unsupported layout for slot planning: ' + layout);

  const modules = spec.modules.map((entry, index) => {
    const variant = MODULE_VARIANT_INDEX[entry.id];
    return Object.freeze({
      index,
      id: entry.id,
      variant,
      page: entry.page ?? variant.defaultPage
    });
  });
  const headers = modules.filter(entry => entry.variant.family === 'header');
  const footers = modules.filter(entry => entry.variant.family === 'footer');
  if (headers.length !== 1 || footers.length !== 1) {
    throw new Error('Slot plan requires exactly one header and one footer shell module');
  }
  if (!preset.supportedModuleIds.includes(headers[0].id) || !preset.supportedModuleIds.includes(footers[0].id)) {
    throw new Error('Slot plan shell module is not supported by preset ' + preset.id);
  }

  const root = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
  const header = Object.freeze({
    slot: 'header',
    page: 'all',
    moduleId: headers[0].id,
    family: 'header',
    kind: 'shell',
    landmark: SHELL_SLOTS.shellLandmarks.header,
    instanceId: deriveInstanceId({ scopeKey, slot: 'header', moduleId: headers[0].id })
  });
  const footer = Object.freeze({
    slot: 'footer',
    page: 'all',
    moduleId: footers[0].id,
    family: 'footer',
    kind: 'shell',
    landmark: SHELL_SLOTS.shellLandmarks.footer,
    instanceId: deriveInstanceId({ scopeKey, slot: 'footer', moduleId: footers[0].id })
  });

  const pages = routes.map(route => {
    const pageEntries = modules.filter(entry => entry.variant.kind === 'content' && entry.page === route.page);
    const slots = pageEntries.map((entry, position) => {
      const slot = route.page + ':' + String(position + 1).padStart(2, '0');
      if (!CONTENT_SLOT_PATTERN.test(slot) || !isValidSlot(slot)) {
        throw new Error('Invalid content slot: ' + slot);
      }
      const instanceId = deriveInstanceId({ scopeKey, slot, moduleId: entry.id });
      return Object.freeze({
        slot,
        page: route.page,
        position: position + 1,
        moduleId: entry.id,
        family: entry.variant.family,
        kind: 'content',
        landmark: SHELL_SLOTS.contentLandmark,
        headingLevel: entry.variant.family === 'hero' ? 1 : 2,
        instanceId,
        anchorId: anchorIdForInstance(instanceId),
        fragment: fragmentForInstance(instanceId)
      });
    });
    return Object.freeze({
      page: route.page,
      routeId: route.id,
      path: route.filePath,
      urlPath: route.urlPath,
      urlAliases: route.urlAliases,
      slots: Object.freeze(slots)
    });
  });

  const contentOrder = pages.flatMap(page => page.slots.map(slot => slot.slot));
  return Object.freeze({
    schema: SLOT_PLAN_SCHEMA,
    version: SLOT_PLAN_VERSION,
    preset: preset.id,
    layout,
    root: Object.freeze({
      slot: 'root',
      moduleId: '',
      instanceId: root,
      selector: scopeSelector(root)
    }),
    header,
    main: Object.freeze({ id: 'main', landmark: 'main', elementId: 'main' }),
    pages: Object.freeze(pages),
    footer,
    documentOrder: Object.freeze(['root', 'header', 'main', ...contentOrder, 'footer']),
    slotOrder: Object.freeze(['root', 'header', ...contentOrder, 'footer'])
  });
}

export const planShellSlots = buildSlotPlan;

export function validateSlotPlan(plan) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_slot_plan', '', 'Slot plan must be an object')]) });
  }
  if (plan.schema !== SLOT_PLAN_SCHEMA) push('invalid_slot_plan_schema', 'schema', 'Unexpected slot plan schema');
  if (plan.version !== SLOT_PLAN_VERSION) push('invalid_slot_plan_version', 'version', 'Unexpected slot plan version');
  if (!Object.hasOwn(PRESETS, plan.preset)) push('unknown_preset', 'preset', 'Unknown preset');
  const routes = emittedRoutesForLayout(plan.layout);
  if (!routes) push('unsupported_layout', 'layout', 'Unsupported slot plan layout');

  if (!plan.root || plan.root.slot !== 'root' || plan.root.moduleId !== '') {
    push('invalid_root_slot', 'root', 'Root slot must be slot root with empty moduleId');
  } else if (!validateInstanceId(plan.root.instanceId) || plan.root.selector !== scopeSelector(plan.root.instanceId)) {
    push('invalid_root_instance', 'root.instanceId', 'Root requires derived instance ID and scope selector');
  }
  const checkShell = (slotName, family, landmark) => {
    const shell = plan[slotName];
    if (!shell || shell.slot !== slotName || shell.kind !== 'shell' || shell.family !== family) {
      push('invalid_shell_slot', slotName, 'Shell slot ' + slotName + ' must hold exactly one ' + family + ' module');
      return null;
    }
    if (shell.page !== 'all') push('shell_page_must_be_all', slotName + '.page', 'Shell modules must apply to page all');
    if (shell.landmark !== landmark) push('invalid_shell_landmark', slotName + '.landmark', 'Shell landmark must be ' + landmark);
    const variant = MODULE_VARIANT_INDEX[shell.moduleId];
    if (!variant || variant.family !== family || variant.kind !== 'shell') {
      push('invalid_shell_module', slotName + '.moduleId', 'Shell module must be a ' + family + ' variant');
    } else if (Object.hasOwn(PRESETS, plan.preset) && !PRESETS[plan.preset].supportedModuleIds.includes(shell.moduleId)) {
      push('module_not_supported_by_preset', slotName + '.moduleId', 'Preset does not support ' + shell.moduleId);
    }
    if (!validateInstanceId(shell.instanceId)) push('invalid_instance_id', slotName + '.instanceId', 'Invalid shell instance ID');
    return shell;
  };
  const header = checkShell('header', 'header', 'banner');
  const footer = checkShell('footer', 'footer', 'contentinfo');
  if (!plan.main || plan.main.landmark !== 'main' || plan.main.elementId !== 'main') {
    push('invalid_main_slot', 'main', 'Plan requires one main region with elementId main');
  }
  if (!Array.isArray(plan.pages)) {
    push('invalid_pages', 'pages', 'Slot plan pages must be an array');
  } else if (routes) {
    if (plan.pages.length !== routes.length) {
      push('route_count_mismatch', 'pages', 'Slot plan must contain exactly ' + routes.length + ' emitted page(s)');
    }
    routes.forEach((route, index) => {
      const page = plan.pages[index];
      if (!page) return;
      const path = 'pages[' + index + ']';
      if (page.page !== route.page || page.routeId !== route.id || page.path !== route.filePath || page.urlPath !== route.urlPath) {
        push('route_mismatch', path, 'Page must match static route allowlist for ' + route.page);
      }
      if (!Array.isArray(page.slots)) {
        push('invalid_slots', path + '.slots', 'Page slots must be an array');
        return;
      }
      if ((plan.layout === 'multi-page' || route.page === 'index') && page.slots.length === 0) {
        push('missing_page_content', path + '.slots', 'Emitted page requires content slots');
      }
      page.slots.forEach((slot, position) => {
        const slotPath = path + '.slots[' + position + ']';
        if (!slot || typeof slot !== 'object') {
          push('invalid_slot', slotPath, 'Slot must be an object');
          return;
        }
        if (!isValidSlot(slot.slot) || !CONTENT_SLOT_PATTERN.test(slot.slot)) {
          push('invalid_content_slot', slotPath + '.slot', 'Content slot must be <page>:<NN>');
        } else if (slot.slot !== route.page + ':' + String(position + 1).padStart(2, '0')) {
          push('slot_order_invalid', slotPath + '.slot', 'Content slots must be sequentially numbered from 01 on each page');
        }
        if (slot.page !== route.page) push('slot_page_mismatch', slotPath + '.page', 'Slot page must match emitted page');
        if (slot.kind !== 'content' || slot.landmark !== 'region') push('invalid_slot_kind', slotPath, 'Content slot must be a content region');
        const variant = MODULE_VARIANT_INDEX[slot.moduleId];
        if (!variant || variant.kind !== 'content') {
          push('invalid_content_module', slotPath + '.moduleId', 'Slot module must be a content variant');
        } else {
          if (variant.family !== slot.family) push('slot_family_mismatch', slotPath + '.family', 'Slot family must match module variant');
          if (Object.hasOwn(PRESETS, plan.preset) && !PRESETS[plan.preset].supportedModuleIds.includes(slot.moduleId)) {
            push('module_not_supported_by_preset', slotPath + '.moduleId', 'Preset does not support ' + slot.moduleId);
          }
          const expectedHeading = variant.family === 'hero' ? 1 : 2;
          if (slot.headingLevel !== expectedHeading) push('heading_level_invalid', slotPath + '.headingLevel', 'Heading level must follow family rules');
        }
        if (!validateInstanceId(slot.instanceId)) push('invalid_instance_id', slotPath + '.instanceId', 'Invalid content instance ID');
        if (slot.anchorId !== slot.instanceId) push('invalid_anchor_id', slotPath + '.anchorId', 'Anchor ID must equal deterministic instance ID');
        if (slot.fragment !== '#' + slot.instanceId) push('invalid_fragment', slotPath + '.fragment', 'Fragment must be # plus instance ID');
      });
    });
  }
  if (plan.header && plan.footer && plan.pages && Array.isArray(plan.pages)) {
    const contentSlots = plan.pages.flatMap(page => Array.isArray(page.slots) ? page.slots : []);
    const expectedOrder = ['root', 'header', ...contentSlots.map(slot => slot.slot), 'footer'];
    if (!Array.isArray(plan.slotOrder) || plan.slotOrder.join('|') !== expectedOrder.join('|')) {
      push('slot_order_invalid', 'slotOrder', 'Slot order must be root, header, content slots, footer');
    }
    const expectedDocumentOrder = ['root', 'header', 'main', ...contentSlots.map(slot => slot.slot), 'footer'];
    if (!Array.isArray(plan.documentOrder) || plan.documentOrder.join('|') !== expectedDocumentOrder.join('|')) {
      push('document_order_invalid', 'documentOrder', 'Document order must place main between header and content slots');
    }
    const allSlots = [plan.root, plan.header, plan.footer, ...contentSlots];
    const seenSlots = new Set();
    const seenIds = new Set();
    for (const slot of allSlots) {
      if (!slot) continue;
      if (seenSlots.has(slot.slot)) push('duplicate_slot', 'slot', 'Duplicate slot: ' + slot.slot);
      seenSlots.add(slot.slot);
      if (seenIds.has(slot.instanceId)) push('duplicate_instance_id', 'slots', 'Duplicate instance ID: ' + slot.instanceId);
      seenIds.add(slot.instanceId);
    }
    if (plan.pages.length !== PAGE_IDS.length && plan.layout === 'multi-page') {
      push('missing_page_content', 'pages', 'Multi-page layout requires all four pages');
    }
    if (plan.layout === 'single-page' && plan.pages.some(page => page.page !== 'index')) {
      push('page_not_available_in_single_page', 'pages', 'Single-page layout emits only index');
    }
    if (header && footer && plan.slotOrder && plan.slotOrder[0] === 'root') {
      if (plan.slotOrder[1] !== 'header' || plan.slotOrder[plan.slotOrder.length - 1] !== 'footer') {
        push('shell_slot_order_invalid', 'slotOrder', 'Header must follow root and footer must be last');
      }
    }
  }
  if (JSON.stringify(plan).includes('scopeKey')) {
    push('scope_key_leak', 'plan', 'Slot plan must not include scopeKey');
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}
