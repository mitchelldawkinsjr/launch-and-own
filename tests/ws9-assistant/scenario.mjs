// WS9 assistant scenario helpers.
//
// The manifest, evidence and adapters are built through the shared contracts
// (src/ws2-provisioning, src/ws3-security) and the truthful mock providers the
// WS4 suite already uses, so this suite proves the assistant consumes the same
// contract rather than a parallel one.
//
// No network, no credential, no secret material.

import { createMockAdapter } from '../ws4-orchestration/scenario.mjs';
import { createInertAdapter, digestOf } from '../../src/ws2-provisioning/index.mjs';
import {
  assistantCapabilitySnapshot,
  assistantFacts,
  assistantFence,
  assistantResourceParams,
  assistantSourceArtifact,
  buildAssistantManifest,
  buildAssistantPreflight,
  buildAssistantReview,
  buildAssistantUpdate
} from '../../assistant/provisioning/contract.mjs';

export { createMockAdapter, createInertAdapter };

export const NOW = 1_760_000_000;

export const OWNER = Object.freeze({ login: 'willow-owner', id: 4242 });
export const ACCOUNT_ID = 'a'.repeat(32);
export const SITE = Object.freeze({ slug: 'willow-studio', id: 'site_willow' });
export const UPSTREAM_SHA = 'a'.repeat(40);
export const UPSTREAM_SHA_2 = 'b'.repeat(40);
export const WORKER_SOURCE = '2'.repeat(64);
export const BINDINGS = '3'.repeat(64);

export const APPROVAL_IDS = Object.freeze({
  provision: '1a'.repeat(16),
  provisionAlt: '2b'.repeat(16),
  update: '5e'.repeat(16),
  uninstall: '3c'.repeat(16)
});

export function fence() {
  return assistantFence({
    ownerLogin: OWNER.login,
    ownerId: OWNER.id,
    accountId: ACCOUNT_ID,
    siteSlug: SITE.slug,
    siteId: SITE.id
  });
}

export function makeAssistantManifest({ facts = {}, kind, base } = {}) {
  return buildAssistantManifest({
    fence: fence(),
    upstreamSha: UPSTREAM_SHA,
    kind,
    base,
    resources: assistantResourceParams({
      description: 'Willow Studio assistant',
      upstreamSha: UPSTREAM_SHA,
      bindingsDigest: BINDINGS,
      compatibilityDate: '2026-01-01'
    }),
    facts: assistantFacts(facts)
  });
}

// Owner-run evidence: connected providers and exactly the scopes the catalogue
// asks for, observed now. `overrides` lets a test withhold a scope or drift the
// account to prove preflight refuses it.
export function makeEvidence({
  observedAt = NOW, expiresAt = NOW + 600, github = {}, cloudflare = {}
} = {}) {
  return assistantCapabilitySnapshot({
    fence: fence(),
    observedAt,
    expiresAt,
    github: {
      connected: true,
      plan: 'free',
      scopes: ['repository_creation:write', 'contents:write'],
      ...github
    },
    cloudflare: {
      connected: true,
      plan: 'free',
      scopes: ['d1.write', 'workers-scripts.admin', 'ai.write'],
      ...cloudflare
    }
  });
}

export function preflightFor(manifest, { evidence = makeEvidence(), now = NOW + 1 } = {}) {
  const snapshot = evidence;
  return buildAssistantPreflight({
    manifest,
    now,
    evidence: {
      observedAt: snapshot.observedAt,
      expiresAt: snapshot.expiresAt,
      github: snapshot.providers.github,
      cloudflare: snapshot.providers.cloudflare
    }
  });
}

export function reviewFor(manifest, {
  evidence = makeEvidence(), now = NOW + 1, approvalId = APPROVAL_IDS.provision,
  lifetimeSeconds = 600, baseManifest, upstreamSha = UPSTREAM_SHA
} = {}) {
  const preflight = preflightFor(manifest, { evidence, now });
  return buildAssistantReview({
    manifest,
    preflight,
    approvalId,
    now,
    lifetimeSeconds,
    baseManifest,
    upstreamSha
  });
}

// The `/provenance` body a deployed Worker returns for this revision.
export function provenanceFor(upstreamSha = UPSTREAM_SHA) {
  return { upstreamSha, sourceSha256: assistantSourceArtifact({ upstreamSha }).sourceSha256 };
}

// A new pinned revision of an already-provisioned assistant: the shared
// update contract in scenario form. Only the Worker's pinned source changes;
// every other resource and identity is carried over from the base.
export function makeAssistantUpdate(base, baseApproval, {
  upstreamSha = UPSTREAM_SHA_2, bindingsDigest, compatibilityDate, facts,
  approvalId = APPROVAL_IDS.update, now = NOW + 9, lifetimeSeconds = 600
} = {}) {
  const manifest = buildAssistantUpdate({
    base,
    baseApproval,
    upstreamSha,
    ...(bindingsDigest === undefined ? {} : { bindingsDigest }),
    ...(compatibilityDate === undefined ? {} : { compatibilityDate }),
    ...(facts === undefined ? {} : { facts })
  });
  const review = reviewFor(manifest, { now, approvalId, lifetimeSeconds, baseManifest: base, upstreamSha });
  return { manifest, review, preflight: review.preflight, approval: review.approval };
}

export function createAdapters({ outcomes = {}, github, cloudflare } = {}) {
  const gh = github ?? createMockAdapter('github', { outcomes });
  const cf = cloudflare ?? createMockAdapter('cloudflare', { outcomes });
  cf.connectGithub(gh);
  const upload = 'cloudflare.workers.script.upload';
  const implementation = cf.adapter.implementations[upload];
  return {
    github: gh.adapter,
    cloudflare: {
      ...cf.adapter,
      implementations: {
        ...cf.adapter.implementations,
        [upload]: {
          ...implementation,
          async observe(context, options) {
            const result = await implementation.observe(context, options);
            if (!options?.targetResourceId || !result.found) return result;
            const revision = [UPSTREAM_SHA, UPSTREAM_SHA_2].find(upstreamSha => {
              const { sourceSha256 } = assistantSourceArtifact({ upstreamSha });
              return result.output.digest === digestOf({ ...context.params, sourceSha256 });
            });
            return { ...result, output: { ...result.output, revision: revision ?? null } };
          }
        }
      }
    },
    assertCurrentUpdateAuthorization: async () => true,
    mocks: { github: gh, cloudflare: cf }
  };
}

export function updateDeployment(run, upstreamSha) {
  const worker = run.receipts.findLast(receipt => receipt.resourceKey === 'worker');
  return {
    ...provenanceFor(upstreamSha),
    accountId: ACCOUNT_ID,
    workerId: worker.provider.resourceId,
    deploymentId: 'mock-deployment',
    artifactDigest: worker.output.digest
  };
}

// Minimal resumable setup state, the shape `assistant/setup/provision.mjs`
// writes to disk.
export function setupState(overrides = {}) {
  const steps = ['preflight', 'repo', 'd1', 'worker', 'access', 'github-app', 'install', 'self-check'];
  return {
    version: 1,
    runId: 'ws9-run',
    siteSlug: SITE.slug,
    owner: OWNER.login,
    steps: Object.fromEntries(steps.map(id => [id, { status: 'pending' }])),
    ...overrides
  };
}

export function withSteps(state, done) {
  return {
    ...state,
    steps: Object.fromEntries(Object.entries(state.steps).map(([id, value]) => [
      id,
      done.includes(id) ? { status: 'done' } : value
    ]))
  };
}
