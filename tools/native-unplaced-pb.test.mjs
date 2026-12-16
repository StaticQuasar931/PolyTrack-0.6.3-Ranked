import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8').replaceAll('\r','');
function section(start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert(a>=0&&b>a);
  return source.slice(a,b);
}
const trackId='summer1',accountId='me';
const pb={trackId,accountId,uploadId:42,frames:25000,timeMs:25000,replay:'saved',runVerified:false};
const row=(owner,ms)=>({trackId,accountId:owner,timeMs:ms,frames:ms,uploadId:7,runVerified:true});
const full=entries=>({entries,totalEntries:entries.length,complete:true});
async function request(field,loaded=field?.entries||[],verified=false){
  const local={...pb};
  const env=vm.createContext({
    readTrackSnapshotCache:()=>field,getTrackEntries:async()=>loaded,guestAccountId:accountId,performance,
    localRaceRowsForTrack:()=>[local],log(){},noteDeveloperEvent(){},parsePayload:()=>({}),
    accountIdFromPayload:async()=>accountId,ensurePersonalFilters:async()=>{},applyPersonalFilters:rows=>({rows}),
    canonicalRaceTimeMs:r=>r?.timeMs||0,enrichLegacyLeaderboardEntries:rows=>rows,safePositiveInt:n=>n,
    safeRecordingId:id=>id,unrankedExtraTrackIds:new Set()
  });
  vm.runInContext(section('  function localTrackDisplayEntries(','  function computeTrackTopEntries(')+
    section('  async function mockPayload(', "    if (urlObj.pathname === '/recordings'")+'}',env);
  const get=route=>env.mockPayload(new URL('https://fixture.invalid/v6/'+route+'?trackId='+trackId+'&userTokenHash='+accountId+'&onlyVerified='+verified),'GET');
  const list=await get('leaderboard'),own=await get('leaderboardUserEntry');
  assert.deepEqual(local,pb);
  return {list,own};
}

test('missing and local-only boards are neither a ranked PB nor a successful empty sync',async()=>{
  for(const field of [null,{complete:false,source:'local',entries:[pb]},{entries:[pb]},{...full([pb]),totalEntries:2}]){
    const {list,own}=await request(field);
    assert.equal(own,null);
    assert.equal(list.ok,false);
    assert(!('total' in list));
    assert(!('userEntry' in list));
  }
  const {list,own}=await request(full([row('ahead',20000)]),[]);
  assert.equal(list.ok,false);assert.equal(own,null);
});

test('complete comparisons keep a true first place, ties, own replacement and verified-only filtering',async()=>{
  const first=await request(full([row('rival',30000)]));
  assert.equal(first.own.position,1);
  assert.equal(first.list.userEntry.position,1);
  assert.equal(first.list.entries[0].runVerified,false);
  const tie=full([row('ahead',25000),row('me',27000)]);
  const {list,own}=await request(tie);
  assert.equal(list.total,2);
  assert.equal(own.position,2);assert.equal(own.id,pb.uploadId);
  assert.equal(list.userEntry.position,2);
  assert.equal(list.entries[1].localPending,true);
  const filtered=await request(tie,tie.entries,true);
  assert.equal(filtered.own,null);
  assert.equal(filtered.list.userEntry,null);
  assert.equal(filtered.list.total,1);
});

test('account retirement removes only the selected private replay',()=>{
  const chosen=[{recordingId:8,isSelf:false},{recordingId:42,isSelf:true}];
  let kept,removed=false,invalidated=false;
  const board={querySelector:()=>({remove:()=>{removed=true;}}),
    __pt062OpponentSelection:{get:()=>chosen,accountId:()=>accountId,trackId:()=>trackId,set:rows=>{kept=rows;}}};
  const personalSelections=new WeakMap([[board,{id:42}]]);
  const env=vm.createContext({document:{querySelector:()=>board},personalSelections,
    invalidateNativePartialReplay:()=>{invalidated=true;}});
  vm.runInContext(section('  function retirePersonalPreview(', '  function syncUnplacedPersonalRow('),env);
  env.retirePersonalPreview();
  assert.deepEqual(kept,[chosen[0]]);
  assert(removed&&invalidated&&!personalSelections.has(board));
});
