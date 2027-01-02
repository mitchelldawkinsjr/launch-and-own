# WS26 — Deterministic generation and exact preview from approved modular output

Offline pure-ESM slice for M5 (hub [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313),
work thread [#400](https://github.com/mitchelldawkinsjr/launch-and-own/issues/400)).
It consumes WS25 approved modular site-spec output, runs the existing WS24
review/export consent gate and reuses the existing WS6 static composition
exporter (`composeSite`) to produce deterministic page bytes, routes, inline
assets, a content/build hash manifest and reproducible exact preview bytes.

Owned globs: `packages/site-spec/src/ws26-deterministic/**` and
`packages/site-spec/test/ws26-deterministic/**`. This slice edits no shared entry,
package manifest, Worker, Wrangler config, migration, release matrix, legacy
exporter, preview route or existing manual/ZIP path; `WS26_WIRING_PATCH` in
`contract.js` is proposed for the wiring stream. Source files use `.js` ESM for
the same frozen-WS22 source-count reason as WS23–WS25.

## Behaviour

- **Approved modular input only**: `approvedOutput` must be the exact WS25
  adapter result (`launch-and-own/ws25-brief-to-site-spec` v1, adapter
  `native-site-spec`, scope `ws24/v1:offline-ws6-static-only`, source
  `site-spec`, `importedZipSeparate: true`, default registry digest, canonical
  `spec`/`specJson`/`specDigest` binding, metadata matching the spec). Imported
  ZIP remains separate and is never converted. An explicit `specJson` is also
  accepted only through the same authenticated WS24 review, WS5 validation and
  WS6 composition gates.
- **Existing exporter consumes approved output**: generation calls the existing
  WS24 `review(host, specJson)` gate and re-runs the existing WS6 `composeSite`
  exporter with the same identity-derived runtime `scopeKey` and default
  registry. Every emitted file's path, local path, SHA-256, byte count and
  content must match byte-for-byte between both paths, and the WS24 plan
  manifest must match the exact files. No second renderer or publishing stack
  exists.
- **Routes and assets included**: the build manifest contains the full emitted
  route list (`routes` with page/routeId/filePath/localPath/urlPath/aliases/
  sha256/bytes), the validated WS5 route plan digest, and the asset manifest
  (CSS-only local responsive asset items, shared `site.css` SHA-256
  and byte count, empty file/remote asset lists, digest). Styles live in the
  one scoped `site.css`; no remote or media file asset is introduced.
- **Content/build hash manifest**: `preview-manifest.json` carries
  `specDigest`, `planDigest`, per-file `sha256`/`bytes`, `contentHash`,
  `routeHash`, `assetHash`, `buildHash` and `manifestDigest`. The same manifest
  object and exact pretty-printed bytes are returned in memory and reproducible
  across repeated runs. The manifest explicitly records `previewOnly: true`,
  `approvalRecorded: false`, `publication: false`, `ownerApprovalRequired: true`.
- **Exact preview and no preview/publication mismatch**: the preview object
  exposes the frozen WS24 files/plan/digest plus manifest/route/asset hashes.
  `verifyExactPreview` regenerates and refuses stale revision/plan/digests,
  modified file bytes, wrong manifests/routes/assets, substituted preview
  fields, and a missing or stripped required exact-preview field. `exportApprovedModular` verifies the exact preview first, delegates to
  WS24 `exportApproved`, and checks the freshly regenerated files against the
  exact preview bytes and manifest before invoking the trusted sink.
- **Exact consent boundary preserved**: `review`/generation require an
  authenticated owner session, exact tenant/owner site identity and explicit
  WS23 opt-in configuration. Local preview directory writes are brand-new
  directories only (`wx`, safe relative paths, no overwrite, notice that this
  is not approval/export/publication) and happen only after generation succeeds.
  Approved export still requires the exact WS24 owner decision, scope, approval
  digest and trusted report hash; every refusal invokes no sink. Callback-like
  values in host/output/options are refused without invocation; only the
  explicit export sink is called after every gate passes.
- **Loopback preview only**: `serveLocalPreview` verifies the exact preview,
  snapshots its bytes and serves only those (`127.0.0.1`, fixed route map,
  `no-store`, `nosniff`, CSP, GET/HEAD only). It never reads the preview
  directory, so later file edits cannot change what is served. It adds no
  hosted route or surface.
- **Offline and backwards compatible**: no provider calls, network fetch,
  package dependency, workspace, route, Worker import, binding, migration or
  release-matrix change. The legacy manual one-page/multi-page exporter,
  optional AI draft, ZIP import and publication files stay byte-exact and
  untouched.

## API

Pure core (`index.js`):

- `generateExactPreview({ host, approvedOutput?, specJson? })` → frozen preview
  with `digest`, `plan`, `files`, `manifest`, `manifestDigest`,
  `previewManifestBytes`, `contentHash`, `buildHash`, `routes`, `routePlan`,
  `assets`, `seo`.
- `generateBriefExactPreview(brief, { host, useAi?, env? })` → Promise; adapts
  through WS25 (manual or optional existing AI provider binding) then generates
  the same preview.
- `verifyExactPreview({ host, approvedOutput?, specJson?, preview, manifest? })`
  → frozen `{ ok, errors, formattedErrors, previewDigest, manifestDigest,
  contentHash, buildHash, reproduced }`.
- `exportApprovedModular({ host, approvedOutput?, specJson?, preview, sink })`
  → verifies the exact preview, runs WS24 `exportApproved`, re-checks fresh
  files against the exact preview/manifest, and only then calls `sink(files)`.
- `normalizeApprovedModularOutput`, `buildExactBuildManifest`,
  `computeBuildHash`, `contentDigest`, `fileManifest`, `manifestDigest`,
  `manifestJsonBytes`, `Ws26Error`.

Node-only adapters (`exporter.js`, `cli.js`):

- `writeLocalPreviewDirectory({ host, approvedOutput?, specJson?, outputDirectory })`
  → writes exact files + `preview-manifest.json` into a new directory.
- `verifyLocalPreviewDirectory({ host, approvedOutput?, specJson?, preview?, directory })`
  → checks directory contents byte-for-byte against fresh deterministic output,
  refuses extra/missing/symlinked files and stale previews.
- `serveLocalPreview({ host, approvedOutput?, specJson?, preview, port? })` →
  loopback server for the verified preview bytes; rejects a stale or altered
  preview before listening.
- CLI (`cli.js`) prints JSON only; `preview --out` is the only local write,
  `--serve` binds loopback only and requires `--out`.

## CLI (offline, stdout JSON)

```sh
# In-memory exact preview of the bundled WS25 sample brief (no writes)
node packages/site-spec/src/ws26-deterministic/cli.js preview \
  --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json \
  --host packages/site-spec/src/ws26-deterministic/fixtures/host.json

# Write a brand-new local exact preview directory, then verify its exact bytes
node packages/site-spec/src/ws26-deterministic/cli.js preview \
  --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json \
  --host packages/site-spec/src/ws26-deterministic/fixtures/host.json \
  --out <new-dir>

node packages/site-spec/src/ws26-deterministic/cli.js verify \
  --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json \
  --host packages/site-spec/src/ws26-deterministic/fixtures/host.json \
  --dir <new-dir>

# Reproducibility demo (generates twice, verifies exact match; no writes)
node packages/site-spec/src/ws26-deterministic/cli.js demo

# Consume a WS25 CLI wrapper/result JSON instead of a brief
node packages/site-spec/src/ws26-deterministic/cli.js preview \
  --input <ws25-result.json> --host <host.json>
```

Without explicit opt-in (`host.config.enabled !== true` and no `--enable`) the
adapter refuses with `adapter_disabled`/`disabled`. `--host` supplies the
trusted session/site/config context; the bundled `fixtures/host.json` is a
synthetic local demo identity only. The CLI never calls an AI provider (manual
WS25 adaptation only), never approves an export and never publishes.

## Verification

```sh
node --test packages/site-spec/test/ws26-deterministic/*.test.mjs
node packages/site-spec/src/ws26-deterministic/cli.js demo
npm --prefix packages/site-spec test
npm test
```

Tests prove deterministic bytes/hashes/routes/assets, byte equality with the
existing WS24 review and WS6 exporter, refused untrusted output/callbacks,
stale/tampered preview and manifest detection, exact approval-gate sink
behaviour with zero sink calls on every refusal, local directory write/verify
safety, loopback reuse and CLI behaviour, while existing WS23/WS24/WS25 suites
keep the prior boundaries byte-exact. A green offline suite is not owner
acceptance, deployment or live-service acceptance.
