import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createCapturedControlReview} from './captured-controls.mjs';
import {decodeSnapshot} from '../snapshot-package.mjs';
import {ledgerKey,ledgerBinding} from '../native-verification-ledger.mjs';

const [rootArg,out]=process.argv.slice(2);
assert.ok(rootArg&&out);
const root=path.resolve(rootArg),snapshot=path.join(root,'public-snapshots98');
const sourceCommit='c7b9b6fad6aef62b6d270d755b3e8add55bd7360';
const sha=value=>createHash('sha256').update(value).digest('hex');
for(const key of Object.keys(process.env))if(/FIREBASE|FIRESTORE|GOOGLE_APPLICATION_CREDENTIALS/.test(key))delete process.env[key];
globalThis.fetch=()=>{throw Error('Controls review is offline-only');};
const raw=await fs.readFile(path.join(snapshot,'index.json'));
const captureSha256=sha(raw);
assert.equal(captureSha256,'b3ac715da65a38152a5b00fd327a767384de835b44751d78345f8202dcbe3c28');
const index=JSON.parse(raw);
assert.equal(index.generation,98);
const read=async name=>{
  const entry=index.files[name];
  assert.ok(entry&&/^[a-f0-9]{64}$/.test(entry.sha256)&&entry.path===entry.sha256+'.bin',name);
  const packed=await fs.readFile(path.join(snapshot,entry.path));
  assert.equal(sha(packed),entry.sha256);
  const bytes=Buffer.from(await decodeSnapshot(packed));
  assert.equal(bytes.length,entry.decodedBytes);
  return JSON.parse(bytes);
};
const paging=await read('snapshot-paging.json');
const manifestNames=Object.keys(index.files).filter(name=>/^track-manifests\/[a-f0-9]{64}\.json$/.test(name));
const boards=[];
for(const name of manifestNames){
  const row=await read(name);
  assert.equal(name,'track-manifests/'+row.trackId+'.json');
  if(row.complete&&row.totalEntries>=10)boards.push(row);
}
boards.sort((a,b)=>b.totalEntries-a.totalEntries||a.trackId.localeCompare(b.trackId));
assert.ok(paging.overall.pageCount&&boards.length>=24);
const counts=[],misses=[],jobs=[];
for(const board of boards.slice(0,24)){
  const page=await read('track-pages/'+board.trackId+'/1.json');
  const rows=page.entries.slice(0,20);
  assert.ok(rows.length>0&&page.trackId===board.trackId);
  let accepted=0;
  for(const row of rows){
    const tag='canonical/'+board.trackId+'/'+row.accountId+'.json';
    const media='recordings/'+row.uploadId+'.json';
    if(!index.files[tag]||!index.files[media]){misses.push({trackId:board.trackId,rank:row.rank,missing:!index.files[tag]?'canonical':'recording'});continue;}
    const [c,r]=await Promise.all([read(tag),read(media)]);
    const key=ledgerKey(ledgerBinding(row,'normal'));
    assert.equal(ledgerKey(ledgerBinding(c,'normal')),key);
    assert.equal(r.accountId,row.accountId);assert.equal(r.trackId,board.trackId);assert.equal(sha(r.recording),row.replayHash);
    jobs.push({...c,replay:r.recording,lane:'normal',kind:'normal',resultId:key,source:media});accepted++;
  }
  counts.push({trackId:board.trackId,fieldSize:board.totalEntries,selected:rows.length,available:accepted});
}
const review=createCapturedControlReview({allJobs:jobs,sourceBinding:{sourceCommit,captureSha256},
  policy:{reviewPolicyVersions:['snapshot-controls-v1']},limits:{maxRuntimeMs:60000}});
const artifact=await review.artifact();
const report={sourceCommit,captureSha256,scope:'first 20 leaderboard rows on the 24 largest complete captured boards',tracks:counts,
  selected:counts.reduce((n,t)=>n+t.selected,0),missing:misses,comparedInputs:jobs.length,
  authority:false,backendReads:0,backendWrites:0,coverage:artifact.coverage};
await fs.mkdir(out,{recursive:true});
await fs.writeFile(path.join(out,'coverage.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({...report,tracks:counts.length,missing:misses.length}));

