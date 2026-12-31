// WS28 validated contact fields.
//
// Reuses the approved WS7 standard contact field set (name, email, message)
// and the frozen WS3 safe-text/email validators, plus the exact WS24 content
// and secret policy (as exported by WS25) so unsafe values cannot reach the
// mock provider or rendered state. Never echoes caller values in errors.

import {
  validateSafeText,
  validateEmailAddress
} from '../../../../src/ws3-define/index.mjs';
import { STANDARD_FORM_FIELDS } from '../../../../onboarding/ws7-forms/standard-form.mjs';
import {
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  WS25_SECRET_TEXT,
  WS25_UNSAFE_TEXT
} from '../ws25-approved/contract.js';
import {
  WS28_ERROR_CODES as EC,
  WS28_FIELDS_SCHEMA,
  WS28_FIELDS_VERSION,
  WS28_FIELD_LIMITS
} from './contract.js';
import { formatWs28Errors, makeWs28Error } from './errors.js';

// Fail loudly at module load if the approved standard form fields drift.
if (STANDARD_FORM_FIELDS.length !== 3 ||
    STANDARD_FORM_FIELDS[0] !== 'name' ||
    STANDARD_FORM_FIELDS[1] !== 'email' ||
    STANDARD_FORM_FIELDS[2] !== 'message') {
  throw new Error('WS28 requires the approved WS7 standard contact fields');
}

export const WS28_CONTACT_FIELDS = Object.freeze([...STANDARD_FORM_FIELDS]);

function policyCheck(value, path, push) {
  if (WS25_SECRET_TEXT.test(value)) {
    push(EC.secretDetected, path, 'Secret-like content is not allowed');
    return false;
  }
  if (WS25_UNSAFE_TEXT.test(value)) {
    push(EC.unsafeContent, path, 'Unsafe markup, control characters or executable content are not allowed');
    return false;
  }
  return true;
}

function mapValidatorErrors(errors, path, field, push) {
  let ok = true;
  for (const entry of errors) {
    const code = entry?.code;
    if (code === 'secret_detected') {
      push(EC.secretDetected, path, 'Secret-like content is not allowed');
      ok = false;
      continue;
    }
    if (field === 'email') {
      if (code === 'email_required') push(EC.emailRequired, path, 'Email address is required');
      else if (code === 'email_too_long') push(EC.emailTooLong, path, 'Email address is too long');
      else if (code === 'not_text' || code === 'invalid_email') {
        push(EC.emailInvalid, path, 'Enter a valid email address');
      } else push(EC.unsafeContent, path, 'Unsafe content is not allowed');
      ok = false;
      continue;
    }
    const requiredCode = field === 'name' ? EC.nameRequired : EC.messageRequired;
    const invalidCode = field === 'name' ? EC.nameInvalid : EC.messageInvalid;
    const tooLongCode = field === 'name' ? EC.nameTooLong : EC.messageTooLong;
    if (code === 'text_required') push(requiredCode, path, field === 'name' ? 'Name is required' : 'Message is required');
    else if (code === 'text_too_long') push(tooLongCode, path, field === 'name' ? 'Name is too long' : 'Message is too long');
    else if (code === 'not_text') push(invalidCode, path, field === 'name' ? 'Name must be text' : 'Message must be text');
    else push(EC.unsafeContent, path, 'Unsafe content is not allowed');
    ok = false;
  }
  return ok;
}

export function validateContactFields(input) {
  const errors = [];
  const push = (code, path, message) => {
    if (errors.some(entry => entry.code === code && entry.path === path)) return;
    errors.push(makeWs28Error({ code, path, message }));
  };
  const finish = (fields) => freezeDeep({
    schema: WS28_FIELDS_SCHEMA,
    version: WS28_FIELDS_VERSION,
    ok: errors.length === 0,
    fields: fields ?? null,
    errors,
    formattedErrors: formatWs28Errors(errors)
  });

  if (!isPlainObject(input)) {
    push(EC.invalidFields, 'fields', 'Contact fields must be a plain object');
    return finish(null);
  }
  if (containsFunction(input)) {
    push(EC.callbackNotAccepted, 'fields', 'Contact fields must be structured data only; callbacks are not accepted');
    return finish(null);
  }
  for (const key of Object.keys(input)) {
    if (!WS28_CONTACT_FIELDS.includes(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      push(EC.unknownField, 'fields', 'Unknown contact field');
    }
  }

  const fields = {};
  const nameRaw = input.name;
  if (nameRaw === undefined || nameRaw === null || nameRaw === '') {
    push(EC.nameRequired, 'name', 'Name is required');
  } else {
    const checked = validateSafeText(nameRaw, {
      path: 'name',
      minChars: 1,
      maxChars: WS28_FIELD_LIMITS.name,
      allowEmpty: false
    });
    const valid = mapValidatorErrors(checked.errors, 'name', 'name', push);
    if (valid) {
      if (policyCheck(checked.value, 'name', push)) fields.name = checked.value;
    }
  }

  const emailRaw = input.email;
  if (emailRaw === undefined || emailRaw === null || emailRaw === '') {
    push(EC.emailRequired, 'email', 'Email address is required');
  } else {
    const checked = validateEmailAddress(emailRaw, {
      path: 'email',
      maxChars: WS28_FIELD_LIMITS.email,
      allowEmpty: false
    });
    const valid = mapValidatorErrors(checked.errors, 'email', 'email', push);
    if (valid) {
      if (policyCheck(checked.value, 'email', push)) fields.email = checked.value;
    }
  }

  const messageRaw = input.message;
  if (messageRaw === undefined || messageRaw === null || messageRaw === '') {
    push(EC.messageRequired, 'message', 'Message is required');
  } else {
    const checked = validateSafeText(messageRaw, {
      path: 'message',
      minChars: 1,
      maxChars: WS28_FIELD_LIMITS.message,
      allowEmpty: false
    });
    const valid = mapValidatorErrors(checked.errors, 'message', 'message', push);
    if (valid) {
      if (policyCheck(checked.value, 'message', push)) fields.message = checked.value;
    }
  }

  return finish(errors.length === 0 ? fields : null);
}
