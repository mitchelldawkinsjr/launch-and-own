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
import { canonicalJson, deepFreeze, digestOf, isDigest } from './canonical.mjs';
import { OPERATION_IDS, OPERATIONS, getOperation } from './operations.mjs';
import { assertOperationParams } from './operations.mjs';
import { validateManifest, assertNoCredentialMaterial } from './manifest.mjs';
import { getService } from './services.mjs';
import {
  isIdentity, resourceIdentity, sameFence,
  PROVIDER_RESOURCE_ID, PROVIDER_RESOURCE_NAME
} from './identity.mjs';

export const ADAPTER_VERSION = 1;
export const ADAPTER_METHODS = Object.freeze(['preflight', 'apply', 'observe', 'remove']);

const ADAPTER_KEYS = Object.freeze(['id', 'implementations', 'provider', 'v']);
const IMPLEMENTATION_KEYS = Object.freeze(['apply', 'observe', 'operation', 'preflight', 'remove', 'v']);
const CONTEXT_KEYS = Object.freeze([
  'approvalDigest', 'identity', 'manifestDigest', 'operationId', 'params', 'v'
]);
const RESULT_KEYS = Object.freeze(['error', 'outcome', 'output', 'provider']);
const PREFLIGHT_RESULT_KEYS = Object.freeze(['observations', 'ok']);
const OBSERVATION_KEYS = Object.freeze(['code', 'state']);
const OBSERVE_RESULT_KEYS = Object.freeze(['error', 'found', 'output', 'provider']);
const PROVIDER_KEYS = Object.freeze(['provider', 'resourceId', 'resourceName']);
const OUTPUT_KEYS = Object.freeze(['digest', 'revision']);
const ERROR_KEYS = Object.freeze(['code', 'retryable']);
const OBSERVATION_STATES = Object.freeze(['satisfied', 'missing', 'unknown', 'manual']);
const ERROR_CODE = /^[a-z][a-z0-9_:-]{2,80}$/;
const REVISION = /^[A-Za-z0-9._:-]{1,128}$/;
const PROVIDERS = Object.freeze(['github', 'cloudflare']);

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

function sameJson(a, b) {
  try {
    return canonicalJson(a) === canonicalJson(b);
  } catch {
    return false;
  }
}

function assertProviderIdentity(provider, { effect, outcome, adapter, identity } = {}) {
  if (!exactKeys(provider, PROVIDER_KEYS)) {
    fail('invalid_adapter_result', 'Adapter result provider identity has unexpected or missing fields');
  }
  if (!PROVIDERS.includes(provider.provider)) {
    fail('invalid_adapter_result', 'Adapter result provider is unknown');
  }
  if (typeof provider.resourceId !== 'string' || !PROVIDER_RESOURCE_ID.test(provider.resourceId)) {
    fail('invalid_adapter_result', 'Adapter result provider resourceId is invalid');
  }
  if (typeof provider.resourceName !== 'string' || !PROVIDER_RESOURCE_NAME.test(provider.resourceName)) {
    fail('invalid_adapter_result', 'Adapter result provider resourceName is invalid');
  }
  if (adapter && provider.provider !== adapter.provider) {
    fail('invalid_adapter_result', 'Adapter returned a resource for another provider');
  }
  if (identity && provider.resourceName !== identity.providerName) {
    fail('invalid_adapter_result', 'Adapter returned a resource with another deterministic name');
  }
  if (outcome === 'deleted' && effect !== 'delete') {
    fail('invalid_adapter_result', 'A non-delete operation cannot return deleted');
  }
}

function validateOutput(output) {
  if (!exactKeys(output, OUTPUT_KEYS)) {
    fail('invalid_adapter_result', 'Adapter result output has unexpected or missing fields');
  }
  if (output.digest !== null && !isDigest(output.digest)) {
    fail('invalid_adapter_result', 'Adapter result output.digest is invalid');
  }
  if (output.revision !== null && (typeof output.revision !== 'string' ||
      !REVISION.test(output.revision))) {
    fail('invalid_adapter_result', 'Adapter result output.revision is invalid');
  }
}

function validateError(error) {
  if (!exactKeys(error, ERROR_KEYS)) {
    fail('invalid_adapter_result', 'Adapter result error has unexpected or missing fields');
  }
  if (typeof error.code !== 'string' || !ERROR_CODE.test(error.code)) {
    fail('invalid_adapter_result', 'Adapter result error.code is invalid');
  }
  if (typeof error.retryable !== 'boolean') {
    fail('invalid_adapter_result', 'Adapter result error.retryable must be boolean');
  }
}

function validateWriteResult(result, { effect, adapter, identity }) {
  if (!exactKeys(result, RESULT_KEYS)) fail('invalid_adapter_result', 'Adapter result has unexpected fields');
  const outcomes = effect === 'delete'
    ? ['applied', 'reused', 'deleted', 'failed', 'unknown', 'retained']
    : ['applied', 'reused', 'failed', 'unknown'];
  if (!outcomes.includes(result.outcome)) fail('invalid_adapter_result', 'Adapter result outcome is invalid');

  if (result.provider !== null) assertProviderIdentity(result.provider, { effect, outcome: result.outcome, adapter, identity });
  if (result.output !== null) validateOutput(result.output);
  if (result.error !== null) validateError(result.error);

  if (['applied', 'reused'].includes(result.outcome)) {
    if (!isPlainObject(result.provider) || !isPlainObject(result.output) || !isDigest(result.output.digest)) {
      fail('invalid_adapter_result', 'An applied or reused result records a provider resource and output digest');
    }
    if (result.error !== null) fail('invalid_adapter_result', 'A successful result cannot carry an error');
  }
  if (result.outcome === 'deleted') {
    if (!isPlainObject(result.provider) || !isPlainObject(result.output) || result.output.digest !== null) {
      fail('invalid_adapter_result', 'A deleted result records the provider resource and no new digest');
    }
    if (result.error !== null) fail('invalid_adapter_result', 'A deleted result cannot carry an error');
  }
  if (result.outcome === 'retained') {
    if (!isPlainObject(result.provider) || result.error !== null) {
      fail('invalid_adapter_result', 'A retained result records the retained provider resource without an error');
    }
  }
  if (result.outcome === 'failed') {
    if (!isPlainObject(result.error) || result.output !== null) {
      fail('invalid_adapter_result', 'A failed result carries a stable error and no output');
    }
  }
  if (result.outcome === 'unknown') {
    if (result.output !== null || result.error !== null) {
      fail('invalid_adapter_result', 'An unknown result claims no output and no provider error');
    }
  }

  return deepFreeze({
    outcome: result.outcome,
    provider: result.provider === null ? null : deepFreeze({
      provider: result.provider.provider,
      resourceId: result.provider.resourceId,
      resourceName: result.provider.resourceName
    }),
    output: result.output === null ? null : deepFreeze({
      digest: result.output.digest,
      revision: result.output.revision
    }),
    error: result.error === null ? null : deepFreeze({
      code: result.error.code,
      retryable: result.error.retryable
    })
  });
}

function validatePreflightResult(result) {
  if (!exactKeys(result, PREFLIGHT_RESULT_KEYS)) {
    fail('invalid_adapter_result', 'Adapter preflight must return exactly {ok, observations}');
  }
  if (typeof result.ok !== 'boolean') {
    fail('invalid_adapter_result', 'Adapter preflight ok must be boolean');
  }
  if (!Array.isArray(result.observations)) {
    fail('invalid_adapter_result', 'Adapter preflight observations must be an array');
  }
  const observations = result.observations.map(observation => {
    if (!exactKeys(observation, OBSERVATION_KEYS)) {
      fail('invalid_adapter_result', 'Adapter preflight observation has unexpected or missing fields');
    }
    if (typeof observation.code !== 'string' || !ERROR_CODE.test(observation.code)) {
      fail('invalid_adapter_result', 'Adapter preflight observation code is invalid');
    }
    if (!OBSERVATION_STATES.includes(observation.state)) {
      fail('invalid_adapter_result', 'Adapter preflight observation state is invalid');
    }
    return deepFreeze({ code: observation.code, state: observation.state });
  });
  return deepFreeze({ ok: result.ok, observations: Object.freeze(observations) });
}

function validateObserveResult(result, { adapter, identity }) {
  if (!exactKeys(result, OBSERVE_RESULT_KEYS)) {
    fail('invalid_adapter_result', 'Adapter observe result has unexpected or missing fields');
  }
  if (typeof result.found !== 'boolean') {
    fail('invalid_adapter_result', 'Adapter observe found must be boolean');
  }
  if (result.provider !== null) assertProviderIdentity(result.provider, { outcome: 'applied', adapter, identity });
  if (result.output !== null) validateOutput(result.output);
  if (result.error !== null) validateError(result.error);
  if (result.found) {
    if (!isPlainObject(result.provider)) {
      fail('invalid_adapter_result', 'A found observation records the provider resource');
    }
    if (result.error !== null) fail('invalid_adapter_result', 'A found observation cannot carry an error');
  } else if (result.provider !== null || result.output !== null) {
    fail('invalid_adapter_result', 'An absent observation records no provider resource or output');
  }
  return deepFreeze({
    found: result.found,
    provider: result.provider === null ? null : deepFreeze({
      provider: result.provider.provider,
      resourceId: result.provider.resourceId,
      resourceName: result.provider.resourceName
    }),
    output: result.output === null ? null : deepFreeze({
      digest: result.output.digest,
      revision: result.output.revision
    }),
    error: result.error === null ? null : deepFreeze({
      code: result.error.code,
      retryable: result.error.retryable
    })
  });
}

export function validateAdapterResult(result, options = {}) {
  const { method = 'apply', effect = null, adapter = null, identity = null } = options;
  assertNoCredentialMaterial(result, '$adapterResult');
  if (method === 'preflight') return validatePreflightResult(result);
  if (method === 'observe') return validateObserveResult(result, { adapter, identity });
  return validateWriteResult(result, { effect, adapter, identity });
}

export function assertAdapterContext(context, { manifest, adapter, baseManifest, approval } = {}) {
  if (!exactKeys(context, CONTEXT_KEYS)) fail('invalid_adapter_context', 'Adapter context has unexpected or missing fields');
  if (context.v !== ADAPTER_VERSION) fail('invalid_adapter_context', 'Unsupported adapter context version');
  const operation = getOperation(context.operationId);
  if (!isIdentity(context.identity)) fail('invalid_adapter_context', 'Adapter context needs a deterministic identity');
  if (!isPlainObject(context.params)) fail('invalid_adapter_context', 'Adapter context params must be an object');
  // Params are checked against the selected operation before the adapter is
  // reachable; an implementation can never receive an undeclared field.
  assertOperationParams(context.operationId, context.params);
  if (!isDigest(context.approvalDigest)) fail('invalid_adapter_context', 'Adapter context needs an approval digest');
  if (!isDigest(context.manifestDigest)) fail('invalid_adapter_context', 'Adapter context needs a manifest digest');

  if (!manifest) {
    fail('invalid_adapter_context', 'Adapter context must be bound to the manifest it was approved with');
  }
  const normalized = validateManifest(manifest);
  if (context.manifestDigest !== digestOf(normalized)) {
    fail('invalid_adapter_context', 'Adapter context is bound to another manifest');
  }

  // An uninstall context derives its removal target from a base manifest, so
  // that base is bound to the approved uninstall before anything is derived
  // from it: digest, service and tenant fence must all match. A base from
  // another site or service would otherwise steer a genuine approval at
  // someone else's resource.
  let source = normalized;
  if (normalized.kind === 'uninstall') {
    if (!baseManifest) {
      fail('invalid_adapter_context', 'An uninstall adapter context needs the base manifest');
    }
    const base = validateManifest(baseManifest);
    if (base.kind === 'uninstall') {
      fail('invalid_adapter_context', 'An uninstall base manifest cannot itself be an uninstall');
    }
    if (base.service !== normalized.service) {
      fail('invalid_adapter_context', 'The uninstall base manifest names another service');
    }
    if (!sameFence(base.fence, normalized.fence)) {
      fail('invalid_adapter_context', 'The uninstall base manifest belongs to another tenant fence');
    }
    if (digestOf(base) !== normalized.base.manifestDigest) {
      fail('invalid_adapter_context', 'The uninstall base manifest is not the approved base');
    }
    source = base;
  }
  const service = getService(normalized.service);
  const descriptor = service.resources.find(resource => resource.key === context.identity.resourceKey);
  if (!descriptor || descriptor.manual) {
    fail('invalid_adapter_context', 'Adapter context names an unknown or manual resource');
  }
  if (descriptor.provider !== operation.provider) {
    fail('invalid_adapter_context', 'Adapter operation provider differs from the resource provider');
  }
  if (!operation.resourceKinds.includes(descriptor.kind)) {
    fail('invalid_adapter_context', 'Adapter operation does not serve this resource kind');
  }
  if (adapter && descriptor.provider !== adapter.provider) {
    fail('invalid_adapter_context', 'Adapter context belongs to another provider');
  }

  const sourceEntry = source.resources.find(resource => resource.key === descriptor.key);
  if (!sourceEntry) fail('invalid_adapter_context', 'Adapter context resource is absent from its source manifest');
  const uninstallEntry = normalized.kind === 'uninstall'
    ? normalized.resources.find(resource => resource.key === descriptor.key)
    : null;
  const expectedOperation = normalized.kind === 'uninstall'
    ? (uninstallEntry?.disposition === 'delete' ? descriptor.operations.remove : null)
    : descriptor.operations.apply;
  if (!expectedOperation || context.operationId !== expectedOperation) {
    fail('invalid_adapter_context', 'Adapter operation is not the approved operation for this resource');
  }

  const expectedIdentity = resourceIdentity({
    fence: source.fence,
    serviceId: normalized.service,
    descriptor,
    params: sourceEntry.params
  });
  if (!sameJson(context.identity, expectedIdentity)) {
    fail('invalid_adapter_context', 'Adapter identity does not match the approved deterministic identity');
  }
  if (normalized.kind === 'uninstall') {
    if (!sameJson(context.params, {})) {
      fail('invalid_adapter_context', 'An uninstall adapter context carries no resource params');
    }
  } else if (!sameJson(context.params, sourceEntry.params)) {
    fail('invalid_adapter_context', 'Adapter params are not the approved resource params');
  }

  if (approval) {
    if (approval.approvalDigest !== context.approvalDigest ||
        approval.manifestDigest !== context.manifestDigest ||
        approval.decision !== normalized.kind) {
      fail('invalid_adapter_context', 'Adapter context does not match the approved envelope');
    }
    if (normalized.kind === 'uninstall') {
      // The removal target must be the one the owner approved: bind the
      // derived identity to the resource entry inside the approval envelope,
      // not just to the manifest digests.
      const scoped = Array.isArray(approval.scope?.resources)
        ? approval.scope.resources.find(item => item?.key === descriptor.key)
        : null;
      if (!scoped || scoped.identityDigest !== context.identity.identityDigest ||
          scoped.providerName !== context.identity.providerName) {
        fail('invalid_adapter_context', 'The removal target is outside the approved uninstall scope');
      }
    }
  }
  return true;
}

// Invocation is deliberately narrow: the adapter never sees the manifest,
// credentials, a URL or another operation's params. The boundary re-validates
// the params, the identity and the manifest before every call, and sanitizes
// what comes back before any caller can persist it.
export async function invokeAdapter(adapter, {
  method, context, manifest, baseManifest, approval, attemptId, targetProvider
} = {}) {
  validateAdapter(adapter);
  if (!ADAPTER_METHODS.includes(method)) fail('invalid_adapter_method', 'Unknown adapter method');
  assertAdapterContext(context, { manifest, adapter, baseManifest, approval });
  const implementation = adapter.implementations[context.operationId];
  if (!implementation) fail('adapter_operation_missing', 'Adapter does not implement ' + context.operationId);
  const fn = implementation[method];
  if (typeof fn !== 'function') fail('adapter_method_missing', 'Adapter has no ' + method + ' for this operation');
  const operation = getOperation(context.operationId);
  if (method === 'remove' && operation.effect !== 'delete') {
    fail('invalid_adapter_method', 'remove() is only valid for a delete operation');
  }
  if (method === 'apply' && operation.effect === 'delete') {
    fail('invalid_adapter_method', 'apply() is not valid for a delete operation');
  }
  const metadata = {};
  if (attemptId !== undefined) {
    if (!['apply', 'remove'].includes(method) ||
        typeof attemptId !== 'string' || !/^[a-z0-9-]{8,64}$/.test(attemptId)) {
      fail('invalid_adapter_context', 'Only a write may carry an attempt identifier');
    }
    metadata.attemptId = attemptId;
  }
  if (targetProvider !== undefined) {
    const deleting = operation.effect === 'delete' && ['remove', 'observe'].includes(method);
    const updating = manifest.kind === 'update' && operation.effect !== 'delete' &&
      ['apply', 'observe'].includes(method);
    if ((!deleting && !updating) ||
        !exactKeys(targetProvider, PROVIDER_KEYS) || targetProvider.provider !== adapter.provider ||
        targetProvider.resourceName !== context.identity.providerName ||
        typeof targetProvider.resourceId !== 'string' || !PROVIDER_RESOURCE_ID.test(targetProvider.resourceId)) {
      fail('invalid_adapter_context', 'The provider target must match the approved resource identity');
    }
    metadata.targetResourceId = targetProvider.resourceId;
  }
  const result = Object.keys(metadata).length
    ? await fn(deepFreeze(context), deepFreeze(metadata))
    : await fn(deepFreeze(context));
  const validated = validateAdapterResult(result, {
    method,
    effect: operation.effect,
    adapter,
    identity: context.identity
  });
  if (targetProvider && manifest.kind === 'update' && validated.provider &&
      validated.provider.resourceId !== targetProvider.resourceId) {
    fail('provider_resource_mismatch', 'Update evidence names a different installed resource');
  }
  return validated;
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
