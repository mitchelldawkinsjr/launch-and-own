// WS15 deterministic composition tests: shell, accessible markup, scoped
// styles, contact adapter and unavailable states, pricing/terms display,
// destinations, refusals, stale evidence and callback isolation
// (hub #313, work thread #359).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws15 from '../../src/ws15-conversion/index.mjs';
import { resolveAppearance } from '../../design-system/index.mjs';
import {
  ALLOWED_CLASSES,
  validateRenderedHtml,
  validateClassTokens
} from '../../../../src/ws3-define/index.mjs';
import { validateScopedCss } from '../../../../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(
  join(ROOT, 'packages/site-spec/test/ws15-conversion/fixtures', name),
  'utf8'
));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-ws15.fieldnote.json');
const signal = fixture('site-spec-ws15.signal.json');
const contactForm = fixture('contact-form.json');

function assertCleanHtml(html, { contactForm: adapter = false } = {}) {
  const check = validateRenderedHtml(html, { contactForm: adapter });
  assert.equal(check.ok, true, check.errors.map(error => error.code + '@' + error.path).join(', '));
  for (const match of html.matchAll(/\bclass="([^"]*)"/g)) {
    if (adapter && match[1] === 'cf-turnstile') continue;
    for (const token of match[1].split(/\s+/).filter(Boolean)) {
      assert.ok(ALLOWED_CLASSES.includes(token), 'class must be allowlisted: ' + token);
    }
  }
  const classNames = [...new Set([...html.matchAll(/\bclass="([^"]*)"/g)]
    .flatMap(match => match[1].split(/\s+/).filter(Boolean))
    .filter(token => token !== 'cf-turnstile'))];
  assert.equal(classNames.length > 0, true);
  const checked = validateClassTokens(classNames);
  assert.equal(checked.ok, true, checked.errors.map(error => error.code).join(', '));
}

function assertScopedCss(html, preset, colorMode, density) {
  const rootId = html.match(/<div class="lo-root" data-lo-scope="(lo-[a-f0-9]{12})">/)?.[1];
  assert.ok(rootId, 'root scope id is present');
  const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  assert.ok(css, 'inline scoped style block is present');
  const appearance = resolveAppearance({ preset, colorMode, density });
  const result = validateScopedCss(css, { instanceId: rootId, allowedVars: appearance.cssVars });
  assert.equal(result.ok, true, result.errors.slice(0, 5).join(', '));
}

function assertNoFakeSuccess(html) {
  assert.doesNotMatch(html, /message sent|thank you for (?:your )?message|successfully submitted|submission received|>success</i);
}

test('fieldnote single-page composes all four WS15 variants deterministically without an adapter', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws15.composeWs15Site(fieldnote, { scopeKey });
  assert.equal(bundle.schema, ws15.WS15_COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws15.WS15_COMPOSITION_VERSION);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.mode, 'single-page');
  assert.equal(bundle.preset, 'fieldnote');
  assert.equal(bundle.colorMode, 'light');
  assert.equal(bundle.density, 'comfortable');
  assert.equal(bundle.ws15.contactFormState, 'unavailable');
  assert.deepEqual(bundle.ws15.variantIds, ws15.WS15_MODULE_IDS);
  assert.deepEqual(bundle.ws15.rendererIds, ws15.WS15_MODULE_IDS);
  assert.equal(bundle.renderResult.pages.length, 1);
  assert.equal(bundle.renderResult.pages[0].path, 'public/index.html');
  assert.equal(bundle.exportManifest.pageCount, 1);
  assert.equal(bundle.seo.origin, null);
  assert.equal(bundle.seo.pages[0].canonicalUrl, null);
  assert.equal(bundle.files.length, 1);
  assert.equal(bundle.localAssets.count, 0);
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult));
  assert.ok(Object.isFrozen(bundle.files));

  const renderCheck = ws15.validateWs15RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey });
  assert.equal(renderCheck.ok, true, renderCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = ws15.validateWs15ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));

  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assertScopedCss(html, 'fieldnote', 'light', 'comfortable');
  assertNoFakeSuccess(html);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Alder &amp; Rye \| Slow meals, baked in the neighborhood<\/title>/);
  assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<header class="lo-header lo-header-centered" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<main id="main" class="lo-main">/);
  assert.match(html, /<footer class="lo-footer lo-footer-minimal" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.match(html, /@media \(min-width: 720px\)/);
  assert.match(html, /@media \(min-width: 1024px\)/);
  assert.match(html, /@media \(max-width: 640px\)/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(html, /\.lo-action:focus-visible/);
  assert.match(html, /min-height: var\(--lo-density-touch-target\)/);
  assert.match(html, /scroll-snap-type: x mandatory/);
  assert.doesNotMatch(html, /@keyframes|animation\s*:|scroll-behavior\s*:\s*smooth|autoplay/i);
  assert.doesNotMatch(html, /<img\b|<picture\b|<link\b|url\s*\(/i);
  assert.doesNotMatch(html, /<script\b/i);
  assert.ok(!html.includes('style="'));
  assert.ok(!html.includes('cf-turnstile'));
  assert.ok(!html.includes('data-sitekey'));
  assert.ok(!html.includes('challenges.cloudflare.com'));

  // Carousel: all quotes visible, jump and prev/next anchors target real ids.
  const quoteIds = [...html.matchAll(/<article class="lo-card" id="(lo-[a-f0-9]{12})">/g)].map(match => match[1]);
  assert.equal(quoteIds.length, 2);
  for (const id of quoteIds) {
    assert.match(html, new RegExp('href="#' + id + '"'));
  }
  assert.match(html, /Kind words from the fixture/);
  assert.match(html, /Sample Neighbor, Fixture bakery regular/);
  assert.match(html, /Fixture Team, Sample community table/);
  assert.match(html, />Next quote<\/a>/);
  assert.match(html, />Previous quote<\/a>/);
  assert.match(html, /aria-label="Testimonial quotes"/);
  assert.doesNotMatch(html, /autoplay|fake pause|>pause<|>play</i);

  // CTA split: validated mailto destination, split columns.
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-cta lo-cta-band lo-section" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<span class="lo-eyebrow">Neighborhood pickup<\/span>/);
  assert.match(html, /Plan a fixture pickup/);
  assert.match(html, /<div class="lo-columns">/);
  assert.match(html, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Send a note<\/a>/);

  // Pricing: verbatim prices, periods, terms and features, featured text marker.
  assert.match(html, /<h3 class="lo-heading">Fixture Morning Box<\/h3>/);
  assert.match(html, /<h3 class="lo-heading">Fixture Table Box<\/h3>/);
  assert.match(html, /<p class="lo-prose">\$24<\/p>/);
  assert.match(html, /<p class="lo-prose">\$48<\/p>/);
  assert.equal((html.match(/<p class="lo-copy">per box<\/p>/g) || []).length, 2);
  assert.ok(html.includes('Fixture terms: order two days ahead; pay at pickup.'));
  assert.ok(html.includes('Fixture terms: order three days ahead; balance due at pickup.'));
  assert.match(html, /<ul class="lo-list lo-stack"><li>Seasonal loaves<\/li><li>Morning pastries<\/li><\/ul>/);
  assert.equal((html.match(/>Featured plan<\/span>/g) || []).length, 1);
  assert.match(html, />Choose the morning box<\/a>/);
  assert.match(html, />Choose the table box<\/a>/);

  // Contact split-form: visibly unavailable, no form/action/sitekey/success,
  // with only the validated mailto contact link.
  assert.match(html, /<section id="lo-[a-f0-9]{12}" class="lo-contact lo-contact-form lo-section" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /Tell us about your fixture order/);
  assert.match(html, /<p class="lo-copy" role="status">The online contact form is currently unavailable\.<\/p>/);
  assert.match(html, /<a class="lo-action" href="mailto:hello@alder-rye\.example">Email us<\/a>/);
  assert.ok(!html.includes('<form'), 'no form is rendered without an approved adapter');
  assert.ok(!html.includes('action="'), 'no form action is rendered without an approved adapter');
  assert.ok(!html.includes('<button'), 'no submit button is rendered without an approved adapter');
  assert.ok(!html.includes('Send fixture message'));
  assert.match(html, /form-action &#39;none&#39;/);

  // Determinism and scope isolation.
  const again = ws15.composeWs15Site(fieldnote, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  assert.equal(again.renderResult.digest, bundle.renderResult.digest);
  const otherScope = ws15.composeWs15Site(fieldnote, { scopeKey: 'site:other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, html);
  assert.equal(otherScope.exportManifest.specDigest, bundle.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, bundle.renderResult.digest);
  assert.ok(!JSON.stringify(bundle).includes(scopeKey), 'scopeKey must never be emitted in the bundle');
});

test('signal multi-page composes with an approved adapter and keeps unavailable pages honest', () => {
  const scopeKey = 'site:northline';
  const bundle = ws15.composeWs15Site(signal, { scopeKey, contactForm });
  assert.equal(bundle.mode, 'multi-page');
  assert.equal(bundle.preset, 'signal');
  assert.equal(bundle.colorMode, 'dark');
  assert.equal(bundle.density, 'compact');
  assert.equal(bundle.ws15.contactFormState, 'approved-adapter');
  assert.deepEqual(
    bundle.renderResult.pages.map(page => page.path),
    ['public/index.html', 'public/about/index.html', 'public/services/index.html', 'public/contact/index.html']
  );
  assert.equal(ws15.validateWs15RenderResult(bundle.renderResult, {
    spec: signal,
    scopeKey,
    contactForm
  }).ok, true);
  assert.equal(ws15.validateWs15ExportManifest(bundle.exportManifest, {
    spec: signal,
    pages: bundle.renderResult.pages,
    contactForm
  }).ok, true);

  const [index, about, services, contact] = bundle.renderResult.pages.map(page => page.html);
  for (const html of [index, about, services, contact]) {
    assertCleanHtml(html, { contactForm: html === contact ? contactForm : false });
    assertScopedCss(html, 'signal', 'dark', 'compact');
    assertNoFakeSuccess(html);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.match(html, /class="lo-header lo-header-bar"/);
    assert.match(html, /class="lo-footer lo-footer-columns"/);
    assert.match(html, /aria-current="page"/);
    assert.ok(!html.includes(scopeKey));
  }

  // Index: split CTA routes to the emitted contact page; no adapter state.
  assert.match(index, /<a class="lo-action" href="\/contact\/">Talk to the studio<\/a>/);
  assert.ok(!index.includes('<form'));
  assert.match(index, /form-action &#39;none&#39;/);
  assert.ok(!index.includes('Send fixture request'));

  // About: Signal carousel remains manual and keyboard operable.
  assert.match(about, /Fixture notes/);
  assert.match(about, /aria-label="Testimonial quotes"/);
  assert.match(about, /Studio Fixture, Sample client/);
  assert.match(about, /Sample Workshop, Fixture collaborator/);
  assert.ok(!about.includes('<form'));

  // Services: three plans, one text featured marker, validated plan actions.
  assert.match(services, /Fixture service plans/);
  assert.match(services, /<h3 class="lo-heading">Fixture Repair<\/h3>/);
  assert.match(services, /<h3 class="lo-heading">Fixture Short Run<\/h3>/);
  assert.match(services, /<h3 class="lo-heading">Fixture Studio Day<\/h3>/);
  assert.match(services, /<p class="lo-prose">\$120<\/p>/);
  assert.match(services, /<p class="lo-prose">\$480<\/p>/);
  assert.match(services, /<p class="lo-prose">\$900<\/p>/);
  assert.match(services, /<p class="lo-copy">per fixture<\/p>/);
  assert.match(services, /<p class="lo-copy">per run<\/p>/);
  assert.match(services, /<p class="lo-copy">per day<\/p>/);
  assert.ok(services.includes('Fixture terms: deposit confirms the run slot.'));
  assert.match(services, /<ul class="lo-list lo-stack"><li>Fixture setup<\/li><li>Short-run fixture build<\/li><li>Fixture finish check<\/li><\/ul>/);
  assert.equal((services.match(/>Featured plan<\/span>/g) || []).length, 1);
  assert.equal((services.match(/href="\/contact\/">Request this plan<\/a>/g) || []).length, 3);
  assert.ok(!services.includes('<form'));

  // Contact: only this page carries the approved form, CSP form-action and
  // exactly one Turnstile script; labels and required fields are visible.
  assert.match(contact, /Contact the fixture studio/);
  assert.match(contact, /<p class="lo-copy">Share the fixture scope and timeline\.<\/p>/);
  assert.match(contact, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(contact, /<label class="lo-form-field" for="lo-name">Name<\/label>/);
  assert.match(contact, /<label class="lo-form-field" for="lo-email">Email<\/label>/);
  assert.match(contact, /<label class="lo-form-field" for="lo-message">Message<\/label>/);
  assert.match(contact, /required maxlength="120"/);
  assert.match(contact, /<div class="cf-turnstile" data-sitekey="sitekey-12345678"><\/div>/);
  assert.match(contact, /<button class="lo-action" type="submit">Send fixture request<\/button>/);
  assert.equal((contact.match(/<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/g) || []).length, 1);
  assert.match(contact, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
  assert.ok(!/The online contact form is currently unavailable/.test(contact));
  assert.ok(!contact.includes('<a class="lo-action" href="mailto:'));

  // Adapter evidence cannot be dropped or substituted during verification.
  const noAdapterCheck = ws15.validateWs15RenderResult(bundle.renderResult, { spec: signal, scopeKey });
  assert.equal(noAdapterCheck.ok, false);
  assert.ok(noAdapterCheck.errors.some(error => error.code === 'contact_form_not_allowed' || error.code === 'invalid_contact_form'));
  const wrongAdapter = ws15.validateWs15RenderResult(bundle.renderResult, {
    spec: signal,
    scopeKey,
    contactForm: { workerUrl: 'https://other-form.acct.workers.dev', sitekey: 'sitekey-12345678' }
  });
  assert.equal(wrongAdapter.ok, false);
  assert.ok(wrongAdapter.errors.some(error => error.code === 'sitekey_mismatch' || error.code === 'form_action_mismatch'));

  // No adapter at all: the same signal site composes with visible
  // unavailable states on its contact page and no form/script anywhere.
  const unavailable = ws15.composeWs15Site(signal, { scopeKey });
  assert.equal(unavailable.ws15.contactFormState, 'unavailable');
  const unavailableContact = unavailable.renderResult.pages.find(page => page.path === 'public/contact/index.html').html;
  assertCleanHtml(unavailableContact);
  assert.match(unavailableContact, /The online contact form is currently unavailable\./);
  assert.ok(!unavailableContact.includes('<form'));
  assert.ok(!unavailableContact.includes('<script'));
  assert.match(unavailableContact, /form-action &#39;none&#39;/);
  assert.match(unavailableContact, /href="mailto:studio@northline\.example">Email us<\/a>/);
  assert.equal(ws15.validateWs15RenderResult(unavailable.renderResult, { spec: signal, scopeKey }).ok, true);
});

test('fieldnote with an approved adapter renders the form and CSP additions with no pre-rendered success', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws15.composeWs15Site(fieldnote, { scopeKey, contactForm });
  assert.equal(bundle.ws15.contactFormState, 'approved-adapter');
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html, { contactForm });
  assertScopedCss(html, 'fieldnote', 'light', 'comfortable');
  assertNoFakeSuccess(html);
  assert.match(html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(html, /data-sitekey="sitekey-12345678"/);
  assert.match(html, /<button class="lo-action" type="submit">Send fixture message<\/button>/);
  assert.equal((html.match(/<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/g) || []).length, 1);
  assert.match(html, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
  assert.ok(!html.includes('The online contact form is currently unavailable.'));
  assert.equal(ws15.validateWs15RenderResult(bundle.renderResult, {
    spec: fieldnote,
    scopeKey,
    contactForm
  }).ok, true);
  assert.equal(ws15.validateWs15ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages,
    contactForm
  }).ok, true);
});

test('blank contactEmail omits invented mailto, shows safe placeholder and keeps links valid', () => {
  const spec = clone(fieldnote);
  delete spec.contactEmail;
  // Keep CTA action pointing at the contact section anchor so the page still
  // demonstrates a validated fragment destination without a contact email.
  const bundle = ws15.composeWs15Site(spec, { scopeKey: 'site:no-email' });
  const html = bundle.renderResult.pages[0].html;
  assertCleanHtml(html);
  assert.ok(!html.includes('mailto:'), 'no mailto may be invented when contactEmail is blank');
  assert.match(html, /The online contact form is currently unavailable\./);
  assert.match(html, /Contact details are available on request\./);
  const contactId = html.match(/<section id="(lo-[a-f0-9]{12})" class="lo-contact lo-contact-form lo-section"/)?.[1];
  assert.ok(contactId);
  assert.match(html, new RegExp('href="#' + contactId + '">Send a note</a>'));
  assert.equal(ws15.validateWs15RenderResult(bundle.renderResult, { spec, scopeKey: 'site:no-email' }).ok, true);
});

test('canonical origin emits deterministic sitemap/robots only when explicit', () => {
  const origin = 'https://northline.example';
  const scopeKey = 'site:northline';
  const bundle = ws15.composeWs15Site(signal, { scopeKey, contactForm, origin });
  assert.equal(bundle.seo.origin, origin);
  assert.deepEqual(bundle.seo.pages.map(page => page.canonicalUrl), [
    'https://northline.example/',
    'https://northline.example/about/',
    'https://northline.example/services/',
    'https://northline.example/contact/'
  ]);
  assert.equal(bundle.files.length, 6);
  const sitemap = bundle.files.find(file => file.localPath === 'sitemap.xml');
  const robots = bundle.files.find(file => file.localPath === 'robots.txt');
  assert.ok(sitemap && robots);
  assert.equal(sitemap.path, 'public/sitemap.xml');
  assert.equal(robots.content, 'User-agent: *\nAllow: /\nSitemap: https://northline.example/sitemap.xml\n');
  assert.equal((sitemap.content.match(/<loc>/g) || []).length, 4);
  for (const file of bundle.files) assert.ok(!file.content.includes(scopeKey));
  assert.equal(ws15.validateWs15ExportManifest(bundle.exportManifest, {
    spec: signal,
    pages: bundle.renderResult.pages,
    contactForm
  }).ok, true);

  const noOrigin = ws15.composeWs15Site(signal, { scopeKey, contactForm });
  assert.equal(noOrigin.seo.origin, null);
  assert.equal(noOrigin.files.some(file => file.localPath === 'sitemap.xml'), false);
  assert.equal(noOrigin.files.some(file => file.localPath === 'robots.txt'), false);

  assert.throws(
    () => ws15.composeWs15Site(signal, { scopeKey, contactForm, origin: 'http://northline.example' }),
    error => error instanceof ws15.Ws15CompositionError &&
      error.errors.some(entry => entry.code === 'invalid_canonical_origin')
  );
});

test('invalid WS15 specs and adapters refuse composition with structured page/module/field errors', () => {
  const missingPrice = clone(fieldnote);
  delete missingPrice.modules[4].props.plans[0].price;
  assert.throws(
    () => ws15.composeWs15Site(missingPrice, { scopeKey: 'site:alder-rye' }),
    error => error instanceof ws15.Ws15CompositionError &&
      error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'price_required' && entry.moduleId === 'pricing.plan-grid')
  );

  const missingTerms = clone(fieldnote);
  delete missingTerms.modules[4].props.plans[1].terms;
  const missingTermsResult = ws15.validateWs15ForComposition(missingTerms, { scopeKey: 'site:alder-rye' });
  assert.equal(missingTermsResult.ok, false);
  assert.ok(missingTermsResult.errors.some(error => error.code === 'terms_required' && error.moduleId === 'pricing.plan-grid'));

  const unsafe = clone(fieldnote);
  unsafe.modules[4].props.plans[0].price = 'javascript:alert(1)';
  const unsafeResult = ws15.validateWs15ForComposition(unsafe, { scopeKey: 'site:alder-rye' });
  assert.equal(unsafeResult.ok, false);
  assert.ok(unsafeResult.errors.some(error => error.moduleId === 'pricing.plan-grid' && error.code === 'forbidden_scheme'));

  let callbackCalls = 0;
  const malformedAdapter = ws15.validateWs15ForComposition(signal, {
    scopeKey: 'site:northline',
    contactForm: {
      workerUrl: 'https://demo-form.acct.workers.dev',
      sitekey: 'sitekey-12345678',
      onSubmit: () => { callbackCalls += 1; }
    }
  });
  assert.equal(malformedAdapter.ok, false);
  assert.equal(callbackCalls, 0, 'adapter callback members must never be invoked');
  assert.ok(malformedAdapter.errors.some(error => error.code === 'unknown_contact_form_field'));

  const unapproved = ws15.validateWs15ForComposition(signal, {
    scopeKey: 'site:northline',
    contactForm: { workerUrl: 'https://forms.example.com', sitekey: 'sitekey-12345678' }
  });
  assert.equal(unapproved.ok, false);
  assert.ok(unapproved.errors.some(error => error.code === 'invalid_worker_url'));

  const unknown = clone(fieldnote);
  unknown.modules.splice(2, 0, { id: 'pricing.auto' });
  const unknownResult = ws15.validateWs15ForComposition(unknown, { scopeKey: 'site:alder-rye' });
  assert.equal(unknownResult.ok, false);
  assert.ok(unknownResult.errors.some(error => error.code === 'unknown_module_id' && error.moduleId === 'pricing.auto'));

  const builtin = clone(fieldnote);
  builtin.modules[1].props = { heading: 'Nope' };
  assert.throws(
    () => ws15.composeWs15Site(builtin, { scopeKey: 'site:alder-rye' }),
    error => error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'props_not_allowed_for_builtin')
  );

  const orderViolation = clone(fieldnote);
  orderViolation.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'contact.split-form', props: {} },
    { id: 'cta.split', props: {} },
    { id: 'footer.minimal' }
  ];
  const orderResult = ws15.validateWs15ForComposition(orderViolation, { scopeKey: 'site:alder-rye' });
  assert.equal(orderResult.ok, false);
  assert.ok(orderResult.errors.some(error => error.code === 'cta_order_invalid' || error.code === 'contact_must_be_last_content'));

  const legacy = { name: 'Legacy', tagline: 'Old', about: 'Old', services: 'One\nTwo', theme: 'ocean' };
  const legacyResult = ws15.validateWs15ForComposition(legacy, { scopeKey: 'site:legacy' });
  assert.equal(legacyResult.ok, false);
  assert.ok(legacyResult.errors.some(entry => entry.code === 'legacy_spec_not_composable'));

  const missingScope = ws15.validateWs15ForComposition(fieldnote, {});
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));

  const withoutScope = ws15.validateWs15ForComposition(fieldnote, { requireScope: false });
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.validation.instancePlan, null);
});

test('renderer overrides remain bounded by WS3/WS5 safety and never leak secrets or invoke callbacks', () => {
  assert.throws(
    () => ws15.composeWs15Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'pricing.plan-grid': () => ({ tag: 'section', classes: ['evil-class'], html: '<h2 class="lo-heading">X</h2>' }) }
    }),
    error => error instanceof ws15.Ws15CompositionError && error.code === 'invalid_renderer_classes'
  );
  assert.throws(
    () => ws15.composeWs15Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'pricing.plan-grid': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2><script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );
  assert.throws(
    () => ws15.composeWs15Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: {
        'contact.split-form': () => ({
          tag: 'section',
          classes: ['lo-section'],
          html: '<h2 class="lo-heading">Contact</h2><a class="lo-action" href="mailto:fake@evil.example">Email</a>'
        })
      }
    }),
    error => error.code === 'link_validation_failed' &&
      error.errors.some(entry => entry.code === 'contact_email_mismatch')
  );
  assert.throws(
    () => ws15.composeWs15Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: {
        'testimonials.carousel': () => ({
          tag: 'section',
          classes: ['lo-section'],
          html: '<h2 class="lo-heading">Quotes</h2><div class="lo-grid"><article class="lo-card"><a class="lo-action" href="#lo-aaaaaaaaaaaa">Missing</a></article></div>'
        })
      }
    }),
    error => error.code === 'link_validation_failed' &&
      error.errors.some(entry => entry.code === 'fragment_target_missing')
  );

  const token = 'ghp_' + 'b'.repeat(36);
  let thrown;
  try {
    ws15.composeWs15Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      renderers: { 'pricing.plan-grid': () => { throw new Error('failed with ' + token); } }
    });
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown);
  assert.ok(!JSON.stringify(thrown).includes(token));
  assert.ok(!JSON.stringify(thrown.errors).includes(token));

  let optionCalls = 0;
  assert.throws(
    () => ws15.composeWs15Site(fieldnote, {
      scopeKey: 'site:alder-rye',
      onCompose: () => { optionCalls += 1; }
    }),
    error => error instanceof TypeError && /Unknown composeWs15Site option/.test(error.message)
  );
  assert.equal(optionCalls, 0);
});

test('stale or substituted render/export evidence is refused without invoking mutation callbacks', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws15.composeWs15Site(fieldnote, { scopeKey });

  const tamperedRender = clone(bundle.renderResult);
  tamperedRender.pages[0].html = tamperedRender.pages[0].html.replace('Tell us about your fixture order', 'Tampered');
  const staleRender = ws15.validateWs15RenderResult(tamperedRender, { spec: fieldnote, scopeKey });
  assert.equal(staleRender.ok, false);
  assert.ok(staleRender.errors.some(error => error.code === 'approval_digest_mismatch' || error.code === 'stale_page_evidence'));

  const wrongProvenance = clone(bundle.renderResult);
  wrongProvenance.provenance.specDigest = '0'.repeat(64);
  const badProvenance = ws15.validateWs15RenderResult(wrongProvenance, { spec: fieldnote, scopeKey });
  assert.equal(badProvenance.ok, false);
  assert.ok(badProvenance.errors.some(error => error.code === 'provenance_mismatch'));

  const wrongScope = ws15.validateWs15RenderResult(bundle.renderResult, { spec: fieldnote, scopeKey: 'site:other' });
  assert.equal(wrongScope.ok, false);
  assert.ok(wrongScope.errors.some(error => error.code === 'slot_plan_mismatch'));

  const tamperedExport = clone(bundle.exportManifest);
  tamperedExport.pages[0].sha256 = '0'.repeat(64);
  const staleExport = ws15.validateWs15ExportManifest(tamperedExport, {
    spec: fieldnote,
    pages: bundle.renderResult.pages
  });
  assert.equal(staleExport.ok, false);
  assert.ok(staleExport.errors.some(error => error.code === 'stale_page_evidence'));

  const substitutedSpec = clone(fieldnote);
  substitutedSpec.name = 'Other Bakery';
  const staleSpec = ws15.validateWs15ExportManifest(bundle.exportManifest, { spec: substitutedSpec });
  assert.equal(staleSpec.ok, false);
  assert.ok(staleSpec.errors.some(error => error.code === 'export_spec_digest_mismatch'));
  assert.ok(staleSpec.errors.some(error => error.code === 'stale_provenance'));

  let callbacks = 0;
  const attempted = {
    onExport: () => { callbacks += 1; },
    onWrite: () => { callbacks += 1; }
  };
  assert.equal(ws15.validateWs15ExportManifest(bundle.exportManifest, {
    spec: fieldnote,
    pages: bundle.renderResult.pages,
    ...attempted
  }).ok, true);
  assert.equal(callbacks, 0, 'validation must ignore unknown callback options and never invoke them');
  assert.equal(ws15.validateWs15RenderResult(bundle.renderResult, {
    spec: fieldnote,
    scopeKey,
    ...attempted
  }).ok, true);
  assert.equal(callbacks, 0);
});

test('export verification binds the approved adapter to the exported pages (F-001)', () => {
  const bundle = ws15.composeWs15Site(signal, { scopeKey: 'site:northline', contactForm });
  const pages = bundle.renderResult.pages;
  const codes = (options, manifest = bundle.exportManifest) => {
    const result = ws15.validateWs15ExportManifest(manifest, options);
    assert.equal(result.ok, result.errors.length === 0);
    return result.errors.map(error => error.code);
  };
  const otherWorker = { ...contactForm, workerUrl: 'https://other.acct.workers.dev' };
  const otherSitekey = { ...contactForm, sitekey: 'sitekey-87654321' };

  // The same form-bearing export passes only with its original adapter,
  // whether or not the caller also supplies the spec.
  for (const base of [{ spec: signal, pages }, { pages }]) {
    assert.deepEqual(codes({ ...base, contactForm }), []);
    assert.ok(codes(base).includes('contact_form_not_allowed'), 'omitted adapter');
    const worker = codes({ ...base, contactForm: otherWorker });
    assert.ok(worker.includes('form_action_mismatch'), 'substituted workerUrl');
    assert.ok(worker.includes('csp_form_action_invalid'), 'substituted workerUrl CSP');
    assert.ok(codes({ ...base, contactForm: otherSitekey }).includes('sitekey_mismatch'), 'substituted sitekey');
    assert.ok(codes({ ...base, contactForm: { ...contactForm, workerUrl: 'https://forms.example.com' } })
      .includes('invalid_worker_url'), 'unapproved adapter');
  }

  // An export composed without the adapter is not evidence for one.
  const unavailable = ws15.composeWs15Site(signal, { scopeKey: 'site:northline' });
  const unavailableOptions = { spec: signal, pages: unavailable.renderResult.pages };
  assert.deepEqual(codes(unavailableOptions, unavailable.exportManifest), []);
  assert.ok(codes({ ...unavailableOptions, contactForm }, unavailable.exportManifest).includes('invalid_contact_form'));

  // The built-in form variant is bound the same way and refuses, not throws.
  const builtinSpec = clone(signal);
  builtinSpec.modules = builtinSpec.modules.map(entry =>
    entry.id === 'contact.split-form' ? { id: 'contact.form', page: 'contact' } : entry);
  const builtin = ws15.composeWs15Site(builtinSpec, { scopeKey: 'site:northline', contactForm });
  const builtinOptions = { spec: builtinSpec, pages: builtin.renderResult.pages };
  assert.deepEqual(codes({ ...builtinOptions, contactForm }, builtin.exportManifest), []);
  assert.notDeepEqual(codes(builtinOptions, builtin.exportManifest), []);
  assert.ok(codes({ ...builtinOptions, contactForm: otherWorker }, builtin.exportManifest).includes('form_action_mismatch'));

  // Self-consistent digests cannot hide a page edited after composition.
  const { validation } = ws15.validateWs15ForComposition(signal, { scopeKey: 'site:northline', contactForm });
  const rebuilt = edit => {
    const edited = edit(clone(pages));
    return codes(
      { spec: signal, pages: edited, contactForm },
      ws15.buildWs15ExportManifest({ spec: signal, validation, pages: edited })
    );
  };
  const editContact = (from, to) => rebuilt(list => list.map(page => {
    if (page.path !== 'public/contact/index.html') return page;
    assert.ok(page.html.includes(from));
    return { ...page, html: page.html.replace(from, to) };
  }));
  assert.deepEqual(rebuilt(list => list), []);
  assert.ok(editContact('action="https://demo-form.', 'action="https://other.').includes('form_action_mismatch'));
  assert.ok(editContact('connect-src ', 'connect-src ' + contactForm.workerUrl + ' ').includes('export_csp_mismatch'));
  assert.ok(rebuilt(list => list.filter(page => page.path !== 'public/contact/index.html'))
    .includes('route_count_mismatch'));
  // The form page's markup is refused on a route with no contact slot.
  assert.ok(rebuilt(list => list.map(page =>
    page.path === 'public/index.html' ? { ...page, html: list[3].html } : page
  )).includes('contact_form_not_allowed'));
});

test('composition never uses the network or emits a scopeKey', () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => {
    fetchCalls += 1;
    throw new Error('network must not be used');
  };
  try {
    const scopeKey = 'site:alpha-scope-marker';
    const bundle = ws15.composeWs15Site(signal, {
      scopeKey,
      contactForm,
      origin: 'https://northline.example'
    });
    assert.equal(fetchCalls, 0);
    const serialized = JSON.stringify(bundle);
    assert.ok(!serialized.includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.seo).includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.localAssets).includes(scopeKey));
    assert.ok(!JSON.stringify(bundle.exportManifest).includes(scopeKey));
    for (const file of bundle.files) {
      assert.ok(!file.content.includes(scopeKey), file.path + ' must not contain scopeKey');
    }
    const again = ws15.composeWs15Site(signal, { scopeKey, contactForm, origin: 'https://northline.example' });
    assert.equal(JSON.stringify(again), serialized);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
