import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8').replace(/\r\n/g,'\n');
function section(start,end){const i=source.indexOf(start);assert.ok(i>=0);const j=source.indexOf(end,i);assert.ok(j>i);return source.slice(i,j);}
function finishContext(rows,local=[],options={}){
  const accountId='me',trackId='summer1',hash='a'.repeat(64),saved=[],retained=[];
  const board={entries:rows,complete:true,totalEntries:rows.length,source:'public-backup',snapshotGeneration:101,...options.board};
  const context=vm.createContext({Date,Math,Number,String,Boolean,Array,Map,trackId,
    body:JSON.stringify({recording:'recorded-run'}),urlObj:new URL('https://example.test/leaderboard'),
    retained,hookLegacyNetworking:{retainPbCourse:id=>retained.push(id)},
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
  context.localRaceRowsForTrack=id=>local.filter(row=>row.trackId===id);
  vm.runInContext(section('  function localPersonalBestMs(', '\n  function '),context);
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
  const ui=mountFinish(c);
  assert.equal(await c.finish(),99);
  await ui.advance(1800);
  ui.timeOnly();
  c.board.complete=true;c.trackCacheGeneration++;
  await ui.advance(500);
  ui.check('2nd');
  c.ghostAccountVisit+=3;
  await ui.advance(500);
  ui.check('');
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
    const c=finishContext([],[],{missing:true}),ui=mountFinish(c);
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
    await ui.advance(0);
    assert.equal(calls,1,mode);
    ui.timeOnly();
    assert.deepEqual(c.saved,['recorded-run']);
    c.trackCacheGeneration++;
    await ui.advance(500);
    assert.equal(calls,1,mode);
    ui.timeOnly();
    await ui.advance(1000);
    if(mode==='ok'){
      ui.check('2nd');
      assert.equal(calls,1);
    }else ui.timeOnly();
  }
});

test('event finish stays with its own announcer; late results never attach to a replacement screen',async()=>{
  for(const mode of ['event','replaced','signedOut']){
    const rows=mode==='signedOut'?[]:[{...confirmed,accountId:'rival',timeMs:44}];
    const c=finishContext(rows,[],{eventUi:{finishPositions:()=>null,isEntered:()=>mode==='event'},
      duringSave:()=>{if(mode==='replaced')ui.replaceHost();}});
    const ui=mountFinish(c);
    if(mode==='signedOut')c.window.firebase.auth=()=>({currentUser:null});
    assert.equal(await c.finish(),99);
    assert.deepEqual(c.saved,['recorded-run']);
    await ui.advance(1600);
    ui.timeOnly();
    if(mode==='signedOut'){
      c.ghostAccountVisit++;
      c.board.entries.push({...confirmed,accountId:'other'});c.board.totalEntries=1;c.trackCacheGeneration++;
      await ui.advance(2000);
      ui.timeOnly();
    }
  }
});

// One monotonic timeline: timer deadlines, then frames on a 16 ms grid.
function finishClock(c){
  let now=0,id=0;
  const jobs=new Map(),flush=()=>new Promise(done=>setImmediate(done));
  function enqueue(fn,at,frame=false){
    jobs.set(++id,{id,at,fn,frame});
    return id;
  }
  c.Date=class extends Date {
    constructor(...args){super(...(args.length?args:[c.Date.now()]));}
    static now(){return 1700000000000+now;}
  };
  c.performance={now:()=>3200+now};
  c.setTimeout=(fn,ms=0,...args)=>enqueue(()=>fn(...args),now+Math.max(0,ms));
  c.requestAnimationFrame=fn=>enqueue(fn,now+16-now%16,true);
  c.cancelAnimationFrame=c.clearTimeout=key=>{jobs.delete(key);};
  Object.assign(c.window,{Date:c.Date,performance:c.performance,setTimeout:c.setTimeout,clearTimeout:c.clearTimeout,
    requestAnimationFrame:c.requestAnimationFrame,cancelAnimationFrame:c.cancelAnimationFrame});
  async function advance(ms){
    const end=now+ms;
    await flush();
    for(let count=0;;count++){
      assert.ok(count<2000,'runaway finish callbacks');
      const job=[...jobs.values()].sort((a,b)=>a.at-b.at||a.frame-b.frame||a.id-b.id)[0];
      if(!job||job.at>end)break;
      now=job.at;jobs.delete(job.id);
      job.fn(c.performance.now());
      await flush();
    }
    now=end;
  }
  return {advance,now:()=>now,pending:(frame=false)=>[...jobs.values()].filter(j=>j.frame===frame).length};
}

function mountFinish(c){
  const clock=finishClock(c),writes=[],reveals=[],extra=[],metadata=[];
  // Record mutations outside the VM: refresh().catch(clear) must not swallow a failed assertion.
  function node(className,text=''){
    const attrs=new Map(),classes=new Set(className.split(' '));
    function toggle(name,on=!classes.has(name)){
      if(name==='show-position'&&on&&!classes.has(name))reveals.push(clock.now());
      if(on)classes.add(name);else classes.delete(name);
      return on;
    }
    const attach=child=>{extra.push(child);if(child&&typeof child==='object')child.parentNode=el;};
    const el={style:{},isConnected:true,childElementCount:0,
      get className(){return [...classes].join(' ');},
      set className(value){classes.clear();for(const name of value.split(/\s+/))toggle(name,true);},
      get parentElement(){return this.parentNode;},
      classList:{contains:x=>classes.has(x),add:x=>toggle(x,true),remove:x=>toggle(x,false),toggle},
      get textContent(){return text;},set textContent(value){
        if(className==='position')writes.push([clock.now(),value]);
        else extra.push(className+' text');
        text=value;
      },
      get title(){return attrs.get('title')||'';},set title(value){this.setAttribute('title',value);},
      get ariaLabel(){return this.getAttribute('aria-label');},set ariaLabel(value){this.setAttribute('aria-label',value);},
      setAttribute(k,v){attrs.set(k,String(v));metadata.push([k,String(v)]);},
      getAttribute:k=>attrs.get(k)??null,removeAttribute:k=>attrs.delete(k),
      set innerHTML(value){extra.push('innerHTML');},set innerText(value){extra.push('innerText');},
      after:attach,append:attach,appendChild:attach,insertAdjacentHTML:attach,
      remove(){this.isConnected=false;this.parentNode=null;}};
    return el;
  }
  const host=node('time-announcer-ui'),line=node('current'),slot=node('position');
  const time=node('time','00:00.055'),record=node('record personal-best','NEW PERSONAL BEST');
  const dash=node('position-dash','-'),track=node('track-name','Summer 1');
  const children=[line,slot,time,dash,track,record];
  for(const child of children)child.parentNode=[time,dash,slot].includes(child)?line:host;
  let currentSlot=slot;
  function replaceSlot(){
    currentSlot.remove();
    currentSlot=node('position');
    currentSlot.parentNode=line;
    children.push(currentSlot);
    return currentSlot;
  }
  line.querySelector=s=>s==='.position'&&currentSlot.isConnected?currentSlot:s==='.time'?time:null;
  host.contains=n=>n===host||children.includes(n)&&n.isConnected||n?.parentNode===line;
  line.contains=n=>n?.parentNode===line;
  host.querySelector=s=>{
    if(s==='.current')return line;
    if(s==='.record.personal-best:not(.hidden)')return record.classList.contains('hidden')?null:record;
    if(s==='.track-name')return track;
    return line.querySelector(s.replace(/^\.current\s*>?\s*/,''));
  };
  let screen=host;
  c.document.querySelector=s=>s==='.time-announcer-ui'?screen:null;
  c.window.document=c.document;
  c.document.createElement=()=>{const el=node('');extra.push(el);return el;};
  function check(expected){
    assert.equal(extra.length,0,'no comparison node (even hidden), markup or non-position writes');
    for(const el of [host,...children])assert.ok(!el.classList.contains('ranked-finish-comparison'));
    assert.equal(time.textContent,'00:00.055');assert.equal(record.textContent,'NEW PERSONAL BEST');
    assert.equal(dash.textContent,'-');assert.equal(track.textContent,'Summer 1');
    assert.equal(currentSlot.textContent,expected,'native .current .position');
    assert.equal(line.classList.contains('show-position'),!!expected);
    for(const [,value] of writes){
      assert.equal(typeof value,'string');
      if(value)assert.match(value,/^[1-9]\d{0,2}(?:\u202f\d{3})*(?:st|nd|rd|th)$/);
    }
    for(const [key,value] of metadata){
      if(key==='title'||key.startsWith('aria-'))
        assert.doesNotMatch(value,/publish|pending|verif|provisional|checking|confirmed|official|signed out/i);
    }
    if(!expected)for(const el of [currentSlot,line,host]){
      assert.equal(el.title,'');
      assert.equal(el.getAttribute('aria-label')||'','');
    }
  }
  function timeOnly(){
    check('');
    assert.deepEqual(writes.filter(([,v])=>v),[],'no transient rank');
    assert.deepEqual(reveals,[],'no transient slide');
  }
  return {...clock,host,slot,record,line,writes,reveals,check,timeOnly,replaceSlot,replaceHost(){screen={...host};}};
}

test('guest PB animates an exact full-field comparison, never an upload rank',async()=>{
  for(const trackId of ['summer1','extra','custom']){
    const rows=[['fast',50],['aaa',55],['zzz',55],['me',88]].map(([accountId,timeMs],i)=>({
      ...confirmed,accountId,timeMs,frames:timeMs,trackId,rank:i+1,globalRank:i+1
    }));
    const c=finishContext(rows,[],{result:{trackId,permissionDenied:true}});
    c.trackId=trackId;
    c.window.firebase.auth=()=>({currentUser:null});
    const ui=mountFinish(c);
    assert.equal(await c.finish(),99);
    assert.deepEqual(c.saved,['recorded-run']);
    await ui.advance(1499);ui.timeOnly();
    await ui.advance(1);ui.check('4th');
    await ui.advance(1000);ui.check('4th');
    await ui.advance(500);ui.check('3rd');
    c.ghostAccountVisit+=3;
    await ui.advance(500);ui.check('');
  }
});

function certifiedFixture(n=260){
  const pin={generation:101,epoch:2,baseUrl:'local'};
  const rows=Array.from({length:n},(_,i)=>({...confirmed,rank:i+1,globalRank:i+1,fieldSize:n,timingVersion:2,
    accountId:'r'+String(i).padStart(3,'0'),timeMs:i+1,frames:i+1}));
  const bound=()=>Array.from({length:Math.ceil(n/100)},(_,i)=>({offset:i*100,maxTimeMs:rows[Math.min(i*100+99,n-1)].timeMs}));
  const manifest=()=>({trackId:'summer1',totalEntries:n,pageSize:100,pageBounds:bound(),sourceComplete:true,ranksExact:true,totalEntriesExact:true});
  const reader=async kind=>{assert.equal(kind,'track-manifest');return manifest();};
  reader.packageInfo=()=>pin;
  reader.certifiedNativeTrackWindow=async({offset,limit,onlyVerified})=>{
    assert.equal(onlyVerified,false);
    const self=rows.find(r=>r.accountId==='me');
    return {rows:rows.slice(offset,offset+limit),own:self?{id:1,frames:self.frames,position:self.rank}:null,total:n,package:{...pin}};
  };
  return {reader,rows,pin};
}

test('certified finish validates the insertion, including a whole tie across a page and own replacement',async()=>{
  const c=finishContext([]),{reader,rows,pin}=certifiedFixture();
  const compare=timeMs=>c.certifiedFinishPlace(reader,'summer1',{...confirmed,timeMs},pin,()=>true);
  rows[99].timeMs=101;rows[99].accountId='aa';
  assert.equal((await compare(101)).place,101);
  assert.equal((await compare(261)).place,261);
  rows[180].accountId='me';
  assert.equal((await compare(145)).place,145);
  assert.equal((await compare(181)).entry.rank,181);
  const slower=await compare(190);
  assert.equal(slower.faster,true);assert.equal(slower.place,undefined);
});

test('missing rank, wrong range, wrong epoch or a partial prefix never proves a place',async()=>{
  for(const bad of ['rank','gap','epoch','owner','track','own lookup','total','partial','time','version']){
    const c=finishContext([]),{reader,pin}=certifiedFixture();
    const get=reader.certifiedNativeTrackWindow;
    reader.certifiedNativeTrackWindow=async req=>{
      const result=await get(req);
      if(req.offset===0)return result;
      const row=result.rows[0];
      if(bad==='rank')row.rank=9;
      if(bad==='gap')row.timeMs=0;
      if(bad==='epoch')result.package.epoch++;
      if(bad==='owner')row.accountId='me';
      if(bad==='track')row.trackId='daily';
      if(bad==='own lookup')delete result.own;
      if(bad==='total')result.total++;
      if(bad==='partial')result.rows.pop();
      if(bad==='time')row.timeMs=1500;
      if(bad==='version')delete row.timingVersion;
      return result;
    };
    assert.equal(await c.certifiedFinishPlace(reader,'summer1',{...confirmed,timeMs:111},pin,()=>true),null,bad);
  }
});

test('late certified placement updates this same screen only, with exact identity, generation and replay',async()=>{
  for(const mode of ['guest','confirmed','hash','not verified','aba','auth','new track','new run','epoch','rollover','screen']){
    const c=finishContext([],[],{missing:true,hash:mode==='hash'?'b'.repeat(64):undefined});
    const {reader,rows,pin}=certifiedFixture();
    const ui=mountFinish(c);
    const pending=Promise.withResolvers();
    if(mode==='guest')c.window.firebase.auth=()=>({currentUser:null});
    if(['confirmed','hash','not verified'].includes(mode)){
      rows[54].accountId='me';
      if(mode==='not verified')rows[54].runVerified=false;
    }
    c.publicSnapshotReaderPromise=pending.promise;
    assert.equal(await c.finish(),99);
    await ui.advance(1873);
    ui.timeOnly();
    if(mode==='aba')c.ghostAccountVisit+=3;
    if(mode==='auth')c.ghostAuthVisit++;
    if(mode==='new track')c.rankedTrackNavigationEpoch++;
    if(mode==='new run')c.nativeRecordingEpoch++;
    if(mode==='rollover')c.publicSnapshotGeneration++;
    if(mode==='screen')ui.replaceHost();
    if(mode==='epoch'){
      const get=reader.certifiedNativeTrackWindow;
      reader.certifiedNativeTrackWindow=async req=>{const res=await get(req);pin.epoch++;return res;};
    }
    pending.resolve(reader);await ui.advance(16);
    if(mode==='confirmed'||mode==='guest'){
      ui.check(mode==='guest'?'260th':'55th');
      await ui.advance(1800);ui.check('55th');
      assert.equal(ui.reveals.length,1,'late evidence must not restart the 1500 ms wait');
    }else{
      await ui.advance(3000);ui.timeOnly();
    }
    assert.deepEqual(c.saved,['recorded-run']);
  }
});

test('bounded recovery retries snapshot evidence in place, not the submission',async()=>{
  const c=finishContext([],[],{missing:true});
  let calls=0;
  const ui=mountFinish(c),{reader}=certifiedFixture(),get=reader.certifiedNativeTrackWindow;
  reader.certifiedNativeTrackWindow=async req=>++calls===1?null:get(req);
  c.publicSnapshotReaderPromise=Promise.resolve(reader);
  assert.equal(await c.finish(),99);
  await ui.advance(1499);ui.timeOnly();assert.equal(calls,1);
  await ui.advance(101);ui.check('260th');
  await ui.advance(1700);ui.check('55th');
  assert.equal(calls,3,'one miss, then a two-window comparison');
  assert.deepEqual(c.saved,['recorded-run']);
});

test('newer or hidden PB in a reused finish node suppresses delayed evidence',async()=>{
  for(const mode of ['clock','hidden','event']){
    const c=finishContext([],[],{missing:true}),ui=mountFinish(c);
    const {reader}=certifiedFixture();
    const lookup=reader.certifiedNativeTrackWindow;
    reader.certifiedNativeTrackWindow=async req=>{
      const original=ui.host.querySelector;
      ui.host.querySelector=s=>s.includes('.time')&&mode==='clock'?{textContent:'00:00.066'}:
        s.includes('personal-best')&&mode==='hidden'?null:original(s);
      if(mode==='event')c.eventUi={isEntered:()=>true};
      return lookup(req);
    };
    c.publicSnapshotReaderPromise=Promise.resolve(reader);
    assert.equal(await c.finish(),99);
    await ui.advance(3000);
    ui.timeOnly();
  }
});

test('a faster certified PB cannot be downgraded to a conflicting fallback #1',async()=>{
  const c=finishContext([],[],{missing:true}),ui=mountFinish(c);
  const {reader,rows}=certifiedFixture();
  rows[0].accountId='me';
  let fallbacks=0;
  reader.trackWindow=async id=>{
    fallbacks++;
    return {trackId:id,offset:0,complete:true,sourceComplete:true,totalEntriesExact:true,
      ranksExact:true,hasMore:false,totalEntries:1,entries:[{...confirmed,accountId:'other',timeMs:90}]};
  };
  c.publicSnapshotReaderPromise=Promise.resolve(reader);
  assert.equal(await c.finish(),99);
  await ui.advance(4000);
  assert.equal(fallbacks,0);
  ui.timeOnly();
});

test('a retired finish cannot erase its successor and eviction clears all comparison text',async()=>{
  const c=finishContext([{...confirmed,accountId:'other',timeMs:60}]),ui=mountFinish(c);
  assert.equal(await c.finish(),99);
  await ui.advance(1500);ui.check('1st');
  c.board.entries[0].timeMs=44;
  assert.equal(await c.finish(),99);
  await ui.advance(500);ui.check('');
  await ui.advance(1000);ui.check('2nd');
  await ui.advance(500);ui.check('2nd');
  assert.equal(ui.pending(),1,'only the successor still polls');
  // The native finish observer can supply this even if the painter never sets it.
  ui.slot.setAttribute('aria-label','2nd place');
  c.board.complete=false;c.trackCacheGeneration++;
  await ui.advance(500);ui.check('');
  assert.deepEqual(c.saved,['recorded-run','recorded-run']);
});

test('a slow reader never hides a new complete board or keeps a stale provisional number',async()=>{
  for(const eviction of [true,false]){
    const c=finishContext([{...confirmed,accountId:'other',timeMs:60}],[],{board:{complete:eviction}});
    const ui=mountFinish(c);
    const held=Promise.withResolvers();
    const {reader}=certifiedFixture();
    let calls=0;
    const lookup=reader.certifiedNativeTrackWindow;
    reader.certifiedNativeTrackWindow=async req=>{calls++;await held.promise;return lookup(req);};
    c.publicSnapshotReaderPromise=Promise.resolve(reader);
    await c.finish();await ui.advance(1500);
    if(eviction){
      ui.check('1st');
      c.board.complete=false;c.trackCacheGeneration++;
      await ui.advance(500);
    }
    assert.equal(calls,1);
    ui.check('');
    c.board.complete=true;c.board.entries[0].timeMs=44;c.trackCacheGeneration++;
    assert.equal(ui.pending(),1);
    await ui.advance(500);ui.check('2nd');
    held.resolve();await ui.advance(500);ui.check('2nd');
    assert.equal(calls,1);
    assert.equal(ui.pending(),1);
    assert.deepEqual(c.saved,['recorded-run']);
  }
});

test('replay hashing cannot leave an old provisional place visible or hide a newer comparison',async()=>{
  const c=finishContext([{...confirmed,accountId:'other',timeMs:60}]),ui=mountFinish(c);
  await c.finish();
  await ui.advance(1500);ui.check('1st');
  const hold=Promise.withResolvers();
  c.sha256Hex=()=>hold.promise;
  c.board.entries=[confirmed];c.trackCacheGeneration++;
  await ui.advance(500);ui.check('');
  assert.equal(ui.pending(),1);
  c.board.entries=[{...confirmed,accountId:'other',timeMs:44}];c.trackCacheGeneration++;
  await ui.advance(500);ui.check('2nd');
  hold.reject(Error('late hash failure'));await ui.advance(500);ui.check('2nd');
  assert.equal(ui.pending(),1);
});

test('eviction during a superseded lookup rechecks once after it drains',async()=>{
  const c=finishContext([{...confirmed,accountId:'other',timeMs:44}],[],{board:{complete:false}});
  const ui=mountFinish(c),hold=Promise.withResolvers(),{reader}=certifiedFixture();
  let calls=0;
  const lookup=reader.certifiedNativeTrackWindow;
  reader.certifiedNativeTrackWindow=async req=>{
    if(++calls===1)await hold.promise;
    return lookup(req);
  };
  c.publicSnapshotReaderPromise=Promise.resolve(reader);
  await c.finish();await ui.advance(1500);
  c.board.complete=true;c.trackCacheGeneration++;
  await ui.advance(500);ui.check('2nd');
  c.board.complete=false;c.trackCacheGeneration++;
  await ui.advance(500);ui.check('');
  assert.equal(calls,1);
  hold.resolve();await ui.advance(0);ui.check('');
  await ui.advance(500);ui.check('260th');
  await ui.advance(1800);ui.check('55th');
  assert.equal(calls,3,'one abandoned lookup and one two-window comparison');
  assert.equal(ui.pending(),1);
});

test('a certified mismatched replay is checked once, never promoted by retry timers',async()=>{
  const c=finishContext([],[],{missing:true}),ui=mountFinish(c),{reader,rows}=certifiedFixture();
  let hashes=0;
  c.sha256Hex=async()=>{hashes++;return 'b'.repeat(64);};
  rows[54].accountId='me';c.publicSnapshotReaderPromise=Promise.resolve(reader);
  await c.finish();await ui.advance(6000);
  ui.timeOnly();
  assert.equal(hashes,1);
});

test('detached native slot cannot leave a bare rank after the finish content is rebuilt',async()=>{
  const c=finishContext([],[],{missing:true}),ui=mountFinish(c),{reader}=certifiedFixture();
  const hold=Promise.withResolvers();
  c.publicSnapshotReaderPromise=hold.promise;
  await c.finish();await ui.advance(250);
  const replacement=ui.replaceSlot();
  assert.equal(ui.host.querySelector('.current > .time').textContent,'00:00.055');
  assert.equal(ui.slot.isConnected,false);assert.equal(replacement.isConnected,true);
  hold.resolve(reader);await ui.advance(3000);
  ui.timeOnly();
  assert.equal(replacement.textContent,'');
});

function improvementContext(){
  const rows=Array.from({length:21},(_,i)=>({...confirmed,accountId:i===20?'me':'r'+i,
    timeMs:60+i,frames:60+i,rank:i+1,globalRank:i+1,position:i+1,fieldSize:21}));
  return finishContext(rows);
}

test('native plain-text ordinals use a narrow no-break thousands separator and no badge',async()=>{
  for(const [place,expected] of [[1,'1st'],[2,'2nd'],[3,'3rd'],[11,'11th'],[12,'12th'],[13,'13th'],
    [21,'21st'],[22,'22nd'],[23,'23rd'],[1003,'1\u202f003rd'],[1011,'1\u202f011th']]){
    const rows=Array.from({length:place},(_,i)=>({...confirmed,accountId:'r'+String(i).padStart(4,'0'),rank:i+1,
      timeMs:i===place-1?70:40,frames:i===place-1?70:40}));
    const c=finishContext(rows),ui=mountFinish(c);
    assert.equal(await c.finish(),99);
    await ui.advance(1499);ui.timeOnly();
    await ui.advance(1);ui.check(expected);
    await ui.advance(2000);ui.check(expected);
    assert.deepEqual(ui.writes.filter(([,v])=>v),[[1500,expected]]);
    assert.deepEqual(ui.reveals,[1500]);
    assert.equal(ui.pending(true),0);
  }
});

test('a known improvement holds the previous position for 1000 ms then lerps on elapsed frame time',async()=>{
  const c=improvementContext(),ui=mountFinish(c);
  assert.equal(await c.finish(),99);
  await ui.advance(1499);ui.timeOnly();
  await ui.advance(1);ui.check('21st');
  await ui.advance(999);ui.check('21st');
  assert.equal(ui.pending(true),0);
  await ui.advance(1);ui.check('21st');
  assert.equal(ui.pending(true),1);
  // Native lerp: 21 -> 18.6 after 12 ms -> 15.784 after another 16 ms. Round only for display.
  await ui.advance(12);ui.check('19th');
  await ui.advance(16);ui.check('16th');
  await ui.advance(600);ui.check('1st');
  assert.equal(ui.pending(true),0);
  assert.deepEqual(ui.reveals,[1500]);
  const ranks=ui.writes.filter(([,v])=>v).map(([,v])=>parseInt(v,10));
  assert.ok(ranks.every((n,i)=>!i||n<=ranks[i-1]));
  assert.deepEqual(c.saved,['recorded-run']);
});

test('early asynchronous evidence uses only the remainder of the native delay; duplicates never replay it',async()=>{
  const c=finishContext([],[],{missing:true}),ui=mountFinish(c),{reader}=certifiedFixture();
  const held=Promise.withResolvers();
  c.publicSnapshotReaderPromise=held.promise;
  assert.equal(await c.finish(),99);
  await ui.advance(813);held.resolve(reader);
  await ui.advance(686);ui.timeOnly();
  await ui.advance(1);ui.check('260th');
  for(let i=0;i<5;i++){
    c.trackCacheGeneration++;
    await ui.advance(500);
    if(i<2)ui.check('260th');
    else if(i>2)ui.check('55th');
    else ui.check('56th');
  }
  assert.deepEqual(ui.reveals,[1500]);
  assert.deepEqual(ui.writes.filter(([,v])=>v==='260th'),[[1500,'260th']]);
  assert.equal(ui.writes.filter(([,v])=>v==='55th').length,1);
  assert.equal(ui.pending(),1);
  assert.deepEqual(c.saved,['recorded-run']);
});

test('duplicate complete boards cannot restart the improvement delay or fork the countdown',async()=>{
  const c=improvementContext(),ui=mountFinish(c);
  await c.finish();
  for(let i=0;i<5;i++){
    c.trackCacheGeneration++;
    await ui.advance(500);
    if(i<2)ui.timeOnly();else ui.check('21st');
  }
  assert.equal(ui.pending(true),1);
  await ui.advance(12);ui.check('19th');
  // A refresh with identical proof between frames must not strand or restart the countdown.
  c.board.entries=c.board.entries.map(row=>({...row}));c.trackCacheGeneration++;
  await ui.advance(16);ui.check('16th');
  await ui.advance(984);ui.check('1st');
  assert.deepEqual(ui.reveals,[1500]);
  assert.equal(ui.writes.filter(([,v])=>v==='21st').length,1);
  assert.equal(ui.pending(true),0);
  assert.equal(ui.pending(),1);
});

test('stale deadline, hold and RAF callbacks cannot paint even briefly between observer polls',async()=>{
  for(const [at,invalidate] of [
    [1499,c=>c.ghostAuthVisit++],
    [1499,c=>c.nativeRecordingEpoch++],
    [2499,c=>c.rankedTrackNavigationEpoch++],
    [2513,c=>c.publicSnapshotGeneration++],
    [2513,(c,ui)=>ui.replaceHost()],
    [2513,(c,ui)=>ui.record.classList.add('hidden')]
  ]){
    const c=improvementContext(),ui=mountFinish(c);
    await c.finish();await ui.advance(at);
    if(at<1500)ui.timeOnly();else ui.check(at<2500?'21st':'19th');
    const start=ui.writes.length;
    invalidate(c,ui);
    await ui.advance(2000);
    assert.deepEqual(ui.writes.slice(start).filter(([,v])=>v),[],'stale paint at '+at);
    ui.check('');
    assert.equal(ui.pending(true),0);
    assert.equal(ui.pending(),0);
  }
});

test('a missing PB screen times out and cannot adopt a later same-time screen',async()=>{
  const c=improvementContext(),ui=mountFinish(c);
  ui.record.classList.add('hidden');
  assert.equal(await c.finish(),99);
  await ui.advance(5200);ui.timeOnly();
  assert.equal(ui.pending(),0);
  ui.record.classList.remove('hidden');
  await ui.advance(4000);ui.timeOnly();
  assert.deepEqual(c.saved,['recorded-run']);
});

test('exhausted snapshot retries keep time only; a stalled read cannot paint a retired visit',async()=>{
  for(const stall of [false,true]){
    const c=finishContext([],[],{missing:true}),ui=mountFinish(c),{reader}=certifiedFixture();
    const held=Promise.withResolvers(),lookup=reader.certifiedNativeTrackWindow;
    let calls=0;
    reader.certifiedNativeTrackWindow=async req=>{
      calls++;
      if(!stall)return null;
      await held.promise;
      return lookup(req);
    };
    c.publicSnapshotReaderPromise=Promise.resolve(reader);
    assert.equal(await c.finish(),99);
    await ui.advance(60000);ui.timeOnly();
    assert.equal(calls,stall?1:4);
    c.ghostAccountVisit++;
    await ui.advance(500);
    held.resolve();await ui.advance(3000);ui.timeOnly();
    assert.equal(ui.pending(),0);
    assert.deepEqual(c.saved,['recorded-run']);
  }
});

test('unranked, already faster, invalid and unprovable finishes leave the normal PB untouched',async()=>{
  for(const mode of ['unranked','cacheVerified','cancelled','filtered','partial','stale','empty','local','no slot']){
    const rows=mode==='empty'?[]:[{...confirmed,accountId:'rival',timeMs:44}];
    const board={filtered:mode==='filtered',complete:mode!=='partial',snapshotGeneration:mode==='stale'?100:101,
      source:mode==='local'?'local':'public-backup'};
    const c=finishContext(rows,[],{board,result:{cacheVerified:mode==='cacheVerified',cancelled:mode==='cancelled'}});
    const ui=mountFinish(c);
    if(mode==='no slot')ui.slot.remove();
    if(mode==='unranked'){
      const scope={unranked:true,viewer:c.viewer,ticket:vm.runInContext('++finishVisit',c),visit:c.ghostAccountVisit,
        authVisit:c.ghostAuthVisit,authUid:'uid-a',generation:101,epoch:c.nativeRecordingEpoch,nav:c.rankedTrackNavigationEpoch};
      c.showFinishComparison(c.trackId,confirmed,scope,c.body);
    }else assert.equal(await c.finish(),99);
    await ui.advance(6000);ui.timeOnly();
  }
});

test('first PB starts at max(field size, place), holds, then counts down only if ahead',async()=>{
  for(const last of [false,true]){
    const rows=Array.from({length:21},(_,i)=>{
      const timeMs=(last?20:60)+i;
      return {...confirmed,accountId:'r'+i,rank:i+1,timeMs,frames:timeMs};
    });
    const c=finishContext(rows),ui=mountFinish(c);
    assert.equal(await c.finish(),99);
    await ui.advance(1499);ui.timeOnly();
    await ui.advance(1);ui.check(last?'22nd':'21st');
    await ui.advance(999);ui.check(last?'22nd':'21st');
    assert.equal(ui.pending(true),0);
    await ui.advance(13);ui.check(last?'22nd':'19th');
    await ui.advance(700);ui.check(last?'22nd':'1st');
    assert.deepEqual(ui.reveals,[1500]);
    assert.equal(ui.pending(true),0);
    assert.deepEqual(c.saved,['recorded-run']);
  }
});

test('replacement PB uses the prior position, not field size, on cached and certified boards',async()=>{
  for(const certified of [false,true]){
    for(const [localMs,expected] of [[0,'181st'],[200,'181st'],[140,'140th']]){
      const {rows,reader}=certifiedFixture();
      rows[180].accountId='me';
      const local=[{...confirmed,trackId:'other'},{...confirmed,accountId:'other'}];
      if(localMs)local.push({...confirmed,timeMs:localMs,frames:localMs,localPending:true});
      const c=finishContext(rows,local,{missing:certified,duringSave:()=>local.push({...confirmed})});
      if(certified)c.publicSnapshotReaderPromise=Promise.resolve(reader);
      const ui=mountFinish(c);
      assert.equal(await c.finish(),99);
      await ui.advance(1499);ui.timeOnly();
      await ui.advance(1);ui.check(expected);
      await ui.advance(1000);ui.check(expected);
      await ui.advance(12);ui.check(localMs===140?'130th':'166th');
      await ui.advance(800);ui.check('55th');
      assert.deepEqual(ui.reveals,[1500]);
      assert.deepEqual(c.saved,['recorded-run']);
    }
  }
});

test('device-only previous PB without a published self still starts at its insertion position',async()=>{
  for(const certified of [false,true]){
    const {reader,rows}=certifiedFixture();
    const c=finishContext(rows,[{...confirmed,timeMs:80,frames:80,localPending:true}],{missing:certified});
    if(certified)c.publicSnapshotReaderPromise=Promise.resolve(reader);
    const ui=mountFinish(c);
    assert.equal(await c.finish(),99);
    await ui.advance(1500);ui.check('80th');
    await ui.advance(1000);ui.check('80th');
    await ui.advance(12);ui.check('77th');
    await ui.advance(800);ui.check('55th');
  }
});

test('a held prior-position proof cannot repaint a retired PB',async()=>{
  const c=finishContext([],[{...confirmed,timeMs:140,frames:140}],{missing:true});
  const {reader}=certifiedFixture(),ui=mountFinish(c),hold=Promise.withResolvers();
  const read=reader.certifiedNativeTrackWindow;
  let waiting=false;
  reader.certifiedNativeTrackWindow=async req=>{
    if(req.offset===100){waiting=true;await hold.promise;}
    return read(req);
  };
  c.publicSnapshotReaderPromise=Promise.resolve(reader);
  assert.equal(await c.finish(),99);
  // The optional start lookup is still held, but the exact destination has its own deadline.
  await ui.advance(1700);assert.equal(waiting,true);ui.check('55th');
  assert.deepEqual(ui.reveals,[1500]);
  c.nativeRecordingEpoch++;
  hold.resolve();await ui.advance(3500);ui.check('');
  assert.deepEqual(ui.writes.filter(([,v])=>v),[[1500,'55th']]);
  assert.equal(ui.pending(),0);
  assert.deepEqual(c.saved,['recorded-run']);
});

test('evicting a cached board mid-countdown stops stale RAF writes before the next poll',async()=>{
  const c=improvementContext(),ui=mountFinish(c);
  assert.equal(await c.finish(),99);
  await ui.advance(2513);ui.check('19th');
  const start=ui.writes.length;
  c.board.complete=false;c.trackCacheGeneration++;
  await ui.advance(500);ui.check('');
  assert.equal(ui.pending(true),0);
  assert.deepEqual(ui.writes.slice(start).filter(([,v])=>v),[],'no stale ordinal after eviction');
});

test('eviction clears native observer metadata as well as the rank and the slide',async()=>{
  const c=finishContext([{...confirmed,accountId:'other',timeMs:60}]),ui=mountFinish(c);
  await c.finish();await ui.advance(1500);ui.check('1st');
  ui.slot.setAttribute('aria-label','1st place');
  c.board.complete=false;c.trackCacheGeneration++;
  await ui.advance(500);ui.check('');
  await ui.advance(1500);ui.check('');
});

for(const delay of ['reader','prior']){
  test('settled 55th survives identical complete standings after a late '+delay,async()=>{
    const {reader,rows}=certifiedFixture(),hold=Promise.withResolvers();
    const c=finishContext(rows,[{...confirmed,timeMs:140,frames:140}],{board:{complete:false}});
    const ui=mountFinish(c),read=reader.certifiedNativeTrackWindow;
    let waiting=false;
    reader.certifiedNativeTrackWindow=async req=>{
      if(req.offset===100){waiting=true;await hold.promise;}
      return read(req);
    };
    c.publicSnapshotReaderPromise=delay==='reader'?hold.promise:Promise.resolve(reader);
    assert.equal(await c.finish(),99);
    await ui.advance(1873);
    if(delay==='reader')ui.timeOnly();else ui.check('55th');
    assert.equal(waiting,delay==='prior');
    hold.resolve(reader);
    await ui.advance(0);ui.check('55th');
    const settled=ui.writes.length;
    await ui.advance(4050-ui.now());
    c.board.complete=true;c.trackCacheGeneration++;
    await ui.advance(2500);ui.check('55th');
    assert.equal(ui.writes.length,settled,'no further position writes, even within the same slide');
    assert.equal(ui.pending(true),0);
    assert.deepEqual(c.saved,['recorded-run']);
  });
}

test('a settled countdown ignores a revised start but still accepts a new place or a faster self',async()=>{
  for(const reduced of [false,true]){
    const {rows}=certifiedFixture(),c=finishContext(rows),ui=mountFinish(c);
    c.matchMedia=()=>({matches:reduced});
    assert.equal(await c.finish(),99);
    await ui.advance(1500);ui.check(reduced?'55th':'260th');
    await ui.advance(1700);ui.check('55th');
    const settled=ui.writes.length;
    rows[139].accountId='me';c.trackCacheGeneration++;
    await ui.advance(2000);ui.check('55th');
    assert.equal(ui.writes.length,settled);
    rows[54].accountId='aaa';c.trackCacheGeneration++;
    await ui.advance(2000);ui.check('56th');
    rows[139].accountId='r139';rows[0].accountId='me';c.trackCacheGeneration++;
    await ui.advance(500);ui.check('');
    assert.deepEqual(c.saved,['recorded-run']);
  }
});

test('a late save cannot adopt a replacement position on the same screen',async()=>{
  const c=improvementContext(),ui=mountFinish(c);
  const saving=c.finish();
  ui.replaceSlot();
  assert.equal(await saving,99);
  await ui.advance(3500);ui.timeOnly();
  assert.deepEqual(c.saved,['recorded-run']);
});

test('late proof cannot follow the original position into a replacement current line',async()=>{
  const c=finishContext([],[],{missing:true}),ui=mountFinish(c);
  const {reader}=certifiedFixture(),hold=Promise.withResolvers();
  c.publicSnapshotReaderPromise=hold.promise;
  assert.equal(await c.finish(),99);
  await ui.advance(250);
  const query=ui.host.querySelector,line={...ui.line};
  ui.line.isConnected=false;
  ui.slot.parentNode=query('.current > .time').parentNode=line;
  ui.host.querySelector=s=>s==='.current'?line:query(s);
  hold.resolve(reader);
  await ui.advance(3500);ui.timeOnly();
  assert.deepEqual(c.saved,['recorded-run']);
});

test('a retained Watch course belongs to this normal finish and current account visit only',async()=>{
  for(const [options,expected] of [
    [{missing:true},['summer1']],
    [{eventUi:{finishPositions:()=>null,isEntered:()=>true}},[]],
    [{duringSave:c=>{c.viewer='other';}},[]],
    [{duringSave:c=>{c.ghostAccountVisit++;}},[]],
    [{result:{accountId:'other'}},[]]
  ]){
    const context=finishContext([],[],options);
    await context.finish();
    assert.deepEqual(context.saved,['recorded-run']);
    assert.deepEqual(context.retained,expected);
  }
});
