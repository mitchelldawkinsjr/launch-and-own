// WS14 — runtime independence and harness independence.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  INDEPENDENCE_KIND,
  REQUIRED_CHECK_IDS,
  resolveSpecifier,
  scanIndependence
} from '../../onboarding/ws14-security/index.mjs';
import { scan } from './assert-probes.mjs';

const clean = () => [
  {
    path: 'src/ws2-provisioning/engine.mjs',
    text: 'export const x = 1;\n'
  },
  {
    path: 'onboarding/ws5-lifecycle/lifecycle.mjs',
    text: 'import { x } from "../../src/ws2-provisioning/index.mjs";\nexport const y = x;\n'
  },
  {
    path: 'onboarding/worker.mjs',
    text: 'import { a } from "./launch-jobs.mjs";\nexport default { fetch() {} };\n'
  },
  {
    path: 'onboarding/launch-jobs.mjs',
    text: 'export const a = 1;\n'
  },
  {
    path: 'tests/ws14-security/support.mjs',
    text: 'import { digestOf } from "../../src/ws2-provisioning/index.mjs";\n' +
      'import { createProvisioningEngine } from "../../onboarding/ws4-orchestration/index.mjs";\n'
  }
];

function byId(result, id) {
  return result.checks.find(check => check.id === id);
}

// The negative fixture source is assembled so this test file does not itself
// contain an import statement the scan would (correctly) flag. The scanned text
// is a complete `import ... from "<specifier>"` declaration.
function fixtureImport(specifier) {
  return 'import { createScenario } from "' + specifier + '";\n';
}

const IMPLEMENTER_FIXTURES = Object.freeze([
  '../ws4-orchestration/scenario.mjs',
  '../ws5-lifecycle/scenario.mjs',
  '../ws6-browser/scenario.mjs',
  '../ws7-forms/support.mjs',
  '../ws8-existing/support.mjs',
  '../ws9-assistant/scenario.mjs',
  '../ws11-first/support.mjs',
  '../ws13-friction/support.mjs',
  '../../assistant/chatbot/harness.mjs'
]);

test('a clean source set passes every independence check', () => {
  const result = scanIndependence({ files: clean() });
  assert.equal(result.kind, INDEPENDENCE_KIND);
  assert.equal(result.ok, true, JSON.stringify(result.problems));
  assert.deepEqual(result.checks.map(check => check.id).sort(),
    [...REQUIRED_CHECK_IDS].sort());
});

test('the scan fails closed when no source is supplied', () => {
  const result = scanIndependence({ files: [] });
  assert.equal(result.ok, false);
  assert.ok(byId(result, 'no_network_io').ok === false);
  assert.ok(byId(result, 'worker_has_no_provisioning_import').ok === false);
  assert.ok(byId(result, 'harness_independence').ok === false);
});

test('network I/O in the shared path fails the scan', () => {
  const files = clean();
  files.push({ path: 'onboarding/ws4-orchestration/bad.mjs', text: 'await fetch("x");\n' });
  const result = scanIndependence({ files });
  assert.equal(result.ok, false);
  assert.equal(byId(result, 'no_network_io').ok, false);
});

test('credential environment reads fail the scan', () => {
  const files = clean();
  files.push({ path: 'src/ws3-security/bad.mjs', text: 'const token = process.env.TOKEN;\n' });
  const result = scanIndependence({ files });
  assert.equal(byId(result, 'no_env_credentials').ok, false);
});

test('a worker route in the shared path fails the scan', () => {
  const files = clean();
  files.push({
    path: 'onboarding/ws10-catalog/bad.mjs',
    text: 'addEventListener("fetch", event => event.respondWith(new Response("x")));\n'
  });
  const result = scanIndependence({ files });
  assert.equal(byId(result, 'no_route_binding').ok, false);
});

test('the onboarding Worker must not import a provisioning module', () => {
  const files = clean().map(file => file.path === 'onboarding/worker.mjs'
    ? { path: file.path,
        text: 'import { createLifecycleManager } from "./ws5-lifecycle/index.mjs";\n' }
    : file);
  const result = scanIndependence({ files });
  assert.equal(byId(result, 'worker_has_no_provisioning_import').ok, false);
});

test('the harness must not import an implementer scenario fixture', () => {
  // Two production imports keep the production-entry-point requirement
  // satisfied, so only the resolved fixture import can fail this check.
  const production = 'import { digestOf } from "../../src/ws2-provisioning/index.mjs";\n' +
    'import { createProvisioningEngine } from "../../onboarding/ws4-orchestration/index.mjs";\n';
  const files = clean().map(file => file.path === 'tests/ws14-security/support.mjs'
    ? { path: file.path, text: fixtureImport('../ws6-browser/scenario.mjs') + production }
    : file);
  const result = scanIndependence({ files });
  assert.equal(byId(result, 'harness_independence').ok, false);
  assert.match(byId(result, 'harness_independence').detail,
    /tests\/ws6-browser\/scenario\.mjs/);
});

test('every implementer harness is caught after resolving a relative specifier', () => {
  const production = 'import { digestOf } from "../../src/ws2-provisioning/index.mjs";\n' +
    'import { createProvisioningEngine } from "../../onboarding/ws4-orchestration/index.mjs";\n';
  for (const specifier of IMPLEMENTER_FIXTURES) {
    const files = clean().map(file => file.path === 'tests/ws14-security/support.mjs'
      ? { path: file.path, text: fixtureImport(specifier) + production }
      : file);
    const result = scanIndependence({ files });
    const check = byId(result, 'harness_independence');
    assert.equal(check.ok, false, 'accepted ' + specifier);
    // The check fails on the fixture, not on a missing production import.
    assert.match(check.detail, /implementer fixture import/);
  }
});

test('a relative specifier is resolved against the importing file path', () => {
  assert.equal(resolveSpecifier('tests/ws14-security/support.mjs', '../ws4-orchestration/scenario.mjs'),
    'tests/ws4-orchestration/scenario.mjs');
  assert.equal(resolveSpecifier('tests/ws14-security/support.mjs', '../../src/ws2-provisioning/index.mjs'),
    'src/ws2-provisioning/index.mjs');
  assert.equal(resolveSpecifier('onboarding/worker.mjs', './ws5-lifecycle/index.mjs'),
    'onboarding/ws5-lifecycle/index.mjs');
  assert.equal(resolveSpecifier('onboarding/worker.mjs', 'node:async_hooks'), 'node:async_hooks');
});

test('an implementer fixture reached indirectly through the worker graph is caught', () => {
  const files = clean();
  files.push({
    path: 'onboarding/post-launch-options.mjs',
    text: 'import { createLifecycleManager } from "./ws5-lifecycle/index.mjs";\n'
  });
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { createSiteOptionsRoutes } from "./post-launch-options.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  const result = scanIndependence({ files });
  assert.equal(byId(result, 'worker_has_no_provisioning_import').ok, false);
  assert.match(byId(result, 'worker_has_no_provisioning_import').detail,
    /onboarding\/ws5-lifecycle\/index\.mjs/);
});

test('the known forms review import is allowed and named in the check detail', () => {
  const files = clean();
  files.push({
    path: 'onboarding/option-execution-store.mjs',
    text: 'import { assertFormsReviewUnchanged } from "./ws7-forms/review.mjs";\n'
  });
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { executeOwnedStoredOption } from "./execute-option.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  files.push({
    path: 'onboarding/execute-option.mjs',
    text: 'import { createD1OptionExecutionStore } from "./option-execution-store.mjs";\n'
  });
  files.push({
    path: 'onboarding/ws7-forms/review.mjs',
    text: 'export const assertFormsReviewUnchanged = () => true;\n'
  });
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, true, check.detail);
  assert.match(check.detail, /allowed ws7-forms modules: onboarding\/ws7-forms\/review\.mjs/);
});

test('the walk continues through the allowed module to its ws7-forms children', () => {
  const files = clean();
  files.push(
    { path: 'onboarding/option-execution-store.mjs',
      text: 'import { assertFormsReviewUnchanged } from "./ws7-forms/review.mjs";\n' },
    { path: 'onboarding/execute-option.mjs',
      text: 'import { createD1OptionExecutionStore } from "./option-execution-store.mjs";\n' },
    { path: 'onboarding/ws7-forms/review.mjs',
      text: 'import { describeFormConnection } from "./site-connection.mjs";\n' +
        'import { describeFormsMutation } from "./mutations.mjs";\n' },
    { path: 'onboarding/ws7-forms/site-connection.mjs',
      text: 'import { canAddStandardForm } from "./standard-form.mjs";\n' +
        'import { FormsAdapterError } from "./errors.mjs";\n' },
    { path: 'onboarding/ws7-forms/standard-form.mjs', text: 'export const STANDARD_FORM_FIELDS = [];\n' },
    { path: 'onboarding/ws7-forms/mutations.mjs', text: 'import { FormsAdapterError } from "./errors.mjs";\n' },
    { path: 'onboarding/ws7-forms/errors.mjs', text: 'export class FormsAdapterError extends Error {}\n' }
  );
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { executeOwnedStoredOption } from "./execute-option.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, true, check.detail);
  // Every reachable ws7-forms child is named, not just the review module.
  for (const name of ['errors', 'mutations', 'review', 'site-connection', 'standard-form']) {
    assert.match(check.detail, new RegExp('onboarding/ws7-forms/' + name + '\\.mjs'));
  }
});

test('a sixth ws7-forms module reachable through the allowed module still fails', () => {
  const files = clean();
  files.push(
    { path: 'onboarding/option-execution-store.mjs',
      text: 'import { assertFormsReviewUnchanged } from "./ws7-forms/review.mjs";\n' },
    { path: 'onboarding/execute-option.mjs',
      text: 'import { createD1OptionExecutionStore } from "./option-execution-store.mjs";\n' },
    { path: 'onboarding/ws7-forms/review.mjs',
      text: 'import { createFormsAdapter } from "./adapter.mjs";\n' },
    { path: 'onboarding/ws7-forms/adapter.mjs', text: 'export const createFormsAdapter = () => null;\n' }
  );
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { executeOwnedStoredOption } from "./execute-option.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, false, check.detail);
  assert.match(check.detail, /onboarding\/ws7-forms\/adapter\.mjs/);
});

test('the walk is transitive through directories beyond the old roots', () => {
  // The reproduction from the review: a provisioning module hidden two hops
  // away through pipeline/ is only caught when the intermediate module is
  // supplied and walked.
  const files = clean();
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { mid } from "../pipeline/mid.mjs";\nexport default { fetch() {} };\n'
  };
  files.push({ path: 'pipeline/mid.mjs',
    text: 'import { createLifecycleManager } from "../onboarding/ws5-lifecycle/index.mjs";\n' +
      'export const mid = 1;\n' });
  files.push({ path: 'onboarding/ws5-lifecycle/index.mjs',
    text: 'export const createLifecycleManager = () => null;\n' });
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, false, check.detail);
  assert.match(check.detail, /onboarding\/ws5-lifecycle\/index\.mjs/);
});

test('a relative import that cannot be resolved fails the check', () => {
  const files = clean();
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { executeOwnedStoredOption } from "./execute-option.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  // execute-option.mjs is deliberately not supplied: the graph must not
  // silently stop at a missing file.
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, false, check.detail);
  assert.match(check.detail, /could not be resolved/);
  assert.match(check.detail, /onboarding\/execute-option\.mjs/);
});

for (const modulePath of ['assistant/provisioning/run.mjs', 'assistant/chatbot/index.mjs']) {
  test('the hosted Worker cannot reach ' + modulePath + ' through assistant setup', () => {
    const files = clean().filter(file => file.path !== 'onboarding/worker.mjs');
    files.push(
      { path: 'onboarding/worker.mjs', text: 'import "../assistant/setup/check.mjs";' },
      { path: 'assistant/setup/check.mjs', text: 'import "../' + modulePath.slice('assistant/'.length) + '";' },
      { path: modulePath, text: 'export {};' }
    );
    const check = byId(scanIndependence({ files }), 'worker_has_no_provisioning_import');
    assert.equal(check.ok, false, check.detail);
    assert.ok(check.detail.includes(modulePath), check.detail);
  });
}

test('an allowed module that is not supplied fails closed', () => {
  const files = clean();
  files.push({
    path: 'onboarding/option-execution-store.mjs',
    text: 'import { assertFormsReviewUnchanged } from "./ws7-forms/review.mjs";\n'
  });
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { executeOwnedStoredOption } from "./execute-option.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  files.push({
    path: 'onboarding/execute-option.mjs',
    text: 'import { createD1OptionExecutionStore } from "./option-execution-store.mjs";\n'
  });
  // review.mjs is allowed but not supplied, so the walk cannot continue past
  // it: that is an unresolved boundary, not a pass.
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, false, check.detail);
  assert.match(check.detail, /could not be resolved/);
  assert.match(check.detail, /onboarding\/ws7-forms\/review\.mjs/);
});

test('any other M1-M3 module reachable from the worker still fails', () => {
  const files = clean();
  files.push({
    path: 'onboarding/option-execution-store.mjs',
    text: 'import { assertFormsReviewUnchanged } from "./ws7-forms/review.mjs";\n' +
      'import { createLifecycleManager } from "./ws5-lifecycle/index.mjs";\n'
  });
  const worker = files.findIndex(file => file.path === 'onboarding/worker.mjs');
  files[worker] = {
    path: 'onboarding/worker.mjs',
    text: 'import { executeOwnedStoredOption } from "./execute-option.mjs";\n' +
      'export default { fetch() {} };\n'
  };
  files.push({
    path: 'onboarding/execute-option.mjs',
    text: 'import { createD1OptionExecutionStore } from "./option-execution-store.mjs";\n'
  });
  const result = scanIndependence({ files });
  const check = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(check.ok, false, check.detail);
  assert.match(check.detail, /onboarding\/ws5-lifecycle\/index\.mjs/);
});

test('a provider API endpoint or git client in the shared path is a second stack', () => {
  const files = clean();
  files.push({
    path: 'onboarding/ws4-orchestration/bad.mjs',
    text: 'const endpoint = "https://api.github.com/repos";\n'
  });
  const result = scanIndependence({ files });
  assert.equal(byId(result, 'no_second_publishing_stack').ok, false);
});

test('the real repository passes the independence scan', async () => {
  const result = await scan();
  assert.equal(result.ok, true, JSON.stringify(result.problems));
  const harness = byId(result, 'harness_independence');
  assert.equal(harness.ok, true);
  assert.match(harness.detail, /0 implementer fixtures/);
  const worker = byId(result, 'worker_has_no_provisioning_import');
  assert.equal(worker.ok, true);
});
