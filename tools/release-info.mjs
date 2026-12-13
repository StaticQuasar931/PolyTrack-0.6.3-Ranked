const releaseInfo = {
  "number": 562,
  "version": "0.6.3",
  "revision": 468,
  "notes": [
    "Ranked adds 2,284 verified results and 269 faster personal bests across 159 tracks from the December 12 capture. Overall and profiles reflect those changes.",
    "Winter 3 and lu muvimento now include final standings, replays and Event RP for 51 placements. Earlier awards are preserved.",
    "For selected active events you can see saved standings and the time of the check. They are not live scores. Practice runs do not award Event RP."
  ],
  "preparedAt": "2026-12-13T03:14:43.243Z",
  "committedAt": "2026-12-13T03:14:44.000Z"
};
Object.freeze(releaseInfo.notes);
export const RELEASE_INFO = Object.freeze(releaseInfo);

// This is a recorded preparation instant, never an inferred Git publication date.
export function parseReleasePreparedAt(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time > 0 && new Date(time).toISOString() === value ? time : null;
}

export function releaseAge(preparedAt, now = Date.now()) {
  const time = parseReleasePreparedAt(preparedAt);
  if (time === null || !Number.isFinite(now)) return {text:'Preparation time not recorded', nextUpdateMs:null};
  const elapsed = now - time;
  if (elapsed < 0) return {text:'Device clock is before preparation time', nextUpdateMs:Math.min(-elapsed, 60000)};
  const unit = elapsed >= 604800000 ? ['week',604800000] : elapsed >= 86400000 ? ['day',86400000] : elapsed >= 3600000 ? ['hour',3600000] : ['minute',60000];
  const count = Math.floor(elapsed / unit[1]);
  return {text:count ? `${count} ${unit[0]}${count === 1 ? '' : 's'} ago` : 'Less than a minute ago', nextUpdateMs:Math.min(unit[1] - elapsed % unit[1], 60000)};
}
