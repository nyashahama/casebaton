// The CaseBaton desk: one screen for the shift. The calendar shows where a change would happen,
// the work column shows who acts next, and details open beside the calendar or in a dialog.
// Shared links can also select a particular record or theatre list.
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { Icon, Ib, Btn, Desk, useDesk, canFocus, Mark, Avatar, Who, Modal } from './ui.jsx'
import { Calendar } from './calendar.jsx'
import { MyWork } from './next.jsx'
import { Detail, Popups } from './detail.jsx'
import { Page } from './pages.jsx'
import { start, play, person, me } from './model.js'
import { navItems, groups, homes, roles, counts, navFor, pathFor, linkedRecord } from './structure.js'
import { time, dayLabel, longDay } from '../data/time'
import { staff, FACILITY } from '../data/seed'
import { useStore } from '../data/store'
import { preference, remember } from '../data/preferences'
import { navigate, replaceAddress, replaceSearch, useSearch } from '../router'
import { useRoute } from '../roles'
function useWidth(query) {
  const mq = matchMedia(query)
  const [ok, set] = useState(mq.matches)
  useEffect(() => {
    const change = () => set(mq.matches)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [query])
  return ok
}
function Side({ compact = false }) {
  const { who, d, nav, go, slim, modal, collapsed } = useDesk()
  const n = counts(d),
    min = !compact && (collapsed || slim)
  return (
    <div className={'left ' + (min ? 'mini' : '')}>
      {!compact && (
        <button className="signature" aria-label="CaseBaton home" onClick={() => go(homes[who.role])}>
          <span className="logo" />
        </button>
      )}
      <nav aria-label="Workspace">
        {groups[who.role].map((group, i) => (
          <section key={i}>
            <span className="navsection">{i === 0 ? 'My shift' : 'Theatre 2'}</span>
            {group.map((k) => (
              <button
                key={k}
                aria-label={navItems[k][0]}
                title={min ? navItems[k][0] : undefined}
                aria-current={k === nav ? 'page' : undefined}
                onClick={() => go(k)}
                className="navitem"
              >
                <Icon name={navItems[k][1]} size={18.5} stroke={k === nav ? 2.15 : 1.8} />
                <span>{navItems[k][0]}</span>
                {n[k] > 0 ? <span className="navcount">{n[k]}</span> : k === nav && <Mark />}
              </button>
            ))}
          </section>
        ))}
      </nav>
      <div className="spacer" />
      <button
        className="preview-link"
        onClick={() => modal('preview')}
        aria-label="Preview options"
        title="Preview options"
      >
        <Icon name="RotateCcw" size={16} />
        <span>Fictional shift</span>
      </button>
      <button
        className="user"
        onClick={() => modal('roles')}
        aria-label="Switch workspace"
        title="Switch workspace"
      >
        <Who id={who.id} size={38} sub={who.title} />
        <Icon name="ChevronsUpDown" size={17} />
      </button>
    </div>
  )
}
function Top() {
  const { d, who, slim, collapsed, setCollapsed, medium, night, setNight, modal, seen, setSeen } = useDesk()
  const facility = d.FACILITY
  const stale = ['clerk', 'manager'].includes(who.role) && d.sessions.find((x) => x.checkedAt < 0)
  return (
    <header className="top">
      <Ib
        icon={slim ? 'Menu' : 'PanelLeft'}
        label={slim ? 'Menu' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        onClick={() => (slim ? modal('nav') : setCollapsed(!collapsed))}
        size={19}
      />
      <i className="sep" />
      <div className="hospital">
        <Icon name="Hospital" size={19} />
        <span>{facility}</span>
      </div>
      {stale && (
        <button
          className="recheck"
          aria-label={'Recheck ' + longDay(stale.start).split(' ')[0] + ' list'}
          onClick={() => modal('session', stale.id)}
        >
          <Icon name="RefreshCw" size={14} />
          Recheck {dayLabel(stale.start).slice(0, 6)}
        </button>
      )}
      <span className="logo compact-logo" role="img" aria-label="CaseBaton" />
      <div className="spacer" />
      <button className="lookup" onClick={() => modal('search')} aria-label="Search">
        <Icon name="Search" size={17} />
        <span>
          {['clerk', 'manager', 'booker', 'surgeon', 'practice'].includes(who.role)
            ? 'Find a case'
            : 'Search workspace'}
        </span>
        <kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <i className="sep" />
      <time>
        {time(d.clock)} <span>SAST</span>
      </time>
      <button
        className="ib bell"
        aria-label="Notifications"
        title="Notifications"
        onClick={() => {
          modal('alerts')
          setSeen(true)
        }}
      >
        <Icon name="Bell" size={19} />
        {!seen && <i />}
      </button>
      <Ib
        icon={night ? 'Sun' : 'Moon'}
        x="theme"
        label={night ? 'Light mode' : 'Dark mode'}
        size={19}
        onClick={() => setNight(!night)}
      />
      {medium && (
        <button aria-label="Switch workspace" className="avatarbtn" onClick={() => modal('roles')}>
          <Avatar id={who.id} size={31} />
        </button>
      )}
    </header>
  )
}
export function Team() {
  const { modal, d } = useDesk()
  return (
    <div className="shift-controls">
      <button className="team" aria-label="On duty" onClick={() => modal('team')}>
        <span className="pile">
          {[...new Set([d.duty[2].staff, d.duty[1].staff, 'lerato', d.duty[0].staff])].map((id) => (
            <Avatar key={id} id={id} size={32} marker={id === d.duty[0].staff} />
          ))}
        </span>
        <span>On duty</span>
        <Icon name="ChevronDown" size={14} />
      </button>
      <Btn icon="NotebookPen" x="handover-btn" aria-label="Handover" onClick={() => modal('handover')}>
        Handover
      </Btn>
    </div>
  )
}
function HomeTop() {
  const { d, who, nav } = useDesk()
  const today = nav === 'today'
  return (
    <div className="greeting">
      <div>
        {today ? (
          <h1>
            Good afternoon, <em>{who.name.split(' ')[0]}.</em>
          </h1>
        ) : (
          <h1>Theatre lists</h1>
        )}
        <p>
          {today ? 'Friday, 13 March 2026' : 'Kestrel Park Day Hospital · March 2026'}
          <span className="mobile-clock"> · {time(d.clock)} SAST</span>
        </p>
      </div>
      {['clerk', 'manager'].includes(who.role) && <Team />}
    </div>
  )
}
function Main() {
  const { nav, who, stack, medium, expanded, close, overlay, clear, cal } = useDesk()
  const board = ['today', 'lists'].includes(nav)
  const detail = stack.at(-1)
  const separate = medium || !board || expanded || cal.mode === 'Week'
  const content = detail && <Detail key={detail.kind + detail.id} panel={detail} />
  const panel = useRef(null)
  useLayoutEffect(() => {
    if (detail && !separate) {
      panel.current?.scrollTo(0, 0)
      if (canFocus()) panel.current?.focus({ preventScroll: true })
    }
  }, [detail, separate])
  return (
    <>
      {board ? (
        <main className={'main ' + (expanded ? 'expanded' : '')} id="main">
          {!expanded && <HomeTop />}
          <section
            className={'desk ' + ((nav === 'lists' && !detail) || expanded || cal.mode === 'Week' ? 'full' : '')}
          >
            <Calendar full={nav === 'lists' || expanded || cal.mode === 'Week'} />
            {!separate && detail ? (
              <aside className="details" aria-label="Selected record" tabIndex={-1} ref={panel}>
                {content}
              </aside>
            ) : nav === 'today' && !expanded && cal.mode !== 'Week' ? (
              <MyWork />
            ) : null}
          </section>
        </main>
      ) : (
        <main id="main" className="main section-page">
          <Page key={nav + who.id} />
        </main>
      )}
      {separate && detail && (
        <Modal title="Details" close={clear} x="detail-dialog">
          {content}
        </Modal>
      )}
      {overlay &&
        (overlay.kind === 'nav' ? (
          <Modal title="CaseBaton" x="mobile-nav" close={close}>
            <Side compact />
          </Modal>
        ) : (
          <Popups key={overlay.kind} {...overlay} />
        ))}
    </>
  )
}
export function DeskApp() {
  const store = useStore()
  const { role, rest } = useRoute()
  const staffId = roles.find((p) => p.role === role)?.id
  const allowed = store.state.members.some((m) => m.staffId === staffId && m.status === 'active')
  const signedIn = allowed && store.state.meId === staffId
  // Recreate transient panels for a browser history entry, while preserving the
  // tab's shift and normal in-app handovers between roles.
  const [visit, setVisit] = useState(0)
  useEffect(() => {
    const restore = () => setVisit((n) => n + 1)
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  useEffect(() => {
    if (!role) replaceAddress('/clerk')
    else if (!allowed) replaceAddress('/' + store.me.role)
    else if (!signedIn) store.act.signIn(staffId)
  }, [role, signedIn, allowed, staffId])
  return signedIn ? <Workspace key={visit} role={role} page={rest[0]} record={rest[1]} /> : null
}
function Workspace({ role, page, record }) {
  const store = useStore()
  const d = { ...store.state, staff, FACILITY }
  const search = useSearch()
  const section = navFor(role, page)
  const [stack, setStack] = useState(() => {
    const link = linkedRecord(d, page, record)
    return link ? [link] : []
  })
  // Show both dates when someone opens the website's reserve-list link.
  // Closing the record still returns to the list of all openings.
  const nav = record && section === 'openings' && stack.length ? 'today' : section
  useEffect(() => {
    if (record && !linkedRecord(d, page, record)) replaceAddress(pathFor(role, section))
  }, [record, page, role, section])
  const [overlay, setOverlay] = useState(null)
  const [collapsed, setCollapsed] = useState(false)
  const [night, choose] = useState(() => preference('casebaton.theme') === 'dark')
  const setNight = (dark) => {
    remember('casebaton.theme', dark ? 'dark' : 'day')
    choose(dark)
  }
  const [seen, setSeen] = useState(false)
  const [expanded, setExpand] = useState(false)
  const [cal, selectCalendar] = useState(() => {
    const day = d.sessions.findIndex((s) => s.id === search.get('session'))
    if (nav === 'lists' && day >= 0) return { mode: 'Day', day }
    return { mode: nav === 'lists' ? 'Week' : '3 days', day: 0 }
  })
  const setCal = (next) => {
    selectCalendar(next)
    if (nav !== 'lists') return
    if (['Day', 'Agenda'].includes(next.mode)) search.set('session', d.sessions[next.day].id)
    else search.delete('session')
    replaceSearch(search)
  }
  const small = useWidth('(max-width: 720px)'),
    medium = useWidth('(max-width: 1019px)'),
    slim = useWidth('(max-width: 1209px)')
  const [note, setNote] = useState(null)
  const timer = useRef(null)
  const notify = (text, extra) => {
    setNote({ text, extra })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setNote(null), 4100)
  }
  const who = me(d)
  const origin = useRef(null),
    launcher = useRef(null)
  const close = () => setOverlay(null)
  useLayoutEffect(() => {
    if (stack.length || !origin.current) return
    const { el, selector } = origin.current
    origin.current = null
    const target = el?.isConnected ? el : selector ? document.querySelector(selector) : null
    if (target && !overlay) target.focus({ preventScroll: true })
  }, [stack, overlay])
  const clear = () => {
    setStack([])
    if (record) replaceAddress(pathFor(role, section))
  }
  const back = () => stack.length > 1 ? setStack((a) => a.slice(0, -1)) : clear()
  const modal = (kind, id, opts = {}) => {
    if (!overlay) launcher.current = document.activeElement
    setOverlay({ kind, id, ...opts })
  }
  const inspect = (kind, id, opts = {}) => {
    if (!stack.length) {
      const el = overlay ? launcher.current : document.activeElement
      const selector = el?.closest('.priority')
        ? '.priority button'
        : el?.closest('.holdnote')
          ? '.holdnote'
          : el?.closest('.next-row')
            ? '[data-next="' + el.closest('.next-row').dataset.next + '"]'
            : null
      origin.current = { el, selector }
    }
    close()
    setStack([{ kind, id, ...opts }])
  }
  const push = (kind, id, opts = {}) => setStack((a) => [...a, { kind, id, ...opts }])
  const depart = () => {
    origin.current = null
    close()
    setStack([])
    setExpand(false)
    setNote(null)
    window.scrollTo(0, 0)
  }
  const go = (k, opts = {}, as = who.role) => {
    depart()
    const query = k === 'lists' && opts.mode === 'Day' ? '?session=' + d.sessions[opts.day].id : ''
    navigate(pathFor(as, k) + query)
    if (k === 'lists' || k === 'today') selectCalendar({ mode: k === 'lists' ? 'Week' : '3 days', day: 0, ...opts })
  }
  function act(action, ...args) {
    const { staff: _, FACILITY: __, ...next } = play(d, action, ...args)
    store.commit(next)
    return next
  }
  // Hand the shift to a colleague: open their workspace, with the same record if one is given.
  function switchTo(id, page, info) {
    const target = person(id)
    if (d.members.find((m) => m.staffId === id)?.status !== 'active') return
    store.act.signIn(id)
    go(page || homes[target.role], {}, target.role)
    if (info) setStack([info])
    setSeen(false)
  }
  function reset() {
    go('today', {}, 'clerk')
    store.commit(start())
    setSeen(false)
    setCollapsed(false)
    notify('Friday’s example restored')
  }
  const expand = () => {
    setExpand(!expanded)
    clear()
    window.scrollTo(0, 0)
  }
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!overlay) modal('search')
      } else if (e.key === 'Escape' && !overlay && !document.querySelector('dialog[open]')) {
        if (stack.length) back()
        else if (expanded) setExpand(false)
        else setNote(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stack, overlay, expanded])
  useEffect(() => {
    document.title = navItems[nav][0] + ' · ' + who.title + ' · CaseBaton'
  }, [who, nav])
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = night ? 'dark' : 'day'
  }, [night])
  const ctx = {
    d,
    who,
    act,
    go,
    nav,
    notify,
    reset,
    modal,
    close,
    overlay,
    inspect,
    push,
    back,
    clear,
    stack,
    switchTo,
    small,
    medium,
    slim,
    collapsed,
    setCollapsed,
    cal,
    setCal,
    expanded,
    expand,
    night,
    setNight,
    seen,
    setSeen,
  }
  return (
    <Desk.Provider value={ctx}>
      <div className={'app' + (collapsed ? ' collapsed' : '') + (expanded ? ' focused' : '')}>
        <a href="#main" className="skip">
          Skip to workspace
        </a>
        {!medium && !expanded && <Side />}
        <div className="right">
          {!expanded && <Top />}
          <Main />
        </div>
        {note && (
          <div role="status" className="toast">
            <Icon name="CheckCheck" size={18} />
            <span>{note.text}</span>
            {note.extra}
            <Ib icon="X" label="Dismiss" size={15} onClick={() => setNote(null)} />
          </div>
        )}
      </div>
    </Desk.Provider>
  )
}
