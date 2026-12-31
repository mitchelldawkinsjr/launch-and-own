// WS27 deterministic standalone source templates. Pure string builders only:
// the generated archive contains a self-contained Node build script, pinned
// zero-dependency package/lockfile, README, asset manifest and license notices.

import {
  WS27_ASSETS_MANIFEST_SCHEMA,
  WS27_ASSETS_MANIFEST_VERSION,
  WS27_BUILD_CONFIG_SCHEMA,
  WS27_BUILD_CONFIG_VERSION,
  WS27_DEFAULT_OUTPUT_DIR,
  WS27_NOTICE
} from './contract.js';

const PACKAGE_NAME = 'launch-and-own-standalone-site';
const PACKAGE_VERSION = '1.0.0';

export function packageJsonSource() {
  return JSON.stringify({
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
    private: true,
    type: 'module',
    description: 'Standalone customer-owned site source and static build (zero dependencies)',
    engines: { node: '>=22.5.0' },
    scripts: {
      build: 'node ./build.mjs --out ./dist',
      verify: 'node ./build.mjs --check'
    },
    dependencies: {},
    devDependencies: {}
  }, null, 2) + '\n';
}

export function packageLockSource() {
  return JSON.stringify({
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': {
        name: PACKAGE_NAME,
        version: PACKAGE_VERSION,
        engines: { node: '>=22.5.0' },
        dependencies: {},
        devDependencies: {}
      }
    }
  }, null, 2) + '\n';
}

export function buildScriptSource() {
  return `#!/usr/bin/env node
// Standalone offline static build for the approved site-spec.
// No network, no install, no central services: composes the local site-spec
// with the included unmodified renderer modules and verifies exact hashes.

import { createHash } from ${'"node:crypto"'};
import { mkdir, readFile, writeFile } from ${'"node:fs/promises"'};
import { dirname, isAbsolute, join, relative, resolve, sep } from ${'"node:path"'};
import { fileURLToPath } from ${'"node:url"'};
import { DEFAULT_MODULE_REGISTRY } from './packages/site-spec/src/ws5-implement/index.mjs';
import { composeSite } from './packages/site-spec/src/ws6-implement/index.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const USAGE = [
  'Usage:',
  '  node build.mjs --out <new-directory>',
  '  node build.mjs --check',
  '',
  'Builds the static site files into a brand-new directory or verifies exact deterministic hashes without writing.'
].join('\\n');

const sha256 = value => createHash('sha256').update(value).digest('hex');
const byteLength = value => Buffer.byteLength(value, 'utf8');
const canonicalJson = value => {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + canonicalJson(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
};
const fail = (code, detail) => {
  const error = new Error(code + (detail ? ': ' + detail : ''));
  error.code = code;
  throw error;
};

let out = '${WS27_DEFAULT_OUTPUT_DIR}';
let check = false;
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  const token = args[index];
  if (token === '--help' || token === '-h') {
    process.stdout.write(USAGE + '\\n');
    process.exit(0);
  }
  if (token === '--check') {
    check = true;
    continue;
  }
  if (token === '--out') {
    const value = args[index + 1];
    if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) fail('invalid_arguments', '--out requires a path');
    out = value;
    index += 1;
    continue;
  }
  fail('invalid_arguments', 'Unknown argument; see --help');
}

const configText = await readFile(join(ROOT, 'build-config.json'), 'utf8');
const config = JSON.parse(configText);
if (!config || config.schema !== '${WS27_BUILD_CONFIG_SCHEMA}' ||
  config.version !== ${WS27_BUILD_CONFIG_VERSION} ||
  typeof config.specFileSha256 !== 'string' || typeof config.contentHash !== 'string') {
  fail('invalid_build_config', 'build-config.json does not match the standalone build schema');
}
const specText = await readFile(join(ROOT, 'site-spec.json'), 'utf8');
if (sha256(specText) !== config.specFileSha256) {
  fail('spec_mismatch', 'site-spec.json differs from the pinned build config');
}
const spec = JSON.parse(specText);
for (const file of config.engineFiles) {
  const content = await readFile(join(ROOT, file.path), 'utf8');
  if (sha256(content) !== file.sha256 || byteLength(content) !== file.bytes) {
    fail('engine_source_mismatch', file.path);
  }
}

let bundle;
try {
  bundle = composeSite(spec, { registry: DEFAULT_MODULE_REGISTRY, scopeKey: config.scopeKey });
} catch (error) {
  fail('composition_failed', error && error.code ? String(error.code) : 'site composition refused');
}
if (!Array.isArray(bundle.files) || bundle.files.length !== config.staticFiles.length) {
  fail('build_mismatch', 'static file count differs from build config');
}
const manifestFiles = [];
for (let index = 0; index < config.staticFiles.length; index += 1) {
  const expected = config.staticFiles[index];
  const file = bundle.files[index];
  if (!file || file.path !== expected.path || file.localPath !== expected.localPath ||
    typeof file.content !== 'string') {
    fail('build_mismatch', String(expected.localPath || index));
  }
  const local = file.localPath;
  if (typeof local !== 'string' || local.length === 0 || local.startsWith('/') ||
    local.includes('\\\\') || isAbsolute(local) ||
    local.split('/').some(part => part === '' || part === '.' || part === '..')) {
    fail('unsafe_path', local);
  }
  const bytes = Buffer.from(file.content, 'utf8');
  const digest = sha256(bytes);
  if (digest !== expected.sha256 || bytes.length !== expected.bytes ||
    sha256(file.content) !== file.sha256 || byteLength(file.content) !== file.bytes) {
    fail('build_mismatch', local);
  }
  manifestFiles.push({ path: file.path, localPath: file.localPath, sha256: file.sha256, bytes: file.bytes });
}
const contentHash = sha256(canonicalJson(manifestFiles));
if (contentHash !== config.contentHash) fail('build_hash_mismatch', 'contentHash differs from build config');

if (!check) {
  const root = resolve(process.cwd(), out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') fail('output_exists', root);
    if (error && error.code === 'ENOENT') fail('output_parent_missing', root);
    fail('output_write_failed', root);
  }
  for (let index = 0; index < config.staticFiles.length; index += 1) {
    const local = config.staticFiles[index].localPath;
    const destination = join(root, local);
    const rel = relative(root, destination);
    if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) fail('unsafe_path', local);
    await mkdir(dirname(destination), { recursive: true });
    const content = bundle.files[index].content;
    try {
      await writeFile(destination, content, { encoding: 'utf8', flag: 'wx' });
    } catch {
      fail('output_write_failed', local);
    }
  }
}

process.stdout.write(JSON.stringify({
  ok: true,
  command: check ? 'verify' : 'build',
  check,
  outputDirectory: check ? null : resolve(process.cwd(), out),
  specDigest: config.specDigest,
  planDigest: config.planDigest,
  contentHash,
  buildHash: config.buildHash,
  files: manifestFiles,
  fileCount: manifestFiles.length,
  totalBytes: manifestFiles.reduce((sum, file) => sum + file.bytes, 0)
}, null, 2) + '\\n');
`;
}

export function readmeSource({ specDigest, contentHash, buildHash, fileCount, engineCount }) {
  return `# Standalone site source

${WS27_NOTICE}

This archive is a customer-owned, self-contained source copy and static build
export for one approved offline site-spec. It needs no repository checkout,
package install, network access, provider credential or central service to
build. The bundled renderer subset is unmodified from the approved scope.

## Reproducible commands

Node.js >=22.5.0 is required. The package has zero dependencies and a pinned
\`package-lock.json\` (lockfileVersion 3).

\`\`\`sh
# Optional: verify the pinned zero-dependency lockfile without network
npm ci --offline --ignore-scripts

# Build exact static files into ./dist (refuses an existing directory)
npm run build

# Re-render in memory and verify exact bytes/hashes without writing
npm run verify
node build.mjs --check

# Or write to any brand-new directory
node build.mjs --out <new-directory>
\`\`\`

## Pinned build identity

- specDigest: ${specDigest}
- contentHash: ${contentHash}
- buildHash: ${buildHash}
- static files: ${fileCount}
- vendored engine modules: ${engineCount}

## Contents

- \`site-spec.json\` — the approved version 2 site-spec input.
- \`build-config.json\` — pinned spec/engine file hashes, opaque render scope key and exact expected static output manifest.
- \`build.mjs\` — offline Node build script calling the included existing WS6 \`composeSite\` exporter after verifying pinned hashes.
- \`packages/site-spec/\` and \`src/\` — unmodified renderer engine subset copied from Launch & Own.
- \`assets/\` — asset policy; this scope uses inline CSS-only artwork and zero file/remote assets.
- \`licenses/\` — source-module inventory, third-party notice and license status notice.
- \`package.json\` and \`package-lock.json\` — pinned zero-dependency package metadata.
- \`dist/\` — created by \`npm run build\` from the exact source above.

Editing \`site-spec.json\`, engine files or source changes the pinned hashes; the
build refuses mismatched input. Any content change requires the owner to review
and approve a new export. This source archive is not owner approval, publication,
deployment or a hosted service.
`;
}

export function buildConfigSource({
  approvedScope,
  identityDigest,
  specFileSha256,
  specDigest,
  planDigest,
  manifestDigest,
  contentHash,
  buildHash,
  engineFiles,
  staticFiles
}) {
  return JSON.stringify({
    schema: WS27_BUILD_CONFIG_SCHEMA,
    version: WS27_BUILD_CONFIG_VERSION,
    notice: 'Pinned standalone build configuration; any spec or engine change invalidates these hashes.',
    approvedScope,
    adapter: 'native-site-spec',
    source: 'site-spec',
    importedZipSeparate: true,
    renderer: 'existing-ws6-composeSite',
    registryId: 'launch-and-own/default-registry',
    scopeKey: 'site:' + identityDigest,
    specFileSha256,
    specDigest,
    planDigest,
    manifestDigest,
    contentHash,
    buildHash,
    engineFiles,
    staticFiles
  }, null, 2) + '\n';
}

export function assetsManifestSource(previewAssets) {
  const items = Array.isArray(previewAssets?.items) ? previewAssets.items : [];
  const inlineStyles = Array.isArray(previewAssets?.inlineStyles) ? previewAssets.inlineStyles : [];
  return JSON.stringify({
    schema: WS27_ASSETS_MANIFEST_SCHEMA,
    version: WS27_ASSETS_MANIFEST_VERSION,
    notice: 'CSS-only local responsive artwork from the existing WS6 asset pipeline; no binary, third-party or remote assets are bundled.',
    count: items.length,
    items,
    inlineStyles,
    fileAssets: [],
    externalRequests: [],
    sourceAssetDigest: previewAssets?.digest ?? null
  }, null, 2) + '\n';
}

export function assetsReadmeSource() {
  return `# Assets

This approved offline static scope bundles zero external, binary, remote or
third-party assets. All visuals are deterministic inline scoped CSS and
CSS-only responsive media panels generated by the included renderer modules;
the typography stack is system fonts only (no font files are redistributed).

\`manifest.json\` records the generated inline style blocks and confirms empty
file-asset and external-request lists. The static artifact output allowlist is
limited to generated HTML pages and optional txt/xml SEO files; adding any
image, script, font, archive, database or other unauthorised asset is refused.
`;
}

export function licensesReadmeSource() {
  return `# Licenses and provenance

- \`NOTICE.md\` records the source ownership and the upstream source reuse license status.
- \`THIRD_PARTY.md\` records the zero-dependency and zero-third-party-asset posture.
- \`SOURCE_MODULES.md\` lists every vendored renderer module with exact SHA-256 hashes and byte counts.

No license is invented, changed or implied by this export. Site content and the
approved site-spec belong to the site owner; included renderer modules retain
their upstream terms.
`;
}

export function licenseNoticeSource() {
  return `# Source and license notice

This standalone source archive is an offline, customer-owned copy of the source
needed to rebuild one site generated from an approved version 2 site-spec.

The included renderer modules under \`packages/site-spec/\` and \`src/\` are
copied unmodified from the Launch & Own repository. The upstream repository
README records "Source reuse license: not yet selected." No license is invented
or changed by this export; retain this notice and the upstream terms when
redistributing those renderer modules.

The site-spec and generated site content belong to the site owner. This archive
contains no central credentials, provider bindings, customer submissions or
private customer data.
`;
}

export function thirdPartyNoticeSource() {
  return `# Third-party notices

Third-party runtime packages: none (zero dependencies; see package-lock.json).
Third-party fonts: none (system font stack only; no font files are bundled).
Third-party images, icons, video, audio or media: none (all visuals are
deterministic inline scoped CSS generated by the included renderer modules).
External network assets: none.

Every bundled source module is listed with its exact hash in SOURCE_MODULES.md.
`;
}

export function sourceModulesSource(engineFiles) {
  const lines = [
    '# Bundled source modules',
    '',
    'Exact unmodified renderer module subset copied from Launch & Own for the',
    'standalone offline build. Hashes are also pinned in build-config.json.',
    '',
    '| Path | Bytes | SHA-256 |',
    '| --- | ---: | --- |'
  ];
  for (const file of engineFiles) {
    lines.push('| `' + file.path + '` | ' + file.bytes + ' | `' + file.sha256 + '` |');
  }
  lines.push('');
  return lines.join('\n');
}
