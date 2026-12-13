import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {encodeSnapshot} from './snapshot-package.mjs';
import {packCanonicalEntries} from './snapshot-canonical-groups.mjs';
import {buildTrackSnapshotPaging, buildBoardPageManifest} from './track-snapshot-paging.mjs';
import {readPublicationIndex} from './local-capture-publication.mjs';
import {repairSavedReplayBindings} from './repair-saved-replay-bindings.mjs';
import {loadSnapshotAuditInputs} from './verifier/snapshot-audit.mjs';
import {inspectSnapshotReadiness} from './verifier/snapshot-readiness.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const trackId = 'a'.repeat(64), directory = 'public-snapshots1';
const logical = 'tracks/' + trackId + '.json', page = 'track-pages/' + trackId + '/1.json';
const manifestPath = 'track-manifests/' + trackId + '.json', groupManifest = 'canonical/_groups/v1/manifest.json';
const recording = deflateSync(Buffer.alloc(15)).toString('base64url');

async function fixture(t, {compact = true, grouped = true, rows = 1, change = () => {}} = {}) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'snapshot-compat-'));
  t.after(() => fs.rm(temp, {recursive:true, force:true}));
  const root = path.join(temp, 'repo'), output = path.join(temp, 'out'), folder = path.join(root, directory);
  await fs.mkdir(folder, {recursive:true});
  const entries = Array.from({length:rows}, (_, i) => ({
    trackId, accountId:sha(String(i)), uploadId:i+1, frames:5000+i, timeMs:5000+i, replayHash:sha(recording),
    runVerified:false, verified:false, integrityVerified:true, verifiedState:0
  }));
  const board = {trackId, entries, complete:true, totalEntries:rows, updatedAt:10};
  const {preview, pages} = buildTrackSnapshotPaging(board);
  const manifest = buildBoardPageManifest(board, preview, true);
  const {fullBoardPath, monolithOmitted, pageCount, publishedEntries, totalEntries, sourceComplete, ranksExact} = manifest;
  const descriptor = {manifestPath, fullBoardPath, monolithOmitted, pageCount, publishedEntries, totalEntries, sourceComplete, ranksExact};
  const values = {
    'snapshot-paging.json':{schemaVersion:1, pagingVersion:1, pageSize:100, overall:null, tracks:{[trackId]:descriptor},
      omittedMonoliths:[logical], legacyMonolithCoverageComplete:false},
    [manifestPath]:manifest, ['track-previews/'+trackId+'.json']:preview,
    ['tracks/'+'b'.repeat(64)+'.json']:{trackId:'b'.repeat(64), entries:[]},
    'events/day.json':{id:'day', period:{id:'day', trackId, kind:'daily', endsAt:20}, archived:true, entries:[]},
    ['recordings/'+rows+'.json']:{...entries.at(-1), recording}
  };
  for (const p of pages) values['track-pages/'+trackId+'/'+p.pageNumber+'.json'] = p;
  for (const row of entries) values['canonical/'+trackId+'/'+row.accountId+'.json'] = {...row};
  change(values);
  const index = {schemaVersion:1, generation:1, encoding:'gzip-xor-a7-v1', files:{}};
  if (compact) Object.assign(index, {compactIndexVersion:1, partial:false});
  if (grouped) index.canonicalGroupsVersion = 1;
  const save = () => fs.writeFile(path.join(folder, 'index.json'), JSON.stringify(index));
  async function put(key, bytes) {
    const encoded = await encodeSnapshot(bytes.toString()), hash = sha(encoded);
    index.files[key] = compact ? [hash, bytes.length] : {sha256:hash, path:hash+'.bin', decodedBytes:bytes.length};
    await fs.writeFile(path.join(folder, hash+'.bin'), encoded);
  }
  const files = Object.entries(values).map(([logicalPath,value]) => ({logicalPath, value, bytes:Buffer.from(JSON.stringify(value))}));
  const packed = grouped ? packCanonicalEntries(files) : files;
  for (const file of packed) await put(file.logicalPath, file.bytes);
  await save();
  await fs.writeFile(path.join(root,'snapshot-current.json'), JSON.stringify({currentdir:directory}));
  return {root, output, folder, index, save, put, packed};
}

for (const compact of [false,true]) test('omitted track and authenticated event readiness, compact='+compact, async t => {
  const f = await fixture(t, {compact, grouped:compact});
  const audit = await loadSnapshotAuditInputs(f);
  assert.equal(audit.coverage.complete, true);
  assert.equal(audit.coverage.currentTrackFiles, 2);
  assert.equal(audit.coverage.currentTrackBindings, 1);
  assert.equal(audit.jobs[0].bindingStatus, 'current_track_bound');
  const repair = await repairSavedReplayBindings(f);
  assert.equal(repair.normalRows, 1);
  assert.equal(repair.gaps.length + repair.pendingRepairs + repair.verifiedRepairs, 0);
  for (const [name,value] of [['tools/verifier/track-geometry.json',{tracks:[]}],
    ['tools/verifier/engine-manifest.json',{tracks:{}}], ['extra-tracks/catalog.json',[]]]) {
    const file = path.join(f.root,name);
    await fs.mkdir(path.dirname(file), {recursive:true});
    await fs.writeFile(file, JSON.stringify(value));
  }
  const report = await inspectSnapshotReadiness(f);
  assert.equal(report.manifest.indexSha256, audit.manifest.indexSha256);
  assert.deepEqual(report.eventPeriods, [{id:'day', trackId, kind:'daily', archived:true, entries:0, pending:0, endsAt:20}]);
});

test('page two participates in mismatch detection and exact pending repair', async t => {
  const f = await fixture(t, {rows:101, change(values) {
    values['track-pages/'+trackId+'/2.json'].entries[0].uploadId = 200;
  }});
  const audit = await loadSnapshotAuditInputs(f);
  assert.equal(audit.coverage.currentTrackBindings, 101);
  assert.deepEqual(audit.issues.filter(x => x.kind==='current_track_canonical_mismatch').map(x=>x.source), [logical]);
  const disabled = await repairSavedReplayBindings(f);
  assert.deepEqual(disabled.gaps.map(x=>x.reason), ['pending_export_not_enabled']);
  const repair = await repairSavedReplayBindings({...f, output:f.output+'-enabled', includePendingPublicPlayback:true});
  assert.equal(repair.normalRows, 101);
  assert.equal(repair.pendingRepairs, 1);
  assert.equal(repair.verifiedRepairs, 0);
  assert.ok(repair.files.some(file => file.path==='recordings/200.json'));
});

for (const [label, change] of [
  ['missing page', v => delete v[page]],
  ['unbacked pages', v => {
    delete v[manifestPath];
    Object.assign(v['snapshot-paging.json'], {tracks:{}, omittedMonoliths:[], legacyMonolithCoverageComplete:true});
  }],
  ['mixed revision', v => v[page].updatedAt++],
  ['foreign track', v => v[manifestPath].boardMetadata.trackId = 'c'.repeat(64)],
  ['undeclared omission', v => v['snapshot-paging.json'].omittedMonoliths = []],
  ['duplicate monolith', v => v[logical] = {trackId, entries:[]}]
]) test('audit and repair reject '+label+' before output', async t => {
  const f = await fixture(t, {change});
  const invalid = /Missing indexed track page|Unbacked track page|mixed-generation|paged track identity|omitted-monolith|unexpectedly indexed/;
  await assert.rejects(loadSnapshotAuditInputs(f), invalid);
  await assert.rejects(repairSavedReplayBindings(f), invalid);
  await assert.rejects(fs.stat(f.output), {code:'ENOENT'});
});

for (const compact of [false,true]) test('release validates group membership beyond physical hashes, compact='+compact, async t => {
  const f = await fixture(t, {compact});
  const check = () => readPublicationIndex(f.root, directory);
  assert.ok((await check()).files[groupManifest].path);
  delete f.index.canonicalGroupsVersion;
  await f.save();
  await assert.rejects(check, /canonical group/);
  f.index.canonicalGroupsVersion = 1;
  const binding = f.index.files[groupManifest], length = compact ? 1 : 'decodedBytes';
  binding[length]++;
  await f.save();
  await assert.rejects(check, /canonical group/);
  binding[length]--;
  const original = f.packed.find(file => file.logicalPath===groupManifest);
  await f.put(groupManifest, Buffer.from(JSON.stringify({...original.value, memberDigest:'0'.repeat(64)})+'\n'));
  await f.save();
  await assert.rejects(check, /canonical group/);
  await f.put(groupManifest, original.bytes);
  await f.save();
  const part = f.packed.find(file => file.logicalPath.endsWith('/00000.json'));
  const item = f.index.files[part.logicalPath];
  await fs.appendFile(path.join(f.folder,compact ? item[0]+'.bin' : item.path), 'x');
  await assert.rejects(check, /hash mismatch/);
});
