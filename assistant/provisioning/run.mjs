// WS9: execution of the assistant manifest through the shared WS2 adapter and
// lifecycle contracts.
//
// This is the smallest honest executor for the customer-run setup path. It does
// not re-implement the WS4 hosted engine (that engine owns the server-side
// evidence collector and WS3 write permits, and the #165 epic owns the hosted
// handoff). What it does reuse, verbatim:
//
//   manifest        validateManifest / assistantPlan from `contract.mjs`
//   approval        verifyApproval before the run and before every write
//   adapter         assertAdapterConformance + invokeAdapter (typed context)
//   receipts        validateReceipt + verifyReceiptChain (resume + ambiguity)
//   uninstall       buildUninstallPlan (reverse order, data acknowledgement)
//   lifecycle       canTransition / summarizeLifecycle
//
// Resume is decided by the receipt chain, never by a local counter: a resource
// with a terminal receipt is skipped, an ambiguous one blocks the run until it
// is reconciled, and a failed one stops the run. An invalid chain is refused
// before any mutation. Uninstall deletes only what the owner approved and
// retains the repository; a re-authorization is checked immediately before
// every provider call, and losing it preserves the receipts recorded so far.

import {
  ADAPTER_VERSION,
  RECEIPT_KIND,
  RECEIPT_VERSION,
  assertAdapterConformance,
  buildUninstallPlan,
  canTransition,
  createInertAdapter,
  digestOf,
  getService,
  invokeAdapter,
  summarizeLifecycle,
  validateManifest,
  validateReceipt,
  verifyReceiptChain
} from '../../src/ws2-provisioning/index.mjs';
import {
  assistantLifecyclePath,
  assistantPlan,
  assistantSourceArtifact,
  verifyAssistantApproval
} from './contract.mjs';

export const ASSISTANT_RUN_VERSION = 1;
export const ASSISTANT_PROVIDERS = Object.freeze(['github', 'cloudflare']);
const ATTEMPT_ID = /^[a-z0-9-]{8,64}$/;

function fail(code, message, details) {
  throw Object.assign(new Error(message), {
    name: 'AssistantRunError',
    code,
    ...(details ? { details } : {})
  });
}

// A clock that never invents future timestamps. Every receipt in one call
// shares the caller's current second; attempts, not fabricated seconds,
// distinguish repeated writes. Passing a function is how a wiring stream
// supplies real time — and lets a caller prove that authorization is checked
// again after time has passed.
function makeClock(source) {
  const read = () => {
    const value = typeof source === 'function' ? source() : source;
    if (!Number.isSafeInteger(value) || value < 1) {
      fail('invalid_run_time', 'The clock must return epoch seconds');
    }
    return value;
  };
  return { peek: read, next: read };
}

function attemptId(resourceKey, attempt) {
  const id = 'attempt-' + String(attempt) + '-' + String(resourceKey).replaceAll('_', '-');
  if (!ATTEMPT_ID.test(id)) fail('invalid_attempt_id', 'Attempt id is invalid: ' + id);
  return id;
}

// One adapter per provider, conformance-checked against this exact manifest.
function adaptersFor(manifest, adapters = {}) {
  const selected = new Map();
  for (const provider of ASSISTANT_PROVIDERS) {
    const adapter = adapters[provider] ?? createInertAdapter(provider);
    assertAdapterConformance(adapter, manifest);
    selected.set(provider, adapter);
  }
  return selected;
}

function contextFor({ manifest, approval, step, params }) {
  return {
    v: ADAPTER_VERSION,
    operationId: step.operationId,
    identity: step.identity,
    params,
    manifestDigest: digestOf(manifest),
    approvalDigest: approval.approvalDigest
  };
}

function receiptFor({
  manifest, approval, step, attempt, provider, outcome, output, error,
  startedAt, finishedAt
}) {
  const receipt = {
    v: RECEIPT_VERSION,
    kind: RECEIPT_KIND,
    receiptId: 'assistant-' + String(step.resourceKey).replaceAll('_', '-') + '-' + String(attempt),
    approvalId: approval.approvalId,
    approvalDigest: approval.approvalDigest,
    fence: manifest.fence,
    service: manifest.service,
    resourceKey: step.resourceKey,
    operationId: step.operationId,
    attempt,
    identityDigest: step.identity.identityDigest,
    idempotencyKey: step.identity.idempotencyKey,
    provider,
    outcome,
    output,
    error,
    reconcile: {
      required: outcome === 'unknown',
      reason: outcome === 'unknown' ? 'the provider response was not observed' : ''
    },
    startedAt,
    finishedAt
  };
  return validateReceipt(receipt, { manifest });
}

// Shared lifecycle path check: a reported state the transition table no longer
// reaches is a contract drift, not a cosmetic status.
function lifecycleFor(decision, target) {
  const path = assistantLifecyclePath(decision);
  if (decision === 'provision') {
    const provisioning = path.indexOf('provisioning');
    const head = path.slice(0, provisioning + 1);
    if (target === 'provisioning') return Object.freeze(head);
    if (['failed', 'reconciling', 'needs_reauthorization'].includes(target)) {
      if (!canTransition('provisioning', target)) {
        fail('assistant_lifecycle_drift', 'The shared lifecycle no longer allows provisioning -> ' + target);
      }
      return Object.freeze([...head, target]);
    }
    const index = path.indexOf(target);
    if (index < 0) fail('assistant_lifecycle_drift', 'Unknown provision state ' + target);
    return Object.freeze(path.slice(0, index + 1));
  }
  if (decision === 'uninstall') {
    const head = path.indexOf('uninstalling') >= 0
      ? path.slice(0, path.indexOf('uninstalling') + 1)
      : Object.freeze(['live', 'uninstalling']);
    if (target === 'uninstalling') return Object.freeze(head);
    if (!canTransition('uninstalling', target)) {
      fail('assistant_lifecycle_drift', 'The shared lifecycle no longer allows uninstalling -> ' + target);
    }
    return Object.freeze([...head, target]);
  }
  fail('assistant_lifecycle_drift', 'Decision ' + String(decision) + ' has no assistant lifecycle path');
}

function assertReachable(decision, target) {
  const path = lifecycleFor(decision, target);
  for (let index = 1; index < path.length; index += 1) {
    if (!canTransition(path[index - 1], path[index])) {
      fail('assistant_lifecycle_drift', 'Unreachable ' + decision + ' path ' + path.join(' -> '));
    }
  }
  return path;
}

function manualRequirements(manifest) {
  return getService(manifest.service).requires
    .filter(requirement => requirement.kind === 'manual')
    .map(requirement => Object.freeze({
      id: requirement.id,
      description: requirement.description
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function resultFor({
  manifest, approval, plan, chain, lifecycle, manualSteps, nextActions, writes, receipts
}) {
  return Object.freeze({
    v: ASSISTANT_RUN_VERSION,
    service: manifest.service,
    decision: manifest.kind,
    manifestDigest: digestOf(manifest),
    approvalDigest: approval.approvalDigest,
    lifecycle,
    summary: summarizeLifecycle(lifecycle),
    resources: chain.resources,
    manualSteps,
    nextActions,
    writes: Object.freeze(writes),
    receipts: Object.freeze(receipts),
    plan,
    chain: Object.freeze({
      ok: chain.ok,
      complete: chain.complete,
      codes: chain.codes,
      resumeFrom: chain.resumeFrom,
      requiresReconciliation: chain.requiresReconciliation,
      nextActions: chain.nextActions,
      receiptCount: chain.receiptCount
    })
  });
}

// A chain that is not valid cannot authorise a resume. Waiting for a later
// write to notice is exactly how a receipt from another approval would be
// dropped from progress and the same resource created twice.
function assertChainValid(chain) {
  if (chain.ok) return chain;
  fail('assistant_receipt_chain_invalid',
    'The recorded receipts are not a valid chain for this approval; reconcile or discard them',
    { codes: chain.codes });
}

// Provision or resume. `receipts` are the prior attempts; the chain decides
// what is already terminal. Authorization is re-checked immediately before
// each write, so an approval that expires mid-run stops the run with its
// recorded progress intact.
export async function runAssistantProvisioning({
  manifest, approval, preflight, adapters = {}, receipts = [], now = Math.floor(Date.now() / 1000),
  supersededApprovals = {}, onStep
} = {}) {
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'provision') {
    fail('assistant_manifest_kind', 'runAssistantProvisioning needs a provision manifest');
  }
  const clock = makeClock(now);
  const initial = verifyAssistantApproval({
    approval, manifest: normalized, preflight, now: clock.peek()
  });
  if (!initial.ok) {
    fail(initial.code ?? 'approval_invalid', initial.detail ?? 'The approval could not be verified');
  }
  const plan = assistantPlan({ manifest: normalized });
  const selected = adaptersFor(normalized, adapters);
  const service = getService(normalized.service);
  const manual = manualRequirements(normalized);
  const manualSteps = manual.map(step => Object.freeze({ ...step, confirmed: false }));

  // Every recorded receipt must belong to this approval, or to an approval the
  // caller explicitly declared superseded by it. A receipt from any other
  // approval is an invalid chain, refused before the first mutation.
  const verify = (list, at) => assertChainValid(verifyReceiptChain({
    manifest: normalized,
    approval,
    receipts: list,
    ...(Object.keys(supersededApprovals).length ? { supersededApprovals } : {}),
    now: at
  }));
  let chain = verify(receipts, clock.peek());
  const writes = [];

  if (chain.requiresReconciliation.length) {
    return resultFor({
      manifest: normalized, approval, plan, chain,
      lifecycle: 'reconciling',
      manualSteps,
      nextActions: Object.freeze(chain.requiresReconciliation.map(resourceKey => Object.freeze({
        action: 'reconcile', resourceKey
      }))),
      writes, receipts
    });
  }

  const all = [...receipts];
  for (const step of plan.steps) {
    if (step.kind !== 'provider') continue;
    const current = chain.resources[step.resourceKey]?.state;
    if (current === 'applied' || current === 'reused') continue;
    if (current === 'unknown') break;

    // Re-read authorization now. A digest checked at entry says nothing about
    // the write that happens seconds later.
    const reauthorized = verifyAssistantApproval({
      approval, manifest: normalized, preflight, now: clock.peek()
    });
    if (!reauthorized.ok) {
      chain = verify(all, clock.peek());
      assertReachable('provision', 'needs_reauthorization');
      return resultFor({
        manifest: normalized, approval, plan, chain,
        lifecycle: 'needs_reauthorization',
        manualSteps,
        nextActions: Object.freeze([Object.freeze({ action: 'reauthorize' })]),
        writes, receipts: all
      });
    }

    const entry = normalized.resources.find(resource => resource.key === step.resourceKey);
    if (!entry) fail('assistant_manifest_changed', 'Resource ' + step.resourceKey + ' is absent from the manifest');
    const descriptor = service.resources.find(resource => resource.key === step.resourceKey);
    if (descriptor?.dependsOn?.length) {
      for (const dependency of descriptor.dependsOn) {
        const dependencyState = chain.resources[dependency]?.state;
        if (!['applied', 'reused', 'manual'].includes(dependencyState)) {
          fail('assistant_dependency_pending',
            'Resource ' + step.resourceKey + ' cannot start before ' + dependency);
        }
      }
    }
    const attemptNumber = all.filter(receipt => receipt.resourceKey === step.resourceKey).length + 1;
    const id = attemptId(step.resourceKey, attemptNumber);
    const startedAt = clock.next();
    let result;
    try {
      result = await invokeAdapter(selected.get(step.provider), {
        method: 'apply',
        context: contextFor({ manifest: normalized, approval, step, params: entry.params }),
        manifest: normalized,
        approval,
        attemptId: id
      });
    } catch (error) {
      // An adapter that refuses (for example the inert default) never produced
      // a provider outcome, so no receipt is invented for it.
      fail(error.code ?? 'assistant_adapter_failed', error.message,
        { resourceKey: step.resourceKey, provider: step.provider });
    }
    const finishedAt = clock.next();
    const receipt = receiptFor({
      manifest: normalized, approval, step, attempt: attemptNumber,
      provider: result.provider, outcome: result.outcome, output: result.output,
      error: result.error, startedAt, finishedAt
    });
    all.push(receipt);
    writes.push(Object.freeze({
      resourceKey: step.resourceKey,
      provider: step.provider,
      operationId: step.operationId,
      attempt: attemptNumber,
      outcome: receipt.outcome,
      providerName: receipt.provider?.resourceName ?? null
    }));
    if (onStep) await onStep({ step, receipt });
    if (receipt.outcome === 'failed' || receipt.outcome === 'unknown') break;
    chain = verify(all, clock.peek());
  }

  chain = verify(all, clock.next());

  let lifecycle;
  const nextActions = [];
  if (chain.requiresReconciliation.length) {
    lifecycle = 'reconciling';
    for (const resourceKey of chain.requiresReconciliation) {
      nextActions.push(Object.freeze({ action: 'reconcile', resourceKey }));
    }
  } else if (Object.values(chain.resources).some(state => state.state === 'failed')) {
    lifecycle = 'failed';
    for (const [resourceKey, state] of Object.entries(chain.resources)) {
      if (state.state === 'failed') nextActions.push(Object.freeze({ action: 'resume', resourceKey }));
    }
  } else if (!chain.complete) {
    lifecycle = 'provisioning';
    for (const resourceKey of chain.resumeFrom) {
      nextActions.push(Object.freeze({ action: 'apply', resourceKey }));
    }
  } else {
    // Applied, but the two owner pauses (Access, GitHub App) and the
    // self-check are still outstanding, so the assistant is not live yet.
    lifecycle = 'pending_deployment';
    for (const step of manual) nextActions.push(Object.freeze({ action: 'confirm', stepId: step.id }));
    nextActions.push(Object.freeze({ action: 'self-check' }));
  }

  // The reported state must be reachable in the shared transition table.
  assertReachable('provision', lifecycle);

  return resultFor({
    manifest: normalized, approval, plan, chain, lifecycle,
    manualSteps,
    nextActions: Object.freeze(nextActions),
    writes,
    receipts: all
  });
}

// Resolve one ambiguous attempt by observation. This is the local CLI's
// equivalent of the WS4 store's `resolveReceipt`: the same receipt identity is
// replaced in place, so the chain sees a terminal outcome instead of an
// unresolved write. Observation goes through the shared adapter contract.
// An ambiguous uninstall deletion is resolved against the base manifest, so
// the deletion target is the resource the install approval created.
export async function reconcileAssistantAttempt({
  manifest, approval, baseManifest, baseApproval, adapters = {}, receipts = [], resourceKey,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  const normalized = validateManifest(manifest);
  const clock = makeClock(now);
  const ambiguous = [...receipts].reverse().find(receipt =>
    receipt.resourceKey === resourceKey && receipt.outcome === 'unknown' &&
    receipt.reconcile?.required === true);
  if (!ambiguous) {
    fail('assistant_reconcile_not_needed', 'No ambiguous receipt for ' + String(resourceKey));
  }
  const removal = normalized.kind === 'uninstall';
  if (removal && !baseManifest) {
    fail('base_required', 'Reconciling an uninstall deletion needs the base manifest');
  }
  const source = removal ? validateManifest(baseManifest) : normalized;
  const plan = assistantPlan({ manifest: normalized, ...(removal ? { baseManifest: source } : {}) });
  const step = plan.steps.find(candidate => candidate.resourceKey === resourceKey);
  if (!step || step.kind !== 'provider') {
    fail('assistant_reconcile_not_needed', 'Resource ' + String(resourceKey) + ' has no provider step');
  }
  const entry = source.resources.find(resource => resource.key === resourceKey);
  const observed = await invokeAdapter(adaptersFor(normalized, adapters).get(step.provider), {
    method: 'observe',
    context: {
      v: ADAPTER_VERSION,
      operationId: ambiguous.operationId,
      identity: step.identity,
      params: removal ? {} : entry.params,
      manifestDigest: digestOf(normalized),
      approvalDigest: approval.approvalDigest
    },
    manifest: normalized,
    ...(removal ? { baseManifest: source } : {}),
    approval,
    ...(removal && ambiguous.provider ? { targetProvider: ambiguous.provider } : {})
  });
  if (observed.error) {
    fail('assistant_reconcile_inconclusive',
      'Provider observation failed: ' + observed.error.code,
      { resourceKey, retryable: observed.error.retryable });
  }

  let replacement;
  if (removal) {
    // A deletion that still finds the resource did not land; an absent
    // resource only proves deletion when the attempt recorded its identity.
    if (observed.found) {
      replacement = {
        ...ambiguous,
        outcome: 'failed',
        provider: null,
        output: null,
        error: { code: 'provider_delete_absent', retryable: true }
      };
    } else if (ambiguous.provider) {
      replacement = {
        ...ambiguous,
        outcome: 'deleted',
        provider: ambiguous.provider,
        output: { digest: null, revision: null },
        error: null
      };
    } else {
      replacement = {
        ...ambiguous,
        outcome: 'failed',
        provider: null,
        output: null,
        error: { code: 'provider_delete_unconfirmed', retryable: false }
      };
    }
  } else if (observed.found) {
    if (!observed.output || typeof observed.output.digest !== 'string') {
      fail('assistant_reconcile_incomplete',
        'The provider resource exists but reported no output digest', { resourceKey });
    }
    replacement = {
      ...ambiguous,
      outcome: 'applied',
      provider: observed.provider,
      output: observed.output,
      error: null
    };
  } else {
    replacement = {
      ...ambiguous,
      outcome: 'failed',
      provider: null,
      output: null,
      error: { code: 'reconciled_not_applied', retryable: true }
    };
  }
  const resolved = validateReceipt({
    ...replacement,
    finishedAt: Math.max(clock.next(), ambiguous.finishedAt),
    reconcile: { required: false, reason: '' }
  }, { manifest: normalized, ...(removal ? { baseManifest: source } : {}) });
  const updated = receipts.map(receipt =>
    receipt.receiptId === resolved.receiptId ? resolved : receipt);
  const chain = verifyReceiptChain({
    manifest: normalized,
    approval,
    receipts: updated,
    ...(removal ? { baseManifest: source, ...(baseApproval ? { baseApproval } : {}) } : {}),
    now: clock.peek()
  });
  return Object.freeze({
    resolved,
    receipts: Object.freeze(updated),
    chain
  });
}

// Owner-observable verification. Only a complete receipt chain, both manual
// pauses confirmed, a successful self-check and a deployed revision that
// matches the approved source may report `live`.
export function verifyAssistantProvisioning({
  manifest, approval, preflight, receipts = [], manualStepsConfirmed = [], selfCheck = null,
  deployedSource = null, now = Math.floor(Date.now() / 1000)
} = {}) {
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'provision') {
    fail('assistant_manifest_kind', 'verifyAssistantProvisioning needs a provision manifest');
  }
  const clock = makeClock(now);
  const verified = verifyAssistantApproval({
    approval, manifest: normalized, preflight, now: clock.peek()
  });
  if (!verified.ok) {
    fail(verified.code ?? 'approval_invalid', verified.detail ?? 'The approval could not be verified');
  }
  const chain = assertChainValid(verifyReceiptChain({
    manifest: normalized, approval, receipts, now: clock.peek()
  }));
  const manual = manualRequirements(normalized);
  const confirmed = new Set(manualStepsConfirmed);
  const missingManual = manual.filter(step => !confirmed.has(step.id));
  const nextActions = [];

  let sourceVerified = false;
  let sourceError = null;
  if (deployedSource) {
    try {
      const pinned = assistantSourceArtifact({ upstreamSha: deployedSource.upstreamSha });
      const worker = normalized.resources.find(resource => resource.key === 'worker');
      if (!worker || pinned.sourceSha256 !== worker.params.sourceSha256) {
        fail('upstream_not_pinned', 'The deployed upstream revision is not the approved revision');
      }
      if (deployedSource.sourceSha256 !== undefined &&
          deployedSource.sourceSha256 !== pinned.sourceSha256) {
        fail('source_digest_mismatch', 'The deployed source digest is not the approved digest');
      }
      sourceVerified = true;
    } catch (error) {
      sourceError = error.code ?? 'upstream_not_pinned';
    }
  }

  let lifecycle;
  if (chain.requiresReconciliation.length) {
    lifecycle = 'reconciling';
    for (const resourceKey of chain.requiresReconciliation) {
      nextActions.push(Object.freeze({ action: 'reconcile', resourceKey }));
    }
  } else if (Object.values(chain.resources).some(state => state.state === 'failed')) {
    lifecycle = 'failed';
    for (const [resourceKey, state] of Object.entries(chain.resources)) {
      if (state.state === 'failed') nextActions.push(Object.freeze({ action: 'resume', resourceKey }));
    }
  } else if (!chain.complete) {
    lifecycle = 'provisioning';
    for (const resourceKey of chain.resumeFrom) {
      nextActions.push(Object.freeze({ action: 'apply', resourceKey }));
    }
  } else if (missingManual.length) {
    lifecycle = 'pending_deployment';
    for (const step of missingManual) nextActions.push(Object.freeze({ action: 'confirm', stepId: step.id }));
  } else if (selfCheck?.ok !== true) {
    lifecycle = 'pending_deployment';
    nextActions.push(Object.freeze({ action: 'self-check' }));
  } else if (!sourceVerified) {
    lifecycle = 'pending_deployment';
    nextActions.push(Object.freeze({ action: 'verify-source' }));
  } else {
    lifecycle = 'live';
  }

  return Object.freeze({
    v: ASSISTANT_RUN_VERSION,
    service: normalized.service,
    lifecycle,
    summary: summarizeLifecycle(lifecycle),
    chainComplete: chain.complete,
    missingManualSteps: Object.freeze(missingManual.map(step => step.id)),
    selfCheckOk: selfCheck?.ok === true,
    sourceVerified,
    sourceError,
    nextActions: Object.freeze(nextActions),
    resources: chain.resources,
    chain: Object.freeze({
      ok: chain.ok,
      complete: chain.complete,
      codes: chain.codes,
      requiresReconciliation: chain.requiresReconciliation
    })
  });
}

// Uninstall through the shared uninstall contract: the plan is built (and the
// data-deletion acknowledgement enforced) by `buildUninstallPlan`, then each
// approved deletion is executed in reverse dependency order. Provision and
// uninstall receipts are verified in their own phases, already-deleted
// resources are skipped, and authorization is re-checked before every remove.
export async function runAssistantUninstall({
  baseManifest, baseApproval, receipts = [], uninstall, adapters = {},
  serviceState, history, now = Math.floor(Date.now() / 1000), onStep
} = {}) {
  const base = validateManifest(baseManifest);
  if (base.kind !== 'provision') {
    fail('assistant_manifest_kind', 'The uninstall base must be a provision manifest');
  }
  if (!uninstall || !uninstall.manifest || !uninstall.preflight || !uninstall.approval) {
    fail('assistant_uninstall_incomplete', 'An uninstall manifest, preflight and approval are required');
  }
  const target = validateManifest(uninstall.manifest);
  if (target.kind !== 'uninstall') fail('assistant_manifest_kind', 'The uninstall approval needs an uninstall manifest');
  const clock = makeClock(now);
  const state = serviceState ?? { fence: base.fence, activeServices: [base.service] };

  // Two phases, two approvals: a provision receipt belongs to the install
  // approval, a deletion receipt to the uninstall approval.
  const baseReceipts = receipts.filter(receipt => receipt.approvalDigest === baseApproval?.approvalDigest);
  const deletionReceipts = receipts.filter(receipt => receipt.approvalDigest === uninstall.approval.approvalDigest);

  const plan = buildUninstallPlan({
    manifest: target,
    baseManifest: base,
    baseApproval,
    receipts: baseReceipts,
    approval: uninstall.approval,
    preflight: uninstall.preflight,
    serviceState: state,
    ...(history ? { history } : {}),
    now: clock.peek()
  });

  let chain = assertChainValid(verifyReceiptChain({
    manifest: target,
    approval: uninstall.approval,
    baseManifest: base,
    baseApproval,
    receipts: [...baseReceipts, ...deletionReceipts],
    now: clock.peek()
  }));

  const selected = adaptersFor(target, adapters);
  const service = getService(base.service);

  // A deletion recorded under an earlier (now expired) uninstall approval is
  // still this service's verified progress: the receipt names the same
  // operation, identity and approval-bound manifest. Carrying it forward is
  // what lets a re-authorized uninstall resume instead of deleting twice.
  const targetKeys = new Set(target.resources.map(entry => entry.key));
  const carried = receipts
    .filter(receipt =>
      receipt.approvalDigest !== uninstall.approval.approvalDigest &&
      receipt.approvalDigest !== baseApproval?.approvalDigest &&
      targetKeys.has(receipt.resourceKey) &&
      ['deleted', 'unknown'].includes(receipt.outcome))
    .map(receipt => validateReceipt(receipt, { manifest: target, baseManifest: base }));
  const carriedDeleted = new Set(carried
    .filter(receipt => receipt.outcome === 'deleted')
    .map(receipt => receipt.resourceKey));
  const carriedUnknown = new Set(carried
    .filter(receipt => receipt.outcome === 'unknown')
    .map(receipt => receipt.resourceKey));

  // `currentDeletions` are the receipts of this approval (the only ones that
  // may enter its chain); `deletions` is the owner-visible history.
  const currentDeletions = [...deletionReceipts];
  const deletions = [...carried, ...currentDeletions];
  const nextActions = [];
  let lifecycle = 'uninstalling';

  const pending = plan.deletions.filter(deletion =>
    !carriedDeleted.has(deletion.resourceKey) &&
    chain.resources[deletion.resourceKey]?.state !== 'deleted');
  if (chain.requiresReconciliation.length || carriedUnknown.size) {
    for (const resourceKey of [...new Set([
      ...chain.requiresReconciliation,
      ...carriedUnknown
    ])]) {
      nextActions.push(Object.freeze({ action: 'reconcile', resourceKey }));
    }
  } else {
    for (const deletion of pending) {
      const reauthorized = verifyAssistantApproval({
        approval: uninstall.approval,
        manifest: target,
        preflight: uninstall.preflight,
        baseManifest: base,
        now: clock.peek()
      });
      if (!reauthorized.ok) {
        lifecycle = 'needs_reauthorization';
        nextActions.push(Object.freeze({ action: 'reauthorize' }));
        break;
      }
      const descriptor = service.resources.find(resource => resource.key === deletion.resourceKey);
      const baseEntry = base.resources.find(resource => resource.key === deletion.resourceKey);
      if (!descriptor || !baseEntry) {
        fail('assistant_uninstall_target_missing', 'No base resource for ' + deletion.resourceKey);
      }
      const baseReceipt = [...baseReceipts].reverse().find(receipt =>
        receipt.resourceKey === deletion.resourceKey && receipt.provider);
      if (!baseReceipt) {
        fail('assistant_uninstall_target_missing',
          'No applied receipt records ' + deletion.resourceKey + '; reconcile before uninstall');
      }
      const identity = assistantPlan({ manifest: base }).steps
        .find(step => step.resourceKey === deletion.resourceKey)?.identity;
      if (!identity) {
        fail('assistant_uninstall_target_missing', 'No deterministic identity for ' + deletion.resourceKey);
      }
      const attemptNumber = receipts.filter(receipt =>
        receipt.resourceKey === deletion.resourceKey).length + 1;
      const id = attemptId(deletion.resourceKey, attemptNumber);
      const startedAt = clock.next();
      let result;
      try {
        result = await invokeAdapter(selected.get(deletion.provider), {
          method: 'remove',
          context: {
            v: ADAPTER_VERSION,
            operationId: deletion.operation,
            identity,
            params: {},
            manifestDigest: digestOf(target),
            approvalDigest: uninstall.approval.approvalDigest
          },
          manifest: target,
          baseManifest: base,
          approval: uninstall.approval,
          attemptId: id,
          targetProvider: {
            provider: baseReceipt.provider.provider,
            resourceId: baseReceipt.provider.resourceId,
            resourceName: baseReceipt.provider.resourceName
          }
        });
      } catch (error) {
        fail(error.code ?? 'assistant_adapter_failed', error.message, {
          resourceKey: deletion.resourceKey, provider: deletion.provider
        });
      }
      const finishedAt = clock.next();
      const receipt = validateReceipt({
        v: RECEIPT_VERSION,
        kind: RECEIPT_KIND,
        receiptId: 'assistant-delete-' + String(deletion.resourceKey).replaceAll('_', '-') + '-' + String(attemptNumber),
        approvalId: uninstall.approval.approvalId,
        approvalDigest: uninstall.approval.approvalDigest,
        fence: target.fence,
        service: target.service,
        resourceKey: deletion.resourceKey,
        operationId: deletion.operation,
        attempt: attemptNumber,
        identityDigest: identity.identityDigest,
        idempotencyKey: identity.idempotencyKey,
        provider: result.provider,
        outcome: result.outcome,
        output: result.output,
        error: result.error,
        reconcile: {
          required: result.outcome === 'unknown',
          reason: result.outcome === 'unknown' ? 'the provider response was not observed' : ''
        },
        startedAt,
        finishedAt
      }, { manifest: target, baseManifest: base });
      currentDeletions.push(receipt);
      deletions.push(receipt);
      if (onStep) await onStep({ deletion, receipt });
      if (receipt.outcome === 'failed' || receipt.outcome === 'unknown') break;
      chain = assertChainValid(verifyReceiptChain({
        manifest: target,
        approval: uninstall.approval,
        baseManifest: base,
        baseApproval,
        receipts: [...baseReceipts, ...currentDeletions],
        now: clock.peek()
      }));
    }
  }

  chain = assertChainValid(verifyReceiptChain({
    manifest: target,
    approval: uninstall.approval,
    baseManifest: base,
    baseApproval,
    receipts: [...baseReceipts, ...currentDeletions],
    now: clock.next()
  }));

  const failed = deletions.find(receipt => receipt.outcome === 'failed');
  const unknown = deletions.find(receipt => receipt.outcome === 'unknown');
  if (lifecycle === 'needs_reauthorization') {
    // Keep the recorded deletions; a fresh approval resumes from them.
  } else if (chain.requiresReconciliation.length || unknown) {
    // WS2 cannot move `reconciling` back to `uninstalling`, so the job stays
    // in uninstalling with the reconciliation obligation recorded.
    lifecycle = 'uninstalling';
    for (const resourceKey of chain.requiresReconciliation) {
      nextActions.push(Object.freeze({ action: 'reconcile', resourceKey }));
    }
    if (unknown && !nextActions.some(action => action.resourceKey === unknown.resourceKey)) {
      nextActions.push(Object.freeze({ action: 'reconcile', resourceKey: unknown.resourceKey }));
    }
  } else if (failed) {
    lifecycle = 'failed';
    nextActions.push(Object.freeze({ action: 'resume', resourceKey: failed.resourceKey }));
  } else if (plan.deletions.every(deletion =>
    carriedDeleted.has(deletion.resourceKey) ||
    chain.resources[deletion.resourceKey]?.state === 'deleted')) {
    lifecycle = 'uninstalled';
  }

  assertReachable('uninstall', lifecycle);

  return Object.freeze({
    v: ASSISTANT_RUN_VERSION,
    service: base.service,
    decision: 'uninstall',
    manifestDigest: digestOf(target),
    baseManifestDigest: digestOf(base),
    approvalDigest: uninstall.approval.approvalDigest,
    lifecycle,
    summary: summarizeLifecycle(lifecycle),
    plan,
    deletions: Object.freeze(deletions),
    retained: plan.retained,
    manualSteps: plan.manual,
    destructiveEffects: plan.destructiveEffects,
    dataDeletion: plan.dataDeletion,
    nextActions: Object.freeze(nextActions),
    receipts: Object.freeze([...baseReceipts, ...deletions])
  });
}
