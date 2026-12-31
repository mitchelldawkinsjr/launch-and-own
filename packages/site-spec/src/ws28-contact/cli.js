#!/usr/bin/env node
// WS28 offline CLI adapter (Node-only, M5 hub #313, work thread #402).
//
// Commands: resolve, render, mock, verify, interfaces, demo. Reads local JSON
// files and prints JSON to stdout only. Never writes files, creates a form
// Worker, sends messages or calls a provider/network endpoint.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  WS28_CLI_SCHEMA,
  WS28_CLI_VERSION,
  WS28_COPY,
  WS28_DEFAULT_CONFIG,
  WS28_NOTICE,
  createContactMockStore,
  renderContactPage,
  resolveContactIntegration,
  simulateContactSubmission,
  validateContactFields,
  Ws28ContactError
} from './index.js';
import {
  inspectApprovedFormsToolkit,
  previewContactCostPrivacyReview,
  verifyContactSubmissionWithApprovedToolkit
} from './toolkit.js';

const USAGE = [
  'Usage: node packages/site-spec/src/ws28-contact/cli.js <command> [options]',
  '',
  'Commands:',
  '  resolve [--config <config.json>] [--contact-email <email>]',
  '  render [--config <config.json>] [--view <unconfigured|demo|idle|error|submitted|verified>]',
  '         [--contact-email <email>] [--errors <errors.json>] [--submission <result.json>]',
  '         [--heading <text>] [--submit-label <text>]',
  '  mock [--config <config.json>] --fields <fields.json> [--token <token>]',
  '       [--store <store.json>] [--now <unix-seconds>]',
  '  verify --config <config.json> --submission <result.json> --bundle <bundle.json>',
  '         [--now <unix-seconds>]',
  '  interfaces',
  '  demo',
  '',
  'Without --config the contact integration resolves as unconfigured. No command',
  'writes files, creates a Worker, sends messages or calls a provider.',
  'The CLI prints JSON to stdout and writes no files.'
].join('\n');

const VALUE_FLAGS = new Set([
  '--config', '--contact-email', '--view', '--errors', '--submission',
  '--heading', '--submit-label', '--fields', '--token', '--store', '--now', '--bundle'
]);

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const value = argv[index + 1];
      if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
        throw new Error('Missing value for ' + token);
      }
      args[token.slice(2)] = value;
      index += 1;
      continue;
    }
    if (token.startsWith('-')) throw new Error('Unknown option: ' + token);
    args._.push(token);
  }
  return args;
}

function emit(payload, exitCode = 0) {
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  process.exitCode = exitCode;
}

function fail(code, message, errors = [], exitCode = 1) {
  emit({
    schema: WS28_CLI_SCHEMA,
    version: WS28_CLI_VERSION,
    notice: WS28_NOTICE,
    ok: false,
    code,
    message,
    errors
  }, exitCode);
}

function readJson(filePath, code) {
  try {
    return { ok: true, value: JSON.parse(readFileSync(resolve(filePath), 'utf8')) };
  } catch {
    return { ok: false, code, message: 'JSON file could not be read' };
  }
}

function readConfig(args) {
  if (args.config === undefined) return { ok: true, config: undefined };
  const loaded = readJson(args.config, 'invalid_config_file');
  if (!loaded.ok) return loaded;
  return { ok: true, config: loaded.value };
}

function resolveFromArgs(args) {
  const loaded = readConfig(args);
  if (!loaded.ok) return loaded;
  const integration = resolveContactIntegration({ config: loaded.config });
  if (!integration.ok) {
    return {
      ok: false,
      code: integration.errors[0]?.code ?? 'invalid_config',
      message: integration.errors[0]?.message ?? 'Contact integration configuration is invalid',
      errors: integration.errors,
      integration
    };
  }
  return { ok: true, integration };
}

function commandResolve(args) {
  const resolved = resolveFromArgs(args);
  if (!resolved.ok) {
    emit({
      schema: WS28_CLI_SCHEMA,
      version: WS28_CLI_VERSION,
      notice: WS28_NOTICE,
      ok: false,
      code: resolved.code,
      message: resolved.message,
      errors: resolved.errors,
      result: resolved.integration ?? null
    }, resolved.code === 'invalid_config_file' ? 2 : 1);
    return;
  }
  const integration = resolved.integration;
  const contactEmail = args['contact-email'];
  const summary = {
    schema: integration.schema,
    version: integration.version,
    state: integration.state,
    mode: integration.mode,
    enabled: integration.enabled,
    provider: integration.provider,
    providerLabel: integration.providerLabel,
    canSubmit: integration.canSubmit,
    submissionState: integration.submissionState,
    verified: integration.verified,
    fields: integration.fields,
    protections: integration.protections,
    interfaces: integration.interfaces,
    providerCalled: integration.providerCalled,
    externalSend: integration.externalSend,
    createsWorker: integration.createsWorker
  };
  if (contactEmail !== undefined) summary.contactEmailProvided = true;
  emit({
    schema: WS28_CLI_SCHEMA,
    version: WS28_CLI_VERSION,
    notice: WS28_NOTICE,
    ok: true,
    result: summary
  });
}

function commandRender(args) {
  const resolved = resolveFromArgs(args);
  if (!resolved.ok) {
    fail(resolved.code, resolved.message, resolved.errors, 1);
    return;
  }
  let errors;
  if (args.errors !== undefined) {
    const loaded = readJson(args.errors, 'invalid_errors_file');
    if (!loaded.ok) {
      fail(loaded.code, loaded.message, [], 2);
      return;
    }
    errors = loaded.value;
  }
  let submission;
  if (args.submission !== undefined) {
    const loaded = readJson(args.submission, 'invalid_submission_file');
    if (!loaded.ok) {
      fail(loaded.code, loaded.message, [], 2);
      return;
    }
    submission = loaded.value?.result ?? loaded.value?.submission ?? loaded.value;
  }
  try {
    const page = renderContactPage({
      integration: resolved.integration,
      view: args.view,
      errors,
      submission,
      contactEmail: args['contact-email'],
      heading: args.heading,
      submitLabel: args['submit-label']
    });
    emit({
      schema: WS28_CLI_SCHEMA,
      version: WS28_CLI_VERSION,
      notice: WS28_NOTICE,
      ok: true,
      result: page
    });
  } catch (error) {
    if (error instanceof Ws28ContactError) fail(error.code, error.message, error.errors, 1);
    else fail('unexpected_error', 'Contact rendering failed without exposing internal details', [], 1);
  }
}

function commandMock(args) {
  if (!args.fields) {
    fail('fields_required', 'Provide --fields <fields.json>', [], 2);
    return;
  }
  const resolved = resolveFromArgs(args);
  if (!resolved.ok) {
    fail(resolved.code, resolved.message, resolved.errors, 1);
    return;
  }
  const fieldsLoaded = readJson(args.fields, 'invalid_fields_file');
  if (!fieldsLoaded.ok) {
    fail(fieldsLoaded.code, fieldsLoaded.message, [], 2);
    return;
  }
  let store;
  if (args.store !== undefined) {
    const storeLoaded = readJson(args.store, 'invalid_store_file');
    if (!storeLoaded.ok) {
      fail(storeLoaded.code, storeLoaded.message, [], 2);
      return;
    }
    store = storeLoaded.value;
  } else {
    store = createContactMockStore();
  }
  let now;
  if (args.now !== undefined) {
    if (!/^\d+$/.test(args.now)) {
      fail('invalid_arguments', '--now must be a non-negative integer', [], 2);
      return;
    }
    now = Number.parseInt(args.now, 10);
  }
  try {
    const result = simulateContactSubmission({
      integration: resolved.integration,
      store,
      input: {
        fields: fieldsLoaded.value,
        ...(args.token !== undefined ? { turnstileToken: args.token } : {})
      },
      ...(now !== undefined ? { now } : {})
    });
    const payload = {
      schema: WS28_CLI_SCHEMA,
      version: WS28_CLI_VERSION,
      notice: WS28_NOTICE,
      ok: result.ok === true,
      result
    };
    if (!result.ok) {
      payload.code = result.code;
      payload.message = result.errors[0]?.message ?? 'Contact submission was refused';
      payload.errors = result.errors;
      emit(payload, 1);
    } else {
      emit(payload);
    }
  } catch (error) {
    if (error instanceof Ws28ContactError) fail(error.code, error.message, error.errors, 1);
    else fail('unexpected_error', 'Contact mock failed without exposing internal details', [], 1);
  }
}

function commandVerify(args) {
  if (!args.config || !args.submission || !args.bundle) {
    fail('invalid_arguments', 'verify requires --config, --submission and --bundle', [], 2);
    return;
  }
  const resolved = resolveFromArgs(args);
  if (!resolved.ok) {
    fail(resolved.code, resolved.message, resolved.errors, 1);
    return;
  }
  const submissionLoaded = readJson(args.submission, 'invalid_submission_file');
  if (!submissionLoaded.ok) {
    fail(submissionLoaded.code, submissionLoaded.message, [], 2);
    return;
  }
  const bundleLoaded = readJson(args.bundle, 'invalid_bundle_file');
  if (!bundleLoaded.ok) {
    fail(bundleLoaded.code, bundleLoaded.message, [], 2);
    return;
  }
  let now;
  if (args.now !== undefined) {
    if (!/^\d+$/.test(args.now)) {
      fail('invalid_arguments', '--now must be a non-negative integer', [], 2);
      return;
    }
    now = Number.parseInt(args.now, 10);
  }
  try {
    const bundle = bundleLoaded.value;
    const result = verifyContactSubmissionWithApprovedToolkit({
      integration: resolved.integration,
      submission: submissionLoaded.value?.result ?? submissionLoaded.value,
      evidence: bundle?.evidence,
      review: bundle?.review,
      receipt: bundle?.receipt,
      publication: bundle?.publication,
      ...(now !== undefined ? { now } : {})
    });
    const payload = {
      schema: WS28_CLI_SCHEMA,
      version: WS28_CLI_VERSION,
      notice: WS28_NOTICE,
      ok: result.ok === true,
      result
    };
    if (!result.ok) {
      payload.code = result.code;
      payload.message = result.errors?.[0]?.message ?? 'Contact verification was refused';
      payload.errors = result.errors ?? [];
      emit(payload, 1);
    } else {
      emit(payload);
    }
  } catch (error) {
    if (error instanceof Ws28ContactError) fail(error.code, error.message, error.errors, 1);
    else fail('unexpected_error', 'Contact verification failed without exposing internal details', [], 1);
  }
}

function commandInterfaces() {
  emit({
    schema: WS28_CLI_SCHEMA,
    version: WS28_CLI_VERSION,
    notice: WS28_NOTICE,
    ok: true,
    result: inspectApprovedFormsToolkit()
  });
}

function commandDemo() {
  const syntheticIdentity = {
    jobId: '11111111-1111-4111-8111-111111111111',
    githubUserId: 42,
    cloudflareAccountId: 'abcdef0123456789abcdef0123456789',
    pagesProjectId: 'pages-project-demo',
    formsDigest: 'a'.repeat(64)
  };
  const liveConfig = {
    ...WS28_DEFAULT_CONFIG,
    enabled: true,
    contactForm: { workerUrl: 'https://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' },
    limits: { retentionDays: 30, maxSubmissionsPerDay: 2, maxBodyBytes: 8192 },
    consent: { costApproved: true, privacyApproved: true }
  };
  const unconfigured = resolveContactIntegration();
  const demo = resolveContactIntegration({ config: { enabled: true, mode: 'demo' } });
  const live = resolveContactIntegration({ config: liveConfig });
  const invalidFields = validateContactFields({ name: 'Ada Example', email: 'not-an-email', message: '' });
  const store = createContactMockStore({ day: '2026-12-31' });
  const fields = { name: 'Ada Example', email: 'ada@example.net', message: 'Hello from the offline mock.' };
  const first = simulateContactSubmission({
    integration: live,
    store,
    input: { fields, turnstileToken: 'tok_valid_00000001' },
    now: 1798675200
  });
  const replay = simulateContactSubmission({
    integration: live,
    store: first.store,
    input: { fields, turnstileToken: 'tok_valid_00000001' },
    now: 1798675201
  });
  const second = simulateContactSubmission({
    integration: live,
    store: first.store,
    input: { fields, turnstileToken: 'tok_valid_00000002' },
    now: 1798675202
  });
  const third = simulateContactSubmission({
    integration: live,
    store: second.store,
    input: { fields, turnstileToken: 'tok_valid_00000003' },
    now: 1798675203
  });
  const costPrivacy = previewContactCostPrivacyReview({ integration: live, identity: syntheticIdentity });
  const pages = {
    unconfigured: renderContactPage({ integration: unconfigured, contactEmail: 'hello@willow.example' }),
    demo: renderContactPage({ integration: demo }),
    idle: renderContactPage({ integration: live }),
    error: renderContactPage({ integration: live, view: 'error', errors: invalidFields.errors }),
    submitted: renderContactPage({ integration: live, view: 'submitted', submission: first })
  };
  const checks = {
    unconfiguredHasNoForm: pages.unconfigured.formPresent === false && pages.unconfigured.successShown === false,
    demoHasNoForm: pages.demo.formPresent === false && pages.demo.successShown === false,
    demoCannotSubmit: demo.canSubmit === false && simulateContactSubmission({
      integration: demo, input: { fields, turnstileToken: 'tok_valid_00000001' }
    }).code === 'demo_not_submittable',
    liveFormValidated: pages.idle.formPresent === true && pages.idle.validation.ok === true,
    errorIsAccessible: pages.error.accessible.alertRegion === true && pages.error.validation.ok === true,
    submittedIsUnverified: first.status === 'submitted' && first.verified === false && first.providerCalled === false,
    replayRejected: replay.ok === false && replay.code === 'turnstile_token_reuse',
    quotaRejected: third.ok === false && third.code === 'daily_quota_exhausted',
    costPrivacyReviewOnly: costPrivacy.reviewOnly === true && costPrivacy.canActivate === false,
    submittedPageAccessible: pages.submitted.accessible.statusRegion === true && pages.submitted.validation.ok === true,
    noProviderCalls: [unconfigured, demo, live, first, pages.idle, costPrivacy].every(entry =>
      entry.providerCalled === undefined || entry.providerCalled === false)
  };
  const ok = Object.values(checks).every(Boolean);
  emit({
    schema: WS28_CLI_SCHEMA,
    version: WS28_CLI_VERSION,
    notice: WS28_NOTICE,
    ok,
    result: {
      states: {
        unconfigured: { state: unconfigured.state, canSubmit: unconfigured.canSubmit },
        demo: { state: demo.state, canSubmit: demo.canSubmit, submissionCode: 'demo_not_submittable' },
        live: {
          state: live.state,
          provider: live.provider,
          canSubmit: live.canSubmit,
          protections: live.protections,
          interfaces: live.interfaces
        }
      },
      mock: {
        submitted: { status: first.status, verified: first.verified, simulated: first.simulated, code: first.code },
        replay: { code: replay.code, ok: replay.ok },
        quota: { code: third.code, ok: third.ok }
      },
      copies: {
        unconfigured: WS28_COPY.unconfigured,
        demo: WS28_COPY.demo,
        submitted: WS28_COPY.submitted,
        error: WS28_COPY.errorSummary
      },
      pages: Object.fromEntries(Object.entries(pages).map(([key, page]) => [key, {
        state: page.state,
        formPresent: page.formPresent,
        successShown: page.successShown,
        validationOk: page.validation.ok,
        bytes: page.bytes,
        sha256: page.sha256
      }])),
      costPrivacyReview: {
        status: costPrivacy.status,
        reviewOnly: costPrivacy.reviewOnly,
        canActivate: costPrivacy.canActivate,
        providerCalls: costPrivacy.providerCalls
      },
      checks
    }
  }, ok ? 0 : 1);
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    fail('invalid_arguments', error instanceof Error ? error.message : 'Invalid arguments', [], 2);
    return;
  }
  if (args.help) {
    process.stdout.write(USAGE + '\n');
    return;
  }
  const command = args._[0];
  if (!command) {
    fail('command_required', 'Provide a command; see --help', [], 2);
    return;
  }
  if (args._.length > 1) {
    fail('invalid_arguments', 'Unexpected positional argument; see --help', [], 2);
    return;
  }
  if (command === 'resolve') commandResolve(args);
  else if (command === 'render') commandRender(args);
  else if (command === 'mock') commandMock(args);
  else if (command === 'verify') commandVerify(args);
  else if (command === 'interfaces') commandInterfaces(args);
  else if (command === 'demo') commandDemo(args);
  else fail('unknown_command', 'Unknown command; see --help', [], 2);
}

await main();
