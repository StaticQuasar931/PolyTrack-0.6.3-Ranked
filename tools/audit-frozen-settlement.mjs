import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EVENT_COLLECTIONS} from '../workers/ranked/src/events.js';
import {eventDecode} from '../workers/ranked/src/events-store.js';
import {connect} from './verifier/firestore.mjs';
import {boundedFirestoreResponse} from './full-snapshot-read-fence.mjs';
import {validateCaptureUsage} from './hosted-frozen-preflight.mjs';
const demand=(ok,m)=>{if(!ok)throw Error('Frozen settlement audit: '+m);};
const config=JSON.parse(await fs.readFile(process.argv[2],'utf8')), dir=process.argv[3],readTime=config.readTime;
const base='projects/polytrack-052/databases/(default)/documents';
const prefix=base+'/'+EVENT_COLLECTIONS.archives+'/';
const url='https://firestore.googleapis.com/v1/'+base+':batchGet',oauth='https://oauth2.googleapis.com/token';
const day=Date.parse(readTime);
demand(process.env.GITHUB_REPOSITORY==='StaticQuasar931/PolyTrack-0.6.3-Ranked'&&
  process.env.GITHUB_REF==='refs/heads/codex/scoped-event-settlement-20261129'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&
  dir===process.env.RUNNER_TEMP&&Date.now()>=day&&Date.now()-day<55*60000&&
  Array.isArray(config.targets)&&config.targets.length===1&&new Set(config.targets.map(x=>x.id)).size===1,'invalid hosted scope');
const sorted=v=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(sorted(v))).digest('hex');
demand(config.targets.every(t=>/^[a-zA-Z0-9_-]{1,64}$/.test(t.id)&&/^[a-f0-9]{64}$/.test(t.entriesSha256)&&
  /^[a-f0-9]{64}$/.test(t.trackId)&&Number.isSafeInteger(t.archivedAt)&&Number.isSafeInteger(t.scoredRows)),
  'invalid target identity');
const approved=()=>validateCaptureUsage(config.usage,{maxAgeMs:25*60000});
demand(approved().available>=100,'insufficient reserved reads');
const allowed=new Set(config.targets.map(t=>prefix+t.id)),targets=new Map(config.targets.map(t=>[prefix+t.id,t]));
const fetchImpl=globalThis.fetch;let auth=0,charged=0,requests=0;
globalThis.fetch=async(input,opt={})=>{
  if(String(input)===oauth)demand(opt.method==='POST'&&++auth===1,'too many OAuth attempts');
  else if(String(input)===url){
    const x=JSON.parse(opt.body);
    demand(opt.method==='POST'&&x.readTime===readTime&&Object.keys(x).length===2&&Array.isArray(x.documents)&&
      x.documents.length>0&&x.documents.length<=8&&new Set(x.documents).size===x.documents.length&&
      x.documents.every(id=>allowed.has(id))&&approved().available>=charged+x.documents.length,'out-of-scope or stale quota');
    for(const item of x.documents)allowed.delete(item);
    charged+=x.documents.length;requests++;
  }else throw Error('Settlement audit forbids all other production traffic and writes');
  const result=await fetchImpl(input,{...opt,redirect:'error'});
  return String(input)===oauth?result:boundedFirestoreResponse(result);
};
const results=[];
try{
 const db=await connect(process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,{env:{},mode:'scheduled',
   documentReadLimit:1,documentWriteLimit:1,maxReadRetries:0});
 for(let i=0;i<config.targets.length;i+=8){
  const documents=config.targets.slice(i,i+8).map(t=>prefix+t.id),pending=new Set(documents);
  const reply=await db.call(':batchGet',{documents,readTime});
  demand(Array.isArray(reply)&&reply.length===documents.length,'incomplete settlement batch');
  for(const item of reply){
   const name=item.found?.name??item.missing,t=targets.get(name);
   demand(pending.delete(name)&&item.readTime===readTime&&t&&Boolean(item.found)!==Boolean(item.missing),'settlement binding changed');
   if(item.missing){results.push({id:t.id,status:'missing'});continue;}
   const raw=eventDecode({mapValue:{fields:item.found.fields||{}}});
   demand(raw.period?.id===t.id&&raw.period?.trackId===t.trackId&&raw.archivedAt===t.archivedAt&&
     Array.isArray(raw.entries)&&raw.entries.length<=500&&typeof raw.settled==='boolean'&&
     Array.isArray(raw.unresolvedRunIds)&&raw.unresolvedRunIds.length<=2048,'untrusted cutoff contract');
   results.push({id:t.id,status:'found',cleaned:raw.cleaned===true,settled:raw.settled,unresolved:raw.unresolvedRunIds.length,
     publicationMatches:hash(raw.entries)===t.entriesSha256,scoredRows:raw.entries.length});
  }
 }
 demand(allowed.size===0&&db.writeAttempts()===0,'settlement usage mismatch');
}finally{
 globalThis.fetch=fetchImpl;
 const receipt={authority:false,publication:false,readTime,sourceArchive:config.sourceArchive,results,requests,charged,writes:0,
   complete:results.length===config.targets.length};
 await fs.writeFile(path.join(dir,'frozen-settlement-audit.json'),JSON.stringify(receipt)+'\n',{flag:'wx'});
 console.log(JSON.stringify({complete:receipt.complete,settled:results.filter(r=>r.settled).length,
  unresolved:results.reduce((n,x)=>n+(x.unresolved||0),0),missing:results.filter(r=>r.status==='missing').length,
  publicationMatches:results.filter(r=>r.publicationMatches).length,requests,charged,writes:0}));
}
