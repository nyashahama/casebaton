import { useLayoutEffect } from 'react';
import { useStore } from '../data/store';
import { dayTime } from '../data/time';
import type { Case } from '../data/types';
import { useBase } from '../roles';
import { Link, navigate } from '../router';
import { useStatusFilter } from '../ui/status-filter';
import { useListSearch } from '../ui/ListSearch';
import { Btn, CaseRef, Dot, Empty, Icon, Readiness, Segmented, TableWrap } from '../ui/ui';

// Callers supply the authorised rows in the appropriate order. Only the
// booking category goes in the URL. The search survives a case review in this tab.
export function CaseDirectory({ cases, reserve = false }: { cases: Case[]; reserve?: boolean }) {
  const { api } = useStore();
  const base = useBase();
  const { text, setText, lastCase } = useListSearch();
  useLayoutEffect(() => {
    if (!lastCase.current) return;
    const link = document.getElementById('directory-' + lastCase.current);
    lastCase.current = '';
    link?.focus({ preventScroll: true });
    link?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [lastCase]);
  const term = text.trim().toLowerCase();
  const status = useStatusFilter(['all', 'booked', 'waiting'], 'all');
  const matches = cases.filter(c => !term || [c.label ?? c.id, c.initials].some(s => s?.toLowerCase().includes(term)));
  const booked = matches.filter(c => c.slot);
  const waiting = matches.filter(c => !c.slot);
  const rows = status.value === 'booked' ? booked : status.value === 'waiting' ? waiting : matches;
  if (!cases.length) return <Empty icon="users" title={reserve ? 'No cases on the reserve list' : 'No patients in this list'} />;

  return <>
    <div className="filters directory-filters">
      <Segmented label="Booking status" value={status.value} onChange={status.select} options={[
        { value: 'all', label: 'All', count: matches.length },
        { value: 'booked', label: 'Booked', count: booked.length },
        { value: 'waiting', label: 'Waiting', count: waiting.length },
      ]} />
      <input className="list-search" type="search" aria-label="Filter cases" autoComplete="off" spellCheck={false}
        placeholder={api ? 'Filter by case reference' : 'Filter by case or initials'}
        value={text} onChange={event => setText(event.target.value)} />
      <span className="muted small" role="status">{rows.length} of {cases.length} shown</span>
      {(text || status.value !== 'all') && <Btn size="sm" variant="ghost" onClick={() => {
        setText('');
        status.select('all');
      }}>Clear filters</Btn>}
    </div>
    {!rows.length ? <Empty icon="search" title="No matching cases">Change the booking status or clear the search.</Empty> :
      <TableWrap>
        <table className="table case-directory">
          <thead><tr><th>Case</th><th>Booking</th><th>{api ? 'Priority' : 'Tier'}</th>
            {reserve && <th>Waiting since</th>}{!api && <th>Earlier dates</th>}<th>Readiness</th></tr></thead>
          <tbody>{rows.map(c => {
            const to = `${base}/cases/${c.id}`;
            return <tr key={c.id} className="is-link" onClick={event => {
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
              lastCase.current = c.id;
              if (!event.defaultPrevented && !(event.target as HTMLElement).closest('a')) navigate(to, true);
            }}>
              <td><Link rememberOrigin to={to} id={'directory-' + c.id} className="directory-case">
                <CaseRef c={c} link={false} /><Icon name="chevron" size={13} />
              </Link><span className="cell-note">{c.eye} eye</span></td>
              <td>{c.slot ? dayTime(c.slot.start) : <span className="muted">Waiting{!reserve && c.waitingSince && ` since ${c.waitingSince}`}</span>}</td>
              <td>{c.priority ?? c.tier}</td>
              {reserve && <td>{c.waitingSince}</td>}
              {!api && <td>{c.optIn ? <span className="ok-text"><Dot tone="ok" />Opted in</span> : <span className="muted">Not opted in</span>}</td>}
              <td><Readiness c={c} /></td>
            </tr>;
          })}</tbody>
        </table>
      </TableWrap>}
  </>;
}
