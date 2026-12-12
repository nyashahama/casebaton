import { sessionGroups } from '../data/session-status';
import type { ShiftRole } from '../data/shift';
import { useStore } from '../data/store';
import { count, dayLabel, defaultSession, sessionTime, when } from '../data/time';
import { Link, replaceSearch, useSearch } from '../router';
import { Icon } from '../ui/ui';
import { SessionPicker } from './SessionPicker';

export function SessionOverview({ role }: { role: ShiftRole }) {
  const { state, api } = useStore();
  const search = useSearch();
  const { sessions, clock } = state;
  const session = sessions.find(s => s.id === search.get('list')) ?? defaultSession(sessions, clock);
  if (!session || (api && !api.session.capabilities.includes('view_case'))) return null;

  const index = sessions.indexOf(session);
  const path = `/${role}/lists?session=${encodeURIComponent(session.id)}`;
  const groups = sessionGroups(session, state, !!api).filter(group => group.slots.length);
  function choose(id: string) {
    search.set('list', id);
    replaceSearch(search);
  }

  return <section className="session-overview" aria-label="Session overview">
    <header>
      <h2 className="sec-title">Session overview</h2>
      {sessions.length > 1 && <div className="stepper">
        <button aria-label="Previous session" disabled={index === 0} onClick={() => choose(sessions[index - 1].id)}><Icon name="back" /></button>
        <button aria-label="Next session" disabled={index === sessions.length - 1} onClick={() => choose(sessions[index + 1].id)}><Icon name="chevron" /></button>
      </div>}
    </header>
    {sessions.length > 1 && <SessionPicker sessions={sessions} value={session.id} onChange={choose} />}
    <div aria-live="polite" aria-atomic="true">
      <Link className="session-date" to={path}>
        <strong>{dayLabel(session.start)}</strong>
        <span>{count(session.slots.length, api ? 'visible booking' : 'slot')} <Icon name="chevron" size={14} /></span>
      </Link>
      <p>{session.theatre} · {sessionTime(session)}</p>
    </div>
    <div className="session-bar" aria-hidden="true">
      {groups.map(({ status, slots }) => <span key={status} data-status={status} style={{ flexGrow: slots.length }} />)}
    </div>
    {groups.map(({ status, label, slots }) =>
      <Link key={status} className="session-stat" data-status={status} to={`${path}&status=${status}`}>
        <span>{label}</span><strong>{slots.length}</strong><Icon name="chevron" size={14} />
      </Link>)}
    <footer>{session.version ? `Version ${session.version} · Checked` : 'No published list · Observed'} {when(session.checkedAt, clock)}</footer>
  </section>;
}
