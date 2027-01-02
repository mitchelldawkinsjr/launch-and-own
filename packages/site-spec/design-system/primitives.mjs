// WS4 accessible reusable HTML primitives (hub #313, work thread #328).
//
// Primitives emit only the closed WS3 HTML/class/role/attribute allowlist:
// layout (section/container/stack/grid/columns), surface (panel), typography
// (eyebrow/heading/copy/prose/brand), button/action, media (labelled responsive
// frame), cards (card/card grid/list), focus (skip link) and reduced motion
// (scoped styles). Every text value is validated and escaped; every URL is
// validated; no raw HTML, inline styles, scripts, remote assets or secrets are
// emitted. Rendered full documents pass WS3 validateRenderedHtml.

import {
  ALLOWED_CLASSES,
  escapeHtml,
  validateSafeText,
  validateUrl,
  validateClassTokens,
  validateRenderedHtml
} from '../../../src/ws3-define/index.mjs';
import { CSP_CONTRACT, renderCspDirectives } from '../../../src/ws2-define/index.mjs';
import {
  DesignSystemError,
  normalizeAppearance
} from './tokens.mjs';
import {
  FOCUS_CONTRACT,
  REDUCED_MOTION_CONTRACT,
  RESPONSIVE_CONTRACT,
  generateScopedCss,
  resolveInstanceId
} from './styles.mjs';

export {
  FOCUS_CONTRACT,
  REDUCED_MOTION_CONTRACT,
  RESPONSIVE_CONTRACT
};

export const PRIMITIVE_FAMILIES = Object.freeze([
  'layout',
  'surface',
  'typography',
  'button',
  'media',
  'cards',
  'focus',
  'reduced-motion'
]);

export const PRIMITIVE_NAMES = Object.freeze([
  'renderContainer',
  'renderStack',
  'renderGrid',
  'renderColumns',
  'renderSection',
  'renderPanel',
  'renderSurface',
  'renderEyebrow',
  'renderHeading',
  'renderCopy',
  'renderProse',
  'renderBrand',
  'renderButton',
  'renderAction',
  'renderActions',
  'renderMedia',
  'renderCard',
  'renderCardGrid',
  'renderList',
  'renderSkipLink',
  'renderHeader',
  'renderFooter',
  'renderDocument'
]);

export const CLASS_CONTRACT = Object.freeze({
  classes: ALLOWED_CLASSES,
  note: 'Primitives use only the closed WS3 lo-* class allowlist; no arbitrary classes are accepted.'
});

const CLASS_SET = new Set(ALLOWED_CLASSES);
const LANG_PATTERN = /^[a-z]{2}(?:-[A-Z]{2})?$/;

function fail(code, message, errors = []) {
  throw new DesignSystemError(code, message, errors);
}

function plainObject(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('invalid_' + path, 'Expected ' + path + ' to be an object');
  }
  return value;
}

function safeText(value, {
  path = 'text',
  minChars = 0,
  maxChars = 650,
  allowEmpty = true
} = {}) {
  const checked = validateSafeText(value, { path, minChars, maxChars, allowEmpty });
  if (!checked.ok) {
    const first = checked.errors[0];
    fail(first?.code ?? 'invalid_text', path + ': ' + (first?.message ?? 'Invalid text'), checked.errors);
  }
  return checked.value;
}

function normalizeClasses(base, extra, path = 'classes') {
  let extras = [];
  if (extra !== undefined) {
    if (Array.isArray(extra)) extras = extra;
    else if (typeof extra === 'string') extras = extra.trim() ? extra.trim().split(/\s+/) : [];
    else fail('invalid_classes', path + ' must be an array or space-separated string');
  }
  const combined = [...base, ...extras];
  const checked = validateClassTokens(combined, { path });
  if (!checked.ok) {
    const first = checked.errors[0];
    fail(first?.code ?? 'invalid_classes', path + ': ' + (first?.message ?? 'Invalid classes'), checked.errors);
  }
  return checked.classes;
}

function classAttribute(classes) {
  return ' class="' + escapeHtml(classes.join(' ')) + '"';
}

function childrenMarkup(children) {
  if (children === undefined || children === null || children === '') return '';
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) {
    return children.filter(item => item !== undefined && item !== null && item !== '').join('');
  }
  fail('invalid_children', 'children must be an HTML string or array of primitive output');
}

function validateHref(value, { path = 'href' } = {}) {
  if (typeof value !== 'string' || value.length === 0) {
    fail('invalid_url', path + ' must be a non-empty string');
  }
  const kind = value.startsWith('mailto:') ? 'mailto' : value.startsWith('#') ? 'fragment' : 'route';
  const checked = validateUrl(value, { kind, path });
  if (!checked.ok) {
    const first = checked.errors[0];
    fail(first?.code ?? 'invalid_url', path + ': ' + (first?.message ?? 'Invalid URL'), checked.errors);
  }
  return checked.value;
}

function attrValue(name, value, { path = name, maxChars = 120 } = {}) {
  const checked = safeText(value, { path, minChars: 1, maxChars, allowEmpty: false });
  return ' ' + name + '="' + escapeHtml(checked) + '"';
}

// --- Layout primitives ----------------------------------------------------

export function renderContainer({ children = '', classes = [] } = {}) {
  return '<div' + classAttribute(normalizeClasses(['lo-container'], classes)) + '>' +
    childrenMarkup(children) + '</div>';
}

export function renderStack({ children = '', classes = [] } = {}) {
  return '<div' + classAttribute(normalizeClasses(['lo-stack'], classes)) + '>' +
    childrenMarkup(children) + '</div>';
}

export function renderGrid({ children = '', classes = [] } = {}) {
  return '<div' + classAttribute(normalizeClasses(['lo-grid'], classes)) + '>' +
    childrenMarkup(children) + '</div>';
}

export function renderColumns({ children = '', classes = [] } = {}) {
  return '<div' + classAttribute(normalizeClasses(['lo-columns'], classes)) + '>' +
    childrenMarkup(children) + '</div>';
}

export function renderSection({
  eyebrow,
  heading,
  headingLevel = 2,
  copy,
  children = '',
  classes = []
} = {}) {
  if (![1, 2, 3].includes(headingLevel)) {
    fail('invalid_heading_level', 'Section headingLevel must be 1, 2 or 3');
  }
  const parts = [];
  if (eyebrow !== undefined) parts.push(renderEyebrow(eyebrow));
  if (heading !== undefined) parts.push(renderHeading({ text: heading, level: headingLevel }));
  if (copy !== undefined) parts.push(renderCopy({ text: copy }));
  parts.push(childrenMarkup(children));
  return '<section' + classAttribute(normalizeClasses(['lo-section'], classes)) + '>' +
    parts.join('') + '</section>';
}

// --- Surface primitives ---------------------------------------------------

export function renderPanel({ children = '', classes = [] } = {}) {
  return '<div' + classAttribute(normalizeClasses(['lo-panel'], classes)) + '>' +
    childrenMarkup(children) + '</div>';
}

export function renderSurface(options = {}) {
  return renderPanel(options);
}

// --- Typography primitives ------------------------------------------------

export function renderEyebrow(text) {
  const value = safeText(text, { path: 'eyebrow', minChars: 1, maxChars: 60, allowEmpty: false });
  return '<span class="lo-eyebrow">' + escapeHtml(value) + '</span>';
}

export function renderHeading({ text, level = 2, classes = [] } = {}) {
  if (![1, 2, 3].includes(level)) {
    fail('invalid_heading_level', 'Heading level must be 1, 2 or 3');
  }
  const value = safeText(text, { path: 'heading', minChars: 1, maxChars: 140, allowEmpty: false });
  const tag = 'h' + level;
  return '<' + tag + classAttribute(normalizeClasses(['lo-heading'], classes)) + '>' +
    escapeHtml(value) + '</' + tag + '>';
}

export function renderCopy({ text, classes = [] } = {}) {
  const value = safeText(text, { path: 'copy', maxChars: 650, allowEmpty: true });
  return '<p' + classAttribute(normalizeClasses(['lo-copy'], classes)) + '>' +
    escapeHtml(value) + '</p>';
}

export function renderProse({ text, classes = [] } = {}) {
  const value = safeText(text, { path: 'prose', maxChars: 650, allowEmpty: true });
  return '<p' + classAttribute(normalizeClasses(['lo-prose'], classes)) + '>' +
    escapeHtml(value) + '</p>';
}

export function renderBrand({ text, href = '/' } = {}) {
  const value = safeText(text, { path: 'brand', minChars: 1, maxChars: 80, allowEmpty: false });
  const target = validateHref(href, { path: 'brand.href' });
  return '<a class="lo-brand" href="' + escapeHtml(target) + '">' + escapeHtml(value) + '</a>';
}

// --- Button/action primitives --------------------------------------------

export function renderActions({ children = '', classes = [] } = {}) {
  return '<div' + classAttribute(normalizeClasses(['lo-actions'], classes)) + '>' +
    childrenMarkup(children) + '</div>';
}

export function renderButton({
  label,
  href,
  type = 'submit',
  ariaLabel,
  classes = []
} = {}) {
  const text = safeText(label, { path: 'button.label', minChars: 1, maxChars: 80, allowEmpty: false });
  const cls = classAttribute(normalizeClasses(['lo-action'], classes));
  const aria = ariaLabel === undefined
    ? ''
    : attrValue('aria-label', ariaLabel, { path: 'button.ariaLabel', maxChars: 120 });
  if (href !== undefined) {
    const target = validateHref(href, { path: 'button.href' });
    return '<a' + cls + ' href="' + escapeHtml(target) + '"' + aria + '>' +
      escapeHtml(text) + '</a>';
  }
  if (type !== 'submit') {
    fail(
      'unsupported_button_type',
      'Buttons must use type="submit"; use href for navigation actions (no scripts allowed)'
    );
  }
  return '<button' + cls + ' type="submit"' + aria + '>' + escapeHtml(text) + '</button>';
}

export function renderAction(options = {}) {
  return renderButton(options);
}

// --- Media primitive -----------------------------------------------------

export function renderMedia({
  alt,
  caption,
  label,
  classes = []
} = {}) {
  const altText = safeText(alt, { path: 'media.alt', minChars: 1, maxChars: 120, allowEmpty: false });
  const inner = label === undefined
    ? ''
    : renderEyebrow(label);
  const frame = '<div class="lo-panel" role="region" aria-label="' + escapeHtml(altText) + '">' +
    inner + '</div>';
  const parts = [frame];
  if (caption !== undefined) {
    parts.push(renderCopy({ text: caption }));
  }
  return '<div' + classAttribute(normalizeClasses(['lo-stack'], classes)) + '>' +
    parts.join('') + '</div>';
}

// --- Local demo artwork ---------------------------------------------------

// Original artwork drawn by the browser from these gradients: no file, url() or
// request. It paints renderMedia frames, so the source here is the asset itself.
export const ARTWORK_RIGHTS = Object.freeze({
  rights: 'owned',
  attribution: 'Original CSS artwork by the Launch & Own project',
  source: 'packages/site-spec/design-system/primitives.mjs'
});

const ACCENT = 'var(--lo-action-background)';
const INK = 'var(--lo-text-primary)';
const LINE = 'var(--lo-border-subtle)';

export const DEMO_ARTWORK = Object.freeze({
  nonprofit: Object.freeze({
    title: 'Garden rows at sunrise',
    layers: 'radial-gradient(circle at 78% 28%, ' + ACCENT + ' 0 2rem, transparent 2.1rem), ' +
      'repeating-linear-gradient(168deg, transparent 0 1.4rem, ' + ACCENT + ' 1.4rem 1.9rem)'
  }),
  'home-services': Object.freeze({
    title: 'Workshop drafting grid',
    layers: 'linear-gradient(135deg, transparent 62%, ' + ACCENT + ' 62% 74%, transparent 74%), ' +
      'repeating-linear-gradient(0deg, ' + LINE + ' 0 1px, transparent 1px 1.5rem), ' +
      'repeating-linear-gradient(90deg, ' + LINE + ' 0 1px, transparent 1px 1.5rem)'
  }),
  'wellness-creator': Object.freeze({
    title: 'Still water ripples',
    layers: 'repeating-radial-gradient(circle at 30% 115%, transparent 0 1.3rem, ' +
      ACCENT + ' 1.3rem 1.5rem)'
  }),
  'professional-services': Object.freeze({
    title: 'Stepped bearing bars',
    layers: 'linear-gradient(0deg, ' + ACCENT + ' 0 22%, transparent 22%), ' +
      'linear-gradient(90deg, transparent 0 25%, ' + LINE + ' 25% 50%, ' +
      ACCENT + ' 50% 75%, ' + INK + ' 75%)'
  })
});

export function renderArtworkCss({ artworkId, scope } = {}) {
  if (!Object.hasOwn(DEMO_ARTWORK, artworkId)) fail('unknown_artwork', 'Unknown demo artwork');
  const frame = scope + ' .lo-panel[role="region"]';
  return frame + ' {\n' +
    '  min-height: 12rem;\n' +
    '  background-color: var(--lo-surface-card);\n' +
    '  background-image: ' + DEMO_ARTWORK[artworkId].layers + ';\n' +
    '}\n' +
    // Keeps the frame label readable on top of the artwork.
    frame + ' .lo-eyebrow {\n' +
    '  display: inline-block;\n' +
    '  padding: var(--lo-space-sm);\n' +
    '  background: var(--lo-surface-card);\n' +
    '  color: var(--lo-text-primary);\n' +
    '}';
}

// --- Card/list primitives -------------------------------------------------

export function renderCard({
  eyebrow,
  heading,
  headingLevel = 3,
  copy,
  children = '',
  classes = []
} = {}) {
  if (![1, 2, 3].includes(headingLevel)) {
    fail('invalid_heading_level', 'Card headingLevel must be 1, 2 or 3');
  }
  const parts = [];
  if (eyebrow !== undefined) parts.push(renderEyebrow(eyebrow));
  if (heading !== undefined) parts.push(renderHeading({ text: heading, level: headingLevel }));
  if (copy !== undefined) parts.push(renderCopy({ text: copy }));
  parts.push(childrenMarkup(children));
  return '<article' + classAttribute(normalizeClasses(['lo-card'], classes)) + '>' +
    parts.join('') + '</article>';
}

export function renderCardGrid({ items = [], classes = [] } = {}) {
  if (!Array.isArray(items)) fail('invalid_card_grid', 'items must be an array');
  const cards = items.map(item => renderCard(plainObject(item, 'card'))).join('');
  return '<div' + classAttribute(normalizeClasses(['lo-grid'], classes)) + '>' + cards + '</div>';
}

export function renderList({
  items = [],
  classes = [],
  itemClasses = []
} = {}) {
  if (!Array.isArray(items)) fail('invalid_list', 'items must be an array');
  const listClasses = normalizeClasses(['lo-list'], classes);
  const itemBase = itemClasses.length > 0
    ? normalizeClasses([], itemClasses, 'itemClasses')
    : [];
  const li = itemBase.length > 0
    ? ' class="' + escapeHtml(itemBase.join(' ')) + '"'
    : '';
  const rendered = items.map((item, index) => {
    const value = safeText(item, {
      path: 'list[' + index + ']',
      minChars: 1,
      maxChars: 140,
      allowEmpty: false
    });
    return '<li' + li + '>' + escapeHtml(value) + '</li>';
  }).join('');
  return '<ul' + classAttribute(listClasses) + '>' + rendered + '</ul>';
}

// --- Focus primitive ------------------------------------------------------

export function renderSkipLink({ label = 'Skip to content', target = '#main' } = {}) {
  const text = safeText(label, { path: 'skipLink.label', minChars: 1, maxChars: 60, allowEmpty: false });
  if (target !== FOCUS_CONTRACT.skipTarget) {
    fail('invalid_skip_target', 'Skip link must target #main');
  }
  return '<a class="lo-skip" href="#main">' + escapeHtml(text) + '</a>';
}

// --- Shell composition ----------------------------------------------------

export function renderHeader({
  brand,
  brandHref = '/',
  variant = 'centered',
  navItems = [],
  classes = []
} = {}) {
  if (!['centered', 'bar'].includes(variant)) {
    fail('invalid_header_variant', 'Header variant must be centered or bar');
  }
  if (!Array.isArray(navItems)) fail('invalid_nav_items', 'navItems must be an array');
  const variantClass = variant === 'centered' ? 'lo-header-centered' : 'lo-header-bar';
  const nav = navItems.map((item, index) => {
    const entry = plainObject(item, 'navItem');
    const label = safeText(entry.label, {
      path: 'navItems[' + index + '].label',
      minChars: 1,
      maxChars: 40,
      allowEmpty: false
    });
    const href = validateHref(entry.href, { path: 'navItems[' + index + '].href' });
    const current = entry.current === true ? ' aria-current="page"' : '';
    return '<a href="' + escapeHtml(href) + '"' + current + '>' + escapeHtml(label) + '</a>';
  }).join('');
  const inline = '<div class="lo-actions">' + nav + '</div>';
  const disclosure = '<details class="lo-card"><summary>Menu</summary>' +
    '<div class="lo-stack">' + nav + '</div></details>';
  return '<header' + classAttribute(normalizeClasses(['lo-header', variantClass], classes)) + '>' +
    '<nav class="lo-nav" aria-label="Main navigation">' +
    renderBrand({ text: brand, href: brandHref }) + inline + disclosure +
    '</nav></header>';
}

export function renderFooter({
  brand,
  brandHref = '/',
  variant = 'minimal',
  actions = [],
  classes = []
} = {}) {
  if (!['minimal', 'columns'].includes(variant)) {
    fail('invalid_footer_variant', 'Footer variant must be minimal or columns');
  }
  if (!Array.isArray(actions)) fail('invalid_footer_actions', 'actions must be an array');
  const variantClass = variant === 'minimal' ? 'lo-footer-minimal' : 'lo-footer-columns';
  const actionMarkup = actions.length === 0
    ? ''
    : renderActions({
      children: actions.map((action, index) => renderButton({
        ...plainObject(action, 'action'),
        label: plainObject(action, 'action').label,
        href: plainObject(action, 'action').href
      })).join('')
    });
  return '<footer' + classAttribute(normalizeClasses(['lo-footer', variantClass], classes)) + '>' +
    renderBrand({ text: brand, href: brandHref }) + actionMarkup +
    '</footer>';
}

export function renderDocument({
  title,
  description,
  lang = 'en',
  appearance,
  preset,
  colorMode,
  density,
  branding,
  instanceId,
  scopeKey,
  slot = 'root',
  moduleId = '',
  header = '',
  main = '',
  footer = ''
} = {}) {
  const safeTitle = safeText(title, { path: 'title', minChars: 1, maxChars: 120, allowEmpty: false });
  const safeDescription = safeText(description, {
    path: 'description',
    minChars: 1,
    maxChars: 200,
    allowEmpty: false
  });
  if (typeof lang !== 'string' || !LANG_PATTERN.test(lang)) {
    fail('invalid_lang', 'lang must be a two-letter language code, optionally with a region');
  }
  const resolved = appearance
    ? normalizeAppearance(appearance)
    : normalizeAppearance({ preset, colorMode, density, branding });
  const rootId = resolveInstanceId({ instanceId, scopeKey, slot, moduleId });
  const css = generateScopedCss({
    appearance: resolved,
    instanceId: rootId
  });
  const csp = escapeHtml(renderCspDirectives(CSP_CONTRACT.baseDirectives));
  const html = [
    '<!doctype html>',
    '<html lang="' + lang + '">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="description" content="' + escapeHtml(safeDescription) + '">',
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
    '<title>' + escapeHtml(safeTitle) + '</title>',
    '<style>' + css + '</style>',
    '</head>',
    '<body>',
    '<div class="lo-root" data-lo-scope="' + rootId + '">',
    renderSkipLink(),
    header,
    '<main id="main" class="lo-main">' + main + '</main>',
    footer,
    '</div>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
  const checked = validateRenderedHtml(html);
  if (!checked.ok) {
    fail(
      'invalid_rendered_document',
      'Rendered document failed WS3 HTML safety validation: ' +
        checked.errors.map(entry => entry.code + '@' + entry.path).join(', '),
      checked.errors
    );
  }
  return html;
}

export function renderPreview(options = {}) {
  const input = plainObject(options, 'options');
  const appearance = normalizeAppearance(input.appearance ?? {
    preset: input.preset,
    colorMode: input.colorMode,
    density: input.density,
    branding: input.branding
  });
  const brandName = appearance.brandName;
  const isFieldnote = appearance.preset === 'fieldnote';
  const navItems = [
    { label: 'Home', href: '/' },
    { label: 'Services', href: '/services/' },
    { label: 'Contact', href: '/contact/' }
  ];
  const header = renderHeader({
    brand: brandName,
    variant: isFieldnote ? 'centered' : 'bar',
    navItems
  });
  const footer = renderFooter({
    brand: brandName,
    variant: isFieldnote ? 'minimal' : 'columns',
    actions: [
      { label: 'Contact', href: '/contact/' },
      ...(isFieldnote ? [] : [{ label: 'Services', href: '/services/' }])
    ]
  });
  const scopeKey = input.scopeKey ?? 'site:ws4-design-preview';
  const media = renderMedia({
    alt: isFieldnote
      ? 'Warm paper and clay geometric composition'
      : 'Cool mineral grid with cobalt geometric accents',
    caption: isFieldnote
      ? 'A calm, tactile editorial surface.'
      : 'A precise structural surface for technical work.',
    label: isFieldnote ? 'Surface study' : 'Structure study'
  });

  let main;
  if (isFieldnote) {
    const hero = renderSection({
      classes: ['lo-hero', 'lo-hero-editorial'],
      eyebrow: 'Fieldnote',
      heading: 'Slow meals, baked in the neighborhood',
      headingLevel: 1,
      copy: 'Alder & Rye is a fictional neighborhood bakery baking small batches each morning.',
      children: renderActions({
        children: renderButton({ label: 'Start a conversation', href: '/contact/' })
      })
    });
    const services = renderSection({
      classes: ['lo-services', 'lo-services-stack'],
      eyebrow: 'Services',
      heading: 'How we can help',
      headingLevel: 2,
      children: renderList({
        items: ['Morning pastries', 'Seasonal loaves', 'Catering boxes'],
        classes: ['lo-stack'],
        itemClasses: ['lo-card']
      })
    });
    const about = renderSection({
      classes: ['lo-about', 'lo-about-prose'],
      heading: 'About ' + brandName,
      headingLevel: 2,
      children: [
        renderProse({
          text: 'We bake small batches each morning and keep a short, seasonal menu for the neighborhood.'
        }),
        media
      ].join('')
    });
    const cta = renderSection({
      classes: ['lo-cta', 'lo-cta-inline'],
      heading: 'Ready for a slower kind of website?',
      headingLevel: 2,
      copy: 'Tell us what you make and we will help you share it clearly.',
      children: renderActions({
        children: renderButton({ label: 'Get in touch', href: '/contact/' })
      })
    });
    main = [hero, services, about, cta].join('');
  } else {
    const hero = renderSection({
      classes: ['lo-hero', 'lo-hero-split'],
      children: renderColumns({
        children: [
          renderStack({
            children: [
              renderEyebrow('Signal'),
              renderHeading({ text: 'Fabrication and repair for small studios', level: 1 }),
              renderCopy({ text: 'Northline Works is a fictional small-batch fabrication shop.' }),
              renderActions({
                children: renderButton({ label: 'Request a quote', href: '/contact/' })
              })
            ].join('')
          }),
          media
        ].join('')
      })
    });
    const services = renderSection({
      classes: ['lo-services', 'lo-services-grid'],
      eyebrow: 'Capabilities',
      heading: 'Focused production runs',
      headingLevel: 2,
      children: renderList({
        items: ['Fixture repair', 'Short-run welding', 'Shop consultations'],
        classes: ['lo-grid'],
        itemClasses: ['lo-card']
      })
    });
    const about = renderSection({
      classes: ['lo-about', 'lo-about-split'],
      children: renderColumns({
        children: [
          renderStack({
            children: [
              renderEyebrow('About'),
              renderHeading({ text: 'About ' + brandName, level: 2 }),
              renderProse({
                text: 'We take on focused repairs and short production runs with clear scope and measured fixtures.'
              })
            ].join('')
          }),
          renderMedia({
            alt: 'Measured shop fixture diagram in mineral tones',
            caption: 'Every run starts with a measured fixture and a clear scope.',
            label: 'Process study'
          })
        ].join('')
      })
    });
    const cta = renderSection({
      classes: ['lo-cta', 'lo-cta-band'],
      heading: 'Have a small run in mind?',
      headingLevel: 2,
      copy: 'Send the dimensions and timeline and we will confirm the next available slot.',
      children: renderActions({
        children: renderButton({ label: 'Talk to the studio', href: '/contact/' })
      })
    });
    main = [hero, services, about, cta].join('');
  }

  return renderDocument({
    title: brandName + ' | ' + appearance.presetName + ' preview',
    description: (isFieldnote
      ? 'Fieldnote preview for '
      : 'Signal preview for ') + brandName + ' using the ' + appearance.colorMode + ' color mode.',
    appearance,
    scopeKey,
    header,
    main,
    footer
  });
}

export const PRIMITIVES = Object.freeze({
  layout: Object.freeze({
    renderSection,
    renderContainer,
    renderStack,
    renderGrid,
    renderColumns
  }),
  surface: Object.freeze({
    renderPanel,
    renderSurface
  }),
  typography: Object.freeze({
    renderEyebrow,
    renderHeading,
    renderCopy,
    renderProse,
    renderBrand
  }),
  button: Object.freeze({
    renderButton,
    renderAction,
    renderActions
  }),
  media: Object.freeze({
    renderMedia
  }),
  cards: Object.freeze({
    renderCard,
    renderCardGrid,
    renderList
  }),
  focus: Object.freeze({
    renderSkipLink
  }),
  'reduced-motion': Object.freeze({
    generateScopedCss
  })
});
