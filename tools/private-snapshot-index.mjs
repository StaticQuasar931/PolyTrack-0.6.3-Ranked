import fs from 'node:fs/promises';
import path from 'node:path';

// Only full package indexes use this limit. Payloads and compact bootstrap are unchanged.
export const PRIVATE_SNAPSHOT_INDEX_BYTES = 24 * 1024 * 1024;

export function expandFullSnapshotIndex(index) {
  if (index?.compactIndexVersion === undefined) return index;
  if (index.compactIndexVersion !== 1 || index.partial !== false || !index.files ||
      typeof index.files !== 'object' || Array.isArray(index.files)) throw Error('Invalid compact full snapshot index');
  const files = Object.create(null);
  for (const [logical,row] of Object.entries(index.files)) {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' ||
        !/^[a-f0-9]{64}$/.test(row[0]) || !Number.isSafeInteger(row[1]) || row[1] < 1 ||
        row[1] > 2 * 1024 * 1024) throw Error('Invalid compact full snapshot record');
    files[logical] = {path:row[0]+'.bin',sha256:row[0],decodedBytes:row[1]};
  }
  const {compactIndexVersion,partial,...expanded}=index;
  return {...expanded,files};
}
export async function readPrivateSnapshotIndex(file) {
  if (!path.isAbsolute(file || '') || path.basename(file) !== 'index.json') throw Error('Private snapshot index path required');
  const before = await fs.lstat(file);
  if (!before.isFile() || before.isSymbolicLink() || before.size > PRIVATE_SNAPSHOT_INDEX_BYTES) throw Error('Unsafe or oversized private snapshot index');
  const bytes = await fs.readFile(file), after = await fs.lstat(file);
  if (bytes.length !== before.size || bytes.length > PRIVATE_SNAPSHOT_INDEX_BYTES || !after.isFile() || after.isSymbolicLink() ||
      after.size !== before.size || after.ino !== before.ino || after.dev !== before.dev || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) throw Error('Private snapshot index changed while reading');
  return bytes;
}
