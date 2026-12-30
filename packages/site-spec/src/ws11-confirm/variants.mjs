// WS11 planned M3 variant design specs and 35-variant catalog completion matrix
// (hub #313). Pure ESM: no Node built-ins, filesystem, network or callbacks.

import {
  MODULE_ID_PATTERN,
  MODULE_FAMILY_PATTERN
} from '../../../../src/ws2-define/index.mjs';
import {
  WS11_APPEARANCE_DIRECTION,
  WS11_COMMON_STREAM_RULES,
  WS11_FOUNDATION_EXPECTATIONS,
  WS11_FOUNDATION_VARIANT_COUNT,
  WS11_FOUNDATION_VARIANT_IDS,
  WS11_MATRIX_SCHEMA,
  WS11_MATRIX_VERSION,
  WS11_PLANNED_VARIANT_COUNT,
  WS11_STREAM_ACCEPTANCE,
  WS11_STREAM_PATHS,
  WS11_STREAM_ORDER,
  WS11_TOTAL_FAMILY_COUNT,
  WS11_TOTAL_VARIANT_COUNT
} from './contract.mjs';

const FIELD_TYPES = new Set([
  'text',
  'textArray',
  'email',
  'contactForm',
  'boolean',
  'enum',
  'objectList'
]);

const TEXT = (maxChars, extra = {}) => Object.freeze({ type: 'text', maxChars, ...extra });
const REQUIRED_TEXT = (maxChars, extra = {}) => Object.freeze({ type: 'text', required: true, minChars: 1, maxChars, ...extra });
const OPTIONAL_TEXT = (maxChars, extra = {}) => Object.freeze({ type: 'text', allowEmpty: true, maxChars, ...extra });
const OBJECT_LIST = (minItems, maxItems, itemCodePrefix, fields, extra = {}) => Object.freeze({
  type: 'objectList',
  required: true,
  minItems,
  maxItems,
  itemCodePrefix,
  fields,
  ...extra
});
const TEXT_ARRAY = (minItems, maxItems, itemMaxChars, extra = {}) => Object.freeze({
  type: 'textArray',
  required: true,
  minItems,
  maxItems,
  itemMinChars: 1,
  itemMaxChars,
  ...extra
});
const ENUM = (values, extra = {}) => Object.freeze({ type: 'enum', required: true, values, ...extra });

const RIGHTS_VALUES = Object.freeze(['owned', 'licensed', 'permission-granted']);
const SPEC_BOUND_NAME = Object.freeze({
  name: REQUIRED_TEXT(80, { source: 'spec.name' })
});

function defineVariant(spec) {
  return Object.freeze({
    ...spec,
    requiredContentFields: Object.freeze([...(spec.requiredContentFields ?? [])]),
    bindings: Object.freeze([...spec.bindings]),
    fields: Object.freeze({ ...spec.fields }),
    requirements: Object.freeze([...spec.requirements]),
    prohibited: Object.freeze([...spec.prohibited]),
    tests: Object.freeze([...spec.tests]),
    appearance: Object.freeze({ ...spec.appearance }),
    media: Object.freeze({ ...spec.media })
  });
}

export const WS11_PLANNED_VARIANTS = Object.freeze([
  defineVariant({
    id: 'navigation.centered',
    family: 'navigation',
    variant: 'centered',
    streamId: 'WS12',
    kind: 'shell',
    shellSlot: 'header',
    order: 'first',
    label: 'Centered navigation',
    summary: 'Centered brand above balanced inline route/section links with a calm current-page state.',
    propsMode: 'spec-bound',
    requiredContentFields: [],
    bindings: ['name'],
    fields: SPEC_BOUND_NAME,
    layout: 'Header landmark with brand centered on the top row and evenly balanced navigation links beneath on medium/wide screens; mobile stacks brand and a native disclosure menu.',
    behavior: 'Links derive from emitted routes and section anchors only; the current page link carries aria-current="page". Mobile uses a native details/summary disclosure or wrapped links with no script, hover-only open state or focus trap.',
    accessibility: 'Skip link precedes the banner; nav landmark has aria-label="Main navigation"; all links are focusable with focus.ring outlines and >=44px targets; closed disclosure keeps its summary keyboard operable.',
    appearance: {
      fieldnote: 'Bookish centered masthead with generous vertical breathing room, soft rule below the brand and serif display name.',
      signal: 'Precise centered wordmark with mono uppercase nav labels, tight tracking and a crisp hairline divider.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Responsive mobile navigation without script or hover-only controls.', 'Validated route/section destinations with current-page state.'],
    prohibited: ['Scripted hamburger menus', 'Focus traps', 'Hover-only menus', 'Unvalidated or invented routes'],
    tests: ['Both presets render with aria-current on the current page.', 'Mobile disclosure summary toggles by Enter/Space.', 'All navigation targets pass WS5 link validation.']
  }),
  defineVariant({
    id: 'navigation.overlay',
    family: 'navigation',
    variant: 'overlay',
    streamId: 'WS12',
    kind: 'shell',
    shellSlot: 'header',
    order: 'first',
    label: 'Overlay navigation',
    summary: 'Brand-led header with a native disclosure panel that overlays the page on mobile and opens inline on wide screens.',
    propsMode: 'spec-bound',
    requiredContentFields: [],
    bindings: ['name'],
    fields: SPEC_BOUND_NAME,
    layout: 'Single-row header bar with brand and inline nav on desktop; below 720px the nav becomes an overlay panel anchored under the header using native details/summary.',
    behavior: 'The overlay is not modal, does not trap focus and closes when the disclosure is toggled; anchors close the panel on navigation via normal page load. No animation is required; any transition is short and removed under reduced motion.',
    accessibility: 'The summary has an accessible name such as Menu, expands natively for assistive technology and keyboard, links keep visible focus rings and >=44px targets; overlay panel remains in document order after the summary.',
    appearance: {
      fieldnote: 'Paper-toned overlay sheet with a soft border, serif brand and calm stacked link list.',
      signal: 'Mineral overlay panel with a crisp edge, mono labels, compact rows and direct contrast.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Responsive mobile navigation with native keyboard semantics.', 'Overlay panel must not use hover-only opening, forced motion or focus trapping.'],
    prohibited: ['Modal focus traps', 'Scripted overlay', 'Autoplay or looping overlay motion', 'Arbitrary link URLs'],
    tests: ['Keyboard Enter/Space toggles the native disclosure and exposes all links.', 'Reduced motion removes overlay transitions.', 'No horizontal overflow at 375/768/1440.']
  }),
  defineVariant({
    id: 'footer.multi-column',
    family: 'footer',
    variant: 'multi-column',
    streamId: 'WS12',
    kind: 'shell',
    shellSlot: 'footer',
    order: 'last',
    label: 'Multi-column footer',
    summary: 'Footer with brand block and grouped columns of validated route, section and contact actions.',
    propsMode: 'spec-bound',
    requiredContentFields: [],
    bindings: ['name'],
    fields: SPEC_BOUND_NAME,
    layout: 'Brand block plus two or three columns on wide screens derived from emitted routes, page sections and optional contact destination; stacks to a single column on narrow screens.',
    behavior: 'Column links are limited to emitted routes, section anchors and validated contactEmail; empty groups are omitted rather than filled with invented links.',
    accessibility: 'Contentinfo landmark, labeled groups, inverse-surface focus rings at >=4.5:1, >=44px targets and readable source order.',
    appearance: {
      fieldnote: 'Warm paper footer with serif brand lead, quiet column rules and generous spacing.',
      signal: 'Compact mineral footer with mono column labels, tight row rhythm and crisp separators.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Columns show only validated destinations and omit empty groups.', 'Responsive stacking with accessible inverse-surface focus.'],
    prohibited: ['Invented link labels or URLs', 'Placeholder social icons', 'Remote assets'],
    tests: ['Empty route/section/contact groups do not render.', 'Inverse footer focus ring passes contrast in both presets/modes.', 'Multi-column desktop stacks cleanly on mobile.']
  }),
  defineVariant({
    id: 'hero.centered',
    family: 'hero',
    variant: 'centered',
    streamId: 'WS12',
    kind: 'content',
    shellSlot: null,
    order: 'first-content',
    label: 'Centered hero',
    summary: 'Centered typographic hero statement with balanced measures and an optional local CSS-only visual band.',
    propsMode: 'spec-bound',
    requiredContentFields: [],
    bindings: ['name', 'tagline', 'about'],
    fields: {
      name: REQUIRED_TEXT(80, { source: 'spec.name' }),
      tagline: OPTIONAL_TEXT(140, { source: 'spec.tagline' }),
      about: OPTIONAL_TEXT(650, { source: 'spec.about' })
    },
    layout: 'One centered h1 with measured tagline/about copy and optional CSS-only media band beneath; max prose measure keeps reading comfortable.',
    behavior: 'Static section only; no slider, parallax or scroll animation. First content module and only h1 on the page.',
    accessibility: 'Single h1, centered text wraps without overflow, optional media frame is labelled by validated alt text from the business name, reduced motion has nothing to disable.',
    appearance: {
      fieldnote: 'Editorial centered title page with serif display scale, warm paper field and soft frame.',
      signal: 'Compact centered title block with geometric display type, mono eyebrow and crisp mineral panel.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: false },
    requirements: ['One h1 and first-content order.', 'Centered composition distinct from split hero.'],
    prohibited: ['Second h1', 'Forced animation', 'Remote hero image'],
    tests: ['Valid text renders escaped h1/tagline/about.', 'Media frame records remote false/src null.', 'Empty tagline/about apply validated defaults or omit safely.']
  }),
  defineVariant({
    id: 'hero.slider',
    family: 'hero',
    variant: 'slider',
    streamId: 'WS12',
    kind: 'content',
    shellSlot: null,
    order: 'first-content',
    label: 'Manual hero slider',
    summary: 'Keyboard-operable hero slider with manual slide controls, one h1 and zero autoplay or forced motion.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'slides'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      slides: OBJECT_LIST(2, 4, 'slide', {
        title: REQUIRED_TEXT(100),
        body: REQUIRED_TEXT(260),
        alt: REQUIRED_TEXT(120)
      })
    },
    layout: 'First content module with one h1 heading (or first slide title fallback), horizontal scroll-snap slide track, visible slide-jump links and previous/next anchor controls; slides remain fully readable in document order.',
    behavior: 'Manual-only: never autoplays, never loops or advances by timer. Visible anchor controls move between slides and are keyboard focusable; reduced motion disables smooth scrolling and transitions. No fake pause button is emitted because there is no autonomous motion to pause; any future owner-approved autoplay must add a real keyboard pause control first.',
    accessibility: 'One h1; each slide is a labeled region with visible heading/copy and CSS-only media frame using required alt; controls are native links/buttons with accessible names, focus rings and >=44px targets; all slides exist in DOM without script.',
    appearance: {
      fieldnote: 'Editorial slide cards with serif titles, paper panels and soft numbered jump links.',
      signal: 'Technical carousel rail with geometric titles, mono slide indices and crisp snap panels.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: false },
    requirements: ['Keyboard operable slide controls.', 'Accessible pause and no forced motion: manual-only with no autoplay; no fake pause control.', 'Typed 2-4 slides with required alt text.'],
    prohibited: ['Autoplay', 'Timer-driven advancement', 'Looping animation', 'Fake pause/play control', 'Slide content hidden without script'],
    tests: ['2-4 slides validate; 1 or 5 slides refused.', 'Keyboard controls are focusable and target slide anchors.', 'Reduced motion CSS is present; no animation or autoplay rules exist.']
  }),
  defineVariant({
    id: 'about.editorial',
    family: 'about',
    variant: 'editorial',
    streamId: 'WS13',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Editorial about',
    summary: 'Magazine-style about story with measured prose, quiet rules and a local CSS-only editorial frame.',
    propsMode: 'spec-bound',
    requiredContentFields: [],
    bindings: ['name', 'about'],
    fields: {
      name: REQUIRED_TEXT(80, { source: 'spec.name' }),
      about: OPTIONAL_TEXT(650, { source: 'spec.about' })
    },
    layout: 'Two-column editorial spread on wide screens with large serif/display lead, measured prose columns and a slim local CSS-only visual rail; collapses to one column on narrow screens.',
    behavior: 'Static narrative; no invented pull quotes, statistics or founder facts. Uses only validated spec.name and spec.about.',
    accessibility: 'Section h2, readable prose measure, logical reading order, labelled CSS-only media frame and no layout overflow.',
    appearance: {
      fieldnote: 'Print-inspired warm spread with serif lead, soft rules and generous margins.',
      signal: 'Structured studio profile with geometric lead, mono side label and crisp column dividers.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: false },
    requirements: ['Original editorial layout distinct from split-story.', 'No invented business claims or quotes.'],
    prohibited: ['Fabricated quotes', 'Fabricated statistics', 'Remote imagery', 'Raw HTML in about copy'],
    tests: ['Renders only validated name/about.', 'Escapes unsafe copy and rejects markup.', 'Stacks without horizontal overflow on narrow viewports.']
  }),
  defineVariant({
    id: 'services.image-grid',
    family: 'services',
    variant: 'image-grid',
    streamId: 'WS13',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Image grid services',
    summary: 'Responsive service cards pairing each validated service with a CSS-only local media frame and numbered badge.',
    propsMode: 'spec-bound',
    requiredContentFields: ['services'],
    bindings: ['services'],
    fields: {
      services: TEXT_ARRAY(1, 6, 85, { source: 'spec.services' })
    },
    layout: 'One to six cards in a single mobile column, two columns at 720px and three at 1024px; each card has a CSS-only local frame with descriptive alt, number badge and service title.',
    behavior: 'Requires at least one validated spec service; no remote or uploaded images; media frames are recorded as local CSS-only assets.',
    accessibility: 'Section h2, card headings h3, each frame role=region labelled by service-derived alt text, >=44px targets where actions exist and no forced motion.',
    appearance: {
      fieldnote: 'Tactile card deck with soft rounded frames, serif service names and numbered paper badges.',
      signal: 'Tight technical grid with crisp bordered frames, mono indices and geometric titles.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: false },
    requirements: ['Requires spec.services 1-6.', 'Each service gets accessible CSS-only frame alt text; no remote assets.'],
    prohibited: ['Remote images', 'Image-only meaning without text', 'Invented service descriptions'],
    tests: ['Missing services is refused.', '1-6 services render; >6 or blank item refused.', 'Local asset record has remote false, src null and file null.']
  }),
  defineVariant({
    id: 'services.list',
    family: 'services',
    variant: 'list',
    streamId: 'WS13',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Editorial service list',
    summary: 'Numbered editorial service rows with wide rules and generous spacing, distinct from icon and image grids.',
    propsMode: 'spec-bound',
    requiredContentFields: ['services'],
    bindings: ['services'],
    fields: {
      services: TEXT_ARRAY(1, 6, 85, { source: 'spec.services' })
    },
    layout: 'Ordered vertical rows on all breakpoints with large index markers, service title and hairline dividers; no cards or media frames.',
    behavior: 'Renders validated spec.services in order; no invented descriptions, prices or durations.',
    accessibility: 'Section h2 followed by an ordered-list-like sequence (list semantics), readable order, touch-safe spacing and no motion.',
    appearance: {
      fieldnote: 'Bookish contents-page rows with serif titles, generous leading and soft rules.',
      signal: 'Compact spec-sheet rows with mono numbers, tight dividers and geometric labels.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Requires spec.services 1-6.', 'Editorial row layout distinct from grids.'],
    prohibited: ['Invented descriptions', 'Card grid duplication', 'Remote assets'],
    tests: ['Renders 1-6 rows in spec order.', 'Rejects empty services and unsafe item copy.', 'Uses list semantics and no media frames.']
  }),
  defineVariant({
    id: 'features.card-grid',
    family: 'features',
    variant: 'card-grid',
    streamId: 'WS13',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Feature card grid',
    summary: 'Uniform feature cards with eyebrow, title and copy built from typed repeatable feature items.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 6, 'feature', {
        eyebrow: OPTIONAL_TEXT(40),
        title: REQUIRED_TEXT(80),
        description: REQUIRED_TEXT(240)
      })
    },
    layout: 'Section heading and optional intro above a responsive 1/2/3-column card grid; each card shows optional eyebrow, h3 title and description.',
    behavior: 'Static cards built only from validated repeatable items; no icons as sole meaning, no invented feature claims.',
    accessibility: 'Section h2, card h3 headings, text-first reading order, no focusable decorative elements and no animation.',
    appearance: {
      fieldnote: 'Soft paper cards with serif card titles, warm eyebrow labels and calm gaps.',
      signal: 'Crisp mineral cards with mono eyebrows, tight title tracking and compact grid gap.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Typed 1-6 repeatable items with closed item fields.', 'No invented claims or icon-only meaning.'],
    prohibited: ['Unknown item fields', 'Icon-only cards', 'Fabricated metrics'],
    tests: ['Valid items render; empty/7 items/unknown item fields refused.', 'Escapes item text and headings.', 'Responsive columns without overflow.']
  }),
  defineVariant({
    id: 'features.alternating',
    family: 'features',
    variant: 'alternating',
    streamId: 'WS13',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Alternating feature rows',
    summary: 'Zebra rows pairing typed feature copy with CSS-only local media frames on alternating sides.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(2, 6, 'feature_row', {
        eyebrow: OPTIONAL_TEXT(40),
        title: REQUIRED_TEXT(80),
        description: REQUIRED_TEXT(240),
        alt: REQUIRED_TEXT(120)
      })
    },
    layout: 'Two to six stacked rows; each row pairs copy with a CSS-only local media frame using desktop alternating sides and mobile media-then-copy stacking without changing DOM order.',
    behavior: 'Static rows using only validated props; media frames local CSS-only with required alt; DOM reading order stays copy then media and is never reversed; no motion.',
    accessibility: 'Section h2, each row h3, DOM reading order stays copy then media, frame role=region labelled by required alt text, no overflow.',
    appearance: {
      fieldnote: 'Warm editorial spreads with soft framed panels, serif titles and generous row separation.',
      signal: 'Structured alternating bands with crisp frames, mono eyebrows and geometric titles.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: false },
    requirements: ['Typed 2-6 items each with required alt text.', 'Alternating layout persists in CSS layout only, never reversed DOM order.'],
    prohibited: ['Missing alt text', 'Order-changing CSS without semantic order', 'Remote media'],
    tests: ['2 items accepted; 1 or 7 refused; missing alt refused.', 'DOM order remains copy then media.', 'Local frame record remote false.']
  }),
  defineVariant({
    id: 'trust.logo-strip',
    family: 'trust',
    variant: 'logo-strip',
    streamId: 'WS14',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Trust logo strip',
    summary: 'Responsive strip of supplied client or partner names with explicit permission and alt metadata.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      items: OBJECT_LIST(1, 8, 'trust_logo', {
        label: REQUIRED_TEXT(60),
        alt: REQUIRED_TEXT(120),
        rights: ENUM(RIGHTS_VALUES)
      })
    },
    layout: 'Heading above a wrapping strip of equal-weight text wordmark panels in a responsive 2/4-column grid; CSS-only local frames, no images.',
    behavior: 'Displays only supplied names; never implies endorsement beyond the supplied item; permission enum must be explicit. No carousel or marquee motion.',
    accessibility: 'Section h2, each item labeled region with required alt, readable text names, no animation, wrapping without overflow.',
    appearance: {
      fieldnote: 'Quiet paper wordmark chips with soft edges and warm typography.',
      signal: 'Compact mineral wordmark tiles with mono labels and crisp borders.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['All items require label, alt and rights permission metadata.', 'No invented logos, endorsements or third-party brand imagery.'],
    prohibited: ['Marquee/autoplay motion', 'Unlicensed logos', 'Invented clients or endorsements', 'Remote image URLs'],
    tests: ['Missing rights or alt refused.', 'Renders 1-8 supplied labels only.', 'No external images or requests.']
  }),
  defineVariant({
    id: 'trust.credentials',
    family: 'trust',
    variant: 'credentials',
    streamId: 'WS14',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Credentials panel',
    summary: 'Responsive credential cards listing supplied title, issuer and optional year or note.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 6, 'credential', {
        title: REQUIRED_TEXT(100),
        issuer: REQUIRED_TEXT(100),
        year: OPTIONAL_TEXT(20),
        note: OPTIONAL_TEXT(200),
        alt: OPTIONAL_TEXT(120),
        rights: ENUM(RIGHTS_VALUES, { required: false })
      })
    },
    layout: 'Section heading, intro and responsive credential card grid; each card shows title, issuer, optional year/note and optional CSS-only seal frame with alt.',
    behavior: 'No verification badge or claim is generated automatically; supplied fields render verbatim and missing notes/years are omitted.',
    accessibility: 'Section h2, card h3 titles, readable issuer/year text, optional frame labeled by alt, no color-only status.',
    appearance: {
      fieldnote: 'Certificate-like paper cards with serif titles and quiet rules.',
      signal: 'Compact credential tiles with mono year badges and crisp borders.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['Renders only supplied credential fields; no invented certifications or verification seals.', 'Optional media frame requires alt and rights when present.'],
    prohibited: ['Fabricated certifications', 'Auto-generated trust badges', 'Unlicensed seals', 'Remote images'],
    tests: ['Missing required title/issuer refused.', 'Optional frame without alt or rights refused.', 'No invented verification text appears.']
  }),
  defineVariant({
    id: 'statistics.metrics-grid',
    family: 'statistics',
    variant: 'metrics-grid',
    streamId: 'WS14',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Metrics grid',
    summary: 'Static metric grid showing supplied values, labels and optional source context without animated counters.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 6, 'metric', {
        value: REQUIRED_TEXT(24),
        label: REQUIRED_TEXT(80),
        note: OPTIONAL_TEXT(140),
        source: OPTIONAL_TEXT(120)
      })
    },
    layout: 'Section heading and optional intro above a responsive 1/2/3-column metric grid; each cell presents value, label and optional note/source in reading order.',
    behavior: 'Values render verbatim; components never compute, round, convert, infer trends or animate counters. Missing notes/sources are omitted.',
    accessibility: 'Section h2, definition-like label/value pairing in reading order, no animation, no color-only meaning, no overflow.',
    appearance: {
      fieldnote: 'Editorial statistic blocks with large serif values, warm labels and hairline separators.',
      signal: 'Compact instrument grid with geometric numerals, mono labels and crisp panels.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Only supplied values/sources render; no animated counters or inferred trends.', 'Meaningful proof stays accurate to input with visible source/note text.'],
    prohibited: ['Animated count-up', 'Calculated or rounded values', 'Trend arrows not supplied', 'Fabricated sources'],
    tests: ['Supplied values render unchanged.', 'No animation or increment logic exists.', 'Empty items refused; 7 items refused.']
  }),
  defineVariant({
    id: 'gallery.project-showcase',
    family: 'gallery',
    variant: 'project-showcase',
    streamId: 'WS14',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Project showcase gallery',
    summary: 'Featured project showcase with one large CSS-only local frame above supporting frames, all with alt text and rights metadata.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      items: OBJECT_LIST(2, 6, 'showcase_item', {
        title: REQUIRED_TEXT(100),
        alt: REQUIRED_TEXT(120),
        label: OPTIONAL_TEXT(60),
        caption: OPTIONAL_TEXT(200),
        rights: ENUM(RIGHTS_VALUES)
      })
    },
    layout: 'First item spans the featured row on wide screens; remaining items form a supporting responsive grid; every item uses a CSS-only local frame with alt and caption.',
    behavior: 'No lightbox or scripted slideshow; frames are static local CSS-only and self-contained. Rights metadata is required per item.',
    accessibility: 'Section h2, each frame labeled region with required alt, captions associated with visible title, no focus-only hidden content, no overflow.',
    appearance: {
      fieldnote: 'Editorial portfolio spread with a large warm featured panel and soft supporting cards.',
      signal: 'Precise project sheet with a wide mineral hero panel and tight metadata grid.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['2-6 items with required alt and rights metadata.', 'Featured composition distinct from gallery.grid and no lightbox script.'],
    prohibited: ['Missing alt/rights', 'Lightbox script', 'Remote images', 'Invented project claims'],
    tests: ['2 items accepted; 1 or 7 refused; rights/alt required.', 'Featured first item spans desktop but stacks mobile.', 'All frames recorded local CSS-only.']
  }),
  defineVariant({
    id: 'projects.project-grid',
    family: 'projects',
    variant: 'project-grid',
    streamId: 'WS14',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Project grid',
    summary: 'Grid of project cards with CSS-only local media frames, supplied status and summary.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 6, 'project', {
        title: REQUIRED_TEXT(100),
        summary: REQUIRED_TEXT(240),
        alt: REQUIRED_TEXT(120),
        status: OPTIONAL_TEXT(60),
        rights: ENUM(RIGHTS_VALUES)
      })
    },
    layout: 'Responsive 1/2/3-column card grid; each card has a CSS-only local frame (required alt), h3 title, summary and optional status text.',
    behavior: 'Static cards with no fake links when no destination exists; titles are headings, not inert anchors. Rights metadata required for every media item.',
    accessibility: 'Section h2, card h3 headings, frame role=region with alt, status as visible text (not color-only), no overflow.',
    appearance: {
      fieldnote: 'Warm project cards with soft framed panels, serif titles and quiet status notes.',
      signal: 'Structured project tiles with crisp frames, mono status labels and compact copy.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['1-6 typed project items with alt and rights metadata.', 'No invented projects, links or status claims.'],
    prohibited: ['Empty or fake anchors', 'Missing alt/rights', 'Remote media', 'Fabricated status'],
    tests: ['Valid items render; missing alt/rights refused.', 'No anchors are emitted without validated destination.', 'Grid stacks cleanly mobile.']
  }),
  defineVariant({
    id: 'projects.progress-cards',
    family: 'projects',
    variant: 'progress-cards',
    streamId: 'WS14',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Progress cards',
    summary: 'Project progress cards showing supplied state and status label with an accurate static visual bar.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 6, 'progress_card', {
        title: REQUIRED_TEXT(100),
        progressState: ENUM(['planned', 'in-progress', 'complete', 'paused']),
        statusLabel: REQUIRED_TEXT(80),
        detail: OPTIONAL_TEXT(200),
        alt: OPTIONAL_TEXT(120),
        rights: ENUM(RIGHTS_VALUES, { required: false })
      })
    },
    layout: 'Responsive card stack with h3 title, visible status label, optional detail and a static CSS bar whose fill maps only to the supplied state enum; optional CSS-only media frame.',
    behavior: 'Progress maps strictly from the typed state enum (planned, in-progress, complete, paused) to fixed token-based bar widths; no arbitrary percentages, calculation, animation or inferred completion. Visible statusLabel always states the condition in text.',
    accessibility: 'The visible status label conveys all meaning; the bar is decorative CSS, never sole info; optional frame requires alt; reduced motion has nothing to animate; no fake ARIA progress values outside the WS3 allowlist.',
    appearance: {
      fieldnote: 'Soft project cards with quiet paper progress rules and serif titles.',
      signal: 'Compact status tiles with crisp segmented bars and mono state labels.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['Accurate progress comes only from supplied enum state and label; no invented percentages or animated bars.', 'Optional frame requires alt and rights when present.'],
    prohibited: ['Calculated completion percentages', 'Animated progress bars', 'Color-only status', 'Fabricated milestones'],
    tests: ['All four enum states render matching fixed CSS classes/styles and visible labels.', 'Invalid state refused.', 'No calculation or animated width properties exist.']
  }),
  defineVariant({
    id: 'testimonials.carousel',
    family: 'testimonials',
    variant: 'carousel',
    streamId: 'WS15',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Manual testimonial carousel',
    summary: 'Keyboard operable testimonial carousel with visible attribution, manual slide controls and no autoplay or forced motion.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      items: OBJECT_LIST(1, 8, 'testimonial', {
        quote: REQUIRED_TEXT(500),
        attribution: REQUIRED_TEXT(80),
        context: OPTIONAL_TEXT(100)
      })
    },
    layout: 'Quote cards in a horizontal scroll-snap track on wide screens with visible slide-jump links and previous/next controls; stacked readable list on narrow screens or when motion is reduced.',
    behavior: 'Manual-only, never autoplays or loops by timer; native anchor controls move between quotes, all quotes remain in the DOM and readable without script. No fake pause button is emitted because there is no autonomous motion to pause; future owner-approved autoplay must add a real keyboard pause control first.',
    accessibility: 'Section h2, each quote visible as text with attribution/context, controls are native links/buttons with accessible names, focus rings and >=44px targets, reduced motion disables smoothing.',
    appearance: {
      fieldnote: 'Editorial quote cards with serif quote text, warm paper surfaces and understated index links.',
      signal: 'Compact quote rail with geometric copy, mono attributions and crisp snap panels.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Keyboard-accessible manual controls with no forced motion or autoplay.', 'Never fabricate quotes; at least one complete validated quote required.'],
    prohibited: ['Autoplay', 'Fabricated testimonials', 'Fake pause/play control', 'Hidden unauthored quotes', 'Timer or loop animation'],
    tests: ['Quotes render with attribution; missing attribution refused.', 'Manual anchor controls are focusable and target quote anchors.', 'Reduced-motion and no-autoplay CSS verified.']
  }),
  defineVariant({
    id: 'cta.split',
    family: 'cta',
    variant: 'split',
    streamId: 'WS15',
    kind: 'content',
    shellSlot: null,
    order: 'after-hero-before-contact',
    label: 'Split call to action',
    summary: 'Two-column call-to-action with copy left and action panel right, using only a validated contact destination.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'description', 'actionLabel', 'eyebrow', 'contactEmail'],
    fields: {
      eyebrow: OPTIONAL_TEXT(40),
      heading: OPTIONAL_TEXT(120),
      description: OPTIONAL_TEXT(260),
      actionLabel: OPTIONAL_TEXT(60, { defaultValue: 'Get in touch' })
    },
    layout: 'Split band with heading/copy and optional eyebrow on one side and a compact action panel on the other; stacks vertically on narrow screens; distinct from full-width cta.banner.',
    behavior: 'Uses the validated contact destination (validated contactEmail or declared contact route) only; when no destination exists the action is omitted rather than invented. Order constraint after hero and before contact.',
    accessibility: 'Section h2, one action link with focus-visible ring and >=44px target, inverse/surface contrast pair passes WCAG, text wraps without overflow.',
    appearance: {
      fieldnote: 'Warm two-panel editorial invitation with serif heading, paper rule and soft action block.',
      signal: 'Structured split module with geometric headline, mono eyebrow and crisp action tile.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Order after hero and before contact.', 'Action only from validated destination; omit rather than invent.'],
    prohibited: ['Arbitrary URLs', 'Invented contact details', 'Multiple competing primary actions'],
    tests: ['No destination omits action entirely.', 'Order violation refused by validator.', 'Validated contactEmail produces safe mailto action.']
  }),
  defineVariant({
    id: 'pricing.plan-grid',
    family: 'pricing',
    variant: 'plan-grid',
    streamId: 'WS15',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Pricing plan grid',
    summary: 'Responsive plan grid with verbatim price, billing period, feature list and terms display.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'notice', 'plans', 'contactEmail'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      notice: OPTIONAL_TEXT(300),
      plans: OBJECT_LIST(1, 4, 'plan', {
        name: REQUIRED_TEXT(60),
        price: REQUIRED_TEXT(40),
        billingPeriod: REQUIRED_TEXT(40),
        description: OPTIONAL_TEXT(200),
        terms: REQUIRED_TEXT(200),
        features: TEXT_ARRAY(1, 8, 100),
        featured: Object.freeze({ type: 'boolean' }),
        actionLabel: OPTIONAL_TEXT(60)
      })
    },
    layout: 'One to four plan cards in responsive 1/2/4-column grid; each card shows plan name, verbatim price and billing period, description, feature list, required terms and optional action. A featured plan is marked with text, not color alone.',
    behavior: 'Displays every supplied price/billingPeriod/terms string verbatim; no currency conversion, discount math, hidden fee, comparison verdict or invented plan copy. Optional action uses only the validated contact destination; omitted when unavailable.',
    accessibility: 'Section h2, card h3 names, feature list semantics, terms visible in each card, focus-visible action rings and >=44px targets, no color-only featured state, no overflow.',
    appearance: {
      fieldnote: 'Editorial pricing columns with serif plan names, quiet rules and warm terms blocks.',
      signal: 'Compact technical plan tiles with geometric prices, mono billing labels and crisp feature lists.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Validated pricing and terms display: all price, billingPeriod and terms fields required and rendered verbatim.', 'No fabricated pricing math or hidden charges; optional action only via validated destination.'],
    prohibited: ['Computed currency conversion', 'Hidden fees or terms', 'Fake scarcity or comparison claims', 'Arbitrary action URLs', 'Color-only featured plan'],
    tests: ['1-4 plans accepted; required price/billingPeriod/terms/features enforced.', 'Unsafe price or terms text rejected.', 'Action omitted without contact destination; featured marker includes text.']
  }),
  defineVariant({
    id: 'contact.split-form',
    family: 'contact',
    variant: 'split-form',
    streamId: 'WS15',
    kind: 'content',
    shellSlot: null,
    order: 'last-content',
    label: 'Split contact form',
    summary: 'Split contact panel that renders a form only with a declared approved contact adapter and otherwise shows an honest unavailable state.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'note', 'submitLabel', 'name', 'contactEmail'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      note: OPTIONAL_TEXT(260),
      submitLabel: OPTIONAL_TEXT(60, { defaultValue: 'Send message' })
    },
    layout: 'Two-column split on wide screens with intro copy and contact guidance beside the form panel; stacks on mobile. Without an approved adapter the form panel is replaced by a visible unavailable notice and optional consented contact link.',
    behavior: 'Submits only when a declared approved contact adapter validated by the frozen contactForm contract (workerUrl plus Turnstile sitekey) is supplied; with no adapter the panel visibly states the online form is unavailable, optionally offering a consented validated contactEmail mailto link or the safe contact-on-request placeholder. Never emits a fake success message, hidden form action or unapproved endpoint.',
    accessibility: 'Section h2, visible form labels and required markers when form renders, focus rings and >=44px targets, status/error region role values only from WS3 allowlist, unavailable state is plain visible text, last-content order.',
    appearance: {
      fieldnote: 'Warm split contact letter with serif heading, paper form panel and soft input borders.',
      signal: 'Precise divided contact module with geometric heading, mono field labels and crisp form panel.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Contact submits only with a declared approved adapter; otherwise visibly unavailable or consented contact link; never fake successful submission.', 'Last-content order and no invented contact details.'],
    prohibited: ['Fake success message', 'Unapproved form action or endpoint', 'Hidden or disabled deceptive submit', 'Invented phone/address/email', 'Third-party analytics or scripts'],
    tests: ['No adapter renders unavailable notice and no form/action/success text.', 'Unapproved or malformed adapter refused.', 'Validated adapter renders form with approved workerUrl/sitekey; success copy never pre-rendered.']
  }),
  defineVariant({
    id: 'team.people-grid',
    family: 'team',
    variant: 'people-grid',
    streamId: 'WS16',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'People grid',
    summary: 'Responsive team grid with CSS-only portrait frames, names, roles and optional short bios.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 8, 'person', {
        name: REQUIRED_TEXT(80),
        role: REQUIRED_TEXT(80),
        bio: OPTIONAL_TEXT(260),
        alt: REQUIRED_TEXT(120)
      })
    },
    layout: 'Responsive 1/2/3/4-column team cards, each with a CSS-only local portrait frame (required alt), h3 name, role label and optional bio.',
    behavior: 'Static cards; no invented credentials, social links or contact details. Renders only supplied validated fields.',
    accessibility: 'Section h2, card h3 names, required alt on CSS-only frames, readable role/bio order, no overflow.',
    appearance: {
      fieldnote: 'Warm editorial team cards with soft portrait panels and serif names.',
      signal: 'Compact roster grid with crisp framed portraits, mono roles and geometric names.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['Typed 1-8 people with name, role and required media alt.', 'No invented credentials or social links.'],
    prohibited: ['Missing alt', 'Estimated ages or credentials', 'Fake social links', 'Remote photos'],
    tests: ['Missing name/role/alt refused.', '1-8 items render; 9 refused.', 'No social links emitted.']
  }),
  defineVariant({
    id: 'team.featured-person',
    family: 'team',
    variant: 'featured-person',
    streamId: 'WS16',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Featured person',
    summary: 'Single featured person profile with split media frame, prose bio and optional highlights list.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'name', 'role', 'bio', 'alt', 'highlights'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      name: REQUIRED_TEXT(80),
      role: REQUIRED_TEXT(80),
      bio: REQUIRED_TEXT(500),
      alt: REQUIRED_TEXT(120),
      highlights: TEXT_ARRAY(0, 4, 120, { required: false })
    },
    layout: 'Two-column feature on wide screens pairing a CSS-only local portrait frame with name, role, prose bio and optional highlights list; stacks media then copy on narrow screens.',
    behavior: 'Single featured profile distinct from people-grid; renders supplied fields only and omits highlights when empty.',
    accessibility: 'Section h2, person name h3, required alt on frame, prose measure and list semantics, DOM order name/role/bio then highlights; no overflow.',
    appearance: {
      fieldnote: 'Magazine profile spread with a large warm portrait frame, serif name and measured bio.',
      signal: 'Structured studio profile with crisp portrait panel, geometric name and compact highlights.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['Required name, role, bio and alt; optional 0-4 highlights.', 'Distinct single-profile layout from people-grid.'],
    prohibited: ['Missing alt', 'Fabricated biography facts', 'Social links not supplied', 'Remote photos'],
    tests: ['Required fields enforced; 5 highlights refused.', 'Empty highlights omitted cleanly.', 'Renders one featured profile, not a grid.']
  }),
  defineVariant({
    id: 'blog.article-grid',
    family: 'blog',
    variant: 'article-grid',
    streamId: 'WS16',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Article grid',
    summary: 'Responsive article card grid with CSS-only media frames, dates, categories and validated internal link semantics.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'intro', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      items: OBJECT_LIST(1, 9, 'article', {
        title: REQUIRED_TEXT(120),
        summary: REQUIRED_TEXT(260),
        date: OPTIONAL_TEXT(40),
        category: OPTIONAL_TEXT(60),
        readTime: OPTIONAL_TEXT(40),
        alt: REQUIRED_TEXT(120),
        href: OPTIONAL_TEXT(120, { validation: 'route-or-fragment' }),
        linkLabel: OPTIONAL_TEXT(80)
      })
    },
    layout: 'Responsive 1/2/3-column article cards with CSS-only media frame required alt, optional category/date/readTime metadata, h3 title, summary and optional validated internal link.',
    behavior: 'Links emit only when href passes WS5/WS3 route-or-fragment validation; otherwise title stays plain text without an anchor. No external URLs, no invented blog posts or dates.',
    accessibility: 'Section h2, article elements with h3 titles, required frame alt, metadata in readable order, link-only-when-real with focus ring, no overflow.',
    appearance: {
      fieldnote: 'Editorial journal cards with warm frames, serif headlines and quiet metadata.',
      signal: 'Compact article tiles with crisp frames, mono metadata and geometric headlines.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: true },
    requirements: ['Typed 1-9 article items with required alt and optional validated internal route/fragment link.', 'Media attribution/alt text and typed collection fields.'],
    prohibited: ['External URLs', 'Empty or fake anchor elements', 'Missing alt', 'Invented dates or articles'],
    tests: ['Missing alt/summary/title refused.', 'Invalid/external href refused; missing href emits no anchor.', '9 items accepted; 10 refused.']
  }),
  defineVariant({
    id: 'blog.article-list',
    family: 'blog',
    variant: 'article-list',
    streamId: 'WS16',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Editorial article list',
    summary: 'Vertical editorial article list with metadata rows and validated internal link semantics, no media frames.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['heading', 'items'],
    fields: {
      heading: OPTIONAL_TEXT(120),
      items: OBJECT_LIST(1, 9, 'article_entry', {
        title: REQUIRED_TEXT(120),
        summary: REQUIRED_TEXT(260),
        date: OPTIONAL_TEXT(40),
        category: OPTIONAL_TEXT(60),
        author: OPTIONAL_TEXT(80),
        href: OPTIONAL_TEXT(120, { validation: 'route-or-fragment' }),
        linkLabel: OPTIONAL_TEXT(80)
      })
    },
    layout: 'Single-column editorial list with wide dividers, h3 title, summary and metadata line; no card frames, distinct from article-grid.',
    behavior: 'Optional href only emits a link when valid route/fragment; invalid/external targets are refused and plain title headings remain when no href exists.',
    accessibility: 'Section h2, article/list semantics, readable summary then metadata order, focus ring on real links only, no overflow.',
    appearance: {
      fieldnote: 'Newspaper-like list with serif headlines, soft rules and generous line height.',
      signal: 'Index-like technical list with geometric headlines, mono metadata and crisp dividers.'
    },
    media: { strategy: 'none', altRequired: false, rightsMetadata: false },
    requirements: ['Typed 1-9 entries; optional validated internal link only.', 'Distinct list layout without media frames.'],
    prohibited: ['External URLs', 'Fake anchors', 'Remote media', 'Invented authors or dates'],
    tests: ['Valid entries render in order; missing title/summary refused.', 'External href refused and no anchor emitted without href.', 'No media frame markup.']
  }),
  defineVariant({
    id: 'page-introduction.breadcrumb-banner',
    family: 'page-introduction',
    variant: 'breadcrumb-banner',
    streamId: 'WS16',
    kind: 'content',
    shellSlot: null,
    order: null,
    label: 'Breadcrumb banner introduction',
    summary: 'Page introduction banner with breadcrumb trail derived from emitted routes and one responsive heading block.',
    propsMode: 'module-props',
    requiredContentFields: [],
    bindings: ['eyebrow', 'heading', 'intro', 'bannerLabel', 'bannerAlt'],
    fields: {
      eyebrow: OPTIONAL_TEXT(60),
      heading: OPTIONAL_TEXT(120),
      intro: OPTIONAL_TEXT(260),
      bannerLabel: OPTIONAL_TEXT(60),
      bannerAlt: OPTIONAL_TEXT(120)
    },
    layout: 'Compact banner with breadcrumb navigation above an eyebrow, page heading/intro and optional CSS-only local visual panel; stacks vertically on narrow screens.',
    behavior: 'Breadcrumb links derive only from emitted pages/routes with current page marked aria-current; heading uses h1 only when the page has no other h1, otherwise h2 so every page keeps exactly one h1. Banner frame renders only with supplied bannerAlt.',
    accessibility: 'Breadcrumb nav has aria-label and ordered link semantics; current page is text with aria-current; heading level coordinates with shell; media frame requires alt; no overflow.',
    appearance: {
      fieldnote: 'Warm paper banner with breadcrumb trail, serif page title and soft framed panel.',
      signal: 'Compact mineral banner with mono breadcrumb trail, geometric page title and crisp panel.'
    },
    media: { strategy: 'css-only-local-frame', altRequired: true, rightsMetadata: false },
    requirements: ['Breadcrumbs derived only from emitted routes/pages; validated link semantics.', 'Heading level keeps exactly one h1 per page; optional banner requires alt text.'],
    prohibited: ['Invented breadcrumb paths', 'Duplicate h1', 'External links', 'Banner frame without alt'],
    tests: ['Breadcrumb trails match emitted routes and mark current page.', 'Heading level chosen by page hero presence; two h1s refused.', 'bannerLabel without bannerAlt does not render a frame.']
  })
]);

export const WS11_PLANNED_VARIANT_IDS = Object.freeze(WS11_PLANNED_VARIANTS.map(variant => variant.id));
export const WS11_PLANNED_VARIANT_SET = new Set(WS11_PLANNED_VARIANT_IDS);
export const WS11_FOUNDATION_VARIANT_SET = new Set(WS11_FOUNDATION_VARIANT_IDS);
export const WS11_ALL_VARIANT_IDS = Object.freeze([
  ...WS11_FOUNDATION_VARIANT_IDS,
  ...WS11_PLANNED_VARIANT_IDS
]);

export const WS11_PLANNED_VARIANTS_BY_ID = Object.freeze(
  Object.fromEntries(WS11_PLANNED_VARIANTS.map(variant => [variant.id, variant]))
);

export const WS11_PLANNED_FAMILIES = Object.freeze(
  [...new Set(WS11_PLANNED_VARIANTS.map(variant => variant.family))]
);
export const WS11_FOUNDATION_FAMILIES = Object.freeze(
  [...new Set(WS11_FOUNDATION_EXPECTATIONS.map(entry => entry.family))]
);
export const WS11_ALL_FAMILIES = Object.freeze([
  ...WS11_FOUNDATION_FAMILIES,
  ...WS11_PLANNED_FAMILIES.filter(family => !WS11_FOUNDATION_FAMILIES.includes(family))
]);

export const WS11_STREAM_VARIANT_IDS = Object.freeze(
  Object.fromEntries(WS11_STREAM_ORDER.map(streamId => [
    streamId,
    Object.freeze(WS11_PLANNED_VARIANTS.filter(variant => variant.streamId === streamId).map(variant => variant.id))
  ]))
);

export const WS11_EXPECTED_PLANNED_COUNTS_BY_STREAM = Object.freeze({
  WS12: 5,
  WS13: 5,
  WS14: 6,
  WS15: 4,
  WS16: 5,
  WS17: 0
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function error(code, path, message) {
  return Object.freeze({ code, path, message });
}

function validateFieldDefinition(name, field, path, errors) {
  if (!isPlainObject(field)) {
    errors.push(error('invalid_field_spec', path, 'Field spec must be an object for ' + name));
    return;
  }
  if (!FIELD_TYPES.has(field.type)) {
    errors.push(error('invalid_field_type', path + '.type', 'Unsupported WS5 field type: ' + String(field.type)));
    return;
  }
  if (field.type === 'objectList') {
    if (!Number.isInteger(field.minItems) || field.minItems < 0 || !Number.isInteger(field.maxItems) || field.maxItems < field.minItems) {
      errors.push(error('invalid_object_list_bounds', path, 'objectList requires integer minItems/maxItems with maxItems >= minItems'));
    }
    if (!isPlainObject(field.fields) || Object.keys(field.fields).length === 0) {
      errors.push(error('missing_object_list_fields', path + '.fields', 'objectList requires closed item fields'));
    } else {
      for (const [itemName, itemField] of Object.entries(field.fields)) {
        validateFieldDefinition(itemName, itemField, path + '.fields.' + itemName, errors);
      }
    }
  }
  if (field.type === 'enum' && (!Array.isArray(field.values) || field.values.length < 2)) {
    errors.push(error('invalid_enum_values', path + '.values', 'enum requires at least two closed values'));
  }
  if (field.type === 'textArray' && (!Array.isArray(field.values) &&
    (!Number.isInteger(field.minItems) || !Number.isInteger(field.maxItems) || field.maxItems < field.minItems))) {
    errors.push(error('invalid_text_array_bounds', path, 'textArray requires integer minItems/maxItems'));
  }
}

export function validateVariantDesignSpec(variant) {
  const errors = [];
  if (!isPlainObject(variant)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_variant_spec', '', 'Variant design spec must be an object')]) });
  }
  if (typeof variant.id !== 'string' || !MODULE_ID_PATTERN.test(variant.id)) {
    errors.push(error('invalid_variant_id', 'id', 'Variant id must match <family>.<variant>'));
  } else {
    const [family, name] = variant.id.split('.');
    if (variant.family !== family || variant.variant !== name) {
      errors.push(error('variant_identity_mismatch', 'id', 'Variant id must equal family + variant'));
    }
  }
  if (typeof variant.family !== 'string' || !MODULE_FAMILY_PATTERN.test(variant.family)) {
    errors.push(error('invalid_family', 'family', 'Family must match the WS2 family pattern'));
  }
  const stream = WS11_STREAM_PATHS[variant.streamId];
  if (!stream || !['WS12', 'WS13', 'WS14', 'WS15', 'WS16'].includes(variant.streamId)) {
    errors.push(error('invalid_stream_assignment', 'streamId', 'Planned variant must belong to one of WS12-WS16'));
  }
  if (!['shell', 'content'].includes(variant.kind)) {
    errors.push(error('invalid_kind', 'kind', 'Kind must be shell or content'));
  }
  if (variant.kind === 'shell' && !['header', 'footer'].includes(variant.shellSlot)) {
    errors.push(error('invalid_shell_slot', 'shellSlot', 'Shell variant requires header or footer shellSlot'));
  }
  if (variant.kind === 'content' && variant.shellSlot !== null) {
    errors.push(error('invalid_shell_slot', 'shellSlot', 'Content variant must have null shellSlot'));
  }
  if (!['spec-bound', 'module-props'].includes(variant.propsMode)) {
    errors.push(error('invalid_props_mode', 'propsMode', 'propsMode must be spec-bound or module-props'));
  }
  if (!isPlainObject(variant.fields) || Object.keys(variant.fields).length === 0) {
    errors.push(error('missing_fields', 'fields', 'Variant design spec requires typed fields'));
  } else {
    for (const [fieldName, field] of Object.entries(variant.fields)) {
      validateFieldDefinition(fieldName, field, 'fields.' + fieldName, errors);
    }
    if (Array.isArray(variant.bindings)) {
      for (const binding of variant.bindings) {
        if (!['name', 'tagline', 'about', 'services', 'contactEmail', 'contactForm'].includes(binding) &&
          !Object.hasOwn(variant.fields, binding)) {
          errors.push(error('unknown_binding', 'bindings', 'Binding must be a spec field or declared module prop: ' + binding));
        }
      }
    } else {
      errors.push(error('missing_bindings', 'bindings', 'Bindings must be an array'));
    }
  }
  for (const key of ['layout', 'behavior', 'accessibility', 'summary']) {
    if (typeof variant[key] !== 'string' || variant[key].trim().length < 10) {
      errors.push(error('missing_design_spec_text', key, 'Design spec requires non-trivial ' + key + ' text'));
    }
  }
  if (!isPlainObject(variant.appearance) || typeof variant.appearance.fieldnote !== 'string' || typeof variant.appearance.signal !== 'string') {
    errors.push(error('missing_appearance_direction', 'appearance', 'Design spec requires fieldnote and signal appearance direction'));
  }
  if (!isPlainObject(variant.media) || !['none', 'css-only-local-frame'].includes(variant.media.strategy)) {
    errors.push(error('invalid_media_strategy', 'media', 'Media strategy must be none or css-only-local-frame'));
  }
  if (variant.media?.strategy === 'css-only-local-frame' && variant.media.altRequired !== true) {
    errors.push(error('missing_alt_requirement', 'media.altRequired', 'Media frames must require accessible alt text'));
  }
  for (const key of ['requirements', 'prohibited', 'tests']) {
    if (!Array.isArray(variant[key]) || variant[key].length === 0) {
      errors.push(error('missing_' + key, key, 'Design spec requires at least one ' + key + ' item'));
    }
  }
  const familyDirection = WS11_APPEARANCE_DIRECTION.familyDirections[variant.family];
  if (typeof familyDirection !== 'string' || familyDirection.length === 0) {
    errors.push(error('missing_family_direction', 'family', 'Appearance direction must cover family ' + variant.family));
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validatePlannedVariantDesignSpecs(variants = WS11_PLANNED_VARIANTS) {
  const errors = [];
  if (!Array.isArray(variants)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_variant_collection', '', 'Planned variants must be an array')]) });
  }
  const seenIds = new Set();
  const seenFamilies = new Set();
  const countsByStream = Object.fromEntries(WS11_STREAM_ORDER.map(streamId => [streamId, 0]));
  variants.forEach((variant, index) => {
    const label = variant?.id ?? 'variants[' + index + ']';
    const validation = validateVariantDesignSpec(variant);
    for (const entry of validation.errors) {
      errors.push(error(entry.code, label + '.' + entry.path, entry.message));
    }
    if (typeof variant?.id === 'string') {
      if (seenIds.has(variant.id)) errors.push(error('duplicate_variant_id', label + '.id', 'Duplicate planned variant id'));
      seenIds.add(variant.id);
      if (WS11_FOUNDATION_VARIANT_SET.has(variant.id)) {
        errors.push(error('duplicate_foundation_variant', label + '.id', 'Planned variant id duplicates a foundation variant'));
      }
    }
    if (typeof variant?.family === 'string') seenFamilies.add(variant.family);
    if (Object.hasOwn(countsByStream, variant?.streamId)) countsByStream[variant.streamId] += 1;
  });
  if (variants.length !== WS11_PLANNED_VARIANT_COUNT) {
    errors.push(error('planned_variant_count_mismatch', 'variants', 'Expected ' + WS11_PLANNED_VARIANT_COUNT + ' planned variants, got ' + variants.length));
  }
  for (const [streamId, expected] of Object.entries(WS11_EXPECTED_PLANNED_COUNTS_BY_STREAM)) {
    if (countsByStream[streamId] !== expected) {
      errors.push(error('stream_variant_count_mismatch', 'variants', streamId + ' must own ' + expected + ' variants, got ' + countsByStream[streamId]));
    }
  }
  const newFamilies = [...seenFamilies].filter(family => !WS11_FOUNDATION_FAMILIES.includes(family));
  if (newFamilies.length !== 8) {
    errors.push(error('new_family_count_mismatch', 'variants', 'Expected 8 new families, got ' + newFamilies.length));
  }
  const totalFamilies = new Set([...WS11_FOUNDATION_FAMILIES, ...seenFamilies]);
  if (totalFamilies.size !== WS11_TOTAL_FAMILY_COUNT) {
    errors.push(error('total_family_count_mismatch', 'variants', 'Expected ' + WS11_TOTAL_FAMILY_COUNT + ' total families, got ' + totalFamilies.size));
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), countsByStream });
}

export function buildStreamPlan() {
  return Object.freeze(WS11_STREAM_ORDER.map(streamId => {
    const path = WS11_STREAM_PATHS[streamId];
    const variantIds = WS11_STREAM_VARIANT_IDS[streamId];
    return Object.freeze({
      id: path.id,
      name: path.name,
      slug: path.slug,
      sourceDir: path.sourceDir,
      testDir: path.testDir,
      sourceGlob: path.sourceGlob,
      testGlob: path.testGlob,
      ownedGlobs: Object.freeze([path.sourceGlob, path.testGlob]),
      dependsOn: path.dependsOn,
      variantIds,
      variantCount: variantIds.length,
      designSpecs: Object.freeze(variantIds.map(id => WS11_PLANNED_VARIANTS_BY_ID[id])),
      acceptanceCriteria: Object.freeze([...WS11_STREAM_ACCEPTANCE[streamId]]),
      commonRules: WS11_COMMON_STREAM_RULES
    });
  }));
}

export function validateStreamPathAssignments(streamPaths = WS11_STREAM_PATHS, plannedVariants = WS11_PLANNED_VARIANTS) {
  const errors = [];
  const entries = Object.values(streamPaths);
  const globs = [];
  for (const entry of entries) {
    for (const glob of [entry.sourceGlob, entry.testGlob]) {
      for (const existing of globs) {
        if (glob === existing || glob.startsWith(existing.replace(/\/\*\*$/, '/')) || existing.startsWith(glob.replace(/\/\*\*$/, '/'))) {
          errors.push(error('overlapping_stream_path', entry.id, 'Stream glob overlaps another stream path: ' + glob));
        }
      }
      globs.push(glob);
    }
    if (!entry.sourceDir.startsWith('packages/site-spec/src/' + entry.slug) ||
      !entry.testDir.startsWith('packages/site-spec/test/' + entry.slug)) {
      errors.push(error('invalid_stream_path', entry.id, 'Stream paths must live under packages/site-spec src/test with the stream slug'));
    }
  }
  if (new Set(entries.map(entry => entry.sourceDir)).size !== entries.length ||
    new Set(entries.map(entry => entry.testDir)).size !== entries.length) {
    errors.push(error('duplicate_stream_directory', 'streams', 'Every stream must own a unique source and test directory'));
  }
  const assigned = new Map();
  for (const variant of plannedVariants) {
    if (!Object.hasOwn(streamPaths, variant.streamId)) {
      errors.push(error('unknown_stream_assignment', variant.id, 'Planned variant stream is not assigned a path: ' + variant.streamId));
      continue;
    }
    if (assigned.has(variant.id)) errors.push(error('duplicate_plan_assignment', variant.id, 'Variant is assigned more than once'));
    assigned.set(variant.id, variant.streamId);
  }
  for (const id of WS11_FOUNDATION_VARIANT_IDS) {
    if (assigned.has(id)) errors.push(error('foundation_variant_reassigned', id, 'Foundation M2 variant must remain owned by M2'));
  }
  for (const id of WS11_PLANNED_VARIANT_IDS) {
    if (!assigned.has(id)) errors.push(error('unassigned_variant', id, 'Planned variant has no stream assignment'));
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

function foundationRow(entry) {
  const library = entry.library ?? entry.sourceLibrary ?? 'ws7-implement';
  return Object.freeze({
    id: entry.id,
    family: entry.family ?? entry.id.split('.')[0],
    variant: entry.id.split('.')[1],
    kind: entry.kind ?? null,
    shellSlot: entry.shellSlot ?? null,
    order: entry.order ?? null,
    label: entry.label ?? entry.id,
    library,
    stream: 'M2',
    status: 'observed-m2',
    sourceDir: library.startsWith('ws')
      ? 'packages/site-spec/src/' + library
      : 'packages/site-spec/src/ws7-implement+ws8-implement',
    designSpec: null
  });
}

function plannedRow(variant) {
  return Object.freeze({
    id: variant.id,
    family: variant.family,
    variant: variant.variant,
    kind: variant.kind,
    shellSlot: variant.shellSlot,
    order: variant.order,
    label: variant.label,
    library: variant.streamId,
    stream: variant.streamId,
    status: 'planned',
    propsMode: variant.propsMode,
    sourceDir: WS11_STREAM_PATHS[variant.streamId].sourceDir,
    testDir: WS11_STREAM_PATHS[variant.streamId].testDir,
    designSpec: Object.freeze({
      id: variant.id,
      layout: variant.layout,
      appearance: variant.appearance,
      accessibility: variant.accessibility,
      media: variant.media
    })
  });
}

export function validateCatalogCompletionMatrix(matrix) {
  const errors = [];
  if (!isPlainObject(matrix)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_catalog_matrix', '', 'Catalog completion matrix must be an object')]) });
  }
  if (matrix.schema !== WS11_MATRIX_SCHEMA || matrix.version !== WS11_MATRIX_VERSION) {
    errors.push(error('invalid_matrix_schema', 'schema', 'Catalog completion matrix schema/version mismatch'));
  }
  if (!Array.isArray(matrix.rows)) {
    errors.push(error('missing_matrix_rows', 'rows', 'Matrix requires rows'));
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const foundationRows = matrix.rows.filter(row => row.status === 'observed-m2');
  const plannedRows = matrix.rows.filter(row => row.status === 'planned');
  if (matrix.rows.length !== WS11_TOTAL_VARIANT_COUNT || matrix.totalVariants !== WS11_TOTAL_VARIANT_COUNT) {
    errors.push(error('variant_total_mismatch', 'totalVariants', 'Catalog matrix must contain ' + WS11_TOTAL_VARIANT_COUNT + ' variants'));
  }
  if (foundationRows.length !== WS11_FOUNDATION_VARIANT_COUNT) {
    errors.push(error('foundation_count_mismatch', 'rows', 'Catalog matrix must contain ' + WS11_FOUNDATION_VARIANT_COUNT + ' observed M2 variants'));
  }
  if (plannedRows.length !== WS11_PLANNED_VARIANT_COUNT) {
    errors.push(error('planned_count_mismatch', 'rows', 'Catalog matrix must contain ' + WS11_PLANNED_VARIANT_COUNT + ' planned variants'));
  }
  const ids = new Set();
  const families = new Map();
  for (const row of matrix.rows) {
    if (ids.has(row.id)) errors.push(error('duplicate_matrix_row', row.id, 'Duplicate catalog row id'));
    ids.add(row.id);
    if (!families.has(row.family)) families.set(row.family, []);
    families.get(row.family).push(row);
    if (row.status === 'observed-m2' && !WS11_FOUNDATION_VARIANT_SET.has(row.id)) {
      errors.push(error('invalid_foundation_row', row.id, 'Accepted M2 row must be one of the first 10 foundation variants'));
    }
    if (row.status === 'planned' && !WS11_PLANNED_VARIANT_SET.has(row.id)) {
      errors.push(error('invalid_planned_row', row.id, 'Planned row must be one of the 25 WS11 planned variants'));
    }
  }
  for (const id of WS11_FOUNDATION_VARIANT_IDS) {
    if (!ids.has(id)) errors.push(error('missing_foundation_row', id, 'Catalog matrix is missing foundation variant ' + id));
  }
  for (const id of WS11_PLANNED_VARIANT_IDS) {
    if (!ids.has(id)) errors.push(error('missing_planned_row', id, 'Catalog matrix is missing planned variant ' + id));
  }
  if (families.size !== WS11_TOTAL_FAMILY_COUNT || matrix.totalFamilies !== WS11_TOTAL_FAMILY_COUNT) {
    errors.push(error('family_total_mismatch', 'totalFamilies', 'Catalog matrix must span ' + WS11_TOTAL_FAMILY_COUNT + ' families, got ' + families.size));
  }
  if (Array.isArray(matrix.families) && matrix.families.length !== WS11_TOTAL_FAMILY_COUNT) {
    errors.push(error('family_list_mismatch', 'families', 'Family list must contain ' + WS11_TOTAL_FAMILY_COUNT + ' entries'));
  }
  for (const row of matrix.rows) {
    if (typeof WS11_APPEARANCE_DIRECTION.familyDirections[row.family] !== 'string') {
      errors.push(error('missing_family_direction', row.family, 'Family lacks an appearance direction: ' + row.family));
    }
  }
  if (matrix.plannedCount !== WS11_PLANNED_VARIANT_COUNT || matrix.acceptedCount !== WS11_FOUNDATION_VARIANT_COUNT ||
    matrix.pendingCount !== WS11_PLANNED_VARIANT_COUNT) {
    errors.push(error('matrix_status_counts_mismatch', 'counts', 'Catalog matrix status counts are inconsistent'));
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function buildCatalogCompletionMatrix({ foundationVariants = WS11_FOUNDATION_EXPECTATIONS } = {}) {
  const foundation = Array.isArray(foundationVariants) ? foundationVariants : [];
  const rows = [];
  const seenFoundation = new Set();
  for (const expectation of WS11_FOUNDATION_EXPECTATIONS) {
    const provided = foundation.find(entry => entry?.id === expectation.id);
    if (provided) seenFoundation.add(provided.id);
    const merged = {
      ...expectation,
      ...(provided ?? {}),
      family: expectation.family,
      kind: expectation.kind,
      shellSlot: expectation.shellSlot,
      order: expectation.order,
      sourceLibrary: expectation.library
    };
    rows.push(foundationRow(merged));
  }
  for (const entry of foundation) {
    if (!seenFoundation.has(entry?.id)) {
      rows.push(foundationRow(entry));
    }
  }
  for (const variant of WS11_PLANNED_VARIANTS) rows.push(plannedRow(variant));

  const familyNames = [];
  for (const row of rows) {
    if (!familyNames.includes(row.family)) familyNames.push(row.family);
  }
  const families = familyNames.map(family => Object.freeze({
    family,
    direction: WS11_APPEARANCE_DIRECTION.familyDirections[family] ?? null,
    total: rows.filter(row => row.family === family).length,
    accepted: rows.filter(row => row.family === family && row.status === 'observed-m2').length,
    planned: rows.filter(row => row.family === family && row.status === 'planned').length,
    variants: Object.freeze(rows.filter(row => row.family === family).map(row => row.id)),
    streams: Object.freeze([...new Set(rows.filter(row => row.family === family).map(row => row.stream))])
  }));
  const streamCounts = Object.freeze({
    M2: rows.filter(row => row.stream === 'M2').length,
    WS12: rows.filter(row => row.stream === 'WS12').length,
    WS13: rows.filter(row => row.stream === 'WS13').length,
    WS14: rows.filter(row => row.stream === 'WS14').length,
    WS15: rows.filter(row => row.stream === 'WS15').length,
    WS16: rows.filter(row => row.stream === 'WS16').length
  });
  const matrix = Object.freeze({
    schema: WS11_MATRIX_SCHEMA,
    version: WS11_MATRIX_VERSION,
    totalVariants: rows.length,
    totalFamilies: families.length,
    acceptedCount: rows.filter(row => row.status === 'observed-m2').length,
    plannedCount: rows.filter(row => row.status === 'planned').length,
    pendingCount: rows.filter(row => row.status === 'planned').length,
    completion: Object.freeze({
      acceptedFromM2: WS11_FOUNDATION_VARIANT_COUNT,
      plannedForM3: WS11_PLANNED_VARIANT_COUNT,
      targetTotal: WS11_TOTAL_VARIANT_COUNT,
      targetFamilies: WS11_TOTAL_FAMILY_COUNT,
      completeAfterM3: true
    }),
    streamCounts,
    families: Object.freeze(families),
    familyMatrix: Object.freeze(families.map(family => Object.freeze({
      family: family.family,
      total: family.total,
      accepted: family.accepted,
      planned: family.planned,
      variants: family.variants
    }))),
    rows: Object.freeze(rows)
  });
  const validation = validateCatalogCompletionMatrix(matrix);
  if (!validation.ok) {
    const first = validation.errors[0];
    throw new Error('Invalid WS11 catalog completion matrix: ' + first.code + ' @ ' + first.path + ': ' + first.message);
  }
  return Object.freeze({ ...matrix, validation: Object.freeze({ ok: true, errorCount: 0 }) });
}
