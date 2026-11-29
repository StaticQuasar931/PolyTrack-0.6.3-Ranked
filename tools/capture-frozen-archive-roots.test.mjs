import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {captureFrozenArchiveRoots} from './capture-frozen-archive-roots.mjs';

const readTime='2026-11-28T09:41:16.77956Z', now=Date.parse(readTime);
const id='d_20261126', kind='daily', trackId='a'.repeat(64);
const period={id,kind,trackId,startsAt:now-172800000,endsAt:now-86400000,graceMs:60000};
const catalog={periods:[],archives:[period]};
const pin=createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
const book={periodId:id,period,archived:true,archivedAt:now-83000000,racerCount:0,complete:true,sourceComplete:true,entries:[]};
const enc = v => typeof v==='string'?{stringValue:v}:typeof v==='number'?{integerValue:String(v)}:
  typeof v==='boolean'?{booleanValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(enc)}}:
  {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,enc(x)]))}};
const input={catalog,expectedCatalogHash:pin,ids:[id],readTime,approve:async()=>true};
test('one exact archived history binding is projected without querying or writing',async()=>{
  const result=await captureFrozenArchiveRoots({...input,db:{async call(method,payload){
    assert.equal(method,':batchGet'); assert.equal(payload.readTime,readTime);
    assert.equal(payload.documents.length,1); assert.ok(payload.documents[0].endsWith('/'+id));
    return [{found:{name:payload.documents[0],fields:enc(book).mapValue.fields},readTime}];
  }}});
  assert.equal(result.requests,1);
  assert.equal(result.reservedReads,1);
  assert.equal(result.documentWrites,0);
  assert.equal(result.authority,false);
  assert.equal(result.roots.get(id).archived,true);
  assert.equal(result.roots.get(id).period.trackId,trackId);
});
test('unavailable and missing are explicit; partial, changed or live sources are not admitted',async()=>{
  const refuse={call:()=>assert.fail('Firestore must not be called')};
  await assert.rejects(captureFrozenArchiveRoots({...input,expectedCatalogHash:'z'.repeat(64),db:refuse}),/bound archive/);
  await assert.rejects(captureFrozenArchiveRoots({...input,approve:async()=>false,db:refuse}),/quota/);
  const run=async produce=>captureFrozenArchiveRoots({...input,db:{call:async(_,q)=>[produce(q.documents[0])]}});
  const missing=await run(missing=>({missing,readTime}));
  assert.deepEqual(missing.missing,[id]);
  const pending=await run(name=>({found:{name,fields:enc({...book,publicationPending:true}).mapValue.fields},readTime}));
  assert.deepEqual(pending.unavailable,[id]);
  await assert.rejects(run(name=>({found:{name,fields:enc({...book,period:{...period,trackId:'b'.repeat(64)}}).mapValue.fields},readTime})),/period changed/);
  await assert.rejects(run(name=>({found:{name,fields:enc(book).mapValue.fields},readTime:'2026-11-28T09:41:16.779561Z'})),/read-point mismatch/);
});
