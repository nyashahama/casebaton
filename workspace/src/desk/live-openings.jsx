// Staff actions use the service's screening, priority order and booking receipts.
// The public demo shares the desk controls but has no access to this API.
import { useEffect, useState } from 'react'
import { Desk, Icon, Btn, Notice, Tag, Facts, Step, Field, Empty, Modal, PanelBody, Dates, SideTitle, useDesk } from './ui.jsx'
import { Title, Tools } from './lists.jsx'
import { useStore } from '../data/store'
import { localMinute } from '../data/live'
import { dayLabel, dayTime, longDay, time, when } from '../data/time'
import { canOperate, createScreenedOffer, openingPlace, openingQueue, sameScreening } from '../data/operations'
import { Link, navigate, returnLink, useSearch } from '../router'
import { shiftReturn } from '../roles'
import { CaseVerificationPanel } from '../views/task-actions'
import { sentence, useOperation } from '../views/operation-ui'

const kinds = /** @type {const} */ (['funding', 'clinical', 'anaesthesia', 'resources'])
const recipients = { funding: 'Funding liaison', clinical: 'Clinical owner', anaesthesia: 'Anaesthesia team', resources: 'Pharmacy team' }
const reasons = {
  patient_claimed: 'Patient reserved for another offer',
  resource_claimed: 'Theatre time already reserved',
  contact_hold: 'Contact on hold. Do not call.',
  origin_unverified: 'Check the current booking or waiting-list entry',
  reserve_withdrawn: 'Reserve permission withdrawn',
  origin_ambiguous: 'More than one booking matches',
  origin_needs_review: 'Review the current booking',
  opening_not_earlier: 'This time is no earlier than the current booking',
  preferences_need_review: 'Check recorded contact restrictions',
}
const missing = (c) => kinds.filter((kind) => c.blockers?.includes(kind + '_required'))
const unrequested = (c) => missing(c).filter((kind) => !c.requests?.some((r) => r.kind === kind))
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

/** Minutes in the desk's clock for an instant from the service, and whether it has passed. */
function useClock() {
  const { state, api } = useStore()
  const zone = api.session.timeZone
  return {
    at: (iso) => localMinute(iso, zone),
    passed: (iso) => Date.parse(iso) <= (state.instant ?? Date.now()),
  }
}

/** One command at a time, its failure shown where it was asked for. */
function useRun() {
  const { busy, error, run } = useOperation()
  const failure = error ? (
    <div role="alert">
      <Notice tone="danger">{error}</Notice>
    </div>
  ) : null
  return { busy, run, failure }
}

// The card state on the Openings page.
function status(row, passed) {
  const { opening, offer, handoff } = row
  if (handoff) return ['info', 'Accepted · held', 'View receipt']
  if (offer) return passed(offer.expiresAt) ? ['check', 'Deadline passed', 'Check status'] : ['pending', 'Offer out', 'Record answer']
  if (opening && passed(opening.usableUntil)) return ['check', 'Deadline passed', 'See outcome']
  return ['ready', 'Staffed', 'View reserve list']
}

export function LiveOpenings({ id }) {
  const { state } = useStore()
  const { at, passed } = useClock()
  const [tab, select] = useState('all')
  const [choice, setChoice] = useState(null)
  const target = useSearch().get('candidate')
  const stack = id ? [{ kind: 'opening', id }] : []
  if (id && choice?.parent === id) stack.push(choice)
  useEffect(() => setChoice(null), [id, target])
  const queue = openingQueue(state.operations)
  const rows = [...queue]
  const label = (caseId) => state.cases[caseId]?.label ?? 'Assigned case'
  const unfilled = rows.filter(([, row]) => !row.handoff && status(row, passed)[1] !== 'Deadline passed')
  const held = rows.filter(([, row]) => row.handoff)
  const shown = tab === 'active' ? unfilled : tab === 'held' ? held : rows
  // Back to the work that opened this record: the shift queue, or the case holding its receipt.
  const receipt = id && queue.get(id)?.handoff
  const leave = shiftReturn('/clerk') ?? returnLink({ '/clerk/lists': 'Back to theatre lists' }) ??
    (receipt ? returnLink({ ['/clerk/cases/' + receipt.caseId]: 'Back to case' }) : undefined)
  const close = () => navigate(leave?.to ?? '/clerk/openings')
  const ctx = {
    d: state,
    nav: 'openings',
    stack,
    push: (kind, key, extra = {}) => setChoice({ kind, id: key, ...extra }),
    back: () => setChoice(null),
    clear: close,
  }
  const panel = stack.at(-1)
  return (
    <Desk.Provider value={ctx}>
      <Title sub="Staffed openings and provisional offers">
        <Link className="btn" to="/clerk/lists">
          <Icon name="CalendarDays" size={17} />
          Theatre lists
        </Link>
      </Title>
      {state.operations?.openings === undefined ? (
        <Notice tone="warn">The staffed opening queue is unavailable for this account.</Notice>
      ) : (
        <>
          <Tools name="Opening status" value={tab} set={select} choices={[
            ['all', 'All', rows.length],
            ['active', 'Unfilled', unfilled.length],
            ['held', 'Accepted', held.length],
          ]} />
          <div className="releases">
            {shown.map(([key, row]) => {
              const { opening, offer, handoff } = row
              const [tone, text, action] = status(row, passed)
              const start = opening && at(opening.startsAt)
              const person = handoff ?? offer
              return (
                <Link key={key} to={'/clerk/openings/' + key} rememberOrigin
                  className={'opening-card ' + (tone === 'ready' || tone === 'pending' ? 'active' : '')}>
                  <div className="opening-date">
                    <span>{start !== undefined ? dayLabel(start) : 'Opening'}</span>
                    <b>{start !== undefined ? time(start) : '—'}</b>
                    <small>{openingPlace(opening) || 'Hospital opening'}</small>
                  </div>
                  <div className="op-text">
                    <div className="row">
                      <Tag tone={tone}>{text}</Tag>
                      {person && <strong>{label(person.caseId)}</strong>}
                    </div>
                    <p>
                      {handoff ? 'With the hospital booker. Do not call to confirm.'
                        : offer ? 'Offer expires ' + dayTime(at(offer.expiresAt)) + '.'
                          : opening ? 'Offer by ' + dayTime(at(opening.usableUntil)) + '.' : 'Check the current status.'}
                    </p>
                  </div>
                  <span className="btn">
                    {action}
                    <Icon name="ArrowRight" size={16} />
                  </span>
                </Link>
              )
            })}
            {!shown.length && <Empty title="No staffed openings" />}
          </div>
        </>
      )}
      {panel && (
        <Modal title="Details" close={close} x="detail-dialog">
          <PanelBody key={panel.kind + panel.id}>
            {leave && stack.length === 1 && (
              <Link className="link back-link" to={leave.to}>
                <Icon name="ArrowLeft" size={16} />
                {leave.label}
              </Link>
            )}
            {panel.kind === 'opening' ? <Opening id={panel.id} /> : <Candidate id={panel.id} parent={panel.parent} target={target} />}
          </PanelBody>
        </Modal>
      )}
    </Desk.Provider>
  )
}

/** What the opening needs: its queue row, candidate screen and priority reviews. */
function useOpening(id) {
  const { state, api } = useStore()
  const { opening: detail, candidates, candidatesError, departures, offerHistory, offers, handoffs } = state.operations ?? {}
  const { opening: summary, offer, handoff } = openingQueue(state.operations).get(id) ?? {}
  const opening = summary ?? (detail?.openingId === id ? detail : undefined)
  const first = candidates?.items.find((c) => c.eligible)
  const departureFor = (c) =>
    departures?.find((x) => x.caseId === c.caseId && x.openingVersion === candidates?.openingVersion && !x.offerId)
  const canRequest = canOperate(api, 'create_offer') && offers !== undefined && handoffs !== undefined &&
    !offer && !handoff && candidates?.openingId === id && Date.parse(candidates.usableUntil) > Date.now()
  const canOffer = canRequest && !!candidates.offerWindowMinutes && !!candidates.offersEnabled && !candidates.holdReason
  const offerable = (c) =>
    canOffer && c.eligible && !!c.originObservationId && (first?.caseId === c.caseId || departureFor(c)?.decision === 'approved')
  return { summary, opening, offer, handoff, candidates, candidatesError, departures, offerHistory, first, departureFor, canRequest, canOffer, offerable }
}

// The demo's candidate tag (opening.jsx fitFor), from the live screen.
function fitFor(o, c) {
  if (o.offer?.caseId === c.caseId) return ['pending', 'Offer out']
  const blockers = c.blockers?.filter((b) => !o.candidates.requiredChecks.some((k) => k + '_required' === b))
  if (blockers?.length) return ['check', 'On hold']
  if (c.eligible) {
    if (o.offerable(c)) return ['ready', 'Ready to offer']
    const departure = o.departureFor(c)
    if (departure && !departure.decision) return ['pending', 'Review pending']
    return ['neutral', o.first?.caseId === c.caseId ? 'Eligible' : 'Lower priority']
  }
  const n = c.requests?.length ?? 0
  return n ? ['info', plural(n, 'check', 'checks') + ' requested'] : ['check', 'Checks needed']
}

// Close an expired offer or opening as its deadline passes, as the earlier page did.
function useDeadline(deadline) {
  const { api } = useStore()
  const [expired, expire] = useState()
  useEffect(() => {
    if (!deadline || expired === deadline) return
    const left = Date.parse(deadline) - Date.now()
    if (left > 2_147_483_647) return
    const timer = window.setTimeout(() => {
      expire(deadline)
      api.refresh()
    }, Math.max(0, left))
    return () => window.clearTimeout(timer)
  }, [api, deadline, expired])
}

function Opening({ id }) {
  const { state, api } = useStore()
  const { push } = useDesk()
  const { at } = useClock()
  const o = useOpening(id)
  const { summary, opening, offer, handoff, candidates, candidatesError, offerHistory, first } = o
  const [done, setDone] = useState(null)
  useDeadline(handoff ? undefined : offer?.expiresAt ?? candidates?.usableUntil)
  const target = useSearch().get('candidate')
  const label = (caseId) => state.cases[caseId]?.label ?? 'Assigned case'
  const place = openingPlace(summary)
  const start = summary && at(summary.startsAt)
  const accepted = handoff ?? (done?.moveId && (!offer || offer.offerId === done.offerId) ? { caseId: done.caseId } : null)

  if (accepted)
    return (
      <>
        <SideTitle title="Offer accepted" sub="Provisional offer">
          <p>{[place, start !== undefined && dayTime(start)].filter(Boolean).join(' · ')}</p>
        </SideTitle>
        {done?.moveId && done.caseId === accepted.caseId && (
          <Notice tone="ready" title="Offer accepted">
            Offer accepted. A booking move has been prepared for the hospital booker.{' '}
            {canOperate(api, 'submit_booking_move', 'reconcile_booking_move', 'record_patient_contact', 'authorise_patient_contact') && (
              <Link className="link" to={'/clerk/moves/' + done.moveId}>Open move</Link>
            )}
          </Notice>
        )}
        <Notice tone="held" title={label(accepted.caseId) + ' · With the hospital booker'}>
          The place is held. Do not call to confirm. Wait for the hospital check and a separate contact authorisation.
        </Notice>
        {handoff?.respondedAt && <Facts items={[['Answered', dayTime(at(handoff.respondedAt))]]} />}
        {canOperate(api, 'register_booking_identity') && (
          <>
            <Link className="btn primary" to={`/clerk/lists/intake?step=booking&case=${accepted.caseId}`}>
              Register booking identity
              <Icon name="ArrowRight" size={17} />
            </Link>
            <small>Only after the hospital issues a booking reference.</small>
          </>
        )}
      </>
    )
  if (offer && done?.offerId === offer.offerId) {
    return <Notice tone="info" title="Answer recorded">Refreshing the opening…</Notice>
  }
  if (offer) return <Response key={offer.offerId} o={o} offer={offer} done={setDone} />

  const items = candidates?.items.filter((c) => !target || c.caseId === target) ?? []
  const ready = candidates?.items.filter((c) => o.offerable(c)).length ?? 0
  const previous = offerHistory?.filter((x) => x.state === 'declined' || x.state === 'expired').at(-1)
  return (
    <>
      <SideTitle title="Who can take this slot?" sub="Staffed opening">
        <p>{[place, summary && 'Usable until ' + dayTime(at(summary.usableUntil))].filter(Boolean).join(' · ') || candidates?.serviceDate}</p>
      </SideTitle>
      {done && !done.moveId && (!previous || previous.offerId === done.offerId) && (
        <Notice tone="info" title="Original booking kept">
          Offer declined. The patient keeps their existing place.
        </Notice>
      )}
      {previous && previous.offerId !== done?.offerId && (
        <Notice tone="info" title="Previous offer">
          {label(previous.caseId)} · {sentence(previous.state)}
          {previous.respondedAt ? ' at ' + when(at(previous.respondedAt), state.clock) : ''}.
        </Notice>
      )}
      {candidates?.offersEnabled && !candidates.offerWindowMinutes && (
        <Notice tone="warn">An offer window must be configured before making an offer.</Notice>
      )}
      {candidates?.holdReason && <Notice tone="warn">{sentence(candidates.holdReason)}</Notice>}
      {candidates && !candidates.offersEnabled && <Notice tone="neutral">Offers are paused for this facility.</Notice>}
      {candidatesError ? (
        <Notice tone="warn">{candidatesError}</Notice>
      ) : candidates === undefined ? (
        <Notice tone="neutral">Candidate screening is unavailable for this account.</Notice>
      ) : (
        <section className="candidate-list">
          <div className="section-label row apart">
            <h3 className="minor">{target ? 'Requested checks' : 'Reserve list'}</h3>
            <small>{target ? '' : ready + ' of ' + candidates.items.length + ' ready'}</small>
          </div>
          {items.map((c, index) => {
            const [tone, text] = fitFor(o, c)
            return (
              <button key={c.caseId} className={'candidate ' + tone} onClick={() => push('candidate', c.caseId, { parent: id })}>
                <b>{c.caseLabel}</b>
                <span>{target ? sentence(c.priority) : index + 1 + ' · ' + sentence(c.priority)}</span>
                <Tag tone={tone}>{text}</Tag>
                <Icon name="ChevronRight" size={15} />
              </button>
            )
          })}
          {!items.length && (
            <p>{target ? 'This candidate is no longer in the reserve list for this opening.' : 'No candidates to screen.'}</p>
          )}
          {target && (
            <Link className="link" to={'/clerk/openings/' + id}>
              Show all candidates
            </Link>
          )}
        </section>
      )}
      {!target && (first && o.offerable(first) ? (
        <Btn kind="primary" after="ArrowRight" onClick={() => push('candidate', first.caseId, { parent: id })}>
          Review offer for {first.caseLabel}
        </Btn>
      ) : candidates && !first ? (
        <Notice tone="neutral" title="No eligible patient yet">
          Request the missing checks from a candidate, or keep the opening for the staffing team to review.
        </Notice>
      ) : null)}
      {summary && (
        <div className="byline">
          <span className="who">
            <Icon name="CalendarPlus" size={20} />
            <span>
              <strong>{place || 'Staffed time'}</strong>
              <small>{opening?.state ? sentence(opening.state) : 'Opening'}</small>
            </span>
          </span>
          <small>
            Offer by
            <br />
            <b>{when(at(summary.usableUntil), state.clock)}</b>
          </small>
        </div>
      )}
    </>
  )
}

function Candidate({ id, parent, target }) {
  const { state, api } = useStore()
  const { back } = useDesk()
  const { at } = useClock()
  const o = useOpening(parent)
  const { summary, candidates, opening, departureFor } = o
  useDeadline(candidates?.usableUntil)
  const screened = candidates?.items.find((c) => c.caseId === id)
  // The screen this review began from: an action is refused once it changes.
  const [screen] = useState(candidates)
  const [identity, setIdentity] = useState(false)
  const [explained, setExplained] = useState(false)
  const [form, show] = useState(null)
  const [requested, setRequested] = useState([])
  const [reason, setReason] = useState('')
  const [verifying, verify] = useState(false)
  const { busy, run, failure } = useRun()
  if (!screened || !candidates) return <SideTitle title="Candidate unavailable">
    <p>This candidate is no longer in the reserve list for this opening.</p>
  </SideTitle>
  const asks = unrequested(screened)
  const changed = !screen || !sameScreening(screen, candidates, id) ||
    (form === 'request' && requested.join() !== asks.join())
  const c = state.cases[id]
  const [tone, text] = fitFor(o, screened)
  const allowed = o.offerable(screened)
  const departure = departureFor(screened)
  const permitted = o.canRequest && !changed
  const start = summary && at(summary.startsAt)
  const blockers = screened.blockers?.filter((b) => !candidates.requiredChecks.some((k) => k + '_required' === b))
  const done = () => {
    api.refresh()
    back()
  }
  const offer = () =>
    run(async () => {
      if (target || changed || !o.offerable(screened) || Date.parse(candidates.usableUntil) <= Date.now()) throw new Error('This offer is no longer available. Go back and check the current opening.')
      await createScreenedOffer(api, candidates, screened)
      done()
    })
  const request = () =>
    run(async () => {
      if (!permitted || !asks.length || Date.parse(candidates.usableUntil) <= Date.now()) throw new Error('The required checks changed. Go back and check the current list.')
      await api.post('/openings/{opening}/readiness-requests', { path: { opening: parent }, body: { caseId: id, kinds: asks } })
      show(null)
      api.refresh()
    })
  const ask = () =>
    run(async () => {
      if (target || changed || !o.canOffer || Date.parse(candidates.usableUntil) <= Date.now()) throw new Error('The opening changed. Go back and check the priority order again.')
      await api.post('/openings/{opening}/priority-departures', {
        path: { opening: candidates.openingId }, body: { caseId: id, reason: reason.trim() }, version: candidates.openingVersion,
      })
      show(null)
      api.refresh()
    })
  return (
    <>
      <SideTitle title={allowed ? 'Offer ' + (start !== undefined ? longDay(start).split(' ')[0] : 'this time') + ' to ' + screened.caseLabel : screened.caseLabel} sub="Reserve list">
        <p>
          {sentence(screened.priority)} priority · Waiting since {screened.waitingSince.slice(0, 10)}
        </p>
      </SideTitle>
      {c?.slot && start !== undefined ? (
        <Dates from={c.slot.start} to={start} />
      ) : (
        <Facts items={[
          ['Opening', start !== undefined ? dayTime(start) : candidates.serviceDate],
          ['Current arrangement', c?.slot ? dayTime(c.slot.start) : 'Waiting list'],
        ]} />
      )}
      {changed && (
        <Notice tone="warn" title="The opening changed">
          Check the patient, time, evidence and priority order again before continuing.
        </Notice>
      )}
      <Notice tone={tone} title={text}>
        {blockers?.length ? blockers.map((b) => reasons[b] ?? sentence(b)).join('. ') + '.'
          : allowed ? 'Reply window up to ' + candidates.offerWindowMinutes + ' min, no later than ' + dayTime(at(candidates.usableUntil)) + '.'
            : departure?.decision === 'declined' ? 'Review declined' + (departure.decisionNote ? ' · ' + departure.decisionNote : '') + '.'
              : screened.eligible && o.first?.caseId !== id ? 'A higher-priority patient is eligible for this time.'
                : screened.eligible ? 'Check the opening and offer permissions before proceeding.'
                : 'Opening checks must be verified for this date before an offer.'}
      </Notice>
      <ul className="check-list" aria-label={'Opening checks for ' + screened.caseLabel}>
        {candidates.requiredChecks.map((kind) => {
          const r = screened.requests?.find((x) => x.kind === kind)
          const needed = screened.blockers?.includes(kind + '_required')
          return (
            <li className="check-line" key={kind}>
              <span>
                <strong>{sentence(kind)}</strong>
                <small>
                  {r ? r.ownerName + ' · Due ' + dayTime(at(r.dueAt)) : needed ? (recipients[kind] ?? 'Assigned team') + ' · No request sent' : 'Applies to this date'}
                </small>
              </span>
              <Tag tone={r ? 'info' : needed ? 'check' : 'ready'}>
                {r ? (r.state === 'open' ? 'Requested' : sentence(r.state)) : needed ? 'Needed' : 'Verified'}
              </Tag>
            </li>
          )
        })}
      </ul>
      {failure}
      {target && screened.eligible ? (
        <Link className="btn primary" to={'/clerk/openings/' + parent}>
          Review full priority order
        </Link>
      ) : allowed ? (
        <>
          <div className="fieldgroup">
            <div className="row apart">
              <h3 className="minor row">
                <Icon name="Phone" size={16} />
                Authorised contact
              </h3>
              <small>Hospital source</small>
            </div>
            <Step checked={identity} onChange={setIdentity}>
              Identity checked
            </Step>
            <Step checked={explained} onChange={setExplained}
              sub="The earlier date is provisional until the hospital confirms the move.">
              Both dates explained
            </Step>
          </div>
          <Btn icon="PhoneOutgoing" kind="primary" disabled={busy || changed || !identity || !explained} onClick={offer}>
            Record provisional offer
          </Btn>
        </>
      ) : departure && !departure.decision ? (
        <Notice tone="pending" title="Priority review pending">
          A theatre manager reviews the reason before you can make this offer.
        </Notice>
      ) : screened.eligible && o.canOffer && screened.originObservationId && o.departures !== undefined ? (
        form === 'ask' ? (
          <div className="button-stack">
            <Field label="Reason">
              <textarea rows={3} minLength={10} maxLength={500} value={reason} onChange={(e) => setReason(e.currentTarget.value)}
                placeholder="For example: the higher-priority patient cannot attend at this time, confirmed by their practice." />
            </Field>
            <Btn kind="primary" disabled={busy || changed || reason.trim().length < 10} onClick={ask}>
              Request priority review
            </Btn>
          </div>
        ) : (
          <Btn onClick={() => show('ask')}>{departure?.decision === 'declined' ? 'Ask again' : 'Ask to offer out of order'}</Btn>
        )
      ) : permitted && asks.length ? (
        form === 'request' ? (
          <div className="button-stack">
            <Facts items={asks.map((kind) => [sentence(kind), recipients[kind]])} />
            <small>
              Due by {dayTime(at(candidates.usableUntil))}. The service assigns the current owners. Sending these requests does
              not reserve a place or contact the patient.
            </small>
            <Btn kind="primary" disabled={busy || changed} onClick={request}>
              Send {plural(asks.length, 'request', 'requests')}
            </Btn>
          </div>
        ) : (
          <Btn after="ArrowRight" onClick={() => { setRequested(asks); show('request') }}>
            Request {plural(asks.length, 'check', 'checks')}
          </Btn>
        )
      ) : null}
      {canOperate(api, 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources') &&
        !screened.eligible && opening?.state === 'staffed' && (
          <Btn icon="ClipboardCheck" onClick={() => verify(true)}>
            Record opening evidence
          </Btn>
        )}
      <Link className="slim-link" to={'/clerk/cases/' + id}>
        <Icon name="ClipboardCheck" size={17} />
        View current booking checks
        <Icon name="ChevronRight" size={16} />
      </Link>
      {verifying && (
        <Modal title={'Record opening evidence for ' + screened.caseLabel} close={() => verify(false)}>
          <div className="legacy">
            <CaseVerificationPanel caseId={id} fixedOpeningId={parent} onSaved={() => verify(false)} />
          </div>
        </Modal>
      )}
    </>
  )
}

// The demo's "Did … accept?" (opening.jsx Response). The service records who answered and on
// whose authority; an unanswered offer expires at its deadline, so there is no "No answer".
function Response({ o, offer, done }) {
  const { state, api } = useStore()
  const { at, passed } = useClock()
  const [respondent, setRespondent] = useState('')
  const [authority, setAuthority] = useState('')
  const { busy, run, failure } = useRun()
  const c = state.cases[offer.caseId]
  const name = c?.label ?? 'the patient'
  const start = o.summary && at(o.summary.startsAt)
  const late = passed(offer.expiresAt)
  const can = canOperate(api, 'record_offer_response')
  const record = (decision) =>
    run(async () => {
      if (!can || Date.parse(offer.expiresAt) <= Date.now()) throw new Error('The offer is no longer available. Refresh to check its status.')
      const reply = await api.post('/offers/{offer}/responses', {
        path: { offer: offer.offerId },
        body: { decision, respondentRef: respondent.trim(), authorityRef: authority.trim() },
        version: offer.version,
      })
      done({ offerId: offer.offerId, caseId: offer.caseId, moveId: decision === 'accepted' ? reply.moveId : undefined })
      api.refresh()
    })
  return (
    <>
      <SideTitle title={'Did ' + name + ' accept?'} sub="Provisional offer">
        <p>
          {[name, start !== undefined && longDay(start).split(' ')[0] + ' at ' + time(start), openingPlace(o.summary)].filter(Boolean).join(' · ')}
        </p>
      </SideTitle>
      {c?.slot && start !== undefined ? (
        <Dates from={c.slot.start} to={start} held />
      ) : (
        <Facts items={[['Current arrangement', c ? 'Waiting list' : 'Check the hospital source']]} />
      )}
      {late ? (
        <Notice tone="warn" title="Offer deadline passed">
          Check the opening again.
        </Notice>
      ) : (
        <Notice tone="pending" title={'Offer out until ' + when(at(offer.expiresAt), state.clock)}>
          Keep both dates on hold. Only the hospital can confirm a change.
        </Notice>
      )}
      {failure}
      {!late && can ? (
        <div className="button-stack">
          <Field label="Verified respondent reference">
            <input maxLength={512} value={respondent} onChange={(e) => setRespondent(e.currentTarget.value)} />
          </Field>
          <Field label="Recipient authority reference">
            <input maxLength={512} value={authority} onChange={(e) => setAuthority(e.currentTarget.value)} />
          </Field>
          <Btn kind="primary" icon="Check" disabled={busy || !respondent.trim() || !authority.trim()} onClick={() => record('accepted')}>
            Accepted
          </Btn>
          <Btn disabled={busy || !respondent.trim() || !authority.trim()} onClick={() => record('declined')}>
            Declined
          </Btn>
          <small>An unanswered offer expires at its recorded deadline.</small>
        </div>
      ) : (
        !late && <Notice tone="neutral">The theatre clerk records the answer.</Notice>
      )}
    </>
  )
}
