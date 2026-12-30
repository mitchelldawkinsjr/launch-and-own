// WS13 descriptor and renderer unit tests: typed schemas, accessible original
// layouts, safe escaping/failures, media alt text and registry overrides
// (M3 hub #313, work thread #357).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws13 from '../../src/ws13-service/index.mjs';
import * as ws11 from '../../src/ws11-confirm/index.mjs';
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
  assert.equal(checked.ok, true, checked.errors.map(error => error.code).join(', '));
}

function baseContext(overrides = {}) {
  return {
    normalized: {
      name: 'Alder & Rye',
      tagline: 'Slow meals, baked in the neighborhood',
      about: 'A fictional neighborhood bakery.',
      services: ['Morning pastries', 'Seasonal loaves'],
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

function mediaStub(calls = []) {
  return options => {
    calls.push(options);
    const classes = ['lo-stack', ...(Array.isArray(options.classes) ? options.classes : [])].join(' ');
    return '<div class="' + classes + '"><div class="lo-panel" role="region" aria-label="' +
      String(options.alt).replace(/&/g, '&amp;') + '"></div></div>';
  };
}

test('WS13 descriptors match WS11 planned metadata, fields, bindings, requirements and modes', () => {
  const planned = new Map(ws11.WS11_PLANNED_VARIANTS.map(entry => [entry.id, entry]));
  for (const id of ws13.WS13_MODULE_IDS) {
    const descriptor = ws13.getWs13Descriptor(id);
    const expected = planned.get(id);
    assert.ok(descriptor);
    assert.ok(expected);
    assert.equal(descriptor.id, id);
    assert.equal(descriptor.family, expected.family);
    assert.equal(descriptor.variant, expected.variant);
    assert.equal(descriptor.kind, expected.kind);
    assert.equal(descriptor.shellSlot, expected.shellSlot);
    assert.equal(descriptor.order, expected.order);
    assert.equal(descriptor.version, 1);
    assert.equal(descriptor.contractVersion, 1);
    assert.equal(descriptor.propSchema.version, 1);
    assert.deepEqual(descriptor.presetSupport, ['fieldnote', 'signal']);
    assert.deepEqual(descriptor.bindings, expected.bindings);
    assert.deepEqual(descriptor.requires.contentFields, expected.requiredContentFields);
    assert.equal(descriptor.requires.attachment, null);
    assert.equal(descriptor.requires.assets, 'none');
    assert.deepEqual(descriptor.propSchema.fieldNames, Object.keys(expected.fields));
    for (const [fieldName, fieldSpec] of Object.entries(expected.fields)) {
      const field = descriptor.propSchema.fields[fieldName];
      assert.equal(field.type, fieldSpec.type);
      assert.equal(field.required, fieldSpec.required === true);
      if (fieldSpec.source) assert.equal(field.source, fieldSpec.source);
      if (fieldSpec.type === 'objectList') {
        assert.deepEqual(Object.keys(field.fields), Object.keys(fieldSpec.fields));
        assert.equal(field.minItems, fieldSpec.minItems);
        assert.equal(field.maxItems, fieldSpec.maxItems);
      }
    }
  }
  assert.equal(ws13.WS13_PROPS_MODES['about.editorial'], 'spec-bound');
  assert.equal(ws13.getWs13Descriptor('unknown.id'), null);
  assert.equal(ws13.getWs13PropsMode('unknown.id'), null);
});

test('about.editorial renders only validated name/about with an editorial rail and safe failures', () => {
  const calls = [];
  const result = ws13.renderAboutEditorial(baseContext({ media: mediaStub(calls) }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-about', 'lo-content', 'lo-section']);
  assert.match(result.html, /<span class="lo-eyebrow">About<\/span>/);
  assert.match(result.html, /<h2 class="lo-heading">Alder &amp; Rye<\/h2>/);
  assert.match(result.html, /<p class="lo-prose">A fictional neighborhood bakery\.<\/p>/);
  assert.equal((result.html.match(/<h2\b/g) || []).length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    alt: 'Editorial visual rail for Alder & Rye',
    label: 'Editorial rail'
  });
  assert.match(result.html, /role="region" aria-label="Editorial visual rail for Alder &amp; Rye"/);
  assert.equal(result.html.includes('<img'), false);
  assertAllowedClasses(result.html);

  const blank = ws13.renderAboutEditorial(baseContext({
    props: { about: '' },
    normalized: { name: 'Alder & Rye', about: '' },
    media: mediaStub([])
  }));
  assert.ok(!blank.html.includes('lo-prose'), 'blank about omits prose instead of inventing copy');

  assert.throws(
    () => ws13.renderAboutEditorial(baseContext({
      props: { about: '<script>alert(1)</script>' },
      media: mediaStub([])
    })),
    error => error.code === 'forbidden_markup'
  );
  assert.throws(
    () => ws13.renderAboutEditorial(baseContext({ normalized: { name: '', about: '' }, media: mediaStub([]) })),
    error => error.code === 'text_required'
  );
});

test('services.image-grid renders a labelled local frame, number badge and title per service', () => {
  const calls = [];
  const result = ws13.renderServicesImageGrid(baseContext({ media: mediaStub(calls) }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-services', 'lo-services-grid', 'lo-content', 'lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Services<\/h2>/);
  assert.match(result.html, /<ul class="lo-list lo-grid">/);
  assert.equal((result.html.match(/<li class="lo-card">/g) || []).length, 2);
  assert.match(result.html, /<span class="lo-eyebrow">01<\/span>/);
  assert.match(result.html, /<span class="lo-eyebrow">02<\/span>/);
  assert.match(result.html, /<h3 class="lo-heading">Morning pastries<\/h3>/);
  assert.match(result.html, /<h3 class="lo-heading">Seasonal loaves<\/h3>/);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], { alt: 'Service visual for Morning pastries', label: 'Service' });
  assert.deepEqual(calls[1], { alt: 'Service visual for Seasonal loaves', label: 'Service' });
  assert.match(result.html, /role="region" aria-label="Service visual for Morning pastries"/);
  assert.equal(result.html.includes('http'), false);
  assertAllowedClasses(result.html);

  assert.throws(
    () => ws13.renderServicesImageGrid(baseContext({ media: mediaStub([]), normalized: { services: [] } })),
    error => error.code === 'services_required'
  );
  assert.throws(
    () => ws13.renderServicesImageGrid(baseContext({
      media: mediaStub([]),
      normalized: { services: ['Safe', 'bad <script>'] }
    })),
    error => error.code === 'forbidden_markup'
  );
  assert.throws(
    () => ws13.renderServicesImageGrid(baseContext({ normalized: { services: ['Safe'] } })),
    error => error.code === 'media_context_required'
  );
});

test('services.list renders numbered editorial rows with list semantics and no cards or media', () => {
  let mediaCalls = 0;
  const result = ws13.renderServicesList(baseContext({
    media: options => {
      mediaCalls += 1;
      return '';
    },
    normalized: { services: ['Morning pastries', 'Seasonal loaves', 'Catering boxes'] }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-services', 'lo-services-stack', 'lo-content', 'lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Services<\/h2>/);
  assert.match(result.html, /<ul class="lo-list">/);
  assert.equal((result.html.match(/<li class="lo-columns">/g) || []).length, 3);
  assert.match(result.html, /<span class="lo-eyebrow">01<\/span>/);
  assert.match(result.html, /<span class="lo-eyebrow">03<\/span>/);
  assert.match(result.html, /<h3 class="lo-heading">Catering boxes<\/h3>/);
  assert.equal(mediaCalls, 0);
  assert.equal(result.html.includes('lo-card'), false);
  assert.equal(result.html.includes('lo-panel'), false);
  assert.equal(result.html.includes('role="region"'), false);
  assertAllowedClasses(result.html);

  const order = ['Morning pastries', 'Seasonal loaves', 'Catering boxes'].map(service => result.html.indexOf(service));
  assert.ok(order[0] < order[1] && order[1] < order[2], 'services stay in spec order');

  assert.throws(
    () => ws13.renderServicesList(baseContext({ normalized: { services: [] } })),
    error => error.code === 'services_required'
  );
});

test('features.card-grid renders typed repeatable items with optional eyebrow and safe fallback', () => {
  const result = ws13.renderFeaturesCardGrid(baseContext({
    props: {
      heading: 'How it works',
      intro: 'Fixture intro.',
      items: [
        { eyebrow: 'Small batch', title: 'Morning bake', description: 'Fixture description.' },
        { title: 'Short menu', description: 'Second fixture description.' }
      ]
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section', 'lo-facts']);
  assert.match(result.html, /<h2 class="lo-heading">How it works<\/h2>/);
  assert.match(result.html, /<p class="lo-copy">Fixture intro\.<\/p>/);
  assert.match(result.html, /<div class="lo-grid">/);
  assert.equal((result.html.match(/<article class="lo-card">/g) || []).length, 2);
  assert.match(result.html, /<span class="lo-eyebrow">Small batch<\/span>/);
  assert.equal((result.html.match(/<span class="lo-eyebrow">/g) || []).length, 1, 'blank eyebrow is omitted');
  assert.match(result.html, /<h3 class="lo-heading">Morning bake<\/h3>/);
  assert.match(result.html, /<p class="lo-copy">Second fixture description\.<\/p>/);
  assertAllowedClasses(result.html);

  const defaults = ws13.renderFeaturesCardGrid(baseContext({ props: {} }));
  assert.match(defaults.html, /<h2 class="lo-heading">Features<\/h2>/);
  assert.match(defaults.html, /not available yet/);
  const escaped = ws13.renderFeaturesCardGrid(baseContext({
    props: { heading: 'Fish & chips', items: [{ title: 'A & B', description: 'C & D' }] }
  }));
  assert.match(escaped.html, /Fish &amp; chips/);
  assert.match(escaped.html, /A &amp; B/);
  assert.match(escaped.html, /C &amp; D/);
});

test('features.alternating keeps copy-before-media DOM order and requires alt text', () => {
  const calls = [];
  const result = ws13.renderFeaturesAlternating(baseContext({
    media: mediaStub(calls),
    props: {
      heading: 'Process',
      intro: 'Fixture process intro.',
      items: [
        { eyebrow: 'Measure', title: 'First row', description: 'First description.', alt: 'First frame alt' },
        { title: 'Second row', description: 'Second description.', alt: 'Second frame alt' }
      ]
    }
  }));
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section', 'lo-facts']);
  assert.match(result.html, /<h2 class="lo-heading">Process<\/h2>/);
  assert.equal((result.html.match(/<article class="lo-columns">/g) || []).length, 2);
  assert.equal((result.html.match(/<h3 class="lo-heading">/g) || []).length, 2);
  assert.match(result.html, /<span class="lo-eyebrow">Measure<\/span>/);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], {
    alt: 'First frame alt',
    label: 'Feature detail',
    classes: ['lo-card']
  });
  const firstRow = result.html.slice(result.html.indexOf('<article class="lo-columns">'));
  const copyIndex = firstRow.indexOf('<div class="lo-stack"><span class="lo-eyebrow">Measure</span>');
  const mediaIndex = firstRow.indexOf('<div class="lo-stack lo-card">');
  assert.ok(copyIndex >= 0 && mediaIndex > copyIndex, 'DOM reading order stays copy then media');
  assert.match(result.html, /role="region" aria-label="First frame alt"/);
  assert.equal(result.html.includes('<img'), false);
  assertAllowedClasses(result.html);

  const missing = ws13.renderFeaturesAlternating(baseContext({ props: {}, media: mediaStub([]) }));
  assert.match(missing.html, /not available yet/);
  assert.throws(
    () => ws13.renderFeaturesAlternating(baseContext({
      props: { items: [{ title: 'No alt', description: 'Copy', alt: '' }] },
      media: mediaStub([])
    })),
    error => error.code === 'text_required'
  );
  assert.throws(
    () => ws13.renderFeaturesAlternating(baseContext({
      props: { items: [{ title: 'Bad alt', description: 'Copy', alt: '<img>' }] },
      media: mediaStub([])
    })),
    error => error.code === 'forbidden_markup'
  );
});

test('WS13 renderer registry merges built-ins and WS13 variants and validates overrides', () => {
  assert.deepEqual(ws13.WS13_RENDERER_IDS, ws13.WS13_MODULE_IDS);
  assert.equal(ws13.WS13_DEFAULT_RENDERER_IDS.length, 19);
  for (const id of ws13.WS13_MODULE_IDS) {
    assert.equal(typeof ws13.WS13_DEFAULT_RENDERERS[id], 'function');
  }
  assert.equal(typeof ws13.WS13_DEFAULT_RENDERERS['header.centered'], 'function');
  assert.equal(typeof ws13.WS13_DEFAULT_RENDERERS['contact.direct'], 'function');
  const custom = () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2>' });
  const resolved = ws13.resolveRendererRegistry({ 'services.list': custom });
  assert.equal(resolved['services.list'], custom);
  assert.equal(resolved['about.editorial'], ws13.WS13_MODULE_RENDERERS['about.editorial']);
  assert.ok(Object.isFrozen(resolved));
  assert.throws(() => ws13.resolveRendererRegistry('nope'), /Map or plain object/);
  assert.throws(() => ws13.resolveRendererRegistry({ 'services.list': 'nope' }), /non-empty module id to a function/);
});
