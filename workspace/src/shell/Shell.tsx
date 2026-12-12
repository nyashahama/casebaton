import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Mark } from '@site/components/ui';
import { Btn, Dot, Icon, Modal } from '../ui/ui';
import { ListSearch } from '../ui/ListSearch';
import { Link, navigate, originPath } from '../router';
import { useStore } from '../data/store';
import { AppearanceButton, useAppearance, type Appearance } from './Appearance';
import { needsRecheck, visibleSessions } from '../data/session-status';
import { pendingChange } from '../data/operations';
import { FACILITY, person } from '../data/seed';
import { count, dayLabel, dayTime, time } from '../data/time';
import { roles, roleOrder, useRoute, canOpenCase, type NavItem } from '../roles';
import type { Role } from '../data/types';

export function Shell({ role, children }: { role: Role; children: ReactNode }) {
  const { state, me, api, act } = useStore();
  const { rest } = useRoute();
  const appearance = useAppearance();
  const capabilities = api?.session.capabilities;
  // The live workspace hides pages the account's grants cannot open.
  const meta = { ...roles[role], nav: roles[role].nav.filter((n) => !capabilities || !n.needs || n.needs.some((c) => capabilities.includes(c))) };
  const detail = rest[0] === 'cases' || rest[0] === 'tasks' || (role === 'booker' && rest[0] === 'moves');
  const previous = detail ? originPath() : undefined;
  const here = detail ? meta.nav.find(n => n.to && (previous === `/${role}${n.to}` || previous?.startsWith(`/${role}${n.to}/`)))?.to ?? ''
    : rest[0] ? '/' + rest[0] : '';
  const [navOpen, setNavOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [records, setRecords] = useState(0);
  const drawer = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!navOpen) return;
    const menu = drawer.current!;
    const button = trigger.current;
    const wide = matchMedia('(min-width: 1021px)');
    const close = () => setNavOpen(false);
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (menu.querySelector('.user-pop')) return;
        close();
      }
      if (event.key !== 'Tab') return;
      const options = [...menu.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
      if (!menu.contains(document.activeElement)) {
        event.preventDefault();
        options[0]?.focus();
      } else if (event.shiftKey && document.activeElement === options[0]) {
        event.preventDefault();
        options.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === options.at(-1)) {
        event.preventDefault();
        options[0]?.focus();
      }
    };
    menu.querySelector<HTMLElement>('.drawer-close')?.focus();
    wide.addEventListener('change', close);
    document.addEventListener('keydown', key);
    return () => {
      wide.removeEventListener('change', close);
      document.removeEventListener('keydown', key);
      if (!wide.matches && (menu.contains(document.activeElement) || document.activeElement === document.body)) button?.focus();
    };
  }, [navOpen]);
  useEffect(() => setNavOpen(false), [role]);

  const item = (n: NavItem) => {
    const active = here === n.to;
    const count = n.count?.(state, me);
    return (
      <Link key={n.to} to={`/${role}${n.to}`} className={`nav-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setNavOpen(false)}>
        <Icon name={n.icon} size={17} />
        <span>{n.label}</span>
        {count ? <em className="num">{count}</em> : null}
      </Link>
    );
  };

  return (
    <div className={`ws ${navOpen ? 'nav-open' : ''}`}>
      <a href="#main" className="skip" inert={navOpen}>Skip to content</a>
      <div className="side" id="workspace-nav" ref={drawer} role={navOpen ? 'dialog' : 'complementary'} aria-modal={navOpen || undefined} aria-label="Workspace">
        <div className="side-brand">
          <Mark size={25} /><span>CaseBaton</span>
          <button className="drawer-close" aria-label="Close menu" onClick={() => setNavOpen(false)}><Icon name="x" /></button>
        </div>
        <div className="side-site">
          <span className="side-site-name">{meta.label}</span>
          <span className="side-site-sub">{api?.session.facilityId ?? FACILITY}</span>
        </div>
        <nav className="nav" aria-label="Main">{meta.nav.filter((n) => n.group !== 'more').map(item)}</nav>
        {meta.nav.some((n) => n.group === 'more') && (
          <>
            <p className="side-label">{api ? 'More' : 'Theatre 2'}</p>
            <nav className="nav" aria-label="More">{meta.nav.filter((n) => n.group === 'more').map(item)}</nav>
          </>
        )}
        <UserMenu role={role} appearance={appearance} onRestore={() => {
          setNavOpen(false);
          setRestoring(true);
        }} />
      </div>
      <div className="main-col" inert={navOpen} key={records}>
        <TopBar role={role} appearance={appearance} trigger={<button className="top-menu" ref={trigger} aria-controls="workspace-nav" aria-expanded={navOpen} onClick={() => setNavOpen(true)} aria-label="Open menu"><Icon name="menu" size={18} /></button>} />
        <main id="main" tabIndex={-1} className="main">
          <ListSearch key={here}>{children}</ListSearch>
        </main>
      </div>
      <button className="scrim" aria-hidden="true" onClick={() => setNavOpen(false)} tabIndex={-1} />
      {!api && restoring && <Modal open title="Restore demo records?" onClose={() => setRestoring(false)}
        footer={<><span className="grow" />
          <Btn variant="ghost" onClick={() => setRestoring(false)}>Cancel</Btn>
          <Btn variant="danger" onClick={() => {
            act.reset();
            // Drop drafts tied to records from the previous demo shift.
            setRecords(value => value + 1);
            setRestoring(false);
          }}>Restore records</Btn></>}>
        <p>Restore Friday at 14:08 across all workspaces in this tab. This will discard saved changes and unfinished edits.</p>
      </Modal>}
    </div>
  );
}

function UserMenu({ role, appearance, onRestore }: { role: Role; appearance: Appearance; onRestore: () => void }) {
  const { me, live } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key === 'Escape') ref.current?.querySelector<HTMLButtonElement>('.user-btn')?.focus();
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  return (
    <div className="user" ref={ref} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (!open || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')];
        options[(options.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus();
      }}>
      {open && (
        <div className="user-pop" role="menu" aria-label="Switch workspace">
          <p className="user-pop-label">{live ? "Your workspaces" : "Sign in as"}</p>
          {(live?.session?.roles ?? roleOrder).map((r) => {
            const p = live ? me : person(roles[r].staffId);
            return (
              <button key={r} role="menuitem" aria-current={r === role || undefined} className={`user-pop-item ${r === role ? 'is-on' : ''}`} onClick={() => { setOpen(false); navigate(`/${r}`); }}>
                <span className={`avatar av-${r}`}>{p.initials}</span>
                <span className="user-pop-text"><strong>{roles[r].label}</strong>{!live && <small>{p.name}</small>}</span>
                {r === role && <Icon name="check" size={13} />}
              </button>
            );
          })}
          <div className="user-pop-sep" />
          <button role="menuitem" className="user-pop-item is-quiet" onClick={() => {
            appearance.toggle();
            setOpen(false);
            ref.current?.querySelector<HTMLButtonElement>('.user-btn')?.focus();
          }}><Icon name={appearance.light ? 'moon' : 'sun'} size={15} />{appearance.label}</button>
          {!live && <button role="menuitem" className="user-pop-item is-quiet" onClick={() => {
            ref.current?.querySelector<HTMLButtonElement>('.user-btn')?.focus();
            setOpen(false);
            onRestore();
          }}><Icon name="refresh" size={14} />Restore Friday 14:08 records</button>}
          <button role="menuitem" className="user-pop-item is-quiet" onClick={() => { setOpen(false); if (live) void live.signOut(); else navigate('/'); }}><Icon name="logout" size={14} />Sign out</button>
        </div>
      )}
      <button className="user-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={`avatar av-${role}`}>{me.initials}</span>
        <span className="user-text"><strong>{me.name}</strong><small>{live?.session?.roles.length === 1 ? "Account menu" : "Switch workspace"}</small></span>
        <Icon name="swap" size={14} />
      </button>
    </div>
  );
}

function TopBar({ role, trigger, appearance }: { role: Role; trigger: ReactNode; appearance: Appearance }) {
  const { state, me, api } = useStore();
  const canSearch = !['pharmacy', 'finance', 'admin'].includes(role) && (!api || api.session.capabilities.includes('view_case'));
  const hasLists = roles[role].nav.some(item => item.to === '/lists');
  const lists = hasLists ? visibleSessions(state.sessions, role, me.id, !!api) : [];
  const stale = lists.filter(s => needsRecheck(s, state.clock));
  const oldest = (stale.length ? stale : lists).reduce<typeof lists[number] | undefined>((prior, list) => !prior || list.checkedAt < prior.checkedAt ? list : prior, undefined);
  const zone = api?.session.timeZone ?? 'Africa/Johannesburg';
  const status = oldest && <span className={`top-sync ${stale.length ? 'is-stale' : ''}`} title={`${oldest.theatre} · ${dayLabel(oldest.start)} · Revision ${oldest.version} · Checked ${dayTime(oldest.checkedAt)}`}>
    <Dot tone={stale.length ? 'warn' : 'ok'} />
    {stale.length ? <>{count(stale.length, 'list')} {stale.length === 1 ? 'needs' : 'need'} rechecking</>
      : <>{lists.length === 1 ? 'List checked' : 'Oldest check'} {time(oldest.checkedAt)}</>}
  </span>;
  return <header className="top">
    {trigger}
    <span className="top-role">{roles[role].label}<small>{api?.session.facilityId ?? 'Theatre 2'}</small></span>
    {!canSearch && <span className="top-site"><Icon name="building" size={15} />{api ? `Facility ${api.session.facilityId}` : `${FACILITY} · Theatre 2`}</span>}
    {canSearch && <Search role={role} meId={me.id} />}
    {state.meId && <div className="top-right">
      {oldest && hasLists ? <Link className="status-link" to={`/${role}/lists?session=${oldest.id}`}>{status}</Link> : status}
      <span className="top-clock num" role="group" aria-label="Current time" title={zone}>
        <span>{dayLabel(state.clock)}</span> <strong>{time(state.clock)} {zone === 'Africa/Johannesburg' ? 'SAST' : zone}</strong>
      </span>
    </div>}
    <AppearanceButton appearance={appearance} />
  </header>;
}

function Search({ role, meId }: { role: Role; meId: string }) {
  const { state, api } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const id = useId();
  const query = q.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!query) return [];
    return Object.values(state.cases)
      .filter(c => canOpenCase(role, meId, c))
      .filter(c => (api ? c.label ?? '' : `${c.id} ${c.initials} ${c.practice}`).toLowerCase().includes(query));
  }, [query, state.cases, role, meId, api]);
  const exact = matches.filter(c => (c.label ?? c.id).toLowerCase() === query);
  const results = [...exact, ...matches.filter(c => !exact.includes(c))].slice(0, 6);
  const active = results.findIndex(c => c.id === highlight);
  const expanded = open && !!query;
  const choose = (caseId: string) => {
    setQ('');
    setHighlight(undefined);
    setOpen(false);
    navigate(`/${role}/cases/${caseId}`, true);
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k' ||
        event.defaultPrevented || event.isComposing || input.current?.closest('[inert]') || document.querySelector('dialog:modal, .user-pop')) return;
      const target = event.target;
      if (target instanceof HTMLElement && target !== input.current && (target.isContentEditable || target.closest('input, select, textarea'))) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    if (expanded && active >= 0) document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [active, expanded, id]);
  return <div className="search">
    <Icon name="search" size={17} />
    {!q && <span className="search-short" aria-hidden="true">Find case</span>}
    <input ref={input} type="search" role="combobox" aria-keyshortcuts="Control+k Meta+k" autoComplete="off" spellCheck={false}
      placeholder={api ? 'Search case reference' : 'Search cases by reference or initials'}
      aria-label="Search cases" aria-autocomplete="list" aria-expanded={expanded}
      aria-controls={expanded ? id : undefined} aria-activedescendant={expanded && active >= 0 ? id + '-' + active : undefined}
      value={q}
      onChange={e => { setQ(e.target.value); setOpen(true); setHighlight(undefined); }}
      onFocus={() => setOpen(true)}
      onBlur={() => { setOpen(false); setHighlight(undefined); }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          setOpen(false);
          setHighlight(undefined);
          setQ('');
        } else if (['ArrowDown', 'ArrowUp'].includes(e.key) && results.length) {
          e.preventDefault();
          setOpen(true);
          const next = e.key === 'ArrowDown' ? active + 1 : active <= 0 ? results.length - 1 : active - 1;
          setHighlight(results[next % results.length].id);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (active >= 0) choose(results[active].id);
          else if (exact.length === 1) choose(exact[0].id);
          else setOpen(true);
        }
      }}
    />
    {q ? <button className="search-clear" type="button" aria-label="Clear case search"
      onMouseDown={event => event.preventDefault()} onClick={() => {
        setQ('');
        setHighlight(undefined);
        input.current?.focus();
      }}><Icon name="x" /></button>
      : <kbd aria-hidden="true">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>}
    {expanded && <div className="search-pop">
      <p className="search-none" role="status">
        {api && !state.meId ? 'Loading cases…' : !results.length ? 'No matching case within your access.'
          : matches.length > results.length ? `Showing 6 of ${matches.length} · Refine your search` : `${count(results.length, 'match', 'matches')} · Choose a case`}
      </p>
      <div id={id} role="listbox" aria-label="Matching cases">
        {results.map((c, i) => <div key={c.id} id={id + '-' + i} role="option" aria-selected={active === i}
          className="search-item" onMouseDown={e => e.preventDefault()} onClick={() => choose(c.id)}>
          <span className="ref">{c.label ?? c.id}</span><span>{c.initials && `${c.initials} · `}{c.eye} eye</span>
          <small>{c.slot ? `${dayLabel(c.slot.start)} ${time(c.slot.start)}` : 'Waiting for a date'}</small>
          {(c.contactHold || pendingChange(state, c.id)) && <span className="search-hold"><Icon name="lock" size={12} />Contact on hold</span>}
        </div>)}
      </div>
    </div>}
  </div>;
}
