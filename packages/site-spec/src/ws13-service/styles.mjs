// WS13 scoped supplemental styles (M3 hub #313, work thread #357).
//
// Adds token-only scoped rules for about.editorial, services.image-grid,
// services.list, features.card-grid and features.alternating on top of the
// WS4 generated design-system stylesheet. Every selector is scoped under the
// derived root selector, consumes var(--lo-*) tokens only, keeps distinct
// marker selectors per variant and includes focus, reduced-motion and
// responsive rules. Pure ESM.

import {
  BREAKPOINTS,
  generateScopedCss
} from '../../design-system/index.mjs';
import {
  scopeSelector,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';
import { WS13_MODULE_IDS } from './contract.mjs';

export const WS13_BREAKPOINTS = Object.freeze({
  narrowMaxPx: BREAKPOINTS.narrowMaxPx,
  mediumMinPx: BREAKPOINTS.mediumMinPx,
  wideMinPx: BREAKPOINTS.wideMinPx
});

export const WS13_VARIANT_STYLE_MARKERS = Object.freeze({
  'about.editorial': Object.freeze(['.lo-about.lo-content']),
  'services.image-grid': Object.freeze(['.lo-services.lo-services-grid.lo-content']),
  'services.list': Object.freeze(['.lo-services.lo-services-stack.lo-content']),
  'features.card-grid': Object.freeze(['.lo-facts .lo-grid']),
  'features.alternating': Object.freeze(['.lo-facts .lo-columns'])
});

function scopedSelector(scope, selector) {
  return scope + ' ' + selector;
}

function rule(scope, selectors, declarations) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  return list.map(selector => scopedSelector(scope, selector)).join(',') + '{' +
    declarations.join(';') + '}';
}

function media(query, blocks) {
  return '@media ' + query + '{' +
    blocks.join('') +
    '}';
}

function aboutRules(scope) {
  return [
    rule(scope, '.lo-about.lo-content', [
      'max-width: none',
      'margin-left: 0',
      'margin-right: 0',
      'min-width: 0'
    ]),
    rule(scope, '.lo-about.lo-content .lo-heading', [
      'max-width: 24ch'
    ]),
    rule(scope, '.lo-about.lo-content .lo-columns', [
      'grid-template-columns: 1fr',
      'align-items: start',
      'padding-top: var(--lo-space-lg)',
      'border-top: 1px solid var(--lo-border-subtle)'
    ]),
    rule(scope, '.lo-about.lo-content .lo-prose', [
      'max-width: var(--lo-spacing-prose-measure)'
    ]),
    rule(scope, '.lo-about.lo-content .lo-columns .lo-stack:last-child', [
      'max-width: none'
    ]),
    rule(scope, '.lo-about.lo-content .lo-panel[role="region"]', [
      'aspect-ratio: 4 / 5'
    ]),
    media('(min-width: ' + WS13_BREAKPOINTS.mediumMinPx + 'px)', [
      rule(scope, '.lo-about.lo-content .lo-columns', [
        'grid-template-columns: minmax(0, 1.6fr) minmax(0, 0.7fr)'
      ])
    ]),
    media('(min-width: ' + WS13_BREAKPOINTS.wideMinPx + 'px)', [
      rule(scope, '.lo-about.lo-content .lo-columns', [
        'grid-template-columns: minmax(0, 1.8fr) minmax(0, 0.65fr)',
        'column-gap: var(--lo-space-2xl)'
      ])
    ])
  ];
}

function imageGridRules(scope) {
  const fitRule = (selector, columns) => rule(scope, selector, ['grid-template-columns: ' + columns]);
  return [
    rule(scope, '.lo-services.lo-services-grid.lo-content', [
      'max-width: none',
      'margin-left: 0',
      'margin-right: 0',
      'min-width: 0'
    ]),
    rule(scope, '.lo-services.lo-services-grid.lo-content .lo-grid', [
      'grid-template-columns: 1fr',
      'gap: var(--lo-density-grid-gap)',
      'min-width: 0'
    ]),
    rule(scope, '.lo-services.lo-services-grid.lo-content .lo-card', [
      'gap: var(--lo-space-sm)',
      'min-width: 0',
      'border-radius: var(--lo-radius-lg)'
    ]),
    rule(scope, '.lo-services.lo-services-grid.lo-content .lo-card .lo-panel[role="region"]', [
      'aspect-ratio: 4 / 3'
    ]),
    rule(scope, '.lo-services.lo-services-grid.lo-content .lo-card .lo-eyebrow', [
      'color: var(--lo-text-accent)'
    ]),
    rule(scope, '.lo-services.lo-services-grid.lo-content .lo-card .lo-heading', [
      'font-size: var(--lo-type-h3-size)',
      'min-width: 0'
    ]),
    media('(min-width: ' + WS13_BREAKPOINTS.mediumMinPx + 'px)', [
      rule(scope, '.lo-services.lo-services-grid.lo-content .lo-grid', [
        'grid-template-columns: repeat(2, minmax(0, 1fr))'
      ]),
      fitRule('.lo-services.lo-services-grid.lo-content .lo-grid:where(:has(.lo-card:nth-child(2):last-child))', 'repeat(2,minmax(0,1fr))'),
      fitRule('.lo-services.lo-services-grid.lo-content .lo-grid:where(:has(.lo-card:nth-child(3):last-child))', 'repeat(3,minmax(0,1fr))'),
      fitRule('.lo-services.lo-services-grid.lo-content .lo-grid:where(:has(.lo-card:nth-child(4):last-child))', 'repeat(2,minmax(0,1fr))'),
      fitRule('.lo-services.lo-services-grid.lo-content .lo-grid:where(:has(.lo-card:nth-child(n+5):last-child))', 'repeat(3,minmax(0,1fr))')
    ]),
    media('(min-width: ' + WS13_BREAKPOINTS.wideMinPx + 'px)', [
      rule(scope, '.lo-services.lo-services-grid.lo-content .lo-grid', [
        'grid-template-columns: repeat(3, minmax(0, 1fr))'
      ]),
      fitRule('.lo-services.lo-services-grid.lo-content .lo-grid:where(:has(.lo-card:nth-child(4):last-child))', 'repeat(4,minmax(0,1fr))')
    ]),
    fitRule('.lo-services.lo-services-grid.lo-content .lo-grid:where(:has(.lo-card:only-child))', 'minmax(0,1fr)')
  ];
}

function listRules(scope) {
  return [
    rule(scope, '.lo-services.lo-services-stack.lo-content', [
      'max-width: none',
      'margin-left: 0',
      'margin-right: 0',
      'min-width: 0'
    ]),
    rule(scope, '.lo-services.lo-services-stack.lo-content .lo-list', [
      'display: flex',
      'flex-direction: column',
      'min-width: 0'
    ]),
    rule(scope, '.lo-services.lo-services-stack.lo-content .lo-list li', [
      'display: grid',
      'grid-template-columns: auto minmax(0, 1fr)',
      'align-items: baseline',
      'column-gap: var(--lo-space-lg)',
      'min-height: var(--lo-density-touch-target)',
      'padding-top: var(--lo-space-md)',
      'padding-bottom: var(--lo-space-md)',
      'border-bottom: 1px solid var(--lo-border-subtle)',
      'min-width: 0'
    ]),
    rule(scope, '.lo-services.lo-services-stack.lo-content .lo-list li:first-child', [
      'border-top: 1px solid var(--lo-border-subtle)'
    ]),
    rule(scope, '.lo-services.lo-services-stack.lo-content .lo-list .lo-eyebrow', [
      'font-size: var(--lo-type-h3-size)',
      'line-height: var(--lo-type-line-height-tight)',
      'color: var(--lo-text-accent)'
    ]),
    rule(scope, '.lo-services.lo-services-stack.lo-content .lo-list .lo-heading', [
      'font-size: var(--lo-type-h3-size)',
      'min-width: 0',
      'overflow-wrap: anywhere'
    ]),
    media('(max-width: ' + WS13_BREAKPOINTS.narrowMaxPx + 'px)', [
      rule(scope, '.lo-services.lo-services-stack.lo-content .lo-list li', [
        'column-gap: var(--lo-space-md)'
      ])
    ])
  ];
}

function featuresBaseRules(scope) {
  return [
    rule(scope, '.lo-facts', [
      'max-width: none',
      'margin-left: 0',
      'margin-right: 0',
      'min-width: 0'
    ]),
    rule(scope, '.lo-facts .lo-copy', [
      'max-width: var(--lo-spacing-prose-measure)'
    ]),
    rule(scope, '.lo-facts .lo-grid', [
      'grid-template-columns: 1fr',
      'gap: var(--lo-density-grid-gap)',
      'min-width: 0'
    ]),
    rule(scope, '.lo-facts .lo-grid .lo-card', [
      'min-width: 0',
      'border-top: 3px solid var(--lo-text-accent)'
    ]),
    rule(scope, '.lo-facts .lo-grid .lo-card .lo-eyebrow', [
      'color: var(--lo-text-accent)'
    ]),
    rule(scope, '.lo-facts .lo-grid .lo-card .lo-heading', [
      'font-size: var(--lo-type-h3-size)',
      'min-width: 0'
    ])
  ];
}

function cardGridRules(scope) {
  const fitRule = (selector, columns) => rule(scope, selector, ['grid-template-columns: ' + columns]);
  return [
    media('(min-width: ' + WS13_BREAKPOINTS.mediumMinPx + 'px)', [
      rule(scope, '.lo-facts .lo-grid', ['grid-template-columns: repeat(2, minmax(0, 1fr))']),
      fitRule('.lo-facts .lo-grid:where(:has(.lo-card:nth-child(2):last-child))', 'repeat(2,minmax(0,1fr))'),
      fitRule('.lo-facts .lo-grid:where(:has(.lo-card:nth-child(3):last-child))', 'repeat(3,minmax(0,1fr))'),
      fitRule('.lo-facts .lo-grid:where(:has(.lo-card:nth-child(4):last-child))', 'repeat(2,minmax(0,1fr))'),
      fitRule('.lo-facts .lo-grid:where(:has(.lo-card:nth-child(n+5):last-child))', 'repeat(3,minmax(0,1fr))')
    ]),
    media('(min-width: ' + WS13_BREAKPOINTS.wideMinPx + 'px)', [
      rule(scope, '.lo-facts .lo-grid', ['grid-template-columns: repeat(3, minmax(0, 1fr))']),
      fitRule('.lo-facts .lo-grid:where(:has(.lo-card:nth-child(4):last-child))', 'repeat(4,minmax(0,1fr))')
    ]),
    fitRule('.lo-facts .lo-grid:where(:has(.lo-card:only-child))', 'minmax(0,1fr)')
  ];
}

function alternatingRules(scope) {
  return [
    rule(scope, '.lo-facts .lo-columns', [
      'grid-template-columns: 1fr',
      'align-items: center',
      'min-width: 0',
      'padding-top: var(--lo-space-xl)',
      'border-top: 1px solid var(--lo-border-subtle)'
    ]),
    rule(scope, '.lo-facts .lo-columns .lo-stack:not(.lo-card)', [
      'grid-row: 2',
      'min-width: 0'
    ]),
    rule(scope, '.lo-facts .lo-columns .lo-card', [
      'grid-row: 1',
      'min-width: 0'
    ]),
    rule(scope, '.lo-facts .lo-columns .lo-card .lo-panel[role="region"]', [
      'aspect-ratio: 16 / 9'
    ]),
    media('(min-width: ' + WS13_BREAKPOINTS.mediumMinPx + 'px)', [
      rule(scope, '.lo-facts .lo-columns', [
        'grid-template-columns: repeat(2, minmax(0, 1fr))'
      ]),
      rule(scope, '.lo-facts .lo-columns .lo-stack:not(.lo-card)', [
        'grid-column: 1',
        'grid-row: 1'
      ]),
      rule(scope, '.lo-facts .lo-columns .lo-card', [
        'grid-column: 2',
        'grid-row: 1'
      ]),
      rule(scope, '.lo-facts .lo-columns:nth-of-type(even) .lo-stack:not(.lo-card)', [
        'grid-column: 2',
        'grid-row: 1'
      ]),
      rule(scope, '.lo-facts .lo-columns:nth-of-type(even) .lo-card', [
        'grid-column: 1',
        'grid-row: 1'
      ])
    ])
  ];
}

const VARIANT_SELECTORS = Object.freeze({
  'about.editorial': Object.freeze(['.lo-about.lo-content .lo-columns']),
  'services.image-grid': Object.freeze(['.lo-services.lo-services-grid.lo-content .lo-card']),
  'services.list': Object.freeze(['.lo-services.lo-services-stack.lo-content .lo-list li']),
  'features.card-grid': Object.freeze(['.lo-facts .lo-grid .lo-card']),
  'features.alternating': Object.freeze(['.lo-facts .lo-columns'])
});

export function normalizeWs13StyleVariantIds(variantIds) {
  if (variantIds === undefined) return WS13_MODULE_IDS;
  if (!Array.isArray(variantIds) || variantIds.length === 0) {
    throw new TypeError('variantIds must be a non-empty array of WS13 module ids');
  }
  const seen = new Set();
  for (const id of variantIds) {
    if (!WS13_MODULE_IDS.includes(id)) throw new TypeError('Unknown WS13 style variant: ' + String(id));
    if (seen.has(id)) throw new TypeError('Duplicate WS13 style variant: ' + id);
    seen.add(id);
  }
  return Object.freeze([...variantIds]);
}

export function buildWs13SupplementalCss({ instanceId, variantIds } = {}) {
  const scope = scopeSelector(instanceId);
  const selected = normalizeWs13StyleVariantIds(variantIds);
  const blocks = [];
  if (selected.includes('about.editorial')) blocks.push(...aboutRules(scope));
  if (selected.includes('services.image-grid')) blocks.push(...imageGridRules(scope));
  if (selected.includes('services.list')) blocks.push(...listRules(scope));
  const hasFeatures = selected.includes('features.card-grid') || selected.includes('features.alternating');
  if (hasFeatures) blocks.push(...featuresBaseRules(scope));
  if (selected.includes('features.card-grid')) blocks.push(...cardGridRules(scope));
  if (selected.includes('features.alternating')) blocks.push(...alternatingRules(scope));

  const focusSelectors = selected.map(id => VARIANT_SELECTORS[id][0] + ' a:focus-visible');
  blocks.push(rule(scope, focusSelectors, [
    'outline: 3px solid var(--lo-focus-ring)',
    'outline-offset: 3px'
  ]));

  const motionSelectors = selected.flatMap(id => VARIANT_SELECTORS[id].map(selector => selector));
  blocks.push(media('(prefers-reduced-motion: reduce)', [
    rule(scope, motionSelectors, [
      'transition-duration: var(--lo-motion-reduced-duration)',
      'transition-timing-function: var(--lo-motion-reduced-ease)',
      'transform: none'
    ])
  ]));

  return blocks.join('') + '\n';
}

export function buildWs13VariantCss({ appearance, instanceId, variantIds } = {}) {
  if (!appearance || typeof appearance !== 'object') {
    throw new TypeError('buildWs13VariantCss requires a resolved appearance');
  }
  const baseCss = generateScopedCss({ appearance, instanceId });
  const supplemental = buildWs13SupplementalCss({ instanceId, variantIds });
  const css = baseCss + '\n' + supplemental;
  const checked = validateScopedCss(css, {
    instanceId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    const error = new Error('WS13 variant CSS failed scoped CSS validation: ' + checked.errors.join(', '));
    error.code = 'invalid_scoped_css';
    error.errors = Object.freeze(checked.errors);
    throw error;
  }
  return css;
}

export function validateWs13VariantCss(css, { appearance, instanceId } = {}) {
  if (!appearance || !instanceId) {
    return Object.freeze({ ok: false, errors: Object.freeze(['missing_context']) });
  }
  return validateScopedCss(css, { instanceId, allowedVars: appearance.cssVars });
}

export function describeWs13Styles() {
  return Object.freeze({
    scopedUnderRoot: true,
    tokensOnly: true,
    variantIds: WS13_MODULE_IDS,
    markers: Object.freeze(Object.fromEntries(WS13_MODULE_IDS.map(id => [
      id,
      Object.freeze([...WS13_VARIANT_STYLE_MARKERS[id]])
    ]))),
    reducedMotion: true,
    breakpoints: WS13_BREAKPOINTS
  });
}
