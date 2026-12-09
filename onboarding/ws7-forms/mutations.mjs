// The exact Cloudflare writes the forms adapter is allowed to make.
//
// `forms-provider-plan.mjs` already owns the closed allowlist
// (`isApprovedFormsMutation`), and the shared stored-approval consumer invokes
// the provider's exact execution gate. This module turns the seven ordered
// setup steps into the review's exact method/path/body triples. No URL, method
// or body comes from a caller or a manifest.
import {
  CUSTOMER_FORM_SCHEMA_SQL,
  FORM_WORKER_SCHEDULES,
  formWorkerMetadata,
  formsResourceNames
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
