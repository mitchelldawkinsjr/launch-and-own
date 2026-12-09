// Exact, owner-readable mutation lists for the existing toolkit adapters.
//
// A review shows these steps before anything runs. The runtime never dispatches
// from this table: the shipped `consumeStoredToolkitApproval` path (or the
// existing site-files publisher) performs the writes through the provider's own
// allowlist. This module exists so the owner sees the same method, path and body
// that the existing code will use, and so a test can prove the adapter's review
// contains no DNS, MX, nameserver, mailbox or Access write.
import { ExistingAdapterError } from './errors.mjs';
import { FORBIDDEN_MUTATIONS } from './catalog.mjs';

const refuse = code => { throw new ExistingAdapterError(code); };

const step = ({ key, label, method, path, body = null, deferred = false, secret = false,
  destructive = false, note = null }) => Object.freeze({
  key, label, method, path, body, deferred, secret, destructive, note
});

const pageProject = (accountId, projectName) =>
  '/accounts/' + accountId + '/pages/projects/' + encodeURIComponent(projectName);

export function domainSteps({ accountId, projectName, hostname }) {
  return Object.freeze([
    step({
      key: 'attach_pages_domain',
      label: 'Attach ' + hostname + ' to the owned Pages project',
      method: 'POST',
      path: pageProject(accountId, projectName) + '/domains',
      body: Object.freeze({ name: hostname }),
      note: 'Reads the domain first; re-attaching the same hostname is a reuse, not a second domain.'
    }),
    step({
      key: 'dns_tls_completion',
      label: 'Complete DNS/TLS in the owner zone or registrar',
      method: 'MANUAL',
      path: 'cloudflare-or-registrar:' + hostname,
      note: 'Owner action. This adapter has no DNS or nameserver endpoint.'
    })
  ]);
}

export function domainRemovalSteps({ accountId, projectName, hostname }) {
  return Object.freeze([
    step({
      key: 'detach_pages_domain',
      label: 'Detach ' + hostname + ' from the owned Pages project',
      method: 'DELETE',
      path: pageProject(accountId, projectName) + '/domains/' + encodeURIComponent(hostname),
      destructive: true,
      note: 'Detaches only the recorded hostname. DNS records and the zone stay with the owner.'
    })
  ]);
}

export function emailSteps({ accountId, zoneId, hostname, mailbox }) {
  return Object.freeze([
    step({
      key: 'create_email_rule',
      label: 'Create the fixed contact@' + hostname + ' forwarding rule',
      method: 'POST',
      path: '/zones/' + zoneId + '/email/routing/rules',
      body: Object.freeze({
        enabled: true,
        source: 'api',
        matchers: Object.freeze([Object.freeze({ type: 'literal', field: 'to', value: 'contact@' + hostname })]),
        actions: Object.freeze([Object.freeze({ type: 'forward', value: Object.freeze([mailbox]) })])
      }),
      note: 'Only the fixed contact alias is created. MX, routing enablement and the destination ' +
        'mailbox stay with the owner. This is not mailbox hosting and no delivery is claimed.'
    }),
    step({
      key: 'email_routing_enablement',
      label: 'Enable Email Routing, MX records and destination verification in Cloudflare',
      method: 'MANUAL',
      path: 'cloudflare-email-routing:' + hostname,
      note: 'Owner action. The adapter reads this evidence and never writes MX or enables routing.'
    })
  ]);
}

export function emailRemovalSteps({ accountId, zoneId, alias }) {
  return Object.freeze([
    step({
      key: 'delete_email_rule',
      label: 'Delete only the recorded forwarding rule for ' + alias,
      method: 'DELETE',
      path: '/zones/' + zoneId + '/email/routing/rules/{ruleId}',
      destructive: true,
      note: 'The rule id comes from the applied receipt. MX records, Email Routing enablement, ' +
        'the zone and the destination mailbox are retained.'
    })
  ]);
}

export function analyticsSteps({ accountId, projectName, hostname }) {
  return Object.freeze([
    step({
      key: 'register_analytics_site',
      label: 'Register the Web Analytics site for ' + hostname,
      method: 'POST',
      path: '/accounts/' + accountId + '/rum/site_info',
      body: Object.freeze({ host: hostname, auto_install: false })
    }),
    step({
      key: 'enable_pages_beacon',
      label: 'Set the Web Analytics tag and token on the owned Pages project',
      method: 'PATCH',
      path: pageProject(accountId, projectName),
      deferred: true,
      note: 'The tag and token are read from the provider response. They never appear in the ' +
        'review, the receipt or this file, and the adapter never claims the beacon is live.'
    }),
    step({
      key: 'analytics_privacy_acknowledgement',
      label: 'Owner acknowledges aggregate traffic data in their Cloudflare account',
      method: 'MANUAL',
      path: 'cloudflare-web-analytics:' + hostname
    })
  ]);
}

export function analyticsRemovalSteps({ accountId, hostname }) {
  return Object.freeze([
    step({
      key: 'delete_analytics_site',
      label: 'Delete the recorded Web Analytics site for ' + hostname,
      method: 'DELETE',
      path: '/accounts/' + accountId + '/rum/site_info/{siteTag}',
      destructive: true,
      note: 'Stops collection for the recorded hostname. Aggregate history follows Cloudflare retention.'
    })
  ]);
}

export function previewSteps({ accountId, projectName }) {
  return Object.freeze([
    step({
      key: 'read_preview_policy',
      label: 'Read the preview build policy of the owned Pages project',
      method: 'GET',
      path: pageProject(accountId, projectName),
      note: 'Read-only. This adapter does not change the setting and never returns a preview URL.'
    }),
    step({
      key: 'cloudflare_access_review',
      label: 'Review Cloudflare Access before any private preview is promised',
      method: 'MANUAL',
      path: 'cloudflare-access:' + projectName,
      note: 'Owner action. No Access application is created, changed or claimed as protection.'
    })
  ]);
}

export function publicationSteps({ kind, owner, repository, baseBranch, files, merge }) {
  const steps = [step({
    key: 'open_files_pull_request',
    label: 'Open one reviewed pull request that only adds new files',
    method: 'POST',
    path: '/repos/' + owner + '/' + repository + '/pulls',
    body: Object.freeze({
      base: baseBranch,
      files: Object.freeze(files.map(file => Object.freeze({
        path: file.path, sha256: file.sha256, bytes: file.bytes
      })))
    }),
    note: kind === 'redirects'
      ? 'A same-host public/_redirects file only. An existing file is refused, not replaced.'
      : 'Only missing public/robots.txt and public/sitemap.xml. Existing pages are never edited.'
  })];
  if (merge) steps.push(step({
    key: 'merge_files_pull_request',
    label: 'Merge the exact reviewed pull request',
    method: 'PUT',
    path: '/repos/' + owner + '/' + repository + '/pulls/{number}/merge',
    note: 'Only the head commit whose tree adds exactly the reviewed files is merged.'
  }));
  return Object.freeze(steps);
}

const MUTATION_PATTERNS = Object.freeze({
  dns_records: /\/dns_records|\/dns\//i,
  mx_records: /(?:^|[^a-z])mx(?:[^a-z]|$)/i,
  nameservers: /nameserver|\/ns\b|registrar/i,
  email_routing_enablement: /\/email\/routing(?:\?|$)?$/i,
  mailbox_hosting: /mailbox|imap|smtp|sending/i,
  page_rules: /page_rules|bulk_redirects|rulesets/i,
  existing_file_rewrite: /PUT\s+.*public\/|overwrite/i,
  access_application_write: /\/access\/(?:apps|policies|groups)/i
});

/**
 * Assert a review's steps contain no mutation the feature forbids. `MANUAL` and
 * `GET` steps are exempt because they write nothing; the check is about a
 * provider mutation that slipped into the adapter's own plan.
 */
export function assertNoForbiddenMutations(steps, forbidden = []) {
  if (!Array.isArray(steps)) refuse('mutation_review_required');
  for (const entry of steps) {
    if (!entry || typeof entry.path !== 'string' || typeof entry.method !== 'string')
      refuse('mutation_review_required');
    if (entry.method === 'GET' || entry.method === 'MANUAL') continue;
    for (const item of forbidden) {
      if (!Object.hasOwn(FORBIDDEN_MUTATIONS, item.key)) refuse('unknown_forbidden_mutation');
      const pattern = MUTATION_PATTERNS[item.key];
      if (pattern && (pattern.test(entry.path) || pattern.test(entry.label)))
        refuse('forbidden_mutation_' + item.key, { step: entry.key });
    }
  }
  return steps;
}
