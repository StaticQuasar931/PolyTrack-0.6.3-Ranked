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
const probe=[part('  function retainEventReplay(', '  function localReplayRows('),
  part('export function createEventSubmissionRetry','const eventName=').replace('export ',''),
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
  s.period=period;
  const bridge={accountId:()=>s.account,eventOwner:()=>s.bound??owner.uid,eventUser:()=>s.user,eventTabMatches:id=>s.tab!==false&&id===s.account,previewVisit:()=>s.visit,
    normalEventSnapshotEpoch:()=>s.epoch??0,eventDispatchReady:()=>s.online,snapshotOnly:()=>true,
    kodubCodeHash:()=>hash,eventLaunchAllowed:()=>s.ctx.onlineServicePageAllowed(),eventEntryBlocker:()=>s.online?'':'quota',
    prepareEventUser:async()=>{},eventRequest:async(path,init)=>{
      const p=period(),type=path.includes('/entry?')?'entry':init.method==='POST'?'post':'check';
      s.calls.push(type);if(type==='post')s.bodies.push(init.body);
      if(type==='entry'&&s.setup)return Response.json({error:'event_profile_setup_required'},{status:403});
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
      eventName:k=>k,syncFinishPlace(){},requestAnimationFrame(){},latestFinish:null,dialog:null,sessions:{current:()=>s.session},eventIntent:null};
    Object.assign(ctx.window,{__pt062NativeTimedRestart:1,__pt062NativeEventLaunchVersion:1});
    ctx.document.body={classList:{add(){}}};
    s.comp=runInNewContext(shim+'\n'+probe,ctx);
  };
  s.boot();
  s.rows=()=>s.comp.intents.list(account);
  s.drive=async(duration=1000)=>{
    const p=period(),view={accountId:s.account,period:p},a=s.comp.authorize(view,()=>true);
    if(!a)return false;
    const play={addEventListener(k,f){this.seen=f},removeEventListener(){},click(){
      this.seen();assert(s.ctx.window.__pt062PrepareEventRace(track,null).allowRestart());
    }};
    view.root={isConnected:true,querySelector:()=>play};
    s.comp.race(view,()=>true,a,[]);
    const ctx={raceId:crypto.randomUUID(),accountId:s.account,trackId:track,localPlayer:true};
    s.comp.bind(ctx);s.time+=duration;
    const run={...ctx,frames:duration,timeMs:duration,carStyle:'',replay:'Zm9v'};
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
  assert.match(source,/accountVisitChanged\(\)\{\s*syncKodubRecord\(\);\s*competition\.profileReady\(\);/);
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

for(const reason of ['current','board','detached','visit','rollover'])test('late automatic receipt respects the '+reason+' view',async()=>{
  const s=harness();await s.drive();const p=s.rows()[0].row;
  const labels=[];
  const view={period:{id:p.periodId,kind:p.kind,trackId:p.trackId},accountId:account,notify:message=>labels.push(message)};
  let active=true;
  s.comp.restore(view,()=>active);
  for(let i=0;i<30&&!s.timer;i++)await pause();
  await pause();
  assert.match(labels.at(-1),/Queued/);
  if(reason==='board')active=false;
  if(reason==='detached')view.board={isConnected:false};
  if(reason==='visit')s.visit='2:0:0';
  if(reason==='rollover')s.epoch=1;
  s.time+=61000;
  await s.drain();
  assert.deepEqual(s.calls,['entry','post']);
  assert.equal(s.rows().length,0);
  if(reason==='current')assert.match(labels.at(-1),/verification pending/i);
  else assert.equal(labels.length,1);
});

for(const kind of ['daily','weekly','kodub'])test(kind+': send the fastest fresh PB first on reconnect',async()=>{
  const s=harness();s.kind=kind;
  await s.drive(18000);await s.drive(14000);
  assert.equal(s.bodies.length,0);
  await s.drain();
  assert.deepEqual(s.bodies.map(b=>JSON.parse(b).timeMs),[14000]);
  s.time+=2100;await s.drain();
  assert.deepEqual(s.bodies.map(b=>JSON.parse(b).timeMs),[14000,18000]);
  assert.equal(new Set(s.bodies.map(b=>JSON.parse(b).attemptId)).size,2);
});

test('a faster PB inherits the existing lost-reply deadline, not a second minute',async()=>{
  const s=harness();
  await s.drive(20000);
  s.mode='drop';await s.drain();
  const sentAt=s.time;
  s.mode='ack';await s.drive(15000);await s.drain();
  assert.equal(s.bodies.length,1);
  s.time=sentAt+60001;await s.drain();
  s.time+=2100;await s.drain();
  assert.equal(s.calls.filter(t=>t==='check').length,1);
  assert.deepEqual(s.bodies.map(b=>JSON.parse(b).timeMs),[20000,15000]);
});

function restorePreview(s){
  const label={after:button=>{s.action=button;}};
  const board={isConnected:true,querySelector:q=>q==='h3'?label:null};
  s.ctx.document.createElement=()=>({isConnected:true,remove(){this.isConnected=false;}});
  const visit=s.visit;
  s.comp.restore({board,accountId:s.account,period:s.period()},()=>visit===s.visit);
  return label;
}
for(const stale of [false,true])test('setup required after finish: '+(stale?'ignore a retired visit':'offer on return, submit once after consent'),async()=>{
  const s=harness(),{bridge}=s.ctx;
  s.setup=true;
  bridge.eventProfileAction=(_,error)=>error?.code==='event_profile_setup_required'?'setup':'';
  bridge.setupEventProfile=async(_,current,expected,confirm)=>{
    assert.equal(expected,owner);assert(current());assert(await confirm(owner));assert(current());s.setup=false;
  };
  await s.drive();
  const first=s.rows()[0].row;
  await s.drain();
  assert.equal(s.action,undefined);
  restorePreview(s);
  for(let i=0;i<100&&!s.action;i++)await pause();
  assert.equal(s.action?.textContent,'Set up Ranked');
  assert.equal(s.bodies.length,0);
  if(stale)s.visit='3:0:0';
  await s.action.onclick();await s.drain();
  assert.equal(s.setup,stale);
  assert.equal(s.bodies.length,stale?0:1);
  if(!stale)assert.equal(JSON.parse(s.bodies[0]).attemptId,first.attemptId);
});

test('a journal storage failure surfaces on the same board, never as a receipt or a new upload',async()=>{
  const s=harness(),disk=s.ctx.localStorage,write=disk.setItem;
  disk.setItem=(key,value)=>{
    if(key.includes(':run:'))throw Error('storage denied');
    return write(key,value);
  };
  await s.drive(11000);
  await s.drain();
  const label=restorePreview(s);
  assert.match(label.textContent,/Not submitted/);
  assert.match(label.textContent,/Replay saved locally/);
  assert.equal(s.bodies.length,0);
  assert.equal(s.rows().length,0);
  assert.equal(JSON.parse(s.map.get('replays'))[0].timeMs,11000);
  disk.setItem=write;
  await s.drive(10000);await s.drain();
  assert.deepEqual(s.bodies.map(b=>JSON.parse(b).timeMs),[10000]);
});

// Observe the scheduled drain without initiating an extra delivery.
function deliveryProbe(s){
  let active;
  const locks=s.ctx.navigator.locks,request=locks.request;
  locks.request=(name,options,callback)=>{
    const promise=request(name,options,callback);
    if(name.endsWith('-delivery'))active=promise;
    return promise;
  };
  s.settle=async()=>{await active;await pause();};
  s.wake=async()=>{
    const alarm=s.timer;
    assert.ok(alarm);
    s.time=Math.max(s.time,alarm.due);s.timer=null;
    alarm.f();
    await s.settle();
  };
  s.back=()=>{
    s.ctx.sessions.leave();s.ctx.eventIntent=null;
    return restorePreview(s);
  };
  return s;
}
function needsSetup(){
  const s=deliveryProbe(harness()),{bridge}=s.ctx;
  s.setup=true;
  bridge.eventProfileAction=(_,error)=>error?.code==='event_profile_setup_required'?'setup':'';
  bridge.setupEventProfile=async(_,current,expected,confirm)=>{
    assert.equal(expected,owner);assert(current());assert(await confirm(owner));assert(current());
    s.setup=false;
  };
  return s;
}

test('two setup denials before Back retain the fastest PB consent action',async()=>{
  const s=needsSetup();
  s.time=s.period().endsAt-40000;
  await s.drive(18000);await s.drive(14000);
  s.online=true;
  await s.wake();await s.wake();
  assert.deepEqual(s.calls,['entry','entry']);
  s.back();await s.settle();
  assert.ok(s.setup);assert.equal(s.bodies.length,0);
  assert.equal(s.action?.textContent,'Set up Ranked');
  await s.action.onclick();await s.wake();
  assert.deepEqual(s.bodies.map(body=>JSON.parse(body).timeMs),[14000]);
});

for(const mode of ['setup','failure','leave','generation','account','period']){
  test('Back while the journal is signing: '+mode,async()=>{
    const s=needsSetup(),db=s.ctx.indexedDB;
    const opened=Promise.withResolvers(),pending=Promise.withResolvers();
    const open=db.open;
    db.open=()=>{
      const request=open(),proxy={result:request.result};
      request.onsuccess=()=>{
        opened.resolve();
        pending.promise.then(()=>mode==='setup'?proxy.onsuccess():proxy.onerror());
      };
      return proxy;
    };
    const finishing=s.drive(12000);
    await opened.promise;
    assert.equal(s.rows().length,1);assert.ok(!s.rows()[0].mac);
    if(mode==='period')s.kind='weekly';
    const label=s.back();
    assert.equal(s.calls.length,0);
    if(mode==='leave')s.visit='2:1:0';
    if(mode==='generation')s.epoch=2;
    if(mode==='account')s.account=other;
    pending.resolve();await finishing;await s.settle();
    s.online=true;
    if(s.timer)await s.wake();
    assert.ok(s.setup);assert.equal(s.bodies.length,0);
    assert.equal(JSON.parse(s.map.get('replays'))[0].timeMs,12000);
    if(mode==='failure')assert.match(label.textContent||'',/Not submitted/);
    else assert.doesNotMatch(label.textContent||'',/Not submitted/);
    assert.equal(s.action?.textContent,mode==='setup'?'Set up Ranked':undefined);
  });
}

for(const mode of ['ok','untrusted404','ack']){
  test('a slower run cannot consume the final lease after an exact missing receipt: '+mode,async()=>{
    const s=deliveryProbe(harness()),end=s.period().endsAt;
    s.time=end-97000;
    await s.drive(18000);await s.drive(14000);
    const [slow,best]=s.rows();
    const call=s.ctx.bridge.eventRequest;
    s.ctx.bridge.eventRequest=async(path,init)=>{
      if(init.method==='POST'&&!s.bodies.length){
        s.mode='drop';
        try{return await call(path,init);}
        finally{s.time+=9000;s.mode=mode;}
      }
      return call(path,init);
    };
    s.online=true;
    for(let n=0;n<8&&s.timer&&s.timer.due<end;n++)await s.wake();
    const attempts=s.bodies.map(body=>JSON.parse(body).attemptId);
    assert.equal(attempts[0],best.row.attemptId);
    assert.equal(s.calls.filter(c=>c==='check').length,1);
    if(mode==='ok'){
      assert.equal(s.bodies[1],s.bodies[0]);
      assert.equal(attempts.filter(id=>id===best.row.attemptId).length,2);
    }else{
      assert.deepEqual(attempts,[best.row.attemptId,slow.row.attemptId]);
      if(mode==='untrusted404')assert.equal(s.comp.delivery().list().find(r=>r.attemptId===best.row.attemptId).state,'pending_receipt');
    }
  });
}

test('a confirmed missing attempt with time remaining retains the ordinary retry interval',async()=>{
  const s=deliveryProbe(harness());
  await s.drive(14000);
  s.mode='drop';s.online=true;
  await s.wake();
  assert.equal(s.bodies.length,1);
  s.mode='ok';
  await s.wake();
  assert.equal(s.calls.at(-1),'check');
  assert.equal(s.bodies.length,1);
  assert.ok(s.timer.due>=s.time+60000);
  await s.wake();
  assert.equal(s.bodies.length,2);assert.equal(s.bodies[0],s.bodies[1]);
});

test('an unsaved slower retry is not hidden by a prior PB on Back',async()=>{
  const s=deliveryProbe(harness()),disk=s.ctx.localStorage,write=disk.setItem;
  await s.drive(9500);s.online=true;await s.wake();
  assert.equal(s.bodies.length,1);
  const first=JSON.parse(s.bodies[0]);
  disk.setItem=(key,value)=>{
    if(key.includes(':run:'))throw Error('storage denied');
    return write(key,value);
  };
  await s.drive(10000);
  const label=s.back();await s.settle();
  assert.match(label.textContent,/Last run: Not submitted/);
  assert.equal(s.bodies.length,1);
  assert.equal(JSON.parse(s.map.get('replays'))[0].attemptId,first.attemptId);
  assert.equal(JSON.parse(s.map.get('best'))[s.period().id+'_'+account].timeMs,9500);
});

test('close-of-period recovery cannot carry a receipt check across a replaced session',async()=>{
  const s=deliveryProbe(harness());
  s.time=s.period().endsAt-79000;
  await s.drive(14000);
  s.mode='drop';s.online=true;
  await s.wake();
  assert.equal(s.bodies.length,1);
  const first=s.bodies[0],who=s.user;
  let changed=false;
  s.ctx.bridge.prepareEventUser=async()=>{
    changed=true;s.user={...who};
  };
  s.mode='ok';await s.wake();
  assert.equal(changed,true);
  assert.deepEqual(s.calls,['entry','post','check']);
  assert.deepEqual(s.bodies,[first]);
  assert.equal(s.rows()[0].row.attemptId,JSON.parse(first).attemptId);
});

function deniedEntry(s,error,gate){
  const send=s.ctx.bridge.eventRequest;
  s.ctx.bridge.eventRequest=async(path,init)=>{
    if(!path.includes('/entry?')||!s.reject)return send(path,init);
    s.calls.push('refused');
    if(gate)await gate.promise;
    return Response.json({error},{status:409});
  };
  s.reject=true;
}

for(const [error,message] of [
  ['one_account_per_period','Use the profile that entered this event.'],
  ['event_track_mismatch','Course changed. Reopen Events.']
])for(const after of [false,true])test(error+' returned '+(after?'after':'before')+' Back only affects the matching board',async()=>{
  const s=harness(),gate=Promise.withResolvers();
  deniedEntry(s,error,gate);
  await s.drive(30302);
  const [{row}]=s.rows(),best=s.map.get('best'),saved=s.map.get('replays');
  const pending=s.drain();
  for(let i=0;i<100&&!s.calls.length;i++)await pause();
  assert.deepEqual(s.calls,['refused']);
  let label;
  if(after)label=restorePreview(s);
  gate.resolve();await pending;
  if(!after)label=restorePreview(s);
  assert.equal(label.textContent,'daily | '+message);
  assert.equal(s.bodies.length,0);
  assert.equal(s.rows()[0].row.attemptId,row.attemptId);
  assert.equal(s.map.get('best'),best);assert.equal(s.map.get('replays'),saved);
  assert.equal(s.comp.delivery().list().length,0);
  for(let i=0;i<10;i++)await pause();
  s.reject=false;
  const replacement=restorePreview(s);
  for(let i=0;i<120&&!s.bodies.length;i++)await pause();
  assert.equal(s.bodies.length,1);
  assert.equal(JSON.parse(s.bodies[0]).attemptId,row.attemptId);
  for(let i=0;i<120&&replacement.textContent!=='daily | Event leaderboard';i++)await pause();
  assert.equal(replacement.textContent,'daily | Event leaderboard');
  assert.equal(s.map.get('best'),best);assert.equal(s.map.get('replays'),saved);
});

for(const change of ['visit','snapshot','account','another event'])test('a late entry refusal cannot follow '+change,async()=>{
  const s=harness(),gate=Promise.withResolvers();
  deniedEntry(s,'event_track_mismatch',gate);
  await s.drive();const pending=s.drain();
  for(let i=0;i<100&&!s.calls.length;i++)await pause();
  assert.deepEqual(s.calls,['refused']);
  if(change==='another event')s.kind='weekly';
  const label=restorePreview(s);
  if(change==='visit')s.visit='2:0:0';
  if(change==='snapshot')s.epoch=2;
  if(change==='account')s.account=other;
  gate.resolve();await pending;
  assert.doesNotMatch(label.textContent||'',/Course changed/);
  assert.equal(s.bodies.length,0);
});

for(const previous of [false,true])test('finishing exactly at cutoff stays unsent and the matching board explains why: prior PB '+previous,async()=>{
  const s=harness();
  if(previous){await s.drive(1000);await s.drain();s.online=false;}
  const before=s.map.get('best'),recording=s.map.get('replays'),posts=s.bodies.length;
  s.time=s.period().endsAt-1200;
  await s.drive(1200);
  assert.equal(s.ctx.latestFinish.localOnly,true);assert.equal(s.ctx.latestFinish.timeMs,1200);
  assert.equal(s.rows().length,0);assert.equal(s.map.get('best'),before);assert.equal(s.map.get('replays'),recording);
  const label=restorePreview(s);
  for(let i=0;i<10;i++)await pause();
  assert.match(label.textContent||'',/Event closed\. Not submitted\./);
  assert.doesNotMatch(label.textContent,/waiting|verification|submitted replay/i);
  assert.equal(s.bodies.length,posts);
  const copy=[...s.map.entries()].find(([k])=>k.includes('-unsent-'));
  assert.equal(JSON.parse(copy[1]).replay,'Zm9v');
});

test('a cutoff notice cannot move to another account visit, period or course',async()=>{
  for(const change of ['visit','period','course']){
    const s=harness();s.time=s.period().endsAt-1000;await s.drive();
    if(change==='visit')s.visit='2:0:0';
    if(change==='period')s.kind='weekly';
    if(change==='course'){const p=s.period();s.period=()=>({...p,trackId:other});}
    const label=restorePreview(s);
    assert.doesNotMatch(label.textContent||'',/Event closed|Not submitted/);
    assert.deepEqual(s.calls,[]);
  }
});

function drawTimedBoard(s){
  const draw=runInNewContext([
    part('  function syncNativeBoard(session){','  function syncFinishPlace(){'),
    part('  function receiptText(','  function rows(entries,'),
    part('export function eventPublishedPbCoversReceipt(','export function eventPagination(').split('\nexport ')[0].replace('export ',''),
    part('export function eventPagination(','export function renderEventPagination(').replace('export ',''),
    '()=>syncNativeBoard(sessions.current()||eventIntent||archiveIntent)'
  ].join('\n'),s.ctx);
  const nodes=new Map(),children=[];
  function element(){
    return {isConnected:true,style:{getPropertyValue(){},getPropertyPriority(){},setProperty(){}},
      classList:{add(){},remove(){},contains:()=>false},setAttribute(){},getAttribute(){},
      append(){},cloneNode:element,replaceChildren(){children.length=0;},
      querySelector:q=>q==='.sq-event-inline-status'?children.find(e=>e.className==='sq-event-inline-status'):nodes.get(q),
      querySelectorAll:()=>[],addEventListener(){}};
  }
  const root=element(),board=element(),head=element(),box=element();
  box.append=x=>children.push(x);
  for(const q of ['button.back','.back','h2','.total-players','.button-wrapper','.only-verified',
    '.icon-button.first','.sq-event-refresh','.sq-event-find-me'])nodes.set(q,element());
  nodes.set('h3',head);nodes.set(':scope > .leaderboard-ui:not(.sq-event-board)',board);nodes.set('.container',box);
  Object.assign(s.ctx.document,{getElementById:()=>null,querySelector:q=>q==='.track-info-ui'?root:null,
    createElement:element,createDocumentFragment:()=>({...element(),querySelector:()=>null})});
  Object.assign(s.ctx,{nativeView:null,knownPeriods:new Map([[s.period().id,s.period()]]),catalog:{periods:[]},
    retiredPreviews:new WeakSet(),cache:new Map(),selectedGhosts:new Map(),pendingGhosts:new Map(),snapshotAttempts:new Map(),
    statusText:'',eventDisplayRows:()=>({rows:[]}),displayedRecordPlacement:()=>null,readEventPlacementSettings:()=>({}),
    eventSidebarPlacementPresentation:()=>null,eventPreviewPlacementPresentation:()=>null,
    localBest:p=>s.ctx.bestRecords[p.id+'_'+s.account],periodName:()=>s.period().id,
    clearCarLoads(){},renderEventPersonalBest(){},renderEventPagination(){},getOwnReplay:()=>null});
  draw();
  return {draw,head,text:()=>board.querySelector('.sq-event-inline-status')?.textContent||''};
}

for(const late of [false,true]){
  test('older refusal does not hide the last unsaved Retry: late='+late,async()=>{
    const s=deliveryProbe(harness()),gate=Promise.withResolvers();
    deniedEntry(s,'event_track_mismatch',gate);
    await s.drive(1000);const best=s.map.get('best'),record=s.map.get('replays');
    const flight=s.drain();
    for(let i=0;i<100&&!s.calls.length;i++)await pause();
    assert.equal(s.calls[0],'refused');
    if(!late){gate.resolve();await flight;}
    s.online=false;
    const disk=s.ctx.localStorage,set=disk.setItem;
    disk.setItem=(key,data)=>{if(key.includes(':run:'))throw Error('no space');set(key,data);};
    await s.drive(1200);await pause();
    const label=s.back();
    if(late){gate.resolve();await flight;}
    await s.settle();
    assert.match(label.textContent,/Last run: Not submitted.*storage/);
    assert.equal(s.map.get('best'),best);assert.equal(s.map.get('replays'),record);
    assert.equal(s.bodies.length,0);
  });
  test('a hard entry error survives the real board renderer: late='+late,async()=>{
    const s=deliveryProbe(harness()),gate=Promise.withResolvers();
    deniedEntry(s,'event_track_mismatch',gate);
    await s.drive(1000);const flight=s.drain();
    for(let i=0;i<100&&!s.calls.length;i++)await pause();
    assert.equal(s.calls[0],'refused');
    if(!late){gate.resolve();await flight;}
    s.online=false;
    const board=drawTimedBoard(s);
    if(late){gate.resolve();await flight;}
    await s.settle();
    assert.match(board.text(),/Course changed/);
    board.draw();assert.match(board.text(),/Course changed/);
    s.ctx.bridge.identityRevision=()=>2;board.draw();
    assert.match(board.text(),/Course changed/);
    assert.doesNotMatch(board.head.textContent,/Course changed/);
    s.visit='2:0:0';board.draw();assert.doesNotMatch(board.text(),/Course changed/);
    assert.equal(s.bodies.length,0);
  });
}

for(const prior of [false,true])test('closed event intent can explain cutoff but cannot restart or submit: prior='+prior,async()=>{
  const s=deliveryProbe(harness());
  if(prior){await s.drive(1000);await s.drain();s.online=false;}
  const count=s.bodies.length;
  s.time=s.period().endsAt-1200;await s.drive(1200);
  assert.equal(s.ctx.sessions.current(),null);assert.equal(s.comp.live(),false);
  const board=drawTimedBoard(s);await s.settle();
  assert.match(board.text(),/Event closed\. Not submitted/);
  s.ctx.bridge.identityRevision=()=>2;board.draw();assert.match(board.text(),/Event closed\. Not submitted/);
  assert.equal(s.bodies.length,count);assert.equal(s.comp.live(),false);
  s.epoch=2;board.draw();assert.doesNotMatch(board.text(),/Not submitted/);
});

for(const kind of ['daily','weekly','kodub'])for(const saved of [true,false]){
  test(kind+' offline PB keeps its own refusal across a second refusal: saved view '+saved,async()=>{
    const s=deliveryProbe(harness());s.kind=kind;
    await s.drive(18000);await s.drive(14000);
    const best=s.map.get('best'),record=s.map.get('replays');
    deniedEntry(s,'one_account_per_period');s.online=true;
    await s.wake();
    deniedEntry(s,'event_track_mismatch');
    await s.wake();
    assert.deepEqual(s.calls,['refused','refused']);assert.equal(s.bodies.length,0);
    s.online=false;
    const view=saved?restorePreview(s):drawTimedBoard(s);
    const feedback=()=>saved?view.textContent:view.text();
    await s.settle();
    assert.match(feedback(),/Use the profile that entered this event/);
    if(!saved){
      view.draw();s.ctx.bridge.identityRevision=()=>3;view.draw();
      assert.match(feedback(),/Use the profile that entered this event/);
    }
    assert.equal(s.map.get('best'),best);assert.equal(s.map.get('replays'),record);
    assert.equal(s.comp.delivery().list().length,0);
    assert.equal(s.rows().length,2);
    s.visit='2:0:0';
    const changed=restorePreview(s);await s.settle();
    assert.doesNotMatch(changed.textContent||'',/Use the profile|Course changed/);
    assert.equal(s.bodies.length,0);
  });
}

test('a newly refused improvement does not inherit an earlier run\'s error',async()=>{
  const s=deliveryProbe(harness());
  await s.drive(18000);deniedEntry(s,'event_track_mismatch');
  await s.drain();
  s.online=false;await s.drive(14000);deniedEntry(s,'one_account_per_period');
  await s.drain();s.online=false;
  assert.deepEqual(s.calls,['refused','refused']);
  const label=restorePreview(s);await s.settle();
  assert.match(label.textContent,/Use the profile that entered this event/);
  assert.doesNotMatch(label.textContent,/Course changed/);
  assert.equal(s.bodies.length,0);
});
