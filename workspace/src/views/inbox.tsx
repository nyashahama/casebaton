import { useState } from 'react';
import { useStore, sessionOf } from '../data/store';
import { person } from '../data/seed';
import { dayLabel, dayTime, greeting, longDay, time, when } from '../data/time';
import type { Role, Task } from '../data/types';
import { canOpenCase, useBase } from '../roles';
import { LiveTaskActions } from './task-actions';
import { navigate } from '../router';
import { Btn, Card, CaseRef, Check, Choice, Empty, Field, Icon, KV, Notice, PageHead, Readiness, Section, Stats, Timeline, TaskStatePill, reqName, reqStateTone, reqStateWord, Due, Dot, TableWrap } from '../ui/ui';
import { TaskRow, byDue, isOpen, kindLabel, ownerText, SessionRows, Restricted } from './common';
import { procedureName, listLabel } from '../data/words';

const inboxCopy: Partial<Record<Role, string>> = {
  practice: 'Requests for your practice’s patients at Kestrel Park. You see only patients assigned to your practice.',
  surgeon: 'Attestations and reviews for your own patients. Each is recorded against one booking.',
  anaesthetist: 'Anaesthesia reviews for Theatre 2. A date change asks for a recheck.',
};

export function Inbox({ role }: { role: Role }) {
  const { state, me, api } = useStore();
  const base = useBase();
  const mine = state.tasks.filter((t) => t.ownerId === me.id);
  const open = mine.filter(isOpen).sort(byDue);
  const overdue = open.filter((t) => t.due < state.clock).length;
  const today = open.filter((t) => Math.floor(t.due / 1440) === Math.floor(state.clock / 1440)).length;
  const resolved = mine.filter((t) => t.state === 'resolved').length;
  return (
    <>
      <PageHead title={`${greeting(state.clock)}, ${me.name.startsWith('Dr') ? `Dr ${me.name.split(' ').at(-1)}` : me.name.split(' ')[0]}.`} sub={<>{longDay(state.clock)} · {me.team ?? me.title} · {api ? "Requests assigned to you." : inboxCopy[role]}</>} />
      <Stats items={[
        { label: 'Open requests', value: open.length, note: role === 'practice' ? 'For your practice' : 'For your patients' },
        { label: 'Due today', value: today, tone: today ? 'warn' : undefined, note: today ? 'Before the end of the day' : 'Nothing else due today' },
        { label: 'Overdue', value: overdue, tone: overdue ? 'risk' : undefined, note: overdue ? `Escalates to ${open[0]?.escalation.split(' · ')[0]}` : 'Nothing overdue' },
        ...(!api ? [{ label: 'Resolved', value: resolved, tone: resolved ? 'ok' as const : undefined, note: 'Closed with evidence' }] : []),
      ]} />
      <Section title="Waiting for you" note="earliest due first">
        {open.length === 0 ? <Empty title="Your inbox is clear">New requests for your {role === 'practice' ? 'practice' : 'patients'} will appear here with a due time.</Empty>
          : <div className="rows">{open.map((t) => <TaskRow key={t.id} t={t} showOwner={false} onOpen={() => navigate(`${base}/tasks/${t.id}`)} />)}</div>}
      </Section>
    </>
  );
}

export function Resolved() {
  const { state, me } = useStore();
  const base = useBase();
  const done = state.tasks.filter((t) => t.ownerId === me.id && !isOpen(t));
  return (
    <>
      <PageHead title="Resolved" sub="Requests you have closed. Evidence revisions are kept with each case." />
      {done.length === 0 ? <Empty title="Nothing resolved yet" /> : <div className="rows">{done.map((t) => <TaskRow key={t.id} t={t} showOwner={false} onOpen={() => navigate(`${base}/tasks/${t.id}`)} />)}</div>}
    </>
  );
}

export function TaskDetail({ id, role }: { id: string; role: Role }) {
  const { state, me, api } = useStore();
  const base = useBase();
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return <Empty icon="search" title={`No request ${id}`} />;
  const c = t.caseId ? state.cases[t.caseId] : undefined;
  if (c && !canOpenCase(role, me.id, c)) return <Restricted role={role} />;
  const done = !isOpen(t);
  const req = c?.requirements.find((r) => r.kind === (t.kind === 'followup' || t.kind === 'priority' ? 'patient' : t.kind));
  return (
    <>
      <PageHead back={{ to: base, label: 'Inbox' }} title={t.title}
        sub={<>{kindLabel[t.kind]}{!api && <> · <span className="num">{t.id}</span></>}{c && <> · <span className="ref num">{c.label ?? c.id}</span>{c.initials && ` · ${c.initials}`}</>}</>}
        aside={<>{isOpen(t) && <Due due={t.due} />}<TaskStatePill state={t.state} /></>} />
      <div className="split">
        <div className="split-main">
          {!api && <Card><p className="body">{t.detail}</p></Card>}
          {api && <Card><KV items={[
            ['Owner', ownerText(t)],
            ['Escalates to', t.escalation],
            ...(t.live?.openingId ? [['Needed for', 'An earlier staffed opening this patient may be offered'] as [string, string]] : []),
          ]} /></Card>}
          {api && done && <Notice tone="ok">{t.state === 'resolved' ? 'Done. The evidence or follow-up is recorded with the case.' : 'This task was withdrawn.'}</Notice>}
          {api ? <LiveTaskActions task={t} /> : done ? (
            <Notice tone="ok" icon="check">{t.history.at(-1)?.what} · {t.history.at(-1)?.who} · {when(t.history.at(-1)!.at, state.clock)}</Notice>
          ) : (
            <>
              {t.kind === 'funding' && <FundingForm t={t} />}
              {(t.kind === 'clinical' || t.kind === 'anaesthesia') && <AttestForm t={t} />}
              {t.kind === 'priority' && <PriorityForm t={t} />}
              {(t.kind === 'patient' || t.kind === 'followup') && <ArrangementForm t={t} />}
            </>
          )}
          {!!t.history.length && <Section title="History"><Timeline items={t.history} now={state.clock} /></Section>}
        </div>
        {c && (
          <aside className="split-side">
            <Card>
              <p className="side-case"><CaseRef c={c} /> <span className="muted">· {c.eye} eye</span></p>
              <KV items={[
                ['Booking', c.slot ? <span className="num">{dayTime(c.slot.start)}</span> : 'Waiting for a first date'],
                ['Procedure', procedureName(c.procedure)],
                ['Surgeon', person(c.surgeonId).name],
                ...(role === 'practice' ? [['Funding route', c.scheme] as [string, string]] : []),
                ['Clinical priority', c.priority ?? `${c.tier}`],
              ]} />
            </Card>
            {req && (
              <Card>
                <p className="eyebrow">{reqName(req.kind)} · current evidence</p>
                <p className="req-now"><Dot tone={reqStateTone(req.state)} />{reqStateWord(req.state)}</p>
                <p className="muted small">{req.summary}{req.source && <> · <span className="num">{req.source}</span></>}</p>
              </Card>
            )}
            <Section title="Other readiness"><Readiness c={c} /></Section>
          </aside>
        )}
      </div>
    </>
  );
}

function FundingForm({ t }: { t: Task }) {
  const { state, act } = useStore();
  const c = state.cases[t.caseId!];
  const [route, setRoute] = useState<'scheme' | 'facility' | ''>('scheme');
  const [ref, setRef] = useState('');
  const date = c.slot ? dayLabel(c.slot.start) : '';
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState('Fri 27 Mar');
  const [scope, setScope] = useState({ procedure: false, provider: false, facility: false });
  const ok = route && ref.trim().length >= 6 && from && to && Object.values(scope).every(Boolean);
  return (
    <Section title="Record the funding evidence" note={`checked against case version ${c.version}`}>
      <Card>
        <div className="form">
          <Choice name="route" value={route} onChange={setRoute} options={[
            { value: 'scheme', label: 'Scheme approval', note: `${c.scheme} · reference from the scheme’s own record` },
            { value: 'facility', label: 'Authorised facility decision', note: 'For a different funding route, such as a facility quote' },
          ]} />
          <div className="form-row">
            <Field label={route === 'facility' ? 'Decision reference' : 'Approval reference'}><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="AUTH-88…" /></Field>
            <Field label="Covers from"><input value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Covers to"><input value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          <div className="verify">
            <Check checked={scope.procedure} onChange={() => setScope({ ...scope, procedure: !scope.procedure })}>Covers {procedureName(c.procedure).toLowerCase()}, {c.eye.toLowerCase()} eye</Check>
            <Check checked={scope.provider} onChange={() => setScope({ ...scope, provider: !scope.provider })}>Names {person(c.surgeonId).name} as the treating provider</Check>
            <Check checked={scope.facility} onChange={() => setScope({ ...scope, facility: !scope.facility })}>Applies at Kestrel Park Day Hospital{date && ` on ${date}`}</Check>
          </div>
          <p className="foot"><Icon name="shield" size={12} />Cover and collection are separate facts. This records cover only. The clerk sees the status, not the documents.</p>
          <div className="actions"><Btn variant="primary" icon="check" disabled={!ok} onClick={() => act.verifyFunding(t.id, { ref: ref.trim(), route, from, to, plan: c.scheme })}>Save verification</Btn>
            {t.state === 'open' && <Btn variant="ghost" onClick={() => act.setTaskState(t.id, 'in_progress')}>Accept the task</Btn>}
            <Btn variant="ghost" onClick={() => act.setTaskState(t.id, 'awaiting_evidence')}>Waiting on the scheme</Btn></div>
        </div>
      </Card>
    </Section>
  );
}

function AttestForm({ t }: { t: Task }) {
  const { state, act } = useStore();
  const c = state.cases[t.caseId!];
  const kind = t.kind as 'clinical' | 'anaesthesia';
  const [decision, setDecision] = useState<'attest' | 'route' | ''>('');
  const [ref, setRef] = useState('');
  const [plan, setPlan] = useState('Topical with sedation');
  const [note, setNote] = useState('');
  const [sideOk, setSideOk] = useState(false);
  const ok = decision === 'attest' ? ref.trim().length >= 4 && (kind === 'anaesthesia' || sideOk) : decision === 'route' ? note.trim().length >= 6 : false;
  return (
    <Section title={kind === 'clinical' ? 'Attest procedure and side' : 'Record the anaesthesia review'} note={c.slot ? `for ${dayTime(c.slot.start)}` : undefined}>
      <Card>
        <div className="form">
          {kind === 'clinical' && (
            <div className="side-confirm">
              <span className="side-eye">{c.eye} eye</span>
              <span className="muted">{procedureName(c.procedure)} · {c.lens}</span>
            </div>
          )}
          <Choice name="dec" value={decision} onChange={setDecision} options={[
            { value: 'attest', label: kind === 'clinical' ? 'I attest this procedure and side' : 'Fit for day-case anaesthesia on this date', note: 'Recorded in your name against this booking' },
            { value: 'route', label: 'I can’t attest yet', note: 'The coordinator sees the reason. Readiness stays blocked.' },
          ]} />
          {decision === 'attest' && (
            <div className="form-row">
              {kind === 'anaesthesia' && (
                <Field label="Anaesthetic plan">
                  <select value={plan} onChange={(e) => setPlan(e.target.value)}><option>Topical with sedation</option><option>Sub-Tenon block</option><option>Peribulbar block</option><option>General anaesthesia</option></select>
                </Field>
              )}
              <Field label="Clinical record reference" hint="CaseBaton keeps the reference, not the record."><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} placeholder={kind === 'clinical' ? 'CR-…' : 'AN-…'} /></Field>
            </div>
          )}
          {decision === 'attest' && kind === 'clinical' && <Check checked={sideOk} onChange={() => setSideOk((v) => !v)}>The clinical record states the {c.eye.toLowerCase()} eye</Check>}
          {decision === 'route' && <Field label="What’s needed first"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: needs an ECG before I can review" /></Field>}
          <div className="actions"><Btn variant="primary" disabled={!ok} onClick={() => act.attest(t.id, kind, { decision: decision as 'attest', ref: kind === 'anaesthesia' && decision === 'attest' ? `${ref.trim()} · ${plan}` : ref.trim(), note })}>Save</Btn></div>
        </div>
      </Card>
    </Section>
  );
}

function PriorityForm({ t }: { t: Task }) {
  const { state, act } = useStore();
  const c = state.cases[t.caseId!];
  const [tier, setTier] = useState<'1' | '2' | '3' | ''>(String(c.tier) as '1');
  const [ref, setRef] = useState('');
  return (
    <Section title="Clinical priority">
      <Card>
        <div className="form">
          <Choice name="tier" value={tier} onChange={setTier} options={[
            { value: '1', label: 'Tier 1', note: 'Vision loss affecting safety or independence' },
            { value: '2', label: 'Tier 2', note: 'Significant impairment of daily activities' },
            { value: '3', label: 'Tier 3', note: 'Routine' },
          ]} />
          <Field label="Clinical record reference"><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="CR-…" /></Field>
          <p className="foot"><Icon name="flag" size={12} />The priority is dated. The reserve list reorders the next time an opening is screened.</p>
          <div className="actions"><Btn variant="primary" disabled={!tier || ref.trim().length < 4} onClick={() => act.attest(t.id, 'clinical', { decision: 'attest', ref: ref.trim(), note: '', tier: Number(tier) as 1 })}>Save priority</Btn></div>
        </div>
      </Card>
    </Section>
  );
}

function ArrangementForm({ t }: { t: Task }) {
  const { act } = useStore();
  const options = t.kind === 'followup'
    ? ['Patient keeps their place; rooms will offer the next suitable date', 'New date agreed with the patient; hospital booking requested', 'Patient asked to come off the list; surgeon informed']
    : t.kind === 'patient' && t.title.includes('escort') ? ['Daughter will escort the patient home', 'Facility transport booked for discharge'] : ['Family member drops off at 09:00; start moved to 09:30 is fine', 'Facility shuttle booked for 07:30'];
  const [pick, setPick] = useState('');
  const [other, setOther] = useState('');
  const text = pick === 'other' ? other : pick;
  return (
    <Section title={t.kind === 'followup' ? 'Record the follow-up' : 'Record the arrangement'}>
      <Card>
        <div className="form">
          <Choice name="arr" value={pick} onChange={setPick} options={[...options.map((o) => ({ value: o, label: o })), { value: 'other', label: 'Something else' }]} />
          {pick === 'other' && <Field label="What was agreed"><textarea rows={2} value={other} onChange={(e) => setOther(e.target.value)} /></Field>}
          <div className="actions"><Btn variant="primary" disabled={text.trim().length < 6} onClick={() => act.recordArrangement(t.id, text.trim())}>Save</Btn></div>
        </div>
      </Card>
    </Section>
  );
}

/* ---------- Patients and lists ---------- */

export function Patients({ role }: { role: Role }) {
  const { state, me, api } = useStore();
  const base = useBase();
  const list = Object.values(state.cases).filter((c) => canOpenCase(role, me.id, c)).sort((a, b) => (a.slot?.start ?? 1e9) - (b.slot?.start ?? 1e9));
  return (
    <>
      <PageHead title={role === 'practice' ? 'Our patients' : 'My patients'} sub={api ? "Cases available to you under your current assignment and grants." : role === 'practice' ? `${me.team} patients with a case at Kestrel Park. List-wide patient details stay restricted.` : 'Patients clinically assigned to you at Kestrel Park.'} />
      <TableWrap>
        <table className="table">
          <thead><tr><th>Case</th><th>Booking</th><th>Tier</th>{!api && <th>Earlier dates</th>}<th>Readiness</th></tr></thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.id} className="is-link" onClick={() => navigate(`${base}/cases/${c.id}`)}>
                <td className="nowrap"><CaseRef c={c} /> <span className="muted">{c.eye}</span></td>
                <td className="num">{c.slot ? dayTime(c.slot.start) : <span className="muted">Waiting since {c.waitingSince}</span>}</td>
                <td className="num">{c.priority ?? c.tier}</td>
                {!api && <td>{c.optIn ? 'Opted in' : <span className="muted">No</span>}</td>}
                <td><Readiness c={c} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}

export function ClinicalLists({ role }: { role: Role }) {
  const { state, me, api } = useStore();
  const sessions = api ? state.sessions : state.sessions.filter((s) => role !== 'surgeon' || s.surgeonId === me.id).filter((s) => s.day >= 3 && s.day <= 5 || role === 'surgeon');
  return (
    <>
      <PageHead title={role === 'surgeon' ? 'My lists' : 'Theatre lists'} sub={api ? "Current booked rows within your case access." : role === 'surgeon' ? 'Your coming sessions in Theatre 2, with what is still to verify.' : 'Coming sessions in Theatre 2, filtered to anaesthesia readiness.'} />
      <div className="stack">
        {sessions.length === 0 && <Empty title="No lists assigned to you" />}
        {sessions.map((s) => (
          <Section key={s.id} title={<span className="num">{longDay(s.start)} · {time(s.start)}–{time(s.end)}</span>} note={`${s.theatre} · ${person(s.surgeonId).name} · ${listLabel(s.version)}`}>
            <SessionRows s={sessionOf(state, s.id)} role={role} meId={me.id} />
          </Section>
        ))}
      </div>
    </>
  );
}
