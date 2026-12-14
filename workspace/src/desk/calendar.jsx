import { useState, useRef, useLayoutEffect } from 'react'
import { Icon, Ib, Avatar, Tag, useDesk, symbols } from './ui.jsx'
import { time, dayTime, dayLabel, calendarDay, longDay } from '../data/time'
import { tiles, person, underReview, eligible, pending, caseName } from './model.js'
// The calendar shows the sessions in d.sessions, one column each, in start order. Its days,
// dates, theatre and time axis come from those sessions: the fictional shift's five Theatre 2
// lists from 08:00, or a facility's live lists.
const STEP = 45
const clockMinute = (m) => ((m % 1440) + 1440) % 1440
// Keep the demo's even intervals. Real lists may have different lengths and
// short, consecutive bookings. Align their actual boundaries across theatres.
function frame(sessions, live) {
  if (live) {
    const times = new Set()
    for (const list of sessions) {
      for (const item of list.items) {
        const start = item.start - list.day * 1440
        times.add(start)
        times.add(start + Math.max(1, item.minutes))
      }
    }
    const labels = [...times].sort((a, b) => a - b)
    const rows = new Map(labels.map((t, i) => [t, i]))
    return { labels, position: (value, list) => rows.get(value - list.day * 1440) }
  }
  const origin = Math.floor(Math.min(...sessions.map((s) => clockMinute(s.start))) / 60) * 60
  const end = Math.max(...sessions.map((s) => clockMinute(s.start) + s.end - s.start))
  const count = Math.ceil((end - origin) / STEP)
  const labels = Array.from({ length: count + 1 }, (_, i) => origin + STEP * i)
  return { labels, position: (value) => (clockMinute(value) - origin) / STEP }
}
const lengthLabel = (minutes) => minutes ? minutes + ' min' : '<1 min'
// One theatre names itself. A calendar across theatres names each list's theatre on its day.
const theatreOf = (sessions) => {
  const names = [...new Set(sessions.map((s) => s.theatre))]
  return names.length === 1 ? names[0] : null
}
function dateRange(from, to) {
  const a = calendarDay(from),
    b = calendarDay(to)
  if (a.year !== b.year) return [a.date + ' ' + a.longMonth + ' ' + a.year + ' – ' + b.date + ' ' + b.longMonth, b.year]
  if (a.date === b.date && a.longMonth === b.longMonth) return [a.date + ' ' + a.longMonth, b.year]
  if (a.longMonth === b.longMonth) return [a.date + ' – ' + b.date + ' ' + a.longMonth, b.year]
  return [a.date + ' ' + a.longMonth + ' – ' + b.date + ' ' + b.longMonth, b.year]
}
const legends = [
  ['ready', 'Ready'],
  ['check', 'Needs a check'],
  ['held', 'On hold'],
  ['opening', 'Open slot'],
  ['staffing', 'Staffing'],
  ['released', 'Released'],
  ['pending', 'Offer out'],
]
const fmt = (v) => time(v)
function Bar({ first, last, count, total, days, mode, slide, choose, expand, full, small }) {
  const { modal, lists } = useDesk()
  const modeLabel = (view) => lists ? ({ Day: 'List', '3 days': '3 lists', Week: '5 lists' }[view] ?? view) : view
  const theatre = theatreOf(days) ?? 'Theatres'
  const [range, year] = dateRange(days[0].start, days.at(-1).start)
  const month = calendarDay(days[0].start)
  const [menu, set] = useState(false)
  const button = useRef(null)
  useLayoutEffect(() => {
    function outside(e) {
      if (!button.current?.contains(e.target)) set(false)
    }
    function key(e) {
      if (e.key === 'Escape' && menu) {
        e.preventDefault()
        set(false)
        button.current?.querySelector('button').focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [menu])
  return (
    <div className="board-bar row">
      <button
        className="room"
        onClick={() => modal('session', days[0].id)}
        aria-label={theatre + ' session details'}
      >
        {theatre}<Icon name="ChevronDown" size={16} />
      </button>
      <i className="sep" />
      <div className="cal-date">
        {small ? (
          month.longMonth + ' ' + month.year
        ) : (
          <>
            {range}<span className="yyyy"> {year}</span>
          </>
        )}
      </div>
      <div className="arrows row">
        {count < total && (
          <>
            <Ib
              icon="ChevronLeft"
              label={lists ? 'Previous list' : 'Previous day'}
              size={17}
              disabled={!first}
              onClick={() => slide(-1)}
            />
            <Ib
              icon="ChevronRight"
              label={lists ? 'Next list' : 'Next day'}
              size={17}
              disabled={last === total - 1}
              onClick={() => slide(1)}
            />
          </>
        )}
      </div>
      <div className="viewmenu" ref={button}>
        <button onClick={() => set(!menu)} aria-expanded={menu} aria-label={'Calendar view · ' + modeLabel(mode)}>
          {modeLabel(mode)}
          <Icon name="ChevronDown" size={15} />
        </button>
        {menu && (
          <div className="sheet viewopts">
            {(small ? ['Day', 'Agenda'] : ['Day', '3 days', 'Week', 'Agenda']).map((opt, i) => (
              <button key={opt}
                className={'menurow ' + (mode === opt ? 'active' : '')}
                onClick={() => {
                  choose(opt)
                  set(false)
                }}
              >
                <Icon
                  name={opt === 'Day' ? 'CalendarDays' : opt === 'Agenda' ? 'List' : 'Columns3'}
                  size={16}
                />
                {modeLabel(opt)}
                {mode === opt && <Icon name="Check" size={16} />}
              </button>
            ))}
          </div>
        )}
      </div>
      <Ib
        icon={full ? 'Minimize2' : 'Maximize2'}
        label={full ? 'Exit full calendar' : 'Expand calendar'}
        x="expand"
        onClick={expand}
      />
    </div>
  )
}
function Ball({ s, list, column, position, selected, linked, hover, muted, open }) {
  const { start, minutes, tone, c, label } = s
  const a = fmt(start)
  const v = position(start, list)
  const span = position(start + Math.max(1, minutes), list) - v
  const spec = c ? caseName(c) : label
  return (
    <button
      role="button"
      aria-label={dayLabel(start) + ' ' + a + ' · ' + spec + (c ? ' · ' + label : '')}
      aria-pressed={selected}
      data-time={start}
      data-column={column}
      className={['ball', tone, selected ? 'chosen' : '', linked ? 'linked' : '', muted ? 'dim' : ''].join(' ')}
      style={{ '--at': v, '--span': span }}
      onFocus={() => hover(s)}
      onBlur={() => hover(null)}
      onMouseEnter={() => hover(s)}
      onMouseLeave={() => hover(null)}
      onClick={() => open(s)}
    >
      <span className="slot-line">
        <strong>
          {tone === 'opening' && <Icon name="CirclePlus" size={15} />}
          {spec}
        </strong>
        <Icon name={tone === 'opening' ? 'ArrowUpRight' : symbols[tone]} size={16} />
      </span>
      <span className="slot-meta">
        <span>
          {a}
          {minutes > 0 && <span className="endtime">–{fmt(start + minutes)}</span>}
        </span>
        {(c || tone === 'opening') && (
          <span className="slot-label">{tone === 'opening' ? lengthLabel(minutes) : label}</span>
        )}
      </span>
      {(selected || linked) && <i className="dot-slot" aria-hidden="true" />}
    </button>
  )
}
function DayHead({ s, theatre, select }) {
  const { small, lists, late = (x) => x.checkedAt < 0 } = useDesk()
  const day = calendarDay(s.start)
  const surgeon = lists ? undefined : person(s.surgeonId)
  return (
    <button
      className="dayhead"
      onClick={select}
      aria-label={longDay(s.start) + (theatre ? '' : ' ' + s.theatre) + ' session details'}
    >
      <span className="row">
        <strong>
          {small ? day.longWeekday : day.weekday + ' ' + day.date}
          {!theatre && ' · ' + s.theatre}
        </strong>
        {late(s) && (
          <span className="slip">
            <Icon name="TriangleAlert" size={15} />
            Recheck
          </span>
        )}
      </span>
      <span className="row doctor">
        {surgeon ? <Avatar id={s.surgeonId} size={23} /> : <Icon name="Stethoscope" size={16} />}
        {surgeon?.name || s.surgeonId || (s.openingOnly ? 'Staffed opening' : 'Surgeon unavailable')}
      </span>
    </button>
  )
}
function Connector({ pair, revision }) {
  const ref = useRef(null)
  const [route, set] = useState(null)
  useLayoutEffect(() => {
    const root = ref.current.parentElement
    const compute = () => {
      if (!pair) {
        set(null)
        return
      }
      const [a, b] = pair.map((n) => root.querySelector('[data-time="' + n + '"]'))
      if (!a || !b || a === b) {
        set(null)
        return
      }
      const frame = root.getBoundingClientRect(),
        A = a.getBoundingClientRect(),
        B = b.getBoundingClientRect()
      const f = A.left < B.left ? 1 : -1
      const x1 = (f > 0 ? A.right : A.left) - frame.x,
        y1 = A.top + A.height / 2 - frame.y
      const x2 = (f > 0 ? B.left : B.right) - frame.x,
        y2 = B.top + B.height / 2 - frame.y
      // Travel down the two column gutters and cross at a free row boundary.
      const u = x1 + 4 * f,
        v = x2 - 4 * f,
        mid = (y1 + y2) / 2
      const others = [...root.querySelectorAll('.lane .ball')]
        .filter((x) => x !== a && x !== b)
        .map((x) => x.getBoundingClientRect())
        .filter((x) => x.left - frame.x > Math.min(u, v) && x.right - frame.x < Math.max(u, v))
      const options = [
        ...new Set([
          0,
          frame.height,
          ...others.flatMap((x) => [x.top - frame.y - 3.5, x.bottom - frame.y + 3.5]),
        ]),
      ]
      const safe = options.filter((y) =>
        others.every((r) => r.top - frame.y >= y + 2 || r.bottom - frame.y <= y - 2),
      )
      const lane = safe.sort((l, r) => Math.abs(l - mid) - Math.abs(r - mid))[0] ?? 0
      let path = 'M' + x1 + ' ' + y1 + ' H' + u
      if (Math.abs(u - v) > 12) {
        const d1 = Math.sign(lane - y1),
          d2 = Math.sign(y2 - lane)
        const r = Math.min(8, Math.abs(lane - y1) / 2, Math.abs(y2 - lane) / 2)
        path +=
          ' V' +
          (lane - r * d1) +
          ' Q' +
          u +
          ' ' +
          lane +
          ' ' +
          (u + r * f) +
          ' ' +
          lane +
          ' H' +
          (v - r * f) +
          ' Q' +
          v +
          ' ' +
          lane +
          ' ' +
          v +
          ' ' +
          (lane + r * d2)
      }
      path += ' V' + y2 + ' H' + x2
      set({ path, x1, x2, y1, y2 })
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(root)
    return () => ro.disconnect()
  }, [pair?.join(), revision])
  return (
    <svg className="connector" ref={ref} aria-hidden="true">
      {route && (
        <>
          <path d={route.path} stroke="var(--white)" fill="none" strokeWidth="5" />
          <path
            className="trace"
            d={route.path}
            stroke="var(--trace)"
            strokeWidth="2"
            strokeDasharray="4 5"
            strokeLinecap="round"
            fill="none"
          />
          {[
            [route.x1, route.y1],
            [route.x2, route.y2],
          ].map(([x, y]) => (
            <circle key={x + ',' + y} cx={x} cy={y} r="4.5" fill="var(--trace)" stroke="var(--white)" strokeWidth="2" />
          ))}
        </>
      )}
    </svg>
  )
}
export function Calendar({ full }) {
  const { d, lists, inspect, stack, modal, cal, setCal, small, expand, expanded, zone = 'SAST' } = useDesk()
  const [hovered, hover] = useState(null)
  const [filter, setFilter] = useState('')
  const board = useRef(null)
  const firstSet = lists ?? tiles(d),
    mode = small && cal.mode !== 'Agenda' ? 'Day' : cal.mode
  const total = firstSet.length
  const count = Math.min(total, mode === 'Week' ? 5 : mode === '3 days' ? 3 : 1)
  const theatre = theatreOf(firstSet)
  const first = Math.max(0, Math.min(cal.day, total - count)),
    last = first + count - 1
  const days = firstSet.slice(first, last + 1)
  const { labels, position } = frame(lists ? days : firstSet, !!lists)
  const hasStack = stack.length > 0,
    detail = stack.at(-1)
  const open = (s) => {
    hover(null)
    const mv = s.c && underReview(d, s.c.id)
    if (s.hold) inspect('opening', s.hold.id)
    else if (mv) inspect('move', mv.id)
    else if (s.c) inspect('case', s.c.id)
    else if (s.opening) inspect('opening', s.opening.id)
    else inspect('released', s.start)
  }
  const origin =
    d.openings.find((o) => o.id === detail?.id) ||
    (detail?.kind === 'candidate' && d.openings.find((o) => o.id === detail.parent))
  const activeCase =
    detail?.kind === 'case' || detail?.kind === 'candidate'
      ? detail.id
      : detail?.kind === 'call'
        ? d.calls.find((k) => k.id === detail.id)?.caseId
        : detail?.kind === 'task'
          ? d.tasks.find((t) => t.id === detail.id)?.caseId
          : null
  const mv = d.moves.find((m) => m.id === detail?.id)
  const fromCase = origin && (pending(origin)?.caseId || eligible(d, origin)[0]?.caseId)
  const linked = mv
    ? [mv.to.start, mv.from.start]
    : origin && fromCase && (!activeCase || fromCase === activeCase)
      ? [origin.start, d.cases[fromCase]?.slot?.start]
      : null
  const pair = linked?.filter(Boolean).length === 2 ? linked : null
  const selected = origin?.start ?? mv?.to.start ?? d.cases[activeCase]?.slot?.start ?? detail?.id
  const shown = days.flatMap((d) => d.items)
  const choose = (mode) => {
    setCal({ ...cal, mode, day: mode === 'Week' && !lists ? 0 : cal.day })
    setFilter('')
  }
  const shift = (day) => {
    setCal({ ...cal, day: Math.max(0, Math.min(total - count, day)) })
    setFilter('')
    hover(null)
  }
  const smallDays = mode === 'Day' || mode === 'Agenda'
  const rev = first + '-' + mode + '-' + expanded
  const legend = legends.filter(([k]) => shown.some((s) => s.tone === k))
  const [fx, fy] = pair || []
  function relate(s) {
    return s.start === fy || (hovered?.c && hovered.c.id === s.c?.id && hovered.start !== s.start)
  }
  const layoutWeek = mode === 'Week'
  return (
    <div
      className={
        'board ' +
        (layoutWeek ? 'weekly ' : '') +
        (count === 1 ? 'solo ' : '') +
        (full ? 'wide ' : '') +
        (hasStack ? 'inspecting' : '')
      }
      ref={board}
      role="region"
      aria-label="Theatre calendar"
      onKeyDown={(e) => {
        if (
          !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) ||
          !(e.target instanceof HTMLButtonElement) ||
          !e.target.matches('.ball')
        )
          return
        e.preventDefault()
        const t = Number(e.target.dataset.time),
          i = Number(e.target.dataset.column),
          a = firstSet[i].items
        const next =
          e.key === 'ArrowUp' || e.key === 'ArrowDown'
            ? a[a.findIndex((k) => k.start === t) + (e.key === 'ArrowDown' ? 1 : -1)]
            : firstSet[i + (e.key === 'ArrowRight' ? 1 : -1)]?.items.reduce((a, b) =>
                !a || Math.abs(clockMinute(b.start) - clockMinute(t)) < Math.abs(clockMinute(a.start) - clockMinute(t)) ? b : a,
              undefined)
        if (next) {
          const k = firstSet.findIndex((day) => day.items.includes(next))
          if (k < first || k > last) shift(k < first ? k : k - count + 1)
          requestAnimationFrame(() =>
            board.current?.querySelector(`[data-column="${k}"][data-time="${next.start}"]`)?.focus(),
          )
        }
      }}
    >
      <Bar
        {...{ first, last, count, total, days, mode, choose, small }}
        slide={(n) => shift(first + n)}
        expand={expand}
        full={expanded}
      />
      {smallDays && (
        <div className="strip">
          {firstSet.map((s, i) => (
            <button key={s.id} aria-pressed={first === i} onClick={() => shift(i)}>
              <span>{calendarDay(s.start).weekday}</span>
              <strong>{calendarDay(s.start).date}</strong>
              {lists && !theatre && <small>{s.theatre}</small>}
            </button>
          ))}
        </div>
      )}
      {mode !== 'Agenda' ? (
        <div key={rev} className="board-in" style={{ '--ct': count }}>
          <div className="cal-head">
            <button className="timezone" aria-label="List details" onClick={() => modal('session', days[0].id)}>
              <Icon name="Clock3" size={16} />
              <small>{zone}</small>
            </button>
            {days.map((s) => (
              <DayHead key={s.id} s={s} theatre={theatre} select={() => modal('session', s.id)} />
            ))}
          </div>
          <div className="grid" style={{ '--rows': Math.max(1, labels.length - 1) }}>
            <div className="axis">
              {labels.map((value, i) => (
                <span key={value} style={{ '--at': i }}>{fmt(value)}</span>
              ))}
            </div>
            {days.map((s, j) => (
              <div className="lane" key={s.id}>
                {s.items.map((item) => (
                  <Ball
                    key={item.start}
                    s={item}
                    list={s}
                    position={position}
                    column={first + j}
                    selected={selected === item.start || (selected === item.opening?.id && selected != null)}
                    linked={relate(item)}
                    hover={hover}
                    open={open}
                    muted={filter && filter !== item.tone}
                  />
                ))}
              </div>
            ))}
            <Connector pair={pair} revision={rev} />
          </div>
        </div>
      ) : (
        <div className="agenda">
          <DayHead s={days[0]} theatre={theatre} select={() => modal('session', days[0].id)} />
          {days[0].items.map((s) => (
            <button key={s.start} className="agitem" onClick={() => open(s)}>
              <span>
                {time(s.start)}
                <small>{lengthLabel(s.minutes)}</small>
              </span>
              <span>
                <b>{s.c ? caseName(s.c) : s.label}</b>
                <small>{s.c ? s.c.eye + ' eye' : days[0].theatre}</small>
              </span>
              <Tag tone={s.tone}>{s.label}</Tag>
              <Icon name="ChevronRight" size={16} />
            </button>
          ))}
        </div>
      )}
      {mode !== 'Agenda' && (
        <div className="keyrow">
          {legend.map(([id, l]) => (
            <button key={id}
              aria-pressed={filter === id}
              onClick={() => setFilter(filter === id ? '' : id)}
              className={'key ' + id}
            >
              <span />
              {lists && id === 'ready' ? 'Funding verified' : l}
            </button>
          ))}
        </div>
      )}
      {pair && (!shown.some((t) => t.start === fx) || !shown.some((t) => t.start === fy)) && (
        <div className="caljump">
          {[fx, fy].map((t, i) => (
            <button key={t}
              onClick={() => {
                const n = firstSet.findIndex((x) => x.items.some((s) => s.start === t))
                shift(n)
              }}
            >
              {i ? 'Original' : 'Earlier'} · {dayTime(t)} <Icon name="ArrowUpRight" size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
