import { Mark } from '@site/components/ui';
import { useState } from 'react';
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

function StaffSignIn({ live }: { live: NonNullable<ReturnType<typeof useStore>['live']> }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  return <div className="signin">
    <header className="signin-top"><span className="brand"><Mark size={18} /><span>CaseBaton</span></span></header>
    <main id="main" className="signin-main">
      <div className="signin-head"><h1 className="signin-title">Staff sign-in</h1></div>
      {live.error ? <Notice tone="risk">{live.error} <Btn onClick={live.retry}>Retry</Btn></Notice>
        : live.signInUrl ? <a className="b b-primary b-md" href={live.signInUrl}>Sign in with your hospital account</a>
        : <form className="form" onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setMessage('');
          try {
            await live.signIn(username.trim(), password);
          } catch {
            setMessage('Sign-in failed. Check your username and password and try again.');
          } finally {
            setPassword('');
            setBusy(false);
          }
        }}>
          {message && <Notice tone="risk">{message}</Notice>}
          <Field label="Username"><input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required /></Field>
          <Field label="Password"><input autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></Field>
          <div><Btn type="submit" variant="primary" disabled={busy}>Sign in</Btn></div>
        </form>}
    </main>
  </div>;
}
