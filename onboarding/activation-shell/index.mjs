// WS6 — browser activation shell, wiring entry point.
//
// The request surface the wiring stream binds to its router: the truthful
// availability board, the Add → review → missing-provider-consent → progress
// → verified open/manage flow, and the recovery actions, all driven through
// the WS5 lifecycle manager over the WS4 engine. Nothing here owns a route,
// a credential or a provider call.

export {
  SHELL_STATES,
  FOUNDATION_SERVICE,
  EXTERNAL_SETUP_SERVICES,
  discoveredSlug,
  fenceForSite,
  missingConsentFor,
  serviceBoard,
  verifiedActions,
  verifiedHostnames,
  verifiedLaunchEvidence,
  withVerifiedLaunchDependency
} from './availability.mjs';

export {
  SERVICE_INPUTS,
  SERVICE_HOSTNAME_SELECTIONS,
  serviceInputSpec,
  validateOwnerInputs
} from './inputs.mjs';

export {
  SHELL_CSS,
  STATE_LABELS,
  STATE_DETAILS,
  RESOURCE_LABELS,
  HONEST_MESSAGES,
  honestMessageFor,
  consentBody,
  emptyBoardBody,
  liveBody,
  lostContextBody,
  lostContextTitle,
  progressBody,
  refusalBody,
  reviewBody,
  rollbackBody,
  servicesBody,
  siteChooserBody,
  staleBody
} from './screens.mjs';

export {
  auditScreen,
  assertScreenHonest
} from './audit.mjs';

export {
  SHELL_VERSION,
  createActivationContext,
  createActivationShell
} from './shell.mjs';
