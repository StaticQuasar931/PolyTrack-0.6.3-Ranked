import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {runInNewContext} from 'node:vm';

const patch=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const take=(from,to)=>{
  const start=patch.indexOf(from),end=patch.indexOf(to,start);
  assert.ok(start>=0&&end>start,from);
  return patch.slice(start,end);
};
const entry=take('  // Intercept the featured entry','  let eventCapturePlayPermit=');
const source=take('  async function openKodubWeeklyFromEvents(','  let rankedTrackNavigationEpoch=');
const bridge=take('openTrack:id=>',',startEventRace,watchEvent:');
const trackId='a'.repeat(64),endTime='2026-12-13T20:00:00.000Z',endsAt=Date.parse(endTime);
function fixture({available=true,visible=false}={}){
  let clicks=0,waits=0,closed=0,remembered=0,pendingReveal=false;
  const listeners={},listen=(type,fn)=>{listeners[type]=fn;};
  const f={now:endsAt-60000,current:()=>true,selection:{trackId,endTime},imports:0};
  const card=f.card={dataset:{kodubIdentity:trackId+'@'+endTime,eventId:'kodub_'+endsAt,eventTrack:trackId}};
  const weekly=f.weekly={parentElement:card,visible,click(){
    const target={closest:s=>{assert.equal(s,'button');return weekly;}};
    listeners.click({target,isTrusted:false});
    clicks++;
  }};
  const community={textContent:'Community tracks',visible:true,classList:{contains:()=>pendingReveal},
    click(){if(available)pendingReveal=true;}};
  const document={addEventListener:listen,getElementById:id=>id==='overallLeaderboardPanel'?{}:null,querySelector(selector){
    if(selector==='.track-selection-ui')return {};
    if(selector==='.sq-kodub-weekly > button')return weekly.visible?weekly:null;
    if(selector==='.sq-kodub-rollover-card')return f.rollover||null;
    return selector.includes('image-button-container')?community:null;
  },querySelectorAll:selector=>selector.includes('main-buttons')?[]:[community]};
  const openTrack=runInNewContext(entry+source+'\n({'+bridge+'}).openTrack',{
    document,window:{addEventListener:listen},nativeWeeklySelection:f.selection,
    Date:class extends Date{static now(){return f.now;}},
    activeRankedAccountId:()=>'guest-test',
    eventUi:{isTrackNavigationCurrent:(id,viewer)=>id===trackId&&viewer==='guest-test'&&f.current()},
    closeOverallPanel:()=>closed++,rememberEventTrackSelection:()=>remembered++,
    isElementVisible:node=>!!node?.visible,
    openKodubPracticeSelection:(_,current)=>{assert.ok(current());f.imports++;return true;},
    focusTrackFromRanked:()=>assert.fail('ordinary track fallback'),
    setTimeout(resolve,ms){
      assert.equal(ms,100);waits++;if(pendingReveal)weekly.visible=true;
      f.onWait?.(waits);resolve();
    }
  });
  f.launch=(current=()=>true)=>{f.current=current;return openTrack(f.selection.trackId);};
  f.stats=()=>({clicks,waits,closed,remembered});
  f.escape=()=>listeners.keydown({key:'Escape'});
  f.switchProfile=()=>listeners.storage({key:'polytrack-0.6.2-active-account-id'});
  return f;
}
test('weekly event uses the existing native track button without an import',async()=>{
  const f=fixture({visible:true});assert.equal(await f.launch(),true);assert.equal(f.imports,0);
  assert.deepEqual(f.stats(),{clicks:1,waits:0,closed:1,remembered:1});
});
test('weekly event opens Community before selecting its native card',async()=>{
  const f=fixture();assert.equal(await f.launch(),true);assert.equal(f.imports,0);
  assert.deepEqual(f.stats(),{clicks:1,waits:1,closed:1,remembered:1});
});
test('missing weekly card fails after a bounded wait instead of polling forever',async()=>{
  const f=fixture({available:false});await assert.rejects(f.launch(),/could not load/);assert.equal(f.stats().waits,40);assert.equal(f.stats().clicks,0);
});
test('leaving during weekly navigation prevents a delayed native selection',async()=>{
  const f=fixture();let checks=0;await assert.rejects(f.launch(()=>++checks===1),/cancelled/);assert.equal(f.stats().clicks,0);
});

test('visible handoff requires an active exact assignment and a usable native button',async()=>{
  for(const change of [
    f=>{delete f.selection.endTime;},
    f=>{f.selection.trackId='a';},
    f=>{f.now=endsAt;},
    f=>{f.now=endsAt-7*86400000-1;},
    f=>{delete f.card.dataset.kodubIdentity;},
    f=>{f.card.dataset.kodubIdentity=trackId+'@2026-12-06T20:00:00.000Z';},
    f=>{f.card.dataset.eventTrack='b'.repeat(64);},
    f=>{f.card.dataset.eventId='kodub_'+(endsAt-1);},
    f=>{f.weekly.disabled=true;}
  ]){
    const f=fixture({visible:true});change(f);
    assert.equal(await f.launch(),false);
    assert.equal(f.stats().clicks,0);
    assert.equal(f.imports,0);
  }
});
test('no dispatch when the active guard fails just before the native click',async()=>{
  const f=fixture({visible:true});
  await assert.rejects(f.launch(()=>!f.stats().remembered),/cancelled/);
  assert.equal(f.stats().clicks,0);
});
for(const [reason,cancel] of [
  ['Escape',f=>f.escape()],
  ['profile storage A-B-A',f=>{f.switchProfile();f.switchProfile();}],
  ['navigation left',f=>{f.current=()=>false;}],
  ['week expired',f=>{f.now=endsAt;}],
  ['same track assigned another week',f=>{f.selection.endTime='2026-12-20T20:00:00.000Z';}],
  ['weekly track replaced',f=>{f.selection.trackId='b'.repeat(64);}]
]){
  test('no late native selection after '+reason,async()=>{
    const f=fixture();f.onWait=()=>cancel(f);
    await assert.rejects(f.launch(),/cancelled/);
    assert.equal(f.stats().waits,1);
    assert.equal(f.stats().clicks,0);
    assert.equal(f.imports,0);
  });
}
test('a newer visit to the same week retires the previous wait',async()=>{
  const f=fixture(),first=f.launch(),second=f.launch();
  await assert.rejects(first,/cancelled/);
  assert.equal(await second,true);
  assert.equal(f.stats().clicks,1);
});
test('a delayed stale tile never falls through to a rollover or ordinary click',async()=>{
  const f=fixture();
  f.onWait=()=>{
    f.rollover={visible:true,dataset:{...f.card.dataset}};
    f.card.dataset.kodubIdentity='b'.repeat(64)+'@'+endTime;
  };
  assert.equal(await f.launch(),false);
  assert.equal(f.stats().clicks,0);
  assert.equal(f.imports,0);
});
test('only the bound rollover is eligible when the native card is absent',async()=>{
  const f=fixture();
  f.rollover={visible:true,dataset:{kodubIdentity:trackId+'@'+endTime}};
  assert.equal(await f.launch(),true);
  f.rollover.dataset.kodubIdentity=trackId+'@2026-12-06T20:00:00.000Z';
  assert.equal(await f.launch(),false);
  assert.equal(f.imports,1);
  assert.equal(f.stats().clicks,0);
});
