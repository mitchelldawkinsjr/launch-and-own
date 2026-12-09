// Custom-domain adapter.
//
// Reuses `buildDomainApprovalReview` and the shipped stored-approval consumer.
// It attaches exactly one reviewed hostname and never calls a DNS, MX or
// nameserver endpoint. Detaching removes only the recorded hostname.
import {
  applyExisting, reconcileExisting, revokeExisting
} from './activation.mjs';
import { ExistingAdapterError } from './errors.mjs';

const refuse = code => { throw new ExistingAdapterError(code); };

function answer(review, receipt, alreadyComplete) {
  return {
    kind: 'domain-activation',
    service: 'domain',
    jobId: review.site.jobId,
    hostname: receipt.hostname,
    projectId: receipt.projectId,
    status: receipt.status,
    attached: true,
    dnsWritten: false,
    mxWritten: false,
    nameserverChanged: false,
    alreadyComplete,
    availability: 'not_available',
    promotion: {
      available: false,
      reason: 'live_provider_evidence_required',
      note: 'Attached is not live. A served hostname on the exact approved commit, with owner ' +
        'DNS/TLS acceptance, is required before promotion.'
    }
  };
}

function accept(result, { review } = {}) {
  if (!result || result.kind !== 'domain') refuse('domain_activation_unconfirmed');
  if (typeof result.hostname !== 'string' || result.hostname.toLowerCase() !== review.hostname)
    refuse('domain_activation_unconfirmed');
  if (result.projectId !== review.site.pagesProjectId) refuse('provider_resource_mismatch');
  if (result.dnsWritten !== false || result.mxWritten !== false) refuse('dns_guard_violated');
  if (result.status !== 'attached_active' && result.status !== 'attached_pending_dns')
    refuse('domain_activation_unconfirmed');
  return Object.freeze({
    hostname: review.hostname,
    projectId: result.projectId,
    status: result.status
  });
}

export function createDomainAdapter({ provider, store, authorizations, boundary } = {}) {
  if (!boundary || typeof boundary.observePagesDomain !== 'function' ||
      typeof boundary.deletePagesDomain !== 'function')
    refuse('removal_provider_required');

  return Object.freeze({
    v: 1,
    service: 'domain',

    async apply({ review, authorizationId, resumesAuthorizationId } = {}) {
      return applyExisting({
        review, authorizationId, resumesAuthorizationId, store, authorizations, provider,
        expectPayload: payload => payload.hostname === review.hostname,
        accept,
        buildResult: async (receipt, alreadyComplete) => answer(review, receipt, alreadyComplete)
      });
    },

    async reconcile({ review, authorizationId } = {}) {
      return reconcileExisting({
        review, authorizationId, store, authorizations,
        async observe() {
          const observed = await boundary.observePagesDomain({
            projectName: review.site.pagesProjectName, hostname: review.hostname
          });
          if (!observed) refuse('reconcile_resource_missing');
          return observed;
        },
        async accept(observed) {
          const status = observed.status === 'active'
            ? 'attached_active'
            : ['pending', 'initializing'].includes(observed.status)
              ? 'attached_pending_dns'
              : null;
          if (!status) refuse('domain_activation_unconfirmed');
          return Object.freeze({
            hostname: review.hostname,
            projectId: review.site.pagesProjectId,
            status
          });
        },
        buildResult: async (receipt, alreadyComplete) => answer(review, receipt, alreadyComplete)
      });
    },

    async revoke({ review, removalAuthorizationId } = {}) {
      return revokeExisting({
        review, removalAuthorizationId, store, authorizations,
        expectedResources: receipt => [{
          resourceKey: 'pages_domain',
          providerName: receipt.hostname,
          providerId: receipt.projectId
        }],
        observe: async receipt => Boolean(await boundary.observePagesDomain({
          projectName: review.site.pagesProjectName, hostname: receipt.hostname
        })),
        remove: async (receipt, { assertCurrent } = {}) => {
          if (typeof assertCurrent !== 'function') refuse('removal_fence_required');
          await assertCurrent();
          return boundary.deletePagesDomain({
            projectName: review.site.pagesProjectName, hostname: receipt.hostname
          });
        },
        buildResult: async ({ receipt, deleted, alreadyAbsent, alreadyRevoked }) => ({
          kind: 'domain-revocation',
          service: 'domain',
          hostname: receipt.hostname,
          detached: deleted.includes('pages_domain'),
          alreadyAbsent: alreadyAbsent.includes('pages_domain'),
          alreadyRevoked,
          dnsDeleted: false,
          zoneDeleted: false,
          nameserverChanged: false,
          siteRetained: true,
          note: 'Detaching a hostname never deletes DNS records or the owner zone.'
        })
      });
    }
  });
}
