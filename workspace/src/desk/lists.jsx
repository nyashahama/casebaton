import { useState } from 'react'
import {
  Icon,
  Btn,
  Arrow,
  Who,
  Seg,
  Filter,
  Tag,
  Empty,
  Dates,
  progressTime,
  useDesk,
  matches,
  due,
} from './ui.jsx'
import { queue, visibleTasks, incomplete, liveMove, person, pending, eligible, labels } from './model.js'
import { time, dayTime, dayLabel, } from '../data/time'
import { callOutcomeLabel } from '../data/store'
import { navItems } from './structure.js'
import { moveLabels, moveTone } from './moves.jsx'
import { fitFor, fullDay } from './opening.jsx'
export function Title({ title = undefined, sub = undefined, children = undefined }) {
  const { nav } = useDesk()
  return (
    <div className="greeting page-title">
      <div>
        <h1>{title || navItems[nav][0]}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row actions">{children}</div>}
    </div>
  )
}
export function Tools({
  name = undefined,
  choices = undefined,
  set = undefined,
  value = undefined,
  query = undefined,
  update = undefined,
  placeholder = undefined,
  children = undefined,
}) {
  return (
    <div className="list-tools">
      {choices && <Seg name={name} choices={choices} value={value} set={set} />}
      {children}
      {update && <Filter value={query} set={update} placeholder={placeholder || 'Filter this list'} />}
    </div>
  )
}
export function Group({ labels, children, x = '', empty = undefined, query = undefined }) {
  return children?.length ? (
    <div className={'group ' + x}>
      <div className="table-head" aria-hidden="true">
        {labels.map((l) => (
          <span key={l}>{l}</span>
        ))}
        <span />
      </div>
      {children}
    </div>
  ) : (
    <Empty
      icon={query ? 'Search' : 'CircleCheck'}
      title={query ? 'No matches' : empty || 'Nothing left here'}
    >
      {query ? 'Try a different name or reference.' : null}
    </Empty>
  )
}
export function Item({
  title,
  sub = undefined,
  icon = undefined,
  avatar = undefined,
  second,
  third,
  status,
  click,
  alt = undefined,
}) {
  return (
    <button className="table-row" onClick={click} aria-label={alt}>
      <span className="entry-title">
        {avatar ||
          (icon && (
            <span className="sicon">
              <Icon name={icon} />
            </span>
          ))}
        <span>
          <b>{title}</b>
          {sub && <small>{sub}</small>}
        </span>
      </span>
      <span className="cell">{second}</span>
      <span className="cell">{third}</span>
      <span className="state">{status}</span>
      <Icon name="ChevronRight" size={17} />
    </button>
  )
}
export const fieldNames = {
  open: 'Open',
  in_progress: 'In progress',
  awaiting_evidence: 'Awaiting evidence',
  resolved: 'Resolved',
  withdrawn: 'Withdrawn',
  completed: 'Completed',
  cancelled_day: 'Cancelled',
  not_recorded: 'Not recorded',
  due: 'Due',
  retry: 'Retry',
  done: 'Done',
  reconciled: 'Reconciled',
  linked: 'Linked',
  pending: 'Pending',
  query: 'Query',
  active: 'Active',
  suspended: 'Suspended',
  invited: 'Invited',
  reviewed: 'Reviewed',
  queried: 'Queried',
  accepted: 'Accepted',
  reported: 'Staffing review',
  approved: 'Approved',
  returned: 'Returned',
  refilled: 'Refilled',
  unused: 'Unused',
  filled: 'Filled',
  matched: 'Matched',
  rejected: 'Rejected',
}
export const tones = {
  open: 'check',
  in_progress: 'info',
  awaiting_evidence: 'check',
  resolved: 'ready',
  withdrawn: 'neutral',
  retry: 'check',
  due: 'info',
  done: 'ready',
  reconciled: 'ready',
  pending: 'check',
  linked: 'info',
  query: 'check',
  active: 'ready',
  suspended: 'neutral',
  invited: 'info',
  accepted: 'ready',
  queried: 'check',
  reported: 'staffing',
  approved: 'ready',
  refilled: 'ready',
  filled: 'info',
  matched: 'ready',
}
export const State = ({ s }) => (
  <Tag tone={tones[s] || 'neutral'}>{fieldNames[s] || s.replaceAll('_', ' ')}</Tag>
)
function SourceLink({ k }) {
  const { d } = useDesk()
  const c = d.cases[k.caseId],
    date = k.type === 'opening' ? d.openings.find((o) => o.id === k.id).start : c?.slot?.start
  return !date ? (
    <>{k.kind === 'identity' ? 'Wed 18 Mar' : c ? 'Unscheduled' : 'Theatre 2'}</>
  ) : (
    <>
      {dayLabel(date)}
      <small>{time(date)}</small>
    </>
  )
}
export function Worklist() {
  const { d, who, nav, inspect } = useDesk()
  const team = ['manager', 'clerk'].includes(who.role),
    clerk = who.role === 'clerk'
  const [scope, choose] = useState(nav === 'resolved' ? 'closed' : team && !clerk ? 'team' : 'mine')
  const [q, set] = useState('')
  const unfinished = visibleTasks(d).map((t) => ({ ...t, type: 'task' }))
  const closed = visibleTasks(d, true)
    .filter((t) => !incomplete(t))
    .map((t) => ({ ...t, type: 'task' }))
  const waiting = d.moves
    .filter((m) => ['prepared', 'submitted'].includes(m.state))
    .map((m) => ({
      type: 'move',
      id: m.id,
      caseId: m.caseId,
      ownerId: m.bookerId,
      icon: 'ArrowRightLeft',
      title: 'Waiting for hospital verification',
      context: dayTime(m.to.start),
      start: m.submittedAt ?? m.acceptedAt,
    }))
  const other = unfinished.filter((t) => t.ownerId !== who.id)
  const mine = queue(d),
    source = { mine, waiting, team: other, closed }[scope]
  const rows = source.filter((k) =>
    matches(
      q,
      k.title,
      k.id,
      k.caseId,
      k.kind,
      k.context,
      d.cases[k.caseId]?.initials,
      person(k.ownerId)?.name,
    ),
  )
  const pharmacy = who.role === 'pharmacy'
  return (
    <>
      <Title sub={team ? 'Theatre 2 · Friday, 13 March' : who.title + ' · ' + (who.team || 'Theatre 2')}>
        {!team && <Who id={who.id} size={39} sub={who.team || who.title} />}
      </Title>
      <Tools
        name="Task scope"
        value={scope}
        set={(v) => {
          choose(v)
          set('')
        }}
        choices={
          team
            ? [
                ['mine', 'My work', mine.length],
                ['waiting', 'Waiting', waiting.length],
                ['team', 'Team', other.length],
                ['closed', 'Closed', closed.length],
              ]
            : null
        }
        query={q}
        update={set}
        placeholder="Filter by task or case"
      >
        {!team && (
          <h2>
            {scope === 'closed' ? 'Closed tasks' : 'Assigned to me'} <span className="num">{source.length}</span>
          </h2>
        )}
      </Tools>
      {scope === 'waiting' ? (
        <Group
          labels={['Booking change', 'Booker', 'Waiting', 'Contact']}
          query={q}
          empty="No hospital checks pending"
        >
          {rows.map((m) => (
            <Item key={m.id}
              title={m.title}
              sub={m.caseId + ' · ' + m.context}
              icon={m.icon}
              second={<Who id={m.ownerId} size={27} />}
              third={d.clock - m.start + ' min'}
              status={<Tag tone="held">On hold</Tag>}
              click={() => inspect('move', m.id)}
            />
          ))}
        </Group>
      ) : (
        <Group
          labels={[
            'Task',
            scope === 'mine' ? 'Booking' : 'Owner',
            scope === 'closed' ? 'Last update' : 'Due',
            'Status',
          ]}
          x="tasks"
          query={q}
          empty={scope === 'closed' ? 'No closed tasks yet' : 'Your work is clear'}
        >
          {rows.map((k) => {
            const c = d.cases[k.caseId],
              showRef = c && k.type !== 'call'
            const owner = person(k.ownerId),
              late = k.due < d.clock && scope !== 'closed'
            return (
              <Item
                key={k.id}
                title={
                  k.type === 'call'
                    ? k.purpose === 'released'
                      ? 'Call ' + c.initials + ' about rebooking'
                      : 'Call ' + c.initials + ' to confirm'
                    : k.title
                }
                sub={
                  k.type === 'opening'
                    ? k.context
                    : k.type === 'call'
                      ? k.caseId + ' · ' + k.context
                      : showRef
                        ? c.id + (pharmacy ? '' : ' · ' + c.initials) + ' · ' + (labels[k.kind] || 'Review')
                        : k.id + ' · ' + (k.kind === 'identity' ? 'Wednesday list' : 'Theatre 2')
                }
                icon={
                  k.icon ||
                  {
                    lens: 'ScanEye',
                    funding: 'ReceiptText',
                    release: 'CalendarMinus',
                    clinical: 'ClipboardCheck',
                    anaesthesia: 'Stethoscope',
                    patient: 'CarFront',
                    identity: 'FileWarning',
                    followup: 'Phone',
                    priority: 'Flag',
                  }[k.kind] ||
                  'Inbox'
                }
                second={
                  scope === 'mine' ? (
                    <SourceLink k={k} />
                  ) : owner ? (
                    <Who id={k.ownerId} size={27} />
                  ) : (
                    'Unassigned'
                  )
                }
                third={
                  scope === 'closed' ? (
                    due(k.history.at(-1).at)
                  ) : (
                    <span className={late ? 'late' : ''}>
                      {due(k.due)}
                      {k.due < 1440 && <small>{late ? 'Overdue' : progressTime(k.due - d.clock)}</small>}
                    </span>
                  )
                }
                status={k.type === 'opening' ? <Tag tone="opening">Opening</Tag> : <State s={k.state} />}
                click={() => inspect(k.type, k.id)}
              />
            )
          })}
        </Group>
      )}
    </>
  )
}
export function Calls() {
  const { d, inspect } = useDesk()
  const [tab, select] = useState(d.calls.some((k) => k.state !== 'done') ? 'live' : 'all'),
    [q, set] = useState('')
  const active = d.calls.filter((k) => k.state !== 'done'),
    past = d.calls.filter((k) => k.state === 'done')
  const rows = { live: active, past, all: d.calls }[tab]
    .filter((k) => matches(q, k.title, k.caseId, k.context, d.cases[k.caseId].initials))
    .sort((a, b) => a.due - b.due)
  return (
    <>
      <Title sub="Patient follow-up · Theatre 2">
        <div className="sketch calls-art" aria-hidden="true" />
      </Title>
      <Tools
        name="Call status"
        choices={[
          ['live', 'To call', active.length],
          ['past', 'Recorded', past.length],
          ['all', 'All calls'],
        ]}
        set={select}
        value={tab}
        query={q}
        update={set}
        placeholder="Case or initials"
      />
      <Group labels={['Call', 'Last attempt', 'Due', 'Status']} query={q} empty="No calls in this view">
        {rows.map((k) => {
          const c = d.cases[k.caseId],
            h = k.attempts.at(-1)
          return (
            <Item
              key={k.id}
              title={k.title}
              sub={k.caseId + ' · ' + c.language}
              icon="Phone"
              second={
                h ? (
                  <>
                    {callOutcomeLabel(h.outcome)}
                    <small>{dayTime(h.at)}</small>
                  </>
                ) : (
                  'No attempts yet'
                )
              }
              third={k.state === 'done' ? '—' : due(k.due)}
              status={!c.contactHold ? <State s={k.state} /> : <Tag tone="held">Contact hold</Tag>}
              click={() => inspect('call', k.id)}
            />
          )
        })}
      </Group>
      <div className="legend-note">
        <Icon name="LockKeyhole" size={16} />
        Patients waiting for a hospital check stay in Moves.
      </div>
    </>
  )
}
export function Moves() {
  const { d, nav, who, inspect, go } = useDesk()
  const booker = who.role === 'booker',
    complete = nav === 'completed'
  const [tab, select] = useState(complete ? 'past' : 'live'),
    [q, set] = useState('')
  const live = d.moves.filter(liveMove),
    past = d.moves.filter((m) => !liveMove(m)),
    waiting = live.filter((m) => m.state === 'unknown')
  const rows = { live, past, waiting }[tab].filter((m) =>
    matches(q, m.id, m.caseId, d.cases[m.caseId].initials, m.hospitalRef, moveLabels[m.state]),
  )
  const order = { unknown: 0, submitted: 1, prepared: 2, confirmed: 3, rejected: 4 }
  rows.sort((a, b) => order[a.state] - order[b.state])
  return (
    <>
      <Title sub={booker ? 'Sipho K. · Hospital booker' : 'Booking changes · Theatre 2'}>
        <div className="sketch moves-art" aria-hidden="true" />
      </Title>
      <Tools
        name="Move status"
        value={tab}
        set={select}
        query={q}
        update={set}
        placeholder="Case or reference"
        choices={
          complete
            ? null
            : [
                ['live', 'In progress', live.length],
                ['waiting', 'Missing reply', waiting.length],
                ...(!booker ? [['past', 'Completed', past.length]] : []),
              ]
        }
      >
        {complete && <Arrow onClick={() => go('bookings')}>Booking queue</Arrow>}
      </Tools>
      <div className="move-cards">
        {rows.map((m) => {
          const c = d.cases[m.caseId],
            tone = moveTone[m.state],
            open = liveMove(m)
          return (
            <button className={'move-card ' + tone} key={m.id} onClick={() => inspect('move', m.id)}>
              <div className="m-name">
                <div className="row">
                  <b>
                    {m.caseId} · {c.initials}
                  </b>
                  <span>{m.id}</span>
                </div>
                <Tag tone={tone}>{moveLabels[m.state]}</Tag>
                <small>{m.hospitalRef || 'Accepted at ' + time(m.acceptedAt)}</small>
              </div>
              <Dates from={m.from.start} to={m.to.start} held={open} />
              <div className="m-progress">
                <div className="row">
                  {['Accepted', 'Recorded', 'Verified'].map((label, i) => (
                    <div key={label}
                      className={
                        'milestone ' +
                        (i === 0 || (i === 1 && m.submittedAt) || (i === 2 && m.state === 'confirmed')
                          ? 'hit'
                          : i === 2 && m.state === 'rejected'
                            ? 'turned'
                            : '')
                      }
                    >
                      <i />
                      <span>{i === 2 && m.state === 'rejected' ? 'Rejected' : label}</span>
                    </div>
                  ))}
                </div>
                <span className="link">
                  {{
                    unknown: 'Check hospital reply',
                    prepared: booker ? 'Record change' : 'View handoff',
                    submitted: 'Review checks',
                  }[m.state] || 'Review outcome'}
                  <Icon name="ArrowRight" size={16} />
                </span>
              </div>
            </button>
          )
        })}
      </div>
      {!rows.length && <Empty title={q ? 'No matching moves' : 'Nothing in this queue'} />}
      {waiting.length > 0 && !complete && tab !== 'past' && (
        <div className="legend-note">
          <Icon name="LockKeyhole" size={16} />A missing reply keeps both places held. Check the existing
          reference before taking any further action.
        </div>
      )}
    </>
  )
}
export function Openings() {
  const { d, inspect, nav, go } = useDesk()
  const [session, choose] = useState(d.openings[0].id),
    [q, set] = useState('')

  const o = d.openings.find((o) => o.id === session)
  const candidates = o.candidates.filter((r) => matches(q, r.caseId, d.cases[r.caseId].initials, r.reason))
  const opened = d.openings.filter((x) => x.state !== 'filled')
  const [tab, select] = useState('all')
  const rows =
    tab === 'all' ? d.openings : tab === 'active' ? opened : d.openings.filter((x) => x.state === 'reported')
  return (
    <>
      <Title
        sub={
          'Theatre 2 · ' +
          (nav === 'reserve'
            ? 'Patients screened for a specific opening'
            : 'Released time and staffing checks')
        }
      >
        {nav === 'reserve' ? (
          <Btn icon="CalendarPlus" onClick={() => go('openings')}>
            Openings
          </Btn>
        ) : (
          <Btn icon="CalendarDays" onClick={() => go('lists')}>
            Theatre lists
          </Btn>
        )}
      </Title>
      {nav === 'reserve' ? (
        <>
          <Tools
            name="Slot"
            choices={d.openings.map((x) => [x.id, dayTime(x.start)])}
            value={session}
            set={choose}
            query={q}
            update={set}
            placeholder="Find a candidate"
          />
          <Group
            labels={['Candidate', 'Existing booking', 'Waiting since', 'Fit for this slot']}
            query={q}
            x="candidates"
          >
            {candidates.map((r) => {
              const c = d.cases[r.caseId],
                [tone, fit] = fitFor(d, o, r)
              return (
                <Item key={r.caseId}
                  title={c.id + ' · ' + c.initials}
                  icon="UserRound"
                  sub={r.reason.replaceAll(';', '.')}
                  second={c.slot ? dayTime(c.slot.start) : 'Unscheduled'}
                  third={c.waitingSince}
                  status={<Tag tone={tone}>{fit}</Tag>}
                  click={() => inspect('candidate', r.caseId, { parent: o.id })}
                />
              )
            })}
          </Group>
          <div className="foot-action">
            <Btn kind="primary" after="ArrowRight" onClick={() => inspect('opening', o.id)}>
              Review {fullDay(o.start)}’s opening
            </Btn>
          </div>
        </>
      ) : (
        <>
          <Tools
            name="Opening status"
            choices={[
              ['all', 'All', d.openings.length],
              ['active', 'Unfilled', opened.length],
              ['review', 'Staffing review', d.openings.filter((o) => o.state === 'reported').length],
            ]}
            value={tab}
            set={select}
          />
          <div className="releases">
            {rows.map((x) => {
              const s = d.sessions.find((s) => s.id === x.sessionId),
                ready = eligible(d, x),
                p = pending(x),
                reported = x.state === 'reported',
                active = x.state === 'approved'
              const action = reported
                ? 'Review staffing'
                : active
                  ? p
                    ? 'Record answer'
                    : 'View reserve list'
                  : 'See outcome'
              return (
                <button key={x.id}
                  className={'opening-card ' + (active ? 'active' : '')}
                  onClick={() => inspect('opening', x.id)}
                >
                  <div className="opening-date">
                    <span>{dayLabel(x.start)}</span>
                    <b>
                      {time(x.start)}–{time(x.start + x.minutes)}
                    </b>
                    <small>
                      {x.minutes} min · {s.theatre}
                    </small>
                  </div>
                  <div className="op-text">
                    <div className="row">
                      <State s={x.state} />
                      <strong>
                        {active
                          ? p
                            ? 'Offer out · ' + p.caseId
                            : ready.length + ' ready to offer'
                          : reported
                            ? Object.values(x.checks).filter(Boolean).length + ' of 4 checks complete'
                            : ''}
                      </strong>
                    </div>
                    <p>{x.reason}.</p>
                    <Who id={s.surgeonId} size={26} />
                  </div>
                  <span className="btn">
                    {action}
                    <Icon name="ArrowRight" size={16} />
                  </span>
                </button>
              )
            })}
            {!rows.length && <Empty />}
          </div>
        </>
      )}
    </>
  )
}
export function Exceptions() {
  const { d, inspect } = useDesk()
  const [q, set] = useState(''),
    [tab, select] = useState('all')
  const rows = d.exceptions.filter(
    (e) => (tab === 'all' || e.state === 'open') && matches(q, e.source, e.problem, e.suggestion, e.row),
  )
  return (
    <>
      <Title sub="Wednesday, 18 March · Theatre 2 · Hospital import" />
      <Tools
        name="Rows"
        value={tab}
        choices={[
          ['all', 'All rows', d.exceptions.length],
          ['open', 'To review', d.exceptions.filter((e) => e.state === 'open').length],
        ]}
        set={select}
        query={q}
        update={set}
        placeholder="Filter import rows"
      />
      <Group labels={['Import issue', 'Source row', 'Possible match', 'Status']} query={q}>
        {rows.map((e) => (
          <Item key={e.id}
            title={e.problem}
            sub="Wednesday list"
            second={'Row ' + e.row}
            icon="FileWarning"
            third={e.suggestion || 'None'}
            status={<State s={e.state} />}
            click={() => inspect('exception', e.id)}
          />
        ))}
      </Group>
      <div className="legend-note">
        <Icon name="FileWarning" size={16} />
        Unmatched rows stay outside the published theatre list.
      </div>
    </>
  )
}
