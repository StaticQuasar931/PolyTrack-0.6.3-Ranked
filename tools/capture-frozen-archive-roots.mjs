import {createHash} from 'node:crypto';
import {EVENT_COLLECTIONS} from '../workers/ranked/src/events.js';
import {eventDecode} from '../workers/ranked/src/events-store.js';
import {projectFrozenEventArchive} from '../workers/ranked/src/event-archive-export.js';
import {publicEventBackup} from './public-snapshot-backup.mjs';

const base='projects/polytrack-052/databases/(default)/documents/'+EVENT_COLLECTIONS.history+'/';
const demand=(ok, reason)=>{if(!ok)throw Error('Frozen archive source: '+reason);};
const validId=/^[a-zA-Z0-9_-]{1,64}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Exact document roots only, with the Worker's existing frozen-archive projection. */
export async function captureFrozenArchiveRoots({db,catalog,expectedCatalogHash,ids,readTime,
  approve,batchSize=8,maxDocuments=60}={}) {
  const frozen=Date.parse(readTime);
  demand(db&&typeof db.call==='function'&&typeof approve==='function'&&Number.isFinite(frozen)&&
    sha(JSON.stringify(catalog))===expectedCatalogHash&&Array.isArray(catalog?.periods)&&Array.isArray(catalog?.archives)&&
    Array.isArray(ids)&&ids.length<=maxDocuments&&ids.length>0&&new Set(ids).size===ids.length&&
    ids.every(id=>validId.test(id)&&id!=='permanent-rolling-hills')&&
    Number.isSafeInteger(maxDocuments)&&maxDocuments>0&&maxDocuments<=60&&
    Number.isSafeInteger(batchSize)&&batchSize>0&&batchSize<=8,'invalid bound archive worklist');
  const contracts=new Map();
  for(const event of [...catalog.periods,...catalog.archives]){
    if(!ids.includes(event?.id))continue;
    const fixed={id:event.id,trackId:event.trackId,startsAt:event.startsAt,endsAt:event.endsAt,kind:event.kind,graceMs:event.graceMs??0};
    const old=contracts.get(event.id);
    demand(!old||JSON.stringify(old)===JSON.stringify(fixed),'catalog period binding conflict');
    demand(/^[a-f0-9]{64}$/.test(fixed.trackId)&&Number.isSafeInteger(fixed.startsAt)&&Number.isSafeInteger(fixed.endsAt)&&
      Number.isSafeInteger(fixed.graceMs)&&fixed.graceMs>=0&&fixed.startsAt<fixed.endsAt&&fixed.endsAt+fixed.graceMs<=frozen,
      'archive is still in its live or grace window');
    contracts.set(event.id,fixed);
  }
  demand(contracts.size===ids.length,'archive not in exact live catalog');
  const roots=new Map(), missing=[], unavailable=[], paged=[];
  let reads=0,requests=0;
  for(let offset=0;offset<ids.length;offset+=batchSize){
    const batch=ids.slice(offset,offset+batchSize);
    demand(await approve({reservedRoots:reads,nextRoots:batch.length})===true,'quota approval expired');
    const requested=new Set(batch.map(id=>base+id));
    reads+=requested.size; requests++;
    const result=await db.call(':batchGet',{documents:[...requested],readTime},
      {onRetry:()=>{throw Error('Frozen archive source forbids retries');}});
    demand(Array.isArray(result)&&result.length===batch.length,'incomplete archive response');
    for(const item of result){
      const name=item?.found?.name??item?.missing;
      demand(requested.delete(name)&&!item.error&&Boolean(item.found)!==Boolean(item.missing)&&
        item.readTime===readTime,'archive source or read-point mismatch');
      const id=name.slice(base.length);
      if(item.missing){missing.push(id);continue;}
      const board=eventDecode({mapValue:{fields:item.found.fields||{}}}),expected=contracts.get(id);
      let projected;
      try{projected=projectFrozenEventArchive(board,id,frozen);}
      catch(error){
        if(error?.code==='event_archive_not_final'||error?.message==='event_archive_not_final'){unavailable.push(id);continue;}
        throw error;
      }
      demand(projected.period.trackId===expected.trackId&&projected.period.startsAt===expected.startsAt&&
        projected.period.endsAt===expected.endsAt&&projected.period.kind===expected.kind&&
        (projected.period.graceMs??0)===expected.graceMs,'archive period changed');
      if(projected.pagination){paged.push(id);roots.set(id,projected);}
      else roots.set(id,publicEventBackup(projected,id));
    }
    demand(requested.size===0,'missing response bindings');
  }
  return {roots,missing,unavailable,paged,requests,reservedReads:reads,documentWrites:0,authority:false};
}
