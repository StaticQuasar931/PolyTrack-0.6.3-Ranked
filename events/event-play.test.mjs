import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEventSession} from './session.mjs';

const source=readFileSync(new URL('./client.mjs',import.meta.url),'utf8');
const part=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)+1));
const code=part('const timedDelivery573=', 'export function install');
const launch=part('  const competition=','  function updateEventRefreshControl');
function player({linked=false,offline=true,kind='daily'}={}){
  const p={id:kind==='kodub'?'kodub_1797796800000':kind==='weekly'?'w_20261214':'d_20261215',
    trackId:'b'.repeat(64),kind,startsAt:10,endsAt:100000,scheduleOnly:true};
  const uid=linked?{uid:'owner'}:null,accountId='a'.repeat(64);
  let at=500,visit='1:0:0',calls=0,starts=0,restart;
  const sessions=createEventSession({now:()=>at}),listeners=new Set();
  const play={addEventListener(n,f){listeners.add(f);},removeEventListener(n,f){listeners.delete(f);},
    click(){for(const f of listeners)f();starts++;}};
  const view={period:p,accountId,root:{querySelector:()=>play,isConnected:true}};
  const bridge={accountId:()=>accountId,eventUser:()=>uid,eventTabMatches:()=>true,
    previewVisit:()=>visit,normalEventSnapshotEpoch:()=>1,eventLaunchAllowed:()=>true,
    eventOwner:()=>uid?.uid||'',kodubCodeHash:()=> 'd'.repeat(64),
    eventEntryBlocker:()=>offline?'Offline':'',eventDispatchReady:()=>!offline,
    prepareEventUser(){calls++;throw Error('not on Play');},eventRequest(){calls++;throw Error();},
    startEventRace(context,go,valid){assert.ok(valid());restart=context.claimTimed();go();}};
  const testEnv={bridge,sessions,now:()=>at,crypto,TextEncoder,URLSearchParams,STORE:'events',capture:true,ensureCapture(){},
    document:{hidden:false,body:{classList:{add(){}}},addEventListener(){}},window:{addEventListener(){}},
    navigator:{onLine:!offline},read:(_,f)=>f,write(){},message(){},EVENT_RECORD_HASH:/^[a-f0-9]{64}$/,
    dialog:null,archiveIntent:{},eventIntent:null,latestFinish:null,nativePlayPermit:false,localStorage:{length:0},setTimeout,clearTimeout};
  const flow=runInNewContext(code+'\n'+launch+'\ncompetition',testEnv);
  return {async start(){const approval=await flow.authorize(view,()=>true);assert.ok(approval);
      flow.race(view,()=>true,approval,[]);assert.equal(starts,1);assert.equal(calls,0);},
    restart:()=>restart(),expire(){at=p.endsAt;},change(){visit='3:0:0';}};
}
for(const kind of ['daily','weekly','kodub'])for(const linked of [true,false])for(const offline of [true,false]){
  test(kind+' starts without network admission, linked='+linked+' offline='+offline,async()=>{
    const p=player({kind,linked,offline});await p.start();assert.equal(p.restart(),true);
    p.change();assert.equal(p.restart(),false);
  });
}
test('end of the original period stops Retry',async()=>{
  const p=player();await p.start();p.expire();assert.equal(p.restart(),false);
});


import {createHash} from 'node:crypto';
const bridgeSource=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const extract=(a,b)=>bridgeSource.slice(bridgeSource.indexOf(a),bridgeSource.indexOf(b,bridgeSource.indexOf(a)+1));
const shim=[
  'const createEventSession='+createEventSession.toString()+';sessions=createEventSession({now}); let pendingEventLaunch=null,finishVisit=0,finishWarm=null,archiveIntent=null,nativePlayPermit=false,capture=true;function ensureCapture(){} const activeRankedAccountId=bridge.accountId;',
  extract('  window.__pt062PrepareEventRace=', '  window.__pt062ResumeEventRace='),
  extract('  function startEventRace(', '  const eventCloudRequests='),
  extract('  function onlineServicePageAllowed()', '  let compatibilityOnlineAllowed='),
  'bridge.startEventRace=startEventRace;'
].join('\n');
const probe=[part('export function createEventSubmissionRetry','const eventName=').replace('export ',''),
  'const EVENT_RECORD_HASH=/^[a-f0-9]{64}$/;',code,launch.replace('return {authorize,attachEntry','return {intents,delivery,authorize,attachEntry'),'competition'].join('\n');
const account='a'.repeat(64), other='b'.repeat(64),track='c'.repeat(64),hash='d'.repeat(64);
const owner={uid:'uid_a',getIdToken:async()=>'mock'};
const start=Date.UTC(2026,11,15);
const pause=()=>new Promise(r=>setTimeout(r,2));
function harness(){
  const s={time:start+1000,user:owner,account,online:false,kind:'daily',mode:'ok',calls:[],bodies:[],visit:'0:0:0'};
  const map=s.map=new Map(),storage={get length(){return map.size},key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  let device;
  const indexedDB={open(){
    const r={result:{close(){},transaction(){const get={result:device},tx={objectStore:()=>({get:()=>get,add:v=>device=v})};
       queueMicrotask(()=>{get.onsuccess();tx.oncomplete()});return tx;}}};
    queueMicrotask(()=>r.onsuccess());return r;
  }};
  const period=()=>({id:({daily:'d_20261215',weekly:'w_20261214',kodub:'kodub_1797192000000'})[s.kind],kind:s.kind,trackId:track,startsAt:start,endsAt:start+86400000});
  const bridge={accountId:()=>s.account,eventOwner:()=>s.bound??owner.uid,eventUser:()=>s.user,eventTabMatches:id=>s.tab!==false&&id===s.account,previewVisit:()=>s.visit,
    normalEventSnapshotEpoch:()=>s.epoch??0,eventDispatchReady:()=>s.online,snapshotOnly:()=>true,
    kodubCodeHash:()=>hash,eventLaunchAllowed:()=>s.ctx.onlineServicePageAllowed(),eventEntryBlocker:()=>s.online?'':'quota',
    prepareEventUser:async()=>{},eventRequest:async(path,init)=>{
      const p=period(),type=path.includes('/entry?')?'entry':init.method==='POST'?'post':'check';
      s.calls.push(type);if(type==='post')s.bodies.push(init.body);
      if(type==='entry')return Response.json({type:'event-entry-v1',accountId:account,kind:p.kind,periodId:p.id,startsAt:p.startsAt,endsAt:p.endsAt,
        trackId:track,trackCodeHash:p.kind==='kodub'?hash:undefined,serverTime:s.time,engineDigest:'7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1',verifierVersion:'polytrack-native-bounded-v1'});
      if(type==='check'&&s.mode==='ack')return Response.json({runId:path.split('/').at(-1),status:'waiting',eventImproved:false,canonicalImproved:false,canonicalDeferred:false});
      if(type==='check')return Response.json({error:s.mode==='untrusted404'?'event_not_public':'event_run_not_found'},{status:404});
      if(s.mode==='drop')throw Error('simulated packet dropped before delivery');
      if(s.mode==='limit')return Response.json({error:'event_submit_rate'},{status:429});
      const body=JSON.parse(init.body);
      const runId=createHash('sha256').update(JSON.stringify([p.id,s.user.uid,body.attemptId])).digest('hex');
      return Response.json({status:'waiting',runId,duplicate:false},{status:202});
    }};
  const now=()=>s.time;
  s.boot=()=>{
    s.timer=null;
    const ctx=s.ctx={bridge,Date:class extends Date{static now=now},performance:{now},crypto,indexedDB,localStorage:storage,URLSearchParams,AbortSignal,URL,TextEncoder,Response,now,
      STORE:'sim',BEST:'best',REPLAYS:'replays',bestRecords:{},ownReceipts:new Map(),read:(k,d)=>JSON.parse(map.get(k)??'null')??d,
      write:(k,v)=>map.set(k,JSON.stringify(v)),cacheWrite:(k,v)=>map.set(k,JSON.stringify(v)),invalidateReceipt(){},
      document:{hidden:false,addEventListener(){},querySelector(){return null}},window:{location:{href:'https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/'}},
      navigator:{locks:{request:async(k,o,f)=>f({})}},setTimeout:(f,n)=>{s.timer={f,due:now()+n};return 1},clearTimeout(){s.timer=null},
      syncFinishPlace(){},requestAnimationFrame(){},latestFinish:null,dialog:null,sessions:{current:()=>s.session},eventIntent:null};
    Object.assign(ctx.window,{__pt062NativeTimedRestart:1,__pt062NativeEventLaunchVersion:1});
    ctx.document.body={classList:{add(){}}};
    s.comp=runInNewContext(shim+'\n'+probe,ctx);
  };
  s.boot();
  s.rows=()=>s.comp.intents.list(account);
  s.drive=async()=>{
    const p=period(),view={accountId:s.account,period:p},a=s.comp.authorize(view,()=>true);
    if(!a)return false;
    const play={addEventListener(k,f){this.seen=f},removeEventListener(){},click(){
      this.seen();assert(s.ctx.window.__pt062PrepareEventRace(track,null).allowRestart());
    }};
    view.root={isConnected:true,querySelector:()=>play};
    s.comp.race(view,()=>true,a,[]);
    const ctx={raceId:crypto.randomUUID(),accountId:s.account,trackId:track,localPlayer:true};
    s.comp.bind(ctx);s.time+=1000;
    const run={...ctx,frames:1000,timeMs:1000,carStyle:'',replay:'Zm9v'};
    assert(s.comp.finish(run));assert(s.comp.finish(run));
    for(let i=0;i<100&&s.ctx.latestFinish.delivery==='Saving replay...';i++)await pause();
    return true;
  };
  s.drain=async()=>{s.online=true;await s.comp.resume()};
  return s;
}

for(const kind of ['daily','weekly','kodub'])test(kind+' sealed delivery survives reload and guards the original attempt',async()=>{
  const s=harness();s.kind=kind;s.user=null;
  assert(await s.drive());assert.equal(s.calls.length,0);assert.equal(s.rows().length,1);
  const [{row}]=s.rows();s.user=owner;s.boot();await s.drain();
  assert.deepEqual(s.calls,['entry','post']);
  assert.equal(s.comp.delivery().list()[0].state,'waiting');
  assert.equal(s.rows().length,0);
  for(const k of ['attemptId','accountId','timeMs','frames','trackId','carStyle','replay'])assert.equal(JSON.parse(s.bodies[0])[k],row[k]);
});
test('session changes, unsigned/corrupt data and expired attempts never grant upload',async()=>{
  const s=harness();await s.drive();s.account=other;await s.drain();s.account=account;s.user={uid:'uid_b'};await s.drain();
  assert.equal(s.calls.length,0);
  s.user=owner;const record=s.rows()[0];s.map.set(record.key,JSON.stringify({body:record.body}));
  await s.drain();assert.equal(s.calls.length,0);
  const b=harness();await b.drive();await b.drive();const first=b.rows()[0];first.mac[0]^=1;
  b.map.set(first.key,JSON.stringify({body:first.body,mac:first.mac}));b.boot();
  await b.drain();await b.drain();assert.deepEqual(b.calls,['entry','post']);
  assert.notEqual(first.row.attemptId,JSON.parse(b.bodies[0]).attemptId);
  const c=harness();await c.drive();c.time+=86400001;await c.drain();assert.equal(c.calls.length,0);
});
test('two offline finishes keep a retry alarm, even after a short drain',async()=>{
  const s=harness();
  async function wake(){
    assert(s.timer);
    const {f,due}=s.timer;s.timer=null;s.time=Math.max(s.time,due);f();
    for(let i=0;i<10;i++)await pause();
  }
  await s.drive();await wake();await s.drive();await wake();await wake();
  assert(s.timer);assert.equal(s.rows().length,2);assert.deepEqual(s.calls,[]);
});
test('only an exact authenticated missing attempt permits one identical retry',async()=>{
  const s=harness();await s.drive();s.mode='drop';await s.drain();s.boot();
  for(let i=0;i<6;i++){s.time+=61000;await s.drain();}
  assert.equal(s.bodies.length,2);assert.equal(s.bodies[0],s.bodies[1]);assert.ok(s.calls.includes('check'));
  const b=harness();await b.drive();b.mode='drop';await b.drain();b.boot();b.mode='untrusted404';
  for(let i=0;i<3;i++){b.time+=61000;await b.drain();}
  assert.equal(b.bodies.length,1);
});
test('rate limit retains the same attempt and does not retry immediately',async()=>{
  const s=harness();await s.drive();s.mode='limit';await s.drain();s.boot();s.mode='ok';
  await s.drain();assert.equal(s.bodies.length,1);
  s.time+=4400000;await s.drain();
  assert.equal(s.bodies.length,2);assert.equal(s.bodies[0],s.bodies[1]);
  assert.equal(s.comp.delivery().list()[0].state,'waiting');
});
for(const change of ['visit','tab','epoch','timeout'])test('last token await rechecks admission: '+change,async()=>{
  const s=harness();let calls=0;
  s.user={uid:owner.uid,async getIdToken(){
    if(++calls===2){
      if(change==='visit')s.visit='2:0:0';
      if(change==='tab')s.tab=false;
      if(change==='epoch')s.epoch=1;
      if(change==='timeout')s.time+=31000;
    }
    return 'mock';
  }};
  assert(await s.drive());s.boot();await s.drain();
  assert.equal(calls,2);
  assert.deepEqual(s.calls,['entry']);
  assert.ok(s.timer);assert.equal(s.rows().length,1);
});
for(const closed of [false,true])test('reconcile lost receipt without re-entry; closed='+closed,async()=>{
  const s=harness();assert(await s.drive());s.mode='drop';await s.drain();s.mode='ack';
  s.time+=closed?86400001:61000;s.boot();await s.drain();
  assert.deepEqual(s.calls,['entry','post','check']);
  assert.equal(s.rows().length,0);assert.equal(s.comp.delivery().list()[0].state,'waiting');
});
test('past attempts remain preserved without consuming current event slots',async()=>{
  const s=harness();assert(await s.drive());const old=s.rows()[0].row;
  for(let i=1;i<64;i++)await s.comp.intents.save({...old,attemptId:crypto.randomUUID()});
  await assert.rejects(s.comp.intents.save({...old,attemptId:crypto.randomUUID()}),/queue full/);
  s.time=old.endsAt+1000;
  await s.comp.intents.save({...old,attemptId:crypto.randomUUID(),periodId:'d_20261216',
    startsAt:old.endsAt,startedAt:s.time-900,finishedAt:s.time,endsAt:s.time+86400000});
  assert.equal(s.rows().length,65);
  assert.equal(s.rows()[0].row.replay,old.replay);
});
for(const kind of ['daily','weekly','kodub'])test(kind+' profile restoration wakes a signed finish without changing its owner',async()=>{
  const s=harness();s.kind=kind;await s.drive();
  const attempt=s.rows()[0].row.attemptId;
  s.online=true;s.account=other;s.visit='1:0:0';s.boot();
  await s.comp.resume();assert.deepEqual(s.calls,[]);
  s.account=account;s.tab=false;s.visit='2:0:0';
  await s.comp.resume();assert.deepEqual(s.calls,[]);
  s.tab=true;
  s.comp.profileReady();s.comp.profileReady();
  assert.equal(s.timer.due,s.time);
  s.timer.f();
  for(let i=0;i<200&&s.rows().length;i++)await pause();
  assert.deepEqual(s.calls,['entry','post']);
  assert.equal(s.comp.delivery().list()[0].attemptId,attempt);
  assert.equal(s.rows().length,0);
  assert.match(source,/accountVisitChanged\(\)\{\s*competition\.profileReady\(\);/);
  assert.match(bridgeSource,/nativeProfile&&nativeEventAccount!==cleanUserId\(accountId\)[^}]*eventUi\?\.accountVisitChanged/);
});
test('interrupted unsigned saves remain local and cannot exhaust the signed queue',async()=>{
  const s=harness();await s.drive();
  const [item]=s.rows();
  s.comp.intents.remove(item);
  for(let i=0;i<64;i++){
    const id=crypto.randomUUID(),key=item.key.replace(item.row.attemptId,id);
    s.map.set(key,JSON.stringify({body:JSON.stringify({...item.row,attemptId:id})}));
  }
  assert.equal(s.rows().length,64);
  await s.drive();await s.drain();
  assert.deepEqual(s.calls,['entry','post']);
  assert.equal(s.rows().length,64);
  assert.ok(s.rows().every(i=>!i.mac&&i.row.replay===item.row.replay));
});

for(const reason of ['current','board','visit','rollover'])test('late automatic receipt respects the '+reason+' view',async()=>{
  const s=harness();await s.drive();const p=s.rows()[0].row;
  const labels=[];
  const view={period:{id:p.periodId,kind:p.kind,trackId:p.trackId},accountId:account,notify:message=>labels.push(message)};
  let active=true;
  s.comp.restore(view,()=>active);
  for(let i=0;i<30&&!s.timer;i++)await pause();
  await pause();
  assert.match(labels.at(-1),/Queued/);
  if(reason==='board')active=false;
  if(reason==='visit')s.visit='2:0:0';
  if(reason==='rollover')s.epoch=1;
  s.time+=61000;
  await s.drain();
  assert.deepEqual(s.calls,['entry','post']);
  assert.equal(s.rows().length,0);
  if(reason==='current')assert.match(labels.at(-1),/verification pending/i);
  else assert.equal(labels.length,1);
});
