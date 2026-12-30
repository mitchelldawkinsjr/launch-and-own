// WS3-DEFINE module fixture format validator (hub #313, work thread #318).
//
// Pure validator + digest helpers for the agreed per-module fixture format.
// Fixtures cover all 14 WS2 module variants with fictional content, typed
// props, derived instance IDs, validated URL expectations and no assets.

import {
  MODULE_IDS,
  MODULE_VARIANT_INDEX,
  PRESETS,
  COLOR_MODES,
  DENSITY_MODES,
  PAGE_IDS,
  isValidScopeKey,
  isValidSlot,
  deriveInstanceId,
  validateInstanceId,
  resolveTokens,
  canonicalJson,
  sha256Hex
} from '../ws2-define/index.mjs';
import { CONTRACT_VERSION } from './contract.mjs';
import { MODULE_FIXTURE_FORMAT } from './contract.mjs';
import { validateModuleProps } from './props.mjs';
import { validateClassTokens, validateUrl, validateNoSecrets } from './safety.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });
const COLLECTION_FIELDS = MODULE_FIXTURE_FORMAT.collectionFields;
const CASE_FIELDS = MODULE_FIXTURE_FORMAT.caseFields;
const EXPECTED_FIELDS = MODULE_FIXTURE_FORMAT.expectedFields;
const CONTENT_SLOT = /^(index|about|services|contact):[0-9]{2}$/;

export const MODULE_FIXTURE_SCHEMA = MODULE_FIXTURE_FORMAT.schema;
export const MODULE_FIXTURE_VERSION = MODULE_FIXTURE_FORMAT.version;

export function validateModuleFixtureCase(entry, { path = 'case' } = {}) {
  const errors = [];
  const push = (code, fieldPath, message) => errors.push(error(code, path + (fieldPath ? '.' + fieldPath : ''), message));
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_module_fixture', path, 'Module fixture case must be an object')]) });
  }
  for (const key of Object.keys(entry)) {
    if (!CASE_FIELDS.includes(key)) push('unknown_fixture_field', key, 'Unknown module fixture field: ' + key);
  }
  for (const key of CASE_FIELDS) {
    if (!Object.hasOwn(entry, key)) push('missing_fixture_field', key, 'Missing module fixture field: ' + key);
  }
  if (typeof entry.id !== 'string' || !/^[a-z0-9][a-z0-9.-]{2,79}$/.test(entry.id)) {
    push('invalid_fixture_id', 'id', 'Fixture id must be a bounded lowercase identifier');
  }
  const variant = MODULE_VARIANT_INDEX[entry.moduleId];
  if (!variant) {
    push('unknown_module_id', 'moduleId', 'Unknown module id: ' + String(entry.moduleId));
  }
  const preset = Object.hasOwn(PRESETS, entry.preset) ? PRESETS[entry.preset] : null;
  if (!preset) push('unknown_preset', 'preset', 'Unknown fixture preset');
  if (preset && variant && !preset.supportedModuleIds.includes(entry.moduleId)) {
    push('module_not_supported_by_preset', 'moduleId', 'Preset ' + preset.id + ' does not support ' + entry.moduleId);
  }
  if (!COLOR_MODES.includes(entry.colorMode)) push('unsupported_color_mode', 'colorMode', 'Unsupported color mode');
  if (!DENSITY_MODES.includes(entry.density)) push('unsupported_density', 'density', 'Unsupported density');
  if (preset && COLOR_MODES.includes(entry.colorMode) && DENSITY_MODES.includes(entry.density)) {
    try {
      resolveTokens({ preset: entry.preset, colorMode: entry.colorMode, density: entry.density });
    } catch (caught) {
      push('token_resolution_failed', 'preset', caught.message);
    }
  }
  if (!isValidScopeKey(entry.scopeKey)) push('invalid_scope_key', 'scopeKey', 'Fixture scopeKey must be an opaque WS2 scope key');
  if (!isValidSlot(entry.slot)) push('invalid_slot', 'slot', 'Fixture slot must be a valid WS2 slot');
  if (variant) {
    if (variant.kind === 'shell') {
      if (entry.slot !== variant.family) push('slot_family_mismatch', 'slot', 'Shell fixture slot must equal family');
    } else if (!CONTENT_SLOT.test(entry.slot) || !PAGE_IDS.includes(entry.slot.split(':')[0])) {
      push('invalid_content_slot', 'slot', 'Content fixture slot must be <page>:<NN>');
    }
  }
  if (!validateInstanceId(entry.instanceId)) {
    push('invalid_instance_id', 'instanceId', 'Fixture instanceId must match lo-<12 hex>');
  } else if (variant && isValidScopeKey(entry.scopeKey) && isValidSlot(entry.slot)) {
    const derived = deriveInstanceId({ scopeKey: entry.scopeKey, slot: entry.slot, moduleId: entry.moduleId });
    if (entry.instanceId !== derived) push('instance_id_mismatch', 'instanceId', 'Fixture instanceId must equal deriveInstanceId(scopeKey, slot, moduleId)');
  }

  if (variant) {
    const propValidation = validateModuleProps(entry.moduleId, entry.props, { path: path + '.props' });
    for (const item of propValidation.errors) {
      errors.push(error(item.code, item.path, item.message));
    }
    if (entry.props && typeof entry.props === 'object' && !Array.isArray(entry.props)) {
      for (const key of Object.keys(entry.props)) {
        if (!variant.bindings.includes(key)) push('prop_not_bound', 'props.' + key, 'Prop is not bound to module family: ' + key);
      }
      if (typeof entry.props.contactEmail === 'string' && entry.props.contactEmail.trim() !== '' &&
        !entry.props.contactEmail.endsWith('.example')) {
        push('fixture_email_not_fictional', 'props.contactEmail', 'Fixture email must use a fictional .example domain');
      }
    }
  }

  const expected = entry.expected;
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) {
    push('invalid_fixture_expected', 'expected', 'Fixture expected must be an object');
  } else {
    for (const key of Object.keys(expected)) {
      if (!EXPECTED_FIELDS.includes(key)) push('unknown_expected_field', 'expected.' + key, 'Unknown fixture expected field: ' + key);
    }
    for (const key of EXPECTED_FIELDS) {
      if (!Object.hasOwn(expected, key)) push('missing_expected_field', 'expected.' + key, 'Missing fixture expected field: ' + key);
    }
    if (expected.slot !== entry.slot) push('expected_slot_mismatch', 'expected.slot', 'Expected slot must equal fixture slot');
    if (variant) {
      const expectedLandmark = variant.kind === 'shell'
        ? (variant.family === 'header' ? 'banner' : 'contentinfo')
        : 'region';
      if (expected.landmark !== expectedLandmark) {
        push('invalid_expected_landmark', 'expected.landmark', 'Expected landmark must be ' + expectedLandmark);
      }
      const expectedHeading = variant.kind === 'shell' ? null : variant.family === 'hero' ? 1 : 2;
      if (expected.headingLevel !== expectedHeading) {
        push('invalid_expected_heading', 'expected.headingLevel', 'Expected heading level must be ' + String(expectedHeading));
      }
    }
    const classValidation = validateClassTokens(expected.classes, { path: path + '.expected.classes', allowEmpty: false });
    for (const item of classValidation.errors) errors.push(error(item.code, item.path, item.message));
    if (Array.isArray(expected.urls)) {
      expected.urls.forEach((urlEntry, index) => {
        const urlPath = path + '.expected.urls[' + index + ']';
        if (!urlEntry || typeof urlEntry !== 'object' || Array.isArray(urlEntry)) {
          errors.push(error('invalid_expected_url', urlPath, 'Expected URL must be { value, kind }'));
          return;
        }
        for (const key of Object.keys(urlEntry)) {
          if (!['value', 'kind'].includes(key)) errors.push(error('unknown_expected_url_field', urlPath + '.' + key, 'Unknown URL entry field'));
        }
        if (!Object.hasOwn(urlEntry, 'value') || !Object.hasOwn(urlEntry, 'kind')) {
          errors.push(error('invalid_expected_url', urlPath, 'Expected URL requires value and kind'));
          return;
        }
        const checked = validateUrl(urlEntry.value, { kind: urlEntry.kind, path: urlPath });
        for (const item of checked.errors) errors.push(error(item.code, item.path, item.message));
      });
    } else {
      push('invalid_expected_urls', 'expected.urls', 'Expected urls must be an array');
    }
    if (!Array.isArray(expected.boundProps)) {
      push('invalid_bound_props', 'expected.boundProps', 'Expected boundProps must be an array');
    } else if (entry.props && typeof entry.props === 'object' && !Array.isArray(entry.props)) {
      const supplied = Object.keys(entry.props).sort();
      if ([...expected.boundProps].sort().join('|') !== supplied.join('|')) {
        push('bound_props_mismatch', 'expected.boundProps', 'Expected boundProps must equal supplied prop keys');
      }
    }
    if (!Array.isArray(expected.assets) || expected.assets.length !== 0) {
      push('fixture_assets_not_allowed', 'expected.assets', 'Fixture expected.assets must be [] while assets are disabled');
    }
  }
  for (const finding of validateNoSecrets(entry, { path }).errors) errors.push(finding);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validateModuleFixtureSet(document, { path = 'fixtureSet' } = {}) {
  const errors = [];
  const push = (code, fieldPath, message) => errors.push(error(code, path + (fieldPath ? '.' + fieldPath : ''), message));
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_module_fixture_set', path, 'Module fixture set must be an object')]) });
  }
  for (const key of Object.keys(document)) {
    if (!COLLECTION_FIELDS.includes(key)) push('unknown_fixture_set_field', key, 'Unknown fixture set field: ' + key);
  }
  for (const key of COLLECTION_FIELDS) {
    if (!Object.hasOwn(document, key)) push('missing_fixture_set_field', key, 'Missing fixture set field: ' + key);
  }
  if (document.v !== 1) push('invalid_fixture_set_version', 'v', 'Fixture set version must be 1');
  if (document.schema !== MODULE_FIXTURE_FORMAT.schema) push('invalid_fixture_set_schema', 'schema', 'Invalid fixture set schema');
  if (typeof document.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(document.recordedAt)) {
    push('invalid_fixture_set_date', 'recordedAt', 'Fixture set requires YYYY-MM-DD recordedAt');
  }
  if (!Array.isArray(document.cases)) {
    push('invalid_cases', 'cases', 'Fixture set cases must be an array');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (document.cases.length !== MODULE_IDS.length) {
    push('module_count_mismatch', 'cases', 'Fixture set must have one case per module variant (' + MODULE_IDS.length + ')');
  }
  const seenIds = new Set();
  const seenModules = new Set();
  document.cases.forEach((entry, index) => {
    const casePath = 'cases[' + index + ']';
    const validation = validateModuleFixtureCase(entry, { path: path + '.' + casePath });
    for (const item of validation.errors) errors.push(error(item.code, item.path, item.message));
    if (entry && typeof entry === 'object') {
      if (typeof entry.id === 'string') {
        if (seenIds.has(entry.id)) push('duplicate_fixture_id', casePath + '.id', 'Duplicate fixture id: ' + entry.id);
        seenIds.add(entry.id);
      }
      if (typeof entry.moduleId === 'string') {
        if (seenModules.has(entry.moduleId)) push('duplicate_fixture_module', casePath + '.moduleId', 'Duplicate fixture module: ' + entry.moduleId);
        seenModules.add(entry.moduleId);
      }
    }
  });
  for (const moduleId of MODULE_IDS) {
    if (!seenModules.has(moduleId)) push('missing_module_fixture', 'cases', 'Missing fixture case for module ' + moduleId);
  }
  for (const finding of validateNoSecrets(document, { path }).errors) errors.push(finding);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function moduleFixtureSetDigest(document) {
  return sha256Hex(canonicalJson(document));
}

export const MODULE_FIXTURE_METADATA = Object.freeze({
  schema: MODULE_FIXTURE_SCHEMA,
  version: MODULE_FIXTURE_VERSION,
  contractVersion: CONTRACT_VERSION,
  caseCount: MODULE_IDS.length
});
