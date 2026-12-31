# Launch & Own — documentation index

Map of `docs/`. Every document records its own status, evidence and owning issue; this index only points to them. Product overview: [README](../README.md) · contributor rules: [AGENTS.md](../AGENTS.md).

## Contracts — `docs/contracts/`

Machine-checked boundary contracts. All checks below also run inside `npm test`. Two M0 sets live here: the website architecture and design contracts ([#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)) and the universal service provisioning contracts ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)).

### M0 — website architecture and design contracts (#313)

These three contracts define the next generated-site architecture. They are **proposed and awaiting owner approval**: contract definition only, with no renderer/export implementation, route, Worker import, app-config key/binding, D1 migration, npm package/workspace or release-matrix change. The wiring map — index, router, app config and migration added or reused, existing files needing no edits, and surfaces that do not apply — is [M0_DEFINE_WIRING.md](M0_DEFINE_WIRING.md), guarded by [tests/m0-define-wiring-check.mjs](../tests/m0-define-wiring-check.mjs).

| Contract | Owns | Machine-readable source | Status (per its own header) | Verification |
| --- | --- | --- | --- | --- |
| [WS1-READ.md](contracts/WS1-READ.md) | Read-only baseline of the current site spec, renderers, import/export and preview boundaries, plus the proposed `ADR-WS1-READ-001` | [src/ws1-read/index.mjs](../src/ws1-read/index.mjs) | Baseline recorded; ADR proposed, awaiting owner approval | `node --test tests/ws1-read-check.mjs` |
| [WS2-DEFINE.md](contracts/WS2-DEFINE.md) | Original visual direction (two presets plus light/dark modes), semantic token contract, module family/variant IDs, site-spec versioning, route/asset rules, fixtures, authoring standards, privacy/provenance and scoped CSS/instance IDs | [src/ws2-define/index.mjs](../src/ws2-define/index.mjs) | Proposed, awaiting owner approval | `node --test tests/ws2-define-check.mjs` |
| [WS3-DEFINE.md](contracts/WS3-DEFINE.md) | Typed props, manifest/version/dependencies, deterministic IDs and static routing, shell slots, asset rights/status, escaped content/validated URLs, no arbitrary HTML/JS/classes/secrets, render/export contracts, CI gates, module fixture format, package scopes and owner review plan digest | [src/ws3-define/index.mjs](../src/ws3-define/index.mjs) | Proposed, awaiting owner approval | `node --test tests/ws3-define-check.mjs` |

The stream checks — [tests/ws1-read-check.mjs](../tests/ws1-read-check.mjs), [tests/ws2-define-check.mjs](../tests/ws2-define-check.mjs) and [tests/ws3-define-check.mjs](../tests/ws3-define-check.mjs) — run through the existing `tests/*-check.mjs` glob in `npm test`. Existing files that need no edits: [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), [onboarding/worker.mjs](../onboarding/worker.mjs), [onboarding/migrations/](../onboarding/migrations/), [package.json](../package.json), [.github/workflows/test.yml](../.github/workflows/test.yml), [distribution/release-matrix.json](../distribution/release-matrix.json), [site/render-site.mjs](../site/render-site.mjs) and [site/render-site-bundle.mjs](../site/render-site-bundle.mjs). Reused read-only or unchanged paths: [scripts/export-preview.mjs](../scripts/export-preview.mjs), [scripts/serve-preview.mjs](../scripts/serve-preview.mjs), [imported/preview.mjs](../imported/preview.mjs), [onboarding/zip-preview-worker.mjs](../onboarding/zip-preview-worker.mjs), [pipeline/managed-site-config.mjs](../pipeline/managed-site-config.mjs), [src/ws1-baseline/inventory.mjs](../src/ws1-baseline/inventory.mjs), [WS1-BASELINE.md](contracts/WS1-BASELINE.md), [WS2-PROVISIONING.md](contracts/WS2-PROVISIONING.md) and [WS3-SECURITY.md](contracts/WS3-SECURITY.md). M0 added no `packages/site-spec`, `packages/design-system`, `packages/site-engine` or renderer directory.

### M1 — original design system (WS4)

The owner-approved WS4 stream turns the M0 token/preset/safety contracts into runnable original tokens, two contrasting appearances (`fieldnote`, `signal`) with light/dark modes and configurable branding, scoped styles and accessible reusable primitives (layout, surface, typography, button, media, cards, focus, reduced motion). It lives under [`packages/site-spec/`](../packages/site-spec/design-system/README.md) and adds no route, Worker import, app-config key, migration, provider call or release-matrix surface. Record: [WS4-DESIGN-SYSTEM.md](contracts/WS4-DESIGN-SYSTEM.md). Verification: `node --test tests/ws4-design-system-check.mjs`; runnable demo: `node packages/site-spec/design-system/demo.mjs --out /tmp/ws4-design-preview`.

### M2 — core engine, ten variants and two proof sites (#313)

The owner-approved M2 streams build the offline site-spec engine and original components under [`packages/site-spec/`](../packages/site-spec/README.md). Every stream is a zero-dependency ESM slice with Node-only CLI/demo adapters; none adds a production route, Worker import, Wrangler key/binding, D1 migration, runtime dependency, npm workspace or release-matrix surface. The wiring map — each stream's index, router, app-config and migration surfaces, existing files that need no edits, and surfaces that do not apply — is [M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md), guarded by [tests/m2-engine-wiring-check.mjs](../tests/m2-engine-wiring-check.mjs). Every slice suite runs through `npm --prefix packages/site-spec test` in the existing `site-spec` job of [.github/workflows/test.yml](../.github/workflows/test.yml); root `npm test` runs the wiring guard.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS5 — typed schema, registry and validator | [ws5-implement/README.md](../packages/site-spec/src/ws5-implement/README.md) | Typed fields, registered modules only, descriptive page/module/field errors, version compatibility, unique instance IDs, route/internal links and disabled assets | `node --test packages/site-spec/test/ws5-implement/*.test.mjs` ([tests](../packages/site-spec/test/ws5-implement/)) |
| WS6 — deterministic static composition and CLI | [ws6-implement/README.md](../packages/site-spec/src/ws6-implement/README.md) | Deterministic composition target, page shell, required/optional dependencies, local responsive CSS-only assets, optional explicit-origin canonical/sitemap/robots and validate/preview/build/catalog CLI | `node --test packages/site-spec/test/ws6-implement/*.test.mjs` ([tests](../packages/site-spec/test/ws6-implement/)) |
| WS7 — shell and content variants | [ws7-implement/README.md](../packages/site-spec/src/ws7-implement/README.md) | `navigation.classic`, `footer.simple`, `hero.split`, `about.split-story`, `services.icon-grid` with validated fixtures, keyboard/mobile behavior and scoped styles | `node --test packages/site-spec/test/ws7-implement/*.test.mjs` ([tests](../packages/site-spec/test/ws7-implement/)) |
| WS8 — content variants | [ws8-implement/README.md](../packages/site-spec/src/ws8-implement/README.md) | `cta.banner`, `faq.accordion`, `testimonials.quote-grid`, `gallery.grid`, `contact.contact-details` with validated fixtures and accessible controls | `node --test packages/site-spec/test/ws8-implement/*.test.mjs` ([tests](../packages/site-spec/test/ws8-implement/)) |
| WS9 — two proof sites | [ws9-compose/README.md](../packages/site-spec/src/ws9-compose/README.md) | Nonprofit and home-services proofs using the same components with reordered/omitted/repeated instances and brand changes, committed 375/768/1440 browser evidence, no fake contact or testimonials, module examples | `node --test packages/site-spec/test/ws9-compose/*.test.mjs` ([tests](../packages/site-spec/test/ws9-compose/)) |
| WS10 — independent review | [ws10-independent/README.md](../packages/site-spec/src/ws10-independent/README.md) | Independent contract/architecture/license/dependency/security/asset/manifest/unsafe-markup review and exact-commit owner-acceptance gate; automated proof stays pending owner acceptance | `node --test packages/site-spec/test/ws10-independent/*.test.mjs` ([tests](../packages/site-spec/test/ws10-independent/)) |

Existing files that need no edits: [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), [onboarding/worker.mjs](../onboarding/worker.mjs), [onboarding/migrations/](../onboarding/migrations/), [distribution/release-matrix.json](../distribution/release-matrix.json), [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs), [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs) and [packages/site-spec/start.mjs](../packages/site-spec/start.mjs). Shared wired entry points: [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs), [packages/site-spec/package.json](../packages/site-spec/package.json) and root [package.json](../package.json). WS9's live Chromium rerun `node packages/site-spec/src/ws9-compose/browser-evidence.mjs` stays opt-in; the committed evidence is checked by `node --test packages/site-spec/test/ws9-compose/browser-evidence.test.mjs`. No `packages/design-system`, `packages/site-engine` or `src/design-renderer` is added.

### M3 — 35-variant original component catalog (#313)

The M3 website-architecture streams complete the offline original component catalog under [`packages/site-spec/`](../packages/site-spec/README.md): 35 variants across 18 families with schemas, manifests, scoped styles, fixtures and tests. Every stream is zero-dependency pure ESM with Node-only CLI/demo/repository adapters; none adds a production route, Worker import, Wrangler key/binding, D1 migration, runtime dependency, npm workspace or release-matrix surface. The wiring map — each stream's index, router, app-config and migration surfaces, existing files that need no edits, WS11 plan-path aliases and surfaces that do not apply — is [M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md), guarded by [tests/m3-catalog-wiring-check.mjs](../tests/m3-catalog-wiring-check.mjs). Every suite runs through `npm --prefix packages/site-spec test` in the existing `site-spec` job of [.github/workflows/test.yml](../.github/workflows/test.yml); root `npm test` runs the wiring guard.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS11 — confirmation, conventions and scoped plan | [ws11-confirm/README.md](../packages/site-spec/src/ws11-confirm/README.md) | M2 baseline/version/convention confirmation, nonoverlapping paths, original appearance direction, 35-variant catalog matrix and digest-bound owner approval gate | `node --test packages/site-spec/test/ws11-confirm/*.test.mjs` ([tests](../packages/site-spec/test/ws11-confirm/)) |
| WS12 — shell and hero | [ws12-shell/README.md](../packages/site-spec/src/ws12-shell/README.md) | `navigation.centered`, `navigation.overlay`, `footer.multi-column`, `hero.centered`, manual-only keyboard `hero.slider` with responsive mobile navigation and no forced motion | `node --test packages/site-spec/test/ws12-shell/*.test.mjs` ([tests](../packages/site-spec/test/ws12-shell/)) |
| WS13 — service and story | [ws13-service/README.md](../packages/site-spec/src/ws13-service/README.md) | `about.editorial`, `services.image-grid`, `services.list`, `features.card-grid`, `features.alternating` with typed repeatable items and scoped styles | `node --test packages/site-spec/test/ws13-service/*.test.mjs` ([tests](../packages/site-spec/test/ws13-service/)) |
| WS14 — trust and projects | [ws14-trust/README.md](../packages/site-spec/src/ws14-trust/README.md) | `trust.logo-strip`, `trust.credentials`, `statistics.metrics-grid`, `gallery.project-showcase`, `projects.project-grid`, `projects.progress-cards` with alt/rights metadata and no invented proof | `node --test packages/site-spec/test/ws14-trust/*.test.mjs` ([tests](../packages/site-spec/test/ws14-trust/)) |
| WS15 — conversion | [ws15-conversion/README.md](../packages/site-spec/src/ws15-conversion/README.md) | `testimonials.carousel`, `cta.split`, `pricing.plan-grid`, `contact.split-form` with keyboard controls, verbatim pricing/terms and approved-adapter-only submission | `node --test packages/site-spec/test/ws15-conversion/*.test.mjs` ([tests](../packages/site-spec/test/ws15-conversion/)) |
| WS16 — people and editorial | [ws16-people/README.md](../packages/site-spec/src/ws16-people/README.md) | `team.people-grid`, `team.featured-person`, `blog.article-grid`, `blog.article-list`, `page-introduction.breadcrumb-banner` with typed collections, link semantics and media attribution | `node --test packages/site-spec/test/ws16-people/*.test.mjs` ([tests](../packages/site-spec/test/ws16-people/)) |
| WS17 — registry reconciliation | [ws17-registry/README.md](../packages/site-spec/src/ws17-registry/README.md) | Reconciled 35-variant / 18-family registry and catalog validating schema fixtures, dependencies, versions, IDs, token contrast, duplication and isolated rendering without mutating the frozen 14-variant default registry | `node --test packages/site-spec/test/ws17-registry/*.test.mjs` ([tests](../packages/site-spec/test/ws17-registry/)) |

Existing files that need no edits: [.github/workflows/test.yml](../.github/workflows/test.yml), [package.json](../package.json), [packages/site-spec/index.mjs](../packages/site-spec/index.mjs), [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs), [packages/site-spec/start.mjs](../packages/site-spec/start.mjs), [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), [onboarding/worker.mjs](../onboarding/worker.mjs), [onboarding/migrations/](../onboarding/migrations/), [distribution/release-matrix.json](../distribution/release-matrix.json), [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs), [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) and the frozen M0 contracts ([WS1-READ](../src/ws1-read/index.mjs), [WS2-DEFINE](../src/ws2-define/index.mjs), [WS3-DEFINE](../src/ws3-define/index.mjs)) plus [M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md). Shared wired entry points: [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) and [packages/site-spec/package.json](../packages/site-spec/package.json); WS11 plan-path aliases re-export the canonical slices. No `packages/design-system`, `packages/site-engine` or `src/design-renderer` is added.


### M4 — industry presets, multi-page content, catalog and visual QA (#313)

The M4 website-architecture streams add four responsive editable industry demos, multi-page/one-page composition, the machine-readable local module catalog and preview, continuous browser/visual QA and an independent integration review under [`packages/site-spec/`](../packages/site-spec/README.md). Every stream is zero-dependency pure ESM with Node-only CLI/demo/repository or browser adapters; none adds a production route, Worker import, Wrangler key/binding, D1 migration, runtime dependency, npm workspace or release-matrix surface. The wiring map — each stream's index, router, app-config and migration surfaces, exact accepted catalog revision, existing files that need no edits and surfaces that do not apply — is [M4_WEBSITE_WIRING.md](M4_WEBSITE_WIRING.md), guarded by [tests/m4-website-wiring-check.mjs](../tests/m4-website-wiring-check.mjs). Every suite runs through `npm --prefix packages/site-spec test` in the existing `site-spec` job of [.github/workflows/test.yml](../.github/workflows/test.yml); root `npm test` runs the wiring guard.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS18 — industry presets | [ws18-industry/README.md](../packages/site-spec/src/ws18-industry/README.md) | Nonprofit, home services, wellness/creator and professional services fictional editable demos on the shared 35-variant catalog with distinct visual directions, responsive navigation, accessible primary CTA and owned CSS-only artwork | `node --test packages/site-spec/test/ws18-industry/*.test.mjs` ([tests](../packages/site-spec/test/ws18-industry/)) |
| WS19 — multi-page and one-page composition | [ws19-multi/README.md](../packages/site-spec/src/ws19-multi/README.md) | Seven page types plus one-page layout, collection routes, generated breadcrumbs/internal anchors, route validation, SEO/canonical/sitemap, exact preview, module reuse/repeat and no hardcoded demo links | `node --test packages/site-spec/test/ws19-multi/*.test.mjs` ([tests](../packages/site-spec/test/ws19-multi/)) |
| WS20 — local module catalog and website preview | [ws20-local/README.md](../packages/site-spec/src/ws20-local/README.md) | Machine-readable 35-variant catalog/registry with version/schema/props/fixtures/device widths/brand controls, generated config, exact local preview, loopback-only server, snapshots and authoring docs | `node --test packages/site-spec/test/ws20-local/*.test.mjs` ([tests](../packages/site-spec/test/ws20-local/)) |
| WS21 — continuous QA and visual acceptance | [ws21-run/README.md](../packages/site-spec/src/ws21-run/README.md) | Module/route/asset/negative-schema checks, Playwright at 375/768/1440, keyboard/reduced-motion/overflow and axe-core WCAG 2.2 AA automated checks with screenshots, contact sheets, evidence and independent visual review; no certification claim | `node --test packages/site-spec/test/ws21-run/*.test.mjs` ([tests](../packages/site-spec/test/ws21-run/)) |
| WS22 — independent integration review and release handoff | [ws22-independent/README.md](../packages/site-spec/src/ws22-independent/README.md) | Independent registry/dependency/license/theme-isolation/repeatability/determinism/fixture review, measured loopback mobile Lighthouse performance with recorded conditions/exceptions and a digest-bound release handoff at the exact accepted catalog revision | `node --test packages/site-spec/test/ws22-independent/*.test.mjs` ([tests](../packages/site-spec/test/ws22-independent/)) |

Existing files that need no edits: [.github/workflows/test.yml](../.github/workflows/test.yml), [package.json](../package.json), [packages/site-spec/index.mjs](../packages/site-spec/index.mjs), [packages/site-spec/config.mjs](../packages/site-spec/config.mjs), [packages/site-spec/src/router.mjs](../packages/site-spec/src/router.mjs), [packages/site-spec/start.mjs](../packages/site-spec/start.mjs), [onboarding/wrangler.jsonc](../onboarding/wrangler.jsonc), [onboarding/worker.mjs](../onboarding/worker.mjs), [onboarding/migrations/](../onboarding/migrations/), [distribution/release-matrix.json](../distribution/release-matrix.json), [site/render-site.mjs](../site/render-site.mjs), [site/render-site-bundle.mjs](../site/render-site-bundle.mjs), [packages/site-spec/design-system/](../packages/site-spec/design-system/README.md) and the frozen M0 contracts ([WS1-READ](../src/ws1-read/index.mjs), [WS2-DEFINE](../src/ws2-define/index.mjs), [WS3-DEFINE](../src/ws3-define/index.mjs)) plus [M2_ENGINE_WIRING.md](M2_ENGINE_WIRING.md) and [M3_CATALOG_WIRING.md](M3_CATALOG_WIRING.md). Shared wired entry points: [packages/site-spec/src/index.mjs](../packages/site-spec/src/index.mjs) and [packages/site-spec/package.json](../packages/site-spec/package.json). The WS22 [release handoff](../packages/site-spec/test/ws22-independent/evidence/release-handoff.md) records the exact accepted catalog revision and is `ready-for-owner-release-review` (`selfApproved: false`), not owner release approval, WCAG certification or deployment. No `packages/design-system`, `packages/site-engine` or `src/design-renderer` is added.
### M0 — service-provisioning contracts (#237)

The three M0 contracts of the [universal service provisioning engine](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) are pure modules with offline verification, and all three checks also run inside `npm test`:

| Contract | Owns | Status (per its own header) | Verification |
| --- | --- | --- | --- |
| [WS1-BASELINE.md](contracts/WS1-BASELINE.md) | Measured baseline: ZIP launch and the seven optional services | Baseline recorded, not a provisioning contract | `node --test tests/ws1-baseline-check.mjs` |
| [WS2-PROVISIONING.md](contracts/WS2-PROVISIONING.md) | Versioned manifests, typed adapters, deterministic identity, approvals, receipts, update/uninstall | Implemented contract, ready for owner approval | `node --test tests/ws2-provisioning-check.mjs` |
| [WS3-SECURITY.md](contracts/WS3-SECURITY.md) | Least-privilege scopes, tenant fencing, permits, consent, plan limits, privacy, revocation | Implemented contract, Domain/OAuth signoff pending | `node --test tests/ws3-security-check.mjs` |
| [IMPORTED_SITE_CONTRACTS.md](contracts/IMPORTED_SITE_CONTRACTS.md) | Imported-site edit/preview/approval interfaces (#165) | Approved, revision 2 | Implemented by `onboarding/` and `assistant/` modules covered by `npm test` |

## M1 — shared provisioning engine — `onboarding/`

The three M1 streams of the [universal service provisioning engine](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) implement and test the engine on top of the M0 contracts. They are offline, route-less and provider-less: nothing in the onboarding Worker imports them, and they add no route, Wrangler key or D1 migration, so deployed behavior and service availability are unchanged.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS4 — orchestration | [ws4-orchestration/README.md](../onboarding/ws4-orchestration/README.md) | Shared preflight/review/authorization/provisioning/verification path, typed provider allowlist, owner-bound mutation plans, redacted checkpoints and receipts, retry/resume and ambiguous-response reconciliation | `node --test tests/ws4-orchestration/*.test.mjs` |
| WS5 — lifecycle and failure recovery | [ws5-lifecycle/README.md](../onboarding/ws5-lifecycle/README.md) | Click idempotency, rollback of only the approved run's creations, explicit uninstall/data export, version pinning and safe update approvals | `node --test tests/ws5-lifecycle/*.test.mjs` |
| WS6 — browser activation shell | [activation-shell/README.md](../onboarding/activation-shell/README.md) | Truthful service cards and the Add → review → missing-provider-consent → progress → verified open/manage surface with accessibility and recovery paths; route-less until a separate release binds it | `node --test onboarding/activation-shell.test.mjs` · `npx playwright test tests/ws6-browser/accessibility.spec.mjs` |

`npm test` covers all three Node suites. The [onboarding browser workflow](../.github/workflows/onboarding-browser.yml) runs the WS6 Playwright spec on pull requests and main. The stream READMEs also document the runnable `demo-run.mjs` walkthroughs (not part of CI). Mocked and adversarial coverage is not live-service acceptance.

## M2 — migrate and prove existing services — `onboarding/` and `assistant/`

The M2 streams of the [universal service provisioning engine](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) move services that already exist onto the shared path one at a time. Each reuses the shipped provider, consent and publication code. M2 adds no new onboarding route, Wrangler key or D1 migration; the WS7 review/digest module is consumed by the existing option-execution store, and the forms adapter is not bound to a live execution path.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS7 — forms adapter | [ws7-forms/README.md](../onboarding/ws7-forms/README.md) | Customer-owned Worker/D1/Turnstile, #89 cost/privacy consent, connect-form PR and owner inbox; one fixed standard contact form; exact removal envelope and a promotion gate that rejects local proofs | `node --test tests/ws7-forms/*.test.mjs` |
| WS8 — existing toolkit adapters | [ws8-existing/README.md](../onboarding/ws8-existing/README.md) | Domain, email routing, analytics, SEO/redirects and preview access with per-service mutation review, repeat/resume/reconcile/revoke and a receipt-bound promotion gate; no DNS/MX/mailbox/Access claim without evidence | `node --test tests/ws8-existing/*.test.mjs` |
| WS9 — assistant integration | [assistant provisioning contract](../assistant/provisioning/CONTRACT.md) | Customer-run assistant manifests, update pins, receipts, revoke and lifecycle projected from the WS2/WS3 contracts; Access/GitHub App automation and the runtime stay with #165 | `node --test tests/ws9-assistant/*.test.mjs` · `node --test assistant/setup/provision.test.mjs` |

`npm test` covers all three suites, and the stream READMEs document their `demo-run.mjs` walkthroughs (not part of CI). The WS7 `live-siteverify.mjs` check is opt-in because it calls the real Siteverify endpoint. Owner-only or local evidence never promotes a service: availability follows [`distribution/release-matrix.json`](../distribution/release-matrix.json), and each adapter needs exact mutation review, repeat/resume/revoke coverage and consented live evidence.

## M3 — extensible catalogue and first new service — `onboarding/` and `assistant/`

The three M3 streams of the [universal service provisioning engine](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) add a trusted, versioned catalogue that a new service reuses instead of a second onboarding pipeline. WS10 and WS12 are route-less offline modules. WS11 is a Worker, Wrangler template and D1 migration that the customer deploys into their own Cloudflare account; its reviewed WS2/WS3 catalogue revision is not installed until the owner records a scope decision and the M0 contract owners land the exact patch.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS10 — catalogue and extension SDK | [ws10-catalog/README.md](../onboarding/ws10-catalog/README.md) | Versioned trusted registry built only from reviewed code, compatible-site detection, dependency/permission/cost display and the adapter SDK over the shared WS5 lifecycle; uploaded, cloned and executable manifests are refused | `node --test tests/ws10-catalog/*.test.mjs` |
| WS11 — first new adapter (customer AI chatbot) | [chatbot/README.md](../assistant/chatbot/README.md) | Dated provider availability/limits/embed-security evidence, three owner-selectable scopes with a digest-bound decision and no default, and a grounded public Worker with Turnstile, rate/daily/monthly/Neuron limits, same-site citations and short-lived transcripts, bound to WS10 and the shared lifecycle; no private-assistant or site-edit access and no live claim | `node --test tests/ws11-first/*.test.mjs` |
| WS12 — operational UX | [ws12-operational/README.md](../onboarding/ws12-operational/README.md) | One tenant-fenced installed-service inventory that keeps provisioned, connected and live verified as three separate facts, verified open/manage links, published limits, and staged update/revoke/uninstall decisions over the shared lifecycle | `node --test tests/ws12-operational/*.test.mjs` |

`npm test` covers all three suites and [`tests/m3-wiring-check.mjs`](../tests/m3-wiring-check.mjs) guards the wiring. The stream READMEs document their `demo-run.mjs` / `demo.mjs` / `preview-lifecycle.mjs` walkthroughs (not part of CI). M3 adds no hosted onboarding route, Wrangler key, D1 migration or release-matrix surface: availability is unchanged, and WS11's `/chat`, `/widget.js`, `/chatbot/healthz` and `/chatbot/provenance` routes live in the customer-owned Worker, not `onboard`. Mocked coverage is not live-service acceptance.

## M4 — independent acceptance and release — `onboarding/`

The three M4 streams of the [universal service provisioning engine](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) turn measured QA into an evidence-backed release per service. All three are offline and route-less: nothing in the onboarding Worker imports them, they add no route, Wrangler key or D1 migration, they call no provider and they write no release matrix. A green mocked suite is contract evidence, not live provider evidence or customer acceptance.

| Stream | Module README | Implements | Verification |
| --- | --- | --- | --- |
| WS13 — friction parity QA | [ws13-friction/README.md](../onboarding/ws13-friction/README.md) | One measurement method comparing the existing ZIP launch with service activation for equivalent already-connected accounts: required actions, justified consent/configuration, zero shell/manual secrets or copied identifiers, no duplicate data entry, provider steps recorded separately and a measured (not promised) five-minute target | `node --test tests/ws13-friction/*.test.mjs` |
| WS14 — security and resilience QA | [ws14-security/README.md](../onboarding/ws14-security/README.md) | Independent adversarial review over production entry points and in-process mocks: wrong tenant/account, stale approval, revoked scopes, duplicate clicks, interrupted execution, provider partial success, quota exhaustion, rollback safety, publication SHA and runtime independence, with negative controls on the review itself | `node --test tests/ws14-security/*.test.mjs` |
| WS15 — release and documentation | [ws15-release/README.md](../onboarding/ws15-release/README.md) | Consent-based owner-disposable then independent-customer pilots, redacted records, generated support/uninstall guides from the catalogue, staged rollout and rollback, and digest-bound release-matrix proposals reviewed only by the orchestration owner; release is cumulative and never upgrades a rehearsal | `node --test tests/ws15-release/*.test.mjs` |

`npm test` covers all three suites and [`tests/m4-wiring-check.mjs`](../tests/m4-wiring-check.mjs) guards the wiring. The runnable QA reports stay manual because they surface measured findings rather than a pass/fail gate: `node tests/ws13-friction/run.mjs` (exit 1 while measured services exceed the ZIP baseline), `node tests/ws14-security/run.mjs` (exit 0 for a passed review), and `node tests/ws15-release/run.mjs` (exit 2 while release criteria are blocked). M4 changes no availability: the [release matrix](../distribution/release-matrix.json) still governs every service and only an orchestration-reviewed proposal may change it.

## Product and architecture

- [architecture.html](architecture.html) — interactive customer-journey diagram
- [TWO_FLOW_PRODUCT_ARCHITECTURE.md](TWO_FLOW_PRODUCT_ARCHITECTURE.md) — two entry points, one ownership and publication platform
- [DURABLE-LAUNCH-ARCHITECTURE.md](DURABLE-LAUNCH-ARCHITECTURE.md) — durable launch jobs
- [MULTIPAGE_SITE_BUNDLES.md](MULTIPAGE_SITE_BUNDLES.md) — four-page static business site bundles
- [academy-deploy.md](academy-deploy.md) — Academy (LearnHouse) deploy

## Beta, onboarding and QA

- [BETA_TESTER_HANDOFF.md](BETA_TESTER_HANDOFF.md) — plain-language beta tester guide
- [BETA_QA_ACCEPTANCE.md](BETA_QA_ACCEPTANCE.md) — independent beta acceptance runbook (#21)
- [ONBOARDING_UIUX_HANDOFF.md](ONBOARDING_UIUX_HANDOFF.md) — onboarding UI/UX redesign handoff (#41)
- [OFFLINE_BETA_PREVIEW.md](OFFLINE_BETA_PREVIEW.md) — local preview without accounts or paid services
- [MARKETING_PIPELINE_VISUAL.md](MARKETING_PIPELINE_VISUAL.md) / [marketing-pipeline-preview.html](marketing-pipeline-preview.html) — marketing landing visual handoff

## Post-launch toolkit and optional services

- [POST_LAUNCH_TOOLKIT.md](POST_LAUNCH_TOOLKIT.md) · [POST_LAUNCH_TOOLKIT_AUDIT.md](POST_LAUNCH_TOOLKIT_AUDIT.md) — post-launch website toolkit and its capability/rollout audit (#87)
- [TOOLKIT_DASHBOARD_GAPS.md](TOOLKIT_DASHBOARD_GAPS.md) — dashboard ↔ pipeline alignment (#87)
- [TOOLKIT_PREVIEW_ACCEPTANCE.md](TOOLKIT_PREVIEW_ACCEPTANCE.md) — protected Pages PR preview acceptance
- [POST_LAUNCH_OPTIONS_APPROVALS.md](POST_LAUNCH_OPTIONS_APPROVALS.md) — stored option requests (#88)
- [APPROVED_EXTENSION_CONSUMER.md](APPROVED_EXTENSION_CONSUMER.md) — optional post-launch execution consumer (#88)
- [POST_LAUNCH_ANALYTICS.md](POST_LAUNCH_ANALYTICS.md) — post-launch Web Analytics, read-only foundation (#85)
- [OPTIONAL_SERVICE_BUDGETS.md](OPTIONAL_SERVICE_BUDGETS.md) — Workers/D1/KV/R2 budget review (#89)
- [CUSTOMER_FORM_WORKER.md](CUSTOMER_FORM_WORKER.md) · [FORMS_COST_PRIVACY_APPROVAL.md](FORMS_COST_PRIVACY_APPROVAL.md) · [TURNSTILE_FORM_REVIEW.md](TURNSTILE_FORM_REVIEW.md) — customer-owned forms, cost/privacy approval, Turnstile review (#88/#89)
- [DOMAIN_APPROVAL_REVIEW.md](DOMAIN_APPROVAL_REVIEW.md) — domain approval review (#88)
- [SEO_GIT_PREFLIGHT.md](SEO_GIT_PREFLIGHT.md) · [STATIC_SEO_REVIEW_PROPOSAL.md](STATIC_SEO_REVIEW_PROPOSAL.md) · [STATIC_REDIRECT_REVIEW_PROPOSAL.md](STATIC_REDIRECT_REVIEW_PROPOSAL.md) — SEO/redirect proposals and Git preflight (#88)

## Website updates and managed sites

- [SAFE_WEBSITE_UPDATES.md](SAFE_WEBSITE_UPDATES.md) — safe website changes after launch
- [MANAGED_SITE_CONFIG_MIGRATION.md](MANAGED_SITE_CONFIG_MIGRATION.md) · [MANAGED_SITE_TREE_PREFLIGHT.md](MANAGED_SITE_TREE_PREFLIGHT.md) · [LONG_TERM_SITE_INVENTORY.md](LONG_TERM_SITE_INVENTORY.md) · [PINNED_MANAGED_SIDECAR_READER.md](PINNED_MANAGED_SIDECAR_READER.md) — managed-site foundation (#39)
- [PAGES_PR_PREVIEWS.md](PAGES_PR_PREVIEWS.md) · [PAGES_PR_PREVIEW_SAFETY.md](PAGES_PR_PREVIEW_SAFETY.md) — Pages PR preview policy and safety gate (#86)
- [REVIEWED_HOMEPAGE_REVERT.md](REVIEWED_HOMEPAGE_REVERT.md) — review-only previous-homepage restore plan (#86)

## Agent, domain and release coordination

- [AGENT_DISTRIBUTION_RELEASE.md](AGENT_DISTRIBUTION_RELEASE.md) — distribution/release contract (run `npm run qa:distribution`)
- [SHARED_AGENT_MCP_CONTRACT.md](SHARED_AGENT_MCP_CONTRACT.md) — shared agent MCP/API contract (v1, not deployed)
- [HANDOFF_DOMAIN_OAUTH.md](HANDOFF_DOMAIN_OAUTH.md) — domain and OAuth agent handoff
- [DOMAIN_MCP_BRIDGE_HANDOFF.md](DOMAIN_MCP_BRIDGE_HANDOFF.md) — MCP bridge Worker + D1 handoff

## Design — `docs/design/`

- [personal-assistant/](design/personal-assistant/README.md) — customer-owned assistant design pack: ADRs, threat model, M-run plans (#165)
- [pr53/](design/pr53/README.md) — PR #53 design notes and screenshots
- [pr188/](design/pr188/) — PR #188 review screenshots
