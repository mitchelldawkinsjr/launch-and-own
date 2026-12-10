// WS14 — repository source reader for the independence scan.
//
// The QA library is pure; the harness files that touch the filesystem (this
// reader and the customer-runtime reader in support.mjs) read source only,
// never runtime state.

import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'vendor', '.wrangler', 'dist', 'coverage', '.seos']);
// Every directory the onboarding Worker's import graph can reach, so the
// worker walk resolves every relative import instead of stopping at a root
// boundary (the check itself fails on anything unresolved).
const DIRS = Object.freeze([
  'src',
  'onboarding',
  'pipeline',
  'imported',
  'assistant',
  'site',
  'integration',
  join('tests', 'ws14-security')
]);
// Large enough for the generated asset sources the onboarding Worker really
// imports (site-editor-assets-source.mjs is ~2.3MB): a cap below the largest
// real file would silently hide a Worker-reachable module from the walk.
const MAX_BYTES = 4 * 1024 * 1024;

export function repoRoot() {
  return ROOT;
}

export async function repoFiles() {
  const files = [];
  async function walk(directory) {
    let entries;
    try {
      entries = await readdir(join(ROOT, directory), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (SKIP.has(entry.name)) continue;
      const relative = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(relative);
        continue;
      }
      if (!/\.(?:mjs|js|jsonc|json)$/.test(entry.name)) continue;
      const info = await stat(join(ROOT, relative));
      if (info.size > MAX_BYTES) continue;
      files.push({
        path: relative.split('\\').join('/'),
        text: await readFile(join(ROOT, relative), 'utf8')
      });
    }
  }
  for (const directory of DIRS) await walk(directory);
  return files;
}
