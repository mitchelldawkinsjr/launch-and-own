// WS14 — customer-owned runtime independence.
//
// The ownership promise is not only "the shared path makes no network call". It
// is also "a customer's deployed Worker keeps working without Launch & Own's
// hosted Worker, origin, credentials or onboarding provisioning modules". These
// tests fail the probe suite if a shipped customer runtime grows a central
// dependency. The inspection covers the *transitive import closure* of every
// shipped runtime entry point, so a dependency hidden one hop past an entry
// point is caught too.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BUNDLED_ONBOARDING_LIBRARIES,
  CHATBOT_CUSTOMER_ORIGIN,
  CUSTOMER_RUNTIME_ENTRIES,
  centralHosts,
  customerRuntimeClosure,
  customerRuntimeSources,
  inspectCustomerRuntime,
  runtimeImportSpecifiers,
  stripJsComments
} from './support.mjs';
import { checkValue, countValue, runProbe } from './assert-probes.mjs';

test('the central hosts are read from the shipped onboarding config', () => {
  const central = centralHosts();
  assert.equal(central.hosts.length, 2);
  assert.ok(central.roots.length >= 1);
  for (const root of central.roots) assert.match(root, /^[a-z0-9.-]+$/);
});

test('the closure walk covers every shipped runtime entry point transitively', () => {
  const sources = customerRuntimeSources();
  const paths = sources.map(source => source.path);
  for (const entry of CUSTOMER_RUNTIME_ENTRIES) {
    assert.ok(paths.includes(entry), entry);
  }
  // One hop past the entry points: the assistant Worker's edit flow, its
  // shared bundled onboarding libraries, the chatbot's store and the shipped
  // form Worker module must all be in the inspected set.
  for (const deep of [
    'assistant/edit-flow.mjs',
    'assistant/chatbot/store.mjs',
    'imported/intelligence.mjs',
    'onboarding/ui.mjs',
    'onboarding/website-zip.mjs'
  ]) {
    assert.ok(paths.includes(deep), deep + ' is not in the customer runtime closure');
  }
  // Every file the walk returned is reachable: its own imports resolve too.
  assert.ok(paths.length >= 30, 'the closure is suspiciously small: ' + paths.length);
});

test('every shipped customer runtime is free of a central dependency', () => {
  const report = inspectCustomerRuntime({ sources: customerRuntimeSources() });
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.ok(report.files.some(path => path.includes('customer-form-worker-source')));
  // The assistant closure names exactly the shared bundled onboarding
  // libraries — bundled code shipped into the customer's own deployment — and
  // nothing else from onboarding or M1-M3.
  assert.deepEqual(report.bundledLibraries, [...BUNDLED_ONBOARDING_LIBRARIES].sort());
});

test('a relative import a shipped runtime cannot resolve is a hard error', () => {
  assert.throws(() => customerRuntimeClosure({
    read: path => {
      if (path === 'assistant/chatbot/worker.mjs') {
        return 'import { x } from "./not-shipped.mjs";\n';
      }
      if (path === 'assistant/chatbot/not-shipped.mjs') {
        throw new Error('ENOENT: no such file ' + path);
      }
      return 'export const ok = true;\n';
    }
  }), error => error.code === 'runtime_import_unresolved');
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

test('the specifier parser reads multi-line imports and re-exports', () => {
  const text =
    'import {\n  a,\n  b as c\n} from "./one.mjs";\n' +
    'import * as ns from "./two.mjs";\n' +
    'export { d } from "./three.mjs";\n' +
    'export * from "./four.mjs";\n' +
    'const dynamic = await import("./five.mjs");\n' +
    'export const x = 1;\n';
  assert.deepEqual(runtimeImportSpecifiers(text).sort(), [
    './five.mjs', './four.mjs', './one.mjs', './three.mjs', './two.mjs'
  ]);
});

test('multi-line and re-export onboarding imports are caught, allowlisted libraries are not', () => {
  const central = centralHosts();
  const report = inspectCustomerRuntime({
    roots: central.roots,
    sources: [
      { path: 'assistant/chatbot/worker.mjs',
        text: 'import {\n  createLifecycleManager\n} from "../../onboarding/ws5-lifecycle/index.mjs";\n' },
      { path: 'assistant/chatbot/store.mjs',
        text: 'export { describeFormsMutation } from "../../onboarding/ws7-forms/mutations.mjs";\n' },
      { path: 'assistant/edit-flow.mjs',
        text: 'import { escape } from "../onboarding/ui.mjs";\n' }
    ]
  });
  assert.equal(report.ok, false);
  const byPath = path => report.problems
    .filter(problem => problem.path === path).map(problem => problem.code);
  assert.ok(byPath('assistant/chatbot/worker.mjs').includes('onboarding_import'));
  assert.ok(byPath('assistant/chatbot/store.mjs').includes('onboarding_import'));
  // ui.mjs is a named shared bundled library: importing it is allowed.
  assert.deepEqual(byPath('assistant/edit-flow.mjs'), []);
  assert.deepEqual(report.bundledLibraries, ['onboarding/ui.mjs']);
});

test('comment stripping keeps regex literals and strings, drops comment mentions', () => {
  const central = centralHosts();
  // The exact shipped shape: a regex literal with embedded quotes, then a
  // comment that mentions a central host, then a real string.
  const text =
    'const LINK=/<a\\b([^>]*\\bhref="https:\\/\\/(?:[a-z0-9-]+\\.)*(?:github\\.com)(?:[\\/?#][^"]*)?"[^>]*)>([\\s\\S]*?)<\\/a>/gi;\n' +
    '// a comment mentions https://' + central.hosts[0] + ' and cannot call it\n' +
    "const s = 'https://" + central.hosts[0] + "';\n";
  const stripped = stripJsComments(text);
  assert.ok(stripped.includes('const LINK='), 'the regex literal survives');
  assert.ok(stripped.includes("const s = 'https://" + central.hosts[0] + "'"),
    'the real string survives');
  // Exactly one mention survives: the string, not the comment.
  const mentions = stripped.toLowerCase().split(central.roots[0]).length - 1;
  assert.equal(mentions, 1);
  // Division after an identifier must not be read as a regex, or everything
  // after it would desynchronise.
  const divided = stripJsComments('const x = a / b / c;\n// a comment\n');
  assert.ok(divided.includes('a / b / c'), 'division is preserved');
  assert.ok(!divided.includes('a comment'), 'the comment after division is stripped');
  const report = inspectCustomerRuntime({
    roots: central.roots,
    sources: [{ path: 'assistant/worker.mjs', text }]
  });
  assert.equal(report.ok, false, 'a central host in a string is still a dependency');
  assert.equal(report.problems.filter(problem => problem.code === 'central_origin').length, 1);
  const commentOnly = inspectCustomerRuntime({
    roots: central.roots,
    sources: [
      { path: 'assistant/worker.mjs',
        text: '// a comment mentions https://' + central.hosts[0] + ' and cannot call it\n' }
    ]
  });
  assert.equal(commentOnly.ok, true, 'a comment mention alone is not a dependency');
  assert.deepEqual(commentOnly.problems, []);
});

test('the customer runtime probe passes over the shipped closures', async () => {
  const result = await runProbe('independence.customer-runtimes-no-central-dependency');
  assert.equal(result.status, 'pass');
  assert.equal(checkValue(result, 'central_origin_free'), true);
  assert.equal(checkValue(result, 'bundled_onboarding_libraries_only'), true);
  assert.equal(checkValue(result, 'chatbot_isolation'), true);
  assert.equal(checkValue(result, 'negative_control_detects_dependency'), true);
  assert.equal(checkValue(result, 'comment_mention_is_not_dependency'), true);
  assert.equal(checkValue(result, 'multiline_and_reexport_imports_caught'), true);
  assert.equal(countValue(result, 'runtime.entries'), 3);
  assert.ok(countValue(result, 'runtime.files') >= 30);
  assert.equal(countValue(result, 'bundled_onboarding_libraries'), BUNDLED_ONBOARDING_LIBRARIES.length);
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
  assert.equal(checkValue(result, 'chatbot.global_fetch_trapped'), true);
  assert.equal(countValue(result, 'chatbot.transcripts'), 1);
  assert.equal(countValue(result, 'chatbot.model_calls'), 1);
  assert.equal(countValue(result, 'chatbot.search_calls'), 1);
  assert.equal(countValue(result, 'central.fetches'), 0);
});
