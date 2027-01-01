import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {generateKeyPairSync,createHash,privateDecrypt,createDecipheriv,constants} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {validateRecoveryRecipient,encryptCaptureRecovery} from './capture-recovery.mjs';
import {coverageOrigin,measureOmissions,matchedCoverageStop,retainCoverageStop} from './coverage-stop.mjs';
import {repeatsRejectedCoverage} from './coverage-stop.mjs';
import {bindMetadataRecovery,metadataRecovery,verifyFullRecovery} from './metadata-refusal-recovery.mjs';
import syncFs from 'node:fs';
const course='5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038';
import {pushPublicCapture} from './push-public-capture.mjs';
const workflow=(await fs.readFile(new URL('../.github/workflows/publish-verified-snapshots.yml',import.meta.url),'utf8')).replace(/\r\n/g,'\n');
const step=name=>{const value=workflow.split(/(?=^      - )/m).find(block=>block.startsWith('      - name: '+name+'\n'));assert.ok(value,name);return value;};
const heredoc=(name,marker)=>{const match=new RegExp("<<'"+marker+"'\\n([\\s\\S]*?)^          "+marker+'$','m').exec(step(name));assert.ok(match,marker);return match[1].replace(/^          /gm,'').replace(/^import [^\n]+\n/gm,'');};
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const keys=generateKeyPairSync('rsa',{modulusLength:2048}),publicKey=keys.publicKey.export({type:'spki',format:'pem'}),sourceCommit='a'.repeat(40);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function decrypt(bytes){
  const magic=Buffer.from('PTREC01\n');assert(bytes.subarray(0,magic.length).equals(magic));
  const start=magic.length+4,end=start+bytes.readUInt32BE(magic.length),encoded=bytes.subarray(start,end),header=JSON.parse(encoded);
  const secret=privateDecrypt({key:keys.privateKey,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},Buffer.from(header.wrappedKey,'base64'));
  const cipher=createDecipheriv('aes-256-gcm',secret,Buffer.from(header.iv,'base64'));cipher.setAAD(encoded);cipher.setAuthTag(bytes.subarray(-16));
  let decoded;try{decoded=gunzipSync(Buffer.concat([cipher.update(bytes.subarray(end,-16)),cipher.final()]));}finally{secret.fill(0);}
  const [inventory,...records]=decoded.toString('utf8').trimEnd().split('\n').map(row=>JSON.parse(row));
  assert.equal(inventory.entries.length,records.length);
  for(const [index,record]of records.entries())assert.equal(hash(Buffer.from(record.data,'base64')),inventory.entries[index].sha256);
  return {header,records};
}
async function authority(env={}){
  let output='';
  const run=new AsyncFunction('fs','validateRecoveryRecipient','verificationAuthority','readRepositoryVerificationAuthority','process',
    heredoc('Validate verification authority','AUTHORITY'));
  await run({appendFileSync:(_file,text)=>{output+=text;}},validateRecoveryRecipient,
    value=>{assert(['firestore','snapshot-native'].includes(value));},async(_root,value)=>value||'firestore',
    {cwd:()=>'/fixture',env:{GITHUB_OUTPUT:'output',...env}});
  return output;
}
test('recovery preflight requires a valid public recipient before native admission and preserves repair-2 input validation',async()=>{
  for(const env of [{OVERNIGHT_NATIVE:'true'},{VERIFICATION_AUTHORITY:'snapshot-native'}]){
    await assert.rejects(authority(env),/requires a recovery public key/);
    assert.match(await authority({...env,RECOVERY_PUBLIC_KEY_FALLBACK:publicKey}),/recovery_enabled=true/);
  }
  assert.match(await authority(),/mode=firestore\nrecovery_enabled=false/);
  assert.match(await authority({RECOVERY_PUBLIC_KEY:publicKey,RECOVERY_PUBLIC_KEY_FALLBACK:'invalid'}),/recovery_enabled=true/);
  await assert.rejects(authority({RECOVERY_PUBLIC_KEY:'invalid',RECOVERY_PUBLIC_KEY_FALLBACK:publicKey}));
  await assert.rejects(authority({RECOVERY_PUBLIC_KEY:keys.privateKey.export({type:'pkcs8',format:'pem'})}));
  const repair={VERIFICATION_AUTHORITY:'snapshot-native',OVERNIGHT_NATIVE:'true',REPLACEMENT_CAPTURE:'true',GITHUB_EVENT_NAME:'workflow_dispatch',REPAIR_ATTEMPT:'repair-2'};
  await assert.rejects(authority({...repair,RECOVERY_PUBLIC_KEY_FALLBACK:publicKey}),/Public recovery recipient/);
  assert.match(await authority({...repair,RECOVERY_PUBLIC_KEY:publicKey}),/recovery_enabled=true/);
  await assert.rejects(authority({...repair,REPLACEMENT_CAPTURE:'false',RECOVERY_PUBLIC_KEY:publicKey}),/replacement authority/);
  assert.ok(workflow.indexOf(step('Validate verification authority'))<workflow.indexOf(step('Guard the one-time overnight capture')));
});

test('workflow binds fallback keys and source pins, and uploads only explicit ciphertext files for three days after failed publication',()=>{
  for(const name of ['Capture bounded public snapshots','Preserve encrypted failure checkpoint when needed'])
    assert.match(step(name),/RECOVERY_PUBLIC_KEY: \$\{\{ inputs.recovery_public_key \|\| vars.POLYTRACK_CAPTURE_RECOVERY_PUBLIC_KEY \}\}/);
  const pin=step('Pin offline verification source commit');assert.match(pin,/recovery_enabled == 'true'/);
  assert.ok(workflow.indexOf(pin)<workflow.indexOf(step('Capture public event assignments')));
  const capture=step('Capture bounded public snapshots');assert.match(capture,/sourceCommit=process.env.SNAPSHOT_NATIVE_SOURCE_COMMIT/);
  assert.match(capture,/else\n            node tools\/update-public-snapshot.mjs --refresh-replays\n          fi/);
  for(const [name,file] of [['Retain encrypted recovery checkpoint','polytrack-recovery.ptenc'],['Retain encrypted Summer 1 refusal evidence','polytrack-coverage-stop.ptenc'],['Retain encrypted private proof checkpoint','polytrack-native-proofs.ptenc']]){
    const upload=step(name);assert.match(upload,/actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
    assert(upload.includes('path: ${{ runner.temp }}/'+file));assert.match(upload,/retention-days: 3/);assert.match(upload,/if-no-files-found: error/);
    assert.doesNotMatch(upload,/snapshot-staging|local-reports|PRIVATE_KEY|SERVICE_ACCOUNT|\*\.ptenc/);
    assert.ok(workflow.indexOf(upload)>workflow.indexOf(step('Commit changed assignments')));
  }
  assert.match(step('Preserve encrypted failure checkpoint when needed'),/if: always\(\) && steps.authority.outputs.recovery_enabled == 'true'/);
  assert.match(step('Locate encrypted private proof checkpoint'),/if: always\(\)/);
  assert.match(step('Retain encrypted private proof checkpoint'),/if: always\(\) && steps.proof_recovery.outputs.ready == 'true'/);
  assert.match(step('Test offline native authority contracts'),/tools\/native-snapshot-phase.test.mjs/);
  assert.match(step('Test conflict-safe publishing'),/tools\/snapshot-recovery-workflow.test.mjs/);
  assert.match(step('Test snapshot integrity and resumable capture'),/tools\/snapshot-replay-completeness.test.mjs/);
});

test('failure-only origin binds the source point without copying rows or credentials', () => {
  const readTime='2026-12-22T19:45:30.000004Z', at=Date.parse(readTime);
  const binding={readTime, revision:5, markerDigest:'a'.repeat(64), catalogDigest:'b'.repeat(64),
    createdAt:at-500, confirmed:false, dirty:true, reads:12};
  const board={revision:2, updatedAt:at-1000, sourceReadTime:readTime, totalEntries:1136, canonicalCount:1200};
  const details=coverageOrigin({...board, entries:[{accountId:'private'}]}, {...binding, secret:'private'});
  assert.deepEqual(details, {...binding, updatedAt:board.updatedAt, trackRevision:2,
    totalEntries:1136, canonicalCount:1200, sourceReadTime:readTime});
  const minimal=coverageOrigin({totalEntries:1}, binding);
  for (const key of ['sourceReadTime','canonicalCount','updatedAt','trackRevision']) assert.equal(minimal[key], null);
  for (const bad of [{sourceReadTime:'2026-12-22T19:45:30.000005Z'}, {sourceReadTime:'invalid'},
    {revision:0}, {totalEntries:10001}, {updatedAt:at+1}, {canonicalCount:-1}])
    assert.throws(()=>coverageOrigin({...board,...bad},binding), /diagnostic refused/);
  for (const bad of [{readTime:'2026-02-30T01:02:03Z'}, {reads:108}, {markerDigest:'x'}, {confirmed:1}, {dirty:null}])
    assert.throws(()=>coverageOrigin(board,{...binding,...bad}), /diagnostic refused/);
});

test('coverage comparison uses the exact retained roster, not totals or order',()=>{
  const board=ids=>({trackId:course,totalEntries:ids.length,complete:true,
    entries:ids.map(i=>({accountId:String(i).padStart(64,'0'),timeMs:12345}))});
  const before=board([9,8,7,6,5,4,3,2,1,0]);
  const a=measureOmissions(before,board([10,2,3,4,5,6,7,8,11,1]));
  const b=measureOmissions(before,board([10,1,3,4,5,6,7,8,11,0]));
  assert.equal(a.summary.count,10);assert.equal(a.summary.intersect,8);assert.equal(a.summary.newOnly,2);
  assert.deepEqual([...a.bits],[1,2]);assert.deepEqual([...b.bits],[4,2]);
  assert.equal(b.summary.missing,a.summary.missing);
  assert.notEqual(a.summary.missingDigest,b.summary.missingDigest);
  assert.doesNotMatch(JSON.stringify(a),/accountId|timeMs|userId/);
  assert.throws(()=>measureOmissions(before,board([1,1])));
  for(const change of [{complete:false},{totalEntries:0},{ranksExact:false},{sourceComplete:false},
    {trackId:'a'.repeat(64)},{entries:[{accountId:'a'.repeat(64),userId:'b'.repeat(64),timeMs:1}]}])
    assert.throws(()=>measureOmissions(before,{...board([0]),...change}));
});

test('only the precise scheduled Summer 1 recheck stop can emit the extra ciphertext',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected network'));
  const blocked={deferred:true,published:false,phase:'snapshots',previousPackagePreserved:true,
    reason:'Track account coverage regressed for '+course+': 4503 prior accounts missing; reviewed removal or replacement evidence required (source recheck budget exceeded)'};
  assert.equal(matchedCoverageStop(blocked),true);
  for(const other of [{phase:'overall-source'},{deferred:false},{published:true},{previousPackagePreserved:false},
    ...[blocked.reason.replace('4503','4502'),blocked.reason.replace(course,'b'.repeat(64)),
     blocked.reason.replace('source recheck budget exceeded','direct recheck incomplete')].map(reason=>({reason}))])
    assert.equal(matchedCoverageStop({...blocked,...other}),false);
  assert.equal(await retainCoverageStop({},blocked,{}),null);
  const upload=step('Retain encrypted Summer 1 refusal evidence');
  assert.match(upload,/if: always\(\) && !cancelled\(\) && github.event_name == 'schedule' && github.run_attempt == '1'/);
  const gate=step('Check Summer 1 refusal ciphertext');
  assert.match(gate,/steps.snapshot.outputs.coverage_required == 'true'/);
  assert.match(upload,/steps.coverage_receipt.outcome == 'success'/);
  const check=new AsyncFunction('fs','path','createHash','process',heredoc('Check Summer 1 refusal ciphertext','EVIDENCE'));
  const sealed=Buffer.concat([Buffer.from('PTREC01\n'),Buffer.alloc(900)]);
  const ready=(bytes,tag,nlink=1)=>check({
    lstat:async()=>({isFile:()=>true,nlink,size:bytes.length}),readFile:async()=>bytes
  },path,createHash,{env:{COVERAGE_SHA256:tag,RUNNER_TEMP:os.tmpdir()}});
  await ready(sealed,hash(sealed));
  await assert.rejects(ready(sealed,undefined));
  await assert.rejects(ready(sealed,hash(sealed),2));
  await assert.rejects(ready(Buffer.alloc(900),hash(Buffer.alloc(900))));
  await assert.rejects(ready(sealed.subarray(0,800),hash(sealed)));
  await assert.rejects(ready(Buffer.alloc(0),hash(sealed)));
  assert.match(upload,/steps.authority.outputs.recovery_enabled == 'true' && steps.snapshot.outputs.coverage_sha256 != ''/);
  assert.match(upload,/steps.snapshot.outcome == 'failure' \|\| steps.snapshot.outputs.capture_status == 'deferred'/);
  const run=new AsyncFunction('updatePublicSnapshot','reportCaptureOutcome','OVERNIGHT_SNAPSHOT','path','fs','CAPTURE_REPAIR_SECOND',
    'encryptCaptureRecovery','process','console','matchedCoverageStop','retainCoverageStop','metadataRecovery','verifyFullRecovery',heredoc('Capture bounded public snapshots','ONEOFF'));
  for(const mode of ['matching','recovery fault','other','manual','success','write failure','no observation','seal failure','source fault']){
    const calls=[],lines=[],logs=[];
    const data=mode==='success'?{deferred:false}:mode==='other'?{...blocked,reason:'another guard'}:blocked;
    const env={GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sourceCommit,GITHUB_EVENT_NAME:mode==='manual'?'workflow_dispatch':'schedule',RUNNER_TEMP:os.tmpdir(),
      GITHUB_OUTPUT:'isolated-output',RECOVERY_PUBLIC_KEY:publicKey,SNAPSHOT_NATIVE_SOURCE_COMMIT:sourceCommit};
    const stub={stat:async file=>{
      if(file.endsWith('polytrack-recovery.ptenc'))throw Object.assign(Error(),{code:'ENOENT'});
      return {};
    },appendFile:async(file,line)=>{
      assert.equal(file,env.GITHUB_OUTPUT);if(mode==='write failure'&&line.startsWith('coverage_sha256='))throw Error('sensitive');lines.push(line);
    }};
    let token;
    const task=run(async options=>{
      token=options.overallCaptureOptions?.coverageToken;calls.push('acquire');
      if(mode==='source fault')throw Error('primary refusal');return data;
    },async observed=>{assert.equal(observed,data);calls.push('report');},{},path,stub,{},
      async ()=>{calls.push('recovery');if(mode==='recovery fault')throw Error('full checkpoint too large');return {ciphertextSha256:'f'.repeat(64)};},
      {env},{log:s=>logs.push(s)},matchedCoverageStop,async (got,result)=>{
        assert.ok(got);assert.equal(got,token);assert.equal(result,blocked);calls.push('diagnostic');
        if(mode==='seal failure')throw Error('sensitive');return mode==='no observation'?null:'e'.repeat(64);
      },metadataRecovery,verifyFullRecovery);
    if(mode==='recovery fault')await assert.rejects(task,/full checkpoint too large/);
    else if(mode==='source fault')await assert.rejects(task,/primary refusal/);
    else await task;
    const diagnostic=!['manual','success','other','source fault'].includes(mode);
    assert.deepEqual(calls,['acquire',...(diagnostic?['diagnostic']:[]),'recovery',
      ...(['recovery fault','source fault'].includes(mode)?[]:['report'])]);
    assert.deepEqual(lines,[...(diagnostic?['coverage_required=true\n']:[]),
      ...(['matching','recovery fault'].includes(mode)?['coverage_sha256='+'e'.repeat(64)+'\n']:[]),
      ...(mode==='recovery fault'?[]:['full_recovery_sha256='+'f'.repeat(64)+'\n'])]);
    assert.doesNotMatch(JSON.stringify(logs),/sensitive|capture_status|private|4503|accountId/);
  }
});

async function captureFixture(t){
  t.mock.method(globalThis,'fetch',()=>assert.fail('workflow recovery must remain offline'));
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'snapshot-recovery-workflow-')),runner=path.join(root,'runner');await fs.mkdir(runner);
  t.after(async()=>{assert.equal(path.dirname(root),os.tmpdir());await fs.rm(root,{recursive:true,force:true});});
  const staging=path.join(root,'local-reports/snapshot-staging');await fs.mkdir(staging,{recursive:true});
  await fs.writeFile(path.join(staging,'capture.json'),JSON.stringify({replay:'private-fixture-replay',sourceCommit}));
  const proof=path.join(root,'proof');await fs.mkdir(proof);await fs.writeFile(path.join(proof,'receipt.json'),'{}\n');
  const run=new AsyncFunction('updatePublicSnapshot','reportCaptureOutcome','OVERNIGHT_SNAPSHOT','path','fs','CAPTURE_REPAIR_SECOND',
    'encryptCaptureRecovery','process','console','metadataRecovery','verifyFullRecovery',heredoc('Capture bounded public snapshots','ONEOFF'));
  const sourceBinding={sourceCommit,captureSha256:'c'.repeat(64)},ledgerManifestHash='d'.repeat(64);
  return {root,runner,staging,proof,sourceBinding,ledgerManifestHash,execute:async({stage='success',mode='snapshot-native',oneOff=true,repair=false}={})=>{
    let received;
    await run(async options=>{
      received=options;assert.equal(options.verificationAuthority,mode);
      if(stage==='legacy')return {};
      if(stage==='early-gate')throw Error('injected early-gate');
      await options.captureCheckpoint({directory:staging,sourceCommit});
      if(stage==='native')throw Error('injected native');
      await options.nativePhaseOptions.proofCheckpoint({directory:proof,sourceBinding,ledgerManifestHash});
      if(stage==='strict-gate')throw Error('injected strict-gate');
      return {nativeVerification:{backendReads:0,backendWrites:0}};
    },async()=>{}, {maxJobs:10000,maxRuntimeMs:1500000,replayDocumentLimit:1000},
    {...path,resolve:value=>path.resolve(root,value)},fs,{replayDocumentLimit:1000},encryptCaptureRecovery,
    {env:{RUNNER_TEMP:runner,RECOVERY_PUBLIC_KEY:publicKey,SNAPSHOT_NATIVE_SOURCE_COMMIT:sourceCommit,VERIFICATION_AUTHORITY:mode,
      GITHUB_OUTPUT:path.join(runner,'step-output'),ONE_OFF_NATIVE:String(oneOff),REPAIR_ATTEMPT:repair?'repair-2':'repair-1'}},{log:()=>{}},metadataRecovery,verifyFullRecovery);
    return received;
  }};
}

for(const stage of ['native','strict-gate','early-gate'])test('actual keyed capture script retains decryptable exact-source ciphertext after '+stage+' failure',async t=>{
  const f=await captureFixture(t);
  await assert.rejects(f.execute({stage}),new RegExp('injected '+stage));
  const raw=await fs.readFile(path.join(f.runner,'polytrack-recovery.ptenc')),decoded=decrypt(raw);
  assert.equal(decoded.header.sourceCommit,sourceCommit);assert.equal(decoded.header.attempt,'overnight-capture');assert.equal(decoded.header.phase,stage==='early-gate'?'failure-state':'pre-native');
  assert.equal(raw.includes(Buffer.from('private-fixture-replay')),false);
  assert.equal(decoded.records[0].path,'capture.json');
  assert.deepEqual(JSON.parse(Buffer.from(decoded.records[0].data,'base64')),JSON.parse(await fs.readFile(path.join(f.staging,'capture.json'),'utf8')));
  if(stage==='strict-gate')assert.deepEqual(decrypt(await fs.readFile(path.join(f.runner,'polytrack-native-proofs.ptenc'))).header.sourceBinding,f.sourceBinding);
});

test('ordinary keyed Firestore keeps its normal replay budget and ciphertext survives a rejected push without a retry',async t=>{
  const f=await captureFixture(t),options=await f.execute({mode:'firestore',oneOff:false});
  assert.equal(Object.hasOwn(options,'replayDocumentLimit'),false);assert.equal(Object.hasOwn(options.nativePhaseOptions,'maxJobs'),false);
  const file=path.join(f.runner,'polytrack-recovery.ptenc'),before=await fs.readFile(file);let pushes=0;
  assert.throws(()=>pushPublicCapture({branch:'main',sourceCommit,run:(_cmd,args)=>{
    if(args[0]==='rev-parse')return sourceCommit;
    if(args[0]==='push'){pushes++;throw Error('mock push rejected');}
    assert(!['fetch','rebase'].includes(args[0]));
  }}),/publication deferred/);
  assert.equal(pushes,1);assert((await fs.readFile(file)).equals(before));assert.equal(decrypt(before).header.sourceCommit,sourceCommit);
});

test('ordinary keyed legacy Firestore may omit nativeVerification without failing or manufacturing proofs',async t=>{
  const f=await captureFixture(t);await f.execute({mode:'firestore',oneOff:false,stage:'legacy'});
  assert.equal(decrypt(await fs.readFile(path.join(f.runner,'polytrack-recovery.ptenc'))).header.attempt,'routine-capture');
  assert.equal(await fs.stat(path.join(f.runner,'polytrack-native-proofs.ptenc')).then(()=>true,()=>false),false);
});

test('native capture still requires its zero-backend-usage receipt',async t=>{
  const f=await captureFixture(t);await assert.rejects(f.execute({stage:'legacy'}),/Offline proof usage assertion failed/);
  assert.equal(decrypt(await fs.readFile(path.join(f.runner,'polytrack-recovery.ptenc'))).header.attempt,'overnight-capture');
});

test('repair-2 still emits its original branded ciphertext format and bounded replay limit',async t=>{
  const f=await captureFixture(t),options=await f.execute({repair:true});
  assert.equal(options.replayDocumentLimit,1000);
  const raw=await fs.readFile(path.join(f.runner,'polytrack-recovery.ptenc'));assert(raw.subarray(0,8).equals(Buffer.from('PTREC01\n')));
});

test('failure retention predicates preserve native/gate/push failures after publication',()=>{
  const expression=name=>/^        if: (.*)$/m.exec(step(name))[1];
  for(const outcome of ['success','failure']){
    const context={always:()=>true,inputs:{replacement_capture:false,repair_attempt:'repair-1'},steps:{authority:{outputs:{recovery_enabled:'true'}},snapshot:{outcome,outputs:{capture_status:outcome==='success'?'complete':'deferred'}},publication:{outcome:'failure'},recovery:{outputs:{ready:'true'}},proof_recovery:{outputs:{ready:'true'}}}};
    for(const name of ['Preserve encrypted failure checkpoint when needed','Retain encrypted recovery checkpoint','Retain encrypted private proof checkpoint'])
      assert.equal(vm.runInNewContext(expression(name),context),true);
  }
});

test('ordinary successful publication skips redundant uploads; deferred/unpublished captures and repair-2 retain them',()=>{
  const condition=name=>/^        if: (.*)$/m.exec(step(name))[1];
  const required=['Preserve encrypted failure checkpoint when needed','Locate encrypted private proof checkpoint'];
  const base={always:()=>true,inputs:{replacement_capture:false,repair_attempt:'repair-1'},
    steps:{authority:{outputs:{recovery_enabled:'true'}},snapshot:{outcome:'success',outputs:{capture_status:'complete'}},publication:{outcome:'success'}}};
  for(const name of required){
    assert.equal(vm.runInNewContext(condition(name),base),false,'ordinary successful publication');
    for(const publicationOutcome of ['failure','skipped','cancelled'])
      assert.equal(vm.runInNewContext(condition(name),{...base,steps:{...base.steps,publication:{outcome:publicationOutcome}}}),true,publicationOutcome);
    assert.equal(vm.runInNewContext(condition(name),{...base,steps:{...base.steps,snapshot:{outcome:'success',outputs:{capture_status:'deferred'}}}}),true,'deferred capture');
    assert.equal(vm.runInNewContext(condition(name),{...base,inputs:{replacement_capture:true,repair_attempt:'repair-2'}}),true,'repair-2 compatibility');
    assert.equal(vm.runInNewContext(condition(name),{...base,steps:{...base.steps,authority:{outputs:{recovery_enabled:'false'}}}}),false,'no recovery key');
    assert.equal(vm.runInNewContext(condition(name),{...base,steps:{...base.steps,snapshot:{outcome:'skipped',outputs:{}}}}),false,'no capture attempted');
  }
});

const primary=new AsyncFunction('updatePublicSnapshot','reportCaptureOutcome','OVERNIGHT_SNAPSHOT','path','fs','CAPTURE_REPAIR_SECOND',
  'encryptCaptureRecovery','process','console','matchedCoverageStop','retainCoverageStop','metadataRecovery','verifyFullRecovery',
  heredoc('Capture bounded public snapshots','ONEOFF'));
const fallback=new AsyncFunction('fs','path','encryptCaptureRecovery','process','console','metadataRecovery','verifyFullRecovery',
  heredoc('Preserve encrypted failure checkpoint when needed','RECOVERY'));

async function metadataFixture(t,{attempt='1',ledger=false}={}){
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected network'));
  const scratch=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'meta-refusal-')));
  t.after(async()=>{assert.equal(path.dirname(scratch),await fs.realpath(os.tmpdir()));await fs.rm(scratch,{recursive:true});});
  const root=path.join(scratch,'root'),runner=path.join(scratch,'runner');
  const staging=path.join(root,'local-reports/snapshot-staging'),output=path.join(runner,'output');
  const ledgerFile=path.join(staging,'export-progress.json'),file=path.join(staging,'tracks/a.json');
  const ciphertext=path.join(runner,'polytrack-metadata-refusal.ptenc');
  for(const dir of [runner,path.join(root,'public-snapshots104'),staging])await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(root,'snapshot-current.json'),'pointer');
  await fs.writeFile(path.join(root,'public-snapshots104/index.json'),'index');
  await fs.writeFile(path.join(root,'local-reports/snapshot-staging-base.json'),'{"schemaVersion":1,"generation":104}\n');
  if(ledger)await fs.writeFile(ledgerFile,JSON.stringify({schemaVersion:2,projectId:'polytrack-052',raceExport:{records:{}}}));
  const env={GITHUB_REPOSITORY:'StaticQuasar931/PolyTrack-0.6.3-Ranked',GITHUB_REF:'refs/heads/main',GITHUB_JOB:'sync',
    GITHUB_RUN_ID:'512345',GITHUB_RUN_ATTEMPT:attempt,GITHUB_WORKSPACE:root,RUNNER_TEMP:runner,GITHUB_EVENT_NAME:'schedule',
    GITHUB_OUTPUT:output,GITHUB_SHA:sourceCommit,SNAPSHOT_NATIVE_SOURCE_COMMIT:sourceCommit,VERIFICATION_AUTHORITY:'snapshot-native',
    ONE_OFF_NATIVE:'false',REPLAY_DOCUMENT_LIMIT:'100',RECOVERY_PUBLIC_KEY:publicKey};
  const row='{"stored":"private-value"}\n';
  const base={files:1,bytes:row.length,sha256:hash(JSON.stringify(['tracks/a.json',row.length,hash(row)])+'\n'),
    recipient:hash(keys.publicKey.export({type:'spki',format:'der'})),pointer:hash('pointer'),index:hash('index')};
  const proof={kind:'overall-meta-refusal-v1',document:'0.6.2_s1_release_meta/current',reads:1,readTime:'2026-12-27T17:56:43.440388Z',
    retainedIndexSha256:base.index,builtRevision:5951,dirty:true,createdAt:1793271102732,
    digest:'0a201b4add9a5aa5ebff6b51c298d5a78788f0d7375f473ec35361cdd5d3c077',
    catalogHash:'8a53aad31ccd84bcb91d9d92cdcc4cfbf32969775d623db7d419b63ec5710758'};
  const result={phase:'overall-source',deferred:true,published:false,previousPackagePreserved:true};
  const observed=new WeakMap([[result,{proof,root,sourceCommit}]]);
  const adapter=bindMetadataRecovery(base,{
    consume:r=>{const value=observed.get(r);observed.delete(r);return value;},
    matches:(index,meta,time)=>index===base.index &&
      repeatsRejectedCoverage('d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4',meta,time)
  });
  const events=[],log={log:()=>{}},transport=async o=>{
    events.push('full');assert.equal(o.phase,'failure-state');assert.equal(o.directory,staging);
    throw Error('full recovery sentinel');
  };
  const local={...path,resolve:s=>path.resolve(root,s)};
  const run=async(change=async()=>{})=>{
    await primary(async()=>{
      await fs.mkdir(path.dirname(file));await fs.writeFile(file,row);
      return (await change())??result;
    },async r=>{assert.equal(r.deferred,true);assert.equal(r.published,false);events.push('deferred');},
    {},local,fs,{},transport,{env},log,matchedCoverageStop,retainCoverageStop,adapter,verifyFullRecovery);
    const lines=(await fs.readFile(output,'utf8')).trim().split('\n');
    assert.deepEqual(lines.map(line=>line.split('=')[0]),['metadata_cipher_sha256','metadata_binding']);
    for(const line of lines)assert.match(line,/^[a-z_0-9]+=[0-9a-f]{64}$/);
    Object.assign(env,{METADATA_CIPHER_SHA256:lines[0].split('=')[1],METADATA_BINDING:lines[1].split('=')[1],
      CAPTURE_OUTCOME:'success',CAPTURE_STATUS:'deferred'});
  };
  return {env,root,staging,runner,file,ledgerFile,ciphertext,proof,result,run,events,output,adapter,
    check:()=>fallback(syncFs,local,transport,{env},log,adapter,verifyFullRecovery)};
}

for(const attempt of ['1','2'])test('actual workflow seals and revalidates only the metadata refusal, attempt '+attempt,async t=>{
  const f=await metadataFixture(t,{attempt,ledger:attempt==='2'});
  await f.run();await f.check();
  assert.deepEqual(f.events,['deferred']);
  assert.equal(await f.adapter.seal(f.result,'absent',f.env),null);
  const lines=(await fs.readFile(f.output,'utf8')).trim().split('\n');
  assert.equal(lines[2],'metadata_ready=true');assert.equal(lines.length,3);
  const raw=await fs.readFile(f.ciphertext);
  assert.equal(hash(raw),f.env.METADATA_CIPHER_SHA256);
  const {header,records}=decrypt(raw);
  assert.equal(header.phase,'failure-state');assert.equal(header.attempt,'routine-capture');
  assert.deepEqual(records.map(r=>r.path),['refusal.json']);
  const body=Buffer.from(records[0].data,'base64').toString();
  assert.doesNotMatch(body,/private-value|accountId|records|private.key|replayHash/i);
  const receipt=JSON.parse(body);
  assert.deepEqual(receipt.proof,f.proof);assert.equal(receipt.binding.run,f.env.GITHUB_RUN_ID);
  assert.equal(receipt.binding.attempt,attempt);assert.equal(receipt.authority,false);
  assert.equal(receipt.deferred,true);assert.equal(receipt.published,false);
  assert.equal(await fs.readFile(f.file,'utf8'),'{"stored":"private-value"}\n');
  assert.equal(syncFs.existsSync(path.join(f.runner,'polytrack-recovery.ptenc')),false);
});

for(const [name,change] of Object.entries({
  'copied summary':f=>({...f.result}),
  'second read':f=>{f.proof.reads=2;},
  'wrong phase':f=>{f.result.phase='snapshots';},
  'new marker':f=>{f.proof.digest='e'.repeat(64);},
  'new index':f=>{f.proof.retainedIndexSha256='b'.repeat(64);},
  'altered row':f=>fs.writeFile(f.file,'{"stored":"altered-value"}\n'),
  'extra row':f=>fs.writeFile(path.join(f.staging,'new.json'),'{}'),
  'missing row':f=>fs.unlink(f.file),
  'changed retry':f=>fs.writeFile(f.ledgerFile,'{}'),
  'lost retry':f=>fs.unlink(f.ledgerFile),
  'changed pin':f=>fs.writeFile(path.join(f.root,'snapshot-current.json'),'altered'),
  'failed seal':f=>fs.writeFile(f.ciphertext,'interrupted',{flag:'wx'}),
  'manual':f=>{f.env.GITHUB_EVENT_NAME='workflow_dispatch';}
}))test('first recovery keeps full failure semantics: '+name,async t=>{
  const f=await metadataFixture(t,{ledger:true});
  if(name==='manual')f.env.GITHUB_EVENT_NAME='workflow_dispatch';
  await assert.rejects(f.run(()=>change(f)),/full recovery sentinel/);
  assert.deepEqual(f.events,['full']);
  assert(!syncFs.existsSync(f.output));
});

for(const [name,change] of Object.entries({
  'run':f=>{f.env.GITHUB_RUN_ID='123';},
  'attempt':f=>{f.env.GITHUB_RUN_ATTEMPT='2';},
  'foreign commit':f=>{f.env.SNAPSHOT_NATIVE_SOURCE_COMMIT='e'.repeat(40);},
  'wrong recipient':f=>{f.env.RECOVERY_PUBLIC_KEY='bad';},
  'missing step binding':f=>{f.env.METADATA_BINDING='';},
  'stale output':f=>{f.env.METADATA_CIPHER_SHA256='e'.repeat(64);},
  'missing receipt':f=>fs.unlink(f.ciphertext),
  'truncated receipt':f=>fs.truncate(f.ciphertext,15),
  'new staged bytes':f=>fs.writeFile(f.file,'{"stored":"changed-value"}\n'),
  'late addition':f=>fs.writeFile(path.join(f.staging,'after.json'),'{}'),
  'truncated stage':f=>fs.unlink(f.file),
  'retry drift':f=>fs.appendFile(f.ledgerFile,' '),
  'cancelled':f=>{f.env.CAPTURE_OUTCOME='cancelled';},
  'complete':f=>{f.env.CAPTURE_STATUS='complete';}
}))test('fallback cannot trust stale or incomplete evidence: '+name,async t=>{
  const f=await metadataFixture(t,{ledger:true});await f.run();await change(f);
  await assert.rejects(f.check(),/full recovery sentinel/);
  assert.deepEqual(f.events,['deferred','full']);assert.doesNotMatch(await fs.readFile(f.output,'utf8'),/ready=true/);
});

test('metadata evidence is distinct from full recovery and never eligible to publish',()=>{
  const block=step('Retain encrypted metadata refusal only');
  assert.match(block,/steps.recovery.outputs.metadata_ready == 'true'.*steps.snapshot.outcome == 'success'.*capture_status == 'deferred'/);
  assert.match(block,/retention-days: 3/);assert.match(block,/if-no-files-found: error/);
  assert.match(block,/polytrack-metadata-refusal\.ptenc/);assert.doesNotMatch(block,/snapshot-staging|polytrack-recovery\.ptenc/);
  assert.match(step('Commit changed assignments'),/steps.snapshot.outputs.capture_status == 'complete'/);
  assert.doesNotMatch(step('Commit changed assignments'),/metadata_ready/);
});

test('neither workflow branch trusts a pre-existing interrupted full archive',async t=>{
  const f=await metadataFixture(t);
  await fs.writeFile(path.join(f.runner,'polytrack-recovery.ptenc'),'PTREC01\npartial');
  await assert.rejects(f.run(),/Missing full recovery completion receipt/);
  await assert.rejects(f.check(),/Missing full recovery completion receipt/);
  assert(!syncFs.existsSync(f.output));
});

test('fallback reuses completed ciphertext only for its digest, attempt, commit and recipient',async t=>{
  const f=await metadataFixture(t);
  await fs.writeFile(path.join(f.staging,'local.json'),'{}');
  const file=path.join(f.runner,'polytrack-recovery.ptenc');
  const sealed=await encryptCaptureRecovery({directory:f.staging,sourceCommit,attempt:'routine-capture',
    phase:'failure-state',outputFile:file,recipientPublicKey:publicKey});
  f.env.FULL_RECOVERY_SHA256=sealed.ciphertextSha256;
  await f.check();assert.equal(await fs.readFile(f.output,'utf8'),'ready=true\n');
  await fs.writeFile(f.output,'');
  for(const [key,value] of Object.entries({FULL_RECOVERY_SHA256:'e'.repeat(64),ONE_OFF_NATIVE:'true',
      SNAPSHOT_NATIVE_SOURCE_COMMIT:'f'.repeat(40),RECOVERY_PUBLIC_KEY:'invalid'})){
    const old=f.env[key];f.env[key]=value;await assert.rejects(f.check());f.env[key]=old;
  }
  await fs.truncate(file,sealed.bytes-1);
  await assert.rejects(f.check());assert.equal(await fs.readFile(f.output,'utf8'),'');
});
