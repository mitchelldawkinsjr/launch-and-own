// WS16 scoped style contributions (M3 hub #313, work thread #360).
//
// Adds bounded, token-only scoped CSS for the five people/editorial variants
// on top of the WS4 generated stylesheet. Every rule is scoped under the root
// [data-lo-scope="lo-<12 hex>"] and the deterministic module instance scope so
// it passes WS2 validateScopedCss. No raw colors, no url(), no motion and no
// global selectors. Pure ESM.

import { scopeSelector } from '../../../../src/ws2-define/index.mjs';

const countFitRule = (selector, declaration) => Object.freeze({
  selector: '.lo-grid:where(:has(.lo-card' + selector + '))',
  declarations: Object.freeze([declaration])
});

const gridCountFit = {
  medium: Object.freeze([
    countFitRule(':only-child', 'grid-template-columns: minmax(0, 1fr)'),
    countFitRule(':nth-child(3):last-child', 'grid-template-columns: repeat(3, minmax(0, 1fr))')
  ]),
  wide: Object.freeze([
    countFitRule(':nth-child(2):last-child', 'grid-template-columns: repeat(2, minmax(0, 1fr))'),
    countFitRule(':nth-child(4):last-child', 'grid-template-columns: repeat(4, minmax(0, 1fr))')
  ]),
  extraWide: Object.freeze([
    countFitRule(':only-child', 'grid-template-columns: minmax(0, 1fr)'),
    countFitRule(':nth-child(2):last-child', 'grid-template-columns: repeat(2, minmax(0, 1fr))'),
    countFitRule(':nth-child(3):last-child', 'grid-template-columns: repeat(3, minmax(0, 1fr))')
  ])
};

export const WS16_STYLE_CONTRIBUTIONS = Object.freeze({
  'team.people-grid': Object.freeze({
    summary: 'Portrait-first responsive people cards with 1/2/3/4-column progression and CSS-only portrait frames.',
    rules: Object.freeze({
      base: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: 1fr']) }),
        Object.freeze({
          selector: '.lo-card .lo-panel[role="region"]',
          declarations: Object.freeze(['aspect-ratio: 3 / 4', 'border-radius: var(--lo-radius-md)'])
        }),
        Object.freeze({
          selector: '.lo-card .lo-eyebrow',
          declarations: Object.freeze(['color: var(--lo-text-secondary)'])
        }),
        Object.freeze({
          selector: '.lo-card .lo-copy',
          declarations: Object.freeze(['font-size: var(--lo-type-small-size)'])
        })
      ]),
      medium: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: repeat(2, minmax(0, 1fr))']) }),
        ...gridCountFit.medium
      ]),
      wide: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: repeat(3, minmax(0, 1fr))']) }),
        ...gridCountFit.wide
      ]),
      extraWide: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: repeat(4, minmax(0, 1fr))']) }),
        ...gridCountFit.extraWide
      ])
    })
  }),
  'team.featured-person': Object.freeze({
    summary: 'Magazine profile spread pairing a tall CSS-only portrait frame with measured bio prose on wide screens.',
    rules: Object.freeze({
      base: Object.freeze([
        Object.freeze({ selector: '.lo-columns', declarations: Object.freeze(['grid-template-columns: 1fr', 'align-items: start']) }),
        Object.freeze({
          selector: '.lo-panel[role="region"]',
          declarations: Object.freeze(['aspect-ratio: 4 / 5', 'border-radius: var(--lo-radius-lg)'])
        }),
        Object.freeze({
          selector: '.lo-prose',
          declarations: Object.freeze(['max-width: var(--lo-spacing-prose-measure)'])
        })
      ]),
      medium: Object.freeze([
        Object.freeze({
          selector: '.lo-columns',
          declarations: Object.freeze(['grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr)'])
        })
      ]),
      wide: Object.freeze([
        Object.freeze({ selector: '.lo-columns', declarations: Object.freeze(['gap: var(--lo-space-xl)']) })
      ])
    })
  }),
  'blog.article-grid': Object.freeze({
    summary: 'Landscape-media article cards in a 1/2/3-column grid with mono metadata rows and real link targets.',
    rules: Object.freeze({
      base: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: 1fr']) }),
        Object.freeze({
          selector: '.lo-card .lo-panel[role="region"]',
          declarations: Object.freeze(['aspect-ratio: 16 / 10'])
        }),
        Object.freeze({
          selector: '.lo-card .lo-copy',
          declarations: Object.freeze(['font-size: var(--lo-type-small-size)'])
        }),
        Object.freeze({
          selector: '.lo-card .lo-actions',
          declarations: Object.freeze(['margin-top: var(--lo-space-2xs)'])
        })
      ]),
      medium: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: repeat(2, minmax(0, 1fr))']) }),
        ...gridCountFit.medium
      ]),
      wide: Object.freeze([
        Object.freeze({ selector: '.lo-grid', declarations: Object.freeze(['grid-template-columns: repeat(3, minmax(0, 1fr))']) }),
        ...gridCountFit.wide
      ])
    })
  }),
  'blog.article-list': Object.freeze({
    summary: 'Single-column editorial list with wide dividers, no card frames and readable metadata rows.',
    rules: Object.freeze({
      base: Object.freeze([
        Object.freeze({ selector: '.lo-stack', declarations: Object.freeze(['gap: 0']) }),
        Object.freeze({
          selector: '.lo-stack article.lo-stack',
          declarations: Object.freeze([
            'gap: var(--lo-space-xs)',
            'padding-top: var(--lo-space-lg)',
            'padding-bottom: var(--lo-space-lg)',
            'border-top: 1px solid var(--lo-border-subtle)'
          ])
        }),
        Object.freeze({
          selector: '.lo-stack article.lo-stack:first-child',
          declarations: Object.freeze(['border-top: 0', 'padding-top: 0'])
        }),
        Object.freeze({
          selector: 'article.lo-stack .lo-copy',
          declarations: Object.freeze(['font-size: var(--lo-type-small-size)'])
        })
      ]),
      medium: Object.freeze([
        Object.freeze({
          selector: 'article.lo-stack',
          declarations: Object.freeze(['padding-top: var(--lo-space-xl)', 'padding-bottom: var(--lo-space-xl)'])
        })
      ]),
      wide: Object.freeze([
        Object.freeze({
          selector: 'article.lo-stack .lo-prose',
          declarations: Object.freeze(['max-width: var(--lo-spacing-prose-measure)'])
        })
      ])
    })
  }),
  'page-introduction.breadcrumb-banner': Object.freeze({
    summary: 'Breadcrumb trail above a compact introduction header with an optional framed visual panel that stacks on mobile.',
    rules: Object.freeze({
      base: Object.freeze([
        Object.freeze({
          selector: '.lo-nav',
          declarations: Object.freeze(['max-width: none', 'margin-left: 0', 'margin-right: 0', 'justify-content: flex-start'])
        }),
        Object.freeze({
          selector: '.lo-nav .lo-list',
          declarations: Object.freeze(['display: flex', 'flex-wrap: wrap', 'align-items: center', 'gap: var(--lo-space-sm)'])
        }),
        Object.freeze({
          selector: '.lo-nav a',
          declarations: Object.freeze(['min-height: var(--lo-density-touch-target)', 'display: inline-flex', 'align-items: center'])
        }),
        Object.freeze({
          selector: '.lo-columns',
          declarations: Object.freeze(['grid-template-columns: 1fr', 'align-items: center'])
        }),
        Object.freeze({
          selector: '.lo-panel[role="region"]',
          declarations: Object.freeze(['aspect-ratio: 16 / 9'])
        })
      ]),
      medium: Object.freeze([
        Object.freeze({
          selector: '.lo-columns',
          declarations: Object.freeze(['grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr)'])
        })
      ]),
      wide: Object.freeze([
        Object.freeze({
          selector: '.lo-nav .lo-list',
          declarations: Object.freeze(['gap: var(--lo-space-sm)'])
        })
      ])
    })
  })
});

export const WS16_STYLE_CONTRACT = Object.freeze({
  schema: 'launch-and-own/ws16-styles',
  version: 1,
  tokenPolicy: 'Every declaration consumes only --lo-* tokens from the frozen 63-token WS2/WS4 design system.',
  breakpoints: Object.freeze({ narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024, extraWideMinPx: 1440 }),
  reducedMotion: 'WS16 adds no animation; inherited WS4 prefers-reduced-motion rules force 0ms transitions and remove transforms.',
  variants: Object.freeze(Object.keys(WS16_STYLE_CONTRIBUTIONS))
});

function formatRule(scope, selector, declarations) {
  return scope + ' ' + selector + '{' + declarations.join(';') + '}';
}

function formatMedia(query, blocks) {
  return '@media ' + query + '{' +
    blocks.join('') +
    '}';
}

export function buildWs16StyleCss({
  rootId,
  modules = []
} = {}) {
  if (!Array.isArray(modules)) throw new TypeError('WS16 style modules must be an array');
  const rootScope = scopeSelector(rootId);
  const blocks = [];
  for (const entry of modules) {
    if (!entry || typeof entry.moduleId !== 'string') continue;
    const contribution = WS16_STYLE_CONTRIBUTIONS[entry.moduleId];
    if (!contribution) continue;
    const moduleScope = rootScope + ' ' + scopeSelector(entry.instanceId);
    const rules = contribution.rules;
    for (const rule of rules.base ?? []) {
      blocks.push(formatRule(moduleScope, rule.selector, rule.declarations));
    }
    if (rules.medium?.length) {
      blocks.push(formatMedia('(min-width: 720px)', rules.medium.map(rule =>
        formatRule(moduleScope, rule.selector, rule.declarations))));
    }
    if (rules.wide?.length) {
      blocks.push(formatMedia('(min-width: 1024px)', rules.wide.map(rule =>
        formatRule(moduleScope, rule.selector, rule.declarations))));
    }
    if (rules.extraWide?.length) {
      blocks.push(formatMedia('(min-width: 1440px)', rules.extraWide.map(rule =>
        formatRule(moduleScope, rule.selector, rule.declarations))));
    }
  }
  return blocks.length === 0 ? '' : blocks.join('') + '\n';
}
