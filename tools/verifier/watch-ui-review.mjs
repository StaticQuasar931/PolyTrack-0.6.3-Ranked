import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root = new URL('../../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8').replace(/\r\n?/g, '\n');
const sha = value => createHash('sha256').update(value).digest('hex');
const before = '!ghosts.length||ghosts.length>2)throw Error("Event replay context changed")';
const after = before.replace('>2', '>10');

// Only these exact source-bound additions postdate the immutable Watch UI review.
const reviewedExtensions = [
  ['d6aa485d1109661f54a82d56aa7d3ca1736bd90f22ef467ea9822b0cb58faa97',
    '550b07c9f908cdffc534fda596be45b15db1803ddbd05014c001e27ffdbbd578', 29784, 520, 640, "Candy Cane Lane"],
  ['01c22a52c55af8b7efc1a72583d8fe6220dc7800d32518be04f11f8ea565a3ca',
    'f84a3a7a5ba31a2b98befbab73ea13c86069fcee9dba17c183a2faac3da2756b', 41272, 696, 1004, "Phantom Imperium"],
  ['b001c197c264cec633dc4a88705ab0f6c1eaaba718da43e7adfe12177c7d35b5',
    'f167ae2f45818095d3950feac1632ecb9990e20226aa06d35db9fb65d9ec4582', 32830, 234, 508, "Pickle Virus"],
  ['99fe53184c661a29a6b9125af16897c54c6ce228df05b22b8f3cd504ff9e8b37',
    '9a4fbc02e4cf8416fc7fd6fc6691072b8b349be5f7f02aab5a7b2990ada6019a', 50193, 604, 604, "Uplink\u26d0Error"],
  ['b978a8ebb3d822bfcafa592234bfe65d6f09181038a07230ef9acfc17151a22f',
    'ed47c43960ef37255a30ab43fce6e44a9ad9f8c534482ca083090a3eb7a03fcd', 51029, 828, 860, "Magician's Residence"]
];

export function reviewedHistoricalGeometry(geometry) {
  const seen = new Set();
  const tracks = geometry.tracks.filter(row => {
    const expected = reviewedExtensions.find(([id]) => id === row.id);
    if (!expected) return true;
    const [, hash, parts, spanX, spanZ, displayName] = expected;
    const {id} = row;
    assert.ok(!seen.has(id), 'Duplicate reviewed geometry extension');
    seen.add(id);
    assert.deepEqual(row, {id, name: 'trusted/' + id + '.track', hash, parts, spanX, spanZ, displayName});
    return false;
  });
  const historical = {...geometry, tracks};
  assert.equal(sha(JSON.stringify(historical.tracks)),'3f56ae47e4ad30dbedc0280fbaa820d67f4dba249de411caf723a5ec0d640f99');
  return historical;
}

// Restore the historical engine in memory; never rewrite its immutable evidence.
export function reviewedWatchUiBaseline(manifest, {
  review = JSON.parse(read('docs/events/watch-limit-ui-engine-review.json')),
  bundle = read('main.bundle.js'),
  previousReviewText = read('tools/verifier/indexed-playback-review.json'),
  geometry = JSON.parse(read('tools/verifier/track-geometry.json'))
} = {}) {
  geometry=reviewedHistoricalGeometry(geometry);
  assert.equal(review.schema, 1);
  assert.equal(review.currentEngine, '7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1');
  assert.equal(review.previousEngine, '3cb2e59839b5ad85ea34d892e1f10ca7dc04f9d8cec17770fbd843673614a3a0');
  assert.equal(manifest.engineDigest, review.currentEngine);
  assert.equal(sha(JSON.stringify(manifest.files)), review.currentEngine);
  assert.equal(review.previousReview, 'tools/verifier/indexed-playback-review.json');
  assert.equal(sha(previousReviewText), review.previousReviewSha256);
  const indexed = JSON.parse(previousReviewText);
  assert.equal(indexed.currentEngine, review.previousEngine);
  assert.deepEqual(review.changedAssets, ['main.bundle.js']);
  assert.deepEqual(Object.keys(review.previousAssets), review.changedAssets);
  assert.deepEqual(Object.keys(review.currentAssets), review.changedAssets);
  assert.deepEqual(review.normalizedUiReplacement, {before, after});
  assert.equal(sha(bundle), review.currentAssets['main.bundle.js']);
  assert.equal(manifest.files['main.bundle.js'], review.currentAssets['main.bundle.js']);
  assert.equal(bundle.split(after).length, 2);
  assert.equal(bundle.split(before).length, 1);
  const previousBundle = bundle.replace(after, before);
  assert.equal(sha(previousBundle), review.previousAssets['main.bundle.js']);
  const files = {...manifest.files, ...review.previousAssets};
  assert.equal(sha(JSON.stringify(files)), review.previousEngine);
  assert.equal(sha(JSON.stringify(Object.entries(manifest.tracks).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))), review.trackPinsSha256);
  assert.equal(review.trackPinsSha256, indexed.trackPinsSha256);
  assert.equal(geometry.engineDigest, review.currentEngine);
  assert.equal(sha(JSON.stringify(geometry.tracks)), review.geometryRowsSha256);
  assert.equal(review.geometryRowsSha256, indexed.geometryRowsSha256);
  assert.equal(review.historicalBootstrapUnchanged, true);
  assert.equal(review.bootstrapId, indexed.bootstrapId);
  return {files, bundle: previousBundle, review, geometry};
}
