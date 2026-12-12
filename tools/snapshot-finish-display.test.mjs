import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8').replace(/\r\n/g,'\n');
function section(start,end){const i=source.indexOf(start);assert.ok(i>=0);const j=source.indexOf(end,i);assert.ok(j>i);return source.slice(i,j);}
function finishContext(rows,local=[],options={}){
  const accountId='me',trackId='summer1',hash='a'.repeat(64),saved=[];
  const board={entries:rows,complete:true,totalEntries:rows.length,source:'public-backup',snapshotGeneration:101,...options.board};
  const context=vm.createContext({Date,Math,Number,String,Boolean,Array,Map,trackId,
    body:JSON.stringify({recording:'recorded-run'}),urlObj:new URL('https://example.test/leaderboard'),
    ghostAccountVisit:0,ghostAuthVisit:0,nativeWeeklySelection:null,trackCacheGeneration:1,
    document:{body:{classList:{contains:()=>false}},querySelector:()=>null},setTimeout:()=>{},
    publicSnapshotGeneration:101,nativeRecordingEpoch:3,rankedTrackNavigationEpoch:4,
    window:{firebase:{auth:()=>({currentUser:{uid:'uid-a'}})}},
    activeRankedAccountId:()=>context.viewer,viewer:accountId,eventUi:options.eventUi||null,
    readTrackSnapshotCache:()=>options.missing?null:board,parsePayload:JSON.parse,normalizeReplayPayloadString:x=>x,
    sha256Hex:async()=>{options.duringHash?.(context);return options.hash??hash;},log:()=>{},
    canonicalRaceTimeMs:row=>row?.timeMs||0,readLocalRaceRows:()=>local,safeRecordingId:id=>id,buildRecordingId:()=>99,nextUploadId:()=>98,
    mirrorRaceResult:async(url,body)=>{const result={accountId,trackId,timeMs:55,frames:55,uploadId:99,...options.result};
      saved.push(JSON.parse(body).recording);options.duringSave?.(context);return result;}});
  context.saved=saved;context.board=board;
  vm.runInContext(section('  function localTrackDisplayEntries(', '  function computeTrackTopEntries('),context);
  vm.runInContext(section('  async function confirmedNativeFinishPosition(', '  function makeLeaderboardPayload('),context);
  const start=source.indexOf('        const scope={viewer:activeRankedAccountId()');
  const end=source.indexOf('\n      }\n      hinted.userTokenHash',start);
  assert.ok(start>0&&end>start);
  vm.runInContext('async function finish(){'+source.slice(start,end)+'\n}',context);
  return context;
}
const confirmed={accountId:'me',trackId:'summer1',timeMs:55,frames:55,rank:1,
  replayHash:'a'.repeat(64),runVerified:true,integrityVerified:true};
test('first finish saves the exact replay but no rank from absent, empty, stale, partial or device-only boards',async()=>{
  const variants=[
    [[],{missing:true}],[[],{}],[[confirmed],{board:{complete:false}}],
    [[confirmed],{board:{snapshotGeneration:100}}],[[confirmed],{board:{source:'local'}}],
    [[confirmed],{board:{totalEntries:2}}],[[{...confirmed,localPending:true}],{}],
    [[{...confirmed,runVerified:false}],{}],[[{...confirmed,integrityVerified:false}],{}],
    [[{...confirmed,accountId:'other',name:'Same Name'}],{}],[[{...confirmed,trackId:'summer2'}],{}]
  ];
  for(const [rows,options] of variants){
    const context=finishContext(rows,[],options);
    assert.equal(await context.finish(),99);
    assert.deepEqual(context.saved,['recorded-run']);
  }
});
test('true snapshot first place and authoritative ties retain their published ranks',async()=>{
  const one=await finishContext([confirmed]).finish();
  assert.equal(one.newPosition,1);assert.equal(one.previousPosition,1);
  const tied=[{...confirmed,accountId:'winner',timeMs:44,frames:44},{...confirmed,rank:2},
    {...confirmed,accountId:'other',rank:2}];
  const result=await finishContext(tied).finish();
  assert.equal(result.newPosition,2);assert.equal(result.previousPosition,2);
});
test('wrong replay, denied upload, track change, generation rollover and account swaps cannot animate place',async()=>{
  const variants=[
    {hash:'b'.repeat(64)},{result:{permissionDenied:true,uploadId:99},hash:'b'.repeat(64)},
    {result:{cancelled:true}},{result:{frames:56}},
    {duringSave:context=>{context.viewer='other';}},
    {duringSave:context=>{context.rankedTrackNavigationEpoch++;}},
    {duringHash:context=>{context.publicSnapshotGeneration++;}},
    {duringHash:context=>{context.window.firebase.auth=()=>({currentUser:{uid:'uid-b'}});}}
  ];
  for(const options of variants){const context=finishContext([confirmed],[],options);
    assert.equal(await context.finish(),99);assert.deepEqual(context.saved,['recorded-run']);}
  assert.doesNotMatch(source,/uploadId:nextUploadId\(\),previousPosition:1,newPosition:1/);
});

test('published verified PB is retained until a genuinely faster local PB exists',()=>{
  const design={version:7,theme:'crimson'};
  const published={accountId:'me',timeMs:55,frames:55,runVerified:true,profileCosmetics:design};
  const local=[{accountId:'me',trackId:'summer1',timeMs:55,frames:55,uploadId:98}];
  const context=finishContext([published],local);
  assert.equal(context.localTrackDisplayEntries('summer1',[published],'me')[0].runVerified,true);
  local.push({accountId:'me',trackId:'summer1',timeMs:45,frames:45,uploadId:99});
  const rows=context.localTrackDisplayEntries('summer1',[published],'me');
  assert.equal(rows.length,1);assert.equal(rows[0].localPending,true);assert.equal(rows[0].runVerified,false);
  assert.equal(rows[0].profileCosmetics,design);assert.equal(rows[0].timeMs,45);
});

test('a submitted PB missing from the snapshot is not mislabeled device-only',()=>{
  const replayHash='a'.repeat(64);
  const local=[{accountId:'me',trackId:'summer1',timeMs:45,frames:45,replayHash,uploadId:99}];
  const context=finishContext([{accountId:'me',timeMs:55,frames:55,runVerified:true}],local);
  context.LOCAL_PB_RECONCILE_STATE_KEY='confirmations';
  context.readJsonStorage=()=>({me:{confirmed:{summer1:JSON.stringify(['summer1',45,replayHash])}}});
  vm.runInContext(section('  function localPbSyncSignature(', '  function localPbHasAvailableReplay(')+
    section('  function runStatus(', '  function matchNativeResult('),context);
  const row=context.localTrackDisplayEntries('summer1',[{accountId:'me',timeMs:55,runVerified:true}],'me')[0];
  assert.equal(row.cloudConfirmed,true);assert.equal(row.runVerified,false);
  assert.equal(context.runStatus(row),'submitted');
  local[0].replayHash='b'.repeat(64);
  const changed=context.localTrackDisplayEntries('summer1',[{accountId:'me',timeMs:55}],'me')[0];
  assert.equal(changed.cloudConfirmed,false);assert.equal(context.runStatus(changed),'local');
});
test('track row conversion keeps published cosmetic designs without profile reads',()=>{
  const design={version:7,theme:'crimson'};
  const context=vm.createContext({Map,Array,String,Number,Math,
    safePositiveInt:(x,f)=>Number(x)||f,canonicalRaceTimeMs:row=>row.timeMs,
    safeDisplayName:x=>x,getLastKnownName:()=>'',__pt062NormalizeStyle:x=>x,__pt062GetRememberedStyle:()=>'',
    safeRecordingId:id=>id,extractCarId:()=>'',normalizeCarColorId:x=>x,pbTimestamp:()=>1,buildRecordingId:()=>99});
  vm.runInContext(section('  function computeTrackTopEntries(', '  async function hydrateDisplayNames('),context);
  const rows=context.computeTrackTopEntries([{accountId:'other',trackId:'summer1',timeMs:10,frames:10,profileCosmetics:design}], 'summer1');
  assert.equal(rows[0].profileCosmetics,design);
});
test('native snapshot and local rows identify only the current racer as self',()=>{
  const context=vm.createContext({Date,String,Number,Array,Boolean,
    safePositiveInt:(x,f)=>Number(x)||f,canonicalRaceTimeMs:row=>row.timeMs,buildRecordingId:()=>1,
    safeRecordingId:id=>id,getLastKnownName:()=>'',__pt062NormalizeStyle:x=>x,__pt062GetRememberedStyle:()=>'',
    pbTimestamp:()=>1,normalizeCarColorId:x=>x,extractCarId:()=>'',activeRankedAccountId:()=> 'me'});
  vm.runInContext(section('  function enrichLegacyLeaderboardEntries(', '\n  function '),context);
  const rows=context.enrichLegacyLeaderboardEntries([{userId:'other',timeMs:10},{accountId:'me',timeMs:20,localPending:true}]);
  assert.equal(rows[0].isSelf,false);assert.equal(rows[1].isSelf,true);
});
test('missing cosmetic lookup preserves native verified state; local PB stays pending',()=>{
  const make=(verified,status)=>{const classes=new Set(verified?['verified']:['pending']);const label={textContent:''};const icon={getAttribute:()=>'',hidden:false};return {dataset:status?{sqRunStatus:status}:{},childNodes:[],classList:{contains:x=>classes.has(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)},querySelector:x=>x==='img'?icon:label,getAttribute:()=>'',setAttribute:()=>{},label,classes};};
  const verified=make(true),local=make(false,'local'),waiting=make(false);
  const context=vm.createContext({document:{querySelectorAll:()=>[verified,local,waiting]},updateNearbyGhostButton:()=>{},Node:{TEXT_NODE:3},Array});
  vm.runInContext(section('  function syncIntegrityStateLabels(', '\n  let nativeDecorationLookupCache'),context);
  context.syncIntegrityStateLabels();
  assert.equal(verified.classes.has('verified'),true);assert.equal(verified.label.textContent,'');
  assert.equal(local.label.textContent,'LOCAL PB');assert.equal(waiting.label.textContent,'WAITING');
});

test('verification labels put the local PB date first and verification status last without a timezone',()=>{
 const at=Date.parse('2026-10-20T01:15:30.000Z');
 const states=['verified','unchecked'].map(status=>({
  dataset:{sqRunStatus:status,sqPbAt:String(at)},title:'',childNodes:[],attributes:{},
  classList:{contains:()=>false,toggle:()=>{}},querySelector:selector=>selector==='img'?null:{textContent:''},
  getAttribute(name){return this.attributes[name];},setAttribute(name,value){this.attributes[name]=value;}
 }));
 const context=vm.createContext({document:{querySelectorAll:()=>states},updateNearbyGhostButton:()=>{},Node:{TEXT_NODE:3},Date});
 vm.runInContext(section('  function syncIntegrityStateLabels(', '\n  let nativeDecorationLookupCache'),context);
 context.syncIntegrityStateLabels();
 const exact=new Date(at).toLocaleString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',minute:'2-digit'});
 for(const state of states){assert.ok(state.title.startsWith(exact+' - '));assert.equal(state.attributes['aria-label'],state.title);assert.doesNotMatch(state.title,/GMT|UTC/);}
 assert.match(states[0].title,/ - Run verified$/);assert.match(states[1].title,/ - Verification pending$/);
});

test('would-place compares a full field once per competitor and never promotes the local PB',()=>{
  const rows=['one','two','three','me'].map((accountId,i)=>({...confirmed,accountId,timeMs:[42,55,55,90][i]}));
  const c=finishContext(rows);
  const compare=()=>c.finishComparison('summer1',confirmed,{generation:101},c.board);
  assert.equal(compare(),2);
  c.board.entries[1].accountId='ahead';assert.equal(compare(),3);
  c.board.entries[3].timeMs=50;assert.equal(compare(),null);
  c.board.entries[3].timeMs=90;
  for(const bad of [{accountId:'one'},{trackId:'daily'},{localPending:true},{timeMs:0}]){
    c.board.entries[3]={...confirmed,timeMs:90,...bad};assert.equal(compare(),null);
  }
  for(const bad of [{filtered:true},{totalEntriesExact:false},{complete:false},{totalEntries:6},{snapshotGeneration:100},{source:'local'}]){
    const ctx=finishContext([rows[0]],[],{board:bad});
    assert.equal(ctx.finishComparison('summer1',confirmed,{generation:101},ctx.board),null);
  }
});
test('return to A, refreshed board during hashing and event visits suppress a normal placement',async()=>{
  for(const options of [
    {duringSave:c=>{c.ghostAccountVisit+=3;}},
    {duringHash:c=>{c.ghostAuthVisit+=3;}},
    {duringHash:c=>{c.trackCacheGeneration++;}},
    {eventUi:{finishPositions:()=>null,isEntered:()=>true}},
    {duringSave:c=>{c.nativeWeeklySelection={trackId:'summer1'};}}
  ]){
    const c=finishContext([confirmed],[],options);
    assert.equal(await c.finish(),99);
    assert.deepEqual(c.saved,['recorded-run']);
  }
});
test('missing board updates in place, without a second submission or stale session leak',async()=>{
  const c=finishContext([{...confirmed,accountId:'rival',timeMs:44}],[],{board:{complete:false},result:{permissionDenied:true}});
  const queue=[],labels=[];
  c.setTimeout=cb=>queue.push(cb);
  const host={isConnected:true,querySelector:()=>({textContent:'00:00.055',after:l=>labels.push(l)})};
  c.document.querySelector=()=>host;
  c.document.createElement=()=>({style:{},setAttribute(){},remove(){this.removed=true;}});
  assert.equal(await c.finish(),99);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(labels[0].textContent,/pending/);
  c.board.complete=true;c.trackCacheGeneration++;queue.shift()();
  assert.match(labels[0].textContent,/Would place #2/);
  c.ghostAccountVisit+=3;queue.shift()();
  assert.equal(labels[0].removed,true);assert.equal(labels.length,1);
  assert.deepEqual(c.saved,['recorded-run']);
});

test('signed out, changed board during hashing and suppressed event rank cannot fabricate first place',async()=>{
  const out=finishContext([confirmed]);out.window.firebase.auth=()=>({currentUser:null});
  assert.equal(await out.finish(),99);assert.deepEqual(out.saved,['recorded-run']);
  const rotated=finishContext([confirmed],[],{duringHash:c=>c.trackCacheGeneration++});
  assert.equal(await rotated.finish(),99);
  const event=finishContext([confirmed],[],{eventUi:{finishPositions:()=>null,isEntered:()=>true}});
  assert.equal(await event.finish(),99);
});
test('complete local comparison matches the native display ordering across track scopes',()=>{
  const c=finishContext([]);
  for(const trackId of ['summer1','extra','custom']){
    const result={...confirmed,trackId};
    const rows=[['aaa',55],['zzz',55],['rrr',43],['ooo',44],['me',60]].map(([accountId,timeMs])=>({
      ...result,accountId,timeMs,runVerified:accountId!=='ooo'
    }));
    const board={...c.board,totalEntries:rows.length,entries:rows};
    const merged=[...rows.filter(r=>r.accountId!=='me'),result];
    const expected=c.visibleTrackEntries(merged,false,'me').find(r=>r.accountId==='me').rank;
    assert.equal(expected,4);
    assert.equal(c.finishComparison(trackId,result,{generation:101},board),expected);
    assert.equal(c.finishComparison(trackId,result,{generation:101},{...board,complete:false}),null);
  }
});

test('immediate Play uses at most one complete same-package page, with late visit rejection',async()=>{
  for(const mode of ['ok','partial','wrong-course','rotated','revisit','offline','wrong-total','not-certified']){
    const c=finishContext([],[],{missing:true}),queue=[],labels=[];
    c.setTimeout=cb=>queue.push(cb);
    c.document.querySelector=()=>host;
    const host={isConnected:true,querySelector:()=>({textContent:'00:00.055',after:l=>labels.push(l)})};
    c.document.createElement=()=>({style:{},setAttribute(){},remove(){this.removed=true;}});
    let calls=0,epoch=4;
    c.publicSnapshotReaderPromise=Promise.resolve({
      packageInfo:()=>({epoch,generation:101,baseUrl:'local'}),
      trackWindow:async(id,{limit})=>{
        calls++;
        if(mode==='revisit')c.ghostAccountVisit+=3;
        if(mode==='rotated')epoch++;
        if(mode==='offline')throw Error('offline');
        return {trackId:mode==='wrong-course'?'other':id,offset:0,complete:true,sourceComplete:true,
          totalEntriesExact:true,ranksExact:mode!=='not-certified',hasMore:mode==='partial',
          totalEntries:mode==='wrong-total'?2:1,entries:[{...confirmed,accountId:'other',timeMs:44}],limit};
      }
    });
    assert.equal(await c.finish(),99);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls,1);
    if(mode==='revisit'){assert.ok(labels[0].removed);continue;}
    if(mode==='ok')assert.match(labels[0].textContent,/Would place #2/);
    else assert.match(labels[0].textContent,/pending/,mode);
    assert.deepEqual(c.saved,['recorded-run']);
    c.trackCacheGeneration++;queue.shift()();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls,1);
    if(mode==='ok')assert.match(labels[0].textContent,/Would place #2/);
  }
});

test('event finish stays with its own announcer; late results never attach to a replacement screen',async()=>{
  for(const mode of ['event','replaced','signedOut']){
    const c=finishContext([],[],{eventUi:{finishPositions:()=>null,isEntered:()=>mode==='event'},
      duringSave:()=>{if(mode==='replaced')host={...host};}});
    const queue=[],labels=[];
    let host={isConnected:true,querySelector:()=>({textContent:'00:00.055',after:l=>labels.push(l)})};
    if(mode==='signedOut')c.window.firebase.auth=()=>({currentUser:null});
    c.document.querySelector=()=>host;
    c.document.createElement=()=>({style:{},setAttribute(){},remove(){this.removed=true;}});
    c.setTimeout=cb=>queue.push(cb);
    assert.equal(await c.finish(),99);
    assert.deepEqual(c.saved,['recorded-run']);
    if(mode==='signedOut'){
      assert.match(labels[0].textContent,/Signed out/);
      c.ghostAccountVisit++;queue.shift()();assert.ok(labels[0].removed);
    }else assert.equal(labels.length,0);
  }
});
