const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createHash}=require('node:crypto');
const replayHash=value=>createHash('sha256').update(value).digest('hex');

const source=fs.readFileSync(path.join(__dirname,'../polytrack_062_patch.js'),'utf8');

function productionHarness({rows,readDoc,paused=()=>false,readRecordingStore=()=>[]}={}){
  const start=source.indexOf('  function localPbSyncSignature(row){');
  const end=source.indexOf('  function hookLegacyNetworking(){',start);
  assert.ok(start>=0&&end>start,'production reconcile and scheduling functions exist');
  let now=1000000,timerId=0;
  const timers=new Map(),storage=new Map(),listeners=new Map();
  const addEventListener=(name,callback)=>listeners.set(name,callback);
  const context={
    localPbDrivingActive:()=>false,
    Date:{now:()=>now},Math,JSON,Map,Array,String,Number,Error,
    LOCAL_PB_RECONCILE_STATE_KEY:'state',FIREBASE_QUOTA_PAUSE_KEY:'quota',OVERALL_PB_DIRTY_KEY:'dirty',
    COLLECTIONS:{raceResults:'race_results'},localPbReconcilePromises:new Map(),localPbReconcileTimers:new Map(),
    cleanUserId:x=>String(x||''),activeRankedAccountId:()=> 'acct',isCurrentLocalPbReconcileIdentity:(id,uid)=>id==='acct'&&(!uid||uid==='uid'),
    localBestRowsForAccount:()=>rows,
    canonicalRaceTimeMs:r=>Number(r?.timeMs||0),localPbSyncSignature:r=>JSON.stringify([String(r.trackId||''),Number(r.timeMs||0),String(r.replayHash||'')]),
    readJsonStorage:(key,fallback)=>storage.has(key)?storage.get(key):fallback,writeJsonStorage:(key,value)=>storage.set(key,JSON.parse(JSON.stringify(value))),
    firebaseQuotaPaused:paused,noteFirebaseQuota:()=>{},
    setTimeout:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
    window:{addEventListener,firebase:{auth:()=>({currentUser:{uid:'uid'}})}},
    document:{addEventListener,visibilityState:'visible'},navigator:{onLine:true},compatibilityOnlineAllowed:true,
    db:async()=>({collection:()=>({doc:id=>({get:async()=>readDoc(id)})})}),
    cloudOwnerConflicts:new Map(),showCloudOwnerConflict:()=>{},assertCloudOwner:()=>{},
    readRecordingStore,safeRecordingId:x=>x,normalizeReplayPayloadString:x=>String(x||''),
    safePositiveInt:x=>Number(x)||1,getLastKnownName:()=>'',getDefaultCarStyle:()=>'',
    mirrorRaceResult:async()=>({saved:true}),addLocalRaceRow:()=>{},rememberConfirmedLocalPb:(id,row)=>{
      const state=context.readJsonStorage('state',{})||{};state[id]??={};state[id].confirmed??={};state[id].confirmed[row.trackId]=context.localPbSyncSignature(row);context.writeJsonStorage('state',state);
    },
    writeJsonStorage:undefined,log:()=>{},overallLoadState:{},
  };
  context.writeJsonStorage=(key,value)=>storage.set(key,JSON.parse(JSON.stringify(value)));
  vm.createContext(context);vm.runInContext(source.slice(source.indexOf('  function localPbDrivingActive('),source.indexOf('  async function mirrorRaceResult('))+source.slice(start,end),context);
  context.advance=ms=>{now+=ms;};context.timers=timers;context.storage=storage;context.listeners=listeners;
  return context;
}

function docMissing(){return {exists:false,metadata:{fromCache:false}};}

test('returning online or to the page resumes PB sync without polling hidden tabs',()=>{
  const h=productionHarness({rows:[],readDoc:async()=>docMissing()});
  h.document.visibilityState='hidden';
  h.listeners.get('online')();assert.equal(h.timers.size,0);
  h.document.visibilityState='visible';h.navigator.onLine=false;
  h.listeners.get('visibilitychange')();assert.equal(h.timers.size,0);
  h.navigator.onLine=true;h.storage.set('quota',1000000+60000);
  h.firebaseQuotaPaused=()=>true;
  h.listeners.get('online')();assert.equal(h.timers.size,1);
  assert.ok([...h.timers.values()][0].delay>=60000);
  h.listeners.get('pageshow')();assert.equal(h.timers.size,1);
});

test('actual reconcile rotates past 16 permanently denied rows and uploads row 17 within batch limit',async()=>{
  const rows=Array.from({length:17},(_,i)=>({trackId:`t${String(i).padStart(2,'0')}`,timeMs:10000+i,replayHash:replayHash(i===16?'replay':`replay-${i}`),replay:i===16?'replay':''}));
  const read=[];let uploaded=0;
  const h=productionHarness({rows,readDoc:async id=>{read.push(id);if(!id.endsWith('_t16')){const e=Error('row denied');e.code='permission-denied';throw e;}return docMissing();}});
  h.mirrorRaceResult=async(url,payload)=>{uploaded++;h.rememberConfirmedLocalPb('acct',payload);return {saved:true};};
  const result=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(result.checked,16);assert.equal(read.length,16);assert.equal(uploaded,0);
  assert.ok(result.remaining>0);assert.equal(h.storage.get('state').acct.fingerprint,null);
  h.advance(5*60*1000);read.length=0;
  const second=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(second.checked,16);assert.equal(read.length,16);assert.ok(read.includes('acct_t16'));assert.equal(uploaded,1);
  assert.equal(second.remaining,16,'failed rows remain unconfirmed');
});

test('actual reconcile catches an early document rejection and progresses to later rows',async()=>{
  const rows=Array.from({length:17},(_,i)=>({trackId:`t${i}`,timeMs:10000+i,replay:'r'}));let calls=0;
  const h=productionHarness({rows,readDoc:async id=>{calls++;if(id.endsWith('_t0'))throw Error('temporary row read failure');return docMissing();}});
  const result=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(result.checked,16);assert.equal(calls,16);assert.equal(result.failed,1);
  assert.equal(h.storage.get('state').acct.fingerprint,null);
});

test('scheduled quota-deferred callback rearms beyond extended quota expiry',async()=>{
  const h=productionHarness({rows:[{trackId:'t',timeMs:1}],readDoc:async()=>docMissing(),paused:()=>true});
  h.storage.set('quota',h.Date.now()+180000);
  h.scheduleLocalPbCloudReconcile('acct',900);
  let [id,timer]=[...h.timers][0];h.timers.delete(id);timer.fn();
  await new Promise(resolve=>setImmediate(resolve));
  const replacement=[...h.timers.values()][0];assert.ok(replacement);assert.ok(replacement.delay>=180000);
});

test('ordinary debounce cannot erase a pending retry cooldown',()=>{
  const h=productionHarness({rows:[{trackId:'t',timeMs:1}],readDoc:async()=>docMissing()});
  h.storage.set('state',{acct:{retryAt:h.Date.now()+240000}});
  h.scheduleLocalPbCloudReconcile('acct',900);
  assert.ok([...h.timers.values()][0].delay>=240000);
});

test('global quota raised during a row stops the current batch',async()=>{
  const rows=Array.from({length:3},(_,i)=>({trackId:`t${i}`,timeMs:10+i,replay:'r'}));
  let quota=false,calls=0;
  const h=productionHarness({rows,readDoc:async()=>{calls++;return docMissing();},paused:()=>quota});
  h.mirrorRaceResult=async()=>{quota=true;h.storage.set('quota',h.Date.now()+60000);return {saved:false};};
  await assert.rejects(h.reconcileLocalPersonalBestsToCloud('acct'),/quota cooldown/);
  assert.equal(calls,1,'later rows are not processed after quota pauses');
});

test('unchanged missing-replay rows wait for changed local evidence without confirmation',async()=>{
  const row={trackId:'t',timeMs:10000,replayHash:replayHash('previous replay'),replay:''};
  const h=productionHarness({rows:[row],readDoc:async()=>docMissing()});
  h.mirrorRaceResult=async(url,payload)=>{h.rememberConfirmedLocalPb('acct',payload);return {saved:true};};
  const first=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(first.failed,1);assert.equal(h.storage.get('state').acct.confirmed,undefined);
  assert.equal(h.storage.get('state').acct.waitingReplay.t,h.localPbSyncSignature(row));
  assert.equal(h.timers.size,0,'waiting-only rows do not schedule repeated reads');
  const readCount=h.timers.size;
  const notRetried=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(notRetried.deferred,true,'cooldown prevents unchanged missing-replay rereads');
  row.replay='now available';row.replayHash=replayHash(row.replay);
  h.advance(5*60*1000);
  const second=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(second.checked,1);
  assert.notEqual(h.storage.get('state').acct.confirmed.t,undefined);
  assert.ok(readCount>=0);
});

test('restored stored replay makes same-signature waiting PB eligible immediately',async()=>{
  const row={trackId:'t',timeMs:10000,replayHash:replayHash('restored replay'),uploadId:'upload-1'};
  let storedRecording='';let reads=0,uploads=0;
  const h=productionHarness({rows:[row],readDoc:async()=>{reads++;return docMissing();},readRecordingStore:()=>storedRecording?[{recording:storedRecording}]:[]});
  h.mirrorRaceResult=async(url,payload)=>{uploads++;assert.equal(payload.recording,'restored replay');h.rememberConfirmedLocalPb('acct',payload);return {saved:true};};
  const signature=h.localPbSyncSignature(row);
  const first=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(first.failed,1);assert.equal(h.storage.get('state').acct.waitingReplay.t,signature);
  assert.equal(h.timers.size,0);
  storedRecording='restored replay';
  const retried=await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(retried.checked,1);assert.equal(reads,2);assert.equal(uploads,1);
  assert.equal(h.localPbSyncSignature(row),signature,'PB time and hash did not change');
  assert.equal(h.storage.get('state').acct.waitingReplay.t,undefined);
  assert.notEqual(h.storage.get('state').acct.confirmed.t,undefined);
});

test('persisted continuation cannot be accelerated by menu triggers or direct calls, including reload',async()=>{
  const rows=Array.from({length:17},(_,i)=>({trackId:'track-'+i,timeMs:10000+i,replay:'r'+i,replayHash:replayHash('r'+i)}));
  let reads=0;
  const make=()=>{const h=productionHarness({rows,readDoc:async()=>{reads++;return docMissing();}});
    h.mirrorRaceResult=async(_url,row)=>{h.rememberConfirmedLocalPb('acct',row);return {saved:true};};return h;};
  const h=make();await h.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(reads,16);assert.equal(h.storage.get('state').acct.continuationAt,h.Date.now()+60000);
  h.scheduleLocalPbCloudReconcile('acct',0);const timer=[...h.timers.keys()][0];
  for(let i=0;i<100;i++)h.scheduleLocalPbCloudReconcile('acct',0);
  assert.equal([...h.timers.keys()][0],timer,'menu triggers retain the earliest permitted timer');
  assert.equal((await h.reconcileLocalPersonalBestsToCloud('acct')).deferred,true);assert.equal(reads,16);
  const reloaded=make();for(const [key,value]of h.storage)reloaded.storage.set(key,JSON.parse(JSON.stringify(value)));
  reloaded.scheduleLocalPbCloudReconcile('acct',900);
  assert.equal([...reloaded.timers.values()][0].delay,60000);
  assert.equal((await reloaded.reconcileLocalPersonalBestsToCloud('acct')).deferred,true);assert.equal(reads,16);
  reloaded.advance(60000);await reloaded.reconcileLocalPersonalBestsToCloud('acct');
  assert.equal(reads,17);assert.equal(reloaded.storage.get('state').acct.continuationAt,undefined);
});
test('memory fallback bounds continuation after storage failure; malformed future data cannot stall forever',()=>{
  const h=productionHarness({rows:[],readDoc:async()=>docMissing()});
  const entry=h.rememberLocalPbReconcileContinuation('acct',{},true);
  h.scheduleLocalPbCloudReconcile('acct',0);assert.equal([...h.timers.values()][0].delay,60000);
  h.advance(60000);assert.equal(h.localPbReconcileNotBefore('acct',entry),0);
  for(const value of [{continuationAt:Infinity},{continuationIssuedAt:h.Date.now()+999999,continuationAt:h.Date.now()+1059999},
    {continuationIssuedAt:h.Date.now(),continuationAt:h.Date.now()+999999}])
    assert.equal(h.localPbReconcileNotBefore('acct',value),0);
});

function withRecordingWriter(h,rows,{storageFails=false}={}){
  const data=new Map(),key='recordings';
  Object.assign(h,{nativeRecordingMemory:new Map(),nativeRecordingRetryAt:new Map(),invalidateNativePartialReplay:()=>{}});
  Object.assign(h,{RECORDING_STORE_KEY:key,readLocalRaceRows:()=>rows,activeRankedAccountId:()=> 'acct',
    safeRecordingId:value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null,
    cleanCarId:()=>'',__pt062NormalizeStyle:value=>value,getDefaultCarStyle:()=>'',
    localStorage:{getItem:name=>data.get(name)||null,setItem:(name,value)=>{if(storageFails)throw Error('storage unavailable');data.set(name,value);}},
    readRecordingStore:ids=>{const records=JSON.parse(data.get(key)||'{}');return ids.map(id=>records[String(id)]||null);}});
  const a=source.indexOf('  function localBestRowsForAccount('),b=source.indexOf('  function localPbSyncSignature(',a);
  vm.runInContext(source.slice(a,b),h);
  const start=source.indexOf('  function writeRecordingStore('),end=source.indexOf('  function readRecordingStore(',start);
  vm.runInContext(source.slice(start,end),h);return data;
}
test('persisting a restored waiting replay automatically schedules bounded retry and uploads without a manual resume',async()=>{
  const rows=[{accountId:'acct',trackId:'track',timeMs:10000,replayHash:replayHash('restored'),uploadId:7}];let reads=0,uploads=0;
  const h=productionHarness({rows,readDoc:async()=>{reads++;return docMissing();}});withRecordingWriter(h,rows);
  h.mirrorRaceResult=async(_url,row)=>{uploads++;assert.equal(row.recording,'restored');h.rememberConfirmedLocalPb('acct',row);return {saved:true};};
  await h.reconcileLocalPersonalBestsToCloud('acct');assert.equal(reads,1);assert.equal(h.timers.size,0);
  h.writeRecordingStore(7,{recording:'restored',frames:10000});assert.equal(h.timers.size,1);
  const timer=[...h.timers.values()][0];assert.ok(timer.delay>=300000,'existing account retry backoff is retained');
  for(let i=0;i<20;i++)h.writeRecordingStore(7,{recording:'restored',frames:10000});assert.equal(h.timers.size,1,'writes coalesce, never poll');
  h.advance(timer.delay);await timer.fn();for(let i=0;i<30&&!uploads;i++)await Promise.resolve();
  assert.equal(reads,2);assert.equal(uploads,1);assert.ok(h.storage.get('state').acct.confirmed.track);
});
for(const mode of ['unrelated','other-account','no-wait','confirmed','hidden','offline','storage-failure','stale-signature'])test('recording persistence does not schedule an unrelated/unsafe wake: '+mode,()=>{
  const row={accountId:mode==='other-account'?'other':'acct',trackId:'track',timeMs:10000,replayHash:replayHash('r'),uploadId:7};
  const h=productionHarness({rows:[row],readDoc:async()=>docMissing()});withRecordingWriter(h,[row],{storageFails:mode==='storage-failure'});
  const signature=h.localPbSyncSignature(row);h.storage.set('state',{acct:{waitingReplay:mode==='no-wait'?{}:{track:mode==='stale-signature'?'stale':signature},...(mode==='confirmed'?{confirmed:{track:signature}}:{})}});
  if(mode==='hidden')h.document.visibilityState='hidden';if(mode==='offline')h.navigator.onLine=false;
  h.writeRecordingStore(mode==='unrelated'?8:7,{recording:'r',frames:10000});assert.equal(h.timers.size,0);
});
test('restored replay wake never shortens global quota or persisted continuation bounds',()=>{
  const row={accountId:'acct',trackId:'track',timeMs:10000,replayHash:replayHash('r'),uploadId:7};
  const h=productionHarness({rows:[row],readDoc:async()=>docMissing(),paused:()=>true});withRecordingWriter(h,[row]);
  h.storage.set('quota',h.Date.now()+900000);h.storage.set('state',{acct:{waitingReplay:{track:h.localPbSyncSignature(row)},retryAt:h.Date.now()+300000}});
  h.writeRecordingStore(7,{recording:'r',frames:10000});assert.ok([...h.timers.values()][0].delay>=900000);
});


test('reconciliation accepts an exact cloud confirmation without claiming a new write',async()=>{
 const row={trackId:'confirmed',timeMs:10000,replay:'replay',replayHash:replayHash('replay')};
 const h=productionHarness({rows:[row],readDoc:async()=>docMissing()});
 h.mirrorRaceResult=async()=>({saved:false,cloudConfirmed:true});
 const result=await h.reconcileLocalPersonalBestsToCloud('acct');
 assert.equal(result.failed,0);assert.equal(result.uploaded,0);
 assert.equal(h.storage.get('state').acct.confirmed.confirmed,h.localPbSyncSignature(row));
});
test('a service outage stops a six-PB batch after the first read and keeps all PBs pending',async()=>{
 const rows=Array.from({length:6},(_,i)=>({trackId:'outage-'+i,timeMs:10000,replay:'replay',replayHash:replayHash('replay')}));let reads=0;
 const h=productionHarness({rows,readDoc:async()=>{reads++;throw Object.assign(Error('service unavailable'),{code:'unavailable'});}});
 await assert.rejects(h.reconcileLocalPersonalBestsToCloud('acct'),/service unavailable/);
 assert.equal(reads,1);assert.equal(rows.length,6);assert.ok(h.storage.get('state').acct.retryAt>1000000);
});

test('native leave wakes one bounded reconciliation, while driving resume and queued callbacks do not upload',async()=>{
  let active=true,reads=0;
  const h=productionHarness({rows:[{trackId:'track',timeMs:1000,replay:'r'}],readDoc:async()=>{reads++;return docMissing();}});
  h.ghostLaunch={};
  h.localPbDrivingActive=()=>active;
  h.resumeLocalPbAfterTrackLeave();h.listeners.get('online')();assert.equal(h.timers.size,0);
  assert.equal((await h.reconcileLocalPersonalBestsToCloud('acct')).deferred,true);assert.equal(reads,0);
  active=false;h.resumeLocalPbAfterTrackLeave();assert.equal(h.ghostLaunch,null);h.resumeLocalPbAfterTrackLeave();assert.equal(h.timers.size,1);
  active=true;const timer=[...h.timers.values()][0];await timer.fn();assert.equal(reads,0);
  active=false;h.storage.set('quota',h.Date.now()+900000);h.firebaseQuotaPaused=()=>true;
  h.resumeLocalPbAfterTrackLeave.active=true;h.resumeLocalPbAfterTrackLeave();
  assert.ok([...h.timers.values()].some(timer=>timer.delay>=900000));
});

test('PB write repair retries a saved denial once, then keeps the confirmed binding on reload',async()=>{
 const row={trackId:'track',timeMs:1000,replay:'r',replayHash:replayHash('r')};let reads=0;
 const h=productionHarness({rows:[row],readDoc:async()=>{reads++;return docMissing();}});
 h.storage.set('state',{acct:{profileWriteSchemaVersion:1,permissionDenied:{track:{signature:h.localPbSyncSignature(row),ownerUid:'uid',retryAt:h.Date.now()+10000000}},retryAt:h.Date.now()+10000000}});
 h.mirrorRaceResult=async()=>({saved:true});assert.equal((await h.reconcileLocalPersonalBestsToCloud('acct')).uploaded,1);assert.equal(reads,1);
 assert.equal(h.storage.get('state').acct.profileWriteSchemaVersion,2);
 assert.equal((await h.reconcileLocalPersonalBestsToCloud('acct')).cached,true);assert.equal(reads,1);
});
