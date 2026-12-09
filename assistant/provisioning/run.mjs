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
  buildUpdatePlan,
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

function attemptId(resourceKey, attempt, tag = '') {
  const id = 'attempt-' + (tag ? tag + '-' : '') + String(attempt) + '-' +
    String(resourceKey).replaceAll('_', '-');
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
  startedAt, finishedAt, idPrefix = 'assistant-'
}) {
  const receipt = {
    v: RECEIPT_VERSION,
    kind: RECEIPT_KIND,
    receiptId: idPrefix + String(step.resourceKey).replaceAll('_', '-') + '-' + String(attempt),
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
  if (decision === 'update') {
    // live -> updating -> provisioning -> pending_deployment -> live. The
    // runner dispatches, so it reports from 'provisioning' onwards; the
    // review shows the owner the whole path.
    if (target === 'updating') return Object.freeze(path.slice(0, 2));
    if (target === 'provisioning') return Object.freeze(path.slice(0, 3));
    if (['failed', 'reconciling', 'needs_reauthorization'].includes(target)) {
      if (!canTransition('provisioning', target)) {
        fail('assistant_lifecycle_drift', 'The shared lifecycle no longer allows provisioning -> ' + target);
      }
      return Object.freeze([...path.slice(0, 3), target]);
    }
    if (target === 'pending_deployment') return Object.freeze(path.slice(0, 4));
    if (target === 'live') return Object.freeze(path);
    fail('assistant_lifecycle_drift', 'Unknown update state ' + target);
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

function assertRemovalTarget(receipt, target) {
  if (!['unknown', 'deleted'].includes(receipt.outcome)) return;
  if (!target || receipt.provider?.provider !== target.provider ||
      receipt.provider?.resourceId !== target.resourceId ||
      receipt.provider?.resourceName !== target.resourceName) {
    fail('assistant_uninstall_target_mismatch', 'Removal receipt differs from the installed resource', {
      resourceKey: receipt.resourceKey
    });
  }
}

// Composition for multi-phase chains (update, uninstall, reconcile). `history`
// carries the verified phases strictly before the base, exactly as
// `buildUninstallPlan` accepts them. The base becomes its own explicit phase
// with its own receipts, because a base that is itself an update can only be
// analyzed against the manifest it builds on. Receipts are routed by approval:
// the base approval (and any approval it superseded) belongs to the base
// phase, earlier history approvals stay inside their supplied phases, and only
// the remainder belongs to the current phase — so an earlier phase's receipt
// is never mistaken for a write of this one.
function composePhases({ base, baseApproval, receipts, supersededApprovals = {}, history }) {
  if (history !== undefined && !Array.isArray(history))
    fail('invalid_history', 'Expected a list of assistant phases before the base');

  const phases = [...(history ?? []), { manifest: base, approval: baseApproval }].map(entry => ({
    manifest: entry.manifest,
    approval: entry.approval,
    receipts: [...(entry.receipts ?? [])]
  }));
  const byApproval = new Map();
  const chainSuperseded = {};
  for (const phase of phases) {
    const digest = phase.approval?.approvalDigest;
    const prior = supersededApprovals[digest] ?? [];
    chainSuperseded[digest] = prior;
    for (const approvalDigest of [...prior, digest]) {
      if (byApproval.has(approvalDigest)) fail('invalid_history', 'Approval appears in multiple phases');
      byApproval.set(approvalDigest, phase);
    }
  }
  const currentReceipts = [];
  for (const receipt of receipts) {
    const phase = byApproval.get(receipt?.approvalDigest);
    if (!phase) {
      currentReceipts.push(receipt);
      continue;
    }
    const prior = phase.receipts.find(item =>
      item.approvalDigest === receipt.approvalDigest && item.receiptId === receipt.receiptId);
    if (!prior) phase.receipts.push(receipt);
    else if (digestOf(prior) !== digestOf(receipt))
      fail('assistant_receipt_chain_invalid', 'Historical copies of a receipt disagree');
  }
  return {
    baseReceipts: phases.at(-1).receipts,
    currentReceipts,
    chainHistory: phases,
    chainSuperseded
  };
}

function verifyAssistantBase({ base, baseApproval, phases, now }) {
  const chain = assertChainValid(verifyReceiptChain({
    manifest: base,
    approval: baseApproval,
    receipts: phases.baseReceipts,
    history: phases.chainHistory.slice(0, -1),
    supersededApprovals: phases.chainSuperseded,
    now
  }));
  if (!chain.complete)
    fail('assistant_receipt_chain_invalid', 'The installed base has incomplete provider receipts');
  return chain;
}

// Provision or resume. `receipts` are the prior attempts; the chain decides
// what is already terminal. Authorization is re-checked immediately before
// each write, so an approval that expires mid-run stops the run with its
// recorded progress intact.
export async function runAssistantProvisioning({
  manifest, approval, preflight, adapters = {}, receipts = [], now = Math.floor(Date.now() / 1000),
  supersededApprovals = {}, onAttempt, onStep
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
    if (onAttempt) {
      const receipt = receiptFor({
        manifest: normalized, approval, step, attempt: attemptNumber,
        provider: null, outcome: 'unknown', output: null, error: null,
        startedAt, finishedAt: startedAt
      });
      await onAttempt({ step, receipt });
    }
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

// Update through the shared update contract. A new pinned revision is a new
// manifest that builds on the current one — never an edit in place and never a
// second install. The shared plan lists exactly the changed resources, the
// receipt chain carries every unchanged resource forward under the approval
// that created it, and authorization is re-read immediately before each write
// exactly like a provision.
export async function runAssistantUpdate({
  baseManifest, baseApproval, manifest, approval, preflight, adapters = {},
  receipts = [], supersededApprovals = {}, history,
  now = Math.floor(Date.now() / 1000), onAttempt, onStep
} = {}) {
  if (!baseManifest) fail('base_required', 'An update needs the manifest it builds on');
  const base = validateManifest(baseManifest);
  if (base.kind === 'uninstall') {
    fail('assistant_manifest_kind', 'The update base cannot be an uninstall manifest');
  }
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'update') {
    fail('assistant_manifest_kind', 'runAssistantUpdate needs an update manifest');
  }
  const clock = makeClock(now);
  const initial = verifyAssistantApproval({
    approval, manifest: normalized, preflight, now: clock.peek(), baseManifest: base
  });
  if (!initial.ok) {
    fail(initial.code ?? 'approval_invalid', initial.detail ?? 'The approval could not be verified');
  }
  // The shared update plan refuses a stale base, a removed resource, a changed
  // identity and an empty change set before any adapter is reachable.
  const plan = buildUpdatePlan({
    currentManifest: base, nextManifest: normalized, currentApproval: baseApproval, approval
  });
  const selected = adaptersFor(normalized, adapters);
  const service = getService(normalized.service);
  const steps = assistantPlan({ manifest: normalized }).steps;
  const manual = manualRequirements(normalized);
  const manualSteps = manual.map(step => Object.freeze({ ...step, confirmed: false }));

  const phases = composePhases({
    base, baseApproval, receipts, supersededApprovals, history
  });
  const baseChain = verifyAssistantBase({ base, baseApproval, phases, now: clock.peek() });
  const chainSuperseded = {
    ...phases.chainSuperseded,
    [approval.approvalDigest]: supersededApprovals[approval.approvalDigest] ?? []
  };
  const verify = (list, at) => assertChainValid(verifyReceiptChain({
    manifest: normalized,
    approval,
    receipts: list,
    history: phases.chainHistory,
    supersededApprovals: chainSuperseded,
    now: at
  }));
  let chain = verify(receipts, clock.peek());
  for (const receipt of phases.currentReceipts) {
    const target = baseChain.resources[receipt.resourceKey]?.provider;
    if (target && receipt.provider && digestOf(receipt.provider) !== digestOf(target))
      fail('provider_resource_mismatch', 'The update receipt names a different installed resource');
  }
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
  const attemptTag = 'update-' + digestOf(normalized).slice(0, 20);
  const phaseApprovals = new Set([
    approval.approvalDigest, ...(supersededApprovals[approval.approvalDigest] ?? [])
  ]);
  for (const entry of plan.resources) {
    const current = chain.resources[entry.resourceKey]?.state;
    if (current === 'applied' || current === 'reused') continue;
    if (current === 'unknown') break;

    // Re-read authorization now, exactly like a provision.
    const reauthorized = verifyAssistantApproval({
      approval, manifest: normalized, preflight, now: clock.peek(), baseManifest: base
    });
    if (!reauthorized.ok) {
      chain = verify(all, clock.peek());
      assertReachable('update', 'needs_reauthorization');
      return resultFor({
        manifest: normalized, approval, plan, chain,
        lifecycle: 'needs_reauthorization',
        manualSteps,
        nextActions: Object.freeze([Object.freeze({ action: 'reauthorize' })]),
        writes, receipts: all
      });
    }

    const step = steps.find(candidate => candidate.resourceKey === entry.resourceKey);
    if (!step || step.kind !== 'provider') {
      fail('assistant_manifest_changed', 'Resource ' + entry.resourceKey + ' has no provider step');
    }
    const descriptor = service.resources.find(resource => resource.key === entry.resourceKey);
    for (const dependency of descriptor?.dependsOn ?? []) {
      const dependencyState = chain.resources[dependency]?.state;
      if (!['applied', 'reused', 'manual'].includes(dependencyState)) {
        fail('assistant_dependency_pending',
          'Resource ' + entry.resourceKey + ' cannot start before ' + dependency);
      }
    }
    const manifestEntry = normalized.resources.find(resource => resource.key === entry.resourceKey);
    if (!manifestEntry) {
      fail('assistant_manifest_changed', 'Resource ' + entry.resourceKey + ' is absent from the manifest');
    }
    // Attempt numbers are per update phase: the base phase's attempts for the
    // same resource are a different approval's history and never collide.
    const attemptNumber = all.filter(receipt =>
      receipt.resourceKey === entry.resourceKey && phaseApprovals.has(receipt.approvalDigest)).length + 1;
    const targetProvider = entry.change === 'update'
      ? baseChain.resources[entry.resourceKey]?.provider : undefined;
    if (entry.change === 'update' && !targetProvider)
      fail('assistant_update_target_missing', 'The installed update target is missing');
    if (typeof adapters.assertCurrentUpdateAuthorization !== 'function')
      fail('assistant_update_authorization_changed', 'Current update authorization is required');
    const id = attemptId(entry.resourceKey, attemptNumber, attemptTag);
    const startedAt = clock.next();
    if (onAttempt) {
      const receipt = receiptFor({
        manifest: normalized, approval, step, attempt: attemptNumber,
        idPrefix: 'assistant-' + attemptTag + '-',
        provider: targetProvider ?? null, outcome: 'unknown', output: null, error: null,
        startedAt, finishedAt: startedAt
      });
      await onAttempt({ step, receipt });
    }
    if (await adapters.assertCurrentUpdateAuthorization({
      manifest: normalized, approval, preflight, resourceKey: entry.resourceKey,
      operationId: step.operationId, targetProvider
    }) !== true) fail('assistant_update_authorization_changed', 'Current update authorization is required');
    const dispatchApproval = verifyAssistantApproval({
      approval, manifest: normalized, preflight, now: clock.peek(), baseManifest: base
    });
    if (!dispatchApproval.ok)
      fail(dispatchApproval.code ?? 'approval_invalid', dispatchApproval.detail ?? 'Update authorization expired');
    let result;
    try {
      result = await invokeAdapter(selected.get(step.provider), {
        method: 'apply',
        context: contextFor({ manifest: normalized, approval, step, params: manifestEntry.params }),
        manifest: normalized,
        approval,
        attemptId: id,
        targetProvider
      });
    } catch (error) {
      // An adapter that refuses never produced a provider outcome, so no
      // receipt is invented for it.
      fail(error.code ?? 'assistant_adapter_failed', error.message,
        { resourceKey: entry.resourceKey, provider: step.provider });
    }
    const finishedAt = clock.next();
    const receipt = receiptFor({
      manifest: normalized, approval, step, attempt: attemptNumber,
      idPrefix: 'assistant-' + attemptTag + '-',
      provider: result.provider, outcome: result.outcome, output: result.output,
      error: result.error, startedAt, finishedAt
    });
    all.push(receipt);
    writes.push(Object.freeze({
      resourceKey: entry.resourceKey,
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
    // The changed resources are applied, but the deployment is not verified
    // against the newly pinned revision yet. Only `verifyAssistantUpdate`
    // observing that revision reports `live` again.
    lifecycle = 'pending_deployment';
    nextActions.push(Object.freeze({ action: 'verify-source' }));
  }

  assertReachable('update', lifecycle);

  return resultFor({
    manifest: normalized, approval, plan, chain, lifecycle,
    manualSteps,
    nextActions: Object.freeze(nextActions),
    writes,
    receipts: all
  });
}

// Owner-observable verification of an update. Only a complete update chain on
// top of a complete base, confirmed owner pauses, a successful self-check and
// a deployed revision that matches the newly approved pin may report `live`.
// A provider that answered `reused` for the existing identity proves nothing
// about the deployed revision; the independent read-back does.
export function verifyAssistantUpdate({
  manifest, approval, preflight, baseManifest, baseApproval, receipts = [],
  manualStepsConfirmed = [], selfCheck = null, deployedSource = null,
  supersededApprovals = {}, history, now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!baseManifest) fail('base_required', 'An update verification needs the manifest it builds on');
  const base = validateManifest(baseManifest);
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'update') {
    fail('assistant_manifest_kind', 'verifyAssistantUpdate needs an update manifest');
  }
  const clock = makeClock(now);
  const verified = verifyAssistantApproval({
    approval, manifest: normalized, preflight, now: clock.peek(), baseManifest: base
  });
  if (!verified.ok) {
    fail(verified.code ?? 'approval_invalid', verified.detail ?? 'The approval could not be verified');
  }
  const phases = composePhases({
    base, baseApproval, receipts, supersededApprovals, history
  });
  const baseChain = verifyAssistantBase({ base, baseApproval, phases, now: clock.peek() });
  const chain = assertChainValid(verifyReceiptChain({
    manifest: normalized,
    approval,
    receipts,
    history: phases.chainHistory,
    supersededApprovals: {
      ...phases.chainSuperseded,
      [approval.approvalDigest]: supersededApprovals[approval.approvalDigest] ?? []
    },
    now: clock.peek()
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
      if (deployedSource.sourceSha256 !== pinned.sourceSha256)
        fail('source_digest_mismatch', 'The deployed source digest is not the approved digest');
      const installed = baseChain.resources.worker?.provider;
      const id = chain.resources.worker?.receipts.at(-1);
      const applied = phases.currentReceipts.find(receipt => receipt.receiptId === id &&
        ['applied', 'reused'].includes(receipt.outcome));
      if (!installed || !applied || digestOf(applied.provider) !== digestOf(installed) ||
          deployedSource.accountId !== normalized.fence.account.accountId ||
          deployedSource.workerId !== installed.resourceId ||
          typeof deployedSource.deploymentId !== 'string' || !deployedSource.deploymentId ||
          deployedSource.artifactDigest !== applied.output.digest) {
        fail('deployment_evidence_mismatch', 'The deployment does not match the approved update receipt');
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

// Resolve one ambiguous attempt by observation. This is the local CLI's
// equivalent of the WS4 store's `resolveReceipt`: the same receipt identity is
// replaced in place, so the chain sees a terminal outcome instead of an
// unresolved write. Observation goes through the shared adapter contract.
// An ambiguous uninstall deletion is resolved against the base manifest, so
// the deletion target is the resource the install approval created; an
// ambiguous update attempt is observed with the update's own params, so the
// resolved outcome proves the newly pinned write landed (or did not).
export async function reconcileAssistantAttempt({
  manifest, approval, baseManifest, baseApproval, adapters = {}, receipts = [], resourceKey,
  supersededApprovals = {}, history, now = Math.floor(Date.now() / 1000)
} = {}) {
  const normalized = validateManifest(manifest);
  const clock = makeClock(now);
  const removal = normalized.kind === 'uninstall';
  const updating = normalized.kind === 'update';
  if ((removal || updating) && !baseManifest) {
    fail('base_required', 'Reconciling an ' + (removal ? 'uninstall deletion' : 'update attempt') +
      ' needs the base manifest');
  }
  const source = removal ? validateManifest(baseManifest) : normalized;
  // A multi-phase chain is verified with the base as its own explicit phase,
  // so a base that is itself an update is analyzed against the manifest it
  // builds on instead of failing as an unexplained update.
  const phases = removal || updating
    ? composePhases({
      base: validateManifest(baseManifest), baseApproval, receipts, supersededApprovals, history
    })
    : null;
  const chainVerify = (list, at) => assertChainValid(verifyReceiptChain({
    manifest: normalized,
    approval,
    receipts: list,
    ...(phases ? {
      history: phases.chainHistory,
      supersededApprovals: {
        ...phases.chainSuperseded,
        [approval.approvalDigest]: supersededApprovals[approval.approvalDigest] ?? []
      }
    } : {
      supersededApprovals,
      ...(removal ? { baseManifest: source, baseApproval } : {})
    }),
    now: at
  }));
  const before = chainVerify(receipts, clock.peek());
  const phaseApprovals = new Set([
    approval.approvalDigest, ...(supersededApprovals[approval.approvalDigest] ?? [])
  ]);
  const ambiguous = [...receipts].reverse().find(receipt =>
    phaseApprovals.has(receipt.approvalDigest) && receipt.resourceKey === resourceKey &&
    receipt.outcome === 'unknown' && receipt.reconcile?.required === true);
  if (!before.requiresReconciliation.includes(resourceKey) || !ambiguous) {
    fail('assistant_reconcile_not_needed', 'No ambiguous receipt for ' + String(resourceKey));
  }
  const target = removal || updating
    ? verifyAssistantBase({
      base: validateManifest(baseManifest), baseApproval, phases, now: clock.peek()
    }).resources[resourceKey]?.provider : undefined;
  if (removal) assertRemovalTarget(ambiguous, target);
  if (updating && (!target || (ambiguous.provider && digestOf(ambiguous.provider) !== digestOf(target))))
    fail('assistant_update_target_missing', 'The update attempt does not match the installed resource');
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
    ...(target ? { targetProvider: target } : {})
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
      assertRemovalTarget({ ...ambiguous, provider: observed.provider }, target);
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
    if (updating && resourceKey === 'worker') {
      const revision = observed.output.revision;
      if (!/^[a-f0-9]{40}$/i.test(revision ?? '') ||
          assistantSourceArtifact({ upstreamSha: revision }).sourceSha256 !== entry.params.sourceSha256) {
        fail('assistant_reconcile_inconclusive', 'Provider observation does not verify the approved Worker revision');
      }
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
    receipt.receiptId === resolved.receiptId && receipt.approvalDigest === resolved.approvalDigest
      ? resolved : receipt);
  const chain = chainVerify(updated, clock.peek());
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
  deployedSource = null, supersededApprovals = {}, now = Math.floor(Date.now() / 1000)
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
    manifest: normalized, approval, receipts, supersededApprovals, now: clock.peek()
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
  serviceState, history, supersededApprovals = {}, now = Math.floor(Date.now() / 1000), onStep
} = {}) {
  const base = validateManifest(baseManifest);
  // The base is the *current* manifest: the provision that created the
  // resources, or a later update when the assistant was redeployed. An
  // uninstall manifest can never be a base, and an update base must arrive
  // with the history of the phase it builds on.
  if (base.kind === 'uninstall') {
    fail('assistant_manifest_kind', 'The uninstall base cannot itself be an uninstall manifest');
  }
  if (base.kind === 'update' && !Array.isArray(history)) {
    fail('base_required', 'An uninstall on top of an update needs the phase history it builds on', {
      history: 'pass [{ manifest, approval, receipts }] of every phase before the base'
    });
  }
  if (!uninstall || !uninstall.manifest || !uninstall.preflight || !uninstall.approval) {
    fail('assistant_uninstall_incomplete', 'An uninstall manifest, preflight and approval are required');
  }
  const target = validateManifest(uninstall.manifest);
  if (target.kind !== 'uninstall') fail('assistant_manifest_kind', 'The uninstall approval needs an uninstall manifest');
  const clock = makeClock(now);
  const state = serviceState ?? { fence: base.fence, activeServices: [base.service] };

  // Two phases, two approvals: an application receipt belongs to the approval
  // that created the resource, a deletion receipt to the uninstall approval.
  // When the base is itself an update — or was re-approved mid-run — the
  // receipts of every earlier phase arrive as history or superseded approvals
  // and are never mistaken for deletions of this uninstall. The chain between
  // writes is verified with the base as its own explicit phase, because a base
  // that is an update can only be analyzed against the manifest it builds on.
  const uninstallDigest = uninstall.approval.approvalDigest;
  const phases = composePhases({
    base, baseApproval, receipts, supersededApprovals, history
  });
  const baseReceipts = phases.baseReceipts;
  const deletions = phases.currentReceipts;
  const chainHistory = phases.chainHistory;
  const chainSuperseded = {
    ...phases.chainSuperseded,
    [uninstallDigest]: supersededApprovals[uninstallDigest] ?? []
  };

  const plan = buildUninstallPlan({
    manifest: target,
    baseManifest: base,
    baseApproval,
    receipts: baseReceipts,
    approval: uninstall.approval,
    preflight: uninstall.preflight,
    serviceState: state,
    history: phases.chainHistory.slice(0, -1),
    supersededApprovals: phases.chainSuperseded,
    now: clock.peek()
  });

  // A deletion must remove the exact provider object the owner's history
  // records: an unchanged resource keeps the identity its installing phase
  // created, so targets are collected from the base phase's receipts and from
  // every supplied history phase's receipts alike.
  const baseChain = verifyAssistantBase({ base, baseApproval, phases, now: clock.peek() });
  const baseTargets = new Map(Object.entries(baseChain.resources)
    .map(([resourceKey, state]) => [resourceKey, state.provider]));
  const verify = () => {
    const chain = assertChainValid(verifyReceiptChain({
      manifest: target,
      approval: uninstall.approval,
      baseManifest: base,
      baseApproval,
      receipts: [...baseReceipts, ...deletions],
      history: chainHistory,
      supersededApprovals: chainSuperseded,
      now: clock.peek()
    }));
    for (const receipt of deletions) {
      assertRemovalTarget(receipt, baseTargets.get(receipt.resourceKey));
    }
    return chain;
  };
  let chain = verify();
  const selected = adaptersFor(target, adapters);
  const nextActions = [];
  let lifecycle = 'uninstalling';

  const pending = plan.deletions.filter(deletion =>
    chain.resources[deletion.resourceKey]?.state !== 'deleted');
  if (!chain.requiresReconciliation.length) {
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
      const targetProvider = baseTargets.get(deletion.resourceKey);
      if (!targetProvider) {
        fail('assistant_uninstall_target_missing',
          'No applied receipt records ' + deletion.resourceKey + '; reconcile before uninstall');
      }
      const identity = assistantPlan({ manifest: base }).steps
        .find(step => step.resourceKey === deletion.resourceKey)?.identity;
      if (!identity) {
        fail('assistant_uninstall_target_missing', 'No deterministic identity for ' + deletion.resourceKey);
      }
      const attemptNumber = [...baseReceipts, ...deletions].filter(receipt =>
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
          targetProvider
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
        provider: result.outcome === 'unknown' ? result.provider ?? targetProvider : result.provider,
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
      assertRemovalTarget(receipt, targetProvider);
      deletions.push(receipt);
      if (onStep) await onStep({ deletion, receipt });
      // Verify all phases before proceeding to another provider write.
      chain = verify();
      if (receipt.outcome === 'failed' || receipt.outcome === 'unknown') break;
    }
  }

  if (lifecycle === 'needs_reauthorization') {
    // Keep the recorded deletions; a fresh approval resumes from them.
  } else if (chain.requiresReconciliation.length) {
    for (const resourceKey of chain.requiresReconciliation) {
      nextActions.push(Object.freeze({ action: 'reconcile', resourceKey }));
    }
  } else if (plan.deletions.every(deletion =>
    chain.resources[deletion.resourceKey]?.state === 'deleted')) {
    lifecycle = 'uninstalled';
  } else {
    const failed = plan.deletions.find(deletion =>
      chain.resources[deletion.resourceKey]?.state === 'failed');
    if (failed) {
      lifecycle = 'failed';
      nextActions.push(Object.freeze({ action: 'resume', resourceKey: failed.resourceKey }));
    }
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
    receipts: Object.freeze([...phases.chainHistory.flatMap(phase => phase.receipts), ...deletions])
  });
}
