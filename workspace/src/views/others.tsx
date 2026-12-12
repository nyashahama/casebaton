import { navigate } from '../router';
import { lazyView } from './lazy-view';
import { useState } from 'react';
import { useStore } from '../data/store';
import { ago, dayLabel, dayTime, longDay, sessionTime, time, when } from '../data/time';
import type { Capability, Disposition, FinanceState, Member, RegisterEntry, Role, Task } from '../data/types';
import { roles } from '../roles';
import { formatPostingAmount, minorUnits } from '../data/finance';
import { person, staff } from '../data/seed';
import { Btn, Card, Check, Choice, Due, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section, Segmented, Stats, TaskStatePill, TableWrap } from '../ui/ui';
import { isOpen } from './common';
import { BookingBoard } from './booking-board';
import { AssignedRequests } from './AssignedRequests';
import { Schedule } from './SessionPicker';
import { MemberFilters, useMemberFilter } from './member-filter';
import { useStatusFilter } from '../ui/status-filter';
import { CaseVerificationPanel } from './task-actions';
import { dateTime } from './operation-ui';
import { procedureName, listLabel } from '../data/words';

const LiveAudit = lazyView(() => import('./admin-live').then(module => module.LiveAudit));
const LiveMembers = lazyView(() => import('./admin-live').then(module => module.LiveMembers));
const LiveConnectors = lazyView(() => import('./financeReports').then(module => module.LiveConnectors));
const LiveFormerSlots = lazyView(() => import('./finance').then(module => module.LiveFormerSlots));
const LiveReconciliation = lazyView(() => import('./finance').then(module => module.LiveReconciliation));

/* ================= Hospital booker ================= */

export function BookingQueue() {
  const { state } = useStore();
  const entries = state.moves.filter(m => m.state !== 'confirmed' && m.state !== 'rejected')
    .sort((a, b) => a.acceptedAt - b.acceptedAt).map(m => {
      const c = state.cases[m.caseId];
      const place = (slot: typeof m.from) => {
        const session = state.sessions.find(s => s.id === slot.sessionId);
        return { time: dayTime(slot.start), source: session && `${session.theatre} · ${person(session.surgeonId).name}` };
      };
      return {
        id: m.id, state: m.state, reference: `${c.id} · ${c.initials} · ${c.eye} eye`,
        owner: person(m.bookerId).name, origin: place(m.from), destination: place(m.to),
        timing: m.submittedAt === undefined ? `Accepted ${ago(m.acceptedAt, state.clock)}` : `Submitted ${ago(m.submittedAt, state.clock)}`,
      };
    });
  return <BookingBoard entries={entries} />;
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
      <PageHead title="Requests" sub="Open an assigned request to verify the resources for that date against the clinician’s specification." />
      <AssignedRequests tasks={open} onReview={api ? undefined : setSel} />
      {done.length > 0 && (
        <Section title="Reserved">
          <div className="rows">{done.map((t) => {
            if (api) return (
              <button key={t.id} className="row row-btn" onClick={() => navigate(`/pharmacy/tasks/${t.id}`)}>
                <span className="row-icon"><Icon name="check" size={14} /></span>
                <span className="row-main"><strong>{t.title}</strong><PharmacyTarget task={t} /></span>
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

function PharmacyTarget({ task }: { task: Task }) {
  const { state, api } = useStore();
  const ref = state.operations?.pharmacyCases?.find(item => item.id === task.caseId);
  const opening = state.operations?.openings?.find(item => item.openingId === task.live?.openingId);
  return <small>{ref ? <><span className="ref">{ref.label}</span> · {procedureName(ref.procedure)} · {ref.side}</> : 'Assigned request'}
    {opening && ` · Proposed ${dateTime(opening.startsAt, api!.session.timeZone)}`}</small>;
}

function PharmacyResourceRecorder() {
  const { state } = useStore();
  const cases = state.operations?.pharmacyCases ?? [];
  const [caseId, setCaseId] = useState('');
  const chosen = cases.find((c) => c.id === caseId);
  return <Section title="Verify resources for a booking or staffed opening" note="Case reference, procedure and side only. Patient details stay restricted.">
    <Card>
      <Field label="Case reference">
        <select value={caseId} onChange={(e) => setCaseId(e.target.value)}>
          <option value="">Choose a case reference</option>
          {cases.map((c) => <option key={c.id} value={c.id}>{c.label} · {procedureName(c.procedure)} · {c.side}</option>)}
        </select>
      </Field>
    </Card>
    {chosen && <CaseVerificationPanel key={chosen.id} caseId={chosen.id} bookingId={chosen.bookingId} allowedKinds={['resources']} />}
  </Section>;
}

function LensModal({ t, onClose }: { t: Task | null; onClose: () => void }) {
  const { state, act } = useStore();
  type Outcome = Parameters<typeof act.recordLens>[1];
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const [ref, setRef] = useState('');
  const [eta, setEta] = useState('');
  const c = t?.caseId ? state.cases[t.caseId] : undefined;
  const lens = c?.requirements.find(r => r.kind === 'lens');
  const ready = ref.trim().length >= 3;
  function choose(next: Outcome | '') {
    if (!next || next === 'reserved' || outcome === 'reserved') setRef('');
    if (next !== 'arriving') setEta('');
    setOutcome(next);
  }
  function close() {
    choose('');
    onClose();
  }
  function record() {
    if (!t || !outcome || !ready) return;
    act.recordLens(t.id, outcome, ref.trim(), outcome === 'arriving' ? eta.trim() : undefined);
    close();
  }
  return (
    <Modal open={!!t} onClose={close} title={c?.lens} sub={c && <><span className="ref num">{c.id}</span> · {c.eye} eye · {c.slot ? dayTime(c.slot.start) : 'Waiting for a date'}</>}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!outcome || !ready} onClick={record}>Record</Btn></>}>
      {lens && <div>
        <p className="body-sm">{lens.summary}</p>
        {lens.source && <p className="small muted">Last reference · <span className="ref">{lens.source}</span></p>}
      </div>}
      <Choice<Outcome> name="lens" label="Lens availability" value={outcome} onChange={choose} options={[
        { value: 'reserved', label: 'In stock and reserved', note: 'Verifies the lens check for this booking' },
        { value: 'arriving', label: 'On order', note: 'Stays blocked until it arrives and is reserved' },
        { value: 'unavailable', label: 'Not available for this date', note: 'The booking stays blocked' },
      ]} />
      {outcome && (
        <div className="form-row">
          <Field label={outcome === 'reserved' ? 'Stock reservation reference' : 'Order or supplier reference'} hint="At least 3 characters">
            <input className="num" value={ref} onChange={e => setRef(e.target.value)} placeholder={outcome === 'reserved' ? 'SR-…' : 'PO-…'} />
          </Field>
          {outcome === 'arriving' && <Field label="Supplier ETA" hint="Leave blank if unknown"><input value={eta} onChange={e => setEta(e.target.value)} /></Field>}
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
          <button key={task.id} className="row row-btn" onClick={() => navigate(`/pharmacy/tasks/${task.id}`, true)}>
            <Due due={task.due} /><span className="row-main"><strong>{task.title}</strong><PharmacyTarget task={task} /></span>
            <TaskStatePill state={task.state} />
          </button>)}
      </div>}
    </Section>
  </>;
  return (
    <>
      <PageHead title="Lens schedule" sub="Every booked case in Theatre 2 with its specified lens. Case references only." />
      <Schedule sessions={state.sessions}>
        {s => (
          <Section key={s.id} title={<span className="num">{longDay(s.start)}</span>} note={`${sessionTime(s)} · ${listLabel(s.version)}`}>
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
        )}
      </Schedule>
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
  const { value: filter, select, toggle } = useStatusFilter(['open', 'all', 'pending', 'linked', 'query', 'reconciled'], 'open');
  const [link, setLink] = useState<RegisterEntry | null>(null);
  const [query, setQuery] = useState<RegisterEntry | null>(null);
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const matching = state.register.filter(r => !term || [r.caseId, r.registerRef, r.episodeRef, r.ledgerRef].some(v => v?.toLowerCase().includes(term)));
  const rows = matching.filter(r => filter === 'all' || (filter === 'open' ? r.finance !== 'reconciled' : r.finance === filter));
  const groups = Array.from(new Set(rows.map((r) => r.sessionLabel)));
  const sum = (f: (r: RegisterEntry) => boolean) => matching.filter(f).length;
  return (
    <>
      <PageHead title="Reconciliation" sub="Match register outcomes to ledger entries and follow up on payments."
        aside={<input type="search" className="list-search" aria-label="Find an episode" autoComplete="off" spellCheck={false}
          placeholder="Case, episode, register or ledger" value={search} onChange={e => setSearch(e.target.value)} />} />
      <Stats items={[
        { label: 'Ledger link needed', value: sum((r) => r.finance === 'pending'), tone: 'warn', ...toggle('pending') },
        { label: 'Awaiting remittance', value: sum((r) => r.finance === 'linked'), tone: 'info', ...toggle('linked') },
        { label: 'Queries open', value: sum((r) => r.finance === 'query'), tone: 'risk', ...toggle('query') },
        { label: 'Reconciled', value: sum((r) => r.finance === 'reconciled'), tone: 'ok', ...toggle('reconciled') },
      ]} />
      <div className="filters">
        {filter === 'open' || filter === 'all'
          ? <Segmented label="Show" value={filter} onChange={select} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />
          : <Btn size="sm" icon="x" onClick={() => select('open')}>Clear filter</Btn>}
        <span className="muted small" role="status">{rows.length} of {state.register.length} shown</span>
        {search && <Btn size="sm" variant="ghost" onClick={() => setSearch('')}>Clear search</Btn>}
      </div>
      {rows.length === 0 ? <Empty title={term ? 'No matching episodes' : filter === 'open' ? 'Nothing to reconcile' : 'No outcomes match this filter'}>
        {term && 'Try another reference or change the status filter.'}
      </Empty> : groups.map((g) => (
        <Section key={g} title={g} note="session closed">
          <TableWrap>
            <table className="table finance-register">
              <thead><tr><th>Case</th><th>Register</th><th>Episode</th><th>Ledger</th><th className="r">Amount</th><th>Status</th><th className="r">Actions</th></tr></thead>
              <tbody>
                {rows.filter((r) => r.sessionLabel === g).map((r) => (
                  <tr key={r.id}>
                    <td><span className="ref num">{r.caseId}</span>{r.moved && <small className="cell-note">{r.moved}</small>}</td>
                    <td>{outWord[r.outcome]}{r.registerRef && <small className="cell-note num">{r.registerRef}</small>}</td>
                    <td className="num">{r.episodeRef}</td>
                    <td className="num">{r.ledgerRef ?? <span className="muted">—</span>}</td>
                    <td className="num r">{r.amountMinor !== undefined ? formatPostingAmount({ currency: 'ZAR', amountMinor: r.amountMinor }) : <span className="muted">—</span>}</td>
                    <td><Pill tone={finTone[r.finance]}>{finWord[r.finance]}</Pill>{r.note && r.note !== finWord[r.finance] && <small className="cell-note">{r.note}</small>}</td>
                    <td className="cell-actions">
                      {r.finance === 'pending' && r.outcome === 'completed' && <Btn size="sm" variant="primary" onClick={() => setLink(r)}>Link ledger</Btn>}
                      {r.finance === 'pending' && r.outcome === 'not_recorded' && <Btn size="sm" onClick={() => setQuery(r)}>Ask theatre</Btn>}
                      {(r.finance === 'linked' || r.finance === 'query') && <Btn size="sm" onClick={() => setQuery(r)}>{r.finance === 'query' ? 'Update query' : 'Query'}</Btn>}
                      {r.ledgerRef && (r.finance === 'linked' || r.finance === 'query') && <ReconcileBtn id={r.id} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Section>
      ))}
      <LinkModal r={link} onClose={() => setLink(null)} />
      <QueryModal r={query} onClose={() => setQuery(null)} />
    </>
  );
}

function ReconcileBtn({ id }: { id: string }) {
  const { act } = useStore();
  return <Btn size="sm" variant="ghost" icon="check" onClick={() => act.reconcile(id)}>Mark reconciled</Btn>;
}

function LinkModal({ r, onClose }: { r: RegisterEntry | null; onClose: () => void }) {
  const { act } = useStore();
  const [ref, setRef] = useState('');
  const [amount, setAmount] = useState('');
  const close = () => { setRef(''); setAmount(''); onClose(); };
  let cents: number | undefined;
  let issue = '';
  if (amount) {
    try { cents = minorUnits(amount.trim(), 'ZAR'); }
    catch (error) { issue = (error as Error).message; }
  }
  return (
    <Modal open={!!r} onClose={close} title={r && <>Link a ledger entry to <span className="num">{r.episodeRef}</span></>} sub={r && `${r.caseId} · ${r.sessionLabel}`}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn>
        <Btn variant="primary" disabled={ref.trim().length < 7 || !cents} onClick={() => {
          if (r && cents) { act.linkLedger(r.id, ref.trim(), cents); close(); }
        }}>Link entry</Btn></>}>
      <div className="form-row">
        <Field label="Ledger reference" hint="At least 7 characters."><input className="num" autoComplete="off" value={ref} placeholder="LG-…" onChange={e => setRef(e.target.value)} /></Field>
        <Field label="Amount billed (ZAR)" hint={issue ? <span className="field-error" role="alert">{issue}</span> : 'Use a decimal point for cents.'}>
          <input className="num" inputMode="decimal" placeholder="0.00" value={amount} aria-invalid={!!issue} onChange={e => setAmount(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function QueryModal({ r, onClose }: { r: RegisterEntry | null; onClose: () => void }) {
  const { act } = useStore();
  const [text, setText] = useState('');
  const close = () => { setText(''); onClose(); };
  return (
    <Modal open={!!r} onClose={close} title={r && <>Query <span className="num">{r.episodeRef}</span></>} sub={r?.note}
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={text.trim().length < 6} onClick={() => { act.queryEntry(r!.id, text.trim()); close(); }}>Send query</Btn></>}>
      <Field label="Query" hint={r?.outcome === 'not_recorded' ? 'For the theatre clerk. Use at least 6 characters.' : 'For the accounts team. Use at least 6 characters.'}><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
    </Modal>
  );
}

export function FormerSlots() {
  const { api } = useStore();
  return api ? <LiveFormerSlots api={api} /> : <DemoFormerSlots />;
}

type FinalOutcome = Exclude<Disposition['state'], 'pending'>;
const slotOutcomes: { value: FinalOutcome; label: string; note: string }[] = [
  { value: 'refilled', label: 'Refilled', note: 'Refilled from the hospital waiting list' },
  { value: 'returned', label: 'Returned', note: 'Returned to the hospital' },
  { value: 'unused', label: 'Unused', note: 'Theatre time unused' },
];

function DemoFormerSlots() {
  const { state, act } = useStore();
  const [reviewId, setReviewId] = useState('');
  const [choice, setChoice] = useState<FinalOutcome | ''>('');
  const review = state.dispositions.find(d => d.id === reviewId && d.state === 'pending');
  const selected = slotOutcomes.find(option => option.value === choice);
  function close() {
    setReviewId('');
    setChoice('');
  }
  function save() {
    if (!review || !selected) return;
    act.setDisposition(review.id, selected.value, selected.note);
    close();
  }
  return (
    <>
      <PageHead title="Slot outcomes" sub="Record what happened to the original slot after each move." />
      {!state.dispositions.length ? <Empty title="No former slots to review" /> : <div className="rows">
        {state.dispositions.map((d) => (
          <div key={d.id} className="row">
            <span className={`row-icon${d.state === 'pending' ? ' is-warn' : ''}`}><Icon name="calendar" size={16} /></span>
            <span className="row-main"><strong className="num">{d.slotLabel}</strong><small>{d.moveLabel} · {d.note}</small></span>
            {d.state === 'pending' ? (
              <span className="exc-actions">
                <Btn size="sm" variant="primary" onClick={() => setReviewId(d.id)}>Record outcome</Btn>
              </span>
            ) : <Pill tone={d.state === 'refilled' ? 'ok' : 'plain'}>{d.state[0].toUpperCase() + d.state.slice(1)}</Pill>}
          </div>
        ))}
      </div>}
      <Modal open={!!review} title="Record slot outcome" sub={review && `${review.slotLabel} · ${review.moveLabel}`} onClose={close}
        footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn>
          <Btn variant="primary" disabled={!selected} onClick={save}>Save outcome</Btn></>}>
        <p>{review?.note}</p>
        <Choice name="former-slot" label="Outcome for the former slot" value={choice} onChange={setChoice} options={slotOutcomes} />
      </Modal>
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
  const filter = useMemberFilter(true);
  const matches = state.members.filter(m => filter.matches(m.name, m.title));
  const members = matches.filter(m => filter.includes(m.status, m.mfa));
  const [edit, setEdit] = useState<Member | null>(null);
  const [invite, setInvite] = useState(false);
  const [access, setAccess] = useState<Member | null>(null);
  const suspend = access?.status === 'active';
  return (
    <>
      <PageHead title="Members" sub="Review access and permissions for Kestrel Park Day Hospital." aside={<Btn variant="primary" icon="plus" onClick={() => setInvite(true)}>Invite member</Btn>} />
      <MemberFilters filter={filter} active={matches.filter(m => m.status === 'active').length}
        invited={matches.filter(m => m.status === 'invited').length} suspended={matches.filter(m => m.status === 'suspended').length}
        missingMfa={matches.filter(m => m.status === 'active' && !m.mfa).length} showing={members.length} />
      {!!members.length && <TableWrap>
        <table className="table members">
          <thead><tr><th>Member</th><th>Grants at this facility</th><th>MFA</th><th>Status</th><th>Last active</th><th className="r">Actions</th></tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.staffId}>
                <td><span className="member"><span className={`avatar av-${m.role}`}>{staff.find((s) => s.id === m.staffId)?.initials ?? m.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span><span><strong>{m.name}</strong><small>{m.title}</small></span></span></td>
                <td><span className="caps">{m.grants.length ? m.grants.map((g) => <span key={g} className="cap">{capLabel[g]}</span>) : <span className="muted">None</span>}</span></td>
                <td>{m.mfa ? <span className="ok-text"><Icon name="check" size={12} />On</span> : <span className="muted">Pending</span>}</td>
                <td><Pill tone={m.status === 'active' ? 'ok' : m.status === 'invited' ? 'info' : 'plain'}>{m.status[0].toUpperCase() + m.status.slice(1)}</Pill></td>
                <td className="muted small">{m.lastActive}</td>
                <td className="cell-actions">
                  {m.staffId !== 'kabelo' && m.status === 'active' && <Btn size="sm" variant="ghost" onClick={() => setAccess(m)}>Suspend</Btn>}
                  {m.status === 'suspended' && m.staffId !== 'support' && <Btn size="sm" variant="ghost" onClick={() => setAccess(m)}>Restore</Btn>}
                  {m.status !== 'suspended' && m.role !== 'other' && <Btn size="sm" onClick={() => setEdit(m)}>Grants</Btn>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>}
      <p className="foot"><Icon name="shield" size={13} />Access changes in this demo affect the member directory only.</p>
      <Modal open={!!access} onClose={() => setAccess(null)} title={access && `${suspend ? 'Suspend' : 'Restore'} access for ${access.name}?`}
        sub={access?.title}
        footer={<><span className="grow" /><Btn variant="ghost" onClick={() => setAccess(null)}>Cancel</Btn>
          <Btn variant={suspend ? 'danger' : 'primary'} onClick={() => {
            if (access) act.setMemberStatus(access.staffId, suspend ? 'suspended' : 'active');
            setAccess(null);
          }}>{suspend ? 'Suspend access' : 'Restore access'}</Btn></>}>
        <p>{suspend ? 'Mark this member as suspended at this facility. Their current grants will be retained.' : 'Mark this member as active at this facility with their existing grants.'}</p>
      </Modal>
      <GrantsModal m={edit} onClose={() => setEdit(null)} />
      <InviteModal open={invite} onClose={() => setInvite(false)} />
    </>
  );
}

function GrantsModal({ m, onClose }: { m: Member | null; onClose: () => void }) {
  const { act } = useStore();
  const [grants, setGrants] = useState<Capability[] | null>(null);
  const g = grants ?? m?.grants ?? [];
  const changed = m && (g.length !== m.grants.length || g.some(cap => !m.grants.includes(cap)));
  const close = () => { setGrants(null); onClose(); };
  return (
    <Modal open={!!m} onClose={close} title={m && `Grants for ${m.name}`} sub={m?.title} wide
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={!changed} onClick={() => { act.setGrants(m!.staffId, g); close(); }}>Save grants</Btn></>}>
      <p className="muted small" role="status">{g.length} of {Object.keys(capLabel).length} permissions selected</p>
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
  const close = () => { setName(''); setRole('clerk'); onClose(); };
  return (
    <Modal open={open} onClose={close} title="Invite a member" sub="This creates a demo invitation. No email will be sent."
      footer={<><span className="grow" /><Btn variant="ghost" onClick={close}>Cancel</Btn><Btn variant="primary" disabled={name.trim().length < 3} onClick={() => { act.invite(name.trim(), role, roles[role].label); close(); }}>Create invitation</Btn></>}>
      <div className="form-row">
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" /></Field>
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
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const rows = [...state.audit].reverse().filter(a => (who === 'all' || a.who === who) &&
    (!term || [a.action, a.object, a.role, a.who].some(value => value.toLowerCase().includes(term))));
  return (
    <>
      <PageHead title="Audit log" sub="Sign-ins and changes at this facility, newest first." />
      <div className="filters">
        <input type="search" className="list-search" aria-label="Find an audit event" autoComplete="off" spellCheck={false}
          placeholder="Action, name or reference" value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="all">Everyone</option>
          {people.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <span className="muted small" role="status">{rows.length} of {state.audit.length} events</span>
        {(who !== 'all' || search) && <Btn size="sm" variant="ghost" onClick={() => { setWho('all'); setSearch(''); }}>Clear filters</Btn>}
      </div>
      {!rows.length ? <Empty icon="search" title="No matching events">Change the reference or clear the filters.</Empty> : <TableWrap>
        <table className="table audit-table">
          <thead><tr><th>Action</th><th>Person</th><th>Facility time</th><th>Object</th></tr></thead>
          <tbody>
            {rows.map((a, i) => (
              <tr key={i}>
                <td><strong>{a.action}</strong></td>
                <td>{a.who}<small className="cell-note">{a.role}</small></td>
                <td className="num">{when(a.at, state.clock)}</td>
                <td className="num">{a.object}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>}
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
      <PageHead title="Connectors" sub="Check source freshness, connection status and credential expiry for this facility." />
      <div className="grid-2">
        {items.map((c) => (
          <Card key={c.name}>
            <div className="conn-head"><strong>{c.name}</strong><Pill tone={c.state}>{c.status === 'Healthy' ? <><Icon name="check" size={11} />Healthy</> : c.state === 'warn' ? 'Stale source' : c.status}</Pill></div>
            {c.state === 'warn' && <Notice tone="warn">{c.status}</Notice>}
            <KV items={[['Direction', c.dir], ['Schedule', c.last], ['Credential', c.cred]]} />
          </Card>
        ))}
      </div>
    </>
  );
}
