import {frozenPageLimit} from './frozen-capture-budget.mjs';
import {FULL_CANONICAL_FIELDS} from './full-canonical-capture.mjs';
import {PUBLIC_PROFILE_CAPTURE_FIELDS} from './capture-profile-delta.mjs';

const orderField = fieldPath => ({field:{fieldPath},direction:'ASCENDING'});
const field = fieldPath => ({fieldPath});
const demand = (valid, reason) => { if (!valid) throw Error('Frozen source scan: ' + reason); };
const collections = ['0.6.2_race_results','0.6.2_profiles_public'];
const hex = /^[a-f0-9]{64}$/;

/**
 * Acquisition only. It never materializes or publishes a board. The importer
 * must replay this exact recorded query sequence from a pinned staging base.
 */
export async function scanFrozenCaptureSources({db, readTime, canonicalRows, profileRows, profileSince,
  canonicalLimit, profileLimit} = {}) {
  demand(db && typeof db.call === 'function' && Number.isFinite(Date.parse(readTime)) &&
    Number.isSafeInteger(profileSince) && profileSince > 0 && profileSince < Date.parse(readTime) &&
    Number.isSafeInteger(canonicalLimit) && canonicalLimit > 1 && canonicalLimit <= 36000 &&
    Number.isSafeInteger(profileLimit) && profileLimit > 1 && profileLimit <= 5000,
    'invalid source bounds');
  const result = {};
  for (const [index, collectionId] of collections.entries()) {
    const canonical = index === 0, expectedRows = canonical ? canonicalRows : profileRows;
    const maximum = canonical ? canonicalLimit : profileLimit;
    demand(Number.isSafeInteger(expectedRows) && expectedRows >= 0 && expectedRows < maximum,
      'quoted count exceeds source cap');
    const prefix = 'projects/polytrack-052/databases/(default)/documents/' + collectionId + '/';
    const names = new Set();
    let cursor, priorUpdatedAt, rows = 0, pages = 0;
    for (;;) {
      const limit = frozenPageLimit({expectedRows,consumed:rows,remaining:maximum - rows});
      const structuredQuery = canonical ? {
        from:[{collectionId}],
        select:{fields:[...FULL_CANONICAL_FIELDS,'__name__'].map(field)},
        orderBy:[orderField('__name__')], limit
      } : {
        from:[{collectionId}],
        select:{fields:PUBLIC_PROFILE_CAPTURE_FIELDS.map(field)},
        where:{fieldFilter:{field:{fieldPath:'updatedAt'},op:'GREATER_THAN',value:{integerValue:String(profileSince)}}},
        orderBy:[orderField('updatedAt'),orderField('__name__')], limit
      };
      if (cursor) structuredQuery.startAt = {values:canonical ? [{referenceValue:cursor}] :
        [{integerValue:String(priorUpdatedAt)},{referenceValue:cursor}],before:false};
      const response = await db.call(':runQuery',{structuredQuery,readTime});
      demand(Array.isArray(response) && response.length > 0 &&
        response.some(r => r?.readTime === readTime) &&
        response.every(r => r && !r.error && !r.skippedResults &&
          (r.readTime === readTime || r.readTime === undefined && r.document)), 'invalid source response or read point');
      const docs = response.filter(item => item.document).map(item => item.document);
      demand(docs.length <= limit && rows + docs.length <= expectedRows, 'frozen count overflow');
      for (const doc of docs) {
        const name = doc.name, id = typeof name === 'string' && name.startsWith(prefix) && name.slice(prefix.length);
        demand(id && !names.has(id) && (canonical ?
          /^[a-f0-9]{64}_[a-f0-9]{64}$/.test(id) : hex.test(id)), 'source identity collision');
        if (canonical) demand(!cursor || name > cursor, 'canonical cursor regressed');
        else {
          const updatedAt = Number(doc.fields?.updatedAt?.integerValue);
          demand(Number.isSafeInteger(updatedAt) && updatedAt > profileSince && updatedAt <= Date.parse(readTime) &&
            (!cursor || updatedAt > priorUpdatedAt || updatedAt === priorUpdatedAt && name > cursor),
          'profile cursor regressed');
          priorUpdatedAt = updatedAt;
        }
        names.add(id);
        cursor = name;
      }
      pages++;
      rows += docs.length;
      if (docs.length < limit) {
        demand(rows === expectedRows, 'frozen count underflow');
        break;
      }
    }
    result[canonical ? 'canonical' : 'profiles'] = {pages,rows};
  }
  return Object.freeze({complete:true,readTime,...result,documentWrites:0});
}
