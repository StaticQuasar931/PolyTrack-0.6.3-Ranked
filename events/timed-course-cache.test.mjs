import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const start=source.indexOf('    function eventCourseForWatch(');
const end=source.indexOf('    XMLHttpRequest.prototype.send =',start);
assert.ok(start>0&&end>start);
const launch=source.indexOf('  function startEventRace(');
const afterLaunch=source.indexOf('\n  }',launch);
assert.ok(launch>0&&afterLaunch>launch);
const code=source.slice(launch,afterLaunch+4)+'\n'+source.slice(start,end)+'\neventCourseForWatch';
const baseURI='https://ranked.invalid/play/';
const catalog=new Map(['daily','weekly','replacement'].map(id=>[id,{id,trackUrl:id+'.track'}]));

function tab(data=new Map()){
  const opened=[],released=[];
  class AssetURL extends URL{
    static createObjectURL(blob){opened.push(blob);return 'blob:local-'+opened.length;}
    static revokeObjectURL(url){released.push(url);}
  }
  const ctx={
    window:{__pt062NativeEventLaunchVersion:1},pendingEventLaunch:null,activeRankedAccountId:()=>'owner',
    URL:AssetURL,Blob,document:{baseURI},TRACK_CATALOG:catalog,navigator:{onLine:true},
    eventUi:{isTrackNavigationCurrent:id=>id===ctx.current},
    sessionStorage:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)},
    __pt062WebpackRequire:()=>()=>({A:{fromExportString(text){
      if(text==='bad')throw Error('Broken course');
      return {trackData:{getId:()=>text.split(':')[0]}};
    }}}),
    originalOpen(method,url,async){this.hit={method,url,async};}
  };
  const intercept=vm.runInNewContext(code,ctx);
  function request(id,opts={}){
    ctx.current=opts.current||id;
    const xhr=new EventTarget();
    xhr.__extUrlObj=new URL(opts.url||id+'.track',baseURI);
    xhr.__extMethod=opts.method||'GET';
    intercept(xhr);
    return xhr;
  }
  function load(id,responseText=id+':course',extra={}){
    const xhr=request(id,{current:extra.current});
    Object.assign(xhr,{responseText,status:200,responseURL:xhr.__extUrlObj.href},extra);
    xhr.dispatchEvent(new Event('load'));
    return xhr;
  }
  return {ctx,request,load,opened,released,data};
}

test('Watch can use the saved course after reload even if the browser reports online during a track outage',async()=>{
  const first=tab();
  assert.equal(first.load('weekly').hit,undefined);
  const restored=tab(first.data);
  const xhr=restored.request('weekly');
  assert.deepEqual(xhr.hit,{method:'GET',url:'blob:local-1',async:true});
  assert.equal(await restored.opened[0].text(),'weekly:course');
  xhr.dispatchEvent(new Event('loadend'));
  xhr.dispatchEvent(new Event('loadend'));
  assert.deepEqual(restored.released,['blob:local-1']);
});

test('Daily, Weekly and the separately authenticated Kodub cache do not evict each other',async()=>{
  const data=new Map([['polytrack-062-event-course-v1','kodub-control']]);
  const a=tab(data);
  a.load('daily');a.load('weekly');
  const b=tab(data);
  b.ctx.navigator.onLine=false;
  assert.ok(b.request('weekly').hit);
  assert.ok(b.request('daily').hit);
  assert.deepEqual(await Promise.all(b.opened.map(x=>x.text())),['weekly:course','daily:course']);
  assert.equal(data.get('polytrack-062-event-course-v1'),'kodub-control');
  a.load('replacement');
  assert.equal(b.request('daily').hit,undefined);
  assert.ok(b.request('replacement').hit);
});

test('ordinary tracks, stale visits, unlisted URLs and other methods do not consume an event course',()=>{
  const t=tab();t.load('weekly');t.ctx.navigator.onLine=false;
  for(const opts of [{current:'normal'},{current:'daily'},{url:'unlisted.track'},
    {url:'https://other.invalid/play/weekly.track'},{url:'weekly.track?other'},{method:'POST'}])
    assert.equal(t.request('weekly',opts).hit,undefined);
  assert.equal(t.opened.length,0);
});

test('wrong decoded ID, oversized, corrupt, redirected and refused responses fall back and can recover',()=>{
  for(const [value,extra] of [['daily:course'],['bad'],[''],['weekly:'+('x'.repeat(524289))],
    ['weekly:untrusted',{status:503}],['weekly:untrusted',{responseURL:baseURI+'other.track'}]]){
    const t=tab();t.load('weekly',value,extra);
    t.ctx.navigator.onLine=false;
    assert.equal(t.request('weekly').hit,undefined);
    t.ctx.navigator.onLine=true;
    assert.equal(t.load('weekly').hit,undefined);
    t.ctx.navigator.onLine=false;
    assert.ok(t.request('weekly').hit);
  }
});

test('unavailable storage never blocks the original request or a clean refill',()=>{
  const t=tab();const original=t.ctx.sessionStorage;
  t.ctx.sessionStorage={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
  assert.equal(t.load('weekly').hit,undefined);
  t.ctx.sessionStorage=original;t.load('weekly');
  for(const key of t.data.keys())t.data.set(key,'{invalid');
  assert.equal(t.load('weekly').hit,undefined);
  t.ctx.navigator.onLine=false;
  assert.ok(t.request('weekly').hit);
});

test('a course already loaded by the menu is retained only for the matching active event',()=>{
  const t=tab();
  t.load('weekly','weekly:course',{current:'menu'});
  assert.equal(t.data.size,0);
  const launch={accountId:'owner',trackId:'weekly',endsAt:Date.now()+60000};
  t.ctx.current='weekly';
  assert.throws(()=>t.ctx.startEventRace(launch,()=>{},()=>false),/context changed/);
  assert.equal(t.data.size,0);
  t.ctx.startEventRace(launch,()=>{},()=>true);
  assert.ok(tab(t.data).request('weekly').hit);
});

test('a late course response cannot displace a current event or be selected for a different one',()=>{
  const t=tab();
  const late=t.request('weekly');
  t.load('daily');
  const saved=[...t.data.entries()];
  Object.assign(late,{responseText:'weekly:late',responseURL:late.__extUrlObj.href,status:200});
  late.dispatchEvent(new Event('load'));
  assert.deepEqual([...t.data.entries()],saved);
  assert.equal(tab(t.data).request('weekly').hit,undefined);
  assert.ok(tab(t.data).request('daily').hit);
});
