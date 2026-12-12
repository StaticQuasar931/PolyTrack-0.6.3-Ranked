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
test('only the reviewed palette reuse and PB hooks differ from the pinned verification engine',()=>{const expected={'main.bundle.js':'7894cfc15c79d3a829f9e8574ae6f04fa6bf78fce0b4dd32d54b6d6338d13f50','604.bundle.js':'030f3b7e8ee93d5d8339cda5a3341b3b07172b0a057cac6112a27b13dfa3f95a'};for(const [name,hash]of Object.entries(expected)){const bytes=fs.readFileSync(new URL('../'+name,import.meta.url));
    if(name==='main.bundle.js'){
      assert.equal(createHash('sha256').update(bytes).digest('hex'),'1a763be4e759215477ef05653568102ce4f62b3efa54b42ebbfeae047bd6f2a9');
      // Release 548 added two optional storage hooks. Undo only those exact edits before checking the verifier pin.
      function undoGeometry(original){
        return original.replace('const ptVisualGeometry=new Map();','')
          .replace(/const \{indexed:o,unindexed:r\}=\(function paletteReuse[^]*?\},false\);const c=new M\.eaF\(o,a\);/,
            'const r=vu.pP(i,!0).toNonIndexed();r.computeVertexNormals();const o=vu.ec(r),c=new M.eaF(o,a);');
      }
      let original=undoGeometry(bytes.toString('utf8'));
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
