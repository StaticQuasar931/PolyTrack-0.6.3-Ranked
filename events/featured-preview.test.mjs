import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {gzipSync} from 'node:zlib';
import {fixture} from './active-preview.test.mjs';

import {createPublicSnapshotReader} from '../tools/public-snapshot-client.mjs';
import * as kodubAdapter from './kodub-weekly.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const patch=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const take=(a,b,text=patch)=>{
  const i=text.indexOf(a),j=text.indexOf(b,i);
  assert.ok(i>=0&&j>i,a);return text.slice(i,j);
};
const entry=take('  // Intercept the featured entry','  let eventCapturePlayPermit=');
const pinGate=take('  const eventPackage=','  let publicSnapshotRetryAt=');
const native=take('  async function openKodubWeeklyFromEvents','  let rankedTrackNavigationEpoch=');
const bridge=take('openTrack:id=>',',startEventRace,watchEvent:');
const ordinary=take('  function canonicalRaceTimeMs(','  function hashToSafeInt(')+
  take('  function localTrackDisplayEntries(','  function computeTrackTopEntries(');
const at=Date.parse('2026-12-12T23:00:00Z');
const selection={trackId:sha('test weekly'),name:'Test weekly',endTime:new Date(1797192000000).toISOString()};
const assignment=kodubAdapter.withKodubWeekly({periods:[]},selection,at).periods[0];
const {id,kind,trackId,startsAt,endsAt,maxRp,entrantLimit}=assignment;
assert.equal(id,'kodub_1797192000000');
function pack(state,mutate){
  const entries=Array.from({length:28},(_,i)=>({
    accountId:sha('synthetic '+i),name:'Test '+i,timeMs:45000+i,rank:i+1,submittedAt:startsAt+1000+i,verified:true
  }));
  const board={period:{id,kind,trackId,startsAt,endsAt,maxRp},archived:false,final:false,verifiedCount:28,
    entrantCount:29,entries,cutoff:'2026-12-12T21:58:42.000Z'};
  mutate?.(board);
  const plain=Buffer.from(JSON.stringify({schema:'ranked-events-interim-v1',generation:103,boards:[board]}));
  const bytes=gzipSync(plain).map(b=>b^0xa7),digest=sha(bytes),path=digest+'.bin';
  const index=JSON.stringify({schemaVersion:1,encoding:'gzip-xor-a7-v1',generation:103,publishedAt:at-1000,
    files:{'events-interim.json':{path,sha256:digest,decodedBytes:plain.length}}});
  const pin={generation:103,indexSha256:sha(index)};
  const baseUrl='https://offline.invalid/public-snapshots103/';
  const reader=createPublicSnapshotReader({baseUrl,packed:true,bootstrap:false,eventPackage:pin,
    payloadShards:null,now:()=>state.now,fetchImpl:async url=>{
      state.reads.push(url.href);
      assert.ok(url.href===baseUrl+'index.json'||url.href===baseUrl+path);
      if(url.href===baseUrl+path)await state.beforeBytes?.();
      return new Response(url.href===baseUrl+path?bytes:index);
    }});
  return {pin,reader,entries};
}

const turn=()=>new Promise(resolve=>setImmediate(resolve));

function together({viewer='guest-offline-001',waiting=false,mutate,rollover=false}={}){
  const f=fixture('kodub',{viewer,trackId,waiting});
  Object.assign(f.period,assignment);
  Object.assign(f,{reads:[],now:at,errors:[],native:0,ordinary:0,results:[],requests:[],imports:0});
  const {reader,pin,entries}=pack(f,mutate);f.entries=entries;
  const eventHandlers={},identity=trackId+'@'+selection.endTime;
  const card={dataset:{kodubIdentity:identity},isConnected:true};
  const button=rollover?card:{parentElement:card,isConnected:true};
  f.button=button;
  const closest=s=>s==='.sq-featured-events'?{}:null;
  card.closest=closest;
  button.closest=s=>s==='button'||s==='.sq-kodub-weekly'?button:s.includes('.track.track-of-the-week')?card:closest(s);
  button.matches=()=>false;button.querySelector=()=>null;button.textContent='FALLAX 2';
  const document={addEventListener(type,fn,capture){assert.equal(capture,true);eventHandlers[type]=fn;},
    querySelector(s){
      if(s==='meta[name="polytrack-events-package"]')return {content:JSON.stringify(pin)};
      if(s==='.sq-kodub-weekly > button'&&!rollover)return button;
      if(s==='.sq-kodub-rollover-card'&&rollover)return button;
      return null;
    },querySelectorAll:()=>[],getElementById:()=>null};
  function mount(){
    assert.equal(f.ui.isTrackNavigationCurrent(trackId,f.viewer),true);
    button.isConnected=false;f.mount(trackId);f.observe([{addedNodes:[f.root]}]);
  }
  const ctx=f.context={document,window:{addEventListener(name,fn){eventHandlers[name]=fn;}},kodubAdapter,nativeWeeklySelection:{...selection},eventUi:f.ui,
    activeRankedAccountId:()=>f.viewer,ghostAuthVisit:0,initialEventAuthVisit:0,ghostAccountVisit:0,rankedTrackNavigationEpoch:0,
    eventCloudRead:{snapshotEpoch:f.epoch},Date:class extends Date{static now(){return f.now;}},
    snapshotOnlyForNewAccount:()=>true,ensurePublicSnapshotReader:async()=>reader,
    isElementVisible:node=>!!node?.isConnected,showRankedTrackNavigationError:text=>f.errors.push(text),
    localRaceRowsForTrack:()=>waiting?[{accountId:viewer,trackId,timeMs:41305,status:'WAITING'}]:[],
    safeRecordingId:()=>sha('local synthetic recording'),
    focusTrackFromRanked:()=>assert.fail('unexpected ordinary navigation'),
    openKodubPracticeSelection:async(selected,current)=>{
      assert.equal(selected.trackId,trackId);assert.ok(current());
      await f.beforeImport?.();if(!current())return false;
      f.imports++;mount();return true;
    }};
  const api=runInNewContext(pinGate+entry+native+ordinary+
    '\n({openTrack:({'+bridge+'}).openTrack,readInterimEvent,localTrackDisplayEntries,visibleTrackEntries});',ctx);
  f.normalField=()=>api.visibleTrackEntries(api.localTrackDisplayEntries(trackId,[],f.viewer),false,f.viewer);
  f.switchStorage=()=>eventHandlers.storage({key:'polytrack-0.6.2-active-account-id'});
  const real=f.ui.openFeaturedKodub;
  f.ui.openFeaturedKodub=(period,current)=>{
    assert.ok(Object.isFrozen(period));
    assert.deepEqual({...period},{id,kind,trackId,startsAt,endsAt,maxRp,entrantLimit});
    const pending=real(period,current);f.requests.push(pending);
    pending.then(value=>f.results.push(value));return pending;
  };
  f.bridge.previewVisit=()=>ctx.ghostAccountVisit+':'+(ctx.ghostAuthVisit-ctx.initialEventAuthVisit);
  f.bridge.normalEventSnapshotEpoch=()=>ctx.eventCloudRead.snapshotEpoch;
  f.bridge.readInterimEvent=api.readInterimEvent;
  f.bridge.openTrack=id=>{f.opens.push(id);return api.openTrack(id);};
  function dispatch(target,trusted){
    let stopped=false;
    const event={target,isTrusted:trusted,preventDefault(){},stopImmediatePropagation(){stopped=true;}};
    eventHandlers.click(event);
    if(!stopped)f.document.listeners.click(event);
    if(!stopped&&target===button){f.native++;mount();}
    else if(!stopped)f.ordinary++;
    return stopped;
  }
  button.click=()=>dispatch(button,false);
  f.launch=async()=>{
    const i=f.requests.length;assert.ok(dispatch(button,true));
    await Promise.resolve();assert.equal(f.requests.length,i+1);
    const result=await f.requests[i];await turn();return result;
  };
  f.escape=()=>{eventHandlers.keydown({key:'Escape'});f.key('Escape');};
  f.other=()=>dispatch({closest:s=>s==='button'?{closest:()=>null,matches:()=>false,querySelector:()=>null,textContent:'Other'}:null},true);
  f.back=()=>{
    f.query('.back').click();assert.equal(f.ui.isTrackNavigationCurrent(trackId,f.viewer),false);
    f.root.remove();button.isConnected=true;
  };
  f.field=()=>{
    assert.equal(f.document.activeElement,f.query('h3'));
    assert.equal(f.document.activeElement.tabIndex,-1);
    assert.equal(f.query('button.back').disabled,false);
    assert.equal(f.query('h2').textContent,'Leaderboard');
    assert.match(f.query('h3').textContent,/Play checks entry/);
    assert.match(f.query('.total-players').textContent,/2026-12-12 21:58:42 UTC.*28 verified \/ 29 entrants/);
    const first=f.rows().map(b=>b.value);assert.equal(first.length,20);
    assert.ok(f.key('ArrowRight'));
    const second=f.rows().map(b=>b.value);assert.equal(second.length,8);
    const rows=[...first,...second];
    assert.deepEqual(rows.map(r=>r.accountId),Array.from(entries,r=>r.accountId));
    assert.ok(rows.every(r=>!r.pending&&r.timeMs.numberOfFrames!==41305&&r.verified&&!r.eventRp));
    assert.equal(f.query('.sq-event-earned-rp'),null);f.clean();
    return rows.map(r=>[r.rank,r.isSelf,r.timeMs.numberOfFrames]);
  };
  return f;
}

for(const [profile,viewer,waiting] of [['guest','guest-generated-01',false],['fresh',sha('fresh'),false],['waiting',sha('synthetic 23'),true]]){
  test('combined: '+profile+' cold and warm native tile vs Event standings, then ordinary entry',async()=>{
    const f=together({viewer,waiting}),before=f.normalField();
    assert.equal(before.length,waiting?1:0);
    if(waiting)assert.equal(before[0].runVerified,false);
    let prior;
    for(let visit=1;visit<=2;visit++){
      assert.equal(await f.launch(),true);assert.deepEqual(f.errors,[]);
      assert.equal(f.native,visit);assert.equal(f.requests.length,visit);
      assert.equal(f.ui.isTrackNavigationCurrent(trackId,viewer),true);
      assert.ok(!f.log.includes('shell'));
      const field=f.field();
      assert.deepEqual(field.filter(r=>r[1]).map(r=>r[0]),waiting?[24]:[]);
      if(prior)assert.deepEqual(field,prior);prior=field;
      f.back();
    }
    await f.card();
    for(let i=0;i<100&&!f.root.isConnected;i++)await new Promise(r=>setTimeout(r,2));
    assert.equal(f.native,3);assert.equal(f.requests.length,2);assert.deepEqual(f.field(),prior);
    f.back();assert.equal(f.log.filter(s=>s==='shell').length,1);
    assert.equal(f.other(),false);assert.equal(f.ordinary,1);assert.deepEqual(f.normalField(),before);
    assert.equal(f.opens.length,3);assert.ok(f.reads.length>0);f.clean();
  });
}

for(const [reason,change] of [
  ['unverified row',b=>{b.entries[0].verified=false;}],['other assignment',b=>{b.period.trackId=sha('other');}],
  ['duplicate racer',b=>{b.entries[1].accountId=b.entries[0].accountId;}],['final',b=>{b.final=true;}]
])test('combined: sealed reader rejects '+reason+' without opening practice or ordinary',async()=>{
  const f=together({mutate:change});assert.equal(await f.launch(),false);
  assert.deepEqual(f.opens,[]);assert.equal(f.errors.length,1);assert.deepEqual(f.log,[]);f.clean();
});

for(const [reason,change] of [
  ['profile A-B-A',f=>f.context.ghostAccountVisit+=2],['Escape',f=>f.escape()],
  ['card detached',f=>f.button.isConnected=false],['other navigation',f=>f.context.rankedTrackNavigationEpoch++],
  ['rollover',f=>f.context.nativeWeeklySelection.endTime='2026-12-20T20:00:00.000Z']
])test('combined: '+reason+' during packed bytes cancels without relaunch or error', {timeout:3000},async()=>{
  const f=together(),start=Promise.withResolvers(),gate=Promise.withResolvers();
  f.beforeBytes=()=>{start.resolve();return gate.promise;};
  const pending=f.launch();await start.promise;change(f);gate.resolve();
  assert.equal(await pending,false);assert.deepEqual(f.opens,[]);assert.deepEqual(f.errors,[]);f.clean();
});

function beforeEnrichment(f){
  f.bridge.readCatalog=async()=>({periods:[],archives:[]});
  f.bridge.normalKodubPeriod=()=>({...assignment});
  f.bridge.readWeeklyCatalog=async()=>({periods:[{...f.period}],archives:[]});
}

test('early featured click joins the weekly schedule without re-entry or replacing a waiting PB',async()=>{
  const f=together({waiting:true});beforeEnrichment(f);
  const saved=f.normalField();
  assert.equal(await f.launch(),true);f.field();
  assert.equal(f.native,1);assert.deepEqual(f.errors,[]);assert.deepEqual(f.normalField(),saved);
});

for(const [name,interrupt] of [
  ['profile visit',f=>f.context.ghostAccountVisit+=2],['Back',f=>f.escape()],
  ['new snapshot',f=>f.context.eventCloudRead.snapshotEpoch++],
  ['different selection',f=>f.context.nativeWeeklySelection.trackId=sha('new')]
])test('late weekly enrichment cannot open after '+name,async()=>{
  const f=together();beforeEnrichment(f);
  const gate=Promise.withResolvers();let reads=0;
  f.bridge.readWeeklyCatalog=()=>{reads++;return gate.promise;};
  const opening=f.launch();await turn();interrupt(f);gate.resolve({periods:[{...f.period}]});
  assert.equal(await opening,false);assert.equal(reads,1);
  assert.deepEqual(f.opens,[]);assert.deepEqual(f.errors,[]);assert.deepEqual(f.reads,[]);
});

for(const reason of ['missing','different','duplicate','existing conflict','no proof'])test('early weekly: reject '+reason+' and never use the ordinary board',async()=>{
  const f=together({mutate:reason==='no proof'?b=>{b.entries[0].verified=false;}:undefined});
  beforeEnrichment(f);
  const wrong={...f.period,trackId:sha('other track')};
  if(reason==='existing conflict')f.bridge.readCatalog=async()=>({periods:[wrong]});
  if(reason==='missing')f.bridge.readWeeklyCatalog=async()=>null;
  if(reason==='different')f.bridge.readWeeklyCatalog=async()=>({periods:[wrong]});
  if(reason==='duplicate')f.bridge.readWeeklyCatalog=async()=>({periods:[f.period,f.period]});
  assert.equal(await f.launch(),false);assert.equal(f.errors.length,1);
  assert.deepEqual(f.opens,[]);assert.equal(f.ordinary,0);
});

test('explicit retry after local schedule failure rebuilds just the static assets despite the cached failure',async()=>{
  const f=together(),assets=[];
  const read=take('  async function localEventCatalog(', '  const directPublicReads=')
    .replace("import(new URL('./schedule.mjs',eventsModuleUrl).href)",'fixtureSchedule');
  const ctx={URL,Date:f.context.Date,eventsModuleUrl:'https://static.test/events/client.mjs',
    kodubAdapter,nativeWeeklySelection:selection,localEventSchedulePromise:null,
    fixtureSchedule:{scheduledCatalog:()=>({periods:[],archives:[]})},eventRequestSignal:()=>null,
    warmLocalWeeklyCatalog(){assert.fail('no recursive weekly feed');},
    fetch:async url=>{
      assets.push(url.pathname);
      return {ok:assets.length!==1,json:async()=>({periods:[],archives:[]})};
    }};
  const api=runInNewContext(read+';({localEventCatalog,'+take('readWeeklyCatalog:retry=>','clearFeaturedNotice,')+'})',ctx);
  f.bridge.normalKodubPeriod=()=>assignment;
  f.bridge.readCatalog=api.localEventCatalog;
  f.bridge.readWeeklyCatalog=api.readWeeklyCatalog;
  assert.equal(await f.launch(),false);
  assert.equal(api.readWeeklyCatalog(false),null);
  assert.equal(await f.launch(),true);f.field();
  assert.deepEqual(assets,['/events/rotation.json','/events/public-catalog.json','/events/rotation.json','/events/public-catalog.json']);
  assert.equal(f.native,1);
});

test('a successful retry removes only the stale featured error',async()=>{
  const f=together();beforeEnrichment(f);
  const good=f.bridge.readWeeklyCatalog;let removed=0;
  f.bridge.readWeeklyCatalog=async()=>null;
  f.context.showRankedTrackNavigationError=()=>({remove(){removed++;}});
  assert.equal(await f.launch(),false);assert.equal(removed,0);
  f.bridge.readWeeklyCatalog=good;
  assert.equal(await f.launch(),true);assert.equal(removed,1);
});

test('combined: rollover uses the same preview, not the ordinary tile',async()=>{
  const f=together({rollover:true});assert.equal(await f.launch(),true);
  assert.equal(f.native,0);assert.equal(f.imports,1);f.field();f.back();
});
test('combined: Escape while the rollover native import is pending', {timeout:3000},async()=>{
  const f=together({rollover:true}),start=Promise.withResolvers(),gate=Promise.withResolvers();
  f.beforeImport=()=>{start.resolve();return gate.promise;};
  const pending=f.launch();await start.promise;f.escape();gate.resolve();
  assert.equal(await pending,false);assert.equal(f.imports,0);
  assert.equal(f.ui.isTrackNavigationCurrent(trackId,f.viewer),false);assert.deepEqual(f.errors,[]);f.clean();
});
test('combined: successful handoff survives card removal, but not an authentication change',async()=>{
  const f=together();assert.equal(await f.launch(),true);
  assert.equal(f.button.isConnected,false);f.ui.tick({cachedOnly:true});f.field();
  f.context.ghostAuthVisit++;f.ui.tick({cachedOnly:true});
  assert.equal(f.ui.isTrackNavigationCurrent(trackId,f.viewer),false);
  assert.equal(f.query('.container'),f.normal);f.clean();
});
test('combined: superseded cold guest request cannot open over a newer profile', {timeout:3000},async()=>{
  const f=together(),start=Promise.withResolvers(),gate=Promise.withResolvers();
  f.bridge.readCatalog=async()=>{start.resolve();await gate.promise;return {periods:[f.period]};};
  const first=f.launch();await start.promise;
  f.viewer=sha('synthetic 3');f.context.ghostAccountVisit++;
  const second=f.launch();await Promise.resolve();gate.resolve();
  assert.deepEqual(await Promise.all([first,second]),[false,true]);
  assert.equal(f.native,1);assert.deepEqual(f.opens,[trackId]);assert.deepEqual(f.errors,[]);
  assert.deepEqual(f.field().filter(row=>row[1]).map(row=>row[0]),[4]);f.back();
});
test('combined: A-B-A after native handoff removes the field and never revives it',async()=>{
  const f=together({viewer:sha('synthetic 23'),waiting:true});assert.equal(await f.launch(),true);
  const former=f.viewer;f.viewer=sha('other');f.context.ghostAccountVisit++;
  f.viewer=former;f.context.ghostAccountVisit++;
  f.ui.tick({cachedOnly:true});f.ui.tick({cachedOnly:true});
  assert.equal(f.ui.isTrackNavigationCurrent(trackId,former),false);assert.equal(f.query('.container'),f.normal);
  assert.equal(f.native,1);assert.equal(f.query('button.main.self'),null);f.clean();
});

test('combined: cross-tab identity changed and returned before the field arrived',async()=>{
  const f=together({viewer:sha('viewer'),waiting:true});
  const gate=Promise.withResolvers(),started=Promise.withResolvers();
  f.beforeBytes=async()=>{started.resolve();await gate.promise;};
  const launch=f.launch();await started.promise;f.switchStorage();f.switchStorage();gate.resolve();
  assert.equal(await launch,false);assert.equal(f.native,0);assert.equal(f.ordinary,0);f.clean();
});

test('combined: initial session restore keeps the featured visit, later account changes retire it',async()=>{
  const f=together();assert.equal(await f.launch(),true);
  f.context.initialEventAuthVisit=++f.context.ghostAuthVisit;
  f.ui.tick({cachedOnly:true});f.field();
  assert.equal(f.ui.isTrackNavigationCurrent(trackId,f.viewer),true);
  f.context.ghostAuthVisit+=2;f.ui.tick({cachedOnly:true});
  assert.equal(f.ui.isTrackNavigationCurrent(trackId,f.viewer),false);
  assert.equal(f.query('.container'),f.normal);f.clean();
});
