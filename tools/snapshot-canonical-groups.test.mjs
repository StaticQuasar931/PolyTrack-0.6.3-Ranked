import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {gunzipSync,gzipSync} from 'node:zlib';
import {packCanonicalEntries,readCanonicalGroups} from './snapshot-canonical-groups.mjs';
import {inspectSnapshotPayloadInventory,publishSnapshot,restoreSnapshotArchive} from './snapshot-package.mjs';
import {readValidatedSnapshot,hydrateStaging} from './update-public-snapshot.mjs';
const track='1'.repeat(64);
function row(i,len=1,id=track){
  const accountId=i.toString(16).padStart(64,'0');
  const value={trackId:id,accountId,extra:'r'.repeat(len)};
  return {logicalPath:'canonical/'+id+'/'+accountId+'.json',bytes:Buffer.from(' '+JSON.stringify(value,null,2)+'\r\n'),value};
}
function unpack(entries,version=1) {
  const values=new Map(entries.map(e=>[e.logicalPath,e.bytes]));
  const files=Object.fromEntries(entries.map(e=>[e.logicalPath,{decodedBytes:e.bytes.length}]));
  return readCanonicalGroups({canonicalGroupsVersion:version,files},k=>values.get(k));
}
test('ordered, bounded groups preserve source bytes including whitespace and distinct tracks',async()=>{
  const entries=[row(2,550000),row(1,550000),row(1,9,'2'.repeat(64))];
  const packed=packCanonicalEntries(entries);
  assert.deepEqual(packed,packCanonicalEntries([...entries].reverse()));
  assert.equal(packed.length,4);
  for(const p of packed)assert(p.bytes.length<=1024*1024);
  const decoded=await unpack(packed);
  assert.equal(decoded.size,entries.length);
  for(const e of entries)assert.deepEqual(decoded.get(e.logicalPath),e.bytes);
});
test('broken groups cannot become an empty or partially hydrated board',async()=>{
  const entries=[row(1),row(2)],packed=packCanonicalEntries(entries);
  assert.throws(()=>packCanonicalEntries([entries[0],entries[0]]));
  assert.throws(()=>packCanonicalEntries([{...entries[0],bytes:entries[1].bytes}]));
  assert.throws(()=>packCanonicalEntries([row(3,1024*1024)]));
  await assert.rejects(unpack(packed,2));
  await assert.rejects(unpack(packed.slice(1)));
  await assert.rejects(unpack(packed.slice(0,1)));
  await assert.rejects(unpack([...packed,entries[0]]));
  const change=part=>[packed[0],{...packed[1],bytes:Buffer.from(JSON.stringify(part)+'\n')}];
  const rows=packed[1].value;
  for(const corrupt of [[rows[0],rows[0]],[rows[1],rows[0]],[[rows[0][0],rows[1][1]]],[[rows[0][0],rows[0][1]+' '],rows[1]]]){
    await assert.rejects(unpack(change(corrupt)));
  }
});
for(const compactFullIndex of [false,true])test('publish, no-op, hydrate, update, rollback and corrupt restore: compact='+compactFullIndex,async t=>{
  const root=await fs.mkdtemp(path.join(tmpdir(),'canonical-archive-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const stagingDirectory=path.join(root,'source'),items=[row(3),row(1),row(2)];
  const put=async item=>{
    const f=path.join(stagingDirectory,item.logicalPath);
    await fs.mkdir(path.dirname(f),{recursive:true});await fs.writeFile(f,item.bytes);
  };
  for(const item of items)await put(item);
  const params={root,stagingDirectory,compactFullIndex};
  const flat=await publishSnapshot(params);
  const first=await readValidatedSnapshot(root);
  const grouped={...params,groupCanonical:true};
  const inventory=await inspectSnapshotPayloadInventory(stagingDirectory,grouped);
  const result=await publishSnapshot(grouped);
  assert.equal(result.generation,flat.generation+1);
  const hydrated=await readValidatedSnapshot(root);
  assert.equal(hydrated.index.canonicalGroupsVersion,1);
  assert.equal(Object.keys(hydrated.index.files).length,inventory.entries);
  assert.deepEqual(hydrated.files,first.files);
  const expanded=path.join(root,'expanded');
  await hydrateStaging(root,expanded);
  for(const item of items)assert.deepEqual(await fs.readFile(path.join(expanded,item.logicalPath)),item.bytes);
  const repeat=await publishSnapshot(grouped);
  assert.equal(repeat.changed,false);
  assert.equal(repeat.contentDigest,result.contentDigest);
  await put(row(3,15));
  const changed=await publishSnapshot(grouped);
  assert.equal(changed.generation,result.generation+1);
  const rollback=path.join(root,'rollback');
  await restoreSnapshotArchive(changed.archivePath,path.join(rollback,result.directory));
  await fs.writeFile(path.join(rollback,'snapshot-current.json'),JSON.stringify({currentdir:result.directory}));
  assert.deepEqual((await readValidatedSnapshot(rollback)).files,first.files);
  const archive=JSON.parse(gunzipSync(await fs.readFile(changed.archivePath)));
  const group=Object.keys(hydrated.index.files).find(x=>x.endsWith('/00000.json'));
  const file=hydrated.index.files[group].path;
  delete archive.files[file];
  const bad=path.join(root,'bad.gz');await fs.writeFile(bad,gzipSync(JSON.stringify(archive)));
  await assert.rejects(restoreSnapshotArchive(bad,path.join(root,'rejected')),/Missing canonical/);
  assert.equal((await readValidatedSnapshot(root)).index.generation,changed.generation);
});
