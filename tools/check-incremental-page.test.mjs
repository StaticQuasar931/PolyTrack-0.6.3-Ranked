import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {checkAdditionsPage} from './check-incremental-page.mjs';
const cutoff='2026-12-05T09:20:53.800410Z',floor='2026-11-29T10:21:22.901198Z';
const same='2026-11-29T10:21:22.901199Z';
const doc=(id,at=same)=>({readTime:cutoff,document:{name:'projects/polytrack-052/databases/(default)/documents/0.6.2_race_results/'+id.repeat(64)+'_'+'f'.repeat(64),
 fields:{accountId:{stringValue:id.repeat(64)},trackId:{stringValue:'f'.repeat(64)},ingestedAt:{timestampValue:at}}}});
function page(rows,more={}){
 const bytes=Buffer.from(JSON.stringify(rows)),sha256=createHash('sha256').update(bytes).digest('hex');
 return checkAdditionsPage({bytes,sha256,cutoff,floor,limit:2,count:rows.filter(r=>r.document).length,...more});
}
test('exact timestamp and document ordering survive a page boundary',()=>{
 const seen=new Set();
 const first=page([doc('a'),doc('b')],{seen});
 const last=page([doc('c')],{seen,previous:first.cursor,terminal:true});
 assert.equal(last.count,1);assert.equal(seen.size,3);
});
test('wrong hash, cutoff, out of order, overlap and short middle page are rejected',()=>{
 assert.throws(()=>page([doc('a'),doc('b')],{sha256:'0'.repeat(64)}),/hash/);
 assert.throws(()=>page([{...doc('a'),readTime:floor},doc('b')]),/read point/);
 assert.throws(()=>page([doc('b'),doc('a')]),/order/);
 assert.throws(()=>page([doc('a'),doc('b')],{seen:new Set([doc('b').document.name])}),/duplicate/);
 assert.throws(()=>page([doc('a')]),/page length/);
});
test('empty terminal page keeps the last checkpoint cursor',()=>{
 const {cursor}=page([doc('a'),doc('b')]);
 assert.deepEqual(page([{readTime:cutoff}],{previous:cursor,terminal:true}).cursor,cursor);
});
