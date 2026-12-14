// Minutes from 00:00 on Friday 13 March 2026.
import type { Tone } from './types';

export const DAY = 1440;
export const at = (day: number, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return day * DAY + h * 60 + m;
};

const weekdays = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const longWeekdays = ['Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const dateOfDay = (day: number) => new Date(Date.UTC(2026, 2, 13 + day));

/** A date input uses the booking's calendar day, independent of browser time zone. */
export const inputDate = (minutes: number) => dateOfDay(Math.floor(minutes / DAY)).toISOString().slice(0, 10);

function parts(minutes: number) {
  const day = Math.floor(minutes / DAY);
  const rest = minutes - day * DAY;
  const date = dateOfDay(day);
  return {
    day,
    hh: String(Math.floor(rest / 60)).padStart(2, '0'),
    mm: String(rest % 60).padStart(2, '0'),
    weekday: weekdays[((day % 7) + 7) % 7],
    longWeekday: longWeekdays[((day % 7) + 7) % 7],
    date: date.getUTCDate(),
    month: date.toLocaleString('en-ZA', { month: 'short', timeZone: 'UTC' }),
    longMonth: date.toLocaleString('en-ZA', { month: 'long', timeZone: 'UTC' }),
    year: date.getUTCFullYear(),
  };
}

export const time = (m: number) => { const p = parts(m); return `${p.hh}:${p.mm}`; };
export function sessionTime({ start, end }: { start: number; end: number }) {
  return end === start ? time(start) : `${time(start)}–${time(end)}`;
}
export const calendarDay = (m: number) => {
  const { weekday, longWeekday, date, longMonth, year } = parts(m);
  return { weekday, longWeekday, date, longMonth, year };
};
export const dayLabel = (m: number) => { const p = parts(m); return `${p.weekday} ${p.date} ${p.month}`; };
export const longDay = (m: number) => { const p = parts(m); return `${p.longWeekday} ${p.date} ${p.longMonth}`; };
export const dayTime = (m: number) => `${dayLabel(m)} · ${time(m)}`;
export const shortDayTime = (m: number) => { const p = parts(m); return `${p.weekday} ${p.hh}:${p.mm}`; };

// A weekday alone names a day only within the six days either side of today.
const nearby = (m: number, now: number) => Math.abs(Math.floor(m / DAY) - Math.floor(now / DAY)) <= 6;

/** "14:30" today, "Mon 08:00" within six days, "Mon 21 Dec 08:00" further away. */
export function when(m: number, now: number) {
  if (Math.floor(m / DAY) === Math.floor(now / DAY)) return time(m);
  return nearby(m, now) ? shortDayTime(m) : `${dayLabel(m)} ${time(m)}`;
}

/** "1 open task", "2 open tasks". */
export const count = (n: number, noun: string, plural = `${noun}s`) => `${n} ${n === 1 ? noun : plural}`;

/** Elapsed time uses the actual instants, independent of the hospital's local clock. */
export function minutesSince(instant?: string, now?: number) {
  if (!instant || now === undefined) return;
  const minutes = Math.floor((now - Date.parse(instant)) / 60_000);
  if (minutes >= 0) return minutes;
}

export function duration(minutes: number) {
  if (minutes < 1) return '<1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (minutes < DAY) return `${hours}h` + (minutes % 60 ? ` ${minutes % 60}m` : '');
  return `${Math.floor(minutes / DAY)}d` + (hours % 24 ? ` ${hours % 24}h` : '');
}

export function dueTone(due: number, now: number): Tone {
  if (due < now) return 'risk';
  if (due - now <= 60) return 'warn';
  if (Math.floor(due / DAY) === Math.floor(now / DAY)) return 'info';
  return 'plain';
}

/** The short due chip: the full time stays in its title. Dates further away show the day only. */
export function dueLabel(due: number, now: number) {
  if (due < now) return 'Overdue';
  if (Math.floor(due / DAY) === Math.floor(now / DAY) || nearby(due, now)) return when(due, now);
  const p = parts(due);
  return `${p.date} ${p.month}`;
}

export function ago(m: number, now: number) {
  const d = now - m;
  if (d < 1) return 'just now';
  if (d < 60) return `${d} min ago`;
  if (d < DAY && Math.floor(m / DAY) === Math.floor(now / DAY)) return `today ${time(m)}`;
  return dayTime(m);
}

export function greeting(now: number) {
  const h = Math.floor((((now % DAY) + DAY) % DAY) / 60);
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** Sessions are in start-time order. Keep the latest session accessible after the list ends. */
export function defaultSession<T extends { end: number }>(sessions: T[], now: number) {
  return sessions.find((session) => session.end > now) ?? sessions.at(-1);
}
