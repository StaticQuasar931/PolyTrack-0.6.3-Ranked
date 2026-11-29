import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {connect} from './verifier/firestore.mjs';
import {quoteFrozenHostedSource,validateCaptureUsage} from './hosted-frozen-preflight.mjs';
import {acquireFrozenSourceCheckpoint,frozenSourceQuoteHash} from './hosted-frozen-source.mjs';
import {createFullSnapshotReadFence,boundedFirestoreResponse} from './full-snapshot-read-fence.mjs';
import {encryptCaptureRecovery,validateRecoveryRecipient} from './capture-recovery.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const demand=(ok,reason)=>{if(!ok)throw Error('Hosted source-only census: '+reason);};
const cfg=JSON.parse(await fs.readFile(process.argv[2],'utf8')), tmp=process.argv[3];
const sourceCommit=process.env.GITHUB_SHA;
const root='https://firestore.googleapis.com/v1/projects/polytrack-052/databases/(default)/documents';
const oauth='https://oauth2.googleapis.com/token';
const maxReservations=37500;
demand(process.env.GITHUB_REPOSITORY==='StaticQuasar931/PolyTrack-0.6.3-Ranked'&&
  process.env.GITHUB_REF==='refs/heads/codex/canonical-refresh-20261129-v2'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&
  tmp===process.env.RUNNER_TEMP&&/^[a-f0-9]{40}$/.test(sourceCommit||'')&&process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,
  'invalid workflow identity or retried attempt');
const admit=()=>validateCaptureUsage(cfg.usage,{maxAgeMs:20*60000});
demand(admit().available>=maxReservations,'the fresh observation cannot fit the source-only reserve');
validateRecoveryRecipient(cfg.recipient);
const gitRead=f=>execFileSync('git',['show','HEAD:'+f],{maxBuffer:32*1024*1024});
demand(JSON.parse(gitRead('snapshot-current.json')).currentdir==='public-snapshots96'&&
  sha(gitRead('public-snapshots96/index.json'))===cfg.indexSha256&&
  cfg.profileSince===1795860545270, 'published generation or profile watermark changed');
const ledgerSha256=sha(gitRead('verification-ledger-current.json'));
const engineSha256=sha(gitRead('tools/verifier/engine-manifest.json'));
const directory=path.join(tmp,'frozen-canonical-source');
await fs.mkdir(directory,{mode:0o700});
const transport=globalThis.fetch;
let auth=0,counts=0,fence=null;
const col=['0.6.2_race_results','0.6.2_profiles_public'];
globalThis.fetch=async(input,opt={})=>{
  const url=String(input);
  if(url===oauth){
    demand(opt.method==='POST'&&++auth===1,'unexpected repeated OAuth request');
    return transport(input,{...opt,redirect:'error'});
  }
  if(url===root+':runAggregationQuery'&&!fence){
    const q=JSON.parse(opt.body),body=q.structuredAggregationQuery;
    demand(counts<2&&opt.method==='POST'&&body?.structuredQuery?.from?.[0]?.collectionId===col[counts]&&
      body?.aggregations?.length===1&&body.aggregations[0]?.alias==='records'&&body.aggregations[0]?.count&&
      (counts===0?!q.readTime&&!body.structuredQuery.where:
        typeof q.readTime==='string'&&body.structuredQuery.where?.fieldFilter?.value?.integerValue===String(cfg.profileSince)),
      'only two same-point source counts are allowed');
    counts++;
    return boundedFirestoreResponse(await transport(input,{...opt,redirect:'error'}),{maxBytes:64*1024});
  }
  demand(fence&&url===root+':runQuery'&&opt.method==='POST','only the two journalled source scans may read documents');
  return fence.fetch(input,{...opt,redirect:'error'});
};
let quote,binding,result,estimate,failed;
try{
  const db=await connect(process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,{env:{},mode:'scheduled',maxReadRetries:0});
  const quoted=await quoteFrozenHostedSource({db,profileSince:cfg.profileSince});
  quote={readTime:quoted.readTime,canonicalRows:quoted.canonicalRows,profileRows:quoted.profileRows,
    profileSince:quoted.profileSince,canonicalLimit:36000,profileLimit:5000};
  estimate=quoted.preflightReadReservations+quote.canonicalRows+1+quote.profileRows+1+
    Math.floor(quote.profileRows/100)+1;
  demand(quote.canonicalRows<quote.canonicalLimit&&quote.profileRows<quote.profileLimit&&
    estimate<=maxReservations&&admit().available>=maxReservations,'same-point source quote does not fit');
  binding={sourceCommit,generation:96,indexSha256:cfg.indexSha256,quoteSha256:frozenSourceQuoteHash(quote),
    readTime:quote.readTime,ledgerSha256,engineSha256,optimizedFrozen:true,initialReservations:quoted.preflightReadReservations,maxReservations};
  await fs.writeFile(path.join(directory,'source-binding.json'),JSON.stringify({quote,binding,estimate})+'\n',{flag:'wx',mode:0o600,flush:true});
  fence=createFullSnapshotReadFence({fetchImpl:transport,combinedReadLimit:maxReservations,expandedFullCapture:true,
    initialCombinedReservations:quoted.preflightReadReservations,optimizedFrozen:true});
  result=await acquireFrozenSourceCheckpoint({directory,binding,quote,live:db,approve:async({reservedReads,cost})=>{
    const available=admit().available;
    demand(fence.report().combinedReadReservations===reservedReads&&reservedReads+cost<=maxReservations,
      'independent source accounting disagrees');
    return {locked:true,checkedAt:Date.now(),availableAfterPlayerReserve:available-reservedReads};
  }});
  demand(result.accounting.reservedReads===fence.report().combinedReadReservations&&
    db.writeAttempts()===0&&result.accounting.reservedReads===estimate,'source reservation or writes differed');
}catch(error){failed=error;}
finally{globalThis.fetch=transport;}

const parts=[];
const archiveDir=path.join(tmp,'frozen-source-parts');
await fs.mkdir(archiveDir,{mode:0o700});
const list=(await fs.readdir(directory)).filter(n=>/^(source-binding|journal|page-\d{4})\.json$/.test(n)).sort();
let folder=null,size=0,partFiles=[];
const finish=async()=>{
  if(!folder)return;
  const outputFile=path.join(archiveDir,'part-'+String(parts.length).padStart(3,'0')+'.ptenc');
  const receipt=await encryptCaptureRecovery({directory:folder,outputFile,recipientPublicKey:cfg.recipient,
    sourceCommit,attempt:'routine-capture',phase:failed?'failure-state':'pre-native'});
  parts.push({...receipt,file:path.basename(outputFile),paths:partFiles});
};
for(const name of list){
  const f=path.join(directory,name), stat=await fs.lstat(f);
  demand(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=16*1024*1024,'invalid frozen checkpoint part');
  if(!folder||size+stat.size>96*1024*1024){
    await finish();
    demand(parts.length<24,'checkpoint cohort exceeds archive volume');
    folder=await fs.mkdtemp(path.join(tmp,'frozen-source-seal-'));size=0;partFiles=[];
  }
  await fs.copyFile(f,path.join(folder,name));
  size+=stat.size;partFiles.push(name);
}
await finish();
const receipt={authority:false,publication:false,generationBase:96,sourceCommit,sourceComplete:!failed&&result?.source?.complete===true,
  quote,binding,estimate,countRequests:counts,source:result?.source,accounting:result?.accounting??failed?.sourceAccounting??null,
  fence:fence?.report()??null,parts};
await fs.writeFile(path.join(archiveDir,'source-receipt.json'),JSON.stringify(receipt)+'\n',{flag:'wx'});
console.log(JSON.stringify({...receipt,parts:parts.map(({file,bytes,ciphertextSha256})=>({file,bytes,ciphertextSha256}))}));
if(failed)throw failed;
demand(receipt.sourceComplete&&parts.length>0,'missing complete encrypted source receipt');
