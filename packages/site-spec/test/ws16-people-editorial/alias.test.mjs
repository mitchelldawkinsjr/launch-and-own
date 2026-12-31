// WS11 plan-path alias check (hub #313, work thread #362).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as alias from '../../src/ws16-people-editorial/index.mjs';
import * as canonical from '../../src/ws16-people/index.mjs';

test('the WS11 plan path alias ws16-people-editorial re-exports ws16-people without a duplicate implementation', () => {
  assert.deepEqual(Object.keys(alias).sort(), Object.keys(canonical).sort());
  assert.strictEqual(alias.WS16_SCHEMA, canonical.WS16_SCHEMA);
});
