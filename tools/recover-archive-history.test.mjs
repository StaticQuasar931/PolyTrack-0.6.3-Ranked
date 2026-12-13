import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {encodeSnapshot} from './snapshot-package.mjs';
import {archivedEventValues} from './recover-archive-history.mjs';

test('history recovery reads legacy, expanded and compact events without a logical-name fallback',async()=>{
  const key='events/kodub_123.json',board={archived:true,period:{id:'kodub_123'}};
  const plain=Buffer.from(JSON.stringify(board)),encoded=Buffer.from(await encodeSnapshot(board));
  const sha256=createHash('sha256').update(encoded).digest('hex'),path=sha256+'.bin';
  const files={[path]:encoded.toString('base64')},compact={compactIndexVersion:1,partial:false,files:{[key]:[sha256,plain.length]}};
  const read=(index,blobs=files)=>[...archivedEventValues({index,files:blobs})];
  const legacy={'archives/2026-12.json':plain.toString('base64')};
  assert.deepEqual(read(undefined,legacy),[board]);
  assert.deepEqual(read({files:{[key]:{path,sha256,decodedBytes:plain.length}}}),[board]);
  assert.deepEqual(read(compact),[board]);
  assert.throws(()=>read({...compact,partial:true}),/Invalid compact/);
  assert.throws(()=>read(compact,{[key]:files[path]}),/Invalid archived event binding/);
  assert.throws(()=>read(compact,{[path]:plain.toString('base64')}),/hash mismatch/);
  assert.throws(()=>read({...compact,files:{[key]:[sha256,plain.length+1]}}),/size mismatch/);
});
