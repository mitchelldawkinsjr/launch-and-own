// WS14 — customer-owned runtime independence.
//
// The ownership promise is not only "the shared path makes no network call". It
// is also "a customer's deployed Worker keeps working without Launch & Own's
// hosted Worker, origin, credentials or onboarding modules". These tests fail
// the probe suite if a shipped customer runtime grows a central dependency.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CHATBOT_RUNTIME_MODULES,
  centralHosts,
  customerRuntimeSources,
  inspectCustomerRuntime
} from './support.mjs';
import { checkValue, countValue, runProbe } from './assert-probes.mjs';

test('the central hosts are read from the shipped onboarding config', () => {
  const central = centralHosts();
  assert.equal(central.hosts.length, 2);
  assert.ok(central.roots.length >= 1);
  for (const root of central.roots) assert.match(root, /^[a-z0-9.-]+$/);
});

test('every shipped customer runtime is free of a central dependency', () => {
  const report = inspectCustomerRuntime({ sources: customerRuntimeSources() });
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.ok(report.files.some(path => path.includes('customer-form-worker-source')));
  for (const name of CHATBOT_RUNTIME_MODULES) {
    assert.ok(report.files.includes('assistant/chatbot/' + name), name);
  }
  assert.ok(report.files.includes('assistant/worker.mjs'));
});

test('the inspector fails on a central origin, central binding and onboarding import', () => {
  const central = centralHosts();
  const report = inspectCustomerRuntime({
    roots: central.roots,
    sources: [
      { path: 'assistant/worker.mjs', text: 'const url = "https://' + central.hosts[1] + '";\n' },
      { path: 'assistant/chatbot/worker.mjs', text: 'const origin = env.ONBOARDING_ORIGIN;\n' },
      {
        path: 'assistant/chatbot/store.mjs',
        text: 'import { createLifecycleManager } from "../../onboarding/ws5-lifecycle/index.mjs";\n'
      }
    ]
  });
  assert.equal(report.ok, false);
  const codes = new Set(report.problems.map(problem => problem.code));
  assert.ok(codes.has('central_origin'));
  assert.ok(codes.has('central_binding'));
  assert.ok(codes.has('onboarding_import'));
});

test('the customer runtime probe passes over the shipped sources', async () => {
  const result = await runProbe('independence.customer-runtimes-no-central-dependency');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'central_origin_free'), true);
  assert.equal(checkValue(result, 'onboarding_import_free'), true);
  assert.equal(checkValue(result, 'chatbot_isolation'), true);
  assert.equal(checkValue(result, 'negative_control_detects_dependency'), true);
  assert.ok(countValue(result, 'runtime.files') >= 9);
});

test('the form Worker works on customer bindings with no central host call', async () => {
  const result = await runProbe('independence.customer-forms-worker-customer-only');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'forms.health_ok'), true);
  assert.equal(checkValue(result, 'forms.submission_accepted'), true);
  assert.equal(checkValue(result, 'forms.replay_refused'), true);
  assert.equal(checkValue(result, 'forms.customer_database_bound'), true);
  assert.equal(countValue(result, 'forms.stored_submissions'), 1);
  assert.equal(countValue(result, 'central.fetches'), 0);
});

test('the chatbot Worker answers on customer bindings with no central host call', async () => {
  const result = await runProbe('independence.customer-chatbot-worker-customer-only');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'chatbot.answered'), true);
  assert.equal(checkValue(result, 'chatbot.grounded'), true);
  assert.equal(checkValue(result, 'chatbot.customer_database_bound'), true);
  assert.equal(countValue(result, 'chatbot.transcripts'), 1);
  assert.equal(countValue(result, 'central.fetches'), 0);
});
