import { h } from 'preact';
import { I, Face } from './ui.jsx';

const changes = [
  ['Current booking', 'Patient accepted', 'ArrowRight', 'Thu 11:12'],
  ['Check release', 'Check booking', 'LockKeyhole', 'Fri 12:06'],
  ['Old slot released', 'New slot booked', 'Link2', 'Fri 12:22'],
];

export function Linked({ uncertain = false, beat = 2 }) {
  const dates = uncertain
    ? [
        ['Fri 20 Mar', '10:00'],
        ['Tue 17 Mar', '12:00'],
      ]
    : [
        ['Thu 19 Mar', '09:45'],
        ['Mon 16 Mar', '12:30'],
      ];
  const state = changes[beat],
    confirmed = !uncertain && beat === 2;
  const owner = beat === 0 ? 'thandi' : 'sipho';
  return (
    <div class={'linked visual' + (!confirmed ? ' unresolved' : '')}>
      <div class="cross-line" />
      <div class="shadow-paper" />
      {dates.map(([day, time], i) => (
        <div class={'timesheet sheet ts-' + i} key={day}>
          <div class="sheet-cap">
            {day}
            <I name={i ? 'CalendarCheck2' : 'CalendarMinus'} />
          </div>
          <strong>{time}</strong>
          <small>Theatre 2</small>
          <div class="sheet-foot in-beat" key={beat}>
            <I name={confirmed ? 'CircleCheck' : 'Clock3'} />
            {uncertain ? 'On hold' : state[i]}
          </div>
        </div>
      ))}
      <div class="sheet exchange">
        <I name={uncertain ? 'Clock3' : state[2]} />
      </div>
      <div class="seal sheet">
        <Face id={owner} size="2.18em" />
        {beat === 0 ? 'Thandi M.' : 'Sipho K.'} <span>·</span> {uncertain ? 'CB-021' : state[3]}
        <I name={confirmed ? 'CheckCheck' : 'Clock3'} />
      </div>
    </div>
  );
}

const phone = [
  ['Clock3', 'Booking changed', '12:06 · CB-016', 'sipho'],
  ['CheckCheck', 'Both dates verified', '12:22 · CB-016', 'sipho'],
  ['PhoneOutgoing', 'Confirm Monday · K.M.', 'CB-016 · Due 14:30', 'thandi'],
];
function Calls({ beat }) {
  const [icon, title, meta, person] = phone[beat];
  return (
    <div class="visual call-scene">
      <div class="cal-sheet sheet">
        <div class="mini-top">
          <I name="CalendarDays" />
          March 2026
        </div>
        <div class="tiny-month" aria-hidden="true">
          {'SMTWTFS'.split('').map((v, j) => (
            <span key={j}>{v}</span>
          ))}
          {Array.from({ length: 31 }, (_, j) => j + 1).map((v) => (
            <b key={v} class={v === 16 ? 'spot' : v === 13 ? 'today' : ''}>
              {v}
            </b>
          ))}
        </div>
      </div>
      <div class="ring sheet in-beat" key={beat}>
        <span class="call-dot">
          <I name={icon} stroke={2.2} />
        </span>
        <div>
          <b>{title}</b>
          <small>{meta}</small>
        </div>
        <Face id={person} size="2.44em" />
      </div>
      <div class="ring sheet jr">
        <span class="call-dot">
          <I name="Phone" stroke={2.2} />
        </span>
        <div>
          <b>Released slot · J.R.</b>
          <small>
            CB-012 <span>·</span> Due 16:00
          </small>
        </div>
        <Face id="thandi" size="2.44em" />
      </div>
    </div>
  );
}
function Staffing({ beat }) {
  return (
    <div class="visual staffing">
      <div class="roster sheet">
        <div class="sheet-cap">
          <I name="CalendarClock" />
          Tue 17 Mar · 11:15
        </div>
        <strong>45 min</strong>
        <small>Theatre 2</small>
        <span key={beat} class="sheet-foot in-beat">
          <I name={['CalendarMinus', 'CircleCheck', 'Clock3'][beat]} />
          {['Slot reported', 'Room checked', 'Awaiting approval'][beat]}
        </span>
      </div>
      <div class="checks sheet">
        <div class="sheet-cap">
          Session checks <span>{beat ? 1 : 0} of 4</span>
        </div>
        <div class="mini-meter">
          <i />
        </div>
        {['Room', 'Surgeon', 'Anaesthesia team', 'Recovery'].map((s, j) => (
          <div class="v-row" key={s}>
            <I name={j || !beat ? 'CircleMinus' : 'CircleCheck'} cls={j || !beat ? '' : 'green'} />
            {s}
          </div>
        ))}
      </div>
      <div class="seal sheet">
        <Face id={beat ? 'lerato' : 'thandi'} size="2.12em" />
        {beat ? 'Lerato N.' : 'Thandi M.'} <span>·</span> {beat ? 'Manager' : '13:52'}
      </div>
    </div>
  );
}
function Followup({ beat }) {
  return (
    <div class="visual case-trail">
      <div class="timeline-sheet sheet">
        <div class="mini-top">
          CB-012 · J.R.<span class="micro-flag">On waiting list</span>
        </div>
        {['Slot released', 'Call attempted', 'Agree a new date'].map((v, i) => (
          <div key={i} class="trail-line in-beat" style={{ visibility: i > beat ? 'hidden' : 'visible' }}>
            <I name={['CircleCheck', 'PhoneMissed', 'CalendarClock'][i]} />
            <span>{v}</span>
            <small>{['Thu 16:40', 'Thu 16:45', 'Mon 12:00'][i]}</small>
          </div>
        ))}
      </div>
      <div class="seal sheet">
        <Face id={beat === 2 ? 'anele' : 'thandi'} size="2.15em" />
        {beat === 2 ? 'Anele D.' : 'Thandi M.'} <span>·</span> {beat === 2 ? 'Practice' : 'Clerk'}
      </div>
    </div>
  );
}
function Clinical({ mode, beat }) {
  const details = {
    surgeon: [
      'CB-026',
      'Mon 16 Mar · 11:45',
      'Procedure and side',
      'Eye',
      'Left eye',
      'Hospital list',
      'Clinical reference',
      'Still needed',
      'Dr L. Botha',
      'botha',
    ],
    anaesthetist: [
      'CB-019',
      'Mon 16 Mar · 10:15',
      'Anaesthesia review',
      'CalendarClock',
      '25 March',
      'Previous date',
      'New admission',
      'Recheck 16 March',
      'Dr R. Pillay',
      'pillay',
    ],
    pharmacy: [
      'CB-027',
      'Tue 17 Mar · 08:00',
      'Lens reservation',
      'PackageCheck',
      'Toric IOL',
      'On order',
      'Supplier estimate',
      'Tue 07:00',
      'Joseph T.',
      'joseph',
    ],
  };
  const [id, date, heading, icon, line, sub, field, value, name, person] = details[mode];
  return (
    <div class={'visual clinical ' + mode}>
      <div class="mini-record sheet">
        <div class="sheet-cap">
          {heading}
          <I name="ClipboardList" />
        </div>
        <div class="ref">{id}</div>
        <small>{date}</small>
        <div class="sheet-foot">
          <I name="Clock3" />
          Check pending
        </div>
      </div>
      {beat > 0 && (
        <div class="clinical-tile sheet in-beat">
          <span class="orb">
            <I name={icon} />
          </span>
          <div>
            <b>{line}</b>
            <small>{sub}</small>
          </div>
        </div>
      )}
      {beat > 1 && (
        <div class="clinical-tile tile-detail sheet in-beat">
          <div>
            <small>{field}</small>
            <b>{value}</b>
          </div>
        </div>
      )}
      <div class="seal sheet">
        <Face id={person} size="2.1em" />
        {name}
      </div>
    </div>
  );
}

export function MoneyScene({ beat = 2 }) {
  return (
    <div class="visual finance-scene">
      <div class="sheet receipt-mini">
        <div class="sheet-cap">
          <I name="ReceiptText" />
          Hospital ledger
        </div>
        <small>{beat ? 'LG-30211' : 'Find EP-7710'}</small>
        <strong key={beat} class="in-beat">
          {beat ? 'R18,450.00' : 'R —'}
        </strong>
        <div class="barcode" />
      </div>
      <div class="sheet register-mini">
        <div class="sheet-cap">
          <I name="ClipboardCheck" />
          Register
        </div>
        <small>REG-0311-01</small>
        <b>CB-001 · EP-7710</b>
        <div class="sheet-foot">
          <I name="CircleCheck" />
          Completed
        </div>
      </div>
      <div class="seal sheet">
        <Face id="marike" size="2.16em" />
        Marike V.<span>·</span>
        {['Match episode', 'Check payment', 'Reconciled'][beat]}
        <I name={beat === 2 ? 'CheckCheck' : 'ArrowRight'} />
      </div>
    </div>
  );
}
function Audit({ beat }) {
  return (
    <div class="visual audit-scene">
      <div class="audit-stack">
        {['Booking changed', 'Both dates verified'].slice(0, beat + 1).map((s, j) => (
          <div key={j} class="audit-event sheet in-beat">
            <span class="orb">
              <I name={j ? 'CalendarCheck2' : 'ArrowRightLeft'} />
            </span>
            <div>
              <b>{s}</b>
              <small>Sipho K. · CB-016</small>
            </div>
            <span>{j ? '12:22' : '12:06'}</span>
          </div>
        ))}
      </div>
      <div class="seal sheet" key={beat}>
        <I name={beat === 2 ? 'LockKeyhole' : 'History'} />
        {['HB-55120', 'M-3 · CB-016', 'Audit history · Read only'][beat]}
      </div>
    </div>
  );
}

const views = {
  clerk: Calls,
  manager: Staffing,
  booker: Linked,
  practice: Followup,
  finance: MoneyScene,
  admin: Audit,
};
export function Scene({ role, beat }) {
  const View = views[role] || Clinical;
  return <View mode={role} beat={beat} />;
}
