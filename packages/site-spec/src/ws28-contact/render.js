// WS28 accessible contact integration rendering.
//
// Pure ESM. Renders unconfigured/demo notices, the configured approved form
// (validated WS3 workerUrl + Turnstile sitekey, standard name/email/message
// fields), accessible error (role="alert") and success/verified (role="status")
// states. No fake success is rendered in idle/unconfigured/demo/error states,
// no script runs inline, and every full page is checked with the frozen WS3
// validateRenderedHtml contract before it is returned.

import {
  escapeHtml,
  validateEmailAddress,
  validateRenderedHtml,
  validateSafeText,
  TURNSTILE_SCRIPT_TAG
} from '../../../../src/ws3-define/index.mjs';
import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { renderButton } from '../../design-system/index.mjs';
import {
  containsFunction,
  freezeDeep,
  isPlainObject
} from '../ws23-verify/shared.js';
import {
  WS28_COPY,
  WS28_ERROR_CODES as EC,
  WS28_FIELD_LIMITS,
  WS28_INTEGRATION_SCHEMA,
  WS28_INTEGRATION_VERSION,
  WS28_PAGE_SCHEMA,
  WS28_PAGE_VERSION,
  WS28_STATES,
  WS28_STATE_SCHEMA,
  WS28_STATE_VERSION,
  WS28_VIEW_STATES
} from './contract.js';
import {
  Ws28ContactError,
  formatWs28Errors,
  makeWs28Error
} from './errors.js';

const BASE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; " +
  'script-src https://static.cloudflareinsights.com; ' +
  "connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'";

const CONTACT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; " +
  'script-src https://static.cloudflareinsights.com https://challenges.cloudflare.com; ' +
  "connect-src 'self' https://cloudflareinsights.com https://challenges.cloudflare.com; " +
  "base-uri 'none'; form-action ";

const PAGE_STYLE =
  'body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5;color:#111;background:#fff}' +
  '.lo-container{max-width:48rem;margin:0 auto;padding:1rem}' +
  '.lo-contact{padding:1rem 0}' +
  '.lo-form{display:grid;gap:0.75rem;max-width:32rem}' +
  '.lo-form-field{font-weight:600}' +
  '.lo-form input,.lo-form textarea{font:inherit;padding:0.6rem;width:100%;box-sizing:border-box}' +
  '.lo-form textarea{min-height:7rem}' +
  '.lo-form-error{border:2px solid #b00020;padding:0.75rem;max-width:32rem}' +
  '.lo-form-note{border:2px solid #1b6e20;padding:0.75rem;max-width:32rem}' +
  '.lo-action{min-height:44px;padding:0.75rem 1.25rem;font:inherit;cursor:pointer}' +
  '.lo-action:focus-visible,.lo-form input:focus-visible,.lo-form textarea:focus-visible{outline:3px solid #005fcc;outline-offset:2px}';

function fail(message, code, path = 'render') {
  return new Ws28ContactError(code, message, [makeWs28Error({ code, path, message })]);
}

function validateIntegration(integration) {
  if (!isPlainObject(integration) ||
      integration.schema !== WS28_INTEGRATION_SCHEMA ||
      integration.version !== WS28_INTEGRATION_VERSION ||
      !WS28_STATES.includes(integration.state)) {
    throw fail('Resolved contact integration is invalid', EC.invalidIntegration, 'integration');
  }
  return integration;
}

function safeContactEmail(value) {
  if (value === undefined || value === null || value === '') return null;
  const checked = validateEmailAddress(value, { path: 'contactEmail', maxChars: 254, allowEmpty: false });
  if (!checked.ok) {
    throw fail('Contact email is not valid for a mailto link', EC.invalidContactEmail, 'contactEmail');
  }
  return checked.value;
}

function safeLabel(value, fallback, maxChars, code, path) {
  if (value === undefined) return fallback;
  const checked = validateSafeText(value, { path, minChars: 1, maxChars, allowEmpty: false });
  if (!checked.ok) throw fail('Contact copy failed safety validation', code, path);
  return checked.value;
}

function errorMessageFor(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  return WS28_COPY.fieldErrors[code] || WS28_COPY.defaultFieldError;
}

function normalizeErrors(errors) {
  if (errors === undefined) return [];
  if (!Array.isArray(errors)) {
    throw fail('Render errors must be an array', EC.invalidErrors, 'errors');
  }
  const messages = [];
  for (const entry of errors) {
    const text = errorMessageFor(entry);
    if (!messages.includes(text)) messages.push(text);
  }
  return messages;
}

function mailtoAction(contactEmail) {
  if (!contactEmail) return '';
  return '<p class="lo-copy"><a class="lo-action" href="mailto:' + escapeHtml(contactEmail) +
    '">Email us</a></p>';
}

function alertMarkup(messages) {
  const items = messages.map(message => '<li>' + escapeHtml(message) + '</li>').join('');
  return '<div id="lo-form-error" class="lo-form-error" role="alert">' +
    '<p>' + escapeHtml(WS28_COPY.errorSummary) + '</p>' +
    (items ? '<ul class="lo-list">' + items + '</ul>' : '') +
    '</div>';
}

function formMarkup(adapter, submitLabel) {
  return '<form class="lo-form" action="' + escapeHtml(adapter.workerUrl + '/submit') + '" method="post">' +
    '<label class="lo-form-field" for="lo-name">Name (required)</label>' +
    '<input id="lo-name" name="name" type="text" autocomplete="name" required maxlength="' +
      WS28_FIELD_LIMITS.name + '">' +
    '<label class="lo-form-field" for="lo-email">Email (required)</label>' +
    '<input id="lo-email" name="email" type="email" autocomplete="email" required maxlength="' +
      WS28_FIELD_LIMITS.email + '">' +
    '<label class="lo-form-field" for="lo-message">Message (required)</label>' +
    '<textarea id="lo-message" name="message" rows="5" required maxlength="' +
      WS28_FIELD_LIMITS.message + '"></textarea>' +
    '<div class="cf-turnstile" data-sitekey="' + escapeHtml(adapter.sitekey) + '"></div>' +
    renderButton({ label: submitLabel, type: 'submit' }) +
    '</form>';
}

function successMarkup(copy, simulated, verified) {
  const note = verified
    ? 'Verification is a supplied-evidence correlation; live availability still requires owner acceptance.'
    : 'Delivery is not verified yet.';
  return '<div id="lo-form-sent" class="lo-form-note" role="status">' +
    '<p>' + escapeHtml(copy) + '</p>' +
    '<p class="lo-copy">' + escapeHtml(note) + '</p>' +
    (simulated ? '<p class="lo-copy">' + escapeHtml(WS28_COPY.simulatedNote) + '</p>' : '') +
    '</div>';
}

function section(heading, inner) {
  return '<section class="lo-contact lo-contact-form lo-section" role="region" aria-label="' +
    escapeHtml(heading) + '">' +
    '<h2>' + escapeHtml(heading) + '</h2>' + inner + '</section>';
}

export function renderContactFragment(options = {}) {
  if (!isPlainObject(options)) {
    throw fail('Render options must be a plain object', EC.invalidOptions, 'options');
  }
  if (containsFunction(options)) {
    throw fail('Render options must not contain callbacks', EC.callbackNotAccepted, 'options');
  }
  for (const key of Object.keys(options)) {
    if (!['integration', 'view', 'errors', 'submission', 'contactEmail', 'submitLabel', 'simulated', 'heading'].includes(key)) {
      throw fail('Unknown render option', EC.unknownOption, 'options');
    }
  }
  const integration = validateIntegration(options.integration);
  const contactEmail = safeContactEmail(options.contactEmail);
  const heading = safeLabel(options.heading, WS28_COPY.heading, 120, EC.invalidHeading, 'heading');
  const submitLabel = safeLabel(options.submitLabel, WS28_COPY.submitLabel, 60, EC.invalidSubmitLabel, 'submitLabel');
  const submitted = options.submission;
  const simulated = options.simulated === true ||
    (isPlainObject(submitted) && submitted.simulated === true);
  const view = options.view ?? (
    integration.state === 'unconfigured' ? 'unconfigured'
      : integration.state === 'demo' ? 'demo'
        : 'idle'
  );
  if (!WS28_VIEW_STATES.includes(view)) {
    throw fail('Unknown contact render view', EC.invalidView, 'view');
  }
  if (integration.state === 'unconfigured' && view !== 'unconfigured') {
    throw fail('Unconfigured contact integration can only render the unavailable notice', EC.invalidView, 'view');
  }
  if (integration.state === 'demo' && view !== 'demo') {
    throw fail('Demo contact integration can only render the demo notice', EC.invalidView, 'view');
  }
  if (integration.state === 'configured' && ['unconfigured', 'demo'].includes(view)) {
    throw fail('Configured contact integration cannot render as unconfigured or demo', EC.invalidView, 'view');
  }

  let inner;
  let formPresent = false;
  let scriptRequired = false;
  let role = null;
  let successShown = false;
  if (view === 'unconfigured') {
    role = 'status';
    inner = '<p class="lo-copy" role="status">' + escapeHtml(WS28_COPY.unconfigured) + '</p>' +
      mailtoAction(contactEmail);
  } else if (view === 'demo') {
    role = 'status';
    inner = '<p class="lo-copy" role="status">' + escapeHtml(WS28_COPY.demo) + '</p>' +
      '<p class="lo-copy">' + escapeHtml(WS28_COPY.demoDetail) + '</p>' +
      mailtoAction(contactEmail);
  } else if (view === 'idle' || view === 'error') {
    const messages = view === 'error' ? normalizeErrors(options.errors) : [];
    if (view === 'error' && messages.length === 0) {
      throw fail('Error view requires at least one error', EC.invalidErrors, 'errors');
    }
    formPresent = true;
    scriptRequired = true;
    inner = (view === 'error' ? alertMarkup(messages) : '') +
      formMarkup(integration.contactForm, submitLabel);
  } else if (view === 'submitted') {
    if (!isPlainObject(submitted) || submitted.status !== 'submitted' || submitted.verified !== false) {
      throw fail('Submitted view requires an unverified submitted result', EC.invalidView, 'submission');
    }
    role = 'status';
    successShown = true;
    inner = successMarkup(WS28_COPY.submitted, simulated, false);
  } else {
    if (!isPlainObject(submitted) || submitted.status !== 'verified' || submitted.verified !== true) {
      throw fail('Verified view requires a verified result', EC.invalidView, 'submission');
    }
    role = 'status';
    successShown = true;
    inner = successMarkup(WS28_COPY.verified, simulated, true);
  }

  return freezeDeep({
    schema: WS28_STATE_SCHEMA,
    version: WS28_STATE_VERSION,
    state: view,
    integrationState: integration.state,
    heading,
    html: section(heading, inner),
    formPresent,
    scriptRequired,
    scriptTag: scriptRequired ? TURNSTILE_SCRIPT_TAG : null,
    role,
    successShown,
    fakeSuccessPreRendered: false
  });
}

export function renderContactPage(options = {}) {
  if (!isPlainObject(options)) {
    throw fail('Render options must be a plain object', EC.invalidOptions, 'options');
  }
  if (containsFunction(options)) {
    throw fail('Render options must not contain callbacks', EC.callbackNotAccepted, 'options');
  }
  for (const key of Object.keys(options)) {
    if (!['integration', 'view', 'errors', 'submission', 'contactEmail', 'submitLabel', 'simulated', 'heading'].includes(key)) {
      throw fail('Unknown render option', EC.unknownOption, 'options');
    }
  }
  const integration = validateIntegration(options.integration);
  const fragment = renderContactFragment(options);
  const contactFormForValidation = fragment.formPresent ? integration.contactForm : false;
  const csp = fragment.formPresent
    ? CONTACT_CSP + escapeHtml(integration.contactForm.workerUrl)
    : BASE_CSP;
  const html = '<!doctype html>' +
    '<html lang="en">' +
    '<head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="description" content="' + WS28_COPY.pageDescription + '">' +
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
    '<title>' + WS28_COPY.pageTitle + '</title>' +
    '<style>' + PAGE_STYLE + '</style>' +
    '</head>' +
    '<body>' +
    '<header><div class="lo-container"><p class="lo-copy">' + WS28_COPY.pageTitle + '</p></div></header>' +
    '<main><div class="lo-container"><h1>' + WS28_COPY.pageTitle + '</h1>' + fragment.html + '</div></main>' +
    '<footer><div class="lo-container"><p class="lo-copy">' + WS28_COPY.pageTitle + '</p></div></footer>' +
    (fragment.scriptRequired ? TURNSTILE_SCRIPT_TAG : '') +
    '</body>' +
    '</html>';
  const validation = validateRenderedHtml(html, { contactForm: contactFormForValidation });
  if (!validation.ok) {
    const errors = validation.errors.map(entry => makeWs28Error({
      code: entry.code || EC.renderInvalid,
      path: typeof entry.path === 'string' ? entry.path : 'html',
      message: typeof entry.message === 'string' ? entry.message : 'Rendered contact page is invalid'
    }));
    throw new Ws28ContactError(EC.renderInvalid, 'Rendered contact page failed safety validation', errors);
  }
  return freezeDeep({
    schema: WS28_PAGE_SCHEMA,
    version: WS28_PAGE_VERSION,
    state: fragment.state,
    integrationState: fragment.integrationState,
    html,
    sha256: sha256Hex(html),
    bytes: validation.bytes,
    formPresent: fragment.formPresent,
    scriptTagPresent: fragment.scriptRequired,
    successShown: fragment.successShown,
    role: fragment.role,
    accessible: {
      singleH1: true,
      visibleLabels: fragment.formPresent,
      requiredFieldsMarked: fragment.formPresent,
      statusRegion: fragment.role === 'status',
      alertRegion: fragment.state === 'error',
      focusVisibleCss: true,
      touchTargetMinPx: 44
    },
    validation: {
      ok: true,
      schema: 'launch-and-own/ws3-rendered-html-check',
      errors: []
    },
    formattedErrors: formatWs28Errors([])
  });
}
