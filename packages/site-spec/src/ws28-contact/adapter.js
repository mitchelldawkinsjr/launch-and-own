// WS28 contact integration configuration and resolution.
//
// Pure ESM core. Opt-in only: omitted or disabled configuration resolves to
// unconfigured; demo mode is an explicit non-sending preview; live mode
// requires the supported customer-forms provider, a WS3-validated contactForm
// attachment, #89 limits and cost/privacy consent. No callback is invoked, no
// provider is called and no Worker/resource is created.

import {
  validateContactFormAttachment
} from '../../../../src/ws3-define/index.mjs';
import {
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  WS28_CONFIG_ALLOWED_KEYS,
  WS28_CONFIG_SCHEMA,
  WS28_CONFIG_VALIDATION_SCHEMA,
  WS28_CONFIG_VALIDATION_VERSION,
  WS28_CONFIG_VERSION,
  WS28_CONSENT_KEYS,
  WS28_DEFAULT_CONFIG,
  WS28_ERROR_CODES as EC,
  WS28_FIELDS,
  WS28_FIELD_LIMITS,
  WS28_INTEGRATION_SCHEMA,
  WS28_INTEGRATION_VERSION,
  WS28_LIMIT_KEYS,
  WS28_LIMIT_RANGES,
  WS28_MODES,
  WS28_NOTICE,
  WS28_PROVIDERS,
  WS28_SUPPORTED_PROVIDERS
} from './contract.js';
import { formatWs28Errors, makeWs28Error } from './errors.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeAttachmentErrors(errors) {
  return (Array.isArray(errors) ? errors : []).map(entry => {
    if (!entry || typeof entry !== 'object') {
      return makeWs28Error({
        code: EC.invalidContactForm,
        path: 'contactForm',
        message: 'Contact form attachment is invalid'
      });
    }
    const code = typeof entry.code === 'string' && entry.code.length > 0 ? entry.code : EC.invalidContactForm;
    const isUnknownField = code === 'unknown_contact_form_field';
    const isSecret = code === 'secret_detected';
    return makeWs28Error({
      code: isUnknownField ? 'unknown_contact_form_field' : isSecret ? EC.secretDetected : code,
      path: isUnknownField ? 'contactForm' : typeof entry.path === 'string' && entry.path.startsWith('contactForm')
        ? entry.path
        : 'contactForm',
      message: isUnknownField
        ? 'Unknown contact form attachment field'
        : isSecret
          ? 'Secret-like value is not allowed in the contact form attachment'
          : typeof entry.message === 'string' && entry.message.length > 0
            ? entry.message
            : 'Contact form attachment is invalid'
    });
  });
}

function validateLimits(raw, push) {
  if (!isPlainObject(raw)) {
    push(EC.limitsRequired, 'limits', 'Live contact integration requires #89 limits');
    return null;
  }
  if (containsFunction(raw)) {
    push(EC.callbackNotAccepted, 'limits', 'Limits must be structured data only');
    return null;
  }
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !WS28_LIMIT_KEYS.includes(key)) {
      push(EC.invalidLimits, 'limits', 'Unknown or forbidden limits field');
    }
  }
  const normalized = {};
  for (const key of WS28_LIMIT_KEYS) {
    const range = WS28_LIMIT_RANGES[key];
    const value = raw[key];
    if (!Number.isSafeInteger(value) || value < range.min || value > range.max) {
      push(EC.invalidLimits, 'limits.' + key,
        key + ' must be an integer between ' + range.min + ' and ' + range.max);
    } else {
      normalized[key] = value;
    }
  }
  return Object.keys(normalized).length === WS28_LIMIT_KEYS.length ? normalized : null;
}

function validateConsent(raw, push) {
  if (!isPlainObject(raw)) {
    push(EC.consentRequired, 'consent', 'Live contact integration requires #89 cost and privacy approval flags');
    return null;
  }
  if (containsFunction(raw)) {
    push(EC.callbackNotAccepted, 'consent', 'Consent must be structured data only');
    return null;
  }
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !WS28_CONSENT_KEYS.includes(key)) {
      push(EC.invalidConsent, 'consent', 'Unknown or forbidden consent field');
    }
  }
  if (raw.costApproved !== true || raw.privacyApproved !== true) {
    push(EC.consentRequired, 'consent', 'Both cost and privacy approval must be true for live contact integration');
    return null;
  }
  return { costApproved: true, privacyApproved: true };
}

export function describeContactProtections(provider, limits = null) {
  const id = typeof provider === 'string' ? provider : provider?.id;
  if (!WS28_SUPPORTED_PROVIDERS.includes(id)) {
    return freezeDeep({
      ok: false,
      provider: typeof id === 'string' ? id : null,
      code: EC.unsupportedProvider,
      message: 'Unsupported contact provider; only the approved customer-forms provider is supported',
      errors: [makeWs28Error({
        code: EC.unsupportedProvider,
        path: 'provider',
        message: 'Unsupported contact provider; only the approved customer-forms provider is supported'
      })]
    });
  }
  const descriptor = WS28_PROVIDERS[id];
  const normalizedLimits = limits && isPlainObject(limits)
    ? Object.freeze({
      retentionDays: limits.retentionDays,
      maxSubmissionsPerDay: limits.maxSubmissionsPerDay,
      maxBodyBytes: limits.maxBodyBytes
    })
    : null;
  return freezeDeep({
    ok: true,
    provider: id,
    label: descriptor.label,
    antispam: descriptor.protections.antispam,
    rate: {
      ...descriptor.protections.rate,
      limits: normalizedLimits
    },
    protectionSummary: [
      'Turnstile widget plus server-side Siteverify with hostname and single-use token checks',
      normalizedLimits
        ? 'Atomic per-hostname daily quota of ' + normalizedLimits.maxSubmissionsPerDay +
          ' submissions, ' + normalizedLimits.maxBodyBytes + '-byte body cap and ' +
          normalizedLimits.retentionDays + '-day retention'
        : 'Limits are supplied only by an enabled live configuration'
    ],
    providerCalls: false,
    createsResources: false,
    createsWorker: false
  });
}

export function validateContactIntegrationConfig(config) {
  const errors = [];
  const push = (code, path, message) => {
    if (errors.some(entry => entry.code === code && entry.path === path)) return;
    errors.push(makeWs28Error({ code, path, message }));
  };

  const finish = (result) => freezeDeep({
    schema: WS28_CONFIG_VALIDATION_SCHEMA,
    version: WS28_CONFIG_VALIDATION_VERSION,
    notice: WS28_NOTICE,
    ok: result.ok,
    enabled: result.ok ? result.enabled : false,
    state: result.state,
    defaultDisabled: !(result.ok && result.enabled === true),
    optInRequired: true,
    provider: result.provider ?? null,
    contactForm: result.contactForm ?? null,
    limits: result.limits ?? null,
    consent: result.consent ?? null,
    protections: result.protections ?? null,
    config: result.config ?? null,
    errors,
    formattedErrors: formatWs28Errors(errors)
  });

  if (config === undefined || config === null) {
    return finish({
      ok: true,
      enabled: false,
      state: 'unconfigured',
      provider: null,
      contactForm: null,
      limits: null,
      consent: null,
      protections: null,
      config: { ...WS28_DEFAULT_CONFIG }
    });
  }
  if (!isPlainObject(config)) {
    push(EC.invalidConfig, 'config', 'Contact integration configuration must be a plain object');
    return finish({ ok: false, state: 'refused' });
  }
  if (containsFunction(config)) {
    push(EC.callbackNotAccepted, 'config', 'Configuration must not contain callback-like values');
    return finish({ ok: false, state: 'refused' });
  }
  for (const key of Object.keys(config)) {
    if (FORBIDDEN_KEYS.has(key) || !WS28_CONFIG_ALLOWED_KEYS.includes(key)) {
      push(EC.unknownConfigField, 'config', 'Unknown contact configuration field');
    }
  }
  const read = key => Object.hasOwn(config, key) ? config[key] : WS28_DEFAULT_CONFIG[key];
  if (read('schema') !== WS28_CONFIG_SCHEMA) {
    push(EC.invalidConfigSchema, 'config.schema', 'Contact configuration schema must be ' + WS28_CONFIG_SCHEMA);
  }
  if (read('version') !== WS28_CONFIG_VERSION) {
    push(EC.invalidConfigVersion, 'config.version', 'Contact configuration version must be ' + WS28_CONFIG_VERSION);
  }
  const enabled = read('enabled');
  if (typeof enabled !== 'boolean') {
    push(EC.invalidEnabled, 'config.enabled', 'Contact configuration enabled flag must be a boolean');
  }
  const mode = read('mode');
  if (typeof mode !== 'string' || !WS28_MODES.includes(mode)) {
    push(EC.invalidMode, 'config.mode', 'Contact mode must be "live" or "demo"');
  }
  const provider = read('provider');
  if (typeof provider !== 'string' || provider.length === 0 || provider.length > 80) {
    push(EC.unsupportedProvider, 'config.provider', 'Contact provider must be a supported provider id');
  }
  if (errors.length > 0) return finish({ ok: false, state: 'refused' });

  if (enabled === false) {
    return finish({
      ok: true,
      enabled: false,
      state: 'unconfigured',
      provider: null,
      contactForm: null,
      limits: null,
      consent: null,
      protections: null,
      config: {
        schema: WS28_CONFIG_SCHEMA,
        version: WS28_CONFIG_VERSION,
        enabled: false,
        mode,
        provider,
        contactForm: null,
        limits: null,
        consent: null
      }
    });
  }

  if (mode === 'demo') {
    if (config.contactForm !== undefined && config.contactForm !== null ||
        config.limits !== undefined && config.limits !== null ||
        config.consent !== undefined && config.consent !== null) {
      push(EC.demoProviderConfigNotAllowed, 'config',
        'Demo mode cannot be combined with a live contactForm, limits or consent; use mode "live" to configure the provider');
      return finish({ ok: false, state: 'refused' });
    }
    if (!WS28_SUPPORTED_PROVIDERS.includes(provider)) {
      push(EC.unsupportedProvider, 'config.provider', 'Unsupported contact provider');
      return finish({ ok: false, state: 'refused' });
    }
    return finish({
      ok: true,
      enabled: true,
      state: 'demo',
      provider: 'demo',
      contactForm: null,
      limits: null,
      consent: null,
      protections: null,
      config: {
        schema: WS28_CONFIG_SCHEMA,
        version: WS28_CONFIG_VERSION,
        enabled: true,
        mode: 'demo',
        provider: 'demo',
        contactForm: null,
        limits: null,
        consent: null
      }
    });
  }

  if (!WS28_SUPPORTED_PROVIDERS.includes(provider)) {
    push(EC.unsupportedProvider, 'config.provider', 'Unsupported contact provider; only customer-forms is supported');
  }
  let contactForm = null;
  if (config.contactForm === undefined || config.contactForm === null) {
    push(EC.contactFormRequired, 'contactForm', 'Live contact integration requires a validated contactForm attachment');
  } else if (containsFunction(config.contactForm)) {
    push(EC.callbackNotAccepted, 'contactForm', 'Contact form attachment must not contain callback-like values');
  } else {
    const checked = validateContactFormAttachment(config.contactForm, { path: 'contactForm' });
    if (!checked.ok) {
      const mapped = sanitizeAttachmentErrors(checked.errors);
      for (const entry of mapped) errors.push(entry);
    } else {
      contactForm = checked.value;
    }
  }
  const limits = validateLimits(config.limits, push);
  const consent = validateConsent(config.consent, push);
  if (errors.length > 0) return finish({ ok: false, state: 'refused' });
  const protections = describeContactProtections(provider, limits);
  if (!protections.ok) {
    push(EC.unsupportedProvider, 'config.provider', 'Unsupported contact provider');
    return finish({ ok: false, state: 'refused' });
  }
  return finish({
    ok: true,
    enabled: true,
    state: 'configured',
    provider,
    contactForm,
    limits,
    consent,
    protections,
    config: {
      schema: WS28_CONFIG_SCHEMA,
      version: WS28_CONFIG_VERSION,
      enabled: true,
      mode: 'live',
      provider,
      contactForm: { workerUrl: contactForm.workerUrl, sitekey: contactForm.sitekey },
      limits: { ...limits },
      consent: { ...consent }
    }
  });
}

export function resolveContactIntegration(options = {}) {
  const refusal = (code, message) => {
    const error = makeWs28Error({ code, path: 'options', message });
    return freezeDeep({
      schema: WS28_INTEGRATION_SCHEMA,
      version: WS28_INTEGRATION_VERSION,
      notice: WS28_NOTICE,
      ok: false,
      state: 'refused',
      mode: null,
      enabled: false,
      provider: null,
      providerLabel: null,
      contactForm: null,
      fields: [...WS28_FIELDS],
      fieldLimits: { ...WS28_FIELD_LIMITS },
      limits: null,
      consent: null,
      protections: null,
      canSubmit: false,
      submissionState: 'unconfigured',
      verified: false,
      providerCalled: false,
      externalSend: false,
      createsResources: false,
      createsWorker: false,
      errors: [error],
      formattedErrors: formatWs28Errors([error])
    });
  };
  if (!isPlainObject(options)) {
    return refusal(EC.invalidOptions, 'Contact resolution options must be a plain object');
  }
  for (const key of Object.keys(options)) {
    if (!['config'].includes(key)) {
      return refusal(EC.unknownOption, 'Unknown contact resolution option');
    }
  }
  const checked = validateContactIntegrationConfig(options.config);
  const ok = checked.ok;
  const state = ok ? checked.state : 'refused';
  const configured = state === 'configured';
  const providerDescriptor = configured && checked.provider
    ? WS28_PROVIDERS[checked.provider]
    : null;
  return freezeDeep({
    schema: WS28_INTEGRATION_SCHEMA,
    version: WS28_INTEGRATION_VERSION,
    notice: WS28_NOTICE,
    ok,
    state,
    status: state,
    mode: checked.config?.mode ?? (state === 'demo' ? 'demo' : null),
    enabled: ok && checked.enabled === true,
    provider: configured ? checked.provider : state === 'demo' ? 'demo' : null,
    providerLabel: configured ? providerDescriptor.label : state === 'demo' ? 'Offline demo only' : null,
    contactForm: configured ? checked.contactForm : null,
    fields: [...WS28_FIELDS],
    fieldLimits: { ...WS28_FIELD_LIMITS },
    limits: configured ? checked.limits : null,
    consent: configured ? checked.consent : null,
    protections: configured ? checked.protections : null,
    interfaces: configured ? providerDescriptor.interfaces : null,
    canSubmit: configured,
    submissionState: state,
    verified: false,
    providerCalled: false,
    externalSend: false,
    createsResources: false,
    createsWorker: false,
    config: checked.config,
    errors: checked.errors,
    formattedErrors: checked.formattedErrors
  });
}
