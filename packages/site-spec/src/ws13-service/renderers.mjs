// WS13 accessible renderers for the five service/story variants (M3 hub #313,
// work thread #357).
//
// Renderers use only WS4 accessible primitives, existing WS3-allowlisted
// classes/tags/attributes and validated/escaped content so rendered HTML keeps
// passing WS3 validateRenderedHtml. They never emit scripts, inline styles,
// remote assets, media frames without alt text or fabricated business claims.
// Pure ESM.

import { validateSafeText } from '../../../../src/ws3-define/index.mjs';
import {
  renderCard,
  renderColumns,
  renderCopy,
  renderEyebrow,
  renderGrid,
  renderHeading,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import { DEFAULT_MODULE_RENDERERS } from '../ws6-implement/index.mjs';

function pick(primary, fallback = '') {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (Array.isArray(primary) && primary.length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  if (Array.isArray(fallback) && fallback.length > 0) return fallback;
  return '';
}

function bounded(value, maxChars) {
  return Array.from(typeof value === 'string' ? value : '').slice(0, maxChars).join('').trim();
}

function plainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requireSafeText(value, { path, minChars = 1, maxChars = 140, allowEmpty = false }) {
  const checked = validateSafeText(value, { path, minChars, maxChars, allowEmpty });
  if (!checked.ok) {
    const first = checked.errors[0];
    const error = new Error(path + ': ' + (first?.message ?? 'Invalid text'));
    error.code = first?.code ?? 'invalid_text';
    throw error;
  }
  return checked.value;
}

function serviceTexts(services) {
  if (!Array.isArray(services) || services.length === 0) {
    const error = new Error('services variants require between one and six validated services');
    error.code = 'services_required';
    throw error;
  }
  return services.map((service, index) => requireSafeText(service, {
    path: 'services[' + index + ']',
    minChars: 1,
    maxChars: 85,
    allowEmpty: false
  }));
}

function mediaCall(context, options) {
  if (typeof context.media !== 'function') {
    const error = new Error('WS13 media frame requires a composition media recorder');
    error.code = 'media_context_required';
    throw error;
  }
  return context.media(options);
}

const MISSING_NOTE = 'This section is not available yet.';

export function renderAboutEditorial(context) {
  const normalized = context.normalized ?? {};
  const props = context.props ?? {};
  const name = requireSafeText(pick(props.name, normalized.name), {
    path: 'props.name',
    minChars: 1,
    maxChars: 80
  });
  const about = pick(props.about, normalized.about);
  const header = [
    renderEyebrow('About'),
    renderHeading({ text: name, level: 2 })
  ];
  const body = [];
  if (about) {
    const prose = requireSafeText(about, {
      path: 'props.about',
      maxChars: 650,
      allowEmpty: true
    });
    if (prose) body.push(renderProse({ text: prose }));
  }
  body.push(mediaCall(context, {
    alt: bounded('Editorial visual rail for ' + name, 120),
    label: 'Editorial rail'
  }));
  return {
    tag: 'section',
    classes: ['lo-about', 'lo-content', 'lo-section'],
    html: renderStack({
      children: [
        renderStack({ children: header.join('') }),
        renderColumns({ children: body.join('') })
      ].join('')
    })
  };
}

export function renderServicesImageGrid(context) {
  const normalized = context.normalized ?? {};
  const props = context.props ?? {};
  const services = serviceTexts(pick(props.services, normalized.services));
  const heading = renderHeading({ text: 'Services', level: 2 });
  const cards = services.map((service, index) => {
    const badge = String(index + 1).padStart(2, '0');
    const media = mediaCall(context, {
      alt: bounded('Service visual for ' + service, 120),
      label: 'Service'
    });
    return '<li class="lo-card">' +
      media +
      renderEyebrow(badge) +
      renderHeading({ text: service, level: 3 }) +
      '</li>';
  }).join('');
  return {
    tag: 'section',
    classes: ['lo-services', 'lo-services-grid', 'lo-content', 'lo-section'],
    html: heading + '<ul class="lo-list lo-grid">' + cards + '</ul>'
  };
}

export function renderServicesList(context) {
  const normalized = context.normalized ?? {};
  const props = context.props ?? {};
  const services = serviceTexts(pick(props.services, normalized.services));
  const heading = renderHeading({ text: 'Services', level: 2 });
  const rows = services.map((service, index) => {
    const badge = String(index + 1).padStart(2, '0');
    return '<li class="lo-columns">' +
      renderEyebrow(badge) +
      renderHeading({ text: service, level: 3 }) +
      '</li>';
  }).join('');
  return {
    tag: 'section',
    classes: ['lo-services', 'lo-services-stack', 'lo-content', 'lo-section'],
    html: heading + '<ul class="lo-list">' + rows + '</ul>'
  };
}

export function renderFeaturesCardGrid(context) {
  const props = context.props ?? {};
  const heading = bounded(pick(props.heading, 'Features'), 140);
  const parts = [renderHeading({ text: heading, level: 2 })];
  const intro = bounded(pick(props.intro, ''), 260);
  if (intro) parts.push(renderCopy({ text: intro }));
  const items = Array.isArray(props.items) ? props.items : [];
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    const cards = items.map(item => {
      const value = plainObject(item) ? item : {};
      const card = {};
      if (typeof value.eyebrow === 'string' && value.eyebrow.trim().length > 0) {
        card.eyebrow = value.eyebrow;
      }
      card.heading = value.title;
      card.headingLevel = 3;
      card.copy = value.description;
      return renderCard(card);
    }).join('');
    parts.push(renderGrid({ children: cards }));
  }
  return {
    tag: 'section',
    classes: ['lo-section', 'lo-facts'],
    html: parts.join('')
  };
}

export function renderFeaturesAlternating(context) {
  const props = context.props ?? {};
  const heading = bounded(pick(props.heading, 'Features'), 140);
  const parts = [renderHeading({ text: heading, level: 2 })];
  const intro = bounded(pick(props.intro, ''), 260);
  if (intro) parts.push(renderCopy({ text: intro }));
  const items = Array.isArray(props.items) ? props.items : [];
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    const rows = items.map((item, index) => {
      const value = plainObject(item) ? item : {};
      const copyParts = [];
      if (typeof value.eyebrow === 'string' && value.eyebrow.trim().length > 0) {
        copyParts.push(renderEyebrow(value.eyebrow));
      }
      copyParts.push(renderHeading({ text: value.title, level: 3 }));
      copyParts.push(renderCopy({ text: value.description }));
      const alt = requireSafeText(value.alt, {
        path: 'items[' + index + '].alt',
        minChars: 1,
        maxChars: 120
      });
      const media = mediaCall(context, {
        alt,
        label: 'Feature detail',
        classes: ['lo-card']
      });
      return '<article class="lo-columns">' +
        renderStack({ children: copyParts.join('') }) +
        media +
        '</article>';
    }).join('');
    parts.push(rows);
  }
  return {
    tag: 'section',
    classes: ['lo-section', 'lo-facts'],
    html: parts.join('')
  };
}

export const WS13_MODULE_RENDERERS = Object.freeze({
  'about.editorial': renderAboutEditorial,
  'services.image-grid': renderServicesImageGrid,
  'services.list': renderServicesList,
  'features.card-grid': renderFeaturesCardGrid,
  'features.alternating': renderFeaturesAlternating
});

export const WS13_RENDERER_IDS = Object.freeze(Object.keys(WS13_MODULE_RENDERERS));

export const WS13_DEFAULT_RENDERERS = Object.freeze({
  ...DEFAULT_MODULE_RENDERERS,
  ...WS13_MODULE_RENDERERS
});

export const WS13_DEFAULT_RENDERER_IDS = Object.freeze(Object.keys(WS13_DEFAULT_RENDERERS));

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveRendererRegistry(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS13_DEFAULT_RENDERERS)) {
    resolved[id] = renderer;
  }
  if (overrides !== undefined) {
    let entries;
    if (overrides instanceof Map) entries = [...overrides.entries()];
    else if (isPlainObject(overrides)) entries = Object.entries(overrides);
    else throw new TypeError('renderers must be a Map or plain object of moduleId -> function');
    for (const [id, renderer] of entries) {
      if (typeof id !== 'string' || id.length === 0 || typeof renderer !== 'function') {
        throw new TypeError('Each renderer entry must map a non-empty module id to a function');
      }
      resolved[id] = renderer;
    }
  }
  return Object.freeze(resolved);
}
