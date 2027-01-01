// Customer-owned assistant edit flow (M2 slice 2, #195). Same steps and library as the hosted flow:
// Read the live repo, validate and review the exact edit, then open a PR and merge it when the owner chooses publish.
// Visual previews use expiring snapshots in the owner's D1. Every step re-reads GitHub, so a moved base fails closed.
import { escape, UI_CSS } from '../onboarding/ui.mjs';
import { editReviewMarkup } from '../onboarding/edit-review.mjs';
import { assistantPromptMarkup, livePreviewUrl, VISUAL_EDITOR_CSS, visualEditorMarkup } from '../onboarding/visual-editor.mjs';
import { defaultEditorPage, editablePages, listEditTargets, pickEditTarget } from '../imported/targets.mjs';
import { structuralPath } from '../imported/intelligence.mjs';
import { base64Decode, base64Encode, encodeUtf8 } from '../imported/bytes.mjs';
import { readCurrentRevision } from '../imported/revision.mjs';
import { inspectSite } from '../imported/intelligence.mjs';
import { locateTypedEdit } from '../imported/locate.mjs';
import { parseModelOutput, validateEdits, validatePageSnapshot } from '../imported/edits.mjs';
import { buildModelRequest, retrieveSnippets } from '../imported/snippets.mjs';
import { isolatePreview, previewResponse, scriptFreePreviewHeaders } from '../imported/preview.mjs';
import { bindApproval, newApprovalId } from '../imported/approval.mjs';
import { proposeImportedPullRequest, readImportedPullRequest } from '../imported/pull-request.mjs';
import { d1ApprovalStore } from '../imported/approval-store.mjs';
import { ImportedEditError } from '../imported/errors.mjs';
import { MergeRefused, mergeVerifiedPullRequest } from '../pipeline/merge-approved-pr.mjs';
import { mintInstallationToken } from './github-app.mjs';
import { DEFAULT_DAILY_NEURONS, reserveNeurons } from './budget.mjs';
import { readVisualPreview, storeVisualPreview } from './visual-preview-store.mjs';

const KINDS = new Set(['text', 'link', 'business_info', 'css_color']);
const REVIEW_SECONDS = 15 * 60, STATUS_SECONDS = 7 * 86400;
// shortcut: a fixed per-request reservation, not metered usage. Measured 2026-11-26: about 900 tokens per request,
// which is at most ~60 Neurons on gpt-oss-120b; 150 leaves margin for larger pages.
export const AI_REQUEST_NEURONS = 150;
export const DEFAULT_AI_MODEL = '@cf/openai/gpt-oss-120b';
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'"
};
const ASSISTANT_EDITOR_CSS = `
body:has(.assistant-editor){min-height:100dvh}
body:has(.assistant-editor) .shell{min-height:0;padding:8px clamp(8px,1.4vw,20px) 12px}
.assistant-editor{flex:1;display:flex;flex-direction:column;padding:clamp(12px,1.5vw,20px)}
.assistant-editor .ve-stage{gap:10px}
.assistant-editor .ve-ask textarea{padding-block:8px}
.assistant-editor .ve-wrap{min-height:max(420px,60dvh);min-width:0}
.assistant-editor .ve-preview{display:grid;grid-template-rows:minmax(0,1fr);min-width:0}
.assistant-editor .ve-preview iframe{min-height:0}
@media(max-width:800px){
  .assistant-editor .ve-wrap,.assistant-editor .ve-preview{min-height:min(420px,65dvh)}
}
@media(min-width:365px) and (max-width:800px){
  .assistant-editor .ve-ask-row{grid-template-columns:minmax(0,1fr) auto}
  .assistant-editor .ve-ask button{padding-inline:12px}
}
`;
const MESSAGES = {
  stale_base: 'Your website changed since this preview. Start again so the change is based on the latest version.',
  expired: 'This preview expired. Start again.', approval_mismatch: 'This approval does not match the preview. Start again.',
  approval_consumed: 'This approval was already used.', credentials_revoked: 'GitHub access for the assistant was removed or changed. Check the GitHub App installation.',
  quota_exhausted: "Today's AI allowance for the assistant is used up. Try again after midnight UTC, or type the exact change instead.",
  not_found_anywhere: 'That text was not found on any page the assistant can edit. Copy it exactly as it appears.',
  no_match: 'That text was not found in that page.', ambiguous_match: 'That text appears more than once on the page. Use a longer, unique piece of text.',
  context_not_allowed: 'That part of the page cannot be changed this way.', kind_not_allowed: 'That kind of change is not allowed in that file.',
  limit_exceeded: 'That change is too large for one preview.',
  invalid_output: 'The assistant could not turn that request into a safe change. Try typing the exact change.',
  'repository-mismatch': 'The website repository does not match the assistant settings.', compiled_bundle: 'This site is a compiled bundle, which the assistant cannot edit.',
  source_project: 'This repository holds source code rather than a built site, which the assistant cannot edit.', unsupported: 'This site type is not supported.'
};

const b64url = bytes => base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = text => base64Decode(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '='));
async function mac(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.KEK), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('ticket:' + text)))); // 43 chars
}

/** Sealed, owner-bound, expiring ticket. Not encrypted: it carries only what the owner already sees. */
export async function sealTicket(env, kind, sub, data, now, seconds = REVIEW_SECONDS) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ ...data, k: kind, sub, exp: Math.floor(now / 1000) + seconds })));
  return payload + await mac(env, payload);
}
export async function openTicket(env, kind, sub, raw, now) {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{50,6000}$/.test(raw)) throw new ImportedEditError('approval_mismatch');
  const payload = raw.slice(0, -43), given = raw.slice(-43), want = await mac(env, payload);
  if ([...given].reduce((d, c, i) => d | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) !== 0) throw new ImportedEditError('approval_mismatch');
  let data;
  try { data = JSON.parse(new TextDecoder().decode(fromB64url(payload))); } catch { throw new ImportedEditError('approval_mismatch'); }
  if (data?.k !== kind || data.sub !== sub) throw new ImportedEditError('approval_mismatch');
  if (!Number.isSafeInteger(data.exp) || data.exp <= Math.floor(now / 1000)) throw new ImportedEditError('expired');
  return data;
}

async function openReviewTicket(env, sub, raw, now) {
  const ticket = await openTicket(env, 'review', sub, raw, now);
  if (!ticket.snapshotDigest) return ticket;
  const { changed, edits, snapshot } = await readVisualPreview(env.DB, ticket);
  return { ...ticket, changed, edits, snapshot };
}

// Same Stitch tokens as onboard, but customer-branded: no Launch & Own nav, beacon or remote assets (CSP allows inline style only).
const page = (title, body, status = 200, { wide = false, omitTitle = false } = {}) => new Response('<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escape(title) + ' | Your website assistant</title>' +
  '<style>' + UI_CSS + '.as-tag{font-size:.82rem;color:var(--muted)}.as-status-actions{display:flex;flex-wrap:wrap;gap:10px}</style></head><body><a class="skip" href="#main">Skip to content</a>' +
  '<header class="site-header"><div class="site-header-inner"><a class="brand brand-home" href="/"><span class="brand-mark" aria-hidden="true">AI</span><span>Your website assistant</span></a>' +
  '<span class="lo-badge lo-badge-cf">Runs in your Cloudflare account</span></div></header>' +
  '<main id="main" class="shell' + (wide ? ' shell-wide' : '') + '">' + (omitTitle ? body : '<div class="card"><h1 class="page-title">' + escape(title) + '</h1>' + body + '</div>') + '</main>' +
  '<footer class="site-footer"><div class="site-footer-inner"><span>Nothing goes live until you approve it.</span><span class="as-tag">Built with Launch &amp; Own</span></div></footer></body></html>',
  { status, headers: PAGE_HEADERS });
const redirect = location => new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

function failure(error) {
  if (error instanceof ImportedEditError) {
    if (error.code === 'ambiguous_pages') return page('Choose a page', '<p>That text is on more than one page: ' + error.paths.map(p => '<code>' + escape(p) + '</code>').join(', ') + '. Go back and enter the page file to change.</p>', 400);
    return page('Nothing was changed', '<p>' + escape(MESSAGES[error.code] || 'The change could not be prepared safely.') + '</p><p><a href="/">Start again</a></p>', 400);
  }
  return page('Nothing was changed', '<p>Something went wrong, and nothing was changed. Try again later.</p>', 502);
}

export function siteConfig(env) {
  const repositoryId = Number(env.WEBSITE_REPO_ID);
  if (!/^[A-Za-z0-9_.-]+$/.test(env.WEBSITE_OWNER || '') || !/^esp-[a-z0-9-]{1,40}$/.test(env.WEBSITE_REPO || '') || !Number.isSafeInteger(repositoryId) || repositoryId < 1
      || !env.GH_APP_ID || !env.GH_INSTALLATION_ID || !env.GH_APP_PRIVATE_KEY) return null;
  return { owner: env.WEBSITE_OWNER, repo: env.WEBSITE_REPO, repositoryId, appId: env.GH_APP_ID, installationId: env.GH_INSTALLATION_ID, privateKeyPem: env.GH_APP_PRIVATE_KEY };
}

/** Fresh read of the live repo with a one-hour token restricted to the website repo. */
async function liveSite(site, { fetchFn, now }) {
  const { token } = await mintInstallationToken({ ...site, fetchFn, now: () => now });
  const revision = await readCurrentRevision({ owner: site.owner, repo: site.repo, token, fetchFn, installationRepositoryId: site.repositoryId });
  const files = revision.files.map(file => ({ path: file.path, bytes: file.bytes }));
  const inspection = await inspectSite(files);
  if (inspection.classification !== 'static' && inspection.classification !== 'static_multipage') {
    throw new ImportedEditError(inspection.classification === 'compiled_bundle' ? 'compiled_bundle' : inspection.classification === 'unsupported' ? 'unsupported' : 'source_project');
  }
  return { token, revision, files, inspection };
}

/** Re-derive the reviewed tree from the current repo; fails closed with stale_base if main moved. */
async function reviewedTree(site, ticket, deps) {
  const live = await liveSite(site, deps);
  if (live.revision.commitSha !== ticket.baseCommitSha || live.revision.repositoryId !== site.repositoryId) throw new ImportedEditError('stale_base');
  if (ticket.mode === 'snapshot') return reviewSnapshot(site, ticket, live);
  const proposal = parseModelOutput(JSON.stringify({ v: 1, requestId: ticket.requestId, repositoryId: site.repositoryId, baseCommitSha: ticket.baseCommitSha, summary: ticket.summary, edits: ticket.edits }));
  const validated = await validateEdits({ baseCommitSha: ticket.baseCommitSha, files: live.files, inspection: live.inspection, proposal, repositoryId: site.repositoryId });
  if (validated.proposalDigest !== ticket.proposalDigest || validated.artifactDigest !== ticket.artifactDigest) throw new ImportedEditError('approval_mismatch');
  return { ...live, validated };
}

async function reviewSnapshot(site, ticket, live) {
  if (!Array.isArray(ticket.snapshot) || !Array.isArray(ticket.edits) || ticket.edits.length < 1
      || ticket.edits.some(edit => edit?.kind !== 'page_snapshot') || !Array.isArray(ticket.changed)
      || ticket.changed.length !== ticket.edits.length || ticket.changed.length !== ticket.snapshot.length) {
    throw new ImportedEditError('approval_mismatch');
  }
  const next = live.files.map(file => ({ path: file.path, bytes: file.bytes }));
  for (const item of ticket.snapshot) {
    if (!item || typeof item.path !== 'string' || typeof item.base64 !== 'string') throw new ImportedEditError('approval_mismatch');
    let bytes;
    try { bytes = base64Decode(item.base64); } catch { throw new ImportedEditError('approval_mismatch'); }
    const existing = next.find(file => file.path === item.path);
    if (existing) existing.bytes = bytes;
    else next.push({ path: item.path, bytes });
  }
  const expectedBlobs = new Map(ticket.changed.filter(row => typeof row.beforeBlobSha === 'string').map(row => [row.path, row.beforeBlobSha]));
  const validated = await validatePageSnapshot({
    baseCommitSha: live.revision.commitSha, files: live.files, inspection: live.inspection,
    repositoryId: site.repositoryId, requestId: ticket.requestId, summary: ticket.summary,
    nextFiles: next, expectedBlobs
  });
  if (validated.proposalDigest !== ticket.proposalDigest || validated.artifactDigest !== ticket.artifactDigest
      || JSON.stringify(validated.changed) !== JSON.stringify(ticket.changed)) throw new ImportedEditError('approval_mismatch');
  return { ...live, validated };
}

async function visualPreview(env, site, request, { sub, csrf, fetchFn, now }) {
  const type = request.headers.get('content-type') || '';
  if (!/^application\/json(?:\s*;|$)/i.test(type)) throw new ImportedEditError('invalid_output');
  const raw = await request.arrayBuffer();
  if (raw.byteLength < 2 || raw.byteLength > 3_000_000) throw new ImportedEditError('limit_exceeded');
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw new ImportedEditError('invalid_output'); }
  if (!body || body.csrf !== csrf || body.id !== 'site') throw new ImportedEditError('invalid_output');
  const page = typeof body.page === 'string' ? body.page : '';
  let html = typeof body.html === 'string' ? body.html : '';
  html = html.replace(/<base\b[^>]*id=(?:"__he_base__"|'__he_base__')[^>]*>/gi, '');
  const images = Array.isArray(body.images) ? body.images : [];
  if (!page || !html || html.length > 1_500_000 || images.length > 8) throw new ImportedEditError('invalid_output');
  const live = await liveSite(site, { fetchFn, now });
  const next = live.files.map(file => ({ path: file.path, bytes: file.path === page ? encodeUtf8(html) : file.bytes }));
  if (!next.some(file => file.path === page)) throw new ImportedEditError('kind_not_allowed');
  for (const image of images) {
    if (!image || typeof image.path !== 'string' || typeof image.base64 !== 'string') throw new ImportedEditError('kind_not_allowed');
    let bytes;
    try { bytes = base64Decode(image.base64); } catch { throw new ImportedEditError('kind_not_allowed'); }
    if (next.some(file => file.path === image.path)) throw new ImportedEditError('kind_not_allowed');
    next.push({ path: image.path, bytes });
  }
  const requestId = crypto.randomUUID();
  const summary = 'Visual editor preview';
  const validated = await validatePageSnapshot({
    baseCommitSha: live.revision.commitSha, files: live.files, inspection: live.inspection,
    repositoryId: site.repositoryId, requestId, summary, nextFiles: next
  });
  const snapshot = validated.changed.map(row => {
    const relative = row.path.slice('public/'.length);
    const file = validated.files.find(item => item.path === relative);
    return { path: relative, base64: base64Encode(file.bytes) };
  });
  const edits = validated.changed.map(row => ({
    kind: 'page_snapshot', path: row.path,
    find: row.added ? 'New file' : 'Current page',
    replace: row.added ? 'New image' : 'Updated in the visual editor'
  }));
  const approvalId = newApprovalId();
  const snapshotDigest = await storeVisualPreview(env.DB, {
    approvalId, expiresAt: Math.floor(now / 1000) + REVIEW_SECONDS, now,
    snapshot: { changed: validated.changed, edits, snapshot }
  });
  const ticket = await sealTicket(env, 'review', sub, {
    mode: 'snapshot', repositoryId: site.repositoryId, baseCommitSha: live.revision.commitSha, requestId, summary,
    proposalDigest: validated.proposalDigest, artifactDigest: validated.artifactDigest, approvalId, snapshotDigest
  }, now);
  const reviewUrl = '/review?ticket=' + encodeURIComponent(ticket);
  if (request.headers.get('accept') === 'application/json') {
    return Response.json({ reviewUrl }, { headers: { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  }
  return redirect(reviewUrl);
}

const modelText = out => typeof out?.response === 'string' ? out.response : out?.response && typeof out.response === 'object' ? JSON.stringify(out.response) : out?.choices?.[0]?.message?.content ?? '';
const outermostObject = raw => { const a = raw.indexOf('{'), b = raw.lastIndexOf('}'); return a >= 0 && b > a ? raw.slice(a, b + 1) : raw; };

async function home(env, site, url, { csrf, owner, fetchFn, now }) {
  const live = await liveSite(site, { fetchFn, now });
  const pages = editablePages(live.inspection);
  const rawPage = url.searchParams.get('page');
  const activePage = typeof rawPage === 'string' && pages.includes(rawPage) ? rawPage : defaultEditorPage(pages);
  const targets = listEditTargets(live.files, live.inspection);
  const picked = pickEditTarget(targets, url.searchParams.get('pick'));
  const iframeSrc = livePreviewUrl('/live/', activePage);
  const ai = env.AI_EDITS === 'on' && env.AI;
  const aiBlock = ai ? assistantPromptMarkup({ csrf, action: '/preview' }) : '';
  const canvas = Boolean(env.ASSETS);
  const body = '<style>' + VISUAL_EDITOR_CSS + (canvas ? ASSISTANT_EDITOR_CSS : '') + '</style>' +
    visualEditorMarkup({
      jobId: 'site', page: activePage, pages, iframeSrc, targets, picked, csrf,
      previewAction: '/preview', editorPath: '/', aiBlock,
      notes: '<p>' + (canvas ? 'Choose Preview in the editor. ' : '') + '<strong>Nothing goes live until you approve it.</strong>' + (owner?.provider === 'github' ? ' <a href="/signout">Sign out</a>' : '') + '</p>',
      canvas
    });
  return page('Change your website', '<div class="card' + (canvas ? ' assistant-editor' : '') + '">' + body + '</div>', 200, { wide: true, omitTitle: true });
}

async function liveFile(site, url, { fetchFn, now }) {
  const relative = url.pathname.startsWith('/live/') ? url.pathname.slice('/live/'.length) : '';
  if (!relative || !structuralPath(relative)) return page('Preview', '<p>That page is not available.</p>', 404);
  const { files } = await liveSite(site, { fetchFn, now });
  const out = previewResponse({ credentialsIncluded: false, files }, '/' + relative);
  return new Response(out.body, {
    status: out.status,
    headers: { ...out.headers, ...scriptFreePreviewHeaders({ frameAncestors: 'self' }) }
  });
}

async function preview(env, site, form, { sub, fetchFn, now }) {
  const deps = { fetchFn, now };
  const live = await liveSite(site, deps);
  const requestId = crypto.randomUUID();
  let summary = 'Owner change', edits, validated;
  if (form.get('mode') === 'ai') {
    if (env.AI_EDITS !== 'on' || !env.AI) throw new ImportedEditError('kind_not_allowed');
    const request = String(form.get('request') || '').trim();
    if (!request || request.length > 1000) throw new ImportedEditError('invalid_output');
    const limit = Number(env.DAILY_NEURON_BUDGET) || DEFAULT_DAILY_NEURONS;
    // Budget is reserved before the call, never after (threat model #9).
    if (!await reserveNeurons(env.DB, AI_REQUEST_NEURONS, { limit, now: () => now })) throw new ImportedEditError('quota_exhausted');
    const built = buildModelRequest({
      baseCommitSha: live.revision.commitSha, instruction: request, requestId, repositoryId: site.repositoryId,
      snippets: retrieveSnippets(live.files, { query: request, maxSnippets: 8, maxBytes: 8192, window: 2000 }),
      capabilities: { files: live.inspection.files.map(f => ({ path: f.path, blobSha: f.blobSha, editable: f.editable, readOnlyReason: f.readOnlyReason })) }
    });
    const out = await env.AI.run(env.AI_MODEL || DEFAULT_AI_MODEL, { messages: [{ role: 'system', content: built.system }, { role: 'user', content: JSON.stringify(built.user) }], max_tokens: 2500, temperature: 0 });
    const proposal = parseModelOutput(outermostObject(modelText(out)));
    if (!Array.isArray(proposal.edits) || proposal.edits.length === 0) throw new ImportedEditError('invalid_output');
    validated = await validateEdits({ baseCommitSha: live.revision.commitSha, files: live.files, inspection: live.inspection, proposal, repositoryId: site.repositoryId });
    // parseModelOutput returns its internal shape ({path without public/, old, new}); store the contract shape.
    edits = proposal.edits.map(e => ({ kind: e.kind, path: 'public/' + e.path, expectedBlobSha: e.expectedBlobSha, find: e.old, replace: e.new }));
    summary = typeof proposal.summary === 'string' ? proposal.summary.slice(0, 200) : summary;
  } else {
    const kind = String(form.get('kind') || ''), find = String(form.get('old') || ''), replace = String(form.get('replacement') || ''), path = String(form.get('path') || '').trim() || null;
    if (!KINDS.has(kind) || !find || !replace || find.length > 500 || replace.length > 500 || (path && path.length > 240)) throw new ImportedEditError('invalid_output');
    const located = await locateTypedEdit({ files: live.files, inspection: live.inspection, revision: { repositoryId: site.repositoryId, commitSha: live.revision.commitSha }, kind, find, replace, path, requestId, summary });
    edits = located.contractEdits; validated = located.validated;
  }
  const ticket = await sealTicket(env, 'review', sub, {
    repositoryId: site.repositoryId, baseCommitSha: live.revision.commitSha, requestId, summary, edits,
    proposalDigest: validated.proposalDigest, artifactDigest: validated.artifactDigest, approvalId: newApprovalId()
  }, now);
  // The review screen and URLs accept tickets up to 6,000 characters; a larger proposal fails clearly here, not as a mismatch later.
  if (ticket.length > 6000) throw new ImportedEditError('limit_exceeded');
  return redirect('/review?ticket=' + encodeURIComponent(ticket));
}

async function review(env, site, url, { sub, csrf, fetchFn, now }) {
  const raw = url.searchParams.get('ticket');
  const ticket = await openReviewTicket(env, sub, raw, now);
  const { validated } = await reviewedTree(site, ticket, { fetchFn, now });
  const screen = editReviewMarkup({
    proposal: { v: 1, summary: ticket.summary, edits: ticket.edits },
    binding: { approvalId: ticket.approvalId, proposalDigest: ticket.proposalDigest, artifactDigest: ticket.artifactDigest, baseCommitSha: ticket.baseCommitSha, expiresAt: ticket.exp },
    approve: { action: '/approve', csrf }, ticket: raw, now
  });
  const links = validated.changed.map(c => c.path.slice('public/'.length)).map(p => '<li><a href="/file?ticket=' + encodeURIComponent(raw) + '&amp;path=' + encodeURIComponent(p) + '" target="_blank" rel="noopener noreferrer">' + escape(p) + '</a></li>').join('');
  return page('Review this change', screen + '<h2>Exact changed files</h2><p>Open the proposed file as it would be published. Scripts are blocked.</p><ul>' + links + '</ul>');
}

async function file(env, site, url, { sub, fetchFn, now }) {
  const ticket = await openReviewTicket(env, sub, url.searchParams.get('ticket'), now);
  const { validated } = await reviewedTree(site, ticket, { fetchFn, now });
  // Fully sandboxed, script-free response from the shared library (same as the hosted "exact changed file" view).
  const out = previewResponse({ credentialsIncluded: false, files: validated.files }, '/' + (url.searchParams.get('path') || ''));
  return new Response(out.body, { status: out.status, headers: out.headers });
}

async function approve(env, site, form, { sub, owner = { provider: 'cloudflare_access', id: sub }, fetchFn, now }) {
  const ticket = await openReviewTicket(env, sub, String(form.get('ticket') || ''), now);
  if (form.get('approvalId') !== ticket.approvalId || form.get('proposalDigest') !== ticket.proposalDigest || form.get('artifactDigest') !== ticket.artifactDigest) throw new ImportedEditError('approval_mismatch');
  const { token, revision, files, validated } = await reviewedTree(site, ticket, { fetchFn, now });
  const preview = await isolatePreview({ files: validated.files, baseCommitSha: revision.commitSha, githubUserId: revision.githubUserId, repositoryId: site.repositoryId, ownerLogin: site.owner });
  const receipt = await bindApproval({
    explicitlyApproved: true, preview, changed: validated.changed, githubUserId: revision.githubUserId, repositoryId: site.repositoryId,
    ownerLogin: site.owner, repository: site.owner + '/' + site.repo, baseCommitSha: ticket.baseCommitSha, proposalDigest: validated.proposalDigest,
    approvalId: ticket.approvalId, expiresAt: ticket.exp, owner
  });
  const proposal = await proposeImportedPullRequest(receipt, { baseFiles: files, nextFiles: validated.files }, { githubToken: token, fetchFn, approvalStore: d1ApprovalStore(env.DB), installation: true });
  if (proposal.live !== false || proposal.merged !== false) throw new ImportedEditError('pull-request-unreadable');
  // Owner decision 2026-11-26: "Approve and publish" merges this exact PR; "Open a pull request instead" leaves it open.
  let mergeNote = null;
  if (form.get('action') !== 'pr') {
    try {
      const pull = await readImportedPullRequest(receipt, { githubToken: token, fetchFn, number: proposal.number, headCommitSha: proposal.headCommitSha, installation: true });
      if (pull.status !== 'pr_open') throw new MergeRefused('merge_blocked');
      await mergeVerifiedPullRequest({ owner: site.owner, repoName: site.repo, number: proposal.number, headCommitSha: proposal.headCommitSha, baseCommitSha: ticket.baseCommitSha },
        { githubToken: token, fetchFn });
    } catch (error) {
      if (!(error instanceof MergeRefused)) throw error;
      mergeNote = error.code; // the PR stays open for the owner
    }
  }
  const status = await sealTicket(env, 'status', sub, { mergeNote,
    receipt: { ownerLogin: receipt.ownerLogin, repository: receipt.repository, owner: receipt.owner, repositoryId: receipt.repositoryId, baseCommitSha: receipt.baseCommitSha, artifactDigest: receipt.artifactDigest },
    number: proposal.number, headCommitSha: proposal.headCommitSha, summary: ticket.summary, edits: ticket.edits, proposalDigest: ticket.proposalDigest
  }, now, STATUS_SECONDS);
  return redirect('/pr?ticket=' + encodeURIComponent(status));
}

async function prStatus(env, site, url, { sub, fetchFn, now }) {
  const ticket = await openTicket(env, 'status', sub, url.searchParams.get('ticket'), now);
  const { token } = await mintInstallationToken({ ...site, fetchFn, now: () => now });
  const out = await readImportedPullRequest(ticket.receipt, { githubToken: token, fetchFn, number: ticket.number, headCommitSha: ticket.headCommitSha, installation: true });
  const details = editReviewMarkup({
    proposal: { v: 1, summary: ticket.summary, edits: ticket.edits },
    binding: { proposalDigest: ticket.proposalDigest, artifactDigest: ticket.receipt.artifactDigest, baseCommitSha: ticket.receipt.baseCommitSha },
    status: out.status, showProgress: false, now
  });
  const editedPage = ticket.edits.find(edit => edit.path.startsWith('public/') && /\.html?$/i.test(edit.path))?.path.slice('public/'.length);
  const editorUrl = editedPage ? '/?page=' + encodeURIComponent(editedPage) : '/';
  const blocked = ticket.mergeNote === 'stale_base' ? 'Your website changed after you approved. '
    : ticket.mergeNote ? 'GitHub did not allow an automatic merge. ' : '';
  const [title, message] = {
    merged: ['Change merged', 'GitHub merged your change. Cloudflare Pages deploys your website from the main branch.'],
    pr_open: ['Pull request open', blocked + 'The pull request is open for you to review and merge in GitHub.'],
    rejected: ['Pull request closed', 'GitHub shows that the pull request was closed before it merged.'],
    failed: ['Pull request changed', 'The pull request changed after approval. You can review it in GitHub.']
  }[out.status];
  return page(title, '<p>' + escape(message) + '</p>' +
    '<p class="as-status-actions"><a class="btn" href="' + escape(editorUrl) + '">Back to editor</a>' +
    '<a class="btn btn-secondary" href="' + escape(out.pullRequest) + '" target="_blank" rel="noopener noreferrer">Open the pull request<span class="lo-sr"> (opens in a new tab)</span></a></p>' +
    '<details><summary>Change details</summary>' + details + '</details>');
}

/** Routes after the Worker has verified the owner (Access or GitHub sign-in) and (for POST) origin + CSRF. Returns null for unknown routes. */
export async function editRoute(request, url, form, env, ctx) {
  const routes = { 'GET /': 1, 'GET /files': 1, 'POST /preview': 1, 'POST /visual-preview': 1, 'GET /review': 1, 'GET /file': 1, 'POST /approve': 1, 'GET /pr': 1 };
  const live = url.pathname.startsWith('/live/') && request.method === 'GET';
  if (!routes[request.method + ' ' + url.pathname] && !live) return null;
  const site = siteConfig(env);
  if (!site) return page('Assistant not set up', '<p>Finish the GitHub setup (App ID, installation, website repository) first. See <code>/status</code>.</p>', 503);
  if (url.pathname === '/') return await home(env, site, url, ctx);
  if (live) return await liveFile(site, url, ctx);
  try {
    if (url.pathname === '/files') {
      const listed = await liveSite(site, ctx);
      return Response.json({ files: listed.files.map(file => file.path).sort() }, { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/preview') return await preview(env, site, form, ctx);
    if (url.pathname === '/visual-preview') return await visualPreview(env, site, request, ctx);
    if (url.pathname === '/review') return await review(env, site, url, ctx);
    if (url.pathname === '/file') return await file(env, site, url, ctx);
    if (url.pathname === '/approve') return await approve(env, site, form, ctx);
    return await prStatus(env, site, url, ctx);
  } catch (error) {
    return failure(error);
  }
}
