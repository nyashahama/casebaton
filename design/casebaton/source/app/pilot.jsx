import { h, Fragment } from 'preact';
import { useState, useRef } from 'preact/hooks';
import { I, Link, Button, useMotion } from './ui.jsx';
import { completed, annual } from './flow.mjs';
import { Questions } from './shell.jsx';
import { rand } from './product.jsx';

const outcomes = {
  empty: [
    'Empty',
    'No second patient',
    'CalendarMinus',
    'CircleMinus',
    'neutral',
    'N.D. had surgery earlier. The other slot went unused.',
  ],
  booked: [
    'Booked',
    'Another patient',
    'CalendarDays',
    'Clock3',
    'new',
    'The second patient has a booking. Their operation still needs a register entry.',
  ],
  completed: [
    'Completed',
    'Another patient',
    'CalendarCheck2',
    'CircleCheck',
    'done',
    'The register verifies two operations. Compare similar staffed sessions before attributing a gain to the move.',
  ],
};
export function Wednesday({ compact = false }) {
  const [status, select] = useState('booked'),
    card = useRef(null);
  const count = completed(status),
    [title, patient, icon, symbol, cls, description] = outcomes[status];
  useMotion(card, status);
  return (
    <div class={'pilot-widget' + (compact ? ' compact' : '')}>
      <div class="shell">
        <div class="pilot-count">
          <div class="pilot-title">
            <I name="CalendarDays" size={21} />
            <b>Theatre 2</b>
            <small>Illustrative week</small>
          </div>
          <div class="pilot-body">
            <div class="pilot-dates">
              <div class="sample-day done">
                <div>
                  <b>Mon 16 Mar</b>
                  <I name="CalendarCheck2" size={19} />
                </div>
                <strong>08:00</strong>
                <small>N.D. · CB-024</small>
                <span>
                  <I name="CircleCheck" size={16} />
                  Completed
                </span>
              </div>
              <div class={'sample-day ' + cls} ref={card}>
                <div>
                  <b>Wed 18 Mar</b>
                  <I name={icon} size={19} />
                </div>
                <strong>10:30</strong>
                <small>{patient}</small>
                <span>
                  <I name={symbol} size={16} />
                  {title}
                </span>
              </div>
            </div>
            <h2>What happened to Wednesday’s slot?</h2>
            <div class="switcher" role="group" aria-label="Wednesday outcome">
              {Object.entries(outcomes).map(([key, v]) => (
                <button
                  key={key}
                  type="button"
                  data-result={key}
                  aria-pressed={key === status}
                  onClick={() => select(key)}
                >
                  {v[0]}
                </button>
              ))}
            </div>
          </div>
          <div class="totals" aria-live="polite">
            <div>
              <b>2 days earlier</b>
              <span>For N.D.</span>
            </div>
            <div>
              <b data-total={count}>
                {count} {count === 1 ? 'operation' : 'operations'}
              </b>
              <span>Verified in the register</span>
            </div>
          </div>
        </div>
      </div>
      <p class="widget-note" aria-live="polite">
        {description}
      </p>
    </div>
  );
}
const defaults = ['2', '45', '48', ''];
const fields = [
  ['slots', 'Unfilled slots per week', 'Enter a whole number from 0 to 10,000.'],
  ['duration', 'Minutes per slot', 'Enter 1 to 1,440 minutes.'],
  ['weeks', 'Weeks per year', 'Enter 1 to 52 weeks.'],
  ['rate', 'Rand per minute', 'Use a positive amount with up to two decimal places, or leave this blank.'],
];
const number = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
function Capacity() {
  const [values, set] = useState(defaults),
    result = annual(values);
  const bad = fields.map((_, i) => !annual(defaults.map((v, j) => (i === j ? values[j] : v))));
  const patch = (i, value) => set((v) => v.map((before, j) => (j === i ? value : before)));
  return (
    <section id="time" tabIndex="-1" class="wrap capacity">
      <div class="capacity-head">
        <span class="kicker">
          <I name="Calculator" />
          Capacity calculator
        </span>
        <h2>How much theatre time goes unused?</h2>
        <p>
          Use a typical week and include turnover in your slot length. Add the hospital’s cost per minute if
          you know it.
        </p>
        <p class="private-line">
          <I name="LockKeyhole" size={16} />
          These figures stay on this page.
        </p>
      </div>
      <div class="capacity-form">
        <div class="inputs">
          {fields.map(([key, title, warning], i) => (
            <div>
              <label for={'val-' + key}>
                {title}
                {i === 3 ? <small>Optional</small> : null}
              </label>
              <input
                name={key}
                type="text"
                id={'val-' + key}
                inputMode={i === 3 ? 'decimal' : 'numeric'}
                spellcheck="false"
                autoComplete="off"
                aria-invalid={bad[i] ? 'true' : 'false'}
                aria-describedby={bad[i] ? 'err-' + key : null}
                value={values[i]}
                placeholder={i === 3 ? 'R —' : null}
                onInput={(e) => patch(i, e.currentTarget.value)}
              />
              {bad[i] && (
                <small role="alert" id={'err-' + key}>
                  {warning}
                </small>
              )}
            </div>
          ))}
        </div>
        <div class="capacity-result" aria-live="polite">
          {result ? (
            <>
              <div>
                <strong>
                  {number(result.hours)} {result.hours === 1 ? 'hour' : 'hours'}
                </strong>
                <span>{number(result.minutes)} unfilled minutes per year</span>
              </div>
              {result.cost !== null && (
                <div>
                  <strong>{rand(result.cost)}</strong>
                  <span>Illustrative cost of this time</span>
                </div>
              )}
            </>
          ) : (
            <span>Check the highlighted figures to see the estimate.</span>
          )}
        </div>
        <div class="capacity-foot">
          <p>
            The estimate measures unused time. A pilot is needed to measure any savings or extra operations.
          </p>
          <Button cls="link reset-numbers" icon="RotateCcw" lead onClick={() => set([...defaults])}>
            Reset
          </Button>
        </div>
      </div>
    </section>
  );
}
const stages = [
  [
    'Choose one list',
    'Identify the list owner, clinical sponsor, practice coordinator and finance reviewer. Agree how you will count staffed sessions, cancellations, completed operations and confirmed payments.',
  ],
  [
    'Rehearse with fictional cases',
    'Try an earlier offer, a decline, an identity mismatch and an interrupted booking change. Walk through both calls, including what happens when nobody answers.',
  ],
  [
    'Compare with the current process',
    'Once the facility has authorised access, compare a read-only import with the official list. Resolve differences in identity, dates and evidence before anyone acts on a case.',
  ],
  [
    'Supervise the first offers',
    'Name a duty lead. Have the hospital booker check both dates in the official system. Pause new offers when records disagree or ownership is unclear.',
  ],
  [
    'Review similar sessions',
    'Include staffed sessions with no operations. Compare waiting time, repeat cancellations, operations completed, staffing hours and costs. Check what happened to the places patients left behind.',
  ],
  [
    'Decide whether to connect systems',
    'Direct integration is optional. Agree what the connection should do and test lost replies, duplicate requests and recovery with hospital IT.',
  ],
];
export function Pilot() {
  return (
    <>
      <section class="split-hero pilot">
        <div class="wrap split-inner">
          <div class="split-copy">
            <span class="kicker">
              <I name="Hospital" />
              Hospital pilot
            </span>
            <h1>
              What happened to <em>Wednesday?</em>
            </h1>
            <p>
              In this example, moving N.D. to Monday saved two days of waiting. To find out whether the
              theatre did more work, follow the slot that opened up on Wednesday.
            </p>
            <Link href="#/contact/?topic=pilot" cls="go primary">
              Plan a pilot walkthrough
            </Link>
            <small>Use fictional records for the first rehearsal.</small>
          </div>
          <Wednesday />
        </div>
      </section>
      <Questions
        title="How a pilot works"
        sub="Start with one team. Agree when to pause and what evidence the hospital needs before expanding."
        action="Review access and recovery"
        href="#/security/"
        items={stages}
      />
      <Capacity />
    </>
  );
}
