# ADR-WS24-001 · Private native static review

Proposed for owner approval on #398 under #313. Scope `ws24/v1:offline-ws6-static-only`.
The owner must approve this exact ADR and scope before the host records
`decision = { adr: 'ADR-WS24-001', scope, status: 'owner-approved' }`.
Disable WS23 opt-in and revoke outstanding approvals to roll back.

## Product/API review requested

Use `index.js` as a server-side offline library. Resolve the authenticated
session and current site from trusted storage on each call. Require the
current owner and tenant, and a revision that changes with every edit.
Keep previews in memory under that identity. Return only to the authenticated
owner. For any future UI, use private no-store responses and an isolated
sandbox without scripts, forms, navigation or same-origin privileges.
Keep session, site, config, decision, report, approval and sink outside
the model/request payload. Recheck ownership and revocation atomically
with writing. Never log input or preview contents.

## Domain review requested

No provider credentials, provider operations, new permissions or hosted
routes. Preserve the existing plan, consent and SHA-pinned publication
checks in pipeline/plan-customer.mjs, onboarding/launch-jobs.mjs and
pipeline/verify-site.mjs. This approval covers only static export.
Manual and imported ZIP flows stay separate. Any future asset, contact,
external URL, source archive or broader renderer scope needs a new review.

## Execution boundary

`review(host, json)` checks WS23 opt-in, bounded JSON and prohibited fields,
then WS5 v2 validation and WS6 composition with the default registry.
Only supported static modules, generated internal links and validated
contact email are permitted. WS3 checks rendered markup and output paths.
No supplied URLs, media, scripts, form endpoints or renderer overrides.
Every spec string is refused before rendering if it contains a recognizable
GitHub or Cloudflare credential (`cfat_`, `cfut_`, `cfk_`, Origin CA `v1.0-`,
Turnstile `0x4AAAAAAA`). Opaque credentials have no recognizable pattern, so
Product must still exclude sensitive content upstream and have the owner
inspect all copy before approval.

The frozen result contains private files, a plan and its SHA-256 digest.
The plan binds scope, tenant, owner, site, revision, canonical spec hash
and each canonical and local path, UTF-8 byte count and SHA-256.
The host must obtain an explicit owner export approval containing
ownerId, action `export`, scope, digest and reportHash (SHA-256 of
canonical JSON of the trusted WS23 verification report). Build that
report from current trusted evidence with both milestone approvals.
Report validation alone cannot establish provenance.

`exportApproved(host, json, preview, write)` regenerates the files,
checks the preview and current approvals, and passes only fresh frozen
files to the trusted sink. The sink must use a fresh isolated destination,
reject links and collisions, and enforce its own archive and size limits.
No disk writes, network calls or publication occur in this library.

Run `node --test packages/site-spec/test/ws24-security/*.test.mjs`.
Synthetic evidence exercises the gate without recording real consent.
WS10's source scan covers .mjs files through WS22. M5 uses the WS23
.js convention and needs separate review by the wiring stream.
For wiring, extend the WS23 import allowlist proposal in
`src/ws10-independent/review.mjs` to include the WS24 entry and
include both M5 slices in the source scan. Keep the existing package
test discovery. No route, migration, configuration or provider binding.
