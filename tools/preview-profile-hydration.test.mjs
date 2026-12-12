import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
function arrow(){
  assert.match(source,/readAuthoritativePlacements:\s*readPublishedPickerPlacements\b/);
  const name='const readPublishedPickerPlacements=';
  const start=source.indexOf(name),end=source.indexOf('\n          };',start);
  assert.ok(start>=0&&end>start,'named preview reader');
  return source.slice(start+name.length,end)+'\n}';
}
for(const [label,value,expected]of [['missing',null,1],['partial',{_localPlacementsOnly:true,results:[]},1],['complete',{accountId:'self',results:[]},0]])test('preview hydrates '+label+' profile without requesting a track board',async()=>{let calls=0,paints=0;const c=vm.createContext({recordPlacementOverallKey:"",recordPlacementOverallPlacements:null,activeRankedAccountId:()=> 'self',readOverallSnapshotCache:()=>null,profileSnapshotResults:new Map(value?[['self',value]]:[]),isElementVisible:()=>true,document:{querySelector:()=>({})},loadProfileSnapshotResults:async()=>{calls++;return true;},mergeProfilePlacementSnapshot:()=>null,schedulePersonalBestPlacementRender:()=>paints++});const read=vm.runInContext('('+arrow()+')',c);assert.equal(read(),null);await Promise.resolve();assert.equal(calls,expected);assert.equal(paints,expected);});
