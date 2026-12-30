// WS5 deterministic instance plans and unique instance IDs (M2 hub #313, work
// thread #331).
//
// Every rendered instance ID derives from the opaque runtime scopeKey via the
// frozen WS2 deriveInstanceId(scopeKey, slot, moduleId). Instance IDs must be
// unique across root, header, content slots and footer; the scopeKey itself is
// never emitted in the plan, errors or results. Pure ESM.

import {
  ROUTES,
  ROUTE_RULES,
  PRESETS,
  PAGE_IDS,
  MODULE_ID_PATTERN,
  deriveInstanceId,
  validateInstanceId,
  isValidScopeKey,
  scopeSelector
} from '../../../../src/ws2-define/index.mjs';
import { makeError, safeLabel } from './errors.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  validateModuleRegistry
} from './registry.mjs';

export const INSTANCE_PLAN_SCHEMA = 'launch-and-own/instance-plan';
export const INSTANCE_PLAN_VERSION = 1;
export const CONTENT_SLOT_PATTERN = /^(index|about|services|contact):[0-9]{2}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function fail(code, message, hint = null) {
  const error = new Error(message);
  error.code = code;
  if (hint) error.hint = hint;
  return error;
}

function routesForLayout(layout) {
  const outputs = ROUTE_RULES.outputsByLayout[layout];
  if (!outputs) return null;
  return outputs.map(filePath => {
    const route = ROUTES.find(entry => entry.filePath === filePath);
    if (!route) throw fail('route_mismatch', 'Route allowlist is missing ' + filePath);
    return route;
  });
}

function resolveSpecEntries(spec, registry) {
  if (!isPlainObject(spec)) throw fail('invalid_site_spec', 'Site spec must be an object for instance planning');
  if (!Array.isArray(spec.modules) || spec.modules.length === 0) {
    throw fail('modules_required', 'Instance planning requires a non-empty modules array');
  }
  const entries = [];
  spec.modules.forEach((entry, index) => {
    if (!isPlainObject(entry) || typeof entry.id !== 'string' || !MODULE_ID_PATTERN.test(entry.id)) {
      throw fail('unknown_module_id', 'Instance planning found an invalid module id at modules[' + index + ']');
    }
    const descriptor = registry.get(entry.id);
    if (!descriptor) {
      throw fail('unknown_module_id', 'Module is not registered: ' + safeLabel(entry.id));
    }
    const page = entry.page ?? descriptor.defaultPage;
    if (descriptor.kind === 'shell' && page !== 'all') {
      throw fail('shell_page_must_be_all', 'Shell module ' + entry.id + ' must use page "all"');
    }
    if (descriptor.kind === 'content' && !PAGE_IDS.includes(page)) {
      throw fail('unknown_module_page', 'Unknown page for module ' + entry.id);
    }
    entries.push({ index, id: entry.id, descriptor, page });
  });
  return entries;
}

function headingLevelFor(descriptor) {
  return descriptor.family === 'hero' || descriptor.order === 'first-content' ? 1 : 2;
}

export function buildInstancePlan(spec, { scopeKey, registry = DEFAULT_MODULE_REGISTRY } = {}) {
  const registryValidation = validateModuleRegistry(registry);
  if (!registryValidation.ok) {
    const first = registryValidation.errors[0];
    throw fail(first.code, first.message);
  }
  if (!isValidScopeKey(scopeKey)) {
    throw fail(
      'invalid_scope_key',
      'scopeKey must be an opaque lowercase identifier (a-z, 0-9, :, _, -), 3-80 characters, with no @, whitespace, email or secret-like value'
    );
  }
  if (!isPlainObject(spec)) throw fail('invalid_site_spec', 'Site spec must be an object for instance planning');
  const layout = spec.layout ?? 'single-page';
  const routes = routesForLayout(layout);
  if (!routes) throw fail('unsupported_layout', 'Unsupported layout for instance planning: ' + safeLabel(layout));
  const entries = resolveSpecEntries(spec, registry);
  const headers = entries.filter(entry => entry.descriptor.kind === 'shell' && entry.descriptor.shellSlot === 'header');
  const footers = entries.filter(entry => entry.descriptor.kind === 'shell' && entry.descriptor.shellSlot === 'footer');
  if (headers.length !== 1 || footers.length !== 1) {
    throw fail('required_shell_count', 'Instance planning requires exactly one header and one footer shell module');
  }
  const headerEntry = headers[0];
  const footerEntry = footers[0];

  const rootId = deriveInstanceId({ scopeKey, slot: 'root', moduleId: '' });
  const headerId = deriveInstanceId({ scopeKey, slot: 'header', moduleId: headerEntry.id });
  const footerId = deriveInstanceId({ scopeKey, slot: 'footer', moduleId: footerEntry.id });

  const instances = [];
  const seenIds = new Set();
  const seenSlots = new Set();
  const addInstance = record => {
    if (seenSlots.has(record.slot)) throw fail('duplicate_slot', 'Duplicate slot in instance plan: ' + record.slot);
    seenSlots.add(record.slot);
    if (!validateInstanceId(record.instanceId)) {
      throw fail('invalid_instance_id', 'Derived instance id is invalid for slot ' + record.slot);
    }
    if (seenIds.has(record.instanceId)) {
      throw fail('duplicate_instance_id', 'Instance id collision at slot ' + record.slot + ': ' + record.instanceId);
    }
    seenIds.add(record.instanceId);
    instances.push(Object.freeze({
      instanceId: record.instanceId,
      slot: record.slot,
      page: record.page,
      moduleId: record.moduleId,
      moduleIndex: record.moduleIndex,
      kind: record.kind,
      family: record.family,
      landmark: record.landmark,
      headingLevel: record.headingLevel ?? null
    }));
  };

  const root = Object.freeze({
    slot: 'root',
    moduleId: '',
    instanceId: rootId,
    selector: scopeSelector(rootId)
  });
  addInstance({
    instanceId: rootId,
    slot: 'root',
    page: 'all',
    moduleId: '',
    moduleIndex: null,
    kind: 'scope-root',
    family: 'root',
    landmark: null,
    headingLevel: null
  });

  const header = Object.freeze({
    slot: 'header',
    page: 'all',
    moduleId: headerEntry.id,
    moduleIndex: headerEntry.index,
    family: headerEntry.descriptor.family,
    kind: 'shell',
    landmark: 'banner',
    instanceId: headerId
  });
  addInstance({
    instanceId: headerId,
    slot: 'header',
    page: 'all',
    moduleId: headerEntry.id,
    moduleIndex: headerEntry.index,
    kind: 'shell',
    family: headerEntry.descriptor.family,
    landmark: 'banner',
    headingLevel: null
  });

  const pages = routes.map(route => {
    const pageEntries = entries.filter(entry =>
      entry.descriptor.kind === 'content' && entry.page === route.page
    );
    const slots = pageEntries.map((entry, position) => {
      const slot = route.page + ':' + String(position + 1).padStart(2, '0');
      if (!CONTENT_SLOT_PATTERN.test(slot)) {
        throw fail('invalid_content_slot', 'Invalid content slot: ' + slot);
      }
      const instanceId = deriveInstanceId({ scopeKey, slot, moduleId: entry.id });
      const headingLevel = headingLevelFor(entry.descriptor);
      addInstance({
        instanceId,
        slot,
        page: route.page,
        moduleId: entry.id,
        moduleIndex: entry.index,
        kind: 'content',
        family: entry.descriptor.family,
        landmark: 'region',
        headingLevel
      });
      return Object.freeze({
        slot,
        page: route.page,
        position: position + 1,
        moduleId: entry.id,
        moduleIndex: entry.index,
        family: entry.descriptor.family,
        kind: 'content',
        landmark: 'region',
        headingLevel,
        instanceId,
        anchorId: instanceId,
        fragment: '#' + instanceId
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

  const footer = Object.freeze({
    slot: 'footer',
    page: 'all',
    moduleId: footerEntry.id,
    moduleIndex: footerEntry.index,
    family: footerEntry.descriptor.family,
    kind: 'shell',
    landmark: 'contentinfo',
    instanceId: footerId
  });
  addInstance({
    instanceId: footerId,
    slot: 'footer',
    page: 'all',
    moduleId: footerEntry.id,
    moduleIndex: footerEntry.index,
    kind: 'shell',
    family: footerEntry.descriptor.family,
    landmark: 'contentinfo',
    headingLevel: null
  });

  const contentOrder = pages.flatMap(page => page.slots.map(slot => slot.slot));
  const preset = Object.hasOwn(PRESETS, spec.preset) ? spec.preset : null;
  return Object.freeze({
    schema: INSTANCE_PLAN_SCHEMA,
    version: INSTANCE_PLAN_VERSION,
    preset,
    layout,
    root,
    header,
    main: Object.freeze({ id: 'main', landmark: 'main', elementId: 'main' }),
    pages: Object.freeze(pages),
    footer,
    instances: Object.freeze(instances),
    slotOrder: Object.freeze(['root', 'header', ...contentOrder, 'footer']),
    documentOrder: Object.freeze(['root', 'header', 'main', ...contentOrder, 'footer'])
  });
}

export function pageAnchorIds(plan) {
  const anchors = {};
  const root = plan?.root?.instanceId;
  const header = plan?.header?.instanceId;
  const footer = plan?.footer?.instanceId;
  if (Array.isArray(plan?.pages)) {
    for (const page of plan.pages) {
      if (!page || typeof page.page !== 'string') continue;
      const ids = [];
      if (typeof root === 'string') ids.push(root);
      if (typeof header === 'string') ids.push(header);
      if (Array.isArray(page.slots)) {
        for (const slot of page.slots) {
          if (slot && typeof slot.instanceId === 'string') ids.push(slot.instanceId);
        }
      }
      if (typeof footer === 'string') ids.push(footer);
      anchors[page.page] = Object.freeze(ids);
    }
  }
  return Object.freeze(anchors);
}

export function allInstanceIds(plan) {
  if (!isPlainObject(plan)) return Object.freeze([]);
  const ids = [];
  const push = value => {
    if (typeof value === 'string' && !ids.includes(value)) ids.push(value);
  };
  push(plan.root?.instanceId);
  push(plan.header?.instanceId);
  if (Array.isArray(plan.pages)) {
    for (const page of plan.pages) {
      if (!Array.isArray(page?.slots)) continue;
      for (const slot of page.slots) push(slot?.instanceId);
    }
  }
  push(plan.footer?.instanceId);
  return Object.freeze(ids);
}

export function validateInstancePlan(plan, {
  spec = null,
  scopeKey = null,
  registry = DEFAULT_MODULE_REGISTRY
} = {}) {
  const errors = [];
  const push = ({
    code,
    message,
    path,
    page = null,
    moduleIndex = null,
    moduleId = null,
    field = null,
    hint = null
  }) => {
    errors.push(makeError({ code, message, path, page, moduleIndex, moduleId, field, hint }));
  };
  if (!isPlainObject(plan)) {
    push({ code: 'invalid_instance_plan', message: 'Instance plan must be an object', path: 'plan' });
    return Object.freeze({ ok: false, errors: Object.freeze(errors), instanceIds: Object.freeze([]) });
  }
  if (plan.schema !== INSTANCE_PLAN_SCHEMA) {
    push({ code: 'invalid_instance_plan_schema', message: 'Invalid instance plan schema', path: 'schema', field: 'schema' });
  }
  if (plan.version !== INSTANCE_PLAN_VERSION) {
    push({ code: 'invalid_instance_plan_version', message: 'Unsupported instance plan version', path: 'version', field: 'version' });
  }
  const layout = plan.layout;
  const routes = ROUTE_RULES.allowedLayouts.includes(layout) ? routesForLayout(layout) : null;
  if (!routes) {
    push({ code: 'unsupported_layout', message: 'Unsupported instance plan layout: ' + safeLabel(layout), path: 'layout', field: 'layout' });
  }
  const checkScopeKey = isValidScopeKey(scopeKey);
  if (scopeKey !== null && scopeKey !== undefined && !checkScopeKey) {
    push({
      code: 'invalid_scope_key',
      message: 'scopeKey must be an opaque lowercase identifier (a-z, 0-9, :, _, -), 3-80 characters, with no @, whitespace, email or secret-like value',
      path: 'scopeKey',
      field: 'scopeKey'
    });
  }
  const derive = (slot, moduleId) => deriveInstanceId({ scopeKey, slot, moduleId });

  if (!isPlainObject(plan.root) || plan.root.slot !== 'root' || plan.root.moduleId !== '') {
    push({ code: 'invalid_root_slot', message: 'Root slot must be slot "root" with an empty moduleId', path: 'root', field: 'root' });
  } else {
    if (!validateInstanceId(plan.root.instanceId)) {
      push({ code: 'invalid_instance_id', message: 'Root instanceId must match lo-<12 hex>', path: 'root.instanceId', field: 'root.instanceId' });
    } else {
      if (plan.root.selector !== scopeSelector(plan.root.instanceId)) {
        push({ code: 'invalid_root_selector', message: 'Root selector must equal the scope selector for its instanceId', path: 'root.selector', field: 'root.selector' });
      }
      if (checkScopeKey && plan.root.instanceId !== derive('root', '')) {
        push({
          code: 'instance_id_mismatch',
          message: 'Root instanceId does not derive from scopeKey, slot root and empty moduleId',
          path: 'root.instanceId',
          field: 'root.instanceId'
        });
      }
    }
  }
  if (!isPlainObject(plan.main) || plan.main.id !== 'main' || plan.main.landmark !== 'main' || plan.main.elementId !== 'main') {
    push({ code: 'invalid_main_slot', message: 'Plan requires one main region with id main and elementId main', path: 'main', field: 'main' });
  }

  const checkShell = (name, landmark) => {
    const shell = plan[name];
    if (!isPlainObject(shell) || shell.slot !== name || shell.kind !== 'shell' || shell.page !== 'all') {
      push({
        code: 'invalid_shell_slot',
        message: 'Shell slot ' + name + ' must hold exactly one ' + name + ' module applying to page all',
        path: name,
        field: name,
        page: 'all'
      });
      return null;
    }
    if (shell.landmark !== landmark) {
      push({
        code: 'invalid_shell_landmark',
        message: 'Shell slot ' + name + ' landmark must be ' + landmark,
        path: name + '.landmark',
        field: name + '.landmark',
        page: 'all',
        moduleId: typeof shell.moduleId === 'string' ? shell.moduleId : null
      });
    }
    if (!validateInstanceId(shell.instanceId)) {
      push({
        code: 'invalid_instance_id',
        message: 'Shell instanceId must match lo-<12 hex>',
        path: name + '.instanceId',
        field: name + '.instanceId',
        page: 'all',
        moduleId: typeof shell.moduleId === 'string' ? shell.moduleId : null
      });
    } else if (checkScopeKey && typeof shell.moduleId === 'string' && shell.moduleId.length > 0 &&
      shell.instanceId !== derive(name, shell.moduleId)) {
      push({
        code: 'instance_id_mismatch',
        message: 'Shell instanceId does not derive from scopeKey, slot ' + name + ' and moduleId ' + safeLabel(shell.moduleId),
        path: name + '.instanceId',
        field: name + '.instanceId',
        page: 'all',
        moduleId: shell.moduleId,
        moduleIndex: shell.moduleIndex ?? null
      });
    }
    return shell;
  };
  const header = checkShell('header', 'banner');
  const footer = checkShell('footer', 'contentinfo');

  const registryCheck = validateModuleRegistry(registry);
  if (!registryCheck.ok) {
    for (const entry of registryCheck.errors) {
      push({ code: entry.code, message: entry.message, path: entry.path, field: entry.field });
    }
  }

  const expectedByPage = new Map();
  if (routes && Array.isArray(spec?.modules) && registryCheck.ok) {
    for (const route of routes) {
      const expected = [];
      spec.modules.forEach((entry, index) => {
        if (!isPlainObject(entry)) return;
        const descriptor = registry.get(entry.id);
        if (!descriptor || descriptor.kind !== 'content') return;
        const page = entry.page ?? descriptor.defaultPage;
        if (page === route.page) {
          expected.push({ index, id: entry.id, page, descriptor });
        }
      });
      expectedByPage.set(route.page, expected);
    }
    if (isPlainObject(spec)) {
      const headerExpected = spec.modules.find((entry, index) => {
        if (!isPlainObject(entry)) return false;
        const descriptor = registry.get(entry.id);
        return descriptor && descriptor.kind === 'shell' && descriptor.shellSlot === 'header';
      });
      const footerExpected = spec.modules.find(entry => {
        if (!isPlainObject(entry)) return false;
        const descriptor = registry.get(entry.id);
        return descriptor && descriptor.kind === 'shell' && descriptor.shellSlot === 'footer';
      });
      if (header && headerExpected && header.moduleId !== headerExpected.id) {
        push({
          code: 'slot_module_mismatch',
          message: 'Header slot moduleId must equal spec header module ' + headerExpected.id,
          path: 'header.moduleId',
          field: 'header.moduleId',
          page: 'all',
          moduleId: headerExpected.id,
          moduleIndex: spec.modules.indexOf(headerExpected)
        });
      }
      if (footer && footerExpected && footer.moduleId !== footerExpected.id) {
        push({
          code: 'slot_module_mismatch',
          message: 'Footer slot moduleId must equal spec footer module ' + footerExpected.id,
          path: 'footer.moduleId',
          field: 'footer.moduleId',
          page: 'all',
          moduleId: footerExpected.id,
          moduleIndex: spec.modules.indexOf(footerExpected)
        });
      }
    }
  }

  const seenIds = new Map();
  const seenSlots = new Set();
  const noteId = (instanceId, source, context) => {
    if (typeof instanceId !== 'string') return;
    if (!validateInstanceId(instanceId)) {
      push({
        ...context,
        code: 'invalid_instance_id',
        message: 'Instance id must match lo-<12 hex>: ' + safeLabel(instanceId),
        path: source + '.instanceId',
        field: source + '.instanceId'
      });
      return;
    }
    if (seenIds.has(instanceId)) {
      push({
        ...context,
        code: 'duplicate_instance_id',
        message: 'Duplicate instance id ' + instanceId + ' (already used by ' + seenIds.get(instanceId) + ')',
        path: source + '.instanceId',
        field: source + '.instanceId'
      });
      return;
    }
    seenIds.set(instanceId, source);
  };
  const noteSlot = (slotName, source, context) => {
    if (typeof slotName !== 'string') return;
    if (seenSlots.has(slotName)) {
      push({
        ...context,
        code: 'duplicate_slot',
        message: 'Duplicate slot: ' + slotName,
        path: source + '.slot',
        field: source + '.slot'
      });
      return;
    }
    seenSlots.add(slotName);
  };

  if (isPlainObject(plan.root)) {
    noteSlot('root', 'root', { page: 'all', field: 'root.slot' });
    noteId(plan.root.instanceId, 'root', { page: 'all' });
  }
  if (isPlainObject(plan.header)) {
    noteSlot('header', 'header', { page: 'all', moduleId: plan.header.moduleId ?? null, moduleIndex: plan.header.moduleIndex ?? null });
    noteId(plan.header.instanceId, 'header', {
      page: 'all',
      moduleId: plan.header.moduleId ?? null,
      moduleIndex: plan.header.moduleIndex ?? null
    });
  }

  if (!Array.isArray(plan.pages)) {
    push({ code: 'invalid_pages', message: 'Instance plan pages must be an array', path: 'pages', field: 'pages' });
  } else if (routes) {
    if (plan.pages.length !== routes.length) {
      push({
        code: 'route_count_mismatch',
        message: 'Instance plan must contain exactly ' + routes.length + ' emitted page(s)',
        path: 'pages',
        field: 'pages'
      });
    }
    routes.forEach((route, pageIndex) => {
      const page = plan.pages[pageIndex];
      const pagePath = 'pages[' + pageIndex + ']';
      if (!isPlainObject(page)) {
        push({ code: 'invalid_page', message: 'Page entry must be an object for route ' + route.id, path: pagePath, page: route.page, field: pagePath });
        return;
      }
      if (page.page !== route.page || page.routeId !== route.id || page.path !== route.filePath || page.urlPath !== route.urlPath) {
        push({
          code: 'route_mismatch',
          message: 'Page must match the static route allowlist for ' + route.page,
          path: pagePath,
          page: route.page,
          field: 'route'
        });
      }
      if (!Array.isArray(page.slots)) {
        push({ code: 'invalid_slots', message: 'Page slots must be an array', path: pagePath + '.slots', page: route.page, field: 'slots' });
        return;
      }
      const expected = expectedByPage.get(route.page) ?? null;
      if (expected && page.slots.length !== expected.length) {
        push({
          code: 'slot_count_mismatch',
          message: 'Page ' + route.page + ' must have ' + expected.length + ' content slot(s), found ' + page.slots.length,
          path: pagePath + '.slots',
          page: route.page,
          field: 'slots'
        });
      }
      page.slots.forEach((slot, position) => {
        const slotPath = pagePath + '.slots[' + position + ']';
        const expectedSlot = expected ? expected[position] : null;
        const slotContext = {
          page: route.page,
          moduleIndex: Number.isInteger(slot?.moduleIndex) ? slot.moduleIndex : expectedSlot?.index ?? null,
          moduleId: typeof slot?.moduleId === 'string' ? slot.moduleId : expectedSlot?.id ?? null
        };
        if (!isPlainObject(slot)) {
          push({ ...slotContext, code: 'invalid_slot', message: 'Slot must be an object', path: slotPath, field: 'slot' });
          return;
        }
        const expectedSlotName = route.page + ':' + String(position + 1).padStart(2, '0');
        if (slot.slot !== expectedSlotName || !CONTENT_SLOT_PATTERN.test(slot.slot)) {
          push({
            ...slotContext,
            code: 'invalid_content_slot',
            message: 'Content slot must be ' + expectedSlotName + ' (sequential from 01)',
            path: slotPath + '.slot',
            field: 'slot'
          });
        }
        noteSlot(slot.slot, slotPath, slotContext);
        if (slot.page !== route.page) {
          push({ ...slotContext, code: 'slot_page_mismatch', message: 'Slot page must match emitted page ' + route.page, path: slotPath + '.page', field: 'page' });
        }
        if (slot.kind !== 'content' || slot.landmark !== 'region') {
          push({ ...slotContext, code: 'invalid_slot_kind', message: 'Content slot must be a content region', path: slotPath, field: 'kind' });
        }
        const descriptor = typeof slot.moduleId === 'string' && registryCheck.ok ? registry.get(slot.moduleId) : null;
        if (registryCheck.ok && !descriptor) {
          push({
            ...slotContext,
            code: 'unknown_module_id',
            message: 'Slot module is not registered: ' + safeLabel(slot.moduleId),
            path: slotPath + '.moduleId',
            field: 'moduleId'
          });
        } else if (descriptor) {
          if (descriptor.kind !== 'content') {
            push({ ...slotContext, code: 'invalid_content_module', message: 'Content slot requires a registered content module', path: slotPath + '.moduleId', field: 'moduleId' });
          }
          if (slot.family !== descriptor.family) {
            push({ ...slotContext, code: 'slot_family_mismatch', message: 'Slot family must equal registered module family ' + descriptor.family, path: slotPath + '.family', field: 'family' });
          }
          const expectedHeading = headingLevelFor(descriptor);
          if (slot.headingLevel !== expectedHeading) {
            push({ ...slotContext, code: 'heading_level_invalid', message: 'Heading level must be ' + expectedHeading + ' for ' + descriptor.id, path: slotPath + '.headingLevel', field: 'headingLevel' });
          }
        }
        if (expectedSlot) {
          if (slot.moduleId !== expectedSlot.id) {
            push({
              ...slotContext,
              code: 'slot_module_mismatch',
              message: 'Slot must hold module ' + expectedSlot.id + ' from spec.modules[' + expectedSlot.index + ']',
              path: slotPath + '.moduleId',
              field: 'moduleId',
              moduleIndex: expectedSlot.index,
              moduleId: expectedSlot.id
            });
          }
        } else if (expected) {
          push({
            ...slotContext,
            code: 'unexpected_slot',
            message: 'Unexpected extra content slot on page ' + route.page,
            path: slotPath,
            field: 'slot'
          });
        }
        if (slot.moduleIndex !== undefined && expectedSlot && slot.moduleIndex !== expectedSlot.index) {
          push({
            ...slotContext,
            code: 'slot_module_index_mismatch',
            message: 'Slot moduleIndex must be ' + expectedSlot.index,
            path: slotPath + '.moduleIndex',
            field: 'moduleIndex'
          });
        }
        noteId(slot.instanceId, slotPath, slotContext);
        if (validateInstanceId(slot.instanceId)) {
          if (slot.anchorId !== slot.instanceId || slot.fragment !== '#' + slot.instanceId) {
            push({
              ...slotContext,
              code: 'invalid_anchor',
              message: 'Anchor id and fragment must match the deterministic instance id',
              path: slotPath + '.anchorId',
              field: 'anchorId'
            });
          }
          if (checkScopeKey && typeof slot.slot === 'string' && typeof slot.moduleId === 'string' &&
            slot.instanceId !== derive(slot.slot, slot.moduleId)) {
            push({
              ...slotContext,
              code: 'instance_id_mismatch',
              message: 'Content instance id does not derive from scopeKey, slot ' + slot.slot + ' and moduleId ' + safeLabel(slot.moduleId),
              path: slotPath + '.instanceId',
              field: 'instanceId'
            });
          }
        }
      });
      if (expected) {
        const slotCount = page.slots.length;
        for (let position = slotCount; position < expected.length; position += 1) {
          const missing = expected[position];
          push({
            code: 'missing_slot',
            message: 'Missing content slot for ' + missing.id + ' from spec.modules[' + missing.index + ']',
            path: pagePath + '.slots',
            field: 'slots',
            page: route.page,
            moduleIndex: missing.index,
            moduleId: missing.id
          });
        }
      }
    });
  }

  if (isPlainObject(plan.footer)) {
    noteSlot('footer', 'footer', { page: 'all', moduleId: plan.footer.moduleId ?? null, moduleIndex: plan.footer.moduleIndex ?? null });
    noteId(plan.footer.instanceId, 'footer', {
      page: 'all',
      moduleId: plan.footer.moduleId ?? null,
      moduleIndex: plan.footer.moduleIndex ?? null
    });
  }

  if (plan.instances !== undefined) {
    if (!Array.isArray(plan.instances)) {
      push({ code: 'invalid_instances', message: 'Instance plan instances must be an array', path: 'instances', field: 'instances' });
    } else {
      const instanceIdsSeen = new Set();
      const instanceSlotsSeen = new Set();
      const canonicalBySlot = new Map();
      if (isPlainObject(plan.root)) {
        canonicalBySlot.set('root', { ...plan.root, page: 'all', moduleIndex: null, kind: 'scope-root', family: 'root', landmark: null });
      }
      if (isPlainObject(plan.header)) canonicalBySlot.set('header', plan.header);
      if (isPlainObject(plan.footer)) canonicalBySlot.set('footer', plan.footer);
      for (const page of Array.isArray(plan.pages) ? plan.pages : []) {
        for (const slot of Array.isArray(page?.slots) ? page.slots : []) {
          if (isPlainObject(slot) && !canonicalBySlot.has(slot.slot)) canonicalBySlot.set(slot.slot, slot);
        }
      }
      plan.instances.forEach((instance, index) => {
        const source = 'instances[' + index + ']';
        if (!isPlainObject(instance)) {
          push({ code: 'invalid_instance', message: 'Instance entry must be an object', path: source, field: 'instance' });
          return;
        }
        const context = {
          page: instance.page ?? null,
          moduleId: instance.moduleId ?? null,
          moduleIndex: Number.isInteger(instance.moduleIndex) ? instance.moduleIndex : null
        };
        if (typeof instance.slot !== 'string' || typeof instance.instanceId !== 'string') {
          push({ ...context, code: 'invalid_instance', message: 'Instance entry requires string slot and instanceId', path: source, field: 'instance' });
          return;
        }
        if (!validateInstanceId(instance.instanceId)) {
          push({ ...context, code: 'invalid_instance_id', message: 'Instance id must match lo-<12 hex>: ' + safeLabel(instance.instanceId), path: source + '.instanceId', field: 'instanceId' });
        }
        if (!seenSlots.has(instance.slot)) {
          push({ ...context, code: 'unexpected_instance', message: 'Instance entry references an unknown slot: ' + safeLabel(instance.slot), path: source + '.slot', field: 'slot' });
        }
        if (!seenIds.has(instance.instanceId) && seenIds.size > 0) {
          push({ ...context, code: 'unexpected_instance', message: 'Instance entry references an instance id not present in plan slots', path: source + '.instanceId', field: 'instanceId' });
        }
        const canonical = canonicalBySlot.get(instance.slot);
        if (canonical) {
          for (const field of ['instanceId', 'moduleId', 'moduleIndex', 'page', 'kind', 'family', 'landmark', 'headingLevel']) {
            if ((instance[field] ?? null) === (canonical[field] ?? null)) continue;
            push({
              ...context,
              code: 'instance_slot_mismatch',
              message: 'Instance entry ' + field + ' must match plan slot ' + safeLabel(instance.slot),
              path: source + '.' + field,
              field
            });
          }
        }
        if (instanceSlotsSeen.has(instance.slot)) {
          push({ ...context, code: 'duplicate_slot', message: 'Duplicate instance slot entry: ' + safeLabel(instance.slot), path: source + '.slot', field: 'slot' });
        }
        if (instanceIdsSeen.has(instance.instanceId)) {
          push({ ...context, code: 'duplicate_instance_id', message: 'Duplicate instance entry id: ' + instance.instanceId, path: source + '.instanceId', field: 'instanceId' });
        }
        instanceSlotsSeen.add(instance.slot);
        instanceIdsSeen.add(instance.instanceId);
      });
      if (instanceSlotsSeen.size !== seenSlots.size) {
        push({
          code: 'missing_instance',
          message: 'Instance list must cover every slot in the plan',
          path: 'instances',
          field: 'instances'
        });
      }
    }
  }

  let serialized = '';
  try {
    serialized = JSON.stringify(plan);
  } catch {
    push({ code: 'invalid_instance_plan', message: 'Instance plan must be serializable', path: 'plan' });
  }
  if (serialized.includes('scopeKey') || (checkScopeKey && serialized.includes(scopeKey))) {
    push({ code: 'scope_key_leak', message: 'Instance plan must not include the runtime scopeKey', path: 'plan', field: 'plan' });
  }
  if (Array.isArray(plan.pages)) {
    for (const page of plan.pages) {
      if (page && page.page !== undefined && Array.isArray(page.urlAliases) && routes) {
        const route = routes.find(entry => entry.page === page.page);
        if (route && JSON.stringify(page.urlAliases) !== JSON.stringify(route.urlAliases)) {
          push({ code: 'route_alias_mismatch', message: 'Page aliases must match the static route allowlist', path: 'pages.' + page.page, page: page.page, field: 'urlAliases' });
        }
      }
    }
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    instanceIds: Object.freeze([...seenIds.keys()])
  });
}
