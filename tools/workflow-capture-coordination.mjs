import {expandFullSnapshotIndex,readPrivateSnapshotIndex} from './private-snapshot-index.mjs';
import {checkRetainedEventCredit} from './check-retained-event-credit.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {readValidatedSnapshot} from './update-public-snapshot.mjs';
import {buildSnapshotLookupShards} from './snapshot-package.mjs';
import {buildSnapshotBootstrapIndex, buildSnapshotFastIndex, buildTrackSnapshotPaging,
  buildOverallSnapshotPaging, buildBoardPageManifest} from './track-snapshot-paging.mjs';
import {publicCatalogBackup} from './sync-event-catalog.mjs';
import {publicOverallBackup, publicTrackBackup, authenticatedOverallTrackBackup} from './public-snapshot-backup.mjs';
import {publicEventTotals} from './public-event-totals-backup.mjs';
import {publicDisplayName} from './public-display-name.mjs';
import {EVENT_HIGHLIGHT_LIMITS} from './event-rp-highlights.mjs';
import {nativeLedgerPublicationFiles} from './verifier/local-snapshot-verification.mjs';

const STATE = 'tools/workflow-capture-state.json';
const FILE_LIMIT = 20 * 1024 * 1024;
const decodedConsumerLimit = name => name === 'overall.json' ? 32 * 1024 * 1024 : FILE_LIMIT;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const timestamp = value => /^\d{13}$/.test(String(value)) ? Number(value) : NaN;
const json = async (root, relative) => JSON.parse((await bytes(root, relative)).toString('utf8'));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validateCatalog(catalog) {
  if (!object(catalog) || !Array.isArray(catalog.archives) || catalog.archives.length > 5000) throw Error('Invalid saved event catalog');
  publicCatalogBackup({...catalog, archives: []});
  for (let offset = 0; offset < catalog.archives.length; offset += 160)
    publicCatalogBackup({periods: [], archives: catalog.archives.slice(offset, offset + 160)});
  for (const rows of [catalog.periods, catalog.archives]) {
    const seen = new Set();
    for (const row of rows) {
      if (seen.has(row.id) || row.startsAt < 0 || !['daily','weekly','kodub','custom'].includes(row.kind))
        throw Error('Invalid event catalog period schema');
      seen.add(row.id);
    }
  }
}

async function validateNativeTotalsOverlay(root, value, manifest, capturedBoards) {
  if (!object(value) || !Object.hasOwn(value, 'nativeEventOverlay')) return false;
  const overlay = value.nativeEventOverlay, isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const rebased=overlay?.source==='trusted-published-rebase';
  const allowed=rebased?['version','totalsBaselineDigest','rollingSource','source','publishedBaseline','backendPairingDigest','finiteCoverage','retainedPeriodIds']:['version','totalsBaselineDigest','rollingSource'];
  if (rebased && Object.hasOwn(overlay, 'permanentSource')) {
    await checkRetainedEventCredit(root, value, capturedBoards);
    allowed.push('permanentSource');
  }
  if (!object(overlay) || overlay.version !== 'native-event-overlay-v1' ||
      !isHash(overlay.totalsBaselineDigest) || Object.keys(overlay).some(key => !allowed.includes(key)))
    throw Error('Invalid native event totals overlay');
  if(rebased){
    const pin=overlay.publishedBaseline,periods=overlay.retainedPeriodIds;
    const pointer=await json(root,'snapshot-current.json'),generation=Number(/^public-snapshots([1-9][0-9]*)$/.exec(pointer.currentdir||'')?.[1]);
    const currentIndex=Number.isSafeInteger(generation)?JSON.parse(await readPrivateSnapshotIndex(path.resolve(root,pointer.currentdir,'index.json'))):null;
    if(overlay.backendPairingDigest!==overlay.totalsBaselineDigest||overlay.finiteCoverage!=='projected-periods-with-retained-history'||
      !object(pin)||pin.kind!=='hash-pinned-published-current'||!Number.isSafeInteger(pin.generation)||pin.generation<1||pin.generation>=generation||pin.currentdir!=='public-snapshots'+pin.generation||
      !Number.isSafeInteger(pin.publishedAt)||pin.publishedAt<=0||!Number.isSafeInteger(currentIndex?.publishedAt)||pin.publishedAt>currentIndex.publishedAt||
      !['pointerSha256','indexSha256','totalsSha256'].every(key=>isHash(pin[key]))||Object.keys(pin).some(key=>!['kind','generation','currentdir','publishedAt','pointerSha256','indexSha256','totalsSha256'].includes(key))||
      !Array.isArray(periods)||periods.length>1024||new Set(periods).size!==periods.length||periods.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!capturedBoards.has(id)))throw Error('Invalid native published totals baseline');
  }
  const authority = manifest.nativeVerificationLedger;
  if (!object(authority) || !isHash(authority.manifestHash) ||
      !isHash(authority.policyFingerprint)) throw Error('Invalid native totals ledger binding');
  // Validate the existing cohort, including safe paths, pointer schema, writer lock,
  // actual manifest bytes and every shard. Matching arbitrary hash strings is not authority.
  await nativeLedgerPublicationFiles(root);
  const pointer = await json(root, 'verification-ledger-current.json');
  if (pointer.manifestHash !== authority.manifestHash ||
      hash(await bytes(root, 'verification-ledger/manifest.json')) !== authority.manifestHash)
    throw Error('Native totals root ledger mismatch');
  if (Object.hasOwn(overlay, 'rollingSource')) {
    const source = overlay.rollingSource, board = capturedBoards.get('permanent-rolling-hills');
    if (!object(source) || source.kind !== 'captured-native-content-v1' || !isHash(source.sourceHash) ||
        !['canonical-json','file-bytes'].includes(source.sourceHashMode) ||
        !Number.isSafeInteger(source.sourceUpdatedAt) || source.sourceUpdatedAt <= 0 ||
        Object.hasOwn(source, 'sourceBuiltAt') && (!Number.isSafeInteger(source.sourceBuiltAt) || source.sourceBuiltAt <= 0) ||
        Object.keys(source).some(key => !['kind','sourceHash','sourceHashMode','sourceUpdatedAt','sourceBuiltAt'].includes(key)) ||
        board?.id !== 'permanent-rolling-hills' || !isDeepStrictEqual(source, board.capturedNativeSource))
      throw Error('Invalid native totals Rolling Hills source');
  }
  return true;
}

function validateTotalsArtifact(value, capturedBoards = [], nativeOverlayValidated = false) {
  const captured = object(value) && Object.hasOwn(value, 'capturedAt');
  if (captured) {
    const at = typeof value.capturedAt === 'string' && value.capturedAt.length <= 27 ? Date.parse(value.capturedAt) : NaN;
    // The producer records new Date(checkedAt).toISOString(), never a source-publication date.
    if (!Number.isSafeInteger(at) || at <= 0 || at < value.updatedAt || new Date(at).toISOString() !== value.capturedAt)
      throw Error('Invalid event totals capture timestamp');
  }
  if (!object(value) || !Array.isArray(value.entries) || value.entries.length > 10000 ||
      value.entries.length > 200 && (value.complete !== true || value.totalEntries !== value.entries.length) ||
      Object.keys(value).some(key => !['updatedAt','entries','complete','totalEntries','capturedAt','eventCountVersion',
        ...(nativeOverlayValidated ? ['nativeEventOverlay'] : [])].includes(key))) throw Error('Invalid projected event totals artifact');
  const {nativeEventOverlay, ...publicValue} = value;
  // Reuse the producer projection for public metadata, including its highlight allowlist/budgets.
  const metadata=publicEventTotals({...publicValue,entries:[]});
  const rows=[], seen=new Set();
  for(let offset=0;offset<value.entries.length;offset+=200){
    const source=value.entries.slice(offset,offset+200);
    const projected=publicEventTotals({updatedAt:value.updatedAt,entries:source,...(Object.hasOwn(value,'eventCountVersion')?{eventCountVersion:value.eventCountVersion}:{})},{capturedBoards}).entries;
    for(let index=0;index<source.length;index++){
      if(!Object.hasOwn(source[index],'eventHighlights'))delete projected[index].eventHighlights;
      if(Object.hasOwn(source[index],'nickname')){
        if(typeof source[index].nickname!=='string')throw Error('Invalid public event nickname');
        projected[index].nickname=publicDisplayName(source[index].nickname);
      }
    }
    rows.push(...projected);
  }
  for(const row of rows) {if(seen.has(row.accountId))throw Error('Duplicate projected event total identity');seen.add(row.accountId);}
  if (!isDeepStrictEqual(publicValue,{...metadata,entries:rows,
    ...(captured ? {capturedAt:value.capturedAt} : {})}))
    throw Error('Non-public projected event totals fields');
}

function validateOverallArtifact(value) {
  if (!Array.isArray(value?.entries) || value.entries.length <= 200 ||
      value.pagination !== undefined || value.paginatedSource !== undefined) {
    publicOverallBackup(value);
    return;
  }
  // Offline assembly has no backend pagination. Validate every public row without
  // inventing it; validateConsumerPackage still checks the canonical package pages.
  if (value.entries.length > 10000 || value.algorithmVersion !== 'participation-v8-s1' || value.schemaVersion !== 6 ||
      value.complete !== true || value.sourceComplete !== true || value.totalEntriesExact !== true ||
      value.totalEntries !== value.entries.length || value.publishedEntries !== value.entries.length ||
      !Number.isSafeInteger(value.sourceRevision) || value.sourceRevision < 1 || value.builtRevision !== value.sourceRevision)
    throw Error('Invalid assembled Overall source');
  const seen = new Set();
  for (let offset = 0; offset < value.entries.length; offset += 200) {
    const entries = value.entries.slice(offset, offset + 200);
    const projected = publicOverallBackup({...value, entries}).snapshot.entries;
    for (let index = 0; index < entries.length; index++) {
      const row = entries[index], id = projected[index].userId;
      if (!object(row) || !/^[a-f0-9]{64}$/.test(id || '') || row.userId !== id || seen.has(id))
        throw Error('Invalid assembled Overall identity');
      seen.add(id);
    }
  }
}

function validateTrackArtifact(value, id) {
  if (!Array.isArray(value?.entries) || value.entries.length <= 500 ||
      value.pagination !== undefined || value.paginatedSource !== undefined) {
    publicTrackBackup(value, id);
    return;
  }
  // Frozen/local complete boards have no backend page envelope. Canonical package
  // pages are independently checked below; do not invent backend pagination.
  const projected = authenticatedOverallTrackBackup(value, id), seen = new Set();
  for (const row of projected.entries) {
    const account = row.accountId || row.userId;
    if (!/^[a-f0-9]{64}$/.test(account || '') || seen.has(account) ||
        row.accountId && row.userId && row.accountId !== row.userId)
      throw Error('Invalid materialized track identity');
    seen.add(account);
  }
}

// These are independently reviewed scoped releases. Derive the obligation
// from the selected generation, not an optional flag in a supplied payload.
const scopedCredit = new Map([
  ['public-snapshots102','becc39e208a75539abf855b84077d04dbf38cdfe6b9e7dc06474efc1887a19ec'],
  ['public-snapshots103','880a356673944ba907eb549e82e86f7764f5b1b26eb0d18774abeafbe3a6cd39'],
  ['public-snapshots104','d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4']
]);
export function requireScopedEventAdmission(directory,indexSha256,totals) {
  const expected = scopedCredit.get(directory);
  const overlay = totals?.nativeEventOverlay;
  const predecessor = overlay?.publishedBaseline?.generation;
  if (expected) {
    if (expected!==indexSha256 || overlay?.source!=='trusted-published-rebase' ||
        overlay.permanentSource!=='previous-published-unchanged' ||
        !Number.isSafeInteger(predecessor) || directory!=='public-snapshots'+(predecessor+1))
      throw Error('Unapproved scoped event credit binding');
  } else if (predecessor===101 || predecessor===102 || predecessor===103 || [...scopedCredit.values()].includes(indexSha256)) {
    throw Error('Scoped credit cannot be reused for a different generation');
  }
}

async function validateConsumerPackage(root, directory, index, indexSha256) {
  const equal = async (relative, expected) => {
    if (!isDeepStrictEqual(await json(root, directory + '/' + relative), expected)) throw Error('Invalid consumer artifact: ' + relative);
  };
  if (index.lookupShardsVersion !== 1) throw Error('Invalid lookup shard version');
  await equal('bootstrap-index.json', buildSnapshotBootstrapIndex(index));
  await equal('bootstrap-fast.json', buildSnapshotFastIndex(index));
  for (const [bucket, shard] of buildSnapshotLookupShards(index)) await equal('lookup-shards/' + bucket + '.json', shard);
  for (const required of ['manifest.json', 'coverage.json', 'public-export-summary.json', 'event-totals.json',
    'track-statistics.json', 'snapshot-paging.json', 'overall-manifest.json', 'overall-preview.json'])
    if (!Object.hasOwn(index.files, required)) throw Error('Missing consumer artifact: ' + required);
  {
    // Existing hydration validates logical paths, hashes, codec, decoded JSON/lengths,
    // paging descriptors and omitted-board reconstruction, without writing a temporary tree.
    const snapshot = await readValidatedSnapshot(root, {expectedDirectory: directory, expectedIndexSha256: indexSha256});
    const read = async relative => {
      const entry = snapshot.files.get(relative);
      if (!entry) throw Object.assign(Error('Missing capture file: ' + relative), {code: 'ENOENT'});
      if (entry.decoded.length > decodedConsumerLimit(relative)) throw Error('Invalid capture file: ' + relative);
      // Match disk hydration's fresh parse on every consumer access.
      return JSON.parse(entry.decoded.toString('utf8'));
    };
    const overall = await read('overall.json');
    validateOverallArtifact(overall);
    const totals = await read('event-totals.json');
    requireScopedEventAdmission(directory,indexSha256,totals);
    const coverage = await read('coverage.json'), summary = await read('public-export-summary.json');
    if (!object(coverage) || coverage.schemaVersion !== 1 || typeof coverage.complete !== 'boolean' ||
        !object(summary) || typeof summary.complete !== 'boolean' || !object(summary.counts) ||
        ['profiles','canonical','recordings'].some(key => !Number.isSafeInteger(summary.counts[key]) || summary.counts[key] < 0))
      throw Error('Invalid capture coverage metadata');
    const manifest = await read('manifest.json'), statistics = await read('track-statistics.json');
    if (!object(manifest) || manifest.schemaVersion !== 1 || !object(manifest.tracks) || !object(statistics) || statistics.schemaVersion !== 1)
      throw Error('Invalid capture manifest/statistics');
    const capturedBoards = new Map();
    if (Array.isArray(totals?.entries) && totals.entries.some(row => object(row) && Object.hasOwn(row,'eventHighlights'))) {
      const records = Object.entries(manifest.events || {});
      if (records.length > EVENT_HIGHLIGHT_LIMITS.boards) throw Error('Event highlight board limit exceeded');
      for (const [id, record] of records) {
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || record?.path !== `events/${id}.json` || !Object.hasOwn(index.files,record.path)) continue;
        capturedBoards.set(id, await read(record.path));
      }
    }
    if (object(totals) && Object.hasOwn(totals, 'nativeEventOverlay')) {
      const id = 'permanent-rolling-hills', record = manifest.events?.[id];
      if (!capturedBoards.has(id) && record?.path === `events/${id}.json` && Object.hasOwn(index.files, record.path))
        capturedBoards.set(id, await read(record.path));
    }
    const nativeOverlayValidated = await validateNativeTotalsOverlay(root, totals, manifest, capturedBoards);
    validateTotalsArtifact(totals, capturedBoards, nativeOverlayValidated);
    const paging = await read('snapshot-paging.json');
    const expectedPaging = new Set(['snapshot-paging.json']);
    const tracks = new Map();
    for (const logical of Object.keys(index.files).filter(value => /^tracks\/[a-f0-9]{64}\.json$/.test(value))) {
      const id = logical.slice(7, -5), board = await read(logical);
      validateTrackArtifact(board, id);tracks.set(id, board);
    }
    for (const id of Object.keys(paging.tracks)) if (!tracks.has(id)) tracks.set(id, await read('tracks/' + id + '.json'));
    const validateBoard = async (id, board) => {
      const manifestPath = id ? `track-manifests/${id}.json` : 'overall-manifest.json';
      const saved = await read(manifestPath);
      expectedPaging.add(manifestPath);
      expectedPaging.add(id ? `track-previews/${id}.json` : 'overall-preview.json');
      for (const bound of saved.pageBounds) expectedPaging.add(bound.path);
      if (saved.monolithOmitted) {
        // Hydration has already validated every reconstructed page and descriptor.
        // Paging is lossy for original rank fields, so do not repaginate derived rows.
        const previewPath = id ? `track-previews/${id}.json` : 'overall-preview.json';
        if (!Object.hasOwn(index.files, previewPath)) throw Error('Missing paging preview: ' + previewPath);
        const preview = await read(previewPath), rows = board.entries.slice(0, 15);
        const bounds = {pageNumber: null, offset: 0, count: rows.length, startPosition: rows.length ? 1 : null,
          endPosition: rows.length || null, ...(id ? {minTimeMs: rows[0]?.timeMs ?? null, maxTimeMs: rows.at(-1)?.timeMs ?? null} : {}),
          firstRank: rows[0]?.globalRank ?? null, lastRank: rows.at(-1)?.globalRank ?? null};
        const keys = ['pagingVersion','sourceComplete','totalEntries','totalEntriesExact','publishedEntries','ranksExact',
          'capturedAt','pageSize','pageCount','trackId','schemaVersion','revision','sourceRevision','algorithmVersion','updatedAt','builtAt'];
        if (preview.kind !== (id ? 'track-preview' : 'overall-preview') || preview.previewSize !== 15 ||
            preview.pageNumber !== null || preview.offset !== 0 || preview.count !== rows.length ||
            preview.complete !== (saved.sourceComplete && rows.length === saved.totalEntries) ||
            !isDeepStrictEqual(preview.entries, rows) || !isDeepStrictEqual(preview.bounds, bounds) ||
            !isDeepStrictEqual(preview.pageBounds, saved.pageBounds.map(({path, ...bound}) => bound)) ||
            keys.some(key => Object.hasOwn(saved, key) && !isDeepStrictEqual(preview[key], saved[key])))
          throw Error('Invalid omitted-board preview: ' + previewPath);
        return;
      }
      const source = {...saved.boardMetadata, entries: board.entries};
      const {preview, pages} = id ? buildTrackSnapshotPaging(source, {capturedAt: saved.capturedAt})
        : buildOverallSnapshotPaging(source, {capturedAt: saved.capturedAt});
      const check = async (logical, expected) => {
        if (!Object.hasOwn(index.files, logical) || !isDeepStrictEqual(await read(logical), expected))
          throw Error('Invalid paging consumer artifact: ' + logical);
      };
      await check(manifestPath, buildBoardPageManifest(source, preview, saved.monolithOmitted));
      await check(id ? `track-previews/${id}.json` : 'overall-preview.json', preview);
      for (const page of pages) await check(id ? `track-pages/${id}/${page.pageNumber}.json` : `overall-pages/${page.pageNumber}.json`, page);
      if (!saved.monolithOmitted && !isDeepStrictEqual(saved.boardMetadata, Object.fromEntries(
        Object.entries(board).filter(([key]) => key !== 'entries')))) throw Error('Paging/monolith metadata mismatch');
      // Source and derived pages must contain the same rows, not just matching metadata.
      if (!saved.monolithOmitted) {
        const expected = id ? buildTrackSnapshotPaging(board, {capturedAt: saved.capturedAt}) : buildOverallSnapshotPaging(board, {capturedAt: saved.capturedAt});
        if (!isDeepStrictEqual(expected.pages, pages)) throw Error('Paging/monolith row mismatch');
      }
    };
    await validateBoard(null, overall);
    for (const [id, board] of tracks) {
      validateTrackArtifact(board, id);
      if (Object.hasOwn(paging.tracks, id)) await validateBoard(id, board);
    }
    for (const logical of Object.keys(index.files))
      if (/^(?:overall-(?:manifest|preview)\.json|overall-pages\/|track-(?:manifests|previews|pages)\/)/.test(logical) && !expectedPaging.has(logical))
        throw Error('Unbacked paging consumer artifact: ' + logical);
    // Replay coverage may intentionally be bounded/incomplete. Source coherence is independent.
    if (overall.complete !== true || overall.sourceComplete === false) return {reusable: false, coherenceReason: 'incomplete_overall_source'};
    if (!Array.isArray(overall.trackCatalog)) return {reusable: false, coherenceReason: 'overall_track_catalog_unavailable'};
    for (const row of overall.trackCatalog) {
      const board = tracks.get(row.trackId);
      if (!board || row.updatedAt !== (board.updatedAt ?? board.builtAt ?? 0))
        return {reusable: false, coherenceReason: 'track_binding_mismatch'};
      if (board.complete !== true || board.sourceComplete === false) return {reusable: false, coherenceReason: 'incomplete_track_source'};
    }
    if (manifest.trackSummaryMismatches !== undefined && !Array.isArray(manifest.trackSummaryMismatches)) throw Error('Invalid track mismatch metadata');
    if (manifest.trackSummaryMismatches?.length) return {reusable: false, coherenceReason: 'track_binding_mismatch'};
    if (Object.hasOwn(index.files, 'overall-results.json')) {
      const results = await read('overall-results.json');
      if (!object(results)) throw Error('Invalid Overall results');
      if (['sourceRevision', 'builtRevision', 'updatedAt', 'algorithmVersion'].some(key => results[key] !== overall[key]))
        return {reusable: false, coherenceReason: 'result_binding_mismatch'};
    }
    return {reusable: true, coherenceReason: 'source_bound'};
  }
}

async function bytes(root, relative) {
  const file = path.join(root, relative);
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > FILE_LIMIT) throw Error('Invalid capture file: ' + relative);
  return fs.readFile(file);
}

// Bind the receipt to the existing public package, never to a cache success flag.
export async function captureBinding(root) {
  const pointer = await bytes(root, 'snapshot-current.json');
  const directory = JSON.parse(pointer).currentdir;
  if (!/^public-snapshots[1-9]\d*$/.test(directory)) throw Error('Invalid snapshot pointer');
  if (!(await fs.lstat(path.join(root, directory))).isDirectory()) throw Error('Invalid snapshot directory');
  const indexBytes = await readPrivateSnapshotIndex(path.resolve(root,directory,'index.json'));
  const index = expandFullSnapshotIndex(JSON.parse(indexBytes));
  if (index.schemaVersion !== 1 || index.generation !== Number(directory.slice(16)) ||
      index.encoding !== 'gzip-xor-a7-v1' || !index.files || Array.isArray(index.files) ||
      typeof index.files !== 'object' || !Object.keys(index.files).length) throw Error('Invalid snapshot index');
  const html = await bytes(root, 'index.html');
  if (!html.toString().includes(`name="polytrack-snapshot" content="./${directory}/"`))
    throw Error('Entry point and snapshot pointer disagree');
  const checked = new Set();
  for (const entry of Object.values(index.files)) {
    if (!/^[a-f0-9]{64}$/.test(entry?.sha256 || '') || entry.path !== entry.sha256 + '.bin' ||
        !Number.isSafeInteger(entry.decodedBytes) || entry.decodedBytes < 1 || entry.decodedBytes > 2 * 1024 * 1024)
      throw Error('Invalid immutable snapshot binding');
    if (checked.has(entry.path)) continue;
    if (hash(await bytes(root, directory + '/' + entry.path)) !== entry.sha256) throw Error('Snapshot hash mismatch');
    checked.add(entry.path);
  }
  const catalogBytes = await bytes(root, 'events/public-catalog.json');
  validateCatalog(JSON.parse(catalogBytes.toString('utf8')));
  const validity = await validateConsumerPackage(root, directory, index, hash(indexBytes));
  return {directory, pointerSha256: hash(pointer), indexSha256: hash(indexBytes),
    catalogSha256: hash(catalogBytes), ...validity};
}

export function requestedAfter({requestedAt = '', eventName, schedule, now = Date.now()} = {}) {
  if (requestedAt !== '') {
    const at = timestamp(requestedAt);
    if (!Number.isSafeInteger(at) || at > now) throw Error('Invalid capture request timestamp');
    return at;
  }
  if (eventName !== 'schedule' || schedule !== '20 0 * * *') return null;
  const day = new Date(now); day.setUTCHours(0, 20, 0, 0);
  // A severely delayed daily run crossing midnight must not reuse yesterday's capture.
  return day.getTime() <= now ? day.getTime() : null;
}

export async function checkCapture({root, now = Date.now(), ...request}) {
  const after = requestedAfter({...request, now});
  if (after === null) return {reuse: false, startedAt: now, reason: 'explicit or catalog-only capture'};
  let state;
  try { state = JSON.parse(await bytes(root, STATE)); }
  catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    return {reuse: false, startedAt: now, reason: 'no valid published receipt'};
  }
  if (!object(state) || state.schemaVersion !== 2 || state.reusable !== true || !Number.isSafeInteger(state.startedAt) ||
      !Number.isSafeInteger(state.completedAt) || state.startedAt < after ||
      state.completedAt < state.startedAt || state.completedAt > now)
    return {reuse: false, startedAt: now, reason: 'receipt does not cover this request'};
  const binding = await captureBinding(root);
  if (!binding.reusable) return {reuse: false, startedAt: now, reason: binding.coherenceReason};
  if (Object.entries(binding).some(([key, value]) => state[key] !== value))
    return {reuse: false, startedAt: now, reason: 'published capture binding changed'};
  return {reuse: true, startedAt: now, reason: 'reuse a later successful bounded capture; not an aggregate revision barrier'};
}

export async function recordCapture({root, startedAt, now = Date.now()}) {
  const start = timestamp(startedAt);
  if (!Number.isSafeInteger(start) || start > now) throw Error('Invalid capture start timestamp');
  const state = {schemaVersion: 2, startedAt: start, completedAt: now, ...await captureBinding(root)};
  const temporary = path.join(root, STATE + '.' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temporary, JSON.stringify(state, null, 2) + '\n', {mode: 0o600, flag: 'wx'});
    await fs.rename(temporary, path.join(root, STATE));
  } finally {await fs.unlink(temporary).catch(error => {if (error.code !== 'ENOENT') throw error;});}
  return state;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (process.argv.length !== 3 || !['check', 'record'].includes(mode)) throw Error('Expected check or record');
  const env = process.env, root = process.cwd();
  if (mode === 'record') {
    const state = await recordCapture({root, startedAt: env.CAPTURE_STARTED_AT});
    if (!state.reusable) console.warn('::warning::Capture publication may continue, but its receipt is nonreusable: ' + state.coherenceReason);
  }
  else {
    const result = await checkCapture({root, requestedAt: env.CAPTURE_REQUESTED_AT || '',
      eventName: env.GITHUB_EVENT_NAME, schedule: env.CAPTURE_SCHEDULE});
    console.log(result.reason);
    if (env.GITHUB_OUTPUT) await fs.appendFile(env.GITHUB_OUTPUT,
      `reuse=${result.reuse}\nstarted_at=${result.startedAt}\n`);
    if (env.GITHUB_STEP_SUMMARY) await fs.appendFile(env.GITHUB_STEP_SUMMARY, 'Capture coordination: ' + result.reason + '\n');
  }
}
