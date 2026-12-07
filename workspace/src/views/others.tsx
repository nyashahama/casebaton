import { navigate } from '../router';
import { LiveAudit, LiveMembers } from './admin-live';
import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { dayLabel, dayTime, greeting, longDay, rand, time, when } from '../data/time';
import type { Capability, FinanceState, Member, RegisterEntry, Role, Task } from '../data/types';
import { roles } from '../roles';
import { staff } from '../data/seed';
import {
  Btn, Card, Check, Choice, Due, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section, Segmented, Stats, TaskStatePill,
} from '../ui/ui';
import { MoveRow, isOpen } from './common';
import { LiveFormerSlots, LiveReconciliation } from './finance';
import { LiveConnectors } from './financeReports';
import { CaseVerificationPanel } from './task-actions';

/* ================= Hospital booker ================= */

export function BookingQueue() {
  const { state, me } = useStore();
  const unknown = state.moves.filter((m) => m.state === 'unknown');
  const prepared = state.moves.filter((m) => m.state === 'prepared');
  const submitted = state.moves.filter((m) => m.state === 'submitted');
  const confirmed = state.moves.filter((m) => m.state === 'confirmed');
  return (
    <>
      <PageHead title={`${greeting(state.clock)}, ${me.name.split(' ')[0]}.`} sub={<>{longDay(state.clock)} · You change the official hospital booking under your own sign-in, then verify both ends.</>} />
      <Stats items={[
        { label: 'Reply missing', value: unknown.length, tone: unknown.length ? 'warn' : undefined, note: 'Reconcile first' },
        { label: 'Ready to book', value: prepared.length, tone: prepared.length ? 'signal' : undefined, note: 'Patient accepted' },
        { label: 'Checking both ends', value: submitted.length, note: 'Change made' },
        { label: 'Confirmed', value: confirmed.length, tone: 'ok', note: 'Calls handed to the clerk' },
      ]} />
      {unknown.length > 0 && <Section title="Reply missing" note="the outcome is uncertain until you check the hospital record"><div className="rows">{unknown.map((m) => <MoveRow key={m.id} m={m} />)}</div></Section>}
      <Section title="Ready to book" note="accepted offers, oldest first">
        {prepared.length === 0 ? <Empty title="No accepted offers waiting">When a patient accepts an offer, the move appears here with the evidence you need.</Empty> : <div className="rows">{prepared.map((m) => <MoveRow key={m.id} m={m} />)}</div>}
      </Section>
      {submitted.length > 0 && <Section title="Checking both ends"><div className="rows">{submitted.map((m) => <MoveRow key={m.id} m={m} />)}</div></Section>}
    </>
  );
}

/* ================= Pharmacy and stock ================= */

export function Requests() {
  const { state, me, api } = useStore();
  const mine = state.tasks.filter((t) => t.ownerId === me.id);
  const open = mine.filter(isOpen).sort((a, b) => a.due - b.due);
  const done = mine.filter((t) => !isOpen(t));
  const [sel, setSel] = useState<Task | null>(null);
  return (
    <>
      <PageHead title="Requests" sub="Lens and equipment requests against the clinician’s specification. You see the case reference, item and interval, not the patient." />
      <Stats items={[
        { label: 'Open requests', value: open.length },
        { label: 'On order', value: open.filter((t) => t.state === 'awaiting_evidence').length, tone: 'warn' },
        { label: 'Due today', value: open.filter((t) => Math.floor(t.due / 1440) === Math.floor(state.clock / 1440)).length },
        { label: 'Reserved', value: done.length, tone: 'ok' },
      ]} />
      <Section title="Waiting for you">
        {open.length === 0 ? <Empty title="No open requests" /> : (
          <div className="rows">
            {open.map((t) => {
              const c = state.cases[t.caseId!];
              if (api) return (
                <button key={t.id} className="row row-btn" onClick={() => navigate(`/pharmacy/tasks/${t.id}`)}>
                  <Due due={t.due} /><span className="row-main"><strong>{t.title}</strong><small>{t.caseId}</small></span>
                  <TaskStatePill state={t.state} /><Icon name="chevron" size={13} className="row-go" />
                </button>
              );
              return (
                <button key={t.id} className="row row-btn" onClick={() => setSel(t)}>
                  <Due due={t.due} />
                  <span className="row-main"><strong>{c.lens}</strong><small><span className="ref num">{c.id}</span> · {c.eye} eye · {c.slot ? dayTime(c.slot.start) : 'not booked'}</small></span>
                  <span className="row-owner">{c.requirements.find((r) => r.kind === 'lens')?.summary}</span>
                  <span className="row-state"><TaskStatePill state={t.state} /></span>
                  <Icon name="chevron" size={13} className="row-go" />
                </button>
              );
            })}
          </div>
        )}
      </Section>
      {done.length > 0 && (
        <Section title="Reserved">
          <div className="rows">{done.map((t) => {
            if (api) return (
              <button key={t.id} className="row row-btn" onClick={() => navigate(`/pharmacy/tasks/${t.id}`)}>
                <span className="row-icon"><Icon name="check" size={14} /></span>
                <span className="row-main"><strong>{t.title}</strong><small>{t.caseId}</small></span>
                <TaskStatePill state={t.state} />
              </button>
            );
            const c = state.cases[t.caseId!];
            return <div key={t.id} className="row"><span className="row-icon"><Icon name="check" size={14} /></span><span className="row-main"><strong>{c.lens}</strong><small><span className="ref num">{c.id}</span> · {t.history.at(-1)?.what}</small></span></div>;
          })}</div>
        </Section>
      )}
      {api && api.session.capabilities.includes('verify_resources') && <PharmacyResourceRecorder />}
      <LensModal t={sel} onClose={() => setSel(null)} />
    </>
  );
}

type PharmacyCaseRef = { id: string; label: string; procedure: string; side: string; bookingId: string | null };

function PharmacyResourceRecorder() {
  const { api } = useStore();
  const [cases, setCases] = useState<PharmacyCaseRef[]>([]);
  const [caseId, setCaseId] = useState('');
  useEffect(() => {
    if (!api) return;
    api.get<{ cases: PharmacyCaseRef[] }>('/workspace').then((page) => setCases(page.cases), () => setCases([]));
  }, [api]);
  const chosen = cases.find((c) => c.id === caseId);
  return <Section title="Verify resources for a booking or staffed opening" note="Case reference, procedure and side only. Patient details stay restricted.">
    <Card>
      <Field label="Case reference">
        <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
          <option value="">Choose a case reference</option>
          {cases.map((c) => <option key={c.id} value={c.id}>{c.label} · {c.procedure} · {c.side}</option>)}
        </select>
      </Field>
    </Card>
    {chosen && <CaseVerificationPanel key={chosen.id} caseId={chosen.id} bookingId={chosen.bookingId} allowedKinds={['resources']} />}
  </Section>;
}

function LensModal({ t, onClose }: { t: Task | null; onClose: () => void }) {
  const { state, act } = useStore();
  const [outcome, setOutcome] = useState<'reserved' | 'arriving' | 'unavailable' | ''>('');
  const [ref, setRef] = useState('');
  const [eta, setEta] = useState('Tue 07:00');
  const c = t ? state.cases[t.caseId!] : null;
  const close = () => { setOutcome(''); setRef(''); onClose(); };
  return (
    <Modal open={!!t} onClose={close} title={c?.lens} sub={c && <><span className="ref num">{c.id}</span> · {c.eye} eye · needed {c.slot ? dayTime(c.slot.start) : ''}</>}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!outcome || ref.trim().length < 3} onClick={() => { act.recordLens(t!.id, outcome as 'reserved', ref.trim(), eta); close(); }}>Record</Btn></>}>
      {t && <p className="body-sm">{t.detail}</p>}
      <Choice name="lens" value={outcome} onChange={setOutcome} options={[
        { value: 'reserved', label: 'In stock and reserved', note: 'Verifies the lens check for this booking' },
        { value: 'arriving', label: 'On order', note: 'Stays blocked until it arrives and is reserved' },
        { value: 'unavailable', label: 'Not available for this date', note: 'The coordinator and surgeon see the reason' },
      ]} />
      {outcome && (
        <div className="form-row">
          <Field label={outcome === 'reserved' ? 'Stock reservation reference' : 'Order or supplier reference'}><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} placeholder={outcome === 'reserved' ? 'SR-…' : 'PO-…'} /></Field>
          {outcome === 'arriving' && <Field label="Supplier ETA"><input value={eta} onChange={(e) => setEta(e.target.value)} /></Field>}
        </div>
      )}
    </Modal>
  );
}

export function LensSchedule() {
  const { state, api } = useStore();
  if (api) return <>
    <PageHead title="Lens schedule" sub="Resource checks assigned to your account, in due order." />
    <Section title="Scheduled checks">
      {state.tasks.length === 0 ? <Empty title="No assigned checks" /> : <div className="rows">
        {[...state.tasks].sort((a, b) => a.due - b.due).map((task) =>
          <button key={task.id} className="row row-btn" onClick={() => navigate(`/pharmacy/tasks/${task.id}`)}>
            <Due due={task.due} /><span className="row-main"><strong>{task.title}</strong><small>{task.caseId}</small></span>
            <TaskStatePill state={task.state} />
          </button>)}
      </div>}
    </Section>
  </>;
  return (
    <>
      <PageHead title="Lens schedule" sub="Every booked case in Theatre 2 with its specified lens. Case references only." />
      <div className="stack">
        {state.sessions.map((s) => (
          <Section key={s.id} title={<span className="num">{longDay(s.start)}</span>} note={`${time(s.start)}–${time(s.end)} · list v${s.version}`}>
            <div className="rows">
              {s.slots.filter((x) => x.caseId).map((x) => {
                const c = state.cases[x.caseId!];
                const r = c.requirements.find((q) => q.kind === 'lens')!;
                const tone = r.state === 'verified' ? 'ok' : r.state === 'blocked' ? 'risk' : 'warn';
                return (
                  <div key={x.start} className="row">
                    <span className="due due-plain num">{time(x.start)}</span>
                    <span className="row-main"><strong>{c.lens}</strong><small><span className="ref num">{c.id}</span> · {c.eye} eye{r.source ? ` · ${r.source}` : ''}</small></span>
                    <Pill tone={tone}>{r.state === 'verified' ? 'Reserved' : r.state === 'blocked' ? r.summary.startsWith('On order') || r.summary.startsWith('Toric') ? 'On order' : 'Unavailable' : 'To reserve'}</Pill>
                  </div>
                );
              })}
            </div>
          </Section>
        ))}
      </div>
    </>
  );
}

/* ================= Finance ================= */

const finTone: Record<FinanceState, 'warn' | 'info' | 'ok' | 'risk'> = { pending: 'warn', linked: 'info', reconciled: 'ok', query: 'risk' };
const finWord: Record<FinanceState, string> = { pending: 'Ledger link needed', linked: 'Awaiting remittance', reconciled: 'Reconciled', query: 'Query open' };
const outWord = { completed: 'Completed', cancelled_day: 'Cancelled on the day', not_recorded: 'Register entry missing' };

export function Reconciliation() {
  const { api } = useStore();
  return api ? <LiveReconciliation api={api} /> : <DemoReconciliation />;
}

function DemoReconciliation() {
  const { state } = useStore();
  const [filter, setFilter] = useState<'open' | 'all' | 'query'>('open');
  const [link, setLink] = useState<RegisterEntry | null>(null);
  const [query, setQuery] = useState<RegisterEntry | null>(null);
  const rows = state.register.filter((r) => filter === 'all' || (filter === 'query' ? r.finance === 'query' : r.finance !== 'reconciled'));
  const groups = Array.from(new Set(rows.map((r) => r.sessionLabel)));
  const sum = (f: (r: RegisterEntry) => boolean) => state.register.filter(f).length;
  return (
    <>
      <PageHead title="Reconciliation" sub="Register outcomes linked to episode and ledger references. Finance can’t change clinical readiness." />
      <Stats items={[
        { label: 'Ledger link needed', value: sum((r) => r.finance === 'pending'), tone: 'warn' },
        { label: 'Awaiting remittance', value: sum((r) => r.finance === 'linked'), tone: 'info' },
        { label: 'Queries open', value: sum((r) => r.finance === 'query'), tone: 'risk' },
        { label: 'Reconciled', value: sum((r) => r.finance === 'reconciled'), tone: 'ok' },
      ]} />
      <div className="filters">
        <Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Open' }, { value: 'query', label: 'Queries' }, { value: 'all', label: 'All' }]} />
      </div>
      {rows.length === 0 ? <Empty title="Nothing to reconcile" /> : groups.map((g) => (
        <Section key={g} title={g} note="session closed">
          <div className="table-wrap">
            <table className="table table-fixed">
              <colgroup><col style={{ width: '15%' }} /><col style={{ width: '13%' }} /><col style={{ width: '10%' }} /><col style={{ width: '10%' }} /><col style={{ width: '10%' }} /><col style={{ width: '18%' }} /><col style={{ width: '24%' }} /></colgroup>
              <thead><tr><th>Case</th><th>Register</th><th>Episode</th><th>Ledger</th><th className="r">Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.filter((r) => r.sessionLabel === g).map((r) => (
                  <tr key={r.id}>
                    <td><span className="ref num">{r.caseId}</span>{r.moved && <small className="cell-note">{r.moved}</small>}</td>
                    <td>{outWord[r.outcome]}{r.registerRef && <small className="cell-note num">{r.registerRef}</small>}</td>
                    <td className="num">{r.episodeRef}</td>
                    <td className="num">{r.ledgerRef ?? <span className="muted">—</span>}</td>
                    <td className="num r">{r.amount ? rand(r.amount) : <span className="muted">—</span>}</td>
                    <td><Pill tone={finTone[r.finance]}>{finWord[r.finance]}</Pill>{r.note && <small className="cell-note">{r.note}</small>}</td>
                    <td className="cell-actions">
                      {r.finance === 'pending' && r.outcome === 'completed' && <Btn size="sm" variant="primary" onClick={() => setLink(r)}>Link ledger</Btn>}
                      {r.finance === 'pending' && r.outcome === 'not_recorded' && <Btn size="sm" onClick={() => setQuery(r)}>Ask theatre</Btn>}
                      {(r.finance === 'linked' || r.finance === 'query') && <Btn size="sm" onClick={() => setQuery(r)}>{r.finance === 'query' ? 'Update query' : 'Query'}</Btn>}
                      {(r.finance === 'linked' || r.finance === 'query') && <ReconcileBtn id={r.id} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ))}
      <LinkModal r={link} onClose={() => setLink(null)} />
      <QueryModal r={query} onClose={() => setQuery(null)} />
    </>
  );
}

function ReconcileBtn({ id }: { id: string }) {
  const { act } = useStore();
  return <Btn size="sm" variant="ghost" icon="check" onClick={() => act.reconcile(id)}>Reconciled</Btn>;
}

function LinkModal({ r, onClose }: { r: RegisterEntry | null; onClose: () => void }) {
  const { act } = useStore();
  const [ref, setRef] = useState('LG-302');
  const [amount, setAmount] = useState('18450');
  return (
    <Modal open={!!r} onClose={onClose} title={r && <>Link a ledger entry to <span className="num">{r.episodeRef}</span></>} sub={r && `${r.caseId} · ${r.sessionLabel}`}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={ref.length < 7 || !Number(amount)} onClick={() => { act.linkLedger(r!.id, ref, Number(amount)); onClose(); }}>Link entry</Btn></>}>
      <div className="form-row">
        <Field label="Ledger reference"><input className="num" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="Amount billed (R)"><input className="num" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
    </Modal>
  );
}

function QueryModal({ r, onClose }: { r: RegisterEntry | null; onClose: () => void }) {
  const { act } = useStore();
  const [text, setText] = useState('');
  return (
    <Modal open={!!r} onClose={() => { setText(''); onClose(); }} title={r && <>Query <span className="num">{r.episodeRef}</span></>} sub={r?.note}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={text.trim().length < 6} onClick={() => { act.queryEntry(r!.id, text.trim()); setText(''); onClose(); }}>Send query</Btn></>}>
      <Field label="Query" hint="Goes to the facility accounts team, or to the theatre clerk for a missing register entry."><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
    </Modal>
  );
}

export function FormerSlots() {
  const { api } = useStore();
  return api ? <LiveFormerSlots api={api} /> : <DemoFormerSlots />;
}

function DemoFormerSlots() {
  const { state, act } = useStore();
  return (
    <>
      <PageHead title="Former slots" sub="When a patient moves, their former place is either refilled, returned to the hospital or left unused. Each is recorded so gains aren’t counted twice." />
      <div className="rows">
        {state.dispositions.map((d) => (
          <div key={d.id} className="row">
            <span className="row-icon"><Icon name="calendar" size={14} /></span>
            <span className="row-main"><strong className="num">{d.slotLabel}</strong><small>{d.moveLabel} · {d.note}</small></span>
            {d.state === 'pending' ? (
              <span className="exc-actions">
                <Btn size="sm" onClick={() => act.setDisposition(d.id, 'refilled', 'Refilled from the hospital waiting list')}>Refilled</Btn>
                <Btn size="sm" onClick={() => act.setDisposition(d.id, 'returned', 'Returned to the hospital')}>Returned</Btn>
                <Btn size="sm" variant="ghost" onClick={() => act.setDisposition(d.id, 'unused', 'Theatre time unused')}>Unused</Btn>
              </span>
            ) : <Pill tone={d.state === 'refilled' ? 'ok' : 'plain'}>{d.state[0].toUpperCase() + d.state.slice(1)}</Pill>}
          </div>
        ))}
      </div>
    </>
  );
}

/* ================= Site administrator ================= */

const capLabel: Record<Capability, string> = {
  view_case: 'View cases', publish_list: 'Publish lists', manage_task: 'Manage tasks', approve_opening: 'Approve openings', create_offer: 'Make offers',
  execute_booking: 'Change bookings', verify_funding: 'Verify funding', attest_clinical: 'Clinical attestation', attest_anaesthesia: 'Anaesthesia attestation',
  record_resource: 'Record stock', authorise_patient_contact: 'Patient contact', record_outcome: 'Record outcomes', reconcile_finance: 'Reconcile finance', manage_members: 'Manage members',
};

export function Members() {
  const { api } = useStore();
  return api ? <LiveMembers api={api} /> : <DemoMembers />;
}

function DemoMembers() {
  const { state, act } = useStore();
  const [edit, setEdit] = useState<Member | null>(null);
  const [invite, setInvite] = useState(false);
  return (
    <>
      <PageHead title="Members" sub="Facility grants for Kestrel Park. Administration gives no access to patient records." aside={<Btn variant="primary" icon="plus" onClick={() => setInvite(true)}>Invite member</Btn>} />
      <Stats items={[
        { label: 'Active', value: state.members.filter((m) => m.status === 'active').length, tone: 'ok' },
        { label: 'Invited', value: state.members.filter((m) => m.status === 'invited').length },
        { label: 'Suspended', value: state.members.filter((m) => m.status === 'suspended').length },
        { label: 'Without MFA', value: state.members.filter((m) => !m.mfa && m.status === 'active').length, note: 'Active members need MFA' },
      ]} />
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Member</th><th>Grants at this facility</th><th>MFA</th><th>Status</th><th>Last active</th><th /></tr></thead>
          <tbody>
            {state.members.map((m) => (
              <tr key={m.staffId}>
                <td><span className="member"><span className={`avatar av-${m.role}`}>{staff.find((s) => s.id === m.staffId)?.initials ?? m.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span><span><strong>{m.name}</strong><small>{m.title}</small></span></span></td>
                <td><span className="caps">{m.grants.length ? m.grants.map((g) => <span key={g} className="cap">{capLabel[g]}</span>) : <span className="muted">None</span>}</span></td>
                <td>{m.mfa ? <span className="ok-text"><Icon name="check" size={12} />On</span> : <span className="muted">Pending</span>}</td>
                <td><Pill tone={m.status === 'active' ? 'ok' : m.status === 'invited' ? 'info' : 'plain'}>{m.status[0].toUpperCase() + m.status.slice(1)}</Pill></td>
                <td className="muted small">{m.lastActive}</td>
                <td className="cell-actions">
                  {m.staffId !== 'kabelo' && m.status === 'active' && <Btn size="sm" variant="ghost" onClick={() => act.setMemberStatus(m.staffId, 'suspended')}>Suspend</Btn>}
                  {m.status === 'suspended' && m.staffId !== 'support' && <Btn size="sm" variant="ghost" onClick={() => act.setMemberStatus(m.staffId, 'active')}>Restore</Btn>}
                  {m.status !== 'suspended' && m.role !== 'other' && <Btn size="sm" onClick={() => setEdit(m)}>Grants</Btn>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="foot"><Icon name="shield" size={12} />Grants are checked again on the server before every sensitive action. Vendor support access is site-approved, time-limited and logged.</p>
      <GrantsModal m={edit} onClose={() => setEdit(null)} />
      <InviteModal open={invite} onClose={() => setInvite(false)} />
    </>
  );
}

function GrantsModal({ m, onClose }: { m: Member | null; onClose: () => void }) {
  const { act } = useStore();
  const [grants, setGrants] = useState<Capability[] | null>(null);
  const g = grants ?? m?.grants ?? [];
  const close = () => { setGrants(null); onClose(); };
  return (
    <Modal open={!!m} onClose={close} title={m && `Grants for ${m.name}`} sub={m?.title} wide
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" onClick={() => { act.setGrants(m!.staffId, g); close(); }}>Save grants</Btn></>}>
      <div className="grant-grid">
        {(Object.keys(capLabel) as Capability[]).map((cap) => (
          <Check key={cap} checked={g.includes(cap)} onChange={() => setGrants(g.includes(cap) ? g.filter((x) => x !== cap) : [...g, cap])}>{capLabel[cap]}</Check>
        ))}
      </div>
      {g.includes('manage_members') && g.includes('view_case') && <Notice tone="warn">This combines membership administration with case access. Check this person needs both.</Notice>}
    </Modal>
  );
}

function InviteModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { act } = useStore();
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('clerk');
  return (
    <Modal open={open} onClose={onClose} title="Invite a member" sub="Access starts after the identity provider verifies them and MFA is set up."
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={name.trim().length < 3} onClick={() => { act.invite(name.trim(), role, roles[role].label); setName(''); onClose(); }}>Send invitation</Btn></>}>
      <div className="form-row">
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name as on their hospital identity" /></Field>
        <Field label="Role">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>{(Object.keys(roles) as Role[]).map((r) => <option key={r} value={r}>{roles[r].label}</option>)}</select>
        </Field>
      </div>
      <p className="foot"><Icon name="lock" size={12} />New members start with View cases only. Add further grants once their duty is confirmed.</p>
    </Modal>
  );
}

export function Audit() {
  const { api } = useStore();
  return api ? <LiveAudit api={api} /> : <DemoAudit />;
}

function DemoAudit() {
  const { state } = useStore();
  const [who, setWho] = useState('all');
  const people = Array.from(new Set(state.audit.map((a) => a.who)));
  const rows = [...state.audit].reverse().filter((a) => who === 'all' || a.who === who);
  return (
    <>
      <PageHead title="Audit log" sub="Every sign-in, read of a restricted record and command, in order. Entries can’t be edited from the application." />
      <div className="filters">
        <select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="all">Everyone</option>
          {people.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <span className="muted small">{rows.length} entries today</span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Object</th></tr></thead>
          <tbody>
            {rows.map((a, i) => (
              <tr key={i}>
                <td className="num">{when(a.at, state.clock)}</td>
                <td><strong>{a.who}</strong><small className="cell-note">{a.role}</small></td>
                <td>{a.action}</td>
                <td className="num">{a.object}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Connectors() {
  const { api } = useStore();
  return api ? <LiveConnectors api={api} /> : <DemoConnectors />;
}

function DemoConnectors() {
  const { state } = useStore();
  const latest = Math.max(...state.sessions.map((s) => s.checkedAt));
  const stale = state.sessions.filter((s) => state.clock - s.checkedAt > 720);
  const items = [
    { name: 'Hospital list import', dir: 'Read · theatre lists', state: stale.length ? 'warn' : 'ok', status: stale.length ? `${stale.map((s) => dayLabel(s.start)).join(', ')} list not refreshed since ${when(stale[0].checkedAt, state.clock)}` : 'Healthy', last: `Last run ${time(latest)}`, cred: 'Rotated 2 Mar · expires 1 Jun' },
    { name: 'Theatre register feed', dir: 'Read · operative outcomes', state: 'ok', status: 'Healthy', last: 'Last run Thu 18:00', cred: 'Rotated 2 Mar · expires 1 Jun' },
    { name: 'Hospital booking', dir: 'Write · bookings', state: 'plain', status: 'Not connected', last: 'Bookings are changed by a named hospital booker', cred: 'No write credential issued' },
    { name: 'Finance ledger export', dir: 'Read · episode references', state: 'ok', status: 'Healthy', last: 'Daily at 02:00 · last Fri 02:00', cred: 'Rotated 15 Feb · expires 15 May' },
  ] as const;
  return (
    <>
      <PageHead title="Connectors" sub="Each connector holds one facility, one source, one capability and one direction. Revoking one leaves the others working." />
      <div className="grid-2">
        {items.map((c) => (
          <Card key={c.name}>
            <div className="conn-head"><strong>{c.name}</strong><Pill tone={c.state}>{c.status === 'Healthy' ? <><Icon name="check" size={11} />Healthy</> : c.state === 'warn' ? 'Stale source' : c.status}</Pill></div>
            <KV items={[['Direction', c.dir], ['Status', c.status], ['Schedule', c.last], ['Credential', c.cred]]} />
          </Card>
        ))}
      </div>
    </>
  );
}

