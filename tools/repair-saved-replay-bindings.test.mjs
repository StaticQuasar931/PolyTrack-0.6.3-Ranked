import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {encodeSnapshot} from './snapshot-package.mjs';
import {packCanonicalEntries} from './snapshot-canonical-groups.mjs';
import {repairSavedReplayBindings} from './repair-saved-replay-bindings.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t,{priors=[],grouped=false,compact=false}={}){
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'saved-playback-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
 const root=path.join(temp,'repo'),output=path.join(temp,'out'),generation=path.join(root,'public-snapshots57');await fs.mkdir(generation,{recursive:true});
 const accountId='a'.repeat(64),trackId='b'.repeat(64),recording=deflateSync(Buffer.alloc(15)).toString('base64url');
 const replayHash=sha(recording);
 const entry={accountId,trackId,uploadId:99,frames:5000,timeMs:5000,replayHash,runVerified:false,integrityVerified:true,verified:false,verifiedState:0,ownerUid:'never export'};
 const payloads={['tracks/'+trackId+'.json']:{trackId,updatedAt:10,entries:[entry]},'recordings/12.json':{accountId,trackId,frames:5000,replayHash,recording,verifiedState:1,carStyle:''}};
 const index={generation:57,encoding:'gzip-xor-a7-v1',files:{}};
 for(const prior of priors){
  const row={accountId,trackId,replayHash,frames:entry.frames,timeMs:entry.timeMs,uploadId:entry.uploadId,...prior};
  payloads['canonical/'+row.trackId+'/'+row.accountId+'.json']=row;
 }
 if(grouped)Object.assign(index,{schemaVersion:1,canonicalGroupsVersion:1});
 if(compact)Object.assign(index,{compactIndexVersion:1,partial:false});
 const entries=Object.entries(payloads).map(([logicalPath,value])=>({logicalPath,value,bytes:Buffer.from(JSON.stringify(value))}));
 for(const {logicalPath,bytes} of grouped?packCanonicalEntries(entries):entries){
  const encoded=await encodeSnapshot(bytes.toString()),hash=sha(encoded);
  index.files[logicalPath]=compact?[hash,bytes.length]:{path:hash+'.bin',sha256:hash,decodedBytes:bytes.length};
  await fs.writeFile(path.join(generation,hash+'.bin'),encoded);
 }
 const indexBytes=Buffer.from(JSON.stringify(index));
 await fs.writeFile(path.join(generation,'index.json'),indexBytes);await fs.writeFile(path.join(root,'snapshot-current.json'),JSON.stringify({currentdir:'public-snapshots57'}));
 return {root,output,generation,accountId,trackId,index,indexBytes};
}

test('offline saved-byte repair is exact-bound, pending-only and never touches source',async t=>{
 const {root,output,generation,accountId,trackId}=await fixture(t);
 const manifest=await repairSavedReplayBindings({root,output,includePendingPublicPlayback:true});
 assert.equal(manifest.pendingRepairs,1);assert.equal(manifest.verificationAttempts,0);assert.equal(manifest.networkRequests,0);
 const canonical=JSON.parse(await fs.readFile(path.join(output,`canonical/${trackId}/${accountId}.json`)));
 assert.equal(canonical.verified,false);assert.equal(canonical.verifiedState,0);assert.equal(canonical.ownerUid,undefined);assert.equal(canonical.eventRpEligible,false);
 await assert.rejects(fs.stat(path.join(generation,'canonical')),{code:'ENOENT'});
 await assert.rejects(repairSavedReplayBindings({root,output:path.join(root,'forbidden')}),/outside source/);
});

for(const grouped of [false,true])for(const compact of [false,true])test('exact canonical needs no repair, grouped='+grouped+', compact='+compact,async t=>{
 const f=await fixture(t,{priors:[{}],grouped,compact});
 const report=await repairSavedReplayBindings({...f,includePendingPublicPlayback:true});
 assert.equal(report.indexSha256,sha(f.indexBytes));
 assert.equal(report.normalRows,1);assert.deepEqual(report.gaps,[]);
 assert.equal(report.pendingRepairs,0);assert.equal(report.verifiedRepairs,0);
 assert.deepEqual(await fs.readdir(f.output),['repair-manifest.json']);
});

test('grouped lookalikes do not suppress exact repair or override the pending gate',async t=>{
 const f=await fixture(t,{grouped:true,compact:true,priors:[{accountId:'c'.repeat(64)},{trackId:'d'.repeat(64)},{uploadId:55}]});
 const skipped=await repairSavedReplayBindings(f);
 assert.equal(skipped.gaps[0].reason,'pending_export_not_enabled');
 const output=f.output+'-enabled',report=await repairSavedReplayBindings({...f,output,includePendingPublicPlayback:true});
 assert.equal(report.pendingRepairs,1);
 const row=JSON.parse(await fs.readFile(path.join(output,'canonical',f.trackId,f.accountId+'.json')));
 assert.equal(row.trackId,f.trackId);assert.equal(row.accountId,f.accountId);assert.equal(row.uploadId,99);
 assert.equal(row.verified,false);assert.equal(row.ownerUid,undefined);
});

test('damaged grouped source never falls back to saved playback repair',async t=>{
 const f=await fixture(t,{grouped:true,priors:[{}]});
 const key=Object.keys(f.index.files).find(name=>name.startsWith('canonical/_groups/v1/')&&!name.endsWith('/manifest.json'));
 await fs.appendFile(path.join(f.generation,f.index.files[key].path),'x');
 await assert.rejects(repairSavedReplayBindings({...f,includePendingPublicPlayback:true}),/Asset hash mismatch/);
 await assert.rejects(fs.stat(f.output),{code:'ENOENT'});
});
