// WS6 — the activation shell screens.
//
// Server-rendered bodies only: every handler returns HTML for the injected
// `view()` wrapper, the same presentation contract assistant-setup.mjs uses.
// The copy is honest by construction:
//
//   - no terminal commands, no copied credentials, no pasted identifiers;
//   - account and site facts are shown from the existing signed-in session
//     and discovery, never asked again;
//   - a state is only shown when a recorded source proves it (store
//     checkpoint, preflight report, WS3 consent copy, verified observation);
//   - every refusal renders its stable code with the owner's next action.
//
// Scope ids are permission names from the reviewed WS3 consent copy, not
// credentials; they are the only machine-ish text the owner sees.

import { escape } from '../ui.mjs';

export const SHELL_CSS = `
.was-head{margin:0 0 6px}.was-sub{color:var(--muted);margin:0 0 18px;font-size:.92rem}
.was-board{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,272px),1fr));gap:12px;align-items:start}
.was-card{border:1px solid var(--line);border-radius:var(--r-lg);background:var(--card);padding:16px;display:grid;gap:8px}
.was-card h3{margin:0;font-size:1.02rem;letter-spacing:-.01em}
.was-card .was-role{margin:0;color:var(--muted);font-size:.86rem;line-height:1.45}
.was-pill{justify-self:start;font-size:.78rem}
.was-pill.is-live{background:var(--green-soft);color:var(--green)}
.was-pill.is-ready{background:var(--blue-soft);color:var(--blue-deep)}
.was-pill.is-needs_consent,.was-pill.is-needs_plan,.was-pill.is-needs_site,.was-pill.is-needs_launch{background:var(--warn-soft);color:var(--warn)}
.was-pill.is-in_flight{background:#EFF6FF;color:var(--blue-deep)}
.was-pill.is-stale{background:#F1F5F9;color:var(--muted)}
.was-missing{margin:0;padding-left:18px;color:var(--muted);font-size:.84rem}
.was-missing li{margin:2px 0}
.was-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:2px}
.was-actions form{margin:0}
.was-actions .btn-secondary{min-height:44px}
.was-addbox{border:1px solid var(--line);border-radius:var(--r);background:#FFFEFA}
.was-addbox summary{cursor:pointer;font-weight:700;color:var(--blue);padding:10px 12px;min-height:44px;display:flex;align-items:center}
.was-addbox form{padding:4px 12px 12px 12px}
.was-addbox select{min-height:44px;width:100%}
.was-ack{display:grid;gap:6px;margin:10px 0}
.was-ack label{display:flex;align-items:flex-start;gap:8px;font-weight:500;font-size:.88rem;line-height:1.45;margin:0}
.was-ack input[type=checkbox]{width:auto;margin:4px 0 0}
.was-steps{list-style:none;margin:0 0 14px;padding:0;display:grid;gap:8px}
.was-steps li{display:grid;grid-template-columns:30px 1fr;gap:10px;align-items:start;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r);background:var(--card)}
.was-mark{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;font-weight:800;font-size:.85rem;background:#F1F5F9;color:var(--muted)}
.was-steps li.is-done{border-color:#A7F3D0;background:#F0FDF4}
.was-steps li.is-done .was-mark{background:var(--green);color:#fff}
.was-steps li.is-active{border-color:var(--blue);box-shadow:0 0 0 3px var(--blue-soft)}
.was-steps li.is-active .was-mark{background:var(--blue);color:#fff}
.was-steps li.is-failed{border-color:#FCA5A5}
.was-steps li.is-unknown{border-color:#CBD5E1}
.was-step-label{font-weight:650}.was-step-note{color:var(--muted);font-size:.84rem}
.was-plan{list-style:none;margin:0 0 12px;padding:0;display:grid;gap:8px}
.was-plan li{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r);background:#fff}
.was-plan .was-step-note code{background:transparent;padding:0}
.was-consent{border:1px solid var(--line);border-radius:var(--r);padding:12px 14px;margin:10px 0;background:#fff}
.was-consent h3{margin:0 0 6px;font-size:.95rem}
.was-consent p{margin:0 0 8px;font-size:.9rem;line-height:1.5}
.was-consent p:last-child{margin:0}
.was-live-list{list-style:none;margin:0 0 14px;padding:0;display:grid;gap:8px}
.was-live-list li{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r);background:#F0FDF4}
.was-live-list .btn{min-height:44px;display:inline-flex;align-items:center}
.was-actions-line{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0 0}
.was-actions-line .btn,.was-actions-line form button{min-height:44px}
@media(max-width:420px){.was-card{padding:12px}.was-steps li{grid-template-columns:26px 1fr;padding:8px 10px}}
`;

// ---------------------------------------------------------------- copy tables

export const STATE_LABELS = Object.freeze({
  live: 'Included in your accounts · verified',
  in_flight: 'Activation in progress',
  ready: 'Available to add',
  needs_consent: 'Needs your provider permission',
  needs_plan: 'Needs a provider plan capability',
  needs_site: 'Needs your live website first',
  needs_launch: 'Created during website launch',
  stale: 'Could not check availability just now',
  external_setup: 'Available to add'
});

export const STATE_DETAILS = Object.freeze({
  live: 'Verified from the recorded launch evidence of this run. Open or manage it below.',
  in_flight: 'An activation for this service is already open. Continue it instead of starting a second one.',
  ready: 'Your accounts already allow everything this service needs. Add it when you want it.',
  needs_consent: 'Allow the permission below in your own provider account, then check again. Nothing is pasted or typed here.',
  needs_plan: 'Your provider plan does not include a capability this service uses. Change the plan in your provider account, then check again. Nothing is pasted or typed here.',
  needs_site: 'This service builds on the website for this site, which is not live yet.',
  needs_launch: 'The website itself is launched by the launch flow, not from this board.',
  stale: 'Availability could not be re-checked from your provider accounts. Try again in a moment.',
  external_setup: 'Setup runs in the existing assistant wizard; this board only reports its availability.'
});

export const RESOURCE_LABELS = Object.freeze({
  repository: 'Your private website files',
  files: 'The approved website files',
  pages_project: 'Your website hosting',
  analytics_site: 'Visitor insights for your site',
  turnstile_widget: 'Spam protection for the form',
  database: 'The form database (customer-owned)',
  schema: 'The reviewed form storage shape',
  worker: 'The form handler',
  site_connection: 'The form connection on your site',
  pages_domain: 'Your custom website address',
  redirects_file: 'The reviewed redirects file',
  email_rule: 'The contact forwarding rule',
  preview_policy: 'The preview policy check'
});

export const RESOURCE_ROLES = Object.freeze({
  provisioning: 'will be created in your own account',
  integration: 'will be connected to what you already own',
  verification: 'will be read back and verified'
});

export const STEP_STATE_COPY = Object.freeze({
  pending: 'Waiting',
  unknown: 'Checking what the provider reported',
  applied: 'Created',
  reused: 'Found already in your account',
  deleted: 'Removed',
  failed: 'Stopped at this step',
  retained: 'Kept',
  manual: 'Yours to finish',
  cascade: 'Removed with its parent',
  skipped: 'Not needed'
});

// Stable refusal codes → owner copy + the recovery this shell offers. Every
// code the engine/lifecycle can throw has an entry or falls to the honest
// default; none of them suggests a terminal command.
export const HONEST_MESSAGES = Object.freeze({
  activation_active: {
    message: 'An activation for this service is already open. Continue it instead of starting a second one.',
    action: 'continue'
  },
  activation_live: {
    message: 'This service is already live for the selected site. Open or manage it instead.',
    action: 'board'
  },
  activation_failed_pending: {
    message: 'A failed run is open for this site and service. Roll it back or resume it before starting another.',
    action: 'job'
  },
  capability_changed: {
    message: 'Your provider permissions changed since this activation started. Check again to continue with the current permissions.',
    action: 'recheck'
  },
  checkpoint_expired: {
    message: 'This activation window expired. Start it again from the service board.',
    action: 'board'
  },
  phase_mismatch: {
    message: 'This activation already moved past that step. Its current progress is shown below.',
    action: 'job'
  },
  reconcile_required: {
    message: 'One provider response was interrupted, so nothing else will be written until it is reconciled from the provider\'s own records.',
    action: 'reconcile'
  },
  reconcile_not_needed: {
    message: 'There is nothing ambiguous to reconcile right now. Continue from the current progress.',
    action: 'job'
  },
  job_not_authorized: {
    message: 'This activation has no approved decision yet. Review it again from the board.',
    action: 'board'
  },
  job_not_runnable: {
    message: 'This activation is not waiting for a write right now. Its current progress is shown below.',
    action: 'job'
  },
  job_unknown: { message: 'That activation no longer exists. Start again from the service board.', action: 'board' },
  consent_required: {
    message: 'The permission this activation needs was not granted by your provider account. Allow it, then check again.',
    action: 'recheck'
  },
  grant_not_connected: {
    message: 'The provider connection this activation needs is not connected right now. Reconnect it, then check again.',
    action: 'recheck'
  },
  session_mismatch: {
    message: 'Your sign-in changed after this approval. Review the same plan again under your current sign-in to continue.',
    action: 'reauthorize'
  },
  authorization_epoch_changed: {
    message: 'Your provider authorization changed after this approval. Review the same plan again to continue.',
    action: 'reauthorize'
  },
  authorization_binding_mismatch: {
    message: 'The session that approved this run is not the one presented now. Review the same plan again under your current sign-in.',
    action: 'reauthorize'
  },
  grant_scope_missing: {
    message: 'A permission this run needs is no longer granted by your provider account. Allow it again, then continue from the recorded progress.',
    action: 'recheck'
  },
  review_binding_mismatch: {
    message: 'The approval shown differs from the one this activation reviewed. Review the plan again.',
    action: 'reauthorize'
  },
  review_superseded: {
    message: 'This review was replaced by a newer one before you approved it. Nothing was started; open the current review to decide.',
    action: 'job'
  },
  approval_consumed: {
    message: 'This decision was already used. Its current progress is shown below.',
    action: 'job'
  },
  service_dependency_missing: {
    message: 'This service builds on a service that is not live for this site yet.',
    action: 'board'
  },
  verification_not_observed: {
    message: 'The provider did not report the resource this run created, so the service is not shown as live. Nothing is claimed without the read-back.',
    action: 'job'
  },
  verification_mismatch: {
    message: 'What the provider reports does not match what this run created. The service is not shown as live.',
    action: 'job'
  },
  verification_inconclusive: {
    message: 'The live check could not read the provider just now. Try verifying again in a moment.',
    action: 'verify'
  },
  step_not_retryable: {
    message: 'The provider refused this step in a way that repeating it cannot fix. Decide below: roll the run back or keep what was created.',
    action: 'job'
  },
  cancel_not_available: {
    message: 'This activation already wrote to your account, so it cannot simply be cancelled. Resume, reconcile or roll it back.',
    action: 'job'
  },
  export_or_acknowledgement_required: {
    message: 'This step would destroy customer data. Export it first, or explicitly acknowledge its deletion below.',
    action: 'export'
  },
  availability_stale: {
    message: 'Your provider permissions could not be re-read just now, so nothing was changed. Try again in a moment.',
    action: 'board'
  },
  fence_mismatch: {
    message: 'Your signed-in account or the selected site no longer matches this activation. Nothing was changed; start again from your services.',
    action: 'board'
  },
  review_context_expired: {
    message: 'This activation\'s reviewed details are no longer held by this server session. Start it again from your services; nothing was created.',
    action: 'board'
  },
  site_not_discovered: {
    message: 'That site is not in the accounts you are signed in with. Your recorded activations are unchanged.',
    action: 'board'
  }
});

export function honestMessageFor(code) {
  return HONEST_MESSAGES[code] ?? {
    message: 'That step could not continue right now. Nothing unexpected was written to your accounts.',
    action: 'job'
  };
}

// ---------------------------------------------------------------- fragments

function csrfField(csrf) {
  return '<input type="hidden" name="csrf" value="' + escape(csrf) + '">';
}

function jobIdField(jobId) {
  return '<input type="hidden" name="job" value="' + escape(jobId) + '">';
}

function postForm(action, label, fields) {
  return '<form action="' + escape(action) + '" method="POST">' + fields +
    '<button type="submit">' + escape(label) + '</button></form>';
}

function missingConsentList(missing) {
  if (!missing?.length) return '';
  const items = missing.flatMap(entry => {
    const lines = [];
    if (entry.connection) {
      lines.push('<li>Connect your <strong>' + escape(entry.provider) + '</strong> account again</li>');
    }
    if (entry.scopes?.length) {
      lines.push('<li><strong>' + escape(entry.provider) + '</strong> must still allow: ' +
        entry.scopes.map(scope => '<code>' + escape(scope) + '</code>').join(', ') + '</li>');
    }
    if (entry.features?.length) {
      lines.push('<li><strong>' + escape(entry.provider) + '</strong> must still enable: ' +
        entry.features.map(feature => '<code>' + escape(feature) + '</code>').join(', ') + '</li>');
    }
    return lines;
  }).join('');
  return '<ul class="was-missing">' + items + '</ul>';
}

function manualAckFields(manualSteps, acknowledged = []) {
  if (!manualSteps?.length) return '';
  return '<div class="was-ack">' + manualSteps.map(step =>
    '<label><input type="checkbox" name="ack_' + escape(step.id) + '" value="yes"' +
    (acknowledged.includes(step.id) ? ' checked' : '') + '><span>' +
    escape(step.description) + '</span></label>').join('') + '</div>';
}

function consentBlock(heading, body) {
  return '<section class="was-consent"><h3>' + escape(heading) + '</h3><p>' +
    escape(body) + '</p></section>';
}

function minutesLeft(expiresAt, now) {
  const seconds = expiresAt - now;
  if (seconds <= 0) return 'less than a minute';
  return Math.max(1, Math.ceil(seconds / 60)) + ' minute' + (seconds > 90 ? 's' : '');
}

// ------------------------------------------------------------------- screens

/**
 * The service board. `cards` are the availability projection's output; every
 * action is rendered from the card's own state, never re-decided here.
 */
export function servicesBody({ site, cards, csrf, paths, principalLabel, snapshotStale = false }) {
  const siteName = site.slug ?? discoveredLabel(site);
  const head = '<h2 class="was-head">Your website services</h2>' +
    '<p class="was-sub">Site: <strong>' + escape(siteName) + '</strong> · accounts discovered from your sign-in (' +
    escape(principalLabel) + '). Nothing below asks you to type account details again.</p>' +
    (snapshotStale
      ? '<p role="status">Availability could not be re-checked from your provider accounts just now. The states shown are the last recorded ones.</p>'
      : '');

  const board = cards.map(card => {
    const stopped = card.state === 'in_flight' && card.inFlight?.phase === 'failed';
    const pill = '<p class="was-pill is-' + (stopped ? 'needs_consent' : card.state) + '">' +
      escape(stopped ? 'Activation stopped — your decision' :
        (STATE_LABELS[card.state] ?? card.state)) + '</p>';
    const detail = '<p class="was-role">' + escape(card.summary) + '</p>' +
      '<p class="was-role">' + escape(stopped
        ? 'The last run stopped before finishing. Open it to resume, reconcile or roll back what it created.'
        : (STATE_DETAILS[card.state] ?? '')) + '</p>' +
      missingConsentList(card.missingConsent);
    let actions = '';
    if (card.state === 'live') {
      // A verified launch recorded by the existing onboarding flow has no WS4
      // job to open, but it does have a verified site action.
      if (card.liveJobId) {
        actions = '<div class="was-actions"><a class="btn" href="' +
          escape(paths.job(card.liveJobId)) + '">Open &amp; manage</a></div>';
      } else if (card.siteHref) {
        actions = '<div class="was-actions"><a class="btn" href="' + escape(card.siteHref) +
          '">Open your website</a></div>';
      }
    } else if (card.state === 'in_flight') {
      actions = '<div class="was-actions"><a class="btn" href="' + escape(paths.job(card.inFlight.jobId)) +
        '">' + (stopped ? 'Decide what happens next' : 'Continue activation') + '</a></div>';
    } else if (card.action.kind === 'launch') {
      actions = '<div class="was-actions"><a class="btn" href="' + escape(paths.launch) +
        '">Launch your website first</a></div>';
    } else if (card.action.kind === 'external') {
      actions = '<div class="was-actions"><a class="btn" href="' + escape(paths.assistant) +
        '">Open assistant setup</a></div>';
    } else if (card.state === 'needs_plan') {
      actions = '<div class="was-actions"><a class="btn btn-secondary" href="' +
        escape(paths.board) + '?site=' + encodeURIComponent(site.siteId) +
        '">Check again</a></div>';
    } else if (card.state === 'stale') {
      // Availability expired or could not be read. The card never posts an
      // Add whose evidence would be blind; it offers the same re-read the
      // Add would run first.
      actions = '<div class="was-actions"><a class="btn btn-secondary" href="' +
        escape(paths.board) + '?site=' + encodeURIComponent(site.siteId) +
        '">Check again</a></div>';
    } else if (card.state === 'needs_site') {
      actions = '';
    } else if (card.hostnameSelection && card.hostnameSelection.options.length === 0) {
      // Email forwarding needs a hostname already verified on this site. With
      // none there is nothing to choose and nothing safe to type, so the card
      // points at the custom-domain card instead of opening an Add form.
      actions = '<p class="was-role">Add a custom domain to this site first. ' +
        'Email forwarding then reuses that verified address.</p>' +
        '<div class="was-actions"><a class="btn btn-secondary" href="#domain">Set up your domain</a></div>';
    } else {
      const inputs = (card.inputs ?? []).map(input =>
        '<label for="was-' + escape(card.id + '-' + input.key) + '">' + escape(input.label) +
        '<br><input id="was-' + escape(card.id + '-' + input.key) + '" name="' + escape(input.key) +
        '" required autocomplete="off" inputmode="' + (input.kind === 'email' ? 'email' : 'url') +
        '"></label><p class="was-role">' + escape(input.description) + '</p>').join('');
      const selection = card.hostnameSelection;
      let selectionFields = '';
      if (selection) {
        const options = selection.options;
        if (options.length === 1) {
          selectionFields = '<p class="was-role">Using the address already verified on this site: ' +
            '<code>' + escape(options[0]) + '</code></p>' +
            '<input type="hidden" name="' + escape(selection.key) + '" value="' + escape(options[0]) + '">';
        } else {
          const id = 'was-' + escape(card.id + '-' + selection.key);
          selectionFields = '<label for="' + id + '">' + escape(selection.label) +
            '<br><select id="' + id + '" name="' + escape(selection.key) + '" required>' +
            options.map(option => '<option value="' + escape(option) + '">' + escape(option) +
              '</option>').join('') + '</select></label>' +
            '<p class="was-role">' + escape(selection.description) + '</p>';
        }
      }
      actions = '<details class="was-addbox"><summary>' + escape(card.action.label) + '</summary>' +
        '<form action="' + escape(paths.add) + '" method="POST">' + csrfField(csrf) +
        '<input type="hidden" name="site" value="' + escape(site.siteId) + '">' +
        '<input type="hidden" name="service" value="' + escape(card.id) + '">' +
        selectionFields + inputs + manualAckFields(card.manualSteps) +
        '<button type="submit">Add ' + escape(card.label) + '</button></form></details>';
    }
    return '<article class="was-card" id="' + escape(card.id) + '"><h3>' + escape(card.label) + '</h3>' +
      pill + detail + actions + '</article>';
  }).join('');

  return head + '<div class="was-board">' + board + '</div>' +
    '<p class="was-sub" style="margin-top:14px">Adding a service always shows a review you approve first. Nothing is created without your exact approval, and every created resource belongs to your own accounts.</p>';
}

function discoveredLabel(site) {
  const slug = typeof site.repositoryName === 'string' && site.repositoryName.startsWith('esp-')
    ? site.repositoryName.slice(4) : site.repositoryName;
  return slug || site.siteId;
}

/**
 * The site chooser for an owner with more than one discovered site. It shows
 * only sites the signed-in discovery already returned, so no account or site
 * identifier is ever typed.
 */
export function siteChooserBody({ sites, paths, principalLabel }) {
  const items = sites.map(site =>
    '<li><a class="btn btn-secondary" href="' + escape(paths.board) + '?site=' +
    encodeURIComponent(site.siteId) + '">' + escape(site.slug ?? discoveredLabel(site)) +
    '</a></li>').join('');
  return '<h2 class="was-head">Choose one of your websites</h2>' +
    '<p class="was-sub">These sites were discovered from your sign-in (' +
    escape(principalLabel) + '). You never type account or site details here.</p>' +
    '<ul class="was-live-list">' + items + '</ul>';
}

/**
 * An owner who is signed in but has not launched a website yet. Discovery was
 * read successfully and returned nothing, so this is not a provider failure:
 * it is the truthful empty state, and it points at the existing launch flow
 * instead of a retry that would never change.
 */
export function emptyBoardBody({ paths, principalLabel }) {
  return '<h2 class="was-head">Your website services</h2>' +
    '<p role="status">No website is discovered for ' + escape(principalLabel) +
    ' yet. Services are added to a website you already launched, so launch your website first.</p>' +
    '<p class="was-sub">Nothing is asked about your account here — your sign-in already told us what you own.</p>' +
    '<p class="was-actions-line"><a class="btn" href="' + escape(paths.launch) +
    '">Launch your website</a>' +
    '<a class="btn btn-secondary" href="' + escape(paths.board) +
    '">Check again</a></p>';
}

/**
 * A recorded activation whose reviewed details are no longer held by this
 * server session (a restart, or sealed storage that did not survive). It is
 * never rendered as "continuing": before any write the owner can close it and
 * start again, and after a write it says exactly what it cannot do instead of
 * offering a button that would fail.
 */
export function lostContextTitle(cardLabel, checkpoint) {
  const beforeWrite = ['draft', 'preflight_ready', 'awaiting_approval', 'approved', 'queued']
    .includes(checkpoint.phase) && checkpoint.executionId === null;
  return beforeWrite ? 'Start ' + cardLabel + ' again' : cardLabel + ' activation stopped';
}

export function lostContextBody({ cardLabel, checkpoint, csrf, paths, now }) {
  const beforeWrite = ['draft', 'preflight_ready', 'awaiting_approval', 'approved', 'queued']
    .includes(checkpoint.phase) && checkpoint.executionId === null;
  if (beforeWrite) {
    return '<h2 class="was-head">Start ' + escape(cardLabel) + ' again</h2>' +
      '<p role="alert">This activation\'s reviewed details are no longer held by this server session, ' +
      'so it cannot continue from here. Nothing was created in your accounts.</p>' +
      '<p class="was-sub">Close it, then add it again from your services. The new review is the same plan.</p>' +
      '<div class="was-actions-line">' +
      postForm(paths.cancel, 'Close this activation', csrfField(csrf) + jobIdField(checkpoint.jobId)) +
      '<a class="btn btn-secondary" href="' + escape(paths.board) + '">Back to your services</a>' +
      '</div>';
  }
  const expired = checkpoint.expiresAt <= now;
  return '<h2 class="was-head">' + escape(cardLabel) + ' activation stopped</h2>' +
    '<p role="alert">This run stopped, and its reviewed details are no longer held by this server session, ' +
    'so it cannot be resumed or rolled back from here. Nothing you changed yourself is touched.</p>' +
    '<p class="was-sub">' + (expired
      ? 'Its recorded window has ended, so you can add the service again now; the same resources are reused, never duplicated.'
      : 'Recorded evidence for this activation is kept for ' + escape(minutesLeft(checkpoint.expiresAt, now)) +
        ' more. After that you can add the service again; the same resources are reused, never duplicated.') +
    '</p>' +
    '<p class="was-actions-line"><a class="btn btn-secondary" href="' + escape(paths.board) +
    '">Back to your services</a></p>';
}

/**
 * Availability could not be re-read. The owner retries the same recorded job
 * instead of starting a second one; nothing was changed by the failed read.
 */
export function staleBody({ csrf, paths, jobId = null, cardLabel = '' }) {
  return '<h2 class="was-head">Availability could not be re-checked</h2>' +
    '<p role="alert">' + escape(STATE_DETAILS.stale) + '</p>' +
    (cardLabel ? '<p class="was-sub">Service: ' + escape(cardLabel) + '</p>' : '') +
    '<div class="was-actions-line">' +
    (jobId
      ? postForm(paths.recheck, 'Check again', csrfField(csrf) + jobIdField(jobId))
      : '') +
    '<a class="btn btn-secondary" href="' + escape(paths.board) + '">Back to your services</a>' +
    '</div>';
}

/**
 * The missing-provider-consent screen. Rendered when the WS2 preflight or the
 * live fence proved the provider permission is missing: it names the exact
 * permissions, links the hosted allow flow, and offers the idempotent
 * re-check. No token, command or identifier is ever shown to copy.
 */
export function consentBody({ card, missing, grantHrefs, csrf, paths, jobId }) {
  const list = missingConsentList(missing);
  const grants = (grantHrefs ?? []).map(entry =>
    '<p><a class="btn" href="' + escape(entry.href) + '">' + escape(entry.label) +
    '</a></p>').join('');
  const capabilities = (missing ?? []).some(entry => entry.features?.length)
    ? '<p class="was-role">A capability above belongs to your provider plan, not to a permission you can allow here. Change the plan in your provider account, or choose another service.</p>'
    : '';
  return '<h2 class="was-head">Allow ' + escape(card.label) + ' in your own account</h2>' +
    '<p class="was-sub">' + escape(STATE_DETAILS.needs_consent) + '</p>' +
    (list || '<ul class="was-missing"><li>Your provider connection needs to be refreshed.</li></ul>') +
    capabilities +
    '<section class="was-card" style="display:grid;gap:8px">' + grants +
    '<p class="was-role">The allow page opens at your provider. After you allow it, return here and press the button below — the check runs again against your provider\'s own records.</p>' +
    postForm(paths.recheck, 'I allowed it — check again', csrfField(csrf) + jobIdField(jobId)) +
    postForm(paths.cancel, 'Not now', csrfField(csrf) + jobIdField(jobId)) +
    '</section>' +
    '<p class="was-sub">Nothing was copied, pasted or typed into a terminal for this step, and nothing will be.</p>';
}

/**
 * The review screen: the exact WS4 review bundle — the plan preview, the
 * verbatim WS3 scope/cost/privacy consent copy, the manual steps and the
 * expiry — with the approve decision as a single button.
 *
 * The approve form carries the review's own approval id, so a submission from
 * an older tab can never authorize a review that replaced it.
 */
export function reviewBody({
  card, site, bundle, checkpoint, csrf, paths, now, jobId,
  decision = 'add', superseded = false
}) {
  const steps = bundle.planPreview.steps.map(step =>
    '<li><span class="was-step-label">' + escape(RESOURCE_LABELS[step.resourceKey] ?? step.resourceKey) +
    '</span><br><span class="was-step-note">' + escape(step.providerName) + ' ' +
    escape(RESOURCE_ROLES[step.role] ?? '') + '</span></li>').join('');
  const scope = bundle.consent.scope;
  const cost = bundle.consent.cost;
  const privacy = bundle.consent.privacy;
  const manual = bundle.manualSteps?.length
    ? '<section class="was-consent"><h3>Steps that stay yours</h3><ul class="was-missing">' +
      bundle.manualSteps.map(step => '<li>' + escape(step.description) + '</li>').join('') +
      '</ul></section>'
    : '';
  const approveLabel = decision === 'rollback' ? 'Approve the rollback' : 'Approve and start';
  const heading = decision === 'rollback'
    ? 'Review: rolling back ' + card.label
    : 'Review: adding ' + card.label + ' to ' + (site.slug ?? site.siteId);
  return '<h2 class="was-head">' + escape(heading) + '</h2>' +
    (superseded
      ? '<p role="alert">This review was replaced after you opened it. Nothing was started; ' +
        'the current review is below, and only this one can be approved.</p>'
      : '') +
    '<p role="status">One approved decision creates exactly this plan — nothing more.</p>' +
    '<ol class="was-plan">' + steps + '</ol>' +
    consentBlock(scope.heading, scope.body) +
    consentBlock(cost.heading, cost.body) +
    consentBlock(privacy.heading, privacy.body) +
    manual +
    '<p class="was-sub">Your approval window for this review lasts ' +
    escape(minutesLeft(checkpoint.reviewExpiresAt, now)) + '.</p>' +
    '<div class="was-actions-line">' +
    postForm(paths.approve, approveLabel,
      csrfField(csrf) + jobIdField(jobId) +
      '<input type="hidden" name="review" value="' + escape(bundle.approvalId) + '">') +
    postForm(paths.cancel, 'Not now', csrfField(csrf) + jobIdField(jobId)) +
    '</div>';
}

/**
 * The progress screen, straight from the checkpoint's own recorded steps and
 * next action. The status line and each step state are the recorded truth,
 * including the honest stop states and their recovery buttons.
 */
export function progressBody({ card, checkpoint, csrf, paths, now, rollbackOffered = false }) {
  const steps = checkpoint.steps.map((step, index) => {
    const done = ['applied', 'reused', 'deleted', 'retained', 'cascade', 'skipped'].includes(step.state);
    const failed = step.state === 'failed';
    const unknown = step.state === 'unknown';
    const active = !done && !failed && !unknown && step.state === 'pending' &&
      checkpoint.steps.slice(0, index).every(prev =>
        ['applied', 'reused', 'deleted', 'retained', 'cascade', 'skipped'].includes(prev.state));
    const cls = failed ? 'is-failed' : unknown ? 'is-unknown' : done ? 'is-done' : active ? 'is-active' : '';
    const mark = failed ? '!' : unknown ? '?' : done ? '✓' : String(index + 1);
    return '<li class="' + cls + '"' + (active ? ' aria-current="step"' : '') +
      '><span class="was-mark" aria-hidden="true">' + mark + '</span>' +
      '<span><span class="was-step-label">' + escape(RESOURCE_LABELS[step.resourceKey] ?? step.resourceKey) +
      '</span><br><span class="was-step-note">' + escape(STEP_STATE_COPY[step.state] ?? step.state) +
      '</span></span></li>';
  }).join('');
  const finished = checkpoint.steps.filter(step =>
    ['applied', 'reused', 'deleted', 'retained', 'cascade', 'skipped'].includes(step.state)).length;
  const total = checkpoint.steps.length;
  const status = checkpoint.phase === 'pending_deployment'
    ? 'All ' + total + ' steps finished. One live check remains.'
    : total ? finished + ' of ' + total + ' steps finished.' : 'Preparing the steps for your approval.';
  const honest = checkpoint.lastCode
    ? '<p role="alert">' + escape(honestMessageFor(checkpoint.lastCode).message) + '</p>' : '';
  let actions = '';
  if (checkpoint.nextAction === 'apply' || checkpoint.nextAction === 'resume') {
    actions += postForm(paths.apply, checkpoint.nextAction === 'resume' ? 'Resume the run' : 'Start the run',
      csrfField(csrf) + jobIdField(checkpoint.jobId));
  }
  if (checkpoint.nextAction === 'verify') {
    actions += postForm(paths.verify, 'Verify it is live', csrfField(csrf) + jobIdField(checkpoint.jobId));
  }
  if (checkpoint.nextAction === 'reconcile') {
    actions += postForm(paths.reconcile, 'Reconcile from the provider\'s records',
      csrfField(csrf) + jobIdField(checkpoint.jobId));
  }
  if (checkpoint.nextAction === 'owner_decision' && rollbackOffered && checkpoint.phase === 'failed') {
    actions += postForm(paths.rollback, 'Roll back what this run created',
      csrfField(csrf) + jobIdField(checkpoint.jobId));
  }
  if (checkpoint.nextAction === 'reauthorize') {
    actions += postForm(paths.reauthorize, 'Review the same plan again',
      csrfField(csrf) + jobIdField(checkpoint.jobId));
  }
  if (['draft', 'preflight_ready', 'awaiting_approval', 'approved', 'queued'].includes(checkpoint.phase) &&
      checkpoint.executionId === null) {
    actions += postForm(paths.cancel, 'Cancel this activation', csrfField(csrf) + jobIdField(checkpoint.jobId));
  }
  const closer = checkpoint.phase === 'failed'
    ? '<p class="was-sub">You can safely leave this page. The recorded progress is kept for your decision.</p>'
    : '<p class="was-sub">You can close this window at any time; the recorded progress is kept and this screen continues from it.</p>';
  return '<h2 class="was-head">' + escape(card.label) + ' activation</h2>' +
    '<p role="status">' + escape(status) + '</p>' + honest +
    '<ol class="was-steps">' + steps + '</ol>' +
    '<div class="was-actions-line">' + actions + '</div>' + closer +
    '<p class="was-sub"><a href="' + escape(paths.board) + '">Back to your services</a></p>';
}

/**
 * The verified-live screen. Only rendered from a checkpoint the engine moved
 * to `live` after its read-back matched; the open/manage actions come from
 * the verified-actions derivation.
 */
export function liveBody({ card, checkpoint, actions, csrf, paths, verifiedAt = null, justVerified = false, createdNames }) {
  const created = createdNames?.length
    ? '<section class="was-consent"><h3>What this created in your accounts</h3><ul class="was-live-list">' +
      createdNames.map(entry => '<li>' + escape(entry.label) +
      ' — <code>' + escape(entry.name) + '</code></li>').join('') + '</ul></section>'
    : '';
  const open = actions.open
    ? '<p><a class="btn" href="' + escape(actions.open.href) + '">' + escape(actions.open.label) + '</a></p>'
    : '';
  const manage = actions.manage.map(entry =>
    '<p><a class="btn btn-secondary" href="' + escape(entry.href) + '">' + escape(entry.label) + '</a></p>').join('');
  // The timestamp is the persisted verification time, never the time this page
  // happened to render. A historical record whose verification time was not
  // stored says so instead of implying a fresh provider read.
  const stamp = Number.isSafeInteger(verifiedAt)
    ? new Date(verifiedAt * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
    : null;
  const status = justVerified && stamp
    ? 'Verified live from your provider\'s own records at ' + stamp + '.'
    : stamp
      ? 'Recorded as verified live from your provider\'s own records at ' + stamp + '.'
      : 'Recorded as verified live from your provider\'s own records.';
  return '<h2 class="was-head">' + escape(card.label) + ' is live</h2>' +
    '<p role="status">' + escape(status) + '</p>' +
    '<section class="was-card" style="display:grid;gap:8px">' + open + manage + '</section>' + created +
    '<p class="was-sub">Everything above belongs to your own accounts. This product holds no credential for it.</p>' +
    '<p class="was-actions-line"><a class="btn btn-secondary" href="' + escape(paths.board) +
    '">Back to your services</a></p>';
}

/**
 * The honest refusal screen for a rejected action: the stable code, the
 * owner-facing message, and the recovery action this shell can perform —
 * derived from the same honest-message table the progress screen uses.
 */
export function refusalBody({ title, message, code, csrf, paths, jobId = null, cardLabel = '', details = {} } = {}) {
  const honest = code ? honestMessageFor(code) : { action: 'board' };
  const fields = () => csrfField(csrf) + (jobId ? jobIdField(jobId) : '');
  let recovery = '';
  if (honest.action === 'reauthorize' && jobId) {
    recovery = postForm(paths.reauthorize, 'Review the same plan again', fields());
  } else if (honest.action === 'recheck' && jobId) {
    recovery = postForm(paths.recheck, 'I allowed it — check again', fields());
  } else if (honest.action === 'reconcile' && jobId) {
    recovery = postForm(paths.reconcile, 'Reconcile from the provider\u2019s records', fields());
  } else if (honest.action === 'export' && jobId) {
    recovery = postForm(paths.export, 'Export my data first', fields());
  } else if (honest.action === 'continue' && details?.existingJobId) {
    recovery = '<a class="btn" href="' + escape(paths.job(details.existingJobId)) +
      '">Continue the open activation</a>';
  } else if (['job', 'verify'].includes(honest.action) && jobId) {
    recovery = '<a class="btn" href="' + escape(paths.job(jobId)) + '">Show this activation</a>';
  }
  const back = '<a class="btn btn-secondary" href="' + escape(paths.board) +
    '">Back to your services</a>';
  return '<h2 class="was-head">' + escape(title) + '</h2>' +
    '<p role="alert">' + escape(message) + '</p>' +
    (code ? '<p class="was-sub">Reference: <code>' + escape(code) + '</code></p>' : '') +
    (cardLabel ? '<p class="was-sub">Service: ' + escape(cardLabel) + '</p>' : '') +
    '<div class="was-actions-line">' + recovery + back + '</div>';
}

/**
 * The rollback review, reusing the review screen's shape with the rollback
 * plan's deletions, retained resources and data-export obligation.
 */
export function rollbackBody({
  card, deletions, retained, dataKeys, checkpoint, csrf, paths, jobId, now,
  exported = false, approvalId = null
}) {
  const exportedNote = exported
    ? '<p role="status">Your data export was recorded. The rollback can proceed.</p>' : '';
  const del = deletions.length
    ? '<section class="was-consent"><h3>This rollback removes</h3><ul class="was-missing">' +
      deletions.map(key => '<li>' + escape(RESOURCE_LABELS[key] ?? key) + '</li>').join('') +
      '</ul></section>'
    : '<p role="status">Nothing this run created still needs removing — it was already changed or removed by you, so the rollback only records that decision.</p>';
  const keep = retained.length
    ? '<section class="was-consent"><h3>Kept for you</h3><ul class="was-missing">' +
      retained.map(entry => '<li>' + escape(RESOURCE_LABELS[entry.resourceKey] ?? entry.resourceKey) +
      (entry.reasonCode ? ' — ' + escape(entry.reasonCode.replace(/_/g, ' ')) : '') + '</li>').join('') +
      '</ul></section>'
    : '';
  const data = dataKeys.length
    ? '<p role="alert">Removing ' + dataKeys.map(key => escape(RESOURCE_LABELS[key] ?? key)).join(', ') +
      ' would destroy customer data. Export it first, or acknowledge the deletion below.</p>' +
      postForm(paths.export, 'Export my data first', csrfField(csrf) + jobIdField(jobId)) +
      '<div class="was-ack"><label><input type="checkbox" name="ack_delete_data" value="yes" form="was-rollback-approve">' +
      '<span>I want the data deleted without an export</span></label></div>'
    : '';
  return '<h2 class="was-head">Review: rolling back ' + escape(card.label) + '</h2>' +
    exportedNote + del + keep + data +
    '<p class="was-sub">The rollback removes only what this failed run created and nothing you changed yourself.</p>' +
    '<form id="was-rollback-approve" action="' + escape(paths.rollbackApprove) + '" method="POST">' +
    csrfField(csrf) + jobIdField(jobId) +
    (approvalId ? '<input type="hidden" name="review" value="' + escape(approvalId) + '">' : '') +
    (dataKeys.length
      ? '<input type="hidden" name="delete_ack" value="">' +
        '<p class="was-sub">Tick the acknowledgement above, or export first — the rollback refuses to run otherwise.</p>'
      : '') +
    '<button type="submit">Approve the rollback</button></form>' +
    '<p class="was-sub">Approval window: ' + escape(minutesLeft(checkpoint.reviewExpiresAt, now)) + '.</p>';
}
