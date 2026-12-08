import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assistantScopes, assistantScopesGranted, toolkitAssistantCta, assistantInstallRepoId, finishAssistantInstall, createAssistantSetupRoutes
} from './assistant-setup.mjs';
import {
  assistantBootstrapEnabled, createAssistantBootstrapStore
} from './assistant-bootstrap-store.mjs';
import {
  accessGuideMarkup, assistantResourceNames, consentMarkup, createAssistantResources,
  githubAppGuideMarkup, installGuideMarkup, manifestReleaseMatches, verifyAssistantHealth
} from './assistant-bootstrap.mjs';
import { ASSISTANT_BOOTSTRAP_WORKER_SOURCE } from './assistant-bootstrap-worker-source.mjs';
import { cloudflareScopes } from './worker.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

test('assistant scopes never join sign-in; only purpose=assistant when flag on', () => {
  const env = {
    CF_SCOPES: 'account-settings.read page.write',
    CF_ASSISTANT_SCOPES: 'd1.write workers-scripts.admin ai.write bad_scope',
    OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true'
  };
  assert.deepEqual(cloudflareScopes(env), ['account-settings.read', 'page.write']);
  assert.deepEqual(cloudflareScopes(env, { assistant: true }),
    ['account-settings.read', 'page.write', 'd1.write', 'workers-scripts.admin', 'ai.write']);
  assert.deepEqual(assistantScopes({ ...env, OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'false' }), []);
  assert.equal(assistantScopesGranted(env, 'account-settings.read page.write d1.write workers-scripts.admin ai.write'), true);
  assert.equal(assistantScopesGranted(env, 'd1.write'), false);
});

test('access guide links use the customer Cloudflare account', () => {
  const account = '46f8dacc1ed685e0ef54f0f192639b21';
  const html = accessGuideMarkup({
    siteSlug: 'wellness-with-bre-v2',
    origin: 'https://lo-assistant-wellness-with-bre-v2.example.workers.dev',
    accountId: account
  });
  assert.match(html, new RegExp('/' + account + '/one/settings'));
  assert.match(html, new RegExp('/' + account + '/one/access-controls/apps'));
  assert.match(html, /Self-hosted and private/);
  assert.match(html, /Include → <strong>Emails<\/strong>/);
  assert.match(html, /Action <strong>Allow<\/strong>/);
});

test('github app guide links to New GitHub App', () => {
  const origin = 'https://lo-assistant-wellness-with-bre-v2.example.workers.dev';
  const html = githubAppGuideMarkup({ appSlug: 'wellness-with-bre-v2-assistant', origin });
  assert.match(html, /https:\/\/github\.com\/settings\/apps\/new/);
  assert.match(html, /wellness-with-bre-v2-assistant/);
  assert.match(html, /Generate a private key/);
  assert.match(html, /lo-assistant-wellness-with-bre-v2\.example\.workers\.dev/);
  assert.match(html, /Redirect URI:<\/strong> leave empty/);
  assert.match(html, /uncheck <strong>Active<\/strong>/);
});

test('toolkit CTA only when flag on and site verified', () => {
  const escape = s => s;
  assert.equal(toolkitAssistantCta({
    jobId: 'job_1', verified: true, env: { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'false' }, escape
  }), '');
  assert.equal(toolkitAssistantCta({
    jobId: 'job_1', verified: false, env: { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true' }, escape
  }), '');
  const html = toolkitAssistantCta({
    jobId: '11111111-1111-1111-1111-111111111111', verified: true,
    env: { OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true' }, escape
  });
  assert.match(html, /Set up private assistant/);
  assert.match(html, /Owner \/ invite beta/);
  assert.doesNotMatch(html, /available for everyone/i);
});

test('bootstrap store keeps non-secret state only', async () => {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of [
    '0001_initial.sql', '0002_token_rotation.sql', '0003_launch_receipts.sql',
    '0004_launch_jobs.sql', '0014_forms_incremental_consent.sql', '0015_assistant_bootstrap.sql', '0016_assistant_manifest_handoff.sql'
  ]) {
    sqlite.exec(readFileSync(new URL('./migrations/' + name, import.meta.url), 'utf8'));
  }
  const jobId = '22222222-2222-2222-2222-222222222222';
  const time = Math.floor(Date.now() / 1000);
  sqlite.prepare(
    `INSERT INTO onboarding_launch_jobs
     (id, github_user_id, github_login, cloudflare_account_id, customer_name, site_slug, plan_json,
      approved_html, approval_digest, status, approved_at, updated_at, expires_at, next_attempt_at,
      repository_id, production_branch, expected_commit_sha, pages_project_id, provisioned_at)
     VALUES (?,?,?,?,?,?,?,?,?,'live',?,?,?,?,?,?,?,?,?)`
  ).run(jobId, 1, 'ada', 'a'.repeat(32), 'Ada', 'ada-site', '{}', '<p>x</p>', 'b'.repeat(64),
    time, time, time + 86400, time, 99, 'main', 'c'.repeat(40), 'proj', time);

  const statements = [];
  const env = {
    OPTION_ASSISTANT_BOOTSTRAP_ENABLED: 'true',
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              async first() {
                const row = sqlite.prepare(sql).get(...args);
                return row || null;
              },
              async run() {
                statements.push({ sql, args });
                const result = sqlite.prepare(sql).run(...args);
                return { success: true, meta: { changes: Number(result.changes) } };
              }
            };
          }
        };
      }
    }
  };
  assert.equal(assistantBootstrapEnabled(env), true);
  const store = createAssistantBootstrapStore(env, {
    github_user_id: 1, cloudflare_account_id: 'a'.repeat(32)
  });
  const started = await store.start({
    jobId, siteSlug: 'ada-site', runId: 'run-1', upstreamSha: 'd'.repeat(40)
  });
  assert.equal(started.step, 'consent');
  const advanced = await store.advance(jobId, {
    step: 'access',
    assistantRepo: 'ada/ada-site-assistant',
    workerName: 'lo-assistant-ada-site',
    d1Id: '11111111-1111-1111-1111-111111111111',
    workerOrigin: 'https://lo-assistant-ada-site.acct.workers.dev',
    createdThisRun: [{ id: 'worker', name: 'lo-assistant-ada-site' }]
  });
  assert.equal(advanced.step, 'access');
  assert.equal(advanced.workerOrigin, 'https://lo-assistant-ada-site.acct.workers.dev');
  const dumped = JSON.stringify(advanced);
  assert.doesNotMatch(dumped, /BEGIN|KEK|private_key|pem/i);
  assert.equal(await store.claimManifestHandoff(jobId,'run-1'),false);
  await store.advance(jobId,{step:'github_app'});
  const other = createAssistantBootstrapStore(env,{github_user_id:2,cloudflare_account_id:'a'.repeat(32)});
  assert.equal(await other.claimManifestHandoff(jobId,'run-1'),false);
  assert.equal(await store.claimManifestHandoff(jobId,'wrong-run'),false);
  assert.equal(await store.claimManifestHandoff(jobId,'run-1'),true);
  assert.equal(await store.claimManifestHandoff(jobId,'run-1'),false);
  assert.equal(await store.finishManifestHandoff(jobId,'wrong-run','deployed'),false);
  assert.equal(await store.finishManifestHandoff(jobId,'run-1','deployed'),true);
  assert.equal((await store.read(jobId)).manifestHandoff,'deployed');
  assert.equal(await store.claimManifestHandoff(jobId,'run-1'),false);
});

test('resource names and consent copy stay honest', () => {
  assert.deepEqual(assistantResourceNames('green-willow'), {
    repo: 'green-willow-assistant',
    worker: 'lo-assistant-green-willow',
    d1: 'lo-assistant-green-willow'
  });
  const html = consentMarkup({
    owner: 'ada', siteSlug: 'green-willow', websiteRepo: 'ada/esp-green-willow'
  });
  assert.match(html, /your<\/strong> accounts/);
  assert.doesNotMatch(html, /free forever/i);
  assert.match(ASSISTANT_BOOTSTRAP_WORKER_SOURCE, /Access not configured/);
  assert.match(ASSISTANT_BOOTSTRAP_WORKER_SOURCE, /Paste that exact value into Your Access sub/);
  assert.match(ASSISTANT_BOOTSTRAP_WORKER_SOURCE, /healthz/);
});

test('createAssistantResources uploads Worker and never returns KEK', async () => {
  const account = 'a'.repeat(32);
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET' });
    if (url === 'https://api.github.com/repos/ada/site-assistant')
      return new Response(null, { status: 404 });
    if (url === 'https://api.github.com/user/repos' && init.method === 'POST')
      return Response.json({ private: true, full_name: 'ada/site-assistant' });
    if (url.includes('/d1/database?name='))
      return Response.json({ success: true, result: [], result_info: { page: 1, total_count: 0, count: 0 } });
    if (url.endsWith('/d1/database') && init.method === 'POST')
      return Response.json({ success: true, result: { uuid: '11111111-1111-1111-1111-111111111111', name: 'lo-assistant-site' } });
    if (url.includes('/d1/database/') && url.endsWith('/query'))
      return Response.json({ success: true, result: [{ success: true }] });
    if (url.endsWith('/workers/subdomain') && (!init.method || init.method === 'GET'))
      return Response.json({ success: true, result: { subdomain: 'acct' } });
    if (url.endsWith('/workers/scripts') && (!init.method || init.method === 'GET'))
      return Response.json({ success: true, result: [] });
    if (url.includes('/workers/scripts/lo-assistant-site') && init.method === 'PUT')
      return Response.json({ success: true, result: { id: 'lo-assistant-site' } });
    if (url.includes('/subdomain') && init.method === 'POST')
      return Response.json({ success: true, result: { enabled: true } });
    if (String(url).endsWith('/healthz'))
      return new Response('ok', { status: 200 });
    return Response.json({ success: true, result: {} });
  };
  const result = await createAssistantResources({
    siteSlug: 'site', ownerLogin: 'ada', websiteRepo: 'ada/esp-site',
    upstreamSha: 'e'.repeat(40), accountId: account,
    cloudflareToken: 'cf', githubToken: 'gh', fetchFn
  });
  assert.equal(result.workerName, 'lo-assistant-site');
  assert.equal(result.workerOrigin, 'https://lo-assistant-site.acct.workers.dev');
  assert.doesNotMatch(JSON.stringify(result), /KEK|BEGIN PRIVATE/i);
  assert.ok(calls.some(c => c.method === 'PUT' && String(c.url).includes('/workers/scripts/')));
});

test('applyAccessVars writes and verifies Access bindings', async () => {
  const { applyAccessVars } = await import('./assistant-bootstrap.mjs');
  const account = 'a'.repeat(32);
  let settings = {
    bindings: [
      { type: 'plain_text', name: 'ASSISTANT_ORIGIN', text: 'https://lo-assistant-site.acct.workers.dev' },
      { type: 'secret_text', name: 'KEK' },
      { type: 'secret_text', name: 'GH_APP_PRIVATE_KEY' }
    ]
  };
  const fetchFn = async (url, init = {}) => {
    if (String(url).endsWith('/settings') && (!init.method || init.method === 'GET'))
      return Response.json({ success: true, result: settings });
    if (String(url).includes('/workers/scripts/') && init.method === 'PUT' && init.body?.get) {
      const meta = JSON.parse(await init.body.get('metadata').text());
      settings = {
        bindings: [
          ...meta.bindings.filter(b => b.type === 'plain_text' || b.type === 'd1' || b.type === 'ai'),
          { type: 'secret_text', name: 'KEK' },
          { type: 'secret_text', name: 'GH_APP_PRIVATE_KEY' }
        ]
      };
      return Response.json({ success: true, result: { id: 'lo-assistant-site' } });
    }
    if (String(url).endsWith('/secrets') && (!init.method || init.method === 'GET'))
      return Response.json({ success: true, result: [{ name: 'KEK' }, { name: 'GH_APP_PRIVATE_KEY' }] });
    return Response.json({ success: true, result: {} });
  };
  await applyAccessVars({
    accountId: account, workerName: 'lo-assistant-site',
    d1Id: '11111111-1111-1111-1111-111111111111', cloudflareToken: 'cf',
    teamDomain: 'https://Team.Example.Cloudflareaccess.com/',
    aud: 'aud-1', ownerSub: 'sub-1',
    origin: 'https://lo-assistant-site.acct.workers.dev/', fetchFn
  });
  const access = settings.bindings.find(b => b.name === 'ACCESS_TEAM_DOMAIN');
  assert.equal(access?.text, 'team.example.cloudflareaccess.com');
});

test('applyGithubInstall keeps Access vars and does not dual-bind installation id', async () => {
  const { applyGithubInstall } = await import('./assistant-bootstrap.mjs');
  const account = 'a'.repeat(32);
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body });
    if (String(url).endsWith('/settings'))
      return Response.json({
        success: true,
        result: {
          bindings: [
            { type: 'plain_text', name: 'ACCESS_TEAM_DOMAIN', text: 'team.cloudflareaccess.com' },
            { type: 'plain_text', name: 'ACCESS_AUD', text: 'aud-1' },
            { type: 'plain_text', name: 'OWNER_SUB', text: 'sub-1' },
            { type: 'secret_text', name: 'KEK' },
            { type: 'secret_text', name: 'GH_APP_PRIVATE_KEY' }
          ]
        }
      });
    if (String(url).includes('/workers/scripts/') && init.method === 'PUT') {
      const meta = JSON.parse(await init.body.get('metadata').text());
      const names = meta.bindings.map(b => b.name + ':' + b.type);
      assert.deepEqual(meta.keep_bindings, ['secret_text']);
      assert.ok(names.includes('GH_INSTALLATION_ID:plain_text'));
      assert.ok(names.includes('ACCESS_AUD:plain_text'));
      assert.ok(!names.includes('GH_INSTALLATION_ID:secret_text'));
      assert.ok(!names.includes('KEK:secret_text'));
      return Response.json({ success: true, result: { id: 'lo-assistant-site' } });
    }
    return Response.json({ success: true, result: {} });
  };
  await applyGithubInstall({
    accountId: account, workerName: 'lo-assistant-site',
    d1Id: '11111111-1111-1111-1111-111111111111', cloudflareToken: 'cf',
    installationId: '99', repoId: '42', appId: '7',
    origin: 'https://lo-assistant-site.acct.workers.dev', fetchFn
  });
  assert.equal(calls.filter(c => String(c.url).includes('/secrets')).length, 0);
});

test('createAssistantResources reuses an existing Worker instead of failing', async () => {
  const account = 'a'.repeat(32);
  let putCount = 0;
  const fetchFn = async (url, init = {}) => {
    if (url === 'https://api.github.com/repos/ada/site-assistant')
      return Response.json({ private: true, full_name: 'ada/site-assistant' });
    if (url.includes('/d1/database?name='))
      return Response.json({
        success: true,
        result: [{ uuid: '11111111-1111-1111-1111-111111111111', name: 'lo-assistant-site' }]
      });
    if (url.includes('/d1/database/') && url.endsWith('/query'))
      return Response.json({ success: true, result: [{ success: true }] });
    if (url.endsWith('/workers/subdomain') && (!init.method || init.method === 'GET'))
      return Response.json({ success: true, result: { subdomain: 'acct' } });
    if (url.endsWith('/workers/scripts') && (!init.method || init.method === 'GET'))
      return Response.json({ success: true, result: [{ id: 'lo-assistant-site' }] });
    if (url.includes('/workers/scripts/lo-assistant-site') && init.method === 'PUT') {
      putCount += 1;
      return Response.json({ success: true, result: { id: 'lo-assistant-site' } });
    }
    if (url.includes('/subdomain') && init.method === 'POST')
      return Response.json({ success: true, result: { enabled: true } });
    if (String(url).endsWith('/healthz'))
      return new Response('ok', { status: 200 });
    return Response.json({ success: true, result: {} });
  };
  const result = await createAssistantResources({
    siteSlug: 'site', ownerLogin: 'ada', websiteRepo: 'ada/esp-site',
    upstreamSha: 'e'.repeat(40), accountId: account,
    cloudflareToken: 'cf', githubToken: 'gh', fetchFn
  });
  assert.equal(result.workerName, 'lo-assistant-site');
  assert.equal(putCount, 0, 'existing Worker is reused, not re-uploaded');
  assert.deepEqual(result.createdThisRun, []);
});


test('assistant install uses verified launch repository id, not client-supplied identity', () => {
  assert.equal(assistantInstallRepoId({ repository_id: 42 }), '42');
  assert.equal(assistantInstallRepoId({ repository_id: '42' }, '42'), '42');
  assert.equal(assistantInstallRepoId({ repository_id: 42 }, '43'), null);
  assert.equal(assistantInstallRepoId({ repository_id: 42 }, ''), null);
  assert.equal(assistantInstallRepoId({ repository_id: 42 }, '042'), null);
  assert.equal(assistantInstallRepoId({ repository_id: 0 }), null);
  assert.equal(assistantInstallRepoId({ repository_id: Number.MAX_SAFE_INTEGER + 1 }), null);
  assert.equal(assistantInstallRepoId({}), null);
  assert.equal(assistantInstallRepoId(null), null);
});

test('install guide asks only for remaining installation id', () => {
  const html = installGuideMarkup({ appSlug: 'ada-assistant', websiteRepo: 'ada/esp-site' });
  assert.match(html, /Only select repositories/);
  assert.match(html, /ada\/esp-site/);
  assert.match(html, /installation ID below/);
  assert.doesNotMatch(html, /repository numeric id below/i);
});


test('combined assistant install persists connection before deployment', async () => {
  const calls = [];
  const result = await finishAssistantInstall({
    connect: async () => { calls.push('connect'); },
    checkpoint: async () => { calls.push('checkpoint'); return true; },
    deploy: async () => { calls.push('deploy'); },
    shouldDeploy: true
  });
  assert.deepEqual(calls, ['connect', 'checkpoint', 'deploy']);
  assert.equal(result.status, 'deployed');
});

test('legacy connect-only flow does not deploy; failed checkpoint prevents deploy', async () => {
  let deployments = 0;
  const options = {connect: async () => {}, checkpoint: async () => true, deploy: async () => { deployments++; }};
  assert.equal((await finishAssistantInstall({...options, shouldDeploy: false})).status, 'connected');
  await assert.rejects(finishAssistantInstall({...options, shouldDeploy: true, checkpoint: async () => null}), /assistant_install_checkpoint_failed/);
  await assert.rejects(finishAssistantInstall({...options, shouldDeploy: true, connect: async () => {throw Error('connection_failed');}}), /connection_failed/);
  assert.equal(deployments, 0);
});

test('deployment failure leaves a recoverable connection checkpoint', async () => {
  let connected = false, checkpointed = false;
  const result = await finishAssistantInstall({
    connect: async () => { connected = true; },
    checkpoint: async () => { checkpointed = connected; return checkpointed; },
    deploy: async () => { throw Error('provider failed'); },
    shouldDeploy: true
  });
  assert.equal(result.status, 'deployment_retry_required');
  assert.equal(checkpointed, true);
});


function installRouteFixture({failDeploy=false, step='install'}={}) {
  const job = {id:'11111111-1111-1111-1111-111111111111',status:'live',repository_id:42,github_login:'ada',site_slug:'site'};
  const env={OPTION_ASSISTANT_BOOTSTRAP_ENABLED:'true'};
  const current={cloudflare_account_id:'a'.repeat(32),cloudflare_assistant_grant:1,csrf:'csrf'};
  let state={step,workerName:'lo-assistant-site',d1Id:'11111111-1111-1111-1111-111111111111',workerOrigin:'https://lo-assistant-site.acct.workers.dev',upstreamSha:'a'.repeat(40),createdThisRun:[{id:'gh_app_id',name:'7'}]};
  const calls=[];
  const routes=createAssistantSetupRoutes({
    view:(title,html)=>({title,html}),fail:(message,status=400)=>({message,status}),
    escape:s=>String(s),button:(path,label)=>'<button>'+label+'</button>',
    assertCsrf:()=>{},formData:async r=>new URLSearchParams(await r.text()),
    now:()=>0,redirect:location=>({location}),
    readOwnedJob:async()=>job,makeStore:()=>({
      read:async()=>state,advance:async(id,patch)=>{calls.push('checkpoint');state={...state,...patch};return state;}
    }),
    freshToken:async()=> 'mock-token',
    connectInstall:async args=>{calls.push('connect');assert.equal(args.repoId,'42');},
    deployUI:async()=>{calls.push('deploy');if(failDeploy)throw Error('mock');}
  });
  const request=fields=>new Request('https://onboard.example/assistant-setup/install',{
    method:'POST',body:new URLSearchParams({id:job.id,installation_id:'99',...fields})
  });
  return {routes,env,current,job,calls,request,getState:()=>state};
}
test('install route removes repo input and blocks a tampered legacy repository ID',async()=>{
  const f=installRouteFixture();
  const page=await f.routes.page(f.env,f.current,new Request('https://onboard.example/assistant-setup?id='+f.job.id));
  assert.match(page.html,/Connect and deploy assistant/);
  assert.doesNotMatch(page.html,/name="repo_id"/);
  const bad=await f.routes.install(f.request({repo_id:'43',deploy_ui:'1'}),f.env,f.current);
  assert.equal(bad.status,403);
  assert.deepEqual(f.calls,[]);
  const ok=await f.routes.install(f.request({deploy_ui:'1'}),f.env,f.current);
  assert.deepEqual(f.calls,['connect','checkpoint','deploy']);
  assert.equal(f.getState().step,'ready');
  assert.match(ok.location,/assistant-setup\?id=/);
});
test('install route keeps retryable checkpoint when UI deployment fails; query cannot assert success',async()=>{
  const f=installRouteFixture({failDeploy:true});
  const out=await f.routes.install(f.request({deploy_ui:'1'}),f.env,f.current);
  assert.match(out.message,/retry the UI deployment/);
  assert.equal(f.getState().step,'ready');
  const page=await f.routes.page(f.env,f.current,new Request('https://onboard.example/assistant-setup?id='+f.job.id+'&deployed=1'));
  assert.match(page.html,/Open and verify your assistant/);
  assert.doesNotMatch(page.html,/Assistant UI deployed\.|Your assistant is ready/);
});
test('legacy install route preserves connection-only consent',async()=>{
  const f=installRouteFixture();
  await f.routes.install(f.request({repo_id:'42'}),f.env,f.current);
  assert.deepEqual(f.calls,['connect','checkpoint']);
});


test('manifest release gate requires matching approved digest and pinned release',async()=>{
  const source='manifest_context_invalid CUSTOMER_MANIFEST_SETUP '+ 'x'.repeat(10000);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
  const bundleDigest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const sha='a'.repeat(40);
  assert.equal(await manifestReleaseMatches({source,bundleDigest,releaseSha:sha,upstreamSha:sha}),true);
  assert.equal(await manifestReleaseMatches({source:source+'changed',bundleDigest,releaseSha:sha,upstreamSha:sha}),false);
  assert.equal(await manifestReleaseMatches({source,bundleDigest,releaseSha:sha,upstreamSha:'b'.repeat(40)}),false);
  assert.equal(await manifestReleaseMatches({source:'old bundle '+ 'x'.repeat(10000),bundleDigest,releaseSha:sha,upstreamSha:sha}),false);
});

function handoffRouteFixture({enabled=true, outcome='deployed', initial='none'}={}) {
  const job={id:'11111111-1111-1111-1111-111111111111',status:'live',repository_id:42,github_login:'ada',github_user_id:1,site_slug:'site',cloudflare_account_id:'a'.repeat(32)};
  const env={OPTION_ASSISTANT_BOOTSTRAP_ENABLED:'true',OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED:String(enabled)};
  const current={cloudflare_account_id:job.cloudflare_account_id,cloudflare_assistant_grant:1,csrf:'csrf'};
  let state={step:'github_app',runId:'run-1',manifestHandoff:initial,workerOrigin:'https://lo-assistant-site.acct.workers.dev',workerName:'lo-assistant-site',d1Id:'11111111-1111-1111-1111-111111111111'};
  let deployments=0;
  const routes=createAssistantSetupRoutes({
    view:(title,html)=>({title,html}),fail:(message,status=400)=>({message,status}),
    escape:s=>String(s),button:(path,label,csrf,extra)=>'<button>'+label+'</button>'+extra,
    assertCsrf:()=>{},formData:async r=>new URLSearchParams(await r.text()),now:()=>0,redirect:location=>({location}),
    readOwnedJob:async()=>job,makeStore:()=>({
      read:async()=>state,
      claimManifestHandoff:async(id,runId)=>{
        if(id!==job.id||runId!==state.runId||state.manifestHandoff!=='none')return false;
        state={...state,manifestHandoff:'deploying'};return true;
      },
      finishManifestHandoff:async(id,runId,status)=>{
        if(id!==job.id||runId!==state.runId||state.manifestHandoff!=='deploying')return false;
        state={...state,manifestHandoff:status};return true;
      }
    }),
    freshToken:async()=> 'mock-token',deployManifest:async args=>{
      if(!await args.claim())return {status:'already_claimed'};
      deployments++;return {status:outcome};
    }
  });
  const request=()=>new Request('https://onboard.example/assistant-setup/deploy-app',{method:'POST',
    body:new URLSearchParams({id:job.id,manifest_handoff:'1'})});
  const page=()=>routes.page(env,current,new Request('https://onboard.example/assistant-setup?id='+job.id));
  return {routes,env,current,request,page,state:()=>state,deployments:()=>deployments};
}
test('manifest pilot handoff requires explicit flag and exposes no PEM field',async()=>{
  const disabled=handoffRouteFixture({enabled:false});
  assert.match((await disabled.page()).html,/name="private_key"/);
  assert.equal((await disabled.routes.deployApp(disabled.request(),disabled.env,disabled.current)).status,409);
  assert.equal(disabled.deployments(),0);
  const f=handoffRouteFixture();
  assert.match((await f.page()).html,/Deploy and continue to GitHub/);
  assert.doesNotMatch((await f.page()).html,/name="private_key"/);
  const ok=await f.routes.deployApp(f.request(),f.env,f.current);
  assert.match(ok.location,/assistant-setup\?id=/);
  assert.equal(f.state().manifestHandoff,'deployed');
  assert.equal(f.state().step,'github_app');
  const html=(await f.page()).html;
  assert.match(html,/\/setup\/github/);
  assert.match(html,/Deployment is not proof/);
  assert.equal((await f.routes.deployApp(f.request(),f.env,f.current)).status,409);
  assert.equal(f.deployments(),1);
  f.env.OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED='false';
  assert.doesNotMatch((await f.page()).html,/name="private_key"/);
});
test('ambiguous handoff failure blocks automatic retry and legacy key entry',async()=>{
  const f=handoffRouteFixture({outcome:'needs_reconciliation'});
  assert.equal((await f.routes.deployApp(f.request(),f.env,f.current)).status,409);
  assert.equal(f.state().manifestHandoff,'needs_reconciliation');
  assert.match((await f.page()).html,/reconciliation/);
  assert.equal((await f.routes.deployApp(f.request(),f.env,f.current)).status,409);
  assert.equal(f.deployments(),1);
});

test('assistant health probe retries transient failures without forwarding credentials', async () => {
  const statuses = [404, 503, 200];
  const delays = [];
  await verifyAssistantHealth('https://lo-assistant-site.acct.workers.dev', {
    sleep: async ms => { delays.push(ms); },
    fetchFn: async (url, init) => {
      assert.equal(url, 'https://lo-assistant-site.acct.workers.dev/healthz');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.headers, undefined);
      const status = statuses.shift();
      return new Response(status === 200 ? 'ok' : 'unavailable', { status });
    }
  });
  assert.deepEqual(delays, [250, 1000]);
  assert.equal(statuses.length, 0);
});

test('assistant health probe fails closed on Access redirect and false-positive HTTP 200', async () => {
  for (const [status, body, expected] of [[302, '', /assistant_healthz_failed:http_302/], [200, '<html>login</html>', /assistant_healthz_failed:unexpected_body/]]) {
    let calls = 0;
    await assert.rejects(verifyAssistantHealth('https://lo-assistant-site.acct.workers.dev', {
      sleep: async () => assert.fail('non-transient failure should not retry'),
      fetchFn: async () => { calls++; return new Response(body, { status }); }
    }), expected);
    assert.equal(calls, 1);
  }
});

test('assistant health probe bounds repeated errors and sanitizes network exceptions', async () => {
  let calls = 0;
  await assert.rejects(verifyAssistantHealth('https://lo-assistant-site.acct.workers.dev', {
    sleep: async () => {},
    fetchFn: async () => { calls++; throw Error('private detail'); }
  }), /^Error: assistant_healthz_failed:network$/);
  assert.equal(calls, 5);
});
