const releaseInfo = {
  "number": 561,
  "version": "0.6.3",
  "revision": 467,
  "notes": [
    "Ranked snapshot 102 adds 2,380 verified results and 567 faster personal bests across 78 tracks. Overall scores and profiles have been recalculated.",
    "Eleven archived events gain 126 results and four improved times. Event RP includes these corrections once.",
    "This is a scoped update through Dec 12, 21:58 UTC. It includes 26 equipped Workshop changes. Other boards and unsupported results retain their previous published data."
  ],
  "preparedAt": "2026-12-12T23:56:13.900Z",
  "committedAt": "2026-12-12T23:56:14.000Z"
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
