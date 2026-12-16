import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const section=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+1);assert.ok(start>=0&&end>start,a);return source.slice(start,end)};
function harness({linked=false,existing,change=false,host=true,fresh=false,onReady,onSignIn,onGet,lock=true,clear=true}={}){
  const user={uid:'owner'},records=[],history={a:linked?{confirmed:{t:1}}:{}};
  let requests=0;
  const auth={currentUser:fresh?null:user,async signInAnonymously(){
    auth.currentUser=user;onSignIn?.(auth);return {user};
  }};
  const env={
    window:{firebase:{auth:()=>auth,firestore:{FieldValue:{serverTimestamp:()=>1}}}},
    LOCAL_PB_RECONCILE_STATE_KEY:'p',cloudOwnerConflicts:new Map(),
    localStorage:{getItem:()=>null},readJsonStorage:()=>history,
    waitForInitialAuth:async()=>onReady?.(auth),observeRankedIdentity(){},
    navigator:{onLine:true,locks:{request:(k,opts,fn)=>fn(lock)}},onlineServicePageAllowed:()=>host,rankedBrokerUrl:()=>true,
    writeJsonStorage(){},
    firebaseQuotaPaused:()=>false,compatibilityOnlineAllowed:host,rankedEdgeAvailable:()=>true,
    activeRankedAccountId:()=>'a',ghostAccountVisit:1,previewStorageVisit:1,
    __pt062GetRememberedStyle:()=>'',getLastKnownName:()=>'Racer',makeUserPayload:()=>({nickname:'Racer',carStyle:'style',countryCode:null}),
    enforceSafeDisplayName:async name=>name,resolveManualNameOverride:async(d,id,name)=>name,
    claimCloudProfileName:async(d,tx,id,uid,data,name)=>name,legacyNameTransactions:new WeakSet(),
    showPublicNameAdjustment(){},setLastKnownName(){},noteFirebaseQuota(){},COLLECTIONS:{profilesPublic:'racers'},
    db:async()=>{requests++;return {collection:()=>({doc:id=>id}),runTransaction:fn=>fn({
      get:async()=>{onGet?.(history);if(change)env.ghostAccountVisit+=2;return {exists:!!existing,data:()=>existing}},
      set:(id,row)=>records.push({id,row})})}}
  };
  const api=runInNewContext(section('  function assertCloudOwner(','  function showCloudOwnerConflict(')+section('  function timedEventUser(','  // Join identity registration')+section('  function runFirebaseTransaction(','  // Active backend ruleset')+
    '\n({action:eventProfileAction,setup:setupEventProfile,blocker:eventEntryBlocker})',env);
  return {...api,history,records,requests:()=>requests,setup:(id,active)=>api.setup(id,active,auth.currentUser,async()=>clear)};
}
test('a restored owner can recreate only their own missing public profile',async()=>{
  const f=harness({linked:true});
  f.history.a.acknowledgedOwnerUid='owner';
  assert.equal(f.action('a',{code:'cloud-signin-restoration-required'}),'recover');
  assert.equal(f.action('a',{code:'event_profile_setup_required'}),'setup');
  await f.setup('a',()=>true);
  assert.equal(f.records[0].row.ownerUid,'owner');
  f.history.a.acknowledgedOwnerUid='other';
  assert.equal(f.action('a',{code:'event_profile_setup_required'}),'recover');
  await assert.rejects(f.setup('a',()=>true));assert.equal(f.records.length,1);
});
test('local only prompts explicit setup, confirmed racer gets recovery only',()=>{
 const e=harness(); assert.equal(e.action('a',{code:'cloud-signin-restoration-required'}),'setup');
 assert.equal(e.requests(),0);assert.equal(harness({linked:true}).action('a',{code:'cloud-signin-restoration-required'}),'recover');
 assert.equal(e.action('a',{code:'account-session-conflict'}),'recover');
 assert.equal(e.action('a',{code:'profile_not_owned'}),'recover');
 assert.equal(e.action('a',{code:'event_account_not_owned'}),'recover');
 assert.equal(e.action('a',{code:'event_profile_setup_required'}),'setup');
 assert.equal(e.action('a',{code:'unavailable'}),'');
});
test('unsupported document is routed to official game, not told to update',()=>{
 const e=harness({host:false});assert.equal(e.action('a',{}),'official');assert.doesNotMatch(e.blocker(),/update/i);
});
test('only an explicit, current setup creates a registered public racer',async()=>{
 const e=harness();await e.setup('a',()=>true);assert.equal(e.records.length,1);
 assert.equal(e.records[0].row.ownerUid,'owner');assert.equal(e.records[0].row.accountId,'a');
});
test('an existing public racer is never overwritten, even on retry',async()=>{
 const e=harness({existing:{ownerUid:'owner',accountId:'a',name:'Original'}});await e.setup('a',()=>true);assert.deepEqual(e.records,[]);
 const f=harness({existing:{ownerUid:'rival',accountId:'a'}});
 await assert.rejects(f.setup('a',()=>true),{code:'account-session-conflict'});assert.deepEqual(f.records,[]);
});
test('A to B to A, stale view and signed-out recovery cannot create a profile',async()=>{
 const e=harness({change:true});await assert.rejects(e.setup('a',()=>true));assert.deepEqual(e.records,[]);
 const f=harness();await assert.rejects(f.setup('a',()=>false));assert.equal(f.requests(),0);
 const g=harness({linked:true});await assert.rejects(g.setup('a',()=>true));assert.equal(g.requests(),0);
});
test('initial auth, sign-in and transaction cannot adopt a late session or owner',async()=>{
 const other=auth=>{auth.currentUser={uid:'different'}};
 for(const options of [{onReady:other},{onSignIn:other},{onGet:h=>{h.a={acknowledgedOwnerUid:'different'}}}]){
   const f=harness({fresh:true,...options});
   await assert.rejects(f.setup('a',()=>true));assert.deepEqual(f.records,[]);
 }
 const good=harness({fresh:true});
 await good.setup('a',()=>true);assert.equal(good.records[0].row.ownerUid,'owner');
});
test('a second tab or missing authority cannot start registration',async()=>{
 for(const opts of [{lock:false},{clear:false}]){
  const f=harness({fresh:true,...opts});
  await assert.rejects(f.setup('a',()=>true));assert.equal(f.requests(),0);
 }
});
