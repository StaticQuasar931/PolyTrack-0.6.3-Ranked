const releaseInfo = {
  "number": 580,
  "version": "0.6.3",
  "revision": 485,
  "notes": [
    "Timed event finishes keep the usual time and PB animation without upload messages over the result. If entry is refused, check the event board for the reason.",
    "A saved event recording can show your racer name even when the profile cache is unavailable.",
    "Your fastest saved event replay stays available for Watch after Retry and reload. When several new runs reconnect together, your best gets priority.",
    "New timed PB recordings keep the car parts you used, even after you edit your car."
  ],
  "preparedAt": "2026-12-19T08:24:47.554Z",
  "committedAt": "2026-12-19T08:24:48.000Z"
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
