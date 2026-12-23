import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCertifiedTrackWindowReader} from './official-track-window-runtime.mjs';
import {createFilterRuntime} from './filter-runtime.mjs';

function board(size=21) {
  const trackId='a'.repeat(64),accountId='b'.repeat(64);
  const roster=Array.from({length:size},(_,i)=>(i+1).toString(16).padStart(64,'0'));
  const rows=roster.map((id,i)=>({
    trackId,accountId:id,fieldSize:size,rank:i+1,position:i+1,globalRank:i+1,
    timeMs:1000+Math.min(19,i),uploadId:80+i,runVerified:true
  }));
  const cols=Object.keys(rows[0]);
  const encode=r=>({entries:r.map(row=>cols.map(k=>row[k]))});
  const blocks={
    keys:rows.map(r=>[r.timeMs,r.accountId]),first:encode(rows.slice(0,20)),last:encode(rows.slice(20)),
    group:rows.map((r,i)=>[i,r.timeMs-(rows[i-1]?.timeMs||0)])
  };
  const index={id:trackId,cols,keys:[[ [rows.at(-1).timeMs,roster.at(-1)],'keys' ]],normal:[['first'],['last']],green:[['first'],['last']],
    groups:['group'],rosterHash:createHash('sha256').update(JSON.stringify(roster)).digest('hex')};
  const scope={finishGeneration:104,indexes:new Map([[trackId,index]])};
  const calls=[];
  const read=createCertifiedTrackWindowReader({
    getPackage:async()=>scope,packageCurrent:s=>s===scope,
    readManifest:async()=>({kind:'track-manifest',trackId,pagingVersion:1,sourceComplete:true,
      totalEntriesExact:true,ranksExact:true,totalEntries:size,publishedEntries:size,pageSize:100,pageCount:1,
      nativeWindow:{version:1,sourceCount:size,profileResultsExact:true,verifiedRows:size,
        verified:Buffer.from([255,255,size===21?31:15]).toString('base64'),uniqueUploadIds:true}}),
    readProfile:async()=>({state:'absent'}),
    readPage:()=>calls.push('unbounded'),
    readBounded:async(_,key)=>{calls.push(key);return blocks[key];}
  });
  const filter=createFilterRuntime({storage:{getItem:()=>JSON.stringify({
    scope:'all',enabled:true,whitelist:[roster.at(-1)]
  })}});
  const group={roster:async()=>roster,select:r=>filter.apply(r,{trackId,complete:true}).rows};
  return {trackId,accountId,read:options=>read({trackId,accountId,...options}),group,rows,calls,blocks};
}

test('ordinary open loads 20 only; explicit group finds tied racer 21 with its own replay',async()=>{
  const {read,group,rows,calls}=board();
  const first=await read();
  assert.equal(first.total,21);
  assert.deepEqual(first.rows,rows.slice(0,20));
  assert.deepEqual(calls.splice(0),['first']);
  for(const onlyVerified of [false,true]){
    const match=await read({group,onlyVerified});
    assert.equal(match.total,1);
    assert.equal(match.rows[0].accountId,rows[20].accountId);
    assert.equal(match.rows[0].position,21);
    assert.equal(match.rows[0].uploadId,100);
    assert.deepEqual(calls.splice(0),['group','last']);
  }
  assert.deepEqual((await read({offset:20})).rows,[rows[20]]);
  assert.deepEqual(calls,['last']);
});

test('incomplete filter data, stale roster or mismatched owner cannot imply an empty board',async()=>{
  const {read,group,calls,blocks}=board();
  assert.equal(await read({group:{...group,roster:async()=>[]}}),null);
  assert.deepEqual(calls,[]);
  blocks.last.entries[0][1]='c'.repeat(64);
  assert.equal(await read({group}),null);
  blocks.group.pop();
  assert.equal(await read({group}),null);
  blocks.first=null;
  assert.equal(await read(),null);
  assert.deepEqual(calls,['group','last','group','first']);
});
test('a private PB does not hide a filtered racer pushed past the first 20',async()=>{
  const {read,group,rows,calls,accountId,trackId}=board(20);
  const local={accountId,trackId,timeMs:990,frames:990,uploadId:121,localPending:true,runVerified:false};
  const match=await read({group,local});
  assert.equal(match.total,1);
  assert.equal(match.rows[0].accountId,rows[19].accountId);
  assert.equal(match.rows[0].uploadId,99);
  assert.equal(match.own,null);
  assert.ok(calls.every(key=>key==='first'||key==='keys'));
});
