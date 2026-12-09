// The exact Cloudflare writes the forms adapter is allowed to make.
//
// `forms-provider-plan.mjs` already owns the closed allowlist
// (`isApprovedFormsMutation`). This module turns the seven ordered setup steps
// into those exact method/path/body triples, so the review can show them and the
// adapter can re-check each one immediately before dispatch. No URL, method or
// body comes from a caller or a manifest.
import {
  CUSTOMER_FORM_SCHEMA_SQL,
  FORM_WORKER_SCHEDULES,
  formWorkerMetadata,
  formsResourceNames,
  isApprovedFormsMutation
} from '../../pipeline/forms-provider-plan.mjs';
import { CUSTOMER_FORM_WORKER_MODULE, CUSTOMER_FORM_WORKER_SOURCE } from '../../pipeline/customer-form-worker-source.mjs';
import { FormsAdapterError } from './errors.mjs';

export const FORMS_STEP_KEYS = Object.freeze([
  'turnstile_widget',
  'customer_d1',
  'customer_schema',
  'turnstile_secret',
  'form_worker',
  'worker_subdomain',
  'worker_schedule'
]);

const STORED_STEPS = Object.freeze({
  turnstile_widget: 'widget_sitekey',
  customer_d1: 'database_id',
  customer_schema: 'schema_applied',
  turnstile_secret: 'worker_deployed',
  form_worker: 'worker_deployed',
  worker_subdomain: 'worker_subdomain_enabled',
  worker_schedule: 'worker_schedule_set'
});

function refuse(code) {
  throw new FormsAdapterError(code);
}

const root = accountId => '/accounts/' + accountId;

/**
 * The exact request for one step at the current receipt state.
 * Throws `forms_receipt_incomplete` when an earlier receipt value is missing.
 */
export function formsMutationRequest(stepKey, {
  accountId, pagesProjectName, hostname, gate, receipt
}) {
  if (!FORMS_STEP_KEYS.includes(stepKey)) refuse('forms_step_unknown');
  const names = formsResourceNames(pagesProjectName);
  const account = root(accountId);
  const script = account + '/workers/scripts/' + names.script;
  const databaseId = receipt?.databaseId;
  const sitekey = receipt?.widgetSitekey;

  switch (stepKey) {
    case 'turnstile_widget':
      return Object.freeze({
        method: 'POST',
        path: account + '/challenges/widgets',
        body: Object.freeze({ name: names.widget, domains: Object.freeze([hostname]), mode: 'managed' })
      });
    case 'customer_d1':
      return Object.freeze({
        method: 'POST',
        path: account + '/d1/database',
        body: Object.freeze({ name: names.database })
      });
    case 'customer_schema':
      if (!databaseId) refuse('forms_receipt_incomplete');
      return Object.freeze({
        method: 'POST',
        path: account + '/d1/database/' + databaseId + '/query',
        body: Object.freeze({ sql: CUSTOMER_FORM_SCHEMA_SQL })
      });
    case 'turnstile_secret':
      if (!sitekey) refuse('forms_receipt_incomplete');
      return Object.freeze({
        method: 'POST',
        path: account + '/challenges/widgets/' + encodeURIComponent(sitekey) + '/rotate_secret',
        body: Object.freeze({ invalidate_immediately: false })
      });
    case 'form_worker':
      if (!databaseId) refuse('forms_receipt_incomplete');
      return Object.freeze({
        method: 'PUT',
        path: script,
        body: Object.freeze({
          metadata: formWorkerMetadata({ hostname, databaseId, gate }),
          module: CUSTOMER_FORM_WORKER_SOURCE
        })
      });
    case 'worker_subdomain':
      return Object.freeze({
        method: 'POST',
        path: script + '/subdomain',
        body: Object.freeze({ enabled: true, previews_enabled: false })
      });
    case 'worker_schedule':
      return Object.freeze({
        method: 'PUT',
        path: script + '/schedules',
        body: FORM_WORKER_SCHEDULES
      });
    default:
      return refuse('forms_step_unknown');
  }
}

/**
 * Refuse anything outside the closed forms allowlist for this exact receipt.
 * Called immediately before each provider method.
 */
export function assertApprovedFormsMutation(stepKey, context) {
  const request = formsMutationRequest(stepKey, context);
  const allowed = isApprovedFormsMutation({
    method: request.method,
    path: request.path,
    requestBody: request.body,
    accountId: context.accountId,
    pagesProjectName: context.pagesProjectName,
    hostname: context.hostname,
    gate: context.gate,
    receipt: context.receipt
  });
  if (!allowed) {
    throw new FormsAdapterError('forms_mutation_not_approved', {
      step: stepKey,
      method: request.method,
      path: request.path
    });
  }
  return request;
}

/** Which receipt field proves a step finished. */
export function receiptFieldForStep(stepKey) {
  const field = STORED_STEPS[stepKey];
  if (!field) refuse('forms_step_unknown');
  return field;
}

/** A copy-safe description of one step, with no secret or database value invented. */
export function describeFormsMutation(stepKey, { accountId, pagesProjectName, hostname, gate }) {
  const names = formsResourceNames(pagesProjectName);
  const account = root(accountId);
  const script = account + '/workers/scripts/' + names.script;
  const base = { step: stepKey, provider: 'cloudflare', accountId };
  switch (stepKey) {
    case 'turnstile_widget':
      return Object.freeze({ ...base, effect: 'create', method: 'POST',
        path: account + '/challenges/widgets',
        body: { name: names.widget, domains: [hostname], mode: 'managed' },
        summary: 'Create the Turnstile widget for ' + hostname + '.' });
    case 'customer_d1':
      return Object.freeze({ ...base, effect: 'create', method: 'POST',
        path: account + '/d1/database', body: { name: names.database },
        summary: 'Create the dedicated customer D1 named ' + names.database + '.' });
    case 'customer_schema':
      return Object.freeze({ ...base, effect: 'mutate', method: 'POST',
        path: account + '/d1/database/<customer database id>/query',
        body: { sql: CUSTOMER_FORM_SCHEMA_SQL },
        summary: 'Apply the reviewed contact_submissions and single-use-token schema to that D1 only.' });
    case 'turnstile_secret':
      return Object.freeze({ ...base, effect: 'mutate', method: 'POST',
        path: account + '/challenges/widgets/<widget site key>/rotate_secret',
        body: { invalidate_immediately: false }, secret: true,
        summary: 'Rotate the widget secret straight into the Worker upload; it is never stored or logged.' });
    case 'form_worker':
      return Object.freeze({ ...base, effect: 'create', method: 'PUT', path: script,
        body: {
          metadata: {
            main_module: CUSTOMER_FORM_WORKER_MODULE,
            compatibility_date: '2026-11-01',
            bindings: [
              { type: 'd1', name: 'DB', database_id: '<customer database id>' },
              { type: 'plain_text', name: 'SITE_HOSTNAME', text: hostname },
              { type: 'plain_text', name: 'MAX_BODY_BYTES', text: String(gate.maxBodyBytes) },
              { type: 'plain_text', name: 'MAX_SUBMISSIONS_PER_DAY', text: String(gate.maxSubmissionsPerDay) },
              { type: 'plain_text', name: 'RETENTION_DAYS', text: String(gate.retentionDays) },
              { type: 'plain_text', name: 'GATE_APPROVAL_ID', text: gate.approvalId },
              { type: 'secret_text', name: 'TURNSTILE_SECRET' }
            ]
          },
          moduleSha256: '<reviewed module digest>'
        },
        summary: 'Upload the reviewed form Worker ' + names.script + ' with the customer D1 binding.' });
    case 'worker_subdomain':
      return Object.freeze({ ...base, effect: 'mutate', method: 'POST', path: script + '/subdomain',
        body: { enabled: true, previews_enabled: false },
        summary: 'Enable the Worker address used by the site form; previews stay off.' });
    case 'worker_schedule':
      return Object.freeze({ ...base, effect: 'mutate', method: 'PUT', path: script + '/schedules',
        body: [...FORM_WORKER_SCHEDULES],
        summary: 'Set the daily retention cleanup schedule.' });
    default:
      return refuse('forms_step_unknown');
  }
}
