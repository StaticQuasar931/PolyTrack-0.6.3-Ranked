import assert from 'node:assert/strict';
import fs from 'node:fs';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {createGzip} from 'node:zlib';

// Keep independent regular-file entries and original bytes, including their
// individual headers. Close copies let gzip compress repeated small blobs.
const [input,output]=process.argv.slice(2);
assert.ok(input&&output);
const opened=fs.openSync(input,'r');
try{
 const size=fs.fstatSync(opened).size, block=512, window=Buffer.allocUnsafe(16*1024*1024);
 const files=[], directories=[], globals=[];
 let start=-1,end=-1,p=0,extension=null,duplicatePaths=0;
 const parseSize=b=>{const s=b.toString('ascii',124,136).replace(/\0.*$/,'').trim();assert.match(s,/^[0-7]+$/);return parseInt(s,8);};
 const names=new Set(),groups=new Map();
 const text=(b,start,end)=>b.toString('utf8',start,end).replace(/\0.*$/,'');
 while(p+block<=size){
  if(p<start||p+block>end){start=p;end=p+fs.readSync(opened,window,0,window.length,p);}
  const b=window.subarray(p-start,p-start+block);
  if(!b.some(x=>x))break;
  assert.equal(text(b,257,263),'ustar');
  const type=String.fromCharCode(b[156]||48),body=parseSize(b),length=block+Math.ceil(body/block)*block;
  assert.ok(p+length<=size);
  const short=text(b,0,100),prefix=text(b,345,500),name=(prefix?prefix+'/':'')+short;
  assert.ok(name&&!name.startsWith('/')&&!name.split('/').includes('..'),'Unsafe Pages entry');
  if(type==='g'){
   assert.equal(p,0);assert.equal(extension,null);assert.ok(body<2048);
   const bodyBuffer=Buffer.alloc(body);assert.equal(fs.readSync(opened,bodyBuffer,0,body,p+block),body);
   assert.match(bodyBuffer.toString(),/^\d+ comment=[a-f0-9]{40}\n$/);
   globals.push([p,length]);
  }else if(type==='x'){
   assert.equal(extension,null);assert.ok(body<=16384);
   extension={offset:p,length};
  }else{
   assert.ok(type==='0'||type==='5','Pages archive cannot contain hard links, symlinks or devices');
   const item=[extension?.offset??p,length+(extension?.length??0)];
   if(!extension){assert.ok(!names.has(name),'Duplicate path');names.add(name);}
   const key=type==='0'&&!extension&&/^public-snapshots\d+\/([a-f0-9]{64})\.bin$/.exec(name)?.[1];
   if(key){const group=groups.get(key)??[];if(group.length){assert.equal(group[0][1],item[1]);duplicatePaths++;}group.push(item);groups.set(key,group);}
   else (type==='5'?directories:files).push(item);
   extension=null;
  }
  p+=length;
 }
 assert.equal(extension,null);assert.ok(size-p>=1024 && size-p<32*1024);
 const ordered=[...globals,...directories,...files,...[...groups.values()].flat()];
 assert.equal(ordered.reduce((sum,item)=>sum+item[1],0),p);
 const read=(offset,length)=>{
  const data=Buffer.allocUnsafe(length);
  assert.equal(fs.readSync(opened,data,0,length,offset),length,'Archive length changed');
  return data;
 };
 const generated=async function*(){
  let buf=Buffer.allocUnsafe(1024*1024),at=0;
  for(const [offset,length] of ordered){
   if(length>buf.length){if(at){yield buf.subarray(0,at);buf=Buffer.allocUnsafe(buf.length);at=0;}yield read(offset,length);continue;}
   if(at+length>buf.length){yield buf.subarray(0,at);buf=Buffer.allocUnsafe(buf.length);at=0;}
   assert.equal(fs.readSync(opened,buf,at,length,offset),length);
   at+=length;
  }
  if(at)yield buf.subarray(0,at);
  yield read(p,size-p);
 };
 console.log(JSON.stringify({tarBytes:size,archivedEntries:ordered.length,duplicatePaths,unchangedPaths:true}));
 const target=fs.createWriteStream(output,{flags:'wx'});
 await pipeline(Readable.from(generated()),createGzip({level:6}),target);
 if(!target.closed)await once(target,'close');
 console.log(JSON.stringify({tarBytes:size,compressedBytes:fs.statSync(output).size,preservedEntries:ordered.length}));
}finally{fs.closeSync(opened);}
