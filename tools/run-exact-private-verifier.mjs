import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {exactScopeDigest} from './exact-private-verifier-scope.mjs';

const [root,runDirectory,planFile]=process.argv.slice(2);
const expectedRepository='StaticQuasar931/PolyTrack-0.6.3-Ranked';
assert.equal(process.env.GITHUB_REPOSITORY,expectedRepository);
assert.equal(process.env.GITHUB_REF,'refs/heads/codex/exact-replay-pilot-20261128');
assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
assert.equal(process.env.GITHUB_WORKSPACE,root);
assert.equal(path.dirname(runDirectory),process.env.RUNNER_TEMP);
assert.equal(path.basename(runDirectory),'exact-replay-pilot');
assert.ok(Object.keys(process.env).every(key=>!/FIREBASE|FIRESTORE|GOOGLE_APPLICATION_CREDENTIALS/.test(key)));
const sha=b=>createHash('sha256').update(b).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:root,maxBuffer:32*1024*1024});
const sourceCommit=git('rev-parse','HEAD').toString().trim();
assert.equal(sourceCommit,process.env.GITHUB_SHA);
const current=JSON.parse(git('show','HEAD:snapshot-current.json'));
assert.equal(current.currentdir,'public-snapshots94');
const plan=JSON.parse(await fs.readFile(planFile,'utf8'));
const {pins,engineDigest,keys,trackIds}=plan;
assert.equal(pins.generation,94);
assert.equal(pins.ledgerEntries,23998);
assert.equal(sha(git('show','HEAD:public-snapshots94/index.json')),pins.indexSha256);
assert.equal(sha(git('show','HEAD:verification-ledger/manifest.json')),pins.ledgerManifestHash);
assert.equal(JSON.parse(git('show','HEAD:tools/verifier/engine-manifest.json')).engineDigest,engineDigest);
assert.ok(keys.length===128&&trackIds.length>0&&new Set(trackIds).size===trackIds.length);
assert.equal(plan.nativeWorkers,1);
assert.equal(plan.lineage.previousRun,46202947548);
assert.match(plan.lineage.previousArtifact,/^sha256:[a-f0-9]{64}$/);
assert.match(plan.lineage.previousReceipt,/^[a-f0-9]{64}$/);
assert.equal(plan.lineage.excludedPriorAssignment,272);
assert.deepEqual(plan.lineage.completedReceipts,['d47df0f579e553079295321ee6d1f52e6ba8fc329511307e3c79bb388875020c','243392d14ba19d4b8fc42ce1fe631894d27f2b092912ce2e60082639cbe65592']);
process.env.VERIFIER_NATIVE_WORKERS='1';
assert.equal(new Set(keys).size,keys.length);
const moduleFor=name=>import(pathToFileURL(path.join(root,'tools',name)));
const {preparePublishedOfflineVerification}=await moduleFor('public-offline-verification.mjs');
const {verifyNativeSnapshotPhase}=await moduleFor('native-snapshot-phase.mjs');
const checkpoint=(name,value)=>fs.writeFile(path.join(runDirectory,name),JSON.stringify(value)+'\n',
  {flag:'wx',mode:0o600,flush:true});
let seq=0;
const started=performance.now();
const prepared=await preparePublishedOfflineVerification({root,runDirectory,sourceCommit,
  publishedBaseline:pins,targetScope:'normal',targetTrackIds:trackIds,maxJobs:keys.length,maxRuntimeMs:25*60000},{
  verifyPhase:input=>{
    const scope={keys,sourceSha256:pins.indexSha256,ledgerHash:pins.ledgerManifestHash,engineDigest,
      captureSha256:input.expectedCaptureSha256};
    scope.digest=exactScopeDigest(scope);
    return verifyNativeSnapshotPhase({...input,exactPrivateScope:scope,
      firstProofCheckpoint:row=>checkpoint('first-proof-pass.json',row),
      progressCheckpoint:row=>checkpoint('progress-'+(++seq)+'.json',row),
      proofCheckpoint:row=>checkpoint('proof-terminal.json',row)});
  }
});
assert.equal(prepared.receipt.backendReads,0);
assert.equal(prepared.receipt.backendWrites,0);
const preparedMs=performance.now()-started;
const verified=await prepared.verify();
try{
  const {receipt}=verified;
  assert.equal(receipt.verificationComplete,false);
  assert.equal(receipt.privateExactDispatch.scheduled,keys.length);
  assert.equal(receipt.previousLedgerManifestHash,pins.ledgerManifestHash);
  assert.equal(receipt.engineDigest,engineDigest);
  assert.deepEqual(receipt.decisions.map(d=>d.key).sort(),keys.slice().sort());
  const proof=receipt.privateProofCheckpoint;
  const evidence=proof?.evidenceFile==='verification.json'?JSON.parse(await fs.readFile(path.join(proof.directory,proof.evidenceFile),'utf8')):null;
  let runnerCgroupPeakBytes=null;
  try {
    const raw=(await fs.readFile('/sys/fs/cgroup/memory.peak','utf8')).trim();
    if(/^\d+$/.test(raw))runnerCgroupPeakBytes=Number(raw);
  }catch(error){if(!['ENOENT','EACCES','EPERM'].includes(error.code))throw error;}
  const result={sourceCommit,scope:receipt.privateExactDispatch,counts:receipt.counts,
    measured:{preparationMs:Math.round(preparedMs),phaseMs:Math.round(performance.now()-started-preparedMs),
      timings:evidence?.timings??null,runnerCgroupPeakBytes},
    sourceBinding:receipt.sourceBinding,previousLedgerManifestHash:receipt.previousLedgerManifestHash,
    ledgerManifestHash:receipt.ledgerManifestHash,nativeReceiptSha256:sha(await fs.readFile(path.join(runDirectory,'verified.json'))),
    nativeSeconds:evidence?.timings?.verificationMs/1000||null,maxRssKiB:process.resourceUsage().maxRSS,
    authority:false,publication:false,backendReads:0,backendWrites:0};
  await checkpoint('exact-pilot-complete.json',result);
  console.log(JSON.stringify(result));
}finally{await verified.dispose();}
