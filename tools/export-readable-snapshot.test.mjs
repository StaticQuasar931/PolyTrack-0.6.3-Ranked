import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { packCanonicalEntries } from './snapshot-canonical-groups.mjs';
import { encodeSnapshot } from './snapshot-package.mjs';
import { exportReadableSnapshot } from './export-readable-snapshot.mjs';

async function fixture(t, logicalPath = 'profiles/example.json', value = { name: '<img src=x onerror=alert(1)>', points: [1, 2] }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'readable-snapshot-'));
  const source = path.join(root, 'encoded');
  const output = path.join(root, 'private', 'archive');
  await mkdir(source);
  t.after(() => rm(root, { recursive: true, force: true }));
  const payload = Buffer.from(await encodeSnapshot(value));
  const hash = createHash('sha256').update(payload).digest('hex');
  await writeFile(path.join(source, `${hash}.bin`), payload);
  await writeFile(path.join(source, 'index.json'), JSON.stringify({ schemaVersion: 1, generation: 7, encoding: 'gzip-xor-a7-v1', files: { [logicalPath]: { path: `${hash}.bin`, sha256: hash, decodedBytes: Buffer.byteLength(JSON.stringify(value)) } } }));
  return { root, source, output, hash };
}

test('exports validated JSON at its logical path and builds an offline viewer', async (t) => {
  const paths = await fixture(t);
  const result = await exportReadableSnapshot({ sourceDirectory: paths.source, outputDirectory: paths.output });
  assert.equal(result.fileCount, 1);
  assert.equal(await readFile(path.join(paths.output, 'data/profiles/example.json'), 'utf8'), '{"name":"<img src=x onerror=alert(1)>","points":[1,2]}');
  const html = await readFile(path.join(paths.output, 'index.html'), 'utf8');
  assert.match(html, /textContent/);
  assert.doesNotMatch(html, /<img src=x onerror=alert/);
  assert.match(await readFile(path.join(paths.output, 'index.json'), 'utf8'), /no encryption/);
});

async function canonicalFixture(t, { grouped, compact, substitutePart = false }) {
  const paths = await fixture(t);
  const indexPath = path.join(paths.source, 'index.json');
  const index = JSON.parse(await readFile(indexPath));
  const profileBytes = index.files['profiles/example.json'].decodedBytes;
  const trackId = 'a'.repeat(64);
  const members = timeMs => ['b', 'c', 'd'].map(char => {
    const accountId = char.repeat(64);
    const value = { trackId, accountId, timeMs };
    const bytes = Buffer.from(JSON.stringify(value, null, 2) + '\r\n');
    return { logicalPath: `canonical/${trackId}/${accountId}.json`, bytes, value };
  });
  const originals = members(5000);
  const entries = grouped ? packCanonicalEntries(originals) : originals;
  if (grouped) index.canonicalGroupsVersion = 1;
  for (const entry of entries) {
    const { logicalPath } = entry;
    // A different, valid part with its own matching payload hash but the original inventory.
    const { bytes } = substitutePart && !logicalPath.endsWith('/manifest.json')
      ? packCanonicalEntries(members(5001)).find(other => other.logicalPath === logicalPath) : entry;
    const encoded = await encodeSnapshot(bytes.toString('utf8'));
    const sha256 = createHash('sha256').update(encoded).digest('hex');
    await writeFile(path.join(paths.source, sha256 + '.bin'), encoded);
    index.files[logicalPath] = { path: sha256 + '.bin', sha256, decodedBytes: bytes.length };
  }
  if (compact) {
    index.compactIndexVersion = 1;
    index.partial = false;
    for (const [key, record] of Object.entries(index.files)) index.files[key] = [record.sha256, record.decodedBytes];
  }
  await writeFile(indexPath, JSON.stringify(index));
  return { ...paths, originals, profileBytes, index, indexPath };
}

test('exports exact logical bytes and totals from flat and grouped full indexes in both encodings', async t => {
  for (const grouped of [false, true]) for (const compact of [false, true]) {
    const { source, output, originals, profileBytes } = await canonicalFixture(t, { grouped, compact });
    const result = await exportReadableSnapshot({ sourceDirectory: source, outputDirectory: output });
    const manifest = JSON.parse(await readFile(path.join(output, 'index.json')));
    const totalBytes = originals.reduce((sum, entry) => sum + entry.bytes.length, profileBytes);
    assert.equal(result.totalBytes, totalBytes);
    assert.equal(manifest.totalBytes, totalBytes);
    assert.equal(result.fileCount, originals.length + 1);
    assert.equal(manifest.fileCount, result.fileCount);
    assert.deepEqual(manifest.files.map(file => file.path).sort(),
      ['profiles/example.json', ...originals.map(entry => entry.logicalPath)].sort());
    for (const { logicalPath, bytes } of originals) {
      const record = manifest.files.find(file => file.path === logicalPath);
      assert.equal(record.group, 'Canonical profile records');
      assert.equal(record.bytes, bytes.length);
      assert.deepEqual(await readFile(path.join(output, 'data', logicalPath)), bytes);
    }
    await assert.rejects(access(path.join(output, 'data/canonical/_groups')), { code: 'ENOENT' });
  }
});

test('rejects a substituted group with valid outer hash and length before creating output', async t => {
  const { source, output } = await canonicalFixture(t, { grouped: true, compact: true, substitutePart: true });
  await assert.rejects(exportReadableSnapshot({ sourceDirectory: source, outputDirectory: output }), /canonical group/i);
  await assert.rejects(access(output), { code: 'ENOENT' });
});

test('rejects missing, mixed and damaged group assets without creating output', async t => {
  const { source, output, index, indexPath, originals } = await canonicalFixture(t, { grouped: true, compact: false });
  const part = Object.keys(index.files).find(key => key.startsWith('canonical/_groups/v1/') && !key.endsWith('/manifest.json'));
  const run = () => exportReadableSnapshot({ sourceDirectory: source, outputDirectory: output });
  for (const bad of [
    { ...index, canonicalGroupsVersion: undefined },
    { ...index, files: { ...index.files, 'canonical/_groups/v1/manifest.json': undefined } },
    { ...index, files: { ...index.files, [originals[0].logicalPath]: index.files[part] } }
  ]) {
    await writeFile(indexPath, JSON.stringify(bad));
    await assert.rejects(run, /canonical group/i);
  }
  await writeFile(indexPath, JSON.stringify(index));
  await writeFile(path.join(source, index.files[part].path), 'tampered');
  await assert.rejects(run, /Payload hash mismatch/);
  await assert.rejects(access(output), { code: 'ENOENT' });
});

test('rejects payload hash mismatch without creating output', async (t) => {
  const paths = await fixture(t);
  await writeFile(path.join(paths.source, `${paths.hash}.bin`), 'tampered');
  await assert.rejects(exportReadableSnapshot({ sourceDirectory: paths.source, outputDirectory: paths.output }), /Payload hash mismatch/);
});

test('rejects traversal paths before creating output', async (t) => {
  const paths = await fixture(t, '../outside.json');
  await assert.rejects(exportReadableSnapshot({ sourceDirectory: paths.source, outputDirectory: paths.output }), /Unsafe snapshot path/);
});

test('refuses to overwrite an existing destination', async (t) => {
  const paths = await fixture(t);
  await mkdir(paths.output, { recursive: true });
  await assert.rejects(exportReadableSnapshot({ sourceDirectory: paths.source, outputDirectory: paths.output }), /Output already exists/);
});


test('default source follows the validated current pointer, not generation one', async t => {
  const f = await fixture(t);
  const {rename} = await import('node:fs/promises');
  await rename(f.source, path.join(f.root, 'public-snapshots7'));
  await writeFile(path.join(f.root, 'snapshot-current.json'), JSON.stringify({currentdir:'public-snapshots7'}));
  const result = await exportReadableSnapshot({root:f.root, outputDirectory:f.output});
  assert.equal(result.generation, 7);
});

test('default source rejects malformed or escaping generation pointers before output', async t => {
  const f = await fixture(t);
  for (const currentdir of ['../encoded','public-snapshots0','public-snapshots07','public-snapshots7/../encoded','public-snapshots9007199254740992',null]) {
    await writeFile(path.join(f.root,'snapshot-current.json'),JSON.stringify({currentdir}));
    await assert.rejects(exportReadableSnapshot({root:f.root,outputDirectory:f.output}), /snapshot pointer/i);
  }
});

test('default source rejects an index from another generation', async t => {
  const f = await fixture(t);
  const {rename} = await import('node:fs/promises');
  await rename(f.source,path.join(f.root,'public-snapshots8'));
  await writeFile(path.join(f.root,'snapshot-current.json'),JSON.stringify({currentdir:'public-snapshots8'}));
  await assert.rejects(exportReadableSnapshot({root:f.root,outputDirectory:f.output}),/generation/i);
});

test('default export location stays within the organized PolyTrack project', async () => {
  const source=await readFile(new URL('./export-readable-snapshot.mjs',import.meta.url),'utf8');
  assert.match(source,/Codexstorage\/PolyTrack\/Projects\/Ranked-0\.6\.3\/Exports\/ReadableSnapshots/);
  assert.doesNotMatch(source,/PolyTrack-private-snapshots|path\.join\(ROOT, 'public-snapshots1'\)/);
});


test('default source refuses directory junctions escaping the repository',async t=>{
  const f=await fixture(t),{symlink}=await import('node:fs/promises');
  await symlink(f.source,path.join(f.root,'public-snapshots7'),process.platform==='win32'?'junction':'dir');
  await writeFile(path.join(f.root,'snapshot-current.json'),JSON.stringify({currentdir:'public-snapshots7'}));
  await assert.rejects(exportReadableSnapshot({root:f.root,outputDirectory:f.output}),/pointer directory/);
});
