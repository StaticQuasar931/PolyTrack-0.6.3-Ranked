const bindings=['publishedEntries','totalEntries','totalEntriesExact','sourceComplete','ranksExact',
  'pageSize','pageCount','pagingVersion','capturedAt','updatedAt','revision','sourceRevision',
  'algorithmVersion','schemaVersion'];
const positive=x=>Number.isSafeInteger(x)&&x>0;

// Only exact positive ranks on a complete, verified ranked prefix are eligible.
// null means the caller must use its existing complete search, not show zero results.
export async function lookupPublishedOverallRank({rank,preview,readPage,isCurrent=()=>true,maxMatches=Infinity}){
  const window=preview?.rankedWindow;
  if(!positive(rank)||maxMatches!==Infinity&&!positive(maxMatches)||!isCurrent()||
    preview?.kind!=='overall-preview'||window?.version!==1||
    !positive(window.count)||window.count<15||preview.previewSize!==15||preview.pagingVersion!==1||
    preview.algorithmVersion!=='participation-v8-s1'||!Number.isSafeInteger(preview.sourceRevision)||
    preview.sourceComplete!==true||preview.totalEntriesExact!==true||preview.ranksExact!==true||
    !positive(preview.publishedEntries)||window.count>preview.publishedEntries||
    preview.totalEntries!==preview.publishedEntries||preview.pageSize!==100||
    preview.pageCount!==Math.ceil(preview.publishedEntries/100)||
    !Array.isArray(preview.pageBounds)||preview.pageBounds.length!==preview.pageCount||
    !Array.isArray(preview.entries)||preview.entries.length!==15)return null;
  const eligibleRow=row=>row&&positive(row.rank)&&row.rank===row.globalRank&&row.provisional!==true&&
    Number.isSafeInteger(row.raceCount)&&row.raceCount>=3&&Number.isFinite(row.score)&&row.score>=1&&
    /^[a-f0-9]{64}$/.test(row.userId||row.accountId||'');
  const firstBound=preview.pageBounds[0],lastPreviewRank=preview.entries.at(-1)?.rank;
  if(!firstBound||preview.entries[0]?.rank!==firstBound.firstRank||
    firstBound.lastRank>0&&lastPreviewRank>firstBound.lastRank||
    preview.entries.some((row,i)=>!eligibleRow(row)||i>0&&row.rank<preview.entries[i-1].rank)||
    new Set(preview.entries.map(row=>row.userId||row.accountId)).size!==15)return null;
  const selected=[];
  let priorLast=0;
  for(const [i,bound] of preview.pageBounds.entries()){
    const offset=i*100,count=Math.min(100,preview.publishedEntries-offset);
    if(!bound||bound.pageNumber!==i+1||bound.offset!==offset||bound.count!==count||
      bound.startPosition!==offset+1||bound.endPosition!==offset+count)return null;
    const {firstRank,lastRank}=bound,eligible=Math.min(count,Math.max(0,window.count-offset));
    if(!eligible){if(firstRank!==0||lastRank!==0)return null;continue;}
    if(!positive(firstRank)||firstRank<priorLast||
      (eligible===count?(!positive(lastRank)||lastRank<firstRank):lastRank!==0))return null;
    if(rank>=firstRank&&(!lastRank||rank<=lastRank))selected.push({bound,eligible});
    if(selected.length>4)return null;
    priorLast=lastRank;
  }
  // If every candidate lies inside the already loaded preview, it needs no page request.
  const exact=entries=>entries.length<=maxMatches?
    {entries,totalEntries:entries.length,sourceRevision:preview.sourceRevision,updatedAt:preview.updatedAt}:null;
  if(rank<lastPreviewRank&&selected.length===1&&selected[0].bound.pageNumber===1){
    return exact(preview.entries.filter(row=>row.rank===rank));
  }
  if(!selected.length)return exact([]);
  let slices;
  try{ slices=await Promise.all(selected.map(({bound})=>readPage(bound.pageNumber))); }
  catch{ return null; }
  if(!isCurrent())return null;
  const entries=[],ids=new Set();
  for(const [i,slice] of slices.entries()){
    const {bound,eligible}=selected[i];
    if(!slice||slice.kind!=='overall-page'||slice.pageNumber!==bound.pageNumber||slice.offset!==bound.offset||
      slice.count!==bound.count||bindings.some(key=>slice[key]!==preview[key])||
      Object.entries(bound).some(([key,value])=>slice.bounds?.[key]!==value)||
      !Array.isArray(slice.entries)||slice.entries.length!==bound.count||
      slice.entries[0]?.rank!==bound.firstRank||slice.entries.at(-1)?.rank!==bound.lastRank)return null;
    let last=0;
    for(const [offset,row] of slice.entries.entries()){
      if(!row||row.rank!==row.globalRank)return null;
      if(offset>=eligible){if(row.rank!==0)return null;continue;}
      const id=row.userId||row.accountId;
      if(!eligibleRow(row)||row.rank<last||ids.has(id))return null;
      ids.add(id);last=row.rank;
      if(row.rank===rank)entries.push(row);
    }
  }
  return exact(entries);
}
