// Product screens for the marketing site. Every case, name and date is
// fictional. Patients appear as a case reference and initials, the way
// shared worklists mask identity in the product design.
import type { ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Dot, Mark, Pill } from '../components/ui';

export type ScreenId = 'worklist' | 'reserve' | 'move' | 'call';

const sidebar: { id: ScreenId | 'none'; icon: IconName; label: string; count?: number }[] = [
  { id: 'worklist', icon: 'inbox', label: 'Worklist', count: 6 },
  { id: 'reserve', icon: 'calendar', label: 'Openings', count: 1 },
  { id: 'move', icon: 'handoff', label: 'Moves', count: 1 },
  { id: 'call', icon: 'phone', label: 'Calls', count: 2 },
];

export function AppFrame({ active, children, label }: { active: ScreenId; children: ReactNode; label?: string }) {
  return (
    <div className="app" role="img" aria-label={label ?? 'CaseBaton product screen with fictional case data'}>
      <aside className="app-side" aria-hidden="true">
        <div className="app-brand"><Mark size={14} /><span>CaseBaton</span></div>
        <div className="app-nav">
          <span className="app-nav-item"><Icon name="home" size={14} />Today</span>
          {sidebar.map((item) => (
            <span key={item.id} className={`app-nav-item ${item.id === active ? 'is-active' : ''}`}>
              <Icon name={item.icon} size={14} />{item.label}
              {item.count ? <em>{item.count}</em> : null}
            </span>
          ))}
        </div>
        <p className="app-side-label">Theatre 2</p>
        <div className="app-nav">
          <span className="app-nav-item"><Icon name="users" size={14} />Reserve list</span>
          <span className="app-nav-item"><Icon name="pulse" size={14} />Activity</span>
        </div>
        <div className="app-user">
          <span className="app-avatar">TM</span>
          <span><strong>Thandi M.</strong><small>Theatre coordinator</small></span>
        </div>
      </aside>
      <div className="app-main" aria-hidden="true">
        <div className="app-top">
          <span className="app-search"><Icon name="search" size={13} />Search cases, sessions, people</span>
          <span className="app-sync"><Dot tone="ok" />Hospital list checked 14:08</span>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- 01 Worklist ---------- */

const tasks = [
  { due: 'Overdue', tone: 'risk', title: 'Confirm Monday release is staffed', who: 'Theatre manager', ref: 'TH2 · Mon 08:00' },
  { due: '14:30', tone: 'warn', title: 'Funding authorisation to verify', who: 'Funding liaison', ref: 'CB-031 · L.K.' },
  { due: '15:00', tone: 'info', title: 'Lens availability for right eye', who: 'Pharmacy and stock', ref: 'CB-024 · N.D.' },
  { due: '16:15', tone: 'plain', title: 'Anaesthesia review attested', who: 'Anaesthesia team', ref: 'CB-019 · P.S.' },
] as const;

export function WorklistScreen() {
  return (
    <div className="scr">
      <div className="scr-head">
        <div>
          <p className="scr-title">Good afternoon, Thandi.</p>
          <p className="scr-sub">Friday 13 March · Theatre 2 · 6 open tasks</p>
        </div>
      </div>
      <div className="scr-stats">
        {[
          ['Openings', '1', 'Mon 08:00 released'],
          ['Offers out', '0', 'One at a time'],
          ['Moves pending', '1', 'Both places held'],
          ['Calls due', '2', 'After verification'],
        ].map(([label, value, note]) => (
          <div className="scr-stat" key={label}>
            <span className="scr-stat-label">{label}</span>
            <span className="scr-stat-value num">{value}</span>
            <span className="scr-stat-note">{note}</span>
          </div>
        ))}
      </div>
      <p className="scr-section">Due first</p>
      <div className="scr-rows">
        {tasks.map((task) => (
          <div className="scr-row" key={task.title}>
            <span className={`scr-due scr-due-${task.tone} num`}>{task.due}</span>
            <span className="scr-row-main"><strong>{task.title}</strong><small>{task.ref}</small></span>
            <span className="scr-owner">{task.who}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- 02 Opening and reserve list ---------- */

const reserve = [
  { ref: 'CB-024', who: 'N.D.', eye: 'Right', state: 'ready', note: 'Funding, lens, team and anaesthesia verified for Monday' },
  { ref: 'CB-031', who: 'L.K.', eye: 'Left', state: 'blocked', note: 'Funding authorisation not yet verified for the new date' },
  { ref: 'CB-027', who: 'M.V.', eye: 'Right', state: 'blocked', note: 'Lens model not in stock until Tuesday' },
  { ref: 'CB-019', who: 'P.S.', eye: 'Left', state: 'blocked', note: 'Anaesthesia review needs recheck for date change' },
] as const;

export function ReserveScreen() {
  return (
    <div className="scr">
      <div className="scr-head">
        <div>
          <p className="scr-title">Monday 16 March, 08:00</p>
          <p className="scr-sub">Theatre 2 · 45 minutes released · room and team staffed</p>
        </div>
        <Pill tone="signal">Opening</Pill>
      </div>
      <p className="scr-section">Screened reserve list <span>clinical priority order</span></p>
      <div className="scr-rows">
        {reserve.map((row, index) => (
          <div className={`scr-row scr-reserve ${row.state === 'ready' ? 'is-ready' : ''}`} key={row.ref}>
            <span className="scr-rank num">{index + 1}</span>
            <span className="scr-row-main">
              <strong>{row.ref} · {row.who} <em>{row.eye} eye</em></strong>
              <small>{row.note}</small>
            </span>
            {row.state === 'ready'
              ? <span className="scr-action">Offer</span>
              : <Pill tone="plain">Excluded</Pill>}
          </div>
        ))}
      </div>
      <p className="scr-foot"><Icon name="lock" size={12} />One offer at a time. A decline keeps the patient’s existing place.</p>
    </div>
  );
}

/* ---------- 03 Move ---------- */

const moveStates = [
  { label: 'Prepared', state: 'done' },
  { label: 'Submitted', state: 'done' },
  { label: 'Unknown', state: 'warn' },
  { label: 'Confirmed', state: 'next' },
] as const;

export function MoveScreen() {
  return (
    <div className="scr">
      <div className="scr-head">
        <div>
          <p className="scr-title">Move CB-024 · N.D.</p>
          <p className="scr-sub">Wednesday 18 March → Monday 16 March · booker: Sipho K.</p>
        </div>
        <Pill tone="warn">Reply missing</Pill>
      </div>
      <ol className="scr-track">
        {moveStates.map((step) => (
          <li key={step.label} className={`is-${step.state}`}><span className="scr-track-dot" />{step.label}</li>
        ))}
      </ol>
      <div className="scr-held">
        <div className="scr-slot">
          <span className="scr-slot-label">Original place</span>
          <strong>Wed 18 Mar · 10:30</strong>
          <span className="scr-slot-state"><Icon name="lock" size={12} />Held</span>
        </div>
        <div className="scr-slot">
          <span className="scr-slot-label">Offered place</span>
          <strong>Mon 16 Mar · 08:00</strong>
          <span className="scr-slot-state"><Icon name="lock" size={12} />Held</span>
        </div>
      </div>
      <p className="scr-section">Verify both ends in the hospital record</p>
      <ul className="scr-verify">
        <li className="is-done"><Icon name="check" size={13} />New booking visible on Monday’s list</li>
        <li><span className="scr-box" />Wednesday booking released</li>
        <li><span className="scr-box" />Both records linked to the same change</li>
      </ul>
      <p className="scr-foot"><Icon name="users" size={12} />Duty owner assigned 14:09. No patient call until confirmed.</p>
    </div>
  );
}

/* ---------- 04 Call ---------- */

export function CallScreen() {
  return (
    <div className="scr">
      <div className="scr-head">
        <div>
          <p className="scr-title">Call N.D. about Monday</p>
          <p className="scr-sub">Move confirmed 14:22 · both ends verified by Sipho K.</p>
        </div>
        <Pill tone="ok">Ready to call</Pill>
      </div>
      <div className="scr-checks">
        <span><Icon name="check" size={13} />Recipient matches record</span>
        <span><Icon name="check" size={13} />No contact holds</span>
        <span><Icon name="check" size={13} />Preferred language: isiZulu</span>
      </div>
      <figure className="scr-script">
        <figcaption>Scripted wording · confirmed move</figcaption>
        <blockquote>“The hospital has confirmed your operation on Monday 16 March. Please arrive at 07:00. Your Wednesday booking has been released.”</blockquote>
      </figure>
      <div className="scr-outcomes">
        {['Reached, accepted', 'Reached, needs time', 'No answer', 'Wrong number'].map((label, index) => (
          <span key={label} className={index === 0 ? 'is-picked' : ''}>{label}</span>
        ))}
      </div>
    </div>
  );
}

export const screens: Record<ScreenId, () => ReactNode> = {
  worklist: WorklistScreen,
  reserve: ReserveScreen,
  move: MoveScreen,
  call: CallScreen,
};
