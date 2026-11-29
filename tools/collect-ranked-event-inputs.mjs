import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {EVENT_COLLECTIONS as C} from '../workers/ranked/src/events.js';
import {eventDecode} from '../workers/ranked/src/events-store.js';
import {connect} from './verifier/firestore.mjs';
import {boundedFirestoreResponse} from './full-snapshot-read-fence.mjs';
import {validateCaptureUsage} from './hosted-frozen-preflight.mjs';
import {encryptCaptureRecovery} from './capture-recovery.mjs';
const [configFile,root]=process.argv.slice(2);
const cfg=JSON.parse(await fs.readFile(configFile,'utf8'));
const {readTime,targets}=cfg;
const assertUsage=()=>validateCaptureUsage(cfg.usage,{maxAgeMs:20*60000});
assert.equal(process.env.GITHUB_REPOSITORY,'StaticQuasar931/PolyTrack-0.6.3-Ranked');
assert.equal(process.env.GITHUB_REF,'refs/heads/codex/scoped-event-ranked-inputs-20261129');
assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.equal(root,process.env.RUNNER_TEMP);
assert.ok(Date.now()>=Date.parse(readTime)&&Date.now()-Date.parse(readTime)<55*60000);
assert.deepEqual(targets.map(x=>x.id),['d_20261026','d_20261024']);
assert.ok(targets.every(x=>Number.isSafeInteger(x.archivedAt)&&Array.isArray(x.accounts)&&
  x.accounts.every(account=>/^[0-9a-f]{64}$/.test(account))&&new Set(x.accounts).size===x.accounts.length));
assert.deepEqual(targets.map(x=>x.accounts.length),[6,3]);
const base='projects/polytrack-052/databases/(default)/documents';
const batches=[targets.map(t=>base+'/'+C.archives+'/'+t.id),
  ...targets.map(t=>t.accounts.map(account=>base+'/'+C.replays+'/'+t.id+'_'+account))];
const endpoint='https://firestore.googleapis.com/v1/'+base+':batchGet';
const auth='https://oauth2.googleapis.com/token';
let charged=0,requests=0,tokens=0;
const network=globalThis.fetch;
globalThis.fetch=async(input,opts={})=>{
  const url=String(input);
  if(url===auth)assert.ok(++tokens===1&&opts.method==='POST');
  else {
    assert.equal(url,endpoint);
    assert.equal(opts.method,'POST');
    assert.deepEqual(JSON.parse(opts.body),{documents:batches[requests],readTime});
    charged+=batches[requests++].length;
    assert.ok(charged<=11&&assertUsage().available>=charged);
  }
  const response=await network(input,{...opts,redirect:'error'});
  return url===auth?response:boundedFirestoreResponse(response);
};
const dest=path.join(root,'ranked-event-inputs');
await fs.mkdir(dest);
const report={captureRun:46244695828,sourceCommit:process.env.GITHUB_SHA,readTime,authority:false,publication:false,boards:[],complete:false};
try{
  assert.ok(assertUsage().available>=11);
  const db=await connect(process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,{env:{},mode:'scheduled',
    documentReadLimit:11,documentWriteLimit:1,maxReadRetries:0});
  for(const [i,documents] of batches.entries()){
    const rows=await db.call(':batchGet',{documents,readTime});
    await fs.writeFile(path.join(dest,'batch-'+i+'.json'),JSON.stringify(rows)+'\n',{flag:'wx',mode:0o600,flush:true});
    const remaining=new Set(documents);
    assert.ok(Array.isArray(rows)&&rows.length===documents.length);
    const results=new Map();
    for(const row of rows){
      const name=row.found?.name??row.missing;
      assert.ok(remaining.delete(name)&&row.readTime===readTime&&Boolean(row.found)!==Boolean(row.missing));
      if(row.found)results.set(name,eventDecode({mapValue:{fields:row.found.fields}}));
    }
    if(i===0){
      for(const [j,t] of targets.entries()){
        const r=results.get(documents[j]);
        const matched=r?.period?.id===t.id&&r?.period.trackId===t.trackId&&r.archivedAt===t.archivedAt;
        assert.ok(!r||matched,'private archive binding changed');
        report.boards.push({id:t.id,archiveFound:!!r,settled:matched&&r.settled===true,
          unresolved:r?.unresolvedRunIds?.length??null,scoredRows:r?.entries?.length??null});
      }
    }else{
      report.boards[i-1].replaysFound=results.size;
    }
  }
  assert.equal(charged,11);
  assert.equal(db.writeAttempts(),0);
  report.complete=true;
}finally{
  globalThis.fetch=network;
  Object.assign(report,{reservedReads:charged,requests,writes:0});
  const sha=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  assert.equal(sha(targets),cfg.targetHash);
  if(requests){
    report.archive=await encryptCaptureRecovery({directory:dest,outputFile:path.join(root,'ranked-event-inputs.ptenc'),
      recipientPublicKey:cfg.recipient,sourceCommit:process.env.GITHUB_SHA,attempt:'routine-capture',
      phase:report.complete?'pre-native':'failure-state'});
  }
  await fs.writeFile(path.join(root,'ranked-input-receipt.json'),JSON.stringify(report)+'\n',{flag:'wx',flush:true});
  console.log(JSON.stringify(report));
}
