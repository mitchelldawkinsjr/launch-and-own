# WS28 — Contact integration adapter

Offline pure-ESM contact integration slice for M5 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#402](https://github.com/mitchelldawkinsjr/launch-and-own/issues/402)).
It adds an opt-in contact adapter over the existing approved forms/toolkit
interfaces from #88/#89/#237 instead of inventing a second form service. Demo
and mock scope only: **no form Worker is created, no message is sent, no
provider/external call is made and no export/publication/resource mutation
exists here.** `WS28_WIRING_PATCH` in `contract.js` records the proposed wiring
for the wiring stream; this slice edits no shared file.

## Approved interfaces reused

| Existing interface | How WS28 uses it |
| --- | --- |
| `src/ws3-define/safety.mjs` (`validateContactFormAttachment`, `validateSafeText`, `validateEmailAddress`, `validateRenderedHtml`, `escapeHtml`) | Validates the `{ workerUrl, sitekey }` contact attachment, standard field values and every rendered page against the frozen HTML/CSP contract. |
| `onboarding/ws7-forms/standard-form.mjs` (`STANDARD_FORM_FIELDS`) | Fixes the standard contact field set to `name`, `email`, `message` with the existing maxlengths (120 / 254 / 4000). |
| `pipeline/forms-provider-plan.mjs` (`isCustomerFormsDatabaseId`) | Keeps verification readback bound to a customer-owned forms D1, never a platform database. |
| `pipeline/turnstile-form-review.mjs` (#88 `buildTurnstileFormReviewPlan`, `projectContactFormsCapability`) | Exposes the existing opt-in contact-forms capability projection; never claims a working form. |
| `pipeline/forms-cost-privacy-approval.mjs` (#89 `buildFormsCostPrivacyReview`) | Validates provider limit ranges (retention 1–365 days, daily quota 1–1000, body cap 256–65536 bytes) and builds a review-only cost/privacy plan. |
| `pipeline/customer-form-worker-source.mjs` (#89) | Source of the provider protections declared for the supported provider: Turnstile Siteverify, single-use token, atomic per-hostname daily quota, body cap and retention. |
| `onboarding/ws7-forms/proof.mjs` (#237 `verifyFormsLiveEvidence`) | Node-only `toolkit.js` invokes the real verifier for verification; the pure core mirrors the same contract and tests assert parity. |
| `packages/site-spec/src/ws15-conversion` | The validated attachment composes through the existing `contact.split-form` renderer (`contactForm` option). |
| `packages/site-spec/src/ws24-security` + `ws25-approved` | Output stays in the WS24 offline static scope; WS25 brief output composes with the adapter without putting endpoints/secrets in the spec. |

## Behaviour

- **Opt-in only**: omitted or `enabled: false` resolves to `state:
  "unconfigured"`. `enabled: true, mode: "demo"` resolves to `state: "demo"`
  and refuses submissions (`demo_not_submittable`). `enabled: true` live mode
  requires provider `"customer-forms"`, a WS3-validated `contactForm`, #89
  `limits` and `consent: { costApproved: true, privacyApproved: true }`.
  Unsupported providers/extra keys/callbacks are refused with explicit
  structured errors without invoking callbacks.
- **State separation**: integration states are `unconfigured`, `demo`,
  `configured`; delivery states are `submitted` and `verified`. Unconfigured
  and demo render no `<form>`, no Turnstile script, no action and no success
  text. A mock acceptance is always `status: "submitted", verified: false,
  simulated: true` even though the offline mock enforces the provider's
  antispam/rate checks. `verified` requires correlated WS7 live evidence
  (server Siteverify acceptance, authenticated owner inbox readback and exact
  review/consent/receipt/publication binding) and still returns
  `promotion: "requires_owner_acceptance"` — never live availability.
- **Simulation and provenance**: WS7 evidence carries no field digest, so the
  mock submission id commits to the content and time; a record the mock did not
  derive is refused. Every success outcome is labelled as a simulation. The
  `verified` view only accepts the in-process result of
  `verifyContactSubmission` for the same integration, so a serialized result
  (including `render --view verified` in the CLI) is refused. A future live
  submission source needs its own trusted provenance.
- **Validated fields**: `name`, `email`, `message` are checked with the frozen
  WS3 validators and the exact WS24/WS25 unsafe-text/secret policy before any
  mock acceptance or render; errors never echo caller values.
- **Antispam/rate by supported provider**: the `customer-forms` provider
  descriptor declares Turnstile widget + server-side Siteverify + single-use
  token + hostname match, and the #89 atomic daily quota, body byte cap and
  retention window. `simulateContactSubmission` enforces token format,
  token-digest replay, body cap and daily quota in memory.
- **Accessible success/error**: configured forms render visible `for`/`id`
  labels, `required` markers and maxlengths. Errors render `role="alert"` with
  fixed safe copy; only submitted/verified states render `role="status"`
  success text. Idle/unconfigured/demo/error states never pre-render success.
  Every full page is checked with `validateRenderedHtml` before return.
- **No side effects**: core, CLI and tests perform no fetch/network call, no
  provider call, no Worker creation, no message send, no filesystem write and
  no publication. The CLI prints JSON to stdout only.

## API (pure `./index.js`)

- `validateContactIntegrationConfig(config)` → explicit config validation
- `resolveContactIntegration({ config })` → frozen integration descriptor
- `describeContactProtections(provider, limits)` → provider protections
- `validateContactFields(input)` → `{ ok, fields, errors, formattedErrors }`
- `createContactMockStore({ day })`, `validateContactMockStore(store)`
- `simulateContactSubmission({ integration, store, input, now })` → offline
  mock result (`submitted`/`rejected`, never `verified`)
- `renderContactFragment(options)`, `renderContactPage(options)` → accessible
  state fragment/page with WS3 validation and digest
- `verifyContactSubmission({ integration, submission, evidence, review,
  receipt, publication, now })` → `submitted` or `verified` correlation result

Node-only helpers (`./toolkit.js`) are excluded from the pure re-export:
`inspectApprovedFormsToolkit`, `previewContactCostPrivacyReview`,
`planTurnstileFormReview` and `verifyContactSubmissionWithApprovedToolkit`
(invokes the real WS7 `verifyFormsLiveEvidence`).

## CLI (offline, stdout JSON only)

```sh
node packages/site-spec/src/ws28-contact/cli.js resolve
node packages/site-spec/src/ws28-contact/cli.js resolve \
  --config packages/site-spec/src/ws28-contact/fixtures/sample-config.json
node packages/site-spec/src/ws28-contact/cli.js render \
  --config packages/site-spec/src/ws28-contact/fixtures/sample-config.json
node packages/site-spec/src/ws28-contact/cli.js mock \
  --config packages/site-spec/src/ws28-contact/fixtures/sample-config.json \
  --fields packages/site-spec/src/ws28-contact/fixtures/sample-fields.json \
  --token tok_valid_00000001 --now 1800000000
node packages/site-spec/src/ws28-contact/cli.js verify \
  --config <live-config.json> --submission <mock-result.json> --bundle <evidence-bundle.json>
node packages/site-spec/src/ws28-contact/cli.js interfaces
node packages/site-spec/src/ws28-contact/cli.js demo
```

`verify` expects a bundle containing `{ evidence, review, receipt, publication }`
for the WS7 live-evidence contract; synthetic test fixtures only. No command
writes files, creates a Worker, sends a message or calls a provider.

## Verification

```sh
node --test packages/site-spec/test/ws28-contact/*.test.mjs
node packages/site-spec/src/ws28-contact/cli.js demo
npm --prefix packages/site-spec test
npm test
```

Tests cover opt-in config/demo/unconfigured separation, provider/attachment/
limits/consent refusals, callback non-invocation, WS3/WS15 composition,
validated fields and content/secret policy, mock replay/quota/body/token
protections, accessible state rendering and WS3 HTML safety validation,
WS7 evidence parity and tamper/stale/substitution refusal without network or
provider calls, WS24/WS25 composition, byte-exact existing boundaries and CLI
non-disclosure. A green mocked suite is not live-service acceptance.
