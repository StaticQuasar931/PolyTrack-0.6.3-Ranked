import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {openFrozenQueryJournal} from './frozen-query-journal.mjs';

const {captureFullCanonical} = await import(process.env.PT_CAPTURE_FIXTURE_ROOT ?
  pathToFileURL(path.join(process.env.PT_CAPTURE_FIXTURE_ROOT, 'tools/full-canonical-capture.mjs')) :
  './full-canonical-capture.mjs');
const readTime = '2026-11-28T09:11:54.482723Z';
const now = Date.parse(readTime) + 1000;
const geometry = n => n.toString(16).padStart(64, '0');
const track = geometry(123), otherTrack = geometry(124);
const id = n => geometry(n) + '_' + (n === 2 ? otherTrack : track);
const collectionId = '0.6.2_race_results';
const prefix = 'projects/polytrack-052/databases/(default)/documents/' + collectionId + '/';
const replay = deflateSync(Buffer.alloc(15)).toString('base64url');
const replayHash = createHash('sha256').update(replay).digest('hex');
const prior = {accountId: geometry(1), trackId: track, uploadId: 1, timeMs: 2000, frames: 1000,
  raceTimeFrames: 1000, replayHash, name: 'Existing pending', carStyle: '', verified: false, verifiedState: 0};
const held = {...prior, accountId: geometry(4), uploadId: 4, name: 'Held pending', needsReview: true};
const doc = n => ({name: prefix + id(n), fields: Object.fromEntries(Object.entries({
  ...prior, accountId: geometry(n), trackId: n === 2 ? otherTrack : track, uploadId: n, replay
}).map(([k,v]) => [k, typeof v === 'boolean' ? {booleanValue:v} : typeof v === 'string' ?
  {stringValue:v} : {integerValue:String(v)}]))});
const frame = n => ({document: doc(n), readTime});
const query = (cursor, limit = 2) => ({readTime, structuredQuery: {
  from: [{collectionId}], limit,
  ...(cursor ? {startAt:{values:[{referenceValue:prefix+id(cursor)}],before:false}} : {})
}});
const binding = {sourceCommit: 'a'.repeat(40), generation: 94, indexSha256: 'b'.repeat(64),
  ledgerSha256: 'c'.repeat(64), engineSha256:'d'.repeat(64), quoteSha256:'e'.repeat(64),
  readTime, maxReservations: 24, initialReservations: 2};
const approve = async () => ({locked: true, availableAfterPlayerReserve: 20, checkedAt: now});
const live = call => ({call});
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'frozen-capture-journal-'));
  t.after(async () => {
    assert.match(path.basename(root), /^frozen-capture-journal-/);
    await fs.rm(root,{recursive:true,force:true});
  });
  const directory = path.join(root,'pages');
  await fs.mkdir(directory);
  return {root, directory, open: opts => openFrozenQueryJournal({
    directory,binding,now:()=>now,approve, ...opts
  })};
}
test('recovers a durably saved response after interruption without charging or querying it twice', async t => {
  const f = await fixture(t);
  const first = await f.open({live:live(async () => [frame(1),frame(2)]),
    beforeCommit:async () => { throw Error('interrupt between page and journal commit'); }});
  await assert.rejects(first.db.call(':runQuery',query()),/interrupt/);
  assert.equal(first.report().pending,true);
  assert.equal(first.report().reservedReads,5);
  first.close();
  const second = await f.open({live:live(async (_, body) => {
    assert.deepEqual(body,query(2));
    return [frame(3)];
  })});
  assert.deepEqual(await second.db.call(':runQuery',query()),[frame(1),frame(2)]);
  assert.deepEqual(await second.db.call(':runQuery',query(2)),[frame(3)]);
  assert.deepEqual(second.report(),{completedPages:2,position:2,liveCalls:1,reusedPages:1,
    reservedReads:8,pending:false,documentWrites:0});
  second.close();
});
test('ambiguous transport failure remains charged; third network attempt is forbidden', async t => {
  const f = await fixture(t);
  for (const reservedReads of [5, 8]) {
    const j = await f.open({live:live(async () => { throw Error('interrupted request'); })});
    await assert.rejects(j.db.call(':runQuery',query()),/interrupted/);
    assert.equal(j.report().reservedReads,reservedReads);
    j.close();
  }
  const j = await f.open({live:live(assert.fail)});
  await assert.rejects(j.db.call(':runQuery',query()),/retry limit/);
  assert.equal(j.report().liveCalls,0);
  j.close();
});
test('rejects changed context, a rewritten query, and damaged pages before any live call', async t => {
  const f = await fixture(t), j = await f.open({live:live(async () => [frame(1),frame(2)])});
  await j.db.call(':runQuery',query());
  await assert.rejects(f.open({live:live(assert.fail)}),/writer/);
  j.close();
  await assert.rejects(f.open({binding:{...binding,ledgerSha256:'f'.repeat(64)},live:live(assert.fail)}),/context changed/);
  const k = await f.open({live:live(assert.fail)});
  await assert.rejects(k.db.call(':runQuery',query(2)),/saved query changed/); k.close();
  await fs.appendFile(path.join(f.directory,'page-0000.json'),' ');
  await assert.rejects(f.open({live:live(assert.fail)}),/page missing or changed/);
});
test('frozen point expiry, mismatched read point, stale quota, and cap all stop safely', async t => {
  for (const [options, message] of [
    [{now:()=>now+3600000}, /expired/],
    [{approve:async()=>({locked:true,checkedAt:now-60001,availableAfterPlayerReserve:25})}, /fresh locked/],
    [{approve:async()=>({locked:true,checkedAt:now,availableAfterPlayerReserve:2})}, /fresh locked/],
    [{binding:{...binding,maxReservations:4}}, /cumulative reservation/],
  ]) {
    const f = await fixture(t);
    const j = await f.open({live:live(assert.fail),...options});
    await assert.rejects(j.db.call(':runQuery',query()),message);
    assert.equal(j.report().liveCalls,0); j.close();
  }
  const f = await fixture(t);
  const j = await f.open({live:live(async()=>[{...frame(1),readTime:'2026-11-28T09:11:54.482724Z'}])});
  await assert.rejects(j.db.call(':runQuery',query()),/read point changed/);
  assert.equal(j.report().completedPages,0);
  assert.equal(j.report().reservedReads,5); j.close();
});
test('the real importer produces identical results after resume, retains a missing row and leaves pending proofs pending', async t => {
  const f = await fixture(t);
  const stage = path.join(f.root,'stage'), clean = path.join(f.root,'clean');
  for (const directory of [stage,clean]) {
    await fs.mkdir(path.join(directory,'tracks'),{recursive:true});
    await fs.writeFile(path.join(directory,'tracks',track+'.json'),JSON.stringify({
      trackId:track,updatedAt:1,entries:[prior,held].map(row=>({...row,runVerified:false,integrityVerified:true,playbackPending:true,verificationStatus:'pending'}))
    }));
  }
  const importer = (directory, db) => captureFullCanonical({directory,db,pageSize:2,documentLimit:24,readTime});
  const first = await f.open({live:live(async()=>[frame(1),frame(2)]),beforeCommit:async()=>{throw Error('interruption');}});
  await assert.rejects(importer(stage,first.db),/query_failed/);
  assert.equal(first.report().reservedReads,5);
  first.close();
  const resumed = await f.open({live:live(async (_, q)=> {
    assert.equal(q.structuredQuery.startAt.values[0].referenceValue,prefix+id(2));
    assert.equal(q.structuredQuery.startAt.before,false);
    assert.equal(q.readTime,readTime);
    return [frame(3)];
  })});
  const source = live(async (_,q) => !q.structuredQuery.startAt ? [frame(1),frame(2)] : [frame(3)]);
  const a = await importer(stage,resumed.db), b = await importer(clean,source);
  assert.equal(a.rows,3);
  assert.equal(a.missingPriorCount,1);
  assert.equal(a.newTracks,1);
  assert.equal(a.fullScanReadPoint,readTime);
  assert.equal(resumed.report().liveCalls,1);
  resumed.close();
  assert.deepEqual(a,b);
  for (const k of ['tracks/'+track+'.json','tracks/'+otherTrack+'.json','recordings/1.json']) {
    assert.deepEqual(await fs.readFile(path.join(stage,k)),await fs.readFile(path.join(clean,k)));
  }
  const result = JSON.parse(await fs.readFile(path.join(stage,'tracks',track+'.json'),'utf8'));
  assert.equal(result.sourceComplete,false);
  assert.equal(result.entries.some(row=>row.accountId===geometry(4)),true);
  assert.ok(result.entries.every(row=>row.runVerified!==true && row.nativeLedgerKey===undefined));
});


test('encrypted artifact preserves the bound cursor and spend on a fresh runner', async t => {
  const f = await fixture(t);
  const source = process.env.PT_CAPTURE_FIXTURE_ROOT ?
    pathToFileURL(path.join(process.env.PT_CAPTURE_FIXTURE_ROOT,'tools/capture-recovery.mjs')) :
    './capture-recovery.mjs';
  const {encryptCaptureRecovery,restoreCaptureRecovery} = await import(source);
  const {generateKeyPairSync} = await import('node:crypto');
  const {publicKey,privateKey} = generateKeyPairSync('rsa',{modulusLength:2048,
    publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  const journal = await f.open({live:live(async()=>[frame(1),frame(2)])});
  await journal.db.call(':runQuery',query()); journal.close();
  const archive = path.join(f.root,'fixture.ptenc'), restored = path.join(f.root,'restored');
  const receipt = await encryptCaptureRecovery({directory:f.directory,outputFile:archive,
    recipientPublicKey:publicKey,sourceCommit:binding.sourceCommit,attempt:'routine-capture'});
  const restore = expectedSha256 => restoreCaptureRecovery({inputFile:archive,destination:restored,
    privateKey,expectedSha256,sourceCommit:binding.sourceCommit,attempt:'routine-capture',expectedPhase:'pre-native'});
  await assert.rejects(restore('a'.repeat(64)),/digest mismatch/);
  await restore(receipt.ciphertextSha256);
  const j = await f.open({directory:restored,live:live(async (_,body)=>{
    assert.deepEqual(body,query(2)); return [{readTime}];
  })});
  assert.deepEqual(await j.db.call(':runQuery',query()),[frame(1),frame(2)]);
  assert.deepEqual(await j.db.call(':runQuery',query(2)),[{readTime}]);
  assert.equal(j.report().liveCalls,1);
  assert.equal(j.report().reservedReads,8);
  j.close();
});


test('actual canonical and profile importers use the terminal limit and reject count drift', async t => {
  const f=await fixture(t);
  const module = process.env.PT_CAPTURE_FIXTURE_ROOT ?
    pathToFileURL(path.join(process.env.PT_CAPTURE_FIXTURE_ROOT,'tools/capture-profile-delta.mjs')) :
    './capture-profile-delta.mjs';
  const {captureProfileDelta}=await import(module);
  const dir=path.join(f.root,'stage');
  await fs.mkdir(dir);
  const canonicalLimits=[];
  const canonical=await captureFullCanonical({directory:dir,documentLimit:12,pageSize:2,readTime,expectedRows:2,
    db:live(async (_,body)=>{
      canonicalLimits.push(body.structuredQuery.limit);
      return canonicalLimits.length===1 ? [frame(1),frame(2)] : [{readTime}];
    })});
  assert.deepEqual(canonicalLimits,[2,1]);
  assert.ok(canonical.complete && canonical.fullScan);
  await assert.rejects(captureFullCanonical({directory:dir,documentLimit:12,readTime,expectedRows:2,
    db:live(async()=>[frame(1)])}),/frozen_row_count_changed/);
  const profilesPrefix='projects/polytrack-052/databases/(default)/documents/0.6.2_profiles_public/';
  const profileCalls=[];
  const profile=await captureProfileDelta({directory:dir,since:10,readTime,maxDocuments:10,expectedRows:1,
    db:live(async (_,body)=>{
      profileCalls.push(body.structuredQuery.limit);
      return [{document:{name:profilesPrefix+geometry(1),fields:{updatedAt:{integerValue:'11'}}},readTime}];
    })});
  assert.deepEqual(profileCalls,[2]);
  assert.equal(profile.profilesUpdated,1);
  await assert.rejects(captureProfileDelta({directory:dir,since:10,readTime,maxDocuments:10,expectedRows:1,
    db:live(async()=>[{readTime}])}),/frozen profile row count changed/i);
});

test('a fast source scan can stop between collections and later materialize exact saved queries offline', async t => {
  const {acquireFrozenSourceCheckpoint,applyFrozenSourceCheckpoint,frozenSourceQuoteHash} =
    await import('./hosted-frozen-source.mjs');
  const f=await fixture(t);
  const profileSince=Date.parse('2026-11-27T00:00:00Z');
  const quote={readTime,canonicalRows:1,profileRows:1,profileSince,canonicalLimit:120,profileLimit:110};
  const pinned={...binding,quoteSha256:frozenSourceQuoteHash(quote)};
  const options={directory:f.directory,binding:pinned,quote,now:()=>now,approve};
  let firstCalls=0;
  await assert.rejects(acquireFrozenSourceCheckpoint({...options,live:live(async(_,body)=>{
    assert.equal(body.readTime,readTime);
    if(++firstCalls===1)return [frame(1)];
    throw Error('interrupted profile request');
  })}),/interrupted profile/);
  assert.equal(firstCalls,2);
  const result=await acquireFrozenSourceCheckpoint({...options,live:live(async(_,body)=>{
    assert.equal(body.structuredQuery.from[0].collectionId,'0.6.2_profiles_public');
    assert.equal(body.structuredQuery.limit,2);
    return [{document:{name:'projects/polytrack-052/databases/(default)/documents/0.6.2_profiles_public/'+geometry(1),
      fields:{updatedAt:{integerValue:String(profileSince+1)}}},readTime}];
  })});
  assert.equal(result.source.complete,true);
  assert.equal(result.accounting.liveCalls,1);
  assert.equal(result.accounting.reusedPages,1);
  assert.equal(result.accounting.reservedReads,11);
  assert.equal(result.authority,false);
  const staging=path.join(f.root,'stage');
  await fs.mkdir(staging);
  await fs.writeFile(path.join(staging,'public-export-summary.json'),JSON.stringify({profilesCapturedAt:new Date(profileSince).toISOString()}));
  const applied=await applyFrozenSourceCheckpoint({directory:f.directory,binding:pinned,quote,staging});
  assert.equal(applied.additionalFirestoreReads,0);
  assert.equal(applied.additionalFirestoreWrites,0);
  assert.equal(applied.canonical.rows,1);
  assert.equal(applied.profiles.profilesUpdated,1);
  assert.equal(applied.authority,false);
});

test('source acquisition at quoted production volume takes 377 requests without allocating extra terminal slots', async () => {
  const {scanFrozenCaptureSources}=await import('./scan-frozen-capture-sources.mjs');
  const profileSince=Date.parse('2026-11-27T00:00:00Z');
  const limitPlans=new Map(),positions=new Map();
  const counts={'0.6.2_race_results':35424,'0.6.2_profiles_public':2170};
  const actual=await scanFrozenCaptureSources({readTime,canonicalRows:35424,profileRows:2170,
    profileSince,canonicalLimit:36000,profileLimit:5000,
    db:live(async(_,body)=>{
      const q=body.structuredQuery,collection=q.from[0].collectionId, canonical=collection===collectionId;
      const offset=positions.get(collection)||0, p='projects/polytrack-052/databases/(default)/documents/'+collection+'/';
      const name=n=>p+geometry(n)+(canonical?'_'+track:'');
      const expectedCursor=offset?name(offset):undefined;
      assert.equal(q.startAt?.values.at(-1)?.referenceValue,expectedCursor);
      if(offset)assert.equal(q.startAt.before,false);
      const rowCount=Math.min(q.limit,counts[collection]-offset);
      if(!limitPlans.has(collection))limitPlans.set(collection,[]);
      limitPlans.get(collection).push(q.limit);
      positions.set(collection,offset+rowCount);
      return rowCount?Array.from({length:rowCount},(_,i)=>({document:{name:name(offset+i+1),
        fields:canonical?{}:{updatedAt:{integerValue:String(profileSince+1)}}},readTime})): [{readTime}];
    })});
  assert.equal(actual.canonical.rows,35424);
  assert.equal(actual.profiles.rows,2170);
  assert.equal(actual.canonical.pages+actual.profiles.pages,377);
  assert.equal(limitPlans.get(collectionId).at(-1),25);
  assert.equal(limitPlans.get('0.6.2_profiles_public').at(-1),71);
  assert.equal([...limitPlans.values()].flat().reduce((a,b)=>a+b,0),37596);
});

test('hosted admission seals the source receipt and refuses unproven archive or quota state before reads', async t => {
  const {runHostedFrozenAcquisition}=await import('./run-hosted-frozen-acquisition.mjs');
  const {generateKeyPairSync}=await import('node:crypto');
  const f=await fixture(t);
  const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048,
    publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  const catalog={periods:[],archives:[]};
  const digest=createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
  const p=Date.parse('2026-11-27T00:00:00.000Z');
  const pins={generation:94,sourceCommit:'a'.repeat(40),indexSha256:'b'.repeat(64),
    ledgerSha256:'c'.repeat(64),engineSha256:'d'.repeat(64)};
  const artifact={catalog,report:{authority:false,productionCapture:false,generation:94,
    indexSha256:pins.indexSha256,source:'e'.repeat(40),catalogSha256:digest,
    quote:{readTime,canonicalRows:1,profileRows:0,preflightReadReservations:100,documentWrites:0,profileSince:p}}};
  const admission={locked:true,expectedQuoteSource:artifact.report.source,
    requiredEventPlan:{catalogBinding:digest,finiteEventIds:[],archivedEventsUnavailable:0,workerBoundProven:true}};
  const observed={checkedAt:now,source:'project-console',reads:2100,writes:638};
  const options={artifact,pins,admission,directory:f.directory,archiveFile:path.join(f.root,'source.ptenc'),
    recipientPublicKey:publicKey,observeQuota:async()=>observed,now:()=>now};
  await assert.rejects(runHostedFrozenAcquisition({...options,admission:{...admission,locked:false},live:live(assert.fail)}),/admission/);
  await assert.rejects(runHostedFrozenAcquisition({...options,admission:{...admission,
    requiredEventPlan:{...admission.requiredEventPlan,archivedEventsUnavailable:1}},live:live(assert.fail)}),/event sources/);
  await assert.rejects(runHostedFrozenAcquisition({...options,observeQuota:async()=>({...observed,reads:43000}),live:live(assert.fail)}),/budget/);
  const receipt=await runHostedFrozenAcquisition({...options,live:live(async (_,body)=>{
    assert.equal(body.readTime,readTime);
    return body.structuredQuery.from[0].collectionId===collectionId?[frame(1)]:[{readTime}];
  })});
  assert.equal(receipt.sourceComplete,true);
  assert.equal(receipt.publication,false);
  assert.equal(receipt.accounting.liveCalls,2);
  assert.equal(receipt.accounting.reservedReads,104);
  assert.match(receipt.archive.ciphertextSha256,/^[a-f0-9]{64}$/);
});
