// Typed adapter interface and conformance checks.
//
// The contract defines *what* an adapter may be asked to do. The wiring stream
// supplies the implementation. An adapter is keyed by the closed operation
// registry; it cannot register a new operation, accept a URL, or receive a raw
// manifest. It receives one operation id, one deterministic identity, the typed
// params already validated for that operation, and the exact approval digest.
//
// The inert adapter exists so the contract layer can be wired before any
// provider implementation lands: every method fails closed instead of calling a
// provider. No code in this directory performs network I/O.

import { fail } from './errors.mjs';
import { deepFreeze, isDigest } from './canonical.mjs';
import { OPERATION_IDS, OPERATIONS, getOperation } from './operations.mjs';
import { validateManifest } from './manifest.mjs';
import { getService } from './services.mjs';
import { isIdentity } from './identity.mjs';

export const ADAPTER_VERSION = 1;
export const ADAPTER_METHODS = Object.freeze(['preflight', 'apply', 'observe', 'remove']);

const ADAPTER_KEYS = Object.freeze(['id', 'implementations', 'provider', 'v']);
const IMPLEMENTATION_KEYS = Object.freeze(['apply', 'observe', 'operation', 'preflight', 'remove', 'v']);
const CONTEXT_KEYS = Object.freeze([
  'approvalDigest', 'identity', 'manifestDigest', 'operationId', 'params', 'v'
]);
const RESULT_KEYS = Object.freeze(['error', 'outcome', 'output', 'provider']);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

export function validateAdapter(adapter) {
  if (!exactKeys(adapter, ADAPTER_KEYS)) fail('invalid_adapter', 'Adapter has unexpected or missing fields');
  if (adapter.v !== ADAPTER_VERSION) fail('invalid_adapter', 'Unsupported adapter version');
  if (adapter.provider !== 'github' && adapter.provider !== 'cloudflare') {
    fail('invalid_adapter', 'Adapter provider must be github or cloudflare');
  }
  if (typeof adapter.id !== 'string' || !/^[a-z][a-z0-9._-]{2,40}$/.test(adapter.id)) {
    fail('invalid_adapter', 'Adapter id is invalid');
  }
  if (!isPlainObject(adapter.implementations)) {
    fail('invalid_adapter', 'implementations must be an object');
  }
  const registered = OPERATION_IDS.filter(id => OPERATIONS[id].provider === adapter.provider);
  for (const [id, implementation] of Object.entries(adapter.implementations)) {
    if (!registered.includes(id)) {
      fail('unknown_operation', 'Adapter implements an operation outside its provider: ' + id);
    }
    if (!exactKeys(implementation, IMPLEMENTATION_KEYS)) {
      fail('invalid_adapter', 'Implementation ' + id + ' has unexpected or missing fields');
    }
    if (implementation.v !== ADAPTER_VERSION || implementation.operation !== id) {
      fail('invalid_adapter', 'Implementation version or operation id is invalid: ' + id);
    }
    const effect = OPERATIONS[id].effect;
    const deleteOperation = effect === 'delete';
    if (deleteOperation) {
      if (implementation.apply !== null) fail('invalid_adapter', 'Delete operations do not implement apply(): ' + id);
      if (typeof implementation.preflight !== 'function' || typeof implementation.observe !== 'function' ||
          typeof implementation.remove !== 'function') {
        fail('invalid_adapter', 'Delete implementation ' + id + ' needs preflight, observe and remove');
      }
    } else {
      if (implementation.remove !== null) fail('invalid_adapter', 'Only delete operations implement remove(): ' + id);
      if (typeof implementation.preflight !== 'function' || typeof implementation.observe !== 'function' ||
          typeof implementation.apply !== 'function') {
        fail('invalid_adapter', 'Implementation ' + id + ' needs preflight, apply and observe');
      }
    }
  }
  return true;
}

export function requiredOperations(manifest) {
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  const operations = [];
  for (const entry of normalized.resources) {
    const descriptor = service.resources.find(resource => resource.key === entry.key);
    const op = normalized.kind === 'uninstall'
      ? (entry.disposition === 'delete' ? descriptor.operations.remove : null)
      : descriptor.operations.apply;
    if (op) operations.push(Object.freeze({ resourceKey: descriptor.key, operation: op }));
  }
  return operations.sort((a, b) => a.operation.localeCompare(b.operation) ||
    a.resourceKey.localeCompare(b.resourceKey));
}

export function assertAdapterConformance(adapter, manifest) {
  validateAdapter(adapter);
  // One adapter serves one provider. Conformance is about the operations this
  // adapter must supply for the manifest, not the other provider's operations.
  const operations = requiredOperations(manifest)
    .filter(item => getOperation(item.operation).provider === adapter.provider);
  const missing = operations.filter(item => !adapter.implementations[item.operation]);
  if (missing.length) {
    fail('adapter_operation_missing', 'Adapter does not implement every operation in the manifest', { missing });
  }
  return deepFreeze({
    v: ADAPTER_VERSION,
    adapter: adapter.id,
    provider: adapter.provider,
    operations: Object.freeze(operations)
  });
}

export function assertAdapterContext(context) {
  if (!exactKeys(context, CONTEXT_KEYS)) fail('invalid_adapter_context', 'Adapter context has unexpected or missing fields');
  if (context.v !== ADAPTER_VERSION) fail('invalid_adapter_context', 'Unsupported adapter context version');
  getOperation(context.operationId);
  if (!isIdentity(context.identity)) fail('invalid_adapter_context', 'Adapter context needs a deterministic identity');
  if (!isPlainObject(context.params)) fail('invalid_adapter_context', 'Adapter context params must be an object');
  if (!isDigest(context.approvalDigest)) fail('invalid_adapter_context', 'Adapter context needs an approval digest');
  if (!isDigest(context.manifestDigest)) fail('invalid_adapter_context', 'Adapter context needs a manifest digest');
  return true;
}

export function validateAdapterResult(result, { effect = null } = {}) {
  if (!exactKeys(result, RESULT_KEYS)) fail('invalid_adapter_result', 'Adapter result has unexpected fields');
  const outcomes = effect === 'delete'
    ? ['applied', 'reused', 'deleted', 'failed', 'unknown', 'retained']
    : ['applied', 'reused', 'failed', 'unknown'];
  if (!outcomes.includes(result.outcome)) fail('invalid_adapter_result', 'Adapter result outcome is invalid');
  if (result.provider !== null && !exactKeys(result.provider, ['provider', 'resourceId', 'resourceName'])) {
    fail('invalid_adapter_result', 'Adapter result provider identity is invalid');
  }
  if (result.output !== null && !exactKeys(result.output, ['digest', 'revision'])) {
    fail('invalid_adapter_result', 'Adapter result output is invalid');
  }
  if (result.error !== null && !exactKeys(result.error, ['code', 'retryable'])) {
    fail('invalid_adapter_result', 'Adapter result error is invalid');
  }
  return result;
}

// Invocation is deliberately narrow: the adapter never sees the manifest,
// credentials, a URL or another operation's params.
export async function invokeAdapter(adapter, { method, context } = {}) {
  validateAdapter(adapter);
  if (!ADAPTER_METHODS.includes(method)) fail('invalid_adapter_method', 'Unknown adapter method');
  assertAdapterContext(context);
  const implementation = adapter.implementations[context.operationId];
  if (!implementation) fail('adapter_operation_missing', 'Adapter does not implement ' + context.operationId);
  const fn = implementation[method];
  if (typeof fn !== 'function') fail('adapter_method_missing', 'Adapter has no ' + method + ' for this operation');
  const result = await fn(context);
  if (method === 'apply' || method === 'remove') {
    return validateAdapterResult(result, { effect: getOperation(context.operationId).effect });
  }
  if (method === 'preflight') {
    if (!isPlainObject(result) || typeof result.ok !== 'boolean') {
      fail('invalid_adapter_result', 'Adapter preflight must return {ok, observations}');
    }
  }
  return result;
}

export function createInertAdapter(provider) {
  if (provider !== 'github' && provider !== 'cloudflare') {
    fail('invalid_adapter', 'Provider must be github or cloudflare');
  }
  const implementations = {};
  for (const id of OPERATION_IDS.filter(candidate => OPERATIONS[candidate].provider === provider)) {
    const refuse = async () => {
      fail('adapter_not_configured', 'No provider adapter is wired for ' + id);
    };
    implementations[id] = Object.freeze({
      v: ADAPTER_VERSION,
      operation: id,
      preflight: refuse,
      apply: OPERATIONS[id].effect === 'delete' ? null : refuse,
      observe: refuse,
      remove: OPERATIONS[id].effect === 'delete' ? refuse : null
    });
  }
  return deepFreeze({
    v: ADAPTER_VERSION,
    id: 'inert-' + provider,
    provider,
    implementations
  });
}

export const ADAPTER_CONTRACT = Object.freeze({
  v: ADAPTER_VERSION,
  methods: Object.freeze({
    preflight: 'Read provider evidence for one operation. Pure: no mutation.',
    apply: 'Perform the one approved operation. Returns an applied/reused/failed/unknown outcome.',
    observe: 'Read the resource back for reconciliation. Never mutates.',
    remove: 'Delete only the recorded resource. Only on delete operations; requires an uninstall approval.'
  }),
  context: Object.freeze({
    v: 'adapter context version',
    operationId: 'one id from the closed registry',
    identity: 'deterministic resource identity',
    params: 'typed params already validated for the operation',
    manifestDigest: 'the exact manifest digest',
    approvalDigest: 'the exact approval digest'
  }),
  forbidden: Object.freeze([
    'adapter never receives a URL, method, header, body or credential from a manifest',
    'adapter never sees the whole manifest or another resource params',
    'adapter never registers operation ids',
    'adapter never returns a secret or a provider URL'
  ])
});
