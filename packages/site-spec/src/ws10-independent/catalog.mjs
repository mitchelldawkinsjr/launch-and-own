// WS10 deterministic catalog and reviewed manifest summary (M2 hub #313,
// work thread #336). Pure ESM: no Node built-ins, filesystem, network or
// callbacks.

import {
  WS10_CATALOG_SCHEMA,
  WS10_CATALOG_VERSION,
  WS10_CI_INTEGRATION,
  WS10_CONTRACT,
  WS10_DEPENDENCIES,
  WS10_OWNER_ACCEPTANCE_CONTRACT,
  WS10_REQUIRED_CHECK_COMMANDS,
  WS10_REQUIRED_PATHS,
  WS10_REVIEWED_LICENSES,
  WS10_SECURITY_POLICY,
  WS10_WIRING_PATCH
} from './contract.mjs';

export function buildWs10Catalog() {
  return Object.freeze({
    schema: WS10_CATALOG_SCHEMA,
    version: WS10_CATALOG_VERSION,
    contract: WS10_CONTRACT,
    dependencies: WS10_DEPENDENCIES,
    areas: WS10_CONTRACT.areas,
    checks: Object.freeze(WS10_REQUIRED_CHECK_COMMANDS.map(entry => Object.freeze({
      id: entry.id,
      command: entry.command,
      kind: entry.kind,
      required: entry.required,
      purpose: entry.purpose
    }))),
    licenses: WS10_REVIEWED_LICENSES,
    securityPolicy: WS10_SECURITY_POLICY,
    ownerAcceptance: WS10_OWNER_ACCEPTANCE_CONTRACT,
    reviewedPaths: WS10_REQUIRED_PATHS,
    wiring: Object.freeze({
      patch: WS10_WIRING_PATCH,
      ci: WS10_CI_INTEGRATION
    })
  });
}
