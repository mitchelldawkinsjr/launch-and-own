import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVIDENCE_CHECKED_AT,
  EVIDENCE_MAX_AGE_DAYS,
  PROVIDER_EVIDENCE,
  assertProviderEvidence,
  assertScopeSupported,
  evidenceDigest,
  renderProviderEvidence,
  verifyProviderEvidence
} from '../../assistant/chatbot/provider-evidence.mjs';
import { SCOPE_OPTIONS, SCOPE_OPTION_IDS } from '../../assistant/chatbot/scope.mjs';
import { MODEL_NEURONS, USD_PER_THOUSAND_NEURONS } from '../../assistant/chatbot/usage.mjs';

test('the provider record verifies on its own date and is digest-pinned', () => {
  const report = verifyProviderEvidence();
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.equal(report.status, 'verified');
  assert.equal(report.checkedAt, EVIDENCE_CHECKED_AT);
  assert.match(report.digest, /^[a-f0-9]{64}$/);
  assert.equal(evidenceDigest(), report.digest);
  assert.equal(assertProviderEvidence().ok, true);
});

test('stale and future-dated evidence is refused', () => {
  const stale = verifyProviderEvidence({ today: '2027-12-31' });
  assert.equal(stale.ok, false);
  assert.ok(stale.problems.some(problem => problem.code === 'evidence_stale'));

  const future = verifyProviderEvidence({ today: '2026-01-01' });
  assert.equal(future.ok, false);
  assert.ok(future.problems.some(problem => problem.code === 'checked_at_in_future'));

  assert.throws(() => assertProviderEvidence({ today: '2029-01-01' }), error => {
    assert.equal(error.code, 'provider_evidence_unverified');
    return true;
  });
  assert.ok(EVIDENCE_MAX_AGE_DAYS >= 30);
});

test('every offered scope depends only on verified products and models', () => {
  for (const id of SCOPE_OPTION_IDS) {
    assert.ok(assertScopeSupported(SCOPE_OPTIONS[id]), id);
  }
  assert.throws(() => assertScopeSupported({
    id: 'unknown', providerProducts: ['cloudflare.not_real'], models: []
  }), error => error.code === 'scope_product_unverified');
  assert.throws(() => assertScopeSupported({
    id: 'unknown', providerProducts: [], models: ['@cf/not/real']
  }), error => error.code === 'scope_model_unverified');
});

test('the record states the limits, plan and embed/security model it relies on', () => {
  const search = PROVIDER_EVIDENCE.products['cloudflare.ai_search'];
  assert.equal(search.status, 'generally_available');
  assert.equal(search.planRequirements.worksOnWorkersFree, true);
  assert.equal(search.limits.instancesPerAccountFree, 100);
  assert.equal(search.limits.pagesCrawledPerDayFree, 500);
  assert.equal(search.includedMonthly.semanticQueries, 1000);
  assert.equal(search.includedMonthly.fullTextQueries, 1000);
  assert.equal(search.overage.semanticQueryUsdPerThousand, 0.75);
  assert.equal(search.billingStartedOn, '2026-12-01');
  // The two facts the security section turns on.
  assert.equal(search.security.corsIsAccessControl, false);
  assert.equal(search.embed.publicEndpointIsUnauthenticated, true);
  assert.equal(search.security.accessRequiresCustomDomain, true);
  assert.equal(search.security.publicEndpointRateLimitDefaultPerMinute, 120);
  assert.equal(search.security.websiteSourceRequiresSameAccountDomain, true);

  const ai = PROVIDER_EVIDENCE.products['cloudflare.workers_ai'];
  assert.equal(ai.limits.freeNeuronsPerDay, 10000);
  assert.equal(ai.limits.paidUsdPerThousandNeurons, 0.011);
  assert.equal(ai.limits.textGenerationRequestsPerMinute, 300);
  assert.equal(ai.embed.browserToken, null);

  // Corrected 2026-12-09: Turnstile Free is 20 widgets, not 100.
  const turnstile = PROVIDER_EVIDENCE.products['cloudflare.turnstile'];
  assert.equal(turnstile.limits.widgetsPerAccountFree, 20);
  assert.equal(turnstile.limits.hostnamesPerWidgetFree, 10);
  assert.equal(turnstile.embed.secretInBrowser, false);
  assert.ok(turnstile.sources.some(source => /turnstile\/plans/.test(source.url)));

  const d1 = PROVIDER_EVIDENCE.products['cloudflare.d1'];
  assert.equal(d1.limits.databasesFree, 10);
  assert.equal(d1.limits.rowsWrittenFreePerDay, 100000);
  assert.equal(d1.limits.rowsReadFreePerDay, 5000000);
  assert.ok(d1.sources.some(source => /d1\/platform\/pricing/.test(source.url)));

  // The plan summary and the limit table cannot disagree.
  assert.equal(search.planRequirements.freeInstanceCeiling, search.limits.instancesPerAccountFree);
});

test('every source is https and carries the checked date', () => {
  for (const [id, product] of Object.entries(PROVIDER_EVIDENCE.products)) {
    assert.ok(product.sources.length > 0, id);
    for (const source of product.sources) {
      assert.match(source.url, /^https:\/\//, id);
      assert.equal(source.checkedAt, EVIDENCE_CHECKED_AT);
      assert.ok(source.title.length > 0);
    }
  }
});

test('the Worker Neuron table cannot drift from the recorded dollar rates', () => {
  for (const [id, rates] of Object.entries(MODEL_NEURONS)) {
    const model = PROVIDER_EVIDENCE.models[id];
    assert.ok(model, id);
    const derivedInput = rates.inputPerMillion / 1000 * USD_PER_THOUSAND_NEURONS;
    const derivedOutput = rates.outputPerMillion / 1000 * USD_PER_THOUSAND_NEURONS;
    assert.ok(Math.abs(derivedInput - model.inputPerMillionUsd) < 0.001,
      id + ' input ' + derivedInput + ' vs ' + model.inputPerMillionUsd);
    assert.ok(Math.abs(derivedOutput - model.outputPerMillionUsd) < 0.001,
      id + ' output ' + derivedOutput + ' vs ' + model.outputPerMillionUsd);
  }
});

test('the rendered dossier names the sources and the unclaimed behaviour', () => {
  const text = renderProviderEvidence();
  assert.match(text, /Cloudflare AI Search/);
  assert.match(text, /developers\.cloudflare\.com\/ai-search\/platform\/limits-pricing/);
  assert.match(text, /CORS is not access control/);
  assert.match(text, /Not claimed/);
  assert.ok(PROVIDER_EVIDENCE.unsupportedClaims.length >= 5);
});
