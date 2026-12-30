// WS15 scoped supplemental styles (M3 hub #313, work thread #359).
//
// Adds token-only scoped rules for testimonials.carousel, cta.split,
// pricing.plan-grid and contact.split-form on top of the WS4 generated
// design-system stylesheet. Every selector starts with the derived root scope
// and targets the module's deterministic scope attribute; rules use var(--lo-*)
// tokens only, include keyboard focus, mobile-first breakpoints and
// prefers-reduced-motion collapse for the manual carousel. Pure ESM.

import {
  BREAKPOINTS,
  generateScopedCss
} from '../../design-system/index.mjs';
import {
  scopeSelector,
  validateInstanceId,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';

export const WS15_BREAKPOINTS = Object.freeze({
  narrowMaxPx: BREAKPOINTS.narrowMaxPx,
  mediumMinPx: BREAKPOINTS.mediumMinPx,
  wideMinPx: BREAKPOINTS.wideMinPx
});

function formatRule(selectors, declarations) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  return list.join(',\n') + ' {\n' +
    declarations.map(declaration => '  ' + declaration + ';').join('\n') +
    '\n}';
}

function formatMedia(query, blocks) {
  return '@media ' + query + ' {\n' +
    blocks.map(block => block.split('\n').map(line => '  ' + line).join('\n')).join('\n') +
    '\n}';
}

function moduleScope(rootScope, instanceId) {
  return rootScope + ' [data-lo-scope="' + instanceId + '"]';
}

function assertInstance(instanceId) {
  if (!validateInstanceId(instanceId)) {
    throw new TypeError('WS15 supplemental CSS requires a derived lo-<12 hex> module instance id');
  }
}

function carouselRules(base) {
  const blocks = [];
  blocks.push(formatRule(base + ' .lo-grid', [
    'display: grid',
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-card', [
    'min-width: 0',
    'scroll-snap-align: start'
  ]));
  blocks.push(formatRule(base + ' .lo-actions', [
    'margin-bottom: var(--lo-space-md)'
  ]));
  blocks.push(formatRule(base + ' .lo-card .lo-prose', [
    'font-family: var(--lo-type-display-family)',
    'color: var(--lo-text-primary)'
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.mediumMinPx + 'px)', [
    formatRule(base + ' .lo-grid', [
      'grid-template-columns: repeat(2, minmax(0, 1fr))'
    ])
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.wideMinPx + 'px)', [
    formatRule(base + ' .lo-grid', [
      'grid-template-columns: none',
      'grid-auto-flow: column',
      'grid-auto-columns: minmax(var(--lo-spacing-prose-measure), 1fr)',
      'overflow-x: auto',
      'scroll-snap-type: x proximity'
    ])
  ]));
  blocks.push(formatMedia('(prefers-reduced-motion: reduce)', [
    formatRule(base + ' .lo-grid', [
      'grid-template-columns: 1fr',
      'grid-auto-flow: row',
      'grid-auto-columns: auto',
      'overflow-x: visible',
      'scroll-snap-type: none'
    ])
  ]));
  return blocks;
}

function ctaSplitRules(base) {
  const blocks = [];
  blocks.push(formatRule(base + ' .lo-columns', [
    'align-items: center',
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-stack', [
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-panel', [
    'min-width: 0',
    'border-top: 3px solid var(--lo-text-accent)'
  ]));
  blocks.push(formatRule(base + ' .lo-cta-band .lo-heading', [
    'max-width: 22ch'
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.wideMinPx + 'px)', [
    formatRule(base + ' .lo-columns', [
      'grid-template-columns: minmax(0, 1.4fr) minmax(0, 0.6fr)'
    ])
  ]));
  return blocks;
}

function pricingRules(base, planCount) {
  const count = Number.isInteger(planCount) && planCount >= 1 && planCount <= 4 ? planCount : 1;
  const blocks = [];
  blocks.push(formatRule(base + ' .lo-grid', [
    'display: grid',
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'align-items: stretch',
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-card', [
    'min-width: 0',
    'border-top: 3px solid var(--lo-text-accent)'
  ]));
  blocks.push(formatRule(base + ' .lo-card .lo-prose', [
    'font-family: var(--lo-type-display-family)',
    'font-size: var(--lo-type-h3-size)',
    'font-weight: var(--lo-type-display-weight)',
    'color: var(--lo-text-primary)'
  ]));
  blocks.push(formatRule(base + ' .lo-card .lo-copy', [
    'min-width: 0'
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.mediumMinPx + 'px)', [
    formatRule(base + ' .lo-grid', [
      'grid-template-columns: repeat(' + Math.min(2, count) + ', minmax(0, 1fr))'
    ])
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.wideMinPx + 'px)', [
    formatRule(base + ' .lo-grid', [
      'grid-template-columns: repeat(' + count + ', minmax(0, 1fr))'
    ])
  ]));
  return blocks;
}

function contactSplitRules(base) {
  const blocks = [];
  blocks.push(formatRule(base + ' .lo-columns', [
    'align-items: start',
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-stack', [
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-panel', [
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-form', [
    'display: flex',
    'flex-direction: column',
    'gap: var(--lo-space-sm)',
    'min-width: 0'
  ]));
  blocks.push(formatRule(base + ' .lo-form-field', [
    'font-family: var(--lo-type-label-family)',
    'font-weight: var(--lo-type-strong-weight)',
    'color: var(--lo-text-primary)'
  ]));
  blocks.push(formatRule([
    base + ' .lo-form input',
    base + ' .lo-form textarea'
  ], [
    'width: 100%',
    'min-height: var(--lo-density-touch-target)',
    'padding: var(--lo-space-xs)',
    'border: 1px solid var(--lo-border-strong)',
    'border-radius: var(--lo-radius-sm)',
    'background: var(--lo-surface-page)',
    'color: var(--lo-text-primary)',
    'font-family: var(--lo-type-body-family)',
    'font-size: var(--lo-type-body-size)'
  ]));
  blocks.push(formatRule(base + ' .lo-form textarea', [
    'min-height: calc(var(--lo-density-touch-target) * 3)'
  ]));
  blocks.push(formatRule([
    base + ' .lo-form input:focus-visible',
    base + ' .lo-form textarea:focus-visible'
  ], [
    'outline: 3px solid var(--lo-focus-ring)',
    'outline-offset: 3px'
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.mediumMinPx + 'px)', [
    formatRule(base + ' .lo-columns', [
      'grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr)'
    ])
  ]));
  blocks.push(formatMedia('(min-width: ' + WS15_BREAKPOINTS.wideMinPx + 'px)', [
    formatRule(base + ' .lo-columns', [
      'grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr)'
    ])
  ]));
  return blocks;
}

export function buildWs15SupplementalCss({ rootInstanceId, modules = [] } = {}) {
  const rootScope = scopeSelector(rootInstanceId);
  if (!Array.isArray(modules)) throw new TypeError('WS15 supplemental CSS modules must be an array');
  const blocks = [];
  for (const module of modules) {
    if (!module || typeof module !== 'object') continue;
    if (!['testimonials.carousel', 'cta.split', 'pricing.plan-grid', 'contact.split-form'].includes(module.moduleId)) {
      continue;
    }
    assertInstance(module.instanceId);
    const base = moduleScope(rootScope, module.instanceId);
    if (module.moduleId === 'testimonials.carousel') {
      blocks.push(...carouselRules(base));
    } else if (module.moduleId === 'cta.split') {
      blocks.push(...ctaSplitRules(base));
    } else if (module.moduleId === 'pricing.plan-grid') {
      const planCount = Array.isArray(module.props?.plans) ? module.props.plans.length : 1;
      blocks.push(...pricingRules(base, planCount));
    } else if (module.moduleId === 'contact.split-form') {
      blocks.push(...contactSplitRules(base));
    }
  }
  return blocks.length > 0 ? blocks.join('\n\n') + '\n' : '';
}

export function buildWs15Css({ appearance, rootInstanceId, modules = [] } = {}) {
  if (!appearance || typeof appearance !== 'object') {
    throw new TypeError('buildWs15Css requires a resolved appearance');
  }
  const baseCss = generateScopedCss({ appearance, instanceId: rootInstanceId });
  const supplemental = buildWs15SupplementalCss({ rootInstanceId, modules });
  const css = supplemental.length > 0 ? baseCss + '\n' + supplemental : baseCss;
  const checked = validateScopedCss(css, {
    instanceId: rootInstanceId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    const error = new Error('WS15 scoped CSS failed validation: ' + checked.errors.join(', '));
    error.code = 'invalid_scoped_css';
    error.errors = Object.freeze(checked.errors);
    throw error;
  }
  return css;
}

export function validateWs15Css(css, { appearance, rootInstanceId } = {}) {
  if (!appearance || !rootInstanceId) {
    return Object.freeze({ ok: false, errors: Object.freeze(['missing_context']) });
  }
  return validateScopedCss(css, { instanceId: rootInstanceId, allowedVars: appearance.cssVars });
}
