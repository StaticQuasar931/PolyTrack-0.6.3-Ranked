import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import vm from'node:vm';
const source=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8'),start=source.indexOf('  function deferProfileHubRefresh('),end=source.indexOf('\n  function openRankedProfile(',start),code=source.slice(start,end);
function fixture(){const hub=new EventTarget();hub.open=true;hub.dataset={accountId:'self'};const content={isConnected:true,__achievementCleanup:{dialog:hub}},popup={dataset:{profileUser:'self'},visible:true},calls=[];const c=vm.createContext({setTimeout,cleanUserId:v=>v,activeRankedAccountId:()=>c.account,document:{getElementById:()=>popup},isElementVisible:v=>v.visible,openRankedProfile:id=>calls.push(id),account:'self'});vm.runInContext(code,c);return{hub,content,popup,c,calls};}
test('late refresh waits for hub close and coalesces without replacing controls',async()=>{const f=fixture();assert.equal(f.c.deferProfileHubRefresh(f.content,'self'),true);assert.equal(f.c.deferProfileHubRefresh(f.content,'self'),true);assert.equal(f.calls.length,0);f.hub.open=false;f.hub.dispatchEvent(new Event('close'));await new Promise(r=>setTimeout(r,5));assert.deepEqual(f.calls,['self']);});
test('account switches and different profiles never defer',()=>{const f=fixture();assert.equal(f.c.deferProfileHubRefresh(f.content,'other'),false);f.c.account='other';assert.equal(f.c.deferProfileHubRefresh(f.content,'self'),false);});
test('closing outer profile or replacing content cannot reopen it after modal cleanup',async()=>{for(const mode of ['hidden','detached','switched']){const f=fixture();f.c.deferProfileHubRefresh(f.content,'self');if(mode==='hidden')f.popup.visible=false;else if(mode==='detached')f.content.isConnected=false;else f.c.account='other';f.hub.dispatchEvent(new Event('close'));await new Promise(r=>setTimeout(r,5));assert.deepEqual(f.calls,[]);}});

test('late profile hydration only repaints the latest visible visit once',async()=>{
  const begin=source.indexOf('  function openRankedProfile(');
  const end=source.indexOf('  function renderEntries(',begin);
  assert.ok(begin>=0&&end>begin);
  for(const mode of ['current','viewer','auth','closed','different racer','late placement','event placeholder','event after switch']){
    const content={dataset:{}},popup={dataset:{profileUser:mode.startsWith('event')?'previous':'racer'},visible:true};
    const result=Promise.withResolvers(),placement=Promise.withResolvers();
    const calls=[];
    const c=vm.createContext({
      document:{getElementById:id=>id==='overallProfilePopup'?popup:content,querySelector:()=>content},
      compactProfilePresentationLoad:true,practiceObserver:null,overallEntriesCache:[],
      deferProfileHubRefresh:()=>false,cleanUserId:id=>id,activeRankedAccountId:()=> 'viewer',
      ghostAccountVisit:1,ghostAuthVisit:1,profileSnapshotResults:new Map(),
      loadProfileSnapshotResults:id=>id==='racer'?result.promise:Promise.resolve(false),
      warmProfileLocalPlacements:()=>placement.promise,localPlannerProfileEntry:()=>null,
      rankedFilterSnapshotMeta:{},applyPersonalFilters:()=>({active:false}),
      closeProfilePodiumDetails:()=>{},openRankedDialog:node=>{node.visible=true;},
      overallCategory:mode.startsWith('event')?'events':'overall',isElementVisible:node=>node.visible
    });
    vm.runInContext(source.slice(begin,end),c);
    const render=c.openRankedProfile;
    c.openRankedProfile=id=>calls.push(id);
    render('racer');render('racer');render('racer');
    if(mode.startsWith('event')){
      assert.match(content.innerHTML,/Ranked profile unavailable/);
      assert.equal(popup.dataset.profileUser,'racer');
      if(mode==='event after switch')popup.dataset.profileUser='other';
    }
    if(mode==='viewer')c.ghostAccountVisit+=2;
    if(mode==='auth')c.ghostAuthVisit++;
    if(mode==='closed')popup.visible=false;
    if(mode==='different racer')popup.dataset.profileUser='other';
    result.resolve(true);
    await new Promise(resolve=>setImmediate(resolve));
    if(mode==='late placement')c.ghostAccountVisit+=2;
    placement.resolve(false);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls,(mode==='current'||mode==='event placeholder')?['racer']:[],mode);
  }
});
