// WS16 renderer unit tests: accessible people/editorial markup, bounded
// collections, media attribution frames, validated internal links only and
// breadcrumb/heading coordination (hub #313, work thread #360).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws16 from '../../src/ws16-people/index.mjs';
import { ALLOWED_CLASSES, validateClassTokens } from '../../../../src/ws3-define/index.mjs';
import { renderMedia } from '../../design-system/index.mjs';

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
  const mediaCalls = [];
  return {
    mediaCalls,
    normalized: {
      name: 'Alder & Rye',
      tagline: 'Slow meals, baked in the neighborhood',
      about: 'A fictional neighborhood bakery.',
      contactEmail: 'hello@alder-rye.example'
    },
    props: {},
    page: 'index',
    layout: 'multi-page',
    metadata: { heading: 'Alder & Rye | Slow meals, baked in the neighborhood' },
    pages: [
      { page: 'index', path: 'public/index.html', urlPath: '/' },
      { page: 'about', path: 'public/about/index.html', urlPath: '/about/' },
      { page: 'services', path: 'public/services/index.html', urlPath: '/services/' },
      { page: 'contact', path: 'public/contact/index.html', urlPath: '/contact/' }
    ],
    navPages: [
      { page: 'index', label: 'Home', href: '/' },
      { page: 'about', label: 'About', href: '/about/' },
      { page: 'services', label: 'Services', href: '/services/' },
      { page: 'contact', label: 'Contact', href: '/contact/' }
    ],
    media(options) {
      mediaCalls.push(options);
      return renderMedia(options);
    },
    ...overrides
  };
}

test('team.people-grid renders responsive cards with portrait frames, attribution and no invented links', () => {
  const context = baseContext({
    props: {
      heading: 'Meet the studio',
      intro: 'A fictional fixture team.',
      items: [
        {
          name: 'Mara Ellison',
          role: 'Fixture baker',
          bio: 'Leads the morning fixture bake.',
          alt: 'Warm illustrated portrait panel for fixture baker Mara Ellison',
          attribution: 'Fixture Studio portrait frame',
          rights: 'owned'
        },
        {
          name: 'Theo Park',
          role: 'Fixture counter lead',
          alt: 'Soft illustrated portrait panel for fixture counter lead Theo Park',
          rights: 'permission-granted'
        }
      ]
    }
  });
  const result = ws16.renderTeamPeopleGrid(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Meet the studio<\/h2>/);
  assert.match(result.html, /A fictional fixture team\./);
  assert.equal((result.html.match(/<article class="lo-card">/g) || []).length, 2);
  assert.match(result.html, /<h3 class="lo-heading">Mara Ellison<\/h3>/);
  assert.match(result.html, /<span class="lo-eyebrow">Fixture baker<\/span>/);
  assert.match(result.html, /role="region" aria-label="Warm illustrated portrait panel for fixture baker Mara Ellison"/);
  assert.match(result.html, /Fixture Studio portrait frame/);
  assert.equal(context.mediaCalls.length, 2);
  assert.deepEqual(context.mediaCalls[0], {
    alt: 'Warm illustrated portrait panel for fixture baker Mara Ellison',
    attribution: 'Fixture Studio portrait frame',
    rights: 'owned',
    caption: 'Fixture Studio portrait frame'
  });
  assert.equal(context.mediaCalls[1].caption, undefined, 'blank attribution emits no caption');
  assert.equal(/<a\s/.test(result.html), false, 'people cards emit no social or contact links');
  assert.equal(result.html.includes('<img'), false);
  assert.equal(result.html.includes('http'), false);
  assertAllowedClasses(result.html);

  const defaults = ws16.renderTeamPeopleGrid(baseContext({ props: { items: [{ name: 'A', role: 'B', alt: 'C' }] } }));
  assert.match(defaults.html, /<h2 class="lo-heading">People<\/h2>/);
  const empty = ws16.renderTeamPeopleGrid(baseContext({ props: { items: [] } }));
  assert.match(empty.html, /not available yet/, 'empty collection never invents people');
});

test('team.featured-person renders a split profile and omits empty highlights', () => {
  const context = baseContext({
    props: {
      heading: 'A closer look',
      name: 'Mara Ellison',
      role: 'Fixture founder',
      bio: 'A fictional biography for the featured fixture profile.',
      alt: 'Editorial illustrated portrait panel for fixture founder Mara Ellison',
      attribution: 'Fixture Studio portrait frame',
      rights: 'owned',
      highlights: ['Fixture highlight one', 'Fixture highlight two']
    }
  });
  const result = ws16.renderTeamFeaturedPerson(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">A closer look<\/h2>/);
  assert.match(result.html, /<div class="lo-columns">/);
  assert.match(result.html, /<h3 class="lo-heading">Mara Ellison<\/h3>/);
  assert.match(result.html, /<span class="lo-eyebrow">Fixture founder<\/span>/);
  assert.match(result.html, /<p class="lo-prose">A fictional biography for the featured fixture profile\.<\/p>/);
  assert.match(result.html, /<ul class="lo-list"><li>Fixture highlight one<\/li><li>Fixture highlight two<\/li><\/ul>/);
  assert.match(result.html, /role="region" aria-label="Editorial illustrated portrait panel for fixture founder Mara Ellison"/);
  assert.equal((result.html.match(/<article/g) || []).length, 0, 'featured person is not a grid of cards');
  assertAllowedClasses(result.html);

  const noHighlights = ws16.renderTeamFeaturedPerson(baseContext({
    props: {
      name: 'Sample Lead',
      role: 'Fixture lead',
      bio: 'A fictional biography without highlights.',
      alt: 'Structured portrait panel for Sample Lead',
      highlights: []
    }
  }));
  assert.match(noHighlights.html, /<h2 class="lo-heading">Featured person<\/h2>/);
  assert.ok(!noHighlights.html.includes('<ul'), 'empty highlights omit the list');
  assert.ok(!/<a\s/.test(noHighlights.html), 'featured person emits no links');
});

for (const render of [ws16.renderBlogArticleGrid, ws16.renderBlogArticleList]) {
  test('F-002 respects emitted routes in ' + render.name, () => {
    const props = { items: [{ title: 'Studio notes', summary: 'An update', alt: 'Studio', href: '/about/' }] };
    const single = render(baseContext({ props, layout: 'single-page' })).html;
    const multi = render(baseContext({ props, layout: 'multi-page' })).html;
    assert.match(single, /<h3[^>]*>Studio notes<\/h3>/);
    assert.doesNotMatch(single, /<a\s/);
    assert.match(multi, /<a [^>]*href="\/about\/">Studio notes<\/a>/);
  });
}

test('blog.article-grid renders cards with metadata, frames and only validated internal links', () => {
  const context = baseContext({
    props: {
      heading: 'Notes from the counter',
      intro: 'Fictional fixture articles.',
      items: [
        {
          title: 'A fixture morning bake',
          summary: 'A short fictional note about the morning routine.',
          category: 'Fixture journal',
          date: '2026-02-02',
          readTime: '3 min read',
          alt: 'Warm illustrated article frame for the fixture morning bake',
          href: '/about/',
          linkLabel: 'Read the fixture morning note',
          attribution: 'Fixture Studio article frame',
          rights: 'owned'
        },
        {
          title: 'Plain heading fixture',
          summary: 'This fictional fixture article has no supplied destination.',
          alt: 'Mineral illustrated article frame with no link destination'
        }
      ]
    }
  });
  const result = ws16.renderBlogArticleGrid(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Notes from the counter<\/h2>/);
  assert.equal((result.html.match(/<article class="lo-card">/g) || []).length, 2);
  assert.match(result.html, /<h3 class="lo-heading">A fixture morning bake<\/h3>/);
  assert.match(result.html, /Fixture journal · 2026-02-02 · 3 min read/);
  assert.match(result.html, /role="region" aria-label="Warm illustrated article frame for the fixture morning bake"/);
  assert.match(result.html, /Fixture Studio article frame/);
  assert.equal((result.html.match(/<a class="lo-action" href="\/about\/">Read the fixture morning note<\/a>/g) || []).length, 1);
  assert.match(result.html, /<h3 class="lo-heading">Plain heading fixture<\/h3>/);
  assert.equal((result.html.match(/<a /g) || []).length, 1, 'only the item with a supplied href emits an anchor');
  assert.equal(context.mediaCalls.length, 2);
  assertAllowedClasses(result.html);

  // Renderer-level defensive refusal of external, malformed or asset targets.
  for (const href of ['//example.com/x', 'https://example.com/x', 'mailto:hello@example.com', '/assets/x.png', '/about/?q=1', '#fragment']) {
    const refused = ws16.renderBlogArticleGrid(baseContext({
      props: {
        items: [{ title: 'T', summary: 'S', alt: 'A', href, linkLabel: 'Read' }]
      }
    }));
    assert.ok(!/<a\s/.test(refused.html), 'unsafe href must not emit an anchor: ' + href);
  }

  const defaults = ws16.renderBlogArticleGrid(baseContext({
    props: { items: [{ title: 'T', summary: 'S', alt: 'A' }] }
  }));
  assert.match(defaults.html, /<h2 class="lo-heading">Articles<\/h2>/);
  const empty = ws16.renderBlogArticleGrid(baseContext({ props: { items: [] } }));
  assert.match(empty.html, /not available yet/);
});

test('blog.article-list renders a single-column editorial list with no media frames', () => {
  const context = baseContext({
    props: {
      heading: 'Editorial index',
      items: [
        {
          title: 'Fixture list entry one',
          summary: 'A fictional fixture list entry.',
          date: '2026-02-04',
          category: 'Fixture notes',
          author: 'Fixture Author',
          href: '/services/',
          linkLabel: 'Read fixture entry one'
        },
        {
          title: 'Fixture list entry two',
          summary: 'A second fictional fixture entry without a destination.',
          author: 'Fixture Author'
        }
      ]
    }
  });
  const result = ws16.renderBlogArticleList(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<h2 class="lo-heading">Editorial index<\/h2>/);
  assert.match(result.html, /<div class="lo-stack"><article class="lo-stack">/);
  assert.equal((result.html.match(/<article class="lo-stack">/g) || []).length, 2);
  assert.match(result.html, /<h3 class="lo-heading">Fixture list entry one<\/h3>/);
  assert.match(result.html, /2026-02-04 · Fixture notes · Fixture Author/);
  assert.match(result.html, /href="\/services\/">Read fixture entry one<\/a>/);
  assert.match(result.html, /<h3 class="lo-heading">Fixture list entry two<\/h3>/);
  assert.equal((result.html.match(/<a /g) || []).length, 1);
  assert.equal(result.html.includes('role="region"'), false, 'article-list emits no media frames');
  assert.equal(result.html.includes('<div class="lo-panel"'), false);
  assertAllowedClasses(result.html);

  const defaults = ws16.renderBlogArticleList(baseContext({
    props: { items: [{ title: 'T', summary: 'S' }] }
  }));
  assert.match(defaults.html, /<h2 class="lo-heading">Articles<\/h2>/);
  assert.ok(!/<a\s/.test(defaults.html));
});

test('breadcrumb-banner derives breadcrumbs from emitted pages and coordinates the single page heading', () => {
  const context = baseContext({
    page: 'about',
    hasHero: false,
    ownsH1: true,
    props: {
      eyebrow: 'Fixture about',
      heading: 'Inside the fixture bakery',
      intro: 'A fictional introduction.',
      bannerLabel: 'Fixture panel',
      bannerAlt: 'Warm editorial fixture panel for the about page'
    }
  });
  const result = ws16.renderBreadcrumbBanner(context);
  assert.equal(result.tag, 'section');
  assert.deepEqual(result.classes, ['lo-section']);
  assert.match(result.html, /<nav class="lo-nav" aria-label="Breadcrumb"><ul class="lo-list">/);
  assert.match(result.html, /<li><a href="\/">Home<\/a><\/li>/);
  assert.match(result.html, /<li><span aria-current="page">About<\/span><\/li>/);
  assert.equal((result.html.match(/<h1\b/g) || []).length, 1);
  assert.match(result.html, /<h1 class="lo-heading">Inside the fixture bakery<\/h1>/);
  assert.match(result.html, /<span class="lo-eyebrow">Fixture about<\/span>/);
  assert.match(result.html, /role="region" aria-label="Warm editorial fixture panel for the about page"/);
  assert.match(result.html, /<span class="lo-eyebrow">Fixture panel<\/span>/);
  assert.equal(context.mediaCalls.length, 1);
  assertAllowedClasses(result.html);

  const withHero = ws16.renderBreadcrumbBanner(baseContext({
    page: 'index',
    hasHero: true,
    ownsH1: false,
    props: { heading: 'Index introduction', intro: 'Keeps the hero h1.' }
  }));
  assert.match(withHero.html, /<h2 class="lo-heading">Index introduction<\/h2>/);
  assert.equal((withHero.html.match(/<h1\b/g) || []).length, 0);
  assert.match(withHero.html, /<li><span aria-current="page">Home<\/span><\/li>/);
  assert.equal((withHero.html.match(/<li>/g) || []).length, 1, 'home page has no duplicate parent crumb');

  const noAltContext = baseContext({
    page: 'services',
    hasHero: false,
    ownsH1: true,
    props: {
      heading: 'Fixture menu notes',
      bannerLabel: 'Omitted fixture panel'
    }
  });
  const labelWithoutAlt = ws16.renderBreadcrumbBanner(noAltContext);
  assert.match(labelWithoutAlt.html, /aria-label="Breadcrumb"/);
  assert.ok(!labelWithoutAlt.html.includes('role="region"'), 'bannerLabel without bannerAlt renders no frame');
  assert.equal(noAltContext.mediaCalls.length, 0);
});

test('WS16 renderer registry merges built-ins and WS16 variants and validates override maps', () => {
  assert.deepEqual(ws16.WS16_RENDERER_IDS, ws16.WS16_MODULE_IDS);
  assert.equal(ws16.WS16_DEFAULT_RENDERER_IDS.length, 19);
  for (const id of ws16.WS16_MODULE_IDS) {
    assert.equal(typeof ws16.WS16_DEFAULT_RENDERERS[id], 'function');
  }
  assert.equal(typeof ws16.WS16_DEFAULT_RENDERERS['header.centered'], 'function');
  const custom = () => ({ tag: 'section', classes: ['lo-section'], html: '<h2 class="lo-heading">X</h2>' });
  const resolved = ws16.resolveRendererRegistry({ 'team.people-grid': custom });
  assert.equal(resolved['team.people-grid'], custom);
  assert.equal(resolved['blog.article-list'], ws16.WS16_MODULE_RENDERERS['blog.article-list']);
  assert.ok(Object.isFrozen(resolved));
  assert.throws(() => ws16.resolveRendererRegistry('nope'), /Map or plain object/);
  assert.throws(() => ws16.resolveRendererRegistry({ 'team.people-grid': 'nope' }), /non-empty module id to a function/);
});
