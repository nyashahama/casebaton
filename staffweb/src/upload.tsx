import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { commandReceipt, errorMessage, facilityPath, isDenied, isInterrupted, json, RequestError, uploadList } from './api'
import type { ImportStatus } from './api'
import { Notice, PageHeading, useSession } from './auth'
import { importProblem } from './presentation'

type Upload = { key: string; manifest: File; roster: File }

function UploadStatus({ importId }: { importId: string }) {
  const { session, recheck } = useSession()
  const [status, setStatus] = useState<ImportStatus | null>(null)
  const result = useRef<HTMLElement>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const path = facilityPath(session, `/imports/${encodeURIComponent(importId)}`)

  // The receipt appears below the file picker on phones. Move to it once,
  // without stealing focus on each poll while the source is being checked.
  const hasReply = Boolean(status || error)
  useEffect(() => {
    if (hasReply) result.current?.focus()
  }, [hasReply])

  useEffect(() => {
    const abort = new AbortController()
    let next: number | undefined
    async function read() {
      try {
        const data = await json<ImportStatus>(path, { signal: abort.signal })
        if (abort.signal.aborted) return
        setStatus(data)
        setError('')
        if (data.state === 'received') next = window.setTimeout(read, 1_000)
      } catch (failure) {
        if (abort.signal.aborted) return
        setStatus(null)
        setError(errorMessage(failure))
        if (isDenied(failure)) void recheck()
      }
    }
    void read()
    return () => { abort.abort(); window.clearTimeout(next) }
  }, [path, recheck, refresh])

  const current = status?.publishedRevision == null ? 'No list is published for this session.' :
    `The worklist is showing revision ${status.publishedRevision}.`

  return <section ref={result} tabIndex={-1} className="panel stack" aria-labelledby="upload-status">
    <div className="section-heading"><h2 id="upload-status">Upload status</h2>
      <button type="button" onClick={() => setRefresh(refresh + 1)}>Refresh status</button></div>
    {error && <Notice tone="error">{error}</Notice>}
    {!status && !error && <p role="status">Loading status…</p>}
    {status && <div aria-live="polite" className="stack condensed">
      <span className="meta">Session {status.sessionId}</span>
      {status.state === 'received' && <Notice>Checking revision {status.submittedRevision}. {current}</Notice>}
      {status.state === 'rejected' && <Notice tone="error">Revision {status.submittedRevision} was rejected. {current}</Notice>}
      {status.state === 'published' && <Notice>Revision {status.submittedRevision} was published. {current}</Notice>}
      {status.problem && <p>{importProblem(status.problem)} Ask the list owner for a corrected export.</p>}
      <Link to="/staff" className="inline-link">Open worklist</Link>
    </div>}
  </section>
}

export function UploadPage({ importId }: { importId?: string }) {
  const { session, recheck } = useSession()
  const navigate = useNavigate()
  const [pending, setPending] = useState<Upload | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)

  if (!session.canImport) return <>
    <PageHeading title="Upload list" />
    <Notice tone="error">Your current grant does not allow list uploads.</Notice>
  </>

  async function submit(command: Upload, recover: boolean) {
    setBusy(true)
    setError('')
    try {
      let receipt
      if (recover) {
        try {
          receipt = await commandReceipt(session, 'import_list', command.key)
        } catch (failure) {
          if (!(failure instanceof RequestError) || failure.status !== 404) throw failure
        }
      }
      receipt ??= await uploadList(session, command.key, command.manifest, command.roster)
      form.current?.reset()
      setPending(null)
      await navigate({ to: '/staff/upload', search: { importId: receipt.importId } })
    } catch (failure) {
      if (isDenied(failure)) {
        form.current?.reset()
        void recheck()
      }
      if (isInterrupted(failure)) {
        setPending(command)
        setError('The upload reply was interrupted. Check its receipt before sending any other revision.')
      } else {
        setPending(null)
        setError(errorMessage(failure))
      }
    } finally {
      setBusy(false)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || pending) return
    const values = new FormData(event.currentTarget)
    const manifest = values.get('manifest')
    const roster = values.get('roster')
    if (!(manifest instanceof File) || !manifest.name || !(roster instanceof File) || !roster.name) return
    void submit({ key: crypto.randomUUID(), manifest, roster }, false)
  }

  return <>
    <PageHeading title="Upload list" description={`Full session export for ${session.sessionId}`} />
    <div className={importId ? 'two-column' : 'upload-start'}>
      <form className="panel stack" onSubmit={onSubmit} ref={form}>
        <h2>Source files</h2>
        <p>Choose the manifest and roster from the same hospital export.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <fieldset className="stack" disabled={busy || pending !== null}>
          <label>Manifest (JSON)<input name="manifest" type="file" accept=".json,application/json" required /></label>
          <label>Roster (CSV)<input name="roster" type="file" accept=".csv,text/csv" required /></label>
          <button type="submit" className="primary">{busy && !pending ? 'Uploading…' : 'Upload list'}</button>
        </fieldset>
        {pending && <button type="button" className="primary" disabled={busy}
          onClick={() => { void submit(pending, true) }}>
          {busy ? 'Checking receipt…' : 'Recover upload receipt'}
        </button>}
      </form>
      {importId && <UploadStatus key={importId} importId={importId} />}
    </div>
  </>
}
