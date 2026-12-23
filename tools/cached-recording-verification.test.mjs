import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash, webcrypto} from 'node:crypto';
import {pathToFileURL, fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const {preparePublicRecordingPlayback} = await import(pathToFileURL(root + 'tools/public-replay-playback.mjs'));
const bytes = fs.readFileSync(root + 'polytrack_062_patch.js');
const source = bytes.toString('utf8'), main = fs.readFileSync(root + 'main.bundle.js', 'utf8');
const hash = value => createHash('sha256').update(value).digest('hex');
console.log('Producer SHA256: ' + hash(bytes));
console.log('Native main SHA256: ' + hash(main));
function block(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const storeAndReader = block('  function readRecordingStore(ids){', '  function invalidateNativePartialReplay(');
const validator = block('  let previewPlaybackTools;', '  function installNativePartialReplayFallback(');
const originalSync = block('  function syncCachedRecordingVerification(entries){', '  function addLocalRaceRow(');
const proposedSync = originalSync;
const certifiedReader = block('  function activeCertifiedReplayBoard(track){', '  function rememberCertifiedReplayEntries(');
const reservedIds = source.match(/^  const exactSelfBoards=[^\r\n]+;$/m)?.[0];
assert.ok(reservedIds, 'Native exact-self replay state declaration is required');
const proofEngines = block('  const nativeProofEngines=', '  let armedNativePb=');

function runtime() {
  const end = main.lastIndexOf('},n={};function i(e)');
  assert.ok(end > 0);
  const context = vm.createContext({console, TextEncoder, TextDecoder, Uint8Array, Uint16Array,
    Int32Array, ArrayBuffer, DataView, atob, btoa, setTimeout, clearTimeout});
  const factories = vm.runInContext('(' + main.slice(main.indexOf('t={') + 2, end + 1) + ')', context), cache = {};
  const require = id => {
    if (cache[id]) return cache[id].exports;
    const module = cache[id] = {exports: {}};
    factories[id](module, module.exports, require); return module.exports;
  };
  require.d = (exports, names) => { for (const key in names) Object.defineProperty(exports, key, {get: names[key]}); };
  require.o = (object, key) => Object.hasOwn(object, key);
  require.r = exports => Object.defineProperty(exports, '__esModule', {value: true});
  require.n = exports => { const getter = exports?.__esModule ? () => exports.default : () => exports; require.d(getter, {a: getter}); return getter; };
  require.g = context; require.p = ''; return require;
}
const require = runtime();
const input = new (require(1754).A)();
input.recordFrame(0, {up: true, right: false, down: false, left: false, reset: false});
const recording = input.serialize(), carStyle = require(8724).A.default().serialize();
const accountId = 'a'.repeat(64), trackId = 'b'.repeat(64), uploadId = 7, frames = 100;
const own = Object.freeze({accountId, trackId, uploadId, frames, raceTimeFrames: frames, timeMs: frames,
  replay: recording, replayHash: hash(recording), carStyle});
const verified = Object.freeze({...own, recording, runVerified: true, verified: true, integrityVerified: true, verifiedState: 1});
const opponent = Object.freeze({...verified, accountId: 'd'.repeat(64)});

function fixture({publicEntry = verified, publicPayload = verified, ownRow = own, certified = false} = {}) {
  let disk = JSON.stringify({[uploadId]: {recording, frames, carStyle, verifiedState: 1}}), viewer = accountId;
  let releases = null, prepares = 0, boardReads = 0;
  let packagePin = {epoch: 0, baseUrl: 'https://fixture.invalid/public-snapshots99/'};
  const bridge = {trackId: () => trackId, accountId: () => viewer};
  const board = {__pt062OpponentSelection: bridge};
  const firstPreparation = Promise.withResolvers();
  const reader = {packageInfo: () => packagePin, recordingPlayback: async entry => {
    prepares++;
    firstPreparation.resolve();
    if (releases) await releases;
    return preparePublicRecordingPlayback(publicPayload, entry, {allowPending: true});
  }};
  const replayWindows = new WeakMap();
  if (certified) replayWindows.set(board, {reader, pin: packagePin, track: trackId, account: accountId,
    epoch: 0, nav: 0, visit: 0, authVisit: 0, bridge, entries: new Map([[uploadId, publicEntry]])});
  const context = vm.createContext({console, URL, crypto: webcrypto, TextEncoder,
    ghostAccountVisit: 0, ghostAuthVisit: 0,
    RECORDING_STORE_KEY: 'fixture', currentTrackLoadState: {trackId}, nativePartialReplayRevision: 0,
    playbackWorkerBridgePromise: Promise.resolve(null),
    eventsModuleUrl: pathToFileURL(root + 'events/client.mjs').href,
    localStorage: {getItem: () => disk, setItem: (_key, value) => { disk = value; }},
    readJsonStorage: () => JSON.parse(disk),
    readLocalRaceRows: () => ownRow ? [ownRow] : [], activeRankedAccountId: () => viewer,
    cleanUserId: value => String(value || ''), safeRecordingId: value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null,
    normalizeReplayPayloadString: value => value,
    cleanCarId: value => value || null,
    safePositiveInt: (value, fallback) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback,
    __pt062NormalizeStyle: value => value, getDefaultCarStyle: () => carStyle,
    __pt062WebpackRequire: () => require,
    readPublicSnapshotBackup: async kind => {
      if (kind !== 'track') return null;
      boardReads++;
      return {entries: publicEntry ? [publicEntry] : []};
    },
    publicSnapshotReaderPromise: Promise.resolve(reader),
    personalSelections: new WeakMap(), replayWindows, opponentShortcutBoard: () => board, rankedTrackNavigationEpoch: 0, eventUi: null,
    document: {body: {classList: {contains: () => false}}}, location: {hostname: 'fixture.invalid'}
  });
  vm.runInContext(reservedIds + storeAndReader + certifiedReader + proofEngines + validator + proposedSync + '\nthis.memory=nativeRecordingMemory;', context,
    {importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER});
  context.syncCachedRecordingVerification([{uploadId, runVerified: true}]);
  assert.equal(JSON.parse(disk)[uploadId].verifiedState, 0);
  const methodStart = main.indexOf('getRecordings(e){');
  const method = main.slice(methodStart, main.indexOf('submitLeaderboard(', methodStart));
  class XHR {
    static DONE = 4;
    open(_method, url) { this.ids = new URL(url).searchParams.get('ids').split(',').map(Number); }
    overrideMimeType() {}
    send() {
      context.readNativeRecordings(this.ids).then(rows => {
        this.readyState = 4; this.status = 200; this.responseText = JSON.stringify(rows); this.onreadystatechange();
      }, () => { this.readyState = 4; this.status = 500; this.onreadystatechange(); });
    }
  }
  const Native = new Function('R', 'Af', 'gf', 'Mo', 'ie', 'xt', 'Zt', 'XMLHttpRequest', 'return class {' + method + '}')(
    {gn: (_owner, field) => field === 'timeout' ? 5000 : ''}, 'base', 'timeout', {Ok: 0},
    require(1754), require(6146), require(8724), XHR);
  const native = new Native(); native.determinismState = 0;
  const selection = {recordingId: uploadId, nickname: 'Fixture', isSelf: !publicEntry || publicEntry.accountId === accountId};
  const binding = {trackId, accountId, revision: '0:0'};
  return {context, native, selection, binding, read: () => context.readNativeRecordings([uploadId]),
    validate: payload => context.validateNativePartialReplay(payload, selection, binding),
    disk: () => JSON.parse(disk)[uploadId], prepares: () => prepares, boardReads: () => boardReads,
    preparationStarted: firstPreparation.promise,
    retirePackage: () => { packagePin = {epoch: 1, baseUrl: 'https://fixture.invalid/public-snapshots100/'}; },
    changeAccount: () => { viewer = 'c'.repeat(64); }, gate: promise => { releases = promise; }};
}

test('cleared persistent flag still yields verified public replay through exact reader and native parser', async () => {
  const f = fixture({publicEntry: opponent, publicPayload: opponent, ownRow: null});
  for (let pass = 0; pass < 2; pass++) {
    f.context.memory.clear();
    const [payload] = await f.read();
    assert.equal(payload.verifiedState, 1);
    assert.equal(await f.validate(payload), true);
    const [parsed] = await f.native.getRecordings([uploadId]);
    assert.equal(parsed.verifiedState, 1); assert.equal(parsed.time.numberOfFrames, frames);
    assert.equal(parsed.recording.serialize(), recording);
    assert.equal(f.disk().verifiedState, 0, 'public proof is not copied into the unbound persistent cache');
  }
  assert.ok(f.prepares() >= 4);
});

test('cleared own unpublished local PB remains playable at state zero with exact own binding', async () => {
  const f = fixture({publicEntry: null});
  const [payload] = await f.read();
  assert.equal(payload.verifiedState, 0); assert.equal(await f.validate(payload), true);
  const [parsed] = await f.native.getRecordings([uploadId]);
  assert.equal(parsed.verifiedState, 0); assert.equal(parsed.recording.serialize(), recording);
  assert.equal(parsed.carStyle.serialize(), carStyle); assert.equal(f.prepares(), 0);
});

for (const change of [{recording: 'corrupt'}, {frames: 101}, {accountId: 'd'.repeat(64)}, {verificationStatus: 'rejected'}]) {
  test('public binding failure cannot fall back to cleared own cache: ' + JSON.stringify(change), async () => {
    const f = fixture({publicPayload: {...verified, ...change}});
    assert.equal((await f.read())[0], null);
    assert.equal((await f.native.getRecordings([uploadId]))[0], null);
    assert.equal(f.disk().recording, recording); assert.equal(f.disk().verifiedState, 0);
  });
}

test('changed payload metadata is rejected even after successful public preparation', async () => {
  const f = fixture({publicEntry: opponent, publicPayload: opponent, ownRow: null}), [payload] = await f.read();
  for (const change of [{verifiedState: 0}, {frames: 101}, {carStyle: 'AAAA'}, {recording: 'corrupt'}]) {
    await assert.rejects(f.validate({...payload, ...change}), /changed/);
  }
});

test('local fallback does not bypass explicit self or current-account checks', async () => {
  const f = fixture({publicEntry: null}), [payload] = await f.read();
  assert.ok(payload); assert.equal(payload.verifiedState, 0);
  for (const change of [{frames: 101}, {carStyle: 'AAAA'}, {recording: 'corrupt'}, {verifiedState: 1}]) {
    await assert.rejects(f.validate({...payload, ...change}));
  }
  f.selection.isSelf = false;
  await assert.rejects(f.validate(payload), /exact public board binding/);
  f.selection.isSelf = true; f.changeAccount();
  await assert.rejects(f.validate(payload), /context changed/);
});

test('account switch while public revalidation awaits cannot authorize playback', async () => {
  const f = fixture(), [payload] = await f.read();
  let release; f.gate(new Promise(resolve => { release = resolve; }));
  const validation = f.validate(payload);
  f.changeAccount(); release();
  await assert.rejects(validation, /changed/);
});

test('payload mutation during public validation cannot authorize different frames', async () => {
  const f = fixture({publicEntry: opponent, publicPayload: opponent, ownRow: null}), [payload] = await f.read();
  const validation = f.validate(payload); payload.frames++;
  await assert.rejects(validation, /changed/);
});

test('an exact certified replay uses native decoding without reloading the full board', async () => {
  const f = fixture({publicEntry: opponent, publicPayload: opponent, ownRow: null, certified: true});
  const [payload] = await f.read();
  assert.equal(payload.verifiedState, 1);
  assert.equal(await f.validate(payload), true);
  const [parsed] = await f.native.getRecordings([uploadId]);
  assert.equal(parsed.recording.serialize(), recording);
  assert.equal(parsed.time.numberOfFrames, frames);
  assert.equal(parsed.verifiedState, 1);
  assert.equal(f.boardReads(), 0);
  assert.equal(f.disk().verifiedState, 0);
});

test('returning to the same account cannot reuse a replay prepared on the old visit', async () => {
  for (const token of ['ghostAccountVisit', 'ghostAuthVisit']) {
    const f = fixture({publicEntry: opponent, publicPayload: opponent, ownRow: null, certified: true});
    const barrier = Promise.withResolvers();
    f.gate(barrier.promise);
    const pending = f.read();
    await f.preparationStarted;
    f.context[token] += 3;
    barrier.resolve();
    assert.equal((await pending)[0], null);
    assert.equal(f.boardReads(), 0);
  }
});

test('retiring the certified package while preparing blocks that playback without a board retry', async () => {
  const f = fixture({publicEntry: opponent, publicPayload: opponent, ownRow: null, certified: true});
  const barrier = Promise.withResolvers();
  f.gate(barrier.promise);
  const pending = f.read();
  await f.preparationStarted;
  assert.equal(f.prepares(), 1);
  f.retirePackage();
  barrier.resolve();
  assert.equal((await pending)[0], null);
  assert.equal(f.boardReads(), 0);
});

// Exercise the placed (ordinary ID) path, not the private unplaced-PB reservation.
function placedPB() {
  const f = fixture({publicEntry: null}), c = f.context;
  const selection = c.opponentShortcutBoard().__pt062OpponentSelection;
  const field = {trackId, complete: true, entries: [], totalEntries: 0};
  const reader = async (kind, id) => {
    assert.deepEqual([kind, id], ['track', trackId]);
    return field;
  };
  reader.packageInfo = () => ({epoch: 1, generation: 99, baseUrl: 'https://fixture.invalid/snap/'});
  Object.assign(c, {
    publicSnapshotReaderPromise: Promise.resolve(reader),
    ghostAccountVisit: 0, ghostAuthVisit: 0, trackLoadGeneration: 0,
    window: {}, sha256Hex: hash, canonicalRaceTimeMs: row => row.timeMs
  });
  c.localStorage.setItem('fixture', '{}');
  selection.get = () => [f.selection];
  vm.runInContext(source.match(/^  let armedNativePb=[^\r\n]+;$/m)[0] +
    block('  function withNativePbLaunch(', '  let previewPlaybackTools;'), c);
  const read = async () => (await c.readNativeRecordings([uploadId], f.binding))[0];
  async function launch() {
    const payload = await read();
    assert.ok(payload);
    assert.equal(await f.validate(payload), true);
    const button = {classList: {contains: () => false}, closest: () => ({querySelector: c.opponentShortcutBoard})};
    const request = new URL('https://vps.kodub.com/v6/recordings?version=0.6.3&ids=' + uploadId);
    return c.withNativePbLaunch([{row: f.selection, payload}], f.binding, {selection, isCurrent: () => true}, button, () => {
      const claim = c.claimNativePbXHR(request, 'GET');
      assert.ok(claim);
      assert.equal(c.claimNativePbXHR(request, 'GET'), null);
      c.nativePartialReplayRevision++; // The game removes the menu immediately after send().
      return claim;
    });
  }
  return {f, c, read, launch, field, reader};
}

test('placed PB outlives eviction, without exposing the private bytes to an ID-only read', async () => {
  const {f, c, launch} = placedPB();
  assert.equal((await f.read())[0], null);
  const claim = await launch();
  const [result] = await claim.response;
  assert.equal(claim.guard(), true);
  assert.equal(result.recording, recording);
  assert.equal(result.frames, frames);
  assert.equal(result.carStyle, carStyle);
  assert.equal(result.verifiedState, 0);
  assert.equal(result[vm.runInContext('nativeReplayOwner', c)], accountId);
  assert.equal(c.memory.has(uploadId), false);
  assert.equal((await f.read())[0], null);
});

test('evicted self PB cannot replace ambiguous, foreign, changed or incomplete evidence', async () => {
  for (const change of [
    ({f}) => { f.selection.isSelf = false; },
    ({f}) => { f.selection.recordingId++; },
    ({f}) => { f.changeAccount(); },
    ({f}) => { f.binding.trackId = 'another'; },
    ({c}) => { c.nativePartialReplayRevision++; },
    ({c}) => { c.readLocalRaceRows = () => [own, own]; },
    ({c}) => { c.readLocalRaceRows = () => [{...own, carStyle: undefined}]; },
    ({c}) => { c.readLocalRaceRows = () => [{...own, raceTimeFrames: frames + 1}]; },
    ({c}) => { c.readLocalRaceRows = () => [{...own, userId: opponent.accountId}]; },
    ({c}) => { c.readLocalRaceRows = () => [{...own, replayHash: '0'.repeat(64)}]; },
    ({field}) => { field.complete = false; },
    ({field}) => { field.totalEntries = 10; },
    ({field}) => { field.entries = [opponent]; field.totalEntries = 1; }
  ]) {
    const x = placedPB();
    change(x);
    assert.equal(await x.read(), null, String(change));
  }
});

test('conflicting secondary bytes cannot be replaced or played as the self PB', async () => {
  const {c, read, f} = placedPB();
  c.localStorage.setItem('fixture', JSON.stringify({[uploadId]: {recording: 'other'}}));
  const conflict = await read();
  assert.equal(conflict.recording, 'other');
  await assert.rejects(f.validate(conflict), /no exact public board binding/);
  assert.equal(f.disk().recording, 'other');
});

test('claimed recovery remains bound to the visit, package and exact PB after menu removal', async () => {
  for (const change of [
    c => { c.ghostAccountVisit += 3; },
    c => { c.ghostAuthVisit++; },
    c => { c.rankedTrackNavigationEpoch++; },
    c => { c.trackLoadGeneration++; },
    c => { c.publicSnapshotReaderPromise = null; },
    c => { c.readLocalRaceRows = () => [{...own, replay: 'changed'}]; },
    c => { c.readLocalRaceRows = () => [{...own, carStyle: 'changed'}]; }
  ]) {
    const {launch, c} = placedPB(), claim = await launch();
    await claim.response;
    change(c);
    assert.throws(() => claim.guard(), /changed/);
  }
});
