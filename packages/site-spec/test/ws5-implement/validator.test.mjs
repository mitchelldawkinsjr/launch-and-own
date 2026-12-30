// WS5 validator tests: valid fixtures, legacy/version dispatch, descriptive
// page/module/field errors, typed props, shell/page/ordering rules, registered
// modules only and pure/frozen deterministic output (hub #313, #331).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws5 from '../../src/ws5-implement/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixture = name => JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/ws2-define', name), 'utf8'));
const FIELDS = fixture('site-spec-v2.fieldnote.json');
const SIGNAL = fixture('site-spec-v2.signal.json');
const LEGACY = fixture('site-spec-legacy.json');

const clone = value => JSON.parse(JSON.stringify(value));
const errorCodes = result => result.errors.map(error => error.code);

function findError(result, code, predicate = () => true) {
  return result.errors.find(error => error.code === code && predicate(error));
}

test('valid fieldnote and signal v2 fixtures validate with typed props, pages and instances', () => {
  const fieldnote = ws5.validateSiteSpec(FIELDS, { scopeKey: 'site:alder-rye' });
  assert.equal(fieldnote.ok, true, ws5.formatValidationErrors(fieldnote.errors));
  assert.equal(fieldnote.schema, ws5.SITE_SPEC_VALIDATION_SCHEMA);
  assert.equal(fieldnote.version, ws5.SITE_SPEC_VALIDATION_VERSION);
  assert.equal(fieldnote.specVersion, 2);
  assert.equal(fieldnote.mode, 'typed-validated');
  assert.equal(fieldnote.compatible, true);
  assert.equal(fieldnote.legacy, false);
  assert.equal(fieldnote.errors.length, 0);
  assert.equal(fieldnote.modules.length, 6);
  assert.equal(fieldnote.pages.length, 1);
  assert.equal(fieldnote.pages[0].page, 'index');
  assert.equal(fieldnote.routePlan.layout, 'single-page');
  assert.equal(fieldnote.instancePlan.pages.length, 1);
  assert.equal(fieldnote.instancePlan.instances.length, 7);
  assert.equal(fieldnote.normalized.name, 'Alder & Rye');
  assert.equal(fieldnote.normalized.layout, 'single-page');
  assert.deepEqual(fieldnote.modules.map(entry => entry.id), [
    'header.centered',
    'hero.editorial',
    'services.stack',
    'about.prose',
    'contact.direct',
    'footer.minimal'
  ]);
  assert.deepEqual(fieldnote.modules[2].props.services, [
    'Morning pastries',
    'Seasonal loaves',
    'Catering boxes'
  ]);
  assert.equal(fieldnote.modules[2].registered, true);
  assert.ok(Object.isFrozen(fieldnote));
  assert.ok(Object.isFrozen(fieldnote.errors));
  assert.ok(Object.isFrozen(fieldnote.modules));

  const signal = ws5.validateSiteSpec(SIGNAL, { scopeKey: 'site:northline' });
  assert.equal(signal.ok, true, ws5.formatValidationErrors(signal.errors));
  assert.equal(signal.pages.length, 4);
  assert.deepEqual(signal.pages.map(page => page.page), ['index', 'about', 'services', 'contact']);
  assert.equal(signal.instancePlan.pages.length, 4);
  assert.equal(signal.instancePlan.header.moduleId, 'header.bar');
  assert.equal(signal.instancePlan.footer.moduleId, 'footer.columns');
  assert.equal(signal.instancePlan.instances.length, 8);
  const ids = signal.instancePlan.instances.map(instance => instance.instanceId);
  assert.equal(new Set(ids).size, ids.length, 'instance IDs must be unique');
});

test('legacy v1 dispatch stays unchanged and unsupported versions are refused safely', () => {
  const legacy = ws5.validateSiteSpec(LEGACY);
  assert.equal(legacy.ok, true);
  assert.equal(legacy.specVersion, 1);
  assert.equal(legacy.mode, 'legacy-passthrough');
  assert.equal(legacy.compatible, true);
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.renderer, 'site/render-site.mjs');
  assert.equal(legacy.normalized, null);
  assert.deepEqual(legacy.modules, []);
  assert.deepEqual(legacy.pages, []);

  const explicit = ws5.validateSiteSpec({ ...LEGACY, version: 1 });
  assert.equal(explicit.ok, true);
  assert.equal(explicit.mode, 'legacy-passthrough');
  assert.equal(explicit.specVersion, 1);

  for (const version of [0, 3, '2', null]) {
    const result = ws5.validateSiteSpec({ ...FIELDS, version });
    assert.equal(result.ok, false);
    assert.equal(result.mode, 'unsupported');
    assert.equal(result.compatible, false);
    assert.equal(result.specVersion, null);
    const error = findError(result, 'unsupported_site_spec_version');
    assert.ok(error, 'version ' + JSON.stringify(version));
    assert.equal(error.field, 'version');
    assert.equal(error.path, 'spec.version');
    assert.match(error.message, /Supported versions are 1/);
  }
  const secretVersion = ws5.validateSiteSpec({ ...FIELDS, version: 'ghp_aaaaaaaaaaaaaaaaaaaaaaaa' });
  assert.equal(secretVersion.ok, false);
  assert.equal(secretVersion.errors[0].code, 'unsupported_site_spec_version');
  assert.ok(!secretVersion.errors[0].message.includes('ghp_'), 'secret-like version must not be echoed');

  assert.equal(ws5.classifyRequestedVersion(FIELDS).mode, 'typed-validated');
  assert.equal(ws5.classifyRequestedVersion({ name: 'Legacy' }).version, 1);
  assert.equal(ws5.classifyRequestedVersion({ version: 9 }).ok, false);
  assert.equal(ws5.classifyRequestedVersion(null).errors[0].code, 'invalid_site_spec');
});

test('version compatibility metadata checks every supported version dimension', () => {
  assert.equal(ws5.VERSION_COMPATIBILITY_SCHEMA, 'launch-and-own/version-compatibility');
  assert.equal(ws5.VERSION_COMPATIBILITY.schema, ws5.VERSION_COMPATIBILITY_SCHEMA);
  assert.deepEqual(ws5.VERSION_COMPATIBILITY.specVersions.map(entry => entry.version), [1, 2]);
  assert.equal(ws5.checkVersionCompatibility().ok, true);
  assert.equal(ws5.checkVersionCompatibility({ specVersion: 2, moduleVersion: 1, schemaVersion: 1 }).compatible, true);
  const cases = [
    [{ specVersion: 3 }, 'spec_version_unsupported', 'specVersion'],
    [{ specVersion: '2' }, 'spec_version_unsupported', 'specVersion'],
    [{ contractVersion: 2 }, 'contract_version_unsupported', 'contractVersion'],
    [{ schemaVersion: 2 }, 'schema_version_unsupported', 'schemaVersion'],
    [{ registryVersion: 2 }, 'registry_version_unsupported', 'registryVersion'],
    [{ validatorVersion: 2 }, 'validator_version_unsupported', 'validatorVersion'],
    [{ moduleVersion: 2 }, 'module_version_unsupported', 'moduleVersion'],
    [{ nope: 1 }, 'unknown_compatibility_field', 'nope']
  ];
  for (const [input, code, field] of cases) {
    const result = ws5.checkVersionCompatibility(input);
    assert.equal(result.ok, false, code);
    assert.equal(result.compatible, false);
    const error = result.errors.find(entry => entry.code === code);
    assert.ok(error, code);
    assert.equal(error.field, field);
  }
  assert.throws(() => ws5.checkVersionCompatibility('nope'), TypeError);
});

test('spec-level shape errors carry field paths and descriptive messages', () => {
  const bad = {
    version: 2,
    name: '',
    tagline: 'x'.repeat(141),
    about: 7,
    services: 'not an array',
    contactEmail: 'not-an-email',
    preset: 'neon',
    colorMode: 'sepia',
    density: 'cozy',
    layout: 'tri-page',
    unknownKey: true,
    assets: [],
    modules: []
  };
  const result = ws5.validateSiteSpec(bad);
  assert.equal(result.ok, false);
  const expectations = [
    ['name_required', 'name', null],
    ['tagline_too_long', 'tagline', null],
    ['about_invalid_type', 'about', null],
    ['services_invalid_type', 'services', null],
    ['contact_email_invalid', 'contactEmail', null],
    ['unknown_preset', 'preset', null],
    ['unsupported_color_mode', 'colorMode', null],
    ['unsupported_density', 'density', null],
    ['unsupported_layout', 'layout', null],
    ['unknown_field', 'unknownKey', null],
    ['assets_not_supported', 'assets', null],
    ['modules_required', 'modules', null]
  ];
  for (const [code, field, page] of expectations) {
    const error = findError(result, code, entry => entry.field === field);
    assert.ok(error, 'expected ' + code + ' at ' + field);
    assert.equal(error.page, page);
    assert.equal(error.moduleIndex, null);
    assert.equal(error.moduleId, null);
    assert.equal(error.path, field === 'modules' ? 'spec.modules' : 'spec.' + field);
    assert.ok(error.message.length > 0);
  }
});

test('module errors name page, module index, module id and field path', () => {
  const spec = clone(FIELDS);
  spec.services = [];
  spec.contactEmail = 'bad@';
  spec.modules[2] = { id: 'services.stack' };
  spec.modules.splice(3, 0, { id: 'header.bar' });
  spec.modules.push({ id: 'unknown.widget' });
  const result = ws5.validateSiteSpec(spec);
  assert.equal(result.ok, false);

  const servicesError = findError(result, 'services_required_for_module');
  assert.ok(servicesError);
  assert.equal(servicesError.page, 'index');
  assert.equal(servicesError.moduleIndex, 2);
  assert.equal(servicesError.moduleId, 'services.stack');
  assert.equal(servicesError.field, 'services');
  assert.equal(servicesError.path, 'spec.services');

  const longServiceSpec = clone(FIELDS);
  longServiceSpec.services = ['x'.repeat(90)];
  const longService = ws5.validateSiteSpec(longServiceSpec);
  const propError = findError(longService, 'service_too_long', entry => entry.moduleId === 'services.stack');
  assert.ok(propError);
  assert.equal(propError.page, 'index');
  assert.equal(propError.moduleIndex, 2);
  assert.equal(propError.moduleId, 'services.stack');
  assert.equal(propError.field, 'services[0]');
  assert.equal(propError.path, 'spec.modules[2].props.services[0]');

  const emailError = findError(result, 'contact_email_invalid', entry => entry.moduleId === 'contact.direct');
  assert.ok(emailError);
  assert.equal(emailError.page, 'index');
  assert.equal(emailError.moduleIndex, 5);
  assert.equal(emailError.moduleId, 'contact.direct');
  assert.equal(emailError.field, 'contactEmail');
  assert.equal(emailError.path, 'spec.modules[5].props.contactEmail');

  const duplicatePreset = findError(result, 'module_not_supported_by_preset', entry => entry.moduleId === 'header.bar');
  assert.ok(duplicatePreset);
  assert.equal(duplicatePreset.moduleIndex, 3);
  assert.equal(duplicatePreset.field, 'id');
  assert.equal(duplicatePreset.path, 'spec.modules[3].id');

  const unknown = findError(result, 'unknown_module_id', entry => entry.moduleId === 'unknown.widget');
  assert.ok(unknown);
  assert.equal(unknown.moduleIndex, 7);
  assert.equal(unknown.field, 'id');
  assert.equal(unknown.path, 'spec.modules[7].id');

  const formatted = ws5.formatValidationErrors(result.errors);
  assert.match(formatted, /page index \/ module 2 \(services\.stack\) \/ field services/);
  assert.match(formatted, /module 7 \(unknown\.widget\) \/ field id/);
  const longFormatted = ws5.formatValidationErrors(longService.errors);
  assert.match(longFormatted, /page index \/ module 2 \(services\.stack\) \/ field services\[0\]/);
  assert.match(longFormatted, /\[service_too_long\]/);
});

test('page requirements, ordering, duplicates and shell placement produce descriptive errors', () => {
  const missingPage = clone(SIGNAL);
  missingPage.modules = missingPage.modules.filter(entry => !(entry.id === 'about.split' && entry.page === 'about'));
  const missing = ws5.validateSiteSpec(missingPage);
  const missingError = findError(missing, 'missing_page_content', entry => entry.page === 'about');
  assert.ok(missingError);
  assert.equal(missingError.page, 'about');
  assert.equal(missingError.moduleIndex, null);
  assert.equal(missingError.moduleId, null);
  assert.equal(missingError.field, 'modules');
  assert.equal(missingError.path, 'spec.modules');

  const singlePageAbout = clone(FIELDS);
  singlePageAbout.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'about.prose', page: 'about' },
    { id: 'footer.minimal' }
  ];
  const single = ws5.validateSiteSpec(singlePageAbout);
  const pageError = findError(single, 'page_not_available_in_single_page');
  assert.ok(pageError);
  assert.equal(pageError.page, 'about');
  assert.equal(pageError.moduleIndex, 2);
  assert.equal(pageError.moduleId, 'about.prose');
  assert.equal(pageError.field, 'page');
  assert.equal(pageError.path, 'spec.modules[2].page');
  assert.match(pageError.hint, /multi-page/);

  const ordering = clone(FIELDS);
  ordering.modules = [
    { id: 'services.stack' },
    { id: 'hero.editorial' },
    { id: 'contact.direct' },
    { id: 'cta.inline' },
    { id: 'header.centered' },
    { id: 'footer.minimal' }
  ];
  const ordered = ws5.validateSiteSpec(ordering);
  const headerFirst = findError(ordered, 'header_must_be_first');
  assert.ok(headerFirst);
  assert.equal(headerFirst.moduleId, 'services.stack');
  assert.equal(headerFirst.moduleIndex, 0);
  const heroFirst = findError(ordered, 'hero_must_be_first_content');
  assert.ok(heroFirst);
  assert.equal(heroFirst.moduleId, 'hero.editorial');
  assert.equal(heroFirst.page, 'index');
  const ctaAfterContact = findError(ordered, 'cta_order_invalid');
  assert.ok(ctaAfterContact);
  assert.equal(ctaAfterContact.moduleId, 'cta.inline');
  assert.equal(ctaAfterContact.moduleIndex, 3);
  const contactNotLast = findError(ordered, 'contact_must_be_last_content');
  assert.ok(contactNotLast);
  assert.equal(contactNotLast.moduleId, 'contact.direct');

  const duplicates = clone(FIELDS);
  duplicates.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'hero.editorial' },
    { id: 'services.stack' },
    { id: 'contact.direct' },
    { id: 'footer.minimal' }
  ];
  const dup = ws5.validateSiteSpec(duplicates);
  const dupModule = findError(dup, 'duplicate_module');
  assert.ok(dupModule);
  assert.equal(dupModule.moduleIndex, 2);
  assert.equal(dupModule.moduleId, 'hero.editorial');
  assert.equal(dupModule.page, 'index');
  assert.equal(dupModule.field, 'module');
  const dupFamily = findError(dup, 'duplicate_module_family_on_page');
  assert.ok(dupFamily);
  assert.equal(dupFamily.moduleId, 'hero.editorial');
  assert.equal(dupFamily.page, 'index');

  const noFooter = clone(FIELDS);
  noFooter.modules = noFooter.modules.filter(entry => entry.id !== 'footer.minimal');
  const footerErrors = ws5.validateSiteSpec(noFooter);
  const shellError = findError(footerErrors, 'required_shell_count', entry => /footer/.test(entry.message));
  assert.ok(shellError);
  assert.equal(shellError.page, 'all');
  assert.equal(shellError.field, 'modules');
  assert.equal(shellError.moduleId, null);

  const contactFirst = clone(FIELDS);
  contactFirst.modules = [
    { id: 'header.centered' },
    { id: 'contact.direct' },
    { id: 'about.prose' },
    { id: 'footer.minimal' }
  ];
  const contactOrder = ws5.validateSiteSpec(contactFirst);
  const contactError = findError(contactOrder, 'contact_must_be_last_content');
  assert.ok(contactError);
  assert.equal(contactError.moduleId, 'contact.direct');
  assert.equal(contactError.page, 'index');
});

test('contact.form attachment is required and validated with module context', () => {
  const base = clone(FIELDS);
  base.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'contact.form' },
    { id: 'footer.minimal' }
  ];
  const missing = ws5.validateSiteSpec(base);
  assert.equal(missing.ok, false);
  const attachmentError = findError(missing, 'invalid_contact_form');
  assert.ok(attachmentError);
  assert.equal(attachmentError.page, 'index');
  assert.equal(attachmentError.moduleIndex, 2);
  assert.equal(attachmentError.moduleId, 'contact.form');
  assert.equal(attachmentError.field, 'contactForm');
  assert.equal(attachmentError.path, 'spec.contactForm');
  assert.ok(missing.errors.some(error => error.code === 'contact_form_required' && error.moduleId === 'contact.form'));

  const badAttachment = ws5.validateSiteSpec(base, {
    contactForm: { workerUrl: 'https://evil.example/submit', sitekey: 'short' }
  });
  const workerError = findError(badAttachment, 'invalid_worker_url', entry => entry.path === 'spec.contactForm.workerUrl');
  assert.ok(workerError);
  assert.equal(workerError.page, 'index');
  assert.equal(workerError.moduleIndex, 2);
  assert.equal(workerError.moduleId, 'contact.form');
  assert.equal(workerError.field, 'contactForm.workerUrl');
  assert.equal(workerError.path, 'spec.contactForm.workerUrl');
  assert.ok(findError(badAttachment, 'invalid_sitekey', entry => entry.path === 'spec.contactForm.sitekey'));

  const good = ws5.validateSiteSpec(base, {
    contactForm: { workerUrl: 'https://forms.alder-rye.workers.dev', sitekey: 'abcdefgh1234' },
    scopeKey: 'site:alder-rye'
  });
  assert.equal(good.ok, true, ws5.formatValidationErrors(good.errors));
  assert.deepEqual(good.modules.find(entry => entry.id === 'contact.form').props.contactForm, {
    workerUrl: 'https://forms.alder-rye.workers.dev',
    sitekey: 'abcdefgh1234'
  });
});

test('typed prop errors expose module/field context and input is never mutated', () => {
  const spec = clone(FIELDS);
  spec.name = 'Alder <script> Rye';
  spec.tagline = 'See https://evil.example';
  spec.services = ['Morning pastries', 'x'.repeat(90), '', 7];
  spec.contactEmail = 'hello@alder-rye.example';
  const before = JSON.stringify(spec);
  const first = ws5.validateSiteSpec(spec, { scopeKey: 'site:alder-rye' });
  const second = ws5.validateSiteSpec(spec, { scopeKey: 'site:alder-rye' });
  assert.equal(first.ok, false);
  assert.equal(JSON.stringify(spec), before, 'validator must not mutate input');
  assert.deepEqual(first, second, 'validation output must be deterministic');

  const markup = findError(first, 'forbidden_markup', entry => entry.moduleId === 'hero.editorial' && entry.field === 'name');
  assert.ok(markup);
  assert.equal(markup.page, 'index');
  assert.equal(markup.moduleIndex, 1);
  assert.equal(markup.path, 'spec.modules[1].props.name');
  const urlCopy = findError(first, 'forbidden_url_in_copy', entry => entry.moduleId === 'hero.editorial' && entry.field === 'tagline');
  assert.ok(urlCopy);
  const longService = findError(first, 'service_too_long', entry => entry.moduleId === 'services.stack');
  assert.ok(longService);
  assert.equal(longService.field, 'services[1]');
  const emptyService = findError(first, 'service_empty', entry => entry.moduleId === 'services.stack');
  assert.ok(emptyService);
  assert.equal(emptyService.field, 'services[2]');
  const invalidServiceType = findError(first, 'service_invalid_type', entry => entry.moduleId === 'services.stack');
  assert.ok(invalidServiceType);
  assert.equal(invalidServiceType.field, 'services[3]');
});

test('unknown fields, module entry shape and secret values are refused', () => {
  const spec = copy => copy;
  const bad = clone(FIELDS);
  bad.modules[1] = { id: 'hero.editorial', extraField: true };
  bad.modules[2] = 'not-an-object';
  bad.modules[3] = { id: 'about.prose', page: 42 };
  bad.tagline = 'token ghp_aaaaaaaaaaaaaaaaaaaaaaaa';
  bad.modules.push({ id: 'cta.inline' });
  bad.modules.push({ id: 'contact.direct', page: 'unknown-page' });
  const result = ws5.validateSiteSpec(spec(bad));
  assert.equal(result.ok, false);
  const unknownField = findError(result, 'unknown_module_field');
  assert.ok(unknownField);
  assert.equal(unknownField.moduleIndex, 1);
  assert.equal(unknownField.moduleId, 'hero.editorial');
  assert.equal(unknownField.field, 'extraField');
  assert.equal(unknownField.page, 'index');
  const invalidEntry = findError(result, 'invalid_module_entry');
  assert.ok(invalidEntry);
  assert.equal(invalidEntry.moduleIndex, 2);
  assert.equal(invalidEntry.field, 'modules[2]');
  const invalidPageType = findError(result, 'invalid_module_page');
  assert.ok(invalidPageType);
  assert.equal(invalidPageType.moduleIndex, 3);
  assert.equal(invalidPageType.moduleId, 'about.prose');
  const unknownPage = findError(result, 'unknown_module_page');
  assert.ok(unknownPage);
  assert.equal(unknownPage.moduleId, 'contact.direct');
  assert.equal(unknownPage.field, 'page');
  const secret = findError(result, 'secret_detected');
  assert.ok(secret);
  assert.ok(!result.errors.some(error => error.message.includes('ghp_')));

  const shellPage = clone(FIELDS);
  shellPage.modules[0] = { id: 'header.centered', page: 'index' };
  const shellResult = ws5.validateSiteSpec(shellPage);
  const shellError = findError(shellResult, 'shell_page_must_be_all');
  assert.ok(shellError);
  assert.equal(shellError.page, 'all');
  assert.equal(shellError.moduleId, 'header.centered');
  assert.equal(shellError.moduleIndex, 0);
  assert.equal(shellError.field, 'page');
  assert.equal(shellError.path, 'spec.modules[0].page');
});

test('secret-like values never survive serialization of the full validation result', () => {
  const token = 'ghp_' + 'a'.repeat(36);
  const refuse = (mutate, options) => {
    const spec = clone(SIGNAL);
    mutate(spec);
    const result = ws5.validateSiteSpec(spec, options);
    assert.equal(result.ok, false);
    assert.ok(!JSON.stringify(result).includes(token), 'result must not include the secret');
    assert.ok(!ws5.formatValidationErrors(result.errors).includes(token));
    return result;
  };

  const moduleId = refuse(spec => { spec.modules[0].id = token; });
  assert.equal(findError(moduleId, 'secret_detected').path, 'spec.modules[0].id');
  const unknown = findError(moduleId, 'unknown_module_id');
  assert.equal(unknown.moduleId, '[redacted]');
  assert.equal(unknown.moduleIndex, 0);
  assert.equal(unknown.path, 'spec.modules[0].id');
  assert.equal(unknown.field, 'id');

  const moduleKey = findError(refuse(spec => { spec.modules[1][token] = true; }), 'unknown_module_field');
  assert.equal(moduleKey.path, 'spec.modules[1].[redacted]');
  assert.equal(moduleKey.field, '[redacted]');
  assert.equal(moduleKey.moduleIndex, 1);
  assert.equal(findError(refuse(spec => { spec[token] = true; }), 'unknown_field').path, 'spec.[redacted]');

  for (const field of ['name', 'tagline', 'about', 'contactEmail']) {
    assert.ok(findError(refuse(spec => { spec[field] = 'x ' + token; }), 'secret_detected'), field);
  }
  assert.ok(findError(refuse(spec => { spec.services[0] = token; }), 'secret_detected'));
  refuse(() => {}, { links: [{ href: '/nope/', page: token, field: token, path: token, moduleId: token, [token]: 1 }] });

  // Everything from the match onward is dropped, so a key body cannot outlive its header.
  const pem = refuse(spec => { spec.about = '-----BEGIN PRIVATE KEY----- c3ludGhldGlj'; });
  assert.ok(!JSON.stringify(pem).includes('c3ludGhldGlj'));
});

test('multi-page content constraints, too many modules and theme validation', () => {
  const tooMany = clone(FIELDS);
  tooMany.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'cta.inline' },
    { id: 'about.prose' },
    { id: 'services.stack' },
    { id: 'contact.direct' },
    { id: 'footer.minimal' }
  ];
  const tooManyServices = ws5.validateSiteSpec({ ...clone(FIELDS), services: Array.from({ length: 7 }, (_, index) => 'Service ' + index) });
  assert.ok(findError(tooManyServices, 'services_too_many'));
  const tooManyResult = ws5.validateSiteSpec(tooMany);
  assert.equal(tooManyResult.ok, true, ws5.formatValidationErrors(tooManyResult.errors));

  const pageOverflow = clone(SIGNAL);
  pageOverflow.modules = [
    { id: 'header.bar' },
    { id: 'hero.split', page: 'index' },
    { id: 'services.grid', page: 'index' },
    { id: 'services.grid', page: 'index' },
    { id: 'about.split', page: 'index' },
    { id: 'about.split', page: 'index' },
    { id: 'cta.band', page: 'index' },
    { id: 'contact.direct', page: 'index' },
    { id: 'footer.columns' }
  ];
  const overflow = ws5.validateSiteSpec(pageOverflow);
  assert.equal(overflow.ok, false);
  assert.ok(errorCodes(overflow).includes('duplicate_module_family_on_page'));
  assert.ok(errorCodes(overflow).includes('too_many_page_modules'));
  const pageOverflowError = findError(overflow, 'too_many_page_modules');
  assert.equal(pageOverflowError.page, 'index');
  assert.equal(pageOverflowError.field, 'modules');
  assert.equal(pageOverflowError.path, 'spec.modules');

  const many = clone(SIGNAL);
  many.modules = [
    { id: 'header.bar' },
    ...Array.from({ length: 6 }, (_, index) => ({ id: 'hero.split', page: 'index' })),
    { id: 'footer.columns' }
  ];
  const manyResult = ws5.validateSiteSpec(many);
  assert.ok(errorCodes(manyResult).includes('duplicate_module'));

  const manyTop = { ...clone(SIGNAL), modules: Array.from({ length: 13 }, () => ({ id: 'services.grid', page: 'index' })) };
  assert.ok(errorCodes(ws5.validateSiteSpec(manyTop)).includes('too_many_modules'));
});

test('createValidator binds a registry and validates links through one factory', () => {
  const validator = ws5.createValidator({ registry: ws5.DEFAULT_MODULE_REGISTRY });
  assert.equal(validator.schema, 'launch-and-own/site-spec-validator-factory');
  assert.equal(validator.version, ws5.VALIDATOR_VERSION);
  assert.equal(validator.registry.id, ws5.DEFAULT_MODULE_REGISTRY.id);
  const result = validator.validate(FIELDS, { scopeKey: 'site:alder-rye' });
  assert.equal(result.ok, true, ws5.formatValidationErrors(result.errors));
  const links = validator.validateLinks([
    { page: 'index', href: '/', field: 'nav.home' },
    { page: 'index', href: '#main', field: 'skip' }
  ], { spec: FIELDS, plan: result.instancePlan });
  assert.equal(links.ok, true, ws5.formatValidationErrors(links.errors));
  assert.throws(() => ws5.createValidator({ nope: true }), /Unknown createValidator option/);
  assert.throws(() => ws5.createValidator({ registry: {} }), error => error.code === 'invalid_registry');
});

test('WS5 core files are pure ESM and the demo runs from the package scope', () => {
  const coreFiles = [
    'index.mjs',
    'errors.mjs',
    'version.mjs',
    'schema.mjs',
    'registry.mjs',
    'instances.mjs',
    'routes.mjs',
    'assets.mjs',
    'validator.mjs'
  ];
  const base = join(ROOT, 'packages/site-spec/src/ws5-implement');
  for (const file of coreFiles) {
    const path = join(base, file);
    assert.ok(existsSync(path), file + ' must exist');
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, file + ' must not import Node built-ins');
    assert.doesNotMatch(source, /\bfetch\s*\(/, file + ' must not call fetch');
    assert.doesNotMatch(source, /\bimport\s*\(/, file + ' must not dynamically import');
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(
        match[1],
        /^(?:\.\/[\w-]+\.mjs|\.\.\/\.\.\/\.\.\/\.\.\/src\/ws[23]-define\/index\.mjs)$/,
        file + ' has unexpected import: ' + match[1]
      );
    }
  }
  const demo = join(base, 'demo.mjs');
  assert.ok(existsSync(demo), 'runnable demo.mjs must exist');
  const run = spawnSync(process.execPath, [demo], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const evidence = JSON.parse(run.stdout);
  assert.equal(evidence.schema, 'launch-and-own/ws5-demo');
  assert.equal(evidence.version, 1);
  assert.equal(evidence.ok, true);
  assert.equal(evidence.registry.moduleCount, 14);
  assert.equal(evidence.checks.fieldnoteValid, true);
  assert.equal(evidence.checks.signalValid, true);
  assert.equal(evidence.checks.legacyPassthrough, true);
  assert.equal(evidence.checks.unsupportedVersionRefused, true);
  assert.equal(evidence.checks.descriptiveContext, true);
  assert.equal(evidence.checks.assetsRefused, true);
  assert.ok(evidence.examples.fieldnote.uniqueInstanceIds === evidence.examples.fieldnote.instanceCount);
});
