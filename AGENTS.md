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

## M1 shared provisioning engine (#237)

M1 composes the M0 contracts into one orchestration path, a lifecycle layer and a route-less browser activation shell. Read the stream README before changing an orchestration, activation or recovery path:

- [WS4 orchestration](onboarding/ws4-orchestration/README.md) — preflight, review, authorization, provisioning/integration dispatch, verification, redacted checkpoints and receipts, safe retry/resume and reconciliation of ambiguous provider responses.
- [WS5 lifecycle](onboarding/ws5-lifecycle/README.md) — one-job click idempotency, rollback limited to the approved run's own creations, explicit uninstall/data export, version pinning and safe update approvals.
- [WS6 activation shell](onboarding/activation-shell/README.md) — truthful service cards and the Add → review → missing-provider-consent → progress → verified open/manage surface. It reuses signed-in discovery and never asks for terminal commands, credentials, resource ids or already-known account data.

The wiring entry points are `onboarding/ws4-orchestration/index.mjs`, `onboarding/ws5-lifecycle/index.mjs` and `onboarding/activation-shell/index.mjs`. `npm test` runs the WS4/WS5 suites and the WS6 Node suite; the [browser workflow](.github/workflows/onboarding-browser.yml) runs the WS6 Playwright accessibility spec on pull requests and main. M1 is offline-only: `onboarding/worker.mjs` does not import these modules, and M1 adds no route, app-config key or migration, so live availability is unchanged. Do not bind a route or change availability without a separate release approval, and do not fork a second provisioning path. A green mocked suite is not live service acceptance.

## Customer-owned assistant (#165)

These rules apply the ones above to the planned customer-owned assistant. Its design is in [PR #170](https://github.com/mitchelldawkinsjr/launch-and-own/pull/170) (`docs/design/personal-assistant/`). It's design-only until M1.5 acceptance.

- **Not a second publishing stack.** The assistant may only run the same WS2/WS3 editing, preview and PR library the hosted product uses, relocated rather than forked. It must follow the same [approval contract](docs/contracts/IMPORTED_SITE_CONTRACTS.md). A separate or reimplemented publishing path is still prohibited.
- **Who deploys what.** Domain/OAuth owns Launch & Own's central permissions, secrets and production, and signs off each upstream assistant template release. Deployments into a customer's own GitHub and Cloudflare accounts are run and owned by the customer. Launch & Own never holds a durable credential for them and never expands its OAuth scopes for them without a Domain review.
- **No agent provisioning.** The model inside the assistant never creates, changes or deletes provider resources. It may cause a branch and PR only after an owner approval bound to the exact revision. If the owner chose *Approve and publish* (2026-11-26), the server, not the model, merges that exact PR under the guards in the imported-site contract. Provisioning, updates and uninstall are run by the customer with explicit consent.
