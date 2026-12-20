const {CAR_COSMETIC_CATALOG : C,normalizeCarSelection,validCarSelection,authorizeCarSelection,carSelectionAllowed,carItemFeedback,carChangedSelectionAllowed,STICKER_POSITIONS,STICKER_SURFACES,normalizeRaceNumber,normalizeStickerLayout,normalizeExtraSticker,stickerPositionsConflict}=await import(new URL('./car-cosmetics-catalog.mjs'+new URL(import.meta.url).search,import.meta.url).href);
const {carStickerIcon,carAttachmentParts}=await import(new URL('./car-cosmetics-geometry.mjs'+new URL(import.meta.url).search,import.meta.url).href);
const {createCarAppearanceLayers}=await import(new URL('./car-cosmetics-materials.mjs'+new URL(import.meta.url).search,import.meta.url).href);
const {workshopStickerOffer}=await import(new URL('./workshop-sticker-shop-catalog.mjs'+new URL(import.meta.url).search,import.meta.url).href);
const {encodeWorkshopStyle,workshopThumbnailSelection}=await import(new URL('./public-workshop-style.mjs'+new URL(import.meta.url).search,import.meta.url).href);
export const CAR_PAINTS=C.paints;
export const CAR_ACCESSORIES=Object.freeze(C.accessories.map(({id,label})=>Object.freeze([id,label])));
const KEY='polytrack-car-cosmetics-v1:',keys=['accessory','finish','emblem','front','rear','sticker'];
const STICKER_LAYOUT_KEY='polytrack-car-sticker-layout-v1:';
const STICKER_KEY='polytrack-car-sticker-v1:';
const EXTRA_STICKER_KEY='polytrack-car-sticker-extra-v1:';
const REAR_KEY='polytrack-car-cosmetics-rear-v1:';
const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
const validPaint=v=>Array.isArray(v)&&v.length===4&&v.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=0xffffff);
export function accessoryGeometry(id,density='low'){
 const parts=carAttachmentParts('accessory',id,density);if(!parts.length)throw Error('No accessory geometry');
 const positions=new Float32Array(parts.flatMap(p=>[...p.positions]));return {positions,triangles:positions.length/9};
}
export function readCarCosmetic(storage,id){
 if(!validId(id))return {accessory:'none'};
 try{const v=JSON.parse(storage.getItem(KEY+id));if(v?.version!==1||!Object.keys(v).every(k=>['version',...keys.slice(0,4),'paintColors','paintSavedAt'].includes(k))||!C.accessories.some(i=>i.id===v.accessory)||keys.slice(1,4).some(k=>k in v&&!C[{finish:'finishes',emblem:'emblems',front:'fronts'}[k]].some(i=>i.id===v[k])))return {accessory:'none'};
 const value={accessory:v.accessory,...Object.fromEntries(keys.slice(1,4).filter(k=>k in v).map(k=>[k,v[k]])),...(validPaint(v.paintColors)&&Number.isSafeInteger(v.paintSavedAt)&&v.paintSavedAt>0?{paintColors:[...v.paintColors],paintSavedAt:v.paintSavedAt}:{})};
 try{const rear=JSON.parse(storage.getItem(REAR_KEY+id));if(rear?.version===1&&Object.keys(rear).every(k=>['version','rear'].includes(k))&&C.rears.some(i=>i.id===rear.rear))value.rear=rear.rear;}catch{}
 const sticker=storage.getItem(STICKER_KEY+id);if(C.stickers.some(i=>i.id===sticker))value.sticker=sticker;
 try{const layout=JSON.parse(storage.getItem(STICKER_LAYOUT_KEY+id));if(layout)value.stickerLayout=normalizeStickerLayout(layout);}catch{}
 try{const extra=normalizeExtraSticker(JSON.parse(storage.getItem(EXTRA_STICKER_KEY+id)));if(extra&&!stickerPositionsConflict({...value,extraSticker:extra}))value.extraSticker=extra;}catch{}
 return value;}catch{return {accessory:'none'};}
}
function write(storage,id,value){try{const json=JSON.stringify({version:1,...value});if(storage.getItem(KEY+id)!==json)storage.setItem(KEY+id,json);return true;}catch{return false;}}
export function saveCarCosmetic(storage,id,accessory,paintColors,now=Date.now()){
 if(!validId(id)||!C.accessories.some(i=>i.id===accessory)||paintColors!==undefined&&(!validPaint(paintColors)||!Number.isSafeInteger(now)||now<=0))return false;
 const prior=readCarCosmetic(storage,id);return write(storage,id,{...Object.fromEntries(Object.entries(prior).filter(([k])=>k!=='rear'&&k!=='sticker'&&k!=='stickerLayout'&&k!=='extraSticker')),accessory,...(paintColors?{paintColors:[...paintColors],paintSavedAt:now}:{})});
}
export function mergeCarVisualPreferences(prior,draft,changed=[]){const value=normalizeCarSelection(prior),selection=normalizeCarSelection(draft);for(const key of changed)if(keys.includes(key)){value[key]=selection[key];if(key==='sticker'){value.stickerLayout=normalizeStickerLayout(selection.stickerLayout);if(selection.extraSticker)value.extraSticker=selection.extraSticker;else delete value.extraSticker;}}return value;}
export function saveCarVisuals(storage,id,selection){
 if(!validId(id)||!validCarSelection(selection)||stickerPositionsConflict(selection))return false;
 const prior=readCarCosmetic(storage,id),value=normalizeCarSelection(selection);if(selection.rear===undefined&&selection.front!=='rearbar')value.rear=normalizeCarSelection(prior).rear;if(selection.sticker===undefined){value.sticker=normalizeCarSelection(prior).sticker;if(prior.extraSticker)value.extraSticker=prior.extraSticker;}let before,beforeRear,beforeSticker;const changed=[];
 try{before=storage.getItem(KEY+id);beforeRear=storage.getItem(REAR_KEY+id);beforeSticker=storage.getItem(STICKER_KEY+id);const legacy={...Object.fromEntries(Object.entries(prior).filter(([k])=>k!=='rear'&&k!=='sticker'&&k!=='stickerLayout'&&k!=='extraSticker')),...Object.fromEntries(keys.slice(0,4).map(k=>[k,value[k]]))};if(!write(storage,id,legacy))return false;changed.push([KEY+id,before]);const rear=JSON.stringify({version:1,rear:value.rear});if(value.rear!=='none'||storage.getItem(REAR_KEY+id)!=null){if(beforeRear!==rear){storage.setItem(REAR_KEY+id,rear);changed.push([REAR_KEY+id,beforeRear]);}}if(value.sticker!==(beforeSticker??'none')){storage.setItem(STICKER_KEY+id,value.sticker);changed.push([STICKER_KEY+id,beforeSticker]);}if(value.stickerLayout){const next=JSON.stringify(value.stickerLayout);const old=storage.getItem(STICKER_LAYOUT_KEY+id);if(old!==next){storage.setItem(STICKER_LAYOUT_KEY+id,next);changed.push([STICKER_LAYOUT_KEY+id,old]);}}const extraKey=EXTRA_STICKER_KEY+id,oldExtra=storage.getItem(extraKey)??null;const nextExtra=value.extraSticker?JSON.stringify(value.extraSticker):null;if(oldExtra!==nextExtra){if(nextExtra===null)storage.removeItem(extraKey);else storage.setItem(extraKey,nextExtra);changed.push([extraKey,oldExtra]);}return true;}
 catch{for(const [key,old] of changed.reverse())try{if(old==null)storage.removeItem?.(key);else storage.setItem(key,old);}catch{}return false;}
}
const workshopRailWidth=(width,height)=>Math.round(height>width?Math.min(360,width*.57):Math.min(448,Math.max(332,width*.20),width*.38));
export function createWorkshopView(cap){
 let original=null,preview=null,offset=null,below=false;
 const reset=()=>{if(preview&&cap.renderer.camera===preview)cap.renderer.setCamera(original);preview=null;original=null;};
 function focus(category){
  const {renderer,chassis}=cap;if(typeof renderer.setCamera!=='function'||!renderer.camera||typeof chassis.localToWorld!=='function')return;
  if(renderer.camera!==preview){if(typeof renderer.camera.clone!=='function')return;original=renderer.camera;preview=original.clone();}
  const angles={finish:[2.8,1.9,3.4],emblem:[1.4,1.9,3.8],sticker:[.4,3.7,3],accessory:[2,2.7,1.4],front:[1.3,1.45,3.9],rear:[1.4,1.4,-3.65],left:[-4,.8,.25],right:[4,.8,.25],under:[.42,-4.2,1.05],'mid-body':[.45,3.8,2.15],'rear-deck':[.65,3.4,-2.8]};
  offset=angles[category];below=category==='under';if(!offset)return;
  renderer.setCamera(preview);framePortrait();
 }
 function framePortrait(){
  if(!preview||cap.renderer.camera!==preview)return;const canvas=cap.renderer.canvas,view=canvas?.ownerDocument?.defaultView;
  const portrait=view?.innerHeight>view?.innerWidth,width=view?.innerWidth||0,height=view?.innerHeight||0;
  const V=preview.position.constructor,targetY=below?-.34:.3,target=cap.chassis.localToWorld(new V(0,targetY,0)),distance=portrait?2.5:1;
  preview.position.copy(cap.chassis.localToWorld(new V(offset[0]*distance,targetY+(offset[1]-targetY)*distance,offset[2]*distance)));
  preview.lookAt(target);preview.updateMatrixWorld();
  preview.zoom=original?.zoom||1;
  if(Number.isFinite(original?.near))preview.near=below?Math.max(original.near,Math.hypot(offset[0],offset[1]-targetY,offset[2])*distance-.20):original.near;
  if(width&&height){const rail=workshopRailWidth(width,height);preview.setViewOffset?.(width,height,Math.round(rail/2+(portrait?width*.02:0)),0,width,height);}
  else preview.clearViewOffset?.();
  preview.updateProjectionMatrix?.();
 }
 return {focus,reset,framePortrait};
}
function chassisFor(car,renderer){const found=[];renderer.scene.traverse(n=>{if(n.matrix===car.getChassisMatrix())found.push(n);});if(found.length!==1)throw Error('Exact native chassis unavailable');return found[0];}
// Restore our clones before native paint changes so native palette updates keep their original materials.
const safe=fn=>{try{return fn();}catch{return null;}};
function appearanceController(cap,getSelection,getDensity,onAppearance){
 let active=null,appearanceKey='',dead=false,pending=false,error=null,frame=0,notifyEpoch=0;const car=cap.car,own=Object.getOwnPropertyDescriptor(car,'setCarStyle'),original=car.setCarStyle;
 const clear=()=>{notifyEpoch++;if(frame)cap.renderer.canvas?.ownerDocument?.defaultView?.cancelAnimationFrame(frame);frame=0;active?.clear();active=null;appearanceKey='';};
 const refresh=()=>{
   if(dead)return false;
   if(cap.isReplayCurrent&&!safe(cap.isReplayCurrent)){clear();return false;}
   const selection=getSelection(),quality=getDensity(),key=JSON.stringify([selection,quality]);if(active&&key===appearanceKey)return true;try{active??=createCarAppearanceLayers(cap);active.update(selection,quality);appearanceKey=key;error=null;const view=cap.renderer.canvas?.ownerDocument?.defaultView;if(typeof onAppearance==='function'&&view){const epoch=notifyEpoch;frame=view.requestAnimationFrame(()=>{frame=view.requestAnimationFrame(()=>{frame=0;if(!dead&&epoch===notifyEpoch)try{onAppearance({car:cap.car,selection:{...getSelection()}});}catch{}});});}return true;}catch(e){clear();error=e.message;return false;}};
 const schedule=()=>{if(pending||dead)return;pending=true;queueMicrotask(()=>{pending=false;if(!dead)refresh();});};
 function wrapped(...args){clear();try{return original.apply(this,args);}finally{schedule();}}
 car.setCarStyle=wrapped;
 const lost=()=>clear(),restored=()=>refresh();cap.renderer.canvas?.addEventListener('webglcontextlost',lost);cap.renderer.canvas?.addEventListener('webglcontextrestored',restored);
 return {refresh,inspect:()=>({...(active?.inspect()||{}),error}),dispose(){if(dead)return;dead=true;clear();if(car.setCarStyle===wrapped){if(own)Object.defineProperty(car,'setCarStyle',own);else delete car.setCarStyle;}cap.renderer.canvas?.removeEventListener('webglcontextlost',lost);cap.renderer.canvas?.removeEventListener('webglcontextrestored',restored);}};
}
const thumbnailCache=new Map();
export function meshThumbnail(document,category,id,tier){
 const key=[category,id,tier].join(':');if(thumbnailCache.has(key))return thumbnailCache.get(key);
 const canvas=document.createElement('canvas');canvas.width=240;canvas.height=156;const ctx=canvas.getContext('2d');if(!ctx)return '';
 const parts=carAttachmentParts(category==='rear'?'front':category,id,'medium',tier),triangles=[];
 const project=(x,y,z)=>[x*.82-z*.57,-y*.89-x*.26-z*.38,-x*.5073+y*.4598-z*.7298];
 for(const {positions,color} of parts)for(let i=0;i<positions.length;i+=9){
  const a=positions.slice(i,i+3),b=positions.slice(i+3,i+6),c=positions.slice(i+6,i+9),u=b.map((v,k)=>v-a[k]),v=c.map((x,k)=>x-a[k]),normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],len=Math.hypot(...normal)||1;
  if(normal[0]*-.5073+normal[1]*.4598+normal[2]*-.7298<=0)continue;
  const highlight=.61+.38*Math.max(0,(normal[0]*-.27+normal[1]*.87+normal[2]*.41)/len);
  const points=[a,b,c].map(point=>project(...point));triangles.push({points,depth:points.reduce((n,x)=>n+x[2],0),fill:'rgb('+[16,8,0].map(n=>Math.round(((color>>n)&255)*highlight+12)).join(',')+')'});
 }
 if(!triangles.length)return '';
 const points=triangles.flatMap(t=>t.points),bounds=[0,1].map(i=>{const axis=points.map(p=>p[i]);return [Math.min(...axis),Math.max(...axis)];}),scale=Math.min(192/Math.max(.03,bounds[0][1]-bounds[0][0]),114/Math.max(.03,bounds[1][1]-bounds[1][0]));
 const screen=(n,i)=>n*scale+(i===0?120:78)-(bounds[i][0]+bounds[i][1])*scale/2;
 const gradient=ctx.createLinearGradient(0,0,0,156);gradient.addColorStop(0,'#2e4673');gradient.addColorStop(1,'#101c3c');ctx.fillStyle=gradient;ctx.fillRect(0,0,240,156);
 ctx.strokeStyle='#405980';ctx.beginPath();ctx.moveTo(20,132);ctx.lineTo(220,132);ctx.stroke();
 for(const triangle of triangles.sort((a,b)=>a.depth-b.depth)){ctx.beginPath();triangle.points.forEach(([x,y],i)=>i?ctx.lineTo(screen(x,0),screen(y,1)):ctx.moveTo(screen(x,0),screen(y,1)));ctx.closePath();ctx.fillStyle=ctx.strokeStyle=triangle.fill;ctx.fill();ctx.lineWidth=.65;ctx.stroke();}
 const src=canvas.toDataURL();thumbnailCache.set(key,src);return src;
}
const surfaceArt={center:'M13 8h6v6h-6z','mid-body':'M12 14h8v7h-8z','rear-deck':'M11 21h10v4H11z',left:'M6 10h4v12H6z',right:'M22 10h4v12h-4z',front:'M11 4h10v5H11z',rear:'M10 24h12v4H10z',under:'M11 9h10v14H11z'};
function placementArt(id){return '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none"><path fill="#263a64" stroke="#95acd1" stroke-width="1.4" d="M13 4h6l3 7v11l2 3v3H8v-3l2-3V11Z"/><path fill="#95acd1" d="M5 8h4v7H5zm18 0h4v7h-4zM5 21h4v7H5zm18 0h4v7h-4z"/><path fill="'+(id==='under'?'#ffce89':'#80eeff')+'" d="'+surfaceArt[id]+'"/></svg>';}
const stickerView=position=>['left','right','front','rear','under','mid-body','rear-deck'].includes(position)?position:'sticker';
const meshCategories=new Set(['emblem','accessory','front','rear']);
const workshopGlyphs={
 original:'<path fill="#506786" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path d="m10 12 7 4 10-1m-10 1-4 7"/>',
 matte:'<path fill="#364960" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#bdcbe1" d="M10 18h.01m4-4h.01m4 6h.01m4-5h.01"/>',
 'ceramic-sheen':'<path fill="#586e89" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#f5eed8" stroke-width="2" d="m8 19 15-8m-12 10 8-4"/>',
 glasscoat:'<path fill="#365d71" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#b9faff" d="m7 20 17-8m-13 10 14-7"/>',
 polished:'<path fill="#6988ad" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#effcff" d="m9 19 13-8m-8 12 11-8M6 8h6m-3-3v6"/>',
 satin:'<path fill="#527caa" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#a9cee8" d="m9 18 12-7m-9 10 13-8"/>',
 metallic:'<path fill="#56677b" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#d5e0e9" d="m8 18 10-6m-6 9 13-8m-10 10 8-5"/>',
 neon:'<path fill="#174e60" stroke="#51e9ff" d="M5 21l5-9 10-4 7 7-4 8H8Z"/><path stroke="#cbffff" d="m11 17 6-3-1 4 5-2"/><path stroke="#51e9ff" d="M5 7l2 3m19-4-2 3M4 26l3-1"/>',
 chevron:'<path fill="#7ac8ed" d="M6 10l10 6 10-6v6l-10 7-10-7Z"/>',diamond:'<path fill="#9be4f6" d="m16 5 10 11-10 11L6 16Z"/><path d="m16 5-3 11 3 11m-10-11h20"/>',
 crest:'<path fill="#536d9d" d="M7 6h18v12l-9 8-9-8Z"/><path d="m10 18 6-8 6 8m-10-2h8"/>','grid-mark':'<path fill="#18334f" d="M6 6h20v20H6Z"/><path fill="#bff5ff" stroke="none" d="M9 9h7v7H9zm7 7h7v7h-7z"/>',
 splitter:'<path fill="#546a87" d="M5 18l4-7h14l4 7v4H5Z"/><path d="M3 24h26v-4H3Zm8-6h10"/>',lamps:'<path fill="#536781" d="M4 19h24v4H4Z"/><circle fill="#ffe29a" cx="9" cy="15" r="4"/><circle fill="#ffe29a" cx="23" cy="15" r="4"/>',
 'tow-plate':'<path fill="#5b738e" d="M6 10h20v12H6Z"/><path stroke="#ffa776" d="M12 22v3a4 4 0 008 0v-3"/>',
 rearbar:'<path fill="#10223d" d="M4 11h24v11H4Z"/><path stroke="#7df5ff" stroke-width="4" d="M8 16h16"/>','fog-lamp':'<path fill="#10223d" d="M8 9h16v15H8Z"/><path fill="#f07663" stroke="#ffba9d" d="M12 13h8v7h-8Z"/>',
 fin:'<path fill="#587da7" d="M5 25h22L12 6Z"/>',beacon:'<path fill="#e39a45" d="M7 25h18M10 23V12a6 6 0 0112 0v11Z"/><path d="M16 2v3M3 11l4 2m18 0 4-2"/>',
 crown:'<path fill="#ad8440" stroke="#ffe3a0" d="M5 10l6 6 5-10 5 10 6-6-3 15H8Z"/>',aerial:'<path d="M9 26h14M16 26V8m-5-2a7 7 0 0110 0"/><circle cx="16" cy="7" r="2" fill="#9bdcf1"/>',
 roofbox:'<path fill="#496184" d="M4 17l5-7h14l5 7v5H4Z"/><path d="M4 18h24m-17 4v3m10-3v3"/>',halo:'<path stroke="#77f1ff" d="M6 23l3-13h14l3 13Z"/><path d="M11 20h10"/>','roof-vent':'<path fill="#4d607d" d="M5 23l4-13h14l4 13Z"/><path d="M11 14h10m-11 4h12"/>',
};
export function workshopOptionArt(category,id,number){const shape=id==='none'?'<path d="M8 8l16 16M24 8L8 24"/>':category==='sticker'?carStickerIcon(id,number):workshopGlyphs[id]||'';
 return '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">'+shape+'</svg>';}
export function installCarCosmetics({window,getAccountId,getDensity=()=> 'low',canEquip,onAppearance,onSaved}={}){
 if(!window?.document||typeof getAccountId!=='function')throw TypeError('Native car host required');if(window.__polytrackCarCosmetics)return window.__polytrackCarCosmetics;
 const document=window.document,garages=new Map(),cars=new Map();let disposed=false,requestedUntil=0,policy=canEquip,storage;try{storage=window.localStorage;}catch{}
 const density=()=>['medium','high'].includes(safe(getDensity))?safe(getDensity):'low';
 const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('./car-cosmetics.css'+new URL(import.meta.url).search,import.meta.url).href;document.head.append(link);
 function close(owner){const s=garages.get(owner);if(!s)return;garages.delete(owner);s.dead=true;s.epoch++;s.observer.disconnect();s.layoutCleanup?.();s.controller.dispose();s.camera.reset();s.nativeTab?.classList.add('selected');s.cap.root.classList.remove('car-workshop-active');s.launcher.remove();s.panel.remove();}
 function persistSelection(s){const value=mergeCarVisualPreferences(readCarCosmetic(storage,s.accountId),s.selection,s.touchedKeys);const saved=saveCarVisuals(storage,s.accountId,value);if(saved){
   s.touchedKeys.clear();
   thumbnailSaved=null;
   if(typeof onSaved==='function'){
    const save=(s.publishAttempt||0)+1;s.publishAttempt=save;
    const update=(shared,note)=>{if(s.dead||s.publishAttempt!==save)return;if(!shared&&!s.touchedKeys.size)s.use.disabled=false;s.status.textContent=shared?'Workshop saved. Shared after the next snapshot.':'Workshop saved on this device. '+(note||'Save again when online to share.');};
    Promise.resolve().then(()=>onSaved(s.accountId,value))
      .then(shared=>update(shared),error=>update(false,error?.name==='Error'&&/^(Sign in to share|The server could not confirm|This sign-in is not linked|The profile changed|Sharing )/.test(error.message)?error.message:''));
   }
  }return saved;}
 function updateSavedState(s){const dirty=JSON.stringify(normalizeCarSelection(s.selection))!==JSON.stringify(normalizeCarSelection(s.savedSelection));s.panel.dataset.dirty=String(dirty);s.panel.querySelector('[data-save-state]').textContent=dirty?'Unsaved workshop style':'Saved on this device';return dirty;}
 function stickerDraft(s){
  if(!s.secondSticker)return {id:s.selection.sticker,layout:normalizeStickerLayout(s.selection.stickerLayout)};
  return s.selection.extraSticker||{id:'none',layout:{position:normalizeStickerLayout(s.selection.stickerLayout).position==='right'?'left':'right',size:'standard'}};
 }
 const optionId=(s,category)=>category==='sticker'?stickerDraft(s).id:s.selection[category];
 const describeLock=item=>item.label+': '+item.reason.replace(/[.]+$/,'')+'.';
 function selectedFeedback(s){
  const category=s.activeCategory||'finish';
  const item=carItemFeedback({category,id:optionId(s,category)},s.accountId,policy);
  const blocked=[...s.touchedKeys].map(k=>carItemFeedback({category:k,id:s.selection[k]},s.accountId,policy)).filter(info=>!info.allowed);
  const extra=normalizeExtraSticker(s.selection.extraSticker);
  if(extra&&s.touchedKeys.has('sticker')){
   const info=carItemFeedback({category:'sticker',id:extra.id},s.accountId,policy);
   if(!info.allowed)blocked.push(info);
  }
  const preview=item.allowed?'':describeLock(item)+' Preview only.';
  const otherLocks=[...new Set(blocked.filter(info=>item.allowed||info.label!==item.label||info.reason!==item.reason).map(describeLock))];
  const message=stickerPositionsConflict(normalizeCarSelection(s.selection))?'Choose a different spot for the second sticker.':otherLocks.length?'Cannot save: '+otherLocks.join(' '):'';
  // Do not reset a reader's place or re-announce unchanged feedback on a visual refresh.
  if(s.itemStatus.textContent===preview&&s.status.textContent===message)return;
  s.itemStatus.textContent=preview;
  s.status.textContent=message;
  s.status.parentElement.scrollTop=0;
 }
 const overallRank=(id,equip=policy)=>safe(()=>equip?.overallRank?.(id));
 const decorateRank=(selection,id,equip=policy)=>{if(selection.sticker==='rank-number'||selection.extraSticker?.id==='rank-number'){const rank=overallRank(id,equip);if(Number.isSafeInteger(rank)&&rank>0)selection.overallRank=rank;}return selection;};
 const podiumTier=(id,equip=policy)=>safe(()=>equip?.podiumTier?.(id));
 function authorizedStyle(value,id,equip=policy){const selection=authorizeCarSelection(value,id,equip);if(selection.accessory==='crown')selection.crownTier=podiumTier(id,equip)||'gold';return decorateRank(selection,id,equip);}
 function renderSelection(s){const allowed=authorizedStyle(s.selection,s.accountId);for(const key of s.touchedKeys)allowed[key]=s.selection[key];if(s.selection.stickerLayout)allowed.stickerLayout=s.selection.stickerLayout;if(s.touchedKeys.has('sticker'))allowed.extraSticker=normalizeExtraSticker(s.selection.extraSticker)||undefined;if(allowed.accessory==='crown')allowed.crownTier=podiumTier(s.accountId)||'gold';return decorateRank(allowed,s.accountId);}
 function refresh(s){const ok=s.controller.refresh();for(const select of s.panel.querySelectorAll('select[data-category]'))select.value=optionId(s,select.dataset.category);const sticker=stickerDraft(s),layout=sticker.layout;const rank=overallRank(s.accountId),number=normalizeRaceNumber(layout.number),numberEditor=s.panel.querySelector('[data-number-editor]'),numberInput=numberEditor.querySelector('input');numberEditor.hidden=sticker.id!=='race-number';const rankNote=s.panel.querySelector('[data-rank-note]');rankNote.hidden=sticker.id!=='rank-number';rankNote.textContent=rank?'Total RP rank #'+rank.toLocaleString()+' · Published standings':'No published Total RP rank yet';if(numberEditor.hidden||numberInput!==document.activeElement||numberInput.value!=='')numberInput.value=String(number);for(const tab of s.panel.querySelectorAll('[data-sticker-slot]')){const second=tab.dataset.stickerSlot==='2',id=second?s.selection.extraSticker?.id:s.selection.sticker;tab.setAttribute('aria-pressed',String(second===!!s.secondSticker));const caption=tab.querySelector('small'),label=C.stickers.find(item=>item.id===id&&id!=='none')?.label||'Empty';const number=id==='race-number'?normalizeRaceNumber((second?s.selection.extraSticker?.layout:s.selection.stickerLayout)?.number):null;if(number!==null){const captionText='#'+number;if(caption.textContent!==captionText)caption.textContent=captionText;continue;}if(caption.textContent!==label)caption.textContent=label;}for(const el of s.panel.querySelectorAll('[data-sticker-layout]')){el.value=layout[el.dataset.stickerLayout];el.disabled=sticker.id==='none';}for(const el of s.panel.querySelectorAll('[data-workshop-option]')){const {optionCategory:category,workshopOption:id}=el.dataset;if(id==='race-number'||id==='rank-number'){const shown=id==='rank-number'?rank:number;if(el.dataset.number!==String(shown)){el.querySelector('svg').outerHTML=workshopOptionArt(category,id,shown);el.dataset.number=shown;}}if(id==='crown'){const tier=podiumTier(s.accountId)||'';el.dataset.tier=tier;el.querySelector('span').textContent=tier?tier[0].toUpperCase()+tier.slice(1)+' podium crown':'Podium crown';}const info=carItemFeedback({category,id},s.accountId,policy);el.dataset.locked=String(!info.allowed);el.setAttribute('aria-pressed',String(optionId(s,category)===id));const caption=el.querySelector('small');caption.hidden=info.allowed;const offer=workshopStickerOffer({category,id});caption.textContent=info.allowed?'':offer?'Buy for '+offer.price+' coins':info.requirement?.label||'Locked';el.title=offer&&!info.allowed?'Preview here. Buy for '+offer.price+' Style Coins in Style Shop.':info.reason;}s.renderThumbnails?.();for(const button of s.panel.querySelectorAll('[data-layout-key]')){button.disabled=sticker.id==='none';button.setAttribute('aria-pressed',String(layout[button.dataset.layoutKey]===button.dataset.layoutValue));}const dirty=updateSavedState(s);s.use.disabled=!s.accountId||!ok||!carChangedSelectionAllowed(s.selection,s.touchedKeys,s.accountId,policy)||!dirty;selectedFeedback(s);return ok;}
 async function identify(s){
  const token=safe(s.cap.getProfileToken);if(typeof token!=='string'||!token||token.length>4096)return;if(s.token===token)return;s.token=token;const epoch=++s.epoch;s.accountId=null;s.secondSticker=false;s.undo.length=0;s.touchedKeys.clear();s.use.disabled=true;
  const digest=await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));if(s.dead||s.epoch!==epoch||safe(s.cap.getProfileToken)!==token)return;
  s.accountId=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');s.selection=normalizeCarSelection(readCarCosmetic(storage,s.accountId));s.savedSelection={...s.selection};refresh(s);
 }
 function open(capability){
  if(disposed||!capability?.owner||!capability.root?.isConnected||typeof capability.getProfileToken!=='function'||typeof capability.getDraft!=='function'||typeof capability.setDraft!=='function')return;
  const nativePanel=capability.root.querySelector('.customization-panel-ui'),bar=nativePanel?.querySelector(':scope > .tab-bar');if(!bar)return;
  for(const owner of [...garages.keys()])close(owner);const cap={...capability,chassis:chassisFor(capability.car,capability.renderer)};
  const panel=document.createElement('div');panel.className='panel options-panel car-cosmetic-workshop';panel.hidden=true;panel.setAttribute('aria-label','Car appearance workshop');panel.innerHTML='<header><h2>Car workshop</h2><button type="button" data-close aria-label="Close car workshop">'+workshopOptionArt('workshop','none')+'</button></header><nav data-categories role="tablist" aria-label="Workshop category"></nav><div data-choices></div><footer><div role="status" aria-live="polite" aria-label="Workshop availability and save status"><p data-item-status></p><p data-workshop-message></p></div><output data-save-state aria-live="polite">Select a profile</output><button type="button" data-use>Save style</button></footer>';
  const launcher=document.createElement('button');launcher.type='button';launcher.className='button car-workshop-launcher';launcher.setAttribute('aria-label','Open car workshop');launcher.innerHTML='Workshop <svg class="button-icon" viewBox="0 0 40 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 23V14l6-8h20l6 8v9H4ZM4 15h32M12 6l-2 9m18-9 2 9M9 23v5m22-5v5M8 19h5m14 0h5"/></svg>';
  panel.id='car-workshop-panel';launcher.setAttribute('aria-controls',panel.id);nativePanel.append(panel);bar.append(launcher);const hadTabClass=bar.classList.contains('car-workshop-tabs');bar.classList.add('car-workshop-tabs');const s={cap,panel,launcher,status:panel.querySelector('[data-workshop-message]'),itemStatus:panel.querySelector('[data-item-status]'),activeCategory:'sticker',use:panel.querySelector('[data-use]'),selection:{...C.defaults},savedSelection:{...C.defaults},touchedKeys:new Set(),accountId:null,token:null,epoch:0,dead:false,expanded:Date.now()<requestedUntil,undo:[]};requestedUntil=0;
  s.camera=createWorkshopView(cap);s.controller=appearanceController(cap,()=>renderSelection(s),density,onAppearance);garages.set(cap.owner,s);
  const positionPanel=()=>{if(s.dead||panel.hidden)return;const slot=nativePanel.getBoundingClientRect(),barBox=bar.getBoundingClientRect(),scale=bar.offsetWidth?barBox.width/bar.offsetWidth:1;if(!scale||!barBox.height)return;const width=workshopRailWidth(slot.width,slot.height),height=barBox.top-slot.top-64*scale;panel.style.setProperty('--workshop-width',Math.round(width)+'px');panel.style.setProperty('--workshop-height',Math.max(1,height)+'px');panel.style.setProperty('--workshop-scale',String(1/scale));};
  const releaseView=()=>s.camera.reset();cap.renderer.canvas?.addEventListener('pointerdown',releaseView);
  const switchNative=e=>{if(s.expanded&&e.target.closest?.('button')!==launcher&&e.target.closest?.('button')){s.expanded=false;visible();}};bar.addEventListener('click',switchNative,true);
  const feedback=s.status.parentElement;
  const feedbackObserver=new window.ResizeObserver(()=>{
   if(feedback.clientHeight>1&&feedback.scrollHeight>feedback.clientHeight)feedback.tabIndex=0;
   else feedback.removeAttribute('tabindex');
  });
  for(const element of [feedback,s.itemStatus,s.status])feedbackObserver.observe(element);
  const resizeObserver=new window.ResizeObserver(positionPanel);resizeObserver.observe(bar);resizeObserver.observe(nativePanel);const resize=()=>{positionPanel();s.camera.framePortrait();};window.addEventListener('resize',resize);bar.addEventListener('scroll',positionPanel);s.layoutCleanup=()=>{cap.renderer.canvas?.removeEventListener('pointerdown',releaseView);resizeObserver.disconnect();feedbackObserver.disconnect();bar.removeEventListener('click',switchNative,true);document.removeEventListener('keydown',escape,true);window.removeEventListener('resize',resize);bar.removeEventListener('scroll',positionPanel);if(!hadTabClass)bar.classList.remove('car-workshop-tabs');};
  const visible=()=>{const dialog=[...document.querySelectorAll('.profile-settings-ui button')].some(b=>b.getBoundingClientRect().width>0);const hidden=!cap.root.isConnected||cap.root.classList.contains('hidden')||window.getComputedStyle(cap.root).display==='none'||dialog;const show=!hidden&&s.expanded;if(show!==!panel.hidden){if(show){s.nativeTab=bar.querySelector('.button.selected:not(.car-workshop-launcher)');s.nativeTab?.classList.remove('selected');}else{s.nativeTab?.classList.add('selected');s.nativeTab=null;s.camera.reset();}panel.hidden=!show;cap.root.classList.toggle('car-workshop-active',show);launcher.classList.toggle('selected',show);}launcher.hidden=hidden;launcher.setAttribute('aria-expanded',String(show));positionPanel();};
  launcher.addEventListener('click',()=>{s.expanded=!s.expanded;visible();if(s.expanded)s.camera.focus(s.activeCategory==='sticker'?stickerView(stickerDraft(s).layout.position):s.activeCategory);});panel.querySelector('[data-close]').onclick=()=>{s.expanded=false;visible();launcher.focus();};const escape=e=>{if(e.key!=='Escape'||panel.hidden)return;e.preventDefault();e.stopImmediatePropagation();s.expanded=false;visible();launcher.focus();};document.addEventListener('keydown',escape,true);
  s.observer=new window.MutationObserver(visible);s.observer.observe(cap.root,{attributes:true,attributeFilter:['class','style']});s.observer.observe(document.body,{childList:true});visible();
  const categories=[['sticker','stickers','Body stickers','Stickers'],['finish','finishes','Paint finish','Finish'],['emblem','emblems','Nose emblem','Emblem'],['accessory','accessories','Roof accessory','Roof'],['front','fronts','Front accessory','Front'],['rear','rears','Rear accessory','Rear']];
  function renderThumbnails(state){const category=state.activeCategory;if(!meshCategories.has(category))return;for(const tile of panel.querySelectorAll('[data-option-category='+category+']')){const id=tile.dataset.workshopOption;if(id==='none')continue;const tier=id==='crown'?podiumTier(state.accountId)||'gold':'';const image=tile.querySelector('img');if(image.dataset.variant===tier)continue;image.src=meshThumbnail(document,category,id,tier);image.dataset.variant=tier;}}
  s.renderThumbnails=()=>renderThumbnails(s);
  const chooseCategory=category=>{s.activeCategory=category;for(const f of panel.querySelectorAll('fieldset'))f.hidden=f.dataset.carCategory!==category;for(const tab of panel.querySelectorAll('[data-category-tab]')){const selected=tab.dataset.categoryTab===category;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;}panel.querySelector('[data-choices]').scrollTop=0;renderThumbnails(s);selectedFeedback(s);positionPanel();if(!panel.hidden)s.camera.focus(category==='sticker'?stickerView(stickerDraft(s).layout.position):category);};
  for(const [category,list,title,short]of categories){
   const tab=document.createElement('button');tab.type='button';tab.dataset.categoryTab=category;tab.setAttribute('role','tab');tab.id='car-workshop-tab-'+category;tab.textContent=short;tab.onclick=()=>chooseCategory(category);tab.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const index=categories.findIndex(c=>c[0]===category),next=event.key==='Home'?0:event.key==='End'?categories.length-1:(index+(event.key==='ArrowRight'?1:-1)+categories.length)%categories.length;chooseCategory(categories[next][0]);panel.querySelector('[data-category-tab='+categories[next][0]+']').focus();};panel.querySelector('[data-categories]').append(tab);
   const field=document.createElement('fieldset'),legend=document.createElement('legend'),row=document.createElement('div'),select=document.createElement('select'),preview=document.createElement('div');field.dataset.carCategory=category;field.setAttribute('role','tabpanel');field.setAttribute('aria-labelledby',tab.id);field.id='car-workshop-panel-'+category;tab.setAttribute('aria-controls',field.id);legend.textContent=title;select.dataset.category=category;select.setAttribute('aria-label',title);preview.dataset.choicePreview='';preview.setAttribute('aria-hidden','true');row.className='car-workshop-choice';row.hidden=true;row.append(preview,select);field.append(legend,row);panel.querySelector('[data-choices]').append(field);
   for(const item of C[list].filter(item=>category!=='front'||item.id!=='rearbar')){const option=document.createElement('option');option.value=item.id;option.textContent=item.label;select.append(option);}
   select.onchange=()=>{const id=select.value;if(id===optionId(s,category)||!C[list].some(item=>item.id===id))return;s.touchedKeys.add(category);s.undo.push({...s.selection});if(s.undo.length>40)s.undo.shift();s.selection=category==='sticker'&&s.secondSticker?{...s.selection,extraSticker:{...stickerDraft(s),id}}:{...s.selection,[category]:id};const ok=refresh(s);if(!ok)s.status.textContent='This native surface is unsupported. Other draft choices are kept.';};
   const grid=document.createElement('div');grid.className='car-workshop-swatches';field.append(grid);for(const option of select.options){const tile=document.createElement('button');tile.type='button';tile.dataset.workshopOption=option.value;tile.dataset.optionCategory=category;tile.innerHTML=(meshCategories.has(category)&&option.value!=='none'?'<img class="car-workshop-mesh" alt="" decoding="async">':workshopOptionArt(category,option.value))+'<span></span><small></small>';tile.querySelector('span').textContent=option.textContent;tile.onclick=()=>{select.value=option.value;select.onchange();tile.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});};grid.append(tile);}
   if(category==='sticker'){
   const slots=document.createElement('div');slots.className='car-sticker-slots';slots.setAttribute('role','group');slots.setAttribute('aria-label','Sticker slot');for(const number of ['1','2']){const button=document.createElement('button');button.type='button';button.dataset.stickerSlot=number;button.append('Sticker '+number,document.createElement('small'));button.onclick=()=>{s.secondSticker=number==='2';refresh(s);};slots.append(button);}field.prepend(slots);
   const numberEditor=document.createElement('label'),number=document.createElement('input');numberEditor.dataset.numberEditor='';numberEditor.hidden=true;numberEditor.append('Race number',number);number.type='text';number.inputMode='numeric';number.maxLength=2;number.autocomplete='off';number.setAttribute('aria-label','Race number, 0 to 99');number.oninput=()=>{if(!/^\d{1,2}$/.test(number.value))return;const layout={...stickerDraft(s).layout,number:Number(number.value)};if(layout.number===stickerDraft(s).layout.number)return;s.touchedKeys.add('sticker');s.undo.push({...s.selection});if(s.undo.length>40)s.undo.shift();s.selection=s.secondSticker?{...s.selection,extraSticker:{...stickerDraft(s),layout}}:{...s.selection,stickerLayout:layout};refresh(s);};number.onblur=()=>{number.value=String(normalizeRaceNumber(stickerDraft(s).layout.number));};field.insertBefore(numberEditor,grid);const rankNote=document.createElement('p');rankNote.dataset.rankNote='';rankNote.hidden=true;field.insertBefore(rankNote,grid);
   const controls=document.createElement('div');controls.className='car-sticker-layout';field.insertBefore(controls,numberEditor);for(const [key,label,choices] of [['position','Placement',STICKER_POSITIONS],['size','Size',{small:'Small',standard:'Standard',large:'Large'}]]){const group=document.createElement('label'),picker=document.createElement('select');group.textContent=label;picker.dataset.stickerLayout=key;for(const [value,text] of Object.entries(choices)){const option=document.createElement('option');option.value=value;option.textContent=text;picker.append(option);}group.append(picker);controls.append(group);picker.onchange=()=>{s.touchedKeys.add('sticker');s.undo.push({...s.selection});if(s.undo.length>40)s.undo.shift();const layout={...stickerDraft(s).layout,[key]:picker.value};s.selection=s.secondSticker?{...s.selection,extraSticker:{...stickerDraft(s),layout}}:{...s.selection,stickerLayout:layout};refresh(s);if(key==='position')s.camera.focus(stickerView(layout.position));};picker.hidden=true;const buttons=document.createElement('div');buttons.className='car-sticker-buttons '+key;buttons.setAttribute('role','group');buttons.setAttribute('aria-label',label);controls.append(buttons);for(const [value,text] of Object.entries(choices)){const button=document.createElement('button');button.type='button';button.dataset.layoutKey=key;button.dataset.layoutValue=value;if(key==='position'&&!Object.hasOwn(STICKER_SURFACES,value))continue;if(key==='position'){button.innerHTML=placementArt(value);button.append(text);}else button.textContent=text;button.setAttribute('aria-label',text);button.onclick=()=>{if(picker.value===value){if(key==='position')s.camera.focus(stickerView(value));return;}picker.value=value;picker.onchange();};buttons.append(button);}}}
  }
  chooseCategory('sticker');
  s.use.onclick=()=>{if(s.dead||!s.accountId||safe(cap.getProfileToken)!==s.token||!carChangedSelectionAllowed(s.selection,s.touchedKeys,s.accountId,policy)){selectedFeedback(s);return;}const saved=persistSelection(s);if(saved){s.savedSelection={...s.selection};updateSavedState(s);s.use.disabled=true;}s.status.textContent=saved?'Workshop style saved on this device. Paint colors use Garage Save.':'Could not save. Previous saved choice is unchanged.';};
  void identify(s).catch(()=>{s.status.textContent='Local profile unavailable. Nothing saved.';});
 }
 function carDisposed(car){const r=cars.get(car);if(r){cars.delete(car);r.controller.dispose();}}
 function created(cap){
  if(disposed||(cap?.controlled!==true&&!cap?.replayOwner)||!cap.car||!cap.chassis)return;
  carDisposed(cap.car);
  const owner=cap.controlled===true?cap.getDriverId:getAccountId;
  const id=safe(owner),remote=!!cap.replayOwner&&cap.replayOwner!==id;
  if((remote&&[...cars.values()].filter(row=>row.remote).length>=10)||(!remote&&(!validId(id)||[...cars.values()].filter(row=>!row.remote).length>=4)))return;
  // Only the ranked replay bridge supplies a published selection. Never read local
  // saved choices or replace recorded native paint for an opponent.
  const published=cap.replayOwner&&!cap.recordedAppearance?cap.publishedReplayStyle:null;
  const selection=published?workshopThumbnailSelection(published?.wire,published?.context):null;
  if((remote||published)&&!selection)return;
  if(cap.replayOwner&&!remote&&!selection&&!cap.recordedAppearance){const current=safe(cap.getReplayStyle);if(current)cap.car.setCarStyle(current);}
  const saved=remote?null:readCarCosmetic(storage,id);
  const equip=cap.controlled===true&&policy?.forDriver?policy.forDriver(owner):policy;
  const state={owner,equip,selection:selection??cap.recordedAppearance??authorizedStyle(saved,id,equip),
    recorded:!remote&&Boolean(cap.recordedAppearance||selection),controlled:cap.controlled===true};
  const controller=appearanceController(cap,()=>state.selection,density,onAppearance);
  if(!controller.refresh()){controller.dispose();return;}
  cars.set(cap.car,Object.assign(state,{id,saved,controller,remote}));
 }
 function refreshEntitlements(){
  for(const s of garages.values())refresh(s);
  const viewer=safe(getAccountId);
  for(const [car,r] of cars){
    if(r.id!==(r.controlled?safe(r.owner):viewer)){carDisposed(car);continue;}
    if(!r.remote&&!r.recorded)r.selection=authorizedStyle(r.saved,r.id,r.equip);
    r.controller.refresh();
  }
 }
 let lastDensity=density();const qualityObserver=new window.MutationObserver(()=>{const next=density();if(next===lastDensity)return;lastDensity=next;for(const s of garages.values())refresh(s);for(const r of cars.values())r.controller.refresh();});qualityObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
 const undo=e=>{if(!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey||e.key.toLowerCase()!=='z'||e.target?.closest?.('input,textarea,[contenteditable=true]'))return;const s=[...garages.values()].find(s=>s.expanded&&s.undo.length);if(!s)return;e.preventDefault();e.stopImmediatePropagation();s.selection=s.undo.pop();refresh(s);s.status.textContent='Preview undone. Saved selection is unchanged.';};document.addEventListener('keydown',undo,true);
 const guard=fn=>(...args)=>{try{return fn(...args);}catch{return false;}};
 let thumbnailSaved=null;
 const savedThumbnail=id=>{
  if(!validId(id)||id!==safe(getAccountId))return null;
  if(thumbnailSaved?.id!==id){
   let wire=null;
   if(safe(()=>storage.getItem(KEY+id))!=null)wire=encodeWorkshopStyle(readCarCosmetic(storage,id));
   thumbnailSaved={id,wire};
  }
  return thumbnailSaved.wire===null?null:{wire:thumbnailSaved.wire,tier:podiumTier(id),rank:policy?.overallRank?.(id)};
 };
 const api=Object.freeze({savedThumbnail,requestOpen:()=>{requestedUntil=Date.now()+5000;},open:guard(open),close:guard(close),created:guard(created),carDisposed:guard(carDisposed),captureFinishedAppearance:car=>{
  const entry=cars.get(car);
  return entry?.controlled&&entry.id===safe(entry.owner)?
    {accountId:entry.id,selection:structuredClone(entry.selection)}:null;
 },tick:guard(owner=>{const s=garages.get(owner);if(s&&safe(s.cap.getProfileToken)!==s.token)void identify(s);}),saved:guard(owner=>{const s=garages.get(owner);if(!s?.accountId||safe(s.cap.getProfileToken)!==s.token)return;const p=s.cap.getDraft();if(carChangedSelectionAllowed(s.selection,s.touchedKeys,s.accountId,policy)&&persistSelection(s)){s.savedSelection={...s.selection};updateSavedState(s);s.use.disabled=true;}return saveCarCosmetic(storage,s.accountId,readCarCosmetic(storage,s.accountId).accessory,[p.primaryHex,p.secondaryHex,p.frameHex,p.rimsHex]);}),accountChanged:guard(()=>{thumbnailSaved=null;for(const car of [...cars.keys()])carDisposed(car);}),refreshEntitlements:guard(refreshEntitlements),setEquipPolicy:guard(fn=>{if(fn!==undefined&&typeof fn!=='function')return false;policy=fn;for(const s of garages.values())refresh(s);for(const car of [...cars.keys()])carDisposed(car);return true;}),inspect:()=>({garages:[...garages.values()].map(s=>({...s.controller.inspect(),draft:{...s.selection}})),cars:[...cars.values()].map(r=>r.controller.inspect())}),stats:()=>({garageViews:garages.size,garageAccessories:[...garages.values()].filter(s=>s.selection.accessory!=='none').length,controlledCars:cars.size,controlledAccessories:[...cars.values()].filter(r=>r.selection.accessory!=='none').length}),dispose(){if(disposed)return;disposed=true;qualityObserver.disconnect();document.removeEventListener('keydown',undo,true);for(const owner of [...garages.keys()])close(owner);for(const car of [...cars.keys()])carDisposed(car);link.remove();if(window.__polytrackCarCosmetics===api)delete window.__polytrackCarCosmetics;}});
 window.__polytrackCarCosmetics=api;return api;
}
