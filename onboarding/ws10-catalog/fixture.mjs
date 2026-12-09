// WS10 fixture adapter.
//
// A deliberately small, clearly-labelled extension that proves the SDK works
// without inventing a second service. It binds to the existing `analytics`
// WS2 service and one resource, is registered as `fixture_only`, and reuses
// the shared WS4/WS5 lifecycle exactly like a future real adapter would.
//
// The fixture is not a release. It is never fetchable from the browser, never
// registered by the hosted onboarding Worker, and reports `availability:
// not_available` on every result. Its manifest builder is code, not uploaded
// input: the caller supplies the trusted server fence and hostname.

import { createServiceManifest } from '../../src/ws2-provisioning/index.mjs';
import { refuse } from './errors.mjs';
import { createServiceRegistry, defineExtension } from './registry.mjs';
import { createExtensionAdapter } from './sdk.mjs';

export const FIXTURE_SERVICE = 'analytics';
export const FIXTURE_RESOURCE = 'analytics_site';
export const FIXTURE_LABEL = 'Visitor insights (SDK fixture)';

/** The only descriptor a fixture registry registers. */
export const FIXTURE_EXTENSION = defineExtension({
  kind: 'launch-and-own-service-extension',
  id: 'fixture.visitor-insights',
  service: FIXTURE_SERVICE,
  resourceKeys: [FIXTURE_RESOURCE],
  label: FIXTURE_LABEL,
  summary: 'Fixture adapter that registers one visitor-insights site through the shared lifecycle.',
  availability: 'fixture_only',
  notes: [
    'Fixture only: it exists to prove a new adapter reuses the shared lifecycle.',
    'It creates exactly the analytics site the WS2 catalogue already describes.'
  ],
  ownerActions: []
});

/**
 * The reviewed manifest builder for the fixture. It is a function, never a
 * caller-supplied manifest: the fence comes from the trusted server store and
 * the hostname from the verified site profile.
 */
export function fixtureManifestFor({ site, fence, hostname = null, kind = 'provision' } = {}) {
  if (kind !== 'provision') {
    refuse('fixture_manifest_kind', 'The fixture builder only builds provision manifests');
  }
  const chosen = hostname ?? (site?.hostnames?.length === 1 ? site.hostnames[0] : null);
  if (typeof chosen !== 'string' || !site?.hostnames?.includes(chosen)) {
    refuse('fixture_hostname_required',
      'The fixture needs one verified hostname; it never guesses the project address');
  }
  return createServiceManifest({
    service: FIXTURE_SERVICE,
    fence,
    resources: { [FIXTURE_RESOURCE]: { hostname: chosen } },
    facts: {
      providerPlan: 'free',
      manualStepsAcknowledged: ['analytics-privacy-acknowledgement']
    }
  });
}

/** A registry that contains the platform catalogue plus the one fixture. */
export function createFixtureRegistry() {
  return createServiceRegistry({ extensions: [FIXTURE_EXTENSION] });
}

/**
 * Build the fixture adapter over the shared lifecycle manager.
 *
 * @param {object} options
 * @param {object} options.registry  a registry that includes the fixture entry
 * @param {object} options.manager   the WS5 lifecycle manager
 * @param {Function} options.consentFor trusted server consent builder
 * @param {object} options.fence     the server-held WS2 tenant fence
 */
export function createFixtureAdapter({
  registry = createFixtureRegistry(), manager, consentFor, fence, hostname = null,
  ownerDecisions, readSite, authenticateOwner, now = () => Math.floor(Date.now() / 1000)
} = {}) {
  return createExtensionAdapter({
    registry,
    entry: registry.get(FIXTURE_EXTENSION.id),
    manager,
    consentFor,
    readSite,
    authenticateOwner,
    now,
    ...(ownerDecisions === undefined ? {} : { ownerDecisions }),
    manifestFor: input => fixtureManifestFor({ ...input, fence, hostname })
  });
}
