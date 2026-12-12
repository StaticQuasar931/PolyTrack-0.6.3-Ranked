import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const client=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const section=(start,end)=>{
  const at=client.indexOf(start),stop=client.indexOf(end,at);
  assert.ok(at>=0&&stop>at);
  return client.slice(at,stop);
};
function race(){
  const owner='rival', recording='exact', nativeReplayOwner=Symbol();
  const context={
    nativeReplayOwner,payload:[{recording,frames:15,[nativeReplayOwner]:owner,verifiedState:1}],
    snapshotRacerDirectoryEntries:{rival:{workshopStyle:'crown'}},
    ghostLaunch:1,replayVisualScope:{launch:1,epoch:1,nav:2,load:3,trackId:'summer',viewer:'me',viewerUid:'uid',accountVisit:4,authVisit:5,race:true},
    nativeRecordingEpoch:1,rankedTrackNavigationEpoch:2,trackLoadGeneration:3,currentTrackLoadState:{trackId:'summer'},
    ghostAccountVisit:4,ghostAuthVisit:5,activeRankedAccountId:()=> 'me',
    window:{firebase:{auth:()=>({currentUser:{uid:'uid'}})}}
  };
  const bind=vm.runInNewContext(section('const replayVisitCurrent=', 'const replayTicket=')+
    section('const publishedStyle=(owner,recording)=>','return visualAdapter?')+'publishedStyle',context);
  return {context,bind:()=>bind(owner,recording),other:()=>bind('other',recording)};
}
test('same-track list refresh preserves an admitted Race appearance only',()=>{
  const {context,bind,other}=race();
  const visual=bind();
  assert.equal(visual.wire,'crown');
  assert.equal(other(),null);
  context.trackLoadGeneration++;
  assert.equal(bind(),null);
  assert.equal(visual.isCurrent(),true);
});
test('a new visit, identity, recording generation, track or navigation invalidates a Retry',()=>{
  for(const field of ['ghostLaunch','ghostAccountVisit','ghostAuthVisit','nativeRecordingEpoch','rankedTrackNavigationEpoch','track','viewer','uid']){
    const {context,bind}=race(), visual=bind();
    if(field==='track')context.currentTrackLoadState.trackId='other';
    else if(field==='viewer')context.activeRankedAccountId=()=> 'other';
    else if(field==='uid')context.window.firebase.auth=()=>({currentUser:{uid:'new'}});
    else context[field]++;
    assert.equal(visual.isCurrent(),false,field);
    assert.equal(bind(),null,field);
  }
});
test('Watch, wrong recording, unverified and missing styles never borrow a Race appearance',()=>{
  for(const mutate of [c=>c.replayVisualScope.race=false,c=>c.payload[0].recording='other',
    c=>c.payload[0].verifiedState=0,c=>c.snapshotRacerDirectoryEntries={}]){
    const {context,bind}=race();mutate(context);assert.equal(bind(),null);
  }
});

test('only unambiguous verified Race rows may offer the viewing racer a published part',()=>{
  const {context,bind}=race();
  context.replayVisualScope.viewer='rival';
  context.activeRankedAccountId=()=> 'rival';
  const row=context.payload[0];row.frames=15;
  assert.equal(bind().wire,'crown');
  context.payload.push({...row,frames:16});
  assert.equal(bind(),null);
  context.payload[1]={...row,verifiedState:0};
  assert.equal(bind(),null);
  context.payload.pop();context.replayVisualScope.race=false;
  assert.equal(bind(),null);
});
