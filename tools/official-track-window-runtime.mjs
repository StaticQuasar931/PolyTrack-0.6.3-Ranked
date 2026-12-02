const readProfileMembership=(()=>{
// The membership proof supports negatives only. A possible match still needs a real lookup.
const accountPattern=/^[a-f0-9]{64}$/;
const minBits=1024,maxBits=1048576,steps=8;
function settings(size){
  return Number.isSafeInteger(size)&&size>=minBits&&size<=maxBits&&(size&(size-1))===0;
}
async function locations(accountId,size){
  const bytes=new TextEncoder().encode(accountId);
  const view=new DataView(await crypto.subtle.digest('SHA-256',bytes));
  const begin=view.getUint32(0),stride=view.getUint32(4)|1;
  return Array.from({length:steps},(_,i)=>(begin+i*stride)&(size-1));
}
function serialize(bytes){
  let str='';
  for(const n of bytes)str+=String.fromCharCode(n);
  return btoa(str);
}
async function buildProfileMembership(accountIds){
  if(!Array.isArray(accountIds)||accountIds.some(id=>!accountPattern.test(id))||
    new Set(accountIds).size!==accountIds.length)return null;
  let size=minBits;
  while(size<accountIds.length*12&&size<maxBits)size*=2;
  if(size<accountIds.length*12)return null;
  const bytes=new Uint8Array(size/8);
  for(const id of accountIds)for(const offset of await locations(id,size))bytes[offset>>3]|=1<<(offset&7);
  return {version:1,profileCount:accountIds.length,size,membership:serialize(bytes)};
}
function readProfileMembership(value){
  if(value?.version!==1||!settings(value.size)||!Number.isSafeInteger(value.profileCount)||
    value.profileCount<0||value.profileCount*12>value.size||
    typeof value.membership!=='string'||value.membership.length!==Math.ceil(value.size/8/3)*4)return null;
  let bytes;
  try{
    const str=atob(value.membership);
    if(str.length!==value.size/8||btoa(str)!==value.membership)return null;
    bytes=Uint8Array.from(str,ch=>ch.charCodeAt(0));
  }catch{return null;}
  const occupied=bytes.some(n=>n!==0);
  if(occupied!==(value.profileCount>0))return null;
  // Only an authenticated payload from a publisher-verified index may be passed in here.
  return async accountId=>{
    if(!accountPattern.test(accountId||''))return null;
    const slots=await locations(accountId,value.size);
    return slots.some(index=>(bytes[index>>3]&(1<<(index&7)))===0)?'absent':'maybe';
  };
}


return readProfileMembership;
})();

const findCertifiedNearbyRival=(()=>{
// Search backward from an exact own placement in a complete ordered field.
// Unknown is not the same as no rival: callers retain their full-board fallback.
async function findCertifiedNearbyRival({accountId,ownRank,ownTime,readPage,verifiedRanks,active,pageSize=100,maxPages=3}){
  if(!/^[a-f0-9]{64}$/.test(accountId||'')||!Number.isSafeInteger(ownRank)||ownRank<1||
    !Number.isSafeInteger(ownTime)||ownTime<1||typeof active!=='function'||!active()||
    !Array.isArray(verifiedRanks)||typeof readPage!=='function')return {state:'unknown'};
  let lo=0,hi=verifiedRanks.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(verifiedRanks[mid]<ownRank)lo=mid+1;else hi=mid;}
  let pageNo=0,page=null,pages=0,best=null;
  for(let i=lo-1;i>=0;i--){
    const rank=verifiedRanks[i],nextPage=Math.ceil(rank/pageSize);
    if(nextPage!==pageNo){
      if(++pages>maxPages)return {state:'unknown'};
      page=await readPage(nextPage);
      if(!active()||!Array.isArray(page?.entries))return {state:'unknown'};
      pageNo=nextPage;
    }
    const row=page.entries[(rank-1)%pageSize],owner=row?.accountId||row?.userId;
    if(!row||row.rank!==rank||row.runVerified!==true||!Number.isSafeInteger(row.timeMs))return {state:'unknown'};
    if(best&&row.timeMs<best.timeMs)break;
    if(!/^[a-f0-9]{64}$/.test(owner||'')||owner===accountId||row.timeMs>=ownTime||row.timeMs<1||
      row.needsReview===true||row.reviewHold===true||!/^[a-f0-9]{64}$/.test(row.replayHash||'')||
      !Number.isSafeInteger(row.uploadId)||row.uploadId<1)continue;
    if(!best||owner<(best.accountId||best.userId))best=row;
  }
  if(!active())return {state:'unknown'};
  return best?{state:'found',row:best,gap:ownTime-best.timeMs}:{state:'absent'};
}


return findCertifiedNearbyRival;
})();

const createCertifiedOwnProfileReader=(()=>{
const hex=/^[a-f0-9]{64}$/;

function createCertifiedOwnProfileReader({readMembershipBytes,readPresentProfile,packageCurrent}){
  let cached=null;
  return async function lookup(accountId,pinned,membershipDigest){
    if(!hex.test(accountId||'')||!pinned||packageCurrent(pinned)!==true)return {state:'unavailable'};
    try{
      if(hex.test(membershipDigest||'')){
        if(cached?.pinned!==pinned||cached.digest!==membershipDigest){
          const slot={pinned,digest:membershipDigest,promise:null};
          slot.promise=Promise.resolve().then(async()=>{
            const bytes=await readMembershipBytes(pinned);
            if(packageCurrent(pinned)!==true||!(bytes instanceof Uint8Array)||bytes.length>180000)return null;
            const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
              b=>b.toString(16).padStart(2,'0')).join('');
            if(digest!==membershipDigest||packageCurrent(pinned)!==true)return null;
            return readProfileMembership(JSON.parse(new TextDecoder().decode(bytes)));
          }).catch(()=>null);
          cached=slot;
        }
        const slot=cached, classify=await slot.promise;
        if(!classify){if(cached===slot)cached=null;return {state:'unavailable'};}
        const state=await classify(accountId);
        if(packageCurrent(pinned)!==true)return {state:'unavailable'};
        if(state==='absent')return {state:'absent'};
        if(state!=='maybe')return {state:'unavailable'};
      }
      const profile=await readPresentProfile(accountId,pinned);
      return packageCurrent(pinned)===true&&profile?.accountId===accountId&&Array.isArray(profile.results)
        ?{state:'present',profile}:{state:'unavailable'};
    }catch{return {state:'unavailable'};}
  };
}


return createCertifiedOwnProfileReader;
})();

const createCertifiedTrackWindowReader=(()=>{
const hex=/^[a-f0-9]{64}$/;
const metadata=['trackId','schemaVersion','pagingVersion','capturedAt','updatedAt','algorithmVersion','revision','sourceRevision',
  'sourceComplete','totalEntries','totalEntriesExact','publishedEntries','ranksExact','pageSize','pageCount'];
const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const ownerOf=row=>row?.accountId||row?.userId;
const same=(a,b,keys)=>keys.every(key=>a[key]===b[key]);

function validateManifest(manifest,trackId){
  const certificate=manifest?.nativeWindow;
  if(manifest?.kind!=='track-manifest'||manifest.trackId!==trackId||manifest.pagingVersion!==1||
    manifest.sourceComplete!==true||manifest.totalEntriesExact!==true||manifest.ranksExact!==true||
    !integer(manifest.totalEntries,0,10000)||manifest.totalEntries!==manifest.publishedEntries||
    manifest.pageSize!==100||manifest.pageCount!==Math.ceil(manifest.totalEntries/100)||
    certificate?.version!==1||certificate.sourceCount!==manifest.totalEntries||
    certificate.profileResultsExact!==true||!integer(certificate.verifiedRows,0,manifest.totalEntries)||
    typeof certificate.verified!=='string'||certificate.verified.length!==Math.ceil(Math.ceil(manifest.totalEntries/8)/3)*4)
    return null;
  let raw;
  try{raw=atob(certificate.verified);}catch{return null;}
  if(raw.length!==Math.ceil(manifest.totalEntries/8)||btoa(raw)!==certificate.verified)return null;
  const bit=i=>Boolean(raw.charCodeAt(i>>3)&(1<<(i&7)));
  const verified=[];
  for(let i=0;i<raw.length*8;i++)if(bit(i)){
    if(i>=manifest.totalEntries)return null;
    verified.push(i);
  }
  return verified.length===certificate.verifiedRows?{bit,verified}:null;
}
function validatePage(page,manifest,pageNumber,bit){
  const offset=(pageNumber-1)*100,count=Math.min(100,manifest.totalEntries-offset);
  if(page?.kind!=='track-page'||!same(page,manifest,metadata)||page.pageNumber!==pageNumber||page.offset!==offset||
    page.count!==count||!Array.isArray(page.entries)||page.entries.length!==count)return false;
  return page.entries.every((row,i)=>row.globalRank===offset+i+1&&row.rank===row.globalRank&&row.position===row.globalRank&&
    row.fieldSize===manifest.totalEntries&&hex.test(ownerOf(row)||'')&&
    (row.runVerified===true)===bit(offset+i)&&integer(row.timeMs,1,Number.MAX_SAFE_INTEGER));
}

function createCertifiedTrackWindowReader({readManifest,readPage,readProfile,packageCurrent,getPackage}){
  // All read callbacks return digest-checked assets from the supplied package.
  // The profile callback alone must distinguish authenticated absence from unavailability.
  return async function readWindow({trackId,accountId,onlyVerified=false,offset=0,limit=20,signal}){
    if(!hex.test(trackId||'')||!hex.test(accountId||'')||typeof onlyVerified!=='boolean'||
      !integer(offset,0,10000)||!integer(limit,1,100))return null;
    try{
      const pinned=await getPackage();
      const active=()=>!signal?.aborted&&pinned&&packageCurrent(pinned)===true;
      if(!active())return null;
      const manifest=await readManifest(trackId,pinned);
      const data=validateManifest(manifest,trackId);
      if(!active()||!data)return null;
      const {bit,verified}=data,total=onlyVerified?verified.length:manifest.totalEntries;
      const end=Math.min(total,offset+limit);
      const positions=onlyVerified?verified.slice(offset,end):Array.from({length:Math.max(0,end-offset)},(_,i)=>offset+i);
      const requested=[...new Set(positions.map(i=>Math.floor(i/100)+1))];
      if(requested.length>3)return null;
      const [lookup,...pages]=await Promise.all([readProfile(accountId,pinned,manifest.nativeWindow.profileMembershipSha256),...requested.map(page=>readPage(trackId,page,pinned))]);
      if(!active()||!lookup||!['absent','present'].includes(lookup.state)||
        !pages.every((page,i)=>validatePage(page,manifest,requested[i],bit)))return null;
      const pageByNumber=new Map(requested.map((page,i)=>[page,pages[i]]));
      const rows=positions.map(i=>pageByNumber.get(Math.floor(i/100)+1).entries[i%100]);
      let own=null,rivalAnchor=null;
      if(lookup.state==='present'){
        if(lookup.profile?.accountId!==accountId||!Array.isArray(lookup.profile.results))return null;
        const matches=lookup.profile.results.filter(row=>row?.trackId===trackId);
        if(matches.length>1)return null;
        if(matches.length===1){
          const row=matches[0],position=row.rank;
          if(!integer(position,1,manifest.totalEntries)||row.position!==position||row.complete!==true||
            row.fieldSize!==manifest.totalEntries||!integer(row.frames,1,Number.MAX_SAFE_INTEGER)||
            !integer(row.uploadId,1,Number.MAX_SAFE_INTEGER)||(row.runVerified===true)!==bit(position-1))return null;
          const rowOnCurrentWindow=positions.indexOf(position-1);
          if(rowOnCurrentWindow>=0){
            const fromBoard=rows[rowOnCurrentWindow];
            if(ownerOf(fromBoard)!==accountId||!same(row,fromBoard,['timeMs','frames','uploadId','replayHash']))return null;
          }
          if(integer(row.timeMs,1,Number.MAX_SAFE_INTEGER))rivalAnchor={ownRank:position,ownTime:row.timeMs};
          if(!onlyVerified||row.runVerified===true)own={position,frames:row.frames,id:row.uploadId};
        }
      }
      const findRival=rivalAnchor?async()=>{
        try{return await findCertifiedNearbyRival({accountId,...rivalAnchor,active,
          verifiedRanks:verified.map(i=>i+1),
          readPage:async i=>{
            const page=pageByNumber.get(i)||await readPage(trackId,i,pinned);
            return validatePage(page,manifest,i,bit)?page:null;
          }});}catch{return {state:'unknown'};}
      }:null;
      return active()?{total,rows,own,findRival,package:pinned,updatedAt:manifest.updatedAt,schemaVersion:manifest.schemaVersion,algorithmVersion:manifest.algorithmVersion,uniqueUploadIds:manifest.nativeWindow.uniqueUploadIds===true}:null;
    }catch{return null;}
  };
}



return createCertifiedTrackWindowReader;
})();

export {createCertifiedOwnProfileReader,createCertifiedTrackWindowReader};
