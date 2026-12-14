import { useRef } from 'react';
import { useStore } from '../data/store';
import { localMinute } from '../data/live';
import { emptyShift, liveShift, orderShift, type Shift, type ShiftItem, type ShiftRole } from '../data/shift';
import { person } from '../data/seed';
import { pendingChange } from '../data/operations';
import { dayTime, dueTone, duration, when } from '../data/time';
import type { State } from '../data/types';
import type { WorkspaceAPI } from '../data/api';
import { Link, useSearch } from '../router';
import { Btn, Card, Icon, Notice, Section } from '../ui/ui';
import { isOpen, ownerText, TaskSheet } from './common';
import { HandoverCard, HandoverText } from './manager-live';
import { SessionOverview } from './SessionOverview';
import { useTaskReview, type Review } from './TaskReview';

function demoShift(state: State, role: ShiftRole) {
  const shift = emptyShift();
  for (const c of Object.values(state.cases)) {
    if (c.contactHold) shift.holds.push({
      key: 'contact-' + c.id, title: 'Contact on hold · ' + c.id, context: c.contactHold,
      owner: 'Theatre clerk', action: 'Review case', to: `/${role}/cases/${c.id}`,
    });
  }
  if (role === 'clerk') {
    for (const call of state.calls.filter(c => c.state !== 'done')) {
      if (state.cases[call.caseId].contactHold || pendingChange(state, call.caseId)) continue;
      shift.mine.push({ key: call.id, title: call.title, context: `${call.caseId} · ${call.context}`,
        due: call.due, timing: call.state === 'retry' ? 'Call back' : 'Call by', owner: 'You',
        action: 'Review call', to: '/clerk/calls?c=' + call.id });
    }
    for (const opening of state.openings.filter(o => o.state === 'approved')) {
      const pending = opening.offers.find(offer => offer.state === 'pending');
      shift.mine.push({ key: opening.id, title: pending ? 'Review the provisional offer' : 'Review the staffed opening',
        context: pending ? `${pending.caseId} · ${dayTime(opening.start)} · Response pending` : `${dayTime(opening.start)} · ${opening.minutes} minutes · Theatre 2`,
        owner: 'You', due: pending?.expires ?? opening.latestOffer, timing: pending ? 'Expires' : 'Offer by',
        action: pending ? 'Open offer' : 'Review opening', to: '/clerk/openings/' + opening.id });
    }
  } else {
    for (const opening of state.openings.filter(o => o.state === 'reported')) {
      const task = state.tasks.find(t => t.kind === 'release' && isOpen(t));
      shift.mine.push({ key: opening.id, title: 'Review staffing for Theatre 2',
        context: `${opening.releasedCaseId} · ${dayTime(opening.start)} · ${opening.minutes} minutes`,
        owner: !task ? 'Manager team' : task.ownerId === state.meId ? 'You' : ownerText(task),
        due: task?.due, action: 'Review release', to: '/manager/releases?release=' + opening.id });
    }
    for (const review of state.overrides.filter(r => r.state === 'open')) {
      shift.mine.push({ key: review.id, title: 'Review an offer out of priority order',
        context: `${review.chosen} · ${review.opening} · Requested by ${review.by}`,
        owner: 'You', action: 'View request', to: '/manager/reviews?review=' + review.id });
    }
  }
  for (const move of state.moves.filter(m => m.state !== 'confirmed' && m.state !== 'rejected')) {
    const hold = move.state === 'unknown';
    const start = move.submittedAt ?? move.acceptedAt;
    const stage = move.submittedAt === undefined ? 'Accepted' : 'Submitted';
    (hold ? shift.holds : shift.waiting).push({
      key: move.id, owner: person(move.bookerId).name, action: 'Review move', to: `/${role}/moves/${move.id}`,
      title: hold ? 'Contact on hold · ' + move.caseId : 'Waiting for hospital verification',
      context: hold ? 'Hospital reply missing. Both places held. Do not call to confirm.'
        : `${move.caseId} · ${dayTime(move.from.start)} → ${dayTime(move.to.start)} · ${stage} ${when(start, state.clock)}`,
      waitMinutes: state.clock >= start ? state.clock - start : undefined,
      caution: hold ? undefined : 'Do not call to confirm',
    });
  }
  return shift;
}

function addTasks(shift: Shift, state: State, role: ShiftRole) {
  for (const task of state.tasks.filter(isOpen)) {
    if (!task.live && role === 'manager' && task.kind === 'release') continue;
    // A callback or booking review is already represented by its move.
    if (task.live?.openingId && task.kind === 'followup' &&
      state.operations?.moves?.some(m => m.caseId === task.caseId && m.openingId === task.live?.openingId &&
        (task.live?.kind === 'patient_contact_follow_up' ? m.work === 'patient_contact' : task.live?.kind === 'move_follow_up' && m.work === 'booking'))) continue;
    const mine = task.ownerId === state.meId || (!task.ownerId && task.ownerRole === role);
    const items = !mine ? shift.team : task.state === 'awaiting_evidence' ? shift.waiting : shift.mine;
    const c = task.caseId && state.cases[task.caseId];
    const place = c && c.slot ? (task.live?.openingId ? 'Booked ' : '') + dayTime(c.slot.start) : 'Waiting for a date';
    const context = c ? [c.label ?? c.id, place, task.state.replaceAll('_', ' ')].join(' · ') : 'Theatre 2';
    const exceptions = !task.live && role === 'clerk' && task.kind === 'identity';
    items.push({ key: 'task-' + task.id, title: task.title, context: exceptions ? 'Import held · Check the hospital source' : task.live && !c ? 'Assigned request' : context,
      owner: mine ? task.ownerLabel ?? 'You' : ownerText(task), due: task.due,
      ...(exceptions ? { action: 'View rows', to: '/clerk/exceptions' } : { action: 'Review task', task }) });
  }
  return orderShift(shift);
}

/** The shift's work for one role: live queues when signed in to the service, else the demo's. */
export function shiftFor(state: State, role: ShiftRole, api?: WorkspaceAPI) {
  return addTasks(api ? liveShift(state, role, iso => localMinute(iso, api.session.timeZone), api.session.capabilities)
    : demoShift(state, role), state, role);
}

function WorkRow({ item, primary, review }: { item: ShiftItem; primary: boolean; review: Review }) {
  const { state } = useStore();
  const { due } = item;
  const tone = due === undefined ? 'plain' : dueTone(due, state.clock);
  const body = <>
    <span className="shift-due">
      {due !== undefined ? <>
        <strong className={`due-${tone}`} title={dayTime(due)}>{when(due, state.clock)}</strong>
        <small>{tone === 'risk' ? 'Overdue' : item.timing ?? 'Due'}</small>
      </> : item.waitMinutes !== undefined ? <>
        <strong className="due-plain">{duration(item.waitMinutes)}</strong>
        <small>Waiting</small>
      </> : <small>No deadline</small>}
    </span>
    <span className="shift-work">
      <strong>{item.title}</strong>
      <small>{item.context}{due !== undefined && item.waitMinutes !== undefined && ` · Waiting ${duration(item.waitMinutes)}`}</small>
      {item.caution && <small className="shift-caution"><Icon name="lock" size={14} />{item.caution}</small>}
    </span>
    <span className="shift-owner">{item.owner}</span>
    <span className={`shift-action b ${primary ? 'b-primary' : 'b-secondary'}`}>{item.action}</span>
    {item.task && <Icon className="shift-peek" name="chevron" size={15} />}
  </>;
  return item.task
    ? <button className="shift-row" aria-current={review.selected === item.task || undefined} onClick={() => review.open(item.task.id)}>{body}</button>
    : <Link className="shift-row" to={item.to} rememberOrigin>{body}</Link>;
}

function StartWork({ role }: { role: ShiftRole }) {
  const { api } = useStore();
  const intake = api?.session.capabilities.some(c => c.startsWith('register_intake') || c === 'register_booking_identity' || c === 'record_waiting_observation');
  return <div className="actions">
    {role === 'clerk' && intake && <Link className="b b-primary" to="/clerk/lists/intake"><Icon name="plus" size={14} />Register a case</Link>}
    {role === 'clerk' && (!api || api.session.canImport) && <Link className="b b-secondary" rememberOrigin to="/clerk/lists/import"><Icon name="upload" size={14} />Import a list</Link>}
    {role === 'manager' && <Link className="b b-secondary" to="/manager/duty">Duty and handover</Link>}
    {(!api || api.session.capabilities.includes('view_case')) && <Link className="b b-secondary" to={`/${role}/lists`}>Theatre lists</Link>}
  </div>;
}

function WaitingSummary({ items, to }: { items: ShiftItem[]; to: string }) {
  if (!items.length) return null;
  const owner = items[0].owner;
  const longest = items.reduce((age, item) => Math.max(age, item.waitMinutes ?? -1), -1);
  return <Link className="waiting-summary" to={to}>
    <Icon name="clock" size={15} />
    <span>{items.length} waiting{items.every(item => item.owner === owner) && ` · ${owner}`}
      {longest >= 0 && ` · Longest recorded wait ${duration(longest)}`}</span>
    <Icon name="chevron" size={14} />
  </Link>;
}

const views = { mine: 'My work', waiting: 'Waiting', team: 'Team' };
const viewIcons = { mine: 'inbox', waiting: 'clock', team: 'users' } as const;

// Surface the most urgent group even when a different queue is open.
function QueuePriority({ items, now }: { items: ShiftItem[]; now: number }) {
  let overdue = 0;
  let soon = 0;
  let longest = -1;
  for (const item of items) {
    longest = Math.max(longest, item.waitMinutes ?? -1);
    if (item.due === undefined) continue;
    const tone = dueTone(item.due, now);
    if (tone === 'risk') overdue++;
    if (tone === 'warn') soon++;
  }
  if (overdue) return <small className="risk-text">{overdue} overdue</small>;
  if (soon) return <small className="shift-soon">{soon} due soon</small>;
  if (longest >= 0) return <small className="shift-wait">{items.length > 1 ? 'Up to ' : ''}{duration(longest)}</small>;
  return null;
}

export function Today({ role }: { role: ShiftRole }) {
  const briefing = useRef<HTMLDivElement>(null);
  const jump = useRef<HTMLButtonElement>(null);
  const { state, api, live } = useStore();
  const checked = api && live?.refreshedAt !== undefined
    ? localMinute(new Date(live.refreshedAt).toISOString(), api.session.timeZone) : undefined;
  const search = useSearch();
  const view = search.get('view');
  const list = search.get('list');
  function queuePath(key: keyof typeof views) {
    const query = new URLSearchParams();
    if (key !== 'mine') query.set('view', key);
    if (list && state.sessions.some(s => s.id === list)) query.set('list', list);
    return `/${role}` + (query.size ? '?' + query : '');
  }
  const shift = shiftFor(state, role, api);
  const tab = view === 'waiting' || view === 'team' ? view : 'mine';
  const items = shift[tab];
  const review = useTaskReview(items.flatMap(item => item.task ? [item.task] : []));
  const tabs = (Object.keys(views) as (keyof typeof views)[]).filter(key => key !== 'team' || shift.team.length || tab === 'team');
  const missing = state.operations?.unavailable;
  const quiet = missing?.length || shift.holds.length ? 'No other actions visible.' : 'No actions due for you.';
  return <div className="shift">
    <header className="shift-head">
      <h1 className="ph-title">{role === 'clerk' ? 'Today' : 'Decisions'}</h1>
      <button ref={jump} className="brief-jump" aria-label="Shift briefing" onClick={() => {
        briefing.current?.focus({ preventScroll: true });
        briefing.current?.scrollIntoView({ block: 'start' });
      }}>Briefing <Icon name="down" size={13} /></button>
      <Link to={`/${role}/worklist`} className="sec-link">Full worklist <Icon name="chevron" size={15} /></Link>
    </header>
    {api && checked !== undefined && <div className="shift-refresh">
      <span className="shift-refreshed" role="status">Work checked {when(checked, state.clock)}</span>
      {state.clock - checked >= 5 && <span className="shift-age">Refresh to check for changes.</span>}
      <Btn size="sm" icon="refresh" variant="ghost" disabled={live?.refreshing} onClick={api.refresh}>{live?.refreshing ? 'Refreshing…' : 'Refresh work'}</Btn>
    </div>}
    <div className="shift-layout">
      <div className="shift-main">
        <nav className="shift-tabs" aria-label="Shift work">{tabs.map(key =>
          <Link key={key} to={queuePath(key)} aria-current={tab === key ? 'page' : undefined}>
            <span className="queue-name"><Icon name={viewIcons[key]} size={17} />{views[key]}</span>
            <strong>{shift[key].length}</strong>
            <QueuePriority items={shift[key]} now={state.clock} />
          </Link>)}
        </nav>
        {shift.holds.map(hold => hold.to && <Link key={hold.key} className="shift-hold" to={hold.to} rememberOrigin>
          <Icon name="lock" size={19} />
          <span><strong>{hold.title}</strong><small>{hold.context}</small></span>
          <span><strong>{hold.owner}</strong>{hold.due !== undefined && <small>Next review {when(hold.due, state.clock)}</small>}<small>{hold.action} →</small></span>
        </Link>)}
        {!!missing?.length && <Notice tone="warn">Unavailable with your current access · {missing.join(', ')}</Notice>}
        {items.length ? <section aria-label={views[tab]} className={items.every(item => item.task) ? 'shift-queue task-queue' : 'shift-queue'}>
          <div className="shift-labels" aria-hidden="true"><span>{tab === 'waiting' ? 'Timing' : 'Due'}</span><span>Work</span><span>Owner</span><span>Review</span></div>
          {items.map((item, index) => <WorkRow key={item.key} item={item} primary={tab === 'mine' && index === 0} review={review} />)}
        </section> : <div className="shift-quiet">
          <div>
            <p>{tab === 'mine' ? quiet : tab === 'waiting' ? 'No pending replies in your queues.' : 'No other visible team tasks.'}</p>
            {tab === 'mine' && <WaitingSummary items={shift.waiting} to={queuePath('waiting')} />}
          </div>
          {tab === 'mine' && <StartWork role={role} />}
        </div>}
      </div>
      <div className="shift-brief" ref={briefing} tabIndex={-1}>
        <SessionOverview role={role} />
        {api ? api.session.capabilities.some(grant => ['manage_duty', 'view_worklist', 'manage_task'].includes(grant)) &&
          <HandoverCard key={live?.refreshedAt} api={api} /> : <Section title="Shift handover" note={person('lerato').name}>
          <Card><HandoverText body={state.handover} /></Card>
        </Section>}
      </div>
      <button className="brief-jump brief-back" onClick={() => {
        jump.current?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }}>Back to work <Icon name="down" size={14} /></button>
      <TaskSheet task={review.selected ?? null} review={review} onClose={review.close} canManage />
    </div>
  </div>;
}
