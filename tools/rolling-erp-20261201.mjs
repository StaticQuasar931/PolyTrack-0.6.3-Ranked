import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {decodeSnapshot} from './snapshot-package.mjs';
import {readLedger,ledgerBinding,ledgerKey,ledgerDisposition} from './native-verification-ledger.mjs';
import {permanentRollingHillsRp,permanentResultEligible,PERMANENT_ROLLING_HILLS} from '../workers/ranked/src/permanent-rolling-hills.js';
const out=process.argv[2],id=PERMANENT_ROLLING_HILLS.trackId,dir='public-snapshots98';
assert.ok(out);
globalThis.fetch=()=>{throw Error('Rolling Hills audit is saved-data only');};
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=await fs.readFile(path.join(dir,'index.json'));
assert.equal(sha(bytes),'b3ac715da65a38152a5b00fd327a767384de835b44751d78345f8202dcbe3c28');
const index=JSON.parse(bytes);
const ledger=readLedger({root:path.resolve('verification-ledger'),expectedManifestHash:'5022665632c5e0cd78379007bce57118850ec721684ca6e4b15a086d5271c587'});
assert.equal(ledger.entries.length,31472);
const proofs=new Map(ledger.entries.map(row=>[row.key,row]));
async function read(name){
 const entry=index.files[name];assert.ok(entry&&entry.path===entry.sha256+'.bin',name);
 const packed=await fs.readFile(path.join(dir,entry.path));assert.equal(sha(packed),entry.sha256);
 const decoded=Buffer.from(await decodeSnapshot(packed));assert.equal(decoded.length,entry.decodedBytes);
 return JSON.parse(decoded);
}
const board=await read('track-manifests/'+id+'.json'),accepted=[],unknown=[];
const live=await read('events/permanent-rolling-hills.json');
let saved=0,scored=0;
for(let i=1;i<=board.pageCount;i++){
 const page=await read('track-pages/'+id+'/'+i+'.json');
 for(const row of page.entries){
  saved++;
  const proof=proofs.get(ledgerKey(ledgerBinding(row,'normal')));
  if(!row.runVerified||!row.integrityVerified||!permanentResultEligible(row))continue;
  if(!proof||ledgerDisposition(proof)!=='verified'||!proof.witnesses.some(w=>w.engineDigest==='7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1'&&w.review.disposition==='approved')){
    unknown.push(row.accountId);continue;
  }
  const canon=await read('canonical/'+id+'/'+row.accountId+'.json'), replay=await read('recordings/'+row.uploadId+'.json');
  assert.equal(ledgerKey(ledgerBinding(canon,'normal')),proof.key);
  assert.equal(replay.accountId,row.accountId);assert.equal(replay.trackId,id);assert.equal(sha(replay.recording),row.replayHash);
  accepted.push(row);
 }
}
assert.equal(saved,board.totalEntries);
accepted.sort((a,b)=>a.timeMs-b.timeMs||a.accountId.localeCompare(b.accountId));
const old=new Map(live.entries.map(e=>[e.accountId,e]));
let rank=0,missing=0,changed=0;
for(const [i,row] of accepted.entries()){
 if(i===0||row.timeMs!==accepted[i-1].timeMs)rank=i+1;
 const points=permanentRollingHillsRp(rank,accepted[0].timeMs,row.timeMs);
 if(!old.has(row.accountId))missing++;
 else if(old.get(row.accountId).rp!==points)changed++;
 scored+=points;
}
await fs.mkdir(out,{recursive:true});
await fs.writeFile(path.join(out,'rolling-hills-erp-audit.json'),JSON.stringify({saved,accepted:accepted.length,
 rawStoredBoardRows:live.entries.length,unknownProofs:unknown.length,missingFromErp:missing,pointsDiffer:changed,
 proofSubsetPoints:scored,backendReads:0,backendWrites:0,nativeDispatches:0,publication:false,
 note:'Read-only exact saved proof and ERP comparison, not proof of live source freshness or a new score award.'})+'\n',{flag:'wx'});
