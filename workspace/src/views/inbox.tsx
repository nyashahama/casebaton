import { useState } from 'react';
import { useStore } from '../data/store';
import { needsRecheck, visibleSessions } from '../data/session-status';
import { pendingChange } from '../data/operations';
import { person } from '../data/seed';
import { dayLabel, dayTime, inputDate, longDay, sessionTime, when } from '../data/time';
import type { Role, Task } from '../data/types';
import { canOpenCase, useBase } from '../roles';
import { LiveTaskActions } from './task-actions';
import { Schedule } from './SessionPicker';
import { CaseDirectory } from './CaseDirectory';
import { AssignedRequests } from './AssignedRequests';
import { navigate, returnLink } from '../router';
import { Btn, Card, CaseRef, Check, Choice, Empty, UnavailablePage, Field, Icon, KV, Notice, PageHead, Readiness, Section, Timeline, TaskStatePill, reqName, reqStateTone, reqStateWord, Due, Dot } from '../ui/ui';
import { TaskRow, byDue, isOpen, kindLabel, ownerText, SessionRows, Restricted } from './common';
import { dateTime } from './operation-ui';
import { procedureName, listLabel } from '../data/words';

const inboxCopy: Partial<Record<Role, string>> = {
  practice: 'Funding and arrangements for your practice’s patients.',
  surgeon: 'Procedure checks and priority reviews for your patients.',
  anaesthetist: 'Anaesthesia reviews for Theatre 2. Recheck any changed booking date.',
};

export function Inbox({ role }: { role: Role }) {
  const { state, me, api } = useStore();
  const mine = state.tasks.filter((t) => t.ownerId === me.id);
  const open = mine.filter(isOpen).sort(byDue);
  return (
    <>
      <PageHead title="Inbox" sub={api ? `${me.title} · Assigned work by deadline` : inboxCopy[role]} />
      <AssignedRequests tasks={open} />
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
      {done.length === 0 ? <Empty title="Nothing resolved yet" /> : <div className="rows">{done.map((t) => <TaskRow key={t.id} t={t} showOwner={false} onOpen={() => navigate(`${base}/tasks/${t.id}`, true)} />)}</div>}
    </>
  );
}

export function TaskDetail({ id, role }: { id: string; role: Role }) {
  const { state, me, api } = useStore();
  const base = useBase();
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return <UnavailablePage title="Request unavailable" />;
  const c = t.caseId ? state.cases[t.caseId] : undefined;
  if (c && !canOpenCase(role, me.id, c)) return <Restricted role={role} />;
  const done = !isOpen(t);
  const permittedRef = role === 'pharmacy' ? state.operations?.pharmacyCases?.find(item => item.id === t.caseId)?.label : undefined;
  const target = state.operations?.openings?.find(item => item.openingId === t.live?.openingId);
  const req = c?.requirements.find((r) => r.kind === (t.kind === 'followup' ? 'patient' : t.kind));
  const others = c?.requirements.filter(r => r.kind !== req?.kind) ?? [];
  const held = c && (c.contactHold || pendingChange(state, c.id));
  const reference = permittedRef ?? c?.label ?? c?.id;
  const context = <>{kindLabel[t.kind]}
    {!api && <> · <span className="num">{t.id}</span></>}
    {reference && <> · <span className="ref num">{reference}</span>{c?.initials && ` · ${c.initials}`}</>}
  </>;
  return (
    <>
      <PageHead back={returnLink({ [base]: role === 'pharmacy' ? 'Back to requests' : 'Back to inbox', [base + '/done']: 'Back to resolved', [base + '/schedule']: 'Back to lens schedule' })
        ?? { to: base, label: role === 'pharmacy' ? 'Requests' : 'Inbox' }} title={t.title}
        sub={api ? <span className="request-context">
          <span>{context}</span>
          <span>Owner <strong>{ownerText(t)}</strong></span>
          {t.escalation !== '—' && <span>Escalates to <strong>{t.escalation}</strong></span>}
          {t.live?.openingId && <span>Proposed opening <strong>
            {target ? dateTime(target.startsAt, api.session.timeZone) : 'Check the current opening on the source record'}
          </strong></span>}
        </span> : context}
        aside={<>{isOpen(t) && <Due due={t.due} />}<TaskStatePill state={t.state} /></>} />
      <div className="split">
        <div className="split-main">
          {!api && <Card><p className="body">{t.detail}</p></Card>}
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
                ['Current booking', c.slot ? <span className="num">{dayTime(c.slot.start)}</span> : 'Waiting for a first date'],
                ['Procedure', procedureName(c.procedure)],
                ['Current provider', c.surgeonId ? person(c.surgeonId).name : 'No booked provider'],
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
            {held && <Notice tone="warn" icon="lock">{c.contactHold ?? 'Move pending.'} Do not call to confirm.</Notice>}
            {!!others.length && (!held || !!req) && <Section title={req ? 'Other readiness' : 'Readiness'}>
              {!req ? <Readiness c={c} /> : others.every(r => r.state === 'verified')
                ? <span className="ready-all"><Icon name="check" size={14} />{others.length} other {others.length === 1 ? 'check' : 'checks'} verified</span>
                : <Readiness c={c} only={others.map(r => r.kind)} />}
            </Section>}
          </aside>
        )}
      </div>
    </>
  );
}

function FundingForm({ t }: { t: Task }) {
  const { state, act } = useStore();
  const c = state.cases[t.caseId!];
  const [route, setRoute] = useState<'scheme' | 'facility'>('scheme');
  const [ref, setRef] = useState('');
  const date = c.slot ? dayLabel(c.slot.start) : '';
  const booked = c.slot ? inputDate(c.slot.start) : '';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [scope, setScope] = useState({ procedure: false, provider: false, facility: false });
  const dateError = !from || !to ? '' : to < from ? 'The end date cannot be before the start date.'
    : booked && (booked < from || booked > to) ? `The dates must include the booking on ${date}.` : '';
  const ok = ref.trim().length >= 6 && from && to && !dateError && Object.values(scope).every(Boolean);
  function changeRoute(next: 'scheme' | 'facility') {
    setRoute(next);
    setRef('');
    setFrom('');
    setTo('');
    setScope({ procedure: false, provider: false, facility: false });
  }
  return (
    <Section title="Record the funding evidence" note={`checked against case version ${c.version}`}>
      <Card>
        <div className="form">
          <Choice name="route" label="Funding evidence" value={route} onChange={changeRoute} options={[
            { value: 'scheme', label: 'Scheme approval', note: `${c.scheme} · reference from the scheme’s own record` },
            { value: 'facility', label: 'Authorised facility decision', note: 'For a different funding route, such as a facility quote' },
          ]} />
          <div className="form-row">
            <Field label={route === 'facility' ? 'Decision reference' : 'Approval reference'} hint="At least 6 characters">
              <input className="num" value={ref} onChange={e => setRef(e.target.value)} />
            </Field>
            <Field label="Covers from"><input type="date" required aria-invalid={!!dateError} value={from} onChange={e => setFrom(e.target.value)} /></Field>
            <Field label="Covers to"><input type="date" required aria-invalid={!!dateError} value={to} onChange={e => setTo(e.target.value)} /></Field>
          </div>
          {dateError && <p className="small risk-text" role="alert">{dateError}</p>}
          <div className="verify">
            <Check checked={scope.procedure} onChange={() => setScope({ ...scope, procedure: !scope.procedure })}>Covers {procedureName(c.procedure).toLowerCase()}, {c.eye.toLowerCase()} eye</Check>
            <Check checked={scope.provider} onChange={() => setScope({ ...scope, provider: !scope.provider })}>Names {person(c.surgeonId).name} as the treating provider</Check>
            <Check checked={scope.facility} onChange={() => setScope({ ...scope, facility: !scope.facility })}>Applies at Kestrel Park Day Hospital{date && ` on ${date}`}</Check>
          </div>
          <p className="foot"><Icon name="shield" size={12} />This records cover only. The clerk sees the status. The documents stay with the practice.</p>
          <div className="actions"><Btn variant="primary" icon="check" disabled={!ok} onClick={() => act.verifyFunding(t.id, { ref: ref.trim(), route, from, to, plan: route === 'scheme' ? c.scheme : 'Facility decision' })}>Save verification</Btn>
            {t.state === 'open' && <Btn variant="ghost" onClick={() => act.setTaskState(t.id, 'in_progress')}>Accept the task</Btn>}
            {t.state !== 'awaiting_evidence' && <Btn variant="ghost" onClick={() => act.setTaskState(t.id, 'awaiting_evidence')}>{route === 'scheme' ? 'Waiting on the scheme' : 'Waiting on the facility'}</Btn>}</div>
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
  const [plan, setPlan] = useState('');
  const [note, setNote] = useState('');
  const [sideOk, setSideOk] = useState(false);
  const ok = decision === 'attest' ? ref.trim().length >= 4 && (kind === 'anaesthesia' ? !!plan : sideOk)
    : decision === 'route' && note.trim().length >= 6;
  function choose(next: 'attest' | 'route' | '') {
    setDecision(next);
    setPlan('');
    setNote('');
    setSideOk(false);
    setRef('');
  }
  function save() {
    if (!decision || !ok) return;
    const reference = kind === 'anaesthesia' ? `${ref.trim()} · ${plan}` : ref.trim();
    act.attest(t.id, kind, { decision, ref: decision === 'attest' ? reference : '', note: note.trim() });
    choose('');
  }
  return (
    <Section title={c.slot ? dayTime(c.slot.start) : 'Review'} note={kind === 'clinical' ? 'Procedure and side' : 'Anaesthesia review'}>
      <Card>
        <div className="form">
          {kind === 'clinical' && (
            <div className="side-confirm">
              <span className="side-eye">{c.eye} eye</span>
              <span className="muted">{procedureName(c.procedure)} · {c.lens}</span>
            </div>
          )}
          <Choice name="dec" label="Review decision" value={decision} onChange={choose} options={[
            { value: 'attest', label: kind === 'clinical' ? 'I attest this procedure and side' : 'Fit for day-case anaesthesia on this date', note: 'Recorded in your name against this booking' },
            { value: 'route', label: 'I can’t attest yet', note: 'The coordinator sees the reason. Readiness stays blocked.' },
          ]} />
          {decision === 'attest' && (
            <div className="form-row">
              {kind === 'anaesthesia' && (
                <Field label="Anaesthetic plan">
                  <select value={plan} onChange={(e) => setPlan(e.target.value)}>
                    <option value="" disabled>Choose the recorded plan</option>
                    <option>Topical with sedation</option><option>Sub-Tenon block</option><option>Peribulbar block</option><option>General anaesthesia</option>
                  </select>
                </Field>
              )}
              <Field label="Clinical record reference" hint="Enter at least 4 characters. Only the reference is stored."><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} placeholder={kind === 'clinical' ? 'CR-…' : 'AN-…'} /></Field>
            </div>
          )}
          {decision === 'attest' && kind === 'clinical' && <Check checked={sideOk} onChange={() => setSideOk((v) => !v)}>The clinical record states the {c.eye.toLowerCase()} eye</Check>}
          {decision === 'route' && <Field label="What’s needed first" hint="At least 6 characters"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
          <div className="actions"><Btn variant="primary" disabled={!ok} onClick={save}>Save</Btn></div>
        </div>
      </Card>
    </Section>
  );
}

function PriorityForm({ t }: { t: Task }) {
  const { state, act } = useStore();
  const c = state.cases[t.caseId!];
  const tiers = { '1': 1, '2': 2, '3': 3 } as const;
  const [tier, setTier] = useState<keyof typeof tiers | ''>('');
  const [ref, setRef] = useState('');
  return (
    <Section title="Clinical priority" note={`Current tier ${c.tier}`}>
      <Card>
        <div className="form">
          <Choice name="tier" label="Clinical priority" value={tier} onChange={setTier} options={[
            { value: '1', label: 'Tier 1', note: 'Vision loss affecting safety or independence' },
            { value: '2', label: 'Tier 2', note: 'Significant impairment of daily activities' },
            { value: '3', label: 'Tier 3', note: 'Routine' },
          ]} />
          <Field label="Clinical record reference" hint="At least 4 characters"><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="CR-…" /></Field>
          <p className="foot"><Icon name="flag" size={12} />The priority is dated. The reserve list reorders the next time an opening is screened.</p>
          <div className="actions"><Btn variant="primary" disabled={!tier || ref.trim().length < 4} onClick={() => {
            if (tier) act.attest(t.id, 'clinical', { decision: 'attest', ref: ref.trim(), note: '', tier: tiers[tier] });
          }}>Save priority</Btn></div>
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
          <Choice name="arr" label="What was agreed" value={pick} onChange={setPick} options={[...options.map((o) => ({ value: o, label: o })), { value: 'other', label: 'Something else' }]} />
          {pick === 'other' && <Field label="What was agreed" hint="At least 6 characters"><textarea rows={2} value={other} onChange={(e) => setOther(e.target.value)} /></Field>}
          <div className="actions"><Btn variant="primary" disabled={text.trim().length < 6} onClick={() => act.recordArrangement(t.id, text.trim())}>Save</Btn></div>
        </div>
      </Card>
    </Section>
  );
}

/* ---------- Patients and lists ---------- */

export function Patients({ role }: { role: Role }) {
  const { state, me, api } = useStore();
  const list = Object.values(state.cases).filter((c) => canOpenCase(role, me.id, c)).sort((a, b) => (a.slot?.start ?? 1e9) - (b.slot?.start ?? 1e9));
  return (
    <>
      <PageHead title={role === 'practice' ? 'Our patients' : 'My patients'} sub={api ? "Cases available to you under your current assignment and grants." : role === 'practice' ? `${me.team} patients with a case at Kestrel Park. List-wide patient details stay restricted.` : 'Patients clinically assigned to you at Kestrel Park.'} />
      <CaseDirectory cases={list} />
    </>
  );
}

export function ClinicalLists({ role }: { role: Role }) {
  const { state, me, api } = useStore();
  const sessions = visibleSessions(state.sessions, role, me.id, !!api);
  return (
    <>
      <PageHead title={role === 'surgeon' ? 'My lists' : 'Theatre lists'} sub={api ? "Current booked rows within your case access." : role === 'surgeon' ? 'Your coming sessions in Theatre 2, with what is still to verify.' : 'Coming sessions in Theatre 2, filtered to anaesthesia readiness.'} />
      <Schedule sessions={sessions}>
        {s => (
          <Section key={s.id} title={<span className="num">{longDay(s.start)} · {sessionTime(s)}</span>} note={`${s.theatre} · ${person(s.surgeonId).name} · ${listLabel(s.version)}`}>
            {needsRecheck(s, state.clock) && <Notice tone="warn">Last checked {dayTime(s.checkedAt)}. Treat these rows as unconfirmed until the list is rechecked.</Notice>}
            <SessionRows s={s} role={role} meId={me.id} />
          </Section>
        )}
      </Schedule>
    </>
  );
}
