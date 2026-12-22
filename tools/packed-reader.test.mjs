import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {gzipSync} from 'node:zlib';

const staged=new URL('../',import.meta.url);
const source=(path,root=staged)=>readFileSync(new URL(path,root),'utf8').replaceAll('\r\n','\n');
const take=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const client=source('events/client.mjs'),patch=source('polytrack_062_patch.js');
globalThis.fetch=()=>assert.fail('no transport');

const {installEvents,eventRowVerified,savedAwardPeriods}=await import('../events/client.mjs');
const {createPublicSnapshotReader}=await import('./public-snapshot-client.mjs');
const {archivePeriodCounts,archiveSnapshotState}=await import('../events/archive-view.mjs');
const {buildSnapshotFastIndex,buildSnapshotBootstrapIndex}=await import('./track-snapshot-paging.mjs');
const {buildSnapshotLookupShards}=await import('./snapshot-package.mjs');
const sha=data=>createHash('sha256').update(data).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value)+'\n');
const day=86400000,at=Date.UTC(2030,0,6,3),directory='https://package.invalid/public-snapshots103/';
const logical='events-interim.json';
function makeBoard(kind,verifiedCount,entrantCount,offset=0){
  const daily=kind==='daily',kodub=kind==='kodub';
  const startsAt=Date.UTC(2030,0,daily?6:kind==='weekly'?0:-1,kodub?20:0)+offset;
  const endsAt=startsAt+day*(daily?1:7);
  const key=new Date(startsAt).toISOString().slice(0,10).replaceAll('-','');
  const period={id:kodub?'kodub_'+endsAt:(daily?'d_':'w_')+key,kind,trackId:sha(kind),startsAt,endsAt,maxRp:kodub?700:daily?100:500};
  const entries=Array.from({length:verifiedCount},(_,i)=>({
    accountId:(i+1).toString(16).padStart(64,'0'),name:'Generated '+i,timeMs:1200+(i===1?0:i),
    rank:i===1?1:i+1,submittedAt:startsAt+i,verified:true
  }));
  const cutoff=new Date(at-(daily?1:7)*3600000+offset).toISOString();
  return {period,cutoff,archived:false,final:false,entrantCount,verifiedCount,entries};
}
function fixture(){
  const boards=[makeBoard('weekly',44,44),makeBoard('kodub',28,29),makeBoard('daily',0,0)];
  const doc={schema:'ranked-events-interim-v1',generation:103,boards};
  const state={now:at,viewer:sha('generated viewer'),epoch:6};
  const context={doc,boards,state,period:{...boards[0].period,scheduleOnly:true,entrantLimit:200}};
  return context;
}

// No real source records, browser, disk package, network or native playback.
function pack(f,{extra={},fast=true,compact=true,boot=true,mutateIndex,mutateBootstrap,mutateFiles,
    pin,baseUrl=directory,bytes=json(f.doc),before=()=>{}}={}){
  const files=new Map(),calls=[],index={schemaVersion:1,generation:103,publishedAt:at-60000,encoding:'gzip-xor-a7-v1',lookupShardsVersion:1,files:{}};
  for(const [path,decoded] of Object.entries({[logical]:bytes,...extra})){
    const encoded=gzipSync(decoded).map(b=>b^0xa7),digest=sha(encoded);
    const record={path:digest+'.bin',sha256:digest,decodedBytes:decoded.length};
    index.files[path]=record;files.set(record.path,encoded);
  }
  mutateIndex?.(index);
  for(const [bucket,shard] of buildSnapshotLookupShards(index))files.set(bucket+'.json',json(shard));
  const bootstrap=fast?buildSnapshotFastIndex(index):buildSnapshotBootstrapIndex(index);
  mutateBootstrap?.(bootstrap);
  files.set(fast?'bootstrap-fast.json':'bootstrap-index.json',json(bootstrap));
  const full=compact?{...index,compactIndexVersion:1,partial:false,files:Object.fromEntries(
    Object.entries(index.files).map(([k,r])=>[k,[r.sha256,r.decodedBytes]]))}:index;
  files.set('index.json',json(full));
  const trust={generation:103,indexSha256:sha(files.get('index.json'))};
  mutateFiles?.(files,index);
  const reader=createPublicSnapshotReader({baseUrl,packed:true,bootstrap:boot,optimizedIndex:true,
    eventPackage:pin===undefined?trust:pin,payloadShards:null,now:()=>f.state.now,
    fetchImpl:async url=>{
      assert.equal(url.origin,'https://package.invalid');
      const key=url.pathname.split('/').at(-1);calls.push(key);
      await before(key);
      return files.has(key)?new Response(files.get(key)):new Response(null,{status:404});
    }
  });
  return {reader,files,calls,index,trust};
}
function bridgeMethod(reader,content){
  const adapter=take(patch,'  const eventPackage=','  let publicSnapshotRetryAt=');
  return runInNewContext(adapter+'\neventPackage?readInterimEvent:null;',{
    document:{querySelector:()=>content===null?null:{content}},
    ensurePublicSnapshotReader:async()=>reader,snapshotOnlyForNewAccount:()=>true
  });
}
for(const [kind,n,entrants] of [['weekly',44,44],['kodub',28,29],['daily',0,0]]){
  test(kind+' verified-only package round trip, own cutoff, no warm-up',async()=>{
    const f=fixture(),p=f.boards.find(b=>b.period.kind===kind).period;
    const {reader,calls,trust}=pack(f,{fast:kind!=='daily',compact:kind!=='kodub'});
    assert.equal(bridgeMethod(reader,null),null);
    const read=bridgeMethod(reader,JSON.stringify(trust));
    assert.deepEqual(calls,[]);
    const visit=await read({...p,scheduleOnly:true},()=>true);
    assert.equal(visit?.kind,'interim');
    const capture=visit.capture;
    assert.deepEqual(Object.keys(capture),['rows','entrants','cutoff']);
    assert.equal(capture.rows.length,n);assert.equal(capture.entrants,entrants);
    assert.equal(capture.cutoff,f.boards.find(b=>b.period.kind===kind).cutoff);
    assert.ok(Object.isFrozen(capture)&&Object.isFrozen(capture.rows)&&capture.rows.every(Object.isFrozen));
    assert.ok(capture.rows.every(r=>eventRowVerified(r)&&!('rp' in r)&&!('runId' in r)));
    assert.equal(calls.filter(k=>k.endsWith('.bin')).length,1);
    assert.equal(calls.filter(k=>k==='index.json').length,1);
    assert.equal(await reader('event',p.id),null);
    f.state.now=p.endsAt;
    assert.equal(visit.current(),false);
    assert.equal(await reader.interimEvent({...p,scheduleOnly:true}),null);
  });
}
test('no self-authentication: mutated raw index, stale bootstraps, unsupported release or failed reads',async()=>{
  for(const opts of [
    {pin:null},{pin:{generation:103,indexSha256:sha('untrusted')}},
    {baseUrl:directory.replace('103','102')},{baseUrl:directory.replace('103','104')},
    {mutateFiles:m=>m.set('index.json',Buffer.concat([m.get('index.json'),Buffer.from(' ')]))},
    {mutateFiles:m=>m.delete('index.json')},
    {mutateIndex:i=>i.generation=102},{compact:false,mutateIndex:i=>i.partial=true},
    {mutateIndex:i=>i.publishedAt=at+1},{mutateIndex:i=>i.publishedAt=at-day},
    {mutateBootstrap:i=>delete i.files[logical]},{mutateBootstrap:i=>i.generation=101,fast:false},
    {mutateBootstrap:i=>i.files[logical][0]=sha('wrong')},
    {mutateBootstrap:i=>i.files['events/'+fixture().period.id+'.json']=i.files[logical]},
    {mutateFiles:(m,i)=>m.set(i.files[logical].path,Buffer.from('wrong'))},
    {mutateFiles:(m,i)=>m.delete(i.files[logical].path)},
    {mutateIndex:i=>i.files[logical].decodedBytes++},{mutateIndex:i=>i.files[logical].decodedBytes=262145},
    {bytes:Buffer.from('{')},{bytes:Buffer.from([0xff])}
  ]){
    const f=fixture(),{reader,calls}=pack(f,opts);
    assert.equal(await reader.interimEvent(f.period),null);
    assert.ok(!calls.includes('snapshot-current.json'));
  }
  const f=fixture(),{reader,calls}=pack(f);
  assert.equal(await bridgeMethod(reader,'{')(f.period,()=>true),null);
  assert.deepEqual(calls,[]);
});
test('signed but inconsistent fields, membership, ties, terminal and scoring payloads fail closed',async()=>{
  for(const mutate of [
    f=>f.doc.generation++,f=>f.doc.schema='normal',f=>f.doc.boards[2]=f.doc.boards[0],
    f=>f.period.trackId=sha('other'),f=>f.period.kind='daily',f=>f.period.startsAt++,f=>f.period.maxRp--,
    f=>f.period.entrantLimit=4,f=>f.period.archived=true,f=>f.period.scheduleOnly=false,
    f=>f.period.enabled=false,f=>f.period.historyOnly=true,
    (f,b)=>b.final=true,(f,b)=>b.archived=true,(f,b)=>b.cutoff='invalid',
    (f,b)=>b.cutoff=new Date(at).toISOString(),(f,b)=>b.cutoff=new Date(b.period.startsAt-1).toISOString(),
    (f,b)=>b.pendingPlaybacks=[],(f,b)=>b.entrantCount--,(f,b)=>b.verifiedCount++,
    (f,b)=>b.period.trackId=sha('wrong'),(f,b)=>b.period.id='invented',(f,b)=>b.entries.pop(),
    (f,b,r)=>r.accountId=b.entries[1].accountId,(f,b,r)=>r.accountId=sha('inverted tie order'),
    (f,b,r)=>r.timeMs=0,(f,b,r)=>r.submittedAt=at,
    (f,b,r)=>r.rank=2,(f,b)=>b.entries[2].rank=2,(f,b,r)=>r.name='\u202e',
    (f,b,r)=>r.pending=true,(f,b,r)=>r.verified=false,(f,b,r)=>r.reviewHold=true,
    (f,b,r)=>r.rp=10,(f,b,r)=>r.eventRpEligible=true,(f,b,r)=>r.replay='bad'
  ]){
    const f=fixture();mutate(f,f.boards[0],f.boards[0].entries[0]);
    const {reader}=pack(f);assert.equal(await reader.interimEvent(f.period),null,String(mutate));
  }
});
test('primary coverage, even empty, wins without loading the sidecar',async()=>{
  const f=fixture(),id=f.period.id;
  const primary={id,period:f.boards[0].period,updatedAt:at-65000,entries:[],archived:false};
  const {reader,calls,index}=pack(f,{extra:{['events/'+id+'.json']:json(primary)}});
  assert.equal((await reader.interimEvent(f.period)).kind,'primary');
  assert.equal(calls.includes(index.files[logical].path),false);
  assert.deepEqual((await reader('event',id)).entries,[]);
});
test('damaged or mismatched primary never falls back to the interim field',async()=>{
  const f=fixture(),id=f.period.id,key='events/'+id+'.json';
  const primary={id,period:f.boards[0].period,updatedAt:at-65000,entries:[],archived:false};
  for(const opts of [
    {extra:{[key]:json({...primary,period:f.boards[1].period})}},
    {extra:{[key]:json({...primary,archived:true})}},
    {extra:{[key]:json(primary)},mutateFiles:(m,i)=>m.delete(i.files[key].path)},
    {extra:{[key]:json(primary)},mutateBootstrap:i=>delete i.files[key]}
  ]){
    const {reader,calls,index}=pack(f,opts);
    assert.equal(await reader.interimEvent(f.period),null);
    assert.equal(calls.includes(index.files[logical].path),false);
  }
});
test('retire outstanding payload on package pointer change',async()=>{
  const f=fixture(),gate=Promise.withResolvers(),started=Promise.withResolvers();
  const {reader,files}=pack(f,{before:key=>{if(key.endsWith('.bin')){started.resolve();return gate.promise;}}});
  files.set('snapshot-current.json',json({currentdir:'public-snapshots104'}));
  const work=reader.interimEvent(f.period);
  await started.promise;assert.equal(await reader.refresh(),true);gate.resolve();
  assert.equal(await work,null);
  assert.equal(await reader.interimEvent(f.period),null);
});

function elements(){
  class El{
    constructor(tag){
      this.tag=tag;this.ownerDocument=doc;this.dataset={};this.listeners={};this.children=[];
      this.attrs={};this.slots={};this.isConnected=true;this.textContent='';
      this.classList={contains:()=>false,toggle(){},add(){},remove(){}};
    }
    all(){return [this,...this.children.flatMap(c=>c.all())];}
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=items;}
    setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,fn){this.listeners[k]=fn;}
    querySelector(k){return this.slots[k]||null;}
    querySelectorAll(){return [];}
    remove(){this.isConnected=false;}
    contains(){return false;}
    focus(){}
    set innerHTML(value){
      this.html=value;
      if(value.includes('sq-events-dialog')){
        this.slots.main=new El('main');
        this.slots['[data-event-close]']=new El('button');
      }
    }
  }
  const doc={createElement:tag=>new El(tag),createTextNode:text=>Object.assign(new El('#text'),{textContent:text}),
    getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],listeners:{},
    addEventListener(k,fn){this.listeners[k]=fn;}};
  doc.body=new El('body');
  return doc;
}

function installFixture(t,f,options={}){
  const packed=pack(f,options);
  f.bridge={snapshotOnly:()=>true,normalEventSnapshotEpoch:()=>f.state.epoch,accountId:()=>f.state.viewer,
    readInterimEvent:bridgeMethod(packed.reader,JSON.stringify(packed.trust))};
  const doc=elements(),calls=[],storage=[];
  t.mock.timers.enable({apis:['setTimeout','Date'],now:f.state.now});
  Object.assign(globalThis,{document:doc,window:{addEventListener(){}},MutationObserver:class{observe(){}},
    __ptRankedDataStorage:{getItem:()=>null,setItem:key=>storage.push(key)}});
  t.after(()=>{for(const key of ['document','window','MutationObserver','__ptRankedDataStorage'])delete globalThis[key];});
  Object.assign(f.bridge,{
    readCatalog:async()=>({periods:[f.period],archives:[]}),
    openTrack:async trackId=>{assert.equal(trackId,f.period.trackId);calls.push('track');return true;},
    // Stop at the real 561 race setup boundary. Never start a game or install capture.
    require:()=>{calls.push('capture');return null;},
    submit:()=>calls.push('submit'),readSnapshot:()=>calls.push('snapshot'),
    readArchivedSnapshot:()=>calls.push('archive'),readStaticEventSnapshot:()=>calls.push('static'),
    readReplay:()=>calls.push('replay'),startEventRace:()=>calls.push('race')
  });
  const ui=installEvents(f.bridge);
  return {packed,ui,calls,storage,doc,open:()=>ui.openEvent({kind:f.period.kind,trackId:f.period.trackId})};
}

test('stale native car menu never receives an event projection even if same account',async t=>{
 const f=fixture(),app=installFixture(t,f),id=f.period.trackId;
 let mounted=0;
 const root={__pt062EventWatch:{version:1,trackId:'other'},querySelector(){mounted++;return null;}};
 const previous=app.doc.querySelector;
 app.doc.querySelector=k=>k==='.track-info-ui'?root:previous(k);
 await app.open();
 assert.equal(mounted,0);assert(!app.ui.isTrackNavigationCurrent(id));
 root.__pt062EventWatch.trackId=id;app.ui.tick({cachedOnly:true});
 assert(!app.ui.isTrackNavigationCurrent(id));assert.equal(mounted,0);
});
test('load interrupted by change of epoch while native track opens',async t=>{
 const f=fixture(),app=installFixture(t,f),pending=Promise.withResolvers(),start=Promise.withResolvers();
 f.bridge.openTrack=()=>{start.resolve();return pending.promise};
 const ready=app.open();await start.promise;f.state.epoch++;pending.resolve(true);
 assert.equal(await ready,false);assert(!app.ui.isTrackNavigationCurrent(f.period.trackId));
});
test('hidden weekly opens against archive navigation, not competitive race enrollment',()=>{
 const source=patch.slice(patch.indexOf('openTrack:id=>'),patch.indexOf(',startEventRace,watchEvent:'));
 assert(source.length>12);
 let current=true;
 const open=runInNewContext('({'+source+'}).openTrack',{
  nativeWeeklySelection:{trackId:'week'},document:{querySelector:()=>null},
  eventUi:{isEntered:()=>false,isTrackNavigationCurrent:(id,viewer)=>current&&id==='week'&&viewer==='a'},
  activeRankedAccountId:()=>'a',openKodubWeeklyFromEvents:cb=>cb});
 const guard=open('week');assert.equal(guard(),true);current=false;assert.equal(guard(),false);
});

test('Community spotlight and primary Play stay native before and after explicit interim navigation',async t=>{
  const f=fixture();f.period={...f.boards[1].period,scheduleOnly:true};const app=installFixture(t,f);
  const click=(spotlight=false)=>{
    const button={
      closest:selector=>spotlight&&selector==='.sq-kodub-weekly',
      matches:selector=>!spotlight&&selector==='.track-info-ui .side-panel button.play',
      querySelector:()=>null,textContent:'Play'
    };
    app.doc.listeners.click({
      target:{closest:()=>button},isTrusted:true,
      preventDefault:()=>assert.fail('intercepted default Community Play'),
      stopImmediatePropagation:()=>assert.fail('stopped native handler')
    });
  };
  click(true);click();
  assert.deepEqual(app.calls,[]);assert.equal(app.packed.calls.filter(k=>k.endsWith('.bin')).length,0);
  assert.equal(await app.open(),true);
  assert.ok(app.ui.isTrackNavigationCurrent(f.period.trackId));
  click(true);click();
  assert.equal(app.ui.isTrackNavigationCurrent(f.period.trackId),false);
  assert.deepEqual(app.calls,['track']);assert.equal(app.packed.calls.filter(k=>k.endsWith('.bin')).length,1);
});

function mountTrack(doc,trackId){
  const root=doc.createElement('section'),board=doc.createElement('div'),added=[];
  root.__pt062EventWatch={version:1,trackId};
  root.slots[':scope > .leaderboard-ui:not(.sq-event-board)']=board;
  doc.querySelector=s=>s==='.track-info-ui'?root:null;
  // The active preview queries the detached native markup for its footer.
  doc.createDocumentFragment=()=>Object.assign(doc.createElement('#fragment'),{cloneNode:()=>doc.createElement('div')});
  board.style={getPropertyValue:()=>'',getPropertyPriority:()=>'',setProperty(){},removeProperty(){}};
  board.getAttribute=()=>null;board.removeAttribute=()=>{};
  for(const s of ['h2','h3','.container','.pages','.total-players','button.back','.button-wrapper'])
    board.slots[s]=doc.createElement('div');
  board.slots.h2.textContent='Leaderboard';
  board.slots['.back']=board.slots['button.back'];
  board.__pt062EventRows={version:1,render(host,row){
    added.push(row);const button=doc.createElement('button');host.append(button);return button;
  }};
  return {root,board,added,total:board.slots['.total-players'],container:board.slots['.container'],pages:board.slots['.pages']};
}

for(const [i,sizes] of [[0,[20,20,4]],[1,[20,8]],[2,[0]]]){
  test('real staged client: saved native pages '+sizes.join('+')+', no eligible replay selection',async t=>{
    const f=fixture(),b=f.boards[i];
    f.period={...b.period,scheduleOnly:true};
    const app=installFixture(t,f),track=mountTrack(app.doc,f.period.trackId);
    assert.deepEqual(app.packed.calls,[]);
    assert.equal(await app.open(),true);
    assert.equal(app.ui.isEntered(f.period.trackId),false);
    assert.ok(app.ui.isTrackNavigationCurrent(f.period.trackId));
    assert.equal(app.ui.captureReady(),false);
    assert.equal(f.period.scheduleOnly,true);
    for(const [page,size] of sizes.entries()){
      if(page)track.pages.children.at(-1).onclick();
      assert.equal(track.container.children.length,size);
      assert.ok(track.container.children.every(button=>button.disabled&&!button.onclick));
      const heading=track.board.slots.h3.textContent;
      assert.equal(track.board.slots.h2.textContent,'Leaderboard');
      assert.equal(heading,['Weekly','Kodub weekly','Daily'][i]+' | Event leaderboard');
      assert.equal(track.total.hidden,false,'a real saved field shows its cutoff and count, including zero');
      const stamp=b.cutoff.slice(0,19).replace('T',' ')+' UTC';
      assert.equal(track.total.textContent,'Saved at '+stamp+' | '+b.verifiedCount+' verified / '+b.entrantCount+' entrants');
      assert.equal(track.total.attrs['aria-label'],track.total.textContent+' | Page '+(page+1)+' of '+sizes.length);
      assert.doesNotMatch(heading+' '+track.total.textContent,/winner|live|enrollment|\bE?RP\b/i);
    }
    assert.deepEqual(track.added.map(row=>row.rank),b.entries.map(row=>row.rank));
    assert.ok(track.added.every(row=>row.runVerified&&!row.pending&&!('rp' in row)&&!('runId' in row)));
    if(!i){
      f.bridge.filterRevision=()=>1;
      f.bridge.filterRows=(rows,ctx)=>{
        assert.equal(ctx.maxRp,undefined);
        return {active:true,rows:[{...rows[7],rank:1,groupRp:8,rp:9},{accountId:sha('unknown')}]};
      };
      app.ui.tick({cachedOnly:true});
      assert.equal(track.container.children.length,1);
      assert.equal(track.added.at(-1).rank,8);
      assert.ok(!('groupRp' in track.added.at(-1))&&!('rp' in track.added.at(-1)));
    }
    assert.deepEqual(app.calls,['track']);
    assert.ok(app.storage.every(k=>k==='polytrack-062-events-v1'));
    f.state.now=f.period.endsAt;
    t.mock.timers.setTime(f.state.now);
    app.ui.tick({cachedOnly:true});
    assert.equal(app.ui.isTrackNavigationCurrent(f.period.trackId),false);
    assert.equal(track.board.children.length,1);
  });
}
test('real qualified Race takes original setup path without package I/O',async t=>{
  const f=fixture();delete f.period.scheduleOnly;
  const app=installFixture(t,f);
  await app.open();
  assert.deepEqual(app.packed.calls,[]);assert.deepEqual(app.calls,['capture']);
});
test('authenticated empty primary reaches race setup, not the saved preview',async t=>{
  const f=fixture(),id=f.period.id,path='events/'+id+'.json';
  const primary={id,period:f.boards[0].period,updatedAt:at-65000,entries:[],archived:false};
  const app=installFixture(t,f,{extra:{[path]:json(primary)}});
  await app.open();
  assert.ok(app.packed.calls.includes(app.packed.index.files[path].path));
  assert.ok(!app.packed.calls.includes(app.packed.index.files[logical].path));
  assert.deepEqual(app.calls,['capture']);
});
test('a changed visit cancels a native opening even if the viewer hash is unchanged',async t=>{
  const f=fixture(),app=installFixture(t,f),start=Promise.withResolvers(),gate=Promise.withResolvers();
  let visit=1;
  f.bridge.previewVisit=()=>visit;
  f.bridge.openTrack=()=>{start.resolve();return gate.promise;};
  const pending=app.open();await start.promise;
  visit++;gate.resolve(true);
  assert.equal(await pending,false);
  assert.equal(app.ui.isTrackNavigationCurrent(f.period.trackId),false);
  assert.deepEqual(app.calls,[]);
});
test('viewer change during catalog lookup cancels before index access',async t=>{
  const f=fixture(),app=installFixture(t,f),gate=Promise.withResolvers();
  f.bridge.readCatalog=()=>gate.promise;
  const work=app.open();
  f.state.viewer=sha('new viewer');gate.resolve({periods:[f.period],archives:[]});
  assert.equal(await work,false);assert.deepEqual(app.calls,[]);assert.deepEqual(app.packed.calls,[]);
});
test('corrupt package cannot open a track or enter a race',async t=>{
  const f=fixture(),app=installFixture(t,f,{mutateFiles:m=>m.set('index.json',Buffer.from('{}'))});
  assert.equal(await app.open(),false);assert.deepEqual(app.calls,[]);
});
for(const [reason,configure] of [
  ['missing index',()=>({mutateFiles:m=>m.delete('index.json')})],
  ['missing payload',()=>({mutateFiles:(m,index)=>m.delete(index.files[logical].path)})],
  ['corrupt payload',()=>({mutateFiles:(m,index)=>m.set(index.files[logical].path,Buffer.from('broken'))})],
  ['untrusted index',()=>({pin:{generation:103,indexSha256:sha('wrong pin')}})],
  ['nonmatching assignment',f=>{f.period.trackId=sha('other track');}],
  ['valid package without requested period',f=>{f.doc.boards.shift();}],
  ['invalid row in another field',f=>{f.doc.boards[1].entries[0].verified=false;}],
  ['mismatched primary',f=>({extra:{['events/'+f.period.id+'.json']:json({
    id:f.period.id,period:f.boards[1].period,updatedAt:at-65000,archived:false,entries:[]
  })}})]
])test('no native launch or race: '+reason,async t=>{
  const f=fixture(),app=installFixture(t,f,configure(f));
  assert.equal(await app.open(),false);
  assert.ok(app.packed.calls.includes('index.json'));
  assert.deepEqual(app.calls,[]);
  assert.equal(app.ui.isTrackNavigationCurrent(f.period.trackId),false);
  assert.equal(app.ui.isEntered(f.period.trackId),false);
  assert.equal(app.ui.captureReady(),false);
  assert.ok(app.storage.every(k=>k==='polytrack-062-events-v1'));
});
for(const reason of ['viewer','visit','epoch','navigate','qualified','expired','binding']){
  test('pending package discarded after '+reason,async t=>{
    const f=fixture(),gate=Promise.withResolvers(),start=Promise.withResolvers();
    const app=installFixture(t,f,{before:key=>{if(key.endsWith('.bin')){start.resolve();return gate.promise;}}});
    f.bridge.previewVisit=()=>f.state.visit||0;
    const pending=app.open();await start.promise;
    if(reason==='viewer')f.state.viewer=sha('different');
    if(reason==='visit')f.state.visit=2;
    if(reason==='epoch')f.state.epoch++;
    if(reason==='navigate')app.ui.leave();
    if(reason==='qualified'){f.period={...f.period,scheduleOnly:false};await app.ui.refreshCatalog(true);}
    if(reason==='expired'){f.state.now=f.period.endsAt;t.mock.timers.setTime(f.state.now);}
    if(reason==='binding')f.period.trackId=sha('switched track');
    gate.resolve();assert.equal(await pending,false);
    assert.deepEqual(app.calls,[]);
  });
}
test('mounted visit retired on native track replacement, no same-account resurrection',async t=>{
  const f=fixture(),app=installFixture(t,f),v=mountTrack(app.doc,f.period.trackId);
  assert.equal(await app.open(),true);
  const rows=v.added.length;assert.equal(rows,20);
  v.root.__pt062EventWatch.trackId=sha('replacement');app.ui.tick({cachedOnly:true});
  v.root.__pt062EventWatch.trackId=f.period.trackId;app.ui.tick({cachedOnly:true});
  assert.equal(app.ui.isTrackNavigationCurrent(f.period.trackId),false);
  assert.equal(v.added.length,rows);
});

test('archived final uses ordinary event and replay keys, verified selection reaches native Watch',async()=>{
  const f=fixture(),viewer=f.state.viewer;
  const b=makeBoard('weekly',1,1,-7*day),{period}=b;
  const row={...b.entries[0],runId:sha('synthetic run'),replayHash:sha('synthetic playback'),
    rp:17,eventRpEligible:true,pending:false,runVerified:true};
  const final={period,id:period.id,archived:true,updatedAt:at-day,complete:true,totalEntries:1,entries:[row]};
  const replay={...row,periodId:period.id,trackId:period.trackId,replay:'synthetic playback'};
  const {reader,index,calls}=pack(f,{extra:{
    ['events/'+period.id+'.json']:json(final),
    ['event-replays/'+period.id+'/'+row.accountId+'.json']:json(replay)
  }});
  const archive={...period,archived:true};
  assert.equal(await reader.interimEvent(archive),null);
  const seen=[],messages=[];
  const bridge=runInNewContext('({'+take(patch,'        readArchivedSnapshot:async id=>','        readStaticArchiveCatalog:')+'})',
    {readPublicSnapshotBackup:reader});
  bridge.accountId=()=>viewer;bridge.require=()=>null;
  const snapshot=await bridge.readArchivedSnapshot(period.id);
  assert.equal(archiveSnapshotState(archive,snapshot),'final');
  const {verifiedEntries,winner}=archivePeriodCounts(archive,snapshot);
  assert.equal(winner.rank,1);assert.equal(winner.rp,17);
  const session={periodId:period.id,period:archive,trackId:period.trackId,archive:true,accountId:viewer,snapshot};
  const root={isConnected:true,__pt062EventWatch:{version:1,trackId:period.trackId,open:ghosts=>seen.push(...ghosts)}};
  const view={period:archive,page:0,onlyVerified:false,snapshot,visibleRows:verifiedEntries};
  const selected={periodId:period.id,accountId:viewer,targetAccountId:row.accountId,targetTimeMs:row.timeMs,
    targetRunId:row.runId,targetReplayHash:row.replayHash,targetPending:false};
  bridge.displayName=(accountId,name)=>accountId===row.accountId?'Reviewed Racer':name;
  const code=take(client,'  const displayName=row=>',';\n')+';\n'+take(client,'  const eventReplayKey=','  function eventGhostSelection(')+
    take(client,'  function replayFailure(','  async function selectEventRows(')+
    take(client,'  function watchEvent(){','  async function playEvent(){');
  const watch=runInNewContext(code+'\nwatchEvent;',{
    bridge,archiveIntent:session,sessions:{current:()=>null},launching:false,document:{querySelector:()=>root},nativeView:view,
    eventRowVerified,eventAwardRowRestricted:()=>false,preparedGhosts:new Map(),replayCache:new Map(),replayFailures:new Map(),
    selectedGhosts:new Map([[row.accountId,selected]]),pendingGhosts:new Map(),replayRequest:3,
    replayContextActive:s=>s===session&&s.accountId===bridge.accountId(),message:m=>messages.push(m),
    // Exercise 561 selection and dispatch, not actual game deserialization.
    preparePublishedEventGhost:async({row:payload,period:p,entry,viewer:v})=>{
      assert.equal(v,viewer);assert.equal(p.id,period.id);
      assert.equal(payload.trackId,p.trackId);assert.equal(payload.accountId,entry.accountId);
      assert.equal(payload.runId,entry.runId);assert.equal(sha(payload.replay),entry.replayHash);
      assert.equal(payload.timeMs,entry.timeMs);assert.equal(entry.name,'Reviewed Racer');return {synthetic:true};
    }
  });
  await watch();
  assert.equal(seen.length,1,messages.join(';'));assert.equal(seen[0].synthetic,true);
  assert.ok(calls.includes(sha('event-replays/'+period.id+'/'+row.accountId+'.json').slice(0,2)+'.json'));
  assert.ok(!calls.includes('index.json'));
  assert.equal(calls.includes(index.files[logical].path),false);
  root.__pt062EventWatch.trackId=sha('wrong watch track');
  await watch();assert.equal(seen.length,1);
});

test('saved awards include rotated periods still in the catalog, never future periods',()=>{
  const active={id:'active'}, closed={id:'prior',endsAt:50}, old={id:'stored'};
  const periods=[closed,{id:'new',endsAt:51},{id:'invalid'}];
  assert.deepEqual(savedAwardPeriods({periods:[active]},{periods,archives:[old]},50),[active,closed,old]);
  assert.deepEqual(savedAwardPeriods({periods:[active]},null,50),[active]);
  // No deduplication before the identity check: conflicting periods must reach it.
  const duplicate={...closed,endsAt:30};
  assert.deepEqual(savedAwardPeriods({},{periods,archives:[duplicate]},50),[closed,duplicate]);
});

test('a verified immediately preceding Kodub week is a boundary only, never a current leaderboard',async()=>{
  const next=(f,n=1)=>{
    const period=makeBoard('kodub',0,0,n*7*day).period;
    f.state.now=period.startsAt+60000;
    return {...period,trackId:sha('incoming'),scheduleOnly:true,entrantLimit:200};
  };
  const f=fixture(),p=next(f),{reader}=pack(f);
  const answer=await reader.interimEvent(p);
  assert.equal(answer?.kind,'next-kodub');
  assert.equal(answer.current(),true);assert.ok(Object.isFrozen(answer.assignment));
  assert.deepEqual(answer.assignment,p);assert.ok(!('capture' in answer)&&!('practicePin' in answer));
  f.state.now=p.endsAt;assert.equal(answer.current(),false);
  for(const opts of [{pin:null},{mutateIndex:i=>{i.partial=true;},compact:false},
     {mutateFiles:(m,i)=>m.delete(i.files[logical].path)},{mutateBootstrap:i=>delete i.files[logical]},
     {mutateIndex:i=>{i.publishedAt=p.startsAt;}}]){
    const f=fixture(),p=next(f);assert.equal(await pack(f,opts).reader.interimEvent(p),null);
  }
  for(const change of [f=>f.boards.splice(1,1),f=>f.boards[1].entries[0].rank=2,
    f=>f.boards[2].final=true]){
    const f=fixture(),p=next(f);change(f);assert.equal(await pack(f).reader.interimEvent(p),null);
  }
  const skipped=fixture();assert.equal(await pack(skipped).reader.interimEvent(next(skipped,2)),null);
  const hint=await pack(skipped).reader.interimEvent(next(skipped,2),()=>true,true);
  assert.equal(hint?.kind,'older-package');assert.ok(hint.current());
  assert.deepEqual(Object.keys(hint).sort(),['current','kind','publishedAt']);
  const damaged=fixture();damaged.boards[1].entries[0].rank=2;
  assert.equal(await pack(damaged).reader.interimEvent(next(damaged,2),()=>true,true),null);
  const canceled=fixture();
  assert.equal(await pack(canceled).reader.interimEvent(next(canceled,2),()=>false,true),null);
  const aborted=fixture();assert.equal(await pack(aborted).reader.interimEvent(next(aborted),()=>false),null);
});

for(const kind of ['daily','weekly'])test(kind+': later regular rotation opens without borrowing a result or granting entry',async()=>{
  const step=kind==='daily'?day:7*day;
  const next=f=>{
    const p=makeBoard(kind,0,0,step).period;
    f.state.now=p.startsAt+60000;
    return {...p,trackId:sha('new'),scheduleOnly:true,entrantLimit:200};
  };
  const f=fixture(),p=next(f),{reader}=pack(f),result=await reader.interimEvent(p);
  assert.equal(result?.kind,'scheduled-only');assert.ok(Object.isFrozen(result.assignment));
  assert.equal(result.current(),true);assert.deepEqual(result.assignment,p);
  for(const key of ['capture','entries','receipt','admission','practicePin'])assert.ok(!(key in result));
  p.trackId=sha('changed');assert.equal(result.current(),false);
  for(const bad of [g=>g.boards.splice(g.boards.findIndex(b=>b.period.kind===kind),1),g=>g.boards[0].final=true]){
    const g=fixture(),v=next(g);bad(g);assert.equal(await pack(g).reader.interimEvent(v),null);
  }
  const g=fixture(),v=next(g);assert.equal(await pack(g).reader.interimEvent(v,()=>false),null);
});
