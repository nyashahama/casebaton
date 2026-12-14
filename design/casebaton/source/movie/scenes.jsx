import { h, Fragment, render } from 'preact';
import { markAt, paths } from '../identity/mark.mjs';
import timing from './timing.json';
import { I, Face } from '../app/ui.jsx';
import { TheatreWeek } from '../app/calendar.jsx';
import { start } from '../app/flow.mjs';
import data from '../app/example.mjs';

const { scenes } = timing;
const progress = (t, a, b) => Math.max(0, Math.min((t - a) / (b - a), 1));
const ramp = (t, a, b) => 1 - (1 - progress(t, a, b)) ** 3;
const drift = (t, a, b) => 0.5 - 0.5 * Math.cos(progress(t, a, b) * Math.PI);
const appear = (t, at = 0, x = 0, y = 28, d = 0.55) => {
  const v = ramp(t, at, at + d);
  return {
    opacity: Math.min(1, v * 1.26),
    transform: `translate3d(${(1 - v) * x}px,${(1 - v) * y}px,0) scale(${0.97 + v * 0.03})`,
  };
};
const sym = [
  'CalendarDays',
  'Users',
  'ClipboardCheck',
  'PhoneOutgoing',
  'LockKeyhole',
  'ArrowRightLeft',
  'Phone',
  'ReceiptText',
];
function Badge({ id, children }) {
  return (
    <div class="person-tag">
      <Face id={id} size={42} />
      <b>{data.persons[id].name}</b>
      <span>·</span>
      {children}
    </div>
  );
}
function Opening({ t }) {
  const release = drift(t, 1.42, 1.97),
    badge = appear(t, 2.46, 34, 15, 0.63);
  return (
    <div class="opening-stage">
      <div
        class="week-stage"
        style={{
          transform: `translateX(${-218 * drift(t, 1.76, 2.7)}px) scale(${t < 0 ? 1 : 1.1 + drift(t, 0.0, 5.95) * 0.04})`,
        }}
      >
        <TheatreWeek story={start()} open={() => {}} />
        <div
          class="old-case"
          style={{
            opacity: 1 - release,
            transform: `translate(${45 * release}px,${-20 * release}px) scale(${1 - release * 0.08})`,
          }}
        >
          <div class="appt-label">
            <strong>CB-012 · J.R.</strong>
            <I name="CalendarCheck2" size={15} />
          </div>
          <span class="appt-time">08:00 – 08:45</span>
        </div>
        <div class="slot-highlight" style={{ opacity: drift(t, 1.5, 2.4) }} />
      </div>
      <div class="film-paper opening-pop" style={badge}>
        <div class="film-label">
          <I name="CalendarMinus" size={23} />
          Released by J.R.
        </div>
        <strong>45 minutes</strong>
        <small>Mon 16 Mar · 08:00 – 08:45</small>
        <div class="confirmation" style={appear(t, 3.55, 0, 10)}>
          <I name="CircleCheck" size={22} />
          Staffing checked
          <Face id="lerato" size={36} />
        </div>
      </div>
    </div>
  );
}
function Reserve({ t }) {
  const left = drift(t, 2.03, 2.9);
  return (
    <>
      <div class="film-paper released-card" style={{ ...appear(t, 0.02, 0, 24), left: 454 - 251 * left }}>
        <div class="film-label">
          <I name="Phone" size={23} />
          Cancellation follow-up
        </div>
        <strong>CB-012 · J.R.</strong>
        <small>Waiting-list place kept</small>
        <div class="film-row" style={appear(t, 0.53, 0, 15)}>
          <Face id="thandi" size={46} />
          <div>
            <b>Thandi M. · Call back</b>
            <small>Friday by 16:00</small>
          </div>
          <I name="PhoneOutgoing" size={23} />
        </div>
        <div class="film-row" style={appear(t, 1.19, 0, 15)}>
          <Face id="anele" size={46} />
          <div>
            <b>Anele D. · New date</b>
            <small>Monday by 12:00</small>
          </div>
          <I name="CalendarDays" size={23} />
        </div>
      </div>
      <div class="film-paper reserve-card" style={appear(t, 2.27, 100, 0, 0.74)}>
        <div class="film-label">
          <I name="CalendarDays" size={23} />
          Monday · 08:00
        </div>
        {data.people.map((p, j) => (
          <div
            class={'film-choice f-' + j + (j === 0 && t > 4.17 ? ' chosen' : '')}
            style={appear(t, 2.72 + j * 0.15, 0, 22)}
          >
            <b>{p.id}</b>
            <span>{p.initials}</span>
            <span>
              <I name={j ? (j === 4 ? 'CircleMinus' : 'Clock3') : 'CircleCheck'} size={20} />
              {['Ready to offer', 'Funding', 'Anaesthesia', 'Transport', 'Not opted in'][j]}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
function Readiness({ t }) {
  return (
    <>
      <div class="film-paper nd-card" style={appear(t, 0.02, -44, 0)}>
        <div class="film-label">
          <I name="CalendarCheck2" size={22} />
          Ready for Monday
        </div>
        <strong>CB-024 · N.D.</strong>
        <small>Currently booked for Wed 18 Mar</small>
        <div class="confirmation">
          <I name="CheckCheck" size={24} />
          Opted in to earlier dates
        </div>
      </div>
      <div class="evidence-column">
        {data.checks.map((c, j) => {
          const a = [0.57, 1.58, 2.51, 3.08][j];
          return (
            <div class="film-paper evidence" style={appear(t, a, 61, 0, 0.55)}>
              <Face id={['botha', 'pillay', 'anele', 'joseph'][j]} size={56} />
              <div>
                <b>{['Procedure and side', 'Anaesthesia', 'Funding', 'Lens reserved'][j]}</b>
                <small>
                  {c.verifier} · {c.source.split(' ').at(-1)}
                </small>
              </div>
              <span class="evidence-verified" style={appear(t, a + 0.19, 0, 0, 0.23)}>
                <I name="CircleCheck" size={30} />
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}
function BookingPair({ t, n }) {
  const original = n === 3,
    declines = original && t > 2.69;
  const verified = n === 5,
    first = verified && t >= 1.53,
    second = verified && t >= 2.87,
    link = verified && t >= 4.03;
  const details = [
    [
      'Mon 16 Mar',
      '08:00',
      original ? (declines ? 'Open slot' : 'Earlier offer') : first ? 'Booking checked' : 'On hold',
      original ? 'blue' : first ? 'green' : 'held',
    ],
    [
      'Wed 18 Mar',
      '10:30',
      original ? (declines ? 'Booking kept' : 'Current booking') : second ? 'Release checked' : 'On hold',
      original ? (declines ? 'green' : 'grey') : second ? 'green' : 'held',
    ],
  ];
  return (
    <>
      <div class="large-date-pair">
        <div class="bridge" />
        {details.map(([date, hour, label, state], j) => {
          const mark = verified ? (j ? second : first) : declines && j;
          const startAt = verified ? (j ? 2.87 : 1.53) : 2.69;
          const scale = mark ? 1 + 0.028 * Math.sin(progress(t, startAt, startAt + 0.55) * Math.PI) : 1;
          const enter = original ? appear(t, j * 0.11, -24 + j * 48, 27, 0.57) : {};
          return (
            <div
              class={'film-paper date-big ' + state}
              style={{
                ...enter,
                transform: (enter.transform || '') + ' scale(' + scale + ')',
                opacity: declines && !j ? 1 - 0.34 * drift(t, 2.7, 3.17) : enter.opacity,
              }}
            >
              <div class="date-title">
                {date}
                <I name={j ? 'CalendarDays' : 'CalendarPlus'} size={32} />
              </div>
              <strong>{hour}</strong>
              <small>Theatre 2 · 45 minutes</small>
              <div class="confirmation">
                <I name={mark ? 'CircleCheck' : original ? 'CalendarCheck2' : 'LockKeyhole'} size={24} />
                {label}
              </div>
            </div>
          );
        })}
        <div class={'bridge-icon' + (link ? ' linked-ok' : '')}>
          <I name={original ? 'ArrowRightLeft' : link ? 'Link2' : 'LockKeyhole'} size={32} />
        </div>
      </div>
      <div class="person-line" style={appear(t, original ? 0.63 : 0.12, 0, 26)}>
        {original ? (
          <Badge id="thandi">{declines ? 'N.D. declines' : 'Offer made to N.D.'}</Badge>
        ) : verified ? (
          <div class={'verified-pill' + (link ? ' ok' : '')}>
            <I name={link ? 'CircleCheck' : 'Link2'} size={24} />
            {link ? 'Both entries linked to CB-024' : 'Checking the hospital record'}
          </div>
        ) : (
          <Badge id="sipho">N.D. accepts · Hospital check due</Badge>
        )}
      </div>
    </>
  );
}
function Calls({ t }) {
  const cards = [
    [
      'thandi',
      'N.D.',
      'Confirm Monday',
      'Check permission and recipient',
      'Mon 16 Mar · 08:00',
      'PhoneOutgoing',
    ],
    [
      'anele',
      'J.R.',
      'Agree a new date',
      'Still on the waiting list',
      'Follow up by Mon 12:00',
      'CalendarClock',
    ],
  ];
  return (
    <div class="film-calls">
      {cards.map(([id, name, title, sub, when, symbol], i) => (
        <div class="film-paper patient-call" style={appear(t, i ? 1.99 : 0.07, i ? 80 : -64, 15, 0.68)}>
          <div class="film-label">
            <I name={symbol} size={25} />
            {name} <span>·</span> {i ? 'CB-012' : 'CB-024'}
          </div>
          <strong>{title}</strong>
          <small>{sub}</small>
          <div class="film-row" style={appear(t, i ? 2.65 : 0.7, 0, 25)}>
            <Face id={id} size={53} />
            <div>
              <b>{data.persons[id].name}</b>
              <small>{when}</small>
            </div>
          </div>
          {i === 1 && (
            <div class="floating-call" style={appear(t, 3.33, 15, 24)}>
              <Face id="thandi" size={35} />
              Thandi to call by 16:00
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
function Register({ t }) {
  const done = t >= 4.82,
    other = t >= 2.17;
  return (
    <div class="film-paper register-proof" style={appear(t, 0, 0, 32)}>
      <div class="date-title">
        <I name="ClipboardCheck" size={26} />
        Theatre register<span>Fictional example</span>
      </div>
      {[
        ['Mon 16 Mar', '08:00', 'N.D.'],
        ['Wed 18 Mar', '10:30', other ? 'Another patient' : 'Open slot'],
      ].map(([day, time, person], i) => (
        <div class={'register-proof-row' + (i && !done ? ' awaiting' : '')}>
          <b>{day}</b>
          <span>{time}</span>
          <span>{person}</span>
          <span>
            <I name={i && !done ? 'Clock3' : 'CircleCheck'} size={23} />
            {i && !done ? (other ? 'Booked' : 'Empty') : 'Completed'}
          </span>
        </div>
      ))}
      <div class="register-outcome">
        <div>
          <small>N.D.’s wait</small>
          <strong>2 days shorter</strong>
        </div>
        <div>
          <small>Verified operations</small>
          <strong style={{ color: done ? 'var(--teal)' : 'var(--ink)' }}>
            {done ? '2 completed' : '1 completed'}
          </strong>
        </div>
      </div>
    </div>
  );
}
function Finish({ t }) {
  const pose = markAt(t);
  const part = (item) => ({ transform: `translate(${item.x} 0)`, opacity: item.opacity });
  return (
    <div class="film-end">
      <svg
        width="106"
        height="106"
        viewBox="-4 -4 108 108"
        style={{ overflow: 'visible' }}
        aria-hidden="true"
      >
        <g transform="rotate(-30 50 50)" strokeLinecap="round" strokeWidth="20" fill="none">
          <path d={paths.sender} stroke="var(--ink)" {...part(pose.sender)} />
          <path d={paths.receiver} stroke="var(--ink)" {...part(pose.receiver)} />
          <rect x="29" y="40" width="42" height="20" rx="10" fill="var(--baton)" {...part(pose.baton)} />
        </g>
      </svg>
      <h1 style={appear(t, 0.18, 0, 21)}>
        Try the list
        <br />
        <em>yourself.</em>
      </h1>
      <b style={appear(t, 0.79, 0, 13)}>
        demo.casebaton.com <I name="ArrowUpRight" size={26} />
      </b>
      <div class="film-print" style={{ opacity: drift(t, 0, 0.47) }} />
    </div>
  );
}
function Slide({ chapter, t }) {
  const n = chapter.index;
  const opacity = [3, 4, 8].includes(n)
    ? 1
    : 1 - 0.88 * drift(t, chapter.duration - 0.22, chapter.duration + 0.09);
  return (
    <div class="film-slide" style={{ opacity }}>
      {n !== 8 && (
        <div class="film-heading" style={appear(t, -0.11, 0, 19, 0.52)}>
          <h1>{chapter.headline}</h1>
        </div>
      )}
      {n === 0 ? (
        <Opening t={t} />
      ) : n === 1 ? (
        <Reserve t={t} />
      ) : n === 2 ? (
        <Readiness t={t} />
      ) : n <= 5 ? (
        <BookingPair n={n} t={t} />
      ) : n === 6 ? (
        <Calls t={t} />
      ) : n === 7 ? (
        <Register t={t} />
      ) : (
        <Finish t={t} />
      )}
    </div>
  );
}
function Film({ time }) {
  const chapter = scenes.findLast((x) => x.start <= time) || scenes[0];
  const n = chapter.index,
    t = time - chapter.start;
  return (
    <>
      <div id="cinema">
        <div class="time-head">
          <span aria-label="CaseBaton" />
          <div class="time-count">
            {n < 8 ? (
              <>
                <I name={sym[n]} size={21} />
                {chapter.chapter}
                <i></i>0{n + 1} / 08
              </>
            ) : (
              'Fictional demonstration'
            )}
          </div>
        </div>
        <div class="time-rule">
          <i style={{ left: (100 * time) / timing.seconds + '%' }} />
        </div>
        <Slide key={n} chapter={chapter} t={t} />
        <div class="label-footer">
          Illustrative workflow <span>·</span> Fictional records
        </div>
      </div>
    </>
  );
}
window.seekFilm = (time) => render(<Film time={time} />, document.getElementById('root'));
window.seekFilm(-1);
