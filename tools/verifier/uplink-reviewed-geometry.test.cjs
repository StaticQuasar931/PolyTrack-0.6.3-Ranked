'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {sha256,LIMITS}=require('./replay.cjs'),{geometryDecision}=require('./geometry.cjs'),decoder=require('./kodub-track.cjs');
const root=path.resolve(__dirname,'../..'),engine=require('./engine-manifest.json'),policy=require('./track-geometry.json');
const trackId='99fe53184c661a29a6b9125af16897c54c6ce228df05b22b8f3cd504ff9e8b37',
 codeHash='9a4fbc02e4cf8416fc7fd6fc6691072b8b349be5f7f02aab5a7b2990ada6019a';
const code=fs.readFileSync(path.join(root,'events/kodub/assets',codeHash+'.track'),'utf8');
const row=policy.tracks.find(value=>value.id===trackId);

test('Uplink exception is exact, engine-pinned and leaves general bounds unchanged',()=>{
 assert.equal(sha256(code),codeHash);assert.equal(policy.engineDigest,engine.engineDigest);
 assert.deepEqual(row,{id:trackId,name:'trusted/'+trackId+'.track',hash:codeHash,parts:50193,spanX:604,spanZ:604,displayName:'Uplink\u26d0Error'});
 assert.equal(LIMITS.trackParts,20000);assert.equal(LIMITS.trackSpan,2048);
 assert.equal(decoder._internals.preflightTrackCode(code,row).parts,50193);
 const accepted=decoder.partitionTrustedTracks([{trackId,codeHash,code}],new Set([trackId]));
 assert.equal(accepted.accepted.length,1);assert.equal(accepted.rejected.size,0);
 const input={...row,trusted:true,geometry:{parts:50193,spanX:604,spanZ:604}};
 assert.equal(geometryDecision(input,engine.engineDigest).geometryPolicy,'reviewed-pinned');
 for(const change of [{hash:'f'.repeat(64)},{id:'f'.repeat(64)},
  {geometry:{parts:50194,spanX:604,spanZ:604}},{geometry:{parts:50193,spanX:605,spanZ:604}}])
  assert.equal(geometryDecision({...input,...change},engine.engineDigest).reason,'track_geometry_limit');
 assert.equal(geometryDecision(input,'f'.repeat(64)).reason,'track_geometry_limit');
 assert.equal(decoder.partitionTrustedTracks([{trackId:'f'.repeat(64),codeHash,code}],new Set(['f'.repeat(64)])).accepted.length,0);
});

function nativeGeometry(code){
 const source=fs.readFileSync(path.join(root,'main.bundle.js'),'utf8').replace(/\r\n?/g,'\n');
 assert.equal(sha256(source),engine.files['main.bundle.js']);
 const marker=',n={};function i(e){var r=n[e]',position=source.indexOf(marker);
 assert.ok(position>0);assert.equal(source.indexOf(marker,position+1),-1);
 const c=vm.createContext({window:{},TextDecoder,TextEncoder,Uint8Array,ArrayBuffer,DataView,Buffer,URL,
  atob:s=>Buffer.from(s,'base64').toString('binary'),btoa:s=>Buffer.from(s,'binary').toString('base64')});
 new vm.Script(source.slice(0,position)+';globalThis.factories=t;})();').runInContext(c,{timeout:2000});
 const cache=new Map();function req(id){if(cache.has(id))return cache.get(id).exports;const m={exports:{}};cache.set(id,m);c.factories[id](m,m.exports,req);return m.exports;}
 req.d=(target,defs)=>{for(const [key,get]of Object.entries(defs))if(!Object.hasOwn(target,key))Object.defineProperty(target,key,{enumerable:true,get});};
 req.r=x=>Object.defineProperty(x,'__esModule',{value:true});req.n=x=>{const get=x?.__esModule?()=>x.default:()=>x;req.d(get,{a:get});return get;};
 req.o=(o,k)=>Object.hasOwn(o,k);req.p='';req.g=c;c.Track=req(9117).A;c.reviewCode=code;
 new vm.Script('const data=Track.fromExportString(reviewCode).trackData,b=data.getBounds();globalThis.geometry={id:data.getId(),parts:data.numberOfParts,spanX:b.max.x-b.min.x,spanZ:b.max.y-b.min.y,hasStart:!!data.getStartTransform()};').runInContext(c,{timeout:5000});
 return JSON.parse(JSON.stringify(c.geometry));
}

test('pinned native decoder independently confirms Uplink identity, bounds and start',()=>{
 assert.deepEqual(nativeGeometry(code),{id:trackId,parts:50193,spanX:604,spanZ:604,hasStart:true});
});

const reviewedWeeklies=[
 {id:'d6aa485d1109661f54a82d56aa7d3ca1736bd90f22ef467ea9822b0cb58faa97',
  hash:'550b07c9f908cdffc534fda596be45b15db1803ddbd05014c001e27ffdbbd578',
  parts:29784,spanX:520,spanZ:640,displayName:'Candy Cane Lane'},
 {id:'01c22a52c55af8b7efc1a72583d8fe6220dc7800d32518be04f11f8ea565a3ca',
  hash:'f84a3a7a5ba31a2b98befbab73ea13c86069fcee9dba17c183a2faac3da2756b',
  parts:41272,spanX:696,spanZ:1004,displayName:'Phantom Imperium'},
 {id:'b001c197c264cec633dc4a88705ab0f6c1eaaba718da43e7adfe12177c7d35b5',
  hash:'f167ae2f45818095d3950feac1632ecb9990e20226aa06d35db9fb65d9ec4582',
  parts:32830,spanX:234,spanZ:508,displayName:'Pickle Virus'}
];
for(const expected of reviewedWeeklies)test(expected.displayName+' requires exact bytes, ID, native shape and engine',()=>{
 const {id,hash,parts,spanX,spanZ}=expected;
 const pin=policy.tracks.find(t=>t.id===id);
 assert.deepEqual(pin,{...expected,name:'trusted/'+id+'.track'});
 const text=fs.readFileSync(path.join(root,'events/kodub/assets',hash+'.track'),'utf8');
 assert.equal(sha256(text),hash);
 assert.deepEqual(nativeGeometry(text),{id,parts,spanX,spanZ,hasStart:true});
 assert.equal(policy.engineDigest,engine.engineDigest);
 assert.equal(LIMITS.trackParts,20000);
 assert.equal(LIMITS.trackSpan,2048);
 const descriptor={trackId:id,code:text,codeHash:hash};
 const partition=item=>decoder.partitionTrustedTracks([item],[item.trackId]);
 const accepted=partition(descriptor);
 assert.equal(accepted.accepted.length,1);
 assert.equal(accepted.rejected.size,0);
 assert.equal(decoder._internals.preflightTrackCode(text,pin).parts,parts);
 assert.throws(()=>decoder._internals.preflightTrackCode(text),{reason:'trusted_track_part_limit'});
 const wrong=reviewedWeeklies.find(t=>t.id!==id);
 assert.equal(partition({...descriptor,trackId:wrong.id}).rejected.get(wrong.id),'trusted_track_part_limit');
 assert.equal(partition({...descriptor,code:text+'a'}).rejected.get(id),'trusted_track_hash_mismatch');
 const geometry={parts,spanX,spanZ},track={...pin,trusted:true,geometry};
 assert.equal(geometryDecision(track,engine.engineDigest).geometryPolicy,'reviewed-pinned');
 for(const patch of [{id:wrong.id},{hash:wrong.hash},{name:'trusted/unknown.track'},
    ...Object.keys(geometry).map(key=>({geometry:{...geometry,[key]:geometry[key]+1}}))])
  assert.equal(geometryDecision({...track,...patch},engine.engineDigest).reason,'track_geometry_limit');
 assert.equal(geometryDecision(track,'e'.repeat(64)).reason,'track_geometry_limit');
});
