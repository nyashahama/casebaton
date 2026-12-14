import { useState } from 'react'
import {
  Icon,
  Btn,
  Arrow,
  Field,
  Who,
  SideTitle,
  Feed,
  Step,
  Facts,
  Notice,
  Seg,
  due,
  useDesk,
} from './ui.jsx'
import { dayTime, dayLabel, time } from '../data/time'
import {
  incomplete,
  visibleTasks,
  casesFor,
  canCall,
  underReview,
  labels,
  pending,
  person,
} from './model.js'
import { roles } from './structure.js'
import { State } from './lists.jsx'
export function CaseFile({ id }) {
  const { d, who, push } = useDesk(),
    c = casesFor(d).find((x) => x.id === id)
  const [mode, set] = useState('checks')
  if (!c)
    return (
      <>
        <SideTitle title="Case unavailable" />
        <Notice tone="neutral">This record is outside your workspace.</Notice>
      </>
    )
  const previous = d.moves.find((m) => m.caseId === id && m.openingId && m.state === 'confirmed')
  const review = underReview(d, id),
    offer = d.openings.find((o) => pending(o)?.caseId === id)
  const tasks = visibleTasks(d).filter((t) => t.caseId === id),
    call = d.calls.find((k) => k.caseId === id && canCall(d, k))
  const linked = ['clerk', 'manager', 'booker'].includes(who.role),
    clinical = ['surgeon', 'anaesthetist'].includes(who.role)

  const ref = c.slot ? dayTime(c.slot.start) : 'No date booked'
  const show = c.requirements.filter((r) => who.role !== 'anaesthetist' || r.kind === 'anaesthesia')
  return (
    <>
      <SideTitle title={id + ' · ' + c.initials} sub={ref}>
        <p>
          {c.eye} eye · {person(c.surgeonId)?.name}
        </p>
      </SideTitle>
      {c.contactHold && (
        <Notice tone="warn" icon="LockKeyhole" title="Contact on hold">
          {c.contactHold}
        </Notice>
      )}
      {review || offer ? (
        <Notice tone="held" title={review ? 'Both dates held' : 'Offer out'}>
          Wait for a booking outcome.
          {linked && (
            <div>
              <Arrow onClick={() => (review ? push('move', review.id) : push('opening', offer.id))}>
                View {review ? 'move' : 'offer'}
              </Arrow>
            </div>
          )}
        </Notice>
      ) : null}
      {who.role === 'clerk' && call && (
        <Btn kind="primary" icon="Phone" after="ArrowRight" onClick={() => push('call', call.id)}>
          Review call
        </Btn>
      )}
      {!!tasks.length && (
        <div className="related">
          {tasks.map((t) => (
            <button key={t.id} className="linked-task" onClick={() => push('task', t.id)}>
              <div>
                <small>
                  {person(t.ownerId)?.name || t.ownerTeam} · Due {due(t.due)}
                </small>
                <b>{t.title}</b>
              </div>
              <Icon name="ChevronRight" size={17} />
            </button>
          ))}
        </div>
      )}
      <Seg
        name="Case information"
        value={mode}
        set={set}
        choices={[
          ['checks', 'Checks'],
          ['booking', 'Details'],
          ...(clinical ? [] : [['history', 'History']]),
        ]}
      />
      {mode === 'checks' ? (
        <>
          {previous && (
            <Notice tone="ready" title={'New date · ' + dayTime(previous.to.start)}>
              The hospital verified this move. The checks below came from the original booking.
            </Notice>
          )}
          <div className="row apart">
            <h3 className="minor">
              {previous ? 'Original checks' : c.slot ? 'Booking checks' : 'Waiting list checks'}
            </h3>
            <small>
              {show.filter((r) => r.state === 'verified').length} of {show.length} verified
            </small>
          </div>
          <div className="checks">
            {[...show]
              .sort((a, b) => Number(a.state === 'verified') - Number(b.state === 'verified'))
              .map((r) => {
                const ok = r.state === 'verified'
                return (
                  <details key={r.kind} className={'checkline ' + (ok ? 'ready' : 'check')} open={!ok}>
                    <summary>
                      <Icon name={ok ? 'CircleCheck' : 'Clock3'} size={17} />
                      <span>{labels[r.kind] || r.kind}</span>
                      <small>{ok ? 'Verified' : 'Needs check'}</small>
                    </summary>
                    <p>{r.summary.replaceAll(';', '.')}.</p>
                    <small>{[r.verifier || r.owner, r.validFor].filter(Boolean).join(' · ')}</small>
                    {r.source && <small>{r.source}</small>}
                  </details>
                )
              })}
          </div>
        </>
      ) : mode === 'history' ? (
        <Feed rows={c.history.slice().reverse()} />
      ) : (
        <>
          <p>
            {c.procedure} · {c.eye.toLowerCase()} eye
          </p>
          <Facts
            items={[
              ['Booking', ref],
              ['Practice', c.practice],
              ['Priority', 'Tier ' + c.tier],
              ['Waiting since', c.waitingSince],
              ['Earlier dates', c.optIn ? 'Opted in' : 'No opt-in'],
              !clinical && ['Scheme', c.scheme],
              ['Language', c.language],
              ['Record', 'Version ' + c.version],
            ]}
          />
        </>
      )}
    </>
  )
}
export function Released({ id }) {
  const { d, push } = useDesk()
  const slot = d.sessions.flatMap((x) => x.slots).find((s) => s.start === Number(id))
  const m = d.moves.find((m) => m.from.start === slot.start && m.state === 'confirmed')
  const r = d.dispositions.find((r) => r.slotLabel === dayTime(slot.start))
  return (
    <>
      <SideTitle sub="Theatre 2" title="Released place">
        <p>
          {dayTime(slot.start)} · {slot.minutes} minutes
        </p>
      </SideTitle>
      <Notice tone="neutral" title="Returned to the hospital">
        {slot.released?.reason || 'The hospital decides whether to reuse this time.'}
      </Notice>
      {r && (
        <Facts
          items={[
            ['Former place', r.slotLabel],
            ['Outcome', <State s={r.state} />],
            ['Last note', r.note],
          ]}
        />
      )}
      {m && (
        <Btn icon="ArrowRightLeft" onClick={() => push('move', m.id)}>
          Review move
        </Btn>
      )}
    </>
  )
}
export function Exception({ id }) {
  const { d, who, act, inspect, clear, notify } = useDesk()
  const e = d.exceptions.find((x) => x.id === id),
    [choice, set] = useState(e.suggestion ? 'matched' : 'rejected'),
    [note, change] = useState('')
  const can = who.role === 'clerk' && e.state === 'open'
  const save = () => {
    const next = act('resolveException', id, choice, note)
    const other = next.exceptions.find((e) => e.state === 'open')
    if (other) inspect('exception', other.id)
    else {
      clear()
      notify('Both rows reviewed. Import task closed.')
    }
  }
  return (
    <>
      <SideTitle title={'Import row ' + e.row} sub="Wednesday · v11">
        <p>{e.source}</p>
      </SideTitle>
      <Notice tone={can ? 'check' : 'neutral'} title={e.problem}>
        {e.suggestion
          ? 'Check the hospital record before linking these records.'
          : 'Keep the row off the published list until it has a booking reference.'}
      </Notice>
      {can ? (
        <>
          {e.suggestion && (
            <Seg
              name="Row resolution"
              value={choice}
              set={set}
              choices={[
                ['matched', 'Match ' + e.suggestion],
                ['rejected', 'Reject row'],
              ]}
            />
          )}
          {choice === 'matched' ? (
            <Field label="How did you confirm the match?">
              <textarea
                rows={3}
                placeholder="Describe the check using fictional records"
                value={note}
                onChange={(e) => change(e.currentTarget.value)}
              />
            </Field>
          ) : (
            <p>This row will stay outside the published list. The current booking will not change.</p>
          )}
          <Btn
            kind="primary"
            disabled={choice === 'matched' && note.trim().length < 8}
            after="ArrowRight"
            onClick={save}
          >
            {choice === 'matched' ? 'Confirm match' : 'Confirm rejection'}
          </Btn>
        </>
      ) : (
        <>
          <State s={e.state} />
          <p>{e.confirmation}</p>
        </>
      )}
    </>
  )
}
export function Task({ id }) {
  const { d, who, act, push, switchTo } = useDesk()
  const t = visibleTasks(d, true).find((t) => t.id === id),
    [reassign, set] = useState(false)
  if (!t) return <SideTitle title="Task unavailable" />
  const mine = t.ownerId === d.meId,
    open = incomplete(t),
    manager = who.role === 'manager'
  const record = d.cases[t.caseId],
    clinician = roles.find((p) => p.id === t.ownerId)

  const options = d.staff.filter(
    (p) =>
      p.role === t.ownerRole &&
      p.id !== t.ownerId &&
      d.members.find((m) => m.staffId === p.id)?.status === 'active',
  )
  const exc = d.exceptions.filter((e) => e.state === 'open')
  const title = t.kind === 'identity' ? 'Review import rows' : t.title
  return (
    <>
      <SideTitle title={title} sub={id + ' · ' + (open ? 'Due ' + due(t.due) : 'Closed')}>
        {record && (
          <p>
            {record.id}
            {who.role === 'pharmacy' ? '' : ' · ' + record.initials} ·{' '}
            {record.slot ? dayTime(record.slot.start) : 'Unscheduled'}
          </p>
        )}
      </SideTitle>
      <div className="row apart">
        <Who id={t.ownerId} sub={t.ownerTeam} />
        <State s={t.state} />
      </div>
      {open ? (
        <p className="taskcopy">{t.detail}</p>
      ) : (
        <Notice tone="ready" title="Task closed">
          {t.history.at(-1).what}
        </Notice>
      )}
      {open && t.kind === 'identity' ? (
        <div className="related">
          {exc.map((e) => (
            <button key={e.id} className="linked-task" onClick={() => push('exception', e.id)}>
              <div>
                <small>Row {e.row}</small>
                <b>{e.problem}</b>
              </div>
              <Icon name="ChevronRight" size={17} />
            </button>
          ))}
        </div>
      ) : open && t.kind === 'release' ? (
        <Btn kind="primary" after="ArrowRight" onClick={() => push('opening', 'O-2')}>
          Review staffing
        </Btn>
      ) : open && mine ? (
        <ProofForm t={t} c={record} />
      ) : open && clinician && d.members.find((m) => m.staffId === clinician.id)?.status === 'active' ? (
        <Btn after="ArrowRight" onClick={() => switchTo(clinician.id, undefined, { kind: 'task', id })}>
          Switch to {clinician.name}
        </Btn>
      ) : null}
      {manager && options.length > 0 && open && t.kind !== 'identity' && (
        <div className="button-stack">
          <button className="link" onClick={() => set(!reassign)}>
            {reassign ? 'Keep current owner' : 'Reassign task'}
          </button>
          {reassign &&
            options.map((p) => (
              <Btn key={p.id}
                onClick={() => {
                  act('reassign', t.id, p.id)
                  set(false)
                }}
              >
                Assign to {p.name}
              </Btn>
            ))}
        </div>
      )}
      {record && casesFor(d).some((c) => c.id === record.id) && (
        <button className="slim-link" onClick={() => push('case', record.id)}>
          <Icon name="ClipboardCheck" size={16} />
          Open {record.id}
          <Icon name="ChevronRight" size={16} />
        </button>
      )}
      <details className="fold" open={!open}>
        <summary>Task history</summary>
        <Feed rows={t.history.slice().reverse()} />
      </details>
    </>
  )
}
function ProofForm({ t, c }) {
  const { act } = useDesk()
  const [ok, tick] = useState(false),
    [ref, change] = useState(''),
    [note, write] = useState(''),
    [tier, choose] = useState(c?.tier || 1)
  const kind = t.kind,
    lens = kind === 'lens',
    funding = kind === 'funding',
    arrangement = ['patient', 'followup'].includes(kind)
  const fields = ['funding', 'lens', 'anaesthesia', 'clinical', 'priority']
  const example = {
    funding: 'AUTH-88901',
    lens: 'SR-825',
    priority: 'CR-8012',
    clinical: 'CR-4230',
    anaesthesia: 'AN-7032',
  }[kind]
  const name = {
    funding: 'Verify funding',
    lens: 'Record reservation',
    priority: 'Record priority',
    patient: 'Save arrangement',
    followup: 'Record follow-up',
    clinical: 'Record attestation',
    anaesthesia: 'Record attestation',
  }[kind]
  const start = c?.slot?.start
  function save() {
    if (funding)
      act('verifyFunding', t.id, {
        ref,
        from: dayLabel(start),
        to: dayLabel(start + 1440),
        route: 'scheme',
        plan: c.scheme,
      })
    else if (lens) act('recordLens', t.id, 'reserved', ref)
    else if (arrangement) act('recordArrangement', t.id, note.trim())
    else act('attest', t.id, kind, { decision: 'attest', ref, tier })
  }
  return (
    <div className="proof-form">
      {funding && (
        <Facts
          items={[
            ['Scheme', c.scheme],
            ['Example cover', dayLabel(start) + ' – ' + dayLabel(start + 1440)],
          ]}
        />
      )}
      {kind === 'priority' && (
        <Seg
          name="Priority"
          value={tier}
          set={choose}
          choices={[
            [1, 'Tier 1'],
            [2, 'Tier 2'],
            [3, 'Tier 3'],
          ]}
        />
      )}
      {fields.includes(kind) && (
        <div className="button-stack">
          <Field label="Record reference">
            <input placeholder={example} value={ref} onChange={(e) => change(e.currentTarget.value)} />
          </Field>
          <button className="link example" onClick={() => change(example)}>
            Use example {example}
          </button>
        </div>
      )}
      {arrangement && (
        <Field label={kind === 'followup' ? 'Follow-up note' : 'Arrangements'}>
          <textarea
            rows={3}
            value={note}
            placeholder="Use fictional details"
            onChange={(e) => write(e.currentTarget.value)}
          />
        </Field>
      )}
      <Step checked={ok} onChange={tick}>
        {kind === 'priority'
          ? 'I reviewed this priority tier'
          : kind === 'followup'
            ? 'I checked the follow-up note'
            : 'I checked the evidence for this booking'}
      </Step>
      <Btn
        kind="primary"
        disabled={!ok || (arrangement ? note.trim().length < 5 : ref.trim().length < 3)}
        onClick={save}
      >
        {name}
      </Btn>
      {t.state !== 'awaiting_evidence' && (
        <button className="link" onClick={() => act('setTaskState', t.id, 'awaiting_evidence')}>
          Mark as awaiting evidence
        </button>
      )}
    </div>
  )
}
