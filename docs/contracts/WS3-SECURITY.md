# WS3 — Security and cost contract (M0)

**Status: implemented contract, Domain/OAuth signoff pending — not a production write
and not an activation.** An in-branch record cannot approve this contract, and the PR
[#262](https://github.com/mitchelldawkinsjr/launch-and-own/pull/262) discussion so far
contains only SEOS changes-requested reviews. The honest pending owner record is in
[`src/ws3-security/review.mjs`](../../src/ws3-security/review.mjs); it names the exact
artifact awaiting signoff and refuses to report M0 ready until the accountable owner
records an attributable signoff on a specific review or comment.
This document defines the security, consent, plan-limit, privacy, replay and revocation
boundary for the WS2 provisioning contract. It does not claim that any optional service
is live. Availability still follows
[`distribution/release-matrix.json`](../../distribution/release-matrix.json) and the WS1
baseline ([`WS1-BASELINE.md`](WS1-BASELINE.md)).

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · work thread
[#247](https://github.com/mitchelldawkinsjr/launch-and-own/issues/247) · depends on WS1
(baseline inventory) and WS2 ([`WS2-PROVISIONING.md`](WS2-PROVISIONING.md)).

Machine-readable source: [`src/ws3-security/`](../../src/ws3-security/). Verification:
`node --test tests/ws3-security-check.mjs`. Fixtures:
[`tests/fixtures/ws3-security/scenario.mjs`](../../tests/fixtures/ws3-security/scenario.mjs).

The contract is pure. It contains no `fetch`, no provider SDK, no credential read and
no route. The wiring stream collects live evidence server-side, asks WS3 to judge it,
then hands one WS2 operation to an adapter under one single-use WS3 permit.

---

## 1. Why this boundary exists

WS2 answers "what will be created, in what order, and under which exact approval?".
WS3 answers the questions a provisioning contract must not answer for itself:

| Question | WS3 answer |
| --- | --- |
| Which permission is actually needed? | A closed scope catalogue with an approved launch base and purpose-scoped increments |
| Is this still the same tenant? | A live fence over owner, account, site, session, authorization epoch, grants and deterministic resources |
| How long may a credential live, and where? | A closed credential-class policy; no durable central customer credential |
| Did the owner consent to this service, cost and data placement? | Explicit scope, cost and privacy consent bound to the exact review |
| Can this plan carry the resource? | Current plan evidence checked against published limits and usage, never a dollar estimate |
| Where does the data live and when is it deleted? | Per-service location allow-list, retention bound and deletion plan |
| Can this approval or write be replayed? | One approval → one execution → one permit per operation → one adapter call, consumed atomically |
| What happens on sign-out? | Local session first, then provider revocation; an unconfirmed provider is reported honestly |

The security contract never widens a WS2 resource, operation, provider or identity.
It can only refuse.

**Non-goals.** This work does not implement an OAuth client, a consent screen, a
route, a queue, a UI, a provider adapter, a billing path or a release-matrix change.
It does not modify shared entry points, routers, app manifests or migrations. The
customer-owned assistant (#165) and the architecture/orchestration boundary (#83)
keep their existing ownership; shared-route changes need their owners' agreement.

---

## 2. Versions and compatibility

| Constant | Value | Meaning |
| --- | ---: | --- |
| `SCOPE_POLICY_VERSION` | 1 | Scope catalogue, tiers and purpose plan |
| `CREDENTIAL_POLICY_VERSION` | 1 | Credential classes, storage, audience, lifetime |
| `FENCE_CHECK_VERSION` | 1 | Live tenant evidence and authorization facts |
| `EXECUTION_VERSION` | 1 | One accepted approval's exact operation set |
| `WRITE_PERMIT_VERSION` | 2 | Single-use per-operation permit envelope |
| `COST_POLICY_VERSION` | 1 | Provider limits, usage checks and consent |
| `PRIVACY_POLICY_VERSION` | 1 | Data class, location, retention and deletion |
| `REVOCATION_VERSION` | 1 | Revocation plan and receipt |
| `REVIEW_VERSION` | 1 | Domain/OAuth review record |

A breaking change increments the relevant constant. Persisted records are never
silently reinterpreted. An old permit, receipt or approval is refused rather than
migrated in place.

---

## 3. Least-privilege incremental grants

### 3.1 Current grant vs approved base

WS3 records two separate answers:

- **current** — what the committed Worker configuration requests today (WS1 evidence).
- **approved** — the narrower base this contract recommends.

The difference is a review finding and a Domain/OAuth action, not a silent config
change. Domain/OAuth owns the OAuth client registration; the wiring stream owns the
consent route.

| Provider | Approved launch base |
| --- | --- |
| GitHub | `contents:write`, `metadata:read`, `repository_creation:write` |
| Cloudflare | `account-settings.read`, `account-settings.write`, `offline_access`, `page.read`, `page.write` |

`administration:write` is accepted only as a live alternative to
`repository_creation:write`; the approved request prefers the narrower permission.
`pull_requests:write`, `d1.write`, `workers-scripts.admin`, `ai.write`, `zone.read`,
`dns.read` and every Email Routing scope are **not** in the ordinary launch base.

### 3.2 Purpose-scoped increments

| Service | Purpose | New provider consent |
| --- | --- | --- |
| `zip_launch` | `sign_in` | launch base only |
| `forms` | `forms` | `d1.write`, `workers-scripts.admin` |
| `domain` | `domain` | `zone.read`, `dns.read` |
| `redirects` | `redirects` | none; GitHub `contents:write` already in base |
| `email_routing` | `email_routing` | `zone.read`, `dns.read`, Email Routing read/write |
| `analytics` | `analytics` | none beyond `account-settings.write` |
| `previews` | `previews` | none; `page.read` |
| `assistant` | `assistant` | `d1.write`, `workers-scripts.admin`, `ai.write` |

A scope request is a closed list, not a suggestion. `assertScopeRequest` refuses an
extra scope (`scope_not_least_privilege`), a duplicate (`duplicate_scope`), an unknown
scope (`unknown_scope`) or an omitted required scope (`scope_missing`). An any-of
requirement may be satisfied by either approved alternative, but the request still
names the preferred one.

### 3.3 What the wiring stream must show

Before approval, the review screen renders `scopeConsentCopy`: the exact site,
account, service action, requested scopes and which scopes are new. A provider OAuth
screen is necessary but not sufficient consent. The owner approves the service, not
only the OAuth client.

---

## 4. Tenant fencing

A stored fence is not evidence. WS2 binds a fence into the manifest and approval; WS3
re-checks a fresh, fenced snapshot immediately before each write.

```jsonc
{
  "v": 1,
  "authenticated": true,
  "observedAt": 1760000000,
  "expiresAt": 1760000600,
  "siteId": "site_willow",
  "appliedServices": ["zip_launch"],
  "session": {
    "hash": "<64 hex>",
    "ownerId": 4242,
    "ownerLogin": "willow-owner",
    "accountId": "<32 hex>",
    "authorizationEpoch": 7,
    "expiresAt": 1760000600
  },
  "grants": {
    "github": { "connected": true, "expiresAt": 1760000600, "scopes": ["contents:write"] },
    "cloudflare": { "connected": true, "expiresAt": 1760000600, "scopes": ["page.read"] }
  },
  "resources": [
    {
      "key": "repository",
      "provider": "github",
      "name": "esp-willow-studio",
      "found": true,
      "resourceId": "<provider id>",
      "identityDigest": "<64 hex>",
      "ownerId": 4242,
      "ownerLogin": "willow-owner"
    },
    {
      "key": "pages_project",
      "provider": "cloudflare",
      "name": "esp-willow-studio-site",
      "found": false,
      "resourceId": null,
      "identityDigest": "<64 hex>",
      "accountId": "<32 hex>"
    }
  ]
}
```

`found: false` is provider-confirmed absence in the fenced namespace, not a missing
record. It carries the deterministic name and namespace but no provider id. `found:
true` carries the provider id. An absent entry without a boolean `found` is treated as
present for compatibility with older collectors, so a new collector must report
absence explicitly.

`verifyLiveFence` refuses with a stable code when:

- evidence is future-dated, older than 900 seconds or already expired
  (`evidence_from_future`, `evidence_stale`, `evidence_expired`);
- the session is unauthenticated, expired, belongs to another session or another
  authorization epoch (`session_unauthenticated`, `session_expired`, `session_mismatch`,
  `authorization_epoch_changed`);
- the authenticated owner, login, account or selected site differs from the fence
  (`tenant_owner_mismatch`, `tenant_account_mismatch`, `tenant_site_mismatch`);
- a used provider grant is missing, expired or lacks a required scope
  (`grant_not_connected`, `grant_expired`, `grant_scope_missing`);
- a live provider resource is not the deterministic resource WS2 named, belongs to
  another provider/owner/account, has no usable provider id, is duplicated or is not in
  the manifest (`resource_identity_mismatch`, `resource_provider_mismatch`,
  `resource_owner_mismatch`, `resource_account_mismatch`, `resource_id_invalid`,
  `resource_duplicate`, `resource_not_found`, `resource_unexpected`,
  `resource_absent_with_id`);
- the approval, manifest or uninstall base fence differs
  (`tenant_fence_mismatch`, `fence_manifest_mismatch`, `fence_base_missing`,
  `fence_base_mismatch`);
- a service with a declared dependency has not recorded that dependency as applied
  (`service_state_missing`, `service_dependency_missing`).

Fencing is operation-aware. `verifyLiveFence` accepts `resourceKey` and `operationId`
and checks that target plus its resource prerequisites:

- a **create** target may be absent and must match the fenced namespace when present;
- a **mutation or deletion** target must exist with its provider id, except the
  content/upsert operations `github.files.commit`, `cloudflare.d1.schema.apply`,
  `cloudflare.pages.domain.attach` and `cloudflare.pages.preview_policy.verify`, which
  create their own state inside a prerequisite object;
- a provisioning target's declared `dependsOn` resources must exist before it runs.
  Uninstall checks the deletion target, not its retained prerequisites.

This is what lets a first ZIP launch start with no repository or Pages project while
still refusing a second stage that skipped its prerequisite. Without the operation
scope, the general form checks every manifest resource with the same existence rule.

Only the target operation's provider needs a live grant. A domain attach depends on an
existing launch, but it does not demand the GitHub grant again just because
`zip_launch` is a service dependency. Each requirement group is checked only against
its own provider's grant record; pooling scopes across providers is refused.

A mismatch is a refusal, never a warning. The returned `authorizationDigest` covers
the full observation. `authorizationFactsDigest` covers only stable facts: fence,
fence digest, session hash, epoch, site, service, target operation, grant scopes,
checked resources and required scopes. Observation timestamps and expiries are not
stable facts; each read is validated for its own freshness.

---

## 5. Short-lived credentials and no durable central customer credentials

The credential policy is closed. A caller cannot invent a class, extend a lifetime or
move a customer credential into a central durable store.

| Class | Owner | Storage | Max lifetime |
| --- | --- | --- | ---: |
| `oauth-access-token` | customer | AES-GCM session row | 1 hour |
| `oauth-refresh-token` | customer | AES-GCM session row, one-time rotation | 1 hour |
| `oauth-flow-state` | platform record | hashed, single use | 10 minutes |
| `session-cookie` | platform | host-only HttpOnly cookie | 1 hour |
| `login-flow-cookie` | platform | host-only HttpOnly cookie | 10 minutes |
| `pages-access-token` | customer | AES-GCM session row | 1 hour |
| `provisioning-approval` | platform record | single-use server row | 1 hour |
| `imported-site-approval` | platform record | single-use server row | 15 minutes |
| `write-permit` | platform record | single-use server row | 5 minutes |
| `assistant-app-private-key` | customer | customer Worker secret | durable, customer-only |
| `assistant-installation-token` | customer | in memory | 1 hour, one repository |
| `assistant-app-jwt` | customer | in memory | 10 minutes |
| `turnstile-secret` | customer | customer Worker secret | durable, customer-only |
| `platform-oauth-client-secret` | platform | Worker secret | durable, platform-only |
| `token-encryption-key` | platform | Worker secret | durable, platform-only |

`assertCredentialUsable` fails closed on omitted evidence. The intended audience is
required and must match. A session-bound class requires `sessionActive: true` and a
validated `sessionExpiresAt`; an AES-GCM class requires explicit `atRest: true`. It
also refuses a future issue time, a revoked credential, an expired credential and a
stored expiry that does not match the derived policy. The derived expiry is the
earliest of the policy maximum, the provider expiry and the session expiry, and a
session-bound class cannot be evaluated without the session expiry.

`NO_DURABLE_CENTRAL_CREDENTIALS` allows only Launch & Own's own OAuth client secrets,
the token-encryption key and single-use approval/flow/permit records. It forbids:

- a customer GitHub App private key held by Launch & Own;
- a customer Cloudflare API token beyond the active owner session;
- a customer OAuth refresh token beyond the active owner session;
- assistant conversation or form-submission data.

The customer-owned assistant's private key stays in the customer Worker. The fallback
Pages token is customer-issued but session-bound, encrypted and path-restricted; it is
deleted on sign-out and on an authorization-epoch change.

---

## 6. Explicit consent

Consent is three distinct records, not one boolean:

1. **scope consent** — `scopeConsentCopy` names the exact service action, scopes and
   new provider consent.
2. **cost consent** — `costConsentCopy` names the account, products, published limits,
   retention and the absence of a dollar estimate.
3. **privacy consent** — `privacyConsentCopy` names data locations, retention and the
   deletion path.

The wiring stream shows all three on the review screen, records their three digests
beside the approval id, and re-checks them before issuing a write permit. The WS2
approval envelope stays at version 1; a future version may carry the consent records
directly. A stored default, a digest field or a provider OAuth screen is never treated
as consent. Visitor insights is disclosed in the site approval and has its own launch
toggle; it is never inferred from a default.

---

## 7. Provider plan limits and cost

The contract never estimates a dollar amount and never enables billing. It checks
current plan evidence against published allowances, blocks a known overrun, and
requires an explicit owner acknowledgement. The review record and its digest name the
exact service, account, products, limits and evidence window.

| Product | Free allowance used by this contract |
| --- | --- |
| Workers | 100,000 requests/day; 10 ms CPU per invocation |
| D1 | 5,000,000 rows read/day; 100,000 rows written/day; 5 GB total; 500 MB/database; 10 databases |
| Workers AI | 10,000 Neurons/day |
| R2 | Standard allowance needs a separate customer subscription |
| Pages | preview builds and deployments share the account allowance; no fixed number is asserted |

`evaluateCostReview` requires plan evidence no older than 900 seconds for a reviewed
service (`forms`, `assistant`), and the caller must name the executing Cloudflare
account (`expectedAccountId`). Missing, future, stale, expired, foreign-account,
missing-account or unknown-plan evidence blocks provisioning. A free plan is checked
against current usage. Every required measurement for the product must be a
non-negative number (or a boolean for R2 subscription) in the usage row; a missing row
and an empty or negative row are both blockers, never an assumption of zero. A paid
plan needs a separate overage acknowledgement.

`assessZipCpu` closes the ZIP Free-plan gap recorded in WS1: a 5.19 MiB archive that
used 95 ms of CPU cannot be claimed to work on the 10 ms Free cap. The plan evidence
must be bound to the account that will execute ZIP processing. A paid plan removes the
cap; a missing measurement or missing account fails closed.

`auditCostFacts` checks the WS2 manifest's `providerPlan` and `costReview` against this
policy before the manifest can proceed.

---

## 8. Privacy and retention

Data placement is a policy, not an adjective. The onboarding database never becomes a
second customer data store.

| Service | Data class | Allowed locations | Retention | Deletion |
| --- | --- | --- | --- | --- |
| `zip_launch` | none | platform R2 staging, customer GitHub, Cloudflare Pages | 0 | none |
| `forms` | personal | customer D1, customer Worker, owner email | 1–365 days | time-bound |
| `domain` | none | Cloudflare zone | 0 | none |
| `redirects` | none | customer GitHub | 0 | none |
| `email_routing` | none | Cloudflare Email Routing, owner mailbox | 0 | none |
| `analytics` | public | Cloudflare Web Analytics | 0 | none |
| `previews` | none | customer GitHub, Cloudflare Pages | 0 | none |
| `assistant` | private | customer D1, customer Worker, customer Access | 1–365 days | owner-delete or time-bound |

`planPrivacyReview` refuses an unknown classification, a classification that differs
from the service policy, retention outside the service range, a deletion plan the
service does not allow, personal data with no retention or no deletion plan, and
retention for a service that stores nothing. Personal data also needs an explicit
acknowledgement.

`assertDataLocation` is an allow-list. `assertNoPersonalDataInLogs` accepts only the
closed `AUDIT_EVENT_FIELDS` schema: a stable `event` code plus typed operational fields
such as `code`, `service`, `siteId`, counts, durations and provider ids. Values must be
primitives that pass the field's validator. An unknown field, a nested object/array, a
form row, `reply_email`, `fields_json`, a conversation or an arbitrary payload is
refused. Form rows stay in the customer D1 and are never turned into an audit event.
`retentionExpiry` and `isRetentionExpired` derive a bounded expiry without reading a
clock; the wiring stream owns the scheduled deletion.

`auditPrivacyFacts` checks the WS2 manifest's classification, retention, deletion,
privacy review and `durableCentralCredentials: false`.

---

## 9. Replay protection and single-use permits

The chain is deliberately narrow:

```text
one WS2 approval  ->  one approved execution  ->  one permit per operation  ->  one adapter call
```

WS2 binds one approval to every resource operation in the manifest. WS3 does not spend
that approval on the first write. `buildApprovedExecution` consumes the accepted
approval once, derives its exact operation set from `approval.scope.resources`, and
binds the manifest, capability report, tenant fence and expiry. `assertExecutionIssuable`
refuses a second execution for the same approval (`approval_consumed`). A duplicate
execution id is a replay.

`buildWritePermit` binds the execution id and digest, approval id and digest, manifest
digest, capability digest, decision, tenant fence and fence digest, service, operation
id, resource key and kind, provider, deterministic provider name, identity digest,
idempotency key, stable authorization facts digest, authorization epoch and session
hash. It expires with the earliest of five minutes, the execution, and the live
authorization. The permit only covers an operation that the execution approved; any
other resource or operation is `execution_operation_missing` or `execution_identity_mismatch`.

`verifyWritePermit` re-validates the execution, manifest, approval, preflight, permit
digest, fence, identity and operation. At consumption it **requires fresh `live`
evidence** and recomputes `verifyLiveFence`; the permit's stored facts digest is not
evidence. The stable `authorizationFactsDigest` deliberately excludes observation
timestamps and expiries: a fresh read at a later time is valid if its own freshness
checks pass and the stable facts are unchanged. A grant revoked, an epoch changed or a
resource moved between issuance and consumption is `permit_live_fence_changed` or
`permit_authorization_changed`.

The permit is single use. `consumeWritePermit` appends the permit id once and refuses a
second call (`write_permit_consumed`). `assertPermitIssuable` refuses a second permit
for the same execution/resource/operation (`permit_already_issued`).
`verifyWritePermit` defaults `approvalConsumed` to `false`, so the wiring stream must
pass `true` only after the approval row was consumed atomically when the execution
started.

The wiring stream still owns the atomic database update: one unique row per approval
id (starting one execution), one unique row per execution operation/permit id, inserted
before the adapter call. A failed provider write keeps its receipt `unknown`; it does
not mint a new permit silently.

---

## 10. Revocation

Sign-out deletes the local session **before** it tries any provider call:

1. delete the local session row;
2. clear `__Host-esp_session` and the login-flow cookie;
3. invalidate the authorization epoch so queued jobs and option executions fail
   closed;
4. delete unconsumed OAuth flow state;
5. fence any open provider attempt;
6. revoke each connected provider grant with the confidential client credential;
7. record a revocation receipt without token or response material.

`verifyRevocationReceipt` proves the local steps completed **in plan order** and reports
provider outcomes as `revoked` or `unconfirmed`. A provider step that was in the plan
was connected when sign-out started; it cannot claim `not-connected` without separate
verified absence, so the receipt reports `revocation_provider_outcome_invalid` rather
than manufacturing a clean result. `fullyRevoked` is true only when every local step is
done and no provider is unconfirmed. A provider outage is reported as
`revocation_unconfirmed`, never as success, and the deleted credential is never
retried. `assertCredentialNotRevoked` refuses a credential whose recorded revocation
time has passed.

`buildRevocationReceipt` and `verifyRevocationReceipt` both refuse an order that moves a
provider call ahead of local session deletion, cookie clearing, epoch invalidation,
flow deletion or open-attempt fencing (`revocation_order_invalid`). The receipt is
bound to its plan digest and its own digest, so it cannot be reused for another plan or
edited after the fact.

---

## 11. Domain/OAuth review record and signoff gate

[`src/ws3-security/review.mjs`](../../src/ws3-security/review.mjs) is the
machine-readable review. It has 23 findings across nine areas: least-privilege grants,
tenant fencing, credential lifetime, explicit consent, provider plan limits,
privacy/retention, replay, revocation and no durable central credentials. Every
finding names evidence, an owner, a remediation and the milestone before which it must
be closed.

The contract does not approve itself. `CONTRACT_APPROVAL` is an honest **pending**
record: `approved: false`, no approver, no evidence URL, and a literal `contractDigest`
(`a3d94776…`) that names the exact artifact awaiting signoff. A record authored inside
this branch is not attributable evidence, and the PR
[#262](https://github.com/mitchelldawkinsjr/launch-and-own/pull/262) discussion
contained only SEOS changes-requested reviews of this work, so nothing in it
substantiates Domain/OAuth approval. `reviewSummary` therefore reports
`status: 'signoff_pending'` and `readyForM0: false`, and `validateReview` reports
`contract_signoff_pending`.

A signoff is closed only with `recordDomainOauthSignoff`, which builds the completed
record and requires all of:

- the accountable Domain/OAuth owner and an attributable date (`approver_missing`,
  `approval_date_missing`);
- a citation of the **specific** approving review or comment — an anchor such as
  `#pullrequestreview-…`, `#issuecomment-…` or `#discussion_r…` on this repository.
  The bare PR landing page is refused with `approval_evidence_not_specific`, and a
  non-repository URL with `approval_evidence_missing`;
- the exact artifact identity: the contract digest bound into the record, plus
  optionally the full 40-hex reviewed commit SHA (`approval_artifact_unidentified`,
  and `approval_contract_changed` when the digest no longer matches the contract).

The completed record's digest is literal: changing any finding or its disposition
after signoff invalidates it until the owner approves the revised artifact.
`DOMAIN_OAUTH_SIGNOFF` is the same record, and `readyForActivation` stays false
regardless, because wiring, live evidence and optional-service acceptance are
separate milestones.

Before M0 can be reported ready, the accountable Domain/OAuth owner must still record
the attributable signoff described above; every other open finding remains an
implementation obligation for its named owner, including
the current Cloudflare base scopes ahead of need, the GitHub `administration:write`
alternative, live fence enforcement in the wiring stream, atomic approval/execution
consumption, encryption-key rotation, the ZIP Free-plan CPU limit, analytics consent
copy and the combined consent review.

Ownership of the open items:

| Owner | Scope |
| --- | --- |
| **Domain/OAuth** | OAuth client registration, provider permission set, key rotation, revocation transport |
| **wiring** | Live evidence collection, consent screen, atomic approval/permit ledger, ZIP CPU preflight, analytics disclosure |
| **WS3** | Contract, policy, verification and review record |
| **#83** | Architecture and orchestration; no shared-route change without agreement |
| **#165** | Customer-owned assistant design and credential model |

No shared route, Worker, manifest, migration, OAuth scope, package script or release
matrix is changed by WS3.

---

## 12. Integration sequence for the wiring stream

1. Resolve the owner, account and site fence. Collect provider grant and plan evidence
   server-side.
2. Build the WS2 manifest, preflight report and approval request.
3. Build the scope, cost and privacy review for the selected service; show all three
   consent records in owner language and record their digests beside the approval id.
4. Obtain the owner decision. Consume the WS2 approval atomically by starting one
   approved execution, and re-check the three consent digests before the first permit.
5. Immediately before each operation, collect fresh live evidence with the exact
   `resourceKey` and `operationId` and call `verifyLiveFence`. A create target may be
   `found: false`; a mutation or deletion target must already exist. Refuse on any
   mismatch; never downgrade to a warning.
6. Build one `write-permit` for that operation inside the approved execution. Insert
   its id into the unique permit ledger, then call `invokeAdapter` with one WS2 context.
   Repeat for the next approved operation; do not start a second execution.
7. Record one WS2 receipt per attempt. Verify the receipt chain before the next
   operation or the `live` transition.
8. On sign-out or an account change, run the revocation plan, delete the local session
   first and report an unconfirmed provider honestly.

The wiring stream may edit its own route, queue, storage and UI. It may not add a
scope, resource, operation or provider, reinterpret an old approval, or introduce a
second publishing path.

---

## 13. Rejection vocabulary

Every refusal is a `SecurityContractError` with a stable `code` and a plain sentence.
Codes are contract: the UI maps them to owner language, the wiring stream logs them and
tests assert them. Common families:

- `scope_*` — request shape, least privilege, missing, unknown, ahead of need.
- `credential_*` / `durable_central_credential_forbidden` — audience, lifetime, storage,
  revocation and the central-store prohibition.
- `evidence_*` / `session_*` / `tenant_*` / `grant_*` / `resource_*` /
  `authorization_epoch_*` / `service_*` / `fence_*` — live tenant fencing.
- `execution_*`, `approval_consumed`, `permit_*`, `write_permit_*` — approval
  consumption, replay and permit binding.
- `plan_*`, `expected_account_missing`, `usage_evidence_missing`,
  `usage_evidence_invalid`, `subscription_required`, `cost_review_*`, `workers_cpu_*` —
  plan limits and cost consent.
- `privacy_*`, `retention_*`, `deletion_plan_*`, `data_location_forbidden`,
  `audit_event_*`, `log_*`, `personal_data_in_log` — privacy and retention.
- `revocation_*` — sign-out and provider revocation.
- `invalid_*` / `*_required` — input shape and missing prerequisites.

Do not reuse a code for a different meaning; add a new one.

---

## 14. Verification and evidence

```sh
node --test tests/ws3-security-check.mjs
```

The suite is added to the repository test set by the wiring stream; WS3 does not edit
`package.json`. It proves, with no network and no credential:

- every policy validates and every cited evidence path exists;
- the approved launch base is narrower than the recorded current grant and the current
  grant still matches WS1;
- each service has one purpose, the expected incremental scopes and a consent record;
- scope requests cannot widen, duplicate, invent or omit a required scope;
- every service can prove a fresh fenced grant for its own used providers, including
  the provider-filtered dependency case;
- a first launch accepts provider-confirmed absence for create targets and still
  requires each prerequisite to exist; a mutation or deletion target must exist;
- a service with a dependency must prove that dependency was applied;
- a scope attributed to another provider cannot satisfy a requirement group;
- stale, future, expired, unauthenticated, changed-session, changed-epoch, changed-owner,
  changed-account, changed-site, expired-grant, missing-scope and moved-resource
  evidence is refused;
- credentials expire at the earliest bound, require the intended audience, an active
  session, a session expiry and explicit at-rest sealing, and no durable central
  customer credential exists;
- one approval starts one execution and every approved operation gets its own permit;
- every non-manual provision and uninstall operation can receive and verify a permit;
- a permit cannot be replayed, reused for another resource, extended past five minutes
  or outlive fresh evidence; a fresh observation at a later timestamp with unchanged
  stable facts still verifies, and a revocation between issue and consumption is
  refused;
- plan evidence and usage are bound to the executing account, and empty, missing or
  negative measurements block a reviewed service; the ZIP CPU cap includes the
  executing account;
- privacy location, retention, deletion, acknowledgement and the closed audit-event
  schema behave; `reply_email`, `fields_json` and nested payloads are refused;
- a revocation receipt is local-first in plan order, cannot claim a planned provider was
  not connected, is honest about an unconfirmed provider and is bound to its plan;
- the Domain/OAuth review covers every area, honestly reports its pending signoff,
  refuses a signoff that cites the PR landing page instead of a specific approving
  review or comment, and refuses an approval whose contract digest no longer matches;
- this document names every reviewed boundary and the verification command.

Fixtures use the real WS2 manifest, preflight and approval builders, so a change to the
WS2 contract shows up here instead of drifting silently.

---

## 15. Residual gaps

Owned by other streams, not claimed by WS3:

- No OAuth client registration, consent route, provider adapter or queue is included.
- The wiring stream must prove live collection of the fenced evidence and the atomic
  approval/permit ledger against a real account.
- Encryption-key rotation has no key version or staged runbook yet (open finding).
- The current Cloudflare sign-in grant remains wider than the approved base until
  Domain/OAuth changes the client registration.
- The ZIP Free-plan CPU result is a single near-limit observation, not a distribution.
- No optional service is claimed live or independently accepted.

The contract is only as trustworthy as the server-side evidence collector and the
atomic consumption it requires.
