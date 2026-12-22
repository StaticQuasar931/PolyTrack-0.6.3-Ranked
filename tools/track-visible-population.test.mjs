import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const a=source.indexOf('  function trackVisiblePopulation('),b=source.indexOf('  function trackFreshnessPresentation(',a);
assert.ok(a>=0&&b>a);
const count=runInNewContext('('+source.slice(a,b).trim()+')');
const small={entries:Array(22),complete:false,revision:8,totalEntries:22};
const exact={complete:true,players:4403,totalEntries:4403,revision:9};
test('the count describes this published field, not a local, filtered or old board',()=>{
 const cache={...small,source:'public-backup',complete:true,snapshotGeneration:103,revision:12};
 assert.equal(count(cache,exact,104).countLabel,'4403 players');
 assert.equal(count(cache,null,104).complete,false);
 assert.equal(count(cache,null,103).countLabel,'22 players');
 for(const value of [{...cache,source:'local'},{...cache,filtered:true}]){
   assert.equal(count(value,null,103).complete,false);
   assert.equal(count(value,exact,103).countLabel,'4403 players');
 }
 assert.equal(count(null,null,104).countLabel,'Player count unavailable');
 assert.equal(count(null,{complete:true,totalEntries:0},104).countLabel,'0 players');
});
test('22 partial cached rows do not become 22 players while the network is down',()=>{
 assert.equal(count(small,null,'stale').countLabel,'22 saved results (total unknown)');
 assert.equal(count(small,null,'stale').complete,false);
 assert.equal(count({...small,complete:undefined},null,'cache').fieldSize,0);
 assert.equal(count({...small,complete:true,totalEntries:4403},null,'cache').fieldSize,0);
});
test('authoritative stats can provide a total during a cache fill',()=>{
 assert.equal(count(small,exact,'loading').countLabel,'4403 players');
 assert.equal(count({...small,complete:true},exact,'cache').countLabel,'4403 players');
});
test('complete counts use the same label on every source; the freshness line identifies the cache',()=>{
 for(const status of ['cache','stale','loading','snapshot','cloud']){
   assert.equal(count({...small,complete:true},null,status).countLabel,'22 players');
   assert.equal(count({...small,complete:true},null,status).complete,true);
 }
 assert.equal(count({entries:[{}],complete:true,totalEntries:1},null,'stale').countLabel,'1 player');
});
test('matching fresh counts have no offline warning and generation fence stays in place',()=>{
 assert.equal(count({entries:Array(4403),complete:true,revision:9,totalEntries:4403},exact,'snapshot').countLabel,'4403 players');
 assert.ok(source.includes('const stale=cached.complete!==true||'));
 assert.ok(source.includes('Number(prior.snapshotGeneration||0)>Number(meta.snapshotGeneration||0)'));
});
