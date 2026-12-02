import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {mkdtemp,readFile,readdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {KODUB_ROOT} from '../events/kodub-schema.mjs';
import {mergeTrustedTrackHistory,syncKodubWeekly} from './sync-kodub-weekly.mjs';

test('weekly sync remembers only full-hash-checked old/current track pairs', async () => {
  const code = Buffer.from('PolyTrack2' + 'A'.repeat(100));
  const hash = crypto.createHash('sha256').update(code).digest('hex');
  const trackId = '5c891c15c754987ff7e1358000f265d26aa959716c443dec80f668762c3d83d7';
  const stored = await mergeTrustedTrackHistory([], [
    {trackId, trackUrl:`assets/${hash}.track`},
    {trackId:'b'.repeat(64), trackUrl:'../unsafe.track'},
  ], async asset => asset === `assets/${hash}.track` ? code : assert.fail('unexpected asset path'));
  assert.deepEqual(stored, [{trackId, codeHash:hash, assetPath:`assets/${hash}.track`}]);
  assert.deepEqual(await mergeTrustedTrackHistory([], [{trackId,trackUrl:`assets/${'a'.repeat(64)}.track`}], async () => code), []);
});

test('weekly sync caps registry length and rechecks every archived asset', async () => {
  const bytes = Buffer.from('PolyTrack2' + 'B'.repeat(100));
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  const history = Array.from({length:521}, (_, index) => ({trackId:index.toString(16).padStart(64,'0'),codeHash:hash,assetPath:`assets/${hash}.track`}));
  const bounded = await mergeTrustedTrackHistory(history, [], async () => bytes);
  assert.equal(bounded.length, 520);
  const checked = await mergeTrustedTrackHistory([
    {trackId:'c'.repeat(64),codeHash:hash,assetPath:`assets/${hash}.track`},
  ], [], async () => { throw Error('must not read'); });
  assert.equal(checked.length, 0);
});

async function contents(directory){
  const entries=await readdir(directory,{recursive:true,withFileTypes:true});
  const files=entries.filter(entry=>entry.isFile()).map(entry=>path.join(entry.parentPath,entry.name)).sort();
  return Object.fromEntries(await Promise.all(files.map(async file=>[
    path.relative(directory,file),crypto.createHash('sha256').update(await readFile(file)).digest('hex')
  ])));
}

test('timestamp-only rechecks keep all published bytes stable; corrections, repairs and rotation still work',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'pt-weekly-noop-'));
  t.after(async()=>{const {rm}=await import('node:fs/promises');await rm(directory,{recursive:true});});
  const now=Date.parse('2026-12-02T08:00:00Z');
  const metadata={
    serverTime:new Date(now).toISOString(),
    current:{trackId:'a'.repeat(64),name:'Offline weekly',author:null,lastModified:null,environment:0,
      endTime:'2026-12-06T20:00:00Z',trackUrl:KODUB_ROOT+'/track/'+'1'.repeat(64),
      thumbnailUrl:KODUB_ROOT+'/image/'+'2'.repeat(64),coverUrl:null}
  };
  let track='PolyTrack2'+'A'.repeat(50);
  const image=Buffer.from('RIFF0000WEBPfixture');
  const fetchImpl=async url=>{
    assert.equal(new URL(url).search,'?version=0.6.3');
    const route=url.split('?')[0];
    if(route===KODUB_ROOT)return new Response(JSON.stringify(metadata));
    if(route===metadata.current.trackUrl)return new Response(track);
    if(route===metadata.current.thumbnailUrl)return new Response(image);
    assert.fail('Unexpected URL in offline fixture');
  };
  const base=pathToFileURL(directory+path.sep);
  const sync=(time=now)=>syncKodubWeekly({directory:base,now:()=>time,fetchImpl});
  const current=async()=>JSON.parse(await readFile(path.join(directory,'current.json'),'utf8'));
  await sync();
  const first=await contents(directory);
  const original=await current();
  metadata.serverTime='2026-12-02T09:00:00Z';
  await sync();
  assert.deepEqual(await contents(directory),first);
  assert.equal((await current()).serverTime,original.serverTime);

  const missing=path.join(directory,original.current.trackUrl);
  await unlink(missing);
  await sync();
  assert.deepEqual(await contents(directory),first,'same-selection capture should repair a missing asset');

  track='PolyTrack2'+'B'.repeat(50);
  await sync();
  const corrected=await current();
  assert.notEqual(corrected.current.trackUrl,original.current.trackUrl);
  assert.equal(corrected.serverTime,metadata.serverTime);
  assert.equal(corrected.current.trackId,original.current.trackId);

  metadata.current={...metadata.current,trackId:'b'.repeat(64),endTime:'2026-12-13T20:00:00Z'};
  metadata.serverTime='2026-12-07T08:00:00Z';
  await sync(Date.parse(metadata.serverTime));
  assert.equal((await current()).current.trackId,'b'.repeat(64));
  assert.equal((await current()).current.endTime,'2026-12-13T20:00:00Z');

  const beforeExpiredFetch=await contents(directory);
  let time=Date.parse(metadata.current.endTime)-1;
  await assert.rejects(syncKodubWeekly({directory:base,now:()=>time,fetchImpl:async url=>{
    const response=await fetchImpl(url);
    time++;
    return response;
  }}),/No unexpired Kodub selection/);
  assert.deepEqual(await contents(directory),beforeExpiredFetch,'a response that crosses expiry cannot change the capture');
});
