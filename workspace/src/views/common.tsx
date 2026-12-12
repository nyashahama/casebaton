import type { ApiResult } from '../data/api';
import { CaseVerificationPanel, LiveTaskActions } from './task-actions';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore, sessionOf } from '../data/store';
import { person, staff } from '../data/seed';
import { needsRecheck, sessionGroups, slotStatus, visibleSessions } from '../data/session-status';
import { pendingChange } from '../data/operations';
import { dayLabel, dayTime, duration, sessionTime, time, when, ago, count, defaultSession, dueTone, DAY } from '../data/time';
import type { Case, Move, MoveState, Role, Session, Task, TaskKind } from '../data/types';
import { canOpenCase, shiftReturn, useBase } from '../roles';
import { Link, navigate, returnLink, useSearch } from '../router';
import { TaskReview, useTaskEdits, useTaskReview, type Review } from './TaskReview';
import { useListSearch } from '../ui/ListSearch';
import { MoveProgress } from './booking-board';
import {
  Btn, Card, Check, Due, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Readiness, Section, Segmented,
  TaskStatePill, Timeline, UnavailablePage, reqName, reqStateTone, reqStateWord, Dot,
} from '../ui/ui';
import { dateTime, field, OperationForm, Referenced, useOperation } from './operation-ui';
import { procedureName, listLabel } from '../data/words';

export const kindLabel: Record<TaskKind, string> = {
  funding: 'Funding', clinical: 'Clinical', anaesthesia: 'Anaesthesia', lens: 'Lens and stock', patient: 'Patient arrangements',
  release: 'Released time', followup: 'Follow-up', identity: 'Import exception', priority: 'Clinical priority',
};

export const isOpen = (t: Task) => t.state !== 'resolved' && t.state !== 'withdrawn';
export const byDue = (a: Task, b: Task) => a.due - b.due;

export function ownerText(t: Task) {
  if (t.ownerLabel) return t.ownerLabel;
  const who = t.ownerId ? person(t.ownerId).name : null;
  const team = t.ownerTeam ?? roleTitle[t.ownerRole];
  return who ? `${who} · ${team}` : team;
}

const roleTitle: Record<Role, string> = {
  clerk: 'Theatre clerk', manager: 'Theatre manager', booker: 'Hospital booker', practice: 'Practice', surgeon: 'Surgeon',
  anaesthetist: 'Anaesthesia team', pharmacy: 'Pharmacy and stock', finance: 'Finance', admin: 'Administration',
};

/* ---------- Task rows and the task sheet ---------- */

export function TaskRow({ t, onOpen, masked, showOwner = true, selected }: {
  t: Task; onOpen: () => void; masked?: boolean; showOwner?: boolean; selected?: boolean;
}) {
  const { state, api } = useStore();
  const target = state.operations?.openings?.find(item => item.openingId === t.live?.openingId);
  const c = t.caseId ? state.cases[t.caseId] : undefined;
  // An opening can be proposed for a different date from the current booking.
  const slot = c?.slot && `${t.live?.openingId ? 'booked ' : ''}${dayLabel(c.slot.start)} ${time(c.slot.start)}`;
  const where = slot || (c ? 'Waiting for a date' : t.live ? 'Assigned request' : 'Theatre 2');
  return (
    <button className="row row-btn" aria-current={selected || undefined} onClick={onOpen}>
      {!isOpen(t) ? <span className="due due-plain num">{time(t.history.at(-1)?.at ?? t.due)}</span>
        : t.due < state.clock ? <span className="task-late">
          <span className="due due-risk num" title={dayTime(t.due)}>{when(t.due, state.clock)}</span>
          <small>Overdue</small>
        </span> : <Due due={t.due} />}
      <span className="row-main">
        <strong>{t.title}</strong>
        <small>
          {c && <><span className="ref num">{c.label ?? c.id}</span>{!masked && c.initials && ` · ${c.initials}`} · </>}{target && api && <>Proposed {dateTime(target.startsAt, api.session.timeZone)} · </>}{where} · {kindLabel[t.kind]}
        </small>
      </span>
      {showOwner && <span className="row-owner">{ownerText(t)}</span>}
      <span className="row-state"><TaskStatePill state={t.state} /></span>
      <Icon name="chevron" size={13} className="row-go" />
    </button>
  );
}

function ManageTask({ task, onClose }: { task: Task; onClose: () => void }) {
  const { act } = useStore();
  const [assignee, setAssignee] = useState('');
  const [reason, setReason] = useState('');
  useTaskEdits(!!assignee || !!reason.trim());
  const people = staff.filter(s => s.id !== task.ownerId && (s.role === task.ownerRole || (task.ownerRole === 'clerk' && s.role === 'manager')));
  return <details className="manage-task">
    <summary>Manage task<Icon name="down" size={14} /></summary>
    <div className="sheet-actions">
      {!!people.length && <div>
        <Field label="Reassign to">
          <select value={assignee} onChange={e => setAssignee(e.target.value)}>
            <option value="">Choose a person</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name} · {p.team ?? p.title}</option>)}
          </select>
        </Field>
        <Btn disabled={!assignee} onClick={() => { act.reassign(task.id, assignee); setAssignee(''); }}>Reassign</Btn>
      </div>}
      <div>
        <Field label="Withdraw with reason" hint="Use at least 6 characters. Withdrawing leaves case readiness unchanged.">
          <input value={reason} onChange={e => setReason(e.target.value)} />
        </Field>
        <Btn variant="danger" disabled={reason.trim().length < 6} onClick={() => {
          act.setTaskState(task.id, 'withdrawn', reason.trim());
          onClose();
        }}>Withdraw</Btn>
      </div>
    </div>
  </details>;
}

export function TaskSheet({ task, onClose, canManage, review }: {
  task: Task | null; onClose: () => void; canManage: boolean; review?: Review;
}) {
  const { state, api } = useStore();
  const base = useBase();
  const t = task && state.tasks.find(x => x.id === task.id);
  if (!t) return null;
  const c = t.caseId ? state.cases[t.caseId] : undefined;
  const target = t.live?.openingId && state.operations?.openings?.find(item => item.openingId === t.live?.openingId);
  const sub = <>{kindLabel[t.kind]}{!api && <> · <span className="num">{t.id}</span></>}</>;
  const openRecord = c && <Btn variant="ghost" icon="file" onClick={() => {
    if (!review) onClose();
    navigate(`${base}/cases/${c.id}`, !!review);
  }}>Open case record</Btn>;
  const actions = <>
    {!review && openRecord}
    {t.kind === 'identity' && !t.live && <Btn icon="alert" onClick={() => navigate(`${base}/exceptions`)}>Open exceptions</Btn>}
    {(t.kind === 'release' || (api && t.kind === 'followup')) && base === '/manager' &&
      <Btn icon="calendar" onClick={() => navigate('/manager/releases')}>Review release</Btn>}
  </>;
  const body = <div className="sheet" key={t.id}>
    <div className="task-context">
      <TaskStatePill state={t.state} />
      <span className={isOpen(t) ? `task-time due-${dueTone(t.due, state.clock)}` : 'task-time due-plain'}>
        {isOpen(t) && t.due < state.clock ? 'Overdue' : 'Due'} · {dayTime(t.due)}
      </span>
    </div>
    {c && <div className="task-case">
      <div>
        <strong><span className="ref">{c.label ?? c.id}</span>{c.initials && ` · ${c.initials}`} · {c.eye} eye</strong>
        <span>{c.slot ? `Booked ${dayTime(c.slot.start)}` : 'Waiting for a date'}</span>
      </div>
      {review && openRecord}
    </div>}
    {!t.live && <p className="sheet-detail">{t.detail}</p>}
    <KV items={[
      ...(t.live?.openingId && api ? [['Proposed opening', target ? dateTime(target.startsAt, api.session.timeZone)
        : 'Check the opening in the hospital record'] as [string, string]] : []),
      ['Owner', ownerText(t)],
      ...(t.escalation !== '—' ? [['Escalates to', t.escalation] as [string, string]] : []),
    ]} />
    {api ? t.live && <LiveTaskActions task={t} evidence={false} />
      : canManage && isOpen(t) && <ManageTask task={t} onClose={onClose} />}
    {!!t.history.length && <Section title="History"><Timeline items={t.history} now={state.clock} /></Section>}
  </div>;
  if (review) return <TaskReview review={review} title={t.title} sub={sub} footer={actions}>{body}</TaskReview>;
  return <Modal open onClose={onClose} title={t.title} sub={sub} wide
    footer={<>{actions}<span className="grow" /><Btn onClick={onClose}>Close</Btn></>}>{body}</Modal>;
}

/* ---------- Worklist ---------- */

type DayFilter = 'all' | 'overdue' | 'soon' | 'today' | 'mon' | 'later';

export function Worklist({ canManage = true }: { canManage?: boolean }) {
  const { state, api } = useStore();
  const query = useSearch();
  const base = useBase() + '/worklist';
  const owners = Array.from(new Set(state.tasks.map(t => t.ownerRole)));
  const owner = owners.find(role => role === query.get('owner')) ?? 'all';
  const days: DayFilter[] = ['overdue', 'soon', 'today', 'later'];
  if (!api) days.push('mon');
  const day = days.find(key => key === query.get('day')) ?? 'all';
  const kind = Object.keys(kindLabel).find(key => key === query.get('kind')) ?? 'all';
  const urgent = day === 'overdue' || day === 'soon';
  const showDone = !urgent && query.get('closed') === '1';
  const { text, setText } = useListSearch();
  const term = text.trim().toLowerCase();
  const filtered = owner !== 'all' || kind !== 'all' || day !== 'all' || showDone || !!term;
  const update = (key: string, value: string) => {
    query.delete('task');
    if (value === 'overdue' || value === 'soon') query.delete('closed');
    if (value === 'all') query.delete(key);
    else query.set(key, value);
    navigate(base + (query.size ? '?' + query : ''));
  };

  const today = Math.floor(state.clock / DAY);
  const matching = state.tasks
    .filter((t) => owner === 'all' || t.ownerRole === owner)
    .filter((t) => kind === 'all' || t.kind === kind)
    .filter(t => {
      if (!term) return true;
      const c = t.caseId ? state.cases[t.caseId] : undefined;
      return [t.title, ownerText(t), kindLabel[t.kind], c?.label ?? c?.id, c?.initials]
        .some(field => field?.toLowerCase().includes(term));
    });
  const overdue = matching.filter(t => isOpen(t) && dueTone(t.due, state.clock) === 'risk');
  const soon = matching.filter(t => isOpen(t) && dueTone(t.due, state.clock) === 'warn');
  const tasks = (day === 'overdue' ? overdue : day === 'soon' ? soon : matching
    .filter((t) => {
      if (!showDone && !isOpen(t)) return false;
      const d = Math.floor(t.due / DAY);
      return day === 'all' || (day === 'today' && d === today) || (day === 'mon' && d === 3) || (day === 'later' && d > today);
    }))
    .sort((a, b) => Number(!isOpen(a)) - Number(!isOpen(b)) || byDue(a, b));
  const open = tasks.filter(isOpen);
  const late = open.filter(t => t.due < state.clock).length;
  const resolved = tasks.filter(t => t.state === 'resolved').length;
  const withdrawn = tasks.filter(t => t.state === 'withdrawn').length;
  const review = useTaskReview(tasks);

  return (
    <>
      <PageHead title="Worklist" sub={<span role="status">
        {count(open.length, 'open task')}{!filtered && (api ? ' within your access' : ' across Theatre 2')}
        {!!late && <> · <span className="risk-text">{late} overdue</span></>}
        {!!resolved && ` · ${resolved} resolved`}{!!withdrawn && ` · ${withdrawn} withdrawn`}
        {open.length > 1 && ' · Earliest deadline first'}
      </span>} aside={<input type="search" className="list-search" aria-label="Find a task"
        placeholder="Find a task, case or owner" autoComplete="off" spellCheck={false}
        title={review.selected ? 'Close the task review to search' : undefined}
        disabled={!!review.selected} value={text} onChange={event => setText(event.target.value)} />} />
      <div className="filters worklist-filters">
        <Segmented label="Due" value={day} onChange={value => update('day', value)} options={[
          { value: 'all', label: 'Any day' }, { value: 'overdue', label: 'Overdue', count: overdue.length },
          { value: 'soon', label: 'Next hour', count: soon.length }, { value: 'today', label: 'Today' },
          ...(!api ? [{ value: 'mon' as const, label: 'Monday' }] : []), { value: 'later', label: 'Later' },
        ]} />
        <select aria-label="Owner" value={owner} onChange={(e) => update('owner', e.target.value)}>
          <option value="all">Every owner</option>
          {owners.map((o) => <option key={o} value={o}>{roleTitle[o]}</option>)}
        </select>
        <select aria-label="Blocker" value={kind} onChange={(e) => update('kind', e.target.value)}>
          <option value="all">Every blocker</option>
          {Object.entries(kindLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {!urgent && <Check checked={showDone} onChange={() => update('closed', showDone ? 'all' : '1')}>Include resolved</Check>}
        {filtered && <Btn size="sm" variant="ghost" onClick={() => { setText(''); navigate(base); }}>Clear filters</Btn>}
      </div>
      <div className="worklist-layout">
        {tasks.length === 0 ? (
          <Empty icon={filtered ? 'search' : 'inbox'} title={filtered ? 'Nothing matches these filters' : 'No open tasks assigned to you'} />
        ) : (
          <div className="rows">{tasks.map(t =>
            <TaskRow key={t.id} t={t} selected={review.selected === t} onOpen={() => review.open(t.id)} />)}</div>
        )}
        <TaskSheet task={review.selected ?? null} review={review} onClose={review.close} canManage={canManage} />
      </div>
    </>
  );
}

/* ---------- Theatre lists ---------- */

function SessionTabs({ role, sessions, active }: { role: Role; sessions: Session[]; active: string }) {
  const { state } = useStore();
  const selectedTab = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    selectedTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [active]);

  // Browsing dates should not change the list being reviewed or add history entries.
  return <div className="tabs session-tabs" role="tablist" aria-label="Session" onKeyDown={event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!delta && event.key !== 'Home' && event.key !== 'End') return;
    const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')];
    const index = tabs.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + delta + tabs.length) % tabs.length;
    tabs[next].focus();
  }}>
    {sessions.map(session => {
      const selected = session.id === active;
      return <button key={session.id} role="tab" aria-selected={selected} aria-controls="session-bookings"
        id={selected ? 'selected-session' : undefined} ref={selected ? selectedTab : undefined}
        tabIndex={selected ? 0 : -1} className={selected ? 'is-on' : ''} onClick={event => {
          navigate(`/${role}/lists?session=${session.id}`);
          event.currentTarget.focus({ preventScroll: true });
        }}>
        <strong>{dayLabel(session.start)}<span>{session.theatre}</span></strong>
        <small className="num">
          {sessionTime(session)}
          {needsRecheck(session, state.clock) && <span className="tab-caution"><Icon name="alert" size={13} />Recheck<span className="sr-only"> source</span></span>}
        </small>
      </button>;
    })}
  </div>;
}

export function TheatreLists({ role }: { role: Role }) {
  const { state, me, act, api } = useStore();
  const sessions = visibleSessions(state.sessions, role, me.id, !!api);
  const search = useSearch();
  const id = search.get('session');
  const s = id ? sessions.find(x => x.id === id) : defaultSession(sessions, state.clock);
  const intake = (role === 'clerk' || role === 'booker') && api?.session.capabilities.some(c =>
    c.startsWith('register_intake') || c === 'register_booking_identity' || c === 'record_waiting_observation');
  const upload = role === 'clerk' && (!api || api.session.canImport);
  const actions = (intake || upload) && <span className="actions">
    {intake && <Link className="b b-secondary" to={`/${role}/lists/intake`} aria-label="Register from hospital record">
      <Icon name="plus" size={14} /><span>Register<span className="intake-label"> from hospital record</span></span>
    </Link>}
    {upload && <Link className="b b-primary" rememberOrigin to={!api && s ? `/clerk/lists/import?session=${encodeURIComponent(s.id)}` : '/clerk/lists/import'}><Icon name="upload" size={14} />Import a list</Link>}
  </span>;
  if (!s) return <>
    <PageHead title="Theatre lists" aside={actions} />
    <Empty icon="list" title={id ? 'This list is no longer visible' : 'No visible bookings'}>
      {id && <Link className="link" to={`/${role}/lists`}>Show available lists</Link>}
    </Empty>
  </>;
  const stale = needsRecheck(s, state.clock);
  const groups = sessionGroups(s, state, !!api);
  const group = groups.find(group => group.status === search.get('status'));
  const listPath = `/${role}/lists?session=${encodeURIComponent(s.id)}`;
  return (
    <>
      <PageHead title="Theatre lists" sub={api ? 'Visible bookings, funding status and the last source check.' : 'Published bookings, outstanding checks and released time.'}
        aside={actions} />
      <SessionTabs role={role} sessions={sessions} active={s.id} />
      <div id="session-bookings" role="tabpanel" tabIndex={0} aria-labelledby="selected-session">
        <SessionMeta s={s} />
        {stale && (
          <Notice tone="warn" action={role === 'clerk' && (api ? api.session.canImport && <Link className="b b-secondary b-sm" to="/clerk/lists/import">Import current list</Link> : <Btn size="sm" onClick={() => act.recheckSource(s.id)}>Recheck source</Btn>)}>
            {s.version ? 'The last hospital check is out of date.' : 'There is no published list for this session.'} Treat its rows as unconfirmed until someone rechecks the source.
          </Notice>
        )}
        <div className="session-content">
          <nav className="request-tabs slot-filter" aria-label="Filter session">
            <Link to={listPath} aria-current={!group ? 'page' : undefined} aria-label={api ? 'Show all bookings' : 'Show all slots'}>
              {api ? 'All bookings' : 'All slots'}<span>{s.slots.length}</span>
            </Link>
            {groups.filter(g => g.slots.length || g === group).map(g =>
              <Link key={g.status} to={listPath + '&status=' + g.status} data-status={g.status} aria-current={g === group ? 'page' : undefined}>
                {g.label}<span>{g.slots.length}</span>
              </Link>)}
          </nav>
          {group && !group.slots.length ? <p className="muted" role="status">No {api ? 'bookings' : 'slots'} match this filter.</p>
            : <SessionRows s={s} role={role} meId={me.id} slots={group?.slots} />}
        </div>
      </div>
    </>
  );
}

function SessionMeta({ s }: { s: Session }) {
  const { api } = useStore();
  const booked = s.slots.filter(x => x.caseId && x.held !== 'destination').length;
  return (
    <div className="session-meta">
      <span><Icon name="stethoscope" /><span className="sr-only">Surgeon</span><strong>{s.surgeonId ? person(s.surgeonId).name : 'Surgeon unavailable'}</strong></span>
      <span><strong>{booked}</strong> {api ? (booked === 1 ? 'visible booking' : 'visible bookings') : 'booked on list'}</span>
      <span><Icon name="file" /><span className="num">{s.version ? `Version ${s.version} · checked` : 'Last observed'} {dayTime(s.checkedAt)}</span></span>
    </div>
  );
}

export function SessionRows({ s, role, meId, slots = s.slots }: { s: Session; role: Role; meId: string; slots?: Session['slots'] }) {
  const { state, api } = useStore();
  const base = useBase();
  return (
    <div className="slots">
      {slots.map((slot) => {
        const c = slot.caseId ? state.cases[slot.caseId] : undefined;
        const status = slotStatus(slot, s, state);
        const opening = state.openings.find((o) => o.sessionId === s.id && o.start === slot.start);
        const can = c && canOpenCase(role, meId, c);
        return (
          <div key={slot.start} className={`slot ${slot.released && !c ? 'is-released' : ''}`}>
            <span className="slot-time num">{time(slot.start)}<small>{duration(slot.minutes)}</small></span>
            {c ? (
              <>
                <span className="slot-main">
                  {can ? <Link rememberOrigin to={`${base}/cases/${c.id}`} className="slot-case"><span className="ref num">{c.label ?? c.id}</span>{c.initials && ` · ${c.initials}`} <em>{c.eye} eye</em></Link>
                    : <span className="slot-case"><span className="ref num">{c.label ?? c.id}</span> <em>{c.eye} eye</em></span>}
                  <small>{slot.held === 'destination' ? 'Held for a pending move · not yet on the official list' : slot.held === 'origin' ? 'Original place held until the move is verified' : procedureName(c.procedure)}</small>
                </span>
                {slot.held ? <Pill tone="warn"><Icon name="lock" size={11} />Held</Pill>
                  : status === 'recheck' ? <Pill tone="warn">Recheck source</Pill>
                  : status === 'unknown' ? <Pill tone="plain">Status unavailable</Pill>
                  : <Readiness c={c} only={!api && role === 'anaesthetist' ? ['anaesthesia'] : undefined} />}
              </>
            ) : slot.released ? (
              <>
                <span className="slot-main">
                  <span className="slot-case is-dim">Released · <span className="ref num">{slot.released?.caseId}</span></span>
                  <small>{slot.released?.reason}</small>
                </span>
                {opening && role === 'clerk' && opening.state === 'approved'
                  ? <Link rememberOrigin className="b b-secondary b-sm" to={`/clerk/openings/${opening.id}`}>Review opening<Icon name="chevron" size={13} /></Link>
                  : opening ? <OpeningPill state={opening.state} /> : <Pill tone="plain">Released</Pill>}
              </>
            ) : <span className="slot-main">Booking details unavailable</span>}
          </div>
        );
      })}
    </div>
  );
}

export function OpeningPill({ state }: { state: string }) {
  const map: Record<string, [string, 'signal' | 'warn' | 'ok' | 'plain']> = {
    reported: ['Awaiting manager', 'warn'], approved: ['Opening', 'signal'], filled: ['Accepted', 'ok'], returned: ['Returned', 'plain'], withdrawn: ['Withdrawn', 'plain'],
  };
  const [label, tone] = map[state];
  return <Pill tone={tone}>{label}</Pill>;
}

/* ---------- Case record ---------- */

export function CaseAssignedTasks({ id }: { id: string }) {
  const { state } = useStore();
  const base = useBase();
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const c = state.cases[id];
  const work = state.caseWork;
  if (!c || !work) return <UnavailablePage title="Case unavailable" />;

  const tasks = state.tasks.filter((t) => t.caseId === id).sort(byDue);
  const assignments = (['clinical', 'funding'] as const).map((duty) =>
    work.assignments.filter((a) => a.duty === duty).map((a) => a.name).join(', ') || 'No active assignment');
  return <>
    <PageHead title="Assigned tasks" sub={c.label} back={{ to: `${base}/cases/${id}`, label: 'Open case' }} />
    <Section title="Case assignments">
      <Card><KV items={[['Clinical owner', assignments[0]], ['Funding liaison', assignments[1]]]} /></Card>
    </Section>
    <Section title="Tasks for this case">
      {tasks.length > 0
        ? <div className="rows">{tasks.map((task) => <TaskRow key={task.id} t={task} onOpen={() => setSelectedTask(task)} />)}</div>
        : <Empty title={work.hasTasks ? 'No tasks are visible to you for this case.' : 'No tasks have been created for this case yet.'} />}
    </Section>
    <TaskSheet task={selectedTask} onClose={() => setSelectedTask(null)} canManage={false} />
  </>;
}

export function CaseRecord({ id, role }: { id: string; role: Role }) {
  const { state, me, api } = useStore();
  const base = useBase();
  const c = state.cases[id];
  const [routeOpen, setRouteOpen] = useState(false);
  const [selTask, setSelTask] = useState<Task | null>(null);
  if (!c) return <UnavailablePage title="Case unavailable" />;
  if (!canOpenCase(role, me.id, c)) return <Restricted role={role} />;

  const tasks = state.tasks.filter((t) => t.caseId === c.id);
  const session = c.slot ? sessionOf(state, c.slot.sessionId) : undefined;
  const moves = state.moves.filter((m) => m.caseId === c.id);
  const change = pendingChange(state, c.id);
  const heldMove = change && moves.find(m => m.id === change.id);
  const canReviewMove = role === 'clerk' || role === 'booker' || role === 'manager';
  const stale = session && needsRecheck(session, state.clock);
  const outstanding = c.requirements.filter(r => r.state !== 'verified');
  const checks = [...outstanding, ...c.requirements.filter(r => r.state === 'verified')];
  const showFinance = role !== 'booker';
  const hasTaskDetailRoute = ['practice', 'surgeon', 'anaesthetist', 'pharmacy'].includes(role);
  const myTask = tasks.find((t) => isOpen(t) && t.ownerId === me.id);

  return (
    <>
      <PageHead
        back={shiftReturn(base) ?? returnLink({
          [base]: role === 'booker' ? 'Back to booking queue' : 'Back to inbox',
          [base + '/worklist']: 'Back to worklist',
          [base + '/calls']: 'Back to calls',
          [base + '/lists']: 'Back to theatre lists',
          [base + '/reserve']: 'Back to reserve list',
          [base + '/patients']: role === 'practice' ? 'Back to our patients' : 'Back to my patients',
          ...(hasTaskDetailRoute && Object.fromEntries(tasks.map(t => [`${base}/tasks/${t.id}`, 'Back to request']))),
          ...(role === 'clerk' && Object.fromEntries(state.openings.map(o => [`${base}/openings/${o.id}`, 'Back to opening']))),
        }) ?? { to: base || '/', label: 'Back' }}
        title={<><span className="ref">{c.label ?? c.id}</span>{c.initials && ` · ${c.initials}`}</>}
        sub={<>{c.eye} eye · {procedureName(c.procedure)} · {c.slot ? <span className="num">{dayTime(c.slot.start)} · {session?.theatre}</span> : 'Waiting for a first date'}</>}
        aside={
          <>
            {change || c.contactHold ? <Pill tone="warn"><Icon name="lock" size={12} />Contact on hold</Pill>
              : stale ? <Pill tone="warn">Recheck source</Pill>
              : api || !c.slot || !c.requirements.length ? null
              : !outstanding.length ? <Pill tone="ok">All checks verified</Pill> : <Pill tone="warn">{outstanding.length} to verify</Pill>}
            {myTask && hasTaskDetailRoute && <Btn variant="primary" onClick={() => navigate(`${base}/tasks/${myTask.id}`)}>{myTask.title}</Btn>}
            {!api && (role === 'clerk' || role === 'manager') && <Btn icon="handoff" onClick={() => setRouteOpen(true)}>Route a question</Btn>}
          </>
        }
      />
      {(change || c.contactHold) && <Notice tone="warn" icon="lock"
        action={change && canReviewMove && (change.kind === 'receipt'
          ? <Link rememberOrigin className="b b-secondary" to={`${base}/openings/${change.id}`}>View receipt</Link>
          : <Link rememberOrigin className="b b-secondary" to={`${base}/moves/${change.id}`}>Review held move</Link>)}>
        <strong>{c.contactHold ?? (change?.state === 'unknown' ? 'Hospital reply missing.' : change?.state === 'conflict' ? 'Hospital records conflict.' : 'Awaiting hospital verification.')}</strong>
        {' '}Do not call to confirm.
        {heldMove && <div className="hold-dates">
          <span>Original place · {dayTime(heldMove.from.start)}</span>
          <span>Proposed place · {dayTime(heldMove.to.start)}</span>
        </div>}
      </Notice>}
      <div className="split">
        <div className="split-main">
          <Section title={api ? c.bookingId ? 'Funding for this booking' : 'Current arrangement' : change || stale || !c.slot ? 'Evidence on file' : 'Readiness for this booking'}
            note={c.slot && !change && !stale ? `checked against ${dayLabel(c.slot.start)} · case version ${c.version}` : `case version ${c.version}`}>
            {!checks.length && <Notice tone="info">No evidence is available for this booking.</Notice>}
            <div className="reqs">
              {checks.map((r) => {
                const hidden = r.kind === 'funding' && !showFinance;
                return (
                  <div key={r.kind} className={`req req-${reqStateTone(r.state)}`}>
                    <span className="req-kind"><Dot tone={reqStateTone(r.state)} />{reqName(r.kind)}</span>
                    <span className="req-main">
                      <strong>{hidden ? 'Funding status only' : r.summary}</strong>
                      <small>{r.state === 'verified' ? <>{r.verifier && `${r.verifier} · `}{r.at ? when(r.at, state.clock) : ''}{r.source && !hidden ? <> · <span className="num">{r.source}</span></> : null}</> : <>Owner: {r.owner}{r.source && !hidden ? <> · <span className="num">{r.source}</span></> : null}</>}</small>
                    </span>
                    <span className="req-valid">{r.validFor && !hidden && <small>{r.state === 'needed' || r.state === 'recheck' ? 'Needed for' : 'Valid for'}</small>}{!hidden && r.validFor}</span>
                    <Pill tone={reqStateTone(r.state)}>{reqStateWord(r.state)}</Pill>
                  </div>
                );
              })}
            </div>
            <p className="foot"><Icon name="shield" size={12} />{api
              ? c.bookingId ? 'An opening check applies to its proposed date and provider. Check funding against the published booking before admission.' : 'Waiting for a date. Check evidence for the proposed opening separately.'
              : change ? 'Verify the dates on each check against the proposed place. The hospital must still confirm the move.'
              : stale ? 'Recheck the hospital list before relying on the booking details.'
              : 'The hospital still makes its own day-of-surgery checks.'}</p>
          </Section>
          {api && <CaseVerificationPanel caseId={c.id} bookingId={c.bookingId} />}
          {tasks.length > 0 && (
            <Section title="Tasks for this case">
              <div className="rows">{tasks.sort(byDue).map((t) => (
                <TaskRow key={t.id} t={t} onOpen={() => (hasTaskDetailRoute ? navigate(`${base}/tasks/${t.id}`) : setSelTask(t))} />
              ))}</div>
            </Section>
          )}
          {api?.session.capabilities.includes('export_case') && <RestrictedExportPanel caseId={c.id} />}
          {canReviewMove && moves.length > 0 && (
            <Section title="Moves">
              <div className="rows">{moves.map((m) => <MoveRow key={m.id} m={m} />)}</div>
            </Section>
          )}
        </div>
        <aside className="split-side">
          <Section title="Case details">
            <Card><KV items={[
              ['Surgeon', person(c.surgeonId).name],
              ['Practice', c.practice],
              ['Clinical priority', c.priority ?? `Tier ${c.tier}${c.tier === 1 ? ' · highest' : ''}`],
              ['Waiting since', c.waitingSince],
              ...(!api ? [['Earlier dates', c.optIn ? 'Opted in' : 'Not opted in'] as [string, string]] : []),
              ...(showFinance ? [['Funding route', c.scheme] as [string, string]] : []),
              ...(!api ? [['Lens', c.lens], ['Language', c.language], ['Contact', c.contactHold || change ? 'On hold' : role === 'clerk' ? c.phone : 'Through the theatre clerk']] as [string, string][] : []),
            ]} /></Card>
          </Section>
          <Section title="History"><Timeline items={c.history} now={state.clock} /></Section>
        </aside>
      </div>
      <RouteQuestion c={c} open={routeOpen} onClose={() => setRouteOpen(false)} />
      <TaskSheet task={selTask} onClose={() => setSelTask(null)} canManage />
    </>
  );
}

type ExportCreated = ApiResult<'post', '/cases/{case}/exports'>;
type ExportRevoked = ApiResult<'post', '/exports/{export}/revocations'>;
type CreatedExport = Omit<ExportCreated, 'version'> & { version: ExportCreated['version'] | ExportRevoked['version']; revoked?: boolean };
type ExportContent = ApiResult<'get', '/exports/{export}'>;

function RestrictedExportPanel({ caseId }: { caseId: string }) {
  const { api } = useStore();
  const [created, setCreated] = useState<CreatedExport>();
  const [detail, setDetail] = useState<ExportContent>();
  const readOp = useOperation();
  const zone = api!.session.timeZone;
  return <Section title="Restricted case export" note="Time-limited, audited export subject to site policy and retention rules.">
    <Card>
      <OperationForm label="Prepare restricted export" onSubmit={async (values) => {
        const res = await api!.post('/cases/{case}/exports', { path: { case: caseId }, body: { purpose: field(values, 'purpose') } });
        setCreated(res);
        setDetail(undefined);
      }}>
        <Referenced label="Export purpose" name="purpose" />
      </OperationForm>
      {created && <div className="stack">
        <KV items={[
          ['Export ID', <span className="mono">{created.exportId}</span>],
          ['Expires', dateTime(created.expiresAt, zone)],
          ['Status', <Pill tone={created.revoked ? 'plain' : 'ok'}>{created.revoked ? 'Revoked' : 'Active'}</Pill>],
        ]} />
        {readOp.error && <Notice tone="risk">{readOp.error}</Notice>}
        <div className="actions">
          <Btn size="sm" disabled={readOp.busy} onClick={() => void readOp.run(async () => {
            setDetail(await api!.get('/exports/{export}', { path: { export: created.exportId } }));
          })}>{readOp.busy ? 'Reading…' : 'Read export'}</Btn>
        </div>
        {detail && <KV items={[
          ['Procedure', `${procedureName(detail.procedure)} · ${detail.side}`],
          ['Priority', detail.priority],
          ['Waiting since', dateTime(detail.waitingSince, zone)],
          ['Case version', String(detail.caseVersion)],
        ]} />}
        {!created.revoked && <OperationForm label="Revoke export" onSubmit={async (values) => {
          const res = await api!.post('/exports/{export}/revocations', { path: { export: created.exportId }, body: { reason: field(values, 'reason') }, version: created.version });
          setCreated({ ...created, version: res.version, revoked: true });
          setDetail(undefined);
        }}>
          <Referenced label="Revocation reason" name="reason" />
        </OperationForm>}
      </div>}
    </Card>
  </Section>;
}

function RouteQuestion({ c, open, onClose }: { c: Case; open: boolean; onClose: () => void }) {
  const { act, state } = useStore();
  const [kind, setKind] = useState('clinical');
  const [text, setText] = useState('');
  const task = state.tasks.find((t) => t.caseId === c.id && isOpen(t) && t.kind === kind);
  return (
    <Modal open={open} onClose={onClose} title={`Route a question about ${c.id}`} sub="A clerk records a reference or routes a request. The accountable person attests."
      footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={text.trim().length < 5} onClick={() => {
        if (task) act.setTaskState(task.id, 'in_progress');
        onClose(); setText('');
      }}>Send to owner</Btn></>}>
      <Field label="Requirement">
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {c.requirements.map((r) => <option key={r.kind} value={r.kind}>{reqName(r.kind)} · {r.owner}</option>)}
        </select>
      </Field>
      <Field label="Question" hint={task ? `Adds to ${task.id}, owned by ${ownerText(task)}.` : 'Opens a request for the owner of this requirement.'}>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: the hospital list shows the left eye; please confirm against the clinical record." />
      </Field>
    </Modal>
  );
}

export function Restricted({ role }: { role: Role }) {
  const why: Partial<Record<Role, string>> = {
    admin: 'Administration manages membership and grants. It gives no access to patient records.',
    finance: 'Finance sees episode and ledger references. Identifiable drill-down needs an explicit reconciliation assignment.',
    pharmacy: 'Pharmacy and stock see the case reference, the specified item and the interval. Patient details stay restricted.',
    practice: 'This patient isn’t assigned to your practice.',
    surgeon: 'This patient isn’t clinically assigned to you.',
  };
  return <UnavailablePage icon="lock" title="You don’t have access to this record">{why[role] ?? 'Your role doesn’t include this record.'}</UnavailablePage>;
}

/* ---------- Moves ---------- */

const moveTone: Record<MoveState, 'info' | 'warn' | 'ok' | 'risk' | 'signal'> = { prepared: 'signal', submitted: 'info', unknown: 'warn', confirmed: 'ok', rejected: 'risk' };
const moveWord: Record<MoveState, string> = { prepared: 'Ready for booker', submitted: 'Checking both ends', unknown: 'Reply missing', confirmed: 'Confirmed', rejected: 'Rejected' };
export const MovePill = ({ s }: { s: MoveState }) => <Pill tone={moveTone[s]}>{moveWord[s]}</Pill>;

export function MoveRow({ m }: { m: Move }) {
  const { state } = useStore();
  const base = useBase();
  const c = state.cases[m.caseId];
  return (
    <Link rememberOrigin to={`${base}/moves/${m.id}`} className="row row-btn">
      <span className="row-icon"><Icon name="handoff" size={14} /></span>
      <span className="row-main">
        <strong><span className="ref num">{c.label ?? c.id}</span>{c.initials && ` · ${c.initials}`} <em>{c.eye} eye</em></strong>
        <small className="move-places">
          <span>Original · {dayTime(m.from.start)}</span><span>{m.state === 'confirmed' ? 'Confirmed' : 'Proposed'} · {dayTime(m.to.start)}</span>
        </small>
        {m.state === 'unknown' && <small className="move-caution"><Icon name="lock" size={14} />Both places held. Do not call to confirm.</small>}
      </span>
      <span className="row-owner">{person(m.bookerId).name} · {m.state === 'prepared' ? `accepted ${ago(m.acceptedAt, state.clock)}` : m.submittedAt ? `submitted ${ago(m.submittedAt, state.clock)}` : ''}</span>
      <span className="row-state"><MovePill s={m.state} /></span>
      <Icon name="chevron" size={13} className="row-go" />
    </Link>
  );
}

export function MovesList({ title = 'Moves', filter = 'active' }: { title?: string; filter?: 'active' | 'done' | 'all' }) {
  const { state } = useStore();
  const active = state.moves.filter((m) => m.state !== 'confirmed' && m.state !== 'rejected')
    .sort((a, b) => Number(b.state === 'unknown') - Number(a.state === 'unknown'));
  const done = state.moves.filter((m) => m.state === 'confirmed' || m.state === 'rejected');
  const show = filter === 'active' ? active : filter === 'done' ? done : [...active, ...done];
  return (
    <>
      <PageHead title={title} sub={filter === 'done' ? 'Confirmed and rejected booking changes.' : 'A move changes the official hospital booking. Both places stay held until a named booker verifies both ends.'} />
      {show.length === 0 ? <Empty title={filter === 'done' ? 'No completed moves' : 'No moves in progress'} /> : <div className="rows">{show.map((m) => <MoveRow key={m.id} m={m} />)}</div>}
      {filter === 'active' && done.length > 0 && (
        <Section title="Recent outcomes"><div className="rows">{done.map((m) => <MoveRow key={m.id} m={m} />)}</div></Section>
      )}
    </>
  );
}

export function MoveDetail({ id, role }: { id: string; role: Role }) {
  const { state, act } = useStore();
  const base = useBase();
  const m = state.moves.find((x) => x.id === id);
  const [issue, setIssue] = useState(false);
  const [ref, setRef] = useState('');
  function closeIssue() {
    setIssue(false);
    setRef('');
  }
  if (!m) return <UnavailablePage title="Move unavailable" />;
  const c = state.cases[m.caseId];
  const from = sessionOf(state, m.from.sessionId);
  const to = sessionOf(state, m.to.sessionId);
  const booker = role === 'booker';
  const all = m.checks.destination && m.checks.origin && m.checks.linked;
  const lastEvent = m.history.at(-1);
  const checks: [keyof Move['checks'], string][] = [
    ['destination', `New booking visible on ${dayLabel(m.to.start)}’s list at ${time(m.to.start)}`],
    ['origin', `${dayLabel(m.from.start)} ${time(m.from.start)} booking released`],
    ['linked', 'Both records linked to the same change'],
  ];

  return (
    <>
      <PageHead back={shiftReturn(base) ?? returnLink({
        [`${base}/cases/${c.id}`]: 'Back to case',
        [`${base}/moves`]: 'Back to moves',
        [`${base}/duty`]: 'Back to duty and handover',
        [`${base}/history`]: 'Back to completed moves',
        ...(m.openingId ? { [`${base}/openings/${m.openingId}`]: 'Back to opening' } : {}),
      }) ?? { to: base || '/', label: booker ? 'Booking queue' : 'Back' }}
        title={<>Move <span className="ref">{c.label ?? c.id}</span>{c.initials && ` · ${c.initials}`}</>}
        sub={<span className="num">{dayTime(m.from.start)} → {dayTime(m.to.start)} · booker: {person(m.bookerId).name}</span>}
        aside={<MovePill s={m.state} />} />

      <MoveProgress state={m.state} start={{ label: 'Accepted', at: when(m.acceptedAt, state.clock) }}
        submitted={m.submittedAt !== undefined ? when(m.submittedAt, state.clock) : undefined}
        outcome={lastEvent && m.state !== 'prepared' && m.state !== 'submitted' ? when(lastEvent.at, state.clock) : undefined} />

      <div className="held">
        {[['Original place', m.from.start, from, 'origin'], ['New place', m.to.start, to, 'destination']].map(([label, start, s, key]) => (
          <div className="held-slot" key={key as string}>
            <span className="held-label">{label as string}</span>
            <strong className="num">{dayTime(start as number)}</strong>
            <span className="held-sub">{(s as Session).theatre} · {person((s as Session).surgeonId).name} · {listLabel((s as Session).version)}</span>
            <span className={m.state === 'confirmed' || m.state === 'rejected' ? 'held-state' : 'held-state is-held'}>
              {m.state === 'confirmed' ? (key === 'origin' ? <><Icon name="check" size={12} />Released</> : <><Icon name="check" size={12} />Booked</>)
                : m.state === 'rejected' ? (key === 'origin' ? <><Icon name="check" size={12} />Kept</> : <>Released</>)
                : <><Icon name="lock" size={12} />Held</>}
            </span>
          </div>
        ))}
      </div>

      <div className="split">
        <div className="split-main">
          {m.state === 'prepared' && (
            <Section title="Booking instruction">
              <Card>
                <KV items={[
                  ['Case identity', <><span className="ref num">{c.id}</span> · {c.initials} · {c.eye} eye · {procedureName(c.procedure)}</>],
                  ['Existing booking', <span className="num">{dayTime(m.from.start)} · expected list version {from.version}</span>],
                  ['Destination', <span className="num">{dayTime(m.to.start)} · expected list version {to.version}</span>],
                  ['Patient acceptance', <span className="num">Recorded {ago(m.acceptedAt, state.clock)} by {m.history[0]?.who}</span>],
                  ['Evidence required', 'Hospital booking reference, then both ends checked in the hospital record'],
                ]} />
              </Card>
              {booker ? (
                <div className="actions"><Btn variant="primary" icon="handoff" onClick={() => setIssue(true)}>Record the hospital booking change</Btn></div>
              ) : <p className="foot"><Icon name="users" size={12} />Waiting for {person(m.bookerId).name}. Only a named hospital booker changes the official booking.</p>}
            </Section>
          )}
          {(m.state === 'submitted' || m.state === 'unknown') && (
            <Section title="Verify both ends in the hospital record" note={m.hospitalRef && `instruction ${m.hospitalRef}`}>
              {m.state === 'unknown' && <Notice tone="warn">No hospital reply since {m.submittedAt && time(m.submittedAt)}. Both places stay held, and nobody calls the patient until both ends are verified.</Notice>}
              <div className="verify">
                {checks.map(([k, label]) => <Check key={k} checked={m.checks[k]} disabled={!booker} onChange={() => act.toggleMoveCheck(m.id, k)}>{label}</Check>)}
              </div>
              {booker ? (
                <div className="actions">
                  <Btn variant="primary" icon="check" disabled={!all} onClick={() => act.confirmMove(m.id)}>Confirm move</Btn>
                  <Btn variant="danger" onClick={() => act.rejectMove(m.id)}>Hospital rejected the change</Btn>
                  {m.state === 'submitted' && <Btn variant="ghost" onClick={() => act.markUnknown(m.id)}>No reply yet</Btn>}
                </div>
              ) : <p className="foot"><Icon name="users" size={12} />Duty owner: {person(m.bookerId).name}. No patient call until confirmed.</p>}
            </Section>
          )}
          {m.state === 'confirmed' && <Notice tone="ok" icon="check">Both ends verified{m.hospitalRef ? <> · <span className="num">{m.hospitalRef}</span></> : null}. The confirmation call is in the clerk’s queue.</Notice>}
          {m.state === 'rejected' && <Notice tone="risk">The hospital rejected the change. The patient’s original booking stands.</Notice>}
        </div>
        <aside className="split-side">
          <Section title="History"><Timeline items={m.history} now={state.clock} /></Section>
        </aside>
      </div>

      <Modal open={issue} onClose={closeIssue} title="Record the hospital booking change" sub="Make the change in the hospital system under your own sign-in first, then record its reference here."
        footer={<><span className="grow" /><Btn variant="ghost" onClick={closeIssue}>Cancel</Btn><Btn variant="primary" disabled={ref.trim().length < 6} onClick={() => { act.submitMove(m.id, ref.trim()); closeIssue(); }}>Record change</Btn></>}>
        <Notice tone="info" icon="lock">Expected versions: {dayLabel(m.from.start)} list v{from.version}, {dayLabel(m.to.start)} list v{to.version}. If either has changed, stop and reconcile first.</Notice>
        <Field label="Hospital booking reference" hint="Enter at least 6 characters from the hospital record.">
          <input className="num" value={ref} onChange={(e) => setRef(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </>
  );
}

/* ---------- Helpers ---------- */

export function useMyTasks() {
  const { state, me } = useStore();
  return useMemo(() => state.tasks.filter((t) => t.ownerId === me.id), [state.tasks, me.id]);
}
