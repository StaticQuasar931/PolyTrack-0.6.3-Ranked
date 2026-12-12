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

test('Rival has a keyboard hint without a keycap and never replaces a selection',async()=>{
 const snapshot={complete:true,entries:[row('a',1000),row('b',971)]},chosen=[];
 const bridge={version:1,trackId:()=>id('1'),accountId:()=>id('a'),get:()=>chosen,set:rows=>chosen.push(...rows)};
 let active=id('a'),launches=0,button;
 const play={disabled:false,click(){launches++}};
 const prompt={isConnected:true,parentElement:{querySelector:()=>play},querySelector:()=>button,append:el=>{button=el}};
 const context={
  document:{body:{classList:{contains:()=>false}},createElement:tag=>({
   tag,children:[],append(...children){this.children.push(...children)},remove(){button=null},
   setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}
  })},
  opponentShortcutBoard:()=>({__pt062OpponentSelection:bridge}),activeRankedAccountId:()=>active,
  currentTrackLoadState:{trackId:id('1')},personalFilterRuntime:null,nativeWeeklySelection:null,eventUi:null,
  readTrackSnapshotCache:()=>snapshot,localRaceGeneration:0,localRaceRowsForTrack:()=>[],
  canonicalRaceTimeMs:r=>r?.timeMs,nearestVerifiedRival,canonicalDisplayName:()=> 'Opponent',
  rowIdentityFreshness:()=>0,invalidateNativePartialReplay:()=>{}
 };
 const start=patch.indexOf('  let nearbyGhostCache='),end=patch.indexOf('  function syncIntegrityStateLabels',start);
 const refresh=runInNewContext(patch.slice(start,end)+'\nupdateNearbyGhostButton',context);
 refresh(prompt);
 assert.equal(button['aria-keyshortcuts'],'R');
 assert.equal(button['aria-description'],'Press R to quick race');
 assert.equal(button.children.some(el=>el.tag==='kbd'),false);
 assert.deepEqual(button.children.map(el=>el.textContent),['Race Rival','0.029 s faster','Press R to quick race']);
 const click=button.onclick;
 active=id('c');click();assert.equal(launches,0);
 active=id('a');click();assert.equal(launches,1);
 assert.equal(chosen[0].recordingId,snapshot.entries[1].uploadId);
 refresh(prompt);assert.equal(button,null);click();assert.equal(launches,1);

 // An inconclusive nearby lookup may only use a complete fallback for this visit.
 chosen.length=0;
 const tasks=[];
 const certified={localGeneration:0,entries:new Map(),rivalLookup:async()=>({state:'unknown'})};
 Object.assign(context,{location:{hostname:'ranked.invalid'},readTrackSnapshotCache:()=>null,activeCertifiedReplayBoard:()=>certified,
  requestAnimationFrame:f=>f(),setTimeout:f=>tasks.push(f),readPublicSnapshotBackup:async()=>({...snapshot,totalEntries:3})});
 refresh(prompt);
 await tasks.shift()();
 assert.equal(button,null);
 certified.rivalStarted=false;
 context.readPublicSnapshotBackup=async()=>({...snapshot,totalEntries:2});
 refresh(prompt);
 await tasks.shift()();
 assert.equal(button.children[1].textContent,'0.029 s faster');
 button.onclick();
 assert.equal(launches,2);
 assert.equal(chosen[0].recordingId,snapshot.entries[1].uploadId);
});
