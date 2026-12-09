// WS10 — catalogue and extension SDK wiring entry point.
//
// A versioned trusted service registry, discovered-site detection, the
// dependency/permission/cost display model and the adapter SDK that binds a
// new adapter to the shared WS4/WS5 lifecycle. Everything here is pure: no
// fetch, no provider SDK, no credential read, no route, no uploaded manifest.
//
// The hosted onboarding Worker must not import this module until a separate
// release approval; the wiring stream binds it for the activation shell and the
// operational inventory.

export { CatalogError, isCatalogError, refuse } from './errors.mjs';

export {
  AVAILABILITIES,
  ENTRY_KINDS,
  EXTENSION_KIND,
  REGISTRY_KIND,
  REGISTRY_VERSION,
  SERVICE_SITE_RULES,
  SITE_RULE_KEYS,
  SITE_SOURCE_KINDS,
  createServiceRegistry,
  defineExtension,
  isTrustedExtension,
  refuseUploadedManifest
} from './registry.mjs';

export {
  SITE_PROFILE_KIND,
  SITE_PROFILE_VERSION,
  assertSiteProfile,
  detectSiteFiles,
  detectSiteProfile,
  sameSite
} from './sites.mjs';

export {
  COMPATIBILITY_STATES,
  COMPATIBILITY_VERSION,
  assertCompatible,
  assessCompatibility,
  compatibleServices,
  sitesForService
} from './compatibility.mjs';

export {
  DISPLAY_VERSION,
  LIFECYCLE_STEPS,
  describeBoard,
  describeService,
  formatServiceCard
} from './display.mjs';

export {
  ADAPTER_PHASES,
  ADAPTER_SDK_VERSION,
  OWNER_DECISION_KIND,
  OWNER_DECISION_VERSION,
  createExtensionAdapter,
  createOwnerDecisionLog
} from './sdk.mjs';

export {
  FIXTURE_EXTENSION,
  FIXTURE_LABEL,
  FIXTURE_RESOURCE,
  FIXTURE_SERVICE,
  createFixtureAdapter,
  createFixtureRegistry,
  fixtureManifestFor
} from './fixture.mjs';
