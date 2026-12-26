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

// Project a strictly faster, private run without changing the authenticated field.
function projectWindow({total,oldRank,insert,offset,limit,verifiedOnly,oldVerified,verifiedBefore,sourcePositions}){
  if(!Number.isInteger(total)||total<1||!Number.isInteger(insert)||insert<1||insert>(oldRank||total+1)||
     !Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>20||
     oldRank!=null&&(!Number.isInteger(oldRank)||oldRank<1||oldRank>total))return null;
  const fieldSize=oldRank?total:total+1;
  const count=verifiedOnly?sourcePositions.length-Number(Boolean(oldVerified)):fieldSize;
  const entries=[];
  for(let i=offset;i<Math.min(count,offset+limit);i++){
    if(!verifiedOnly&&i===insert-1){entries.push({local:true,rank:insert});continue;}
    let j=i;
    if(verifiedOnly){if(oldVerified&&j>=verifiedBefore)j++;}
    else{
      if(j>=insert-1)j--;
      if(oldRank&&j>=oldRank-1)j++;
    }
    const before=verifiedOnly?sourcePositions[j]+1:j+1;
    if(!Number.isInteger(before)||before<1||before>total||before===oldRank)return null;
    const rank=before+Number(before>=insert)-Number(Boolean(oldRank&&before>oldRank));
    entries.push({source:j,rank,original:before});
  }
  return {count,fieldSize,entries};
}
function pendingRank(keys,time,account,base=0){
 if(!Number.isSafeInteger(time)||time<1||!/^[a-f0-9]{64}$/.test(account))return null;
 const i=keys.findIndex(([ms,id])=>ms>time||ms===time&&id.localeCompare(account)>=0);
 return base+1+(i<0?keys.length:i);
}
async function boundedPage({trackId,accountId,onlyVerified,offset,limit,local,group},manifest,data,pinned,active,read,lookup){
  if(!active()||limit>20||!lookup||!['present','absent'].includes(lookup.state))return null;
  const idx=pinned.indexes.get(trackId);
  if(!idx||idx.id!==trackId)return null;
  const total=manifest.totalEntries;
  let own=null;
  if(lookup.state==='present'){
    if(lookup.profile.accountId!==accountId||!Array.isArray(lookup.profile.results))return null;
    const sameTrack=lookup.profile.results.filter(r=>r.trackId===trackId);
    if(sameTrack.length>1)return null;
    own=sameTrack[0];
    if(own&&(!integer(own.rank,1,total)||own.position!==own.rank||own.complete!==true||own.fieldSize!==total||
      !integer(own.timeMs,1,Number.MAX_SAFE_INTEGER)||!integer(own.uploadId,1,Number.MAX_SAFE_INTEGER)||
      !integer(own.frames,1,Number.MAX_SAFE_INTEGER)||(own.runVerified===true)!==data.bit(own.rank-1)))return null;
  }
  // The device PB can push a racer to 21st on a complete 20-racer board.
  // Filter before pagination. Both slices use the same cached public blocks.
  if(group&&total<=20){
    const unfiltered=start=>boundedPage({trackId,accountId,onlyVerified,offset:start,limit:20,local},
      manifest,data,pinned,active,read,lookup);
    const field=await unfiltered(0);
    if(!active()||!field)return null;
    if(field.total>20){
      const next=await unfiltered(20);
      if(!active()||!next||next.total!==field.total)return null;
      field.rows.push(...next.rows);
    }
    if(field.rows.length!==field.total)return null;
    const selected=group.select(field.rows,manifest.updatedAt);
    if(!active()||!Array.isArray(selected))return null;
    const mine=selected.find(row=>ownerOf(row)===accountId);
    if(mine&&!field.own)return null;
    return {...field,grouped:true,findRival:null,total:selected.length,
      rows:group.ownOnly?[]:selected.slice(offset,offset+limit),
      own:mine?{...field.own,position:mine.position}:null};
  }
  const oldRank=own?.rank,replace=Boolean(local&&(!own||local.timeMs<own.timeMs));
  const live=onlyVerified?data.verified.length:total;
  let user=own&&(!onlyVerified||own.runVerified===true)?{position:oldRank,frames:own.frames,id:own.uploadId}:null;
  let projection,anchorRank=oldRank;
  const verifiedBefore=data.verified.indexOf(oldRank-1);
  if(replace){
    if(!total||ownerOf(local)!==accountId||local.trackId!==trackId||!local.localPending||
      !integer(local.timeMs,1,Number.MAX_SAFE_INTEGER)||!integer(local.frames,1,Number.MAX_SAFE_INTEGER)||!integer(local.uploadId,1,Number.MAX_SAFE_INTEGER))return null;
    const block=idx.keys.findIndex(([[ms,id]])=>ms>local.timeMs||ms===local.timeMs&&id.localeCompare(accountId)>=0);
    const keys=block<0?[]:await read(idx.keys[block][1]);
    if(!active()||!Array.isArray(keys))return null;
    const insert=block<0?total+1:pendingRank(keys,local.timeMs,accountId,block*20);
    projection=projectWindow({total,oldRank,insert,offset,limit,verifiedOnly:onlyVerified,oldVerified:own?.runVerified===true,verifiedBefore,sourcePositions:data.verified});
    if(!projection)return null;
    anchorRank=insert;user=onlyVerified?null:{position:insert,frames:local.frames,id:local.uploadId};
  }else{
    const entries=[];
    for(let j=offset;j<Math.min(offset+limit,live);j++){
      const original=onlyVerified?data.verified[j]+1:j+1;
      entries.push({original,source:j,rank:original});
    }
    projection={entries,count:live,fieldSize:total};
  }
  // Explicit personal filters need the membership of the whole field, not
  // just that of the current page. No directory or filter I/O on default opens.
  const grouped=Boolean(group&&total>20);
  if(grouped){
    const roster=await group.roster();
    if(!active()||!Array.isArray(roster)||!idx.groups?.length)return null;
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(roster)));
    if(!active()||Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')!==idx.rosterHash)return null;
    const keys=[],seen=new Set();
    for(const ref of idx.groups){
      const codes=await read(ref);
      if(!active()||!Array.isArray(codes)||codes.length>1500)return null;
      let ms=0;
      for(const [index,delta,patch] of codes){
        const id=roster[index],rank=keys.length+1;
        if(!hex.test(id)||seen.has(id)||!integer(delta,0,Number.MAX_SAFE_INTEGER))return null;
        seen.add(id);ms+=delta;
        if((id===accountId)!==(rank===oldRank)||id===accountId&&ms!==own.timeMs)return null;
        keys.push({...patch,accountId:id,trackId,timeMs:ms,position:rank,rank,globalRank:rank,runVerified:data.bit(rank-1)});
      }
    }
    if(keys.length!==total)return null;
    if(replace){
      if(oldRank)keys.splice(oldRank-1,1);
      keys.splice(anchorRank-1,0,{...local,globalRank:oldRank||anchorRank,localPending:true,runVerified:false});
      keys.forEach((k,i)=>{k.position=k.rank=i+1;});
    }
    const selected=group.select(onlyVerified?keys.filter(r=>r.runVerified===true):keys,manifest.updatedAt);
    if(!active()||!Array.isArray(selected))return null;
    const mine=selected.find(r=>ownerOf(r)===accountId);
    if(mine&&!user)return null;
    user=mine?{...user,position:mine.position}:null;
    projection.count=selected.length;
    projection.entries=group.ownOnly?[]:selected.slice(offset,offset+limit).map(r=>({
      local:replace&&ownerOf(r)===accountId,original:r.globalRank,source:r.globalRank-1,
      rank:r.position,key:r
    }));
  }
  const chunks=onlyVerified&&!grouped?idx.green:idx.normal;
  const omitted=!grouped&&onlyVerified&&replace&&verifiedBefore>=0&&verifiedBefore<20&&live>20&&offset===0;
  function containingChunk({source}){
    const start=source-source%20,page=idx.normal[start/20];
    const flags=Array.from({length:Math.min(total-start,20)},(_,i)=>data.bit(start+i));
    if(!data.bit(source))return page[0];
    const prior=data.verified.indexOf(source)-flags.slice(0,source-start).filter(Boolean).length;
    const split=Math.floor(data.verified.indexOf(source)/20)-Math.floor(prior/20);
    return page[Number(flags.includes(false))+split];
  }
  const pins=grouped?[...new Set(projection.entries.filter(e=>!e.local).map(containingChunk))]:omitted?[...idx.masks.slice(0,4).flatMap((group,i)=>i===Math.floor(verifiedBefore/5)?
    group.slice(1).filter((_,j)=>j!==verifiedBefore%5):[group[0]]),idx.masks[4]]:
    [...new Set(projection.entries.filter(e=>!e.local).map(e=>Math.floor(e.source/20)))].flatMap(i=>chunks[i]);
  if(!active()||pins.some(p=>!p)||pins.length>20)return null;
  const pages=[];
  for(let i=0;i<pins.length;i+=4){
    if(!active())return null;
    const batch=await Promise.all(pins.slice(i,i+4).map(p=>read(p)));
    if(!active()||batch.some(p=>!p))return null;
    pages.push(...batch);
  }
  if(!active()||pages.some(p=>!p||!Array.isArray(p.entries)||p.entries.length>20))return null;
  const fetched=pages.flatMap(p=>p.entries).map(values=>{
    if(!Array.isArray(values)||values.length!==idx.cols.length)throw Error('Invalid native page');
    return Object.fromEntries(idx.cols.flatMap((k,i)=>Array.isArray(values[i])?[]:[[k,values[i]]]));
  });
  if((!grouped&&!offset&&fetched.length>20)||fetched.length>400)return null;
  const byRank=new Map(fetched.map(r=>[r.rank,r]));
  if(byRank.size!==fetched.length)return null;
  const rows=[];
  for(const item of projection.entries){
    const r=item.local?local:byRank.get(item.original);
    if(!r||r.trackId!==trackId)return null;
    if(!item.local){
      if(!hex.test(ownerOf(r))||r.globalRank!==r.rank||r.position!==r.rank||r.fieldSize!==total||
       !integer(r.timeMs,1,Number.MAX_SAFE_INTEGER)||(r.runVerified===true)!==data.bit(r.rank-1))return null;
      if((ownerOf(r)===accountId)!==(r.rank===oldRank))return null;
      if(r.rank===oldRank&&!same(r,own,['timeMs','frames','uploadId','replayHash']))return null;
    }
    if(grouped&&(ownerOf(r)!==ownerOf(item.key)||r.timeMs!==item.key.timeMs))return null;
    rows.push({...structuredClone(r),...(grouped?{groupRank:item.key.groupRank,globalRank:item.key.globalRank,filteredRank:item.key.filteredRank,filteredTotal:item.key.filteredTotal}:{}),position:item.rank,rank:item.rank,fieldSize:projection.fieldSize});
  }
  const anchor=replace?local.timeMs:own?.timeMs;
  const findRival=grouped||!anchor||idx.rivalsExact!==true?null:async()=>{
    try{
      // Only order keys are needed for the button. Resolve the actual replay row on explicit selection.
      let best=null;
      for(let j=data.verified.length-1;j>=0;j--){
        const i=data.verified[j];
        if(i>=(anchorRank||total+1)-1)continue;
        if(!active())return {state:'unknown'};
        const key=await read(idx.keys[Math.floor(i/20)][1]);
        if(!key||!active())return {state:'unknown'};
        const [ms,id]=key[i%20];
        if(best&&ms<best.timeMs)break;
        if(id!==accountId&&ms<anchor)best={accountId:id,timeMs:ms,rank:i+1};
      }
      if(!best)return {state:'absent'};
      const resolve=async()=>{
        if(!active())return null;
        const offset=Math.floor((best.rank-1)/20)*20;
        const result=await boundedPage({trackId,accountId,onlyVerified:false,offset,limit:20},manifest,data,pinned,active,read,lookup);
        const row=result?.rows.find(r=>r.rank===best.rank);
        return active()&&row&&row.accountId===best.accountId&&row.timeMs===best.timeMs&&row.runVerified===true&&
          row.needsReview!==true&&row.reviewHold!==true&&hex.test(row.replayHash)&&integer(row.uploadId,1,Number.MAX_SAFE_INTEGER)?row:null;
      };
      return {state:'indexed',row:best,gap:anchor-best.timeMs,resolve};
    }catch{return {state:'unknown'};}
  };
  return active()?{grouped,findRival,localReplacement:replace,total:projection.count,rows,own:user,package:Object.freeze({epoch:pinned.epoch,baseUrl:pinned.baseUrl}),
    updatedAt:manifest.updatedAt,schemaVersion:manifest.schemaVersion,algorithmVersion:manifest.algorithmVersion,
    uniqueUploadIds:manifest.nativeWindow.uniqueUploadIds===true}:null;
}

function createCertifiedTrackWindowReader({readManifest,readPage,readProfile,readFirst,packageCurrent,getPackage,readBounded}){
  // All read callbacks return digest-checked assets from the supplied package.
  // The profile callback alone must distinguish authenticated absence from unavailability.
  const preparing=new WeakMap();
  function prepare(trackId, pinned){
    let pending=preparing.get(pinned);
    if(!pending){pending=new Map();preparing.set(pinned,pending);}
    if(!pending.has(trackId)){
      pending.set(trackId,Promise.resolve(readManifest(trackId,pinned)).then(manifest=>
        ({manifest,data:validateManifest(manifest,trackId)})).finally(()=>pending.delete(trackId)));
    }
    return pending.get(trackId);
  }
  return async function readWindow({trackId,accountId,onlyVerified=false,offset=0,limit=20,signal,local,group}){
    if(!hex.test(trackId||'')||!hex.test(accountId||'')||typeof onlyVerified!=='boolean'||
      !integer(offset,0,10000)||!integer(limit,1,100))return null;
    try{
      const pinned=await getPackage(trackId);
      const active=()=>!signal?.aborted&&pinned&&packageCurrent(pinned)===true;
      if(!active())return null;
      const {manifest,data}=await prepare(trackId,pinned);
      if(!active()||!data)return null;
      if(pinned.finishGeneration===104){
        const lookup=await readProfile(accountId,pinned);
        return await boundedPage({trackId,accountId,onlyVerified,offset,limit,local,group},manifest,data,pinned,active,
          pin=>readBounded(pinned,pin),lookup);
      }
      const {bit,verified}=data,total=onlyVerified?verified.length:manifest.totalEntries;
      const end=Math.min(total,offset+limit);
      const positions=onlyVerified?verified.slice(offset,end):Array.from({length:Math.max(0,end-offset)},(_,i)=>offset+i);
      let useFirst=readFirst&&manifest.nativeWindow.firstSha256&&positions.length&&positions.every(i=>i<20);
      const requested=useFirst?[]:[...new Set(positions.map(i=>Math.floor(i/100)+1))];
      if(requested.length>3)return null;
      const [lookup,first,...pages]=await Promise.all([readProfile(accountId,pinned,manifest.nativeWindow.profileMembershipSha256),
        useFirst?readFirst(trackId,pinned,manifest.nativeWindow.firstSha256):null,...requested.map(page=>readPage(trackId,page,pinned))]);
      // A missed slice does not invalidate the already authenticated page index.
      if(useFirst&&!first&&pinned.first20&&active()){
        requested.push(1);
        pages.push(await readPage(trackId,1,pinned));
        useFirst=false;
      }
      if(useFirst&&(!first||first.kind!=='certified-track-first20'||!same(first,manifest,metadata)||
        first.count!==Math.min(20,manifest.totalEntries)||!Array.isArray(first.entries)||first.entries.length!==first.count||
        !first.entries.every((row,i)=>row.globalRank===i+1&&row.rank===row.globalRank&&row.position===row.globalRank&&
          row.fieldSize===manifest.totalEntries&&hex.test(ownerOf(row)||'')&&integer(row.timeMs,1,Number.MAX_SAFE_INTEGER)&&
          (row.runVerified===true)===bit(i))))return null;
      if(!active()||!lookup||!['absent','present'].includes(lookup.state)||
        !pages.every((page,i)=>validatePage(page,manifest,requested[i],bit)))return null;
      const pageByNumber=new Map(requested.map((page,i)=>[page,pages[i]]));
      const selected=positions.map(i=>useFirst?first.entries[i]:pageByNumber.get(Math.floor(i/100)+1).entries[i%100]);
      const rows=pinned.first20?structuredClone(selected):selected;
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
        try{const rival=await findCertifiedNearbyRival({accountId,...rivalAnchor,active,
          verifiedRanks:verified.map(i=>i+1),
          readPage:async i=>{
            const page=pageByNumber.get(i)||await readPage(trackId,i,pinned);
            return validatePage(page,manifest,i,bit)?page:null;
          }});
          return pinned.first20?structuredClone(rival):rival;
        }catch{return {state:'unknown'};}
      }:null;
      const binding=pinned.first20?Object.freeze({epoch:pinned.epoch,baseUrl:pinned.baseUrl}):pinned;
      return active()?{total,rows,own,findRival,package:binding,updatedAt:manifest.updatedAt,schemaVersion:manifest.schemaVersion,algorithmVersion:manifest.algorithmVersion,uniqueUploadIds:manifest.nativeWindow.uniqueUploadIds===true}:null;
    }catch{return null;}
  };
}



return createCertifiedTrackWindowReader;
})();

export {createCertifiedOwnProfileReader,createCertifiedTrackWindowReader};

// The directory and each slice are separately pinned. Only listed official tracks
// use this file; older generations keep their own window or ordinary board path.
const firstPages101 = Object.freeze({
  '5803f9e963625804e3de3246d043dc7dde847aa32e991f7f7326b0453f1fa038':[51571,22598,'fec31b8bed2ef29388fa209b6b3c58d3f9a8709a47545cc79588f67f2c72a72c'],
  '7eac4fee1111152cfba4d3737410264ca0f22c7f5a2211e79f0099589b8b48c0':[74170,20732,'7966e23d0cd7328160738b5289e417f9c559389cd08474abdee66b9213ae6a75'],
  '148826aa16ffaa23dbc453b32cff05e025ddbce1773fc7733cc13d218926515a':[94903,20218,'2d698b446c4e345e1e392edf33986f4919695a4541b5e93a5a809d9c14495baf'],
  '93c7363dfea7fb09ca1d23b72cad5df43a30841d41c8ff25fb544c85bb03c7ae':[115122,20032,'c781dc03b6f1cb7c9b00c265a9f8b8d897ec89416acd7f2ea01d20e40cb4bbc8'],
  '7603aaeffa1989a649dfaa8e1804bed4481b49df233e377687d0669899566e52':[135155,21092,'9c2eb80430d6b1503417cd06fbfafa7a002b31a3c92f586d01c3a858269d21dc'],
  'c117823cf6788e3247b9ee63a0c091c07352bbe352c650a7790dc6718148c2fa':[156248,21695,'364b484b720608a9cd5f4bdbd85ff7c6b8d5dcd3ac2d26bf3683cd1e6ba5526f'],
  'e4bcaca3a583bb0eb62a700a69d14e89c852f0c5bf740fca76e0519ebdfc9ab1':[177944,21722,'54dfc340523ab0bf50b0743a0e60a76fb7a25acf43c2c7dd730e5c16405b99a1'],
  '7239b17057127936907a805b0caa5d8c6f6c97eca9bdabf1a5312dce479629b7':[199667,20889,'717a6769989b8df5e6741ef672ad0c8e63ce78a1fd6d29f0ac9b6a1b5bffc6c4'],
  '99864b635d1891d22e17eb9267527a07a92c49c0f02893729fa2ded90e3ca0f9':[220557,21461,'21bf4c0d296a917c44bce35d2133a018d5756f11475e70f61a2021156f933112'],
  'a5341fe706097cff2a3812a3fc0d87399254557328351ae8e5c882700fc1a196':[242019,20030,'8780ce4d272b5309fc532fdf120e566bda8cf8543289074f99d273a9b8b144d5'],
  '7d134c939df80c676a258266201beedd3b93572d5603f3ff4339ff8679803715':[262050,21036,'d1dccbbde1f07cf66d6f7a8633ef7b4e6909024f757ad3dca9a8621b27391acf'],
  '2fe4bd46b0075cc25fc770ce50adbb68447cf493c999635bb272d231811dd264':[283087,20539,'9137e7b01b6b8919a1005042f5689d136e718afbffcbca91a8ea98d0ec6120e4'],
  'c20b4ee3cd517ca6cae7e43f047548757287fbd08ba81b97892a3ef520159a34':[303627,19077,'8e2e9fcbc2a83406e8d440c0e9ba001077936a49659b35a10bff0cc22effb91b'],
  '88647ea04145fbbbb19b55f1590e038fb0378acb2571110f02cb545cc46b0d57':[322705,20526,'345bf3644a14b3a44154242278fa3d60fb9a94b5d07c0c74bad47c7c01c64e8d'],
  '2806030c503abb41a1a26fa9a570888be14296172bb273798ef0ad87a108a2ec':[343232,20785,'e194aea45043a99220fd5aec54e0bdc215a602c80200f315dc97344f46180ae3'],
  '4697ea67b18c3f49b30a3d8884602115536650bc5435c88e3732e64d21a72d33':[364018,19822,'f9191f17c760b630aef13e61ce0e00fabb0f65baea8002b44f96251ac4bb983d'],
  'e5d084e06db4ab71196fea44efeceb23c8561266a78669c324a38f92581fe2db':[383841,20450,'075e3d833969c440131b93cd9370c66db5268e247a92ba6ae49c29686775a275']
});
const directory101 = [1,51569,'93f1f04839ca66205aea66f182fd912fe07a1cbf891e792c91ff607cff67dc7a'];
const pack101Bytes = 404292;
const pack101Digest = '7684569817bcafee30303e26982fd4ad5e60980917632d23553c37b1c211d791';

async function digest101(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

function createFirstPages101(fetchImpl,now){
  const url=new URL('./official-7684569817bcafee30303e26982fd4ad5e60980917632d23553c37b1c211d791.json',import.meta.url);
  const pending=new Map();
  let complete,directory,probe,retryAt=0;

  async function requestSlice(start,size,headersReceived){
    const end=start+size-1;
    const res=await fetchImpl(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(2500),
      headers:{Range:'bytes='+start+'-'+end}});
    const full=res.status===200,limit=full?pack101Bytes:size;
    if(!full)headersReceived();
    const range=res.headers?.get('Content-Range'),length=res.headers?.get('Content-Length');
    const validHeaders=full
      ?range===null&&(length===null||(/^\d+$/.test(length)&&Number(length)<=limit))
      :res.status===206&&range==='bytes '+start+'-'+end+'/'+pack101Bytes&&length===String(size)&&
        [null,'identity'].includes(res.headers.get('Content-Encoding'));
    if(!validHeaders||res.redirected||res.url&&res.url!==url.href||!res.body?.getReader){
      void res.body?.cancel().catch(()=>{});
      return null;
    }
    // A CDN can ignore Range or compress the entire response. Limit the decoded
    // stream independently of Content-Length and never parse an unchecked body.
    const reader=res.body.getReader(),body=new Uint8Array(limit);
    let n=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if(value.length>limit-n){void reader.cancel().catch(()=>{});return null;}
        body.set(value,n);
        n+=value.length;
      }
    }finally{reader.releaseLock();}
    if(n!==limit)return null;
    if(!full)return body;
    if(await digest101(body)!==pack101Digest)return null;
    complete=body;
    return body.subarray(start,end+1);
  }

  async function download(start,size){
    // Distinct tracks can share one full response. Once a 206 arrives, the
    // next range can start without waiting for the first body to finish.
    while(probe)await probe;
    if(complete)return complete.subarray(start,start+size);
    let release;
    probe=new Promise(done=>{release=done;});
    function unlock(){
      if(!release)return;
      const done=release;
      release=probe=null;
      done();
    }
    try{return await requestSlice(start,size,unlock);}
    finally{unlock();}
  }

  async function read([start,size,expected]){
    const key='ranked:official101:'+expected;
    const valid=async bytes=>bytes?.byteLength===size&&await digest101(bytes)===expected;
    try{
      const text=sessionStorage.getItem(key);
      if(text&&text.length<=size&&await valid(new TextEncoder().encode(text)))return JSON.parse(text);
      if(text!==null)sessionStorage.removeItem(key);
    }catch{}
    const bytes=await download(start,size);
    if(!await valid(bytes))return null;
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),value=JSON.parse(text);
    try{sessionStorage.setItem(key,text);}catch{}
    return value;
  }

  return {
    supports:track=>Object.hasOwn(firstPages101,track),
    directory(){
      if(now()<retryAt)return null;
      return directory??=read(directory101).catch(()=>null).then(value=>{
        if(!value){directory=null;retryAt=now()+5000;}
        return value;
      });
    },
    async first(track,expected){
      const spec=firstPages101[track];
      if(!spec||spec[2]!==expected)return null;
      if(!pending.has(track))pending.set(track,read(spec).finally(()=>pending.delete(track)));
      const page=await pending.get(track).catch(()=>null);
      return page?structuredClone(page):null;
    }
  };
}


export {createFirstPages101};
