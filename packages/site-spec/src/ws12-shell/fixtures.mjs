// WS12 fixture validation helpers (M3 hub #313, work thread #356).
//
// Pure validation for the two full WS12 fixture specs and the per-variant
// fixture set. Fixtures use fictional businesses and no secrets or PII.
// No Node built-ins, filesystem, network or callbacks.

import {
  canonicalJson,
  deriveInstanceId,
  isValidScopeKey,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  ALLOWED_CLASSES,
  validateClassTokens,
  validateNoSecrets,
  validateUrl
} from '../../../../src/ws3-define/index.mjs';
import {
  WS12_FIXTURE_SCHEMA,
  WS12_FIXTURE_VERSION,
  WS12_VARIANT_IDS,
  WS12_VARIANTS
} from './contract.mjs';
import { validateWs12ModuleProps } from './descriptors.mjs';
import { validateWs12Spec } from './validation.mjs';

function makeFixtureError(code, path, message) {
  return Object.freeze({ code, path, message });
}

export function validateWs12FixtureSpec(spec, {
  expectedPreset = null,
  expectedColorMode = null,
  expectedDensity = null,
  expectedModules = null,
  scopeKey = 'site:ws12-fixture-check'
} = {}) {
  const errors = [];
  const validation = validateWs12Spec(spec, { scopeKey });
  if (!validation.ok) {
    for (const entry of validation.errors) {
      errors.push(makeFixtureError(entry.code, entry.path ?? 'spec', entry.message));
    }
    return Object.freeze({ ok: false, errors: Object.freeze(errors), validation });
  }
  if (validation.specVersion !== 2 || validation.mode !== 'typed-validated') {
    errors.push(makeFixtureError('fixture_not_v2', 'spec.version', 'Fixture must be an explicit version:2 typed spec'));
  }
  const normalized = validation.normalized;
  if (expectedPreset !== null && normalized.preset !== expectedPreset) {
    errors.push(makeFixtureError('fixture_preset_mismatch', 'spec.preset', 'Fixture preset must be ' + expectedPreset));
  }
  if (expectedColorMode !== null && normalized.colorMode !== expectedColorMode) {
    errors.push(makeFixtureError('fixture_color_mode_mismatch', 'spec.colorMode', 'Fixture colorMode must be ' + expectedColorMode));
  }
  if (expectedDensity !== null && normalized.density !== expectedDensity) {
    errors.push(makeFixtureError('fixture_density_mismatch', 'spec.density', 'Fixture density must be ' + expectedDensity));
  }
  const ids = [...new Set(normalized.modules.map(entry => entry.id))].sort();
  if (expectedModules !== null) {
    const expectedIds = [...new Set(expectedModules)].sort();
    if (JSON.stringify(ids) !== JSON.stringify(expectedIds)) {
      errors.push(makeFixtureError(
        'fixture_module_scope_mismatch',
        'spec.modules',
        'Fixture must use exactly: ' + expectedIds.join(', ')
      ));
    }
  } else if (ids.length === 0 || ids.some(id => !WS12_VARIANT_IDS.includes(id))) {
    errors.push(makeFixtureError(
      'fixture_module_scope_mismatch',
      'spec.modules',
      'Fixture must use only WS12 variants: ' + WS12_VARIANT_IDS.join(', ')
    ));
  }
  for (const entry of validateNoSecrets(spec, { path: 'spec' }).errors) {
    errors.push(makeFixtureError(entry.code, entry.path, entry.message));
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    validation
  });
}

export function validateWs12ModuleFixtureSet(doc) {
  const errors = [];
  const push = (code, path, message) => errors.push(makeFixtureError(code, path, message));
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([makeFixtureError('invalid_fixture_set', '', 'Fixture set must be an object')])
    });
  }
  const allowedTop = ['schema', 'version', 'recordedAt', 'cases'];
  for (const key of Object.keys(doc)) {
    if (!allowedTop.includes(key)) push('unknown_fixture_field', key, 'Unknown fixture set field: ' + key);
  }
  for (const key of allowedTop) {
    if (!Object.hasOwn(doc, key)) push('missing_fixture_field', key, 'Fixture set is missing field: ' + key);
  }
  if (doc.schema !== WS12_FIXTURE_SCHEMA) push('invalid_fixture_schema', 'schema', 'Invalid WS12 fixture schema');
  if (doc.version !== WS12_FIXTURE_VERSION) push('invalid_fixture_version', 'version', 'Unsupported WS12 fixture version');
  if (typeof doc.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.recordedAt)) {
    push('invalid_recorded_at', 'recordedAt', 'recordedAt must be YYYY-MM-DD');
  }
  if (!Array.isArray(doc.cases)) {
    push('invalid_cases', 'cases', 'Fixture cases must be an array');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (doc.cases.length !== WS12_VARIANT_IDS.length) {
    push('fixture_case_count_mismatch', 'cases', 'Fixture set must contain exactly one case per WS12 variant');
  }
  const seenIds = new Set();
  const seenModules = new Set();
  const allowedClasses = new Set(ALLOWED_CLASSES);
  doc.cases.forEach((entry, index) => {
    const path = 'cases[' + index + ']';
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      push('invalid_case', path, 'Fixture case must be an object');
      return;
    }
    const allowedKeys = [
      'id', 'moduleId', 'preset', 'colorMode', 'density', 'scopeKey',
      'slot', 'instanceId', 'props', 'expected'
    ];
    for (const key of Object.keys(entry)) {
      if (!allowedKeys.includes(key)) push('unknown_case_field', path + '.' + key, 'Unknown fixture case field: ' + key);
    }
    if (typeof entry.id !== 'string' || entry.id.length === 0) push('invalid_case_id', path + '.id', 'Fixture case id is required');
    else if (seenIds.has(entry.id)) push('duplicate_case_id', path + '.id', 'Duplicate fixture case id');
    else seenIds.add(entry.id);

    const moduleId = entry.moduleId;
    if (!WS12_VARIANT_IDS.includes(moduleId)) {
      push('unknown_fixture_module', path + '.moduleId', 'Fixture module must be a WS12 variant');
      return;
    }
    if (seenModules.has(moduleId)) push('duplicate_fixture_module', path + '.moduleId', 'Duplicate fixture case for module');
    seenModules.add(moduleId);

    if (!['fieldnote', 'signal'].includes(entry.preset)) {
      push('invalid_fixture_preset', path + '.preset', 'Fixture preset must be fieldnote or signal');
    }
    if (!['light', 'dark'].includes(entry.colorMode)) {
      push('invalid_fixture_color_mode', path + '.colorMode', 'Fixture colorMode must be light or dark');
    }
    if (!['comfortable', 'compact'].includes(entry.density)) {
      push('invalid_fixture_density', path + '.density', 'Fixture density must be comfortable or compact');
    }
    if (!isValidScopeKey(entry.scopeKey)) {
      push('invalid_fixture_scope', path + '.scopeKey', 'Fixture scopeKey must be an opaque lowercase identifier');
    }
    if (typeof entry.slot !== 'string' || entry.slot.length === 0) {
      push('invalid_fixture_slot', path + '.slot', 'Fixture slot is required');
    }
    let derived = null;
    if (isValidScopeKey(entry.scopeKey) && typeof entry.slot === 'string' && typeof moduleId === 'string') {
      try {
        derived = deriveInstanceId({ scopeKey: entry.scopeKey, slot: entry.slot, moduleId });
      } catch {
        derived = null;
      }
    }
    if (!derived || entry.instanceId !== derived) {
      push('fixture_instance_mismatch', path + '.instanceId', 'Fixture instanceId must equal deriveInstanceId(scopeKey, slot, moduleId)');
    }
    if (!entry.props || typeof entry.props !== 'object' || Array.isArray(entry.props)) {
      push('invalid_fixture_props', path + '.props', 'Fixture props must be an object');
    } else {
      const checked = validateWs12ModuleProps(moduleId, entry.props, {
        path: path + '.props',
        context: { moduleIndex: index, moduleId, page: 'index' }
      });
      for (const error of checked.errors) push(error.code, error.path ?? path + '.props', error.message);
    }
    const expected = entry.expected;
    if (!expected || typeof expected !== 'object' || Array.isArray(expected)) {
      push('invalid_fixture_expected', path + '.expected', 'Fixture expected summary must be an object');
    } else {
      const expectedKeys = ['tag', 'slot', 'landmark', 'headingLevel', 'classes', 'urls', 'boundProps', 'mediaStrategy'];
      for (const key of Object.keys(expected)) {
        if (!expectedKeys.includes(key)) push('unknown_expected_field', path + '.expected.' + key, 'Unknown expected field: ' + key);
      }
      const meta = WS12_VARIANTS[moduleId];
      const expectedTag = meta.kind === 'shell'
        ? (meta.shellSlot === 'header' ? 'header' : 'footer')
        : 'section';
      if (expected.tag !== expectedTag) {
        push('fixture_tag_mismatch', path + '.expected.tag', 'Fixture expected tag must be ' + expectedTag);
      }
      if (expected.slot !== entry.slot) {
        push('fixture_slot_mismatch', path + '.expected.slot', 'Fixture expected slot must match case slot');
      }
      const expectedLandmark = meta.kind === 'shell'
        ? (meta.shellSlot === 'header' ? 'banner' : 'contentinfo')
        : 'region';
      if (expected.landmark !== expectedLandmark) {
        push('fixture_landmark_mismatch', path + '.expected.landmark', 'Fixture expected landmark must be ' + expectedLandmark);
      }
      const expectedHeading = meta.family === 'hero' ? 1 : null;
      if (expected.headingLevel !== expectedHeading) {
        push('fixture_heading_mismatch', path + '.expected.headingLevel', 'Fixture expected headingLevel must be ' + String(expectedHeading));
      }
      const classCheck = validateClassTokens(expected.classes, { path: path + '.expected.classes' });
      if (!classCheck.ok) {
        push('fixture_classes_invalid', path + '.expected.classes', 'Fixture classes must be a non-empty allowlisted class list');
      } else if (!meta.classes.every(cls => expected.classes.includes(cls))) {
        push('fixture_variant_classes_missing', path + '.expected.classes', 'Fixture classes must include the variant classes');
      }
      if (!Array.isArray(expected.urls)) {
        push('fixture_urls_invalid', path + '.expected.urls', 'Fixture urls must be an array of { href, kind } entries');
      } else {
        expected.urls.forEach((item, urlIndex) => {
          if (!item || typeof item.href !== 'string' || typeof item.kind !== 'string') {
            push('fixture_urls_invalid', path + '.expected.urls[' + urlIndex + ']', 'Fixture url must be a { href, kind } entry');
            return;
          }
          const checkedUrl = validateUrl(item.href, { kind: item.kind, path: path + '.expected.urls[' + urlIndex + ']' });
          if (!checkedUrl.ok) {
            push('fixture_url_invalid', path + '.expected.urls[' + urlIndex + ']', 'Fixture url failed validation: ' + checkedUrl.errors.map(entry => entry.code).join(', '));
          }
        });
      }
      if (!Array.isArray(expected.boundProps) ||
        JSON.stringify([...new Set(expected.boundProps)].sort()) !== JSON.stringify(Object.keys(entry.props ?? {}).sort())) {
        push('fixture_bound_props_mismatch', path + '.expected.boundProps', 'Fixture boundProps must equal supplied prop keys');
      }
      if (expected.mediaStrategy !== meta.mediaStrategy) {
        push('fixture_media_strategy_mismatch', path + '.expected.mediaStrategy', 'Fixture mediaStrategy must be ' + meta.mediaStrategy);
      }
      for (const key of expectedKeys) {
        if (!Object.hasOwn(expected, key)) push('missing_expected_field', path + '.expected', 'Fixture expected is missing ' + key);
      }
      for (const cls of expected.classes ?? []) {
        if (!allowedClasses.has(cls)) {
          push('fixture_class_not_allowlisted', path + '.expected.classes', 'Class is not allowlisted: ' + cls);
        }
      }
    }
  });
  for (const moduleId of WS12_VARIANT_IDS) {
    if (!seenModules.has(moduleId)) {
      push('missing_fixture_module', 'cases', 'Fixture set is missing a case for ' + moduleId);
    }
  }
  for (const entry of validateNoSecrets(doc, { path: 'fixtureSet' }).errors) {
    push(entry.code, entry.path, entry.message);
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function ws12ModuleFixtureSetDigest(doc) {
  return sha256Hex(canonicalJson(doc));
}
