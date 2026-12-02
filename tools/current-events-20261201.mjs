import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createWorkerCaptureFetch} from './worker-capture-fetch.mjs';
import {checkWorkerCaptureAccess} from './check-worker-capture-access.mjs';
import {publicCatalogBackup,EVENT_CATALOG_ENDPOINT} from './capture-event-catalog.mjs';
import {publicEventBackup} from './public-snapshot-backup.mjs';
const out=process.argv[2];
assert.ok(out);
const stop=Date.parse('2026-12-02T00:02:26Z');
const available=Math.max(0,45000-29000-3000), maximum=14;
assert.ok(maximum<=available);
await fs.mkdir(out,{recursive:true});
let reserved=0,attempted=0;
const hash=x=>createHash('sha256').update(x).digest('hex');
const store=(name,value)=>fs.writeFile(path.join(out,name),JSON.stringify(value)+'\n',{flag:'wx',flush:true});
const worker=new URL(EVENT_CATALOG_ENDPOINT).origin;
const allowed=new Map([[worker+'/v1/capture-auth',0],[EVENT_CATALOG_ENDPOINT,2]]);
const fetch=createWorkerCaptureFetch({fetchImpl:async(url,options)=>{
  assert.ok(Date.now()<stop,'Operator capture window closed before request');
  const cost=allowed.get(url);
  assert.ok(cost!==undefined&&reserved+cost<=maximum&&attempted<5&&options.method==='GET','Outside scoped event read fence');
  reserved+=cost;attempted++;
  return globalThis.fetch(url,{...options,signal:AbortSignal.any([options.signal,AbortSignal.timeout(Math.min(12000,stop-Date.now()))])});
}});
const get=async url=>{
  const res=await fetch(url,{headers:{Origin:'https://staticquasar931.github.io'}});assert.equal(res.status,200,'Scoped event request did not return a board');
  const text=await res.text();assert.ok(Buffer.byteLength(text)<=2*1024*1024,'Scoped event response too large');
  return JSON.parse(text);
};
try{
 await checkWorkerCaptureAccess({fetchImpl:fetch,requiredReadGuard:'combined-v1'});
 const catalog=publicCatalogBackup(await get(EVENT_CATALOG_ENDPOINT)),now=Date.now();
 const targets=catalog.periods.filter(p=>['daily','weekly','kodub'].includes(p.kind)&&p.startsAt<=now&&now<p.endsAt&&p.archived!==true);
 assert.ok(targets.length<=3&&new Set(targets.map(p=>p.kind)).size===targets.length,'Unexpected simultaneous assignments');
 await store('current-assignments.json',targets.map(({id,kind,trackId,startsAt,endsAt})=>({id,kind,trackId,startsAt,endsAt})));
 const captured=[];
 for(const p of targets){
   const url=worker+'/v1/events/'+encodeURIComponent(p.id)+'/snapshot';
   allowed.set(url,4);
   const raw=await get(url);
   assert.equal(raw.period.id,p.id);assert.equal(raw.period.trackId,p.trackId);
   const board=publicEventBackup(raw,p.id);
   assert.ok(board&&!board.archived&&board.state==='open');
   await store(p.id+'.json',board);
   captured.push({id:p.id,kind:p.kind,trackId:p.trackId,scored:board.entries.length,pending:board.pendingPlaybacks?.length??0,
     complete:board.complete===true&&board.entries.length===board.totalEntries,sha256:hash(JSON.stringify(board)+'\n')});
 }
 await store('capture-receipt.json',{publication:false,attempted,reserved,documentWrites:0,targets:targets.length,captured,
   scope:'current finite event board roots only; no replay or historical capture; no claim of final ERP'});
} catch(e){
 await store('blocked.json',{attempted,reserved,documentWrites:0,publication:false,reason:String(e.message)});
 throw e;
}
