// WS13 — friction parity method and vocabulary.
//
// This module is the measurement definition, not a promise. It records how a
// journey is counted, which owner actions are justified, what "unavoidable
// provider step" means, and what the five-minute target does and does not
// cover. The ZIP baseline it compares against is the WS1 inventory in
// `src/ws1-baseline/inventory.mjs`; WS13 never invents a second baseline.
//
// Nothing here calls a provider, reads a credential or owns a route.

export const FRICTION_METHOD_VERSION = 1;

// The milestone target: under five minutes for supported uncomplicated
// activation. It is measured from an owner trace, never asserted from a
// rehearsal. `report.mjs` keeps the distinction visible.
export const FRICTION_TARGET_MS = 5 * 60 * 1000;

// One recorded journey event. `click`, `provider_approval` and `manual_input`
// are owner actions; `system` is background work with no owner effort;
// `provider_step` is a required owner action that happens in a provider's own
// surface and is recorded separately from platform friction.
//
// `verified_live` is the explicit end marker of an owner live trace. It is not
// an owner action and never counts as effort: it only proves the journey was
// traced all the way to the verified live state, so a trace that stops at
// "Start the run" cannot be measured as if it had finished.
export const EVENT_KINDS = Object.freeze([
  'click',
  'provider_approval',
  'manual_input',
  'system',
  'provider_step',
  'verified_live'
]);

export const VERIFIED_LIVE_KIND = 'verified_live';

// Why an owner has to type or choose something.
//
// consent       — an acknowledgement of limits, cost, privacy or a manual step
//                 the owner knowingly keeps. Justified by the WS2/WS3 review.
// configuration — a genuinely new decision only the owner can make (a domain
//                 they own, a destination inbox, a site name, a ZIP file).
// secret        — a pasted credential. The target is zero.
// identifier    — a copied provider id (account, installation, team domain,
//                 AUD, project). The target is zero.
// reentry       — a fact the product already knows from the session or the
//                 discovered site, asked again. The target is zero.
export const MANUAL_INPUT_CLASSES = Object.freeze([
  'consent',
  'configuration',
  'secret',
  'identifier',
  'reentry'
]);

export const JUSTIFIED_MANUAL_CLASSES = Object.freeze(['consent', 'configuration']);

// A provider step's category. All three are owner actions outside the
// product's screens; they are listed separately so they can never be hidden
// inside a platform click count.
export const PROVIDER_STEP_CATEGORIES = Object.freeze([
  'consent',
  'installation',
  'dashboard'
]);

// Where a measurement came from. Only the two trace sources can support a
// five-minute owner-time claim; a rehearsal is real platform timing with no
// owner think time and no provider page time.
export const MEASUREMENT_SOURCES = Object.freeze([
  'rehearsal',
  'owner_live',
  'independent_customer'
]);

export const TRACE_SOURCES = Object.freeze(['owner_live', 'independent_customer']);

// The WS2 manual requirements that are completed in a provider dashboard.
// The acknowledgement checkbox is a justified consent on the platform; the
// dashboard action itself is the unavoidable provider step recorded here.
export const MANUAL_PROVIDER_STEPS = Object.freeze({
  'dns-tls-completion': Object.freeze({
    provider: 'cloudflare',
    category: 'dashboard',
    ownerPerforms: true,
    reason: 'DNS and TLS for the owner zone or registrar stay with the owner.'
  }),
  'cloudflare-email-routing-enablement': Object.freeze({
    provider: 'cloudflare',
    category: 'dashboard',
    ownerPerforms: true,
    reason: 'Enabling Email Routing, MX and destination verification stays in the Cloudflare dashboard.'
  }),
  'cloudflare-access-review': Object.freeze({
    provider: 'cloudflare',
    category: 'dashboard',
    ownerPerforms: true,
    reason: 'Cloudflare Access protection is configured in the owner account; it is an activation dependency.'
  }),
  'assistant-access-application': Object.freeze({
    provider: 'cloudflare',
    category: 'dashboard',
    ownerPerforms: true,
    reason: 'The owner creates and removes the Access application.'
  }),
  'assistant-github-app': Object.freeze({
    provider: 'github',
    category: 'installation',
    ownerPerforms: true,
    reason: 'The owner creates and installs the private GitHub App.'
  })
});

// Facts the product already knows from the signed-in session or the
// discovered site. A service Add form must never ask for one of these again.
export const DERIVED_SITE_FACTS = Object.freeze([
  'site.id',
  'site.name',
  'site.slug',
  'account.id',
  'account.name',
  'repository.id',
  'repository.name',
  'repository.owner',
  'project.id',
  'project.name',
  'branch',
  'preview.url'
]);

export const CRITERIA = Object.freeze([
  Object.freeze({
    id: 'manual_actions_justified',
    label: 'No extra non-provider manual actions',
    requirement:
      'Required manual inputs are only justified consent or configuration, and never more ' +
      'than the already-connected ZIP launch baseline.'
  }),
  Object.freeze({
    id: 'no_manual_secrets_or_ids',
    label: 'Zero shell commands, manual secrets or copied IDs',
    requirement:
      'No required step asks for a credential or a copied provider identifier, and no rendered ' +
      'screen shows command, credential or re-entry shapes.'
  }),
  Object.freeze({
    id: 'no_duplicate_data_entry',
    label: 'No duplicate data entry',
    requirement:
      'No fact is entered twice and no Add form asks again for a fact the session or site ' +
      'discovery already knows.'
  }),
  Object.freeze({
    id: 'effort_within_zip_baseline',
    label: 'Owner effort within the existing ZIP launch',
    requirement:
      'Owner effort stays at or below the already-connected WS1 ZIP launch. Extra effort ' +
      'must be justified consent/configuration; an extra click is reported as a failure.'
  }),
  Object.freeze({
    id: 'provider_steps_recorded',
    label: 'Unavoidable provider steps recorded separately',
    requirement:
      'Every provider consent or dashboard step is listed with its provider, category and ' +
      'reason, and none is marked avoidable.'
  }),
  Object.freeze({
    id: 'five_minute_target',
    label: 'Under five minutes for supported uncomplicated activation',
    requirement:
      'Measured from an owner live trace that ends at an explicit verified-live marker, not ' +
      'promised from a rehearsal. Provider page time is subtracted and reported separately.'
  })
]);

export const METHOD = Object.freeze({
  subject: 'one already-connected owner, one already-launched site, one optional service',
  click:
    'One primary link or button activation. Details/summary toggles, checkbox toggles and ' +
    'same-page anchors are not clicks.',
  providerApproval:
    'One distinct provider consent or install screen. Counted as owner effort and also listed ' +
    'as a provider step.',
  manualInput:
    'One typed value, file choice, selection or acknowledgement. Grouped fields on one screen ' +
    'count once.',
  providerStep:
    'An owner action in a provider surface (consent, installation, dashboard). Recorded ' +
    'separately from platform friction; never counted as a platform click.',
  effort:
    'required clicks + required provider approvals + required manual inputs. Matches the WS1 ' +
    'method so the numbers are comparable.',
  timing:
    'Elapsed monotonic time from the first recorded owner action to an explicit verified-live ' +
    'end marker. A live trace without that marker is refused, so time spent in the run and in ' +
    'verification cannot be omitted. Provider page time is subtracted and reported separately. ' +
    'A rehearsal measures platform time only; owner think time requires an owner live trace.',
  target:
    'Under five minutes (300000 ms) of owner-active time for supported uncomplicated ' +
    'activation, measured, not promised.',
  excluded:
    'Provider page rendering, Pages build time, retry count and queue wait are not platform ' +
    'friction. They are listed separately and never folded into a pass.'
});
