import { useState } from 'react';
import { useStore, sessionOf } from '../data/store';
import { person, staff } from '../data/seed';
import { ago, dayLabel, dayTime, greeting, longDay, time, at } from '../data/time';
import type { Opening, Task } from '../data/types';
import { Link } from '../router';
import { Btn, Card, Check, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section, Stats, Dot } from '../ui/ui';
import { Bars } from '../ui/Bars';
import { LiveReports } from './financeReports';
import { OpeningPill, TaskRow, TaskSheet, byDue, isOpen } from './common';

/* ---------- Today ---------- */

export function ManagerToday() {
  const { state, me, api } = useStore();
  const [sel, setSel] = useState<Task | null>(null);
  const open = state.tasks.filter(isOpen);
  const overdue = open.filter((t) => t.due < state.clock).sort(byDue);
  const releases = state.openings.filter((o) => o.state === 'reported');
  const reviews = state.overrides.filter((o) => o.state === 'open');
  const unknown = state.moves.filter((m) => m.state === 'unknown');
  if (api) {
    const openings = state.operations?.openings;
    const moves = state.operations?.moves;
    const releaseTasks = open.filter((task) => task.kind === 'followup' && task.live?.bookingId);
    return <>
      <PageHead title={`${greeting(state.clock)}, ${me.name}.`} sub={longDay(state.clock)} />
      <Stats items={[
        { label: 'Staffed openings', value: openings?.length ?? '—', to: '/manager/releases' },
        { label: 'Overdue assigned tasks', value: overdue.length, to: '/manager/worklist', tone: overdue.length ? 'risk' : undefined },
        { label: 'Moves in the queue', value: moves?.length ?? '—', to: '/manager/moves' },
      ]} />
      <Section title="Release follow-up">
        {releaseTasks.length ? <div className="rows">{releaseTasks.map((task) =>
          <TaskRow key={task.id} t={task} onOpen={() => setSel(task)} />)}</div> : <Empty title="No assigned release follow-ups" />}
      </Section>
      <Section title="Overdue assigned work">
        {overdue.length ? <div className="rows">{overdue.map((task) =>
          <TaskRow key={task.id} t={task} onOpen={() => setSel(task)} />)}</div> : <Empty title="No overdue tasks" />}
      </Section>
      <TaskSheet task={sel} onClose={() => setSel(null)} canManage />
    </>;
  }
  return (
    <>
      <PageHead title={`${greeting(state.clock)}, ${me.name.split(' ')[0]}.`} sub={<>{longDay(state.clock)} · Theatre 2 · {open.length} open tasks across all owners</>} />
      <Stats items={[
        { label: 'Releases to verify', value: releases.length, note: releases[0] ? `${dayLabel(releases[0].start)} ${time(releases[0].start)}` : 'None waiting', to: '/manager/releases', tone: releases.length ? 'warn' : undefined },
        { label: 'Overdue tasks', value: overdue.length, note: 'Escalated to duty', to: '/manager/worklist', tone: overdue.length ? 'risk' : undefined },
        { label: 'Priority reviews', value: reviews.length, note: 'Offers out of order', to: '/manager/reviews' },
        { label: 'Replies missing', value: unknown.length, note: 'Both places held', to: '/manager/moves', tone: unknown.length ? 'warn' : undefined },
      ]} />
      <div className="split">
        <div className="split-main">
          <Section title="Needs your decision">
            {releases.length + reviews.length === 0 ? <Empty title="Nothing waiting on you" /> : (
              <div className="rows">
                {releases.map((o) => (
                  <Link key={o.id} to="/manager/releases" className="row row-btn">
                    <span className="row-icon is-warn"><Icon name="calendar" size={14} /></span>
                    <span className="row-main"><strong>Confirm {dayLabel(o.start)} {time(o.start)} is staffed</strong><small>{o.minutes} minutes · {o.reason}</small></span>
                    <span className="row-owner">Reported {ago(o.reportedAt, state.clock)}</span>
                    <Icon name="chevron" size={13} className="row-go" />
                  </Link>
                ))}
                {reviews.map((r) => (
                  <Link key={r.id} to="/manager/reviews" className="row row-btn">
                    <span className="row-icon"><Icon name="flag" size={14} /></span>
                    <span className="row-main"><strong>Review offer out of priority order</strong><small>{r.opening} · {r.chosen} ahead of {r.skipped}</small></span>
                    <span className="row-owner">{r.by} · {ago(r.at, state.clock)}</span>
                    <Icon name="chevron" size={13} className="row-go" />
                  </Link>
                ))}
              </div>
            )}
          </Section>
          <Section title="Overdue across Theatre 2" note="reassign or escalate">
            {overdue.length === 0 ? <Empty title="No overdue work" /> : <div className="rows">{overdue.map((t) => <TaskRow key={t.id} t={t} onOpen={() => setSel(t)} />)}</div>}
          </Section>
        </div>
        <aside className="split-side">
          <Section title="This week’s lists">
            <div className="mini-table">
              {state.sessions.map((s) => {
                const booked = s.slots.filter((x) => x.caseId).length;
                const ready = s.slots.filter((x) => x.caseId && state.cases[x.caseId].requirements.every((r) => r.state === 'verified')).length;
                const free = s.slots.filter((x) => !x.caseId).reduce((n, x) => n + x.minutes, 0);
                return (
                  <Link key={s.id} to="/manager/lists" className="mini-row">
                    <span><strong>{dayLabel(s.start)}</strong><small>{person(s.surgeonId).name}</small></span>
                    <span className="num">{ready}/{booked} ready</span>
                    <span className="num muted">{free ? `${free} min free` : 'Full'}</span>
                  </Link>
                );
              })}
            </div>
          </Section>
          <Section title="On duty">
            <Card>
              <KV items={state.duty.slice(0, 3).map((d) => [d.duty, `${person(d.staff).name} · ${d.until}`])} />
            </Card>
          </Section>
        </aside>
      </div>
      <TaskSheet task={sel} onClose={() => setSel(null)} canManage />
    </>
  );
}

/* ---------- Releases ---------- */

export function Releases() {
  const { state } = useStore();
  const reported = state.openings.filter((o) => o.state === 'reported');
  const decided = state.openings.filter((o) => o.state !== 'reported');
  return (
    <>
      <PageHead title="Releases" sub="Time comes off the list when a patient is released. Confirm the room and team can still operate before anyone is offered it." />
      {reported.length === 0 ? <Empty title="No releases waiting">New releases appear here when the clerk reports them.</Empty> : reported.map((o) => <ReleaseCard key={o.id} o={o} />)}
      <Section title="Decided">
        <div className="rows">
          {decided.map((o) => (
            <div key={o.id} className="row">
              <span className="row-icon"><Icon name="calendar" size={14} /></span>
              <span className="row-main"><strong className="num">{dayTime(o.start)} · {o.minutes} min</strong><small>{o.state === 'returned' ? o.note : `Approved by ${o.approvedBy} ${o.approvedAt ? ago(o.approvedAt, state.clock) : ''}`}</small></span>
              <OpeningPill state={o.state} />
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function ReleaseCard({ o }: { o: Opening }) {
  const { state, act } = useStore();
  const s = sessionOf(state, o.sessionId);
  const [minutes, setMinutes] = useState(o.minutes);
  const [latest, setLatest] = useState(o.latestOffer);
  const [returning, setReturning] = useState(false);
  const [why, setWhy] = useState('');
  const all = Object.values(o.checks).every(Boolean);
  const checks: [keyof Opening['checks'], string][] = [
    ['room', `${s.theatre} is still available ${time(o.start)}–${time(o.start + o.minutes)}`],
    ['surgeon', `${person(s.surgeonId).name} can operate in the released time`],
    ['anaesthesia', 'Anaesthesia cover confirmed for the interval'],
    ['recovery', 'Recovery has capacity for one more day case'],
  ];
  const latestOptions = [at(1, '12:00'), at(2, '12:00'), at(3, '12:00'), o.start - 120 * 1].filter((m, i, a) => a.indexOf(m) === i && m < o.start);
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
        <div className="verify">
          {checks.map(([k, label]) => <Check key={k} checked={o.checks[k]} onChange={() => act.toggleOpeningCheck(o.id, k)}>{label}</Check>)}
        </div>
        <div className="form-row">
          <Field label="Usable staffed minutes" hint="After turnover. Can be less than what was released.">
            <input type="number" className="num" min={15} max={o.minutes} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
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
        <Btn variant="primary" icon="check" disabled={!all || minutes < 15} onClick={() => act.approveOpening(o.id, minutes, latest)}>Approve opening</Btn>
        <Btn variant="ghost" onClick={() => setReturning(true)}>Return the time to the hospital</Btn>
        {!all && <span className="muted small">Confirm all four checks to approve.</span>}
      </div>
      <Modal open={returning} onClose={() => setReturning(false)} title="Return the time to the hospital" sub="No offer can be made against returned time."
        footer={<><span className="grow" /><Btn variant="ghost" onClick={() => setReturning(false)}>Cancel</Btn><Btn variant="danger" disabled={why.trim().length < 6} onClick={() => { act.returnOpening(o.id, why); setReturning(false); }}>Return time</Btn></>}>
        <Field label="Reason"><textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: anaesthetist unavailable after 11:00" /></Field>
      </Modal>
    </Card>
  );
}

/* ---------- Duty and handover ---------- */

export function Duty() {
  const { state, act, api } = useStore();
  const [note, setNote] = useState(state.handover);
  const eligible = (duty: string) => staff.filter((s) => duty.includes('booker') ? s.role === 'booker' : duty.includes('Clinical') ? s.role === 'surgeon' : s.role === 'clerk' || s.role === 'manager');
  const unowned = state.tasks.filter((t) => isOpen(t) && !t.ownerId);
  if (api) return <><PageHead title="Duty and handover" /><Empty title="Duty roster unavailable">The staff service has no shared duty roster or handover note. Use the worklist to hand over a specific task.</Empty></>;
  return (
    <>
      <PageHead title="Duty and handover" sub="Every overdue task escalates to the person on duty. Uncertain moves stay visible across the shift change." />
      <div className="split">
        <div className="split-main">
          <Section title="Duty roster" note="Theatre 2">
            <div className="rows">
              {state.duty.map((d) => (
                <div key={d.id} className="row">
                  <span className="row-icon"><Icon name="users" size={14} /></span>
                  <span className="row-main"><strong>{d.duty}</strong><small>{d.until}</small></span>
                  <select aria-label={`${d.duty} owner`} value={d.staff} onChange={(e) => act.setDuty(d.id, e.target.value)}>
                    {eligible(d.duty).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Handover note" note="shown on the next shift’s Today page">
            <textarea className="handover" rows={5} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="actions"><Btn variant="primary" disabled={note === state.handover} onClick={() => act.setHandover(note)}>Save handover note</Btn></div>
          </Section>
        </div>
        <aside className="split-side">
          <Section title="Carried over">
            <div className="rows">
              {state.moves.filter((m) => m.state === 'unknown' || m.state === 'submitted').map((m) => (
                <Link key={m.id} to={`/manager/moves/${m.id}`} className="row row-btn">
                  <span className="row-icon is-warn"><Icon name="handoff" size={14} /></span>
                  <span className="row-main"><strong>{m.id} · <span className="ref">{m.caseId}</span></strong><small>{m.state === 'unknown' ? 'Reply missing · both places held' : 'Checking both ends'}</small></span>
                </Link>
              ))}
              {unowned.length === 0 && <p className="muted small">Every open task has a named owner.</p>}
            </div>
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
  if (api) return <><PageHead title="Priority reviews" /><Empty title="Priority review queue unavailable">Offer decisions follow the current candidate checks and the facility’s priority policy.</Empty></>;
  return (
    <>
      <PageHead title="Priority reviews" sub="Offering someone ahead of a higher-priority, eligible patient needs a reason. Each one is reviewed here." />
      <div className="stack">
        {state.overrides.map((o) => (
          <Card key={o.id}>
            <div className="review-head">
              <span className="num muted">{o.id} · {dayTime(o.at)}</span>
              <Pill tone={o.state === 'open' ? 'warn' : o.state === 'accepted' ? 'ok' : 'info'}>{o.state === 'open' ? 'To review' : o.state === 'accepted' ? 'Accepted' : 'Queried'}</Pill>
            </div>
            <KV items={[['Opening', o.opening], ['Offered to', o.chosen], ['Ahead of', o.skipped], ['Offered by', o.by], ['Reason given', o.reason]]} />
            {o.state === 'open' ? (
              <div className="review-act">
                <input aria-label="Review note" placeholder="Review note" value={notes[o.id] ?? ''} onChange={(e) => setNotes({ ...notes, [o.id]: e.target.value })} />
                <Btn variant="primary" onClick={() => act.reviewOverride(o.id, 'accepted', notes[o.id] || 'Reason verified.')}>Accept</Btn>
                <Btn onClick={() => act.reviewOverride(o.id, 'queried', notes[o.id] || 'Please add evidence for the reason.')}>Query</Btn>
              </div>
            ) : <p className="muted small">{o.reviewNote}</p>}
          </Card>
        ))}
      </div>
    </>
  );
}

/* ---------- Reports ---------- */

export function Reports({ audience = 'manager' }: { audience?: 'manager' | 'finance' }) {
  const { api } = useStore();
  return api ? <LiveReports api={api} /> : <DemoReports audience={audience} />;
}

function DemoReports({ audience = 'manager' }: { audience?: 'manager' | 'finance' }) {
  const weeks = ['9 Feb', '16 Feb', '23 Feb', '2 Mar', '9 Mar'];
  const completed = [5.4, 5.6, 5.2, 5.8, 6.1];
  const reused = [45, 90, 0, 135, 180];
  const released = [90, 135, 45, 180, 225];
  return (
    <>
      <PageHead title="Reports" sub={audience === 'finance' ? 'Facility-level aggregates. Collections are reported after the normal remittance period.' : 'Comparable staffed sessions in Theatre 2. Fictional figures, five weeks.'} />
      <Notice tone="info" icon="chart">Each week compares completed operations in comparable staffed sessions. Earlier service for a patient and extra cases for the hospital are reported separately.</Notice>
      <div className="grid-2">
        <Card><Bars title="Completed operations per staffed session" unit="per session" data={weeks.map((w, i) => ({ label: w, value: completed[i], note: `${Math.round(completed[i] * 4)} operations across 4 sessions` }))} max={8} /></Card>
        <Card><Bars title="Released minutes used again" unit="minutes" data={weeks.map((w, i) => ({ label: w, value: reused[i], note: `${reused[i]} of ${released[i]} released minutes refilled` }))} max={240} /></Card>
      </div>
      <Section title="Guardrails" note="watched alongside throughput">
        <Stats items={[
          { label: 'Day-of-surgery cancellations', value: '1', note: 'Same as the previous four-week average', tone: 'ok' },
          { label: 'Offers declined', value: '3 of 7', note: 'Every decline kept the existing place', tone: 'ok' },
          { label: 'Moves without a reply over 2 h', value: '0', note: 'Target: none at handover', tone: 'ok' },
          { label: 'Released patients without follow-up', value: '0', note: 'Each has a named owner', tone: 'ok' },
        ]} />
      </Section>
      {audience === 'finance' && (
        <Section title="Collections">
          <Stats items={[
            { label: 'Episodes this period', value: '38' },
            { label: 'Reconciled', value: '29', tone: 'ok' },
            { label: 'Awaiting remittance', value: '7', tone: 'info' },
            { label: 'Queries open', value: '2', tone: 'warn' },
          ]} />
        </Section>
      )}
      <p className="foot"><Dot tone="plain" />Throughput, reused time and collections are reported separately. None is described as a cancellation prevented.</p>
    </>
  );
}
