// WS2 visual direction and semantic token contract (hub #313, work thread #317).
//
// Two original design presets ("fieldnote" and "signal"), each with light and
// dark color modes, resolve to a closed set of semantic tokens. Modules consume
// var(--lo-*) tokens only; no raw palette values, external fonts or remote
// assets. Pure data/helpers: no Node built-ins, no provider calls, no runtime
// wiring.

export const COLOR_MODES = Object.freeze(['light', 'dark']);
export const DENSITY_MODES = Object.freeze(['comfortable', 'compact']);
export const TOKEN_GROUPS = Object.freeze([
  'surfaces',
  'contrast',
  'spacing',
  'type',
  'motion',
  'radius',
  'density'
]);

// camelCase -> kebab-case for CSS custom property names.
export function cssVarFor(tokenName) {
  const kebab = String(tokenName)
    .replace(/\./g, '-')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
  return '--lo-' + kebab;
}

const token = (name, group, type, description) =>
  Object.freeze({ name, group, type, description, cssVar: cssVarFor(name) });

export const TOKEN_DEFINITIONS = Object.freeze([
  // Surfaces
  token('surface.page', 'surfaces', 'color', 'Default page background.'),
  token('surface.canvas', 'surfaces', 'color', 'Alternate band/canvas background.'),
  token('surface.card', 'surfaces', 'color', 'Card and raised panel background.'),
  token('surface.inverse', 'surfaces', 'color', 'Inverse band/footer surface.'),
  token('border.subtle', 'surfaces', 'color', 'Decorative dividers and card borders.'),
  token('border.strong', 'surfaces', 'color', 'Interactive/control borders; >= 3:1 against surfaces.'),

  // Contrast / text and action
  token('text.primary', 'contrast', 'color', 'Primary text on page and card surfaces.'),
  token('text.secondary', 'contrast', 'color', 'Secondary body/meta text on page and card surfaces.'),
  token('text.accent', 'contrast', 'color', 'Accent/link text on page and card surfaces.'),
  token('text.inverse', 'contrast', 'color', 'Text on surface.inverse.'),
  token('action.background', 'contrast', 'color', 'Primary action background.'),
  token('action.foreground', 'contrast', 'color', 'Text/icon on action.background.'),
  token('focus.ring', 'contrast', 'color', 'Focus-visible ring against page and card surfaces.'),

  // Spacing
  token('space.2xs', 'spacing', 'dimension', 'Spacing scale step 1.'),
  token('space.xs', 'spacing', 'dimension', 'Spacing scale step 2.'),
  token('space.sm', 'spacing', 'dimension', 'Spacing scale step 3.'),
  token('space.md', 'spacing', 'dimension', 'Spacing scale step 4.'),
  token('space.lg', 'spacing', 'dimension', 'Spacing scale step 5.'),
  token('space.xl', 'spacing', 'dimension', 'Spacing scale step 6.'),
  token('space.2xl', 'spacing', 'dimension', 'Spacing scale step 7.'),
  token('space.3xl', 'spacing', 'dimension', 'Spacing scale step 8.'),
  token('space.4xl', 'spacing', 'dimension', 'Spacing scale step 9.'),
  token('spacing.containerMax', 'spacing', 'dimension', 'Maximum page container width.'),
  token('spacing.proseMeasure', 'spacing', 'length', 'Maximum prose line measure.'),

  // Type
  token('type.displayFamily', 'type', 'fontFamily', 'System-only display font stack.'),
  token('type.bodyFamily', 'type', 'fontFamily', 'System-only body font stack.'),
  token('type.monoFamily', 'type', 'fontFamily', 'System-only monospace stack.'),
  token('type.labelFamily', 'type', 'fontFamily', 'Eyebrow/label font stack.'),
  token('type.displaySize', 'type', 'dimension', 'Hero display size.'),
  token('type.h2Size', 'type', 'dimension', 'Section heading size.'),
  token('type.h3Size', 'type', 'dimension', 'Card/subheading size.'),
  token('type.bodySize', 'type', 'dimension', 'Body copy size.'),
  token('type.smallSize', 'type', 'dimension', 'Small/meta copy size.'),
  token('type.eyebrowSize', 'type', 'dimension', 'Eyebrow/label size.'),
  token('type.displayWeight', 'type', 'number', 'Display heading weight.'),
  token('type.headingWeight', 'type', 'number', 'Section heading weight.'),
  token('type.bodyWeight', 'type', 'number', 'Body weight.'),
  token('type.strongWeight', 'type', 'number', 'Strong/emphasis weight.'),
  token('type.lineHeightTight', 'type', 'number', 'Display/heading line height.'),
  token('type.lineHeightBody', 'type', 'number', 'Body line height.'),
  token('type.trackingDisplay', 'type', 'length', 'Display letter spacing.'),
  token('type.trackingBody', 'type', 'length', 'Body letter spacing.'),
  token('type.trackingEyebrow', 'type', 'length', 'Eyebrow letter spacing.'),

  // Motion
  token('motion.durationFast', 'motion', 'duration', 'Fast interaction duration.'),
  token('motion.durationBase', 'motion', 'duration', 'Base interaction duration.'),
  token('motion.durationSlow', 'motion', 'duration', 'Slow reveal duration.'),
  token('motion.easeStandard', 'motion', 'easing', 'Standard easing curve.'),
  token('motion.easeEmphasized', 'motion', 'easing', 'Emphasized easing curve.'),
  token('motion.reducedDuration', 'motion', 'duration', 'Duration under prefers-reduced-motion.'),
  token('motion.reducedEase', 'motion', 'easing', 'Easing under prefers-reduced-motion.'),

  // Radius
  token('radius.none', 'radius', 'dimension', 'No radius.'),
  token('radius.xs', 'radius', 'dimension', 'Extra-small radius.'),
  token('radius.sm', 'radius', 'dimension', 'Small radius.'),
  token('radius.md', 'radius', 'dimension', 'Medium radius (cards/controls).'),
  token('radius.lg', 'radius', 'dimension', 'Large radius (feature panels).'),
  token('radius.pill', 'radius', 'dimension', 'Pill radius for tags/buttons.'),

  // Density
  token('density.controlHeight', 'density', 'dimension', 'Minimum control height.'),
  token('density.touchTarget', 'density', 'dimension', 'Minimum touch target (>= 44px).'),
  token('density.sectionPad', 'density', 'dimension', 'Vertical section padding.'),
  token('density.cardPad', 'density', 'dimension', 'Card interior padding.'),
  token('density.stackGap', 'density', 'dimension', 'Vertical stack gap.'),
  token('density.gridGap', 'density', 'dimension', 'Grid gap.'),
  token('density.gutter', 'density', 'dimension', 'Horizontal page gutter.')
]);

export const TOKEN_NAMES = Object.freeze(TOKEN_DEFINITIONS.map(entry => entry.name));
export const TOKEN_INDEX = Object.freeze(
  Object.fromEntries(TOKEN_DEFINITIONS.map(entry => [entry.name, entry]))
);

const SPACING_SCALE = Object.freeze({
  'space.2xs': '4px',
  'space.xs': '8px',
  'space.sm': '12px',
  'space.md': '16px',
  'space.lg': '24px',
  'space.xl': '32px',
  'space.2xl': '48px',
  'space.3xl': '64px',
  'space.4xl': '96px'
});

export const DENSITY_TOKENS = Object.freeze({
  comfortable: Object.freeze({
    'density.controlHeight': '48px',
    'density.touchTarget': '44px',
    'density.sectionPad': '96px',
    'density.cardPad': '32px',
    'density.stackGap': '24px',
    'density.gridGap': '24px',
    'density.gutter': '24px'
  }),
  compact: Object.freeze({
    'density.controlHeight': '40px',
    'density.touchTarget': '44px',
    'density.sectionPad': '64px',
    'density.cardPad': '24px',
    'density.stackGap': '16px',
    'density.gridGap': '16px',
    'density.gutter': '16px'
  })
});

export const MOTION_SAFETY = Object.freeze({
  reducedMotionQuery: '(prefers-reduced-motion: reduce)',
  reducedDuration: '0ms',
  reducedEase: 'linear',
  forbidInfiniteAnimation: true,
  forbidAutoplay: true,
  maxDurationMs: 420,
  note:
    'Motion is limited to short transitions/reveals; reduced motion forces motion.reducedDuration ' +
    '(0ms) and motion.reducedEase (linear). No autoplay, infinite animation or scroll-jacking.'
});

const CONTRAST_PAIRS = Object.freeze([
  Object.freeze({ id: 'text.primary/surface.page', foreground: 'text.primary', background: 'surface.page', min: 4.5 }),
  Object.freeze({ id: 'text.primary/surface.card', foreground: 'text.primary', background: 'surface.card', min: 4.5 }),
  Object.freeze({ id: 'text.secondary/surface.page', foreground: 'text.secondary', background: 'surface.page', min: 4.5 }),
  Object.freeze({ id: 'text.secondary/surface.card', foreground: 'text.secondary', background: 'surface.card', min: 4.5 }),
  Object.freeze({ id: 'text.accent/surface.page', foreground: 'text.accent', background: 'surface.page', min: 4.5 }),
  Object.freeze({ id: 'text.accent/surface.card', foreground: 'text.accent', background: 'surface.card', min: 4.5 }),
  Object.freeze({ id: 'action.foreground/action.background', foreground: 'action.foreground', background: 'action.background', min: 4.5 }),
  Object.freeze({ id: 'text.inverse/surface.inverse', foreground: 'text.inverse', background: 'surface.inverse', min: 4.5 }),
  Object.freeze({ id: 'border.strong/surface.page', foreground: 'border.strong', background: 'surface.page', min: 3 }),
  Object.freeze({ id: 'border.strong/surface.card', foreground: 'border.strong', background: 'surface.card', min: 3 }),
  Object.freeze({ id: 'focus.ring/surface.page', foreground: 'focus.ring', background: 'surface.page', min: 3 }),
  Object.freeze({ id: 'focus.ring/surface.card', foreground: 'focus.ring', background: 'surface.card', min: 3 })
]);

export const CONTRAST_CONTRACT = Object.freeze({
  standard: 'WCAG 2.2 AA',
  textMinimum: 4.5,
  largeTextMinimum: 3,
  uiMinimum: 3,
  pairs: CONTRAST_PAIRS,
  note:
    'Every preset and color mode must satisfy all listed pairs. Ratios are computed from the ' +
    'resolved #rrggbb values; no contrast ratio is assumed from a palette name.'
});

const PALETTES = Object.freeze({
  fieldnote: Object.freeze({
    light: Object.freeze({
      'surface.page': '#f7f1e5',
      'surface.canvas': '#efe6d4',
      'surface.card': '#fffaf0',
      'surface.inverse': '#1f2a24',
      'border.subtle': '#d8ccb6',
      'border.strong': '#7a6a54',
      'text.primary': '#1e2620',
      'text.secondary': '#4e5a4f',
      'text.accent': '#8a3b1f',
      'text.inverse': '#f7f1e5',
      'action.background': '#8a3b1f',
      'action.foreground': '#fffaf0',
      'focus.ring': '#2d5f7a'
    }),
    dark: Object.freeze({
      'surface.page': '#151b17',
      'surface.canvas': '#1c241f',
      'surface.card': '#222c26',
      'surface.inverse': '#f2ead9',
      'border.subtle': '#38453d',
      'border.strong': '#8a9a8d',
      'text.primary': '#f4eee1',
      'text.secondary': '#bcc7b9',
      'text.accent': '#f0a67c',
      'text.inverse': '#1b241f',
      'action.background': '#f0a67c',
      'action.foreground': '#1b130d',
      'focus.ring': '#9fd0f0'
    })
  }),
  signal: Object.freeze({
    light: Object.freeze({
      'surface.page': '#f4f7fb',
      'surface.canvas': '#e8eef6',
      'surface.card': '#ffffff',
      'surface.inverse': '#0c1424',
      'border.subtle': '#d3dce8',
      'border.strong': '#5a6b82',
      'text.primary': '#101a2b',
      'text.secondary': '#43526a',
      'text.accent': '#0b4fd6',
      'text.inverse': '#f4f7fb',
      'action.background': '#1457e0',
      'action.foreground': '#ffffff',
      'focus.ring': '#0a5bd3'
    }),
    dark: Object.freeze({
      'surface.page': '#0b1019',
      'surface.canvas': '#111827',
      'surface.card': '#151d2b',
      'surface.inverse': '#f2f5fa',
      'border.subtle': '#263247',
      'border.strong': '#7d8da6',
      'text.primary': '#f5f8fc',
      'text.secondary': '#b3bfd1',
      'text.accent': '#7fb2ff',
      'text.inverse': '#0b1019',
      'action.background': '#7fb2ff',
      'action.foreground': '#07101f',
      'focus.ring': '#ffcf5c'
    })
  })
});

export const PRESETS = Object.freeze({
  fieldnote: Object.freeze({
    id: 'fieldnote',
    name: 'Fieldnote',
    direction:
      'Warm editorial journal: paper surfaces, bookish serif display type, generous line height, ' +
      'soft corners and calm spacing. Reads like a well-set neighborhood publication.',
    keywords: Object.freeze(['editorial', 'tactile', 'warm', 'patient', 'human']),
    signatureMoves: Object.freeze([
      'Serif display headings paired with a humanist system sans body.',
      'Warm paper and clay palette with strong ink contrast.',
      'Soft 14px card radius, 1px rules and roomy vertical rhythm.',
      'Centered header and stacked service list; editorial hero.'
    ]),
    avoid: Object.freeze([
      'Neon gradients, glassmorphism or glossy 3D effects.',
      'All-caps display blocks or tight compressed tracking.',
      'Generic stock-photo hero collages or remote font loading.'
    ]),
    defaultColorMode: 'light',
    defaultDensity: 'comfortable',
    supportedModuleIds: Object.freeze([
      'header.centered',
      'hero.editorial',
      'services.stack',
      'about.prose',
      'contact.direct',
      'contact.form',
      'cta.inline',
      'footer.minimal'
    ]),
    defaultModules: Object.freeze([
      'header.centered',
      'hero.editorial',
      'services.stack',
      'about.prose',
      'contact.direct',
      'footer.minimal'
    ]),
    palettes: PALETTES.fieldnote,
    tokens: Object.freeze({
      'spacing.containerMax': '1080px',
      'spacing.proseMeasure': '64ch',
      'type.displayFamily': '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
      'type.bodyFamily': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
      'type.monoFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      'type.labelFamily': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
      'type.displaySize': 'clamp(2.75rem, 6vw, 4.75rem)',
      'type.h2Size': 'clamp(1.9rem, 3.8vw, 2.75rem)',
      'type.h3Size': '1.25rem',
      'type.bodySize': '1.0625rem',
      'type.smallSize': '0.9rem',
      'type.eyebrowSize': '0.8125rem',
      'type.displayWeight': '600',
      'type.headingWeight': '600',
      'type.bodyWeight': '400',
      'type.strongWeight': '700',
      'type.lineHeightTight': '1.08',
      'type.lineHeightBody': '1.68',
      'type.trackingDisplay': '-0.02em',
      'type.trackingBody': '0em',
      'type.trackingEyebrow': '0.14em',
      'motion.durationFast': '180ms',
      'motion.durationBase': '260ms',
      'motion.durationSlow': '420ms',
      'motion.easeStandard': 'cubic-bezier(0.22, 0.61, 0.36, 1)',
      'motion.easeEmphasized': 'cubic-bezier(0.16, 1, 0.3, 1)',
      'motion.reducedDuration': '0ms',
      'motion.reducedEase': 'linear',
      'radius.none': '0px',
      'radius.xs': '6px',
      'radius.sm': '10px',
      'radius.md': '14px',
      'radius.lg': '22px',
      'radius.pill': '999px'
    })
  }),
  signal: Object.freeze({
    id: 'signal',
    name: 'Signal',
    direction:
      'Precision studio: cool mineral surfaces, crisp geometric sans display type, tight tracking, ' +
      'small radii and compact rhythm. Reads like a confident technical workshop.',
    keywords: Object.freeze(['precise', 'structural', 'cool', 'direct', 'engineered']),
    signatureMoves: Object.freeze([
      'Geometric system sans display with compact 1.04 line height.',
      'Mono eyebrow/labels and a cool cobalt accent with high contrast.',
      'Tight 6px card radius, thin rules and dense grid.',
      'Left-aligned bar header and split hero; grid services.'
    ]),
    avoid: Object.freeze([
      'Serif display type, hand-drawn squiggles or scrapbook textures.',
      'Pastel gradients or oversized pill everything.',
      'Motion longer than 300ms or decorative looping animation.'
    ]),
    defaultColorMode: 'dark',
    defaultDensity: 'compact',
    supportedModuleIds: Object.freeze([
      'header.bar',
      'hero.split',
      'services.grid',
      'about.split',
      'contact.direct',
      'contact.form',
      'cta.band',
      'footer.columns'
    ]),
    defaultModules: Object.freeze([
      'header.bar',
      'hero.split',
      'services.grid',
      'about.split',
      'contact.direct',
      'footer.columns'
    ]),
    palettes: PALETTES.signal,
    tokens: Object.freeze({
      'spacing.containerMax': '1160px',
      'spacing.proseMeasure': '58ch',
      'type.displayFamily': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
      'type.bodyFamily': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
      'type.monoFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      'type.labelFamily': 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      'type.displaySize': 'clamp(2.5rem, 5.4vw, 4.25rem)',
      'type.h2Size': 'clamp(1.75rem, 3.4vw, 2.4rem)',
      'type.h3Size': '1.125rem',
      'type.bodySize': '1rem',
      'type.smallSize': '0.875rem',
      'type.eyebrowSize': '0.75rem',
      'type.displayWeight': '700',
      'type.headingWeight': '700',
      'type.bodyWeight': '400',
      'type.strongWeight': '700',
      'type.lineHeightTight': '1.04',
      'type.lineHeightBody': '1.56',
      'type.trackingDisplay': '-0.045em',
      'type.trackingBody': '0em',
      'type.trackingEyebrow': '0.08em',
      'motion.durationFast': '120ms',
      'motion.durationBase': '180ms',
      'motion.durationSlow': '300ms',
      'motion.easeStandard': 'cubic-bezier(0.2, 0, 0, 1)',
      'motion.easeEmphasized': 'cubic-bezier(0.3, 0, 0, 1)',
      'motion.reducedDuration': '0ms',
      'motion.reducedEase': 'linear',
      'radius.none': '0px',
      'radius.xs': '2px',
      'radius.sm': '4px',
      'radius.md': '6px',
      'radius.lg': '10px',
      'radius.pill': '999px'
    })
  })
});

export const PRESET_IDS = Object.freeze(Object.keys(PRESETS));

function parseHex(hex) {
  const value = String(hex).trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(value)) throw new Error('Expected #rrggbb color, got: ' + hex);
  return [0, 2, 4].map(index => parseInt(value.slice(1 + index, 3 + index), 16) / 255);
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHex(hex).map(channel =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function resolveTokens({ preset, colorMode = 'light', density } = {}) {
  if (!Object.hasOwn(PRESETS, preset)) throw new Error('Unknown design preset: ' + preset);
  if (!COLOR_MODES.includes(colorMode)) throw new Error('Unsupported color mode: ' + colorMode);
  const definition = PRESETS[preset];
  const resolvedDensity = density ?? definition.defaultDensity;
  if (!DENSITY_MODES.includes(resolvedDensity)) throw new Error('Unsupported density: ' + resolvedDensity);
  const palette = definition.palettes[colorMode];
  const merged = {
    ...SPACING_SCALE,
    ...definition.tokens,
    ...palette,
    ...DENSITY_TOKENS[resolvedDensity]
  };
  const tokens = {};
  const cssVars = {};
  for (const name of TOKEN_NAMES) {
    if (!Object.hasOwn(merged, name)) throw new Error('Missing token value: ' + name);
    tokens[name] = merged[name];
    cssVars[TOKEN_INDEX[name].cssVar] = merged[name];
  }
  const extra = Object.keys(merged).filter(name => !Object.hasOwn(TOKEN_INDEX, name));
  if (extra.length > 0) throw new Error('Unknown token values: ' + extra.join(', '));
  return Object.freeze({
    preset,
    colorMode,
    density: resolvedDensity,
    tokens: Object.freeze(tokens),
    cssVars: Object.freeze(cssVars)
  });
}

export function evaluateContrast({ preset, colorMode = 'light', density } = {}) {
  const resolved = resolveTokens({ preset, colorMode, density });
  const results = CONTRAST_PAIRS.map(pair => {
    const ratio = contrastRatio(resolved.tokens[pair.foreground], resolved.tokens[pair.background]);
    return Object.freeze({
      id: pair.id,
      foreground: pair.foreground,
      background: pair.background,
      min: pair.min,
      ratio: Math.round(ratio * 100) / 100,
      passes: ratio >= pair.min
    });
  });
  return Object.freeze({
    preset: resolved.preset,
    colorMode: resolved.colorMode,
    density: resolved.density,
    standard: CONTRAST_CONTRACT.standard,
    passes: results.every(result => result.passes),
    pairs: Object.freeze(results)
  });
}

export function findPreset(id) {
  return Object.hasOwn(PRESETS, id) ? PRESETS[id] : null;
}
