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
      key: 'hostname', kind: 'hostname', resourceKey: 'email_rule',
      label: 'The website address receiving email',
      description: 'The hostname you already attached to your site.',
      pattern: PARAM_PATTERNS.HOSTNAME
    }),
    Object.freeze({
      key: 'destination', kind: 'email', resourceKey: 'email_rule',
      label: 'Your existing inbox',
      description: 'Messages to contact@your address are forwarded here.',
      pattern: PARAM_PATTERNS.EMAIL
    })
  ]),
  assistant: Object.freeze([])
});

export function serviceInputSpec(serviceId) {
  const spec = SERVICE_INPUTS[serviceId];
  if (!spec) {
    return { error: 'The Add form for ' + String(serviceId) + ' is not supported here' };
  }
  return { inputs: spec };
}

// Validate one submitted Add form. Only the closed input keys and the manual
// step acknowledgement keys are read; every other submitted field is ignored,
// so a crafted post cannot smuggle an unreviewed value or a re-entered
// account fact into the manifest.
export function validateOwnerInputs({ serviceId, submitted = {} }) {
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
    if (Object.hasOwn(target, input.key)) {
      return { error: input.label + ' was already answered' };
    }
    params[input.resourceKey] = { ...target, [input.key]: trimmed };
  }
  const acknowledged = [];
  for (const step of manualRequirements(serviceId)) {
    if (submitted['ack_' + step.id] === 'yes') acknowledged.push(step.id);
  }
  return { params, acknowledged: acknowledged.sort() };
}
