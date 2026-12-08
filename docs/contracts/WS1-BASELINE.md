# WS1 — Baseline and inventory (M0)

**Status: baseline recorded, not a provisioning contract.**
Recorded 2026-12-07 against `260fba5a040bd6b7e2c68e13c3e65cb2e553d71a`.
Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · work thread
[#245](https://github.com/mitchelldawkinsjr/launch-and-own/issues/245).
Machine-readable source: [`src/ws1-baseline/inventory.mjs`](../../src/ws1-baseline/inventory.mjs).
Verification: `node --test tests/ws1-baseline-check.mjs`.

This is the truthful starting point for parity. It traces the ZIP launch and the seven optional
surfaces that already exist in the repository: forms, custom domain, redirects, email routing,
analytics, previews and the customer-owned assistant. It records owner actions, provider
approvals, manual inputs, live status, known errors, permission scopes and reusable modules.

It deliberately does **not** propose a new manifest, adapter, scope or route. WS2 owns the
provisioning contract and WS3 owns the security/cost contract. WS1 supplies evidence and a
measured ceiling.

---

## 1. Method

**Subject:** a first-time owner, one site, one optional service, desktop browser. Repeat use is
lower because provider grants and the account selection already exist.

**Click:** one primary link or button activation. Same-page anchor jumps, `<details>` toggles,
learn-more links and checkbox/radio toggles are not clicks.

**Provider approval:** one distinct provider consent or install screen: GitHub OAuth, GitHub App
installation, Cloudflare OAuth, or Cloudflare incremental consent.

**Manual input:** one typed value, file choice, account/repository selection, acknowledgement or
required external provider-dashboard action. Grouped fields on one screen count once.

**System step:** a background action with no owner action. It is listed for traceability but does
not add effort.

**Owner effort:** required clicks + required provider approvals + required manual inputs. This is
the number a unified WS2 journey must not exceed without an explicit owner decision.

**Not measured:** elapsed duration, provider page time, build/deploy time and retry count. The
current funnel records only `land`, `start_github`, `github_ok`, `start_cloudflare`,
`cloudflare_ok`, `account_selected`, `preview`, `zip_preview` and `approve`
([`onboarding/funnel-analytics.mjs`](../../onboarding/funnel-analytics.mjs)). There is no
`launch_live`, `launch_failed`, app-installed or option event, so end-to-end owner time cannot be
computed from Analytics Engine today.

**Status vocabulary** (same meanings as the release matrix and toolkit capability map):

| Field | Values |
| --- | --- |
| `implementation` | `planned`, `in_pr`, `merged`, `deployed` |
| `availability` | `not_available`, `instructions_only`, `hosted_beta`, `external_beta`, `public` |
| `verification` | `not_tested`, `ci_only`, `owner_live`, `independent_live` |
| `capability` | `included_verified`, `available_opt_in`, `active_verified`, `manual_setup`, `blocked_permission_or_plan`, `not_available` |

---

## 2. Baseline at a glance

Required actions only. Optional preview inspection and the two conditional launch-progression
controls are excluded; the latter are counted separately in §3.1.

| Service | Implementation | Availability | Verification | Clicks | Provider approvals | Manual inputs | Owner effort | External dashboards |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| ZIP launch | deployed | hosted_beta | owner_live | 6 | 3 | 5 | **14** | GitHub, onboard, Cloudflare (fallback) |
| Forms | merged | not_available | ci_only | 6 | 1 | 3 | **10** | GitHub merge, onboard, (Cloudflare consent) |
| Custom domain | merged | not_available | ci_only | 3 | 0 | 2 | **5** | Cloudflare/registrar |
| Redirects | merged | not_available | ci_only | 3 | 0 | 1 | **4** | optional GitHub merge |
| Email routing | merged | not_available | ci_only | 3 | 0 | 2 | **5** | Cloudflare |
| Analytics | deployed | not_available | ci_only | 0 | 0 | 0 | **0** | none (included at launch) |
| Previews | merged | not_available | ci_only | 2 | 0 | 1 | **3** | Cloudflare Access (activation dependency) |
| Assistant | merged | not_available | ci_only | 9 | 2 | 4 | **15** | Cloudflare Access, GitHub App |

**Only the ZIP launch is a matrix-backed hosted surface.** Every other row is code-present and
gated; none may be described as live for customers. Analytics is `deployed` because the
launch-default registration ships with the ZIP Worker; its optional enablement surface is merged
and `not_available` until acceptance.

The largest owner costs are the assistant bootstrap (15 units, with identifier copying between
two provider dashboards) and the ZIP launch (14 units, mostly provider consent). The cheapest is
launch analytics because it rides the launch approval and adds no optional-service click.

---

## 3. ZIP launch trace

### 3.1 Owner journey — 6 required clicks, 3 provider approvals, 5 manual inputs

| # | Owner action | Kind | Required | Evidence |
| ---: | --- | --- | --- | --- |
| 1 | Connect GitHub | click | yes | [`onboarding/landing.mjs`](../../onboarding/landing.mjs), [`provider-connection-help.mjs`](../../onboarding/provider-connection-help.mjs) |
| 2 | GitHub OAuth consent | provider approval | yes | [`onboarding/worker.mjs`](../../onboarding/worker.mjs) |
| 3 | Install the Launch & Own GitHub App | click | yes | `onboarding/worker.mjs` |
| 4 | GitHub App installation and repository access | provider approval | yes | `onboarding/worker.mjs` |
| 5 | Return to setup and reload | manual input | yes | `onboarding/worker.mjs` |
| 6 | Choose repositories the app may access | manual input | yes | `onboarding/worker.mjs` |
| 7 | Connect Cloudflare | click | yes | `onboarding/landing.mjs` |
| 8 | Cloudflare OAuth consent | provider approval | yes | `onboarding/worker.mjs` |
| 9 | Select the hosting account | manual input | yes | `onboarding/worker.mjs` |
| 10 | Use this account | click | yes | `onboarding/worker.mjs` |
| 11 | Enter a business or website name | manual input | yes | `onboarding/worker.mjs` |
| 12 | Choose the finished ZIP | manual input | yes | `onboarding/worker.mjs` |
| 13 | Upload and preview | click | yes | `onboarding/worker.mjs` |
| 14 | Open the exact preview | click | no | `onboarding/worker.mjs` |
| 15 | Open the private preview | click | no | [`zip-preview-access.mjs`](../../onboarding/zip-preview-access.mjs) |
| 16 | Trust scripts/external assets for interactive preview | manual input | no | `onboarding/worker.mjs` |
| 17 | Approve and create website | click | yes | `onboarding/worker.mjs` |
| 18 | Provision repository, atomic file commit, Pages and analytics | system | no | [`pipeline/provision-site.mjs`](../../pipeline/provision-site.mjs) |
| 19 | Continue launch while a queued job has not advanced | click | conditional | `onboarding/worker.mjs` |
| 20 | Check if it is live while verification is due | click | conditional | `onboarding/worker.mjs` |
| 21 | Verify exact production commit and public bytes | system | no | [`pipeline/verify-site.mjs`](../../pipeline/verify-site.mjs) |
| 22 | Fallback: paste a Pages API token | manual input | no | [`onboarding/pages-access.mjs`](../../onboarding/pages-access.mjs) |
| 23 | Fallback: create the Pages project in the dashboard | manual input | no | [`onboarding/README.md`](../../onboarding/README.md) |

Clicks 19 and 20 are conditional controls, not required actions. A reproducible mocked trace
([`zip-trace.mjs`](../../tests/fixtures/ws1-baseline/zip-trace.mjs)) measured approval reaching
`pending_deployment` and a scheduled run reaching `live` with no progression click. Required owner
effort is 6 clicks, 3 provider approvals and 5 manual inputs (14 units); the two conditional
clicks are counted separately.

The existing Playwright recording is a **generated-site** mock: it calls `withServer(false)`,
fills the simple-site form and navigates directly to the preview URL. It is retained only as a UI
recording and is never used as ZIP evidence. The ZIP-on trace above is the ZIP measurement.

### 3.2 What the launch actually writes

For a fresh five-file site with visitor insights on, the trace and implementation agree on
**4 provider writes**:

1. `POST /user/repos` — create the private repository.
2. GraphQL `createCommitOnBranch` — **one atomic commit** for all five files. `expectedHeadOid`
   guards the inspected starter head, so the branch cannot move underneath the approval.
3. `POST /accounts/{account}/rum/site_info` — register Web Analytics.
4. `POST /accounts/{account}/pages/projects` — create the Pages project with `build_config`.

The approved hosted ZIP passes `approved.files`, so
[`pipeline/provision-site.mjs`](../../pipeline/provision-site.mjs) selects
`pinImportedCommit` from
[`pipeline/provision-imported-site.mjs`](../../pipeline/provision-imported-site.mjs). The
per-file `initializePages` initializer belongs to the unapproved/operator path and is **not** used
by the hosted ZIP. `onboarding/README.md`'s "one atomic branch update" is therefore accurate; it
is no longer recorded as drift. Verification then reads the exact commit and public homepage.

Limits and retention observed from the code and docs:

| Fact | Value |
| --- | --- |
| ZIP size | 6 MiB |
| Expanded site | 8 MiB |
| Per file | 2 MiB |
| File count | 128 |
| Draft artifact lifecycle | 1 day |
| Approved artifact lifecycle | 32 days |
| Launch history | 30 days |
| Optional-service review seal | 15 minutes |
| Owner session | 1 hour |
| Retry budget | 5 attempts, 30 s exponential backoff to 240 s, 5-minute cron |
| Observed CPU | 95 ms for a 5.19 MiB archive against the Workers Free 10 ms per-invocation cap |

### 3.3 Errors

| Code | Meaning |
| --- | --- |
| `approved_zip_unavailable` | Approved R2 artifact can no longer be read. |
| `artifact_storage_unavailable` | R2 failure; retryable. |
| `approval_snapshot_mismatch` | Stored plan no longer matches the approved artifact. |
| `approved_deployment_pending` | Pages has not served the approved commit; retryable. |
| `approved_html_not_served` | Public bytes differ from the approved homepage. |
| `cloudflare_pages_dashboard_setup_required` | Project must be created in the owner dashboard first. |
| `cloudflare_pages_access_changed` | Saved Pages credential or account changed. |
| `provider_unavailable` / `provider_request_rejected` | Sanitized provider failure. |
| `retry_budget_exhausted` | Bounded retries ended; owner continues from history. |

### 3.4 Scopes

**GitHub App:** repository creation (`repository_creation:write` or `administration:write`),
`contents:write`, `pull_requests:write` (separately approved and verified) and `metadata:read`.
User-to-server calls are `GET /user`, `POST /user/repos`, contents read/write, branch read and the
reviewed pull-request path. Installation is restricted to repositories the owner selects.

**Cloudflare base:** the committed `CF_SCOPES` is:

```text
account-settings.read account-settings.write page.read page.write zone.read
zone-settings.read dns.read email-routing-address.read email-routing-rule.read
email-routing-rule.write email-routing-account-rule.read offline_access
```

Launch needs `account-settings.read`/`write` (account list and Web Analytics), `page.read`/`write`
(Pages), and `offline_access`. The email-routing and DNS scopes are present at ordinary sign-in
before the owner asks for email or domain features; WS3 should review that least-privilege gap.

### 3.5 Reusable modules

| Module | Reused for |
| --- | --- |
| [`pipeline/provision-site.mjs`](../../pipeline/provision-site.mjs) | Repository, Pages project, analytics registration, idempotent resume |
| [`pipeline/provision-imported-site.mjs`](../../pipeline/provision-imported-site.mjs) | Approved ZIP files as one atomic `createCommitOnBranch` with `expectedHeadOid` |
| [`pipeline/verify-site.mjs`](../../pipeline/verify-site.mjs) | Exact production commit and public byte verification |
| [`pipeline/launch-site.mjs`](../../pipeline/launch-site.mjs) | Operator CLI using the same provision/verify modules |
| [`onboarding/launch-jobs.mjs`](../../onboarding/launch-jobs.mjs) | Approval snapshot, durable job, owner fencing |
| [`onboarding/run-launch-jobs.mjs`](../../onboarding/run-launch-jobs.mjs) | Claim, retry, checkpoint and live transition |
| [`onboarding/website-zip.mjs`](../../onboarding/website-zip.mjs) | ZIP validation and limits |
| [`onboarding/zip-artifacts.mjs`](../../onboarding/zip-artifacts.mjs) | R2 manifest, digest and draft/approved staging |
| [`onboarding/zip-preview-access.mjs`](../../onboarding/zip-preview-access.mjs) | Ticket-gated private preview origins |
| [`onboarding/zip-preview-worker.mjs`](../../onboarding/zip-preview-worker.mjs) | Preview Worker with sandboxed CSP |
| [`onboarding/import-report.mjs`](../../onboarding/import-report.mjs) | Compatibility report shown on review |
| [`pipeline/web-analytics.mjs`](../../pipeline/web-analytics.mjs) | RUM site + Pages build config |
| [`onboarding/funnel-analytics.mjs`](../../onboarding/funnel-analytics.mjs) | Anonymous pre-approval funnel |

### 3.6 Live status

`deployed`, `hosted_beta`, `owner_live` per
[`distribution/release-matrix.json`](../../distribution/release-matrix.json). The owner-account
B13 rehearsal created a private repository and Pages deployment at the approved commit with
matching public HTML SHA-256, and the owner ZIP QA published a 5-file site with 5/5 files matching.
Independent customer acceptance and the near-limit CPU/quota review remain open
([#45](https://github.com/mitchelldawkinsjr/launch-and-own/issues/45#issuecomment-7087063896),
[#21](https://github.com/mitchelldawkinsjr/launch-and-own/issues/21)).

[`tests/fixtures/ws1-baseline/zip-trace.mjs`](../../tests/fixtures/ws1-baseline/zip-trace.mjs)
reproduces the mocked owner path and proves the atomic file commit, the 6/3/5 required counts and
both background transitions. It is evidence for action counts, not for production latency.

---

## 4. Contact forms

**Status:** `merged`, `not_available`, `ci_only`, capability `not_available`.

**Owner journey — 6 clicks, 1 provider approval, 3 manual inputs, effort 10.**

1. Open **Optional features** from the site toolkit. *(click)*
2. **Allow form setup in Cloudflare.** *(click)*
3. Cloudflare incremental consent for `d1.write` and `workers-scripts.admin`. *(provider approval)*
4. Enter the owner email for the form plan. *(manual)*
5. **Review contact form setup.** *(click)*
6. **Turn on contact form.** *(click)*
7. Confirm limits, cost and privacy acknowledgements. *(manual)*
8. Create Turnstile widget, customer D1, schema and Worker. *(system)*
9. **Connect your contact form.** *(click)*
10. **Approve the exact form change** — opens a pull request. *(click)*
11. Review and merge the pull request in GitHub. *(manual)*

The cost/privacy checkboxes are manual inputs, not clicks, by the method above. If owner
activation is disabled, the path becomes "Review form request → Store this request" and stops;
there is no execution.

**Gates:** purpose-scoped Cloudflare consent, owner email, a separate `#89` cost/privacy row,
Turnstile, a dedicated customer D1, a receipt per provider step, and an owner-merged site change.
The onboarding database is explicitly excluded from customer form actions.

**Scopes:** incremental `d1.write` and `workers-scripts.admin`; Turnstile reuses
`account-settings.write`. The Worker secret is rotated straight into the upload and never stored.

**Errors:** `forms_provider_permissions_required`, `cost_privacy_gate_required` /
`cost_privacy_gate_changed`, `turnstile_widget_unverified`, `customer_d1_required`,
`forms_gate_changed_reconcile`, `forms_hostname_not_active`.

**Reusable modules:** `forms-provider-plan.mjs`, `forms-cost-privacy-approval.mjs`,
`customer-form-worker.mjs`, `customer-form-worker-source.mjs`, `form-detection.mjs`,
`form-connect.mjs`, `form-messages.mjs`, `forms-cost-privacy-store.mjs`,
`approved-extension-consumer.mjs`, `option-execution-store.mjs`, `execute-option.mjs`,
`owner-option-activation.mjs`.

**Gaps:** no live acceptance on a real account; setup and site-form connection are two separate
journeys; `docs/CUSTOMER_FORM_WORKER.md` still says an operator grant is unchanged while the
owner-self grant exists in code.

---

## 5. Custom domain

**Status:** `merged`, `not_available`, `ci_only`, capability `manual_setup`.

**Owner journey — 3 clicks, 0 provider approvals, 2 manual inputs, effort 5.**

1. Open **Optional features**. *(click)*
2. Enter the custom hostname. *(manual)*
3. **Review custom domain.** *(click)*
4. **Turn on custom domain.** *(click)*
5. Attach the hostname to the verified Pages project. *(system)*
6. Complete DNS/TLS in the owner zone or registrar. *(manual)*

**Gates:** the hostname must match the verified owner project; `domainConsent` is only a request
for review, not a write approval; no MX, nameserver or unrelated DNS writes. Cloudflare Pages may
create DNS records automatically in a zone the owner controls, so "no DNS write" is not a literal
guarantee.

**Scopes:** reused `page.read`, `page.write`, `zone.read`, `dns.read`. No new consent.

**Errors:** `domain_owner_consent_required`, `verified_custom_hostname_required`,
`pages_domain_conflict`, `pages_attach_unverified`, `domain_permission_required`,
`provider_resource_mismatch`, `provider_source_sha_changed`.

**Reusable modules:** `domain-approval-review.mjs`, `approved-extension-consumer.mjs`,
`option-execution-store.mjs`, `execute-option.mjs`, `owner-option-activation.mjs`,
`cloudflare-extension-provider.mjs`.

**Gaps:** domain purchase and nameserver control stay outside the product; apex/www redirect mode
is manual-review-required; no live customer domain acceptance.

---

## 6. Redirects

**Status:** `merged`, `not_available`, `ci_only`, capability `not_available`.

**Owner journey — 3 clicks, 0 provider approvals, 1 manual input, effort 4.**

1. Open **Optional features**. *(click)*
2. Enter the old and new same-host paths. *(manual, one grouped input)*
3. **Review redirect.** *(click)*
4. **Approve and publish** — or open a pull request instead. *(click)*
5. Merge the pull request if that route was chosen. *(optional manual)*

**Gates:** same-host path rules only; external targets are rejected; an existing `_redirects`
file is never replaced; preview builds must be off or verified before the push; Pages Functions
and Worker routes are excluded because `_redirects` does not apply there.

**Scopes:** reused `page.read` for the preview policy and GitHub `contents:write` /
`pull_requests:write`. No new consent.

**Errors:** `redirects_must_stay_on_the_same_host`, `unsafe_rule`, `no_rules`, `file_exists`,
`www_redirect_unsupported`, `PreviewBuildPolicyUnavailable`.

**Reusable modules:** `site-files-proposal.mjs`, `publish-site-files.mjs`, `site-files-flow.mjs`,
`redirect-review-proposal.mjs`, `pages-preview-policy.mjs`.

**Gaps:** no live customer redirect or HTTP 301 verification; the proposal module is review-only;
apex/www needs separate DNS/TLS policy.

The SEO starter shares the same reviewed `site-files-proposal`/`publish-site-files` path but is
outside the seven optional services named for this baseline. It is not counted here.

---

## 7. Email routing

**Status:** `merged`, `not_available`, `ci_only`, capability `not_available`.

**Owner journey — 3 clicks, 0 provider approvals, 2 manual inputs, effort 5.**

1. Open **Optional features**. *(click)*
2. Enter the external forwarding mailbox. *(manual)*
3. **Review email forwarding.** *(click)*
4. **Turn on email forwarding.** *(click)*
5. Create the exact `contact@hostname` forwarding rule. *(system)*
6. Enable Email Routing, MX and destination verification in Cloudflare. *(manual)*

**Gates:** a matching applied domain for the same site; an active Pages hostname; a ready zone;
the exact three-target Cloudflare MX set at the hostname; a verified external destination; only
the fixed `contact@hostname` alias. It never writes MX, never enables routing, never creates a
sending mailbox and never verifies a mailbox on the owner's behalf.

**Scopes:** already in the base grant: `zone.read`, `email-routing-address.read`,
`email-routing-rule.read`, `email-routing-rule.write`, `email-routing-account-rule.read`,
`dns.read`. No incremental consent. WS3 should review why `email-routing-rule.write` is present
before the owner asks for email.

**Errors:** `applied_domain_row_required`, `matching_applied_domain_required`,
`domain_not_active_on_owned_pages`, `email_routing_dns_not_ready`, `email_hostname_mx_not_ready`,
`verified_existing_destination_required`, `existing_email_rule_conflict`, `email_rule_unverified`.

**Reusable modules:** `approved-extension-consumer.mjs`, `cloudflare-extension-provider.mjs`,
`option-execution-store.mjs`, `execute-option.mjs`, `owner-option-activation.mjs`,
`domain-approval-review.mjs`.

**Gaps:** no live zone acceptance; mailbox verification and MX enablement are manual; only one
fixed alias is supported.

---

## 8. Analytics

**Status:** `deployed`, `not_available` as an optional service, `ci_only` for beacon verification,
capability `manual_setup`, **included at launch**.

**Included-at-launch journey — 0 clicks, 0 approvals, 0 manual inputs, effort 0.**

New launches store `analytics: true` in the approved plan. Launch registers a Web Analytics site
for `<project>.pages.dev` and sets `build_config.web_analytics_tag/token` when the Pages project is
created. The owner can turn it off before approval (one optional click) and the choice is part of
the approval digest. The approval click belongs to the ZIP journey and is not counted twice.

**Optional review/enablement — 3 clicks, 0 approvals, 1 manual acknowledgement.**

Open Optional features → Review visitor insights → acknowledge privacy/beacon → Turn on visitor
insights. The status adapter is read-only. A separate owner-self enablement path exists when owner
activation and execution flags are on; it calls `ensureWebAnalyticsSite` and `enablePagesAnalytics`.
`docs/POST_LAUNCH_ANALYTICS.md` still describes enablement as `readyForProviderWrite: false`, which
is stale for that path.

**Scopes:** `account-settings.write` plus `page.read`/`page.write`, all in the ordinary sign-in
grant. A grant without `account-settings.write` launches without analytics.

**Errors:** `analytics_provider_permissions_required`, `analytics_site_mismatch`,
`blocked_permission_or_plan`, `tag_reported_activation_unverified`.

**Reusable modules:** `web-analytics.mjs`, `pages-analytics.mjs`,
`pages-analytics-enablement-plan.mjs`, `toolkit-analytics.mjs`, `toolkit-analytics-options.mjs`,
`optional-service-budget.mjs`.

**Gaps:** whether `build_config` at project creation injects the beacon on the first real deploy
is unverified; the adapter returns `metrics.status='not_queried'` and never `active_verified`;
`account-settings.write` is requested for every owner at sign-in.

---

## 9. Previews

**Status:** `merged`, `not_available`, `ci_only`, capability `blocked_permission_or_plan`.

**PR-preview request journey — 2 clicks, 0 provider approvals, 1 manual input, effort 3.**

1. Open **Optional features**. *(click)*
2. Acknowledge that draft preview links can be public. *(manual)*
3. **Request private update previews** — stores the request immediately. *(click)*

The separate operator Cloudflare Access review and stored withdrawable consent are **activation
dependencies**, not owner clicks. Charging that review to the owner would overstate the request
journey.

There is deliberately no activation click. The current implementation is a read-only policy and
metadata verifier: it returns `preview-metadata-verified-protection-pending` with `previewUrl:
null`, never fetches preview HTML and never claims Access protection. Cloudflare Pages previews
are public by default; `all` branches are unsafe; disabling new builds does not remove previews
that already exist.

**ZIP private preview** is a separate, in-launch flow: open the exact preview, then the script-free
or interactive ticket-gated view. Those two clicks are optional inspection and are excluded from
the required ZIP count.

**Scopes:** reused `page.read` and GitHub reads. No Access scope is available in the current OAuth
grant, which is why protection is manual.

**Errors:** `authorization_changed_or_expired`, no Access proof, project/revision mismatch,
`preview-metadata-verified-protection-pending`.

**Reusable modules:** `pages-preview-policy.mjs`, `pages-pr-preview.mjs`, `toolkit-preview.mjs`,
`zip-preview-access.mjs`.

**Gaps:** no customer UI activation, stored consent or Access verification; retained deployments
may stay reachable; Pages build quotas apply. Activation needs the separate Access dependency.

---

## 10. Customer-owned assistant

**Status:** `merged`, `not_available`, `ci_only`, capability `not_available`.

**Hosted-bootstrap journey — 9 clicks, 2 provider approvals, 4 manual inputs, effort 15.**

1. Open **Set up private assistant** from the site toolkit. *(click)*
2. Continue after the two consent acknowledgements. *(click)*
3. Accept resource-creation/cost and owner-merge responsibility. *(manual)*
4. **Allow assistant setup in Cloudflare.** *(click)*
5. Cloudflare incremental consent for `d1.write`, `workers-scripts.admin`, `ai.write`.
   *(provider approval)*
6. **Create resources.** *(click)*
7. Create the private repo, D1 database and bootstrap Worker. *(system)*
8. Create the Access application and copy team domain, AUD and owner sub. *(manual, Cloudflare)*
9. **Save Access settings.** *(click)*
10. Create a private GitHub App and generate a private key. *(manual, GitHub)*
11. **Save App credentials.** *(click)*
12. Install the GitHub App on only the website repository. *(provider approval)*
13. Copy the installation id and confirm the website repository id in the install form.
    *(manual, GitHub)*
14. **Finish setup.** *(click)*
15. **Deploy assistant UI.** *(click)*
16. **Open your assistant.** *(click)*

The GitHub App installation approval does not populate the install form, so step 13 is a real
separate input. It was missing from the first baseline and is now counted.

The CLI reference path replaces the hosted clicks with a terminal script, `wrangler login`, manual
Access setup and manual GitHub App setup.

**Boundary:** the assistant reuses `imported/edits.mjs`, `imported/preview.mjs`,
`imported/pull-request.mjs`, `imported/approval.mjs` and `pipeline/merge-approved-pr.mjs` through
`assistant/edit-flow.mjs`. It does **not** define a second publisher and does not call
`applyWebsite`. The model never provisions resources or approves for the owner. Launch & Own
holds no durable credential for the assistant; the private key stays in the customer Worker.

**Scopes:** Cloudflare incremental `d1.write`, `workers-scripts.admin`, `ai.write`; the customer
private GitHub App has `contents:write`, `pull_requests:write` and `metadata:read` only. It cannot
create repositories, change settings or edit workflows. The assistant repository itself is created
during bootstrap with the onboarding GitHub grant.

**Errors:** `assistant_bootstrap_create_failed`, `assistant_bootstrap_access_failed`,
`assistant_bootstrap_github_app_failed`, `assistant_bootstrap_install_failed`,
`assistant_bootstrap_upgrade_failed`.

**Reusable modules:** `assistant-setup.mjs`, `assistant-bootstrap.mjs`,
`assistant-bootstrap-store.mjs`, `assistant/edit-flow.mjs`, plus the shared provision/verify and
budget modules.

**Gaps:** it is not a one-click install; two provider dashboards and copied identifiers are
required; no independent owner acceptance or public GA.

---

## 11. Cross-cutting findings

### 11.1 Config drift

These are committed Worker vars, not deployed-var proof. A deploy from this file would change
customer-visible behavior.

| Var | Committed | Documented expectation | Risk |
| --- | --- | --- | --- |
| `OPTION_ASSISTANT_BOOTSTRAP_ENABLED` | `true` | Default false; stays off until Domain confirms assistant scopes | Enables a `not_available` surface |
| `OPTION_EXECUTION_ENABLED` | `true` | Intentionally absent from the checked-in config; do not enable by default | Enables the extension execution endpoint the consumer doc gates |
| `OPTION_OWNER_ACTIVATION_ENABLED` | `true` | Optional services remain gated until live acceptance | Owner self-activation is on in config |
| `OPTION_FORMS_ENABLED` | `true` | Forms execution remains gated; no live acceptance | Exposes forms scopes/turn-on |
| `OPTION_EMAIL_ENABLED` | `true` | Email execution remains gated | Enables rule execution with an applied domain |
| `OPTION_DOMAIN_ENABLED` | `true` | Custom domains not available end to end | Enables Pages hostname attach |
| `OPTION_ANALYTICS_ENABLED` | `true` | Optional analytics awaits acceptance | Exposes optional review path |
| `OPTION_SITE_FILES_ENABLED` | `true` | SEO/redirects open exact file review | Enables the file publish path |

**The release matrix, not the repo config, is the availability truth.** Domain must confirm the
deployed vars before any status claim or rollout.

#### Post-baseline configuration drift update 1 — recorded 2026-12-08

The table above records the configuration observed at the measured baseline
(`260fba5a040bd6b7e2c68e13c3e65cb2e553d71a`, 2026-12-07). Neither gate below existed at that
revision, so they are not baseline observations. They are recorded here against a later
configuration snapshot: M3 committed both in
[#257](https://github.com/mitchelldawkinsjr/launch-and-own/pull/257)
(`68a8a0b1b43d3ae7961d3d7a80c7498096716e44`, `false`) and enabled both in
[#260](https://github.com/mitchelldawkinsjr/launch-and-own/pull/260)
(`75c7a19fb44d675e0fd963d8f5b0cc4577f5e705`, `true`); both read `true` in
`onboarding/wrangler.jsonc` at `dcb8619` on main, 2026-12-08.

| Var | Committed | Documented expectation | Risk |
| --- | --- | --- | --- |
| `OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED` | `true` | Default off; guided handoff requires the reviewed bundle, exact receipts and verified repository identity | Enables the assistant manifest handoff pilot surface |
| `OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED` | `true` | Default off; enable only after Domain confirms account-scoped read grant eligibility | Lets assistant setup request `access-org.read`/`access.read` discovery scopes |

**Status:** both gates are now in `CONFIG_OBSERVATIONS` via the authorized WS1 inventory
update [#266](https://github.com/mitchelldawkinsjr/launch-and-own/pull/266)
(`070be15`, merged as `92dae65`). The drift check stays enabled in `npm test` and passes
against current main. Docs that still say the gates default off are recorded as documentation
drift below.

### 11.2 Documentation drift

| Claim | Reality | Impact |
| --- | --- | --- |
| `AGENTS.md`: "Keep ZIP hosted-disabled until R2/private preview acceptance (#45)" | Matrix/README mark `browser_zip` deployed, hosted_beta, owner_live | Governance text and release truth disagree |
| `docs/CUSTOMER_FORM_WORKER.md`: "an operator grant (unchanged)" | `owner-option-activation.mjs` mints `owner-self:<approvalId>` when flags are on | Operators may wait for a grant that the owner path replaces |
| `docs/APPROVED_EXTENSION_CONSUMER.md`: "flags are intentionally absent from the checked-in Wrangler configuration" | `onboarding/wrangler.jsonc` commits `OPTION_EXECUTION_ENABLED` and every per-kind gate as `true` | The execution endpoint the consumer contract gates is code-enabled from the committed config |
| `docs/POST_LAUNCH_ANALYTICS.md`: "readyForProviderWrite: false" | `owner-option-activation.mjs` includes analytics in owner-self execution and writes Pages analytics | Docs understate the owner write path |
| `docs/design/personal-assistant/m3-hosted-handoff.md`: "`OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED` defaults off" | `onboarding/wrangler.jsonc` commits the gate as `true` (enabled by #260) | Release notes understate the committed pilot surface |
| `docs/design/personal-assistant/m3-hosted-handoff.md`: "`OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED` defaults off" | `onboarding/wrangler.jsonc` commits the gate as `true` (enabled by #260) | Release notes understate Access discovery scope requests |

The verification test fails if a cited claim disappears, so these records cannot silently go stale.

### 11.3 Measurement gaps

- The funnel stops at `approve`. It cannot measure launch completion, failure, app install,
  option activation or time-to-live.
- The 95 ms ZIP CPU observation is a single near-limit measurement, not a distribution.
- No per-step duration or retry receipt exists, so "faster" parity claims are unsupported today.
- The reproducible ZIP trace proves action counts, the atomic commit shape and background
  completion with simulated providers. It does not measure production provider latency,
  Pages build time or retry distributions.

### 11.4 Duplicate implementation audit

| Capability | Primary path | Reuse | Duplicate |
| --- | --- | --- | --- |
| Publishing | `provision-site.mjs` + `verify-site.mjs` | `launch-site.mjs`, `run-launch-jobs.mjs` | none |
| Assistant editing | `imported/edits.mjs` + `imported/pull-request.mjs` + `merge-approved-pr.mjs` | `assistant/edit-flow.mjs` | none |
| Site files | `site-files-proposal.mjs` + `publish-site-files.mjs` | `site-files-flow.mjs`, SEO/redirect proposal modules | none |

The ZIP browser path and the ChatGPT/operator path share the same provision/verify code. The
assistant orchestrates the shared imported modules rather than forking them. No second publishing
stack was found at this baseline.

### 11.5 Ownership boundaries

| Owner | Scope |
| --- | --- |
| **WS1 (this workstream)** | Baseline inventory, evidence and owner-effort measurement |
| **WS2** | Versioned manifest, typed adapter, deterministic identity, lifecycle, receipts, update/uninstall |
| **WS3** | Least-privilege scopes, tenant fencing, credential lifetime, consent, privacy/retention, replay/revocation |
| **#83** | Architecture and orchestration; no shared-route change without agreement |
| **#165** | Customer-owned assistant design; WS1 records its existing state only |
| **Domain/OAuth (#2)** | Provider permissions, secrets and production deployments |

**No shared route, Worker, manifest, migration, OAuth scope, package script or release matrix was
changed by WS1.** Any future shared-route change still needs Domain coordination and the #83/#165
boundary agreement.

---

## 12. Parity baseline for WS2 and WS3

### 12.1 Ceilings

These are the measured required actions. A unified journey may match them; it may not exceed them
without an explicit owner decision.

| Service | Max clicks | Max provider approvals | Max manual inputs | Max effort |
| --- | ---: | ---: | ---: | ---: |
| ZIP launch | 6 | 3 | 5 | 14 |
| Forms | 6 | 1 | 3 | 10 |
| Custom domain | 3 | 0 | 2 | 5 |
| Redirects | 3 | 0 | 2 | 5 |
| Email routing | 3 | 0 | 2 | 5 |
| Analytics (included at launch) | 0 | 0 | 0 | 0 |
| Analytics (optional toolkit path) | 3 | 0 | 1 | 4 |
| Previews | 2 | 0 | 1 | 3 |
| Assistant | 9 | 2 | 4 | 15 |

The redirect ceiling includes the documented optional pull-request merge (+1 manual input);
its primary measured path is 4 units. The ZIP ceiling excludes the two conditional progression
controls, which are recorded separately. The preview ceiling covers only storing a request, not
enabling previews. Analytics has two separate ceilings: bundled launch (0) and optional toolkit
activation (4).

### 12.2 What must survive parity

- Exact reviewed artifact bytes and a digest-bound approval.
- Explicit provider consent, separate from the site approval.
- No provider resource before approval; no durable central customer credential.
- Verification against the canonical production commit and public bytes.
- Incremental scopes for forms/assistant. The current ordinary sign-in already includes email/DNS
  read and `account-settings.write`; parity must not widen that without a WS3 review.
- Customer-owned resources and a customer-run uninstall path.
- No second publishing stack; the assistant must reuse the shared edit/preview/PR modules.

### 12.3 Contract inputs

**WS2 should define:**

- A service manifest that covers repository, files, Pages project, analytics site, domain,
  email rule, form widget/database/Worker and site-file changes.
- Deterministic identity and idempotency for every provider resource, including the atomic file
  commit and its `expectedHeadOid` guard.
- Lifecycle states the owner can observe without polling clicks
  (`queued → provisioning → pending_deployment → live | failed | needs_reauthorization`).
- Receipts per provider mutation, resume after partial failure, and a stop/reconcile path when a
  provider outcome is unknown.
- An update and uninstall contract that is not a git revert alone.
- An approval digest that covers provider plan limits, retention and deletion, not only site bytes.

**WS3 should define:**

- Whether `account-settings.write`, `page.write`, `email-routing-rule.write` and repository
  creation can be narrowed or made incremental.
- Tenant fencing between owner, account, repository, project, domain and form database.
- Short-lived credentials and replay/revocation behavior for each provider.
- Explicit cost and privacy consent for forms, analytics, email and assistant; R2 subscription
  boundaries; Workers CPU/plan evidence.
- No durable central customer credentials; the assistant private key stays in the customer Worker.

### 12.4 Exit checklist for this workstream

- [x] Every existing surface is inventoried with code evidence.
- [x] Clicks, provider approvals and manual inputs are measured with a stated method.
- [x] A reproducible ZIP-on trace separates recorded actions from source-derived and unobserved steps.
- [x] Parity ceilings are exact; only measured, documented alternates add to them.
- [x] Live status distinguishes implemented, merged, gated and verified.
- [x] Scopes are recorded from the committed config, not from memory.
- [x] Reusable modules and their tests are recorded.
- [x] Duplicate implementation paths are audited.
- [x] Config and documentation drift are recorded with a test that notices stale claims.
- [x] Boundaries with #83, #165 and Domain/OAuth are explicit.
- [ ] WS2 contract and WS3 security/cost contract approved at the milestone exit (other streams).

---

## 13. Verification

```sh
node --test tests/ws1-baseline-check.mjs
node src/ws1-baseline/inventory.mjs          # markdown summary
node src/ws1-baseline/inventory.mjs --json   # machine-readable summary
```

The test checks, against the real repository:

- all eight capabilities exist once and use the declared status vocabulary;
- the release matrix is valid and the ZIP/assistant claims match it;
- every journey step has existing evidence, every module path exists, exports the claimed
  symbols and has a test file;
- the committed `CF_SCOPES`, `CF_FORMS_SCOPES` and `CF_ASSISTANT_SCOPES` exactly match the
  recorded baseline;
- config drift observations still match `onboarding/wrangler.jsonc`, and every committed
  `OPTION_*` gate is recorded;
- documentation drift claims are still present in the cited files;
- the funnel gap matches `FUNNEL_STEPS`;
- the assistant imports the shared edit/PR modules and does not call `applyWebsite`;
- the ZIP provider-mutation shape matches the independent fixture;
- the reproducible ZIP-on trace matches the fixture and the primary journey, reaches
  `pending_deployment` and `live` without progression clicks, and performs one atomic file commit;
- the generated-site Playwright mock is not cited as ZIP evidence;
- preview Access review stays an activation dependency, not owner effort;
- the assistant install form counts its installation-id input;
- the baseline contains no credential or secret material;
- parity ceilings are exact for every published journey, with only declared alternates allowed.

This test is added to the repository test set by the wiring stream; WS1 does not edit
`package.json`.

---

## 14. Handoff note

The baseline is intentionally conservative. It records "code exists" and "live verified" as
different things, and it treats the release matrix as the availability truth. WS2/WS3 should use
the ceilings in §12 as measured limits, not as a target to relax, and should reconcile the config
and documentation drift in §11 before enabling any optional service for customers.
