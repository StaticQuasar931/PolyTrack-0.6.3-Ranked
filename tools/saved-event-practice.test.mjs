import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {validatePublicReplayForPublication,validatePublicReplayStructure} from './public-replay-playback.mjs';
const src=await readFile(new URL('../events/client.mjs',import.meta.url),'utf8');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const start=src.indexOf('const practicePins = ');
const end=src.indexOf('// Frozen row references',start);
assert(start>0&&end>start);
const consumer=src.slice(start,end);
const load=new Function('fetch','Date','origin',consumer.replaceAll('import.meta.url','origin')+
  '\nreturn {practicePins,weeklyPlayback,replaySupplements,connectSavedPlayback};');
const pick=new Function(src.slice(src.indexOf('function opponentsForPractice('),
  src.indexOf('function showPracticeOpponents('))+'\nreturn opponentsForPractice;')();

test('saved practice: absent, hidden and tied players never get substituted in quick races',()=>{
  const field=[10,11,11,13].map((timeMs,i)=>({timeMs,accountId:i}));
  assert.deepEqual(pick(field,2,field,'rival'),[field[0]]);
  assert.deepEqual(pick(field,0,field,'rival'),[]);
  assert.deepEqual(pick(field,0,field,'first'),[field[0]]);
  assert.deepEqual(pick(field,2,field,'first'),[field[0],field[2]]);
  assert.deepEqual(pick(field,2,field.slice(1),'first'),[]);
  assert.deepEqual(pick(field,3,field.slice(0,3),'rival'),[]);
  assert.deepEqual(pick(field,5,field,'rival'),[]);
});

test('saved practice: the exact verified field selects only matched, bound recordings; stale and corrupt reads fail closed',async()=>{
  let now=0,stale=false,bad=false,reads=0;
  const read=async sha=>{
    assert.match(sha,/^[0-9a-f]{64}$/);
    const wire=await readFile(new URL('../events/practice/'+sha+'.bin',import.meta.url));
    assert.equal(digest(wire),sha);
    return wire;
  };
  const {practicePins,weeklyPlayback,replaySupplements,connectSavedPlayback}=load(async (url,options)=>{
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    const match=/^\/test\/events\/practice\/([0-9a-f]{64})\.bin$/.exec(url.pathname);
    assert.ok(match);reads++;
    const wire=await read(match[1]);
    if(bad)wire[0]^=1;
    return new Response(wire);
  },{now:()=>now},'https://invalid.example/test/events/client.mjs?v=test');
  for(const {pins,...base} of [practicePins,weeklyPlayback,...replaySupplements]){
    assert.ok(pins.length);
    for(const pin of pins){
      const wire=await read(pin.sha256);
      const raw=gunzipSync(wire.map(n=>n^167),{maxOutputLength:131072});
      assert.equal(wire.length,pin.encodedBytes);assert.equal(raw.length,pin.decodedBytes);
      const {period,cutoff,entries}=JSON.parse(raw);
      const rows=Object.freeze(entries.map(({accountId,submittedAt,timeMs})=>
        Object.freeze({verified:true,accountId,submittedAt,timeMs})));
      const capture=Object.freeze({rows,cutoff});
      const result={practicePin:Object.freeze(base),capture,kind:'interim',current:()=>!stale};
      const open=(o=result)=>connectSavedPlayback(o,{...period,scheduleOnly:true},()=>true);
      now=period.endsAt-1;
      const before=reads;
      assert.equal(await open({...result,practicePin:Object.freeze({...base,generation:base.generation+1})}),null);
      assert.equal(reads,before);
      const handles=await open();
      assert.equal(reads,before+1);
      assert.ok(handles);
      for(const row of rows){
        assert.equal(handles.select({...row}),undefined);
        const target=handles.select(row);
        assert.ok(target);
        const data=await target.read(()=>true);
        assert.ok(data&&data.timeMs===row.timeMs&&data.accountId===row.accountId);
        assert.ok(data.submittedAt>=period.startsAt&&data.submittedAt<period.endsAt&&data.submittedAt<=Date.parse(cutoff));
        assert.equal(digest(data.replay),target.proof.replayHash);
        const playable=await validatePublicReplayForPublication(data.replay,data.frames);
        assert.ok(playable.structureValid&&playable.legacyWork<=30000000);
        const plain=await validatePublicReplayStructure(data.replay,data.frames);
        assert.equal(plain.workModel,'linear-scan-v1');
        assert.ok(!plain.requiredPlaybackEngine,'Unreviewed indexed work in saved practice package');
      }
      assert.equal(reads,before+1+entries.length);
      const first=handles.select(rows[0]);
      bad=true;assert.equal(await first.read(()=>true),null);bad=false;
      stale=true;assert.equal(await first.read(()=>true),null);
      stale=false;assert.equal(handles.select(rows[0]),null);
      now=period.endsAt;assert.equal(await open(),null);
    }
  }
});
