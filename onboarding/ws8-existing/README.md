# WS8 — Existing toolkit adapters

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237). This workstream moves the
custom domain, email forwarding, visitor insights, SEO/redirects and preview access onto the shared
provisioning path **one service at a time**, without rebuilding them. Creation still runs through the
shipped `consumeStoredToolkitApproval` and `publishSiteFiles` code paths; this directory adds the
review digest, the per-feature guards, the lifecycle record, revocation and the promotion gate.

No route, OAuth scope, migration, provider client or second publishing stack is added. Every provider
call is injected; the adapters perform no network I/O of their own (the publication check takes an
injected `fetch` and is exercised against a loopback server in the demonstration).

## What is reused

| Existing module | Reused for |
| --- | --- |
| `pipeline/domain-approval-review.mjs` | hostname validation and the custom-domain review digest |
| `pipeline/approved-extension-consumer.mjs` | the stored-approval consumer: one claim, live site fence, source-SHA fence, provider exact mutation, fail-closed outcome; also the canonical email review |
| `pipeline/option-feature-review.mjs` | analytics, preview, SEO and redirect opt-in digests |
| `pipeline/site-files-proposal.mjs` | the exact SEO/redirect file set and digest |
| `pipeline/publish-site-files.mjs` | the atomic commit, one pull request, head-commit verification and optional merge |
| `pipeline/pages-preview-policy.mjs`, `onboarding/toolkit-preview.mjs` | the read-only preview policy reader |
| `pipeline/cloudflare-extension-provider.mjs` | domain attach, email rule create, analytics register/enable (creation stays here) |
| `src/ws2-provisioning/` | service/resource/operation ids, canonical digests |

## Modules

| Module | Guarantee |
| --- | --- |
| `catalog.mjs` | One descriptor per feature, pinned to a WS2 service/resource/operation. `assertCatalogAlignment()` fails on drift. Lists the forbidden mutations and the live evidence each feature needs. |
| `review.mjs` | Builds one digest-bound review: exact mutation steps, the existing planner digest, consent values, guards and an `authorizationRequest`. Recomputed before every write; a changed review is refused. |
| `mutations.mjs` | The owner-visible method/path/body list and `assertNoForbiddenMutations`, which refuses a DNS, MX, nameserver, Page Rule, mailbox or Access write in a plan. |
| `activation.mjs` | Shared lifecycle for the consumer-backed features: fenced per-service state, repeat from receipt, failure that requires verified recovery, resume under a distinct approval with the lineage recorded, recovery of an apply left `applying` by a crash from verified progress, reconciliation from observation + verified progress, and exact revocation. |
| `domain.mjs` | Attach one reviewed hostname; detach only that hostname. No DNS/MX/nameserver call exists. |
| `email.mjs` | Create only `contact@hostname` → verified external mailbox. Never writes MX, enables routing, creates a mailbox or claims delivery. |
| `analytics.mjs` | Register the recorded project hostname and set the Pages tag. Never claims the beacon ran or that traffic was measured; never returns the token. |
| `publication.mjs` | SEO/redirects through the existing atomic file publisher, a served-byte/301 check and a truthful withdraw/revert lifecycle. History is retained by default. |
| `previews.mjs` | Read-only policy check and withdrawal. Never returns a preview URL or claims Access protection; creates no Access application. |
| `provider.mjs` | The observe/delete boundary the extension provider lacks: exact account/zone paths, no DNS/MX/nameserver/mailbox/Access method at all. |
| `removal.mjs` | Canonical removal envelope over the exact review, receipt digest and resource identities, with `dataDeletion`/`dnsDeletion`/`mxDeletion`/`mailboxDeletion` fixed to `false`. |
| `evidence.mjs` | The promotion gate. Local proofs are rejected (`source_not_live`); delivery, mailbox hosting, Access protection and measured traffic are refused without their own evidence, and a served file whose sha256 differs from the reviewed digest is refused. |
| `registry.mjs` | Incremental migration: one service at a time, independent states, promotion only from its own consented evidence. The assistant is not part of this registry. |

## Per-feature guarantees

- **Custom domain** — attach is read-then-write and idempotent. A pending DNS status is reported as
  `attached_pending_dns`, never as live. Detach does not touch DNS records or the zone.
- **Email forwarding** — requires an already-applied domain, a ready zone, the exact three-target MX
  set at the hostname and a verified external destination. The alias is fixed. Delivery is only
  reported when a received-message record is supplied; mailbox hosting is never claimed.
- **Visitor insights** — requires analytics consent *and* a separate privacy/beacon acknowledgement.
  The token is passed to the provider call only. `beaconVerified` and `metrics` stay false/not
  queried until independent evidence exists.
- **SEO / redirects** — same-host path rules only, no `apex/www` (DNS) mode, an existing file is
  never replaced, and the published bytes plus the 301 are checked against the reviewed digest. The
  default withdrawal retains history and returns the revert step.
- **Preview access** — writes nothing, returns `previewUrl: null`, and reports
  `accessProtection: 'unverified'` until the owner's Access evidence is verified.

## Verification

```sh
node --test tests/ws8-existing/*.test.mjs
node tests/ws8-existing/demo-run.mjs
```

`onboarding/ws8-existing.test.mjs` includes these tests in the standard `npm test` run. The
demonstration prints the exact mutation lists, activation through the shipped consumer, repeats,
verified resume, reconciliation, exact revocation, the real GitHub publication path with a
byte-for-byte served check over loopback HTTP, the read-only preview flow, and the evidence gate.

## Wiring

Pass the shipped provider and stores, not a new client:

```js
const adapters = {
  domain: createDomainAdapter({ provider, store, authorizations, boundary }),
  email_routing: createEmailAdapter({ provider, store, authorizations, boundary }),
  analytics: createAnalyticsAdapter({ provider, store, authorizations, boundary }),
  redirects: createPublicationAdapter({ store, publisher: publishSiteFiles }),
  previews: createPreviewAdapter({ store, reader: createToolkitPreviewReader({ cloudflareAccessToken, assertCurrentAuthorization }) })
};
```

`store` must be a tenant-fenced `{read, record}` record; `record` merges fields for the same service
and job. `authorizations` is the shared approval store, live-site store and current-authorization
fence. A failed activation cannot be retried until `readVerifiedActivationProgress` attests the
previous attempt and the caller names it as `resumesAuthorizationId` under a new approved row.

## Truthfulness

- Every activation returns `availability: 'not_available'`. A green local test, a merged pull
  request or an attached hostname is not live acceptance.
- `verifyExistingLiveEvidence` requires `liveProvider: true`, `source: 'owner-live'`, an owner
  consent and the exact tenant/hostname/mailbox/file/policy correlation. Availability still follows
  [`distribution/release-matrix.json`](../../distribution/release-matrix.json).
- This workstream does not promote any service in the release matrix and does not claim a customer
  domain, mailbox, redirect or preview has been accepted on a real account.
- `seo` shares the WS2 `redirects` resource and the reviewed site-files publication path; it is not
  a second service or publishing stack.
- The ZIP ticket-gated private preview (`onboarding/zip-preview-access.mjs`) runs inside the ZIP
  launch flow. This adapter covers the post-launch Pages preview policy; it does not replace or
  modify the launch-flow preview.
