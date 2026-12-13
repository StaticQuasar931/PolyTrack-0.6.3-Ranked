import {createHash} from 'node:crypto';

// Canonical source files are publisher inputs, not player-facing replay assets.
// Store the original UTF-8 text, including whitespace, so restore is byte-exact.
const PREFIX = 'canonical/_groups/v1/';
const MANIFEST = PREFIX + 'manifest.json';
const MEMBER = /^canonical\/([0-9a-f]{64})\/([0-9a-f]{64})\.json$/;
const PART = /^canonical\/_groups\/v1\/([0-9a-f]{64})\/([0-9]{5})\.json$/;
const PART_LIMIT = 1024 * 1024;
const MAX_ROWS = 100000, MAX_BYTES = 128 * 1024 * 1024;
const digest = b => createHash('sha256').update(b).digest('hex');
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const encode = value => Buffer.from(JSON.stringify(value) + '\n');
function requireValue(ok) {
  if (!ok) throw Error('Invalid canonical group or member binding');
}
function validateSource(bytes,trackId,accountId) {
  requireValue(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= PART_LIMIT);
  const text = bytes.toString('utf8');
  requireValue(bytes.equals(Buffer.from(text)));
  const value = JSON.parse(text);
  requireValue(value?.trackId === trackId && value.accountId === accountId);
  return text;
}
function inventory() {
  let previous = '', count = 0, totalBytes = 0;
  const members = createHash('sha256');
  return {
    add(key,bytes) {
      totalBytes += bytes.length;
      requireValue(key > previous && ++count <= MAX_ROWS && totalBytes <= MAX_BYTES);
      members.update(encode([key,bytes.length,digest(bytes)]));
      previous = key;
    },
    end(parts) {
      requireValue(parts > 0 && count >= parts);
      return {version:1, parts, count, totalBytes, memberDigest:members.digest('hex')};
    }
  };
}

export function packCanonicalEntries(entries) {
  const other = [], records = [];
  for (const item of entries) {
    if (/^canonical\//i.test(item.logicalPath)) records.push(item);
    else other.push(item);
  }
  requireValue(records.length > 0 && records.length <= MAX_ROWS);
  records.sort((a,b) => compare(a.logicalPath,b.logicalPath));
  const inv = inventory(), parts = [];
  let track, ordinal, rows = [], size = 3; // [] and a trailing newline
  function flush() {
    if (!rows.length) return;
    const logicalPath = PREFIX + track + '/' + String(ordinal++).padStart(5,'0') + '.json';
    const bytes = encode(rows);
    requireValue(bytes.length === size && size <= PART_LIMIT);
    parts.push({logicalPath,bytes,value:rows});
    rows = []; size = 3;
  }
  for (const {logicalPath,bytes} of records) {
    const match = MEMBER.exec(logicalPath);
    requireValue(match && match[0] === logicalPath);
    const [,id,account] = match;
    if (track !== id) { flush(); track = id; ordinal = 0; }
    const row = [account,validateSource(bytes,id,account)];
    const length = Buffer.byteLength(JSON.stringify(row));
    if (size + length + Number(rows.length > 0) > PART_LIMIT) flush();
    size += length + Number(rows.length > 0);
    requireValue(size <= PART_LIMIT);
    rows.push(row);
    inv.add(logicalPath,bytes);
  }
  flush();
  const value = inv.end(parts.length);
  return other.concat({logicalPath:MANIFEST,bytes:encode(value),value},parts);
}

// The caller authenticates each physical payload using the pinned index before
// decompression. No logical members escape until the whole inventory matches.
export async function readCanonicalGroups(index,readDecoded) {
  const names = Object.keys(index.files).filter(k => /^canonical\//i.test(k));
  if (index.canonicalGroupsVersion === undefined) {
    requireValue(!names.some(k => /^canonical\/_groups\//i.test(k)));
    return null;
  }
  requireValue(index.canonicalGroupsVersion === 1 && names.includes(MANIFEST) &&
    names.length > 1 && names.length <= MAX_ROWS + 1);
  async function bytesFor(k) {
    const item = index.files[k];
    requireValue(Number.isSafeInteger(item.decodedBytes) && item.decodedBytes > 0 && item.decodedBytes <= PART_LIMIT);
    const bytes = await readDecoded(k,item);
    requireValue(Buffer.isBuffer(bytes) && bytes.length === item.decodedBytes);
    return bytes;
  }
  const raw = await bytesFor(MANIFEST), manifest = JSON.parse(raw);
  requireValue(manifest?.version === 1 && manifest.parts === names.length - 1);
  const out = new Map(), inv = inventory();
  let track, ordinal;
  for (const k of names.filter(k => k !== MANIFEST).sort(compare)) {
    const match = PART.exec(k);
    requireValue(match && match[0] === k);
    if (track !== match[1]) { track = match[1]; ordinal = 0; }
    requireValue(Number(match[2]) === ordinal++);
    const bytes = await bytesFor(k), rows = JSON.parse(bytes);
    requireValue(Array.isArray(rows) && rows.length && encode(rows).equals(bytes));
    for (const row of rows) {
      requireValue(Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' &&
        row[0].length === 64 && /^[0-9a-f]{64}$/.test(row[0]) && typeof row[1] === 'string');
      const key = 'canonical/' + track + '/' + row[0] + '.json', member = Buffer.from(row[1]);
      requireValue(validateSource(member,track,row[0]) === row[1]);
      inv.add(key,member);
      out.set(key,member);
    }
  }
  requireValue(encode(inv.end(names.length - 1)).equals(raw));
  return out;
}
