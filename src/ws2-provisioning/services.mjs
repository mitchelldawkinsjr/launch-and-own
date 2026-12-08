// The versioned service catalogue for the provisioning contract.
//
// Every entry describes one optional surface that already exists in the
// repository (WS1 baseline). A manifest can select resources and supply typed
// values, but the provider, resource kind, operation, ownership, dependencies
// and deletion policy are fixed here. This is the boundary that stops a manifest
// from becoming a general-purpose provider client.
//
// Ownership vocabulary:
// - customer: created in the owner's GitHub/Cloudflare account and owned by them
// - launch-and-own: created by this product for the owner; never a data store
// - external: the owner creates it in a provider dashboard; we only guide it
//
// Uninstall disposition:
// - delete: the adapter has a registered delete operation
// - retain: the owner keeps the resource (history, site code, or provider account)
// - manual: an owner dashboard action, listed with a stable step id
// - cascade: removed only with the resource named by cascadeWith

import { getOperation } from './operations.mjs';
import { fail } from './errors.mjs';
import { deepFreeze } from './canonical.mjs';

export const SERVICE_CATALOG_VERSION = 1;

const connection = provider => Object.freeze({ kind: 'connection', provider });
const scopes = (provider, values, mode = 'all') =>
  Object.freeze({ kind: 'scope', provider, values: Object.freeze([...values]), mode });
const feature = (provider, value) => Object.freeze({ kind: 'feature', provider, value });
const manual = (id, description) => Object.freeze({ kind: 'manual', id, description });

const GITHUB = 'github';
const CLOUDFLARE = 'cloudflare';

const GITHUB_BASE = Object.freeze([
  connection(GITHUB),
  scopes(GITHUB, ['contents:write'])
]);
const CLOUDFLARE_BASE = Object.freeze([connection(CLOUDFLARE)]);
const PAGES_SCOPES = scopes(CLOUDFLARE, ['page.read', 'page.write']);
const CONTENT_SCOPES = scopes(GITHUB, ['contents:write']);

function resource({
  key, kind, provider, logicalName, nameTemplate, operations,
  dependsOn = [], identityParams = [], requires = [], ownership = 'customer',
  optional = false, manual: isManual = false, uninstall
}) {
  return Object.freeze({
    key,
    kind,
    provider,
    logicalName,
    nameTemplate,
    operations: Object.freeze({ ...operations }),
    dependsOn: Object.freeze([...dependsOn]),
    identityParams: Object.freeze([...identityParams]),
    requires: Object.freeze([...requires]),
    ownership,
    optional,
    manual: isManual,
    uninstall: Object.freeze({ ...uninstall })
  });
}

const service = input => Object.freeze({
  v: SERVICE_CATALOG_VERSION,
  ...input,
  dependsOn: Object.freeze([...input.dependsOn]),
  requires: Object.freeze([...input.requires]),
  resources: Object.freeze([...input.resources]),
  factPolicy: Object.freeze({
    ...input.factPolicy,
    dataClassifications: Object.freeze([...input.factPolicy.dataClassifications]),
    deletionPlans: Object.freeze([...input.factPolicy.deletionPlans]),
    costReview: Object.freeze([...input.factPolicy.costReview]),
    privacyReviewed: Object.freeze([...input.factPolicy.privacyReviewed]),
    retentionDays: Object.freeze({ ...input.factPolicy.retentionDays })
  }),
  uninstallContract: Object.freeze({ ...input.uninstallContract })
});

const ZIP = service({
  id: 'zip_launch',
  v: SERVICE_CATALOG_VERSION,
  label: 'ZIP launch',
  summary: 'Private GitHub repository, one atomic file commit, a connected Pages project and optional Web Analytics.',
  baselineServiceId: 'zip_launch',
  dependsOn: [],
  mutates: true,
  requires: [
    connection(GITHUB),
    connection(CLOUDFLARE),
    scopes(GITHUB, ['repository_creation:write', 'administration:write'], 'any'),
    PAGES_SCOPES,
    scopes(CLOUDFLARE, ['account-settings.write'])
  ],
  factPolicy: {
    dataClassifications: ['none'],
    retentionDays: { min: 0, max: 0 },
    deletionPlans: ['none'],
    costReview: ['not_required'],
    privacyReviewed: [false]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'The owner keeps the repository and git history. Removing the Pages project is optional and explicit.'
  },
  resources: [
    resource({
      key: 'repository', kind: 'github-repository', provider: GITHUB,
      logicalName: 'site-repository', nameTemplate: 'repository',
      operations: { apply: 'github.repository.create', remove: null },
      requires: [scopes(GITHUB, ['repository_creation:write', 'administration:write'], 'any')],
      uninstall: {
        disposition: 'retain',
        reason: 'The repository and its history belong to the owner; deleting it is an owner GitHub action.'
      }
    }),
    resource({
      key: 'files', kind: 'github-files', provider: GITHUB,
      logicalName: 'site-files', nameTemplate: 'site-files',
      operations: { apply: 'github.files.commit', remove: null },
      dependsOn: ['repository'],
      identityParams: ['branch'],
      requires: [CONTENT_SCOPES],
      uninstall: {
        disposition: 'retain',
        reason: 'Git history is retained; an update or revert is a new commit, never a rewrite.'
      }
    }),
    resource({
      key: 'pages_project', kind: 'pages-project', provider: CLOUDFLARE,
      logicalName: 'site-pages-project', nameTemplate: 'pages-project',
      operations: {
        apply: 'cloudflare.pages.project.create',
        remove: 'cloudflare.pages.project.delete'
      },
      dependsOn: ['repository', 'files'],
      requires: [PAGES_SCOPES, connection(GITHUB)],
      uninstall: {
        disposition: 'delete',
        reason: 'Removes hosting for the approved site without touching the repository.'
      }
    }),
    resource({
      key: 'analytics_site', kind: 'analytics-site', provider: CLOUDFLARE,
      logicalName: 'site-analytics', nameTemplate: 'analytics-site',
      operations: {
        apply: 'cloudflare.analytics.site.register',
        remove: 'cloudflare.analytics.site.delete'
      },
      dependsOn: ['pages_project'],
      optional: true,
      requires: [
        scopes(CLOUDFLARE, ['account-settings.write']),
        feature(CLOUDFLARE, 'web_analytics')
      ],
      uninstall: {
        disposition: 'delete',
        reason: 'Stops collecting visitor insights when the owner removes the site from Launch & Own.'
      }
    })
  ]
});

const FORMS = service({
  id: 'forms',
  v: SERVICE_CATALOG_VERSION,
  label: 'Contact forms',
  summary: 'Turnstile widget, dedicated customer D1, reviewed schema, form Worker and one reviewed site connection.',
  baselineServiceId: 'forms',
  dependsOn: ['zip_launch'],
  mutates: true,
  requires: [
    connection(CLOUDFLARE),
    connection(GITHUB),
    scopes(CLOUDFLARE, ['d1.write', 'workers-scripts.admin']),
    CONTENT_SCOPES,
    manual('forms-cost-privacy-acknowledgement',
      'Confirm the form limits, customer-owned data retention and privacy terms.')
  ],
  factPolicy: {
    dataClassifications: ['personal'],
    retentionDays: { min: 1, max: 365 },
    deletionPlans: ['time-bound'],
    costReview: ['reviewed'],
    privacyReviewed: [true]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'Submissions stay in the customer D1 unless the owner explicitly acknowledges data deletion.'
  },
  resources: [
    resource({
      key: 'turnstile_widget', kind: 'turnstile-widget', provider: CLOUDFLARE,
      logicalName: 'forms-widget', nameTemplate: 'forms-widget',
      operations: {
        apply: 'cloudflare.turnstile.widget.create',
        remove: 'cloudflare.turnstile.widget.delete'
      },
      requires: [scopes(CLOUDFLARE, ['account-settings.write'])],
      uninstall: { disposition: 'delete', reason: 'Removes the widget after the Worker is gone.' }
    }),
    resource({
      key: 'database', kind: 'd1-database', provider: CLOUDFLARE,
      logicalName: 'forms-database', nameTemplate: 'forms-database',
      operations: {
        apply: 'cloudflare.d1.database.create',
        remove: 'cloudflare.d1.database.delete'
      },
      requires: [scopes(CLOUDFLARE, ['d1.write'])],
      uninstall: {
        disposition: 'delete',
        requiresDataDeletionAcknowledgement: true,
        reason: 'The customer D1 holds submissions. Deletion needs an explicit owner acknowledgement; otherwise it is retained.'
      }
    }),
    resource({
      key: 'schema', kind: 'd1-schema', provider: CLOUDFLARE,
      logicalName: 'forms-schema', nameTemplate: 'forms-schema',
      operations: { apply: 'cloudflare.d1.schema.apply', remove: null },
      dependsOn: ['database'],
      uninstall: { disposition: 'cascade', cascadeWith: 'database', reason: 'The schema disappears with its database.' }
    }),
    resource({
      key: 'worker', kind: 'worker-script', provider: CLOUDFLARE,
      logicalName: 'forms-worker', nameTemplate: 'forms-worker',
      operations: {
        apply: 'cloudflare.workers.script.upload',
        remove: 'cloudflare.workers.script.delete'
      },
      dependsOn: ['database', 'schema', 'turnstile_widget'],
      requires: [scopes(CLOUDFLARE, ['workers-scripts.admin'])],
      uninstall: { disposition: 'delete', reason: 'Stops form acceptance after the site connection is gone.' }
    }),
    resource({
      key: 'site_connection', kind: 'github-files', provider: GITHUB,
      logicalName: 'forms-site-connection', nameTemplate: 'forms-site-connection',
      operations: { apply: 'github.files.commit', remove: null },
      dependsOn: ['worker'],
      identityParams: ['branch'],
      requires: [CONTENT_SCOPES],
      uninstall: {
        disposition: 'retain',
        reason: 'The site form change is owner code; removing it is a new reviewed commit.'
      }
    })
  ]
});

const DOMAIN = service({
  id: 'domain',
  v: SERVICE_CATALOG_VERSION,
  label: 'Custom domain attachment',
  summary: 'Attach exactly one reviewed hostname to the verified Pages project; DNS/TLS completion stays owner-managed.',
  baselineServiceId: 'domain',
  dependsOn: ['zip_launch'],
  mutates: true,
  requires: [
    connection(CLOUDFLARE),
    PAGES_SCOPES,
    scopes(CLOUDFLARE, ['zone.read', 'dns.read']),
    manual('dns-tls-completion', 'Complete DNS/TLS in the owner zone or registrar.')
  ],
  factPolicy: {
    dataClassifications: ['none'],
    retentionDays: { min: 0, max: 0 },
    deletionPlans: ['none'],
    costReview: ['not_required'],
    privacyReviewed: [false]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'Detaching the hostname never deletes DNS records or the zone.'
  },
  resources: [
    resource({
      key: 'pages_domain', kind: 'pages-domain', provider: CLOUDFLARE,
      logicalName: 'custom-hostname', nameTemplate: 'pages-domain',
      operations: {
        apply: 'cloudflare.pages.domain.attach',
        remove: 'cloudflare.pages.domain.detach'
      },
      identityParams: ['hostname'],
      requires: [PAGES_SCOPES],
      uninstall: { disposition: 'delete', reason: 'Detaches only the recorded hostname from the recorded project.' }
    })
  ]
});

const REDIRECTS = service({
  id: 'redirects',
  v: SERVICE_CATALOG_VERSION,
  label: 'Same-host redirects',
  summary: 'One reviewed public/_redirects file published through the atomic GitHub file path.',
  baselineServiceId: 'redirects',
  dependsOn: ['zip_launch'],
  mutates: true,
  requires: [connection(GITHUB), CONTENT_SCOPES],
  factPolicy: {
    dataClassifications: ['none'],
    retentionDays: { min: 0, max: 0 },
    deletionPlans: ['none'],
    costReview: ['not_required'],
    privacyReviewed: [false]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'Published files are history; removal is a new reviewed commit.'
  },
  resources: [
    resource({
      key: 'redirects_file', kind: 'github-files', provider: GITHUB,
      logicalName: 'redirects-file', nameTemplate: 'redirects-file',
      operations: { apply: 'github.files.commit', remove: null },
      identityParams: ['branch'],
      requires: [CONTENT_SCOPES],
      uninstall: { disposition: 'retain', reason: 'The published file stays in git history.' }
    })
  ]
});

const EMAIL_ROUTING = service({
  id: 'email_routing',
  v: SERVICE_CATALOG_VERSION,
  label: 'Email forwarding',
  summary: 'One fixed contact@hostname forwarding rule to a verified destination; MX and routing enablement stay owner-managed.',
  baselineServiceId: 'email_routing',
  dependsOn: ['domain'],
  mutates: true,
  requires: [
    connection(CLOUDFLARE),
    scopes(CLOUDFLARE, ['zone.read', 'dns.read', 'email-routing-rule.write',
      'email-routing-address.read', 'email-routing-rule.read']),
    manual('cloudflare-email-routing-enablement',
      'Enable Email Routing, MX records and destination verification in Cloudflare.')
  ],
  factPolicy: {
    dataClassifications: ['none'],
    retentionDays: { min: 0, max: 0 },
    deletionPlans: ['none'],
    costReview: ['not_required'],
    privacyReviewed: [false]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'Only the Launch & Own forwarding rule is deleted; MX, routing and the destination mailbox stay with the owner.'
  },
  resources: [
    resource({
      key: 'email_rule', kind: 'email-rule', provider: CLOUDFLARE,
      logicalName: 'contact-forwarding-rule', nameTemplate: 'email-rule',
      operations: {
        apply: 'cloudflare.email.routing.rule.create',
        remove: 'cloudflare.email.routing.rule.delete'
      },
      identityParams: ['hostname'],
      requires: [scopes(CLOUDFLARE, ['email-routing-rule.write'])],
      uninstall: { disposition: 'delete', reason: 'Deletes exactly the recorded contact@hostname rule.' }
    })
  ]
});

const ANALYTICS = service({
  id: 'analytics',
  v: SERVICE_CATALOG_VERSION,
  label: 'Visitor insights',
  summary: 'Register or review one Cloudflare Web Analytics site for the verified project hostname.',
  baselineServiceId: 'analytics',
  dependsOn: ['zip_launch'],
  mutates: true,
  requires: [
    connection(CLOUDFLARE),
    scopes(CLOUDFLARE, ['account-settings.write']),
    feature(CLOUDFLARE, 'web_analytics'),
    manual('analytics-privacy-acknowledgement',
      'Acknowledge that visitor insights collect aggregate traffic data in the owner Cloudflare account.')
  ],
  factPolicy: {
    dataClassifications: ['public'],
    retentionDays: { min: 0, max: 0 },
    deletionPlans: ['none'],
    costReview: ['not_required'],
    privacyReviewed: [true]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'Deleting the analytics site stops collection; existing aggregate data follows Cloudflare retention.'
  },
  resources: [
    resource({
      key: 'analytics_site', kind: 'analytics-site', provider: CLOUDFLARE,
      logicalName: 'site-analytics', nameTemplate: 'analytics-site',
      operations: {
        apply: 'cloudflare.analytics.site.register',
        remove: 'cloudflare.analytics.site.delete'
      },
      identityParams: ['hostname'],
      requires: [feature(CLOUDFLARE, 'web_analytics')],
      uninstall: { disposition: 'delete', reason: 'Stops collection for the recorded hostname.' }
    })
  ]
});

const PREVIEWS = service({
  id: 'previews',
  v: SERVICE_CATALOG_VERSION,
  label: 'Update previews',
  summary: 'Read-only verification of the project preview policy; Cloudflare Access protection remains an activation dependency.',
  baselineServiceId: 'previews',
  dependsOn: ['zip_launch'],
  mutates: false,
  requires: [
    connection(CLOUDFLARE),
    scopes(CLOUDFLARE, ['page.read']),
    manual('cloudflare-access-review',
      'Review and configure Cloudflare Access before private previews are promised.')
  ],
  factPolicy: {
    dataClassifications: ['none'],
    retentionDays: { min: 0, max: 0 },
    deletionPlans: ['none'],
    costReview: ['not_required'],
    privacyReviewed: [false]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'This service stores a request and verifies policy; it creates no preview resources to remove.'
  },
  resources: [
    resource({
      key: 'preview_policy', kind: 'pages-preview-policy', provider: CLOUDFLARE,
      logicalName: 'preview-policy', nameTemplate: 'preview-policy',
      operations: { apply: 'cloudflare.pages.preview_policy.verify', remove: null },
      requires: [scopes(CLOUDFLARE, ['page.read'])],
      uninstall: { disposition: 'retain', reason: 'A read-only policy verification has nothing to delete.' }
    })
  ]
});

const ASSISTANT = service({
  id: 'assistant',
  v: SERVICE_CATALOG_VERSION,
  label: 'Customer-owned assistant',
  summary: 'Private assistant repository, customer D1 and Worker; Access and the private GitHub App stay owner-created and owner-held.',
  baselineServiceId: 'assistant',
  dependsOn: ['zip_launch'],
  mutates: true,
  requires: [
    connection(GITHUB),
    connection(CLOUDFLARE),
    scopes(GITHUB, ['repository_creation:write', 'administration:write'], 'any'),
    scopes(CLOUDFLARE, ['d1.write', 'workers-scripts.admin', 'ai.write']),
    manual('assistant-access-application',
      'Create the Cloudflare Access application and record its team domain, AUD and owner subject.'),
    manual('assistant-github-app',
      'Create a private GitHub App, keep its key in the customer Worker and install it on the website repository only.')
  ],
  factPolicy: {
    dataClassifications: ['private'],
    retentionDays: { min: 1, max: 365 },
    deletionPlans: ['owner-delete', 'time-bound'],
    costReview: ['reviewed'],
    privacyReviewed: [true]
  },
  uninstallContract: {
    owner: 'customer',
    defaultDataDisposition: 'retain',
    credentialsTouched: false,
    note: 'The assistant key stays in the customer Worker. Uninstall lists the owner dashboard actions and never reads a credential.'
  },
  resources: [
    resource({
      key: 'repository', kind: 'github-repository', provider: GITHUB,
      logicalName: 'assistant-repository', nameTemplate: 'assistant-repository',
      operations: { apply: 'github.repository.create', remove: null },
      requires: [scopes(GITHUB, ['repository_creation:write', 'administration:write'], 'any')],
      uninstall: { disposition: 'retain', reason: 'The owner keeps the assistant repository and history.' }
    }),
    resource({
      key: 'database', kind: 'd1-database', provider: CLOUDFLARE,
      logicalName: 'assistant-database', nameTemplate: 'assistant-database',
      operations: {
        apply: 'cloudflare.d1.database.create',
        remove: 'cloudflare.d1.database.delete'
      },
      requires: [scopes(CLOUDFLARE, ['d1.write'])],
      uninstall: {
        disposition: 'delete',
        requiresDataDeletionAcknowledgement: true,
        reason: 'Conversation history is private data; deleting it needs an explicit owner acknowledgement.'
      }
    }),
    resource({
      key: 'worker', kind: 'worker-script', provider: CLOUDFLARE,
      logicalName: 'assistant-worker', nameTemplate: 'assistant-worker',
      operations: {
        apply: 'cloudflare.workers.script.upload',
        remove: 'cloudflare.workers.script.delete'
      },
      dependsOn: ['database'],
      requires: [scopes(CLOUDFLARE, ['workers-scripts.admin', 'ai.write'])],
      uninstall: { disposition: 'delete', reason: 'Stops the assistant Worker after its D1 decision is recorded.' }
    }),
    resource({
      key: 'github_app', kind: 'external-github-app', provider: GITHUB,
      logicalName: 'assistant-github-app', nameTemplate: 'assistant-github-app',
      operations: { apply: null, remove: null },
      manual: true,
      ownership: 'external',
      requires: [manual('assistant-github-app', 'Create and install the private GitHub App in the owner account.')],
      uninstall: {
        disposition: 'manual',
        manualStep: 'assistant-github-app',
        reason: 'The private key and installation belong to the owner and are never read by Launch & Own.'
      }
    }),
    resource({
      key: 'access_application', kind: 'external-access-application', provider: CLOUDFLARE,
      logicalName: 'assistant-access-application', nameTemplate: 'assistant-access-application',
      operations: { apply: null, remove: null },
      manual: true,
      ownership: 'external',
      requires: [manual('assistant-access-application', 'Create the Access application in the owner Cloudflare account.')],
      uninstall: {
        disposition: 'manual',
        manualStep: 'assistant-access-application',
        reason: 'The owner creates and removes the Access application.'
      }
    })
  ]
});

export const SERVICES = Object.freeze([
  ZIP, FORMS, DOMAIN, REDIRECTS, EMAIL_ROUTING, ANALYTICS, PREVIEWS, ASSISTANT
]);

export const SERVICE_IDS = Object.freeze(SERVICES.map(entry => entry.id));

export function getService(id) {
  const entry = SERVICES.find(service => service.id === id);
  if (!entry) fail('unknown_service', 'Unknown provisioning service: ' + String(id));
  return entry;
}

export function findService(id) {
  return SERVICES.find(service => service.id === id) ?? null;
}

export function resourceByKey(serviceId, key) {
  const entry = getService(serviceId);
  const found = entry.resources.find(resource => resource.key === key);
  if (!found) fail('unknown_resource', 'Service ' + serviceId + ' has no resource ' + String(key));
  return found;
}

export function serviceDependencies(serviceId) {
  return getService(serviceId).dependsOn;
}

export function manualRequirements(serviceId) {
  const entry = getService(serviceId);
  const collected = new Map();
  for (const requirement of entry.requires) {
    if (requirement.kind === 'manual') collected.set(requirement.id, requirement.description);
  }
  for (const item of entry.resources) {
    for (const requirement of item.requires) {
      if (requirement.kind === 'manual') collected.set(requirement.id, requirement.description);
    }
  }
  return Object.freeze([...collected.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, description]) => Object.freeze({ id, description })));
}

// The catalog is code, so a malformed entry must fail loudly in tests rather
// than at the first customer launch. Callers may also invoke this directly.
export function validateServiceCatalog() {
  const problems = [];
  const allIds = new Set(SERVICES.map(entry => entry.id));
  const seen = new Set();
  for (const entry of SERVICES) {
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(entry.id)) problems.push('invalid service id: ' + entry.id);
    if (seen.has(entry.id)) problems.push('duplicate service id: ' + entry.id);
    seen.add(entry.id);
    if (entry.v !== SERVICE_CATALOG_VERSION) problems.push(entry.id + ': catalog version');
    if (entry.resources.length === 0) problems.push(entry.id + ': no resources');
    const keys = new Set();
    for (const item of entry.resources) {
      if (keys.has(item.key)) problems.push(entry.id + ': duplicate resource ' + item.key);
      keys.add(item.key);
      if (item.provider !== GITHUB && item.provider !== CLOUDFLARE) {
        problems.push(entry.id + '.' + item.key + ': unknown provider');
      }
      for (const [verb, id] of Object.entries(item.operations)) {
        if (id === null) continue;
        const operation = getOperation(id);
        if (operation.provider !== item.provider) {
          problems.push(entry.id + '.' + item.key + ': ' + verb + ' provider mismatch');
        }
        if (!operation.resourceKinds.includes(item.kind)) {
          problems.push(entry.id + '.' + item.key + ': ' + verb + ' kind mismatch');
        }
      }
      if (item.manual && (item.operations.apply || item.operations.remove)) {
        problems.push(entry.id + '.' + item.key + ': manual resource has an operation');
      }
      if (!item.manual && !item.operations.apply) {
        problems.push(entry.id + '.' + item.key + ': non-manual resource has no apply operation');
      }
      for (const dependency of item.dependsOn) {
        if (!keys.has(dependency) && !entry.resources.some(candidate => candidate.key === dependency)) {
          problems.push(entry.id + '.' + item.key + ': missing dependency ' + dependency);
        }
      }
      if (item.uninstall.disposition === 'delete' && !item.operations.remove) {
        problems.push(entry.id + '.' + item.key + ': delete without a remove operation');
      }
      if (item.uninstall.disposition === 'cascade' && !item.uninstall.cascadeWith) {
        problems.push(entry.id + '.' + item.key + ': cascade without cascadeWith');
      }
      if (item.uninstall.disposition === 'manual' && !item.uninstall.manualStep) {
        problems.push(entry.id + '.' + item.key + ': manual uninstall without a step id');
      }
    }
    for (const dependency of entry.dependsOn) {
      if (!allIds.has(dependency)) problems.push(entry.id + ': unknown service dependency ' + dependency);
    }
  }
  return Object.freeze(problems);
}

deepFreeze(SERVICES);
