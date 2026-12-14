import { Handoff } from './handoff.jsx';
import { h, Fragment } from 'preact';
import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import { screenDemo, I, Link, Tool, Face, demo, useQuery, useMotion, setView } from './ui.jsx';
import { Capture, screens, ViewShot } from './captures.jsx';
import { roles } from './departments.js';
import data from './example.mjs';
import { paidTotal } from './flow.mjs';

const tabs = {
  today: 'Today',
  sessions: 'Theatre lists',
  opening: 'Earlier offers',
  booking: 'Bookings',
  finance: 'Finance',
  report: 'Reports',
  audit: 'Audit log',
};
const jobs = {
  today: 'Upcoming work',
  sessions: 'Monday’s list',
  opening: 'Monday’s reserve list',
  booking: 'Booking changes',
  finance: 'Payments',
  report: 'Theatre activity',
  audit: 'Change history',
};
export const rand = (minor) =>
  'R' + (minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const stateFor = (r) =>
  r.outcome === 'cancelled_day'
    ? ['Cancelled', 'CircleMinus', 'slate', 'No charge raised']
    : r.finance === 'reconciled'
      ? ['Reconciled', 'CircleCheck', 'green', 'Payment verified']
      : r.finance === 'linked'
        ? ['Payment pending', 'Clock3', 'amber', 'Payment pending · Awaiting remittance']
        : ['Ledger needed', 'Clock3', 'amber', 'Register complete · Ledger needed'];
export function Receipt() {
  const [row, choose] = useState(1),
    ref = useRef(null);
  useMotion(ref, row);
  const item = data.register[row],
    outcome = stateFor(item);
  return (
    <section class="register-zone">
      <div class="wrap">
        <div class="section-intro">
          <h2 id="register-heading" tabIndex="-1">
            Which operations have been paid for?
          </h2>
          <p>Pick a register entry to see how much the finance team can verify.</p>
        </div>
        <div class="reconciliation">
          <div class="register-table">
            <h3>
              Wed 11 Mar <span>·</span> Theatre 2
            </h3>
            <div role="group" aria-label="Theatre register">
              {data.register.map((record, j) => {
                const [name, icon, col] = stateFor(record);
                return (
                  <button
                    type="button"
                    class="register-line"
                    aria-pressed={row === j}
                    data-reg={record.caseId}
                    onClick={() => choose(j)}
                  >
                    <b>{record.caseId}</b>
                    <span>{record.registerRef}</span>
                    <span class={col}>
                      <I name={icon} size={16} />
                      {name}
                    </span>
                    <I name="ChevronRight" size={16} />
                  </button>
                );
              })}
            </div>
          </div>
          <div class="shell payment">
            <div class="receipt" aria-live="polite">
              <div class="receipt-top">
                <I name="ReceiptText" size={23} />
                <h3>{item.caseId}</h3>
                <Face id="marike" size={42} />
              </div>
              <div ref={ref}>
                <strong>
                  {item.amountMinor
                    ? rand(item.amountMinor)
                    : item.outcome === 'cancelled_day'
                      ? 'No charge'
                      : 'No amount yet'}
                </strong>
                <span class={outcome[2]}>{outcome[3]}</span>
                <dl>
                  {[
                    ['Register', item.registerRef],
                    ['Episode', item.episodeRef],
                    [
                      'Ledger',
                      item.ledgerRef || (item.outcome === 'cancelled_day' ? 'Not applicable' : 'Missing'),
                    ],
                    ['Payment verified', rand(paidTotal([item]))],
                  ].map(([name, v]) => (
                    <div>
                      <dt>{name}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <Link href={demo('finance')} cls="inline-demo">
                Open the finance demo
              </Link>
            </div>
          </div>
        </div>
        <p class="data-note">Illustrative register · Five fictional cases</p>
      </div>
    </section>
  );
}
// Each tab has its own address (/product/?view=finance). The page is
// prerendered on Today; the requested view is applied before first paint.
const screenFor = (view) => {
  const screen = ['handoff', 'hold'].includes(view) ? 'booking' : view === 'register' ? 'finance' : view;
  return Object.hasOwn(tabs, screen) ? screen : 'today';
};
export function Product() {
  const [view, setRequested] = useState(null);
  const [name, set] = useState('today'),
    [show, open] = useState(false),
    phone = useQuery('(max-width:680px)'),
    active = useRef(null),
    ref = useRef(null);
  useLayoutEffect(() => {
    const asked = new URLSearchParams(location.search).get('view');
    setRequested(asked);
    set(screenFor(asked));
  }, []);
  useMotion(ref, name);
  const [title, job, role, description] = screens[name],
    id = roles[role].id;
  const pick = (name) => {
    setView('/product/?view=' + name);
    set(name);
  };
  useLayoutEffect(() => {
    const el = active.current,
      list = el?.parentElement;
    if (!list) return;
    list.scrollLeft = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
  }, [name, phone]);
  return (
    <>
      <section class="product-top">
        <div class="wrap">
          <div class="section-intro">
            <h1>Inside the theatre workspace.</h1>
            <p>Explore the screens a team uses to manage an opening, verify a booking and track payment.</p>
          </div>
          <div class="switcher screen-tabs" role="group" aria-label="Select a workspace screen">
            {Object.entries(tabs).map(([key, label]) => (
              <button
                type="button"
                ref={name === key ? active : null}
                data-screen={key}
                aria-pressed={name === key}
                onClick={() => pick(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div class="shell product-stage" data-current={name}>
            <div class="product-inner">
              <div class="shot-title">
                <Face id={id} size={35} />
                <b>{job}</b>
                <span>{jobs[name]}</span>
                <Link href={screenDemo(name)} cls="link">
                  Open demo
                </Link>
                <Tool
                  icon="Maximize2"
                  label={'Enlarge ' + title + ' screenshot'}
                  size={18}
                  onClick={() => open(true)}
                />
              </div>
              <button
                ref={ref}
                class="open-shot"
                type="button"
                aria-haspopup="dialog"
                aria-label={'Inspect ' + title + ' screenshot'}
                onClick={() => open(true)}
              >
                <Capture name={name} phone={phone} />
              </button>
              <div class="shot-caption">
                <div>
                  <p>{description}</p>
                  <small>Workspace capture · Fictional records</small>
                </div>
                <Link href={screenDemo(name)} cls="link">
                  Open demo
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
      <Handoff held={view === 'hold'} />
      <Receipt />
      {show && <ViewShot name={name} close={() => open(false)} />}
    </>
  );
}
