import MEDIA from './media.js';
import { h, Fragment } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import data from './example.mjs';
import { I, Face } from './ui.jsx';
import { Popover } from './popover.jsx';
import { position } from './flow.mjs';

const columns = data.week;
const entries = columns.flatMap((d, n) =>
  d.events.map((e, i) => ({ ...e, day: n, seq: i, doctor: d.doctor, date: d.date, label: d.label })),
);
const opening = entries[0],
  current = entries.at(-1);
const accents = {
  open: ['Open slot', 'CirclePlus', 'Open for 45 minutes'],
  current: ['CB-024 · N.D.', 'CircleCheck', 'Original booking'],
  held: ['On hold · N.D.', 'Clock3', 'Held for the hospital check'],
  booked: ['CB-024 · N.D.', 'CircleCheck', 'Hospital booking verified'],
  released: ['Released', 'CalendarMinus', 'Returned to the hospital'],
};
export function entryState(e, dates) {
  if (e.id === 'opening') return dates.mon;
  if (e.id === 'CB-024') return dates.wed;
  if (!e.problems.length) return 'scheduled';
  // Amber means a task is due today or an outstanding requirement blocks Monday.
  const affected = e.due?.today || data.people.some((p) => p.id === e.id && p.fit !== 'ready');
  return affected ? 'waiting' : 'pending';
}
// The print and the calendar open the same records. The two dates never
// move independently, even when the calendar is reduced to one day.
export function Exchange({ story, open }) {
  const dates = position(story);
  const labels = {
    open: 'Open slot',
    held: 'On hold',
    current: 'Booked',
    booked: 'Confirmed',
    released: 'Released',
  };
  return (
    <div class="handoff-print" role="group" aria-label="Two dates for N.D.">
      <img src={MEDIA.pass} width="1774" height="887" alt="Two hands pass an orange relay baton." />
      <svg viewBox="0 0 592 296" aria-hidden="true">
        <path d="M66 74H141V183M362 133V249H500" />
        <circle cx="141" cy="183" r="3.4" />
        <circle cx="362" cy="133" r="3.4" />
      </svg>
      {[current, opening].map((slot) => {
        const state = entryState(slot, dates);
        return (
          <button
            type="button"
            class="plate-date"
            aria-haspopup="dialog"
            key={slot.id}
            data-status={state}
            onClick={(e) => open(e.currentTarget, slot, state)}
          >
            <span>
              {slot.label.slice(0, -4)} · {slot.start}
            </span>
            <b key={state}>
              {labels[state]} <I name="ArrowUpRight" size={14} />
            </b>
          </button>
        );
      })}
    </div>
  );
}
function Released() {
  return (
    <span class="slot-origin" aria-hidden="true">
      <b>
        <I name="CalendarMinus" size={16} />
        Slot released
      </b>
      <small>CB-012 · J.R.</small>
    </span>
  );
}
function Appointment({ record: r, state, open, focus }) {
  const [title, icon, sub] = accents[state] || [
    r.id + ' · ' + r.initials,
    r.problems.length ? 'Clock3' : 'CalendarCheck2',
    r.problems.length ? 'Check pending' : 'Booked',
  ];
  return (
    <button
      class={'appointment ' + state + (focus ? ' selected' : '')}
      data-ref={r.id}
      data-state={state}
      onClick={(event) => open(event.currentTarget, r, state)}
      aria-label={r.label + ', ' + r.start + ', ' + title + ', ' + sub}
      aria-haspopup="dialog"
    >
      <span class="appt-label">
        {state === 'open' && <I name={icon} size={15} />}
        <strong>{title}</strong>
        <I name={state === 'open' ? 'ArrowUpRight' : icon} size={15} />
      </span>
      <span class="appt-time">
        {r.start} – {r.end}
      </span>
      {state === 'open' && <Released />}
    </button>
  );
}
function DayHeader({ day }) {
  return (
    <div class="day-header">
      <b>{day.label.slice(0, -4)}</b>
      <span>
        <Face id={day.doctor} size={25} />
        {data.persons[day.doctor].name}
      </span>
    </div>
  );
}
// The three mornings, 08:00 to 11:15, in quarter-hour rows. Every case
// on the list starts on a quarter hour, so a CSS grid places each one
// exactly; the axis is labelled every 45 minutes, one list slot.
const FIRST = 8 * 60,
  LAST = 11 * 60 + 15,
  STEP = 15;
const row = (time) => {
  const [h, m] = time.split(':').map(Number);
  return (h * 60 + m - FIRST) / STEP + 1;
};
const marks = [];
for (let t = FIRST; t < LAST; t += 45)
  marks.push(String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'));
export function TheatreWeek({ story, open }) {
  const dates = position(story);
  const focusId = story.view === 'unavailable' ? story.id : null;
  return (
    <div
      class="week"
      role="region"
      aria-label="Theatre 2, mornings of 16 to 18 March"
      style={{ '--rows': (LAST - FIRST) / STEP }}
    >
      <div class="week-head">
        <span class="week-axis" />
        {columns.map((day, n) => (
          <div key={day.date} class={'week-day' + (n === 0 ? ' first' : '')}>
            <DayHeader day={day} />
          </div>
        ))}
      </div>
      <div class="week-body">
        <div class="week-axis" aria-hidden="true">
          {marks.map((time) => (
            <span key={time} style={{ gridRow: row(time) }}>
              {time}
            </span>
          ))}
        </div>
        {columns.map((day, n) => (
          <div class="week-col" key={day.date} role="group" aria-label={day.label}>
            {marks.slice(1).map((time) => (
              <i key={time} class="week-line" style={{ gridRow: row(time) }} />
            ))}
            {entries
              .filter((r) => r.day === n)
              .map((r) => (
                <div class="week-event" key={r.id} style={{ gridRow: row(r.start) + ' / ' + row(r.end) }}>
                  <Appointment record={r} state={entryState(r, dates)} open={open} focus={r.id === focusId} />
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
export function PhoneSlot({ story, open, expanded, onDayChange }) {
  const dates = position(story),
    [selected, select] = useState(0),
    day = columns[selected];
  useLayoutEffect(() => {
    if (story.view === 'opening') select(0);
    if (story.view === 'unavailable') {
      const match = entries.find((e) => e.id === story.id);
      if (match) select(match.day);
    }
  }, [story]);
  if (expanded)
    return (
      <div class="phone-days">
        <div class="switcher" role="group" aria-label="Theatre day">
          {columns.map((d, j) => (
            <button
              key={d.date}
              type="button"
              aria-pressed={selected === j}
              onClick={() => {
                onDayChange();
                select(j);
              }}
            >
              {d.label.slice(0, -4)}
            </button>
          ))}
        </div>
        <div class="phone-doc">
          <Face id={day.doctor} size={24} />
          {data.persons[day.doctor].name}
          <span>Morning list</span>
        </div>
        <div class="phone-appointments">
          {entries
            .filter((r) => r.day === selected)
            .map((r) => (
              <Appointment
                key={r.id}
                record={r}
                state={entryState(r, dates)}
                open={open}
                focus={story.id === r.id}
              />
            ))}
        </div>
      </div>
    );
  if (['hospital', 'missing', 'calls', 'declined'].includes(story.view)) {
    const held = dates.mon === 'held',
      declined = story.view === 'declined';
    const label = {
      open: 'Open again',
      booked: 'Booked for N.D.',
      held: 'On hold',
      released: 'Released',
      current: 'Booking kept',
    };
    return (
      <div class="linked-days" role="group" aria-label="Monday and Wednesday">
        {[
          [opening, dates.mon],
          [current, dates.wed],
        ].map(([event, status]) => (
          <button
            type="button"
            class={status}
            key={event.id}
            data-ref={event.id}
            data-state={status}
            aria-haspopup="dialog"
            onClick={(e) => open(e.currentTarget, event, status)}
          >
            <b>
              {event.label.slice(0, -4)} · {event.start}
            </b>
            <small>{label[status]}</small>
          </button>
        ))}
        <span>
          <I name={held ? 'LockKeyhole' : declined ? 'CalendarDays' : 'Link2'} size={14} />
        </span>
      </div>
    );
  }
  const title = 'Open for 45 minutes';
  return (
    <button
      type="button"
      class={'phone-slot ' + dates.mon}
      onClick={(e) => open(e.currentTarget, opening, dates.mon)}
      aria-haspopup="dialog"
    >
      <span>
        <b>Mon 16 Mar · 08:00</b>
        <small>{title}</small>
      </span>
      <Face id="botha" size={36} />
      <Released />
    </button>
  );
}
export function SlotPopover({ meta, close }) {
  const { record: r, state, anchor } = meta;
  const title = accents[state]?.[0] || r.id + ' · ' + r.initials;
  return (
    <Popover title={title} anchor={anchor} close={close}>
      <div class="pop-day">
        {r.label} · {r.start} – {r.end}
      </div>
      <div class="pop-person">
        <Face id={r.doctor} />
        <div>
          <strong>{data.persons[r.doctor].name}</strong>
          <small>Theatre 2 · Cataract list</small>
        </div>
      </div>
      {state === 'open' ? (
        <>
          <p>
            J.R. asked to release this slot. Lerato checked the room, surgeon, anaesthesia team and recovery
            at {data.release.approvedAt} on Thursday.
          </p>
          <div class="pop-meta">
            Last offer by <b>{data.release.before}</b>
          </div>
          <p>J.R. keeps their place. Thandi’s next call is due by {data.release.callDue} on Friday.</p>
        </>
      ) : state === 'held' ? (
        <p>
          The hospital booker needs to check both dates and link the change. Neither place can be offered
          again yet.
        </p>
      ) : state === 'released' ? (
        <p>
          The hospital has released Wednesday. The team still needs to find out what happens to these 45
          minutes.
        </p>
      ) : state === 'booked' ? (
        <p>
          The booker verified Monday for N.D. and the release of Wednesday. Thandi can now check permission
          and confirm the new date.
        </p>
      ) : state === 'current' ? (
        <p>N.D. keeps the Wednesday booking unless the hospital verifies a move to the earlier date.</p>
      ) : r.problems.length ? (
        <>
          <span class={'flag ' + (state === 'waiting' ? 'amber' : 'slate')}>
            <I name="Clock3" size={15} />
            {r.due?.today ? 'Due today' : state === 'waiting' ? 'Blocks Monday' : 'Check pending'}
          </span>
          <p>{r.problems.join('. ')}.</p>
          {r.due && (
            <div class="pop-meta task-due">
              <Face id={r.due.owner} size={29} />
              <b>{data.persons[r.due.owner].name}</b>
              <span>{r.due.when}</span>
            </div>
          )}
        </>
      ) : (
        <>
          <span class="flag green">
            <I name="CircleCheck" size={15} />
            Checks complete
          </span>
          <p>The team has verified the booking requirements for this date.</p>
        </>
      )}
    </Popover>
  );
}
