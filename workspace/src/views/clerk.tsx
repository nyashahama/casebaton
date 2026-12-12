import { useState } from 'react';
import { CaseDirectory } from './CaseDirectory';
import { Today } from './Today';
import { shiftReturn } from '../roles';
import { useStore, sessionOf, callOutcomeLabel } from '../data/store';
import { person } from '../data/seed';
import { pendingChange } from '../data/operations';
import { ago, dayLabel, dayTime, longDay, time, when } from '../data/time';
import type { Call, CallOutcome, Opening, State } from '../data/types';
import { Link, replaceSearch, returnLink, useSearch } from '../router';
import { Btn, Card, CaseRef, Check, Choice, Due, Empty, UnavailablePage, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section, Segmented, Stats } from '../ui/ui';
import { MovePill, MoveRow, OpeningPill } from './common';

import { lazyView } from './lazy-view';
import { LiveCalls } from './operation-contact';

const LiveOpenings = lazyView(() => import('./operation-openings').then(module => module.LiveOpenings));
const LiveOpeningDetail = lazyView(() => import('./operation-openings').then(module => module.LiveOpeningDetail));
const LiveExceptions = lazyView(() => import('./operation-source').then(module => module.LiveExceptions));
const LiveImportList = lazyView(() => import('./operation-source').then(module => module.LiveImportList));

export const ClerkToday = () => <Today role="clerk" />;
export const Openings = () => useStore().api ? <LiveOpenings /> : <DemoOpenings />;
export const OpeningDetail = ({ id }: { id: string }) => useStore().api ? <LiveOpeningDetail id={id} /> : <DemoOpeningDetail id={id} />;
export const Calls = () => useStore().api ? <LiveCalls /> : <DemoCalls />;
export const Exceptions = () => useStore().api ? <LiveExceptions /> : <DemoExceptions />;
export const ImportList = () => useStore().api ? <LiveImportList /> : <DemoImportList />;

/* ---------- Openings ---------- */

function readyToOffer(opening: Opening, state: State) {
  return opening.candidates.filter(candidate => candidate.fit === 'ready' &&
    !state.cases[candidate.caseId].contactHold && !pendingChange(state, candidate.caseId) &&
    !opening.offers.some(offer => offer.caseId === candidate.caseId));
}

function DemoOpenings() {
  const { state } = useStore();
  const order = { approved: 0, reported: 1, filled: 2, returned: 3, withdrawn: 4 };
  const list = [...state.openings].sort((a, b) => order[a.state] - order[b.state] || a.start - b.start);
  return (
    <>
      <PageHead title="Openings" sub="Review staffing before offering a released time to one patient at a time." />
      <div className="cards">
        {list.map((o) => {
          const s = sessionOf(state, o.sessionId);
          const pending = o.offers.find((x) => x.state === 'pending');
          const move = state.moves.find(m => m.openingId === o.id);
          return (
            <Link key={o.id} to={`/clerk/openings/${o.id}`} className="ocard" data-active={o.state === 'approved' || undefined}>
              <span className="ocard-top">{move ? <MovePill s={move.state} /> : <OpeningPill state={o.state} />}<span className="num ocard-id">{o.id}</span></span>
              <strong className="ocard-title num">{longDay(o.start)}, {time(o.start)}</strong>
              <span className="ocard-sub">{s.theatre} · {o.minutes} minutes · {person(s.surgeonId).name}</span>
              <span className="ocard-note">{o.reason}</span>
              <span className="ocard-foot">
                <span>{o.state === 'reported' ? 'Staffing has not been confirmed'
                  : o.state === 'approved' ? (pending ? <>Offer out to <span className="ref num">{pending.caseId}</span> · expires {time(pending.expires)}</> : <>Latest safe offer {when(o.latestOffer, state.clock)} · {readyToOffer(o, state).length} ready</>)
                  : move ? <>{move.caseId} · {move.state === 'confirmed' ? 'New booking confirmed' : move.state === 'rejected' ? 'Original booking kept' : 'Do not call to confirm'}</>
                  : o.note}</span>
                <span className="ocard-go">{pending ? 'Review offer' : move ? 'View handoff' : o.state === 'approved' ? 'Review candidates' : 'View details'}<Icon name="chevron" size={15} /></span>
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
  if (!o) return <UnavailablePage title="Opening unavailable" />;
  const s = sessionOf(state, o.sessionId);
  const pending = o.offers.find((x) => x.state === 'pending');
  const offeredBefore = (caseId: string) => o.offers.filter((x) => x.caseId === caseId && x.state !== 'pending').at(-1);
  const eligible = readyToOffer(o, state);
  const move = state.moves.find(m => m.openingId === o.id);
  const canOffer = o.state === 'approved' && !pending;
  const closed = o.state === 'returned' || o.state === 'withdrawn';

  return (
    <>
      <PageHead back={shiftReturn('/clerk') ?? returnLink({ '/clerk/lists': 'Back to theatre lists' }) ?? { to: '/clerk/openings', label: 'Openings' }} title={<span className="num">{longDay(o.start)}, {time(o.start)}</span>}
        sub={<>{s.theatre} · {o.minutes} minutes released · {closed ? 'no longer available' : o.state === 'reported' ? 'staffing pending' : 'staffing confirmed'}</>}
        aside={move ? <MovePill s={move.state} /> : <OpeningPill state={o.state} />} />
      <div className="split">
        <div className="split-main">
          {move && <Section title="Hospital booking">
            <MoveRow m={move} />
            {move.state === 'confirmed' ? <Notice tone="ok">The hospital confirmed the new booking.</Notice>
              : move.state === 'rejected' ? <Notice tone="warn">The hospital rejected the change. The original booking stands.</Notice>
              : <Notice tone="warn">Both places are held for hospital verification. Do not call to confirm.</Notice>}
          </Section>}
          {o.state === 'reported' && <Notice tone="warn">The theatre manager hasn’t confirmed this time is staffed. You can’t offer it yet.</Notice>}
          {closed && <Notice tone="info">{o.note ?? 'This time is no longer available for offers.'}</Notice>}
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
          {!closed && <Section title="Screened reserve list" note="clinical priority, then waiting time">
            <div className="rows">
              {o.candidates.map((cand, i) => {
                const c = state.cases[cand.caseId];
                const prev = offeredBefore(c.id);
                const ready = eligible.includes(cand);
                const accepted = o.offers.find((x) => x.caseId === c.id && x.state === 'accepted');
                return (
                  <div key={c.id} className={`row cand ${ready && canOffer ? 'is-ready' : ''}`}>
                    <span className="cand-rank num">{i + 1}</span>
                    <span className="row-main">
                      <strong><CaseRef c={c} /> <em>{c.eye} eye</em> <span className="tier">Tier {c.tier}</span></strong>
                      <small>{accepted ? `Offer accepted at ${time(accepted.respondedAt!)}`
                        : prev ? `${prev.state === 'declined' ? 'Declined' : 'No answer'} at ${time(prev.respondedAt!)} · existing place kept` : cand.reason}</small>
                    </span>
                    <span className="row-owner">{c.slot ? `Now ${dayLabel(c.slot.start)} ${time(c.slot.start)}` : `Waiting since ${c.waitingSince}`}</span>
                    <span className="row-state">{accepted ? <Pill tone="info">Accepted</Pill>
                      : pending?.caseId === c.id ? <Pill tone="signal">Offer out</Pill>
                      : c.contactHold || pendingChange(state, c.id) ? <Pill tone="warn">Contact on hold</Pill>
                      : ready && canOffer ? <Btn size="sm" variant="primary" onClick={() => setOfferFor(c.id)}>Offer</Btn>
                      : ready ? <Pill tone="plain">Screened</Pill>
                      : <Pill tone="plain">{cand.fit === 'not_opted_in' ? 'Not opted in' : prev ? 'Offered' : 'Excluded'}</Pill>}</span>
                  </div>
                );
              })}
            </div>
            {o.state === 'approved' && !pending && eligible.length === 0 && <Notice tone="info">No eligible patient is left for this opening. The theatre manager can return the time to the hospital.</Notice>}
            {canOffer && !!eligible.length && <p className="foot"><Icon name="lock" size={12} />One offer at a time. Offering out of order needs a reason that the theatre manager reviews.</p>}
          </Section>}
        </div>
        <aside className="split-side">
          <Section title="Release details">
            <Card><KV items={[
              ['Why it opened', o.reason],
              ['Released case', <span className="ref num">{o.releasedCaseId}</span>],
              ['Reported', `${o.reportedBy} · ${ago(o.reportedAt, state.clock)}`],
              ['Staffing', o.approvedBy ? `${o.approvedBy} · ${ago(o.approvedAt!, state.clock)}` : closed ? 'Closed' : 'Awaiting manager'],
              [o.approvedBy ? 'Staffed minutes' : 'Released minutes', <span className="num">{o.minutes}</span>],
              ...(o.state === 'approved' ? [['Latest safe offer', dayTime(o.latestOffer)] as [string, string]] : []),
              ['Surgeon', person(s.surgeonId).name],
            ]} /></Card>
          </Section>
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
  const skipped = c ? readyToOffer(o, state).filter(x => o.candidates.indexOf(x) < rank) : [];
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
      <Choice name="resp" label="Response to the offer" value={r} onChange={setR} options={[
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
  const params = useSearch();
  const list = [...state.calls].sort((a, b) => Number(a.state === 'done') - Number(b.state === 'done') || a.due - b.due);
  const selId = params.get('c') ?? list[0]?.id;
  const call = list.find(c => c.id === selId);
  function select(id: string) {
    params.set('c', id);
    replaceSearch(params);
  }
  return (
    <>
      <PageHead title="Calls" back={shiftReturn('/clerk')} sub="Patient calls happen only after the evidence for them is verified. Each attempt is recorded." />
      {list.length === 0 ? <Empty title="No calls" /> : (
        <div className="md">
          <div className="md-list">
            {list.map((c) => (
              <button key={c.id} className={`row row-btn ${c.id === call?.id ? 'is-sel' : ''}`}
                aria-current={c.id === call?.id || undefined} onClick={() => select(c.id)}>
                {state.cases[c.caseId].contactHold || pendingChange(state, c.caseId)
                  ? <span className="due due-warn"><Icon name="lock" size={13} /><span className="sr-only">Contact on hold</span></span>
                  : c.state === 'done' ? <span className="due due-ok"><Icon name="check" size={12} /></span> : <Due due={c.due} />}
                <span className="row-main"><strong>{c.title}</strong><small>{c.state === 'done' ? callOutcomeLabel(c.attempts.at(-1)!.outcome) : c.state === 'retry' ? `Retry · ${c.attempts.length} attempt${c.attempts.length > 1 ? 's' : ''}` : c.context}</small></span>
              </button>
            ))}
          </div>
          {call ? <CallPanel key={call.id} call={call} onRecord={(o) => act.recordCall(call.id, o)} />
            : <Empty title="This call is no longer available">Choose a current call from the list.</Empty>}
        </div>
      )}
    </>
  );
}

function CallPanel({ call, onRecord }: { call: Call; onRecord: (o: CallOutcome) => void }) {
  const { state } = useStore();
  const c = state.cases[call.caseId];
  const [pick, setPick] = useState<CallOutcome | ''>('');
  const held = c.contactHold || pendingChange(state, call.caseId);
  const active = !held && call.state !== 'done';
  const outcomes: [CallOutcome, string][] = call.purpose === 'confirmed_move'
    ? [['reached_accepted', 'Reached, confirmed'], ['reached_time', 'Reached, needs time'], ['no_answer', 'No answer'], ['wrong_number', 'Wrong number']]
    : [['reached_accepted', 'Reached, understood'], ['reached_time', 'Reached, call back'], ['no_answer', 'No answer'], ['wrong_number', 'Wrong number']];
  return (
    <Card className="call">
      <div className="call-head">
        <div>
          <h2 className="call-title">{call.title}</h2>
          <p className="muted"><strong className="ref">{c.id}</strong> · {call.context}</p>
        </div>
        {held ? <Pill tone="warn">Contact on hold</Pill> : <Pill tone="ok">{active ? 'Ready to call' : 'Done'}</Pill>}
      </div>
      {held && <Notice tone="warn" icon="lock" action={<Link rememberOrigin className="b b-secondary b-sm" to={`/clerk/cases/${c.id}`}>Review case</Link>}>
        {c.contactHold ?? 'The hospital has not confirmed this change.'} Do not call to confirm.
      </Notice>}
      {active && (
        <>
          <div className="call-checks">
            <span><Icon name="users" size={14} />Check recipient against record</span>
            <span><Icon name="check" size={14} />No contact holds</span>
            <span><Icon name="check" size={14} />Preferred language: {c.language}</span>
            <span className="num"><Icon name="phone" size={14} />{c.phone}</span>
          </div>
          <figure className="script">
            <figcaption>Scripted wording · {call.purpose === 'confirmed_move' ? 'confirmed move' : call.purpose === 'released' ? 'released booking' : 'original date kept'}</figcaption>
            <blockquote>“{call.script}”</blockquote>
          </figure>
          <div className="call-outcome">
            <h3>Call outcome</h3>
            <Segmented className="outcomes" label="Outcome" value={pick} onChange={setPick}
              options={outcomes.map(([value, label]) => ({ value, label }))} />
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
  const [review, setReview] = useState<{ id: string; action: 'matched' | 'rejected' } | null>(null);
  const [why, setWhy] = useState('');
  const open = state.exceptions.filter((e) => e.state === 'open');
  const done = state.exceptions.filter((e) => e.state !== 'open');
  const ex = open.find(e => e.id === review?.id);
  const match = review?.action === 'matched';
  function close() { setReview(null); setWhy(''); }
  function confirm() {
    if (ex && review) act.resolveException(ex.id, review.action, match ? why : undefined);
    close();
  }
  return (
    <>
      <PageHead title="Import exceptions" sub="Check each row against the hospital record before accepting a match or rejecting it." />
      {open.length === 0 ? <Empty title="No unresolved rows">Rows that can’t be matched will appear here.</Empty> : (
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
                  {e.suggestion && <Btn size="sm" variant="primary" onClick={() => setReview({ id: e.id, action: 'matched' })}>Match to {e.suggestion}</Btn>}
                  <Btn size="sm" onClick={() => setReview({ id: e.id, action: 'rejected' })}>Reject row</Btn>
                </span>
              </div>
            );
          })}
        </div>
      )}
      {done.length > 0 && (
        <Section title="Resolved today">
          <div className="rows">{done.map(e => (
            <div key={e.id} className="row">
              <span className="row-icon"><Icon name="check" size={14} /></span>
              <span className="row-main">
                <strong>Row {e.row} · {e.state === 'matched' ? `matched to ${e.suggestion}` : 'rejected'}</strong>
                <small className="mono">{e.source}</small>
                {e.confirmation && <small>{e.confirmation}</small>}
              </span>
            </div>
          ))}</div>
        </Section>
      )}
      <Modal open={!!ex} onClose={close} title={ex && (match ? `Match row ${ex.row} to ${ex.suggestion}` : `Reject row ${ex.row}?`)}
        sub={match ? 'Confirm the identity against the hospital record before matching.' : 'This row will be excluded from the published list. You can’t undo this here.'}
        footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn>
          <Btn variant={match ? 'primary' : 'danger'} disabled={match && why.trim().length < 8} onClick={confirm}>{match ? 'Match row' : 'Reject row'}</Btn></>}>
        {ex && <>
          <KV items={[
            ['Source list', dayLabel(sessionOf(state, ex.sessionId).start)],
            ['Imported row', <span className="mono">{ex.source}</span>],
            ['Problem', ex.problem],
            ...(match && ex.suggestion ? [['Proposed case', `${ex.suggestion} · ${state.cases[ex.suggestion]?.initials}`] as [string, string]] : []),
          ]} />
          {match && <Field label="How you confirmed it" hint="Use at least 8 characters. Saved with this row. Leave out personal details.">
            <textarea rows={3} value={why} onChange={e => setWhy(e.target.value)} placeholder="Which source did you check?" />
          </Field>}
        </>}
      </Modal>
    </>
  );
}

/* ---------- List import ---------- */

function DemoImportList() {
  const { state, act } = useStore();
  const selected = useSearch().get('session');
  const [sessionId, setSession] = useState(() => state.sessions.find(x => x.id === selected)?.id ?? 'wed');
  const [file, setFile] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const s = sessionOf(state, sessionId);
  const files = [`theatre2-${dayLabel(s.start).toLowerCase().replace(/ /g, '-')}-v${s.version + 1}.csv`, `theatre2-${dayLabel(s.start).toLowerCase().replace(/ /g, '-')}-export.xlsx`];
  const rows = s.slots.length;
  const destination = `/clerk/lists?session=${encodeURIComponent(s.id)}`;
  return (
    <>
      <PageHead back={returnLink({ '/clerk/lists': 'Theatre lists', '/clerk': 'Back to Today' }) ?? { to: destination, label: 'Theatre lists' }}
        title="Import a theatre list" sub="Try an import with a sample hospital file. Unmatched rows go to Import exceptions." />
      <div className="import-flow">
      <ol className="steps" aria-label="Import progress">
        {['Choose list', 'Check rows', 'Publish'].map((l, i) => <li key={l} aria-current={step === i + 1 ? 'step' : undefined}
          className={step === i + 1 ? 'is-on' : step > i + 1 ? 'is-done' : ''}>
          <span className="num">{step > i + 1 ? <Icon name="check" size={14} /> : i + 1}</span>{l}
        </li>)}
      </ol>
      {step === 1 && (
        <Card>
          <div className="form">
            <Field label="Session">
              <select value={sessionId} onChange={(e) => { setSession(e.target.value); setFile(''); }}>
                {state.sessions.map((x) => <option key={x.id} value={x.id}>{longDay(x.start)} · {x.theatre} · v{x.version}</option>)}
              </select>
            </Field>
            <fieldset className="file-set">
              <legend className="field-label">Sample hospital file</legend>
              <div className="files">
                {files.map((f) => (
                  <label key={f} className={`file ${file === f ? 'is-on' : ''}`}>
                    <input type="radio" name="file" checked={file === f} onChange={() => setFile(f)} />
                    <Icon name="file" size={17} /><span className="mono">{f}</span><small>{f.endsWith('csv') ? '2 KB' : '14 KB'}</small>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="actions"><Btn variant="primary" disabled={!file} onClick={() => setStep(2)}>Check rows</Btn></div>
          </div>
        </Card>
      )}
      {step === 2 && (
        <>
          <div className="import-selection" role="status"><Icon name="file" size={20} />
            <div><strong>{longDay(s.start)} · {s.theatre}</strong><p className="mono">{file}</p></div>
          </div>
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
        <div role="status"><Empty icon="check" title={`${longDay(s.start)} is now version ${s.version}`}>{s.theatre} · Checked {time(s.checkedAt)}. <Link to={destination} className="link">Open the theatre lists</Link></Empty></div>
      )}
      </div>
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
      <PageHead title="Reserve list" sub="Patients waiting for a first date and booked patients who opted in to earlier dates. Check eligibility on the opening before making an offer." />
      <CaseDirectory cases={pool} reserve />
    </>
  );
}
