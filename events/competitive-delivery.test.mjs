import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {createEventSubmissionRetry} from './client.mjs';

// Exercise the shipped implementation, not a copy or an additional runtime module.
const source=readFileSync(new URL('./client.mjs',import.meta.url),'utf8');
const start=source.indexOf('const timedDelivery573=(()=>{');
const end=source.indexOf('const timedEligibility573=(()=>{',start);
assert.ok(start>=0&&end>start);
const createEventOutbox=runInThisContext('(()=>{'+source.slice(start,end)+'return timedDelivery573;})()');

class MemoryStorage extends Map {
  get length(){return this.size;}
  key(index){return [...this.keys()][index]??null;}
  getItem(name){return this.get(name)??null;}
  setItem(name,value){if(this.full)throw Error('full');this.set(name,value);}
  removeItem(name){this.delete(name);}
}
function fixture() {
  const storage=new MemoryStorage(), prefix='fixture', api=createEventOutbox.localStorage({storage,prefix});
  const accountId='a'.repeat(64), trackId='b'.repeat(64), uid='synthetic';
  const f={storage,api,at:1000,requests:[],pin:()=>false,active:0};
  let tail=Promise.resolve(), serial=0;
  const locks={request(name,options,callback){
    assert.equal(name,api.lockName);assert.equal(options.mode,'exclusive');
    const result=tail.then(async()=>{
      assert.equal(f.active++,0);
      try{return await callback();}finally{f.active--;}
    });
    tail=result.catch(()=>{});return result;
  }};
  const clock=()=>f.at;
  const user={uid,getIdToken:async()=> 'offline'};
  const admission={uid,accountId,visit:'A',confirmed:true,periodId:'d_20261207',trackId,startsAt:1,endsAt:86400001};
  f.view={uid,user,accountId,visit:'A',admission};
  const reply=(path,init)=>{
    if(init.method==='GET')return Response.json({runId:path.split('/').at(-1),status:'waiting',
      eventImproved:false,canonicalImproved:false,canonicalDeferred:false});
    const {attemptId}=JSON.parse(init.body);
    const runId=createHash('sha256').update(JSON.stringify([admission.periodId,uid,attemptId])).digest('hex');
    return Response.json({runId,status:'waiting',duplicate:false},{status:202});
  };
  f.reply=reply;
  f.tab=(options={})=>createEventOutbox({...api,clock,locks,read:()=>f.view,isPinned:row=>f.pin(row),
    retry:createEventSubmissionRetry({now:clock,random:()=>0,
      load:()=>JSON.parse(storage.getItem('fixture:retry')),
      save:value=>{assert.equal(f.active,1);storage.setItem('fixture:retry',JSON.stringify(value));return true;}}),
    call(path,init){assert.equal(f.active,1);f.requests.push({path,...init});return f.reply(path,init);},
    ...options});
  f.finish=box=>{
    const context={raceId:'r'+(++serial),trackId,accountId};
    return box.bind(context)({...context,replay:'QUJD',frames:500,timeMs:500,carStyle:''});
  };
  return f;
}

test('two tabs: sync capture during POST, serialized GETs coalesce via persisted deadline',async()=>{
  const f=fixture(), a=f.tab(), b=f.tab();
  const entered=Promise.withResolvers(), release=Promise.withResolvers(), reply=f.reply;
  f.reply=async(...args)=>{entered.resolve();await release.promise;return reply(...args);};
  const id=f.finish(a).attemptId, sending=a.deliver(id);
  await entered.promise;
  const other=f.finish(b);
  assert.equal(other.state,'queued');
  const lookup=b.check(id), duplicate=a.retry(id);
  assert.equal(duplicate,sending);assert.equal(f.requests.length,1);
  release.resolve();
  assert.equal((await sending).state,'waiting');
  assert.equal((await lookup).state,'waiting');
  assert.equal((await a.check(id)).state,'blocked');
  assert.equal(f.api.load(other.attemptId).state,'queued');
  assert.deepEqual(f.requests.map(r=>r.method),['POST','GET']);
});

test('same-visit retry: real ledger cooldown, exact bytes, no restart after reload or A-B-C-A',async()=>{
  const f=fixture(), box=f.tab(), id=f.finish(box).attemptId, reply=f.reply;
  f.reply=()=>Response.json({error:'event_ingress_limit'},{status:429});
  assert.equal((await box.deliver(id)).state,'queued');
  assert.equal((await box.retry(id)).reason,'cooldown');
  f.at+=3600000;
  assert.equal((await f.tab().retry(id)).reason,'no_live_capture');
  const original=f.view;
  f.view={...original,visit:'A2',admission:{...original.admission,visit:'A2'}};
  assert.equal((await box.retry(id)).state,'stale');
  assert.equal(f.requests.length,1);
  // An independent live attempt keeps its original visit throughout the cooldown.
  const second=f.finish(box).attemptId;
  assert.equal((await box.deliver(second)).state,'queued');
  f.at+=3600000;f.reply=reply;
  const send=box.retry(second);
  assert.equal(box.deliver(second),send);
  assert.equal((await send).state,'waiting');
  assert.equal(f.requests[1].body,f.requests[2].body);
  assert.equal((await box.retry(second)).state,'blocked');
  assert.equal(f.requests.length,3);
});

test('concurrent status and delivery revalidate account after lock acquisition',async()=>{
  const f=fixture(), a=f.tab(), b=f.tab(), id=f.finish(a).attemptId;
  const gate=Promise.withResolvers(), entered=Promise.withResolvers(), reply=f.reply;
  f.reply=async(...args)=>{entered.resolve();await gate.promise;return reply(...args);};
  const flight=a.deliver(id);
  await entered.promise;
  const other=f.finish(b).attemptId, queued=b.deliver(other), status=b.check(id);
  f.view={...f.view,visit:'A2'};
  gate.resolve();
  for(const attempt of [flight,queued,status])assert.equal((await attempt).state,'stale');
  assert.equal(f.requests.length,1);
  assert.equal(f.api.load(id).state,'pending_receipt');
  assert.equal(f.api.load(other).state,'queued');
});

test('no lock provider: synchronous capture survives and transport stays off',async()=>{
  const f=fixture(), box=f.tab({locks:null}), id=f.finish(box).attemptId;
  assert.equal((await box.deliver(id)).reason,'lock_unavailable');
  assert.equal(f.requests.length,0);
  assert.equal(f.api.load(id).state,'queued');
});

function full(){
  const f=fixture(), box=f.tab();
  const first=f.finish(box).attemptId, template=f.api.load(first);
  // Seed synthetic rows for capacity only; no terminal records are submitted.
  const ids=[first];
  for(let i=1;i<64;i++){
    const attemptId=crypto.randomUUID();
    const row={...template,attemptId,raceId:'seed'+i,finishedAt:f.at++};
    const state=['queued','waiting','pending_receipt','verified','rejected','no_improvement','expired'][i];
    if(state)Object.assign(row,{state,runId:'a'.repeat(64),seal:'b'.repeat(64)});
    if(i===4)row.accountId='c'.repeat(64);
    f.storage.setItem('fixture:573:attempt:'+attemptId,JSON.stringify({format:f.api.load().format,row}));
    ids.push(attemptId);
  }
  return {f,box,ids};
}

test('65th capture retires only oldest resolved unpinned own attempt; other keys untouched',()=>{
  const {f,box,ids}=full();
  f.storage.setItem('fixture','legacy');f.storage.setItem('fixture:573:attempt:settings','unrelated');
  f.pin=row=>row.attemptId===ids[3];
  const before=new Map(f.storage);
  assert.equal(f.finish(box).state,'queued');
  assert.equal(f.api.load().rows.length,64);
  assert.equal(f.api.load(ids[5]),null);
  for(const [name,value] of before)if(!name.endsWith(ids[5]))assert.equal(f.storage.getItem(name),value);
});

test('full journal with no safe pin answer, or full disk: no lost or replaced originals',()=>{
  const {f,box}=full(), before=[...f.storage];
  for(const answer of [true,undefined,Promise.resolve(false)]){
    f.pin=()=>answer;
    assert.equal(f.finish(box).state,'storage_error');
    assert.deepEqual([...f.storage],before);
  }
  f.pin=()=>false;f.storage.full=true;
  assert.equal(f.finish(box).state,'storage_error');
  assert.deepEqual([...f.storage],before);
});

test('a pin appearing during save protects the old PB; next safe append reduces overflow',()=>{
  const {f,box,ids}=full();
  let seen=0;
  f.pin=()=>++seen>1;
  assert.equal(f.finish(box).state,'queued');
  assert(f.api.load(ids[3]));
  assert.equal(f.api.load().rows.length,65);
  f.pin=row=>row.attemptId===ids[3];
  assert.equal(f.finish(box).state,'queued');
  assert(f.api.load(ids[3]));
  assert.equal(f.api.load().rows.length,64);
});

test('legacy document adapter supports safe compaction without changing save signature',()=>{
  const {f,ids}=full();let document=f.api.load();
  const box=f.tab({perAttempt:false,load:()=>document,save(...args){
    assert.equal(args.length,1);document=args[0];return true;
  }});
  f.pin=row=>row.attemptId===ids[3];
  assert.equal(f.finish(box).state,'queued');
  assert.equal(document.rows.length,64);
  assert(!document.rows.some(row=>row.attemptId===ids[5]));
});

test('pre-admission storage check never drops uncertain owners or resolved pinned results',()=>{
  const {f,box,ids}=full(),before=[...f.storage];
  f.pin=()=>true;
  assert.equal(box.hasRoom(),false);
  f.pin=()=>undefined;
  assert.equal(box.hasRoom(),false);
  f.pin=()=>false;
  assert.equal(box.hasRoom(),true);
  assert.deepEqual([...f.storage],before);
  for(const id of ids){
    const name='fixture:573:attempt:'+id,entry=JSON.parse(f.storage.get(name));
    Object.assign(entry.row,{state:'queued',runId:null,seal:null});f.storage.setItem(name,JSON.stringify(entry));
  }
  const queued=[...f.storage];
  assert.equal(box.hasRoom(),false);
  assert.deepEqual([...f.storage],queued);
});
test('full outbox retires only after lookup deadline, preserving exact local receipt and replay',async()=>{
  const {f,box,ids}=full(); f.pin=()=>true;
  const active='fixture:573:attempt:'+ids[0],key='fixture:573:history:'+ids[0],raw=f.storage.get(active);
  const at=f.view.admission.endsAt+86400000;
  assert.equal(await box.recoverRoom(at-1,()=>true),false);
  assert.equal(await box.recoverRoom(at,()=>false),false);
  f.storage.full=true;
  await assert.rejects(box.recoverRoom(at,()=>true));
  assert.equal(f.storage.get(active),raw);
  f.storage.full=false;f.storage.setItem(key,raw);
  assert.equal(await box.recoverRoom(at,()=>true),true);
  assert.equal(f.storage.get(key),raw);assert.equal(f.storage.get(active),undefined);
  assert.equal(box.hasRoom(),true);assert.equal(f.requests.length,0);
});
test('another owner and an existing mismatched archive remain intact',async()=>{
  const {f,box,ids}=full(); f.pin=()=>true;
  const at=f.view.admission.endsAt+86400000;
  f.storage.setItem('fixture:573:history:'+ids[0],'blocked');
  const old=[...f.storage];
  assert.equal(await box.recoverRoom(at,()=>true),false);
  f.view.accountId='f'.repeat(64);
  assert.equal(await box.recoverRoom(at,()=>true),false);
  assert.deepEqual([...f.storage],old);assert.equal(f.requests.length,0);
});
test('full active queue uses one due status GET, never a second POST',async()=>{
 const f=fixture(),box=f.tab();
 for(let i=0;i<64;i++) {
   const {attemptId}=f.finish(box);
   assert.equal((await box.deliver(attemptId)).state,'waiting');
   f.at+=10000;
 }
 assert.equal(box.hasRoom(),false);
 const before=f.requests.length;
 assert.equal(await box.recoverRoom(f.at,()=>true),false);
 assert.equal(f.requests.length,before+1);
 assert.equal(await box.recoverRoom(f.at+1,()=>true),false);
 assert.equal(f.requests.length,before+1);
});
