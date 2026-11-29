import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {connect,decode} from './verifier/firestore.mjs';
import {ledgerBinding,ledgerKey} from './native-verification-ledger.mjs';
import {boundedFirestoreResponse} from './full-snapshot-read-fence.mjs';
import {validateCaptureUsage} from './hosted-frozen-preflight.mjs';
import {encryptCaptureRecovery} from './capture-recovery.mjs';
const [file,dir]=process.argv.slice(2);
const cfg=JSON.parse(await fs.readFile(file,'utf8'));
assert.equal(process.env.GITHUB_REPOSITORY,'StaticQuasar931/PolyTrack-0.6.3-Ranked');
assert.equal(process.env.GITHUB_REF,'refs/heads/codex/scoped-normal-snapshot-20261129');
assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.equal(dir,process.env.RUNNER_TEMP);
assert.equal(cfg.trackId,'5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038');
assert.equal(cfg.expectedGeneration,95);
assert.equal(cfg.target.length,6);
assert.ok(cfg.target.every(row=>/^[a-f0-9]{64}$/.test(row.accountId)&&/^[a-f0-9]{64}$/.test(row.key)));
assert.equal(new Set(cfg.target.map(row=>row.accountId)).size,6);
const base='projects/polytrack-052/databases/(default)/documents';
const documents=cfg.target.map(row=>base+'/0.6.2_race_results/'+row.accountId+'_'+cfg.trackId);
const endpoint='https://firestore.googleapis.com/v1/'+base+':batchGet';
const network=globalThis.fetch;
let sent=0,tokens=0;
globalThis.fetch=async(input,opt={})=>{
  const url=String(input);
  if(url==='https://oauth2.googleapis.com/token')assert.ok(++tokens===1&&opt.method==='POST');
  else{
    assert.equal(url,endpoint);assert.equal(opt.method,'POST');assert.equal(++sent,1);
    assert.deepEqual(JSON.parse(opt.body),{documents});
    assert.ok(validateCaptureUsage(cfg.usage,{maxAgeMs:20*60000}).available>=documents.length);
  }
  const res=await network(input,{...opt,redirect:'error'});
  return url===endpoint?boundedFirestoreResponse(res):res;
};
const dest=path.join(dir,'selected-normal');
await fs.mkdir(dest);
let rows=[];
try{
  assert.ok(validateCaptureUsage(cfg.usage,{maxAgeMs:20*60000}).available>=documents.length);
  const db=await connect(process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,{env:{},mode:'scheduled',
    documentReadLimit:6,documentWriteLimit:1,maxReadRetries:0});
  rows=await db.call(':batchGet',{documents});
  assert.deepEqual([...rows.map(x=>x.found?.name??x.missing)].sort(),[...documents].sort());
  assert.equal(db.writeAttempts(),0);
}finally{globalThis.fetch=network;}
const sha=b=>createHash('sha256').update(b).digest('hex');
const byDocument=new Map(documents.map((n,i)=>[n,cfg.target[i]]));
let matching=0,missing=0,changed=0;
for(const item of rows){
  assert.ok(Number.isFinite(Date.parse(item.readTime)));
  if(item.missing){missing++;continue;}
  const row=decode({mapValue:{fields:item.found.fields}});
  assert.equal(row.accountId,byDocument.get(item.found.name).accountId);
  assert.equal(row.trackId,cfg.trackId);
  let key=null;
  try{key=ledgerKey(ledgerBinding(row,'normal'));}catch{}
  if(key===byDocument.get(item.found.name).key)matching++;else changed++;
}
const bytes=JSON.stringify(rows)+'\n';
await fs.writeFile(path.join(dest,'batch.json'),bytes,{flag:'wx',mode:0o600,flush:true});
const archive=await encryptCaptureRecovery({directory:dest,outputFile:path.join(dir,'selected-normal.ptenc'),
  recipientPublicKey:cfg.recipient,sourceCommit:process.env.GITHUB_SHA,attempt:'routine-capture'});
const report={authority:false,publication:false,sourceCommit:process.env.GITHUB_SHA,generationBase:95,trackId:cfg.trackId,
  reservedReads:6,requests:sent,writes:0,matching,changed,missing,rawSha256:sha(bytes),
  readTimes:[...new Set(rows.map(row=>row.readTime))],archive};
await fs.writeFile(path.join(dir,'normal-capture-receipt.json'),JSON.stringify(report)+'\n',{flag:'wx',flush:true});
console.log(JSON.stringify(report));
