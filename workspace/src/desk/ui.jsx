import { createContext, createElement as h, Fragment } from 'react'
import { useContext, useLayoutEffect, useRef } from 'react'
import { person } from './model.js'
import { dayLabel, time, dayTime } from '../data/time'
import glyphs from './icons.js'
export const Desk = createContext(null)
export const useDesk = () => useContext(Desk)
// Keep the scene picker focused when the review loads an embedded workspace.
export const canFocus = () => window === window.top || document.hasFocus()
export function PanelBody({ children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el.closest('dialog')) {
      el.parentNode.scrollTop = 0
      if (canFocus()) el.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div className="panel-body" ref={ref} tabIndex={-1} data-autofocus>
      {children}
    </div>
  )
}

export function Icon({ name, size = 18, stroke = 1.8 }) {
  if (!glyphs[name]) throw Error('Unknown icon ' + name)
  return (
    <svg
      aria-hidden="true"
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {glyphs[name].map(([tag, props], i) => h(tag, { key: i, ...props }))}
    </svg>
  )
}
export function Ib({ icon, label, size = 18, x = '', ...rest }) {
  return (
    <button type="button" aria-label={label} title={label} className={'ib ' + x} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  )
}
export function Btn({ icon = undefined, after = undefined, kind = '', x = '', children, ...args }) {
  return (
    <button type="button" className={'btn ' + kind + ' ' + x} {...args}>
      {icon && <Icon name={icon} size={17} />}
      {children}
      {after && <Icon name={after} size={17} />}
    </button>
  )
}
export const Back = ({ onClick, children }) => (
  <button className="link" onClick={onClick}>
    <Icon name="ArrowLeft" size={16} />
    {children}
  </button>
)
export const Arrow = ({ onClick, children }) => (
  <button className="link" onClick={onClick}>
    {children}
    <Icon name="ArrowRight" size={15} />
  </button>
)
export function Avatar({ id, size = 32, marker = false }) {
  const n = ['thandi', 'lerato', 'sipho', 'botha', 'pillay', 'naidoo', 'anele', 'marike', 'kabelo'].indexOf(
    id,
  )
  return (
    <span
      aria-hidden="true"
      className={'av ' + (n < 0 ? 'initials' : '')}
      style={{ '--sz': size + 'px', backgroundPosition: (n % 3) * 50 + '% ' + Math.floor(n / 3) * 50 + '%' }}
    >
      {n < 0 ? person(id)?.initials || 'CB' : ''}
      {marker && <i className="baton" />}
    </span>
  )
}
export const Who = ({ id, sub = undefined, size = 32, marker = false }) => (
  <span className="who">
    <Avatar id={id} size={size} marker={marker} />
    <span>
      <strong>{person(id)?.name || id}</strong>
      {sub && <small>{sub === true ? person(id)?.title : sub}</small>}
    </span>
  </span>
)
export const Mark = () => <i aria-hidden="true" className="baton" />
export const symbols = {
  opening: 'CirclePlus',
  held: 'LockKeyhole',
  ready: 'CircleCheck',
  check: 'Clock3',
  staffing: 'UsersRound',
  pending: 'PhoneOutgoing',
  released: 'CircleMinus',
  info: 'Info',
  warn: 'TriangleAlert',
  danger: 'OctagonAlert',
  neutral: 'CircleDashed',
}
export function Tag({ tone = 'neutral', icon = undefined, children, x = '' }) {
  return (
    <span className={'tag ' + tone + ' ' + x}>
      {icon !== false && <Icon name={icon || symbols[tone]} size={14} />}
      {children}
    </span>
  )
}
export function Notice({ tone = 'info', title = undefined, children, icon = undefined }) {
  return (
    <div className={'note ' + tone}>
      <Icon name={icon || symbols[tone]} size={18} />
      <div>
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  )
}
export const Empty = ({ children = undefined, title = 'All caught up', icon = 'CheckCheck' }) => (
  <div className="empty">
    <Icon name={icon} size={26} />
    <b>{title}</b>
    {children}
  </div>
)
export function Facts({ items }) {
  return (
    <dl className="facts">
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Step({ checked, onChange, children, sub = undefined, disabled = false }) {
  return (
    <label className={'step ' + (checked ? 'ticked' : '')}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span>
        <strong>{children}</strong>
        {sub && <small>{sub}</small>}
      </span>
    </label>
  )
}
export function Seg({ name, value, choices, set }) {
  return (
    <div role="group" className="seg" aria-label={name}>
      {choices.map(([k, label, n]) => (
        <button type="button" key={k} aria-pressed={k === value} onClick={() => set(k)}>
          {label}
          {n != null && <span>{n}</span>}
        </button>
      ))}
    </div>
  )
}
export const Field = ({ label, children }) => (
  <label className="field">
    <span>{label}</span>
    {children}
  </label>
)
export function Filter({ value, set, placeholder = 'Filter cases' }) {
  return (
    <div className="filter">
      <Icon name="Search" size={16} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.currentTarget.value)}
      />
    </div>
  )
}
export function Feed({ rows }) {
  return (
    <ol className="feed">
      {rows.map((r, i) => (
        <li key={i}>
          <span className="event-dot">{i === 0 ? <Mark /> : null}</span>
          <div>
            <strong>{r.what || r.action}</strong>
            <small>
              {r.who} · {r.at >= 0 && r.at < 1440 ? time(r.at) : dayTime(r.at)}
            </small>
          </div>
        </li>
      ))}
    </ol>
  )
}
export function Modal({ title, sub = undefined, children, close, x = '', footer = undefined }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current,
      prev = document.activeElement
    el.showModal()
    const a = el.querySelector('[data-autofocus]') || el.querySelector('.modal-top h2')
    if (canFocus()) a?.focus({ preventScroll: true })
    return () => {
      el.close()
      if (prev instanceof HTMLElement) prev.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={'modal ' + x}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-in">
        <div className="modal-top">
          <div>
            <h2 tabIndex={-1}>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <Ib label="Close" icon="X" onClick={close} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </dialog>
  )
}
export function Dates({ from, to, held = false }) {
  return (
    <div className={'dates' + (held ? ' locked' : '')}>
      {[from, to].map((n, i) => (
        <Fragment key={i}>
          {i === 1 && (
            <span className="bridge">
              <Icon name={held ? 'LockKeyhole' : 'ArrowRight'} size={16} />
            </span>
          )}
          <div className="ticket">
            <small>{i ? 'Earlier place' : 'Original place'}</small>
            <b>{dayLabel(n)}</b>
            <strong>{time(n)}</strong>
          </div>
        </Fragment>
      ))}
    </div>
  )
}
export function SideTitle({ title, sub = undefined, children = undefined }) {
  const { back, clear, stack } = useDesk()
  return (
    <div className="sidetitle">
      <div className="row apart">
        {stack.length > 1 ? (
          <Back onClick={back}>Back</Back>
        ) : (
          <span className="cap">
            <Mark />
            {sub || 'Theatre 2'}
          </span>
        )}
        <Ib label="Close details" icon="X" onClick={clear} />
      </div>
      <h2>{title}</h2>
      {children}
    </div>
  )
}
export const due = (t) => (t >= 1440 ? dayLabel(t).split(' ')[0] + ' ' + time(t) : time(t))
export const progressTime = (n) =>
  n <= 0
    ? 'Due now'
    : n < 60
      ? 'In ' + n + ' min'
      : n < 1440
        ? 'In ' + Math.floor(n / 60) + ' hr'
        : 'Upcoming'
export const clean = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
export const matches = (q, ...vals) => vals.some((v) => clean(String(v || '')).includes(clean(q)))
export const rowTitle = (k) => k.short || k.title
