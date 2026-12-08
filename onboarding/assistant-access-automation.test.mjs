import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { automaticAccessScopes, automaticAccessGrantUntil, hasAutomaticAccessGrant, createAccessAutomationStore, createAutomaticAccessFlow } from './assistant-access-automation.mjs';
import { assistantResourceNames } from './assistant-bootstrap.mjs';
import { assistantScopesGranted, createAssistantSetupRoutes } from './assistant-setup.mjs';
import { ASSISTANT_BOOTSTRAP_WORKER_SOURCE } from './assistant-bootstrap-worker-source.mjs';
import { cloudflareScopes } from './worker.mjs';

const env = {
  OPTION_ASSISTANT_BOOTSTRAP_ENABLED:'true', OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED:'true',
  OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED:'true',
  CF_ASSISTANT_ACCESS_WRITE_SCOPE:'access.write', CF_ASSISTANT_IDENTITY_READ_SCOPE:'user-details.read',
  CF_ASSISTANT_SCOPES:'d1.write workers-scripts.admin', CF_SCOPES:'account-settings.read'
};
const now = Math.floor(Date.now()/1000);
const account = 'a'.repeat(32), id = '11111111-1111-1111-1111-111111111111';
const d1Id = '22222222-2222-2222-2222-222222222222';
const job = {id,status:'live',repository_id:42,site_slug:'site',github_login:'ada'};
const names=assistantResourceNames('site');
const current={github_user_id:1,cloudflare_account_id:account,cloudflare_assistant_grant:1,
  cloudflare_assistant_access_until:now+600,cloudflare_token_expires_at:now+600,authorization_epoch:4,hash:'session',csrf:'csrf'};
const state={jobId:id,siteSlug:'site',githubUserId:1,cloudflareAccountId:account,runId:'run-1',step:'access',
  workerName:names.worker,d1Id,workerOrigin:'https://'+names.worker+'.acct.workers.dev',upstreamSha:'d'.repeat(40),
  createdThisRun:[{id:'worker',name:names.worker},{id:'d1',name:names.d1,databaseId:d1Id}]};

test('automatic Access scopes are opt-in and require explicit expiring provider grant',()=>{
  const scope='access.write user-details.read access-org.read access.read d1.write workers-scripts.admin';
  assert.deepEqual(automaticAccessScopes({...env,OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED:'false'}),[]);
  assert.deepEqual(cloudflareScopes(env),['account-settings.read']);
  assert.ok(cloudflareScopes(env,{assistant:true}).includes('access.write'));
  assert.equal(assistantScopesGranted(env,undefined),false);
  assert.equal(assistantScopesGranted(env,scope),true);
  assert.equal(automaticAccessGrantUntil(env,{scope,expires_in:3600},now),now+900);
  assert.equal(automaticAccessGrantUntil(env,{scope:'access.read',expires_in:3600},now),0);
  assert.equal(automaticAccessGrantUntil(env,{scope},now),0);
  assert.equal(hasAutomaticAccessGrant(env,current,now),true);
  assert.equal(hasAutomaticAccessGrant(env,{...current,cloudflare_assistant_access_until:now+89},now),false);
  assert.equal(hasAutomaticAccessGrant(env,{...current,cloudflare_token_expires_at:now+89},now),false);
});

test('durable ledger rejects wrong owner/run, duplicate approval and stale authorization epoch',async()=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE onboarding_sessions(id_hash TEXT PRIMARY KEY,github_user_id INTEGER,cloudflare_account_id TEXT,authorization_epoch INTEGER,cloudflare_token_expires_at INTEGER,expires_at INTEGER,cloudflare_assistant_grant INTEGER); CREATE TABLE onboarding_assistant_bootstrap(job_id TEXT PRIMARY KEY,github_user_id INTEGER,cloudflare_account_id TEXT,run_id TEXT,step TEXT)');
  sql.exec(readFileSync(new URL('./migrations/0017_assistant_access_automation.sql',import.meta.url),'utf8'));
  sql.prepare('INSERT INTO onboarding_sessions VALUES (?,?,?,?,?,?,?,?)').run(current.hash,1,account,4,now+600,now+600,1,now+600);
  sql.prepare('INSERT INTO onboarding_assistant_bootstrap VALUES (?,?,?,?,?)').run(id,1,account,state.runId,'access');
  const e={DB:{prepare:q=>({bind:(...p)=>({first:async()=>sql.prepare(q).get(...p)||null,run:async()=>({meta:{changes:Number(sql.prepare(q).run(...p).changes)}})})})}};
  const digest='f'.repeat(64), ledger=createAccessAutomationStore(e,current,state);
  assert.equal(await createAccessAutomationStore(e,{...current,github_user_id:2},state).claim(digest),false);
  assert.equal(await createAccessAutomationStore(e,current,{...state,runId:'wrong'}).claim(digest),false);
  assert.equal(await ledger.claim(digest),true);
  assert.equal(await ledger.claim(digest),false);
  assert.equal(await ledger.receipt(digest,{appId:'app',status:'policy_verified',aud:'b'.repeat(64),teamDomain:'team.cloudflareaccess.com'}),false);
  assert.equal(await ledger.receipt(digest,{appId:'app',status:'created_unverified'}),true);
  assert.equal(await ledger.receipt(digest,{appId:'app',status:'policy_verified',aud:'b'.repeat(64),teamDomain:'team.cloudflareaccess.com'}),true);
  sql.prepare('UPDATE onboarding_sessions SET authorization_epoch=5').run();
  assert.equal(await ledger.transition('policy_verified','identity_preparing',{challenge:'c'.repeat(64),expiresAt:now+300}),false);
  const refreshed=createAccessAutomationStore(e,{...current,authorization_epoch:5},state);
  assert.equal(await refreshed.transition('policy_verified','identity_preparing',{challenge:'c'.repeat(64),expiresAt:now+300}),true);
  assert.equal(await refreshed.transition('policy_verified','identity_preparing',{challenge:'d'.repeat(64),expiresAt:now+300}),false);
  assert.equal((await ledger.read()).challenge,'c'.repeat(64));
  assert.equal(await refreshed.transition('identity_preparing','identity_pending'),true);
  assert.equal(await refreshed.transition('identity_pending','identity_finalizing',{expectedChallenge:'d'.repeat(64)}),false);
  assert.equal(await refreshed.transition('identity_pending','identity_preparing',{challenge:'d'.repeat(64),expiresAt:now+400,expectedChallenge:'c'.repeat(64)}),false);
  assert.equal(await refreshed.transition('identity_pending','identity_finalizing',{expectedChallenge:'c'.repeat(64)}),true);
  sql.close();
});

test('owner-only Access flow checks exact plan, blocks missing proof and never advances early',async()=>{
  let row=null, existing=false, proof=null, policyOk=true, advanced=false;
  const calls=[];
  const teamDomain='team.cloudflareaccess.com', aud='b'.repeat(64), appId='app';
  const ledger={
    read:async()=>row,
    claim:async digest=>{if(row)return false;row={digest,status:'creating'};return true;},
    receipt:async(digest,r)=>{if(row.digest!==digest)return false;row={...row,status:r.status,app_id:r.appId,team_domain:r.teamDomain,aud:r.aud};return true;},
    transition:async(from,to,extra={})=>{if(row?.status!==from)return false;row={...row,status:to,...(extra.challenge?{challenge:extra.challenge,expires_at:extra.expiresAt}:{})};return true;}
  };
  const flow=createAutomaticAccessFlow({
    clock:()=>now,makeLedger:()=>ledger,assertTarget:async()=>{},readIdentity:async()=> 'owner@example.com',
    discover:async t=>({status:existing?'existing_app':'no_exact_app',teamDomain,target:{accountId:t.accountId,workerId:t.workerId,hostname:new URL(t.origin).hostname},...(existing?{appId,aud}:{})}),
    execute:async({approvedDigest,claimApproval,recordReceipt})=>{
      if(!await claimApproval({digest:approvedDigest}))return {status:'approval_required'};
      calls.push('create');existing=true;
      await recordReceipt({digest:approvedDigest,appId,status:'created_unverified'});
      await recordReceipt({digest:approvedDigest,appId,status:'policy_verified',aud,teamDomain});
      return {status:'policy_verified'};
    },
    verifyPolicy:async()=>policyOk?{aud}:null,
    prepare:async()=>{calls.push('prepare');},
    readProof:async a=>{assert.equal(a.ownerEmail,'owner@example.com');assert.equal(a.aud,aud);return proof;},
    finalize:async a=>{calls.push('finalize');assert.equal(a.ownerSub,'verified-sub');}
  });
  const args={env,job,current,state,token:'fake'};
  const reviewed=await flow.page(args);
  assert.equal(reviewed.status,'review_required');
  assert.equal(await flow.approve({...args,digest:'f'.repeat(64)}),'approval_required');
  assert.equal(await flow.approve({...args,digest:reviewed.digest}),'policy_verified');
  assert.equal(await flow.approve({...args,digest:reviewed.digest}),'approval_required');
  assert.equal(await flow.beginIdentity(args),'identity_pending');
  const advance=async()=>{advanced=true;return true;};
  assert.equal(await flow.finishIdentity({...args,advance}),'identity_pending');
  assert.equal(advanced,false);
  proof='verified-sub';policyOk=false;
  assert.equal(await flow.finishIdentity({...args,advance}),'needs_reconciliation');
  assert.equal(advanced,false);
  policyOk=true;
  assert.equal(await flow.finishIdentity({...args,advance}),'complete');
  assert.equal(advanced,true);
  assert.deepEqual(calls,['create','prepare','finalize']);
  await assert.rejects(flow.approve({...args,current:{...current,cloudflare_account_id:'c'.repeat(32)},digest:reviewed.digest}),/access_target/);
});

test('gated wizard renders no manual Access IDs and rejects injected fields',async()=>{
  const calls=[];
  const routes=createAssistantSetupRoutes({view:(title,html)=>({title,html}),fail:(message,status=400)=>({message,status}),
    escape:String,button:(path,label,csrf,extra)=>'<form>'+extra+'<button>'+label+'</button></form>',
    assertCsrf:()=>{},formData:async r=>new URLSearchParams(await r.text()),now:()=>now,redirect:location=>({location}),
    readOwnedJob:async()=>job,makeStore:()=>({read:async()=>state,advance:async()=>true}),freshToken:async()=> 'fake',
    automaticAccess:{page:async()=>({status:'review_required',email:'owner@example.com',digest:'b'.repeat(64)}),
      approve:async()=>{calls.push('approve');return 'policy_verified';}}
  });
  const url='https://onboard.example/assistant-setup?id='+id;
  const page=await routes.page(env,current,new Request(url));
  assert.match(page.html,/Approve private Access setup/);
  assert.doesNotMatch(page.html,/name="(?:owner_sub|team_domain|aud)"/);
  const post=extra=>new Request('https://onboard.example/assistant-setup/access',{method:'POST',body:new URLSearchParams({id,csrf:'csrf',automatic_action:'approve',digest:'b'.repeat(64),...extra})});
  assert.equal((await routes.access(post({owner_sub:'attacker'}),env,current)).status,400);
  assert.equal((await routes.access(post({}),env,{...current,cloudflare_assistant_access_until:0})).status,403);
  assert.match((await routes.access(post({}),env,current)).location,/assistant-setup/);
  assert.deepEqual(calls,['approve']);
});

test('bootstrap identity confirmation requires signed issuer, audience, owner email, same origin and fresh challenge',async()=>{
  const origin=state.workerOrigin,team='team.cloudflareaccess.com',aud='b'.repeat(64);
  const {publicKey,privateKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk={...await crypto.subtle.exportKey('jwk',publicKey),kid:'key'};
  const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const mint=async patch=>{
    const data=enc({alg:'RS256',kid:'key'})+'.'+enc({iss:'https://'+team,aud:[aud],exp:now+600,sub:'verified-sub',email:'owner@example.com',...patch});
    return data+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,new TextEncoder().encode(data))).toString('base64url');
  };
  let row={expires_at:now+300,owner_sub:null};
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(ASSISTANT_BOOTSTRAP_WORKER_SOURCE).toString('base64'))).default;
  const bindings={ASSISTANT_ORIGIN:origin,ACCESS_TEAM_DOMAIN:team,ACCESS_AUD:aud,SETUP_OWNER_CHALLENGE:'c'.repeat(64),SETUP_OWNER_EMAIL:'owner@example.com',KEK:'d'.repeat(64),
    DB:{prepare:q=>({bind:(...p)=>({first:async()=>row,run:async()=>{row={...row,owner_sub:p[0]};return {meta:{changes:1}};}})})}};
  const original=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({keys:[jwk]});
  try {
    const request=(token,method='GET',headerOrigin=origin)=>new Request(origin+'/setup/verify-owner',{method,headers:{'cf-access-jwt-assertion':token,origin:headerOrigin}});
    assert.equal((await worker.fetch(request(await mint({aud:['wrong']})),bindings)).status,403);
    assert.equal((await worker.fetch(request(await mint({email:'other@example.com'})),bindings)).status,403);
    assert.equal((await worker.fetch(request(await mint({exp:now-1})),bindings)).status,403);
    const token=await mint({});
    assert.equal((await worker.fetch(request(token),bindings)).status,200);
    assert.equal(row.owner_sub,null);
    assert.equal((await worker.fetch(request(token,'POST','https://evil.example'),bindings)).status,403);
    assert.equal((await worker.fetch(request(token,'POST'),bindings)).status,200);
    assert.equal(row.owner_sub,'verified-sub');
    assert.equal((await worker.fetch(request(await mint({sub:'different'}),'POST'),bindings)).status,409);
    row.expires_at=now-1;
    assert.equal((await worker.fetch(request(token,'POST'),bindings)).status,409);
  } finally { globalThis.fetch=original; }
});
