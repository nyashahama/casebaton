import type { ReactNode } from 'react';
import type { Session } from '../data/types';
import { calendarDay, dayTime } from '../data/time';
import { replaceSearch, useSearch } from '../router';
import { Empty, Segmented } from '../ui/ui';

type Props = {
  sessions: Session[];
  value: string;
  onChange: (id: string) => void;
  allowAll?: boolean;
};

export function SessionPicker({ sessions, value, onChange, allowAll = false }: Props) {
  if (sessions.length < 2 && !value) return null;
  const label = allowAll ? 'Filter by session' : 'Choose a session';
  const name = (s: Session) => `${dayTime(s.start)} · ${s.theatre}`;
  // A compact day alone is ambiguous for different sessions on the same date.
  if (sessions.length > 5 || new Set(sessions.map(s => s.day)).size !== sessions.length) {
    return <select className="session-select" aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {allowAll && <option value="">All dates</option>}
      {value && !sessions.some(s => s.id === value) && <option disabled value={value}>List unavailable</option>}
      {sessions.map(s => <option key={s.id} value={s.id}>{name(s)}</option>)}
    </select>;
  }
  return <Segmented className="session-picker" label={label} value={value} onChange={onChange} options={[
    ...(allowAll ? [{ value: '', name: 'All dates', label: <strong>All</strong> }] : []),
    ...sessions.map(s => {
      const { weekday, date } = calendarDay(s.start);
      return { value: s.id, label: <><span>{weekday}</span><strong>{date}</strong></>, name: name(s) };
    }),
  ]} />;
}

/** Filter only the lists this role has already been given. */
export function Schedule({ sessions, children }: { sessions: Session[]; children: (s: Session) => ReactNode }) {
  const search = useSearch();
  const id = search.get('session') ?? '';
  const visible = id ? sessions.filter(s => s.id === id) : sessions;
  function choose(value: string) {
    if (value) search.set('session', value);
    else search.delete('session');
    replaceSearch(search);
  }

  return <div className="stack schedule">
    <SessionPicker sessions={sessions} value={id} onChange={choose} allowAll />
    {!visible.length && <Empty title={id ? 'This list is no longer visible' : 'No lists assigned to you'} />}
    {visible.map(children)}
  </div>;
}
