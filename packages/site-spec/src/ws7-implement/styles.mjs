// WS7 scoped supplemental styles (M2 hub #313, work thread #333).
//
// Adds token-only scoped rules for navigation.classic, footer.simple,
// hero.split, about.split-story and services.icon-grid on top of the WS4
// generated design-system stylesheet. Every selector is scoped under the
// derived root selector, uses var(--lo-*) tokens only, includes keyboard focus
// and reduced-motion rules and mobile/medium/wide responsive rules. Pure ESM.

import {
  BREAKPOINTS,
  generateScopedCss
} from '../../design-system/index.mjs';
import {
  scopeSelector,
  validateScopedCss
} from '../../../../src/ws2-define/index.mjs';

export const WS7_BREAKPOINTS = Object.freeze({
  narrowMaxPx: BREAKPOINTS.narrowMaxPx,
  mediumMinPx: BREAKPOINTS.mediumMinPx,
  wideMinPx: BREAKPOINTS.wideMinPx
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

export function buildVariantSupplementalCss({ instanceId }) {
  const scope = scopeSelector(instanceId);
  const blocks = [];

  // navigation.classic — brand-led classic header with a visible current state.
  blocks.push(rule(scope, '.lo-header-bar .lo-nav', [
    'justify-content: space-between',
    'gap: var(--lo-space-sm)',
    'max-width: 100%',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-header-bar .lo-nav a', [
    'color: var(--lo-text-primary)',
    'overflow-wrap: anywhere'
  ]));
  blocks.push(rule(scope, '.lo-header-bar .lo-nav a[aria-current="page"]', [
    'color: var(--lo-text-accent)',
    'text-decoration: underline',
    'text-underline-offset: 0.25em'
  ]));
  blocks.push(rule(scope, '.lo-header-bar .lo-nav a:focus-visible', [
    'outline: 3px solid var(--lo-focus-ring)',
    'outline-offset: 3px'
  ]));

  // footer.simple — quiet single-row footer that wraps on narrow screens.
  blocks.push(rule(scope, '.lo-footer-minimal', [
    'display: flex',
    'flex-wrap: wrap',
    'align-items: center',
    'justify-content: space-between',
    'gap: var(--lo-space-md)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-footer-minimal .lo-actions', [
    'margin-top: 0',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-footer-minimal .lo-action:focus-visible', [
    'outline: 3px solid var(--lo-text-inverse)',
    'outline-offset: 3px'
  ]));

  // hero.split — inverse canvas split with prose stack and local media panel.
  blocks.push(rule(scope, '.lo-hero-split', [
    'background: var(--lo-surface-canvas)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero-split .lo-columns', [
    'align-items: center',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero-split .lo-stack', [
    'max-width: none',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero-split .lo-heading', [
    'max-width: 16ch'
  ]));
  blocks.push(rule(scope, '.lo-hero-split .lo-panel', [
    'min-width: 0'
  ]));

  // about.split-story — narrative column with an accented story rule.
  blocks.push(rule(scope, '.lo-about-split', [
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-about-split .lo-columns', [
    'align-items: center',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-about-split .lo-eyebrow', [
    'color: var(--lo-text-accent)'
  ]));
  blocks.push(rule(scope, '.lo-about-split .lo-prose', [
    'border-left: 3px solid var(--lo-border-strong)',
    'padding-left: var(--lo-space-md)',
    'min-width: 0'
  ]));

  // services.icon-grid — numbered icon badges in a responsive card grid.
  blocks.push(rule(scope, '.lo-services-grid', [
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-services-grid .lo-grid', [
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-services-grid .lo-card', [
    'gap: var(--lo-space-xs)',
    'border-top: 3px solid var(--lo-text-accent)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-services-grid .lo-card .lo-eyebrow', [
    'display: inline-flex',
    'align-items: center',
    'justify-content: center',
    'width: var(--lo-space-2xl)',
    'height: var(--lo-space-2xl)',
    'padding: 0',
    'border: 1px solid var(--lo-border-subtle)',
    'border-radius: var(--lo-radius-pill)',
    'background: var(--lo-surface-canvas)',
    'color: var(--lo-text-accent)'
  ]));
  blocks.push(rule(scope, '.lo-services-grid .lo-card .lo-prose', [
    'color: var(--lo-text-primary)'
  ]));

  // Mobile-first responsive behavior.
  blocks.push(media('(max-width: ' + WS7_BREAKPOINTS.narrowMaxPx + 'px)', [
    rule(scope, '.lo-header-bar .lo-nav', [
      'flex-direction: column',
      'align-items: stretch'
    ]),
    rule(scope, '.lo-header-bar .lo-nav a', [
      'min-height: var(--lo-density-touch-target)',
      'width: 100%'
    ]),
    rule(scope, '.lo-footer-minimal', [
      'flex-direction: column',
      'align-items: flex-start'
    ]),
    rule(scope, [
      '.lo-hero-split .lo-columns',
      '.lo-about-split .lo-columns',
      '.lo-services-grid .lo-grid'
    ], [
      'grid-template-columns: 1fr'
    ]),
    rule(scope, '.lo-hero-split .lo-heading', [
      'max-width: none'
    ])
  ]));
  // Keep the composed classic header compact on phones: wrap links under the
  // brand instead of stacking a tall full-width link column.
  blocks.push(media('(max-width: ' + WS7_BREAKPOINTS.narrowMaxPx + 'px)', [
    rule(scope, '.lo-header-bar .lo-nav', [
      'flex-direction: row',
      'flex-wrap: wrap',
      'align-items: center',
      'gap: var(--lo-space-xs)'
    ]),
    rule(scope, '.lo-header-bar .lo-nav a', [
      'width: auto'
    ])
  ]));
  blocks.push(media('(min-width: ' + WS7_BREAKPOINTS.mediumMinPx + 'px)', [
    rule(scope, [
      '.lo-hero-split .lo-columns',
      '.lo-about-split .lo-columns',
      '.lo-services-grid .lo-grid'
    ], [
      'grid-template-columns: repeat(2, minmax(0, 1fr))'
    ]),
    rule(scope, '.lo-hero-split .lo-columns', [
      'grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr)'
    ]),
    rule(scope, '.lo-about-split .lo-columns', [
      'grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr)'
    ])
  ]));

  const fitRule = (selector, columns) => rule(scope, selector, ['grid-template-columns: ' + columns]);
  blocks.push(media('(min-width: ' + WS7_BREAKPOINTS.mediumMinPx + 'px)', [
    fitRule('.lo-services-grid .lo-grid:where(:has(.lo-card:nth-child(2):last-child))', 'repeat(2,minmax(0,1fr))'),
    fitRule('.lo-services-grid .lo-grid:where(:has(.lo-card:nth-child(3):last-child))', 'repeat(3,minmax(0,1fr))'),
    fitRule('.lo-services-grid .lo-grid:where(:has(.lo-card:nth-child(4):last-child))', 'repeat(2,minmax(0,1fr))'),
    fitRule('.lo-services-grid .lo-grid:where(:has(.lo-card:nth-child(n+5):last-child))', 'repeat(3,minmax(0,1fr))')
  ]));
  blocks.push(media('(min-width: ' + WS7_BREAKPOINTS.wideMinPx + 'px)', [
    fitRule('.lo-services-grid .lo-grid:where(:has(.lo-card:nth-child(4):last-child))', 'repeat(4,minmax(0,1fr))')
  ]));
  blocks.push(fitRule('.lo-services-grid .lo-grid:where(:has(.lo-card:only-child))', 'minmax(0,1fr)'));

  // Reduced motion: force reduced tokens and remove transforms.
  blocks.push(media('(prefers-reduced-motion: reduce)', [
    rule(scope, [
      '.lo-header-bar .lo-nav a',
      '.lo-footer-minimal .lo-action',
      '.lo-header-bar .lo-nav a:active',
      '.lo-footer-minimal .lo-action:active'
    ], [
      'transition-duration: var(--lo-motion-reduced-duration)',
      'transition-timing-function: var(--lo-motion-reduced-ease)',
      'transform: none'
    ])
  ]));

  return blocks.join('') + '\n';
}

export function buildVariantCss({ appearance, instanceId }) {
  if (!appearance || typeof appearance !== 'object') {
    throw new TypeError('buildVariantCss requires a resolved appearance');
  }
  const baseCss = generateScopedCss({ appearance, instanceId });
  const supplemental = buildVariantSupplementalCss({ instanceId });
  const css = baseCss + '\n' + supplemental;
  const checked = validateScopedCss(css, {
    instanceId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    const error = new Error('WS7 variant CSS failed scoped CSS validation: ' + checked.errors.join(', '));
    error.code = 'invalid_scoped_css';
    error.errors = Object.freeze(checked.errors);
    throw error;
  }
  return css;
}

export function validateVariantCss(css, { appearance, instanceId }) {
  if (!appearance || !instanceId) return Object.freeze({ ok: false, errors: Object.freeze(['missing_context']) });
  return validateScopedCss(css, { instanceId, allowedVars: appearance.cssVars });
}
