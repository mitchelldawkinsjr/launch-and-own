# WS7 — Forms adapter

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237). This workstream migrates
the existing contact-form service onto the shared provisioning path **without rebuilding it**. It
reuses the customer-owned Worker, dedicated D1, Turnstile widget, #89 consent, connect-form pull
request and owner inbox that already exist in the repository.

No route, OAuth scope, migration, publishing path or advanced intake builder is added here. Every
provider call is injected; the adapter itself performs no network I/O.

## What the adapter reuses

| Existing module | Reused for |
| --- | --- |
| `pipeline/forms-provider-plan.mjs` | deterministic resource names, reviewed schema, Worker metadata, the closed `isApprovedFormsMutation` allowlist |
| `pipeline/customer-form-worker-source.mjs` | the exact deployable Worker module that is uploaded |
| `pipeline/forms-cost-privacy-approval.mjs` | the #89 cost/privacy plan, digest and stored-row verification |
| `pipeline/approved-extension-consumer.mjs` | the shared stored-approval consumer: claim, live-site fence, #89 gate, provider exact-mutation gate, receipt writes and fail-closed no-retry |
| `pipeline/turnstile-siteverify.mjs` (inside the Worker) | server-side Siteverify, hostname match and single-use token rules |
| `onboarding/form-detection.mjs` | finding the site's existing contact form |
| `onboarding/form-connect.mjs` | the exact reviewed form change, Turnstile widget, CSP widening and sent/error notes |
| `onboarding/form-messages.mjs` | the owner's read-only inbox |
| `imported/approval.mjs`, `imported/pull-request.mjs` | binding the site change and opening the one pull request; the owner still merges it |

## Modules

| Module | Guarantee |
| --- | --- |
| `review.mjs` | Builds one owner review: seven ordered Cloudflare writes, the one site change, the #89 plan and a review digest. It never records consent: it emits an `authorizationRequest` carrying the exact review digest and base commit for the operator/store to approve separately. |
| `mutations.mjs` | Turns each step into the exact `method`/`path`/`body` for the review and for tests; runtime dispatch still goes through the shared consumer and the provider's own `isApprovedFormsMutation` gate. |
| `adapter.mjs` | Consumes exactly one authoritative stored approval through `consumeStoredToolkitApproval`, with additional WS7 review/base-commit/live-site binding. One claim, one executor; a failure is recorded and refuses retry until `reconcileActivation()` adopts observed resources into the write-once receipt. `connect()` builds the site change from authoritative receipts. Revocation needs an exact stored removal envelope. |
| `removal.mjs` | Canonical removal envelope over the exact review, persisted receipt digest, provider resource identities and an explicit data-deletion decision. |
| `revocation-provider.mjs` | The observe/delete boundary the existing Cloudflare extension provider lacks: exact account-scoped paths for the Worker, widget, D1 and schema only. No create and no arbitrary URL. |
| `site-connection.mjs` | The single pull-request change: connects the existing form, or inserts **one fixed standard form** (name, email, message) for a site that has none, then connects it through the same `connectContactForm`. The before hash is the published file; the after hash is the final connected file. |
| `proof.mjs` | Runs the deployable Worker against a real in-memory SQLite D1, intercepts only the Siteverify HTTP call, checks replay, then reads the message back through `readFormMessages`. Returns `kind: 'forms-local-contract-proof'` and `liveProvider: false`; `verifyFormsLiveEvidence()` rejects it for promotion. |

## Standard contact form

`standard-form.mjs` inserts exactly one fixed form. It deliberately has no configurable fields,
routes, uploads, branching or intake logic. On a Launch & Own managed one-page site the existing
editor already adds the same standard form; this module covers an uploaded/static site that has no
contact form of its own.

## Verification

```sh
node --test tests/ws7-forms/*.test.mjs   # 23 tests, no network, no credentials
node tests/ws7-forms/demo-run.mjs        # 35 end-to-end checks
node tests/ws7-forms/live-siteverify.mjs # opt-in: real Cloudflare Siteverify test keys, local D1
```

The demonstration prints the exact mutation list, the shared stored-approval activation, a
provider-side-effect/receipt failure that is recorded failed and reconciled, the existing-form and
standard-form connections, the real pull-request path (opened, never merged), the local contract
proof and its live-promotion rejection, tampered-review/site/approval refusals, and exact approved
revocation with customer data retained unless a stored deletion consent says otherwise.

## Truthfulness

- The local proof is `serverSiteverify: true` and `customerD1Bound: true` against an injected local
  D1; it is **not** a live Cloudflare claim (`liveProvider: false`, `promotionEligible: false`).
- `live-siteverify.mjs` calls the real Siteverify endpoint with Cloudflare's documented test keys and
  still uses local D1, so it proves the server-side call but not the customer account.
- `verifyFormsLiveEvidence()` requires a live record from the approved deployed site, the customer
  Worker and an authenticated readback of the same customer D1. No such record exists in this
  environment, so promotion remains blocked.
- Activation returns `availability: 'not_available'` and `promotion.available: false`
  (`live_provider_evidence_required`) until that live acceptance and owner approval exist.
- The adapter stops with `workingForm: false` and `siteConnectionPending: true` until the owner
  merges the reviewed pull request.
- Availability still follows `distribution/release-matrix.json`; this workstream does not promote
  forms to live.
