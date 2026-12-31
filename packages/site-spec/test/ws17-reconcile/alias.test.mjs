// WS11 plan-path alias check (hub #313, work thread #362).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as alias from '../../src/ws17-reconcile/index.mjs';
import * as canonical from '../../src/ws17-registry/index.mjs';

test('the WS11 plan path alias ws17-reconcile re-exports ws17-registry without a duplicate implementation', () => {
  assert.deepEqual(Object.keys(alias).sort(), Object.keys(canonical).sort());
  assert.strictEqual(alias.WS17_SCHEMA, canonical.WS17_SCHEMA);
});
