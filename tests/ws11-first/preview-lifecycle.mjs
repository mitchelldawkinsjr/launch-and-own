// Preview lifecycle run for the chatbot adapter.
//
// This file is executed inside the disposable preview tree created by
// `assistant/chatbot/preview-catalogue.mjs`, where the reviewed WS2/WS3/WS10
// registrations have been installed exactly as `WIRING_PATCH` describes. It
// therefore exercises the *real* shared WS4 engine and WS5 lifecycle for the
// chatbot service — not the WS10 fixture — and then proves that the configured
// Worker is reachable over HTTP with the plan's own settings.
//
// It prints one JSON document and nothing else.

import { createChatbotAdapter } from '../../assistant/chatbot/adapter.mjs';
import { chatbotBuildPin, chatbotSchemaSha256, chatbotSourceSha256 } from '../../assistant/chatbot/build.mjs';
import { CHATBOT_MANUAL_STEPS, installationStatus } from '../../assistant/chatbot/catalogue-revision.mjs';
import { createD1, createChatbotEnv, createClock, startChatbotServer, startTurnstileStub } from '../../assistant/chatbot/harness.mjs';
import { chatbotPlan, verifyChatbotPlan } from '../../assistant/chatbot/plan.mjs';
import { verifyChatbotReachability } from '../../assistant/chatbot/reachability.mjs';
import { createOwnerScopeDecision, getScopeOption } from '../../assistant/chatbot/scope.mjs';
import {
  ACKNOWLEDGED,
  APPROVAL_IDS,
  FENCE,
  createLifecycleHarness,
  makeSite,
  makeSnapshot
} from '../ws10-catalog/support.mjs';
import {
  createMockAdapter,
  createMockEvidenceCollector,
  mockAttemptEvidence,
  mockRegistry
} from '../ws4-orchestration/scenario.mjs';
import { createLifecycleManager } from '../../onboarding/ws5-lifecycle/index.mjs';
import {
  buildConsentRecords,
  createMemoryJobStore,
  createProvisioningEngine
} from '../../onboarding/ws4-orchestration/index.mjs';
import { digestOf, validateOperationParams } from '../../src/ws2-provisioning/index.mjs';
import { ASSISTANT_USAGE, planEvidence } from '../fixtures/ws3-security/scenario.mjs';

/**
 * The WS5 harness, wired with chatbot consent inputs. This is the shared
 * engine, store, registry and manager — only the trusted consent collector is
 * service-specific, exactly as it is in production.
 */
function createChatbotLifecycleHarness({ startAt }) {
  const github = createMockAdapter('github');
  const cloudflare = createMockAdapter('cloudflare');
  let milliseconds = startAt * 1000;
  const now = () => Math.floor(milliseconds / 1000);
  const store = createMemoryJobStore();
  const session = {
    authorizationEpoch: 1_760_000_007,
    sessionHash: 'c'.repeat(64),
    sessionExpiresAt: startAt + 3600,
    grantExpiresAt: startAt + 3600
  };
  const registry = mockRegistry({ github, cloudflare });
  const collectConsentInputs = () => ({
    planEvidence: planEvidence({ observedAt: now(), expiresAt: now() + 600 }),
    usage: ASSISTANT_USAGE
  });
  const collectEvidence = createMockEvidenceCollector({ github, cloudflare, overrides: session });
  const readAttemptEvidence = mockAttemptEvidence({ github, cloudflare });
  const engine = createProvisioningEngine({
    registry,
    store,
    now,
    collectConsentInputs,
    readAttemptEvidence,
    collectEvidence
  });
  const manager = createLifecycleManager({
    engine,
    store,
    registry,
    now,
    collectEvidence,
    readAttemptEvidence,
    collectConsentInputs,
    exportData: ({ manifest, resourceKeys }) => Promise.resolve({
      digest: digestOf({ preview: manifest.fence.site.id, resources: [...resourceKeys].sort() }),
      bytes: 1024,
      fileCount: 1,
      delivery: 'Preview rehearsal'
    })
  });
  const consentFor = manifest => buildConsentRecords({
    manifest,
    now: now(),
    planEvidence: collectConsentInputs().planEvidence,
    usage: ASSISTANT_USAGE,
    costAcknowledgement: true,
    privacyAcknowledgement: true
  });
  return {
    manager,
    engine,
    store,
    now,
    github,
    cloudflare,
    registry,
    expected: () => ({ authorizationEpoch: session.authorizationEpoch, sessionHash: session.sessionHash }),
    consentFor
  };
}

function expectedOf(value) {
  return typeof value === 'function' ? value() : value;
}

function writes(lifecycle) {
  return [...lifecycle.github.calls, ...lifecycle.cloudflare.calls]
    .filter(call => call.method === 'apply' || call.method === 'remove')
    .map(call => ({ operationId: call.operationId, resourceKey: call.resourceKey }));
}

async function main() {
  const startAt = Date.parse('2026-12-10T10:00:00.000Z') / 1000;
  const lifecycle = createChatbotLifecycleHarness({ startAt });
  const now = lifecycle.now();
  const today = new Date(now * 1000).toISOString().slice(0, 10);
  const site = makeSite();
  const snapshot = makeSnapshot({ observedAt: now, expiresAt: now + 600 });
  const grants = {
    github: { scopes: ['contents:write', 'repository_creation:write'] },
    cloudflare: {
      scopes: [
        'account-settings.write', 'page.read', 'page.write',
        'd1.write', 'workers-scripts.admin', 'ai.write'
      ]
    }
  };
  const checks = {
    capabilitySnapshot: snapshot,
    grants,
    readyServices: ['zip_launch'],
    acknowledgedManualSteps: [...ACKNOWLEDGED, ...CHATBOT_MANUAL_STEPS.map(step => step.id)],
    costReviewed: true,
    now
  };
  const decision = createOwnerScopeDecision({
    option: 'grounded_chat_worker',
    selectedBy: 'owner@willow.example',
    selectedAt: today,
    acknowledgements: ['public-content-reviewed', 'transcript-retention', 'model-cost-approved'],
    monthlyQuestions: 1000,
    monthlyCeilingUsd: 5
  });
  const ownerSession = Object.freeze({});
  const authenticateOwner = session => session === ownerSession
    ? { githubUserId: FENCE.owner.id, cloudflareAccountId: FENCE.account.accountId }
    : null;
  const consentFor = manifest => lifecycle.consentFor(manifest);
  const pin = chatbotBuildPin();
  const pluginModel = '@cf/openai/gpt-oss-120b';
  const adapter = createChatbotAdapter({
    manager: lifecycle.manager,
    consentFor: ({ manifest }) => consentFor(manifest),
    readSite: id => (id === site.siteId ? site : null),
    authenticateOwner,
    scopeDecision: decision,
    fence: FENCE,
    now: lifecycle.now,
    today,
    model: pluginModel,
    build: {
      sourceSha256: chatbotSourceSha256(),
      schemaSha256: chatbotSchemaSha256(),
      bindingsDigest: pin.bindingsDigest
    }
  });

  const plan = adapter.planFor(site);
  const planReport = verifyChatbotPlan(plan, { today, fence: FENCE });

  // Even with the catalogue installed, no adapter exists without a recorded
  // owner decision. The recommendation is never a default.
  let adapterWithoutDecision = null;
  try {
    createChatbotAdapter({
      manager: lifecycle.manager,
      consentFor,
      readSite: id => (id === site.siteId ? site : null),
      authenticateOwner,
      fence: FENCE,
      now: lifecycle.now,
      today
    });
  } catch (error) {
    adapterWithoutDecision = error.code ?? error.message;
  }

  // Every owner-selectable scope must produce operations that the *installed*
  // registry accepts. Only `grounded_chat_worker` owns a Worker, so the other
  // two are AI Search-only; their settings record still has to be valid, and
  // its Turnstile state must follow the scope rather than being assumed true.
  const scopeMatrix = ['search_widget', 'grounded_chat_worker', 'managed_chat_endpoint'].map(optionId => {
    const scopeOption = getScopeOption(optionId);
    const scopeDecision = createOwnerScopeDecision({
      option: optionId,
      selectedBy: 'owner@willow.example',
      selectedAt: today,
      acknowledgements: scopeOption.acknowledgements,
      monthlyQuestions: 1000,
      monthlyCeilingUsd: 5
    });
    const scopePlan = chatbotPlan({
      site,
      fence: FENCE,
      decision: scopeDecision,
      today,
      sourceSha256: pin.sourceSha256,
      schemaSha256: pin.schemaSha256
    });
    const operations = scopePlan.operations.map(entry => {
      const result = validateOperationParams(entry.operationId, entry.params);
      return {
        resourceKey: entry.resourceKey,
        operationId: entry.operationId,
        ok: result.ok,
        issues: result.issues
      };
    });
    return {
      option: optionId,
      resources: Object.keys(scopePlan.resources).sort(),
      turnstile: scopePlan.settings.turnstile,
      generates: scopePlan.settings.generates,
      planDigest: scopePlan.planDigest,
      operationsOk: operations.every(entry => entry.ok),
      operations
    };
  });

  const jobId = 'chatbot-preview';
  const clickKey = 'chatbot-click-0001';
  const started = await adapter.adapter.begin({ jobId, clickKey, site, snapshot, checks });
  const reviewed = await adapter.adapter.review({
    jobId,
    manifest: started.manifest,
    preflight: started.report,
    approvalId: APPROVAL_IDS.zip,
    consent: consentFor(started.manifest),
    expected: expectedOf(lifecycle.expected)
  });
  const recorded = await adapter.adapter.recordOwnerDecision({
    jobId,
    manifest: started.manifest,
    reviewDigest: reviewed.reviewDigest,
    decision: 'approved',
    authContext: ownerSession
  });
  const approved = await adapter.adapter.authorize({
    jobId,
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    decisionId: recorded.decisionId,
    authContext: ownerSession,
    consent: consentFor(started.manifest),
    expected: expectedOf(lifecycle.expected)
  });
  const ran = await adapter.adapter.apply({
    jobId,
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    execution: approved.execution,
    expected: expectedOf(lifecycle.expected)
  });
  const verified = await adapter.adapter.verify({
    jobId,
    manifest: started.manifest,
    preflight: started.report,
    approval: reviewed.approvalRequest,
    execution: approved.execution,
    expected: expectedOf(lifecycle.expected)
  });
  const state = await lifecycle.manager.stateOf(jobId);

  // The approved manifest and the reviewed mutation plan, side by side.
  const resources = started.manifest.resources.map(entry => ({
    key: entry.key,
    params: entry.params
  }));
  const previewSteps = reviewed.plan.steps.map(step => ({
    resourceKey: step.resourceKey,
    operationId: step.operationId,
    providerName: step.providerName,
    role: step.role,
    idempotencyKey: step.idempotencyKey
  }));

  // Reachability: start the configured Worker from the plan's own vars and ask
  // it the four approved questions over HTTP.
  const db = createD1();
  const clock = createClock(new Date(now * 1000).toISOString());
  const { env } = createChatbotEnv({
    db,
    model: plan.settings.model,
    planDigest: plan.planDigest,
    chunks: [
      { text: 'Willow Studio opens at 9am on weekdays.', score: 0.82, url: 'https://willow.example/hours' },
      { text: 'We are closed on public holidays.', score: 0.41, url: 'https://willow.example/holidays' }
    ],
    answer: {
      choices: [{ index: 0, message: { role: 'assistant', content: 'Willow Studio opens at 9am on weekdays.' } }]
    },
    overrides: {
      DAILY_QUESTION_LIMIT: String(plan.settings.limits.dailyQuestions),
      MONTHLY_QUESTION_LIMIT: String(plan.settings.limits.monthlyQuestions),
      PER_MINUTE_LIMIT: String(plan.settings.limits.perMinute),
      DAILY_NEURON_BUDGET: String(plan.settings.limits.dailyNeurons),
      RETENTION_DAYS: String(plan.settings.retentionDays),
      AI_MODEL: plan.settings.model,
      CHATBOT_SOURCE_SHA256: plan.build.sourceSha256
    }
  });
  const turnstile = await startTurnstileStub({});
  const server = await startChatbotServer({ env, fetchFn: turnstile.fetchFn, now: clock.now });
  let reachability;
  try {
    reachability = await verifyChatbotReachability({
      plan,
      base: server.base,
      origin: 'https://willow.example',
      token: 'good-token'
    });
  } finally {
    await server.close();
    await turnstile.close();
  }

  const evidence = {
    ok: state.phase === 'live' && verified.verified === true && planReport.runnable && reachability.ok &&
      adapterWithoutDecision === 'scope_decision_required' &&
      scopeMatrix.every(entry => entry.operationsOk),
    catalogue: installationStatus(),
    today,
    adapterWithoutDecision,
    scopeMatrix,
    plan: {
      planDigest: plan.planDigest,
      option: plan.option,
      monthlyQuestions: plan.monthlyQuestions,
      settings: plan.settings,
      operations: plan.operations,
      manualSteps: plan.manualSteps,
      workerVars: plan.workerVars,
      estimate: { totalUsd: plan.estimate.totalUsd, model: plan.estimate.model },
      evidence: plan.evidence
    },
    planReport: {
      ok: planReport.ok,
      runnable: planReport.runnable,
      checks: planReport.checks
    },
    lifecycle: {
      phases: ['begin', 'review', 'decide', 'authorize', 'apply', 'verify'],
      phase: state.phase,
      verified: verified.verified === true,
      applied: ran?.receipts?.length ?? null,
      manifestDigest: started.manifestDigest,
      approvalDigest: reviewed.approvalRequest.approvalDigest,
      decisionId: recorded.decisionId,
      planPreview: previewSteps,
      resources,
      providerWrites: writes(lifecycle),
      manualSteps: reviewed.bundle.manualSteps
    },
    reachability: {
      ok: reachability.ok,
      planDigest: reachability.planDigest,
      checks: reachability.checks,
      problems: reachability.problems
    }
  };
  process.stdout.write(JSON.stringify(evidence));
}

main().catch(error => {
  process.stdout.write(JSON.stringify({
    ok: false,
    error: { code: error?.code ?? null, message: error?.message ?? String(error), details: error?.details ?? null }
  }));
  process.exitCode = 1;
});
