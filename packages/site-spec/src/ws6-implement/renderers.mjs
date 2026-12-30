// WS6 built-in module renderers (M2 hub #313, work thread #332).
//
// Every built-in WS2/WS3 variant renders through the WS4 accessible primitives
// and emits only WS3-allowlisted tags/classes/attributes. Renderers return a
// small element descriptor { tag, classes, html } that the composition layer
// wraps with the deterministic instance id and scope attribute. Additional
// reviewed variants can be supplied through the renderer registry. Pure ESM.

import {
  renderActions,
  renderBrand,
  renderButton,
  renderColumns,
  renderCopy,
  renderEyebrow,
  renderHeading,
  renderList,
  renderMedia,
  renderProse,
  renderStack
} from '../../design-system/index.mjs';
import {
  escapeHtml,
  validateUrl
} from '../../../../src/ws3-define/index.mjs';
import { truncateText } from './metadata.mjs';

function pick(primary, fallback) {
  if (typeof primary === 'string' && primary.trim().length > 0) return primary;
  if (Array.isArray(primary) && primary.length > 0) return primary;
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  if (Array.isArray(fallback)) return fallback;
  return '';
}

function safeRouteHref(href) {
  const checked = validateUrl(href, { kind: 'route', path: 'href' });
  if (!checked.ok) {
    const error = new Error('Route href is not allowlisted');
    error.code = 'invalid_route_href';
    throw error;
  }
  return checked.value;
}

function mediaAlt(context) {
  const name = pick(context.normalized.name, 'this business');
  return truncateText('Local responsive visual panel for ' + name, 120);
}

function mediaCaption(context) {
  const name = pick(context.normalized.name, 'this business');
  return truncateText('A local CSS-only visual panel for ' + name + '.', 600);
}

function primaryAction(context, label) {
  const href = context.destinations.contactActionHref;
  if (!href) return '';
  return renderActions({
    children: renderButton({ label, href })
  });
}

function navMarkup(context) {
  const items = Array.isArray(context.navPages) ? context.navPages : [];
  return items.map(item => {
    const href = safeRouteHref(item.href);
    const current = item.page === context.page ? ' aria-current="page"' : '';
    return '<a href="' + escapeHtml(href) + '"' + current + '>' + escapeHtml(item.label) + '</a>';
  }).join('');
}

function renderShellHeader(variant) {
  return function renderHeader(context) {
    const name = pick(context.props.name, context.normalized.name);
    const variantClass = variant === 'centered' ? 'lo-header-centered' : 'lo-header-bar';
    const html = '<nav class="lo-nav" aria-label="Main navigation">' +
      renderBrand({ text: name, href: '/' }) +
      navMarkup(context) +
      '</nav>';
    return {
      tag: 'header',
      classes: ['lo-header', variantClass],
      html
    };
  };
}

function renderShellFooter(variant) {
  return function renderFooter(context) {
    const name = pick(context.props.name, context.normalized.name);
    const variantClass = variant === 'minimal' ? 'lo-footer-minimal' : 'lo-footer-columns';
    const actions = [];
    if (context.layout === 'multi-page') {
      if (context.destinations.contactPageHref) {
        actions.push({ label: 'Contact', href: context.destinations.contactPageHref });
      }
      if (variant === 'columns' && context.destinations.servicesPageHref) {
        actions.push({ label: 'Services', href: context.destinations.servicesPageHref });
      }
    } else if (context.destinations.contactActionHref) {
      actions.push({
        label: context.destinations.contactActionHref.startsWith('mailto:') ? 'Email us' : 'Contact',
        href: context.destinations.contactActionHref
      });
    }
    const actionMarkup = actions.length === 0
      ? ''
      : renderActions({
        children: actions.map(action => renderButton({
          label: action.label,
          href: action.href
        })).join('')
      });
    return {
      tag: 'footer',
      classes: ['lo-footer', variantClass],
      html: renderBrand({ text: name, href: '/' }) + actionMarkup
    };
  };
}

function renderHero(variant) {
  return function renderHeroModule(context) {
    const name = pick(context.props.name, context.normalized.name);
    const tagline = pick(context.props.tagline, context.normalized.tagline) || name;
    const about = pick(context.props.about, context.normalized.about);
    const parts = [
      renderEyebrow('Welcome'),
      renderHeading({ text: tagline, level: 1 })
    ];
    if (about) parts.push(renderCopy({ text: about }));
    const action = primaryAction(context, 'Get in touch');
    if (action) parts.push(action);
    if (variant === 'editorial') {
      return {
        tag: 'section',
        classes: ['lo-hero', 'lo-hero-editorial', 'lo-section'],
        html: parts.join('')
      };
    }
    const media = context.media({
      alt: mediaAlt(context),
      caption: mediaCaption(context),
      label: 'Visual study'
    });
    return {
      tag: 'section',
      classes: ['lo-hero', 'lo-hero-split', 'lo-section'],
      html: renderColumns({
        children: [
          renderStack({ children: parts.join('') }),
          media
        ].join('')
      })
    };
  };
}

function renderServices(variant) {
  return function renderServicesModule(context) {
    const services = pick(context.props.services, context.normalized.services);
    const items = Array.isArray(services) ? services : [];
    return {
      tag: 'section',
      classes: ['lo-services', variant === 'stack' ? 'lo-services-stack' : 'lo-services-grid', 'lo-section'],
      html: [
        renderHeading({ text: 'Services', level: 2 }),
        renderList({
          items,
          classes: [variant === 'stack' ? 'lo-stack' : 'lo-grid'],
          itemClasses: ['lo-card']
        })
      ].join('')
    };
  };
}

function renderAbout(variant) {
  return function renderAboutModule(context) {
    const name = pick(context.props.name, context.normalized.name);
    const about = pick(context.props.about, context.normalized.about);
    const parts = [
      renderHeading({ text: 'About ' + name, level: 2 })
    ];
    if (about) parts.push(renderProse({ text: about }));
    const media = context.media({
      alt: mediaAlt(context),
      caption: mediaCaption(context),
      label: 'Visual study'
    });
    if (variant === 'prose') {
      return {
        tag: 'section',
        classes: ['lo-about', 'lo-about-prose', 'lo-section'],
        html: parts.join('') + media
      };
    }
    return {
      tag: 'section',
      classes: ['lo-about', 'lo-about-split', 'lo-section'],
      html: renderColumns({
        children: [
          renderStack({ children: parts.join('') }),
          media
        ].join('')
      })
    };
  };
}

function renderContactDirect(context) {
  const contactEmail = pick(context.props.contactEmail, context.normalized.contactEmail);
  const parts = [renderHeading({ text: 'Contact', level: 2 })];
  if (contactEmail) {
    parts.push(renderCopy({ text: 'Have a question? We would love to hear from you.' }));
    parts.push(renderActions({
      children: renderButton({ label: 'Email us', href: 'mailto:' + contactEmail })
    }));
  } else {
    parts.push(renderCopy({ text: 'Contact details are available on request.' }));
  }
  return {
    tag: 'section',
    classes: ['lo-contact', 'lo-contact-direct', 'lo-section'],
    html: parts.join('')
  };
}

function renderContactForm(context) {
  const contactForm = context.props.contactForm ?? context.contactForm;
  if (!contactForm || typeof contactForm.workerUrl !== 'string' || typeof contactForm.sitekey !== 'string') {
    const error = new Error('Contact form module requires a validated contactForm attachment');
    error.code = 'missing_contact_form_attachment';
    throw error;
  }
  const contactEmail = pick(context.props.contactEmail, context.normalized.contactEmail);
  const parts = [renderHeading({ text: 'Contact', level: 2 })];
  if (contactEmail) {
    parts.push(renderActions({
      children: renderButton({ label: 'Email us', href: 'mailto:' + contactEmail })
    }));
  }
  parts.push(renderCopy({ text: 'Send a message using the form below.' }));
  const action = escapeHtml(contactForm.workerUrl + '/submit');
  const sitekey = escapeHtml(contactForm.sitekey);
  parts.push(
    '<form class="lo-form" action="' + action + '" method="post">' +
    '<label class="lo-form-field" for="lo-name">Name</label>' +
    '<input id="lo-name" name="name" type="text" autocomplete="name" required maxlength="120">' +
    '<label class="lo-form-field" for="lo-email">Email</label>' +
    '<input id="lo-email" name="email" type="email" autocomplete="email" required maxlength="254">' +
    '<label class="lo-form-field" for="lo-message">Message</label>' +
    '<textarea id="lo-message" name="message" rows="5" required maxlength="4000"></textarea>' +
    '<div class="lo-form-field" data-sitekey="' + sitekey + '"></div>' +
    '<button class="lo-action" type="submit">Send message</button>' +
    '</form>' +
    '<p id="lo-form-sent" class="lo-form-note" role="status">Thanks, your message was sent.</p>' +
    '<p id="lo-form-error" class="lo-form-note" role="alert">Your message was not sent. Check the form and try again.</p>'
  );
  return {
    tag: 'section',
    classes: ['lo-contact', 'lo-contact-form', 'lo-section'],
    html: parts.join('')
  };
}

function renderCta(variant) {
  return function renderCtaModule(context) {
    const name = pick(context.props.name, context.normalized.name);
    const tagline = pick(context.props.tagline, context.normalized.tagline) || name;
    const parts = [
      renderHeading({ text: tagline, level: 2 }),
      renderCopy({ text: 'Get in touch to learn more about working together.' })
    ];
    const action = primaryAction(context, 'Get in touch');
    if (action) parts.push(action);
    return {
      tag: 'section',
      classes: ['lo-cta', variant === 'inline' ? 'lo-cta-inline' : 'lo-cta-band', 'lo-section'],
      html: parts.join('')
    };
  };
}

export const DEFAULT_MODULE_RENDERERS = Object.freeze({
  'header.bar': renderShellHeader('bar'),
  'header.centered': renderShellHeader('centered'),
  'hero.editorial': renderHero('editorial'),
  'hero.split': renderHero('split'),
  'services.stack': renderServices('stack'),
  'services.grid': renderServices('grid'),
  'about.prose': renderAbout('prose'),
  'about.split': renderAbout('split'),
  'contact.direct': renderContactDirect,
  'contact.form': renderContactForm,
  'cta.inline': renderCta('inline'),
  'cta.band': renderCta('band'),
  'footer.minimal': renderShellFooter('minimal'),
  'footer.columns': renderShellFooter('columns')
});

export const DEFAULT_RENDERER_IDS = Object.freeze(Object.keys(DEFAULT_MODULE_RENDERERS));

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveRendererRegistry(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(DEFAULT_MODULE_RENDERERS)) {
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
