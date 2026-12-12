import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { errorMessage, facilityPath, getBookingCase, isDenied, isInterrupted, recoverFunding, RequestError, saveFunding } from './api'
import type { BookingCase, FundingSubmission } from './api'
import { Notice, PageHeading, useSession } from './auth'
import { dateTime, label } from './presentation'

type ViewedCase = Awaited<ReturnType<typeof getBookingCase>>
// Keep the original version and command key while a save has no reply.
type Save = { key: string; etag: string; body: FundingSubmission }

function failureReason(error: RequestError) {
  const reasons: Record<string, string> = {
    source_stale: 'The list source is stale. Ask for a current booking observation.',
    source_issue: 'The booking is on hold. Ask the list owner to reconcile it.',
    funding_observation_stale: 'This funding observation is no longer current. Check the scheme record again.',
    unapproved_funding_issuer: 'The site does not accept this funding issuer. Check with the funding lead.',
    missing_proof: 'The approval needs a source reference and complete coverage details.',
    booking_not_current: 'The booking is no longer current. Review the list before verifying funding.',
  }
  const reason = reasons[error.problem.reason ?? ''] ?? 'The funding check still needs evidence.'
  return error.problem.owner ? `${reason} Contact ${error.problem.owner}.` : reason
}

function BookingDetails({ data, stale }: { data: BookingCase; stale: boolean }) {
  const { session } = useSession()
  const funding = data.fundingStatus === 'verified'
    ? `Funding verified for ${dateTime(data.bookingDate, session.timeZone)}`
    : 'Funding needs verification'
  return <section className="panel stack" aria-labelledby="booking-heading">
    <div className="section-heading">
      <h2 id="booking-heading">{stale ? 'Previously reviewed booking' : 'Current booking'}</h2>
      <span className="tag">Version {data.caseVersion}</span>
    </div>
    <p role="status" className={`funding-summary ${!stale && !data.holdReason && data.fundingStatus === 'verified' ? 'is-good' : 'is-pending'}`}>{funding}</p>
    <dl className="facts">
      <div><dt>Booking date</dt><dd>{dateTime(data.bookingDate, session.timeZone)}</dd></div>
      <div><dt>Start time</dt><dd>{dateTime(data.startsAt, session.timeZone)}</dd></div>
      <div><dt>Provider</dt><dd>{data.providerId}</dd></div>
      <div><dt>Plan</dt><dd>{data.planId}</dd></div>
      <div><dt>Procedure</dt><dd>{data.procedure}</dd></div>
      <div><dt>Side</dt><dd>{label(data.side)}</dd></div>
    </dl>
    {data.taskState && <div><span className="meta">Funding task</span>{label(data.taskState)}</div>}
    {data.holdReason && <Notice tone="error">Booking on hold · {label(data.holdReason)}. Ask the list owner to reconcile it.</Notice>}
  </section>
}

function EvidenceHistory({ evidence }: { evidence: BookingCase['evidence'] }) {
  const { session } = useSession()
  if (!evidence.length) return null
  return <section className="panel stack" aria-labelledby="evidence-heading">
    <h2 id="evidence-heading">Recorded funding evidence</h2>
    {evidence.map((item) => <article className="evidence-item" key={item.evidenceId}>
      <div><span className="meta">Source reference</span><strong>{item.sourceRef}</strong></div>
      <div><span className="meta">Issuer</span>{item.issuer}</div>
      <div><span className="meta">Observation</span>{dateTime(item.observedAt, session.timeZone)}</div>
      <div><span className="meta">Coverage dates</span>{dateTime(item.scope.validFrom, session.timeZone)} to {dateTime(item.scope.validThrough, session.timeZone)}</div>
      <div><span className="meta">Scope</span>{item.scope.planId} · {item.scope.providerId} · {item.scope.procedure} · {label(item.scope.side)}</div>
    </article>)}
  </section>
}

export function FundingPage({ caseId, bookingId, showAll }: { caseId: string; bookingId?: string; showAll: boolean }) {
  const { session, recheck } = useSession()
  const [view, setView] = useState<ViewedCase | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const [pending, setPending] = useState<Save | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const feedback = useRef<HTMLDivElement>(null)
  const check = useRef<AbortController | null>(null)
  const submitting = useRef(false)
  // Ignore late replies after the case closes or the liaison loses access.
  const accessGeneration = useRef(0)
  const path = facilityPath(session, `/cases/${encodeURIComponent(caseId)}`)
    + (bookingId ? `?${new URLSearchParams({ bookingId })}` : '')
  const canVerify = session.canVerify

  // Save can be a long way down the page on a phone. Bring the reply and its next action into view.
  useEffect(() => {
    if (error || notice) feedback.current?.focus()
  }, [error, notice])

  const clearRestricted = useCallback(() => {
    accessGeneration.current++
    setPending(null)
    setNotice('')
    setView(null)
  }, [])

  const read = useCallback(async (replace: boolean) => {
    if (!replace && check.current) return
    check.current?.abort()
    const abort = new AbortController()
    check.current = abort
    if (replace) setLoading(true)
    try {
      const current = await getBookingCase(path, abort.signal)
      if (abort.signal.aborted) return
      if (replace) {
        setView(current)
        setStale(false)
      } else if (canVerify && !current.data.permittedActions.includes('verify_funding')) {
        // Keep the reviewed version unless access changes or the liaison reloads it.
        clearRestricted()
        setView(current)
        setStale(false)
      }
    } catch (failure) {
      if (abort.signal.aborted) return
      clearRestricted()
      setError(errorMessage(failure))
      if (isDenied(failure)) void recheck()
    } finally {
      if (check.current === abort) {
        check.current = null
        setLoading(false)
      }
    }
  }, [canVerify, clearRestricted, path, recheck])

  useEffect(() => {
    void read(true)
    const checkAccess = () => { if (!document.hidden) void read(false) }
    window.addEventListener('focus', checkAccess)
    const timer = window.setInterval(checkAccess, 30_000)
    return () => {
      window.removeEventListener('focus', checkAccess)
      window.clearInterval(timer)
      check.current?.abort()
      accessGeneration.current++
    }
  }, [read])

  function reviewBooking() {
    setError('')
    setNotice('')
    setStale(false)
    setView(null)
    void read(true)
  }

  async function submit(command: Save, recover: boolean) {
    if (submitting.current) return
    submitting.current = true
    const generation = accessGeneration.current
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (recover) await recoverFunding(session, caseId, command.etag, command.key, command.body)
      else await saveFunding(session, caseId, command.etag, command.key, command.body)
      if (accessGeneration.current !== generation) return
      setPending(null)
      setNotice(recover ? 'Save receipt recovered. The booking below shows the latest funding status.'
        : 'Funding evidence recorded. The booking below shows the latest status.')
      await read(true)
    } catch (failure) {
      if (accessGeneration.current !== generation) return
      if (isInterrupted(failure)) {
        setPending(command)
        setError('The funding save reply was interrupted. Recover its receipt before starting another save.')
        return
      }
      setPending(null)
      if (failure instanceof RequestError && failure.status === 412) {
        setStale(true)
        setError('The booking changed. Review the current provider before saving.')
      } else if (failure instanceof RequestError && failure.status === 422) {
        setError(failureReason(failure))
      } else if (failure instanceof RequestError && [401, 403, 404].includes(failure.status)) {
        clearRestricted()
        setError(errorMessage(failure))
        void recheck()
        void read(true)
      } else {
        setError(errorMessage(failure))
      }
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!view?.etag || pending || stale || busy) return
    const values = new FormData(event.currentTarget)
    const readField = (field: string) => String(values.get(field) ?? '').trim()
    if (readField('validFrom') > readField('validThrough')) {
      setError('The coverage end must be on or after the coverage start.')
      return
    }
    const command: Save = {
      key: crypto.randomUUID(),
      etag: view.etag,
      body: {
        kind: 'funding', status: 'approved', bookingId: view.data.bookingId,
        issuer: readField('issuer'), sourceRef: readField('sourceRef'), observedAt: readField('observedAt'),
        scope: {
          facilityId: session.facilityId, planId: readField('planId'), providerId: readField('providerId'),
          procedure: readField('procedure'), side: readField('side'),
          validFrom: readField('validFrom'), validThrough: readField('validThrough'),
        },
      },
    }
    void submit(command, false)
  }

  const data = view?.data
  const canRecord = canVerify && data?.permittedActions.includes('verify_funding')
  return <>
    <Link to="/staff" search={showAll ? { tasks: 'all' } : {}} className="inline-link breadcrumb">‹ Worklist</Link>
    <PageHeading title="Case funding">
      {data && <p className="case-reference"><span className="meta">Waiting-list reference</span>{data.caseLabel || data.caseId}</p>}
    </PageHeading>
    {(error || notice) && <div ref={feedback} tabIndex={-1} className="save-feedback stack">
      <Notice tone={error ? 'error' : 'status'}>{error || notice}</Notice>
      {stale && <button type="button" className="primary" onClick={reviewBooking}>Review updated booking</button>}
      {pending && <button type="button" className="primary" disabled={busy}
        onClick={() => { void submit(pending, true) }}>
        {busy ? 'Recovering receipt…' : 'Recover funding receipt'}
      </button>}
    </div>}
    {loading && !data && <p role="status">Loading case…</p>}
    {!data && !loading && <button type="button" onClick={reviewBooking}>Reload case</button>}
    {data && <>
      <div className={canRecord && !stale ? 'two-column' : 'booking-view'}>
        <div className="stack">
          <BookingDetails data={data} stale={stale} />
          {canRecord && !stale && <a className="inline-link form-jump" href="#verification-form">Go to verification form</a>}
          {canRecord && <EvidenceHistory evidence={data.evidence ?? []} />}
        </div>
        {canRecord && !stale && <form className="panel stack" key={view.etag} autoComplete="off" onSubmit={onSubmit}>
          <h2 tabIndex={-1} id="verification-form">Record funding verification</h2>
          <p>Check the scheme record and enter the dates and scope it covers.</p>
          {!view.etag && <Notice tone="error">The case version is unavailable. Reload the case before saving.</Notice>}
          <fieldset className="stack" disabled={busy || loading || pending !== null || !view.etag || Boolean(data.holdReason)}>
            <div className="paired">
              <label>Issuer<input name="issuer" required /></label>
              <label>Source reference<input name="sourceRef" required /></label>
            </div>
            <label>Observed at (with UTC offset)
              <input name="observedAt" required placeholder="YYYY-MM-DDTHH:MM:SS+02:00" autoComplete="off"
                aria-describedby="observation-help"
                pattern={String.raw`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+\-]\d{2}:\d{2})`} />
            </label>
            <small id="observation-help">Include the date, time and offset shown on the scheme record.</small>
            <div className="paired">
              <label>Valid from<input name="validFrom" type="date" required /></label>
              <label>Valid through<input name="validThrough" type="date" required /></label>
            </div>
            <div className="paired">
              <label>Plan<input name="planId" defaultValue={data.planId} required /></label>
              <label>Provider<input name="providerId" defaultValue={data.providerId} required /></label>
            </div>
            <div className="paired">
              <label>Procedure<input name="procedure" defaultValue={data.procedure} required /></label>
              <label>Side<select name="side" defaultValue={data.side} required>
                <option value="left">Left</option><option value="right">Right</option>
              </select></label>
            </div>
            <button type="submit" className="primary">{busy && !pending ? 'Saving…' : 'Save funding verification'}</button>
          </fieldset>
        </form>}
      </div>
    </>}
  </>
}
