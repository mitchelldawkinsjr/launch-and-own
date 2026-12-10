// WS14 — repository source reader for the independence scan.
//
// The QA library is pure; this harness file is the only place that touches the
// filesystem, and it reads source only (never runtime state).

import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'vendor', '.wrangler', 'dist', 'coverage', '.seos']);
const DIRS = Object.freeze(['src', 'onboarding', join('tests', 'ws14-security')]);
const MAX_BYTES = 2 * 1024 * 1024;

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
