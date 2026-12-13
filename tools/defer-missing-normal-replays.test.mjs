import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {encodeSnapshot} from './snapshot-package.mjs';
import {packCanonicalEntries} from './snapshot-canonical-groups.mjs';
import {deferMissingNormalReplayRows} from './defer-missing-normal-replays.mjs';
import {assertSnapshotReplayCompleteness} from './snapshot-replay-completeness.mjs';

const track='e'.repeat(64),oldId='a'.repeat(64),newId='b'.repeat(64);
const replay=deflateSync(Buffer.alloc(15)).toString('base64url'),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(accountId,uploadId,timeMs)=>({accountId,trackId:track,uploadId,timeMs,frames:timeMs,replayHash:sha(replay),runVerified:true});
const old=run(oldId,10,2000),fresh=run(newId,11,1000);
const boardPath='tracks/'+track+'.json',canonical=row=>'canonical/'+track+'/'+row.accountId+'.json',recording=row=>'recordings/'+row.uploadId+'.json';
async function fixture(t,{includeOldMedia=true,complete=true,grouped=false,compact=false}={}){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pt-missing-run-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const directory=path.join(root,'stage'),published=path.join(root,'public-snapshots92');
  const put=async (base,name,bytes)=>{const target=path.join(base,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);};
  const json=(base,name,value)=>put(base,name,JSON.stringify(value));
  await json(root,'snapshot-current.json',{currentdir:'public-snapshots92'});
  const files={},index={schemaVersion:1,generation:92,encoding:'gzip-xor-a7-v1',files};
  const original=Buffer.from(JSON.stringify(old,null,2)+'\r\n');
  const entries=[{logicalPath:canonical(old),value:old,bytes:original}];
  if(includeOldMedia){
    const value={...old,recording:replay};
    entries.push({logicalPath:recording(old),value,bytes:Buffer.from(JSON.stringify(value))});
  }
  if(grouped)index.canonicalGroupsVersion=1;
  if(compact)Object.assign(index,{compactIndexVersion:1,partial:false});
  for(const {logicalPath,bytes} of grouped?packCanonicalEntries(entries):entries){
    const blob=Buffer.from(await encodeSnapshot(bytes.toString())),hash=sha(blob);
    files[logicalPath]=compact?[hash,bytes.length]:{path:hash+'.bin',sha256:hash,decodedBytes:bytes.length};
    await put(published,hash+'.bin',blob);
  }
  await json(published,'index.json',index);
  await json(directory,'manifest.json',{tracks:{[track]:{path:boardPath,updatedAt:50,revision:1,checkedAt:60,fullCanonicalCapture:{complete:true}}}});
  await json(directory,boardPath,{trackId:track,complete,sourceComplete:complete,totalEntriesExact:true,ranksExact:true,updatedAt:50,revision:1,totalEntries:2,entries:[fresh,old]});
  return {root,directory,published,index,original,read:async name=>JSON.parse(await fs.readFile(path.join(directory,name),'utf8')),json};
}

for(const grouped of [false,true])for(const compact of [false,true])test('restores exact original evidence, omits only a missing newer row, and reranks the board, grouped='+grouped+', compact='+compact,async t=>{
  const f=await fixture(t,{grouped,compact});
  t.mock.method(globalThis,'fetch',()=>assert.fail('No Firebase requests'));
  const outcome=await deferMissingNormalReplayRows(f);
  assert.deepEqual(outcome,{restored:1,deferred:1,boards:1,backendReads:0,backendWrites:0});
  assert.deepEqual(await fs.readFile(path.join(f.directory,canonical(old))),f.original);
  const b=await f.read(boardPath);
  assert.equal(b.totalEntries,1);
  assert.equal(b.entries[0].accountId,oldId);
  assert.equal(b.entries[0].rank,1);
  assert.equal(b.entries[0].fieldSize,1);
  assert.equal((await f.read('manifest.json')).tracks[track].checkedAt,60);
  assert.deepEqual((await f.read('manifest.json')).deferredMissingNormalReplays,{rows:1,boards:1});
  assert.equal((await assertSnapshotReplayCompleteness(f.directory)).complete,true);
  assert.equal((await deferMissingNormalReplayRows(f)).deferred,0);
});

for(const grouped of [false,true])test('missing old published media is not silently removed, grouped='+grouped,async t=>{
  const f=await fixture(t,{includeOldMedia:false,grouped});
  await assert.rejects(deferMissingNormalReplayRows(f),/Exact previously published replay/);
  assert.deepEqual((await f.read(boardPath)).entries,[fresh,old]);
});

for(const [fault,pattern] of [['mixed',/canonical group/i],['unmarked',/canonical group/i],['path',/recovery record/],
    ['length',/size changed/],['hash',/payload changed/]])test('recovery rejects '+fault+' group before staging any changes',async t=>{
  const f=await fixture(t,{grouped:true}),files=f.index.files;
  const key=Object.keys(files).find(name=>name.startsWith('canonical/_groups/v1/')&&!name.endsWith('/manifest.json'));
  if(fault==='mixed')files[canonical(old)]=files[recording(old)];
  if(fault==='unmarked')delete f.index.canonicalGroupsVersion;
  if(fault==='path')files[key].path='../'+files[key].path;
  if(fault==='length')files[key].decodedBytes++;
  if(fault==='hash')await fs.appendFile(path.join(f.published,files[key].path),'x');
  await f.json(f.published,'index.json',f.index);
  await assert.rejects(deferMissingNormalReplayRows(f),pattern);
  assert.deepEqual((await f.read(boardPath)).entries,[fresh,old]);
  await assert.rejects(f.read(canonical(old)),{code:'ENOENT'});
  await assert.rejects(f.read(recording(old)),{code:'ENOENT'});
});

test('group recovery checks the original index bytes again before committing staged writes',async t=>{
  const f=await fixture(t,{grouped:true,compact:true}),readFile=fs.readFile;
  const media=path.join(f.published,f.index.files[recording(old)][0]+'.bin');
  t.mock.method(fs,'readFile',async(file,...args)=>{
    const bytes=await readFile(file,...args);
    if(file===media)await fs.appendFile(path.join(f.published,'index.json'),' ');
    return bytes;
  });
  await assert.rejects(deferMissingNormalReplayRows(f),/recovery source changed/);
  assert.deepEqual((await f.read(boardPath)).entries,[fresh,old]);
  await assert.rejects(f.read(canonical(old)),{code:'ENOENT'});
});

test('incomplete board is never promoted by deferring missing media',async t=>{
  const f=await fixture(t,{complete:false});
  await assert.rejects(deferMissingNormalReplayRows(f),/incomplete board/);
  await assert.rejects(f.read(canonical(old)),{code:'ENOENT'});
});

test('files that exist but have an invalid binding are not bypassed',async t=>{
  const f=await fixture(t);
  await f.json(f.directory,canonical(fresh),fresh);
  await f.json(f.directory,recording(fresh),{...fresh,recording:'wrong'});
  assert.equal((await deferMissingNormalReplayRows(f)).deferred,0);
  await assert.rejects(assertSnapshotReplayCompleteness(f.directory),error=>error.coverage.normal.invalid===1);
});
