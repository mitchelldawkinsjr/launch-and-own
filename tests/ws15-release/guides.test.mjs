// WS15 — support and uninstall guide tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SERVICE_IDS,
  manualRequirements
} from '../../src/ws2-provisioning/index.mjs';
import {
  FAILURE_GUIDANCE,
  buildAllGuides,
  buildServiceGuide,
  formatGuideIndex,
  formatGuideMarkdown,
  validateGuide
} from '../../onboarding/ws15-release/index.mjs';

test('every catalogue service has a validated support and uninstall guide', () => {
  const guides = buildAllGuides();
  assert.deepEqual(guides.map(guide => guide.service), [...SERVICE_IDS]);
  for (const guide of guides) {
    assert.equal(validateGuide(guide).service, guide.service);
    assert.ok(guide.whatYouNeed.length > 0, guide.service + ' needs what-you-need guidance');
    assert.equal(guide.providerCosts.known, true);
    assert.ok(guide.providerCosts.message.length > 10);
    assert.ok(guide.support.ifSomethingFails.length > 0);
    assert.ok(guide.support.howToGetHelp.length > 0);
    assert.ok(guide.uninstall.steps.length >= 3);
    assert.ok(guide.uninstall.whatYouKeep.length > 0);
  }
});

test('every guide explains how to add and verify the service without a terminal', () => {
  for (const serviceId of SERVICE_IDS) {
    const guide = buildServiceGuide({ serviceId });
    assert.ok(guide.ownerFlow.add.length >= 3, serviceId + ' needs add steps');
    assert.ok(guide.ownerFlow.verify.length >= 3, serviceId + ' needs verification steps');
    assert.match(guide.ownerFlow.ifItIsNotListed,
      /do not (?:add it again|start a second launch|run the setup wizard again)/i);
    const markdown = formatGuideMarkdown(guide);
    assert.match(markdown, /## Add and verify this service/);
    assert.match(markdown, /### Add it/);
    assert.match(markdown, /### Check that it worked/);
    assert.match(markdown, /Live verified/);
  }
});

test('ZIP launch and the assistant describe their real journeys, not an install into an existing site', () => {
  const zip = buildServiceGuide({ serviceId: 'zip_launch' });
  const zipSteps = [...zip.ownerFlow.add, ...zip.ownerFlow.verify].join(' ');
  assert.match(zipSteps, /ZIP launch is what creates the site/i);
  assert.doesNotMatch(zip.ownerFlow.add[0], /site you already launched/i);
  const zipRemoval = zip.uninstall.steps.map(step => step.action).join(' ');
  assert.match(zipRemoval, /Launch & Own has no removal action for a launched site/i);
  assert.match(zipRemoval, /Workers & Pages.*Delete project/i);
  assert.match(zipRemoval, /If Web Analytics was enabled.*remove the matching site/i);
  assert.match(zipRemoval, /Keep the GitHub repository/i);

  const assistant = buildServiceGuide({ serviceId: 'assistant' });
  const assistantSteps = [...assistant.ownerFlow.add, ...assistant.ownerFlow.verify].join(' ');
  assert.match(assistantSteps, /setup wizard/i);
  assert.match(assistantSteps, /not added through the activation shell/i);
  assert.match(assistantSteps, /Access application and the private GitHub App/i);
  assert.match(assistant.uninstall.steps.map(step => step.action).join(' '),
    /Remove the Cloudflare Access application and the private GitHub App yourself/i);
});

test('a guide without add and verify guidance is refused', () => {
  const guide = buildServiceGuide({ serviceId: 'domain' });
  assert.throws(() => validateGuide({ ...guide, ownerFlow: { ...guide.ownerFlow, verify: [] } }),
    error => error.code === 'invalid_guide');
});

test('the guide names the owner provider steps from the reviewed catalogue', () => {
  for (const serviceId of SERVICE_IDS) {
    const guide = buildServiceGuide({ serviceId });
    assert.deepEqual(
      guide.ownerSteps.map(step => step.id),
      manualRequirements(serviceId).map(step => step.id),
      serviceId + ' owner steps must match the catalogue'
    );
  }
});

test('provider costs and published limits are derived, never estimated', () => {
  const forms = buildServiceGuide({ serviceId: 'forms' });
  assert.equal(forms.providerCosts.billing, 'customer');
  assert.deepEqual(forms.providerCosts.products, ['d1', 'workers']);
  assert.ok(forms.providerCosts.providerLimits.some(limit => limit.id === 'd1-free'));
  assert.ok(forms.providerCosts.providerLimits.some(limit => limit.id === 'workers-free'));
  assert.match(forms.providerCosts.publishedNotUsage, /not your current usage/i);

  const domain = buildServiceGuide({ serviceId: 'domain' });
  assert.equal(domain.providerCosts.billing, 'external');
  assert.match(domain.providerCosts.message, /outside provider/i);
});

test('a data-holding service gates uninstall on an export or acknowledgement', () => {
  const forms = buildServiceGuide({ serviceId: 'forms' });
  assert.equal(forms.uninstall.destructive, true);
  assert.deepEqual(forms.uninstall.dataAtRisk, ['database']);
  assert.equal(forms.uninstall.exportRequired, true);
  assert.ok(forms.uninstall.steps.some(step => step.safety === 'owner_export_first'));
  assert.match(forms.uninstall.exportGuidance, /export/i);
  assert.ok(forms.uninstall.whatYouKeep.length > 0);

  const assistant = buildServiceGuide({ serviceId: 'assistant' });
  assert.equal(assistant.uninstall.destructive, true);
  assert.deepEqual(assistant.uninstall.dataAtRisk, ['database']);
});

test('a non-destructive uninstall still states what the owner keeps', () => {
  const domain = buildServiceGuide({ serviceId: 'domain' });
  assert.equal(domain.uninstall.destructive, false);
  assert.equal(domain.uninstall.exportRequired, false);
  assert.ok(domain.uninstall.whatYouKeep.some(item => /DNS records/i.test(item)));
  assert.match(domain.uninstall.contractNote, /never deletes DNS records or the zone/);

  const redirects = buildServiceGuide({ serviceId: 'redirects' });
  assert.equal(redirects.uninstall.destructive, false);
  assert.ok(redirects.uninstall.whatYouKeep.some(item => /commit history/i.test(item)));
});

test('support guidance reuses the verified WS14 refusal codes and needs no terminal', () => {
  const codes = new Set(FAILURE_GUIDANCE.map(entry => entry.code));
  for (const code of [
    'approval_expired', 'approval_consumed', 'activation_active', 'grant_scope_missing',
    'grant_not_connected', 'verification_mismatch', 'cost_review_not_ready', 'over_limit',
    'rollback_not_applicable', 'delete_target_changed'
  ]) {
    assert.ok(codes.has(code), 'missing support code ' + code);
  }
  const text = buildAllGuides().map(formatGuideMarkdown).join('\n');
  for (const pattern of [/\bnpm\s+run\b/, /\bcurl\b/, /\bwrangler\b/, /\bgit\s+push\b/, /\bsudo\b/]) {
    assert.doesNotMatch(text, pattern);
  }
  assert.match(text, /Never send a password, API token, private key/);
});

test('the guide refuses an unknown service and a drifted catalogue entry', () => {
  assert.throws(() => buildServiceGuide({ serviceId: 'not-a-service' }),
    error => error.code === 'unknown_service');
  const guide = buildServiceGuide({ serviceId: 'domain' });
  assert.throws(() => validateGuide({ ...guide, label: 'A different label' }),
    error => error.code === 'guide_catalogue_drift');
});

test('a guide without a reviewed cost policy refuses to publish', () => {
  const guide = buildServiceGuide({ serviceId: 'domain' });
  assert.throws(() => validateGuide({
    ...guide,
    providerCosts: { ...guide.providerCosts, known: false }
  }), error => error.code === 'guide_costs_unknown');
});

test('a destructive uninstall without an export step is refused', () => {
  const guide = buildServiceGuide({ serviceId: 'forms' });
  assert.throws(() => validateGuide({
    ...guide,
    uninstall: {
      ...guide.uninstall,
      steps: guide.uninstall.steps.filter(step => step.safety !== 'owner_export_first')
    }
  }), error => error.code === 'uninstall_export_missing');
});

test('the rendered guide carries the uninstall data gate and ownership copy', () => {
  const markdown = formatGuideMarkdown(buildServiceGuide({ serviceId: 'forms' }));
  assert.match(markdown, /deletes stored customer data unless you export it/i);
  assert.match(markdown, /## Uninstall/);
  assert.match(markdown, /Dedicated customer D1 and form Worker/);
  assert.match(markdown, /The owner keeps the accounts, the repository and the data/);

  const index = formatGuideIndex(buildAllGuides());
  assert.match(index, /\| Contact forms \(`forms`\) \|/);
  assert.match(index, /Custom domain attachment \(`domain`\) \| not_available \| no \| no \|/);
});
