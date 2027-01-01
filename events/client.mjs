import {archivePeriodCounts,archiveSnapshotState,catalogArchivePeriods,mountArchiveView} from './archive-view.mjs?v=513';
import {readSavedArchiveTrack} from './archive-track.mjs?v=513';
import {preparePublishedEventGhost} from './public-replay.mjs?v=485';
import {getPlaybackWorkerBridge} from '../tools/playback-worker-bridge.mjs';
const {connectSavedPlayback,createSavedPractice,decoratePracticeRow}=(()=>{
// The normal event reader authenticates the full index and its saved preview first.
// This companion only authorizes practice playback. No live, PB or ERP lookup.
const practicePins = {"generation":103,"indexSha256":"880a356673944ba907eb549e82e86f7764f5b1b26eb0d18774abeafbe3a6cd39","interimSha256":"a9e92b87c57ab008f9322f1fe290270f164badd02bd838616194c5936ee43b0c","pins":[{"id":"w_20261207","sha256":"89983d292705be43d691f4be35941d56f210df7d054dd5b9526af4c8506a1934","decodedBytes":24508,"encodedBytes":10299,"engineDigest":"7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1","trackContentHash":"b7a8e4f5c73460ed941c06a5b050b64f752a6f1259b2275fe92864086a475c69"},{"id":"kodub_1797192000000","sha256":"b6adcdfa8787e2ab6c8af2b2f669c3531b34b31e8dcc66543d7d5cea5f94c3da","decodedBytes":15848,"encodedBytes":6815,"engineDigest":"7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1","trackContentHash":"6501ddfec12dade844fc13f7f8bd22aa42870fbdef7f127e10377add147e6bf1"}]};
const carriedPracticePins = {"generation":104,"indexSha256":"d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4","interimSha256":"3778d932aeab8d3cf8d338a7b0ef560a940c89afa6aba41b0f8f20924f4c4403"};
const weeklyPlayback = Object.freeze({"generation":104,"indexSha256":"d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4","interimSha256":"62b945ec2c3adb1856357c0290954713d1709aab6a1ee6f60a21bc0d3a65f711","pins":[{"id":"kodub_1798401600000","engineDigest":"7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1","trackContentHash":"05cac36830985693f9f666f26babcc41b7493ad54a2242197cd46db7b319a8fb","sha256":"c32ee19c00e10ae7adf0065084171598a81f16c377ed7c29030edebac766cc7d","encodedBytes":4116,"decodedBytes":9329}]});
const replaySupplements = Object.freeze([{"generation":104,"indexSha256":"d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4","interimSha256":"ae1c6514ddcb40ce71b87f480ddd8ceddf8b565a09ca43361d65d4e50581d99e","pins":[{"id":"d_20261231","engineDigest":"7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1","trackContentHash":"865a8ebd7c2f2a0ab0c39b1a77fea980fc4871e1e59035c49905d152c1845b2b","sha256":"8678f42e0c0b7ca8b0d65c32e5f8d98774e8988cb54a9cee9ff345af9efc9955","encodedBytes":740,"decodedBytes":1158}]},{"generation":104,"indexSha256":"d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4","interimSha256":"647156a352f42164037b3330fa3e98cc6c44fbc490d89e2806c3eb7b1f4d8bb9","pins":[{"id":"kodub_1799006400000","engineDigest":"7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1","trackContentHash":"550b07c9f908cdffc534fda596be45b15db1803ddbd05014c001e27ffdbbd578","sha256":"d69bedc07ee3f07a535fab941ec00158c8d9e4aed12d45fa7812cf0a217cd8f9","encodedBytes":1467,"decodedBytes":2797}]}]);
const previewKeys = ['id','kind','trackId','startsAt','endsAt','maxRp'];
const identity = ['accountId','submittedAt','timeMs','frames','runId','replayHash','carStyle'];
const bodyKeys = [...identity,'trackId','periodId','replay'];
const rowKeys = [...identity,'uploadId','bindingSha256','sha256','encodedBytes','decodedBytes'];
const exact = (v,keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
const matches = (a,b,keys) => keys.every(k => a[k] === b[k]);
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const encode = text => new TextEncoder().encode(text);
const digest = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
  n=>n.toString(16).padStart(2,'0')).join('');
const bounded = record => hash(record?.sha256) &&
  Number.isSafeInteger(record.encodedBytes) && record.encodedBytes>0 && record.encodedBytes<=131072 &&
  Number.isSafeInteger(record.decodedBytes) && record.decodedBytes>0 && record.decodedBytes<=131072;
function canonical(value,limit) {
  if(typeof value!=='string'||!value.length||value.length>limit||!/^[A-Za-z0-9_-]+$/.test(value))return false;
  const wire=value.replaceAll('-','+').replaceAll('_','/');
  return btoa(atob(wire)).replace(/=+$/,'')===wire;
}
async function consume(reader,limit,active) {
  const value=new Uint8Array(limit);
  let at=0;
  try {
    while(active()){
      const packet=await reader.read();
      if(!active())return null;
      if(packet.done)return at===limit?value:null;
      if(packet.value.length>limit-at)return null;
      value.set(packet.value,at);at+=packet.value.length;
    }
    return null;
  } finally { await reader.cancel().catch(()=>{}); }
}
async function readPractice(record,active) {
  if(!active()||!bounded(record))return null;
  const url=new URL('./practice/'+record.sha256+'.bin',import.meta.url);
  const response=await fetch(url,{cache:'force-cache',credentials:'omit',redirect:'error',
    signal:AbortSignal.timeout(12000)});
  if(!response.body)return null;
  if(!active()||response.status!==200||response.headers.has('Content-Range')){
    await response.body.cancel().catch(()=>{});
    return null;
  }
  const bytes=await consume(response.body.getReader(),record.encodedBytes,active);
  if(!bytes||!active()||await digest(bytes)!==record.sha256||!active())return null;
  for(let i=0;i<bytes.length;i++)bytes[i]^=167;
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoded=await consume(reader,record.decodedBytes,active);
  if(!decoded||!active())return null;
  const text=new TextDecoder('utf-8',{fatal:true}).decode(decoded),obj=JSON.parse(text);
  return JSON.stringify(obj)===text?obj:null;
}
function unique(values,key) {
  const seen=new Set(),collisions=new Set();
  for(const item of values){
    const v=item?.[key];if(seen.has(v))collisions.add(v);
    seen.add(v);
  }
  return v=>!collisions.has(v);
}
async function connectSavedPlayback(result,period,current) {
  const p=result?.practicePin,capture=result?.capture;
  const samePin=['generation','indexSha256','interimSha256'];
  const supplement=p&&[...replaySupplements,weeklyPlayback].find(s=>s&&matches(p,s,samePin));
  const manifest=supplement||practicePins;
  const support=manifest.pins.find(x=>x.id===period?.id);
  if(!p||!Object.isFrozen(p)||result.kind!=='interim'||!support||
     !(matches(p,manifest,samePin)||!supplement&&carriedPracticePins&&matches(p,carriedPracticePins,samePin))||
     !Object.isFrozen(capture)||!Object.isFrozen(capture.rows)||!capture.rows.length||
     !period.scheduleOnly||period.archived||period.historyOnly||period.enabled===false)return null;
  const original={...period};
  let retired=false;
  const live=()=>{
    if(!retired&&current()===true&&result.current()===true&&matches(original,period,previewKeys)&&
       Date.now()>=original.startsAt&&Date.now()<original.endsAt)return true;
    retired=true;return false;
  };
  const header=['schema','generation','indexSha256','interimSha256','period','cutoff','engineDigest','trackContentHash','entries'];
  const doc=await readPractice(support,live);
  if(!live()||!exact(doc,header)||doc.schema!=='ranked-saved-practice-v1'||
     // Only the original 103 recordings have a carried 104 field.
     !matches(doc,manifest,samePin)||
     !matches(doc,support,['engineDigest','trackContentHash'])||
     doc.cutoff!==capture.cutoff||!exact(doc.period,previewKeys)||!matches(doc.period,original,previewKeys)||
     !Array.isArray(doc.entries)||doc.entries.length>capture.rows.length)return null;
  const periodId=original.id,trackId=original.trackId;
  const byOwner=new Map(capture.rows.map(row=>[row.accountId,row])),targets=new Map();
  if(byOwner.size!==capture.rows.length)return null;
  const owners=unique(doc.entries,'accountId'),runs=unique(doc.entries,'runId');
  for(const item of doc.entries){
    if(!live())return null;
    const row=byOwner.get(item?.accountId);
    if(!row||!Object.isFrozen(row)||!row.verified||!exact(item,rowKeys)||!bounded(item)||
       !owners(item.accountId)||!runs(item.runId)||item.uploadId!==null||
       !matches(row,item,['accountId','timeMs','submittedAt'])||item.frames!==row.timeMs||
       !hash(item.runId)||!hash(item.replayHash)||!hash(item.bindingSha256))continue;
    try {
      if(!canonical(item.carStyle,256))continue;
      const {accountId,frames,runId,replayHash,timeMs,uploadId}=item;
      const key=await digest(encode(JSON.stringify({accountId,frames,lane:'event',periodId,replayHash,runId,timeMs,trackId,uploadId})));
      if(key!==item.bindingSha256)continue;
      const proof=Object.freeze(item);
      targets.set(row,Object.freeze({proof,async read(wanted) {
        const active=()=>live()&&wanted()===true;
        const data=await readPractice(proof,active);
        if(!active()||!exact(data,bodyKeys)||data.trackId!==trackId||data.periodId!==periodId||
           !matches(data,proof,identity)||!canonical(data.replay,65536)||
           await digest(encode(data.replay))!==proof.replayHash||!active())return null;
        return Object.freeze(data);
      }}));
    }catch{ /* An invalid encoding cannot authorize a different row. */ }
  }
  return live()?Object.freeze({select:row=>live()?targets.get(row):null}):null;
}

// Frozen row references, not account/time joins. Nothing here owns a scored session.
function createSavedPractice({rows, personal, current, filterRevision, connect, styleValid, prepare, authorize, dispatch, changed}) {
  const selected = new Set(), targets = new Map(), failed = new Set();
  const targetFor=row=>personal&&row===personal.row?personal:targets.get(row);
  let visible = rows, page, filter, revision = 0, busy = false, loading = true;
  let retired = false, started = false, status = '';
  const valid = () => {
    try { if (!retired && current() === true) return true; } catch {}
    retired = true;
    return false;
  };
  const actionable = () => !started && valid();
  const notify = text => { status = text; changed(); };
  const hint = row => loading && row!==personal?.row ? 'Checking saved replay' :
    failed.has(row) ? 'Saved replay unavailable. Retry or unselect.' :
    !!targetFor(row) ? (selected.has(row) ? 'Ghost selected' : 'Select ghost') : 'Saved event replay unavailable';
  function update(group, replace) {
    if (!actionable() || group.length > 10 || group.some(r => (r!==personal?.row&&!visible.includes(r)) || !targetFor(r))) {
      if (actionable()) notify('Saved event replay unavailable');
      return;
    }
    // The native roster accepts one car per owner. Replace an older self
    // selection without removing anyone else's selected ghost.
    if (!replace && group.length===1) {
      const next=group[0];
      for(const old of selected)if(old!==next&&old.accountId===next.accountId)selected.delete(old);
    }
    if (!replace && !selected.has(group[0]) && selected.size >= 10) return notify('Select up to 10 ghosts');
    revision++;
    const same = selected.size === group.length && group.every(r => selected.has(r));
    if (replace) selected.clear();
    if (!same || !replace) for (const row of group) {
      if (selected.has(row)) selected.delete(row);
      else selected.add(row);
    }
    notify('');
  }
  async function reconcile(){
    const previous=personal,row=personal?.published,proof=row&&targets.get(row)?.proof;
    if(!row||personal.row===row||busy||!actionable())return;
    try {
      if(!await personal.matches(proof)||previous!==personal||busy||!actionable()||personal.row===row)return;
    } catch { return; }
    const old=personal.row;
    if(selected.delete(old))selected.add(row);
    failed.delete(old);
    personal.row=row;
    revision++;
    personal.redraw();
  }
  return {
    reconcile,
    replacePersonal(next){
      if(personal){selected.delete(personal.row);failed.delete(personal.row);}
      personal=next;
      revision++;
      status='';
      void reconcile();
    },
    async init() {
      try {
        const source = await connect(valid);
        if (!source || !valid()) return;
        for (const row of rows) {
          const target = source.select(row);
          if (target && styleValid(target.proof.carStyle)) targets.set(row, target);
        }
        await reconcile();
      } catch { targets.clear(); }
      finally {
        loading = false;
        if (actionable()) notify('');
      }
    },
    show(list, nextPage, nextFilter) {
      if (page !== nextPage || filter !== nextFilter || list.length !== visible.length ||
          list.some((r, i) => r !== visible[i])) revision++;
      visible = list; page = nextPage; filter = nextFilter;
      for (const row of selected) if (row!==personal?.row&&!visible.includes(row)) selected.delete(row);
    },
    get rows() { return visible; },
    get count() { return selected.size; },
    get busy() { return busy; },
    get status() { return status; },
    hint,
    available: row => !!targetFor(row),
    style: row => targetFor(row)?.proof.carStyle,
    has: row => selected.has(row),
    toggle: row => update([row], false),
    group: group => update(group, true),
    async quick(picks,command) {
      if (busy || !actionable()) return false;
      if (!picks.length || picks.some(r => !visible.includes(r) || !targetFor(r))) {
        notify(command==='rival'?'No saved faster rival available.':'First-place replay unavailable.');
        return false;
      }
      const combined = new Set([...selected].filter(old=>!picks.some(row=>row.accountId===old.accountId)).concat(picks));
      if (combined.size>10) { notify('Unselect a ghost first.'); return false; }
      revision++;
      selected.clear();
      for(const row of combined) selected.add(row);
      return this.launch('race');
    },
    async launch(mode) {
      if (busy || !actionable() || !['watch', 'race'].includes(mode) || (mode === 'watch' && !selected.size)) return false;
      const token = revision, chosen = [...selected];
      const active = () => actionable() && revision === token && (!filterRevision || filterRevision() === filter);
      busy = true;
      try {
        notify(chosen.length ? 'Checking selected ghosts...' : '');
        const ghosts = [];
        for (const row of chosen) {
          if (!active()) return false;
          const target = targetFor(row);
          try {
            const payload = await target.read(active);
            if (!active()) return false;
            if (!payload) throw Error();
            const ghost = await prepare(row, target.proof, payload);
            if (!active()) return false;
            if (!ghost) throw Error();
            failed.delete(row);
            ghosts.push(ghost);
          } catch {
            if (active()) { failed.add(row); status = 'Selected replay unavailable. Retry or unselect.'; }
            return false;
          }
        }
        if (!active()) return false;
        const admission=await authorize(ghosts,mode);
        if(admission===false)return false;
        if (!active()) return false;
        // Native disposal may synchronously remove the board. The handoff owns its own guard.
        started = true;
        dispatch(mode, Object.freeze(ghosts),admission);
        return true;
      } catch {
        started = false;
        if (active()) status = 'Unable to start. Reopen this event.';
        return false;
      } finally {
        busy = false;
        if (actionable()) {
          if (status === 'Checking selected ghosts...') status = '';
          changed();
        }
      }
    }
  };
}

function decoratePracticeRow(button, row, practice, showHint) {
  const state = button.querySelector('.verified-state');
  const erp = 'ERP not finalized';
  const hint = () => erp + ' | ' + practice.hint(row);
  const explain = () => showHint(hint());
  button.type = 'button';
  button.tabIndex = 0;
  button.disabled = false;
  button.onfocus = explain;
  button.onclick = event => {
    if (!state?.contains(event.target) && practice.available(row)) practice.toggle(row);
    explain();
  };
  if (state) {
    state.title = erp;
    if (state.style) state.style.pointerEvents = 'auto';
    const icon = state.querySelector('img');
    if (icon) icon.alt = 'Verified time at capture';
  }
  return () => {
    const selected = practice.has(row);
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-description', hint());
    button.title = hint();
    const label = state?.querySelector('.sq-event-status-label');
    if (label) {
      label.hidden = !practice.hint(row).includes('unavailable');
      label.textContent = label.hidden ? '' : 'Replay unavailable';
    }
  };
}

return {connectSavedPlayback,createSavedPractice,decoratePracticeRow};
})();
import {eventFinishPlace} from './placement.mjs';
import {createEventSession,keepEventBest,matchingEventRuns} from './session.mjs';
import {installNativeLocalBinding} from './native-binding.mjs?v=153';
import {installFinishCapture} from './native-finish.mjs?v=485';
import {prepareOwnEventGhost} from './native-replay.mjs?v=485';
import {confirmPartialReplaySelection} from '../tools/partial-replay-selection.mjs?v=513';
import {finishOrdinal} from '../tools/finish-presentation.mjs?v=513';
import {eventAwardPresentation,publishedEventAwardPresentation} from '../tools/event-award-presentation.mjs?v=513';
const eventAwardRowRestricted=row=>publishedEventAwardPresentation(row).status==='held';
const STORE='polytrack-062-events-v1',QUEUE=STORE+'-queue',BEST=STORE+'-best';
const SUBMISSION_RETRY=STORE+'-submission-retry-v1';
const REPLAYS=STORE+'-replays',PROFILE_CACHE='polytrack-0.6.2-s1-overall-snapshot-v5';
const ROLLING_TRACK_ID='fb769ac2ea77e8f19a21a9dd3071742f2342bd49c41e4748d7e8c7903d4f0778';
const PERMANENT_ROLLING=Object.freeze({id:'permanent-rolling-hills',kind:'permanent',trackId:ROLLING_TRACK_ID,trackName:'Rolling Hills Racer',maxRp:1001,permanent:true});
// Client compatibility only. Published data selects the policy; no award migration here.
export function permanentRollingPolicy(value){
  const board=value?.id==='permanent-rolling-hills'&&value.kind==='permanent'&&value.trackId===ROLLING_TRACK_ID&&
    value.complete===true&&value.sourceComplete!==false&&value.publicationPending!==true&&Array.isArray(value.entries)&&value.entries.length<=10000;
  const component=value?.complete===true&&value.eventRpComplete===true?value.dynamicComponents?.permanentRollingHills:null;
  const source=board?value:component?.status==='complete'&&component.id==='permanent-rolling-hills'&&component.trackId===ROLLING_TRACK_ID?component:null;
  if(!source)return null;
  if(source.scoreVersion==='rolling-hills-pace-placement-v2'&&source.maxRp===10101)return {maxRp:10101,scoreVersion:source.scoreVersion};
  if((source.scoreVersion===undefined||source.scoreVersion==='rolling-hills-live-verified-v1')&&source.maxRp===1001)
    return {maxRp:1001,scoreVersion:'rolling-hills-live-verified-v1'};
  return null;
}
export function preferPermanentRollingSource(current,incoming){
  const prior=permanentRollingPolicy(current),next=permanentRollingPolicy(incoming);
  if(!next)return current;
  if(!prior)return incoming;
  if(prior.maxRp!==next.maxRp)return next.maxRp>prior.maxRp?incoming:current;
  const metadata=value=>value.dynamicComponents?.permanentRollingHills||value;
  const before=metadata(current),after=metadata(incoming);
  if(Number.isSafeInteger(before.sourceRevision)&&Number.isSafeInteger(after.sourceRevision)&&before.sourceRevision!==after.sourceRevision)
    return after.sourceRevision>before.sourceRevision?incoming:current;
  if(Number.isSafeInteger(before.updatedAt)&&Number.isSafeInteger(after.updatedAt)&&after.updatedAt<before.updatedAt)return current;
  return incoming;
}
export function permanentRollingReward(board,totals,accepted=null){
  const preferred=preferPermanentRollingSource(accepted,preferPermanentRollingSource(board,totals));
  const policy=permanentRollingPolicy(preferred)||{maxRp:1001,scoreVersion:'rolling-hills-live-verified-v1'};
  return {...policy,text:'Normal RP + up to '+policy.maxRp.toLocaleString('en-US')+' Event RP',
    title:policy.maxRp===10101?'Published v2 policy: pace relative to the target and competition rank, with tied times sharing rank. Up to 10,101 Event RP; repeated PBs do not stack. Actual earned ERP comes only from published verified results.':
      'Legacy published policy: up to 1,001 Event RP, based on the fastest verified Rolling Hills time. No v2 award is assumed; repeated PBs do not stack.'};
}
export function permanentRollingRunPresentation(row,board){
  const award=publishedEventAwardPresentation(row);
  if(award.status==='awarded')return {text:award.score.toLocaleString('en-US')+' ERP',title:'ERP: '+award.score.toLocaleString('en-US'),estimated:false};
  const policy=permanentRollingPolicy(board);
  if(award.status==='pending'&&policy?.scoreVersion==='rolling-hills-pace-placement-v2'&&
    board.totalEntries===board.entries.length&&board.entries.length>0&&board.entries.length<=10000&&board.ranksExact!==false&&board.totalEntriesExact!==false&&
    Number.isSafeInteger(board.targetMs)&&board.targetMs>0&&board.targetMs<=300000&&row.timeMs>=board.targetMs&&
    Number.isSafeInteger(row?.timeMs)&&row.timeMs>0&&row.timeMs<=300000&&typeof row.accountId==='string'&&row.accountId&&
    (row.trackId===undefined||row.trackId===ROLLING_TRACK_ID)&&
    new Set(board.entries.map(entry=>entry.accountId)).size===board.entries.length&&
    board.entries.every(entry=>typeof entry.accountId==='string'&&entry.accountId&&Number.isSafeInteger(entry.timeMs)&&entry.timeMs>0&&entry.timeMs<=300000&&(entry.trackId===undefined||entry.trackId===ROLLING_TRACK_ID)&&publishedEventAwardPresentation(entry).status==='awarded')){
    const ranked=[...board.entries].sort((a,b)=>a.timeMs-b.timeMs);
    let competitionRank=0;
    const consistent=ranked[0].timeMs===board.targetMs&&ranked.every((entry,index)=>{
      if(!index||entry.timeMs!==ranked[index-1].timeMs)competitionRank=index+1;
      return entry.rank===competitionRank;
    });
    const rank=1+ranked.filter(entry=>entry.accountId!==row.accountId&&entry.timeMs<row.timeMs).length;
    if(!consistent||row.rank!==undefined&&row.rank!==null&&row.rank!==rank)
      return {text:award.text,title:'ERP pending. Consistent published target, time and competition rank metadata is required for an estimate.',estimated:false};
    const estimate=Math.floor(10101*(board.targetMs/row.timeMs)**2/rank**.75);
    return {text:'Estimated '+estimate.toLocaleString('en-US')+' ERP if verified',
      title:'Estimated ERP: '+estimate.toLocaleString('en-US')+' if verified. Not awarded yet.',estimated:true};
  }
  return {text:award.text||'ERP unavailable',title:award.title,estimated:false};
}
export function rollingEventBadgePresentation(normalRow,board,trackId=normalRow?.trackId){
  if(trackId!==ROLLING_TRACK_ID||normalRow?.trackId!==undefined&&normalRow.trackId!==trackId||!permanentRollingPolicy(board)||
    !EVENT_RECORD_HASH.test(normalRow?.accountId||normalRow?.userId||'')||eventAwardRowRestricted(normalRow))return null;
  const accountId=normalRow.accountId||normalRow.userId,timeMs=normalRow.timeMs??normalRow.frames??normalRow.raceTimeFrames;
  const hash=normalRow.replayHash;
  if(!Number.isSafeInteger(timeMs)||timeMs<1||timeMs>EVENT_TIME_LIMIT||!EVENT_RECORD_HASH.test(hash||''))return null;
  const matches=board.entries.filter(entry=>entry.accountId===accountId);
  if(matches.length>1)return null;
  const entry=matches[0];
  if(entry&&entry.timeMs===timeMs&&entry.replayHash===hash){
    const actual=publishedEventAwardPresentation(entry);
    if(actual.status!=='awarded')return null;
    return {text:actual.score.toLocaleString('en-US')+' ERP',estimated:false,
      title:'ERP: '+actual.score.toLocaleString('en-US')};
  }
  if(normalRow.local===true||normalRow.localPending===true||!eventRowVerified(normalRow)||
    normalRow.physicsVerified!==true||normalRow.replayIntegrityVerified!==true)return null;
  const provisional=permanentRollingRunPresentation({...normalRow,accountId,timeMs,rank:undefined,pending:true,verified:false,eventRpEligible:false,verificationStatus:'waiting'},board);
  if(!provisional.estimated)return null;
  return provisional;
}
export function createRollingEventErpDecorator(bridge,getBoard){
  const bindings=new WeakMap();
  function decorate(button,row,trackId){
    const prior=bindings.get(button),host=button?.closest?.('.leaderboard-ui'),state=button?.querySelector?.('.verified-state'),icon=state?.querySelector?.('img');
    const clear=()=>{if(prior){if(prior.state.dataset.sqRollingErpTitle===prior.title)delete prior.state.dataset.sqRollingErpTitle;if(prior.state.title?.endsWith(prior.suffix))prior.state.title=prior.state.title.slice(0,-prior.suffix.length);prior.state.setAttribute('aria-label',prior.state.title);if(prior.icon?.title===prior.iconTitle)prior.icon.title=prior.baseIconTitle;bindings.delete(button);}};
    if(!host||host.classList.contains('sq-event-board')||!state||!row||bridge.currentTrackId?.()!==trackId){clear();return;}
    const presentation=rollingEventBadgePresentation(row,getBoard(),trackId);if(!presentation){clear();return;}
    if(prior&&prior.state!==state)clear();
    const suffix=' | '+presentation.title,base=prior&&state.title?.endsWith(prior.suffix)?state.title.slice(0,-prior.suffix.length):state.title||'';
    const baseIconTitle=prior?.baseIconTitle??icon?.title??'';
    state.dataset.sqRollingErpTitle=presentation.title;
    state.title=base+suffix;state.setAttribute('aria-label',state.title);if(icon)icon.title=state.title;
    bindings.set(button,{state,icon,suffix,title:presentation.title,iconTitle:state.title,baseIconTitle});
  }
  return {decorate};
}
export function eventResetLabel(period,locale){
  if(!Number.isSafeInteger(period?.endsAt)||period.endsAt<=0||period.endsAt>8640000000000000)return 'Reset date unavailable';
  return new Intl.DateTimeFormat(locale,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(period.endsAt)+' Local';
}
export function eventRewardLabel(period){
  const cap=period?.maxRp;
  return Number.isFinite(cap)&&cap>0?'Up to '+cap+' Event RP':'Event RP details unavailable';
}
// The static catalog may still list closed events under periods after rotation.
export function savedAwardPeriods(live,saved,at){
  const ended=(Array.isArray(saved?.periods)?saved.periods:[]).filter(p=>
    Number.isSafeInteger(p?.endsAt)&&p.endsAt<=at);
  return [...(live.periods||[]),...ended,...(saved?.archives||[])];
}

export function eventRunDate(row,at=Date.now()){
  const stamp=eventDisplayRunAt(row,at);
  if(!stamp)return {label:'Date unavailable',title:'This saved result has no run date.'};
  const seconds=Math.floor((at-stamp)/1000),minutes=Math.floor(seconds/60),hours=Math.floor(minutes/60),days=Math.floor(hours/24);
  return {label:days?days+' day'+(days===1?'':'s')+' ago':hours?hours+' hour'+(hours===1?'':'s')+' ago':minutes?minutes+' min ago':'Just now',title:new Date(stamp).toLocaleString()};
}
export function eventVerificationLabel(row,pending=!!row?.pending,locale){
  const runAt=eventDisplayRunAt(row),verdictAt=!pending&&validEventTimestamp(row?.verifiedAt)?row.verifiedAt:null;
  const at=runAt||verdictAt;
  const prefix=runAt?!eventExactRunAt(row)&&!validEventTimestamp(row?.runAt)?'Received ':'':verdictAt?'Verification date ':'';
  const date=at?prefix+new Date(at).toLocaleString(locale,{year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',minute:'2-digit'}):'Date unavailable';
  return date+' - '+(pending?(row?.source==='local-event-recording'?'Saved on this device':'Pending'):'Verified');
}
export function eventExactRunAt(row,at=Date.now()){
  for(const field of ['runCreatedAt','pbAt','createdAt']){
    const value=Number(row?.[field]);
    if(Number.isSafeInteger(value)&&value>=946684800000&&value<=Math.min(at,8640000000000000))return value;
  }
  const uploadId=Number(row?.uploadId);
  if(Number.isSafeInteger(uploadId)&&uploadId>=946684800000000){
    const value=Math.floor(uploadId/1000);
    if(value<=Math.min(at,8640000000000000))return value;
  }
  return null;
}
function validEventTimestamp(value,at=Date.now()){
  return Number.isSafeInteger(value)&&value>=946684800000&&value<=Math.min(at,8640000000000000);
}
export function eventDisplayRunAt(row,at=Date.now()){
  return eventExactRunAt(row,at)||[row?.runAt,row?.submittedAt,row?.receivedAt].find(value=>validEventTimestamp(value,at))||null;
}
export function decorateArchivedReplayUnavailable(target,row){
  if(row?.replayUnavailable!==true)return;
  const label=target.ownerDocument.createElement('span');
  label.textContent='Replay unavailable';
  label.title='No replay is available for this saved archived finish. This does not indicate new verification.';
  target.append(target.ownerDocument.createTextNode(' '),label);
}
export function observeArchiveReplayLabels(root,periods,snapshots){
  const decorate=()=>{
    for(const card of root.querySelectorAll('[data-archive-event-id]')){
      const period=periods.find(period=>period.id===card.dataset.archiveEventId);
      const entries=archivePeriodCounts(period,snapshots.get(period?.id)).verifiedEntries;
      const items=card.querySelectorAll('.sq-archive-standings ol > li');
      for(const [index,item] of [...items].entries()){
        if(entries[index]?.replayUnavailable!==true||item.dataset.sqReplayUnavailable==='true')continue;
        decorateArchivedReplayUnavailable(item.children[1],entries[index]);
        item.dataset.sqReplayUnavailable='true';
      }
    }
  };
  // The archive renderer owns lazy loading and pagination; decorate its new rows only.
  const observer=new MutationObserver(decorate);
  observer.observe(root,{childList:true,subtree:true});decorate();
  return observer;
}
export function decorateEventRowPresentation(button,row,at=Date.now()){
  const position=button.querySelector('.left .position'),ordinal=eventOrdinal(row.rank);
  if(position&&ordinal){
    // Match the native row: large numeric rank and a quiet inherited-font suffix.
    const parts=finishOrdinal(row.rank),doc=position.ownerDocument||button.ownerDocument;
    const suffix=doc.createElement('span');suffix.textContent=parts.suffix;
    position.replaceChildren(doc.createTextNode(parts.number.replace(/\B(?=(\d{3})+(?!\d))/g,'\u202f')),suffix);
    position.setAttribute('aria-label',ordinal);
    if(Number.isSafeInteger(row.originalRank)&&row.originalRank>0){
      position.dataset.sqOriginalRank=String(row.originalRank);
      position.title='Saved snapshot place #'+row.originalRank+(row.originalRank!==row.rank?'; visible field place #'+row.rank: '');
    }
  }
  const state=button.querySelector('.verified-state');
  if(!state)return;
  const verified=eventRowVerified(row);
  state.dataset.sqRunStatus=verified?'verified':row.source==='local-event-recording'?'local':
    ['submitted-event-recording','pending-event-playback'].includes(row.source)?'submitted':'unchecked';
  state.classList?.toggle('verified',verified);state.classList?.toggle('pending',!verified);
  const icon=state.querySelector?.('img');
  if(icon){icon.src=verified?'images/state_verified.svg':'images/state_pending.svg';icon.alt=verified?'Verified replay':'Unverified recording';}
  let statusLabel=state.querySelector?.('.sq-event-status-label');
  if(!statusLabel&&state.append){statusLabel=button.ownerDocument.createElement('span');statusLabel.className='sq-event-status-label';state.append(statusLabel);}
  if(statusLabel){statusLabel.textContent=verified?'':row.source==='local-event-recording'?'Local PB':'Pending';statusLabel.hidden=verified;}
  const exact=eventExactRunAt(row,at);
  if(exact)state.dataset.sqPbAt=String(exact);else delete state.dataset.sqPbAt;
  const label=eventVerificationLabel(row,!verified);
  // The shared status decorator preserves this date, including its receipt-time qualifier.
  state.dataset.sqNativeDate=label.slice(0,label.lastIndexOf(' - '));
  const dateText=[...state.childNodes].find(node=>node.nodeType===3);
  if(dateText&&!eventDisplayRunAt(row,at)&&verified&&validEventTimestamp(row?.verifiedAt,at))dateText.textContent=state.dataset.sqNativeDate;
  if(!eventDisplayRunAt(row,at)&&(!verified||!validEventTimestamp(row?.verifiedAt,at))){
    const text=[...state.childNodes].find(node=>node.nodeType===3);
    if(text)text.textContent='Date unavailable';
  }
  const earned=publishedEventAwardPresentation(row);
  const tooltip=earned.status==='awarded'?label.replace(/ - Verified$/, ' - Run verified')+' | ERP: '+earned.score.toLocaleString('en-US'):label;
  if(earned.status==='awarded'&&icon)icon.title=tooltip;
  else if(icon)icon.removeAttribute?.('title');
  state.title=tooltip;state.setAttribute('aria-label',tooltip);
}
export function eventStandingsLabel(board,at=Date.now(),failed=false){
  if(board?._publicBackup){
    const packageAt=Number(board._snapshotPackageAt)||0,changed=Number(board.updatedAt)||0;
    const age=value=>{const m=Math.max(0,Math.floor((at-value)/60000));return m<1?'less than 1m':m<60?m+'m':m<1440?Math.floor(m/60)+'h':Math.floor(m/1440)+'d';};
    return (failed||board._eventRefreshFailed?'Refresh failed. ':'')+'Snapshot package · '+(packageAt?age(packageAt)+' old':'age unknown')+(changed?' · Standings changed '+age(changed)+' ago':'');
  }
  const capture=board?._publicBackup&&Number(board._snapshotCapturedAt)>0?Number(board._snapshotCapturedAt):0;
  const stamp=capture||Number(board?.updatedAt)||0,seconds=stamp?Math.max(0,Math.floor((at-stamp)/1000)):null;
  const age=seconds===null?'':seconds<60?'just now':seconds<3600?Math.floor(seconds/60)+'m':seconds<86400?Math.floor(seconds/3600)+'h':Math.floor(seconds/86400)+'d';
  const source=board?._publicBackup?'Snapshot data':board?.saved?'Cached standings':board?.archived?'Final standings':'Published standings';
  const freshness=capture?(seconds<60?'less than 1m old':age+' old'):age?'updated '+age+(seconds<60?'':' ago'):'update time unavailable';
  return (failed||board?._eventRefreshFailed?'Refresh failed. ':'')+source+' · '+freshness;
}
export function liveTimedEventPeriods(periods,at=Date.now()){
  const unique=new Map();
  for(const period of (Array.isArray(periods)?periods:[]))if(period?.id&&period.id!==PERMANENT_ROLLING.id&&period.kind!=='permanent'&&period.enabled!==false&&!period.archived&&period.startsAt<=at&&period.endsAt>at&&!unique.has(period.id))unique.set(period.id,period);
  const order={kodub:0,weekly:1,daily:2};
  return [...unique.values()].sort((a,b)=>(order[a.kind]??3)-(order[b.kind]??3)||a.endsAt-b.endsAt||String(a.id).localeCompare(String(b.id)));
}
export function eventCatalogFreshUntil(periods,at=Date.now(),maxAge=300000){
  const age=Number.isSafeInteger(maxAge)&&maxAge>0?maxAge:300000;
  let nextBoundary=Infinity;
  for(const period of Array.isArray(periods)?periods:[]){
    if(!period?.id||period.id===PERMANENT_ROLLING.id||period.kind==='permanent'||period.enabled===false||period.archived===true)continue;
    for(const boundary of [period.startsAt,period.endsAt])if(Number.isSafeInteger(boundary)&&boundary>at)nextBoundary=Math.min(nextBoundary,boundary);
  }
  return Math.min(at+age,nextBoundary);
}
const eventDataStorage=()=>globalThis.__ptRankedDataStorage||localStorage;
const read=(key,fallback)=>{try{return JSON.parse(eventDataStorage().getItem(key))??fallback;}catch{return fallback;}};
const isEventBoardCacheKey=key=>typeof key==='string'&&/^polytrack-062-events-v1-(?:totals|permanent(?:-rolling-hills)?|[dw]_\d{8}|kodub_\d+|archive-\d{4}-\d{2})$/.test(key);
const eventBoardCacheLimit=8,eventBoardMaxChars=256*1024;
function eventBoardKeys(storage){
  const keys=[];
  try{if(typeof storage.cacheKeys==='function')return storage.cacheKeys().filter(isEventBoardCacheKey);
    for(let i=0;i<storage.length;i++){const key=storage.key(i);if(isEventBoardCacheKey(key))keys.push(key);}
  }catch{/* Storage may be disabled. */}
  return keys;
}
function dropEventBoard(storage,key){try{storage.removeItem(key);}catch{/* Rebuildable cache only. */}}
export function writeEventRecord(storage,local,key,value){
  const raw=JSON.stringify(value);
  try{storage.setItem(key,raw);}
  catch(error){
    if((key!==QUEUE&&key!==BEST)||!['QuotaExceededError','NS_ERROR_DOM_QUOTA_REACHED'].includes(error?.name)||!local)throw error;
    const boards=eventBoardKeys(local);
    if(!boards.length)throw error;
    for(const board of boards)dropEventBoard(local,board);
    storage.setItem(key,raw);
  }
}
export function saveEventBoardCache(storage,key,value){
  if(!isEventBoardCacheKey(key))return false;
  const raw=JSON.stringify(value);
  if(raw.length>eventBoardMaxChars){dropEventBoard(storage,key);return false;}
  const previous=eventBoardKeys(storage).filter(item=>item!==key);
  const periodOrder=item=>{const id=item.slice(STORE.length+1);if(id==='totals'||id.startsWith('permanent'))return Infinity;
    const date=id.match(/^(?:[dw]_)(\d{4})(\d{2})(\d{2})$/),archive=id.match(/^archive-(\d{4})-(\d{2})$/);
    return date?Date.UTC(+date[1],+date[2]-1,+date[3]):archive?Date.UTC(+archive[1],+archive[2]-1):Number(id.slice(6))||0;
  };
  previous.sort((a,b)=>(periodOrder(b)-periodOrder(a))||a.localeCompare(b));
  for(const stale of previous.slice(eventBoardCacheLimit-1))dropEventBoard(storage,stale);
  storage.setItem(key,raw);return true;
}
const write=(key,value)=>{let local;try{local=globalThis.localStorage;}catch{/* Managed cache can still be available. */}return writeEventRecord(eventDataStorage(),local,key,value);};
const cacheWrite=(key,value)=>{try{if(isEventBoardCacheKey(key))saveEventBoardCache(eventDataStorage(),key,value);else write(key,value);}catch{/* Cache storage is optional; never discard a successful cloud read. */}};
export function sameEventSubmission(a,b){
  return !!a&&!!b&&['accountId','periodId','attemptId','timeMs','frames','replay'].every(key=>a[key]===b[key]);
}
export function createEventSubmissionRetry({load,save,now=Date.now,random=Math.random}){
  const key=run=>JSON.stringify([run.accountId,run.periodId,run.attemptId]);
  const valid=row=>row&&Number.isSafeInteger(row.failures)&&row.failures>=0&&row.failures<=100&&
    Number.isSafeInteger(row.at)&&row.at>=0&&Number.isSafeInteger(row.nextAt)&&row.nextAt>=row.at&&row.nextAt-row.at<=86400000;
  function state(){
    const raw=load(),at=now(),clean=rows=>Object.fromEntries(Object.entries(rows&&typeof rows==='object'?rows:{})
      .filter(([,row])=>valid(row)).slice(-128));
    if(raw==null)return {version:1,attempts:{},accounts:{},quotaUntil:0};
    if(raw.version!==1)throw Error('Event retry state unavailable');
    return {version:1,attempts:clean(raw.attempts),accounts:clean(raw.accounts),
      quotaUntil:Number.isSafeInteger(raw.quotaUntil)&&raw.quotaUntil>at?Math.min(raw.quotaUntil,at+86400000):0};
  }
  function persist(value){if(save(value)!==true)throw Error('Event retry state was not saved');}
  function bound(value,queue){
    const pending=new Set(queue.map(key));
    value.attempts=Object.fromEntries(Object.entries(value.attempts).filter(([id])=>pending.has(id)));
    value.accounts=Object.fromEntries(Object.entries(value.accounts).filter(([,row])=>now()-row.at<86400000));
    return value;
  }
  function due(value,run){return Math.max(value.quotaUntil,value.attempts[key(run)]?.nextAt||0,value.accounts[run.accountId]?.nextAt||0);}
  return {
    dueAt:run=>due(state(),run),
    untriedAndDue(run){const value=state();return !value.attempts[key(run)]&&due(value,run)<=now();},
    reserve(run,queue){
      const value=bound(state(),queue),at=now();if(at<due(value,run))return false;
      // Persist a short in-flight lease before I/O. Reload/online/storage events
      // cannot immediately repeat an unacknowledged attempt. Web Locks serialize tabs.
      const previous=value.attempts[key(run)],account=value.accounts[run.accountId];
      value.attempts[key(run)]={failures:previous?.failures||0,at,nextAt:at+60000};
      value.accounts[run.accountId]={attempt:key(run),failures:Math.max(previous?.failures||0,account?.failures||0),at,nextAt:at+60000};
      persist(value);return true;
    },
    failed(run,error,queue){
      const value=state(),at=now(),prior=value.attempts[key(run)],account=value.accounts[run.accountId];
      const failures=Math.min(100,Math.max(prior?.failures||0,account?.failures||0)+1);
      const reason=String(error?.code||'')+' '+String(error?.message||error||'');
      const quota=/resource-exhausted|quota|429/i.test(reason),auth=/unauthenticated|permission-denied|auth\//i.test(reason);
      const base=Math.max([60000,300000,900000,3600000][Math.min(3,failures-1)],quota?3600000:auth?900000:0);
      const jitter=Math.max(0,Math.min(1,Number(random())||0));
      const row={attempt:key(run),failures,at,nextAt:at+Math.ceil(base*(1+jitter*.2))};
      value.attempts[key(run)]=row;value.accounts[run.accountId]=row;
      if(quota)value.quotaUntil=Math.max(value.quotaUntil,row.nextAt);
      persist(bound(value,queue));
    },
    acknowledged(run,queue){
      const value=state();delete value.attempts[key(run)];
      if(value.accounts[run.accountId]?.attempt===key(run))delete value.accounts[run.accountId];
      persist(bound(value,queue));
    }
  };
}
const eventName=kind=>kind==='kodub'?'Kodub weekly':kind==='weekly'?'Weekly':kind==='daily'?'Daily':'Event';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const EVENT_RECORD_HASH=/^[a-f0-9]{64}$/,EVENT_RECORD_LIMIT=10000,EVENT_PENDING_LIMIT=512,EVENT_TIME_LIMIT=300000;
export function eventPendingRows(pending){
  if(!Array.isArray(pending)||pending.length>EVENT_PENDING_LIMIT)return [];
  const byAccount=new Map(),runIds=new Set();
  for(const row of pending){
    if(!EVENT_RECORD_HASH.test(row?.accountId||'')||!EVENT_RECORD_HASH.test(row.runId||'')||runIds.has(row.runId)||!Number.isSafeInteger(row.timeMs)||row.timeMs<=0||row.timeMs>EVENT_TIME_LIMIT||row.verificationStatus!=='waiting'||row.pending!==true||row.verified!==false||row.eventRpEligible!==false||row.source!=='pending-event-playback')continue;
    runIds.add(row.runId);
    const prior=byAccount.get(row.accountId);
    if(!prior||row.timeMs<prior.timeMs)byAccount.set(row.accountId,{...row,pending:true,rank:null,rp:0});
  }
  return [...byAccount.values()];
}
export function eventRowVerified(row){
  // Event proof may supersede only the legacy native UI flag, never a negative verdict.
  return !!row&&row.pending!==true&&!eventAwardRowRestricted(row)&&
    (row.verifiedState!==0||row.physicsVerified===true&&row.replayIntegrityVerified===true)&&
    !['verified','runVerified','physicsVerified','replayIntegrityVerified','integrityVerified','eventRpEligible'].some(field=>row[field]===false)&&
    !['status','verificationStatus','validationState'].some(field=>row[field]!==undefined&&row[field]!=='verified');
}
export function eventRpPresentation(row){
  if(!eventRowVerified(row))return null;
  const value=row.rp,group=row.groupRp!==undefined&&row.groupRp!==null;
  // Only normalize explicit integer scores. Missing, blank and invalid values are not zero.
  const score=typeof value==='number'?value:typeof value==='string'&&/^\d+$/.test(value)?Number(value):null;
  const available=Number.isSafeInteger(score)&&score>=0;
  const groupScore=typeof row.groupRp==='number'?row.groupRp:typeof row.groupRp==='string'&&/^\d+$/.test(row.groupRp)?Number(row.groupRp):null;
  const groupText=group?(Number.isSafeInteger(groupScore)&&groupScore>=0?groupScore+' Group ERP':'Group ERP unavailable'):null;
  return {available,score:available?score:null,groupText,text:(available?score+' ERP':'ERP unavailable')+(groupText?' · '+groupText:''),
    title:(available?'ERP: '+score.toLocaleString('en-US'):'ERP unavailable.')+(group?' Group ERP is separate.':'')};
}
export function eventVerifiedPendingMatch(board,candidate){
  const period=board?.period;
  if(!period?.id||!EVENT_RECORD_HASH.test(period.trackId||'')||!EVENT_RECORD_HASH.test(candidate?.accountId||'')||
    !EVENT_RECORD_HASH.test(candidate.replayHash||'')||!Number.isSafeInteger(candidate.timeMs)||
    candidate.periodId!==undefined&&candidate.periodId!==period.id||candidate.trackId!==undefined&&candidate.trackId!==period.trackId||
    ['needsReview','reviewHold','excluded','unscored'].some(key=>candidate[key]===true)||
    ['status','verificationStatus','reason'].some(key=>typeof candidate[key]==='string'&&/held|hold|review|rejected|mismatch|unavailable/.test(candidate[key])))return null;
  return (board.entries||[]).find(row=>row.accountId===candidate.accountId&&row.timeMs===candidate.timeMs&&
    row.replayHash===candidate.replayHash&&eventRowVerified(row)&&
    (row.physicsVerified===true&&row.replayIntegrityVerified===true||row.runVerified===true&&row.integrityVerified===true)&&
    (row.trackId===undefined||row.trackId===period.trackId)&&(row.periodId===undefined||row.periodId===period.id)&&
    (!candidate.runId||!row.runId||candidate.runId===row.runId))||null;
}
export async function eventLocalReplayBinding(local,period,accountId,retained){
  if(!local||!period?.id||!EVENT_RECORD_HASH.test(period.trackId||'')||!EVENT_RECORD_HASH.test(accountId||'')||
    !Array.isArray(retained)||retained.length>8)return null;
  const raw=retained.find(row=>row?.attemptId===local.attemptId&&row.timeMs===local.timeMs&&row.accountId===accountId&&
    row.periodId===period.id&&row.trackId===period.trackId);
  if(!raw||typeof local.attemptId!=='string'||!local.attemptId||raw.frames!==raw.timeMs||
    !Number.isSafeInteger(raw.timeMs)||raw.timeMs<1||raw.timeMs>EVENT_TIME_LIMIT||
    typeof raw.replay!=='string'||!raw.replay.length||raw.replay.length>65536||!/^[A-Za-z0-9_-]+$/.test(raw.replay)||
    !globalThis.crypto?.subtle)return null;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw.replay));
  return {accountId,periodId:period.id,trackId:period.trackId,timeMs:raw.timeMs,attemptId:raw.attemptId,
    replayHash:Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')};
}
export function eventPublishedPbCoversReceipt(receipt,local,period,published){
  const {board,accountId}=published||{};
  if(!EVENT_RECORD_HASH.test(accountId||'')||!period?.id||!period.trackId||!period.kind||
    board?.period?.id!==period.id||board.period.trackId!==period.trackId||board.period.kind!==period.kind||
    !Array.isArray(board.entries)||receipt&&!['waiting','expired','verified','no_improvement'].includes(receipt.status))return false;
  for(const candidate of [receipt,local])if(candidate){
    if(!Number.isSafeInteger(candidate.timeMs)||candidate.timeMs<=0||candidate.timeMs>EVENT_TIME_LIMIT||
      candidate.accountId!==undefined&&candidate.accountId!==accountId||
      candidate.periodId!==undefined&&candidate.periodId!==period.id||candidate.trackId!==undefined&&candidate.trackId!==period.trackId||
      candidate.needsReview===true||candidate.reviewHold===true||candidate.excluded===true||candidate.unscored===true||
      ['status','verificationStatus','reason','validationState'].some(field=>typeof candidate[field]==='string'&&
        /held|hold|review|rejected|mismatch|unavailable/.test(candidate[field])))return false;
  }
  const times=[local?.timeMs,receipt?.timeMs].filter(value=>Number.isSafeInteger(value)&&value>0&&value<=EVENT_TIME_LIMIT);
  if(!times.length)return false;
  const fastest=Math.min(...times);
  // This suppresses a stale PB note, not the verdict of any individual attempt.
  const exact=[local,receipt].find(candidate=>candidate?.timeMs===fastest);
  return board.entries.some(row=>row?.accountId===accountId&&eventRowVerified(row)&&
    (row.trackId===undefined||row.trackId===period.trackId)&&(row.periodId===undefined||row.periodId===period.id)&&
    Number.isSafeInteger(row.timeMs)&&row.timeMs>0&&(row.timeMs<fastest||row.timeMs===fastest&&
      eventVerifiedPendingMatch(board,{...exact,accountId})===row));
}
export function eventSnapshotRows(board,{onlyVerified=false,local=null,filterRows,context={}}={}){
  const byAccount=new Map();
  const add=(row,preferLocal=false)=>{
    if(!EVENT_RECORD_HASH.test(row?.accountId||'')||!Number.isSafeInteger(row.timeMs)||row.timeMs<=0||row.timeMs>EVENT_TIME_LIMIT||
      row.trackId!==undefined&&board?.period?.trackId!==row.trackId||row.periodId!==undefined&&board?.period?.id!==row.periodId||
      row.needsReview===true||row.reviewHold===true||
      ['status','verificationStatus'].some(field=>row[field]!==undefined&&!['verified','waiting','pending'].includes(row[field])))return;
    const pending=!eventRowVerified(row);
    if(onlyVerified&&pending)return;
    const prior=byAccount.get(row.accountId);
    if(!prior||row.timeMs<prior.timeMs||row.timeMs===prior.timeMs&&(prior.pending&&!pending||preferLocal&&
      EVENT_RECORD_HASH.test(prior.replayHash||'')&&EVENT_RECORD_HASH.test(row.replayHash||'')&&prior.replayHash!==row.replayHash))
      byAccount.set(row.accountId,{...row,pending,originalRank:Number.isSafeInteger(row.rank)&&row.rank>0?row.rank:null});
  };
  for(const row of Array.isArray(board?.entries)?board.entries:[])add(row);
  if(!onlyVerified)for(const row of eventPendingRows(board?.pendingPlaybacks))if(!eventVerifiedPendingMatch(board,row))add(row);
  if(local&&!onlyVerified&&!eventVerifiedPendingMatch(board,local)){
    // Equal times do not prove that a different local recording was verified.
    add(local,true);
  }
  const rankRows=values=>{
    const sorted=[...values].sort((a,b)=>a.timeMs-b.timeMs||a.accountId.localeCompare(b.accountId));
    let rank=0;
    return sorted.map((row,index)=>{if(!index||row.timeMs!==sorted[index-1].timeMs)rank=index+1;return {...row,rank,groupRank:rank};});
  };
  const sourceRows=rankRows(byAccount.values()).map(row=>({...row,globalRank:row.originalRank??row.rank}));
  const filtered=filterRows?.(sourceRows,context);
  const rows=rankRows(filtered?.rows||sourceRows);
  return {rows,sourceRows,filterResult:filtered?{...filtered,rows,filteredCount:rows.length}:null};
}
export function eventSnapshotFields(board,options={}){
  const all=eventSnapshotRows(board,{...options,onlyVerified:false});
  const verified=eventSnapshotRows(board,{...options,onlyVerified:true});
  const pending=all.rows.filter(row=>row.pending).length;
  return {all,verified,counts:{all:all.rows.length,verified:verified.rows.length,
    pending,verifiedInAll:all.rows.length-pending}};
}
export function eventPagination(rowCount,page=0){
  const size=Number.isSafeInteger(rowCount)&&rowCount>0?rowCount:0;
  const pageCount=Math.max(1,Math.ceil(size/20));
  const current=Math.max(0,Math.min(pageCount-1,Number.isSafeInteger(page)?page:0));
  const width=pageCount<1000?7:pageCount<100000?5:3;
  const start=Math.max(0,Math.min(current-Math.floor(width/2),pageCount-width));
  return {page:current,pageCount,offset:current*20,
    pages:Array.from({length:Math.min(width,pageCount)},(_,index)=>start+index)};
}
export function renderEventPagination(view,rowCount,render){
  const state=eventPagination(rowCount,view.page),pages=view.board.querySelector('.pages');
  view.page=state.page;view.pageCount=state.pageCount;
  view.changePage=page=>{
    const next=eventPagination(rowCount,page).page;
    if(next===view.page)return;
    view.page=next;view.signature='';render();
  };
  pages.replaceChildren();pages.setAttribute('aria-label','Event standings pages');
  const add=(page,text,label,numbered=false)=>{
    const button=pages.ownerDocument.createElement('button');
    button.type='button';button.className='button'+(numbered?' page':'')+(numbered&&page===view.page?' selected':'');
    button.textContent=text;button.setAttribute('aria-label',label);
    button.disabled=page<0||page>=state.pageCount||numbered&&page===view.page;
    if(numbered){button.dataset.eventPage=String(page+1);if(page===view.page)button.setAttribute('aria-current','page');}
    button.onclick=()=>view.changePage(page);pages.append(button);
  };
  add(state.page-1,'<','Previous event page');
  for(const page of state.pages)add(page,String(page+1),'Event page '+(page+1),true);
  add(state.page+1,'>','Next event page');
  return state;
}
export function eventFieldSummary(board,counts,onlyVerified=false){
  const loaded=board?.complete===false||board?.sourceComplete===false||board?.publicationPending===true||
    board?.pagination?.hasMore===true||Number.isSafeInteger(board?.totalEntries)&&board.totalEntries>(board.entries?.length||0);
  return (loaded?'Loaded: ':'')+(onlyVerified?counts.verified+' verified player'+(counts.verified===1?'':'s'):counts.all+' player'+(counts.all===1?'':'s')+' · '+counts.verifiedInAll+' verified');
}
export function retainEventSnapshotDates(board,prior,at=Date.now()){
  if(!prior||board?.period?.id!==prior.period?.id||board.period.trackId!==prior.period.trackId||board.period.kind!==prior.period.kind)return board;
  const previous=[...(prior.entries||[]),...eventPendingRows(prior.pendingPlaybacks)];
  const entries=(board.entries||[]).map(row=>{
    if(!row||typeof row!=='object')return row;
    const saved=previous.find(old=>old?.accountId===row.accountId&&old.timeMs===row.timeMs&&
      ((row.runId&&old.runId===row.runId)||(row.replayHash&&old.replayHash===row.replayHash))&&
      (!row.runId||!old.runId||row.runId===old.runId)&&(!row.replayHash||!old.replayHash||row.replayHash===old.replayHash));
    if(!saved)return row;
    const dates={};
    for(const field of ['runCreatedAt','pbAt','createdAt','runAt','submittedAt','receivedAt','verifiedAt'])
      if(!validEventTimestamp(row[field],at)&&validEventTimestamp(saved[field],at)&&
        (field!=='verifiedAt'||eventRowVerified(row)&&eventRowVerified(saved)))dates[field]=saved[field];
    if(!row.uploadId&&eventExactRunAt({uploadId:saved.uploadId},at))dates.uploadId=saved.uploadId;
    return {...row,...dates};
  });
  return {...board,entries};
}
export function readEventPlacementSettings(storage=globalThis.localStorage){
  try{return {enabled:storage?.getItem('polytrack-0.6.2-pb-podiums')!=='0',policy:storage?.getItem('polytrack-0.6.2-pb-podiums-verified-only')==='1'?'verified':'all'};}
  catch{return {enabled:true,policy:'all'};}
}
export function eventCompleteFieldSize(board,rows){
  if(board?.complete!==true||board.sourceComplete===false||board.publicationPending===true||
    board.pagination?.hasMore===true||!Array.isArray(board.entries)||
    board.totalEntries!==undefined&&board.totalEntries!==board.entries.length)return null;
  return rows.length;
}
export function eventRecordPlacement({board,period,accountId,timeMs,policy='all'}={}){
  if(!EVENT_RECORD_HASH.test(accountId||'')||!Number.isSafeInteger(timeMs)||timeMs<=0||!board||board.period?.id!==period?.id||board.period?.trackId!==period?.trackId||!Number.isSafeInteger(board.updatedAt)||board.updatedAt<0||!Array.isArray(board.entries))return null;
  const declared=Number(period?.entrantLimit),limit=Number.isSafeInteger(declared)&&declared>0&&declared<=EVENT_RECORD_LIMIT?declared:EVENT_RECORD_LIMIT;
  if(board.entries.length>limit)return null;
  const published=[],accounts=new Set();
  for(const row of board.entries){
    if(!EVENT_RECORD_HASH.test(row?.accountId||'')||accounts.has(row.accountId)||!Number.isSafeInteger(row.timeMs)||row.timeMs<=0||!Number.isSafeInteger(row.rank)||row.rank<=0)return null;
    accounts.add(row.accountId);published.push({...row});
  }
  published.sort((a,b)=>a.timeMs-b.timeMs||a.accountId.localeCompare(b.accountId));
  let expectedRank=0;
  for(let index=0;index<published.length;index++){if(!index||published[index].timeMs!==published[index-1].timeMs)expectedRank=index+1;if(published[index].rank!==expectedRank)return null;}
  const byAccount=new Map(published.filter(row=>eventRowVerified(row)||policy!=='verified'&&row.needsReview!==true&&row.reviewHold!==true&&
    !['status','verificationStatus'].some(field=>row[field]!==undefined&&!['verified','waiting','pending'].includes(row[field])))
    .map(row=>[row.accountId,{...row,pending:!eventRowVerified(row)}]));
  if(policy!=='verified'){
    const pending=board.pendingPlaybacks??[];
    if(!Array.isArray(pending)||pending.length>EVENT_PENDING_LIMIT)return null;
    const runIds=new Set();
    for(const row of pending){
      if(!EVENT_RECORD_HASH.test(row?.accountId||'')||!EVENT_RECORD_HASH.test(row.runId||'')||runIds.has(row.runId)||!Number.isSafeInteger(row.timeMs)||row.timeMs<=0||row.timeMs>EVENT_TIME_LIMIT||row.verificationStatus!=='waiting'||row.pending!==true||row.verified!==false||row.eventRpEligible!==false||row.source!=='pending-event-playback')return null;
      runIds.add(row.runId);const prior=byAccount.get(row.accountId);
      if(!prior||row.timeMs<prior.timeMs)byAccount.set(row.accountId,{accountId:row.accountId,timeMs:row.timeMs,pending:true});
    }
  }
  if(byAccount.size>limit)return null;
  const rows=[...byAccount.values()].sort((a,b)=>a.timeMs-b.timeMs||a.accountId.localeCompare(b.accountId));
  const own=rows.find(row=>row.accountId===accountId&&row.timeMs===timeMs);
  if(!own||policy==='verified'&&own.pending)return null;
  const rank=1+rows.filter(row=>row.timeMs<timeMs).length;
  return Object.freeze({rank,fieldSize:eventCompleteFieldSize(board,rows),knownFieldSize:rows.length,provisional:rows.some(row=>row.pending),policy:policy==='verified'?'verified':'all'});
}
export function eventPlacementPresentation(place){
  if(!place||!Number.isSafeInteger(place.rank)||place.rank<=0)return null;
  const podium=['','gold','silver','bronze'][place.rank]||'';
  const title=place.visibleField?`Visible event place #${place.rank} of ${place.knownFieldSize} loaded racers${place.provisional?' (provisional)':''}. `+
    (Number.isSafeInteger(place.originalRank)?`Saved snapshot place #${place.originalRank}. `:'')+'This is the filtered loaded field, not the complete event field.':
    (place.provisional?`Provisional event place #${place.rank} from verified and waiting snapshot records. `:`Verified event place #${place.rank}. `)+'Complete field size is unavailable.';
  return Object.freeze({text:`#${place.rank}${place.provisional?'*':''}`,className:'sq-event-place'+(podium?' '+podium:''),title,ariaLabel:title});
}
export function eventOrdinal(rank){
  const ordinal=finishOrdinal(rank);
  return ordinal?ordinal.number+ordinal.suffix:'';
}
export function eventOwnPlacementPresentation(place){
  const presentation=eventPlacementPresentation(place);
  if(!presentation)return null;
  const size=place.fieldSize,known=Number.isSafeInteger(size)&&size>=place.rank;
  const title=(known?`Event place #${place.rank} of ${size} racers.`:presentation.title)+(place.provisional?' Provisional placement.':'');
  return {...presentation,text:place.rank+'/'+(known?size:'?'),
    className:presentation.className+' sq-record-placement'+(place.provisional?' estimated':''),title,ariaLabel:title};
}
export function eventSidebarPlacementPresentation(place){
  const presentation=eventOwnPlacementPresentation(place);
  if(!presentation)return null;
  const size=place.knownFieldSize,known=Number.isSafeInteger(size)&&size>=place.rank;
  const value=known?Math.max(.0001,place.rank/size*100):null;
  const percentile=value===null?null:String(Number(value.toFixed(value<10?4:value<100?3:2)));
  const ordinal=eventOrdinal(place.rank);
  const title=known?`${eventOrdinal(place.rank)} of ${size} loaded racers${place.provisional?' (provisional)':''}.`:eventPlacementPresentation(place).title;
  return {...presentation,title,ariaLabel:title,ordinal,percentile,text:ordinal+(percentile===null?'':' ('+percentile+'%)')};
}
export function renderEventPersonalBest(host,{timeText,placement,pending=false,local=false,unscored=false,hasRecord=true,preview=false,timeOnly=false}){
  const doc=host.ownerDocument;
  host.replaceChildren();
  const timer=doc.createElement('div'),clock=doc.createElement('img'),time=doc.createElement('span');
  clock.src='images/timer.svg';time.textContent=timeText;if(!hasRecord)time.className='faded';timer.append(clock,time);
  if(timeOnly){host.append(timer);return;}
  const result=doc.createElement('div'),trophy=doc.createElement('img');trophy.src='images/trophy.svg';result.append(trophy);
  if(placement){
    if(placement.className?.split(' ').includes('estimated'))result.classList.add('sq-event-placement-estimate');
    result.title=placement.title+(local?' Saved on this device; not submitted or verified.':'');result.setAttribute('aria-label',placement.text+'. '+result.title);
    result.append(doc.createTextNode(placement.ordinal));
    if(placement.percentile!==null){const percent=doc.createElement('span');percent.className='faded';percent.textContent=' ('+placement.percentile+'%)';result.append(percent);}
  }else{
    const unknown=doc.createElement('span');unknown.className='faded';if(preview){unknown.title='Saved event PB. No matching published placement is available.';}unknown.textContent=pending?(unscored?'Not scored':preview?'---':local?'Local PB':'Waiting'):'---';result.append(unknown);
  }
  host.append(timer,result);
}
export function eventPreviewPlacementPresentation(preview){
  const placement=preview?.previewOnly?preview.cachedPlacement:null;
  if(!placement||!Number.isSafeInteger(placement.rank)||placement.rank<1||!Number.isSafeInteger(placement.fieldSize)||placement.fieldSize<placement.rank)return null;
  const text=placement.rank+'/'+placement.fieldSize;
  return {text,ordinal:text,percentile:null,className:'sq-record-placement is-cached',ariaLabel:'Cached event placement '+text,
    title:'Cached event placement '+text+' from the saved complete standings. No new placement or verification is inferred.'};
}
// Display-only rows: never feed these into replay, verification, or ERP decisions.
export function createStaticStandingsPreview({fetcher=fetch,directory,onChange=()=>{}}){
  let state=null,pending=null,key='';const validated=new WeakMap();
  return {load(){
    const current=directory();
    if(!/^public-snapshots[1-9][0-9]*$/.test(current||''))return Promise.resolve();
    if(key===current&&pending)return pending;
    key=current;state=null;
    const url=new URL('./standings-preview.json',import.meta.url);url.search=new URL(import.meta.url).search;url.searchParams.set('snapshot',current);
    pending=Promise.resolve().then(()=>fetcher(url.href,{cache:'force-cache',credentials:'same-origin'})).then(async response=>{
      if(!response.ok)throw Error('Preview unavailable');
      const text=await response.text();if(text.length>1048576)throw Error('Preview oversized');
      const value=JSON.parse(text);
      if(value?.schemaVersion!==1||value.directory!==current||!Array.isArray(value.boards)||value.boards.length>256)throw Error('Preview mismatch');
      if(directory()===current)state=value;
    }).catch(()=>{}).finally(()=>{if(directory()===current)onChange();});
    return pending;
  },get(period,accountId,timeMs){
    if(state?.directory!==directory()||!EVENT_RECORD_HASH.test(accountId||''))return null;
    const board=state.boards.find(board=>['id','kind','trackId','startsAt','endsAt'].every(key=>board?.period?.[key]===period?.[key]));
    if(!board||!Array.isArray(board.rows)||board.rows.length>EVENT_RECORD_LIMIT||board.fieldSize!==board.rows.length||!Number.isSafeInteger(board.updatedAt)||board.updatedAt<0)return null;
    if(!validated.has(board)){
      const ids=new Set();
      const invalid=board.rows.some(row=>{
        if(!Array.isArray(row)||!EVENT_RECORD_HASH.test(row[0]||'')||ids.has(row[0])||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>EVENT_TIME_LIMIT||!Number.isSafeInteger(row[2])||row[2]<1||row[2]>board.fieldSize)return true;
        ids.add(row[0]);return false;
      });
      const sorted=invalid?[]:[...board.rows].sort((a,b)=>a[1]-b[1]);let rank=0;
      const badRanks=sorted.some((row,index)=>{if(!index||row[1]!==sorted[index-1][1])rank=index+1;return row[2]!==rank;});
      validated.set(board,invalid||badRanks?null:new Map(board.rows.map(row=>[row[0],row])));
    }
    const found=validated.get(board)?.get(accountId),row=found&&(timeMs===undefined||found[1]===timeMs)?found:null;
    return row?{accountId,periodId:period.id,trackId:period.trackId,timeMs:row[1],rank:null,previewOnly:true,pending:true,verified:false,eventRpEligible:false,
      source:'static-event-preview',cachedPlacement:{rank:row[2],fieldSize:board.fieldSize,updatedAt:board.updatedAt}}:null;
  }};
}
export function createEventPbPreviews(){
  const saved=new Map();
  return {isBlocked:row=>eventAwardRowRestricted(row),get({period,accountId,epoch=0,board,local,blocked=false,receipt}={}){
    if(!EVENT_RECORD_HASH.test(accountId||'')||!period?.id||!EVENT_RECORD_HASH.test(period.trackId||''))return null;
    const key=JSON.stringify([epoch,accountId,period.id,period.trackId,period.kind,period.startsAt,period.endsAt]);
    const bound=row=>row&&Number.isSafeInteger(row.timeMs)&&row.timeMs>0&&row.timeMs<=EVENT_TIME_LIMIT&&
      row.accountId===accountId&&(row.periodId===undefined||row.periodId===period.id)&&
      (row.trackId===undefined||row.trackId===period.trackId)&&!eventAwardRowRestricted(row);
    const matching=board?.period?.id===period.id&&board.period.trackId===period.trackId&&board.period.kind===period.kind&&
      ['startsAt','endsAt'].every(field=>period[field]===undefined||board.period[field]===period[field])&&
      (board._eventSnapshotEpoch===undefined||board._eventSnapshotEpoch===epoch)&&Array.isArray(board.entries)&&
      board.entries.length<=EVENT_RECORD_LIMIT&&Number.isSafeInteger(board.updatedAt)&&board.updatedAt>=0;
    if(blocked||eventAwardRowRestricted(receipt)||matching&&board.entries.some(row=>row?.accountId===accountId&&eventAwardRowRestricted(row))){saved.delete(key);return null;}
    const complete=matching&&board.entries.every(row=>EVENT_RECORD_HASH.test(row?.accountId||'')&&Number.isSafeInteger(row.timeMs)&&row.timeMs>0&&row.timeMs<=EVENT_TIME_LIMIT)&&new Set(board.entries.map(row=>row.accountId)).size===board.entries.length&&board.complete===true&&board.sourceComplete!==false&&board.publicationPending!==true&&
      board.totalEntriesExact!==false&&(board.totalEntries===undefined||board.totalEntries===board.entries.length)&&board.pagination?.hasMore!==true;
    const candidates=[local,...(matching?board.entries:[]),...(matching?eventPendingRows(board.pendingPlaybacks):[])].filter(bound);
    let row=candidates.sort((a,b)=>a.timeMs-b.timeMs)[0];
    if(!complete&&saved.has(key)&&(!row||saved.get(key).timeMs<row.timeMs))return saved.get(key);
    if(!row&&!complete)return saved.get(key)||null;
    if(!row){saved.delete(key);return null;}
    // A preview has time provenance, never placement, replay or award authority.
    const source=matching?sourceBoundEventPlacement(board,period,accountId,row.timeMs,epoch):null;
    const cachedPlacement=source?Object.freeze({rank:source.rank,fieldSize:board.entries.length,updatedAt:source.updatedAt}):null;
    row=Object.freeze({accountId,periodId:period.id,trackId:period.trackId,timeMs:row.timeMs,cachedPlacement,
      source:'saved-event-preview',previewOnly:true,pending:true,verified:false,eventRpEligible:false,rank:null});
    saved.delete(key);saved.set(key,row);if(saved.size>128)saved.delete(saved.keys().next().value);
    return row;
  }};
}
export function eventRunErpPresentation(row,board,period=board?.period,at=Date.now()){
  const award=publishedEventAwardPresentation(row),actual=eventRpPresentation(row);
  if(row?.unscored)return {status:'unscored',text:'Unscored',title:'This run is unscored. It has no awarded ERP or confirmed eligibility.',estimated:false};
  if(award.status==='held')return {status:'held',text:'ERP held',title:award.title,estimated:false};
  const sourcePeriod=board?.period||board;
  const sourceBound=board&&period&&EVENT_RECORD_HASH.test(row?.accountId||'')&&['id','kind','trackId','startsAt','endsAt'].every(key=>sourcePeriod?.[key]===period[key])&&
    Array.isArray(board.entries)&&board.entries.length<=10000&&board.entries.some(entry=>
      entry.accountId===row?.accountId&&entry.timeMs===row?.timeMs&&entry.rp===row?.rp&&eventRowVerified(entry)&&
      (entry.replayHash===undefined&&row.replayHash===undefined||entry.replayHash===row.replayHash));
  if(!row?.pending&&actual?.available&&sourceBound)return {status:'awarded',text:actual.score.toLocaleString('en-US')+' ERP'+(actual.groupText?' · '+actual.groupText:''),title:actual.title,estimated:false};
  if(!row?.pending)return {status:'unavailable',text:'ERP unavailable',title:actual?.title||award.title,estimated:false};
  const pending={status:'pending',text:row?.unscored?'Unscored':'ERP pending',title:'No ERP has been awarded for this unverified run.',estimated:false};
  const bound=period&&board?.period&&['id','kind','trackId','startsAt','endsAt'].every(key=>board.period[key]===period[key])&&
    (row?.periodId===undefined||row.periodId===period.id)&&(row?.trackId===undefined||row.trackId===period.trackId);
  if(!row?.pending||!bound||period.scheduleOnly||!['daily','weekly','kodub'].includes(period.kind)||
    !Number.isSafeInteger(period.startsAt)||!Number.isSafeInteger(period.endsAt)||at<period.startsAt||at>=period.endsAt||
    !Number.isSafeInteger(period.targetMs)||period.targetMs<1||period.targetMs>300000||
    !Number.isSafeInteger(period.maxRp)||period.maxRp<1||period.maxRp>10000||
    !Number.isSafeInteger(row.timeMs)||row.timeMs<1||row.timeMs>300000||
    !['time-ratio-v1','time-gap-v2'].includes(period.scoringVersion)||
    !['local-event-recording','submitted-event-recording','pending-event-playback'].includes(row.source))return pending;
  const rp=period.scoringVersion==='time-ratio-v1'?Math.min(period.maxRp,Number(BigInt(period.maxRp)*BigInt(period.targetMs)/BigInt(row.timeMs))):
    Math.max(1,Math.min(period.maxRp,Math.round(period.maxRp/(1+Math.exp(8*(row.timeMs/period.targetMs-1)-Math.log(4))))));
  return {status:'estimated',text:'~'+rp.toLocaleString('en-US')+' ERP',estimated:true,
    title:'Would earn approximately '+rp.toLocaleString('en-US')+' ERP under the saved '+period.scoringVersion+' time curve if admitted and verified in this exact period. No ERP is awarded yet; this is not a placement-based award.'};
}
export function decorateEventErpBadge(button,row,board,period,at=Date.now()){
  const state=button?.querySelector('.verified-state');if(!state)return;
  const presentation=eventRunErpPresentation(row,board,period,at);
  state.dataset.sqEventErpStatus=presentation.status;
  const title=eventVerificationLabel(row,!eventRowVerified(row))+'. '+presentation.title;
  const statusLabel=state.querySelector('.sq-event-status-label');if(statusLabel)statusLabel.hidden=true;
  state.title=title;state.setAttribute('aria-label',title);
  const icon=state.querySelector('img');if(icon)icon.title=title;
  {
    const doc=button.ownerDocument||state.ownerDocument;if(!doc)return presentation;
    const points=doc.createElement('span');points.className=presentation.estimated?'sq-event-estimated-rp':'sq-event-earned-rp';
    points.textContent=presentation.text;points.title=presentation.title;state.querySelector('.sq-event-earned-rp,.sq-event-estimated-rp,.sq-event-erp-caption')?.remove?.();if(presentation.status!=='awarded'&&!presentation.estimated)points.className='sq-event-erp-caption';state.prepend(points);
  }
  return presentation;
}
export function sourceBoundEventPlacement(board,period,accountId,timeMs,epoch=0){
  if(!period?.id||!EVENT_RECORD_HASH.test(period.trackId||'')||!['daily','weekly','kodub'].includes(period.kind)||
    !Number.isSafeInteger(period.startsAt)||!Number.isSafeInteger(period.endsAt)||period.endsAt<=period.startsAt||
    !EVENT_RECORD_HASH.test(accountId||'')||!Number.isSafeInteger(timeMs)||!board||
    !board.period||!['id','kind','trackId','startsAt','endsAt'].every(key=>board.period[key]===period[key])||
    board.complete!==true||board.sourceComplete===false||board.ranksExact===false||board.totalEntriesExact===false||
    board.publicationPending===true||board.pagination?.hasMore===true||!Array.isArray(board.entries)||board.entries.length>10000||
    board.totalEntries!==board.entries.length||!Number.isSafeInteger(board.updatedAt)||board.updatedAt<0||
    board._eventSnapshotEpoch!==undefined&&board._eventSnapshotEpoch!==epoch)return null;
  const ids=new Set();
  for(const row of board.entries){
    if(!EVENT_RECORD_HASH.test(row?.accountId||'')||ids.has(row.accountId)||!eventRowVerified(row)||
      !Number.isSafeInteger(row.timeMs)||row.timeMs<1||!Number.isSafeInteger(row.rank)||row.rank<1||
      row.periodId!==undefined&&row.periodId!==period.id||row.trackId!==undefined&&row.trackId!==period.trackId)return null;
    ids.add(row.accountId);
  }
  const ordered=[...board.entries].sort((a,b)=>a.timeMs-b.timeMs);let competitionRank=0;
  if(ordered.some((row,index)=>{if(!index||row.timeMs!==ordered[index-1].timeMs)competitionRank=index+1;return row.rank!==competitionRank;}))return null;
  const own=board.entries.find(row=>row.accountId===accountId&&row.timeMs===timeMs);
  if(!own||own.rank!==1+board.entries.filter(row=>row.timeMs<timeMs).length)return null;
  return Object.freeze({rank:own.rank,timeMs,accountId,epoch,periodKey:JSON.stringify([period.id,period.kind,period.trackId,period.startsAt,period.endsAt]),
    sourceRevision:board.sourceRevision??null,updatedAt:board.updatedAt});
}
export function eventRpFilterRows(data,filter='all',boards=[]){
  if(!['all','seasonal','daily','weekly','kodub','rolling'].includes(filter)||!Array.isArray(data?.entries)||data.entries.length>10000)throw Error('Invalid ERP filter source');
  const integer=n=>Number.isSafeInteger(n)&&n>=0,finiteKinds=['daily','weekly','kodub'],kindView=finiteKinds.includes(filter);
  const awards=new Map(),seenPeriods=new Set();let boardCount=0;
  for(const board of kindView?boards:[]){
    const p=board?.period;if(p?.kind!==filter||!p.id||seenPeriods.has(p.id)||!Array.isArray(board.entries)||board.entries.length>10000)continue;
    seenPeriods.add(p.id);
    const seen=new Set();
    if(board.entries.some(row=>!EVENT_RECORD_HASH.test(row?.accountId||'')||seen.has(row.accountId)||!seen.add(row.accountId)||!integer(row.rp)||!eventRowVerified(row)))continue;
    boardCount++;
    for(const row of board.entries){const prior=awards.get(row.accountId)||{rp:0,events:0};awards.set(row.accountId,{rp:prior.rp+row.rp,events:prior.events+1});}
  }
  const entries=[];let unavailable=0;
  for(const row of data.entries){
    if(!EVENT_RECORD_HASH.test(row?.accountId||'')||!integer(row.rp)||eventAwardRowRestricted(row)){unavailable++;continue;}
    const aliases=[row.permanentRollingHillsRp,row.rollingHillsEventRpContribution].filter(value=>value!==undefined);
    const rolling=aliases.length&&aliases.every(value=>integer(value)&&value===aliases[0])?aliases[0]:null;
    const split=integer(row.finiteEventRp)&&rolling!==null&&row.finiteEventRp+rolling===row.rp;
    const hasRolling=split&&(rolling>0||Number.isSafeInteger(row.rollingHillsTimeMs)&&row.rollingHillsTimeMs>0);
    const counted=data.eventCountVersion===2||row.finiteEvents!==undefined||row.permanentEvents!==undefined;
    const countValid=counted&&integer(row.finiteEvents)&&integer(row.permanentEvents)&&row.permanentEvents<=1&&
      row.events===row.finiteEvents+row.permanentEvents&&split&&row.permanentEvents===(hasRolling?1:0);
    let score=row.rp,events=counted?(countValid?row.events:null):integer(row.events)?row.events:null;
    if(aliases.length&&!split)events=null;
    if(filter==='seasonal'){if(!split){unavailable++;continue;}score=row.finiteEventRp;if(counted)events=countValid?row.finiteEvents:null;}
    else if(filter==='rolling'){if(!split){unavailable++;continue;}if(!hasRolling)continue;score=rolling;events=counted&&!countValid?null:1;}
    else if(kindView){const own=awards.get(row.accountId);if(!own)continue;if(own.rp>(split?row.finiteEventRp:row.rp)){unavailable++;continue;}score=own.rp;events=own.events;}
    else if(!counted&&hasRolling&&events!==null)events++;
    if(!integer(score)||events!==null&&!integer(events)){unavailable++;continue;}
    entries.push({...row,rp:score,events,publishedTotalRp:row.rp,rollingEventCount:hasRolling?1:0});
  }
  if(filter!=='all'){
    entries.sort((a,b)=>b.rp-a.rp||a.accountId.localeCompare(b.accountId));let rank=0;
    entries.forEach((row,index)=>{if(!index||row.rp!==entries[index-1].rp)rank=index+1;row.rank=rank;});
  }
  return {entries,unavailable,boardCount,scope:kindView?'saved-event-boards':'published-components',
    title:kindView?'Saved '+({daily:'Daily',weekly:'Weekly',kodub:'Kodub'}[filter])+' ERP (not lifetime totals)':filter==='seasonal'?'Seasonal ERP (excludes Rolling Hills)':filter==='rolling'?'Rolling Hills ERP':'Lifetime Event RP'};
}
export function eventPeriodDisplayName(period,lookup,context='ranking'){
  const prefix={daily:'Daily',weekly:'Weekly',kodub:'Kodub'}[period?.kind];
  const track=eventTrackName({...period,label:undefined},lookup);
  return prefix&&context==='ranking'?prefix+' '+track:track;
}
export function eventTrackName(period,lookup){
  const publicName=typeof period?.trackName==='string'?period.trackName.trim():'';
  let catalogName='';try{catalogName=String(lookup?.(period?.trackId)?.name||'').trim();}catch{}
  const label=typeof period?.label==='string'?period.label.trim():'';
  return publicName||catalogName||label||'Event track';
}
export function ensureFeaturedSection(document,selection=null){
  selection=selection||document.querySelector('.track-selection-ui');
  const nav=selection?.querySelector('.community-track-versions');
  if(!nav)return null;
  let section=nav.parentElement.querySelector(':scope > .sq-featured-events');
  if(!section){
    const wrapper=nav.parentElement;wrapper.classList.add('sq-events-layout-pending');
    section=document.createElement('section');section.className='sq-featured-events sq-event-track-group';
    section.setAttribute('aria-label','Events');
    const heading=document.createElement('h2');heading.className='sq-featured-heading';heading.textContent='Events';section.append(heading);
    const unavailable=document.createElement('div');unavailable.className='sq-kodub-unavailable';unavailable.textContent="Kodub's Track of the Week";
    const note=document.createElement('small');note.textContent='Loading weekly selection...';unavailable.append(note);section.append(unavailable);
    nav.before(section);
    requestAnimationFrame(()=>wrapper.classList.remove('sq-events-layout-pending'));
  }
  const rolling=[...selection.querySelectorAll('img[src*="rolling_hills_racer"]')]
    .map(image=>image.closest('.track')).find(track=>track&&!track.closest('.sq-featured-events'));
  let featured=section.querySelector(':scope > .sq-permanent-track');
  if(!featured&&rolling){
    featured=rolling;
    featured.classList.add('sq-permanent-track');featured.dataset.sqPermanentFeatured='true';
    const featuredButton=featured.querySelector(':scope > button');
    section.__sqPermanentSourceGroup=featured.parentElement;
    section.append(featured);
    const note=document.createElement('small');note.className='sq-permanent-note';
    note.textContent='Normal RP + up to 1,001 Event RP\nPermanent event · no reset';featuredButton?.append(note);
  }
  const source=section.__sqPermanentSourceGroup;
  if(source?.parentElement===nav.parentElement&&source.matches('.community-track-group')){
    const groups=[...nav.parentElement.children].filter(node=>node.matches('.community-track-group'));
    const tabs=[...nav.querySelectorAll(':scope > button')],tab=tabs[groups.indexOf(source)];
    // Hide only the author group emptied by our promotion, never an unrelated tab.
    if(tab?.textContent.trim()==='StaticQuasar931'&&!source.querySelector('.track')){
      source.hidden=true;tab.dataset.sqFeaturedEmpty='true';tab.hidden=true;
      tab.style.setProperty('display','none','important');tab.setAttribute('aria-hidden','true');tab.tabIndex=-1;
      if(tab.classList.contains('selected')){
        const next=tabs.find(node=>node!==tab&&!node.hidden&&node.textContent.trim()==='0.6.3')||tabs.find(node=>node!==tab&&!node.hidden);
        next?.click();
      }
    }else if(tab?.dataset.sqFeaturedEmpty==='true'){
      source.hidden=false;tab.hidden=false;delete tab.dataset.sqFeaturedEmpty;
      tab.style.removeProperty('display');tab.removeAttribute('aria-hidden');tab.removeAttribute('tabindex');
    }
  }
  return section;
}
// The native formatter consumes Time.numberOfFrames, not a millisecond scalar.
function nativeEventRow(row,accountId,runAt){
  const verified=eventRowVerified(row);
  // These are native UI aliases only, not changes to snapshot proof or RP authority.
  return {...row,pending:!verified,runVerified:verified,verifiedState:verified?1:0,
    timeMs:{numberOfFrames:row.timeMs},isSelf:row.accountId===accountId,runAt};
}
// Queue visible cars first. A full render queue is not a successful load.
function observeEventCar(view,button,style,renderCachedCar){
  if(!style){renderCachedCar(button,style);return;}
  view.carStyles.set(button,style);
  if(view.carObserver)view.carObserver.observe(button);
  else if(!renderCachedCar(button,style))view.deferredCarRows.add(button);
}
export function handleEventCarIntersections(view,entries,renderCachedCar){
  for(const entry of entries){
    const button=entry.target;
    if(!entry.isIntersecting)continue;
    view.hiddenCarRowsReobserved?.delete(button);
    const style=view.carStyles.get(button);
    if(!style){view.carObserver?.unobserve(button);continue;}
    if(renderCachedCar(button,style))view.deferredCarRows.delete(button);
    else view.deferredCarRows.add(button);
  }
}
export function retryDeferredEventCarRenders(view,renderCachedCar){
  for(const button of view.deferredCarRows){
    if(!button.isConnected||!view.board.contains(button)){view.carObserver?.unobserve(button);view.deferredCarRows.delete(button);continue;}
    if(typeof button.getClientRects==='function'&&!button.getClientRects().length){
      view.hiddenCarRowsReobserved||=new WeakSet();
      if(!view.hiddenCarRowsReobserved.has(button)){view.hiddenCarRowsReobserved.add(button);view.carObserver?.unobserve?.(button);view.carObserver?.observe?.(button);}
      continue;
    }
    view.hiddenCarRowsReobserved?.delete(button);
    const style=view.carStyles.get(button);
    if(style&&renderCachedCar(button,style))view.deferredCarRows.delete(button);
  }
}
export function createNormalKodubErpDecorator(bridge){
  const boards=new Map(),bindings=new WeakMap(),labels=new Set();let epoch;
  const getEpoch=()=>bridge.normalEventSnapshotEpoch?.()??0;
  const identity=period=>JSON.stringify([period?.id,period?.trackId,period?.startsAt,period?.endsAt]);
  const runTime=row=>row?.timeMs??row?.frames??row?.raceTimeFrames;
  function invalidate(){
    boards.clear();epoch=getEpoch();
    for(const label of labels)label.remove();labels.clear();
  }
  function decorate(button,row,trackId){
    if(epoch!==getEpoch())invalidate();
    const period=bridge.normalKodubPeriod?.(),host=button.closest('.leaderboard-ui');
    const accountId=row?.accountId||row?.userId,timeMs=runTime(row),replayHash=row?.replayHash||'';
    const old=bindings.get(button),remove=()=>{
      old?.label?.remove();if(old?.label)labels.delete(old.label);bindings.delete(button);
    };
    if(!host||host.classList.contains('sq-event-board')||!period?.id||period.kind!=='kodub'||period.trackId!==trackId||
      period.startsAt>Date.now()||period.endsAt<=Date.now()||bridge.currentTrackId?.()!==trackId||
      !EVENT_RECORD_HASH.test(accountId||'')||!Number.isSafeInteger(timeMs)||timeMs<=0||
      row.trackId!==undefined&&row.trackId!==trackId){remove();return;}
    const key=identity(period),viewer=bridge.accountId(),atEpoch=epoch;
    const previous=boards.get(key);
    const retry=previous?.failed&&previous.attempts<3&&Date.now()>=previous.retryAt;
    const attempt=retry?previous.attempts+1:previous?.attempts||1;
    const signature=JSON.stringify([key,atEpoch,viewer,accountId,timeMs,replayHash,eventRowVerified(row),attempt]);
    if(old?.signature===signature&&old.label?.isConnected)return;
    remove();
    const state=button.querySelector('.verified-state');if(!state)return;
    const label=button.ownerDocument.createElement('span');label.className='sq-normal-kodub-erp';
    label.textContent='';label.hidden=true;state.prepend(label);labels.add(label);
    for(const stale of labels)if(!stale.isConnected)labels.delete(stale);
    const visibleName=button.querySelector('.name')?.textContent?.trim();
    const binding={signature,label,row:{...row,timeMs}};bindings.set(button,binding);
    const current=()=>bindings.get(button)===binding&&button.isConnected&&label.isConnected&&
      button.closest('.leaderboard-ui')===host&&!host.classList.contains('sq-event-board')&&
      getEpoch()===atEpoch&&bridge.accountId()===viewer&&bridge.currentTrackId?.()===trackId&&
      identity(bridge.normalKodubPeriod?.())===key&&period.startsAt<=Date.now()&&period.endsAt>Date.now()&&
      button.dataset.sqRacerAccountId===accountId&&button.dataset.sqRacerReplayHash===replayHash&&
      button.querySelector('.name')?.textContent?.trim()===visibleName&&button.querySelector('.verified-state')===state&&
      button.querySelector('.left p:not(.position)')?.textContent?.trim()===bridge.formatTime(timeMs);
    let request=previous?.promise;
    if(!request||retry){
      const state={attempts:attempt,failed:false,retryAt:0,promise:null};
      // This bridge is static-only: never use the live event snapshot/cache fallback.
      request=Promise.resolve().then(()=>bridge.readStaticEventSnapshot?.(period.id)).then(board=>{
        if(board?.period?.id!==period.id||board.period.kind!=='kodub'||board.period.trackId!==trackId||
          board.period.startsAt!==period.startsAt||board.period.endsAt!==period.endsAt||
          !Array.isArray(board.entries)||board.entries.length>EVENT_RECORD_LIMIT)return null;
        return board;
      }).catch(()=>null);
      state.promise=request.then(board=>{
        state.failed=!board;state.retryAt=Date.now()+(attempt===1?30000:120000);return board;
      });
      request=state.promise;boards.set(key,state);if(boards.size>4)boards.delete(boards.keys().next().value);
    }
    void request.then(board=>{
      if(!current()){
        if(bindings.get(button)===binding){label.remove();labels.delete(label);bindings.delete(button);}
        return;
      }
      const presentation=eventAwardPresentation({board,period,normalRow:binding.row,trackId,formatTime:bridge.formatTime});
      label.dataset.status=presentation.status;label.dataset.separate=String(presentation.separate);
      const matchingAward=presentation.verified&&presentation.relation==='exact';
      label.dataset.verified=String(matchingAward);label.title=presentation.title;
      if(presentation.status==='unavailable'||presentation.status==='none'){label.textContent='';label.hidden=true;return;}
      // A separate Event PB must not attribute its award to this normal PB badge.
      label.textContent=matchingAward?presentation.text:presentation.status==='pending'?'Event PB pending':presentation.separate?presentation.eventPbText:presentation.status==='held'?'Event result held':presentation.text;
      label.style.color=matchingAward?'':'inherit';label.style.opacity=matchingAward?'1':'.7';
      label.setAttribute('aria-label',(matchingAward?'Verified published event award: ':'')+label.textContent);
      label.hidden=false;
    });
  }
  return {decorate,invalidate};
}
function renderEventDeviceRow(view,bridge,container,capture){
  const {board,personal,practice,publishedSelf:published}=view;
  const row=personal?.row;
  // Only a playable recording may enter selection. Its PB can outlive the replay cache.
  const device=row||view.deviceBest;
  const exact=published&&published===row;
  const usePublic=published&&(!device||published.timeMs<device.timeMs||exact);
  const mine=usePublic?published:device;
  const rank=usePublic&&Number.isSafeInteger(published.rank)&&published.rank>0?published.rank:null;
  if(view.pb)renderEventPersonalBest(view.pb,{
    timeText:mine?bridge.formatTime(mine.timeMs):'---',hasRecord:!!mine,timeOnly:!rank,
    placement:rank?eventSidebarPlacementPresentation({rank,provisional:true}):null
  });
  const renderer=board.__pt062EventRows;
  if(!row||!practice||renderer?.version!==1||view.page!==0||exact)return;
  const temp=document.createElement('div');
  // The native renderer needs a positive index. Never attach an ordinal to the device row.
  const button=renderer.render(temp,{...nativeEventRow(row,view.accountId,row.submittedAt),rank:1});
  const position=button.querySelector('.position');
  if(position){position.textContent='---';position.setAttribute('aria-label','Unranked');}
  button.querySelector('.left p:not(.position)')?.classList.add('event-time');
  button.type='button';button.disabled=false;button.dataset.sqEventDevice='true';
  button.querySelector('.verified-state')?.remove();
  button.title='Your saved event replay';
  button.setAttribute('aria-label','Your event replay, '+bridge.formatTime(row.timeMs)+'. Saved on this device. Unranked.');
  button.onclick=()=>{if(personal.current()&&!practice.busy)practice.toggle(row);};
  container.append(button);
  view.savedCar(button,personal.proof.carStyle);
  return ()=>{
    const selected=practice.has(row);
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-pressed',String(selected));
    if(view.watch)view.watch.disabled=practice.busy||!practice.count;
  };
}
export function renderInterimStandings(view,bridge,title,redraw){
  const {board,interim,period}=view,{access,capture}=interim;
  const label=access.label(capture);
  const signature=JSON.stringify([label,view.page,bridge.filterRevision?.(),bridge.identityRevision?.(),board.__pt062EventRows?.version]);
  if(view.signature===signature)return;
  view.signature=signature;
  view.refreshPractice=null;
  view.resetSavedCars?.();
  if(view.watch)view.watch.disabled=true;
  const container=board.querySelector('.container'),total=board.querySelector('.total-players');
  container.replaceChildren();
  container.setAttribute('aria-busy','false');
  // Keep the native leaderboard heading. The track already has its own title.
  board.querySelector('h3').textContent=eventName(period.kind)+' | '+(view.entryMessage||'Saved standings');
  board.title=title+'. Saved standings, not final. Verification requires a server receipt before closing. Watch never submits.';
  const personal=renderEventDeviceRow(view,bridge,container,capture);
  const privateBest=view.personal&&view.personal.row!==view.publishedSelf;
  const find=board.querySelector('.sq-event-find-me');
  if(find&&privateBest){
    find.disabled=false;
    find.onclick=()=>{
      if(!view.personal.current())return;
      if(view.page!==0)view.changePage?.(0);
      const button=board.querySelector('[data-sq-event-device]');
      button?.scrollIntoView({block:'nearest'});button?.focus();
    };
  }
  // With no published field the heading and message already identify the board.
  const noField=!!label&&!capture&&['next-kodub','scheduled-only','unavailable'].includes(interim.result?.kind);
  total.hidden=noField;
  if(noField){
    total.textContent=label;total.setAttribute('aria-label',label);
    board.querySelector('.pages').replaceChildren();view.changePage=null;
    view.practice.show([],0,bridge.filterRevision?.());
    const practice=view.practice;
    const message=personal?document.createElement('p'):container;
    if(personal)container.append(message);
    message.setAttribute('role','status');
    view.refreshPractice=()=>{
      if(view.practice!==practice||!access.current())return;
      personal?.();
      message.textContent=practice.status||(interim.result.kind==='unavailable'&&!interim.result.predatesPeriod?'Couldn’t load leaderboard. Try again.':'Leaderboard updates with the next snapshot.');
    };
    view.refreshPractice();
    return;
  }
  if(!label||!capture){
    total.textContent='Standings changed. Reopen Events.';
    total.setAttribute('aria-label',total.textContent);
    board.querySelector('.pages').replaceChildren();
    view.changePage=null;
    return;
  }
  // Personal filters can hide racers, never rescore them or change saved places.
  const filtered=bridge.filterRows?.(capture.rows,{event:true,trackId:period.trackId,complete:false});
  const visible=filtered?.active?new Set(filtered.rows.map(row=>row.accountId)):null;
  const rows=visible?capture.rows.filter(row=>visible.has(row.accountId)):capture.rows;
  const pages=board.querySelector('.pages'),focused=pages.ownerDocument.activeElement;
  const restore=pages.contains(focused);
  const page=renderEventPagination(view,rows.length,redraw);
  view.practice.show(rows,page.page,bridge.filterRevision?.());
  if(restore){
    const controls=[...pages.querySelectorAll('button:not(:disabled)')];
    const same=controls.find(button=>button.getAttribute('aria-label')===focused.getAttribute('aria-label'));
    (same||controls[0]||board.querySelector('button.back'))?.focus({preventScroll:true});
  }
  total.textContent=label+(visible?' | '+rows.length+' visible':'');
  total.setAttribute('aria-label',total.textContent+' | Page '+(page.page+1)+' of '+page.pageCount);
  const findMe=board.querySelector('.sq-event-find-me');
  if(findMe&&!privateBest){
    const mine=rows.findIndex(row=>row.accountId===view.accountId);
    findMe.disabled=mine<0;
    findMe.onclick=()=>{
      if(mine<0||!access.current()||!board.contains(findMe))return;
      view.changePage(Math.floor(mine/20));
      board.querySelector('button.main.self')?.scrollIntoView({block:'nearest'});
    };
  }
  const renderer=board.__pt062EventRows;
  if(!rows.length||renderer?.version!==1){
    const message=personal?document.createElement('p'):container;
    if(personal){container.append(message);view.refreshPractice=personal;personal();}
    message.textContent=rows.length?'Saved standings renderer unavailable.':!capture.entrants?'No entrants at this cutoff.':!capture.rows.length?'No verified results at this cutoff.':'No saved results match your filters.';
    return;
  }
  const practice=view.practice,updates=[];
  board.title+=" R: race a faster rival. X: first and your saved replay if ranked. =: top nine and you, up to ten. C: clear.";
  const summary=total.textContent;
  const describe=text=>{
    if(!board.isConnected||view.practice!==practice)return;
    const detail=text||practice.status||(practice.count?practice.count+' selected | Play to race or Watch':'');
    total.textContent=summary+(detail?' | '+detail:'');
    total.setAttribute('aria-label',total.textContent+' | Page '+(page.page+1)+' of '+page.pageCount);
  };
  total.setAttribute('role','status');
  for(const row of rows.slice(page.offset,page.offset+20)){
    const button=renderer.render(container,nativeEventRow(row,view.accountId,row.submittedAt));
    button.querySelector('.left p:not(.position)')?.classList.add('event-time');
    decorateEventRowPresentation(button,row);
    bridge.decorateRacer?.(button,row);
    const update=decoratePracticeRow(button,row,practice,describe);
    button.onblur=()=>describe('');
    let rendered=false;
    updates.push(()=>{
      update();
      if(view.legacyPractice){button.disabled=true;button.onclick=null;}
      const style=practice.style(row);
      if(style&&!rendered){rendered=true;view.savedCar(button,style);}
    });
  }
  view.refreshPractice=()=>{
    if(!access.current()||view.practice!==practice)return;
    if(view.watch)view.watch.disabled=practice.busy||!practice.count;
    for(const update of updates)update();
    personal?.();
    if(!view.legacyPractice)showPracticeOpponents(view,practice);
    describe('');
  };
  view.refreshPractice();
}

function opponentsForPractice(field, viewer, visible, command) {
  const mine=field.find(r=>r.accountId===viewer);
  if(!field.length)return [];
  const first=field[0];
  if(command==='first'){
    const chosen=mine&&mine!==first?[first,mine]:[first];
    return chosen.every(row=>visible.includes(row))?chosen:[];
  }
  if(command!=='rival'||!mine||!visible.includes(mine))return [];
  // The field is already sorted. An exact tie is not a faster rival.
  const ahead=field.findLast(row=>row.timeMs<mine.timeMs);
  return ahead&&visible.includes(ahead)?[ahead]:[];
}
function showPracticeOpponents(view,practice) {
  const {opponents,interim,accountId,root}=view;
  if(!opponents||!interim.capture)return;
  if(!view.opponentsNote){
    const node=document.createElement('div');
    node.className='opponents-container sq-practice-opponents';
    const summary=document.createElement('span'),rival=document.createElement('button');
    rival.type='button';rival.className='button sq-nearby-ghost';
    rival.setAttribute('aria-keyshortcuts','R');
    rival.setAttribute('aria-description','Press R to quick race');
    rival.title='Press R to quick race';
    const caption=document.createElement('span'),gap=document.createElement('span'),tip=document.createElement('span');
    caption.textContent='Race Rival';gap.className='sq-rival-gap';
    tip.className='sq-rival-tip';tip.setAttribute('aria-hidden','true');tip.textContent=rival.title;
    rival.append(caption,gap,tip);node.append(summary,rival);
    opponents.after(node);view.opponentsNote=node;
    view.quickPractice=command=>{
      if(!node.isConnected||!root.isConnected||view.practice!==practice||practice.busy||
        !interim.access.current()||root.querySelector('.side-panel button.play')?.disabled!==false)return;
      const picks=opponentsForPractice(interim.capture.rows,accountId,practice.rows,command);
      void practice.quick(picks,command);
    };
    rival.onclick=()=>view.quickPractice('rival');
  }
  const [summary,rival]=view.opponentsNote.children;
  const field=interim.capture.rows;
  const [ahead]=opponentsForPractice(field,accountId,practice.rows,'rival');
  const mine=field.find(r=>r.accountId===accountId);
  const ready=!!(ahead&&practice.style(ahead));
  rival.hidden=!ready;rival.disabled=!ready||practice.busy;
  if(ready)rival.children[1].textContent=((mine.timeMs-ahead.timeMs)/1000).toFixed(3)+' s faster';
  summary.textContent=practice.count?practice.count+' ghost'+(practice.count===1?'':'s')+' selected':
    ready?'':'Select racers from the leaderboard to race against.';
}

const timedDelivery573=(()=>{
// Only a live, admitted race can mint a POST capability. Disk is for recovery, not authority.
const format = 'ranked-event-outbox/573';
const hex = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const key = x => typeof x === 'string' && /^[\w-]{1,128}$/.test(x);
const integer = Number.isSafeInteger;
const uuid = x => typeof x === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
const resolved = new Set(['verified','mismatch','expired','unavailable_final','no_improvement','rejected']);
const capacity = 64;
const wire = ['accountId','trackId','attemptId','timeMs','frames','replay','carStyle'];
const nativeFinish = ['raceId','accountId','trackId','timeMs','frames','replay','carStyle'];
const owner = ['uid','accountId'];
const visit = [...owner,'visit'];
const session = [...visit,'periodId','trackId','startsAt','endsAt'];
const identity = [...session,'raceId','finishedAt',...wire];
const verdicts = ['waiting','verified','mismatch','expired','unavailable_final'];
const states = [...verdicts,'queued','pending_receipt','no_improvement','rejected'];
const retryable = ['event_ingress_limit','event_queue_capacity','event_replay_capacity','event_submit_rate'];
const pick = (row, fields) => Object.fromEntries(fields.map(k => [k,row[k]]));
const matches = (a,b,fields) => !!a && !!b && fields.every(k => a[k] === b[k]);
const exact = (body, fields) => !!body && Object.keys(body).length === fields.length &&
  fields.every(k => Object.hasOwn(body,k));
const failure = (state,reason) => ({state,reason});
const stale = () => failure('stale','visit_or_record_changed');
const invalid = () => failure('invalid_response','unbound_worker_response');

function valid(row) {
  return row && hex(row.accountId) && hex(row.trackId) && key(row.raceId) && key(row.visit) &&
    typeof row.uid === 'string' && row.uid.length > 0 && row.uid.length <= 128 &&
    typeof row.periodId === 'string' && /^(?:[dw]_\d{8}|kodub_\d{1,16})$/.test(row.periodId) &&
    uuid(row.attemptId) &&
    [row.startsAt,row.endsAt,row.finishedAt].every(integer) &&
    row.startsAt <= row.finishedAt && row.finishedAt < row.endsAt &&
    integer(row.frames) && row.frames > 0 && row.frames <= 300000 && row.timeMs === row.frames &&
    typeof row.replay === 'string' && row.replay.length <= 65536 && row.replay.length % 4 !== 1 &&
    /^[\w-]+$/.test(row.replay) && typeof row.carStyle === 'string' && row.carStyle.length <= 256 &&
    states.includes(row.state) && (row.state === 'queued' ? row.runId === null && row.seal === null :
      hex(row.runId) && hex(row.seal)) &&
    (row.reason === '' || key(row.reason)) && integer(row.nextCheck) && row.nextCheck >= 0;
}

async function digest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash,b => b.toString(16).padStart(2,'0')).join('');
}

// Only expose fields consumed by receiptText. A verifier status is not a placement or award.
function summary(row) {
  const info = pick(row,['accountId','periodId','trackId','attemptId','timeMs','state','reason']);
  if (verdicts.includes(row.state) || row.state === 'no_improvement' || row.state === 'rejected') {
    info.receipt = {...pick(row,['accountId','periodId','attemptId','timeMs','reason']),
      status:row.state,runId:verdicts.includes(row.state) ? row.runId : null};
  }
  return info;
}

function classify(post,status,body,id) {
  if (post && status === 202 && exact(body,['status','runId','duplicate'])) {
    if (body.status === 'no_improvement' && body.runId === null && body.duplicate === false)
      return {state:'no_improvement'};
    if (body.runId === id && typeof body.duplicate === 'boolean' && verdicts.includes(body.status)) {
      if (body.status === 'waiting') return {state:'waiting'};
      if (body.duplicate) return {state:'pending_receipt',reason:'confirm_verdict'};
    }
  }
  const flags = ['eventImproved','canonicalImproved','canonicalDeferred'];
  if (!post && status === 200 && exact(body,['status','runId',...flags]) &&
      flags.every(k => typeof body[k] === 'boolean') && body.runId === id && verdicts.includes(body.status))
    return {state:body.status};
  if (!exact(body,['error']) || !key(body.error) || status < 400) return invalid();
  if (!post) return failure('check_failed',body.error);
  if (status === 429 && retryable.includes(body.error)) return failure('queued',body.error);
  if (status === 401 && body.error === 'authentication_failed') return failure('queued',body.error);
  if (status < 500 || body.error === 'events_disabled') return failure('rejected',body.error);
  return failure('pending_receipt',body.error);
}

function createEventOutbox({read,call,load,save,retry,clock=Date.now,isPinned,canDispatch,
    perAttempt=false,retain,locks=globalThis.navigator?.locks,lockName=format}) {
  const fresh = new Map(), flights = new Map();
  function rows() {
    const value = load();
    if (value === null || value === undefined) return [];
    if (value.format !== format || !Array.isArray(value.rows) || (!perAttempt && value.rows.length > capacity) ||
        !value.rows.every(valid) || new Set(value.rows.map(r => r.attemptId)).size !== value.rows.length)
      throw Error('Invalid outbox storage');
    return value.rows.map(r => ({...r}));
  }
  function store(next,row,prior=null,retire=[]) {
    const value = {format,rows:next};
    const saved = perAttempt ? save(value,{row,prior,retire,isPinned}) : save(value);
    if (saved !== true) throw Error('Outbox not saved');
  }
  function compaction(queue,row) {
    // Never borrow another account's space. An absent/uncertain pin answer protects the row.
    const count = Math.max(0,queue.length + 1 - capacity);
    const retire = [];
    if (count && typeof isPinned === 'function') {
      for (const old of [...queue].sort((a,b)=>a.finishedAt-b.finishedAt)) {
        if (matches(old,row,owner) && resolved.has(old.state) && isPinned(summary(old)) === false)
          retire.push(old);
        if (retire.length === count) break;
      }
    }
    return retire.length===count?retire:null;
  }
  function hasRoom(){
    const v=view();
    return !!v&&compaction(rows(),v)!==null;
  }
  function append(queue,row) {
    const retire=compaction(queue,row);
    if (!retire) throw Error('No safe compaction candidate');
    store([...queue.filter(r=>!retire.includes(r)),row],row,null,retire);
  }
  function view() {
    const v = read();
    if (!v?.user || !v.uid || v.user.uid !== v.uid || !key(v.visit) || !hex(v.accountId)) return null;
    return {user:v.user,uid:v.uid,accountId:v.accountId,visit:v.visit,admission:v.admission};
  }
  function admitted(v,row) {
    const a = v?.admission;
    return a?.confirmed === true && !a.archived && !a.scheduleOnly && !a.practice && a.enabled !== false &&
      matches(v,row,visit) && matches(a,row,session);
  }
  function bind(context) {
    const v = view(), at = clock();
    if (!v?.admission || !key(context?.raceId) || context.localPlayer === false || context.practice ||
        context.__ptSavedPractice566 || context.archived || !hex(context.trackId) ||
        !admitted(v,v.admission) || !matches(context,v.admission,['accountId','trackId']) ||
        !integer(at) || !(v.admission.startsAt <= at && at < v.admission.endsAt)) return null;
    const start = {...pick(v.admission,session),raceId:context.raceId};
    let used = false;
    return run => {
      const current = view(), finishedAt = clock();
      if (used || current?.user !== v.user || !admitted(current,start) || finishedAt < at ||
          !exact(run,nativeFinish) || !matches(run,start,['accountId','trackId','raceId']))
        return failure('invalid_local','not_a_fresh_finish');
      const row = {...start,...pick(run,['timeMs','frames','carStyle','replay']),finishedAt,
        attemptId:crypto.randomUUID(),state:'queued',runId:null,seal:null,nextCheck:0,reason:''};
      if (!valid(row)) return failure('invalid_local','invalid_finish');
      try {
        const queue = rows();
        if (queue.some(r => r.raceId === row.raceId && r.uid === row.uid && r.visit === row.visit))
          return failure('invalid_local','duplicate_finish');
        append(queue,row);
        used = true;
        fresh.set(row.attemptId,{user:v.user,row:Object.freeze({...row})});
        return summary(row);
      } catch { return failure('storage_error','capture_not_saved'); }
    };
  }

  // A confirmed entry is still mandatory. Recover only the identical sealed
  // attempt, never another local PB, a prior version's queue, or an archive.
  const rechecking=new Map();
  // The receipt path has its own lookup window. Checking it never needs a
  // second entry, even when admissions are full or the period has closed.
  async function reconcile(item,validIntent,current,onMissing){
    const v=view(),r=item.row;
    if(!v||!current()||!await validIntent(item)||!current())return null;
    const row=rows().find(a=>a.attemptId===r.attemptId);
    if(!row||row.state!=='pending_receipt'||!matches(v,row,owner)||
       !matches(row,r,identity.filter(k=>k!=='visit'&&k!=='uid'))||
       !current()||v.user!==view()?.user)return null;
    const proof={user:v.user,visit:v.visit,current};
    rechecking.set(r.attemptId,proof);
    try{
      const result=await start(r.attemptId,false);
      // Only the fresh authenticated transition, not a stored reason, can
      // continue this dispatch without waiting another retry interval.
      if(result&&result===proof.missing&&result.state==='queued'&&current())onMissing?.();
      return result;
    }
    finally{if(rechecking.get(r.attemptId)===proof)rechecking.delete(r.attemptId);}
  }
  async function accept(item,validIntent,claimCurrent) {
    const row=item.row, v=view();
    const a=v?.admission;
    if(!v||!admitted(v,a)||!claimCurrent()||!await validIntent(item)||!claimCurrent()||
       !matches(row,a,['accountId','periodId','trackId','startsAt','endsAt','kind','engineDigest','verifierVersion','trackCodeHash'])||
       row.uid&&v.uid!==row.uid||!integer(row.startedAt)||row.startedAt<row.startsAt||
       row.startedAt>row.finishedAt||clock()<row.finishedAt||clock()>=row.endsAt)return null;
    const saved=rows(), prior=saved.find(old=>old.attemptId===row.attemptId);
    let record={...pick(a,session),...pick(row,['raceId','finishedAt',...wire]),state:'queued',
      runId:null,seal:null,nextCheck:0,reason:''};
    if(!valid(record)||!admitted(view(),record)||view().user!==v.user)return null;
    if(prior){
      if(!matches(prior,record,identity.filter(k=>k!=='visit')))return null;
      if(prior.state!=='queued')return summary(prior);
      record={...prior,visit:v.visit};
      if(record.visit!==prior.visit)store(saved.map(r=>r===prior?record:r),record,prior);
    }else{
      if(saved.some(r=>r.raceId===row.raceId&&r.uid===v.uid&&r.visit===v.visit))return null;
      append(saved,record);
    }
    fresh.set(record.attemptId,{user:v.user,row:Object.freeze({...record})});
    return summary(record);
  }
  async function send(row,v,post) {
    const cap = fresh.get(row.attemptId);
    const same = other => matches(row,other,[...identity,'state','runId','seal','nextCheck','reason']);
    function current() {
      const live = view();
      return live?.user === v.user && matches(live,v,visit) &&
        (!post || admitted(live,row)) && (perAttempt ? same(load(row.attemptId)) : rows().some(same));
    }
    function update(changes) {
      const all = rows(), i = all.findIndex(same);
      if (i < 0) return stale();
      const prior = row;
      row = {...row,reason:'',...changes};
      all[i] = row;
      store(all,row,prior);
      return summary(row);
    }
    if (post && (row.state !== 'queued' || cap?.user !== v.user || !matches(cap.row,row,identity)))
      return failure('blocked','no_live_capture');
    if (!post && !['waiting','pending_receipt'].includes(row.state)) return failure('blocked','no_pending_receipt');
    // The Worker ID omits replay/time. This local checksum catches storage drift, not server authenticity.
    const id = await digest([row.periodId,row.uid,row.attemptId]);
    const seal = await digest(pick(row,identity));
    if (!current()) return stale();
    if (!post && (row.runId !== id || row.seal !== seal)) return failure('invalid_local','attempt_changed');
    const due = () => {
      const now = clock();
      return integer(now) && (post ? row.finishedAt <= now && now < row.endsAt :
        row.nextCheck <= now && now < row.endsAt + 86400000);
    };
    if (!due()) return failure('blocked','cooldown_or_deadline');
    const path = '/v1/events/'+row.periodId+'/runs'+(post ? '' : '/'+id);
    // A known local refusal is not a lost acknowledgement. Never give the gate credentials or bytes.
    function preflight() {
      if (!post || canDispatch === undefined) return null;
      let allowed = false;
      try { allowed = canDispatch(path,{method:'POST'}) === true; } catch { /* Fail closed before dispatch. */ }
      if (!current()) return stale();
      if (!due()) return failure('blocked','cooldown_or_deadline');
      return allowed ? null : {...summary(row),reason:'dispatch_unavailable'};
    }
    const refused = preflight();
    if (refused) return refused;
    if (post && retry.reserve(row,rows()) !== true) return failure('blocked','cooldown');
    function backoff(code) {
      retry.failed(row,{code},rows());
    }
    let token;
    try { token = await v.user.getIdToken(); } catch { /* No request was made. */ }
    if (!current()) return stale();
    if (!due()) return failure('blocked','cooldown_or_deadline');
    if (typeof token !== 'string' || !token || /\s/.test(token)) {
      if (post) backoff('unauthenticated');
      return failure('blocked','authentication_required');
    }
    const init = {method:post?'POST':'GET',redirect:'error',cache:'no-store',
      headers:{Authorization:'Bearer '+token,Accept:'application/json'}};
    if (post) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(pick(row,wire));
      if (new TextEncoder().encode(init.body).length > 70000) return failure('invalid_local','request_too_large');
    }
    // The edge may have entered cooldown while auth was pending. Retain any existing lease.
    const changed = preflight();
    if (changed) return changed;
    // Persist uncertainty BEFORE dispatch. Even a crash or a late response cannot unlock another POST.
    const saved = update(post ? {state:'pending_receipt',runId:id,seal,reason:row.reason==='absent_retry'?'absent_retry':''} : {nextCheck:clock()+60000,reason:row.reason});
    if (saved.state === 'stale' || !current()) return stale();
    if (post) fresh.delete(row.attemptId);
    let res;
    try {
      res = await call(path,init);
    } catch {
      if (!current()) return stale();
      return post ? {...saved,reason:'transport_unknown'} : failure('check_failed','transport_unknown');
    }
    if (!current()) return stale();
    if (!(res instanceof Response) || res.redirected || res.type === 'error' ||
        !/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type') || '') ||
        (res.url && new URL(res.url).pathname !== path)) return invalid();
    let body;
    try { body = await res.json(); } catch { return current() ? invalid() : stale(); }
    if (!current()) return stale();
    // Only the exact authenticated missing-run answer permits a single
    // retransmission, still gated by the signed intent and fresh admission.
    const retryProof=rechecking.get(row.attemptId);
    if(!post&&retryProof?.user===v.user&&retryProof.visit===v.visit&&row.state==='pending_receipt'&&row.reason!=='absent_retry'&&
       res.status===404&&exact(body,['error'])&&body.error==='event_run_not_found'&&
       retryProof.current()&&clock()<row.endsAt){
      rechecking.delete(row.attemptId);
      retryProof.missing=update({state:'queued',reason:'absent_retry',runId:null,seal:null});
      return retryProof.missing;
    }
    rechecking.delete(row.attemptId);
    const answer = classify(post,res.status,body,id);
    if (answer.state === 'invalid_response' || answer.state === 'check_failed') return answer;
    const result = update(answer.state === 'queued' ? {...answer,runId:null,seal:null} :
      row.reason==='absent_retry'&&answer.state==='pending_receipt'?{...answer,reason:row.reason}:answer);
    if (result.state === 'stale') return result;
    if (post && answer.state === 'queued') {
      backoff(answer.reason === 'authentication_failed'?'unauthenticated':answer.reason==='event_submit_rate'?'event_submit_rate':'429');
      fresh.set(row.attemptId,cap);
    } else {
      try { retry.acknowledged(row,rows()); } catch { /* Durable state already prevents resubmission. */ }
    }
    return result;
  }

  function start(attemptId,post) {
    const v = view();
    if (!v) return Promise.resolve(failure('blocked','authentication_required'));
    const active = flights.get(attemptId);
    if (active) return active.user === v.user && matches(active,v,visit) && active.post === post
      ? active.promise : Promise.resolve(failure('blocked','busy'));
    const dispatch = async () => {
      const current = view();
      if (current?.user !== v.user || !matches(current,v,visit)) return stale();
      const row = rows().find(r => r.attemptId === attemptId && matches(r,v,owner));
      return row ? send(row,v,post) : failure('blocked','unknown_attempt');
    };
    // One lock for the whole retry ledger, not one per attempt. Never wait on it during capture.
    const promise = (async () => {
      if (typeof locks?.request !== 'function') {
        return perAttempt ? failure('blocked','lock_unavailable') : dispatch();
      }
      return locks.request(lockName,{mode:'exclusive'},dispatch);
    })().catch(() => failure('storage_error','delivery_not_confirmed')).finally(() => flights.delete(attemptId));
    flights.set(attemptId,{user:v.user,...pick(v,visit),post,promise});
    return promise;
  }
  // Explicit retry reuses the same live capability, original bytes, lease and single flight.
  const deliver = id => start(id,true);
  // Only a new authenticated entry response can prove the previous period's
  // lookup window has ended. Its receipt and replay must survive retirement.
  let lastCheck=-Infinity;
  async function recoverRoom(serverTime,current) {
    const viewer=view();
    if(!integer(serverTime)||!viewer||!perAttempt||!locks?.request||typeof retain!=='function')return false;
    const live=()=>current()&&view()?.user===viewer.user&&matches(view(),viewer,visit);
    if(!live())return false;
    const room=await locks.request(lockName,{mode:'exclusive',ifAvailable:true},lock=>{
      if(lock===null||!live())return false;
      if(hasRoom())return true;
      const old=rows().find(r=>matches(r,viewer,owner)&&serverTime>=r.endsAt+86400000&&!flights.has(r.attemptId));
      if(!old||!retain(old))return false;
      fresh.delete(old.attemptId);
      return hasRoom();
    });
    if(!live())return false;
    if(room)return true;
    // At most one due own status check per minute under queue pressure. No POST.
    if(serverTime-lastCheck<60000)return false;
    const candidate=rows().find(r=>matches(r,viewer,owner)&&
      (r.state==='pending_receipt'||r.state==='waiting')&&r.nextCheck<=serverTime&&
      serverTime<r.endsAt+86400000&&isPinned?.(summary(r))===false&&!flights.has(r.attemptId));
    if(!candidate)return false;
    lastCheck=serverTime;
    await start(candidate.attemptId,false);
    return live()&&hasRoom();
  }
  return Object.freeze({bind,accept,reconcile,hasRoom,recoverRoom,deliver,retry:deliver,check:id=>start(id,false),
    list:()=>{const v=view();return rows().filter(r=>matches(r,v,owner)).map(summary);}});
}

// Optional synchronous Storage adapter. No shared index: a delayed writer can only touch
// its own attempt. Existing v1 documents and unrelated storage keys are not imported.
createEventOutbox.localStorage = function({storage,prefix}) {
  if (!storage || typeof prefix !== 'string' || !prefix.trim()) throw Error('Dedicated storage prefix required');
  const base = prefix+':573:attempt:';
  const encode = row => JSON.stringify({format,row});
  function get(id) {
    if (!uuid(id)) throw Error('Invalid attempt key');
    const raw = storage.getItem(base+id);
    if (raw === null) return null;
    const value = JSON.parse(raw);
    if (value?.format !== format || !valid(value.row) || value.row.attemptId !== id)
      throw Error('Invalid stored attempt');
    return value.row;
  }
  function load(id) {
    if (id !== undefined) return get(id);
    const ids = new Set();
    for (let i=0, n=storage.length; i<n; i++) {
      const name = storage.key(i);
      if (name?.startsWith(base) && uuid(name.slice(base.length))) ids.add(name.slice(base.length));
    }
    const rows = Array.from(ids,get).filter(Boolean).sort((a,b)=>a.finishedAt-b.finishedAt);
    return {format,rows};
  }
  function save(value,{row,prior,retire,isPinned}) {
    if (value.format !== format || !valid(row)) return false;
    const name = base+row.attemptId, raw = encode(row);
    if (storage.getItem(name) !== (prior ? encode(prior) : null)) return false;
    storage.setItem(name,raw);
    if (storage.getItem(name) !== raw) return false;
    // Commit first. A quota failure must leave every original intact. A concurrent
    // append may temporarily exceed 64; subsequent captures repay that overflow.
    for (const old of retire) {
      try {
        if (resolved.has(old.state) && matches(old,row,owner) && isPinned(summary(old)) === false &&
            storage.getItem(base+old.attemptId) === encode(old)) storage.removeItem(base+old.attemptId);
      } catch { /* Keep a newly pinned/uncertain record; the new capture is durable. */ }
    }
    return true;
  }
  function retain(row){
    if(!valid(row))return false;
    const key=base+row.attemptId,history=prefix+':573:history:'+row.attemptId;
    const raw=encode(row);
    if(storage.getItem(key)!==raw)return false;
    const kept=storage.getItem(history);
    if(kept===null)storage.setItem(history,raw);
    if(storage.getItem(history)!==raw||storage.getItem(key)!==raw)return false;
    storage.removeItem(key);
    return storage.getItem(key)===null;
  }
  function untouched(row,visit){
    return integer(row.startedAt)&&row.startsAt<=row.startedAt&&row.startedAt<=row.finishedAt&&
      valid({...row,visit,state:'queued',runId:null,seal:null,nextCheck:0,reason:''})&&
      storage.getItem(base+row.attemptId)===null&&storage.getItem(prefix+':573:history:'+row.attemptId)===null;
  }
  function receiptDue(row,at){
    const prior=get(row.attemptId);
    return prior?.state==='pending_receipt'&&prior.nextCheck<=at&&matches(prior,row,identity.filter(k=>k!=='visit'));
  }
  return Object.freeze({load,save,retain,untouched,receiptDue,perAttempt:true,lockName:prefix+':573:delivery'});
};

return createEventOutbox;
})();
// A queue item comes only from the bound local finish callback. The device MAC
// detects storage changes across reloads. It is NOT entry, a verdict or a clock.
function timedJournal(storage,db,namespace) {
  const prefix=namespace+':run:';
  let keyPromise;
  function deviceKey(){
    return keyPromise??=new Promise((resolve,reject)=>{
      const open=db.open(namespace,1);
      open.onupgradeneeded=()=>open.result.createObjectStore('key');
      open.onerror=open.onblocked=()=>reject(Error('Event journal unavailable'));
      open.onsuccess=async()=>{
        const database=open.result;
        try{
          const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
          const tx=database.transaction('key','readwrite');
          const table=tx.objectStore('key'),prior=table.get('device');
          prior.onsuccess=()=>{if(!prior.result)table.add(key,'device');};
          tx.oncomplete=()=>resolve(prior.result||key);
          tx.onabort=()=>reject(Error('Event key unavailable'));
        }catch(error){reject(error);}
        finally{database.close();}
      };
    }).catch(error=>{keyPromise=null;throw error;});
  }
  const bytes=text=>new TextEncoder().encode(text);
  function list(accountId){
    const items=[];
    for(let i=0;i<storage.length;i++){
      const key=storage.key(i);
      if(!key?.startsWith(prefix+accountId+':'))continue;
      try{
        const {body,mac}=JSON.parse(storage.getItem(key)),row=JSON.parse(body);
        if(row.accountId===accountId&&key===prefix+accountId+':'+row.attemptId)
          items.push({key,body,mac,row});
      }catch{} // Never upload an incomplete write.
    }
    return items.sort((a,b)=>a.row.finishedAt-b.row.finishedAt);
  }
  async function save(row){
    const body=JSON.stringify(row);
    const key=prefix+row.accountId+':'+row.attemptId;
    if(storage.getItem(key)!==null||list(row.accountId).filter(i=>i.mac?.length===32&&i.row.endsAt>Date.now()).length>=64)throw Error('Event queue full');
    const pending=JSON.stringify({body});
    storage.setItem(key,pending);
    const mac=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',await deviceKey(),bytes(body))));
    if(storage.getItem(key)!==pending)throw Error('Queue changed');
    const record=JSON.stringify({body,mac});
    storage.setItem(key,record);
    if(storage.getItem(key)!==record)throw Error('Could not save event');
    return {key,body,mac,row};
  }
  function current(item){
    return storage.getItem(item.key)===JSON.stringify({body:item.body,mac:item.mac})&&JSON.stringify(item.row)===item.body;
  }
  async function valid(item){
    return item.mac?.length===32&&current(item)&&
      await crypto.subtle.verify('HMAC',await deviceKey(),new Uint8Array(item.mac),bytes(item.body))&&current(item);
  }
  return {list,save,valid,current,remove(item){if(current(item))storage.removeItem(item.key);}};
}

const timedEligibility573=(()=>{
const sameKeys=['periodId','kind','trackId','startsAt','endsAt','engineDigest','verifierVersion','accountId','trackCodeHash'];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function checkEntry(payload,expected,now,elapsed){
  if(payload?.type!=='event-entry-v1'||!Number.isSafeInteger(now)||!Number.isSafeInteger(elapsed)||elapsed<0||elapsed>8000||
      !Number.isSafeInteger(payload.serverTime)||!Number.isSafeInteger(payload.startsAt)||!Number.isSafeInteger(payload.endsAt)||
      !['daily','weekly','kodub'].includes(payload.kind)||!hex(payload.accountId)||!hex(payload.trackId)||
      !hex(payload.engineDigest)||!payload.verifierVersion||!payload.periodId||
      payload.kind==='kodub'&&!hex(payload.trackCodeHash)||
      !sameKeys.every(k=>payload[k]===expected[k]))return false;
  return payload.startsAt<=now && now<payload.endsAt && payload.startsAt<=payload.serverTime &&
    payload.serverTime+elapsed<payload.endsAt && Math.abs(now-payload.serverTime)<=30000;
}

function entryReader({read,request,now,monotonic}){
  let pending;
  return function check(){
    const expected=Object.freeze({...read()});
    const user=expected.user;
    if(!expected.visit||!Number.isSafeInteger(expected.epoch)||expected.epoch<0||!expected.uid||user?.uid!==expected.uid||!hex(expected.accountId)||!hex(expected.trackId)||
       !['daily','weekly','kodub'].includes(expected.kind)||expected.explicitPractice!==false||
       !/^(?:[dw]_[0-9]{8}|kodub_[0-9]+)$/.test(expected.periodId)||!(expected.startsAt<=now()&&now()<expected.endsAt))return Promise.resolve(null);
    const matches=v=>!!v&&v.visit===expected.visit&&v.user===user&&user.uid===expected.uid&&v.uid===expected.uid&&
      v.epoch===expected.epoch&&v.explicitPractice===false&&sameKeys.every(k=>v[k]===expected[k]);
    const current=()=>matches(read())&&now()>=expected.startsAt&&now()<expected.endsAt;
    if(pending&&matches(pending.expected))return pending.task;
    const ticket={expected};
    ticket.task=(async()=>{
      const token=await user.getIdToken();
      if(!current()||typeof token!=='string'||!token)return null;
      const start=monotonic(),params=new URLSearchParams({accountId:expected.accountId,trackId:expected.trackId});
      const res=await request('/v1/events/'+expected.periodId+'/entry?'+params,{
        method:'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
      if(!current()||res.status!==200||!res.headers.get('content-type')?.includes('application/json'))return null;
      const data=await res.json();
      if(!current()||!checkEntry(data,expected,now(),Math.ceil(monotonic()-start)))return null;
      const received=monotonic();
      return Object.freeze({data:Object.freeze(data),current:()=>current()&&monotonic()>=received&&monotonic()-received<=30000&&
        data.serverTime+monotonic()-start<data.endsAt});
    })().catch(()=>null).finally(()=>{if(pending===ticket)pending=null;});
    pending=ticket;
    return ticket.task;
  };
}

return entryReader;
})();
export function installEvents(bridge){
  const normalKodubErp=createNormalKodubErpDecorator(bridge);
  const sessions=createEventSession();let capture=null,catalog=read(STORE,{periods:[],archives:[]}),catalogAt=0,catalogFreshUntil=0,fetching=null,flushing=false,dialog=null,returnFocus=null,selected=null,requestId=0,entryRequest=0;
  const submissionRetry=createEventSubmissionRetry({load:()=>read(SUBMISSION_RETRY,null),save:value=>{write(SUBMISSION_RETRY,value);return true;}});
  let boundaryTimer=null;
  let statusText='',latestFinish=null,permanent=read(STORE+'-permanent',null),permanentAt=0,permanentFetching=null;
  let permanentAcceptedSource=preferPermanentRollingSource(permanent,read(STORE+'-totals',null)),permanentBoardEpoch=null;
  const normalRollingErp=createRollingEventErpDecorator(bridge,()=>permanentBoardEpoch===(bridge.normalEventSnapshotEpoch?.()??0)?permanent:null);
  function permanentReward(){
    const totals=read(STORE+'-totals',null);
    permanentAcceptedSource=preferPermanentRollingSource(permanentAcceptedSource,preferPermanentRollingSource(permanent,totals));
    return permanentRollingReward(permanent,totals,permanentAcceptedSource);
  }
  let totalsMemo=null;const totalsBoardRequests=new Map();
  const pbPreviews=createEventPbPreviews();
  const standingsPreview=createStaticStandingsPreview({directory:()=>document.querySelector('meta[name="polytrack-snapshot"]')?.content?.match(/(?:^|\/)(public-snapshots[1-9][0-9]*)\/?$/)?.[1]||'',onChange:()=>{
    tick({cachedOnly:true});
    for(const card of dialog?.querySelectorAll('[data-event-id]')||[]){const period=knownPeriods.get(card.dataset.eventId);const record=card.querySelector('.sq-event-record');if(period&&record)record.innerHTML=recordMarkup(period);}
  }});
  const cache=new Map(),snapshotFetching=new Map(),snapshotAttempts=new Map(),knownPeriods=new Map();let lastInline='';let bestRecords=read(BEST,{}),hasPending=read(QUEUE,[]).length>0;
  const now=()=>Date.now();
  const activePeriods=()=>liveTimedEventPeriods(catalog.periods,now());
  const livePeriods=activePeriods;
  const info=id=>{const p=[...knownPeriods.values(),...(catalog.periods||[]),...(catalog.archives||[])].find(p=>p.trackId===id&&p.trackName);return p?{...bridge.trackInfo(id),name:p.trackName}:bridge.trackInfo(id);};
  const periodName=period=>eventPeriodDisplayName(period,info,'card');
  const time=ms=>Number.isFinite(ms)&&ms>0?bridge.formatTime(ms):'No event time';
  const localHashRequests=new Map();
  const localBest=period=>{
    const accountId=bridge.accountId(),key=period.id+'_'+accountId,local=bestRecords[key];
    if(!local||local.replayHash||local.accountId!==accountId||local.periodId!==period.id||
       local.trackId!==period.trackId||localHashRequests.get(key)?.local===local)return local;
    const retained=localReplayRows().slice(0,8);
    const saved=retained.find(r=>r?.attemptId===local.attemptId&&r.periodId===period.id&&
      r.trackId===period.trackId&&r.accountId===accountId&&r.timeMs===local.timeMs);
    if(!saved||saved.carStyle!==local.carStyle||saved.at!==local.at)return local;
    const token={local,visit:bridge.previewVisit?.(),epoch:bridge.normalEventSnapshotEpoch?.()};
    if(localHashRequests.size>=8)localHashRequests.delete(localHashRequests.keys().next().value);
    localHashRequests.set(key,token);
    // The digest is a derived identity, never a reason to rewrite another tab's PBs.
    void eventLocalReplayBinding(local,period,accountId,[saved]).then(binding=>{
      if(!binding||localHashRequests.get(key)!==token||bestRecords[key]!==local||
         accountId!==bridge.accountId()||token.visit!==bridge.previewVisit?.()||
         token.epoch!==bridge.normalEventSnapshotEpoch?.()||bridge.eventTabMatches?.(accountId)===false||
         JSON.stringify(read(BEST,null)?.[key])!==JSON.stringify(local)||
         !localReplayRows().slice(0,8).includes(saved))return;
      bestRecords[key]={...local,...binding};
      if(nativeView?.periodId===period.id&&nativeView.accountId===accountId)void nativeView.practice?.reconcile?.();
      lastInline='';tick({cachedOnly:true});
    }).catch(()=>{}).finally(()=>{
      if(localHashRequests.get(key)===token)localHashRequests.delete(key);
    });
    return local;
  };
  const displayName=row=>typeof bridge.displayName==='function'?(bridge.displayName(row.accountId||row.userId,row.name,Number(row.identityUpdatedAt)||0)||'Racer'):row.name||'Racer';
  const reset=eventResetLabel;
  function storeCatalog(value){if(!value||!Array.isArray(value.periods))throw Error('Event catalog is unavailable.');catalog=value;cacheWrite(STORE,value);catalogAt=now();catalogFreshUntil=eventCatalogFreshUntil(value.periods,catalogAt);
    refreshOpenKodubCard();
    clearTimeout(boundaryTimer);
    const boundary=Math.min(...value.periods.flatMap(p=>p.enabled===false||p.archived?[]:[p.startsAt,p.endsAt]).filter(t=>Number.isSafeInteger(t)&&t>catalogAt));
    if(Number.isFinite(boundary))boundaryTimer=setTimeout(()=>void loadCatalog(true),Math.min(2147483647,Math.max(1,boundary-catalogAt+25)));
    return value;}
  async function loadPermanent(){
    if(typeof bridge.readPermanent!=='function')return permanent;
    if(permanentFetching)return permanentFetching;
    if(now()-permanentAt<300000)return permanent;
    const requestEpoch=bridge.normalEventSnapshotEpoch?.()??0;
    permanentAt=now();permanentFetching=bridge.readPermanent().then(value=>{
      if(requestEpoch!==(bridge.normalEventSnapshotEpoch?.()??0))return permanent;
      if(value?.id!=='permanent-rolling-hills'||value.kind!=='permanent'||value.trackId!==ROLLING_TRACK_ID||value.complete!==true||!Array.isArray(value.entries)||!permanentRollingPolicy(value))throw Error('Incomplete permanent event standings');
      permanentAcceptedSource=preferPermanentRollingSource(permanentAcceptedSource,read(STORE+'-totals',null));
      if((permanentRollingPolicy(permanentAcceptedSource)?.maxRp||0)>permanentRollingPolicy(value).maxRp)return permanent;
      const preferred=preferPermanentRollingSource(permanent,value);
      permanentAcceptedSource=preferPermanentRollingSource(permanentAcceptedSource,preferred);
      if(preferred===value){permanent=value;permanentBoardEpoch=requestEpoch;cacheWrite(STORE+'-permanent',value);}
      return permanent;
    }).catch(()=>permanent).finally(()=>{permanentFetching=null;tick();});
    return permanentFetching;
  }
  async function loadCatalog(force=false,cachedOnly=false){
    if(fetching)return fetching;if(!force&&catalogAt&&now()<catalogFreshUntil)return catalog;
    fetching=bridge.readCatalog().then(storeCatalog).catch(error=>{catalogAt=now();catalogFreshUntil=eventCatalogFreshUntil(catalog.periods,catalogAt);if(!catalog.periods?.length)throw error;return catalog;}).finally(()=>{fetching=null;tick({cachedOnly});});
    return fetching;
  }
  async function snapshot(period,force=false){
    const epoch=bridge.normalEventSnapshotEpoch?.()??0,account=bridge.accountId?.(),identity=JSON.stringify([period.id,period.trackId,period.kind,period.startsAt,period.endsAt]);
    const current=()=>epoch===(bridge.normalEventSnapshotEpoch?.()??0)&&account===bridge.accountId?.()&&identity===JSON.stringify([period.id,period.trackId,period.kind,period.startsAt,period.endsAt]);
    const valid=value=>value&&(value._eventSnapshotEpoch===undefined||value._eventSnapshotEpoch===epoch)&&Array.isArray(value.entries)&&value.period?.id===period.id&&value.period.trackId===period.trackId&&value.period.kind===period.kind&&['startsAt','endsAt'].every(field=>period[field]===undefined||value.period[field]===period[field])&&Number.isSafeInteger(value.updatedAt)&&value.updatedAt>=0;
    const candidate=cache.get(period.id)||(!bridge.snapshotOnly?.()?read(STORE+'-'+period.id,null):null),saved=valid(candidate)?candidate:null;
    if(snapshotFetching.has(period.id))return snapshotFetching.get(period.id);
    if(period.archived===true||saved?.archived===true){
      if(cache.get(period.id)===saved&&saved?.archived===true)return saved;
      if(typeof bridge.readArchivedSnapshot!=='function')throw Error('Saved final archive is unavailable');
      const pending=Promise.resolve().then(()=>bridge.readArchivedSnapshot(period.id)).then(archived=>{
        // An ended catalog period is not evidence that its saved board is final.
        if(!current())throw Error('Event snapshot context changed');
        if(!valid(archived))throw Error('Invalid saved archive snapshot');
        const final={...archived,_eventSnapshotEpoch:epoch,fetchedAt:now(),saved:false};
        cache.set(period.id,final);cacheWrite(STORE+'-'+period.id,final);
        return final;
      }).finally(()=>snapshotFetching.delete(period.id));
      snapshotFetching.set(period.id,pending);
      return pending;
    }
    // Browser storage can belong to an older package. Read this package once before reusing it.
    if(!force&&saved&&!saved._eventRefreshNeeded&&cache.get(period.id)===saved)return saved;
    const attempt=snapshotAttempts.get(period.id);
    if(attempt&&now()<attempt.nextAt&&(!force||!bridge.snapshotOnly?.())){if(saved)return saved;if(attempt.error)throw attempt.error;}
    const state={nextAt:now()+60000,error:null};snapshotAttempts.set(period.id,state);
    if(snapshotAttempts.size>128)snapshotAttempts.delete(snapshotAttempts.keys().next().value);
    const confirmSchedulePeriod=value=>{
      const confirmed=value.period,index=(catalog.periods||[]).findIndex(item=>item.id===confirmed.id&&item.scheduleOnly===true&&item.trackId===confirmed.trackId&&item.kind===confirmed.kind);
      if(index<0)return;
      const enriched={...catalog.periods[index],...confirmed,scheduleOnly:false};
      knownPeriods.set(enriched.id,enriched);
      catalog={...catalog,periods:catalog.periods.map((item,i)=>i===index?enriched:item)};
      cacheWrite(STORE,catalog);catalogAt=now();catalogFreshUntil=eventCatalogFreshUntil(catalog.periods,catalogAt);
    };
    let pending;pending=(async()=>{
      try{const value=await bridge.readSnapshot(period.id,{refresh:force});if(!current())throw Error('Event snapshot context changed');if(!valid(value))throw Error('Invalid event snapshot');if(value._eventRefreshFailed){state.error=Error('Event refresh failed');state.nextAt=now()+120000;}confirmSchedulePeriod(value);const prior=cache.get(period.id)||saved;if(valid(prior)&&prior.updatedAt>value.updatedAt)return prior;
        if(account&&valid(prior)&&value.complete!==true&&[...prior.entries,...eventPendingRows(prior.pendingPlaybacks)].some(row=>row.accountId===account)&&![...value.entries,...eventPendingRows(value.pendingPlaybacks)].some(row=>row.accountId===account))return prior;const next={...retainEventSnapshotDates(value,prior,now()),_eventSnapshotEpoch:epoch,_eventRefreshNeeded:false,fetchedAt:now(),saved:false};cache.set(period.id,next);cacheWrite(STORE+'-'+period.id,next);return next;}
      catch(error){if(!current())throw error;state.error=error;state.nextAt=now()+120000;if(saved){const fallback={...saved,saved:true};cache.set(period.id,fallback);return fallback;}throw error;}
      finally{if(snapshotFetching.get(period.id)===pending)snapshotFetching.delete(period.id);}
    })();
    snapshotFetching.set(period.id,pending);
    return pending;
  }
  // A saved field governs display and ghost selection, never admission. The
  // server must match this exact driver, period and course before native Play.
  const competition=(()=>{
    const journal=STORE+'-competitive-v1',attempts=new Map();
    let launch=null;
    const visitor=()=>{
      const user=bridge.eventUser?.(),accountId=bridge.accountId(),visit=bridge.previewVisit?.();
      if(!user?.uid||!visit)return null;
      return {user,uid:user.uid,accountId,visit:visit.replaceAll(':','_'),epoch:bridge.normalEventSnapshotEpoch?.()};
    };
    const same=(a,b)=>!!a&&!!b&&a.uid===b.uid&&a.visit===b.visit&&a.user===b.user&&a.accountId===b.accountId&&a.epoch===b.epoch;
    const owns=session=>!!session&&session===launch?.session;
    const present=()=>!!launch&&eventIntent===launch.session&&sameDriver(launch.driver);
    const live=()=>present()&&sessions.current()===launch.session;
    const prefix=journal+'-v2';
    const storage={get length(){return localStorage.length;},key:i=>localStorage.key(i),getItem:k=>localStorage.getItem(k),
      setItem:(k,v)=>localStorage.setItem(k,v),removeItem:k=>localStorage.removeItem(k)};
    let outbox,retryPolicy;
    function policy(){return retryPolicy??=createEventSubmissionRetry({load:()=>read(prefix+'-retry',null),save:value=>{write(prefix+'-retry',value);return true;}});}
    function delivery(){return outbox??=timedDelivery573({
      ...timedDelivery573.localStorage({storage,prefix}),
      locks:navigator.locks,
      canDispatch:()=>bridge.eventDispatchReady?.()===true,
      read:()=>({...visitor(),admission:ticket?.()}),
      call:(path,init)=>bridge.eventRequest(path,init),
      retry:policy(),
      isPinned:row=>{
        const key=row.periodId+'_'+row.accountId,stored=read(BEST,null);
        if(!stored||typeof stored!=='object'||Array.isArray(stored))return true;
        return [stored[key],bestRecords[key]].some(pb=>pb&&(!pb.attemptId||pb.attemptId===row.attemptId));
      }
    });}
    const notice=state=>({
      queued:'Saved locally. Not submitted.',pending_receipt:'Saved locally. Submission not confirmed.',
      waiting:'Submitted. Replay verification pending.',verified:'Replay verified.',
      no_improvement:'No improvement. Previous result kept.',rejected:'Not accepted. Replay saved on this device.',
      mismatch:'Verification failed. Replay saved on this device.',expired:'Submission expired.',
      unavailable_final:'Verification unavailable.',storage_error:'Event storage full. Check your local replay.',
      invalid_local:'Not submitted. Entry or finish could not be confirmed.'
    })[state]||'Submission not confirmed.';
    const background=state=>['queued','pending_receipt','waiting','verified','no_improvement'].includes(state);
    function remember(row){
      const key=row.periodId+'_'+row.accountId;
      if(row.receipt&&bestRecords[key]?.attemptId===row.attemptId)ownReceipts.set(key,row.receipt);
    }
    const intents=timedJournal(storage,globalThis.indexedDB,journal+'-intent-v1');
    const waiting=new Map(),setupWaits=new Set(),saving=new Map(),entryIssues=new Map();
    let nextWake=0,wake,ticket=null;
    function schedule(delay){
      const at=now()+delay;
      if(nextWake&&nextWake<=at)return;
      clearTimeout(wake);nextWake=at;
      wake=setTimeout(()=>{nextWake=0;void resume();},delay);
    }
    const retryDelay=60000;
    function updateFinish(item,text){
      const finish=latestFinish;
      if(finish?.attemptId!==item.row.attemptId||!present())return;
      finish.delivery=text;
    }
    async function dispatch(item,view){
      const r=item.row;
      const visit=bridge.previewVisit(),epoch=bridge.normalEventSnapshotEpoch();
      let reentryOwner=null;
      const current=()=>intents.current(item)&&r.accountId===bridge.accountId()&&
        (!reentryOwner||same(reentryOwner,visitor()))&&
        bridge.previewVisit()===visit&&bridge.normalEventSnapshotEpoch()===epoch&&
        bridge.eventTabMatches?.(r.accountId)!==false&&now()>=r.finishedAt&&now()<r.endsAt+86400000&&
        (!r.uid||!bridge.eventUser?.()||bridge.eventUser().uid===r.uid);
      if(!current())return;
      if(!await intents.valid(item)){
        waiting.set(r.attemptId,Infinity);
        updateFinish(item,'Replay storage changed. Not submitted.');
        return;
      }
      if(!current())return;
      // Waiting for an existing lease is not another failed submission.
      const retry=(due=Math.max(now()+retryDelay,policy().dueAt(r)))=>{
        waiting.set(r.attemptId,due);
        schedule(Math.max(1,due-now()));
      };

      if(!bridge.eventDispatchReady?.()||!navigator.locks?.request){
        updateFinish(item,'Queued on this device. Must reach the server before the event ends.');
        retry();return;
      }
      const reason=text=>{
        updateFinish(item,text);
        // Entry can be refused before a POST exists. Only the exact attempt's
        // board may display that decision, whether Back was early or late.
        if(!context.refused||!current())return;
        // Offline runs can drain fastest first. A slower refusal must not
        // erase the explanation for the PB shown on the board.
        entryIssues.set(r.attemptId,{visit,epoch,mac:JSON.stringify(item.mac),text});
        if(receiptTarget?.id===r.attemptId)receiptTarget.paint(text);
      };
      const context={period:{...r,id:r.periodId},accountId:r.accountId,notify:reason,
        get board(){return current()&&receiptTarget?.id===r.attemptId?receiptTarget.board():null;},
        onReady:()=>{waiting.delete(r.attemptId);schedule(0);}};
      const box=delivery();
      function existing(){
        return box.list().find(a=>a.attemptId===r.attemptId&&a.accountId===r.accountId&&
          a.periodId===r.periodId&&a.trackId===r.trackId&&a.timeMs===r.timeMs);
      }
      function settle(response,posted=false){
        if(!current())return;
        const received=response?.attemptId===r.attemptId?response:existing();
        if(!received){retry();return;}
        const unresolved=['queued','pending_receipt'].includes(received.state);
        const text=received.state==='queued'&&now()>=r.endsAt?'Event closed. Not submitted.':notice(received.state);
        remember(received);
        entryIssues.delete(r.attemptId);
        updateFinish(item,text);
        // An automatic retry may finish after the board opened. Only repaint
        // the view that asked about this exact attempt and is still current.
        const quiet=background(received.state)&&now()<r.endsAt;
        if(receiptTarget?.id===r.attemptId)receiptTarget.paint(text,quiet);
        else if(!receiptTarget&&view?.board?.isConnected&&view.period.id===r.periodId)status(view,text,quiet);
        if(!unresolved){
          intents.remove(item);waiting.delete(r.attemptId);setupWaits.delete(r.attemptId);
        }else if(posted&&received.state==='pending_receipt'){
          // First receipt check follows the POST lease, not the duration of the lost response.
          retry(Math.max(now(),policy().dueAt(r)));
        }else if(received.state==='pending_receipt'||now()<r.endsAt)retry();
        else waiting.set(r.attemptId,Infinity);
      }
      if(!visitor()&&bridge.prepareEventUser){
        try{await bridge.prepareEventUser(r.accountId);}catch{
          // A new attempt may need explicit setup below. Never create an
          // account just to check a past receipt.
        }
        if(!current())return;
      }
      const prior=visitor()&&existing();
      if(prior&&prior.state!=='queued'){
        const viewer=visitor();
        const sameOwner=()=>current()&&same(viewer,visitor());
        let missing=false;
        const receipt=prior.state==='pending_receipt'?
          await box.reconcile(item,intents.valid,sameOwner,()=>{missing=true;}):prior;
        if(!sameOwner())return;
        // Preserve normal pacing unless that delay would miss the cutoff.
        if(!missing||now()+retryDelay<r.endsAt){settle(receipt);return;}
        reentryOwner=viewer;
        // Still under the delivery lock. Verify the signed bytes again and
        // go through the usual deadline, cooldown, entry and admission checks.
        if(!await intents.valid(item)||!sameOwner())return;
      }
      if(now()>=r.endsAt){
        waiting.set(r.attemptId,Infinity);
        if(view?.board?.isConnected)status(view,'Event closed. No submission confirmed.');
        return;
      }
      const due=policy().dueAt(r);if(due>now()){retry(due);return;}
      setupWaits.delete(r.attemptId);
      const approval=await confirm(context,()=>current()&&now()<r.endsAt);
      if(!current())return;
      if(!approval){
        if(context.needsIdentity)setupWaits.add(r.attemptId);
        if(context.identityAction?.isConnected||context.refused){
          waiting.set(r.attemptId,Infinity);
          return;
        }
        retry();return;
      }
      const {viewer,permit}=approval;
      const valid=()=>current()&&permit.current()&&same(viewer,visitor());
      if(!valid())return;
      // Only authenticated, matching entry data can grant a submission.
      ticket=()=>valid()?{...permit.data,visit:viewer.visit,uid:viewer.uid,confirmed:true}:null;
      try{
        const box=delivery();
        const match=await box.accept(item,intents.valid,valid);
        if(!match||!valid()){retry();return;}
        await settle(match.state==='queued'?await box.deliver(r.attemptId):match,match.state==='queued');
      }finally{ticket=null;}
    }
    // Use the saved PB only as a hint. Never jump a receipt, retry or different field.
    function leadingPB(items,first,viewer){
      const a=first.row,at=now();
      if(!viewer||!a.uid||viewer.uid!==a.uid||viewer.accountId!==a.accountId||
         at<a.startsAt||at>=a.endsAt||!bridge.eventDispatchReady?.())return;
      const best=read(BEST,null)?.[a.periodId+'_'+a.accountId];
      if(!best||!(best.timeMs<a.timeMs))return;
      const start=items.indexOf(first),end=items.findIndex(i=>i.row.attemptId===best.attemptId);
      if(end<=start)return;
      const b=items[end].row;
      if(best.accountId!==a.accountId||best.periodId!==a.periodId||best.trackId!==a.trackId||
         best.timeMs!==b.timeMs||best.at!==b.finishedAt)return;
      const adapter=timedDelivery573.localStorage({storage,prefix});
      const scope=['accountId','uid','periodId','kind','trackId','startsAt','endsAt','engineDigest','verifierVersion','trackCodeHash'];
      for(let i=start;i<=end;i++){
        const row=items[i].row;
        if(!scope.every(k=>row[k]===a[k])||row.finishedAt>at||waiting.get(row.attemptId)>at||!intents.current(items[i]))return;
        // A PB previously sent ahead of this fresh prefix needs a GET, never a second POST.
        if(i===end&&adapter.receiptDue(row,at))return items[i];
        if(!policy().untriedAndDue(row)||!adapter.untouched(row,viewer.visit))return;
      }
      return items[end];
    }
    let drain,receiptTarget,storageIssue,lastSaveId;
    async function resume(view){
      if(drain){schedule(1000);return;}
      if(!bridge.snapshotOnly?.()||document.hidden)return;
      const id=bridge.accountId();
      if(!EVENT_RECORD_HASH.test(id)||bridge.eventTabMatches?.(id)===false)return;
      try{
        const items=intents.list(id).filter(({mac,row})=>mac&&row.endsAt+86400000>now()&&
          row.finishedAt<=now()&&(!row.uid||!bridge.eventUser?.()||bridge.eventUser().uid===row.uid));
        for(const [attempt,issue] of entryIssues){
          if(issue.visit!==bridge.previewVisit()||issue.epoch!==bridge.normalEventSnapshotEpoch()||
             !items.some(i=>i.row.attemptId===attempt&&i.row.endsAt>now()&&JSON.stringify(i.mac)===issue.mac))
            entryIssues.delete(attempt);
        }
        for(const attempt of setupWaits){
          if(!items.some(({row})=>row.attemptId===attempt&&row.endsAt>now()))setupWaits.delete(attempt);
        }
        let item=items.find(({row})=>!(waiting.get(row.attemptId)>now()));
        if(!item){
          const earliest=Math.min(...items.map(i=>waiting.get(i.row.attemptId)));
          if(Number.isFinite(earliest))schedule(Math.max(1,earliest-now()));
          return;
        }
        const action=()=>dispatch(item,view?.period?.id===item.row.periodId?view:null);
        drain=navigator.locks?.request?navigator.locks.request(journal+'-delivery',{ifAvailable:true},async lock=>{
          if(!lock){schedule(retryDelay);return;}
          if(items.length>1){
            const viewer=visitor();
            try{
              const pb=leadingPB(items,item,viewer);
              if(pb&&await intents.valid(item)&&await intents.valid(pb)&&leadingPB(items,item,viewer)===pb)item=pb;
            }catch{ /* Uncertain storage cannot grant priority. */ }
            if(viewer&&!same(viewer,visitor()))return;
          }
          return action();
        }):action();
        try{await drain;}finally{
          drain=null;
          // A visit can retire during either token request. Never strand its saved finish.
          if(intents.current(item)&&!(waiting.get(item.row.attemptId)>now()))schedule(retryDelay);
        }
        if(items.length>1)schedule(2000);
      }catch{schedule(retryDelay);}
    }
    window.addEventListener?.('online',()=>{
      for(const [id,at] of waiting)if(Number.isFinite(at))waiting.delete(id);
      schedule(0);
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(0);});
    function status(view,text,quiet=false){
      view?.notify?.(text);
      void view?.practice?.reconcile?.();
      if(!view?.board?.isConnected)return;
      if(view.notify)return;
      // Background delivery never replaces the board heading with a progress message.
      // An older PB receipt must not hide a later failed save. The live race
      // view owns an inline message; the saved board owns the compact heading.
      const detail=view.storageIssue||(quiet?'':text);
      if(view.resultCurrent){
        if(!view.resultCurrent())return;
        view.entryMessage=detail;
        const inline=view.board.querySelector('.sq-event-inline-status');
        if(inline)inline.textContent=detail;
        return;
      }
      view.entryMessage=detail||'Event leaderboard';
      const label=view.board.querySelector('h3');
      if(label)label.textContent=eventName(view.period.kind)+' | '+view.entryMessage;
    }
    function offerIdentity(view,current,error,fallback){
      if(!current())return;
      const action=bridge.eventProfileAction?.(view.accountId,error);
      if(action==='setup'||action==='recover')view.needsIdentity=true;
      status(view,action==='setup'?'Set up this racer to enter timed events.':
        action==='recover'?'Use your original browser or a sign-in recovery file.':
        bridge.eventEntryBlocker?.(error)||fallback);
      view.identityAction?.remove();
      if(!action||!view.board?.isConnected)return;
      const label=view.board.querySelector('h3');
      if(!label)return;
      view.board.querySelector('.sq-event-identity')?.remove();
      const button=document.createElement(action==='official'?'a':'button');
      button.className='button sq-event-identity';
      view.identityAction=button;
      label.after(button);
      if(action==='official'){
        button.href='https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/';
        button.target='_blank';button.rel='noopener noreferrer';
        button.textContent='Open official Ranked';
        return;
      }
      button.type='button';
      button.textContent=action==='recover'?'Restore cloud sign-in':'Set up Ranked';
      const expected=bridge.eventUser?.()||null;
      button.onclick=async()=>{
        const active=()=>current()&&view.board?.isConnected&&button.isConnected&&button===view.identityAction&&
          !view.interim?.playing&&!dialog&&bridge.eventTabMatches?.(view.accountId)!==false;
        if(!active()||view.settingUp||view.practice?.busy)return;
        if(action==='recover'){
          bridge.restoreEventProfile(label,active,()=>button.isConnected&&button===view.identityAction);
          return;
        }
        button.disabled=true;view.settingUp=true;
        status(view,'Setting up your racer...');
        try{
          await bridge.setupEventProfile(view.accountId,active,expected,async user=>{
            const token=await user.getIdToken();
            if(!token||!active()||bridge.eventUser()!==user)throw Error('Entry changed');
            const params=new URLSearchParams({accountId:view.accountId,trackId:view.period.trackId});
            const response=await bridge.eventRequest('/v1/events/'+view.period.id+'/entry?'+params,{
              method:'GET',headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
            const code=(await response.json().catch(()=>null))?.error;
            if(response.status!==403||code!=='event_profile_setup_required')
              throw Object.assign(Error('Retry entry'),{code});
            return true;
          });
          if(!active())return;
          button.remove();
          if(view.onReady){view.onReady();return;}
          status(view,'Profile ready. Press Play to enter.');
          view.root.querySelector('.side-panel button.play')?.focus({preventScroll:true});
        }catch(cause){
          if(active())offerIdentity(view,current,cause,'Setup unavailable. Check connection and retry Play.');
        }finally{view.settingUp=false;}
      };
    }
    async function confirm(view,current){
      const p=view.period;
      if(!current()||view.settingUp)return null;
      view.identityAction?.remove();
      if(bridge.eventEntryBlocker?.()){
        offerIdentity(view,current,null,'Entry unavailable.');return null;
      }
      if(bridge.eventTabMatches?.(view.accountId)===false){
        status(view,'Racer changed in another tab. Reload before entering.');return null;
      }
      if(!EVENT_RECORD_HASH.test(view.accountId)){
        status(view,'Choose a Ranked profile to enter.');return null;
      }
      if(bridge.prepareEventUser){
        status(view,'Checking profile...');
        try{await bridge.prepareEventUser(view.accountId);}
        catch(error){
          offerIdentity(view,current,error,'Profile unavailable. Reconnect and retry Play.');
          return null;
        }
      }
      if(!current())return null;
      const viewer=visitor();
      if(!current()||!viewer||viewer.accountId!==view.accountId||!bridge.eventRequest){
        status(view,!viewer?'Ranked identity unavailable. Reconnect and try Play again.':'Profile changed. Reopen this event.');return null;
      }
      try{
        if(!navigator.locks?.request)throw Error('Cannot coordinate delivery');
        delivery().list();
      }catch{status(view,'Entry needs local storage and browser locks.');return null;}
      const readView=()=>({
        ...visitor(),periodId:p.id,kind:p.kind,trackId:p.trackId,startsAt:p.startsAt,endsAt:p.endsAt,
        explicitPractice:false,engineDigest:'7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1',
        verifierVersion:'polytrack-native-bounded-v1',
        trackCodeHash:p.kind==='kodub'?bridge.kodubCodeHash?.(p):undefined
      });
      const guard=()=>current()&&same(viewer,visitor())&&!dialog&&!document.hidden;
      let denial,reason='Entry not confirmed. Check connection and retry Play.';
      const check=timedEligibility573({read:readView,now,monotonic:()=>performance.now(),
        request:async(url,options)=>{
          if(!guard())throw Error('Event changed');
          const response=await bridge.eventRequest(url,options);
          if(response.status===200){reason='Event details changed or clock out of sync. Reopen Events.';return response;}
          const code=(await response.json().catch(()=>null))?.error;
          if(response.status===403&&['event_profile_setup_required','profile_not_owned','event_account_not_owned'].includes(code))denial={code};
          view.refused=['event_closed','event_archived','profile_not_owned','event_account_not_owned','one_account_per_period','event_track_mismatch'].includes(code);
          reason=({
            profile_not_owned:'This profile is not linked to the current account.',
            event_account_not_owned:'Event profile belongs to a different account.',
            one_account_per_period:'Use the profile that entered this event.',
            event_track_mismatch:'Course changed. Reopen Events.',
            event_closed:'This event is not open.',
            event_archived:'This event has ended.',
            event_capacity:'Event queue full. Try Play later.',
            event_queue_unavailable:'Event queue unavailable. Try Play later.'
          })[code]|| (response.status===401?'Session expired. Reconnect your profile.':reason);
          return response;
        }});
      const permit=await check();
      if(!guard())return null;
      if(!permit?.current()){
        if(denial)offerIdentity(view,current,denial,reason);
        else status(view,reason);
        return null;
      }
      try{
        const currentEntry=()=>guard()&&permit.current();
        if(!delivery().list().some(row=>row.attemptId===p.attemptId)&&!delivery().hasRoom()&&!await delivery().recoverRoom(permit.data.serverTime,currentEntry)){
          if(guard())status(view,'Event storage full. Waiting for earlier results. Try again later.');
          return null;
        }
        if(!currentEntry())return null;
      }catch{
        if(guard())status(view,'Event storage unavailable. Check device storage before entering.');
        return null;
      }
      return {viewer,permit};
    }
    function authorize(view,current){
      const p=view.period,id=view.accountId;
      if(!current()||view.settingUp||dialog||document.hidden)return null;
      if(bridge.eventLaunchAllowed?.()!==true){
        offerIdentity(view,current,null,'Open the official Ranked game to enter.');return null;
      }
      if(!EVENT_RECORD_HASH.test(id)||bridge.eventTabMatches?.(id)===false){
        status(view,'Select your racer again. The active profile changed.');return null;
      }
      const driver={accountId:id,user:bridge.eventUser?.()||null,visit:bridge.previewVisit(),
        epoch:bridge.normalEventSnapshotEpoch(),uid:bridge.eventOwner?.(id)||bridge.eventUser?.()?.uid||''};
      const course=Object.freeze({accountId:id,periodId:p.id,kind:p.kind,trackId:p.trackId,startsAt:p.startsAt,endsAt:p.endsAt,
        engineDigest:'7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1',verifierVersion:'polytrack-native-bounded-v1',
        trackCodeHash:p.kind==='kodub'?bridge.kodubCodeHash?.(p):undefined});
      if(p.enabled===false||p.archived||p.historyOnly||!['daily','weekly','kodub'].includes(p.kind)||
         p.kind==='kodub'&&!EVENT_RECORD_HASH.test(course.trackCodeHash)){
        status(view,'Event changed. Reopen Events.');return null;
      }
      const active=()=>sameDriver(driver)&&now()>=p.startsAt&&now()<p.endsAt;
      return active()?{driver,course,current:active}:null;
    }
    function sameDriver(driver){
      const user=bridge.eventUser?.()||null;
      return !!driver&&bridge.accountId()===driver.accountId&&bridge.eventTabMatches?.(driver.accountId)!==false&&
        bridge.previewVisit()===driver.visit&&bridge.normalEventSnapshotEpoch()===driver.epoch&&
        (!driver.user||user===driver.user);
    }
    function attachEntry(entry,approval,roster){
      if(!approval?.current()||sessions.current()!==entry||approval.course.periodId!==entry.periodId||
         approval.course.trackId!==entry.trackId||approval.course.accountId!==entry.accountId)throw Error('Entry changed');
      launch={session:entry,...approval,roster};eventIntent=entry;latestFinish=null;
    }
    // This capability is for native recording, not permission to upload.
    function claim(entry){
      const expected=launch;
      return ()=>{
        if(!expected||expected!==launch||!owns(entry)||!live())throw Error('Entry changed');
        expected.started=true;
        return ()=>{
          if(expected===launch&&live())return true;
          message('Event ended or racer changed. Reopen Events.');
          return false;
        };
      };
    }
    function cancel(session){
      if(owns(session)&&!launch.started)launch=null;
    }
    function race(view,current,approval,ghosts){
      if(!approval?.current()||!current())throw Error('Event entry changed');
      const {period,accountId,root}=view,play=root.querySelector('.side-panel button.play');
      if(!play||play.disabled||ghosts.length>10||ghosts.filter(g=>g.isSelf).length>1)throw Error('Invalid race selection');
      const roster={ownGhost:ghosts.find(g=>g.isSelf)||null,opponents:ghosts.filter(g=>!g.isSelf)};
      ensureCapture();
      if(!capture)throw Error('Event recording unavailable');
      const entry=sessions.enter({...period,scheduleOnly:false},accountId);
      const previous=archiveIntent;
      attachEntry(entry,approval,roster);archiveIntent=null;
      const valid=()=>launch?.session===entry&&live();
      try{
        bridge.startEventRace({...entry,...roster,claimTimed:claim(entry)},()=>{
          if(!valid()||!root.isConnected||!approval.current())throw Error('Event changed');
          let dispatched=false;const seen=()=>{dispatched=true;};
          play.addEventListener('click',seen,{once:true,capture:true});
          nativePlayPermit=true;
          try{play.click();}finally{nativePlayPermit=false;play.removeEventListener('click',seen,true);}
          if(!dispatched)throw Error('Event click did not reach Play');
          document.body.classList.add('sq-event-active');
        },valid);
      }catch(error){
        if(launch?.session===entry){
          launch=null;sessions.leave();eventIntent=null;
          if(root.isConnected)archiveIntent=previous;
        }
        throw error;
      }
    }
    function bind(context){
      if(!launch?.started||launch.session!==eventIntent)return;
      if(attempts.size>32)attempts.delete(attempts.keys().next().value);
      if(!attempts.has(context.raceId))attempts.set(context.raceId,{session:launch.session,startedAt:now(),
        bound:live()&&context.localPlayer!==false&&!context.archived&&!context.practice&&!context.__ptSavedPractice566&&
          context.trackId===launch.session.trackId&&context.accountId===launch.session.accountId});
    }
    function keepLocal(run,session,text,source=latestFinish){
      // No attempt ID or delivery capability: this can never enter a live queue.
      const copy={...run,periodId:session.periodId,endsAt:session.endsAt,finishedAt:now()};
      let saved=false;
      try{
        const key=journal+'-unsent-'+crypto.randomUUID(),raw=JSON.stringify(copy);
        localStorage.setItem(key,raw);saved=localStorage.getItem(key)===raw;
      }catch{}
      const delivery=text+(saved?' Replay saved locally.':' Local replay storage failed.');
      if(source===latestFinish&&present()&&owns(session)){
        latestFinish={...copy,localOnly:true,delivery};
        // An ineligible finish has no attempt or receipt to restore from.
        storageIssue={driver:launch.driver,periodId:session.periodId,trackId:session.trackId,
          raceId:run.raceId,text:'Last run: '+text};
      }
      return delivery;
    }
    function finish(run,car){
      if(!attempts.has(run.raceId))return false;
      const record=attempts.get(run.raceId);
      if(!record)return true;
      attempts.set(run.raceId,null);
      const {session,bound,startedAt}=record;
      if(run.trackId!==session.trackId||run.accountId!==session.accountId)return true;
      if(!bound||!owns(session)||!live()){
        keepLocal(run,session,now()>=session.endsAt?'Event closed. Not submitted.':'Entry changed. Not submitted.');
        return true;
      }
      const at=now();
      if(!Number.isSafeInteger(run.frames)||run.frames!==run.timeMs||run.frames<=0||run.frames>300000||
         typeof run.replay!=='string'||!run.replay||run.replay.length>65536||!/^[\w-]+$/.test(run.replay)||
         typeof run.carStyle!=='string'||run.carStyle.length>256||at<startedAt||at>=session.endsAt){
        keepLocal(run,session,'Event finish unavailable. Not submitted.');return true;
      }
      const row={...launch.course,uid:launch.driver.uid,raceId:run.raceId,attemptId:crypto.randomUUID(),startedAt,
        finishedAt:at,timeMs:run.timeMs,frames:run.frames,carStyle:run.carStyle,replay:run.replay};
      const eventRun={...run,periodId:row.periodId,attemptId:row.attemptId,endsAt:session.endsAt,finishedAt:at};
      const finish=latestFinish={...eventRun,delivery:'Saving replay...'};
      if(row.uid&&bridge.eventUser?.()&&bridge.eventUser().uid!==row.uid){
        keepLocal(run,session,'Restore the original profile. Not submitted.');return true;
      }
      const key=row.periodId+'_'+row.accountId,driver=launch.driver;
      const pending={driver,periodId:row.periodId,trackId:row.trackId};
      lastSaveId=row.attemptId;
      saving.set(row.attemptId,pending);
      const latest=()=>lastSaveId===row.attemptId&&sameDriver(driver);
      const ownsBest=()=>sameDriver(driver)&&bestRecords[key]?.attemptId===row.attemptId&&
        bestRecords[key].trackId===row.trackId&&bestRecords[key].timeMs===row.timeMs;
      void intents.save(row).then(item=>{
        if(latest()&&storageIssue?.periodId===row.periodId&&storageIssue.trackId===row.trackId&&
           sameDriver(storageIssue.driver))storageIssue=null;
        updateFinish(item,notice('queued'));
        schedule(0);
      },()=>{
        if(!ownsBest()&&!latest())return;
        const text=keepLocal(run,session,'Could not queue this run.',finish);
        storageIssue={driver,periodId:row.periodId,trackId:row.trackId,attemptId:row.attemptId,
          text:(ownsBest()?'':'Last run: ')+'Not submitted. '+text+' Check browser storage and race again.'};
        if(latest())pending.warn?.();
      }).finally(()=>{
        saving.delete(row.attemptId);
        if(ownsBest())pending.refresh?.();
      });
      bestRecords=read(BEST,bestRecords);
      if(!bestRecords[key]||bestRecords[key].timeMs>run.timeMs){
        invalidateReceipt(key);
        const at=eventRun.finishedAt;
        bestRecords[key]={periodId:row.periodId,accountId:row.accountId,attemptId:row.attemptId,trackId:run.trackId,timeMs:run.timeMs,carStyle:run.carStyle,at};
        cacheWrite(BEST,bestRecords);
        retainEventReplay(eventRun,at,car);
      }
      return true;
    }
    function restore(view,current,alreadyScheduled=false){
      receiptTarget=null;
      if(bridge.eventTabMatches?.(view.accountId)===false)return;
      const shown=bestRecords[view.period.id+'_'+view.accountId];
      view.storageIssue=null;
      const warn=()=>{
        if(!storageIssue||!sameDriver(storageIssue.driver)||storageIssue.driver.accountId!==view.accountId||
           storageIssue.periodId!==view.period.id||storageIssue.trackId!==view.period.trackId||
           !(current()||storageIssue.raceId&&view.resultCurrent?.())||!view.board?.isConnected||view.practice?.busy)return;
        if(storageIssue.raceId?storageIssue.raceId!==latestFinish?.raceId:
           storageIssue.attemptId!==shown?.attemptId&&storageIssue.attemptId!==lastSaveId)return;
        view.storageIssue=storageIssue.text;storageIssue=null;
        status(view,view.storageIssue);
      };
      warn();
      if(!current())return;
      // A failed slower attempt must not replace, or be hidden by, a prior PB.
      const last=saving.get(lastSaveId);
      if(last&&lastSaveId!==shown?.attemptId&&last.periodId===view.period.id&&
         last.trackId===view.period.trackId&&sameDriver(last.driver))last.warn=warn;
      // Back can beat the device signature. Re-resolve this exact preview
      // when the write settles. Never send an unsigned journal entry.
      const pending=saving.get(shown?.attemptId);
      if(pending&&sameDriver(pending.driver)&&shown.trackId===view.period.trackId){
        pending.refresh=()=>{
          if(current()&&!view.practice?.busy&&view.board?.isConnected)restore(view,current,true);
        };
        return;
      }
      try{
        const items=intents.list(view.accountId).filter(i=>i.row.periodId===view.period.id&&i.mac&&i.row.trackId===view.period.trackId);
        const queued=items.find(i=>i.row.attemptId===shown?.attemptId&&i.row.timeMs===shown.timeMs);
        if(!queued&&items.length)void resume();
        if(queued&&queued.row.trackId===view.period.trackId){
          const account=view.accountId,visit=bridge.previewVisit(),epoch=bridge.normalEventSnapshotEpoch();
          const active=()=>visit===bridge.previewVisit()&&epoch===bridge.normalEventSnapshotEpoch()&&
            account===bridge.accountId()&&current()&&!view.practice?.busy;
          receiptTarget={
            id:queued.row.attemptId,
            board:()=>active()&&view.board?.isConnected?view.board:null,
            paint:(text,quiet)=>{if(active()&&(!view.board||view.board.isConnected))status(view,text,quiet);}
          };
          if(now()>=queued.row.endsAt){status(view,'Event closed. Checking any earlier submission.');void resume(view);return;}
          const issue=entryIssues.get(queued.row.attemptId);
          if(issue&&issue.visit===visit&&issue.epoch===epoch&&issue.mac===JSON.stringify(queued.mac)&&active())
            status(view,issue.text);
          else status(view,'Queued on this device. Not confirmed.',true);
          if(setupWaits.delete(queued.row.attemptId))waiting.delete(queued.row.attemptId);
          if(waiting.get(queued.row.attemptId)===Infinity)waiting.delete(queued.row.attemptId);
          if(!alreadyScheduled)void resume(view);
          return;
        }
      }catch{}
      const viewer=visitor();
      if(!viewer){
        const best=bestRecords[view.period.id+'_'+view.accountId];
        if(!best?.attemptId||view.restoring||!bridge.prepareEventUser)return;
        view.restoring=true;
        void bridge.prepareEventUser(view.accountId).then(()=>{
          if(current()&&visitor()&&!view.practice?.busy)restore(view,current);
        }).catch(()=>{});
        return;
      }
      if(viewer.accountId!==view.accountId)return;
      let row;
      try{
        const best=bestRecords[view.period.id+'_'+viewer.accountId];
        const available=delivery().list().filter(r=>r.periodId===view.period.id&&r.trackId===view.period.trackId);
        row=available.find(r=>r.attemptId===best?.attemptId&&r.timeMs===best.timeMs);
      }catch{return;}
      if(!row)return;
      remember(row);
      status(view,notice(row.state),background(row.state));
      if(row.state!=='pending_receipt'&&row.state!=='waiting')return;
      void outbox.check(row.attemptId).then(next=>{
        if(next?.attemptId===row.attemptId&&same(viewer,visitor())&&current()&&!view.practice?.busy){
          remember(next);status(view,notice(next.state),background(next.state));
        }
      });
    }
    function profileReady(){
      // The first drain can run before the native profile is restored. Recheck
      // the current tab and account in resume, including any existing backoff.
      schedule(0);
    }
    if(typeof window.addEventListener==='function')profileReady();
    return {authorize,attachEntry,race,bind,finish,restore,status,owns,present,live,claim,cancel,resume,profileReady,
      bound:id=>attempts.has(id),roster:session=>owns(session)&&live()?launch.roster:null};
  })();

  function updateEventRefreshControl(){
    const button=dialog?.querySelector('[data-event-refresh]');if(!button||!selected)return;
    if(bridge.snapshotOnly?.()){button.disabled=true;button.textContent='Snapshot standings';button.title='Standings update with the published snapshot.';return;}
    const remaining=Math.max(0,Math.ceil(((snapshotAttempts.get(selected.id)?.nextAt||0)-now())/1000));
    button.disabled=remaining>0;
    const label=remaining?'Refresh in '+remaining+'s':'Refresh standings';
    if(button.textContent!==label)button.textContent=label;
    button.title=remaining?'Standings are saved. A short cooldown prevents repeated cloud requests.':'Check for newer event standings';
  }
  function message(text){statusText=text;for(const status of document.querySelectorAll('.sq-event-status,.sq-event-inline-status'))if(status.textContent!==text)status.textContent=text;}
  async function flush(){
    if(bridge.snapshotOnly?.()||!hasPending||flushing||navigator.onLine===false)return;
    const accountId=bridge.accountId();
    flushing=true;
    const drain=async()=>{
      for(const run of read(QUEUE,[])){
        if(navigator.onLine===false||bridge.accountId()!==accountId)break;
        if(run.accountId!==accountId)continue;
        const queued=read(QUEUE,[]);if(!queued.some(row=>sameEventSubmission(row,run)))continue;
        if(now()>=run.endsAt){message('An offline event run missed the closing time. Your normal PB is unchanged.');write(QUEUE,queued.filter(row=>!sameEventSubmission(row,run)));continue;}
        if(!submissionRetry.reserve(run,queued))continue;
        try{await bridge.submit(run);}
        catch(error){submissionRetry.failed(run,error,read(QUEUE,[]));message('Event PB saved on this device. Cloud submission will retry after a cooldown.');break;}
        // Remove only these acknowledged bytes, never a faster PB queued while
        // submit was in flight. Retry-ledger cleanup cannot resurrect an upload.
        const remaining=read(QUEUE,[]).filter(row=>!sameEventSubmission(row,run));write(QUEUE,remaining);
        try{submissionRetry.acknowledged(run,remaining);}catch{/* Durable queue removal already records this acknowledgement. */}
        message('Event PB submitted. Waiting for replay verification.');const priorBoard=cache.get(run.periodId);if(priorBoard)cache.set(run.periodId,{...priorBoard,_eventRefreshNeeded:true});snapshotAttempts.delete(run.periodId);invalidateReceipt(run.periodId+'_'+run.accountId);
      }
    };
    try{
      if(navigator.locks?.request)await navigator.locks.request(STORE+'-submission',{ifAvailable:true},lock=>lock?drain():undefined);
      else await drain();
    }catch{message('Event PB remains on this device. Cloud retry state could not be saved.');
    }finally{hasPending=read(QUEUE,[]).length>0;flushing=false;}
  }
  function captured(run,car){
    const at=now(),intent=sessions.current()||eventIntent;
    if(archiveIntent){latestFinish=null;return;}
    if(bridge.snapshotOnly?.()){competition.finish(run,car);return;}
    latestFinish=null;
    const periods=[...(catalog.periods||[]),...(intent&&knownPeriods.has(intent.periodId)?[knownPeriods.get(intent.periodId)]:[])];
    const matches=matchingEventRuns(run,periods,bridge.accountId(),at);
    for(const eventRun of matches){
      const key=eventRun.periodId+'_'+eventRun.accountId,prior=bestRecords[key];
      if(intent?.periodId===eventRun.periodId)latestFinish={...eventRun,previousTimeMs:prior?.timeMs,previousPlacement:sourceBoundEventPlacement(cache.get(eventRun.periodId),periods.find(p=>p.id===eventRun.periodId),eventRun.accountId,prior?.timeMs,bridge.normalEventSnapshotEpoch?.()??0)};
      if(prior&&prior.timeMs<=eventRun.timeMs)continue;
      invalidateReceipt(key);
      write(QUEUE,keepEventBest(read(QUEUE,[]),eventRun));hasPending=true;
      bestRecords[key]={accountId:eventRun.accountId,periodId:eventRun.periodId,trackId:eventRun.trackId,
        timeMs:eventRun.timeMs,attemptId:eventRun.attemptId,carStyle:eventRun.carStyle,at};
      write(BEST,bestRecords);
      retainEventReplay(eventRun,at,car);
    }
    if(matches.length){tick({cachedOnly:true});void flush();}
  }
  function ensureCapture(){
    if(capture)return;
    const require=bridge.require();if(!require)throw Error('The game is still loading. Try again.');
    const binding=installNativeLocalBinding({require,onError:()=>{if(sessions.current())message('Event recording is not ready. Reopen this event and restart the race.');}});
    try{capture=installFinishCapture({Car:binding.Car,bindCar:car=>{if(car.__ptSavedPractice566===true)return null;const context=binding.bindCar(car);if(context){latestFinish=null;if(sessions.bind(context))competition.bind(context);}return context;},shouldCapture:context=>context.accountId===bridge.accountId()&&(competition.bound(context.raceId)||(!bridge.snapshotOnly?.()&&activePeriods().some(period=>period.trackId===context.trackId))),validateFinish:binding.validateFinish,onFinish:captured,onError:()=>message('Event recording could not be captured. Your normal PB still saves.')});}
    catch(error){binding.stop();throw error;}
  }
  let pendingPreview=null;
  let previewNotice=null;
  function clearPreviewNotice(){
    previewNotice?.remove();previewNotice=null;
  }
  function previewFailure(text='Saved event standings unavailable. Reopen Events to check again.'){
    if(dialog){message(text);return false;}
    clearPreviewNotice();
    if(typeof bridge.showRankedTrackNavigationError==='function'){
      try{
        bridge.showRankedTrackNavigationError(text);
        previewNotice=document.getElementById('rankedTrackNavigationError');
        if(!previewNotice||previewNotice.getClientRects().length)return false;
        // The track selection menu may be hidden behind a mounted preview.
        clearPreviewNotice();
      }catch{}
    }
    const notice=previewNotice=document.createElement('div'),closeButton=document.createElement('button');
    notice.className='overall-empty compact sq-preview-error';notice.setAttribute('role','alert');
    notice.style.cssText='position:fixed;z-index:2147483647;left:50%;bottom:12px;transform:translateX(-50%);max-width:90vw;padding:12px;background:#17264e;color:white;pointer-events:auto';
    notice.textContent=text;
    closeButton.type='button';closeButton.className='button';closeButton.textContent='Close';
    closeButton.onclick=()=>{if(previewNotice===notice)clearPreviewNotice();};
    notice.append(closeButton);document.body.append(notice);
    return false;
  }
  const interimKeys=['id','kind','trackId','startsAt','endsAt','maxRp','entrantLimit'];
  // Guest IDs bind the lifetime of a read-only visit, never a run or an award.
  const previewViewer=id=>typeof id==='string'&&(EVENT_RECORD_HASH.test(id)||/^guest-[a-zA-Z0-9_.:-]{1,122}$/.test(id));
  // A missing package reader must not turn a snapshot schedule into a race.
  // Older live-service clients have neither a package reader nor snapshot mode.
  const interimFor=p=>p?.scheduleOnly===true&&
    ['weekly','daily','kodub'].includes(p.kind)&&p.archived!==true&&!p.historyOnly&&
    (typeof bridge.readInterimEvent==='function'||bridge.snapshotOnly?.()===true);
  // The native selection can arrive between the first catalog and its
  // deferred enrichment. Reproject the already-loaded schedule, never the
  // tile or a local PB. A conflict must go through the ordinary refresh.
  async function joinWeeklySchedule(current,retry=false){
    if(!current()||bridge.snapshotOnly?.()!==true||!bridge.readInterimEvent||!bridge.readWeeklyCatalog)return;
    const selection=bridge.normalKodubPeriod?.(),prior=catalog;
    if(selection?.kind!=='kodub'||!interimFor(selection)||now()<selection.startsAt||now()>=selection.endsAt||
       prior.periods.some(p=>p.id===selection.id||p.kind==='kodub'&&p.startsAt<=now()&&p.endsAt>now()))return;
    const epoch=bridge.normalEventSnapshotEpoch?.(),visit=bridge.previewVisit?.(),viewer=bridge.accountId();
    let refreshed;
    try{refreshed=await bridge.readWeeklyCatalog(retry);}catch{return;}
    if(!current()||catalog!==prior||bridge.snapshotOnly?.()!==true||bridge.normalEventSnapshotEpoch?.()!==epoch||
       bridge.previewVisit?.()!==visit||bridge.accountId()!==viewer||!Array.isArray(refreshed?.periods))return;
    const live=bridge.normalKodubPeriod?.();
    const rows=refreshed.periods.filter(p=>p.id===selection.id||p.kind==='kodub'&&p.startsAt<=now()&&p.endsAt>now());
    if(rows.length!==1||!interimFor(rows[0])||rows[0].enabled===false||now()>=selection.endsAt||
       !interimKeys.every(k=>selection[k]===live?.[k]&&selection[k]===rows[0][k]))return;
    catalog={...prior,periods:[...prior.periods,rows[0]]};
  }
  async function openFeaturedKodub(period,isCurrent){
    if(dialog||period?.kind!=='kodub'||typeof isCurrent!=='function'||!interimKeys.every(k=>Object.hasOwn(period,k)))return false;
    const assignment={...period},viewer=bridge.accountId(),epoch=bridge.normalEventSnapshotEpoch?.(),source=bridge.readInterimEvent;
    let cancelled=false;
    const current=()=>{
      if(cancelled)return false;
      try{
        cancelled=isCurrent()!==true||viewer!==bridge.accountId()||epoch!==bridge.normalEventSnapshotEpoch?.()||
          source!==bridge.readInterimEvent||bridge.snapshotOnly?.()!==true||
          now()<assignment.startsAt||now()>=assignment.endsAt;
      }catch{cancelled=true;}
      return !cancelled;
    };
    if(!previewViewer(viewer)||!Number.isSafeInteger(epoch)||epoch<0||
       !Number.isSafeInteger(assignment.startsAt)||!Number.isSafeInteger(assignment.endsAt)||!current())return false;
    const token=++requestId,attempt=++entryRequest;
    pendingPreview=attempt;
    try{
      await loadCatalog(false,true);
      await joinWeeklySchedule(()=>!dialog&&requestId===token&&entryRequest===attempt&&current(),true);
      if(dialog||requestId!==token||entryRequest!==attempt||!current())return false;
      // The tile describes a selection, not proof. Read only the catalog object.
      const matches=catalog.periods.filter(p=>interimFor(p)&&p.enabled!==false&&interimKeys.every(k=>p[k]===assignment[k]));
      if(matches.length!==1)return false;
      return (await openInterim(matches[0],current))===true;
    }catch{return false;}
    finally{if(pendingPreview===attempt)pendingPreview=null;}
  }
  async function openInterim(period,featuredCurrent=null,previewOnly=false){
    clearPreviewNotice();
    // The featured tile already reports its own failures.
    const unavailable=text=>featuredCurrent?false:previewFailure(text);
    const viewer=bridge.accountId(),epoch=bridge.normalEventSnapshotEpoch?.(),source=bridge.readInterimEvent;
    const original={...period},visit=bridge.previewVisit?.();
    const eligible=()=>{
      if(bridge.previewVisit?.()!==visit||featuredCurrent&&!featuredCurrent())return false;
      if(!previewViewer(viewer)||!Number.isSafeInteger(epoch)||epoch<0||
         !original.id||typeof original.trackId!=='string'||!EVENT_RECORD_HASH.test(original.trackId)||
         !Number.isSafeInteger(original.startsAt)||!Number.isSafeInteger(original.endsAt)||
         bridge.accountId()!==viewer||bridge.normalEventSnapshotEpoch?.()!==epoch||bridge.readInterimEvent!==source||
         bridge.snapshotOnly?.()!==true||!interimFor(period)||period.enabled===false||
         now()<original.startsAt||now()>=original.endsAt||snapshotFetching.has(original.id))return false;
      const live=(catalog.periods||[]).filter(p=>p?.id===original.id);
      return live.length===1&&interimFor(live[0])&&live[0].enabled!==false&&
        interimKeys.every(k=>original[k]===live[0][k]&&period[k]===original[k]);
    };
    const hasBoard=()=>{
      const saved=cache.get(original.id);
      return saved&&(saved._eventSnapshotEpoch===undefined||saved._eventSnapshotEpoch===epoch);
    };
    if(!eligible())return unavailable('Event selection changed. Reopen Events to check again.');
    if(hasBoard())return unavailable();
    // Keep the originating screen (including a null dialog) until the handoff.
    const owner=dialog,token=++requestId,attempt=++entryRequest;
    const wanted=()=>dialog===owner&&requestId===token&&entryRequest===attempt&&bridge.accountId()===viewer;
    if(owner&&!featuredCurrent)message('Checking saved event standings...');
    let result=null;
    if(!owner)pendingPreview=attempt;

    let deadline;
    try{
      // A snapshot proves standings, not driving rights. Only the exact
      // shipped rotation / current weekly assignment can open without it.
      const lookup=typeof source==='function'?source(period,()=>wanted()&&eligible()&&!hasBoard()):null;
      result=await Promise.race([lookup,new Promise(resolve=>{deadline=setTimeout(resolve,1200);})]);
    }catch{}
    finally{clearTimeout(deadline);}
    // A skipped Kodub week is a display hint only. The schedule still has
    // to confirm the current assignment, exactly as on a failed lookup.
    const predatesPeriod=original.kind==='kodub'&&result?.kind==='older-package'&&
      Number.isSafeInteger(result.publishedAt)&&result.publishedAt>0&&result.publishedAt<original.startsAt;
    if(predatesPeriod)result=null;
    const unavailableField=Object.freeze({kind:'unavailable',predatesPeriod,current:()=>true});
    if(!result&&eligible()&&wanted()&&!hasBoard()&&typeof bridge.eventScheduled==='function'){
      const known=await bridge.eventScheduled(original).catch(()=>false);
      if(known===true&&eligible()&&wanted())result=unavailableField;
    }
    if(pendingPreview===attempt)pendingPreview=null;

    if(!wanted()||bridge.previewVisit?.()!==visit||bridge.normalEventSnapshotEpoch?.()!==epoch||
       bridge.readInterimEvent!==source||bridge.snapshotOnly?.()!==true)return false;
    // A real indexed board belongs to the original 561 path, even if empty.
    if(!featuredCurrent&&!previewOnly&&result?.kind==='primary'&&eligible()&&!hasBoard())return undefined;
    // A null reader response never authorizes practice. A new Kodub week may
    // use a bound calendar transition without inheriting the outgoing field.
    const capture=result?.kind==='interim'?result.capture:null;
    // A schedule-only preview never confers admission or copies a predecessor's results.
    const rotation=['daily','weekly'].includes(original.kind)&&result?.kind==='scheduled-only'&&
      Object.isFrozen(result)&&!('capture' in result)&&Object.isFrozen(result.assignment)&&
      Number.isSafeInteger(result.publishedAt)&&result.publishedAt>0&&result.publishedAt<original.startsAt&&
      original.entrantLimit===200&&interimKeys.every(k=>result.assignment?.[k]===original[k]);
    const nextWeek=original.kind==='kodub'&&result?.kind==='next-kodub'&&Object.isFrozen(result)&&
      !('capture' in result)&&Object.isFrozen(result.assignment)&&Number.isSafeInteger(result.publishedAt)&&
      result.publishedAt>0&&result.publishedAt<original.startsAt&&original.entrantLimit===200&&
      original.maxRp===700&&original.id==='kodub_'+original.endsAt&&original.endsAt-original.startsAt===604800000&&
      interimKeys.every(k=>result.assignment?.[k]===original[k]);
    const cutoff=typeof capture?.cutoff==='string'?Date.parse(capture.cutoff):NaN;
    const noField=nextWeek||rotation||result?.kind==='unavailable'&&result===unavailableField;
    let retired=!noField&&(!Array.isArray(capture?.rows)||!Number.isSafeInteger(capture.entrants)||
      capture.entrants<capture.rows.length||!Number.isSafeInteger(cutoff)||
      cutoff<original.startsAt||cutoff>=original.endsAt||cutoff>now());
    // A committed field belongs to its visit, not the next request's counter.
    let committed=false;
    const current=()=>{
      if(!retired){
        retired=!!featuredCurrent&&!committed&&!wanted()||!eligible()||!!hasBoard();
        if(!retired){
          try{
            if(nextWeek||result===unavailableField&&original.kind==='kodub'){
              const live=bridge.normalKodubPeriod?.();
              retired=!interimFor(live)||live.enabled===false||!interimKeys.every(k=>live[k]===original[k]);
            }
            retired=retired||result.current?.()!==true;
          }catch{retired=true;}
        }
      }
      return !retired;
    };
    if(!current())return unavailable();
    const stamp=noField?null:new Date(cutoff).toISOString().slice(0,19).replace('T',' ')+' UTC';
    const label=noField?'Event standings':'Saved at '+stamp+' | '+capture.rows.length+' verified / '+capture.entrants+(capture.entrants===1?' entrant':' entrants');
    const access={current,label:()=>current()?label:null};
    const previous=nativeView?.interim?.mounted&&nativeView.interim===archiveIntent?.interim&&
      !nativeView.interim.opening&&nativeView.interim.access.current()?archiveIntent:null;
    if(!featuredCurrent&&previous&&interimKeys.every(key=>previous.period[key]===original[key])&&
       nativeView.root.isConnected&&nativeView.root.__pt062EventWatch?.trackId===original.trackId){
      // Refresh the existing native page without dispatching a second track click.
      if(dialog)close();
      message('');previous.interim.access=access;previous.interim.capture=capture;previous.interim.result=result;
      nativeView.signature='';syncNativeBoard(previous);
      return archiveIntent===previous&&current();
    }
    // A transient non-submitting visit only. Never confirm a schedule, write a
    // snapshot, enter a race, or merge local PBs into the frozen field.
    sessions.leave();eventIntent=null;
    const accountId=viewer;
    // Share the non-submitting navigation slot, not the archive UI or replay mode.
    const intent=archiveIntent={period,periodId:period.id,trackId:period.trackId,accountId,
      interim:{access,capture,result,opening:true}};
    // A featured visit has no dialog. Keep its request token and focused tile
    // intact until the bridge replays the original native click.
    if(!featuredCurrent)close();
    message('');intent.interim.origin=document.activeElement;nativeOpenPermit=intent;
    try{
      if(!access.current())throw Error('Event selection changed');
      const opened=await bridge.openTrack(period.trackId);
      if(opened===false||featuredCurrent&&opened!==true)throw Error('Track unavailable');
    }catch{
      if(archiveIntent===intent){
        archiveIntent=previous?.interim.access.current()?previous:null;
        syncNativeBoard(archiveIntent);
        if(bridge.accountId()===accountId&&bridge.previewVisit?.()===visit&&bridge.normalEventSnapshotEpoch?.()===epoch)
          return unavailable('Saved event track unavailable.');
      }
      return false;
    }finally{if(nativeOpenPermit===intent)nativeOpenPermit=false;}
    if(archiveIntent!==intent)return false;
    if(!access.current()||bridge.accountId()!==accountId){archiveIntent=null;clearNativeView();return false;}
    intent.interim.opening=false;
    tick({cachedOnly:true});
    committed=archiveIntent===intent&&current();
    if(committed)bridge.clearFeaturedNotice?.();
    return committed;
  }
  async function race(period,{direct=false}={}){
    if(interimFor(period)){
      const handled=await openInterim(period);
      if(handled!==undefined)return handled;
    }
    archiveIntent=null;if(direct)close();
    shell();selected=period;body('<p role="status">Opening event...</p><p>You can cancel with Close. Your saved PBs are unchanged.</p>');message('Preparing event racing.');
    const attempt=++entryRequest,accountId=bridge.accountId();
    let intent=null;
    try{
      if(now()>=period.endsAt)throw Error('This event has ended.');
      // Local capture/play do not require Firebase. Keep a cancellation checkpoint
      // before binding; the durable upload queue retries cloud submission later.
      await Promise.resolve();
      if(attempt!==entryRequest||accountId!==bridge.accountId()||!dialog||selected?.id!==period.id)return false;
      ensureCapture();
      if(attempt!==entryRequest||accountId!==bridge.accountId()||!dialog||selected?.id!==period.id)return false;
      intent=sessions.enter(period,accountId);eventIntent=intent;
      tick({cachedOnly:true});close();message('Opening event track...');
      const navigationRequest=entryRequest;
      nativeOpenPermit=true;
      let opened;
      try{opened=await bridge.openTrack(period.trackId);}finally{nativeOpenPermit=false;}
      if(navigationRequest!==entryRequest||accountId!==bridge.accountId()||sessions.current()!==intent||eventIntent!==intent){
        if(sessions.current()===intent&&eventIntent===intent){sessions.leave();eventIntent=null;tick({cachedOnly:true});}
        return false;
      }
      if(opened===false)throw Error('The event track could not open. Please try again.');
      tick();void refreshNativeEventData(period,intent);return true;
    }
    catch(error){const ownsIntent=!!intent&&sessions.current()===intent&&eventIntent===intent;if(ownsIntent){sessions.leave();eventIntent=null;}if((attempt===entryRequest||ownsIntent)&&accountId===bridge.accountId()){shell();message(error.message);body('<p>The event track could not be opened. Your saved records are unchanged.</p>');}return false;}
  }
  async function openEvent({kind,trackId,previewOnly=false}={}){
    const viewer=bridge.accountId(),epoch=bridge.normalEventSnapshotEpoch?.();
    const snapshotMode=bridge.snapshotOnly?.()===true,direct=previewOnly||snapshotMode,visit=bridge.previewVisit?.();
    clearPreviewNotice();
    if(!direct||!archiveIntent?.interim||archiveIntent.interim.opening)archiveIntent=null;
    sessions.leave();eventIntent=null;tick({cachedOnly:direct});
    if(!direct){shell();selectView('home');selected=null;body('<p>Checking event availability...</p>');}
    const owner=dialog,token=++requestId,attempt=++entryRequest;
    const wanted=()=>dialog===owner&&token===requestId&&attempt===entryRequest&&bridge.accountId()===viewer&&
      (bridge.snapshotOnly?.()===true)===snapshotMode&&
      (!direct||bridge.previewVisit?.()===visit&&bridge.normalEventSnapshotEpoch?.()===epoch);
    const unavailable=text=>{if(wanted()){if(direct)return previewFailure(text);body('<p>'+escape(text)+'</p>');}return false;};
    if(direct&&!owner)pendingPreview=attempt;
    try{
      if(!['daily','weekly','kodub'].includes(kind)||!/^[a-f0-9]{64}$/.test(trackId||''))throw Error('Invalid event assignment.');
      await loadCatalog();if(!wanted())return false;
      const matches=activePeriods().filter(p=>p.kind===kind&&p.trackId===trackId);
      if(matches.length!==1)return unavailable('This '+kind+' event is unavailable for this track. No event race was opened.');
      // A featured preview must never fall through to race() on a primary board.
      if(previewOnly){
        if(!interimFor(matches[0]))return unavailable('Saved event standings unavailable.');
        return await openInterim(matches[0],null,true);
      }
      knownPeriods.set(matches[0].id,matches[0]);return await race(matches[0],{direct:true});
    }catch{return unavailable('Event availability could not be checked. Try again from Events. No event race was opened.');}
    finally{if(pendingPreview===attempt)pendingPreview=null;}
  }
  function close(){dialog?.__sqArchiveReplayLabels?.disconnect();entryRequest++;if(!dialog)return;dialog.remove();dialog=null;selected=null;requestId++;returnFocus?.isConnected&&returnFocus.focus({preventScroll:true});}
  function shell(){
    if(dialog)return;
    returnFocus=document.activeElement;dialog=document.createElement('div');dialog.className='sq-events-overlay';dialog.innerHTML='<section class="sq-events-dialog" role="dialog" aria-modal="true" aria-labelledby="sqEventsTitle"><header><h2 id="sqEventsTitle">Events</h2><button type="button" class="button" data-event-close>Close</button></header><nav><button type="button" class="button" data-event-home>Live events</button><button type="button" class="button" data-event-totals>Event RP</button><button type="button" class="button" data-event-archives>Past events</button></nav><p class="sq-event-status" role="status" aria-live="polite"></p><main></main></section>';document.body.append(dialog);
    dialog.addEventListener('click',e=>{if(e.target===dialog||e.target.closest('[data-event-close]'))return close();if(e.target.closest('[data-event-home]'))void open();
      if(e.target.closest('nav [data-event-totals]')&&typeof bridge.openRankedEvents==='function'){
        close();
        return void bridge.openRankedEvents();
      }
      if(e.target.closest('[data-event-totals]'))return void totals();
      if(e.target.closest('[data-event-archives]'))void archives();if(e.target.closest('[data-event-month-go]'))void archives(dialog.querySelector('[data-event-month]').value);if(e.target.closest('[data-event-permanent]'))return void openPermanent();const card=e.target.closest('[data-event-id]');if(card){const period=knownPeriods.get(card.dataset.eventId)||[...(catalog.periods||[]),...(catalog.archives||[])].find(p=>p.id===card.dataset.eventId);if(period){if(period.scheduleOnly)void openPeriod(period);else if(period.startsAt<=now()&&period.endsAt>now())void race(period,{direct:true});else void openPeriod(period);}}if(e.target.closest('[data-event-race]')&&selected)void race(selected);if(e.target.closest('[data-event-refresh]')&&selected&&now()<selected.endsAt)void openPeriod(selected,true);if(e.target.closest('[data-event-practice]')&&selected)void practice(selected);});
    dialog.addEventListener('change',event=>{if(event.target.matches?.('[data-event-rp-filter]'))void totals(event.target.value);});
    dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}if(e.key==='Tab'){const buttons=[...dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled])')].filter(e=>e.getClientRects().length);const first=buttons[0],last=buttons.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
    dialog.querySelector('[data-event-close]').focus();
  }
  const body=html=>{if(!dialog)return;const main=dialog.querySelector('main');const restore=main.contains(document.activeElement);main.innerHTML=html;if(restore)dialog.querySelector('[data-event-close]').focus({preventScroll:true});};
  function displayedRecordPlacement(period,own,board,filterResult,preview=false){
    const settings=readEventPlacementSettings();
    if(!settings.enabled||!own)return null;
    const display=eventDisplayRows(period,{onlyVerified:settings.policy==='verified'}),rows=preview?display.sourceRows:display.rows;
    const mine=rows.find(row=>row.accountId===bridge.accountId()&&row.timeMs===own.timeMs);
    return mine?{rank:mine.rank,fieldSize:preview?eventCompleteFieldSize(board,rows):rows.length,knownFieldSize:rows.length,provisional:rows.some(row=>row.pending),
      policy:settings.policy,visibleField:!preview,originalRank:mine.originalRank}:null;
  }
  function recordMarkup(period){
    if(period?.scheduleOnly){
      const owner=bridge.accountId();
      const own=bridge.eventTabMatches?.(owner)!==false&&timedDeviceBest(period,owner);
      return own?'<time>'+time(own.timeMs)+'</time><small>Personal best</small>':'<span class="sq-event-empty">No event time</span>';
    }
    const {rows,board,filterResult,sourceOwn,previewOwn}=eventDisplayRows(period),shown=rows.find(row=>row.accountId===bridge.accountId()),own=shown||sourceOwn||previewOwn;
    if(!own)return '<span class="sq-event-empty">No event time</span>';
    const presentation=own.previewOnly?eventPreviewPlacementPresentation(own):shown?eventOwnPlacementPresentation(displayedRecordPlacement(period,own,board,filterResult,true)):null;
    return '<time>'+time(own.timeMs)+'</time>'+(presentation?'<span class="'+presentation.className+'" title="'+presentation.title+'" aria-label="'+presentation.ariaLabel+'">'+presentation.text+'</span>':own.previewOnly?' <span class="faded" title="No matching published placement is available.">---</span>':own.pending?' <small>Pending</small>':'');
  }
  function cardStandings(period){
    if(period.scheduleOnly)return '';
    const board=cache.get(period.id)||(!bridge.snapshotOnly?.()?read(STORE+'-'+period.id,null):null);
    if(!board)return '<small class="sq-event-card-summary">View standings and replays</small>';
    const entries=(Array.isArray(board.entries)?board.entries:[]).filter(row=>row&&row.pending!==true&&row.needsReview!==true&&row.reviewHold!==true&&
      !['verified','runVerified','physicsVerified','replayIntegrityVerified','integrityVerified','eventRpEligible'].some(field=>row[field]===false)&&
      !['status','verificationStatus'].some(field=>row[field]!==undefined&&row[field]!=='verified'));
    const pending=(Array.isArray(board.pendingPlaybacks)?board.pendingPlaybacks:[]).filter(row=>row?.pending===true&&row.verified===false&&row.verificationStatus==='waiting'&&row.source==='pending-event-playback'&&row.needsReview!==true&&row.reviewHold!==true);
    const loaded=new Set([...entries,...pending].map(row=>row.accountId)).size;
    const count=Number.isInteger(board.racerCount)?board.racerCount:Number.isInteger(board.entrantCount)?board.entrantCount:loaded;
    const leader=[...entries].sort((a,b)=>a.timeMs-b.timeMs)[0];
    const pointTotal=Number.isFinite(board.totalRp)?' · '+Math.round(board.totalRp)+' Event RP awarded':'';
    return '<small class="sq-event-card-summary">'+count+' '+(Number.isInteger(board.racerCount)||Number.isInteger(board.entrantCount)?'racers':'loaded racers')+' · '+entries.length+' verified'+pointTotal+'</small>'+
      (leader?'<small class="sq-event-card-leader">Leader: '+escape(displayName(leader))+' · '+time(leader.timeMs)+'</small>':'');
  }
  function cards(periods,{details=false}={}){periods.forEach(p=>knownPeriods.set(p.id,p));return periods.map(p=>{
    const interim=interimFor(p);
    return `<button type="button" class="sq-event-card" ${interim?'data-sq-interim="true" ':''}data-event-id="${escape(p.id)}" data-event-kind="${escape(p.kind)}"><span class="sq-event-thumb">${bridge.thumbnail(p.trackId)}</span><div class="sq-event-record">${recordMarkup(p)}</div><span><small>${escape(p.kind==='daily'?'DAILY EVENT':p.kind==='weekly'?'WEEKLY EVENT':p.kind==='kodub'?'KODUB WEEKLY':p.label||'EVENT')}</small><strong>${escape(periodName(p))}</strong><span class="sq-event-card-details"><span class="sq-event-reward"${!interim&&p.scheduleOnly?' title="Scheduled reward cap. Scoring and published standings await event service confirmation."':''}>${interim?'Event standings':escape(eventRewardLabel(p))}</span>${details&&!interim?cardStandings(p):''}${!interim&&Number.isInteger(p.entrantLimit)?`<small class="sq-event-capacity">Up to ${p.entrantLimit} racers</small>`:''}<small class="sq-event-reset">${now()<p.endsAt?'Resets':'Ended'} ${escape(reset(p))}</small></span></span></button>`;
  }).join('');}
  function permanentCard(loading=false){
    const board=permanentRollingPolicy(permanent)?{...permanent,period:PERMANENT_ROLLING}:null;
    const counts=archivePeriodCounts(PERMANENT_ROLLING,board),own=counts.verifiedEntries.find(row=>row.accountId===bridge.accountId());
    const award=own?permanentRollingRunPresentation(own,permanent):null,reward=permanentReward();
    const record=own?'<time>'+time(own.timeMs)+'</time><small title="'+escape(award.title)+'">'+escape(award.text)+'</small>':loading?'<small>Loading verified record...</small>':'No verified record';
    const pending=Array.isArray(board?.pendingPlaybacks)&&board.pendingPlaybacks.length<=10000?board.pendingPlaybacks.find(row=>row?.accountId===bridge.accountId()&&publishedEventAwardPresentation(row).status==='pending'):null;
    const preview=pending?permanentRollingRunPresentation(pending,board):null;
    const pendingMarkup=preview?'<small title="'+escape(preview.title)+'">'+escape(preview.text)+'</small>':'';
    const count=counts.racers===null?'':`<small>${counts.racers} ${counts.racers===1?'racer':'racers'} · ${counts.verified} verified</small>`;
    return `<button type="button" class="sq-event-card sq-event-permanent" data-event-permanent><span class="sq-event-thumb">${bridge.thumbnail(ROLLING_TRACK_ID)}</span><div class="sq-event-record">${record}${pendingMarkup}</div><span><small>PERMANENT EVENT</small><strong>Rolling Hills Racer</strong><span class="sq-event-reward" title="${escape(reward.title)}">${escape(reward.text)}</span>${count}<small>No reset</small></span></button>`;
  }
  function selectView(view){dialog?.__sqArchiveReplayLabels?.disconnect();entryRequest++;message('');for(const button of dialog.querySelectorAll('nav button'))button.setAttribute('aria-pressed',String(button.hasAttribute('data-event-'+view)&&(view!=='totals'||typeof bridge.openRankedEvents!=='function')));}
  function refreshOpenKodubCard(){
    const rail=dialog?.querySelector('[data-sq-live-events]');if(!rail)return;
    const period=livePeriods().find(candidate=>candidate.kind==='kodub'),old=rail.querySelector('button[data-event-kind="kodub"]');
    if(!period){old?.remove();return;}
    const identity=[period.id,period.trackId,period.endsAt,period.scheduleOnly===true,period.thumbnailUrl||''].join('|');
    if(old?.dataset.sqLiveKodub===identity)return;
    const holder=document.createElement('div');holder.innerHTML=cards([period],{details:true});
    const next=holder.firstElementChild;next.dataset.sqLiveKodub=identity;
    if(old){const focused=document.activeElement===old;old.replaceWith(next);if(focused)next.focus({preventScroll:true});}else rail.prepend(next);
  }
  async function open(){void standingsPreview.load();shell();selectView('home');selected=null;const token=++requestId;body('<p>Loading events...</p>');try{await loadCatalog();await joinWeeklySchedule(()=>dialog&&token===requestId);if(!dialog||token!==requestId)return;body('<div class="sq-event-browser-heading"><h3>Live events</h3><p>Choose a track for standings, replays, or your next PB.</p></div><div class="sq-event-cards" data-sq-live-events>'+cards(livePeriods().filter(p=>p.kind==='kodub'),{details:true})+permanentCard(true)+cards(livePeriods().filter(p=>p.kind!=='kodub').sort((a,b)=>['weekly','daily'].indexOf(a.kind)-['weekly','daily'].indexOf(b.kind)),{details:true})+'</div>');refreshOpenKodubCard();message(['Event RP is separate from Overall RP.',bridge.dataNotice?.()||''].filter(Boolean).join(' '));void loadPermanent().then(()=>{if(!dialog||token!==requestId||!dialog.querySelector('[data-event-permanent]'))return;const active=document.activeElement;if(active?.closest('[data-event-permanent]'))return;const holder=document.createElement('div');holder.innerHTML=permanentCard(false);dialog.querySelector('[data-event-permanent]')?.replaceWith(holder.firstElementChild);}).catch(()=>{});}catch{if(token===requestId){body('<p>Events are unavailable. Normal racing and your saved PBs still work.</p>');}}}
  function receiptText(receipt,local,period,published){
    if(published&&eventPublishedPbCoversReceipt(receipt,local,period,published))return '';
    if(period&&Date.now()>=period.endsAt+(period.graceMs||0)&&receipt?.status==='waiting')return 'This event closed before the run could be scored.';
    if(local&&(local.timeMs<receipt?.timeMs||local.attemptId&&receipt?.attemptId!==local.attemptId&&(!receipt||local.timeMs<=receipt.timeMs)))return 'Event PB saved on this device. Waiting for its cloud status.';
    if(!receipt)return local?'Event PB saved on this device. Waiting for its cloud status.':'';
    const labels={waiting:'Waiting for replay verification.',verified:receipt.eventImproved===true?'Run verified. Event PB saved.':receipt.eventImproved===false?'Run verified. Event points unchanged.':'Run verified.',no_improvement:'An equal or faster event PB is already saved.',mismatch:'Replay did not match the submitted time. No points were added.',unavailable_final:'Verification could not finish. No points were added for this run.',expired:'This event closed before the run could be scored.',event_admission_capacity:'This event reached its submission limit. Your normal PB is safe.',event_entrant_capacity:'This event is full. Your normal PB is safe.',event_submit_rate:'This attempt arrived too soon after another run. No points were added.',events_disabled:'Event submissions are paused.'};
    return labels[receipt.status==='rejected'?receipt.reason:receipt.status]||'This submission could not be scored. Your normal PB is safe.';
  }
  function rows(entries,board=null,period=board?.period){return entries.map(row=>{
    const verified=eventRowVerified(row),erp=eventRunErpPresentation(row,board,period,now());
    return `<li class="${verified?'is-verified':'is-pending'}" title="${escape(erp.title)}"><img class="sq-event-result-verified" src="images/state_${verified?'verified':'pending'}.svg" alt="${verified?'Verified':'Unverified'}"><b>${Number.isSafeInteger(row.rank)&&row.rank>0?'#'+row.rank:'Rank unavailable'}</b><span>${escape(displayName(row))}${row.accountId===bridge.accountId()?' <strong class="sq-event-you">YOU</strong>':''}</span><time>${time(row.timeMs)}</time><strong>${escape(erp.text)}</strong></li>`;
  }).join('');}
  async function openPermanent(){
    shell();selectView('home');selected=PERMANENT_ROLLING;const token=++requestId;body('<p>Loading permanent standings...</p>');
    const account=bridge.accountId(),epoch=bridge.normalEventSnapshotEpoch?.(),visit=bridge.previewVisit?.();
    const current=()=>account===bridge.accountId()&&epoch===bridge.normalEventSnapshotEpoch?.()&&visit===bridge.previewVisit?.();
    function wire(){
      // This is the ordinary track, not an expired timed board. Grant the parent
      // navigation check only for this handoff, never install an archive overlay.
      dialog.querySelector('[data-event-rolling-race]').onclick=async()=>{
        if(!dialog||token!==requestId||selected!==PERMANENT_ROLLING||!current())return;
        sessions.leave();eventIntent=null;archiveIntent=null;close();
        const request=entryRequest;
        const owned=rollingNavigation=()=>!dialog&&entryRequest===request&&current();
        try{
          if(await bridge.openTrack(ROLLING_TRACK_ID)===false&&owned())message('Rolling Hills could not open. Reopen Event RP to retry.');
        }catch{if(owned())message('Rolling Hills could not open. Reopen Event RP to retry.');}
        finally{if(rollingNavigation===owned)rollingNavigation=null;}
      };
    }
    const action='<button class="button" type="button" data-event-rolling-race>Race track</button>';
    body('<p>Loading Rolling Hills standings...</p>'+action);wire();
    await loadPermanent();if(!dialog||token!==requestId||!current())return;
    if(!permanent){body('<p>Couldn’t load leaderboard. Try again.</p>'+action);wire();return;}
    const counts=archivePeriodCounts(PERMANENT_ROLLING,{...permanent,period:PERMANENT_ROLLING}),leader=counts.winner?` · Current leader ${escape(displayName(counts.winner))} ${time(counts.winner.timeMs)}`:'';
    body(`<div class="sq-event-heading"><span class="sq-event-thumb">${bridge.thumbnail(ROLLING_TRACK_ID)}</span><div><h3>Rolling Hills Racer</h3><p>Permanent event · No reset</p><p>${counts.racers} ${counts.racers===1?'racer':'racers'}${leader}</p></div></div><div class="sq-event-actions"><button class="button" type="button" data-event-rolling-race>Race track</button></div><p>Verified Rolling Hills personal bests earn normal RP and Event RP.</p><ol class="sq-event-results sq-event-verified-results">${rows(counts.verifiedEntries,permanent,PERMANENT_ROLLING)||'<li>No verified event times yet.</li>'}</ol>`);
    wire();message('Rolling Hills uses the normal track and leaderboard.');
  }
  async function openPeriod(period,force=false){
    if(period?.scheduleOnly)return race(period,{direct:true});
    shell();const accountId=bridge.accountId(),closed=now()>=period.endsAt;selectView(closed?'archives':'home');selected=period;const token=++requestId;body('<p role="status">Loading event standings...</p>');
    try{
      const board=await snapshot(period,force&&!closed);
      const receipt=board.archived===true||period.archived===true?null:await readReceipt(period.id,accountId);
      if(!dialog||token!==requestId||accountId!==bridge.accountId())return;
      period=board.period;selected=period;
      const local=localBest(period),published=board.entries.find(row=>row.accountId===bridge.accountId());
      const submitted=receipt&&['waiting','verified'].includes(receipt.status)&&Number.isSafeInteger(receipt.timeMs)&&receipt.timeMs>0?receipt:null;
      const provisional=local&&(!submitted||local.timeMs<=submitted.timeMs)?local:submitted;
      const isLocal=provisional&&(!published||provisional.timeMs<published.timeMs),best=isLocal?provisional:published;
      const actions=closed?'<button class="button" type="button" data-event-practice>Practice track</button>':'<button class="button" type="button" data-event-race>Race event</button><button class="button" type="button" data-event-refresh>Refresh standings</button>';
      const counts=closed?archivePeriodCounts(period,board):null,rawStandings=(counts?counts.verifiedEntries:board.entries).filter(eventRowVerified);
      const display=eventSnapshotRows({...board,entries:rawStandings,pendingPlaybacks:[]},{onlyVerified:true,filterRows:bridge.filterRows,context:{trackId:period.trackId,event:true,maxRp:period.maxRp,complete:board.complete===true}});
      const filtered=display.filterResult,standings=counts&&!filtered?.active?rawStandings:display.rows;
      const winner=counts?.winner?` · Winner ${escape(displayName(counts.winner))} ${time(counts.winner.timeMs)}`:'';
      const archiveMeta=counts?`<p>${counts.racers} ${counts.racers===1?'racer':'racers'}${winner}</p>`:'';
      const receiptNote=receiptText(receipt,local,period,{board,accountId});
      body(`<div class="sq-event-heading"><span class="sq-event-thumb">${bridge.thumbnail(period.trackId)}</span><div><h3>${escape(periodName(period))}</h3><p>${escape(reset(period))} · ${closed?'Closed':'Open'}</p>${archiveMeta}<p>Your event PB: <b>${time(best?.timeMs)}</b> ${best?(isLocal?(provisional===local?'(saved on this device)':'(submitted)'):'(published)'):''}</p></div></div><div class="sq-event-actions">${actions}</div>${receiptNote?`<p class="sq-event-receipt" role="status">${escape(receiptNote)}</p>`:''}<p class="${board.saved?'sq-event-saved':''}">${escape(eventStandingsLabel(board,now(),!!snapshotAttempts.get(period.id)?.error))}</p><ol class="sq-event-results sq-event-verified-results">${rows(standings,board,period)||'<li>No verified event times yet.</li>'}</ol>`);
      message((filtered?.active?'Personal filters are active. ':'')+(closed?(board.archived?'Final standings. ':'Finalizing standings. ')+'Practice runs do not submit to the expired event.':'Only verified event runs earn Event RP.'));
      bridge.filterButton?.(dialog.querySelector('.sq-event-actions'));updateEventRefreshControl();
    }catch{if(token===requestId)body('<p>Event standings are unavailable. Please try again later.</p>');}
  }
  async function practice(period){
    if(period.kind==='custom'||period.historyOnly)return importArchived(period);
    const saved=cache.get(period.id)||(!bridge.snapshotOnly?.()?read(STORE+'-'+period.id,null):null);
    if(!saved||!Array.isArray(saved.entries)){message('Archived standings are not loaded. Reopen the archive card and try again.');return;}
    openArchivedTrack(period,saved);
  }
  async function importArchived(period){
    const token=++requestId,owner=dialog;
    const current=()=>!!owner&&token===requestId&&dialog===owner;
    message('Loading archived track for custom-track practice...');
    try{
      const code=await (typeof bridge.readArchivedTrack==='function'?bridge.readArchivedTrack(period):readSavedArchiveTrack(period,{decode:value=>bridge.require()?.(9117)?.A?.fromExportString(value),isCurrent:current}));if(!current())return;
      const result=bridge.importTrackCode(code,current);
      const handedOff=result&&typeof result.then==='function'?await result:result;
      if(!current())return;
      if(handedOff===false)throw Error('Archived track could not be imported. Please try again.');
      returnFocus=null;close();
    }catch(error){if(current())message(error?.message||'Archived track could not be imported.');}
  }
  async function totals(filter='all'){
    if(!['all','seasonal','daily','weekly','kodub','rolling'].includes(filter))filter='all';
    shell();selectView('totals');selected=null;const token=++requestId,account=bridge.accountId(),epoch=bridge.normalEventSnapshotEpoch?.()??0;
    const current=()=>!!dialog&&requestId===token&&bridge.accountId()===account&&(bridge.normalEventSnapshotEpoch?.()??0)===epoch;
    body('<p role="status">Loading published Event RP...</p>');
    try{
      let data=totalsMemo?.epoch===epoch&&totalsMemo.account===account&&now()-totalsMemo.at<60000?totalsMemo.data:null;
      if(!data){
        try{data=await bridge.readTotals();if(!current())return;if(!Array.isArray(data?.entries))throw Error('Invalid standings');
          data=preferPermanentRollingSource(read(STORE+'-totals',null),data)||data;
          permanentAcceptedSource=preferPermanentRollingSource(permanentAcceptedSource,data);cacheWrite(STORE+'-totals',data);
        }catch(error){if(!current())return;data=read(STORE+'-totals',null);if(!data)throw error;data={...data,saved:true};}
        totalsMemo={epoch,account,data,at:now()};
      }
      const boards=[];let expected=0;
      if(['daily','weekly','kodub'].includes(filter)){
        if(typeof bridge.readStaticEventSnapshot!=='function')throw Error('Static event breakdowns are unavailable. Published lifetime ERP is unchanged.');
        const archives=await bridge.readStaticArchiveCatalog?.();if(!current())return;
        const periods=new Map();
        for(const p of savedAwardPeriods(catalog,archives,now())){
          if(p?.kind!==filter||!p.id||!EVENT_RECORD_HASH.test(p.trackId||'')||!Number.isSafeInteger(p.startsAt)||!Number.isSafeInteger(p.endsAt)||p.endsAt<=p.startsAt)continue;
          const prior=periods.get(p.id);if(prior&&['kind','trackId','startsAt','endsAt'].some(key=>prior[key]!==p[key]))throw Error('Conflicting saved event identities.');
          periods.set(p.id,p);
        }
        const all=[...periods.values()].sort((a,b)=>b.endsAt-a.endsAt||a.id.localeCompare(b.id));expected=all.length;
        // Explicit filter action, bounded static-board reads only. Never replay/live prefetch.
        const selected=all.slice(0,128);let next=0;
        await Promise.all(Array.from({length:Math.min(4,selected.length)},async()=>{
          while(current()&&next<selected.length){
            const period=selected[next++],key=JSON.stringify([epoch,period.id,period.trackId,period.startsAt,period.endsAt]);
            if(!totalsBoardRequests.has(key)){
              const request=Promise.resolve().then(()=>bridge.readStaticEventSnapshot(period.id)).catch(()=>null);
              totalsBoardRequests.set(key,request);if(totalsBoardRequests.size>256)totalsBoardRequests.delete(totalsBoardRequests.keys().next().value);
            }
            const request=totalsBoardRequests.get(key),board=await request;
            if(board?.period&&['id','kind','trackId','startsAt','endsAt'].every(field=>board.period[field]===period[field])&&Array.isArray(board.entries))boards.push(board);
            // Let the snapshot reader enforce backoff. Only reuse a matching board, never a failed read.
            else if(totalsBoardRequests.get(key)===request)totalsBoardRequests.delete(key);
          }
        }));
      }
      if(!current())return;
      const view=eventRpFilterRows(data,filter,boards),labels={all:'All events',seasonal:'Seasonal (no RHR)',daily:'Daily',weekly:'Weekly',kodub:'Kodub',rolling:'Rolling Hills'};
      const scope=view.scope==='saved-event-boards'?'Published awards from '+view.boardCount+' of '+expected+' catalog events, capped at the newest 128. This is a saved-board subset, not lifetime totals.':
        filter==='all'?'Published lifetime ERP. Rolling Hills counts as one event when its contribution and participation are explicit.':'Published component totals only; no awards are recalculated.';
      const controls='<div class="sq-event-rp-controls"><label>ERP view <select data-event-rp-filter aria-label="Event RP filter">'+Object.entries(labels).map(([value,label])=>'<option value="'+value+'" '+(value===filter?'selected':'')+'>'+label+'</option>').join('')+'</select></label><button type="button" class="button" data-event-permanent>Per-racer Rolling Hills ERP</button></div>';
      body('<h3>'+escape(view.title)+'</h3>'+controls+'<p class="sq-event-rp-scope">'+escape(scope)+'</p>'+(data.saved?'<p class="sq-event-saved">Saved standings</p>':'')+
        (view.unavailable?'<p>'+view.unavailable+' racer breakdowns unavailable or inconsistent; missing scores are not zero.</p>':'')+
        '<ol class="sq-event-results sq-event-totals-results">'+view.entries.map(row=>'<li><b>#'+(row.rank||'?')+'</b><span>'+escape(displayName(row))+'</span><span>'+(row.events===null?'Event count unavailable':row.events+' event'+(row.events===1?'':'s'))+'</span><strong>'+row.rp.toLocaleString('en-US')+' ERP</strong></li>').join('')+'</ol>'+
        (!view.entries.length?'<p>No published awards available for this view.</p>':''));
    }catch(error){if(current())body('<p>'+escape(error?.message||'Event RP is unavailable right now.')+'</p><button class="button" data-event-totals>Back to All ERP</button>');}
  }
  async function archives(month=''){
    shell();selectView('archives');selected=null;const token=++requestId;body('<p>Loading past events...</p>');
    try{
      const savedCatalog=await bridge.readStaticArchiveCatalog?.(),source=savedCatalog&&Array.isArray(savedCatalog.archives)?savedCatalog:catalog;
      const periods=catalogArchivePeriods(source,now()).map(period=>({...period,archived:true}));
      if(!dialog||token!==requestId)return;
      await bridge.prepareArchive?.();if(!dialog||token!==requestId)return;
      body('');
      mountArchiveView(dialog.querySelector('main'),{periods,month,formatTime:time,accountId:bridge.accountId(),snapshots:cache,
        resolveName:periodName,resolveRacerName:displayName,loadSnapshot:period=>snapshot(period,false),
        onOpenPeriod:(period,snapshot)=>void openArchivedTrack(period,snapshot),onImportPeriod:period=>void importArchived(period),renderThumbnail:period=>{const node=document.createElement('span');node.innerHTML=bridge.thumbnail(period.trackId);return node;}});
      dialog.__sqArchiveReplayLabels=observeArchiveReplayLabels(dialog.querySelector('main'),periods,cache);
    }catch{if(token===requestId)body('<p>Past events are unavailable. Please try again.</p>');}
  }
  let nativeView=null,eventIntent=null,archiveIntent=null,featuredSelection=null;
  let rollingNavigation=null;
  function isTrackNavigationCurrent(trackId,accountId=bridge.accountId()){
    if(trackId===ROLLING_TRACK_ID&&rollingNavigation?.())return accountId===bridge.accountId();
    const context=sessions.current()||(competition.present()?eventIntent:null)||archiveIntent;
    return context?.trackId===trackId&&context.accountId===accountId&&bridge.accountId()===accountId&&
      (!context.interim||context.interim.access.current());
  }
  async function openArchivedTrack(period,saved){
    if(period?.kind==='custom'||period?.historyOnly)return importArchived(period);
    let snapshot=saved||cache.get(period?.id)||read(STORE+'-'+period?.id,null);
    if(!snapshot){
      const owner=dialog,token=requestId;
      try{snapshot=await loadArchivedBoard(period);}catch{if(dialog===owner&&requestId===token)message('Final standings are unavailable. Use Import saved track for practice.');return false;}
      if(dialog!==owner||requestId!==token)return false;
    }
    if(!period?.id||!period.trackId||!period.kind||snapshot?.period?.id!==period.id||snapshot.period.trackId!==period.trackId||snapshot.period.kind!==period.kind||
      !['final','partial-final','non-final'].includes(archiveSnapshotState(period,snapshot))){message('Archived standings are not loaded or do not match this event and track. Reopen the archive card and try again.');return false;}
    entryRequest++;sessions.leave();eventIntent=null;archiveIntent={archive:true,period,periodId:period.id,trackId:period.trackId,accountId:bridge.accountId(),snapshot};knownPeriods.set(period.id,period);close();message('Opening archived track for normal practice.');
    const intent=archiveIntent;
    nativeOpenPermit=true;try{if(await bridge.openTrack(period.trackId)===false)throw Error('The archived track could not open. Please try again.');}catch(error){if(archiveIntent===intent&&bridge.accountId()===intent.accountId){archiveIntent=null;message(error?.message||'Archived track could not be opened.');}return false;}finally{nativeOpenPermit=false;}
    if(archiveIntent!==intent||bridge.accountId()!==intent.accountId)return false;
    tick();return true;
  }
  async function loadArchivedBoard(period){return snapshot(period,false);}
  let launching=false,nativeOpenPermit=false,nativePlayPermit=false,selectedGhost=null,replayRequest=0,topSelectionToken=0,eventTopPrefixUntil=0,eventTopHeld=false,eventDigitBoard=null;const selectedGhosts=new Map(),pendingGhosts=new Map(),replayCache=new Map(),preparedGhosts=new Map(),preparedOwnGhosts=new Map(),replayFailures=new Map(),eventDigitsHeld=new Map(),eventDigitsConsumed=new Set();
  let replayRowsLoaded=false,replayRowsRaw=null,replayRowsCache=[];
  const carImages=new Map(),validatedCarStyles=new Map(),carLoadRequests=new WeakMap();let profileStyles=new Map(),profilesAt=0,rendering=0;const renderQueue=[];
  function clearCarLoads(view){
    for(const [button,timer]of view?.carLoadTimers||[]){clearTimeout(timer);const request=carLoadRequests.get(button);if(request)request.active=false;}
    view?.carLoadTimers?.clear();
  }
  function validCachedCarStyle(style){
    if(validatedCarStyles.has(style))return validatedCarStyles.get(style);
    let valid=false;
    try{const value=bridge.require()?.(8724)?.A.deserializeSafe(style);valid=!!value&&value.serialize()===style;}catch{}
    validatedCarStyles.set(style,valid);if(validatedCarStyles.size>256)validatedCarStyles.delete(validatedCarStyles.keys().next().value);
    return valid;
  }
  function cachedCarStyle(row,period){
    if(!profilesAt||now()-profilesAt>=120000){profilesAt=now();profileStyles=new Map();const saved=read(PROFILE_CACHE,null);for(const entry of (Array.isArray(saved?.entries)?saved.entries:[]).slice(0,1000))profileStyles.set(entry.accountId||entry.userId,entry.carStyle);}
    const candidates=[bridge.racerIdentity?.(row)?.carStyle,window.__polytrackCarStyleByUser062?.[row.accountId],row.carStyle,row.accountId===bridge.accountId()?localBest(period)?.carStyle:null,profileStyles.get(row.accountId)];
    for(const value of candidates){if(typeof value!=='string'||!value||value.length>256)continue;if(validCachedCarStyle(value))return value;}
    return '';
  }
  const imageSource=value=>typeof value==='string'?value:value?.src||value?.url||value?.dataUrl||'';
  const safeImage=src=>typeof src==='string'&&/^(data:image\/(png|webp|jpeg);base64,|blob:)/.test(src);
  async function renderCar(job){
    const style=job.style;
    // Thumbnail generation is CPU-heavy in the native bundle. Keep it off the
    // replay-selection input frame and skip work after the event view closes.
    const idle=await new Promise(resolve=>{
      if(typeof requestIdleCallback==='function'){
        let handle;
        const limit=setTimeout(()=>{if(typeof cancelIdleCallback==='function')cancelIdleCallback(handle);resolve(false);},3000);
        try{handle=requestIdleCallback(()=>{clearTimeout(limit);resolve(true);},{timeout:1000});}
        catch(error){clearTimeout(limit);throw error;}
      }else setTimeout(()=>resolve(true),48);
    });
    if(!idle)return '';
    const view=job.view;
    if(nativeView!==view||!view.board.isConnected)return '';
    let renderButton=null;
    for(const subscriber of job.subscribers){
      if(!subscriber.isConnected||!view.board.contains(subscriber)||!carLoadRequests.get(subscriber)?.active){job.subscribers.delete(subscriber);continue;}
      if(typeof subscriber.getClientRects!=='function'||subscriber.getClientRects().length){renderButton=subscriber;break;}
    }
    if(!renderButton)return '';
    const bounded=async(invoke,native=false,budget=1500)=>{
      let timer;const cancellations=[];
      try{return await Promise.race([Promise.resolve().then(()=>invoke({addCancelCallback:callback=>cancellations.push(callback)})),new Promise(resolve=>{timer=setTimeout(()=>{if(native)view.carRendererRetryAt=now()+10000;for(const cancel of cancellations)try{cancel();}catch{}resolve('');},budget);})]);}
      catch{return '';}
      finally{clearTimeout(timer);}
    };
    if(typeof window.BT==='function'){const src=imageSource(await bounded(()=>window.BT(style,'')));if(safeImage(src))return src;}
    if(now()<(view.carRendererRetryAt||0))return '';
    // Shader/context startup can exceed the warm thumbnail budget on a cold view.
    const nativeBudget=view.carRendererStarted?1500:5000;view.carRendererStarted=true;
    return imageSource(await bounded(cancel=>{const require=bridge.require(),value=require?.(8724)?.A.deserializeSafe(style),render=require?.(3787)?.F;return value&&typeof render==='function'?render(value,cancel,null):'';},true,nativeBudget));
  }
  let drainingRenders=false;
  function drainRenders(){
    if(drainingRenders)return;drainingRenders=true;
    try{
      while(true){
        while(rendering<1&&renderQueue.length){const job=renderQueue.shift();if(nativeView!==job.view||!job.view.board.isConnected){if(carImages.get(job.style)===job)carImages.delete(job.style);job.resolve('');job.subscribers.clear();job.button=null;job.view=null;job.resolve=null;job.promise=null;continue;}rendering++;void renderCar(job).catch(()=>'').then(src=>{if(carImages.get(job.style)===job){if(safeImage(src))carImages.set(job.style,src);else carImages.delete(job.style);}job.resolve(src);job.subscribers.clear();job.button=null;job.view=null;job.resolve=null;job.promise=null;}).finally(()=>{rendering--;drainRenders();});}
        const view=nativeView;if(!view?.deferredCarRows.size||renderQueue.length>=12)break;
        const before=renderQueue.length;
        retryDeferredEventCarRenders(view,(button,style)=>renderCachedCar(button,style,false));
        if(renderQueue.length===before)break;
      }
    }finally{drainingRenders=false;}
  }
  function retainEventReplay(run,at,car){
    const prior=read(REPLAYS,[]);
    const other=(Array.isArray(prior)?prior:[]).filter(row=>row&&
      (row.periodId!==run.periodId||row.accountId!==run.accountId));
    // Keep both weeklies through seven dailies without raising the eight-replay cap.
    const active=row=>Number.isSafeInteger(row.endsAt)&&row.endsAt>at;
    other.sort((a,b)=>Number(active(b))-Number(active(a)));
    const saved={...run,at};
    // Never extend the signed run or the outbox with local Workshop data.
    try{
      const appearance=car&&window.__polytrackNativeCarVisualHooks?.eventAppearance?.(car,run);
      if(appearance)saved.deviceAppearance=appearance;
    }catch{} // Missing cosmetic evidence must not cost the player their replay.
    cacheWrite(REPLAYS,[saved,...other.slice(0,7)]);
    try{bridge.eventRecordingName?.(run.accountId,run,true);}catch{}
  }
  function localReplayRows(){
    let raw;try{raw=localStorage.getItem(REPLAYS);}catch{return [];}
    if(raw?.length>600000){replayRowsLoaded=true;replayRowsRaw=null;replayRowsCache=[];return replayRowsCache;}
    if(!replayRowsLoaded||raw!==replayRowsRaw){
      replayRowsLoaded=true;replayRowsRaw=raw;
      try{const parsed=raw===null?[]:JSON.parse(raw);replayRowsCache=Array.isArray(parsed)?parsed:[];}catch{replayRowsCache=[];}
    }
    return replayRowsCache;
  }
  function getOwnReplay(periodId,preview){
    const period=preview||knownPeriods.get(periodId)||(catalog.periods||[]).find(p=>p.id===periodId),accountId=bridge.accountId();if(!period)return null;
    if(preview&&bridge.eventTabMatches?.(accountId)===false)return null;
    const best=localBest(period),row=localReplayRows().slice(0,8).find(row=>row&&typeof row==='object'&&row.periodId===periodId&&row.accountId===accountId&&row.trackId===period.trackId&&row.attemptId===best?.attemptId&&row.timeMs===best?.timeMs);
    if(!best||!row||typeof row.attemptId!=='string'||!row.attemptId.length||row.attemptId.length>128||row.attemptId!==best.attemptId||row.timeMs!==best.timeMs||row.frames!==row.timeMs||!Number.isSafeInteger(row.frames)||row.frames<1||row.frames>300000||typeof row.replay!=='string'||!row.replay.length||row.replay.length>65536||!/^[A-Za-z0-9_-]+$/.test(row.replay)||typeof row.carStyle!=='string'||row.carStyle.length>256)return null;
    const shown=!preview&&eventDisplayRows(period,{onlyVerified:nativeView?.onlyVerified===true}).rows.find(entry=>entry.accountId===accountId);if(shown&&shown.timeMs<row.timeMs)return null;
    const receipt=ownReceipts.get(periodId+'_'+accountId);if(!preview&&receipt?.attemptId===row.attemptId&&['mismatch','unavailable_final','expired','rejected'].includes(receipt.status))return null;
    return Object.freeze({...row,source:'local-event-recording'});
  }
  function timedDeviceBest(period,owner){
    const best=bestRecords[period.id+'_'+owner];
    return best&&best.accountId===owner&&best.trackId===period.trackId&&best.periodId===period.id&&
      Number.isSafeInteger(best.at)&&best.at>=period.startsAt&&best.at<period.endsAt&&best.at<=now()&&
      Number.isSafeInteger(best.timeMs)&&best.timeMs>0&&best.timeMs<=EVENT_TIME_LIMIT?best:null;
  }
  function syncKodubRecord(card=document.querySelector('.sq-kodub-weekly')){
    const timer=card?.querySelector('.personal-best');
    if(!timer)return;
    const period=bridge.normalKodubPeriod?.(),[track,end]=String(card.dataset.kodubIdentity||'').split('@');
    if(!interimFor(period)||period.kind!=='kodub'||period.id!=='kodub_'+period.endsAt||
       track!==period.trackId||Date.parse(end)!==period.endsAt)return;
    // This timer opens the event. Use the finish metadata, not the all-time PB
    // or the replay store. Playback still requires the exact retained recording.
    if(card.dataset.eventTrack!==period.trackId)card.dataset.eventTrack=period.trackId;
    const owner=bridge.accountId(),matches=bridge.eventTabMatches?.(owner)!==false;
    const local=matches&&timedDeviceBest(period,owner);
    const published=matches&&standingsPreview.get(period,owner);
    const record=published&&(!local||published.timeMs<local.timeMs)?published:local;
    const text=record?time(record.timeMs):'---';
    if(timer.children.length===1&&timer.firstChild?.children?.[1]?.textContent===text)return;
    renderEventPersonalBest(timer,{timeText:text,hasRecord:!!record,timeOnly:true});
  }
  function renderCachedCar(button,style,drain=true){
    const image=button.querySelector('.image-container img');
    if(!image)return true;
    const current=carLoadRequests.get(button);
    if(current?.view===nativeView&&current.style===style)return true;
    let label=button.querySelector('.sq-event-car-unavailable');if(!label){label=document.createElement('small');label.className='sq-event-car-unavailable';image.after(label);}label.textContent='Car unavailable';label.hidden=false;image.hidden=true;
    image.alt='Car unavailable';image.title='No cached car available';
    const placeholder=()=>{image.onload=null;image.onerror=()=>{image.hidden=true;};image.src='images/car_thumbnail_placeholder.png';image.hidden=false;};
    placeholder();
    if(!style)return;
    const view=nativeView,request={view,style,active:true};carLoadRequests.set(button,request);
    view.carLoadTimers||=new Map();
    const finish=()=>{request.active=false;clearTimeout(view.carLoadTimers.get(button));view.carLoadTimers.delete(button);};
    const unavailable=()=>{finish();image.alt='Car unavailable';image.title='Car preview unavailable; native placeholder, not this racer\'s car';label.hidden=false;label.textContent='Car unavailable';if(typeof carImages.get(style)==='string')carImages.delete(style);placeholder();};
    const armDeadline=delay=>{clearTimeout(view.carLoadTimers.get(button));view.carLoadTimers.set(button,setTimeout(()=>{if(request.active){unavailable();view.carObserver?.unobserve(button);view.deferredCarRows.delete(button);}},delay));};
    // Include cold native startup once, then bounded warm jobs already in the queue.
    armDeadline(12000+6000*(renderQueue.length+rendering));
    image.alt='Loading car';image.title=view.interim?'Saved event car':'Cached profile car, not an event replay';label.textContent='Loading car';
    const applyImage=(src,view)=>{
      if(!request.active||!button.isConnected||nativeView!==view)return;
      if(!safeImage(src)){
        if(view===nativeView&&view?.board?.contains(button)&&typeof button.getClientRects==='function'&&!button.getClientRects().length){finish();carLoadRequests.delete(button);image.alt='Loading cached car';label.textContent='Loading car';view.deferredCarRows.add(button);return;}
        unavailable();return;
      }
      view?.carObserver?.unobserve(button);view?.deferredCarRows?.delete(button);
      armDeadline(8000);
      image.onload=()=>{if(!request.active)return;finish();image.hidden=false;label.hidden=true;};
      image.onerror=unavailable;
      image.src=src;image.alt=view.interim?'Saved event car':'Cached profile car';
      if(image.complete&&image.naturalWidth>0)image.onload();
    };
    let cached=carImages.get(style);
    if(typeof cached==='string'){applyImage(cached,nativeView);return true;}
    let job=cached;if(job&&job.view!==nativeView)job=null;
    if(!job){if(renderQueue.length>=12){finish();carLoadRequests.delete(button);image.alt='Loading cached car';label.textContent='Loading car';return false;}let resolve;const promise=new Promise(done=>{resolve=done;});job={style,button,view:nativeView,subscribers:new Set(),resolve,promise};renderQueue.push(job);carImages.set(style,job);if(carImages.size>200){const oldest=[...carImages].find(([,candidate])=>typeof candidate==='string');if(oldest)carImages.delete(oldest[0]);}if(drain)drainRenders();}
    job.subscribers.add(button);
    void job.promise.then(src=>applyImage(src,view));
    return true;
  }
  const replayContextActive=session=>session?.archive===true?archiveIntent===session&&bridge.accountId()===session.accountId:sessions.current()===session&&bridge.accountId()===session.accountId;
  function cancelPendingEventGroups(){
    // Individual actions invalidate the batch token, so release all its loading rows.
    for(const [id,target] of pendingGhosts)if(target.groupToken)pendingGhosts.delete(id);
  }
  const eventReplayKey=(session,period,row)=>(session.archive?'archive:':'live:')+period.trackId+'_'+period.id+'_'+row.accountId+'_'+row.timeMs+'_'+(row.pending?'waiting':'verified')+'_'+(row.runId||'verified')+'_'+(row.replayHash||'');
  const selectedEventRowBinding=row=>JSON.stringify(row&&[row.accountId,row.timeMs,row.runId||null,!!row.pending,row.replayHash||null,row.name,
    row.needsReview,row.reviewHold,row.excluded,row.unscored,row.status,row.verificationStatus,row.validationState,row.verifiedState,row.verified,row.eventRpEligible]);
  const selectionMatches=(selection,period,row,viewer)=>selection?.periodId===period.id&&selection.accountId===viewer&&selection.targetAccountId===row.accountId&&selection.targetTimeMs===row.timeMs&&selection.targetPending===!!row.pending&&selection.targetRunId===(row.runId||null)&&selection.targetReplayHash===(row.replayHash||null);
  function eventGhostSelection(session,period,row,viewer){
    return {periodId:period.id,accountId:viewer,targetAccountId:row.accountId,targetTimeMs:row.timeMs,targetPending:!!row.pending,targetRunId:row.runId||null,targetReplayHash:row.replayHash||null,
      ghost:preparedGhosts.get(eventReplayKey(session,period,row)+'_'+viewer)||null};
  }
  async function selectReplay(period,row,{silent=false}={}){
    if(archiveIntent?.interim)return false;
    const session=sessions.current()||archiveIntent,viewer=bridge.accountId(),readReplay=session?.archive?bridge.readArchivedReplay:bridge.readReplay;
    if(!session||session.periodId!==period.id||session.accountId!==viewer||typeof readReplay!=='function'||row.replayUnavailable===true)return false;
    ++topSelectionToken;++replayRequest;cancelPendingEventGroups();pendingGhosts.delete(row.accountId);
    if(selectionMatches(selectedGhosts.get(row.accountId),period,row,viewer)){
      selectedGhosts.delete(row.accountId);selectedGhost=[...selectedGhosts.values()].at(-1)||null;
      if(!silent)message('Event ghost unselected.');tick();return false;
    }
    const selection=eventGhostSelection(session,period,row,viewer);
    if(selectedGhosts.size>=10&&!selectedGhosts.has(row.accountId))selectedGhosts.delete(selectedGhosts.keys().next().value);
    selectedGhosts.set(row.accountId,selection);selectedGhost=selection;
    if(!silent)message(session.archive?'Archived replay selected. Use Watch to load it.':'Event replay selected. Use Play or Watch to load it.');
    tick();return true;
  }
  function clearEventGhostSelection(periodId,accountId,{render=true}={}){
    ++topSelectionToken;++replayRequest;
    for(const [id,row] of selectedGhosts)if(row.periodId===periodId&&row.accountId===accountId)selectedGhosts.delete(id);
    for(const [id,row] of pendingGhosts)if(row.periodId===periodId&&row.accountId===accountId)pendingGhosts.delete(id);
    selectedGhost=[...selectedGhosts.values()].at(-1)||null;
    if(render)tick();
  }
  function replayFailure(key){
    const failure=replayFailures.get(key);if(!failure)return null;
    if(failure.until>now())return failure.message;
    replayFailures.delete(key);return null;
  }
  function rememberReplayFailure(key,error){
    const delay=Number.isFinite(error?.retryAfterMs)?Math.max(60000,Math.min(900000,error.retryAfterMs)):60000;
    replayFailures.delete(key);replayFailures.set(key,{message:error?.message||'Event replay unavailable. Please try again later.',until:now()+delay});
    if(replayFailures.size>32)replayFailures.delete(replayFailures.keys().next().value);
  }
  async function prepareSelectedEventGhost(session,period,selection,row,current){
    if(!current()||!selectionMatches(selection,period,row||{},session.accountId)||row.replayUnavailable===true)throw Error('Selected replay no longer matches standings.');
    if(eventAwardRowRestricted(row))throw Error('Selected event replay is held or excluded.');
    if(row.pending?row.verified!==false||row.eventRpEligible!==false||row.verificationStatus!=='waiting':!eventRowVerified(row))throw Error('Selected event replay is no longer eligible.');
    if(row.pending&&!/^[a-f0-9]{64}$/.test(row.runId||''))throw Error('Pending event replay has no exact run binding.');
    const key=eventReplayKey(session,period,row),ghostKey=key+'_'+session.accountId;
    const failure=replayFailure(ghostKey);if(failure)throw Error(failure);
    try{
      const cached=preparedGhosts.get(ghostKey);if(cached)return cached;
      const readReplay=session.archive?bridge.readArchivedReplay:bridge.readReplay;
      const payload=replayCache.get(key)||await readReplay?.(period.id,row.accountId,row.pending?row.runId:null,{timeMs:row.timeMs,trackId:period.trackId,runId:row.runId||null,replayHash:row.replayHash});
      if(!current())throw Error('Event replay context changed.');
      if(!payload)throw Error(session.archive?'Saved archived replay is unavailable.':'Saved event replay unavailable.');
      const ghost=await preparePublishedEventGhost({require:bridge.require(),row:payload,period,entry:{...row,name:displayName(row)},viewer:session.accountId});
      if(!current())throw Error('Event replay context changed.');
      if(!ghost)throw Error('Saved event replay unavailable.');
      replayFailures.delete(ghostKey);replayCache.set(key,payload);preparedGhosts.set(ghostKey,ghost);
      if(replayCache.size>16)replayCache.delete(replayCache.keys().next().value);
      if(preparedGhosts.size>16)preparedGhosts.delete(preparedGhosts.keys().next().value);
      return ghost;
    }catch(error){if(current())rememberReplayFailure(ghostKey,error);throw error;}
  }
  async function selectEventRows(first,last,fromTop=false,explicitRows=null){
    if(archiveIntent?.interim){
      const view=nativeView,practice=view?.practice;
      if(!practice||view.interim!==archiveIntent.interim)return;
      // A digit addresses a visible button. A range must count the same private
      // PB as row one without adding it to the published field or top shortcuts.
      if(!fromTop&&!explicitRows&&view.page===0&&view.personal&&
         view.board.querySelector(':scope > .container > button.main')?.dataset.sqEventDevice==='true'){
        if(!view.personal.current())return;
        const mine=view.personal.row;
        const range=[mine,...practice.rows.slice(0,9)].slice(first-1,last);
        // If both attempts are in range, use the first one (one car per owner).
        practice.group(first===1?range.filter(row=>row===mine||row.accountId!==mine.accountId):range);
        return;
      }
      const offset=fromTop?0:view.page*20;
      practice.group((explicitRows||practice.rows.slice(offset+first-1,offset+last)).slice(0,10));
      if(fromTop)view.changePage?.(0);
      return;
    }
    const view=nativeView,session=sessions.current()||archiveIntent,accountId=bridge.accountId();
    if(!view||!session||session.periodId!==view.periodId||session.accountId!==accountId)return;
    const readReplay=session.archive?bridge.readArchivedReplay:bridge.readReplay;
    if(typeof readReplay!=='function'){message(session.archive?'Saved archived replay is unavailable.':'Saved event replay unavailable.');return;}
    const period=view.period||knownPeriods.get(view.periodId)||(catalog.periods||[]).find(row=>row.id===view.periodId);if(!period)return;
    const offset=fromTop?0:view.page*20,sourceRows=view.archive?view.visibleRows||archivePeriodCounts(period,view.snapshot).verifiedEntries:eventDisplayRows(period,{onlyVerified:view.onlyVerified}).rows;
    const chosen=(explicitRows||sourceRows.slice(offset+first-1,offset+last)).slice(0,10).map(row=>({...row}));
    const active=[...selectedGhosts.values()].filter(row=>row.periodId===period.id&&row.accountId===accountId);
    const same=chosen.length>0&&active.length===chosen.length&&chosen.every(row=>selectionMatches(selectedGhosts.get(row.accountId),period,row,accountId));
    if(fromTop)view.page=0;
    if(same){clearEventGhostSelection(period.id,accountId,{render:false});message('Event ghosts unselected.');tick();return;}
    if(!chosen.length){message('No playable replays in these places.');tick();return;}
    clearEventGhostSelection(period.id,accountId,{render:false});
    for(const row of chosen){const selection=eventGhostSelection(session,period,row,accountId);selectedGhosts.set(row.accountId,selection);selectedGhost=selection;}
    message(chosen.length+' event ghosts selected. '+(session.archive?'Use Watch to load them.':'Use Play or Watch to load them.'));tick();
  }
  function selectTopEventRows(count){return selectEventRows(1,count,true);}
  function selectEventRange(first,last){return selectEventRows(first,last,false);}
  function selectEventYouGroup(){
    const view=nativeView;if(!view)return;
    const rows=view.practice?.rows??(view.archive?view.visibleRows||archivePeriodCounts(view.period,view.snapshot).verifiedEntries:eventDisplayRows(view.period,{onlyVerified:view.onlyVerified}).rows);
    const chosen=rows.slice(0,9),mine=rows.find(row=>row.accountId===bridge.accountId());
    if(mine&&!chosen.some(row=>row.accountId===mine.accountId))chosen.push(mine);else if(rows[9])chosen.push(rows[9]);
    return selectEventRows(1,10,true,chosen);
  }
  async function prepareOwnEventGhostForAction(session,replay,current){
    if(!current())throw Error('Event replay context changed.');
    const best=bestRecords[session.periodId+'_'+session.accountId];
    const options={require:bridge.require(),row:{...replay},session:{...session},best:best&&{...best}};
    let ghost;
    try{ghost=prepareOwnEventGhost(options);}
    catch(error){
      if(error.code!=='EVENT_REPLAY_WORK_LIMIT')throw error;
      const workerBridge=getPlaybackWorkerBridge();
      if(!workerBridge)throw Error('Indexed event playback unavailable');
      const playbackEngine=await workerBridge.prepareEventRecording(options.row.replay,options.row.frames);
      if(!current())throw Error('Event replay context changed.');
      ghost=prepareOwnEventGhost({...options,playbackEngine});
    }
    if(!current())throw Error('Event replay context changed.');
    return ghost;
  }
  function raceGhosts(session,onlyVerified=false){
    const period=knownPeriods.get(session.periodId);
    if(period){const allowed=new Map(eventDisplayRows(period,{onlyVerified}).rows.map(row=>[row.accountId,row]));for(const [id,row] of selectedGhosts){const current=allowed.get(id);if(row.periodId===session.periodId&&(!current||row.targetTimeMs!==current.timeMs||row.targetRunId!==(current.runId||null)||row.targetPending!==!!current.pending||row.targetReplayHash!==(current.replayHash||null)))selectedGhosts.delete(id);}}
    const replay=bridge.supportsEventGhost?.()?getOwnReplay(session.periodId):null;let ownGhost=null;
    if(replay){
      const key=session.periodId+'_'+session.accountId,best=bestRecords[key],cached=preparedOwnGhosts.get(key);
      if(cached&&cached.trackId===session.trackId&&cached.attemptId===replay.attemptId&&cached.timeMs===replay.timeMs&&cached.frames===replay.frames&&cached.replay===replay.replay&&cached.carStyle===replay.carStyle&&cached.bestAttemptId===best?.attemptId&&cached.bestTimeMs===best?.timeMs)ownGhost=cached.ghost;
      else try{
        ownGhost=prepareOwnEventGhost({require:bridge.require(),row:replay,session,best});
        preparedOwnGhosts.delete(key);preparedOwnGhosts.set(key,{trackId:session.trackId,attemptId:replay.attemptId,timeMs:replay.timeMs,frames:replay.frames,replay:replay.replay,carStyle:replay.carStyle,bestAttemptId:best?.attemptId,bestTimeMs:best?.timeMs,ghost:ownGhost});
        if(preparedOwnGhosts.size>8)preparedOwnGhosts.delete(preparedOwnGhosts.keys().next().value);
      }catch{preparedOwnGhosts.delete(key);}
    }
    const selected=[...selectedGhosts.values()].filter(row=>row.periodId===session.periodId&&row.accountId===session.accountId).map(row=>row.ghost).filter(Boolean);
    const selectedSelf=selected.find(row=>row.isSelf);if(selectedSelf)ownGhost=selectedSelf;
    return {ownGhost,opponents:selected.filter(row=>!row.isSelf)};
  }
  function resumeRace(trackId,invokeNative){
    if(!eventIntent&&!sessions.current())return false;
    const session=sessions.current();
    if(!session||session.trackId!==trackId||session.accountId!==bridge.accountId()){message('This event replay cannot start a race after its event closes or racer changes.');return true;}
    if([...selectedGhosts.values()].some(row=>row.periodId===session.periodId&&row.accountId===session.accountId&&!row.ghost)){message('Use Event Play to load the selected ghosts before resuming.');return true;}
    const timed=competition.owns(session);
    if(bridge.snapshotOnly?.()&&!timed){message('Use Event Play to confirm entry.');return true;}
    if(timed&&!competition.live()){message('Entry changed. Reopen this event to race.');return true;}
    const ghosts=timed?competition.roster(session):raceGhosts(session,nativeView?.onlyVerified===true);
    if(!timed&&getOwnReplay(session.periodId)&&!ghosts.ownGhost){message('Use Event Play to prepare your local event PB before resuming.');return true;}
    try{bridge.startEventRace({...session,...ghosts,claimTimed:timed?competition.claim(session):null},invokeNative,()=>sessions.current()===session&&bridge.accountId()===session.accountId&&(!timed||competition.live()));}catch{message('Event race could not resume safely. Reopen Events.');}
    return true;
  }
  function watchEvent(){
    if(archiveIntent?.interim)return;
    const session=sessions.current()||archiveIntent;if(!session||session.accountId!==bridge.accountId())return;
    if(launching){message('Event Play is preparing the selected replays.');return;}
    if([...pendingGhosts.values()].some(row=>row.periodId===session.periodId&&row.accountId===session.accountId)){message('Selected replays are still loading. Wait or unselect them before watching.');return;}
    if(watchEvent.pending?.isCurrent())return watchEvent.pending.work;
    const job={isCurrent:()=>false};watchEvent.pending=job;
    // Watch must not use raceGhosts: it prunes selections before consent and reuses parsed ghosts.
    const work=(async()=>{
      try{
        const view=nativeView,root=document.querySelector('.track-info-ui'),period=view?.period||knownPeriods.get(session.periodId),token=replayRequest,page=view?.page,filter=view?.onlyVerified;
        const nativeWatch=root?.__pt062EventWatch;
        if(!root?.isConnected||nativeWatch?.version!==1||nativeWatch.trackId!==session.trackId||period?.id!==session.periodId||period.trackId!==session.trackId)throw Error('Event replay context changed. Reopen this track.');
        const selections=[...selectedGhosts.values()].filter(row=>row.periodId===session.periodId&&row.accountId===session.accountId);
        const own=!session.archive&&selections.length<10&&!selections.some(row=>row.targetAccountId===session.accountId)&&bridge.supportsEventGhost?.()?getOwnReplay(session.periodId):null;
        const boardRows=()=>session.archive?view?.visibleRows||archivePeriodCounts(period,view?.snapshot||session.snapshot).verifiedEntries:eventDisplayRows(period,{onlyVerified:view?.onlyVerified===true}).rows;
        const binding=selectedEventRowBinding;
        const entries=new Map(boardRows().map(row=>[row.accountId,{...row}]));
        const current=()=>watchEvent.pending===job&&replayContextActive(session)&&(session.archive||now()<session.endsAt)&&period.id===session.periodId&&period.trackId===session.trackId&&root.isConnected&&document.querySelector('.track-info-ui')===root&&root.__pt062EventWatch===nativeWatch&&nativeView===view&&view?.page===page&&view?.onlyVerified===filter&&replayRequest===token&&
          selections.length===[...selectedGhosts.values()].filter(row=>row.periodId===session.periodId&&row.accountId===session.accountId).length&&selections.every(row=>selectedGhosts.get(row.targetAccountId)===row)&&
          selections.every(row=>binding(boardRows().find(entry=>entry.accountId===row.targetAccountId))===binding(entries.get(row.targetAccountId)))&&(!own||JSON.stringify(getOwnReplay(session.periodId))===JSON.stringify(own));
        job.isCurrent=current;
        const candidates=selections.map(selection=>({selection,row:entries.get(selection.targetAccountId)||{name:selection.ghost?.nickname||'Racer'}}));
        if(own)candidates.unshift({own:true,row:{name:'Your event PB'},payload:own});
        if(!candidates.length){message(session.archive?'Select an archived replay first.':'Select an event replay first, or set a local event PB.');return;}
        const prepare=async item=>{
          if(item.own)return prepareOwnEventGhostForAction(session,item.payload,current);
          const {selection,row}=item;
          return prepareSelectedEventGhost(session,period,selection,row,current);
        };
        message('Checking selected replays for Watch...');
        const checked=await Promise.all(candidates.map(async item=>{try{const ghost=await prepare(item);return {...item,ghost};}catch(error){return {...item,error};}}));
        if(!current())return;
        const ready=checked.filter(item=>!item.error),failed=checked.filter(item=>item.error);
        if(!ready.length){message('No selected replay is ready to watch. Your selection is unchanged.');return;}
        if(ready.length>10){message('Watch supports up to 10 replays. Unselect extras to continue.');return;}
        if(failed.length){
          const accepted=await confirmPartialReplaySelection({document,ready,failed,isCurrent:current,source:'event',mode:'watch',returnFocus:root.querySelector('.side-panel button.watch')});
          if(!current())return;
          if(accepted!==true){message('Watch cancelled. Your selection is unchanged.');return;}
          // Recheck bytes, binding and live engine after the user has considered the choice.
          for(const item of ready)item.ghost=await prepare(item);
        }
        if(!current())return;
        const ghosts=ready.map(item=>item.ghost);
        const indexed=ghosts.filter(ghost=>ghost?.requiredPlaybackEngine);
        if(indexed.length){
          const workerBridge=getPlaybackWorkerBridge();if(!workerBridge)throw Error('Indexed event playback unavailable');
          await Promise.all(indexed.map(ghost=>workerBridge.prepareEventRecording(ghost.recording.serialize(),ghost.time.numberOfFrames)));
        }
        if(!current())return;
        if(session.archive)nativeWatch.open(ghosts);
        else{if(typeof bridge.watchEvent!=='function')throw Error('Event Watch is unavailable.');bridge.watchEvent(session,ghosts);}
        for(const item of ready)if(item.selection&&selectedGhosts.get(item.selection.targetAccountId)===item.selection)item.selection.ghost=item.ghost;
        // Remove only explicitly skipped selections, and only after the native handoff succeeds.
        for(const item of failed)if(item.selection&&selectedGhosts.get(item.selection.targetAccountId)===item.selection)selectedGhosts.delete(item.selection.targetAccountId);
        selectedGhost=[...selectedGhosts.values()].at(-1)||null;
      }catch(error){message(error.message||'Event replay could not open. Your selection is unchanged.');}
    })();
    job.work=work;
    void work.finally(()=>{if(watchEvent.pending===job)watchEvent.pending=null;});
    return work;
  }
  async function playEvent(){
    const session=sessions.current();if(!session||now()>=session.endsAt||session.accountId!==bridge.accountId()){message('This event is no longer open for this racer. Reopen Events to continue.');return;}if(launching)return;
    if(watchEvent.pending?.isCurrent()){message('Event Watch is preparing the selected replays.');return;}
    if([...pendingGhosts.values()].some(row=>row.periodId===session.periodId&&row.accountId===session.accountId)){message('Selected replays are still loading. Wait or unselect them before playing.');return;}
    if(typeof bridge.startEventRace!=='function'){message('Event Play is unavailable: safe event race launch is not connected. Normal PB ghosts will not be used.');return;}
    const root=nativeView?.root||document.querySelector('.track-info-ui');
    const nativeTrack=()=>root?.isConnected&&root===document.querySelector('.track-info-ui')&&root.__pt062EventWatch?.version===1&&root.__pt062EventWatch.trackId===session.trackId;
    if(!nativeTrack()){message('The event track is still opening. Please try Play again.');return;}
    const replay=getOwnReplay(session.periodId);let {ownGhost,opponents}=raceGhosts(session,nativeView?.onlyVerified===true);
    const view=nativeView,page=view?.page,filter=view?.onlyVerified;
    const token=replayRequest,selections=[...selectedGhosts.values()].filter(row=>row.periodId===session.periodId&&row.accountId===session.accountId);
    const period=knownPeriods.get(session.periodId);
    const binding=selectedEventRowBinding;
    const bindings=selections.map(selection=>binding(eventDisplayRows(period,{onlyVerified:nativeView?.onlyVerified===true}).rows.find(row=>row.accountId===selection.targetAccountId)));
    // Before dispatch, selections must stay exact. Native disposal may clear them after the click.
    let committed=false;
    const ownerVisit=bridge.previewVisit?.(),generation=bridge.normalEventSnapshotEpoch?.(),protectedEntry=bridge.snapshotOnly?.()===true;
    const handoffCurrent=()=>sessions.current()===session&&bridge.accountId()===session.accountId&&now()<session.endsAt&&
      (!protectedEntry||bridge.snapshotOnly?.()===true&&ownerVisit===bridge.previewVisit?.()&&generation===bridge.normalEventSnapshotEpoch?.());
    const current=()=>handoffCurrent()&&period?.id===session.periodId&&period.trackId===session.trackId&&nativeView===view&&view?.page===page&&view?.onlyVerified===filter&&nativeTrack()&&replayRequest===token&&
      selections.length===[...selectedGhosts.values()].filter(row=>row.periodId===session.periodId&&row.accountId===session.accountId).length&&
      selections.every((selection,index)=>selectedGhosts.get(selection.targetAccountId)===selection&&binding(eventDisplayRows(period,{onlyVerified:nativeView?.onlyVerified===true}).rows.find(row=>row.accountId===selection.targetAccountId))===bindings[index])&&JSON.stringify(getOwnReplay(session.periodId))===JSON.stringify(replay);
    launching=true;message(opponents.length?`Starting with ${opponents.length} selected event ghost${opponents.length===1?'':'s'}...`:ownGhost?'Starting with your event PB ghost...':'Starting event race...');
    try{
      // A nested HTMLElement.click() is suppressed while its original click is dispatching.
      await Promise.resolve();
      if(!nativeTrack()||!current())throw Error('Event launch context changed');
      if(replay&&!ownGhost&&!selections.some(selection=>selection.targetAccountId===session.accountId))
        ownGhost=await prepareOwnEventGhostForAction(session,replay,current);
      if(!current())return;
      const checked=await Promise.all(selections.map(async selection=>{
        const row=eventDisplayRows(period,{onlyVerified:filter===true}).rows.find(row=>row.accountId===selection.targetAccountId);
        try{return {selection,row,ghost:await prepareSelectedEventGhost(session,period,selection,row,current)};}
        catch(error){return {selection,row:row||{name:'Racer'},error};}
      }));
      if(!current())return;
      const ready=checked.filter(item=>!item.error),failed=checked.filter(item=>item.error);
      if(failed.length){
        if(!ready.length){message('No selected replay is ready to play. Your selection is unchanged.');return;}
        const accepted=await confirmPartialReplaySelection({document,ready,failed,isCurrent:current,source:'event',mode:'play',returnFocus:root.querySelector('.side-panel button.play')});
        if(!current()||accepted!==true){if(current())message('Play cancelled. Your selection is unchanged.');return;}
      }
      for(const item of ready)item.selection.ghost=item.ghost;
      const selectedSelf=ready.find(item=>item.ghost.isSelf);if(selectedSelf)ownGhost=selectedSelf.ghost;
      opponents=ready.map(item=>item.ghost).filter(ghost=>!ghost.isSelf);
      // Parsed ghosts outlive workers. Reauthorize only indexed inputs, using cached engine assets.
      const indexed=[ownGhost,...opponents].filter(ghost=>ghost?.requiredPlaybackEngine);
      if(indexed.length>11)throw Error('Too many indexed event ghosts');
      if(indexed.length){
        const workerBridge=getPlaybackWorkerBridge();if(!workerBridge)throw Error('Indexed event playback unavailable');
        const recordings=new Map(indexed.map(ghost=>[ghost.recording.serialize(),ghost.time.numberOfFrames]));
        await Promise.all([...recordings].map(([recording,frames])=>workerBridge.prepareEventRecording(recording,frames)));
      }
      if(!nativeTrack()||!current())throw Error('Event launch context changed');
      if(protectedEntry){
        const approval=await competition.authorize(view,current);
        if(!approval||!current())return;
        competition.attachEntry(session,approval,{ownGhost,opponents});
      }
      await bridge.startEventRace({...session,ownGhost,opponents,claimTimed:protectedEntry?competition.claim(session):null},()=>{
        if(!nativeTrack()||!current())throw Error('Event launch context changed');
        const play=root.querySelector('.side-panel button.play');if(!play||play.disabled)throw Error('Native Play is unavailable');
        let dispatched=false;const observed=()=>{dispatched=true;committed=true;};
        play.addEventListener('click',observed,{once:true,capture:true});
        nativePlayPermit=true;try{play.click();}finally{nativePlayPermit=false;play.removeEventListener('click',observed,true);}
        if(!dispatched)throw Error('Native Play click was not dispatched');
      },()=>committed?handoffCurrent():current());
      for(const item of ready)if(selectedGhosts.get(item.selection.targetAccountId)===item.selection)item.selection.ghost=item.ghost;
      for(const item of failed)if(selectedGhosts.get(item.selection.targetAccountId)===item.selection)selectedGhosts.delete(item.selection.targetAccountId);
      selectedGhost=[...selectedGhosts.values()].at(-1)||null;
    }
    catch{if(protectedEntry)competition.cancel(session);if(sessions.current()===session)message('Event race could not start safely. No normal PB ghost was loaded.');}
    finally{launching=false;}
  }
  const ownReceipts=new Map(),ownReceiptAt=new Map(),ownReceiptRequests=new Map();
  function invalidateReceipt(key){
    ownReceiptAt.delete(key);ownReceipts.delete(key);ownReceiptRequests.delete(key);
  }
  async function readReceipt(periodId,accountId){
    const key=periodId+'_'+accountId;
    if(bridge.snapshotOnly?.())return ownReceipts.get(key)||null;
    if(ownReceiptRequests.has(key))return ownReceiptRequests.get(key);
    if(ownReceiptAt.has(key)&&now()-ownReceiptAt.get(key)<60000)return ownReceipts.get(key);
    const at=now();ownReceiptAt.set(key,at);
    let pending;pending=(async()=>{
      try{
        const receipt=await bridge.readOwnStatus?.(periodId,accountId)??null;
        // A newly submitted PB invalidates the old in-flight receipt too.
        if(ownReceiptAt.get(key)===at&&ownReceiptRequests.get(key)===pending)ownReceipts.set(key,receipt);
        return receipt;
      }catch{return ownReceipts.get(key)||null;}
      finally{if(ownReceiptRequests.get(key)===pending)ownReceiptRequests.delete(key);}
    })();
    ownReceiptRequests.set(key,pending);return pending;
  }
  const retiredPreviews=new WeakMap();
  function retiredPlay(button){
    const root=button?.closest?.('.track-info-ui');
    return root&&retiredPreviews.has(root)&&retiredPreviews.get(root)===root.__pt062EventWatch;
  }
  function clearNativeView(){
    if(!nativeView)return;
    nativeView.identityAction?.remove();
    if(nativeView.root?.isConnected&&(nativeView.interim||!nativeView.archive)&&bridge.snapshotOnly?.()){
      const root=nativeView.root;
      retiredPreviews.set(root,root.__pt062EventWatch);
      const play=root.querySelector?.('.side-panel button.play');
      if(play&&root.__pt062EventWatch?.trackId===nativeView.period.trackId){
        play.title='Event changed. Go back and reopen the event.';
        play.setAttribute?.('aria-description',play.title);
      }
    }
    if(nativeView.interim)clearPreviewNotice();
    clearCarLoads(nativeView);
    if(nativeView.footerClickGuard)nativeView.nativeButtonWrapper?.removeEventListener('click',nativeView.footerClickGuard,true);
    nativeView.carObserver?.disconnect();nativeView.deferredCarRows?.clear();if(nativeView.contextMenuHandler)nativeView.board.removeEventListener('contextmenu',nativeView.contextMenuHandler);
    if(nativeView.nativeButtonWrapper){
      nativeView.eventBack?.replaceWith(nativeView.nativeBack);
      for(const [button,original] of nativeView.nativeButtons){
        for(const name of button.getAttributeNames())button.removeAttribute(name);
        for(const {name,value} of original.clone.attributes)button.setAttribute(name,value);
        button.onclick=original.onclick;
        button.disabled=original.disabled;
      }
      for(const child of [...nativeView.nativeButtonWrapper.children])if(!nativeView.nativeButtons.has(child))child.remove();
      nativeView.buttonPlaceholder.replaceWith(nativeView.nativeButtonWrapper);
    }
    nativeView.board.replaceChildren(nativeView.nativeMarkup);
    nativeView.board.classList.remove('sq-event-board','sq-active-preview');
    if(nativeView.nativeDisplay.value)nativeView.board.style.setProperty('display',nativeView.nativeDisplay.value,nativeView.nativeDisplay.priority);else nativeView.board.style.removeProperty('display');
    if(nativeView.nativeTitle)nativeView.board.title=nativeView.nativeTitle;else nativeView.board.removeAttribute('title');
    nativeView.pb?.remove();nativeView.pbTitle?.remove();
    if(nativeView.watch)nativeView.watch.disabled=nativeView.watchDisabled;
    nativeView.opponentsNote?.remove();
    nativeView.quickPractice=null;
    nativeView.root.classList.remove('sq-event-timed-panel');
    nativeView.root.classList.remove('sq-event-layout-ready');
    nativeView=null;
  }
  async function refreshNativeEventData(period,session){
    const accountId=bridge.accountId();
    try{await snapshot(period);await readReceipt(period.id,accountId);if(!session||!replayContextActive(session))return;if(nativeView)nativeView.signature='';syncNativeBoard(session);}
    catch{if(sessions.current()===session){message('Standings unavailable. Your event runs save locally.');if(nativeView)nativeView.signature='';syncNativeBoard(session);}}
  }
  function eventDisplayRows(period,{onlyVerified=false}={}){
    const accountId=bridge.accountId();
    const candidate=cache.get(period.id)||(!bridge.snapshotOnly?.()?read(STORE+'-'+period.id,null):null);
    const board=(candidate?._eventSnapshotEpoch===undefined||candidate._eventSnapshotEpoch===(bridge.normalEventSnapshotEpoch?.()??0))&&candidate?.period?.id===period.id&&candidate.period.trackId===period.trackId&&candidate.period.kind===period.kind&&Array.isArray(candidate.entries)?candidate:null;
    const local=localBest(period),receipt=ownReceipts.get(period.id+'_'+accountId);
    const remote=receipt&&['waiting','verified'].includes(receipt.status)&&Number.isSafeInteger(receipt.timeMs)&&receipt.timeMs>0?receipt:null;
    const rejectedLocal=local?.attemptId&&receipt?.attemptId===local.attemptId&&['mismatch','unavailable_final','expired','rejected'].includes(receipt.status);
    const provisional=!rejectedLocal&&local&&(!remote||local.timeMs<=remote.timeMs)?local:remote;
    const published=board?.entries.find(row=>row.accountId===accountId);
    const bound=provisional&&(provisional.accountId===undefined||provisional.accountId===accountId)&&
      (provisional.trackId===undefined||provisional.trackId===period.trackId)&&(provisional.periodId===undefined||provisional.periodId===period.id);
    const localRow=bound&&!pbPreviews.isBlocked(receipt)?{...provisional,accountId,name:published?.name||'You',pending:true,rank:null,
      source:remote&&remote.timeMs===provisional.timeMs&&remote.attemptId===provisional.attemptId?'submitted-event-recording':'local-event-recording',
      ...(validEventTimestamp(provisional.at,now())?{runAt:provisional.at}:{}),
      unscored:receipt?.attemptId===provisional.attemptId&&['mismatch','unavailable_final','expired','rejected'].includes(receipt?.status)}:null;
    const fields=eventSnapshotFields(board,{local:localRow,filterRows:bridge.filterRows,
      context:{trackId:period.trackId,event:true,maxRp:period.maxRp,complete:board?.complete===true}});
    const display=onlyVerified?fields.verified:fields.all;
    for(const row of display.rows)row.name=displayName(row);
    const previewOwn=pbPreviews.get({period,accountId,epoch:bridge.normalEventSnapshotEpoch?.()??0,board,local:localRow,blocked:!!rejectedLocal,receipt});
    const staticOwn=typeof standingsPreview!=='undefined'&&(!board||board.complete!==true||board.entries.some(row=>row.accountId===accountId))&&!rejectedLocal&&!pbPreviews.isBlocked(receipt)&&!board?.entries.some(row=>row.accountId===accountId&&pbPreviews.isBlocked(row))?standingsPreview.get(period,accountId,(previewOwn||localRow)?.timeMs):null;
    return {...display,board,previewOwn:previewOwn?.cachedPlacement?previewOwn:staticOwn||previewOwn,counts:fields.counts,sourceOwn:display.sourceRows.find(row=>row.accountId===accountId)};
  }
  function syncNativeArchiveBoard(view){
    const {period,snapshot}=view;
    const state=archiveSnapshotState(period,snapshot),bound=!!period.id&&!!period.trackId&&!!period.kind&&
      snapshot?.period?.id===period.id&&snapshot.period.trackId===period.trackId&&snapshot.period.kind===period.kind&&
      ['final','partial-final','non-final'].includes(state);
    const counts=archivePeriodCounts(period,bound?snapshot:null),archived=bound?counts.verifiedEntries:[];
    if(view.watch)view.watch.disabled=!bound||typeof bridge.watchEvent!=='function'||![...selectedGhosts.values()].some(row=>row.periodId===period.id&&row.accountId===view.accountId);
    const eligible=archived.filter(row=>row.needsReview!==true&&row.reviewHold!==true&&
      !['physicsVerified','replayIntegrityVerified','integrityVerified'].some(field=>row[field]===false));
    const savedRows=eligible.map(row=>{
      const saved=snapshot.entries.find(entry=>entry?.accountId===row.accountId&&entry.timeMs===row.timeMs);
      const originalRank=Number.isSafeInteger(saved?.rank)&&saved.rank>0?saved.rank:null;
      return {...row,name:displayName(row),rank:originalRank,originalRank,pending:false};
    });
    const filtered=bridge.filterRows?.(savedRows,{trackId:period.trackId,event:true,maxRp:period.maxRp,complete:state==='final'});
    let rows=filtered?.rows||savedRows;
    if(filtered?.active||bound&&eligible.length!==snapshot.entries.length){
      rows=[...rows].sort((a,b)=>a.timeMs-b.timeMs||String(a.accountId).localeCompare(String(b.accountId)));
      let rank=0;rows=rows.map((row,index)=>{if(!index||row.timeMs!==rows[index-1].timeMs)rank=index+1;return {...row,rank,groupRank:rank};});
    }
    view.visibleRows=rows;
    const paging=eventPagination(rows.length,view.page);view.page=paging.page;
    const source=snapshot?._publicBackup?'Snapshot data':snapshot?.saved?'Cached data':'Saved event data';
    const label=!bound?'Standings unavailable':state==='final'?'Frozen final event standings':state==='partial-final'?'Saved partial final event standings':'Saved non-final event standings';
    const description=!bound?'Saved standings do not match this event and track.':state==='final'
      ?'Frozen final event standings as saved. Practice uses the separate ordinary track leaderboard and does not change Event RP.'
      :state==='partial-final'?'Only part of the final event standings was saved. Missing ranks and Event RP are unknown.'
      :'Final standings are unavailable. These are saved event results, not final awards or the ordinary practice leaderboard.';
    const signature=JSON.stringify([bridge.identityRevision?.(),bridge.filterRevision?.(),view.page,snapshot?.updatedAt,state,bound,counts.racers,source,rows.map(row=>[row.accountId,row.rank,row.originalRank,row.timeMs,row.name,row.rp,row.submittedAt,row.receivedAt,row.runAt,row.verifiedAt,row.pbAt,row.runCreatedAt,row.createdAt,row.uploadId,row.replayUnavailable===true])]);
    for(const button of view.board.querySelectorAll(':scope > .container > button.main')){const selected=selectedGhosts.get(button.dataset.eventAccountId),pending=pendingGhosts.get(button.dataset.eventAccountId),matches=row=>row?.periodId===period.id&&row.accountId===view.accountId&&row.targetTimeMs===Number(button.dataset.eventTime);const active=matches(selected),busy=matches(pending);button.classList.toggle('selected',!!(active||busy));button.classList.toggle('pending-selection',!!busy);button.setAttribute('aria-pressed',String(!!(active||busy)));button.setAttribute('aria-busy',String(!!busy));}
    if(signature===view.signature)return;
    view.signature=signature;view.board.title=description;
    view.board.querySelector('h2').textContent=label;
    view.board.querySelector('h3').textContent=eventName(period.kind)+' archive';
    view.board.querySelector('h3').title=source+': '+description;
    view.board.querySelector('.total-players').textContent=rows.length+' saved result'+(rows.length===1?'':'s')+
      (counts.racers===null?'':' / '+counts.racers+' event entrant'+(counts.racers===1?'':'s'))+' | '+rows.length+' verified displayed | '+label+' | '+source+(filtered?.active?' | personal filters':'')+' | Page '+(view.page+1)+' of '+paging.pageCount;
    const container=view.board.querySelector('.container');container.replaceChildren();
    for(const row of rows.slice(view.page*20,view.page*20+20)){
      const renderer=view.board.__pt062EventRows;if(renderer?.version!==1)break;
      const runAt=eventDisplayRunAt(row,now());
      const button=renderer.render(container,nativeEventRow({...row,rank:row.rank??''},view.accountId,runAt||now()));button.type='button';button.dataset.eventAccountId=row.accountId;button.dataset.eventTime=String(row.timeMs);button.dataset.eventRunId=row.runId||'';button.dataset.eventPending='false';const playable=row.replayUnavailable!==true&&typeof bridge.readArchivedReplay==='function';button.tabIndex=playable?0:-1;button.setAttribute('aria-disabled',String(!playable));button.setAttribute('aria-pressed','false');button.setAttribute('aria-busy','false');button.title=playable?'Select this archived replay. It will not submit an event result.':'Saved archived replay is unavailable.';if(playable)button.onclick=()=>void selectReplay(period,row);
      button.querySelector('.left p:not(.position)').classList.add('event-time');
      const state=button.querySelector('.verified-state');decorateEventRowPresentation(button,row,now());
      if(row.rank===null){const position=button.querySelector('.left .position');position.textContent='Rank unavailable';position.title='No rank was saved for this event result.';}
      const actions=event=>{if(typeof bridge.racerActions!=='function')return;event.preventDefault();event.stopPropagation();const rect=button.getBoundingClientRect();bridge.racerActions(row,{clientX:event.clientX||rect.left+rect.width/2,clientY:event.clientY||rect.top+rect.height/2});};button.oncontextmenu=actions;button.onkeydown=event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')actions(event);};
      const points=document.createElement('span');points.className='sq-event-earned-rp';
      const award=publishedEventAwardPresentation(row),isFinal=snapshot.archived===true;
      if(award.status==='awarded'){
        points.textContent=award.score+' ERP'+(isFinal?'':' (saved)');
        points.title=isFinal?'Event RP from saved final standings.':'Event RP from a non-final capture, not a final award.';
      }else{
        points.textContent=award.status==='held'?'ERP held':'ERP unavailable';
        points.title=award.status==='held'?award.title:'No verified Event RP amount is available for this saved result.';
      }
      state.prepend(points);
      if(row.replayUnavailable===true)decorateArchivedReplayUnavailable(state,row);bridge.decorateRacer?.(button,row);
    }
    if(!rows.length){const empty=document.createElement('p');empty.className='error-message';empty.textContent=!bound?description:state==='final'?'No verified results are present in the saved final standings.':'No verified results are present in this saved capture. Final results are not known.';container.append(empty);}
    renderEventPagination(view,rows.length,()=>syncNativeArchiveBoard(view));
  }
  function canPlaySaved(view,button){
    const binding=view.root.__pt062EventWatch;
    return !dialog&&nativeView===view&&view.root.isConnected&&document.querySelector('.track-info-ui')===view.root&&
      archiveIntent?.interim===view.interim&&!view.interim.playing&&
      binding?.version===1&&binding.trackId===view.period.trackId&&
      button===view.root.querySelector('.side-panel button.play')&&view.interim.access.current();
  }
  function bindSavedPractice(view,session){
    view.identityAction?.remove();
    const {interim,period,accountId}=session;
    const {access,result,capture}=interim,root=view.root,native=root.__pt062EventWatch;
    const visit=()=>archiveIntent===session&&session.interim===interim&&interim.access===access&&
      interim.result===result&&interim.capture===capture&&bridge.accountId()===accountId&&
      access.current()&&now()<period.endsAt&&native.trackId===period.trackId;
    const current=()=>visit()&&nativeView===view&&root.isConnected&&
      document.querySelector('.track-info-ui')===root&&root.__pt062EventWatch===native;
    const checkGhosts=async ghosts=>{
      const indexed=ghosts.filter(ghost=>ghost.requiredPlaybackEngine);
      if(!indexed.length)return;
      const worker=getPlaybackWorkerBridge();
      if(!worker)throw Error('Indexed playback unavailable');
      await Promise.all(indexed.map(ghost=>worker.prepareEventRecording(ghost.recording.serialize(),ghost.time.numberOfFrames)));
    };
    const authorize=async(ghosts,mode)=>{
      await checkGhosts(ghosts);
      if(!current())return false;
      if(mode!=='race')return null;
      return await competition.authorize(view,current)||false;
    };
    view.savedAccess=access;
    view.legacyPractice=typeof native.practice!=='function';
    view.resetSavedCars=()=>{
      view.carObserver?.disconnect();
      view.deferredCarRows.clear();
      clearCarLoads(view);
      view.carStyles=new WeakMap();
    };
    view.savedCar=(button,style)=>observeEventCar(view,button,style,renderCachedCar);
    function deviceReplay(){
      // Keep the device recording separate from captured rows, totals and scoring.
      const saved=getOwnReplay(period.id,period);
      const key=period.id+'_'+accountId;
      view.deviceBest=bridge.eventTabMatches?.(accountId)!==false&&timedDeviceBest(period,accountId);
      const matchesSave=()=>{
        const row=getOwnReplay(period.id,period);
        return current()&&row&&row.attemptId===saved.attemptId&&row.replay===saved.replay&&
          row.carStyle===saved.carStyle&&row.timeMs===saved.timeMs&&row.frames===saved.frames;
      };
      const personal=view.personal=saved&&saved.endsAt===period.endsAt&&
        saved.finishedAt>=period.startsAt&&saved.finishedAt<period.endsAt&&!view.legacyPractice?{
        row:Object.freeze({accountId,periodId:period.id,trackId:period.trackId,timeMs:saved.timeMs,
          name:bridge.eventRecordingName?.(accountId,saved)||displayName({accountId}),
          attemptId:saved.attemptId,submittedAt:saved.finishedAt,pending:true,verified:false,
          source:'local-event-recording'}),
        proof:{carStyle:saved.carStyle},current:matchesSave,
        replayHash:bestRecords[key]?.replayHash,
        async read(wanted){
          if(!matchesSave()||!wanted())return null;
          const best=bestRecords[key],binding=await eventLocalReplayBinding(best,period,accountId,[saved]);
          if(!binding||!matchesSave()||!wanted()||best.replayHash&&binding.replayHash!==best.replayHash)return null;
          return saved;
        }
      }:null;
      view.publishedSelf=bridge.eventTabMatches?.(accountId)!==false&&capture?.rows.find(row=>row.accountId===accountId&&row.verified===true&&eventRowVerified(row)&&
        (row.periodId===undefined||row.periodId===period.id)&&(row.trackId===undefined||row.trackId===period.trackId));
      const published=view.publishedSelf;
      if(personal&&published?.timeMs===saved.timeMs){
        if(published.attemptId===saved.attemptId&&EVENT_RECORD_HASH.test(published.replayHash||'')&&
          personal.replayHash===published.replayHash)personal.row=published;
        // Interim rows omit attempt IDs. Only join the authenticated replay
        // index to this attempt's Worker receipt and the actual local recording.
        else{
          personal.published=published;
          personal.matches=async proof=>{
            // A reload may finish hashing the retained replay after the first paint.
            // Only an exact published attempt can join without the separate receipt index.
            if(matchesSave()&&published.attemptId===saved.attemptId&&EVENT_RECORD_HASH.test(published.replayHash||'')&&
               bestRecords[key]?.replayHash===published.replayHash)return true;
            if(!proof)return false;
            const receipt=ownReceipts.get(key);
            if(!matchesSave()||!receipt||!['waiting','verified'].includes(receipt.status)||
               published.attemptId!==undefined&&published.attemptId!==saved.attemptId||
               published.replayHash!==undefined&&published.replayHash!==proof?.replayHash||
               receipt.attemptId!==saved.attemptId||receipt.timeMs!==saved.timeMs||
               receipt.periodId!==period.id||receipt.accountId!==accountId||!EVENT_RECORD_HASH.test(receipt.runId||'')||
               proof?.runId!==receipt.runId||proof.accountId!==accountId||proof.timeMs!==saved.timeMs||
               proof.submittedAt!==published.submittedAt||proof.carStyle!==saved.carStyle)return false;
            const binding=await eventLocalReplayBinding(bestRecords[key],period,accountId,[saved]);
            return !!binding&&binding.replayHash===proof.replayHash&&matchesSave()&&ownReceipts.get(key)===receipt;
          };
          personal.redraw=()=>{view.signature='';syncNativeBoard(session);};
        }
      }
      return personal;
    }
    let personal=deviceReplay();
    const practice=view.practice=createSavedPractice({
      personal,
      rows:capture?.rows??[],current,filterRevision:()=>bridge.filterRevision?.(),
      connect:valid=>capture&&typeof native.practice==='function'?connectSavedPlayback(result,period,valid):null,
      styleValid:validCachedCarStyle,
      prepare:(row,proof,payload)=>{
        if(personal&&row===personal.row)return prepareOwnEventGhostForAction(session,payload,()=>current()&&personal.current());
        if(!eventRowVerified(row)||eventAwardRowRestricted(row)||row.verified!==true)throw Error('Ineligible event result');
        return preparePublishedEventGhost({require:bridge.require(),period,viewer:accountId,row:payload,
          entry:{...row,name:displayName(row),runId:proof.runId,replayHash:proof.replayHash}});
      },
      authorize,
      dispatch:(mode,ghosts,approval)=>{
        if(!current()||dialog||document.hidden||interim.playing||mode==='watch'&&typeof native.practice!=='function'||
           document.querySelector('.sq-extra-overlay:not([hidden]),.sq-partial-replay-dialog[open]'))throw Error('Practice changed');
        if(personal&&practice.has(personal.row)&&!personal.current())throw Error('Event replay changed');
        if(mode==='race'){
          if(!approval)throw Error('Missing event entry');
          competition.race(view,current,approval,ghosts);
          return;
        }
        const ownerVisit=bridge.previewVisit?.();
        if(typeof ownerVisit!=="string"||!ownerVisit)throw Error("Saved practice changed");
        const lifetime=Object.freeze({endsAt:period.endsAt,
          sameOwner:()=>interim.playing&&archiveIntent===session&&session.interim===interim&&
            interim.access===access&&interim.result===result&&interim.capture===capture&&
            bridge.accountId()===accountId&&bridge.previewVisit()===ownerVisit,
          leave:()=>{if(archiveIntent===session&&session.interim===interim&&interim.access===access){interim.playing=false;archiveIntent=null;}}
        });
        interim.playing=true;
        try{native.practice(mode,ghosts,()=>interim.playing&&visit(),checkGhosts,lifetime);}
        catch(error){interim.playing=false;throw error;}
      },
      changed:()=>{if(view.practice===practice&&current())view.refreshPractice?.();}
    });
    view.refreshDevice=()=>{
      if(!current()||personal?.current())return;
      if(!personal&&!view.deviceBest&&!timedDeviceBest(period,accountId)&&!getOwnReplay(period.id,period))return;
      personal=deviceReplay();
      practice.replacePersonal(personal);
      view.entryMessage='Event leaderboard';
      view.signature='';
      competition.restore(view,current);
      syncNativeBoard(session);
    };
    view.entryMessage='Event leaderboard';
    competition.restore(view,current);
    void practice.init();
  }
  function syncNativeBoard(session){
    const root=document.querySelector('.track-info-ui');
    if(session?.interim){
      // Native Play removes the preview during practice. Keep captured()'s
      // no-submit guard until native Back/leave or a new track takes ownership.
      if(!root&&session===archiveIntent&&session.interim.playing){
        session.interim.mounted=false;clearNativeView();return;
      }
      const current=session===archiveIntent&&isTrackNavigationCurrent(session.trackId,session.accountId);
      const binding=root?.__pt062EventWatch;
      const matched=binding?.version===1&&binding.trackId===session.trackId;
      if(!current||!matched){
        if(session===archiveIntent&&(!current||session.interim.mounted||!session.interim.opening&&root))archiveIntent=null;
        clearNativeView();return;
      }
    }
    if(!session||!root){clearNativeView();return;}
    const period=session.period||knownPeriods.get(session.periodId)||(catalog.periods||[]).find(p=>p.id===session.periodId);
    if(!period)return;
    const accountId=bridge.accountId();
    if(accountId!==session.accountId){clearNativeView();return;}
    if(nativeView&&(nativeView.root!==root||nativeView.periodId!==period.id||nativeView.accountId!==accountId||
       nativeView.interim!==session.interim))clearNativeView();
    if(!nativeView){
      const original=root.querySelector(':scope > .leaderboard-ui:not(.sq-event-board)');
      if(!original)return;
      if(statusText==='Opening event track...')message('');
      const archiveMode=session.archive===true,nativeBack=original.querySelector('button.back'),nativeDisplay={value:original.style.getPropertyValue('display'),priority:original.style.getPropertyPriority('display')},nativeTitle=original.getAttribute('title');
      const nativeMarkup=document.createDocumentFragment();while(original.firstChild)nativeMarkup.append(original.firstChild);
      const board=original;board.classList.add('sq-event-board');root.classList.add('sq-event-layout-ready');
      document.getElementById('polytrackTrackFreshness')?.remove();
      if(!session.interim)board.title=archiveMode?'Frozen archived standings. Practice runs are not submitted.':'A number toggles one event ghost. T then a number selects the top group. Hold two numbers for a range. C clears ghosts.';
      board.style.setProperty('display','flex','important');
      board.append(nativeMarkup.cloneNode(true));
      board.querySelector('.total-players').classList.remove('fade-in');
      if(session.interim)board.classList.add('sq-active-preview');
      else board.querySelector('h2').textContent=archiveMode?'Archived event leaderboard':'Event leaderboard';
      let buttonWrapper=board.querySelector('.button-wrapper'),nativeButtonWrapper=null,buttonPlaceholder=null,nativeButtons=null,eventBack=null;
      // The ordinary board can still disable its own pin after an async lookup.
      // Keep the cloned footer for saved previews; Back forwards to nativeBack.
      if(!archiveMode&&!session.interim){
        nativeButtonWrapper=nativeMarkup.querySelector('.button-wrapper');
        if(nativeButtonWrapper){
          nativeButtons=new Map([...nativeButtonWrapper.children].map(button=>[button,{clone:button.cloneNode(true),onclick:button.onclick,disabled:button.disabled}]));
          eventBack=nativeBack.cloneNode(true);
          nativeBack.replaceWith(eventBack);
          buttonPlaceholder=document.createComment('native leaderboard controls');
          nativeButtonWrapper.replaceWith(buttonPlaceholder);
          buttonWrapper.replaceWith(nativeButtonWrapper);
          buttonWrapper=nativeButtonWrapper;
        }
      }
      if(archiveMode){buttonWrapper.querySelectorAll('button:not(.back)').forEach(button=>button.remove());bridge.filterButton?.(buttonWrapper);}
      else if(session.interim){
        const verified=buttonWrapper.querySelector('.only-verified');
        if(verified){
          verified.disabled=true;verified.classList.remove('disabled');verified.setAttribute('aria-pressed','true');
          verified.title='Only verified results were saved.';
        }
        bridge.filterButton?.(buttonWrapper);
        const findMe=buttonWrapper.querySelector('.icon-button.first');
        if(findMe){
          findMe.classList.add('sq-event-find-me');findMe.disabled=true;
          findMe.title='Find your saved event result';findMe.setAttribute('aria-label',findMe.title);
        }
      }
      else{
        const verified=buttonWrapper.querySelector('.only-verified');verified.classList.add('disabled');verified.setAttribute('aria-pressed','false');verified.title='Show only verified event runs';
        bridge.filterButton?.(buttonWrapper);const findMe=buttonWrapper.querySelector('.icon-button.first');findMe.disabled=false;findMe.classList.add('sq-event-find-me');findMe.title='Find your event result';findMe.setAttribute('aria-label','Find your event result');
        const refresh=document.createElement('button');refresh.type='button';refresh.className='button icon-button sq-event-refresh';refresh.setAttribute('aria-label','Refresh event standings');refresh.title='Refresh event standings';refresh.innerHTML='<img class="button-icon" src="images/refresh.svg" alt="">';board.querySelector('h2').append(refresh);
      }
      const side=root.querySelector('.side-panel'),watch=side?.querySelector('button.watch'),opponents=side?.querySelector('.opponents-container');let pbTitle=null,pb=null,opponentsNote=null;
      const racing=!archiveMode&&!session.interim;
      if(racing){pbTitle=document.createElement('div');pbTitle.className='personal-best-title sq-event-personal-title';pbTitle.textContent='Event personal best';pb=document.createElement('div');pb.className='personal-best sq-event-personal';pb.style.setProperty('display','flex','important');const normalPb=side?.querySelector('.personal-best-title');if(normalPb)normalPb.before(pbTitle,pb);opponentsNote=document.createElement('div');opponentsNote.className='opponents-container sq-event-opponents';opponentsNote.textContent='Event ghosts are not available. Normal PB ghosts are not used.';opponents?.after(opponentsNote);}
      if(session.interim&&side){
        root.classList.add('sq-event-timed-panel');
        pbTitle=document.createElement('div');pbTitle.className='personal-best-title sq-event-personal-title';
        pbTitle.textContent='Event personal best';
        pb=document.createElement('div');pb.className='personal-best sq-event-personal';
        const anchor=side.querySelector('.personal-best')||side.querySelector('.personal-best-title');
        if(anchor)anchor.after(pbTitle,pb);else{side.prepend(pb);side.prepend(pbTitle);}
      }
      const contextMenuHandler=racing?event=>event.stopPropagation():null;
      const view=nativeView={root,board,nativeMarkup,nativeButtonWrapper,buttonPlaceholder,nativeButtons,eventBack,nativeBack,nativeDisplay,nativeTitle,pb,pbTitle,watch,watchDisabled:watch?.disabled,opponents,opponentsNote,period,periodId:period.id,accountId,page:0,onlyVerified:false,signature:'',carStyles:new WeakMap(),archive:archiveMode,snapshot:session.snapshot,contextMenuHandler};
      retiredPreviews.delete(root);
      view.interim=session.interim;
      view.deferredCarRows=new Set();
      if((racing||view.interim)&&typeof IntersectionObserver==='function')view.carObserver=new IntersectionObserver(entries=>handleEventCarIntersections(view,entries,renderCachedCar),{root:board.querySelector('.container'),rootMargin:'50px'});
      if(racing&&bridge.snapshotOnly?.()){
        const visit=bridge.previewVisit?.(),epoch=bridge.normalEventSnapshotEpoch?.();
        // A finish can cross the deadline. Keep its explanation on the old
        // board without granting an active session or retrying a late run.
        view.resultCurrent=()=>nativeView===view&&view.root.isConnected&&
          bridge.previewVisit?.()===visit&&bridge.accountId()===accountId&&bridge.normalEventSnapshotEpoch?.()===epoch&&
          bridge.eventTabMatches?.(accountId)!==false&&session.trackId===period.trackId&&
          (sessions.current()===session||eventIntent===session&&competition.owns(session)&&now()>=session.endsAt);
        competition.restore(view,()=>view.resultCurrent()&&sessions.current()===session);
      }
      if(racing){board.addEventListener('contextmenu',contextMenuHandler);
        const verified=buttonWrapper.querySelector('.only-verified');verified.onclick=()=>{view.onlyVerified=!view.onlyVerified;verified.classList.toggle('disabled',!view.onlyVerified);verified.setAttribute('aria-pressed',String(view.onlyVerified));view.page=0;view.signature='';view.quickSignature='';syncNativeBoard(session);};
        const findMe=buttonWrapper.querySelector('.sq-event-find-me');findMe.onclick=()=>{const index=eventDisplayRows(period,{onlyVerified:view.onlyVerified}).rows.findIndex(row=>row.accountId===accountId);if(index<0){message(view.onlyVerified?'Your run is not verified yet. Turn off Only verified to see it.':'Your event result is not in these loaded standings.');return;}view.page=Math.floor(index/20);view.signature='';view.quickSignature='';syncNativeBoard(session);const mine=board.querySelector('button.main.self');mine?.scrollIntoView({block:'nearest'});mine?.focus({preventScroll:true});};
        board.querySelector('.sq-event-refresh').onclick=async()=>{const button=board.querySelector('.sq-event-refresh');button.disabled=true;profilesAt=0;view.carRendererRetryAt=0;try{await snapshot(period,true);await readReceipt(period.id,accountId,true);if(nativeView!==view||bridge.accountId()!==accountId||sessions.current()!==session)return;view.signature='';syncNativeBoard(session);}catch{if(nativeView===view)message('Event standings could not refresh. Your saved event PB is unchanged.');}finally{button.disabled=false;}};
      }
      if(!archiveMode&&nativeButtonWrapper){
        view.footerClickGuard=event=>{
          const button=event.target.closest?.('.only-verified,.sq-event-find-me');
          if(!button||!nativeButtonWrapper.contains(button)||nativeView!==view)return;
          event.preventDefault();event.stopImmediatePropagation();button.onclick?.call(button,event);
        };
        nativeButtonWrapper.addEventListener('click',view.footerClickGuard,true);
      }
      board.querySelector('.back').onclick=event=>{
        if(nativeView!==view||!board.isConnected||bridge.accountId()!==view.accountId)return;
        // focusTrackFromRanked releases the previous panel with a synthetic Back.
        // Do not cancel the already validated destination or restore the old tab.
        if(event?.isTrusted===false&&view.interim&&nativeOpenPermit===archiveIntent&&
           archiveIntent?.interim?.opening&&archiveIntent.trackId!==session.trackId){
          clearNativeView();nativeBack?.click();return;
        }
        const request=++entryRequest;
        sessions.leave();eventIntent=null;if(view.archive||view.interim)archiveIntent=null;
        tick();nativeBack?.click();restoreTrackSelectionAfterBack(request,view.accountId);
      };
    }
    const view=nativeView;
    if(view.interim){
      if(view.savedAccess!==session.interim.access)bindSavedPractice(view,session);
      renderInterimStandings(view,bridge,periodName(period),()=>{
        if(nativeView===view&&archiveIntent===session)syncNativeBoard(session);
      });
      // Native load failures can replace the root without an intervening empty tick.
      if(!view.previewMounted){
        view.previewMounted=true;view.interim.mounted=true;view.interim.playing=false;
        const focus=document.activeElement;
        // Announce the saved practice status without making Space activate Back.
        const fromPicker=focus===view.interim.origin&&focus?.closest?.(
          '.track-selection-ui :is(.track > button,.sq-event-card,.sq-kodub-rollover-card,.sq-events-entry)');
        if(focus===document.body||!focus?.isConnected||fromPicker){
          const status=view.board.querySelector('h3');
          status.tabIndex=-1;
          status.focus({preventScroll:true});
        }
        view.interim.origin=null;
      }
      return;
    }
    if(view.archive){syncNativeArchiveBoard(view);return;}
    const feedback=view.resultCurrent?.()?view.entryMessage:'';
    const quickBoard=cache.get(period.id);
    if(quickBoard&&view.signature){
      const quickLocal=localBest(period),quickReceipt=ownReceipts.get(period.id+'_'+accountId);
      const selection=[...selectedGhosts.values()].filter(row=>row.periodId===period.id&&row.accountId===accountId).map(row=>[row.targetRunId,row.targetTimeMs,row.targetPending]);
      const pendingSelection=[...pendingGhosts.values()].filter(row=>row.periodId===period.id&&row.accountId===accountId).map(row=>[row.targetAccountId,row.targetRunId,row.targetTimeMs,row.targetPending,row.groupToken||0]);
      const quickSignature=JSON.stringify([bridge.identityRevision?.(),bridge.filterRevision?.(),quickBoard.updatedAt,quickBoard.saved,
        quickLocal?.attemptId,quickLocal?.timeMs,quickLocal?.needsReview,quickLocal?.reviewHold,quickLocal?.excluded,quickLocal?.unscored,quickLocal?.status,quickLocal?.verificationStatus,quickLocal?.validationState,quickLocal?.reason,
        quickLocal?.replayHash,quickLocal?.trackId,quickLocal?.periodId,
        quickReceipt?.attemptId,quickReceipt?.status,quickReceipt?.timeMs,quickReceipt?.reason,quickReceipt?.needsReview,quickReceipt?.reviewHold,quickReceipt?.excluded,quickReceipt?.unscored,quickReceipt?.verificationStatus,quickReceipt?.validationState,
        quickReceipt?.replayHash,quickReceipt?.runId,
        view.page,view.onlyVerified,Math.floor(now()/120000),selection,pendingSelection]);
      if(quickBoard===view.quickBoard&&quickSignature===view.quickSignature&&feedback===view.quickFeedback)return;
      view.quickFeedback=feedback;
      view.quickBoard=quickBoard;
      view.quickSignature=quickSignature;
    }
    const activeGhosts=[...selectedGhosts.values()].filter(row=>row.periodId===period.id&&row.accountId===accountId);
    if(view.watch)view.watch.disabled=typeof bridge.watchEvent!=='function'||!(getOwnReplay(period.id)||activeGhosts.length);
    const opponentsText=activeGhosts.length?`${activeGhosts.length} event ghost${activeGhosts.length===1?'':'s'} selected`:'Select racers to race their event runs.';
    if(view.opponentsNote.textContent!==opponentsText)view.opponentsNote.textContent=opponentsText;

    const display=eventDisplayRows(period,{onlyVerified:view.onlyVerified}),{board,filterResult,rows}=display,loading=!board&&!snapshotAttempts.get(period.id)?.error,mine=rows.find(row=>row.accountId===accountId)||display.previewOwn;
    const paging=eventPagination(rows.length,view.page);view.page=paging.page;
    if(filterResult?.active){const visible=new Set(rows.map(row=>row.accountId));for(const [id,row] of selectedGhosts)if(row.periodId===period.id&&!visible.has(id))selectedGhosts.delete(id);}
    let place=displayedRecordPlacement(period,mine,board);
    const placementSettings=readEventPlacementSettings();
    if(mine?.pending&&!mine.previewOnly&&place===null&&placementSettings.enabled&&placementSettings.policy!=='verified'&&!view.onlyVerified)
      place={rank:mine.rank,fieldSize:null,knownFieldSize:rows.length,provisional:true,policy:'all'};
    if(mine&&!mine.pending&&view.onlyVerified&&placementSettings.enabled)
      place={rank:mine.rank,fieldSize:rows.length,knownFieldSize:rows.length,provisional:false,policy:'verified',visibleField:true,originalRank:mine.originalRank};
    const placement=eventSidebarPlacementPresentation(place)||eventPreviewPlacementPresentation(mine);
    const receipt=ownReceipts.get(period.id+'_'+accountId),localRecord=localBest(period);
    const statusDescription=receipt||localRecord?receiptText(receipt,localRecord,period,{board,accountId}):statusText;
    // Selection changes do not alter standings. Avoid revalidating every car
    // style and serializing whole result objects on each input/menu tick.
    const signature=JSON.stringify([bridge.identityRevision?.(),bridge.filterRevision?.(),period.id,board?.updatedAt,board?.saved,board?._publicBackup,board?.complete,loading,Math.floor(now()/120000),view.page,view.onlyVerified,placement,display.previewOwn?.timeMs,rows.map(row=>[row.accountId,row.rank,row.originalRank,row.timeMs,row.runId,row.pending,row.rp,row.groupRp,row.name,row.carStyle,row.submittedAt,row.receivedAt,row.runAt,row.verifiedAt,row.pbAt,row.runCreatedAt,row.createdAt,row.uploadId])]);
    if(signature===view.signature){
      for(const button of view.board.querySelectorAll(':scope > .container > button.main')){
        const selectedRow=selectedGhosts.get(button.dataset.eventAccountId);
        const matches=row=>row?.periodId===period.id&&row.accountId===accountId&&row.targetTimeMs===Number(button.dataset.eventTime)&&row.targetRunId===(button.dataset.eventRunId||null)&&row.targetPending===(button.dataset.eventPending==='true');
        const pending=matches(pendingGhosts.get(button.dataset.eventAccountId)),selected=matches(selectedRow);
        if(button.classList.contains('selected')!==(selected||pending))button.classList.toggle('selected',selected||pending);
        if(button.classList.contains('pending-selection')!==pending)button.classList.toggle('pending-selection',pending);
        if(button.getAttribute('aria-pressed')!==String(selected||pending))button.setAttribute('aria-pressed',String(selected||pending));
        if(button.getAttribute('aria-busy')!==String(pending))button.setAttribute('aria-busy',String(pending));
      }
      const status=view.board.querySelector('.sq-event-inline-status');
      if(status&&status.textContent!==(feedback||statusDescription))status.textContent=feedback||statusDescription;
      return;
    }
    view.signature=signature;
    const styles=rows.map(row=>cachedCarStyle(row,period));
    view.board.querySelector('h3').textContent=eventName(period.kind)+' event · '+periodName(period);
    const sourceLabel=!board?(loading?'Loading standings':'Standings unavailable'):board._publicBackup?'Snapshot data'+(board.complete===false?' · partial':''):board.saved?'Saved standings':'Published standings';
    view.board.querySelector('h3').title=sourceLabel;
    const total=view.board.querySelector('.total-players');
    total.textContent=(!board?sourceLabel:eventFieldSummary(board,display.counts,view.onlyVerified)+' · '+sourceLabel)+(filterResult?.active?' - personal filters':'')+(board?` · Page ${view.page+1} of ${paging.pageCount}`:'');
    const reportedEntrants=[board?.racerCount,board?.period?.racerCount].find(value=>Number.isSafeInteger(value)&&value>=0);
    total.title=(board?`All-PB field: ${display.counts.all} players, ${display.counts.verifiedInAll} verified, ${display.counts.pending} pending. Verified-only field: ${display.counts.verified} players. `:'')+
      (reportedEntrants!==undefined?'Reported event entrants: '+reportedEntrants+'. ':'')+
      'One best PB per racer in each field. A newer pending PB may replace an older verified PB in All, while verified-only retains the verified PB. Pages contain only loaded results.';
    total.setAttribute('aria-label',total.textContent+'. '+total.title);
     const container=view.board.querySelector('.container');container.setAttribute('aria-busy',String(loading));view.carObserver?.disconnect();view.deferredCarRows.clear();clearCarLoads(view);container.replaceChildren();
    for(const [index,row] of rows.slice(view.page*20,view.page*20+20).entries()){
      const renderer=view.board.__pt062EventRows;
      if(renderer?.version!==1){const error=document.createElement('p');error.className='error-message';error.textContent='Reload the game to load the native event leaderboard.';container.append(error);break;}
      const runAt=eventDisplayRunAt(row,now());
      const button=renderer.render(container,nativeEventRow(row,accountId,runAt||now()));button.type='button';button.dataset.eventAccountId=row.accountId;button.dataset.eventTime=String(row.timeMs);button.dataset.eventRunId=row.runId||'';button.dataset.eventPending=String(!!row.pending);const playable=(!row.pending||/^[a-f0-9]{64}$/.test(row.runId||''))&&typeof bridge.readReplay==='function';button.tabIndex=playable?0:-1;button.setAttribute('aria-disabled',String(!playable));if(playable)button.onclick=()=>void selectReplay(period,row);
      const selectedRow=selectedGhosts.get(row.accountId),pendingRow=pendingGhosts.get(row.accountId),matches=target=>target?.periodId===period.id&&target.accountId===accountId&&target.targetTimeMs===row.timeMs&&target.targetRunId===(row.runId||null)&&target.targetPending===!!row.pending,selected=matches(selectedRow),pending=matches(pendingRow);
      button.classList.toggle('selected',!!(selected||pending));button.classList.toggle('pending-selection',!!pending);button.setAttribute('aria-pressed',String(!!(selected||pending)));button.setAttribute('aria-busy',String(!!pending));
      button.title=pending?'Loading and validating event replay...':row.pending?'Watch unverified recording. It earns no points until verified.':'Load this verified event PB replay. Older recordings may be unavailable.';
      button.querySelector('.left p:not(.position)').classList.add('event-time');
      const state=button.querySelector('.verified-state');decorateEventRowPresentation(button,row,now());
      decorateEventErpBadge(button,row,board,period,now());
      const actions=event=>{if(typeof bridge.racerActions!=='function')return;event.preventDefault();event.stopPropagation();const rect=button.getBoundingClientRect();bridge.racerActions(row,{clientX:event.clientX||rect.left+rect.width/2,clientY:event.clientY||rect.top+rect.height/2});};
      button.oncontextmenu=actions;button.onkeydown=event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')actions(event);};
      const stateIcon=state.querySelector('img');stateIcon.classList.add('sq-event-verification-icon');stateIcon.alt=row.pending?'Unverified recording':'Verified replay';
      bridge.decorateRacer?.(button,row);
      const style=styles[view.page*20+index];
      observeEventCar(view,button,style,renderCachedCar);
    }
    if(!rows.length){const empty=document.createElement('p');empty.className='error-message';empty.textContent=!board?(loading?'Loading standings…':'Standings are not in the saved data yet.'):view.onlyVerified?'No verified times yet. Turn off Only verified to see waiting runs.':'No event times yet. Play to set your event PB.';if(loading){empty.classList.add('sq-event-loading');empty.setAttribute('role','status');}container.append(empty);}
    const status=document.createElement('p');status.className='sq-event-inline-status';status.setAttribute('role','status');status.textContent=feedback||statusDescription;container.append(status);
    bridge.filterNotice?.(view.board,filterResult);
    renderEventPagination(view,rows.length,()=>syncNativeBoard(session));
    renderEventPersonalBest(view.pb,{timeText:mine?time(mine.timeMs):'---',placement,pending:!!mine?.pending,
      local:mine?.source==='local-event-recording',preview:!!mine?.previewOnly,
      unscored:!!mine?.unscored,hasRecord:!!mine});
  }

  function syncFinishPlace(){
    // Timed finishes keep the native animation. Receipt state cannot grant a place.
    if(!latestFinish||latestFinish.delivery||latestFinish.localOnly||bridge.snapshotOnly?.())return;
    const root=document.querySelector('.time-announcer-ui'),session=sessions.current()||eventIntent;
    if(!root||!session||latestFinish.periodId!==session.periodId||latestFinish.accountId!==bridge.accountId())return;
    const place=finishPlace(latestFinish);
    root.querySelector('.sq-event-finish-place')?.remove();
    const current=root.querySelector('.current'),position=current?.querySelector('.position');
    if(!position)return;
    const number=place?String(place.rank):'';
    const text=place?number.replace(/\B(?=(\d{3})+(?!\d))/g,'\u202f')+eventOrdinal(place.rank).slice(number.length):'';
    // Keep the native plain-text ordinal and its original ForcedSquare glyphs.
    if(position.textContent!==text||position.firstElementChild)position.textContent=text;
    if(current.classList.contains('show-position')!==!!place)current.classList.toggle('show-position',!!place);
    const detail=place?'Event place '+place.rank+(place.fieldSize===null?'':` of ${place.fieldSize}`)+(place.provisional?' (provisional)':''):'';
    if(position.title!==detail)position.title=detail;
  }
  function tick({cachedOnly=false}={}){
    syncFinishPlace();updateEventRefreshControl();
    if(!cachedOnly)void flush();
    const view=nativeView,at=now();
    if(view&&view.deferredCarRows.size&&at>=(view.nextDeferredCarRetryAt||0)){
      view.nextDeferredCarRetryAt=at+250;
      retryDeferredEventCarRenders(view,(button,style)=>renderCachedCar(button,style,false));
      drainRenders();
    }
    const ranked=document.getElementById('overallLeaderboardPanel');
    if(!cachedOnly&&ranked?.getClientRects().length&&getComputedStyle(ranked).display!=='none')void loadCatalog().catch(()=>{});
    for(const [kind,selector] of [['weekly','.weekly-cup'],['daily','.daily-card']]){
      const card=ranked?.querySelector(selector),button=card?.querySelector('.competition-feature-button');if(!button)continue;
      const matches=activePeriods().filter(p=>p.kind===kind),period=matches.length===1?matches[0]:null;
      const interim=interimFor(period);
      const signature=JSON.stringify([period?.id,period?.trackId,period?.endsAt,period?.maxRp,period?.scheduleOnly,!!interim]);if(button.dataset.eventBinding===signature)continue;button.dataset.eventBinding=signature;
      button.dataset.eventKind=kind;button.dataset.eventId=period?.id||'';button.removeAttribute('data-track-id');
      const kicker=kind==='weekly'?'WEEKLY EVENT':'DAILY EVENT';card.setAttribute('aria-label',kicker);button.setAttribute('aria-label',period?'Open '+kicker+': '+info(period.trackId).name:'Browse events: '+kicker+' unavailable');
      const put=(selector,text)=>{const node=button.querySelector(selector);if(node)node.textContent=text;};
      put('.competition-kicker',kicker);put('.competition-track-name',period?eventPeriodDisplayName(period,info,'footer'):'No active event');put('.competition-result',interim?'Event standings':period?eventRewardLabel(period):'Browse Events for availability');
      const result=button.querySelector('.competition-result');if(result){result.title=interim?'Read-only capture. Not live or final.':period?.scheduleOnly?'Only runs received before closing can qualify.':'';result.setAttribute('aria-label',result.textContent+(result.title?'. '+result.title:''));}
      if(!interim&&period?.scheduleOnly)button.setAttribute('aria-label',kicker+': '+info(period.trackId).name+'. '+eventRewardLabel(period)+'. '+(result?.title||'Event RP is not guaranteed.'));
      const image=button.querySelector('.competition-feature-image');if(image)image.innerHTML=period?bridge.thumbnail(period.trackId):'';
      const note=card.querySelector(':scope > small');if(note){
        if(period){const local=document.createElement('strong');local.textContent=reset(period);note.replaceChildren(document.createTextNode('Resets'),document.createElement('br'),local);note.title='Event ends '+new Intl.DateTimeFormat(undefined,{dateStyle:'full',timeStyle:'long'}).format(period.endsAt);}
        else note.textContent='Browse events for availability.';
      }
      button.removeAttribute('aria-disabled');if(period)knownPeriods.set(period.id,period);
    }
    const group=ensureFeaturedSection(document,featuredSelection?.isConnected?featuredSelection:null);
    const kodubCard=group?.querySelector('.sq-kodub-weekly'),kodubIdentity=kodubCard?.dataset.kodubIdentity;
    if(kodubCard&&kodubIdentity){
      const [trackId,endTime]=kodubIdentity.split('@'),p=activePeriods().find(p=>p.kind==='kodub'&&p.trackId===trackId&&p.endsAt===Date.parse(endTime));
      if(kodubCard.dataset.eventTrack!==trackId)kodubCard.dataset.eventTrack=trackId;if(kodubCard.dataset.eventId!==(p?.id||''))kodubCard.dataset.eventId=p?.id||'';
      const infoNode=kodubCard.querySelector('.track-of-the-week-info');
      if(infoNode){
        let reward=infoNode.querySelector('.sq-kodub-reward');if(!reward){reward=document.createElement('small');reward.className='sq-kodub-reward';infoNode.append(reward);}
        const text=p?eventRewardLabel(p):'Check saved standings';if(reward.textContent!==text)reward.textContent=text;
        const title=p?.scheduleOnly?'Only runs received before closing can qualify.':p?'Event RP uses scored event results.':'Select this track to check for saved standings. Only verified event results can earn Event RP.';
        if(reward.title!==title)reward.title=title;
        const label=text+'. '+title;if(reward.getAttribute('aria-label')!==label)reward.setAttribute('aria-label',label);
        syncKodubRecord(kodubCard);
      }
    }
    if(!cachedOnly&&group?.getClientRects().length){void standingsPreview.load();void loadCatalog().catch(()=>{});void loadPermanent();}
    const permanentNote=group?.querySelector('.sq-permanent-note');
    if(permanentNote){
      const reward=permanentReward();
      const text=reward.text+'\nPermanent event · no reset';
      if(permanentNote.textContent!==text)permanentNote.textContent=text;
      const title=reward.title;
      if(permanentNote.title!==title)permanentNote.title=title;
    }
    if(group&&!group.querySelector('.sq-events-entry')){const button=document.createElement('button');button.type='button';button.className='button sq-events-entry';button.textContent='Event standings';button.setAttribute('aria-label','Event standings');button.addEventListener('click',e=>{e.stopPropagation();void open();});group.append(button);}
    if(group&&activePeriods().length){
      let row=group.querySelector('.sq-event-track-buttons');if(!row){row=document.createElement('div');row.className='sq-event-track-buttons';group.append(row);}if(!row.dataset.bound){row.dataset.bound='true';row.addEventListener('click',e=>{const button=e.target.closest('[data-event-id]');if(button){e.stopPropagation();const p=activePeriods().find(p=>p.id===button.dataset.eventId);if(p)void race(p,{direct:true});}});}
      const featured=activePeriods().filter(p=>['weekly','daily'].includes(p.kind)).sort((a,b)=>['weekly','daily'].indexOf(a.kind)-['weekly','daily'].indexOf(b.kind));const signature=JSON.stringify(featured.map(p=>[p.id,p.trackId,p.endsAt,p.maxRp,recordMarkup(p),bridge.accountId()]));if(row.dataset.periods!==signature){row.dataset.periods=signature;row.innerHTML=cards(featured);
        for(const kind of ['weekly','daily'])if(!featured.some(p=>p.kind===kind)){
          const button=document.createElement('button');button.className='button sq-event-card';button.type='button';button.dataset.eventKind=kind;
          button.innerHTML='<strong>'+eventName(kind)+' event</strong><small>No active event available</small>';button.onclick=()=>void open();row.append(button);
        }}
    }else if(group){
      let row=group.querySelector('.sq-event-track-buttons');
      if(!row){row=document.createElement('div');row.className='sq-event-track-buttons';group.append(row);}
      const scheduleState=fetching?'loading':'unavailable';
      if(row.dataset.periods!==scheduleState){
        row.dataset.periods=scheduleState;row.replaceChildren();
        for(const kind of ['weekly','daily']){const button=document.createElement('button');button.className='button sq-event-card';button.type='button';button.dataset.eventKind=kind;
          button.innerHTML='<span class="sq-event-thumb" aria-hidden="true"></span><div class="sq-event-record">No record</div><span><small>'+eventName(kind)+' event</small><strong>'+(fetching?'Loading track...':'Events unavailable')+'</strong><span>Results offline</span><small>'+(fetching?'Checking event availability':'Open Events to retry')+'</small></span>';button.onclick=()=>void open();row.append(button);}
      }
    }
    const session=sessions.current()||eventIntent,activeChanged=document.body.classList.contains('sq-event-active')!==!!session;
    if(activeChanged)document.body.classList.toggle('sq-event-active',!!session);
    syncNativeBoard(session||archiveIntent);
    if(activeChanged)bridge.eventLayoutChanged?.();
  }
  // Without a loading dialog, Escape must also cancel a pending direct launch.
  window.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.defaultPrevented||event.repeat||dialog||nativeView)return;
    if(pendingPreview===entryRequest){entryRequest++;pendingPreview=null;}
    if(archiveIntent?.interim?.opening)archiveIntent=null;
  },true);
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.repeat||event.ctrlKey||event.altKey||event.metaKey||!nativeView?.board?.getClientRects().length||dialog||document.querySelector('.sq-extra-overlay:not([hidden]),.sq-partial-replay-dialog[open]'))return;
    const target=event.target;
    if(['INPUT','TEXTAREA','SELECT'].includes(target?.tagName)||target?.isContentEditable)return;
    if((event.key==='Enter'||event.key===' ')&&target?.closest?.('button,a[href],[role="button"]'))return;
    const board=nativeView.board,rows=[...board.querySelectorAll(':scope > .container > button.main')];
    if(eventDigitBoard!==board){eventDigitBoard=board;eventDigitsHeld.clear();eventDigitsConsumed.clear();eventTopPrefixUntil=0;eventTopHeld=false;}
    const currentPage=nativeView.page+1;
    const navigation=bridge.pageNavigation?.(event,board,currentPage,nativeView.pageCount||1);
    if(navigation){
      ++topSelectionToken;
      event.preventDefault();event.stopImmediatePropagation();
      if(navigation.page)nativeView.changePage?.(navigation.page-1);
      return;
    }
    if(nativeView.interim){
      if(!event.shiftKey&&!event.isComposing&&nativeView.quickPractice&&/^[rx]$/i.test(event.key)&&
        ![...document.querySelectorAll('dialog[open],[role="dialog"][aria-modal="true"],#personalRacerActions')].some(el=>
          el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden')&&
        ![target,document.activeElement].some(node=>node?.isContentEditable||node?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"]'))){
        event.preventDefault();event.stopImmediatePropagation();
        nativeView.quickPractice(event.key.toLowerCase()==='r'?'rival':'first');return;
      }
      if(event.key==='Escape'){
        // The keyboard's synthetic click is a user cancellation, not a handoff.
        if(archiveIntent?.interim?.opening)archiveIntent=null;
        event.preventDefault();event.stopImmediatePropagation();board.querySelector('button.back')?.click();return;
      }
    }
    const code=String(event.code||'').match(/^(?:Digit|Numpad)([0-9])$/);
    const digit=code?Number(code[1])||10:/^[0-9]$/.test(event.key)?Number(event.key)||10:null;
    let action=null;
    if(event.shiftKey&&digit){++topSelectionToken;event.preventDefault();event.stopImmediatePropagation();nativeView.changePage?.(digit-1);return;}
    else if(!event.shiftKey&&digit){
      const identity=/^(?:Digit|Numpad)[0-9]$/.test(event.code||'')?event.code:'digit-'+String(event.key);
      eventDigitsHeld.set(identity,digit);
      const held=[...new Set(eventDigitsHeld.values())];
      if(held.length>=2){
        eventTopPrefixUntil=0;
        for(const id of eventDigitsHeld.keys())eventDigitsConsumed.add(id);
        void selectEventRange(Math.min(...held),Math.max(...held));
      }
      event.preventDefault();event.stopImmediatePropagation();return;
    }
    else if(event.key==='t'||event.key==='T'){eventTopHeld=true;eventTopPrefixUntil=Date.now()+2500;event.preventDefault();event.stopImmediatePropagation();return;}
    else if(event.key==='c'||event.key==='C'){event.preventDefault();event.stopImmediatePropagation();if(nativeView.practice)nativeView.practice.group([]);else{clearEventGhostSelection(nativeView.periodId,bridge.accountId());message('Event ghosts unselected.');}return;}
    else if(!event.shiftKey&&(event.key==='='||event.key==='Backspace')){event.preventDefault();event.stopImmediatePropagation();void selectEventYouGroup();return;}
    else if(!event.shiftKey&&event.key==='-'){
      const period=nativeView.period,ranked=nativeView.practice?.rows??eventDisplayRows(period,{onlyVerified:nativeView.onlyVerified}).rows,at=ranked.findIndex(row=>row.accountId===bridge.accountId());
      if(at>0){event.preventDefault();event.stopImmediatePropagation();if(nativeView.practice)nativeView.practice.toggle(ranked[at-1]);else void selectReplay(period,ranked[at-1]);}return;
    }
    else if(['ArrowLeft','a','A','ArrowRight','d','D'].includes(event.key)){
      ++topSelectionToken;
      event.preventDefault();event.stopImmediatePropagation();
      nativeView.changePage?.(nativeView.page+(['ArrowLeft','a','A'].includes(event.key)?-1:1));return;
    }else if(event.key==='Enter'||event.key===' '){action=nativeView.root.querySelector('.side-panel button.play');}
    if(!action||action.disabled||action.getAttribute('aria-disabled')==='true')return;
    event.preventDefault();event.stopImmediatePropagation();action.click();
  },true);
  document.addEventListener('keyup',event=>{
    const key=String(event.key||'').toLowerCase();
    if(key==='t'&&eventTopHeld){eventTopHeld=false;event.preventDefault();event.stopImmediatePropagation();return;}
    const identity=/^(?:Digit|Numpad)[0-9]$/.test(event.code||'')?event.code:'digit-'+String(event.key);
    if(!eventDigitsHeld.has(identity))return;
    const digit=eventDigitsHeld.get(identity),chord=eventDigitsConsumed.delete(identity),board=eventDigitBoard;
    eventDigitsHeld.delete(identity);
    if(board===nativeView?.board&&board?.getClientRects().length&&!dialog&&!chord&&!document.querySelector('.sq-partial-replay-dialog[open]')){
      if(eventTopHeld||Date.now()<eventTopPrefixUntil)void selectTopEventRows(digit);
      else{const row=board.querySelectorAll(':scope > .container > button.main')[digit-1];if(row?.getAttribute('aria-disabled')!=='true')row?.click();}
      eventTopPrefixUntil=0;
    }
    event.preventDefault();event.stopImmediatePropagation();
  },true);
  window.addEventListener('blur',()=>{eventDigitsHeld.clear();eventDigitsConsumed.clear();eventTopHeld=false;eventTopPrefixUntil=0;});
  document.addEventListener('click',e=>{
    const button=e.target.closest?.('button');if(!button)return;
    if(button.closest('.sq-kodub-weekly')&&!nativeOpenPermit){
      // The spotlight is the normal track entry. Explicit Events navigation alone
      // selects event-only standings/ghosts; eligible normal finishes still submit.
      entryRequest++;sessions.leave();eventIntent=null;archiveIntent=null;tick({cachedOnly:true});
      return;
    }
    if(button.matches('#overallLeaderboardPanel .weekly-cup .competition-feature-button,#overallLeaderboardPanel .daily-card .competition-feature-button')){
      e.preventDefault();e.stopImmediatePropagation();const period=activePeriods().find(p=>p.id===button.dataset.eventId&&p.kind===button.dataset.eventKind);if(period)void race(period,{direct:true});else void open();return;
    }
    if(!nativePlayPermit&&button.matches('.track-info-ui .side-panel button.play,.track-info-ui .side-panel button.watch')&&retiredPlay(button)){
      e.preventDefault();e.stopImmediatePropagation();message('Event changed. Go back and reopen the event.');return;
    }
    if(nativeView?.interim&&button.matches('.track-info-ui .side-panel button.watch')){
      e.preventDefault();e.stopImmediatePropagation();
      if(!dialog&&button===nativeView.watch&&!button.disabled&&!nativeView.interim.playing)
        void nativeView.practice?.launch('watch');
      return;
    }
    if(button.matches('.track-info-ui .side-panel button.watch')&&(nativeView||eventIntent||sessions.current())){e.preventDefault();e.stopImmediatePropagation();watchEvent();return;}
    if(!nativePlayPermit&&button.matches('.track-info-ui .side-panel button.play')&&nativeView?.interim){
      if(!canPlaySaved(nativeView,button)){
        e.preventDefault();e.stopImmediatePropagation();tick({cachedOnly:true});return;
      }
      e.preventDefault();e.stopImmediatePropagation();
      if(!button.disabled)void nativeView.practice?.launch('race');
      return;
    }
    if(button.matches('.track-info-ui .side-panel button.play')&&(nativeView&&!nativeView.archive||eventIntent||sessions.current())&&!nativePlayPermit){e.preventDefault();e.stopImmediatePropagation();void playEvent();return;}
    if(button.closest('.sq-events-overlay,.sq-event-inline,.sq-event-board,.sq-events-entry,.sq-event-track-buttons'))return;
    if(e.isTrusted&&(button.querySelector('.track-title')||/^(Back|Exit|Multiplayer)$/.test(button.textContent.trim()))){
      const request=++entryRequest,accountId=bridge.accountId();
      sessions.leave();eventIntent=null;archiveIntent=null;tick();
      // Capture runs before native navigation; restore only after its handlers finish.
      if(/^(Back|Exit)$/.test(button.textContent.trim()))setTimeout(()=>restoreTrackSelectionAfterBack(request,accountId),0);
    }
  },true);
  const refreshFromCachedState=()=>{if(document.visibilityState==='visible')tick({cachedOnly:true});};
  // Native refresh replaces its wrappers. Restore cached cards before the next paint,
  // rather than waiting for an idle tick or guessing the duration of navigation.
  const nativeMenuObserver=new MutationObserver(records=>{
    // The native track can mount before openTrack resolves. Bind it before paint.
    if(archiveIntent?.interim&&!nativeView?.interim&&document.querySelector('.track-info-ui')?.__pt062EventWatch?.trackId===archiveIntent.trackId)
      syncNativeBoard(archiveIntent);
    const rebuilt=records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&
      (node.matches('.community-track-versions')||node.querySelector('.community-track-versions'))));
    if(rebuilt)tick({cachedOnly:true});
  });
  nativeMenuObserver.observe(document.body,{childList:true,subtree:true});
  const refreshAfterNativeReturn=()=>{
    const render=()=>tick({cachedOnly:true});
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>{render();requestAnimationFrame(render);});else setTimeout(render,0);
    setTimeout(render,180);
  };
  let restoredTrackSelectionRequest=-1;
  function restoreTrackSelectionAfterBack(request,accountId){
    if(request!==entryRequest||accountId!==bridge.accountId()||sessions.current()||eventIntent||archiveIntent||restoredTrackSelectionRequest===request)return;
    restoredTrackSelectionRequest=request;
    // The parent owns and consumes its saved return-context token. Never open a track here.
    try{bridge.restoreTrackSelection?.();}finally{refreshAfterNativeReturn();}
  }
  document.addEventListener('visibilitychange',refreshFromCachedState);
  window.addEventListener('pageshow',refreshFromCachedState);
  window.addEventListener('online',()=>void flush());
  window.addEventListener('storage',event=>{if(event.key===QUEUE){hasPending=read(QUEUE,[]).length>0;void flush();}if(event.key===PROFILE_CACHE)profilesAt=0;if(event.key===BEST||event.key===REPLAYS){
    bestRecords=read(BEST,{});lastInline='';nativeView?.refreshDevice?.();
    if(event.key===BEST)syncKodubRecord();
  }});
  window.addEventListener('pt-personal-filters-changed',()=>{
    if(nativeView){nativeView.page=0;nativeView.signature='';nativeView.quickSignature='';syncNativeBoard(sessions.current()||eventIntent||archiveIntent);}
    const list=dialog?.querySelector('.sq-event-results');
    if(selected&&list){const board=cache.get(selected.id)||(!bridge.snapshotOnly?.()?read(STORE+'-'+selected.id,null):null);if(board){const display=eventSnapshotRows(board,{onlyVerified:true,filterRows:bridge.filterRows,context:{trackId:selected.trackId,event:true,maxRp:selected.maxRp,complete:board.complete===true}});list.innerHTML=rows(display.rows,board,selected)||'<li>No racers match these filters.</li>';message(display.filterResult?.active?'Personal filters are active.':'Published standings.');}}
  });
  function finishPlace(run){
    const board=cache.get(run.periodId)||(!bridge.snapshotOnly?.()?read(STORE+'-'+run.periodId,null):null);
    const period=knownPeriods.get(run.periodId);
    if(run.delivery&&!sourceBoundEventPlacement(board,period,run.accountId,run.timeMs,bridge.normalEventSnapshotEpoch?.()??0))return null;
    let place=eventFinishPlace({board,...run});
    if(period){const display=eventDisplayRows(period);if(display.filterResult?.active){
      const mine=display.rows.find(row=>row.accountId===run.accountId);
      if(!mine)return null;
      place={rank:1+display.rows.filter(row=>row.accountId!==run.accountId&&row.timeMs<run.timeMs).length,fieldSize:display.rows.length,provisional:board?.complete!==true||display.rows.some(row=>row.pending)};
    }}
    return place;
  }
  function finishPositions(trackId,accountId,timeMs){
    const intent=sessions.current()||eventIntent;
    if(!intent||!latestFinish||latestFinish.periodId!==intent.periodId||latestFinish.trackId!==trackId||latestFinish.accountId!==accountId||timeMs!==undefined&&latestFinish.timeMs!==timeMs)return null;
    const period=knownPeriods.get(intent.periodId),epoch=bridge.normalEventSnapshotEpoch?.()??0;
    const prior=latestFinish.previousPlacement,next=sourceBoundEventPlacement(cache.get(intent.periodId),period,accountId,latestFinish.timeMs,epoch);
    if(!prior||!next||prior.accountId!==next.accountId||prior.epoch!==next.epoch||prior.periodKey!==next.periodKey||next.updatedAt<prior.updatedAt||
      Number.isSafeInteger(prior.sourceRevision)&&Number.isSafeInteger(next.sourceRevision)&&next.sourceRevision<prior.sourceRevision)return null;
    return {newPosition:next.rank,previousPosition:prior.rank};
  }
  async function prepareCapture(){
    const catalogPromise=loadCatalog();
    // Practice observers must initialize before the protected native binding.
    await Promise.all([bridge.ready(),catalogPromise]);
    ensureCapture();
    tick({cachedOnly:true});
  }
  return {openFeaturedKodub,syncKodubRecord,savedPlayGuard(button){
    const view=nativeView;
    if(retiredPlay(button))return ()=>false;
    return view?.interim?()=>canPlaySaved(view,button):null;
  },invalidateSnapshot(){
    if(archiveIntent?.interim)syncNativeBoard(archiveIntent);
  },prepareCapture,decorateNormalLeaderboardRow:(button,row,trackId)=>{normalKodubErp.decorate(button,row,trackId);normalRollingErp.decorate(button,row,trackId);},invalidateNormalLeaderboardERP:normalKodubErp.invalidate,captureReady:()=>!!capture,accountVisitChanged(){
    syncKodubRecord();
    competition.profileReady();
    if(latestFinish?.delivery&&!competition.present()){
      latestFinish=null;
    }
  },finishPositions,isTrackNavigationCurrent,isEntered:trackId=>sessions.current()?.trackId===trackId,featuredSection:selection=>{void standingsPreview.load();if(selection?.matches?.('.track-selection-ui'))featuredSelection=selection;return ensureFeaturedSection(document,selection);},open,openEvent,totals,tick,flush,getOwnReplay,resumeRace,refreshCatalog:loadCatalog,leave(){entryRequest++;sessions.leave();eventIntent=null;archiveIntent=null;tick();}};
}

export {observeEventCar};
