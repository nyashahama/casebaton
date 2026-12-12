import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { errorMessage, facilityPath, isDenied, json } from './api'
import type { Worklist } from './api'
import { Notice, PageHeading, useSession } from './auth'
import { dateTime, label, publicationLabel } from './presentation'

export function WorklistPage({ showAll }: { showAll: boolean }) {
  const { session, recheck } = useSession()
  const navigate = useNavigate()
  const [worklist, setWorklist] = useState<(Worklist & { all: boolean }) | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const taskState = showAll ? 'all' : 'unresolved'
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const sessionId = session.sessionId
  const path = facilityPath(session, '/worklist')

  function filter(all: boolean) {
    if (showAll === all) return
    setCursor(null)
    void navigate({ to: '/staff', search: all ? { tasks: 'all' } : {}, replace: true, resetScroll: false })
  }

  useEffect(() => {
    const abort = new AbortController()
    const query = new URLSearchParams({ sessionId, taskState })
    if (cursor) query.set('cursor', cursor)
    setLoading(true)
    setError('')
    json<Worklist>(`${path}?${query}`, { signal: abort.signal }).then((data) => {
      if (!abort.signal.aborted) setWorklist({ ...data, all: taskState === 'all' })
    }).catch((failure: unknown) => {
      if (abort.signal.aborted) return
      setWorklist(null)
      setError(errorMessage(failure))
      if (isDenied(failure)) void recheck()
    }).finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => abort.abort()
  }, [cursor, path, recheck, refresh, sessionId, taskState])

  useEffect(() => {
    const readCurrent = () => setRefresh((value) => value + 1)
    window.addEventListener('focus', readCurrent)
    return () => window.removeEventListener('focus', readCurrent)
  }, [])

  return <>
    <PageHeading title="Theatre worklist" description={`Session ${sessionId}`}>
      <button type="button" disabled={loading} onClick={() => { setCursor(null); setRefresh(refresh + 1) }}>Refresh worklist</button>
      {session.canImport && <Link to="/staff/upload" className="button primary">Upload list</Link>}
    </PageHeading>
    {error && <Notice tone="error">{error}</Notice>}
    {loading && !worklist && <p role="status">Loading worklist…</p>}
    {worklist && <>
      <section className="publication panel" aria-label="Published list" aria-live="polite">
        <div>
          <span className="meta">List status</span>
          <h2>{publicationLabel(worklist.publishedRevision, worklist.publishedRowCount)}</h2>
          {worklist.publishedRevision === null && <p>{session.canImport
            ? 'Upload a manifest and roster from the same export to publish the list.'
            : 'The list owner can publish a hospital export for this session.'}</p>}
          {worklist.publishedRowCount === 0 && <p>Revision {worklist.publishedRevision}. Check any unresolved bookings below.</p>}
        </div>
        {worklist.sourceObservedAt && <div className="source-time">
          <span className="meta">Source observed</span>
          <time dateTime={worklist.sourceObservedAt} title={worklist.sourceObservedAt}>{dateTime(worklist.sourceObservedAt, session.timeZone)}</time>
          {worklist.sourceStatus === 'current' && <span className="tag is-good">Current</span>}
        </div>}
      </section>
      {worklist.sourceStatus === 'stale' && <Notice tone="error">The published list is stale. Ask the list owner for a current export before verifying cover.</Notice>}
      {worklist.sourceStatus === 'needs_review' && <Notice tone="error">The list needs review. Ask the list owner to reconcile affected bookings.</Notice>}
      <section className="tasks" aria-labelledby="task-heading" aria-busy={loading}>
        <div className="section-heading task-heading">
          <h2 id="task-heading">{taskState === 'all' ? 'All tasks' : 'Outstanding tasks'}</h2>
          <div className="view-options" role="group" aria-label="Filter tasks">
            <button type="button" aria-pressed={!showAll} onClick={() => filter(false)}>Outstanding</button>
            <button type="button" aria-pressed={showAll} onClick={() => filter(true)}>All tasks</button>
          </div>
        </div>
        {worklist.all !== showAll && <p className="panel empty" role="status">Loading tasks…</p>}
        {worklist.all === showAll && worklist.items.length === 0 &&
          <p className="panel empty">{taskState === 'all' ? 'No tasks in this view.' : 'No outstanding tasks in this view.'}</p>}
        {worklist.all === showAll && worklist.items.length > 0 && <div className="task-list">
          {worklist.items.map((item) => <article className="task" key={item.taskId}>
            <div>
              <span className="meta">Waiting-list reference</span>
              {item.permittedActions.includes('view_case')
                ? <Link className="inline-link record-id" to="/staff/cases/$caseId"
                  aria-label={`Open case ${item.caseLabel || item.caseId}`}
                  params={{ caseId: item.caseId }} search={{ bookingId: item.bookingId, tasks: showAll ? 'all' : undefined }}>
                  {item.caseLabel || item.caseId} <span aria-hidden="true">→</span>
                </Link>
                : <strong className="record-id">{item.caseLabel || item.caseId}</strong>}
              {item.holdReason && <p className="hold">Hold · {label(item.holdReason)}</p>}
            </div>
            <div><span className="meta">Funding</span><span className={item.fundingStatus === 'verified' ? 'is-good' : 'is-pending'}>{label(item.fundingStatus)}</span></div>
            <div><span className="meta">Task</span><span className="tag">{label(item.taskState)}</span></div>
            <div><span className="meta">Owner</span><span>{item.owner || 'Unassigned'}</span></div>
            <div><span className="meta">Due</span>{item.dueAt
              ? <time dateTime={item.dueAt} title={item.dueAt}>{dateTime(item.dueAt, session.timeZone)}</time>
              : <span>No due time</span>}</div>
          </article>)}
        </div>}
        {worklist.all === showAll && (cursor || worklist.nextCursor) && <div className="heading-actions pagination">
          {cursor && <button type="button" disabled={loading} onClick={() => setCursor(null)}>First page</button>}
          {worklist.nextCursor && <button type="button" disabled={loading} onClick={() => setCursor(worklist.nextCursor)}>Next page</button>}
        </div>}
      </section>
    </>}
  </>
}
