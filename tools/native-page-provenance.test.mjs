import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
const names = ['safeRecordingId','canonicalRaceTimeMs','localTrackDisplayEntries','localPbSyncSignature',
  'localPbCloudConfirmed','runStatus','nativePbProvenance','bindNativeDisplayPage','nativeDisplayPage','nativePageRow'];
const body = names.map(name=>{
  const start=source.indexOf('  function '+name+'('), end=source.indexOf('\n  }',start);
  assert.ok(start>=0&&end>start,name);
  return source.slice(start,end+4);
}).join('\n');
const track='a'.repeat(64), account='b'.repeat(64), other='c'.repeat(64);
const snapshot=Object.freeze({id:120,uploadId:120,accountId:account,trackId:track,rank:20,
  name:'Racer',timeMs:22581,frames:22581,timingVersion:2,replayHash:'d'.repeat(64),
  runVerified:true,integrityVerified:true});
function fixture(){
  const board={}, pin={epoch:3,baseUrl:'fixture/'}, ticket={account,track,owns:()=>true};
  const windowOwners=new WeakMap([[board,{list:ticket}]]);
  const state={history:[],confirmation:{},pin:{...pin},ticket,board,windowOwners,localRaceGeneration:7,
    formatRaceTime:String,LOCAL_PB_RECONCILE_STATE_KEY:'private',
    readJsonStorage:()=>state.confirmation,localRaceRowsForTrack:()=>state.history};
  runInNewContext(body,state);
  state.bind=(entries,local,replaced=false)=>ticket.displayPage=state.bindNativeDisplayPage(
    entries,{packageInfo:()=>state.pin},{package:pin,localReplacement:replaced},local,state.localRaceGeneration);
  state.read=()=>state.nativeDisplayPage(board,track,account);
  state.confirm=row=>state.confirmation={[account]:{confirmed:{[track]:state.localPbSyncSignature(row)}}};
  return state;
}

test('matching, slower and same-time different device replays never replace a published row',()=>{
  for(const delta of [0,37])for(const replayHash of [snapshot.replayHash,'e'.repeat(64)]){
    const f=fixture(), saved=Object.freeze({...snapshot,runVerified:false,integrityVerified:false,
      timeMs:snapshot.timeMs+delta,replayHash});
    f.history=[saved];f.confirm(saved);
    const [local]=f.localTrackDisplayEntries(track,[],account);
    assert.equal(f.runStatus(local),'submitted');
    assert.equal(f.localTrackDisplayEntries(track,[snapshot],account)[0],snapshot);
    f.bind([snapshot],local,false);
    const row=f.nativePageRow(f.read(),'120','22581');
    assert.equal(row,snapshot);
    assert.equal(f.runStatus(row),'verified');
    assert.equal(f.read().local,null);
    assert.equal(saved.runVerified,false);
  }
});
test('a faster device replay stays unverified even after exact cloud acknowledgement and a repaint',()=>{
  const f=fixture();
  f.history=[{...snapshot,timeMs:22580,frames:22580,replayHash:'e'.repeat(64),uploadId:130,id:130}];
  const [local]=f.localTrackDisplayEntries(track,[],account);
  assert.equal(local.runVerified,false);
  f.bind([local],local,true);
  const status=()=>f.runStatus(f.nativePageRow(f.read(),'130','22580'));
  assert.equal(status(),'local');
  f.confirm(snapshot);assert.equal(status(),'local');
  f.confirm({...local,replayHash:'f'.repeat(64)});assert.equal(status(),'local');
  f.confirm(local);assert.equal(status(),'submitted');
  assert.equal(f.read().local,local);
  assert.equal(local.runVerified,false);
  f.bind([],local,true);
  assert.equal(f.read().local,local,'hidden by filter or page boundary');
  assert.equal(f.nativePageRow(f.read(),'130','22580'),null);
});
test('equal names and times never transfer proof across recordings, accounts or duplicate IDs',()=>{
  const f=fixture(), pending={...snapshot,id:121,accountId:other,runVerified:false};
  f.bind([snapshot,pending]);
  const row=(id,time='22581')=>f.nativePageRow(f.read(),id,time);
  assert.equal(f.runStatus(row(121)),'replay');
  assert.equal(f.runStatus(row(120)),'verified');
  assert.equal(row(120,'22580'),null);
  assert.equal(row(122),null);
  assert.equal(row(''),null);
  f.bind([snapshot,{...pending,id:120}]);assert.equal(row(120),null);
  f.bind([{...pending,integrityVerified:false,verifiedState:1,verified:true}]);
  assert.equal(f.runStatus(row(121)),'unchecked');
});
test('old pages cannot supply evidence after an account, route, local history, or package change',()=>{
  for(const invalidate of [
    f=>f.ticket.account=other, f=>f.ticket.track=other, f=>f.ticket.owns=()=>false,
    f=>f.localRaceGeneration++, f=>f.pin.epoch++, f=>f.pin.baseUrl='other/',
    f=>f.windowOwners.set(f.board,{list:{}})
  ]){
    const f=fixture();f.bind([snapshot]);
    assert.ok(f.read());invalidate(f);assert.equal(f.read(),null);
  }
});

test('the banner follows the accepted page even against stale full or incomplete caches',()=>{
  const f=fixture(), saved={...snapshot,runVerified:false,integrityVerified:false};
  f.history=[saved];f.confirm(saved);
  const [local]=f.localTrackDisplayEntries(track,[],account);
  const state=(page,field)=>({...f.nativePbProvenance(page,track,account,field)});
  const mixed={mixed:true,cloudConfirmed:true}, clean={mixed:false,cloudConfirmed:false};
  const full={complete:true,entries:[snapshot]}, empty={complete:false,source:'local',entries:[saved]};
  assert.deepEqual(state(null,full),clean);
  assert.deepEqual(state(null,empty),mixed);
  assert.deepEqual(state(null,null),mixed);
  f.bind([snapshot],local);
  assert.deepEqual(state(f.read(),empty),clean);
  f.bind([],local,true);assert.deepEqual(state(f.read(),full),mixed);
  f.confirmation={};assert.deepEqual(state(f.read(),full),{mixed:true,cloudConfirmed:false});
  f.history=[{...saved,accountId:other}];assert.deepEqual(state(null,empty),clean);
});
