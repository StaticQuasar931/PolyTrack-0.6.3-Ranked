import {snapshotPublicationTime} from './snapshot-publication.mjs';
import {expandRacerDirectory,expandCosmeticDirectory} from './racer-directory-codec.mjs';
import {documentSnapshotPayloadShards,parseSnapshotPayloadShards,snapshotPayloadBase} from './snapshot-payload-shards.mjs';
export {readSnapshotPublicationMeta} from './snapshot-publication.mjs';
import {preparePublicRecordingPlayback} from './public-replay-playback.mjs';
import {matchingTrackStatistics,snapshotConfirmationTime} from './snapshot-confirmation-time.mjs';
import {normalEventRecordingState,eventRecordingCandidateMatches,eventRecordingToNormal} from './event-recording-binding.mjs';
import {publicEventPlaybackForPublication as publicEventPlaybackProjection} from './public-event-playback.mjs?v=185';
const G99_OVERALL_PIN={"version":1,"generation":99,"indexHash":"8cbd78ce2311b9441cf025a0e206eafc507113b34171ad16d91c8ab8751c8d69","key":{"algorithmVersion":"participation-v8-s1","pagingVersion":1,"schemaVersion":6,"updatedAt":1795949840382,"sourceRevision":5975,"revision":5975,"capturedAt":"2026-11-22T22:38:32.235Z","pageSize":100,"pageCount":52,"publishedEntries":5127,"totalEntries":5127,"sourceComplete":true,"ranksExact":true,"totalEntriesExact":true},"rankedCount":2572,"minRankedTracks":3,"previewDigest":"9cd7f0b25cf3541f92066e104317843f1f517a58f5a01e0aa38a602afe2019fd","pageDigests":["b29306288ce050f6996fe56558174d4e4f9054c9d38753b324f701f3677f9a2e","f75f4caba515652628f5ab77087e1d52ba2b69d35d53b4a7ba5c777983b2c940","fde84373cde9d5fab9f8ba82e93f86fb9a7b78ff3536f6cfd8b4e68358a012ae","6deda4dd96901827b047d1cbb96fd2117431d07ff750bba62e23c23f692a7986","6f3c98065f45c8f6d330ceae600633cc33d9acbc832ca5f94739b4b272d9916c","e1c8f526f2f4bc0aa9cb3d347341a09457cbabfba2b39f7661ebfd2a18536090","d7c3354243a38078338f8f873eb04c07447591bc3d4b29bf80eeade6e2122d5e","5abc6063ccc891d7ef539e6e6c3767b543349e03f1de0789ab973cc9408983d8","be2bdd2fb769c4f3d8df5aa79aa63bec10b5f19463f7a1f29f444bab5586fabe","653ce6fc7c2d1f0df16b8929db4738b0daff9615740d70339dc772e2184cedb0","c035e824bca0d70c222d66e337d7a0502ec11095859690364346d345915e51d8","d2d587620fab2f25098def7f5c32a6100e1f953e0eabeb26f22f4271984c5d49","d9d22c4b7f9ceaa996cd1e81b9dfc9788429cc5965720997ef620d2c40ecd10f","539db07e932b724a61406ed579be4e56e51ee923e50242fd055a14b5fde1480a","dec9682f29f57b0e8474098635e11fe9ecb8a8142d42650232f88cb217b32ec9","e082f2d5e06dd5ebe6b8c7faaace1c392f2051d671889eb480ad6c2b4cea2ad8","411e5836c0155c92273aab3ba38f6f7774689caf623ae315935223bed352b1e5","6314baaee9638ba3f9cff373db4c38ad16f2b9e642e0b3571d3b446921615afe","5abf5f9ebec48427eb179a91f9cdb94f86adf65854c6c7436c81773a51e64549","05cdfb45e3b07cb6e7f944c36f717e6a49923cd77463caf7c22426b7f2fca79c","a54f9869fb3f7a59b553af52970bf1afd683c5b7f37134754e833739fd63ff6e","2cd44c346acf45836125ec7ed4b4f4d0cc76fda87b01311028b97f5728b6e4ea","223f3a7408301f22439e41dc1cd698d0bf832f8a1362a4d2c2ca7ba71c717481","715ecc06559d99139811aa3fd929c9ebf6eb261c6fe0119ed5c45511771adfd0","0e779a142dff3f5b9c6d897eac8c5e575f5704f5676d60f2cad579577eef957d","25251d2a8bcb1275f052a64df5fbbf3f3cf55b4f0719973416e29ce8a7cdb577"]};
const G101_OVERALL_PIN={"version":1,"generation":101,"indexHash":"f086803301cbd2a1253ca8a5a5885829fad2da6b71f83c669ad401f26a884cef","key":{"algorithmVersion":"participation-v8-s1","pagingVersion":1,"schemaVersion":6,"updatedAt":1796609093200,"sourceRevision":5976,"revision":5976,"capturedAt":"2026-11-22T22:38:32.235Z","pageSize":100,"pageCount":66,"publishedEntries":6593,"totalEntries":6593,"sourceComplete":true,"ranksExact":true,"totalEntriesExact":true},"rankedCount":3194,"minRankedTracks":3,"previewDigest":"02e7021574c7d3e8c4738c3e7e749c33694844775785c866682f2ff625bf3be8","pageDigests":["c48df4d9e9350f36d5a9f9375d683cf0031c7724b288460120bbae6425122d0a","41bbda67d7b85fdcc4195fb8922ef312f35fa2ba97d2186b496a28e96a02e0bd","0e423f73d06bb5622d3b8880094ec96847fbc57e96905da2fed0ff981e6831ba","d540774e378c07630e8eaac14ccac27d3fe37d8b2e04e50a833d8578c43e56a9","bee53cee10b5c58ca3ad91aa640623952fbdbfc35dcdca1a9f2495f8dcbad8e7","4d773bc2806b47c40090f04a21f1f8dfc5092dfc1de13c18212bbbd3f88e66f8","79094fa10976b4980aaa46ec357f4f3178f5161b83c411a0bfccab00be204d29","2526686265dd27b543bd9bfb82772c18b099df745d54da22f861c4ad1117590c","ac46fe43ac5ae0749647911888901ef7691c9d2429ccac8d113eed2f46f64077","1299600d5bc42dca22282ccb30e0dd773124f5e5a52e05de1c42b8110605e823","af46253058e5dc5275139415b9b594217cf93de8664e278801d46d114b5a1679","9aa87eded1323a321e08bdc9cabaf43adc961bffbb8b662955a797dc4bd924d9","0bac35c55fc0ffb66e0cb23cb18c70f9d33cdf054be93a981c1cfa9137417f27","65867320f951ab1020209cc7979f29f0cb681450c467f3d954e107c531968321","9b713cde40f1a304a8b4efc9bbe95d91999b773842d43802024d32f18dcf88e2","c4b7b17e53c68c4b41feca6e8d7f9e3896f29fb09bcc398ad8eb4a919e8336d4","d1a32b6ebe5f5e62422cafb1a5c027cfde9efee078a295f3b60401407cd4a8fa","0440df9d417be875b00a2ef0b435ba60c429f4b4afdac42e5154b35c898752ea","0165692b6dabfa0be1ec455e65fac75973e28c336db4ddbf1549f609bd5de2b6","77749582c7fe4b6d784ea2d4509d22f43671394dde4e086e12af2e7e3bbc0c75","fae3edfca8c5c22660383fa3945c2ba72d3e255dc32b873cadec5b3e37d76b06","42ba77769cca7ec37689d890f99171a103a749a23910cc04dbc0efa9f596cf16","cf2237bf9fd5bbba03f721fc66827a31919027978cace88356b7f5f6c9aa6a11","f1cd91273508ab4030a64b4ed78245eb85a35d1bc00f7fba7fa07e1d4a85a8c3","2055693e03e5055aeb6cfa33ee6b269d90b2255df13b3da39e03c74438f790db","909aefe490849f85b1098085eb3239bdd98fde2d5f20612c62de752a36ff4ea6","d782dfbfb56ba6b2005bff2df95bb8302ccfe9c0e58d4a4b1c6c1dd7f87ba65e","c56fd5bedf1eb145e20d493be33f87efcc56272209d70c3498628ed40f9a8078","025fb0e72e4198c2a9a4e9f9c7997f3e7e99346bd06b0206c1c5f14adc6cc894","600d54ff6c96682850173e921733cff93d99ee6a8b66f0782dcaf0448594c261","f4121e971cceef29acaa2ca475270dc2d8badc688a7d0b59922bc64de74005cc","b65ab7d042e212a8b721eb4a7fa2c439891b4315fbe48a4452dae00dcfb1b871","6d3ae3855cb11f9e1fa2034abe98eb3f03fd93fef098dbd766bc67893c542a58","16eb040afe17448c9fb5277ca18dd2030a26a63a8ec335425503d892c1185853","cf2a9241bc078546493afc5a11e15fb5c1e2f5345bce4d241ced6b01b6ee1be4","ccbf1dd5d4528f272ceb9486e92805d5ee2e39c8d4afe417cb0cc81b2eac852c","faf26a71b37d113fa939c995ab6f26aff259e73df65e42221632205c6813df0a","54224dc46167ff8e2ca71dd1e459e95558ca29fe0cbfb44d146bd2a0d0d53d79","ddbf3937d9e7369f7e054adb40cbeff5a96ec63970b55282b76b04a22660c095","96024c6c1aa3e96abcb1484124e529a088edb1c362a13760e11e421476f443a7","1b1249908025af8b3b760052e8b1ccf55324889b9eaebc2a3736c8b2be829145","753cc47eae127a26683eac0eebd078efb25d412c57676fba7bcf8069a8ef3985","e212cbc4b5b4930f3b1b7018cec7f4664fcb9d24013caf149be9fb87933c17b6","efcce36ab44f2b5f0760d5afbd5d80fa04fbb5306f863bead7a6ea0c311f437c","37dc4878493e009a5231430dc90cbe4cb1f91bd32b3aef64ea4a644f0df0b26f","837ee086eb9661f9718cee0fcebfd7fa6f2298a10bc0047a75ce786888c013f9","8a0faddd8234d64a3f5b65c4170667be5797d8170d5330f3c1fd3bbbf4d31699","71487c46b22663c2ad4344f846c766a4b119464bbbaa20f1a1cd344036ec5ad6","117573ded682189c2311ddab3f39b35fe7baa28ec68fcac038f4504883234dfc","74a347349c0522f3713dc2b6af7656ae9afd3d00978639613f642246be2ce37d","f7cdabe13c4734f65174c61fad5efa38b2993379440496c54ae965bceb406682","912edc12de43964c405aa78d938df975d2e85eff32975f5865c8eceeb51c4336","a21c9cbdcb8a4ea4c12a3c0f7809db74b930e2783537457762516e31874dab58","1a8469bafa34f16b0a669ab84be1f9f3ac7598bb2b6e042a8a07dc059c0f5961","e4a091433feedfd9a046fd83a74f02f7d8ac1b11f41d2c591903c2d71894b812","07d9026e28e3fb801485c02a0a86b93380741ef1bb1e62a41b2920d31d9e2450","e91d40137b81d1bfdec9d640af04c13a6095fede0695160a67873e49475bb579","30f46d74015834c552946df6489889a5ee67ecf14466df33fe6ac5e303b9a797","0f34c7499981e44850342565fcb962d6af245d8100bfadd9e3bce24e7d8837f5","590c2349849e86e8160c3f407f03ab6187c0bcab251461c6187e7dc3fb31a58e","737068a191976bb2dca62961da3d61a2c3c4764a666d0b3eada60f36d5fdc9c2","53ad2bdfd5c960ffa1e7862621abf5b6902eb187758ed5318902425dd6c5dfd1","a2cab4549060e517636595066bd6c72f6c8c707213d11ed849b060cce0eb0995","782dd038368f051f943009b1f2946ba700045ec4919f091154bd792407e81f7f","612f1776c860a4964a95389f7fa9b403822413addde6d5562c0769a55a299691","994d535e8ce59809ae41745968f4a115fda3f56409a9818fef5f231a16e1bc35"]};
const verifiedPinnedOverall=Symbol();
// Gen 103 finish lookups: exact source index, both bootstraps and 256 SHA-256 digests in bucket order.
const G103_FINISH_PIN={"generation":103,"index":"880a356673944ba907eb549e82e86f7764f5b1b26eb0d18774abeafbe3a6cd39","bootstrap":["7391709d8c5025f588c3fc924e5779dd2181fd3c3f282ed7ca6e84545758e516","82bb293e491e858ece8b213d02e3a5823246658c870300dc8b49326f65e461f1"],"lookups":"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"};
const officialG99Roots=new Set([
  'https://staticquasar931.github.io/PolyTrack-0.6.3-Ranked/public-snapshots99/',
  'https://cdn.jsdelivr.net/gh/StaticQuasar931/PolyTrack-0.6.3-Ranked@76b06631c38e3c60e79f7c0fdc7bb16b65c9004b/public-snapshots99/'
]);
function freezeCertifiedOverall(value){
  const pending=[value];
  for(let current; current=pending.pop();){
    if(typeof current!=='object'||Object.isFrozen(current))continue;
    Object.freeze(current);pending.push(...Object.values(current).filter(value=>value&&typeof value==='object'));
  }
}
const SNAPSHOT_CHUNK_TIMEOUT_MS=15000;
const COMPRESSED_CACHE_READ_BUDGET_MS=50;
// Public, same-origin backups never replace the authoritative PB submission path.
const interimKey='events-interim.json';
const periodKeys=['id','kind','trackId','startsAt','endsAt','maxRp'];
const boardKeys=['period','cutoff','archived','final','verifiedCount','entrantCount','entries'];
const entryKeys=['accountId','name','timeMs','rank','submittedAt','verified'];
const exactKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const eventHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sameWindow=(a,b)=>periodKeys.every(k=>a[k]===b[k]);
function timedWindow(p){
  if(!p||!eventHash(p.trackId)||!Number.isSafeInteger(p.startsAt)||p.startsAt<=0||
     !Number.isSafeInteger(p.endsAt)||p.endsAt>8640000000000000||p.endsAt<=p.startsAt)return false;
  const daily=p.kind==='daily',week=p.kind==='weekly',day=86400000;
  if(p.endsAt-p.startsAt!==(daily?day:7*day))return false;
  if(p.kind==='kodub')return p.id==='kodub_'+p.endsAt&&p.maxRp===700;
  const date=new Date(p.startsAt);
  return (daily||week&&date.getUTCDay()===1)&&p.startsAt%day===0&&p.maxRp===(daily?100:500)&&
    p.id===(daily?'d_':'w_')+date.toISOString().slice(0,10).replaceAll('-','');
}

// This file is not an event award source. Validate the entire small document,
// then expose only the requested frozen field, not a reusable snapshot object.
function savedField(text,index,period){
  const value=JSON.parse(text);
  if(!exactKeys(value,['schema','generation','boards'])||value.schema!=='ranked-events-interim-v1'||
     value.generation!==index.generation||!Array.isArray(value.boards)||!value.boards.length||value.boards.length>3)return null;
  const kinds=new Set();
  let field=null,previousKodub=false,earlierRotation=false;
  for(const board of value.boards){
    if(!exactKeys(board,boardKeys)||board.archived!==false||board.final!==false||
       !exactKeys(board.period,periodKeys)||!timedWindow(board.period))return null;
    const {period:p,cutoff,verifiedCount,entrantCount,entries}=board;
    const at=Date.parse(cutoff);
    if(kinds.has(p.kind)||Object.hasOwn(index.files,'events/'+p.id+'.json')||
       typeof cutoff!=='string'||!Number.isSafeInteger(at)||new Date(at).toISOString()!==cutoff||
       at<p.startsAt||at>=p.endsAt||at>index.publishedAt||
       !Number.isSafeInteger(entrantCount)||entrantCount<0||entrantCount>2000||
       !Array.isArray(entries)||entries.length!==verifiedCount||verifiedCount>entrantCount)return null;
    kinds.add(p.kind);
    const seen=new Set();
    for(const [i,row] of entries.entries()){
      const prev=entries[i-1];
      if(!exactKeys(row,entryKeys)||row.verified!==true||!eventHash(row.accountId)||seen.has(row.accountId)||
         typeof row.name!=='string'||!row.name.trim()||row.name.length>24||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(row.name)||
         !Number.isSafeInteger(row.timeMs)||row.timeMs<1||row.timeMs>300000||
         !Number.isSafeInteger(row.submittedAt)||row.submittedAt<p.startsAt||row.submittedAt>at||
         prev&&prev.timeMs>row.timeMs)return null;
      const tied=prev?.timeMs===row.timeMs;
      if(tied&&prev.accountId>=row.accountId||row.rank!==(tied?prev.rank:i+1))return null;
      seen.add(row.accountId);
      Object.freeze(row);
    }
    if(p.kind==='kodub'&&period.kind==='kodub'&&p.endsAt===period.startsAt)previousKodub=true;
    if((p.kind==='daily'||p.kind==='weekly')&&period.kind===p.kind&&p.endsAt<=period.startsAt)earlierRotation=true;
    if(sameWindow(period,p))field=Object.freeze({rows:Object.freeze(entries),entrants:entrantCount,cutoff});
  }
  // A verified predecessor can establish a calendar boundary, never a new field.
  if(!field&&previousKodub&&index.publishedAt<period.startsAt)return {nextKodub:true};
  // A newer regular rotation may be opened without claiming its standings.
  if(!field&&earlierRotation&&index.publishedAt<period.startsAt)return {scheduledOnly:true};
  return field;
}

export function createPublicSnapshotReader({baseUrl,fetchImpl=fetch,now=Date.now,packed=false,bootstrap=false,optimizedIndex=false,publication=null,eventPackage=null,byteCache,onRead,beforeGenerationChange,onGenerationChange,prepareRecording,onPlaybackFailure,payloadShards=documentSnapshotPayloadShards()}){
  const eventPin=packed&&eventPackage?.generation===103&&eventHash(eventPackage.indexSha256)?eventPackage.indexSha256:null;
  let payloadMapping=parseSnapshotPayloadShards(payloadShards);
  const pending=new Map(),saved=new Map(),retryAt=new Map(),payloadPending=new Map();
  const lookupCache=new Map(),lookupPending=new Map(),lookupRetryAt=new Map();let manifestValue=null;

  let byteCachePromise=null,byteCacheDisabled=false,byteCacheQueued=0,byteCacheWrites=Promise.resolve();
  async function compressedCache(){
    if(byteCacheDisabled)return null;
    if(!byteCachePromise)byteCachePromise=(async()=>{try{return await (byteCache??globalThis.caches)?.open('polytrack-snapshot-bytes-v1')||null;}catch{byteCacheDisabled=true;return null;}})();
    return byteCachePromise;
  }
  async function cachedCompressedResponse(key){
    let timer;
    const lookup=(async()=>{
      const disk=await compressedCache();if(!disk)return {disk:null,response:null};
      try{return {disk,response:await disk.match(key)}}catch{byteCacheDisabled=true;return {disk:null,response:null};}
    })();
    // CacheStorage is opportunistic. A slow disk must not indefinitely delay
    // an immutable network request, and late cache results cannot replace it.
    try{return await Promise.race([lookup,new Promise(resolve=>{timer=setTimeout(()=>resolve({disk:null,response:null}),COMPRESSED_CACHE_READ_BUDGET_MS);})]);}
    finally{clearTimeout(timer);}
  }
  function rememberCompressed(key,bytes){
    if(bytes.length>128*1024||byteCacheQueued>=4)return;byteCacheQueued++;
    const copy=bytes.slice();
    // Serialize eviction/put, otherwise concurrent fetches could exceed the cap.
    byteCacheWrites=byteCacheWrites.catch(()=>{}).then(async()=>{
      const store=await compressedCache();if(!store)return;
      try{
        const keys=await store.keys();for(const key of keys.slice(0,Math.max(0,keys.length-63)))await store.delete(key);
        await store.put(key,new Response(copy,{headers:{'content-type':'application/octet-stream'}}));
      }catch{byteCacheDisabled=true;}
    }).finally(()=>{byteCacheQueued--;});
  }
  let generation=0,fastIndexDisabled=false,packagePublishedAt=0;
  const generationChanged=Error('Snapshot generation changed');
  const transientFetchErrors=new WeakSet();
  const integrityErrors=new WeakSet(),badCacheUrls=new Set(),indexFailures=new Map();
  const SHORT_RETRY_MS=30_000,LONG_RETRY_MS=15*60_000;
  function markTransientFetchError(error){
    if(error&&typeof error==='object'&&(error instanceof TypeError||error.name==='AbortError'||error.name==='TimeoutError'))transientFetchErrors.add(error);
    return error;
  }
  function isTransientFailure(error){return Boolean(error&&(transientFetchErrors.has(error)||integrityErrors.has(error)||error.status===429||(error.status>=500&&error.status<=599)));}
  function integrityError(message){const error=Error(message);integrityErrors.add(error);return error;}
  const busyBoards=new WeakSet();
  let trackPageRetryAt=0;
  async function readStaticAsset(url,cache,read){
    const epoch=generation,attempts=badCacheUrls.has(url.href)?1:2;
    for(let attempt=0;attempt<attempts;attempt++){
      try{return await read(attempt>0||badCacheUrls.has(url.href)?'reload':cache);}
      catch(error){
        // A short outage and an integrity failure share the same two-attempt limit.
        if(busyBoards.has(error)&&attempt+1<attempts){
          await new Promise(resolve=>setTimeout(resolve,400));
          if(epoch!==generation)throw generationChanged;
          continue;
        }
        if(!integrityErrors.has(error))throw error;
        badCacheUrls.add(url.href);if(badCacheUrls.size>256)badCacheUrls.delete(badCacheUrls.values().next().value);
        if(attempt+1===attempts)throw error;
      }
    }
  }
  async function fetchSnapshot(url,options){try{return await fetchImpl(url,options);}catch(error){throw markTransientFetchError(error);}}
  async function responseBody(response,method){try{return await response[method]();}catch(error){throw markTransientFetchError(error);}}
  let packageBase=new URL(baseUrl),indexRequest=null,bootstrapRequest=null,preferBootstrap=bootstrap,pointerRecoveryRetryAt=0,manualPointerRetryAt=0,pointerRecoveryRequest=null,pointerRecoveryOutcome=null,pointerRecoveryFailure=null;
  const bootstrapPath=logical=>!/^(?:profiles|profile-results|canonical|recordings|event-replays|event-playbacks)\//.test(logical);
  async function loadPackageIndex(compact){
    const failure=indexFailures.get(compact);
    if(failure){if(now()<failure.retryAt)throw failure.error;indexFailures.delete(compact);}
    if(!(compact?bootstrapRequest:indexRequest)){
      const requestedBase=packageBase,requestedGeneration=generation;
      const url=new URL(compact&&optimizedIndex&&!fastIndexDisabled?'bootstrap-fast.json':compact?'bootstrap-index.json':'index.json',requestedBase);
      const indexCache=/\/public-snapshots[1-9]\d*\/$/.test(requestedBase.pathname)?'force-cache':'default';
      const request=readStaticAsset(url,indexCache,async cache=>{
        let response=await fetchSnapshot(url,{credentials:'omit',cache,signal:AbortSignal.timeout(5000)});
        if(compact&&optimizedIndex&&!fastIndexDisabled&&(response.status===404||response.status===410))response=await fetchSnapshot(new URL('bootstrap-index.json',requestedBase),{credentials:'omit',cache,signal:AbortSignal.timeout(5000)});
        if(compact&&(response.status===404||response.status===410))return null;
        if(!response.ok){const error=Error('Snapshot index unavailable');error.status=response.status;error.base=requestedBase.href;throw error;}
        // Preserve the exact index bytes for the opt-in trust check. An invalid
        // event pin must not change the normal reader's success or retry policy.
        const raw=eventPin&&!compact&&/\/public-snapshots103\/$/.test(requestedBase.pathname)?
          new Uint8Array(await responseBody(response,'arrayBuffer')):null;
        const text=raw?new TextDecoder().decode(raw):await responseBody(response,'text');
        if(text.length>(compact?2:24)*1024*1024)throw integrityError('Snapshot index too large');
        const eventDigest=raw&&raw.length<=24*1024*1024&&globalThis.crypto?.subtle?crypto.subtle.digest('SHA-256',raw)
          .then(bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')).catch(()=>null):null;
        let index;try{index=JSON.parse(text);}catch{throw integrityError('Invalid snapshot index JSON');}
        const compactRecords=index?.compactIndexVersion===1;
        if(!index||typeof index!=='object'||Array.isArray(index)||index.schemaVersion!==1||index.encoding!=='gzip-xor-a7-v1'||!index.files||typeof index.files!=='object'||Array.isArray(index.files)||
          compact&&(index.partial!==true||index.fallbackIndex!=='index.json'))throw integrityError('Unsupported snapshot encoding');
        if(compactRecords){
          const expected=/public-snapshots([1-9]\d*)\/$/.exec(requestedBase.pathname);
          if(expected&&index.generation!==Number(expected[1]))throw integrityError('Snapshot index generation mismatch');
          if(compact?!optimizedIndex:index.partial!==false)throw integrityError('Invalid compact snapshot index');
          const expanded=Object.create(null);
          for(const [logical,row] of Object.entries(index.files)){
            if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!/^[a-f0-9]{64}$/.test(row[0])||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>2*1024*1024)throw integrityError('Invalid compact snapshot index');
            const [hash,size]=row;
            expanded[logical]={path:hash+'.bin',sha256:hash,decodedBytes:size};
          }
          index.files=expanded;
        }else if(Object.values(index.files).some(record=>!record||typeof record!=='object'||!/^[a-f0-9]{64}\.bin$/.test(record.path)||
          record.path!==`${record.sha256}.bin`||!Number.isSafeInteger(record.decodedBytes)||record.decodedBytes<1||record.decodedBytes>2*1024*1024))throw integrityError('Invalid snapshot index record');
        if(requestedGeneration===generation)packagePublishedAt=Number.isSafeInteger(index.publishedAt)&&index.publishedAt>0?index.publishedAt:snapshotPublicationTime(publication,requestedBase.href,index,now());
        // Hash lazily, only when an official track actually uses a first-page certificate.
        const binding=compact&&(index.generation===101||index.generation===103)?{text}:null;
        return {index,base:requestedBase,generation:requestedGeneration,binding,eventDigest};
      });
      let tracked;
      tracked=request.catch(error=>{
        if(compact){if(bootstrapRequest===tracked)bootstrapRequest=null;}else if(indexRequest===tracked)indexRequest=null;
        if(compact&&optimizedIndex&&!fastIndexDisabled&&requestedGeneration===generation){fastIndexDisabled=true;return loadPackageIndex(true);}
        // An absent full index affects every logical path, not just the first track.
        if(!compact&&(error.status===404||error.status===410))transientFetchErrors.add(error);
        if(requestedGeneration===generation&&isTransientFailure(error))indexFailures.set(compact,{error,retryAt:now()+SHORT_RETRY_MS});
        throw error;
      });
      if(compact)bootstrapRequest=tracked;else indexRequest=tracked;
    }
    return compact?bootstrapRequest:indexRequest;
  }

  async function lookupIndex(pack,logical){
    const bytes=new TextEncoder().encode(logical);
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const bucket=Array.from(digest.slice(0,1),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(pack.generation!==generation)throw generationChanged;
    const cached=lookupCache.get(bucket);
    if(cached){lookupCache.delete(bucket);lookupCache.set(bucket,cached);return cached;}
    if(now()<(lookupRetryAt.get(bucket)||0))return loadPackageIndex(false);
    if(lookupPending.has(bucket))return lookupPending.get(bucket);
    const request=(async()=>{
      try{
        const response=await fetchSnapshot(new URL('lookup-shards/'+bucket+'.json',pack.base),{credentials:'omit',cache:'force-cache',signal:AbortSignal.timeout(5000)});
        if(!response.ok)throw Error('Snapshot lookup unavailable');
        const text=await responseBody(response,'text');if(text.length>256*1024)throw Error('Snapshot lookup too large');
        const index=JSON.parse(text);
        if(index.compactIndexVersion===1||index.compactIndexVersion===2){
          if(!index.files||typeof index.files!=='object'||Array.isArray(index.files)||Object.keys(index.files).length>1024||
            Object.values(index.files).some(row=>!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!(index.compactIndexVersion===2?/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/:/^[a-f0-9]{64}$/).test(row[0])||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>2*1024*1024))throw Error('Invalid compact snapshot lookup');
          index.files=Object.fromEntries(Object.entries(index.files).map(([logical,[hash,size]])=>{
            if(index.compactIndexVersion===2)hash=Array.from(atob(hash.replace(/-/g,'+').replace(/_/g,'/')+'='),char=>char.charCodeAt(0).toString(16).padStart(2,'0')).join('');
            return [logical,{path:hash+'.bin',sha256:hash,decodedBytes:size}];
          }));
        }
        if(index.schemaVersion!==1||index.lookupShardsVersion!==1||index.encoding!=='gzip-xor-a7-v1'||index.generation!==pack.index.generation||index.bucket!==bucket||
          !index.files||typeof index.files!=='object'||Array.isArray(index.files)||Object.keys(index.files).length>1024||
          Object.entries(index.files).some(([logical,record])=>bootstrapPath(logical)||!record||record.path!==record.sha256+'.bin'||!/^[a-f0-9]{64}$/.test(record.sha256)||!Number.isSafeInteger(record.decodedBytes)||record.decodedBytes<1||record.decodedBytes>2*1024*1024))throw Error('Invalid snapshot lookup');
        if(pack.generation!==generation)throw generationChanged;
        const result={index,base:pack.base,generation:pack.generation};
        lookupCache.set(bucket,result);while(lookupCache.size>32)lookupCache.delete(lookupCache.keys().next().value);
        return result;
      }catch(error){
        if(pack.generation!==generation)throw generationChanged;
        lookupRetryAt.set(bucket,now()+SHORT_RETRY_MS);while(lookupRetryAt.size>64)lookupRetryAt.delete(lookupRetryAt.keys().next().value);
        return loadPackageIndex(false);
      }
    })();
    lookupPending.set(bucket,request);
    request.finally(()=>{if(lookupPending.get(bucket)===request)lookupPending.delete(bucket);}).catch(()=>{});
    return request;
  }
  async function packageIndex(logical){
    if(preferBootstrap){
      const compact=await loadPackageIndex(true);
      if(compact){
        if(bootstrapPath(logical))return compact;
        if(compact.index.lookupShardsVersion===1)return lookupIndex(compact,logical);
      }
    }
    return loadPackageIndex(false);
  }
  async function recoverCurrentGeneration({manual=false}={}){
    const invalidPointer=message=>{const error=Error(message);outcome.error=error;if(manual)throw error;return false;};
    if(pointerRecoveryRequest){
      const joinedOutcome=pointerRecoveryOutcome;
      if(manual)manualPointerRetryAt=now()+2*60_000;
      const result=await pointerRecoveryRequest;
      if(manual&&joinedOutcome?.error)throw joinedOutcome.error;
      return result;
    }
    if(pointerRecoveryFailure){
      if(now()<pointerRecoveryFailure.retryAt)throw pointerRecoveryFailure.error;
      pointerRecoveryFailure=null;pointerRecoveryRetryAt=0;
    }
    if(now()<(manual?manualPointerRetryAt:pointerRecoveryRetryAt))return false;
    if(manual)manualPointerRetryAt=now()+2*60_000;
    // Bound pointer checks without permanently stranding a tab after another deployment.
    pointerRecoveryRetryAt=now()+LONG_RETRY_MS;
    const outcome={error:null};pointerRecoveryOutcome=outcome;
    pointerRecoveryRequest=(async()=>{
      try{
        const parent=new URL('../',packageBase),pointerUrl=new URL('snapshot-current.json',parent);
        if(pointerUrl.origin!==packageBase.origin)return invalidPointer('Invalid snapshot pointer origin');
        const response=await fetchSnapshot(pointerUrl,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(!response.ok){if(manual||response.status===429||response.status>=500&&response.status<=599){const error=Error('Snapshot pointer unavailable');error.status=response.status;throw error;}return invalidPointer('Snapshot pointer unavailable');}
        if(response.url){const finalUrl=new URL(response.url);if(finalUrl.origin!==pointerUrl.origin||finalUrl.href!==pointerUrl.href)return invalidPointer('Invalid snapshot pointer redirect');}
        const text=await responseBody(response,'text');if(text.length>16384)return invalidPointer('Invalid snapshot pointer size');
        const pointer=JSON.parse(text);
        if(typeof pointer?.currentdir!=='string'||!/^public-snapshots[1-9]\d*$/.test(pointer.currentdir))return invalidPointer('Invalid snapshot pointer directory');
        const nextBase=new URL(`${pointer.currentdir}/`,parent);
        if(nextBase.origin!==packageBase.origin||nextBase.pathname!==`${parent.pathname}${pointer.currentdir}/`)return invalidPointer('Invalid snapshot pointer path');
        if(nextBase.href===packageBase.href)return false;
        const previousBaseUrl=packageBase.href;
        // Synchronous veto: consumers with retained session data must opt in before any mutation.
        if(beforeGenerationChange&&beforeGenerationChange({previousBaseUrl,baseUrl:nextBase.href,generation:generation+1})!==true)return invalidPointer('Snapshot update requires a reload. Finish your current race, then reload the game.');
        packageBase=nextBase;packagePublishedAt=0;payloadMapping=null;
        generation++;fastIndexDisabled=false;certifiedScope=null;firstPages=null;
        indexRequest=null;bootstrapRequest=null;
        indexFailures.clear();badCacheUrls.clear();lookupCache.clear();lookupPending.clear();lookupRetryAt.clear();trackPageRetryAt=0;
        // Retired requests may finish later, but their epoch cannot write these caches.
        pending.clear();payloadPending.clear();saved.clear();retryAt.clear();manifestValue=null;
        // Notify once after invalidation. Do not await callbacks that may read the new package.
        try{Promise.resolve(onGenerationChange?.({previousBaseUrl,baseUrl:packageBase.href,generation})).catch(()=>{});}catch{}
        return true;
      }catch(error){outcome.error=error;if(isTransientFailure(error)){pointerRecoveryFailure={error,retryAt:now()+SHORT_RETRY_MS};throw error;}if(manual)throw error;return false;}
    })();
    const request=pointerRecoveryRequest;
    request.then(()=>{if(pointerRecoveryRequest===request)pointerRecoveryRequest=null;},()=>{if(pointerRecoveryRequest===request)pointerRecoveryRequest=null;});
    return request;
  }
  async function packedTextAtCurrent(logical,requestedGeneration,proof){
    const pack=proof?.trustedRecord
      ?{index:{files:{[logical]:proof.trustedRecord}},base:packageBase,generation:requestedGeneration}
      :await packageIndex(logical);
    if(requestedGeneration!==generation||pack.generation!==requestedGeneration)throw generationChanged;
    const record=pack.index.files[logical];
    if(!record)return null;
    if(proof?.expected&&record.sha256!==proof.expected)throw integrityError('Snapshot pin mismatch');
    if(proof)proof.sha256=record.sha256;
    if(!/^[a-f0-9]{64}\.bin$/.test(record.path)||!Number.isSafeInteger(record.decodedBytes)||record.decodedBytes<1||record.decodedBytes>2*1024*1024)throw Error('Invalid snapshot record');
    const url=new URL(record.path,snapshotPayloadBase(payloadMapping,pack.base.href,record.path));
    // Content hash, not generation: unchanged payloads survive snapshot updates.
    const diskKey=new URL('../__polytrack_snapshot_cache__/'+record.sha256+'.bin',pack.base).href;
    const payloadKey=requestedGeneration+'|'+url.href+'|'+record.decodedBytes;
    if(payloadPending.has(payloadKey))return payloadPending.get(payloadKey);
    const request=readStaticAsset(url,'force-cache',async cache=>{
    let response=null,fromDisk=false;
    const cached=cache==='reload'?{disk:null,response:null}:await cachedCompressedResponse(diskKey);
    const disk=cached.disk;response=cached.response;fromDisk=Boolean(response);
    // Cold WebGL startup can delay a larger immutable body; keep short index/pointer limits.
    if(!response)response=await fetchSnapshot(url,{credentials:'omit',cache,signal:AbortSignal.timeout(SNAPSHOT_CHUNK_TIMEOUT_MS)});
    if(!response.ok){
      const error=Error('Snapshot unavailable');error.status=response.status;error.base=pack.base.href;
      if(response.status===503&&!fromDisk&&cache!=='reload'&&!response.redirected&&
        requestedGeneration===generation&&!response.headers?.has('Retry-After')){
        if(logical==='event-totals.json')busyBoards.add(error);
        // Do not amplify a host outage across all pages of a large track.
        else if(logical.startsWith('track-pages/')&&now()>=trackPageRetryAt){
          trackPageRetryAt=now()+SHORT_RETRY_MS;
          busyBoards.add(error);
        }
      }
      throw error;
    }
    const bytes=new Uint8Array(await responseBody(response,'arrayBuffer'));if(bytes.length>2*1024*1024)throw integrityError('Snapshot payload too large');
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==record.sha256){if(fromDisk)await disk.delete(diskKey).catch(()=>{});throw integrityError('Snapshot checksum mismatch');}
    const originalBytes=!byteCacheDisabled&&!fromDisk&&bytes.length<=128*1024?bytes.slice():null;
    for(let i=0;i<bytes.length;i++)bytes[i]^=0xa7;
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks=[];let total=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>record.decodedBytes||total>2*1024*1024)throw integrityError('Snapshot decompression limit');chunks.push(value);}}
    catch(error){if(integrityErrors.has(error))throw error;throw integrityError('Invalid snapshot compression');}
    finally{await reader.cancel().catch(()=>{});}
    if(total!==record.decodedBytes)throw integrityError('Snapshot length mismatch');
    const output=new Uint8Array(total);let offset=0;for(const chunk of chunks){output.set(chunk,offset);offset+=chunk.length;}
    if(originalBytes)rememberCompressed(diskKey,originalBytes);
    return new TextDecoder('utf-8',{fatal:logical===interimKey}).decode(output);
    });
    if(payloadPending.size<64){
      payloadPending.set(payloadKey,request);
      request.finally(()=>{if(payloadPending.get(payloadKey)===request)payloadPending.delete(payloadKey);}).catch(()=>{});
    }
    return request;
  }
  async function packedText(logical,requestedGeneration,proof){
    try{return await packedTextAtCurrent(logical,requestedGeneration,proof); }
    catch(error){
      if(requestedGeneration!==generation)throw generationChanged;
      if(error.status===404||error.status===410){
        if(await recoverCurrentGeneration())throw generationChanged;
      }
      throw error;
    }
  }
  async function readAtGeneration(kind,id,accountId,requestedGeneration){
    if(requestedGeneration!==generation)return null;
    const overallPage=accountId===''?id:accountId;
    const path=kind==='snapshot-meta'?'public-export-summary.json':kind==='snapshot-paging'?'snapshot-paging.json':kind==='track-statistics'?'track-statistics.json':kind==='manifest'?'manifest.json':kind==='racer-directory'?'racer-directory.json':kind==='cosmetic-directory'?'cosmetic-directory.json':kind==='overall'?'overall.json':kind==='overall-manifest'?'overall-manifest.json':kind==='overall-preview'?'overall-preview.json':kind==='overall-results'?'overall-results.json':kind==='overall-projection'?'projection-source.json':kind==='event-totals'?'event-totals.json':
      kind==='overall-page'&&/^[1-9]\d{0,15}$/.test(String(overallPage))&&Number.isSafeInteger(Number(overallPage))?`overall-pages/${Number(overallPage)}.json`:
      kind==='track'&&/^[a-f0-9]{64}$/.test(id)?`tracks/${id}.json`:
      kind==='track-manifest'&&/^[a-f0-9]{64}$/.test(id)?`track-manifests/${id}.json`:
      kind==='track-preview'&&/^[a-f0-9]{64}$/.test(id)?`track-previews/${id}.json`:
      kind==='track-page'&&/^[a-f0-9]{64}$/.test(id)&&/^[1-9]\d{0,15}$/.test(String(accountId))&&Number.isSafeInteger(Number(accountId))?`track-pages/${id}/${Number(accountId)}.json`:
      kind==='event'&&/^[A-Za-z0-9_-]{1,64}$/.test(id)?`events/${id}.json`:
      kind==='archive-month'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(id)?`archives/${id}.json`:
      kind==='profile'&&/^[a-f0-9]{64}$/.test(id)?`profiles/${id}.json`:
      kind==='profile-results'&&/^[a-f0-9]{64}$/.test(id)?`profile-results/${id}.json`:
      kind==='recording'&&/^\d{1,16}$/.test(String(id))&&Number.isSafeInteger(Number(id))&&Number(id)>0?`recordings/${id}.json`:
      kind==='event-playback'&&/^[A-Za-z0-9_-]{1,64}$/.test(id)&&/^[a-f0-9]{64}$/.test(accountId)?`event-playbacks/${id}/${accountId}.json`:
      kind==='event-replay'&&/^[A-Za-z0-9_-]{1,64}$/.test(id)&&/^[a-f0-9]{64}$/.test(accountId)?`event-replays/${id}/${accountId}.json`:null;
    if(!path)return null;
    const readStarted=now();
    const measured=source=>{try{onRead?.({kind,source,durationMs:Math.max(0,now()-readStarted)});}catch{}};
    if(['track-preview','track-page','track-manifest','overall-preview','overall-page','overall-manifest','snapshot-paging'].includes(kind))preferBootstrap=true;
    if(kind==='manifest'&&manifestValue)return {...manifestValue,_dataSource:'cached'};
    const cached=saved.get(path);
    if(cached&&(packed||now()-cached.checkedAt<600000)){saved.delete(path);saved.set(path,cached);measured('memory');return {...cached.value,_dataSource:'cached'};}
    if(pending.has(path))return pending.get(path);
    if(now()<(retryAt.get(path)||0))return cached?.value||null;
    const request=(async()=>{
      // Fetch capture metadata alongside the board instead of adding another round trip.
        const trackBoard=['track','track-preview','track-page','track-manifest'].includes(kind);
        const overallBoard=['overall','overall-preview','overall-page','overall-manifest'].includes(kind);
        const overallSlice=overallBoard&&kind!=='overall';
         let knownTrack=trackBoard?saved.get('track-statistics.json')?.value?.tracks?.[id]:null;
         const knownPreview=kind==='track'?(saved.get(`track-previews/${id}.json`)?.value||saved.get(`track-pages/${id}/1.json`)?.value):null;
         const confirmationManifest=overallBoard&&!overallSlice||kind==='event'||kind==='track'&&!knownTrack&&!knownPreview?readAtGeneration('manifest','','',requestedGeneration):null;
      try{
        let body,materialized=null;const proof=kind==='overall-preview'||kind==='overall-page'?{}:null;
        if(packed){
          body=await packedText(path,requestedGeneration,proof);
          if(requestedGeneration!==generation)return null;
          if(body===null&&(kind==='track'||kind==='overall'))materialized=await reconstructBoard(kind,id,requestedGeneration);
          if(body===null&&!materialized){retryAt.set(path,now()+LONG_RETRY_MS);if(retryAt.size>512)retryAt.delete(retryAt.keys().next().value);return null;}
        }
        else{
          const response=await fetchSnapshot(new URL(path,packageBase),{credentials:'omit',cache:'default',signal:AbortSignal.timeout(5000)});
          if(!response.ok){const error=Error('Public backup unavailable');error.status=response.status;throw error;}
          if(!String(response.headers.get('content-type')||'').includes('application/json'))throw Error('Public backup unavailable');
          body=await responseBody(response,'text');
        }
        if(body!==null&&body.length>2*1024*1024)throw Error('Public backup exceeds size limit');
        let value=materialized||JSON.parse(body);
        if(kind==='racer-directory')value=await expandRacerDirectory(value);
        if(kind==='cosmetic-directory')value=await expandCosmeticDirectory(value);
        const packedProjection=packed&&kind==='overall-projection'&&value?.version===3&&value.encoding==='gzip-base64-json-v1';
        if(!value||typeof value!=='object'||Array.isArray(value)||(!packedProjection&&!['event-replay','event-playback','snapshot-meta','manifest','track-statistics','snapshot-paging'].includes(kind)&&!Number.isFinite(value.updatedAt)))throw Error('Invalid public backup');
        if(kind==='event-playback'){
          const board=await readAtGeneration('event',id,'',requestedGeneration);
          const entry=board?.pendingPlaybacks?.find(row=>row.runId===accountId);
          if(!board||board.archived===true||board.period?.id!==id||!entry||value.periodId!==id||value.runId!==accountId)throw Error('Pending event playback no longer publicly listed');
          value=await publicEventPlaybackProjection(value,{periodId:id,trackId:board.period.trackId,entry});
        }
        if(kind==='snapshot-meta'&&(typeof value.capturedAt!=='string'||!Number.isFinite(Date.parse(value.capturedAt))||Date.parse(value.capturedAt)<=0))throw Error('Invalid snapshot capture date');
        if(kind==='track-statistics'&&(value.schemaVersion!==1||typeof value.complete!=='boolean'||!value.tracks||typeof value.tracks!=='object'||Array.isArray(value.tracks)||Object.entries(value.tracks).some(([id,row])=>!/^[a-f0-9]{64}$/.test(id)||!row||typeof row!=='object'||typeof row.complete!=='boolean'||!(row.count===null||Number.isSafeInteger(row.count)&&row.count>=0)||!(row.players===null||Number.isSafeInteger(row.players)&&row.players>=0)||!(row.totalEntries===null||Number.isSafeInteger(row.totalEntries)&&row.totalEntries>=0)||!(row.weight===null||Number.isFinite(row.weight)&&row.weight>=0)||!(row.revision===null||Number.isSafeInteger(row.revision))||!(row.updatedAt===null||Number.isSafeInteger(row.updatedAt))||!(row.capturedAt===null||typeof row.capturedAt==='string'&&Number.isFinite(Date.parse(row.capturedAt))))))throw Error('Invalid public track statistics');
        if(kind==='manifest'&&(value.schemaVersion!==1||!value.tracks||typeof value.tracks!=='object'||Array.isArray(value.tracks)))throw Error('Invalid public snapshot manifest');
        if(kind==='track'&&value.trackId!==id)throw Error('Public track identity mismatch');
        if(kind==='track-preview'||kind==='track-page')validateTrackSlice(value,kind,id,accountId);
        let certifiedOverallPayload=false;
        const pin=/\/public-snapshots99\/$/.test(packageBase.pathname)?G99_OVERALL_PIN:
          /\/public-snapshots101\/$/.test(packageBase.pathname)?G101_OVERALL_PIN:null;
        if(proof?.sha256&&packed&&pin){
          if(kind==='overall-preview'){
            if(proof.sha256===pin.previewDigest&&value.rankedWindow===undefined&&
              Object.keys(pin.key).every(field=>value[field]===pin.key[field])){
              value={...value,rankedWindow:{version:1,count:pin.rankedCount}};certifiedOverallPayload=true;
            }else if(Object.hasOwn(value,'rankedWindow')){
              const {rankedWindow:ignored,...fullBoardFallback}=value;value=fullBoardFallback;
            }
          }else if(kind==='overall-page')certifiedOverallPayload=proof.sha256===pin.pageDigests[Number(overallPage)-1];
        }
        if(kind==='overall-preview'||kind==='overall-page')validateOverallSlice(value,kind,overallPage);
        if(kind==='track-manifest'||kind==='overall-manifest')validatePageManifest(value,kind,id);
        if(kind==='snapshot-paging'&&(value.schemaVersion!==1||value.pagingVersion!==1||value.pageSize!==100||typeof value.legacyMonolithCoverageComplete!=='boolean'||!Array.isArray(value.omittedMonoliths)||!value.tracks||typeof value.tracks!=='object'||Array.isArray(value.tracks)))throw Error('Invalid snapshot paging catalog');
        if(kind==='event'&&value.id!==id)throw Error('Public event identity mismatch');
        if(kind==='profile'&&value.accountId!==id)throw Error('Public profile identity mismatch');
        if(kind==='cosmetic-directory'&&(!value.entries||typeof value.entries!=='object'||Array.isArray(value.entries)||Object.entries(value.entries).some(([id,row])=>!/^[a-f0-9]{64}$/.test(id)||!row?.value||typeof row.value!=='object'||Array.isArray(row.value))))throw Error('Invalid snapshot cosmetics');
        if(kind==='racer-directory'){
          const entries=value.entries;
          if(!entries||typeof entries!=='object'||Array.isArray(entries))throw Error('Invalid snapshot racer directory');
          const equipped=[];
          for(const [id,row] of Object.entries(entries)){
            if(!/^[a-f0-9]{64}$/.test(id)||!row||typeof row!=='object'||Array.isArray(row)||!Number.isFinite(row.updatedAt)||
               Object.keys(row).some(key=>!['updatedAt','name','nickname','countryCode','carStyle','carId','carColors','profileCosmetics','cosmeticContext','workshopStyle'].includes(key))||
               Object.hasOwn(row,'cosmeticContext')&&!validCosmeticContext(row.cosmeticContext))throw Error('Invalid snapshot racer directory');
            if(Object.hasOwn(row,'workshopStyle'))equipped.push(row.workshopStyle);
          }
          if(equipped.length){
            const {readWorkshopStyle}=await import('./public-workshop-style.mjs');
            if(equipped.some(style=>readWorkshopStyle(style)===undefined))throw Error('Invalid snapshot equipped Workshop style');
          }
        }
        if(kind==='profile-results'&&(value.accountId!==id||!Array.isArray(value.results)||value.results.length>2000||value.results.some(row=>!/^[a-f0-9]{64}$/.test(row?.trackId||''))))throw Error('Public profile results identity mismatch');
        if(kind==='recording'&&(typeof value.recording!=='string'||value.recording.length>850000||!Number.isSafeInteger(value.frames)||value.frames<1))throw Error('Invalid public recording');
        if(kind==='archive-month'&&(!Array.isArray(value.periods)||value.periods.length>500||value.periods.some(p=>typeof p?.id!=='string'||!Number.isSafeInteger(p.startsAt)||new Date(p.startsAt).toISOString().slice(0,7)!==id)))throw Error('Invalid archive month');
        if(kind==='event-replay'&&(value.periodId!==id||value.accountId!==accountId||typeof value.replay!=='string'||value.replay.length>65536))throw Error('Public replay identity mismatch');
        const result={...value,_publicBackup:true,_dataSource:'snapshot',...(packagePublishedAt&&(trackBoard||overallBoard||['event','event-totals','snapshot-meta'].includes(kind))?{_snapshotPackageAt:packagePublishedAt}:{})};
        if(certifiedOverallPayload)result[verifiedPinnedOverall]=true;
        if(trackBoard||overallBoard||kind==='event'||kind==='event-totals'){
           if(trackBoard)knownTrack=saved.get('track-statistics.json')?.value?.tracks?.[id]||knownTrack;
           const previewStatistics=knownPreview&&knownPreview.trackId===id&&
             ['schemaVersion','algorithmVersion','revision','sourceRevision','updatedAt'].every(key=>knownPreview[key]===value[key])?
             {capturedAt:knownPreview.capturedAt,revision:knownPreview.revision,updatedAt:knownPreview.updatedAt,
               complete:knownPreview.sourceComplete,count:knownPreview.publishedEntries}:null;
           if(!matchingTrackStatistics(value,knownTrack)&&matchingTrackStatistics(value,previewStatistics))knownTrack=previewStatistics;
          // Matching statistics/paged track metadata already carry a board-specific check.
          const hasTrackCapture=kind==='event-totals'||trackBoard&&(matchingTrackStatistics(value,knownTrack)||value.pagingVersion===1&&snapshotConfirmationTime(kind,value)!==null);
          // First-page rendering must not wait for the larger capture catalog.
          // A cold slice simply has no independently confirmed age yet.
          const manifest=hasTrackCapture||overallSlice?manifestValue:await (confirmationManifest||readAtGeneration('manifest','','',requestedGeneration));
          const capturedAt=snapshotConfirmationTime(kind,value,{manifest,statistics:knownTrack});
          if(capturedAt!==null)result._snapshotCapturedAt=capturedAt;
        }
        if(requestedGeneration!==generation)return null;
        if(certifiedOverallPayload)freezeCertifiedOverall(result);
        if(kind==='manifest')manifestValue=result;
        else{
          saved.delete(path);saved.set(path,{value:result,checkedAt:now(),bytes:(body===null||kind==='racer-directory'?JSON.stringify(value).length:body.length)*2});
          let bytes=0;for(const entry of saved.values())bytes+=entry.bytes;
          while(saved.size>128||bytes>8*1024*1024){const oldest=saved.keys().next().value;bytes-=saved.get(oldest).bytes;saved.delete(oldest);}
        }
        retryAt.delete(path);measured('snapshot');
        return result;
      }catch(error){
        if(requestedGeneration!==generation)return null;
        measured('failed');retryAt.set(path,now()+(isTransientFailure(error)?SHORT_RETRY_MS:LONG_RETRY_MS));if(retryAt.size>512)retryAt.delete(retryAt.keys().next().value);return cached?.value||null;
      }
    })();
    pending.set(path,request);
    request.finally(()=>{if(pending.get(path)===request)pending.delete(path);}).catch(()=>{});
    return request;
  }
  async function reconstructBoard(kind,id,requestedGeneration){
    const track=kind==='track',manifest=await readAtGeneration(track?'track-manifest':'overall-manifest',id,'',requestedGeneration);
    if(requestedGeneration!==generation)return null;
    if(!manifest)throw integrityError('Paged board manifest unavailable');
    const entries=[];
    // Explicit full-board consumers retain completeness without unbounded request fan-out.
    for(let offset=0;offset<manifest.pageCount;offset+=4){
      const batch=await Promise.all(Array.from({length:Math.min(4,manifest.pageCount-offset)},(_,index)=>
        readAtGeneration(track?'track-page':'overall-page',track?id:'',offset+index+1,requestedGeneration)));
      if(requestedGeneration!==generation)return null;
      for(let index=0;index<batch.length;index++){
        const page=batch[index],bound=manifest.pageBounds[offset+index];
        if(!page||['publishedEntries','totalEntries','totalEntriesExact','sourceComplete','ranksExact','pageSize','pageCount','capturedAt','updatedAt','revision','sourceRevision','algorithmVersion','schemaVersion'].some(key=>page[key]!==manifest[key])||
          Object.entries(bound).some(([key,value])=>key!=='path'&&page.bounds[key]!==value))throw integrityError('Incomplete or mixed-generation paged board');
        entries.push(...page.entries);
      }
    }
    if(entries.length!==manifest.publishedEntries)throw integrityError('Incomplete paged board');
    return {...manifest.boardMetadata,entries,complete:manifest.sourceComplete,sourceComplete:manifest.sourceComplete,
      totalEntries:manifest.totalEntries,totalEntriesExact:manifest.totalEntriesExact,publishedEntries:manifest.publishedEntries,
      ranksExact:manifest.ranksExact,pagingVersion:manifest.pagingVersion,capturedAt:manifest.capturedAt,_reconstructedFromPages:true};
  }
  function validCosmeticContext(context){
    if(!context||typeof context!=='object'||Array.isArray(context))return false;
    const counts=['rank','raceCount','pbCount','trackWins','extraCount','totalPlaytimeMs'];
    return Object.entries(context).every(([key,value])=>counts.includes(key)?Number.isSafeInteger(value)&&value>=0:
      key==='medals'?value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([tier,total])=>
        ['gold','silver','bronze'].includes(tier)&&Number.isSafeInteger(total)&&total>=0):
      key==='badges'?value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([badge,enabled])=>badge==='betaTester'&&typeof enabled==='boolean'):
      key==='cosmeticUnlocks'?Array.isArray(value)&&value.length<=32&&value.every(unlock=>typeof unlock==='string'&&unlock.trim()===unlock&&/^[A-Za-z][A-Za-z0-9_-]{0,63}:[A-Za-z0-9_-]{1,64}$/.test(unlock)):false);
  }
  function validatePageManifest(value,kind,id){
    const track=kind==='track-manifest',nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
    const sourcePath=track?`tracks/${id}.json`:'overall.json';
    if(value.kind!==kind||track&&value.trackId!==id||value.pagingVersion!==1||value.pageSize!==100||
      !nonnegative(value.publishedEntries)||value.pageCount!==Math.ceil(value.publishedEntries/100)||
      typeof value.sourceComplete!=='boolean'||value.complete!==value.sourceComplete||typeof value.totalEntriesExact!=='boolean'||typeof value.ranksExact!=='boolean'||
      !(value.totalEntries===null||nonnegative(value.totalEntries)&&value.totalEntries>=value.publishedEntries)||value.totalEntriesExact&&value.totalEntries===null||
      value.sourceComplete&&(value.totalEntries!==value.publishedEntries||!value.totalEntriesExact||track&&!value.ranksExact)||
      !(value.capturedAt===null||typeof value.capturedAt==='string'&&Number.isFinite(Date.parse(value.capturedAt))&&Date.parse(value.capturedAt)>0)||
      typeof value.monolithOmitted!=='boolean'||value.sourceLogicalPath!==sourcePath||value.fullBoardPath!==(value.monolithOmitted?null:sourcePath)||
      !value.boardMetadata||typeof value.boardMetadata!=='object'||Array.isArray(value.boardMetadata)||Object.hasOwn(value.boardMetadata,'entries')||
      track&&value.boardMetadata.trackId!==id||['updatedAt','schemaVersion','revision','sourceRevision','algorithmVersion'].some(key=>value[key]!==value.boardMetadata[key])||
      !Array.isArray(value.pageBounds)||value.pageBounds.length!==value.pageCount||value.pageBounds.some((bound,index)=>{
        const count=Math.min(100,value.publishedEntries-index*100);
        return !bound||bound.pageNumber!==index+1||bound.offset!==index*100||bound.count!==count||bound.startPosition!==index*100+1||bound.endPosition!==index*100+count||
          bound.path!==(track?`track-pages/${id}/${index+1}.json`:`overall-pages/${index+1}.json`)||
          track&&value.sourceComplete&&(bound.firstRank!==index*100+1||bound.lastRank!==index*100+count)||
          track&&(!nonnegative(bound.minTimeMs)||bound.minTimeMs<1||!nonnegative(bound.maxTimeMs)||bound.maxTimeMs<bound.minTimeMs||index>0&&bound.minTimeMs<value.pageBounds[index-1].maxTimeMs);
      }))throw Error('Invalid board page manifest');
  }
  function validateOverallSlice(value,kind,page){
    const nonnegative=n=>Number.isSafeInteger(n)&&n>=0,preview=kind==='overall-preview';
    const offset=preview?0:(Number(page)-1)*100;
    const window=value.rankedWindow;
    if(window!==undefined&&(!preview||window===null||typeof window!=='object'||Array.isArray(window)||
      window.version!==1||!nonnegative(window.count)||window.count<15||window.count>value.publishedEntries||
      value.algorithmVersion!=='participation-v8-s1'||!Number.isSafeInteger(value.sourceRevision)||
      value.sourceComplete!==true||value.ranksExact!==true||value.totalEntriesExact!==true))throw Error('Invalid ranked window');
    if(value.kind!==kind||value.pagingVersion!==1||value.pageSize!==100||!nonnegative(value.publishedEntries)||
      value.pageCount!==Math.ceil(value.publishedEntries/100)||typeof value.sourceComplete!=='boolean'||typeof value.ranksExact!=='boolean'||typeof value.totalEntriesExact!=='boolean'||
      !(value.totalEntries===null||nonnegative(value.totalEntries)&&value.totalEntries>=value.publishedEntries)||value.totalEntriesExact&&value.totalEntries===null||
      value.sourceComplete&&(value.totalEntries!==value.publishedEntries||!value.totalEntriesExact)||
      !(value.capturedAt===null||typeof value.capturedAt==='string'&&Number.isFinite(Date.parse(value.capturedAt))&&Date.parse(value.capturedAt)>0)||
      value.offset!==offset||value.pageNumber!==(preview?null:Number(page))||!preview&&(!nonnegative(value.pageNumber)||value.pageNumber<1||value.pageNumber>value.pageCount)||
      preview&&value.previewSize!==15||!Array.isArray(value.entries)||value.count!==value.entries.length||value.count!==Math.min(preview?15:100,value.publishedEntries-offset)||
      value.complete!==(value.sourceComplete&&value.count===value.totalEntries)||value.entries.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
        (value.ranksExact?!nonnegative(row.rank)||row.globalRank!==row.rank:row.globalRank!==null)))throw Error('Invalid overall page');
    const validBounds=(bound,start,count,pageNumber)=>bound&&bound.pageNumber===pageNumber&&bound.offset===start&&bound.count===count&&
      bound.startPosition===(count?start+1:null)&&bound.endPosition===(count?start+count:null)&&
      (value.ranksExact&&count?nonnegative(bound.firstRank)&&nonnegative(bound.lastRank):bound.firstRank===null&&bound.lastRank===null);
    if(!validBounds(value.bounds,offset,value.count,value.pageNumber)||value.bounds.firstRank!==(value.entries[0]?.globalRank??null)||value.bounds.lastRank!==(value.entries.at(-1)?.globalRank??null)||
      preview&&(!Array.isArray(value.pageBounds)||value.pageBounds.length!==value.pageCount||value.pageBounds.some((bound,index)=>!validBounds(bound,index*100,Math.min(100,value.publishedEntries-index*100),index+1))))throw Error('Invalid overall page bounds');
    if(window){
      const boundary=Math.ceil(window.count/100)-1;
      if(boundary>=value.pageBounds.length||value.entries.some(row=>row.rank<1||row.provisional===true||
         !Number.isSafeInteger(row.raceCount)||row.raceCount<3||!Number.isFinite(row.score)||row.score<1)||
         value.pageBounds.some((bound,i)=>i<boundary&&(bound.firstRank<1||bound.lastRank<1)||
           i===boundary&&(bound.firstRank<1||(window.count===bound.endPosition)!==(bound.lastRank>0))||
           i>boundary&&(bound.firstRank!==0||bound.lastRank!==0)))throw Error('Ranked window contradicts the preview bounds');
    }
  }
  function validateTrackSlice(value,kind,id,page){
    const nonnegative=n=>Number.isSafeInteger(n)&&n>=0,positive=n=>nonnegative(n)&&n>0;
    if(value.trackId!==id||value.kind!==kind||value.pagingVersion!==1||value.pageSize!==100||
      !nonnegative(value.publishedEntries)||value.pageCount!==Math.ceil(value.publishedEntries/100)||
      typeof value.complete!=='boolean'||typeof value.sourceComplete!=='boolean'||typeof value.totalEntriesExact!=='boolean'||typeof value.ranksExact!=='boolean'||
      !(value.totalEntries===null||nonnegative(value.totalEntries)&&value.totalEntries>=value.publishedEntries)||
      value.totalEntriesExact&&value.totalEntries===null||
      value.sourceComplete&&(value.totalEntries!==value.publishedEntries||!value.totalEntriesExact||!value.ranksExact)||
      !(value.capturedAt===null||typeof value.capturedAt==='string'&&Number.isFinite(Date.parse(value.capturedAt))&&Date.parse(value.capturedAt)>0)||
      !Array.isArray(value.entries)||value.count!==value.entries.length)throw Error('Invalid track paging metadata');
    const preview=kind==='track-preview',expectedOffset=preview?0:(Number(page)-1)*100;
    if(value.offset!==expectedOffset||value.pageNumber!==(preview?null:Number(page))||
      preview&&value.previewSize!==15||!preview&&(!positive(value.pageNumber)||value.pageNumber>value.pageCount)||
      value.count!==Math.min(preview?15:100,value.publishedEntries-expectedOffset)||
      value.complete!==(value.sourceComplete&&value.count===value.totalEntries))throw Error('Invalid track page bounds');
    if(value.entries.some((row,index)=>!positive(row?.timeMs)||index>0&&row.timeMs<value.entries[index-1].timeMs||
      (value.ranksExact? !positive(row.rank)||row.globalRank!==row.rank||value.totalEntries!==null&&row.rank>value.totalEntries||
        value.sourceComplete&&row.rank!==expectedOffset+index+1||index>0&&row.rank<=value.entries[index-1].rank:row.rank!==null||row.globalRank!==null)))throw Error('Invalid track page ranks');
    const validBounds=(bounds,offset,count,pageNumber)=>bounds&&bounds.offset===offset&&bounds.count===count&&bounds.pageNumber===pageNumber&&
      bounds.startPosition===(count?offset+1:null)&&bounds.endPosition===(count?offset+count:null)&&
      (count?positive(bounds.minTimeMs)&&positive(bounds.maxTimeMs)&&bounds.maxTimeMs>=bounds.minTimeMs:bounds.minTimeMs===null&&bounds.maxTimeMs===null)&&
      (value.ranksExact&&count?positive(bounds.firstRank)&&positive(bounds.lastRank)&&bounds.lastRank-bounds.firstRank>=count-1&&
        (!value.sourceComplete||bounds.firstRank===offset+1&&bounds.lastRank===offset+count):bounds.firstRank===null&&bounds.lastRank===null);
    if(!validBounds(value.bounds,expectedOffset,value.count,value.pageNumber)||
      value.bounds.minTimeMs!==(value.entries[0]?.timeMs??null)||value.bounds.maxTimeMs!==(value.entries.at(-1)?.timeMs??null)||
      value.bounds.firstRank!==(value.entries[0]?.globalRank??null)||value.bounds.lastRank!==(value.entries.at(-1)?.globalRank??null))throw Error('Invalid track page times');
    if(preview&&(!Array.isArray(value.pageBounds)||value.pageBounds.length!==value.pageCount||value.pageBounds.some((bounds,index)=>
      !validBounds(bounds,index*100,Math.min(100,value.publishedEntries-index*100),index+1)||index>0&&(bounds.minTimeMs<value.pageBounds[index-1].maxTimeMs||value.ranksExact&&bounds.firstRank<=value.pageBounds[index-1].lastRank))))throw Error('Invalid track page directory');
  }
  const read=async function read(kind,id='',accountId='',pageNumber){
    if((kind==='track-page'||kind==='overall-page')&&pageNumber!==undefined)accountId=pageNumber;
    for(;;){
      const requestedGeneration=generation;
      const value=await readAtGeneration(kind,id,accountId,requestedGeneration);
      // Rejoin the current generation even when a retired pending request succeeds or fails.
      if(requestedGeneration===generation){
        if(packed&&kind==='overall-preview'&&value?.rankedWindow)
          return {...value,_overallWindowPackage:read.packageInfo()};
        return kind==='recording'&&(value?.playbackPending===true||value?.verifiedState===0)?null:value;
      }
    }
  };
  function selectedRead(task,signal){
    if(signal?.aborted)return Promise.resolve(null);
    if(!signal)return Promise.resolve().then(task);
    return new Promise(resolve=>{
      let settled=false;
      const finish=value=>{if(settled)return;settled=true;signal.removeEventListener('abort',aborted);resolve(value);};
      const aborted=()=>finish(null);signal.addEventListener('abort',aborted,{once:true});
      Promise.resolve().then(()=>settled?null:task()).then(finish,()=>finish(null));
      if(signal.aborted)aborted();
    });
  }
  function trackWindowValue(metadata,entries,offset){
    const {entries:ignored,bounds,count,pageNumber,previewSize,pageBounds,kind,complete,...rest}=metadata;
    const end=offset+entries.length,hasMore=end<metadata.publishedEntries;
    return {...rest,kind:'track-window',offset,count:entries.length,entries:entries.map(row=>({...row})),
      complete:metadata.sourceComplete&&offset===0&&entries.length===metadata.totalEntries,
      hasMore,nextOffset:hasMore?end:null};
  }
  // Explicit partial-board contract. Full-board consumers still use read('track')
  // and receive every page; cancellation only detaches this selection's waiter.
  read.trackWindow=async(id,{offset=0,limit=15,signal}={})=>{
    if(!/^[a-f0-9]{64}$/.test(id)||!Number.isSafeInteger(offset)||offset<0||offset>10000||
      !Number.isSafeInteger(limit)||limit<1||limit>100||signal&&
      (typeof signal.aborted!=='boolean'||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function'))return null;
    const epoch=generation,pageNumber=Math.floor(offset/100)+1;
    const pagePath=`track-pages/${id}/${pageNumber}.json`,cachedPage=saved.get(pagePath);
    const cachedPreview=saved.get(`track-previews/${id}.json`);
    if(cachedPreview&&(packed||now()-cachedPreview.checkedAt<600000)&&offset+limit<=cachedPreview.value.entries.length){
      const preview=await selectedRead(()=>readAtGeneration('track-preview',id,'',epoch),signal);
      return preview&&epoch===generation&&!signal?.aborted?trackWindowValue(preview,preview.entries.slice(offset,offset+limit),offset):null;
    }
    // A native first page asks for 20 rows, not the 15-row practice preview.
    // Page 1 is self-describing, so do not serialize preview/manifest fetches.
    if(Math.floor((offset+limit-1)/100)===pageNumber-1&&(limit>15||offset>=15||cachedPage)){
      const page=await selectedRead(()=>readAtGeneration('track-page',id,pageNumber,epoch),signal);
      if(epoch!==generation||signal?.aborted)return null;
      if(page)return trackWindowValue(page,page.entries.slice(offset-page.offset,offset-page.offset+limit),offset);
    }
    const preview=await selectedRead(()=>readAtGeneration('track-preview',id,'',epoch),signal);
    if(!preview||epoch!==generation||signal?.aborted)return null;
    if(offset>=preview.publishedEntries)return trackWindowValue(preview,[],offset);
    const end=Math.min(offset+limit,preview.publishedEntries);
    if(end<=preview.entries.length)return trackWindowValue(preview,preview.entries.slice(offset,end),offset);
    const first=Math.floor(offset/100),last=Math.floor((end-1)/100);
    const pages=await selectedRead(()=>Promise.all(Array.from({length:last-first+1},(_,index)=>
      readAtGeneration('track-page',id,first+index+1,epoch))),signal);
    if(!pages||epoch!==generation||signal?.aborted)return null;
    const entries=[];
    for(const [index,page]of pages.entries()){
      const bound=preview.pageBounds[first+index];
      if(!page||['publishedEntries','totalEntries','totalEntriesExact','sourceComplete','ranksExact','pageSize','pageCount',
        'capturedAt','updatedAt','revision','sourceRevision','algorithmVersion','schemaVersion'].some(key=>page[key]!==preview[key])||
        Object.entries(bound).some(([key,value])=>page.bounds[key]!==value))return null;
      entries.push(...page.entries);
    }
    return trackWindowValue(preview,entries.slice(offset-first*100,end-first*100),offset);
  };
  // Ranked pages are explicit, never a substitute for a globally filtered/full board.
  read.overallWindow=async({page=1,signal}={})=>{
    if(!packed||!Number.isSafeInteger(page)||page<1||signal&&
      (typeof signal.aborted!=='boolean'||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function'))return null;
    const epoch=generation,offset=(page-1)*15;
    if(!Number.isSafeInteger(offset))return null;
    const preview=await selectedRead(()=>readAtGeneration('overall-preview','','',epoch),signal);
    if(!preview?.rankedWindow||epoch!==generation||signal?.aborted)return null;
    const total=preview.rankedWindow.count;
    if(offset>=total)return null;
    const end=Math.min(offset+15,total);
    const result=entries=>({kind:'overall-window',page,offset,count:entries.length,entries,totalEntries:total,
      totalEntriesExact:true,hasMore:end<total,sourceRevision:preview.sourceRevision,updatedAt:preview.updatedAt});
    if(page===1)return result(preview.entries);
    const first=Math.floor(offset/100),last=Math.floor((end-1)/100);
    const pages=await selectedRead(()=>Promise.all(Array.from({length:last-first+1},(_,index)=>
      readAtGeneration('overall-page',String(first+index+1),'',epoch))),signal);
    if(!pages||epoch!==generation||signal?.aborted)return null;
    const rows=[];
    for(const [i,slice] of pages.entries()){
      const bound=preview.pageBounds[first+i];
      if(!slice||preview[verifiedPinnedOverall]&&!slice[verifiedPinnedOverall]||['publishedEntries','totalEntries','totalEntriesExact','sourceComplete','ranksExact','pageSize','pageCount',
        'pagingVersion','capturedAt','updatedAt','revision','sourceRevision','algorithmVersion','schemaVersion'].some(key=>slice[key]!==preview[key])||
        Object.entries(bound).some(([key,value])=>slice.bounds[key]!==value))return null;
      rows.push(...slice.entries);
    }
    const entries=rows.slice(offset-first*100,end-first*100);
    const ids=entries.map(row=>row.userId||row.accountId);
    if(entries.length!==end-offset||new Set(ids).size!==ids.length||ids.some(id=>!/^[a-f0-9]{64}$/.test(id||''))||
      entries.some((row,i)=>row.rank<1||row.provisional===true||!Number.isSafeInteger(row.raceCount)||row.raceCount<3||
        !Number.isFinite(row.score)||row.score<1||i>0&&row.rank<entries[i-1].rank))return null;
    return result(entries);
  };

  read.overallExactRank=async(rank,{maxMatches=15}={})=>{
    if(!packed||!Number.isSafeInteger(rank)||rank<1||!Number.isSafeInteger(maxMatches)||maxMatches<1||maxMatches>15)return null;
    const epoch=generation,current=()=>epoch===generation;
    try{
      const preview=await readAtGeneration('overall-preview','','',epoch);
      if(!current()||!preview?.[verifiedPinnedOverall])return null;
      const {lookupPublishedOverallRank}=await import('./overall-exact-rank-lookup.mjs?v=436');
      if(!current())return null;
      return await lookupPublishedOverallRank({rank,preview,isCurrent:current,maxMatches,readPage:async page=>{
        if(!current())return null;
        const slice=await readAtGeneration('overall-page',String(page),'',epoch);
        return current()&&slice?.[verifiedPinnedOverall]?slice:null;
      }});
    }catch{return null;}
  };
  read.refresh=()=>recoverCurrentGeneration({manual:true});
  function reportPlaybackFailure(error){
    try{
      const message=String(error?.message||'');
      const code=/work limit/i.test(message)?'REPLAY_BUDGET':/hash|integrity/i.test(message)?'REPLAY_INTEGRITY':/identity|binding|changed/i.test(message)?'REPLAY_BINDING':/engine|worker|capability|attestation|asset/i.test(message)?'REPLAY_ENGINE':/eligible|pending/i.test(message)?'REPLAY_STATUS':/structure|encoding|deflate|malformed|decode/i.test(message)?'REPLAY_FORMAT':'REPLAY_UNAVAILABLE';
      onPlaybackFailure?.({code});
    }catch{}
  }
  read.recordingPlayback=async(entry,{allowPending=false}={})=>{
    const epoch=generation;
    const row=await readAtGeneration('recording',entry?.uploadId,'',epoch);
    if(epoch!==generation)return null;
    const prepare=prepareRecording||preparePublicRecordingPlayback;
    let failure=null;
    if(row)try{
      const result=await prepare(row,entry,{allowPending});return epoch===generation?result:null;
    }catch(error){
      if(epoch!==generation)return null;
      if(error?.message!=='Public recording binding mismatch'){reportPlaybackFailure(error);return null;}
      failure=error;
    }
    const state=normalEventRecordingState(entry);
    if(state===null||state===0&&!allowPending){reportPlaybackFailure(failure);return null;}
    const manifest=await readAtGeneration('manifest','','',epoch);
    if(epoch!==generation)return null;
    // Only exact local metadata can nominate aliases; never discover them via cloud reads.
    const candidates=[];
    for(const [lane,kind] of [['eventReplays','event-replay'],['eventPlaybacks','event-playback']]){
      const records=manifest?.[lane];if(!records||typeof records!=='object'||Array.isArray(records))continue;
      for(const [path,record] of Object.entries(records)){
        if(!eventRecordingCandidateMatches(record,entry)||!/^[A-Za-z0-9_-]{1,64}$/.test(record.periodId||''))continue;
        const id=kind==='event-replay'?entry.accountId:record.runId;
        if(!/^[a-f0-9]{64}$/.test(id||'')||path!==record.path||path!==`${kind==='event-replay'?'event-replays':'event-playbacks'}/${record.periodId}/${id}.json`)continue;
        candidates.push({kind,id,record});if(candidates.length===4)break;
      }
      if(candidates.length===4)break;
    }
    for(const {kind,id,record} of candidates){
      const payload=await readAtGeneration(kind,record.periodId,id,epoch);
      if(epoch!==generation)return null;
      if(payload?.periodId!==record.periodId||kind==='event-playback'&&payload?.runId!==record.runId)continue;
      const alias=eventRecordingToNormal(payload,entry);if(!alias)continue;
      try{
        const result=await prepare(alias,entry,{allowPending});if(epoch!==generation)return null;
        return result;
      }catch(error){if(epoch!==generation)return null;failure=error;}
    }
    if(epoch===generation)reportPlaybackFailure(failure);
    return null;
  };
  let certifiedScope=null,firstPages=null;
  const packageCurrent=scope=>Boolean(scope&&packed&&scope.epoch===generation&&scope.baseUrl===packageBase.href);
  async function boundWindowAsset(logical,scope,expected){
    if(!packageCurrent(scope)||!/^[a-f0-9]{64}$/.test(expected||''))return null;
    const body=await packedText(logical,scope.epoch,{expected});
    if(body===null||!packageCurrent(scope))return null;
    return JSON.parse(body);
  }
  async function boundWindowProfile(id,scope){
    if(!packageCurrent(scope))return null;
    const cached=scope.profiles.get(id);
    if(cached)return cached;
    const task=(async()=>{
      const logical='profile-results/'+id+'.json';
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(logical)));
      const bucket=digest[0].toString(16).padStart(2,'0'),expected=scope.finishLookup
        ?Array.from(scope.finishLookup.slice(digest[0]*32,digest[0]*32+32),c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('')
        :(scope.first20?.lookupSha256??scope.g99.g99WindowPin.shardDigests)[digest[0]];
      if(!packageCurrent(scope)||!/^[a-f0-9]{64}$/.test(expected||''))return null;
      const url=new URL('lookup-shards/'+bucket+'.json',scope.baseUrl);
      const response=await fetchSnapshot(url,{credentials:'omit',cache:'force-cache',redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!response.ok||!packageCurrent(scope)||response.url&&response.url!==url.href)return null;
      const payload=new Uint8Array(await responseBody(response,'arrayBuffer'));
      if(payload.length>256*1024)return null;
      const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',payload)),b=>b.toString(16).padStart(2,'0')).join('');
      if(actual!==expected||!packageCurrent(scope))return null;
      const raw=JSON.parse(new TextDecoder().decode(payload));
      if(raw.generation!==(scope.finishLookup?103:scope.first20?101:99)||raw.bucket!==bucket||raw.compactIndexVersion!==2)return null;
      if(scope.finishLookup&&raw.files&&!Object.hasOwn(raw.files,logical))return absentFinishProfile;
      const row=raw.files?.[logical];
      if(!Array.isArray(row)||row.length!==2||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>2*1024*1024||
        !/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(row[0]||''))return null;
      const sha256=Array.from(atob(row[0].replace(/-/g,'+').replace(/_/g,'/')+'='),b=>b.charCodeAt(0).toString(16).padStart(2,'0')).join('');
      if(!packageCurrent(scope))return null;
      const body=await packedText(logical,scope.epoch,{trustedRecord:{path:sha256+'.bin',sha256,decodedBytes:row[1]},expected:sha256});
      return body===null||!packageCurrent(scope)?null:JSON.parse(body);
    })().catch(()=>null);
    scope.profiles.set(id,task);
    while(scope.profiles.size>8)scope.profiles.delete(scope.profiles.keys().next().value);
    task.then(value=>{if(!value&&scope.profiles.get(id)===task)scope.profiles.delete(id);});
    return task;
  }
  // Only a fully audited generation may prove an absent own row. A missing
  // response is not a negative result. The pins cover every profile shard,
  // page and manifest; no unverified or partial board enters this path.
  const absentFinishProfile=Symbol('no profile results');
  let finishScope;
  async function finishField(){
    const epoch=generation,baseUrl=packageBase.href;
    if(!packed||read.packageInfo().generation!==103)return null;
    if(packageCurrent(finishScope))return finishScope;
    const pack=await loadPackageIndex(true);
    if(!pack?.binding||epoch!==generation||pack.generation!==epoch||pack.base.href!==baseUrl||pack.index.generation!==103)return null;
    const binding=pack.binding;
    if(!binding.digest){
      binding.digest=crypto.subtle.digest('SHA-256',new TextEncoder().encode(binding.text))
        .then(bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''));
      binding.text=null;
    }
    if(!G103_FINISH_PIN.bootstrap.includes(await binding.digest)||epoch!==generation)return null;
    if(!packageCurrent(finishScope)){
      finishScope={epoch,baseUrl,files:pack.index.files,finishLookup:atob(G103_FINISH_PIN.lookups),profiles:new Map(),blocks:new Map()};
    }
    return finishScope;
  }
  function finishBlock(scope,key){
    if(!packageCurrent(scope))return null;
    if(scope.blocks.has(key))return scope.blocks.get(key);
    const trustedRecord=scope.files[key];
    if(!trustedRecord)return null;
    const task=packedTextAtCurrent(key,scope.epoch,{trustedRecord}).then(text=>text&&packageCurrent(scope)?JSON.parse(text):null).catch(()=>null);
    scope.blocks.set(key,task);
    while(scope.blocks.size>8)scope.blocks.delete(scope.blocks.keys().next().value);
    task.then(value=>{if(!value&&scope.blocks.get(key)===task)scope.blocks.delete(key);});
    return task;
  }
  async function finishWindow({trackId,accountId,offset,limit,onlyVerified,signal}){
    const validId=id=>/^[a-f0-9]{64}$/.test(id);
    if(onlyVerified!==false||!validId(trackId)||!validId(accountId)||signal?.aborted||
      !Number.isSafeInteger(offset)||offset<0||offset>10000||!Number.isSafeInteger(limit)||limit<1||limit>100)return null;
    const scope=await finishField();
    if(!scope||signal?.aborted||!packageCurrent(scope))return null;
    const [manifest,profile]=await Promise.all([
      finishBlock(scope,'track-manifests/'+trackId+'.json'),boundWindowProfile(accountId,scope)
    ]);
    if(!profile||!manifest||signal?.aborted||!packageCurrent(scope))return null;
    validatePageManifest(manifest,'track-manifest',trackId);
    const total=manifest.totalEntries;
    if(!manifest.sourceComplete||!manifest.ranksExact||!manifest.totalEntriesExact||!total||total>10000||offset>=total)return null;
    let own=null;
    if(profile!==absentFinishProfile){
      if(profile.accountId!==accountId||!Array.isArray(profile.results))return null;
      const matches=profile.results.filter(r=>r.trackId===trackId);
      if(matches.length>1)return null;
      if(matches.length){
        const r=matches[0];
        if(!r.complete||r.position!==r.rank||r.fieldSize!==total||!Number.isSafeInteger(r.rank)||r.rank<1||r.rank>total)return null;
        own={position:r.rank,frames:r.frames,id:r.uploadId};
      }
    }
    const end=Math.min(total,offset+limit),start=Math.floor(offset/100),last=Math.floor((end-1)/100);
    const bounds=manifest.pageBounds.slice(start,last+1);
    const pages=await Promise.all(bounds.map(b=>finishBlock(scope,b.path)));
    if(!packageCurrent(scope)||signal?.aborted)return null;
    for(const [i,page] of pages.entries()){
      const bound=bounds[i];
      if(!page||!page.sourceComplete||!page.ranksExact||page.totalEntries!==total||page.trackId!==trackId||
        page.entries[0]?.timeMs!==bound.minTimeMs||page.entries.at(-1)?.timeMs!==bound.maxTimeMs)return null;
      validateTrackSlice(page,'track-page',trackId,bound.pageNumber);
    }
    const rows=pages.flatMap(p=>p.entries).slice(offset-start*100,end-start*100);
    return {total,own,rows:structuredClone(rows),manifest:structuredClone(manifest),package:{baseUrl:scope.baseUrl,epoch:scope.epoch}};
  }


  let nativeWindowReader;
  function getNativeWindowReader(){
    if(!nativeWindowReader){
      const pending=import('./official-track-window-runtime.mjs?v=dbd3b058384d40c7').then(({createCertifiedOwnProfileReader,createCertifiedTrackWindowReader,createFirstPages101})=>{
  const certifiedOwn=createCertifiedOwnProfileReader({packageCurrent,
    readMembershipBytes:async scope=>{
      if(scope.first20)return new TextEncoder().encode(JSON.stringify(scope.first20.membership));
      if(scope.g99)return new TextEncoder().encode(JSON.stringify(scope.g99.g99ProfileMembership));
      const text=await packedText('native-profile-membership.json',scope.epoch);
      return text===null?null:new TextEncoder().encode(text);
    },
    readPresentProfile:async(id,scope)=>scope.g99||scope.first20
      ?boundWindowProfile(id,scope)
      :readAtGeneration('profile-results',id,'',scope.epoch)
  });
  return createCertifiedTrackWindowReader({
    getPackage:async track=>{
      if(!packed)return null;
      const gen101=/\/public-snapshots101\/$/.test(packageBase.pathname);
      if(gen101){
        firstPages??=createFirstPages101(fetchImpl,now);
        if(!firstPages.supports(track))return null;
      }
      if(packageCurrent(certifiedScope))return certifiedScope;
      const epoch=generation,baseUrl=packageBase.href;
      let g99=null;
      if(/\/public-snapshots99\/$/.test(packageBase.pathname)){
        if(!officialG99Roots.has(baseUrl))return null;
        g99=await import('./g99-official-window-pin.mjs?v=436');
        if(g99.g99WindowPin?.generation!==99||g99.g99WindowPin.sourceIndex!==G99_OVERALL_PIN.indexHash)return null;
      }
      let first20=null,windowIndex=null;
      if(gen101){
        const store=firstPages;
        const [proof,pack]=await Promise.all([store.directory(),loadPackageIndex(true)]);
        if(epoch!==generation||store!==firstPages||proof?.indexPin!==G101_OVERALL_PIN.indexHash||
          pack?.base.href!==baseUrl||pack.generation!==epoch||!pack.binding)return null;
        const binding=pack.binding;
        if(!binding.digest){
          binding.digest=crypto.subtle.digest('SHA-256',new TextEncoder().encode(binding.text))
            .then(bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''));
          binding.text=null;
        }
        if(await binding.digest!==proof.bootstrapSha256||epoch!==generation)return null;
        first20=proof;
        windowIndex=pack.index.files;
      }
      const scope=Object.freeze({epoch,baseUrl,g99,first20,windowIndex,profiles:new Map(),pages:new Map()});
      if(!packageCurrent(scope))return null;
      certifiedScope=packageCurrent(certifiedScope)?certifiedScope:scope;
      return certifiedScope;
    },packageCurrent,
    async readManifest(track,scope){
      if(scope.first20){
        const pin=scope.first20.tracks[track];
        if(!pin)return null;
        const manifest=await boundWindowAsset('track-manifests/'+track+'.json',scope,pin.manifestHash);
        if(!manifest||manifest.nativeWindow!==undefined)return null;
        validatePageManifest(manifest,'track-manifest',track);
        return {...manifest,nativeWindow:{...pin.nativeWindow,firstSha256:pin.firstSha256}};
      }
      if(!scope.g99)return readAtGeneration('track-manifest',track,'',scope.epoch);
      const pin=scope.g99.g99WindowPin.tracks[track];
      if(!pin)return null;
      const manifest=await boundWindowAsset('track-manifests/'+track+'.json',scope,pin.manifest);
      if(!manifest||manifest.nativeWindow!==undefined)return null;
      validatePageManifest(manifest,'track-manifest',track);
      return {...manifest,nativeWindow:pin.nativeWindow};
    },
    async readPage(track,page,scope){
      if(scope.first20){
        // Never use mutable entries returned by the ordinary board cache as proof.
        const logical='track-pages/'+track+'/'+page+'.json';
        const sha=scope.windowIndex[logical]?.sha256;
        if(!sha||!packageCurrent(scope))return null;
        if(!scope.pages.has(logical)){
          const task=boundWindowAsset(logical,scope,sha).then(data=>{
            if(data)validateTrackSlice(data,'track-page',track,page);
            return data;
          }).catch(()=>null);
          scope.pages.set(logical,task);
          if(scope.pages.size>3)scope.pages.delete(scope.pages.keys().next().value);
          task.then(value=>{if(!value&&scope.pages.get(logical)===task)scope.pages.delete(logical);});
        }
        return scope.pages.get(logical);
      }
      if(!scope.g99)return readAtGeneration('track-page',track,page,scope.epoch);
      const data=await boundWindowAsset('track-pages/'+track+'/'+page+'.json',scope,scope.g99.g99WindowPin.tracks[track]?.pages[page-1]);
      if(data)validateTrackSlice(data,'track-page',track,page);
      return data;
    },
    readFirst(track,scope,expected){
      return packageCurrent(scope)&&scope.first20?.tracks[track]?.firstSha256===expected
        ?firstPages.first(track,expected):null;
    },
    readProfile:certifiedOwn
  });
      }).catch(()=>null);
      nativeWindowReader=pending;
      pending.then(value=>{if(!value&&nativeWindowReader===pending)nativeWindowReader=null;});
    }
    return nativeWindowReader;
  }
  read.certifiedNativeTrackWindow=async request=>{
    if(!packed||request?.signal?.aborted||/\/public-snapshots99\/$/.test(packageBase.pathname)&&!officialG99Roots.has(packageBase.href))return null;
    const epoch=generation;
    if(request?.finishOnly===true&&read.packageInfo().generation===103)return finishWindow(request).catch(()=>null);
    const reader=await getNativeWindowReader();
    return epoch===generation&&reader?reader(request):null;
  };
  // Explicit event visits only. A partial index, 404, null board or cached
  // failure is never negative evidence. Do not use pointer recovery here.
  read.interimEvent=async(period,wanted=()=>true)=>{
    if(!eventPin||!timedWindow(period))return null;
    const epoch=generation,base=packageBase.href,identity={...period};
    const valid=()=>epoch===generation&&base===packageBase.href&&read.packageInfo().generation===103&&
      period.scheduleOnly===true&&period.archived!==true&&period.enabled!==false&&!period.historyOnly&&
      sameWindow(period,identity)&&now()>=identity.startsAt&&now()<identity.endsAt;
    const current=()=>valid()&&wanted();
    try{
      if(!current())return null;
      const full=await loadPackageIndex(false),index=full.index;
      if(!current()||full.generation!==epoch||full.base.href!==base||index.generation!==103||
         index.partial!==undefined&&index.partial!==false||index.fallbackIndex!==undefined||
         !Number.isSafeInteger(index.publishedAt)||index.publishedAt>now()||
         await full.eventDigest!==eventPin||!current())return null;
      const path='events/'+identity.id+'.json',record=index.files[interimKey];
      if(preferBootstrap){
        const pack=await loadPackageIndex(true);
        if(!current()||!pack||pack.generation!==epoch||pack.base.href!==base||
           pack.index.generation!==index.generation||pack.index.publishedAt!==index.publishedAt)return null;
        for(const key of [path,interimKey]){
          const a=pack.index.files[key],b=index.files[key];
          if(a?.sha256!==b?.sha256||a?.decodedBytes!==b?.decodedBytes)return null;
        }
      }
      if(Object.hasOwn(index.files,path)){
        // Never take an index hit alone as a usable board. A broken primary
        // stops this visit instead of downgrading it to a saved projection.
        const primary=index.files[path];
        const body=await packedTextAtCurrent(path,epoch,{trustedRecord:primary,expected:primary.sha256});
        if(!body||!current())return null;
        const board=JSON.parse(body);
        if(board?.id!==identity.id||!board.period||!sameWindow(board.period,identity)||
           board.archived===true||board.period.archived===true||board.period.scheduleOnly===true||
           board.period.enabled===false||!Array.isArray(board.entries)||!Number.isSafeInteger(board.updatedAt)||
           board.updatedAt<0||board.updatedAt>index.publishedAt)return null;
        return Object.freeze({kind:'primary'});
      }
      if(!record||record.decodedBytes>256*1024)return null;
      const text=await packedTextAtCurrent(interimKey,epoch,{trustedRecord:record,expected:record.sha256});
      if(!current()||!text)return null;
      const capture=savedField(text,index,identity);
      if(capture?.scheduledOnly&&identity.entrantLimit===200&&current())return Object.freeze({kind:'scheduled-only',
        assignment:Object.freeze(identity),publishedAt:index.publishedAt,
        current:()=>valid()&&now()>=index.publishedAt});
      if(capture?.nextKodub&&current())return Object.freeze({kind:'next-kodub',
        assignment:Object.freeze(identity),publishedAt:index.publishedAt,
        current:()=>valid()&&now()>=index.publishedAt});
      if(!capture||!current()||period.entrantLimit!==undefined&&
         (!Number.isSafeInteger(period.entrantLimit)||period.entrantLimit<1||capture.entrants>period.entrantLimit))return null;
      const practicePin=Object.freeze({generation:index.generation,indexSha256:eventPin,interimSha256:record.sha256});
      return Object.freeze({kind:'interim',capture,practicePin,current:()=>valid()&&now()>=index.publishedAt});
    }catch{return null;}
  };
  Object.defineProperty(read,'packageInfo',{value:()=>Object.freeze({
    generation:Number(/(?:^|\/)public-snapshots([1-9]\d*)\/$/.exec(packageBase.pathname)?.[1]||0),
    epoch:generation,baseUrl:packageBase.href,shardedCdn:payloadMapping?.metadataBase===packageBase.href
  }),writable:false,configurable:false});
  return read;
}
