// A scoped update can retain permanent credit only from this reviewed immutable
// predecessor. Never accept a root nominated solely by the incoming package.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {expandFullSnapshotIndex,readPrivateSnapshotIndex} from './private-snapshot-index.mjs';
import {decodeSnapshot,MAX_FILE_BYTES} from './snapshot-package.mjs';
import {finiteEventCount} from '../workers/ranked/src/permanent-rolling-hills.js';

const predecessor101 = Object.freeze({
  kind:'hash-pinned-published-current',generation:101,currentdir:'public-snapshots101',publishedAt:1796609860537,
  pointerSha256:'7a77b05cf2504bc2d05666c79421b75f1beb134afa27f8a18f75330331f0367b',
  indexSha256:'f086803301cbd2a1253ca8a5a5885829fad2da6b71f83c669ad401f26a884cef',
  totalsSha256:'be0ce2d180db08d4f84f571912ba9d3f89e6af5cd4a3b368ac0f3668b7c4a583'
});
const predecessor102 = Object.freeze({
  kind:'hash-pinned-published-current',generation:102,currentdir:'public-snapshots102',publishedAt:1797119111177,
  pointerSha256:'73a26742a14e139fa31611568955caad4a25951661790b57362217e9bfd2fe2d',
  indexSha256:'becc39e208a75539abf855b84077d04dbf38cdfe6b9e7dc06474efc1887a19ec',
  totalsSha256:'19af83f459b51475e9808f2eafe634e2536b66683443dd897446ea7a9a902f20'
});
// These two final boards are independently bound to the 102 ledger extension.
// A period absent from the previous index is not generally safe to credit.
const additions = Object.freeze({
  d_20261120:'d1d2cf2696be7bce1862df3a1bff2bacbf7127cd88840d67a3b42b6bdbb66b47',
  w_20261130:'a2e4ba0cf799b1add979e7f9ae9b42be108595d9b02cc618ddc074f1bd02828e'
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rolling = 'permanent-rolling-hills';
const requireValid = (ok,field) => {if(!ok)throw Error('Invalid native retained '+field);};
const credit = r => [r.permanentEvents,r.rollingHillsRunAgeMs,r.rollingHillsTimeMs,
  r.permanentRollingHillsRp,r.rollingHillsEventRpContribution];

export function checkCreditConservation(prior, incoming, before, after, held) {
  return reconcile(prior,incoming,before,after,held,false);
}

function reconcile(prior,incoming,before,after,held,recovered) {
  const expected = new Map(prior.entries.map(row => [row.accountId,{
    rp:row.finiteEventRp, count:finiteEventCount(row,prior.eventCountVersion), row
  }]));
  requireValid(expected.size===prior.entries.length && incoming.eventCountVersion===2,'totals format');
  const retained=[];
  requireValid(before.size+(recovered?2:0)===after.size && before.has(rolling),'board coverage');
  if(recovered){
    requireValid(hash(JSON.stringify(incoming)+'\n')==='01fc79107f4a91a8fe1da0561acadb69412814f9e35ed6498935744311eefcc9','approved totals');
    for(const [id,approved] of Object.entries(additions)){
      const board=after.get(id);
      requireValid(!before.has(id) && board?.id===id && board.period?.id===id && board.complete===true &&
        board.entries.length===board.totalEntries && hash(JSON.stringify(board)+'\n')===approved,'approved archive');
      const seen=new Set();
      for(const row of board.entries){
        requireValid(!seen.has(row.accountId) && row.runVerified===true && row.eventRpEligible===true &&
          row.integrityVerified===true && row.physicsVerified===true && row.replayIntegrityVerified===true &&
          Number.isSafeInteger(row.rp) && row.rp>0 && Number.isSafeInteger(row.submittedAt) &&
          row.submittedAt>=board.period.startsAt && row.submittedAt<board.period.endsAt,'archive award');
        const next=expected.get(row.accountId)||{count:0,rp:0};
        next.rp+=row.rp;next.count++;expected.set(row.accountId,next);seen.add(row.accountId);
      }
    }
  }
  for(const [id,old] of before){
    const board=after.get(id);
    requireValid(board?.id===id,'missing period');
    if(same(old,board)){
      if(id!==rolling)retained.push(id);
      continue;
    }
    requireValid(!recovered && id!==rolling && board.complete===true && old.complete===true &&
      old.entries.length===old.totalEntries && board.entries.length===board.totalEntries &&
      ['id','kind','startsAt','endsAt','trackId'].every(k=>old.period[k]===board.period[k]),'period binding');
    const priorRows=new Map(old.entries.map(row=>[row.accountId,row])),seen=new Set();
    requireValid(priorRows.size===old.entries.length,'prior duplicate');
    for(const entry of board.entries){
      const {accountId,rp,timeMs}=entry, prev=priorRows.get(accountId);
      requireValid(!seen.has(accountId) && Number.isSafeInteger(rp) && rp>0 &&
        Number.isSafeInteger(timeMs) && timeMs>0 && (!prev || timeMs<=prev.timeMs),'row');
      if(prev?.timeMs===timeMs){
        requireValid(entry.runId===prev.runId && entry.replayHash===prev.replayHash,'replacement');
      }else{
        requireValid(entry.runVerified===true && entry.eventRpEligible===true &&
          entry.integrityVerified===true && Number.isSafeInteger(entry.submittedAt) &&
          entry.submittedAt>=board.period.startsAt && entry.submittedAt<board.period.endsAt,'eligible window');
      }
      const next=expected.get(accountId)||{count:0,rp:0};
      next.rp+=rp-(prev?.rp??0);
      if(!prev)next.count++;
      expected.set(accountId,next);priorRows.delete(accountId);seen.add(accountId);
    }
    requireValid(!priorRows.size,'lost result');
  }
  requireValid(same(held,retained.sort()),'period list');
  for(const row of incoming.entries){
    const target=expected.get(row.accountId);
    requireValid(target && target.rp===row.finiteEventRp &&
      target.count===finiteEventCount(row,incoming.eventCountVersion),'finite credit');
    requireValid(target.row?same(credit(row),credit(target.row)):credit(row).every(x=>!x),'permanent credit');
    requireValid(row.rp===target.rp+(row.permanentRollingHillsRp??0),'total credit');
    expected.delete(row.accountId);
  }
  requireValid(!expected.size,'lost racer');
}

export async function checkRetainedEventCredit(root, incoming, boards) {
  const overlay=incoming.nativeEventOverlay;
  const recovered=same(overlay.publishedBaseline,predecessor102);
  const predecessor=recovered?predecessor102:predecessor101;
  requireValid(overlay.permanentSource==='previous-published-unchanged' && overlay.rollingSource &&
    same(overlay.publishedBaseline,predecessor),'predecessor');
  const pointerFile=path.resolve(root,'snapshot-current.json');
  const stat=await fs.lstat(pointerFile);
  requireValid(stat.isFile() && stat.size<=2048,'pointer');
  const pointer=JSON.parse(await fs.readFile(pointerFile,'utf8'));
  requireValid(pointer.currentdir==='public-snapshots'+(predecessor.generation+1),'predecessor generation');
  const dir=path.resolve(root,predecessor.currentdir);
  requireValid((await fs.lstat(dir)).isDirectory(),'predecessor directory');
  const raw=await readPrivateSnapshotIndex(path.join(dir,'index.json'));
  requireValid(hash(raw)===predecessor.indexSha256,'index');
  const {files}=expandFullSnapshotIndex(JSON.parse(raw));
  requireValid(files['event-totals.json'].sha256===predecessor.totalsSha256,'totals binding');
  async function read(key){
    const record=files[key];
    requireValid(/^[a-f0-9]{64}$/.test(record.sha256) && record.path===record.sha256+'.bin','path');
    const file=path.join(dir,record.path), stat=await fs.lstat(file);
    requireValid(stat.isFile() && stat.size<=MAX_FILE_BYTES,'size');
    const data=await fs.readFile(file);
    requireValid(data.length===stat.size && hash(data)===record.sha256,'digest');
    const bytes=await decodeSnapshot(data);
    requireValid(bytes.length===record.decodedBytes,'payload');
    return JSON.parse(Buffer.from(bytes));
  }
  const before=new Map();
  for(const key of Object.keys(files).filter(k=>k.startsWith('events/'))){
    const id=/^events\/([a-zA-Z0-9_-]{1,128})\.json$/.exec(key)?.[1];
    requireValid(id && before.size<1024,'event binding');
    const prior=await read(key);
    requireValid(prior.id===id,'event identity');before.set(id,prior);
  }
  reconcile(await read('event-totals.json'),incoming,before,boards,overlay.retainedPeriodIds,recovered);
}
