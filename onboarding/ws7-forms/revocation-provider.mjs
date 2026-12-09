// Guarded revocation surface for the customer-owned forms resources.
//
// The existing Cloudflare extension provider has no observe/delete methods for
// forms. This module supplies exactly those operations behind a narrow,
// account-scoped request function. It cannot create anything, cannot call an
// arbitrary URL and refuses any path outside the three recorded resource
// identities.
import { FormsAdapterError } from './errors.mjs';

const ACCOUNT = /^[a-f0-9]{32}$/i;
const SCRIPT = /^[a-z0-9-]{1,128}$/i;
const SITEKEY = /^[A-Za-z0-9_-]{8,64}$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SCHEMA_TABLES_SQL = "SELECT name FROM sqlite_master WHERE type='table' " +
  "AND name IN ('contact_submissions','turnstile_token_uses')";
const TABLES = Object.freeze(['contact_submissions', 'turnstile_token_uses']);

function refuse(code) {
  throw new FormsAdapterError(code);
}

function accountRoot(accountId) {
  return '/accounts/' + accountId;
}

export function createFormsRevocationProvider({ accountId, request } = {}) {
  if (!ACCOUNT.test(accountId || '') || typeof request !== 'function')
    refuse('forms_revoke_provider_required');
  const root = accountRoot(accountId);

  async function call(method, path, body) {
    let data;
    try {
      data = await request({ method, path, ...(body === undefined ? {} : { body }) });
    } catch (error) {
      throw new FormsAdapterError(error?.code || 'provider_temporarily_unavailable');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        (method !== 'GET' && data.success !== true) ||
        (method === 'GET' && data.success !== true))
      refuse('provider_malformed_response');
    return data;
  }

  async function list(path) {
    const data = await call('GET', path);
    if (!Array.isArray(data.result)) refuse('provider_malformed_response');
    return data.result;
  }

  async function deletePath(path) {
    const data = await call('DELETE', path);
    if (data.success !== true) refuse('provider_operation_failed');
    return Object.freeze({ deleted: true });
  }

  /**
   * Read the exact resources. Missing resources are reported as not found, not
   * as errors, so a repeated revocation is honest.
   */
  async function observeFormsResources({
    scriptName, sitekey, databaseId, widgetName, databaseName
  } = {}) {
    if (!SCRIPT.test(scriptName || '') ||
        (sitekey !== undefined && sitekey !== null && !SITEKEY.test(sitekey)) ||
        (databaseId !== undefined && databaseId !== null && !UUID.test(databaseId)))
      refuse('forms_receipt_incomplete');
    if (!widgetName || !databaseName) refuse('forms_receipt_incomplete');

    const [scripts, widgets, databases] = await Promise.all([
      list(root + '/workers/scripts'),
      list(root + '/challenges/widgets?page=1&per_page=50'),
      list(root + '/d1/database?name=' + encodeURIComponent(databaseName) + '&page=1&per_page=50')
    ]);
    const worker = scripts.find(item => item?.id === scriptName) || null;
    const widget = widgets.find(item =>
      (sitekey ? item?.sitekey === sitekey : item?.name === widgetName) &&
      (!widgetName || item?.name === widgetName)) || null;
    const database = databases.find(item =>
      (databaseId ? item?.uuid === databaseId : item?.name === databaseName) &&
      (!databaseName || item?.name === databaseName)) || null;

    let schema = false;
    if (database) {
      const data = await call('POST', root + '/d1/database/' + database.uuid + '/query',
        { sql: SCHEMA_TABLES_SQL });
      const rows = Array.isArray(data.result) ? data.result[0]?.results : null;
      schema = Array.isArray(rows) &&
        TABLES.every(table => rows.some(row => row?.name === table));
    }

    let workersSubdomain = null;
    let subdomainEnabled = false;
    try {
      const domain = await call('GET', root + '/workers/subdomain');
      if (SUBDOMAIN.test(domain?.result?.subdomain || '')) workersSubdomain = domain.result.subdomain;
      if (worker) {
        const address = await call('GET', root + '/workers/scripts/' + scriptName + '/subdomain');
        subdomainEnabled = address?.result?.enabled === true;
      }
    } catch {
      // Observation of the address is best-effort; absence never authorizes deletion.
    }

    return Object.freeze({
      worker: Boolean(worker),
      widget: widget ? Object.freeze({ found: true, sitekey: widget.sitekey, name: widget.name }) : null,
      database: database ? Object.freeze({ found: true, id: database.uuid, name: database.name }) : null,
      schema,
      subdomainEnabled,
      workersSubdomain,
      workerUrl: worker && workersSubdomain
        ? 'https://' + scriptName + '.' + workersSubdomain + '.workers.dev'
        : null
    });
  }

  async function deleteFormWorker({ scriptName } = {}) {
    if (!SCRIPT.test(scriptName || '')) refuse('forms_resource_invalid');
    return deletePath(root + '/workers/scripts/' + scriptName);
  }

  async function deleteTurnstileWidget({ sitekey } = {}) {
    if (!SITEKEY.test(sitekey || '')) refuse('forms_resource_invalid');
    return deletePath(root + '/challenges/widgets/' + encodeURIComponent(sitekey));
  }

  async function deleteCustomerD1({ databaseId } = {}) {
    if (!UUID.test(databaseId || '')) refuse('forms_resource_invalid');
    return deletePath(root + '/d1/database/' + databaseId);
  }

  return Object.freeze({
    v: 1,
    observeFormsResources,
    deleteFormWorker,
    deleteTurnstileWidget,
    deleteCustomerD1,
    schemaSql: SCHEMA_TABLES_SQL
  });
}
