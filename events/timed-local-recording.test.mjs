import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {test} from 'node:test';
import vm from 'node:vm';

// Two tabs share storage, but their storage events and hash completions can arrive in either order.
const src=readFileSync(new URL('./client.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
function part(from,to='\n'){
  const first=src.indexOf(from),last=src.indexOf(to,first+from.length);
  assert.ok(first>=0&&last>first,from);
  return src.slice(first,last).replaceAll('export ','')+'\n';
}
const runtime=[
  part('const STORE=', 'const ROLLING_TRACK_ID='),
  part('const eventDataStorage=', 'export function sameEventSubmission'),
  part('const EVENT_RECORD_HASH='),part('export async function eventLocalReplayBinding','export function eventPublishedPbCoversReceipt'),
  part('  const cache=new Map(),snapshotFetching='),part('  const localHashRequests=', '  const displayName=row=>'),
  part('    const owns=session=>!!session&&session===launch?.session;', '    const live='),
  part('    const live=()=>present()&&sessions.current()===launch.session;'),
  part('    function sameDriver(driver){','    function attachEntry('),
  part('    function finish(run,car){','    function restore(view,current,'),
  part('  let replayRowsLoaded='),part('  function retainEventReplay(', '  function renderCachedCar('),
  part("  window.addEventListener('storage',event=>{if(event.key===QUEUE)", "  window.addEventListener('pt-personal-filters-changed'"),
  '({finish,localBest,getOwnReplay,localHashRequests})'
].join('\n');
const base='polytrack-062-events-v1',best=base+'-best',replays=base+'-replays';
const owner='a'.repeat(64),uid='synthetic-owner';
const start=Date.parse('2026-12-14T00:00:00Z'),day=86400000;
const weekly={id:'w_20261214',kind:'weekly',trackId:'b'.repeat(64),startsAt:start,endsAt:start+7*day};
const kodub={id:'kodub_1797796800000',kind:'kodub',trackId:'c'.repeat(64),startsAt:start-14400000,endsAt:1797796800000};
const daily=i=>({id:'d_202612'+(14+i),kind:'daily',trackId:'d'.repeat(64),startsAt:start+i*day,endsAt:start+(i+1)*day});
const key=(p,accountId=owner)=>p.id+'_'+accountId;
const hash=text=>createHash('sha256').update(text).digest('hex');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
class Disk {
  map=new Map();writes=0;
  get length(){return this.map.size}
  key(i){return [...this.map.keys()][i]??null}
  getItem(k){return this.map.get(k)??null}
  setItem(k,v){this.writes++;this.map.set(k,String(v))}
  removeItem(k){this.map.delete(k)}
  json(k){return JSON.parse(this.getItem(k))}
  best(p){return this.json(best)?.[key(p)]}
}
let sequence=0;
const uuid=()=> '00000000-0000-4000-8000-'+String(++sequence).padStart(12,'0');
function tab(disk,{delay=false,failFirst=false,eventRecordingName}={}){
  let listener,release,at,count=0;const pending=[];
  const ready=new Promise(resolve=>{release=resolve});
  const actions=[],user={uid};
  const ctx=vm.createContext({
    localStorage:disk,TextEncoder,now:()=>at,
    crypto:{randomUUID:uuid,subtle:{async digest(alg,input){
      count++;
      if(failFirst&&count===1)throw Error('synthetic digest failure');
      if(delay)await ready;
      const operation=webcrypto.subtle.digest(alg,input); pending.push(operation);const bytes=await operation;
      return bytes;
    }}},
    window:{addEventListener(name,fn){assert.equal(name,'storage');listener=fn}},
    bridge:{eventRecordingName,accountId:()=>owner,previewVisit:()=>ctx.visit,normalEventSnapshotEpoch:()=>ctx.epoch,eventUser:()=>user,eventTabMatches:x=>x===owner},
    visit:1,epoch:1,nativeView:null,ownReceipts:new Map(),catalog:{periods:[]},attempts:new Map(),latestFinish:null,
    launch:null,eventIntent:null,storageIssue:null,lastSaveId:null,saving:new Map(),sessions:{current:()=>ctx.launch?.session},keepLocal:()=>assert.fail('unexpected invalid run'),
    intents:{save:async row=>{actions.push(row);return {row}}},updateFinish(){},notice(){},schedule(){},
    invalidateReceipt(){},tick(){}
  });
  const code=vm.runInContext(runtime,ctx);
  function finish(p,timeMs,ms){
    at=ms;
    assert.ok(at-timeMs>=p.startsAt&&at<p.endsAt);
    const session={...p,periodId:p.id,accountId:owner};
    const raceId='race'+(sequence+1);
    ctx.eventIntent=session;
    ctx.launch={session,driver:{uid,user,accountId:owner,visit:ctx.visit,epoch:ctx.epoch},course:{accountId:owner,periodId:p.id,kind:p.kind,
      trackId:p.trackId,startsAt:p.startsAt,endsAt:p.endsAt}};
    ctx.attempts.set(raceId,{session,bound:true,startedAt:at-timeMs});
    assert.equal(code.finish({raceId,accountId:owner,trackId:p.trackId,timeMs,frames:timeMs,
      carStyle:'style'+raceId,replay:Buffer.from('synthetic-'+raceId).toString('base64url')}),true);
    return actions.at(-1);
  }
  return {finish,release,change:key=>ctx[key]++,async done(){release();await settle();await Promise.all(pending);await settle()},hashes:()=>count,pb:p=>code.localBest(p),own:p=>code.getOwnReplay(p.id,p),
    notify:k=>listener({key:k}),requests:code.localHashRequests};
}

for(const period of [weekly,kodub]){
  for(const notifyFirst of [false,true])test(period.kind+': stale digest cannot restore the old time; notify first='+notifyFirst,async()=>{
    const disk=new Disk();
    const first=tab(disk).finish(period,32000,start+60000);
    const late=tab(disk,{delay:true});
    assert.equal(late.pb(period).attemptId,first.attemptId);
    assert.equal(late.hashes(),1);
    const pb=tab(disk).finish(period,30000,start+120000);
    const other=tab(disk).finish(daily(0),31000,start+180000);
    const saved=disk.writes;
    if(notifyFirst)late.notify(best);
    await late.done();
    assert.equal(disk.writes,saved);
    assert.equal(disk.best(daily(0)).attemptId,other.attemptId);
    assert.equal(disk.best(period).attemptId,pb.attemptId);
    if(!notifyFirst)late.notify(best);
    assert.equal(late.own(period).replay,pb.replay);
    const fresh=tab(disk);assert.equal(fresh.own(period).replay,pb.replay);await fresh.done();
    assert.equal(fresh.pb(period).replayHash,hash(pb.replay));
    assert.equal(disk.writes,saved);
  });
  test(period.kind+': seven daily PBs cannot evict the active weekly recordings',async()=>{
    const disk=new Disk(),t=tab(disk);
    const other=period===weekly?kodub:weekly;
    const original=t.finish(period,30000,start+60000);
    const second=t.finish(other,31000,start+120000);
    for(let i=0;i<7;i++)t.finish(daily(i),18000,start+i*day+180000);
    assert.ok(start+6*day+180000<period.endsAt);
    assert.equal(disk.json(replays).length,8);
    const fresh=tab(disk);
    assert.equal(fresh.own(period).replay,original.replay);
    assert.equal(fresh.own(other).replay,second.replay);
    assert.ok(fresh.own(daily(6)));
    await fresh.done();
    assert.equal(fresh.pb(period).replayHash,hash(original.replay));
  });
}
test('a rejected digest releases only its own token, a later render retries, no durable rewrite',async()=>{
  const disk=new Disk(),first=tab(disk).finish(weekly,32000,start+60000);
  const failed=tab(disk,{failFirst:true}),count=disk.writes;
  failed.pb(weekly);await failed.done();
  assert.equal(failed.requests.size,0);
  assert.equal(failed.hashes(),1);
  assert.equal(failed.own(weekly).replay,first.replay);await failed.done();
  assert.equal(failed.hashes(),2);
  assert.equal(failed.pb(weekly).replayHash,hash(first.replay));
  assert.equal(disk.writes,count);
});
for(const change of ['visit','epoch','bytes'])test('late hash discarded after '+change+' change',async()=>{
  const disk=new Disk();tab(disk).finish(weekly,32000,start+60000);
  const slow=tab(disk,{delay:true});slow.pb(weekly);
  if(change==='bytes'){
    const [row]=disk.json(replays);
    disk.setItem(replays,JSON.stringify([{...row,replay:'AAAA'}]));
  }else slow.change(change);
  const count=disk.writes;
  await slow.done();
  assert.equal(slow.requests.size,0);
  assert.equal(slow.pb(weekly).replayHash,undefined);
  assert.equal(disk.writes,count);
});

test('the optional display name does not enlarge the PB, replay or signed attempt',async()=>{
  const disk=new Disk(),calls=[];
  const live=tab(disk,{eventRecordingName:(id,row,remember)=>{
    calls.push([id,row.attemptId,remember]);
    return 'Racer name';
  }});
  const post=live.finish(weekly,30302,start+60000);
  assert.deepEqual(calls,[[owner,post.attemptId,true]]);
  const saved=tab(disk).own(weekly);
  for(const row of [post,disk.best(weekly),saved]){
    assert.ok(!Object.hasOwn(row,'ownerLabel'));
    assert.ok(!JSON.stringify(row).includes('Racer name'));
  }
  assert.equal(saved.replay,post.replay);
  assert.equal(saved.carStyle,post.carStyle);
  assert.equal(tab(disk).own(kodub),null);
});

test('a name lookup failure cannot prevent the exact PB, replay or delivery',()=>{
  const disk=new Disk(),live=tab(disk,{eventRecordingName(){throw Error('cache failed')}});
  const post=live.finish(weekly,30302,start+60000);
  const replay=tab(disk).own(weekly);
  assert.equal(replay.ownerLabel,undefined);
  assert.equal(replay.attemptId,post.attemptId);
  assert.equal(replay.replay,post.replay);
});

test('the tab label requires the exact saved run and cannot supersede the public name or moderation',()=>{
  const patch=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
  const at=patch.indexOf('  function eventRecordingName('),end=patch.indexOf('  const sdkScriptLoads=',at);
  const startName=patch.indexOf('  let generatedRacer;'),stop=patch.indexOf('  async function enforceSafeDisplayName(',startName);
  assert.ok(startName>0&&stop>startName&&at>stop&&end>at);
  const src=patch.slice(startName,stop)+patch.slice(at,end)+
    '\n({resolve:eventRecordingName,generate:getOrCreateDefaultDisplayName})';
  const state={active:owner,policy:null,local:'',public:null};
  const native=new Disk(),session=new Disk();
  const load=(store=session)=>vm.runInNewContext(src,{
    activeRankedAccountId:()=>state.active,getLastKnownName:()=>state.local,sessionStorage:store,
    setLastKnownName:()=>assert.fail('do not cache a recording as a public name'),
    __polytrackNamePolicy:{reviewedRacerAlias:()=>state.policy,generatePublicName:()=> 'Generated'},
    sanitizeDisplayName:n=>n,LAST_ACTIVE_NAME_KEY:'last',localStorage:native,
    overallEntriesCache:[],readOverallSnapshotCache:()=>null,snapshotRacerDirectoryIdentity:()=>state.public,
    rowIdentityFreshness:()=>0,safeDisplayName:name=>name==='blocked'?'Filtered':name
  });
  const row={accountId:owner,periodId:weekly.id,trackId:weekly.trackId,attemptId:uuid()};
  const fresh=load();
  assert.equal(fresh.generate(owner),'Generated');
  fresh.resolve(owner,row,true);
  const tab=load();
  assert.equal(tab.resolve(owner,row),'Generated');
  for(const field of ['periodId','trackId','attemptId'])assert.equal(tab.resolve(owner,{...row,[field]:'other'}),'Guest');
  state.active='c'.repeat(64);
  assert.equal(tab.resolve(owner,row),'');
  assert.equal(tab.generate(state.active),'Generated'); // Legacy last-active value has no owner binding.
  assert.equal(tab.resolve(state.active,{...row,accountId:state.active}),'Guest');
  state.active=owner;
  state.local='Renamed';
  assert.equal(tab.resolve(owner,row),'Renamed');
  state.local='';
  assert.equal(load().resolve(owner,row),'Renamed');
  assert.equal(load(new Disk()).resolve(owner,row),'Guest');
  const blocked={getItem(){throw Error()},setItem(){throw Error()}};
  assert.equal(load(blocked).resolve(owner,row),'Guest');
  state.local='blocked';
  assert.equal(tab.resolve(owner,row),'Filtered');
  state.local='';
  assert.equal(load().resolve(owner,row),'Filtered');
  state.public={nickname:'Published',updatedAt:7};
  assert.equal(tab.resolve(owner,row),'Published');
  state.policy='Racer';
  assert.equal(tab.resolve(owner,row),'Racer');
  state.policy=null;
  for(let i=0;i<12;i++){
    state.local='Name'+i;
    tab.resolve(owner,{...row,attemptId:uuid()},true);
  }
  assert.equal(session.length,1);
  assert.equal(session.json(session.key(0)).length,8);
  assert.equal(native.writes,1);
});
