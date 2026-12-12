import { Suspense, useState } from 'react';
import { useStore, sessionOf } from '../data/store';
import { person } from '../data/seed';
import { ago, at, dayTime, longDay, time } from '../data/time';
import type { Duty as Assignment, Opening } from '../data/types';
import { Link, useSearch } from '../router';
import { Btn, Card, Check, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { lazyView } from './lazy-view';
import { Today } from './Today';
import { LiveDuty, LiveReviews } from './manager-live';
import { OpeningPill, isOpen } from './common';

const DemoReports = lazyView(() => import('./demo-reports').then(module => module.DemoReports));
const LiveReports = lazyView(() => import('./financeReports').then(module => module.LiveReports));

/* ---------- Today ---------- */

export const ManagerToday = () => <Today role="manager" />;

/* ---------- Releases ---------- */

export function Releases() {
  const { state } = useStore();
  const target = useSearch().get('release');
  const matches = state.openings.filter(o => target === null || o.id === target);
  const reported = matches.filter((o) => o.state === 'reported');
  const decided = matches.filter((o) => o.state !== 'reported');
  return (
    <>
      <PageHead title="Releases" sub="Time comes off the list when a patient is released. Confirm the room and team can still operate before anyone is offered it." />
      {target !== null && <Link className="link" to="/manager/releases">Show all releases</Link>}
      {!matches.length && target !== null ? <Empty icon="calendar" title="This release is no longer available" /> : !reported.length && target === null ? <Empty title="No releases waiting">New releases appear here when the clerk reports them.</Empty> : reported.map((o) => <ReleaseCard key={o.id} o={o} />)}
      {!!decided.length && <Section title="Decided">
        <div className="rows">
          {decided.map((o) => (
            <div key={o.id} className="row">
              <span className="row-icon"><Icon name="calendar" size={14} /></span>
              <span className="row-main"><strong className="num">{dayTime(o.start)} · {o.minutes} min</strong><small>{o.state === 'returned' ? o.note : `Approved by ${o.approvedBy} ${o.approvedAt ? ago(o.approvedAt, state.clock) : ''}`}</small></span>
              <OpeningPill state={o.state} />
            </div>
          ))}
        </div>
      </Section>}
    </>
  );
}

function ReleaseCard({ o }: { o: Opening }) {
  const { state, act } = useStore();
  const s = sessionOf(state, o.sessionId);
  const [duration, setDuration] = useState(String(o.minutes));
  const minutes = Number(duration);
  const valid = minutes >= 15 && minutes <= o.minutes && minutes % 5 === 0;
  const [latest, setLatest] = useState(o.latestOffer);
  const [returning, setReturning] = useState(false);
  const [why, setWhy] = useState('');
  const closeReturn = () => { setReturning(false); setWhy(''); };
  const confirmed = Object.values(o.checks).filter(Boolean).length;
  const checks: [keyof Opening['checks'], string][] = [
    ['room', `${s.theatre} is still available ${time(o.start)}–${time(o.start + o.minutes)}`],
    ['surgeon', `${person(s.surgeonId).name} can operate in the released time`],
    ['anaesthesia', 'Anaesthesia cover confirmed for the interval'],
    ['recovery', 'Recovery has capacity for one more day case'],
  ];
  const latestOptions = [at(1, '12:00'), at(2, '12:00'), at(3, '12:00'), o.start - 120].filter((m, i, a) => a.indexOf(m) === i && m < o.start);
  return (
    <Card className="release">
      <div className="release-head">
        <div>
          <p className="eyebrow"><Pill tone="warn">Awaiting you</Pill><span className="num">{o.id}</span></p>
          <h2 className="release-title num">{longDay(o.start)}, {time(o.start)}</h2>
          <p className="muted">{s.theatre} · {person(s.surgeonId).name} · {o.reason} · reported by {o.reportedBy} {ago(o.reportedAt, state.clock)}</p>
        </div>
      </div>
      <div className="release-body">
        <h3 className="check-heading">Staffing and capacity <span>{confirmed} of {checks.length} confirmed</span></h3>
        <div className="verify">
          {checks.map(([k, label]) => <Check key={k} checked={o.checks[k]} onChange={() => act.toggleOpeningCheck(o.id, k)}>{label}</Check>)}
        </div>
        <div className="form-row">
          <Field label="Usable staffed minutes" hint={valid ? `Up to ${o.minutes} minutes after turnover.`
            : <span className="field-error" role="alert">Enter 15 to {o.minutes} minutes in steps of 5.</span>}>
            <input type="number" className="num" min={15} max={o.minutes} step={5} value={duration} aria-invalid={!valid} onChange={(e) => setDuration(e.target.value)} />
          </Field>
          <Field label="Latest safe offer time" hint="After this, the time goes back to the hospital.">
            <select value={latest} onChange={(e) => setLatest(Number(e.target.value))}>
              {latestOptions.map((m) => <option key={m} value={m}>{dayTime(m)}</option>)}
            </select>
          </Field>
        </div>
        <p className="foot"><Icon name="users" size={12} />D.L.’s follow-up stays open with Naidoo Eye Practice whatever you decide.</p>
      </div>
      <div className="actions">
        <Btn variant="primary" icon="check" disabled={confirmed !== checks.length || !valid} onClick={() => act.approveOpening(o.id, minutes, latest)}>Approve opening</Btn>
        <Btn variant="ghost" onClick={() => setReturning(true)}>Return the time to the hospital</Btn>
      </div>
      <Modal open={returning} onClose={closeReturn} title="Return the time to the hospital" sub="No offer can be made against returned time."
        footer={<><span className="grow" /><Btn variant="ghost" onClick={closeReturn}>Cancel</Btn>
          <Btn variant="danger" disabled={why.trim().length < 6} onClick={() => { act.returnOpening(o.id, why.trim()); closeReturn(); }}>Return time</Btn></>}>
        <Field label="Reason" hint="Use at least 6 characters."><textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example, anaesthetist unavailable after 11:00" /></Field>
      </Modal>
    </Card>
  );
}

/* ---------- Duty and handover ---------- */

function DemoDutyRow({ assignment }: { assignment: Assignment }) {
  const { state, act } = useStore();
  const [owner, setOwner] = useState(assignment.staff);
  const eligible = state.members.filter(m => m.status === 'active' && (
    assignment.duty.includes('booker') ? m.role === 'booker'
      : assignment.duty.includes('Clinical') ? m.role === 'surgeon' : m.role === 'clerk' || m.role === 'manager'
  ));
  const covered = eligible.some(m => m.staffId === assignment.staff);
  const editing = owner !== assignment.staff;
  return <div className="row duty-row">
    <span className="row-icon"><Icon name="users" /></span>
    <span className="row-main">
      <strong>{assignment.duty}</strong>
      <small>{assignment.until}</small>
      {!covered && <small className="move-caution">Current owner unavailable</small>}
    </span>
    {covered && eligible.length === 1 ? <strong className="duty-name">{eligible[0].name}</strong>
      : <select aria-label={`${assignment.duty} owner`} value={owner} onChange={e => setOwner(e.target.value)}>
        {!covered && <option value={assignment.staff} disabled>Choose a new owner</option>}
        {eligible.map(m => <option key={m.staffId} value={m.staffId}>{m.name}</option>)}
      </select>}
    {editing && <div className="duty-edit">
      <span className="small muted">Currently assigned to {person(assignment.staff).name}</span>
      <span className="actions">
        <Btn size="sm" variant="ghost" onClick={() => setOwner(assignment.staff)}>Cancel</Btn>
        <Btn size="sm" variant="primary" onClick={() => act.setDuty(assignment.id, owner)}>Assign duty</Btn>
      </span>
    </div>}
  </div>;
}

export function Duty() {
  const { state, act, api } = useStore();
  const [note, setNote] = useState(state.handover);
  const carried = state.moves.filter(m => m.state === 'unknown' || m.state === 'submitted');
  const unowned = state.tasks.filter((t) => isOpen(t) && !t.ownerId);
  if (api) return <LiveDuty api={api} />;
  return (
    <>
      <PageHead title="Duty and handover" sub="Every overdue task escalates to the person on duty. Uncertain moves stay visible across the shift change." />
      <div className="split">
        <div className="split-main">
          <Section title="Duty roster" note="Theatre 2">
            <div className="rows">
              {state.duty.map(d => <DemoDutyRow key={d.id} assignment={d} />)}
            </div>
          </Section>
          <Section title="Handover note" note="Visible to the next shift">
            <textarea className="handover" aria-label="Shift handover" rows={5} value={note} onChange={e => setNote(e.target.value)} />
            <div className="actions">
              <Btn variant="primary" disabled={note === state.handover} onClick={() => act.setHandover(note)}>Save handover note</Btn>
              {note !== state.handover && <Btn variant="ghost" onClick={() => setNote(state.handover)}>Discard edits</Btn>}
            </div>
          </Section>
        </div>
        <aside className="split-side">
          <Section title="Carried over">
            {!carried.length ? <Empty title="No moves awaiting verification" /> : <div className="rows">
              {carried.map(m => (
                <Link key={m.id} to={`/manager/moves/${m.id}`} rememberOrigin className="row row-btn">
                  <span className="row-icon is-warn"><Icon name="handoff" size={14} /></span>
                  <span className="row-main"><strong>{m.id} · <span className="ref">{m.caseId}</span></strong><small>{m.state === 'unknown' ? 'Reply missing · both places held' : 'Checking both ends'}</small></span>
                </Link>
              ))}
            </div>}
            {unowned.length ? <Notice tone="warn"><Link className="link" to="/manager/worklist">Review unassigned tasks ({unowned.length})</Link></Notice>
              : <p className="duty-coverage"><Icon name="check" size={15} />Every open task has a named owner.</p>}
          </Section>
        </aside>
      </div>
    </>
  );
}

/* ---------- Priority reviews ---------- */

export function Reviews() {
  const { state, act, api } = useStore();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const target = useSearch().get('review');
  const matches = state.overrides.filter(o => target === null || o.id === target);
  if (api) return <LiveReviews api={api} role="manager" />;
  return (
    <>
      <PageHead title="Priority reviews" sub="Offering someone ahead of a higher-priority, eligible patient needs a reason. Each one is reviewed here." />
      <div className="stack">
        {target !== null && <Link className="link" to="/manager/reviews">Show all reviews</Link>}
        {!matches.length && <Empty icon="search" title={target === null ? 'No priority reviews yet' : 'This priority review is no longer available'} />}
        {matches.map((o) => (
          <Card key={o.id} className="priority-review">
            <div className="review-head">
              <span className="num muted">{o.id} · {dayTime(o.at)}</span>
              <Pill tone={o.state === 'open' ? 'warn' : o.state === 'accepted' ? 'ok' : 'info'}>{o.state === 'open' ? 'To review' : o.state === 'accepted' ? 'Accepted' : 'Queried'}</Pill>
            </div>
            <KV items={[['Opening', o.opening], ['Offered to', o.chosen], ['Ahead of', o.skipped], ['Offered by', o.by], ['Reason given', o.reason]]} />
            {o.state === 'open' ? (
              <div className="review-act">
                <Field label="Review note"><input placeholder="Required for a query" value={notes[o.id] ?? ''} onChange={(e) => setNotes({ ...notes, [o.id]: e.target.value })} /></Field>
                <Btn variant="primary" onClick={() => act.reviewOverride(o.id, 'accepted', notes[o.id]?.trim() || '')}>Accept</Btn>
                <Btn disabled={!notes[o.id]?.trim()} onClick={() => act.reviewOverride(o.id, 'queried', notes[o.id].trim())}>Query</Btn>
              </div>
            ) : <p className="muted small review-note">{o.reviewNote}</p>}
          </Card>
        ))}
      </div>
    </>
  );
}

/* ---------- Reports ---------- */

export function Reports({ audience = 'manager' }: { audience?: 'manager' | 'finance' }) {
  const { api } = useStore();
  if (__LIVE_WORKSPACE__) return api ? <LiveReports api={api} /> : null;
  return <Suspense fallback={<p className="loading-work" role="status">Loading report…</p>}>
    <DemoReports audience={audience} />
  </Suspense>;
}
