// Email-forwarding adapter.
//
// Reuses `buildEmailRoutingApprovalReview` and the shipped stored-approval
// consumer. The provider zone is resolved before the review and its id is
// bound into the review digest and stored approval, so a replacement zone for
// the same hostname is refused at apply. It creates only the fixed
// contact@hostname forwarding rule to a verified external mailbox. It never
// writes MX, never enables Email Routing, never creates a sending mailbox and
// never claims message delivery. Deletion is fenced immediately before the
// DELETE, after the final rule identity read.
import {
  applyExisting, reconcileExisting, revokeExisting
} from './activation.mjs';
import { ExistingAdapterError } from './errors.mjs';

const refuse = code => { throw new ExistingAdapterError(code); };
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';

function answer(review, receipt, alreadyComplete) {
  return {
    kind: 'email-activation',
    service: 'email_routing',
    jobId: review.site.jobId,
    hostname: receipt.hostname,
    alias: receipt.alias,
    mailbox: receipt.mailbox,
    zoneId: receipt.zoneId,
    ruleId: receipt.ruleId,
    status: 'routing_rule_recorded',
    sendingMailbox: false,
    mailboxHosting: false,
    dnsWritten: false,
    mxWritten: false,
    routingEnabledByAdapter: false,
    delivery: {
      claimed: false,
      verified: false,
      reason: 'received_message_evidence_required'
    },
    alreadyComplete,
    availability: 'not_available',
    promotion: {
      available: false,
      reason: 'live_provider_evidence_required',
      note: 'A recorded forwarding rule is not mailbox hosting and does not prove delivery. ' +
        'Promotion needs MX/destination evidence and, for any delivery claim, a received-message record.'
    }
  };
}

function accept(result, { review, provider } = {}) {
  if (!result || result.kind !== 'email') refuse('email_activation_unconfirmed');
  const alias = 'contact@' + review.hostname;
  if (lower(result.alias) !== alias) refuse('email_activation_unconfirmed');
  if (lower(result.mailbox) !== lower(review.consent.mailbox)) refuse('email_activation_unconfirmed');
  if (result.sendingMailbox !== false || result.dnsWritten !== false || result.mxWritten !== false)
    refuse('mail_guard_violated');
  if (result.status !== 'routing_rule_recorded') refuse('email_activation_unconfirmed');
  if (typeof result.zoneId !== 'string' || !/^[a-f0-9]{32}$/i.test(result.zoneId))
    refuse('owned_zone_required');
  // The provider zone is resolved before the review and bound into it. A
  // replacement zone found for the same hostname at apply time is refused,
  // never silently recorded as the reviewed zone.
  if (lower(result.zoneId) !== review.zone.id) refuse('email_zone_changed');
  return Object.freeze({
    hostname: review.hostname,
    alias,
    mailbox: review.consent.mailbox,
    zoneId: review.zone.id,
    ruleId: null
  });
}

export function createEmailAdapter({ provider, store, authorizations, boundary } = {}) {
  if (!boundary || typeof boundary.observeEmailRule !== 'function' ||
      typeof boundary.deleteEmailRule !== 'function')
    refuse('removal_provider_required');

  // Capture the created rule identity from a read-only observation. A missing
  // id is recorded honestly and revocation falls back to the exact
  // alias + destination lookup, which fails closed on a mismatch.
  async function withRuleId(receipt) {
    try {
      const observed = await boundary.observeEmailRule({
        zoneId: receipt.zoneId, alias: receipt.alias, destination: receipt.mailbox
      });
      return observed?.ruleId ? Object.freeze({ ...receipt, ruleId: observed.ruleId }) : receipt;
    } catch {
      return receipt;
    }
  }

  return Object.freeze({
    v: 1,
    service: 'email_routing',

    async apply({ review, authorizationId, resumesAuthorizationId } = {}) {
      // Fence the zone the shared consumer actually reads and uses. Checking
      // only its result would come after it had already created the rule.
      const zoneBoundProvider = {
        ...provider,
        async readOwnedZone(site, hostname) {
          if (typeof provider?.readOwnedZone !== 'function') refuse('owned_zone_required');
          const zone = await provider.readOwnedZone(site, hostname);
          if (zone && lower(zone.id) !== review.zone.id) refuse('email_zone_changed');
          return zone;
        }
      };
      return applyExisting({
        review, authorizationId, resumesAuthorizationId, store, authorizations,
        provider: zoneBoundProvider,
        expectPayload: payload => payload.hostname === review.hostname &&
          lower(payload.mailbox) === lower(review.consent.mailbox) &&
          payload.zoneId === review.zone.id,
        async accept(result, context) {
          return withRuleId(accept(result, context));
        },
        buildResult: async (receipt, alreadyComplete) => answer(review, receipt, alreadyComplete)
      });
    },

    async reconcile({ review, authorizationId } = {}) {
      return reconcileExisting({
        review, authorizationId, store, authorizations, provider,
        async observe({ receipt }) {
          const applied = receipt ?? {};
          let zone = applied.zoneId;
          if (!zone && typeof provider?.readOwnedZone === 'function') {
            const owned = await provider.readOwnedZone(
              { pagesProjectName: review.site.pagesProjectName,
                repositoryName: review.site.repositoryName,
                productionBranch: 'main', cloudflareAccountId: review.owner.cloudflareAccountId,
                githubUserId: review.owner.githubUserId, githubLogin: review.owner.githubLogin,
                pagesProjectId: review.site.pagesProjectId, repositoryId: review.site.repositoryId },
              review.hostname
            );
            zone = owned?.id;
          }
          const observed = await boundary.observeEmailRule({
            zoneId: zone,
            ruleId: applied.ruleId ?? undefined,
            alias: applied.alias ?? 'contact@' + review.hostname,
            destination: applied.mailbox ?? review.consent.mailbox
          });
          if (!observed) refuse('reconcile_resource_missing');
          return observed;
        },
        async accept(observed) {
          if (lower(observed.zoneId) !== review.zone.id) refuse('email_zone_changed');
          return Object.freeze({
            hostname: review.hostname,
            alias: observed.alias,
            mailbox: observed.destination,
            zoneId: observed.zoneId,
            ruleId: observed.ruleId ?? null
          });
        },
        buildResult: async (receipt, alreadyComplete) => answer(review, receipt, alreadyComplete)
      });
    },

    async revoke({ review, removalAuthorizationId } = {}) {
      return revokeExisting({
        review, removalAuthorizationId, store, authorizations,
        expectedResources: receipt => [{
          resourceKey: 'email_rule',
          providerName: receipt.alias,
          providerId: receipt.ruleId ?? 'alias:' + receipt.alias
        }],
        observe: async receipt => Boolean(await boundary.observeEmailRule({
          zoneId: receipt.zoneId,
          ruleId: receipt.ruleId ?? undefined,
          alias: receipt.alias,
          destination: receipt.mailbox
        })),
        remove: async (receipt, { assertCurrent } = {}) => {
          // Final identity read, then the fence immediately before the DELETE:
          // the authorization is re-checked after the GET, so a removal
          // authorization that changes during the read stops the deletion.
          const observed = await boundary.observeEmailRule({
            zoneId: receipt.zoneId,
            ruleId: receipt.ruleId ?? undefined,
            alias: receipt.alias,
            destination: receipt.mailbox
          });
          if (!observed) return { deleted: false };
          if (typeof assertCurrent !== 'function') refuse('removal_fence_required');
          await assertCurrent();
          return boundary.deleteEmailRule({ zoneId: receipt.zoneId, ruleId: observed.ruleId });
        },
        buildResult: async ({ receipt, deleted, alreadyAbsent, alreadyRevoked }) => ({
          kind: 'email-revocation',
          service: 'email_routing',
          hostname: receipt.hostname,
          alias: receipt.alias,
          ruleDeleted: deleted.includes('email_rule'),
          alreadyAbsent: alreadyAbsent.includes('email_rule'),
          alreadyRevoked,
          mxWritten: false,
          routingDisabled: false,
          mailboxDeleted: false,
          deliveryClaimed: false,
          note: 'Only the Launch & Own forwarding rule is removed. MX records, Email Routing, the ' +
            'zone and the destination mailbox stay with the owner.'
        })
      });
    }
  });
}
