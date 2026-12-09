// WS6 — the owner-decided inputs each Add form may collect.
//
// A WS2 manifest needs typed values for a service's resources. Most of them
// are facts the product already knows from the signed-in session and the
// discovered site (which account, which project, which pages.dev hostname,
// which reviewed files); those are derived server-side and never re-asked.
// This module is the closed list of the values that are genuinely the
// owner's decision — a domain they own, a destination inbox, and the manual
// step acknowledgements the WS2 catalogue demands. Nothing else may be
// collected, so no Add form can turn into a re-entry of known account facts
// or a pasted credential.
//
// Email forwarding is the one service that needs a hostname the owner already
// verified on the site. That is not a new fact to type: the shell receives the
// verified hostnames for the exact site and turns one into a selection (or
// uses it automatically when only one exists). Only the destination inbox is
// new information.

import { PARAM_PATTERNS } from '../../src/ws2-provisioning/index.mjs';
import { manualRequirements } from '../../src/ws2-provisioning/index.mjs';

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// kind: 'hostname' — one hostname the owner controls, validated by the same
//       WS2 pattern the manifest will accept.
// kind: 'email'    — one verified destination inbox.
export const SERVICE_INPUTS = Object.freeze({
  zip_launch: Object.freeze([]),
  forms: Object.freeze([]),
  analytics: Object.freeze([]),
  redirects: Object.freeze([]),
  previews: Object.freeze([]),
  domain: Object.freeze([
    Object.freeze({
      key: 'hostname', kind: 'hostname', resourceKey: 'pages_domain',
      label: 'The website address you own',
      description: 'For example www.yourbusiness.com. DNS and TLS stay yours to finish.',
      pattern: PARAM_PATTERNS.HOSTNAME
    })
  ]),
  email_routing: Object.freeze([
    Object.freeze({
      key: 'destination', kind: 'email', resourceKey: 'email_rule',
      label: 'Your existing inbox',
      description: 'Messages to contact@your address are forwarded here.',
      pattern: PARAM_PATTERNS.EMAIL
    })
  ]),
  assistant: Object.freeze([])
});

// Services that need a hostname already verified on the selected site. The
// value is chosen from the trusted site-domain evidence, never typed: with one
// verified address it is used automatically, with several the owner picks one.
export const SERVICE_HOSTNAME_SELECTIONS = Object.freeze({
  email_routing: Object.freeze({
    key: 'hostname',
    resourceKey: 'email_rule',
    label: 'The website address receiving email',
    description: 'Chosen from the addresses already verified on this site.'
  })
});

const owns = (object, key) => Object.hasOwn(object, key);

export function serviceInputSpec(serviceId) {
  if (typeof serviceId !== 'string' || !owns(SERVICE_INPUTS, serviceId)) {
    return { error: 'The Add form for ' + String(serviceId) + ' is not supported here' };
  }
  return { inputs: SERVICE_INPUTS[serviceId] };
}

// Validate one submitted Add form. Only the closed input keys, the hostname
// selection backed by trusted site-domain evidence, and the manual step
// acknowledgement keys are read; every other submitted field is ignored, so a
// crafted post cannot smuggle an unreviewed value or a re-entered account fact
// into the manifest.
export function validateOwnerInputs({ serviceId, submitted = {}, knownHostnames = [] } = {}) {
  const { inputs, error } = serviceInputSpec(serviceId);
  if (error) return { error };
  const params = {};
  for (const input of inputs) {
    const value = submitted[input.key];
    if (typeof value !== 'string' || !value.trim()) {
      return { error: 'Enter ' + input.label.toLowerCase() };
    }
    const trimmed = value.trim().toLowerCase();
    if (!input.pattern.test(trimmed)) {
      return { error: input.label + ' does not look valid' };
    }
    const target = params[input.resourceKey] ?? {};
    if (owns(target, input.key)) {
      return { error: input.label + ' was already answered' };
    }
    params[input.resourceKey] = { ...target, [input.key]: trimmed };
  }

  if (owns(SERVICE_HOSTNAME_SELECTIONS, serviceId)) {
    const selection = SERVICE_HOSTNAME_SELECTIONS[serviceId];
    const options = Array.isArray(knownHostnames) ? knownHostnames : [];
    if (options.length === 0) {
      return {
        error: 'Add a custom domain to this site first, then come back to email forwarding.',
        code: 'hostname_required'
      };
    }
    let chosen = options[0];
    if (options.length > 1) {
      const submittedHostname = submitted[selection.key];
      if (typeof submittedHostname !== 'string' || !submittedHostname.trim()) {
        return { error: 'Choose ' + selection.label.toLowerCase() };
      }
      chosen = submittedHostname.trim().toLowerCase();
      if (!options.includes(chosen)) {
        return { error: 'That address is not verified on this site.' };
      }
    } else if (submitted[selection.key] !== undefined &&
        String(submitted[selection.key]).trim().toLowerCase() !== chosen) {
      return { error: 'That address is not verified on this site.' };
    }
    params[selection.resourceKey] = { ...(params[selection.resourceKey] ?? {}), [selection.key]: chosen };
  }

  const acknowledged = [];
  for (const step of manualRequirements(serviceId)) {
    if (submitted['ack_' + step.id] === 'yes') acknowledged.push(step.id);
  }
  return { params, acknowledged: acknowledged.sort() };
}
