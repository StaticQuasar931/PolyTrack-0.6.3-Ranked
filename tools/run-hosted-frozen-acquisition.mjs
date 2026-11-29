import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {acquireFrozenSourceCheckpoint,frozenSourceQuoteHash} from './hosted-frozen-source.mjs';
import {planFrozenCapture} from './frozen-capture-budget.mjs';
import {validateCaptureUsage} from './hosted-frozen-preflight.mjs';
import {encryptCaptureRecovery,validateRecoveryRecipient} from './capture-recovery.mjs';
import {EXPANDED_FULL_CANONICAL_LIMIT} from './full-snapshot-policy.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const demand = (ok, reason) => { if(!ok)throw Error('Hosted source acquisition: ' + reason); };

/**
 * Only run under the shared capture lock, after validating the GitHub artifact
 * itself (owner, exact head, run, attempt and digest). This phase cannot publish.
 */
export async function runHostedFrozenAcquisition({artifact, admission, pins, directory, archiveFile,
  recipientPublicKey, observeQuota, live, now=Date.now, seal=encryptCaptureRecovery}={}) {
  demand(admission?.locked===true && artifact?.report?.authority===false &&
    artifact.report.productionCapture===false && artifact.report.quote?.documentWrites===0 &&
    artifact.report.generation===pins.generation && artifact.report.indexSha256===pins.indexSha256 &&
    artifact.report.source===admission.expectedQuoteSource && admission.requiredEventPlan?.catalogBinding===artifact.report.catalogSha256 &&
    sha(JSON.stringify(artifact.catalog))===artifact.report.catalogSha256 &&
    path.isAbsolute(directory||'') && path.isAbsolute(archiveFile||'') && typeof observeQuota==='function', 'missing immutable admission inputs');
  validateRecoveryRecipient(recipientPublicKey);
  const source = artifact.report.quote;
  const age = now()-Date.parse(source.readTime);
  demand(age>=0 && age<=600000 && source.canonicalRows<EXPANDED_FULL_CANONICAL_LIMIT &&
    source.profileRows<5000, 'stale count quote or physical source cap exceeded');
  const obs = await observeQuota();
  const usage = validateCaptureUsage(obs,{now:now()});
  const required=admission.requiredEventPlan;
  demand(required.archivedEventsUnavailable===0 && required.workerBoundProven===true,
    'required event sources or Worker cost unproven');
  const plan=planFrozenCapture({canonicalRows:source.canonicalRows,profileRows:source.profileRows,
    finiteEventIds:required.finiteEventIds,catalogBinding:required.catalogBinding,
    preflightReads:source.preflightReadReservations,dailyReads:obs.reads,
    archiveRootIds:required.archiveRootIds,archiveRequestBound:required.archiveRequestBound,replayPlan:required.replayPlan??null});
  demand(plan.fits && plan.available===usage.available,'whole capture does not fit reserved budget');
  const quote={readTime:source.readTime,canonicalRows:source.canonicalRows,profileRows:source.profileRows,
    profileSince:source.profileSince,canonicalLimit:EXPANDED_FULL_CANONICAL_LIMIT,profileLimit:5000};
  const binding={...pins,readTime:source.readTime,quoteSha256:frozenSourceQuoteHash(quote),optimizedFrozen:true,
    initialReservations:source.preflightReadReservations,maxReservations:plan.available};
  await fs.mkdir(directory,{mode:0o700,recursive:true});
  const requiredAfterSources = plan.directOther + plan.worker;
  let result, failed;
  try{
    result=await acquireFrozenSourceCheckpoint({directory,binding,quote,live,now,approve:async({reservedReads,cost})=>{
      const latest=await observeQuota();
      validateCaptureUsage(latest,{now:now()});
      // Observations carry their evidence time. If updated, count current
      // usage plus the full session reserve; deliberate conservative overlap
      // rather than an unsupported inference that reads were only ours.
      demand(latest.checkedAt===obs.checkedAt&&latest.reads===obs.reads&&latest.writes===obs.writes,
        'external usage changed; refresh and re-admit the next batch');
      const availableAfterPlayerReserve=usage.available-reservedReads-requiredAfterSources;
      demand(availableAfterPlayerReserve>=cost,'no remaining source budget');
      return {locked:true,checkedAt:now(),availableAfterPlayerReserve};
    }});
  }catch(error){failed=error;}
  const journalExists=await fs.lstat(path.join(directory,'journal.json')).then(()=>true,e=>{
    if(e.code==='ENOENT')return false;throw e;
  });
  const archive=journalExists?await seal({directory,outputFile:archiveFile,recipientPublicKey,sourceCommit:pins.sourceCommit,
    phase:'pre-native',attempt:'routine-capture'}):null;
  const receipt={authority:false,publication:false,sourceComplete:Boolean(result?.source?.complete),
    quote,binding,plan,archive,source:result?.source,accounting:result?.accounting??failed?.sourceAccounting??null};
  if(failed){failed.checkpointReceipt=receipt;throw failed;}
  demand(archive&&receipt.sourceComplete,'capture failed to produce an authenticated source checkpoint');
  return receipt;
}
