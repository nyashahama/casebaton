// The clerk's work column on the live Today, drawn as the demo's MyWork (next.jsx): the most urgent
// item as a card, the rest as rows, contact holds and the handover below. The work itself is the
// live shift (views/Today.tsx shiftFor): My work, Waiting (replies the clerk can't speed up) and
// Team. The demo has My work only; the other two queues stay reachable from a switch above it.
import { Icon, Btn, Mark, Modal, Notice, Empty, Facts, Seg, Tag, due } from './ui.jsx'
import { useStore } from '../data/store'
import { localMinute } from '../data/live'
import { duration, when } from '../data/time'
import { Link, navigate, useSearch } from '../router'
import { shiftFor } from '../views/Today'
import { TaskSheet } from '../views/common'
import { useTaskReview } from '../views/TaskReview'
import { dutyNames, earlierHandover, HandoverText, useDuty } from '../views/manager-live'
import { dateTime } from '../views/operation-ui'

const views = { mine: 'My work', waiting: 'Waiting', team: 'Team' }

/** Whether this account can read the duty roster and handover note. */
export function useHandover() {
  const { api } = useStore()
  return !!api?.session.capabilities.some((c) => ['manage_duty', 'view_worklist', 'manage_task'].includes(c))
}

/** When the work on this page was last read from the service, and a prompt once that is 5 minutes old. */
export function Checked() {
  const { state, api, live } = useStore()
  if (!api || live?.refreshedAt === undefined) return null
  const checked = localMinute(new Date(live.refreshedAt).toISOString(), api.session.timeZone)
  return (
    <>
      <span className="shift-refreshed" role="status">
        Work checked {when(checked, state.clock)}
      </span>
      {state.clock - checked >= 5 && <span className="shift-age"> · Refresh to check for changes.</span>}
    </>
  )
}

// The demo's card picture and row icon follow the kind of work.
function kind(item) {
  if (item.task) return ['task', item.task.kind === 'identity' ? 'FileWarning' : 'ClipboardList']
  if (item.to.includes('/calls')) return ['call', 'Phone']
  if (item.to.includes('/openings/')) return ['opening', 'CalendarPlus']
  if (item.to.includes('/moves/')) return ['move', 'ArrowLeftRight']
  if (item.to.includes('/exceptions')) return ['task', 'FileWarning']
  return ['task', 'ClipboardList']
}

// An item opens its task sheet, or the page that holds it.
function Go({ item, review, className, children }) {
  return item.task ? (
    <button className={className} aria-current={review.selected === item.task || undefined} onClick={() => review.open(item.task.id)}>
      {children}
    </button>
  ) : (
    <Link className={className} to={item.to} rememberOrigin>
      {children}
    </Link>
  )
}

function timing(item, clock) {
  if (item.due !== undefined) return (item.due < clock ? 'Overdue · ' : (item.timing ?? 'Due') + ' ') + due(item.due)
  if (item.waitMinutes !== undefined) return 'Waiting ' + duration(item.waitMinutes)
  return 'No deadline'
}

const Caution = ({ item }) =>
  item.caution ? (
    <small className="work-caution">
      <Icon name="LockKeyhole" size={14} />
      {item.caution}
    </small>
  ) : null

function Row({ item, review }) {
  const { state } = useStore()
  return (
    <Go item={item} review={review} className="next-row">
      <span className="sicon">
        <Icon name={kind(item)[1]} size={18} />
      </span>
      <span>
        <b>{item.title}</b>
        <small>
          {timing(item, state.clock)} · {item.context}
        </small>
        <Caution item={item} />
      </span>
      <Icon name="ChevronRight" size={17} />
    </Go>
  )
}

function Hold({ item }) {
  const { state } = useStore()
  return (
    <Link className="holdnote" to={item.to} rememberOrigin>
      <span className="row">
        <Icon name="LockKeyhole" size={16} />
        <b>{item.title}</b>
        <Icon name="ArrowUpRight" size={16} />
      </span>
      <p>{item.context}</p>
      <span className="row">
        <strong>{item.owner}</strong>
        <span>{item.due !== undefined ? 'Next review ' + when(item.due, state.clock) : item.action}</span>
      </span>
    </Link>
  )
}

export function LiveWork({ role, readHandover }) {
  const { state, api } = useStore()
  const search = useSearch()
  const shift = shiftFor(state, role, api)
  const view = search.get('view')
  const tab = view === 'waiting' || view === 'team' ? view : 'mine'
  const items = shift[tab]
  const review = useTaskReview(items.flatMap((item) => (item.task ? [item.task] : [])))
  const keys = Object.keys(views).filter((key) => key !== 'team' || shift.team.length || tab === 'team')
  const show = (key) => {
    const query = new URLSearchParams(search)
    if (key === 'mine') query.delete('view')
    else query.set('view', key)
    query.delete('task')
    navigate(`/${role}` + (query.size ? '?' + query : ''))
  }
  const missing = state.operations?.unavailable
  const [first, ...rest] = tab === 'mine' ? items : [undefined, ...items]
  return (
    <div className="mywork">
      <div className="rail-title">
        <h2>
          {views[tab]} <span className="num">{items.length}</span>
        </h2>
        <Link className="link" to={`/${role}/worklist`}>
          View all
          <Icon name="ArrowRight" size={15} />
        </Link>
      </div>
      <div className="work-views">
        <Seg name="Shift work" value={tab} set={show} choices={keys.map((key) => [key, views[key], shift[key].length])} />
        {!!missing?.length && (
          <Notice tone="warn" title="Unavailable with your current access">
            {missing.join(', ')}
          </Notice>
        )}
      </div>
      {first ? (
        <div className={'priority ' + kind(first)[0]}>
          <span className="cap">
            <Mark />
            {timing(first, state.clock)}
          </span>
          <div className="sketch" aria-hidden="true" />
          <h3 className="worktitle">{first.title}</h3>
          <p>{first.context}</p>
          <Caution item={first} />
          <Go item={first} review={review} className="btn primary fill">
            {first.action}
            <Icon name="ArrowRight" size={17} />
          </Go>
        </div>
      ) : (
        !items.length && (
          <Empty title={tab === 'mine' ? 'Your list is clear' : 'Nothing here'}>
            {tab === 'mine'
              ? shift.holds.length || missing?.length ? 'No other actions visible.' : 'No actions due for you.'
              : tab === 'waiting' ? 'No pending replies in your queues.' : 'No other visible team tasks.'}
          </Empty>
        )
      )}
      <div className="next-list">
        {rest.map((item) => (
          <Row key={item.key} item={item} review={review} />
        ))}
      </div>
      <div className="holdbox">
        <div className="rail-title">
          <h2>Shift handover</h2>
          {readHandover && (
            <button className="link" onClick={readHandover}>
              <Icon name="NotebookPen" size={17} /> <span>Read note</span>
            </button>
          )}
        </div>
        {shift.holds.length ? (
          shift.holds.map((item) => <Hold key={item.key} item={item} />)
        ) : (
          <div className="holdnote clear">
            <span className="row">
              <Icon name="CircleCheck" />
              <b>No missing hospital replies</b>
            </span>
            <p>{readHandover ? 'Read the handover for the next shift.' : 'No contact is on hold.'}</p>
          </div>
        )}
      </div>
      <div className="legacy">
        <TaskSheet task={review.selected ?? null} review={review} onClose={review.close} canManage />
      </div>
    </div>
  )
}

/** The demo's handover dialog (utility.jsx) on the live duty roster and note. Writing it stays on Duty. */
export function LiveHandover({ close }) {
  const { api } = useStore()
  const { value, error, reload } = useDuty(api)
  const zone = api.session.timeZone
  const note = value?.handover
  return (
    <Modal title="Shift handover" sub={note ? note.writtenBy + ' · ' + dateTime(note.writtenAt, zone) : undefined} close={close}
      footer={value?.roster.length ? (
        <Facts items={value.roster.map((h) => [dutyNames[h.dutyCode]?.[0] ?? h.dutyCode, h.name])} />
      ) : undefined}>
      {error ? (
        <Notice tone="warn" title="Handover unavailable">
          {error} <Btn onClick={reload}>Retry</Btn>
        </Notice>
      ) : !value ? (
        <p role="status">Checking shift handover…</p>
      ) : !note ? (
        <p>No handover note for this shift.</p>
      ) : (
        <div className="handover-note">
          {earlierHandover(value, zone) && <Tag tone="check">Earlier handover</Tag>}
          <HandoverText body={note.body} />
        </div>
      )}
    </Modal>
  )
}
