import { h } from 'preact';
import { useRef, useEffect, useLayoutEffect, useState } from 'preact/hooks';
import data from './example.mjs';
import { Face, I, Mark, Link, screenDemo, useQuery, setView } from './ui.jsx';

const evidence = [
  ['destination', 'Earlier date booked'],
  ['origin', 'Old date released'],
  ['linked', 'Same case on both dates'],
];

// Two read-only histories. At earlier points, withhold facts first shown later.
function atStep(item, step) {
  const known = step === 2,
    owner = step ? item.booker : item.clerk;
  const signedOff =
    known && item.call && item.status === 'confirmed' && evidence.every(([key]) => item.checks[key]);
  const next = signedOff ? item.clerk : item.booker;
  return {
    owner,
    next,
    known,
    signedOff,
    reference: step ? item.record : 'Offer accepted',
    action: signedOff
      ? 'Confirm Monday'
      : known
        ? 'Check before ' + item.review
        : step
          ? 'Verify both dates'
          : 'Update the booking',
    label: signedOff ? 'Call due at ' + item.call : 'Contact on hold',
    events: [
      'Accepted',
      item.status === 'confirmed' ? 'Changed' : 'Submitted',
      item.status === 'confirmed' ? 'Verified' : 'No reply',
    ],
  };
}
function Slip({ entry, original, step, signedOff }) {
  const status = signedOff
    ? original
      ? 'Released'
      : 'Booked'
    : step === 0
      ? original
        ? 'Current booking'
        : 'Accepted'
      : 'On hold';
  const icon = signedOff
    ? original
      ? 'CalendarMinus'
      : 'CircleCheck'
    : step === 0
      ? 'CalendarDays'
      : 'Clock3';
  return (
    <div class={'transfer-slip ' + (original ? 'original' : 'proposed')}>
      <div>
        <I name="CalendarDays" size={16} />
        {original ? 'Original date' : 'Earlier date'}
      </div>
      <b>
        {entry.day}
        <time>{entry.at}</time>
      </b>
      <small>
        <I name={icon} size={15} />
        {status}
      </small>
    </div>
  );
}
function Converge({ vertical }) {
  const d = vertical
    ? 'M25 0 C25 57 50 39 50 100 M75 0 C75 57 50 39 50 100'
    : 'M0 20 C50 20 41 50 100 50 M0 80 C50 80 41 50 100 50';
  return (
    <svg class="transfer-join" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path
        d={d}
        fill="none"
        vector-effect="non-scaling-stroke"
        stroke="currentColor"
        stroke-width="1.6"
        opacity=".53"
      />
      <path
        class="transfer-signal"
        d={d}
        fill="none"
        vector-effect="non-scaling-stroke"
        stroke="currentColor"
        stroke-width="7"
        stroke-linecap="round"
        stroke-dasharray="7 180"
      />
    </svg>
  );
}
function Record({ item, stage }) {
  return (
    <div class="transfer-record">
      <div>
        <Mark size={25} />
        <h3>Hospital booking</h3>
        <small>{item.id}</small>
      </div>
      <ul>
        {evidence.map(([key, name]) => {
          const checked = stage.known && item.checks[key];
          return (
            <li key={key} data-checked={String(checked)}>
              <I name={checked ? 'CircleCheck' : 'Clock3'} size={17} />
              {name}
              <b>{checked ? 'Yes' : 'Pending'}</b>
            </li>
          );
        })}
      </ul>
      <div>
        <Face id={stage.owner} size={32} />
        <b>{data.persons[stage.owner].name}</b>
        <small>{stage.reference}</small>
      </div>
    </div>
  );
}
function Task({ stage }) {
  const { label, signedOff, next, action } = stage;
  const assignee = data.persons[next];
  return (
    <div class="transfer-task">
      <div>
        <span>
          <I name={signedOff ? 'Phone' : 'LockKeyhole'} size={18} />
        </span>
        {label}
      </div>
      <h3>{action}</h3>
      <div>
        <Face id={next} size={38} />
        <b>
          {assignee.name}
          <small>{assignee.title}</small>
        </b>
      </div>
    </div>
  );
}
function Transfer({ item, stage, step }) {
  const vertical = useQuery('(max-width: 799px)');
  const ref = useRef(null);
  useEffect(() => {
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) {
          ref.current?.classList.add('trace-on');
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      class="transfer-map"
      ref={ref}
      data-transfer={stage.signedOff ? 'ready' : stage.known ? 'hold' : 'waiting'}
    >
      <div class="transfer-dates">
        {item.dates.map((d, i) => (
          <Slip key={d.day} entry={d} original={i === 0} step={step} signedOff={stage.signedOff} />
        ))}
      </div>
      <Converge vertical={vertical} />
      <Record item={item} stage={stage} />
      <div class="transfer-to" aria-hidden="true">
        <span>
          <I name={stage.signedOff ? (vertical ? 'ArrowDown' : 'ArrowRight') : 'Pause'} size={17} />
        </span>
      </div>
      <Task stage={stage} />
    </div>
  );
}
export function Handoff({ held }) {
  const [item, choose] = useState(data.histories[0]);
  const [step, seek] = useState(2);
  // /product/?view=hold opens on the case still waiting for the hospital.
  useLayoutEffect(() => {
    if (held) choose(data.histories[1]);
  }, [held]);
  const stage = atStep(item, step);
  return (
    <section class="transfer" aria-labelledby="transfer-heading">
      <div class="section-intro">
        <h2 id="transfer-heading" tabIndex="-1">
          When can the clerk confirm a date?
        </h2>
        <p>Compare two changes to the hospital list. Only one is ready for a call.</p>
        <div class="switcher" role="group" aria-label="Compare bookings">
          {data.histories.map((row) => (
            <button
              key={row.id}
              aria-pressed={item === row}
              onClick={() => {
                // Preserve the active workspace tab if the visitor simply scrolled here.
                if (['/product/?view=hold', '/product/?view=handoff'].includes(location.pathname + location.search)) {
                  setView(row.status === 'confirmed' ? '/product/?view=handoff' : '/product/?view=hold');
                }
                choose(row);
                seek(2);
              }}
            >
              {row.initials} · {row.status === 'confirmed' ? 'Confirmed' : 'No reply'}
            </button>
          ))}
        </div>
      </div>
      <div
        aria-live="polite"
        aria-atomic="true"
        class="transfer-live"
        data-light={stage.signedOff ? 'ready' : stage.known ? 'hold' : 'waiting'}
      >
        <Transfer key={item.id + step} item={item} stage={stage} step={step} />
      </div>
      <div
        class="transfer-history"
        style={{ '--portion': step * 50 + '%' }}
        role="group"
        aria-label="Booking history"
      >
        {stage.events.map((state, j) => (
          <button key={j} aria-pressed={j === step} data-past={String(j < step)} onClick={() => seek(j)}>
            <span aria-hidden="true" />
            <time>{item.stamps[j]}</time>
            <b>{state}</b>
          </button>
        ))}
      </div>
      <p class="transfer-link">
        <span>Fictional records</span>
        <Link cls="link" href={screenDemo(stage.signedOff ? 'today' : 'booking')}>
          {stage.signedOff ? 'Open the clerk’s list' : 'Open the booking queue'}
        </Link>
      </p>
    </section>
  );
}
