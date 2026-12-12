import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCreditConservation,checkRetainedEventCredit} from './check-retained-event-credit.mjs';

function fixture() {
  const roll = 'permanent-rolling-hills';
  const period = {id:'daily',trackId:'test',kind:'daily',startsAt:100,endsAt:200};
  const best = {accountId:'a',timeMs:22,rp:13,runId:'a1',replayHash:'1'};
  const settled = {...best,runVerified:true,eventRpEligible:true,integrityVerified:true,submittedAt:100};
  const board = entries => ({id:'daily',period:{...period},complete:true,entries,totalEntries:entries.length});
  const before = new Map([[roll,{id:roll}],['kept',{id:'kept'}],['daily',board([best])]]);
  const after = structuredClone(before);
  after.set('daily',board([{...settled,runId:'a2',timeMs:21,replayHash:'2'},
    {...settled,accountId:'b',timeMs:23,rp:7,runId:'b1',replayHash:'3'}]));
  const old = {accountId:'a',rp:37,finiteEvents:3,permanentEvents:1,events:4,
    finiteEventRp:32,permanentRollingHillsRp:5,rollingHillsEventRpContribution:5};
  const prior = {eventCountVersion:2,entries:[old]};
  const added = {accountId:'b',rp:7,finiteEventRp:7,finiteEvents:1,events:1,permanentEvents:0};
  const next = {eventCountVersion:2,entries:[{...old},added]};
  const held = ['kept'];
  return {before,after,prior,next,held,check:()=>checkCreditConservation(prior,next,before,after,held)};
}
test('faster PB replaces a contribution; new period participant counted once; historical balance preserved',()=>{
  const f=fixture();f.check();f.check();assert.equal(f.next.entries[0].rp,37);
});
for(const [name,mutate] of [
  ['new award counted twice',f=>{f.next.entries[1].rp+=7;f.next.entries[1].finiteEventRp+=7;}],
  ['PB counted twice',f=>{f.next.entries[0].finiteEvents++;f.next.entries[0].events++;}],
  ['permanent credit reassigned',f=>{f.next.entries[0].permanentRollingHillsRp++;f.next.entries[0].rp++;}],
  ['unknown racer',f=>f.next.entries.push({...f.next.entries[1],accountId:'z'})],
  ['lost account',f=>f.next.entries.shift()],
  ['duplicate result',f=>f.after.get('daily').entries[1].accountId='a'],
  ['different period',f=>f.after.get('daily').period.endsAt++],
  ['past cutoff',f=>f.after.get('daily').entries[1].submittedAt=200],
  ['unproven earlier time',f=>f.after.get('daily').entries[0].runVerified=false],
  ['slower replacement',f=>f.after.get('daily').entries[0].timeMs=24],
  ['rolling board mutation',f=>f.after.get('permanent-rolling-hills').extra=true],
  ['omitted carried board',f=>f.after.delete('kept')],
  ['spurious retention',f=>f.held.push('daily')],
  ['changed retained row',f=>f.after.get('kept').complete=false],
  ['missing posted record',f=>{const b=f.after.get('daily');b.entries.shift();b.totalEntries--;}]
])test('rejects '+name,()=>{const f=fixture();mutate(f);assert.throws(f.check);});
test('a self-nominated predecessor is not authority',async()=>{
  await assert.rejects(checkRetainedEventCredit('.', {nativeEventOverlay:{permanentSource:'previous-published-unchanged',
    rollingSource:{},publishedBaseline:{generation:101}}},new Map()),/predecessor/);
});
