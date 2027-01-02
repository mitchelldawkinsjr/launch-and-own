/**
 * Four-press assistant launch (ADR-006): approve here, allow Cloudflare, create the GitHub App, install it.
 * Everything between those presses runs by itself. Gated by OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED (default off).
 * ASSISTANT_GITHUB_SIGNIN_PILOT_IDS opens it for the listed GitHub user ids only, while the flag stays off for everyone else.
 * The run keeps only non-secret receipts; the owner finishes on GitHub and in their own Worker.
 */
import { assistantBootstrapEnabled, createAssistantBootstrapStore } from './assistant-bootstrap-store.mjs';
import { assistantResourceNames, provisionGithubAssistant } from './assistant-bootstrap.mjs';
import { isLaunchId } from './launch-jobs.mjs';

const MARK = Object.freeze({ id: 'owner_auth', name: 'github' });
const RESET = Object.freeze({ id: 'reset', name: 'app' });
const STALE_SECONDS = 180;

export function githubSignInEnabled(env, githubUserId) {
  if (!assistantBootstrapEnabled(env)) return false;
  if (env.OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED === 'true') return true;
  const id = String(githubUserId ?? '');
  return /^[1-9]\d*$/.test(id) && String(env.ASSISTANT_GITHUB_SIGNIN_PILOT_IDS || '').split(',').some(listed => listed.trim() === id);
}
// Recorded per run, so assistants that were set up with Cloudflare Access keep their own flow.
export const usesGithubSignIn = state => Boolean(state?.createdThisRun?.some(r => r?.id === MARK.id && r.name === MARK.name));

export async function assistantUsesGithubSignIn(env, current, jobId) {
  if (!assistantBootstrapEnabled(env) || !isLaunchId(jobId) || !current?.cloudflare_account_id) return false;
  return usesGithubSignIn(await createAssistantBootstrapStore(env, current).read(jobId));
}

/** The exact plan and its one approval. Shown on the site's toolkit card and on the setup page. */
export function planMarkup({ siteSlug, jobId, csrf, escape, label = 'Add private assistant', again = false }) {
  const names = assistantResourceNames(siteSlug);
  return '<p>Change your website by asking for it. You approve every change before it goes live.</p>' +
    '<details open><summary>What this creates in your accounts</summary><ul>' +
    '<li><strong>GitHub</strong>: private repository <code>' + escape(names.repo) + '</code>, and a private GitHub App that can edit only <code>esp-' + escape(siteSlug) + '</code> and signs you in</li>' +
    '<li><strong>Cloudflare</strong>: Worker and database <code>' + escape(names.worker) + '</code>, Workers AI from your own allowance, and a workers.dev address if your account has none</li></ul>' +
    '<p>These fit Cloudflare\'s free limits. You pay Cloudflare directly for anything above them on a paid plan.</p></details>' +
    '<form action="/assistant-setup/add" method="POST"><input type="hidden" name="csrf" value="' + escape(csrf) + '">' +
    '<input type="hidden" name="id" value="' + escape(jobId) + '">' + (again ? '<input type="hidden" name="again" value="1">' : '') + '<p class="tk-actions"><button type="submit">' + escape(label) + '</button></p></form>' +
    '<p class="muted">Owner / invite beta. Next: allow it in Cloudflare, then create and install the App on GitHub.</p>';
}

const PROBLEMS = {
  assistant_worker_conflict: 'Your Cloudflare account already has an assistant for this site that was set up another way. It was left unchanged.',
  assistant_website_unverified: 'GitHub did not confirm the private repository for this website.',
  assistant_release_not_approved: 'This assistant version is not approved for release yet.',
  workers_subdomain_required: 'Cloudflare did not give your account a workers.dev address.',
  interrupted: 'The setup was interrupted.'
};

export function createGithubSignInRoutes({
  view, fail, escape, assertCsrf, formData, redirect, loadLiveJob, makeStore, freshToken, upstreamSha, now,
  provision = provisionGithubAssistant
}) {
  const setupPath = id => '/assistant-setup?id=' + encodeURIComponent(id);
  const connectPath = id => '/connect/cloudflare?purpose=assistant&job=' + encodeURIComponent(id);
  const granted = current => Number(current.cloudflare_assistant_grant) === 1 && Number(current.cloudflare_token_expires_at) > now() + 120;
  // A Refresh header, not a redirect: browsers apply this site's form-action rule to redirects after a form.
  const moveOn = (title, text, to, seconds = 0) => {
    const response = view(title, '<p role="status">' + text + '</p><p><a href="' + escape(to) + '">Continue</a></p>');
    response.headers.set('refresh', seconds + ';url=' + to);
    return response;
  };

  async function page({ env, current, job, state, back, waiting = false }) {
    const plan = (label, note = '') => view('Private website assistant', note +
      planMarkup({ siteSlug: job.site_slug, jobId: job.id, csrf: current.csrf, escape, label }) + back);
    if (!state) return plan('Add private assistant');
    // Someone who reloaded or left during the setup still goes on to GitHub by themselves.
    if (state.step === 'ready' && waiting) return moveOn('Your private assistant', 'Your assistant is set up. GitHub opens next.', state.workerOrigin + '/setup/github/start');
    if (state.step === 'ready')
      return view('Your private assistant', '<p>Your assistant is in your Cloudflare account. If you have not finished on GitHub, it continues where you left off.</p>' +
        '<p class="tk-actions"><a class="btn" rel="noopener" href="' + escape(state.workerOrigin) + '/">Open your assistant</a></p>' +
        '<p class="muted">A new Cloudflare address can take a few minutes to answer the first time.</p>' +
        (githubSignInEnabled(env, current.github_user_id) ? '<details><summary>Deleted the GitHub App or the assistant? Set it up again</summary>' +
          '<p>This connects a new GitHub App and signs everyone out. Delete the old App in GitHub yourself. Your website does not change.</p>' +
          planMarkup({ siteSlug: job.site_slug, jobId: job.id, csrf: current.csrf, escape, label: 'Set up again', again: true }) + '</details>' : '') + back);
    if (!githubSignInEnabled(env, current.github_user_id)) return view('Private website assistant', '<p>Assistant setup is paused. Nothing more is created until it opens again.</p>' + back);
    if (state.step === 'cf_grant') {
      if (granted(current)) return moveOn('Setting up your assistant', 'Setting up your assistant in your accounts. This usually takes under a minute. GitHub opens next.', '/assistant-setup/run?id=' + encodeURIComponent(job.id));
      return view('Allow assistant setup', '<p>Cloudflare has not allowed this setup yet, or the permission ran out. Your progress is kept.</p>' +
        '<p class="tk-actions"><a class="btn" href="' + escape(connectPath(job.id)) + '">Allow in Cloudflare</a></p>' + back);
    }
    if (state.step === 'create' && state.updatedAt > now() - STALE_SECONDS)
      return moveOn('Setting up your assistant', 'Still setting up your assistant.', setupPath(job.id) + '&waiting=1', 5);
    const code = state.step === 'create' ? 'interrupted' : state.errorCode;
    return plan('Try again', '<p role="status">' + escape(PROBLEMS[code] || 'Setup did not finish.') + ' Trying again continues from what already exists.' +
      (PROBLEMS[code] ? '' : ' <code>' + escape(code || 'unknown') + '</code>') + '</p>');
  }

  /** Press 1. Records the owner's approval of the plan shown with the button. Creates nothing by itself. */
  async function add(request, env, current) {
    const form = await formData(request);
    assertCsrf(request, form, current, env.ONBOARDING_ORIGIN);
    const loaded = await loadLiveJob(env, current, form.get('id'));
    if (loaded.error) return loaded.error;
    const { job } = loaded, store = makeStore(env, current);
    if (!githubSignInEnabled(env, current.github_user_id)) return fail('Assistant setup is not enabled on this environment.', 404);
    let state = await store.read(job.id);
    if (!state) {
      await store.start({ jobId: job.id, siteSlug: job.site_slug, runId: crypto.randomUUID(), upstreamSha: upstreamSha(env) });
      state = await store.advance(job.id, { step: 'cf_grant', createdThisRun: [MARK] });
      if (!state) return fail('Could not start the assistant setup. Try again.', 503);
    } else if (usesGithubSignIn(state) && state.step === 'ready' && form.get('again') === '1') {
      await store.advance(job.id, { step: 'cf_grant', createdThisRun: [...state.createdThisRun, RESET] });
    } else if (!usesGithubSignIn(state) || state.step === 'ready' ||
        (state.step === 'create' && state.updatedAt > now() - STALE_SECONDS)) {
      return redirect(setupPath(job.id));
    } else await store.advance(job.id, { step: 'cf_grant' });
    return granted(current) ? redirect(setupPath(job.id)) : moveOn('Allow assistant setup', 'Taking you to Cloudflare to allow this setup.', connectPath(job.id));
  }

  /** Runs once after press 2. A GET is safe here: it only carries out the plan the owner approved, and only one request can claim it. */
  async function run(env, current, request, context) {
    const loaded = await loadLiveJob(env, current, new URL(request.url).searchParams.get('id'));
    if (loaded.error) return loaded.error;
    const { job } = loaded, store = makeStore(env, current), state = await store.read(job.id);
    const runId = githubSignInEnabled(env, current.github_user_id) && usesGithubSignIn(state) && state.step === 'cf_grant' && granted(current) &&
      await store.claimRun(job.id, state.runId);
    if (!runId) return redirect(setupPath(job.id));
    const work = provisionAndSave({ env, current, job, store, state, runId });
    context?.waitUntil?.(work); // Cloudflare stops a request when the browser leaves; this lets the setup finish.
    return await work;
  }

  async function provisionAndSave({ env, current, job, store, state, runId }) {
    try {
      const [cloudflareToken, githubToken] = await Promise.all([
        freshToken({ env, session: current, provider: 'cloudflare' }), freshToken({ env, session: current, provider: 'github' })
      ]);
      const made = await provision({
        accountId: current.cloudflare_account_id, job, cloudflareToken, githubToken, env,
        reset: state.createdThisRun.some(r => r?.id === RESET.id),
        releaseSha: env.ASSISTANT_MANIFEST_RELEASE_SHA, bundleDigest: env.ASSISTANT_MANIFEST_BUNDLE_SHA256, upstreamSha: upstreamSha(env)
      });
      const saved = await store.advance(job.id, { runId, step: 'ready', assistantRepo: made.assistantRepo, workerName: made.workerName,
        d1Id: made.d1Id, workerOrigin: made.workerOrigin, createdThisRun: [...state.createdThisRun.filter(r => r?.id !== RESET.id), ...made.createdThisRun] });
      if (!saved || saved.workerOrigin !== made.workerOrigin) throw Error('receipt_not_saved');
      return redirect(made.reachable ? made.workerOrigin + '/setup/github/start' : setupPath(job.id));
    } catch (error) {
      const code = String(error?.message || 'setup_failed').slice(0, 80);
      console.error(JSON.stringify({ event: 'assistant_github_setup_failed', code }));
      await store.advance(job.id, { runId, step: 'failed', errorCode: code });
      return redirect(setupPath(job.id));
    }
  }

  return Object.freeze({ page, add, run });
}
