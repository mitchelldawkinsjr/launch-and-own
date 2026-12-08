// Typed provider allowlists.
//
// WS2 closes the operation registry and the provider set; WS3 closes the
// grant/scope catalogue. This module is the orchestration layer's allowlist on
// top: the exact set of provider adapters a job may dispatch through, checked
// once at assembly time and again at every dispatch.
//
// The registry is deliberately dumb and pure:
//   - an unknown provider key is refused (`allowlist_provider_unknown`);
//   - a provider WS2 does not know is refused (`allowlist_provider_unknown`);
//   - an adapter whose own provider field disagrees with its key is refused
//     (`allowlist_provider_mismatch`);
//   - an unwired provider (explicit `null`) fails closed at dispatch
//     (`allowlist_provider_missing`), exactly like WS2's inert adapter;
//   - an operation outside the WS2 registry, or belonging to another provider,
//     is refused (`allowlist_operation_unknown`,
//     `allowlist_operation_provider_mismatch`).
//
// No adapter is bundled here. The wiring stream registers the real provider
// adapters; tests and rehearsals register mock ones. Nothing in this file
// performs network I/O.

import {
  OPERATIONS,
  OPERATION_IDS,
  validateAdapter,
  getOperation
} from '../../src/ws2-provisioning/index.mjs';
import { deepFreeze } from '../../src/ws2-provisioning/canonical.mjs';
import { fail } from './errors.mjs';

export const ALLOWLIST_VERSION = 1;
export const PROVIDER_IDS = Object.freeze(['github', 'cloudflare']);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function assertProviderId(provider, code) {
  if (typeof provider !== 'string' || !PROVIDER_IDS.includes(provider)) {
    fail(code, 'Unknown provider ' + String(provider) + '; allowed: ' + PROVIDER_IDS.join(', '));
  }
  return provider;
}

export function createProviderRegistry({ adapters = {} } = {}) {
  if (!isPlainObject(adapters)) {
    fail('allowlist_invalid', 'adapters must be an object keyed by provider id');
  }
  const registered = new Map();
  for (const [provider, adapter] of Object.entries(adapters)) {
    assertProviderId(provider, 'allowlist_provider_unknown');
    if (adapter === null) {
      // Explicitly unwired: kept in the allowlist so dispatch fails closed
      // with a named provider instead of a silent fallback.
      registered.set(provider, null);
      continue;
    }
    try {
      validateAdapter(adapter);
    } catch (error) {
      fail('allowlist_adapter_invalid',
        'The ' + provider + ' adapter is not a valid WS2 adapter: ' + error.message,
        { provider, code: error.code });
    }
    if (adapter.provider !== provider) {
      fail('allowlist_provider_mismatch',
        'The adapter registered under ' + provider + ' serves ' + String(adapter.provider));
    }
    registered.set(provider, adapter);
  }

  function adapterFor(provider) {
    assertProviderId(provider, 'allowlist_provider_unknown');
    if (!registered.has(provider)) {
      fail('allowlist_provider_forbidden',
        'Provider ' + provider + ' is not on this deployment allowlist');
    }
    const adapter = registered.get(provider);
    if (adapter === null) {
      fail('allowlist_provider_missing',
        'No ' + provider + ' adapter is wired on this deployment');
    }
    return adapter;
  }

  function assertOperationAllowed(provider, operationId) {
    const adapter = adapterFor(provider);
    let operation;
    try {
      operation = getOperation(operationId);
    } catch (error) {
      fail('allowlist_operation_unknown',
        'Operation ' + String(operationId) + ' is not in the WS2 registry',
        { provider, operationId: String(operationId) });
    }
    if (operation.provider !== provider) {
      fail('allowlist_operation_provider_mismatch',
        'Operation ' + operationId + ' belongs to ' + operation.provider + ', not ' + provider,
        { provider, operationId });
    }
    if (!adapter.implementations[operationId]) {
      fail('allowlist_operation_unimplemented',
        'The ' + provider + ' adapter does not implement ' + operationId);
    }
    return operation;
  }

  return deepFreeze({
    v: ALLOWLIST_VERSION,
    adapterFor,
    assertOperationAllowed,
    providers: () => Object.freeze([...registered.keys()].sort()),
    implementedOperations(provider) {
      const adapter = registered.get(assertProviderId(provider, 'allowlist_provider_unknown'));
      return Object.freeze((adapter ? Object.keys(adapter.implementations) : []).sort());
    },
    describe() {
      const providers = {};
      for (const [provider, adapter] of [...registered.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        providers[provider] = Object.freeze({
          wired: adapter !== null,
          operations: Object.freeze((adapter ? Object.keys(adapter.implementations) : []).sort())
        });
      }
      return deepFreeze({
        v: ALLOWLIST_VERSION,
        kind: 'launch-and-own-provider-allowlist',
        providers: deepFreeze(providers),
        registrySize: OPERATION_IDS.length
      });
    }
  });
}

export { OPERATIONS };
