import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireScopedEventAdmission} from './workflow-capture-coordination.mjs';

for (const [gen, pin] of [
  [102,'becc39e208a75539abf855b84077d04dbf38cdfe6b9e7dc06474efc1887a19ec'],
  [103,'880a356673944ba907eb549e82e86f7764f5b1b26eb0d18774abeafbe3a6cd39'],
  [104,'d9ad8437a7832234aae5744908fed71012527a7db97ba520107fe7e8e1af0df4']
]) {
  test('retained credit is required by the selected package '+gen,()=>{
    const name='public-snapshots'+gen;
    const data={nativeEventOverlay:{source:'trusted-published-rebase',permanentSource:'previous-published-unchanged',
      publishedBaseline:{generation:gen-1}}};
    const check=totals=>requireScopedEventAdmission(name,pin,totals);
    check(data);
    const stale=structuredClone(data);
    stale.nativeEventOverlay.publishedBaseline.generation--;
    assert.throws(()=>check(stale),/Unapproved/);
    assert.throws(()=>requireScopedEventAdmission('public-snapshots105',pin,{}),/different generation/);
    assert.throws(()=>requireScopedEventAdmission('public-snapshots105','a'.repeat(64),data),/different generation/);
    for(const k of ['permanentSource','source','publishedBaseline']){
      const altered=structuredClone(data);
      delete altered.nativeEventOverlay[k];
      assert.throws(()=>check(altered),/Unapproved/);
    }
    assert.throws(()=>check({}),/Unapproved/);
    assert.throws(()=>requireScopedEventAdmission(name,'0'.repeat(64),data),/Unapproved/);
    assert.throws(()=>requireScopedEventAdmission('public-snapshots105',pin,data),/different generation/);
    requireScopedEventAdmission('public-snapshots96','a'.repeat(64),{});
  });
}

