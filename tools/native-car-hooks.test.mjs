import test from 'node:test';
import assert from 'node:assert/strict';
import {installNativeCarHooks} from './native-car-hooks.mjs';
function fixture(){
  const screen={},callbacks=[],document={body:{},getElementById:()=>screen,querySelector:()=>null,addEventListener(){},removeEventListener(){}};
  class Recording{static deserialize(bytes){return {bytes};}}
  class Car{constructor(matrix){this.matrix=matrix;}getRecording(){return this.recording;}getChassisMatrix(){return this.matrix;}setCarStyle(){}setVisible(){}addFinishCallback(){}dispose(){this.disposed=true;}}
  class Renderer{constructor(canvas){this.canvas=canvas;this.scene={children:[],add(...nodes){this.children.push(...nodes);return this;}};}addMaterial(){return 'native-result';}}
  class Profile{getCurrentUserProfile(){return {token:'fixture-only'};}setCarStyle(){}}
  const runtime={created:cap=>callbacks.push(cap),carDisposed:car=>callbacks.push({disposed:car}),tick(){},saved(){},open(){},close(){}};
  const window={document,queueMicrotask,MutationObserver:class{observe(){}disconnect(){}}};
  const modules={641:{A:Car},1507:{A:Renderer},2522:{A:Profile},1754:{A:Recording},4922:{eaF:class{},YJl:class{},G_z:class{}}};
  return {window,Car,Renderer,Profile,Recording,screen,callbacks,runtime,load:id=>modules[id]};
}
test('visual hooks identify exact local car matrix, never thumbnail or unrelated scene nodes',()=>{const f=fixture(),before=f.Car.prototype.addFinishCallback,adapter=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime});const renderer=new f.Renderer(f.screen),matrix={},chassis={matrix,children:[]};assert.equal(renderer.addMaterial({}),'native-result');renderer.scene.add({matrix:{},children:[chassis]});new f.Car({}).addFinishCallback(()=>{});assert.equal(f.callbacks.length,0);const car=new f.Car(matrix);car.addFinishCallback(()=>{});assert.equal(f.callbacks.length,1);assert.equal(f.callbacks[0].chassis,chassis);assert.equal(f.callbacks[0].car,car);const thumbnail=new f.Renderer({});thumbnail.addMaterial({});const other={};thumbnail.scene.add({matrix:other,children:[]});new f.Car(other).addFinishCallback(()=>{});assert.equal(f.callbacks.length,1);car.dispose();assert.equal(f.callbacks[1].disposed,car);adapter.dispose();assert.equal(f.Car.prototype.addFinishCallback,before);assert.equal(f.window.__polytrackNativeCarVisualHooks,undefined);});
test('installation is idempotent and cleanup never overwrites a later extension',()=>{const f=fixture(),adapter=installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime});assert.equal(installNativeCarHooks({window:f.window,require:f.load,runtime:f.runtime}),adapter);const later=function(){};f.Car.prototype.setVisible=later;adapter.dispose();assert.equal(f.Car.prototype.setVisible,later);});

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
