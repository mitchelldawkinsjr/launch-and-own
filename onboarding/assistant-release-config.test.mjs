import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assistantScopes, assistantScopesGranted } from './assistant-setup.mjs';
import { ASSISTANT_APP_WORKER_SOURCE } from './assistant-app-bundle-source.mjs';

test('M3 release pins match the generated bundle and explicit authorized pilot rollout', () => {
  const { vars } = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8'));
  assert.match(vars.ASSISTANT_UPSTREAM_SHA, /^[a-f0-9]{40}$/);
  assert.equal(vars.ASSISTANT_MANIFEST_RELEASE_SHA, vars.ASSISTANT_UPSTREAM_SHA);
  assert.equal(vars.ASSISTANT_MANIFEST_BUNDLE_SHA256,
    createHash('sha256').update(ASSISTANT_APP_WORKER_SOURCE).digest('hex'));
  assert.ok(ASSISTANT_APP_WORKER_SOURCE.includes('CUSTOMER_MANIFEST_SETUP'));
  assert.equal(vars.OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED, 'true');
  assert.equal(vars.OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED, 'true');
  assert.equal(vars.OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED, 'true');
  assert.equal(vars.CF_ASSISTANT_ACCESS_WRITE_SCOPE, 'access.write');
  assert.equal(vars.CF_ASSISTANT_IDENTITY_READ_SCOPE, 'user-details.read');
  // ADR-006: the four-press setup is open to the owner's two test accounts only.
  assert.ok(ASSISTANT_APP_WORKER_SOURCE.includes('/setup/github/start'));
  assert.equal(vars.OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED, 'false');
  assert.equal(vars.ASSISTANT_GITHUB_SIGNIN_PILOT_IDS, '11688788,374121909');
});

test('Access discovery requests only read permissions and only when enabled', () => {
  const env = { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true', CF_ASSISTANT_SCOPES: 'd1.write workers-scripts.admin ai.write' };
  const base = ['d1.write', 'workers-scripts.admin', 'ai.write'];
  assert.deepEqual(assistantScopes(env), base);
  const enabled = { ...env, OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED: 'true' };
  assert.deepEqual(assistantScopes(enabled), [...base, 'access-org.read', 'access.read']);
  assert.equal(assistantScopesGranted(enabled, base.join(' ')), false);
  assert.equal(assistantScopesGranted(enabled, [...base,'access-org.read','access.read'].join(' ')), true);
  assert.deepEqual(assistantScopes({...enabled, OPTION_ASSISTANT_BOOTSTRAP_ENABLED:'false'}), []);
});
