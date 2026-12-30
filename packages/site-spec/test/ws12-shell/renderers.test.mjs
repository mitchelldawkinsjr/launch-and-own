// WS12 renderer unit tests: responsive native navigation, multi-column footer
// groups, centered hero and manual-only accessible slider (M3 hub #313, work
// thread #356).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws12 from '../../src/ws12-shell/index.mjs';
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
    instanceId: 'lo-0123456789ab',
    layout: 'single-page',
    page: 'index',
    normalized: {
      name: 'Alder & Rye',
      tagline: 'Slow mornings, centered at the neighborhood table',
      about: 'A fictional neighborhood bakery.',
      contactEmail: 'hello@alder-rye.example'
    },
    props: {},
    navPages: [],
    sectionAnchors: {},
    ...overrides
  };
}

test('navigation.centered and navigation.overlay render native mobile disclosure and desktop inline links', () => {
  const anchors = { about: '#lo-111111111111', services: '#lo-222222222222' };
  for (const [renderer, classes] of [
    [ws12.renderNavigationCentered, ['lo-header', 'lo-header-centered']],
    [ws12.renderNavigationOverlay, ['lo-header', 'lo-header-bar']]
  ]) {
    const result = renderer(baseContext({
      props: { name: 'Alder & Rye' },
      sectionAnchors: anchors
    }));
    assert.equal(result.tag, 'header');
    assert.deepEqual(result.classes, classes);
    assert.match(result.html, /<nav class="lo-nav" aria-label="Main navigation">/);
    assert.match(result.html, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
    assert.match(result.html, /<div class="lo-actions"><a href="\/" aria-current="page">Home<\/a>/);
    assert.match(result.html, /<details class="lo-card"><summary>Menu<\/summary><div class="lo-stack">/);
    assert.match(result.html, /<a href="#lo-111111111111">About<\/a>/);
    assert.match(result.html, /<a href="#lo-222222222222">Services<\/a>/);
    assert.equal((result.html.match(/aria-current="page"/g) || []).length, 2,
      'desktop and mobile groups both mark the current page');
    assert.ok(!result.html.includes('tabindex'));
    assert.ok(!result.html.includes('<script'));
    assertAllowedClasses(result.html);
  }

  const multi = ws12.renderNavigationOverlay(baseContext({
    layout: 'multi-page',
    page: 'about',
    props: { name: 'Northline Works' },
    normalized: { name: 'Northline Works' },
    navPages: [
      { page: 'index', label: 'Home', href: '/' },
      { page: 'about', label: 'About', href: '/about/' },
      { page: 'services', label: 'Services', href: '/services/' }
    ]
  }));
  assert.match(multi.html, /<a href="\/about\/" aria-current="page">About<\/a>/);
  assert.ok(!multi.html.includes('href="/about/" aria-current="page">About</a><a href="/services/" aria-current'));
  assert.match(multi.html, /<a href="\/services\/">Services<\/a>/);
  assertAllowedClasses(multi.html);

  const escaped = ws12.renderNavigationCentered(baseContext({
    props: { name: 'A & B Studio' },
    normalized: { name: 'A & B Studio' }
  }));
  assert.ok(escaped.html.includes('A &amp; B Studio'));
  assert.throws(
    () => ws12.renderNavigationCentered(baseContext({
      props: { name: 'A & B <Studio>' },
      normalized: { name: 'A & B <Studio>' }
    })),
    error => error.code === 'forbidden_markup'
  );
});

test('footer.multi-column renders only non-empty validated route, section and contact groups', () => {
  const full = ws12.renderFooterMultiColumn(baseContext({
    props: { name: 'Northline Works' },
    normalized: { name: 'Northline Works', contactEmail: 'hello@northline.example' },
    sectionAnchors: { about: '#lo-111111111111', services: '#lo-222222222222', contact: '#lo-333333333333' }
  }));
  assert.equal(full.tag, 'footer');
  assert.deepEqual(full.classes, ['lo-footer', 'lo-footer-columns']);
  assert.match(full.html, /<a class="lo-brand" href="\/">Northline Works<\/a>/);
  assert.match(full.html, /<div class="lo-grid">/);
  assert.match(full.html, /<h3 class="lo-heading">Sections<\/h3>/);
  assert.match(full.html, /<a class="lo-action" href="#lo-111111111111">About<\/a>/);
  assert.match(full.html, /<a class="lo-action" href="#lo-222222222222">Services<\/a>/);
  assert.match(full.html, /<a class="lo-action" href="#lo-333333333333">Contact<\/a>/);
  assert.match(full.html, /<h3 class="lo-heading">Contact<\/h3>/);
  assert.match(full.html, /<a class="lo-action" href="mailto:hello@northline\.example">Email us<\/a>/);
  assert.ok(!full.html.includes('Pages'), 'single-page footer has no Pages group');
  assertAllowedClasses(full.html);

  const multi = ws12.renderFooterMultiColumn(baseContext({
    layout: 'multi-page',
    page: 'index',
    props: { name: 'Northline Works' },
    normalized: { name: 'Northline Works', contactEmail: '' },
    navPages: [
      { page: 'index', label: 'Home', href: '/' },
      { page: 'about', label: 'About', href: '/about/' },
      { page: 'services', label: 'Services', href: '/services/' }
    ]
  }));
  assert.match(multi.html, /<h3 class="lo-heading">Pages<\/h3>/);
  assert.match(multi.html, /<a class="lo-action" href="\/about\/">About<\/a>/);
  assert.match(multi.html, /<a class="lo-action" href="\/services\/">Services<\/a>/);
  assert.ok(!multi.html.includes('href="/">Home</a>'), 'current page is omitted from footer pages');
  assert.ok(!multi.html.includes('mailto:'), 'blank email emits no contact group');
  assert.ok(!multi.html.includes('Sections'), 'empty section group is omitted');
  assertAllowedClasses(multi.html);

  const empty = ws12.renderFooterMultiColumn(baseContext({
    props: { name: 'Alder & Rye' },
    normalized: { name: 'Alder & Rye', contactEmail: '' }
  }));
  assert.match(empty.html, /<a class="lo-brand" href="\/">Alder &amp; Rye<\/a>/);
  assert.ok(!empty.html.includes('lo-grid'), 'no empty columns are emitted');
  assert.ok(!empty.html.includes('lo-action'));
  assert.ok(!empty.html.includes('mailto:'));
  assertAllowedClasses(empty.html);
});

test('hero.centered renders one escaped h1, optional copy and a labelled CSS-only visual band', () => {
  const mediaCalls = [];
  const context = baseContext({
    props: {
      name: 'Alder & Rye',
      tagline: 'Slow mornings & warm loaves',
      about: 'A fictional bakery & cafe.'
    },
    media(options) {
      mediaCalls.push(options);
      return '<div class="lo-stack"><div class="lo-panel" role="region" aria-label="' +
        options.alt + '"><span class="lo-eyebrow">' + options.label + '</span></div></div>';
    }
  });
  const result = ws12.renderHeroCentered(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-hero', 'lo-hero-editorial', 'lo-section']);
  assert.match(result.html, /<span class="lo-eyebrow">Alder &amp; Rye<\/span>/);
  assert.match(result.html, /<h1 class="lo-heading">Slow mornings &amp; warm loaves<\/h1>/);
  assert.match(result.html, /<p class="lo-copy">A fictional bakery &amp; cafe\.<\/p>/);
  assert.equal(mediaCalls.length, 1);
  assert.equal(mediaCalls[0].alt, 'Local responsive visual band for Alder & Rye');
  assert.equal(mediaCalls[0].label, 'Visual band');
  assert.equal(mediaCalls[0].caption, 'A local CSS-only visual band for Alder & Rye.');
  assertAllowedClasses(result.html);

  const fallback = ws12.renderHeroCentered(baseContext({
    props: { name: 'Alder & Rye', tagline: '', about: '' },
    normalized: { name: 'Alder & Rye', tagline: '', about: '' },
    media: () => '<div class="lo-stack"></div>'
  }));
  assert.match(fallback.html, /<h1 class="lo-heading">Alder &amp; Rye<\/h1>/);
  assert.equal((fallback.html.match(/<h1\b/g) || []).length, 1);
  assert.ok(!fallback.html.includes('A fictional neighborhood bakery.'), 'blank about is omitted');
  assertAllowedClasses(fallback.html);
});

test('hero.slider renders manual-only keyboard controls, deterministic slide anchors and no fake pause', () => {
  const mediaCalls = [];
  const slides = [
    { title: 'Measure', body: 'We confirm dimensions and scope.', alt: 'Measured diagram' },
    { title: 'Build', body: 'Short production runs are completed.', alt: 'Workbench arrangement' },
    { title: 'Verify', body: 'Every part is checked.', alt: 'Inspection layout' }
  ];
  const context = baseContext({
    instanceId: 'lo-0123456789ab',
    props: { heading: 'Fabrication in three passes', intro: 'Manual slides.', slides },
    media(options) {
      mediaCalls.push(options);
      return '<div class="lo-stack"><div class="lo-panel" role="region" aria-label="' +
        options.alt + '"><span class="lo-eyebrow">' + options.label + '</span></div></div>';
    }
  });
  const result = ws12.renderHeroSlider(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-hero', 'lo-section']);
  assert.match(result.html, /<h1 class="lo-heading">Fabrication in three passes<\/h1>/);
  assert.match(result.html, /<p class="lo-copy">Manual slides\.<\/p>/);
  assert.equal((result.html.match(/<h1\b/g) || []).length, 1);
  assert.equal((result.html.match(/<h2\b/g) || []).length, 3);

  const anchors = slides.map((_, index) => ws12.heroSlideAnchorId(context.instanceId, index));
  assert.equal(new Set(anchors).size, 3);
  assert.ok(!anchors.includes(context.instanceId));
  for (const [index, anchor] of anchors.entries()) {
    assert.match(anchor, /^lo-[a-f0-9]{12}$/);
    assert.ok(result.html.includes('id="' + anchor + '"'));
    assert.ok(result.html.includes('href="#' + anchor + '">Slide ' + String(index + 1).padStart(2, '0') + '</a>'));
  }
  assert.match(result.html, /<nav class="lo-actions" aria-label="Hero slide controls">/);
  assert.ok(result.html.includes('<a class="lo-action" href="#' + anchors[1] + '">Next slide</a>'));
  assert.ok(result.html.includes('<a class="lo-action" href="#' + anchors[0] + '">Previous slide</a>'));
  assert.equal(mediaCalls.length, 3);
  assert.deepEqual(mediaCalls.map(call => call.alt), slides.map(slide => slide.alt));
  assert.deepEqual(mediaCalls.map(call => call.label), ['Slide 01', 'Slide 02', 'Slide 03']);
  assert.doesNotMatch(result.html, /autoplay|>Pause<|>Play<|aria-pressed|tabindex/i);
  assert.ok(!result.html.includes('<script'));
  assertAllowedClasses(result.html);

  const fallbackHeading = ws12.renderHeroSlider(baseContext({
    props: { slides: slides.slice(0, 2) },
    media: () => '<div class="lo-stack"></div>'
  }));
  assert.match(fallbackHeading.html, /<h1 class="lo-heading">Measure<\/h1>/);
  assert.equal((fallbackHeading.html.match(/<h1\b/g) || []).length, 1);

  for (const bad of [
    { slides: slides.slice(0, 1) },
    { slides: [...slides, ...slides].slice(0, 5) },
    { slides: [{ title: 'No alt', body: 'Body' }, slides[1]] },
    { slides: [{ title: 'No body', alt: 'Alt' }, slides[1]] },
    { slides: [{ body: 'No title', alt: 'Alt' }, slides[1]] }
  ]) {
    assert.throws(
      () => ws12.renderHeroSlider(baseContext({ props: bad, media: () => '' })),
      error => ['slides_required', 'text_required', 'not_text', 'alt_required', 'title_required', 'body_required'].includes(error.code) ||
        /Invalid text/.test(error.message)
    );
  }

  assert.throws(() => ws12.heroSlideAnchorId('bad-id', 0), error => error.code === 'invalid_instance_id');
  assert.equal(ws12.heroSlideAnchorId('lo-0123456789ab', 0), anchors[0]);
  assert.notEqual(ws12.heroSlideAnchorId('lo-0123456789ab', 0), ws12.heroSlideAnchorId('lo-0123456789ab', 1));
});

test('WS12 renderer registry resolves only WS12 overrides and refuses out-of-scope ids', () => {
  assert.deepEqual(ws12.WS12_RENDERER_IDS, ws12.WS12_VARIANT_IDS);
  const custom = () => ({ tag: 'section', classes: ['lo-section'], html: '<h1 class="lo-heading">X</h1>' });
  const resolved = ws12.resolveRendererRegistry({ 'hero.slider': custom });
  assert.equal(resolved['hero.slider'], custom);
  assert.equal(resolved['navigation.centered'], ws12.WS12_RENDERERS['navigation.centered']);
  assert.ok(Object.isFrozen(resolved));
  assert.throws(() => ws12.resolveRendererRegistry('nope'), /Map or plain object/);
  assert.throws(() => ws12.resolveRendererRegistry({ 'hero.slider': 'nope' }), /must be a function/);
  assert.throws(
    () => ws12.resolveRendererRegistry({ 'hero.split': custom }),
    /outside the WS12 variant scope/
  );
});
