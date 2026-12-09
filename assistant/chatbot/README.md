# Customer AI chatbot (WS11)

A public, grounded website chatbot that runs in the **customer's own Cloudflare
account**. It is the first new service added through the WS10 extension SDK and
the shared WS4/WS5 lifecycle — not a second onboarding pipeline.

It is deliberately **not** the private website maintenance assistant:

| | Private assistant (`assistant/`) | Customer chatbot (`assistant/chatbot/`) |
| --- | --- | --- |
| Audience | The site owner | Public visitors |
| Front door | Cloudflare Access | Turnstile + a customer Worker |
| Can read/edit the site | Yes, through the reviewed PR flow | **No** — it only answers from indexed public pages |
| Credentials | Owner GitHub App / Cloudflare | None in the model or browser; bindings live in the customer Worker |
| Data | Private owner state | Short-lived visitor transcripts in the customer D1 |

`isolation.mjs` reads the shipped runtime and refuses a private-assistant import,
route or credential, so the distinction is enforced rather than documented.

## Status

- **Proposed, not installed.** The WS11 catalogue revision is carried as reviewed
  data in `catalogue-revision.mjs` (operations, name templates, service, site
  rules, scope purposes, cost and privacy policy). `installationStatus()` lists
  the exact insertions and `assertInstalled()` refuses until they land. Six of
  the seven targets are the M0 contract modules in `src/`, which the M3 wiring
  stream does not own, so the reviewed patch lands as a separate change after
  the owner records a scope decision.
- **Not live verified.** No AI Search instance, Worker, database or Turnstile
  widget has been created in a Cloudflare account and no page has been crawled.
  The demo, tests and lifecycle rehearsal are offline.
- Owner scope selection is **required**. There is no default, and the owner also
  records the monthly question cap and the monthly cost ceiling.

## Owner-selectable scopes

The owner selects one exactly; `createOwnerScopeDecision()` records it — with
`monthlyQuestions` and `monthlyCeilingUsd` — against a digest, and the adapter
refuses a manifest for any other option.

| Scope | What it creates | Generated answers | Transcripts |
| --- | --- | --- | --- |
| `search_widget` | AI Search index + the pre-built search components | No | None |
| `grounded_chat_worker` (recommended) | Index, customer Worker, D1 + schema, Turnstile widget, settings record | Yes, behind the Worker | 7 days by default |
| `managed_chat_endpoint` | Index + AI Search public `/chat/completions` | Yes, directly from AI Search | None (Cloudflare processes the request) |

`grounded_chat_worker` is the only scope the shipped Worker accepts
(`CHATBOT_SCOPE`). The other two are AI Search-only surfaces with no Turnstile
front door, and their `notClaimed` text says so.

### Recording the owner selection

List the options, then record exactly one:

```sh
node assistant/chatbot/select-scope.mjs --list
node assistant/chatbot/select-scope.mjs \
  --option grounded_chat_worker \
  --selected-by owner@example.com \
  --monthly-questions 1000 \
  --ceiling 5 \
  --ack public-content-reviewed,transcript-retention,model-cost-approved \
  --out "$HOME/.config/launch-and-own/chatbot-scope-decision.json"
```

Keep that file outside the repository: it names the owner who selected the
scope.

The command refuses a missing scope, a partial acknowledgement set, a question
cap above the scope's ceiling and an unknown flag. It writes one digest-bound
JSON decision (mode `0600`) and creates nothing; `readSelection()` re-validates
that file, and the adapter takes the result as `scopeDecision`. It is still not a
deployment approval — the shared lifecycle asks separately for the exact
mutation plan.

## The canonical plan

`plan.mjs` builds the one object the owner approves. It carries:

- the selected scope and every effective setting: model, public endpoint state,
  the four approved routes, Turnstile, the retention window, the daily,
  monthly and per-minute caps and the daily Neuron budget;
- the reviewed operations with their typed parameters, including a
  `cloudflare.chatbot.settings.create` record, so the settings are inside the
  mutation plan instead of only in a deployment file;
- the explicit owner steps, the cost estimate under the recorded ceiling and the
  provider-evidence date the decision was made against;
- a `planDigest` that the deployed Worker reports from `/chatbot/provenance`.

`verifyChatbotPlan()` re-checks the digest, the owner decision's freshness, the
provider evidence's freshness, the monthly ceiling and — once the shared
registrations are installed — every operation against the real WS2 registry. The
preview lifecycle checks all three owner-selectable scopes that way, not just the
recommended one, so the two AI Search-only options are known to be applicable.

## Verified provider facts (checked 2026-12-09)

`provider-evidence.mjs` is the dated, source-linked record. It refuses when it is
older than 120 days or when a scope depends on a product/model that is not in it.
Every fact below was re-read from the linked Cloudflare page.

- **AI Search** is generally available on all plans. Billing began **2026-12-01**.
  Workers Free allows 100 instances and 500 crawled pages/day; Workers Paid
  defaults to 5,000 instances and unlimited crawling. Included each month:
  5M ingestion tokens, 10 GB-month storage, 1,000 semantic and 1,000 full-text
  queries.
- **Workers AI** is generally available on all plans: 10,000 Neurons/day free,
  then $0.011 per 1,000 Neurons; 300 text-generation requests/min (20/min for
  paid-only frontier models).
- **D1** Free: 10 databases, 5 GB stored, 5M rows read and 100,000 rows written
  per day.
- **Turnstile** Free: **20 widgets per account**, 10 hostnames per widget, and
  unlimited challenges. The secret is verified server-side at
  `https://challenges.cloudflare.com/turnstile/v0/siteverify`.

### Embed and security model

- The Worker serves its own `/widget.js`; the only public value in it is the
  Turnstile **site key**. No Workers AI, AI Search or Turnstile secret reaches
  the browser.
- AI Search is reached through the `ai_search_namespaces` binding, so there is no
  API token in the Worker or the page. **Keep the instance's public endpoints
  off** for this scope.
- The origin allowlist narrows which page can post, but CORS is a browser control,
  not access control. Turnstile, the per-client rate limit, the daily and monthly
  question caps and the daily Neuron budget are the real controls.
- If the site blocks bots (Bot Management, WAF or Turnstile rules), the owner
  must allow the AI Search crawler: Bot Detection ID `122933950`, action `Skip`,
  placed first.
- The model gets no tools, no site credentials and no conversation history.
  Retrieval results whose source is not the approved hostname are dropped
  **before** the prompt; if no approved source survives, the Worker returns the
  fixed refusal without calling the model.
- The request body is read through a 2 KiB byte budget, so a chunked request with
  no `Content-Length` cannot be buffered past the limit.
- Workers AI answers are decoded in either verified shape: the native
  `{ response }` and the Chat Completions `choices[0].message.content` the
  binding returns for `messages` (per the Workers AI changelog). An unknown
  shape is a 502, never a silently blank answer.
- Citations are same-site only and answers are stripped of markup.

## Deploy (customer-owned)

Do this in the customer's Cloudflare account. Launch & Own holds no credential
for it.

1. **Create the AI Search instance** named `lo-chatbot-<slug>` with a website
   data source for the verified hostname (sitemap parse, reviewed path filters).
   Leave every public endpoint disabled.
2. **Create the D1 database** and apply `migrations/0001_init.sql`
   (`wrangler d1 migrations apply`).
3. **Create the Turnstile widget** for the site hostname. Put the site key in
   `wrangler.jsonc` and the secret in `wrangler secret put TURNSTILE_SECRET`.
4. **Deploy the Worker** with `wrangler deploy` using `wrangler.example.jsonc`.
   Copy `workerVars` from the plan: the source digest, instance name, model and
   every limit are already derived. The only value you supply is the Turnstile
   site key from step 3. The four routes intercept only
   `<site-hostname>/chat`, `/widget.js`, `/chatbot/healthz` and
   `/chatbot/provenance`; the rest of the site is untouched. The template also
   sets a daily cron for transcript expiration.
5. **Add the embed snippet** to the site yourself (this service writes no site
   file):

   ```html
   <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
   <script src="/widget.js" defer></script>
   ```

6. **Verify before claiming anything** (`verifyChatbotReachability` does this
   from the plan):
   - `GET /chatbot/healthz` returns `200 ok`.
   - `GET /chatbot/provenance` returns `configured: true`, the approved
     `planDigest`, model, routes, retention and monthly cap, and no secret.
   - `/widget.js` is served as JavaScript from the site's own origin.
   - A grounded question returns an answer with same-site citations.
   - An ungrounded or off-site question returns the fixed refusal and spends no
     Neuron.
   - A request from another origin, without a Turnstile token, or above a limit
     is refused.

## Runtime limits (clamped)

| Setting | Default | Max |
| --- | --- | --- |
| `DAILY_QUESTION_LIMIT` | 300 | 1,000 |
| `MONTHLY_QUESTION_LIMIT` | 5,000 | 5,000 |
| `PER_MINUTE_LIMIT` | 6 | 60 |
| `DAILY_NEURON_BUDGET` | 8,000 | 100,000 |
| `RETENTION_DAYS` | 7 | 30 |

The monthly cap is enforced in the Worker, so the default daily cap cannot add
up to 9,000 questions over 30 days. `RETENTION_DAYS=0` writes no transcript at
all. Expiration is a scheduled job (`wrangler.example.jsonc` sets the cron), not
a side effect of the next visitor question; a failed purge rejects the
invocation instead of being swallowed.

A missing or malformed binding is reported through `/chatbot/provenance` and an
`error: "chat_not_configured"` response with the missing reasons; it never
becomes a silent default.

## Files

| File | Role |
| --- | --- |
| `provider-evidence.mjs` | Dated provider facts, rates and unsupported claims |
| `scope.mjs` | The three owner-selectable scopes, the decision record and cost |
| `select-scope.mjs` | The owner's explicit selection CLI and decision file |
| `catalogue-revision.mjs` | Reviewed WS2/WS3/WS10 revision and the wiring patch |
| `build.mjs` | Pinned source, schema and settings-aware bindings digests |
| `limits.mjs` | Shared routes, binding names and clamped limits |
| `plan.mjs` | Canonical plan, verification and expected provenance |
| `isolation.mjs` | Enforces separation from the private assistant |
| `adapter.mjs` | Descriptor + plan/manifest builders over the WS10 SDK |
| `reachability.mjs` | Proves a configured deployment answers and reports the plan |
| `worker.mjs` | The customer-owned public Worker |
| `prompt.mjs` | Grounding, source allowlist, refusal, citations and answer decoding |
| `store.mjs`, `schema.sql` | D1 counters, rate buckets, transcripts and expiry |
| `widget.mjs` | The self-hosted embed snippet |
| `usage.mjs` | Neuron arithmetic from the published rates |
| `preview-catalogue.mjs` | Preview-installs the wiring patch in a disposable copy |
| `harness.mjs`, `demo.mjs` | Offline rehearsal (never deployed) |

## Run it

```sh
node assistant/chatbot/demo.mjs            # end-to-end demonstration over HTTP
node assistant/chatbot/demo.mjs --evidence # plus the provider dossier
node assistant/chatbot/select-scope.mjs --list # the owner's choice, then --option ...
node --test tests/ws11-first/*.test.mjs   # the WS11 suite (also part of npm test)
```

The demo starts a real loopback HTTP server in front of the Worker, a real
`node:sqlite` database with the shipped schema, and a real loopback Turnstile
verification endpoint. It exercises answer decoding, grounding, the source
allowlist, CORS, Turnstile, streamed body limits, rate/daily/monthly/Neuron
budgets, retention and scheduled expiry, and provenance. It then
**preview-installs** the reviewed catalogue registrations into a disposable copy
of the repository and runs the real WS4 engine and WS5 manager for the chatbot:
begin → review → owner decision → authorize → apply → verify, followed by a
reachability probe against the configured Worker.

`preview-catalogue.mjs` is a rehearsal tool. It never runs in the Worker, never
imports production code and never patches the working tree; it copies the tree,
applies the exact `WIRING_PATCH` insertions generated from the reviewed data, and
runs the unchanged shared modules there.

## Wiring

- `tests/ws11-first/*.test.mjs` runs in `npm test`; the same run covers the WS10
  catalogue and WS12 inventory suites this adapter reuses.
- [`catalogue-revision.mjs`](catalogue-revision.mjs) owns `WIRING_PATCH`, the
  exact insertions into `src/ws2-provisioning/`, `src/ws3-security/` and the
  WS10 `SERVICE_SITE_RULES` table. It is reviewed data, not an upload path.
- [`wrangler.example.jsonc`](wrangler.example.jsonc),
  [`migrations/0001_init.sql`](migrations/0001_init.sql) and
  [`worker.mjs`](worker.mjs) are the customer-owned deployment. They never load
  in the hosted onboarding Worker, which adds no chatbot route, `wrangler.jsonc`
  key or migration.
- No release-matrix surface is added here; availability stays `not_available`.

## Not claimed

- No live customer acceptance, crawl, transcript or answer outside the rehearsal.
- A green mocked suite is not live service acceptance.
- AI Search billing is real from 2026-12-01; the free allowances are not a
  guarantee for every site size.
- A public AI Search endpoint is not an access control.
- Deploying the Worker does not prove the index is populated or answers correct.
