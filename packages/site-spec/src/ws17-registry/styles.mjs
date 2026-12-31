// WS17 per-variant scoped style metadata (M3 hub #313, work thread #361).
//
// Records which slice style contribution owns each reconciled variant without
// copying any CSS implementation. The CSS itself is always built by the owning
// slice style builder (or the shared WS4 generated base stylesheet for the M2
// foundation and WS14 trust/project variants).

import {
  ws13,
  ws16
} from './repository.mjs';
import { WS17_LIBRARY_BY_ID } from './registry.mjs';

const WS13_MODULE_IDS = ws13.WS13_MODULE_IDS;
const WS13_VARIANT_STYLE_MARKERS = ws13.WS13_VARIANT_STYLE_MARKERS;
const WS16_MODULE_IDS = ws16.WS16_MODULE_IDS;
const WS16_STYLE_CONTRIBUTIONS = ws16.WS16_STYLE_CONTRIBUTIONS;

const WS12_MARKERS = Object.freeze({
  'navigation.centered': Object.freeze(['.lo-header-centered .lo-nav']),
  'navigation.overlay': Object.freeze(['.lo-header-bar .lo-nav details .lo-stack']),
  'footer.multi-column': Object.freeze(['.lo-footer-columns .lo-grid']),
  'hero.centered': Object.freeze(['.lo-hero-editorial']),
  'hero.slider': Object.freeze(['.lo-hero .lo-grid'])
});

const WS15_MARKERS = Object.freeze({
  'testimonials.carousel': Object.freeze(['.lo-grid']),
  'cta.split': Object.freeze(['.lo-columns']),
  'pricing.plan-grid': Object.freeze(['.lo-card']),
  'contact.split-form': Object.freeze(['.lo-form'])
});

function ws16Markers(moduleId) {
  const contribution = WS16_STYLE_CONTRIBUTIONS[moduleId];
  if (!contribution) return Object.freeze([]);
  const selectors = [];
  for (const group of ['base', 'medium', 'wide', 'extraWide']) {
    for (const rule of contribution.rules[group] ?? []) {
      if (!selectors.includes(rule.selector)) selectors.push(rule.selector);
    }
  }
  return Object.freeze(selectors);
}

const WS16_MARKERS = Object.freeze(Object.fromEntries(
  WS16_MODULE_IDS.map(id => [id, ws16Markers(id)])
));

const WS13_MARKERS = Object.freeze(Object.fromEntries(
  WS13_MODULE_IDS.map(id => [id, Object.freeze([...WS13_VARIANT_STYLE_MARKERS[id]])])
));

const BASE_LIBRARIES = new Set(['ws7-implement', 'ws8-implement', 'ws14-trust']);

export function styleStrategyFor(library) {
  if (library === 'ws12-shell') return 'ws12-supplemental-scoped';
  if (library === 'ws13-service') return 'ws13-supplemental-scoped';
  if (library === 'ws14-trust') return 'ws14-shared-ws4-base-scoped';
  if (library === 'ws15-conversion') return 'ws15-supplemental-scoped';
  if (library === 'ws16-people') return 'ws16-supplemental-scoped';
  return 'm2-shared-ws4-base-scoped';
}

export function styleMarkersFor(moduleId, library = WS17_LIBRARY_BY_ID[moduleId]) {
  if (library === 'ws12-shell') return WS12_MARKERS[moduleId] ?? Object.freeze([]);
  if (library === 'ws13-service') return WS13_MARKERS[moduleId] ?? Object.freeze([]);
  if (library === 'ws15-conversion') return WS15_MARKERS[moduleId] ?? Object.freeze([]);
  if (library === 'ws16-people') return WS16_MARKERS[moduleId] ?? Object.freeze([]);
  return Object.freeze([]);
}

export function getWs17StyleContribution(moduleId) {
  const library = WS17_LIBRARY_BY_ID[moduleId];
  if (!library) return null;
  const markers = styleMarkersFor(moduleId, library);
  return Object.freeze({
    library,
    strategy: styleStrategyFor(library),
    supplemental: !BASE_LIBRARIES.has(library),
    markers,
    reusesSharedBase: true,
    source: library === 'ws12-shell'
      ? 'packages/site-spec/src/ws12-shell/styles.mjs'
      : library === 'ws13-service'
        ? 'packages/site-spec/src/ws13-service/styles.mjs'
        : library === 'ws15-conversion'
          ? 'packages/site-spec/src/ws15-conversion/styles.mjs'
          : library === 'ws16-people'
            ? 'packages/site-spec/src/ws16-people/styles.mjs'
            : 'packages/site-spec/design-system/styles.mjs'
  });
}

export function describeWs17Styles() {
  const variantIds = Object.keys(WS17_LIBRARY_BY_ID);
  return Object.freeze({
    scopedUnderRoot: true,
    tokensOnly: true,
    variantIds: Object.freeze([...variantIds]),
    strategies: Object.freeze([...new Set(variantIds.map(id => styleStrategyFor(WS17_LIBRARY_BY_ID[id])))]),
    markers: Object.freeze(Object.fromEntries(variantIds.map(id => [id, styleMarkersFor(id)])))
  });
}
