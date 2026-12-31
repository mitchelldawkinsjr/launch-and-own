// WS27 Node-only repository adapter: reads the exact reviewed engine module
// allowlist from the checkout and verifies the static archive through the
// existing static ZIP contract. It performs no publication or network call.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS27_ENGINE_SOURCE_PATHS,
  WS27_ERROR_CODES as EC
} from './contract.js';
import { Ws27Error } from './errors.js';
import { createStandaloneExport, toPublicationFiles } from './standalone.js';
import { freezeDeep } from '../ws23-verify/shared.js';
import {
  extractWebsiteZip,
  isSitePath
} from '../../../../onboarding/website-zip.mjs';

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export function collectEngineSourceFiles({ root = REPOSITORY_ROOT } = {}) {
  return WS27_ENGINE_SOURCE_PATHS.map(path => ({
    path,
    content: readFileSync(join(root, path), 'utf8')
  }));
}

export function createStandaloneExportFromRepository(options = {}) {
  return createStandaloneExport({
    ...options,
    engineSources: options.engineSources ?? collectEngineSourceFiles()
  });
}

export async function verifyStaticArchiveThroughExistingZipContract(bundle) {
  if (!bundle || !bundle.staticBuild || !(bundle.staticBuild.archive?.bytes instanceof Uint8Array)) {
    throw new Ws27Error(EC.invalidOptions, 'A standalone bundle with a static ZIP archive is required');
  }
  const extracted = await extractWebsiteZip(bundle.staticBuild.archive.bytes);
  const expected = new Map(bundle.staticBuild.files.map(file => [file.path, {
    path: file.path,
    bytes: new TextEncoder().encode(file.content)
  }]));
  const same = extracted.length === expected.size && extracted.every(file => {
    const match = expected.get(file.path);
    if (!match || file.bytes.byteLength !== match.bytes.byteLength) return false;
    for (let offset = 0; offset < match.bytes.byteLength; offset += 1) {
      if (file.bytes[offset] !== match.bytes[offset]) return false;
    }
    return true;
  });
  const publicationInputs = toPublicationFiles(bundle);
  const publicationPathsValid = publicationInputs.every(file => {
    if (!file.path.startsWith('public/')) return false;
    const relative = file.path.slice('public/'.length);
    return isSitePath(relative) && typeof file.content === 'string';
  });
  return freezeDeep({
    ok: same && publicationPathsValid,
    extractedFiles: extracted.map(file => ({ path: file.path, bytes: file.bytes.byteLength })),
    matchesStaticBuild: same,
    matchesExistingZipContract: true,
    publicationPathsValid,
    staticZipContract: 'onboarding/website-zip.mjs extractWebsiteZip',
    publicationContract: 'pipeline/publish-site-files.mjs public/<path> content entries',
    noNewPublicationCode: true
  });
}
