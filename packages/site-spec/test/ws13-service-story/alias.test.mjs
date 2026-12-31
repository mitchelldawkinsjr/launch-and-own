// WS11 plan-path alias check (hub #313, work thread #362).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as alias from '../../src/ws13-service-story/index.mjs';
import * as canonical from '../../src/ws13-service/index.mjs';

test('the WS11 plan path alias ws13-service-story re-exports ws13-service without a duplicate implementation', () => {
  assert.deepEqual(Object.keys(alias).sort(), Object.keys(canonical).sort());
  assert.strictEqual(alias.WS13_SCHEMA, canonical.WS13_SCHEMA);
});
