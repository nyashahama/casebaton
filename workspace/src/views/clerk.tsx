import { useState } from 'react';
import { HandoverCard } from './manager-live';
import { useStore, sessionOf, callOutcomeLabel } from '../data/store';
import { person } from '../data/seed';
import { ago, dayLabel, dayTime, greeting, longDay, time, when, count } from '../data/time';
import type { Call, CallOutcome, Opening } from '../data/types';
import { Link, navigate } from '../router';
import { Btn, Card, CaseRef, Check, Choice, Due, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Readiness, Section, Stats, Dot, TableWrap } from '../ui/ui';
import { OpeningPill, TaskRow, TaskSheet, byDue, isOpen, MoveRow } from './common';
import type { Task } from '../data/types';

import { LiveOpenings, LiveOpeningDetail } from './operation-openings';
import { LiveCalls } from './operation-contact';
import { LiveExceptions, LiveImportList } from './operation-source';
import { LiveMoveRow } from './operation-moves';

export const ClerkToday = () => useStore().api ? <LiveClerkToday /> : <DemoClerkToday />;
export const Openings = () => useStore().api ? <LiveOpenings /> : <DemoOpenings />;
export const OpeningDetail = ({ id }: { id: string }) => useStore().api ? <LiveOpeningDetail id={id} /> : <DemoOpeningDetail id={id} />;
export const Calls = () => useStore().api ? <LiveCalls /> : <DemoCalls />;
export const Exceptions = () => useStore().api ? <LiveExceptions /> : <DemoExceptions />;
export const ImportList = () => useStore().api ? <LiveImportList /> : <DemoImportList />;

function LiveClerkToday() {
  const { state, me, api } = useStore();
  const [selected, select] = useState<Task | null>(null);
  const open = state.tasks.filter(isOpen).sort(byDue);
  const { openings, offers, moves } = state.operations ?? {};
  const booking = moves?.filter((move) => move.work === 'booking');
  const calls = moves?.filter((move) => move.work === 'patient_contact');
  return <>
    <PageHead title={`Today · ${me.name}`} sub={longDay(state.clock)} />
    <Stats items={[
      { label: 'Openings', value: openings?.length ?? '—', to: '/clerk/openings' },
      { label: 'Offers out', value: offers?.length ?? '—', to: '/clerk/openings' },
      booking?.length
        ? { label: 'Visible pending moves', value: booking.length, to: '/clerk/moves' }
        : { label: 'Booking queue', value: '—', note: 'See the hospital booker for pending moves.' },
      { label: 'Calls due', value: calls?.length ?? '—', to: '/clerk/calls' },
    ]} />
    <div className="split">
      <div className="split-main">
        <Section title="Due first" aside={<Link to="/clerk/worklist" className="sec-link">Whole worklist<Icon name="chevron" size={12} /></Link>}>
          {open.length ? <div className="rows">{open.slice(0, 6).map((task) =>
            <TaskRow key={task.id} t={task} onOpen={() => select(task)} />,
          )}</div> : <Empty title="No open tasks assigned" />}
        </Section>
        {!!booking?.length && <Section title="Moves waiting on the hospital">
          <div className="rows">{booking.map((move) => <LiveMoveRow key={move.moveId} move={move} />)}</div>
        </Section>}
      </div>
      <aside className="split-side">{api && <HandoverCard api={api} />}<Section title="Next calls">
        {calls === undefined ? <Empty title="The contact queue is unavailable for this account" /> :
          calls.length ? <div className="rows">{calls.slice(0, 3).map((move) =>
            <Link className="row row-btn" key={move.moveId} to={`/clerk/calls?c=${move.moveId}`}>
              <span className="row-main"><strong>{state.cases[move.caseId]?.label ?? move.caseId}</strong><small>Confirmed move</small></span>
            </Link>,
          )}</div> : <Empty title="No calls due" />}
      </Section></aside>
    </div>
    <TaskSheet task={selected} onClose={() => select(null)} canManage />
  </>;
}

/* ---------- Today ---------- */

function DemoClerkToday() {
  const { state, me } = useStore();
  const [sel, setSel] = useState<Task | null>(null);
  const open = state.tasks.filter(isOpen).sort(byDue);
  const approved = state.openings.filter((o) => o.state === 'approved');
  const offers = state.openings.flatMap((o) => o.offers.filter((x) => x.state === 'pending'));
  const moves = state.moves.filter((m) => m.state !== 'confirmed' && m.state !== 'rejected');
  const calls = state.calls.filter((c) => c.state !== 'done').sort((a, b) => a.due - b.due);
  return (
    <>
      <PageHead title={`${greeting(state.clock)}, ${me.name.split(' ')[0]}.`} sub={<>{longDay(state.clock)} · Theatre 2 · {count(open.length, 'open task')}</>} />
      <Stats items={[
        { label: 'Openings', value: approved.length, note: approved[0] ? `${dayLabel(approved[0].start)} ${time(approved[0].start)} released` : 'None to offer', to: '/clerk/openings', tone: approved.length ? 'signal' : undefined },
        { label: 'Offers out', value: offers.length, note: offers[0] ? `Expires ${time(offers[0].expires)}` : 'One at a time', to: '/clerk/openings' },
        { label: 'Moves pending', value: moves.length, note: moves.some((m) => m.state === 'unknown') ? 'One reply missing' : 'Both places held', to: '/clerk/moves', tone: moves.some((m) => m.state === 'unknown') ? 'warn' : undefined },
        { label: 'Calls due', value: calls.length, note: 'After verification', to: '/clerk/calls' },
      ]} />
      <div className="split">
        <div className="split-main">
          <Section title="Due first" aside={<Link to="/clerk/worklist" className="sec-link">Whole worklist<Icon name="chevron" size={12} /></Link>}>
            <div className="rows">{open.slice(0, 6).map((t) => <TaskRow key={t.id} t={t} onOpen={() => setSel(t)} />)}</div>
          </Section>
          {moves.length > 0 && <Section title="Moves waiting on the hospital"><div className="rows">{moves.map((m) => <MoveRow key={m.id} m={m} />)}</div></Section>}
        </div>
        <aside className="split-side">
          <Section title="Next calls">
            {calls.length === 0 ? <Empty title="No calls due" /> : (
              <div className="rows">
                {calls.slice(0, 3).map((c) => (
                  <Link key={c.id} to={`/clerk/calls?c=${c.id}`} className="row row-btn">
                    <Due due={c.due} />
                    <span className="row-main"><strong>{c.title}</strong><small>{c.context}</small></span>
                  </Link>
                ))}
              </div>
            )}
          </Section>
          <Section title="Handover note" note={`from ${person('lerato').name}`}>
            <Card><p className="body-sm">{state.handover}</p></Card>
          </Section>
        </aside>
      </div>
      <TaskSheet task={sel} onClose={() => setSel(null)} canManage />
    </>
  );
}

/* ---------- Openings ---------- */

function DemoOpenings() {
  const { state } = useStore();
  const order = { approved: 0, reported: 1, filled: 2, returned: 3, withdrawn: 4 };
  const list = [...state.openings].sort((a, b) => order[a.state] - order[b.state] || a.start - b.start);
  return (
    <>
      <PageHead title="Openings" sub="Released time the theatre manager has confirmed is staffed. Offer it to one screened patient at a time." />
      <div className="cards">
        {list.map((o) => {
          const s = sessionOf(state, o.sessionId);
          const pending = o.offers.find((x) => x.state === 'pending');
          return (
            <Link key={o.id} to={`/clerk/openings/${o.id}`} className="ocard">
              <span className="ocard-top"><OpeningPill state={o.state} /><span className="num ocard-id">{o.id}</span></span>
              <strong className="ocard-title num">{longDay(o.start)}, {time(o.start)}</strong>
              <span className="ocard-sub">{s.theatre} · {o.minutes} minutes · {person(s.surgeonId).name}</span>
              <span className="ocard-note">{o.reason}</span>
              <span className="ocard-foot">
                {o.state === 'reported' ? 'Waiting for the theatre manager to confirm staffing'
                  : o.state === 'approved' ? (pending ? <>Offer out to <span className="ref num">{pending.caseId}</span> · expires {time(pending.expires)}</> : <>Latest safe offer {when(o.latestOffer, state.clock)} · {o.candidates.filter((c) => c.fit === 'ready').length} ready</>)
                  : o.state === 'filled' ? <>Accepted by <span className="ref num">{o.offers.find((x) => x.state === 'accepted')?.caseId}</span> · move with the booker</>
                  : o.note}
              </span>
            </Link>
          );
        })}
      </div>
    </>
  );
}

function DemoOpeningDetail({ id }: { id: string }) {
  const { state } = useStore();
  const o = state.openings.find((x) => x.id === id);
  const [offerFor, setOfferFor] = useState<string | null>(null);
  const [respond, setRespond] = useState(false);
  if (!o) return <Empty icon="search" title={`No opening ${id}`} />;
  const s = sessionOf(state, o.sessionId);
  const pending = o.offers.find((x) => x.state === 'pending');
  const offeredBefore = (caseId: string) => o.offers.filter((x) => x.caseId === caseId && x.state !== 'pending').at(-1);
  const eligible = o.candidates.filter((c) => c.fit === 'ready' && !offeredBefore(c.caseId));
  const canOffer = o.state === 'approved' && !pending;

  return (
    <>
      <PageHead back={{ to: '/clerk/openings', label: 'Openings' }} title={<span className="num">{longDay(o.start)}, {time(o.start)}</span>}
        sub={<>{s.theatre} · {o.minutes} minutes released · {o.state === 'reported' ? 'waiting for staffing confirmation' : 'room and team staffed'}</>}
        aside={<OpeningPill state={o.state} />} />
      <div className="split">
        <div className="split-main">
          {o.state === 'reported' && <Notice tone="warn">The theatre manager hasn’t confirmed this time is staffed. You can’t offer it yet.</Notice>}
          {pending && (
            <Card className="offer-card">
              <div className="offer-top">
                <span><Pill tone="signal">Offer out</Pill></span>
                <span className="num muted">Made {time(pending.at)} by {pending.by} · expires {time(pending.expires)}</span>
              </div>
              <p className="offer-who"><CaseRef c={state.cases[pending.caseId]} /> · {state.cases[pending.caseId].eye} eye · currently {state.cases[pending.caseId].slot ? dayTime(state.cases[pending.caseId].slot!.start) : 'not booked'}</p>
              <p className="body-sm">Both places are held while the patient decides. A decline or no answer keeps their existing place.</p>
              <div className="actions"><Btn variant="primary" onClick={() => setRespond(true)}>Record response</Btn></div>
            </Card>
          )}
          <Section title="Screened reserve list" note="clinical priority, then waiting time">
            <div className="rows">
              {o.candidates.map((cand, i) => {
                const c = state.cases[cand.caseId];
                const prev = offeredBefore(c.id);
                const accepted = o.offers.find((x) => x.caseId === c.id && x.state === 'accepted');
                return (
                  <div key={c.id} className={`row cand ${cand.fit === 'ready' && !prev ? 'is-ready' : ''}`}>
                    <span className="cand-rank num">{i + 1}</span>
                    <span className="row-main">
                      <strong><CaseRef c={c} /> <em>{c.eye} eye</em> <span className="tier">Tier {c.tier}</span></strong>
                      <small>{prev ? `${prev.state === 'declined' ? 'Declined' : prev.state === 'accepted' ? 'Accepted' : 'No answer'} at ${time(prev.respondedAt!)} · existing place kept` : cand.reason}</small>
                    </span>
                    <span className="row-owner">{c.slot ? `Now ${dayLabel(c.slot.start)} ${time(c.slot.start)}` : `Waiting since ${c.waitingSince}`}</span>
                    <span className="row-state">{accepted ? <Pill tone="ok">Accepted</Pill>
                      : pending?.caseId === c.id ? <Pill tone="signal">Offer out</Pill>
                      : cand.fit === 'ready' && !prev ? <Btn size="sm" variant={canOffer ? 'primary' : 'secondary'} disabled={!canOffer} onClick={() => setOfferFor(c.id)}>Offer</Btn>
                      : <Pill tone="plain">{cand.fit === 'not_opted_in' ? 'Not opted in' : prev ? 'Offered' : 'Excluded'}</Pill>}</span>
                  </div>
                );
              })}
            </div>
            {o.state === 'approved' && !pending && eligible.length === 0 && <Notice tone="info">No eligible patient is left for this opening. The theatre manager can return the time to the hospital.</Notice>}
            <p className="foot"><Icon name="lock" size={12} />One offer at a time. Offering out of order needs a reason that the theatre manager reviews.</p>
          </Section>
        </div>
        <aside className="split-side">
          <Card>
            <KV items={[
              ['Why it opened', o.reason],
              ['Released case', <span className="ref num">{o.releasedCaseId}</span>],
              ['Reported', `${o.reportedBy} · ${ago(o.reportedAt, state.clock)}`],
              ['Approved', o.approvedBy ? `${o.approvedBy} · ${ago(o.approvedAt!, state.clock)}` : 'Not yet'],
              ['Staffed minutes', <span className="num">{o.minutes}</span>],
              ['Latest safe offer', <span className="num">{dayTime(o.latestOffer)}</span>],
              ['Surgeon', person(s.surgeonId).name],
            ]} />
          </Card>
          <p className="foot"><Icon name="users" size={12} />The released patient’s follow-up stays open with its own owner.</p>
        </aside>
      </div>
      <OfferModal o={o} caseId={offerFor} onClose={() => setOfferFor(null)} onDone={() => setOfferFor(null)} />
      <RespondModal o={o} open={respond} onClose={() => setRespond(false)} />
    </>
  );
}

function OfferModal({ o, caseId, onClose, onDone }: { o: Opening; caseId: string | null; onClose: () => void; onDone: () => void }) {
  const { state, act } = useStore();
  const [recipient, setRecipient] = useState(false);
  const [holds, setHolds] = useState(false);
  const [reason, setReason] = useState('');
  const c = caseId ? state.cases[caseId] : null;
  const rank = c ? o.candidates.findIndex((x) => x.caseId === c.id) : -1;
  const skipped = c ? o.candidates.slice(0, rank).filter((x) => x.fit === 'ready' && !o.offers.some((y) => y.caseId === x.caseId)) : [];
  const needsReason = skipped.length > 0;
  const ok = recipient && holds && (!needsReason || reason.trim().length > 10);
  const close = () => { setRecipient(false); setHolds(false); setReason(''); onClose(); };
  return (
    <Modal open={!!c} onClose={close} title={c && <>Offer {dayLabel(o.start)} {time(o.start)} to <span className="ref">{c.id}</span> · {c.initials}</>} sub="A provisional offer. The patient is free to decline and keep their existing place."
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!ok} onClick={() => { act.makeOffer(o.id, c!.id, 'Staffed phone call', needsReason ? { skipped: skipped.map((x) => x.caseId).join(', '), reason } : undefined); close(); onDone(); }}>Make offer</Btn></>}>
      {c && (
        <>
          <KV items={[
            ['Current booking', c.slot ? dayTime(c.slot.start) : 'Waiting for a first date'],
            ['Offered place', `${dayTime(o.start)} · ${o.minutes} min`],
            ['Contact', `Staffed phone · ${c.language}`],
            ['Offer expires', <span className="num">{time(state.clock + 121)} today</span>],
          ]} />
          <div className="verify">
            <Check checked={recipient} onChange={() => setRecipient((v) => !v)}>Recipient matches the patient record, or a documented delegate</Check>
            <Check checked={holds} onChange={() => setHolds((v) => !v)}>No contact holds on this case</Check>
          </div>
          <figure className="script">
            <figcaption>Scripted wording · provisional offer</figcaption>
            <blockquote>“An earlier place is available on {longDay(o.start)} at {time(o.start)}. You don’t have to take it. If you say no, your {c.slot ? `${dayLabel(c.slot.start)} booking stays as it is` : 'place on the list stays as it is'}. If you say yes, we will confirm only once the hospital has changed your booking.”</blockquote>
          </figure>
          {needsReason && (
            <Field label="Reason for offering out of order" hint={`Skips ${skipped.map((x) => x.caseId).join(', ')}. The theatre manager reviews this.`}>
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
        </>
      )}
    </Modal>
  );
}

function RespondModal({ o, open, onClose }: { o: Opening; open: boolean; onClose: () => void }) {
  const { state, act } = useStore();
  const [r, setR] = useState<'accepted' | 'declined' | 'no_answer' | ''>('');
  const [verified, setVerified] = useState(false);
  const pending = o.offers.find((x) => x.state === 'pending');
  const c = pending ? state.cases[pending.caseId] : null;
  const close = () => { setR(''); setVerified(false); onClose(); };
  return (
    <Modal open={open && !!c} onClose={close} title={c && <>Response from <span className="ref">{c.id}</span> · {c.initials}</>} sub={`Offer for ${dayTime(o.start)}`}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!r || (r === 'accepted' && !verified)} onClick={() => { act.respondOffer(o.id, r as 'accepted'); close(); }}>Record response</Btn></>}>
      <Choice name="resp" value={r} onChange={setR} options={[
        { value: 'accepted', label: 'Accepted', note: 'Prepares a move for the hospital booker. No confirmation until both ends are verified.' },
        { value: 'declined', label: 'Declined', note: 'The patient keeps their existing place.' },
        { value: 'no_answer', label: 'No answer', note: 'The offer lapses. The existing place is kept.' },
      ]} />
      {r === 'accepted' && <Check checked={verified} onChange={() => setVerified((v) => !v)}>I verified the patient’s identity, or the delegate’s documented authority</Check>}
    </Modal>
  );
}

/* ---------- Calls ---------- */

function DemoCalls() {
  const { state, act } = useStore();
  const params = new URLSearchParams(location.search);
  const list = [...state.calls].sort((a, b) => Number(a.state === 'done') - Number(b.state === 'done') || a.due - b.due);
  const [selId, setSel] = useState(params.get('c') ?? list[0]?.id);
  const call = state.calls.find((c) => c.id === selId) ?? list[0];
  return (
    <>
      <PageHead title="Calls" sub="Patient calls happen only after the evidence for them is verified. Each attempt is recorded." />
      {list.length === 0 ? <Empty title="No calls" /> : (
        <div className="md">
          <div className="md-list">
            {list.map((c) => (
              <button key={c.id} className={`row row-btn ${c.id === call?.id ? 'is-sel' : ''}`} onClick={() => setSel(c.id)}>
                {c.state === 'done' ? <span className="due due-ok num"><Icon name="check" size={12} /></span> : <Due due={c.due} />}
                <span className="row-main"><strong>{c.title}</strong><small>{c.state === 'done' ? callOutcomeLabel(c.attempts.at(-1)!.outcome) : c.state === 'retry' ? `Retry · ${c.attempts.length} attempt${c.attempts.length > 1 ? 's' : ''}` : c.context}</small></span>
              </button>
            ))}
          </div>
          {call && <CallPanel call={call} onRecord={(o) => act.recordCall(call.id, o)} />}
        </div>
      )}
    </>
  );
}

function CallPanel({ call, onRecord }: { call: Call; onRecord: (o: CallOutcome) => void }) {
  const { state } = useStore();
  const c = state.cases[call.caseId];
  const [pick, setPick] = useState<CallOutcome | ''>('');
  const outcomes: [CallOutcome, string][] = call.purpose === 'confirmed_move'
    ? [['reached_accepted', 'Reached, confirmed'], ['reached_time', 'Reached, needs time'], ['no_answer', 'No answer'], ['wrong_number', 'Wrong number']]
    : [['reached_accepted', 'Reached, understood'], ['reached_time', 'Reached, call back'], ['no_answer', 'No answer'], ['wrong_number', 'Wrong number']];
  return (
    <Card className="call">
      <div className="call-head">
        <div>
          <h2 className="call-title">{call.title}</h2>
          <p className="muted">{call.context}</p>
        </div>
        {call.state === 'done' ? <Pill tone="ok">Done</Pill> : <Pill tone="ok">Ready to call</Pill>}
      </div>
      <div className="call-checks">
        <span><Icon name="check" size={13} />Recipient matches record</span>
        <span><Icon name="check" size={13} />{c.contactHold ? c.contactHold : 'No contact holds'}</span>
        <span><Icon name="check" size={13} />Preferred language: {c.language}</span>
        <span className="num"><Icon name="phone" size={13} />{c.phone}</span>
      </div>
      <figure className="script">
        <figcaption>Scripted wording · {call.purpose === 'confirmed_move' ? 'confirmed move' : call.purpose === 'released' ? 'released booking' : 'original date kept'}</figcaption>
        <blockquote>“{call.script}”</blockquote>
      </figure>
      {call.state !== 'done' && (
        <>
          <div className="outcomes" role="radiogroup" aria-label="Outcome">
            {outcomes.map(([o, label]) => <button key={o} role="radio" aria-checked={pick === o} className={pick === o ? 'is-on' : ''} onClick={() => setPick(o)}>{label}</button>)}
          </div>
          <div className="actions"><Btn variant="primary" disabled={!pick} onClick={() => { onRecord(pick as CallOutcome); setPick(''); }}>Record outcome</Btn></div>
        </>
      )}
      {call.attempts.length > 0 && (
        <Section title="Attempts">
          <ul className="attempts">{call.attempts.map((a, i) => <li key={i}><span className="num">{when(a.at, state.clock)}</span><span>{callOutcomeLabel(a.outcome)}</span><span className="muted">{a.by}</span></li>)}</ul>
        </Section>
      )}
    </Card>
  );
}

/* ---------- Import exceptions ---------- */

function DemoExceptions() {
  const { state, act } = useStore();
  const [matchFor, setMatchFor] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const open = state.exceptions.filter((e) => e.state === 'open');
  const done = state.exceptions.filter((e) => e.state !== 'open');
  const ex = state.exceptions.find((e) => e.id === matchFor);
  return (
    <>
      <PageHead title="Import exceptions" sub="Rows from the hospital list that can’t be tied to one case. None is used until a clerk resolves it." />
      {open.length === 0 ? <Empty title="Every imported row refers to a booking">Rows that can’t be matched will appear here.</Empty> : (
        <div className="rows">
          {open.map((e) => {
            const s = sessionOf(state, e.sessionId);
            return (
              <div key={e.id} className="row exc">
                <span className="row-icon is-warn"><Icon name="alert" size={14} /></span>
                <span className="row-main">
                  <strong>{e.problem}</strong>
                  <small>{dayLabel(s.start)} list v{s.version} · row {e.row} · <span className="mono">{e.source}</span></small>
                </span>
                <span className="exc-actions">
                  {e.suggestion && <Btn size="sm" variant="primary" onClick={() => setMatchFor(e.id)}>Match to {e.suggestion}</Btn>}
                  <Btn size="sm" onClick={() => act.resolveException(e.id, 'rejected')}>Reject row</Btn>
                </span>
              </div>
            );
          })}
        </div>
      )}
      {done.length > 0 && (
        <Section title="Resolved today">
          <div className="rows">{done.map((e) => <div key={e.id} className="row"><span className="row-icon"><Icon name="check" size={14} /></span><span className="row-main"><strong>Row {e.row} · {e.state === 'matched' ? `matched to ${e.suggestion}` : 'rejected'}</strong><small className="mono">{e.source}</small></span></div>)}</div>
        </Section>
      )}
      <Modal open={!!ex} onClose={() => { setMatchFor(null); setWhy(''); }} title={ex && `Match row ${ex.row} to ${ex.suggestion}`} sub="Confirm the identity against the hospital record before matching."
        footer={<><span className="grow" /><Btn variant="ghost" onClick={() => setMatchFor(null)}>Cancel</Btn><Btn variant="primary" disabled={why.trim().length < 8} onClick={() => { act.resolveException(ex!.id, 'matched'); setMatchFor(null); setWhy(''); }}>Match row</Btn></>}>
        {ex && <>
          <KV items={[['Imported row', <span className="mono">{ex.source}</span>], ['Problem', ex.problem], ['Proposed case', `${ex.suggestion} · ${state.cases[ex.suggestion!]?.initials}`]]} />
          <Field label="How you confirmed it" hint="Saved with the match in the audit log.">
            <textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: hospital admissions confirmed a transposed day and month" />
          </Field>
        </>}
      </Modal>
    </>
  );
}

/* ---------- List import ---------- */

function DemoImportList() {
  const { state, act } = useStore();
  const [sessionId, setSession] = useState('wed');
  const [file, setFile] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const s = sessionOf(state, sessionId);
  const files = [`theatre2-${dayLabel(s.start).toLowerCase().replace(/ /g, '-')}-v${s.version + 1}.csv`, `theatre2-${dayLabel(s.start).toLowerCase().replace(/ /g, '-')}-export.xlsx`];
  const rows = s.slots.length;
  return (
    <>
      <PageHead back={{ to: '/clerk/lists', label: 'Theatre lists' }} title="Import a theatre list" sub="Upload the hospital’s published list. Rows that can’t be matched go to the exception queue; nothing is guessed." />
      <ol className="steps">
        {['Choose the list', 'Check the rows', 'Publish'].map((l, i) => <li key={l} className={step === i + 1 ? 'is-on' : step > i + 1 ? 'is-done' : ''}><span className="num">{i + 1}</span>{l}</li>)}
      </ol>
      {step === 1 && (
        <Card>
          <div className="form">
            <Field label="Session">
              <select value={sessionId} onChange={(e) => { setSession(e.target.value); setFile(''); }}>
                {state.sessions.map((x) => <option key={x.id} value={x.id}>{longDay(x.start)} · {x.theatre} · v{x.version}</option>)}
              </select>
            </Field>
            <Field label="File from the hospital" hint="CSV or spreadsheet export of the published list.">
              <div className="files">
                {files.map((f) => (
                  <label key={f} className={`file ${file === f ? 'is-on' : ''}`}>
                    <input type="radio" name="file" checked={file === f} onChange={() => setFile(f)} />
                    <Icon name="file" size={15} /><span className="mono">{f}</span><small>{f.endsWith('csv') ? '2 KB' : '14 KB'}</small>
                  </label>
                ))}
              </div>
            </Field>
            <div className="actions"><Btn variant="primary" disabled={!file} onClick={() => setStep(2)}>Check rows</Btn></div>
          </div>
        </Card>
      )}
      {step === 2 && (
        <>
          <Stats items={[
            { label: 'Rows read', value: rows },
            { label: 'Matched to a case', value: rows, tone: 'ok' },
            { label: 'Exceptions', value: 0 },
            { label: 'Changes from v' + s.version, value: 0, note: 'Times and sides unchanged' },
          ]} />
          <Notice tone="ok" icon="check">Every row refers to a source booking. Publishing makes this version {s.version + 1} and keeps version {s.version} in the history.</Notice>
          <div className="actions"><Btn variant="ghost" onClick={() => setStep(1)}>Back</Btn><Btn variant="primary" onClick={() => { act.publishList(sessionId, rows); setStep(3); }}>Publish version {s.version + 1}</Btn></div>
        </>
      )}
      {step === 3 && (
        <Empty title={`${longDay(s.start)} is now version ${s.version}`}>Checked {time(s.checkedAt)}. <Link to="/clerk/lists" className="link">Open the theatre lists</Link></Empty>
      )}
    </>
  );
}

/* ---------- Reserve list ---------- */

export function Reserve() {
  const { state } = useStore();
  const pool = Object.values(state.cases)
    .filter((c) => c.optIn || !c.slot)
    .sort((a, b) => a.tier - b.tier || a.waitingSince.localeCompare(b.waitingSince));
  return (
    <>
      <PageHead title="Reserve list" sub="Patients who can be offered earlier time: those waiting for a first date, and booked patients who opted in to earlier dates." />
      <TableWrap>
        <table className="table">
          <thead><tr><th>Case</th><th>Tier</th><th>Waiting since</th><th>Current booking</th><th>Earlier dates</th><th>Readiness</th></tr></thead>
          <tbody>
            {pool.map((c) => (
              <tr key={c.id} onClick={() => navigate(`/clerk/cases/${c.id}`)} className="is-link">
                <td className="nowrap"><CaseRef c={c} /> <span className="muted">{c.eye}</span></td>
                <td className="num">{c.tier}</td>
                <td>{c.waitingSince}</td>
                <td className="num">{c.slot ? dayTime(c.slot.start) : <span className="muted">Not booked</span>}</td>
                <td>{c.optIn ? <span className="ok-text"><Dot tone="ok" />Opted in</span> : <span className="muted">Not opted in</span>}</td>
                <td><Readiness c={c} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}
