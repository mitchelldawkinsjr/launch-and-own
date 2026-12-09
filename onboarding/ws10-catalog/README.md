# WS10 — Catalogue and extension SDK

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237). Part of M3
(extensible catalogue and first new service). This workstream adds the versioned
trusted service registry, compatible-site detection, the dependency/permission/cost
display model and the adapter SDK a new service reuses — it does **not** add a
service, a route, a migration, a provider client or a second onboarding pipeline.

## What is reused

| Module | Reused for |
| --- | --- |
| `src/ws2-provisioning/` | the closed service/resource/operation catalogue, dependency graph, manifest validation and adapter envelope |
| `src/ws3-security/` | the scope catalogue and `missingScopesForGrants`, purpose/consent copy, cost policy and provider limits |
| `onboarding/ws4-orchestration/` | preflight, review, owner-bound approval, permit-guarded dispatch and provider read-back |
| `onboarding/ws5-lifecycle/` | one-click idempotency, execution pin, safe update, export gate, rollback and uninstall |
| `onboarding/ws8-existing/` | the working example of an adapter that adds guards without adding a pipeline |

WS10 sits above those contracts. It never calls a provider, never reads a
credential, never renders the browser shell (WS6 owns that) and never owns a
route.

## Modules

| Module | Guarantee |
| --- | --- |
| `registry.mjs` | One immutable registry built from the WS2 catalogue plus reviewed `defineExtension()` descriptors. Every entry is digest-pinned to the catalogue, operation, scope and cost policy versions; `assertAligned()` re-derives it and refuses drift. A descriptor can only bind an existing WS2 service to a subset of its existing resources. Uploaded, cloned, spread, executable, URL-bearing or credential-bearing descriptors are refused (`uploaded_service_manifest_forbidden`, `untrusted_extension_descriptor`, `extension_executable_forbidden`, `extension_secret_forbidden`). |
| `sites.mjs` | Normalises a verified launch row, a managed-site inventory record or an imported-site summary into one digest-pinned site profile. Derives `staticHosting`, `staticOnly`, `publicIndexHtml` and `commitVerified` only from evidence; every unprovable fact stays `null` (`unknown`). A production SHA that differs from the selected source SHA, a managed record that reports `publicationVerified: false`, or a detected dynamic handler is never treated as static/verified evidence. A tampered profile fails `site_profile_tampered` before any decision. `detectSiteFiles()` reads a source-file listing for the entry page, an existing `public/_redirects` and dynamic handlers. |
| `compatibility.mjs` | One closed state per service/site: `compatible`, `already_present`, `needs_dependency`, `needs_permission`, `needs_plan`, `needs_cost_review`, `needs_manual_step`, `needs_recheck`, `needs_site_detail`, `needs_verification`, `needs_launch`, `external_setup`, `fixture_only`, `incompatible`. Requires a verified, matching commit revision; treats dynamic handlers as incompatible with static-only services; and requires a file listing before allowing a service that must not replace an existing file. Reuses the WS2 dependency graph and requirement declarations and the WS3 grants/cost policy. `compatibleServices()` and `sitesForService()` answer both directions. |
| `display.mjs` | The owner model: transitive dependencies, required/granted/missing scopes with the WS3 consent copy, the WS3 cost policy and published provider limits, outstanding manual steps, the shared lifecycle path and an explicit `not_available` truth. `formatServiceCard()` is deterministic plain text for the developer guide and CLI; there is no HTML, no price estimate and no billing action. |
| `sdk.mjs` | Binds one extension descriptor to the injected WS5 manager. It proves the server-discovered site, manifest target and capability snapshot are in the same tenant, refuses an incompatible site, refuses a manifest outside the descriptor's service/resources, proves the registry is aligned, and delegates every phase (`begin → review → decide → authorize → apply → verify`, plus staged uninstall). It holds no adapter, token or approval. `review()` stops at the owner decision; `authorize()` requires a decision recorded against the exact review digest, so no SDK call turns its own review into a write. There is deliberately no one-call `journey()` or `uninstall()`. |
| `fixture.mjs` | The fixture adapter used to prove the SDK. It binds to `analytics` / `analytics_site`, is registered `fixture_only`, and is never a release. |

## Registry rules

1. **Code, not uploads.** A descriptor comes from `defineExtension()` in a
   reviewed module. `createServiceRegistry()` refuses anything not branded by
   that function in this process; `refuseUploadedManifest()` names the boundary
   for an upload route.
2. **No widening.** A descriptor names one WS2 service and a non-empty subset of
   that service's resources. It cannot add a provider, operation or resource.
   `assertAligned()` fails if the catalogue moves underneath it.
3. **Versioned.** `REGISTRY_VERSION` plus the pinned `SERVICE_CATALOG_VERSION`,
   `OPERATION_VERSION`, `SCOPE_POLICY_VERSION` and `COST_POLICY_VERSION` make up
   the registry digest. A wiring stream that expects another version refuses.
4. **Rules are reviewed per service.** `SERVICE_SITE_RULES` has one entry per
   WS2 service with the exact `SITE_RULE_KEYS` shape. A future WS2 service
   without reviewed rules makes registry construction fail (`site_rules_missing`).
5. **No live claim.** Platform entries and every extension except a fixture stay
   `availability: 'not_available'`. The release matrix still governs release.

### Adding a genuinely new service vs. a new adapter

- A **new adapter** for an already-catalogued service is this SDK: a reviewed
  descriptor plus a manifest builder over the shared lifecycle.
- A **new service** is first a reviewed WS2 catalogue revision (new resource,
  operation, identity, uninstall disposition), then a reviewed
  `SERVICE_SITE_RULES` entry, then a descriptor. This keeps the operation
  registry closed and stops an adapter from inventing a provider call.

## Compatible-site detection

```js
import {
  detectSiteProfile,
  compatibleServices
} from './onboarding/ws10-catalog/index.mjs';

const site = detectSiteProfile(liveSiteRow);      // fenced, digest-pinned
const board = compatibleServices({
  registry,
  site,
  readyServices: ['zip_launch'],                  // WS2 services already present
  grants,                                         // { github: { scopes }, cloudflare: { scopes } }
  capabilitySnapshot,                             // fresh WS2 fenced snapshot
  acknowledgedManualSteps: ['analytics-privacy-acknowledgement'],
  costReviewed: false
});
// board entries carry { state, canAttempt, reasons, checks, missing }
```

Precedence is deliberate: a site rule failure (`incompatible`) beats every other
reason, then missing launch/verification/file evidence, then dependencies,
permissions, plan, cost review, manual steps, stale evidence, and finally
`fixture_only` / `compatible`. A required commit whose discovery state is
unverified, or whose production revision differs from the selected source, is
`needs_verification`; a dynamic source is `incompatible` with a static-only
service; and a forbidden existing file needs a listing that proves it is absent
(`needs_site_detail` otherwise). Omitting `grants` or `capabilitySnapshot`
leaves permissions and
plan **unchecked**; it never assumes a grant.

`detectSiteProfile()` accepts the three discovery shapes already in the
repository (verified launch row, #87 managed inventory record, imported site) and
ignores unrelated database columns. It derives:

| Fact | Source |
| --- | --- |
| `staticHosting` | Pages project + a verified, matching commit pin, or an explicit boolean; a detected dynamic handler forces `false` |
| `staticOnly` | the source-file listing (`functions/` or `_worker.js` makes it `false`) |
| `publicIndexHtml` | an explicit boolean, `homepageHtmlSha256`, or a source-file listing |
| `commitVerified` | the record's own discovery state: a live launch row, or a managed/imported record whose publication was verified; a mismatched production SHA is always `false` |
| `sourceKind` | explicit (`zip`, `managed-existing`, `imported`) or inferred from the record |
| `hostnames` | only hosts recorded as verified |
| `files` | only the caller-supplied source listing |

## Developer guide — add an adapter

1. **Confirm the service exists in WS2.** `getService('<service>')` must return
   the resources, apply/remove operations, identity params and uninstall
   dispositions the adapter will use. If it does not, that is a WS2 catalogue
   review, not an SDK change.
2. **Confirm the site rules exist.** `SERVICE_SITE_RULES['<service>']` must
   describe the static site, repository, commit, hostname and forbidden-file
   requirements. A new service needs a reviewed rule entry first.
3. **Write the descriptor** in code and export it:

   ```js
   import { defineExtension } from './onboarding/ws10-catalog/index.mjs';

   export const VISITOR_INSIGHTS = defineExtension({
     kind: 'launch-and-own-service-extension',
     id: 'extension.visitor-insights',
     service: 'analytics',
     resourceKeys: ['analytics_site'],
     label: 'Visitor insights',
     summary: 'Registers the reviewed analytics site for this exact project.',
     availability: 'planned',
     notes: ['Registers one site; it does not claim traffic was measured.'],
     ownerActions: []
   });
   ```

   `ownerActions` may not remove a WS2 manual step; `defineExtension()` keeps the
   service's full reviewed set.

4. **Build the registry** at wiring time:

   ```js
   const registry = createServiceRegistry({ extensions: [VISITOR_INSIGHTS] });
   registry.assertAligned();
   ```

5. **Write the manifest builder as code.** It receives the trusted site and the
   server-held WS2 fence and returns one `createServiceManifest()` value:

   ```js
   const manifestFor = ({ site, kind }) => createServiceManifest({
     service: 'analytics',
     fence,
     resources: { analytics_site: { hostname: site.hostnames[0] } },
     facts: { providerPlan: 'free', manualStepsAcknowledged: ['analytics-privacy-acknowledgement'] }
   });
   ```

6. **Create the adapter over the shared lifecycle manager** (the WS5 manager the
   activation shell already uses):

   ```js
   const adapter = createExtensionAdapter({
     registry,
     entry: registry.get(VISITOR_INSIGHTS.id),
     manager,                                      // WS5 lifecycle manager
     consentFor,                                   // server-side WS3 consent builder
     manifestFor,
     readSite,                                     // trusted site discovery lookup
     authenticateOwner,                           // validates the owner’s server session
     ownerDecisions,                              // optional private record/get decision log
     now: () => Math.floor(Date.now() / 1000)
   });
   ```

7. **Wire the phases, not a new pipeline.** The browser calls `begin()` to get
   the assessment, manifest, preflight and idempotent job; `review()` after the
   exact approval is built. `review()` stops there. After the owner decides,
   pass the authenticated server session, the explicit `decision` and the
   digest from the displayed `review()` to `recordOwnerDecision()`. Pass the
   recorded decision ID and authenticated session to `authorize()`, then
   use `apply()` and `verify()`. The adapter retains the current server review
   and keeps decision-store writes private. A replacement review invalidates
   the earlier decision. Uninstall starts with `beginUninstall()` and uses the
   same separate owner decision. For a destructive uninstall, the owner may
   explicitly call `exportUninstallData()` before authorizing or acknowledge
   deletion in the reviewed manifest. The shared lifecycle checks the exact
   reviewed job, tenant and verified base before it can export. Authorization
   never invokes an export.

8. **Verify and promote separately.** `npm test` proves the contract. Promotion
   still needs consented live evidence for the exact review and the release
   matrix entry; a green fixture is not live acceptance.

### What the SDK refuses for you

| Refusal | When |
| --- | --- |
| `site_not_compatible` | the registry assessment is not `compatible`/`fixture_only`; no provider call is made |
| `site_manifest_mismatch` / `site_owner_mismatch` / `site_account_mismatch` | the selected site profile is not the tenant, owner or site the manifest names |
| `snapshot_fence_mismatch` | the capability snapshot belongs to another tenant than the manifest |
| `assessment_site_conflict` / `assessment_snapshot_conflict` | assessment checks try to substitute a different site or snapshot |
| `adapter_service_mismatch` | the manifest names another WS2 service |
| `adapter_resource_scope_violation` | the manifest names resources outside the descriptor |
| `extension_manifest_invalid` | the manifest fails WS2 validation (including URLs or secret-shaped values) |
| `owner_decision_required` / `untrusted_owner_decision` | authorization has no decision recorded by this adapter for the exact review |
| `owner_decision_rejected` / `owner_decision_mismatch` / `owner_decision_expired` | the recorded decision is rejected, belongs elsewhere, or expired |
| `activation_live` | a second Add after live; use update or staged uninstall |
| `journey_phase_unavailable` | a phase the shared lifecycle already passed |
| `capability_changed` | the provider evidence moved while the job was open |

## Fixture adapter

`fixture.mjs` is a complete, runnable adapter that adds no service:

- descriptor `fixture.visitor-insights`, bound to `analytics` / `analytics_site`;
- `availability: 'fixture_only'` and every result reports `not_available`;
- `createFixtureAdapter()` takes the shared WS5 manager, the server consent
  builder and the server-held fence;
- the demonstration runs `begin` → `review` → `recordOwnerDecision` →
  `authorize` → `apply` → `verify`, proves one provider write, then stages and
  runs the same phased uninstall for the same resource;
- the automatic owner decision lives in the test harness (`provisionFixture` /
  `uninstallFixture`), never in the SDK.

## Verification

```sh
node --test "tests/ws10-catalog/*.test.mjs"
node tests/ws10-catalog/demo-run.mjs
```

The Node suite covers the registry pin and alignment, every refusal above,
site-profile detection and tamper detection, verified/mismatched commit
evidence, dynamic-handler rejection, forbidden-file evidence, each compatibility
state, the display card's permission/cost/dependency content, the SDK's site and
snapshot binding, review stopping before a decision, owner-decision enforcement,
one-click idempotency, the post-live refusal, and the staged uninstall. The
demonstration prints the registry, the detected site, the board, the cards and
the full lifecycle run.

`npm test` runs this suite directly from `tests/ws10-catalog/*.test.mjs`. Binding
the registry to the hosted Worker stays a separate release decision: this
directory adds no route, Wrangler key or D1 migration, and `onboarding/worker.mjs`
does not import it.

## Truthfulness

- Every platform entry stays `availability: 'not_available'`. The release matrix
  is unchanged by this workstream.
- Compatible-site detection reports `unknown` for any fact the record cannot
  prove; it never infers a live deployment from a project id, a GitHub branch
  head, or a SHA that differs from the recorded production revision.
- The fixture's verified `live` phase is an in-memory rehearsal against mock
  providers. Its owner decision is recorded explicitly by the test harness and
  is not owner-live evidence or independent customer acceptance.
- No uploaded manifest is ever executed, and no descriptor can add a provider
  call. A future service still needs the reviewed WS2 catalogue revision first.
