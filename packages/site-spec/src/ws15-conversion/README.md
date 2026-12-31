# WS15 — Conversion variants: manual testimonial carousel, split CTA, pricing plan grid and split contact form

Offline, zero-dependency pure-ESM implementation slice for milestone M3 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#359](https://github.com/mitchelldawkinsjr/launch-and-own/issues/359)).
It implements the four WS15 conversion variants on top of the frozen WS2/WS3
contracts, the WS4 design system, the WS5 typed registry/validator and the WS6
shell renderers/metadata/SEO helpers. It adds no route, Worker import, Wrangler
key, binding, migration, provider call, dependency or release-matrix surface,
and it edited no shared file (the wiring stream links the slice in
[docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)).

## Variants

| Variant | Typed props (closed) | Rendering and accessible controls |
| --- | --- | --- |
| `testimonials.carousel` | optional `heading` (≤120, default `What people say`), required `items` (1–8) of `{ quote ≤500, attribution ≤80, context? ≤100 }` | Section h2, visible quote cards in a responsive grid/list, visible slide-jump links (`Quote 1…`) and per-slide previous/next native anchor controls targeting deterministic `lo-<12 hex>` quote anchors. All quotes stay in the DOM without script; no autoplay, timer, loop, forced motion or fake pause/play control. Wide screens use a CSS scroll-snap track; narrow screens and `prefers-reduced-motion` collapse to a plain vertical list. |
| `cta.split` | optional `eyebrow` (≤40), `heading` (≤120), `description` (≤260), `actionLabel` (≤60, default `Get in touch`) | Split inverse band (`lo-cta lo-cta-band lo-section`) with copy in a left stack and a compact action panel in the right column using `renderColumns`/`renderPanel`. The single validated action comes only from the validated contact destination (validated `contactEmail`, declared contact route or contact anchor); when no validated destination exists the action and empty panel are omitted rather than invented. Order `after-hero-before-contact`. |
| `pricing.plan-grid` | optional `heading` (≤120, default `Plans and pricing`), `intro` (≤260), `notice` (≤300), required `plans` (1–4) of `{ name ≤60, price ≤40, billingPeriod ≤40, description? ≤200, terms ≤200, features 1–8 × ≤100, featured? boolean, actionLabel? ≤60 }` | Responsive 1/2/4-column plan card grid showing every supplied price, billing period and terms string verbatim, a real feature list and optional plan action only with a validated contact destination plus supplied label. The featured plan carries the visible text marker `Featured plan`, never color alone. No currency conversion, discount math, comparison verdict or invented copy. |
| `contact.split-form` | optional `heading` (≤120), `intro` (≤260), `note` (≤260), `submitLabel` (≤60, default `Send message`) | Two-column split contact panel. Only when the caller supplies a declared approved `contactForm` adapter validated by the frozen WS3 contract (`validateContactFormAttachment`: exact `workerUrl` `https://<label>.<label>.workers.dev` plus Turnstile `sitekey`) does it render one labelled POST `<form>` with required fields, approved `workerUrl + /submit` action, matching Turnstile widget, one exact Turnstile script and the CSP `form-action` update. Without an adapter it renders a visible `role="status"` notice `The online contact form is currently unavailable.` and only the validated spec `contactEmail` mailto link or the safe `Contact details are available on request.` placeholder. Success feedback is never pre-rendered. Order `last-content`. |

All module strings pass WS5/WS3 safe-text validation (no markup, schemes, event
handlers, CSS/template syntax, URLs in copy or secrets) and are escaped. All
rendered HTML uses only the closed WS3 tag/class/attribute allowlist, so it
passes `validateRenderedHtml`; scoped CSS passes WS2 `validateScopedCss`.
Accessible controls use semantic links and form labels (keyboard focus-visible
rings, ≥44px touch targets, reduced-motion CSS) with no scripts or fake success.

## Contact adapter policy

- The adapter is supplied explicitly to validation/composition as the
  `contactForm` option; it is never inferred from module props, story copy,
  URLs in text or callbacks.
- With no adapter, `contact.split-form` renders no `<form>`, `action`, submit
  button, hidden input, sitekey, script or success text. The validated
  `contactEmail` is the only possible mailto; otherwise the contact-on-request
  placeholder is shown.
- With a valid adapter, one page may carry one form-producing contact module;
  a malformed, extra-field, callback-bearing or unapproved adapter is refused
  with descriptive errors without invoking members. Two form-producing contact
  modules on one page with an adapter are refused (`multiple_contact_forms`).
- The CSP `form-action` is `'none'` on pages without a rendered form and equals
  the approved `workerUrl` only where the form is rendered; the exact Turnstile
  script appears once only on that page.

## Typed registry and module-level props

`WS15_MODULE_DESCRIPTORS` are declared with `defineModuleDescriptor` and added
only through `extendModuleRegistry(DEFAULT_MODULE_REGISTRY, …)`. The frozen
`DEFAULT_MODULE_REGISTRY` stays at 14 variants and refuses WS15 ids as
`unknown_module_id`. `WS15_MODULE_REGISTRY` has 18 variants (the 14 frozen
built-ins plus the four WS15 variants).

WS15 specs remain v2 specs with the frozen closed spec fields. Module entries
may carry an optional closed `props` object for the four WS15 variants:

```json
{ "id": "pricing.plan-grid", "page": "services", "props": { "plans": [{ "name": "…", "price": "$24", "billingPeriod": "per box", "terms": "…", "features": ["…"] }] } }
```

`validateWs15Spec` first runs the WS5 validator with a shadow registry (same
identities, ordering, preset support and shell rules) for all structural, page,
family/order, route, instance and link checks, then validates every WS15
`props` object against the real registered typed schema with
`validateSchemaValue`, validates any supplied `contactForm` adapter through the
WS3 contract and refuses multiple form-producing contact modules on one page
when an adapter is present. Built-in variants refuse module-level `props`
(`props_not_allowed_for_builtin`). Descriptive errors carry `page`,
`moduleIndex`, `moduleId`, `field`, `path`, `code`, `message` and optional
`hint`, and secret-like values are redacted.

## Composition, scoped styles and boundaries

Frozen WS3 `validateSiteSpecV2`/`buildRenderPlan` and WS6
`validateForComposition` currently reject module ids outside the 14 frozen
WS2/WS3 variants (`module_not_in_render_contract`). Editing those shared files
is outside WS15's scope, so WS15 ships its own pure deterministic composition
adapter:

- `validateWs15ForComposition` and `composeWs15Site` reuse the WS5 validator and
  link rules, WS4 design system tokens/primitives, WS6 shell renderers,
  dependency plan, page metadata and SEO/sitemap/robots helpers, plus WS3
  HTML/CSS safety validators and contact adapter validation.
- Supplemental scoped CSS (`styles.mjs`) adds token-only module-specific rules:
  carousel scroll-snap track and reduced-motion collapse, CTA split columns,
  plan grid 1/2/4 columns and form field focus rings. It is appended to the WS4
  root stylesheet and validated with WS2 `validateScopedCss`.
- Output is an immutable offline bundle with `renderResult` (WS15 schema),
  `exportManifest` (WS15 schema), `seo`, `localAssets`, `dependencies`, `files`
  and deterministic digests. It is option-filtered (no callback options), never
  uses network/files, never emits the opaque `scopeKey`, validates links and
  refuses stale/substituted render or export evidence or adapter mismatch.
  `validateWs15ExportManifest` needs `pages` to check the adapter: a page with a
  form passes only with the same `contactForm` (action, sitekey and CSP).
- The bundle/manifest schemas are WS15-specific (`launch-and-own/ws15-*`)
  rather than pretending to satisfy the frozen WS3 render/export validators,
  which cannot validate WS15 module ids until the owner/wiring stream extends
  the frozen manifest. `WS15_WIRING_PATCH` recorded the exact minimal
  shared-file edits and the wiring stream applied them in
  [docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md); WS15
  itself edits no shared file.

## Usage

```js
import {
  validateWs15Spec,
  composeWs15Site,
  WS15_MODULE_REGISTRY
} from './packages/site-spec/src/ws15-conversion/index.mjs';

const validation = validateWs15Spec(spec, { scopeKey: 'site:alder-rye' });
if (!validation.ok) console.error(validation.errors);

// Without an approved adapter the contact panel is visibly unavailable:
const offline = composeWs15Site(spec, { scopeKey: 'site:alder-rye' });

// With a declared approved adapter validated by the frozen contract:
const bundle = composeWs15Site(spec, {
  scopeKey: 'site:northline',
  contactForm: {
    workerUrl: 'https://demo-form.acct.workers.dev',
    sitekey: 'sitekey-12345678'
  },
  origin: 'https://northline.example' // optional explicit canonical origin
});
bundle.renderResult.pages;   // [{ path, html }]
bundle.exportManifest;       // WS15 digest-bound export manifest
bundle.ws15.contactFormState; // 'approved-adapter' | 'unavailable'
bundle.files;                // ready-to-write static files
```

## Fixtures

- [`module-fixtures.json`](../../test/ws15-conversion/fixtures/module-fixtures.json) —
  validated module fixture set covering all four variants in both presets.
- [`site-spec-ws15.fieldnote.json`](../../test/ws15-conversion/fixtures/site-spec-ws15.fieldnote.json) —
  single-page Fieldnote spec exercising all four variants (no adapter; contact
  panel visibly unavailable).
- [`site-spec-ws15.signal.json`](../../test/ws15-conversion/fixtures/site-spec-ws15.signal.json) —
  multi-page Signal spec covering all four variants across pages.
- [`contact-form.json`](../../test/ws15-conversion/fixtures/contact-form.json) —
  approved `.workers.dev` + Turnstile sitekey fixture for the Signal contact page.

All fixture quotes/pricing/contact data are fictional `.example` fixture data.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws15-conversion/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws15-conversion/cli.mjs catalog
node packages/site-spec/src/ws15-conversion/cli.mjs validate \
  --input packages/site-spec/test/ws15-conversion/fixtures/site-spec-ws15.fieldnote.json \
  --scope site:alder-rye
node packages/site-spec/src/ws15-conversion/cli.mjs build \
  --input packages/site-spec/test/ws15-conversion/fixtures/site-spec-ws15.signal.json \
  --out <new-dir> --scope site:northline \
  --contact-form packages/site-spec/test/ws15-conversion/fixtures/contact-form.json \
  --origin https://northline.example
node packages/site-spec/src/ws15-conversion/demo.mjs
npm test
```

The tests cover fixture validation, all four renderers and fallbacks, typed
registry isolation, contact adapter acceptance/refusal without callbacks,
pricing/terms verbatim display, manual keyboard carousel controls and
reduced-motion CSS, deterministic single/multi-page composition,
canonical origin sitemap/robots, renderer override safety, stale/substituted
evidence refusal, callback isolation, no network, CLI build/validate/catalog
refusal paths and the runnable demo. The slice is re-exported once wired from
`packages/site-spec/src/index.mjs` and mapped to the `./ws15` export and `ws15`
script by the wiring stream
([docs/M3_CATALOG_WIRING.md](../../../../docs/M3_CATALOG_WIRING.md)); the existing
site-spec CI job discovers `test/ws15-conversion/*.test.mjs`.
