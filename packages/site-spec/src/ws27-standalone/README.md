# WS27 — Standalone customer-owned source + static build export

Offline pure-ESM slice for M5 (hub [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313),
work thread [#401](https://github.com/mitchelldawkinsjr/launch-and-own/issues/401)).
It consumes the exact approved WS24/WS26 preview, packages a standalone
customer-owned source archive with a pinned zero-dependency lockfile, source,
assets/license notices and reproducible offline commands, and emits a
self-contained deterministic static ZIP compatible with the existing static ZIP
import/staging/publication contracts. It adds no new publishing stack,
publication call, provider call, route, Worker, Wrangler key/binding, migration
or release-matrix change.

Owned globs: `packages/site-spec/src/ws27-standalone/**` and
`packages/site-spec/test/ws27-standalone/**`. Source files use `.js` ESM for the
same frozen-WS22 source-count reason as WS23–WS26; `WS27_WIRING_PATCH` in
`contract.js` is proposed for the wiring stream.

## Behaviour

- **Exact approved input**: `createStandaloneExport({ host, approvedOutput,
  specJson?, preview?, engineSources })` runs the existing WS26
  `generateExactPreview`/WS24 review gate; a supplied preview is verified by
  WS26 `verifyExactPreview` and stale/substituted/tampered previews are refused.
  Unauthenticated, wrong-owner/tenant, disabled-config and missing-provider-scope
  inputs fail with the existing explicit codes before any archive work.
- **Standalone source archive**: deterministic store-only ZIP containing exactly
  the fixed allowlist (`README.md`, `package.json`, `package-lock.json` with
  lockfileVersion 3 and zero dependencies, `site-spec.json`, pinned
  `build-config.json`, `build.mjs`, `assets/README.md`, `assets/manifest.json`,
  `licenses/README.md`, `licenses/NOTICE.md`, `licenses/THIRD_PARTY.md`,
  `licenses/SOURCE_MODULES.md`) plus the 40 unmodified engine modules in the
  reviewed WS6 import closure. Engine paths are an exact allowlist; no extra
  repository, asset or customer file can be bundled.
- **Independent clean build**: extracted source needs only Node >=22.5.0. Its
  `build.mjs` verifies pinned spec/engine hashes, calls the included existing WS6
  `composeSite` exporter, verifies exact file/content hashes and writes a
  brand-new `dist/` directory. Commands: `npm ci --offline --ignore-scripts`,
  `npm run build`, `npm run verify`, `node build.mjs --check`, `node build.mjs
  --out <new-dir>`. The Node exporter's clean-build verifier extracts the source
  ZIP into a fresh temp directory, runs the build with a minimal environment and
  compares built bytes to the static ZIP.
- **Authenticated executable source**: engine modules are pinned by
  `WS27_ENGINE_SOURCE_SHA256`; `build.mjs`, `package.json` and
  `package-lock.json` must equal the local templates. Export and clean build
  refuse other bytes with `engine_source_mismatch` before the sink runs or Node
  is spawned, whatever hashes the archive or manifest declares. A reviewed
  engine change must update its pin in `contract.js`.
- **Bounded directory verification**: the manifest (256 KiB) and both ZIPs
  (6 MiB each) must be regular files, are opened without following links and are
  size-checked before reading.
- **Self-contained static artifact**: deterministic store-only ZIP containing
  only exact WS26 preview static files whose local paths are in the output
  allowlist (`html`/`xml`/`txt`; `index.html` required). CSS-only artwork is
  inline as in WS6; zero external/binary/font/script/asset files are allowed.
  The archive round-trips through the existing `extractWebsiteZip`, its
  `toStaticZipImportFiles` output feeds existing `stageZip`, and
  `toPublicationFiles` exposes the existing `public/<path>` + content shape.
- **Allowlist/rejection policy**: refuses path traversal/absolute/backslash/
  encoded/duplicate/hidden paths; output extensions outside the allowlist and
  unexpected files; malicious links (`javascript:`, entity-obfuscated schemes,
  `data:`, `vbscript:`, protocol-relative, external URL schemes, CSS `url()`/
  `@import`/`expression()`), dangerous tags/event handlers/`srcdoc`; recognizable
  secrets (GitHub/Cloudflare/AWS/Origin CA/Turnstile/private keys/Bearer/
  labelled secrets); customer-data paths/content (databases, SQL dumps,
  submission/lead/customer records, `.env`, backups, CSV/log files); oversized
  files/archives (existing static ZIP limits: 6 MiB ZIP, 8 MiB total, 2 MiB per
  file, 128 files) and engine source size limits. Errors never echo raw contents.
- **Consent boundary preserved**: offline export records `approvalRecorded:
  false`, `publication: false`, `ownerApprovalRequired: true` and is not
  approval/deployment. `exportApprovedStandalone` delegates to existing WS26
  `exportApprovedModular`/WS24 approval checks; only exact owner decision,
  approval digest and trusted report hash invoke the explicit sink, and every
  stale/substituted/unapproved refusal leaves the sink uncalled. Callback-like
  values are refused without invocation.
- **Local writer only**: `writeStandaloneExportDirectory` writes
  `site-source.zip`, `site-static.zip` and `standalone-manifest.json` into a
  brand-new directory (`wx` exclusive create, never overwrites).

## API

Pure core (`index.js`):

- `createStandaloneExport(options)` → frozen bundle with `preview`,
  `sourcePackage` (files, engine hashes, lockfile metadata, archive bytes/hash),
  `staticBuild` (files, archive bytes/hash, allowlist extensions), `manifest`
  and hashes; no Node built-ins/network/writes.
- `verifyStandaloneExport(options)` → `{ ok, errors, matches, ... }` regenerates
  and compares bundle preview/files/manifest/archive hashes and actual ZIP bytes.
- `exportApprovedStandalone(options)` → delegates to WS26/WS24 approved export
  and calls only the explicit `sink(bundle)` after every gate passes.
- `toStaticZipImportFiles(bundle)` → `{path, bytes}` entries for existing
  `stageZip`; `toPublicationFiles(bundle)` → `public/<path>` content entries for
  existing publication proposal contracts.
- `validateStandaloneOutputFiles(files, { expectedLocalPaths? })`,
  `validateStandaloneSourceFiles(files)`, `scanStandaloneContent(path, content)`,
  `pathSafetyError(path)`, `writeStoreZip(entries)`, `readStoreZip(bytes)`.

Node-only adapters:

- `repository.js` — `collectEngineSourceFiles()`,
  `createStandaloneExportFromRepository(options)`,
  `verifyStaticArchiveThroughExistingZipContract(bundle)`.
- `exporter.js` — `writeStandaloneExportDirectory(options)`,
  `verifyCleanStandaloneBuild({ sourceZipBytes, staticZipBytes,
  expectedStaticFiles? })`, `verifyCleanBuildFromDirectory(directory)`.
- `cli.js` — `export`, `clean-build`, `demo` (offline JSON stdout).

## CLI (offline, stdout JSON)

```sh
# Self-contained demo: exports fixture source/static, extracts source to a fresh
# temp dir, builds independently with a minimal environment and removes temp.
node packages/site-spec/src/ws27-standalone/cli.js demo

# Export a manual brief to a brand-new local export directory (no publication)
node packages/site-spec/src/ws27-standalone/cli.js export \
  --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json \
  --host packages/site-spec/src/ws27-standalone/fixtures/host.json \
  --out <new-dir>

# Verify clean independent rebuild from that export directory
node packages/site-spec/src/ws27-standalone/cli.js clean-build --dir <new-dir>
```

## Verification

```sh
node --test packages/site-spec/test/ws27-standalone/*.test.mjs
node packages/site-spec/src/ws27-standalone/cli.js demo
npm --prefix packages/site-spec test
npm test
```

Tests prove exact deterministic archives, existing ZIP/staging contract
integration, allowlist/security refusals, approval sink non-invocation on every
refusal, fresh-clean-build byte equality (including offline npm lockfile
commands), tamper detection and CLI output. A green offline suite is not owner
acceptance, deployment or live-service acceptance.
