import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const patch=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const source=patch.slice(patch.indexOf('  function nearestVerifiedRival('),patch.indexOf('  let nearbyGhostCache='));
const nearestVerifiedRival=runInNewContext(source+'\nnearestVerifiedRival');
const id=c=>c.repeat(64);
const row=(c,timeMs,patch={})=>({accountId:id(c),timeMs,uploadId:100+c.charCodeAt(0),replayHash:id('1'),runVerified:true,...patch});
test('chooses closest faster verified ghost and reports the exact gap',()=>{
 const winner=row('d',993);
 for(const field of [[row('c',990),winner,row('f',1000),row('a',999)],[winner,row('c',990)]])
   { const result=nearestVerifiedRival(field,id('a'),1000);assert.equal(result.row,winner);assert.equal(result.gap,7); }
});
test('never selects a pending, reviewed, missing, tied, or own replay',()=>{
 assert.equal(nearestVerifiedRival([
   row('b',999,{runVerified:false}),row('c',999,{reviewHold:true}),row('d',999,{needsReview:true}),
   row('e',999,{replayHash:''}),row('f',999,{uploadId:0}),row('a',999),row('3',1000)
 ],id('a'),1000),null);
 assert.equal(nearestVerifiedRival([row('b',999)],id('a'),0),null);
});
test('stable tie break across input ordering',()=>{
 const b=row('b',900), c=row('c',900);
 for(const rows of [[b,c],[c,b]])assert.equal(nearestVerifiedRival(rows,id('a'),1000).row,b);
});
