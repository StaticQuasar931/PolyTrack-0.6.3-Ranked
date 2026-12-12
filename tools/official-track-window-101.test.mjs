import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPublicSnapshotReader} from './public-snapshot-client.mjs';
import {expandFullSnapshotIndex} from './private-snapshot-index.mjs';

const root=process.env.POLYTRACK_SNAPSHOT_TEST_ROOT||fileURLToPath(new URL('../',import.meta.url));
const published=name=>readFileSync(join(root,'public-snapshots101',name));
const sha=data=>createHash('sha256').update(data).digest('hex');
const digest='7684569817bcafee30303e26982fd4ad5e60980917632d23553c37b1c211d791';
const filename='official-'+digest+'.json';
const pack=readFileSync(new URL(filename,import.meta.url));
const [header,...pages]=JSON.parse(pack);
const [first,second]=pages;
const trackId=first.trackId;
const accountId='a'.repeat(64);
const request={trackId,accountId};
const origin='https://offline.invalid/';
const baseUrl=origin+'public-snapshots101/';

function fixture(options={}){
  let generation=101,clock=0;
  const ranges=[],files=[];
  const read=createPublicSnapshotReader({baseUrl,packed:true,bootstrap:true,optimizedIndex:true,now:()=>clock,
    fetchImpl:async (input,init)=>{
      const url=new URL(input);
      if(url.pathname.endsWith('/'+filename)){
        assert.equal(init.credentials,'omit');
        const [,start,end]=/^bytes=(\d+)-(\d+)$/.exec(init.headers.Range).map(Number);
        ranges.push(start);
        if(options.respond){
          const custom=await options.respond(start,end,ranges.length);
          if(custom)return custom;
        }
        return new Response(pack.subarray(start,end+1),{status:206,headers:{
          'Content-Range':'bytes '+start+'-'+end+'/'+pack.length,'Content-Length':String(end-start+1)
        }});
      }
      if(url.href===origin+'snapshot-current.json')return Response.json({currentdir:'public-snapshots'+generation});
      assert.ok(url.href.startsWith(baseUrl));
      const path=url.href.slice(baseUrl.length);
      assert.match(path,/^(?:(?:bootstrap-fast|index)\.json|[a-f0-9]{64}\.bin|lookup-shards\/[a-f0-9]{2}\.json)$/);
      files.push(path);
      const bytes=published(path);
      return new Response(options.override?.(path,bytes)??bytes);
    }});
  return {read,ranges,files,window:overrides=>read.certifiedNativeTrackWindow({...request,...overrides}),
    async change(next){clock+=121000;generation=next;assert.equal(await read.refresh(),true);}};
}

test('Gen 101 pack only repackages published first rows; every manifest, page and lookup has an exact pin',()=>{
  assert.equal(sha(pack),digest);
  const source=published('index.json'),bootstrap=published('bootstrap-fast.json');
  assert.equal(sha(source),header.indexPin);
  assert.equal(sha(bootstrap),header.bootstrapSha256);
  const {files}=expandFullSnapshotIndex(JSON.parse(source));
  const compact=JSON.parse(bootstrap);
  assert.equal(compact.generation,101);
  const get=key=>{
    const record=files[key],bytes=published(record.path);
    assert.equal(compact.files[key][0],record.sha256);
    assert.equal(sha(bytes),record.sha256);
    return JSON.parse(gunzipSync(bytes.map(n=>n^167)));
  };
  assert.equal(pages.length,17);
  assert.equal(new Set(pages.map(p=>p.trackId)).size,17);
  let total=0,verified=0;
  for(const page of pages){
    const pin=header.tracks[page.trackId];
    const manifestKey='track-manifests/'+page.trackId+'.json';
    const manifest=get(manifestKey);
    assert.equal(pin.manifestHash,files[manifestKey].sha256);
    assert.equal(sha(JSON.stringify(page)),pin.firstSha256);
    assert.equal(pin.nativeWindow.sourceCount,manifest.totalEntries);
    const flags=Buffer.from(pin.nativeWindow.verified,'base64');
    let count=0,green=0;
    for(let n=1;n<=manifest.pageCount;n++){
      const full=get('track-pages/'+page.trackId+'/'+n+'.json');
      if(n===1){
        const slice={...full,kind:'certified-track-first20',count:20,entries:full.entries.slice(0,20)};
        assert.equal(sha(JSON.stringify(slice)),pin.firstSha256);
      }
      for(const entry of full.entries){
        assert.equal(Boolean(flags[count>>3]&(1<<(count&7))),entry.runVerified===true);
        if(entry.runVerified===true)green++;
        assert.equal(entry.rank,++count);
      }
    }
    assert.equal(count,manifest.totalEntries);
    assert.equal(green,pin.nativeWindow.verifiedRows);
    total+=count;verified+=green;
  }
  assert.deepEqual([total,verified],[27059,25004]);
  assert.equal(header.lookupSha256.length,256);
  for(let n=0;n<256;n++)assert.equal(sha(published('lookup-shards/'+n.toString(16).padStart(2,'0')+'.json')),header.lookupSha256[n]);
});

test('first page, exact own row and later mutations stay isolated; unrelated keys do not request the pack',async()=>{
  const f=fixture();
  assert.equal(await f.window({trackId:'f'.repeat(64)}),null);
  assert.equal(f.ranges.length,0);
  const owner=first.entries[3];
  const result=await f.window({accountId:owner.accountId});
  assert.equal(result.own.position,owner.rank);
  assert.equal(result.own.id,owner.uploadId);
  assert.equal(result.total,first.totalEntries);
  assert.equal(result.rows.length,20);
  assert.equal(f.ranges.length,2);
  assert.ok(!f.files.includes('index.json'));
  const next=await f.window({offset:100});
  const original=next.rows[0].timeMs;
  next.rows[0].timeMs++;
  const again=await f.window({offset:100});
  assert.equal(again.rows[0].timeMs,original);
  assert.equal(again.rows[0].rank,101);
  assert.deepEqual(Object.keys(result.package).sort(),['baseUrl','epoch']);
});

test('a mismatched bootstrap never certifies or consults a substituted manifest',async()=>{
  const f=fixture({override:(path,bytes)=>path==='bootstrap-fast.json'?Buffer.concat([bytes,Buffer.from(' ')]):bytes});
  assert.equal(await f.window(),null);
  assert.ok(f.files.every(path=>path==='bootstrap-fast.json'));
});

test('concurrent cold tracks share a single full CDN body even with a cached directory',async()=>{
  const cache=new Map();
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    setItem:(k,v)=>cache.set(k,v),getItem:k=>cache.get(k)??null,removeItem:k=>cache.delete(k)
  }});
  try{
    assert.equal((await fixture().window()).rows.length,20);
    for(const [key,value] of cache)if(!JSON.parse(value).indexPin)cache.delete(key);
    const f=fixture({respond:()=>new Response(pack)});
    const [a,b]=await Promise.all([f.window(),f.window({trackId:second.trackId})]);
    assert.equal(a.rows[0].trackId,trackId);
    assert.equal(b.rows[0].trackId,second.trackId);
    assert.equal(f.ranges.length,1);
    assert.notEqual(f.ranges[0],1);
  }finally{
    if(descriptor)Object.defineProperty(globalThis,'sessionStorage',descriptor);
    else delete globalThis.sessionStorage;
  }
});

test('a stale failure cannot throttle a new Gen 101 visit after rollover and rollback',{timeout:5000},async()=>{
  let notify,finish;
  const started=new Promise(done=>{notify=done;});
  const delayed=new Promise(done=>{finish=done;});
  const f=fixture({respond:async(_start,_end,n)=>{
    if(n===1){notify();await delayed;return new Response(null,{status:404});}
  }});
  const prior=f.window();
  await started;
  await f.change(102);
  await f.change(101);
  const current=f.window();
  finish();
  assert.equal(await prior,null);
  assert.equal((await current).package.epoch,2);
  assert.equal((await f.window()).rows.length,20);
  assert.equal(f.ranges.filter(start=>start===1).length,2);
});

test('bad whole responses are not first-page proof; oversized streams are cancelled',async()=>{
  const corrupt=Buffer.from(pack);
  corrupt[corrupt.length-10]^=1;
  for(const body of [corrupt,pack.subarray(0,-1)]){
    assert.equal(await fixture({respond:()=>new Response(body)}).window(),null);
  }
  let cancelled=0;
  const over=()=>new Response(new ReadableStream({
    start(c){c.enqueue(pack);c.enqueue(new Uint8Array(1));},
    cancel(){cancelled++;}
  }));
  assert.equal(await fixture({respond:over}).window(),null);
  assert.equal(cancelled,1);
});

test('a missing first slice reads just the matching authenticated ordinary page and preserves the exact field',async()=>{
  const f=fixture({respond:start=>start===1?null:new Response(null,{status:404})});
  const result=await f.window();
  assert.equal(result.total,first.totalEntries);
  assert.equal(sha(JSON.stringify(result.rows)),sha(JSON.stringify(first.entries)));
  assert.equal(f.ranges.length,2);
  assert.equal(f.files.filter(path=>path.endsWith('.bin')).length,2); // manifest and page 1
  assert.ok(!f.files.includes('index.json'));
});

test('certified rows show the canonical identity, not a stale nickname; retain rank and replay',()=>{
  const code=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
  const body=(name,end)=>code.slice(code.indexOf('  function '+name+'('),code.indexOf(end,code.indexOf('  function '+name+'(')));
  const row=Object.freeze({accountId,position:13,uploadId:'123',nickname:'Older alias',name:'Published',identityUpdatedAt:2});
  const updates=[];
  let readable=true;
  const display=runInNewContext(body('canonicalDisplayName','  const sdkScriptLoads')+
    body('certifiedDisplayEntries','  async function tryCertifiedNativeWindow')+';certifiedDisplayEntries',{
    createLastKnownNameBatch:()=>!readable?null:({remember:(id,name)=>updates.push([id,name]),flush:()=>updates.push('flush')}),
    rowIdentityFreshness:r=>r?.identityUpdatedAt||0,
    overlaySnapshotRacerDirectory:rows=>rows, enrichLegacyLeaderboardEntries:rows=>rows,
    overallEntriesCache:null, readOverallSnapshotCache:()=>null, safeDisplayName:name=>name,
    snapshotRacerDirectoryIdentity:id=>id===accountId?{name:'Published',nickname:'Older alias',updatedAt:5}:null
  });
  const [shown,newer]=display([row,{...row,nickname:'New identity',identityUpdatedAt:6}],1,'');
  assert.deepEqual({...shown},{...row,nickname:'Published'});
  assert.equal(newer.name,'New identity');
  assert.deepEqual(updates,[[accountId,'Published'],[accountId,'New identity'],'flush']);
  assert.equal(row.nickname,'Older alias');
  readable=false;
  const [withoutCache]=display([row],1,'');
  assert.deepEqual({...withoutCache},{...shown});
  assert.equal(updates.length,3);
});
