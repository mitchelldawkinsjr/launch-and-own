// WS5 typed schema/validator unit and negative tests (hub #313, #331).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws5 from '../../src/ws5-implement/index.mjs';
import { validateModuleProps } from '../../../../src/ws3-define/index.mjs';
import { MODULE_IDS } from '../../../../src/ws2-define/index.mjs';

function codes(result) {
  return result.errors.map(error => error.code).sort();
}

function deepFreeze(value) {
  if (Array.isArray(value)) value.forEach(deepFreeze);
  else if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return Object.freeze(value);
}

test('typed schema metadata and field builders expose the closed supported types', () => {
  assert.equal(ws5.TYPED_SCHEMA_SCHEMA, 'launch-and-own/typed-schema');
  assert.equal(ws5.TYPED_SCHEMA_VERSION, 1);
  assert.deepEqual([...ws5.FIELD_TYPE_IDS].sort(), [
    'boolean',
    'contactForm',
    'email',
    'enum',
    'objectList',
    'text',
    'textArray'
  ]);
  for (const type of ws5.FIELD_TYPE_IDS) {
    assert.equal(ws5.FIELD_TYPES[type].id, type);
    assert.ok(ws5.FIELD_TYPES[type].validation.length > 0);
  }
  const field = ws5.textField({ required: true, minChars: 1, maxChars: 20 });
  assert.equal(field.type, 'text');
  assert.equal(field.required, true);
  assert.equal(field.allowEmpty, false);
  assert.ok(Object.isFrozen(field));
  assert.throws(() => ws5.defineField('markup', {}), error => error.code === 'invalid_field_type');
  assert.throws(() => ws5.textField({ minChars: 10, maxChars: 5 }), error => error.code === 'invalid_field_option');
  assert.throws(() => ws5.textField({ mystery: true }), error => error.code === 'invalid_field_option');
  assert.throws(() => ws5.enumField({ values: [] }), error => error.code === 'invalid_field_option');
  assert.throws(() => ws5.enumField({ values: ['a', 'a'] }), error => error.code === 'invalid_field_option');
  assert.throws(() => ws5.contactFormField({ required: true, allowEmpty: true }), error => error.code === 'invalid_field_option');
  assert.throws(() => ws5.compileFieldSchema({ fields: {}, version: 2 }), error => error.code === 'schema_version_unsupported');
  const protoFields = JSON.parse('{"__proto__":{"type":"text","required":false}}');
  assert.throws(
    () => ws5.compileFieldSchema({ fields: protoFields }),
    error => error.code === 'invalid_field_name'
  );
});

test('text fields normalize plain text and reject unsafe content with field paths', () => {
  const schema = ws5.compileFieldSchema({
    id: 'test.text',
    fields: {
      name: ws5.textField({ required: true, maxChars: 40 })
    }
  });
  const ok = ws5.validateSchemaValue(schema, { name: '  Alder   & Rye  ' }, { path: 'props', context: { page: 'index', moduleIndex: 1, moduleId: 'hero.split' } });
  assert.equal(ok.ok, true);
  assert.equal(ok.values.name, 'Alder & Rye');
  assert.ok(Object.isFrozen(ok.values));

  const negativeCases = [
    ['name', '', ['name_required']],
    ['name', 'x'.repeat(41), ['name_too_long']],
    ['name', 42, ['name_invalid_type']],
    ['name', '<script>alert(1)</script>', ['forbidden_markup']],
    ['name', 'javascript:alert(1)', ['forbidden_scheme']],
    ['name', 'click onclick=alert(1)', ['forbidden_event_handler']],
    ['name', 'hello {{name}}', ['forbidden_template_syntax']],
    ['name', 'hello ${name}', ['forbidden_template_syntax']],
    ['name', 'background: url(x)', ['forbidden_css_injection']],
    ['name', 'see https://evil.example', ['forbidden_url_in_copy']],
    ['name', 'class=evil', ['forbidden_class_syntax']],
    ['name', 'bad\u0001value', ['control_character']],
    ['name', 'token ghp_aaaaaaaaaaaaaaaaaaaaaaaa', ['secret_detected']]
  ];
  for (const [field, value, expected] of negativeCases) {
    const result = ws5.validateSchemaValue(schema, { [field]: value }, {
      path: 'spec.modules[0].props',
      context: { page: 'index', moduleIndex: 0, moduleId: 'hero.split' }
    });
    assert.equal(result.ok, false, JSON.stringify(value));
    assert.deepEqual(codes(result), expected, JSON.stringify(value));
    const error = result.errors[0];
    assert.equal(error.page, 'index');
    assert.equal(error.moduleIndex, 0);
    assert.equal(error.moduleId, 'hero.split');
    assert.equal(error.field, 'name');
    assert.equal(error.path, 'spec.modules[0].props.name');
    assert.ok(!error.message.includes('ghp_'), 'secret value must not be echoed');
  }
});

test('text arrays, email, contactForm, boolean, enum and objectList validate closed values', () => {
  const schema = ws5.compileFieldSchema({
    id: 'test.all',
    fields: {
      services: ws5.textArrayField({
        required: true,
        minItems: 1,
        maxItems: 2,
        itemMinChars: 1,
        itemMaxChars: 20,
        itemCodePrefix: 'service'
      }),
      contactEmail: ws5.emailField({ allowEmpty: true, maxChars: 30, errorPrefix: 'contact_email' }),
      contactForm: ws5.contactFormField({ required: true }),
      enabled: ws5.booleanField({}),
      kind: ws5.enumField({ required: true, values: ['compact', 'wide'] }),
      items: ws5.objectListField({
        maxItems: 2,
        fields: {
          question: ws5.textField({ required: true, maxChars: 20 }),
          answer: ws5.textField({ required: true, maxChars: 40 })
        }
      })
    }
  });
  const valid = ws5.validateSchemaValue(schema, {
    services: ['  Morning pastries ', 'Seasonal loaves'],
    contactEmail: ' hello@alder-rye.example ',
    contactForm: { workerUrl: 'https://forms.example.workers.dev', sitekey: 'abcdefgh' },
    enabled: true,
    kind: 'compact',
    items: [{ question: '  When? ', answer: '  Every morning. ' }]
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.values.services, ['Morning pastries', 'Seasonal loaves']);
  assert.equal(valid.values.contactEmail, 'hello@alder-rye.example');
  assert.deepEqual(valid.values.items, [{ question: 'When?', answer: 'Every morning.' }]);

  const negatives = [
    { services: 'nope' },
    { services: [] },
    { services: ['ok', ''] },
    { services: ['ok', 4] },
    { services: ['ok', 'x'.repeat(21)] },
    { services: ['a', 'b', 'c'] },
    { services: ['ok'] },
    { kind: 'compact', contactEmail: 'bad@' },
    { kind: 'compact', contactEmail: 'x'.repeat(31) + '@a.example' },
    { kind: 'compact', contactForm: { workerUrl: 'http://x.workers.dev', sitekey: 'abcdefgh' } },
    { kind: 'compact', contactForm: { workerUrl: 'https://x.workers.dev', sitekey: 'bad!' } },
    { kind: 'compact', contactForm: { workerUrl: 'https://x.workers.dev', sitekey: 'abcdefgh', extra: true } },
    { kind: 'nope', contactForm: { workerUrl: 'https://x.workers.dev', sitekey: 'abcdefgh' } },
    { kind: 'compact', contactForm: { workerUrl: 'https://x.workers.dev', sitekey: 'abcdefgh' }, enabled: 'yes' },
    {
      kind: 'compact',
      contactForm: { workerUrl: 'https://x.workers.dev', sitekey: 'abcdefgh' },
      items: [{ question: 'Q', answer: '' }, { question: 1, answer: 'A', extra: true }, 'bad']
    }
  ];
  const expectedCodes = [
    ['services_invalid_type'],
    ['services_required'],
    ['service_empty'],
    ['service_invalid_type'],
    ['service_too_long'],
    ['services_too_many'],
    ['contact_form_required'],
    ['contact_email_invalid'],
    ['contact_email_too_long'],
    ['invalid_worker_url'],
    ['invalid_sitekey'],
    ['unknown_contact_form_field'],
    ['invalid_worker_url', 'kind_invalid_value', 'services_required'],
    ['enabled_invalid_type'],
    ['answer_required', 'invalid_worker_url', 'question_invalid_type', 'unknown_prop']
  ];
  negatives.forEach((value, index) => {
    const result = ws5.validateSchemaValue(schema, value, { path: 'spec.modules[0].props', context: { page: 'index', moduleIndex: 0, moduleId: 'contact.form' } });
    assert.equal(result.ok, false, 'negative #' + index);
    const actual = codes(result);
    for (const code of expectedCodes[index]) {
      assert.ok(actual.includes(code), 'negative #' + index + ' expected ' + code + ' in ' + actual.join(','));
    }
  });
  const missing = ws5.validateSchemaValue(schema, { services: ['ok'], kind: 'compact' }, { path: 'props' });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some(error => error.code === 'contact_form_required'));
  const unknown = ws5.validateSchemaValue(schema, {
    services: ['ok'],
    kind: 'compact',
    contactForm: { workerUrl: 'https://x.workers.dev', sitekey: 'abcdefgh' },
    html: '<div>'
  }, { path: 'props' });
  assert.ok(unknown.errors.some(error => error.code === 'unknown_prop' && error.field === 'html'));
  const notObject = ws5.validateSchemaValue(schema, 'nope', { path: 'props' });
  assert.equal(notObject.ok, false);
  assert.equal(notObject.errors[0].code, 'value_invalid');
  assert.equal(ws5.validateSchemaValue({}, {}, { path: 'props' }).errors[0].code, 'invalid_schema');
});

test('schema defaults, immutability and descriptor metadata are deterministic', () => {
  const schema = ws5.compileFieldSchema({
    id: 'test.defaults',
    fields: {
      tagline: ws5.textField({ maxChars: 20, defaultValue: 'Default tagline' }),
      count: ws5.booleanField({ defaultValue: false })
    }
  });
  const first = ws5.validateSchemaValue(schema, {}, { path: 'props' });
  assert.equal(first.ok, true);
  assert.equal(first.values.tagline, 'Default tagline');
  assert.equal(first.values.count, false);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.values));
  assert.ok(Object.isFrozen(schema));
  assert.ok(Object.isFrozen(schema.fields));
  assert.deepEqual(ws5.validateSchemaValue(schema, {}, { path: 'props' }), first);
  const description = ws5.describeTypedSchema(schema);
  assert.deepEqual(description.fieldNames, ['tagline', 'count']);
  assert.equal(description.fields.tagline.type, 'text');
  assert.throws(
    () => ws5.compileFieldSchema({ fields: { name: ws5.textField({ maxChars: 5, defaultValue: 'too long default' }) } }),
    error => error.code === 'invalid_field_default'
  );
  const input = deepFreeze({ tagline: '  Keep me  ' });
  const result = ws5.validateSchemaValue(schema, input, { path: 'props' });
  assert.equal(result.values.tagline, 'Keep me');
  assert.equal(input.tagline, '  Keep me  ');
});

test('built-in registry schemas match WS3 validateModuleProps error codes', () => {
  assert.equal(ws5.BUILT_IN_MODULES.length, MODULE_IDS.length);
  const cases = [
    ['header.bar', { name: '' }],
    ['header.bar', { name: 5 }],
    ['header.bar', { name: 'x'.repeat(81) }],
    ['header.bar', { name: 'A & B', class: 'evil' }],
    ['header.centered', { name: 'ok', html: '<b>' }],
    ['hero.editorial', { name: '<script>', tagline: 'see https://evil.example' }],
    ['hero.split', { name: 'ok', tagline: 3 }],
    ['about.prose', { name: 'ok', about: 'x'.repeat(651) }],
    ['services.stack', { services: 'oops' }],
    ['services.stack', { services: [] }],
    ['services.stack', { services: ['ok', '', 'y'.repeat(90), 4] }],
    ['services.grid', { services: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }],
    ['contact.direct', { contactEmail: 'bad@' }],
    ['contact.form', { contactEmail: '', contactForm: { workerUrl: 'http://x.workers.dev', sitekey: 'abcdefgh' } }],
    ['contact.form', { contactEmail: 'ok@a.example', contactForm: { workerUrl: 'https://x.workers.dev', sitekey: '!' } }],
    ['cta.inline', { tagline: 'ok', contactEmail: 'ok@a.example' }],
    ['footer.minimal', { name: 'ok' }],
    ['footer.columns', { name: 'ok', secret: 'ghp_aaaaaaaaaaaaaaaaaaaaaaaa' }]
  ];
  for (const [moduleId, props] of cases) {
    const expected = validateModuleProps(moduleId, props);
    const descriptor = ws5.getRegisteredModule(ws5.DEFAULT_MODULE_REGISTRY, moduleId);
    const actual = ws5.validateSchemaValue(descriptor.propSchema, props, { path: 'props' });
    assert.deepEqual(codes(actual), expected.errors.map(error => error.code).sort(), moduleId + ' ' + JSON.stringify(props));
  }
});
