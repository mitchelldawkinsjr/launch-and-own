// M3 #240: customer-only browser setup. The caller has already checked the
// configured Access owner JWT and POST CSRF. No public bootstrap or central callbacks.
import { buildCustomerManifest, customerManifestStore, readCustomerManifest,
  beginCustomerManifest, exchangeCustomerManifest, finishCustomerManifest } from './customer-manifest.mjs';

const escape = s => String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const baseHeaders = {'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'};
function page(body,status=200,githubForm=false) {
  return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Private assistant setup</title>'+body,{
    status,headers:{...baseHeaders,'content-type':'text/html; charset=utf-8',
      'content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action "+(githubForm?"https://github.com":"'self'")}
  });
}
const redirect = () => new Response(null,{status:303,headers:{...baseHeaders,location:'/setup/github'}});
const unavailable = () => page('<h1>Setup needs attention</h1><p>The assistant could not verify this setup. No editor access has been enabled. Return to your installation guide.</p>',503);

export function manifestEnabled(env) { return env.CUSTOMER_MANIFEST_SETUP === 'on'; }
export async function customerManifestContext(env,url,sub) {
  if(!manifestEnabled(env)) return null;
  if(url.origin!==env.ASSISTANT_ORIGIN || sub!==env.OWNER_SUB ||
      env.GH_APP_ID || env.GH_INSTALLATION_ID || env.GH_APP_PRIVATE_KEY || !env.DB)
    throw Error('manifest_context_invalid');
  const target={
    appName:env.MANIFEST_APP_NAME, ownerLogin:env.WEBSITE_OWNER,
    ownerId:Number(env.OWNER_GITHUB_ID), repoName:env.WEBSITE_REPO,
    repoId:Number(env.WEBSITE_REPO_ID), ownerSub:sub,origin:env.ASSISTANT_ORIGIN,
    upstreamSha:env.UPSTREAM_SHA
  };
  buildCustomerManifest(target); // fail before accessing D1 on invalid target
  const store=customerManifestStore(env.DB);
  const current=await readCustomerManifest({target,store,kek:env.KEK});
  return {target,store,current,kek:env.KEK};
}

// Only install-verified credentials are made available to the existing edit
// library. Do not persist plaintext, mutate the real env or enable a legacy fallback.
export function manifestRuntimeEnv(env,ctx) {
  if(ctx?.current.status!=='installed' || !ctx.current.app ||
      !Number.isSafeInteger(ctx.current.installationId) || ctx.current.installationId<=0)
    throw Error('manifest_install_unverified');
  return Object.assign(Object.create(env),{
    GH_APP_ID:String(ctx.current.app.id),
    GH_INSTALLATION_ID:String(ctx.current.installationId),
    GH_APP_PRIVATE_KEY:ctx.current.app.pem
  });
}

export async function customerManifestRoute(request,url,form,ctx,{csrf,fetchFn=fetch,now=Date.now()}={}) {
  const setupPath=url.pathname==='/setup/github' || url.pathname.startsWith('/setup/github/');
  if(ctx.current.status==='installed') {
    return setupPath ? page('<p>Setup is complete. <a href="/">Open your assistant</a>.</p>',404) : null;
  }
  if(!setupPath && !(request.method==='GET' && url.pathname==='/'))
    return unavailable();
  const formFor = (path,label) => '<form method="post" action="'+path+'"><input type="hidden" name="csrf" value="'+escape(csrf)+'"><button>'+label+'</button></form>';
  try {
    if(request.method==='GET' && url.pathname==='/setup/github/callback') {
      await exchangeCustomerManifest({target:ctx.target,store:ctx.store,kek:ctx.kek,
        state:url.searchParams.get('state'),code:url.searchParams.get('code'),fetchFn,now});
      return redirect();
    }
    if(request.method==='POST' && url.pathname==='/setup/github/begin') {
      const result=await beginCustomerManifest({target:ctx.target,store:ctx.store,now});
      return page('<h1>Create your private GitHub App</h1><p>GitHub will ask you to approve the App creation.</p>'+
        '<form method="post" action="'+escape(result.action)+'"><input type="hidden" name="manifest" value="'+
        escape(JSON.stringify(result.manifest))+'"><button>Create on GitHub</button></form>',200,true);
    }
    if(request.method==='POST' && url.pathname==='/setup/github/verify') {
      await finishCustomerManifest({target:ctx.target,store:ctx.store,kek:ctx.kek,fetchFn});
      return new Response(null,{status:303,headers:{...baseHeaders,location:'/'}});
    }
    if(request.method==='GET' && (url.pathname==='/' || url.pathname==='/setup/github')) {
      const repo=escape(ctx.target.ownerLogin+'/'+ctx.target.repoName);
      if(ctx.current.status==='created') {
        const install='https://github.com/apps/'+encodeURIComponent(ctx.current.app.slug)+'/installations/new';
        return page('<h1>Connect your website</h1><p><a href="'+install+'" rel="noopener noreferrer">Install your GitHub App</a> using Only select repositories → '+repo+'. Return here afterward.</p>'+
          formFor('/setup/github/verify','Verify connection'));
      }
      if(ctx.current.status==='claimed') return unavailable();
      return page('<h1>Enable your private website assistant</h1><p>Create an App owned by your GitHub account for '+repo+
        '. It receives contents and pull requests write access, metadata read access, and no webhooks. Review the repository permissions on GitHub. Credentials stay encrypted in your own database. You approve website changes.</p>'+
        (ctx.current.status==='pending'?'<p>A setup is pending. Use its existing GitHub approval page; you can start again when it expires after 15 minutes.</p>':'')+
        formFor('/setup/github/begin','Create private GitHub App'));
    }
    return page('<p>Setup action not found.</p>',404);
  } catch { return unavailable(); }
}
