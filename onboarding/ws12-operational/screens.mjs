// WS12 operational screens.
//
// Server-rendered bodies only: the wiring stream owns the page frame, the
// request routes and the session. This module owns the owner-facing inventory
// and service detail copy.
//
// The three evidence levels are rendered as three separate rows, each with
// its own yes/no/unknown value. A live service is never described as only
// "live" when its provisioning or connection evidence is missing, and a
// provisioned service is never described as live.
//
// Nothing here renders a credential, a provider id, raw provider JSON, an
// invented dashboard URL or a computed price. Links come from the existing
// WS6 verified action table; limits come from the reviewed WS3 policy.

import { escape as defaultEscape } from '../ui.mjs';
import { RESOURCE_LABELS } from '../activation-shell/screens.mjs';
import { STATUS_LABELS } from './model.mjs';

export const SCREEN_VERSION = 1;

export const INVENTORY_CSS = `
.inv-head{margin:0 0 6px}.inv-sub{color:var(--muted);margin:0 0 16px;font-size:.92rem}
.inv-legend{border:1px solid var(--line);border-radius:var(--r-lg);background:#FFFEFA;padding:12px 14px;margin:0 0 18px}
.inv-legend h3{margin:0 0 6px;font-size:.98rem}
.inv-legend dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0}
.inv-legend dt{font-weight:750}.inv-legend dd{margin:0;color:var(--muted);font-size:.88rem;line-height:1.45}
.inv-legend p{margin:8px 0 0;color:var(--muted);font-size:.86rem;line-height:1.45}
.inv-list{display:grid;gap:12px;margin:0 0 18px;padding:0;list-style:none}
.inv-card{border:1px solid var(--line);border-radius:var(--r-lg);background:var(--card);padding:16px;display:grid;gap:10px}
.inv-card h3{margin:0;font-size:1.05rem;letter-spacing:-.01em}
.inv-card-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.inv-pill{padding:3px 11px;border-radius:999px;font-size:.8rem;font-weight:700;background:#F1F5F9;color:var(--muted)}
.inv-pill.is-live_verified{background:var(--green-soft);color:var(--green)}
.inv-pill.is-connected,.inv-pill.is-provisioned{background:var(--blue-soft);color:var(--blue-deep)}
.inv-pill.is-in_flight{background:#EFF6FF;color:var(--blue-deep)}
.inv-pill.is-failed{background:var(--warn-soft);color:var(--warn)}
.inv-pill.is-removed{background:#F1F5F9;color:var(--muted)}
.inv-role{margin:0;color:var(--muted);font-size:.88rem;line-height:1.45}
.inv-levels{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.inv-levels li{display:grid;grid-template-columns:150px 1fr;gap:10px;font-size:.86rem;line-height:1.4;padding:4px 0;border-bottom:1px dashed var(--line)}
.inv-levels li:last-child{border-bottom:0}
.inv-levels .inv-level-name{font-weight:750}
.inv-levels .is-yes .inv-level-value{color:var(--green);font-weight:650}
.inv-levels .is-no .inv-level-value{color:var(--muted)}
.inv-levels .is-unknown .inv-level-value{color:var(--warn)}
.inv-facts{display:grid;grid-template-columns:max-content 1fr;gap:3px 12px;margin:0;font-size:.85rem}
.inv-facts dt{color:var(--muted)}.inv-facts dd{margin:0}
.inv-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.inv-actions form{margin:0}.inv-actions .btn,.inv-actions button{min-height:44px}
.inv-unavailable{margin:0;color:var(--muted);font-size:.84rem;line-height:1.45}
.inv-note{margin:0;color:var(--muted);font-size:.84rem;line-height:1.45}
.inv-warn{border:1px solid #F0D49B;border-radius:var(--r);background:var(--warn-soft);color:#5c3800;padding:10px 12px;margin:0;font-size:.87rem;line-height:1.45}
.inv-info{border:1px solid var(--line);border-radius:var(--r);background:#F8FAFC;padding:10px 12px;margin:0;font-size:.87rem;line-height:1.45}
.inv-links{display:flex;flex-wrap:wrap;gap:10px;margin:0}
.inv-table{width:100%;border-collapse:collapse;font-size:.86rem}
.inv-table th,.inv-table td{text-align:left;vertical-align:top;padding:7px 8px;border-bottom:1px solid var(--line)}
.inv-table th{font-size:.78rem;text-transform:uppercase;letter-spacing:.03em;color:var(--muted)}
.inv-table caption{text-align:left;font-weight:700;padding:0 0 6px}
.inv-actions-grid{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.inv-action-card{border:1px solid var(--line);border-radius:var(--r);padding:12px;background:#fff;display:grid;gap:6px}
.inv-action-card h4{margin:0;font-size:.95rem}
.inv-action-card .inv-pill{justify-self:start}
.inv-action-gates{margin:0;padding-left:18px;color:var(--muted);font-size:.83rem;line-height:1.5}
.inv-history{margin:0;padding-left:18px;font-size:.85rem;line-height:1.5}
@media(max-width:520px){.inv-levels li{grid-template-columns:1fr}.inv-facts{grid-template-columns:1fr}}
`;

const LEVEL_COPY = Object.freeze({
  provisioned: Object.freeze({
    name: 'Provisioned',
    detail: 'Something new was created in your own account.'
  }),
  connected: Object.freeze({
    name: 'Connected',
    detail: 'The service is attached to your site or to something you already own.'
  }),
  live_verified: Object.freeze({
    name: 'Live verified',
    detail: 'The provider was read back after the run and matched the exact approved resource.'
  })
});

export const STATUS_DETAILS = Object.freeze({
  live_verified: 'The provider was read back after the run and matched the exact approved resource. Use the links below to open or manage it.',
  connected: 'This service is attached to your site, but its last run has not finished verified live. Do not treat it as live yet.',
  provisioned: 'Something was created in your own account, but its last run has not finished verified live. Do not treat it as live yet.',
  in_flight: 'An activation is open for this service. Continue it from its job instead of starting another.',
  failed: 'The last run stopped before finishing. Open it to resume, reconcile or roll back what it created.',
  removed: 'This service is recorded as removed from the site. Nothing from it is running.',
  not_installed: 'This service is not installed for the site.'
});

function escapeValue(value, escape) {
  return escape(value === null || value === undefined ? '' : String(value));
}

export function formatTime(timestamp) {
  if (!Number.isSafeInteger(timestamp) || timestamp < 1) return null;
  return new Date(timestamp * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

function shortDigest(value) {
  return typeof value === 'string' && value.length > 12 ? value.slice(0, 12) : value;
}

function resourceLabel(key) {
  return RESOURCE_LABELS[key] ?? key;
}

function levelValue(level) {
  const state = level?.state ?? 'unknown';
  if (state === 'unknown') return 'Not recorded';
  if (state === 'no') return 'No';
  if (level?.at) return 'Yes — verified ' + (formatTime(level.at) ?? 'at an unknown time');
  const resources = level?.resources ?? [];
  if (resources.length === 0) return 'Yes';
  return 'Yes — ' + resources.map(resourceLabel).join(', ');
}

function effectLabel(resource) {
  if (resource.effect === 'create') return 'Created in your account';
  if (resource.effect === 'mutate') return 'Changed or attached';
  if (resource.effect === 'read') return 'Read and verified';
  if (resource.effect === 'delete') return 'Removed';
  return 'Recorded';
}

function ownershipLabel(resource) {
  if (resource.ownership === 'customer') return 'Your account';
  if (resource.ownership === 'launch-and-own') return 'Launch & Own';
  if (resource.ownership === 'external') return 'Created by you in the provider';
  return 'Not recorded';
}

function stateLabel(resource) {
  if (resource.effect === 'delete') {
    if (resource.state === 'deleted') return 'Deleted';
    if (resource.state === 'retained') return 'Retained';
    return resource.state;
  }
  if (resource.recorded) return 'Recorded';
  if (resource.state === 'failed') return 'Failed';
  if (resource.state === 'unknown') return 'Unknown';
  return 'Pending';
}

function limitsLine(limits) {
  if (!limits?.known) return limits?.note ?? 'No cost policy is recorded.';
  const parts = [
    'review ' + limits.review,
    'billing ' + limits.billing,
    'owner ' + limits.owner
  ];
  const serviceLimits = Object.entries(limits.limits ?? {});
  if (serviceLimits.length > 0) {
    parts.push('service limits ' + serviceLimits
      .map(([key, value]) => key + '=' + (Array.isArray(value) ? value.join('..') : String(value)))
      .join(', '));
  }
  return parts.join(' · ');
}

function limitDetail(limits) {
  if (!limits?.known) return limits?.note ?? 'No cost policy is recorded.';
  const parts = [];
  for (const [key, value] of Object.entries(limits.limits ?? {})) {
    parts.push(key + ': ' + (Array.isArray(value) ? value.join(' to ') : String(value)));
  }
  for (const provider of limits.providerLimits ?? []) {
    const values = Object.entries(provider)
      .filter(([key]) => !['id', 'product', 'note'].includes(key))
      .map(([key, value]) => key + ' ' + String(value));
    parts.push(provider.id + ': ' + values.join(', ') + (provider.note ? ' — ' + provider.note : ''));
  }
  return parts.length > 0 ? parts.join(' · ') : (limits.note ?? 'No published limits are recorded.');
}

function csrfField(csrf, escape) {
  return '<input type="hidden" name="csrf" value="' + escapeValue(csrf, escape) + '">';
}

function hidden(name, value, escape) {
  return '<input type="hidden" name="' + escapeValue(name, escape) +
    '" value="' + escapeValue(value, escape) + '">';
}

function actionForm({ action, record, csrf, escape, primary = false }) {
  if (!action) return '';
  if (!action.available) {
    return '<p class="inv-unavailable"><strong>' + escapeValue(action.label, escape) +
      ' is unavailable.</strong> ' + escapeValue(action.message, escape) +
      ' <code>' + escapeValue(action.code, escape) + '</code></p>';
  }
  if (typeof csrf !== 'string' || !csrf) {
    return '<p class="inv-note">Sign in again to ' +
      escapeValue(action.label.toLowerCase(), escape) + '.</p>';
  }
  return '<form method="post" action="' + escapeValue(action.href, escape) + '">' +
    csrfField(csrf, escape) + hidden('service', record.service, escape) +
    hidden('job', record.jobId ?? '', escape) +
    '<button' + (primary ? '' : ' class="btn-secondary"') + '>' +
    escapeValue(action.label, escape) + '</button></form>';
}

function linksHtml(record, paths, escape) {
  const items = [];
  if (record.links?.open) {
    items.push('<a class="btn" href="' + escapeValue(record.links.open.href, escape) +
      '" rel="noopener">' + escapeValue(record.links.open.label, escape) + '</a>');
  }
  for (const link of record.links?.manage ?? []) {
    items.push('<a class="btn btn-secondary" href="' + escapeValue(link.href, escape) +
      '" rel="noopener">' + escapeValue(link.label, escape) + '</a>');
  }
  if (record.jobLink) {
    items.push('<a class="btn btn-secondary" href="' + escapeValue(record.jobLink, escape) +
      '">Open the activation job</a>');
  }
  items.push('<a class="btn btn-secondary" href="' +
    escapeValue(record.detailHref ?? paths.service(record.service), escape) +
    '">Service details</a>');
  return items.length > 0 ? '<p class="inv-links">' + items.join('') + '</p>' : '';
}

function attentionHtml(record, escape) {
  if (!record.attention) return '';
  const cls = record.attention.severity === 'warning' ? 'inv-warn' : 'inv-info';
  return '<p class="' + cls + '" role="status">' + escapeValue(record.attention.message, escape) +
    '</p>';
}

function levelsHtml(record, escape) {
  const rows = [];
  for (const key of ['provisioned', 'connected', 'live_verified']) {
    const level = record.levels?.[key] ?? { state: 'unknown', resources: [] };
    const copy = LEVEL_COPY[key];
    const label = key === 'live_verified' ? copy.name : copy.name;
    rows.push('<li class="is-' + escapeValue(level.state, escape) + '">' +
      '<span class="inv-level-name">' + escapeValue(label, escape) + '</span>' +
      '<span class="inv-level-value">' + escapeValue(levelValue(level), escape) +
      '<br><span class="inv-role">' + escapeValue(copy.detail, escape) + '</span></span></li>');
  }
  return '<ul class="inv-levels">' + rows.join('') + '</ul>';
}

function factsFor(record) {
  const evidence = record.evidence ?? {};
  if (evidence.source === 'verified_launch') {
    return [
      ['Evidence', 'Verified launch record from the existing launch flow'],
      ['Verified', formatTime(evidence.verifiedAt) ?? 'Recorded without a timestamp'],
      ['Commit', shortDigest(evidence.commitSha) ?? 'Not recorded'],
      ['Per-resource detail', 'Not recorded by the launch flow']
    ];
  }
  const verificationLabel = evidence.verification === 'previously_verified'
    ? 'Previously verified live'
    : evidence.verification ?? 'not recorded';
  const facts = [
    ['Evidence', 'Job ' + (evidence.jobId ?? 'not recorded')],
    ['Phase', evidence.phase ?? 'not recorded'],
    ['Verification', verificationLabel],
    ['Updated', formatTime(evidence.updatedAt) ?? 'not recorded']
  ];
  if (evidence.verifiedAt) facts.push(['Verified live', formatTime(evidence.verifiedAt)]);
  if (evidence.approvalDigest) facts.push(['Approval', shortDigest(evidence.approvalDigest)]);
  if (evidence.executionId) facts.push(['Execution', shortDigest(evidence.executionId)]);
  if (evidence.latestJobId && evidence.latestJobId !== evidence.jobId) {
    facts.push(['Latest attempt', evidence.latestJobId + ' · ' + (evidence.phase ?? '')]);
  }
  return facts;
}

function factsHtml(record, escape) {
  return '<dl class="inv-facts">' + factsFor(record).map(([name, value]) =>
    '<dt>' + escapeValue(name, escape) + '</dt><dd>' + escapeValue(value, escape) + '</dd>'
  ).join('') + '</dl>';
}

function recordCard(record, { csrf, paths, escape = defaultEscape }) {
  return '<li><article class="inv-card" aria-labelledby="inv-' +
    escapeValue(record.service, escape) + '">' +
    '<div class="inv-card-head"><h3 id="inv-' + escapeValue(record.service, escape) + '">' +
    escapeValue(record.label, escape) + '</h3><span class="inv-pill is-' +
    escapeValue(record.status, escape) + '">' +
    escapeValue(record.statusLabel ?? STATUS_LABELS[record.status] ?? record.status, escape) +
    '</span></div>' +
    '<p class="inv-role">' + escapeValue(record.summary, escape) + '</p>' +
    '<p class="inv-role">' + escapeValue(STATUS_DETAILS[record.status] ?? '', escape) + '</p>' +
    attentionHtml(record, escape) +
    levelsHtml(record, escape) +
    factsHtml(record, escape) +
    '<p class="inv-note">Limits: ' + escapeValue(limitsLine(record.limits), escape) +
    ' Published provider limits only; this inventory holds no measured usage.</p>' +
    linksHtml(record, paths, escape) +
    '<div class="inv-actions">' +
    (record.actions?.continue
      ? '<a class="btn" href="' + escapeValue(record.actions.continue.href, escape) + '">' +
        escapeValue(record.actions.continue.label, escape) + '</a>'
      : '') +
    actionForm({ action: record.actions?.update, record, csrf, escape }) +
    actionForm({ action: record.actions?.uninstall, record, csrf, escape }) +
    actionForm({ action: record.actions?.revoke, record, csrf, escape }) +
    '</div></article></li>';
}

function legendHtml(escape) {
  return '<section class="inv-legend" aria-labelledby="inv-legend-heading">' +
    '<h3 id="inv-legend-heading">What these states mean</h3><dl>' +
    '<dt>Provisioned</dt><dd>Something new was recorded as created in your own account. It may not be verified live.</dd>' +
    '<dt>Connected</dt><dd>The service is attached to your site or to something you already own. It may not be verified live.</dd>' +
    '<dt>Live verified</dt><dd>After the run, the provider itself was read back and matched the exact approved resource.</dd>' +
    '</dl><p>These are separate facts, not one badge. A service can be connected without being live verified, and a live verified service can still have its platform release marked not available for new activations.</p></section>';
}

/**
 * The inventory page body.
 *
 * @param {object} input
 * @param {object} input.inventory an inventory returned by list()
 * @param {Function} [input.paths] the wiring paths (defaults to the ones in the inventory)
 * @param {string} [input.csrf] the signed-in session CSRF token
 * @param {string} [input.principalLabel] the signed-in account label
 * @param {Function} [input.escape]
 */
export function inventoryBody({
  inventory, paths, csrf = '', principalLabel = '', escape = defaultEscape
} = {}) {
  if (!inventory || !Array.isArray(inventory.records)) {
    return '<h2 class="inv-head">Your installed services</h2>' +
      '<p role="alert">The service inventory could not be read right now.</p>';
  }
  const bound = paths ?? {
    service: serviceId => '/services/inventory/' + encodeURIComponent(serviceId),
    job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
    board: inventory.paths?.board ?? '/services'
  };
  const active = inventory.records.filter(record => record.status !== 'removed');
  const removed = inventory.records.filter(record => record.status === 'removed');
  const head = '<h2 class="inv-head">Your installed services</h2>' +
    '<p class="inv-sub">Site: <strong>' + escapeValue(inventory.siteId, escape) + '</strong>' +
    (principalLabel ? ' · accounts discovered from your sign-in (' +
      escapeValue(principalLabel, escape) + ')' : '') +
    ' · read at ' + escapeValue(formatTime(inventory.generatedAt) ?? 'an unknown time', escape) +
    '</p>';
  const empty = active.length === 0
    ? '<p role="status">No services are installed for this site yet. <a href="' +
      escapeValue(bound.board ?? inventory.paths?.board ?? '/services', escape) +
      '">Add one from the service board</a>.</p>'
    : '<ul class="inv-list">' + active.map(record =>
      recordCard(record, { csrf, paths: bound, escape })).join('') + '</ul>';
  const removedSection = removed.length === 0 ? '' :
    '<section aria-labelledby="inv-removed-heading"><h3 id="inv-removed-heading">Recently removed</h3>' +
    '<ul class="inv-list">' + removed.map(record =>
      recordCard(record, { csrf, paths: bound, escape })).join('') + '</ul></section>';
  return head + legendHtml(escape) + empty + removedSection +
    '<p class="inv-note">Everything listed belongs to your own accounts. This inventory holds no provider credential. ' +
    'Published limits are not a measurement of your usage.</p>';
}

function resourceTable(record, escape) {
  if (!record.resources || record.resources.length === 0) {
    return '<p class="inv-note">No per-resource evidence is recorded for this service.</p>';
  }
  return '<table class="inv-table"><caption>What we recorded</caption><thead><tr>' +
    '<th scope="col">Resource</th><th scope="col">Where it lives</th><th scope="col">Change</th>' +
    '<th scope="col">State</th><th scope="col">Provider name</th><th scope="col">Recorded</th>' +
    '</tr></thead><tbody>' + record.resources.map(resource =>
      '<tr><td>' + escapeValue(resourceLabel(resource.resourceKey), escape) +
      '</td><td>' + escapeValue(ownershipLabel(resource), escape) +
      '</td><td>' + escapeValue(effectLabel(resource), escape) +
      '</td><td>' + escapeValue(stateLabel(resource), escape) +
      '</td><td><code>' + escapeValue(resource.providerName ?? 'not recorded', escape) +
      '</code></td><td>' + escapeValue(formatTime(resource.finishedAt) ?? 'not recorded', escape) +
      '</td></tr>').join('') + '</tbody></table>';
}

function historyHtml(record, escape) {
  const history = record.evidence?.history ?? [];
  if (history.length === 0) return '<p class="inv-note">No earlier attempts are recorded.</p>';
  return '<ul class="inv-history">' + history.map(item =>
    '<li><code>' + escapeValue(item.jobId, escape) + '</code> · ' +
    escapeValue(item.decision, escape) + ' · ' + escapeValue(item.phase, escape) +
    ' · ' + escapeValue(formatTime(item.updatedAt) ?? 'unknown time', escape) +
    (item.lastCode ? ' · ' + escapeValue(item.lastCode, escape) : '') + '</li>').join('') +
    '</ul>';
}

function actionCard({ action, record, csrf, escape, title }) {
  if (!action) return '';
  const availability = action.available
    ? '<span class="inv-pill is-live_verified">Available</span>'
    : '<span class="inv-pill is-failed">Unavailable</span>';
  const note = action.note
    ? '<p class="inv-note">' + escapeValue(action.note, escape) + '</p>' : '';
  const gates = action.gates?.length
    ? '<ul class="inv-action-gates">' + action.gates.map(gate =>
      '<li>' + escapeValue(gate.label, escape) + '</li>').join('') + '</ul>'
    : '';
  return '<li class="inv-action-card"><h4>' + escapeValue(title, escape) + '</h4>' +
    availability + note + gates +
    actionForm({ action, record, csrf, escape, primary: action.action !== 'revoke' }) +
    '</li>';
}

/**
 * The per-service detail body: full resource evidence, limits and the three
 * owner paths with their gates.
 */
export function detailBody({ record, paths = {}, csrf = '', escape = defaultEscape } = {}) {
  if (!record) {
    return '<h2 class="inv-head">Service not found</h2>' +
      '<p role="alert">That service is not recorded for this site.</p>';
  }
  const bound = {
    service: serviceId => '/services/inventory/' + encodeURIComponent(serviceId),
    job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
    ...paths
  };
  const back = '<p><a href="' + escapeValue(bound.inventory ?? '/services/inventory', escape) +
    '">← Back to your installed services</a></p>';
  return back +
    '<h2 class="inv-head">' + escapeValue(record.label, escape) + '</h2>' +
    '<div class="inv-card-head"><span class="inv-pill is-' + escapeValue(record.status, escape) +
    '">' + escapeValue(record.statusLabel ?? STATUS_LABELS[record.status] ?? record.status, escape) +
    '</span><span class="inv-role">Service ' + escapeValue(record.service, escape) +
    ' · release availability ' + escapeValue(record.releaseAvailability, escape) + '</span></div>' +
    '<p class="inv-role">' + escapeValue(record.summary, escape) + '</p>' +
    '<p class="inv-role">' + escapeValue(STATUS_DETAILS[record.status] ?? '', escape) + '</p>' +
    attentionHtml(record, escape) +
    '<section aria-labelledby="inv-levels-heading"><h3 id="inv-levels-heading">Status and evidence</h3>' +
    levelsHtml(record, escape) + factsHtml(record, escape) + '</section>' +
    '<section aria-labelledby="inv-resources-heading"><h3 id="inv-resources-heading">Resources and provider evidence</h3>' +
    resourceTable(record, escape) + '</section>' +
    '<section aria-labelledby="inv-history-heading"><h3 id="inv-history-heading">Attempt history</h3>' +
    historyHtml(record, escape) + '</section>' +
    '<section aria-labelledby="inv-limits-heading"><h3 id="inv-limits-heading">Limits and cost</h3>' +
    '<p class="inv-role">Cost review: ' + escapeValue(record.limits?.review ?? 'unknown', escape) +
    ' · billing ' + escapeValue(record.limits?.billing ?? 'unknown', escape) +
    ' · owner ' + escapeValue(record.limits?.owner ?? 'unknown', escape) + '</p>' +
    '<p class="inv-role">' + escapeValue(limitDetail(record.limits), escape) + '</p>' +
    (record.limits?.note ? '<p class="inv-note">' + escapeValue(record.limits.note, escape) + '</p>' : '') +
    '<p class="inv-note">Published provider limits are shown as published. This inventory holds no measured usage, so it never renders one as your current usage.</p></section>' +
    '<section aria-labelledby="inv-links-heading"><h3 id="inv-links-heading">Open and manage</h3>' +
    (linksHtml(record, bound, escape) || '<p class="inv-note">No verified open or manage link is recorded yet.</p>') +
    '</section>' +
    '<section aria-labelledby="inv-actions-heading"><h3 id="inv-actions-heading">Change or remove this service</h3>' +
    (record.actions?.continue
      ? '<p><a class="btn" href="' + escapeValue(record.actions.continue.href, escape) + '">' +
        escapeValue(record.actions.continue.label, escape) + '</a></p>'
      : '') +
    '<ul class="inv-actions-grid">' +
    actionCard({ action: record.actions?.update, record, csrf, escape, title: 'Update' }) +
    actionCard({ action: record.actions?.uninstall, record, csrf, escape, title: 'Remove' }) +
    actionCard({ action: record.actions?.revoke, record, csrf, escape, title: 'Disconnect provider access' }) +
    '</ul></section>' +
    '<section aria-labelledby="inv-truth-heading"><h3 id="inv-truth-heading">What live verified does not mean</h3>' +
    '<p class="inv-note">Live verified means this run\'s provider read-back matched the exact approved resource at the recorded time. ' +
    'It is not a promise that a provider will never change, and it does not change the platform release status of the service. ' +
    'Use the manage links to inspect the provider account itself.</p></section>';
}

function actionLine(action) {
  if (!action) return 'not available';
  if (action.available) {
    const data = action.action === 'uninstall'
      ? action.destructive ? ' (deletes customer data)' : ' (no customer data to delete)'
      : '';
    return 'available' + data;
  }
  return 'unavailable [' + action.code + ']';
}

export function formatServiceRecord(record) {
  if (!record) return 'No installed service.';
  const lines = [];
  lines.push(record.label + ' [' + record.service + '] — ' +
    (record.statusLabel ?? STATUS_LABELS[record.status] ?? record.status));
  for (const key of ['provisioned', 'connected', 'live_verified']) {
    const level = record.levels?.[key] ?? { state: 'unknown', resources: [] };
    lines.push('  ' + LEVEL_COPY[key].name + ': ' + levelValue(level));
  }
  const evidence = record.evidence ?? {};
  if (evidence.source === 'verified_launch') {
    lines.push('  evidence: verified launch / ' + (formatTime(evidence.verifiedAt) ?? 'no timestamp') +
      ' / commit ' + (shortDigest(evidence.commitSha) ?? 'not recorded'));
  } else {
    lines.push('  evidence: job ' + (evidence.jobId ?? 'none') + ' / phase ' +
      (evidence.phase ?? 'none') + ' / verification ' + (evidence.verification ?? 'none') +
      (evidence.verifiedAt ? ' / verified ' + formatTime(evidence.verifiedAt) : ''));
    if (evidence.latestJobId && evidence.latestJobId !== evidence.jobId) {
      lines.push('  latest attempt: ' + evidence.latestJobId + ' / ' + evidence.phase);
    }
  }
  if (record.attention) lines.push('  attention: ' + record.attention.message);
  lines.push('  limits: ' + limitsLine(record.limits) + ' (published only; no measured usage)');
  if (record.links?.open) {
    lines.push('  open: ' + record.links.open.label + ' — ' + record.links.open.href);
  }
  for (const link of record.links?.manage ?? []) {
    lines.push('  manage: ' + link.label + ' — ' + link.href);
  }
  lines.push('  update: ' + actionLine(record.actions?.update) +
    ' | uninstall: ' + actionLine(record.actions?.uninstall) +
    ' | revoke: ' + actionLine(record.actions?.revoke));
  return lines.join('\n');
}

export function formatInventory(inventory) {
  if (!inventory || !Array.isArray(inventory.records)) return 'Service inventory unavailable.';
  const lines = [];
  lines.push('Installed services — site ' + inventory.siteId +
    ' (read ' + (formatTime(inventory.generatedAt) ?? 'unknown time') + ')');
  lines.push('Release availability of every service remains governed by the release matrix.');
  if (inventory.records.length === 0) {
    lines.push('No services are installed for this site.');
  }
  for (const record of inventory.records) {
    lines.push('');
    lines.push(formatServiceRecord(record));
  }
  if (inventory.ignoredJobs > 0) {
    lines.push('');
    lines.push(inventory.ignoredJobs + ' stored job row(s) were ignored because they did not validate.');
  }
  return lines.join('\n');
}
