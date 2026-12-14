import { h, Fragment } from 'preact';
import { useRef, useLayoutEffect, useState } from 'preact/hooks';
import { Calendar } from '@fullcalendar/core';
import timeGridPlugin from '@fullcalendar/timegrid';
import data from './example.mjs';
import { I, Face, Popover } from './ui.jsx';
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
export function TheatreWeek({ story, open }) {
  const container = useRef(null),
    cal = useRef(null),
    action = useRef(open);
  action.current = open;
  const dates = position(story);
  const focusId = story.view === 'unavailable' ? story.id : null;
  useLayoutEffect(() => {
    const mount = container.current;
    const calendar = new Calendar(mount, {
      plugins: [timeGridPlugin],
      initialDate: columns[0].date,
      firstDay: 1,
      initialView: 'threeDays',
      views: { threeDays: { type: 'timeGrid', duration: { days: 3 } } },
      headerToolbar: false,
      height: 'auto',
      timeZone: 'UTC',
      allDaySlot: false,
      slotMinTime: '08:00',
      slotMaxTime: '11:15',
      slotDuration: '00:15',
      slotLabelInterval: '00:45',
      slotLabelFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
      slotLabelContent: (info) => ({ html: info.date.toISOString().slice(11, 16) }),
      dayHeaderContent: (info) => (
        <DayHeader day={columns.find((d) => d.date === info.date.toISOString().slice(0, 10))} />
      ),
      events: entries.map((r) => ({
        id: r.id,
        start: r.date + 'T' + r.start + ':00Z',
        end: r.date + 'T' + r.end + ':00Z',
        extendedProps: { record: r, state: entryState(r, dates), focus: r.id === focusId },
      })),
      eventContent: ({ event }) => (
        <Appointment {...event.extendedProps} open={(...args) => action.current(...args)} />
      ),
      eventDidMount: (arg) => {
        arg.el.removeAttribute('tabindex');
        arg.el.removeAttribute('role');
        arg.el.removeAttribute('title');
      },
      eventInteractive: false,
      nowIndicator: false,
      displayEventTime: false,
      editable: false,
      selectable: false,
      handleWindowResize: false,
    });
    cal.current = calendar;
    calendar.render();
    let last = -1,
      tick;
    const ob = new ResizeObserver(([{ contentRect: r }]) => {
      if (last !== r.width) {
        last = r.width;
        cancelAnimationFrame(tick);
        tick = requestAnimationFrame(() => calendar.updateSize());
      }
    });
    ob.observe(mount);
    return () => {
      ob.disconnect();
      cancelAnimationFrame(tick);
      calendar.destroy();
      cal.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const calendar = cal.current;
    calendar.batchRendering(() =>
      calendar.getEvents().forEach((event) => {
        const { record, state, focus } = event.extendedProps;
        const next = entryState(record, dates);
        if (next !== state) event.setExtendedProp('state', next);
        if (focus !== (event.id === focusId)) event.setExtendedProp('focus', event.id === focusId);
      }),
    );
  }, [dates.mon, dates.wed, focusId]);
  return (
    <div class="week" ref={container} role="region" aria-label="Theatre 2, mornings of 16 to 18 March" />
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
