import { Link, Outlet } from '@tanstack/react-router'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { errorMessage, json, RequestError, request } from './api'
import type { Session } from './api'

const SessionContext = createContext<{ session: Session; recheck: () => Promise<void> } | null>(null)

export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('No staff session')
  return session
}

export function PageHeading({ title, description, children }: {
  title: string; description?: string; children?: React.ReactNode
}) {
  return <header className="page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="heading-actions">{children}</div>}
  </header>
}

export function Notice({ children, tone = 'status' }: { children: React.ReactNode; tone?: 'status' | 'error' }) {
  return <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>
}

function SignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const password = useRef<HTMLInputElement>(null)

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const values = new FormData(form)
    setError('')
    setBusy(true)
    try {
      await request('/v1/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: values.get('username'), password: values.get('password') }),
      })
      form.reset()
      await onSignedIn()
    } catch (failure) {
      setError(failure instanceof RequestError && failure.status === 401
        ? 'Check your username and password.'
        : errorMessage(failure))
      if (password.current) {
        password.current.value = ''
        password.current.focus()
      }
    } finally {
      setBusy(false)
    }
  }

  return <section className="login">
    <PageHeading title="Staff sign-in" description="Use your hospital account to open the theatre worklist." />
    <form className="panel stack" onSubmit={signIn} onInput={() => setError('')}>
      {error && <Notice tone="error"><span id="sign-in-error">{error}</span></Notice>}
      <label>Username<input name="username" autoComplete="username" autoCapitalize="none" required readOnly={busy} /></label>
      <label>Password<input ref={password} name="password" type="password" autoComplete="current-password" required
        readOnly={busy} aria-describedby={error ? 'sign-in-error' : undefined} /></label>
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </section>
}

export function StaffShell() {
  const [session, setSession] = useState<Session | null | undefined>()
  const [sessionError, setSessionError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const generation = useRef(0)
  const checking = useRef<Promise<void> | null>(null)
  const ending = useRef(false)

  const recheck = useCallback(() => {
    if (checking.current) return checking.current
    const started = generation.current
    const check = json<Session>('/v1/session').then((result) => {
      if (started !== generation.current) return
      setSessionError('')
      setSession(result)
    }).catch((error: unknown) => {
      if (started !== generation.current) return
      setSession(null)
      setSessionError(error instanceof RequestError && error.status === 401 ? '' : errorMessage(error))
    }).finally(() => {
      if (checking.current === check) checking.current = null
    })
    checking.current = check
    return check
  }, [])

  useEffect(() => {
    void recheck()
    const refresh = () => { if (!document.hidden && !ending.current) void recheck() }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    const timer = window.setInterval(refresh, 30_000)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.clearInterval(timer)
    }
  }, [recheck])

  async function signOut() {
    if (!session) return
    generation.current++
    checking.current = null
    ending.current = true
    setSigningOut(true)
    try {
      await request('/v1/logout', { method: 'POST', headers: { 'X-CSRF-Token': session.csrfToken } })
      setSession(null)
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) setSession(null)
      else setSessionError('Sign-out could not be confirmed. Try again.')
    } finally {
      ending.current = false
      setSigningOut(false)
    }
  }

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" to="/staff"><span aria-hidden="true" />CaseBaton</Link>
        {session && !signingOut && <nav aria-label="Staff navigation">
          <Link to="/staff" activeOptions={{ exact: true }}>Worklist</Link>
          {session.canImport && <Link to="/staff/upload">Upload list</Link>}
        </nav>}
        {session && <div className="account">
          <span className="identity"><strong>{session.subject}</strong><span>{session.facilityId}</span></span>
          <button type="button" className="quiet" onClick={() => { void signOut() }} disabled={signingOut}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>}
      </div>
    </header>
    <main id="main" tabIndex={-1} className="sheet">
      {sessionError && <Notice tone="error">{sessionError} {!session && <button type="button" onClick={() => { void recheck() }}>Retry</button>}</Notice>}
      {session === undefined && <p role="status">Checking staff session…</p>}
      {session === null && !sessionError && <SignIn onSignedIn={recheck} />}
      {session && !signingOut && !sessionError &&
        <SessionContext.Provider value={{ session, recheck }} key={JSON.stringify([
          session.subject, session.facilityId, session.sessionId, session.csrfToken, session.canImport, session.canVerify,
        ])}>
          <Outlet />
        </SessionContext.Provider>}
    </main>
  </>
}
