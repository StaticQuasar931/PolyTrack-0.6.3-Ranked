import {createHash} from 'node:crypto';

const prefix='projects/polytrack-052/databases/(default)/documents/0.6.2_race_results/';
const identity=/^[0-9a-f]{64}$/;
const demand=(ok,why)=>{if(!ok)throw Error('Ranked additions: '+why);};

function nanos(value){
 const parts=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(value||'');
 const ms=parts&&Date.parse(parts[1]+'Z');
 demand(parts&&Number.isSafeInteger(ms),'invalid timestamp');
 return BigInt(ms)*1000000n+BigInt((parts[2]||'').padEnd(9,'0'));
}

export function checkAdditionsPage({bytes,sha256,cutoff,floor,previous=null,limit,terminal=false,count,seen=new Set()}){
 demand(Number.isSafeInteger(limit)&&limit>0&&limit<=100&&typeof terminal==='boolean','invalid page bound');
 demand(createHash('sha256').update(bytes).digest('hex')===sha256,'page hash mismatch');
 const rows=JSON.parse(Buffer.from(bytes).toString('utf8'));
 const upper=nanos(cutoff),lower=nanos(floor);
 demand(upper>lower&&Array.isArray(rows)&&rows.length>0,'invalid page or cutoff');
 let cursor=previous,previousAt=cursor?nanos(cursor.ingestedAt):null;
 const ids=new Set();
 for(const row of rows){
  demand(!row.error&&!row.skippedResults&&nanos(row.readTime)===upper,'read point or response mismatch');
  if(!row.document)continue;
  const doc=row.document, fields=doc.fields||{},account=fields.accountId?.stringValue,track=fields.trackId?.stringValue,
   name=doc.name,ingestedAt=fields.ingestedAt?.timestampValue,at=nanos(ingestedAt);
  demand(identity.test(account||'')&&identity.test(track||'')&&name===prefix+account+'_'+track,'source identity mismatch');
  demand(at>lower&&at<=upper&&(!cursor||at>previousAt||at===previousAt&&name>cursor.name),'source order or scope mismatch');
  demand(!seen.has(name)&&!ids.has(name),'duplicate document');
  ids.add(name);cursor={name,ingestedAt};previousAt=at;
 }
 demand(count===ids.size&&(terminal?count<limit:count===limit),'unexpected page length');
 for(const id of ids)seen.add(id);
 return {cursor,count,terminal};
}
