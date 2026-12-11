import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Mark } from '@site/components/ui';
import { Dot, Icon } from '../ui/ui';
import { Link, navigate } from '../router';
import { useStore } from '../data/store';
import { FACILITY, person } from '../data/seed';
import { count, dayLabel, dayTime, time } from '../data/time';
import { roles, roleOrder, useRoute, canOpenCase, type NavItem } from '../roles';
import type { Role } from '../data/types';

export function Shell({ role, children }: { role: Role; children: ReactNode }) {
  const { state, me, api } = useStore();
  const { rest } = useRoute();
  const capabilities = api?.session.capabilities;
  // The live workspace hides pages the account's grants cannot open.
  const meta = { ...roles[role], nav: roles[role].nav.filter((n) => !capabilities || !n.needs || n.needs.some((c) => capabilities.includes(c))) };
  const here = '/' + (rest[0] ?? '');
  const [navOpen, setNavOpen] = useState(false);
  // On narrow screens the sidebar is a drawer; Escape closes it like the user menu.
  useEffect(() => {
    if (!navOpen) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setNavOpen(false); };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [navOpen]);

  const item = (n: NavItem) => {
    const active = n.to === '' ? here === '/' || (rest[0] === 'cases' && n.to === '') || (rest[0] === 'tasks' && n.to === '') : here === n.to;
    const count = n.count?.(state, me);
    return (
      <Link key={n.to} to={`/${role}${n.to}`} className={`nav-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setNavOpen(false)}>
        <Icon name={n.icon} size={15} />
        <span>{n.label}</span>
        {count ? <em className="num">{count}</em> : null}
      </Link>
    );
  };

  return (
    <div className={`ws ${navOpen ? 'nav-open' : ''}`}>
      <a href="#main" className="skip">Skip to content</a>
      <aside className="side" aria-label="Workspace">
        <div className="side-brand">
          <Mark size={16} /><span>CaseBaton</span>
        </div>
        <div className="side-site">
          <span className="side-site-name">{api?.session.facilityId ?? FACILITY}</span>
          <span className="side-site-sub">{api ? meta.label : `Theatre 2 · ${meta.label}`}</span>
        </div>
        <nav className="nav" aria-label="Main">{meta.nav.filter((n) => n.group !== 'more').map(item)}</nav>
        {meta.nav.some((n) => n.group === 'more') && (
          <>
            <p className="side-label">{api ? "More" : "Theatre 2"}</p>
            <nav className="nav" aria-label="More">{meta.nav.filter((n) => n.group === 'more').map(item)}</nav>
          </>
        )}
        <UserMenu role={role} />
      </aside>
      <div className="main-col">
        <TopBar role={role} onMenu={() => setNavOpen((v) => !v)} />
        <main id="main" tabIndex={-1} className="main">{children}</main>
      </div>
      <button className="scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} tabIndex={-1} />
    </div>
  );
}

function UserMenu({ role }: { role: Role }) {
  const { me, act, live } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  return (
    <div className="user" ref={ref}>
      {open && (
        <div className="user-pop" role="menu" aria-label="Switch workspace">
          <p className="user-pop-label">{live ? "Your workspaces" : "Sign in as"}</p>
          {(live?.session?.roles ?? roleOrder).map((r) => {
            const p = live ? me : person(roles[r].staffId);
            return (
              <button key={r} role="menuitem" className={`user-pop-item ${r === role ? 'is-on' : ''}`} onClick={() => { setOpen(false); navigate(`/${r}`); }}>
                <span className={`avatar av-${r}`}>{p.initials}</span>
                <span className="user-pop-text"><strong>{p.name}</strong><small>{roles[r].label}</small></span>
                {r === role && <Icon name="check" size={13} />}
              </button>
            );
          })}
          <div className="user-pop-sep" />
          {!live && <button role="menuitem" className="user-pop-item is-quiet" onClick={() => { setOpen(false); act.reset(); }}><Icon name="refresh" size={14} />Restore Friday 14:08 records</button>}
          <button role="menuitem" className="user-pop-item is-quiet" onClick={() => { setOpen(false); if (live) void live.signOut(); else navigate('/'); }}><Icon name="logout" size={14} />Sign out</button>
        </div>
      )}
      <button className="user-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={`avatar av-${role}`}>{me.initials}</span>
        <span className="user-text"><strong>{me.name}</strong><small>{me.team ?? me.title}</small></span>
        <Icon name="swap" size={14} />
      </button>
    </div>
  );
}

function TopBar({ role, onMenu }: { role: Role; onMenu: () => void }) {
  const { state, me } = useStore();
  const stale = state.sessions.filter((s) => state.clock - s.checkedAt > 12 * 60);
  const latest = Math.max(...state.sessions.map((s) => s.checkedAt));
  return (
    <div className="top">
      <button className="top-menu" onClick={onMenu} aria-label="Open menu"><Icon name="list" size={16} /></button>
      <Search role={role} meId={me.id} />
      <div className="top-right">
        {stale.length > 0 && (
          <span className="top-sync is-stale" title="Not checked against the hospital source for over 12 hours">
            <Dot tone="warn" />{count(stale.length, 'list')} {stale.length === 1 ? 'needs' : 'need'} rechecking
          </span>
        )}
        {Number.isFinite(latest) && <span className="top-sync"><Dot tone={stale.length ? "warn" : "ok"} />Latest list check {dayTime(latest)}</span>}
        {state.meId && <span className="top-clock num" aria-label="Current time">{dayLabel(state.clock)} · {time(state.clock)}</span>}
      </div>
    </div>
  );
}

function Search({ role, meId }: { role: Role; meId: string }) {
  const { state, api } = useStore();
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);
  const allowed = role !== 'pharmacy' && role !== 'finance' && role !== 'admin';
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t || !allowed) return [];
    return Object.values(state.cases)
      .filter((c) => canOpenCase(role, meId, c))
      .filter((c) => `${c.label ?? c.id} ${c.initials} ${c.practice}`.toLowerCase().includes(t))
      .slice(0, 6);
  }, [q, state.cases, role, meId, allowed]);

  return (
    <div className="search">
      <Icon name="search" size={14} />
      <input
        type="search"
        placeholder={allowed ? (api ? 'Search cases by reference' : 'Search cases by reference or initials') : 'Search is limited to your requests'}
        aria-label="Search cases"
        value={q}
        disabled={!allowed}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => window.setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { navigate(`/${role}/cases/${results[0].id}`); setQ(''); } }}
      />
      <kbd className="search-kbd">↵</kbd>
      {focus && q && (
        <div className="search-pop">
          {api && !state.meId ? <p className="search-none">Loading cases…</p>
            : results.length === 0 ? <p className="search-none">No case you can open matches “{q}”.</p> : results.map((c) => (
            <Link key={c.id} to={`/${role}/cases/${c.id}`} className="search-item" onClick={() => setQ('')}>
              <span className="ref num">{c.label ?? c.id}</span><span>{c.initials && `${c.initials} · `}{c.eye} eye</span>
              <small>{c.slot ? `${dayLabel(c.slot.start)} ${time(c.slot.start)}` : 'Waiting for a date'}</small>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
