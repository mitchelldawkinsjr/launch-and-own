// A durable local store for one engine process. SQLite commits every logical
// store operation atomically. A separate SQLite writer lock keeps a second
// process from recovering the first process's active provider attempts.
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { fail } from './errors.mjs';
import { restoreJobStore } from './store.mjs';

const WRITES = new Set([
  'saveJob', 'appendReceipt', 'resolveReceipt', 'consumeApproval', 'recordExecution',
  'startExecution', 'issuePermit', 'completePermitAttempt', 'consumePermitId',
  'beginPermitAttempt'
]);

export function openSqliteJobStore(filename) {
  if (typeof filename !== 'string' || !filename || filename === ':memory:') {
    fail('invalid_store_path', 'A persistent SQLite file path is required');
  }
  const path = resolve(filename);
  const lock = new DatabaseSync(path + '.lock');
  let database;
  try {
    lock.exec('BEGIN IMMEDIATE');
    database = new DatabaseSync(path);
    database.exec(`
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS job_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        snapshot TEXT NOT NULL
      );
    `);
    const select = database.prepare('SELECT snapshot FROM job_state WHERE id = 1');
    const save = database.prepare(`
      INSERT INTO job_state (id, snapshot) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET snapshot = excluded.snapshot
    `);
    const activity = new Map();
    const saved = select.get();
    let state = restoreJobStore(saved ? JSON.parse(saved.snapshot) : undefined, activity);
    let closed = false;

    const methods = Object.fromEntries(Object.entries(state).filter(([, value]) =>
      typeof value === 'function').map(([method]) => [method, (...args) => {
        if (closed) fail('store_closed', 'The job store is closed');
        if (!WRITES.has(method)) return state[method](...args);

        const candidateActivity = new Map(activity);
        const candidate = restoreJobStore(state.snapshot(), candidateActivity);
        const result = candidate[method](...args);
        const snapshot = candidate.snapshot();
        save.run(JSON.stringify(snapshot));
        activity.clear();
        for (const [id, token] of candidateActivity) activity.set(id, token);
        state = restoreJobStore(snapshot, activity);
        return result;
      }]));

    return deepFreeze({
      ...methods,
      v: state.v,
      kind: state.kind,
      implementation: 'sqlite',
      close() {
        if (closed) return;
        if (activity.size) fail('attempt_active', 'Wait for active provider calls to settle before closing');
        database.close();
        lock.close();
        closed = true;
      }
    });
  } catch (error) {
    database?.close();
    lock.close();
    throw error;
  }
}
