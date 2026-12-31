// WS28 offline CLI tests: explicit opt-in, JSON stdout only, no files written,
// mock/verify commands and caller-secret non-disclosure.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws28 from '../../src/ws28-contact/index.js';
import {
  NOW,
  SUBMITTED_AT,
  WORKER_URL,
  liveConfig,
  syntheticEvidenceBundle,
  validFields
} from './fixtures.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = resolve(ROOT, 'packages/site-spec/src/ws28-contact/cli.js');
const CONFIG = resolve(ROOT, 'packages/site-spec/src/ws28-contact/fixtures/sample-config.json');
const DEMO_CONFIG = resolve(ROOT, 'packages/site-spec/src/ws28-contact/fixtures/sample-demo-config.json');
const FIELDS = resolve(ROOT, 'packages/site-spec/src/ws28-contact/fixtures/sample-fields.json');
const ERRORS = resolve(ROOT, 'packages/site-spec/src/ws28-contact/fixtures/sample-errors.json');

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });
}

test('CLI help and resolve show unconfigured default vs opt-in live and demo states', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /resolve/);
  assert.match(help.stdout, /Without --config/);
  assert.match(help.stdout, /writes no files/i);

  const unconfigured = run(['resolve']);
  assert.equal(unconfigured.status, 0, unconfigured.stderr);
  const unconfiguredJson = JSON.parse(unconfigured.stdout);
  assert.equal(unconfiguredJson.ok, true);
  assert.equal(unconfiguredJson.result.state, 'unconfigured');
  assert.equal(unconfiguredJson.result.canSubmit, false);

  const live = run(['resolve', '--config', CONFIG]);
  assert.equal(live.status, 0, live.stderr);
  const liveJson = JSON.parse(live.stdout);
  assert.equal(liveJson.ok, true);
  assert.equal(liveJson.result.state, 'configured');
  assert.equal(liveJson.result.provider, 'customer-forms');
  assert.equal(liveJson.result.canSubmit, true);
  assert.equal(liveJson.result.protections.antispam.kind, 'turnstile');
  assert.equal(liveJson.result.protections.rate.kind, 'customer-d1-daily-quota');
  assert.equal(liveJson.result.providerCalled, false);

  const demo = run(['resolve', '--config', DEMO_CONFIG]);
  assert.equal(demo.status, 0, demo.stderr);
  const demoJson = JSON.parse(demo.stdout);
  assert.equal(demoJson.result.state, 'demo');
  assert.equal(demoJson.result.canSubmit, false);
});

test('CLI render prints validated accessible pages for every state without writing files', () => {
  const unconfigured = run(['render', '--contact-email', 'hello@willow.example']);
  assert.equal(unconfigured.status, 0, unconfigured.stderr);
  const unconfiguredJson = JSON.parse(unconfigured.stdout);
  assert.equal(unconfiguredJson.result.validation.ok, true);
  assert.equal(unconfiguredJson.result.formPresent, false);
  assert.equal(unconfiguredJson.result.successShown, false);

  const demo = run(['render', '--config', DEMO_CONFIG]);
  assert.equal(demo.status, 0, demo.stderr);
  const demoJson = JSON.parse(demo.stdout);
  assert.equal(demoJson.result.validation.ok, true);
  assert.equal(demoJson.result.formPresent, false);
  assert.match(demoJson.result.html, /Demo only/);

  const idle = run(['render', '--config', CONFIG]);
  assert.equal(idle.status, 0, idle.stderr);
  const idleJson = JSON.parse(idle.stdout);
  assert.equal(idleJson.result.validation.ok, true);
  assert.equal(idleJson.result.formPresent, true);
  assert.match(idleJson.result.html, /action="https:\/\/demo-form\.acct\.workers\.dev\/submit"/);

  const error = run(['render', '--config', CONFIG, '--view', 'error', '--errors', ERRORS]);
  assert.equal(error.status, 0, error.stderr);
  const errorJson = JSON.parse(error.stdout);
  assert.equal(errorJson.result.validation.ok, true);
  assert.equal(errorJson.result.accessible.alertRegion, true);
  assert.match(errorJson.result.html, /role="alert"/);

  const invalidView = run(['render', '--config', DEMO_CONFIG, '--view', 'idle']);
  assert.equal(invalidView.status, 1);
  assert.equal(JSON.parse(invalidView.stdout).code, 'invalid_view');
});

test('CLI mock accepts a valid token then rejects replay and quota from a supplied store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ws28-cli-'));
  try {
    const storePath = join(dir, 'store.json');
    const first = run(['mock', '--config', CONFIG, '--fields', FIELDS, '--token', 'tok_valid_00000001', '--now', String(SUBMITTED_AT)]);
    assert.equal(first.status, 0, first.stderr);
    const firstJson = JSON.parse(first.stdout);
    assert.equal(firstJson.ok, true);
    assert.equal(firstJson.result.status, 'submitted');
    assert.equal(firstJson.result.verified, false);
    assert.equal(firstJson.result.simulated, true);
    assert.equal(firstJson.result.providerCalled, false);
    writeFileSync(storePath, JSON.stringify(firstJson.result.store));

    const replay = run(['mock', '--config', CONFIG, '--fields', FIELDS, '--token', 'tok_valid_00000001', '--store', storePath, '--now', String(SUBMITTED_AT + 1)]);
    assert.equal(replay.status, 1);
    const replayJson = JSON.parse(replay.stdout);
    assert.equal(replayJson.ok, false);
    assert.equal(replayJson.code, 'turnstile_token_reuse');

    const second = run(['mock', '--config', CONFIG, '--fields', FIELDS, '--token', 'tok_valid_00000002', '--store', storePath, '--now', String(SUBMITTED_AT + 2)]);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(JSON.parse(second.stdout).result.store.submissionsToday, 2);

    const missingToken = run(['mock', '--config', CONFIG, '--fields', FIELDS]);
    assert.equal(missingToken.status, 1);
    assert.equal(JSON.parse(missingToken.stdout).code, 'turnstile_token_required');

    const noConfig = run(['mock', '--fields', FIELDS, '--token', 'tok_valid_00000003']);
    assert.equal(noConfig.status, 1);
    assert.equal(JSON.parse(noConfig.stdout).code, 'contact_not_configured');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI verify uses the approved WS7 toolkit verifier and refuses substituted evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ws28-cli-verify-'));
  try {
    const integration = ws28.resolveContactIntegration({ config: liveConfig() });
    const submitted = ws28.simulateContactSubmission({
      integration,
      input: { fields: validFields(), turnstileToken: 'tok_valid_00000001' },
      now: SUBMITTED_AT
    });
    assert.equal(submitted.ok, true);
    const bundle = syntheticEvidenceBundle({ submission: submitted.submission });
    const configPath = join(dir, 'config.json');
    const submissionPath = join(dir, 'submission.json');
    const bundlePath = join(dir, 'bundle.json');
    const tamperedPath = join(dir, 'tampered.json');
    writeFileSync(configPath, JSON.stringify(liveConfig()));
    writeFileSync(submissionPath, JSON.stringify(submitted));
    writeFileSync(bundlePath, JSON.stringify(bundle));
    writeFileSync(tamperedPath, JSON.stringify({
      ...bundle,
      publication: { ...bundle.publication, productionCommitSha: 'c'.repeat(40) }
    }));

    const ok = run(['verify', '--config', configPath, '--submission', submissionPath, '--bundle', bundlePath, '--now', String(NOW)]);
    assert.equal(ok.status, 0, ok.stderr);
    const okJson = JSON.parse(ok.stdout);
    assert.equal(okJson.ok, true);
    assert.equal(okJson.result.status, 'verified');
    assert.equal(okJson.result.verified, true);
    assert.equal(okJson.result.promotion, 'requires_owner_acceptance');
    assert.equal(okJson.result.verifiedBy, 'onboarding/ws7-forms/proof.mjs#verifyFormsLiveEvidence');
    assert.equal(okJson.result.providerCalled, false);

    const tampered = run(['verify', '--config', configPath, '--submission', submissionPath, '--bundle', tamperedPath, '--now', String(NOW)]);
    assert.equal(tampered.status, 1);
    const tamperedJson = JSON.parse(tampered.stdout);
    assert.equal(tamperedJson.ok, false);
    assert.equal(tamperedJson.code, 'publication_mismatch');
    assert.equal(WORKER_URL.includes('esp-willow-site-form'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI interfaces and demo prove approved-interface reuse and mock-only checks', () => {
  const interfaces = run(['interfaces']);
  assert.equal(interfaces.status, 0, interfaces.stderr);
  const interfacesJson = JSON.parse(interfaces.stdout);
  assert.equal(interfacesJson.ok, true);
  assert.equal(interfacesJson.result.workingForm, false);
  assert.equal(interfacesJson.result.contactFormsCapability.state, 'available_opt_in');
  assert.equal(interfacesJson.result.providerCalls, false);

  const demo = run(['demo']);
  assert.equal(demo.status, 0, demo.stderr);
  const demoJson = JSON.parse(demo.stdout);
  assert.equal(demoJson.ok, true);
  assert.equal(Object.values(demoJson.result.checks).every(Boolean), true, JSON.stringify(demoJson.result.checks));
});

test('CLI reports explicit errors and never leaks caller secrets or unknown keys', () => {
  const canary = 'ghp_' + 'a'.repeat(36);
  const dir = mkdtempSync(join(tmpdir(), 'ws28-cli-leak-'));
  try {
    const badConfig = join(dir, 'bad-config.json');
    writeFileSync(badConfig, JSON.stringify({ ...JSON.parse(JSON.stringify(liveConfig())), [canary]: true }));
    const bad = run(['resolve', '--config', badConfig]);
    assert.equal(bad.status, 1);
    assert.equal((bad.stdout + bad.stderr).includes('ghp_'), false);
    assert.equal(JSON.parse(bad.stdout).code, 'unknown_config_field');

    const badFields = join(dir, 'bad-fields.json');
    writeFileSync(badFields, JSON.stringify(validFields({ message: canary })));
    const fieldsResult = run(['mock', '--config', CONFIG, '--fields', badFields, '--token', 'tok_valid_00000001']);
    assert.equal(fieldsResult.status, 1);
    assert.equal((fieldsResult.stdout + fieldsResult.stderr).includes('ghp_'), false);
    assert.equal(JSON.parse(fieldsResult.stdout).code, 'invalid_fields');

    const badErrors = join(dir, 'bad-errors.json');
    writeFileSync(badErrors, JSON.stringify([{ code: 'unknown', message: canary }]));
    const renderResult = run(['render', '--config', CONFIG, '--view', 'error', '--errors', badErrors]);
    assert.equal(renderResult.status, 0, renderResult.stderr);
    assert.equal((renderResult.stdout + renderResult.stderr).includes('ghp_'), false);

    for (const [args, status] of [
      [[], 2],
      [['nope'], 2],
      [['resolve', '--config', join(dir, 'missing.json')], 2],
      [['mock', '--config', CONFIG], 2],
      [['render', '--config', CONFIG, '--view'], 2],
      [['verify', '--config', CONFIG], 2]
    ]) {
      const result = run(args);
      assert.equal(result.status, status, JSON.stringify(args));
      assert.equal(JSON.parse(result.stdout).ok, false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
