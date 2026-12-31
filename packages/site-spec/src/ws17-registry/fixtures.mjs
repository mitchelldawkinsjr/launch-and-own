// WS17 both-preset module fixture validation (M3 hub #313, work thread #361).
//
// Validates the reconciled 70-case fixture set (35 variants x fieldnote/signal)
// against each registered WS5 descriptor prop schema and the owning slice
// validator, plus declared content dependencies and coverage. Pure ESM.

import {
  WS17_FIXTURE_SCHEMA,
  WS17_FIXTURE_VERSION,
  WS17_PRESET_APPEARANCES,
  WS17_TOTAL_VARIANT_COUNT
} from './contract.mjs';
import {
  WS17_VARIANT_IDS,
  WS17_VARIANT_SET,
  getWs17Descriptor,
  validateWs17ModuleProps
} from './registry.mjs';

const TOP_LEVEL_FIELDS = Object.freeze(['schema', 'version', 'cases']);
const CASE_FIELDS = Object.freeze(['id', 'moduleId', 'preset', 'colorMode', 'density', 'props', 'note']);
const CASE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,79}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function fixtureError(code, path, message, moduleId = null) {
  return Object.freeze({
    code,
    path,
    message,
    moduleId: WS17_VARIANT_SET.has(moduleId) ? moduleId : null
  });
}

function valuePresent(value) {
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateWs17ModuleFixtures(fixtureSet) {
  const errors = [];
  const push = (code, path, message, moduleId = null) => {
    errors.push(fixtureError(code, path, message, moduleId));
  };
  if (!isPlainObject(fixtureSet)) {
    push('invalid_module_fixtures', '$', 'WS17 module fixtures must be an object');
    return finalize(errors, [], { schema: null, version: null });
  }
  for (const key of Object.keys(fixtureSet)) {
    if (!TOP_LEVEL_FIELDS.includes(key)) {
      push('unknown_module_fixture_field', '$', 'Unknown WS17 module fixture field');
    }
  }
  if (fixtureSet.schema !== WS17_FIXTURE_SCHEMA) {
    push('invalid_module_fixture_schema', 'schema', 'Module fixtures require schema ' + WS17_FIXTURE_SCHEMA);
  }
  if (fixtureSet.version !== WS17_FIXTURE_VERSION) {
    push('module_fixture_version_unsupported', 'version', 'Module fixtures require version ' + WS17_FIXTURE_VERSION);
  }
  if (!Array.isArray(fixtureSet.cases) || fixtureSet.cases.length === 0) {
    push('module_fixture_cases_required', 'cases', 'Module fixtures require a non-empty cases array');
    return finalize(errors, [], fixtureSet);
  }
  const expectedByPreset = Object.fromEntries(WS17_PRESET_APPEARANCES.map(entry => [entry.preset, entry]));
  const seenCaseIds = new Set();
  const countsByVariant = Object.fromEntries(WS17_VARIANT_IDS.map(id => [id, 0]));
  const presetsByVariant = Object.fromEntries(WS17_VARIANT_IDS.map(id => [id, new Set()]));
  const countsByPreset = Object.fromEntries(WS17_PRESET_APPEARANCES.map(entry => [entry.preset, 0]));
  const sanitizedCases = [];

  fixtureSet.cases.forEach((entry, index) => {
    const path = 'cases[' + index + ']';
    if (!isPlainObject(entry)) {
      push('invalid_fixture_case', path, 'Fixture case must be an object');
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!CASE_FIELDS.includes(key)) {
        push('unknown_module_fixture_case_field', path, 'Unknown fixture case field');
      }
    }
    const moduleId = typeof entry.moduleId === 'string' ? entry.moduleId : null;
    if (typeof entry.id !== 'string' || !CASE_ID_PATTERN.test(entry.id)) {
      push('invalid_fixture_id', path + '.id', 'Fixture case id must be a bounded lowercase identifier', moduleId);
    } else if (seenCaseIds.has(entry.id)) {
      push('duplicate_fixture_id', path + '.id', 'Duplicate fixture case id', moduleId);
    } else {
      seenCaseIds.add(entry.id);
    }
    if (!moduleId || !WS17_VARIANT_SET.has(moduleId)) {
      push('unknown_module_id', path + '.moduleId', 'Fixture case references an unregistered module id', moduleId);
      return;
    }
    if (entry.note !== undefined && (typeof entry.note !== 'string' || entry.note.length > 240)) {
      push('invalid_fixture_note', path + '.note', 'Fixture note must be a short string', moduleId);
    }
    const expectedAppearance = expectedByPreset[entry.preset];
    if (!expectedAppearance) {
      push('invalid_fixture_preset', path + '.preset', 'Fixture preset must be fieldnote or signal', moduleId);
      return;
    }
    if (entry.colorMode !== expectedAppearance.colorMode || entry.density !== expectedAppearance.density) {
      push(
        'fixture_appearance_mismatch',
        path,
        'Fixture for ' + entry.preset + ' must use colorMode ' + expectedAppearance.colorMode +
          ' and density ' + expectedAppearance.density,
        moduleId
      );
    }
    const descriptor = getWs17Descriptor(moduleId);
    if (!isPlainObject(entry.props)) {
      push('fixture_props_invalid_type', path + '.props', 'Fixture props must be an object', moduleId);
      return;
    }
    const propsCheck = validateWs17ModuleProps(moduleId, entry.props, {
      path: path + '.props',
      context: { moduleId, page: 'index', layout: 'multi-page' }
    });
    if (!propsCheck.ok) {
      for (const validationError of propsCheck.errors) {
        // Slice validator paths and messages can quote rejected prop names, so only the code is reported.
        push(validationError.code, path + '.props', 'Fixture props failed validation', moduleId);
      }
    }
    for (const fieldName of descriptor.requires.contentFields ?? []) {
      const supplied = Object.hasOwn(entry.props, fieldName) ? entry.props[fieldName] : undefined;
      if (!valuePresent(supplied)) {
        push(
          'missing_declared_content_field',
          path + '.props.' + fieldName,
          'Fixture must supply declared content dependency ' + fieldName + ' for ' + moduleId,
          moduleId
        );
      }
    }
    countsByVariant[moduleId] += 1;
    presetsByVariant[moduleId].add(entry.preset);
    countsByPreset[entry.preset] += 1;
    sanitizedCases.push(Object.freeze({
      id: typeof entry.id === 'string' ? entry.id : null,
      moduleId,
      preset: entry.preset,
      colorMode: expectedAppearance.colorMode,
      density: expectedAppearance.density,
      props: entry.props,
      index
    }));
  });

  for (const id of WS17_VARIANT_IDS) {
    if ((countsByVariant[id] ?? 0) < 2) {
      push('missing_variant_fixture', 'cases', 'Every variant requires fixture cases for both presets: ' + id, id);
    }
    for (const preset of ['fieldnote', 'signal']) {
      if (!presetsByVariant[id].has(preset)) {
        push('missing_preset_fixture', 'cases', 'Variant ' + id + ' is missing its ' + preset + ' fixture', id);
      }
    }
  }

  return finalize(errors, sanitizedCases, fixtureSet, {
    countsByVariant,
    countsByPreset,
    expectedVariants: WS17_TOTAL_VARIANT_COUNT,
    expectedCases: WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length
  });
}

function finalize(errors, sanitizedCases, header, extra = {}) {
  const countsByVariant = extra.countsByVariant ?? {};
  const countsByPreset = extra.countsByPreset ?? {};
  const includeCases = errors.length === 0 && Array.isArray(sanitizedCases);
  return Object.freeze({
    // Only recognized header constants are echoed; anything else is rejected input.
    schema: header.schema === WS17_FIXTURE_SCHEMA ? WS17_FIXTURE_SCHEMA : null,
    version: header.version === WS17_FIXTURE_VERSION ? WS17_FIXTURE_VERSION : null,
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    caseCount: Array.isArray(sanitizedCases) ? sanitizedCases.length : 0,
    expectedCaseCount: extra.expectedCases ?? WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length,
    countsByVariant: Object.freeze({ ...countsByVariant }),
    countsByPreset: Object.freeze({ ...countsByPreset }),
    cases: Object.freeze(includeCases ? [...sanitizedCases] : [])
  });
}

export function fixtureCaseCounts(fixtureSet) {
  const counts = Object.fromEntries(WS17_VARIANT_IDS.map(id => [id, 0]));
  if (!isPlainObject(fixtureSet) || !Array.isArray(fixtureSet.cases)) return Object.freeze(counts);
  for (const entry of fixtureSet.cases) {
    if (entry && typeof entry.moduleId === 'string' && Object.hasOwn(counts, entry.moduleId)) {
      counts[entry.moduleId] += 1;
    }
  }
  return Object.freeze(counts);
}

export function fixtureCasesForVariant(fixtureSet, moduleId) {
  if (!isPlainObject(fixtureSet) || !Array.isArray(fixtureSet.cases)) return Object.freeze([]);
  return Object.freeze(fixtureSet.cases.filter(entry => entry && entry.moduleId === moduleId));
}
