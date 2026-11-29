import test from 'node:test';
import assert from 'node:assert/strict';
import {frozenPageLimit,planFrozenCapture,quotedQueryReservation} from './frozen-capture-budget.mjs';

const ids = count => Array.from({length:count},(_,i)=>'finite-'+i);
const inputs = {canonicalRows:35424,profileRows:2170,finiteEventIds:ids(60),
  catalogBinding:'b'.repeat(64),preflightReads:100,dailyReads:2000};
test('60 finite roots fit the original cap; one additional required root cannot be trimmed',()=>{
  const result = planFrozenCapture(inputs);
  assert.deepEqual({planned:result.planned,available:result.available,canonical:result.canonical,
    profiles:result.profiles,worker:result.worker,fits:result.fits},
    {planned:39998,available:40000,canonical:35425,profiles:2193,worker:2128,fits:true});
  assert.equal(41207-result.planned,1209);
  const denied=planFrozenCapture({...inputs,finiteEventIds:ids(61)});
  assert.equal(denied.planned,40002);
  assert.equal(denied.fits,false);
  assert.equal(planFrozenCapture({...inputs,dailyReads:2100}).fits,false);
  assert.throws(()=>planFrozenCapture({...inputs,finiteEventIds:['same','same']}),/catalog/);
});
test('short terminal queries retain an extra slot and require a query on exact multiples',()=>{
  const page=(expectedRows,consumed)=>frozenPageLimit({expectedRows,consumed,remaining:200});
  assert.deepEqual([page(35424,35400),page(2170,2100),page(100,100),page(0,0)],[25,71,1,1]);
  assert.equal(page(100,0),100);
  assert.throws(()=>page(1,2),/invalid/);
});
test('only the exact single-range canonical shape removes the index reservation',()=>{
  const canonical={from:[{collectionId:'0.6.2_race_results'}],limit:100,
    select:{fields:[{fieldPath:'__name__'}]},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}]};
  const cursor = 'projects/polytrack-052/databases/(default)/documents/0.6.2_race_results/'+ 'a'.repeat(64)+'_'+'b'.repeat(64);
  assert.equal(quotedQueryReservation(canonical),100);
  assert.equal(quotedQueryReservation({...canonical,startAt:{values:[{referenceValue:cursor}],before:false}}),100);
  assert.equal(quotedQueryReservation({...canonical,startAt:{values:[{referenceValue:cursor}],before:true}}),101);
  assert.equal(quotedQueryReservation({...canonical,where:{fieldFilter:{field:{fieldPath:'age'},op:'GREATER_THAN',value:{integerValue:'1'}}}}),101);
  assert.equal(quotedQueryReservation({...canonical,from:[{collectionId:'0.6.2_profiles_public'}]}),101);
  assert.throws(()=>quotedQueryReservation({...canonical,offset:1}),/unsupported/);
});

test('closed archives reserve the private route and any later private requests',()=>{
  const finiteEventIds=ids(54), archiveRootIds=finiteEventIds.slice(0,51);
  const live={...inputs,canonicalRows:35427,profileRows:2171,dailyReads:2100,finiteEventIds};
  const optimistic=planFrozenCapture(live);
  assert.equal(optimistic.planned,39978);
  assert.equal(optimistic.available,39900);
  const roots=planFrozenCapture({...live,archiveRootIds,archiveRequestBound:51});
  assert.equal(roots.planned,40080);
  assert.equal(roots.fits,false);
  assert.equal(planFrozenCapture({...live,archiveRootIds,archiveRequestBound:52}).planned,40086);
  assert.throws(()=>planFrozenCapture({...live,archiveRootIds,archiveRequestBound:50}),/archive source bound/);
});
