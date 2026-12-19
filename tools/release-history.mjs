// BEGIN GENERATED RELEASE HISTORY
const historyData = {
  "schemaVersion": 1,
  "current": {
    "number": 582,
    "version": "0.6.3",
    "revision": 487,
    "notes": [
      "Watch your saved personal best even if you lose connection after opening a leaderboard. This tab keeps your last stock PB course for playback after a reload.",
      "Replay controls keep their icons when their image files are offline."
    ]
  },
  "entries": [
    {
      "number": 581,
      "title": "Restore direct track tab shortcuts from Community search",
      "commit": "59c8c6782978b7b854fbb20a98adaf9f2e1c06af",
      "committedAt": "2026-12-19T09:30:09.000Z",
      "notes": [
        "Shift + 1 now switches from Community to Official tracks instead of opening a random track. Shift + 2 and Shift + 3 still open Community and Custom.",
        "Type normally in the search box. Outside it, press ? to pick a random track from the current Community list."
      ]
    },
    {
      "number": 580,
      "title": "Keep timed PBs and replay delivery intact through retries and reloads",
      "commit": "ec0b2255406a1b035ec4c62586c27606b3404ba9",
      "committedAt": "2026-12-19T08:24:48.000Z",
      "notes": [
        "Timed event finishes keep the usual time and PB animation without upload messages over the result. If entry is refused, check the event board for the reason.",
        "A saved event recording can show your racer name even when the profile cache is unavailable.",
        "Your fastest saved event replay stays available for Watch after Retry and reload. When several new runs reconnect together, your best gets priority.",
        "New timed PB recordings keep the car parts you used, even after you edit your car."
      ]
    },
    {
      "number": 579,
      "title": "Keep unplaced track PBs watchable without inventing first place",
      "commit": "6834fb8c5015ca7175da1b08c845780ea2d876a4",
      "committedAt": "2026-12-16T09:20:56.000Z",
      "notes": [
        "Your saved track PB stays selectable for Watch when there are no published results. It no longer shows a first place just for being the only time on this device.",
        "Racer Profiles now wait for a comparable field before placing a new local PB."
      ]
    },
    {
      "number": 578,
      "title": "Keep timed event results and local Watch with their owner and period",
      "commit": "2cbfac65d03133298a887d4d0488549c2e12c987",
      "committedAt": "2026-12-16T07:37:16.000Z",
      "notes": [
        "Daily, Weekly and Kodub Weekly show your event time and replay, not the all-time track position. Select your local PB to Watch it while standings catch up.",
        "Queued event submissions retry automatically when the connection returns. Race Retry is unchanged."
      ]
    },
    {
      "number": 577,
      "title": "Keep leaderboard totals, local replays and personal comparisons consistent",
      "commit": "36ffb545dc0afd3dcc27dad22550b382c1dd1a07",
      "committedAt": "2026-12-16T06:29:57.000Z",
      "notes": [
        "An unavailable track leaderboard no longer reports a broken player count. Your saved replay stays accessible without a guessed place.",
        "Switching profiles or refreshing a board no longer mixes an old comparison with new standings."
      ]
    },
    {
      "number": 576,
      "title": "Start timed races without waiting for standings or uploads",
      "commit": "631ac43a3ba848644bde356d2f9d7f81631913aa",
      "committedAt": "2026-12-16T05:35:57.000Z",
      "notes": [
        "Start a timed race with Play or Space even when standings or uploads are unavailable.",
        "Event finishes keep their replay and retry interrupted delivery. Set up your racer if prompted. The server must receive your run before the event ends.",
        "Race track opens Rolling Hills directly from Event Standings."
      ]
    },
    {
      "number": 575,
      "title": "Set up or restore racers from timed events before competitive entry",
      "commit": "7cb3ffcf2a7a622a0d2f30e8b7e1f19b2614ca81",
      "committedAt": "2026-12-16T03:36:56.000Z",
      "notes": [
        "New racers can set up Ranked from a timed event. Linked racers can restore their existing sign-in there.",
        "Play checks the current racer and event before starting. If another tab changes profiles, reopen the game with the right racer."
      ]
    },
    {
      "number": 574,
      "title": "Check timed event entry and preserve exact finish receipts",
      "commit": "f636c3af90427c433175ed5f239fe1612c0b8ea3",
      "committedAt": "2026-12-14T00:19:47.000Z",
      "notes": [
        "Play now checks entry for Daily, Weekly and Kodub events before driving, even when saved standings are not published yet.",
        "Timed finishes save a replay and show submission and verification status. Reopening checks missing receipts without sending another run."
      ]
    },
    {
      "number": 573,
      "title": "Keep reviewed display names consistent across Ranked views and replay labels",
      "commit": "089caf87f3cde2442bebd5960723ebd2e6eb5e0b",
      "committedAt": "2026-12-13T23:31:57.000Z",
      "notes": [
        "Reviewed display names now stay consistent on saved leaderboards, profiles and event replay labels. Times and points are unchanged."
      ]
    },
    {
      "number": 572,
      "title": "Open the new Kodub week before its first standings arrive",
      "commit": "4e361c3a40b5b0d5b57c8fc7453e07a802ce72e0",
      "committedAt": "2026-12-13T20:42:05.000Z",
      "notes": [
        "Open Mount Eridanus from the featured tile or Event Standings before its first standings arrive. Practice runs are not submitted."
      ]
    },
    {
      "number": 570,
      "title": "Restore indexed Watch and Race for long verified recordings",
      "commit": "33dac5243e54aa97b3d24e3a08617836b40810bd",
      "committedAt": "2026-12-13T14:50:47.000Z",
      "notes": [
        "Longer saved replays that passed verification can now start in Watch and Race again."
      ]
    },
    {
      "number": 569,
      "title": "Keep saved personal replays playable without a false first place",
      "commit": "4f31a4e58ead3e0713feb40afff89753a0c3dd2f",
      "committedAt": "2026-12-13T12:00:16.000Z",
      "notes": [
        "When the leaderboard is unavailable, your saved best now shows PB instead of a false first place.",
        "Select your saved replay to Watch or Race without waiting for standings."
      ]
    },
    {
      "number": 568,
      "title": "Load visible event cars first and clarify unavailable archive awards",
      "commit": "f5e01037fa1bc7abe6da756dd0b917003b8f7fc9",
      "committedAt": "2026-12-13T10:33:35.000Z",
      "notes": [
        "Saved event standings now load visible car previews first, including when you switch pages quickly.",
        "Archived results say when Event RP is unavailable instead of leaving the award blank."
      ]
    },
    {
      "number": 567,
      "title": "Race and watch exact saved weekly ghosts in local practice without changing event awards",
      "commit": "e748a2216398b6979fa5ad1247542cdc7517edde",
      "committedAt": "2026-12-13T09:44:40.000Z",
      "notes": [
        "Choose a saved Weekly or Kodub Weekly ghost to Watch or race in practice. Only the replays you select are downloaded.",
        "Use R for a faster saved rival or X for first place and your saved event ghost if available. Practice saves stay on this device and never award Event RP."
      ]
    },
    {
      "number": 566,
      "title": "Start timed practice with Space without activating Back or launching twice",
      "commit": "50e5d5783718a79e90c0397a429963cae3538516",
      "committedAt": "2026-12-13T08:15:46.000Z",
      "notes": [
        "Press Space on a saved Daily, Weekly or Kodub Weekly preview to start practice. Opening the leaderboard no longer puts the shortcut on Back.",
        "Holding Space starts one race. Back and the other buttons still work when you focus them yourself."
      ]
    },
    {
      "number": 565,
      "title": "Open the saved weekly standings on first click and narrow CDN checkout",
      "commit": "a35456b1e558107a87e606afe012ce6149c13530",
      "committedAt": "2026-12-13T07:13:24.000Z",
      "notes": [
        "Open the featured Kodub track as soon as it appears. Saved standings no longer need a second visit to Community Tracks while the weekly selection is loading.",
        "If saved standings are unavailable, select the track again to retry. A successful preview clears the old warning. Practice and waiting times stay separate from verified results."
      ]
    },
    {
      "number": 564,
      "title": "Open saved event standings directly from the featured weekly and active cards",
      "commit": "3911c5b991d69270a979a009e195f2ff3d51bf71",
      "committedAt": "2026-12-13T06:16:55.000Z",
      "notes": [
        "The featured Kodub Track of the Week now opens the same saved standings as Event Standings. A waiting personal best stays separate from the verified field.",
        "Daily, Weekly and Kodub previews open in the track menu without flashing the archive. See the saved time and verified count, page through the field, or go Back to your selection.",
        "Practice does not submit an event result or earn Event RP. Past Events still opens the archived standings."
      ]
    },
    {
      "number": 563,
      "title": "Restore native personal best placement against the saved field and immediate Space to Play",
      "commit": "53c2edaaee139b0324afdc05e614c1fc54522445",
      "committedAt": "2026-12-13T05:16:31.000Z",
      "notes": [
        "Your personal best now counts down to an ordinal place on the finish line, even when playing as a guest. It compares your time with the saved field and leaves the time on its own when a place can't be calculated.",
        "Pressing Space as a track opens starts Play even when the outgoing track card still has keyboard focus."
      ]
    },
    {
      "number": 562,
      "title": "Publish verified Ranked additions, final event standings and dated event views",
      "commit": "6bd35f64bdad328fdb840853f08413c2fb3e16b4",
      "committedAt": "2026-12-13T03:14:44.000Z",
      "notes": [
        "Ranked adds 2,284 verified results and 269 faster personal bests across 159 tracks from the December 12 capture. Overall and profiles reflect those changes.",
        "Winter 3 and lu muvimento now include final standings, replays and Event RP for 51 placements. Earlier awards are preserved.",
        "For selected active events you can see saved standings and the time of the check. They are not live scores. Practice runs do not award Event RP."
      ]
    },
    {
      "number": 561,
      "title": "Publish scoped Ranked results, Workshop styles and archived event credit",
      "commit": "b3dc1b8a7ce6e34d15016df2ffcaf94d98928661",
      "committedAt": "2026-12-12T23:56:14.000Z",
      "notes": [
        "Ranked snapshot 102 adds 2,380 verified results and 567 faster personal bests across 78 tracks. Overall scores and profiles have been recalculated.",
        "Eleven archived events gain 126 results and four improved times. Event RP includes these corrections once.",
        "This is a scoped update through Dec 12, 21:58 UTC. It includes 26 equipped Workshop changes. Other boards and unsupported results retain their previous published data."
      ]
    }
  ],
  "coverage": {
    "limit": 20,
    "olderOmitted": true
  }
};
// END GENERATED RELEASE HISTORY

const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const hash = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const finishedNotes = notes => Array.isArray(notes) && notes.length > 0 && notes.length <= 20 &&
  notes.every(note => typeof note === 'string' && note.trim() && note.length <= 2000 && !/\b(?:TODO|TBD|placeholder)\b/i.test(note));
function freezeHistory(value) {
  for (const child of Object.values(value)) if (child && typeof child === 'object' && !Object.isFrozen(child)) freezeHistory(child);
  return Object.freeze(value);
}
export const RELEASE_HISTORY = freezeHistory(historyData);

function canonicalTime(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) && time > 0 && new Date(time).toISOString() === value ? time : null;
}
function currentReference(info) {
  if (!positiveInteger(info?.number) || !positiveInteger(info?.revision) || typeof info.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(info.version) || !finishedNotes(info.notes)) throw Error('Current release needs real central identities and finished notes.');
  return {number:info.number, version:info.version, revision:info.revision, notes:[...info.notes]};
}
export function selectReleaseHistory(release, history = RELEASE_HISTORY) {
  let current;
  try { current = currentReference(release); } catch { return {matches:false, entries:[], olderOmitted:false}; }
  const valid = history?.schemaVersion === 1 && JSON.stringify(history.current) === JSON.stringify(current) &&
    Array.isArray(history.entries) && history.entries.length <= 20 && history.coverage &&
    Number.isSafeInteger(history.coverage.limit) && history.coverage.limit >= 1 && history.coverage.limit <= 20 &&
    typeof history.coverage.olderOmitted === 'boolean' && history.entries.length <= history.coverage.limit && history.entries.every(entry => hash(entry?.commit) &&
      canonicalTime(entry.committedAt ?? entry.preparedAt) !== null && (entry.number === null || positiveInteger(entry.number)) &&
      typeof entry.title === 'string' && entry.title.length <= 500 && Array.isArray(entry.notes) &&
      (entry.notes.length === 0 || finishedNotes(entry.notes))) && new Set(history.entries.map(entry => entry.commit)).size === history.entries.length;
  return valid ? {matches:true, entries:history.entries, olderOmitted:history.coverage.olderOmitted} : {matches:false, entries:[], olderOmitted:false};
}

/** Only releases with real central notes count; gaps and capture commits do not. */
function publishedReleases(release, history) {
  const selected=selectReleaseHistory(release,history);
  if(!selected.matches)return null;
  const rows=[{number:release.number,commit:hash(release.commit)?release.commit:null,current:true},
    ...selected.entries.filter(entry=>positiveInteger(entry.number)&&finishedNotes(entry.notes))];
  return new Set(rows.map(row=>row.number)).size===rows.length?rows:null;
}
export function findAcknowledgedRelease(release,isAcknowledged,history=RELEASE_HISTORY) {
  const rows=publishedReleases(release,history);
  if(!rows||typeof isAcknowledged!=='function')return null;
  for(const row of rows){try{if(isAcknowledged(row.number)===true)return {number:row.number,commit:row.commit};}catch{}}
  return null;
}
export function missedReleaseUpdates(release,acknowledged,history=RELEASE_HISTORY) {
  const rows=publishedReleases(release,history),unknown={count:null,missedCommits:[],currentMissed:false,baseline:null};
  if(!rows||!positiveInteger(acknowledged?.number)||acknowledged.commit!=null&&!hash(acknowledged.commit))return unknown;
  const index=rows.findIndex(row=>row.number===acknowledged.number&&(!acknowledged.commit||row.commit===acknowledged.commit));
  if(index<0)return unknown; // Outside the public 20: do not guess totals or highlights.
  return {count:index,missedCommits:rows.slice(1,index).map(row=>row.commit),currentMissed:index>0,baseline:{number:rows[index].number,commit:rows[index].commit}};
}
/** Count recorded manual release identities, never subtract Git/revision numbers. */
export function countKnownUpdates(release,isAcknowledged,history=RELEASE_HISTORY) {
  return missedReleaseUpdates(release,findAcknowledgedRelease(release,isAcknowledged,history),history).count;
}
export function releaseArchiveTitle(entry) {
  const text=[entry.displayTitle,...(Array.isArray(entry.notes)?entry.notes:[]),entry.title].find(value=>typeof value==='string'&&value.trim());
  const compact=String(text||'Game improvements').replace(/\s+/g,' ').trim();
  const sentence=compact.split(/(?<=[.!?])\s+/)[0];
  return sentence.length<=88?sentence:sentence.slice(0,85).replace(/\s+\S*$/,'').trimEnd()+'...';
}
export function releaseHistoryTime(committedAt, now = Date.now(), source = 'committed') {
  const at = canonicalTime(committedAt);
  if (at === null) return {age:'Commit time unavailable', local:'', dateTime:''};
  const local = new Date(at).toLocaleString();
  if (!Number.isFinite(now)) return {age:source === 'prepared' ? 'Preparation time unavailable' : 'Commit time unavailable', local, dateTime:committedAt};
  if (now < at) return {age:`Device clock is before ${source === 'prepared' ? 'preparation' : 'commit'} time`, local, dateTime:committedAt};
  const elapsed = now - at, [unit, size] = elapsed >= 86400000 ? ['day',86400000] : elapsed >= 3600000 ? ['hour',3600000] : ['minute',60000];
  const count = Math.floor(elapsed / size);
  return {age:count ? `${count} ${unit}${count === 1 ? '' : 's'} ago` : 'Less than a minute ago', local, dateTime:committedAt};
}
function archiveModel(options) {
  const selected = selectReleaseHistory(options.release, options.history);
  if (!selected.matches || !selected.entries.length) return null;
  const missed=missedReleaseUpdates(options.release,options.acknowledgedRelease,options.history);
  const missedSet=new Set(missed.missedCommits);
  return {...selected,missed,entries:selected.entries.map(entry => {
    const source = entry.committedAt ? 'committed' : 'prepared', timeLabel = source === 'committed' ? 'Committed' : 'Prepared';
    const now = options.now === undefined ? Date.now() : options.now;
    const time = releaseHistoryTime(entry.committedAt ?? entry.preparedAt, now, source);
    const ageLabel = Number.isFinite(now) && now >= Date.parse(time.dateTime) ? `${timeLabel} ${time.age}` : time.age;
    return {...entry,displayTitle:releaseArchiveTitle(entry),missed:missedSet.has(entry.commit),label:entry.number === null ? 'Recorded update' : `Update ${entry.number}`,timeLabel,time,ageLabel,originalTitle:'Original title: '+entry.title+'\n'+timeLabel+': '+time.local};
  })};
}
export function renderReleaseHistory(options = {}) {
  const model = archiveModel(options); if (!model) return '';
  return `<details class="release-history" data-release-history><summary>Earlier updates</summary><div class="release-history-body"><ol>${model.entries.map(entry => `<li><details data-release-history-entry${entry.missed?' data-release-missed="true" style="border-left:3px solid #7ee7ff;padding-left:10px"':''}><summary title="${escape(entry.originalTitle)}"><strong>${escape(entry.label)}</strong><span>${escape(entry.displayTitle)}</span>${entry.missed?'<small class="release-history-missed">New since you last checked</small>':''}<small>${escape(entry.ageLabel)}</small></summary><p class="release-history-date">${entry.timeLabel} <time datetime="${entry.time.dateTime}">${escape(entry.time.local)}</time></p>${entry.notes.length ? `<ul>${entry.notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : '<p>No recorded notes.</p>'}</details></li>`).join('')}</ol><button class="button" type="button" data-release-history-close>Close archive</button></div></details>`;
}

/** Native DOM version for the installed notice; no history fetch or HTML execution. */
export function createReleaseHistory(document, options = {}) {
  const model = archiveModel(options); if (!model) return null;
  const make = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
  const root = make('details', undefined, 'release-history'); root.setAttribute('data-release-history','');
  const summary = make('summary', 'Earlier updates'), body = make('div',undefined,'release-history-body');
  Object.assign(root.style,{margin:'12px 0', borderTop:'1px solid #6389bf', fontSize:'clamp(18px, 4dvh, 20px)'});
  Object.assign(summary.style,{cursor:'pointer', padding:'10px 0', color:'#a7d5ff'});
  const list = make('ol'); Object.assign(list.style,{listStyle:'none',padding:'0',margin:'8px 0',maxHeight:'min(42dvh, 360px)',overflow:'auto'});
  for (const entry of model.entries) {
    const item = make('li'), detail = make('details'); detail.setAttribute('data-release-history-entry','');
    const heading = make('summary',`${entry.label}: ${entry.displayTitle}`); heading.title=entry.originalTitle; Object.assign(heading.style,{cursor:'pointer',padding:'8px 0'});
    if(entry.missed){detail.setAttribute('data-release-missed','true');Object.assign(detail.style,{borderLeft:'3px solid #7ee7ff',paddingLeft:'10px'});heading.setAttribute('aria-label',entry.label+': '+entry.displayTitle+'. New since you last checked');}

    const when = make('time',`${entry.ageLabel} (${entry.time.local})`); when.setAttribute('datetime',entry.time.dateTime);
    Object.assign(when.style,{display:'block',fontSize:'18px',color:'#a7d5ff',overflowWrap:'anywhere'});
    detail.append(heading,when);
    if(entry.missed)detail.append(make('small','New since you last checked','release-history-missed'));
    if (entry.notes.length) { const notes = make('ul'); for (const note of entry.notes) notes.append(make('li',note)); detail.append(notes); }
    else detail.append(make('p','No recorded notes.'));
    item.append(detail); list.append(item);
  }
  const close = make('button','Close archive','button'); close.type = 'button'; close.setAttribute('data-release-history-close','');
  Object.assign(close.style,{minHeight:'44px',borderRadius:'0',clipPath:'polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%)',border:'1px solid #6389bf',padding:'8px 12px',background:'var(--button-color, #112052)',color:'inherit',font:'inherit',cursor:'pointer'});
  body.append(list,close); root.append(summary,body); return root;
}
export function bindReleaseHistory(root) {
  if (!root) return {collapse:()=>false, dispose:()=>{}};
  const close = detail => { detail.open = false; detail.querySelector?.('summary')?.focus({preventScroll:true}); };
  const collapse = event => {
    if (event?.key !== 'Escape' || !root.open || !root.contains(event.target)) return false;
    const entry = event.target.closest?.('[data-release-history-entry]');
    close(entry?.open && root.contains(entry) ? entry : root);
    event.preventDefault(); event.stopPropagation(); return true;
  };
  const click = event => { if (event.target.closest?.('[data-release-history-close]') && root.contains(event.target)) { close(root); event.preventDefault(); } };
  root.addEventListener('click',click); root.addEventListener('keydown',collapse);
  return {collapse, dispose() { root.removeEventListener('click',click); root.removeEventListener('keydown',collapse); }};
}

/** Offline builder. Prior entries always come from committed Git objects; the
 * current central release is a separate reference, so pre/postcommit output agrees.
 */
export async function buildReleaseHistory({root, limit = 20, precommit = false, runGit, read} = {}) {
  const [{readFileSync}, {spawnSync}, {resolve}, {fileURLToPath}] = await Promise.all([import('node:fs'),import('node:child_process'),import('node:path'),import('node:url')]);
  root ||= fileURLToPath(new URL('../',import.meta.url));
  const git = runGit || ((...args) => { const result = spawnSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024}); if (result.status !== 0) throw Error('Local history Git read failed: '+args.join(' ')); return result.stdout; });
  read ||= file => readFileSync(resolve(root,file),'utf8');
  let noteOverrides = {};
  try {
    noteOverrides = JSON.parse(readFileSync(resolve(root,'tools/release-note-overrides.json'),'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw Error('Could not load release-note overrides: '+error.message);
  }
  if (!noteOverrides || typeof noteOverrides !== 'object' || Array.isArray(noteOverrides) ||
      Object.entries(noteOverrides).some(([number, override]) => !/^[1-9]\d*$/.test(number) ||
        !override || typeof override !== 'object' || Array.isArray(override) ||
        typeof override.title !== 'string' || !override.title.trim() || override.title.length > 500 ||
        !finishedNotes(override.notes))) throw Error('Invalid release-note overrides.');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) throw Error('History limit must be between 1 and 20.');
  const parseInfo = text => { const match = /const releaseInfo = (\{[\s\S]*?\});/.exec(text); if (!match) throw Error('Missing central release info.'); return JSON.parse(match[1]); };
  const current = currentReference(parseInfo(read('tools/release-info.mjs')));
  const manual = git('log','--format=%H%x00%an%x00%ae%x00%s%x00%cI').trim().split('\n').filter(Boolean).map(line => {
    const [commit,name,email,title,date] = line.split('\0');
    const numberMatch = /^(\d+)\s*[-:]\s*\S/.exec(title || '');
    const number = numberMatch && positiveInteger(Number(numberMatch[1])) ? Number(numberMatch[1]) : null;
    return {commit,name,email,title,number,date};
  }).filter(row => !(row.name === 'github-actions[bot]' && row.email === '41898282+github-actions[bot]@users.noreply.github.com' && ['Sync public ranked snapshots','Sync Kodub weekly fallback'].includes(row.title)));
  if (!manual.length) throw Error('No real manual history found.');
  if (precommit) {
    const count = git('rev-list','--count','HEAD').trim();
    if (!/^[1-9]\d*$/.test(count) || !Number.isSafeInteger(Number(count)+1) || current.number !== Number(count)+1 || current.number === manual[0].number) throw Error('Precommit history requires the actual next Git commit number.');
  } else if (manual[0].number !== current.number) throw Error('Current central release does not match Git HEAD; finalize with --precommit before committing.');
  const earlier = precommit ? manual : manual.slice(1);
  const entries = earlier.slice(0,limit).map(row => {
    if (!hash(row.commit) || !Number.isFinite(Date.parse(row.date))) throw Error('Invalid committed Git history metadata.');
    let notes = [];
    if (git('ls-tree','--name-only',row.commit,'--','tools/release-info.mjs').trim()) {
      const info = parseInfo(git('show',row.commit+':tools/release-info.mjs'));
      if (info.number === row.number && finishedNotes(info.notes)) notes = [...info.notes];
    }
    const override = row.number === null ? null : noteOverrides[String(row.number)];
    return {number:row.number, title:override?.title ?? (row.number === null ? row.title : row.title.replace(/^\d+\s*[-:]\s*/,'')), commit:row.commit, committedAt:new Date(row.date).toISOString(), notes:override ? [...override.notes] : notes};
  });
  return {schemaVersion:1,current,entries,coverage:{limit,olderOmitted:earlier.length>limit}};
}

export async function writeOrCheckReleaseHistory({write = false, ...options} = {}) {
  const [{readFileSync,writeFileSync}, {resolve}, {fileURLToPath}] = await Promise.all([import('node:fs'),import('node:path'),import('node:url')]);
  const root = options.root || fileURLToPath(new URL('../',import.meta.url));
  const value = await buildReleaseHistory({...options,root});
  const json = JSON.stringify(value,null,2)+'\n';
  const modulePath = resolve(root,'tools/release-history.mjs'), jsonPath = resolve(root,'tools/release-history.json');
  const source = readFileSync(modulePath,'utf8').replace(/\r\n?/g,'\n');
  const block = '// BEGIN GENERATED RELEASE HISTORY\nconst historyData = '+JSON.stringify(value,null,2)+';\n// END GENERATED RELEASE HISTORY';
  const next = source.replace(/\/\/ BEGIN GENERATED RELEASE HISTORY[\s\S]*?\/\/ END GENERATED RELEASE HISTORY/,()=>block);
  if (next === source && !source.includes(block)) throw Error('Missing generated history marker.');
  let existing; try { existing = readFileSync(jsonPath,'utf8').replace(/\r\n?/g,'\n'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (write) { if (source !== next) writeFileSync(modulePath,next); if (existing !== json) writeFileSync(jsonPath,json); }
  else if (source !== next || existing !== json) throw Error('Release history is stale. Run node tools/release-history.mjs --write'+(options.precommit?' --precommit':'')+' after finalizing central notes.');
  return value;
}
if (typeof process === 'object' && process.versions?.node && process.argv[1]) {
  const {pathToFileURL} = await import('node:url');
  if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
      const args = process.argv.slice(2);
      if (new Set(args).size !== args.length || args.some(arg => !['--write','--check','--precommit'].includes(arg)) || args.includes('--write') && args.includes('--check')) throw Error('Usage: node tools/release-history.mjs [--write|--check] [--precommit]');
      const history = await writeOrCheckReleaseHistory({write:args.includes('--write'),precommit:args.includes('--precommit')});
      console.log('Release history ready: '+history.entries.length+' earlier manual updates; current '+history.current.number+'.');
    } catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
