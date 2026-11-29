import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const hex=/^[a-f0-9]{64}$/;
export const exactScopeDigest=({keys,sourceSha256,ledgerHash,engineDigest,captureSha256})=>
  createHash('sha256').update(JSON.stringify([sourceSha256,ledgerHash,engineDigest,captureSha256,keys])).digest('hex');

// The caller must first prove the whole published track inventory. Narrowing
// dispatch is never a way to authorize a narrow publication or omit controls.
export function selectExactPrivateTargets({scope,inventory,keyOf,pins,completed=new Set(),assigned=new Set(),maxJobs}) {
  const {keys,digest,sourceSha256,ledgerHash,engineDigest,captureSha256}=scope;
  assert.ok(Array.isArray(keys)&&keys.length>0&&keys.length<=128&&keys.length<=maxJobs&&
    new Set(keys).size===keys.length&&keys.every(key=>hex.test(key)),'invalid exact replay scope');
  assert.ok(hex.test(sourceSha256)&&hex.test(ledgerHash)&&hex.test(engineDigest)&&hex.test(captureSha256),'invalid scope pins');
  assert.equal(digest,exactScopeDigest(scope),'exact replay scope digest mismatch');
  assert.deepEqual({sourceSha256,ledgerHash,engineDigest,captureSha256},pins,'exact replay source changed');
  const selected=new Map();
  for(const job of inventory){
    const key=keyOf(job);
    assert.ok(!selected.has(key),'duplicate live replay key');
    selected.set(key,job);
  }
  for(const key of keys) {
    assert.ok(!completed.has(key)&&!assigned.has(key),'replay is already completed or assigned');
    assert.ok(selected.has(key),'replay has no exact input in the validated track inventory');
  }
  const wanted=new Set(keys);
  return inventory.filter(job=>wanted.has(keyOf(job)));
}

export function proofOnlyPrivateCompile() {
  throw Error('Exact replay shard cannot compile or publish; merge and revalidate its proof ledger separately');
}
