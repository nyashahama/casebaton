import { TheatreLight } from '@site/components/Light';
import { Mark } from '@site/components/ui';
import '@site/styles/light.css';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ApiError } from '../data/api';
import { Btn, Field, Icon, Notice } from '../ui/ui';
import { Link } from '../router';
import { useStore } from '../data/store';
import { FACILITY, person } from '../data/seed';
import { longDay, time } from '../data/time';
import { roles, roleOrder } from '../roles';

export function SignIn() {
  const { state, live } = useStore();
  if (live) return <StaffSignIn live={live} />;
  return (
    <div className="signin">
      <TheatreLight variant="page" />
      <header className="signin-top">
        <span className="brand"><Mark size={18} /><span>CaseBaton</span></span>
        <span className="signin-clock num">{longDay(state.clock)} · {time(state.clock)}</span>
      </header>
      <main id="main" className="signin-main">
        <div className="signin-head">
          <p className="eyebrow"><Icon name="building" size={13} />{FACILITY} · Theatre 2</p>
          <h1 className="signin-title">Choose who to sign in as</h1>
          <p className="signin-lede">Each person sees the workspace their role allows. Work handed on in one workspace is waiting in the next, so you can follow a case from release to the patient’s call.</p>
        </div>
        <ul className="signin-grid">
          {roleOrder.map((r) => {
            const meta = roles[r];
            const p = person(meta.staffId);
            const count = meta.nav.find((n) => n.count)?.count?.(state, p) ?? 0;
            return (
              <li key={r}>
                <Link to={`/${r}`} className="signin-card">
                  <span className="signin-card-top">
                    <span className={`avatar av-${r}`}>{p.initials}</span>
                    <span className="signin-who"><strong>{p.name}</strong><small>{meta.label}{p.team ? ` · ${p.team}` : ''}</small></span>
                    {count > 0 && <span className="signin-count num">{count}</span>}
                  </span>
                  <span className="signin-blurb">{meta.blurb}</span>
                  <span className="signin-go">Open workspace<Icon name="chevron" size={12} /></span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="signin-foot"><Icon name="lock" size={12} />Every patient, staff member and the facility shown here are fictional. Changes last until you close this tab.</p>
      </main>
    </div>
  );
}

type Live = NonNullable<ReturnType<typeof useStore>['live']>;

// Why the server sent the browser back here. The staff service sets these after a
// refused hospital sign-in (internal/staff/facility_login.go) or a sign-out.
const reasons: Record<string, { title: string; body: ReactNode; tone: 'warn' | 'risk' | 'info' }> = {
  expired: { tone: 'warn', title: 'That sign-in took too long', body: 'The sign-in link is only valid for five minutes and can be used once. Start again to get a fresh one.' },
  mfa_required: { tone: 'warn', title: 'Your second factor is needed', body: 'The hospital sign-in finished without the multi-factor check this service requires. Start again and complete the extra step when you are asked.' },
  not_registered: { tone: 'risk', title: 'This account isn’t set up here yet', body: 'Your hospital account signed in, but it isn’t a CaseBaton member at this facility. Ask your site administrator to invite you, then sign in with the email address they used.' },
  failed: { tone: 'risk', title: 'Sign-in didn’t complete', body: 'The hospital sign-in was refused or interrupted. Try again. If it keeps happening, tell your site administrator.' },
  signed_out: { tone: 'info', title: 'You’re signed out', body: 'Your session has ended on this device.' },
};

function readReason() {
  return new URLSearchParams(window.location.search).get('signin') ?? '';
}

/** Remove the reason from the address so a reload starts a normal sign-in. */
function clearReason() {
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
}

/** The shared frame: brand, the site's theatre lamp and one centred column. */
function AuthFrame({ lamp = 'page', children, foot }: { lamp?: 'page' | 'standby' | 'off'; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="auth">
      <TheatreLight variant={lamp} />
      <header className="auth-top"><span className="brand"><Mark size={18} /><span>CaseBaton</span></span></header>
      <main id="main" className="auth-main" tabIndex={-1}>
        <div className="auth-panel">{children}</div>
      </main>
      {foot && <footer className="auth-foot">{foot}</footer>}
    </div>
  );
}

function AuthHead({ eyebrow, title, children }: { eyebrow?: ReactNode; title: string; children?: ReactNode }) {
  return <div className="auth-head">
    {eyebrow && <p className="eyebrow">{eyebrow}</p>}
    <h1 className="auth-title">{title}</h1>
    {children && <p className="auth-lede">{children}</p>}
  </div>;
}

/** While the service checks for an existing session. */
export function CheckingSession() {
  return <AuthFrame lamp="standby">
    <div className="auth-checking" role="status">
      <span className="auth-spinner" aria-hidden="true" />
      <span>Checking your session…</span>
    </div>
  </AuthFrame>;
}

/** Signed in, but no role grants a workspace yet. */
export function NoWorkspace({ name, onSignOut }: { name: string; onSignOut: () => void }) {
  return <AuthFrame lamp="standby" foot={<><Icon name="shield" size={12} />Roles are given by your site administrator in Members.</>}>
    <AuthHead eyebrow={<><Icon name="users" size={13} />Signed in as {name}</>} title="No workspace is assigned to you yet">
      Your account is active, but it has no role at this facility. Ask your site administrator to assign one, then sign in again.
    </AuthHead>
    <div className="auth-actions"><Btn size="md" icon="logout" className="auth-cta" onClick={onSignOut}>Sign out</Btn></div>
  </AuthFrame>;
}

function StaffSignIn({ live }: { live: Live }) {
  const [reason, setReason] = useState(readReason);
  const known = reasons[reason];
  const facility = Boolean(live.signInUrl);
  const again = () => { clearReason(); setReason(''); };

  if (live.error) {
    return <AuthFrame lamp="off" foot={<><Icon name="alert" size={12} />If this continues, tell your site administrator.</>}>
      <AuthHead eyebrow={<><Icon name="pulse" size={13} />Staff service</>} title="CaseBaton can’t be reached">
        The staff service didn’t answer. Everything you saved before is kept on the server.
      </AuthHead>
      <div className="auth-actions"><Btn variant="primary" size="md" icon="refresh" className="auth-cta" onClick={live.retry}>Try again</Btn></div>
    </AuthFrame>;
  }

  const foot = facility
    ? <><Icon name="lock" size={12} />Your hospital checks your identity and second factor. Sessions last up to eight hours.</>
    : <><Icon name="lock" size={12} />Local rehearsal on fictional records. Run <code>make staff-accounts</code> for the passwords.</>;
  return <AuthFrame foot={foot}>
    <AuthHead eyebrow={<><Icon name="building" size={13} />{facility ? 'Staff workspace' : 'Staff rehearsal'}</>}
      title={live.ended ? 'Your session has ended' : known && reason === 'signed_out' ? known.title : 'Sign in to CaseBaton'}>
      {live.ended ? (facility ? 'For safety, sessions end after eight hours or when your hospital sign-in expires. Sign in again to carry on.' : 'For safety, sessions end after eight hours or when an administrator signs you out. Sign in again to carry on.')
        : known && reason === 'signed_out' ? known.body
        : facility ? 'Use your hospital account. You’ll be asked for your second factor.'
        : 'Use the rehearsal account for the role you want to try.'}
    </AuthHead>
    {known && reason !== 'signed_out' && <Notice tone={known.tone} icon={known.tone === 'risk' ? 'alert' : 'clock'}>
      <strong className="auth-notice-title">{known.title}</strong>{known.body}
    </Notice>}
    {facility ? <HospitalSignIn url={live.signInUrl!} onStart={again} label={known || live.ended ? 'Sign in again' : 'Continue with hospital sign-in'} />
      : <PasswordSignIn live={live} onStart={again} />}
  </AuthFrame>;
}

function HospitalSignIn({ url, label, onStart }: { url: string; label: string; onStart: () => void }) {
  const [leaving, setLeaving] = useState(false);
  // Returning with the browser's back button restores this page from cache. Reset it.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => { if (event.persisted) setLeaving(false); };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  return <div className="auth-actions">
    <a className={`b b-primary b-md auth-cta${leaving ? ' is-busy' : ''}`} href={url} aria-disabled={leaving}
      onClick={(event) => { if (leaving) { event.preventDefault(); return; } onStart(); setLeaving(true); }}>
      {leaving ? <><span className="auth-spinner" aria-hidden="true" />Opening hospital sign-in…</> : <><Icon name="shield" size={13} />{label}</>}
    </a>
  </div>;
}

function PasswordSignIn({ live, onStart }: { live: Live; onStart: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const passwordRef = useRef<HTMLInputElement>(null);
  const checkCaps = (event: KeyboardEvent<HTMLInputElement>) => setCaps(event.getModifierState?.('CapsLock') ?? false);
  return <form className="auth-form" noValidate onSubmit={async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) { setMessage('Enter your username and password.'); return; }
    onStart();
    setBusy(true);
    setMessage('');
    try {
      await live.signIn(username.trim(), password);
    } catch (failure) {
      setMessage(failure instanceof ApiError && failure.status === 401
        ? 'That username and password don’t match. Check them and try again.'
        : 'The staff service didn’t answer. Try again in a moment.');
      setPassword('');
      passwordRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }}>
    {message && <Notice tone="risk">{message}</Notice>}
    <Field label="Username">
      <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={username}
        aria-invalid={Boolean(message) || undefined} onChange={(event) => setUsername(event.target.value)} disabled={busy} />
    </Field>
    <Field label="Password" hint={caps ? <span className="auth-caps"><Icon name="alert" size={11} />Caps Lock is on</span> : undefined}>
      <span className="auth-password">
        <input ref={passwordRef} name="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password}
          aria-invalid={Boolean(message) || undefined} onChange={(event) => setPassword(event.target.value)}
          onKeyUp={checkCaps} onKeyDown={checkCaps} disabled={busy} />
        <button type="button" className="auth-reveal" onClick={() => setShow((value) => !value)} aria-pressed={show}
          aria-label={show ? 'Hide password' : 'Show password'}><Icon name="eye" size={14} /></button>
      </span>
    </Field>
    <Btn type="submit" variant="primary" size="md" className="auth-cta" disabled={busy}>
      {busy ? <><span className="auth-spinner" aria-hidden="true" />Signing in…</> : 'Sign in'}
    </Btn>
  </form>;
}
