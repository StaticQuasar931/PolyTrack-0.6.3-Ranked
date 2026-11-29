import {createHash} from 'node:crypto';
import {aggregationCount} from './fresh-capture-count-quote.mjs';

const sourceCollections = ['0.6.2_race_results','0.6.2_profiles_public'];
const demand=(ok, reason)=>{if(!ok)throw Error('Frozen hosted preflight: '+reason);};
const day=(value)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',
  year:'numeric',month:'2-digit',day:'2-digit'}).format(value);

export function validateCaptureUsage(observed,{now=Date.now(),maxAgeMs=600000}={}) {
  demand(observed && Number.isSafeInteger(observed.reads) && observed.reads>=0 &&
    Number.isSafeInteger(observed.writes) && observed.writes>=0 &&
    Number.isSafeInteger(observed.checkedAt) && observed.checkedAt<=now &&
    now-observed.checkedAt<=maxAgeMs && day(observed.checkedAt)===day(now) &&
    ['project-monitoring','project-console'].includes(observed.source),'fresh total project usage is required');
  const available=Math.min(40000,Math.max(0,45000-3000-observed.reads));
  return {available,day:day(now),checkedAt:observed.checkedAt};
}

// Receives a separate credentialed transport that permits only the two exact
// count requests. No scan starts without both counts at the same read point.
export async function quoteFrozenHostedSource({db,profileSince,now=Date.now}={}) {
  demand(db && typeof db.call==='function' && Number.isSafeInteger(profileSince) &&
    profileSince>0 && profileSince<now(),'invalid profile baseline');
  const responses=[];
  for (const [i,collectionId] of sourceCollections.entries()) {
    const structuredQuery={from:[{collectionId}]};
    if(i===1)structuredQuery.where={fieldFilter:{field:{fieldPath:'updatedAt'},op:'GREATER_THAN',value:{integerValue:String(profileSince)}}};
    const response=await db.call(':runAggregationQuery',{structuredAggregationQuery:{structuredQuery,aggregations:[{alias:'records',count:{}}]},
      ...(i===1?{readTime:responses[0].readTime}:{})},{onRetry:()=>{throw Error('Frozen quote forbids retries');}});
    const result=aggregationCount(response);
    demand(result.readTime=== (i===1?responses[0].readTime:result.readTime)&&
      Date.parse(result.readTime)<=now() && now()-Date.parse(result.readTime)<600000,'stale or inconsistent count point');
    responses.push(result);
  }
  const [canonical,profiles]=responses;
  const evidence={canonical,profiles,profileSince};
  const estimate=Math.max(1,Math.ceil(canonical.count/1000))+Math.max(1,Math.ceil(profiles.count/1000));
  demand(estimate<=100,'count reserve no longer covers both aggregations');
  return {readTime:canonical.readTime,canonicalRows:canonical.count,profileRows:profiles.count,profileSince,
    sourceEvidenceSha256:createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),
    preflightReadReservations:100,estimatedAggregationReads:estimate,documentWrites:0};
}
