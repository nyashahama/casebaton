import { useState } from 'react'
import {
  Btn,
  Icon,
  Tag,
  Step,
  Field,
  SideTitle,
  Facts,
  Notice,
  Empty,
  Feed,
  Avatar,
  matches,
  useDesk,
} from './ui.jsx'
import { Title, Tools, Item, Group, State, fieldNames } from './lists.jsx'
import { TheatreBand } from './coordination.jsx'
import { dayLabel, dayTime, time } from '../data/time'
const currency = new Intl.NumberFormat('en-ZA', {
  style: 'currency',
  currency: 'ZAR',
  minimumFractionDigits: 2,
})
export const cash = (cents) => (Number.isSafeInteger(cents) ? currency.format(cents / 100) : '—')
const money = (s) => {
  const t = s.trim().replace(',', '.')
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null
  const [rand, rest = ''] = t.split('.')
  return Number(rand) * 100 + Number(rest.padEnd(2, '0'))
}
export function Finance() {
  const { d, inspect, nav } = useDesk(),
    slots = nav === 'slots'
  const [q, set] = useState(''),
    [tab, choose] = useState(slots ? 'all' : 'open')
  const data = slots ? d.dispositions : d.register
  const scopes = slots
    ? [
        ['all', 'All'],
        ['pending', 'Pending'],
        ['refilled', 'Refilled'],
        ['returned', 'Returned'],
      ]
    : [
        ['open', 'Open'],
        ['linked', 'Linked'],
        ['query', 'Queries'],
        ['reconciled', 'Reconciled'],
        ['all', 'All'],
      ]
  const member = (r, s) =>
    s === 'all' || (slots ? r.state === s : s === 'open' ? r.finance !== 'reconciled' : r.finance === s)
  const rows = data.filter(
    (r) =>
      member(r, tab) &&
      matches(
        q,
        r.id,
        r.caseId,
        r.episodeRef,
        r.moveLabel,
        r.ledgerRef,
        r.slotLabel,
        r.sessionLabel,
        r.registerRef,
        r.note,
      ),
  )
  return (
    <>
      <Title sub={slots ? 'Former places after a booking change' : 'Theatre register · 11–12 March 2026'}>
        <div className="sketch reports-art" />
      </Title>
      <Tools
        name="Outcome filter"
        choices={scopes.map(([s, t]) => [s, t, data.filter((r) => member(r, s)).length])}
        value={tab}
        set={choose}
        query={q}
        update={set}
        placeholder="Search references"
      />
      {slots ? (
        <Group labels={['Former place', 'Record', 'Last note', 'Outcome']} query={q} x="slot-table">
          {rows.map((r) => (
            <Item key={r.id}
              title={r.slotLabel}
              sub={r.moveLabel}
              icon="CalendarCheck2"
              second={r.id}
              third={r.note.replaceAll(';', '.')}
              status={<State s={r.state} />}
              click={() => inspect('slot', r.id)}
            />
          ))}
        </Group>
      ) : (
        <Group labels={['Episode', 'Outcome', 'Ledger value', 'Status']} query={q} x="finance-table">
          {rows.map((r) => (
            <Item key={r.id}
              title={r.episodeRef + ' · ' + r.caseId}
              sub={r.sessionLabel}
              icon="ReceiptText"
              second={
                <>
                  {fieldNames[r.outcome]}
                  <small>{r.registerRef || 'Register missing'}</small>
                </>
              }
              third={
                <>
                  {cash(r.amountMinor)}
                  <small>{r.ledgerRef}</small>
                </>
              }
              status={<State s={r.finance} />}
              click={() => inspect('entry', r.id)}
            />
          ))}
        </Group>
      )}
      {!slots && (
        <div className="legend-note">
          <Icon name="Info" size={16} />A linked amount stays open until the reviewer checks the remittance.
        </div>
      )}
    </>
  )
}
export function Entry({ id }) {
  const { d, act } = useDesk()
  const r = d.register.find((e) => e.id === id)
  const [ref, set] = useState(''),
    [amount, change] = useState(''),
    [text, write] = useState(''),
    [ok, check] = useState(false),
    [query, ask] = useState(false)
  const cents = money(amount),
    done = r.finance === 'reconciled',
    linked = r.finance === 'linked',
    evidence = r.outcome === 'completed' && r.registerRef
  const duplicate = d.register.some((x) => x.id !== id && x.ledgerRef === ref.trim())
  return (
    <>
      <SideTitle title={r.episodeRef} sub={'Finance · ' + r.caseId}>
        <p>{r.sessionLabel}</p>
      </SideTitle>
      <div className="row apart">
        <h3 className="minor">{fieldNames[r.outcome]}</h3>
        <State s={r.finance} />
      </div>
      <Facts
        items={[
          ['Theatre register', r.registerRef || 'Awaiting entry'],
          ['Ledger reference', r.ledgerRef || '—'],
          ['Amount', cash(r.amountMinor)],
        ]}
      />
      {r.note && <Notice tone={done ? 'ready' : 'check'}>{r.note}</Notice>}
      {done ? null : query ? (
        <>
          <Field label="Reason for query">
            <textarea rows={3} value={text} onChange={(e) => write(e.currentTarget.value)} />
          </Field>
          <div className="two">
            <Btn onClick={() => ask(false)}>Cancel</Btn>
            <Btn
              kind="primary"
              disabled={text.trim().length < 6}
              onClick={() => {
                act('queryEntry', id, text.trim())
                ask(false)
              }}
            >
              Save query
            </Btn>
          </div>
        </>
      ) : (
        <>
          {linked ? (
            <>
              <Step checked={ok} onChange={check}>
                The remittance matches this ledger entry
              </Step>
              <Btn kind="primary" icon="Check" disabled={!ok} onClick={() => act('reconcile', id)}>
                Mark reconciled
              </Btn>
            </>
          ) : evidence ? (
            <div className="proof-form">
              <Field label="Ledger reference">
                <input placeholder="LG-30245" value={ref} onChange={(e) => set(e.currentTarget.value)} />
              </Field>
              <Field label="Amount in rand">
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => change(e.currentTarget.value)}
                />
              </Field>
              {duplicate && <small>This reference belongs to another episode.</small>}
              {amount && !cents && <small>Enter a positive amount with up to two decimal places.</small>}
              <Btn
                kind="primary"
                disabled={!cents || ref.trim().length < 3 || duplicate}
                onClick={() => act('linkLedger', id, ref.trim(), cents)}
              >
                Link ledger entry
              </Btn>
            </div>
          ) : (
            <Notice tone="neutral">Resolve the missing theatre outcome before linking a ledger entry.</Notice>
          )}
          <button className="link" onClick={() => ask(true)}>
            {r.finance === 'query' ? 'Update query' : 'Raise a query'}
          </button>
        </>
      )}
    </>
  )
}
export function Slot({ id }) {
  const { d, act } = useDesk(),
    r = d.dispositions.find((x) => x.id === id)
  const [choice, set] = useState('refilled'),
    [text, change] = useState('')
  return (
    <>
      <SideTitle title={r.slotLabel} sub="Former place">
        <p>{r.moveLabel}</p>
      </SideTitle>
      <Notice tone={r.state === 'pending' ? 'check' : 'neutral'} title={fieldNames[r.state]}>
        {r.note.replaceAll(';', '.')}
      </Notice>
      {r.state === 'pending' && (
        <>
          <Field label="What happened to this time?">
            <select value={choice} onChange={(e) => set(e.currentTarget.value)}>
              <option value="refilled">Refilled</option>
              <option value="returned">Returned to hospital</option>
              <option value="unused">Unused</option>
            </select>
          </Field>
          <Field label="Evidence or reference">
            <textarea rows={3} value={text} onChange={(e) => change(e.currentTarget.value)} />
          </Field>
          <Btn
            kind="primary"
            disabled={text.trim().length < 5}
            onClick={() => act('setDisposition', id, choice, text.trim())}
          >
            Record outcome
          </Btn>
        </>
      )}
    </>
  )
}
function Breakdown({ title, rows, caption }) {
  const total = rows.reduce((a, r) => a + r[1], 0)
  return (
    <section className="surface breakdown">
      <h2>{title}</h2>
      <div className="break-total">
        <b>{total}</b>
        <small>{caption}</small>
      </div>
      <div className="split-bar" aria-hidden="true">
        {rows
          .filter((r) => r[1])
          .map(([l, n, t]) => (
            <span key={l} className={t} style={{ flex: n }} />
          ))}
      </div>
      <div>
        {rows.map(([label, n, tone]) => (
          <div key={label} className={'measure ' + tone}>
            <i />
            {label}
            <b>{n}</b>
          </div>
        ))}
      </div>
    </section>
  )
}
export function Reports() {
  const { d, who, go } = useDesk(),
    finance = who.role === 'finance'
  const r = d.register,
    stats = (rows, key, options) =>
      options.map(([v, t, l]) => [l || fieldNames[v], rows.filter((a) => a[key] === v).length, t])
  const linked = r.filter((x) => x.ledgerRef && x.amountMinor),
    value = linked.reduce((sum, x) => sum + x.amountMinor, 0)
  return (
    <>
      <Title sub={finance ? 'Register and ledger · 11–12 March 2026' : 'Theatre 2 · Friday shift'}>
        <Btn after="ArrowRight" onClick={() => go(finance ? 'reconciliation' : 'moves')}>
          {finance ? 'Reconciliation' : 'View moves'}
        </Btn>
      </Title>
      <div className="duo">
        {finance ? (
          <Breakdown
            title="Reconciliation"
            caption="episodes on the register list"
            rows={stats(r, 'finance', [
              ['reconciled', 'ready'],
              ['linked', 'info'],
              ['pending', 'check'],
              ['query', 'held'],
            ])}
          />
        ) : (
          <TheatreBand />
        )}
        {finance ? (
          <Breakdown
            title="Theatre outcomes"
            caption="episodes in this review"
            rows={stats(r, 'outcome', [
              ['completed', 'ready'],
              ['cancelled_day', 'check'],
              ['not_recorded', 'neutral'],
            ])}
          />
        ) : (
          <Breakdown
            title="Booking changes"
            caption="moves in this shift"
            rows={stats(d.moves, 'state', [
              ['confirmed', 'ready', 'Confirmed'],
              ['prepared', 'held', 'Both places held'],
              ['submitted', 'info', 'Hospital checks due'],
              ['unknown', 'check', 'Missing reply'],
              ['rejected', 'neutral', 'Original place kept'],
            ])}
          />
        )}
      </div>
      {finance && (
        <div className="amount-line">
          <span>Recorded ledger amounts · {linked.length} linked entries</span>
          <b>{cash(value)}</b>
          <small>This sum includes open queries and entries still awaiting remittance.</small>
        </div>
      )}
    </>
  )
}
export function Administration() {
  const { d, nav, inspect } = useDesk()
  const [tab, select] = useState('all'),
    [q, set] = useState('')
  const audit = nav === 'audit',
    connect = nav === 'connectors'
  const members = d.members.filter(
    (m) => (tab === 'all' || m.status === tab) && matches(q, m.name, m.title, m.role),
  )
  const rows = d.audit
    .slice()
    .reverse()
    .filter((r) => matches(q, r.who, r.role, r.action, r.object))
  return (
    <>
      <Title
        sub={
          connect
            ? 'Hospital list sources · Example data'
            : audit
              ? 'Activity for this facility · Friday shift'
              : d.FACILITY
        }
      />
      {connect ? (
        <>
          <Group labels={['List source', 'Last checked', 'Version', 'Review']}>
            {d.sessions.map((s) => (
              <Item key={s.id}
                icon="Cable"
                title={dayLabel(s.start) + ' · Theatre 2'}
                sub="Hospital theatre list"
                second={dayTime(s.checkedAt)}
                third={'v' + s.version}
                status={s.checkedAt < 0 ? <Tag tone="check">Recheck</Tag> : <Tag tone="ready">Checked</Tag>}
                click={() => inspect('source', s.id)}
              />
            ))}
          </Group>
          <div className="legend-note">
            <Icon name="Laptop" size={17} />
            These are fictional list snapshots. There is no live connection in this preview.
          </div>
        </>
      ) : audit ? (
        <>
          <Tools query={q} update={set} placeholder="Search activity">
            <h2>{rows.length} events</h2>
          </Tools>
          <div className="surface">
            {rows.length ? (
              <Feed
                rows={rows.map((r) => ({
                  ...r,
                  what: r.action + ' · ' + r.object,
                  who: r.who + ' · ' + r.role,
                }))}
              />
            ) : (
              <Empty title="No events found" />
            )}
          </div>
        </>
      ) : (
        <>
          <Tools
            name="Member status"
            choices={['all', 'active', 'invited', 'suspended'].map((s) => [
              s,
              s === 'all' ? 'All' : fieldNames[s],
              d.members.filter((m) => s === 'all' || s === m.status).length,
            ])}
            value={tab}
            set={select}
            query={q}
            update={set}
            placeholder="Find a member"
          />
          <Group labels={['Member', 'Last active', 'MFA', 'Access']} query={q}>
            {members.map((m) => (
              <Item key={m.staffId}
                avatar={<Avatar id={m.staffId} size={35} />}
                title={m.name}
                sub={m.title}
                second={m.lastActive}
                third={m.mfa ? 'Enabled' : 'Pending'}
                status={<State s={m.status} />}
                click={() => inspect('member', m.staffId)}
              />
            ))}
          </Group>
        </>
      )}
    </>
  )
}
export function Member({ id }) {
  const { d, who, act } = useDesk(),
    m = d.members.find((x) => x.staffId === id),
    [ok, set] = useState(false)
  const active = m.status === 'active',
    mine = id === d.meId
  return (
    <>
      <SideTitle title={m.name} sub="Facility access">
        <p>{m.title}</p>
      </SideTitle>
      <Facts
        items={[
          ['Access', <State s={m.status} />],
          ['Last active', m.lastActive],
          ['MFA', m.mfa ? 'Enabled' : 'Pending'],
        ]}
      />
      <h3 className="minor">Permissions</h3>
      <div className="grants">
        {m.grants.length ? (
          m.grants.map((g) => (
            <div key={g} className="row">
              <Icon name="Check" size={16} />
              {g.replaceAll('_', ' ')}
            </div>
          ))
        ) : (
          <small>No current permissions</small>
        )}
      </div>
      {!mine &&
        m.status !== 'invited' &&
        m.role !== 'other' &&
        (ok ? (
          <div className="button-stack">
            <Notice tone="warn" title={active ? 'Suspend this member?' : 'Restore this member?'}>
              This only affects the current example.
            </Notice>
            <div className="two">
              <Btn onClick={() => set(false)}>Cancel</Btn>
              <Btn
                kind="primary"
                onClick={() => {
                  act('setMemberStatus', id, active ? 'suspended' : 'active')
                  set(false)
                }}
              >
                Confirm
              </Btn>
            </div>
          </div>
        ) : (
          <Btn onClick={() => set(true)}>{active ? 'Suspend access' : 'Restore access'}</Btn>
        ))}
    </>
  )
}
export function Source({ id }) {
  const { d } = useDesk(),
    s = d.sessions.find((x) => x.id === id)
  return (
    <>
      <SideTitle title={dayLabel(s.start) + ' · Theatre 2'} sub="Hospital theatre list" />
      <Facts
        items={[
          ['Version', 'v' + s.version],
          ['Last check', dayTime(s.checkedAt)],
          ['List starts', time(s.start)],
          ['Source rows', s.slots.length],
          ['Unmatched', d.exceptions.filter((x) => x.sessionId === id && x.state === 'open').length],
        ]}
      />
      <Notice tone="neutral" title="Offline example">
        This preview uses the fictional Friday shift. It has no hospital connection.
      </Notice>
    </>
  )
}
