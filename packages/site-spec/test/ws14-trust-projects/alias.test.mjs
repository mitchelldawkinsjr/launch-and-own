// WS11 plan-path alias check (hub #313, work thread #362).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as alias from '../../src/ws14-trust-projects/index.mjs';
import * as canonical from '../../src/ws14-trust/index.mjs';

test('the WS11 plan path alias ws14-trust-projects re-exports ws14-trust without a duplicate implementation', () => {
  assert.deepEqual(Object.keys(alias).sort(), Object.keys(canonical).sort());
  assert.strictEqual(alias.WS14_VARIANT_IDS, canonical.WS14_VARIANT_IDS);
});
