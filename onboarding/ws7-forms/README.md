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
| `pipeline/turnstile-siteverify.mjs` (inside the Worker) | server-side Siteverify, hostname match and single-use token rules |
| `onboarding/form-detection.mjs` | finding the site's existing contact form |
| `onboarding/form-connect.mjs` | the exact reviewed form change, Turnstile widget, CSP widening and sent/error notes |
| `onboarding/form-messages.mjs` | the owner's read-only inbox |
| `imported/approval.mjs`, `imported/pull-request.mjs` | binding the site change and opening the one pull request; the owner still merges it |

## Modules

| Module | Guarantee |
| --- | --- |
| `review.mjs` | Builds one owner review: seven ordered Cloudflare writes, the one site change, the #89 consent digest and a review digest. A changed review is refused, never run. |
| `mutations.mjs` | Turns each step into the exact `method`/`path`/`body` and re-checks it against `isApprovedFormsMutation` immediately before dispatch. |
| `adapter.mjs` | Idempotent activation through the existing provider methods; one receipt per completed step; resume after failure; no secret stored or returned. `connect()` composes the reviewed site change from the receipts. Revocation deletes only resources the receipts prove were created, retaining the customer D1 unless the owner acknowledges data deletion. |
| `site-connection.mjs` | The single pull-request change: connects the existing form, or inserts **one fixed standard form** (name, email, message) for a site that has none, then connects it through the same `connectContactForm`. |
| `proof.mjs` | Runs the deployable Worker against a real in-memory SQLite D1: submits a real form body, intercepts only the Turnstile Siteverify HTTP call, checks single-use/replay, then reads the message back through `readFormMessages`. |

## Standard contact form

`standard-form.mjs` inserts exactly one fixed form. It deliberately has no configurable fields,
routes, uploads, branching or intake logic. On a Launch & Own managed one-page site the existing
editor already adds the same standard form; this module covers an uploaded/static site that has no
contact form of its own.

## Verification

```sh
node --test tests/ws7-forms/*.test.mjs   # 19 tests, no network, no credentials
node tests/ws7-forms/demo-run.mjs        # 30 end-to-end checks
```

The demonstration prints the exact mutation list, the activation receipts, a resumed failure, the
existing-form and standard-form connections, the real pull-request path (opened, never merged), a
real server-verified submission with owner readback, a tampered-review refusal, and revocation with
and without the data-deletion acknowledgement.

## Truthfulness

- The evidence is `serverSiteverify: true` and `customerD1Bound: true` against an injected local D1;
  it is **not** a claim that a live Cloudflare account was provisioned (`liveProvider: false`).
- Activation returns `availability: 'not_available'` and `promotion.available: false`
  (`live_provider_evidence_required`) until a consented live run and owner acceptance exist.
- The adapter stops with `workingForm: false` and `siteConnectionPending: true` until the owner
  merges the reviewed pull request.
- Availability still follows `distribution/release-matrix.json`; this workstream does not promote
  forms to live.
