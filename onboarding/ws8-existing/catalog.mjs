// WS8 service descriptors for the existing toolkit adapters.
//
// Each descriptor points at one entry in the WS2 provisioning catalogue
// (`src/ws2-provisioning/services.mjs`) and adds only what WS8 owns: the
// feature-specific guards an owner must see before a write, and the live
// evidence a promotion needs. It never registers a new resource, operation or
// provider, and `assertCatalogAlignment()` fails the build if the WS2
// catalogue and this table drift apart.
import { getService } from '../../src/ws2-provisioning/index.mjs';
import { ExistingAdapterError } from './errors.mjs';

const refuse = code => { throw new ExistingAdapterError(code); };

/** Mutations an adapter for this feature must never perform. */
export const FORBIDDEN_MUTATIONS = Object.freeze({
  dns_records: 'No DNS record create, update or delete.',
  mx_records: 'No MX create, update or delete.',
  nameservers: 'No nameserver or registrar change.',
  email_routing_enablement: 'No Email Routing enablement or MX setup.',
  mailbox_hosting: 'No sending mailbox or mailbox hosting is created.',
  page_rules: 'No Page Rules, Bulk Redirects or zone rules.',
  existing_file_rewrite: 'No existing site file is replaced or rewritten.',
  access_application_write: 'No Cloudflare Access application is created or changed.'
});

const entry = ({
  id, ws2Service, resourceKey, label, provider, applyOperation, removeOperation,
  requires = [], forbidden = [], evidence = [], notes = [], mutates = true
}) => Object.freeze({
  id,
  ws2Service,
  resourceKey,
  label,
  provider,
  applyOperation,
  removeOperation,
  requires: Object.freeze([...requires]),
  forbidden: Object.freeze(forbidden.map(key => {
    if (!Object.hasOwn(FORBIDDEN_MUTATIONS, key)) refuse('unknown_forbidden_mutation');
    return Object.freeze({ key, reason: FORBIDDEN_MUTATIONS[key] });
  })),
  evidence: Object.freeze([...evidence]),
  notes: Object.freeze([...notes]),
  mutates
});

export const WS8_CATALOG = Object.freeze([
  entry({
    id: 'domain',
    ws2Service: 'domain',
    resourceKey: 'pages_domain',
    label: 'Custom domain',
    provider: 'cloudflare',
    applyOperation: 'cloudflare.pages.domain.attach',
    removeOperation: 'cloudflare.pages.domain.detach',
    requires: ['connection:cloudflare', 'scope:page.read', 'scope:page.write',
      'scope:zone.read', 'scope:dns.read', 'manual:dns-tls-completion'],
    forbidden: ['dns_records', 'mx_records', 'nameservers', 'mailbox_hosting'],
    evidence: ['hostname_active', 'served_commit_match', 'dns_untouched'],
    notes: ['Cloudflare Pages may create DNS records in a zone the owner controls; ' +
      'this adapter never calls a DNS endpoint and never claims it did.']
  }),
  entry({
    id: 'email_routing',
    ws2Service: 'email_routing',
    resourceKey: 'email_rule',
    label: 'Email forwarding',
    provider: 'cloudflare',
    applyOperation: 'cloudflare.email.routing.rule.create',
    removeOperation: 'cloudflare.email.routing.rule.delete',
    requires: ['service:domain', 'connection:cloudflare', 'scope:zone.read',
      'scope:dns.read', 'scope:email-routing-rule.read', 'scope:email-routing-rule.write',
      'scope:email-routing-address.read', 'manual:cloudflare-email-routing-enablement'],
    forbidden: ['dns_records', 'mx_records', 'nameservers', 'email_routing_enablement',
      'mailbox_hosting'],
    evidence: ['rule_recorded', 'mx_ready', 'destination_verified'],
    notes: ['Only the fixed contact@hostname rule is created. Forwarding is not a hosted ' +
      'sending mailbox and no message delivery is claimed without a received-message record.']
  }),
  entry({
    id: 'analytics',
    ws2Service: 'analytics',
    resourceKey: 'analytics_site',
    label: 'Visitor insights',
    provider: 'cloudflare',
    applyOperation: 'cloudflare.analytics.site.register',
    removeOperation: 'cloudflare.analytics.site.delete',
    requires: ['connection:cloudflare', 'scope:account-settings.write',
      'feature:web_analytics', 'manual:analytics-privacy-acknowledgement'],
    forbidden: ['dns_records', 'mx_records', 'nameservers'],
    evidence: ['tag_registered', 'beacon_observed', 'metrics_measured'],
    notes: ['A registered site or a project tag is configuration evidence. It is not proof ' +
      'that the beacon ran or that traffic was measured.']
  }),
  entry({
    id: 'redirects',
    ws2Service: 'redirects',
    resourceKey: 'redirects_file',
    label: 'Same-host redirects',
    provider: 'github',
    applyOperation: 'github.files.commit',
    removeOperation: null,
    requires: ['connection:github', 'scope:contents:write', 'scope:pull_requests:write'],
    forbidden: ['dns_records', 'mx_records', 'nameservers', 'page_rules', 'existing_file_rewrite'],
    evidence: ['files_published', 'redirect_301', 'served_commit_match'],
    notes: ['Redirects are published as one reviewed public/_redirects file through the existing ' +
      'atomic GitHub file path. An existing _redirects file is never replaced.']
  }),
  entry({
    id: 'seo',
    // SEO shares the redirects' reviewed site-files publication path; WS2
    // catalogues that resource under `redirects`.
    ws2Service: 'redirects',
    resourceKey: 'redirects_file',
    label: 'SEO starter files',
    provider: 'github',
    applyOperation: 'github.files.commit',
    removeOperation: null,
    requires: ['connection:github', 'scope:contents:write', 'scope:pull_requests:write'],
    forbidden: ['dns_records', 'mx_records', 'nameservers', 'page_rules', 'existing_file_rewrite'],
    evidence: ['files_published', 'served_commit_match'],
    notes: ['SEO adds only missing public/robots.txt and public/sitemap.xml files. It never ' +
      'edits an existing page and never rewrites a file it did not add.']
  }),
  entry({
    id: 'previews',
    ws2Service: 'previews',
    resourceKey: 'preview_policy',
    label: 'Preview access',
    provider: 'cloudflare',
    applyOperation: 'cloudflare.pages.preview_policy.verify',
    removeOperation: null,
    mutates: false,
    requires: ['connection:cloudflare', 'scope:page.read', 'manual:cloudflare-access-review'],
    forbidden: ['dns_records', 'mx_records', 'nameservers', 'access_application_write'],
    evidence: ['policy_scoped', 'access_protected'],
    notes: ['Previews are public by default. This adapter reads the project policy and never ' +
      'claims Access protection without verified Access evidence.']
  })
]);

export const WS8_SERVICE_IDS = Object.freeze(WS8_CATALOG.map(item => item.id));

export function findExistingService(id) {
  return WS8_CATALOG.find(item => item.id === id) ?? null;
}

export function getExistingService(id) {
  const found = findExistingService(id);
  if (!found) refuse('unknown_existing_service');
  return found;
}

/**
 * Prove every descriptor still matches the WS2 provisioning catalogue: same
 * resource key, same apply/remove operation ids and the same uninstall
 * disposition. This is the anti-drift check, not a second catalogue.
 */
export function assertCatalogAlignment() {
  for (const item of WS8_CATALOG) {
    const service = getService(item.ws2Service);
    const resource = service.resources.find(candidate => candidate.key === item.resourceKey);
    if (!resource) refuse('catalog_resource_missing');
    if ((resource.operations.apply ?? null) !== item.applyOperation)
      refuse('catalog_apply_operation_mismatch');
    if ((resource.operations.remove ?? null) !== item.removeOperation)
      refuse('catalog_remove_operation_mismatch');
    if ((resource.operations.remove ?? null) === null && item.removeOperation !== null)
      refuse('catalog_remove_operation_mismatch');
    if (item.mutates !== (service.mutates === true))
      refuse('catalog_mutation_flag_mismatch');
  }
  return Object.freeze({ ok: true, services: WS8_SERVICE_IDS.length });
}
