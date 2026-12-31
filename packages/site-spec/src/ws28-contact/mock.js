// WS28 offline contact submission mock.
//
// Mirrors the supported customer-forms provider's request checks in memory
// (validated standard fields, bounded body, Turnstile token format, single-use
// token digest and per-day quota) without creating a Worker, calling Turnstile
// Siteverify, sending a message or writing D1. A mock acceptance is explicitly
// "submitted", never "verified"; verification requires correlated WS7 live
// evidence in ./verify.js.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import {
  canonicalJson,
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  WS28_ERROR_CODES as EC,
  WS28_INTEGRATION_SCHEMA,
  WS28_INTEGRATION_VERSION,
  WS28_STATES,
  WS28_STORE_SCHEMA,
  WS28_STORE_VERSION,
  WS28_SUBMISSION_SCHEMA,
  WS28_SUBMISSION_VERSION
} from './contract.js';
import {
  Ws28ContactError,
  formatWs28Errors,
  makeWs28Error
} from './errors.js';
import { validateContactFields } from './fields.js';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{8,2048}$/;
const TOKEN_DIGEST = /^[a-f0-9]{64}$/;
const STORE_KEYS = ['schema', 'version', 'day', 'submissionsToday', 'usedTokenDigests', 'nextSequence'];

function invalidStore() {
  return new Ws28ContactError(EC.invalidStore, 'Contact mock store is invalid', [
    makeWs28Error({ code: EC.invalidStore, path: 'store', message: 'Contact mock store is invalid' })
  ]);
}

// The id commits to the content and time, so WS7 evidence naming the id also pins them.
export function mockSubmissionId({ day, sequence, tokenDigest, fieldsDigest, workerUrl, submittedAt }) {
  return 'sub-' + sha256Hex(canonicalJson({ day, sequence, tokenDigest, fieldsDigest, workerUrl, submittedAt }));
}

export function createContactMockStore(options = {}) {
  if (!isPlainObject(options) || containsFunction(options)) throw invalidStore();
  const keys = Object.keys(options);
  if (keys.some(key => key !== 'day')) throw invalidStore();
  const day = options.day === undefined ? '2026-12-31' : options.day;
  if (typeof day !== 'string' || !DAY_PATTERN.test(day)) throw invalidStore();
  return freezeDeep({
    schema: WS28_STORE_SCHEMA,
    version: WS28_STORE_VERSION,
    day,
    submissionsToday: 0,
    usedTokenDigests: [],
    nextSequence: 1
  });
}

export function validateContactMockStore(store) {
  if (!isPlainObject(store) || containsFunction(store)) throw invalidStore();
  const keys = Object.keys(store);
  if (keys.length !== STORE_KEYS.length || keys.some(key => !STORE_KEYS.includes(key))) throw invalidStore();
  if (store.schema !== WS28_STORE_SCHEMA || store.version !== WS28_STORE_VERSION) throw invalidStore();
  if (typeof store.day !== 'string' || !DAY_PATTERN.test(store.day)) throw invalidStore();
  if (!Number.isSafeInteger(store.submissionsToday) || store.submissionsToday < 0 || store.submissionsToday > 1000000) {
    throw invalidStore();
  }
  if (!Number.isSafeInteger(store.nextSequence) || store.nextSequence < 1) throw invalidStore();
  if (!Array.isArray(store.usedTokenDigests) || store.usedTokenDigests.length > 10000) throw invalidStore();
  const seen = new Set();
  for (const digest of store.usedTokenDigests) {
    if (typeof digest !== 'string' || !TOKEN_DIGEST.test(digest) || seen.has(digest)) throw invalidStore();
    seen.add(digest);
  }
  return freezeDeep({
    schema: WS28_STORE_SCHEMA,
    version: WS28_STORE_VERSION,
    day: store.day,
    submissionsToday: store.submissionsToday,
    usedTokenDigests: [...store.usedTokenDigests],
    nextSequence: store.nextSequence
  });
}

function validateIntegration(integration) {
  if (!isPlainObject(integration) ||
      integration.schema !== WS28_INTEGRATION_SCHEMA ||
      integration.version !== WS28_INTEGRATION_VERSION ||
      !WS28_STATES.includes(integration.state)) {
    throw new Ws28ContactError(EC.invalidIntegration, 'Resolved contact integration is invalid', [
      makeWs28Error({ code: EC.invalidIntegration, path: 'integration', message: 'Resolved contact integration is invalid' })
    ]);
  }
  return integration;
}

function rejected({ code, path, message, errors, store, fields = null, status = 'rejected' }) {
  const list = errors && errors.length > 0
    ? errors
    : [makeWs28Error({ code, path, message })];
  const first = list[0];
  return freezeDeep({
    schema: WS28_SUBMISSION_SCHEMA,
    version: WS28_SUBMISSION_VERSION,
    ok: false,
    status,
    verified: false,
    simulated: true,
    providerCalled: false,
    externalSend: false,
    createsWorker: false,
    code: code ?? first.code,
    errors: list,
    formattedErrors: formatWs28Errors(list),
    fields,
    bodyBytes: null,
    submission: null,
    store,
    renderView: 'error'
  });
}

export function simulateContactSubmission(options = {}) {
  if (!isPlainObject(options)) {
    throw new Ws28ContactError(EC.invalidOptions, 'Submission options must be a plain object');
  }
  if (containsFunction(options)) {
    throw new Ws28ContactError(EC.callbackNotAccepted, 'Submission options must not contain callbacks');
  }
  for (const key of Object.keys(options)) {
    if (!['integration', 'store', 'input', 'now'].includes(key)) {
      throw new Ws28ContactError(EC.unknownOption, 'Unknown submission option', [
        makeWs28Error({ code: EC.unknownOption, path: 'options', message: 'Unknown submission option' })
      ]);
    }
  }
  const integration = validateIntegration(options.integration);
  const input = options.input;
  if (input !== undefined && (!isPlainObject(input) || containsFunction(input))) {
    throw new Ws28ContactError(EC.callbackNotAccepted, 'Submission input must be a plain object without callbacks');
  }

  if (integration.state === 'unconfigured') {
    return rejected({
      code: EC.contactNotConfigured,
      path: 'integration',
      message: 'Contact integration is not configured; no form exists to submit',
      store: null,
      status: 'unconfigured'
    });
  }
  if (integration.state === 'demo') {
    return rejected({
      code: EC.demoNotSubmittable,
      path: 'integration',
      message: 'Demo contact mode is a non-sending preview and cannot accept submissions',
      store: null,
      status: 'demo'
    });
  }
  if (!isPlainObject(input)) {
    return rejected({
      code: EC.invalidSubmission,
      path: 'input',
      message: 'A contact submission input object is required',
      store: options.store ? validateContactMockStore(options.store) : createContactMockStore()
    });
  }
  for (const key of Object.keys(input)) {
    if (!['fields', 'turnstileToken'].includes(key)) {
      return rejected({
        code: EC.unknownField,
        path: 'input',
        message: 'Unknown contact submission field',
        store: options.store ? validateContactMockStore(options.store) : createContactMockStore()
      });
    }
  }
  const store = options.store === undefined ? createContactMockStore() : validateContactMockStore(options.store);
  if (options.now !== undefined &&
      (!Number.isSafeInteger(options.now) || options.now < 0)) {
    throw new Ws28ContactError(EC.invalidNow, 'Submission timestamp must be a non-negative safe integer');
  }

  const fieldsResult = validateContactFields(input.fields);
  if (!fieldsResult.ok) {
    return rejected({
      code: EC.invalidFields,
      path: 'fields',
      message: 'Contact fields failed validation',
      errors: fieldsResult.errors,
      store
    });
  }
  const fields = fieldsResult.fields;

  const token = input.turnstileToken;
  if (token === undefined || token === null || token === '') {
    return rejected({
      code: EC.turnstileTokenRequired,
      path: 'turnstileToken',
      message: 'A Turnstile token is required for the supported provider',
      store
    });
  }
  if (typeof token !== 'string') {
    return rejected({
      code: EC.turnstileTokenInvalid,
      path: 'turnstileToken',
      message: 'Turnstile token must be text',
      store
    });
  }
  if (token.length > 2048) {
    return rejected({
      code: EC.turnstileTokenTooLong,
      path: 'turnstileToken',
      message: 'Turnstile token exceeds 2048 characters',
      store
    });
  }
  if (!TOKEN_PATTERN.test(token)) {
    return rejected({
      code: EC.turnstileTokenInvalid,
      path: 'turnstileToken',
      message: 'Turnstile token is malformed',
      store
    });
  }

  const fieldsJson = JSON.stringify(fields);
  const bodyBytes = new TextEncoder().encode(fieldsJson).length;
  const limits = integration.limits;
  if (bodyBytes > limits.maxBodyBytes) {
    return rejected({
      code: EC.bodyTooLarge,
      path: 'fields',
      message: 'Submission body exceeds the approved maxBodyBytes limit',
      store
    });
  }
  if (store.submissionsToday >= limits.maxSubmissionsPerDay) {
    return rejected({
      code: EC.dailyQuotaExhausted,
      path: 'store',
      message: 'Daily submission quota is exhausted for this hostname',
      store
    });
  }
  const tokenDigest = sha256Hex(token);
  if (store.usedTokenDigests.includes(tokenDigest)) {
    return rejected({
      code: EC.turnstileTokenReuse,
      path: 'turnstileToken',
      message: 'This Turnstile token was already used',
      store
    });
  }

  const fieldsDigest = sha256Hex(canonicalJson(fields));
  const submittedAt = options.now === undefined ? 0 : options.now;
  const identity = {
    day: store.day,
    sequence: store.nextSequence,
    tokenDigest,
    fieldsDigest,
    workerUrl: integration.contactForm.workerUrl,
    submittedAt
  };
  const submission = freezeDeep({
    ...identity,
    id: mockSubmissionId(identity),
    bodyBytes,
    simulated: true,
    sitekey: integration.contactForm.sitekey
  });
  const nextStore = freezeDeep({
    schema: WS28_STORE_SCHEMA,
    version: WS28_STORE_VERSION,
    day: store.day,
    submissionsToday: store.submissionsToday + 1,
    usedTokenDigests: [...store.usedTokenDigests, tokenDigest],
    nextSequence: store.nextSequence + 1
  });
  return freezeDeep({
    schema: WS28_SUBMISSION_SCHEMA,
    version: WS28_SUBMISSION_VERSION,
    ok: true,
    status: 'submitted',
    verified: false,
    simulated: true,
    providerCalled: false,
    externalSend: false,
    createsWorker: false,
    code: null,
    errors: [],
    formattedErrors: [],
    fields,
    bodyBytes,
    submission,
    store: nextStore,
    renderView: 'submitted'
  });
}
