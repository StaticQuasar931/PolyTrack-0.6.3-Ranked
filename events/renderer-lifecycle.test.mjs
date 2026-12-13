import test from 'node:test';
import assert from 'node:assert/strict';
import {observeEventCar,handleEventCarIntersections,retryDeferredEventCarRenders} from './client.mjs';

test('event car observer defers bounded overflow and retries after queue space opens',()=>{
  const observed=new Set(),unobserved=new Set(),board={contains:row=>row.connected};
  const rows=Array.from({length:15},(_,index)=>({connected:true,isConnected:true,index}));
  const view={board,carStyles:new WeakMap(rows.map(row=>[row,'style-'+row.index])),deferredCarRows:new Set(),
    carObserver:{observe(row){observed.add(row);},unobserve(row){observed.delete(row);unobserved.add(row);}}};
  rows.forEach(row=>observed.add(row));
  let slots=12;const rendered=[];
  const render=(row,style)=>{if(!slots)return false;slots--;rendered.push(style);return true;};
  handleEventCarIntersections(view,rows.map(target=>({target,isIntersecting:true})),render);
  assert.equal(rendered.length,12);
  assert.equal(view.deferredCarRows.size,3);
  assert.equal(observed.size,15,'admitted rows stay observed until rendering completes');

  slots=1;retryDeferredEventCarRenders(view,render);
  assert.equal(view.deferredCarRows.size,2);
  assert.equal(rendered.length,13);

  const removed=[...view.deferredCarRows][0];removed.connected=false;removed.isConnected=false;
  retryDeferredEventCarRenders(view,render);
  assert.equal(view.deferredCarRows.has(removed),false);
  assert.equal(unobserved.has(removed),true);

  slots=1;retryDeferredEventCarRenders(view,render);
  assert.equal(view.deferredCarRows.size,0);
  const reopened={connected:true,isConnected:true,index:'reopened'};
  view.board.contains=row=>row.connected;
  view.carStyles.set(reopened,'reopened-style');view.carObserver.observe(reopened);slots=1;
  handleEventCarIntersections(view,[{target:reopened,isIntersecting:true}],render);
  assert.equal(rendered.at(-1),'reopened-style');
  assert.equal(view.deferredCarRows.has(reopened),false);
});

test('deferred hidden event rows wait for visibility instead of cycling the render queue',()=>{
  let visible=false,calls=0,observes=0,unobserves=0;
  const row={connected:true,isConnected:true,getClientRects:()=>visible?[{}]:[]};
  const view={board:{contains:target=>target.connected},carStyles:new WeakMap([[row,'hidden-style']]),deferredCarRows:new Set([row]),carObserver:{observe(){observes++;},unobserve(){unobserves++;}}};
  const render=()=>{calls++;return true;};
  retryDeferredEventCarRenders(view,render);
  retryDeferredEventCarRenders(view,render);
  assert.equal(calls,0);
  assert.equal(view.deferredCarRows.has(row),true);
  assert.equal(observes,1,'hidden deferred row is reobserved once, not on every drain');
  assert.equal(unobserves,1);
  handleEventCarIntersections(view,[{target:row,isIntersecting:false}],render);
  assert.equal(view.deferredCarRows.has(row),true,'non-intersecting updates must not drop deferred work');
  visible=true;handleEventCarIntersections(view,[{target:row,isIntersecting:true}],render);
  assert.equal(calls,1);
  assert.equal(view.deferredCarRows.has(row),false);
});

test('saved page 3 retries every visible car after a fast jump from a full queue',()=>{
  for(const observer of [true,false]){
    const active=new Set(),observed=new Set(),rendered=[];
    const view={board:{contains:button=>active.has(button)},carStyles:new WeakMap(),deferredCarRows:new Set(),
      carObserver:observer?{observe:button=>observed.add(button),unobserve:button=>observed.delete(button)}:null};
    let free=12;
    const render=(button,style)=>{
      assert.equal(style,'style-'+button.position);
      if(!free)return false;
      free--;rendered.push(button.position);return true;
    };
    const open=(start,size)=>{
      const rows=Array.from({length:size},(_,n)=>({position:start+n,isConnected:true}));
      for(const button of rows){
        active.add(button);
        observeEventCar(view,button,'style-'+button.position,render);
      }
      if(observer){
        assert(rows.every(button=>observed.has(button)));
        handleEventCarIntersections(view,rows.map(target=>({target,isIntersecting:true})),render);
      }
      return rows;
    };
    const first=open(1,20);
    assert.equal(free,0);
    for(const row of first){row.isConnected=false;active.delete(row);}
    const last=open(41,4);
    assert(last.every(button=>view.deferredCarRows.has(button)));
    free=4;
    retryDeferredEventCarRenders(view,render);
    retryDeferredEventCarRenders(view,render);
    assert.deepEqual(rendered.slice(12),[41,42,43,44]);
    assert.equal(view.deferredCarRows.size,0);
  }
});
