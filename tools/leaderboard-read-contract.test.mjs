import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

// Run from the project root: node --test tools/leaderboard-read-contract.test.mjs
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r', '');
const patch = read('../polytrack_062_patch.js');
const bundle = read('../main.bundle.js');

function section(source, start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, 'Source boundary changed: ' + start + ' ... ' + end);
  return source.slice(first, last);
}
const bridge = (start, end) => section(patch, start, end);
const reader = section(bundle, 'getLeaderboard(e,t,n,i,r){', 'getLeaderboardUserEntry(');
const loadPage = section(bundle, 'nl=function e(t){', ',il=function(');
const legacy = [
  bridge('  async function accountIdFromPayload(', '  function __pt062RememberStyle('),
  bridge('  function snapshotRacerDirectoryIdentity(', '  function hasExplicitProfileCosmetics('),
  bridge('  function safePositiveInt(', '  function escapeHtml('),
  bridge('  function normalizeReplayPayloadString(', '  function parseFormEncodedPayload('),
  bridge('  function safeRecordingId(', '  function writeRecordingStore('),
  bridge('  function enrichLegacyLeaderboardEntries(', '  const confirmedRecordingUploads='),
  bridge('  function localTrackDisplayEntries(', '  function computeTrackTopEntries('),
  bridge('  function setTrackLoadStateForGeneration(', '  async function getTrackEntries('),
  bridge('  function parseTarget(', '  function rankedFetch('),
  // Includes the real owner, certified-window path, route matching and list fallback.
  bridge('  const windowOwners=', '  function parsePayload('),
  bridge('  function hookLegacyNetworking(){', '  function triggerRankedButtonSpawn('),
  'hookLegacyNetworking(); ({determinismState: Mo.Ok, ' + reader + '})'
].join('\n');
const track = 'a'.repeat(64), me = 'b'.repeat(64), other = 'c'.repeat(64);
const generation = 103, stamp = Date.UTC(2026, 0, 1);
const row = (accountId, ms, id) => ({
  accountId, trackId: track, id, uploadId: id, timeMs: ms, frames: ms, timingVersion: 2,
  runVerified: true, nickname: 'Fixture', carStyle: 'test', pbAt: stamp
});
const field = (entries, revision = 1) => ({
  entries, complete: true, totalEntries: entries.length, revision, sourceRevision: revision,
  serverUpdatedAt: stamp + revision, snapshotGeneration: generation, source: 'public-backup'
});
const tick = () => new Promise(resolve => setImmediate(resolve));

// The bridge opens the original XHR but sends only a local blob. Keep the
// application wait and the subsequent blob completion independently controllable.
function transport(f) {
  const blobs = new Map(), tasks = [];
  let serial = 0;
  class LocalBlob { constructor(parts) { this.body = parts.join(''); } }
  class LocalURL extends URL {
    static createObjectURL(blob) {
      const url = 'blob:fixture/' + ++serial;
      blobs.set(url, blob.body);
      return url;
    }
    static revokeObjectURL(url) { blobs.delete(url); }
  }
  class XHR extends EventTarget {
    static DONE = 4;
    readyState = 0;
    version = 0;
    sent = false;
    code = 0;
    responseText = '';
    get status() { return this.code; }
    get statusText() { return this.code === 200 ? 'OK' : ''; }
    overrideMimeType() {}
    constructor() { super(); f.xhr = this; }
    open(method, url) {
      this.version++;
      this.url = url;
      this.sent = false;
      this.code = 0;
      this.responseText = '';
      if (this.readyState !== 1) {
        this.readyState = 1;
        this.onreadystatechange?.({});
      }
    }
    send() {
      assert.match(this.url, /^blob:fixture\//, 'No external transport allowed');
      const body = blobs.get(this.url), version = this.version;
      this.sent = true;
      tasks.push(() => {
        if (version !== this.version) return;
        this.code = body === undefined ? 0 : 200;
        this.responseText = body ?? '';
        this.finish();
      });
    }
    finish() {
      this.sent = false;
      this.readyState = XHR.DONE;
      this.onreadystatechange?.({});
      this.dispatchEvent(new Event('loadend'));
    }
    abort() {
      this.version++;
      this.code = 0;
      this.responseText = '';
      // An OPENED request with no real send yet does not emit DONE by itself.
      if (this.sent) this.finish();
      this.readyState = 0;
    }
  }
  f.flush = async () => {
    await tick();
    for (let i = 0; tasks.length && i < 8; i++) {
      for (const run of tasks.splice(0)) run();
      await tick();
    }
    assert.equal(tasks.length, 0, 'Unbounded local response chain');
    assert.deepEqual(f.referenceErrors, [], 'Missing dependency in the fixture');
  };
  return {XMLHttpRequest: XHR, Blob: LocalBlob, URL: LocalURL};
}

function fixture(type = 'community') {
  const f = {
    account: me, field: field([row(other, 10000, 1), row(me, 18000, 2)]), local: [],
    reads: 0, done: [], errors: [], sync: [], placements: [], rows: [], referenceErrors: []
  };
  const classList = {contains: () => false, add() {}, remove() {}};
  f.board = {
    classList, isConnected: true,
    __pt062OpponentSelection: {version: 1, accountId: () => f.account, trackId: () => track}
  };
  const location = new URL('https://fixture.invalid/');
  const directory = {[other]: {name: 'Updated racer', updatedAt: stamp + 10}};
  const ctx = f.ctx = {
    ...transport(f), Request, Response, AbortController, performance, location,
    window: {location, __pt062FilterRevision: 1, fetch: () => assert.fail('Network forbidden')},
    document: {body: {classList}, documentElement: {classList}, hidden: false},
    TRACK_CATALOG: new Map([[track, {type}]]), TRACK_CACHE_SCHEMA: 5, RANK_MODEL: 'fixture',
    activeRankedAccountId: () => f.account, guestAccountId: 'guest-fixture',
    ghostAccountVisit: 2, ghostAuthVisit: 3, initialEventAuthVisit: 0, previewStorageVisit: 4, publicSnapshotGeneration: generation,
    nativeRecordingEpoch: 5, rankedTrackNavigationEpoch: 6, trackLoadGeneration: 7,
    localRaceGeneration: 1, trackCacheGeneration: 1, currentTrackLoadState: {trackId: track},
    startEventRace(){}, armedPbCourse:null, nativeWeeklySelection: null, eventUi: null, nativeCarVisuals: null,
    opponentShortcutBoard: () => f.board, claimNativePbXHR: () => null, compatibilityCloudTarget: () => false,
    trackEntryRequests: new Map(), unrankedExtraTrackIds: new Set(),
    snapshotRacerDirectoryEntries: directory, cleanUserId: id => id,
    PROFILE_COSMETICS_KEY: 'fixture', readJsonStorage: (_, fallback) => fallback,
    metadataRecovery: {ensure: async () => true},
    publicSnapshotReaderPromise: Promise.resolve({certifiedNativeTrackWindow: async () => null}),
    setTimeout, updateTrackFreshnessBanner() {}, createLastKnownNameBatch: () => null,
    canonicalDisplayName: (_, name) => name,
    readTrackSnapshotCache: () => f.field,
    getTrackEntries: async () => {
      f.reads++;
      const rows = f.field?.entries ?? [];
      if (f.gate) await f.gate.promise;
      if (f.loadError) throw Error('Synthetic read failure');
      return ctx.overlaySnapshotRacerDirectory(rows, stamp);
    },
    ensurePersonalFilters: async () => ({active: () => false}),
    applyPersonalFilters: rows => ({rows}), localRaceRowsForTrack: () => f.local,
    __pt062NormalizeStyle: value => value, normalizeCarColorId: value => value, extractCarId: () => 1,
    pbTimestamp: r => r.pbAt, parsePayload: () => null, noteDeveloperEvent() {},
    log(_level, _tag, message) {
      if (/ReferenceError|is not defined|is not a function/.test(String(message))) f.referenceErrors.push(message);
    },
    // Native parser dependencies: private-field access, time and style decoding.
    R: {gn: (_, key) => key}, Af: 'v6/', gf: 20000, Mo: {Ok: 1}, ie: {A: {maxFrames: 300000}},
    xt: {A: class { constructor(n) { this.numberOfFrames = n; } }},
    Zt: {A: {deserializeSafe: value => value}}
  };
  const api = runInNewContext(legacy, ctx);
  f.url = path => new URL(path + '?trackId=' + track + '&userTokenHash=' + me, location).href;
  f.fetch = path => ctx.window.fetch(f.url(path));
  f.api = api;
  installNativePage(f, api);
  return f;
}

// Run the shipped page success/error path, not a second implementation of
// syncRecord policy. Only the DOM, row renderer and persistence are spies.
function installNativePage(f, api) {
  const state = {
    qo: null, Lo: api, Po: track, Jo: false, Xo: 0, Qo: false, Vo: {},
    Uo: {profileSlot: 1, getCurrentUserProfile: () => ({tokenHash: f.account})},
    Wo: {classList: {add() {}}}, Ho: {disabled: true}, Io: {get: key => key},
    Oo: {appendChild(node) { if (node.className === 'error-message') f.errors.push(node.textContent); }, removeChild() {}},
    Bo: (own, total) => f.placements.push([own?.position, total]),
    No: {syncRecord: async (slot, id, own) => f.sync.push([slot, id, own?.id])}
  };
  const run = runInNewContext(loadPage + '; nl', {
    ...Object.fromEntries('qo Oo Vo Lo Xo Po Jo Uo Wo Io Ho Bo No Qo Ro Yo $o Zo'.split(' ').map(key => [key, key])),
    R: {gn: (_, k, kind, fn) => kind === 'm' ? fn : state[k], GG: (_, k, value) => { state[k] = value; }},
    Sr: {A: class { cancel() { this.isCancelled = true; } }}, Mo: {Ok: 1},
    Co: String, rl() {}, tl() {}, al: {HW: () => false}, setTimeout: fn => fn(),
    document: {createElement: () => ({})}, console: {error: error => { f.error = error.message; }},
    il(position, nickname, country, frames, date, style, verified, self, id) {
      f.rows.push({position, nickname, ms: frames.numberOfFrames, verified, self, id});
    }
  });
  f.start = ({skip = 0, verified = false} = {}) => {
    state.Xo = skip / 20;
    state.Jo = verified;
    run(false);
    // Count DONE as observed by the native handler, not a suppressed stale blob.
    const xhr = f.xhr, handler = xhr.onreadystatechange;
    xhr.onreadystatechange = function (event) {
      if (xhr.readyState === 4) f.done.push(xhr.status);
      return handler.call(xhr, event);
    };
    return xhr;
  };
  f.switchProfile = account => {
    f.account = account;
    state.Uo.profileSlot = account === me ? 1 : 2;
    f.ctx.ghostAccountVisit++;
  };
}

function rejected(f) {
  assert.equal(f.done.length, 1, 'Native reader must settle exactly once');
  assert.notEqual(f.done[0], 200, 'A stale or failed response must not reach the parser as success');
  assert.deepEqual(f.errors, ['Error: Failed to load leaderboard']);
  assert.doesNotMatch(f.error, /Total is not a number/);
  assert.deepEqual(f.placements, []);
  assert.deepEqual(f.rows, []);
  assert.deepEqual(f.sync, [], 'No syncRecord, including syncRecord(null)');
}

for (const type of ['official', 'community']) {
  for (const phase of ['waiting', 'sent']) {
    test(type + ': abort while ' + phase + ' settles once, even after late completion', async () => {
      const f = fixture(type);
      if (phase === 'waiting') f.gate = Promise.withResolvers();
      const xhr = f.start();
      await tick();
      assert.equal(f.reads, 1);
      assert.equal(xhr.sent, phase === 'sent');
      xhr.abort();
      await f.flush();
      rejected(f);
      f.gate?.resolve();
      await f.flush();
      rejected(f);
    });

    for (const change of ['profile', 'return to same profile', 'auth visit', 'storage visit']) {
      test(type + ': discard ' + phase + ' response after ' + change, async () => {
        const f = fixture(type);
        if (phase === 'waiting') f.gate = Promise.withResolvers();
        const xhr = f.start();
        await tick();
        assert.equal(xhr.sent, phase === 'sent');
        if (change === 'profile') f.switchProfile(other);
        if (change === 'return to same profile') { f.switchProfile(other); f.switchProfile(me); }
        if (change === 'auth visit') f.ctx.ghostAuthVisit++;
        if (change === 'storage visit') f.ctx.previewStorageVisit++;
        f.gate?.resolve();
        await f.flush();
        rejected(f);
      });
    }
  }
}

test('before the native board mounts: unsent abort settles without a window ticket', async () => {
  const f = fixture();
  f.board = null;
  f.gate = Promise.withResolvers();
  const xhr = f.start();
  await tick();
  assert.equal(f.reads, 1);
  assert.equal(xhr.sent, false);
  xhr.abort();
  await f.flush();
  rejected(f);
  f.gate.reject(Error('Late failure after abort'));
  await f.flush();
  rejected(f);
});

test('a newer visit supersedes an older read for the same board and profile', async () => {
  const f = fixture();
  const old = f.gate = Promise.withResolvers();
  f.start();
  await tick();
  assert.equal(f.reads, 1);
  f.ctx.ghostAccountVisit += 2;
  f.field = field([row(me, 9000, 7)], 2);
  f.gate = null;
  f.start();
  await f.flush();
  old.resolve();
  await f.flush();
  assert.equal(f.done.length, 2);
  assert.equal(f.done.filter(code => code === 200).length, 1);
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.placements, [[1, 1]]);
  assert.deepEqual(f.sync, [[1, track, 7]]);
  assert.deepEqual(f.rows.map(r => r.id), [7]);
});

for (const [reason, arrange] of [
  ['missing cache', f => { f.field = null; }],
  ['incomplete cache', f => { f.field.complete = false; }],
  ['filtered rows', f => { f.field.filtered = true; }],
  ['incomplete source', f => { f.field.sourceComplete = false; }],
  ['inexact ranks', f => { f.field.ranksExact = false; }],
  ['inexact total', f => { f.field.totalEntriesExact = false; }],
  ['wrong declared count', f => { f.field.totalEntries++; }],
  ['string count', f => { f.field.totalEntries = '2'; }],
  ['missing rows', f => { delete f.field.entries; }],
  ['previous snapshot generation', f => { f.field.snapshotGeneration--; }],
  ['read exception with empty cache', f => { f.field = field([]); f.loadError = true; }]
]) {
  test(reason + ': native and fetch list GETs fail with 503, never fake a PB or an empty board', async () => {
    const f = fixture();
    f.local = [row(me, 9500, 3)];
    arrange(f);
    f.start();
    await f.flush();
    assert.deepEqual(f.done, [503]);
    rejected(f);
    for (const path of ['/v6/leaderboard', '/leaderboard']) {
      const response = await f.fetch(path);
      assert.equal(response.status, 503);
      const payload = await response.json();
      assert.equal(payload.ok, false);
      for (const key of ['total', 'entries', 'userEntry']) assert.ok(!Object.hasOwn(payload, key));
    }
  });
}

test('official certified window preserves page and PB without loading the full field', async () => {
  const f = fixture('official'), requests = [];
  const pin = {epoch: 1, baseUrl: 'https://fixture.invalid/standings/'};
  f.field = null;
  f.ctx.publicSnapshotReaderPromise = Promise.resolve({
    packageInfo: () => pin,
    async certifiedNativeTrackWindow({trackId, accountId, offset, limit}) {
      requests.push([trackId, accountId, offset, limit]);
      return {
        package: pin, algorithmVersion: f.ctx.RANK_MODEL, schemaVersion: f.ctx.TRACK_CACHE_SCHEMA,
        total: 21, rows: [row(me, 21000, 21)], updatedAt: stamp,
        own: {position: 21, frames: 21000, id: 21}
      };
    }
  });
  f.start({skip: 20});
  await f.flush();
  assert.deepEqual(requests, [[track, me, 20, 20]]);
  assert.equal(f.reads, 0);
  assert.deepEqual(f.done, [200]);
  assert.deepEqual(f.placements, [[21, 21]]);
  assert.deepEqual(f.sync, [[1, track, 21]]);
  assert.deepEqual(f.rows.map(r => [r.position, r.id]), [[21, 21]]);
});

test('complete board: published PB, directory overlay and count survive', async () => {
  const f = fixture('official');
  f.start();
  await f.flush();
  assert.deepEqual(f.done, [200]);
  assert.equal(f.rows[0].nickname, 'Updated racer');
  assert.deepEqual(f.placements, [[2, 2]]);
  assert.deepEqual(f.sync, [[1, track, 2]]);
  assert.equal(f.rows[1].verified, 1);
});

test('a genuine complete empty field is still a successful list', async () => {
  const f = fixture();
  f.field = field([]);
  f.start();
  await f.flush();
  assert.deepEqual(f.done, [200]);
  assert.deepEqual(f.placements, [[undefined, 0]]);
  assert.deepEqual(f.rows, []);
});

test('a faster local PB stays pending and does not mutate the published record', async () => {
  const f = fixture();
  f.local = [row(me, 12000, 3)];
  const original = structuredClone(f.field);
  f.start();
  await f.flush();
  assert.deepEqual(f.done, [200]);
  assert.deepEqual(f.placements, [[2, 2]]);
  assert.deepEqual(f.sync, [[1, track, 3]]);
  assert.deepEqual(f.rows.filter(r => r.self).map(r => [r.id, r.ms, r.verified]), [[3, 12000, 0]]);
  assert.deepEqual(f.field, original);
  const verified = await f.ctx.window.fetch(f.url('/leaderboard') + '&onlyVerified=true');
  assert.equal(verified.status, 200);
  assert.ok((await verified.json()).entries.every(r => r.verifiedState === 1 && r.id !== 3));
});

test('same-size cache replacement must compare the PB against the current complete field', async () => {
  const f = fixture();
  f.field = {...field([row(other, 19000, 4)]), complete: false};
  f.local = [row(me, 15000, 3)];
  f.gate = Promise.withResolvers();
  f.start();
  await tick();
  assert.equal(f.reads, 1);
  f.field = field([row(other, 10000, 5)], 2);
  f.ctx.trackCacheGeneration++;
  f.gate.resolve();
  await f.flush();
  assert.deepEqual(f.done, [200]);
  assert.deepEqual(f.placements, [[2, 2]], 'Stale 19 s rival must not make 15 s a false first');
  assert.deepEqual(f.rows.map(r => [r.id, r.ms]), [[5, 10000], [3, 15000]]);
  assert.equal(f.rows[0].nickname, 'Updated racer');
  assert.deepEqual(f.sync, [[1, track, 3]]);
  assert.equal(f.reads, 1, 'Do not load a second full field');
});

for (const type of ['official', 'community']) {
  test(type + ': anonymous native read has no profile projection, placement or sync', async () => {
    const f = fixture(type);
    f.local = [row(me, 11000, 3)];
    f.api.determinismState = 0;
    f.start();
    await f.flush();
    assert.deepEqual(f.done, [200]);
    assert.deepEqual(f.rows.map(r => r.id), [1, 2]);
    // The native parser independently highlights a matching published userId locally.
    assert.deepEqual(f.rows.filter(r => r.self).map(r => [r.id, r.ms]), [[2, 18000]]);
    assert.deepEqual(f.placements, []);
    assert.deepEqual(f.sync, []);
  });

  for (const phase of ['waiting', 'sent']) {
    test(type + ': initial auth while ' + phase + ' preserves same-profile response', async () => {
      const f = fixture(type);
      f.ctx.ghostAuthVisit = 0;
      if (phase === 'waiting') f.gate = Promise.withResolvers();
      f.local = [row(me, 11000, 3)];
      const xhr = f.start();
      await tick();
      assert.equal(xhr.sent, phase === 'sent');
      f.ctx.initialEventAuthVisit = ++f.ctx.ghostAuthVisit;
      f.gate?.resolve();
      await f.flush();
      assert.deepEqual(f.done, [200]);
      assert.deepEqual(f.placements, [[2, 2]]);
      assert.deepEqual(f.sync, [[1, track, 3]]);
    });
  }
}

test('stale complete cache on outage: keep exact personal replay accessible without a place', async () => {
  const f = fixture();
  f.field.snapshotGeneration--;
  await checkPersonalRow(f, 'Standings unavailable.');
});

for (const type of ['official', 'community']) {
  test(type + ': a solo private PB stays selectable without inventing an entrant', async () => {
    const f = fixture(type);
    f.field = {...field([]), totalEntriesExact: true, sourceComplete: true};
    await checkPersonalRow(f, 'No published results yet.');
  });

  test(type + ': a legacy zero count alone does not prove an empty published board', async () => {
    const f = fixture(type);
    f.field = field([]);
    await checkPersonalRow(f, 'Standings unavailable.');
  });

  test(type + ': the pending PB can place first against a slower competitor', async () => {
    const f = fixture(type);
    f.field = field([row(other, 15000, 9)]);
    const original = structuredClone(f.field);
    f.local = [{...row(me, 11500, 7), runVerified: false}];
    f.start();
    await f.flush();
    assert.deepEqual(f.placements, [[1, 2]]);
    assert.equal(f.rows.find(x => x.self)?.verified, 0);
    assert.deepEqual(f.field, original);
  });

  test(type + ': a sole published winner keeps first place', async () => {
    const f = fixture(type);
    f.field = field([row(me, 11000, 9)]);
    f.start();
    await f.flush();
    assert.deepEqual(f.placements, [[1, 1]]);
    assert.equal(f.rows.find(x => x.self)?.verified, 1);
  });
}

async function checkPersonalRow(f, status) {
  Object.assign(f.ctx, {crypto: globalThis.crypto, TextEncoder, nativeReplayOwner: Symbol(), __pt062NormalizeStyle: String});
  runInNewContext(bridge('  async function sha256Hex(', '  async function accountIdFromPayload(') +
    bridge('  function cachedNativeRecording(', '  const nativeRecordingMemory=') +
    bridge('  async function readNativeRecordings(', '  async function readOrdinaryNativeRecordings('), f.ctx);
  const replay = 'YWJj';
  f.local = [{...row(me, 11500, 7), replay, replayHash: await f.ctx.sha256Hex(replay), runVerified: false}];
  f.start();
  await f.flush();
  rejected(f);
  const place = {}, time = {}, attached = [];
  let click, selected = [];
  const button = {dataset: {}, classList: {toggle() {}}, isConnected: true,
    addEventListener: (type, fn) => { if (type === 'click') click = fn; },
    setAttribute() {}, querySelector: s => s === '.position' ? place : time};
  const pin = {disabled: false, querySelector: () => ({})};
  const error = {before: node => attached.push(node.dataset.sqRecordingId)};
  const board = f.board;
  board.querySelector = sel => sel === ':scope > .container'
    ? {querySelector: s => s.endsWith('.error-message') ? error : null}
    : sel.endsWith('button.first') ? pin : {classList: {contains: () => true}};
  board.__pt062EventRows = {version: 1, render(_el, data) {
    assert.ok(data.pending && data.isSelf);
    place.textContent = String(data.rank);
  }};
  Object.assign(board.__pt062OpponentSelection, {get: () => selected, set: next => {selected = next;}});
  Object.assign(f.ctx, {personalSelections: new WeakMap(), unplacedPersonalRows: new WeakMap(),
    exactSelfIds: new Set(), formatRaceTime: String, invalidateNativePartialReplay() {}});
  f.ctx.document.createElement = () => ({childElementCount: 0, querySelector: () => button});
  runInNewContext(bridge('  function syncUnplacedPersonalRow(', '  function selectExactSelf(') +
    bridge('  function exactSelfNext(', '  function retirePersonalPreview('), f.ctx);
  f.ctx.syncUnplacedPersonalRow(board, track, f.field);
  assert.ok(pin.disabled);
  assert.deepEqual(attached, ['7']);
  assert.equal(error.textContent, status);
  assert.equal(place.textContent, 'PB');
  assert.equal(time.textContent, '11500');
  click();
  assert.equal(selected.length, 1);
  assert.equal(selected[0].recordingId, 7);
  assert.ok(selected[0].isSelf);
  assert.deepEqual(f.sync, []);
  assert.equal(await (await f.fetch('/v6/leaderboardUserEntry')).json(), null);
  Object.assign(f.ctx, {reservedDecision: Symbol(), nativePartialReplayRevision: 1});
  const readMine = () => f.ctx.readNativeRecordings([7], {accountId: me, trackId: track, revision: '1:5'});
  await assert.rejects(f.ctx.readNativeRecordings([7]), /authorized native launch/);
  const [payload] = await readMine();
  assert.equal(payload.recording, replay);
  assert.equal(payload.verifiedState, 0);
  f.local[0].replay = 'ZGVm';
  await assert.rejects(readMine(), /binding changed/);
  f.local[0].replay = replay;
  f.ctx.applyPersonalFilters = () => ({rows: []});
  await assert.rejects(readMine(), /binding changed/);
  f.ctx.applyPersonalFilters = rows => ({rows});
  const reading = readMine();
  f.switchProfile(other);
  click();
  assert.equal(selected.length, 1);
  f.switchProfile(me);
  click();
  assert.equal(selected.length, 1, 'A prior visit cannot toggle a selection on return');
  await assert.rejects(reading, /selection changed/);
}

test('unsigned native GET before the board attaches does not project the guest PB', async () => {
  const f = fixture();
  f.board = null;
  f.ctx.guestAccountId = me;
  f.field = field(Array.from({length: 43}, (_, i) => row((100 + i).toString(16).padStart(64, '0'), 18000 + i, i + 1)));
  f.local = [row(me, 10000, 70)];
  const url = new URL(f.url('/v6/leaderboard'));
  url.searchParams.delete('userTokenHash');
  const result = await f.ctx.window.fetch(url.href);
  assert.equal(result.status, 200);
  const body = await result.json();
  assert.equal(body.total, 43);
  assert.equal(body.entries.length, 20);
  assert.equal(body.entries[0].id, 1);
  assert.equal(body.userEntry, null);
  assert.ok(!body.entries.some(r => r.userId === me));
  f.api.determinismState = 0;
  f.start();
  await f.flush();
  assert.deepEqual(f.done, [200]);
  assert.deepEqual(f.rows.map(r => r.id), Array.from({length: 20}, (_, i) => i + 1));
  assert.deepEqual(f.sync, []);
});
