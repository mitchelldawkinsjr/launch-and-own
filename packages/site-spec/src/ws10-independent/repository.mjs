// WS10 Node-only repository snapshot adapter (M2 hub #313, work thread #336).
//
// Reads the reviewed repository surfaces and computes SHA-256 hashes for the
// vendored site-editor libraries and committed screenshots. It performs no
// writes, no network requests and no provider calls. All review decisions stay
// in the pure modules imported by ./index.mjs.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS10_FORBIDDEN_PATHS,
  WS10_PROOF_SPECS,
  WS10_REQUIRED_PATHS,
  WS10_SECURITY_POLICY
} from './contract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(HERE, '../../../..');

function posixPath(path) {
  return path.split(sep).join('/');
}

function readText(root, relativePath) {
  const absolute = join(root, relativePath);
  try {
    return readFileSync(absolute, 'utf8');
  } catch {
    return '';
  }
}

function readJson(root, relativePath) {
  const text = readText(root, relativePath);
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function sha256File(absolutePath) {
  return sha256Buffer(readFileSync(absolutePath));
}

function walkFiles(root, relativeDirectory, { match = () => true } = {}) {
  const start = join(root, relativeDirectory);
  if (!existsSync(start)) return [];
  const results = [];
  const visit = absolute => {
    let stats;
    try {
      stats = statSync(absolute);
    } catch {
      return;
    }
    if (stats.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        if (name === 'node_modules' || name === '.git') continue;
        visit(join(absolute, name));
      }
      return;
    }
    if (!stats.isFile()) return;
    const relativePath = posixPath(relative(root, absolute));
    if (match(relativePath)) results.push(relativePath);
  };
  visit(start);
  return results.sort();
}

function parseWrangler(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Strip // line and /* block */ comments outside strings for JSONC.
    let output = '';
    let inString = false;
    let escaped = false;
    let index = 0;
    while (index < text.length) {
      const char = text[index];
      const next = text[index + 1];
      if (inString) {
        output += char;
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        index += 1;
        continue;
      }
      if (char === '"') {
        inString = true;
        output += char;
        index += 1;
        continue;
      }
      if (char === '/' && next === '/') {
        while (index < text.length && text[index] !== '\n') index += 1;
        continue;
      }
      if (char === '/' && next === '*') {
        index += 2;
        while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
        index += 2;
        continue;
      }
      output += char;
      index += 1;
    }
    try {
      return JSON.parse(output);
    } catch {
      return null;
    }
  }
}

export function requireCleanCommit(root, expected = null) {
  const git = args => execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim();
  const head = git(['rev-parse', 'HEAD']);
  if (!/^[a-f0-9]{40}$/.test(head) || (expected !== null && expected !== head)) {
    throw new Error('Requested commit must match Git HEAD');
  }
  if (git(['status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none'])) {
    throw new Error('WS10 proof and checks require a clean checkout');
  }
  return head;
}

function offlineCommit(root) {
  try {
    return requireCleanCommit(root);
  } catch {
    return null;
  }
}

function collectVendored(root) {
  const base = 'vendor/launch-and-own-site-editor';
  const license = readText(root, base + '/LICENSE');
  const pinnedSha = readText(root, base + '/PINNED_SHA').trim();
  const libs = readJson(root, base + '/lib/LIBS.json');
  const libDir = join(root, base + '/lib');
  const fileHashes = {};
  const contents = {};
  if (existsSync(libDir)) {
    for (const name of readdirSync(libDir).sort()) {
      const absolute = join(libDir, name);
      if (!statSync(absolute).isFile() || name === 'LIBS.json') continue;
      const buffer = readFileSync(absolute);
      fileHashes[name] = sha256Buffer(buffer);
      if (name === 'lucide.min.js' || name === 'chunk-76A42BLM.js' || name === 'isomorphic-git.js') {
        contents[name] = buffer.toString('utf8');
      }
    }
  }
  const lucide = contents['lucide.min.js'] ?? '';
  const chunk = contents['chunk-76A42BLM.js'] ?? '';
  const isomorphic = contents['isomorphic-git.js'] ?? '';
  const sourceText = readText(root, 'onboarding/site-editor-assets-source.mjs');
  const sourcePinMatch = /SITE_EDITOR_PINNED_SHA\s*=\s*"([a-f0-9]{40})"/.exec(sourceText);
  return {
    license,
    pinnedSha,
    libs,
    fileHashes,
    notices: {
      lucideIsc: lucide.includes('@license lucide') && lucide.includes('ISC'),
      bundledSafeBufferMit: isomorphic.includes('safe-buffer. MIT License'),
      bundledBsd3Notice: chunk.includes('BSD-3-Clause License')
    },
    siteEditorSourcePinnedSha: sourcePinMatch ? sourcePinMatch[1] : null
  };
}

function collectBrowserEvidence(root) {
  const evidenceDir = join(root, 'packages/site-spec/test/ws9-compose/evidence');
  const evidence = readJson(root, 'packages/site-spec/test/ws9-compose/evidence/browser-evidence.json');
  const screenshots = {};
  if (evidence && Array.isArray(evidence.results)) {
    for (const result of evidence.results) {
      if (typeof result?.screenshot !== 'string' || !/^screenshots\/[a-z0-9-]+\/[a-z0-9-]+\.png$/.test(result.screenshot)) continue;
      const absolute = resolve(evidenceDir, result.screenshot);
      if (!absolute.startsWith(evidenceDir + sep) || !existsSync(absolute) || !statSync(absolute).isFile()) continue;
      const buffer = readFileSync(absolute);
      screenshots[result.screenshot] = { sha256: sha256Buffer(buffer), bytes: buffer.byteLength };
    }
  }
  return { evidence, screenshots };
}

export function collectRepositorySnapshot({ root = REPOSITORY_ROOT, commit = null } = {}) {
  const head = commit === null ? offlineCommit(root) : requireCleanCommit(root, commit);
  const present = {};
  for (const path of [
    ...WS10_REQUIRED_PATHS,
    ...WS10_FORBIDDEN_PATHS,
    '.cursor/skills/design-taste-frontend.md'
  ]) {
    present[path] = existsSync(join(root, path));
  }

  const packageManifests = {};
  for (const manifestPath of walkFiles(root, 'packages', {
    match: relativePath => relativePath.endsWith('/package.json') || relativePath === 'packages/package.json'
  })) {
    packageManifests[manifestPath] = readJson(root, manifestPath);
  }

  const sourceFiles = {};
  for (const path of [
    ...walkFiles(root, 'packages/site-spec/src', { match: pathName => pathName.endsWith('.mjs') }),
    ...walkFiles(root, 'packages/site-spec/design-system', { match: pathName => pathName.endsWith('.mjs') }),
    'packages/site-spec/index.mjs',
    'packages/site-spec/config.mjs'
  ]) {
    sourceFiles[path] = readText(root, path);
  }

  const contractSourceFiles = {};
  for (const directory of ['src/ws1-read', 'src/ws2-define', 'src/ws3-define']) {
    for (const path of walkFiles(root, directory, { match: pathName => pathName.endsWith('.mjs') })) {
      contractSourceFiles[path] = readText(root, path);
    }
  }

  const productionFiles = {};
  for (const path of WS10_SECURITY_POLICY.productionFiles) {
    productionFiles[path] = readText(root, path);
  }

  const documents = {};
  for (const path of [
    'AGENTS.md',
    'README.md',
    'docs/README.md',
    'docs/M0_DEFINE_WIRING.md',
    'docs/contracts/WS1-READ.md',
    'docs/contracts/WS2-DEFINE.md',
    'docs/contracts/WS3-DEFINE.md',
    'docs/contracts/WS4-DESIGN-SYSTEM.md'
  ]) {
    documents[path] = readText(root, path);
  }

  const migrationsDirectory = join(root, 'onboarding/migrations');
  const migrations = existsSync(migrationsDirectory)
    ? readdirSync(migrationsDirectory).filter(name => statSync(join(migrationsDirectory, name)).isFile()).sort()
    : [];

  const vendor = collectVendored(root);
  const browser = collectBrowserEvidence(root);

  const proofFixtures = {};
  for (const definition of WS10_PROOF_SPECS) {
    proofFixtures[definition.id] = readJson(root, definition.fixture);
  }
  proofFixtures.moduleExamples = readJson(root, 'packages/site-spec/src/ws9-compose/fixtures/module-examples.json');

  return {
    root,
    commit: head && requireCleanCommit(root, head),
    present,
    packageJson: readJson(root, 'package.json'),
    packageLock: readJson(root, 'package-lock.json'),
    packageManifests,
    skillsLock: readJson(root, 'skills-lock.json'),
    exportManifest: readJson(root, 'EXPORT-MANIFEST.json'),
    workflow: readText(root, '.github/workflows/test.yml'),
    wrangler: parseWrangler(readText(root, 'onboarding/wrangler.jsonc')),
    releaseMatrix: readJson(root, 'distribution/release-matrix.json'),
    migrations,
    documents,
    sourceFiles,
    contractSourceFiles,
    productionFiles,
    vendor,
    browserEvidence: browser.evidence,
    screenshots: browser.screenshots,
    proofFixtures
  };
}

export function proofInputsFromSnapshot(snapshot) {
  return {
    nonprofit: snapshot?.proofFixtures?.nonprofit,
    homeServices: snapshot?.proofFixtures?.['home-services'],
    moduleExamples: snapshot?.proofFixtures?.moduleExamples
  };
}
