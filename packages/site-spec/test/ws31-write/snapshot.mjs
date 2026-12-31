// WS31 refuses dirty checkouts, so live tests run from a committed throwaway copy
// of this working tree (including uncommitted edits).

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

const git = (cwd, ...args) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe']
});

export function cleanSnapshot() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ws31-snapshot-')));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  git(SOURCE, 'clone', '--quiet', SOURCE, dir);
  git(dir, 'checkout', '--quiet', '--detach', git(SOURCE, 'rev-parse', 'HEAD').trim());
  const changed = git(SOURCE, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all')
    .split('\0').filter(Boolean).map(line => line.slice(3));
  for (const path of changed) {
    if (existsSync(join(SOURCE, path))) cpSync(join(SOURCE, path), join(dir, path), { recursive: true });
    else rmSync(join(dir, path), { recursive: true, force: true });
  }
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=ws31-test', '-c', 'user.email=ws31@test.invalid', '-c', 'commit.gpgsign=false',
    'commit', '--quiet', '--no-verify', '--allow-empty', '-m', 'ws31 test snapshot');
  return dir;
}
