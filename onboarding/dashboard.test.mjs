import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardMarkup} from './dashboard.mjs';
import {accountId,bootstrap,connectCloudflare,csrfFrom,form,harness,jobRow,originalFetch,post,reviewDigest} from './worker-test-support.mjs';

const job=(over={})=>({id:'0f8fad5b-d9cb-469f-a165-70867728950e',customer_name:'Maple <Bakery>',site_slug:'maple',
  updated_at:1798761600,display_status:'live',can_edit:1,uploaded_zip:0,...over});

test('Home shows nothing until a launch is verified live',()=>{
  assert.equal(dashboardMarkup([],{}),'');
  assert.equal(dashboardMarkup([job({display_status:'pending_deployment'})],{}),'');
});

test('Home opens the visual editor for any live site and escapes the name',()=>{
  const html=dashboardMarkup([job()],{});
  assert.match(html,/Maple &lt;Bakery&gt;/);
  for(const over of [{},{uploaded_zip:1},{can_edit:0}])
    assert.match(dashboardMarkup([job(over)],{}),/href="\/imported-edit\?id=0f8fad5b[^"]*">Edit my website/);
  assert.match(html,/href="https:\/\/esp-maple-site\.pages\.dev\/">View live site/);
  assert.doesNotMatch(html,/assistant/i,'assistant stays hidden while its gate is off');
});

test('Worker Home becomes the dashboard after a verified launch, with setup still reachable',async()=>{
  const h=harness();globalThis.fetch=h.fetchFn;
  try{
    const {sessionCookie:cookie}=await bootstrap(h);await connectCloudflare(h,cookie);
    const home=async()=>(await h.request('/',{cookie})).text();
    const csrf=csrfFrom(await home());
    await h.request('/account',{method:'POST',cookie,body:form({csrf,accountId})});
    const preview=await h.request('/preview',{method:'POST',cookie,body:form({csrf,name:'Willow Studio'})});
    const id=new URL('https://x'+preview.headers.get('location')).searchParams.get('id');
    // Cloudflare's GitHub app can't be detected, so the step shows until a launch has proved it works.
    assert.match(await (await h.request('/review?id='+id,{cookie})).text(),/Install Workers &amp; Pages app/);
    await post(h,'/approve',cookie,{csrf,id,digest:await reviewDigest(h,cookie,id)});
    await h.request('/verify',{method:'POST',cookie,body:form({csrf,id})});
    assert.equal(jobRow(h).status,'live');
    const html=await home();
    assert.match(html,/<title>Home \|/);
    assert.match(html,/Verified live/);
    assert.match(html,/<summary>Launch another website<\/summary>[\s\S]*Preview my website/);
    assert.match(html,/Disconnect and sign out/);
    assert.doesNotMatch(html,/Workers &amp; Pages/);
    assert.match(html,/<iframe class="db-preview"[^>]*sandbox/);
    for(const path of ['/editor','/messages']){
      const res=await h.request(path,{cookie});
      assert.equal(res.status,303);assert.match(res.headers.get('location'),/\?id=/);
    }
    assert.equal((await h.request('/editor')).headers.get('location'),'/','signed out goes home');
  }finally{globalThis.fetch=originalFetch;h.sqlite.close();}
});
