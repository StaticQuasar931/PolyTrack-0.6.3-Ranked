import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {buildOfflineOverall,compactOverallDefaults} from './offline-overall.mjs';
import {computeOverall, rankTrustedTrackEntries, packPlannerResults, sanitizeProfileCosmetics} from '../workers/ranked/src/index.js';
import {decodeProjectionResults, decodeOverallProjectionBundle, readOverallProjectionBundle} from './overall-projection-bundle.mjs';
import {createPublicSnapshotReader} from './public-snapshot-client.mjs';
import {authenticatedOverallTrackBackup, publicTrackBackup} from './public-snapshot-backup.mjs';

const ids = ['5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038',
  '7eac4fee1111152cfba4d3737410264ca0f22c7f5a2211e79f0099589b8b48c0',
  '148826aa16ffaa23dbc453b32cff05e025ddbce1773fc7733cc13d218926515a'];
const meta = {algorithmVersion: 'participation-v8-s1', schemaVersion: 6, sourceRevision: 10, builtRevision: 10, updatedAt: 1000};
function fixture() {
  const tracks = ids.map(trackId => ({...meta, trackId, complete: true, totalEntries: 5,
    entries: rankTrustedTrackEntries(Array.from({length: 5}, (_, i) => ({accountId: String(i + 1).repeat(64), trackId,
      timeMs: 10000 + i * 1000, pbAt: 100, pbCount: 2, totalPlaytimeMs: 500, accountCreatedAt: 10,
      name: 'Racer ' + i, runVerified: true, integrityVerified: true})), trackId)}));
  const entries = computeOverall(tracks);
  for (const row of entries) {row.rankSince = 900; row.movementAt = 0;}
  return {tracks, previousOverall: {...meta, entries, complete: true, totalEntries: entries.length,
    trackSummaries: [], trackCatalog: tracks.map(b => ({trackId: b.trackId, updatedAt: b.updatedAt}))}, expectedTrackIds: ids, now: 2000};
}
const overall = result => result.files.get('overall.json');

function newcomerFixture() {
  const args = fixture();
  const id = args.previousOverall.entries.pop().userId;
  args.previousOverall.totalEntries--;
  const prior = args.previousOverall.entries[0];
  prior.badges = {betaTester:true};
  prior.profileCosmetics = {version:7, badge:'community'};
  for (const board of args.tracks) {
    Object.assign(board.entries.find(row => row.accountId === id), {
      name:'PB name', countryCode:'US', carStyle:'pb-paint', profileCosmetics:{version:7, badge:'community'}
    });
  }
  const saved = {accountId:id, identityUpdatedAt:150, name:'Saved name', countryCode:'ca',
    carStyle:'saved-paint', pbCount:7, totalPlaytimeMs:300};
  const newcomerIdentities = new Map([[id, saved], [prior.userId, {...saved, accountId:prior.userId}]]);
  return {args, id, saved, newcomerIdentities};
}

test('newcomer display only: authenticated newer identity, monotonic counters and unchanged scores', async () => {
  const {args, id, saved, newcomerIdentities} = newcomerFixture();
  const before = structuredClone({args, newcomerIdentities});
  const plain = await buildOfflineOverall(args);
  const patched = await buildOfflineOverall({...args, newcomerIdentities});
  const expected = structuredClone(overall(plain));
  const row = expected.entries.find(r => r.userId === id);
  assert.equal(row.profileCosmetics.badge, 'community');
  Object.assign(row, {name:saved.name, countryCode:saved.countryCode, carStyle:saved.carStyle,
    identityUpdatedAt:150, pbCount:7});
  assert.equal(row.totalPlaytimeMs, 500);
  assert.deepEqual(overall(patched), expected);
  assert.deepEqual({args, newcomerIdentities}, before);
  for (const file of ['overall-results.json', 'projection-source.json'])
    assert.deepEqual(patched.files.get(file), plain.files.get(file));
  assert.notEqual(patched.calculation.artifactHashes['overall.json'], plain.calculation.artifactHashes['overall.json']);
});

test('counter floors survive a newcomer becoming a returning racer and a forced rebuild', async () => {
  const {args, id, saved, newcomerIdentities} = newcomerFixture();
  saved.totalPlaytimeMs = 1200;
  const first = await buildOfflineOverall({...args, newcomerIdentities});
  const previousOverall = overall(first);
  const controls = structuredClone(previousOverall);
  const tracks = structuredClone(args.tracks);
  const row = track => track.entries.find(r => r.accountId === id);
  row(tracks[0]).totalPlaytimeMs = 1500;
  const next = {...args, tracks, previousOverall, previousCalculation:first.calculation, previousFiles:first.files, now:3000};
  const rebuilt = await buildOfflineOverall(next);
  assert.equal(rebuilt.report.unchanged, false);
  const racer = result => overall(result).entries.find(r => r.userId === id);
  assert.deepEqual([racer(rebuilt).pbCount, racer(rebuilt).totalPlaytimeMs], [7,1500]);
  assert.deepEqual(previousOverall, controls);
  const again = await buildOfflineOverall({...next, previousOverall:overall(rebuilt),
    previousCalculation:rebuilt.calculation, previousFiles:rebuilt.files, now:4000});
  assert.equal(again.report.unchanged, true);
  assert.deepEqual(again.files, rebuilt.files);
  row(tracks[1]).pbCount = 9;
  row(tracks[0]).totalPlaytimeMs = 0;
  const last = await buildOfflineOverall({...next, previousOverall:overall(rebuilt), now:5000});
  assert.deepEqual([racer(last).pbCount, racer(last).totalPlaytimeMs], [9,1500]);
});

test('counter floors bind the input receipt, not scores, planner results or display names', async () => {
  const args = fixture();
  const [a,b] = args.previousOverall.entries;
  a.name = b.name = 'Racer';
  delete b.pbCount;
  delete b.totalPlaytimeMs;
  const plain = await buildOfflineOverall(args);
  Object.assign(a, {pbCount:88, totalPlaytimeMs:1234567, ownerUid:'PRIVATE'});
  const fixed = await buildOfflineOverall({...args, previousCalculation:plain.calculation});
  assert.notEqual(fixed.calculation.inputDigest, plain.calculation.inputDigest);
  assert.equal(fixed.report.unchanged, false);
  const expected = structuredClone(overall(plain).entries);
  Object.assign(expected.find(r => r.userId === a.userId), {pbCount:88, totalPlaytimeMs:1234567});
  assert.deepEqual(overall(fixed).entries, expected);
  const control = await buildOfflineOverall(args);
  for (const k of ['projection-source.json','overall-results.json'])
    assert.deepEqual(control.files.get(k), plain.files.get(k));
});

test('counter floors reject conflicting account bindings and malformed baseline counters', async () => {
  for (const change of [{accountId:'a'.repeat(64)}, {userId:['1'.repeat(64)]}, {pbCount:-1}, {pbCount:'75'},
    {totalPlaytimeMs:1.5}, {totalPlaytimeMs:Number.MAX_SAFE_INTEGER+1}]) {
    const args = fixture();
    Object.assign(args.previousOverall.entries[0], change);
    await assert.rejects(buildOfflineOverall(args), /^Error: Invalid baseline row metadata$/);
  }
  for (const accountId of ['', null, 'a'.repeat(64)]) {
    const args = fixture();
    const track = args.tracks[0].entries[0];
    Object.assign(track, {userId:track.accountId, accountId, pbCount:99});
    await assert.rejects(buildOfflineOverall(args), /^Error: Invalid track row metadata$/);
  }
});

test('newcomer input cannot override a tie, a newer PB or a newer track profile', async () => {
  for (const [savedAt, trackAt] of [[100,0], [99,0], [150,150], [150,151]]) {
    const {args, id, saved, newcomerIdentities} = newcomerFixture();
    saved.identityUpdatedAt = savedAt;
    for (const board of args.tracks) board.entries.find(r => r.accountId === id).identityUpdatedAt = trackAt;
    const base = await buildOfflineOverall(args);
    const result = await buildOfflineOverall({...args, newcomerIdentities});
    assert.deepEqual(result.files, base.files);
  }
});

test('newcomer hashes are deterministic, invalidate changed inputs and preserve exact bound reuse', async () => {
  const {args, saved, newcomerIdentities} = newcomerFixture();
  const base = await buildOfflineOverall(args);
  assert.deepEqual(await buildOfflineOverall({...args, newcomerIdentities:new Map()}), base);
  const options = {...args, newcomerIdentities, compactDefaultCosmetics:true};
  const first = await buildOfflineOverall(options);
  for (const key of ['inputDigest', 'sourceDigest']) assert.notEqual(first.calculation[key], base.calculation[key]);
  const reverse = new Map([...newcomerIdentities].reverse());
  const retry = await buildOfflineOverall({...options, newcomerIdentities:reverse, now:3000,
    previousOverall:overall(first), previousFiles:first.files, previousCalculation:first.calculation});
  assert.equal(retry.report.unchanged, true);
  assert.deepEqual(retry.files, first.files);
  assert.deepEqual(retry.calculation, first.calculation);
  saved.name = 'Different name';
  const changed = await buildOfflineOverall({...options, previousCalculation:first.calculation, now:3000});
  assert.equal(changed.report.unchanged, false);
  for (const key of ['inputDigest', 'sourceDigest']) assert.notEqual(first.calculation[key], changed.calculation[key]);
  assert.ok(changed.calculation.revision > first.calculation.revision);
  assert.equal(overall(changed).entries.find(row => row.userId === saved.accountId).name, saved.name);
});

test('newcomer input rejects unsafe keys, conflicting bindings, malformed data and authority fields', async () => {
  const {args, id, saved} = newcomerFixture();
  for (const input of [null, {}, [], new Map([['invalid', saved]])])
    await assert.rejects(buildOfflineOverall({...args, newcomerIdentities:input}), /Invalid newcomer identity/);
  for (const extra of [{accountId:'a'.repeat(64)}, {identityUpdatedAt:2001}, {identityUpdatedAt:0},
    {name:''}, {countryCode:'bad'}, {carStyle:'unsafe!'}, {carId:1}, {carColors:'x'.repeat(65)},
    {pbCount:-1}, {totalPlaytimeMs:0.5}, {rank:1}, {badges:{}}, {profileCosmetics:{}},
    {workshopStyle:'override'}, {cosmeticUnlocks:[]}, {ownerUid:'private'}, {localPending:true}]) {
    const newcomerIdentities = new Map([[id, {...saved, ...extra}]]);
    await assert.rejects(buildOfflineOverall({...args, newcomerIdentities}), /^Error: Invalid newcomer identity record$/);
  }
});

test('compact only explicit default styles; never change custom, absent or future styles',async()=>{
 const full=sanitizeProfileCosmetics({});
 const rows=[{profileCosmetics:full},{profileCosmetics:{...full,badge:'community'}},
   {profileCosmetics:{...full,accent:'blue'}},{profileCosmetics:{...full,version:8}},
   {profileCosmetics:{...full,newOption:'none'}},{profileCosmetics:null},{}];
 const short=compactOverallDefaults(rows);
 assert.deepEqual(short.slice(1),rows.slice(1));
 assert.deepEqual(sanitizeProfileCosmetics(short[0].profileCosmetics),full);
 assert.notDeepEqual(short[0],rows[0]);
 assert.deepEqual(compactOverallDefaults(short),short);
 assert.equal(short[0].profileCosmetics.badge,'auto');
 assert.equal(short[0].profileCosmetics.version,7);
 const args=fixture();
 args.previousOverall.entries[0].profileCosmetics=rows[1].profileCosmetics;
 const base=await buildOfflineOverall(args);
 const smaller=await buildOfflineOverall({...args,compactDefaultCosmetics:true});
 const expand=v=>v.entries.map(r=>({...r,profileCosmetics:sanitizeProfileCosmetics(r.profileCosmetics)}));
 assert.deepEqual(expand(overall(base)),expand(overall(smaller)));
 assert.deepEqual(overall(smaller).entries[0].profileCosmetics,overall(base).entries[0].profileCosmetics);
 for(const k of ['overall-results.json','projection-source.json'])assert.deepEqual(smaller.files.get(k),base.files.get(k));
 const retry=await buildOfflineOverall({...args,now:3000,previousOverall:overall(smaller),
  previousCalculation:smaller.calculation,previousFiles:smaller.files,compactDefaultCosmetics:true});
 assert.deepEqual(retry.files,smaller.files);
 await assert.rejects(buildOfflineOverall({...args,compactDefaultCosmetics:'true'}),/Invalid Overall cosmetic/);
});

test('555 exact boards survive offline scoring and both projection encodings',async()=>{
 const f=fixture(),seed=f.tracks[0];
 for(let i=f.tracks.length;i<555;i++){
   const trackId=(10000+i).toString(16).padStart(64,'0');
   const entries=rankTrustedTrackEntries(seed.entries.map(row=>({...row,trackId})),trackId);
   f.tracks.push({...seed,trackId,entries});
 }
 f.expectedTrackIds=f.tracks.map(row=>row.trackId);
 const result=await buildOfflineOverall(f),rankings=overall(result);
 assert.equal(rankings.trackCatalog.length,555);
 assert.equal(result.report.sourceRows,2775);
 const bundle=result.files.get('projection-source.json'),results=result.files.get('overall-results.json');
 const decoded=decodeOverallProjectionBundle(bundle,{overall:rankings,generation:'test-snapshot'});
 assert.equal(decoded.length,555);
 assert.equal((await decodeProjectionResults(results)).resultBoardCount,555);
 assert.equal(new Set(decoded.map(row=>row.trackId)).size,555);
});


test('materialized authenticated pagination reaches the offline scorer with exact counts', async () => {
  const f = populationFixture(501), expected = await buildOfflineOverall(f);
  const board = f.tracks[0];
  Object.assign(board, {complete: false, sourceComplete: true, totalEntriesExact: true,
    pagination: {version: 1, generation: 'a'.repeat(64), pageSize: 100, pageCount: 6, totalEntries: 501, complete: true}});
  await assert.rejects(buildOfflineOverall(f), /complete-false/, 'the scorer must not silently relax completeness');
  f.tracks[0] = authenticatedOverallTrackBackup(board, board.trackId);
  const actual = await buildOfflineOverall(f);
  assert.deepEqual(actual.files, expected.files);
  assert.equal(actual.report.sourceRows, 501);
});

test('inexact public counts and ranks survive projection and still fail closed', async () => {
  for (const key of ['totalEntriesExact', 'ranksExact']) {
    const f = fixture();
    f.tracks[0][key] = false;
    f.tracks[0] = publicTrackBackup(f.tracks[0], f.tracks[0].trackId);
    await assert.rejects(buildOfflineOverall(f), error => {
      assert.equal(error.diagnostic.trackId, ids[0]);
      assert.equal(error.diagnostic[key], false);
      return true;
    });
  }
});

test('incomplete track errors identify the track, counts and exact failed conditions without row data', async () => {
  const cases = [
    [b => {b.complete = false;}, 'complete-false'],
    [b => {b.sourceComplete = false;}, 'source-complete-false'],
    [b => {b.totalEntries++;}, 'total-entries-mismatch'],
    [b => {b.entries = null;}, 'invalid-entries'],
    [b => {b.pagination = {complete: false, totalEntries: 5};}, 'pagination-incomplete'],
    [b => {b.pagination = {complete: true, totalEntries: 6};}, 'pagination-total-mismatch'],
    [b => {b.entries = new Array(10001); b.totalEntries = 10001;}, 'track-row-limit']
  ];
  for (const [change, reason] of cases) {
    const f = fixture(), board = f.tracks[1];
    board.ownerUid = 'PRIVATE_SENTINEL'; board.entries[0].name = 'PRIVATE_SENTINEL'; change(board);
    await assert.rejects(buildOfflineOverall(f), error => {
      assert.equal(error.code, 'OFFLINE_TRACK_BOARD_INVALID');
      assert.equal(error.diagnostic.trackId, ids[1]);
      assert.equal(error.diagnostic.totalRowsBefore, 5);
      assert.equal(error.diagnostic.entryCount, board.entries?.length ?? null);
      assert.equal(error.diagnostic.totalEntries, board.totalEntries);
      assert.ok(error.diagnostic.reasons.includes(reason));
      assert.match(error.message, new RegExp(ids[1]));
      assert.doesNotMatch(error.message, /PRIVATE_SENTINEL/);
      return true;
    });
  }
});

test('aggregate row budget remains fail closed and reports the exact crossing track', async () => {
  const f = fixture();
  f.tracks = Array.from({length: 11}, (_, index) => {
    const trackId = (80000 + index).toString(16).padStart(64, '0');
    const entries = rankTrustedTrackEntries(Array.from({length: index < 10 ? 10000 : 1}, (_, i) => ({
      accountId: (i + 1).toString(16).padStart(64, '0'), trackId, timeMs: 10000 + i,
      runVerified: true, integrityVerified: true
    })), trackId);
    return {...meta, trackId, complete: true, totalEntries: entries.length, entries};
  });
  f.expectedTrackIds = f.tracks.map(b => b.trackId);
  f.previousOverall.trackCatalog = f.tracks.map(b => ({trackId: b.trackId, updatedAt: b.updatedAt}));
  await assert.rejects(buildOfflineOverall(f), error => {
    assert.equal(error.code, 'OFFLINE_TRACK_BOARD_INVALID');
    assert.equal(error.diagnostic.trackId, f.tracks[10].trackId);
    assert.deepEqual(error.diagnostic.reasons, ['aggregate-row-limit']);
    assert.equal(error.diagnostic.totalRowsBefore, 100000);
    assert.equal(error.diagnostic.totalRowsIncludingTrack, 100001);
    return true;
  });
});

test('authoritative scores, qualification, medals, planner encoding and projection bindings agree', async () => {
  const f = fixture(), result = await buildOfflineOverall(f);
  const expected = computeOverall(f.tracks, f.previousOverall.entries, new Set(), {includePlannerResults: true});
  for (const [i, row] of overall(result).entries.entries()) {
    for (const key of ['score', 'rank', 'raceCount', 'skillCost', 'coverageCost', 'consistencyCost', 'weightedTracks', 'medals', 'provisional']) assert.deepEqual(row[key], expected[i][key], key);
  }
  const packed = await packPlannerResults(expected, overall(result), {boardCount: 3, boardLimit: 500, boardLimitReached: false});
  assert.equal(result.files.get('overall-results.json').resultBundle, packed.resultBundle);
  assert.deepEqual((await decodeProjectionResults(result.files.get('overall-results.json'))).entries, (await decodeProjectionResults(packed)).entries);
  const boards = decodeOverallProjectionBundle(result.files.get('projection-source.json'), {overall: overall(result)});
  assert.equal(boards.length, 3); assert.equal(overall(result).complete, true);
  assert.equal(overall(result).ranksExact, true); assert.equal(overall(result).catalogComplete, true);
  assert.equal(result.report.source, 'snapshot-computed-overall'); assert.equal(result.report.firestorePublished, false);
});

test('unverified, changed and held runs never score or become projection verification evidence', async () => {
  for (const change of [row => {row.runVerified = false;}, row => {row.integrityVerified = false;},
    row => {row.verificationStatus = 'changed';}, row => {row.validationState = 'held';}, row => {row.unranked = true;}]) {
    const f = fixture(); for (const board of f.tracks) change(board.entries[0]);
    const result = await buildOfflineOverall(f);
    assert.equal(overall(result).entries.some(r => r.userId === '1'.repeat(64)), false);
    assert.ok(result.files.get('projection-source.json').boards.every(b => b[4].every(r => r[0] !== '1'.repeat(64))));
    assert.equal(result.report.trustedRows, 12);
  }
});

test('missing known tracks, duplicates, incomplete boards and invalid row/source metadata fail closed', async () => {
  const mutations = [f => f.tracks.pop(), f => {f.expectedTrackIds = ids.slice(0, 2); f.tracks.pop();},
    f => {f.tracks[1] = f.tracks[0];}, f => {f.tracks[0].complete = false;},
    f => {f.tracks[0].sourceComplete = false;}, f => {f.tracks[0].totalEntries++;},
    f => {f.tracks[0].sourceRevision = 0;}, f => {f.tracks[0].builtRevision++;},
    f => {f.tracks[0].entries[0].trackId = ids[1];}, f => {f.tracks[0].entries[1].accountId = f.tracks[0].entries[0].accountId;},
    f => {f.tracks[0].entries[0].pbAt = -1;}, f => {f.tracks[0].entries[0].timeMs = 36000001;},
    f => {f.tracks[0].entries[0].weight = Infinity;}, f => {f.tracks[0].entries[0].rank = 999;},
    f => {f.tracks[0].entries[0].rank = 2;}, f => {f.tracks[0].entries[0].weight += 0.001;},
    f => {f.tracks[0].entries = new Array(10001); f.tracks[0].totalEntries = 10001;},
    f => {f.tracks[0].entries[0].runVerified = 'true';}, f => {f.previousOverall.builtRevision++;},
    f => {f.expectedTrackIds = Array(501).fill(ids[0]);}, f => {f.now = 0;}];
  for (const mutate of mutations) {const f = fixture(); mutate(f); await assert.rejects(buildOfflineOverall(f));}
});

test('stable input digest and complete outputs have no clock or capture-metadata churn', async () => {
  const f = fixture(), first = await buildOfflineOverall(f);
  f.now = 999999; f.previousCalculation = first.calculation;
  f.tracks.reverse(); for (const b of f.tracks) {b.entries.reverse(); b._snapshotCapturedAt = 88888; b.ownerUid = 'PRIVATE';}
  const second = await buildOfflineOverall(f);
  assert.deepEqual(second.calculation, first.calculation); assert.deepEqual(second.files, first.files);
  assert.equal(second.report.unchanged, true);
});

test('a bound calculated baseline reuses exact outputs without treating its revision as a backend read', async () => {
  const f=fixture(), first=await buildOfflineOverall(f);
  const next={...f,previousOverall:first.files.get('overall.json'),previousCalculation:first.calculation,
    previousFiles:first.files,now:999999};
  const second=await buildOfflineOverall(next);
  assert.deepEqual(second.calculation,first.calculation);
  assert.deepEqual(second.files,first.files);
  assert.equal(second.report.unchanged,true);
  assert.equal(second.report.backendRevision,first.calculation.backendRevision);
  second.files.get('overall.json').entries[0].name='Changed returned copy';
  assert.notEqual(first.files.get('overall.json').entries[0].name,'Changed returned copy');
});

test('calculated-baseline reuse never bypasses source changes, identities or companion hashes', async () => {
  for(const kind of ['source','identity','companion']){
    const f=fixture(),first=await buildOfflineOverall(f);
    const next={...f,previousOverall:structuredClone(first.files.get('overall.json')),previousCalculation:first.calculation,
      previousFiles:structuredClone(first.files),now:999999};
    if(kind==='source'){
      const board=next.tracks[0];board.updatedAt++;board.sourceRevision++;if(board.revision!==undefined)board.revision=board.sourceRevision;
      if(board.builtRevision!==undefined)board.builtRevision=board.sourceRevision;
    }else if(kind==='identity')next.previousOverall.entries[0].name='New public identity';
    else next.previousFiles.get('overall-results.json').resultBundle='corrupted';
    const result=await buildOfflineOverall(next);
    assert.equal(result.report.unchanged,false,kind);
    assert.ok(result.calculation.revision>first.calculation.revision,kind);
    if(kind==='identity')assert.equal(result.files.get('overall.json').entries[0].name,'New public identity');
    else assert.equal(result.calculation.backendRevision,first.calculation.backendRevision);
  }
});

test('malformed output binding receipts fail closed and legacy receipts remain compatible', async () => {
  const f=fixture(),first=await buildOfflineOverall(f);
  for(const change of [{sourceDigest:'bad'},{artifactHashes:{}},{artifactHashes:{...first.calculation.artifactHashes,extra:'a'.repeat(64)}}])
    await assert.rejects(buildOfflineOverall({...f,previousCalculation:{...first.calculation,...change}}),/artifact bindings/);
  const {sourceDigest,artifactHashes,...legacy}=first.calculation;
  const result=await buildOfflineOverall({...f,previousCalculation:legacy});
  assert.equal(result.report.unchanged,true);
  assert.ok(result.calculation.artifactHashes);
});

test('changed boards and public identities update fingerprint and revision monotonically', async () => {
  const f = fixture(), first = await buildOfflineOverall(f);
  f.previousCalculation = {...first.calculation, revision: 50}; f.tracks[0].entries[0].timeMs++;
  const changed = await buildOfflineOverall(f);
  assert.equal(changed.calculation.revision, 51); assert.equal(changed.calculation.backendRevision, 10);
  assert.notEqual(changed.calculation.inputDigest, first.calculation.inputDigest);
  f.previousOverall.sourceRevision = 100; f.previousOverall.builtRevision = 100;
  assert.equal((await buildOfflineOverall(f)).calculation.revision, 100);
  const g = fixture(); g.previousCalculation = first.calculation; g.previousOverall.entries[0].name = 'New identity';
  assert.notEqual((await buildOfflineOverall(g)).calculation.inputDigest, first.calculation.inputDigest);
});

test('version mismatch, local estimates, invalid receipt and empty population reject', async () => {
  for (const change of [f => {f.tracks[0].schemaVersion++;}, f => {f.previousOverall.algorithmVersion = 'old';},
    f => {f.previousOverall.localPending = true;}, f => {f.tracks[0].entries[0].estimated = true;},
    f => {f.previousCalculation = {};}, f => {for (const b of f.tracks) {b.entries = []; b.totalEntries = 0;}}]) {
    const f = fixture(); change(f); await assert.rejects(buildOfflineOverall(f));
  }
});

function populationFixture(size) {
  const f = fixture();
  const paired = size === 731;
  const catalog = paired ? Array.from({length: Math.floor(size / 2)}, (_, i) => (i + 10000).toString(16).padStart(64, '0')) : ids.slice(0, 1);
  f.tracks = catalog.map((trackId, boardIndex) => {
    const entries = rankTrustedTrackEntries(Array.from({length: size}, (_, i) => ({
      accountId: (i + 1).toString(16).padStart(64, '0'), trackId,
      timeMs: 10000 + (i % 100), pbAt: 100, pbCount: 2, totalPlaytimeMs: 500, accountCreatedAt: 10,
      name: 'Public racer', runVerified: true, integrityVerified: true
    })).filter((_, i) => !paired || Math.min(Math.floor(i / 2), catalog.length - 1) === boardIndex), trackId);
    return {...meta, trackId, complete: true, totalEntries: entries.length, entries};
  });
  f.expectedTrackIds = f.tracks.map(board => board.trackId);
  f.previousOverall.entries = computeOverall(f.tracks);
  for (const row of f.previousOverall.entries) {row.rankSince = 900; row.movementAt = 0;}
  f.previousOverall.totalEntries = f.previousOverall.entries.length;
  f.previousOverall.trackCatalog = f.tracks.map(b => ({trackId: b.trackId, updatedAt: b.updatedAt}));
  return f;
}

test('201 users round-trip without truncation through authoritative chunk validation', async () => {
  const size = 201;
  const f = populationFixture(size), before = structuredClone(f);
  const result = await buildOfflineOverall(f), value = overall(result);
  assert.equal(value.entries.length, size); assert.equal(value.totalEntries, size);
  assert.equal(value.complete, true); assert.equal(value.entryLimit, 10000);
  const decoded = await decodeProjectionResults(result.files.get('overall-results.json'));
  assert.equal(decoded.entries.length, size); assert.equal(new Set(decoded.entries.map(r => r.userId)).size, size);
  const expected = computeOverall(f.tracks, f.previousOverall.entries, new Set(), {includePlannerResults: true});
  for (let offset = 0; offset < size; offset += 200) {
    const packed = await packPlannerResults(expected.slice(offset, offset + 200), meta, {boardCount: f.tracks.length, boardLimit: 500, boardLimitReached: false});
    const chunk = await decodeProjectionResults(packed);
    const remapped = chunk.entries.map(row => ({...row, resultData: JSON.stringify(JSON.parse(row.resultData).map(tuple => [decoded.resultTracks.indexOf(chunk.resultTracks[tuple[0]]), ...tuple.slice(1)]).sort((a, b) => a[0] - b[0]))}));
    assert.deepEqual(decoded.entries.slice(offset, offset + 200), remapped);
  }
  assert.deepEqual(f, before);
  const again = await buildOfflineOverall({...f, now: 99999, previousCalculation: result.calculation});
  assert.deepEqual(again.files, result.files); assert.deepEqual(again.calculation, result.calculation);
  for (const [name, artifact] of result.files) assert.ok(Buffer.byteLength(JSON.stringify(artifact) + '\n') <= (name === 'overall.json' ? 16 : 2) * 1024 * 1024);
});

test('731 users keep complete display fields above 2 MB within the existing paged Overall 16 MB budget', async () => {
  const f = populationFixture(731), before = structuredClone(f);
  const result = await buildOfflineOverall(f);
  const value = overall(result);
  assert.equal(value.entries.length, 731);
  assert.equal((await decodeProjectionResults(result.files.get('overall-results.json'))).entries.length, 731);
  assert.ok(result.report.artifactBytes['overall.json'] > 2 * 1024 * 1024);
  for (const [name, artifact] of result.files) {
    const bytes = Buffer.byteLength(JSON.stringify(artifact) + '\n');
    assert.equal(result.report.artifactBytes[name], bytes);
    assert.ok(bytes <= (name === 'overall.json' ? 16 : 2) * 1024 * 1024);
  }
  const expected = computeOverall(f.tracks, f.previousOverall.entries);
  for (let i = 0; i < expected.length; i++) {
    for (const key of ['score', 'rank', 'raceCount', 'provisional', 'bestTracks', 'weightedResults', 'strongestTrack', 'worstTrack', 'improvementTrack', 'opportunityTracks', 'medals', 'profileCosmetics']) assert.deepEqual(value.entries[i][key], expected[i][key], key);
    assert.equal(Object.hasOwn(value.entries[i], 'resultSamples'), false);
    assert.equal(Object.hasOwn(value.entries[i], 'resultData'), false);
  }
  assert.deepEqual(f, before);
  assert.deepEqual((await buildOfflineOverall({...f, now: 99999, previousCalculation: result.calculation})).files, result.files);
});

test('private Overall accepts above 16 MB but rejects above 32 MB and companions stay at 2 MB', async () => {
  const oversized = fixture();
  oversized.previousOverall.entries[0].carStyle = 'x'.repeat(16 * 1024 * 1024);
  const expanded = await buildOfflineOverall(oversized);
  assert.ok(expanded.report.artifactBytes['overall.json'] > 16 * 1024 * 1024);
  assert.ok(expanded.report.artifactBytes['overall.json'] <= 32 * 1024 * 1024);
  oversized.previousOverall.entries[0].carStyle = 'x'.repeat(32 * 1024 * 1024);
  await assert.rejects(buildOfflineOverall(oversized), /overall\.json exceeds 32 MB artifact budget/);
  // Dictionary encoding keeps the old 20,100-row fixture below 2 MiB.
  const companion = populationFixture(901);
  companion.tracks = Array.from({length: 100}, (_, i) => {
    const trackId = (i + 10000).toString(16).padStart(64, '0');
    const entries = rankTrustedTrackEntries(companion.tracks[0].entries.map(row => ({...row, trackId})), trackId);
    return {...meta, trackId, complete: true, totalEntries: entries.length, entries};
  });
  companion.expectedTrackIds = companion.tracks.map(b => b.trackId);
  companion.previousOverall.trackCatalog = companion.tracks.map(b => ({trackId: b.trackId, updatedAt: b.updatedAt}));
  const packed = await buildOfflineOverall(companion);
  const projection = packed.files.get('projection-source.json');
  assert.equal(projection.version,3);
  assert.ok(packed.report.artifactBytes['projection-source.json']<=2*1024*1024);
  const decoded=await readOverallProjectionBundle(projection,{overall:packed.files.get('overall.json')});
  assert.equal(decoded.length,companion.tracks.length);
  assert.equal(decoded.reduce((n,b)=>n+b.entries.length,0),90100);
});

test('chunk-local track indices are remapped to one sorted global catalog', async () => {
  const f = populationFixture(201);
  const last = f.tracks[0].entries.find(row => row.accountId === (201).toString(16).padStart(64, '0'));
  f.tracks[0].entries = rankTrustedTrackEntries(f.tracks[0].entries.filter(row => row !== last), ids[0]);
  f.tracks[0].trackId = ids[1];
  f.tracks[0].entries = rankTrustedTrackEntries(f.tracks[0].entries.map(row => ({...row, trackId: ids[1]})), ids[1]);
  f.tracks[0].totalEntries = 200;
  const entries = rankTrustedTrackEntries([{...f.tracks[0].entries[0], trackId: ids[0], timeMs: 9000}, {...last, trackId: ids[0], timeMs: 20000}], ids[0]);
  f.tracks.push({...meta, trackId: ids[0], complete: true, totalEntries: 2, entries});
  f.expectedTrackIds = ids.slice(0, 2);
  f.previousOverall.entries = computeOverall(f.tracks);
  f.previousOverall.trackCatalog = f.tracks.map(b => ({trackId: b.trackId, updatedAt: b.updatedAt}));
  const result = await buildOfflineOverall(f);
  const decoded = await decodeProjectionResults(result.files.get('overall-results.json'));
  assert.deepEqual(decoded.resultTracks, ids.slice(0, 2).sort());
  const expected = computeOverall(f.tracks, f.previousOverall.entries, new Set(), {includePlannerResults: true});
  let remapped = false;
  for (let offset = 0; offset < expected.length; offset += 200) {
    const packed = await packPlannerResults(expected.slice(offset, offset + 200), meta, {boardCount: 2, boardLimit: 500, boardLimitReached: false});
    const chunk = await decodeProjectionResults(packed);
    remapped ||= chunk.resultTracks.some((trackId, i) => decoded.resultTracks.indexOf(trackId) !== i);
  }
  assert.equal(remapped, true, 'fixture must exercise genuinely different chunk track indices');
  for (let i = 0; i < decoded.entries.length; i++) {
    const actual = JSON.parse(decoded.entries[i].resultData).map(tuple => [decoded.resultTracks[tuple[0]], ...tuple.slice(1)]);
    const wanted = expected[i].resultSamples.map(s => [s.trackId, s.rank, s.fieldSize, s.weight, s.competition, s.timeMs, s.pbAt]).sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(actual, wanted);
  }
});

test('large direct prior inputs reject over 10000 users without fabricated pagination', async () => {
  const f = fixture(); f.previousOverall.entries = new Array(10001);
  await assert.rejects(buildOfflineOverall(f), /baseline entries limit/);
});

test('local snapshot68 frozen source is exercised without any external fetch or snapshot writes', async t => {
  const root = fileURLToPath(new URL('../public-snapshots68/', import.meta.url));
  try {await fs.access(path.join(root, 'index.json'));} catch (error) {
    if (error.code === 'ENOENT') return t.skip('Local snapshot68 not installed');
    throw error;
  }
  const requests = [];
  const read = createPublicSnapshotReader({baseUrl: 'https://offline.invalid/public-snapshots68/', packed: true,
    byteCache: {open: async () => null}, fetchImpl: async input => {
      const url = new URL(input);
      assert.equal(url.origin, 'https://offline.invalid');
      assert.ok(url.pathname.startsWith('/public-snapshots68/'));
      const local = path.resolve(root, decodeURIComponent(url.pathname.slice('/public-snapshots68/'.length)));
      assert.ok(local.startsWith(path.resolve(root) + path.sep));
      requests.push(local);
      try {return new Response(await fs.readFile(local));} catch (error) {
        if (error.code === 'ENOENT') return new Response('', {status: 404});
        throw error;
      }
    }});
  const previousOverall = await read('overall'), source = await read('overall-projection');
  assert.equal(previousOverall.entries.length, 731);
  const tracks = decodeOverallProjectionBundle(source, {overall: previousOverall});
  assert.equal(tracks.length, 278);
  const expected = computeOverall(tracks, previousOverall.entries, new Set(), {includePlannerResults: true});
  assert.equal(expected.length, 731);
  const expectedTrackIds = previousOverall.trackCatalog.map(row => row.trackId);
  let missing = 0, newer = 0, older = 0, equal = 0;
  const hybrid = [], standaloneHybrid = [];
  const boardBindings = [];
  for (const frozen of tracks) {
    const full = await read('track', frozen.trackId);
    if (!full) {missing++; hybrid.push(frozen); standaloneHybrid.push(frozen); continue;}
    standaloneHybrid.push(full);
    const delta = full.updatedAt - frozen.updatedAt;
    if (delta > 0) newer++; else if (delta < 0) older++; else equal++;
    // Prefer the newer public source; use revision only for equal timestamps.
    const selected = delta > 0 || delta === 0 && full.sourceRevision >= frozen.sourceRevision ? full : frozen;
    hybrid.push(selected);
    if (selected.sourceRevision !== frozen.sourceRevision || selected.updatedAt !== frozen.updatedAt) boardBindings.push({trackId: selected.trackId,
      baselineRevision: frozen.sourceRevision, sourceRevision: selected.sourceRevision,
      baselineUpdatedAt: frozen.updatedAt, updatedAt: selected.updatedAt});
  }
  assert.equal(missing, 6);
  t.diagnostic(`snapshot68: 731 users, 278 frozen boards, ${missing} unavailable full boards; ${requests.length} local file reads, zero external requests`);
  const input = {tracks, previousOverall, expectedTrackIds,
    now: Math.max(previousOverall.updatedAt, ...hybrid.map(b => b.updatedAt)) + 1000};
  const check = async (label, sourceTracks) => {
    const result = await buildOfflineOverall({...input, tracks: sourceTracks});
    const value = overall(result), results = result.files.get('overall-results.json'), projection = result.files.get('projection-source.json');
    const authoritative = sourceTracks === tracks ? expected : computeOverall(sourceTracks, previousOverall.entries, new Set(), {includePlannerResults: true});
    assert.equal(value.entries.length, authoritative.length);
    const prior = new Map(previousOverall.entries.map(row => [row.userId, row]));
    const decoded = await decodeProjectionResults(results);
    assert.equal(decoded.entries.length, value.entries.length);
    for (let i = 0; i < authoritative.length; i++) {
      for (const key of ['userId', 'score', 'rank', 'raceCount', 'provisional', 'skillCost', 'coverageCost', 'consistencyCost', 'medals']) assert.deepEqual(value.entries[i][key], authoritative[i][key], `${label} ${i} ${key}`);
      for (const key of ['name', 'countryCode', 'carId', 'carColors', 'carStyle', 'badges', 'cosmeticUnlocks']) {
        if (prior.get(value.entries[i].userId)?.[key] !== undefined) assert.deepEqual(value.entries[i][key], prior.get(value.entries[i].userId)[key], `${label} prior identity ${key}`);
      }
    }
    for (const key of ['algorithmVersion', 'schemaVersion', 'sourceRevision', 'builtRevision', 'updatedAt']) {
      assert.equal(results[key], value[key]); assert.equal(projection[key], value[key]);
    }
    assert.equal(decodeOverallProjectionBundle(projection, {overall: value}).length, 278);
    const sourceById = new Map(sourceTracks.map(b => [b.trackId, b]));
    for (const b of projection.boards) {assert.equal(b[1], sourceById.get(b[0]).sourceRevision); assert.equal(b[2], sourceById.get(b[0]).updatedAt);}
    assert.equal(result.calculation.backendRevision, previousOverall.sourceRevision);
    assert.equal(result.report.projectionReady, true);
    const changedScores = value.entries.filter(row => prior.get(row.userId)?.score !== row.score).length;
    const materialScoreChanges = value.entries.filter(row => Math.abs((prior.get(row.userId)?.score ?? row.score) - row.score) > 1e-9).length;
    const maxScoreDelta = Math.max(...value.entries.map(row => Math.abs((prior.get(row.userId)?.score ?? row.score) - row.score)));
    const changedRanks = value.entries.filter(row => prior.get(row.userId)?.rank !== row.rank).length;
    const retained = value.entries.filter(row => prior.has(row.userId)).length;
    const currentUsers = new Set(value.entries.map(row => row.userId));
    const summary = {cohort: label, users: value.entries.length, ranked: value.entries.filter(r => !r.provisional).length,
      provisional: value.entries.filter(r => r.provisional).length, retained, added: value.entries.length - retained,
      removed: prior.size - retained, changedScores, materialScoreChanges, maxScoreDelta, changedRanks,
      addedUserIds: value.entries.filter(row => !prior.has(row.userId)).map(row => row.userId),
      removedUserIds: [...prior.keys()].filter(id => !currentUsers.has(id)), scorerMismatch: false, bindingMismatch: false,
      backendRevision: result.calculation.backendRevision, revision: value.sourceRevision, updatedAt: value.updatedAt,
      boardCount: projection.boards.length, sourceRows: result.report.sourceRows, trustedRows: result.report.trustedRows,
      artifactBytes: result.report.artifactBytes,
      scoreRange: {min: Math.min(...value.entries.map(r => r.score)), max: Math.max(...value.entries.map(r => r.score))},
      leaders: value.entries.slice(0, 5).map(r => ({userId: r.userId, score: r.score, rank: r.rank, raceCount: r.raceCount})),
      materiallyChangedUsers: value.entries.filter(row => Math.abs((prior.get(row.userId)?.score ?? row.score) - row.score) > 1e-9)
        .slice(0, 20).map(row => ({userId: row.userId, priorScore: prior.get(row.userId)?.score, score: row.score, priorRank: prior.get(row.userId)?.rank, rank: row.rank}))};
    t.diagnostic(JSON.stringify(summary));
    for (const [name, artifact] of result.files) assert.ok(Buffer.byteLength(JSON.stringify(artifact) + '\n') <= (name === 'overall.json' ? 16 : 2) * 1024 * 1024);
    return result;
  };
  await check('all-278-frozen', tracks);
  t.diagnostic(JSON.stringify({cohort: 'hybrid-source-bindings', availableStandalone: 278 - missing, missingFrozenFallbacks: missing,
    selectedStandalone: 278 - missing - older, selectedFrozen: missing + older,
    newer, older, equal, literalChangedBindings: newer + older,
    newestSourceChangedBindings: boardBindings.length, boardBindings}));
  await check('literal-272-standalone-plus-6-frozen', standaloneHybrid);
  await check('newest-source-155-standalone-plus-123-frozen', hybrid);
});

test('public identity/cosmetics/beta retained, private fields absent, no input mutation or network', async () => {
  const f = fixture(), row = f.previousOverall.entries[0];
  Object.assign(row, {name: 'Public identity', profileCosmetics: {version: 7, theme: 'dark', credential: 'SECRET'},
    badges: {betaTester: true, privateBadge: 'SECRET'}, groupCode: '123456', ownerUid: 'SECRET', credentials: {token: 'SECRET'}});
  for (const b of f.tracks) for (const r of b.entries) Object.assign(r, {ownerUid: 'SECRET', groupCode: '123456', replay: 'SECRET'});
  const before = structuredClone(f), fetchBefore = globalThis.fetch;
  globalThis.fetch = () => {throw Error('Network forbidden');};
  let result; try {result = await buildOfflineOverall(f);} finally {globalThis.fetch = fetchBefore;}
  assert.deepEqual(f, before);
  assert.equal(overall(result).entries[0].name, 'Public identity');
  assert.deepEqual(overall(result).entries[0].badges, {betaTester: true});
  assert.deepEqual(overall(result).entries[0].profileCosmetics, {version: 7, theme: 'dark'});
  const encoded = JSON.stringify({files: [...result.files], calculation: result.calculation, report: result.report});
  assert.doesNotMatch(encoded, /SECRET|ownerUid|credentials|groupCode|resultSamples|privateBadge/);
});

test('scoring digest change forces a fresh calculation and overflow revisions reject', async () => {
  const f = fixture(), first = await buildOfflineOverall(f);
  f.previousCalculation = {...first.calculation, scoringDigest: 'f'.repeat(64)};
  assert.equal((await buildOfflineOverall(f)).calculation.revision, 11);
  f.previousCalculation = {...first.calculation, revision: Number.MAX_SAFE_INTEGER};
  f.tracks[0].entries[0].timeMs++;
  await assert.rejects(buildOfflineOverall(f), /revision/);
  f.previousCalculation = {...first.calculation, algorithmVersion: 'unsupported'};
  await assert.rejects(buildOfflineOverall(f), /version/);
});

test('new users need no prior entries, but singleton-only boards cannot manufacture an Overall', async () => {
  const f = fixture(); f.previousOverall.entries = []; f.previousOverall.totalEntries = 0;
  const result = await buildOfflineOverall(f);
  assert.equal(overall(result).entries.length, 5);
  assert.ok(overall(result).entries.every(row => row.rankSince === 2000));
  for (const board of f.tracks) {
    board.entries = rankTrustedTrackEntries([board.entries[0]], board.trackId); board.totalEntries = 1;
  }
  await assert.rejects(buildOfflineOverall(f), /Empty Overall/);
});
