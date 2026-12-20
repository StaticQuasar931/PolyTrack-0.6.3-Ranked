import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {installNativeCarHooks} from './native-car-hooks.mjs';
function fixture(storage=new Map()){
  const screen={},callbacks=[],document={body:{},getElementById:()=>screen,querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  class Recording{static deserialize(bytes){return {bytes};}}
  class Car{constructor(matrix){this.matrix=matrix;}getRecording(){return this.recording;}getChassisMatrix(){return this.matrix;}setCarStyle(){}setVisible(){}addFinishCallback(fn){this.onFinish=fn;}dispose(){this.disposed=true;}}
  class Renderer{constructor(canvas){this.canvas=canvas;this.scene={children:[],add(...nodes){this.children.push(...nodes);return this;}};}addMaterial(){return 'native-result';}}
  class Profile{profileSlot=0;tokenHash='a'.repeat(64);getCurrentUserProfile(){return {token:this.tokenHash,tokenHash:this.tokenHash};}setCarStyle(){}}
  const runtime={created:cap=>callbacks.push(cap),carDisposed:car=>callbacks.push({disposed:car}),tick(){},saved(){},open(){},close(){}};
  const window={document,queueMicrotask,localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)??null},MutationObserver:class{observe(){}disconnect(){}}};
  const modules={641:{A:Car},1312:{sha256:s=>createHash('sha256').update(s).digest('hex')},1507:{A:Renderer},2522:{A:Profile},1754:{A:Recording},4922:{eaF:class{},YJl:class{},G_z:class{}}};
  return {window,Car,Renderer,Profile,Recording,screen,callbacks,runtime,load:id=>modules[id]};
}

test('native Garage changes notify once per selected identity without an edit or save',()=>{
  const f=fixture(),profiles=new f.Profile(),seen=[],initial=[];
  const hooks=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime,onProfileReady:id=>initial.push(id),onProfileSwitch:id=>seen.push(id)});
  profiles.getCurrentUserProfile();
  profiles.getCurrentUserProfile();
  assert.deepEqual(seen,[],'initial reads do not select another viewer');
  for(const slot of [1,2,0]){
    profiles.profileSlot=slot;
    profiles.tokenHash='abc'[slot].repeat(64);
    const profile=profiles.getCurrentUserProfile();
    assert.equal(profile.tokenHash,profiles.tokenHash);
    profiles.getCurrentUserProfile();
  }
  assert.deepEqual(seen,['b','c','a'].map(c=>c.repeat(64)));
  profiles.profileSlot=2;profiles.tokenHash='invalid';
  profiles.getCurrentUserProfile();
  const other=new f.Profile();
  other.getCurrentUserProfile();
  assert.equal(seen.length,3,'missing identity or a different manager is not a slot switch');
  assert.deepEqual(initial,['a'.repeat(64)],'the first native slot is pinned once per tab');
  hooks.dispose();
  other.profileSlot=1;other.tokenHash='b'.repeat(64);
  other.getCurrentUserProfile();
  assert.equal(seen.length,3);
});

test('controlled Play and Retry follow the native profile through missing and competing tab IDs',async t=>{
  const {installCarCosmetics,saveCarVisuals}=await import('./car-cosmetics.mjs');
  const {isFreeWorkshopChoice}=await import('./car-cosmetics-catalog.mjs');
  const {createCarEquipPolicy}=await import('./car-earned-policy.mjs');
  // Use the shipped Three module for a synthetic chassis, without starting the game.
  const source=readFileSync(new URL('../main.bundle.js',import.meta.url),'utf8');
  const factories=vm.runInNewContext('('+source.slice(source.indexOf('t={')+2,source.lastIndexOf('},n={};function i(e)')+1)+')');
  const three={};
  factories[4922]({},three,{d(target,defs){for(const [key,get] of Object.entries(defs))Object.defineProperty(target,key,{get});}});
  const f=fixture(),profile=new f.Profile(),renderer=new f.Renderer(f.screen);
  Object.assign(f.screen,{addEventListener(){},removeEventListener(){}});
  Object.assign(f.window.document,{head:{append(){}},createElement:()=>({remove(){}})});
  renderer.removeMaterial=()=>{};
  const a=profile.tokenHash,b='b'.repeat(64),storage=f.window.localStorage;
  let shared='guest-not-ready',earned=false;
  const getAccountId=()=>shared;
  const canEquip=createCarEquipPolicy({getAccountId,isFree:isFreeWorkshopChoice,
    getPublishedProfile:id=>({userId:id,raceCount:id===b||earned?5:0}),ownsForUi:id=>id===b});
  const runtime=installCarCosmetics({window:f.window,getAccountId,canEquip});
  const adapter=installNativeCarHooks({window:f.window,runtime,getAccountId,require:id=>id===4922?three:f.load(id)});
  t.after(()=>{adapter.dispose();runtime.dispose();});
  renderer.addMaterial({});
  assert(saveCarVisuals(storage,a,{accessory:'fin',finish:'original',emblem:'none',front:'marshal-lamps',rear:'rearbar'}));
  assert(saveCarVisuals(storage,b,{accessory:'beacon',finish:'original',emblem:'none',front:'none'}));
  const key='polytrack_v5_prod_record_0_default_'+'d'.repeat(64);
  const row={tokenHash:a,frames:15,recording:'fixture'};
  function start(){
    const body=new three.eaF(new three.iNn(2,1,4));body.name='Body';renderer.scene.add(body);
    const car=new f.Car(body.matrix);car.recording=f.Recording.deserialize(row.recording);
    car.addFinishCallback(()=>adapter.savePbAppearance(key,row,car.recording));
    return car;
  }
  const selection=car=>runtime.captureFinishedAppearance(car)?.selection;
  profile.getCurrentUserProfile();
  await Promise.resolve();
  const stale=start();
  assert.equal(selection(stale),undefined,'previous-turn profile is not race evidence');stale.dispose();
  profile.getCurrentUserProfile();
  const first=start();
  assert.equal(selection(first)?.accessory,'fin');
  shared=a;runtime.refreshEntitlements();
  assert.equal(selection(first)?.accessory,'fin');first.dispose();
  shared=b;profile.getCurrentUserProfile();
  const retry=start();
  assert.equal(selection(retry)?.accessory,'fin');
  assert.equal(selection(retry).front,'none','no other owner purchases');
  assert.equal(selection(retry).rear,'none','no other owner progress');
  earned=true;runtime.refreshEntitlements();
  assert.equal(selection(retry)?.rear,'rearbar','same-owner progress refresh');
  retry.onFinish(retry);
  const saved=JSON.parse(storage.getItem('polytrack-workshop-pb-appearance-v1:'+key));
  assert.equal(saved.accountId,a);assert.equal(saved.tokenHash,a);assert.equal(saved.selection.accessory,'fin');
  shared=a;runtime.refreshEntitlements();
  assert.equal(selection(retry)?.accessory,'fin');
  profile.profileSlot=1;profile.tokenHash=b;profile.getCurrentUserProfile();
  assert.equal(selection(retry),undefined);
  const next=start();assert.equal(selection(next)?.accessory,'beacon');
  retry.dispose();next.dispose();
});
test('visual hooks identify exact local car matrix, never thumbnail or unrelated scene nodes',()=>{const f=fixture(),before=f.Car.prototype.addFinishCallback,adapter=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime});const renderer=new f.Renderer(f.screen),matrix={},chassis={matrix,children:[]};assert.equal(renderer.addMaterial({}),'native-result');renderer.scene.add({matrix:{},children:[chassis]});new f.Car({}).addFinishCallback(()=>{});assert.equal(f.callbacks.length,0);const car=new f.Car(matrix);car.addFinishCallback(()=>{});assert.equal(f.callbacks.length,1);assert.equal(f.callbacks[0].chassis,chassis);assert.equal(f.callbacks[0].car,car);const thumbnail=new f.Renderer({});thumbnail.addMaterial({});const other={};thumbnail.scene.add({matrix:other,children:[]});new f.Car(other).addFinishCallback(()=>{});assert.equal(f.callbacks.length,1);car.dispose();assert.equal(f.callbacks[1].disposed,car);adapter.dispose();assert.equal(f.Car.prototype.addFinishCallback,before);assert.equal(f.window.__polytrackNativeCarVisualHooks,undefined);});
test('installation is idempotent and cleanup never overwrites a later extension',()=>{const f=fixture(),adapter=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime});assert.equal(installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime}),adapter);const later=function(){};f.Car.prototype.setVisible=later;adapter.dispose();assert.equal(f.Car.prototype.setVisible,later);});

test('finish-time Workshop appearance follows only the exact local Recording and originating account',()=>{
  const f=fixture(),owner='a'.repeat(64),other='b'.repeat(64);
  let active=owner;
  f.runtime.captureFinishedAppearance=()=>({accountId:owner,selection:{sticker:'roundel'}});
  const hooks=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime,getAccountId:()=>active});
  try{
    const renderer=new f.Renderer(f.screen);renderer.addMaterial({});
    const spawn=recording=>{
      const car=new f.Car({});car.recording=recording;
      renderer.scene.add({matrix:car.matrix});return car;
    };
    const recording={same:'bytes'},driver=spawn(recording);
    let called=0;
    driver.addFinishCallback(function(value){assert.equal(this,driver);assert.equal(value,driver);called++;});
    driver.onFinish(driver);
    assert.equal(called,1);
    const watch=spawn(recording);
    watch.setCarStyle();
    assert.equal(f.callbacks.at(-1).car,watch);
    assert.equal(f.callbacks.at(-1).recordedAppearance.sticker,'roundel');
    const known=f.callbacks.length;
    spawn({same:'bytes'}).setCarStyle();
    active=other;
    spawn(recording).setCarStyle();
    assert.equal(f.callbacks.length,known);
  }finally{hooks.dispose();}
});

test('direct Watch restores the PB paint only for the exact saved run and owner',()=>{
  const store=new Map(),f=fixture(store),owner='a'.repeat(64);
  let active=owner;
  const style=value=>({serialize:()=>value});
  f.Car.prototype.setCarStyle=function(value){this.paint=value;};
  f.Car.prototype.getCarStyle=function(){return this.paint;};
  const load=id=>id===8724?{A:{deserializeSafe:value=>style(value==='blue'?value:'default')}}:f.load(id);
  f.runtime.captureFinishedAppearance=()=>({accountId:owner,selection:{accessory:'fin'}});
  const hooks=installNativeCarHooks({window:f.window,require:load,runtime:f.runtime,getAccountId:()=>active});
  try{
    const profile=new f.Profile(),renderer=new f.Renderer(f.screen);
    renderer.addMaterial({});profile.getCurrentUserProfile();
    const key='polytrack_v5_prod_record_0_default_'+'c'.repeat(64);
    const row={tokenHash:owner,frames:21,recording:'exact'};
    const spawn=recording=>{
      const car=new f.Car({});car.recording=recording;renderer.scene.add({matrix:car.matrix});return car;
    };
    const driver=spawn(f.Recording.deserialize(row.recording));
    driver.addFinishCallback(()=>hooks.savePbAppearance(key,row,driver.recording));
    driver.setCarStyle(style('blue'));driver.onFinish();
    const watch=(saved=row)=>{
      const car=spawn(f.Recording.deserialize(saved.recording));
      hooks.loadPbAppearance(key,saved,car.recording);
      car.setCarStyle(style('red'));
      return car.paint.serialize();
    };
    assert.equal(watch(),'blue');
    assert.equal(watch({...row,frames:22}),'red');
    assert.equal(watch({...row,recording:'different'}),'red');
    active='b'.repeat(64);
    assert.equal(watch(),'red');
    active=owner;
    const [sidecar,body]=[...store][0],appearance=JSON.parse(body);
    for(const paint of ['invalid',undefined,'x'.repeat(300)]){
      store.set(sidecar,JSON.stringify({...appearance,paint}));
      assert.equal(watch(),'red');
    }
  }finally{hooks.dispose();}
});

test('finish metadata attaches to freshly loaded PB objects and not other recordings',()=>{
  const storage=new Map(),owner='a'.repeat(64),other='b'.repeat(64);
  const key='polytrack_v5_prod_record_0_default_'+'f'.repeat(64),otherTrack=key.slice(0,-1)+'e';
  const row={tokenHash:owner,frames:100,recording:'run-A',uploadId:null};
  let active=owner,equipped='roundel';
  function start(){
    const f=fixture(storage);
    f.runtime.captureFinishedAppearance=()=>({accountId:active,selection:{sticker:equipped}});
    const hooks=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime,getAccountId:()=>active});
    const renderer=new f.Renderer(f.screen),profile=new f.Profile();renderer.addMaterial({});
    profile.getCurrentUserProfile();
    function spawn(recording){
      const car=new f.Car({});car.recording=recording;renderer.scene.add({matrix:car.matrix});
      return car;
    }
    function playback(savedRow,keyOverride=key){
      const recording=f.Recording.deserialize(savedRow.recording);
      hooks.loadPbAppearance(keyOverride,savedRow,recording);
      const before=f.callbacks.length,car=spawn(recording);car.setCarStyle();
      return f.callbacks.length===before?null:f.callbacks.at(-1);
    }
    return {...f,hooks,profile,spawn,playback};
  }
  const first=start();
  try{
    const driver=first.spawn(first.Recording.deserialize(row.recording));
    driver.addFinishCallback(()=>first.hooks.savePbAppearance(key,row,driver.recording));
    driver.onFinish(driver);
    assert.equal(storage.size,1);
    assert.equal(row.uploadId,null);
    equipped='star';
    assert.equal(first.playback(row).recordedAppearance.sticker,'roundel');
    first.hooks.savePbAppearance(key,{...row,uploadId:42},first.Recording.deserialize(row.recording));
  }finally{first.hooks.dispose();}
  const reloaded=start();
  try{
    assert.equal(reloaded.playback({...row,uploadId:42}).recordedAppearance.sticker,'roundel');
    assert.equal(reloaded.playback({...row,recording:'run-B'}),null);
    assert.equal(reloaded.playback({...row,frames:101}),null);
    assert.equal(reloaded.playback({...row,tokenHash:'d'.repeat(64)}),null);
    const [sidecar,data]=[...storage][0];
    storage.set(sidecar.replace(key,otherTrack),data);
    assert.equal(reloaded.playback(row,otherTrack),null);
    reloaded.profile.profileSlot=1;
    assert.equal(reloaded.playback(row),null);
    reloaded.profile.profileSlot=0;
    active=other;
    assert.equal(reloaded.playback(row),null);
    storage.set(sidecar,JSON.stringify({...JSON.parse(data),accountId:other}));
    assert.equal(reloaded.playback(row),null,'a stale shared ID cannot legitimize a cross-owner sidecar');
    storage.set(sidecar,data);
    active=owner;
    const before=reloaded.callbacks.length;
    reloaded.hooks.withReplayOwners([{recording:row.recording,owner:other}],()=>{
      reloaded.spawn(reloaded.Recording.deserialize(row.recording)).setCarStyle();
    });
    assert.equal(reloaded.callbacks.at(-1).replayOwner,other);
    assert.equal(reloaded.callbacks.at(-1).recordedAppearance,undefined);
    assert.equal(reloaded.callbacks.length,before+1);
    storage.delete(sidecar);
    assert.equal(reloaded.playback(row),null);
    storage.set(sidecar,'{');
    const recording=reloaded.Recording.deserialize(row.recording);
    assert.throws(()=>reloaded.hooks.loadPbAppearance(key,row,recording),SyntaxError);
    const count=reloaded.callbacks.length;
    reloaded.spawn(recording).setCarStyle();
    assert.equal(reloaded.callbacks.length,count);
  }finally{reloaded.hooks.dispose();}
});

test('native PB bridge leaves pending save and reload intact when optional appearance hooks fail',()=>{
  const main=readFileSync(new URL('../main.bundle.js',import.meta.url),'utf8');
  const native=main.slice(main.indexOf('saveRecord(e,t,n,i,r,a,s){'),main.indexOf('loadRecordTracks(){'));
  const rows=new Map(),calls=[];
  const bag={setItem:(key,value)=>rows.set(key,value),getItem:key=>rows.get(key)};
  const recording={serialize:()=> 'exact-bytes'};
  const window={__polytrackNativeCarVisualHooks:{
    savePbAppearance(key,row,original){calls.push(['save',key,original]);throw Error('storage unavailable');},
    loadPbAppearance(key,row,loaded){calls.push(['load',key,loaded]);throw Error('malformed metadata');}
  }};
  const Store=vm.runInNewContext('(class {'+native+'})',{
    Mo:{Ok:1},Ou:{recordKeyPrefix:'polytrack_v5_prod_record_'},R:{gn:()=>bag},Hu:null,
    xt:{A:class{constructor(numberOfFrames){this.numberOfFrames=numberOfFrames;}}},
    ie:{A:{deserialize:bytes=>({bytes})}},window,console
  });
  const track='f'.repeat(64),token='c'.repeat(64),store=new Store();
  const key='polytrack_v5_prod_record_0_default_'+track;
  store.saveRecord(0,token,track,null,{numberOfFrames:100},recording,1);
  assert.deepEqual(JSON.parse(rows.get(key)),{uploadId:null,tokenHash:token,frames:100,recording:'exact-bytes'});
  const loaded=store.loadRecord(0,token,track,1);
  assert.equal(loaded.uploadId,null);
  assert.equal(loaded.time.numberOfFrames,100);
  assert.equal(loaded.recording.bytes,'exact-bytes');
  assert.deepEqual(calls,[['save',key,recording],['load',key,loaded.recording]]);
  assert.equal(store.loadRecord(0,'wrong-token',track,1),null);
  assert.equal(calls.length,2);
});

test('race appearance follows exact replay owners, is not inherited by Watch, and rejects stale or ambiguous scope',()=>{
  const f=fixture(),adapter=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime});
  try{
    const renderer=new f.Renderer(f.screen);renderer.addMaterial({});
    const [a,b]=['a'.repeat(64),'b'.repeat(64)],roster=[{recording:'one',owner:a},{recording:'two',owner:b}];
    let current=true;
    const deserialize=(bytes,allowed=true)=>adapter.withReplayOwners(roster,()=>f.Recording.deserialize(bytes),
      allowed?owner=>({wire:owner===a?'crown':'aerial',isCurrent:()=>current}):null);
    const spawn=recording=>{const car=new f.Car({});car.recording=recording;renderer.scene.add({matrix:car.matrix});car.setCarStyle();return car;};
    const racer=spawn(deserialize('one'));spawn(deserialize('two'));
    assert.deepEqual(f.callbacks.map(c=>[c.replayOwner,c.publishedReplayStyle?.wire]),[[a,'crown'],[b,'aerial']]);
    const watch=deserialize('one',false);
    racer.recording=watch;racer.setCarStyle();
    assert.equal(f.callbacks.at(-2).disposed,racer);
    assert.equal(f.callbacks.at(-1).publishedReplayStyle,null);
    const stale=deserialize('two');current=false;spawn(stale);
    assert.equal(f.callbacks.at(-1).publishedReplayStyle,null);
    const count=f.callbacks.length;
    spawn(adapter.withReplayOwners([...roster,{recording:'one',owner:b}],()=>f.Recording.deserialize('one'),()=>({wire:'wrong'})));
    assert.equal(f.callbacks.length,count);
  }finally{adapter.dispose();}
});

test('delayed self ghost uses exact saved style, never borrows it on another recording or visit',()=>{
  const storage=new Map(),f=fixture(storage),owner='a'.repeat(64),other='b'.repeat(64),trackId='d'.repeat(64);
  let current=true,viewer=owner;
  const hooks=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime,getAccountId:()=>viewer});
  try{
    const renderer=new f.Renderer(f.screen);renderer.addMaterial({});
    const profile=new f.Profile();profile.getCurrentUserProfile();
    const key='polytrack_v5_prod_record_0_default_'+trackId;
    const row={recording:'exact',frames:300,tokenHash:profile.tokenHash};
    const sidecar='polytrack-workshop-pb-appearance-v1:'+key;
    const saved={key,tokenHash:row.tokenHash,accountId:owner,frames:300,
      digest:createHash('sha256').update('exact').digest('hex'),selection:{sticker:'roundel'}};
    storage.set(key,JSON.stringify(row));storage.set(sidecar,JSON.stringify(saved));
    function race(who=owner,frames=300,asRace=true){
      const rec=hooks.withReplayOwners([{recording:'exact',owner:who,frames}],
        ()=>f.Recording.deserialize('exact'),null,{trackId,race:asRace,isCurrent:()=>current});
      const car=new f.Car({});car.recording=rec;renderer.scene.add({matrix:car.matrix});
      const before=f.callbacks.length;
      car.setCarStyle();
      return f.callbacks.length===before?null:f.callbacks.at(-1);
    }
    assert.equal(race().recordedAppearance.sticker,'roundel');
    assert.equal(race(other).recordedAppearance,undefined);
    assert.equal(race(owner,301).recordedAppearance,undefined);
    assert.equal(race(owner,300,false).recordedAppearance.sticker,'roundel');
    const previous=race(other);
    current=false;viewer=other;previous.car.setCarStyle();
    assert.equal(f.callbacks.at(-1).disposed,previous.car);
    viewer=owner;assert.equal(race(),null);
    current=true;
    for(const bad of ['{',JSON.stringify({...saved,digest:'wrong'}),JSON.stringify({...saved,accountId:other})]){
      storage.set(sidecar,bad);
      assert.equal(race(),null);assert.equal(race(owner,300,false),null);
    }
  }finally{hooks.dispose();}
});
