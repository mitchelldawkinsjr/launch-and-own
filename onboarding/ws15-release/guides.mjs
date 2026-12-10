// WS15 — support and uninstall guides.
//
// A guide is generated from the reviewed catalogue, not written by hand:
//
//   whatYouNeed     the connections, permissions and provider steps the WS2
//                   service already requires;
//   providerCosts   the WS3 cost policy and published provider limits;
//   ownerSteps      the manual requirements the catalogue records;
//   support         the verified failure codes WS14 exercised, in owner words;
//   uninstall       the WS2 uninstall dispositions and the WS5 data gate.
//
// The uninstall section never promises a clean wipe: it names exactly what is
// deleted and what the owner keeps, and it requires an export or an explicit
// acknowledgement before a data-holding resource is destroyed. The guide also
// refuses a shell command, a secret or a copied identifier: the activation is
// meant to need none.

import {
  SERVICE_IDS,
  getService,
  manualRequirements,
  deepFreeze
} from '../../src/ws2-provisioning/index.mjs';
import {
  limitsViewFor,
  providersOf,
  uninstallRiskFor
} from '../ws12-operational/index.mjs';
import { refuse } from './errors.mjs';
import {
  exactKeys,
  isPlainObject,
  oneOf,
  textOrRefuse,
  uniqueStrings
} from './guards.mjs';
import { assertRedacted } from './redaction.mjs';
import {
  GUIDE_KIND,
  MATRIX_ACCESS,
  MATRIX_VERIFICATION,
  RELEASE_VERSION
} from './criteria.mjs';

const PROVIDER_LABELS = Object.freeze({
  github: 'GitHub',
  cloudflare: 'Cloudflare',
  registrar: 'your domain registrar'
});

const SCOPE_LABELS = Object.freeze({
  'repository_creation:write': 'create a private repository for your site',
  'administration:write': 'read and change that repository\'s settings',
  'contents:write': 'publish reviewed files to your repository',
  'page.read': 'read your Pages projects',
  'page.write': 'attach a hostname and change Pages settings',
  'account-settings.write': 'read and change the Web Analytics setting on your account',
  'zone.read': 'read the domain zones in your account',
  'dns.read': 'read the DNS records in your zone',
  'd1.write': 'create the database that stores form submissions',
  'workers-scripts.admin': 'deploy the form Worker in your account',
  'email-routing-rule.write': 'create the one forwarding rule',
  'email-routing-address.read': 'read the verified forwarding destination',
  'email-routing-rule.read': 'read the forwarding rule it created',
  'ai.write': 'run the assistant within your own Workers AI budget'
});

const FEATURE_LABELS = Object.freeze({
  web_analytics: 'Web Analytics enabled on your account'
});

const KIND_LABELS = Object.freeze({
  'github-repository': 'GitHub repository',
  'github-files': 'published files and commit history',
  'pages-project': 'Pages project',
  'pages-domain': 'hostname attachment',
  'pages-preview-policy': 'preview policy',
  'analytics-site': 'Web Analytics site',
  'turnstile-widget': 'Turnstile widget',
  'd1-database': 'forms database',
  'd1-schema': 'database schema',
  'worker-script': 'form Worker',
  'email-rule': 'email forwarding rule',
  'external-github-app': 'private GitHub App',
  'external-access-application': 'Cloudflare Access application'
});

// The refusal codes WS14 exercised, in owner words. They are stable codes, not
// guesses: a support conversation can quote one without exposing account data.
export const FAILURE_GUIDANCE = Object.freeze([
  Object.freeze({
    code: 'approval_expired',
    symptom: 'The approval was no longer valid.',
    action: 'Review the exact change again and approve it; an approval expires before it is used.'
  }),
  Object.freeze({
    code: 'approval_consumed',
    symptom: 'That approval was already used by a run.',
    action: 'Start a new review instead of reusing the old approval.'
  }),
  Object.freeze({
    code: 'activation_active',
    symptom: 'A run for this service is already in progress.',
    action: 'Wait for the current run to finish; do not click Add again.'
  }),
  Object.freeze({
    code: 'activation_live',
    symptom: 'The service is already live for this site.',
    action: 'Open the installed service to manage or uninstall it instead of adding it again.'
  }),
  Object.freeze({
    code: 'grant_scope_missing',
    symptom: 'A permission this service needs is missing.',
    action: 'Reconnect the provider and grant the listed permission, then retry the same change.'
  }),
  Object.freeze({
    code: 'grant_expired',
    symptom: 'The provider grant expired.',
    action: 'Reconnect the provider, then review and approve the change again.'
  }),
  Object.freeze({
    code: 'grant_not_connected',
    symptom: 'The provider account is no longer connected.',
    action: 'Connect the provider in your account settings, then retry the same change.'
  }),
  Object.freeze({
    code: 'verification_mismatch',
    symptom: 'The published revision did not match the one that was approved.',
    action: 'Re-run verification. If it still fails, share the redacted status code with support.'
  }),
  Object.freeze({
    code: 'cost_review_not_ready',
    symptom: 'A published plan limit blocks this service.',
    action: 'Review the provider costs and limits in this guide and your own plan before continuing.'
  }),
  Object.freeze({
    code: 'over_limit',
    symptom: 'Your provider plan is over the published limit.',
    action: 'Raise the provider plan or reduce the request before retrying; do not create a second resource.'
  }),
  Object.freeze({
    code: 'rollback_not_applicable',
    symptom: 'The last run has not been reconciled yet.',
    action: 'Let reconciliation finish, then check the installed service before asking for rollback.'
  }),
  Object.freeze({
    code: 'delete_target_changed',
    symptom: 'A resource changed after the run, so rollback would remove the wrong thing.',
    action: 'The resource is kept. Remove it yourself only if you intend to, in your provider account.'
  })
]);

function providerLabel(provider) {
  return PROVIDER_LABELS[provider] ?? provider;
}

function kindLabel(kind) {
  return KIND_LABELS[kind] ?? kind;
}

function permissionPhrase(value) {
  return SCOPE_LABELS[value] ?? value;
}

function whatYouNeedFor(service) {
  const needs = [];
  for (const requirement of service.requires) {
    if (requirement.kind === 'connection') {
      needs.push(Object.freeze({
        kind: 'connection',
        provider: requirement.provider,
        text: 'A connected ' + providerLabel(requirement.provider) + ' account that you own'
      }));
      continue;
    }
    if (requirement.kind === 'scope') {
      const values = [...requirement.values].sort();
      needs.push(Object.freeze({
        kind: 'permission',
        provider: requirement.provider,
        text: providerLabel(requirement.provider) + ' permission to ' +
          values.map(permissionPhrase).join(' and ')
      }));
      continue;
    }
    if (requirement.kind === 'feature') {
      needs.push(Object.freeze({
        kind: 'feature',
        provider: requirement.provider,
        text: providerLabel(requirement.provider) + ': ' +
          (FEATURE_LABELS[requirement.value] ?? requirement.value)
      }));
    }
  }
  return Object.freeze(needs);
}

function permissionsFor(service) {
  const byProvider = new Map();
  for (const requirement of service.requires) {
    if (requirement.kind !== 'scope') continue;
    const current = byProvider.get(requirement.provider) ?? new Set();
    for (const value of requirement.values) current.add(value);
    byProvider.set(requirement.provider, current);
  }
  return Object.freeze([...byProvider.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, values]) => Object.freeze({
      provider,
      values: Object.freeze([...values].sort())
    })));
}

function costMessage(policy) {
  if (policy.billing === 'included') {
    return 'No separate Launch & Own charge. The provider resource rides the account you already own.';
  }
  if (policy.billing === 'external') {
    return 'Paid directly to an outside provider, such as a registrar or mailbox host. Launch & Own does not bill it.';
  }
  return 'Billed by the provider to the account you own. Launch & Own never charges your provider account.';
}

function ownerFlowFor(service) {
  if (service.id === 'zip_launch') return zipLaunchFlow();
  if (service.id === 'assistant') return assistantFlow();
  return activationFlow(service);
}

// ZIP launch is the step that creates the site. It is not an installed service
// the owner adds to a site that already exists.
function zipLaunchFlow() {
  return Object.freeze({
    add: Object.freeze([
      'Open Launch & Own and start a new launch. ZIP launch is what creates the site, so there is no existing site to add it to.',
      'Upload the ZIP you want to publish and review the repository, Pages project and optional Web Analytics it will create.',
      'Approve that review once; approval is the only step that lets a provider write start.',
      'Finish any GitHub or Cloudflare sign-in the page asks for, then return to the review. Nothing is typed into a terminal.',
      'Wait for the run to report its result and the live site address.'
    ]),
    verify: Object.freeze([
      'Open the live site address the run reports and confirm your pages load.',
      'Open the installed services list and find ZIP launch for this site.',
      'Check that it reads Live verified, not Provisioned, Connected, In progress or Failed.',
      'Open the owner repository the review named and confirm the approved commit is the published one.'
    ]),
    ifItIsNotListed:
      'Do not start a second launch for the same site. Copy the redacted status code from the launch row and use the support steps below.'
  });
}

// The assistant runs in its own setup wizard, not the activation shell, and its
// Access application and private GitHub App stay owner-created.
function assistantFlow() {
  return Object.freeze({
    add: Object.freeze([
      'Open the installed services list and choose the customer-owned assistant setup wizard. The assistant is not added through the activation shell.',
      'Follow the wizard to review the private assistant repository, your own database and Worker, and the provider costs it shows.',
      'Create the Cloudflare Access application and the private GitHub App yourself when the wizard asks; keep their keys in your own accounts.',
      'Approve that exact review once; approval is the only step that lets a provider write start.',
      'Wait for the wizard to report its result. Nothing is typed into a terminal and no key is pasted into Launch & Own.'
    ]),
    verify: Object.freeze([
      'Open the installed services list and find Customer-owned assistant for this site.',
      'Check that it reads Live verified, not Provisioned, Connected, In progress or Failed.',
      'Open the assistant address the wizard reports; your Access policy should ask you to sign in first.',
      'Ask the assistant one question and confirm the answer comes from your own Worker and database.'
    ]),
    ifItIsNotListed:
      'Do not run the setup wizard again. Copy the redacted status code from the assistant row and use the support steps below.'
  });
}

function activationFlow(service) {
  const label = service.label;
  return Object.freeze({
    add: Object.freeze([
      'Open the site you already launched and choose Add a service.',
      'Choose ' + label + ' and review the exact connections, permissions and provider costs it shows.',
      'Approve that review once; approval is the only step that lets a provider write start.',
      'Finish any provider sign-in the page asks for, then return to the review. Nothing is typed into a terminal.',
      'Wait for the run to report its result. A provider step can pause the screen while it completes.'
    ]),
    verify: Object.freeze([
      'Open the installed services list and find ' + label + ' for this site.',
      'Check that it reads Live verified, not Provisioned, Connected, In progress or Failed.',
      'Use the Open or Manage action shown for the service; an unverified run does not get one.',
      'Visit the live site and confirm the service is actually present.'
    ]),
    ifItIsNotListed:
      'Do not add it again. Copy the redacted status code from the service row and use the support steps below.'
  });
}

function supportFor(service, risk, policy) {
  const beforeYouStart = [
    service.id === 'zip_launch'
      ? 'Have the ZIP you want to publish ready and within the size limits this guide names.'
      : 'Confirm the site is already live and its own verification still matches the publication you approved.',
    'Sign in to the provider account you own; this flow never asks for a password or a token.',
    'Read the provider costs and limits below before you approve the change.'
  ];
  if (manualRequirements(service.id).length > 0) {
    beforeYouStart.push('Set aside a moment for the provider step(s) listed below; they stay in your account.');
  }
  const failures = FAILURE_GUIDANCE.filter(entry => {
    if (entry.code === 'cost_review_not_ready' || entry.code === 'over_limit') {
      return policy.review === 'reviewed' || policy.products.length > 0;
    }
    return true;
  });
  return Object.freeze({
    beforeYouStart: Object.freeze(beforeYouStart),
    ifSomethingFails: failures,
    howToGetHelp: Object.freeze([
      'Open your installed services list and copy the redacted status code; the code is safe to share.',
      'Never send a password, API token, private key, recovery code or the contents of your database.',
      'If a provider page is unclear, stop before approving; a review can be created again.',
      'Provider billing and plan questions belong to the provider; Launch & Own cannot see or change your plan.'
    ]),
    whatToHaveReady: Object.freeze([
      'The provider account you own, already signed in',
      service.id === 'zip_launch'
        ? 'The ZIP you want to publish'
        : 'The exact site you want to activate',
      'The redacted status code, if you are asking for help',
      ...manualRequirements(service.id).map(item => item.description)
    ])
  });
}

function uninstallFlowFor(service, destructive) {
  if (service.id === 'zip_launch') {
    return Object.freeze([
      Object.freeze({
        id: 'open-cloudflare-dashboard',
        action: 'Launch & Own has no removal action for a launched site. Sign in to the Cloudflare account that owns it and open Workers & Pages.',
        safety: 'no_data_loss'
      }),
      Object.freeze({
        id: 'review-resources',
        action: 'Confirm that the Pages project matches the published site. If Web Analytics is enabled, identify its matching site in the Cloudflare dashboard.',
        safety: 'no_data_loss'
      }),
      Object.freeze({
        id: 'remove-pages-project',
        action: 'To take the site offline, open that Pages project’s Settings in Cloudflare and choose Delete project. Confirm only the project you intend to remove.',
        safety: 'owner_acknowledgement'
      }),
      Object.freeze({
        id: 'remove-analytics-site',
        action: 'If Web Analytics was enabled and you no longer want those reports, remove the matching site in Cloudflare Web Analytics.',
        safety: 'owner_acknowledgement'
      }),
      Object.freeze({
        id: 'verify-result',
        action: 'Check that the published URL is offline. Keep the GitHub repository and its commit history so you still have your source.',
        safety: 'no_data_loss'
      })
    ]);
  }
  const steps = [
    Object.freeze({
      id: 'open-uninstall',
      action: 'Open the installed service and choose Uninstall. Nothing is removed until you review the exact list.',
      safety: 'no_data_loss'
    })
  ];
  if (destructive) {
    steps.push(Object.freeze({
      id: 'export-or-acknowledge',
      action: 'Export the stored data from the uninstall review, or explicitly acknowledge that it will be deleted.',
      safety: 'owner_export_first'
    }));
  } else {
    steps.push(Object.freeze({
      id: 'no-stored-data',
      action: 'Confirm the review shows no stored customer data to delete.',
      safety: 'no_data_loss'
    }));
  }
  steps.push(Object.freeze({
    id: 'review-resources',
    action: 'Review every resource the uninstall lists. Only resources this installation created are removed.',
    safety: 'no_data_loss'
  }));
  if (service.id === 'assistant') {
    steps.push(Object.freeze({
      id: 'owner-dashboard-actions',
      action: 'Remove the Cloudflare Access application and the private GitHub App yourself in your own dashboards; Launch & Own never reads their keys.',
      safety: 'owner_acknowledgement'
    }));
  }
  steps.push(Object.freeze({
    id: 'confirm',
    action: 'Confirm the uninstall. Resources you created or changed yourself are kept.',
    safety: destructive ? 'owner_acknowledgement' : 'no_data_loss'
  }));
  steps.push(Object.freeze({
    id: 'verify-result',
    action: 'Check the result in your provider account. Published files are history, not a rewrite.',
    safety: 'no_data_loss'
  }));
  return Object.freeze(steps);
}

function uninstallFor(service, risk) {
  const destructive = risk.destructive;
  const dataAtRisk = [...risk.dataAtRisk];
  const steps = uninstallFlowFor(service, destructive);

  const retained = risk.dispositions
    .filter(item => item.disposition === 'retain')
    .map(item => 'Your ' + kindLabel(retainedKind(service, item.resourceKey)) + ' stays in your account.');
  const manual = risk.dispositions
    .filter(item => item.disposition === 'manual')
    .map(item => 'The ' + kindLabel(retainedKind(service, item.resourceKey)) +
      ' is yours to remove; Launch & Own never reads its credential.');
  const keep = [
    'Your provider accounts and their billing relationship stay yours.',
    ...retained,
    ...manual
  ];
  const providers = providersOf(service.resources);
  if (providers.includes('github')) {
    keep.push('Your GitHub repository and commit history.');
  }
  if (providers.includes('cloudflare')) {
    keep.push('Your Cloudflare account, DNS records and zone.');
  }
  if (destructive) {
    keep.push('Any copy you exported before uninstall.');
  }

  return Object.freeze({
    destructive,
    dataAtRisk: Object.freeze(dataAtRisk),
    dispositions: risk.dispositions,
    contractNote: service.uninstallContract.note,
    exportRequired: destructive,
    exportGuidance: destructive
      ? 'The uninstall review offers an export. The deletion gate refuses without a fresh export or an explicit acknowledgement.'
      : 'This service stores no customer data that uninstall would delete.',
    steps: Object.freeze(steps),
    whatYouKeep: Object.freeze(keep)
  });
}

function retainedKind(service, resourceKey) {
  const resource = service.resources.find(item => item.key === resourceKey);
  return resource ? resource.kind : resourceKey;
}

function costsFor(serviceId) {
  const view = limitsViewFor(serviceId);
  return Object.freeze({
    known: view.known,
    review: view.review,
    billing: view.billing,
    owner: view.owner,
    products: view.products,
    limits: view.limits,
    providerLimits: view.providerLimits,
    note: view.note,
    message: costMessage(view),
    publishedNotUsage:
      'These are published provider allowances for planning, not your current usage or a promise of free capacity.'
  });
}

function dataAndPrivacyFor(service) {
  const facts = service.factPolicy ?? {};
  const retention = facts.retentionDays ?? { min: 0, max: 0 };
  const classifications = facts.dataClassifications ?? ['none'];
  return Object.freeze({
    dataClassifications: Object.freeze([...classifications]),
    retention: Object.freeze({ minDays: retention.min ?? 0, maxDays: retention.max ?? 0 }),
    deletionPlans: Object.freeze([...(facts.deletionPlans ?? [])]),
    costReview: Object.freeze([...(facts.costReview ?? [])]),
    privacyReviewed: Array.isArray(facts.privacyReviewed) && facts.privacyReviewed.includes(true),
    note: classifications.length === 1 && classifications[0] === 'none'
      ? 'This service does not store customer contact data. Provider-side traffic or account data follows the provider\'s own policy.'
      : 'Customer data stays in the owner provider account. Launch & Own does not store it and holds no durable credential for it.'
  });
}

const GUIDE_KEYS = Object.freeze([
  'v', 'kind', 'service', 'label', 'summary', 'availability', 'ownership',
  'whatYouNeed', 'permissions', 'providerCosts', 'ownerSteps', 'ownerFlow',
  'support', 'uninstall', 'dataAndPrivacy', 'disclosure'
]);

// A guide must be usable without a terminal. Any shell shape in the generated
// text is a defect, not a support step.
const TECHNICAL_STEP_PATTERNS = Object.freeze([
  /\bnpm\s+(?:run|install|i|exec)\b/i,
  /\bcurl\b/i,
  /\bwrangler\b/i,
  /\bsudo\b/i,
  /\bgit\s+(?:push|commit|clone|pull)\b/i,
  /\bexport\s+[A-Z_][A-Z0-9_]*\s*=/,
  /\bAPI[_-]?TOKEN\b/i,
  /(?:^|\s)\$\s+[a-z]/i
]);

function assertPlainLanguage(guide) {
  const stack = [guide];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === 'string') {
      for (const pattern of TECHNICAL_STEP_PATTERNS) {
        if (pattern.test(value)) {
          refuse('guide_requires_technical_step',
            'A guide never asks the owner for a shell command, token or environment variable');
        }
      }
      continue;
    }
    if (Array.isArray(value)) {
      stack.push(...value);
      continue;
    }
    if (isPlainObject(value)) stack.push(...Object.values(value));
  }
}

/**
 * Build one service guide from the live catalogue. `availability` is supplied
 * by the caller from the release matrix; the guide never claims availability
 * on its own.
 */
export function buildServiceGuide({ serviceId, availability } = {}) {
  if (!oneOf(serviceId, SERVICE_IDS)) {
    refuse('unknown_service', 'A guide names a service the catalogue knows');
  }
  const service = getService(serviceId);
  const current = availability ?? { access: 'not_available', verification: 'ci_only' };
  if (!isPlainObject(current) ||
      !oneOf(current.access, MATRIX_ACCESS) ||
      !oneOf(current.verification, MATRIX_VERIFICATION)) {
    refuse('invalid_availability', 'A guide availability needs a known access and verification stage');
  }
  const risk = uninstallRiskFor(serviceId);
  const policy = limitsViewFor(serviceId);
  const providers = providersOf(service.resources);

  const guide = {
    v: RELEASE_VERSION,
    kind: GUIDE_KIND,
    service: serviceId,
    label: service.label,
    summary: service.summary,
    availability: Object.freeze({
      access: current.access,
      verification: current.verification
    }),
    ownership: Object.freeze({
      accounts: 'The provider accounts, billing and plan stay with the owner.',
      repository: providers.includes('github')
        ? 'The GitHub repository and its history stay in the owner account.'
        : 'This service does not write to a repository.',
      data: 'Customer data is stored in the owner provider account, not in Launch & Own.',
      credentials: 'Launch & Own holds no durable credential for this service and cannot publish on its own.'
    }),
    whatYouNeed: whatYouNeedFor(service),
    permissions: permissionsFor(service),
    providerCosts: costsFor(serviceId),
    ownerSteps: Object.freeze(manualRequirements(serviceId).map(item => Object.freeze({
      id: item.id,
      text: item.description
    }))),
    ownerFlow: ownerFlowFor(service),
    support: supportFor(service, risk, policy),
    uninstall: uninstallFor(service, risk),
    dataAndPrivacy: dataAndPrivacyFor(service),
    disclosure: Object.freeze({
      costs: 'Costs and limits are the published provider allowances, not the owner\'s current usage.',
      ownership: 'The owner keeps the accounts, the repository and the data.',
      uninstall: 'Uninstall removes only what this installation created and left unmodified.',
      support: 'Support needs a redacted status code, never a credential or account content.'
    })
  };
  return validateGuide(guide);
}

export function validateGuide(guide) {
  if (!exactKeys(guide, GUIDE_KEYS)) {
    refuse('invalid_guide', 'A guide has unexpected or missing fields');
  }
  if (guide.v !== RELEASE_VERSION || guide.kind !== GUIDE_KIND) {
    refuse('invalid_guide', 'Unsupported guide version or kind');
  }
  if (!oneOf(guide.service, SERVICE_IDS)) {
    refuse('invalid_guide', 'A guide names a service the catalogue knows');
  }
  const service = getService(guide.service);
  if (guide.label !== service.label || guide.summary !== service.summary) {
    refuse('guide_catalogue_drift', 'The guide no longer matches the reviewed catalogue entry');
  }
  if (!isPlainObject(guide.availability) ||
      !oneOf(guide.availability.access, MATRIX_ACCESS) ||
      !oneOf(guide.availability.verification, MATRIX_VERIFICATION)) {
    refuse('invalid_guide', 'A guide needs a known availability stage');
  }
  if (!Array.isArray(guide.whatYouNeed) || guide.whatYouNeed.length === 0) {
    refuse('invalid_guide', 'A guide names what the owner needs before starting');
  }
  if (!Array.isArray(guide.ownerSteps)) {
    refuse('invalid_guide', 'A guide lists the owner steps (possibly none)');
  }
  if (!isPlainObject(guide.ownerFlow) ||
      !Array.isArray(guide.ownerFlow.add) || guide.ownerFlow.add.length < 3 ||
      !Array.isArray(guide.ownerFlow.verify) || guide.ownerFlow.verify.length < 3) {
    refuse('invalid_guide', 'A guide explains how to add and verify the service without a terminal');
  }
  textOrRefuse(guide.ownerFlow.ifItIsNotListed, 'ownerFlow.ifItIsNotListed', { min: 10, max: 300 });
  if (!isPlainObject(guide.providerCosts) || guide.providerCosts.known !== true) {
    refuse('guide_costs_unknown', 'A guide refuses to publish without a reviewed provider cost policy');
  }
  textOrRefuse(guide.providerCosts.message, 'providerCosts.message', { min: 10, max: 300 });
  textOrRefuse(guide.providerCosts.publishedNotUsage, 'providerCosts.publishedNotUsage', { min: 10, max: 300 });
  if (!isPlainObject(guide.support) ||
      !Array.isArray(guide.support.ifSomethingFails) || guide.support.ifSomethingFails.length === 0 ||
      !Array.isArray(guide.support.howToGetHelp) || guide.support.howToGetHelp.length === 0) {
    refuse('invalid_guide', 'A guide carries support steps and a safe way to ask for help');
  }
  for (const entry of guide.support.ifSomethingFails) {
    if (!isPlainObject(entry) || typeof entry.code !== 'string' ||
        typeof entry.symptom !== 'string' || typeof entry.action !== 'string') {
      refuse('invalid_guide', 'Every support entry names a code, a symptom and an action');
    }
  }
  const uninstall = guide.uninstall;
  if (!isPlainObject(uninstall) ||
      typeof uninstall.destructive !== 'boolean' ||
      !Array.isArray(uninstall.dataAtRisk) ||
      uninstall.destructive !== (uninstall.dataAtRisk.length > 0) ||
      uninstall.exportRequired !== uninstall.destructive ||
      !Array.isArray(uninstall.steps) || uninstall.steps.length < 3 ||
      !Array.isArray(uninstall.whatYouKeep) || uninstall.whatYouKeep.length === 0) {
    refuse('invalid_uninstall_guide',
      'An uninstall guide states destructiveness, the data gate and what the owner keeps');
  }
  if (uninstall.destructive && !uninstall.steps.some(step => step.safety === 'owner_export_first')) {
    refuse('uninstall_export_missing', 'A destructive uninstall needs an export-or-acknowledge step');
  }
  if (!isPlainObject(guide.dataAndPrivacy) ||
      !Array.isArray(guide.dataAndPrivacy.dataClassifications)) {
    refuse('invalid_guide', 'A guide states the data classification and retention');
  }
  uniqueStrings(guide.uninstall.dataAtRisk, 'uninstall.dataAtRisk', { min: 0, max: 32 });
  assertPlainLanguage(guide);
  assertRedacted(guide, '$guide');
  return deepFreeze(guide);
}

/** Every catalogue service gets a guide, so no released service ships undocumented. */
export function buildAllGuides({ availabilityByService = {} } = {}) {
  return Object.freeze(SERVICE_IDS.map(serviceId => buildServiceGuide({
    serviceId,
    availability: availabilityByService[serviceId]
  })));
}

function formatCostLimits(costs) {
  const lines = [];
  if (costs.products.length > 0) {
    lines.push('Provider products: ' + costs.products.join(', ') + '.');
  }
  for (const limit of costs.providerLimits) {
    const allowance = Object.entries(limit)
      .filter(([key]) => !['id', 'product', 'note'].includes(key))
      .map(([key, value]) => key + ': ' + JSON.stringify(value))
      .join(', ');
    lines.push('- `' + limit.id + '` — ' + (allowance || 'published allowance only') +
      (limit.note ? ' (' + limit.note + ')' : ''));
  }
  if (costs.providerLimits.length === 0) {
    lines.push('- No fixed published allowance is asserted for this service.');
  }
  return lines;
}

export function formatGuideMarkdown(guide) {
  validateGuide(guide);
  const lines = [];
  lines.push('# ' + guide.label + ' — support and uninstall guide');
  lines.push('');
  lines.push(guide.summary);
  lines.push('');
  lines.push('**Current availability:** ' + guide.availability.access + ' · verification ' +
    guide.availability.verification);
  lines.push('');
  lines.push('## What you need');
  lines.push('');
  for (const need of guide.whatYouNeed) lines.push('- ' + need.text);
  if (guide.permissions.length > 0) {
    lines.push('');
    lines.push('Permissions requested: ' + guide.permissions
      .map(item => item.provider + ' (' + item.values.join(', ') + ')').join('; ') + '.');
  }
  lines.push('');
  lines.push('## Provider costs and limits');
  lines.push('');
  lines.push(guide.providerCosts.message);
  lines.push('');
  lines.push(guide.providerCosts.note ?? '');
  lines.push('');
  for (const line of formatCostLimits(guide.providerCosts)) lines.push(line);
  lines.push('');
  lines.push('_' + guide.providerCosts.publishedNotUsage + '_');
  lines.push('');
  lines.push('## Steps that stay with you');
  lines.push('');
  if (guide.ownerSteps.length === 0) {
    lines.push('No separate provider dashboard step is required for this service.');
  } else {
    for (const step of guide.ownerSteps) lines.push('- ' + step.text);
  }
  lines.push('');
  lines.push('## Add and verify this service');
  lines.push('');
  lines.push('### Add it');
  lines.push('');
  for (const step of guide.ownerFlow.add) lines.push('- ' + step);
  lines.push('');
  lines.push('### Check that it worked');
  lines.push('');
  for (const step of guide.ownerFlow.verify) lines.push('- ' + step);
  lines.push('');
  lines.push('_' + guide.ownerFlow.ifItIsNotListed + '_');
  lines.push('');
  lines.push('## Before you start');
  lines.push('');
  for (const item of guide.support.beforeYouStart) lines.push('- ' + item);
  lines.push('');
  lines.push('## If something goes wrong');
  lines.push('');
  lines.push('| Status code | What you may see | What to do |');
  lines.push('| --- | --- | --- |');
  for (const entry of guide.support.ifSomethingFails) {
    lines.push('| `' + entry.code + '` | ' + entry.symptom + ' | ' + entry.action + ' |');
  }
  lines.push('');
  lines.push('## Getting help');
  lines.push('');
  for (const item of guide.support.howToGetHelp) lines.push('- ' + item);
  lines.push('');
  lines.push('## Uninstall');
  lines.push('');
  lines.push(guide.uninstall.destructive
    ? '**This uninstall deletes stored customer data unless you export it or explicitly acknowledge deletion.**'
    : 'This uninstall stores no customer data that it would delete.');
  lines.push('');
  lines.push('Data at risk: ' + (guide.uninstall.dataAtRisk.length === 0
    ? 'none'
    : guide.uninstall.dataAtRisk.join(', ')) + '.');
  lines.push('');
  lines.push('_' + guide.uninstall.contractNote + '_');
  lines.push('');
  for (const step of guide.uninstall.steps) lines.push('1. ' + step.action);
  lines.push('');
  lines.push('### What you keep');
  lines.push('');
  for (const item of guide.uninstall.whatYouKeep) lines.push('- ' + item);
  lines.push('');
  lines.push('## Data and privacy');
  lines.push('');
  lines.push('Classification: ' + guide.dataAndPrivacy.dataClassifications.join(', ') + '.');
  lines.push('');
  lines.push('Retention: ' + guide.dataAndPrivacy.retention.minDays + '-' +
    guide.dataAndPrivacy.retention.maxDays + ' days.');
  lines.push('');
  lines.push(guide.dataAndPrivacy.note);
  lines.push('');
  lines.push('## Ownership');
  lines.push('');
  for (const [key, value] of Object.entries(guide.ownership)) {
    lines.push('- **' + key + ':** ' + value);
  }
  lines.push('');
  lines.push('## Disclosure');
  lines.push('');
  for (const [key, value] of Object.entries(guide.disclosure)) {
    lines.push('- **' + key + ':** ' + value);
  }
  lines.push('');
  return lines.join('\n');
}

export function formatGuideIndex(guides) {
  const lines = [];
  lines.push('# Service support and uninstall guides');
  lines.push('');
  lines.push('| Service | Availability | Uninstall deletes data | Export required |');
  lines.push('| --- | --- | --- | --- |');
  for (const guide of guides) {
    lines.push('| ' + guide.label + ' (`' + guide.service + '`) | ' +
      guide.availability.access + ' | ' + (guide.uninstall.destructive ? 'yes' : 'no') + ' | ' +
      (guide.uninstall.exportRequired ? 'yes' : 'no') + ' |');
  }
  lines.push('');
  return lines.join('\n');
}
