// WS11 plan-path alias check (hub #313, work thread #362).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as alias from '../../src/ws12-shell-hero/index.mjs';
import * as canonical from '../../src/ws12-shell/index.mjs';

test('the WS11 plan path alias ws12-shell-hero re-exports ws12-shell without a duplicate implementation', () => {
  assert.deepEqual(Object.keys(alias).sort(), Object.keys(canonical).sort());
  assert.strictEqual(alias.WS12_SCHEMA, canonical.WS12_SCHEMA);
});
