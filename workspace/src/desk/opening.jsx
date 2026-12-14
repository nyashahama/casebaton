import { useState } from 'react'
import { Icon, Btn, Who, SideTitle, Arrow, Notice, Step, Tag, Dates, Facts, useDesk, due } from './ui.jsx'
import { eligible, pending } from './model.js'
import { time, dayTime, longDay } from '../data/time'
const reasons = {
  'CB-035': 'Funding',
  'CB-029': 'Anaesthesia',
  'CB-032': 'Transport',
  'CB-036': 'No opt-in',
  'CB-041': 'Biometry',
  'CB-021': 'On hold',
}
export const fullDay = (n) => longDay(n).split(' ')[0]
export const offered = {
  accepted: 'Accepted',
  declined: 'Declined',
  no_answer: 'No answer',
  pending: 'Offer out',
}
const contact = (s) => s?.replace('; the opening', '. The opening').replace('; surgeon', '. Surgeon')
export function fitFor(d, o, r) {
  const a = o.offers.find((a) => a.caseId === r.caseId)
  if (a)
    return [
      a.state === 'accepted' ? 'ready' : a.state === 'pending' ? 'pending' : 'neutral',
      offered[a.state],
    ]
  if (eligible(d, o).some((x) => x.caseId === r.caseId)) return ['ready', 'Ready to offer']
  if (r.fit === 'ready') return ['neutral', pending(o) ? 'Wait' : 'Not open']
  return [r.fit === 'not_opted_in' ? 'neutral' : 'check', reasons[r.caseId] || 'Review']
}
export function Opening({ id }) {
  const { d, who, push, inspect } = useDesk()
  const o = d.openings.find((o) => o.id === id),
    a = pending(o)
  const [first] = eligible(d, o),
    c = first && d.cases[first.caseId]
  const prev = o.offers.at(-1)
  const move = d.moves.find((m) => m.openingId === id)
  if (move)
    return (
      <>
        <SideTitle title="Offer accepted" sub={dayTime(o.start)} />
        <Notice tone="info" title={move.caseId}>
          The hospital booking is tracked in Moves.
        </Notice>
        <Btn kind="primary" after="ArrowRight" onClick={() => inspect('move', move.id)}>
          Review move
        </Btn>
      </>
    )
  if (a) return <Response o={o} a={a} />
  if (o.state !== 'approved') return <Release o={o} />
  const clerk = who.role === 'clerk'
  const to = d.sessions.find((x) => x.id === o.sessionId)
  return (
    <>
      <SideTitle sub={o.minutes + ' min · Theatre 2'} title="Who can take this slot?">
        <p>
          {dayTime(o.start)}–{time(o.start + o.minutes)}
        </p>
      </SideTitle>
      {prev && (
        <Notice tone="info" title="Original booking kept">
          {d.cases[prev.caseId].initials} · {offered[prev.state]} at {time(prev.respondedAt)}. The slot is
          still open.
        </Notice>
      )}
      <section className="candidate-list">
        <div className="section-label row apart">
          <h3 className="minor">Reserve list</h3>
          <small>
            {eligible(d, o).length} of {o.candidates.length} ready
          </small>
        </div>
        {o.candidates.map((r) => {
          const record = d.cases[r.caseId],
            [tone, label] = fitFor(d, o, r)
          return (
            <button key={r.caseId} className={'candidate ' + tone} onClick={() => push('candidate', record.id, { parent: id })}>
              <b>{record.id}</b>
              <span>{record.initials}</span>
              <Tag tone={tone}>{label}</Tag>
              <Icon name="ChevronRight" size={15} />
            </button>
          )
        })}
      </section>
      {first && clerk ? (
        <Btn kind="primary" after="ArrowRight" onClick={() => push('candidate', c.id, { parent: id })}>
          Review offer for {c.initials}
        </Btn>
      ) : !first ? (
        <Notice tone="neutral" title="No eligible patient left">
          Keep the opening for the staffing team to review.
        </Notice>
      ) : (
        <Notice tone="info">The theatre clerk can make an offer.</Notice>
      )}
      <div className="byline">
        <Who id={to.surgeonId} sub="Theatre 2" />
        <small>
          Offer by
          <br />
          <b>{due(o.latestOffer)}</b>
        </small>
      </div>
      <details className="fold">
        <summary>Why is this slot open?</summary>
        <p>{o.reason}.</p>
        <small>
          Reported by {o.reportedBy} · {dayTime(o.reportedAt)}
          <br />
          Approved by {o.approvedBy} · {dayTime(o.approvedAt)}
        </small>
        {clerk && d.calls.some((k) => k.caseId === o.releasedCaseId) && (
          <Arrow onClick={() => push('call', d.calls.find((k) => k.caseId === o.releasedCaseId).id)}>
            See the original patient’s call
          </Arrow>
        )}
      </details>
    </>
  )
}
export function Candidate({ id, parent }) {
  const { d, who, push, act, inspect } = useDesk()
  const [identity, setIdentity] = useState(false),
    [explained, setExplained] = useState(false)
  const o = d.openings.find((x) => x.id === parent),
    c = d.cases[id]
  const r = o.candidates.find((x) => x.caseId === id),
    [tone, label] = fitFor(d, o, r)
  const allowed = eligible(d, o).some((a) => a.caseId === id) && who.role === 'clerk'
  const prev = o.offers.find((f) => f.caseId === id)
  const offer = () => {
    act('makeOffer', o.id, id, 'Staffed phone call')
    inspect('opening', o.id)
  }
  return (
    <>
      <SideTitle
        title={allowed ? 'Offer ' + fullDay(o.start) + ' to ' + c.initials : c.id + ' · ' + c.initials}
        sub="Reserve list"
      >
        <p>
          {allowed ? c.id + ' · ' : ''}
          {c.language} · {c.eye} eye
        </p>
      </SideTitle>
      {c.slot ? (
        <Dates from={c.slot.start} to={o.start} />
      ) : (
        <Facts
          items={[
            ['Opening', dayTime(o.start)],
            ['Waiting since', c.waitingSince],
          ]}
        />
      )}
      <Notice tone={tone} title={label}>
        {prev ? 'Recorded by ' + prev.by + ' at ' + time(prev.at) + '.' : contact(r.reason)}
      </Notice>
      {allowed ? (
        <>
          <div className="fieldgroup">
            <div className="row apart">
              <h3 className="minor row">
                <Icon name="Phone" size={16} />
                {c.phone}
              </h3>
              <small>Demo call</small>
            </div>
            <Step checked={identity} onChange={setIdentity}>
              Identity checked
            </Step>
            <Step
              checked={explained}
              onChange={setExplained}
              sub="The earlier date is provisional until the hospital confirms the move."
            >
              Both dates explained
            </Step>
          </div>
          <Btn icon="PhoneOutgoing" kind="primary" disabled={!identity || !explained} onClick={offer}>
            Record provisional offer
          </Btn>
        </>
      ) : null}
      <button className="slim-link" onClick={() => push('case', c.id)}>
        <Icon name="ClipboardCheck" size={17} />
        View current booking checks
        <Icon name="ChevronRight" size={16} />
      </button>
    </>
  )
}
function Response({ o, a }) {
  const { d, who, act, inspect } = useDesk(),
    c = d.cases[a.caseId]
  function record(outcome) {
    const next = act('respondOffer', o.id, outcome)
    if (outcome === 'accepted') inspect('move', next.moves[0].id)
    else inspect('opening', o.id)
  }
  return (
    <>
      <SideTitle title={'Did ' + c.initials + ' accept?'} sub="Provisional offer">
        <p>
          {c.id} · {fullDay(o.start)} at {time(o.start)}
        </p>
      </SideTitle>
      <Dates from={c.slot.start} to={o.start} held />
      <Notice tone="pending" title={'Offer out until ' + time(a.expires)}>
        Keep both dates on hold. Only the hospital can confirm a change.
      </Notice>
      <Facts
        items={[
          ['Recorded by', a.by],
          ['Offered at', time(a.at)],
          ['Method', a.method],
        ]}
      />
      {who.role === 'clerk' ? (
        <div className="button-stack">
          <Btn kind="primary" icon="Check" onClick={() => record('accepted')}>
            Accepted
          </Btn>
          <div className="two">
            <Btn onClick={() => record('declined')}>Declined</Btn>
            <Btn onClick={() => record('no_answer')}>No answer</Btn>
          </div>
        </div>
      ) : (
        <Notice tone="neutral">The theatre clerk records the answer.</Notice>
      )}
    </>
  )
}
function Release({ o }) {
  const { who, d, act, notify, clear, switchTo } = useDesk()
  const manager = who.role === 'manager',
    reported = o.state === 'reported'
  const [reason, set] = useState(''),
    [returning, show] = useState(false)
  const labels = {
    room: 'Theatre and equipment',
    surgeon: 'Surgeon available',
    anaesthesia: 'Anaesthesia cover',
    recovery: 'Recovery capacity',
  }
  const approve = () => {
    act('approveOpening', o.id, o.minutes, o.latestOffer)
    clear()
    notify('Opening ready for the reserve list')
  }
  return (
    <>
      <SideTitle title={reported ? 'Staffing review' : 'Returned to hospital'} sub="Release">
        <p>
          {dayTime(o.start)} · {o.minutes} min
        </p>
      </SideTitle>
      <Notice tone="staffing" title={reported ? 'Awaiting manager approval' : 'Unavailable for offers'}>
        {o.reason}.
      </Notice>
      <div className="fieldgroup">
        {Object.keys(o.checks).map((k) => (
          <Step key={k}
            checked={o.checks[k]}
            disabled={!manager || !reported}
            onChange={() => act('toggleOpeningCheck', o.id, k)}
          >
            {labels[k]}
          </Step>
        ))}
      </div>
      {reported ? (
        manager ? (
          <>
            <Btn
              kind="primary"
              after="ArrowRight"
              disabled={!Object.values(o.checks).every(Boolean)}
              onClick={approve}
            >
              Approve {o.minutes} minutes
            </Btn>
            {!returning ? (
              <button className="link" onClick={() => show(true)}>
                Return to hospital
              </button>
            ) : (
              <div className="button-stack">
                <textarea
                  rows={2}
                  aria-label="Reason for returning"
                  placeholder="Reason for returning"
                  value={reason}
                  onChange={(e) => set(e.currentTarget.value)}
                />
                <Btn
                  disabled={reason.trim().length < 5}
                  onClick={() => {
                    act('returnOpening', o.id, reason)
                    clear()
                    notify('Release returned to hospital')
                  }}
                >
                  Confirm return
                </Btn>
              </div>
            )}
          </>
        ) : (
          <div className="transfer">
            <Who id="lerato" sub="Reviews this release" />
            <Btn
              after="ArrowRight"
              disabled={d.members.find((m) => m.staffId === 'lerato')?.status !== 'active'}
              onClick={() => switchTo('lerato', 'releases', { kind: 'opening', id: o.id })}
            >
              Switch to Lerato
            </Btn>
          </div>
        )
      ) : (
        <p>{o.note}</p>
      )}
    </>
  )
}
