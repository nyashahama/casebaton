import { useState } from 'react'
import { Btn, Who, Step, Field, Feed, Notice, SideTitle, Icon, Dates, due, useDesk } from './ui.jsx'
import { dayTime, time, } from '../data/time'
import { callOutcomeLabel } from '../data/store'
import { liveMove, canCall, person } from './model.js'
export const moveLabels = {
  prepared: 'Both dates held',
  submitted: 'Check both dates',
  unknown: 'Hospital reply missing',
  confirmed: 'Move confirmed',
  rejected: 'Original booking kept',
}
export const moveTone = {
  prepared: 'held',
  submitted: 'info',
  unknown: 'check',
  confirmed: 'ready',
  rejected: 'neutral',
}
export function Move({ id }) {
  const { d, who, push, switchTo } = useDesk()
  const m = d.moves.find((x) => x.id === id),
    c = d.cases[m.caseId],
    s = m.state
  const k = d.calls.find((k) => k.moveId === id)
  const open = liveMove(m),
    mine = m.bookerId === who.id
  const checked = mine && open && Object.values(m.checks).every(Boolean)
  const next = open ? m.bookerId : 'thandi'
  const transfer = () =>
    open
      ? switchTo(next, 'bookings', { kind: 'move', id })
      : switchTo(next, 'today', { kind: 'call', id: k.id })
  return (
    <>
      <SideTitle title={checked ? 'Ready to confirm' : moveLabels[s]} sub={m.id + ' · Hospital booking'}>
        <p>
          {c.id} · {c.initials} · Theatre 2
        </p>
      </SideTitle>
      <Dates from={m.from.start} to={m.to.start} held={open} />
      {checked ? (
        <Notice tone="ready" title="All three checks complete">
          Confirm the move to release the original place and hand the call back to Thandi.
        </Notice>
      ) : (
        open && (
          <Notice tone={s === 'unknown' ? 'warn' : 'held'} icon="LockKeyhole" title="Contact on hold">
            {s === 'unknown'
              ? 'Check the existing hospital record. Do not submit the change again.'
              : s === 'prepared'
                ? 'The patient accepted. Wait for the hospital check before calling to confirm.'
                : 'The change is recorded. Check both dates before the clerk calls.'}
          </Notice>
        )
      )}
      {open && mine ? (
        <BookingCheck m={m} />
      ) : (
        <>
          {open && (
            <div className="handoff">
              <small>Next with</small>
              <Who id={next} size={39} sub={true} />
              <div className="sketch" aria-hidden="true" />
            </div>
          )}
          {!open && k && (
            <Notice
              tone={s === 'confirmed' ? 'ready' : 'info'}
              title={
                s === 'confirmed' ? dayTime(m.to.start) + ' confirmed' : dayTime(m.from.start) + ' unchanged'
              }
            >
              {c.contactHold
                ? 'Contact is on hold.'
                : k.state === 'done'
                  ? 'The clerk recorded the call.'
                  : 'Thandi has a call due at ' + due(k.due) + '.'}
            </Notice>
          )}
          {open || (k && who.role !== 'clerk') ? (
            d.members.find((r) => r.staffId === next)?.status === 'active' ? (
              <Btn kind="primary" after="ArrowRight" onClick={transfer}>
                Switch to {person(next).name.split(' ')[0]}
              </Btn>
            ) : (
              <Notice tone="warn">
                This workspace is suspended. Review the member’s status as site administrator.
              </Notice>
            )
          ) : k ? (
            <Btn after="ArrowRight" kind="primary" onClick={() => push('call', k.id)}>
              {canCall(d, k) ? 'Review call' : 'Call history'}
            </Btn>
          ) : null}
        </>
      )}
      <details className="fold">
        <summary>Move history{m.hospitalRef ? ' · ' + m.hospitalRef : ''}</summary>
        <Feed rows={m.history.slice().reverse()} />
      </details>
    </>
  )
}
function BookingCheck({ m }) {
  const { d, act } = useDesk()
  const [attested, sign] = useState(false),
    [ref, set] = useState('HB-' + (55141 + Number(m.id.slice(2))))
  const [reject, ask] = useState(false)
  const id = m.id
  if (m.state === 'prepared')
    return (
      <>
        <Field label="Hospital reference · example">
          <input value={ref} onChange={(e) => set(e.currentTarget.value)} spellCheck={false} />
        </Field>
        <Step checked={attested} onChange={sign} sub="Use the existing hospital reference for this change.">
          Instruction recorded in the hospital system
        </Step>
        <Btn
          kind="primary"
          disabled={!attested || ref.trim().length < 5}
          after="ArrowRight"
          onClick={() => act('submitMove', id, ref.trim())}
        >
          Record hospital change
        </Btn>
      </>
    )
  const checks = [
    ['destination', 'New booking appears', dayTime(m.to.start)],
    ['origin', 'Original booking released', dayTime(m.from.start)],
    ['linked', 'Both records match', m.caseId + ' · ' + m.hospitalRef],
  ]
  return (
    <>
      <div className="fieldgroup">
        <div className="row apart">
          <h3 className="minor">Hospital record</h3>
          <small>{Object.values(m.checks).filter(Boolean).length} of 3 checked</small>
        </div>
        {checks.map(([key, label, context]) => (
          <Step key={key} checked={m.checks[key]} sub={context} onChange={() => act('toggleMoveCheck', id, key)}>
            {label}
          </Step>
        ))}
      </div>
      {!reject ? (
        <div className="button-stack">
          <Btn
            kind="primary"
            disabled={!Object.values(m.checks).every(Boolean)}
            icon="CheckCheck"
            onClick={() => act('confirmMove', id)}
          >
            Confirm move
          </Btn>
          {m.state !== 'unknown' && !Object.values(m.checks).every(Boolean) && (
            <Btn icon="Clock3" onClick={() => act('markUnknown', id)}>
              No hospital reply
            </Btn>
          )}
          <button className="link" onClick={() => ask(true)}>
            Hospital rejected the change
          </button>
        </div>
      ) : (
        <div className="button-stack">
          <Notice tone="warn" title="Keep the original date?">
            Only record a rejection if the hospital has refused the change. The clerk will get a follow-up
            call.
          </Notice>
          <div className="two">
            <Btn onClick={() => ask(false)}>Go back</Btn>
            <Btn kind="red danger" onClick={() => act('rejectMove', id)}>
              Record rejection
            </Btn>
          </div>
        </div>
      )}
    </>
  )
}
export function Call({ id }) {
  const { d, who, act, push, go, clear, nav } = useDesk()
  const k = d.calls.find((k) => k.id === id),
    c = d.cases[k.caseId]
  const [checked, set] = useState(false),
    [outcome, done] = useState(null)
  const can = who.role === 'clerk' && canCall(d, k),
    last = k.attempts.at(-1)
  const head = c.contactHold
    ? 'Contact on hold'
    : k.state === 'done'
      ? 'Call recorded'
      : outcome
        ? 'Try again at ' + due(k.due)
        : 'Call ' + c.initials
  const record = (s) => {
    act('recordCall', id, s)
    done(s)
    set(false)
  }
  const back = () => (nav === 'today' ? clear() : go('today'))
  return (
    <>
      <SideTitle title={head} sub={can && !outcome ? 'Due ' + due(k.due) : 'Call log'}>
        <p>
          {c.id} · {c.initials} · {c.language}
        </p>
      </SideTitle>
      {can && !outcome ? (
        <>
          <div className="phonecard">
            <small>
              {k.purpose === 'released'
                ? 'Released booking'
                : k.purpose === 'offer'
                  ? 'Date unchanged'
                  : 'Hospital confirmed'}
            </small>
            <h3>{c.slot ? dayTime(c.slot.start) : 'New date needed'}</h3>
            <div className="row">
              <Icon name="Phone" size={16} />
              <strong>{c.phone}</strong>
              <small>Demo call</small>
            </div>
            <span className="sketch" aria-hidden="true" />
          </div>
          <Step
            checked={checked}
            onChange={set}
            sub={checked ? 'Use the wording below.' : 'Check before sharing booking details.'}
          >
            Identity checked
          </Step>
          {checked ? (
            <blockquote className="script">“{k.script}”</blockquote>
          ) : (
            <small className="why">{k.context}</small>
          )}
          <div className="button-stack">
            <Btn
              icon="PhoneCall"
              kind="primary"
              disabled={!checked}
              onClick={() => record('reached_accepted')}
            >
              Reached and confirmed
            </Btn>
            <div className="two">
              <Btn disabled={!checked} onClick={() => record('reached_time')}>
                Needs time
              </Btn>
              <Btn onClick={() => record('no_answer')}>No answer</Btn>
            </div>
            <button className="link" onClick={() => record('wrong_number')}>
              Wrong number
            </button>
          </div>
        </>
      ) : (
        <>
          <Notice
            tone={c.contactHold ? 'check' : k.state === 'retry' ? 'info' : 'ready'}
            title={last ? callOutcomeLabel(last.outcome) : 'Call on hold'}
          >
            {c.contactHold ||
              (k.state === 'retry' ? 'The next attempt is in My work.' : 'The outcome is in the call log.')}
          </Notice>
          {who.role === 'clerk' && (
            <Btn kind="primary" after="ArrowRight" onClick={back}>
              Back to my work
            </Btn>
          )}
        </>
      )}
      {k.attempts.length > 0 && (
        <details className="fold" open={!!outcome || !can}>
          <summary>Call attempts · {k.attempts.length}</summary>
          <Feed
            rows={k.attempts
              .slice()
              .reverse()
              .map((x) => ({ at: x.at, who: x.by, what: callOutcomeLabel(x.outcome) }))}
          />
        </details>
      )}
      {k.moveId && (
        <button className="slim-link" onClick={() => push('move', k.moveId)}>
          <Icon name="ArrowRightLeft" size={16} />
          View booking change
          <Icon name="ChevronRight" size={16} />
        </button>
      )}
    </>
  )
}
