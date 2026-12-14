import { useState } from 'react'
import {
  Icon,
  Btn,
  Arrow,
  Field,
  Avatar,
  SideTitle,
  Facts,
  Empty,
  Notice,
  Tag,
  matches,
  due,
  useDesk,
} from './ui.jsx'
import { Title, Tools, Item, Group, State } from './lists.jsx'
import { HandoverNote, Roster } from './utility.jsx'
import { visibleTasks, casesFor, underReview, tiles, labels, person } from './model.js'
import { time, dayTime, dayLabel } from '../data/time'
export function TheatreBand() {
  const { d, go } = useDesk()
  const days = tiles(d)
  return (
    <section className="surface theatre-band">
      <div className="row apart">
        <h2>
          Theatre 2 <small>16–20 March</small>
        </h2>
        <Arrow onClick={() => go('lists')}>View week</Arrow>
      </div>
      <div className="band-lines">
        {days.map((s, i) => (
          <button key={s.id} className="band" onClick={() => go('lists', { mode: 'Day', day: i })}>
            <span>
              <b>{dayLabel(s.start)}</b>
              <small>{person(s.surgeonId).name}</small>
            </span>
            <span className="band-chart">
              {s.items.map((t) => (
                <span key={t.start}
                  title={time(t.start) + ' · ' + t.label}
                  className={t.tone}
                  style={{
                    width: (t.minutes / 315) * 100 + '%',
                    left: (((t.start % 1440) - 480) / 315) * 100 + '%',
                  }}
                >
                  {t.tone === 'held' && <Icon name="LockKeyhole" size={12} />}
                </span>
              ))}
            </span>
            <small>{s.items.filter((t) => t.tone === 'ready').length} ready</small>
          </button>
        ))}
      </div>
      <div className="band-legend">
        {[
          ['ready', 'Ready'],
          ['check', 'Check'],
          ['held', 'Held'],
          ['opening', 'Open'],
          ['staffing', 'Staffing'],
          ['pending', 'Offer out'],
          ['released', 'Released'],
        ]
          .filter(([tone]) => days.some((s) => s.items.some((t) => t.tone === tone)))
          .map(([tone, label]) => (
            <span key={tone} className={'key ' + tone}>
              <span />
              {label}
            </span>
          ))}
      </div>
    </section>
  )
}
export function Decisions() {
  const { d, go, inspect, modal } = useDesk()
  const work = []
  for (const o of d.openings.filter((x) => x.state === 'reported'))
    work.push({
      kind: 'opening',
      id: o.id,
      tone: 'opening',
      title: 'Check staffing for ' + dayTime(o.start),
      sub:
        o.minutes + ' minutes · ' + Object.values(o.checks).filter(Boolean).length + ' of 4 checks complete',
      icon: 'CalendarPlus',
      tag: 'Staffing',
    })
  for (const m of d.moves.filter((x) => x.state === 'unknown'))
    work.push({
      kind: 'move',
      id: m.id,
      title: 'Missing reply for ' + m.caseId,
      sub: person(m.bookerId).name + ' · ' + m.hospitalRef + ' · Both places held',
      icon: 'LockKeyhole',
      tag: 'On hold',
      tone: 'held',
    })
  for (const a of d.overrides.filter((x) => x.state === 'open'))
    work.push({
      kind: 'override',
      id: a.id,
      title: 'Review reserve order for ' + a.chosen.split(' ')[0],
      sub: a.by + ' · ' + a.opening,
      icon: 'Flag',
      tag: 'Priority',
      tone: 'check',
    })
  const due = visibleTasks(d).filter((t) => t.due < 1440)
  return (
    <>
      <Title
        title={
          <>
            Good afternoon, <em>Lerato.</em>
          </>
        }
        sub="Friday, 13 March 2026 · Theatre manager"
      >
        <Btn icon="UsersRound" onClick={() => modal('team')}>
          On duty
        </Btn>
        <Btn icon="NotebookPen" onClick={() => modal('handover')}>
          Handover
        </Btn>
      </Title>
      <div className="duo manager">
        <div className="column">
          <section className="surface decisions">
            <div className="row apart">
              <h2 className="list-title">
                Decisions & handovers <span className="num">{work.length}</span>
              </h2>
            </div>
            <div>
              {work.map((r) => (
                <button key={r.kind + r.id} className="decision-link" onClick={() => inspect(r.kind, r.id)}>
                  <div className="row apart">
                    <Tag icon={r.icon} tone={r.tone}>
                      {r.tag}
                    </Tag>
                    <Icon name="ArrowUpRight" size={18} />
                  </div>
                  <h3>{r.title}</h3>
                  <small>{r.sub}</small>
                </button>
              ))}
              {!work.length && <Empty title="No decisions waiting" />}
            </div>
          </section>
          <div className="surface">
            <div className="row apart">
              <h2>Duty cover</h2>
              <Arrow onClick={() => go('duty')}>Manage</Arrow>
            </div>
            <Roster />
          </div>
        </div>
        <div className="column">
          <TheatreBand />
          <section className="surface">
            <div className="row apart">
              <h2>Due today</h2>
              <Arrow onClick={() => go('work')}>Team tasks</Arrow>
            </div>
            <div className="due-list">
              {due.map((t) => (
                <button key={t.id} onClick={() => inspect('task', t.id)}>
                  <Avatar id={t.ownerId} size={31} />
                  <span>
                    {t.title}
                    <small>{person(t.ownerId)?.name}</small>
                  </span>
                  <b className={t.due < d.clock ? 'late' : ''}>{time(t.due)}</b>
                </button>
              ))}
              {!due.length && <Empty />}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
export function Duty() {
  return (
    <>
      <Title sub="Theatre 2 · Friday, 13 March" />
      <div className="duo">
        <div className="surface">
          <h2>Duty cover</h2>
          <Roster editable />
        </div>
        <div className="surface">
          <h2>Handover</h2>
          <HandoverNote />
        </div>
      </div>
    </>
  )
}
export function Reviews() {
  const { d, inspect } = useDesk()
  const [tab, set] = useState('all'),
    rows = d.overrides.filter((x) => tab === 'all' || x.state === 'open')
  return (
    <>
      <Title sub="Offers made outside the reserve order" />
      <Tools
        name="Review state"
        value={tab}
        set={set}
        choices={[
          ['all', 'All reviews', d.overrides.length],
          ['open', 'To review', d.overrides.filter((x) => x.state === 'open').length],
        ]}
      />
      <Group labels={['Offered to', 'Opening', 'Clerk', 'Status']}>
        {rows.map((x) => (
          <Item key={x.id}
            icon="Flag"
            title={x.chosen}
            sub={'Skipped ' + x.skipped}
            second={x.opening}
            third={x.by}
            status={<State s={x.state} />}
            click={() => inspect('override', x.id)}
          />
        ))}
      </Group>
    </>
  )
}
export function Override({ id }) {
  const { d, act } = useDesk(),
    x = d.overrides.find((x) => x.id === id),
    [note, set] = useState('')
  return (
    <>
      <SideTitle title="Check reserve order" sub={'Priority review · ' + x.id}>
        <p>
          {x.opening} · {x.by}
        </p>
      </SideTitle>
      <Facts
        items={[
          ['Offered to', x.chosen],
          ['Skipped', x.skipped],
        ]}
      />
      <Notice title="Reason on file" tone="neutral" icon="NotebookPen">
        {x.reason}
      </Notice>
      {x.state === 'open' ? (
        <>
          <Field label="Review note">
            <textarea
              rows={3}
              placeholder="Add a reason to query the offer"
              value={note}
              onChange={(e) => set(e.currentTarget.value)}
            />
          </Field>
          <div className="two">
            <Btn
              disabled={note.trim().length < 5}
              onClick={() => act('reviewOverride', id, 'queried', note.trim())}
            >
              Raise query
            </Btn>
            <Btn kind="primary" onClick={() => act('reviewOverride', id, 'accepted', note.trim())}>
              Accept reason
            </Btn>
          </div>
        </>
      ) : (
        <>
          <State s={x.state} />
          <p>{x.reviewNote}</p>
        </>
      )}
    </>
  )
}
export function Patients() {
  const { d, who, inspect } = useDesk()
  const [q, set] = useState(''),
    [tab, choose] = useState('all')
  const all = casesFor(d)
  const rows = all
    .filter(
      (c) =>
        matches(q, c.id, c.initials, c.eye, c.practice) && (!c.slot ? tab !== 'booked' : tab !== 'waiting'),
    )
    .sort((a, b) => (a.slot?.start ?? Infinity) - (b.slot?.start ?? Infinity))
  return (
    <>
      <Title sub={who.team || who.name + ' · Ophthalmology'} />
      <Tools
        name="Patients"
        choices={[
          ['all', 'All patients', all.length],
          ['booked', 'Booked'],
          ['waiting', 'Waiting'],
        ]}
        value={tab}
        set={choose}
        query={q}
        update={set}
        placeholder="Case or initials"
      />
      <Group labels={['Patient', 'Booking', 'Priority', 'Status']} query={q}>
        {rows.map((c) => (
          <Item key={c.id}
            icon="UserRound"
            title={c.id + ' · ' + c.initials}
            sub={c.eye + ' eye · ' + c.practice}
            second={c.slot ? dayTime(c.slot.start) : 'Unscheduled'}
            third={'Tier ' + c.tier}
            status={
              underReview(d, c.id) ? (
                <Tag tone="held">On hold</Tag>
              ) : !c.slot ? (
                <Tag>Waiting</Tag>
              ) : c.requirements.some((r) => r.state !== 'verified') ? (
                <Tag tone="check">Check</Tag>
              ) : (
                <Tag tone="ready">Ready</Tag>
              )
            }
            click={() => inspect('case', c.id)}
          />
        ))}
      </Group>
    </>
  )
}
export function Schedule() {
  const { d, inspect } = useDesk()
  const tasks = visibleTasks(d, true).filter((t) => t.kind === 'lens')
  const [q, set] = useState('')
  const rows = tasks
    .filter((t) => matches(q, t.caseId, t.detail, t.title))
    .sort((a, b) => d.cases[a.caseId].slot.start - d.cases[b.caseId].slot.start)
  return (
    <>
      <Title sub="Stock requests · Theatre 2">
        <div className="sketch lens-art" />
      </Title>
      <Tools query={q} update={set} placeholder="Lens or request">
        <h2>Booked dates</h2>
      </Tools>
      <Group labels={['Lens request', 'Booking', 'Due', 'Status']} query={q} x="tasks">
        {rows.map((t) => (
          <Item key={t.id}
            icon="ScanEye"
            title={t.caseId}
            sub={t.detail}
            second={dayTime(d.cases[t.caseId].slot.start)}
            third={due(t.due)}
            status={<State s={t.state} />}
            click={() => inspect('task', t.id)}
          />
        ))}
      </Group>
    </>
  )
}
