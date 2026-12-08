import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCustomerManifest,beginCustomerManifest,exchangeCustomerManifest,unsealCustomerApp,verifyCustomerInstallation,readCustomerManifest,finishCustomerManifest,customerManifestStore,CUSTOMER_MANIFEST_SCHEMA} from './customer-manifest.mjs';
import { DatabaseSync } from 'node:sqlite';
const target={appName:'site-assistant',ownerLogin:'ada',ownerId:1,repoName:'esp-site',repoId:42,ownerSub:'access-owner',origin:'https://assistant.example.com',upstreamSha:'a'.repeat(40)};
const kek='k'.repeat(64);
const app={id:7,slug:'site-assistant',name:target.appName,owner:{id:1,login:'ada'},public:false,permissions:{contents:'write',pull_requests:'write',metadata:'read'},events:[],pem:'-----BEGIN PRIVATE KEY-----\nfixture\n-----END PRIVATE KEY-----',client_secret:'discard-me'};
function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(CUSTOMER_MANIFEST_SCHEMA);
  const store=customerManifestStore({prepare(sql){return {bind(...args){return {async first(){return db.prepare(sql).get(...args)||null},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}}}}}});
  return {db,store};
}
test('manifest is private, exact and customer-origin; only necessary permissions',()=>{
  const m=buildCustomerManifest(target);
  assert.equal(m.public,false);
  assert.equal(m.redirect_url,target.origin+'/setup/github/callback');
  assert.deepEqual(m.default_permissions,{contents:'write',pull_requests:'write',metadata:'read'});
  assert.equal(m.hook_attributes.active,false);
});
test('atomic nonce claim, customer-only encrypted key, replay and target mismatch denied',async()=>{
  const {db,store}=fixture();
  const setup=await beginCustomerManifest({target,store,now:1000});
  let calls=0;
  const fetchFn=async()=>{calls++;return Response.json(app,{status:201})};
  await assert.rejects(exchangeCustomerManifest({target:{...target,repoId:43},store,state:setup.state,code:'validcode',kek,fetchFn,now:1001}),/manifest_state_invalid/);
  const result=await exchangeCustomerManifest({target,store,state:setup.state,code:'validcode',kek,fetchFn,now:1001});
  assert.equal(result.appId,7);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE KEY|discard-me/);
  const row=db.prepare('SELECT * FROM assistant_manifest_setup').get();
  assert.equal(row.status,'created');
  assert.doesNotMatch(JSON.stringify(row),/PRIVATE KEY|discard-me|validcode/);
  assert.equal((await unsealCustomerApp(target,kek,JSON.parse(row.sealed_json))).pem,app.pem);
  assert.equal((await unsealCustomerApp({...target,upstreamSha:'b'.repeat(40)},kek,JSON.parse(row.sealed_json))).pem,app.pem);
  await assert.rejects(unsealCustomerApp({...target,repoId:43},kek,JSON.parse(row.sealed_json)));
  await assert.rejects(exchangeCustomerManifest({target,store,state:setup.state,code:'validcode',kek,fetchFn,now:1002}),/manifest_state_invalid/);
  assert.equal(calls,1);
});
test('expired state and wrong owner response fail closed',async()=>{
  const {store}=fixture();
  const setup=await beginCustomerManifest({target,store,now:1000});
  const fetchFn=async()=>Response.json({...app,owner:{id:2,login:'other'}},{status:201});
  await assert.rejects(exchangeCustomerManifest({target,store,state:setup.state,code:'validcode',kek,fetchFn,now:901001}),/manifest_state_invalid/);
  await assert.rejects(exchangeCustomerManifest({target,store,state:setup.state,code:'validcode',kek,fetchFn,now:1001}),/manifest_exchange_needs_reconciliation/);
});
test('installation discovered without pasted IDs; exact one repo verified with metadata-only token',async()=>{
  const calls=[];
  const fetchFn=async(url,init)=>{
    calls.push({url,method:init.method,body:init.body});
    if(url.endsWith('/installation')) return Response.json({id:99,app_id:7,account:{id:1},repository_selection:'selected',permissions:app.permissions});
    if(url.endsWith('/access_tokens')) return Response.json({token:'temporary',permissions:{metadata:'read'}},{status:201});
    if(url.includes('/repositories?'))return Response.json({total_count:1,repositories:[{id:42}]});
    return new Response(null,{status:204});
  };
  assert.deepEqual(await verifyCustomerInstallation({target,app,fetchFn,signAppJwt:async()=> 'jwt'}),{installationId:99,repositoryId:42});
  assert.deepEqual(JSON.parse(calls[1].body),{permissions:{metadata:'read'}});
  assert.equal(calls.at(-1).method,'DELETE');
  await assert.rejects(verifyCustomerInstallation({target,app,signAppJwt:async()=> 'jwt',fetchFn:async(url,init)=>url.includes('/repositories?')?Response.json({total_count:2,repositories:[{id:42},{id:43}]}):fetchFn(url,init)}),/manifest_install_unverified/);
});


test('pinned release mismatch rejects pending callback, installed credential survives approved release change',async()=>{
  const {store}=fixture();
  const setup=await beginCustomerManifest({target,store,now:1000});
  const changed={...target,upstreamSha:'b'.repeat(40)};
  await assert.rejects(exchangeCustomerManifest({target:changed,store,state:setup.state,code:'validcode',kek,now:1001,fetchFn:async()=>{throw Error('must not call provider')}}),/manifest_state_invalid/);
  await exchangeCustomerManifest({target,store,state:setup.state,code:'validcode',kek,now:1001,fetchFn:async()=>Response.json(app,{status:201})});
  const fetchFn=async(url)=>{
    if(url.endsWith('/installation')) return Response.json({id:99,app_id:7,account:{id:1},repository_selection:'selected',permissions:app.permissions});
    if(url.endsWith('/access_tokens')) return Response.json({token:'temporary',permissions:{metadata:'read'}},{status:201});
    if(url.includes('/repositories?'))return Response.json({total_count:1,repositories:[{id:42}]});
    return new Response(null,{status:204});
  };
  assert.deepEqual(await finishCustomerManifest({target,store,kek,fetchFn,signAppJwt:async()=> 'jwt'}),{installationId:99,repositoryId:42});
  const read=await readCustomerManifest({target:changed,store,kek});
  assert.equal(read.status,'installed');
  assert.equal(read.installationId,99);
  assert.equal(read.app.pem,app.pem);
  await assert.rejects(beginCustomerManifest({target:changed,store,now:99999999}),/manifest_already_started/);
});
