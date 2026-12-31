'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'verify.cjs'),'utf8');
const start=source.indexOf('async function simulate('),end=source.indexOf('\nasync function verifyBatch(',start);
assert(start>=0&&end>start);

function fixture({determinations=[],validations=[],workerError=false,disposeError=false}={}){
  const state={created:0,disposed:0,checks:0,validated:0};let context;
  class Validator{
    constructor(){state.created++;}
    async testDeterminism(){state.checks++;return determinations.length?determinations.shift():true;}
    async validate(){state.validated++;const value=validations.length?validations.shift():true;if(value instanceof Error)throw value;if(workerError)context.__nativeWorkerError=true;return value;}
    dispose(){state.disposed++;if(disposeError)throw Error('dispose failed');}
  }
  const trackId='a'.repeat(64),track={getId:()=>trackId};
  context=vm.createContext({__tracks:new Map([[trackId,track]]),__trustedInit:{trackParts:[]},__workers:[],__nativeWorkerError:false,
    __vrRequire:id=>({A:id===5220?Validator:id===1754?{deserialize:()=>({})}:class Time{constructor(value){this.value=value;}}})});
  const simulate=vm.runInContext(source.slice(start,end)+';simulate;',context);
  const run=()=>simulate({page:{evaluate:(fn,args)=>fn(args)}},{trackId,replay:'saved bytes',timeMs:1000});
  return {state,context,run};
}
test('batch-local validator is reused but every replay executes native validation and two determinism checks',async()=>{
  const f=fixture();assert.equal((await f.run()).status,'verified');assert.equal((await f.run()).status,'verified');
  assert.deepEqual(f.state,{created:1,disposed:0,checks:4,validated:2});
});
test('a mismatch does not contaminate a subsequent exact replay',async()=>{
  const f=fixture({validations:[false,true]});assert.equal((await f.run()).status,'mismatch');assert.equal((await f.run()).status,'verified');
  assert.equal(f.state.created,1);assert.equal(f.state.validated,2);
});
test('failed initial determinism disposes the worker and requires fresh validation state',async()=>{
  const f=fixture({determinations:[false,true,true]});assert.equal((await f.run()).reason,'determinism_failed');assert.equal(f.context.__batchValidator,null);
  assert.equal((await f.run()).status,'verified');assert.equal(f.state.created,2);assert.equal(f.state.disposed,1);
});
test('post-result cleanup failure cannot return a positive proof or retain a validator',async()=>{
  for(const options of [{determinations:[true,false]},{workerError:true},{validations:['invalid']},{validations:[Error('native failed')]}]){
    const f=fixture(options);await assert.rejects(f.run());assert.equal(f.context.__batchValidator,null);assert.equal(f.state.disposed,1);
  }
});
test('a throwing disposer still clears the cached instance',async()=>{
  const f=fixture({validations:[Error('native failed')],disposeError:true});await assert.rejects(f.run(),/dispose failed/);assert.equal(f.context.__batchValidator,null);
});
test('Worker error and messageerror are tracked without changing trusted Init capture',async()=>{
  let script;
  const page={on(){},async addInitScript(fn){script=fn;throw Error('captured bootstrap');}};
  const context={async route(){},async routeWebSocket(){},async newPage(){return page;}};
  await assert.rejects(require('./verify.cjs')._internals.initialize({browser:{async newContext(){return context;}}},{},'http://127.0.0.1'),/captured bootstrap/);
  class NativeWorker{constructor(){this.listeners={};}addEventListener(name,fn){this.listeners[name]=fn;}postMessage(){} }
  const sandbox=vm.createContext({Worker:NativeWorker});vm.runInContext('('+script.toString()+')()',sandbox);
  const worker=vm.runInContext("new Worker('simulation_worker.bundle.js')",sandbox);
  assert.equal(sandbox.__workers.length,1);worker.postMessage({messageType:0,trackParts:['trusted']});assert.deepEqual([...sandbox.__trustedInit.trackParts],['trusted']);
  worker.listeners.error();assert.equal(sandbox.__nativeWorkerError,true);sandbox.__nativeWorkerError=false;worker.listeners.messageerror();assert.equal(sandbox.__nativeWorkerError,true);
});
test('render suspension follows trusted Init and remains outside the native worker simulation',()=>{
  const ready=source.indexOf('await page.waitForFunction'),pause=source.indexOf('globalThis.requestAnimationFrame = () => 0');
  assert(ready>=0&&pause>ready&&pause<start);assert(!source.slice(start,end).includes('requestAnimationFrame'));
  assert(source.includes('await terminate(session, { graceful: !session.dead });'));
});
test('only the three reviewed course records separate this verifier from the lifecycle audit',()=>{
 const crypto=require('node:crypto'),audit=require('./validator-lifecycle-audit.json');
 const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
 assert.equal(require('./verify.cjs').verifierFingerprint,'64dc633d839174a6b028537b7491dca633344e2f99b1bb569c2ed10d9069c8ad');
 assert.equal(audit.currentFingerprint,'c4afb33f1a05816cfd54cd45a19094925f75a10daa393bc9945fcc31e1708375');
 assert.equal(audit.previousFingerprint,'3fd07e5bdf54fec2e699e88e6e507c9cff77eb4f152ce4afd429e0e728625553');
 assert.deepEqual(audit.changedInputs,['verify.cjs']);
 const inputs=['verify.cjs','engine-pin.cjs','assets.cjs','replay.cjs','geometry.cjs','kodub-track.cjs','track-geometry.json','track-selection.cjs'];
 assert.deepEqual(Object.keys(audit.after).sort(),[...inputs].sort());
 const before=inputs.map(file=>{
  let body=fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n?/g,'\n');
  if(file==='track-geometry.json'){
   assert.equal(sha(body),'59379f304dc1d7cb8ef195dbd4d22544e4ebfda04c3eeb4960a3c97bbd1e00bb');
   const current=JSON.parse(body);
   assert.equal(current.tracks.shift().id,'d6aa485d1109661f54a82d56aa7d3ca1736bd90f22ef467ea9822b0cb58faa97');
   body=JSON.stringify(current,null,2)+'\n';
   assert.equal(sha(body),'94c15786fc5fa2b12725479b9b30e5d8535ac75c8410d669ac0acb05b03add09');
   const geometry=JSON.parse(body);
   assert.deepEqual(geometry.tracks.splice(0,2).map(t=>t.id),[
    '01c22a52c55af8b7efc1a72583d8fe6220dc7800d32518be04f11f8ea565a3ca',
    'b001c197c264cec633dc4a88705ab0f6c1eaaba718da43e7adfe12177c7d35b5'
   ]);
   body=JSON.stringify(geometry,null,2)+'\n';
  }
  assert.equal(sha(body),audit.after[file],file);
  if(file!=='verify.cjs')assert.equal(audit.after[file],audit.before[file]);
  return file+'\n'+body;
 });
 assert.equal(sha(before.join('\n')),audit.currentFingerprint);
});


test('cleanup regression uses the sandbox-approved full browser, not the headless-shell fallback',()=>{
 const fixture=fs.readFileSync(path.join(__dirname,'validator-cleanup.browser.test.mjs'),'utf8');
 assert.match(fixture,/executablePath:chromium\.executablePath\(\)/);
 assert.match(fixture,/chromiumSandbox:process\.platform==='linux'/);
 assert.doesNotMatch(fixture,/--no-sandbox|chromiumSandbox:\s*false/);
});
