#!/usr/bin/env node
// WS9 owner-facing plan: print the exact assistant provisioning review the
// shared contract would authorise, without touching a provider.
//
//   node assistant/provisioning/plan.mjs \
//     --owner willow-owner --owner-id 4242 --account-id <32hex> \
//     --site-slug willow-studio --upstream-sha <40hex> \
//     --bindings-sha <64hex> [--evidence evidence.json] \
//     [--state provisioning/state.<runId>.json] [--json]
//
// The only provider evidence this command accepts is a file the owner produced
// (scopes from `wrangler whoami` / the OAuth grant). Without it the plan is
// printed and preflight is reported as not run — never as ready. A blocked
// preflight still prints the planned mutations and the blocker codes; only the
// approval is withheld.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import {
  CONTRACT,
  assistantCapabilitySnapshot,
  assistantFacts,
  assistantFence,
  assistantLifecyclePath,
  assistantManifestDigest,
  assistantPlan,
  assistantResourceParams,
  assistantScopePlan,
  assistantSourceArtifact,
  buildAssistantManifest,
  buildAssistantPreflight,
  buildAssistantReview,
  compareProvisioningManifest,
  projectSetupState
} from './contract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCAL_MANIFEST = join(HERE, 'manifest.json');

function arg(name) {
  const index = process.argv.indexOf('--' + name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function has(name) {
  return process.argv.includes('--' + name);
}

function usage(message) {
  if (message) console.error(message);
  console.error('Usage: node assistant/provisioning/plan.mjs --owner <login> --owner-id <id> ' +
    '--account-id <32hex> --site-slug <slug> --upstream-sha <40hex> ' +
    '--bindings-sha <64hex> [--evidence <json>] [--state <json>] [--json]');
  process.exit(2);
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

function table(rows, columns) {
  const widths = columns.map(column => Math.max(
    column.label.length,
    ...rows.map(row => String(row[column.key] ?? '').length)
  ));
  const line = values => values.map((value, index) =>
    String(value ?? '').padEnd(widths[index])).join('  ');
  return [
    line(columns.map(column => column.label)),
    line(widths.map(width => '-'.repeat(width))),
    ...rows.map(row => line(columns.map(column => row[column.key])))
  ].join('\n');
}

async function main() {
  const owner = arg('owner');
  const ownerId = Number(arg('owner-id'));
  const accountId = arg('account-id');
  const siteSlug = arg('site-slug');
  const upstreamSha = arg('upstream-sha');
  const bindingsSha = arg('bindings-sha');
  if (!owner || !Number.isSafeInteger(ownerId) || !accountId || !siteSlug ||
      !upstreamSha || !bindingsSha) {
    usage('Missing required inputs.');
  }

  const now = Number(arg('now')) || Math.floor(Date.now() / 1000);
  const source = assistantSourceArtifact({ upstreamSha });
  // A caller that also passes the worker digest must agree with the pin.
  if (arg('worker-source-sha') && arg('worker-source-sha') !== source.sourceSha256) {
    console.error('invalid_assistant_input: --worker-source-sha does not match the upstream revision');
    process.exit(2);
  }

  const fence = assistantFence({
    ownerLogin: owner,
    ownerId,
    accountId,
    siteSlug,
    siteId: arg('site-id')
  });
  const manifest = buildAssistantManifest({
    fence,
    upstreamSha,
    resources: assistantResourceParams({
      description: arg('description') ?? siteSlug + ' assistant',
      upstreamSha,
      bindingsDigest: bindingsSha,
      compatibilityDate: arg('compatibility-date') ?? '2026-01-01'
    }),
    facts: assistantFacts({
      providerPlan: arg('provider-plan') ?? 'free',
      retentionDays: Number(arg('retention-days')) || 30,
      deletionPlan: arg('deletion-plan') ?? 'time-bound'
    })
  });
  const digest = assistantManifestDigest(manifest);
  const scopes = assistantScopePlan();
  const local = await readJson(LOCAL_MANIFEST);
  const drift = compareProvisioningManifest({ local, manifest });

  let preflight = null;
  let review = null;
  let approvalError = null;
  let evidenceSource = null;
  if (arg('evidence')) {
    const evidence = await readJson(resolve(arg('evidence')));
    evidenceSource = arg('evidence');
    const snapshot = assistantCapabilitySnapshot({
      fence,
      observedAt: evidence.observedAt ?? now,
      expiresAt: evidence.expiresAt ?? (evidence.observedAt ?? now) + 600,
      github: evidence.github,
      cloudflare: evidence.cloudflare
    });
    preflight = buildAssistantPreflight({
      manifest,
      now,
      evidence: {
        observedAt: snapshot.observedAt,
        expiresAt: snapshot.expiresAt,
        github: snapshot.providers.github,
        cloudflare: snapshot.providers.cloudflare
      }
    });
    try {
      review = buildAssistantReview({
        manifest,
        preflight,
        approvalId: arg('approval-id') ?? randomBytes(16).toString('hex'),
        now,
        upstreamSha
      });
    } catch (error) {
      // A blocked preflight is a normal, reportable outcome: print the plan
      // and the blockers, and withhold the approval.
      if (error.code === 'preflight_not_ready' || error.code === 'manual_steps_not_acknowledged') {
        approvalError = error.code;
      } else {
        throw error;
      }
    }
  }

  const plan = assistantPlan({ manifest });
  const state = arg('state') ? projectSetupState(await readJson(resolve(arg('state')))) : null;

  const report = {
    contract: CONTRACT,
    upstreamSha,
    source: { upstreamSha: source.upstreamSha, sourceSha256: source.sourceSha256 },
    manifestDigest: digest,
    lifecycle: assistantLifecyclePath('provision'),
    resources: plan.steps.map(step => ({
      resourceKey: step.resourceKey,
      provider: step.provider,
      operation: step.operationId,
      providerName: step.providerName,
      manual: step.kind === 'manual',
      stepId: step.stepId,
      dataHolding: step.dataHolding
    })),
    scope: {
      purpose: scopes.purpose,
      newScopes: scopes.plan.newScopes,
      missingScopes: scopes.missingScopes,
      requiredScopes: scopes.requiredScopes
    },
    preflight: preflight ? {
      status: preflight.status,
      blockers: preflight.blockingCodes,
      manualSteps: preflight.manualSteps,
      readyForApproval: preflight.readyForApproval,
      evidence: evidenceSource
    } : { status: 'not_run', reason: 'no owner evidence supplied' },
    approval: review ? {
      approvalId: review.approval.approvalId,
      approvalDigest: review.approval.approvalDigest,
      issuedAt: review.approval.issuedAt,
      expiresAt: review.approval.expiresAt
    } : null,
    approvalError,
    drift: {
      ok: drift.ok,
      blocking: drift.blocking,
      entries: drift.entries
    },
    state
  };

  if (has('json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('Assistant provisioning plan — shared WS2/WS3 contract');
    console.log('contract: manifest v' + CONTRACT.manifest + ', catalogue v' + CONTRACT.catalog +
      ', lifecycle v' + CONTRACT.lifecycle);
    console.log('upstream: ' + source.upstreamSha + '  (source ' + source.sourceSha256.slice(0, 12) + '…)');
    console.log('manifest: ' + digest);
    console.log('');
    console.log(table(report.resources, [
      { key: 'resourceKey', label: 'resource' },
      { key: 'provider', label: 'provider' },
      { key: 'operation', label: 'operation' },
      { key: 'providerName', label: 'provider name' },
      { key: 'stepId', label: 'owner step' }
    ]));
    console.log('');
    console.log('scope purpose: ' + scopes.purpose);
    console.log('new scopes:    ' + (scopes.plan.newScopes.join(', ') || '(none)'));
    console.log('missing:       ' + (scopes.missingScopes.join(', ') || '(none)'));
    console.log('');
    if (!preflight) {
      console.log('preflight: not run (no owner evidence file). Nothing is approved.');
      console.log('Required evidence scopes: ' + scopes.requiredScopes.join(', '));
    } else {
      console.log('preflight: ' + preflight.status +
        (preflight.blockingCodes.length ? ' [' + preflight.blockingCodes.join(', ') + ']' : ''));
      if (review) {
        console.log('approval:  ' + review.approval.approvalId + ' until ' +
          new Date(review.approval.expiresAt * 1000).toISOString());
        console.log('expires in ' + (review.approval.expiresAt - now) + 's; exact manifest digest above.');
      } else {
        console.log('approval:  withheld (' + approvalError + ') — resolve the blockers above.');
      }
      for (const step of preflight.manualSteps) {
        console.log('owner pause: ' + step.id + ' — ' + step.description);
      }
    }
    console.log('');
    console.log('local plan drift: ' + (drift.ok ? 'clean' : 'BLOCKING ' + drift.blocking.join(', ')));
    for (const entry of drift.entries) {
      console.log('  ' + entry.status.padEnd(8) + ' ' + (entry.localId ?? entry.resourceKey ?? '-') +
        '  ' + entry.detail);
    }
    if (state) {
      console.log('');
      console.log('setup state: ' + state.state +
        (state.simulated ? ' (simulated — nothing deployed)' : '') +
        (state.next ? ' (next: ' + state.next + ')' : ''));
    }
  }

  process.exit(drift.ok ? 0 : 1);
}

main().catch(error => {
  console.error(error.code ? error.code + ': ' + error.message : error.stack);
  process.exit(1);
});
