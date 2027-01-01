// A metadata refusal is not a capture checkpoint. The only eligible tree is
// the independently restored public baseline plus its pre-existing retry cache.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validateRecoveryRecipient,encryptCaptureRecovery} from './capture-recovery.mjs';
import {repeatsRejectedCoverage} from './coverage-stop.mjs';
import {PRIVATE_SNAPSHOT_INDEX_BYTES} from './private-snapshot-index.mjs';
import {takeScheduledMetadataStop} from './update-public-snapshot.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const encode=v=>Buffer.from(JSON.stringify(v)+'\n');
const valid=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
const check=ok=>{if(!ok)throw Error('Metadata-only recovery not proven');};
const retry='export-progress.json', artifact='polytrack-metadata-refusal.ptenc';
const missing=e=>{if(e.code==='ENOENT')return null;throw e;};
const stat=p=>fs.lstat(p).catch(missing);
const stage=root=>path.join(root,'local-reports','snapshot-staging');

// An interrupted write may leave the final name behind. Trust only the digest
// returned after the existing writer closed the file, never its existence.
export async function verifyFullRecovery(file,expected,sourceCommit,attempt,recipient) {
  if(!valid(expected))throw Error('Missing full recovery completion receipt');
  const a=await fs.lstat(file);
  check(a.isFile() && a.nlink===1 && a.size>512 && a.size<=256*1024*1024);
  const fd=await fs.open(file,'r');
  const hash=createHash('sha256'),head=Buffer.alloc(8204);
  let offset=0;
  try {
    const opened=await fd.stat();
    check(opened.dev===a.dev && opened.ino===a.ino && opened.size===a.size);
    for await(const b of fd.createReadStream({autoClose:false})) {
      if(offset<head.length)b.copy(head,offset);
      offset+=b.length;
      check(offset<=a.size);
      hash.update(b);
    }
  } finally {await fd.close();}
  const end=await fs.lstat(file);
  check(end.dev===a.dev && end.ino===a.ino && end.ctimeMs===a.ctimeMs && end.nlink===1 &&
    end.size===a.size && offset===a.size && hash.digest('hex')===expected);
  const size=head.readUInt32BE(8);
  check(head.subarray(0,8).equals(Buffer.from('PTREC01\n')) && size>0 && size<=8192 && size+28<offset);
  const h=JSON.parse(head.subarray(12,12+size));
  check(h.schemaVersion===1 && h.sourceCommit===sourceCommit && h.attempt===attempt &&
    ['pre-native','failure-state'].includes(h.phase) &&
    h.recipientFingerprint===sha(validateRecoveryRecipient(recipient).export({type:'spki',format:'der'})));
}

async function bytes(file,max) {
  const a=await fs.lstat(file);
  check(a.isFile() && a.nlink===1 && a.size>0 && a.size<=max);
  const fd=await fs.open(file,'r');
  try {
    const b=await fd.stat();
    check(b.isFile() && b.dev===a.dev && b.ino===a.ino && b.size===a.size);
    const data=await fd.readFile(), end=await fs.lstat(file);
    check(end.isFile() && end.nlink===1 && end.dev===a.dev && end.ino===a.ino && end.size===a.size &&
      end.mtimeMs===a.mtimeMs && end.ctimeMs===a.ctimeMs && data.length===a.size);
    return data;
  } finally {await fd.close();}
}

async function retryPin(directory) {
  const file=path.join(directory,retry);
  if(!await stat(file))return 'absent';
  const raw=await bytes(file,16*1024*1024), data=JSON.parse(raw), records=data?.raceExport?.records;
  check(records && typeof records==='object' && !Array.isArray(records) && Object.keys(records).length<=20000 &&
    isDeepStrictEqual(data,{schemaVersion:2,projectId:'polytrack-052',raceExport:{records}}));
  return sha(raw);
}

// Same ordinal path, length, SHA-256 framing as the independently restored Gen104 tree.
// Bounded to this exact inventory. No inference of identity from a size or a timestamp.
async function checkTree(directory,base) {
  check(await fs.realpath(directory)===directory);
  const names=[];
  let sum=0;
  async function visit(folder,prefix) {
    const dir=await fs.lstat(folder);
    check(dir.isDirectory() && prefix.length<512);
    const children=await fs.readdir(folder,{withFileTypes:true});
    check(children.length>0);
    for(const entry of children) {
      const name=prefix+entry.name;
      check(/^[a-zA-Z0-9_./-]+$/.test(name) && name.length<512 && !entry.isSymbolicLink());
      if(entry.isDirectory())await visit(path.join(folder,entry.name),name+'/');
      else if(name!==retry) {
        check(entry.isFile() && names.length<base.files);
        names.push(name);
      }
    }
  }
  await visit(directory,'');
  check(names.length===base.files);
  const digest=createHash('sha256');
  for(const name of names.sort()) {
    const b=await bytes(path.join(directory,name),Math.min(base.bytes-sum,(name==='overall.json'?32:16)*1024*1024));
    sum+=b.length;
    digest.update(encode([name,b.length,sha(b)]));
  }
  check(sum===base.bytes && digest.digest('hex')===base.sha256);
}

// Pins are supplied by reviewed code only, never by a job input or a staging file.
export function bindMetadataRecovery(pins,{consume=takeScheduledMetadataStop, matches=repeatsRejectedCoverage}={}) {
  const base=Object.freeze({...pins});
  async function context(env) {
    const {GITHUB_RUN_ID:run,GITHUB_RUN_ATTEMPT:attempt,GITHUB_WORKSPACE:root,RUNNER_TEMP:temp,
      SNAPSHOT_NATIVE_SOURCE_COMMIT:commit}=env;
    check(env.GITHUB_EVENT_NAME==='schedule' && env.GITHUB_REF==='refs/heads/main' &&
      env.GITHUB_REPOSITORY==='StaticQuasar931/PolyTrack-0.6.3-Ranked' && env.GITHUB_JOB==='sync' &&
      env.GITHUB_SHA===commit && /^[a-f0-9]{40}$/.test(commit) && /^[1-9]\d{0,15}$/.test(run) &&
      /^[1-9]\d{0,6}$/.test(attempt) && env.ONE_OFF_NATIVE!=='true' && env.REPLAY_DOCUMENT_LIMIT==='100' &&
      env.VERIFICATION_AUTHORITY==='snapshot-native');
    check(path.isAbsolute(root) && await fs.realpath(root)===root && path.isAbsolute(temp) &&
      await fs.realpath(temp)===temp && root!==temp && !temp.startsWith(root+path.sep));
    const key=validateRecoveryRecipient(env.RECOVERY_PUBLIC_KEY);
    check(sha(key.export({type:'spki',format:'der'}))===base.recipient);
    return {run,attempt,commit,root,temp};
  }
  async function before(env) {
    try {
      const {root,temp}=await context(env), directory=stage(root);
      check(!await stat(path.join(temp,artifact)));
      if(await stat(directory)) {
        check(await fs.realpath(directory)===directory);
        const names=await fs.readdir(directory);
        check(names.every(name=>name===retry));
      }
      return await retryPin(directory);
    } catch {return null;} // Ineligible context always retains the normal recovery path.
  }
  async function prove(env,pin) {
    const {run,attempt,commit,root,temp}=await context(env);
    check((pin==='absent'||valid(pin)) && !await stat(path.join(temp,'polytrack-recovery.ptenc')));
    const directory=stage(root);
    check((await bytes(path.join(root,'local-reports','snapshot-staging-base.json'),256))
      .equals(encode({schemaVersion:1,generation:104})));
    check(sha(await bytes(path.join(root,'snapshot-current.json'),16384))===base.pointer &&
      sha(await bytes(path.join(root,'public-snapshots104','index.json'),PRIVATE_SNAPSHOT_INDEX_BYTES))===base.index);
    check(await retryPin(directory)===pin);
    await checkTree(directory,base);
    check(await retryPin(directory)===pin);
    return {run,attempt,commit,base,retryPin:pin};
  }
  async function seal(result,pin,env) {
    const stop=consume(result);
    if(!stop || !pin)return null;
    const {proof,root,sourceCommit}=stop;
    check(root===env.GITHUB_WORKSPACE && sourceCommit===env.GITHUB_SHA && result.phase==='overall-source' &&
      result.deferred===true && result.published===false && result.previousPackagePreserved===true &&
      proof.kind==='overall-meta-refusal-v1' && proof.reads===1 && proof.document==='0.6.2_s1_release_meta/current' &&
      proof.retainedIndexSha256===base.index && Date.parse(proof.readTime)<=Date.now() &&
      matches(base.index,{builtRevision:proof.builtRevision,dirty:proof.dirty,sourceBundle:proof},proof.readTime));
    const binding=await prove(env,pin);
    const body=encode({binding,proof,phase:'overall-source',deferred:true,published:false,authority:false});
    const directory=await fs.mkdtemp(path.join(env.RUNNER_TEMP,'metadata-stop-'));
    const outputFile=path.join(env.RUNNER_TEMP,artifact);
    const file=path.join(directory,'refusal.json');
    try {
      check(body.length<=4096);
      await fs.writeFile(file,body,{flag:'wx',mode:0o600});
      const saved=await encryptCaptureRecovery({directory,outputFile,recipientPublicKey:env.RECOVERY_PUBLIC_KEY,
        sourceCommit,attempt:'routine-capture',phase:'failure-state'});
      const digest=saved.ciphertextSha256;
      check(saved.files===1 && saved.sourceBytes===body.length && sha(await bytes(outputFile,16384))===digest);
      // Only opaque hashes cross job steps. Neither the retry pin nor raw metadata is exported.
      return {digest,binding:sha(encode([binding,digest]))};
    } finally {
      await fs.unlink(file).catch(missing);
      await fs.rmdir(directory);
    }
  }
  async function verify(env) {
    const digest=env.METADATA_CIPHER_SHA256;
    check(valid(digest) && valid(env.METADATA_BINDING) &&
      env.CAPTURE_OUTCOME==='success' && env.CAPTURE_STATUS==='deferred');
    const {root,temp}=await context(env);
    const binding=await prove(env,await retryPin(stage(root)));
    check(sha(encode([binding,digest]))===env.METADATA_BINDING);
    const data=await bytes(path.join(temp,artifact),16384);
    check(data.length>512 && data.subarray(0,8).equals(Buffer.from('PTREC01\n')) && sha(data)===digest);
    const size=data.readUInt32BE(8);
    check(size>0 && size<=8192 && size+28<data.length);
    const header=JSON.parse(data.subarray(12,12+size));
    check(header.schemaVersion===1 && header.recipientFingerprint===base.recipient &&
      header.sourceCommit===binding.commit && header.phase==='failure-state' && header.attempt==='routine-capture');
    return true;
  }
  return Object.freeze({before,seal,verify});
}

export const metadataRecovery=bindMetadataRecovery({
  files:114791,bytes:331825062,sha256:'d8244d535e9ca2eb472d144735ad76f84c3e91dd2ce1c4e5585914d025f9cdfb',
  index:'d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4',
  pointer:'9aa9cd661e66855ee593036c96b343edb2add88bacd2cdd7600ce67f358c4091',
  recipient:'7384911e4911cef0389d4e789fef8343e76d8c3a67a79ef051223097c9b18fd1'
});
