import { useState, useRef, useEffect } from 'react'
import {
  Icon,
  Ib,
  Btn,
  Arrow,
  Who,
  Field,
  Modal,
  Empty,
  Notice,
  Facts,
  matches,
  useDesk,
  due,
} from './ui.jsx'
import { roles, groups, navItems } from './structure.js'
import { underReview, casesFor, visibleTasks, queue, person, tiles } from './model.js'
import { dayTime, time, dayLabel, longDay } from '../data/time'
import { moveLabels } from './moves.jsx'
function Preview() {
  const { close, reset, night, setNight, d } = useDesk()
  return (
    <Modal
      title="A fictional Friday"
      sub={d.FACILITY}
      close={close}
      footer={
        <>
          <Btn kind="ghost" onClick={close}>
            Keep exploring
          </Btn>
          <Btn kind="primary" icon="RotateCcw" onClick={reset}>
            Reset shift
          </Btn>
        </>
      }
    >
      <div className="hero-sketch sketch" />
      <p>
        It’s Friday 13 March, just after 2 pm. J.R. has given up Monday’s first slot. Open the orange 08:00
        block and see who could take it.
      </p>
      <Notice tone="neutral" icon="Laptop" title="Interactive design">
        Everyone here is fictional. Actions stay in this tab. No calls, messages or changes reach a hospital.
        Reset the shift to start again.
      </Notice>
      <div className="row apart">
        <b>Appearance</b>
        <Btn icon={night ? 'Sun' : 'Moon'} kind="compact" onClick={() => setNight(!night)}>
          {night ? 'Use light mode' : 'Use dark mode'}
        </Btn>
      </div>
    </Modal>
  )
}
function Roles() {
  const { who, d, close, modal, switchTo } = useDesk()
  return (
    <Modal
      title="Switch workspace"
      sub="Follow this fictional shift as someone else."
      close={close}
      x="role-list"
      footer={
        <button className="link" onClick={() => modal('preview')}>
          <Icon name="RotateCcw" size={16} />
          Preview options
        </button>
      }
    >
      <div className="options">
        {roles.map((p) => {
          const current = who.id === p.id,
            active = d.members.find((m) => m.staffId === p.id)?.status === 'active'
          return (
            <button key={p.id}
              className={'choice ' + (current ? 'chosen' : '')}
              disabled={!active}
              onClick={() => (current ? close() : switchTo(p.id))}
              aria-label={'View as ' + p.name}
            >
              <Who id={p.id} sub={true} size={36} />
              {current ? (
                <Icon name="Check" size={18} />
              ) : active ? (
                <Icon name="ChevronRight" size={16} />
              ) : (
                <small>Suspended</small>
              )}
            </button>
          )
        })}
      </div>
    </Modal>
  )
}
export function Roster({ editable = false }) {
  const { d, act, notify } = useDesk()
  return (
    <div className="roster">
      {d.duty.map((row) => {
        const actor = person(row.staff)
        return (
          <div key={row.id} className="roster-row">
            <Who size={37} id={row.staff} sub={row.duty} />
            {editable && d.staff.filter((p) => p.role === actor.role).length > 1 ? (
              <div className="r">
                <select
                  aria-label={row.duty}
                  value={row.staff}
                  onChange={(e) => {
                    act('setDuty', row.id, e.currentTarget.value)
                    notify('Duty cover updated')
                  }}
                >
                  {d.staff
                    .filter((p) => p.role === actor.role)
                    .map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                </select>
                <small>{row.until}</small>
              </div>
            ) : (
              <small>{row.until}</small>
            )}
          </div>
        )
      })}
    </div>
  )
}
function TeamList() {
  const { d, close, modal } = useDesk()
  return (
    <Modal
      title="On duty"
      sub="Theatre 2 · Friday, 13 March"
      close={close}
      footer={
        <Btn icon="NotebookPen" onClick={() => modal('handover')}>
          Read handover
        </Btn>
      }
    >
      <Roster />
    </Modal>
  )
}
export function HandoverNote() {
  const { d, who, act, inspect, notify, close } = useDesk()
  const [text, change] = useState(d.handover),
    [edit, set] = useState(false)
  const hold = d.moves.filter((m) => m.state === 'unknown')
  const stale = d.handover.includes('M-2 (CB-021)') && !hold.some((m) => m.id === 'M-2')
  return (
    <>
      {edit ? (
        <Field label="Shift note">
          <textarea value={text} rows={5} onChange={(e) => change(e.currentTarget.value)} />
        </Field>
      ) : (
        <div className={'paper-note ' + (stale ? 'older' : '')}>
          <div className="row apart">
            <h3>For the next shift</h3>
            <Icon name="NotebookPen" size={19} />
          </div>
          <p>{d.handover}</p>
        </div>
      )}
      {stale && (
        <Notice tone="ready" title="Later update">
          CB-021 has a hospital outcome. This note predates that change.
        </Notice>
      )}
      {hold.map((m) => (
        <button key={m.id} className="slim-link" onClick={() => inspect('move', m.id)}>
          <Icon name="LockKeyhole" size={16} />
          {m.caseId} · Check missing reply
          <Icon name="ChevronRight" size={16} />
        </button>
      ))}
      {who.role === 'manager' &&
        (edit ? (
          <div className="two">
            <Btn
              onClick={() => {
                change(d.handover)
                set(false)
              }}
            >
              Cancel
            </Btn>
            <Btn
              kind="primary"
              disabled={!text.trim()}
              onClick={() => {
                act('setHandover', text.trim())
                set(false)
                close()
                notify('Shift note saved')
              }}
            >
              Save note
            </Btn>
          </div>
        ) : (
          <Btn icon="PencilLine" onClick={() => set(true)}>
            Edit note
          </Btn>
        ))}
    </>
  )
}
function Handover() {
  const { d, close, modal } = useDesk()
  return (
    <Modal
      title="Shift handover"
      sub="Theatre 2 · Friday, 13 March"
      close={close}
      footer={
        <div className="row apart fill">
          <Who id={d.duty[0].staff} sub="Duty coordinator" />
          <Arrow onClick={() => modal('team')}>On duty</Arrow>
        </div>
      }
    >
      <HandoverNote />
    </Modal>
  )
}
function Session({ id }) {
  const { d, who, act, go, close, notify } = useDesk()
  const i = d.sessions.findIndex((s) => s.id === id),
    s = tiles(d)[i]
  const ready = s.items.filter((t) => t.tone === 'ready').length
  const issues = d.exceptions.filter((e) => e.sessionId === id && e.state === 'open')
  const renew = () => {
    act('recheckSource', id)
    notify('List rechecked · no changes')
    close()
  }
  return (
    <Modal
      title={longDay(s.start)}
      sub={s.theatre + ' · ' + time(s.start) + '–' + time(s.end) + ' SAST'}
      close={close}
      footer={
        <>
          {['manager', 'clerk'].includes(who.role) && (
            <Btn icon="RefreshCw" onClick={renew}>
              Recheck list
            </Btn>
          )}
          <Btn kind="primary" after="ArrowRight" onClick={() => go('lists', { mode: 'Day', day: i })}>
            View day
          </Btn>
        </>
      }
    >
      <Who id={s.surgeonId} size={42} sub={true} />
      <div className="miniline">
        {s.items.map((t) => (
          <span key={t.start} title={t.label + ' · ' + time(t.start)} className={t.tone} style={{ flex: t.minutes }} />
        ))}
      </div>
      <Facts
        items={[
          ['List version', 'v' + s.version],
          ['Checked', dayTime(s.checkedAt)],
          ['Ready', ready + ' of ' + s.items.length + ' slots'],
          ['Need a check', s.items.filter((t) => t.tone === 'check').length],
          ['Held', s.items.filter((t) => t.tone === 'held' || t.tone === 'pending').length],
        ]}
      />
      {s.checkedAt < 0 && (
        <Notice tone="warn" title="Recheck the hospital list">
          This source has not been checked on this shift.
        </Notice>
      )}
      {!!issues.length && (
        <Notice tone="check" title="Import issues">
          {issues.length} unmatched {issues.length === 1 ? 'row' : 'rows'} excluded.
          {who.role === 'clerk' && (
            <div>
              <Arrow onClick={() => go('exceptions')}>Review rows</Arrow>
            </div>
          )}
        </Notice>
      )}
    </Modal>
  )
}
function Alerts() {
  const { who, d, close, inspect, modal } = useDesk()
  const openSession = (id) => modal('session', id)
  const list = []
  if (['booker', 'clerk', 'manager'].includes(who.role)) {
    for (const m of d.moves.filter((x) => x.state === 'unknown'))
      list.push([
        'LockKeyhole',
        m.caseId + ' · No hospital reply',
        'Both dates are held. Check with the booker.',
        () => inspect('move', m.id),
      ])
    if (who.role === 'booker')
      for (const m of d.moves.filter((x) => x.state === 'prepared'))
        list.push([
          'ArrowRightLeft',
          m.caseId + ' · Ready to record',
          dayTime(m.to.start),
          () => inspect('move', m.id),
        ])
  }
  if (['clerk', 'manager'].includes(who.role)) {
    for (const c of casesFor(d).filter((c) => c.contactHold))
      list.push([
        'PhoneOff',
        c.id + ' · Check phone number',
        'A wrong number was reported. Calls are on hold.',
        () => inspect('case', c.id),
      ])
    for (const s of d.sessions.filter((s) => s.checkedAt < 0))
      list.push([
        'RefreshCw',
        dayLabel(s.start) + ' · Recheck list',
        'The hospital list was last checked ' + dayTime(s.checkedAt) + '.',
        () => openSession(s.id),
      ])
    for (const k of visibleTasks(d).filter((t) => t.due < d.clock && t.ownerId !== who.id))
      list.push([
        'Clock3',
        k.title,
        'Overdue · ' + person(k.ownerId)?.name + ' · ' + due(k.due),
        () => inspect('task', k.id),
      ])
    for (const m of d.moves.filter((m) => ['submitted', 'prepared'].includes(m.state)))
      list.push([
        'ArrowRightLeft',
        m.caseId + ' · Waiting for hospital verification',
        person(m.bookerId).name + ' · ' + (d.clock - (m.submittedAt ?? m.acceptedAt)) + ' min',
        () => inspect('move', m.id),
      ])
  }
  if (who.role === 'finance')
    for (const r of d.register.filter((r) => r.finance === 'query'))
      list.push(['MessageSquare', r.episodeRef + ' · Finance query', r.note, () => inspect('entry', r.id)])
  if (who.role === 'admin')
    for (const r of d.members.filter((r) => r.status === 'invited'))
      list.push(['Mail', r.name + ' · Invitation pending', r.title, () => inspect('member', r.staffId)])
  if (who.role === 'manager')
    for (const t of d.overrides.filter((t) => t.state === 'open'))
      list.push(['Flag', 'Check priority · ' + t.chosen, t.opening, () => inspect('override', t.id)])
  for (const k of queue(d))
    list.push([k.icon, k.title, 'Due ' + due(k.due) + ' · ' + k.context, () => inspect(k.type, k.id)])
  return (
    <Modal title="Notifications" sub={who.name + ' · This shift'} close={close}>
      <div className="options">
        {list.map(([icon, title, sub, click]) => (
          <button key={title} className="choice" onClick={click}>
            <span className="sicon">
              <Icon name={icon} />
            </span>
            <span>
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            <Icon name="ChevronRight" size={16} />
          </button>
        ))}
        {!list.length && <Empty title="Nothing waiting">Your shift notifications will appear here.</Empty>}
      </div>
    </Modal>
  )
}
function Search() {
  const { d, who, go, inspect, close } = useDesk()
  const [q, setQ] = useState(''),
    [sel, choose] = useState(0),
    ref = useRef(null)
  const list = []
  function result(icon, title, sub, open, ...more) {
    if (!q.trim() || matches(q, title, sub, ...more)) list.push({ icon, title, sub, open })
  }
  const addressable = casesFor(d)
  if (!q.trim()) {
    for (const k of queue(d).slice(0, 3))
      result(k.icon, k.title, 'Due ' + due(k.due), () => inspect(k.type, k.id))
  } else {
    for (const c of addressable) {
      const m = underReview(d, c.id)
      result(
        m ? 'LockKeyhole' : 'ClipboardList',
        c.id + ' · ' + c.initials,
        m ? moveLabels[m.state] : c.slot ? dayTime(c.slot.start) : 'No booked date',
        () => (m ? inspect('move', m.id) : inspect('case', c.id)),
        c.id + c.initials,
        m?.id,
        m?.hospitalRef,
      )
    }
    for (const t of visibleTasks(d))
      result('CircleCheck', t.title, t.id + (t.caseId ? ' · ' + t.caseId : ''), () => inspect('task', t.id))
    if (who.role === 'admin')
      for (const r of d.members) result('UserRound', r.name, r.title, () => inspect('member', r.staffId))
    if (who.role === 'finance')
      for (const r of d.register)
        result(
          'ReceiptText',
          r.episodeRef || r.registerRef,
          r.caseId,
          () => inspect('entry', r.id),
          r.ledgerRef,
          r.registerRef,
        )
  }
  for (const k of groups[who.role].flat()) result(navItems[k][1], navItems[k][0], who.title, () => go(k))
  useEffect(() => {
    ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [sel, q])
  const onKey = (e) => {
    if (!list.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      list[sel].open()
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      choose((sel + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length)
    }
  }
  return (
    <Modal title="Search" x="search-dialog" close={close}>
      <div className="omnibox">
        <Icon name="Search" size={20} />
        <input
          data-autofocus
          role="combobox"
          type="text"
          inputMode="search"
          aria-autocomplete="list"
          autoComplete="off"
          aria-label="Search workspace"
          aria-expanded="true"
          aria-activedescendant={list[sel] ? 'hit-' + sel : undefined}
          aria-controls="search-list"
          value={q}
          onKeyDown={onKey}
          onChange={(e) => {
            setQ(e.currentTarget.value)
            choose(0)
          }}
          placeholder={addressable.length ? 'Case ID, initials or page' : 'Search this workspace'}
        />
        <Ib icon="X" label="Close search" onClick={close} />
      </div>
      <div className="results" ref={ref} role="listbox" aria-label="Results" id="search-list">
        <small>{q.trim() ? list.length + ' result' + (list.length === 1 ? '' : 's') : 'Quick access'}</small>
        {list.map(({ icon, title, sub, open }, i) => (
          <button
            role="option"
            key={title + i}
            aria-selected={sel === i}
            id={'hit-' + i}
            tabIndex={-1}
            className="choice"
            onClick={open}
            onMouseMove={() => choose(i)}
          >
            <span className="sicon">
              <Icon name={icon} />
            </span>
            <span>
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            {sel === i && <Icon name="CornerDownLeft" size={16} />}
          </button>
        ))}
        {!list.length && (
          <Empty title="No matches" icon="Search">
            Try a different reference or page name.
          </Empty>
        )}
      </div>
    </Modal>
  )
}
const popups = {
  roles: Roles,
  preview: Preview,
  team: TeamList,
  alerts: Alerts,
  handover: Handover,
  session: Session,
  search: Search,
}
export function Popups(props) {
  const View = popups[props.kind]
  return <View {...props} />
}
