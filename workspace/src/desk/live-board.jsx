// Today and Theatre lists share the desk calendar. The directory and the scoped
// opening queue are the only sources for a signed-in user's calendar.
import { useContext, useEffect, useState } from 'react'
import { Desk, Icon, Btn, Modal, Facts, Notice, Empty } from './ui.jsx'
import { Calendar } from './calendar.jsx'
import { calendarLists } from '../data/live-calendar'
import { localMinute } from '../data/live'
import { LiveFrame } from './live-shell.jsx'
import { LiveWork, LiveHandover, Checked, useHandover } from './live-work.jsx'
import { useStore } from '../data/store'
import { Link, navigate, replaceAddress, useSearch } from '../router'
import { needsRecheck } from '../data/session-status'
import { calendarDay, dayTime, defaultSession, longDay, time } from '../data/time'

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

export function LiveBoard({ role, page }) {
  const today = page === 'today'
  const { state, me, api } = useStore()
  const { expanded, setExpanded } = useContext(LiveFrame)
  const linked = useSearch().get('session')
  const sessions = calendarLists(state.sessions, state, (iso) => localMinute(iso, api.session.timeZone))
  const zone = zoneName(api.session.timeZone)
  const small = useWidth('(max-width: 720px)')
  const indexOf = (id) => sessions.findIndex((s) => s.id === id)
  const upcoming = Math.max(0, sessions.indexOf(defaultSession(sessions, state.clock)))
  const [selection, select] = useState(() => ({ mode: today ? '3 days' : 'Week', id: linked }))
  const cal = { mode: selection.mode, day: indexOf(selection.id) < 0 ? upcoming : indexOf(selection.id) }
  const setCal = ({ mode, day }) => select({ mode, id: sessions[day]?.id })
  const [open, setOpen] = useState(() => (indexOf(linked) >= 0 ? linked : null))
  // A link to one list (from an import receipt or Today) opens it, also when already on this page.
  useEffect(() => {
    setOpen(linked)
    if (linked) select((c) => ({ ...c, id: linked }))
  }, [linked])
  const [handover, showHandover] = useState(false)
  const readHandover = useHandover()
  const close = () => {
    setOpen(null)
    if (linked) replaceAddress(`/${role}/lists`)
  }
  const ctx = {
    d: state,
    lists: sessions,
    small,
    cal,
    setCal,
    stack: [],
    zone,
    late: (s) => !s.openingOnly && needsRecheck(s, state.clock),
    expanded,
    expand: () => {
      setExpanded(!expanded)
      window.scrollTo(0, 0)
    },
    inspect: (kind, id) => {
      if (kind === 'case') navigate(`/${role}/cases/${id}`, true)
      if (kind === 'opening' && role === 'clerk') navigate('/clerk/openings/' + id, true)
    },
    modal: (kind, id) => {
      if (kind === 'session') setOpen(id)
    },
  }
  const intake = (role === 'clerk' || role === 'booker') && api?.session.capabilities.some((c) =>
    c.startsWith('register_intake') || c === 'register_booking_identity' || c === 'record_waiting_observation')
  const upload = role === 'clerk' && api?.session.canImport
  const month = calendarDay(sessions[cal.day]?.start ?? state.clock)
  return (
    <Desk.Provider value={ctx}>
      {!expanded && (today ? (
        <div className="greeting">
          <div>
            <h1>
              Good {greeting(state.clock)}, <em>{me.name.split(' ')[0]}.</em>
            </h1>
            <p>
              {longDate(state.clock)} · <Checked />
              <span className="mobile-clock"> {zone}</span>
            </p>
          </div>
          <div className="shift-controls">
            <RefreshWork />
            {readHandover && (
              <Btn icon="NotebookPen" x="handover-btn" aria-label="Handover" onClick={() => showHandover(true)}>
                Handover
              </Btn>
            )}
          </div>
        </div>
      ) : (
        <div className="greeting">
          <div>
            <h1>Theatre lists</h1>
            <p>
              Facility {api?.session.facilityId} · {month.longMonth} {month.year}
              <span className="mobile-clock"> · {time(state.clock)} {zone}</span>
            </p>
          </div>
          {(intake || upload) && (
            <div className="shift-controls lists-actions">
              {intake && (
                <Link className="btn" to={`/${role}/lists/intake`} aria-label="Register from hospital record">
                  <Icon name="CirclePlus" size={17} />
                  Register a case
                </Link>
              )}
              {upload && (
                <Link className="btn primary" to="/clerk/lists/import" rememberOrigin>
                  <Icon name="Import" size={17} />
                  Import a list
                </Link>
              )}
            </div>
          )}
        </div>
      ))}
      {today ? (
        <section className={'desk ' + (expanded || cal.mode === 'Week' ? 'full' : '')}>
          {sessions.length ? <Calendar full={expanded || cal.mode === 'Week'} /> : <NoLists linked={linked} />}
          {!expanded && cal.mode !== 'Week' && <LiveWork role={role} readHandover={readHandover && (() => showHandover(true))} />}
        </section>
      ) : sessions.length ? (
        <section className="desk full">
          <Calendar full />
        </section>
      ) : (
        <NoLists linked={linked} />
      )}
      {handover && <LiveHandover close={() => showHandover(false)} />}
      {open && indexOf(open) >= 0 && (
        <ListDetails role={role} s={sessions[indexOf(open)]} zone={zone} close={close}
          day={() => {
            setCal({ mode: 'Day', day: indexOf(open) })
            close()
          }} />
      )}
    </Desk.Provider>
  )
}

const NoLists = ({ linked }) => (
  <Empty title={linked ? 'This list is no longer visible' : 'No visible bookings'} icon="CalendarDays">
    {linked ? 'It may have been withdrawn, or moved outside your access.' : 'Lists appear here once one is imported.'}
  </Empty>
)
const greeting = (clock) => {
  const hour = Math.floor((((clock % 1440) + 1440) % 1440) / 60)
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
}
const longDate = (clock) => {
  const day = calendarDay(clock)
  return `${day.longWeekday}, ${day.date} ${day.longMonth} ${day.year}`
}
function RefreshWork() {
  const { api, live } = useStore()
  return (
    <Btn icon="RefreshCw" x="handover-btn" aria-label="Refresh work" disabled={live?.refreshing} onClick={api.refresh}>
      {live?.refreshing ? 'Refreshing…' : 'Refresh work'}
    </Btn>
  )
}

function ListDetails({ role, s, zone, close, day }) {
  const { api, state } = useStore()
  const count = (tone) => s.items.filter((t) => tone.includes(t.tone)).length
  const stale = !s.openingOnly && needsRecheck(s, state.clock)
  return (
    <Modal title={longDay(s.start)} sub={s.theatre + ' · ' + time(s.start) + '–' + time(s.end) + ' ' + zone} close={close}
      footer={<>
        {role === 'clerk' && api?.session.canImport && (
          <Btn icon="RefreshCw" onClick={() => {
            close()
            navigate('/clerk/lists/import')
          }}>
            Recheck list
          </Btn>
        )}
        <Btn kind="primary" after="ArrowRight" onClick={day}>View day</Btn>
      </>}>
      <span className="who">
        <Icon name="Stethoscope" size={20} />
        <span>
          <strong>{s.surgeonId || 'Surgeon unavailable'}</strong>
          <small>Surgeon</small>
        </span>
      </span>
      <div className="miniline">
        {s.items.map((t) => (
          <span key={t.start} title={t.label + ' · ' + time(t.start)} className={t.tone} style={{ flex: t.minutes }} />
        ))}
      </div>
      <Facts items={[
        ...(s.openingOnly ? [] : [
          ['List version', s.version ? 'v' + s.version : 'Not published'],
          ['Checked', dayTime(s.checkedAt)],
          ['Funding verified', count(['ready']) + ' of ' + s.slots.length + (s.slots.length === 1 ? ' booking' : ' bookings')],
          ['Need a check', count(['check'])],
        ]),
        ['Open slots', count(['opening'])],
        ['Held', count(['held', 'pending'])],
      ]} />
      {stale && (
        <Notice tone="warn" title="Recheck the hospital list">
          {s.version ? 'The last hospital check is out of date.' : 'There is no published list for this session.'} Treat its
          bookings as unconfirmed until someone rechecks the source.
        </Notice>
      )}
    </Modal>
  )
}
