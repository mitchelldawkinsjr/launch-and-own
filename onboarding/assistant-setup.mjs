/**
 * Hosted assistant setup wizard (ADR-001 D-style pilot). Browser-only; no wrangler.
 * Gated by OPTION_ASSISTANT_BOOTSTRAP_ENABLED. Marketing stays "planned" until the matrix updates.
 */
import { getOwnedJob, isLaunchId } from './launch-jobs.mjs';
import { getFreshAccessToken } from './token-lifecycle.mjs';
import {
  assistantBootstrapEnabled, createAssistantBootstrapStore
} from './assistant-bootstrap-store.mjs';
import {
  accessGuideMarkup, applyAccessVars, applyGithubInstall, consentMarkup,
  githubAppGuideMarkup, upgradeAssistantApp,
  createAssistantResources, installGuideMarkup, putGithubAppPrivateKey, deployManifestAssistant
} from './assistant-bootstrap.mjs';

import { createGithubSignInRoutes, githubSignInEnabled, planMarkup, usesGithubSignIn } from './assistant-github-sign-in.mjs';
import { discoverAssistantAccess } from './assistant-access-discovery.mjs';
import { automaticAccessScopes, automaticAccessEnabled, hasAutomaticAccessGrant, createAutomaticAccessFlow, createAccessAutomationStore } from './assistant-access-automation.mjs';

const SHA = /^[a-f0-9]{40}$/i;
const manifestPilot = env => env.OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED === 'true';
const handoffStarted = state => Boolean(state?.manifestHandoff && state.manifestHandoff !== 'none');

// githubSignIn (ADR-006): no Cloudflare Access app is created, so no Access or identity permission is requested.
export function assistantScopes(env, { githubSignIn = false } = {}) {
  if (env.OPTION_ASSISTANT_BOOTSTRAP_ENABLED !== 'true') return [];
  const base = String(env.CF_ASSISTANT_SCOPES || '').trim().split(/\s+/)
    .filter(scope => scope === 'workers-scripts.admin' || /^[a-z0-9-]+\.(?:read|write)$/.test(scope));
  if (githubSignIn) return [...new Set(base)];
  // Read-only Access discovery is incremental and opt-in. Never request
  // Access write scopes for the existing guided/manual installation.
  const discovery = env.OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED === 'true'
    ? ['access-org.read', 'access.read'] : [];
  return [...new Set([...base, ...discovery, ...automaticAccessScopes(env)])];
}

export function assistantScopesGranted(env, scope, { githubSignIn = false } = {}) {
  if (typeof scope !== 'string' || !scope.trim()) return githubSignIn || !automaticAccessEnabled(env);
  const granted = new Set(scope.trim().split(/\s+/));
  return assistantScopes(env, { githubSignIn }).every(s => granted.has(s));
}

// The owned launch record, not submitted form data, defines the repository binding.
export function assistantInstallRepoId(job, submittedRepoId = null) {
  const id = String(job?.repository_id ?? '');
  if (!/^[1-9]\d*$/.test(id) ||
      (typeof job.repository_id === 'number' && !Number.isSafeInteger(job.repository_id))) return null;
  if (submittedRepoId !== null && submittedRepoId !== id) return null;
  return id;
}

// Keep connection and deployment as separately recoverable operations. The
// checkpoint must be persisted before the optional, explicitly approved deploy.
export async function finishAssistantInstall({ connect, checkpoint, deploy, shouldDeploy }) {
  await connect();
  if (!await checkpoint()) throw Error('assistant_install_checkpoint_failed');
  if (!shouldDeploy) return { status: 'connected' };
  try {
    await deploy();
    return { status: 'deployed' };
  } catch {
    return { status: 'deployment_retry_required' };
  }
}

function websiteRepoForJob(job) {
  const login = job.github_login;
  const slug = job.site_slug;
  if (typeof login !== 'string' || typeof slug !== 'string') return null;
  // Launch repos are esp-<site_slug> in this product.
  return login + '/esp-' + slug;
}

function upstreamSha(env) {
  const sha = String(env.ASSISTANT_UPSTREAM_SHA || '').toLowerCase();
  return SHA.test(sha) ? sha : '0'.repeat(40);
}

function stepOrder(step) {
  return ['consent', 'cf_grant', 'create', 'access', 'github_app', 'install', 'ready', 'failed'].indexOf(step);
}

function assistantUrlLine(origin, escape) {
  if (!origin) return '';
  return '<p><strong>Your assistant URL:</strong> <a href="' + escape(origin) + '" rel="noopener"><code>' +
    escape(origin) + '</code></a></p>';
}

function assistantGrantMissing(jobId, escape) {
  return '<p role="status">Cloudflare assistant permission expired. Re-allow it to continue — your progress is kept.</p>' +
    '<p class="tk-actions"><a class="btn" href="/connect/cloudflare?purpose=assistant&amp;job=' +
    encodeURIComponent(jobId) + '">Allow assistant setup in Cloudflare</a></p>' +
    '<p class="muted">After Cloudflare confirms, you return here automatically.</p>';
}

const PROGRESS_CSS = `
.asst-progress{list-style:none;margin:0 0 20px;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.asst-progress li{display:flex;align-items:center;gap:8px;margin:0;padding:8px 12px;border:1px solid var(--line,#dbe5ef);
  border-radius:999px;background:#fff;color:var(--muted,#52637a);font-size:.85rem;line-height:1.2}
.asst-progress .n{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;
  background:#eef2f7;color:var(--ink,#14253c);font-weight:800;font-size:.72rem;flex:0 0 auto}
.asst-progress li.is-done{border-color:#A7F3D0;background:#F0FDF4;color:var(--ink,#14253c)}
.asst-progress li.is-done .n{background:var(--green,#176b55);color:#fff}
.asst-progress li.is-active{border-color:#BFDBFE;background:var(--blue-soft,#EFF6FF);color:var(--ink,#14253c);font-weight:700}
.asst-progress li.is-active .n{background:var(--blue,#2457b8);color:#fff;box-shadow:0 0 0 3px #DBEAFE}
`;

function progress(currentStep) {
  const steps = [
    ['consent', 'Consent'],
    ['cf_grant', 'Cloudflare allow'],
    ['create', 'Create resources'],
    ['access', 'Access'],
    ['github_app', 'GitHub App'],
    ['install', 'Install App'],
    ['ready', 'Open & verify']
  ];
  const at = stepOrder(currentStep === 'failed' ? 'create' : currentStep);
  return '<style>' + PROGRESS_CSS + '</style><ol class="asst-progress" aria-label="Assistant setup progress">' +
    steps.map(([, label], i) => {
      const state = i < at ? 'is-done' : (i === at ? 'is-active' : '');
      return '<li class="' + state + '"><span class="n" aria-hidden="true">' + (i + 1) +
        '</span><span>' + label + '</span></li>';
    }).join('') + '</ol>';
}

export function createAssistantSetupRoutes({
  view, fail, escape, button, assertCsrf, formData, now, redirect,
  // Injectable only by trusted server construction; route requests cannot set these.
  readOwnedJob = getOwnedJob, makeStore = createAssistantBootstrapStore,
  freshToken = getFreshAccessToken, connectInstall = applyGithubInstall,
  deployUI = upgradeAssistantApp, deployManifest = deployManifestAssistant,
  discoverAccess = discoverAssistantAccess, automaticAccess = createAutomaticAccessFlow(), provisionGithub
}) {
  async function loadLiveJob(env, current, id) {
    if (!assistantBootstrapEnabled(env)) return { error: fail('Assistant setup is not enabled on this environment.', 404) };
    if (!current?.cloudflare_account_id) return { error: fail('Connect GitHub and Cloudflare first.', 401) };
    if (!isLaunchId(id)) return { error: fail('Open assistant setup from a live site in your toolkit.', 404) };
    const job = await readOwnedJob(env, current, id, now());
    if (!job || job.status !== 'live' || !job.repository_id)
      return { error: fail('Assistant setup is available after a live, verified launch.', 404) };
    return { job };
  }

  const github = createGithubSignInRoutes({ view, fail, escape, assertCsrf, formData, redirect, loadLiveJob, makeStore, freshToken, upstreamSha, now,
    ...(provisionGithub ? { provision: provisionGithub } : {}) });

  function automaticAccessPage(env,current,job,state,info,back) {
    const frame=progress('access')+'<h2>Secure your private assistant</h2>'+assistantUrlLine(state.workerOrigin,escape);
    const field=(name,value)=>'<input type="hidden" name="'+name+'" value="'+escape(String(value))+'">';
    const action=(label,kind,extra='')=>button('/assistant-setup/access',label,current.csrf,
      field('id',job.id)+field('automatic_action',kind)+extra);
    if(info.status==='grant_required')return view('Secure assistant',frame+assistantGrantMissing(job.id,escape)+back);
    if(info.status==='review_required')return view('Secure assistant',frame+
      '<p>Allow Launch &amp; Own to create one Cloudflare Access application for this assistant. Only your Cloudflare account identity can sign in.</p>'+
      '<p>Owner: <strong>'+escape(info.email)+'</strong></p>'+
      '<p>No team domain, audience or identity IDs need to be entered.</p>'+
      action('Approve private Access setup','approve',field('digest',info.digest))+back);
    if(info.status==='policy_verified'||(info.status==='identity_pending'&&info.expiresAt<=now()))
      return view('Verify assistant owner',frame+'<p>Your private Access policy is configured. Next, verify your Cloudflare identity.</p>'+
        action('Prepare secure sign-in','begin_identity')+back);
    if(info.status==='identity_pending')return view('Verify assistant owner',frame+
      '<p>Open your assistant, sign in to Cloudflare Access and confirm your identity. Return here to continue. No values need to be copied.</p>'+
      '<p class="tk-actions"><a class="btn" target="_blank" rel="noopener noreferrer" href="'+escape(state.workerOrigin)+'/setup/verify-owner">Sign in and confirm identity</a></p>'+
      action('Continue after sign-in','finish_identity')+back);
    return view('Access setup needs attention',frame+
      '<p role="status">Automatic setup could not safely continue. Existing resources are preserved. Contact setup support to reconcile this run or retry permission consent if requested. No manual IDs are needed for the supported path.</p>'+
      '<p>Status: <code>'+escape(info.status)+'</code></p>'+back);
  }

  async function page(env, current, request) {
    const id = new URL(request.url).searchParams.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    const { job } = loaded;
    const store = makeStore(env, current);
    let state = await store.read(job.id);
    const websiteRepo = websiteRepoForJob(job);
    const back = '<p><a href="/toolkit">Back to toolkit</a></p>';

    if (githubSignInEnabled(env, current.github_user_id) ? !state || usesGithubSignIn(state) : usesGithubSignIn(state))
      return github.page({ env, current, job, state, back, waiting: new URL(request.url).searchParams.get('waiting') === '1' });

    if (!state) {
      return view('Set up private assistant',
        progress('consent') +
        '<h2>Set up your private website assistant</h2>' +
        '<p class="pill">Owner / invite beta · not public GA</p>' +
        consentMarkup({
          owner: job.github_login, siteSlug: job.site_slug, websiteRepo,
          workersPlan: 'free'
        }) +
        '<form action="/assistant-setup/consent" method="POST">' +
        '<input type="hidden" name="csrf" value="' + escape(current.csrf) + '">' +
        '<input type="hidden" name="id" value="' + escape(job.id) + '">' +
        '<label><input type="checkbox" name="consent_create" value="1" required> I understand what will be created and that I pay any provider charges on my account</label><br>' +
        '<label><input type="checkbox" name="consent_merge" value="1" required> I will review and merge every change myself</label><br>' +
        '<p class="tk-actions"><button type="submit">Continue</button></p></form>' + back);
    }

    if (state.step === 'consent' || state.step === 'cf_grant') {
      const granted = Number(current.cloudflare_assistant_grant) === 1;
      if (!granted) {
        return view('Allow assistant setup',
          progress('cf_grant') +
          '<h2>Allow assistant setup in Cloudflare</h2>' +
          '<p>This asks Cloudflare for a one-time grant to create a Worker and D1 in <strong>your</strong> account. It is not added to ordinary sign-in.</p>' +
          '<p class="tk-actions"><a class="btn" href="/connect/cloudflare?purpose=assistant&amp;job=' +
          encodeURIComponent(job.id) + '">Allow assistant setup in Cloudflare</a></p>' +
          '<p class="muted">After Cloudflare confirms, you return here automatically.</p>' + back);
      }
      await store.advance(job.id, { step: 'cf_grant' });
      return view('Create assistant resources',
        progress('create') +
        '<h2>Create resources in your accounts</h2>' +
        '<p>Next, Launch &amp; Own will create the private assistant repo, D1 database and bootstrap Worker in your accounts. Secrets stay in your Worker — not in Launch &amp; Own.</p>' +
        button('/assistant-setup/create', 'Create resources', current.csrf,
          '<input type="hidden" name="id" value="' + escape(job.id) + '">') + back);
    }

    if (state.step === 'create') {
      return view('Create assistant resources',
        progress('create') +
        '<h2>Create resources in your accounts</h2>' +
        (state.errorCode ? '<p role="status">Last attempt failed (<code>' + escape(state.errorCode) + '</code>). You can retry.</p>' : '') +
        button('/assistant-setup/create', 'Create resources', current.csrf,
          '<input type="hidden" name="id" value="' + escape(job.id) + '">') + back);
    }

    const granted = Number(current.cloudflare_assistant_grant) === 1;

    if (state.step === 'access') {
      if (env.OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED !== 'true' && state.jobId && state.runId &&
          await createAccessAutomationStore(env,current,state).read())
        return automaticAccessPage(env,current,job,state,{status:'domain_configuration_required'},back);
      if (env.OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED === 'true') {
        if(!automaticAccessEnabled(env))return automaticAccessPage(env,current,job,state,{status:'domain_configuration_required'},back);
        if(!hasAutomaticAccessGrant(env,current,now()))return automaticAccessPage(env,current,job,state,{status:'grant_required'},back);
        let info;
        try{
          const token=await freshToken({env,session:current,provider:'cloudflare'});
          info=await automaticAccess.page({env,job,current,state,token});
        }catch{info={status:'needs_reconciliation'};}
        return automaticAccessPage(env,current,job,state,info,back);
      }
      let discovered = null;
      if (granted && env.OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED === 'true') {
        try {
          const token = await freshToken({ env, session: current, provider: 'cloudflare' });
          const result = await discoverAccess({
            accountId: current.cloudflare_account_id, workerId: state.workerName,
            origin: state.workerOrigin, token
          });
          if (result?.status === 'existing_app') discovered = result;
        } catch { /* Manual guided path remains available; never mutate from GET. */ }
      }
      return view('Configure Access',
        progress('access') +
        '<h2>Cloudflare Access</h2>' +
        assistantUrlLine(state.workerOrigin, escape) +
        (granted ? '' : assistantGrantMissing(job.id, escape)) +
        accessGuideMarkup({
          siteSlug: job.site_slug, origin: state.workerOrigin,
          accountId: current.cloudflare_account_id
        }) +
        (discovered ? '<p role="status">Existing exact Access application found. Team domain and audience are prefilled; verify your owner-only policy and Access identity before continuing.</p>' : '') +
        (granted
          ? '<form action="/assistant-setup/access" method="POST">' +
            '<input type="hidden" name="csrf" value="' + escape(current.csrf) + '">' +
            '<input type="hidden" name="id" value="' + escape(job.id) + '">' +
            '<p><label>Team domain<br><input name="team_domain" required placeholder="your-team.cloudflareaccess.com" value="' + escape(discovered?.teamDomain || '') + '" autocomplete="off"></label>' +
            '<span class="muted"> From <a href="https://dash.cloudflare.com/' + escape(current.cloudflare_account_id) + '/one/settings" rel="noopener">Zero Trust → Settings</a></span></p>' +
            '<p><label>Application AUD<br><input name="aud" required value="' + escape(discovered?.aud || '') + '" autocomplete="off"></label>' +
            '<span class="muted"> App → <strong>Additional settings</strong> → AUD Tag (<a href="https://dash.cloudflare.com/' + escape(current.cloudflare_account_id) + '/one/access-controls/apps" rel="noopener">Applications</a>)</span></p>' +
            '<p><label>Your Access sub<br><input name="owner_sub" required autocomplete="off"></label>' +
            '<span class="muted"> Sign in at <code>https://&lt;team-domain&gt;/</code>, then copy <code>sub</code> from <code>/cdn-cgi/access/get-identity</code> (assistant URL stays 503 until you save)</span></p>' +
            '<p class="tk-actions"><button type="submit">Save Access settings</button></p></form>'
          : '') + back);
    }

    if (state.step === 'github_app' && (manifestPilot(env) || handoffStarted(state))) {
      const status = state.manifestHandoff || 'none';
      if (status === 'deployed')
        return view('Finish setup in your assistant', progress('github_app') +
          '<h2>Finish connecting your website</h2>' +
          '<p>The customer-owned setup is deployed. Sign in through Access, approve your private GitHub App, select only your website repository and verify the connection there. Launch &amp; Own does not receive the private key.</p>' +
          '<p class="tk-actions"><a class="btn" rel="noopener" href="' + escape(state.workerOrigin) + '/setup/github">Open private GitHub setup</a></p>' +
          '<p>Deployment is not proof of completed installation.</p>' + back);
      if (status !== 'none')
        return view('Assistant handoff needs review', progress('github_app') +
          '<p role="status">Deployment may be in progress or need reconciliation. Do not repeat it or paste a private key. Contact setup support to verify the existing resources.</p>' + back);
      return view('Continue private setup', progress('github_app') +
        '<h2>Connect your website without copying keys</h2>' +
        '<p>Deploy the approved assistant application into your account, initialize its setup database and open its private GitHub authorization flow. The assistant uses your Workers AI allocation and daily budget; you pay any provider charges in your account.</p>' +
        (granted ? button('/assistant-setup/deploy-app', 'Deploy and continue to GitHub', current.csrf,
          '<input type="hidden" name="id" value="' + escape(job.id) + '"><input type="hidden" name="manifest_handoff" value="1">') :
          assistantGrantMissing(job.id, escape)) + back);
    }

    if (state.step === 'github_app') {
      const appSlug = job.site_slug + '-assistant';
      return view('Create GitHub App',
        progress('github_app') +
        '<h2>Private GitHub App</h2>' +
        assistantUrlLine(state.workerOrigin, escape) +
        (granted ? '' : assistantGrantMissing(job.id, escape)) +
        githubAppGuideMarkup({ appSlug, origin: state.workerOrigin }) +
        (granted
          ? '<form action="/assistant-setup/github-app" method="POST">' +
            '<input type="hidden" name="csrf" value="' + escape(current.csrf) + '">' +
            '<input type="hidden" name="id" value="' + escape(job.id) + '">' +
            '<p><label>GitHub App id<br><input name="app_id" required pattern="[0-9]+" inputmode="numeric" autocomplete="off"></label>' +
            '<span class="muted"> From <a href="https://github.com/settings/apps/' + encodeURIComponent(appSlug) + '" rel="noopener">the app’s General page</a> after you create it</span></p>' +
            '<p><label>Private key (PEM)<br><textarea name="private_key" required rows="8" autocomplete="off"></textarea></label>' +
            '<span class="muted"> Full <code>.pem</code> from Generate a private key</span></p>' +
            '<p class="tk-actions"><button type="submit">Save App credentials</button></p></form>'
          : '') + back);
    }

    if (state.step === 'install') {
      const appSlug = job.site_slug + '-assistant';
      return view('Install GitHub App',
        progress('install') +
        '<h2>Install on your website repo only</h2>' +
        assistantUrlLine(state.workerOrigin, escape) +
        (granted ? '' : assistantGrantMissing(job.id, escape)) +
        installGuideMarkup({ appSlug, websiteRepo }) +
        (granted
          ? '<form action="/assistant-setup/install" method="POST">' +
            '<input type="hidden" name="csrf" value="' + escape(current.csrf) + '">' +
            '<input type="hidden" name="id" value="' + escape(job.id) + '">' +
            '<p><label>Installation id<br><input name="installation_id" required pattern="[0-9]+" inputmode="numeric" autocomplete="off"></label>' +
            '<span class="muted"> Number at the end of <code>github.com/settings/installations/…</code></span></p>' +
            '<p>Connected website: <code>' + escape(websiteRepo) + '</code>. Its repository ID is already known.</p>' +
            '<p>The next action connects your GitHub App and deploys the assistant UI with Workers AI enabled and the existing daily AI budget. You pay any provider charges in your account.</p>' +
            '<p class="tk-actions"><button type="submit" name="deploy_ui" value="1">Connect and deploy assistant</button></p></form>'
          : '') + back);
    }

    if (state.step === 'ready') {
      const readyUrl = new URL(request.url);
      const repair = readyUrl.searchParams.get('repair') === 'access';
      if (repair) {
        return view('Repair Access',
          progress('ready') +
          '<h2>Re-enter Cloudflare Access</h2>' +
          assistantUrlLine(state.workerOrigin, escape) +
          (granted ? '' : assistantGrantMissing(job.id, escape)) +
          accessGuideMarkup({
            siteSlug: job.site_slug, origin: state.workerOrigin,
            accountId: current.cloudflare_account_id
          }) +
          (granted
            ? '<form action="/assistant-setup/access" method="POST">' +
              '<input type="hidden" name="csrf" value="' + escape(current.csrf) + '">' +
              '<input type="hidden" name="id" value="' + escape(job.id) + '">' +
              '<p><label>Team domain<br><input name="team_domain" required placeholder="your-team.cloudflareaccess.com" autocomplete="off"></label></p>' +
              '<p><label>Application AUD<br><input name="aud" required autocomplete="off"></label></p>' +
              '<p><label>Your Access sub<br><input name="owner_sub" required autocomplete="off"></label></p>' +
              '<p class="tk-actions"><button type="submit">Save Access settings</button></p></form>'
            : '') + back);
      }
      return view('Open and verify assistant',
        progress('ready') +
        '<h2>Open and verify your assistant</h2>' +
        assistantUrlLine(state.workerOrigin, escape) +
        '<p>GitHub App settings are saved. Open your assistant, sign in through Access and run its self-check to verify the website connection. Launch &amp; Own does not proxy this UI.</p>' +
        '<p>If the full editor is not available yet, use the deployment action below. A setup record or URL alone does not prove the assistant is working.</p>' +
        (granted
          ? button('/assistant-setup/deploy-app',
            'Deploy or retry assistant UI', current.csrf,
            '<input type="hidden" name="id" value="' + escape(job.id) + '">')
          : assistantGrantMissing(job.id, escape)) +
        '<p class="tk-actions"><a class="btn-secondary btn" href="' + escape(state.workerOrigin) +
        '" rel="noopener">Open your assistant</a> ' +
        '<a href="/assistant-setup?id=' + encodeURIComponent(job.id) +
        '&amp;repair=access">Re-enter Access settings</a></p>' +
        '<p>Private repo: <code>' + escape(state.assistantRepo || '') + '</code></p>' + back);
    }

    return view('Assistant setup',
      progress(state.step) +
      '<p>Setup status: <code>' + escape(state.step) + '</code>' +
      (state.errorCode ? ' · <code>' + escape(state.errorCode) + '</code>' : '') + '</p>' + back);
  }

  async function consent(request, env, current) {
    const form = await formData(request);
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const id = form.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    if (form.get('consent_create') !== '1' || form.get('consent_merge') !== '1')
      return fail('Confirm both consent boxes to continue.');
    const store = makeStore(env, current);
    const existing = await store.read(loaded.job.id);
    if (!existing) {
      await store.start({
        jobId: loaded.job.id,
        siteSlug: loaded.job.site_slug,
        runId: crypto.randomUUID(),
        upstreamSha: upstreamSha(env)
      });
      await store.advance(loaded.job.id, { step: 'cf_grant' });
    }
    return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
  }

  async function create(request, env, current) {
    const form = await formData(request);
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const id = form.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    if (Number(current.cloudflare_assistant_grant) !== 1)
      return fail('Allow assistant setup in Cloudflare first.', 403);
    const store = makeStore(env, current);
    const state = await store.read(loaded.job.id);
    if (usesGithubSignIn(state)) return fail('This assistant uses GitHub sign-in. Continue from its setup page.', 409);
    if (!state || (state.step !== 'cf_grant' && state.step !== 'create'))
      return fail('Open assistant setup and continue from the current step.');
    await store.advance(loaded.job.id, { step: 'create' });
    try {
      const [cfToken, ghToken] = await Promise.all([
        freshToken({ env, session: current, provider: 'cloudflare' }),
        freshToken({ env, session: current, provider: 'github' })
      ]);
      const result = await createAssistantResources({
        siteSlug: loaded.job.site_slug,
        ownerLogin: loaded.job.github_login,
        websiteRepo: websiteRepoForJob(loaded.job),
        upstreamSha: state.upstreamSha || upstreamSha(env),
        accountId: current.cloudflare_account_id,
        cloudflareToken: cfToken,
        githubToken: ghToken
      });
      await store.advance(loaded.job.id, {
        step: 'access',
        assistantRepo: result.assistantRepo,
        workerName: result.workerName,
        d1Id: result.d1Id,
        workerOrigin: result.workerOrigin,
        createdThisRun: result.createdThisRun
      });
    } catch (error) {
      const code = String(error?.message || 'create_failed').slice(0, 80);
      console.error(JSON.stringify({ event: 'assistant_bootstrap_create_failed', code }));
      await store.advance(loaded.job.id, { step: 'create', errorCode: code });
      return fail('Could not create assistant resources (' + code + '). Fix the issue and retry.');
    }
    return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
  }

  async function access(request, env, current) {
    const form = await formData(request);
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const id = form.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    if (Number(current.cloudflare_assistant_grant) !== 1)
      return fail('Allow assistant setup in Cloudflare first.', 403);
    const store = makeStore(env, current);
    const state = await store.read(loaded.job.id);
    if (usesGithubSignIn(state)) return fail('This assistant uses GitHub sign-in. Continue from its setup page.', 409);
    if (!state || !['access', 'ready'].includes(state.step) ||
        !state.workerName || !state.d1Id || !state.workerOrigin)
      return fail('Create assistant resources before configuring Access.');
    const resumeReady = state.step === 'ready';
    if (!resumeReady && env.OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED === 'true') {
      if(!hasAutomaticAccessGrant(env,current,now()))return fail('Allow automatic Access setup in Cloudflare first.',403);
      const kind=form.get('automatic_action');
      const allowed=new Set(['id','csrf','automatic_action',...(kind==='approve'?['digest']:[])]);
      if(!['approve','begin_identity','finish_identity'].includes(kind)||[...form.keys()].some(k=>!allowed.has(k)||form.getAll(k).length!==1))
        return fail('Open automatic Access setup and approve the displayed action.',400);
      try{
        const token=await freshToken({env,session:current,provider:'cloudflare'});
        const args={env,job:loaded.job,current,state,token};
        let result;
        if(kind==='approve')result=await automaticAccess.approve({...args,digest:form.get('digest')});
        else if(kind==='begin_identity')result=await automaticAccess.beginIdentity(args);
        else result=await automaticAccess.finishIdentity({...args,advance:()=>store.advance(loaded.job.id,{step:'github_app'})});
        if(!['policy_verified','identity_pending','complete','identity_expired'].includes(result))
          return fail('Automatic Access setup needs review ('+result+'). Existing resources were preserved.',409);
      }catch{return fail('Automatic Access setup could not safely continue. Existing resources were preserved.',409);}
      return redirect('/assistant-setup?id='+encodeURIComponent(loaded.job.id));
    }
    if(form.has('automatic_action'))return fail('Automatic Access setup is not available.',403);
    // An automated run must never downgrade to unverified clipboard input.
    // Only query this ledger for real persisted bootstrap records.
    if(state.jobId && state.runId && await createAccessAutomationStore(env,current,state).read())
      return fail('This assistant uses verified Access setup. Reconcile the existing run before changing identity.',409);
    const teamDomain = String(form.get('team_domain') || '').trim();
    const aud = String(form.get('aud') || '').trim();
    const ownerSub = String(form.get('owner_sub') || '').trim();
    if (!teamDomain || !aud || !ownerSub) return fail('Team domain, AUD and Access sub are required.');
    try {
      const cfToken = await freshToken({ env, session: current, provider: 'cloudflare' });
      await applyAccessVars({
        accountId: current.cloudflare_account_id,
        workerName: state.workerName,
        d1Id: state.d1Id,
        cloudflareToken: cfToken,
        teamDomain, aud, ownerSub,
        origin: state.workerOrigin,
        upstreamSha: state.upstreamSha,
        websiteRepo: websiteRepoForJob(loaded.job)
      });
      await store.advance(loaded.job.id, { step: resumeReady ? 'ready' : 'github_app' });
    } catch (error) {
      const code = String(error?.message || 'access_failed').slice(0, 80);
      console.error(JSON.stringify({ event: 'assistant_bootstrap_access_failed', code }));
      return fail('Could not save Access settings (' + code + ').');
    }
    return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
  }

  async function githubApp(request, env, current) {
    // PEM may exceed the default 4 KiB form cap used elsewhere.
    if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type') || ''))
      return fail('Unsupported form submission.');
    const len = Number(request.headers.get('content-length') || 0);
    if (len > 16_384) return fail('Form submission is too large.');
    const { readBounded } = await import('./website-zip.mjs');
    const bytes = await readBounded(request.body, 16_384);
    if (!bytes) return fail('Form submission is too large.');
    const form = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const id = form.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    if (Number(current.cloudflare_assistant_grant) !== 1)
      return fail('Allow assistant setup in Cloudflare first.', 403);
    const store = makeStore(env, current);
    const state = await store.read(loaded.job.id);
    if (usesGithubSignIn(state)) return fail('This assistant uses GitHub sign-in. Continue from its setup page.', 409);
    if (!state || state.step !== 'github_app' || !state.workerName)
      return fail('Configure Access before the GitHub App step.');
    if (manifestPilot(env) || handoffStarted(state))
      return fail('Continue private GitHub setup in your assistant; manual keys are not accepted in this flow.', 403);
    const appId = String(form.get('app_id') || '').trim();
    const privateKey = String(form.get('private_key') || '').trim();
    if (!/^\d+$/.test(appId) || !privateKey.includes('BEGIN'))
      return fail('App id and PEM private key are required.');
    try {
      const cfToken = await freshToken({ env, session: current, provider: 'cloudflare' });
      await putGithubAppPrivateKey({
        accountId: current.cloudflare_account_id,
        workerName: state.workerName,
        cloudflareToken: cfToken,
        privateKeyPem: privateKey
      });
      // Stash app id on Worker via install step redeploy; keep a short-lived note in memory only via form.
      // Advance with app id embedded in createdThisRun metadata (non-secret).
      const meta = [...(state.createdThisRun || []), { id: 'gh_app_id', name: appId }];
      await store.advance(loaded.job.id, { step: 'install', createdThisRun: meta });
    } catch (error) {
      const code = String(error?.message || 'github_app_failed').slice(0, 80);
      console.error(JSON.stringify({ event: 'assistant_bootstrap_github_app_failed', code }));
      return fail('Could not save the GitHub App key (' + code + ').');
    }
    return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
  }

  async function deployApp(request, env, current) {
    const form = await formData(request);
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const id = form.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    if (Number(current.cloudflare_assistant_grant) !== 1)
      return fail('Allow assistant setup in Cloudflare first.', 403);
    const store = makeStore(env, current);
    const state = await store.read(loaded.job.id);
    if (usesGithubSignIn(state)) return fail('This assistant uses GitHub sign-in. Continue from its setup page.', 409);
    if (form.get('manifest_handoff') === '1') {
      if (!manifestPilot(env) || !state || state.step !== 'github_app' || handoffStarted(state))
        return fail('Private setup deployment is unavailable or already started.', 409);
      let claimed = false;
      try {
        const [cfToken, ghToken] = await Promise.all([
          freshToken({ env, session: current, provider: 'cloudflare' }),
          freshToken({ env, session: current, provider: 'github' })
        ]);
        const result = await deployManifest({
          accountId: current.cloudflare_account_id, state, job: loaded.job,
          cloudflareToken: cfToken, githubToken: ghToken,
          releaseSha: env.ASSISTANT_MANIFEST_RELEASE_SHA,
          bundleDigest: env.ASSISTANT_MANIFEST_BUNDLE_SHA256,
          env,
          claim: async () => {
            claimed = await store.claimManifestHandoff(loaded.job.id, state.runId);
            return claimed;
          }
        });
        if (!claimed) return fail('Private setup deployment was not claimed. Reopen setup.', 409);
        const status = result?.status === 'deployed' ? 'deployed' : 'needs_reconciliation';
        if (!await store.finishManifestHandoff(loaded.job.id, state.runId, status) || status !== 'deployed')
          return fail('Deployment needs reconciliation. Reopen setup; do not repeat the deployment.', 409);
      } catch {
        if (claimed) {
          try { await store.finishManifestHandoff(loaded.job.id, state.runId, 'needs_reconciliation'); } catch {}
        }
        return fail(claimed ? 'Deployment needs reconciliation. Reopen setup.' : 'Approved private setup release or provider preflight is unavailable.', 409);
      }
      return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
    }
    if (!state || state.step !== 'ready' || handoffStarted(state) || !state.workerName || !state.d1Id || !state.workerOrigin)
      return fail('Finish Access and GitHub App setup before deploying the assistant UI.');
    try {
      const cfToken = await freshToken({ env, session: current, provider: 'cloudflare' });
      await deployUI({
        accountId: current.cloudflare_account_id,
        workerName: state.workerName,
        d1Id: state.d1Id,
        cloudflareToken: cfToken,
        origin: state.workerOrigin,
        upstreamSha: state.upstreamSha,
        websiteRepo: websiteRepoForJob(loaded.job),
        env
      });
    } catch (error) {
      const code = String(error?.message || 'assistant_upgrade_failed').slice(0, 100);
      console.error(JSON.stringify({ event: 'assistant_bootstrap_upgrade_failed', code }));
      return fail('Could not deploy the assistant UI (' + code + ').');
    }
    return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
  }

  async function install(request, env, current) {
    const form = await formData(request);
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const id = form.get('id');
    const loaded = await loadLiveJob(env, current, id);
    if (loaded.error) return loaded.error;
    if (Number(current.cloudflare_assistant_grant) !== 1)
      return fail('Allow assistant setup in Cloudflare first.', 403);
    const store = makeStore(env, current);
    const state = await store.read(loaded.job.id);
    if (usesGithubSignIn(state)) return fail('This assistant uses GitHub sign-in. Continue from its setup page.', 409);
    if (!state || state.step !== 'install' || handoffStarted(state) || !state.workerName || !state.d1Id || !state.workerOrigin)
      return fail('Save the GitHub App before installing it.');
    const installationId = String(form.get('installation_id') || '').trim();
    const repoId = assistantInstallRepoId(loaded.job, form.get('repo_id'));
    const appId = String((state.createdThisRun || []).find(x => x.id === 'gh_app_id')?.name || '').trim();
    if (!repoId) return fail('The repository must match the verified website.', 403);
    if (!/^\d+$/.test(installationId) || !/^\d+$/.test(appId))
      return fail('Installation id and App id are required.');
    try {
      const cfToken = await freshToken({ env, session: current, provider: 'cloudflare' });
      const result = await finishAssistantInstall({
        connect: () => connectInstall({
          accountId: current.cloudflare_account_id,
          workerName: state.workerName,
          d1Id: state.d1Id,
          cloudflareToken: cfToken,
          installationId, repoId, appId,
          origin: state.workerOrigin,
          upstreamSha: state.upstreamSha,
          websiteRepo: websiteRepoForJob(loaded.job)
        }),
        checkpoint: () => store.advance(loaded.job.id, { step: 'ready' }),
        // Older clients can still connect first and use the existing deploy route.
        shouldDeploy: form.get('deploy_ui') === '1',
        deploy: () => deployUI({
          accountId: current.cloudflare_account_id,
          workerName: state.workerName,
          d1Id: state.d1Id,
          cloudflareToken: cfToken,
          origin: state.workerOrigin,
          upstreamSha: state.upstreamSha,
          websiteRepo: websiteRepoForJob(loaded.job),
          env
        })
      });
      if (result.status === 'deployment_retry_required')
        return fail('GitHub App settings saved, but assistant UI deployment did not complete. Return to assistant setup and retry the UI deployment.');
    } catch (error) {
      const code = String(error?.message || 'install_failed').slice(0, 80);
      console.error(JSON.stringify({ event: 'assistant_bootstrap_install_failed', code }));
      return fail('Could not finish GitHub App install (' + code + ').');
    }
    return redirect('/assistant-setup?id=' + encodeURIComponent(loaded.job.id));
  }

  return Object.freeze({ page, consent, create, access, githubApp, install, deployApp, github });
}

export function toolkitAssistantCta({ jobId, verified, env, escape, siteSlug = null, csrf = null, githubUserId = null }) {
  if (!assistantBootstrapEnabled(env) || !verified || !isLaunchId(jobId)) return '';
  // ADR-006: the plan and its approval sit on the site's card, so one press starts the whole setup.
  if (githubSignInEnabled(env, githubUserId) && siteSlug && csrf)
    return '<div class="tk-block"><h4>Private website assistant</h4>' + planMarkup({ siteSlug, jobId, csrf, escape }) + '</div>';
  return '<p class="tk-actions"><a class="btn-secondary btn" href="/assistant-setup?id=' +
    encodeURIComponent(jobId) + '">Set up private assistant</a></p>' +
    '<p class="muted">Owner / invite beta. Creates resources in your accounts; no wrangler.</p>';
}
