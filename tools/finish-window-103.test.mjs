import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {expandFullSnapshotIndex} from './private-snapshot-index.mjs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createPublicSnapshotReader} from './public-snapshot-client.mjs';
const root=path.join(process.env.POLYTRACK_SNAPSHOT_TEST_ROOT||fileURLToPath(new URL('../',import.meta.url)),'public-snapshots103');
const hash=b=>createHash('sha256').update(b).digest('hex');
const bytes=k=>fs.readFileSync(path.join(root,k));
const pinned=JSON.parse(fs.readFileSync(new URL('./public-snapshot-client.mjs',import.meta.url),'utf8').match(/^const G103_FINISH_PIN=(.+);$/m)[1]);
test('Gen 103: every profile, lookup bucket, finish boundary and tie matches the pinned source',()=>{
  const index=bytes('index.json');
  assert.equal(hash(index),'880a356673944ba907eb549e82e86f7764f5b1b26eb0d18774abeafbe3a6cd39');
  const {files,generation}=expandFullSnapshotIndex(JSON.parse(index));
  assert.equal(generation,103);
  const pins={generation,index:hash(index),bootstrap:[],lookups:''};
  function read(k){
    const f=files[k];assert.equal(f.path,f.sha256+'.bin');
    const b=bytes(f.path);assert.equal(hash(b),f.sha256);
    const decoded=gunzipSync(b.map(c=>c^167),{maxOutputLength:f.decodedBytes});assert.equal(decoded.length,f.decodedBytes);return JSON.parse(decoded);
  }
  const manifestKeys=Object.keys(files).filter(k=>k.startsWith('track-manifests/'));
  const fastKeys=Object.keys(files).filter(k=>/^track-(manifests|pages)\//.test(k));
  for(const name of ['bootstrap-fast.json','bootstrap-index.json']){
    const raw=bytes(name),b=JSON.parse(raw);assert.equal(b.generation,103);
    for(const k of fastKeys){
      const x=b.files[k];assert(x);
      assert.equal(Array.isArray(x)?x[0]:x.sha256,files[k].sha256);
      assert.equal(Array.isArray(x)?x[1]:x.decodedBytes,files[k].decodedBytes);
    }
    pins.bootstrap.push(hash(raw));
  }
  const profileKeys=new Set(Object.keys(files).filter(k=>k.startsWith('profile-results/')));
  const lookup=[];
  for(let i=0;i<256;i++){
    const bucket=i.toString(16).padStart(2,'0'),raw=bytes('lookup-shards/'+bucket+'.json'),b=JSON.parse(raw);
    assert(raw.length<=256*1024&&b.bucket===bucket&&b.generation===103&&b.compactIndexVersion===2);
    lookup.push(Buffer.from(hash(raw),'hex'));
    for(const [k,[h,n]] of Object.entries(b.files).filter(([k])=>k.startsWith('profile-results/'))){
      assert.equal(hash(k).slice(0,2),bucket);assert(profileKeys.delete(k));
      assert.equal(Buffer.from(h,'base64url').toString('hex'),files[k].sha256);assert.equal(files[k].decodedBytes,n);
    }
  }
  assert.equal(profileKeys.size,0);pins.lookups=Buffer.concat(lookup).toString('base64');
  const profiles=new Map();
  const byTrack=new Map();
  for(const k of Object.keys(files).filter(k=>k.startsWith('profile-results/'))){
    const p=read(k);assert.equal(k,'profile-results/'+p.accountId+'.json');profiles.set(p.accountId,p);
    for(const r of p.results){
      if(!byTrack.has(r.trackId))byTrack.set(r.trackId,new Map());
      const group=byTrack.get(r.trackId);assert(!group.has(p.accountId));group.set(p.accountId,r);
    }
  }
  const unsupported=[],stats={profiles:profiles.size,boards:0,eligible:0,rows:0,ties:0,pages:0,issues:{}};
  for(const k of manifestKeys){
    const m=read(k),id=m.trackId,field=byTrack.get(id)||new Map();
    stats.boards++;const issues=new Set();let prior=null,i=0;
    if(!m.sourceComplete||m.totalEntriesExact!==true||m.ranksExact!==true||m.totalEntries!==m.publishedEntries||m.pageSize!==100||m.pageCount!==Math.ceil(m.totalEntries/100))issues.add('manifest');
    const seen=new Set();
    for(const b of m.pageBounds){
      stats.pages++;const p=read(b.path);
      if(p.trackId!==id||p.offset!==i||p.entries[0]?.timeMs!==b.minTimeMs||p.entries.at(-1)?.timeMs!==b.maxTimeMs)issues.add('page');
      for(const e of p.entries){
        i++;const r=field.get(e.accountId);
        if(!r||!r.complete||!['rank','position','fieldSize','uploadId','timeMs','frames','replayHash','runVerified'].every(key=>r[key]===e[key]))issues.add('lookup');
        if(!Number.isSafeInteger(e.uploadId)||!Number.isSafeInteger(e.frames)||e.timingVersion<2||e.trackId!==id||e.position!==i||e.rank!==i||e.globalRank!==i||e.fieldSize!==m.totalEntries||seen.has(e.accountId))issues.add('row');
        if(prior&&e.timeMs===prior.timeMs)stats.ties++;
        if(prior&&(e.timeMs<prior.timeMs||e.timeMs===prior.timeMs&&prior.accountId.localeCompare(e.accountId)>=0))issues.add('order');
        prior=e;seen.add(e.accountId);
      }
    }
    stats.rows+=i;if(i!==m.totalEntries||field.size!==i)issues.add('coverage');
    if(!issues.size)stats.eligible++;else{unsupported.push(id);for(const reason of issues)stats.issues[reason]=(stats.issues[reason]||0)+1;}
  }
  assert.equal(stats.boards,600);assert.equal(stats.rows,44831);
  assert.deepEqual(unsupported,[]);
  assert.deepEqual(pins,pinned);
});

const baseUrl='https://offline.invalid/public-snapshots103/';
function localReader(mutate){
  const requests=[];
  const reader=createPublicSnapshotReader({packed:true,bootstrap:true,optimizedIndex:true,byteCache:false,baseUrl,
    fetchImpl:async input=>{
      const href=new URL(input).href;
      if(href==='https://offline.invalid/snapshot-current.json')return Response.json({currentdir:'public-snapshots104'});
      assert(href.startsWith(baseUrl));
      const key=href.slice(baseUrl.length);
      assert.match(key,/^(bootstrap-(fast|index)\.json|[a-f0-9]{64}\.bin|lookup-shards\/[a-f0-9]{2}\.json)$/);
      requests.push(key);
      const b=bytes(key);
      return await mutate?.(key,b)??new Response(b);
    }});
  return {requests,reader};
}
const request={trackId:'5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038',
  accountId:'f'.repeat(64),offset:0,limit:20,onlyVerified:false,finishOnly:true};
test('only the finish path resolves a complete field and negative profile, without reading all pages',async()=>{
  const {reader,requests}=localReader();
  const read=extra=>reader.certifiedNativeTrackWindow({...request,...extra});
  assert.equal(await read({onlyVerified:true}),null);
  assert.equal(await read({signal:AbortSignal.abort()}),null);
  const [first,again]=await Promise.all([read(),read()]);
  assert.equal(first?.total,5639);
  assert.equal(first.own,null);
  assert.deepEqual(first.rows,again.rows);
  assert.equal(first.rows.length,20);
  assert.equal(new Set(requests).size,requests.length);
  assert.equal(requests.length,4);
  const late=await read({offset:3950});
  assert.equal(late.rows[13].rank,3964);
  const own=await read({accountId:late.rows[13].accountId});
  assert.deepEqual(own.own,{position:3964,id:late.rows[13].uploadId,frames:late.rows[13].frames});
  assert.equal(requests.length,7);
  const controller=new AbortController();
  const pending=read({offset:5100,signal:controller.signal});
  controller.abort();
  assert.equal(await pending,null);
  await reader.refresh();
  assert.equal(reader.packageInfo().generation,104);
  assert.equal(await read(),null);
});
test('corruption is not an absent own row, and transient absence can recover',async()=>{
  for(const pattern of [/^lookup-shards/,/^bootstrap/,/\.bin$/]){
    const {reader}=localReader((key,b)=>pattern.test(key)?new Response(Buffer.concat([b,Buffer.from(' ')])):null);
    assert.equal(await reader.certifiedNativeTrackWindow(request),null);
  }
  let unavailable=true;
  const {reader}=localReader(key=>unavailable&&key.startsWith('lookup-shards/')?new Response(null,{status:404}):null);
  assert.equal(await reader.certifiedNativeTrackWindow(request),null);
  unavailable=false;
  assert.equal((await reader.certifiedNativeTrackWindow(request))?.total,5639);
});
