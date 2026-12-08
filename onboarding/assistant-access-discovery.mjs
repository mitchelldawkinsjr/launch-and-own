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
  if (!u.hostname.startsWith(workerId+'.') || u.protocol !== 'https:' || u.username || u.password || u.port ||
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
    policy: { name: 'Owner only', decision: 'allow', precedence: 1, include: [{ email: { email: ownerEmail } }], exclude: [], require: [] }
  };
}


// The digest is a review binding, not authorization. A trusted caller must
// atomically claim a live, owner/account/target-bound approval in its durable
// ledger AND verify Domain-authorized temporary write permission.
export async function accessPlanDigest(plan) {
  if (plan?.status !== 'review_required' || plan.canWrite !== false) throw Error('access_plan_invalid');
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(plan)));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function ownerOnlyPolicy(p,email) {
  return p?.decision==='allow' && p.name==='Owner only' && p.precedence===1 &&
    Array.isArray(p.include) && p.include.length===1 &&
    Object.keys(p.include[0]||{}).length===1 &&
    p.include[0]?.email?.email===email &&
    (!p.exclude || Array.isArray(p.exclude)&&p.exclude.length===0) &&
    (!p.require || Array.isArray(p.require)&&p.require.length===0);
}

// No live call is made by the development/test harness. This function is not
// wired to a route. Never invoke it with a raw browser-supplied approval.
export async function executeApprovedAssistantAccess({
  accountId,workerId,origin,ownerEmail,token,approvedDigest,
  claimApproval,recordReceipt,fetchFn=fetch
}) {
  const t=target({accountId,workerId,origin});
  if(!/^[a-f0-9]{64}$/.test(approvedDigest||'') ||
     typeof claimApproval!=='function'||typeof recordReceipt!=='function')
    return {status:'approval_required'};
  const discovered=await discoverAssistantAccess({accountId,workerId,origin,token,fetchFn});
  if(discovered.status!=='no_exact_app') return {status:discovered.status==='existing_app'?'manual_review':discovered.status};
  const plan=planAssistantAccess({accountId,workerId,origin,ownerEmail,discovery:discovered});
  if(plan.status!=='review_required'||await accessPlanDigest(plan)!==approvedDigest)
    return {status:'approval_required'};
  if(!await claimApproval({digest:approvedDigest,target:t,plan})) return {status:'approval_required'};
  // The one-shot claim is consumed before the POST. Any failure or ambiguity
  // needs reconciliation, not another create attempt. No existing app is edited.
  const root='https://api.cloudflare.com/client/v4/accounts/'+accountId+'/access/apps';
  try {
    const response=await fetchFn(root,{
      method:'POST',redirect:'manual',
      headers:{authorization:'Bearer '+token,accept:'application/json','content-type':'application/json'},
      body:JSON.stringify({...plan.application,policies:[plan.policy]})
    });
    if(!response.ok) return {status:'needs_reconciliation'};
    const data=await response.json();
    const id=data?.result?.id;
    if(data?.success!==true||!ID.test(id||'')) return {status:'needs_reconciliation'};
    // Save only non-secret identity immediately; a failed readback must not
    // make an already-created resource disappear from the reconciliation ledger.
    if(!await recordReceipt({digest:approvedDigest,target:t,appId:id,status:'created_unverified'}))
      return {status:'needs_reconciliation'};
    const verified=await verifyApprovedAssistantAccess({accountId,workerId,origin,ownerEmail,token,appId:id,plan,fetchFn});
    if(!verified)return {status:'needs_reconciliation'};
    if(!await recordReceipt({digest:approvedDigest,target:t,appId:id,status:'policy_verified',teamDomain:discovered.teamDomain,aud:verified.aud}))
      return {status:'needs_reconciliation'};
    // This does not establish an authenticated owner subject or runtime login.
    return {status:'policy_verified',appId:id,aud:verified.aud,teamDomain:discovered.teamDomain};
  } catch { return {status:'needs_reconciliation'}; }
}

export async function verifyApprovedAssistantAccess({accountId,workerId,origin,ownerEmail,token,appId,plan,fetchFn=fetch}) {
  target({accountId,workerId,origin});
  if(!ID.test(appId||'')||plan?.status!=='review_required')return null;
  const root='https://api.cloudflare.com/client/v4/accounts/'+accountId+'/access/apps';
  const app=await read(fetchFn,token,root+'/'+appId);
  const policies=await read(fetchFn,token,root+'/'+appId+'/policies?page=1&per_page=50');
  const exact=app.status==='ok'&&reviewAccessApplications([app.result],{accountId,workerId,origin});
  if(!exact||exact.status!=='existing_app'||exact.appId!==appId||
    app.result.name!==plan.application.name||app.result.session_duration!=='24h'||
    policies.status!=='ok'||!Array.isArray(policies.result)||policies.result.length!==1||
    (policies.info?.total_count!=null&&policies.info.total_count!==1)||
    (policies.info?.total_pages!=null&&policies.info.total_pages>1)||
    !ownerOnlyPolicy(policies.result[0],ownerEmail))return null;
  return exact;
}
