import { localMinute } from '../data/live';
import { person } from '../data/seed';
import { useStore } from '../data/store';
import { DAY, dayTime, dueTone, when } from '../data/time';
import type { Task } from '../data/types';
import { procedureName } from '../data/words';
import { useBase } from '../roles';
import { Link, navigate, useSearch } from '../router';
import { Empty, Icon, TaskStatePill } from '../ui/ui';

function deadline(due: number, clock: number) {
  if (due < clock) return 'late';
  return Math.floor(due / DAY) === Math.floor(clock / DAY) ? 'today' : 'later';
}

export function AssignedRequests({ tasks, onReview }: { tasks: Task[]; onReview?: (task: Task) => void }) {
  const { state } = useStore();
  const base = useBase();
  const due = useSearch().get('due');
  const active = due === 'today' || due === 'later' || due === 'late' ? due : 'all';
  const groups = {
    all: tasks,
    late: tasks.filter(t => deadline(t.due, state.clock) === 'late'),
    today: tasks.filter(t => deadline(t.due, state.clock) === 'today'),
    later: tasks.filter(t => deadline(t.due, state.clock) === 'later'),
  };
  const labels = { all: 'All requests', late: 'Overdue', today: 'Due today', later: 'Later' };
  const show = groups[active];
  if (!tasks.length) return <Empty title="No open requests">New assignments will appear here with their deadlines.</Empty>;
  return <div className="assigned-work">
    <nav aria-label="Request deadlines" className="request-tabs">
      {(Object.keys(groups) as (keyof typeof groups)[]).map(key =>
        (key !== 'late' || groups.late.length > 0 || active === 'late') &&
        <Link key={key} to={key === 'all' ? base : `${base}?due=${key}`} aria-current={active === key ? 'page' : undefined}>
          {labels[key]}<span className={key === 'late' ? 'risk-text' : undefined}>{groups[key].length}</span>
        </Link>)}
    </nav>
    <section aria-label="Assigned requests">
      {show.length ? <div className="rows">
        <div className="request-head" aria-hidden="true"><span>Due</span><span>Request</span><span>Booking</span><span>Status</span></div>
        {show.map(task => <RequestRow key={task.id} task={task}
          onClick={() => onReview ? onReview(task) : navigate(`${base}/tasks/${task.id}`, true)} />)}
      </div> : <Empty title="No requests in this view"><Link className="link" to={base}>Show all requests</Link></Empty>}
    </section>
  </div>;
}

function RequestRow({ task, onClick }: { task: Task; onClick: () => void }) {
  const { state, api } = useStore();
  const pharmacy = useBase() === '/pharmacy';
  const c = task.caseId ? state.cases[task.caseId] : undefined;
  const ref = pharmacy && api ? state.operations?.pharmacyCases?.find(item => item.id === task.caseId) : undefined;
  const opening = task.live?.openingId && state.operations?.openings?.find(item => item.openingId === task.live?.openingId);
  const proposed = api && opening ? localMinute(opening.startsAt, api.session.timeZone) : undefined;
  const due = dueTone(task.due, state.clock);
  const identity = ref ? `${ref.label} · ${ref.side} · ${procedureName(ref.procedure)}`
    : c ? [c.label ?? c.id, !pharmacy && c.initials, c.eye + ' eye', !pharmacy && procedureName(c.procedure)].filter(Boolean).join(' · ')
    : 'Assigned request';
  const lens = pharmacy && !api ? c?.lens : undefined;
  return <button className="row row-btn request-row" onClick={onClick}>
    <span className="request-due">
      <strong className={`due-${due}`} title={dayTime(task.due)}>{when(task.due, state.clock)}</strong>
      <small>{due === 'risk' ? 'Overdue' : due === 'warn' ? 'Due soon' : 'Due'}</small>
    </span>
    <span className="row-main">
      <strong>{lens || task.title}</strong>
      <small>{identity}</small>
      {lens && <small>{c?.requirements.find(r => r.kind === 'lens')?.summary}</small>}
    </span>
    <span className="request-booking">
      {task.live?.openingId ? <>
        <strong className="proposed">{proposed === undefined ? 'Check proposed date' : `Proposed · ${dayTime(proposed)}`}</strong>
        {c?.slot && <small>Current · {dayTime(c.slot.start)}</small>}
      </> : c?.slot ? <>
        <strong>{dayTime(c.slot.start)}</strong>
        <small>{pharmacy ? 'Booked' : c.surgeonId ? person(c.surgeonId).name : 'Current booking'}</small>
      </> : c ? <>
        <strong>Waiting for a date</strong><small>Since {c.waitingSince}</small>
      </> : <strong>Check request</strong>}
    </span>
    <span className="request-status"><TaskStatePill state={task.state} /></span>
    <Icon name="chevron" size={14} className="row-go" />
  </button>;
}
