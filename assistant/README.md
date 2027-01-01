# Customer-owned website assistant (M2 proof of concept)

**Planned, not released.** This code runs entirely in the customer's own GitHub and Cloudflare accounts. Launch & Own holds no credentials for it and plays no part at runtime. The design is in [`docs/design/personal-assistant/`](../docs/design/personal-assistant/README.md), and the build is tracked in #195. `distribution/release-matrix.json` decides availability.

The [customer AI chatbot](chatbot/README.md) is a **separate, public** service built through the shared WS10 catalogue and the shared WS4/WS5 lifecycle, not part of this private assistant: it answers visitors from indexed public pages with its own customer-owned Worker, Turnstile and D1, and cannot read or edit the site. `npm test` runs its WS11 suite (`tests/ws11-first/*.test.mjs`).

## Setup paths

1. **Hosted bootstrap (owner / invite beta, no wrangler)** — when Domain enables `OPTION_ASSISTANT_BOOTSTRAP_ENABLED` on onboard: open **Your website toolkit** → **Set up private assistant** for a live site. Consent → Cloudflare `purpose=assistant` grant → create repo/D1/Worker → paste Access → paste GitHub App → open your assistant URL. See ADR-001 amendment. Flag stays off until Domain confirms scopes.
2. **Hosted, four presses with GitHub sign-in** ([ADR-006](../docs/design/personal-assistant/adr-006-github-sign-in.md)) — behind `OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED` (default off): **Add private assistant** → allow in Cloudflare → create the GitHub App → install it. No Cloudflare Access, no copied IDs or keys.
3. **Customer-run CLI (M2 reference)** — below.

## Setup (customer-run CLI)

Reference path — one script that follows [`provisioning-plan.md`](../docs/design/personal-assistant/provisioning-plan.md):

```bash
node assistant/setup/provision.mjs \
  --site-slug <slug> \
  --owner <github-login> \
  --website-repo <owner/website-repo> \
  --upstream-sha <40-hex> \
  --email <owner-email> \
  [--owner-id <numeric-github-id>] \
  [--account-id <32-hex-cloudflare-account>] \
  [--workers-plan free|paid] \
  [--origin https://lo-assistant-<slug>.workers.dev] \
  --dry-run
```

The checked-in CLI supports simulated planning. Its provider-backed execution
requires the owner integration to verify the account, website repository,
effective grants and pinned deployment artifact. For customer setup, use the
owner-operated flow below. A simulated state cannot be resumed in live mode.

When connected to verified provider adapters, the executor preserves receipts
and the complete approval history on resume. It records an attempt before each
provider call and stops on an inconclusive readback. The owner performs Access
and GitHub App configuration. Final verification uses the authenticated
`/status` and `/self-check` routes and matches the provider's deployed artifact
to the approved Worker receipt. For removal, see [the owner removal guide](UNINSTALL.md)
and the shared uninstall contract.

### Shared provisioning contract

The CLI's plan is a view of the shared WS2/WS3 contracts, not a second catalogue. `provisioning/manifest.json` is stamped with the contract versions and [the plan command](provisioning/CONTRACT.md) refuses a local plan that drifts from the catalogue:

```bash
node assistant/provisioning/plan.mjs \
  --owner <github-login> --owner-id <numeric-id> --account-id <32-hex> \
  --site-slug <slug> --upstream-sha <40-hex> \
  --bindings-sha <64-hex> [--evidence <json>] [--state <state.json>]
```

It prints the deterministic provider names, the incremental `purpose=assistant` scopes, the pinned upstream revision and source digest, the preflight result and the exact approval digest. Without an owner evidence file it reports preflight as *not run* and approves nothing; a blocked preflight still prints the planned mutations and the blocker codes, with the approval withheld. `npm test` runs the WS9 contract suite (`tests/ws9-assistant/*.test.mjs`) and the setup CLI tests. Uninstall uses the shared plan: Worker and database delete in reverse order, the repository is retained, and deleting the private database requires an explicit data acknowledgement.

Redeploying the Worker at a new pinned upstream revision is an **update** under the same contract, not a second install: the review shows exactly the one changed resource (the Worker and its new source digest) plus the revision it builds on, unchanged resources are carried forward untouched, and the assistant reports `live` again only after the deployed Worker's `/provenance` matches the newly approved pin. Uninstalling after an update presents the recorded phase history, so deletions still target the provider objects the install created.

`npx wrangler login` is still required beforehand. Launch & Own never receives your tokens.

### Owner-operated setup

1. Create a **private** assistant repo from the upstream template. Copy `template/UPSTREAM.example.json` to `assistant/UPSTREAM.json`, and copy `template/.github/workflows/` to the repo root.
2. `npx wrangler login` (Node ≥ 22.12), then `npx wrangler d1 create lo-assistant-<site>` and `npx wrangler d1 migrations apply DB --remote`.
3. Copy `wrangler.example.jsonc` to `wrangler.jsonc` and fill it in. Run `npx wrangler secret put KEK` with a random value of 32 characters or more, then `npx wrangler deploy`. Until Access is configured, every route except `/healthz` and `/provenance` returns 503.
4. In the Cloudflare dashboard, create an **Access application** for the assistant hostname that allows **only your email**. Put its team domain, AUD and your Access `sub` into `wrangler.jsonc`, then redeploy.
5. Run `node assistant/setup/manifest-exchange.mjs --name <site>-assistant --origin https://<assistant-host> --repo <owner>/<website-repo>` and open the printed local address. This creates your private GitHub App. Its key goes straight into the Worker secret `GH_APP_PRIVATE_KEY`. Install the App on **only** the website repo, then set `GH_APP_ID`, `GH_INSTALLATION_ID` and `WEBSITE_REPO_ID`.
6. Open `/status` and run **Self-check**: Access ok, GitHub ok (read-only).
7. Optional: in the assistant repo only, turn on *Allow GitHub Actions to create and approve pull requests*. The weekly check then opens update PRs for security, breaking-change and end-of-support releases. Otherwise the dashboard tells you about updates; apply fix/feature releases with `node assistant/scripts/update`.

## Using it
Open the assistant's address. Prefer the visual editor: edit on the canvas, preview the changed files, then **Approve and publish** (or open a pull request). The typed Advanced path remains available for one exact text change. Every step re-reads your repository, so if the site changed in between, it asks you to start again.

Plain-language requests ("open Saturdays 10 to 4") use your own Workers AI allowance and are an **owner opt-in** (`AI_EDITS`). The default model, `@cf/openai/gpt-oss-120b`, met the 95% valid / 90% correct bar in 3 of 3 runs on the 8-case accuracy set (2026-11-26); `@cf/google/gemma-4-26b-a4b-it` is the cheaper fallback. When on, the daily budget is reserved before every model call, and the model's proposal goes through the same checks as a typed edit.

**Preview scope in M2:** the review shows each changed file exactly as it would be published, fully sandboxed. Visual drafts are stored in your assistant's D1 database. Review links expire after 15 minutes, and the next visual preview clears expired drafts. A full rendered preview on a separate address is a follow-up (preview Worker is deferred in `provisioning/manifest.json`).

## Updates
- Security / breaking / end-of-support: weekly Actions workflow opens a provenance-checked PR (ADR-004 A2).
- Fix / feature: dashboard notice; owner runs `node assistant/scripts/update` (same checks).

## Uninstall
Follow [`UNINSTALL.md`](UNINSTALL.md). Export D1 first if you want approval history. The website repo stays as it is.
