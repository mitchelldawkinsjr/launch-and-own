# Launch & Own — contributor guidance

Launch & Own is a customer-owned conversational website launch platform, **not** a single customer website.

- Preserve the promise **Describe it. Launch it. Own it.**, but distinguish implemented, simulated, and live-verified functionality.
- Require tenant ownership checks, explicit resource-creation approval, private tokens, and GitHub SHA-pinned deployment verification.
- Keep onboarding D1 separate from every customer's contact-form data.
- Never commit or expose GitHub/Cloudflare tokens, OAuth client secrets, personal submissions, or encryption keys.
- Run `npm test` and use a PR with passing CI for changes.
- Do not claim hosted OAuth onboarding is live without real consent, infrastructure, and independent customer acceptance.

## Cross-agent distribution and release

- [Issue #55](https://github.com/mitchelldawkinsjr/launch-and-own/issues/55) is the coordination umbrella; [Issue #43](https://github.com/mitchelldawkinsjr/launch-and-own/issues/43) owns the shared authenticated MCP/API. Keep portable skills and Claude/ChatGPT clients thin; **never** implement a second publishing stack or grant agents unilateral resource-creation authority.
- Review [the distribution release matrix](distribution/release-matrix.json) and [release guide](docs/AGENT_DISTRIBUTION_RELEASE.md) before claiming beta/public capabilities. Run `npm run qa:distribution` plus `npm test`. Owner-only live evidence is **not** independent customer acceptance. Request orchestration review before changing the release matrix.
- Domain/OAuth owns Launch & Own's provider permissions, secrets and production deployments. Keep ZIP hosted-disabled until R2/private preview acceptance (#45). Coordinate shared Worker edits between draft PRs #31 and #53.

## Universal service provisioning contracts (#237)

M0 of [the provisioning-engine epic](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) is contract-first. Read the published contracts before touching any provisioning, activation or adapter path:

- [WS1 baseline](docs/contracts/WS1-BASELINE.md) — measured owner journeys, provider approvals, scopes, live status and reusable modules. A unified journey must not exceed this ceiling without an explicit owner decision.
- [WS2 provisioning](docs/contracts/WS2-PROVISIONING.md) — versioned manifests, typed adapters, deterministic resource identity, exact approval digests, lifecycle states and receipts. No arbitrary manifest-driven provider calls.
- [WS3 security and cost](docs/contracts/WS3-SECURITY.md) — least-privilege incremental grants, tenant fencing, short-lived credentials, explicit consent, provider plan limits, privacy/retention, replay and revocation; no durable central customer credentials. Domain/OAuth signoff is still pending, so M0 reports ready only after the owner approves the exact files.

The machine-readable sources are `src/ws1-baseline/`, `src/ws2-provisioning/` and `src/ws3-security/`, and `npm test` runs their checks (`tests/ws1-baseline-check.mjs`, `tests/ws2-provisioning-check.mjs`, `tests/ws3-security-check.mjs`). Build on these contracts; do not fork a second provisioning path, and do not treat a green contract check as live-service acceptance.

## M0 website architecture and design contracts (#313)

M0 of the website-architecture milestone ([#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)) is contract-first and proposed. Read the contracts and the [wiring record](docs/M0_DEFINE_WIRING.md) before touching a site-spec, renderer, design preset, module ID, route/asset, export or safety path:

- [WS1-READ baseline and ADR](docs/contracts/WS1-READ.md) — read-only baseline of the current site spec, renderer, import/export and preview boundaries, plus `ADR-WS1-READ-001`. Machine-readable source: [src/ws1-read/index.mjs](src/ws1-read/index.mjs). Verification: `node --test tests/ws1-read-check.mjs` ([tests/ws1-read-check.mjs](tests/ws1-read-check.mjs)).
- [WS2-DEFINE visual direction and contracts](docs/contracts/WS2-DEFINE.md) — two original presets (`fieldnote`, `signal`) with light/dark color modes, semantic token contract, module family/variant IDs, site-spec versioning, route/asset rules, fixtures, authoring standards, privacy/provenance and scoped CSS/instance IDs. Machine-readable source: [src/ws2-define/index.mjs](src/ws2-define/index.mjs). Verification: `node --test tests/ws2-define-check.mjs` ([tests/ws2-define-check.mjs](tests/ws2-define-check.mjs)).
- [WS3-DEFINE validation, render/export and boundaries](docs/contracts/WS3-DEFINE.md) — typed props, manifest/version/dependencies, deterministic IDs and static routing, shell slots, asset rights/status, escaped content/validated URLs, no arbitrary HTML/JS/classes/secrets, render/export contracts, CI gates, module fixture format, package scopes and owner review plan digest. Machine-readable source: [src/ws3-define/index.mjs](src/ws3-define/index.mjs). Verification: `node --test tests/ws3-define-check.mjs` ([tests/ws3-define-check.mjs](tests/ws3-define-check.mjs)).

The checks run through the existing `tests/*-check.mjs` glob in `npm test`, which the existing [CI workflow](.github/workflows/test.yml) already runs; [tests/m0-define-wiring-check.mjs](tests/m0-define-wiring-check.mjs) guards the wiring. [docs/M0_DEFINE_WIRING.md](docs/M0_DEFINE_WIRING.md) records each stream's index, router, app-config and migration map, including existing files that need no edit ([onboarding/wrangler.jsonc](onboarding/wrangler.jsonc), [onboarding/worker.mjs](onboarding/worker.mjs), [onboarding/migrations/](onboarding/migrations/), [package.json](package.json), [.github/workflows/test.yml](.github/workflows/test.yml), [distribution/release-matrix.json](distribution/release-matrix.json), [site/render-site.mjs](site/render-site.mjs), [site/render-site-bundle.mjs](site/render-site-bundle.mjs)) and the surfaces that do not apply. M0 design wiring adds no route, Worker import, Wrangler key/binding, D1 migration, npm package/workspace or release-matrix surface; `packages/site-spec`, `packages/design-system`, `packages/site-engine` and a renderer directory do not apply. Do not implement a renderer/exporter, add a route/config/migration/package, or fork a second publishing/preview stack before owner approval of `ADR-WS1-READ-001` and the WS2/WS3 contracts; a green contract check is not owner approval or live acceptance.

## M1 shared provisioning engine (#237)

M1 composes the M0 contracts into one orchestration path, a lifecycle layer and a route-less browser activation shell. Read the stream README before changing an orchestration, activation or recovery path:

- [WS4 orchestration](onboarding/ws4-orchestration/README.md) — preflight, review, authorization, provisioning/integration dispatch, verification, redacted checkpoints and receipts, safe retry/resume and reconciliation of ambiguous provider responses.
- [WS5 lifecycle](onboarding/ws5-lifecycle/README.md) — one-job click idempotency, rollback limited to the approved run's own creations, explicit uninstall/data export, version pinning and safe update approvals.
- [WS6 activation shell](onboarding/activation-shell/README.md) — truthful service cards and the Add → review → missing-provider-consent → progress → verified open/manage surface. It reuses signed-in discovery and never asks for terminal commands, credentials, resource ids or already-known account data.

The wiring entry points are `onboarding/ws4-orchestration/index.mjs`, `onboarding/ws5-lifecycle/index.mjs` and `onboarding/activation-shell/index.mjs`. `npm test` runs the WS4/WS5 suites and the WS6 Node suite; the [browser workflow](.github/workflows/onboarding-browser.yml) runs the WS6 Playwright accessibility spec on pull requests and main. M1 is offline-only: `onboarding/worker.mjs` does not import these modules, and M1 adds no route, app-config key or migration, so live availability is unchanged. Do not bind a route or change availability without a separate release approval, and do not fork a second provisioning path. A green mocked suite is not live service acceptance.

## M2 migrated-service adapters (#237)

M2 moves the services that already exist onto the same shared path without rebuilding them. Read the stream README or contract before changing an adapter, activation, publication or revocation path:

- [WS7 forms adapter](onboarding/ws7-forms/README.md) — reuses the customer-owned Worker, D1, Turnstile, #89 cost/privacy consent, connect-form pull request and owner inbox. Supports the standard contact form; the advanced intake builder is out of scope.
- [WS8 existing toolkit adapters](onboarding/ws8-existing/README.md) — custom domain, email routing, visitor insights, SEO/redirects and preview access incrementally, each keeping its own security, DNS and publication checks. No unsafe DNS/MX change and no mailbox-hosting or delivery claim without evidence.
- [WS9 assistant integration](assistant/provisioning/CONTRACT.md) — the customer-run assistant consumes the shared manifest, update and lifecycle contracts; #165 owns assistant-specific Access/GitHub App automation, the editor and its independent runtime.

The entry points are `onboarding/ws7-forms/index.mjs`, `onboarding/ws8-existing/index.mjs` and `assistant/provisioning/` (`contract.mjs`, `run.mjs`). `npm test` runs `tests/ws7-forms/*.test.mjs`, `tests/ws8-existing/*.test.mjs` and `tests/ws9-assistant/*.test.mjs`; `tests/m2-wiring-check.mjs` guards that wiring. M2 adds no new onboarding route, Wrangler key or D1 migration: the WS7 review/digest module is imported by the existing option-execution store, while the forms adapter itself is not bound to a live execution path, and WS9's assistant Worker `/provenance` route is part of the customer-owned deployment. Migrate one service at a time; do not block other services on the assistant, do not bind a route or change availability without a separate release approval, and do not fork a second publishing or provisioning path. Each adapter needs exact mutation review, repeat/resume/revoke coverage and consented live evidence before promotion; a green mocked suite is not live service acceptance.

## M3 extensible catalogue and first new service (#237)

M3 adds the extension SDK, the first new service and its operational surface on top of the shared path. Read the stream README or contract before changing a catalogue, adapter, chatbot or inventory path:

- [WS10 catalogue and extension SDK](onboarding/ws10-catalog/README.md) — versioned trusted registry built only from reviewed code, compatible-site detection, dependency/permission/cost display, and the adapter SDK plus fixture that reuse the shared WS5 lifecycle. No uploaded, cloned or executable service manifest.
- [WS11 customer AI chatbot](assistant/chatbot/README.md) — the first new adapter: dated provider evidence, three owner-selectable scopes with no default, and a customer-owned public Worker/D1/Turnstile deployment. It is not the private maintenance assistant and must never gain site-edit, repository or owner-credential access.
- [WS12 operational UX](onboarding/ws12-operational/README.md) — the installed-service inventory that keeps provisioned, connected and live verified separate, verified open/manage links, published limits, and staged update/revoke/uninstall decisions over the shared lifecycle.

The entry points are `onboarding/ws10-catalog/index.mjs`, `assistant/chatbot/index.mjs` and `onboarding/ws12-operational/index.mjs`. `npm test` runs `tests/ws10-catalog/*.test.mjs`, `tests/ws11-first/*.test.mjs` and `tests/ws12-operational/*.test.mjs`; `tests/m3-wiring-check.mjs` guards that wiring. M3 adds no hosted onboarding route, Wrangler key, D1 migration or release-matrix surface: WS11's Worker config and migration belong to the customer's account. The reviewed WS11 catalogue revision stays uninstalled until the owner records a scope decision and the M0 contract owners land its `WIRING_PATCH` in `src/ws2-provisioning/` and `src/ws3-security/`; do not add a service to the registry without those reviewed rules, and do not fork a second onboarding pipeline. A green mocked suite is not live service acceptance.

## M4 independent acceptance and release (#237)

M4 turns measured QA into an evidence-backed release per service without widening availability. Read the stream README before changing a friction measurement, security probe, pilot record, guide, rollout or matrix-proposal path:

- [WS13 friction parity QA](onboarding/ws13-friction/README.md) — measures the existing ZIP launch against service activation for equivalent already-connected accounts: required owner actions, justified consent/configuration, zero shell/manual secrets or copied identifiers, no duplicate data entry, unavoidable provider steps recorded separately, and a measured (never promised) five-minute target.
- [WS14 security and resilience QA](onboarding/ws14-security/README.md) — an independent adversarial review over production entry points and in-process mocks: wrong tenant/account, stale approval, revoked scopes, duplicate clicks, interrupted execution, provider partial success, quota exhaustion, rollback safety, publication SHA and runtime independence, including negative controls on the review.
- [WS15 release and documentation](onboarding/ws15-release/README.md) — consent-based owner-disposable then independent-customer pilots, redacted evidence, generated support/uninstall guides, staged rollout and rollback, and digest-bound release-matrix proposals reviewed only by the orchestration owner.

The entry points are `onboarding/ws13-friction/index.mjs`, `onboarding/ws14-security/index.mjs` and `onboarding/ws15-release/index.mjs`. `npm test` runs `tests/ws13-friction/*.test.mjs`, `tests/ws14-security/*.test.mjs` and `tests/ws15-release/*.test.mjs`; `tests/m4-wiring-check.mjs` guards that wiring. M4 adds no hosted onboarding route, Wrangler key or D1 migration and never writes `distribution/release-matrix.json`: a release is cumulative, an owner disposable run never becomes independent acceptance, and a matrix change is applied in memory only after an orchestration review of the exact proposal digest. Do not edit the matrix or claim general availability from these suites; run the measured reports (`tests/ws13-friction/run.mjs`, `tests/ws14-security/run.mjs`, `tests/ws15-release/run.mjs`) separately when their findings are being reviewed. A green mocked suite is not live-service acceptance.

## Customer-owned assistant (#165)

These rules apply the ones above to the planned customer-owned assistant. Its design is in [PR #170](https://github.com/mitchelldawkinsjr/launch-and-own/pull/170) (`docs/design/personal-assistant/`). It's design-only until M1.5 acceptance.

- **Not a second publishing stack.** The assistant may only run the same WS2/WS3 editing, preview and PR library the hosted product uses, relocated rather than forked. It must follow the same [approval contract](docs/contracts/IMPORTED_SITE_CONTRACTS.md). A separate or reimplemented publishing path is still prohibited.
- **Who deploys what.** Domain/OAuth owns Launch & Own's central permissions, secrets and production, and signs off each upstream assistant template release. Deployments into a customer's own GitHub and Cloudflare accounts are run and owned by the customer. Launch & Own never holds a durable credential for them and never expands its OAuth scopes for them without a Domain review.
- **No agent provisioning.** The model inside the assistant never creates, changes or deletes provider resources. It may cause a branch and PR only after an owner approval bound to the exact revision. If the owner chose *Approve and publish* (2026-11-26), the server, not the model, merges that exact PR under the guards in the imported-site contract. Provisioning, updates and uninstall are run by the customer with explicit consent.
