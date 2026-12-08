// Gated M3-B hosted Access integration. All provider mutations are explicit
// CSRF-protected POSTs. The write grant is short-lived and never refreshed.
import { assistantResourceNames, prepareAssistantOwnerChallenge, readAssistantOwnerChallenge, applyAccessVars, assertAutomaticAccessTarget } from './assistant-bootstrap.mjs';
import { discoverAssistantAccess, planAssistantAccess, accessPlanDigest, executeApprovedAssistantAccess, verifyApprovedAssistantAccess } from './assistant-access-discovery.mjs';

const HEX = /^[a-f0-9]{64}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const TEAM = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;

// Domain must configure these exact registered scopes; do not guess provider names.
export function automaticAccessScopes(env) {
  if (env.OPTION_ASSISTANT_BOOTSTRAP_ENABLED !== 'true' ||
      env.OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED !== 'true' ||
      env.OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED !== 'true') return [];
  const write = env.CF_ASSISTANT_ACCESS_WRITE_SCOPE;
  const identity = env.CF_ASSISTANT_IDENTITY_READ_SCOPE;
  return typeof write === 'string' && /^access(?:-[a-z0-9]+)*\.write$/.test(write) &&
    typeof identity === 'string' && /^[a-z0-9-]+\.read$/.test(identity) && identity !== 'access.read' && identity !== 'access-org.read'
    ? [write, identity] : [];
}
export function automaticAccessEnabled(env) { return automaticAccessScopes(env).length === 2; }
export function automaticAccessGrantUntil(env, token, now) {
  const scopes = automaticAccessScopes(env);
  if (!scopes.length || typeof token?.scope !== 'string' || !Number.isSafeInteger(token.expires_in) ||
      token.expires_in <= 90 || !Number.isSafeInteger(now)) return 0;
  const granted = new Set(token.scope.trim().split(/\s+/));
  return [...scopes,'access-org.read','access.read'].every(s => granted.has(s))
    ? now + Math.min(token.expires_in, 900) : 0;
}
export function hasAutomaticAccessGrant(env, current, now) {
  return automaticAccessEnabled(env) && Number(current?.cloudflare_assistant_grant) === 1 &&
    Number(current.cloudflare_assistant_access_until) > now + 90 &&
    Number(current.cloudflare_token_expires_at) > now + 90;
}

export function createAccessAutomationStore(env, current, state) {
  const args = [state.jobId, current.github_user_id, current.cloudflare_account_id, state.runId];
  const where = 'job_id=? AND github_user_id=? AND cloudflare_account_id=? AND run_id=?';
  const clock = () => Math.floor(Date.now()/1000);
  return {
    read: () => env.DB.prepare('SELECT * FROM onboarding_assistant_access_automation WHERE '+where).bind(...args).first(),
    async claim(digest) {
      if (!HEX.test(digest)) return false;
      const r = await env.DB.prepare(
        "INSERT INTO onboarding_assistant_access_automation (job_id,github_user_id,cloudflare_account_id,run_id,digest,status,updated_at) " +
        "SELECT job_id,github_user_id,cloudflare_account_id,run_id,?,'creating',? FROM onboarding_assistant_bootstrap WHERE "+
        where+" AND step='access' AND EXISTS (SELECT 1 FROM onboarding_sessions WHERE id_hash=? AND github_user_id=? AND cloudflare_account_id=? AND authorization_epoch=? AND cloudflare_assistant_grant=1 AND cloudflare_assistant_access_until>? AND cloudflare_token_expires_at>? AND expires_at>?) ON CONFLICT(job_id) DO NOTHING"
      ).bind(digest,clock(),...args,current.hash,current.github_user_id,current.cloudflare_account_id,current.authorization_epoch,clock()+90,clock()+90,clock()).run();
      return r?.meta?.changes === 1;
    },
    async receipt(digest, {appId,status,teamDomain,aud}) {
      if (!HEX.test(digest)||!ID.test(appId||'')) return false;
      const before=status==='created_unverified'?'creating':status==='policy_verified'?'created_unverified':null;
      if (!before || (status==='policy_verified'&&(!TEAM.test(teamDomain||'')||!HEX.test(aud||'')))) return false;
      const r=await env.DB.prepare("UPDATE onboarding_assistant_access_automation SET status=?,app_id=?,team_domain=?,aud=?,updated_at=? WHERE "+where+
        " AND digest=? AND status=? AND (app_id IS NULL OR app_id=?)")
        .bind(status,appId,teamDomain||null,aud||null,clock(),...args,digest,before,appId).run();
      return r?.meta?.changes===1;
    },
    async transition(from,to,{challenge=null,expiresAt=null,expectedChallenge=null}={}) {
      const allowed=new Set(['creating:needs_reconciliation','created_unverified:needs_reconciliation',
        'policy_verified:identity_preparing','identity_pending:identity_preparing',
        'identity_preparing:identity_pending','identity_preparing:needs_reconciliation',
        'identity_pending:identity_finalizing','identity_finalizing:complete','identity_finalizing:needs_reconciliation']);
      if(!allowed.has(from+':'+to)) return false;
      if(to==='identity_preparing'&&(!HEX.test(challenge||'')||!Number.isSafeInteger(expiresAt)))return false;
      const needsGrant=['identity_preparing','identity_finalizing'].includes(to);
      if(from==='identity_pending'&&(!HEX.test(expectedChallenge||'')))return false;
      const proofFence=from==='identity_pending'?" AND challenge=? AND expires_at"+(to==='identity_finalizing'?'>?':'<=?'):"";
      const proofArgs=from==='identity_pending'?[expectedChallenge,clock()]:[];
      const fence=needsGrant?" AND EXISTS (SELECT 1 FROM onboarding_sessions WHERE id_hash=? AND github_user_id=? AND cloudflare_account_id=? AND authorization_epoch=? AND cloudflare_assistant_grant=1 AND cloudflare_assistant_access_until>? AND cloudflare_token_expires_at>? AND expires_at>?)":"";
      const grantArgs=needsGrant?[current.hash,current.github_user_id,current.cloudflare_account_id,current.authorization_epoch,clock()+90,clock()+90,clock()]:[];
      const r=await env.DB.prepare("UPDATE onboarding_assistant_access_automation SET status=?,challenge=COALESCE(?,challenge),expires_at=COALESCE(?,expires_at),updated_at=? WHERE "+where+" AND status=?"+fence+proofFence)
        .bind(to,challenge,expiresAt,clock(),...args,from,...grantArgs,...proofArgs).run();
      return r?.meta?.changes===1;
    }
  };
}

async function ownerEmail(token,fetchFn) {
  const response=await fetchFn('https://api.cloudflare.com/client/v4/user',{method:'GET',redirect:'manual',headers:{authorization:'Bearer '+token,accept:'application/json'}});
  const body=await response.json().catch(()=>null);
  const email=body?.result?.email;
  if(!response.ok||body?.success!==true||!ID.test(body?.result?.id||'')||body.result.suspended===true||
    typeof email!=='string'||email.length>254||!EMAIL.test(email))throw Error('access_owner_identity_unavailable');
  return email.toLowerCase();
}
function targetFor(job,current,state) {
  const names=assistantResourceNames(job.site_slug);
  if(state.jobId!==job.id||state.siteSlug!==job.site_slug||state.cloudflareAccountId!==current.cloudflare_account_id||
    Number(state.githubUserId)!==Number(current.github_user_id)||state.workerName!==names.worker||
    !state.createdThisRun?.some(r=>r.id==='worker'&&r.name===names.worker)||
    !state.createdThisRun?.some(r=>r.id==='d1'&&r.name===names.d1&&r.databaseId===state.d1Id))
    throw Error('access_target_needs_reconciliation');
  const u=new URL(state.workerOrigin);
  if(u.origin!==state.workerOrigin||u.protocol!=='https:'||!u.hostname.startsWith(names.worker+'.')||!u.hostname.endsWith('.workers.dev'))
    throw Error('access_target_needs_reconciliation');
  return {accountId:current.cloudflare_account_id,workerId:names.worker,origin:u.origin};
}

export function createAutomaticAccessFlow({
  makeLedger=createAccessAutomationStore, readIdentity=ownerEmail, discover=discoverAssistantAccess,
  execute=executeApprovedAssistantAccess, verifyPolicy=verifyApprovedAssistantAccess, assertTarget=assertAutomaticAccessTarget,
  prepare=prepareAssistantOwnerChallenge, readProof=readAssistantOwnerChallenge, finalize=applyAccessVars,
  fetchFn=fetch, clock=()=>Math.floor(Date.now()/1000)
}={}) {
  async function review({job,current,state,token}) {
    const target=targetFor(job,current,state);
    await assertTarget({state,job,cloudflareToken:token,fetchFn});
    const email=await readIdentity(token,fetchFn);
    const discovery=await discover({...target,token,fetchFn});
    const plan=planAssistantAccess({...target,ownerEmail:email,discovery});
    if(plan.status!=='review_required')return {status:discovery.status};
    return {status:'review_required',email,plan,digest:await accessPlanDigest(plan)};
  }
  async function reverify({job,current,state,token,row}) {
    const target=targetFor(job,current,state);
    const email=await readIdentity(token,fetchFn);
    const found=await discover({...target,token,fetchFn});
    const plan=planAssistantAccess({...target,ownerEmail:email,discovery:{...found,status:'no_exact_app'}});
    if(found.status!=='existing_app'||found.appId!==row.app_id||found.aud!==row.aud||found.teamDomain!==row.team_domain||
       plan.status!=='review_required'||await accessPlanDigest(plan)!==row.digest)return null;
    const verified=await verifyPolicy({...target,ownerEmail:email,token,appId:row.app_id,plan,fetchFn});
    return verified?.aud===row.aud?email:null;
  }
  return {
    async page({env,job,current,state,token}) {
      const ledger=makeLedger(env,current,state);
      const row=await ledger.read();
      if(row)return {status:row.status,expiresAt:row.expires_at};
      return review({job,current,state,token});
    },
    async approve({env,job,current,state,token,digest}) {
      const ledger=makeLedger(env,current,state);
      const reviewed=await review({job,current,state,token});
      if(reviewed.status!=='review_required'||reviewed.digest!==digest)return 'approval_required';
      const target=targetFor(job,current,state);
      const out=await execute({...target,ownerEmail:reviewed.email,token,approvedDigest:digest,fetchFn,
        claimApproval:async a=>a.digest===digest&&await ledger.claim(digest),
        recordReceipt:r=>ledger.receipt(digest,r)});
      if(out.status==='needs_reconciliation'){
        await ledger.transition('creating','needs_reconciliation');
        await ledger.transition('created_unverified','needs_reconciliation');
      }
      return out.status;
    },
    async beginIdentity({env,job,current,state,token}) {
      targetFor(job,current,state);
      const ledger=makeLedger(env,current,state);
      const row=await ledger.read();
      if(!row||!['policy_verified','identity_pending'].includes(row.status))return 'approval_required';
      if(row.status==='identity_pending'&&row.expires_at>clock())return 'identity_pending';
      const email=await reverify({job,current,state,token,row});
      if(!email)return 'needs_reconciliation';
      await assertTarget({state,job,cloudflareToken:token,fetchFn});
      const bytes=crypto.getRandomValues(new Uint8Array(32));
      const challenge=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
      const expiresAt=clock()+600;
      if(!await ledger.transition(row.status,'identity_preparing',{challenge,expiresAt,expectedChallenge:row.challenge}))return 'approval_required';
      try {
        await prepare({state,job,cloudflareToken:token,teamDomain:row.team_domain,aud:row.aud,ownerEmail:email,challenge,expiresAt,fetchFn});
        if(!await ledger.transition('identity_preparing','identity_pending'))return 'needs_reconciliation';
        return 'identity_pending';
      }catch{await ledger.transition('identity_preparing','needs_reconciliation');return 'needs_reconciliation';}
    },
    async finishIdentity({env,job,current,state,token,advance}) {
      targetFor(job,current,state);
      const ledger=makeLedger(env,current,state);
      const row=await ledger.read();
      if(!row||row.status!=='identity_pending'||row.expires_at<=clock())return 'identity_expired';
      const email=await reverify({job,current,state,token,row});
      if(!email)return 'needs_reconciliation';
      const sub=await readProof({state,job,cloudflareToken:token,challenge:row.challenge,expiresAt:row.expires_at,ownerEmail:email,teamDomain:row.team_domain,aud:row.aud,fetchFn});
      if(!sub)return 'identity_pending';
      if(!await ledger.transition('identity_pending','identity_finalizing',{expectedChallenge:row.challenge}))return 'approval_required';
      try{
        await finalize({accountId:current.cloudflare_account_id,workerName:state.workerName,d1Id:state.d1Id,
          cloudflareToken:token,teamDomain:row.team_domain,aud:row.aud,ownerSub:sub,origin:state.workerOrigin,
          upstreamSha:state.upstreamSha,websiteRepo:job.github_login+'/esp-'+job.site_slug,fetchFn});
        if(!await ledger.transition('identity_finalizing','complete'))return 'needs_reconciliation';
        if(!await advance())return 'needs_reconciliation';
        return 'complete';
      }catch{await ledger.transition('identity_finalizing','needs_reconciliation');return 'needs_reconciliation';}
    }
  };
}
