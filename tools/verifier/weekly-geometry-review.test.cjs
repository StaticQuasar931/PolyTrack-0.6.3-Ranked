'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const geometry = require('./track-geometry.json');
const {verifierFingerprint} = require('./verify.cjs');
const root = path.resolve(__dirname, '../..');
const previous = 'c4afb33f1a05816cfd54cd45a19094925f75a10daa393bc9945fcc31e1708375';
const added = [
  'd6aa485d1109661f54a82d56aa7d3ca1736bd90f22ef467ea9822b0cb58faa97',
  '01c22a52c55af8b7efc1a72583d8fe6220dc7800d32518be04f11f8ea565a3ca',
  'b001c197c264cec633dc4a88705ab0f6c1eaaba718da43e7adfe12177c7d35b5'
];

// Exercise the production policy builder, not just the raw geometry predicate.
// These in-memory input shapes do not generate any ledger entry or verdict.
test('weekly geometry pins cannot be borrowed across courses or inherited from an older verifier', async () => {
  const {buildNativeVerificationPolicy} = await import('../native-verification-policy.mjs');
  const build = entries => buildNativeVerificationPolicy({root, entries});
  const samples = added.map(id => {
    const row = geometry.tracks.find(t => t.id === id);
    assert.equal(row.name, 'trusted/' + id + '.track');
    const {parts, spanX, spanZ} = row;
    return {binding:{trackId:id}, witnesses:[{
      engineDigest:geometry.engineDigest, verifierFingerprint,
      verifierVersion:'polytrack-native-bounded-v1', trackContentHash:row.hash,
      geometryPolicy:'reviewed-pinned', trackGeometry:{parts, spanX, spanZ}
    }]};
  });
  for (const [i, entry] of samples.entries()) {
    const id = added[i], [witness] = entry.witnesses;
    const other = samples[(i+1)%samples.length].witnesses[0];
    const withChange = patch => ({binding:entry.binding, witnesses:[{...witness, ...patch}]});
    const policy = build([entry]);
    assert.equal(policy.trackContentHashes[id], witness.trackContentHash);
    assert.deepEqual(policy.trackGeometries[id], {
      geometryPolicy:'reviewed-pinned', trackGeometry:witness.trackGeometry
    });
    assert.equal(build([withChange({verifierFingerprint:previous})]).trackContentHashes[id], undefined);
    const prior = build([withChange({verifierFingerprint:'c388431995ea5bea893c6042aab7bcec5c9d0ea4a10954e37b02e70c0e0a487d'})]);
    assert.equal(prior.trackContentHashes[id], id === 'd6aa485d1109661f54a82d56aa7d3ca1736bd90f22ef467ea9822b0cb58faa97' ? undefined : witness.trackContentHash);
    assert.equal(build([withChange({engineDigest:'f'.repeat(64)})]).trackContentHashes[id], undefined);
    assert.throws(() => build([withChange({trackContentHash:other.trackContentHash})]), /independent asset pin/);
    assert.throws(() => build([withChange({trackGeometry:other.trackGeometry})]), /geometry policy mismatch/);
    assert.throws(() => build([withChange({geometryPolicy:'default'})]), /geometry policy mismatch/);
  }
});
