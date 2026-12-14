import { Icon, Btn, Mark, Avatar, Arrow, Empty, due, rowTitle, useDesk } from './ui.jsx'
import { queue, person } from './model.js'
import { time, longDay } from '../data/time'
export function QuickTask({ k }) {
  const { d, inspect } = useDesk()
  return (
    <button className="next-row" data-next={k.id} onClick={() => inspect(k.type, k.id)}>
      <span className="sicon">
        <Icon name={k.icon} size={18} />
      </span>
      <span>
        <b>{rowTitle(k)}</b>
        <small>
          {due(k.due)} ·{' '}
          {k.type === 'task'
            ? 'Wednesday list'
            : k.type === 'opening'
              ? d.openings.find((o) => o.id === k.id).minutes + ' min'
              : k.caseId}
        </small>
      </span>
      <Icon name="ChevronRight" size={17} />
    </button>
  )
}
export function MyWork() {
  const { d, inspect, modal, go, medium } = useDesk()
  const Heading = medium ? 'h2' : 'h3'
  const [k, ...rest] = queue(d)
  const hold = d.moves.find((m) => m.state === 'unknown')
  const upcoming = k && d.cases[k.caseId]
  const description =
    k?.type === 'call' && k.purpose === 'confirmed_move'
      ? 'Confirm ' + longDay(upcoming.slot.start).split(' ')[0] + ' at ' + time(upcoming.slot.start)
      : k?.context
  return (
    <div className="mywork">
      <div className="rail-title">
        <h2>
          My work <span className="num">{rest.length + (k ? 1 : 0)}</span>
        </h2>
        <Arrow onClick={() => go('work')}>View all</Arrow>
      </div>
      {k ? (
        <div className={'priority ' + k.type}>
          <span className="cap">
            <Mark />
            {k.due < d.clock ? 'Overdue · ' : k.due - d.clock > 240 ? 'Due ' : 'Due at '}
            {due(k.due)}
          </span>
          <div className="sketch" aria-hidden="true" />
          <Heading className="worktitle">
            {k.type === 'task' ? 'Review import' : k.type === 'opening' ? 'Review opening' : k.title}
          </Heading>
          <p>{description}</p>
          <Btn kind="primary" x="fill" after="ArrowRight" onClick={() => inspect(k.type, k.id)}>
            {k.type === 'call' ? 'Review call' : k.type === 'task' ? 'Review rows' : 'Open reserve list'}
          </Btn>
        </div>
      ) : (
        <Empty title="Your list is clear">All tasks on this shift are complete.</Empty>
      )}
      <div className="next-list">
        {rest.map((k) => (
          <QuickTask k={k} key={k.id} />
        ))}
      </div>
      <div className="holdbox">
        <div className="rail-title">
          <h2>Shift handover</h2>
          <button className="link" onClick={() => modal('handover')}>
            <Icon name="NotebookPen" size={17} /> <span>Read note</span>
          </button>
        </div>
        {hold ? (
          <button className="holdnote" onClick={() => inspect('move', hold.id)}>
            <span className="row">
              <Icon name="LockKeyhole" size={16} />
              <b>Contact on hold · {hold.caseId}</b>
              <Icon name="ArrowUpRight" size={16} />
            </span>
            <p>
              No hospital reply. Both dates are held. Do not call {d.cases[hold.caseId].initials} to confirm.
            </p>
            <span className="row">
              <Avatar id={hold.bookerId} size={26} />
              <strong>{person(hold.bookerId).name}</strong>
              <span>{hold.id === 'M-2' ? 'Check by 15:00' : 'Hospital booker'}</span>
            </span>
          </button>
        ) : (
          <button className="holdnote clear" onClick={() => modal('handover')}>
            <span className="row">
              <Icon name="CircleCheck" />
              <b>No missing hospital replies</b>
            </span>
            <p>Read the handover for the next shift.</p>
          </button>
        )}
      </div>
    </div>
  )
}
