# Launch & Own

Academy LMS (LearnHouse): [docs/academy-deploy.md](docs/academy-deploy.md).

**Describe it. Launch it. Own it.**

Launch & Own is a customer-owned website launch and maintenance platform with **two first-class entry points**: a planned ChatGPT conversational builder/manager and a standalone web onboarding experience for ZIP uploads or manual site creation. Both use the same GitHub/Cloudflare account ownership, preview, approval and publication backend.

> **Hosted browser beta — independent customer acceptance still under QA.** Visit **https://onboard.360web.cloud** to connect your own GitHub and Cloudflare accounts and inspect a one-page website preview. The owner-account B13 rehearsal has created a private GitHub repository and a successful Cloudflare Pages production deployment at the approved commit. Approved HTML matches the repository bytes. **The owner B13 job has since reached `live`, and public HTML SHA-256 matches the approved bytes; a separately consenting customer's launch and approved website edit remain pending** ([Issue #21](https://github.com/mitchelldawkinsjr/launch-and-own/issues/21)). A green CI run or successful Pages build alone is not end-to-end acceptance. Custom forms/domains, bespoke AI designs and a public ChatGPT plugin are not available end-to-end.

**Portable instructions-only Agent Skill:** [skills/launch-and-own/SKILL.md](skills/launch-and-own/SKILL.md) is available to compatible agents for preparation and safe browser handoff. It is **not** an authenticated Claude/ChatGPT publishing connector.

**For agent and connector builders:** [the shared distribution/release contract](docs/AGENT_DISTRIBUTION_RELEASE.md) tracks portable skills, Claude/ChatGPT connectors, owner-approval gates, and beta verification independently. Run `npm run qa:distribution` for current machine-checked status. Skills-only instructions are not authenticated publishing tools.

## Two ways to build and manage a website

**ChatGPT flow (private connected-plugin package; customer rollout pending):** [the Launch & Own plugin package](clients/chatgpt/) is now source-controlled and a personal **private** ChatGPT plugin has been created with the same deployed, OAuth-gated MCP backend (`https://mcp.360web.cloud/mcp`). A customer may describe a simple one-page site, request its exact preview, and be sent to the hosted browser for separate GitHub/Cloudflare linking and explicit launch approval. **Creation of the private plugin does not verify its ChatGPT OAuth connection or complete a live end-to-end launch.** ChatGPT customer availability remains `not_available` in the [release matrix](distribution/release-matrix.json) until connected-client tests, owner acceptance, and orchestration signoff (#43/#55/#21). The older private `elite-site-pipeline` plugin remains skills-only and separate; this integration does not silently replace it. Custom HTML/ZIP files still belong in the browser upload flow.

**Standalone web flow (hosted browser beta):** visit **https://onboard.360web.cloud** to create a simple one-page site **or upload a static website ZIP**, privately preview exact content and separately approve launch. Domain completed a real owner-consented ZIP upload and multi-page publication with **5/5 files matching the public Pages deployment** ([#45 evidence](https://github.com/mitchelldawkinsjr/launch-and-own/issues/45#issuecomment-7087063896)); independent customer acceptance is still pending. A near-limit upload took 95 ms Worker CPU ([#45 measurement](https://github.com/mitchelldawkinsjr/launch-and-own/issues/45#issuecomment-7087096052)), which may exceed free-tier CPU allowances. No ChatGPT or paid AI model is needed for the browser path. UI improvements are tracked in [#41](https://github.com/mitchelldawkinsjr/launch-and-own/issues/41).

**Shared product, not separate silos:** both entry points will use the same tenant/site ownership, provider connections, exact site preview, durable jobs and production-verification pipeline. Read the [two-flow product architecture](docs/TWO_FLOW_PRODUCT_ARCHITECTURE.md) for the complete product contract and coordination.

## Customer experience we're building

1. **Describe:** Explain what your website needs, in ordinary language.
2. **Connect:** Authorize GitHub and Cloudflare through their consent screens; never paste API keys into chat.
3. **Preview:** Review the proposed website, hosting, and resource plan.
4. **Approve:** Explicitly authorize resource creation and any public exposure.
5. **Launch:** Provision resources and verify the **exact approved GitHub commit** serves on Cloudflare Pages.
6. **Maintain:** Request updates conversationally through a reviewed, tested change.

Customers keep ownership of their GitHub repositories and Cloudflare resources. Low/no-cost hosting is a design goal, subject to provider tiers, quota limits, and usage.

## Architecture

Open [`docs/architecture.html`](docs/architecture.html) in a browser for an interactive diagram: step through a customer's journey from first visit to owning a live website, and see which part of the system (onboarding Worker, D1, GitHub, Cloudflare, customer-owned resources) handles each step. Update it when the flow changes.

## Product and design handoff

Launch & Own has a **ChatGPT-first conversational experience (planned)** and a **standalone web experience (hosted beta)** for manually building or importing websites. Both should lead from exact preview through separate publication approval to verifiable customer-controlled hosting.

- [**Standalone web onboarding UI/UX brief**](docs/ONBOARDING_UIUX_HANDOFF.md) — mobile/desktop design direction for manual site creation, ZIP import and account screens ([Issue #41](https://github.com/mitchelldawkinsjr/launch-and-own/issues/41)).
- [**Two-flow product architecture**](docs/TWO_FLOW_PRODUCT_ARCHITECTURE.md) — ChatGPT builder + standalone website sharing one owner, source, approval and publishing platform ([Issue #43](https://github.com/mitchelldawkinsjr/launch-and-own/issues/43)).
- [**Suggested repository About profile**](.github/REPOSITORY_PROFILE.md) — public description, hosted beta URL, discoverability topics and social-preview guidance.
- [**Nontechnical beta tester guide**](docs/BETA_TESTER_HANDOFF.md) — what customers actually see, what is approved and the current live-QA limits.

## Source layout

| Path | Purpose |
| --- | --- |
| `pipeline/` | Customer planning, guarded GitHub and Cloudflare provisioning, OAuth primitives, deployment verification and tests |
| `onboarding/` | Hosted beta OAuth onboarding Worker, D1 migrations, account selection, encrypted sessions, explicit approval and recoverable launch jobs |
| `onboarding/ws4-orchestration/`, `onboarding/ws5-lifecycle/`, `onboarding/activation-shell/` | M1 shared provisioning engine ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): one orchestration path, lifecycle/failure recovery, and the route-less browser activation shell. Offline modules composed from the M0 contracts — no route, app-config key, migration, credential or provider call, so live availability is unchanged; `npm test` runs the WS4/WS5 suites and the WS6 Node suite, and the browser workflow runs the WS6 Playwright spec |
| `onboarding/ws7-forms/`, `onboarding/ws8-existing/`, `assistant/provisioning/` | M2 migrated-service adapters ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): the existing customer-owned forms flow, the domain/email/analytics/SEO-redirects/preview toolkit, and the customer-run assistant's use of the shared manifest/update/lifecycle contracts. Each stream reuses its shipped provider, security and publication path; `npm test` runs the WS7/WS8/WS9 suites |
| `onboarding/ws10-catalog/`, `assistant/chatbot/`, `onboarding/ws12-operational/` | M3 extensible catalogue ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): the versioned trusted service registry and extension SDK, the first new service — a customer-owned AI customer chatbot with a required owner-selected scope — and the installed-service inventory with update/revoke/uninstall paths. WS10/WS12 are route-less offline modules; WS11's Worker, Wrangler template and D1 migration are deployed into the customer's own account. M3 adds no hosted route, app-config key, migration or release claim; `npm test` runs the WS10/WS11/WS12 suites |
| `onboarding/ws13-friction/`, `onboarding/ws14-security/`, `onboarding/ws15-release/` | M4 independent acceptance and release ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): friction parity measurement of the existing ZIP launch against service activation, an independent adversarial security/resilience review of the shared provisioning path, and an evidence-backed per-service release gate with pilots, generated guides, rollout/rollback and digest-bound matrix proposals. Route-less offline modules — no hosted route, app-config key, migration, provider call or write to `distribution/release-matrix.json`; `npm test` runs the WS13/WS14/WS15 suites |
| [`docs/contracts/WS1-READ.md`](docs/contracts/WS1-READ.md), [`docs/contracts/WS2-DEFINE.md`](docs/contracts/WS2-DEFINE.md), [`docs/contracts/WS3-DEFINE.md`](docs/contracts/WS3-DEFINE.md) | M0 website architecture and shared design contracts ([#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)): WS1-READ read-only baseline and proposed ADR, WS2-DEFINE original visual direction/tokens/module IDs/versioning/routes/assets/scoped CSS, WS3-DEFINE typed props/manifest/slots/assets/safety/render-export contracts and owner review digest. Proposed, awaiting owner approval; contract definition only — no renderer, route, app-config key, migration, package or availability change. Wiring map: [docs/M0_DEFINE_WIRING.md](docs/M0_DEFINE_WIRING.md) |
| [`src/ws1-read/index.mjs`](src/ws1-read/index.mjs), [`src/ws2-define/index.mjs`](src/ws2-define/index.mjs), [`src/ws3-define/index.mjs`](src/ws3-define/index.mjs) | Machine-readable M0 design contract modules with explicit index exports and fixtures under `tests/fixtures/ws1-read/`, `tests/fixtures/ws2-define/` and `tests/fixtures/ws3-define/`. Pure modules — no routes, Worker imports, provider calls or credentials; `npm test` runs [tests/ws1-read-check.mjs](tests/ws1-read-check.mjs), [tests/ws2-define-check.mjs](tests/ws2-define-check.mjs), [tests/ws3-define-check.mjs](tests/ws3-define-check.mjs) and [tests/m0-define-wiring-check.mjs](tests/m0-define-wiring-check.mjs) through the existing `tests/*-check.mjs` glob |
| [`packages/site-spec/design-system/`](packages/site-spec/design-system/README.md) | M1 WS4 original design system ([#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread [#328](https://github.com/mitchelldawkinsjr/launch-and-own/issues/328)): original tokens, two contrasting presets (`fieldnote`, `signal`), light/dark modes, configurable contrast-checked branding, scoped styles and accessible reusable primitives (layout, surface, typography, button, media, cards, focus, reduced motion). Record: [docs/contracts/WS4-DESIGN-SYSTEM.md](docs/contracts/WS4-DESIGN-SYSTEM.md); pure zero-dependency ESM with a runnable demo, no routes/Worker imports/config/migrations/provider calls; `npm test` runs [tests/ws4-design-system-check.mjs](tests/ws4-design-system-check.mjs) |
| `docs/contracts/` | Shared boundary contracts, including the M0 service-provisioning contracts — [WS1 baseline](docs/contracts/WS1-BASELINE.md), [WS2 provisioning](docs/contracts/WS2-PROVISIONING.md) and [WS3 security and cost](docs/contracts/WS3-SECURITY.md) ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)) |
| `src/ws1-baseline/`, `src/ws2-provisioning/`, `src/ws3-security/` | Machine-readable M0 contract modules: the measured baseline inventory, the typed manifest/adapter/approval/receipt boundary, and least-privilege scope, fencing and permit rules. Pure modules — no routes, provider calls or credentials; `npm test` runs their `tests/*-check.mjs` verification |
| `skills/launch-and-own/` | Portable instructions-only agent skill (browser handoff; not connected publishing) |
| `clients/claude-plugin/` | Thin Claude Code plugin wrapper around that skill (`claude --plugin-dir`; not marketplace-published) |
| `clients/chatgpt/` | Private OAuth-connected plugin package for the shared MCP bridge; ChatGPT client OAuth/owner linking and release acceptance still pending |
| `.github/workflows/test.yml` | Independent product CI |
| `EXPORT-MANIFEST.json` | Provenance and customer-data exclusions |

**This repository does not contain the reference customer's website or contact form.** It is a product-only extraction from the existing verified reference implementation; the original site's GitHub repository and Cloudflare Pages connection remain unchanged.

## Use standalone hosted browser onboarding — no coding needed

Open **https://onboard.360web.cloud** with your own GitHub and Cloudflare accounts. Follow the [plain-language tester guide](docs/BETA_TESTER_HANDOFF.md) to review OAuth permissions, choose a provider account, create a one-page site **or upload a static ZIP**, inspect the exact preview and decide whether to approve resource creation. **An owner-account live launch has passed exact SHA/HTML verification; independently consenting customer acceptance and post-launch editing remain open in #21.** The customer owns the resulting private GitHub and Cloudflare resources if provisioned.

## Optional offline developer preview

The [offline preview exporter](docs/OFFLINE_BETA_PREVIEW.md) produces production-renderer HTML without GitHub/Cloudflare accounts, AI inference or publication. Requires **Node.js 22.5+** (`node:sqlite` is unavailable in Node 22.0.0).

```sh
npm run demo:export
npm run demo:serve
```

Open `http://127.0.0.1:4173/` on the same computer. This four-page fictional sample is **not** the hosted one-page customer launch. For a custom brief, run `node scripts/export-preview.mjs --input <input-file> --out <new-directory>` directly and choose a new folder; the exporter won't overwrite existing output. Generated hashes prove preview consistency, **not publication**.


## Develop and test

Node.js **22.5+** required (`node:sqlite`):

```sh
npm test
node --check onboarding/worker.mjs
npm run preflight:onboarding
```

Tests use simulated provider APIs and an in-memory D1-compatible SQLite adapter. Passing tests do **not** establish real customer OAuth or deployment.

The same `npm test` run verifies the M0 provisioning contracts ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): `tests/ws1-baseline-check.mjs` keeps the [WS1 baseline](docs/contracts/WS1-BASELINE.md) honest against this repository, and `tests/ws2-provisioning-check.mjs` / `tests/ws3-security-check.mjs` enforce the [WS2 provisioning](docs/contracts/WS2-PROVISIONING.md) and [WS3 security and cost](docs/contracts/WS3-SECURITY.md) contract invariants. Contract status follows each document's own header; WS3's Domain/OAuth signoff is still pending. See [docs/README.md](docs/README.md) for the documentation index.

`npm test` also runs the M0 website-architecture and design checks ([#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)): [tests/ws1-read-check.mjs](tests/ws1-read-check.mjs), [tests/ws2-define-check.mjs](tests/ws2-define-check.mjs), [tests/ws3-define-check.mjs](tests/ws3-define-check.mjs) and [tests/m0-define-wiring-check.mjs](tests/m0-define-wiring-check.mjs). WS1-READ records the read-only baseline of the current site spec, renderers, import/export and preview boundaries plus the proposed `ADR-WS1-READ-001`; WS2-DEFINE defines the two original presets, color modes, semantic tokens, module IDs, site-spec versioning, route/asset rules and scoped CSS; WS3-DEFINE defines typed props, manifest/dependencies, deterministic IDs/static routing, shell slots, asset rights, safety, render/export contracts, CI gates, module fixtures, package scopes and the owner review plan digest. All three remain proposed and awaiting owner approval; [docs/M0_DEFINE_WIRING.md](docs/M0_DEFINE_WIRING.md) records each stream's index, router, app-config and migration map (including existing files that need no edits) and the surfaces that do not apply. M0 design wiring adds no route, Worker import, Wrangler key/binding, D1 migration, npm package/workspace or release-matrix surface: the existing [package.json](package.json) `tests/*-check.mjs` glob and [CI workflow](.github/workflows/test.yml) entry point are unchanged, and a green check is not owner approval or live-service acceptance.

`npm test` also runs the M1 WS4 design-system check ([#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313) / [#328](https://github.com/mitchelldawkinsjr/launch-and-own/issues/328)): [tests/ws4-design-system-check.mjs](tests/ws4-design-system-check.mjs). The implementation lives in [packages/site-spec/design-system/](packages/site-spec/design-system/README.md) with record [docs/contracts/WS4-DESIGN-SYSTEM.md](docs/contracts/WS4-DESIGN-SYSTEM.md) and a runnable `node packages/site-spec/design-system/demo.mjs --out /tmp/ws4-design-preview` demo; it adds no route, Worker import, Wrangler key, migration, provider call or release-matrix surface. Coverage includes independent contrast checks for every preset × light/dark × density combination, branding contrast refusal, scoped-CSS contract validation/tampering, responsive breakpoint rules, focus/reduced-motion rules and rendered-document safety.

`npm test` also runs the M1 shared-provisioning suites ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): `tests/ws4-orchestration/*.test.mjs`, `tests/ws5-lifecycle/*.test.mjs` and `onboarding/activation-shell.test.mjs`. The WS6 Playwright accessibility spec (`tests/ws6-browser/accessibility.spec.mjs`) runs through `npm run test:browser` in the [browser workflow](.github/workflows/onboarding-browser.yml) on pull requests and main. M1 adds no routes, app-config keys or migrations, so deployed onboarding behavior and service availability are unchanged. Stream details: [WS4 orchestration](onboarding/ws4-orchestration/README.md), [WS5 lifecycle](onboarding/ws5-lifecycle/README.md) and [WS6 activation shell](onboarding/activation-shell/README.md).

`npm test` also runs the M2 migration suites ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): `tests/ws7-forms/*.test.mjs`, `tests/ws8-existing/*.test.mjs` and `tests/ws9-assistant/*.test.mjs`. WS7 reuses the shipped forms Worker/D1/Turnstile, #89 consent, connect-form pull request and owner inbox; WS8 moves domain, email routing, analytics, SEO/redirects and preview access one service at a time with their own DNS and publication guards; WS9 has the customer-run assistant consume the shared WS2/WS3 manifest and lifecycle contracts. M2 adds no new onboarding Worker route, Wrangler key or D1 migration: the WS7 review/digest module is imported by the existing option-execution store, while the adapter itself is not bound to a live execution path, and WS9's `/provenance` route belongs to the customer-owned assistant Worker rather than `onboard`. Availability is unchanged, and mocked coverage is not live-service acceptance. Stream details: [WS7 forms](onboarding/ws7-forms/README.md), [WS8 existing toolkit](onboarding/ws8-existing/README.md) and [WS9 assistant contract](assistant/provisioning/CONTRACT.md).

`npm test` also runs the M3 catalogue suites ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): `tests/ws10-catalog/*.test.mjs`, `tests/ws11-first/*.test.mjs` and `tests/ws12-operational/*.test.mjs`. WS10 is the versioned trusted registry, compatible-site detection and extension SDK a new adapter reuses; WS11 is the first new service, a customer-owned AI customer chatbot with a required owner-selected scope, dated provider evidence and a grounded public Worker; WS12 is the installed-service inventory that keeps provisioned, connected and live verified separate and stages update/revoke/uninstall over the shared lifecycle. M3 adds no hosted onboarding route, Wrangler key or D1 migration, and no release-matrix surface: WS11's `/chat`, `/widget.js`, `/chatbot/healthz` and `/chatbot/provenance` routes and its database belong to the customer's own Cloudflare account, and its reviewed WS2/WS3 catalogue revision stays uninstalled until the owner records a scope decision. Availability is unchanged, and mocked coverage is not live-service acceptance. Stream details: [WS10 catalogue](onboarding/ws10-catalog/README.md), [WS11 customer chatbot](assistant/chatbot/README.md) and [WS12 operational UX](onboarding/ws12-operational/README.md).

`npm test` also runs the M4 independent-acceptance suites ([#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237)): `tests/ws13-friction/*.test.mjs`, `tests/ws14-security/*.test.mjs` and `tests/ws15-release/*.test.mjs`, and [`tests/m4-wiring-check.mjs`](tests/m4-wiring-check.mjs) guards that wiring. WS13 measures the existing ZIP launch against service activation for equivalent already-connected accounts: required owner actions, justified consent/configuration, zero shell/manual secrets or identifiers, no duplicate data entry, unavoidable provider steps recorded separately, and a **measured, not promised** five-minute target. WS14 is an independent adversarial review of the shared path — wrong tenant/account, stale approval, revoked scopes, duplicate clicks, interrupted execution, provider partial success, quota exhaustion, rollback safety, publication SHA and runtime independence — run against in-process mocks over production entry points. WS15 turns measured QA into a per-service release record with consent-based owner-disposable then independent-customer pilots, redacted evidence, generated support/uninstall guides, staged rollout and rollback, and release-matrix proposals that change nothing until the orchestration owner reviews the exact digest. M4 adds no hosted onboarding route, Wrangler key or D1 migration and writes no release matrix or availability claim; a green mocked suite is not live-service acceptance. Stream details: [WS13 friction parity](onboarding/ws13-friction/README.md), [WS14 security and resilience](onboarding/ws14-security/README.md) and [WS15 release and documentation](onboarding/ws15-release/README.md).

## Domain and OAuth agent handoff

The [Domain/OAuth handoff](docs/HANDOFF_DOMAIN_OAUTH.md) records the authorized single `onboard.360web.cloud` host, provider callback settings, DNS/publisher checks and responsibilities. **Domain/OAuth has confirmed:** verified TLS on the custom domain; public GitHub App and Cloudflare OAuth client; successful owner sign-ins and Cloudflare account selection; GitHub App **Pull requests: write** permission separately approved and verified.

**Remaining acceptance gate:** owner-account B13 production commit and public HTML match, but an **independent consenting customer** and an **approved edit/PR/merge/verification** must still be tested; see [Issue #21](https://github.com/mitchelldawkinsjr/launch-and-own/issues/21). Do not modify provider app permissions, OAuth clients, DNS or the live Worker during an active owner rehearsal without coordinating on [Issue #2](https://github.com/mitchelldawkinsjr/launch-and-own/issues/2).


## Optional AI-assisted website copy

Customers can enter a plain-language business brief and ask for an **editable first draft** of their headline, about section and service labels. AI output is strictly validated as structured text, not HTML/JavaScript. The customer's supplied business name, theme and contact email remain under their control. The draft is **never provisioned or saved as an approved plan** until the customer submits a separate preview and explicitly approves it. The manual editor works without AI.

This option is **disabled unless the backend operator configures** an approved Cloudflare Workers AI binding named `AI` and a model identifier in `SITE_AI_MODEL`. Inference can incur usage charges; no AI binding is automatically enabled or deployed by this repository. See [onboarding setup](onboarding/README.md). The domain/OAuth agent owns the Wrangler file and must coordinate configuration with the product owner.

## Reviewable website updates (release candidate)

The reusable [safe website update module](docs/SAFE_WEBSITE_UPDATES.md) binds customer-reviewed HTML SHA-256 and an observed base commit to a managed GitHub repository and creates/reuses **only** a feature-branch pull request. The customer reviews and manually merges it; Cloudflare must then show the exact merged commit **and** approved public HTML.

Authenticated one-page editing, exact previews, separately approved PR creation and post-merge verification are implemented in onboarding (`/site-update*`; see [PR #31](https://github.com/mitchelldawkinsjr/launch-and-own/pull/31) and [docs/SAFE_WEBSITE_UPDATES.md](docs/SAFE_WEBSITE_UPDATES.md)). GitHub App `Pull requests: write` is granted. Matrix access stays gated until an owner-live edit walkthrough on [#21](https://github.com/mitchelldawkinsjr/launch-and-own/issues/21).


## Operator onboarding prerequisites

The beta Worker is hosted at `onboard.360web.cloud`, with a dedicated beta D1 migrated through **0004**, and configured public GitHub/Cloudflare OAuth apps. The D1 binding is recorded in `onboarding/wrangler.jsonc`; it must **never** be replaced by a customer's contact-form database. Cloudflare's separate **Workers & Pages GitHub App** still needs access to each newly created customer-owned private repository for Pages builds. See [onboarding/README.md](onboarding/README.md).

All live Worker releases are coordinated by Domain and QA on [Issue #2](https://github.com/mitchelldawkinsjr/launch-and-own/issues/2). No owner/tester should paste an OAuth code or access token into GitHub issues, screenshots or chat.


## Project status

- **Manual one-page design, preview, explicit approval:** implemented on the hosted beta.
- **GitHub and Cloudflare OAuth sign-in/account selection:** public and live-verified by the Domain/OAuth operator.
- **Customer-owned private repository and Pages provisioning:** implemented with durable D1 jobs and local simulations. The **B13 owner rehearsal created a real private GitHub repository and deployed Pages at the approved commit, with matching public HTML SHA-256 and `live` job status**; independent-customer acceptance and the update flow remain [Issue #21](https://github.com/mitchelldawkinsjr/launch-and-own/issues/21).
- **Exact GitHub commit and public HTML verification:** implemented and **verified against the live owner-account B13 site** (matching full commit and SHA-256), while independent-customer acceptance is pending.
- **Optional AI-assisted website copy:** structured and editable, but unavailable unless an operator explicitly configures an approved Workers AI binding/model.
- **Reviewable website maintenance UI:** implemented and tested in [draft PR #31](https://github.com/mitchelldawkinsjr/launch-and-own/pull/31); **not yet released**.
- **Four-page Home/About/Services/Contact bundles:** deterministically rendered and locally previewable, but not exposed in the hosted editor.
- **ZIP import:** **enabled in hosted browser beta**, with owner-tested private preview, separate approval, and exact 5/5-file deployment matching ([#45](https://github.com/mitchelldawkinsjr/launch-and-own/issues/45#issuecomment-7087063896)); independently consenting customer acceptance and quota/CPU review remain open.
- **Forms, customer domains, bespoke AI design and ChatGPT plugin:** separate future milestones; not yet available end to end.
- **Offline preview/demo:** available with Node 22.5+ (developer option); see [tester handoff](docs/BETA_TESTER_HANDOFF.md).
- **Source reuse license:** not yet selected. Public GitHub visibility is not a license.


**Product:** Launch & Own · **Tagline:** Describe it. Launch it. Own it.
