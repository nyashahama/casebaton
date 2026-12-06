import { Mark } from '@site/components/ui';
import { Icon } from '../ui/ui';
import { Link } from '../router';
import { useStore } from '../data/store';
import { FACILITY, person } from '../data/seed';
import { longDay, time } from '../data/time';
import { roles, roleOrder } from '../roles';

export function SignIn() {
  const { state } = useStore();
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
