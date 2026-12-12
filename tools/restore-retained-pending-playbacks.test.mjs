import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';import {deflateSync} from 'node:zlib';
import {encodeSnapshot} from './snapshot-package.mjs';import {restoreRetainedPendingPlaybacks} from './restore-retained-pending-playbacks.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'retained-pending-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const directory=path.join(root,'stage'),pub=path.join(root,'public-snapshots75');await fs.mkdir(path.join(directory,'events'),{recursive:true});await fs.mkdir(pub);const period={id:'d_fixture',trackId:'a'.repeat(64)},replay=deflateSync(Buffer.alloc(15)).toString('base64url'),row={accountId:'b'.repeat(64),runId:'c'.repeat(64),timeMs:1000,submittedAt:1,replayHash:sha(replay)},value={...row,periodId:period.id,trackId:period.trackId,frames:1000,replay,carStyle:'',pending:true,verified:false,eventRpEligible:false};await fs.writeFile(path.join(directory,'events/d_fixture.json'),JSON.stringify({period,entries:[],pendingPlaybacks:[row]}));const logical=`event-playbacks/${period.id}/${row.runId}.json`,bytes=Buffer.from(JSON.stringify(value)),encoded=await encodeSnapshot(value),digest=sha(encoded);await fs.writeFile(path.join(pub,digest+'.bin'),encoded);const index={files:{[logical]:{path:digest+'.bin',sha256:digest,decodedBytes:bytes.length}}};const indexBytes=JSON.stringify(index);await fs.writeFile(path.join(pub,'index.json'),indexBytes);await fs.writeFile(path.join(root,'snapshot-current.json'),JSON.stringify({currentdir:'public-snapshots75'}));return{root,directory,pub,logical,value,encodedFile:path.join(pub,digest+'.bin'),expectedIndexSha256:sha(indexBytes)};}
test('exact retained public playback restores locally and remains pending',async t=>{const f=await fixture(t),r=await restoreRetainedPendingPlaybacks(f);assert.equal(r.restored,1);assert.equal(r.verificationChanges,0);assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,f.logical),'utf8')),f.value);assert.equal((await restoreRetainedPendingPlaybacks(f)).restored,0)});
test('corrupted public payload or index cannot restore missing media',async t=>{const f=await fixture(t);await fs.appendFile(f.encodedFile,'x');await assert.rejects(restoreRetainedPendingPlaybacks(f),/hash mismatch/);await assert.rejects(fs.stat(path.join(f.directory,f.logical)),{code:'ENOENT'});await assert.rejects(restoreRetainedPendingPlaybacks({...f,expectedIndexSha256:'0'.repeat(64)}),/index changed/)});

async function compactFixture(t) {
 const f=await fixture(t),file=path.join(f.pub,'index.json');
 const record=JSON.parse(await fs.readFile(file,'utf8')).files[f.logical];
 const index=JSON.stringify({compactIndexVersion:1,partial:false,files:{[f.logical]:[record.sha256,record.decodedBytes]}});
 await fs.writeFile(file,index);
 return {...f,expectedIndexSha256:sha(index)};
}

test('pinned compact playback restores exactly once and stays pending',async t=>{
 const f=await compactFixture(t);
 const result=await restoreRetainedPendingPlaybacks(f);
 assert.equal(result.restored,1);assert.equal(result.verificationChanges,0);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,f.logical),'utf8')),f.value);
 assert.equal((await restoreRetainedPendingPlaybacks(f)).restored,0);
});

test('compact playback never trusts an absent pin, changed index, wrong binding or corrupt bytes',async t=>{
 const f=await compactFixture(t);
 await assert.rejects(restoreRetainedPendingPlaybacks({...f,expectedIndexSha256:null}),/Compact recovery requires a pinned index/);
 await assert.rejects(restoreRetainedPendingPlaybacks({...f,expectedIndexSha256:'0'.repeat(64)}),/index changed/);
 const boardFile=path.join(f.directory,'events/d_fixture.json'),board=JSON.parse(await fs.readFile(boardFile,'utf8'));
 board.pendingPlaybacks[0].timeMs++;
 await fs.writeFile(boardFile,JSON.stringify(board));
 await assert.rejects(restoreRetainedPendingPlaybacks(f),/binding mismatch/);
 await fs.appendFile(f.encodedFile,'tamper');
 await assert.rejects(restoreRetainedPendingPlaybacks(f),/hash mismatch/);
 await assert.rejects(fs.stat(path.join(f.directory,f.logical)),{code:'ENOENT'});
});
