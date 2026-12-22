import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import * as sessions from './session.mjs';
import * as archives from './archive-view.mjs';
import {scheduledCatalog} from './schedule.mjs';

// Exercise installEvents and its actual event listeners, not a rewritten launch function.
// No browser, network, game engine, local profile or installed test packages required.
const source=readFileSync(new URL('./client.mjs',import.meta.url),'utf8');
const client=new vm.Script(source.replace(/^import .*;$/gm,'').replace(/^export /gm,'')
  .replaceAll('import.meta.url',JSON.stringify(import.meta.url))+'\ninstallEvents;', {filename:'events/client.mjs'});
const hash=n=>n.toString(16).padStart(64,'0');
const clock=Date.parse('2026-12-12T22:00:00Z');
const nextTask=()=>new Promise(resolve=>setImmediate(resolve));

function dom(){
  const log=[],document={listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},
    createElement:name=>new Element(name),createTextNode:textContent=>Object.assign(new Element('#text'),{nodeType:3,textContent}),
    createDocumentFragment:()=>new Element('#fragment'),createComment:()=>new Element('#comment'),
    getElementById:()=>null,querySelector:s=>document.body.querySelector(s),
    querySelectorAll:s=>s.split(',').flatMap(selector=>document.body.querySelectorAll(selector))};
  class Element{
    constructor(tag,classes=''){
      this.tag=tag;this.className=classes;this.ownerDocument=document;
      this.children=[];this.dataset={};this.attrs={};this.listeners={};this.disabled=false;
      this.style={getPropertyValue:()=>'',getPropertyPriority:()=>'',setProperty(){},removeProperty(){}};
      this.classList={contains:k=>this.className.split(' ').includes(k),
        add:k=>{if(!this.classList.contains(k))this.className=(this.className+' '+k).trim();},
        remove:k=>{this.className=this.className.split(' ').filter(n=>n!==k).join(' ');},
        toggle:(k,on)=>on?this.classList.add(k):this.classList.remove(k)};
    }
    get childNodes(){return this.children;}
    get firstChild(){return this.children[0];}
    get isConnected(){return document.body.contains(this);}
    get attributes(){return Object.entries({...this.attrs,class:this.className}).map(([name,value])=>({name,value}));}
    getAttributeNames(){return this.attributes.map(a=>a.name);}
    getAttribute(k){return k==='class'?this.className:this.attrs[k]??null;}
    setAttribute(k,v){if(k==='class')this.className=v;else this.attrs[k]=v;}
    removeAttribute(k){if(k==='class')this.className='';else delete this.attrs[k];}
    getClientRects(){return this.isConnected?[{}]:[];}
    addEventListener(k,v){this.listeners[k]=v;}
    removeEventListener(k){delete this.listeners[k];}
    focus(){if(!this.disabled&&this.isConnected)document.activeElement=this;}
    click(){if(!this.disabled)this.onclick?.();}
    scrollIntoView(){this.scrolled=true;}
    contains(n){return n===this||this.children.some(c=>c.contains(n));}
    remove(){
      if(this.isConnected&&this.contains(document.activeElement))document.activeElement=document.body;
      if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);
      this.parent=null;
    }
    after(...nodes){const host=this.parent;let at=host.children.indexOf(this)+1;for(const n of nodes){n.remove();host.children.splice(at++,0,n);n.parent=host;}}
    prepend(node){node.remove();this.children.unshift(node);node.parent=this;}
    append(...nodes){
      for(const n of nodes){
        if(n.tag==='#fragment'){this.append(...n.children);continue;}
        n.remove();this.children.push(n);n.parent=this;
        if(n.className==='sq-events-overlay')log.push('shell');
      }
    }
    replaceChildren(...nodes){for(const n of [...this.children])n.remove();this.append(...nodes);}
    replaceWith(n){
      const p=this.parent,index=p.children.indexOf(this);this.remove();n.remove();
      p.children.splice(index,0,n);n.parent=p;
    }
    cloneNode(deep){
      const n=new Element(this.tag,this.className);
      Object.assign(n,{textContent:this.textContent,disabled:this.disabled,attrs:{...this.attrs}});
      if(deep)n.append(...this.children.map(c=>c.cloneNode(true)));
      return n;
    }
    set innerHTML(html){
      this.html=html;
      if(this.className==='sq-events-overlay')this.append(el('button','close'),el('main'),el('p','sq-event-status'));
      if(this.tag==='main')log.push(html);
    }
    matches(s){
      if(s==='.side-panel button.play')return this.matches('button.play')&&this.parent?.matches('.side-panel');
      if(s==='.track-info-ui .side-panel button.play')return this.matches('button.play');
      if(s==='.track-info-ui .side-panel button.watch')return this.matches('button.watch');
      if(s==='button:not(.back)')return this.tag==='button'&&!this.matches('.back');
      if(s==='.left p:not(.position)')return this.tag==='p'&&this.matches('.time');
      if(s==='[data-event-close]')return this.className==='close';
      if(s===':scope > .leaderboard-ui:not(.sq-event-board)')return this.matches('.leaderboard-ui')&&!this.matches('.sq-event-board');
      if(s==='button:not(:disabled)')return this.tag==='button'&&!this.disabled;
      if(s===':scope > .container > button.main')return this.matches('button.main');
      if(!/^[a-z0-9.\-]+$/.test(s))return false;
      const [tag,...classes]=s.split('.');
      return (!tag||tag===this.tag)&&classes.every(c=>this.classList.contains(c));
    }
    querySelectorAll(s){return this.children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)]);}
    querySelector(s){return this.querySelectorAll(s)[0]||null;}
  }
  const el=(tag,classes,textContent)=>Object.assign(new Element(tag,classes),{textContent});
  document.activeElement=document.body=el('body');
  return {document,el,log};
}

export function fixture(kind='weekly',{own=0,size=28,viewer=hash(own||500),trackId=hash(999),waiting=true,saved=null,recording=true,crypto}={}){
  const {document,el,log}=dom();
  const period={kind,id:kind+'-fixture',trackId,trackName:'Fixture',startsAt:clock-3600000,
    endsAt:clock+3600000,maxRp:50,entrantLimit:100,scheduleOnly:true};
  const capture={cutoff:'2026-12-12T21:58:42.000Z',entrants:size+1,rows:Array.from({length:size},(_,i)=>
    Object.freeze({accountId:hash(i+1),name:'Racer '+(i+1),timeMs:50000+i,rank:i+1,verified:true,
      submittedAt:clock-300000,physicsVerified:true,replayIntegrityVerified:true}))};
  const f={period,viewer,epoch:103,valid:true,now:clock,document,log,opens:[],capture,periods:[period],
    filter:null,writes:[],forbidden:[],query:s=>document.querySelector(s)};
  const blocked=op=>()=>{f.forbidden.push(op);throw Error('Unexpected '+op);};
  const bridge=f.bridge={accountId:()=>f.viewer,snapshotOnly:()=>true,normalEventSnapshotEpoch:()=>f.epoch,
    readCatalog:async()=>({periods:f.periods,archives:[]}),trackInfo:()=>({name:'Fixture'}),thumbnail:()=>'',
    readInterimEvent:async(p,wanted)=>{
      f.wanted=wanted;f.read=p;
      return {kind:'interim',capture,current:()=>f.valid};
    },
    filterRevision:()=>Number(!!f.filter),filterRows:rows=>f.filter?{active:true,rows:f.filter(rows)}:{active:false},
    ready:async()=>{},require:()=>({}),formatTime:String,restoreTrackSelection:()=>log.push('restore'),
    submit:blocked('submit'),readReplay:blocked('replay'),readArchivedReplay:blocked('archive replay'),
    readSnapshot:blocked('snapshot'),readArchivedSnapshot:blocked('archive'),readOwnStatus:blocked('receipt'),
    openTrack:id=>{f.opens.push(id);f.mount(id);return true;}};
  const storageKey='polytrack-062-events-v1';
  const install=client.runInNewContext({...sessions,...archives,document,...(crypto?{crypto,TextEncoder}:{}),window:{addEventListener(k,fn){if(k==='keydown')f.windowKey=fn;if(k==='storage')f.storage=fn;}},
    mountArchiveView:(_main,options)=>{f.archiveMenu=options;},
    preparePublishedEventGhost:async({row})=>row,
    createEventSession:()=>sessions.createEventSession({now:()=>f.now}),
    Date:class extends Date{static now(){return f.now;}},setTimeout(){},clearTimeout(){},
    localStorage:{getItem:key=>saved&&recording&&key===storageKey+'-replays'?JSON.stringify([saved]):
      saved&&key===storageKey+'-best'?JSON.stringify({[saved.periodId+'_'+saved.accountId]:saved}):waiting&&key===storageKey+'-best'?JSON.stringify({[period.id+'_'+viewer]:
      {accountId:viewer,timeMs:41305,pending:true,status:'waiting',attemptId:'local'}}):null,
      setItem:key=>f.writes.push(key)},navigator:{onLine:false},fetch:blocked('fetch'),
    MutationObserver:class{constructor(cb){f.observe=cb;}observe(){}disconnect(){}},
    installNativeLocalBinding:()=>({bindCar:context=>context}),
    installFinishCapture:options=>(f.captureHooks=options),
    publishedEventAwardPresentation:row=>({status:row?.reviewHold?'held':'none'}),
    finishOrdinal:n=>({number:String(n),suffix:'th'})});
  const ui=f.ui=install(bridge);
  f.open=(extra={})=>ui.openEvent({kind,trackId,...extra});
  f.key=(key,target=document.activeElement)=>{
    let consumed=false;
    f.windowKey({key});
    document.listeners.keydown({key,target,preventDefault(){consumed=true;},stopImmediatePropagation(){}});
    return consumed;
  };
  f.mount=(id=trackId)=>{
    const root=f.root=el('div','track-info-ui'),board=f.board=el('div','leaderboard-ui');
    root.__pt062EventWatch={version:1,trackId:id};
    const side=el('div','side-panel'),footer=el('div','button-wrapper'),back=f.nativeBack=el('button','button back','Back');
    back.onclick=()=>log.push('native');
    footer.append(back,f.nativePin=el('button','button icon-button first'),el('button','button only-verified disabled'));
    side.append(el('div','personal-best',waiting?'WAITING 00:41.305':''),el('button','watch'),el('button','play'));
    const normal=f.normal=el('div','container','Ordinary board');
    board.append(el('h2','','Leaderboard'),el('h3','','Version'),el('div','total-players'),normal,el('div','pages'),footer);
    board.__pt062EventRows={version:1,render(container,value){
      const button=el('button','main'+(value.isSelf?' self':''));button.value=value;
      button.append(el('p','time'),el('span','verified-state'));container.append(button);return button;
    }};
    root.append(board,side);document.body.append(root);
  };
  f.rows=()=>f.query('.container').children;
  f.clickSide=(selector,preventDefault=blocked('practice prevented'),stopImmediatePropagation=blocked('practice blocked'))=>{
    const button=f.query(selector);
    document.listeners.click({target:{closest:s=>s==='button'?Object.assign(button,{closest:()=>null}):null},
      preventDefault,stopImmediatePropagation});
  };
  f.play=()=>{
    let stopped=false;
    f.clickSide('button.play',()=>{},()=>{stopped=true;});
    assert.ok(stopped);
    f.root.remove();ui.tick({cachedOnly:true});
    f.captureHooks.onFinish({accountId:viewer,trackId:f.period.trackId,raceId:'fixture',timeMs:41305});
  };
  f.card=async()=>{
    await ui.open();
    const overlay=f.query('.sq-events-overlay'),main=f.query('main');
    assert.match(main.html,/data-sq-interim="true"/);
    overlay.listeners.click({target:{closest:s=>s==='[data-event-id]'?{dataset:{eventId:period.id}}:null}});
    return overlay;
  };
  f.clean=(archiveId=null)=>{
    assert.deepEqual(f.forbidden,[]);
    assert.deepEqual(f.writes.filter(k=>k!==storageKey),archiveId?[storageKey+'-'+archiveId]:[]);
    assert.equal(ui.isEntered(trackId),false);assert.equal(ui.finishPositions(trackId,viewer),null);
  };
  return f;
}

function featured(f,overrides={}){
  const {id,kind,trackId,startsAt,endsAt,maxRp,entrantLimit}=f.period;
  return Object.freeze({id,kind,trackId,startsAt,endsAt,maxRp,entrantLimit,...overrides});
}

test('featured guest uses the exact catalog period, including on a cold load; regular guest preview agrees',async()=>{
  const f=fixture('kodub',{viewer:'guest-offline-001'}),identity=featured(f);
  const open=f.bridge.openTrack;
  f.bridge.openTrack=id=>{
    assert.equal(f.ui.isTrackNavigationCurrent(id,f.viewer),true);
    assert.equal(f.ui.isTrackNavigationCurrent(id,hash(1)),false);
    return open(id);
  };
  assert.equal(await f.ui.openFeaturedKodub(identity,()=>true),true);
  assert.equal(f.read,f.period);assert.notEqual(f.read,identity);assert.deepEqual(f.log,[]);
  assert.equal(f.document.activeElement,f.query('h3'));
  assert.equal(f.document.activeElement.tabIndex,-1);
  assert.equal(f.query('button.back').disabled,false);
  assert.equal(f.query('button.main.self'),null);assert.ok(f.query('.sq-event-find-me').disabled);
  const first=f.rows().map(b=>b.value.accountId);
  f.query('.back').click();f.root.remove();assert.equal(await f.open(),true);
  assert.deepEqual(f.rows().map(b=>b.value.accountId),first);
  assert.deepEqual(f.opens,[identity.trackId,identity.trackId]);f.clean();
});

test('featured assignment cannot borrow any of the seven fields from another board',async()=>{
  for(const [key,value] of Object.entries({id:'other',kind:'weekly',trackId:hash(998),
    startsAt:clock-1,endsAt:clock+1,maxRp:999,entrantLimit:99})){
    const f=fixture('kodub');
    assert.equal(await f.ui.openFeaturedKodub(featured(f,{[key]:value}),()=>true),false,key);
    assert.equal(f.read,undefined,key);assert.deepEqual(f.opens,[]);assert.deepEqual(f.log,[]);f.clean();
  }
});

test('featured route fails closed without a single eligible assignment, visit or guard',async()=>{
  for(const change of [f=>{f.periods.length=0;},f=>f.periods.push({...f.period}),f=>{f.period.enabled=false;},
    f=>{f.period.historyOnly=true;},f=>{f.period.archived=true;},f=>{f.period.scheduleOnly=false;},
    f=>{f.viewer='guest-';},f=>{f.viewer='guest-not a visit';},f=>{f.viewer='guest-'+'x'.repeat(123);},
    f=>{f.bridge.snapshotOnly=()=>false;},f=>{f.now=f.period.endsAt;},f=>{f.now=f.period.startsAt-1;}]){
    const f=fixture('kodub'),identity=featured(f);change(f);
    assert.equal(await f.ui.openFeaturedKodub(identity,()=>true),false);
    assert.equal(f.read,undefined);assert.deepEqual(f.opens,[]);assert.deepEqual(f.log,[]);f.clean();
  }
  for(const guard of [undefined,()=>false,()=>{throw Error('retired');}]){
    const f=fixture('kodub');assert.equal(await f.ui.openFeaturedKodub(featured(f),guard),false);
    assert.equal(f.read,undefined);assert.deepEqual(f.opens,[]);f.clean();
  }
});

test('featured route never falls back to practice or race when the saved field is unavailable',async()=>{
  for(const read of [async()=>null,async()=>({kind:'primary'}),async()=>({kind:'unavailable'}),
    async()=>{throw Error('no package');},async()=>({kind:'interim',current:()=>true}),
    async()=>({kind:'interim',capture:{rows:[],entrants:0,cutoff:'unused'},current:()=>false})]){
    const f=fixture('kodub');f.bridge.readInterimEvent=read;
    assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),false);
    assert.deepEqual(f.opens,[]);assert.deepEqual(f.log,[]);assert.equal(f.ui.captureReady(),false);f.clean();
  }
});

for(const phase of ['catalog','evidence','native'])test('featured cancellation during '+phase+' cannot resurrect a visit',async()=>{
  for(const change of [f=>{f.live=false;},f=>{f.epoch++;},f=>{f.viewer=hash(901);},f=>f.ui.leave(),
    f=>{f.now=f.period.endsAt;},f=>{f.period.entrantLimit++;}]){
    const f=fixture('kodub'),hold=Promise.withResolvers(),entered=Promise.withResolvers();
    const method={catalog:'readCatalog',evidence:'readInterimEvent',native:'openTrack'}[phase],real=f.bridge[method];
    f.live=true;
    f.bridge[method]=async(...args)=>{
      const result=await real(...args);if(phase==='native')f.observe([]);
      entered.resolve();await hold.promise;return result;
    };
    const pending=f.ui.openFeaturedKodub(featured(f),()=>f.live);
    await entered.promise;change(f);
    if(phase==='evidence')assert.equal(f.wanted(),false);
    hold.resolve();assert.equal(await pending,false);
    assert.equal(f.opens.length,phase==='native'?1:0);
    assert.equal(f.query('.sq-event-board'),null);assert.deepEqual(f.log,[]);f.clean();
  }
});

test('featured stale rejection cannot tear down a newer same-track native visit',async()=>{
  const f=fixture('kodub'),hold=Promise.withResolvers(),entered=Promise.withResolvers(),open=f.bridge.openTrack;
  f.bridge.openTrack=()=>{entered.resolve();return hold.promise;};
  const stale=f.ui.openFeaturedKodub(featured(f),()=>true);await entered.promise;
  f.bridge.openTrack=open;let live=true;
  assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>live),true);
  const first=f.rows()[0];hold.reject(Error('stale'));assert.equal(await stale,false);assert.equal(f.rows()[0],first);
  live=false;f.ui.tick({cachedOnly:true});assert.equal(f.query('.container'),f.normal);
  live=true;f.ui.tick({cachedOnly:true});assert.equal(f.query('.sq-event-board'),null);f.clean();
});

test('featured wrong native binding or failed handoff cannot report success',async()=>{
  for(const result of [false,undefined,true]){
    const f=fixture('kodub');
    f.bridge.openTrack=()=>{f.mount(result===true?hash(42):f.period.trackId);return result;};
    assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),false);
    assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId),false);assert.equal(f.query('.sq-event-board'),null);f.clean();
  }
});

for(const kind of ['daily','weekly','kodub']){
  test(kind+': direct launch binds the frozen field before the native open promise settles',async()=>{
    const f=fixture(kind),gate=Promise.withResolvers();
    f.bridge.openTrack=id=>{f.opens.push(id);f.mount(id);return gate.promise;};
    const pending=f.open();await nextTask();
    assert.deepEqual(f.log,[]);assert.equal(f.read,f.period);
    f.observe([{addedNodes:[f.root]}]);
    assert.equal(f.query('h2').textContent,'Leaderboard');
    assert.match(f.query('h3').textContent,/Event leaderboard/);
    assert.match(f.query('.total-players').textContent,/Saved at 2026-12-12 21:58:42 UTC.*28 verified \/ 29 entrants/);
    assert.equal(f.rows().length,20);assert.equal(f.rows()[0].value.rank,1);
    assert.ok(f.rows().every(b=>b.disabled&&b.value.accountId!==f.viewer&&b.value.timeMs.numberOfFrames!==41305));
    assert.equal(f.query('.personal-best').textContent,'WAITING 00:41.305');
    assert.ok(f.root.classList.contains('sq-event-timed-panel'));
    assert.equal(f.query('.sq-event-personal').children[0].children[1].textContent,'---');
    assert.ok(f.query('.sq-event-find-me').disabled&&f.query('.only-verified').disabled&&f.query('.watch').disabled);
    assert.equal(f.document.activeElement,f.query('h3'));
    assert.equal(f.document.activeElement.tabIndex,-1);
    assert.equal(f.query('button.back').disabled,false);
    const first=f.rows()[0];gate.resolve(true);assert.equal(await pending,true);
    assert.equal(f.rows()[0],first,'settling must not remount the board');
    assert.deepEqual(f.log,[]);f.clean();
  });
  test(kind+': Live events card keeps the originating list intact until native handoff',async()=>{
    const f=fixture(kind),gate=Promise.withResolvers(),read=f.bridge.readInterimEvent;
    f.bridge.readInterimEvent=async(...args)=>{await gate.promise;return read(...args);};
    const owner=await f.card();
    assert.equal(f.log.filter(x=>x==='shell').length,1);
    assert.match(f.log.at(-1),/data-sq-live-events/);assert.equal(f.opens.length,0);
    gate.resolve();await nextTask();
    assert.equal(owner.isConnected,false);assert.deepEqual(f.opens,[f.period.trackId]);
    assert.equal(f.rows().length,20);assert.equal(f.log.length,3);f.clean();
  });
}

test('paging retains keyboard focus, verified ranks and the native Back handoff exactly once',async()=>{
  const f=fixture('kodub',{own:25});
  assert.equal(await f.open({previewOnly:true}),true);
  const next=f.query('.pages').children.at(-1);next.focus();next.click();
  assert.equal(f.rows().length,8);assert.equal(f.rows()[0].value.rank,21);
  assert.match(f.query('.total-players').getAttribute('aria-label'),/Page 2 of 2/);
  assert.ok(f.query('.pages').contains(f.document.activeElement)&&!f.document.activeElement.disabled);
  assert.ok(f.key('ArrowLeft'));assert.equal(f.rows().length,20);
  assert.ok(f.key('ArrowRight'));assert.equal(f.rows().length,8);
  f.bridge.pageNavigation=(_event,_board,page,count)=>{assert.equal(page,2);assert.equal(count,2);return {page:1};};
  assert.ok(f.key('1'));delete f.bridge.pageNavigation;
  assert.equal(f.rows()[0].value.rank,1);
  // An ordinary own-entry response can arrive after the saved field mounted.
  f.nativePin.disabled=true;
  assert.equal(f.query('.sq-event-find-me').disabled,false);
  f.query('.sq-event-find-me').click();assert.ok(f.query('button.main.self').scrolled);
  f.filter=rows=>[{...rows[24],rank:1,timeMs:41305},{accountId:hash(777)}];
  f.ui.tick({cachedOnly:true});
  assert.equal(f.rows().length,1);assert.equal(f.rows()[0].value.rank,25);
  assert.equal(f.rows()[0].value.timeMs.numberOfFrames,50024);
  assert.match(f.query('.total-players').getAttribute('aria-label'),/1 visible.*Page 1 of 1/);
  const back=f.query('.back');back.click();back.click();
  assert.deepEqual(f.log,['native','restore']);assert.equal(f.query('.container'),f.normal);
  assert.equal(f.query('.back'),f.nativeBack);assert.equal(f.query('h3').textContent,'Version');
  assert.equal(f.query('.sq-event-find-me'),null);assert.equal(f.query('.watch').disabled,false);
  assert.equal(f.query('.only-verified').disabled,false);f.clean();
});

test('saved Play guards bind one button, never let legacy previews launch a solo run',async()=>{
  const f=fixture('weekly');
  assert.equal(await f.open(),true);
  const button=f.query('button.play'),guard=f.ui.savedPlayGuard(button);
  assert.equal(guard(),true);
  assert.equal(f.ui.savedPlayGuard(f.query('button.watch'))(),false);
  f.clickSide('button.play',()=>{},()=>{});
  await nextTask();
  assert.match(f.query('h3').textContent,/Open the official Ranked/);
  assert.equal(guard(),true);
  let prevented=0,stopped=0;
  f.clickSide('button.play',()=>prevented++,()=>stopped++);
  assert.deepEqual([prevented,stopped],[1,1]);
  f.root.remove();assert.equal(guard(),false);f.clean();
});

test('refused Play cannot queue a run or promote a waiting PB',async()=>{
  const f=fixture();await f.ui.prepareCapture();assert.equal(await f.open(),true);
  assert.equal(f.query('button.main.self'),null);f.play();assert.deepEqual(f.log,[]);f.clean();
  f.ui.leave();assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId),false);
});

test('authenticated empty field still offers competitive entry with a real cutoff and no invented result',async()=>{
  const f=fixture('weekly',{size:0});await f.ui.prepareCapture();assert.equal(await f.open(),true);
  assert.equal(f.rows().length,0);assert.equal(f.query('.sq-event-find-me').disabled,true);f.clean();
  assert.equal(f.query('h3').textContent,'Weekly | Event leaderboard');
  assert.equal(f.query('.total-players').textContent,'Saved at 2026-12-12 21:58:42 UTC | 0 verified / 1 entrant');
  assert.match(f.query('.container').textContent,/No verified results/);
  assert.ok(f.query('.watch').disabled);assert.equal(f.query('button.play').disabled,false);
  f.play();f.clean();
});

for(const mode of ['missing','offline','unavailable','no reader'])test('w_20270308: '+mode+' cannot authorize practice or race',async()=>{
  const f=fixture(),registry=JSON.parse(readFileSync(new URL('./rotation.json',import.meta.url),'utf8'));
  f.now=Date.UTC(2027,2,10);
  const weekly=scheduledCatalog(registry,null,f.now).periods.find(p=>p.kind==='weekly');
  assert.equal(weekly.id,'w_20270308');assert.equal(weekly.scheduleOnly,true);
  Object.assign(f.period,weekly,{trackName:'Summer 1'});
  f.bridge.readInterimEvent=mode==='no reader'?null:async()=>{
    if(mode==='offline')throw Error('offline');
    return mode==='missing'?null:{kind:'unavailable'};
  };
  for(const previewOnly of [false,true]){
    assert.equal(await f.open({trackId:weekly.trackId,previewOnly}),false);assert.deepEqual(f.log,[]);
  }
  const menu=await f.card();await nextTask();
  assert.equal(menu.isConnected,true);assert.equal(f.log.length,3);
  assert.deepEqual(f.opens,[]);assert.equal(f.query('.track-info-ui'),null);
  assert.equal(f.ui.isTrackNavigationCurrent(weekly.trackId),false);
  assert.equal(f.ui.isEntered(weekly.trackId),false);assert.equal(f.ui.captureReady(),false);
  assert.equal(f.period.scheduleOnly,true);f.clean();
});

test('an interim tag alone cannot authorize an incomplete, stale or undated capture',async()=>{
  for(const change of [r=>{delete r.capture;},r=>{delete r.capture.rows;},r=>{r.capture.entrants=1;},
    r=>{r.capture.cutoff='bad';},r=>{r.capture.cutoff=new Date(clock+1).toISOString();},
    r=>{r.capture.cutoff=new Date(clock-3600001).toISOString();},r=>{delete r.current;},
    r=>{r.current=()=>false;},r=>{r.current=()=>{throw Error('retired');};}]){
    const f=fixture(),result={kind:'interim',capture:f.capture,current:()=>true};
    change(result);f.bridge.readInterimEvent=async()=>result;
    assert.equal(await f.open(),false);assert.deepEqual(f.opens,[]);
    assert.equal(f.ui.captureReady(),false);assert.deepEqual(f.log,[]);f.clean();
  }
});

for(const mode of ['confirmed','primary'])test(mode+' competition still enters via the original race path',async()=>{
  const f=fixture();
  if(mode==='confirmed'){f.period.scheduleOnly=false;f.bridge.readInterimEvent=()=>assert.fail('unexpected read');}
  else f.bridge.readInterimEvent=async()=>({kind:'primary'});
  f.bridge.readSnapshot=async()=>{throw Error('fixture: no live data');};
  f.bridge.openTrack=id=>{f.opens.push(id);return true;};
  assert.equal(await f.open(),true);assert.equal(f.ui.isEntered(f.period.trackId),true);
  assert.equal(f.ui.captureReady(),true);assert.deepEqual(f.opens,[f.period.trackId]);
  f.ui.leave();f.clean();
});

for(const [reason,change] of Object.entries({
  leave:f=>f.ui.leave(),escape:f=>f.key('Escape'),profile:f=>{f.viewer=hash(888);},epoch:f=>{f.epoch++;},
  source:f=>{f.bridge.readInterimEvent=()=>null;},expiry:f=>{f.now=f.period.endsAt;},
  assignment:f=>{f.period.trackId=hash(777);},limit:f=>{f.period.entrantLimit++;},
  duplicate:f=>{f.periods.push({...f.period});},disabled:f=>{f.period.enabled=false;},
  snapshot:f=>{f.bridge.snapshotOnly=()=>false;}
}))test('pending read retired on '+reason,async()=>{
  const f=fixture(),gate=Promise.withResolvers(),read=f.bridge.readInterimEvent;
  f.bridge.readInterimEvent=async(...args)=>{const result=await read(...args);await gate.promise;return result;};
  const pending=f.open({previewOnly:true});await nextTask();assert.ok(f.wanted());
  change(f);assert.equal(f.wanted(),false);gate.resolve();
  assert.equal(await pending,false);assert.deepEqual(f.opens,[]);assert.deepEqual(f.log,[]);f.clean();
});

test('Back before catalog resolution cancels even when there is no dialog',async()=>{
  const f=fixture(),gate=Promise.withResolvers();f.bridge.readCatalog=()=>gate.promise;
  const pending=f.open();f.ui.leave();gate.resolve({periods:[f.period]});
  assert.equal(await pending,false);assert.deepEqual(f.log,[]);assert.deepEqual(f.opens,[]);f.clean();
});

test('closing the original Events menu cancels its pending read',async()=>{
  const f=fixture(),gate=Promise.withResolvers(),read=f.bridge.readInterimEvent;
  f.bridge.readInterimEvent=async(...args)=>{const result=await read(...args);await gate.promise;return result;};
  const owner=await f.card();owner.listeners.click({target:owner});
  gate.resolve();await nextTask();assert.equal(f.wanted(),false);
  assert.equal(f.query('.sq-events-overlay'),null);assert.deepEqual(f.opens,[]);f.clean();
});

test('Back during native mounting disowns a late rejection, including a warm same-track revisit',async()=>{
  const f=fixture(),gate=Promise.withResolvers(),open=f.bridge.openTrack;
  f.bridge.openTrack=id=>{f.mount(id);return gate.promise;};
  const old=f.open();await nextTask();f.observe([]);const back=f.query('.back');
  back.click();f.root.remove();f.bridge.openTrack=open;
  assert.equal(await f.open(),true);const first=f.rows()[0];
  gate.reject(Error('late'));assert.equal(await old,false);back.click();
  assert.equal(f.rows()[0],first);assert.deepEqual(f.log,['native','restore']);f.clean();
});

test('stale viewer, revoked snapshot and mismatched native track cannot keep preview rows',async()=>{
  for(const change of [f=>{f.viewer=hash(123);},f=>{f.valid=false;},f=>{f.root.__pt062EventWatch.trackId=hash(42);}]){
    const f=fixture();assert.equal(await f.open(),true);change(f);f.ui.invalidateSnapshot();
    assert.equal(f.query('.container'),f.normal);assert.equal(f.query('.sq-event-board'),null);
    assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId),false);f.clean();
  }
});

test('preview-only API rejects primary, confirmed, ambiguous, missing and mismatched assignments without entry',async()=>{
  for(const change of [f=>{f.bridge.readInterimEvent=async()=>({kind:'primary'});},
    f=>{f.period.scheduleOnly=false;},f=>{f.periods.push({...f.period,id:'other'});},
    f=>{f.periods.length=0;},f=>{f.period.trackId=hash(17);},f=>{f.period.archived=true;},
    f=>{f.period.startsAt=f.now+1;},f=>{f.period.endsAt=f.now;},f=>{f.viewer='';}]){
    const f=fixture();change(f);assert.equal(await f.open({previewOnly:true}),false);
    assert.deepEqual(f.log,[]);assert.deepEqual(f.opens,[]);assert.equal(f.ui.captureReady(),false);f.clean();
  }
});

test('repair: direct controls report missing evidence once with no archive or ordinary launch',async()=>{
  for(const kind of ['daily','weekly']){
    const f=fixture(kind),alerts=[];
    f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
    f.bridge.readInterimEvent=async()=>null;
    await f.ui.refreshCatalog(true);
    const button={dataset:{eventKind:kind,eventId:f.period.id},closest:s=>s==='button'?button:null,
      matches:s=>s.includes('.competition-feature-button')};
    let stopped=false;
    f.document.listeners.click({target:button,isTrusted:true,preventDefault(){},stopImmediatePropagation(){stopped=true;}});
    await nextTask();
    assert.ok(stopped);assert.equal(alerts.length,1);assert.match(alerts[0],/standings unavailable/i);
    assert.deepEqual(f.opens,[]);assert.deepEqual(f.log,[]);f.clean();
  }
});

test('repair: no hook still gives a dismissible alert without stealing focus or opening a shell',async()=>{
  const f=fixture(),origin=f.document.activeElement;
  f.bridge.readInterimEvent=null;
  assert.equal(await f.open(),false);
  const alert=f.query('.sq-preview-error');
  assert.equal(alert.getAttribute('role'),'alert');assert.match(alert.textContent,/standings unavailable/i);
  assert.equal(f.document.activeElement,origin);
  assert.equal(await f.open(),false);
  assert.equal(f.document.querySelectorAll('.sq-preview-error').length,1);
  f.query('.sq-preview-error').querySelector('button').click();
  assert.equal(f.query('.sq-preview-error'),null);assert.deepEqual(f.log,[]);assert.deepEqual(f.opens,[]);f.clean();
});

test('repair: dialog and featured failures stay with their existing error owners',async()=>{
  for(const route of ['menu','featured']){
    const f=fixture('kodub'),alerts=[];
    f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
    f.bridge.readInterimEvent=async()=>null;
    if(route==='menu'){
      const menu=await f.card();await nextTask();
      assert.ok(menu.isConnected);assert.match(f.query('.sq-event-status').textContent,/standings unavailable/i);
    }else assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),false);
    assert.deepEqual(alerts,[]);assert.deepEqual(f.opens,[]);f.clean();
  }
});

for(const origin of ['direct','featured'])test('repair: '+origin+' page, focus and native Back survive failed retries',async()=>{
  const f=fixture('kodub'),alerts=[],read=f.bridge.readInterimEvent;
  let next=read;
  f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
  f.bridge.readInterimEvent=(...args)=>next(...args);
  assert.equal(await (origin==='featured'?f.ui.openFeaturedKodub(featured(f),()=>true):f.open()),true);
  f.key('ArrowRight');
  const back=f.query('button.back'),row=f.rows()[0],focus=f.document.activeElement;
  const unchanged=()=>{
    f.ui.tick({cachedOnly:true});
    assert.equal(f.rows()[0],row);assert.equal(f.rows().length,8);assert.equal(row.value.rank,21);
    assert.equal(f.document.activeElement,focus);assert.equal(f.query('button.back'),back);
    assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId,f.viewer),true);
    assert.deepEqual(f.opens,[f.period.trackId]);assert.deepEqual(f.log,[]);f.clean();
  };
  const gate=Promise.withResolvers();
  next=()=>gate.promise;
  const retry=f.open();await nextTask();unchanged();assert.deepEqual(alerts,[]);
  gate.resolve(null);assert.equal(await retry,false);unchanged();
  next=async()=>{throw Error('no package');};
  assert.equal(await f.open({previewOnly:true}),false);unchanged();
  assert.equal(await f.open({trackId:hash(42)}),false);unchanged();
  next=async()=>({kind:'primary'});
  assert.equal(await f.open({previewOnly:true}),false);unchanged();
  assert.equal(alerts.length,4);
  back.click();assert.deepEqual(f.log,['native','restore']);assert.equal(f.query('.sq-event-board'),null);
});

test('repair: a cancelled or superseded retry cannot flash an error, change rows or reopen a track',async()=>{
  for(const action of ['back','leave','supersede','account','snapshot']){
    const f=fixture(),alerts=[],read=f.bridge.readInterimEvent,gate=Promise.withResolvers();
    let waiting=false;
    f.bridge.readInterimEvent=(...args)=>waiting?gate.promise:read(...args);
    f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
    assert.equal(await f.open(),true);
    waiting=true;
    const retry=f.open();await nextTask();
    if(action==='back')f.key('Escape');
    if(action==='leave')f.ui.leave();
    if(action==='account'){f.viewer=hash(88);f.ui.tick({cachedOnly:true});}
    if(action==='snapshot'){f.epoch++;f.ui.invalidateSnapshot();}
    if(action==='supersede'){
      waiting=false;assert.equal(await f.open(),true);
    }
    gate.resolve(null);assert.equal(await retry,false);
    assert.deepEqual(alerts,[]);assert.deepEqual(f.opens,[f.period.trackId]);
    assert.equal(!!f.query('.sq-event-board'),action==='supersede');
    assert.deepEqual(f.log,action==='back'?['native','restore']:[]);f.clean();
  }
});

test('repair: a hidden host error target falls back to a visible notice and clears on success',async()=>{
  const f=fixture(),read=f.bridge.readInterimEvent;
  let hidden;
  f.document.getElementById=id=>id==='rankedTrackNavigationError'?hidden:null;
  f.bridge.showRankedTrackNavigationError=()=>{
    hidden=f.document.createElement('div');hidden.getClientRects=()=>[];f.document.body.append(hidden);
  };
  f.bridge.readInterimEvent=async()=>null;
  assert.equal(await f.open(),false);
  assert.equal(hidden.isConnected,false);assert.ok(f.query('.sq-preview-error')?.isConnected);
  f.bridge.readInterimEvent=read;
  assert.equal(await f.open(),true);assert.equal(f.query('.sq-preview-error'),null);
  assert.deepEqual(f.log,[]);f.clean();
});

test('repair: rejected replacement handoff retains the valid prior native field',async()=>{
  for(const fail of [()=>false,async()=>{throw Error('track not available');}]){
    const f=fixture('weekly'),alerts=[];
    const other={...f.period,id:'daily-fixture',kind:'daily',trackId:hash(99)};
    f.periods.push(other);f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
    assert.equal(await f.open(),true);f.key('ArrowRight');
    const first=f.rows()[0],back=f.query('button.back');
    let attempted;
    f.bridge.openTrack=id=>{attempted=id;return fail();};
    assert.equal(await f.open({kind:other.kind,trackId:other.trackId}),false);
    assert.equal(attempted,other.trackId);assert.equal(alerts.length,1);
    assert.equal(f.rows()[0],first);assert.equal(f.query('button.back'),back);
    assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId,f.viewer),true);
    assert.equal(f.ui.isTrackNavigationCurrent(other.trackId,f.viewer),false);
    assert.deepEqual(f.log,[]);back.click();assert.deepEqual(f.log,['native','restore']);f.clean();
  }
});

for(const action of ['launcher','player','Escape'])test('repair: '+action+' Back during a different-track handoff',async()=>{
  const f=fixture('weekly'),alerts=[];
  const other={...f.period,id:'daily-fixture',kind:'daily',trackId:hash(99)};
  f.periods.push(other);f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
  assert.equal(await f.open(),true);
  f.bridge.openTrack=async id=>{
    const root=f.root;
    if(action==='Escape')f.key('Escape');
    else f.query('button.back').onclick({isTrusted:action==='player'});
    root.remove();await nextTask();
    if(!f.ui.isTrackNavigationCurrent(id,f.viewer))return false;
    f.opens.push(id);f.mount(id);f.observe([{addedNodes:[f.root]}]);return true;
  };
  const switching=action==='launcher';
  assert.equal(await f.open({kind:other.kind,trackId:other.trackId}),switching);
  assert.deepEqual(f.opens,switching?[f.period.trackId,other.trackId]:[f.period.trackId]);
  assert.deepEqual(f.log,switching?['native']:['native','restore']);
  if(switching){
    assert.match(f.query('h3').textContent,/Daily.*Event leaderboard/);
    f.query('button.back').click();assert.deepEqual(f.log,['native','native','restore']);
  }
  assert.deepEqual(alerts,[]);f.clean();
});

test('repair: changing snapshot mode while the catalog is pending cannot start a live race',async()=>{
  const f=fixture(),gate=Promise.withResolvers(),alerts=[];
  f.bridge.readInterimEvent=null;f.bridge.readCatalog=()=>gate.promise;
  f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
  const pending=f.open();f.bridge.snapshotOnly=()=>false;
  gate.resolve({periods:f.periods,archives:[]});
  assert.equal(await pending,false);assert.deepEqual(alerts,[]);
  assert.deepEqual(f.opens,[]);assert.deepEqual(f.log,[]);assert.equal(f.ui.captureReady(),false);f.clean();
});

test('repair: non-snapshot live service keeps its scheduled race path without a package reader',async()=>{
  const f=fixture(),alerts=[];
  f.bridge.snapshotOnly=()=>false;f.bridge.readInterimEvent=null;
  f.bridge.showRankedTrackNavigationError=text=>alerts.push(text);
  f.bridge.readSnapshot=async()=>{throw Error('no live data in fixture');};
  f.bridge.openTrack=id=>{f.opens.push(id);return true;};
  assert.equal(await f.open(),true);assert.equal(f.ui.isEntered(f.period.trackId),true);
  assert.equal(f.ui.captureReady(),true);assert.deepEqual(f.opens,[f.period.trackId]);assert.deepEqual(alerts,[]);
  f.ui.leave();f.clean();
});

test('Escape cancels a cold catalog lookup and follows native Back on a mounted preview',async()=>{
  const f=fixture(),gate=Promise.withResolvers();f.bridge.readCatalog=()=>gate.promise;
  const pending=f.open();f.key('Escape');gate.resolve({periods:[f.period]});
  assert.equal(await pending,false);assert.deepEqual(f.opens,[]);
  assert.equal(await f.open(),true);assert.equal(f.key('Escape'),true);
  assert.deepEqual(f.log,['native','restore']);f.clean();
});

test('Past Events retains the exact archived replay request and native Watch handoff after preview Back',async()=>{
  const f=fixture();assert.equal(await f.open({previewOnly:true}),true);
  assert.equal(f.query('.sq-event-earned-rp'),null);f.query('.back').click();f.root.remove();f.clean();
  const period={...f.period,id:'w_20261130',archived:true,scheduleOnly:false,
    startsAt:Date.UTC(2026,10,30),endsAt:Date.UTC(2026,11,7)};
  const row={...f.capture.rows[0],rank:7,runId:hash(61),replayHash:hash(62),submittedAt:period.startsAt+1000};
  const requested=[],ghost={fixture:true};let opened;
  f.bridge.readStaticArchiveCatalog=async()=>({archives:[period]});
  f.bridge.readArchivedSnapshot=async id=>{assert.equal(id,period.id);return {period,archived:true,entries:[row],updatedAt:period.endsAt};};
  f.bridge.readArchivedReplay=async(...args)=>{requested.push(args);return ghost;};
  f.bridge.watchEvent=()=>assert.fail('live replay handoff');
  await f.ui.open();
  const menu=f.query('.sq-events-overlay');
  menu.listeners.click({target:{closest:s=>s==='[data-event-archives]'?{}:null}});await nextTask();
  const saved=await f.archiveMenu.loadSnapshot(period);
  f.archiveMenu.onOpenPeriod(period,saved);await nextTask();
  assert.equal(f.query('h2').textContent,'Frozen final event standings');
  assert.equal(f.rows()[0].value.rank,7);
  f.root.__pt062EventWatch.open=ghosts=>{opened=ghosts;};
  f.rows()[0].click();f.clickSide('button.watch',()=>{},()=>{});await nextTask();
  assert.equal(requested.length,1);
  const [id,account,pending,binding]=requested[0];
  assert.deepEqual([id,account,pending],[period.id,row.accountId,null]);
  assert.deepEqual({...binding},{timeMs:row.timeMs,trackId:period.trackId,runId:row.runId,replayHash:row.replayHash});
  assert.equal(opened?.[0],ghost);f.clean(period.id);
});

function upcomingKodub(){
  const f=fixture('kodub',{viewer:'guest-first-visit'});
  const endsAt=Date.UTC(2026,11,13,20);
  Object.assign(f.period,{id:'kodub_'+endsAt,maxRp:700,entrantLimit:200,endsAt,startsAt:endsAt-604800000});
  f.selection={...f.period};
  f.visit='guest-visit-1';f.bridge.previewVisit=()=>f.visit;
  f.bridge.normalKodubPeriod=()=>f.selection;
  f.answer={kind:'next-kodub',assignment:Object.freeze({...f.period}),publishedAt:f.period.startsAt-10,current:()=>f.valid};
  f.bridge.readInterimEvent=async()=>Object.freeze(f.answer);
  return f;
}
test('scheduled cards reject stale, mismatched and cross-tab event times',async()=>{
  const viewer=hash(35);
  for(const kind of ['weekly','kodub']){
    const best={accountId:viewer,periodId:kind+'-fixture',trackId:hash(999),at:clock-1,timeMs:30302};
    for(const [change,tab,show] of [[{},true,true],[{trackId:hash(4)},true,false],
      [{at:clock-3600001},true,false],[{at:clock+1},true,false],[{},false,false]]){
      const f=fixture(kind,{viewer,saved:{...best,...change},recording:false});
      f.bridge.eventTabMatches=()=>tab;
      await f.ui.open();
      assert.equal(f.query('main').html.includes('<time>30302</time>'),show);
      f.clean();
    }
  }
});

test('featured Kodub timer shows the event PB only for its tab, course and exact week',async()=>{
  const endsAt=Date.UTC(2026,11,13,20),accountId=hash(77),trackId=hash(999);
  const run={accountId,periodId:'kodub_'+endsAt,trackId,attemptId:'weekly',at:clock-2000,
    finishedAt:clock-2000,endsAt,timeMs:30302,frames:30302,carStyle:'',replay:'Zm9v'};
  for(const [change,expected] of [
    [{},'30302'],[{periodId:'kodub_'+(endsAt-604800000)},'---'],[{trackId:hash(456)},'---'],
    [{at:endsAt},'---'],[{at:endsAt-604800001},'---'],[{at:clock+1},'---'],[{timeMs:0},'---']
  ]){
    const f=fixture('kodub',{viewer:accountId,saved:{...run,...change}});
    const p={...f.period,id:run.periodId,startsAt:endsAt-604800000,endsAt};
    f.bridge.normalKodubPeriod=()=>p;
    f.bridge.eventTabMatches=id=>id===accountId;
    const card=f.document.createElement('div'),pb=f.document.createElement('div');
    card.dataset.kodubIdentity=trackId+'@'+new Date(endsAt).toISOString();
    pb.className='personal-best';pb.append(f.document.createTextNode('29.836 12th'));
    card.append(pb);
    const timer=()=>pb.firstChild.children[1].textContent;
    f.ui.syncKodubRecord(card);
    assert.equal(timer(),expected,JSON.stringify(change));
    assert.equal(pb.children.length,1,'never reuse an ordinary trophy');
    const rendered=pb.firstChild;
    f.ui.syncKodubRecord(card);
    assert.equal(pb.firstChild,rendered,'a repeated menu tick should not rebuild the clock');
    f.viewer=hash(78);f.ui.syncKodubRecord(card);assert.equal(timer(),'---');
    f.viewer=accountId;f.ui.syncKodubRecord(card);assert.equal(timer(),expected);
    f.bridge.eventTabMatches=()=>false;f.ui.syncKodubRecord(card);assert.equal(timer(),'---');
    f.clean();
  }
});

test('mounted Kodub timer follows tab owner and saved record changes without a menu rebuild',()=>{
  const endsAt=Date.UTC(2026,11,13,20),accountId=hash(77),trackId=hash(999);
  for(const suffix of ['.000Z','Z']){
    const saved={accountId,periodId:'kodub_'+endsAt,trackId,at:clock-2000,timeMs:30302};
    const f=fixture('kodub',{viewer:accountId,saved});
    f.bridge.normalKodubPeriod=()=>({...f.period,id:saved.periodId,startsAt:endsAt-604800000,endsAt});
    f.bridge.eventTabMatches=id=>id===accountId;
    const card=f.document.createElement('div'),pb=f.document.createElement('div');
    card.className='sq-kodub-weekly';
    card.dataset.kodubIdentity=trackId+'@'+new Date(endsAt).toISOString().replace('.000Z',suffix);
    pb.className='personal-best';
    const row=f.document.createElement('div'),text=f.document.createElement('span');
    text.textContent='29836';row.append(f.document.createElement('img'),text);pb.append(row);
    card.append(pb);f.document.body.append(card);
    const timer=()=>pb.firstChild.children[1].textContent;
    f.ui.syncKodubRecord(card);
    assert.equal(timer(),'30302','event timer instead of the native track timer');
    f.viewer=hash(78);f.ui.accountVisitChanged();
    assert.equal(timer(),'---','a mounted card must not keep the old account time');
    f.viewer=accountId;f.ui.accountVisitChanged();
    assert.equal(timer(),'30302');
    saved.timeMs=29985;f.storage({key:'polytrack-062-events-v1-best'});
    assert.equal(timer(),'29985');
    saved.at=endsAt;f.storage({key:'polytrack-062-events-v1-best'});
    assert.equal(timer(),'---');
    f.clean();
  }
});

test('next Kodub assignment opens with no standings or receipt, never ranks a waiting PB',async()=>{
  const f=upcomingKodub();
  assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),true);
  assert.equal(f.query('.total-players').textContent,'Event standings');
  assert.match(f.query('.container').textContent,/Leaderboard updates with the next snapshot/);
  assert.equal(f.query('button.main'),null);
  assert.equal(f.query('button.watch').disabled,true);
  assert.equal(f.ui.captureReady(),false);assert.deepEqual(f.opens,[f.period.trackId]);
  assert.equal(f.captureHooks,undefined);f.clickSide('button.play',()=>{},()=>{});
  f.root.remove();f.ui.tick({cachedOnly:true});f.clean();
});
test('unpublished preview cannot replace identity or revive a retired assignment',async()=>{
  for(const change of [f=>{f.selection.trackId=hash(80);},f=>{f.selection=null;},
    f=>{f.selection.enabled=false;},f=>{f.selection.archived=true;},f=>{f.selection.historyOnly=true;},
    f=>{f.answer.publishedAt=f.period.startsAt;},f=>{f.answer.capture=f.capture;},
    f=>{f.valid=false;},f=>{f.answer.assignment=Object.freeze({...f.period,id:'old'});}]) {
    const f=upcomingKodub();change(f);
    assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),false);
    assert.deepEqual(f.opens,[]);f.clean();
  }
  const f=upcomingKodub();assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),true);
  f.selection.trackId=hash(101);f.ui.tick({cachedOnly:true});
  assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId),false);
  f.selection.trackId=f.period.trackId;f.ui.tick({cachedOnly:true});
  assert.equal(f.ui.isTrackNavigationCurrent(f.period.trackId),false);f.clean();
});

test('new Kodub competition refuses unsupported launch origins and rechecks the schedule on retry',async()=>{
  for(const invalidation of ['disabled','visit',null]){
    const f=upcomingKodub();f.viewer=hash(25);let launches=0,checks=0;
    f.bridge.eventLaunchAllowed=()=>{checks++;return false;};
    f.bridge.openTrack=id=>{f.mount(id);f.root.__pt062EventWatch.practice=()=>{if(++launches===1)throw Error('refused');};return true;};
    assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),true);
    const click=()=>f.clickSide('button.play',()=>{},()=>{});
    const before=checks;
    click();await nextTask();assert.equal(launches,0);assert.equal(checks,before+1);
    assert.match(f.query('h3').textContent,/Open the official Ranked/i);
    if(invalidation==='disabled')f.selection.enabled=false;
    if(invalidation==='visit')f.visit='guest-visit-2';
    click();await nextTask();assert.equal(launches,0);assert.equal(checks,before+(invalidation?1:2));
    f.clean();
  }
});

for(const kind of ['daily','weekly','kodub'])test(kind+': competitive Play never silently starts guest practice',async()=>{
  const f=fixture(kind,{viewer:'guest-offline-001'});
  f.bridge.eventLaunchAllowed=()=>true;
  let practices=0;
  f.bridge.openTrack=id=>{f.mount(id);f.root.__pt062EventWatch.practice=()=>{practices++;};return true;};
  assert.equal(await f.open(),true);
  f.clickSide('button.play',()=>{},()=>{});await nextTask();
  assert.equal(practices,0);assert.match(f.query('h3').textContent,/Select your racer/);
  assert.equal(f.query('.sq-timed-practice'),null);
  assert.doesNotMatch(f.query('h3').textContent+' '+f.board.title,/practice/i);f.clean();
});

test('snapshot outage can open only the independently matching active assignment, without rows',async()=>{
  for(const allowed of [false,true]){
    const f=upcomingKodub();
    f.bridge.readInterimEvent=async()=>null;
    f.bridge.eventScheduled=async p=>allowed&&p.id===f.selection.id&&p.trackId===f.selection.trackId;
    assert.equal(await f.ui.openFeaturedKodub(featured(f),()=>true),allowed);
    if(allowed){
      assert.equal(f.query('button.main'),null);
      assert.equal(f.query('button.watch').disabled,true);
      assert.match(f.query('.container').textContent,/load leaderboard/);
      assert.equal(f.query('button.play').disabled,false);
    }
    f.clean();
  }
});

for(const kind of ['daily','weekly','kodub']){
  test(kind+': a retained finish is still a personal time after replay eviction, not a playable or ranked ghost',async()=>{
    const saved={periodId:kind+'-fixture',accountId:hash(500),trackId:hash(999),attemptId:'first',
      at:clock-30000,timeMs:30302,carStyle:''};
    for(const mode of ['mine','otherTab','wrongCourse','wrongOwner','wrongWeek','late','future','newerPublished']){
      const best={...saved};
      if(mode==='wrongCourse')best.trackId=hash(997);
      if(mode==='wrongOwner')best.accountId=hash(503);
      if(mode==='wrongWeek')best.periodId+='-stale';
      if(mode==='late')best.at=clock-3600001;
      if(mode==='future')best.at=clock+1;
      const f=fixture(kind,{size:0,viewer:saved.accountId,saved:best,recording:false});
      f.bridge.eventTabMatches=()=>mode!=='otherTab';
      if(mode==='newerPublished')f.capture.rows.push({accountId:saved.accountId,verified:true,
        physicsVerified:true,replayIntegrityVerified:true,submittedAt:clock-100000,rank:1,timeMs:29200});
      assert.equal(await f.open(),true,mode);
      const shown=()=>f.query('.sq-event-personal').children[0].children[1].textContent;
      assert.equal(shown(),mode==='mine'?'30302':mode==='newerPublished'?'29200':'---',mode);
      assert.equal(f.query('button.watch').disabled,true);
      assert.equal(f.rows().filter(b=>b.dataset.sqEventDevice==='true'&&!b.disabled).length,0);
      if(mode!=='newerPublished')assert.equal(f.query('.sq-event-personal').children.length,1);
      if(mode==='mine'){
        assert.match(f.query('.total-players').textContent,/0 verified/);
        best.timeMs=30001;best.attemptId='second';f.storage({key:'polytrack-062-events-v1-best'});
        assert.equal(shown(),'30001');
        best.periodId+='-retired';f.storage({key:'polytrack-062-events-v1-best'});
        assert.equal(shown(),'---');
      }
      f.clean();
    }
  });
  test(kind+': event PB uses its own time and selectable replay, not the all-time widget',async()=>{
    const saved={periodId:kind+'-fixture',accountId:hash(500),trackId:hash(999),attemptId:'saved',
      finishedAt:clock-600000,endsAt:clock+3600000,timeMs:30302,frames:30302,
      replay:'Zm9v',carStyle:'',replayHash:'2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae'};
    for(const mode of ['empty','blocked','earlier','published','differentAttempt','differentPlayer','differentCourse','differentPeriod','otherTab','replacement']){
      const f=fixture(kind,{size:0,saved,viewer:mode==='differentPlayer'?hash(501):saved.accountId,
        trackId:mode==='differentCourse'?hash(888):saved.trackId});
      const mount=f.mount;
      f.mount=id=>{mount(id);f.root.__pt062EventWatch.practice=()=>assert.fail('Selection must not auto-launch');};
      if(mode==='differentPeriod')f.period.id+='-next';
      f.bridge.displayName=(id,name)=>name||(id===saved.accountId?'My racer':'Different racer');
      if(mode==='blocked')f.bridge.eventRecordingName=(id,value)=>{
        assert.equal(id,saved.accountId);
        assert.equal(value.accountId,saved.accountId);
        assert.equal(value.attemptId,saved.attemptId);
        assert.equal(value.periodId,saved.periodId);
        return 'Restored name';
      };
      f.bridge.eventTabMatches=id=>id===f.viewer&&mode!=='otherTab';
      if(mode==='blocked'){
        f.bridge.normalKodubPeriod=()=>f.period;
        f.bridge.eventScheduled=async p=>p.id===saved.periodId&&p.trackId===saved.trackId;
        f.bridge.readInterimEvent=async()=>null;
      }
      if(['earlier','published','differentAttempt'].includes(mode)){
        f.capture.rows.push({accountId:saved.accountId,verified:true,physicsVerified:true,replayIntegrityVerified:true,
          submittedAt:saved.finishedAt,rank:1,timeMs:mode==='earlier'?35000:saved.timeMs,
          attemptId:mode==='published'?saved.attemptId:'other',replayHash:saved.replayHash});
      }
      await f.ui.prepareCapture();
      assert.equal(await f.open(),true,mode);
      const ordinary=f.query('.personal-best');
      ordinary.textContent='00:29.836 12th (1.0195%)';
      const panel=f.query('.sq-event-personal');
      const other=['differentPlayer','differentCourse','differentPeriod','otherTab'].includes(mode);
      assert.equal(panel.children[0].children[1].textContent,other?'---':'30302',mode);
      const device=f.rows().filter(button=>button.dataset.sqEventDevice==='true');
      assert.equal(device.length,other||mode==='published'?0:1,mode);
      if(device.length){
        assert.equal(device[0].value.name,mode==='blocked'?'Restored name':'My racer',mode);
        assert.equal(device[0].value.pending,true);
        assert.equal(device[0].querySelector('.verified-state'),null);
        assert.equal(panel.children.length,1,'no placement slot without an exact comparison');
        assert.equal(device[0].getAttribute('aria-label').includes('Unranked'),true);
        assert.equal(device[0].value.runVerified,false);
        assert.equal(device[0].disabled,false);
        device[0].click();assert.equal(f.query('button.watch').disabled,false);
        device[0].click();assert.equal(f.query('button.watch').disabled,true);
      }
      if(mode==='empty')assert.match(f.query('.total-players').textContent,/0 verified/);
      if(mode==='published')assert.equal(f.rows().filter(b=>b.value).length,1);
      if(mode==='replacement'){
        device[0].click();
        assert.equal(f.query('button.watch').disabled,false);
        saved.attemptId='faster';saved.timeMs=saved.frames=29900;saved.replay='YmFy';
        f.storage({key:'polytrack-062-events-v1-best'});
        assert.equal(f.query('button.watch').disabled,true);
        assert.equal(f.query('.sq-event-personal').children[0].children[1].textContent,'29900');
        const replacement=f.rows().find(b=>b.dataset.sqEventDevice);
        assert.equal(replacement.value.attemptId,'faster');
        device[0].click();assert.equal(f.query('button.watch').disabled,true);
        replacement.click();assert.equal(f.query('button.watch').disabled,false);
      }
      assert.equal(ordinary.textContent,'00:29.836 12th (1.0195%)');
      assert.deepEqual(f.forbidden,[]);
    }
  });
}

for(const kind of ['daily','weekly','kodub'])test(kind+': a delayed digest only joins the exact published attempt',async()=>{
  for(const mismatch of ['none','attempt','replay']){
    const gate=Promise.withResolvers();
    const saved={periodId:kind+'-fixture',accountId:hash(500),trackId:hash(999),attemptId:'saved',
      finishedAt:clock-600000,endsAt:clock+3600000,timeMs:30302,frames:30302,replay:'Zm9v',carStyle:''};
    let digests=0;
    const f=fixture(kind,{size:0,saved,crypto:{subtle:{async digest(algorithm,bytes){
      digests++;
      await gate.promise;
      assert.equal(algorithm,'SHA-256');
      return createHash('sha256').update(bytes).digest();
    }}}});
    const mount=f.mount;
    f.mount=id=>{mount(id);f.root.__pt062EventWatch.practice=()=>assert.fail('No automatic launch');};
    f.bridge.eventTabMatches=id=>id===f.viewer;
    f.capture.rows.push({accountId:saved.accountId,verified:true,physicsVerified:true,replayIntegrityVerified:true,
      submittedAt:saved.finishedAt,rank:1,timeMs:saved.timeMs,attemptId:mismatch==='attempt'?'other':saved.attemptId,
      replayHash:createHash('sha256').update(mismatch==='replay'?'YmFy':saved.replay).digest('hex')});
    await f.ui.prepareCapture();
    assert.equal(await f.open(),true);
    const personal=()=>f.rows().find(b=>b.dataset.sqEventDevice==='true');
    assert.ok(personal());
    assert.equal(digests,1);
    gate.resolve();
    await nextTask();
    assert.equal(!!personal(),mismatch!=='none',mismatch);
    assert.equal(f.rows().filter(b=>b.value).length,mismatch==='none'?1:2,mismatch);
    assert.equal(digests,1);
    assert.deepEqual(f.forbidden,[]);
    f.clean();
  }
});
