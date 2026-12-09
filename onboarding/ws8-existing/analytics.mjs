// Visitor-insights adapter.
//
// Reuses `buildAnalyticsOptInReview` and the shipped stored-approval consumer.
// A registered site or a project tag is configuration evidence only: this
// adapter never claims the beacon ran and never claims measured traffic.
import {
  applyExisting, reconcileExisting, revokeExisting
} from './activation.mjs';
import { ExistingAdapterError } from './errors.mjs';

const refuse = code => { throw new ExistingAdapterError(code); };

function answer(review, receipt, alreadyComplete) {
  return {
    kind: 'analytics-activation',
    service: 'analytics',
    jobId: review.site.jobId,
    hostname: receipt.hostname,
    siteTag: receipt.siteTag,
    status: receipt.status,
    beaconVerified: false,
    metrics: { status: 'not_queried', visitors: null, pageviews: null },
    alreadyComplete,
    availability: 'not_available',
    promotion: {
      available: false,
      reason: 'live_provider_evidence_required',
      note: 'Registering a site is not activation. Beacon observation after a deployment and a ' +
        'separate authorized metrics query are required before promotion.'
    }
  };
}

function accept(result, { review } = {}) {
  if (!result || result.kind !== 'analytics') refuse('analytics_activation_unconfirmed');
  if (result.status !== 'analytics_enabled') refuse('analytics_activation_unconfirmed');
  if (result.hostname !== review.hostname) refuse('analytics_site_mismatch');
  return Object.freeze({ hostname: review.hostname, siteTag: null, status: result.status });
}

export function createAnalyticsAdapter({ provider, store, authorizations, boundary } = {}) {
  if (!boundary || typeof boundary.listAnalyticsSites !== 'function' ||
      typeof boundary.observeAnalyticsSite !== 'function' ||
      typeof boundary.deleteAnalyticsSite !== 'function' ||
      typeof boundary.readPagesProject !== 'function')
    refuse('removal_provider_required');

  async function withSiteTag(receipt) {
    try {
      const site = await boundary.listAnalyticsSites({ hostname: receipt.hostname });
      return site?.site_tag
        ? Object.freeze({ ...receipt, siteTag: site.site_tag.toLowerCase() })
        : receipt;
    } catch {
      return receipt;
    }
  }

  return Object.freeze({
    v: 1,
    service: 'analytics',

    async apply({ review, authorizationId, resumesAuthorizationId } = {}) {
      return applyExisting({
        review, authorizationId, resumesAuthorizationId, store, authorizations, provider,
        expectPayload: payload => payload.pagesProjectName === review.site.pagesProjectName &&
          payload.feature === 'cloudflare_web_analytics',
        async accept(result, context) {
          return withSiteTag(accept(result, context));
        },
        buildResult: async (receipt, alreadyComplete) => answer(review, receipt, alreadyComplete)
      });
    },

    async reconcile({ review, authorizationId } = {}) {
      return reconcileExisting({
        review, authorizationId, store, authorizations, provider,
        async observe({ receipt }) {
          const site = receipt?.siteTag
            ? await boundary.observeAnalyticsSite({ siteTag: receipt.siteTag, hostname: review.hostname })
            : await boundary.listAnalyticsSites({ hostname: review.hostname });
          if (!site) refuse('reconcile_resource_missing');
          // Registration alone is not activation. Read the owned Pages project
          // and require the beacon tag it will inject to match this site.
          const project = await boundary.readPagesProject({
            projectName: review.site.pagesProjectName
          });
          const tag = site.siteTag ?? site.site_tag ?? null;
          return Object.freeze({
            siteTag: typeof tag === 'string' ? tag.toLowerCase() : null,
            pagesTag: typeof project?.build_config?.web_analytics_tag === 'string'
              ? project.build_config.web_analytics_tag.toLowerCase()
              : null
          });
        },
        async accept(observed) {
          if (!observed.siteTag || observed.pagesTag !== observed.siteTag)
            refuse('analytics_pages_beacon_unverified');
          return Object.freeze({
            hostname: review.hostname,
            siteTag: observed.siteTag,
            status: 'analytics_enabled'
          });
        },
        buildResult: async (receipt, alreadyComplete) => answer(review, receipt, alreadyComplete)
      });
    },

    async revoke({ review, removalAuthorizationId } = {}) {
      return revokeExisting({
        review, removalAuthorizationId, store, authorizations,
        expectedResources: receipt => {
          if (!receipt.siteTag) refuse('analytics_site_identity_required');
          return [{
            resourceKey: 'analytics_site',
            providerName: receipt.hostname,
            providerId: receipt.siteTag
          }];
        },
        observe: async receipt => {
          if (!receipt.siteTag) return Boolean(await boundary.listAnalyticsSites({ hostname: receipt.hostname }));
          return Boolean(await boundary.observeAnalyticsSite({
            siteTag: receipt.siteTag, hostname: receipt.hostname
          }));
        },
        remove: async receipt => {
          if (!receipt.siteTag) {
            const site = await boundary.listAnalyticsSites({ hostname: receipt.hostname });
            if (!site?.site_tag) return { deleted: false };
            return boundary.deleteAnalyticsSite({ siteTag: site.site_tag.toLowerCase() });
          }
          return boundary.deleteAnalyticsSite({ siteTag: receipt.siteTag });
        },
        buildResult: async ({ receipt, deleted, alreadyAbsent, alreadyRevoked }) => ({
          kind: 'analytics-revocation',
          service: 'analytics',
          hostname: receipt.hostname,
          siteTag: receipt.siteTag,
          collectionStopped: deleted.includes('analytics_site'),
          alreadyAbsent: alreadyAbsent.includes('analytics_site'),
          alreadyRevoked,
          historicalDataRetained: true,
          beaconChanged: false,
          note: 'Deleting the recorded Web Analytics site stops collection. Aggregate history ' +
            'follows Cloudflare retention; the Pages project and site are retained.'
        })
      });
    }
  });
}
