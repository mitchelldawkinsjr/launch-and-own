// Narrow provider boundary for observing and removing existing-toolkit
// resources. It is deliberately smaller than a provider client:
//
// - account- or zone-scoped exact paths only;
// - no DNS, MX, nameserver, registrar, mailbox, routing-enablement or Access
//   endpoint exists on this object at all;
// - `remove` deletes exactly the resource identity recorded by a receipt.
//
// Creation stays in the shipped Cloudflare extension provider. This module is
// only the observe/delete half that the existing provider does not expose.
import { ExistingAdapterError } from './errors.mjs';

const ACCOUNT = /^[a-f0-9]{32}$/i;
const ZONE = /^[a-f0-9]{32}$/i;
const SITE_TAG = /^[a-f0-9]{32}$/i;
const PROJECT = /^esp-[a-z0-9]+(?:-[a-z0-9]+)*-site$/;
const HOSTNAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)+$/i;
const RULE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const refuse = code => { throw new ExistingAdapterError(code); };
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';

function exactPage(data) {
  const info = data?.result_info;
  const list = data?.result;
  if (!Array.isArray(list) || list.length > 50) refuse('provider_malformed_response');
  if (info === undefined) return list; // single-page lists may omit pagination on a GET by id
  if (!Number.isSafeInteger(info.page) || info.page !== 1) refuse('provider_list_incomplete');
  if (info.total_pages !== undefined &&
      (!Number.isSafeInteger(info.total_pages) || info.total_pages !== 1))
    refuse('provider_list_incomplete');
  if (info.total_count !== undefined &&
      (!Number.isSafeInteger(info.total_count) || info.total_count !== list.length))
    refuse('provider_list_incomplete');
  return list;
}

/**
 * Validate the documented Email Routing rule shape. The account/zone list
 * response carries `zone.tag`; the zone-scoped single-rule GET does not, so the
 * zone is only required when the caller read the account list.
 */
function exactRule(rule, { zoneId, alias, destination, ruleId = null, requireZone = false }) {
  return Boolean(rule) && rule.enabled === true &&
    (ruleId === null || rule.id === ruleId) &&
    (requireZone ? rule.zone?.tag === zoneId : true) &&
    (rule.source === undefined || rule.source === 'api') &&
    Array.isArray(rule.matchers) && rule.matchers.length === 1 &&
    rule.matchers[0]?.type === 'literal' && rule.matchers[0]?.field === 'to' &&
    lower(rule.matchers[0]?.value) === lower(alias) &&
    Array.isArray(rule.actions) && rule.actions.length === 1 &&
    rule.actions[0]?.type === 'forward' &&
    Array.isArray(rule.actions[0]?.value) && rule.actions[0].value.length === 1 &&
    lower(rule.actions[0].value[0]) === lower(destination);
}

export function createExistingRemovalProvider({ accountId, request } = {}) {
  if (typeof accountId !== 'string' || !ACCOUNT.test(accountId) || typeof request !== 'function')
    refuse('removal_provider_required');
  const account = accountId.toLowerCase();
  const root = '/accounts/' + account;

  function exactPath(path) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.includes('..') ||
        !(path.startsWith(root + '/') || path.startsWith('/zones/')) ||
        /\/dns_records|\/dns\/|nameserver|registrar|\/email\/routing\/dns/i.test(path))
      refuse('provider_path_forbidden');
    return path;
  }

  async function call(method, path, { allow404 = false } = {}) {
    let data;
    try {
      data = await request({ method, path: exactPath(path) });
    } catch (error) {
      throw new ExistingAdapterError(error?.code || 'provider_temporarily_unavailable');
    }
    if (data === null && allow404) return null;
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.success !== true)
      refuse('provider_malformed_response');
    return data;
  }

  const projectPath = projectName => {
    if (!PROJECT.test(projectName || '')) refuse('owned_project_required');
    return root + '/pages/projects/' + encodeURIComponent(projectName);
  };
  const hostname = value => {
    if (typeof value !== 'string' || !HOSTNAME.test(value)) refuse('valid_hostname_required');
    return value.toLowerCase();
  };
  const zoneId = value => {
    if (typeof value !== 'string' || !ZONE.test(value)) refuse('owned_zone_required');
    return value.toLowerCase();
  };
  const ruleId = value => {
    if (typeof value !== 'string' || !RULE_ID.test(value)) refuse('email_rule_identity_required');
    return value;
  };
  const siteTag = value => {
    if (typeof value !== 'string' || !SITE_TAG.test(value)) refuse('analytics_site_identity_required');
    return value.toLowerCase();
  };

  async function readPagesProject({ projectName } = {}) {
    const data = await call('GET', projectPath(projectName));
    const project = data.result;
    if (!project || project.name !== projectName) refuse('provider_resource_mismatch');
    return project;
  }

  async function observePagesDomain({ projectName, hostname: host } = {}) {
    const name = hostname(host);
    const data = await call('GET', projectPath(projectName) + '/domains/' +
      encodeURIComponent(name), { allow404: true });
    if (!data) return null;
    const domain = data.result;
    if (!domain || lower(domain.name) !== name) refuse('provider_resource_mismatch');
    return Object.freeze({ found: true, name, status: domain.status ?? 'unknown' });
  }

  async function deletePagesDomain({ projectName, hostname: host } = {}) {
    const name = hostname(host);
    await call('DELETE', projectPath(projectName) + '/domains/' + encodeURIComponent(name));
    return Object.freeze({ deleted: true });
  }

  async function listEmailRules({ zoneId: zone, alias, destination } = {}) {
    const ownedZone = zoneId(zone);
    if (typeof alias !== 'string' || typeof destination !== 'string')
      refuse('email_rule_identity_required');
    const data = await call('GET', root + '/email/routing/rules?page=1&per_page=50');
    const matches = exactPage(data).filter(rule =>
      Array.isArray(rule?.matchers) &&
      rule.matchers.some(matcher => matcher?.type === 'literal' && matcher.field === 'to' &&
        lower(matcher.value) === lower(alias)));
    // The account list can contain unrelated zones. An exact alias in another
    // zone is a conflict, never an authorized match for this zone.
    if (matches.length > 1 || matches.some(rule => rule?.zone?.tag !== ownedZone))
      refuse('email_rule_identity_changed');
    return matches[0] ?? null;
  }

  async function observeEmailRule({ zoneId: zone, ruleId: id, alias, destination } = {}) {
    const ownedZone = zoneId(zone);
    let rule;
    if (id) {
      // Cloudflare documents the single-rule GET at the zone path. The
      // zone-scoped response has no `zone` object, so validate the documented
      // shape and the exact stored id instead.
      const data = await call('GET', '/zones/' + ownedZone + '/email/routing/rules/' + ruleId(id),
        { allow404: true });
      rule = data?.result ?? null;
      if (!rule) return null;
      if (!exactRule(rule, {
        zoneId: ownedZone, ruleId: ruleId(id), alias, destination, requireZone: false
      })) refuse('email_rule_identity_changed');
    } else {
      rule = await listEmailRules({ zoneId: ownedZone, alias, destination });
      if (!rule) return null;
      if (!exactRule(rule, {
        zoneId: ownedZone, alias, destination, requireZone: true
      })) refuse('email_rule_identity_changed');
    }
    return Object.freeze({
      found: true,
      ruleId: rule.id ?? id ?? null,
      zoneId: ownedZone,
      alias: lower(alias),
      destination: lower(destination)
    });
  }

  async function deleteEmailRule({ zoneId: zone, ruleId: id } = {}) {
    const ownedZone = zoneId(zone);
    await call('DELETE', '/zones/' + ownedZone + '/email/routing/rules/' + ruleId(id));
    return Object.freeze({ deleted: true });
  }

  async function listAnalyticsSites({ hostname: host } = {}) {
    const name = hostname(host);
    const data = await call('GET', root + '/rum/site_info/list?per_page=100');
    const sites = (Array.isArray(data.result) ? data.result : [])
      .filter(site => lower(site?.host ?? site?.ruleset?.zone_name) === name);
    if (sites.length > 1) refuse('analytics_site_identity_changed');
    return sites[0] ?? null;
  }

  async function observeAnalyticsSite({ siteTag: tag, hostname: host } = {}) {
    const name = hostname(host);
    const data = await call('GET', root + '/rum/site_info/' + siteTag(tag), { allow404: true });
    const site = data?.result ?? null;
    if (!site) return null;
    if (lower(site.host ?? site.ruleset?.zone_name) !== name)
      refuse('analytics_site_identity_changed');
    return Object.freeze({ found: true, siteTag: lower(tag), hostname: name });
  }

  async function deleteAnalyticsSite({ siteTag: tag } = {}) {
    await call('DELETE', root + '/rum/site_info/' + siteTag(tag));
    return Object.freeze({ deleted: true });
  }

  return Object.freeze({
    v: 1,
    accountId: account,
    readPagesProject,
    observePagesDomain,
    deletePagesDomain,
    listEmailRules,
    observeEmailRule,
    deleteEmailRule,
    listAnalyticsSites,
    observeAnalyticsSite,
    deleteAnalyticsSite
  });
}

/**
 * The boundary must never grow a DNS, MX, nameserver, mailbox or Access write.
 * Tests call this so a future edit that adds one fails loudly.
 */
export function assertNoForbiddenProviderSurface(provider) {
  const forbidden = /dns|mx|nameserver|registrar|mailbox|imap|smtp|sending|access_(?:app|policy|group)/i;
  for (const name of Object.keys(provider ?? {})) {
    if (forbidden.test(name)) refuse('forbidden_provider_surface');
  }
  return true;
}
