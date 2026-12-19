import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';

const app=readFileSync(process.env.PB_XHR_APP||new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const from=app.indexOf('  function hookLegacyNetworking(){');
const to=app.indexOf('  function triggerRankedButtonSpawn(',from);
assert.ok(to>from&&from>=0);
function environment({visuals=null}={}){
  const blobs=new Map(),queue=[],opens=[],sends=[],claimed=[];
  let next=0;
  class MockBlob{constructor(parts){this.data=parts.join('');}}
  class Xhr{
    constructor(){this.readyState=0;this.handlers=new Set();}
    open(_method,url){this.url=url;opens.push(url);this.readyState=1;this.onreadystatechange?.({});}
    send(){const url=this.url;const data=blobs.get(url);sends.push({url,data});
      queue.push(()=>{
        if(url!==this.url)return;
        this.readyState=4;this.status=200;this.responseText=data;this.onreadystatechange?.({});
        for(const item of Array.from(this.handlers)){if(item.once)this.handlers.delete(item);item.listener();}
      });
    }
    abort(){this.readyState=0;this.url=null;}
    addEventListener(_event,listener,{once}={}){this.handlers.add({listener,once});}
    removeEventListener(_event,listener){for(const item of this.handlers)if(item.listener===listener)this.handlers.delete(item);}
  }
  const sdk={fetch:()=>assert.fail('no network')};
  const url={createObjectURL:value=>{const key='blob:'+ ++next;blobs.set(key,value.data);return key;},
    revokeObjectURL:key=>blobs.delete(key)};
  const sandbox={startEventRace(){},armedPbCourse:null,window:sdk,XMLHttpRequest:Xhr,Blob:MockBlob,URL:url,parseTarget:str=>new URL(str),compatibilityCloudTarget:()=>false,
    shouldMock:()=>true,log:()=>{},trackWindowOwner:()=>null,claimNativePbXHR:()=>claimed.shift()??null,
    mockPayload:()=>assert.fail('this test uses the real claimed delivery path'),ensureNativeCarVisuals:()=>{},
    nativeGhostRaceClick:true,ghostLaunch:{},nativeRecordingEpoch:1,currentTrackLoadState:{trackId:'track'},rankedTrackNavigationEpoch:1,
    trackLoadGeneration:1,activeRankedAccountId:()=> 'user',ghostAccountVisit:1,ghostAuthVisit:1,
    nativeCarVisualsRequest:visuals,nativeCarVisuals:null,nativeReplayOwner:Symbol()};
  runInNewContext(app.slice(from,to)+'\nhookLegacyNetworking();',sandbox);
  const step=()=>new Promise(resolve=>setImmediate(resolve));
  const request='https://vps.kodub.com/v6/recordings?version=0.6.3&ids=';
  function start(xhr,id,response,guard=()=>true){
    claimed.push(response===null?null:{response,guard});
    xhr.open('GET',request+id,true);
    xhr.send();
  }
  function flush(){for(const fn of queue.splice(0))fn();}
  return {xhr:new Xhr(),start,flush,step,opens,sends,blobs,sandbox};
}
const row=(recording,frames,verifiedState)=>({recording,frames,verifiedState});
for(const disposition of ['resolve','reject']){
  test('same XHR retry ignores late old '+disposition,async()=>{
    const f=environment(),stalled=Promise.withResolvers(),seen=[];
    f.xhr.onreadystatechange=()=>{if(f.xhr.readyState===4)seen.push(JSON.parse(f.xhr.responseText));};
    f.start(f.xhr,'100,200',stalled.promise);
    f.xhr.abort();
    const expected=[row('rival-2',313,1),row('self-2',511,0)];
    f.start(f.xhr,'300,400',Promise.resolve(expected));
    await f.step();
    const openAfterRetry=f.opens.length;
    if(disposition==='resolve')stalled.resolve([row('old',700,0)]);
    else stalled.reject(Error('old request failed'));
    await f.step();
    assert.equal(f.opens.length,openAfterRetry,'late old work must not reopen the reused XHR');
    assert.equal(f.sends.length,1,'only the newer claimed response is sent');
    f.flush();
    assert.deepEqual(seen,[expected]);
    assert.equal(f.blobs.size,0);
  });
}
test('reopen while visuals are pending prevents the old send and releases the old blob',async()=>{
  const visuals=Promise.withResolvers(),f=environment({visuals:visuals.promise}),seen=[];
  f.xhr.onreadystatechange=()=>{if(f.xhr.readyState===4)seen.push(JSON.parse(f.xhr.responseText));};
  f.start(f.xhr,'100,200',Promise.resolve([row('old',700,0)]));
  await f.step();
  assert.equal(f.sends.length,0);
  assert.equal(f.blobs.size,1);
  f.xhr.abort();
  assert.equal(f.blobs.size,0);
  const expected=[row('later',502,1)];
  f.start(f.xhr,'300',Promise.resolve(expected));
  visuals.resolve();
  await f.step();
  assert.equal(f.sends.length,1);
  f.flush();
  assert.deepEqual(seen,[expected]);
});
test('reopening without explicit abort retires the old claimed response',async()=>{
  const f=environment(),old=Promise.withResolvers();
  f.start(f.xhr,'100',old.promise);
  f.start(f.xhr,'200',Promise.resolve([row('only',612,1)]));
  await f.step();
  old.resolve([row('old',500,1)]);
  await f.step();
  assert.equal(f.sends.length,1);
});
test('scope loss at DONE keeps only the denial until its own terminal delivery',async()=>{
  const f=environment(),seen=[];
  f.xhr.onreadystatechange=()=>{if(f.xhr.readyState===4)seen.push(JSON.parse(f.xhr.responseText));};
  f.start(f.xhr,'100,200',Promise.resolve([row('authorized-before-read',700,0)]),()=>{
    if(f.xhr.readyState===4)throw Error('retired replay scope');
    return true;
  });
  await f.step();
  f.flush();
  assert.deepEqual(seen,[],'original proof bytes must not reach the native caller');
  assert.deepEqual([...f.blobs.values()],['null'],'old loadend must not revoke the denial response');
  f.flush();
  assert.deepEqual(seen,[null]);
  assert.equal(f.blobs.size,0);
});

test('one validated course handoff belongs to the selected PB visit, not Play, other visits or events',async t=>{
  const url='https://game.example/tracks/official/summer1.track';
  for(const scenario of ['owner','ordinary ID','other ghost','Play','account','auth','board','launch','event','wrong id','wrong url','wrong code','bad JSON','too large','no storage']){
    await t.test(scenario,async()=>{
      const f=environment(),s=f.sandbox;
      s.URL=Object.assign(class extends URL {},s.URL);
      s.TRACK_CATALOG=new Map([['track',{id:'track',trackUrl:url}]]);
      s.document={baseURI:'https://game.example/'};
      s.eventUi={isTrackNavigationCurrent:()=>scenario==='event'};
      s.__pt062WebpackRequire=()=>id=>id===9117?{A:{fromExportString:code=>({trackData:{getId:()=>code==='good'?'track':'other'}})}}:null;
      s.sessionStorage={getItem(key){
        if(key!=='polytrack-062-last-pb-course-v1')return null;
        if(scenario==='no storage')throw Error('disabled');
        if(scenario==='bad JSON')return '{';
        return JSON.stringify({id:scenario==='wrong id'?'other':'track',url:scenario==='wrong url'?url+'x':url,
          code:scenario==='wrong code'?'bad':scenario==='too large'?'x'.repeat(262145):'good'});
      }};
      s.shouldMock=target=>target.pathname.endsWith('/recordings');
      if(scenario!=='Play'){
        const answer=Promise.resolve([row('result',700,0)]);
        const ordinary=scenario==='ordinary ID'||scenario==='other ghost';
        if(ordinary){
          s.armedPbCourse=scenario==='ordinary ID'?'track':null;
          s.mockPayload=()=>answer;
        }
        f.start(f.xhr,'123',ordinary?null:answer);s.armedPbCourse=null;
        await f.step();f.flush();
      }
      if(scenario==='account')s.ghostAccountVisit++;
      if(scenario==='auth')s.ghostAuthVisit++;
      if(scenario==='board')s.trackLoadGeneration++;
      if(scenario==='launch')s.ghostLaunch={};
      const read=()=>{
        const x=new s.XMLHttpRequest();x.open('GET',url,true);x.send();
        const target=f.sends.at(-1);f.flush();
        assert.equal(f.blobs.size,0);return target;
      };
      const expected=scenario==='owner'||scenario==='ordinary ID';
      const target=read();
      if(expected)assert.equal(target.data,'good');else assert.equal(target.url,url);
      assert.equal(read().url,url,'no leaking the handoff into a second request');
    });
  }
});
