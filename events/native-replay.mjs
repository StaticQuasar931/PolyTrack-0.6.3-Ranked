import {playbackEngineMetadata,indexedForwardWork} from '../tools/playback-engine-session.mjs';
// Only recordings admitted by the local or published event replay parser are tagged.
const eventReplayOwners=new WeakMap();
const deviceEventRecordings=new WeakMap();
export const preparedEventReplayOwner=recording=>eventReplayOwners.get(recording);
export const isDeviceEventRecording=recording=>deviceEventRecordings.has(recording);
export const deviceEventAppearance=recording=>deviceEventRecordings.get(recording);

// A local join key, not a server proof or a grant. Keep the attempt even for equal times.
export function eventAppearanceKey(sha256,row,selection){
  return sha256(JSON.stringify([row.accountId,row.trackId,row.periodId,row.attemptId,
    row.frames,row.carStyle,row.replay,selection]));
}
function savedAppearance(require,row){
  try{
    const style=row.deviceAppearance,selection=style?.selection;
    if(!selection||typeof selection!=='object'||Array.isArray(selection)||
       JSON.stringify(selection).length>768||!/^[0-9a-f]{64}$/.test(style.key))return null;
    if(style.key===eventAppearanceKey(require(1312).sha256,row,selection))return structuredClone(selection);
  }catch{} // Playback of the native recording is independent of optional cosmetics.
  return null;
}
// Existing limits. Indexed parsing requires a branded live worker session.
export const EVENT_REPLAY_LIMITS=Object.freeze({replayCharacters:65536,compressedBytes:49152,inflatedBytes:30015,transitionsPerChannel:4096,transitions:10000,frames:300000,scanWork:30000000});
export function prepareOwnEventGhost({require,row,session,best,playbackEngine,published=false}){
  const fail=()=>{throw Error('Local event replay is invalid or outside playback limits');};
  if(!row||!session||!best||row.source!=='local-event-recording'||row.accountId!==session.accountId||row.periodId!==session.periodId||row.trackId!==session.trackId||row.attemptId!==best.attemptId||row.timeMs!==best.timeMs||row.frames!==row.timeMs)fail();
  if(!/^[a-f0-9]{64}$/.test(row.accountId)||!/^[a-f0-9]{64}$/.test(row.trackId)||!Number.isSafeInteger(row.frames)||row.frames<1||row.frames>EVENT_REPLAY_LIMITS.frames||typeof row.replay!=='string'||!row.replay.length||row.replay.length>EVENT_REPLAY_LIMITS.replayCharacters||!/^[A-Za-z0-9_-]+$/.test(row.replay)||typeof row.carStyle!=='string'||row.carStyle.length>256)fail();
  const base64=require(6551),compressed=base64.D(row.replay);
  if(!compressed||compressed.length>EVENT_REPLAY_LIMITS.compressedBytes||base64.l(compressed)!==row.replay)fail();
  const inflater=new (require(3075).Ay.Inflate)({chunkSize:16384});
  let length=0;const chunks=[];
  inflater.onData=chunk=>{length+=chunk.length;if(length>EVENT_REPLAY_LIMITS.inflatedBytes)fail();chunks.push(chunk);};
  inflater.push(compressed,true);
  if(inflater.err||!inflater.ended||inflater.strm.next_in!==compressed.length)fail();
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  const engine=playbackEngineMetadata(playbackEngine);
  let cursor=0,total=0,work=row.frames*5;const lists={};
  const number=()=>{if(cursor+3>bytes.length)fail();const n=bytes[cursor]|bytes[cursor+1]<<8|bytes[cursor+2]<<16;cursor+=3;return n;};
  for(const name of ['up','right','down','left','reset']){
    const count=number();total+=count;if(count>EVENT_REPLAY_LIMITS.transitionsPerChannel||total>EVENT_REPLAY_LIMITS.transitions||cursor+count*3>bytes.length)fail();
    const frames=[];let frame=0;
    for(let index=0;index<count;index++){const delta=number();if(index&&delta===0)fail();frame+=delta;if(frame>row.frames)fail();work+=Math.max(0,row.frames-(index?frames[index-1]+1:0));frames.push(frame);}
    lists[name]=frames;
  }
  if(cursor!==bytes.length)fail();
  if(engine&&indexedForwardWork(Object.values(lists),row.frames)>EVENT_REPLAY_LIMITS.scanWork)fail();
  const Style=require(8724).A,styleBytes=base64.D(row.carStyle);if(!styleBytes)fail();
  const carStyle=Style.deserializeBinary(styleBytes);if(carStyle.serialize()!==row.carStyle)fail();
  // Finish structural/style validation before requesting any worker capability.
  if(!engine&&work>EVENT_REPLAY_LIMITS.scanWork)
    throw Object.assign(Error('Local event replay requires indexed playback'),{code:'EVENT_REPLAY_WORK_LIMIT'});
  const recording=new (require(1754).A)(lists);
  eventReplayOwners.set(recording,row.accountId);
  if(!published)deviceEventRecordings.set(recording,savedAppearance(require,row));
  return Object.freeze({recording,carStyle,time:new (require(6146).A)(row.frames),nickname:'Your event PB (local)',isSelf:true,...(engine?{requiredPlaybackEngine:engine}:{})});
}
