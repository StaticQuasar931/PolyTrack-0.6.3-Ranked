import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {exactScopeDigest} from './exact-private-verifier-scope.mjs';

const [base,artifact,planFile,commit,output]=process.argv.slice(2);
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const plan=await read(planFile), expected=new Set(plan.keys);
assert.equal(expected.size,plan.keys.length);
const live=base;
const nativePath=path.join(artifact,'verified.json');
const nativeBytes=await fs.readFile(nativePath), native=JSON.parse(nativeBytes);
const terminal=await read(path.join(artifact,'exact-pilot-complete.json'));
const prepared=await read(path.join(artifact,'prepared.json'));
assert.equal(terminal.sourceCommit,commit);
assert.deepEqual(prepared.publishedBaseline,plan.pins);
assert.equal(hash(await fs.readFile(path.join(live,'public-snapshots97/index.json'))),plan.pins.indexSha256);
assert.equal(terminal.nativeReceiptSha256,hash(nativeBytes));
assert.deepEqual(terminal.counts,native.counts);
assert.deepEqual(terminal.sourceBinding,native.sourceBinding);
assert.equal(native.sourceBinding.sourceCommit,commit);
assert.equal(native.previousLedgerManifestHash,plan.pins.ledgerManifestHash);
assert.equal(native.engineDigest,plan.engineDigest);
assert.equal(native.verifierFingerprint,'c4afb33f1a05816cfd54cd45a19094925f75a10daa393bc9945fcc31e1708375');
assert.equal(terminal.publication,false);
assert.equal(terminal.authority,false);
assert.equal(terminal.backendReads,0);assert.equal(terminal.backendWrites,0);
assert.equal(prepared.backendReads,0);assert.equal(prepared.backendWrites,0);
const digest=exactScopeDigest({keys:plan.keys,sourceSha256:plan.pins.indexSha256,ledgerHash:plan.pins.ledgerManifestHash,
  engineDigest:plan.engineDigest,captureSha256:native.sourceBinding.captureSha256});
assert.deepEqual(terminal.scope,native.privateExactDispatch);
assert.equal(native.privateExactDispatch.digest,digest);
assert.equal(native.verificationComplete,false);
assert.equal(native.privateExactDispatch.scheduled,expected.size);
const runtime=path.join(base,'tools');
const moduleFor=name=>import(pathToFileURL(path.join(runtime,name)));
const {readLedger,ledgerKey,ledgerBinding,ledgerDisposition}=await moduleFor('native-verification-ledger.mjs');
const {buildNativeVerificationPolicy}=await moduleFor('native-verification-policy.mjs');
const {decodeSnapshot}=await moduleFor('snapshot-package.mjs');
const old=readLedger({root:path.join(live,'verification-ledger'),expectedManifestHash:plan.pins.ledgerManifestHash});
assert.equal(old.entries.length,plan.pins.ledgerEntries);
const baseline=new Map(old.entries.map(entry=>[entry.key,entry]));
const counts={verified:0,failed:0,skipped:0,blocked:0,held:0,excluded:0}, reasons={};
const yes=new Set(),seen=new Set();
for(const d of native.decisions){
  assert.ok(expected.has(d.key)&&!seen.has(d.key)&&!baseline.has(d.key),'unknown, reused or repeated replay key');
  seen.add(d.key);
  assert.equal(ledgerKey(ledgerBinding(d.binding,'normal')),d.key);
  assert.ok(plan.trackIds.includes(d.binding.trackId));
  assert.ok(Object.hasOwn({verified:1,mismatch:1,unprocessed:1,unavailable:1,held:1,excluded:1},d.status));
  const group={mismatch:'failed',unprocessed:'skipped',unavailable:'blocked'}[d.status]??d.status;
  counts[group]++;
  reasons[d.reason]=(reasons[d.reason]??0)+1;
  if(d.status==='verified'){assert.equal(d.reason,'native_exact_finish');yes.add(d.key);}
}
assert.deepEqual(seen,expected);
assert.equal(native.counts.nativeDispatched<=expected.size,true);
for (const [key,count] of Object.entries({verified:counts.verified,mismatch:counts.failed,unprocessed:counts.skipped,
  unavailable:counts.blocked,held:counts.held,excluded:counts.excluded}))assert.equal(native.counts[key],count);
let newProofs=[];
if(yes.size){
  const cp=await read(path.join(artifact,'proof-terminal.json'));
  assert.equal(cp.ledgerManifestHash,native.ledgerManifestHash);
  assert.equal(cp.previousLedgerManifestHash,plan.pins.ledgerManifestHash);
  const folder=cp.directory.split(/[\\/]/).at(-1);
  assert.match(folder,/^completed-[A-Za-z0-9_-]+$/);
  const directory=path.join(artifact,'local-reports/native-proof-checkpoints',folder);
  if(cp.evidenceFile){
    assert.equal(cp.evidenceFile,'verification.json');
    assert.equal(hash(await fs.readFile(path.join(directory,cp.evidenceFile))),cp.evidenceSha256);
  }
  const ledger=readLedger({root:path.join(directory,'ledger'),expectedManifestHash:terminal.ledgerManifestHash});
  for(const entry of ledger.entries){
    if(baseline.has(entry.key)) assert.deepEqual(entry,baseline.get(entry.key));
    else {
      assert.ok(yes.has(entry.key));
      assert.equal(ledgerDisposition(entry),'verified');
      assert.ok(entry.witnesses.some(w=>w.review.disposition==='approved'&&w.engineDigest===plan.engineDigest&&
        w.verifierFingerprint===native.verifierFingerprint));
      newProofs.push(entry);
    }
  }
  assert.equal(ledger.entries.length,baseline.size+yes.size);
  assert.equal(newProofs.length,yes.size);
  buildNativeVerificationPolicy({root:live,entries:newProofs});
  const packed=path.join(live,'public-snapshots97'), index=await read(path.join(packed,'index.json'));
  async function checked(rel){
    const desc=index.files[rel];
    assert.ok(/^[a-f0-9]{64}$/.test(desc?.sha256??'')&&desc.path===desc.sha256+'.bin');
    const data=await fs.readFile(path.join(packed,desc.path));
    assert.equal(hash(data),desc.sha256);
    const plain=Buffer.from(await decodeSnapshot(data));
    assert.equal(plain.length,desc.decodedBytes);
    return JSON.parse(plain.toString('utf8'));
  }
  for(const entry of newProofs){
    const b=entry.binding;
    const c=await checked('canonical/'+b.trackId+'/'+b.accountId+'.json');
    const r=await checked('recordings/'+b.uploadId+'.json');
    assert.equal(ledgerKey(ledgerBinding(c,'normal')),entry.key);
    assert.equal(r.trackId,b.trackId);assert.equal(r.frames,b.frames);
    assert.equal(r.replayHash,b.replayHash);assert.equal(hash(r.recording),b.replayHash);
  }
}
const report={commit,assigned:expected.size,attempted:native.counts.nativeDispatched,counts,reasons,
  ledgerManifestHash:terminal.ledgerManifestHash,receiptSha256:terminal.nativeReceiptSha256,
  usableProofs:newProofs.length,maxRssKiB:terminal.maxRssKiB,backendReads:0,backendWrites:0,publication:false,authority:false};
await fs.writeFile(output,JSON.stringify({...report,checkedKeys:[...seen],proofKeys:[...yes]},null,2)+'\n',
  {flag:'wx',mode:0o600,flush:true});
console.log(JSON.stringify(report,null,2));
