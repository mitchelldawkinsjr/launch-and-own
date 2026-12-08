# WS2 — Provisioning contract (M0)

**Status: implemented contract, ready for owner approval.** This document defines the
provisioning boundary; it does not claim that any optional service is live. Availability still
follows [`distribution/release-matrix.json`](../../distribution/release-matrix.json) and the WS1
baseline ([`WS1-BASELINE.md`](WS1-BASELINE.md)).

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · work thread
[#246](https://github.com/mitchelldawkinsjr/launch-and-own/issues/246) · depends on WS1 (baseline
inventory) · WS3 owns least-privilege grants, tenant fencing, credential lifetime, provider plan
limits, privacy/retention review and revocation.

Machine-readable source: [`src/ws2-provisioning/`](../../src/ws2-provisioning/). Verification:
`node --test tests/ws2-provisioning-check.mjs`.

The contract is pure. It contains no `fetch`, no provider SDK, no credential read and no route.
The wiring stream selects a service, collects provider evidence server-side, builds a capability
report, asks the owner to approve one exact envelope, then hands one typed operation at a time to
a registered adapter.

---

## 1. Why this boundary exists

A manifest is untrusted input. If a manifest could name an endpoint, method, header, operation or
credential, then "approve this launch" would become "authorize an arbitrary provider request".
WS2 therefore splits provisioning into four closed layers:

| Layer | Owns | Cannot do |
| --- | --- | --- |
| **Catalogue** (`services.mjs`) | Which service, resource, provider, operation, owner and uninstall disposition exist | Add a resource or provider from input |
| **Manifest** (`manifest.mjs`) | Typed values for the resources of exactly one catalogue service | Name an operation, URL, request or secret |
| **Preflight + approval** (`capabilities.mjs`, `approval.mjs`) | A fresh, fenced capability report and one exact, expiring approval digest | Treat a boolean or a stored digest as consent |
| **Adapter** (`adapter.mjs`, `operations.mjs`) | One registered operation with typed params and a deterministic identity | Receive the whole manifest, a URL or a credential |

No layer calls a provider. WS3, the wiring stream and the provider adapters own that.

**Non-goals.** This work does not implement a provider adapter, an OAuth grant, a route, a queue,
a UI, a release-matrix change or a new publishing stack. It does not modify shared entry points,
routers, app manifests or migrations. The customer-owned assistant (#165) must reuse this contract
and the imported-site approval path; it may not fork a second provisioning path (#83/#165
boundaries stay as WS1 recorded them).

---

## 2. Versions and compatibility

| Constant | Value | Meaning |
| --- | ---: | --- |
| `MANIFEST_VERSION` | 1 | Shape of the manifest envelope |
| `SERVICE_CATALOG_VERSION` | 1 | Catalogue entries and their resource keys |
| `OPERATION_VERSION` | 1 | Registered operation ids and typed inputs |
| `IDENTITY_VERSION` | 1 | Resource-identity payload and name templates |
| `PREFLIGHT_VERSION` | 1 | Capability snapshot and report |
| `APPROVAL_VERSION` | 1 | Approval envelope and scope |
| `RECEIPT_VERSION` | 1 | Receipt and receipt-chain summary |
| `GRAPH_VERSION` | 1 | Dependency graph and execution plan |
| `UPDATE_VERSION` | 1 | Update and uninstall plans |
| `ADAPTER_VERSION` | 1 | Adapter and adapter-context envelopes |

Every persisted payload carries `v`. A breaking change increments the relevant constant; a
breaking manifest or catalogue change increments `MANIFEST_VERSION` and
`SERVICE_CATALOG_VERSION` together. Existing approvals are never reinterpreted. A manifest whose
`v` or `manifestVersion` is not the current version is rejected with
`manifest_version_unsupported`.

---

## 3. Service catalogue

Eight services match the WS1 baseline exactly. Dependencies are service-level and cannot be
supplied by a manifest.

| Service | Depends on | Resources | Mutates |
| --- | --- | --- | --- |
| `zip_launch` | — | repository, files, pages_project, analytics_site (optional) | yes |
| `forms` | `zip_launch` | turnstile_widget, database, schema, worker, site_connection | yes |
| `domain` | `zip_launch` | pages_domain | yes |
| `redirects` | `zip_launch` | redirects_file | yes |
| `email_routing` | `domain` | email_rule | yes |
| `analytics` | `zip_launch` | analytics_site | yes |
| `previews` | `zip_launch` | preview_policy (read-only verification) | no |
| `assistant` | `zip_launch` | repository, database, worker, github_app (external), access_application (external) | yes |

Nineteen resources, eighteen registered operations. A catalogue entry may declare:

- `requires`: `connection`, `scope` (all-of or any-of), `feature` or `manual` requirements.
- `resources[].dependsOn`: resource-level order, declared by code, never by a manifest.
- `resources[].identityParams`: the params that participate in identity (for example `branch` or
  `hostname`).
- `resources[].operations`: `apply` and/or `remove` from the closed operation registry.
- `resources[].uninstall`: `delete`, `retain`, `manual` (with a step id) or `cascade` (with the
  parent key).
- `factsPolicy`: allowed data classification, retention range, deletion plans, cost review and
  privacy review.

`validateServiceCatalog()` runs in tests and fails loudly on a malformed entry rather than at the
first customer launch.

### 3.1 Ownership map

Ownership vocabulary:

- **`customer`** — created in the owner's GitHub or Cloudflare account and owned by them.
- **`launch-and-own`** — created by this product for the owner; never a data store.
- **`external`** — the owner creates it in a provider dashboard; Launch & Own only guides it.

| Service | Resource | Kind | Provider | Owner | Uninstall |
| --- | --- | --- | --- | --- | --- |
| zip_launch | repository | github-repository | GitHub | customer | retain |
| zip_launch | files | github-files | GitHub | customer | retain |
| zip_launch | pages_project | pages-project | Cloudflare | customer | delete |
| zip_launch | analytics_site | analytics-site | Cloudflare | customer | delete |
| forms | turnstile_widget | turnstile-widget | Cloudflare | customer | delete |
| forms | database | d1-database | Cloudflare | customer | delete + data acknowledgement |
| forms | schema | d1-schema | Cloudflare | customer | cascade with database |
| forms | worker | worker-script | Cloudflare | customer | delete |
| forms | site_connection | github-files | GitHub | customer | retain |
| domain | pages_domain | pages-domain | Cloudflare | customer | delete (detach) |
| redirects | redirects_file | github-files | GitHub | customer | retain |
| email_routing | email_rule | email-rule | Cloudflare | customer | delete |
| analytics | analytics_site | analytics-site | Cloudflare | customer | delete |
| previews | preview_policy | pages-preview-policy | Cloudflare | customer | retain |
| assistant | repository | github-repository | GitHub | customer | retain |
| assistant | database | d1-database | Cloudflare | customer | delete + data acknowledgement |
| assistant | worker | worker-script | Cloudflare | customer | delete |
| assistant | github_app | external-github-app | GitHub | external | manual step |
| assistant | access_application | external-access-application | Cloudflare | external | manual step |

Every entry declares `uninstallContract.owner: "customer"`, `credentialsTouched: false` and
`defaultDataDisposition: "retain"`. Launch & Own holds no durable customer credential for any
resource. The assistant's private GitHub App key and Access application stay in the customer's
account; WS2 only records the owner action.

### 3.2 Scope boundary

WS2 names required scopes so preflight can report a missing grant; it does not request them. The
declared incremental scopes stay inside the WS1 baseline (`SCOPE_BASELINE`): GitHub
`contents:write`, `repository_creation:write`, `administration:write`; Cloudflare
`account-settings.write`, `page.read`, `page.write`, `zone.read`, `dns.read`,
`email-routing-address.read`, `email-routing-rule.read`, `email-routing-rule.write`, `d1.write`,
`workers-scripts.admin`, `ai.write`. WS3 reviews least-privilege increments, consent copy,
token lifetime and revocation.

---

## 4. Versioned service manifest

A manifest selects **one** service and supplies typed values for that service's resources. It
cannot add a resource, operation, provider, endpoint, header or credential.

```jsonc
{
  "v": 1,
  "kind": "provision",              // provision | update | uninstall
  "service": "zip_launch",
  "manifestVersion": 1,
  "fence": {
    "owner": { "provider": "github", "id": 4242, "login": "willow-owner" },
    "account": { "provider": "cloudflare", "accountId": "<32 hex>" },
    "site": { "id": "site_willow", "slug": "willow-studio" }
  },
  "resources": [
    {
      "key": "files",
      "params": {
        "branch": "main",
        "expectedHeadOid": "<40 hex>",
        "message": "Launch Willow Studio",
        "files": [
          { "path": "public/index.html", "sha256": "<64 hex>", "bytes": 512 }
        ]
      }
    }
  ],
  "artifact": { "kind": "zip", "digest": "<64 hex>", "bytes": 18432, "fileCount": 4 },
  "facts": {
    "providerPlan": "free",
    "dataClassification": "none",
    "retentionDays": 0,
    "deletionPlan": "none",
    "costReview": "not_required",
    "privacyReviewed": false,
    "durableCentralCredentials": false,
    "manualStepsAcknowledged": []
  }
}
```

Rules enforced by `validateManifest`:

- **Exact keys.** Unknown top-level or resource fields are rejected (`manifest_unknown_field`,
  `invalid_resource_entry`), not ignored.
- **Closed resources.** Required (non-optional) resources must be present
  (`missing_resource`); an unknown key is `unknown_resource`; duplicates are
  `duplicate_resource`; a declared dependency must be present (`dependency_missing`).
- **Typed params.** Each operation has an exact object schema. Unknown fields, wrong types,
  out-of-range lengths, unsafe paths and malformed hostnames/shas are rejected with
  `invalid_operation_params`.
- **Artifact lockstep.** A service that publishes GitHub files needs an exact artifact
  (`artifact_required`); an uninstall carries `kind: "none"`; read-only services carry `none`.
- **Facts policy.** Classification, retention, deletion plan, cost review and privacy review must
  match the service policy. No stored data means zero retention; retained data needs a deletion
  plan; personal data needs `time-bound`; `durableCentralCredentials` must be `false`.
- **Manual steps.** Every acknowledged manual step id must belong to the service
  (`unknown_manual_step`). An approval additionally requires all of them to be acknowledged.
- **No provider calls.** Scan every key and value: provider-call keys/URLs fail
  `manifest_provider_call_forbidden`; credential-shaped keys fail `manifest_secret_field`.
  This is defence in depth even when a typed schema would already reject the field.
- **Provider-name uniqueness.** Two resources of the same provider + kind resolving to one name
  fail `duplicate_provider_name`.
- **Uninstall dispositions.** Only the catalogue's allowed set is accepted; a cascade requires
  its parent to be deleted.

`createServiceManifest` is a convenience constructor. It fills only decisions the catalogue
already fixes (manual steps, a single allowed classification/deletion/cost/privacy value, a
`none` artifact when the service publishes no files). It never invents a resource or a param.
`manifestDigest` is SHA-256 over the canonical normalized manifest.

### 4.1 Canonicalization

Approvals use RFC 8785 JSON Canonicalization Scheme (the same scheme as the imported-site
contract) plus SHA-256. WS2 is stricter in one place: numbers must be safe integers, because a
provisioning manifest carries counts, limits and epoch seconds, never a measured float.
Canonical JSON rejects `undefined`, lone surrogates, non-plain objects, cycles and fractions with
stable codes. This makes the approval digest reproducible in any runtime.

---

## 5. Typed adapter interface

The operation registry is the complete set of calls the contract can request. An adapter is keyed
by that registry and by provider.

| Operation | Provider | Effect | Resource kinds |
| --- | --- | --- | --- |
| `github.repository.create` | GitHub | create | github-repository |
| `github.files.commit` | GitHub | mutate | github-files |
| `cloudflare.pages.project.create` | Cloudflare | create | pages-project |
| `cloudflare.pages.project.delete` | Cloudflare | delete | pages-project |
| `cloudflare.pages.domain.attach` | Cloudflare | mutate | pages-domain |
| `cloudflare.pages.domain.detach` | Cloudflare | delete | pages-domain |
| `cloudflare.analytics.site.register` | Cloudflare | create | analytics-site |
| `cloudflare.analytics.site.delete` | Cloudflare | delete | analytics-site |
| `cloudflare.d1.database.create` | Cloudflare | create | d1-database |
| `cloudflare.d1.database.delete` | Cloudflare | delete | d1-database |
| `cloudflare.d1.schema.apply` | Cloudflare | mutate | d1-schema |
| `cloudflare.workers.script.upload` | Cloudflare | create | worker-script |
| `cloudflare.workers.script.delete` | Cloudflare | delete | worker-script |
| `cloudflare.turnstile.widget.create` | Cloudflare | create | turnstile-widget |
| `cloudflare.turnstile.widget.delete` | Cloudflare | delete | turnstile-widget |
| `cloudflare.email.routing.rule.create` | Cloudflare | create | email-rule |
| `cloudflare.email.routing.rule.delete` | Cloudflare | delete | email-rule |
| `cloudflare.pages.preview_policy.verify` | Cloudflare | read | pages-preview-policy |

An adapter implements only its provider's operations. Every operation implementation provides
`preflight`, `observe` and either `apply` (non-delete) or `remove` (delete); the other verb must be
`null`. `assertAdapterConformance(adapter, manifest)` checks exactly the operations the manifest
needs for that provider.

The adapter receives a context, never the manifest:

```jsonc
{
  "v": 1,
  "operationId": "github.repository.create",
  "identity": { "resourceKey": "repository", "providerName": "esp-willow-studio", "identityDigest": "<64 hex>", "idempotencyKey": "<64 hex>" },
  "params": { "private": true, "description": "Willow Studio customer site" },
  "manifestDigest": "<64 hex>",
  "approvalDigest": "<64 hex>"
}
```

`invokeAdapter(adapter, { method, context, manifest, baseManifest, approval })` validates the adapter,
method, manifest and context before calling one implementation, then validates and sanitizes the
result before returning it:

- The context params are re-checked against the selected operation (`invalid_operation_params`);
  an implementation can never receive an undeclared field.
- The identity is recomputed from the approved manifest (or the base manifest for an uninstall) and
  must match `resourceKey`, `resourceKind`, `provider`, `providerName`, `identityDigest` and
  `idempotencyKey`. A context for another provider, resource kind or operation is refused.
- An uninstall context is bound to the approved uninstall before its removal target is derived:
  the base manifest must match the approved `base.manifestDigest` and the same service and tenant
  fence (`invalid_adapter_context`). When the approval envelope is supplied, the removal target
  must also match that resource's entry inside `approval.scope`.
- Applied/reused/failed/unknown for a write; deleted/retained additionally for a delete.
- A provider identity is `{provider, resourceId, resourceName}` only — no token, URL or header.
  `resourceName` accepts the full catalogue name-template range (up to 255 characters, including
  `@` in an email-routing rule); `resourceId` stays independently bounded. The deterministic-name
  binding itself never relaxes.
- `preflight` returns exactly `{ok, observations: [{code, state}]}`; `observe` returns exactly
  `{found, provider, output, error}`. Each value is type-, enum- and pattern-checked.
- The result never carries secret material; receipts reject credential-shaped keys and URLs.

`createInertAdapter(provider)` implements every registered operation for the provider and fails
closed with `adapter_not_configured`. It exists so the wiring stream can be assembled and tested
before a provider implementation lands. **No adapter is included in this workstream.**

The contract forbids: a URL/method/header/body/credential from a manifest; the whole manifest or
another resource's params reaching an adapter; adapter registration of new operation ids; a secret
or provider URL in an adapter result.

---

## 6. Deterministic resource identity

Identity answers three questions separately:

1. **Which logical resource?** — `identityDigest`.
2. **Is this the same mutation as before?** — `idempotencyKey = SHA-256("launch-and-own-idempotency-v1:" + identityDigest)`.
3. **What name does the provider see?** — `providerName` from a fixed template.

The digest covers `v`, `kind`, tenant fence, service, resource key, resource kind, logical name,
name template and only the resource's declared `identityParams`. Artifact bytes, costs and
unrelated options are excluded: changing a site's HTML must not create a second repository.
Changing the owner/account/site, a resource key or an identity param (custom hostname, branch)
does create a new identity. `assertIdentityStable` refuses to treat such a change as an update.

| Template | Example |
| --- | --- |
| repository | `esp-willow-studio` |
| pages-project | `esp-willow-studio-site` |
| site-files / redirects-file | `esp-willow-studio#main` / `esp-willow-studio#public/_redirects` |
| pages-domain / analytics-site | `willow.example` |
| forms database / worker / widget | `esp-willow-studio-site-forms` / `...-form` / `launch-and-own-form-...` |
| assistant repository / database / worker | `willow-studio-assistant` / `lo-assistant-willow-studio` |

Names are derived, length-checked and pattern-checked (`invalid_provider_name`). They are never
supplied by a manifest.

### 6.1 Tenant fence

```jsonc
{
  "owner":   { "provider": "github", "id": 4242, "login": "willow-owner" },
  "account": { "provider": "cloudflare", "accountId": "<32 hex>" },
  "site":    { "id": "site_willow", "slug": "willow-studio" }
}
```

Exactly these keys; any extra key, wrong provider, malformed id or non-slug site is
`invalid_fence`. A capability snapshot, manifest, approval and receipt must share the same fence;
mismatch is `fence_mismatch` or `account_mismatch`. WS3 owns the live re-check of the fence before
each write.

---

## 7. Capability and preflight report

The caller collects provider evidence server-side and passes a fenced snapshot. Preflight is a
pure projection; it never calls a provider.

```jsonc
{
  "v": 1,
  "observedAt": 1760000000,
  "expiresAt": 1760000600,
  "fence": { "owner": {}, "account": {}, "site": {} },
  "providers": {
    "github": { "connected": true, "plan": "free", "scopes": ["contents:write"], "features": {} },
    "cloudflare": { "connected": true, "plan": "free", "scopes": ["page.read"], "features": { "web_analytics": true }, "accountId": "<32 hex>" }
  }
}
```

Evidence older than `DEFAULT_MAX_EVIDENCE_AGE_SECONDS` (900), future-dated, expired or from
another fence is never treated as ready. The report expiry is
`min(snapshot.expiresAt, observedAt + maxAgeSeconds)`, so evidence that passed the age check when
the report was built cannot become acceptable again at a later approval check.

`buildPreflightReport` evaluates every `connection`/`scope`/`feature`/`manual` requirement of the
service and of the present resources, de-duplicates them and returns:

```jsonc
{
  "v": 1,
  "kind": "capability-preflight-report",
  "fence": {},
  "service": "zip_launch",
  "manifestDigest": "<64 hex>",
  "observedAt": 1760000000,
  "maxAgeSeconds": 900,
  "expiresAt": 1760000600,
  "status": "ready",                       // ready | needs_manual_step | blocked | stale_evidence | fence_mismatch
  "requirements": [ { "id": "scope:github:contents:write", "state": "satisfied", "code": null } ],
  "manualSteps": [],
  "blockingCodes": [],
  "resourceKeys": ["files", "pages_project", "repository"],
  "providerPlan": { "github": "free", "cloudflare": "free" },
  "readyForApproval": true,
  "canProvision": true,
  "digest": "<64 hex>"
}
```

- `ready` — every requirement is satisfied; provisioning may start after approval.
- `needs_manual_step` — provider evidence is fine but an owner dashboard action remains. The
  report is approvable only after the manifest acknowledges the step; `canProvision` stays false.
- `blocked` — a connection, scope or feature is missing (`provider_not_connected`,
  `scope_missing:...`, `feature_unavailable:...`).
- `stale_evidence` — evidence is future, older than the maximum age, or past `expiresAt`.
- `fence_mismatch` — the snapshot belongs to another owner/account/site.

A digest field is not evidence. `assertPreflightMatches` recomputes the report payload, re-checks
the manifest, fence and expiry, and verifies the derived flags. `verifyApproval` calls it before
trusting an approval.

---

## 8. Exact approval digest

An approval is an envelope, not a boolean and not a digest alone:

```jsonc
{
  "v": 1,
  "kind": "launch-and-own-provisioning-approval",
  "decision": "provision",                  // provision | update | uninstall
  "approvalId": "<32 hex>",
  "fence": {},
  "service": "zip_launch",
  "manifestDigest": "<64 hex>",
  "capabilityDigest": "<64 hex>",
  "factsDigest": "<64 hex>",
  "artifactDigest": "<64 hex>",
  "scope": {
    "resources": [ { "key": "repository", "identityDigest": "...", "providerName": "...", "ownership": "customer", "operation": "github.repository.create", "disposition": null } ],
    "dependencies": [],
    "destructive": [],
    "retained": [],
    "manual": []
  },
  "manualSteps": [],
  "issuedAt": 1760000001,
  "expiresAt": 1760000600,
  "singleUse": true,
  "approvalDigest": "<64 hex>"
}
```

`approvalDigest = SHA-256(canonicalJson(envelope without approvalDigest))`. The envelope binds:
the exact manifest (typed resources, artifact, facts), the preflight report, the resource identity
scope, every acknowledged manual step, the decision kind, a tenant fence and an expiry. The
lifetime is at most one hour.

`verifyApproval` rejects with a stable code when:

| Code | Meaning |
| --- | --- |
| `invalid_approval` | Wrong shape, version, kind, flags or id |
| `approval_not_yet_valid` / `approval_expired` | Outside the issued/expiry window |
| `manifest_changed` | Manifest digest, or validation, differs |
| `facts_changed` / `artifact_changed` | Facts or artifact no longer match |
| `decision_mismatch` | Approval kind differs from the manifest |
| `fence_mismatch` | Another tenant |
| `capability_changed` / `preflight_manifest_mismatch` / `preflight_stale` | Preflight is not the approved report |
| `invalid_preflight` / `preflight_digest_mismatch` | Report payload was modified |
| `scope_changed` | Resource identity, dependency or manual scope changed |
| `base_missing` / `base_changed` | Uninstall base is absent or no longer matches |
| `approval_mismatch` | Envelope digest differs |
| `approval_consumed` | Approval id already used |

A digest is still not consent. WS3 and the adapter re-read live authorization immediately before
each write; a stored approval never bypasses that check. Approvals are single use.

---

## 9. Lifecycle states

The owner-observable states are `queued → provisioning → pending_deployment → live`, with
`failed` and `needs_reauthorization` as recovery states, plus `reconciling`, `uninstalling` and
`uninstalled`. The full machine adds pre-approval review and update states:

```
draft → preflight_ready → awaiting_approval → approved → queued → provisioning
      → pending_deployment → live ⇄ updating → provisioning …
live → uninstalling → uninstalled
queued/provisioning/pending_deployment/updating → failed | needs_reauthorization | reconciling
```

`assertTransition` and `applyEvent` reject a skipped or unknown transition with
`invalid_transition`/`unknown_state`/`unknown_event`. `draft`, `preflight_ready`,
`awaiting_approval`, `approved` and `updating` are not owner-observable release states.

Resource-level states also cover manual and cascade cases:
`pending, applying, applied, reused, updating, failed, unknown, deleting, deleted, retained,
skipped, manual, cascade, partial`. `applied → deleting → deleted` is checked; an ambiguous
`unknown` requires reconciliation before the next delete.

---

## 10. Receipt schema

One receipt records one adapter attempt for one resource operation.

```jsonc
{
  "v": 1,
  "kind": "launch-and-own-provisioning-receipt",
  "receiptId": "receipt-0001",
  "approvalId": "<32 hex>",
  "approvalDigest": "<64 hex>",
  "fence": {},
  "service": "zip_launch",
  "resourceKey": "pages_project",
  "operationId": "cloudflare.pages.project.create",
  "attempt": 1,
  "identityDigest": "<64 hex>",
  "idempotencyKey": "<64 hex>",
  "provider": { "provider": "cloudflare", "resourceId": "...", "resourceName": "esp-willow-studio-site" },
  "outcome": "applied",                     // applied | reused | failed | unknown | deleted | retained
  "output": { "digest": "<64 hex>", "revision": "rev-1" },
  "error": null,
  "reconcile": { "required": false, "reason": "" },
  "startedAt": 1760000010,
  "finishedAt": 1760000020
}
```

Rules:

- `applied`/`reused` require a provider identity and output digest; `deleted` records no new output
  digest; `retained` records the retained provider resource.
- `failed` requires a stable error code and a `retryable` flag; it cannot claim output or require
  reconciliation.
- `unknown` must set `reconcile.required` with a reason, and must not claim output or an error. It
  may carry `provider: null` when the attempt ended before a provider identity was observed; its
  approval, fence, operation and deterministic digests must still match, and the chain demands
  reconciliation before any retry.
- Terminal outcomes cannot carry an error or require reconciliation.
- The operation and identity must match the approved manifest. A receipt for another approval is
  `receipt_gate_changed`; another tenant is `receipt_fence_mismatch`; another identity is
  `receipt_identity_mismatch`.
- Receipts are scanned for credentials and provider URLs. They carry a provider id/name only.

`verifyReceiptChain` returns `{ok, complete, codes, resources, resumeFrom,
requiresReconciliation, nextActions}`. It verifies one phase per manifest:

- A provision phase requires every non-manual resource.
- An update phase verifies only the changed and added resources against the update approval. Every
  unchanged resource carries its verified base state forward under the original approval. A
  current-phase receipt for an unchanged resource is an attempt outside the update approval and
  invalidates the chain (`receipt_outside_update_scope`) instead of being silently dropped, so an
  unresolved outcome there can never look like a valid, complete base. A receipt for a resource the
  manifest does not carry is likewise refused (`receipt_operation_mismatch`).
- An uninstall phase validates historical application receipts against the base manifest/approval
  and current deletion receipts against the uninstall manifest/approval. A deletion must reuse the
  provider resource id recorded by its application.
- Terminal outcomes are counted separately per phase: an earlier `applied` is not a duplicate of a
  later `deleted`, and `delete_before_apply` is only raised when no verified application exists.
- A retry resumes only missing or retryable resources; a second terminal application in the same
  phase is `duplicate_application`; an unknown outcome stops the next write until `reconcile`.
  `verifyReceiptChain` accepts `history: [{manifest, approval, receipts}]` for a chain longer than
  one base update. Every adjacent link is re-derived from the phase before it — manifest digest,
  base approval digest, artifact digest, service and tenant fence — so an intermediate update whose
  base approval matches no preceding approval is `base_changed`, and every phase approval must
  carry its own decision. This is the mechanism that prevents duplicate provider resources.

---

## 11. Dependency graph and execution plan

Resource dependencies come from the catalogue, never from a manifest. `buildResourceGraph`
produces stable topological layers with a lexicographic tie-break; `buildOperationPlan` pairs each
ordered resource with its one operation and deterministic identity.

Example ZIP order: `repository → files → pages_project → analytics_site`. Forms:
`database → turnstile_widget → schema → worker → site_connection`. `buildServiceGraph` orders the
eight services; `transitiveDependencies('email_routing')` is `['domain', 'zip_launch']`.
`assertServiceDependenciesReady` refuses a service whose prerequisite is not applied.

---

## 12. Update contract

An update is a new manifest, not a git revert and not an edit in place.

- `kind: "update"` and a `base` of `{manifestDigest, artifactDigest, approvalDigest, revision}`.
- The base must be the current manifest and artifact (`stale_base`, `base_changed`).
- Service, tenant fence and resource identity may not change for any retained resource. A changed
  identity param (hostname, branch, owner) is `identity_changed` and needs an explicitly approved
  replacement flow, never an in-place attach that orphans the old provider object.
- Removing a resource requires `resource_removal_requires_uninstall`; adding a non-optional
  resource requires a new service; an optional resource may be added (`added`).
- File params and the artifact digest must change together (`artifact_scope_mismatch`); an
  unchanged update is `no_change`.
- The plan lists only changed/added resources in dependency order and requires its own approval.
- `assertUpdateChangesOnly(plan, allowedKeys)` lets the wiring stream prove an update stayed inside
  the approved set.

---

## 13. Uninstall contract

Uninstall is explicit and ordered, not "delete everything".

- `kind: "uninstall"`, a `base` that matches the current manifest/artifact/approval, and an
  uninstall approval for the exact uninstall manifest. `buildUninstallPlan` runs the full
  `verifyApproval` check (manifest, facts, artifact, scope, preflight evidence, lifetime and
  consumption) before it returns a destructive plan; the approval digest is never copied from an
  unverified envelope.
- Every resource that exists in the base needs an explicit disposition (`uninstall_missing_resource`).
  Only the catalogue-allowed dispositions are accepted.
- The base receipt chain must be both `ok` and `complete`; a chain with duplicate terminal attempts
  or other validation codes is `state_not_complete` even if every resource has a terminal receipt.
- Deletes run in reverse dependency order. A cascade disposition is required exactly when its parent
  is deleted, and a cascaded resource is reported as a destructive effect rather than as retained.
- Uninstall takes fenced service dependency state — exactly `{fence, activeServices}`. Removing a
  prerequisite with an active dependent is `active_dependents`: the dependent is uninstalled first,
  under its own approval, and the trusted service state is re-read before this plan is built. A
  caller-supplied removal order is not part of the contract and is rejected
  (`invalid_service_state`), because it proves intent, not completion, and nothing in the approval
  envelope binds it.
- Owner code and history are retained by default: GitHub repositories, file commits and site
  connections are never deleted; an update or revert is a new commit.
- Deleting a resource that holds private data requires `facts.deleteData: true`
  (`data_deletion_acknowledgement_required`). The uninstall plan marks each such deletion with
  `dataDestruction: true`.
- External resources (assistant GitHub App, Access application) become owner manual steps with a
  stable step id. Launch & Own never reads or removes the credential.
- `credentialsTouched` is always `false`. Detaching a hostname never deletes DNS records or a
  zone; deleting email forwarding never touches MX, routing enablement or the destination mailbox.

---

## 14. Rejection vocabulary

Every rejection is a `ProvisioningContractError` with a stable `code` and a plain sentence.
Codes are contract: the UI maps them to owner language, the wiring stream logs them, tests assert
them. Do not reuse a code for a different meaning.

Common families: `manifest_*` (shape, version, provider-call, secret), `invalid_*` (input shape),
`missing_*`/`unknown_*` (catalogue/plan), `facts_*`/`*_mismatch` (policy and binding),
`preflight_*`, `approval_*`, `receipt_*`, `adapter_*`, `*_changed` (stale base/scope/identity),
`*_required` (approval/base/artifact/cascade/service state), `active_dependents`,
`carried_state_incomplete`, `receipt_outside_update_scope` and
`state_not_complete`/`no_change`.

---

## 15. What the wiring stream must do (and must not)

1. Resolve the owner, account and site to a fence. Collect provider evidence server-side.
2. Select one catalogue service and build a manifest from typed owner choices. Never accept an
   operation, endpoint, header or credential from the client.
3. Build the preflight report. Show blocked requirements and manual steps in owner language.
4. For manual steps, obtain the owner acknowledgement and rebuild the manifest, then the report.
5. Build the approval request and show exactly the envelope scope, facts, cost/privacy review and
   expiry. Store the approval only after the owner decision.
6. Before each write, re-check the fence and live authorization (WS3), then call
   `invokeAdapter` with one context. Record one receipt per attempt.
7. Resume from `verifyReceiptChain`; never write over an `unknown` outcome.
8. Verify the public result before moving to `live`.

The wiring stream may edit its own route, queue and storage. It may not add a resource, operation
or provider to this catalogue, reinterpret an old approval, or introduce a second publishing path.
#83 and #165 keep their existing boundaries; shared-route changes need their owners' agreement.

---

## 16. Evidence and residual gaps

- `node --test tests/ws2-provisioning-check.mjs` — 61 tests, no network, no credentials.
- [`tests/fixtures/ws2-provisioning/scenario.mjs`](../../tests/fixtures/ws2-provisioning/scenario.mjs)
  — stable fence, params, evidence and receipt builders.
- [`WS1-BASELINE.md`](WS1-BASELINE.md) — measured owner journeys this contract must not exceed.

Residual gaps owned by other streams: no provider adapter or route is included; WS3 must review
least-privilege increments, consent copy, token lifetime, tenant fencing and revocation; the
wiring stream must prove an end-to-end launch against this contract; no service here is claimed
live. The capability snapshot is only as trustworthy as the server-side evidence collector that
fills it.
