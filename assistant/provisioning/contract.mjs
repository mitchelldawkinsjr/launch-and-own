// WS9: the assistant consumes the shared WS2 manifest / WS3 security / WS2
// lifecycle contracts instead of describing its own provisioning path.
//
// Everything here is a *projection* over the shared contract modules in
// `src/ws2-provisioning` and `src/ws3-security`. Nothing forks a resource
// catalogue, an approval envelope, a lifecycle state or a scope table:
//
//   resource set       getService('assistant')            (WS2 catalogue)
//   provider names     resourceIdentity()                 (WS2 identity)
//   approval           buildApprovalRequest/verifyApproval (WS2 §7)
//   preflight          buildPreflightReport()             (WS2 capabilities)
//   scopes and cost    planScopeRequest/scopeConsentCopy   (WS3 §4/SERVICE_COST_POLICY)
//   lifecycle          LIFECYCLE_STATES / canTransition    (WS2 lifecycle)
//
// The assistant's own `provisioning/manifest.json` stays the human-readable
// plan the CLI prints, but it is no longer authoritative: it is stamped with
// this contract's versions and `compareProvisioningManifest` fails when it
// drifts from the catalogue. The run/plan execution lives in `run.mjs`.
//
// Node-only by construction: the shared canonicalizer uses `node:crypto`. That
// is correct for the customer-run setup CLI and the test suite. The deployed
// customer Worker does not provision anything (the #165 epic owns the
// independent runtime), so it never imports this module.

import {
  ADAPTER_VERSION,
  IDENTITY_VERSION,
  LIFECYCLE_VERSION,
  MANIFEST_VERSION,
  RECEIPT_VERSION,
  SERVICE_CATALOG_VERSION,
  buildApprovalRequest,
  buildPreflightReport,
  buildResourceGraph,
  buildUpdatePlan,
  canTransition,
  createServiceManifest,
  deepFreeze,
  digestOf,
  getService,
  manifestDigest,
  operationFor,
  resourceIdentity,
  sha256Hex,
  summarizeLifecycle,
  validateFence,
  validateManifest,
  verifyApproval
} from '../../src/ws2-provisioning/index.mjs';
import {
  CURRENT_BASE_SCOPES,
  SERVICE_PURPOSES,
  assertNoDurableCentralCustomerCredential,
  assertScopeRequest,
  missingScopesForService,
  planScopeRequest,
  requiredScopesForService,
  scopeConsentCopy
} from '../../src/ws3-security/index.mjs';

export const ASSISTANT_SERVICE_ID = 'assistant';

// Stamped into the local plan and compared on every drift check.
export const CONTRACT = Object.freeze({
  service: ASSISTANT_SERVICE_ID,
  manifest: MANIFEST_VERSION,
  catalog: SERVICE_CATALOG_VERSION,
  identity: IDENTITY_VERSION,
  lifecycle: LIFECYCLE_VERSION,
  receipt: RECEIPT_VERSION,
  adapter: ADAPTER_VERSION
});

// The credential classes the assistant owns. WS3 proves none of them is a
// durable central customer credential; the key stays a customer Worker secret.
export const ASSISTANT_CREDENTIAL_CLASSES = Object.freeze([
  'assistant-app-jwt',
  'assistant-app-private-key',
  'assistant-installation-token'
]);

// Local manifest entries name the same logical resources with their own
// vocabulary. Mapping is explicit so an unmapped local kind is a reported
// drift, never a silently ignored provider write.
const LOCAL_KIND_TO_RESOURCE = Object.freeze({
  private_repo: Object.freeze({ key: 'repository', role: 'provider' }),
  d1_database: Object.freeze({ key: 'database', role: 'provider' }),
  worker_script: Object.freeze({ key: 'worker', role: 'provider' }),
  worker_secrets: Object.freeze({ key: 'worker', role: 'binding' }),
  access_application: Object.freeze({ key: 'access_application', role: 'manual' }),
  github_app: Object.freeze({ key: 'github_app', role: 'manual' }),
  app_installation: Object.freeze({ key: 'github_app', role: 'manual' })
});

const SHA40 = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DESCRIPTION = /^[A-Za-z0-9 .,:_-]{1,160}$/;
const APPROVAL_ID = /^[a-f0-9]{32}$/;
const SECRET_VALUE = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{16,}\b|\bBearer\s+[A-Za-z0-9._-]{20,}/;

function fail(code, message, details) {
  throw Object.assign(new Error(message), { name: 'AssistantContractError', code, ...(details ? { details } : {}) });
}

function requireString(value, pattern, label) {
  if (typeof value !== 'string' || !pattern.test(value)) {
    fail('invalid_assistant_input', label + ' is invalid');
  }
  return value;
}

export function assistantFence({ ownerLogin, ownerId, accountId, siteSlug, siteId } = {}) {
  if (!siteSlug) fail('invalid_assistant_input', 'siteSlug is required');
  return validateFence({
    owner: { provider: 'github', id: ownerId, login: ownerLogin },
    account: { provider: 'cloudflare', accountId },
    site: { id: siteId ?? 'site_' + String(siteSlug).replace(/[^a-z0-9]+/g, '_'), slug: siteSlug }
  });
}

// The artifact the approval binds. The assistant publishes no repository
// files, so its artifact is the pinned upstream source: the exact commit the
// Worker is deployed from. `sourceSha256` is derived from that commit, which
// means the owner review shows the revision and the approval digest changes
// when the revision does. `/provenance` on the deployed Worker reports the
// same commit, so read-back can be compared with what was approved.
export function assistantSourceArtifact({ upstreamSha } = {}) {
  requireString(upstreamSha ?? '', SHA40, 'upstreamSha');
  return Object.freeze({
    v: 1,
    kind: 'assistant-source-artifact',
    upstreamSha,
    sourceSha256: sha256Hex('launch-and-own-assistant-source-v1:' + upstreamSha.toLowerCase())
  });
}

// Typed params for the assistant's provider resources. Values only: the
// catalogue fixes every provider, operation, name template and dependency.
export function assistantResourceParams({
  description, upstreamSha, bindingsDigest, compatibilityDate
} = {}) {
  requireString(description ?? '', DESCRIPTION, 'description');
  requireString(bindingsDigest ?? '', SHA256, 'bindingsDigest');
  requireString(compatibilityDate ?? '', DATE, 'compatibilityDate');
  const source = assistantSourceArtifact({ upstreamSha });
  return Object.freeze({
    repository: Object.freeze({ private: true, description }),
    database: Object.freeze({}),
    worker: Object.freeze({
      sourceSha256: source.sourceSha256,
      bindingsDigest,
      compatibilityDate
    }),
    github_app: Object.freeze({}),
    access_application: Object.freeze({})
  });
}

// Facts are owner decisions, not provider calls. Manual acknowledgements are
// the two pauses the assistant setup has always had: Access and the App.
export function assistantFacts({
  providerPlan = 'free', retentionDays = 30, deletionPlan = 'time-bound',
  manualStepsAcknowledged = ['assistant-access-application', 'assistant-github-app'],
  deleteData
} = {}) {
  return Object.freeze({
    providerPlan,
    dataClassification: 'private',
    retentionDays,
    deletionPlan,
    costReview: 'reviewed',
    privacyReviewed: true,
    durableCentralCredentials: false,
    manualStepsAcknowledged: Object.freeze([...manualStepsAcknowledged]),
    ...(deleteData === undefined ? {} : { deleteData: deleteData === true })
  });
}

export function buildAssistantManifest({
  fence, resources, facts, kind = 'provision', base, upstreamSha, description,
  bindingsDigest, compatibilityDate
} = {}) {
  const artifact = kind === 'uninstall' ? null : assistantSourceArtifact({ upstreamSha });
  let selected = resources;
  if (!selected) {
    if (kind === 'uninstall') {
      selected = {};
    } else {
      selected = assistantResourceParams({
        description: description ?? (fence?.site?.slug ? fence.site.slug + ' assistant' : undefined),
        upstreamSha,
        bindingsDigest,
        compatibilityDate
      });
    }
  } else if (kind !== 'uninstall') {
    // A caller-supplied resource set must still carry the pinned source. This
    // is what stops the displayed upstream commit from being decoupled from
    // the manifest (and therefore the approval) digest.
    const worker = selected.worker;
    if (!worker) fail('upstream_not_pinned', 'The assistant manifest must include its Worker resource');
    if (worker.sourceSha256 !== artifact.sourceSha256) {
      fail('upstream_not_pinned',
        'Worker sourceSha256 does not match the approved upstream revision',
        { upstreamSha: artifact.upstreamSha });
    }
  }
  const manifest = createServiceManifest({
    service: ASSISTANT_SERVICE_ID,
    kind,
    fence,
    resources: selected,
    facts: facts ?? assistantFacts(kind === 'uninstall' ? { deleteData: false } : {}),
    ...(base ? { base } : {})
  });
  if (manifest.service !== ASSISTANT_SERVICE_ID) {
    fail('assistant_service_drift', 'The catalogue no longer serves the assistant as ' + ASSISTANT_SERVICE_ID);
  }
  return manifest;
}

// An update is a new pinned revision of the same resources, never a second
// install and never an edit in place. The resource set, the tenant fence and
// every deterministic identity come from the base manifest; only the Worker's
// pinned source changes (with optionally its bindings digest and compatibility
// date). The shared update contract owns every rule this builder must not
// repeat: no removal, no non-optional addition, identity stability, and a
// refusal of an update that changes nothing (`no_change`).
export function buildAssistantUpdate({
  base, baseApproval, upstreamSha, bindingsDigest, compatibilityDate, facts,
  revision = 'rev-1'
} = {}) {
  const current = validateManifest(base);
  if (current.kind === 'uninstall') {
    fail('invalid_update_base', 'An uninstalled assistant cannot be updated');
  }
  if (!baseApproval || baseApproval.manifestDigest !== manifestDigest(current) ||
      baseApproval.decision !== current.kind) {
    fail('base_changed', 'The update base approval no longer matches the current manifest');
  }
  const source = assistantSourceArtifact({ upstreamSha });
  const resources = Object.fromEntries(current.resources.map(entry => {
    if (entry.key !== 'worker') return [entry.key, entry.params];
    const worker = { ...entry.params, sourceSha256: source.sourceSha256 };
    if (bindingsDigest !== undefined) {
      worker.bindingsDigest = requireString(bindingsDigest, SHA256, 'bindingsDigest');
    }
    if (compatibilityDate !== undefined) {
      worker.compatibilityDate = requireString(compatibilityDate, DATE, 'compatibilityDate');
    }
    return [entry.key, Object.freeze(worker)];
  }));
  return buildAssistantManifest({
    fence: current.fence,
    kind: 'update',
    upstreamSha,
    resources,
    facts: facts ?? assistantFacts(),
    base: {
      manifestDigest: manifestDigest(current),
      artifactDigest: digestOf(current.artifact),
      approvalDigest: baseApproval.approvalDigest,
      revision
    }
  });
}

// Re-derive the pinned source from a manifest and a claimed revision. Used by
// verification after the deployed Worker reports its `/provenance`.
export function assistantSourcePin({ manifest, upstreamSha } = {}) {
  const normalized = validateManifest(manifest);
  const worker = normalized.resources.find(resource => resource.key === 'worker');
  if (!worker) fail('upstream_not_pinned', 'This manifest has no Worker resource');
  const artifact = assistantSourceArtifact({ upstreamSha });
  if (worker.params.sourceSha256 !== artifact.sourceSha256) {
    fail('upstream_not_pinned',
      'The deployed revision does not match the approved source digest',
      { upstreamSha: artifact.upstreamSha });
  }
  return artifact;
}

export function assistantManifestDigest(manifest) {
  return manifestDigest(manifest);
}

// WS3 scope projection: the assistant purpose, the incremental scopes it adds
// over the owner's base grant, and the owner consent copy. A request outside
// that set is refused by the shared contract before anything is asked for.
export function assistantScopePlan({ grantedScopes = CURRENT_BASE_SCOPES } = {}) {
  const plan = planScopeRequest({ serviceId: ASSISTANT_SERVICE_ID, grantedScopes });
  const consent = scopeConsentCopy(ASSISTANT_SERVICE_ID, plan);
  const missing = missingScopesForService(ASSISTANT_SERVICE_ID, grantedScopes);
  return deepFreeze({
    purpose: SERVICE_PURPOSES[ASSISTANT_SERVICE_ID],
    plan,
    consent,
    requiredScopes: requiredScopesForService(ASSISTANT_SERVICE_ID),
    missingScopes: missing
  });
}

export function assertAssistantScopeRequest({ requested, grantedScopes = CURRENT_BASE_SCOPES } = {}) {
  return assertScopeRequest({ serviceId: ASSISTANT_SERVICE_ID, requested, grantedScopes });
}

// The assistant's credential boundary, checked against the WS3 inventory.
export function assistantCredentialBoundary() {
  for (const classId of ASSISTANT_CREDENTIAL_CLASSES) {
    assertNoDurableCentralCustomerCredential({ classId });
  }
  return deepFreeze({ ok: true, classes: ASSISTANT_CREDENTIAL_CLASSES, central: false });
}

// Owner-run evidence (whoami + granted scopes + plan) becomes a fenced WS2
// capability snapshot. Provider evidence is supplied; nothing is invented.
export function assistantCapabilitySnapshot({
  fence, observedAt, expiresAt, github = {}, cloudflare = {}
} = {}) {
  const normalized = validateFence(fence);
  if (!Number.isSafeInteger(observedAt) || observedAt < 1) {
    fail('invalid_assistant_input', 'observedAt must be an epoch second');
  }
  const expiry = expiresAt ?? observedAt + 600;
  return {
    v: 1,
    fence: normalized,
    observedAt,
    expiresAt: expiry,
    providers: {
      github: {
        connected: github.connected ?? false,
        plan: github.plan ?? 'unknown',
        scopes: [...(github.scopes ?? [])],
        features: { ...(github.features ?? {}) }
      },
      cloudflare: {
        connected: cloudflare.connected ?? false,
        plan: cloudflare.plan ?? 'unknown',
        scopes: [...(cloudflare.scopes ?? [])],
        features: { ...(cloudflare.features ?? {}) },
        // The snapshot must belong to the same Cloudflare account as the
        // fence; the shared validator rejects a mismatch.
        ...(cloudflare.accountId === undefined ? {} : { accountId: cloudflare.accountId })
      }
    }
  };
}

export function buildAssistantPreflight({
  manifest, evidence, now, maxAgeSeconds
} = {}) {
  const normalized = validateManifest(manifest);
  if (!evidence) fail('invalid_assistant_input', 'Capability evidence is required');
  const snapshot = assistantCapabilitySnapshot({
    fence: normalized.fence,
    observedAt: evidence.observedAt,
    expiresAt: evidence.expiresAt,
    github: evidence.github,
    cloudflare: evidence.cloudflare
  });
  return buildPreflightReport({
    manifest: normalized,
    capabilitySnapshot: snapshot,
    now,
    ...(maxAgeSeconds === undefined ? {} : { maxAgeSeconds })
  });
}

// The exact review the owner decides on: the WS2 approval envelope plus the
// owner-facing projection (provider names, manual pauses, scopes, lifecycle).
export function buildAssistantReview({
  manifest, preflight, approvalId, now, lifetimeSeconds = 600, baseManifest,
  grantedScopes = CURRENT_BASE_SCOPES, upstreamSha
} = {}) {
  const normalized = validateManifest(manifest);
  // The review must not display a revision the manifest does not bind.
  const source = normalized.kind === 'uninstall'
    ? null
    : assistantSourcePin({ manifest: normalized, upstreamSha });
  if (!APPROVAL_ID.test(approvalId ?? '')) {
    fail('invalid_assistant_input', 'approvalId must be 32 lowercase hex characters');
  }
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_assistant_input', 'now must be an epoch second');
  if (!Number.isSafeInteger(lifetimeSeconds) || lifetimeSeconds < 1 || lifetimeSeconds > 3600) {
    fail('invalid_assistant_input', 'lifetimeSeconds must be 1..3600');
  }
  const approval = buildApprovalRequest({
    manifest: normalized,
    preflight,
    approvalId,
    issuedAt: now,
    expiresAt: now + lifetimeSeconds,
    ...(baseManifest ? { baseManifest } : {})
  });
  const service = getService(normalized.service);
  const plan = assistantPlan({ manifest: normalized, baseManifest });
  // An update review shows the exact mutation and nothing else: the shared
  // update plan lists only the changed and added resources, and every
  // unchanged resource is reported as carried forward, never rewritten.
  let updatePlan = null;
  if (normalized.kind === 'update') {
    if (!baseManifest) {
      fail('base_required', 'An update review needs the manifest it builds on');
    }
    updatePlan = buildUpdatePlan({ currentManifest: baseManifest, nextManifest: normalized });
  }
  const descriptorFor = key => service.resources.find(resource => resource.key === key);
  const identityFor = key => {
    const descriptor = descriptorFor(key);
    const entry = normalized.resources.find(resource => resource.key === key);
    return descriptor && entry
      ? resourceIdentity({
        fence: normalized.fence, serviceId: normalized.service, descriptor, params: entry.params
      })
      : null;
  };
  const reviewResources = normalized.kind === 'update'
    ? updatePlan.resources.map(item => Object.freeze({
      resourceKey: item.resourceKey,
      provider: descriptorFor(item.resourceKey)?.provider ?? null,
      ownership: descriptorFor(item.resourceKey)?.ownership ?? null,
      action: item.operation,
      providerName: identityFor(item.resourceKey)?.providerName ?? null,
      dataHolding: descriptorFor(item.resourceKey)?.uninstall.requiresDataDeletionAcknowledgement === true,
      change: item.change
    }))
    : plan.steps.map(step => Object.freeze({
      resourceKey: step.resourceKey,
      provider: step.provider,
      ownership: step.ownership,
      action: step.kind === 'manual' ? 'owner action'
        : normalized.kind === 'uninstall' ? (step.disposition ?? 'delete') + ' ' + step.providerName
          : step.operationId,
      providerName: step.providerName,
      dataHolding: step.dataHolding
    }));
  const unchanged = normalized.kind === 'update'
    ? service.resources
      .filter(resource => !resource.manual)
      .map(resource => resource.key)
      .filter(key => !updatePlan.order.includes(key))
      .sort()
    : null;
  const scopes = assistantScopePlan({ grantedScopes });
  const manual = service.requires
    .filter(requirement => requirement.kind === 'manual')
    .map(requirement => Object.freeze({ id: requirement.id, description: requirement.description }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const ownerSummary = deepFreeze({
    decision: normalized.kind,
    service: normalized.service,
    manifestDigest: digestOf(normalized),
    source,
    lifecycle: assistantLifecyclePath(normalized.kind),
    resources: reviewResources,
    ...(normalized.kind === 'update' ? {
      base: Object.freeze({
        manifestDigest: normalized.base.manifestDigest,
        approvalDigest: normalized.base.approvalDigest,
        revision: normalized.base.revision
      }),
      unchanged: Object.freeze(unchanged)
    } : {}),
    manualSteps: manual,
    scope: Object.freeze({
      purpose: scopes.purpose,
      newScopes: scopes.plan.newScopes,
      requestedScopes: scopes.plan.requestedScopes,
      consent: scopes.consent.heading
    }),
    facts: Object.freeze({
      providerPlan: normalized.facts.providerPlan,
      dataClassification: normalized.facts.dataClassification,
      retentionDays: normalized.facts.retentionDays,
      deletionPlan: normalized.facts.deletionPlan,
      costReview: normalized.facts.costReview,
      privacyReviewed: normalized.facts.privacyReviewed,
      durableCentralCredentials: normalized.facts.durableCentralCredentials,
      ...(normalized.kind === 'uninstall' ? { deleteData: normalized.facts.deleteData } : {})
    }),
    blockers: preflight.blockingCodes,
    readyForApproval: preflight.readyForApproval,
    approvalExpiresAt: approval.expiresAt
  });

  return deepFreeze({
    manifest: normalized,
    approval,
    preflight,
    plan: updatePlan ?? plan,
    scopes,
    ownerSummary
  });
}

export function verifyAssistantApproval({ approval, manifest, preflight, now, baseManifest, consumedApprovalIds } = {}) {
  return verifyApproval({
    approval,
    manifest,
    preflight,
    now,
    ...(baseManifest ? { baseManifest } : {}),
    ...(consumedApprovalIds ? { consumedApprovalIds } : {})
  });
}

// Dependency-ordered plan derived from the catalogue graph. Provider steps
// carry the deterministic identity and the registered operation; manual steps
// carry the stable owner step id from the catalogue. An uninstall derives its
// identities and parameters from the base manifest, exactly like
// `buildUninstallPlan`.
export function assistantPlan({ manifest, baseManifest } = {}) {
  const normalized = validateManifest(manifest);
  if (normalized.kind === 'uninstall' && !baseManifest) {
    fail('base_required', 'An uninstall plan needs the base manifest');
  }
  const source = normalized.kind === 'uninstall' ? validateManifest(baseManifest) : normalized;
  const service = getService(normalized.service);
  const graph = buildResourceGraph(source);
  const sourceEntry = key => source.resources.find(resource => resource.key === key);
  const stepEntry = key => normalized.resources.find(resource => resource.key === key);
  const steps = [];
  for (const key of graph.order) {
    const descriptor = service.resources.find(resource => resource.key === key);
    const entry = stepEntry(key);
    const params = sourceEntry(key).params;
    const identity = resourceIdentity({
      fence: source.fence,
      serviceId: normalized.service,
      descriptor,
      params
    });
    const disposition = normalized.kind === 'uninstall' ? entry.disposition : null;
    if (descriptor.manual) {
      const requirement = descriptor.requires.find(item => item.kind === 'manual');
      steps.push(deepFreeze({
        kind: 'manual',
        resourceKey: key,
        provider: descriptor.provider,
        ownership: descriptor.ownership,
        operationId: null,
        providerName: identity.providerName,
        stepId: descriptor.uninstall.manualStep ?? requirement?.id ?? key,
        description: requirement?.description ?? descriptor.uninstall.reason,
        dataHolding: descriptor.uninstall.requiresDataDeletionAcknowledgement === true,
        disposition,
        dependsOn: descriptor.dependsOn
      }));
      continue;
    }
    steps.push(deepFreeze({
      kind: 'provider',
      resourceKey: key,
      provider: descriptor.provider,
      ownership: descriptor.ownership,
      operationId: operationFor(normalized, key)?.id ?? null,
      providerName: identity.providerName,
      identity,
      stepId: null,
      description: null,
      dataHolding: descriptor.uninstall.requiresDataDeletionAcknowledgement === true,
      disposition,
      dependsOn: descriptor.dependsOn
    }));
  }
  return deepFreeze({
    service: normalized.service,
    decision: normalized.kind,
    steps,
    order: graph.order,
    providerSteps: steps.filter(step => step.kind === 'provider').map(step => step.resourceKey),
    manualSteps: steps.filter(step => step.kind === 'manual').map(step => Object.freeze({
      resourceKey: step.resourceKey, stepId: step.stepId, description: step.description
    }))
  });
}

// The path this workstream claims the assistant follows. Every hop is checked
// against the shared transition table, so a contract change that removes a hop
// fails here instead of producing an unreachable owner status.
export function assistantLifecyclePath(decision = 'provision') {
  const paths = {
    provision: ['draft', 'preflight_ready', 'awaiting_approval', 'approved', 'queued', 'provisioning', 'pending_deployment', 'live'],
    update: ['live', 'updating', 'provisioning', 'pending_deployment', 'live'],
    uninstall: ['live', 'uninstalling', 'uninstalled']
  };
  const path = paths[decision];
  if (!path) fail('invalid_assistant_input', 'Unknown decision ' + String(decision));
  for (let index = 1; index < path.length; index += 1) {
    if (!canTransition(path[index - 1], path[index])) {
      fail('assistant_lifecycle_drift',
        'The shared lifecycle no longer allows ' + path[index - 1] + ' -> ' + path[index]);
    }
  }
  return Object.freeze(path);
}

// Projection of the CLI's resumable setup state onto shared lifecycle
// vocabulary. The state file stays local; the words the owner sees are shared.
export function projectSetupState(state) {
  const status = id => state?.steps?.[id]?.status ?? 'pending';
  const done = id => status(id) === 'done';
  // A dry run marks its steps done. It never deployed or verified anything, so
  // it can never project as live.
  const simulated = state?.simulated === true ||
    state?.steps?.['self-check']?.dryRun === true ||
    Object.values(state?.steps ?? {}).some(step => step?.dryRun === true);
  let phase = 'draft';
  let next = 'preflight';
  if (state?.failure) {
    phase = 'failed';
    next = 'resume';
  } else if (simulated) {
    const remainingReal = ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check'];
    phase = done('access') || done('worker') ? 'pending_deployment' : 'provisioning';
    if (!done('preflight')) {
      phase = 'draft';
      next = 'preflight';
    } else if (!done('repo') || !done('d1') || !done('worker')) {
      phase = 'provisioning';
      next = !done('repo') ? 'repo' : !done('d1') ? 'd1' : 'worker';
    } else {
      phase = 'pending_deployment';
      next = 'deploy';
    }
    return deepFreeze({
      state: phase,
      next,
      simulated: true,
      remaining: remainingReal,
      summary: summarizeLifecycle(phase),
      contract: CONTRACT
    });
  } else if (done('self-check')) {
    phase = 'live';
    next = null;
  } else if (!done('preflight')) {
    phase = 'draft';
    next = 'preflight';
  } else if (!done('repo') || !done('d1') || !done('worker')) {
    phase = 'provisioning';
    next = !done('repo') ? 'repo' : !done('d1') ? 'd1' : 'worker';
  } else if (!done('access')) {
    phase = 'pending_deployment';
    next = 'access';
  } else if (!done('github-app')) {
    phase = 'pending_deployment';
    next = 'github-app';
  } else if (!done('install')) {
    phase = 'pending_deployment';
    next = 'install';
  } else if (!done('self-check')) {
    phase = 'pending_deployment';
    next = 'self-check';
  }
  const remaining = ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check']
    .filter(id => !done(id));
  return deepFreeze({
    state: phase,
    next,
    simulated: false,
    remaining,
    summary: summarizeLifecycle(phase),
    contract: CONTRACT
  });
}

// The local plan is a *view* of the shared catalogue. This compares the two
// and reports drift instead of letting the checked-in JSON and the contract
// describe different providers or different rollback behaviour.
export function compareProvisioningManifest({ local, manifest } = {}) {
  if (!local || typeof local !== 'object') fail('invalid_assistant_input', 'A local manifest is required');
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  const entries = [];
  const blocking = [];
  const add = (entry, code) => {
    entries.push(deepFreeze(entry));
    if (code) blocking.push(code);
  };

  const declared = local.contract ?? null;
  const contractOk = Boolean(declared) &&
    declared.service === CONTRACT.service &&
    declared.manifestVersion === CONTRACT.manifest &&
    declared.serviceCatalogVersion === CONTRACT.catalog &&
    declared.lifecycleVersion === CONTRACT.lifecycle;
  add({
    localId: null,
    resourceKey: null,
    status: contractOk ? 'matched' : 'drift',
    detail: contractOk ? 'local plan is stamped with the shared contract versions'
      : 'expected contract ' + JSON.stringify(CONTRACT)
  }, contractOk ? null : 'contract_stamp_drift');

  const localResources = Array.isArray(local.resources) ? local.resources : [];
  const byResourceKey = new Map();
  const deferred = [];
  const bindings = [];
  for (const entry of localResources) {
    const mapping = LOCAL_KIND_TO_RESOURCE[entry?.kind];
    if (!mapping) {
      add({
        localId: entry?.id ?? null,
        resourceKey: null,
        status: 'drift',
        detail: 'local kind ' + String(entry?.kind) + ' is not a known assistant resource'
      }, 'unknown_local_resource');
      continue;
    }
    // A deferred entry is a documented follow-up, not part of this plan. It is
    // reported on its own and never satisfies a required catalogue resource.
    if (entry.deferred === true) {
      deferred.push(entry);
      continue;
    }
    if (mapping.role === 'binding') {
      // Secret bindings belong to the Worker resource; they neither create a
      // provider object nor satisfy a catalogue resource on their own.
      bindings.push({ entry, mapping });
      continue;
    }
    if (!byResourceKey.has(mapping.key)) byResourceKey.set(mapping.key, []);
    byResourceKey.get(mapping.key).push({ entry, mapping });
  }

  const descriptorFor = key => service.resources.find(resource => resource.key === key);
  const entryFor = key => normalized.resources.find(resource => resource.key === key);
  const providerNameFor = key => {
    const descriptor = descriptorFor(key);
    const entry = entryFor(key);
    return descriptor && entry
      ? resourceIdentity({
        fence: normalized.fence,
        serviceId: normalized.service,
        descriptor,
        params: entry.params
      }).providerName
      : null;
  };

  for (const descriptor of service.resources) {
    const candidates = byResourceKey.get(descriptor.key) ?? [];
    const expectedName = providerNameFor(descriptor.key);
    if (descriptor.manual) {
      if (!candidates.length) {
        add({
          localId: null, resourceKey: descriptor.key, status: 'drift',
          detail: 'manual owner step has no local entry'
        }, 'manual_step_missing');
        continue;
      }
      for (const { entry } of candidates) {
        if (entry.provider !== undefined && entry.provider !== descriptor.provider) {
          add({
            localId: entry.id, resourceKey: descriptor.key, status: 'drift',
            detail: 'local provider ' + String(entry.provider) +
              ' differs from catalogue provider ' + descriptor.provider
          }, 'provider_drift:' + descriptor.key);
          continue;
        }
        add({
          localId: entry.id,
          resourceKey: descriptor.key,
          status: 'manual',
          detail: 'owner action; product never automates it'
        });
      }
      continue;
    }
    if (!candidates.length) {
      add({
        localId: null, resourceKey: descriptor.key, status: 'drift',
        detail: 'catalogue resource is missing from the local plan'
      }, 'catalog_resource_missing');
      continue;
    }
    for (const { entry } of candidates) {
      if (entry.provider !== undefined && entry.provider !== descriptor.provider) {
        add({
          localId: entry.id, resourceKey: descriptor.key, status: 'drift',
          detail: 'local provider ' + String(entry.provider) +
            ' differs from catalogue provider ' + descriptor.provider
        }, 'provider_drift:' + descriptor.key);
      }
      if (typeof entry.nameTemplate !== 'string') {
        add({ localId: entry.id, resourceKey: descriptor.key, status: 'drift',
          detail: 'provider resource has no name template' }, 'name_template_missing');
        continue;
      }
      const filled = String(entry.nameTemplate)
        .replaceAll('{owner}', normalized.fence.owner.login)
        .replaceAll('{siteSlug}', normalized.fence.site.slug)
        .split('/')
        .pop();
      const matches = filled === expectedName;
      add({
        localId: entry.id,
        resourceKey: descriptor.key,
        status: matches ? 'matched' : 'drift',
        detail: matches ? 'name resolves to ' + expectedName
          : 'local name ' + filled + ' differs from contract name ' + expectedName
      }, matches ? null : 'provider_name_drift:' + descriptor.key);
    }
  }

  // Deferred-only local entries never map to a catalogue resource: the preview
  // Worker is explicitly out of scope until full rendered preview ships.
  const catalogueKeys = new Set(service.resources.map(resource => resource.key));
  for (const entry of deferred) {
    add({
      localId: entry.id, resourceKey: null, status: 'deferred',
      detail: 'not created by setup; documented follow-up (' + String(entry.note ?? 'no note') + ')'
    });
  }
  for (const entry of localResources) {
    const mapping = LOCAL_KIND_TO_RESOURCE[entry?.kind];
    if (!mapping) continue;
    if (entry.deferred === true) continue;
    if (!catalogueKeys.has(mapping.key)) {
      add({ localId: entry.id, resourceKey: mapping.key, status: 'drift',
        detail: 'local resource is not in the catalogue' }, 'unknown_local_resource');
    }
    if (mapping.role === 'manual' && entry.rollback !== 'manual_checklist' &&
        !String(entry.rollback ?? '').startsWith('deleted_with_')) {
      add({ localId: entry.id, resourceKey: mapping.key, status: 'drift',
        detail: 'manual resource claims an automatic rollback' }, 'manual_rollback_unsafe');
    }
  }

  for (const { entry } of bindings) {
    add({
      localId: entry.id, resourceKey: 'worker', status: 'binding',
      detail: 'worker secret bindings, not a separate provider resource'
    });
    const names = Array.isArray(entry.names) ? entry.names : [];
    for (const name of names) {
      if (typeof name !== 'string' || !/^[A-Z][A-Z0-9_]{0,63}$/.test(name)) {
        add({ localId: entry.id, resourceKey: 'worker', status: 'drift',
          detail: 'secret binding name ' + String(name) + ' is invalid' }, 'secret_binding_invalid');
      }
    }
    if (SECRET_VALUE.test(JSON.stringify(entry))) {
      add({ localId: entry.id, resourceKey: 'worker', status: 'drift',
        detail: 'a secret value is present in a committed manifest' }, 'secret_material_in_manifest');
    }
  }

  // A resource the catalogue retains must never be deleted by a local rollback.
  for (const descriptor of service.resources) {
    if (descriptor.uninstall.disposition !== 'retain') continue;
    const candidates = byResourceKey.get(descriptor.key) ?? [];
    for (const { entry } of candidates) {
      if (entry.rollback === 'delete_if_created_this_run') {
        add({ localId: entry.id, resourceKey: descriptor.key, status: 'drift',
          detail: 'catalogue retains this resource; local rollback would delete it' },
        'rollback_destroys_retained:' + descriptor.key);
      }
    }
  }

  if (SECRET_VALUE.test(JSON.stringify(local))) {
    add({ localId: null, resourceKey: null, status: 'drift',
      detail: 'the local plan contains credential material' }, 'secret_material_in_manifest');
  }

  return deepFreeze({
    ok: blocking.length === 0,
    blocking: Object.freeze([...new Set(blocking)].sort()),
    entries: Object.freeze(entries),
    contract: Object.freeze({
      declared,
      expected: CONTRACT,
      ok: contractOk
    }),
    catalog: Object.freeze({
      service: service.id,
      resources: Object.freeze(service.resources.map(resource => Object.freeze({
        key: resource.key,
        kind: resource.kind,
        provider: resource.provider,
        manual: resource.manual,
        uninstall: resource.uninstall.disposition
      })))
    }),
    manifestDigest: digestOf(normalized)
  });
}
