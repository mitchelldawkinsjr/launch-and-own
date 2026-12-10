// WS13 friction parity — rehearsal harness.
//
// This is the wiring, not the measurement library. It drives the real
// activation shell over the real WS4/WS5 engine and mock providers, and the
// real onboarding Worker ZIP trace, then hands the recorded events to
// `onboarding/ws13-friction/`.
//
// No network, no credential, no secret material.

import { performance } from 'node:perf_hooks';

import {
  createShellHarness,
  defaultProviderSession,
  seedLiveFoundation,
  seedLiveService,
  snapshotFor
} from '../ws6-browser/scenario.mjs';
import { runZipOwnerTrace } from '../fixtures/ws1-baseline/zip-trace.mjs';
import { SCOPE_BASELINE, deriveJourneyCounts } from '../../src/ws1-baseline/inventory.mjs';
import {
  SERVICE_IDS,
  getService,
  manualRequirements
} from '../../src/ws2-provisioning/index.mjs';
import {
  SERVICE_HOSTNAME_SELECTIONS,
  auditScreen,
  missingConsentFor,
  serviceInputSpec
} from '../../onboarding/activation-shell/index.mjs';
import {
  DERIVED_SITE_FACTS,
  MANUAL_PROVIDER_STEPS,
  alreadyConnectedSteps,
  assertBaselineConsistency,
  compareParity,
  createFrictionRecorder,
  isFrictionError,
  refuse,
  summarizeFriction,
  zipBaseline
} from '../../onboarding/ws13-friction/index.mjs';

// Services the activation shell supports end to end. `zip_launch` is the
// existing launch flow and `assistant` runs in its own wizard; neither is
// measured as an activation-shell journey.
export const SUPPORTED_SERVICES = Object.freeze([
  'forms',
  'domain',
  'redirects',
  'email_routing',
  'analytics',
  'previews'
]);

export const EXTERNAL_SURFACES = Object.freeze(['zip_launch', 'assistant']);

const SAMPLE_VALUES = Object.freeze({
  hostname: 'www.willow-studio.com',
  email: 'owner@willow-studio.example',
  selection: 'www.willow-studio.com',
  text: 'sample value',
  secret: 'not-a-real-secret',
  identifier: 'sample-id'
});

// Form plumbing the shell always adds. These are not owner controls.
const FORM_PLUMBING = new Set(['csrf', 'site', 'service']);

// A rendered control that asks for one of these is not configuration, even if
// its declared spec forgot to say so. The counters must not default to zero.
const SECRET_HINTS = /(secret|token|passphrase|password|credential|api[\s_-]?key|private[\s_-]?key)/i;
const IDENTIFIER_HINTS =
  /(account[\s_-]?id|installation[\s_-]?id|repository[\s_-]?id|project[\s_-]?id|\baud\b|team[\s_-]?domain|zone[\s_-]?id)/i;

// A rendered control can name a known fact in its own way even when the
// declared spec used a generic resource key. These aliases map the common
// names back to the exact DERIVED_SITE_FACTS entry, so a re-entry is detected
// instead of being recorded as fresh configuration.
const KNOWN_FACT_ALIASES = new Map([
  ['site', 'site.id'],
  ['site_id', 'site.id'],
  ['site_name', 'site.name'],
  ['website_name', 'site.name'],
  ['site_slug', 'site.slug'],
  ['account', 'account.id'],
  ['account_id', 'account.id'],
  ['account_name', 'account.name'],
  ['repository', 'repository.name'],
  ['repository_id', 'repository.id'],
  ['repository_name', 'repository.name'],
  ['repository_owner', 'repository.owner'],
  ['project', 'project.name'],
  ['project_id', 'project.id'],
  ['project_name', 'project.name'],
  ['branch', 'branch'],
  ['preview_url', 'preview.url']
]);

function normalizeControlName(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function knownFactFor({ name, key, label }) {
  for (const candidate of [name, key, label].filter(Boolean).map(normalizeControlName)) {
    if (KNOWN_FACT_ALIASES.has(candidate)) return KNOWN_FACT_ALIASES.get(candidate);
  }
  return null;
}

const VERIFIED_HOSTNAME = 'www.willow-studio.com';

/**
 * The account state after an existing ZIP launch: the ordinary sign-in grant
 * from the WS1 baseline, with no incremental forms/assistant scopes. This is
 * the "equivalent already-connected account" the milestone names.
 */
export function postLaunchProviderSession() {
  const session = defaultProviderSession();
  session.scopes.cloudflare = [...SCOPE_BASELINE.cloudflare.base];
  return session;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Read every control the owner actually receives in one Add form. The
 * measurement uses the rendered fields, not the module that was supposed to
 * render them, so a missing, undeclared or re-asking control is visible.
 *
 * Inputs, selects and textareas are all read. Checkboxes named `ack_*` are
 * collected as acknowledgements. Only the shell's form plumbing and a declared
 * derived hidden value are skipped, and `readAddForm` refuses anything else.
 */
export function parseAddForm(html, serviceId) {
  const card = new RegExp('<article class="was-card" id="' + escapeRegExp(serviceId) +
    '">[\\s\\S]*?</article>').exec(html)?.[0];
  if (!card) throw new Error('No board card for ' + serviceId);
  const form = /<form action="[^"]*\/services\/add"[\s\S]*?<\/form>/.exec(card)?.[0];
  if (!form) throw new Error('No Add form for ' + serviceId);

  const hidden = [];
  const visibleInputs = [];
  for (const match of form.matchAll(/<input\b[^>]*>/g)) {
    const tag = match[0];
    const name = /\bname="([^"]+)"/.exec(tag)?.[1];
    if (!name) continue;
    const type = (/\btype="([^"]+)"/.exec(tag)?.[1] ?? 'text').toLowerCase();
    if (FORM_PLUMBING.has(name)) continue;
    if (type === 'hidden') {
      hidden.push({ name, value: /\bvalue="([^"]*)"/.exec(tag)?.[1] ?? '' });
    } else if (name.startsWith('ack_')) {
      // acknowledgements are collected separately
    } else {
      visibleInputs.push({ name, type, element: 'input' });
    }
  }
  for (const match of form.matchAll(/<textarea\b[^>]*>/g)) {
    const name = /\bname="([^"]+)"/.exec(match[0])?.[1];
    if (!name || FORM_PLUMBING.has(name)) continue;
    visibleInputs.push({ name, type: 'textarea', element: 'textarea' });
  }
  const selects = [...form.matchAll(/<select\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)]
    .map(match => ({
      name: match[1],
      options: [...match[2].matchAll(/<option\b[^>]*\bvalue="([^"]*)"/g)].map(option => option[1])
    }));
  const acknowledgements = [...new Set(
    [...form.matchAll(/\bname="(ack_[^"]+)"/g)].map(match => match[1])
  )];
  const label = /<h3>([^<]+)<\/h3>/.exec(card)?.[1] ?? serviceId;
  return { card, form, label, hidden, visibleInputs, selects, acknowledgements };
}

/**
 * Classify one declared Add-form control. A known site/account fact is
 * re-entry, a secret or copied identifier keeps its own class, and everything
 * else is a genuine configuration decision. The fact name is the declared
 * `resourceKey.key`, so it can match `DERIVED_SITE_FACTS` exactly.
 */
export function classifyAddFormField({ name, key, label, resourceKey, kind } = {}) {
  const aliased = knownFactFor({ name, key, label });
  const declaredFact = resourceKey && key ? resourceKey + '.' + key : null;
  const fact = aliased ?? declaredFact;
  const text = [name, key, label].filter(Boolean).join(' ');
  if (kind === 'secret' || SECRET_HINTS.test(text)) return { inputClass: 'secret', fact };
  if (kind === 'identifier' || IDENTIFIER_HINTS.test(text)) {
    return { inputClass: 'identifier', fact };
  }
  if (fact && DERIVED_SITE_FACTS.includes(fact)) return { inputClass: 'reentry', fact };
  return { inputClass: 'configuration', fact };
}

/**
 * Validate the rendered form against the closed owner-input spec and the
 * required acknowledgements. Every rendered control must be declared; nothing
 * is ticked or classified on the owner's behalf.
 */
export function readAddForm(addForm, serviceId) {
  const spec = serviceInputSpec(serviceId);
  if (spec.error) throw new Error(spec.error);
  const byKey = new Map(spec.inputs.map(input => [input.key, input]));
  const fields = [];

  for (const input of addForm.visibleInputs) {
    const declared = byKey.get(input.name);
    if (!declared) {
      throw new Error('The Add form asks for an undeclared ' + input.element +
        ' control: ' + input.name);
    }
    const classified = classifyAddFormField({ name: input.name, ...declared });
    if (!classified.fact && classified.inputClass === 'configuration') {
      throw new Error('The Add form input ' + input.name + ' has no fact label');
    }
    fields.push({
      name: input.name,
      kind: declared.kind,
      fact: classified.fact,
      inputClass: classified.inputClass,
      label: declared.label,
      element: input.element
    });
  }

  for (const select of addForm.selects) {
    const declared = SERVICE_HOSTNAME_SELECTIONS[serviceId];
    if (!declared || declared.key !== select.name) {
      throw new Error('The Add form asks for an undeclared selection: ' + select.name);
    }
    const classified = classifyAddFormField({ name: select.name, ...declared });
    fields.push({
      name: select.name,
      kind: 'selection',
      fact: classified.fact,
      inputClass: classified.inputClass,
      label: declared.label,
      element: 'select',
      options: select.options
    });
  }

  // A hidden control is allowed only when it is a declared derived value (the
  // verified hostname selection). It is not an owner input and is not counted.
  const allowedHidden = new Set();
  if (SERVICE_HOSTNAME_SELECTIONS[serviceId]) {
    allowedHidden.add(SERVICE_HOSTNAME_SELECTIONS[serviceId].key);
  }
  for (const hidden of addForm.hidden) {
    if (!allowedHidden.has(hidden.name)) {
      throw new Error('The Add form carries an undeclared hidden control: ' + hidden.name);
    }
  }

  const requiredAcks = new Map(
    manualRequirements(serviceId).map(requirement => ['ack_' + requirement.id, requirement])
  );
  for (const name of addForm.acknowledgements) {
    if (!requiredAcks.has(name)) {
      throw new Error('The Add form asks for an undeclared acknowledgement: ' + name);
    }
  }
  for (const name of requiredAcks.keys()) {
    if (!addForm.acknowledgements.includes(name)) {
      throw new Error('The Add form does not collect the required acknowledgement: ' + name);
    }
  }

  return {
    fields,
    acknowledgements: addForm.acknowledgements.map(name => ({
      name,
      requirement: requiredAcks.get(name)
    })),
    hidden: addForm.hidden
  };
}

function submittedValues(addForm, fields, acknowledgements) {
  const values = {};
  for (const field of fields) {
    if (field.kind === 'selection') {
      const select = addForm.selects.find(entry => entry.name === field.name);
      values[field.name] = select.options[0];
    } else {
      values[field.name] = SAMPLE_VALUES[field.kind] ?? SAMPLE_VALUES.text;
    }
  }
  for (const hidden of addForm.hidden) {
    // A single verified hostname is carried as a hidden selection: it is
    // derived evidence, not a manual input, and is never re-asked.
    values[hidden.name] = hidden.value;
  }
  for (const ack of acknowledgements) values[ack.name] = 'yes';
  return values;
}

function expectedProviderStepsFor(serviceId, missing) {
  const steps = manualRequirements(serviceId)
    .map(requirement => requirement.id)
    .filter(id => Object.hasOwn(MANUAL_PROVIDER_STEPS, id))
    .sort();
  return {
    steps,
    approvals: [...new Set(missing.map(entry => entry.provider))].sort()
  };
}

// A refusal screen is a measured outcome, not a harness crash: the engine said
// it cannot complete this service. Record it as blocked with its stable code so
// the report shows the product defect instead of dropping the service.
function guardScreen(screen, serviceId, stage) {
  if (screen?.failed) {
    refuse('activation_refused', serviceId + ' was refused at ' + stage + ': ' + screen.message, {
      service: serviceId, stage
    });
  }
  if (screen?.title === 'That step could not continue') {
    const reference = /<code>([^<]+)<\/code>/.exec(screen.body ?? '')?.[1] ?? 'unknown';
    const message = /<p role="alert">([^<]+)<\/p>/.exec(screen.body ?? '')?.[1] ?? screen.title;
    refuse('activation_blocked', serviceId + ' is blocked at ' + stage + ': ' + message, {
      service: serviceId, stage, reference, message
    });
  }
  return screen;
}

/**
 * Drive one service activation for an already-launched site and an
 * already-connected account, recording every owner action the owner sees.
 *
 * @param {object} input
 * @param {string} input.serviceId
 * @param {object} [input.providerSession]
 * @param {boolean} [input.seedFoundation]
 * @returns {Promise<object>}
 */
export async function measureServiceActivation({
  serviceId,
  providerSession = postLaunchProviderSession(),
  seedFoundation = true
} = {}) {
  if (!SERVICE_IDS.includes(serviceId)) throw new Error('Unknown service: ' + serviceId);
  if (EXTERNAL_SURFACES.includes(serviceId)) {
    throw new Error(serviceId + ' is not an activation-shell journey');
  }
  if (!SUPPORTED_SERVICES.includes(serviceId)) {
    throw new Error('WS13 does not measure ' + serviceId + ' yet');
  }

  const h = createShellHarness({
    providerSession,
    siteDomains: serviceId === 'email_routing' ? () => [VERIFIED_HOSTNAME] : null
  });
  if (seedFoundation) await seedLiveFoundation(h);
  if (serviceId === 'email_routing') {
    await seedLiveService(h, 'domain', {
      jobId: 'ws13-seed-domain',
      params: { pages_domain: { hostname: VERIFIED_HOSTNAME } }
    });
  }

  // The measurement starts after the site already exists and the accounts are
  // already connected. Seeding the foundation is not an owner action.
  const recorder = createFrictionRecorder();
  const siteId = h.fence().site.id;
  const missing = missingConsentFor(serviceId, snapshotFor(h.fence(), h.providerSessionView())) ?? [];

  const board = await h.shell.board();
  const addForm = parseAddForm(board.body, serviceId);
  const { fields, acknowledgements } = readAddForm(addForm, serviceId);

  // The owner fills exactly the controls the rendered form shows, with the
  // classification the fact deserves: a known fact is re-entry, a secret or
  // copied id keeps its own class, everything else is configuration.
  for (const field of fields) {
    recorder.manualInput({
      id: serviceId + '.input.' + field.name,
      label: field.label,
      inputClass: field.inputClass,
      ...(field.fact ? { fact: field.fact } : {}),
      provenance: 'recorded'
    });
  }
  // The acknowledgement checkboxes are read from the rendered form, not from
  // the requirements module, so an extra box is counted or refused.
  for (const ack of acknowledgements) {
    recorder.manualInput({
      id: serviceId + '.ack.' + ack.requirement.id,
      label: ack.requirement.description,
      inputClass: 'consent',
      notes: 'acknowledgement',
      provenance: 'recorded'
    });
  }

  const addFields = {
    site: siteId,
    service: serviceId,
    ...submittedValues(addForm, fields, acknowledgements)
  };

  recorder.click({
    id: serviceId + '.add',
    label: 'Add ' + addForm.label,
    provenance: 'recorded'
  });
  let screen = guardScreen(await h.shell.add({ form: h.form(addFields) }), serviceId, 'add');

  if (/^Allow /.test(screen.title)) {
    const jobId = h.jobIdOf(screen);
    for (const entry of missing) {
      recorder.providerApproval({
        id: serviceId + '.consent.' + entry.provider,
        label: 'Allow ' + entry.provider + ' for ' + addForm.label,
        provider: entry.provider,
        reason: 'The reviewed service catalogue needs a permission this account has not granted yet.',
        durationMs: 0,
        provenance: 'recorded'
      });
      h.grant(entry.provider, entry.scopes);
    }
    recorder.click({
      id: serviceId + '.recheck',
      label: 'I allowed it — check again',
      provenance: 'recorded'
    });
    screen = guardScreen(
      await h.shell.recheck({ form: h.form({ job: jobId }) }), serviceId, 'recheck');
  }

  if (!/^Review: adding /.test(screen.title)) {
    throw new Error(serviceId + ' did not reach a review: ' + screen.title);
  }
  const jobId = h.jobIdOf(screen);
  recorder.click({
    id: serviceId + '.approve',
    label: 'Approve and start',
    provenance: 'recorded'
  });
  screen = guardScreen(await h.shell.approve({
    form: h.form({ job: jobId, review: h.reviewId(jobId) })
  }), serviceId, 'approve');

  if (!/Start the run|Resume the run/.test(screen.body)) {
    throw new Error(serviceId + ' did not offer the run after approval: ' + screen.title);
  }
  recorder.click({
    id: serviceId + '.apply',
    label: /Resume the run/.test(screen.body) ? 'Resume the run' : 'Start the run',
    provenance: 'recorded'
  });
  screen = guardScreen(
    await h.shell.apply({ form: h.form({ job: jobId }) }), serviceId, 'apply');

  // Verification is automatic for a pending deployment; if the run stops at
  // an explicit verify action, the owner click is measured instead of hidden.
  if (/Verify it is live/.test(screen.body ?? '')) {
    recorder.click({
      id: serviceId + '.verify',
      label: 'Verify it is live',
      provenance: 'recorded'
    });
    screen = guardScreen(
      await h.shell.verify({ form: h.form({ job: jobId }) }), serviceId, 'verify');
  }
  if (!/ is live$/.test(screen.title)) {
    throw new Error(serviceId + ' did not reach verified live: ' + screen.title);
  }
  recorder.system({ id: serviceId + '.verified', label: 'Provider read-back verified' });

  // Record every provider dashboard step the service keeps with the owner.
  for (const id of expectedProviderStepsFor(serviceId, missing).steps) {
    const step = MANUAL_PROVIDER_STEPS[id];
    recorder.providerStep({
      id,
      label: id.replace(/-/g, ' '),
      provider: step.provider,
      category: step.category,
      ownerPerforms: step.ownerPerforms,
      reason: step.reason,
      durationMs: 0,
      provenance: 'source-derived'
    });
  }

  const screens = h.allScreens();
  const violations = [];
  for (const entry of screens) {
    const result = auditScreen(entry.body);
    for (const violation of result.violations) {
      violations.push({ screen: entry.title, ...violation });
    }
  }

  const summary = summarizeFriction(recorder.events(), {
    service: serviceId,
    label: addForm.label,
    source: 'rehearsal',
    knownFacts: undefined,
    expectedProviderSteps: expectedProviderStepsFor(serviceId, missing),
    screenAudit: { screens: screens.length, violations }
  });

  return Object.freeze({
    service: serviceId,
    label: addForm.label,
    harness: h,
    summary,
    events: recorder.events(),
    screens: Object.freeze(screens),
    missingConsent: Object.freeze(missing)
  });
}

/**
 * Re-run the existing ZIP launch trace and check it still matches the WS1
 * inventory's recorded counts. The platform time around the trace is real; it
 * is not owner time.
 */
export async function measureZipLaunchBaseline() {
  const started = performance.now();
  const trace = await runZipOwnerTrace();
  const platformMs = Math.round((performance.now() - started) * 1000) / 1000;
  const baseline = zipBaseline();
  const connectedTrace = Object.freeze({
    steps: alreadyConnectedSteps(trace.actions)
  });
  const connectedCounts = deriveJourneyCounts(connectedTrace);
  assertBaselineConsistency({
    recorded: { connected: baseline.counts, firstTime: baseline.firstTime.counts },
    measured: { connected: connectedCounts, firstTime: trace.counts }
  });
  return Object.freeze({
    baseline,
    measurement: Object.freeze({
      counts: trace.counts,
      connectedCounts,
      platformMs,
      provenance: trace.provenance,
      background: trace.background,
      providerCalls: trace.providerCalls,
      unobserved: trace.unobserved
    }),
    trace
  });
}

/** Measure every supported service and compare each with the ZIP baseline. */
export async function measureSupportedServices({
  services = SUPPORTED_SERVICES,
  providerSession = postLaunchProviderSession()
} = {}) {
  const results = [];
  for (const serviceId of services) {
    const session = cloneProviderSession(providerSession);
    try {
      const measured = await measureServiceActivation({ serviceId, providerSession: session });
      const parity = compareParity({ baseline: zipBaseline(), candidate: measured.summary });
      results.push(Object.freeze({
        service: serviceId,
        label: measured.label,
        summary: measured.summary,
        parity,
        screens: measured.screens,
        events: measured.events
      }));
    } catch (error) {
      if (!isFrictionError(error) || error.code !== 'activation_blocked') throw error;
      results.push(Object.freeze({
        service: serviceId,
        label: getService(serviceId).label,
        blocked: Object.freeze({
          code: error.code,
          reference: error.details?.reference ?? null,
          message: error.details?.message ?? error.message,
          stage: error.details?.stage ?? null
        })
      }));
    }
  }
  return Object.freeze(results);
}

export function cloneProviderSession(session) {
  return {
    connected: { ...session.connected },
    scopes: {
      github: [...session.scopes.github],
      cloudflare: [...session.scopes.cloudflare]
    },
    authorizationEpoch: session.authorizationEpoch,
    sessionHash: session.sessionHash
  };
}
