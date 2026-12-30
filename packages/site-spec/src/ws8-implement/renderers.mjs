// WS8 accessible renderers for the five original content variants (M2 hub
// #313, work thread #334).
//
// Renderers use only WS4 accessible primitives and existing WS3-allowlisted
// classes/tags/attributes so rendered HTML continues to pass WS3
// validateRenderedHtml. They never emit a script, inline event, external URL,
// image or fabricated contact/testimonial fact. Pure ESM.

import { escapeHtml, validateSafeText } from '../../../../src/ws3-define/index.mjs';
import {
  renderActions,
  renderButton,
  renderCard,
  renderCopy,
  renderGrid,
  renderHeading,
  renderPanel,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import { DEFAULT_MODULE_RENDERERS } from '../ws6-implement/index.mjs';

function pick(primary, fallback = '') {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  return '';
}

function bounded(value, maxChars) {
  return Array.from(typeof value === 'string' ? value : '').slice(0, maxChars).join('').trim();
}

const MISSING_NOTE = 'This section is not available yet.';

export function renderCtaBanner(context) {
  const normalized = context.normalized ?? {};
  const props = context.props ?? {};
  const heading = bounded(
    pick(props.heading, pick(normalized.tagline, normalized.name)) || 'Get in touch',
    140
  );
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (typeof props.description === 'string' && props.description.trim().length > 0) {
    parts.push(renderCopy({ text: props.description }));
  }
  const href = context.destinations?.contactActionHref;
  if (href) {
    const label = bounded(pick(props.actionLabel, 'Get in touch'), 60);
    parts.push(renderActions({ children: renderButton({ label, href }) }));
  }
  return {
    tag: 'section',
    classes: ['lo-cta', 'lo-cta-band', 'lo-section'],
    html: parts.join('')
  };
}

export function renderFaqAccordion(context) {
  const props = context.props ?? {};
  const heading = bounded(pick(props.heading, 'Frequently asked questions'), 140);
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (typeof props.intro === 'string' && props.intro.trim().length > 0) {
    parts.push(renderCopy({ text: props.intro }));
  }
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    parts.push(renderStack({
      children: items.map(item => {
        const question = validateSafeText(item.question, { allowEmpty: false, maxChars: 140 });
        if (!question.ok) throw new TypeError('Invalid FAQ question');
        return '<details class="lo-card"><summary>' + escapeHtml(question.value) +
          '</summary>' + renderCopy({ text: item.answer }) + '</details>';
      }).join('')
    }));
  }
  const href = context.destinations?.contactActionHref;
  if (href) {
    parts.push(renderActions({
      children: renderButton({ label: 'Ask a question', href })
    }));
  }
  return {
    tag: 'section',
    classes: ['lo-section', 'lo-content'],
    html: parts.join('')
  };
}

export function renderTestimonialsQuoteGrid(context) {
  const props = context.props ?? {};
  const heading = bounded(pick(props.heading, 'What people say'), 140);
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    parts.push(renderGrid({
      children: items.map(item => {
        const attribution = pick(item.attribution, 'Anonymous');
        const contextText = typeof item.context === 'string' && item.context.trim().length > 0
          ? ', ' + item.context
          : '';
        return renderCard({
          children: renderProse({ text: item.quote }) +
            renderCopy({ text: attribution + contextText })
        });
      }).join('')
    }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export function renderGalleryGrid(context) {
  const props = context.props ?? {};
  const heading = bounded(pick(props.heading, 'Gallery'), 140);
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
  } else {
    parts.push(renderGrid({
      children: items.map(item => {
        const options = {
          alt: item.alt,
          classes: ['lo-card']
        };
        if (typeof item.label === 'string' && item.label.trim().length > 0) options.label = item.label;
        if (typeof item.caption === 'string' && item.caption.trim().length > 0) options.caption = item.caption;
        return context.media(options);
      }).join('')
    }));
  }
  return {
    tag: 'section',
    classes: ['lo-section'],
    html: parts.join('')
  };
}

export function renderContactDetails(context) {
  const normalized = context.normalized ?? {};
  const props = context.props ?? {};
  const heading = bounded(pick(props.heading, 'Contact details'), 140);
  const name = bounded(pick(normalized.name, 'This business'), 80);
  const email = typeof normalized.contactEmail === 'string' ? normalized.contactEmail : '';
  const children = [renderHeading({ text: name, level: 3 })];
  if (email.length > 0) {
    children.push(renderActions({
      children: renderButton({
        label: 'Email us',
        href: 'mailto:' + email
      })
    }));
  } else {
    children.push(renderCopy({ text: 'Contact details are available on request.' }));
  }
  if (typeof props.note === 'string' && props.note.trim().length > 0) {
    children.push(renderCopy({ text: props.note }));
  }
  return {
    tag: 'section',
    classes: ['lo-contact', 'lo-contact-direct', 'lo-section'],
    html: renderHeading({ text: heading, level: 2 }) +
      renderPanel({ children: renderStack({ children: children.join('') }) })
  };
}

export const WS8_MODULE_RENDERERS = Object.freeze({
  'cta.banner': renderCtaBanner,
  'faq.accordion': renderFaqAccordion,
  'testimonials.quote-grid': renderTestimonialsQuoteGrid,
  'gallery.grid': renderGalleryGrid,
  'contact.contact-details': renderContactDetails
});

export const WS8_RENDERER_IDS = Object.freeze(Object.keys(WS8_MODULE_RENDERERS));

export const WS8_DEFAULT_RENDERERS = Object.freeze({
  ...DEFAULT_MODULE_RENDERERS,
  ...WS8_MODULE_RENDERERS
});

export const WS8_DEFAULT_RENDERER_IDS = Object.freeze(Object.keys(WS8_DEFAULT_RENDERERS));

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveRendererRegistry(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS8_DEFAULT_RENDERERS)) {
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
