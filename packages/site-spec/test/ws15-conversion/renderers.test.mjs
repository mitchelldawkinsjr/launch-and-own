// WS15 renderer unit tests: accessible controls, safe fallbacks, no invented
// pricing/contact content, approved-adapter-only form rendering, closed classes
// and no fake success feedback (hub #313, work thread #359).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws15 from '../../src/ws15-conversion/index.mjs';
import { ALLOWED_CLASSES, validateClassTokens } from '../../../../src/ws3-define/index.mjs';

const allowed = new Set(ALLOWED_CLASSES);
const contactForm = {
  workerUrl: 'https://demo-form.acct.workers.dev',
  sitekey: 'sitekey-12345678'
};

function assertAllowedClasses(html, { contactForm: hasForm = false } = {}) {
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    for (const token of match[1].split(/\s+/).filter(Boolean)) {
      if (hasForm && token === 'cf-turnstile') continue;
      assert.ok(allowed.has(token), 'class must be allowlisted: ' + token);
    }
  }
  const checked = validateClassTokens([...new Set([...html.matchAll(/\bclass="([^"]*)"/g)]
    .flatMap(match => match[1].split(/\s+/).filter(Boolean))
    .filter(token => !(hasForm && token === 'cf-turnstile')))]);
  assert.equal(checked.ok, true, checked.errors.map(error => error.code).join(', '));
}

function baseContext(overrides = {}) {
  return {
    instanceId: 'lo-111111111111',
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

test('testimonials.carousel renders all quotes with manual anchor controls and no autoplay or fake pause', () => {
  const result = ws15.renderTestimonialsCarousel(baseContext({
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
  assert.match(result.html, /<nav class="lo-actions" aria-label="Testimonial quotes">/);
  assert.equal((result.html.match(/<article class="lo-card" id="lo-[a-f0-9]{12}">/g) || []).length, 2);
  const quoteIds = [...result.html.matchAll(/<article class="lo-card" id="(lo-[a-f0-9]{12})">/g)].map(match => match[1]);
  assert.equal(new Set(quoteIds).size, 2);
  assert.match(result.html, new RegExp('href="#' + quoteIds[0] + '">Quote 1</a>'));
  assert.match(result.html, new RegExp('href="#' + quoteIds[1] + '">Quote 2</a>'));
  assert.match(result.html, new RegExp('href="#' + quoteIds[1] + '">Next quote</a>'));
  assert.match(result.html, new RegExp('href="#' + quoteIds[0] + '">Previous quote</a>'));
  assert.equal((result.html.match(/>Next quote<\/a>/g) || []).length, 1);
  assert.equal((result.html.match(/>Previous quote<\/a>/g) || []).length, 1);
  assert.match(result.html, /<p class="lo-prose">A fictional quote\.<\/p>/);
  assert.match(result.html, /Sample Neighbor, Fixture reviewer/);
  assert.match(result.html, /Fixture Team<\/p>/);
  assert.ok(!result.html.includes('Fixture Team, '), 'blank context is omitted cleanly');
  assert.doesNotMatch(result.html, /autoplay|pause|play|timer|animation|transition|<script|aria-hidden/i);
  assert.ok(!result.html.includes('hidden'), 'all quotes remain visible in the DOM');
  assertAllowedClasses(result.html);

  const defaults = ws15.renderTestimonialsCarousel(baseContext({
    props: { items: [{ quote: 'Single quote.', attribution: 'Fixture' }] }
  }));
  assert.match(defaults.html, /<h2 class="lo-heading">What people say<\/h2>/);
  assert.ok(!defaults.html.includes('<nav'), 'single quote needs no jump controls');
  assert.ok(!defaults.html.includes('Previous quote'));
  assert.ok(!defaults.html.includes('Next quote'));
  assert.equal((defaults.html.match(/<article class="lo-card"/g) || []).length, 1);

  const empty = ws15.renderTestimonialsCarousel(baseContext({ props: { items: [] } }));
  assert.match(empty.html, /not available yet/, 'empty testimonials never fabricate quotes');

  const otherInstance = ws15.renderTestimonialsCarousel(baseContext({
    instanceId: 'lo-222222222222',
    props: { items: [{ quote: 'Single quote.', attribution: 'Fixture' }, { quote: 'Second quote.', attribution: 'Fixture' }] }
  }));
  const firstIds = [...result.html.matchAll(/id="(lo-[a-f0-9]{12})"/g)].map(match => match[1]);
  const otherIds = [...otherInstance.html.matchAll(/id="(lo-[a-f0-9]{12})"/g)].map(match => match[1]);
  assert.notDeepEqual(firstIds, otherIds);

  assert.throws(
    () => ws15.renderTestimonialsCarousel(baseContext({ props: { items: [{ quote: 'No attribution.' }] } })),
    error => error instanceof TypeError && /testimonial\.attribution/.test(error.message)
  );
  assert.throws(
    () => ws15.renderTestimonialsCarousel(baseContext({ props: { items: [{ quote: '<script>x</script>', attribution: 'A' }] } })),
    error => error instanceof TypeError && error.code === 'forbidden_markup'
  );
});

test('cta.split renders a split band action only from the validated contact destination', () => {
  const result = ws15.renderCtaSplit(baseContext({
    props: {
      eyebrow: 'Neighborhood pickup',
      heading: 'Plan a pickup',
      description: 'Tell us what you need.',
      actionLabel: 'Send a note'
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-cta', 'lo-cta-band', 'lo-section']);
  assert.match(result.html, /<span class="lo-eyebrow">Neighborhood pickup<\/span>/);
  assert.match(result.html, /<h2 class="lo-heading">Plan a pickup<\/h2>/);
  assert.match(result.html, /Tell us what you need\./);
  assert.match(result.html, /<div class="lo-columns">/);
  assert.match(result.html, /<div class="lo-panel">.*<a class="lo-action" href="mailto:hello@alder-rye\.example">Send a note<\/a>/);
  assertAllowedClasses(result.html);

  const fallback = ws15.renderCtaSplit(baseContext({ props: {} }));
  assert.match(fallback.html, /<h2 class="lo-heading">Slow meals, baked in the neighborhood<\/h2>/);
  assert.match(fallback.html, />Get in touch<\/a>/);
  assert.ok(!fallback.html.includes('lo-eyebrow'), 'blank eyebrow emits no eyebrow');

  const noDestination = ws15.renderCtaSplit(baseContext({
    props: { heading: 'No destination', description: 'Still readable copy.' },
    destinations: { contactActionHref: null }
  }));
  assert.ok(!noDestination.html.includes('<a'), 'no dead or invented action is rendered');
  assert.ok(!noDestination.html.includes('lo-panel'), 'no empty action panel is rendered');
  assert.match(noDestination.html, /No destination/);
  assert.match(noDestination.html, /Still readable copy\./);

  const unsafeDestination = ws15.renderCtaSplit(baseContext({
    props: { heading: 'Unsafe destination' },
    destinations: { contactActionHref: 'javascript:alert(1)' }
  }));
  assert.ok(!unsafeDestination.html.includes('<a'), 'unvalidated destination is refused');
  assert.ok(!unsafeDestination.html.includes('javascript:'));

  const externalDestination = ws15.renderCtaSplit(baseContext({
    props: { heading: 'External destination' },
    destinations: { contactActionHref: 'https://evil.example/' }
  }));
  assert.ok(!externalDestination.html.includes('<a'));
});

test('pricing.plan-grid renders price, billing period, features and terms verbatim with a text featured marker', () => {
  const plans = [
    {
      name: 'Fixture Morning Box',
      price: '$24',
      billingPeriod: 'per box',
      description: 'A fictional fixture box.',
      terms: 'Fixture terms: order two days ahead; pay at pickup.',
      features: ['Seasonal loaves', 'Morning pastries'],
      featured: true,
      actionLabel: 'Choose this plan'
    },
    {
      name: 'Fixture Table Box',
      price: '$48',
      billingPeriod: 'per box',
      terms: 'Fixture terms: order three days ahead; balance due at pickup.',
      features: ['Seasonal loaves'],
      actionLabel: 'Choose this plan'
    }
  ];
  const result = ws15.renderPricingPlanGrid(baseContext({
    props: {
      heading: 'Fixture bakery boxes',
      intro: 'Sample pricing content.',
      notice: 'Fixture notice: sample data only.',
      plans
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Fixture bakery boxes<\/h2>/);
  assert.match(result.html, /Sample pricing content\./);
  assert.match(result.html, /Fixture notice: sample data only\./);
  assert.equal((result.html.match(/<article class="lo-card">/g) || []).length, 2);
  for (const plan of plans) {
    assert.match(result.html, new RegExp('<h3 class="lo-heading">' + plan.name + '<\\/h3>'));
    assert.ok(result.html.includes('<p class="lo-prose">' + plan.price + '</p>'), 'price is rendered verbatim');
    assert.ok(result.html.includes('<p class="lo-copy">' + plan.billingPeriod + '</p>'), 'billing period is rendered verbatim');
    assert.ok(result.html.includes(plan.terms), 'terms are rendered verbatim');
    for (const feature of plan.features) {
      assert.match(result.html, new RegExp('<li>' + feature + '<\\/li>'));
    }
  }
  assert.equal((result.html.match(/>Featured plan<\/span>/g) || []).length, 1);
  assert.equal((result.html.match(/<a class="lo-action" href="mailto:hello@alder-rye\.example">Choose this plan<\/a>/g) || []).length, 2);
  assert.ok(!result.html.includes('"price"'), 'no computed or serialized price fields leak');
  assertAllowedClasses(result.html);

  const defaults = ws15.renderPricingPlanGrid(baseContext({
    props: { plans: [{ name: 'Fixture Plan', price: '$10', billingPeriod: 'per month', terms: 'Fixture terms.', features: ['Feature'] }] }
  }));
  assert.match(defaults.html, /<h2 class="lo-heading">Plans and pricing<\/h2>/);
  assert.ok(!defaults.html.includes('Featured plan'));
  assert.ok(!defaults.html.includes('<a '), 'no action is invented without actionLabel and destination');

  const noDestination = ws15.renderPricingPlanGrid(baseContext({
    props: { plans: [{ ...plans[0] }] },
    destinations: { contactActionHref: null }
  }));
  assert.ok(!noDestination.html.includes('<a '), 'action omitted without validated destination');

  const noLabel = ws15.renderPricingPlanGrid(baseContext({
    props: { plans: [{ ...plans[1], actionLabel: '' }] }
  }));
  assert.ok(!noLabel.html.includes('<a '), 'action omitted when no label supplied');

  const empty = ws15.renderPricingPlanGrid(baseContext({ props: { plans: [] } }));
  assert.match(empty.html, /not available yet/, 'empty plans never invent pricing');

  assert.throws(
    () => ws15.renderPricingPlanGrid(baseContext({ props: { plans: [{ ...plans[0], price: undefined }] } })),
    error => error instanceof TypeError && error.code === 'text_required' || error?.code === 'not_text'
  );
  assert.throws(
    () => ws15.renderPricingPlanGrid(baseContext({ props: { plans: [{ ...plans[0], features: [] }] } })),
    error => error instanceof TypeError
  );
  assert.throws(
    () => ws15.renderPricingPlanGrid(baseContext({ props: { plans: [{ ...plans[0], terms: '<b>x</b>' }] } })),
    error => error instanceof TypeError && error.code === 'forbidden_markup'
  );
  assert.throws(
    () => ws15.renderPricingPlanGrid(baseContext({ props: { plans: [{ ...plans[0], featured: 'yes' }] } })),
    error => error instanceof TypeError
  );
});

test('contact.split-form without an approved adapter is visibly unavailable and never fakes submission', () => {
  const result = ws15.renderContactSplitForm(baseContext({
    props: {
      heading: 'Tell us about your order',
      intro: 'Share a few details.',
      note: 'Fixture note: replies within two days.',
      submitLabel: 'Send fixture message'
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-contact', 'lo-contact-form', 'lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Tell us about your order<\/h2>/);
  assert.match(result.html, /<h3 class="lo-heading">Alder &amp; Rye<\/h3>/);
  assert.match(result.html, /Share a few details\./);
  assert.match(result.html, /Fixture note: replies within two days\./);
  assert.match(result.html, /<p class="lo-copy" role="status">The online contact form is currently unavailable\.<\/p>/);
  assert.match(result.html, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Email us<\/a>/);
  assert.ok(!result.html.includes('<form'));
  assert.ok(!result.html.includes('action='));
  assert.ok(!result.html.includes('data-sitekey'));
  assert.ok(!result.html.includes('<button'));
  assert.ok(!result.html.includes('lo-form"'));
  assert.doesNotMatch(result.html, /message sent|thank you|success|submitted|thanks/i);
  assertAllowedClasses(result.html);

  const blankEmail = ws15.renderContactSplitForm(baseContext({
    props: {},
    normalized: { name: 'Alder & Rye', tagline: 'Fixture', about: 'Fixture', contactEmail: '' }
  }));
  assert.match(blankEmail.html, /Contact details are available on request\./);
  assert.ok(!blankEmail.html.includes('mailto:'));
  assert.ok(!blankEmail.html.includes('<form'));
  assert.match(blankEmail.html, /<h2 class="lo-heading">Contact<\/h2>/);

  const invalidEmail = ws15.renderContactSplitForm(baseContext({
    normalized: { name: 'Alder & Rye', tagline: 'Fixture', about: 'Fixture', contactEmail: 'not an email' }
  }));
  assert.ok(!invalidEmail.html.includes('mailto:'));
  assert.match(invalidEmail.html, /Contact details are available on request\./);
});

test('contact.split-form renders a labelled POST form only with a validated adapter and no success copy', () => {
  const result = ws15.renderContactSplitForm(baseContext({
    props: {
      heading: 'Tell us about your order',
      intro: 'Share a few details.',
      note: 'Fixture note: replies within two days.',
      submitLabel: 'Send fixture message'
    },
    contactForm
  }));
  assert.match(result.html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(result.html, /<label class="lo-form-field" for="lo-name">Name<\/label>/);
  assert.match(result.html, /<input id="lo-name" name="name" type="text" autocomplete="name" required maxlength="120">/);
  assert.match(result.html, /<label class="lo-form-field" for="lo-email">Email<\/label>/);
  assert.match(result.html, /<input id="lo-email" name="email" type="email" autocomplete="email" required maxlength="254">/);
  assert.match(result.html, /<label class="lo-form-field" for="lo-message">Message<\/label>/);
  assert.match(result.html, /<textarea id="lo-message" name="message" rows="5" required maxlength="4000"><\/textarea>/);
  assert.match(result.html, /<div class="cf-turnstile" data-sitekey="sitekey-12345678"><\/div>/);
  assert.match(result.html, /<button class="lo-action" type="submit">Send fixture message<\/button>/);
  assert.ok(!result.html.includes('available on request'));
  assert.ok(!result.html.includes('unavailable'));
  assert.doesNotMatch(result.html, /message sent|thank you|success|submitted|thanks/i);
  assert.ok(!result.html.includes('<script'));
  assertAllowedClasses(result.html, { contactForm: true });

  const defaults = ws15.renderContactSplitForm(baseContext({ props: {}, contactForm }));
  assert.match(defaults.html, /<button class="lo-action" type="submit">Send message<\/button>/);
  assert.match(defaults.html, /<h2 class="lo-heading">Contact<\/h2>/);

  let callbackCalls = 0;
  const malformed = ws15.renderContactSplitForm(baseContext({
    contactForm: { ...contactForm, onSubmit: () => { callbackCalls += 1; } }
  }));
  assert.equal(callbackCalls, 0);
  assert.ok(!malformed.html.includes('<form'));
  assert.ok(!malformed.html.includes('action='));
  assert.ok(!malformed.html.includes('onSubmit'));
  assert.match(malformed.html, /The online contact form is currently unavailable\./);

  const unapproved = ws15.renderContactSplitForm(baseContext({
    contactForm: { workerUrl: 'https://forms.example.com', sitekey: 'sitekey-12345678' }
  }));
  assert.ok(!unapproved.html.includes('<form'));
  assert.ok(!unapproved.html.includes('forms.example.com'));
  assert.match(unapproved.html, /The online contact form is currently unavailable\./);

  const badSitekey = ws15.renderContactSplitForm(baseContext({
    contactForm: { workerUrl: contactForm.workerUrl, sitekey: 'short' }
  }));
  assert.ok(!badSitekey.html.includes('<form'));
  assert.ok(!badSitekey.html.includes('data-sitekey'));
});
