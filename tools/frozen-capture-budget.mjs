import {isDeepStrictEqual} from 'node:util';

const canonicalCollection = '0.6.2_race_results';
const profilesCollection = '0.6.2_profiles_public';
const names = /^projects\/polytrack-052\/databases\/\(default\)\/documents\/0\.6\.2_race_results\/[a-f0-9]{64}_[a-f0-9]{64}$/;
const demand = (condition, message) => { if (!condition) throw Error('Frozen capture budget: ' + message); };
const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
export const FROZEN_CAPTURE_READ_CAP = 40000;

// One extra slot is mandatory, including an empty terminal query on exact multiples.
export function frozenPageLimit({expectedRows, consumed, pageSize = 100, remaining}) {
  demand(nonnegative(expectedRows) && nonnegative(consumed) && consumed <= expectedRows &&
    nonnegative(remaining) && remaining > 0 && Number.isSafeInteger(pageSize) && pageSize > 0 && pageSize <= 100,
  'invalid frozen page bounds');
  return Math.min(remaining, pageSize, expectedRows - consumed + 1);
}

// Do not waive the allowance if a second range field or another query operator is present.
export function canonicalOnlyNameRange(query) {
  if (!query || Object.keys(query).some(k => !['from','select','orderBy','limit','startAt'].includes(k)) ||
    !isDeepStrictEqual(query.from,[{collectionId:canonicalCollection}]) ||
    !isDeepStrictEqual(query.orderBy,[{field:{fieldPath:'__name__'},direction:'ASCENDING'}]) ||
    !Array.isArray(query.select?.fields) || !query.select.fields.every(f =>
      typeof f?.fieldPath === 'string' && Object.keys(f).length === 1) ||
    Object.keys(query.select).length !== 1) return false;
  if (query.startAt === undefined) return true;
  const cursor = query.startAt?.values?.[0]?.referenceValue;
  return typeof cursor === 'string' && names.test(cursor) &&
    isDeepStrictEqual(query.startAt,{values:[{referenceValue:cursor}],before:false});
}

export function quotedQueryReservation(query) {
  demand(nonnegative(query?.limit) && query.limit >= 1 && query.limit <= 100 &&
    [canonicalCollection,profilesCollection].includes(query?.from?.[0]?.collectionId) &&
    !Object.hasOwn(query,'offset'), 'unsupported query shape');
  return query.limit + Number(!canonicalOnlyNameRange(query));
}

/** Cost model only. A caller must bind a validated, untruncated selection from live sources. */
export function planFrozenCapture({canonicalRows, profileRows, finiteEventIds, catalogBinding,
  preflightReads, dailyReads, dailyCeiling = 45000, reserve = 3000,
  archiveRootIds = [], archiveRequestBound = 0, replayPlan = null} = {}) {
  demand(nonnegative(canonicalRows) && nonnegative(profileRows) && nonnegative(dailyReads) &&
    nonnegative(preflightReads) && preflightReads >= 27 && preflightReads <= 1000 &&
    /^[a-f0-9]{64}$/.test(catalogBinding) && Number.isSafeInteger(dailyCeiling) && dailyCeiling <= 45000 &&
    Number.isSafeInteger(reserve) && reserve >= 3000 &&
    Array.isArray(finiteEventIds) && finiteEventIds.length <= 120 && new Set(finiteEventIds).size === finiteEventIds.length &&
    finiteEventIds.every(id => /^[a-zA-Z0-9_-]{1,64}$/.test(id) && id !== 'permanent-rolling-hills'),
  'missing exact quota or catalog bounds');
  demand(Array.isArray(archiveRootIds) && new Set(archiveRootIds).size === archiveRootIds.length &&
    archiveRootIds.every(id => finiteEventIds.includes(id)) && nonnegative(archiveRequestBound) &&
    archiveRequestBound >= archiveRootIds.length && archiveRequestBound <= 120 &&
    (archiveRootIds.length > 0 || archiveRequestBound === 0), 'invalid archive source bound');
  const canonical = canonicalRows + 1;
  const profileIndex = Math.floor(profileRows / 100) + 1;
  const profiles = profileRows + 1 + profileIndex;
  const directOther = 1 + 107 + 32 + 12;
  // Admin roots can cost up to six reads, not the public route's four.
  // Additional private archive requests are fully reserved, never refunded.
  const archive = 2 * archiveRootIds.length + 6 * (archiveRequestBound - archiveRootIds.length);

  if(replayPlan!==null)demand(/^[a-f0-9]{64}$/.test(replayPlan?.scopeSha256)&&
    nonnegative(replayPlan.scoredRequests)&&nonnegative(replayPlan.pendingRequests)&&
    replayPlan.scoredRequests+replayPlan.pendingRequests<=256&&replayPlan.omitted===0,
    'event replay plan is unproven or truncated');
  const replays = replayPlan===null ? 1280 : 5*replayPlan.scoredRequests+2*replayPlan.pendingRequests;
  const worker = 4 + 103 + 101 + 4 * finiteEventIds.length + 400 + replays + archive;
  const planned = canonical + profiles + directOther + worker + preflightReads;
  const available = Math.max(0, Math.min(FROZEN_CAPTURE_READ_CAP, dailyCeiling - dailyReads - reserve));
  return Object.freeze({canonical,profiles,profileIndex,directOther,worker,planned,available,
    fits: planned <= available,shortfall:Math.max(0,planned - available),catalogBinding,archive,replays,
    eventCount:finiteEventIds.length,documentWrites:0});
}
