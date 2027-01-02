// WS6 composition tests: deterministic static target, page shell, required and
// optional module dependencies, contact form boundary, renderer overrides,
// refusals and callback isolation (hub #313, work thread #332).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws6 from '../../src/ws6-implement/index.mjs';
import * as ws5 from '../../src/ws5-implement/index.mjs';
import {
  ALLOWED_CLASSES,
  buildExportManifest,
  validateExportManifest,
  validateRenderedHtml,
  validateRenderResult
} from '../../../../src/ws3-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/ws2-define', name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const fieldnote = fixture('site-spec-v2.fieldnote.json');
const signal = fixture('site-spec-v2.signal.json');
const legacy = fixture('site-spec-legacy.json');

const FORM = Object.freeze({
  workerUrl: 'https://demo-form.acct.workers.dev',
  sitekey: 'sitekey-12345678'
});

function assertValidRender(bundle, spec, scopeKey, contactForm) {
  const check = validateRenderResult(bundle.renderResult, { spec, scopeKey, contactForm });
  assert.equal(check.ok, true, check.errors.map(error => error.code + '@' + error.path).join(', '));
  const exportCheck = validateExportManifest(bundle.exportManifest, {
    spec,
    pages: bundle.renderResult.pages
  });
  assert.equal(exportCheck.ok, true, exportCheck.errors.map(error => error.code + '@' + error.path).join(', '));
  for (const page of bundle.renderResult.pages) {
    const htmlCheck = validateRenderedHtml(page.html, {
      contactForm: page.html.includes('<form') ? contactForm : false
    });
    assert.equal(htmlCheck.ok, true, page.path + ': ' + htmlCheck.errors.map(error => error.code).join(', '));
    for (const match of page.html.matchAll(/\bclass="([^"]*)"/g)) {
      if (contactForm && match[1] === 'cf-turnstile') {
        assert.ok(page.html.includes(`<div class="cf-turnstile" data-sitekey="${contactForm.sitekey}"></div>`));
        continue;
      }
      for (const token of match[1].split(/\s+/).filter(Boolean)) {
        assert.ok(ALLOWED_CLASSES.includes(token), 'class must be allowlisted: ' + token);
      }
    }
  }
}

test('fieldnote single-page composes deterministically and passes WS3 render/export contracts', () => {
  const scopeKey = 'site:alder-rye';
  const bundle = ws6.composeSite(fieldnote, { scopeKey });
  assert.equal(bundle.schema, ws6.COMPOSITION_SCHEMA);
  assert.equal(bundle.version, ws6.COMPOSITION_VERSION);
  assert.equal(bundle.ok, true);
  assert.equal(bundle.mode, 'single-page');
  assert.equal(bundle.preset, 'fieldnote');
  assert.equal(bundle.renderResult.pages.length, 1);
  assert.equal(bundle.renderResult.pages[0].path, 'public/index.html');
  assert.equal(bundle.exportManifest.pageCount, 1);
  assert.equal(bundle.seo.origin, null);
  assert.equal(bundle.seo.pages[0].canonicalUrl, null);
  assert.equal(bundle.files.length, 2);
  assertValidRender(bundle, fieldnote, scopeKey);
  assert.ok(Object.isFrozen(bundle));
  assert.ok(Object.isFrozen(bundle.renderResult));
  assert.ok(Object.isFrozen(bundle.files));

  const html = bundle.renderResult.pages[0].html;
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Alder &amp; Rye \| Slow meals, baked in the neighborhood<\/title>/);
  assert.match(html, /<meta name="description" content="Alder &amp; Rye is a fictional neighborhood bakery/);
  assert.match(html, /<div class="lo-root" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<a class="lo-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<header class="lo-header lo-header-centered" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<main id="main" class="lo-main">/);
  assert.match(html, /<footer class="lo-footer lo-footer-minimal" data-lo-scope="lo-[a-f0-9]{12}">/);
  assert.match(html, /<h1 class="lo-heading">Slow meals, baked in the neighborhood<\/h1>/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.equal((html.match(/<main\b/g) || []).length, 1);
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.match(html, /id="lo-[a-f0-9]{12}"/);
  assert.match(bundle.renderResult.stylesheet.content, /@media \(min-width: 720px\)/);
  assert.match(bundle.renderResult.stylesheet.content, /@media \(min-width: 1024px\)/);
  assert.match(bundle.renderResult.stylesheet.content, /@media \(max-width: 640px\)/);
  assert.match(bundle.renderResult.stylesheet.content, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(html, /href="mailto:hello@alder-rye\.example"/);
  assert.doesNotMatch(html.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/, ''), /<img\b|<picture\b|<link\b|url\s*\(/i);
  assert.doesNotMatch(html, /src="http/i);

  const again = ws6.composeSite(fieldnote, { scopeKey });
  assert.equal(JSON.stringify(again), JSON.stringify(bundle));
  assert.equal(again.renderResult.digest, bundle.renderResult.digest);

  const otherScope = ws6.composeSite(fieldnote, { scopeKey: 'site:other-scope' });
  assert.notEqual(otherScope.renderResult.pages[0].html, html);
  assert.equal(otherScope.exportManifest.specDigest, bundle.exportManifest.specDigest);
  assert.notEqual(otherScope.renderResult.digest, bundle.renderResult.digest);

  const serialized = JSON.stringify(bundle);
  assert.ok(!serialized.includes(scopeKey), 'scopeKey must never be emitted in the bundle');
});

test('signal multi-page composes four pages with shell heading, navigation and valid links', () => {
  const scopeKey = 'site:northline';
  const bundle = ws6.composeSite(signal, { scopeKey });
  assert.equal(bundle.mode, 'multi-page');
  assert.deepEqual(
    bundle.renderResult.pages.map(page => page.path),
    ['public/index.html', 'public/about/index.html', 'public/services/index.html', 'public/contact/index.html']
  );
  assertValidRender(bundle, signal, scopeKey);
  const [index, about, services, contact] = bundle.renderResult.pages.map(page => page.html);

  for (const html of [index, about, services, contact]) {
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.match(html, /class="lo-header lo-header-bar"/);
    assert.match(html, /class="lo-footer lo-footer-columns"/);
    assert.match(html, /data-lo-scope="lo-[a-f0-9]{12}"/);
  }
  assert.match(index, /<h1 class="lo-heading">Fabrication and repair for small studios<\/h1>/);
  assert.match(index, /class="lo-hero lo-hero-split lo-section"/);
  assert.match(index, /class="lo-services lo-services-grid lo-section"/);
  assert.match(about, /<h1 class="lo-heading">About<\/h1>/);
  assert.match(about, /class="lo-about lo-about-split lo-section"/);
  assert.match(services, /<h1 class="lo-heading">Services<\/h1>/);
  assert.match(contact, /<h1 class="lo-heading">Contact<\/h1>/);
  assert.match(about, /<a href="\/about\/" aria-current="page">About<\/a>/);
  assert.match(about, /href="\/contact\/"/);
  assert.ok(!about.includes('href="/contact/" aria-current'), 'only the current page is marked');
  assert.ok(!contact.includes('<form'), 'contact.direct is not a form');

  const bundleHtml = bundle.renderResult.pages.map(page => page.html).join('');
  assert.equal(/<div class="lo-panel" role="region"/.test(bundleHtml), false, 'no-picture sections render no media panel');
  assert.ok(!bundleHtml.includes(scopeKey));
});

test('required and optional module dependencies are planned and optional dependencies degrade safely', () => {
  const validation = ws5.validateSiteSpec(fieldnote, { scopeKey: 'site:alder-rye' });
  assert.equal(validation.ok, true);
  const plan = ws6.buildModuleDependencyPlan(validation, { registry: ws5.DEFAULT_MODULE_REGISTRY });
  assert.equal(plan.schema, ws6.DEPENDENCY_PLAN_SCHEMA);
  assert.equal(plan.summary.moduleCount, 6);
  assert.equal(plan.summary.missingCount, 0);
  assert.equal(plan.summary.modulesSatisfied, 6);
  assert.ok(plan.summary.optionalDependencyCount > 0);
  const services = plan.modules.find(entry => entry.id === 'services.stack');
  assert.deepEqual(services.required.contentFields.map(item => item.field), ['services']);
  assert.equal(services.required.contentFields[0].satisfied, true);
  const contact = plan.modules.find(entry => entry.id === 'contact.direct');
  assert.equal(contact.optional.find(item => item.field === 'contactEmail').satisfied, true);
  const header = plan.modules.find(entry => entry.id === 'header.centered');
  assert.deepEqual(header.optional, []);
  assert.deepEqual(header.required.specFields.map(item => item.field), ['name']);

  // contactEmail omitted: contact.direct uses a safe placeholder and CTA/footer fall back to the contact anchor.
  const optionalSpec = clone(fieldnote);
  delete optionalSpec.contactEmail;
  optionalSpec.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'services.stack' },
    { id: 'cta.inline' },
    { id: 'contact.direct' },
    { id: 'footer.minimal' }
  ];
  const optionalBundle = ws6.composeSite(optionalSpec, { scopeKey: 'site:optional-deps' });
  assertValidRender(optionalBundle, optionalSpec, 'site:optional-deps');
  const html = optionalBundle.renderResult.pages[0].html;
  assert.ok(html.includes('Contact details are available on request.'));
  assert.ok(!html.includes('mailto:'));
  const contactAnchor = html.match(/<section id="(lo-[a-f0-9]{12})" class="lo-contact lo-contact-direct/);
  assert.ok(contactAnchor, 'contact section carries its deterministic anchor id');
  assert.ok(html.includes('href="#' + contactAnchor[1] + '"'), 'CTA/footer use the existing contact anchor');
  const optionalPlan = ws6.buildModuleDependencyPlan(
    ws5.validateSiteSpec(optionalSpec, { scopeKey: 'site:optional-deps' }),
    { registry: ws5.DEFAULT_MODULE_REGISTRY }
  );
  assert.ok(optionalPlan.summary.fallbackCount >= 1);
  assert.equal(optionalPlan.missing.length, 0);
  const planContact = optionalPlan.modules.find(entry => entry.id === 'contact.direct');
  assert.equal(planContact.optional.find(item => item.field === 'contactEmail').fallbackUsed, true);

  // Without a contact module or email, optional actions are omitted rather than inventing destinations.
  const noContactSpec = clone(fieldnote);
  delete noContactSpec.contactEmail;
  noContactSpec.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'services.stack' },
    { id: 'cta.inline' },
    { id: 'footer.minimal' }
  ];
  const noContact = ws6.composeSite(noContactSpec, { scopeKey: 'site:no-contact' });
  assertValidRender(noContact, noContactSpec, 'site:no-contact');
  const noContactHtml = noContact.renderResult.pages[0].html;
  assert.ok(!noContactHtml.includes('mailto:'));
  assert.ok(!/href="#lo-/.test(noContactHtml));
  assert.equal((noContactHtml.match(/class="lo-action"/g) || []).length, 0);

  // Explicitly blank optional tagline/about use name fallback and omit empty prose.
  const blankSpec = clone(fieldnote);
  blankSpec.tagline = '';
  blankSpec.about = '';
  const blankBundle = ws6.composeSite(blankSpec, { scopeKey: 'site:blank-optional' });
  assertValidRender(blankBundle, blankSpec, 'site:blank-optional');
  const blankHtml = blankBundle.renderResult.pages[0].html;
  assert.ok(blankHtml.includes('<h1 class="lo-heading">Alder &amp; Rye</h1>'));
  assert.match(blankHtml, /<meta name="description" content="Alder &amp; Rye">/);
});

test('required dependency failures and invalid inputs refuse composition with structured errors', () => {
  const missingServices = clone(fieldnote);
  missingServices.services = [];
  const validation = ws6.validateForComposition(missingServices, { scopeKey: 'site:alder-rye' });
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some(error => error.code === 'services_required_for_module'));
  assert.ok(validation.errors.some(error => error.moduleId === 'services.stack'));
  assert.throws(
    () => ws6.composeSite(missingServices, { scopeKey: 'site:alder-rye' }),
    error => error instanceof ws6.SiteCompositionError && error.code === 'invalid_site_composition' &&
      error.errors.some(entry => entry.code === 'services_required_for_module')
  );

  const unsupported = ws6.validateForComposition({ ...clone(fieldnote), version: 3 }, { scopeKey: 'site:alder-rye' });
  assert.equal(unsupported.ok, false);
  assert.ok(unsupported.errors.some(error => error.code === 'unsupported_site_spec_version'));

  const legacyResult = ws6.validateForComposition(legacy, { scopeKey: 'site:legacy' });
  assert.equal(legacyResult.ok, false);
  assert.ok(legacyResult.errors.some(error => error.code === 'legacy_spec_not_composable'));

  const missingScope = ws6.validateForComposition(fieldnote, {});
  assert.equal(missingScope.ok, false);
  assert.ok(missingScope.errors.some(error => error.code === 'scope_key_required'));
  assert.throws(() => ws6.composeSite(fieldnote, {}), error => error.code === 'invalid_site_composition');

  const invalidOrigin = ws6.validateForComposition(fieldnote, { scopeKey: 'site:alder-rye', origin: 'http://alder-rye.example' });
  assert.equal(invalidOrigin.ok, false);
  assert.ok(invalidOrigin.errors.some(error => error.code === 'invalid_canonical_origin'));

  const withoutScope = ws6.validateForComposition(fieldnote, { requireScope: false });
  assert.equal(withoutScope.ok, true);
  assert.equal(withoutScope.validation.instancePlan, null);

  assert.throws(
    () => ws6.validateForComposition(fieldnote, { scopeKey: 'site:alder-rye', nope: true }),
    /Unknown validateForComposition option/
  );
  assert.throws(
    () => ws6.composeSite(fieldnote, { scopeKey: 'site:alder-rye', onCompose: () => {} }),
    /Unknown composeSite option/
  );
});

test('contact.form only composes with a validated attachment and never fabricates contact data', () => {
  const formSpec = clone(fieldnote);
  formSpec.modules = formSpec.modules.map(entry =>
    entry.id === 'contact.direct' ? { id: 'contact.form' } : entry
  );
  const scopeKey = 'site:alder-form';
  const bundle = ws6.composeSite(formSpec, { scopeKey, contactForm: FORM });
  assertValidRender(bundle, formSpec, scopeKey, FORM);
  const html = bundle.renderResult.pages[0].html;
  assert.match(html, /<form class="lo-form" action="https:\/\/demo-form\.acct\.workers\.dev\/submit" method="post">/);
  assert.match(html, /data-sitekey="sitekey-12345678"/);
  assert.match(html, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
  assert.match(html, /form-action https:\/\/demo-form\.acct\.workers\.dev/);
  assert.match(html, /script-src https:\/\/static\.cloudflareinsights\.com https:\/\/challenges\.cloudflare\.com/);

  const missing = ws6.validateForComposition(formSpec, { scopeKey });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some(error => error.code === 'contact_form_required' || error.code === 'invalid_contact_form'));
  assert.throws(() => ws6.composeSite(formSpec, { scopeKey }), error => error.code === 'invalid_site_composition');

  let callbackCalls = 0;
  for (const badForm of [
    { workerUrl: 'https://evil.example', sitekey: 'sitekey-12345678' },
    { workerUrl: 'http://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' },
    { workerUrl: 'https://demo-form.acct.workers.dev', sitekey: 'bad key' },
    {
      workerUrl: 'https://demo-form.acct.workers.dev',
      sitekey: 'sitekey-12345678',
      onSubmit: () => { callbackCalls += 1; }
    }
  ]) {
    const refused = ws6.validateForComposition(formSpec, { scopeKey, contactForm: badForm });
    assert.equal(refused.ok, false);
    assert.ok(refused.errors.some(error => error.path.startsWith('spec.contactForm') || error.path.startsWith('contactForm')), JSON.stringify(refused.errors.map(error => error.path)));
  }
  assert.equal(callbackCalls, 0, 'contact form callback fields must never be invoked');

  // A multipage site with contact.form only adds Turnstile/CSP script to the page carrying the form.
  const multipageForm = clone(signal);
  multipageForm.modules = multipageForm.modules.map(entry =>
    entry.id === 'contact.direct' && entry.page === 'contact' ? { ...entry, id: 'contact.form' } : entry
  );
  const multi = ws6.composeSite(multipageForm, { scopeKey: 'site:northline-form', contactForm: FORM });
  assertValidRender(multi, multipageForm, 'site:northline-form', FORM);
  const pagesByPath = Object.fromEntries(multi.renderResult.pages.map(page => [page.path, page.html]));
  assert.ok(pagesByPath['public/contact/index.html'].includes('<form'));
  assert.ok(pagesByPath['public/contact/index.html'].includes('challenges.cloudflare.com/turnstile'));
  assert.ok(!pagesByPath['public/index.html'].includes('<form'));
  assert.ok(!pagesByPath['public/index.html'].includes('challenges.cloudflare.com/turnstile'));
});

test('extra registry modules need both renderer and render contract; override renderers are bounded and callbacks isolated', () => {
  const descriptor = ws5.defineModuleDescriptor({
    id: 'faq.accordion',
    family: 'faq',
    variant: 'accordion',
    kind: 'content',
    label: 'FAQ',
    fields: {
      heading: ws5.textField({ required: true, maxChars: 60, source: 'spec.name' })
    },
    bindings: ['heading'],
    presetSupport: ['fieldnote', 'signal'],
    defaultPage: 'index'
  });
  const registry = ws5.extendModuleRegistry(ws5.DEFAULT_MODULE_REGISTRY, [descriptor]);
  const customSpec = clone(fieldnote);
  customSpec.modules.splice(4, 0, { id: 'faq.accordion' });

  const noRenderer = ws6.validateForComposition(customSpec, { scopeKey: 'site:custom', registry });
  assert.equal(noRenderer.ok, false);
  assert.ok(noRenderer.errors.some(error => error.code === 'module_not_in_render_contract' && error.moduleId === 'faq.accordion'));
  const withRenderer = ws6.validateForComposition(customSpec, {
    scopeKey: 'site:custom',
    registry,
    renderers: { 'faq.accordion': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">FAQ</h2>' }) }
  });
  assert.equal(withRenderer.ok, false);
  assert.ok(withRenderer.errors.some(error => error.code === 'module_not_in_render_contract'));

  // Override a frozen built-in renderer explicitly; output still passes all WS3 safety/render checks.
  let calls = 0;
  const bundle = ws6.composeSite(fieldnote, {
    scopeKey: 'site:custom-override',
    renderers: {
      'about.prose': context => {
        calls += 1;
        assert.equal(context.moduleId, 'about.prose');
        assert.equal(context.props.name, 'Alder & Rye');
        assert.equal(typeof context.escapeHtml, 'function');
        return {
          tag: 'section',
          classes: ['lo-about', 'lo-about-prose', 'lo-section'],
          html: '<h2 class="lo-heading">About ' + context.escapeHtml(context.props.name) + '</h2>' +
            '<p class="lo-prose">' + context.escapeHtml(context.props.about) + '</p>'
        };
      }
    }
  });
  assert.equal(calls, 1);
  assertValidRender(bundle, fieldnote, 'site:custom-override');
  assert.ok(bundle.renderResult.pages[0].html.includes('About Alder &amp; Rye'));

  assert.throws(
    () => ws6.composeSite(fieldnote, {
      scopeKey: 'site:custom-override',
      renderers: { 'about.prose': () => ({ tag: 'section', classes: ['evil-class'], html: '<h2 class="lo-heading">X</h2>' }) }
    }),
    error => error.code === 'invalid_renderer_classes'
  );

  assert.throws(
    () => ws6.composeSite(fieldnote, {
      scopeKey: 'site:custom-override',
      renderers: { 'about.prose': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">FAQ</h2><script>alert(1)</script>' }) }
    }),
    error => error.code === 'render_contract_failed'
  );

  assert.throws(
    () => ws6.composeSite(fieldnote, {
      scopeKey: 'site:custom-override',
      renderers: { 'about.prose': () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">FAQ</h2><a class="lo-action" href="mailto:fake@evil.example">Email</a>' }) }
    }),
    error => error.code === 'link_validation_failed' &&
      error.errors.some(entry => entry.code === 'contact_email_mismatch')
  );

  // A renderer throwing a secret-like message must not leak it into errors.
  const token = 'ghp_' + 'a'.repeat(36);
  let thrown;
  try {
    ws6.composeSite(fieldnote, {
      scopeKey: 'site:custom-override',
      renderers: { 'about.prose': () => { throw new Error('failed with ' + token); } }
    });
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown);
  assert.ok(!JSON.stringify(thrown).includes(token));
  assert.ok(!JSON.stringify(thrown.errors).includes(token));

  // Unknown options with callback fields are refused before invocation.
  let optionCalls = 0;
  assert.throws(
    () => ws6.composeSite(fieldnote, { scopeKey: 'site:alder-rye', onWrite: () => { optionCalls += 1; } }),
    TypeError
  );
  assert.equal(optionCalls, 0);

  // Substituted export evidence is refused by WS3 validation.
  const exportManifest = buildExportManifest({ spec: fieldnote, pages: bundle.renderResult.pages });
  const tampered = clone(exportManifest);
  tampered.pages[0].sha256 = '0'.repeat(64);
  const stale = validateExportManifest(tampered, { spec: fieldnote, pages: bundle.renderResult.pages });
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(error => error.code === 'stale_page_evidence'));
});
