import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {loadCapturedNativeJobs,defaultCapturedReviewFactory} from './verifier/local-snapshot-capture.mjs';
import {verifyLocalNativeBatch,verifyLocalSnapshot} from './verifier/local-snapshot-verification.mjs';
import {buildNativeVerificationPolicy} from './native-verification-policy.mjs';
import {ledgerBinding,ledgerKey,readLedger,ledgerDisposition} from './native-verification-ledger.mjs';

const SOURCE='881486b37f793f249434a12a402d5bdf2856a483';
const ENGINE='7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1';
const BASE='5022665632c5e0cd78379007bce57118850ec721684ca6e4b15a086d5271c587';
const CUTOFF='2026-12-05T09:20:53.800410Z';
const OVERLAY='23abe6685962a1ffd19a98290f1eaf11f9b2373b952a3b6cab81b6d95aab0543';
const HASH=/^[a-f0-9]{64}$/;
const FILE=/^(?:manifest\.json|tracks\/[a-f0-9]{64}\.json|canonical\/[a-f0-9]{64}\/[a-f0-9]{64}\.json|recordings\/[0-9]+\.json|events\/[a-zA-Z0-9_-]{1,128}\.json|(?:event-replays|event-playbacks)\/[a-zA-Z0-9_-]{1,128}\/[a-f0-9]{64}\.json)$/;
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=async (root,p)=>JSON.parse(await fs.readFile(path.join(root,p)));

export function decodePilotInput(secret,digest){
 assert.ok(HASH.test(digest)&&typeof secret==='string'&&Buffer.byteLength(secret)<=516000);
 const {key,archive}=JSON.parse(secret);
 assert.ok(HASH.test(key)&&typeof archive==='string'&&/^[A-Za-z0-9_-]+$/.test(archive));
 const compressed=Buffer.from(archive,'base64url');
 assert.equal(sha(compressed),digest);
 const core=JSON.parse(gunzipSync(compressed,{maxOutputLength:6*1024*1024}));
 assert.ok(core.source===SOURCE&&core.engine===ENGINE&&core.baseline===BASE&&core.cutoff===CUTOFF&&core.overlay===OVERLAY);
 assert.ok(HASH.test(core.track)&&HASH.test(core.field)&&Array.isArray(core.targets)&&
  core.targets.length>=1&&core.targets.length<=64&&core.targets.every(x=>HASH.test(x))&&new Set(core.targets).size===core.targets.length);
 const files=Object.entries(core.files);
 assert.ok(files.length>=3&&files.length<=2048);
 for(const [file,value] of files){
  assert.ok(FILE.test(file)&&typeof value==='string'&&/^[A-Za-z0-9_-]+$/.test(value),'Invalid pilot file');
  const fileTrack=/^(?:tracks|canonical)\/([a-f0-9]{64})(?:\.json|\/)/.exec(file)?.[1];
  assert.ok(!fileTrack||fileTrack===core.track,'Pilot file from another track');
 }
 return {core,key:Buffer.from(key,'hex')};
}

async function main(){
 const [phase,root,work,digest]=process.argv.slice(2);
 assert.ok(['run','resume','check'].includes(phase)&&path.isAbsolute(root)&&path.isAbsolute(work));
 assert.ok(!Object.keys(process.env).some(key=>/^(?:FIREBASE_|GOOGLE_APPLICATION_CREDENTIALS$|GH_TOKEN$|GITHUB_TOKEN$)/i.test(key)),'Unexpected production capability');
  const parts=Array.from({length:12},(_,i)=>'RANKED_PILOT_PART_'+String(i).padStart(2,'0'));
 const values=parts.map(name=>process.env[name]??'');
 const lastPart=values.findLastIndex(Boolean);
 const secret=process.env.RANKED_PILOT_INPUT || values.slice(0,lastPart+1).join('');
 assert.ok(values.slice(0,lastPart+1).every(v=>v.length>0&&v.length<=43000));
 for(const name of parts)delete process.env[name];
 delete process.env.RANKED_PILOT_INPUT;
 const {core,key}=decodePilotInput(secret,digest);
 const stage=path.join(work,'staged'),ledgerRoot=path.join(work,'verification-ledger');
 if(phase!=='resume')for(const [file,bytes] of Object.entries(core.files)){
  const dest=path.join(stage,file);await fs.mkdir(path.dirname(dest),{recursive:true});
  await fs.writeFile(dest,Buffer.from(bytes,'base64url'),{flag:'wx',mode:0o600,flush:true});
 }
 const field=await loadCapturedNativeJobs({directory:stage,allowExtendedLocal:true});
 assert.ok(field.coverage.complete&&field.captureSha256===core.field);
 const targets=new Set(core.targets),jobs=field.jobs.filter(j=>j.lane==='normal'&&targets.has(ledgerKey(ledgerBinding(j))));
 assert.equal(jobs.length,targets.size);
 const accepted=new Set(core.baselineAccepted??[]);
 assert.ok(accepted.size<=field.jobs.length);
 const sourceBinding={sourceCommit:SOURCE,captureSha256:sha(JSON.stringify({input:digest,field:core.field,baseline:BASE,cutoff:CUTOFF}))};
 if(phase==='check'){
  console.log(JSON.stringify({phase,targets:jobs.length,peers:field.jobs.length,offline:true}));
  return;
 }
 let ledgerPin=BASE;
 const last=path.join(work,'checkpoint.json');
 if(phase==='resume'){
  const prior=JSON.parse(await fs.readFile(last));
  assert.ok(prior.input===digest&&prior.expected.length===jobs.length&&prior.expected.every(k=>targets.has(k)));
  ledgerPin=prior.ledgerManifestHash;
  const previous=readLedger({root:ledgerRoot,expectedManifestHash:ledgerPin});
  const found=previous.entries.filter(e=>targets.has(e.key)&&ledgerDisposition(e)==='verified');
  assert.equal(found.length,jobs.length);
 }
 let reviewer,raw=[],reviewCoverage;
 const review=value=>reviewer(value);
 review.prepare=async value=>{
  reviewer=await defaultCapturedReviewFactory({...value,jobs:value.allJobs,previouslyAccepted:value.allJobs
   .filter(j=>!targets.has(ledgerKey(ledgerBinding(j)))&&accepted.has(ledgerKey(ledgerBinding(j))))
   .map(j=>({binding:ledgerBinding(j),sourceBinding,accepted:true}))});
  const p=await reviewer.inspect();
  assert.ok(p.complete&&!p.stop);
  reviewCoverage={records:p.records,decodableRecords:p.decodableRecords,complete:p.complete};
 };
 const buildPolicy=options=>buildNativeVerificationPolicy({...options,entries:(options.entries??[]).filter(e=>e.binding.trackId===core.track)});
 const result=await verifyLocalSnapshot({root,jobs,allJobs:field.jobs,ledgerRoot,expectedManifestHash:ledgerPin,sourceBinding,
  review,buildPolicy,maxJobs:jobs.length,batchSize:Math.min(16,jobs.length),maxRuntimeMs:440000,packReserveMs:15000,allowNativeDispatch:phase==='run',
  verify:async (...args)=>{assert.equal(phase,'run');const batch=await verifyLocalNativeBatch(...args);raw.push(...batch);return batch;}});
 assert.equal(result.engineDigest,ENGINE);
 assert.equal(result.counts.verified,jobs.length,'Pilot proof gate did not admit every assigned key');
 assert.equal(result.counts.nativeDispatched,phase==='run'?jobs.length:0);
 assert.equal(result.counts.reusedPhysics,phase==='resume'?jobs.length:0);
 if(phase==='resume')assert.equal(result.ledgerManifestHash,ledgerPin);
 else await fs.writeFile(last,JSON.stringify({input:digest,expected:core.targets,ledgerManifestHash:result.ledgerManifestHash}),{flag:'wx',flush:true,mode:0o600});
 const admitted=result.ledger.entries.filter(e=>targets.has(e.key));
 assert.equal(admitted.length,jobs.length);
 const {ledger:ignored,...receipt}=result;
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
 const AAD='ranked-hosted-native-pilot-v1:'+digest+':'+phase;
 cipher.setAAD(Buffer.from(AAD));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify({input:digest,phase,receipt,admitted,raw,reviewCoverage})),cipher.final()]);
 const sealed=Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]);
 const output=path.join(work,'sealed');
 await fs.mkdir(output,{recursive:true});
 await fs.writeFile(path.join(output,phase+'.ptpilot'),sealed,{flag:'wx',flush:true,mode:0o600});
 console.log(JSON.stringify({phase,proofs:result.counts.verified,native:result.counts.nativeDispatched,reused:result.counts.reusedPhysics,peers:field.jobs.length,
  input:digest,engine:ENGINE,ciphertextSha256:sha(sealed),publication:false}));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{
 // Raw replay IDs, paths containing account IDs, and input strings never reach public logs.
 const diagnostic=String(error?.message||'');
 const safe=/^(?:Native ledger: |Native verification policy: |Captured native input: |Offline native verification |Pilot proof gate |Unexpected production capability)/.test(diagnostic)
  ?diagnostic.replace(/[a-f0-9]{40,}/g,'[hash]').slice(0,150):'Private hosted pilot preflight or proof gate failed';
 console.error(safe);process.exitCode=1;
});
