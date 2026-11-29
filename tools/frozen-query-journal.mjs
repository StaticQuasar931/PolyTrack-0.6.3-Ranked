import {quotedQueryReservation} from './frozen-capture-budget.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const maxPageBytes = 16 * 1024 * 1024;
const maxStateBytes = 512 * 1024;
const demand = (ok, reason) => { if (!ok) throw Error('Frozen capture journal: ' + reason); };
const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const point = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
const pageName = page => 'page-' + String(page).padStart(4, '0') + '.json';
const liveWriters = new Set();

async function atomic(directory, name, bytes) {
  const pending = path.join(directory, '.' + randomUUID() + '.tmp');
  const handle = await fs.open(pending, 'wx', 0o600);
  try {
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(pending, path.join(directory, name));
    // File sync plus the directory entry makes a committed page durable on Linux.
    if (process.platform !== 'win32') {
      const root = await fs.open(directory, 'r');
      try { await root.sync(); } finally { await root.close(); }
    }
  } finally { await fs.rm(pending, {force: true}); }
}
async function read(directory, name, limit) {
  const file = path.join(directory, name);
  const stat = await fs.lstat(file).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (!stat) return null;
  demand(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= limit, 'unsafe checkpoint file');
  const bytes = await fs.readFile(file);
  demand(bytes.length === stat.size, 'checkpoint changed during read');
  return bytes;
}

function querySpec(route, body, readTime, optimizedFrozen) {
  const q = body?.structuredQuery;
  const collection = q?.from?.[0]?.collectionId;
  demand(route === ':runQuery' && body.readTime === readTime &&
    Object.keys(body).length === 2 && q.from.length === 1 &&
    !q.from[0].allDescendants && !Object.hasOwn(q, 'offset') &&
    ['0.6.2_race_results', '0.6.2_profiles_public'].includes(collection) &&
    integer(q.limit, 1, 100), 'unexpected query or frozen read point');
  const bodyHash = hash(JSON.stringify(body));
  // Match the current full-capture fence, including one reserved index read.
  return {bodyHash, limit: q.limit, cost: optimizedFrozen ? quotedQueryReservation(q) : q.limit + 1, collection};
}
function pageResponse(bytes, query, readTime) {
  const saved = JSON.parse(bytes);
  demand(saved.query === query.bodyHash && saved.readTime === readTime && Array.isArray(saved.response) &&
    saved.response.length > 0 && saved.response.length <= query.limit + 1, 'page binding changed');
  let count = 0, ended = false, sawTime = false;
  const prefix = 'projects/polytrack-052/databases/(default)/documents/' + query.collection + '/';
  for (const item of saved.response) {
    demand(item && Object.keys(item).every(k => ['document', 'readTime', 'skippedResults', 'done'].includes(k)) &&
      (item.skippedResults === undefined || item.skippedResults === 0) &&
      (item.done === undefined || item.done === true), 'invalid source page');
    if (item.readTime !== undefined) {
      demand(item.readTime === readTime, 'source read point changed');
      sawTime = true;
    }
    if (item.document) {
      demand(!ended && typeof item.document.name === 'string' && item.document.name.startsWith(prefix) &&
        (query.collection === '0.6.2_race_results' ? /^[a-f0-9]{64}_[a-f0-9]{64}$/ : hex).test(item.document.name.slice(prefix.length)),
        'source identity changed');
      count++;
    } else {
      demand(item.readTime === readTime && !ended, 'invalid terminal response');
      ended = true;
    }
  }
  demand(sawTime && count <= query.limit, 'invalid source page count');
  return saved.response;
}

/**
 * A private query journal, not publication authority. Callers must hold the
 * repository capture lock, authenticate the encrypted checkpoint, and supply
 * current quota approval. The normal importers still check coverage and binds.
 */
export async function openFrozenQueryJournal({directory, binding, live, approve, now = Date.now,
  beforeCommit = async () => {}} = {}) {
  demand(path.isAbsolute(directory || '') && binding && /^[a-f0-9]{40}$/.test(binding.sourceCommit) &&
    integer(binding.generation, 1, Number.MAX_SAFE_INTEGER) && hex.test(binding.indexSha256) &&
    hex.test(binding.ledgerSha256) && hex.test(binding.engineSha256) && hex.test(binding.quoteSha256) &&
    point(binding.readTime) && integer(binding.maxReservations, 1, 40000) &&
    integer(binding.initialReservations, 0, binding.maxReservations) &&
    (binding.optimizedFrozen === undefined || typeof binding.optimizedFrozen === 'boolean') &&
    typeof live?.call === 'function' && typeof approve === 'function', 'invalid bound capture context');
  binding = structuredClone(binding);
  const root = await fs.realpath(directory);
  demand((await fs.lstat(directory)).isDirectory() && !liveWriters.has(root), 'checkpoint already has a writer');
  liveWriters.add(root);
  try {
    const stateFile = 'journal.json';
    const old = await read(root, stateFile, maxStateBytes);
    let state = old ? JSON.parse(old) : {schemaVersion: 1, binding, pages: [], pending: null};
    demand(state.schemaVersion === 1 && isDeepStrictEqual(state.binding, binding) &&
      Array.isArray(state.pages) && state.pages.length <= 1024, 'checkpoint context changed');
    let total = binding.initialReservations;
    const referenced = new Set();
    for (const [i, entry] of state.pages.entries()) {
      demand(entry.file === pageName(i) && hex.test(entry.query) && hex.test(entry.sha256) &&
        integer(entry.cost, binding.optimizedFrozen ? 1 : 2, 101) && integer(entry.attempts, 1, 2), 'invalid checkpoint ledger');
      total += entry.cost * entry.attempts;
      referenced.add(entry.file);
      const bytes = await read(root, entry.file, maxPageBytes);
      demand(bytes && hash(bytes) === entry.sha256, 'saved page missing or changed');
    }
    if (state.pending) {
      const p = state.pending;
      demand(p.file === pageName(state.pages.length) && hex.test(p.query) &&
        integer(p.cost, binding.optimizedFrozen ? 1 : 2, 101) && integer(p.attempts, 1, 2), 'invalid outstanding reservation');
      total += p.cost * p.attempts;
      referenced.add(p.file);
    }
    demand(total <= binding.maxReservations, 'cumulative cap exceeded');
    for (const file of await fs.readdir(root)) if (/^page-/.test(file)) {
      demand(referenced.has(file), 'unbound page in checkpoint');
    }
    const save = () => atomic(root, stateFile, JSON.stringify(state) + '\n');
    if (!old) await save();
    let position = 0, inCall = false, closed = false, poisoned = false, liveCalls = 0, reusedPages = 0;
    const report = () => ({completedPages: state.pages.length, position, liveCalls, reusedPages,
      reservedReads: total, pending: Boolean(state.pending), documentWrites: 0});
    return {db: {async call(route, body, options) {
      demand(!closed && !inCall && !poisoned, 'closed, failed, or concurrent journal');
      inCall = true;
      try {
        const query = querySpec(route, body, binding.readTime, binding.optimizedFrozen);
        const {bodyHash, cost} = query;
        const file = pageName(position);
        const committed = state.pages[position];
        if (committed) {
          demand(committed.query === bodyHash && committed.cost === cost, 'saved query changed');
          const bytes = await read(root, file, maxPageBytes);
          demand(bytes && hash(bytes) === committed.sha256, 'saved page missing or changed');
          const replay = pageResponse(bytes, query, binding.readTime);
          position++;
          reusedPages++;
          return replay;
        }
        const pending = state.pending;
        if (pending) {
          demand(pending.query === bodyHash && pending.cost === cost, 'outstanding query changed');
          const bytes = await read(root, file, maxPageBytes);
          if (bytes) {
            const replay = pageResponse(bytes, query, binding.readTime);
            state.pages.push({...pending, sha256: hash(bytes)});
            state.pending = null;
            await save();
            position++;
            reusedPages++;
            return replay;
          }
        }
        const attempt = (pending?.attempts || 0) + 1;
        demand(attempt <= 2, 'retry limit reached');
        const at = now(), age = at - Date.parse(binding.readTime);
        demand(Number.isSafeInteger(at) && age >= 0 && age < 55 * 60 * 1000,
          'frozen source expired; no production query sent');
        demand(total + cost <= binding.maxReservations, 'cumulative reservation exhausted');
        const quota = await approve({cost, reservedReads: total, attempt, collection: query.collection});
        demand(quota?.locked === true && integer(quota.availableAfterPlayerReserve, cost, 45000) &&
          integer(quota.checkedAt, at - 60000, now()), 'fresh locked quota approval required');
        state.pending = {file, query: bodyHash, cost, attempts: attempt};
        total += cost;
        await save();
        liveCalls++;
        const response = await live.call(route, body, {...options, onRetry: () => {
          throw Error('Frozen capture journal forbids transport retries');
        }});
        const bytes = Buffer.from(JSON.stringify({query: bodyHash, readTime: binding.readTime, response}));
        demand(bytes.length <= maxPageBytes, 'page exceeds private checkpoint cap');
        pageResponse(bytes, query, binding.readTime);
        await atomic(root, file, bytes);
        await beforeCommit();
        state.pages.push({...state.pending, sha256: hash(bytes)});
        state.pending = null;
        await save();
        position++;
        return response;
      } catch (error) {
        poisoned = true;
        throw error;
      } finally { inCall = false; }
    }}, report, close() {
      demand(!inCall, 'cannot close during capture');
      if (!closed) { closed = true; liveWriters.delete(root); }
    }};
  } catch (error) {
    liveWriters.delete(root);
    throw error;
  }
}
