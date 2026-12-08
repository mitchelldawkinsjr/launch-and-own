import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverAssistantAccess, reviewAccessApplications, planAssistantAccess } from './assistant-access-discovery.mjs';
const target = { accountId: 'a'.repeat(32), workerId: 'lo-assistant-site', origin: 'https://lo-assistant-site.acct.workers.dev' };
const app = { id: 'app-1', aud: 'b'.repeat(64), type: 'self_hosted', destinations: [{ type: 'worker', worker_id: target.workerId }] };
test('exact Access app discovered; never treats existence as policy or identity verification', () => {
  assert.deepEqual(reviewAccessApplications([app], target), { status: 'existing_app', appId: 'app-1', aud: app.aud });
  assert.equal(reviewAccessApplications([app, app], target).status, 'manual_review');
  assert.equal(reviewAccessApplications([{...app, destinations: [{...app.destinations[0], overrides:[{behavior:'public',path_pattern:'/*'}]}]}], target).status, 'manual_review');
  assert.equal(reviewAccessApplications([{destinations:[{type:'all_workers'}]}], target).status, 'manual_review');
  assert.equal(reviewAccessApplications([], target).status, 'no_exact_app');
});
test('Access discovery is bounded GET-only and denies missing grant', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({url, method:init.method});
    return Response.json({success:true, result: url.endsWith('organizations') ? {auth_domain:'team.cloudflareaccess.com'} : [app]});
  };
  const found = await discoverAssistantAccess({...target,token:'test',fetchFn});
  assert.equal(found.status,'existing_app');
  assert.equal(found.teamDomain,'team.cloudflareaccess.com');
  assert.ok(calls.every(c=>c.method==='GET' && c.url.includes('/accounts/'+target.accountId+'/')));
  assert.equal((await discoverAssistantAccess({...target,token:'test',fetchFn:async()=>new Response(null,{status:403})})).status,'permission_required');
  assert.equal((await discoverAssistantAccess({...target,token:''})).status,'permission_required');
});
test('provisioning is a review-only exact worker and owner email plan', () => {
  const plan = planAssistantAccess({...target,ownerEmail:'owner@example.com',discovery:{status:'no_exact_app',teamDomain:'team.cloudflareaccess.com',target:{accountId:target.accountId,workerId:target.workerId,hostname:new URL(target.origin).hostname}}});
  assert.equal(plan.canWrite,false);
  assert.equal(plan.status,'review_required');
  assert.deepEqual(plan.application.destinations,[{type:'worker',worker_id:target.workerId}]);
  assert.deepEqual(plan.policy.include,[{email:{email:'owner@example.com'}}]);
  assert.equal(planAssistantAccess({...target,ownerEmail:'owner@example.com',discovery:{status:'existing_app'}}).status,'manual_review');
  assert.throws(()=>reviewAccessApplications([], {...target,origin:'https://evil.example/'}),/invalid_access_target/);
});


test('discovery from another account or worker cannot be used to plan writes',()=>{
  const discovery={status:'no_exact_app',teamDomain:'team.cloudflareaccess.com',target:{accountId:target.accountId,workerId:'another-worker',hostname:new URL(target.origin).hostname}};
  assert.equal(planAssistantAccess({...target,ownerEmail:'owner@example.com',discovery}).status,'manual_review');
});
