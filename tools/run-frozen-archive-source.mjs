import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EVENT_COLLECTIONS} from '../workers/ranked/src/events.js';
import {captureFrozenArchiveRoots} from './capture-frozen-archive-roots.mjs';
import {boundedFirestoreResponse} from './full-snapshot-read-fence.mjs';
import {encryptCaptureRecovery,validateRecoveryRecipient} from './capture-recovery.mjs';
import {validateCaptureUsage} from './hosted-frozen-preflight.mjs';
import {connect} from './verifier/firestore.mjs';

const repo='StaticQuasar931/PolyTrack-0.6.3-Ranked';
const branch='refs/heads/codex/scoped-event-capture-20261129-v3';
const project='projects/polytrack-052/databases/(default)/documents';
const prefix=project+'/'+EVENT_COLLECTIONS.history+'/';
const batchUrl='https://firestore.googleapis.com/v1/'+project+':batchGet';
const oath='https://oauth2.googleapis.com/token';
const demand=(ok,m)=>{if(!ok)throw Error('Hosted archive source: '+m);};
const [fixtureFile,quoteFile,runnerRoot]=process.argv.slice(2);
demand(process.env.GITHUB_REPOSITORY===repo && process.env.GITHUB_REF===branch &&
  process.env.GITHUB_RUN_ATTEMPT==='1' && process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT &&
  runnerRoot===process.env.RUNNER_TEMP,'unexpected workflow context or retry');
const config=JSON.parse(await fs.readFile(fixtureFile,'utf8'));
const raw=JSON.parse(await fs.readFile(quoteFile,'utf8'));
const quote=raw.report?.quote, readTime=quote?.readTime;
demand(raw.report?.authority===false&&raw.report?.productionCapture===false&&raw.report.generation===95&&
  raw.report.indexSha256===config.baselineIndex&&raw.report.source===config.quoteSource&&raw.report.catalogSha256===config.catalogPin&&
  /^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA||'')&&
  Number.isFinite(Date.parse(readTime))&&Date.now()>=Date.parse(readTime)&&Date.now()-Date.parse(readTime)<55*60000,
  'quoted production generation or read time changed');
const checkUsage=()=>validateCaptureUsage(config.usage,{maxAgeMs:20*60000});
demand(checkUsage().available>=100&&config.ids.length>0&&config.ids.length<=60,'no safe archive budget');
validateRecoveryRecipient(config.recipient);
const destination=path.join(runnerRoot,'source-archive-roots');
await fs.mkdir(destination,{mode:0o700});
const network=globalThis.fetch, allowed=new Set(config.ids.map(id=>prefix+id));
let requests=0,authorized=0,charged=0;
globalThis.fetch=async(input,opts={})=>{
  const url=String(input);
  if(url===oath)demand(opts.method==='POST'&&++authorized===1,'unexpected repeated token request');
  else if(url===batchUrl){
    const body=JSON.parse(opts.body);
    demand(opts.method==='POST'&&body.readTime===readTime&&
      Object.keys(body).length===2&&Array.isArray(body.documents)&&body.documents.length<=8&&
      body.documents.length>0&&new Set(body.documents).size===body.documents.length&&
      body.documents.every(id=>allowed.has(id)),'unapproved documents or fields');
    for(const id of body.documents)allowed.delete(id);
    charged+=body.documents.length;requests++;
    demand(charged<=config.ids.length&&checkUsage().available>=charged,'archive quota boundary');
  }else throw Error('Archive workflow forbids broad queries and writes');
  const response=await network(input,{...opts,redirect:'error',signal:opts.signal||AbortSignal.timeout(20000)});
  return url===oath?response:boundedFirestoreResponse(response);
};
try{
  const db=await connect(process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,{env:{},mode:'scheduled',
    documentReadLimit:config.ids.length,documentWriteLimit:1,maxReadRetries:0});
  let part=0;
  const observed={call:async (...args)=>{const replies=await db.call(...args);
    await fs.writeFile(path.join(destination,'batch-'+String(part++).padStart(4,'0')+'.json'),JSON.stringify(replies)+'\n',{flag:'wx',mode:0o600,flush:true});
    return replies;}};
  const result=await captureFrozenArchiveRoots({db:observed,catalog:raw.catalog,expectedCatalogHash:config.catalogPin,
    ids:config.ids,readTime,approve:async({reservedRoots,nextRoots})=>checkUsage().available>=reservedRoots+nextRoots});
  demand(charged===result.reservedReads&&requests===result.requests&&
    db.writeAttempts()===0&&allowed.size===0,'archive accounting mismatch');
  const rootEntries={};
  for(const [id,board] of result.roots){
    const bytes=JSON.stringify(board)+'\n';
    await fs.writeFile(path.join(destination,id+'.json'),bytes,{flag:'wx'});
    rootEntries[id]={sha256:createHash('sha256').update(bytes).digest('hex'),paged:result.paged.includes(id)};
  }
  const report={authority:false,publication:false,baselineGeneration:95,baselineIndex:config.baselineIndex,
    catalogPin:config.catalogPin,readTime,sourceCommit:process.env.GITHUB_SHA,roots:result.roots.size,
    missing:result.missing,unavailable:result.unavailable,paged:result.paged,
    reservedReads:charged,backendRequests:requests,documentWrites:0};
  await fs.writeFile(path.join(destination,'source-receipt.json'),JSON.stringify({...report,rootEntries})+'\n',{flag:'wx'});
  const archive=await encryptCaptureRecovery({directory:destination,outputFile:path.join(runnerRoot,'archive-roots.ptenc'),
    recipientPublicKey:config.recipient,sourceCommit:process.env.GITHUB_SHA,attempt:'routine-capture'});
  const terminal={...report,archive};
  await fs.writeFile(path.join(runnerRoot,'archive-root-receipt.json'),JSON.stringify(terminal)+'\n',{flag:'wx'});
  console.log(JSON.stringify(terminal));
}catch(error){
  const receipts=await fs.readdir(destination);
  if(receipts.some(name=>name.startsWith('batch-'))){
    const result={authority:false,publication:false,failed:true,readTime,sourceCommit:process.env.GITHUB_SHA,
      reservedReads:charged,backendRequests:requests,documentWrites:0};
    const archive=await encryptCaptureRecovery({directory:destination,outputFile:path.join(runnerRoot,'archive-roots.ptenc'),
      recipientPublicKey:config.recipient,sourceCommit:process.env.GITHUB_SHA,phase:'failure-state',attempt:'routine-capture'});
    await fs.writeFile(path.join(runnerRoot,'archive-root-receipt.json'),JSON.stringify({...result,archive})+'\n',{flag:'wx'});
  }
  throw error;
}finally{globalThis.fetch=network;}
