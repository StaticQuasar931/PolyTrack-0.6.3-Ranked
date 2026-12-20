import {preparedEventReplayOwner,isDeviceEventRecording,deviceEventAppearance,eventAppearanceKey} from '../events/native-replay.mjs?v=485';

const pbKey=/^polytrack_v5_prod_record_(\d+)_(?:default|undeterministic)_[a-f0-9]{64}$/;
const accountHash=/^[a-f0-9]{64}$/;
const appearanceKey=key=>'polytrack-workshop-pb-appearance-v1:'+key;

// Keep replay ownership scoped to one native response. Conflicting or unknown
// ownership for identical bytes must never style an opponent with local choices.
export function replayOwnerScope(rows){
 const owners=new Map();
 for(const row of rows){if(!row?.recording)continue;const owner=/^[a-f0-9]{64}$/.test(row.owner||'')?row.owner:null;
  owners.set(row.recording,owners.has(row.recording)&&owners.get(row.recording)!==owner?null:owner);}
 return owners;
}
// External visual hooks only. The stock game and verifier-pinned bundles stay unchanged.
export function installNativeCarHooks({window,require:load,runtime,getAccountId,onProfileReady,onProfileSwitch}={}){
  if(window?.__polytrackNativeCarVisualHooks)return window.__polytrackNativeCarVisualHooks;
  if(!window?.document||typeof load!=='function'||!runtime)throw TypeError('Native visual host required');
  const document=window.document,Car=load(641).A,Renderer=load(1507).A,Profile=load(2522).A,threeModule=load(4922);
  const three={Mesh:threeModule.eaF,Group:threeModule.YJl,Material:threeModule.G_z};
  for(const [prototype,key]of [[Renderer.prototype,'addMaterial'],[Car.prototype,'setCarStyle'],[Car.prototype,'setVisible'],[Car.prototype,'addFinishCallback'],[Car.prototype,'dispose'],[Profile.prototype,'getCurrentUserProfile'],[Profile.prototype,'setCarStyle']]){
    const descriptor=Object.getOwnPropertyDescriptor(prototype,key);if(typeof descriptor?.value!=='function'||descriptor.configurable!==true)throw Error('Unsupported native visual interface');
  }
  const metrics={styleWrites:0,saveEvents:0,authorizedSaves:0};
  const matrixOwners=new WeakMap(),renderers=new WeakSet(),parked=new WeakSet(),candidates=new Map(),restores=[];
  const replayVisits=new WeakMap(),replayOwners=new WeakMap(),replayStyles=new WeakMap(),replayCars=new WeakMap(),finishedReplays=new WeakMap(),savedReplays=new WeakMap();let responseOwners=null,responseStyle=null,responseVisit=null,localReplay=null;
  let saveIntent=null,profileStore=null,boundRoot=null,queued=false,dead=false,lastToken=null,identityChanged=false;
  let driver=null,driverRead=false,selection=null;
  const safe=fn=>{try{return fn();}catch{return null;}};
  const wrap=(target,key,after)=>{
    const descriptor=Object.getOwnPropertyDescriptor(target,key);if(typeof descriptor?.value!=='function')throw Error('Native interface unavailable: '+key);
    const original=descriptor.value,wrapped=function(...args){const result=original.apply(this,args);safe(()=>after(this,args,result));return result;};
    Object.defineProperty(target,key,{...descriptor,value:wrapped});restores.push(()=>{if(target[key]===wrapped)Object.defineProperty(target,key,descriptor);});
  };
  function index(renderer,node){if(!node)return;for(const child of [node,...(node.children||[])])if(child.matrix){const previous=matrixOwners.get(child.matrix);matrixOwners.set(child.matrix,previous&&previous.node!==child?{ambiguous:true}:{node:child,renderer});}}
  function register(renderer){
    if(renderers.has(renderer)||renderer.canvas!==document.getElementById('screen'))return;
    renderers.add(renderer);const scene=renderer.scene,own=Object.getOwnPropertyDescriptor(scene,'add'),original=scene.add;
    const wrapped=function(...nodes){const result=original.apply(this,nodes);for(const node of nodes)index(renderer,node);return result;};scene.add=wrapped;
    for(const node of scene.children||[])index(renderer,node);
    restores.push(()=>{if(scene.add===wrapped){if(own)Object.defineProperty(scene,'add',own);else delete scene.add;}});
  }
  function exact(car){const entry=matrixOwners.get(car.getChassisMatrix());return entry&&!entry.ambiguous&&entry.node.matrix===car.getChassisMatrix()?entry:null;}
  function schedule(){if(queued||dead)return;queued=true;window.queueMicrotask(()=>{queued=false;if(dead)return;reconcile();});}
  function reconcile(){
    for(const root of candidates.keys())if(!root.isConnected)candidates.delete(root);
    if(identityChanged&&boundRoot){identityChanged=false;runtime.tick(boundRoot);}
    if(boundRoot&&!boundRoot.isConnected){runtime.close(boundRoot);candidates.delete(boundRoot);boundRoot=null;}
    const root=document.querySelector('.customization-ui');if(!root||root===boundRoot)return;
    // In the reviewed Garage, parked cars always receive setVisible; the edit car never does.
    const choices=[...(candidates.get(root)||[])].filter(car=>!parked.has(car)&&exact(car));if(choices.length!==1||!profileStore)return;
    const car=choices[0],entry=exact(car),store=profileStore;boundRoot=root;
    runtime.open({owner:root,root,car,renderer:entry.renderer,three,getProfileToken:()=>store.getCurrentUserProfile()?.token,getDraft:()=>car.getCarStyle().clone(),
      setDraft:style=>{
        const inputs=[...root.querySelectorAll('.color-panel .color .input-container input')];if(inputs.length!==4)throw Error('Native paint controls unavailable');
        const colors=[style.primaryHex,style.secondaryHex,style.frameHex,style.rimsHex];
        for(let i=0;i<4;i++){inputs[i].value='#'+colors[i].toString(16).padStart(6,'0');inputs[i].dispatchEvent(new window.Event('input',{bubbles:true}));}
      },save:()=>{}});
  }
  const Recording=load(1754).A;
  const scopeLocalReplay = event => {
    const button = event.target?.closest?.('.track-info-ui .side-panel button.watch,.track-info-ui .side-panel button.play');
    const trackId = button?.closest('.track-info-ui')?.__pt062EventWatch?.trackId;
    if (!/^[a-f0-9]{64}$/.test(trackId || '')) return;
    const scope = {trackId};
    localReplay = scope;
    // Browsers can flush microtasks between listeners of the same click.
    window.setTimeout(() => {if (localReplay === scope) localReplay = null;},0);
  };
  const sha256=load(1312).sha256;
  function eventAppearance(car,row){
    const capture=runtime.captureFinishedAppearance?.(car);
    if(!capture?.selection||capture.accountId!==row.accountId||row.accountId!==safe(getAccountId)||
       car.getTime()?.numberOfFrames!==row.frames||car.getCarStyle()?.serialize()!==row.carStyle||
       car.getRecording()?.serialize()!==row.replay||JSON.stringify(capture.selection).length>768)return null;
    return {key:eventAppearanceKey(sha256,row,capture.selection),selection:capture.selection};
  }
  function nativeIdentity(key,tokenHash){
    const slot=pbKey.exec(key)?.[1];
    if(!slot||!accountHash.test(tokenHash||'')||
      String(profileStore?.profileSlot)!==slot||safe(()=>profileStore.getCurrentUserProfile().tokenHash)!==tokenHash)return null;
    return tokenHash;
  }
  function savePbAppearance(key,row,recording){
    const capture=finishedReplays.get(recording);
    if(!capture||capture.accountId!==nativeIdentity(key,row.tokenHash)||capture.tokenHash!==row.tokenHash||
      !Number.isSafeInteger(row.frames)||row.frames<1)return;
    window.localStorage.setItem(appearanceKey(key),JSON.stringify({
      key,accountId:capture.accountId,tokenHash:row.tokenHash,frames:row.frames,
      digest:sha256(row.recording),selection:capture.selection,paint:capture.paint
    }));
  }
  function loadPbAppearance(key,row,recording){
    // Tag the native PB even without metadata so legacy rows never use today's Workshop style.
    savedReplays.set(recording,{});
    if(!pbKey.test(key))return;
    const stored=JSON.parse(window.localStorage.getItem(appearanceKey(key)));
    if(stored?.key!==key||!accountHash.test(stored.accountId||'')||stored.tokenHash!==row.tokenHash||stored.frames!==row.frames||
      stored.digest!==sha256(row.recording)||!stored.selection||typeof stored.selection!=='object'||
      Array.isArray(stored.selection))return;
    savedReplays.set(recording,{key,accountId:stored.accountId,tokenHash:row.tokenHash,selection:stored.selection,paint:stored.paint});
  }
  function bindLocalReplay(bytes,recording,scope=localReplay) {
    if (!scope || !profileStore) return null;
    const owner = safe(getAccountId);
    const slot = profileStore.profileSlot, tokenHash = safe(() => profileStore.getCurrentUserProfile().tokenHash);
    if (!/^[a-f0-9]{64}$/.test(owner || '') || !Number.isSafeInteger(slot) || slot < 0 || !tokenHash) return null;
    for (const mode of ['default','undeterministic']) {
      const key='polytrack_v5_prod_record_'+slot+'_'+mode+'_'+scope.trackId;
      const row=safe(()=>JSON.parse(window.localStorage.getItem(key)));
      if(row?.tokenHash===tokenHash&&row.recording===bytes&&(!scope.frames||row.frames===scope.frames)){
        loadPbAppearance(key,row,recording);
        return;
      }
    }
    return null;
  }
  wrap(Recording,'deserialize',(_type,args,recording)=>{
    if(recording&&!responseOwners)bindLocalReplay(args[0],recording);
    const owner=responseOwners?.get(args[0]);
    if(owner&&recording){
      replayOwners.set(recording,owner);
      // The delayed leaderboard response arrives after the local click scope has ended.
      if(responseVisit)replayVisits.set(recording,responseVisit.scope);
      if(responseVisit&&owner===safe(getAccountId)){
        const matches=responseVisit.rows.filter(row=>row?.recording===args[0]&&row.owner===owner);
        const frames=matches[0]?.frames;
        if(Number.isSafeInteger(frames)&&frames>0&&matches.every(row=>row.frames===frames)){
          safe(()=>bindLocalReplay(args[0],recording,{trackId:responseVisit.scope.trackId,frames}));
        }
      }
      const style=safe(()=>responseStyle?.(owner,args[0]));
      if(style)replayStyles.set(recording,style);
    }
  });
  wrap(Renderer.prototype,'addMaterial',renderer=>register(renderer));
  wrap(Car.prototype,'setCarStyle',car=>{
    const recording=car.getRecording(),confirmedOwner=preparedEventReplayOwner(recording)??replayOwners.get(recording);
    const saved=savedReplays.get(recording),captured=saved??finishedReplays.get(recording);
    const finished=captured?.accountId&&(!confirmedOwner||confirmedOwner===captured.accountId)&&
      captured.accountId===safe(getAccountId)&&(!saved||captured.accountId===nativeIdentity(saved.key,saved.tokenHash))?captured:null;

    const previous=replayCars.get(car);
    // Device event replays already carry their native paint. Missing Workshop
    // evidence must not turn a later Garage edit into the recorded appearance.
    const device=isDeviceEventRecording(recording);
    const selection=device?deviceEventAppearance(recording):finished?.selection;
    if(device&&(!selection||!confirmedOwner||confirmedOwner!==safe(getAccountId))){
      replayCars.delete(car);
      runtime.carDisposed(car);
      return;
    }
    const visit=replayVisits.get(recording);
    const appearance=safe(()=>{const visual=replayStyles.get(recording);return visual?.isCurrent()?visual:null;});
    // The native game also caches a published PB locally, without its Workshop
    // sidecar. Only the verified Race binding may fill that gap, never Watch.
    const owner=finished?.accountId??(!saved||visit?.race&&appearance?confirmedOwner:null);
    const entry=owner&&exact(car);
    const expired=visit&&(!safe(visit.isCurrent)||(!visit.race&&!finished));
    if(previous&&(previous!==recording||expired)){replayCars.delete(car);runtime.carDisposed(car);}
    if(expired)return;
    if(entry&&previous!==recording){
      replayCars.set(car,recording);parked.add(car);
      // Unselected native Watch supplies today's Garage paint. Only restore
      // the exact device PB here; selected, published and event replays own their paint.
      if(finished&&saved&&!confirmedOwner&&!visit&&!device&&typeof saved.paint==='string'&&saved.paint.length<=256){
        safe(()=>{
          const paint=load(8724).A.deserializeSafe(saved.paint);
          if(paint.serialize()===saved.paint&&car.getCarStyle().serialize()!==saved.paint)car.setCarStyle(paint);
        });
      }
      runtime.created({car,chassis:entry.node,renderer:entry.renderer,three,replayOwner:owner,publishedReplayStyle:appearance,isReplayCurrent:visit?.isCurrent,recordedAppearance:selection,getReplayStyle:()=>profileStore?.getCurrentUserProfile()?.carStyle});
    }
    const root=document.querySelector('.customization-ui');if(root){let list=candidates.get(root);if(!list)candidates.set(root,list=new Set());list.add(car);schedule();}
  });
  wrap(Car.prototype,'setVisible',car=>{parked.add(car);schedule();});
  const finishDescriptor=Object.getOwnPropertyDescriptor(Car.prototype,'addFinishCallback'),nativeFinish=finishDescriptor.value;
  const bindNativeFinish=function(callback,...rest){
    const car=this,entry=exact(car);
    const result=nativeFinish.call(car,function(...args){
      safe(()=>{
        const visual=runtime.captureFinishedAppearance?.(car),recording=car.getRecording();
        const tokenHash=profileStore?.getCurrentUserProfile()?.tokenHash;
        if(visual&&recording&&typeof recording==='object'){
          const paint=safe(()=>car.getCarStyle().serialize());
          finishedReplays.set(recording,{...visual,tokenHash,paint:typeof paint==='string'&&paint.length<=256?paint:undefined});
        }
      });
      return callback.apply(this,args);
    },...rest);
    if(entry){
      // Native construction reads the profile and registers finish in the same turn.
      const owner=driverRead&&driver;
      const getDriverId=()=>owner&&owner===driver&&owner.store===profileStore&&owner.slot===profileStore.profileSlot?owner.id:null;
      runtime.created({car,chassis:entry.node,renderer:entry.renderer,three,controlled:true,getDriverId});
    }
    return result;
  };
  Object.defineProperty(Car.prototype,'addFinishCallback',{...finishDescriptor,value:bindNativeFinish});
  restores.push(()=>{if(Car.prototype.addFinishCallback===bindNativeFinish)Object.defineProperty(Car.prototype,'addFinishCallback',finishDescriptor);});
  wrap(Car.prototype,'dispose',car=>{replayCars.delete(car);runtime.carDisposed(car);for(const list of candidates.values())list.delete(car);});
  wrap(Profile.prototype,'getCurrentUserProfile',(store,args,result)=>{
    profileStore=store;
    const slot=store.profileSlot;
    if(result?.token!==lastToken||driver?.store!==store||driver.slot!==slot||driver.id!==result?.tokenHash){
      driver=null;
      if(lastToken!==null)runtime.accountChanged?.();
      lastToken=result?.token;
      const id=result?.tokenHash;
      if(Number.isSafeInteger(slot)&&slot>=0&&accountHash.test(id||''))driver={store,slot,id};
      // Ignore reads from a second manager. A real slot switch needs no edit or Save click.
      if(driver&&(!selection||selection.store===store&&(selection.id!==id||selection.slot!==slot))){
        const notify=selection?onProfileSwitch:onProfileReady;
        selection=driver;
        safe(()=>notify?.(id));
      }
      identityChanged=true;schedule();
    }
    if(!driverRead){driverRead=true;window.queueMicrotask(()=>{driverRead=false;});}
  });
  wrap(Profile.prototype,'setCarStyle',store=>{metrics.styleWrites++;profileStore=store;const intent=saveIntent;saveIntent=null;if(intent&&boundRoot===intent.root&&boundRoot?.isConnected&&store.getCurrentUserProfile()?.token===intent.token&&window.performance.now()<=intent.until){metrics.authorizedSaves++;runtime.saved(boundRoot);}});
  function isExplicitSave(event){
    if(!event)return false;
    const button=event.target?.closest?.('button'),isSave=button&&button.querySelector('img[src$="/save.svg"],img[src="images/save.svg"]');
    const enter=event.type==='keydown'&&event.key==='Enter'&&event.target?.closest?.('.profile-settings-ui');
    return !!boundRoot&&(!!enter||!!isSave&&!!button.closest('.customization-ui,.profile-settings-ui'));

  };
  const explicitSave=event=>{
    saveIntent=null;if(!isExplicitSave(event))return;
    metrics.saveEvents++;const token=profileStore?.getCurrentUserProfile()?.token;if(!token)return;
    const confirmed=!!event.target?.closest?.('.profile-settings-ui');
    const intent={root:boundRoot,token,until:window.performance.now()+(confirmed?3000:250)};
    saveIntent=intent;
    if(!confirmed)window.queueMicrotask(()=>{if(saveIntent===intent)saveIntent=null;});
  };
  document.addEventListener('click',scopeLocalReplay,true);
  document.addEventListener('click',explicitSave,true);document.addEventListener('keydown',explicitSave,true);
  const observer=new window.MutationObserver(schedule);observer.observe(document.body,{childList:true,subtree:true});
  const api=Object.freeze({eventAppearance,savePbAppearance,loadPbAppearance,withReplayOwners(rows,callback,getPublishedStyle,scope){
    const prior=responseOwners,priorStyle=responseStyle,priorVisit=responseVisit;
    responseOwners=replayOwnerScope(rows);
    responseStyle=getPublishedStyle;
    responseVisit=accountHash.test(scope?.trackId||'')?{scope,rows}:null;
    try{return callback();}
    finally{responseOwners=prior;responseStyle=priorStyle;responseVisit=priorVisit;}
  },stats:()=>({...metrics}),dispose(){if(dead)return;dead=true;observer.disconnect();document.removeEventListener('click',scopeLocalReplay,true);document.removeEventListener('click',explicitSave,true);document.removeEventListener('keydown',explicitSave,true);if(boundRoot)runtime.close(boundRoot);for(const restore of restores.reverse())restore();candidates.clear();profileStore=null;lastToken=null;if(window.__polytrackNativeCarVisualHooks===api)delete window.__polytrackNativeCarVisualHooks;}});
  window.__polytrackNativeCarVisualHooks=api;return api;
}
