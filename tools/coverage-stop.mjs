// Failure evidence only. A projection omission is not a database deletion, a
// publishable snapshot, or an instruction to remove a retained result.
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {encryptCaptureRecovery, validateRecoveryRecipient} from './capture-recovery.mjs';

function micros(value) {
  requireEvidence(typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value));
  const whole = value.slice(0, 19), ms = Date.parse(whole + 'Z');
  requireEvidence(Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === whole);
  return BigInt(ms) * 1000n + BigInt((value.split('.')[1]?.slice(0, -1) ?? '').padEnd(6, '0'));
}

// Scheduled runs 468 and 475 independently authenticated the same obsolete producer bundle.
// This is a veto on one exact predecessor/source pair, never a freshness proof.
export function repeatsRejectedCoverage(indexSha256, meta, readTime) {
  const marker = meta?.sourceBundle;
  return indexSha256 === INDEX && meta?.dirty === true && meta.builtRevision === 5951 &&
    marker?.createdAt === 1793271102732 && marker.digest === '0a201b4add9a5aa5ebff6b51c298d5a78788f0d7375f473ec35361cdd5d3c077' &&
    marker.catalogHash === '8a53aad31ccd84bcb91d9d92cdcc4cfbf32969775d623db7d419b63ec5710758' &&
    micros(readTime) >= micros('2026-12-26T17:56:43.440388Z');
}

const COURSE = '5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038';
const INDEX = 'd9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4';
const BOARD = '2bb153e48ec88df921e9c6cb436026bfffa4c278e6dbb410111224e4c567685d';
const MEMBERS = '50254aeb2d272f8bbeee4085b91b3de8853835b258b82d4bc90f66eb6b8aad42';
const RECIPIENT = '7384911e4911cef0389d4e789fef8343e76d8c3a67a79ef051223097c9b18fd1';
const REASON = 'Track account coverage regressed for ' + COURSE +
  ': 4503 prior accounts missing; reviewed removal or replacement evidence required (source recheck budget exceeded)';
const pending = new WeakMap();
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = data => hash(JSON.stringify(data));
const sha = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const positive = n => Number.isSafeInteger(n) && n > 0;
function requireEvidence(valid) {
  if (!valid) throw Error('Coverage diagnostic refused');
}

// Only the validated source path knows the two corresponding representations.
// Keep references off public return values, logs, recovery staging and disk.
export function observeCoverageStop(token, raw, normalized, binding) {
  if (!token || typeof token !== 'object' || normalized?.trackId !== COURSE) return;
  if (pending.has(token)) { pending.set(token, null); return; }
  pending.set(token, {raw, normalized, binding});
}

export function matchedCoverageStop(result) {
  return result?.deferred === true && result.published === false && result.previousPackagePreserved === true &&
    result.phase === 'snapshots' && result.reason === REASON;
}

function members(board) {
  requireEvidence((board?.trackId === COURSE) &&
    (board.complete === true || board.sourceComplete === true) && board.sourceComplete !== false &&
    board.ranksExact !== false && board.totalEntriesExact !== false && Array.isArray(board.entries) &&
    board.entries.length <= 10000 && board.entries.length === board.totalEntries);
  const ids = new Set();
  for (const row of board.entries) {
    const id = row.accountId ?? row.userId;
    requireEvidence(sha(id) && (row.userId == null || row.userId === id) && !ids.has(id) &&
      (row.trackId === undefined || row.trackId === COURSE) && positive(row.timeMs));
    ids.add(id);
  }
  return ids;
}

// Interpret bits only against the sorted, pinned previous roster. Never persist names or IDs.
export function measureOmissions(prior, board) {
  const previous = [...members(prior)].sort(), current = members(board);
  const bits = Buffer.alloc(Math.ceil(previous.length / 8)), omitted = [];
  for (const [i, id] of previous.entries()) if (!current.has(id)) {
    bits[i >> 3] |= 1 << (i & 7);
    omitted.push(id);
  }
  const intersect = previous.length - omitted.length;
  return {bits, summary: {
    previous: previous.length, priorDigest: digest(previous), count: current.size, intersect,
    newOnly: current.size - intersect, missing: omitted.length, missingDigest: digest(omitted),
    membersDigest: digest([...current].sort()), boardDigest: digest(board), bitsDigest: hash(bits)
  }};
}

async function exact(file, cap, expected) {
  const stat = await fs.lstat(file);
  requireEvidence(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= cap);
  const bytes = await fs.readFile(file);
  requireEvidence(stat.size === bytes.length && hash(bytes) === expected);
  return bytes;
}

// Explicit allowlist for the encrypted diagnostic only. Never copy a source row.
export function coverageOrigin(raw, binding) {
  const {readTime, revision, markerDigest, catalogDigest, createdAt, confirmed, dirty, reads} = binding;
  const stamp = micros(readTime);
  const at = Date.parse(readTime);
  requireEvidence(positive(revision) && sha(markerDigest) && sha(catalogDigest) &&
    positive(createdAt) && createdAt <= at && typeof confirmed === 'boolean' &&
    typeof dirty === 'boolean' && positive(reads) && reads <= 107);
  const sourceReadTime = raw.sourceReadTime ?? null, canonicalCount = raw.canonicalCount ?? null;
  const updatedAt = raw.updatedAt ?? null, trackRevision = raw.revision ?? null;
  if (sourceReadTime !== null) requireEvidence(micros(sourceReadTime) <= stamp);
  requireEvidence((canonicalCount === null || Number.isSafeInteger(canonicalCount) && canonicalCount >= 0) &&
    (updatedAt === null || positive(updatedAt) && updatedAt <= at) &&
    (trackRevision === null || positive(trackRevision)) &&
    Number.isSafeInteger(raw.totalEntries) && raw.totalEntries >= 0 && raw.totalEntries <= 10000);
  return {readTime, revision, markerDigest, catalogDigest, createdAt, confirmed, dirty, reads,
    updatedAt, trackRevision, totalEntries:raw.totalEntries, canonicalCount, sourceReadTime};
}

export async function retainCoverageStop(token, result, env = process.env) {
  const observation = pending.get(token);
  pending.delete(token);
  if (!matchedCoverageStop(result) || !observation) return null;
  const {GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt, SNAPSHOT_NATIVE_SOURCE_COMMIT: sourceCommit,
    RUNNER_TEMP: temp, RECOVERY_PUBLIC_KEY: recipientPublicKey} = env;
  requireEvidence(env.GITHUB_EVENT_NAME === 'schedule' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REPOSITORY === 'StaticQuasar931/PolyTrack-0.6.3-Ranked' && env.GITHUB_JOB === 'sync' &&
    env.GITHUB_SHA === sourceCommit && /^[a-f0-9]{40}$/.test(sourceCommit) &&
    /^[1-9]\d{0,15}$/.test(run) && attempt === '1' && env.ONE_OFF_NATIVE !== 'true' &&
    env.REPLAY_DOCUMENT_LIMIT === '100' && path.isAbsolute(temp) && await fs.realpath(temp) === temp);
  const key = validateRecoveryRecipient(recipientPublicKey);
  requireEvidence(hash(key.export({type:'spki', format:'der'})) === RECIPIENT);
  await exact('public-snapshots104/index.json', 32 * 1024 * 1024, INDEX);
  const pointer = JSON.parse(await exact('snapshot-current.json', 16384,
    '9aa9cd661e66855ee593036c96b343edb2add88bacd2cdd7600ce67f358c4091'));
  requireEvidence(pointer.currentdir === 'public-snapshots104');
  const prior = JSON.parse(await exact('local-reports/snapshot-staging/tracks/' + COURSE + '.json', 16 * 1024 * 1024, BOARD));
  const {raw, normalized, binding} = observation;
  const {readTime, revision, markerDigest, catalogDigest, createdAt, confirmed, dirty} = binding;
  requireEvidence(positive(binding.reads) && binding.reads <= 107 && positive(revision) && sha(markerDigest) && sha(catalogDigest) &&
    typeof confirmed === 'boolean' && typeof dirty === 'boolean' && positive(createdAt) &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(readTime) &&
    createdAt <= Date.parse(readTime) && Date.parse(readTime) <= Date.now());
  const source = measureOmissions(prior, raw), compared = measureOmissions(prior, normalized);
  requireEvidence(prior.trackId === COURSE && normalized.trackId === COURSE &&
    compared.summary.previous === 5639 && compared.summary.priorDigest === MEMBERS && compared.summary.missing === 4503);
  // Only proof digests and two bitmaps enter the archive. The observation hash
  // binds its point and lineage, but cannot substitute for the actual source.
  const proof = ({summary}) => ({
    board:summary.boardDigest, members:summary.membersDigest, missing:summary.missingDigest, bits:summary.bitsDigest
  });
  const metadata = {
    context:digest(['summer1-coverage-v1',run,attempt,sourceCommit,INDEX,BOARD,MEMBERS,COURSE,'sorted-id-lsb0']),
    observation:digest([readTime,revision,markerDigest,catalogDigest,createdAt,confirmed,dirty,binding.reads]),
    raw:proof(source), normalized:proof(compared)
  };
  // A legacy board may lack usable provenance. Keep its original proof in that case.
  try {
    metadata.origin = coverageOrigin(raw, binding);
    metadata.originDigest = digest([metadata.context, metadata.observation, metadata.raw, metadata.normalized, metadata.origin]);
  } catch (error) {
    if (error?.message !== 'Coverage diagnostic refused') throw error;
  }
  const root = await fs.mkdtemp(path.join(temp, 'coverage-stop-'));
  const files = [['comparison.json', Buffer.from(JSON.stringify(metadata)+'\n')],
    ['raw.bin', source.bits], ['normalized.bin', compared.bits]];
  const outputFile = path.join(temp, 'polytrack-coverage-stop.ptenc');
  try {
    for (const [name, bytes] of files)
      await fs.writeFile(path.join(root, name), bytes, {flag:'wx', mode:0o600});
    const sealed = await encryptCaptureRecovery({directory:root, outputFile, recipientPublicKey,
      sourceCommit, attempt:'routine-capture', phase:'failure-state'});
    requireEvidence(sealed.files === 3 && sealed.sourceBytes === files.reduce((n, [, b]) => n + b.length, 0));
    await exact(outputFile, 32768, sealed.ciphertextSha256);
    return sealed.ciphertextSha256;
  } finally {
    // These three temporary, fixed names were created under RUNNER_TEMP, never in the workspace.
    for (const [name] of files) await fs.unlink(path.join(root, name)).catch(() => {});
    await fs.rmdir(root).catch(() => {});
  }
}
