import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {CAR_PAINTS,accessoryGeometry,readCarCosmetic,saveCarCosmetic} from './car-cosmetics.mjs';
const id='a'.repeat(64),storage=()=>{const map=new Map();let writes=0;return {getItem:k=>map.get(k)??null,setItem:(k,v)=>{writes++;map.set(k,v);},get writes(){return writes;},map};};
test('accessory saves coalesce and preserve explicit paint across accessory changes',()=>{const s=storage();assert.equal(saveCarCosmetic(s,id,'fin'),true);assert.equal(saveCarCosmetic(s,id,'fin'),true);assert.equal(s.writes,1);assert.equal(saveCarCosmetic(s,id,'fin',CAR_PAINTS[0].colors,100),true);saveCarCosmetic(s,id,'beacon');assert.deepEqual(readCarCosmetic(s,id),{accessory:'beacon',paintColors:CAR_PAINTS[0].colors,paintSavedAt:100});assert.deepEqual(readCarCosmetic(s,'b'.repeat(64)),{accessory:'none'});});
test('corrupt, cross-account and invalid local car records never overwrite saves',()=>{const s=storage();for(const [account,accessory,paint]of [[id,'unknown'],['bad','fin'],[id,'fin',[-1,1,2,3]],[id,'fin',[1,2,3,0x1000000]]])assert.equal(saveCarCosmetic(s,account,accessory,paint),false);assert.equal(s.writes,0);s.setItem('polytrack-car-cosmetics-v1:'+id,'{"version":9,"accessory":"fin"}');assert.deepEqual(readCarCosmetic(s,id),{accessory:'none'});});
test('accessories have bounded finite visual geometry at every density',()=>{for(const id of ['fin','beacon'])for(const density of ['low','medium','high']){const g=accessoryGeometry(id,density);assert.ok(g.positions instanceof Float32Array);assert.ok(g.triangles<=100);assert.equal(g.positions.length,g.triangles*9);assert.ok([...g.positions].every(Number.isFinite));}});
test('local saved paint wins only over an older source for the same account',()=>{const source=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8'),fn=source.match(/function nativeSavedPaint\(accountId,profile\)\{[\s\S]*?\n  \}/)[0],saved={version:1,accessory:'fin',paintColors:[1,2,3,4],paintSavedAt:100};const pick=vm.runInNewContext('('+fn+')',{readJsonStorage:key=>key==='polytrack-car-cosmetics-v1:'+id?saved:null});assert.deepEqual([...pick(id,{identityUpdatedAt:50,updatedAt:200})],[1,2,3,4]);assert.equal(pick(id,{identityUpdatedAt:100}),null);assert.equal(pick('b'.repeat(64),{}),null);assert.equal(pick(id,{updatedAt:101}),null);saved.paintColors[0]=-1;assert.equal(pick(id,{}),null);});
test('only the reviewed practice, palette reuse and PB hooks differ from the pinned verification engine',()=>{const expected={'main.bundle.js':'7894cfc15c79d3a829f9e8574ae6f04fa6bf78fce0b4dd32d54b6d6338d13f50','604.bundle.js':'030f3b7e8ee93d5d8339cda5a3341b3b07172b0a057cac6112a27b13dfa3f95a'};for(const [name,hash]of Object.entries(expected)){const bytes=fs.readFileSync(new URL('../'+name,import.meta.url));
    if(name==='main.bundle.js'){
      assert.equal(createHash('sha256').update(bytes).digest('hex'),'81b0123b71ddd78ae04228b873ff6644e7030dc490b377be1d3767a64d4fcc8c');
      // Strip only the reviewed timed-entry restart guard. The previous
      // playback consumer and the verifier baseline must both match exactly.
      let consumer = bytes.toString('utf8');
      for (const [hook, original] of [
        ["?eventRace.opponents:[])];if(eventRace.allowRestart)timedRestarts.set(c,eventRace.allowRestart);M=ownGhost?","?eventRace.opponents:[])];M=ownGhost?"],
        ["timedRestarts.has(w)&&timedRestarts.set(this,timedRestarts.get(w)),savedVisits567.has(w)&&savedVisits567.set(this,","savedVisits567.has(w)&&savedVisits567.set(this,"],
        ["const restart567=()=>{const timed=timedRestarts.get(this);if(timed&&!timed())return (0,R.gn)(this,ta,\"m\",ys).call(this);const visit=","const restart567=()=>{const visit="],
        ["const timedRestarts=new WeakMap;const savedVisits567=new WeakMap;","const savedVisits567=new WeakMap;"],
        ["window.__pt062NativeTimedRestart=1;window.__pt062NativeEventLaunchVersion=1;","window.__pt062NativeEventLaunchVersion=1;"]
      ]) {
        assert.equal(consumer.split(hook).length, 2);
        consumer = consumer.replace(hook, () => original);
      }
      assert.equal(createHash('sha256').update(consumer).digest('hex'),'bac4f01d37bfb15d1642fd49c67a026fa8b09e9c9790e3c613b6169eab26880b');
      const consumer566=restorePracticeChanges(consumer,reviewedPractice);
      assert.equal(createHash('sha256').update(consumer566).digest('hex'),'1a763be4e759215477ef05653568102ce4f62b3efa54b42ebbfeae047bd6f2a9');
      // Release 548 added two optional storage hooks. Undo only those exact edits before checking the verifier pin.
      function undoGeometry(original){
        return original.replace('const ptVisualGeometry=new Map();','')
          .replace(/const \{indexed:o,unindexed:r\}=\(function paletteReuse[^]*?\},false\);const c=new M\.eaF\(o,a\);/,
            'const r=vu.pP(i,!0).toNonIndexed();r.computeVertexNormals();const o=vu.ec(r),c=new M.eaF(o,a);');
      }
      let original=undoGeometry(consumer566);
      for(const [before,after] of [
        [
          ",(0,R.gn)(this,Hu,\"f\").setItem(o,JSON.stringify({uploadId:i,tokenHash:t,frames:r.numberOfFrames,recording:a.serialize()}))",
          ";const row={uploadId:i,tokenHash:t,frames:r.numberOfFrames,recording:a.serialize()};(0,R.gn)(this,Hu,\"f\").setItem(o,JSON.stringify(row));try{window.__polytrackNativeCarVisualHooks?.savePbAppearance(o,row,a)}catch{}"
        ],
        [
          "const d=ie.A.deserialize(s.recording);return null==d?null:{uploadId:o,time:h,recording:d}",
          "const d=ie.A.deserialize(s.recording);if(null==d)return null;try{window.__polytrackNativeCarVisualHooks?.loadPbAppearance(r,s,d)}catch{}return{uploadId:o,time:h,recording:d}"
        ]
      ]){
        assert.equal(original.split(after).length,2);
        original=original.replace(after,before);
      }
      assert.equal(createHash('sha256').update(original).digest('hex'),hash);
    }else assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
  }const main=fs.readFileSync(new URL('../main.bundle.js',import.meta.url),'utf8');assert.equal(main.split('.addFinishCallback(').length-1,1);assert.match(main,/notificationAudioEnabled=!0/);const garage=fs.readFileSync(new URL('../604.bundle.js',import.meta.url),'utf8');assert.ok(!/Sn,"f"\)\.setVisible\(/.test(garage));assert.match(garage,/Tn,"f"/);});

// Reverse the exact reviewed native UI and local-practice hooks for this test only.
function restorePracticeChanges(text,steps) {
  for(const {label,at,length,sha256,restore} of steps){
    const span=text.slice(at[0],at[0]+length);
    assert.equal(createHash('sha256').update(span).digest('hex'),sha256,label);
    let next=0;
    for(const offset of at){
      assert.equal(text.indexOf(span,next),offset,label);
      next=offset+length;
    }
    assert.equal(text.indexOf(span,next),-1,label);
    text=text.split(span).join(restore);
  }
  return text;
}
const reviewedPractice=[
  {"label":"personal Watch provenance","at":[1196323],"length":862,"sha256":"f33c2b259991976adda62a7caa3b644825b4bdb141c94f1edb24766a95e9fa68","restore":"const savedVisits567=new WeakMap;"},
  {"label":"brand local review","at":[1549190],"length":142,"sha256":"3198e4bb2ac74a7a549da7ab14d20e3e6767beebb1dc74826783a66772f3e077","restore":"y([{recording:e.recording,carStyle:e.practiceOnly?e.carStyle:t.carStyle,nickname:t.nickname,time:e.time,isSelf:!0}])"},
  {"label":"do not resume local review","at":[1800332],"length":35,"sha256":"872909af2729dd493065dc0620c71be20691eb250194cb63a4c603310daaa2d6","restore":""},
  {"label":"reject local review start","at":[1797978],"length":78,"sha256":"41b50ff6ad21a55ccd6042394f105ccb730301fd84aaed818a2baba44e9a43e0","restore":"if(saved&&(h!=null||saved.track!==i.getId()||!saved.live()))"},
  {"label":"Watch to Race","at":[1800244],"length":219,"sha256":"16d63807e4dc0d2a46eefa4e8c097a2f769a8ecee325c8494bd3ab9b3fc041e6","restore":"((e,t,n,i)=>{if(window.__pt062ResumeEventRace?.("},
  {"label":"Watch visit","at":[1799945],"length":275,"sha256":"64d159eee63afc478fd1659acfd0050d6fe9de7b1dadb9e1cd3b2472a617c256","restore":"X=(e,t,n,i)=>{o.trigger((()=>{I.pS(),$.dispose(),$=new Sg("},
  {"label":"retry validity","at":[1186758],"length":255,"sha256":"2c3ee8a1ee739099ff9b6200a0a243400b2c54533923867d164692ae3e05e791","restore":"Ss=function(){if(!I.Xx()&&!(0,R.gn)(this,ss,\"f\")){let e;"},
  {"label":"two retry sites","at":[1187061,1187079],"length":12,"sha256":"1c1dc83acdc08ec14d66ce0133010863c0a4dde463cc033535e604932b4ae759","restore":"(0,R.gn)(this,ta,\"m\",Ts).call(this),(0,R.gn)(this,ta,\"m\",Ms).call(this)"},
  {"label":"unsaved display","at":[1112299],"length":195,"sha256":"c474cde99710e5d08ff9b5f726d1150401560dc9619a35fa9dd727eed42f9747","restore":"u.textContent=He.A.formatTimeString(r),null==a)c.classList.remove(\"hidden\")"},
  {"label":"unsaved outcome","at":[1191547],"length":91,"sha256":"9c4bb8432e77c2a2dcbcbda40e659a51cad2ee889c9505b3c6ef7a9af8a76d47","restore":"t,s?.time??null,\"personal-best\",l,a),\"f\");else switch"},
  {"label":"finish branch","at":[1188691],"length":263,"sha256":"6ea4936a1ab98c3a5f97a3b8f4b70d6f16b4019d7f791400847163af78f8659b","restore":"const s=(0,R.gn)(this,cs,\"f\");if(null==(0,R.gn)(this,cs,\"f\")||t.lessThan((0,R.gn)(this,cs,\"f\").time))"},
  {"label":"practice car marker","at":[1187965],"length":142,"sha256":"5878e2c88c401b3063ee5c0dfe33667cbb03de2c94eba6476846b0713c655199","restore":"return s.notificationAudioEnabled=!0,s.addResetCallback"},
  {"label":"roster identity","at":[1203767],"length":112,"sha256":"90fe3f37f1ff2826aa2b7a31bb836bc94aac76457a2e6c051548f72b40171b9c","restore":"this,Ya,w.map((e=>({car:null,carId:null,"},
  {"label":"exit and Watch","at":[1799079],"length":94,"sha256":"10ed525b87ff1623b03f0012ed0784823b445110d361d9a1c1343a16fd4ed9a6","restore":"(()=>{K(null==h,null)}),X,f,((e,t,n,i)=>"},
  {"label":"ordinary save flag","at":[1798909],"length":43,"sha256":"4b71ab50263dd7512e968970701b7893fcf8c34e06fafb4871ee2fa40371a1c1","restore":"x,t,i,a,c,M,h,!0,u,(e=>{let t;switch(e)"},
  {"label":"local line","at":[1798537],"length":123,"sha256":"e681ca43d0df894991b31261fd3b4c0cb438b3a67ab7cd97a0aa07a887dc25c1","restore":"if(eventRace){const ownGhost=eventRace.ownGhost"},
  {"label":"launch visit","at":[1797259],"length":316,"sha256":"ba521096c3ed7bc88d798834f13d82eb109f642214dc2ec7c03536e2f85689c5","restore":"J=(t,i,a,c,h,u)=>{o.trigger((()=>I.RN(\"start-game\").finally((()=>{let o,f,eventRace;try{eventRace=window.__pt062PrepareEventRace?.(i.getId(),h)"},
  {"label":"practice mount","at":[1547654],"length":279,"sha256":"82e8606f5642a0b6fb422055b4ad85e52e741dfe6c861bdb1478da1c114d9a33","restore":".__pt062EventWatch={version:1,trackId:u,"},
  {"label":"manual local watch","at":[1548306],"length":157,"sha256":"f625f4528ce845c1233d604d33e087f53774a63faedc8e55b63d9c84751ce1aa","restore":"const e=r.getRecord(i.profileSlot,u);if(null!=e){const t=i.getCurrentUserProfile();y([{recording:e.recording,carStyle:t.carStyle,"},
  {"label":"watch availability","at":[1542576],"length":74,"sha256":"853a4774cc19c3cab79a92a3f8c0e875d5190f5e737fa74c43a088c2c6ad6aae","restore":"null==(0,R.gn)(this,dl,\"f\").getRecord((0,R.gn)(this,ul,\"f\").profileSlot,"},
  {"label":"practice equality","at":[1543548],"length":79,"sha256":"9e5b2e6690307b2c0229614bd3c72bab70f1ca60b708aba3df7c9fd2dcfaab57","restore":"null!=b&&!e.time.lessOrEqual(b.time)?"},
  {"label":"personal display","at":[1543360],"length":39,"sha256":"25ccbed207d97e3283331feb2793a8e4be0a4dd61c68b0e6ee9ec45aa006562a","restore":"const b=r.getRecord(i.profileSlot,u);"},
  {"label":"local helpers","at":[1195835],"length":5672,"sha256":"e471f53513e5f99e0a23c9b33694355026e6e3456733ba51791e51991c685878","restore":"const Is=class{constructor("}
];
