// WS12 operational UX — wiring entry point.
//
// The installed-service inventory, the truthful status/evidence model, the
// open/manage links, published limits, and the update/revoke/uninstall action
// paths. Everything is route-less and injected: the wiring stream supplies the
// signed-in tenant fence, the WS4 job store, the WS10 registry, the shared
// lifecycle controller, the verified launch evidence and the route paths.
//
// Nothing here binds a route, calls a provider, reads a credential, writes a
// D1 row or changes release availability.

export { OperationalError, isOperationalError } from './errors.mjs';

export {
  EFFECTS,
  RECORD_KEYS,
  limitsViewFor,
  operationEffect,
  providersOf,
  resourceDescriptor,
  serviceDescriptor,
  uninstallRiskFor
} from './catalog.mjs';

export {
  EVIDENCE_LEVELS,
  EVIDENCE_STATES,
  INSTANCE_STATUSES,
  OPEN_PHASES,
  STATUS_VERSION,
  TERMINAL_PHASES,
  VERIFICATION_STATES,
  activityFor,
  compareJobs,
  evidenceLevel,
  isOpenPhase,
  isRemovalEvent,
  isTerminalPhase,
  levelsFor,
  mergeEvidence,
  mergeInstallEvidence,
  orderSummaries,
  summarizeJob
} from './status.mjs';

export {
  INVENTORY_KIND,
  INVENTORY_VERSION,
  PATH_KIND,
  PATH_VERSION,
  RECORD_KIND,
  RECORD_VERSION,
  STATUS_LABELS,
  STATUS_ORDER,
  assertRecord,
  DEFAULT_PATHS,
  mergePaths
} from './model.mjs';

export {
  PATH_KINDS,
  REVOCABLE_PROVIDERS,
  normalizeProviderConnections,
  servicePaths
} from './paths.mjs';

export { createOperationalActions } from './actions.mjs';

export {
  GIT_SHA40,
  createOperationalInventory
} from './inventory.mjs';

export {
  INVENTORY_CSS,
  SCREEN_VERSION,
  STATUS_DETAILS,
  detailBody,
  formatInventory,
  formatServiceRecord,
  formatTime,
  inventoryBody
} from './screens.mjs';
