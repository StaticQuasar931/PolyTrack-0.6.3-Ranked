import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {captureFullCanonical} from './full-canonical-capture.mjs';
import {captureProfileDelta} from './capture-profile-delta.mjs';
import {scanFrozenCaptureSources} from './scan-frozen-capture-sources.mjs';
import {openFrozenQueryJournal} from './frozen-query-journal.mjs';
import {EXPANDED_FULL_CANONICAL_LIMIT} from './full-snapshot-policy.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const deny = () => { throw Error('Offline frozen materialization forbids backend network access'); };
const demand = (ok, reason) => { if (!ok) throw Error('Frozen capture source: ' + reason); };
const quoteHash = quote => sha(JSON.stringify(quote));
function validate(binding,quote) {
  demand(binding?.quoteSha256 === quoteHash(quote) && binding.readTime === quote.readTime &&
    quote.canonicalLimit <= EXPANDED_FULL_CANONICAL_LIMIT && quote.profileLimit <= 5000,
    'source quote and pins differ');
}
export {quoteHash as frozenSourceQuoteHash};

// This phase reads the exact frozen database point. The destination is an
// encrypted-artifact input, not a public snapshot or provisional proof.
export async function acquireFrozenSourceCheckpoint({directory,binding,quote,live,approve,now}={}) {
  validate(binding,quote);
  const journal = await openFrozenQueryJournal({directory,binding,live,approve,now});
  try {
    const result = await scanFrozenCaptureSources({db:journal.db,...quote});
    const accounting = journal.report();
    demand(result.canonical.pages + result.profiles.pages === accounting.completedPages &&
      accounting.position === accounting.completedPages && !accounting.pending,'unreconciled page coverage');
    return {source:result,accounting,authority:false};
  } catch (error) {
    error.sourceAccounting = journal.report();
    throw error;
  } finally { journal.close(); }
}

// Use only after re-establishing the pinned published staging base. Every
// original importer and proof check runs; this adapter provides no authority.
export async function applyFrozenSourceCheckpoint({directory,binding,quote,staging,checkpoints}={}) {
  validate(binding,quote);
  const scanRoot = await fs.realpath(directory);
  const stageRoot = await fs.realpath(staging);
  const overlaps = (base,target) => {
    const rel=path.relative(base,target);
    return rel==='' || (!rel.startsWith('..'+path.sep) && rel!=='..' && !path.isAbsolute(rel));
  };
  demand(!overlaps(scanRoot,stageRoot) && !overlaps(stageRoot,scanRoot),'checkpoint and staging must be disjoint');
  const journal = await openFrozenQueryJournal({directory,binding,live:{call:deny},approve:deny});
  try {
    const summaryFile=path.join(stageRoot,'public-export-summary.json');
    const stat=await fs.lstat(summaryFile);
    demand(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=2*1024*1024,'invalid profile baseline summary');
    const summary=JSON.parse(await fs.readFile(summaryFile,'utf8'));
    demand(Date.parse(summary.profilesCapturedAt||summary.capturedAt)===quote.profileSince,'profile baseline changed');
    // Check the terminal coverage before the canonical importer can modify staging.
    const validation = await scanFrozenCaptureSources({db:journal.db,...quote});
    const saved = journal.report();
    demand(saved.position===saved.completedPages&&!saved.pending&&!saved.liveCalls,'incomplete source journal');
    journal.close();
    const replay = await openFrozenQueryJournal({directory,binding,live:{call:deny},approve:deny});
    try {
      const canonical=await captureFullCanonical({directory:stageRoot,db:replay.db,readTime:quote.readTime,
        expectedRows:quote.canonicalRows,documentLimit:quote.canonicalLimit,checkpointDirectory:checkpoints});
      demand(canonical.complete && canonical.imported && !canonical.scanInconsistency &&
        canonical.rows===quote.canonicalRows && canonical.fullScanReadPoint===quote.readTime,'canonical importer rejected coverage');
      const profiles=await captureProfileDelta({db:replay.db,directory:stageRoot,since:quote.profileSince,
        readTime:quote.readTime,maxDocuments:quote.profileLimit,expectedRows:quote.profileRows});
      const accounting=replay.report();
      demand(profiles.complete&&profiles.profilesUpdated===quote.profileRows&&profiles.readTime===quote.readTime&&
        accounting.position===accounting.completedPages && !accounting.liveCalls,'profile importer rejected coverage');
      await fs.writeFile(summaryFile,JSON.stringify({...summary,profilesCapturedAt:profiles.readTime,profileDelta:profiles})+'\n');
      return {canonical,profiles,source:validation,accounting,additionalFirestoreReads:0,additionalFirestoreWrites:0,authority:false};
    } finally { replay.close(); }
  } finally { journal.close(); }
}
