// Staff enter and read times in the facility's time zone, whatever zone their browser is in.
// A browser date-time input gives a wall-clock value such as 2026-12-21T08:00 with no zone;
// these helpers turn it into an exact instant in the facility's zone, and back.

const wallClock = (instant: number, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
};

/** The ISO instant for a wall-clock value (YYYY-MM-DDTHH:mm[:ss[.sss]]) in the given zone, or '' when it is blank or invalid. */
export function zonedInstant(local: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(local);
  if (!match) return '';
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number);
  const second = Number(match[6] ?? 0);
  const milliseconds = Number((match[7] ?? '').padEnd(3, '0'));
  const wanted = Date.UTC(year, month - 1, day, hour, minute, second);
  // Correct the guess by the zone's offset, twice so a guess across a daylight-saving change settles.
  let instant = wanted;
  for (let i = 0; i < 2; i++) instant += wanted - wallClock(instant, timeZone);
  return Number.isNaN(instant) ? '' : new Date(instant + milliseconds).toISOString();
}

export type TimePrecision = 'minutes' | 'seconds' | 'milliseconds';

/** The wall-clock value for an instant in the given zone, for a date-time input. */
export function zonedLocal(instant: string | number | Date, timeZone: string, precision: TimePrecision = 'minutes') {
  const date = new Date(instant);
  const local = new Date(wallClock(date.getTime(), timeZone) + date.getUTCMilliseconds()).toISOString();
  return local.slice(0, { minutes: 16, seconds: 19, milliseconds: 23 }[precision]);
}
