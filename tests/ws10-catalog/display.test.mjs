import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFixtureRegistry,
  describeBoard,
  describeService,
  formatServiceCard
} from '../../onboarding/ws10-catalog/index.mjs';
import { GRANTS, checksFor, makeSite } from './support.mjs';

const registry = createFixtureRegistry();
const site = makeSite();

const refusal = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code);
  return true;
});

test('a card shows dependencies, permissions, cost, owner steps and honest availability', () => {
  const view = describeService({
    registry,
    serviceId: 'fixture.visitor-insights',
    site,
    ...checksFor()
  });
  assert.equal(view.kindOfEntry, 'extension');
  assert.equal(view.service, 'analytics');
  assert.deepEqual(view.dependencies.map(item => item.id), ['zip_launch']);
  assert.equal(view.dependencies[0].label, 'ZIP launch');
  assert.equal(view.permissions.checked, true);
  assert.deepEqual(view.permissions.missingScopes, []);
  assert.ok(view.permissions.requiredScopes.includes('account-settings.write'));
  assert.equal(view.cost.review, 'not_required');
  assert.equal(view.cost.billing, 'included');
  assert.equal(view.cost.acknowledgementRequired, false);
  assert.equal(view.ownerActions.find(action => action.id === 'analytics-privacy-acknowledgement')
    .acknowledged, true);
  assert.equal(view.lifecycle.path, 'fixture_demo');
  assert.deepEqual(view.lifecycle.steps, ['review', 'approve', 'apply', 'verify']);
  assert.equal(view.truth.availability, 'not_available');
  assert.equal(view.truth.liveVerified, false);
  assert.equal(view.compatibility.state, 'fixture_only');
});

test('a reviewed-cost service names the acknowledgement and the owner plan limits', () => {
  const view = describeService({
    registry,
    serviceId: 'forms',
    site,
    ...checksFor(),
    grants: {
      github: { scopes: ['contents:write', 'repository_creation:write'] },
      cloudflare: {
        scopes: ['account-settings.write', 'page.read', 'page.write', 'd1.write', 'workers-scripts.admin']
      }
    },
    costReviewed: false
  });
  assert.equal(view.cost.review, 'reviewed');
  assert.equal(view.cost.acknowledgementRequired, true);
  assert.equal(view.cost.acknowledged, false);
  assert.deepEqual(view.cost.products, ['d1', 'workers']);
  assert.ok(view.cost.providerLimits.some(limit => limit.id === 'd1-free'));
  assert.ok(view.cost.providerLimits.some(limit => limit.id === 'workers-free'));
  assert.ok(view.cost.note.includes('owner must acknowledge'));
  assert.equal(view.compatibility.state, 'needs_cost_review');
  assert.equal(view.lifecycle.path, 'activation_shell');
});

test('unchecked permissions are labelled, never assumed granted', () => {
  const view = describeService({
    registry, serviceId: 'analytics', site, readyServices: ['zip_launch']
  });
  assert.equal(view.permissions.checked, false);
  assert.ok(view.permissions.requiredScopes.includes('account-settings.write'));
  assert.equal(view.permissions.missingScopes.length, 0);
  assert.equal(view.compatibility.state, 'needs_manual_step');
});

test('with no site the card says so instead of guessing compatibility', () => {
  const view = describeService({ registry, serviceId: 'domain' });
  assert.equal(view.compatibility.state, 'needs_site');
  assert.equal(view.compatibility.canAttempt, false);
  assert.equal(view.lifecycle.path, 'activation_shell');
});

test('the foundation and external surfaces keep their existing paths', () => {
  const launch = describeService({ registry, serviceId: 'zip_launch', site, ...checksFor() });
  assert.equal(launch.lifecycle.path, 'existing_launch_flow');
  assert.equal(launch.dependencies.length, 0);
  const assistant = describeService({ registry, serviceId: 'assistant', site, ...checksFor() });
  assert.equal(assistant.lifecycle.path, 'existing_external_setup');
  assert.equal(assistant.compatibility.state, 'external_setup');
  assert.equal(assistant.lifecycle.availability, 'not_available');
});

test('the plain-text card is deterministic, readable and contains no markup or price', () => {
  const view = describeService({
    registry,
    serviceId: 'fixture.visitor-insights',
    site,
    ...checksFor()
  });
  const card = formatServiceCard(view);
  assert.equal(card, formatServiceCard(view));
  assert.match(card, /Visitor insights \(SDK fixture\) \[fixture\.visitor-insights\]/);
  assert.match(card, /Depends on: zip_launch \(ZIP launch\)/);
  assert.match(card, /Permissions: .*— covered/);
  assert.match(card, /Cost: not_required, billing included, owner customer/);
  assert.match(card, /Lifecycle: fixture_demo → review → approve → apply → verify/);
  assert.match(card, /Availability: not_available/);
  assert.doesNotMatch(card, /<[a-z][^>]*>/i);
  assert.doesNotMatch(card, /\$\d/);
  refusal(() => formatServiceCard({ v: 1 }), 'invalid_display_view');
});

test('a board describes every registered entry in one pass', () => {
  const board = describeBoard({ registry, site, ...checksFor() });
  assert.equal(board.length, registry.entries.length);
  assert.equal(new Set(board.map(view => view.id)).size, registry.entries.length);
  for (const view of board) {
    assert.equal(typeof view.compatibility.state, 'string');
    assert.doesNotMatch(formatServiceCard(view), /<[a-z][^>]*>/i);
  }
  // The real grant covers the launch base but not every optional service.
  const withFullGrant = describeBoard({
    registry, site, ...checksFor(), grants: GRANTS
  });
  assert.ok(withFullGrant.some(view => view.compatibility.state === 'needs_permission'));
});
