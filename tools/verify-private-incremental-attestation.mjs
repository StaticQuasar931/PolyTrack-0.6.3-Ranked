import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash,createPublicKey,verify} from 'node:crypto';
const base='https://api.github.com/repos/StaticQuasar931/PolyTrack-0.6.3-Ranked';
const check=(v,m)=>{if(!v)throw Error(m);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const record=Buffer.from(process.env.ATTESTATION||'','base64url');
const signature=Buffer.from(process.env.SIGNATURE||'','base64url');
const trust=JSON.parse(await fs.readFile(new URL('./private-incremental-attestor.json',import.meta.url)));
check(record.length>0&&record.length<2048&&signature.length===64,'Invalid signed receipt');
check(verify(null,record,createPublicKey(trust.publicKey),signature),'Invalid attestor signature');
const a=JSON.parse(record);
check(a.candidate===trust.expected.candidate&&
 a.source==='881486b37f793f249434a12a402d5bdf2856a483'&&a.baseline===99&&a.cutoff==='2026-12-05T09:20:53.800410Z'&&
 a.scanManifest==='133e4cd297d6b9c5310fc4b62b3e5ee07c458a680b7dd493dd18f5e8759f8486'&&a.rows===6243&&
 a.files===trust.expected.files&&a.verifiedBindings===trust.expected.verifiedBindings&&a.remaining===trust.expected.remaining&&a.priorVerifiedPreserved===trust.expected.priorVerifiedPreserved&&a.priorVerifiedImproved===trust.expected.priorVerifiedImproved&&a.interim===trust.expected.interim&&a.published===false,'Candidate scope differs');
for(const [key,value] of Object.entries(trust.expected))check(JSON.stringify(a[key])===JSON.stringify(value),'Signed final field differs: '+key);
const headers={Authorization:'Bearer '+process.env.GH_READ_TOKEN,Accept:'application/vnd.github+json'};
const get=async p=>{
 const r=await fetch(base+p,{headers,signal:AbortSignal.timeout(20000)});
 check(r.ok,'GitHub evidence unavailable '+r.status);return r;
};
const [run,artifact]=await Promise.all([get('/actions/runs/47504806063').then(r=>r.json()),get('/actions/artifacts/15926485652').then(r=>r.json())]);
const expected='1b59c0d96889c3c73bb6d2556fd4ce5ae06c45f9c1832677f67f3b869cab4086';
check(run.conclusion==='success'&&run.head_sha==='3234074a69feadfdb365fb38c9deaae2bd742287'&&
 !artifact.expired&&artifact.workflow_run?.id===run.id&&artifact.digest==='sha256:'+expected,'Capture artifact differs');
const zip=Buffer.from(await (await get('/actions/artifacts/15926485652/zip')).arrayBuffer());
check(sha(zip)===expected,'Encrypted handoff ZIP digest mismatch');
console.log(JSON.stringify({candidate:a.candidate,cutoff:a.cutoff,baseline:a.baseline,captureRows:a.rows,
 encryptedZipVerified:true,signedLocalReplayBindings:a.verifiedBindings,hostedNativeVerification:false,remaining:a.remaining,interim:a.interim,completion:a.completion,releaseGatePassed:a.releaseGatePassed,publicationAuthority:false}));
