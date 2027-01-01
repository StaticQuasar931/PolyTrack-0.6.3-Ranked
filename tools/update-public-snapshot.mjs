import {readPrivateSnapshotIndex,expandFullSnapshotIndex} from './private-snapshot-index.mjs';
import {readCanonicalGroups} from './snapshot-canonical-groups.mjs';
import {loadTrustedPublishedEventTotalsBaseline} from './published-event-totals-baseline.mjs';
import {rememberPublishedHydration} from './retained-native-board-cache.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { decodeSnapshot, publishSnapshot, MAX_DECODED_BYTES } from './snapshot-package.mjs';
import { PUBLIC_SNAPSHOT_LIMITS, runPublicSnapshotBackup } from './public-snapshot-backup.mjs';
import { PublicBackupDeferredError } from './public-backup-fetch.mjs';
import {captureWorkshopStyles} from './capture-workshop-styles.mjs';
import { exportPublicProfilesAndReplays } from './public-profile-replay-export.mjs';
import { createSnapshotExportFetch } from './snapshot-export-auth.mjs';
import { capturePublicEventTotals } from './public-event-totals-backup.mjs';
import { buildProfileSnapshotResults } from './build-profile-snapshot-results.mjs';
import {rebuildSnapshotOverall} from './rebuild-snapshot-overall.mjs';
import {captureOverallProjection, applyCapturedOverallProjection, overallCaptureForBackup, takeMetadataRefusal} from './capture-overall-projection.mjs';
import {readRepositoryVerificationAuthority, verificationAuthority as validateVerificationAuthority} from './verifier/local-snapshot-verification.mjs';
import {nativePolicyFingerprint} from './native-verification-ledger.mjs';
import {createCanonicalRetentionCapture} from './canonical-retention-capture.mjs';
import {assertSnapshotReplayCompleteness,inheritedDeferredReplayCount} from './snapshot-replay-completeness.mjs';
import {eventCatalogHandoffFromEnvironment} from './capture-event-catalog.mjs';
import {writeHydratedFiles} from './hydrated-file-writer.mjs';
import {comparePublishedSnapshotAdditions} from './snapshot-update-additions.mjs';

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOGICAL_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+\.json$/;
const HASH = /^[a-f0-9]{64}$/;
const PAGE_SIZE = 100;
const MAX_RECONSTRUCTION_PAGES = 4096;
const MAX_RECONSTRUCTION_BYTES = 512 * 1024 * 1024;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function containedChild(root, name) {
  const absoluteRoot = path.resolve(root);
  const target = path.resolve(absoluteRoot, name);
  if (path.dirname(target) !== absoluteRoot || path.basename(target) !== name) throw new Error(`Unsafe repository child path: ${name}`);
  return target;
}

function validateBoardManifest(manifest, { kind, logicalPath }) {
  const positiveOrZero = value => Number.isSafeInteger(value) && value >= 0;
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || manifest.kind !== kind ||
      manifest.pagingVersion !== 1 || manifest.sourceLogicalPath !== logicalPath ||
      manifest.fullBoardPath !== (manifest.monolithOmitted ? null : logicalPath) || typeof manifest.monolithOmitted !== 'boolean' ||
      manifest.complete !== (manifest.sourceComplete === true) || typeof manifest.sourceComplete !== 'boolean' ||
      manifest.pageSize !== PAGE_SIZE || !positiveOrZero(manifest.pageCount) ||
      !positiveOrZero(manifest.publishedEntries) ||
      !(manifest.totalEntries === null || positiveOrZero(manifest.totalEntries)) ||
      typeof manifest.totalEntriesExact !== 'boolean' || typeof manifest.ranksExact !== 'boolean' ||
      !(manifest.capturedAt === null || typeof manifest.capturedAt === 'string') ||
      !manifest.boardMetadata || typeof manifest.boardMetadata !== 'object' || Array.isArray(manifest.boardMetadata) ||
      !Array.isArray(manifest.pageBounds) || manifest.pageBounds.length !== manifest.pageCount ||
      manifest.pageCount !== Math.ceil(manifest.publishedEntries / PAGE_SIZE)) {
    throw new Error(`Invalid ${kind} paging manifest: ${logicalPath}`);
  }
  if (manifest.sourceComplete && (manifest.totalEntries !== manifest.publishedEntries || !manifest.totalEntriesExact)) {
    throw new Error(`Incomplete source totals in ${kind}: ${logicalPath}`);
  }
}

function validatePagingCatalog(index, hydrated) {
  const catalogEntry = hydrated.get('snapshot-paging.json');
  const manifestPaths = Object.keys(index.files).filter(logicalPath =>
    /^track-manifests\/[a-f0-9]{64}\.json$/.test(logicalPath));
  const hasOverallManifest = Object.hasOwn(index.files, 'overall-manifest.json');
  if (!catalogEntry) {
    if (manifestPaths.length || hasOverallManifest || Object.keys(index.files).some(logicalPath =>
      /^(?:track-pages|overall-pages)\//.test(logicalPath))) {
      throw new Error('Snapshot paging files exist without snapshot-paging.json');
    }
    return [];
  }
  const catalog = catalogEntry.value;
  if (catalog?.schemaVersion !== 1 || catalog.pagingVersion !== 1 || catalog.pageSize !== PAGE_SIZE ||
      typeof catalog.legacyMonolithCoverageComplete !== 'boolean' || !Array.isArray(catalog.omittedMonoliths) ||
      !catalog.tracks || typeof catalog.tracks !== 'object' || Array.isArray(catalog.tracks) ||
      !(catalog.overall === null || (catalog.overall && typeof catalog.overall === 'object' && !Array.isArray(catalog.overall)))) {
    throw new Error('Invalid snapshot paging catalog');
  }

  const omitted = [];
  const reconstruct = [];
  const expectedTrackIds = new Set(manifestPaths.map(logicalPath => logicalPath.slice('track-manifests/'.length, -'.json'.length)));
  if (Object.keys(catalog.tracks).length !== expectedTrackIds.size) throw new Error('Snapshot paging catalog track coverage mismatch');
  for (const trackId of expectedTrackIds) {
    const manifestPath = `track-manifests/${trackId}.json`;
    const hydratedManifest = hydrated.get(manifestPath);
    if (!hydratedManifest) throw new Error(`Missing track paging manifest: ${manifestPath}`);
    const manifest = hydratedManifest.value;
    validateBoardManifest(manifest, { kind: 'track-manifest', logicalPath: `tracks/${trackId}.json` });
    const descriptor = catalog.tracks[trackId];
    const expected = { manifestPath, fullBoardPath: manifest.fullBoardPath, monolithOmitted: manifest.monolithOmitted,
      pageCount: manifest.pageCount, publishedEntries: manifest.publishedEntries, totalEntries: manifest.totalEntries,
      sourceComplete: manifest.sourceComplete, ranksExact: manifest.ranksExact };
    if (!isDeepStrictEqual(descriptor, expected)) throw new Error(`Snapshot paging catalog mismatch: ${trackId}`);
    if (manifest.monolithOmitted) {
      omitted.push(manifest.sourceLogicalPath);
      reconstruct.push({ manifestPath, manifest, logicalPath: manifest.sourceLogicalPath, kind: 'track-manifest', trackId });
    } else if (!Object.hasOwn(index.files, manifest.sourceLogicalPath)) {
      throw new Error(`Expected track monolith is missing: ${manifest.sourceLogicalPath}`);
    }
  }

  if (hasOverallManifest) {
    const hydratedManifest = hydrated.get('overall-manifest.json');
    if (!hydratedManifest) throw new Error('Missing overall paging manifest');
    const manifest = hydratedManifest.value;
    validateBoardManifest(manifest, { kind: 'overall-manifest', logicalPath: 'overall.json' });
    const expected = { manifestPath: 'overall-manifest.json', fullBoardPath: manifest.fullBoardPath,
      monolithOmitted: manifest.monolithOmitted, pageCount: manifest.pageCount,
      publishedEntries: manifest.publishedEntries, totalEntries: manifest.totalEntries,
      sourceComplete: manifest.sourceComplete, ranksExact: manifest.ranksExact };
    if (!isDeepStrictEqual(catalog.overall, expected)) throw new Error('Snapshot paging catalog overall mismatch');
    if (manifest.monolithOmitted) {
      omitted.push('overall.json');
      reconstruct.push({ manifestPath: 'overall-manifest.json', manifest, logicalPath: 'overall.json', kind: 'overall-manifest' });
    } else if (!Object.hasOwn(index.files, 'overall.json')) {
      throw new Error('Expected overall monolith is missing');
    }
  } else if (catalog.overall !== null) {
    throw new Error('Snapshot paging catalog has an unbacked overall descriptor');
  }

  const listedOmitted = [...catalog.omittedMonoliths].sort();
  const expectedOmitted = omitted.sort();
  if (!isDeepStrictEqual(listedOmitted, expectedOmitted) ||
      catalog.legacyMonolithCoverageComplete !== (expectedOmitted.length === 0)) {
    throw new Error('Snapshot paging catalog omitted-monolith coverage mismatch');
  }
  for (const board of reconstruct) {
    if (Object.hasOwn(index.files, board.logicalPath)) throw new Error(`Omitted monolith is unexpectedly indexed: ${board.logicalPath}`);
  }
  return reconstruct;
}

function reconstructPagedBoard(board, hydrated) {
  const { manifest, logicalPath, kind, trackId } = board;
  const commonKeys = ['pagingVersion', 'sourceComplete', 'totalEntries', 'totalEntriesExact', 'publishedEntries',
    'ranksExact', 'capturedAt', 'pageSize', 'pageCount', ...(trackId ? ['trackId'] : []),
    'schemaVersion', 'revision', 'sourceRevision', 'algorithmVersion', 'updatedAt', 'builtAt'];
  const entries = [];
  for (let index = 0; index < manifest.pageCount; index++) {
    const expectedBound = manifest.pageBounds[index];
    const expectedPath = trackId ? `track-pages/${trackId}/${index + 1}.json` : `overall-pages/${index + 1}.json`;
    const pageCount = Math.min(PAGE_SIZE, manifest.publishedEntries - index * PAGE_SIZE);
    if (!expectedBound || expectedBound.pageNumber !== index + 1 || expectedBound.offset !== index * PAGE_SIZE ||
        expectedBound.count !== pageCount || expectedBound.path !== expectedPath) {
      throw new Error(`Invalid page bounds in ${board.manifestPath}: page ${index + 1}`);
    }
    const payload = hydrated.get(expectedPath)?.value;
    if (!payload || payload.kind !== (trackId ? 'track-page' : 'overall-page') || payload.pageNumber !== index + 1 ||
        payload.offset !== index * PAGE_SIZE || payload.count !== pageCount || !Array.isArray(payload.entries) ||
        payload.entries.length !== pageCount || !isDeepStrictEqual(payload.bounds, Object.fromEntries(
          Object.entries(expectedBound).filter(([key]) => key !== 'path'))) ||
        commonKeys.some(key => Object.hasOwn(manifest, key) && !isDeepStrictEqual(payload[key], manifest[key]))) {
      throw new Error(`Invalid or mixed-generation page: ${expectedPath}`);
    }
    entries.push(...payload.entries);
  }
  if (entries.length !== manifest.publishedEntries) throw new Error(`Incomplete paged board: ${logicalPath}`);
  return { ...manifest.boardMetadata, entries, complete: manifest.sourceComplete,
    totalEntries: manifest.totalEntries, totalEntriesExact: manifest.totalEntriesExact,
    ranksExact: manifest.ranksExact, capturedAt: manifest.capturedAt, _reconstructedFromPages: true };
}

export function reconstructOmittedBoards(index, hydrated) {
  const boards = validatePagingCatalog(index, hydrated);
  const pageCount = boards.reduce((total, board) => total + board.manifest.pageCount, 0);
  const pageBytes = boards.reduce((total, board) => total + board.manifest.pageBounds.reduce((sum, bound) =>
    sum + (hydrated.get(bound.path)?.decoded.byteLength || 0), 0), 0);
  if (pageCount > MAX_RECONSTRUCTION_PAGES || pageBytes > MAX_RECONSTRUCTION_BYTES) {
    throw new Error(`Paged snapshot reconstruction exceeds safety budget (${pageCount} pages, ${pageBytes} bytes)`);
  }
  return boards.map(board => ({ logicalPath: board.logicalPath,
    decoded: Buffer.from(`${JSON.stringify(reconstructPagedBoard(board, hydrated))}\n`, 'utf8') }));
}

// Audit and repair need logical track boards, not a full publisher hydration.
// The caller authenticates each bounded payload against the same expanded index.
export async function readOmittedTrackBoards(index, readDecoded) {
  const metadata = new Map(), result = new Map();
  async function read(key) {
    const decoded = await readDecoded(key, index.files[key]);
    return { value: JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(decoded)) };
  }
  for (const key of Object.keys(index.files)) {
    const page = /^track-pages\/([a-f0-9]{64})\//.exec(key);
    if (page && !Object.hasOwn(index.files, 'tracks/' + page[1] + '.json') &&
        !Object.hasOwn(index.files, 'track-manifests/' + page[1] + '.json')) throw Error('Unbacked track page');
    if (key === 'snapshot-paging.json' || key === 'overall-manifest.json' || /^track-manifests\/[a-f0-9]{64}\.json$/.test(key)) {
      metadata.set(key, await read(key));
    }
  }
  let count = 0, bytes = 0;
  for (const board of validatePagingCatalog(index, metadata)) {
    const {trackId, manifest, logicalPath} = board;
    if (!trackId) continue;
    if (manifest.trackId !== trackId || manifest.boardMetadata.trackId !== trackId) throw Error('Invalid paged track identity');
    const pages = new Map();
    for (let n = 1; n <= manifest.pageCount; n++) {
      const key = 'track-pages/' + trackId + '/' + n + '.json';
      if (!Object.hasOwn(index.files, key)) throw Error('Missing indexed track page');
      bytes += index.files[key].decodedBytes;
      if (++count > MAX_RECONSTRUCTION_PAGES || bytes > MAX_RECONSTRUCTION_BYTES) throw Error('Paged snapshot reconstruction exceeds safety budget');
      pages.set(key, await read(key));
    }
    result.set(logicalPath, reconstructPagedBoard(board, pages));
  }
  return result;
}

export async function mapSnapshotReads16(values, task) {
  const results = new Array(values.length), failures = new Map();
  let next = 0, stopped = false;
  await Promise.all(Array.from({length: Math.min(16, values.length)}, async () => {
    while (!stopped && next < values.length) {
      const index = next++;
      try { results[index] = await task(values[index], index); }
      catch (error) { failures.set(index, error); stopped = true; }
    }
  }));
  if (failures.size) throw failures.get(Math.min(...failures.keys()));
  return results;
}

// Read-only validation grants no native hydration/cache authority.
export async function readValidatedSnapshot(root, {expectedDirectory = null, expectedIndexSha256 = null} = {}) {
  const pointerBytes = await fs.readFile(path.join(root, 'snapshot-current.json'));
  const pointer = JSON.parse(pointerBytes);
  if (typeof pointer.currentdir !== 'string' || !/^public-snapshots[1-9]\d*$/.test(pointer.currentdir)) {
    throw new Error('Current snapshot pointer is invalid');
  }
  const generationDirectory = containedChild(root, pointer.currentdir);
  const indexBytes = await readPrivateSnapshotIndex(path.join(generationDirectory, 'index.json'));
  if (expectedDirectory !== null && pointer.currentdir !== expectedDirectory ||
      expectedIndexSha256 !== null && sha256(indexBytes) !== expectedIndexSha256)
    throw new Error('Snapshot changed before read-only hydration');
  const index = expandFullSnapshotIndex(JSON.parse(indexBytes.toString('utf8')));
  const pointerGeneration = Number(pointer.currentdir.replace('public-snapshots', ''));
  if (index.schemaVersion !== 1 || index.encoding !== 'gzip-xor-a7-v1' || index.generation !== pointerGeneration ||
      !index.files || typeof index.files !== 'object' || Array.isArray(index.files)) {
    throw new Error('Current snapshot index is invalid');
  }
  const names = new Map();
  const checkName = logicalPath => {
    if (logicalPath === 'export-progress.json' || !LOGICAL_PATH.test(logicalPath) || logicalPath.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error(`Unsafe logical snapshot path: ${logicalPath}`);
    }
    const parts = logicalPath.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const name = parts.slice(0, i).join('/'), key = name.toLowerCase(), file = i === parts.length, prior = names.get(key);
      if (prior && (file || prior.file || prior.name !== name)) throw new Error('Duplicate or conflicting snapshot path: ' + logicalPath);
      names.set(key, {name, file});
    }
  };
  const records = Object.entries(index.files);
  for (const [logicalPath] of records) checkName(logicalPath);
  const hydrated = await mapSnapshotReads16(records, async ([logicalPath, item]) => {
    if (!item || typeof item.path !== 'string' || item.path !== `${item.sha256}.bin` || !HASH.test(item.sha256) ||
        !Number.isSafeInteger(item.decodedBytes) || item.decodedBytes < 0 || item.decodedBytes > MAX_DECODED_BYTES) {
      throw new Error(`Invalid snapshot index entry: ${logicalPath}`);
    }
    const payloadName = path.basename(item.path);
    if (payloadName !== item.path) throw new Error(`Unsafe snapshot payload path: ${item.path}`);
    const encoded = await fs.readFile(path.join(generationDirectory, payloadName));
    if (sha256(encoded) !== item.sha256) throw new Error(`Snapshot payload hash mismatch: ${logicalPath}`);
    const decoded = Buffer.from(await decodeSnapshot(encoded));
    if (decoded.byteLength !== item.decodedBytes || decoded.byteLength > MAX_DECODED_BYTES) throw new Error(`Snapshot decoded size mismatch: ${logicalPath}`);
    return { logicalPath, decoded, value: JSON.parse(decoded.toString('utf8')) };
  });
  const hydratedByPath = new Map(hydrated.map(item => [item.logicalPath, item]));
  const members = await readCanonicalGroups(index, async name => hydratedByPath.get(name).decoded);
  if (members) {
    for (const name of hydratedByPath.keys()) {
      if (name.startsWith('canonical/_groups/')) hydratedByPath.delete(name);
    }
    for (const [logicalPath, decoded] of members) {
      checkName(logicalPath);
      hydratedByPath.set(logicalPath, {logicalPath, decoded, value: JSON.parse(decoded.toString('utf8'))});
    }
  }
  for (const reconstructed of reconstructOmittedBoards(index, hydratedByPath)) {
    checkName(reconstructed.logicalPath); hydrated.push(reconstructed); hydratedByPath.set(reconstructed.logicalPath, reconstructed);
  }
  if (!(await fs.readFile(path.join(root, 'snapshot-current.json'))).equals(pointerBytes) ||
      !(await readPrivateSnapshotIndex(path.join(generationDirectory, 'index.json'))).equals(indexBytes))
    throw new Error('Snapshot changed during read-only hydration');
  return {directory: pointer.currentdir, index, indexSha256: sha256(indexBytes), files: hydratedByPath};
}

export async function hydrateStaging(root, stagingDirectory) {
  const snapshot = await readValidatedSnapshot(root), hydrated = [...snapshot.files.values()];
  await writeHydratedFiles(stagingDirectory, hydrated);
  rememberPublishedHydration(root,hydrated,snapshot.directory);
  return { directory: snapshot.directory, files: hydrated.length };
}

async function readJsonIfPresent(filePath) {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

const STAGING_BASE_FILE = 'snapshot-staging-base.json';

async function writeStagingBase(root, generation) {
  const reports = path.join(root, 'local-reports');
  await fs.mkdir(reports, { recursive: true });
  const destination = path.join(reports, STAGING_BASE_FILE);
  const temporary = `${destination}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify({ schemaVersion: 1, generation })}\n`, { flag: 'wx' });
  await fs.rename(temporary, destination);
}

async function mergeMissingJson(source, destination) {
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Staging directory cannot contain symlinks: ${entry.name}`);
    if (entry.isDirectory()) {
      await fs.mkdir(destinationPath, { recursive: true });
      await mergeMissingJson(sourcePath, destinationPath);
    } else if (entry.isFile() && entry.name.endsWith('.json') && LOGICAL_PATH.test(entry.name)) {
      try { await fs.lstat(destinationPath); continue; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      await fs.mkdir(path.dirname(destinationPath), { recursive: true });
      await fs.copyFile(sourcePath, destinationPath);
    }
  }
}

async function rebaseStaging(root, stagingDirectory, currentDirectory, currentGeneration) {
  const parent = path.dirname(stagingDirectory);
  const temporary = path.join(parent, `.snapshot-staging-rebase-${process.pid}-${Date.now()}`);
  await hydrateStaging(root, temporary);
  await mergeMissingJson(stagingDirectory, temporary);

  const marker = await readJsonIfPresent(path.join(parent, STAGING_BASE_FILE));
  const oldBase = Number.isSafeInteger(marker?.generation) ? `public-snapshots${marker.generation}` : 'unknown';
  const history = path.join(root, 'local-reports', 'snapshot-history');
  await fs.mkdir(history, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(history, `staging-${oldBase}-before-${currentDirectory}-${stamp}-${process.pid}`);
  let movedOldStage = false;
  try {
    await fs.rename(stagingDirectory, backup);
    movedOldStage = true;
    await fs.rename(temporary, stagingDirectory);
    await fs.writeFile(path.join(backup, 'snapshot-rebase.json'), `${JSON.stringify({
      schemaVersion: 1,
      previousBase: oldBase,
      rebasedTo: currentDirectory,
      policy: 'The old stage and export-progress checkpoint are retained intact. Missing JSON paths are copied into the new stage; files already present in the newer public baseline take precedence.',
    }, null, 2)}\n`, { flag: 'wx' });
    await writeStagingBase(root, currentGeneration);
  } catch (error) {
    if (movedOldStage) {
      const failedStage = path.join(parent, `.snapshot-staging-failed-${process.pid}-${Date.now()}`);
      await fs.rename(stagingDirectory, failedStage).catch(() => {});
      await fs.rename(backup, stagingDirectory).catch(() => {});
      await fs.rm(failedStage, { recursive: true, force: true }).catch(() => {});
    }
    await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  return { directory: currentDirectory, backup: path.basename(backup) };
}

export function makeCoverage(overall, manifest, exportResult, previousCoverage, savedExportSummary, evidence = {}) {
  const replayCount = manifest?.eventReplays && typeof manifest.eventReplays === 'object'
    ? Object.keys(manifest.eventReplays).length
    : Number.isSafeInteger(manifest?.eventReplays) ? manifest.eventReplays : null;
  const backup = {
    overallComplete: overall?.complete === true,
    overallEntries: Number.isSafeInteger(overall?.entries?.length) ? overall.entries.length : null,
    tracksKnown: Number.isSafeInteger(manifest?.trackIdsKnown) ? manifest.trackIdsKnown : null,
    tracksPresent: Number.isSafeInteger(manifest?.trackBackupsPresent) ? manifest.trackBackupsPresent : null,
    tracksMissing: Number.isSafeInteger(manifest?.trackBackupsMissing) ? manifest.trackBackupsMissing : null,
    eventsKnown: Array.isArray(manifest?.selectedEventIds) ? manifest.selectedEventIds.length : null,
    eventsPresent: manifest?.events && typeof manifest.events === 'object'
      ? Object.values(manifest.events).filter(item => item?.path).length : null,
    eventsMissing: Number.isSafeInteger(manifest?.eventsMissing) ? manifest.eventsMissing : null,
    eventReplays: replayCount,
    ...(manifest?.replayCoverage ? {eventPlayback: manifest.replayCoverage} : {}),
    ...(manifest?.pendingPlaybackCoverage ? {pendingPlaybacks: manifest.pendingPlaybackCoverage} : {}),
    deferred: manifest?.deferred === true,
  };
  const liveCoverage = exportResult?.coverage || exportResult?.totalCoverage;
  const savedCoverage = savedExportSummary?.coverage || savedExportSummary?.totalCoverage;
  const profileReplay = exportResult ? {
    requested: true,
    complete: exportResult.complete === true && liveCoverage?.complete === true &&
      (liveCoverage.invalid ?? 0) === 0 && (liveCoverage.missing ?? 0) === 0,
    counts: exportResult.counts || null,
    scanned: Number.isSafeInteger(exportResult.scanned) ? exportResult.scanned : null,
    coverage: liveCoverage || null,
    budgetReached: exportResult.budgetReached === true,
    incompletePage: exportResult.incompletePage === true,
  } : savedExportSummary && typeof savedExportSummary === 'object' ? {
    requested: true,
    complete: savedExportSummary.complete === true &&
      savedCoverage?.complete === true && (savedCoverage.invalid ?? 0) === 0 && (savedCoverage.missing ?? 0) === 0,
    counts: savedExportSummary.counts || null,
    scanned: Number.isSafeInteger(savedExportSummary.scanned) ? savedExportSummary.scanned : null,
    coverage: savedCoverage || null,
    budgetReached: savedExportSummary.budgetReached === true,
    incompletePage: savedExportSummary.incompletePage === true,
  } : previousCoverage?.profileReplay && typeof previousCoverage.profileReplay === 'object'
    ? previousCoverage.profileReplay : { requested: false, complete: false };
  const priorProvenance = previousCoverage?.profileReplay?.provenance;
  const exportSummary = savedExportSummary || (!exportResult ? priorProvenance : null);
  const replay = evidence.replay || null, profiles = evidence.profiles || null;
  const legacyExceptions = replay ? replay.legacyReplayUnavailable ?? 0 : null;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const currentStaging = {
    scope: 'current-staged-publication',
    status: replay && profiles ? 'validated-and-profile-results-built' : 'not-yet-validated',
    binding: {parsedManifestJsonSha256: evidence.parsedManifestJsonSha256 || null,
      scope: 'parsed-manifest-json-only-not-full-snapshot', snapshotCaptureDigest: null},
    counts: {
      profileResultAccounts: count(profiles?.profiles), normalBoardResultReferences: count(profiles?.results),
      normalBoards: count(profiles?.boards), normalReplayKnownBindings: count(replay?.normal?.known),
      normalReplayValidatedBindings: count(replay?.normal?.available),
      fullCanonicalSourceRows: count(manifest?.fullCanonicalCapture?.sourceRows),
      fullCanonicalStagingRows: count(manifest?.fullCanonicalCapture?.stagingRows),
      verifiedLaneManifestReferences: replayCount,
      eventBothLaneKnownBindings: count(replay?.events?.known),
      eventBothLaneValidatedBindings: count(replay?.events?.published),
    },
    sourceGaps: {tracksMissing: backup.tracksMissing, eventsMissing: backup.eventsMissing},
    legacyReplayExceptions: legacyExceptions,
    replayValidationComplete: replay?.complete === true,
    replayValidation: replay,
    complete: Boolean(replay && profiles && replay.complete === true && legacyExceptions === 0 &&
      backup.overallComplete && backup.tracksMissing === 0 && backup.eventsMissing === 0),
  };
  return {
    schemaVersion: 1,
    complete: backup.overallComplete && backup.tracksMissing === 0 && backup.eventsMissing === 0 && profileReplay.complete && backup.pendingPlaybacks?.complete !== false && backup.eventPlayback?.complete !== false &&
      (!replay || replay.complete === true && legacyExceptions === 0),
    backup,
    profileReplay: {...profileReplay, scope: 'historical-public-export',
      provenance: {kind: exportResult ? 'current-run-export-result' : savedExportSummary ? 'retained-export-summary' : 'retained-coverage',
        countsDescribe: 'export-time-inventory-not-current-staging',
        capturedAt: exportSummary?.capturedAt || null,
        profilesCapturedAt: exportSummary?.profilesCapturedAt || null,
        replaysCapturedAt: exportSummary?.replaysCapturedAt || null}},
    currentStaging,
  };
}

async function updateMeta(root, generationDirectory, previousDirectory) {
  const indexPath = path.join(root, 'index.html');
  let html = await fs.readFile(indexPath, 'utf8');
  const meta = `<meta name="polytrack-snapshot" content="./${generationDirectory}/">`;
  const expression = /<meta\s+name=["']polytrack-snapshot["'][^>]*>/i;
  html = expression.test(html) ? html.replace(expression, meta) : html.replace(/<head\b[^>]*>/i, match => `${match}\n    ${meta}`);
  if (!html.includes(meta)) throw new Error('Could not insert snapshot meta tag into index.html');
  const packageIndex=await readPrivateSnapshotIndex(path.join(root,generationDirectory,'index.json')).then(bytes=>JSON.parse(bytes),error=>{if(error.code==='ENOENT')return null;throw error;});
  const publication=Number.isSafeInteger(packageIndex?.publishedAt)&&packageIndex.publishedAt>0
    ?{generation:packageIndex.generation,publishedAt:packageIndex.publishedAt}:null;
  const publicationTag=/<meta\s+name=["']polytrack-snapshot-publication["'][^>]*>/i;
  if(publication){
    const tag="<meta name=\"polytrack-snapshot-publication\" content='"+JSON.stringify(publication)+"'>";
    html=publicationTag.test(html)?html.replace(publicationTag,tag):html.replace(meta,meta+'\n    '+tag);
  }else if(publicationTag.test(html)){
    const tag=html.match(publicationTag)[0],content=/content='([^']+)'/.exec(tag)?.[1];
    let same=false;try{same=JSON.parse(content).generation===packageIndex?.generation;}catch{}
    if(!same)html=html.replace(publicationTag,'');
  }

  const statsTag=/<meta\s+name=["']polytrack-snapshot-stats["'][^>]*>/i;
  if(previousDirectory && previousDirectory!==generationDirectory){
    const additions=await comparePublishedSnapshotAdditions(root,previousDirectory,generationDirectory).catch(()=>null);
    if(additions){
      const tag='<meta name="polytrack-snapshot-stats" content='+String.fromCharCode(39)+JSON.stringify(additions)+String.fromCharCode(39)+'>';
      html=statsTag.test(html)?html.replace(statsTag,tag):html.replace(meta,meta+'\n    '+tag);
    }else html=html.replace(statsTag,'');
  }else if(!previousDirectory) html=html.replace(statsTag,'');
  const temporary = `${indexPath}.${process.pid}.tmp`;
  await fs.writeFile(temporary, html, { flag: 'wx' });
  await fs.rename(temporary, indexPath);
}

async function moveIntoHistory(root, sourceName, destinationName) {
  const source = containedChild(root, sourceName);
  const history = containedChild(root, 'local-reports');
  const historyDirectory = path.join(history, 'snapshot-history');
  await fs.mkdir(historyDirectory, { recursive: true });
  const destination = path.join(historyDirectory, destinationName);
  try { await fs.lstat(source); } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  try { await fs.lstat(destination); return false; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.rename(source, destination);
  return true;
}

const transientCaptureStatuses = new Set([408, 429, 500, 502, 503, 504]);
const transientNetworkError = error => ['AbortError', 'TimeoutError'].includes(error?.name) ||
  error instanceof TypeError && ['fetch failed', 'terminated'].includes(error.message);

// Preserve typed deferrals before the replay exporter turns HTTP failures into ordinary errors.
function replayCaptureFetch(fetchImpl) {
  const read = async work => {
    try { return await work(); }
    catch (error) {
      if (!transientNetworkError(error)) throw error;
      throw new PublicBackupDeferredError('Replay export network request interrupted');
    }
  };
  return async (...args) => {
    const response = await read(() => fetchImpl(...args));
    if (transientCaptureStatuses.has(response.status)) {
      throw new PublicBackupDeferredError('Replay export service temporarily unavailable', response.status);
    }
    return {ok: response.ok, status: response.status, text: () => read(() => response.text())};
  };
}

export async function reportCaptureOutcome(result, {env = process.env, log = console.log} = {}) {
  if (typeof result?.deferred !== 'boolean') throw new Error('Invalid public capture outcome');
  const status = result.deferred ? 'deferred' : 'complete';
  if (env.GITHUB_OUTPUT) await fs.appendFile(env.GITHUB_OUTPUT, 'capture_status=' + status + '\n');
  if (result.deferred) {
    const message = 'Public capture deferred. Repository publication skipped; the prior published package and private retry ledger are retained. No immediate retry was started.';
    log('::warning::' + message);
    const coverage = /^Track account coverage regressed for [a-f0-9]{64}: ([1-9][0-9]*) prior accounts missing; reviewed removal or replacement evidence required(?: \(direct recheck (?:missing|incomplete|older)\))?$/.exec(result.reason || '');
    const detail = coverage ? ' A track source omitted ' + coverage[1] + ' previously published racers. Capture stopped before offline verification.' : '';
    if (env.GITHUB_STEP_SUMMARY) await fs.appendFile(env.GITHUB_STEP_SUMMARY, '## Public capture deferred\n' + message + detail + '\n');
  }
  return result;
}

const metadataStops = new WeakMap();
export function takeScheduledMetadataStop(result) {
  const observation = metadataStops.get(result);
  metadataStops.delete(result);
  return observation;
}

export function updatePublicSnapshot(options){
  return runSnapshot(options);
}

// No generation publication, pointer mutation or workflow output on this path.
export function stagePublicSnapshot(options,stage){
  if(!stage||typeof stage.captureWorkshop!=='function'||typeof stage.verifyWorkshop!=='function'||typeof stage.checkCoverage!=='function')
    throw Error('Capture-only requires current Workshop capture and strict coverage checks');
  return runSnapshot({...options,env:{}},stage);
}

async function runSnapshot({ root = moduleRoot, offline = false, fullPublic = false, refreshReplays = false, replayDocumentLimit = null,
  capture = runPublicSnapshotBackup, captureTotals = capture === runPublicSnapshotBackup ? capturePublicEventTotals : null,
  captureOverall = capture === runPublicSnapshotBackup ? captureOverallProjection : null, overallCaptureOptions = {},
  calculateOverall = capture === runPublicSnapshotBackup ? rebuildSnapshotOverall : null,
  captureOptions = {}, exportPublic = exportPublicProfilesAndReplays, exportFetch = fetch, exportAuth = {}, log = console.log,
  verificationAuthority: authorityOverride, nativePhaseOptions = {}, captureCheckpoint = null, reapplyStoredProofs = false,
  env = process.env,
  resolveSourceCommit = root => execFileSync('git',['rev-parse','--verify','HEAD'],
    {cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim(),
  prepareNativeCapture = async options => (await import('./native-snapshot-phase.mjs')).prepareNativeSnapshotCapture(options),
  nativePhase = async options => (await import('./native-snapshot-phase.mjs')).runNativeSnapshotPhase(options) } = {}, stage=null) {
  if(captureCheckpoint!==null && typeof captureCheckpoint!=='function')throw Error('Invalid capture checkpoint capability');
  if (replayDocumentLimit !== null && (!Number.isInteger(replayDocumentLimit) || replayDocumentLimit < 1 || replayDocumentLimit > 2000 ||
      refreshReplays !== true || fullPublic !== false || offline !== false)) {
    throw new RangeError('replayDocumentLimit requires an integer from 1 to 2000 and an online replay-only refresh');
  }
  const absoluteRoot = path.resolve(root);
  const authority = await readRepositoryVerificationAuthority(absoluteRoot, authorityOverride ?? env.VERIFICATION_AUTHORITY);
  if(stage&&(offline||authority!=='snapshot-native'||captureCheckpoint===null||
    await fs.lstat(path.join(absoluteRoot,'.git')).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;})))
    throw Error('Capture-only requires native acquisition, durable checkpointing and an isolated root without Git');
  if(typeof reapplyStoredProofs!=='boolean'||reapplyStoredProofs&&(!offline||authority!=='firestore'))throw Error('Stored proof reapplication requires offline stored-proof mode');
  const stagingDirectory = path.join(absoluteRoot, 'local-reports', 'snapshot-staging');
  const historyDirectory = path.join(absoluteRoot, 'local-reports', 'snapshot-history');
  const stageStat = await fs.stat(stagingDirectory).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  let backupResult = null;
  let exportResult = null;
  const defer = (phase, result) => {
    const summary = {deferred: true, published: false, phase, reason: result.reason || result.message,
      status: result.status ?? null, previousPackagePreserved: true};
    log(JSON.stringify({updatePublicSnapshot: summary}));
    return summary;
  };
  const pointer = await readJsonIfPresent(path.join(absoluteRoot, 'snapshot-current.json'));
  if (pointer) {
    const match = /^public-snapshots([1-9]\d*)$/.exec(pointer.currentdir || '');
    if (!match) throw new Error('Current snapshot pointer is invalid');
    const generation = Number(match[1]);
    const marker = await readJsonIfPresent(path.join(absoluteRoot, 'local-reports', STAGING_BASE_FILE));
    if (!stageStat) {
      await hydrateStaging(absoluteRoot, stagingDirectory);
      await writeStagingBase(absoluteRoot, generation);
    } else if (marker?.schemaVersion !== 1 || marker.generation !== generation) {
      if (offline) throw new Error('Offline staging base does not match the published generation; restore its exact capture base before packaging');
      await rebaseStaging(absoluteRoot, stagingDirectory, pointer.currentdir, generation);
    }
  } else if (!stageStat) {
    if (offline) throw new Error('Offline packaging needs staging data or a current packed generation');
    await fs.mkdir(stagingDirectory, { recursive: true });
  }
  // A stored-proof publication overlay is independent of server verification.
  // Pin and prepare its retained source before any capture can overwrite it.
  const ledgerPointer = await fs.lstat(path.join(absoluteRoot,'verification-ledger-current.json')).then(()=>true,error=>{
    if(error.code==='ENOENT')return false;throw error;
  });
  const proofPhase = authority === 'snapshot-native' || ledgerPointer;
  let sourceCommit;
  if(proofPhase){
    sourceCommit = nativePhaseOptions.sourceCommit ?? env.SNAPSHOT_NATIVE_SOURCE_COMMIT ?? await resolveSourceCommit(absoluteRoot);
    if(!/^[a-f0-9]{40}$/.test(sourceCommit||''))throw Error('A pinned snapshot source commit is required before capture');
    if(env.GITHUB_ENV)await fs.appendFile(env.GITHUB_ENV,'SNAPSHOT_NATIVE_SOURCE_COMMIT='+sourceCommit+'\n');
  }
  let retainedIndexSha256 = null;
  let publishedEventTotalsBaseline=nativePhaseOptions.publishedEventTotalsBaseline??null;
  if(proofPhase&&!publishedEventTotalsBaseline){
    const current=await readJsonIfPresent(path.join(absoluteRoot,'snapshot-current.json'));
    if(current&&/^public-snapshots[1-9][0-9]*$/.test(current.currentdir||'')){
      const indexBytes=await readPrivateSnapshotIndex(path.join(absoluteRoot,current.currentdir,'index.json')),index=expandFullSnapshotIndex(JSON.parse(indexBytes));
      retainedIndexSha256 = sha256(indexBytes);
      if(index.files?.['event-totals.json'])publishedEventTotalsBaseline=await loadTrustedPublishedEventTotalsBaseline({root:absoluteRoot,expectedGeneration:Number(current.currentdir.slice(16)),expectedIndexSha256:retainedIndexSha256});
    }
  }
  const nativeCapture = proofPhase
    ? await prepareNativeCapture({root:absoluteRoot, directory:stagingDirectory}) : null;
  let reusePackagedOverlay = false;
  if(offline && authority === 'firestore' && ledgerPointer && !reapplyStoredProofs){
    const retained = await readJsonIfPresent(path.join(stagingDirectory,'manifest.json'));
    if(retained?.nativeVerificationLedger){
      if(retained.nativeVerificationLedger.manifestHash !== nativeCapture?.ledger?.manifestHash)
        throw Error('Offline stored-proof overlay is stale; pristine source is required before reapplying');
      if(retained.nativeVerificationLedger.policyFingerprint !== nativePolicyFingerprint(nativeCapture.policy))
        throw Error('Offline stored-proof overlay policy is missing or stale; pristine source and policy revalidation are required');
      reusePackagedOverlay = true;
    }else{
      const totals = await readJsonIfPresent(path.join(stagingDirectory,'event-totals.json'));
      if(totals?.nativeEventOverlay)throw Error('Overlaid event totals have no matching stored-proof manifest');
    }
  }
  const replayReadLimit=fullPublic?2000:(replayDocumentLimit??100);
  const canonicalRetention=!offline&&authority==='snapshot-native'&&capture===runPublicSnapshotBackup&&
    replayReadLimit>1&&env.FIREBASE_VERIFIER_SERVICE_ACCOUNT?createCanonicalRetentionCapture({
      ledger:nativeCapture.ledger,policy:nativeCapture.policy,credential:env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,readLimit:replayReadLimit,
      manualRecovery:env.GITHUB_EVENT_NAME==='workflow_dispatch'&&replayDocumentLimit===1000&&!fullPublic,quarantineChanged:!fullPublic}):null;
  if (!offline) {
    let latest=null;
    if(captureOverall){
      try{latest=await captureOverall({auth:{...exportAuth,fetchImpl:exportFetch},...overallCaptureOptions,
        retainedIndexSha256,scheduledCapture:env.GITHUB_EVENT_NAME==='schedule'});}
      catch(error){
        if(!(error instanceof PublicBackupDeferredError))throw error;
        const result=defer('overall-source',error);
        const proof=takeMetadataRefusal(error);
        if(proof && !stage && refreshReplays && !fullPublic && captureOverall===captureOverallProjection &&
            capture===runPublicSnapshotBackup && proof.retainedIndexSha256===retainedIndexSha256 &&
            env.GITHUB_EVENT_NAME==='schedule' && sourceCommit===env.GITHUB_SHA) {
          metadataStops.set(result,Object.freeze({proof,sourceCommit,root:absoluteRoot}));
          Object.freeze(result);
        }
        return result;
      }
    }
    const catalogHandoff = env.EVENT_CATALOG_HANDOFF_FILE ? eventCatalogHandoffFromEnvironment({env,
      sourceCommit:await resolveSourceCommit(absoluteRoot)}) : null;
    const manualRequiredTrackFetches = env.GITHUB_EVENT_NAME==='workflow_dispatch' && replayDocumentLimit===1000 && !fullPublic;
    backupResult=await capture({...(manualRequiredTrackFetches ? {trackFetchLimit:PUBLIC_SNAPSHOT_LIMITS.manualRequiredTrackFetches,manualRequiredTrackFetches:true}:{}),...captureOptions,directory:stagingDirectory,log,
      ...(canonicalRetention?{reconcileCanonicalTrack:canonicalRetention.reconcile}:{}),
      ...(catalogHandoff?{catalogHandoff}:{}),
      ...(nativeCapture?{nativeVerification:nativeCapture}:{}),
      ...(latest?{capturedOverall:overallCaptureForBackup(latest),confirmedTracks:latest.confirmedTracks,capturedTracks:latest.capturedTracks}:{})});
    if(backupResult?.deferred===true)return defer('snapshots',backupResult);
    if(latest){
      await applyCapturedOverallProjection({directory:stagingDirectory,capture:latest});
      backupResult=await readJsonIfPresent(path.join(stagingDirectory,'manifest.json'));
      log(JSON.stringify({overallCapture:latest.report}));
      if(calculateOverall && !proofPhase){
        const calculation=await calculateOverall({directory:stagingDirectory});
        backupResult=await readJsonIfPresent(path.join(stagingDirectory,'manifest.json'));
        log(JSON.stringify({offlineOverall:calculation}));
      }
    }
    if (captureTotals) {
      let totalsResult;
      try { totalsResult = await captureTotals({ directory: stagingDirectory, log }); }
      catch (error) {
        if (!(error instanceof PublicBackupDeferredError)) throw error;
        return defer('event-totals', error);
      }
      if (totalsResult?.deferred === true) return defer('event-totals', totalsResult);
      if (totalsResult?.deferred !== false) throw new Error('Invalid public event totals capture outcome');
    }
  }
  // Only scheduled/explicit GitHub capture reads changed Workshop saves. Offline
  // publication and local full captures retain the last captured Workshop directory.
  let equipped=null;
  if(stage){
    equipped=await stage.captureWorkshop(stagingDirectory);
    await stage.verifyWorkshop(stagingDirectory,equipped);
  }else if(!offline&&capture===runPublicSnapshotBackup&&env.FIREBASE_VERIFIER_SERVICE_ACCOUNT){
    try{
      const workshop=await captureWorkshopStyles(stagingDirectory,createSnapshotExportFetch({...exportAuth,serviceAccount:env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,fetchImpl:exportFetch}));
      log(JSON.stringify({workshopCapture:workshop}));
    }catch{
      log('Workshop changes could not be captured; retaining the previous Workshop directory.');
    }
  }

  // Offline packaging never issues credentials or live reads, even with refresh flags.
  if (!offline && (fullPublic || refreshReplays)) {
    const previousProgress = await readJsonIfPresent(path.join(stagingDirectory, 'export-progress.json'));
    const previousSummary = await readJsonIfPresent(path.join(stagingDirectory, 'public-export-summary.json'));
    const startFullSnapshot = fullPublic && previousProgress?.fullSnapshotPending !== true;
    try {
      exportResult = await exportPublic({ directory: stagingDirectory, snapshotDirectory: stagingDirectory, maxDocuments: replayReadLimit-(canonicalRetention?.usedDocuments()||0),
        fullSnapshot: startFullSnapshot, includeProfiles: fullPublic, includePendingReplays:true, retryInvalidAfterMs:3600000,
        fetchImpl: replayCaptureFetch(createSnapshotExportFetch({ ...exportAuth, fetchImpl: exportFetch })), log });
    } catch (error) {
      if (!(error instanceof PublicBackupDeferredError)) throw error;
      return defer('replays', error);
    }
    const capturedAt = new Date().toISOString();
    const summary={counts:exportResult.counts,scanned:exportResult.scanned,capturedAt,
      profilesCapturedAt:fullPublic ? capturedAt : previousSummary?.profilesCapturedAt || previousSummary?.capturedAt || null,
      replaysCapturedAt:capturedAt,
      coverage:exportResult.coverage||exportResult.totalCoverage,complete:exportResult.complete===true,
      budgetReached:exportResult.budgetReached===true,incompletePage:exportResult.incompletePage===true};
    await fs.writeFile(path.join(stagingDirectory,'public-export-summary.json'),JSON.stringify(summary)+'\n');
  }

  if(!offline && authority==='snapshot-native' && capture===runPublicSnapshotBackup &&
      env.GITHUB_EVENT_NAME==='workflow_dispatch' && replayDocumentLimit===1000 && !fullPublic){
    const {deferMissingNormalReplayRows}=await import('./defer-missing-normal-replays.mjs');
    log(JSON.stringify({missingNormalReplayRepair:await deferMissingNormalReplayRows({root:absoluteRoot,directory:stagingDirectory})}));
  }

  if(canonicalRetention)log(JSON.stringify({canonicalRetention:canonicalRetention.report(),sharedReplayDocumentLimit:replayReadLimit}));
  if(stage){
    await stage.checkCoverage(stagingDirectory);
    await stage.verifyWorkshop(stagingDirectory,equipped);
    await captureCheckpoint({directory:stagingDirectory,sourceCommit});
    const {verifyNativeSnapshotPhase}=await import('./native-snapshot-phase.mjs');
    const pending=await verifyNativeSnapshotPhase({...nativePhaseOptions,root:absoluteRoot,publicationRoot:absoluteRoot,
      directory:stagingDirectory,sourceCommit,targetScope:'all',targetTrackIds:undefined,
      reuseOnly:false,captureContext:nativeCapture,publishedEventTotalsBaseline});
    try{
      if(!pending.receipt.verificationComplete||!pending.receipt.sourceCoverage?.complete)throw Error('Capture-only proof coverage incomplete');
      const destination=path.join(absoluteRoot,'local-reports','verified-capture-only');
      const compilation=await pending.freezePrivate(destination);
      const candidate=path.join(destination,'candidate');
      if(!compilation.complete||compilation.backendReads!==0||compilation.backendWrites!==0)
        throw Error('Capture-only compilation did not establish complete offline coverage');
      await stage.checkCoverage(candidate);
      await assertSnapshotReplayCompleteness(candidate);
      await stage.verifyWorkshop(candidate,equipped,{derived:true});
      return {deferred:false,published:false,candidate,ledger:path.join(destination,'ledger'),
        nativeVerification:pending.receipt,workshop:equipped};
    }finally{await pending.dispose();}
  }
  let nativeVerification = null;
  if (reusePackagedOverlay) {
    nativeVerification = {authority,reuseOnly:true,reusedOverlay:true,
      ledgerManifestHash:nativeCapture.ledger.manifestHash,backendReads:0,backendWrites:0};
    log(JSON.stringify({nativeVerification}));
  } else if (proofPhase) {
    if(captureCheckpoint){
      await captureCheckpoint({directory:stagingDirectory,sourceCommit});
    }
    const result = await nativePhase({...nativePhaseOptions, root:absoluteRoot, directory:stagingDirectory,
      sourceCommit,reuseOnly:authority === 'firestore',
      captureContext:nativeCapture,publishedEventTotalsBaseline});
    if (!result || result.backendReads !== 0 || result.backendWrites !== 0)
      throw Error('Proof publication phase did not establish zero Firebase publication usage');
    if(authority === 'firestore' && (result.counts?.nativeDispatched !== 0 || result.counts?.newProofs !== 0))
      throw Error('Stored-proof publication did not establish zero new physics/proofs');
    nativeVerification = {authority,reuseOnly:authority === 'firestore',complete:result.complete === true,
      counts:result.counts, ledgerManifestHash:result.ledgerManifestHash, backendReads:0, backendWrites:0};
    log(JSON.stringify({nativeVerification}));
  }

  const overall = await readJsonIfPresent(path.join(stagingDirectory, 'overall.json'));
  let manifest = await readJsonIfPresent(path.join(stagingDirectory, 'manifest.json'));
  let deferredUnpublishedPending = offline ? inheritedDeferredReplayCount(manifest) : 0;
  if (deferredUnpublishedPending === 0 && manifest?.pendingPlaybackCoverage?.missing > 0 &&
      manifest.pendingPlaybackCoverage.scope === 'selected-saved-event-boards') {
    const previous = await readJsonIfPresent(path.join(absoluteRoot, 'snapshot-current.json'));
    if (previous && /^public-snapshots[1-9][0-9]*$/.test(previous.currentdir || '')) {
      const indexBytes = await readPrivateSnapshotIndex(path.join(absoluteRoot, previous.currentdir, 'index.json'));
      const {reconcileSupersededPendingPlaybacks} = await import('./reconcile-superseded-pending-playbacks.mjs');
      const recovered = await reconcileSupersededPendingPlaybacks({root:absoluteRoot, directory:stagingDirectory,
        expectedIndexSha256:sha256(indexBytes), allowUnpublishedPending:!offline && authority==='snapshot-native' &&
          env.GITHUB_EVENT_NAME==='workflow_dispatch' && replayDocumentLimit===1000 && !fullPublic});
      deferredUnpublishedPending = recovered.deferredUnpublishedPending ?? 0;
      log(JSON.stringify({supersededPendingReplayRecovery:recovered}));
      manifest = await readJsonIfPresent(path.join(stagingDirectory, 'manifest.json'));
    }
  }
  const previousCoverage = await readJsonIfPresent(path.join(stagingDirectory, 'coverage.json'));
  const savedExportSummary = await readJsonIfPresent(path.join(stagingDirectory, 'public-export-summary.json'));
  let coverage = makeCoverage(overall, manifest, exportResult, previousCoverage, savedExportSummary);
  // Keep the pre-validation checkpoint if either existing publication barrier fails.
  await fs.writeFile(path.join(stagingDirectory, 'coverage.json'), `${JSON.stringify(coverage, null, 2)}\n`);
  const replay = await assertSnapshotReplayCompleteness(stagingDirectory,{deferredUnpublishedPending});
  const profiles = await buildProfileSnapshotResults(stagingDirectory);
  coverage = makeCoverage(overall, manifest, exportResult, previousCoverage, savedExportSummary,
    {replay, profiles, parsedManifestJsonSha256: sha256(JSON.stringify(manifest))});
  await fs.writeFile(path.join(stagingDirectory, 'coverage.json'), `${JSON.stringify(coverage, null, 2)}\n`);

  let oldCurrent = null;
  try {
    const pointer = await readJsonIfPresent(path.join(absoluteRoot, 'snapshot-current.json'));
    if (typeof pointer?.currentdir === 'string' && /^public-snapshots[1-9]\d*$/.test(pointer.currentdir)) oldCurrent = pointer.currentdir;
  } catch {}
  const result = await publishSnapshot({ root: absoluteRoot, stagingDirectory, historyDirectory });
  await writeStagingBase(absoluteRoot, result.generation);
  await updateMeta(absoluteRoot, result.directory, oldCurrent);

  if (oldCurrent && oldCurrent !== result.directory && result.archivePath) {
    const generation = Number(/^public-snapshots([1-9]\d*)$/.exec(oldCurrent)?.[1]);
    const archive = path.join(historyDirectory, `generation-${generation}.snapshot.gz`);
    if (Number.isSafeInteger(generation) && await fs.stat(archive).then(() => true, () => false)) {
      await moveIntoHistory(absoluteRoot, oldCurrent, `retired-${oldCurrent}`);
    }
  }
  await moveIntoHistory(absoluteRoot, 'public-snapshots', 'legacy-public-snapshots');
  const names = await fs.readdir(absoluteRoot);
  for (const name of names) {
    const match = /^public-snapshots([1-9]\d*)$/.exec(name);
    if (!match || name === result.directory) continue;
    const archive = path.join(historyDirectory, `generation-${Number(match[1])}.snapshot.gz`);
    if (await fs.stat(archive).then(() => true, () => false)) await moveIntoHistory(absoluteRoot, name, `retired-${name}`);
  }
  const summary = { ...result, deferred: false, published: true, coverage, backup: backupResult, profileReplay: exportResult,
    ...(nativeVerification ? {nativeVerification} : {}) };
  log(JSON.stringify({ updatePublicSnapshot: summary }));
  return summary;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const raw = process.argv.slice(2), modeIndex = raw.indexOf('--verification-authority');
  let verificationAuthority;
  if (modeIndex !== -1) {
    if (raw.lastIndexOf('--verification-authority') !== modeIndex || !raw[modeIndex+1]) throw Error('Provide one verification authority');
    verificationAuthority = validateVerificationAuthority(raw[modeIndex+1]);
    raw.splice(modeIndex,2);
  }
  const args = new Set(raw);
  const unknown = [...args].filter(arg => !['--offline', '--full-public', '--refresh-replays'].includes(arg));
  if (unknown.length) throw new Error(`Unknown arguments: ${unknown.join(', ')}`);
  // The lazy native phase imports this module via published-target-retention.
  // Settle this module before waiting for the phase to avoid an ESM evaluation cycle.
  updatePublicSnapshot({ offline: args.has('--offline'), fullPublic: args.has('--full-public'), refreshReplays: args.has('--refresh-replays'), verificationAuthority })
    .then(result => reportCaptureOutcome(result)).catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
}
