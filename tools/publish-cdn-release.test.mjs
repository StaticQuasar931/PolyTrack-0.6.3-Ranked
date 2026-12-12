import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,mkdir,readFile,readdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {releasePlan,checkReleaseFiles,refreshReleasePointer,publishRelease,publishAssetTree,listReleaseTreeEntries,bindSnapshotPackage,sameReleasePointer,validReleasePointer,includeReleaseAsset,assertCdnAssetSizes,POINTER_URL,POINTER_MIRRORS,REPOSITORY,validPurgeState} from './publish-cdn-release.mjs';
import {snapshotPayloadShard,parseSnapshotPayloadShards} from './snapshot-payload-shards.mjs';
import {MAX_RELEASE_PROBES} from './publish-cdn-release.mjs';

const sha='a'.repeat(40),hash=b=>createHash('sha256').update(b).digest('hex');
function isolatedGitEnvironment(inherited,overrides={}){
  const env={...inherited,...overrides};
  for(const key of Object.keys(env)){
    const local=/^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX|SHALLOW_FILE|GRAFT_FILE|IMPLICIT_WORK_TREE|CONFIG|CONFIG_COUNT|CONFIG_PARAMETERS|CONFIG_KEY_\d+|CONFIG_VALUE_\d+)$/i.test(key);
    // Publisher overrides copy process.env too; only a deliberate new value is local to this fixture.
    if(local&&(!Object.hasOwn(overrides,key)||overrides[key]===inherited[key]))delete env[key];
  }
  return env;
}

test('release plan accepts a compact full index without changing its pinned bytes',async()=>{
  const {files,read}=fixture(),name='public-snapshots1/index.json',full=JSON.parse(files.get(name));
  const compact=JSON.stringify({...full,compactIndexVersion:1,partial:false,
    files:Object.fromEntries(Object.entries(full.files).map(([key,record])=>[key,[record.sha256,record.decodedBytes]]))});
  files.set(name,Buffer.from(compact));
  const plan=await releasePlan({root:'unused',commit:sha,read});
  assert.equal(plan.files.find(file=>file.path===name).sha256,hash(compact));
  assert.equal(plan.compactIndex,undefined);
});
function fixture(){
  const payload=Buffer.from('rankings fixture'),id=hash(payload);
  const files=new Map(Object.entries({
    'index.html':'<head><meta name="polytrack-snapshot" content="./public-snapshots1/"><script src="./main.bundle.js"></script><script src="./polytrack_062_patch.js"></script></head>',
    'events/standings-preview.json':'{}',
    'tools/overall-rank-history.json':JSON.stringify({schemaVersion:1,directory:'public-snapshots1',observedAt:1000,rows:{}}),
    'snapshot-current.json':JSON.stringify({currentdir:'public-snapshots1'}),
    'public-snapshots1/index.json':JSON.stringify({schemaVersion:1,generation:1,encoding:'gzip-xor-a7-v1',files:Object.fromEntries(['overall-manifest.json','overall-preview.json','overall-pages/1.json'].map(name=>[name,{path:id+'.bin',sha256:id,decodedBytes:payload.length}]))}),
    'public-snapshots1/bootstrap-fast.json':JSON.stringify({schemaVersion:1,generation:1,encoding:'gzip-xor-a7-v1',compactIndexVersion:1,partial:true,fallbackIndex:'index.json',files:Object.fromEntries(['overall-manifest.json','overall-preview.json','overall-pages/1.json'].map(name=>[name,[id,payload.length]]))}),
    'tools/overall-local-controller.mjs':'/* controller */','tools/overall-local-projection.mjs':'/* projection */','tools/practice-profile.mjs':'/* practice */','tools/unique-profile-name.mjs':'/* atomic names */','tools/public-snapshot-client.mjs':'/* reader */','tools/snapshot-metadata-recovery.mjs':'/* metadata */','events/client.mjs':'/* events */',
    ['public-snapshots1/'+id+'.bin']:payload,
    'extra-tracks/catalog-ui.mjs':'/* catalog */','extra-tracks/pack-ui.mjs':'/* packs */',
    'site-version.json':'{}','main.bundle.js':'/* game */','polytrack_062_patch.js':'/* patch */','simulation_worker.bundle.js':'/* worker */','polytrack_physics.wasm':'wasm fixture'
  }).map(([k,v])=>[k,Buffer.from(v)]));
  const full=JSON.parse(files.get('public-snapshots1/index.json'));
  const covered=new Set();
  for(let n=0;covered.size<4;n++){
    const bytes=Buffer.from('payload shard fixture '+n),hashValue=hash(bytes),bucket=snapshotPayloadShard(hashValue+'.bin',4);
    if(covered.has(bucket))continue;
    covered.add(bucket);files.set('public-snapshots1/'+hashValue+'.bin',bytes);
    full.files['recordings/'+(n+1)+'.json']={path:hashValue+'.bin',sha256:hashValue,decodedBytes:bytes.length};
  }
  files.set('public-snapshots1/index.json',Buffer.from(JSON.stringify(full)));
  return {files,read:async file=>{if(!files.has(file))throw Error('Missing '+file);return files.get(file);}};
}
const response=bytes=>({ok:true,async arrayBuffer(){return Buffer.from(bytes);}});

async function expandedProbeFixture(total,recursive){
  const f=fixture(),base=await releasePlan({commit:sha,...f});
  const extra=total-base.files.length;
  if(recursive){
    f.files.set('polytrack_062_patch.js',Buffer.from("import('./tools/probe-root.mjs');"));
    const imports=[];
    for(let i=1;i<extra;i++){imports.push(`import './probe-${i}.mjs';`);f.files.set(`tools/probe-${i}.mjs`,Buffer.from('export const ready=true;'));}
    f.files.set('tools/probe-root.mjs',Buffer.from(imports.join('\n')));
  }else{
    const links=[];
    for(let i=0;i<extra;i++){links.push(`<link href="./images/probe-${i}.svg">`);f.files.set(`images/probe-${i}.svg`,Buffer.from('<svg/>'));}
    f.files.set('index.html',Buffer.from(f.files.get('index.html').toString().replace('</head>',links.join('')+'</head>')));
  }
  return f;
}

test('reviewed 288-probe ceiling admits the 260-asset UI closure and exact boundary',async()=>{
  assert.equal(MAX_RELEASE_PROBES,288,'changing this reviewed policy requires explicit review');
  for(const recursive of [false,true])for(const size of [260,288]){
    const f=await expandedProbeFixture(size,recursive),plan=await releasePlan({commit:sha,...f});
    assert.equal(plan.files.length,size);assert.equal(new Set(plan.files.map(file=>file.path)).size,size);
    for(const file of plan.files)assert.equal(file.sha256,hash(await f.read(file.path)),'every admitted asset remains byte-bound');
  }
});

test('entry assets and recursive module growth still reject 289 release probes',async()=>{
  for(const recursive of [false,true])await assert.rejects(releasePlan({commit:sha,...await expandedProbeFixture(289,recursive)}),/requires review: too many release probes/);
});

test('a release references a whole commit, including unchanged entry files', async()=>{
  const f=fixture(),first=await releasePlan({commit:sha,...f}),second=await releasePlan({commit:'b'.repeat(40),...f});
  assert.equal(first.pointer.indexSha256,second.pointer.indexSha256);
  assert.notEqual(first.pointer.commit,second.pointer.commit);
  assert.ok(first.files.some(f=>f.path.endsWith('.wasm')));
});
test('invalid commit, mismatched generation and missing rankings fail closed',async()=>{
  await assert.rejects(releasePlan({commit:'main',...fixture()}),/SHA/);
  let f=fixture();f.files.set('snapshot-current.json',Buffer.from('{"currentdir":"public-snapshots2"}'));
  await assert.rejects(releasePlan({commit:sha,...f}),/disagree/);
  f=fixture();f.files.set('public-snapshots1/index.json',Buffer.from('{"schemaVersion":1,"generation":1,"encoding":"gzip-xor-a7-v1","files":{}}'));
  await assert.rejects(releasePlan({commit:sha,...f}),/fast snapshot entry|Missing initial rankings/);
  f=fixture();f.files.set('public-snapshots1/bootstrap-fast.json',Buffer.from('{}'));
  await assert.rejects(releasePlan({commit:sha,...f}),/Invalid fast snapshot/);
});
test('bootstrap rejects malformed non-ranking entries and missing runtime fields',async()=>{
  const f=fixture(),fast=JSON.parse(await f.read('public-snapshots1/bootstrap-fast.json'));
  fast.files['track-statistics.json']=['not-a-hash',1];
  f.files.set('public-snapshots1/bootstrap-fast.json',Buffer.from(JSON.stringify(fast)));
  await assert.rejects(releasePlan({commit:sha,...f}),/Invalid fast snapshot entry/);
  delete fast.files['track-statistics.json'];delete fast.partial;
  f.files.set('public-snapshots1/bootstrap-fast.json',Buffer.from(JSON.stringify(fast)));
  await assert.rejects(releasePlan({commit:sha,...f}),/Invalid fast snapshot index/);
});
test('CDN readiness compares every boot asset to local committed bytes',async()=>{
  const f=fixture(),plan=await releasePlan({commit:sha,...f}),calls=[];
  await checkReleaseFiles(plan,{fetchImpl:async url=>{calls.push(url);const file=url.split('@'+sha+'/')[1];return response(await f.read(file));}});
  assert.equal(calls.length,plan.files.length);
  assert.ok(calls.every(u=>u.startsWith('https://cdn.jsdelivr.net/gh/'+REPOSITORY+'@'+sha+'/')));
});
test('failed or wrong CDN bytes stop publication with bounded retries',async()=>{
  let count=0;
  await assert.rejects(checkReleaseFiles({pointer:{commit:sha},files:[{path:'index.html',sha256:hash('correct')}]},{fetchImpl:async()=>{count++;return response('wrong');},sleep:async()=>{}}),/not advertised/);
  assert.equal(count,3);
});
test('transient CDN 403 can recover after the old nine-second retry window',async()=>{
  let calls=0,time=0;const delays=[],messages=[];
  await checkReleaseFiles({pointer:{commit:sha},files:[{path:'images/paste.svg',sha256:hash('icon')}]},{
    fetchImpl:async()=>++calls<4?{ok:false,status:403}:response('icon'),now:()=>time,
    sleep:async ms=>{delays.push(ms);time+=ms;},log:message=>messages.push(message)});
  assert.equal(calls,4);assert.deepEqual(delays,[5000,15000,30000]);assert.ok(time>9000);
  assert.ok(messages.every(message=>message.includes('images/paste.svg')));
});
test('persistent CDN errors still fail closed after bounded backoff',async()=>{
  let calls=0,time=0;
  await assert.rejects(checkReleaseFiles({pointer:{commit:sha},files:[{path:'images/paste.svg',sha256:hash('icon')}]},{
    fetchImpl:async()=>{calls++;return {ok:false,status:403};},now:()=>time,
    sleep:async ms=>{time+=ms;},log:()=>{}}),/not advertised: images\/paste.svg after 5 attempts/);
  assert.equal(calls,5);assert.equal(time,110000);
});
test('Retry-After is respected within the readiness budget',async()=>{
  let calls=0,time=0;const delays=[];
  await checkReleaseFiles({pointer:{commit:sha},files:[{path:'index.html',sha256:hash('html')}]},{
    fetchImpl:async()=>++calls===1?{ok:false,status:429,headers:{get:()=> '45'}}:response('html'),now:()=>time,
    sleep:async ms=>{delays.push(ms);time+=ms;},log:()=>{}});
  assert.deepEqual(delays,[45000]);
});
test('readiness budget stops further retries instead of waiting indefinitely',async()=>{
  let calls=0,time=0;
  await assert.rejects(checkReleaseFiles({pointer:{commit:sha},files:[{path:'index.html',sha256:hash('html')}]},{
    fetchImpl:async()=>{calls++;time+=110000;return {ok:false,status:503};},now:()=>time,
    sleep:async ms=>{time+=ms;},log:()=>{}}),/not advertised/);
  assert.equal(calls,3);
});
test('package-size denial is permanent and is not retried as a temporary 403',async()=>{
  let calls=0;
  await assert.rejects(checkReleaseFiles({pointer:{commit:sha},files:[{path:'index.html',sha256:hash('html')}]},{
    fetchImpl:async()=>{calls++;return {ok:false,status:403,text:async()=> 'Package size exceeded the configured limit of 50 MB.'};},
    sleep:async()=>assert.fail('must not retry package size errors'),log:()=>{}}),/after 1 attempts/);
  assert.equal(calls,1);
});
test('compact tree keeps current snapshots and runtime while excluding old generations and development files',()=>{
  for(const file of ['index.html','main.bundle.js','images/paste.svg','events/session.mjs','public-snapshots52/abc.bin','tools/public-snapshot-client.mjs'])assert.equal(includeReleaseAsset(file,'public-snapshots52'),true,file);
  for(const file of ['public-snapshots37/abc.bin','.github/workflows/verify.yml','docs/notes.md','tools/verifier/run.mjs','workers/ranked/test/unit.test.js','tools/example.test.mjs','verification-ledger/manifest.json','verification-ledger/abc.json','verification-ledger-current.json'])assert.equal(includeReleaseAsset(file,'public-snapshots52'),false,file);
});
test('every CDN file, not only readiness probes, must be strictly below 20 MB',()=>{
  assert.doesNotThrow(()=>assertCdnAssetSizes([{path:'large.bin',bytes:19999999}]));
  for(const bytes of [20000000,20000001,NaN,-1])assert.throws(()=>assertCdnAssetSizes([{path:'large.bin',bytes}]),/under 20,000,000/);
});

test('partition Git listings never recurse through historical snapshot generations and preserve all requested probes',async()=>{
  const f=fixture(),plan=await releasePlan({commit:sha,...f});
  f.files.set('public-snapshots0/obsolete.bin',Buffer.from('old'));
  f.files.set('public-snapshots900/obsolete.bin',Buffer.from('old'));
  const blob=file=>'100644 blob '+'b'.repeat(40)+' '+f.files.get(file).length+'\t'+file+'\0';
  for(const partition of ['snapshot','metadata','payload','runtime','all']){
    const calls=[];
    const git=args=>{
      calls.push(args);assert.equal(args[0],'ls-tree');assert.ok(!args.some(arg=>arg.includes(':(')),'no unsupported pathspec magic');
      if(!args.includes('-r')){
        assert.deepEqual(args,['ls-tree','-l','-z',sha]);
        return [...new Set([...f.files.keys()].map(file=>file.split('/')[0]))].map(root=>
          f.files.has(root)?blob(root):'040000 tree '+'c'.repeat(40)+' -\t'+root+'\0').join('');
      }
      const separator=args.indexOf('--');assert.ok(separator>0,'recursive calls must be explicitly scoped');
      const roots=args.slice(separator+1);assert.ok(roots.length>0);
      assert.ok(!roots.includes('public-snapshots0')&&!roots.includes('public-snapshots900'));
      if(['snapshot','metadata','payload'].includes(partition))assert.deepEqual(roots,['public-snapshots1','snapshot-current.json']);
      else assert.equal(roots.includes('public-snapshots1'),partition==='all');
      return [...f.files.keys()].filter(file=>roots.some(root=>file===root||file.startsWith(root+'/'))).map(blob).join('');
    };
    const paths=new Set(listReleaseTreeEntries(plan,git,partition).map(line=>line.split('\t')[1]));
    for(const probe of plan.files){
      const snapshot=probe.path.startsWith('public-snapshots1/');
      if(partition==='all'||partition==='runtime'&&!snapshot||['snapshot','metadata','payload'].includes(partition)&&(snapshot||probe.path==='snapshot-current.json'))
        assert.ok(paths.has(probe.path),partition+' retains '+probe.path);
    }
    assert.equal(calls.length,['runtime','all'].includes(partition)?2:1);
    assert.ok(![...paths].some(file=>/^public-snapshots(?:0|900)\//.test(file)));
  }
});

test('empty root listing cannot fall back to an unscoped recursive scan',()=>{
  const calls=[];
  assert.deepEqual(listReleaseTreeEntries({pointer:{commit:sha,snapshotDirectory:'public-snapshots1'}},args=>{calls.push(args);return '';},'runtime'),[]);
  assert.equal(calls.length,1);
});
test('the full tar archive, including padding, must stay strictly below 49 MB before push',async()=>{
  const calls=[];
  await assert.rejects(publishAssetTree({pointer:{commit:sha,snapshotDirectory:'public-snapshots1'},files:[{path:'index.html'}]},args=>{
    calls.push(args[0]);
    if(args[0]==='ls-tree')return '100644 blob '+'b'.repeat(40)+' 1\tindex.html\0';
    if(args[0]==='write-tree')return 'c'.repeat(40);
    if(args[0]==='archive')return Buffer.alloc(49000000);
    if(['read-tree','update-index'].includes(args[0]))return '';
    assert.fail('archive rejection must precede remote or push: '+args[0]);
  }),/49 MB/);
  assert.ok(!calls.includes('push'));
});
test('a current loader pointer avoids redundant purges',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer,calls=[];
  const result=await refreshReleasePointer(expected,{sleep:async()=>{},fetchImpl:async url=>{calls.push(url);return response(JSON.stringify(expected));}});
  assert.deepEqual(calls,[POINTER_URL]);assert.equal(result.purges,0);assert.equal(result.confirmed,true);
});
test('purge success with stale pointer defers without claiming confirmation',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer,calls=[];let time=0;
  const result=await refreshReleasePointer(expected,{now:()=>time,log:()=>{},sleep:async ms=>{time+=ms;},fetchImpl:async url=>{calls.push(url);return response(JSON.stringify(url.includes('purge.jsdelivr.net')?{status:'finished'}:{...expected,commit:'b'.repeat(40)}));}});
  assert.equal(result.status,'deferred');assert.equal(result.reason,'propagation-pending');assert.equal(result.confirmed,false);assert.equal(result.purges,1);
  assert.ok(result.retryAfterMs>3000000);assert.ok(result.retryAfterMs<=3600000);
  assert.equal(calls.filter(url=>url.includes('purge.jsdelivr.net')).length,1);
  assert.ok(calls.length<=12);assert.equal(calls.filter(url=>POINTER_MIRRORS.includes(url)).length,2);assert.ok(time<=240000);assert.ok(time>49000);
});

test('delayed CDN propagation recovers beyond the old 49-second limit without repeated purging',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer,calls=[];let time=0;
  const result=await refreshReleasePointer(expected,{now:()=>time,log:()=>{},sleep:async ms=>{time+=ms;},fetchImpl:async url=>{
    calls.push(url);return response(JSON.stringify(url.includes('purge.jsdelivr.net')?{status:'finished'}:time<110000?{...expected,commit:'b'.repeat(40)}:expected));
  }});
  assert.equal(result.confirmed,true);assert.equal(result.elapsedMs,110000);assert.equal(result.purges,1);
  assert.ok(calls.every(url=>url===POINTER_URL||url===POINTER_URL.replace('://cdn.','://purge.')));
});

test('purge transport failures do not prevent confirming actually current content',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;let reads=0;
  const result=await refreshReleasePointer(expected,{log:()=>{},sleep:async()=>{},fetchImpl:async url=>{
    if(url.includes('purge.jsdelivr.net'))throw TypeError('fetch failed');
    return response(JSON.stringify(++reads===1?{...expected,commit:'b'.repeat(40)}:expected));
  }});
  assert.equal(result.confirmed,true);assert.equal(result.purges,1);assert.equal(reads,2);
});

test('finished purge with a throttled path defers honestly instead of claiming propagation',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer,calls=[];
  const result=await refreshReleasePointer(expected,{sleep:async()=>assert.fail('do not wait through a provider cooldown'),fetchImpl:async url=>{
    calls.push(url);return response(JSON.stringify(url.includes('purge.jsdelivr.net')?
      {status:'finished',paths:{[new URL(POINTER_URL).pathname]:{throttled:true,throttlingReset:2561}}}:{...expected,commit:'b'.repeat(40)}));
  }});
  assert.equal(result.confirmed,false);assert.equal(result.status,'deferred');assert.equal(result.reason,'purge-throttled');assert.equal(result.retryAfterMs,2561000);assert.equal(calls.length,4);
});

test('purge HTTP rate limiting is deferred without replaying captures or waiting out the cooldown',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;
  const result=await refreshReleasePointer(expected,{sleep:async()=>assert.fail('do not spin on 429'),fetchImpl:async url=>url.includes('purge.jsdelivr.net')?
    {ok:false,status:429,headers:{get:()=> '120'}}:response(JSON.stringify({...expected,commit:'b'.repeat(40)}))});
  assert.equal(result.confirmed,false);assert.equal(result.status,'deferred');assert.equal(result.reason,'purge-rate-limited');assert.equal(result.retryAfterMs,120000);
});

test('an invalid or foreign pointer cannot become a successful release confirmation',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;let calls=0;
  for(const actual of [{...expected,repository:'another/repository'},{...expected,indexSha256:'bad'},{...expected,publishedAt:'invalid'},null]){
    await assert.rejects(refreshReleasePointer(expected,{fetchImpl:async()=>{calls++;return response(JSON.stringify(actual));}}),/Invalid CDN release pointer/);
  }
  assert.equal(calls,4);
  await assert.rejects(refreshReleasePointer({...expected,commit:'main'},{fetchImpl:async()=>assert.fail('invalid expected pointer must not fetch')}),/Invalid expected/);
});

test('source commit equality is checked even when immutable asset bytes are unchanged',async()=>{
  const expected={...(await releasePlan({commit:sha,...fixture()})).pointer,sourceCommit:'f'.repeat(40)};let reads=0;
  const result=await refreshReleasePointer(expected,{log:()=>{},sleep:async()=>{},fetchImpl:async url=>response(JSON.stringify(url.includes('purge.jsdelivr.net')?{status:'finished'}:++reads===1?{...expected,sourceCommit:'e'.repeat(40)}:expected))});
  assert.equal(reads,2);assert.equal(result.confirmed,true);
});

test('fresh mirrors cannot confirm a stale canonical loader URL',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;let time=0;
  const result=await refreshReleasePointer(expected,{now:()=>time,sleep:async ms=>{time+=ms;},log:()=>{},
    fetchImpl:async url=>response(JSON.stringify(POINTER_MIRRORS.includes(url)?expected:url.includes('purge.')?{status:'finished'}:{...expected,commit:'b'.repeat(40)}))});
  assert.equal(result.status,'deferred');assert.equal(result.confirmed,false);assert.equal(result.mirrors.length,2);assert.ok(result.mirrors.every(row=>row.status==='current'));
});

test('obsolete authoritative pointer stops polling and purging, not falsely confirming replacement',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;
  const result=await refreshReleasePointer(expected,{getCurrentPointer:async()=>({...expected,commit:'b'.repeat(40)}),
    fetchImpl:async()=>assert.fail('obsolete pointer must not touch CDN'),sleep:async()=>assert.fail('obsolete job must stop')});
  assert.equal(result.status,'superseded');assert.equal(result.confirmed,false);assert.equal(result.purges,0);
});

test('authority changing while the CDN request is in flight prevents stale confirmation',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;let checks=0;
  const result=await refreshReleasePointer(expected,{getCurrentPointer:async()=>++checks===1?expected:{...expected,commit:'b'.repeat(40)},fetchImpl:async()=>response(JSON.stringify(expected))});
  assert.equal(result.status,'superseded');assert.equal(result.confirmed,false);assert.equal(checks,2);
});

test('unavailable pointer authority defers without pretending CDN content is current',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;
  const result=await refreshReleasePointer(expected,{getCurrentPointer:async()=>{throw TypeError('Git transport unavailable');},fetchImpl:async()=>assert.fail('no CDN requests without authority')});
  assert.equal(result.reason,'pointer-authority-unavailable');assert.equal(result.confirmed,false);
});

test('persisted provider cooldown skips purge but still checks the actual loader URL first',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer, calls=[];
  const options={now:()=>1000,purgeState:{schemaVersion:1,pointerUrl:POINTER_URL,updatedAt:0,nextPurgeAt:3600000},
    fetchImpl:async url=>{calls.push(url);assert.ok(!url.includes('purge.'));return response(JSON.stringify({...expected,commit:'b'.repeat(40)}));}};
  const result=await refreshReleasePointer(expected,options);
  assert.equal(result.status,'deferred');assert.equal(result.reason,'purge-cooldown');assert.equal(result.retryAfterMs,3599000);
  assert.equal(calls[0],POINTER_URL);assert.equal(calls.length,3);
  const fresh=await refreshReleasePointer(expected,{...options,fetchImpl:async()=>response(JSON.stringify(expected))});
  assert.equal(fresh.confirmed,true);
});

test('hour-long Retry-After is persisted intact instead of clamped to asset retry duration',async()=>{
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer,states=[];
  const result=await refreshReleasePointer(expected,{now:()=>1000,savePurgeState:async state=>states.push(state),
    fetchImpl:async url=>url.includes('purge.')?{ok:false,status:429,headers:{get:()=> '3600'}}:response(JSON.stringify({...expected,commit:'b'.repeat(40)}))});
  assert.equal(result.retryAfterMs,3600000);assert.equal(states.at(-1).nextPurgeAt,3601000);assert.equal(validPurgeState(states.at(-1),1000),true);
});

test('cooldown checkpoints are bounded, path-specific, and optional',async()=>{
  const base={schemaVersion:1,pointerUrl:POINTER_URL,updatedAt:1000,nextPurgeAt:2000};
  assert.equal(validPurgeState(base,1000),true);
  for(const damage of [{pointerUrl:'https://foreign.invalid/'},{updatedAt:2000},{nextPurgeAt:86401001},{nextPurgeAt:NaN},{schemaVersion:2}])assert.equal(validPurgeState({...base,...damage},1000),false);
  const expected=(await releasePlan({commit:sha,...fixture()})).pointer;let reads=0;
  const result=await refreshReleasePointer(expected,{savePurgeState:async()=>{throw Error('optional cache unavailable');},sleep:async()=>{},log:()=>{},
    fetchImpl:async url=>response(JSON.stringify(url.includes('purge.')?{status:'finished'}:++reads===1?{...expected,commit:'b'.repeat(40)}:expected))});
  assert.equal(result.confirmed,true);
});
test('forks and non-default branches cannot publish',async()=>{
  for(const options of [{repository:'fork/repo',branch:'main'},{repository:REPOSITORY,branch:'dev'}])await assert.rejects(publishRelease({...options,git:()=>assert.fail('must not run git')}),/canonical/);
});
test('bare-remote Git environment drops inherited routing even when publisher overrides copy it',()=>{
  const inherited={PATH:'test-path',GIT_INDEX_FILE:'caller.index',GIT_DIR:'caller.git',GIT_WORK_TREE:'caller-work',
    GIT_COMMON_DIR:'caller-common',GIT_OBJECT_DIRECTORY:'caller-objects',GIT_ALTERNATE_OBJECT_DIRECTORIES:'caller-alternates',
    GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.worktree',GIT_CONFIG_VALUE_0:'caller-work'};
  for(const overrides of [{},{...inherited,GIT_AUTHOR_NAME:'Release Test'}]){
    const env=isolatedGitEnvironment(inherited,overrides);
    assert.equal(env.PATH,'test-path');
    for(const key of Object.keys(inherited).filter(key=>key.startsWith('GIT_')))assert.equal(env[key],undefined,key);
  }
  assert.equal(isolatedGitEnvironment(inherited,{...inherited,GIT_INDEX_FILE:'publisher-temporary.index'}).GIT_INDEX_FILE,
    'publisher-temporary.index','intentional isolated publisher indexes must still work');
  assert.equal(inherited.GIT_INDEX_FILE,'caller.index','never mutate the caller environment');
});

test('real local bare remote: no source changes, first publish, no-op repeat, next commit and retries',async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'polytrack-cdn-release-'));
  const config=path.join(temp,'gitconfig');await writeFile(config,'');
  const env=isolatedGitEnvironment(process.env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:config,GIT_ALLOW_PROTOCOL:'file'});
  const run=(cwd,args,options={})=>execFileSync('git',['-c','safe.directory='+cwd,...args],{cwd,encoding:'utf8',stdio:['pipe','pipe','pipe'],...options,
    env:isolatedGitEnvironment(process.env,{...env,...options.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:config,GIT_ALLOW_PROTOCOL:'file'})});
  const remote=path.join(temp,'remote.git');run(temp,['init','--bare','--initial-branch=main',remote]);
  const root=path.join(temp,'work');run(temp,['clone',remote,root]);
  run(root,['config','user.name','Release Test']);run(root,['config','user.email','test@example.invalid']);
  const f=fixture();f.files.set('public-snapshots0/obsolete.bin',Buffer.from('old snapshot'));for(const [file,bytes]of f.files){await mkdir(path.dirname(path.join(root,file)),{recursive:true});await writeFile(path.join(root,file),bytes);}
  run(root,['add','.']);run(root,['commit','-m','base']);run(root,['push','origin','main']);
  const git=(args,options)=>run(root,args,options), checks=[],purges=[];
  const options={root,branch:'main',repository:REPOSITORY,git,check:async plan=>checks.push(plan),refresh:async pointer=>purges.push(pointer)};
  const first=await publishRelease(options),pointerHead=git(['ls-remote','--heads','origin','cdn-release']).split(/\s/)[0];
  assert.equal(git(['status','--porcelain']),'');
  assert.ok(first.pointer.sourceCommit);
  assert.notEqual(first.pointer.commit,first.pointer.sourceCommit);
  assert.ok(first.assetPackage.archiveBytes<49000000);
  assert.ok(first.assetPackage.snapshot.archiveBytes<49000000);
  assert.equal(first.assetPackage.payloads.length,4);
  for(const payload of first.assetPackage.payloads)assert.ok(payload.archiveBytes<49000000);
  assert.ok(first.pointer.snapshotCommit);
  assert.notEqual(first.pointer.snapshotCommit,first.pointer.commit);
  const publishedHtml=git(['show',first.pointer.commit+':index.html']);
  assert.equal(hash(publishedHtml),first.pointer.indexSha256);
  assert.ok(publishedHtml.includes('@'+first.pointer.snapshotCommit+'/public-snapshots1/'));
  assert.equal(first.pointer.metadataSnapshotCommit,first.pointer.snapshotCommit);
  assert.ok(publishedHtml.includes('polytrack-snapshot-payload-shards'));
  const sourcePaths=git(['ls-tree','-r','--name-only',first.pointer.sourceCommit,'--','public-snapshots1']).trim().split('\n');
  const union=[];
  for(const commit of [first.pointer.snapshotCommit,...first.assetPackage.payloads.map(p=>p.commit)]){
    const paths=git(['ls-tree','-r','--name-only',commit,'--','public-snapshots1']).trim().split('\n').filter(Boolean);
    for(const file of paths){assert.ok(!union.includes(file),'disjoint snapshot paths');union.push(file);
      assert.equal(git(['rev-parse',commit+':'+file]).trim(),git(['rev-parse',first.pointer.sourceCommit+':'+file]).trim(),'original Git blob retained');}
  }
  assert.deepEqual(union.sort(),sourcePaths.sort());
  assert.ok(!git(['ls-tree','-r','--name-only',first.pointer.commit]).includes('public-snapshots1/'));
  assert.ok(git(['ls-tree','-r','--name-only',first.pointer.snapshotCommit]).includes('public-snapshots1/index.json'));
  assert.ok(!git(['ls-tree','-r','--name-only',first.pointer.snapshotCommit]).includes('main.bundle.js'));
  assert.ok(git(['ls-tree','-r','--name-only',first.pointer.sourceCommit]).includes('public-snapshots0/obsolete.bin'));
  assert.ok(!git(['ls-tree','-r','--name-only',first.pointer.commit]).includes('public-snapshots0/obsolete.bin'));
  assert.ok(git(['ls-tree','-r','--name-only',first.pointer.commit]).includes('main.bundle.js'));
  const tree=git(['ls-tree','--name-only',pointerHead]).trim();assert.equal(tree,'release.json');
  await publishRelease(options);
  assert.equal(git(['ls-remote','--heads','origin','cdn-release']).split(/\s/)[0],pointerHead,'repeat repairs purge without creating a commit');
  await writeFile(path.join(root,'unrelated.txt'),'another change');
  const extraPayload=Buffer.from('retained payload not selected as a boot probe'),extraPath='public-snapshots1/'+hash(extraPayload)+'.bin';
  await writeFile(path.join(root,extraPath),extraPayload);
  git(['add','unrelated.txt',extraPath]);git(['commit','-m','next']);git(['push','origin','main']);
  await assert.rejects(publishRelease({...options,git:(args,options)=>{
    if(args[0]==='push'&&args.some(arg=>arg.includes(':refs/heads/cdn-snapshot-payload-')))throw Error('payload push failed');
    return git(args,options);
  },check:async()=>assert.fail('readiness cannot begin before every package is bound')}),/payload push failed/);
  assert.equal(git(['ls-remote','--heads','origin','cdn-release']).split(/\s/)[0],pointerHead,'partial package push cannot move public pointer');
  await assert.rejects(publishRelease({...options,check:plan=>checkReleaseFiles(plan,{sleep:async()=>{},log:()=>{},fetchImpl:async url=>{
    if(url.startsWith(plan.pointer.payloadShards.payloadBases[3]))return {ok:false,status:403,text:async()=> 'Package size exceeded'};
    const suffix=url.split('/gh/'+REPOSITORY+'@')[1],slash=suffix.indexOf('/');
    return response(git(['show',suffix.slice(0,slash)+':'+suffix.slice(slash+1)],{encoding:null}));
  }})}),/Release not advertised/);
  assert.equal(git(['ls-remote','--heads','origin','cdn-release']).split(/\s/)[0],pointerHead,'one unavailable shard blocks pointer advertisement');
  const next=await publishRelease(options);
  assert.notEqual(first.pointer.indexSha256,next.pointer.indexSha256,'a changed payload package changes the bound CDN entry digest');
  assert.equal(first.pointer.metadataSnapshotCommit,next.pointer.metadataSnapshotCommit,'payload growth does not rewrite original metadata');
  assert.notEqual(first.pointer.commit,next.pointer.commit);
  assert.equal(purges.length,3);
  await mkdir(path.join(root,'docs'),{recursive:true});await writeFile(path.join(root,'docs/notes.md'),'documentation only');git(['add','docs/notes.md']);git(['commit','-m','docs']);git(['push','origin','main']);
  const documentation=await publishRelease(options);
  assert.equal(documentation.pointer.commit,next.pointer.commit,'unchanged asset tree reuses immutable CDN commit');
  assert.notEqual(documentation.pointer.sourceCommit,next.pointer.sourceCommit);
  assert.equal(purges.length,4);
  await assert.rejects(publishRelease({...options,check:async()=>{throw Error('CDN down');}}),/CDN down/);
  assert.equal(purges.length,4);
  const checked=checks.length;
  const repaired=await publishRelease({...options,refreshOnly:true,check:async()=>assert.fail('do not rewarm an already-published immutable package')});
  assert.equal(repaired.assetChecks,'previously-published-immutable-package');assert.equal(checks.length,checked);assert.equal(purges.length,5);
  await writeFile(path.join(root,'index.html'),(await f.read('index.html')).toString()+'\n');git(['add','index.html']);git(['commit','-m','updated entry']);git(['push','origin','main']);
  const updated=await publishRelease({...options,refreshOnly:true});
  assert.equal(updated.assetChecks,'validated');assert.equal(checks.length,checked+1,'new source still needs the full asset gate');
  const beforeRace=git(['ls-remote','--heads','origin','cdn-release']).split(/\s/)[0];
  await assert.rejects(publishRelease({...options,check:async()=>{
    await writeFile(path.join(root,'during-validation.txt'),'new main while older assets warm');
    git(['add','during-validation.txt']);git(['commit','-m','advance during readiness']);git(['push','origin','main']);
  }}),error=>error.code==='CDN_SOURCE_SUPERSEDED');
  assert.equal(git(['ls-remote','--heads','origin','cdn-release']).split(/\s/)[0],beforeRace,'late main race does not publish an obsolete pointer');
  const preload=path.join(temp,'mock-cdn.mjs'),output=path.join(temp,'cli-output'),summary=path.join(temp,'cli-summary'),state=path.join(temp,'purge-state.json');
  await writeFile(preload,`import {execFileSync} from 'node:child_process';
const root=${JSON.stringify(root)},config=${JSON.stringify(config)},base=${JSON.stringify('https://cdn.jsdelivr.net/gh/'+REPOSITORY+'@')};
const git=args=>execFileSync('git',['-c','safe.directory='+root,...args],{cwd:root,env:{...process.env,GIT_CONFIG_GLOBAL:config}});
globalThis.fetch=async url=>{
 if(url===${JSON.stringify(POINTER_URL)} || ${JSON.stringify(POINTER_MIRRORS)}.includes(url)){
  const ref=git(['ls-remote','--heads','origin','cdn-release']).toString().split(/\\s/)[0];
  const pointer=JSON.parse(git(['show',ref+':release.json']));
  return Response.json({...pointer,commit:'f'.repeat(40)});
 }
 if(url===${JSON.stringify(POINTER_URL.replace('://cdn.','://purge.'))})return new Response('',{status:429,headers:{'Retry-After':'3600'}});
 if(url.startsWith(base)){const suffix=url.slice(base.length),index=suffix.indexOf('/');return new Response(git(['show',suffix.slice(0,index)+':'+suffix.slice(index+1)]));}
 throw Error('Unexpected network URL blocked in offline CLI test');
};\n`);
  execFileSync(process.execPath,['--import',pathToFileURL(preload).href,fileURLToPath(new URL('./publish-cdn-release.mjs',import.meta.url)),'--refresh-only'],{
    cwd:root,encoding:'utf8',timeout:120000,env:{...env,DEFAULT_BRANCH:'main',GITHUB_REPOSITORY:REPOSITORY,
      GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary,CDN_PURGE_STATE_FILE:state},stdio:['pipe','pipe','pipe']});
  assert.equal(await readFile(output,'utf8'),'cdn_status=deferred\n');
  assert.match(await readFile(summary,'utf8'),/freshness is NOT confirmed/);
  const checkpoint=JSON.parse(await readFile(state,'utf8'));
  assert.equal(checkpoint.nextPurgeAt-checkpoint.updatedAt,3600000,'CLI checkpoint retains provider hour cooldown');
  // Reproduce the reported failure: purge succeeds, canonical URL stays stale, mirrors cannot confirm it.
  const pendingPreload=path.join(temp,'mock-cdn-pending.mjs'),pendingOutput=path.join(temp,'pending-output'),pendingSummary=path.join(temp,'pending-summary'),pendingState=path.join(temp,'pending-state.json');
  const pendingMock=(await readFile(preload,'utf8')).replace("return new Response('',{status:429,headers:{'Retry-After':'3600'}})","return Response.json({status:'finished'})");
  assert.notEqual(pendingMock,await readFile(preload,'utf8'));
  await writeFile(pendingPreload,"let clock=1000;Date.now=()=>clock;globalThis.setTimeout=(done,ms)=>{clock+=ms;queueMicrotask(done);return 0;};\n"+pendingMock);
  execFileSync(process.execPath,['--import',pathToFileURL(pendingPreload).href,fileURLToPath(new URL('./publish-cdn-release.mjs',import.meta.url)),'--refresh-only'],{
    cwd:root,encoding:'utf8',timeout:120000,env:{...env,DEFAULT_BRANCH:'main',GITHUB_REPOSITORY:REPOSITORY,
      GITHUB_OUTPUT:pendingOutput,GITHUB_STEP_SUMMARY:pendingSummary,CDN_PURGE_STATE_FILE:pendingState},stdio:['pipe','pipe','pipe']});
  assert.equal(await readFile(pendingOutput,'utf8'),'cdn_status=deferred\n');
  assert.match(await readFile(pendingSummary,'utf8'),/freshness is NOT confirmed/);
  assert.match(await readFile(pendingSummary,'utf8'),/Reason: propagation-pending/);
  const pendingCheckpoint=JSON.parse(await readFile(pendingState,'utf8'));
  assert.equal(pendingCheckpoint.nextPurgeAt-pendingCheckpoint.updatedAt,3600000);

});
test('all file-writing workflows explicitly publish after their push, including token pushes',async()=>{
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  const directory=path.join(root,'.github/workflows');
  for(const file of await readdir(directory)){
    if(!file.endsWith('.yml'))continue;
    const text=await readFile(path.join(directory,file),'utf8');
    if(text.includes('node tools/push-public-capture.mjs')){
      assert.match(text,/publish_cdn_release:[\s\S]*needs: sync[\s\S]*uses: \.\/\.github\/workflows\/publish-cdn-release\.yml/,file);
      assert.ok(text.indexOf('publish_cdn_release:')>text.indexOf('node tools/push-public-capture.mjs'),file);
    }
  }
  const publisher=await readFile(path.join(directory,'publish-cdn-release.yml'),'utf8');
  assert.match(publisher,/branches: \[main\]/);assert.match(publisher,/workflow_call:/);
  assert.ok(!publisher.includes('pull_request_target'));assert.ok(!publisher.includes('workflow_run:'));
  assert.match(publisher,/fetch-depth: 0/);
});

test('lazy browser tools and their shared dependencies remain in the readiness graph', async()=>{
  const f=fixture();
  f.files.set('polytrack_062_patch.js',Buffer.from("import('./tools/lazy-client.mjs?v=1');"));
  f.files.set('tools/lazy-client.mjs',Buffer.from("import {ids} from '../workers/ranked/src/browser-ids.js';"));
  f.files.set('workers/ranked/src/browser-ids.js',Buffer.from('export const ids=[];'));
  const plan=await releasePlan({commit:sha,...f}),needed=new Set(plan.files.map(file=>file.path));
  for(const file of ['tools/lazy-client.mjs','workers/ranked/src/browser-ids.js']){
    assert.ok(needed.has(file),file);
    assert.equal(includeReleaseAsset(file,'public-snapshots1',needed),true);
  }
  for(const file of ['tools/update-public-snapshot.mjs','tools/publish-cdn-release.mjs','workers/ranked/src/index.js','workers/ranked/wrangler.jsonc','electron/main.js','images/icons/cover1920x1080.png'])
    assert.equal(includeReleaseAsset(file,'public-snapshots1',needed),false,file);
  assert.equal(includeReleaseAsset('public-snapshots1/preserved-replay.bin','public-snapshots1',needed),true);
  assert.equal(includeReleaseAsset('events/kodub/assets/archived.track','public-snapshots1',needed),true);
  needed.add('images/icons/cover1920x1080.png');
  assert.equal(includeReleaseAsset('images/icons/cover1920x1080.png','public-snapshots1',needed),true,'explicitly needed image cannot be trimmed');
});

test('cache-bound new URL module imports are packaged and checked recursively',async()=>{
  const f=fixture();
  f.files.set('polytrack_062_patch.js',Buffer.from("import('./tools/lazy-client.mjs?v=1');"));
  f.files.set('tools/lazy-client.mjs',Buffer.from("import(new URL('./history.mjs'+new URL(import.meta.url).search,import.meta.url));new URL('../other-base.mjs',externalBase);new URL('https://example.invalid/remote.mjs',import.meta.url);"));
  f.files.set('tools/history.mjs',Buffer.from('import(new URL(`contact.mjs${new URL(import.meta.url).search}`,import.meta.url));'));
  f.files.set('tools/contact.mjs',Buffer.from('export const ready=true;'));
  const plan=await releasePlan({commit:sha,...f}),needed=new Set(plan.files.map(file=>file.path));
  for(const file of ['tools/history.mjs','tools/contact.mjs']){
    assert.ok(needed.has(file),file+' is a readiness dependency');
    assert.equal(includeReleaseAsset(file,'public-snapshots1',needed),true);
  }
});

test('the current shipped snapshot fits per-package CDN budgets without dropping any snapshot files',{timeout:240000},async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const temporary=await mkdtemp(path.join(os.tmpdir(),'polytrack-cdn-capacity-')),objects=path.join(temporary,'objects');
  await mkdir(objects);
  const sourceObjects=execFileSync('git',['-C',root,'rev-parse','--path-format=absolute','--git-path','objects'],{encoding:'utf8'}).trim();
  // Tree/blob assembly must not write to the shared checkout's object database.
  const local=(args,options={})=>execFileSync('git',['-c','safe.directory='+root,...args],{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024,...options,
    env:{...isolatedGitEnvironment(process.env,options.env),GIT_OBJECT_DIRECTORY:objects,GIT_ALTERNATE_OBJECT_DIRECTORIES:sourceObjects}});
  const commit=process.env.POLYTRACK_CDN_TEST_COMMIT||local(['rev-parse','HEAD']).trim(),plan=await releasePlan({root,commit,read:async file=>Buffer.from(local(['show',commit+':'+file],{encoding:null}))});
  let selected=[];
  let fakeCommit=0;
  const git=(args,options={})=>{
    if(args[0]==='ls-remote'||args[0]==='push')return '';
    if(args[0]==='commit-tree')return (++fakeCommit).toString(16).padStart(40,'0');
    if(args[0]==='fetch')assert.fail('capacity regression must not access a remote');
    if(args[0]==='update-index')selected=options.input.split('\0').filter(Boolean).map(line=>line.split('\t')[1]);
    return local(args,options);
  };
  const snapshot=await publishAssetTree(plan,git,{partition:'metadata'}),union=new Set(selected),payloads=[];
  const snapshotFiles=local(['ls-tree','-r','--name-only',commit,'--',plan.pointer.snapshotDirectory]).trim().split('\n');
  assert.ok(selected.includes('snapshot-current.json'),'snapshot recovery pointer stays with its data');
  assert.ok(!selected.includes('main.bundle.js'));
  assert.ok(!selected.some(file=>/\/[a-f0-9]{64}\.bin$/.test(file)));
  for(let shardIndex=0;shardIndex<4;shardIndex++){
    const payload=await publishAssetTree(plan,git,{partition:'payload',shardIndex});payloads.push(payload);
    assert.ok(payload.archiveBytes<49000000);
    for(const file of selected){
      const name=file.slice(plan.pointer.snapshotDirectory.length+1);
      const digit=plan.pointer.snapshotDirectory==='public-snapshots102'?3:0;
      assert.equal(parseInt(name[digit],16)%4,shardIndex);
      assert.ok(!union.has(file),'payload partitions must be disjoint');union.add(file);}
  }
  assert.deepEqual([...union].filter(file=>file.startsWith(plan.pointer.snapshotDirectory+'/')).sort(),snapshotFiles.sort(),'all original snapshot files retained exactly once');
  const entryHtml=bindSnapshotPackage(plan,snapshot.commit,payloads.map(payload=>payload.commit));
  const runtime=await publishAssetTree(plan,git,{partition:'runtime',entryHtml});
  assert.ok(snapshot.archiveBytes<49000000);assert.ok(runtime.archiveBytes<49000000);
  assert.ok(!selected.some(file=>file.startsWith(plan.pointer.snapshotDirectory+'/')));
  assert.ok(!selected.includes('workers/ranked/src/index.js'));
  assert.ok(selected.includes('workers/ranked/src/extra-track-ids.js'),'shared browser scoring input stays available');
  t.diagnostic('Immutable tars: runtime '+runtime.archiveBytes+', metadata '+snapshot.archiveBytes+', payloads '+payloads.map(p=>p.archiveBytes).join(', ')+' bytes; '+plan.files.length+' readiness probes; no remote requests.');
});

test('split snapshot binding changes only the CDN entry and keeps source HTML reusable',async()=>{
  const plan=await releasePlan({commit:sha,...fixture()}),original=plan.entryHtml,snapshot='d'.repeat(40);
  const html=bindSnapshotPackage(plan,snapshot);
  assert.equal(plan.entryHtml,original);
  assert.equal(plan.pointer.indexSha256,hash(html));
  assert.equal(plan.files.find(file=>file.path==='index.html').sha256,hash(html));
  assert.ok(html.includes('https://cdn.jsdelivr.net/gh/'+REPOSITORY+'@'+snapshot+'/public-snapshots1/'));
  for(const file of plan.files)assert.equal(file.commit,file.path.startsWith('public-snapshots1/')?snapshot:undefined);
  assert.equal(bindSnapshotPackage(plan,snapshot),html,'repeat binding never rewrites the already absolute output twice');
  assert.equal(validReleasePointer({...plan.pointer,snapshotCommit:'invalid'}),false);
  assert.equal(sameReleasePointer({...plan.pointer,snapshotCommit:'e'.repeat(40)},plan.pointer),false);
  assert.throws(()=>bindSnapshotPackage(plan,'main'),/Invalid snapshot package/);
});

test('readiness validates each snapshot probe at its own immutable commit',async()=>{
  const plan=await releasePlan({commit:sha,...fixture()}),snapshot='d'.repeat(40),html=bindSnapshotPackage(plan,snapshot);
  plan.pointer.commit='c'.repeat(40);
  const f=fixture(),urls=[];
  await checkReleaseFiles(plan,{fetchImpl:async url=>{
    urls.push(url);
    const file=plan.files.find(file=>url.endsWith('/'+file.path));assert.ok(file);
    assert.ok(url.includes('@'+(file.commit||plan.pointer.commit)+'/'));
    return response(file.path==='index.html'?html:await f.read(file.path));
  }});
  assert.equal(urls.length,plan.files.length);
  assert.ok(urls.some(url=>url.includes('@'+snapshot+'/public-snapshots1/')));
});

test('payload mapping binds the entry digest, metadata commit and exact owning readiness packages',async()=>{
  for(const count of [2,4]){
    const f=fixture(),plan=await releasePlan({commit:sha,...f}),metadata='b'.repeat(40),payloads=['c','d','e','f'].slice(0,count).map(c=>c.repeat(40));
    const original=plan.entryHtml,html=bindSnapshotPackage(plan,metadata,payloads);
    plan.pointer.commit='9'.repeat(40);
    assert.equal(plan.entryHtml,original);assert.equal(hash(html),plan.pointer.indexSha256);
    const encoded=html.match(/name="polytrack-snapshot-payload-shards" content="([^"]+)"/)[1];
    assert.deepEqual(parseSnapshotPayloadShards(encoded.replaceAll('&quot;','"')),plan.pointer.payloadShards);
    assert.equal(plan.pointer.metadataSnapshotCommit,metadata);assert.equal(validReleasePointer(plan.pointer),true);
    const owners=new Set();
    await checkReleaseFiles(plan,{fetchImpl:async url=>{
      const suffix=url.split('/gh/'+REPOSITORY+'@')[1],slash=suffix.indexOf('/'),commit=suffix.slice(0,slash),file=suffix.slice(slash+1);
      owners.add(commit);
      const part=file.startsWith('public-snapshots1/')?snapshotPayloadShard(file.slice('public-snapshots1/'.length),count):null;
      assert.equal(commit,part!==null?payloads[part]:file.startsWith('public-snapshots1/')?metadata:plan.pointer.commit);
      return response(file==='index.html'?html:await f.read(file));
    }});
    assert.deepEqual([...owners].sort(),[plan.pointer.commit,metadata,...payloads].sort());
    const pointer=structuredClone(plan.pointer);
    const replacement=[...payloads];replacement[0]='8'.repeat(40);
    assert.notEqual(hash(bindSnapshotPackage(plan,metadata,replacement)),hash(html));
    assert.equal(sameReleasePointer(plan.pointer,pointer),false);
    assert.equal(validReleasePointer({...pointer,metadataSnapshotCommit:'8'.repeat(40)}),false);
    assert.equal(validReleasePointer({...pointer,payloadShards:{...pointer.payloadShards,metadataBase:pointer.payloadShards.metadataBase.replace('public-snapshots1/','public-snapshots2/')}}),false);
  }
});

test('readiness rejects missing or misowned shard probes before making requests',async()=>{
  const plan=await releasePlan({commit:sha,...fixture()});
  bindSnapshotPackage(plan,'b'.repeat(40),['c','d','e','f'].map(c=>c.repeat(40)));
  const original=plan.files;
  plan.files=original.filter(file=>file.path!=='index.html');
  await assert.rejects(checkReleaseFiles(plan,{fetchImpl:()=>assert.fail('no network')}),/Unbound CDN entry digest/);
  plan.files=original.filter(file=>file.commit!=='f'.repeat(40));
  await assert.rejects(checkReleaseFiles(plan,{fetchImpl:()=>assert.fail('no network')}),/Missing CDN package readiness probe/);
  plan.files=original.map(file=>file.commit==='f'.repeat(40)?{...file,commit:'e'.repeat(40)}:file);
  await assert.rejects(checkReleaseFiles(plan,{fetchImpl:()=>assert.fail('no network')}),/owning package/);
  plan.files=original;
  plan.pointer.payloadShards={...plan.pointer.payloadShards,payloadBases:['https://evil.test/',...plan.pointer.payloadShards.payloadBases.slice(1)]};
  await assert.rejects(checkReleaseFiles(plan,{fetchImpl:()=>assert.fail('no network')}),/Invalid CDN package binding/);
});

test('each new partition independently enforces archive and individual file limits before push',async()=>{
  for(const partition of ['metadata','payload'])for(const oversizedFile of [false,true]){
    const file=partition==='metadata'?'public-snapshots1/index.json':'public-snapshots1/'+'0'.repeat(64)+'.bin';
    await assert.rejects(publishAssetTree({pointer:{commit:sha,snapshotDirectory:'public-snapshots1'},files:[]},args=>{
      if(args[0]==='ls-tree')return '100644 blob '+'b'.repeat(40)+' '+(oversizedFile?20000000:1)+'\t'+file+'\0';
      if(args[0]==='write-tree')return 'c'.repeat(40);
      if(args[0]==='archive')return Buffer.alloc(49000000);
      if(['read-tree','update-index'].includes(args[0]))return '';
      assert.fail('size rejection must precede remote or push: '+args[0]);
    },{partition,shardIndex:0}),oversizedFile?/under 20,000,000/:/49 MB/);
  }
});

test('browser dependency graph includes the payload mapper without modifying patch JavaScript',async()=>{
  const f=fixture();
  f.files.set('tools/public-snapshot-client.mjs',Buffer.from("import {snapshotPayloadBase} from './snapshot-payload-shards.mjs';"));
  f.files.set('tools/snapshot-payload-shards.mjs',await readFile(new URL('./snapshot-payload-shards.mjs',import.meta.url)));
  const plan=await releasePlan({commit:sha,...f});
  assert.ok(plan.files.some(file=>file.path==='tools/snapshot-payload-shards.mjs'));
});

test('a real snapshot tar over 49 MB fits four disjoint payload archives without dropping bytes',{timeout:180000},async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'polytrack-cdn-growth-'));
  const config=path.join(root,'gitconfig');await writeFile(config,'');
  const env=isolatedGitEnvironment(process.env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:config,GIT_ALLOW_PROTOCOL:'file'});
  const local=(args,options={})=>execFileSync('git',['-c','safe.directory='+root,...args],{cwd:root,encoding:'utf8',maxBuffer:64000000,timeout:30000,...options,
    env:isolatedGitEnvironment(process.env,{...env,...options.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:config,GIT_ALLOW_PROTOCOL:'file'})});
  local(['init','--bare',root]);
  const rows=[];
  for(let shard=0;shard<4;shard++){
    const bytes=Buffer.alloc(13000000,shard);let name;
    for(let nonce=0;;nonce++){
      bytes.writeUInt32LE(nonce);name=hash(bytes)+'.bin';if(snapshotPayloadShard(name,4)===shard)break;
    }
    const blob=local(['hash-object','-w','--stdin'],{input:bytes}).trim();
    rows.push('100644 blob '+blob+'\tpublic-snapshots1/'+name+'\0');
  }
  const metadata=local(['hash-object','-w','--stdin'],{input:'{}'}).trim();
  rows.push('100644 blob '+metadata+'\tpublic-snapshots1/index.json\0');
  const buildEnv={...env,GIT_INDEX_FILE:path.join(root,'source.index')};
  local(['read-tree','--empty'],{env:buildEnv});local(['update-index','-z','--index-info'],{env:buildEnv,input:rows.join('')});
  const source=local(['write-tree'],{env:buildEnv}).trim();
  let selected=[];
  const git=(args,options={})=>{
    if(['ls-remote','push'].includes(args[0]))return '';
    if(args[0]==='fetch')assert.fail('growth test cannot contact remotes');
    if(args[0]==='commit-tree')return 'f'.repeat(40);
    if(args[0]==='update-index')selected=options.input.split('\0').filter(Boolean);
    return local(args,options);
  };
  const plan={pointer:{commit:source,snapshotDirectory:'public-snapshots1'},files:[]};
  await assert.rejects(publishAssetTree(plan,git,{partition:'snapshot'}),/49 MB/);
  const union=[],sizes=[];
  for(const options of [{partition:'metadata'},...[0,1,2,3].map(shardIndex=>({partition:'payload',shardIndex}))]){
    const published=await publishAssetTree(plan,git,options);assert.ok(published.archiveBytes<49000000);
    sizes.push(published.archiveBytes);union.push(...selected.map(row=>row+'\0'));
  }
  assert.deepEqual(union.sort(),rows.sort(),'same paths, modes and original Git blobs retained exactly once');
  assert.ok(sizes.reduce((sum,n)=>sum+n,0)>49000000,'this is not an aggregate-budget shortcut');
  t.diagnostic('Growth fixture package bytes: '+sizes.join(', '));
});

test('new URL JSON assets retain their complete extension and never become script modules',async()=>{
 const f=fixture();
 f.files.set('events/client.mjs',Buffer.from(`new URL('./standings-preview.json',import.meta.url);new URL('./data.json?v=2',import.meta.url);new URL('./versioned.json'+new URL(import.meta.url).search,import.meta.url);new URL('./skip.jsontxt',import.meta.url);`));
 f.files.set('events/data.json',Buffer.from(JSON.stringify({text:"new URL('./not-a-module.mjs',import.meta.url)"})));
 f.files.set('events/versioned.json',Buffer.from('{}'));
 const plan=await releasePlan({commit:sha,...f}),names=new Set(plan.files.map(file=>file.path));
 for(const name of ['events/standings-preview.json','events/data.json','events/versioned.json'])assert.ok(names.has(name),name);
 for(const name of ['events/standings-preview.js','events/data.js','events/versioned.js','events/not-a-module.mjs','events/skip.js','events/skip.json'])assert.equal(names.has(name),false,name);
});

test('historical CDN source packages the tracked JSON standings preview, not a phantom JS path',async()=>{
 const root=fileURLToPath(new URL('../',import.meta.url));
 const commit='5ebaf33eb160939e60f3b6b08feb061916039836';
 const git=(args,encoding='utf8')=>execFileSync('git',['-c','safe.directory='+root,...args],{cwd:root,encoding,maxBuffer:20000000});
 const paths=git(['ls-tree','-r','--name-only',commit,'--','events/standings-preview.json','events/standings-preview.js'])
  .trim().split(/\r?\n/).filter(Boolean);
 assert.deepEqual(paths,['events/standings-preview.json']);
 const historicalClient=git(['show',commit+':events/client.mjs']);
 assert.match(historicalClient,/new URL\(['"`]\.\/standings-preview\.json['"`],\s*import\.meta\.url\)/);
 const f=fixture();
 f.files.set('events/client.mjs',Buffer.from("new URL('./standings-preview.json',import.meta.url);"));
 const plan=await releasePlan({commit:sha,...f});
 const assets=new Set(plan.files.map(file=>file.path));
 assert.ok(assets.has('events/standings-preview.json'));
 assert.equal(assets.has('events/standings-preview.js'),false);
});

test('CDN compresses oversized full index bindings without changing offline source bytes',async()=>{
  const f=fixture(), key='public-snapshots1/index.json', source=f.files.get(key);
  const large=Buffer.alloc(20500000,32);source.copy(large);f.files.set(key,large);
  const plan=await releasePlan({commit:sha,...f});
  const compact=JSON.parse(plan.compactIndex);
  assert.equal(compact.partial,false);assert.equal(compact.compactIndexVersion,1);
  assert.deepEqual(compact.files,Object.fromEntries(Object.entries(JSON.parse(source).files)
    .map(([name,{sha256,decodedBytes}])=>[name,[sha256,decodedBytes]])));
  assert.equal(plan.files.find(file=>file.path===key).sha256,hash(plan.compactIndex));
  assert.equal(f.files.get(key),large);
});
test('live deployment rejects rank history from a different snapshot',async()=>{
  const f=fixture();await releasePlan({commit:sha,...f,requireRankHistoryBinding:true});
  f.files.set('tools/overall-rank-history.json',Buffer.from(JSON.stringify({schemaVersion:1,directory:'public-snapshots2',rows:{}})));
  await assert.rejects(releasePlan({commit:sha,...f,requireRankHistoryBinding:true}),/rank history paired with public-snapshots1/);
});
