// WS32 original-design review (M6 hub #313, work thread #421).
//
// Pure ESM. Compares the exact WS31 artifact against the live original
// M0/M2/M3/M4 design contracts: WS2 presets/tokens, WS4 design system, WS11
// final appearance direction, WS17 catalog, WS18 industry preset designs and
// WS29 route-preset expectations. No Node built-ins, network, provider calls
// or file writes live here.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import * as ws2 from '../../../../src/ws2-define/index.mjs';
import * as ws4 from '../../design-system/index.mjs';
import * as ws11 from '../ws11-confirm/index.mjs';
import {
  WS17_FAMILY_IDS,
  WS17_REGISTRY_ID,
  WS17_VARIANT_IDS
} from '../ws17-registry/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import {
  WS29_ROUTE_FIXTURES,
  WS29_VERTICAL_PRESETS
} from '../ws29-integration/contract.js';
import { canonicalJson, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  WS32_DESIGN_CHECK_IDS,
  WS32_DESIGN_REVIEW_SCHEMA,
  WS32_DESIGN_REVIEW_VERSION
} from './contract.js';

const clone = value => JSON.parse(JSON.stringify(value));
const isHex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isNonEmptyString = value => typeof value === 'string' && value.trim().length > 0;
const FORBIDDEN_PREVIEW_HTML = /<(?:script|iframe|form)\b|launch-and-own/iu;

function toCssTokenName(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/\./g, '-')
    .toLowerCase();
}

function checkRow(id, ok, detail) {
  return { id, ok: ok === true, detail: detail ?? null };
}

export function buildOriginalDesignFacts() {
  const presetIds = [...ws2.PRESET_IDS];
  const presets = {};
  for (const id of presetIds) {
    const preset = ws2.PRESETS[id];
    presets[id] = clone({
      id: preset.id,
      name: preset.name,
      direction: preset.direction,
      keywords: preset.keywords,
      signatureMoves: preset.signatureMoves,
      avoid: preset.avoid,
      defaultColorMode: preset.defaultColorMode,
      defaultDensity: preset.defaultDensity,
      supportedModuleIds: preset.supportedModuleIds,
      defaultModules: preset.defaultModules,
      palettes: preset.palettes,
      tokens: preset.tokens
    });
  }
  const industryPresets = ws18.WS18_INDUSTRY_PRESETS.map(preset => ({
    id: preset.id,
    label: preset.label,
    layout: preset.layout,
    shell: [...preset.shell],
    primaryCtaModule: preset.primaryCtaModule,
    origin: preset.origin,
    fixturePath: 'packages/site-spec/src/ws18-industry/' + preset.fixture
  }));
  return {
    sources: [
      'WS2-DEFINE@1',
      'WS4-DESIGN-SYSTEM@1',
      'WS11-APPEARANCE@1',
      'WS17-REGISTRY@1',
      'WS18-INDUSTRY@1',
      'WS19-MULTI@1'
    ],
    presets: {
      ids: presetIds,
      colorModes: [...ws2.COLOR_MODES],
      densityModes: [...ws2.DENSITY_MODES],
      tokenCount: ws2.TOKEN_NAMES.length,
      tokenNames: [...ws2.TOKEN_NAMES],
      definitions: presets
    },
    designSystem: {
      version: ws4.DESIGN_SYSTEM_VERSION,
      schema: ws4.DESIGN_SYSTEM_SCHEMA,
      presetIds: [...ws4.PRESET_IDS],
      appearancePresetIds: Object.keys(ws4.APPEARANCE_PRESETS).sort(),
      tokenCount: ws4.DESIGN_TOKEN_NAMES.length,
      tokenNames: [...ws4.DESIGN_TOKEN_NAMES],
      appearanceDirections: Object.fromEntries(
        Object.entries(ws4.APPEARANCE_PRESETS).map(([id, preset]) => [id, preset.direction]))
    },
    appearanceDirection: clone(ws11.WS11_APPEARANCE_DIRECTION),
    catalog: {
      registryId: WS17_REGISTRY_ID,
      variantCount: WS17_VARIANT_IDS.length,
      familyCount: WS17_FAMILY_IDS.length,
      variantIds: [...WS17_VARIANT_IDS],
      familyIds: [...WS17_FAMILY_IDS]
    },
    industryPresets,
    verticalPresetExpectations: WS29_VERTICAL_PRESETS.map(entry => ({
      id: entry.id,
      layout: entry.layout,
      preset: entry.preset,
      colorMode: entry.colorMode,
      density: entry.density,
      pageCount: entry.pageCount,
      routePaths: [...entry.routePaths]
    })),
    routeFixtures: WS29_ROUTE_FIXTURES.map(entry => ({
      id: entry.id,
      layout: entry.layout,
      preset: entry.preset,
      colorMode: entry.colorMode,
      density: entry.density,
      pageCount: entry.pageCount,
      fileCount: entry.fileCount,
      routes: [...entry.routes]
    }))
  };
}

export function computeOriginalDesignDigest(facts) {
  return sha256Hex(canonicalJson(facts));
}

function reviewLiveContracts(facts) {
  const presetIds = facts.presets.ids;
  const appearanceIds = [...presetIds].sort();
  const designPresetIds = [...facts.designSystem.presetIds].sort();
  const appearanceDirectionIds = Object.keys(facts.appearanceDirection?.presetDirections ?? {}).sort();
  const tokensMatch = canonicalJson([...facts.presets.tokenNames].sort()) ===
    canonicalJson([...facts.designSystem.tokenNames].sort());
  const directionsMatch = presetIds.every(id =>
    facts.presets.definitions[id].direction === facts.designSystem.appearanceDirections[id]);
  const defaultsMatch = presetIds.every(id => {
    const direction = facts.appearanceDirection?.presetDirections?.[id];
    const preset = facts.presets.definitions[id];
    return direction &&
      direction.defaultColorMode === preset.defaultColorMode &&
      direction.defaultDensity === preset.defaultDensity;
  });
  const industryIds = new Set(facts.industryPresets.map(entry => entry.id));
  const validModes = presetIds.every(id => {
    const preset = facts.presets.definitions[id];
    return facts.presets.colorModes.every(mode => isNonEmptyString(preset.palettes?.[mode]?.['surface.page'])) &&
      facts.presets.densityModes.includes(preset.defaultDensity) &&
      facts.presets.colorModes.includes(preset.defaultColorMode);
  });
  const ok = isNonEmptyString(facts.catalog.registryId) &&
    facts.catalog.variantCount === 35 &&
    facts.catalog.familyCount === 18 &&
    facts.catalog.variantIds.length === 35 &&
    new Set(facts.catalog.variantIds).size === 35 &&
    presetIds.length === 2 &&
    canonicalJson(presetIds) === canonicalJson(['fieldnote', 'signal']) &&
    facts.presets.colorModes.length === 2 &&
    facts.presets.densityModes.length === 2 &&
    facts.presets.tokenCount === 63 &&
    facts.designSystem.tokenCount === 63 &&
    tokensMatch &&
    canonicalJson(designPresetIds) === canonicalJson(appearanceIds) &&
    canonicalJson(appearanceDirectionIds) === canonicalJson(appearanceIds) &&
    directionsMatch &&
    defaultsMatch &&
    validModes &&
    facts.designSystem.appearancePresetIds.length === 2 &&
    facts.industryPresets.length === 4 &&
    industryIds.size === 4 &&
    facts.appearanceDirection?.schema === 'launch-and-own/ws11-appearance-direction' &&
    facts.appearanceDirection?.status === 'final-original-appearance-direction-for-M3';
  return checkRow('original-presets-and-tokens-live', ok, {
    presetIds,
    tokenCount: facts.presets.tokenCount,
    designSystemTokenCount: facts.designSystem.tokenCount,
    catalogVariantCount: facts.catalog.variantCount,
    catalogFamilyCount: facts.catalog.familyCount,
    industryPresetIds: [...industryIds],
    tokensMatch,
    directionsMatch,
    defaultsMatch
  });
}

function reviewRegistryCatalog(handoff, facts) {
  const catalog = handoff?.registry?.catalog;
  const validModes = entry =>
    isPlainObject(entry) &&
    facts.presets.ids.includes(entry.preset) &&
    facts.presets.colorModes.includes(entry.colorMode) &&
    facts.presets.densityModes.includes(entry.density);
  const expectedIndustry = facts.industryPresets;
  const actualIndustry = Array.isArray(catalog?.industryPresets) ? catalog.industryPresets : [];
  const industryMatch =
    actualIndustry.length === expectedIndustry.length &&
    expectedIndustry.every((expected, index) => {
      const actual = actualIndustry[index];
      return isPlainObject(actual) &&
        actual.id === expected.id &&
        actual.label === expected.label &&
        actual.layout === expected.layout &&
        canonicalJson(actual.shell) === canonicalJson(expected.shell) &&
        actual.primaryCtaModule === expected.primaryCtaModule &&
        actual.origin === expected.origin &&
        actual.fixturePath === expected.fixturePath;
    });
  const expectedVertical = facts.verticalPresetExpectations;
  const actualVertical = Array.isArray(catalog?.verticalPresetExpectations)
    ? catalog.verticalPresetExpectations
    : [];
  const verticalMatch =
    actualVertical.length === expectedVertical.length &&
    expectedVertical.every((expected, index) => {
      const actual = actualVertical[index];
      return isPlainObject(actual) &&
        actual.id === expected.id &&
        actual.layout === expected.layout &&
        actual.preset === expected.preset &&
        actual.colorMode === expected.colorMode &&
        actual.density === expected.density &&
        actual.pageCount === expected.pageCount &&
        canonicalJson(actual.routePaths) === canonicalJson(expected.routePaths) &&
        validModes(actual);
    });
  const expectedRoutes = facts.routeFixtures;
  const actualRoutes = Array.isArray(catalog?.routeFixtures) ? catalog.routeFixtures : [];
  const routeMatch =
    actualRoutes.length === expectedRoutes.length &&
    expectedRoutes.every((expected, index) => {
      const actual = actualRoutes[index];
      return isPlainObject(actual) &&
        actual.id === expected.id &&
        actual.layout === expected.layout &&
        actual.preset === expected.preset &&
        actual.colorMode === expected.colorMode &&
        actual.density === expected.density &&
        actual.pageCount === expected.pageCount &&
        actual.fileCount === expected.fileCount &&
        canonicalJson(actual.routes) === canonicalJson(expected.routes) &&
        validModes(actual);
    });
  const ok =
    isPlainObject(catalog) &&
    catalog.variantCount === facts.catalog.variantCount &&
    catalog.familyCount === facts.catalog.familyCount &&
    canonicalJson(catalog.variantIds) === canonicalJson(facts.catalog.variantIds) &&
    canonicalJson(catalog.familyIds) === canonicalJson(facts.catalog.familyIds) &&
    catalog.defaultRegistryCount === 14 &&
    industryMatch &&
    verticalMatch &&
    routeMatch;
  return checkRow('registry-catalog-matches-original-designs', ok, {
    variantCount: catalog?.variantCount ?? null,
    familyCount: catalog?.familyCount ?? null,
    defaultRegistryCount: catalog?.defaultRegistryCount ?? null,
    industryMatch,
    verticalMatch,
    routeMatch
  });
}

function reviewPreviewTokens(handoff, facts) {
  const preview = handoff?.previewExample;
  const files = Array.isArray(preview?.files) ? preview.files : [];
  const content = files.map(file => typeof file?.content === 'string' ? file.content : '').join('\n');
  const preset = facts.presets.definitions[preview?.preset];
  const palette = preset?.palettes?.[preview?.colorMode];
  const tokens = preset?.tokens;
  const expectedLines = [];
  if (isPlainObject(palette)) {
    for (const [name, value] of Object.entries(palette)) {
      expectedLines.push({ name, line: '--lo-' + toCssTokenName(name) + ': ' + value + ';' });
    }
  }
  if (isPlainObject(tokens)) {
    for (const [name, value] of Object.entries(tokens)) {
      expectedLines.push({ name, line: '--lo-' + toCssTokenName(name) + ': ' + value + ';' });
    }
  }
  const missing = expectedLines.filter(entry => !content.includes(entry.line)).map(entry => entry.name);
  const forbidden = files.some(file =>
    typeof file?.content === 'string' && FORBIDDEN_PREVIEW_HTML.test(file.content));
  const hasScopedStyle = files.some(file =>
    typeof file?.content === 'string' && /data-lo-scope="[^"]+"/u.test(file.content) &&
    file.content.includes('--lo-surface-page:'));
  const validSelection = Boolean(preset) &&
    facts.presets.colorModes.includes(preview?.colorMode) &&
    facts.presets.densityModes.includes(preview?.density) &&
    ['single-page', 'multi-page'].includes(preview?.layout);
  const ok = isPlainObject(preview) &&
    validSelection &&
    files.length > 0 &&
    expectedLines.length >= 40 &&
    missing.length === 0 &&
    !forbidden &&
    hasScopedStyle &&
    preview.verified === true &&
    preview.previewOnly === true &&
    preview.approvalRecorded === false &&
    preview.publication === false;
  return checkRow('preview-uses-original-design-tokens', ok, {
    preset: preview?.preset ?? null,
    colorMode: preview?.colorMode ?? null,
    density: preview?.density ?? null,
    layout: preview?.layout ?? null,
    expectedTokenLineCount: expectedLines.length,
    missingTokenLines: missing.slice(0, 10),
    missingTokenLineCount: missing.length,
    forbiddenMarkup: forbidden,
    hasScopedStyle
  });
}

function reviewIndustryEvidence(handoff, facts) {
  const ws29 = handoff?.evidence?.ws29;
  const actualPresets = Array.isArray(ws29?.verticalPresets) ? ws29.verticalPresets : [];
  const expected = facts.verticalPresetExpectations;
  const presetsMatch = actualPresets.length === 5 &&
    expected.every((expectedPreset, index) => {
      const actual = actualPresets[index];
      return isPlainObject(actual) &&
        actual.id === expectedPreset.id &&
        actual.layout === expectedPreset.layout &&
        actual.pageCount === expectedPreset.pageCount &&
        isHex64(actual.specDigest) &&
        isHex64(actual.approvalDigest);
    }) &&
    actualPresets[4]?.id === 'nonprofit-repeated' &&
    actualPresets[4]?.layout === 'single-page' &&
    actualPresets[4]?.pageCount === 1;
  const actualRoutes = Array.isArray(ws29?.routes) ? ws29.routes : [];
  const expectedRoutes = facts.routeFixtures;
  const routesMatch = actualRoutes.length === expectedRoutes.length &&
    expectedRoutes.every((expectedRoute, index) => {
      const actual = actualRoutes[index];
      return isPlainObject(actual) &&
        actual.id === expectedRoute.id &&
        actual.layout === expectedRoute.layout &&
        actual.pageCount === expectedRoute.pageCount &&
        actual.fileCount === expectedRoute.fileCount &&
        Array.isArray(actual.routes) &&
        actual.routes.length === expectedRoute.routes.length &&
        isHex64(actual.specDigest) &&
        isHex64(actual.approvalDigest) &&
        isHex64(actual.previewDigest);
    });
  const ok = presetsMatch && routesMatch &&
    ws29?.compatibility?.recomposedDeterministically === true &&
    ws29?.compatibility?.legacySiteRenderer === true &&
    ws29?.compatibility?.registriesUnchanged === true;
  return checkRow('industry-preset-designs-match', ok, {
    verticalPresetCount: actualPresets.length,
    routeFixtureCount: actualRoutes.length,
    presetsMatch,
    routesMatch
  });
}

export function buildOriginalDesignReview(handoff) {
  const facts = buildOriginalDesignFacts();
  const checks = [
    reviewLiveContracts(facts),
    reviewRegistryCatalog(handoff, facts),
    reviewPreviewTokens(handoff, facts),
    reviewIndustryEvidence(handoff, facts)
  ];
  const ids = checks.map(entry => entry.id);
  const ok = checks.every(entry => entry.ok) &&
    ids.length === WS32_DESIGN_CHECK_IDS.length &&
    WS32_DESIGN_CHECK_IDS.every(id => ids.includes(id));
  const originalDesignDigest = computeOriginalDesignDigest(facts);
  const appearance = facts.appearanceDirection;
  return freezeDeep({
    schema: WS32_DESIGN_REVIEW_SCHEMA,
    version: WS32_DESIGN_REVIEW_VERSION,
    ok,
    originalDesignDigest,
    sources: [...facts.sources],
    originalDesigns: {
      presetIds: [...facts.presets.ids],
      colorModes: [...facts.presets.colorModes],
      densityModes: [...facts.presets.densityModes],
      tokenCount: facts.presets.tokenCount,
      designSystemVersion: facts.designSystem.version,
      appearanceDirectionStatus: appearance?.status ?? null,
      appearanceDirectionDigest: sha256Hex(canonicalJson(appearance)),
      presets: facts.presets.ids.map(id => {
        const preset = facts.presets.definitions[id];
        const direction = appearance?.presetDirections?.[id] ?? null;
        return {
          id: preset.id,
          name: preset.name,
          direction: preset.direction,
          defaultColorMode: preset.defaultColorMode,
          defaultDensity: preset.defaultDensity,
          radiusMd: preset.tokens?.['radius.md'] ?? null,
          paletteModes: Object.keys(preset.palettes ?? {}),
          appearanceDirection: direction?.direction ?? null,
          appearanceSignature: direction?.signature ?? null
        };
      }),
      industryPresets: facts.industryPresets.map(entry => ({ ...entry })),
      catalog: {
        registryId: facts.catalog.registryId,
        variantCount: facts.catalog.variantCount,
        familyCount: facts.catalog.familyCount
      }
    },
    checks,
    summary: {
      checkCount: checks.length,
      passed: checks.filter(entry => entry.ok).length,
      failed: checks.filter(entry => !entry.ok).length,
      ok
    }
  });
}
