// M3 #239: read-only discovery and exact, review-only Access plan.
// No OAuth scopes are added here. The caller must already have the approved
// account-scoped Access read permissions. No provider mutation is performed.
const ACCOUNT = /^[a-f0-9]{32}$/i;
const TEAM = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;
const AUD = /^[a-f0-9]{64}$/i;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function target({ accountId, workerId, origin }) {
  if (!ACCOUNT.test(accountId || '') || !ID.test(workerId || '')) throw Error('invalid_access_target');
  let u;
  try { u = new URL(origin); } catch { throw Error('invalid_access_target'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port ||
      u.pathname !== '/' || u.search || u.hash ||
      !/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(u.hostname))
    throw Error('invalid_access_target');
  return { accountId, workerId, hostname: u.hostname };
}

async function read(fetchFn, token, url) {
  const res = await fetchFn(url, {
    method: 'GET', redirect: 'manual',
    headers: { authorization: 'Bearer ' + token, accept: 'application/json' }
  });
  if ([401, 403].includes(res.status)) return { status: 'permission_required' };
  if (!res.ok) return { status: 'provider_unavailable' };
  const body = await res.json().catch(() => null);
  if (body?.success !== true || !body.result) return { status: 'provider_unavailable' };
  return { status: 'ok', result: body.result, info: body.result_info };
}

// Exact existing Worker destination only. Never reuse wildcard/all-workers,
// path-specific, multi-destination or public-override policies automatically.
export function reviewAccessApplications(apps, input) {
  const t = target(input);
  if (!Array.isArray(apps)) return { status: 'manual_review' };
  const exact = [];
  let conflict = false;
  for (const app of apps) {
    const destinations = Array.isArray(app?.destinations) ? app.destinations : [];
    const worker = destinations.some(d => d?.type === 'worker' && d.worker_id === t.workerId);
    const broad = destinations.some(d => ['all_workers', 'all_preview_workers'].includes(d?.type));
    const relevantHost = v => typeof v === 'string' &&
      (v.includes('*') || v === t.hostname || v.startsWith(t.hostname + '/'));
    const host = relevantHost(app?.domain) ||
      destinations.some(d => d?.type === 'public' && relevantHost(d.uri)) ||
      (Array.isArray(app?.self_hosted_domains) && app.self_hosted_domains.some(relevantHost));
    if (worker && app.type === 'self_hosted' && destinations.length === 1 &&
        (!destinations[0].overrides || (Array.isArray(destinations[0].overrides) && destinations[0].overrides.length === 0)) &&
        AUD.test(app.aud || '') && ID.test(app.id || '')) {
      exact.push({ appId: app.id, aud: app.aud });
    } else if (worker || broad || host) conflict = true;
  }
  if (conflict || exact.length > 1) return { status: 'manual_review' };
  if (exact.length === 1) return { status: 'existing_app', ...exact[0] };
  return { status: 'no_exact_app' };
}

export async function discoverAssistantAccess({ accountId, workerId, origin, token, fetchFn = fetch }) {
  const t = target({ accountId, workerId, origin });
  if (typeof token !== 'string' || !token) return { status: 'permission_required' };
  const root = 'https://api.cloudflare.com/client/v4/accounts/' + t.accountId + '/access/';
  try {
    const org = await read(fetchFn, token, root + 'organizations');
    if (org.status !== 'ok') return { status: org.status };
    const teamDomain = org.result.auth_domain;
    if (!TEAM.test(teamDomain || '')) return { status: 'manual_review' };
    const apps = [];
    // Bounded complete inventory. Never infer absence from a truncated list.
    for (let page = 1; page <= 10; page++) {
      const out = await read(fetchFn, token, root + 'apps?page=' + page + '&per_page=50');
      if (out.status !== 'ok') return { status: out.status };
      if (!Array.isArray(out.result)) return { status: 'manual_review' };
      apps.push(...out.result);
      const pages = out.info?.total_pages;
      if (Number.isInteger(pages) && pages >= 0 && page >= pages ||
          pages == null && out.result.length < 50) {
        return { ...reviewAccessApplications(apps, tWithOrigin(t)), teamDomain, target: t };
      }
    }
    return { status: 'manual_review' };
  } catch { return { status: 'provider_unavailable' }; }
}
function tWithOrigin(t) { return { ...t, origin: 'https://' + t.hostname }; }

// Plan only; an exact owner approval, Domain-authorized write grant, fresh
// discovery, and provider readback must precede any future mutation.
export function planAssistantAccess({ accountId, workerId, origin, ownerEmail, discovery }) {
  const t = target({ accountId, workerId, origin });
  if (!EMAIL.test(ownerEmail || '') || ownerEmail.length > 254) throw Error('invalid_owner_email');
  if (discovery?.status !== 'no_exact_app' || !TEAM.test(discovery.teamDomain || '') ||
      discovery.target?.accountId !== t.accountId || discovery.target?.workerId !== t.workerId ||
      discovery.target?.hostname !== t.hostname)
    return { status: 'manual_review', canWrite: false };
  return {
    status: 'review_required', canWrite: false, accountId: t.accountId,
    hostname: t.hostname, teamDomain: discovery.teamDomain,
    application: { name: 'Launch & Own Assistant (' + t.workerId + ')',
      type: 'self_hosted', session_duration: '24h',
      destinations: [{ type: 'worker', worker_id: t.workerId }] },
    policy: { name: 'Owner only', decision: 'allow', include: [{ email: { email: ownerEmail } }], exclude: [], require: [] }
  };
}
