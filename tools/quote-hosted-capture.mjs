import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {connect} from './verifier/firestore.mjs';
import {createWorkerCaptureFetch} from './worker-capture-fetch.mjs';
import {boundedFirestoreResponse} from './full-snapshot-read-fence.mjs';
import {decodeSnapshot} from './snapshot-package.mjs';
import {quoteFrozenHostedSource,validateCaptureUsage} from './hosted-frozen-preflight.mjs';

const repo = 'StaticQuasar931/PolyTrack-0.6.3-Ranked';
const branch = 'refs/heads/codex/frozen-capture-live-preflight-20261129';
const collectionNames = ['0.6.2_race_results','0.6.2_profiles_public'];
const catalogUrl = 'https://polytrack-ranked-worker.staticquasar931.workers.dev/v1/events/catalog';
const aggregate = 'https://firestore.googleapis.com/v1/projects/polytrack-052/databases/(default)/documents:runAggregationQuery';
const oauth = 'https://oauth2.googleapis.com/token';
const expected = '803bb25fa6182159d561d5664378b50307fde4101c68c8b3c61ddc4c45886d7b';
const digest = data => createHash('sha256').update(data).digest('hex');
const demand = (ok, m) => { if(!ok)throw Error('Bound capture preflight: '+m); };
const gitRead = f => execFileSync('git',['show','HEAD:'+f],{maxBuffer:32*1024*1024});
const out = process.argv[2];
demand(process.env.GITHUB_REPOSITORY===repo && process.env.GITHUB_REF===branch &&
  process.env.GITHUB_RUN_ATTEMPT==='1' && out && process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT,
  'unexpected repository, path, retry or credential');
const observation = JSON.parse(process.env.POLYTRACK_QUOTA_OBSERVATION||'null');
const budget = validateCaptureUsage(observation);
demand(budget.available>=102,'not enough headroom for the quoted preflight');
const baselineDir = JSON.parse(gitRead('snapshot-current.json')).currentdir;
demand(baselineDir==='public-snapshots95','unexpected baseline generation');
const indexBytes = gitRead(baselineDir+'/index.json');
demand(digest(indexBytes)===expected,'baseline index differs');
const index = JSON.parse(indexBytes);
const entry = index.files['public-export-summary.json'];
demand(/^[a-f0-9]{64}\.bin$/.test(entry?.path),'invalid profile watermark binding');
const summary = JSON.parse(new TextDecoder().decode(await decodeSnapshot(gitRead(baselineDir+'/'+entry.path))));
const profileSince = Date.parse(summary.profilesCapturedAt||summary.capturedAt);
const network = globalThis.fetch;
let queries=0,auth=0,worker=0;
const fenced = async (input,opt={}) => {
  const url=String(input);
  if(url===oauth)demand(opt.method==='POST'&&++auth<=1,'authentication limit');
  else if(url===aggregate){
    const req=JSON.parse(opt.body), q=req.structuredAggregationQuery;
    demand(opt.method==='POST'&&queries<2&&q?.structuredQuery?.from?.[0]?.collectionId===collectionNames[queries]&&
      q?.aggregations?.length===1&&q.aggregations[0].alias==='records'&&q.aggregations[0].count&&
      (queries===0?!req.readTime&&!q.structuredQuery.where:
        typeof req.readTime==='string'&&q.structuredQuery.where?.fieldFilter?.value?.integerValue===String(profileSince)),
      'only two bound count requests allowed');
    queries++;
  }else if(url===catalogUrl)demand(opt.method==='GET'&&++worker===1,'catalog request limit');
  else throw Error('Frozen preflight forbids document scans, writes, and other destinations');
  const rsp=await network(input,{...opt,redirect:'error',signal:opt.signal||AbortSignal.timeout(20000)});
  return url===oauth?rsp:boundedFirestoreResponse(rsp,{maxBytes:2*1024*1024});
};
globalThis.fetch=fenced;
try{
  const raw=process.env.FIREBASE_VERIFIER_SERVICE_ACCOUNT;
  const capture=createWorkerCaptureFetch({fetchImpl:fenced,serviceAccount:raw});
  const response=await capture(catalogUrl,{headers:{Origin:'https://staticquasar931.github.io'}});
  demand(response.ok,'catalog HTTP '+response.status);
  const catalog=await response.json();
  demand(Array.isArray(catalog.periods)&&Array.isArray(catalog.archives)&&catalog.periods.length<=160&&catalog.archives.length<=160,'invalid catalog envelope');
  const db=await connect(raw,{env:{},mode:'scheduled',maxReadRetries:0});
  const quote=await quoteFrozenHostedSource({db,profileSince});
  const report={authority:false,productionCapture:false,source:process.env.GITHUB_SHA,
    generation:95,indexSha256:expected,quote,observedUsage:observation,availableAfterReserve:budget.available,
    catalogSha256:digest(JSON.stringify(catalog)),catalogPeriods:catalog.periods.length,catalogArchives:catalog.archives.length,
    aggregationRequests:queries,workerRequests:worker,documentWrites:db.writeAttempts()};
  demand(queries===2&&worker===1&&report.documentWrites===0,'unexpected metering');
  await fs.writeFile(out,JSON.stringify({report,catalog})+'\n',{flag:'wx'});
  console.log(JSON.stringify(report));
}finally{globalThis.fetch=network;}
