// The desk's shell around the live workspace, as in the demo (app.jsx): sidebar, header, search
// and the Switch workspace dialog, for the signed-in person, their workspaces and grants. The pages inside are still the earlier live pages
// (src/App.tsx). They render in a `.legacy` element, which keeps their stylesheets and the
// desk's apart (workspace/css-regions.js), until each page moves to a desk screen.
import { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon, Ib, Modal, Empty, matches } from './ui.jsx'
import { navItems, homes } from './structure.js'
import { useStore } from '../data/store'
import { Link, navigate, originPath } from '../router'
import { roles, useRoute, canOpenCase } from '../roles'
import { ListSearch } from '../ui/ListSearch'
import { useAppearance } from '../shell/Appearance'
import { needsRecheck, visibleSessions } from '../data/session-status'
import { pendingChange } from '../data/operations'
import { count, dayLabel, dayTime, longDay, time } from '../data/time'

// The desk page each live address shows, for its name and glyph.
const deskPages = {
  '/worklist': 'work',
  '/openings': 'openings',
  '/moves': 'moves',
  '/calls': 'calls',
  '/lists': 'lists',
  '/exceptions': 'exceptions',
  '/reserve': 'reserve',
  '/reviews': 'reviews',
  '/releases': 'releases',
  '/duty': 'duty',
  '/reports': 'reports',
  '/history': 'completed',
  '/patients': 'patients',
  '/done': 'resolved',
  '/schedule': 'schedule',
  '/slots': 'slots',
  '/audit': 'audit',
  '/connectors': 'connectors',
}
// Live pages the desk design does not have yet.
const livePages = { '/register': 'ClipboardCheck', '/recovery': 'ShieldCheck' }

// A page takes the desk's name and glyph, or its live name where the desk has no such page.
function page(role, item) {
  const desk = navItems[item.to ? deskPages[item.to] : homes[role]]
  return desk ? { name: desk[0], glyph: desk[1] } : { name: item.label, glyph: livePages[item.to] || 'Inbox' }
}

const zoneName = (zone) => (zone === 'Africa/Johannesburg' ? 'SAST' : zone)

function useWidth(query) {
  const [ok, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const change = () => set(mq.matches)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [query])
  return ok
}

function Initials({ initials, size }) {
  return (
    <span aria-hidden="true" className="av initials" style={{ '--sz': size + 'px' }}>
      {initials}
    </span>
  )
}

// Lets a desk page expand its calendar over the sidebar and header, as the demo does.
export const LiveFrame = createContext({ expanded: false, setExpanded: (_) => {} })

// `desk` marks a page already moved to a desk screen; the others still render in `.legacy`.
export function LiveShell({ role, desk = false, children }) {
  const { state, api } = useStore()
  const { rest } = useRoute()
  const appearance = useAppearance()
  const capabilities = api?.session.capabilities
  // Pages the account's grants cannot open are left out.
  const nav = roles[role].nav.filter((n) => !capabilities || !n.needs || n.needs.some((c) => capabilities.includes(c)))
  // A record keeps the page it was opened from marked.
  const detail = rest[0] === 'cases' || rest[0] === 'tasks' || (role === 'booker' && rest[0] === 'moves')
  const previous = detail ? originPath() : undefined
  const here = detail
    ? nav.find((n) => n.to && (previous === `/${role}${n.to}` || previous?.startsWith(`/${role}${n.to}/`)))?.to ?? ''
    : rest[0] ? '/' + rest[0] : ''
  const medium = useWidth('(max-width: 1019px)')
  const slim = useWidth('(max-width: 1209px)')
  const [collapsed, setCollapsed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => setExpanded(false), [role, here])
  // One dialog at a time: the menu drawer ('nav'), 'search' or 'roles'.
  const [overlay, setOverlay] = useState(null)
  const close = () => setOverlay(null)
  useEffect(close, [role, here])
  useEffect(() => {
    if (!medium && overlay === 'nav') close()
  }, [medium])
  // The desk's palette follows the same appearance as the earlier pages: dark unless chosen light.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = appearance.light ? 'day' : 'dark'
    return () => {
      document.documentElement.dataset.theme = 'dark'
    }
  }, [appearance.light])
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      if (!document.querySelector('dialog[open]')) setOverlay('search')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const side = (compact) => (
    <Side role={role} nav={nav} here={here} mini={!compact && (collapsed || slim)} compact={compact}
      onRoles={() => setOverlay('roles')} />
  )
  return (
    <LiveFrame.Provider value={{ expanded, setExpanded }}>
    <div className={'app live' + (collapsed ? ' collapsed' : '') + (expanded ? ' focused' : '')}>
      <a href="#main" className="skip">Skip to workspace</a>
      {!medium && !expanded && side(false)}
      <div className="right">
        {!expanded && <header className="top">
          <Ib icon={slim ? 'Menu' : 'PanelLeft'} size={19}
            label={slim ? 'Menu' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => (slim ? setOverlay('nav') : setCollapsed(!collapsed))} />
          <i className="sep" />
          <div className="hospital">
            <Icon name="Hospital" size={19} />
            <span>{api ? `Facility ${api.session.facilityId}` : roles[role].label}</span>
          </div>
          <Recheck role={role} />
          <span className="logo compact-logo" role="img" aria-label="CaseBaton" />
          <div className="spacer" />
          <button className="lookup" onClick={() => setOverlay('search')} aria-label="Search">
            <Icon name="Search" size={17} />
            <span>{searchesCases(role, api) ? 'Find a case' : 'Search workspace'}</span>
            <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <i className="sep" />
          {state.meId && (
            <time aria-label="Current time" title={api?.session.timeZone}>
              {time(state.clock)} <span>{zoneName(api?.session.timeZone ?? 'Africa/Johannesburg')}</span>
            </time>
          )}
          <Ib icon={appearance.light ? 'Moon' : 'Sun'} x="theme" label={appearance.light ? 'Dark mode' : 'Light mode'}
            size={19} onClick={appearance.toggle} />
          {medium && <AvatarButton onClick={() => setOverlay('roles')} />}
        </header>}
        {desk ? (
          <main id="main" tabIndex={-1} className={'main live-main ' + (expanded ? 'expanded' : '')}>
            {children}
          </main>
        ) : (
          // The earlier pages bring their own page layout (.main in workspace.css).
          <main id="main" tabIndex={-1} className="live-main">
            <div className="legacy">
              <div className="main">
                <ListSearch key={here}>{children}</ListSearch>
              </div>
            </div>
          </main>
        )}
      </div>
      {overlay === 'nav' && (
        <Modal title="CaseBaton" x="mobile-nav" close={close}>
          {side(true)}
        </Modal>
      )}
      {overlay === 'search' && <Search role={role} nav={nav} close={close} />}
      {overlay === 'roles' && <Workspaces role={role} appearance={appearance} close={close} />}
    </div>
    </LiveFrame.Provider>
  )
}

function Side({ role, nav, here, mini, compact, onRoles }) {
  const { state, me } = useStore()
  const sections = [nav.filter((n) => n.group !== 'more'), nav.filter((n) => n.group === 'more')].filter((s) => s.length)
  return (
    <div className={'left ' + (mini ? 'mini' : '')}>
      {!compact && (
        <Link to={`/${role}`} className="signature" aria-label="CaseBaton home">
          <span className="logo" />
        </Link>
      )}
      <nav aria-label="Workspace">
        {sections.map((items, i) => (
          <section key={i}>
            <span className="navsection">{i === 0 ? 'My shift' : theatreName(state.sessions)}</span>
            {items.map((n) => {
              const { name, glyph } = page(role, n)
              const current = here === n.to
              const waiting = n.count?.(state, me)
              return (
                <Link key={n.to} to={`/${role}${n.to}`} className="navitem" title={mini ? name : undefined}
                  aria-current={current ? 'page' : undefined}>
                  <Icon name={glyph} size={18.5} stroke={current ? 2.15 : 1.8} />
                  <span>{name}</span>
                  {waiting > 0 ? <span className="navcount">{waiting}</span> : current && <i aria-hidden="true" className="baton" />}
                </Link>
              )
            })}
          </section>
        ))}
      </nav>
      <div className="spacer" />
      {!compact && (
        <button className="user" onClick={onRoles} aria-label="Switch workspace" title="Switch workspace">
          <Who size={38} sub={roles[role].label} />
          <Icon name="ChevronsUpDown" size={17} />
        </button>
      )}
    </div>
  )
}

// The demo names the one theatre its lists belong to. A facility with several says so.
function theatreName(sessions) {
  const theatres = [...new Set(sessions.map((s) => s.theatre))]
  return theatres.length === 1 ? theatres[0] : 'Theatres'
}

// The signed-in person, as the demo's Who: initials in place of a portrait.
function Who({ size, sub, title = undefined }) {
  const { me } = useStore()
  return (
    <span className="who">
      <Initials initials={me.initials} size={size} />
      <span>
        <strong>{title ?? me.name}</strong>
        <small>{sub}</small>
      </span>
    </span>
  )
}

function AvatarButton({ onClick }) {
  const { me } = useStore()
  return (
    <button aria-label="Switch workspace" className="avatarbtn" onClick={onClick}>
      <Initials initials={me.initials} size={31} />
    </button>
  )
}

// The demo's Switch workspace dialog, for the workspaces this account's grants open. Appearance
// and sign-out sit in its footer, where the demo keeps its preview options.
function Workspaces({ role, appearance, close }) {
  const { me, live } = useStore()
  const workspaces = live?.session?.roles ?? [role]
  return (
    <Modal title="Switch workspace" sub={'Signed in as ' + me.name.replace(/\.$/, '') + '.'} close={close} x="role-list"
      footer={<>
        <button className="link" onClick={appearance.toggle}>
          <Icon name={appearance.light ? 'Moon' : 'Sun'} size={16} />
          {appearance.light ? 'Dark mode' : 'Light mode'}
        </button>
        <span className="spacer" />
        <button className="link" onClick={() => {
          close()
          void live?.signOut()
        }}>
          <Icon name="LogOut" size={16} />
          Sign out
        </button>
      </>}>
      <div className="options">
        {workspaces.map((r) => {
          const current = r === role
          return (
            <button key={r} className={'choice ' + (current ? 'chosen' : '')} aria-label={'Open ' + roles[r].label}
              aria-current={current || undefined}
              onClick={() => {
                close()
                if (!current) navigate(`/${r}`)
              }}>
              <Who size={36} title={roles[r].label} sub={me.name} />
              <Icon name={current ? 'Check' : 'ChevronRight'} size={current ? 18 : 16} />
            </button>
          )
        })}
      </div>
    </Modal>
  )
}

// Lists not checked against the hospital system recently enough to offer from.
function Recheck({ role }) {
  const { state, me, api } = useStore()
  if (!roles[role].nav.some((n) => n.to === '/lists')) return null
  const stale = visibleSessions(state.sessions, role, me.id, !!api).filter((s) => needsRecheck(s, state.clock))
  if (!stale.length) return null
  const oldest = stale.reduce((a, b) => (b.checkedAt < a.checkedAt ? b : a))
  return (
    <Link className="recheck" to={`/${role}/lists?session=${oldest.id}`}
      aria-label={`${count(stale.length, 'list')} ${stale.length === 1 ? 'needs' : 'need'} rechecking, oldest ${longDay(oldest.start)}`}>
      <Icon name="RefreshCw" size={14} />
      Recheck {stale.length === 1 ? dayLabel(oldest.start).slice(0, 6) : count(stale.length, 'list')}
    </Link>
  )
}

const searchesCases = (role, api) =>
  !['pharmacy', 'finance', 'admin'].includes(role) && (!api || api.session.capabilities.includes('view_case'))

// The demo's search dialog: cases within the person's access by reference, then pages.
function Search({ role, nav, close }) {
  const { state, me, api } = useStore()
  const [q, setQ] = useState('')
  const [sel, choose] = useState(0)
  const ref = useRef(null)
  const query = q.trim()
  const open = (to) => {
    close()
    navigate(to, true)
  }
  const list = []
  if (query && searchesCases(role, api)) {
    // Live cases are found by their reference alone; patient details are not searched.
    for (const c of Object.values(state.cases)) {
      if (!canOpenCase(role, me.id, c) || !matches(query, c.label ?? (api ? '' : c.id + c.initials))) continue
      const held = c.contactHold || pendingChange(state, c.id)
      list.push({
        icon: held ? 'LockKeyhole' : 'ClipboardList',
        title: [c.label ?? c.id, c.initials].filter(Boolean).join(' · '),
        sub: held ? 'Contact on hold' : c.slot ? dayTime(c.slot.start) : 'No booked date',
        open: () => open(`/${role}/cases/${c.id}`),
      })
    }
  }
  for (const n of nav) {
    const { name, glyph } = page(role, n)
    if (!query || matches(query, name)) list.push({ icon: glyph, title: name, sub: roles[role].label, open: () => open(`/${role}${n.to}`) })
  }
  useEffect(() => {
    ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [sel, q])
  const onKey = (e) => {
    if (!list.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      list[Math.min(sel, list.length - 1)].open()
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
        <input data-autofocus role="combobox" type="text" inputMode="search" aria-autocomplete="list" autoComplete="off"
          spellCheck={false} aria-label="Search workspace" aria-expanded="true"
          aria-activedescendant={list[sel] ? 'hit-' + sel : undefined} aria-controls="search-list"
          value={q} onKeyDown={onKey}
          onChange={(e) => {
            setQ(e.currentTarget.value)
            choose(0)
          }}
          placeholder={searchesCases(role, api) ? 'Case reference or page' : 'Search this workspace'} />
        <Ib icon="X" label="Close search" onClick={close} />
      </div>
      <div className="results" ref={ref} role="listbox" aria-label="Results" id="search-list">
        <small>{query ? count(list.length, 'result') : 'Quick access'}</small>
        {list.map(({ icon, title, sub, open }, i) => (
          <button role="option" key={title + i} aria-selected={sel === i} id={'hit-' + i} tabIndex={-1}
            className="choice" onClick={open} onMouseMove={() => choose(i)}>
            <span className="sicon"><Icon name={icon} /></span>
            <span>
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            {sel === i && <Icon name="CornerDownLeft" size={16} />}
          </button>
        ))}
        {!list.length && (
          <Empty title="No matches" icon="Search">
            {searchesCases(role, api) ? 'No case or page within your access matches.' : 'Try a different page name.'}
          </Empty>
        )}
      </div>
    </Modal>
  )
}
