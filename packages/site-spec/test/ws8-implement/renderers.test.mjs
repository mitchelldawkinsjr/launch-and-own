// WS8 renderer unit tests: accessible controls, safe fallbacks, no invented
// contact/testimonial content, closed classes and no remote assets
// (hub #313, work thread #334).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws8 from '../../src/ws8-implement/index.mjs';
import { ALLOWED_CLASSES, validateClassTokens } from '../../../../src/ws3-define/index.mjs';

const allowed = new Set(ALLOWED_CLASSES);

function assertAllowedClasses(html) {
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    for (const token of match[1].split(/\s+/).filter(Boolean)) {
      assert.ok(allowed.has(token), 'class must be allowlisted: ' + token);
    }
  }
  const checked = validateClassTokens([...new Set([...html.matchAll(/\bclass="([^"]*)"/g)]
    .flatMap(match => match[1].split(/\s+/).filter(Boolean)))]);
  assert.equal(checked.ok, true);
}

function baseContext(overrides = {}) {
  return {
    normalized: {
      name: 'Alder & Rye',
      tagline: 'Slow meals, baked in the neighborhood',
      about: 'A fictional neighborhood bakery.',
      contactEmail: 'hello@alder-rye.example'
    },
    props: {},
    destinations: {
      contactActionHref: 'mailto:hello@alder-rye.example',
      homeHref: '/'
    },
    ...overrides
  };
}

test('cta.banner renders an inverse band with a validated action and safe fallbacks', () => {
  const result = ws8.renderCtaBanner(baseContext({
    props: {
      heading: 'Plan a pickup',
      description: 'Tell us what you need.',
      actionLabel: 'Send a note'
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-cta', 'lo-cta-band', 'lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Plan a pickup<\/h2>/);
  assert.match(result.html, /Tell us what you need\./);
  assert.match(result.html, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Send a note<\/a>/);
  assertAllowedClasses(result.html);

  const fallback = ws8.renderCtaBanner(baseContext({ props: {} }));
  assert.match(fallback.html, /<h2 class="lo-heading">Slow meals, baked in the neighborhood<\/h2>/);
  assert.match(fallback.html, />Get in touch<\/a>/);
  assert.ok(!fallback.html.includes('lo-copy'), 'blank description emits no copy');

  const noDestination = ws8.renderCtaBanner(baseContext({
    props: { heading: 'No destination' },
    destinations: { contactActionHref: null }
  }));
  assert.ok(!noDestination.html.includes('<a'), 'no dead or invented action is rendered');
  assert.match(noDestination.html, /No destination/);
});

test('faq.accordion renders native question disclosures', () => {
  const result = ws8.renderFaqAccordion(baseContext({
    props: {
      heading: 'Questions',
      intro: 'Read before visiting.',
      items: [
        { question: 'How far ahead?', answer: 'Two days is plenty.' },
        { question: 'Catering?', answer: 'Yes, small boxes.' }
      ]
    },
    destinations: { contactActionHref: '#lo-000000000001' }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section', 'lo-content']);
  assert.match(result.html, /<h2 class="lo-heading">Questions<\/h2>/);
  assert.match(result.html, /Read before visiting\./);
  assert.equal((result.html.match(/<details class="lo-card">/g) || []).length, 2);
  assert.match(result.html, /<summary>How far ahead\?<\/summary>/);
  assert.match(result.html, /<p class="lo-copy">Two days is plenty\.<\/p>/);
  assert.match(result.html, /<a class="lo-action" href="#lo-000000000001">Ask a question<\/a>/);
  assert.ok(!result.html.includes(' open'), 'disclosures start collapsed');
  assert.ok(!result.html.includes('aria-expanded'), 'no script-only accordion attributes');
  assertAllowedClasses(result.html);

  const defaults = ws8.renderFaqAccordion(baseContext({ props: { items: [{ question: 'Q', answer: 'A' }] } }));
  assert.match(defaults.html, /<h2 class="lo-heading">Frequently asked questions<\/h2>/);
  const escaped = ws8.renderFaqAccordion(baseContext({
    props: { items: [{ question: 'Bread & butter?', answer: 'Yes & no.' }] }
  }));
  assert.match(escaped.html, /<summary>Bread &amp; butter\?<\/summary>/);
  assert.match(escaped.html, /Yes &amp; no\./);
  const empty = ws8.renderFaqAccordion(baseContext({ props: { items: [] } }));
  assert.match(empty.html, /not available yet/, 'empty items never invent answers');
});

test('testimonials.quote-grid renders attributed quote cards and refuses fabrication fallbacks', () => {
  const result = ws8.renderTestimonialsQuoteGrid(baseContext({
    props: {
      heading: 'Kind words',
      items: [
        { quote: 'A fictional quote.', attribution: 'Sample Neighbor', context: 'Fixture reviewer' },
        { quote: 'Another fictional quote.', attribution: 'Fixture Team', context: '' }
      ]
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Kind words<\/h2>/);
  assert.match(result.html, /<div class="lo-grid">/);
  assert.equal((result.html.match(/<article class="lo-card">/g) || []).length, 2);
  assert.match(result.html, /<p class="lo-prose">A fictional quote\.<\/p>/);
  assert.match(result.html, /Sample Neighbor, Fixture reviewer/);
  assert.match(result.html, /Fixture Team/);
  assert.ok(!result.html.includes('Fixture Team, '), 'blank context is omitted cleanly');
  assertAllowedClasses(result.html);

  const defaults = ws8.renderTestimonialsQuoteGrid(baseContext({ props: { items: [{ quote: 'Q', attribution: 'A' }] } }));
  assert.match(defaults.html, /<h2 class="lo-heading">What people say<\/h2>/);
  const empty = ws8.renderTestimonialsQuoteGrid(baseContext({ props: { items: [] } }));
  assert.match(empty.html, /not available yet/, 'empty testimonials never fabricate quotes');
});

test('gallery.grid renders CSS-only labelled region frames with no remote assets', () => {
  const mediaCalls = [];
  const context = baseContext({
    props: {
      heading: 'Inside',
      items: [
        { alt: 'Warm bread shelf illustration', label: 'Morning', caption: 'A local frame.' },
        { alt: 'Calm counter illustration', label: '', caption: '' }
      ]
    },
    media(options) {
      mediaCalls.push(options);
      return '<div class="lo-stack lo-card"><div class="lo-panel" role="region" aria-label="' +
        options.alt + '"></div></div>';
    }
  });
  const result = ws8.renderGalleryGrid(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Inside<\/h2>/);
  assert.equal(mediaCalls.length, 2);
  assert.deepEqual(mediaCalls[0], {
    alt: 'Warm bread shelf illustration',
    classes: ['lo-card'],
    label: 'Morning',
    caption: 'A local frame.'
  });
  assert.deepEqual(mediaCalls[1], {
    alt: 'Calm counter illustration',
    classes: ['lo-card']
  });
  assert.equal(result.html.includes('<img'), false);
  assert.equal(result.html.includes('<picture'), false);
  assert.equal(result.html.includes('http'), false);
  assertAllowedClasses(result.html);

  const defaults = ws8.renderGalleryGrid(baseContext({
    props: { items: [{ alt: 'Frame alt' }] },
    media: options => '<div class="lo-panel" role="region" aria-label="' + options.alt + '"></div>'
  }));
  assert.match(defaults.html, /<h2 class="lo-heading">Gallery<\/h2>/);
  const empty = ws8.renderGalleryGrid(baseContext({ props: { items: [] }, media: () => '' }));
  assert.match(empty.html, /not available yet/, 'empty gallery never invents assets');
});

test('contact.contact-details exposes only validated name/email with safe placeholder fallback', () => {
  const result = ws8.renderContactDetails(baseContext({
    props: { heading: 'Visit or write', note: 'Replies within two business days.' }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-contact', 'lo-contact-direct', 'lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Visit or write<\/h2>/);
  assert.match(result.html, /<h3 class="lo-heading">Alder &amp; Rye<\/h3>/);
  assert.match(result.html, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Email us<\/a>/);
  assert.match(result.html, /Replies within two business days\./);
  assert.ok(!result.html.includes('tel:'));
  assert.ok(!result.html.includes('address'));
  assertAllowedClasses(result.html);

  const noEmail = ws8.renderContactDetails(baseContext({
    normalized: { name: 'Alder & Rye', contactEmail: '' },
    props: {}
  }));
  assert.match(noEmail.html, /Contact details are available on request\./);
  assert.ok(!noEmail.html.includes('mailto:'), 'blank email never fabricates a link');
  assert.match(noEmail.html, /<h2 class="lo-heading">Contact details<\/h2>/);
  assert.equal((noEmail.html.match(/<p class="lo-copy">/g) || []).length, 1, 'only the safe placeholder copy is emitted');
});

test('WS8 renderer registry merges built-ins and WS8 variants and validates override maps', () => {
  assert.deepEqual(ws8.WS8_RENDERER_IDS, ws8.WS8_MODULE_IDS);
  assert.equal(ws8.WS8_DEFAULT_RENDERER_IDS.length, 19);
  for (const id of ws8.WS8_MODULE_IDS) {
    assert.equal(typeof ws8.WS8_DEFAULT_RENDERERS[id], 'function');
  }
  assert.equal(typeof ws8.WS8_DEFAULT_RENDERERS['header.centered'], 'function');
  const custom = () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2>' });
  const resolved = ws8.resolveRendererRegistry({ 'faq.accordion': custom });
  assert.equal(resolved['faq.accordion'], custom);
  assert.equal(resolved['cta.banner'], ws8.WS8_MODULE_RENDERERS['cta.banner']);
  assert.ok(Object.isFrozen(resolved));
  assert.throws(() => ws8.resolveRendererRegistry('nope'), /Map or plain object/);
  assert.throws(() => ws8.resolveRendererRegistry({ 'faq.accordion': 'nope' }), /non-empty module id to a function/);
});
