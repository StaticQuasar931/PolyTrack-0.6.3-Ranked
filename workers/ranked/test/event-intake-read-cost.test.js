import test from 'node:test';
import assert from 'node:assert/strict';
import {handleRequest} from '../src/index.js';
import {eventRuntime, consumeEventInbox} from '../src/events-runtime.js';
import {eventWorkerMaintenance} from '../src/events-worker.js';
import {eventPeriod, EVENT_COLLECTIONS as C} from '../src/events.js';
import {eventEncode, eventDecode} from '../src/events-store.js';
import {createFirestoreAudit, recordFirestoreReads} from '../src/firestore-read-cost.js';

const accountId = 'b'.repeat(64), trackId = 'a'.repeat(64);
const periodId = 'd_' + new Date().toISOString().slice(0,10).replaceAll('-','');
const base = 'projects/test-project/databases/(default)/documents/';
const origin = 'https://intake-audit.invalid';
const subject = periodId + '_' + accountId;
const body = {accountId, trackId, attemptId:'first', timeMs:20000, frames:20000, replay:'AAAA', carStyle:''};

function fixture(t) {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('network forbidden'));
  t.mock.method(console, 'log', () => {});
  const at = Date.now(), data = new Map(), versions = new Map(), transactions = new Map();
  let nonce = 0, audit = createFirestoreAudit(), calls = [], commitFailure = null;
  const period = eventPeriod({id:periodId, enabled:true, trackId, startsAt:at-10000,
    endsAt:at+86400000, graceMs:3600000, targetMs:10000, maxRp:100,
    eligibility:'best-submitted-during-period', capacity:{policyVersion:'intake-cost',
      entrants:200, admissionsPerPeriod:512, replayBytesPerPeriod:8388608,
      minIntervalMs:1000, verificationsPerDay:128}});
  const put = (key, value) => {data.set(key, structuredClone(value)); versions.set(key, 'v' + ++nonce);};
  put(C.periods+'/'+periodId, period);
  put(C.profiles+'/'+accountId, {accountId, ownerUid:'owner', name:'Racer'});
  put(C.owners+'/'+accountId, {accountId, ownerUid:'owner'});
  put(C.queues+'/'+periodId, {slots:[], runIds:[], subjects:[], admitted:0, entrants:0, replayBytes:0});
  const wire = (key, source=data, revision=versions) => ({name:base+key,
    updateTime:revision.get(key), fields:eventEncode(source.get(key)).mapValue.fields});
  const request = async (route, init={}) => {
    const input = init.body ? JSON.parse(init.body) : null;
    let result;
    calls.push(route);
    if (route === ':beginTransaction') {
      const transaction = 'tx' + ++nonce;
      transactions.set(transaction, {data:structuredClone(data), versions:new Map(versions), reads:new Set()});
      result = {transaction};
    } else if (route === ':rollback') {
      assert.ok(transactions.delete(input.transaction)); result = {};
    } else if (route === ':commit') {
      if (commitFailure) { const error = commitFailure; commitFailure = null; throw error; }
      const tx = transactions.get(input.transaction); assert.ok(tx);
      assert.ok(input.writes.length <= 16);
      for (const w of input.writes) {
        const key = (w.update?.name || w.delete).slice(base.length);
        assert.ok(w.currentDocument, 'every write retains a precondition');
        if (w.currentDocument.exists === false) assert.equal(data.has(key), false);
        else {
          assert.ok(tx.reads.has(key), 'updates and deletes require transaction reads');
          assert.equal(w.currentDocument.updateTime, versions.get(key), 'fresh CAS');
        }
      }
      for (const w of input.writes) {
        const key = (w.update?.name || w.delete).slice(base.length);
        if (w.delete) {data.delete(key); versions.delete(key);}
        else {
          const value = eventDecode({mapValue:{fields:w.update.fields}});
          put(key, w.updateMask ? {...data.get(key), ...value} : value);
        }
      }
      transactions.delete(input.transaction); result = {};
    } else if (route === ':runQuery') {
      const q = input.structuredQuery, collection = q.from[0].collectionId;
      assert.equal(q.limit, 1, 'no widened intake scans');
      assert.ok([C.inbox, C.retries].includes(collection));
      let keys = [...data.keys()].filter(key => key.startsWith(collection+'/'));
      if (collection === C.inbox) {
        keys.sort((a,b) => data.get(a).receivedAt.__firestoreTimestamp.localeCompare(data.get(b).receivedAt.__firestoreTimestamp) || a.localeCompare(b));
        if (q.startAt) keys = keys.filter(key => {
          const stamp = data.get(key).receivedAt.__firestoreTimestamp;
          if (q.startAt.values.length === 1) {
            assert.equal(q.startAt.before,true);
            return stamp >= q.startAt.values[0].timestampValue;
          }
          return stamp > q.startAt.values[0].timestampValue || stamp === q.startAt.values[0].timestampValue && base+key > q.startAt.values[1].referenceValue;
        });
      } else keys = keys.filter(key => data.get(key).notBefore <= at);
      result = keys.slice(0,1).map(key => ({document:wire(key)}));
    } else {
      const [path, query] = route.split('?'), key = decodeURIComponent(path.slice(1));
      const txId = new URLSearchParams(query).get('transaction');
      const tx = txId ? transactions.get(txId) : null;
      if (txId) {
        assert.ok(tx); tx.reads.add(key); assert.ok(tx.reads.size <= 16);
      }
      const source = tx ? tx.data : data;
      result = source.has(key) ? wire(key, source, tx ? tx.versions : versions) : null;
    }
    recordFirestoreReads(audit, route, init, result); return result;
  };
  const runtime = eventRuntime(request, {projectId:'test-project', now:()=>at});
  const env = {EVENTS_ENABLED:'true', FIREBASE_PROJECT_ID:'test-project', ALLOWED_ORIGINS:origin,
    __TEST_UID:'owner', EVENT_RATE_LIMITER:{limit:async()=>({success:true})}, __TEST_FIRESTORE:request};
  const send = async (route, payload) => {
    const response = await handleRequest(new Request('https://worker.invalid/v1/events/'+periodId+'/'+route,
      {method:payload ? 'POST' : 'GET', headers:{Origin:origin, 'Content-Type':'application/json', 'CF-Connecting-IP':'127.0.0.1'},
        ...(payload ? {body:JSON.stringify(payload)} : {})}), env);
    return {status:response.status, body:await response.json()};
  };
  return {data, put, runtime, send, inbox:(value=body) => {
    const row = {...value, periodId, ownerUid:'owner', receivedAt:{__firestoreTimestamp:new Date(at).toISOString()}};
    put(C.inbox+'/'+subject, row); return row;
  }, failCommit:error=>{commitFailure=error;}, reset:()=>{audit=createFirestoreAudit(); calls=[];},
  cost:()=>({reads:audit.documentReadEstimate, writes:audit.writeEstimate, deletes:audit.deleteEstimate}),
  paths:()=>calls.filter(route=>route.startsWith('/')).map(route=>decodeURIComponent(route.slice(1).split('?')[0])),
  idle:()=>assert.equal(transactions.size,0)};
}

const minutesAgo = (f, n) => ({__firestoreTimestamp:new Date(f.runtime.now() - n * 60000).toISOString()});
const scan = C.cursors + '/scan';
function backlog(f) {
  const old = {name:base+C.inbox+'/old_'+'a'.repeat(64), receivedAt:minutesAgo(f,46*1440), processedAt:f.runtime.now()-60000};
  const stale = 'old_'+'c'.repeat(64);
  f.put(scan,old);
  f.put(C.inbox+'/'+stale,{...body,periodId:'old',ownerUid:'owner',accountId:'c'.repeat(64),receivedAt:minutesAgo(f,46*1440-8)});
  return {old,stale};
}
test('busy intake protects eligible receipts without skipping history or admitting twice',async t=>{
  const f=fixture(t),{old,stale}=backlog(f), current=f.inbox();
  const activity={recentActivityOnly:true};
  const live=await consumeEventInbox(f.runtime,activity);
  assert.equal(live.status,'waiting');
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
  assert.equal(f.data.get(C.cursors+'/'+subject).runId,live.runId);
  assert.deepEqual(f.data.get(C.inbox+'/'+subject),current);
  assert.equal(f.data.get(scan).name,old.name);
  assert.deepEqual(f.data.get(scan).receivedAt,old.receivedAt);
  assert.equal(f.data.has(C.cursors+'/'+stale),false);
  expectCost(f,17,8,'active-during-historical-backlog');
  // No in-memory progress. The priority page is caught up, while the ordered scan is not.
  f.reset();
  assert.deepEqual(await consumeEventInbox({...f.runtime},activity),{consumed:0});
  expectCost(f,3,0,'caught-up-priority');
  assert.equal((await consumeEventInbox(f.runtime)).status,'event_not_found');
  assert.equal(f.data.get(scan).name,base+C.inbox+'/'+stale);
  assert.deepEqual(await consumeEventInbox(f.runtime,activity),{consumed:0});
  const replayed=await consumeEventInbox(f.runtime);
  assert.equal(replayed.duplicate,true);
  assert.equal(replayed.runId,live.runId);
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
  assert.equal(f.data.get(scan).name,base+C.inbox+'/'+subject);
  const board=f.data.get(C.public+'/'+periodId);
  assert.deepEqual(board.entries,[]);
  assert.equal(board.pendingPlaybacks.length,1);
  assert.equal(f.data.has(C.public+'/totals'),false);
  assert.equal(f.data.get(C.replays+'/'+periodId+'_run_'+live.runId).eventRpAwarded,false);
});
test('active cursor uses the document tie-break and keeps genuine ownership rejection',async t=>{
  const f=fixture(t),{old}=backlog(f),current=f.inbox(),activity={recentActivityOnly:true};
  const stranger='e'.repeat(64), other=periodId+'_'+stranger;
  f.put(C.inbox+'/'+other,{...current,accountId:stranger,attemptId:'other'});
  assert.equal((await consumeEventInbox(f.runtime,activity)).status,'waiting');
  assert.equal((await consumeEventInbox(f.runtime,activity)).status,'profile_owner_changed');
  assert.equal(f.data.get(C.cursors+'/'+other).status,'profile_owner_changed');
  assert.equal(f.data.get(C.receipts+'/'+other).status,'rejected');
  assert.equal(f.data.get(scan).name,old.name);
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
  assert.deepEqual(await consumeEventInbox(f.runtime,activity),{consumed:0});
});
test('a refused active intake transaction advances neither cursor nor pending status',async t=>{
  const f=fixture(t),{old}=backlog(f);f.inbox();
  const failure=Object.assign(Error('ABORTED'),{code:'ABORTED',status:409});
  f.failCommit(failure);
  await assert.rejects(consumeEventInbox(f.runtime,{recentActivityOnly:true}),e=>e===failure);
  assert.deepEqual(f.data.get(scan),old);
  assert.equal(f.data.has(C.cursors+'/'+subject),false);
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,0);
  assert.equal((await consumeEventInbox(f.runtime,{recentActivityOnly:true})).status,'waiting');
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
});

test('scheduled intake walks six live weekly receipts ahead of expired history in bounded slots',async t=>{
  const f=fixture(t), {old}=backlog(f), id='w_fixture', p=f.data.get(C.periods+'/'+periodId);
  const day=86400000, now=f.runtime.now(), releases=[];
  f.put(C.periods+'/'+id,eventPeriod({...p,id,kind:'weekly',maxRp:500,storageVersion:2,
    startsAt:now-6*day,endsAt:now+day}));
  f.put(C.queues+'/'+id,{storageVersion:2,slots:[],retentionCount:0,retentionPages:0,admitted:0,entrants:0,replayBytes:0});
  for(let i=0;i<6;i++){
    const accountId=String(i).repeat(64),ownerUid='weekly'+i,timeMs=22000+i;
    const entry={...body,periodId:id,accountId,ownerUid,timeMs,frames:timeMs,attemptId:'weekly'+i,
      receivedAt:minutesAgo(f,6*1440-Math.floor(i/2)*1440)};
    f.put(C.profiles+'/'+accountId,{accountId,ownerUid,name:'Racer'});
    f.put(C.owners+'/'+accountId,{accountId,ownerUid});
    f.put(C.inbox+'/'+id+'_'+accountId,entry);
    releases.push(entry);
  }
  const env={EVENTS_ENABLED:'true',FIREBASE_PROJECT_ID:'test-project',BACKGROUND_MAINTENANCE_MODE:'coordinated'};
  for(const [i,entry] of releases.entries()){
    const at=Date.UTC(2026,11,27,i<4?8:12,11+(i%4)*10);
    const result=await eventWorkerMaintenance(env,{request:f.runtime.request,at,now:f.runtime.now});
    assert.equal(result.status,'waiting');
    assert.equal(f.data.get(scan).name,old.name);
    assert.equal(f.data.get(C.queues+'/'+id).admitted,i+1);
    const record=f.data.get(C.runs+'/'+result.runId);
    const replay=f.data.get(C.replays+'/'+id+'_run_'+result.runId);
    assert.equal(record.periodId,id);
    assert.equal(replay.runId,record.runId);
    assert.equal(replay.periodId,id);
    assert.equal(replay.accountId,entry.accountId);
    assert.equal(replay.timeMs,entry.timeMs);
    assert.equal(replay.replayHash,record.replayHash);
    assert.equal(replay.replay,entry.replay);
    assert.equal(record.attemptId,entry.attemptId);
    assert.equal(record.accountId,entry.accountId);
    assert.equal(record.receivedAt,Date.parse(entry.receivedAt.__firestoreTimestamp));
    assert.equal(record.timeMs,entry.timeMs);
    assert.equal(record.replay,entry.replay);
    assert.equal(f.data.get(C.receipts+'/'+id+'_'+entry.accountId).status,'waiting');
    assert.equal(replay.eventRpEligible,false);
    assert.equal(replay.eventRpAwarded,false);
  }
  assert.equal(f.data.get(C.queues+'/'+id).retentionCount,6);
  assert.deepEqual(f.data.get(C.live+'/'+id).entries,[]);
  assert.equal(f.data.get(C.live+'/'+id).pendingPlaybacks.length,6);
  assert.equal(f.data.has(C.totals+'/'+id),false);
  expectCost(f,6*19,6*9,'scheduled-overnight-six');
});

test('a concurrent scan cannot lose its position, regardless of Firestore field order',async t=>{
  const f=fixture(t), {old}=backlog(f);
  f.inbox();
  const original = f.runtime.service.consumeInbox;
  const interleave = position => ({...f.runtime,service:{consumeInbox:async row=>{
    const result=await original(row);
    f.put(scan,position);
    return result;
  }}});
  const newer={...old,receivedAt:minutesAgo(f,45*1440)};
  assert.equal((await consumeEventInbox(interleave(newer),{recentActivityOnly:true})).status,'waiting');
  assert.deepEqual(f.data.get(scan),newer,'keep the concurrent scan update');
  const reordered={processedAt:newer.processedAt,receivedAt:newer.receivedAt,name:newer.name};
  assert.equal((await consumeEventInbox(interleave(reordered),{recentActivityOnly:true})).duplicate,true);
  assert.equal(f.data.get(scan).recent.name,base+C.inbox+'/'+subject);
  assert.equal(f.data.get(scan).name,newer.name);
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
});

function expectCost(f, reads, writes, label) {
  assert.deepEqual(f.cost(), {reads, writes, deletes:0}); f.idle();
  process.stdout.write('EVENT_INTAKE_COST '+JSON.stringify({label, ...f.cost()})+'\n');
}
function noImprovement(f) {
  f.put(C.pbs+'/'+subject, {accountId, ownerUid:'owner', periodId, timeMs:15000});
  f.put(C.canonical+'/'+accountId+'_'+trackId, {accountId, ownerUid:'owner', trackId, timeMs:15000, frames:15000});
}

for (const [status,code] of [[409,'ABORTED'],[403,'PERMISSION_DENIED']])
test('failed inbox admission commit stays retryable without rejection writes: '+code,async t=>{
  const f=fixture(t); f.inbox();
  const before=structuredClone(f.data), failure=Object.assign(Error('backend failure'),{status,code});
  f.failCommit(failure);
  let caught;
  try { await consumeEventInbox(f.runtime); } catch(error) { caught=error; }
  process.stdout.write('EVENT_INFRASTRUCTURE_COST '+JSON.stringify({code,...f.cost()})+'\n');
  assert.equal(caught,failure);
  assert.deepEqual(f.data,before,'no terminal cursor, rejection, or partial admission');
  expectCost(f,15,0,'failed-admission-'+code);
  f.reset();
  assert.equal((await consumeEventInbox(f.runtime)).status,'waiting');
  expectCost(f,17,8,'recovered-admission-'+code);
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
});

test('real Worker submission: admission, duplicate, and fresh ownership failure costs', async t => {
  const f = fixture(t);
  const admitted = await f.send('runs', body);
  assert.equal(admitted.status,202); assert.equal(admitted.body.status,'waiting');
  expectCost(f,11,6,'direct-admission-existing-owner');
  f.reset();
  assert.equal((await f.send('runs',body)).body.duplicate,true);
  expectCost(f,5,0,'direct-duplicate');
  assert.deepEqual(f.paths(), [C.periods+'/'+periodId, C.receipts+'/'+subject,
    C.owners+'/'+accountId, C.profiles+'/'+accountId, C.runs+'/'+admitted.body.runId]);
  f.put(C.profiles+'/'+accountId,{accountId, ownerUid:'new-owner'}); f.reset();
  assert.deepEqual(await f.send('runs',body),{status:403,body:{error:'profile_owner_changed'}});
  expectCost(f,4,0,'direct-duplicate-owner-changed');
});

test('real Worker no-improvement needs canonical and preserves archive/quota rejection ordering', async t => {
  const f = fixture(t); noImprovement(f);
  assert.equal((await f.send('runs',body)).body.status,'no_improvement');
  expectCost(f,9,0,'direct-no-improvement');
  assert.ok(f.paths().includes(C.canonical+'/'+accountId+'_'+trackId));
  assert.equal(f.paths().includes(C.queues+'/'+periodId),false);
  f.put(C.archives+'/'+periodId,{archivedAt:1}); f.reset();
  assert.equal((await f.send('runs',body)).body.error,'event_archived');
  expectCost(f,6,0,'direct-no-improvement-archived');
});

test('whole inbox duplicate includes discovery and final scan/retry CAS, not admission alone', async t => {
  const f = fixture(t), row = f.inbox();
  const admitted = await consumeEventInbox(f.runtime);
  assert.equal(admitted.status,'waiting'); expectCost(f,17,8,'inbox-admission-existing-owner');
  f.data.delete(C.cursors+'/scan'); f.reset();
  assert.equal((await consumeEventInbox(f.runtime)).duplicate,true);
  expectCost(f,8,1,'inbox-cursor-duplicate');
  assert.equal(f.paths().includes(C.profiles+'/'+accountId),false,'existing cursor fast path does not re-admit');
  f.data.delete(C.cursors+'/scan'); f.data.delete(C.cursors+'/'+subject); f.reset();
  assert.equal((await consumeEventInbox(f.runtime)).duplicate,true);
  expectCost(f,11,2,'inbox-existing-run-duplicate');
  assert.ok(f.paths().includes(C.profiles+'/'+accountId));
  assert.deepEqual(f.data.get(C.inbox+'/'+subject),row,'client inbox payload unchanged');
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,1);
});

test('whole inbox no-improvement costs include both durable cursors and preserve canonical state', async t => {
  const f = fixture(t); noImprovement(f); f.inbox();
  const canonical = structuredClone(f.data.get(C.canonical+'/'+accountId+'_'+trackId));
  assert.equal((await consumeEventInbox(f.runtime)).status,'no_improvement');
  expectCost(f,15,2,'inbox-no-improvement');
  assert.deepEqual(f.data.get(C.canonical+'/'+accountId+'_'+trackId),canonical);
  assert.equal(f.data.get(C.queues+'/'+periodId).admitted,0);
  f.reset(); assert.deepEqual(await consumeEventInbox(f.runtime),{consumed:0});
  expectCost(f,3,0,'inbox-empty-followup');
});

test('pending observation bundle is additive, read-only, and cannot manufacture proof or scoring', async t => {
  const f = fixture(t);
  const admitted = (await f.send('runs',body)).body; f.reset();
  assert.equal((await f.send('receipt?accountId='+accountId)).body.status,'waiting');
  expectCost(f,2,0,'pending-receipt');
  assert.equal((await f.send('runs/'+admitted.runId)).body.status,'waiting');
  expectCost(f,5,0,'pending-receipt-plus-status');
  const playback = (await f.send('playbacks/'+admitted.runId)).body;
  assert.equal(playback.verified,false); assert.equal(playback.eventRpEligible,false);
  expectCost(f,7,0,'pending-receipt-status-playback');
  const snapshot = (await f.send('snapshot')).body;
  assert.equal(snapshot.pendingPlaybacks.length,1); assert.deepEqual(snapshot.entries,[]);
  expectCost(f,10,0,'pending-receipt-status-playback-snapshot');
  process.stdout.write('EVENT_PENDING_PATHS '+JSON.stringify(f.paths())+'\n');
  assert.equal(f.data.has(C.canonical+'/'+accountId+'_'+trackId),false);
  assert.equal(f.data.has(C.pbs+'/'+subject),false);
});
