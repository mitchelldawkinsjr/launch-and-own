// WS12 scoped supplemental styles (M3 hub #313, work thread #356).
//
// Adds token-only scoped rules for navigation.centered, navigation.overlay,
// footer.multi-column, hero.centered and hero.slider on top of the WS4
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

export const WS12_BREAKPOINTS = Object.freeze({
  narrowMaxPx: BREAKPOINTS.narrowMaxPx,
  mediumMinPx: BREAKPOINTS.mediumMinPx,
  wideMinPx: BREAKPOINTS.wideMinPx
});

function scopedSelector(scope, selector) {
  return scope + ' ' + selector;
}

function rule(scope, selectors, declarations) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  return list.map(selector => scopedSelector(scope, selector)).join(',\n') + ' {\n' +
    declarations.map(declaration => '  ' + declaration + ';').join('\n') +
    '\n}';
}

function media(query, blocks) {
  return '@media ' + query + ' {\n' +
    blocks.map(block => block.split('\n').map(line => '  ' + line).join('\n')).join('\n') +
    '\n}';
}

export function buildWs12SupplementalCss({ instanceId }) {
  const scope = scopeSelector(instanceId);
  const blocks = [];

  // Shared navigation typography, focus and current-page state.
  blocks.push(rule(scope, [
    '.lo-header-centered .lo-nav a',
    '.lo-header-bar .lo-nav a'
  ], [
    'color: var(--lo-text-primary)',
    'overflow-wrap: anywhere',
    'min-height: var(--lo-density-touch-target)'
  ]));
  blocks.push(rule(scope, [
    '.lo-header-centered .lo-nav a[aria-current="page"]',
    '.lo-header-bar .lo-nav a[aria-current="page"]'
  ], [
    'color: var(--lo-text-accent)',
    'text-decoration: underline',
    'text-underline-offset: 0.25em'
  ]));
  blocks.push(rule(scope, [
    '.lo-header-centered .lo-nav a:focus-visible',
    '.lo-header-bar .lo-nav a:focus-visible',
    '.lo-header-centered .lo-nav details summary:focus-visible',
    '.lo-header-bar .lo-nav details summary:focus-visible'
  ], [
    'outline: 3px solid var(--lo-focus-ring)',
    'outline-offset: 3px'
  ]));
  blocks.push(rule(scope, [
    '.lo-header-centered .lo-nav details summary',
    '.lo-header-bar .lo-nav details summary'
  ], [
    'display: inline-flex',
    'align-items: center',
    'justify-content: center',
    'min-height: var(--lo-density-touch-target)',
    'min-width: var(--lo-density-touch-target)',
    'padding: var(--lo-space-xs) var(--lo-space-md)',
    'border: 1px solid var(--lo-border-subtle)',
    'border-radius: var(--lo-radius-sm)',
    'background: var(--lo-surface-canvas)',
    'color: var(--lo-text-primary)',
    'font-family: var(--lo-type-body-family)',
    'font-weight: var(--lo-type-strong-weight)',
    'cursor: pointer'
  ]));
  blocks.push(rule(scope, [
    '.lo-header-centered .lo-nav details',
    '.lo-header-bar .lo-nav details'
  ], [
    'padding: 0',
    'border: 0',
    'background: transparent',
    'gap: var(--lo-space-xs)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, [
    '.lo-header-centered .lo-nav details .lo-stack a',
    '.lo-header-bar .lo-nav details .lo-stack a'
  ], [
    'display: flex',
    'align-items: center',
    'justify-content: flex-start',
    'min-height: var(--lo-density-touch-target)',
    'width: 100%',
    'padding: var(--lo-space-xs) var(--lo-space-sm)',
    'border-radius: var(--lo-radius-xs)',
    'overflow-wrap: anywhere'
  ]));

  // navigation.centered — brand centered on top, inline links beneath on
  // medium/wide screens; native disclosure on mobile.
  blocks.push(rule(scope, '.lo-header-centered .lo-nav', [
    'flex-direction: column',
    'align-items: stretch',
    'justify-content: center',
    'text-align: center',
    'gap: var(--lo-space-sm)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-header-centered .lo-nav .lo-actions', [
    'display: none'
  ]));
  blocks.push(rule(scope, '.lo-header-centered .lo-nav details', [
    'display: block',
    'width: 100%'
  ]));

  // navigation.overlay — single-row header on desktop; below 720px the
  // disclosure panel overlays the page beneath the header without a modal
  // focus trap or forced motion.
  blocks.push(rule(scope, '.lo-header-bar .lo-nav', [
    'position: relative',
    'flex-direction: row',
    'flex-wrap: nowrap',
    'align-items: center',
    'justify-content: space-between',
    'gap: var(--lo-space-sm)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-header-bar .lo-nav .lo-actions', [
    'display: none'
  ]));
  blocks.push(rule(scope, '.lo-header-bar .lo-nav details', [
    'display: block'
  ]));
  blocks.push(rule(scope, '.lo-header-bar .lo-nav details .lo-stack', [
    'position: absolute',
    'top: 100%',
    'left: 0',
    'right: 0',
    'z-index: 10',
    'padding: var(--lo-space-md)',
    'border: 1px solid var(--lo-border-strong)',
    'border-radius: var(--lo-radius-md)',
    'background: var(--lo-surface-card)',
    'color: var(--lo-text-primary)',
    'gap: var(--lo-space-xs)',
    'min-width: 0'
  ]));

  // footer.multi-column — brand block plus grouped columns, inverse focus.
  blocks.push(rule(scope, '.lo-footer-columns', [
    'display: grid',
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'align-items: start',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-footer-columns .lo-grid', [
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-footer-columns .lo-heading', [
    'color: var(--lo-text-inverse)'
  ]));
  blocks.push(rule(scope, '.lo-footer-columns .lo-action', [
    'justify-content: flex-start',
    'padding-left: 0',
    'padding-right: 0',
    'border-color: transparent',
    'background: transparent',
    'color: var(--lo-text-inverse)',
    'text-decoration: underline',
    'text-underline-offset: 0.25em'
  ]));
  blocks.push(rule(scope, [
    '.lo-footer-columns .lo-action:focus-visible',
    '.lo-footer-columns .lo-brand:focus-visible'
  ], [
    'outline: 3px solid var(--lo-text-inverse)',
    'outline-offset: 3px'
  ]));

  // hero.centered — centered editorial statement with local CSS-only band.
  blocks.push(rule(scope, '.lo-hero-editorial', [
    'text-align: center',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero-editorial .lo-stack', [
    'align-items: center',
    'max-width: var(--lo-spacing-prose-measure)',
    'margin-left: auto',
    'margin-right: auto',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero-editorial .lo-copy', [
    'text-align: center'
  ]));
  blocks.push(rule(scope, '.lo-hero-editorial .lo-panel[role="region"]', [
    'width: 100%',
    'min-width: 0'
  ]));

  // hero.slider — manual-only scroll-snap track and focusable anchor controls.
  blocks.push(rule(scope, '.lo-hero .lo-grid', [
    'display: grid',
    'grid-template-columns: none',
    'grid-auto-flow: column',
    'grid-auto-columns: minmax(0, 100%)',
    'gap: var(--lo-density-grid-gap)',
    'overflow-x: auto',
    'scroll-snap-type: x mandatory',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero .lo-grid .lo-card', [
    'scroll-snap-align: start',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero .lo-actions', [
    'margin-top: var(--lo-space-xs)',
    'min-width: 0'
  ]));
  blocks.push(rule(scope, '.lo-hero .lo-action:focus-visible', [
    'outline: 3px solid var(--lo-focus-ring)',
    'outline-offset: 3px'
  ]));

  // Mobile-first responsive behavior.
  blocks.push(media('(max-width: ' + WS12_BREAKPOINTS.narrowMaxPx + 'px)', [
    rule(scope, '.lo-footer-columns', [
      'grid-template-columns: 1fr'
    ]),
    rule(scope, '.lo-footer-columns .lo-grid', [
      'grid-template-columns: 1fr'
    ]),
    rule(scope, '.lo-footer-columns .lo-action', [
      'width: 100%'
    ]),
    rule(scope, '.lo-hero .lo-grid', [
      'grid-auto-columns: minmax(0, 100%)'
    ])
  ]));
  blocks.push(media('(min-width: ' + WS12_BREAKPOINTS.mediumMinPx + 'px)', [
    rule(scope, '.lo-header-centered .lo-nav', [
      'align-items: center'
    ]),
    rule(scope, '.lo-header-centered .lo-nav .lo-actions', [
      'display: flex',
      'flex-wrap: wrap',
      'justify-content: center',
      'width: 100%'
    ]),
    rule(scope, '.lo-header-centered .lo-nav details', [
      'display: none'
    ]),
    rule(scope, '.lo-header-bar .lo-nav', [
      'flex-wrap: wrap'
    ]),
    rule(scope, '.lo-header-bar .lo-nav .lo-actions', [
      'display: flex',
      'flex-wrap: wrap',
      'align-items: center',
      'gap: var(--lo-space-sm)'
    ]),
    rule(scope, '.lo-header-bar .lo-nav details', [
      'display: none'
    ]),
    rule(scope, '.lo-footer-columns', [
      'grid-template-columns: minmax(0, 1fr) minmax(0, 2fr)'
    ]),
    rule(scope, '.lo-footer-columns .lo-grid', [
      'grid-template-columns: repeat(2, minmax(0, 1fr))'
    ]),
    rule(scope, '.lo-hero .lo-grid', [
      'grid-auto-columns: minmax(0, 70%)'
    ])
  ]));
  blocks.push(media('(min-width: ' + WS12_BREAKPOINTS.wideMinPx + 'px)', [
    rule(scope, '.lo-footer-columns .lo-grid', [
      'grid-template-columns: repeat(3, minmax(0, 1fr))'
    ]),
    rule(scope, '.lo-hero .lo-grid', [
      'grid-auto-columns: minmax(0, 55%)'
    ])
  ]));

  // Reduced motion: force reduced tokens and remove transforms.
  blocks.push(media('(prefers-reduced-motion: reduce)', [
    rule(scope, [
      '.lo-header-centered .lo-nav a',
      '.lo-header-bar .lo-nav a',
      '.lo-header-centered .lo-nav details summary',
      '.lo-header-bar .lo-nav details summary',
      '.lo-footer-columns .lo-action',
      '.lo-hero .lo-action',
      '.lo-hero .lo-grid',
      '.lo-header-centered .lo-nav a:active',
      '.lo-header-bar .lo-nav a:active',
      '.lo-footer-columns .lo-action:active',
      '.lo-hero .lo-action:active'
    ], [
      'transition-duration: var(--lo-motion-reduced-duration)',
      'transition-timing-function: var(--lo-motion-reduced-ease)',
      'transform: none'
    ])
  ]));

  return blocks.join('\n\n') + '\n';
}

export function buildWs12Css({ appearance, instanceId }) {
  if (!appearance || typeof appearance !== 'object') {
    throw new TypeError('buildWs12Css requires a resolved appearance');
  }
  const baseCss = generateScopedCss({ appearance, instanceId });
  const supplemental = buildWs12SupplementalCss({ instanceId });
  const css = baseCss + '\n' + supplemental;
  const checked = validateScopedCss(css, {
    instanceId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    const error = new Error('WS12 variant CSS failed scoped CSS validation: ' + checked.errors.join(', '));
    error.code = 'invalid_scoped_css';
    error.errors = Object.freeze(checked.errors);
    throw error;
  }
  return css;
}

export function validateWs12Css(css, { appearance, instanceId }) {
  if (!appearance || !instanceId) return Object.freeze({ ok: false, errors: Object.freeze(['missing_context']) });
  return validateScopedCss(css, { instanceId, allowedVars: appearance.cssVars });
}
