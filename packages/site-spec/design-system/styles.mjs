// WS4 scoped stylesheet generator (hub #313, work thread #328).
//
// Every generated rule is scoped under the WS2 deterministic root selector
// [data-lo-scope="lo-<12 hex>"]. Token declarations live only on that root
// selector and use the exact resolved values (including branding overrides);
// component rules consume var(--lo-*) tokens only. The generated CSS must pass
// the frozen WS2 validateScopedCss contract before it is returned.

import {
  TOKEN_DEFINITIONS,
  deriveInstanceId,
  scopeSelector,
  validateInstanceId,
  validateScopedCss
} from '../../../src/ws2-define/index.mjs';
import {
  DesignSystemError,
  normalizeAppearance
} from './tokens.mjs';

export const BREAKPOINTS = Object.freeze({
  narrowMaxPx: 640,
  mediumMinPx: 720,
  wideMinPx: 1024
});

export const FOCUS_CONTRACT = Object.freeze({
  visibleSelector: ':focus-visible',
  outlineStyle: 'solid',
  outlineWidth: '3px',
  outlineOffset: '3px',
  ringToken: 'focus.ring',
  ringVar: 'var(--lo-focus-ring)',
  skipTarget: '#main',
  note: 'Keyboard focus uses focus.ring on standard surfaces and text.inverse on inverse surfaces.'
});

export const REDUCED_MOTION_CONTRACT = Object.freeze({
  mediaQuery: '(prefers-reduced-motion: reduce)',
  durationToken: 'motion.reducedDuration',
  durationVar: 'var(--lo-motion-reduced-duration)',
  easeToken: 'motion.reducedEase',
  easeVar: 'var(--lo-motion-reduced-ease)',
  forbiddenEffects: Object.freeze(['autoplay', 'infinite animation', 'scroll-jacking'])
});

export const RESPONSIVE_CONTRACT = Object.freeze({
  approach: 'mobile-first fluid layout with narrow-screen adjustments',
  breakpoints: BREAKPOINTS,
  fluidType: 'clamp() display and section heading tokens',
  grid: 'single column by default; 2 columns >= 720px; 3 columns >= 1024px',
  media: '16 / 9 frame at desktop and 4 / 3 below 640px',
  touchTarget: 'actions keep density.touchTarget >= 44px at every breakpoint'
});

export function resolveInstanceId({
  instanceId,
  scopeKey,
  slot = 'root',
  moduleId = ''
} = {}) {
  if (instanceId !== undefined) {
    if (!validateInstanceId(instanceId)) {
      throw new DesignSystemError(
        'invalid_instance_id',
        'Invalid instance id; expected lo- followed by 12 lowercase hex chars'
      );
    }
    if (scopeKey !== undefined) {
      const derived = deriveInstanceId({ scopeKey, slot, moduleId });
      if (derived !== instanceId) {
        throw new DesignSystemError(
          'instance_id_mismatch',
          'Provided instanceId does not match the derived scope key, slot and module id'
        );
      }
    }
    return instanceId;
  }
  if (typeof scopeKey === 'string') {
    return deriveInstanceId({ scopeKey, slot, moduleId });
  }
  throw new DesignSystemError(
    'scope_required',
    'A scopeKey or instanceId is required to generate scoped styles'
  );
}

function appearanceFromOptions(options) {
  if (options.appearance) return normalizeAppearance(options.appearance);
  return normalizeAppearance({
    preset: options.preset,
    colorMode: options.colorMode,
    density: options.density,
    branding: options.branding
  });
}

function formatRule(scope, selectors, declarations) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  const scoped = list.map(selector => scope + ' ' + selector).join(',\n');
  return scoped + ' {\n' +
    declarations.map(declaration => '  ' + declaration + ';').join('\n') +
    '\n}';
}

function formatMedia(query, blocks) {
  return '@media ' + query + ' {\n' +
    blocks.map(block => block.split('\n').map(line => '  ' + line).join('\n')).join('\n') +
    '\n}';
}

function formatCompactRule(scope, selectors, declarations) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  return list.map(selector => scope + ' ' + selector).join(',') +
    '{' + declarations.join(';') + '}';
}

export function generateScopedCss(options = {}) {
  const appearance = appearanceFromOptions(options);
  const instanceId = resolveInstanceId(options);
  const scope = scopeSelector(instanceId);
  const rules = [];

  const rootDeclarations = TOKEN_DEFINITIONS.map(definition => {
    const value = appearance.cssVars[definition.cssVar];
    if (typeof value !== 'string') {
      throw new DesignSystemError('missing_token', 'Missing resolved token: ' + definition.cssVar);
    }
    return definition.cssVar + ': ' + value;
  });
  rootDeclarations.push(
    'box-sizing: border-box',
    'min-height: 100vh',
    'background: var(--lo-surface-page)',
    'color: var(--lo-text-primary)',
    'font-family: var(--lo-type-body-family)',
    'font-size: var(--lo-type-body-size)',
    'font-weight: var(--lo-type-body-weight)',
    'line-height: var(--lo-type-line-height-body)',
    'letter-spacing: var(--lo-type-tracking-body)',
    'overflow-wrap: break-word',
    '-webkit-text-size-adjust: 100%'
  );
  rules.push(scope + ' {\n' + rootDeclarations.map(line => '  ' + line + ';').join('\n') + '\n}');

  // Cancels the browser's 8px body margin; WS2 scoped CSS refuses body selectors.
  rules.push(scope + '.lo-root{margin:-8px}');

  rules.push(formatRule(scope, '*', [
    'box-sizing: border-box'
  ]));

  // Focus and accessibility utilities.
  rules.push(formatRule(scope, '.lo-skip', [
    'position: fixed',
    'top: var(--lo-space-md)',
    'left: var(--lo-space-md)',
    'z-index: 10',
    'display: inline-flex',
    'align-items: center',
    'min-height: var(--lo-density-touch-target)',
    'padding: var(--lo-space-sm) var(--lo-space-md)',
    'border-radius: var(--lo-radius-sm)',
    'background: var(--lo-action-background)',
    'color: var(--lo-action-foreground)',
    'font-family: var(--lo-type-body-family)',
    'font-weight: var(--lo-type-strong-weight)',
    'text-decoration: none',
    'transform: translateY(-200%)',
    'transition-property: transform',
    'transition-duration: var(--lo-motion-duration-fast)',
    'transition-timing-function: var(--lo-motion-ease-standard)'
  ]));
  rules.push(formatRule(scope, '.lo-skip:focus', [
    'transform: translateY(0)'
  ]));
  rules.push(formatRule(scope, '.lo-visually-hidden', [
    'position: absolute',
    'width: 1px',
    'height: 1px',
    'padding: 0',
    'margin: -1px',
    'overflow: hidden',
    'clip: rect(0, 0, 0, 0)',
    'white-space: nowrap',
    'border: 0'
  ]));
  rules.push(formatRule(scope, [
    '.lo-action:focus-visible',
    '.lo-brand:focus-visible',
    '.lo-skip:focus-visible',
    '.lo-nav a:focus-visible',
    '.lo-header-centered .lo-nav details summary:focus-visible',
    '.lo-header-bar .lo-nav details summary:focus-visible'
  ], [
    'outline: 3px solid var(--lo-focus-ring)',
    'outline-offset: 3px'
  ]));

  // The inverse foreground already meets 4.5:1 against the footer and CTA band.
  rules.push(formatRule(scope, [
    '.lo-footer .lo-brand:focus-visible',
    '.lo-footer .lo-action:focus-visible',
    '.lo-cta-band .lo-action:focus-visible'
  ], [
    'outline: 3px solid var(--lo-text-inverse)'
  ]));

  // Layout primitives.
  rules.push(formatRule(scope, '.lo-container', [
    'width: 100%',
    'max-width: var(--lo-spacing-container-max)',
    'margin-left: auto',
    'margin-right: auto'
  ]));
  rules.push(formatRule(scope, '.lo-main', [
    'display: block',
    'min-width: 0'
  ]));
  rules.push(formatRule(scope, '.lo-section', [
    'padding-top: var(--lo-density-section-pad)',
    'padding-bottom: var(--lo-density-section-pad)',
    'padding-left: max(var(--lo-density-gutter), calc((100% - var(--lo-spacing-container-max)) / 2))',
    'padding-right: max(var(--lo-density-gutter), calc((100% - var(--lo-spacing-container-max)) / 2))',
    'background: var(--lo-surface-page)',
    'color: var(--lo-text-primary)'
  ]));
  rules.push(formatRule(scope, '.lo-section + .lo-section', [
    'border-top: 1px solid var(--lo-border-subtle)'
  ]));
  rules.push(formatRule(scope, '.lo-stack', [
    'display: flex',
    'flex-direction: column',
    'gap: var(--lo-density-stack-gap)',
    'min-width: 0'
  ]));
  rules.push(formatRule(scope, '.lo-columns', [
    'display: grid',
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'align-items: start',
    'min-width: 0'
  ]));
  rules.push(formatRule(scope, '.lo-grid', [
    'display: grid',
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'min-width: 0'
  ]));
  rules.push(formatRule(scope, '.lo-content', [
    'min-width: 0',
    'max-width: var(--lo-spacing-prose-measure)'
  ]));
  // Sections share the same centered container edges; prose measure applies
  // to inner text blocks rather than shrinking the section box.
  rules.push(formatCompactRule(scope, [
    '.lo-section.lo-content',
    '.lo-section.lo-container',
    '.lo-nav.lo-section'
  ], [
    'display: block',
    'max-width: none',
    'margin-left: 0',
    'margin-right: 0'
  ]));
  // A standalone breadcrumb is one row that sits directly above its page title.
  rules.push(formatCompactRule(scope, '.lo-nav.lo-section', ['padding-bottom: 0']));
  rules.push(formatCompactRule(scope, '.lo-nav.lo-section + .lo-section', ['border-top: 0']));
  rules.push(formatCompactRule(scope, '.lo-nav.lo-section .lo-list', [
    'display: flex',
    'flex-wrap: wrap',
    'align-items: center',
    'gap: var(--lo-space-sm)',
    'width: 100%'
  ]));
  // Add space between headings/copy and the card rows, lists, panels and
  // actions that follow them.
  rules.push(formatCompactRule(scope, [
    '.lo-section:not(.lo-stack) .lo-grid:not(:first-child)',
    '.lo-section h2.lo-heading + .lo-list',
    '.lo-section h2.lo-heading + .lo-stack',
    '.lo-section h2.lo-heading + .lo-panel',
    '.lo-section h2.lo-heading + .lo-actions',
    '.lo-section h2.lo-heading + .lo-copy + .lo-stack',
    '.lo-section h2.lo-heading + .lo-copy + .lo-panel',
    '.lo-section h2.lo-heading + .lo-copy + .lo-actions',
    '.lo-section.lo-content .lo-stack + .lo-actions',
    '.lo-section .lo-nav + .lo-stack',
    '.lo-section:not(.lo-stack) .lo-columns:not(:first-child)'
  ], [
    'margin-top: var(--lo-space-lg)'
  ]));

  // Header/navigation and footer.
  rules.push(formatRule(scope, '.lo-header', [
    'background: var(--lo-surface-card)',
    'color: var(--lo-text-primary)',
    'border-bottom: 1px solid var(--lo-border-subtle)',
    'padding: var(--lo-space-md) var(--lo-density-gutter)'
  ]));
  rules.push(formatRule(scope, '.lo-nav', [
    'display: flex',
    'flex-wrap: wrap',
    'align-items: center',
    'gap: var(--lo-space-md)',
    'max-width: var(--lo-spacing-container-max)',
    'margin-left: auto',
    'margin-right: auto'
  ]));
  rules.push(formatRule(scope, '.lo-header-centered .lo-nav', [
    'justify-content: center',
    'text-align: center'
  ]));
  rules.push(formatRule(scope, '.lo-header-bar .lo-nav', [
    'position: relative',
    'justify-content: flex-start'
  ]));
  rules.push(formatRule(scope, '.lo-nav a', [
    'display: inline-flex',
    'align-items: center',
    'min-height: var(--lo-density-touch-target)',
    'padding: var(--lo-space-2xs) var(--lo-space-xs)',
    'border-radius: var(--lo-radius-xs)',
    'color: var(--lo-text-primary)',
    'font-family: var(--lo-type-body-family)',
    'text-decoration: none'
  ]));
  // The brand and breadcrumb text start on the same edge as section headings.
  rules.push(formatCompactRule(scope, [
    '.lo-header-bar .lo-brand',
    '.lo-nav.lo-section .lo-list a',
    '.lo-section .lo-nav .lo-list a'
  ], ['padding-left: 0']));
  rules.push(formatCompactRule(scope, '.lo-header-centered .lo-brand', ['justify-content: center']));
  // One Menu button pattern on phones for every navigation variant: inline
  // route links are hidden below 720px and a native Menu disclosure is shown
  // with the same summary, focus and tap-target treatment.
  rules.push(formatCompactRule(scope, '.lo-header .lo-nav .lo-actions', ['display: none', 'margin-top: 0']));
  rules.push(formatCompactRule(scope, '.lo-header .lo-nav details summary', [
    'display: inline-flex',
    'align-items: center',
    'min-height: var(--lo-density-touch-target)',
    'padding: var(--lo-space-xs) var(--lo-space-md)',
    'border: 1px solid var(--lo-border-subtle)',
    'border-radius: var(--lo-radius-sm)',
    'background: var(--lo-surface-canvas)',
    'color: var(--lo-text-primary)',
    'font-family: var(--lo-type-body-family)',
    'font-weight: var(--lo-type-strong-weight)',
    'cursor: pointer'
  ]));
  rules.push(formatCompactRule(scope, '.lo-header .lo-nav details .lo-stack a', [
    'display: flex',
    'justify-content: flex-start',
    'width: 100%',
    'padding: var(--lo-space-xs) var(--lo-space-sm)',
    'overflow-wrap: anywhere'
  ]));
  rules.push(formatCompactRule(scope, [
    '.lo-header-centered .lo-nav details',
    '.lo-header-bar .lo-nav details'
  ], ['display: block']));
  // The summary is the button; the disclosure itself draws no second frame.
  rules.push(formatCompactRule(scope, '.lo-header .lo-nav details', [
    'padding: 0',
    'border: 0',
    'background: transparent'
  ]));
  rules.push(formatCompactRule(scope, '.lo-header-bar .lo-nav details .lo-stack', [
    'position: absolute',
    'top: 100%',
    'left: 0',
    'right: 0',
    'z-index: 10',
    'padding: var(--lo-space-md)',
    'border: 1px solid var(--lo-border-strong)',
    'border-radius: var(--lo-radius-md)',
    'background: var(--lo-surface-card)'
  ]));
  rules.push(formatRule(scope, '.lo-footer', [
    'background: var(--lo-surface-inverse)',
    'color: var(--lo-text-inverse)',
    'padding-top: var(--lo-space-xl)',
    'padding-bottom: var(--lo-space-xl)',
    'padding-left: max(var(--lo-density-gutter), calc((100% - var(--lo-spacing-container-max)) / 2))',
    'padding-right: max(var(--lo-density-gutter), calc((100% - var(--lo-spacing-container-max)) / 2))'
  ]));
  rules.push(formatRule(scope, '.lo-footer .lo-brand', [
    'color: var(--lo-text-inverse)'
  ]));
  rules.push(formatRule(scope, '.lo-footer-columns', [
    'display: grid',
    'grid-template-columns: 1fr',
    'gap: var(--lo-density-grid-gap)',
    'align-items: start'
  ]));

  // Typography primitives.
  rules.push(formatRule(scope, '.lo-brand', [
    'display: inline-flex',
    'align-items: center',
    'min-height: var(--lo-density-touch-target)',
    'font-family: var(--lo-type-display-family)',
    'font-weight: var(--lo-type-strong-weight)',
    'color: var(--lo-text-primary)',
    'text-decoration: none'
  ]));
  rules.push(formatRule(scope, '.lo-eyebrow', [
    'display: inline-block',
    'font-family: var(--lo-type-label-family)',
    'font-size: var(--lo-type-eyebrow-size)',
    'font-weight: var(--lo-type-strong-weight)',
    'line-height: 1.2',
    'letter-spacing: var(--lo-type-tracking-eyebrow)',
    'text-transform: uppercase',
    'color: var(--lo-text-accent)'
  ]));
  rules.push(formatRule(scope, '.lo-heading', [
    'margin-top: 0',
    'margin-bottom: var(--lo-space-xs)',
    'font-family: var(--lo-type-display-family)',
    'font-weight: var(--lo-type-heading-weight)',
    'line-height: var(--lo-type-line-height-tight)',
    'letter-spacing: var(--lo-type-tracking-display)',
    'color: var(--lo-text-primary)',
    'overflow-wrap: break-word'
  ]));
  rules.push(formatRule(scope, 'h1.lo-heading', [
    'font-size: var(--lo-type-display-size)',
    'font-weight: var(--lo-type-display-weight)'
  ]));
  rules.push(formatRule(scope, 'h2.lo-heading', [
    'font-size: var(--lo-type-h2-size)'
  ]));
  rules.push(formatRule(scope, 'h3.lo-heading', [
    'font-size: var(--lo-type-h3-size)'
  ]));
  rules.push(formatRule(scope, '.lo-copy', [
    'margin-top: 0',
    'margin-bottom: var(--lo-space-xs)',
    'max-width: var(--lo-spacing-prose-measure)',
    'font-family: var(--lo-type-body-family)',
    'font-size: var(--lo-type-body-size)',
    'line-height: var(--lo-type-line-height-body)',
    'letter-spacing: var(--lo-type-tracking-body)',
    'color: var(--lo-text-secondary)'
  ]));
  rules.push(formatRule(scope, '.lo-prose', [
    'margin-top: 0',
    'margin-bottom: 0',
    'max-width: var(--lo-spacing-prose-measure)',
    'font-family: var(--lo-type-body-family)',
    'font-size: var(--lo-type-body-size)',
    'line-height: var(--lo-type-line-height-body)',
    'color: var(--lo-text-primary)'
  ]));
  rules.push(formatRule(scope, '.lo-list', [
    'padding-left: 0',
    'margin-top: 0',
    'margin-bottom: 0',
    'list-style: none'
  ]));

  // Hero/service/about/CTA module variants.
  rules.push(formatRule(scope, '.lo-hero-editorial', [
    'text-align: left'
  ]));
  rules.push(formatRule(scope, '.lo-hero-editorial .lo-heading', [
    'max-width: 24ch',
    'margin-left: 0',
    'margin-right: 0'
  ]));
  rules.push(formatRule(scope, [
    '.lo-hero-editorial .lo-copy',
    '.lo-hero-editorial .lo-prose'
  ], [
    'margin-left: 0',
    'margin-right: 0'
  ]));
  rules.push(formatRule(scope, [
    '.lo-hero-split',
    '.lo-about-split'
  ], [
    'display: grid',
    'grid-template-columns: minmax(0, 1fr)',
    'gap: var(--lo-density-grid-gap)',
    'align-items: center',
    'min-width: 0'
  ]));
  rules.push(formatRule(scope, '.lo-cta-inline', [
    'background: var(--lo-surface-canvas)'
  ]));
  rules.push(formatRule(scope, '.lo-cta-band', [
    'background: var(--lo-surface-inverse)',
    'color: var(--lo-text-inverse)'
  ]));
  rules.push(formatRule(scope, [
    '.lo-cta-band .lo-heading',
    '.lo-cta-band .lo-eyebrow',
    '.lo-cta-band .lo-copy',
    '.lo-cta-band .lo-prose'
  ], [
    'color: var(--lo-text-inverse)'
  ]));

  // Surface, card and media primitives.
  rules.push(formatRule(scope, '.lo-panel', [
    'min-width: 0',
    'padding: var(--lo-density-card-pad)',
    'border: 1px solid var(--lo-border-subtle)',
    'border-radius: var(--lo-radius-md)',
    'background: var(--lo-surface-card)',
    'color: var(--lo-text-primary)'
  ]));
  rules.push(formatRule(scope, '.lo-panel[role="region"]', [
    'position: relative',
    'display: flex',
    'align-items: flex-end',
    'aspect-ratio: 16 / 9',
    'padding: 0',
    'overflow: hidden',
    'border-color: var(--lo-border-strong)',
    'background: repeating-linear-gradient(135deg, var(--lo-surface-canvas) 0 1.5rem, var(--lo-border-subtle) 1.5rem 3rem)'
  ]));
  rules.push(formatRule(scope, '.lo-panel[role="region"] .lo-eyebrow', [
    'margin: var(--lo-space-md)',
    'padding: var(--lo-space-2xs) var(--lo-space-xs)',
    'border-radius: var(--lo-radius-xs)',
    'background: var(--lo-surface-card)',
    'color: var(--lo-text-primary)'
  ]));
  rules.push(formatRule(scope, '.lo-card', [
    'display: flex',
    'flex-direction: column',
    'gap: var(--lo-space-sm)',
    'min-width: 0',
    'padding: var(--lo-density-card-pad)',
    'border: 1px solid var(--lo-border-subtle)',
    'border-radius: var(--lo-radius-md)',
    'background: var(--lo-surface-card)',
    'color: var(--lo-text-primary)'
  ]));

  // Button/action primitives.
  rules.push(formatRule(scope, '.lo-actions', [
    'display: flex',
    'flex-wrap: wrap',
    'align-items: center',
    'gap: var(--lo-space-sm)',
    'margin-top: var(--lo-space-xs)'
  ]));
  rules.push(formatRule(scope, '.lo-action', [
    'display: inline-flex',
    'align-items: center',
    'justify-content: center',
    'gap: var(--lo-space-xs)',
    'min-height: var(--lo-density-touch-target)',
    'min-width: var(--lo-density-touch-target)',
    'padding: var(--lo-space-xs) var(--lo-space-lg)',
    'border: 2px solid var(--lo-action-background)',
    'border-radius: var(--lo-radius-sm)',
    'background: var(--lo-action-background)',
    'color: var(--lo-action-foreground)',
    'font-family: var(--lo-type-body-family)',
    'font-size: var(--lo-type-body-size)',
    'font-weight: var(--lo-type-strong-weight)',
    'line-height: 1.2',
    'text-align: center',
    'text-decoration: none',
    'cursor: pointer',
    'transition-property: background-color, border-color, color, transform',
    'transition-duration: var(--lo-motion-duration-fast)',
    'transition-timing-function: var(--lo-motion-ease-standard)'
  ]));
  rules.push(formatRule(scope, '.lo-action:hover', [
    'border-color: var(--lo-border-strong)'
  ]));
  rules.push(formatRule(scope, '.lo-action:active', [
    'transform: translateY(1px)'
  ]));

  // Responsive layout: mobile-first base above, widen at 720/1024px.
  rules.push(formatMedia('(min-width: ' + BREAKPOINTS.mediumMinPx + 'px)', [
    formatCompactRule(scope, [
      '.lo-header-centered .lo-nav .lo-actions',
      '.lo-header-bar .lo-nav .lo-actions'
    ], [
      'display: flex',
      'flex-wrap: wrap',
      'gap: var(--lo-space-sm)'
    ]),
    formatCompactRule(scope, '.lo-header-centered .lo-nav .lo-actions', [
      'justify-content: center'
    ]),
    formatCompactRule(scope, [
      '.lo-header-centered .lo-nav details',
      '.lo-header-bar .lo-nav details'
    ], ['display: none']),
    formatRule(scope, [
      '.lo-grid',
      '.lo-columns',
      '.lo-footer-columns'
    ], [
      'grid-template-columns: repeat(2, minmax(0, 1fr))'
    ]),
    // Split sections wrap a nested .lo-columns grid; keep the outer section one
    // column so the content column is not squeezed to half the row.
    formatRule(scope, [
      '.lo-hero-split',
      '.lo-about-split'
    ], [
      'grid-template-columns: minmax(0, 1fr)'
    ])
  ]));
  rules.push(formatMedia('(min-width: ' + BREAKPOINTS.wideMinPx + 'px)', [
    formatRule(scope, '.lo-grid', [
      'grid-template-columns: repeat(3, minmax(0, 1fr))'
    ])
  ]));
  // Card rows fit the number of cards rather than leaving empty grid tracks.
  // Repeated classes raise specificity above variant defaults without !important.
  const fitRule = (selectors, columns) => {
    const list = Array.isArray(selectors) ? selectors : [selectors];
    return list.map(selector => scope + ' ' + selector).join(',') +
      '{grid-template-columns:' + columns + '}';
  };
  const fit = (pseudo, columns) => fitRule([
    '.lo-grid.lo-grid.lo-grid:where(:has(.lo-card' + pseudo + '))',
    '.lo-grid.lo-grid.lo-grid:where(:not(:has(.lo-card)):has(.lo-stack' + pseudo + '))'
  ], columns);
  rules.push(formatMedia('(min-width: ' + BREAKPOINTS.mediumMinPx + 'px)', [
    fit(':nth-child(2):last-child', 'repeat(2,minmax(0,1fr))'),
    fit(':nth-child(3):last-child', 'repeat(3,minmax(0,1fr))'),
    fit(':nth-child(4):last-child', 'repeat(2,minmax(0,1fr))'),
    fit(':nth-child(n+5):last-child', 'repeat(3,minmax(0,1fr))')
  ]));
  rules.push(formatMedia('(min-width: ' + BREAKPOINTS.wideMinPx + 'px)', [
    fit(':nth-child(4):last-child', 'repeat(4,minmax(0,1fr))')
  ]));
  rules.push(fit(':only-child', 'minmax(0,1fr)'));
  rules.push(formatMedia('(max-width: ' + BREAKPOINTS.narrowMaxPx + 'px)', [
    formatRule(scope, '.lo-section', [
      'padding-top: var(--lo-space-2xl)',
      'padding-bottom: var(--lo-space-2xl)',
      'padding-left: var(--lo-density-gutter)',
      'padding-right: var(--lo-density-gutter)'
    ]),
    formatRule(scope, '.lo-actions', [
      'flex-direction: column',
      'align-items: stretch'
    ]),
    formatRule(scope, '.lo-action', [
      'width: 100%'
    ]),
    formatRule(scope, '.lo-panel[role="region"]', [
      'aspect-ratio: 4 / 3'
    ]),
    formatRule(scope, '.lo-header .lo-nav', [
      'justify-content: flex-start'
    ])
  ]));

  // Reduced motion: force 0ms/linear and remove transforms.
  rules.push(formatMedia('(prefers-reduced-motion: reduce)', [
    formatRule(scope, [
      '.lo-action',
      '.lo-skip'
    ], [
      'transition-duration: var(--lo-motion-reduced-duration)',
      'transition-timing-function: var(--lo-motion-reduced-ease)'
    ]),
    formatRule(scope, [
      '.lo-action:active',
      '.lo-skip:focus'
    ], [
      'transform: none'
    ])
  ]));

  const css = rules.join('\n\n') + '\n';
  const checked = validateScopedCss(css, {
    instanceId,
    allowedVars: appearance.cssVars
  });
  if (!checked.ok) {
    throw new DesignSystemError(
      'invalid_scoped_css',
      'Generated CSS failed the WS2 scoped CSS contract: ' + checked.errors.join(', '),
      checked.errors.map(code => Object.freeze({ code, path: 'css', message: code }))
    );
  }
  return css;
}

export const buildScopedCss = generateScopedCss;
export const buildScopedStyles = generateScopedCss;
