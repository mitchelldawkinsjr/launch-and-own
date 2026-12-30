// WS15 accessible renderers for the four original conversion variants
// (M3 hub #313, work thread #359).
//
// Renderers use only WS4 accessible primitives and existing WS3-allowlisted
// classes/tags/attributes so rendered HTML continues to pass WS3
// validateRenderedHtml. They never emit a script, inline event, external URL,
// image, fabricated pricing/claim, fake success text or unapproved form
// action. Pure ESM.

import {
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  escapeHtml,
  validateContactFormAttachment,
  validateSafeText,
  validateUrl
} from '../../../../src/ws3-define/index.mjs';
import {
  renderActions,
  renderButton,
  renderCard,
  renderColumns,
  renderCopy,
  renderEyebrow,
  renderGrid,
  renderHeading,
  renderList,
  renderPanel,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import { DEFAULT_MODULE_RENDERERS } from '../ws6-implement/index.mjs';

const MISSING_NOTE = 'This section is not available yet.';
const UNAVAILABLE_NOTICE = 'The online contact form is currently unavailable.';
const CONTACT_PLACEHOLDER = 'Contact details are available on request.';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function pick(primary, fallback = '') {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  return '';
}

function requireSafe(value, { maxChars, allowEmpty = false, label = 'value' } = {}) {
  const checked = validateSafeText(value, {
    path: label,
    minChars: allowEmpty ? 0 : 1,
    maxChars,
    allowEmpty
  });
  if (!checked.ok) {
    const first = checked.errors[0];
    const error = new TypeError('Invalid ' + label + (first ? ': ' + first.code : ''));
    error.code = first?.code ?? 'invalid_text';
    throw error;
  }
  return checked.value;
}

function optionalSafe(value, maxChars, label) {
  if (typeof value !== 'string' || value.trim().length === 0) return '';
  return requireSafe(value, { maxChars, allowEmpty: true, label });
}

function safeActionHref(href) {
  if (typeof href !== 'string' || href.length === 0) return null;
  const kind = href.startsWith('mailto:') ? 'mailto' : href.startsWith('#') ? 'fragment' : 'route';
  const checked = validateUrl(href, { kind, path: 'href' });
  return checked.ok ? checked.value : null;
}

function safeMailto(email) {
  if (typeof email !== 'string' || email.trim().length === 0) return null;
  return safeActionHref('mailto:' + email.trim());
}

function quoteAnchorId(instanceId, index) {
  const seed = typeof instanceId === 'string' && /^lo-[a-f0-9]{12}$/.test(instanceId)
    ? instanceId
    : 'lo-000000000000';
  return 'lo-' + sha256Hex(seed + ':ws15-carousel-quote:' + index).slice(0, 12);
}

export function renderTestimonialsCarousel(context) {
  const props = isPlainObject(context?.props) ? context.props : {};
  const heading = requireSafe(pick(props.heading, 'What people say'), {
    maxChars: 120,
    label: 'testimonials.heading'
  });
  const items = Array.isArray(props.items) ? props.items : [];
  const parts = [renderHeading({ text: heading, level: 2 })];
  if (items.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
    return { tag: 'section', classes: ['lo-section'], html: parts.join('') };
  }
  const validated = items.map((item, index) => {
    if (!isPlainObject(item)) throw new TypeError('Invalid testimonial item');
    const quote = requireSafe(item.quote, { maxChars: 500, label: 'testimonial.quote' });
    const attribution = requireSafe(item.attribution, { maxChars: 80, label: 'testimonial.attribution' });
    const contextText = optionalSafe(item.context, 100, 'testimonial.context');
    return Object.freeze({
      quote,
      attribution,
      context: contextText,
      anchorId: quoteAnchorId(context.instanceId, index)
    });
  });

  if (validated.length > 1) {
    const jumpLinks = validated.map((item, index) => renderButton({
      label: 'Quote ' + (index + 1),
      href: '#' + item.anchorId
    })).join('');
    parts.push('<nav class="lo-actions" aria-label="Testimonial quotes">' + jumpLinks + '</nav>');
  }

  const cards = validated.map((item, index) => {
    const children = [
      renderProse({ text: item.quote }),
      renderCopy({
        text: item.context.length > 0 ? item.attribution + ', ' + item.context : item.attribution
      })
    ];
    if (validated.length > 1) {
      const controls = [];
      if (index > 0) {
        controls.push(renderButton({
          label: 'Previous quote',
          href: '#' + validated[index - 1].anchorId
        }));
      }
      if (index < validated.length - 1) {
        controls.push(renderButton({
          label: 'Next quote',
          href: '#' + validated[index + 1].anchorId
        }));
      }
      if (controls.length > 0) {
        children.push(renderActions({ children: controls.join('') }));
      }
    }
    return '<article class="lo-card" id="' + item.anchorId + '">' + children.join('') + '</article>';
  });
  parts.push(renderGrid({ children: cards.join('') }));
  return { tag: 'section', classes: ['lo-section'], html: parts.join('') };
}

export function renderCtaSplit(context) {
  const normalized = isPlainObject(context?.normalized) ? context.normalized : {};
  const props = isPlainObject(context?.props) ? context.props : {};
  const eyebrow = optionalSafe(props.eyebrow, 40, 'cta.eyebrow');
  const heading = requireSafe(
    pick(props.heading, pick(normalized.tagline, normalized.name)) || 'Get in touch',
    { maxChars: 140, label: 'cta.heading' }
  );
  const description = optionalSafe(props.description, 260, 'cta.description');
  const actionLabel = requireSafe(pick(props.actionLabel, 'Get in touch'), {
    maxChars: 60,
    label: 'cta.actionLabel'
  });
  const href = safeActionHref(context?.destinations?.contactActionHref);

  const leftChildren = [];
  if (eyebrow.length > 0) leftChildren.push(renderEyebrow(eyebrow));
  leftChildren.push(renderHeading({ text: heading, level: 2 }));
  if (description.length > 0) leftChildren.push(renderCopy({ text: description }));
  const left = renderStack({ children: leftChildren.join('') });

  if (!href) {
    return {
      tag: 'section',
      classes: ['lo-cta', 'lo-cta-band', 'lo-section'],
      html: left
    };
  }
  const actionPanel = renderPanel({
    children: renderActions({
      children: renderButton({ label: actionLabel, href })
    })
  });
  return {
    tag: 'section',
    classes: ['lo-cta', 'lo-cta-band', 'lo-section'],
    html: renderColumns({ children: left + actionPanel })
  };
}

export function renderPricingPlanGrid(context) {
  const props = isPlainObject(context?.props) ? context.props : {};
  const heading = requireSafe(pick(props.heading, 'Plans and pricing'), {
    maxChars: 120,
    label: 'pricing.heading'
  });
  const intro = optionalSafe(props.intro, 260, 'pricing.intro');
  const notice = optionalSafe(props.notice, 300, 'pricing.notice');
  const plans = Array.isArray(props.plans) ? props.plans : [];
  const href = safeActionHref(context?.destinations?.contactActionHref);

  const parts = [renderHeading({ text: heading, level: 2 })];
  if (intro.length > 0) parts.push(renderCopy({ text: intro }));
  if (notice.length > 0) parts.push(renderCopy({ text: notice }));
  if (plans.length === 0) {
    parts.push(renderCopy({ text: MISSING_NOTE }));
    return { tag: 'section', classes: ['lo-section'], html: parts.join('') };
  }

  const cards = plans.map(plan => {
    if (!isPlainObject(plan)) throw new TypeError('Invalid pricing plan');
    const name = requireSafe(plan.name, { maxChars: 60, label: 'plan.name' });
    const price = requireSafe(plan.price, { maxChars: 40, label: 'plan.price' });
    const billingPeriod = requireSafe(plan.billingPeriod, { maxChars: 40, label: 'plan.billingPeriod' });
    const description = optionalSafe(plan.description, 200, 'plan.description');
    const terms = requireSafe(plan.terms, { maxChars: 200, label: 'plan.terms' });
    if (!Array.isArray(plan.features) || plan.features.length === 0) {
      throw new TypeError('Invalid plan.features');
    }
    const features = plan.features.map(feature =>
      requireSafe(feature, { maxChars: 100, label: 'plan.features' })
    );
    if (plan.featured !== undefined && typeof plan.featured !== 'boolean') {
      throw new TypeError('Invalid plan.featured');
    }
    const actionLabel = optionalSafe(plan.actionLabel, 60, 'plan.actionLabel');

    const children = [
      renderProse({ text: price }),
      renderCopy({ text: billingPeriod })
    ];
    if (description.length > 0) children.push(renderCopy({ text: description }));
    children.push(renderList({ items: features, classes: ['lo-stack'] }));
    children.push(renderCopy({ text: terms }));
    if (actionLabel.length > 0 && href) {
      children.push(renderActions({
        children: renderButton({ label: actionLabel, href })
      }));
    }
    return renderCard({
      ...(plan.featured === true ? { eyebrow: 'Featured plan' } : {}),
      heading: name,
      headingLevel: 3,
      children: children.join('')
    });
  });
  parts.push(renderGrid({ children: cards.join('') }));
  return { tag: 'section', classes: ['lo-section'], html: parts.join('') };
}

function renderContactFormMarkup(adapter, submitLabel) {
  const action = escapeHtml(adapter.workerUrl + '/submit');
  const sitekey = escapeHtml(adapter.sitekey);
  return '<form class="lo-form" action="' + action + '" method="post">' +
    '<label class="lo-form-field" for="lo-name">Name</label>' +
    '<input id="lo-name" name="name" type="text" autocomplete="name" required maxlength="120">' +
    '<label class="lo-form-field" for="lo-email">Email</label>' +
    '<input id="lo-email" name="email" type="email" autocomplete="email" required maxlength="254">' +
    '<label class="lo-form-field" for="lo-message">Message</label>' +
    '<textarea id="lo-message" name="message" rows="5" required maxlength="4000"></textarea>' +
    '<div class="cf-turnstile" data-sitekey="' + sitekey + '"></div>' +
    renderButton({ label: submitLabel, type: 'submit' }) +
    '</form>';
}

export function renderContactSplitForm(context) {
  const normalized = isPlainObject(context?.normalized) ? context.normalized : {};
  const props = isPlainObject(context?.props) ? context.props : {};
  const heading = requireSafe(pick(props.heading, 'Contact'), {
    maxChars: 120,
    label: 'contact.heading'
  });
  const intro = optionalSafe(props.intro, 260, 'contact.intro');
  const note = optionalSafe(props.note, 260, 'contact.note');
  const submitLabel = requireSafe(pick(props.submitLabel, 'Send message'), {
    maxChars: 60,
    label: 'contact.submitLabel'
  });
  const name = requireSafe(pick(normalized.name, 'This business'), {
    maxChars: 80,
    label: 'contact.name'
  });
  const mailtoHref = safeMailto(normalized.contactEmail);

  const leftChildren = [renderHeading({ text: heading, level: 2 })];
  if (intro.length > 0) leftChildren.push(renderCopy({ text: intro }));
  if (note.length > 0) leftChildren.push(renderCopy({ text: note }));
  const left = renderStack({ children: leftChildren.join('') });

  const panelChildren = [renderHeading({ text: name, level: 3 })];
  const adapter = validateContactFormAttachment(context?.contactForm, { path: 'contactForm' });
  if (adapter.ok && adapter.value) {
    panelChildren.push(renderContactFormMarkup(adapter.value, submitLabel));
  } else {
    panelChildren.push('<p class="lo-copy" role="status">' + UNAVAILABLE_NOTICE + '</p>');
    if (mailtoHref) {
      panelChildren.push(renderActions({
        children: renderButton({ label: 'Email us', href: mailtoHref })
      }));
    } else {
      panelChildren.push(renderCopy({ text: CONTACT_PLACEHOLDER }));
    }
  }
  const panel = renderPanel({
    children: renderStack({ children: panelChildren.join('') })
  });
  return {
    tag: 'section',
    classes: ['lo-contact', 'lo-contact-form', 'lo-section'],
    html: renderColumns({ children: left + panel })
  };
}

export const WS15_MODULE_RENDERERS = Object.freeze({
  'testimonials.carousel': renderTestimonialsCarousel,
  'cta.split': renderCtaSplit,
  'pricing.plan-grid': renderPricingPlanGrid,
  'contact.split-form': renderContactSplitForm
});

export const WS15_RENDERER_IDS = Object.freeze(Object.keys(WS15_MODULE_RENDERERS));

export const WS15_DEFAULT_RENDERERS = Object.freeze({
  ...DEFAULT_MODULE_RENDERERS,
  ...WS15_MODULE_RENDERERS
});

export const WS15_DEFAULT_RENDERER_IDS = Object.freeze(Object.keys(WS15_DEFAULT_RENDERERS));

export function resolveRendererRegistry(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS15_DEFAULT_RENDERERS)) {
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
