import { useState } from 'react';
import { useStatusFilter } from '../ui/status-filter';
import { Btn, Empty, Stats } from '../ui/ui';

export function useMemberFilter(includeMfa = false) {
  const [text, setText] = useState('');
  const status = useStatusFilter(includeMfa
    ? ['all', 'active', 'invited', 'suspended', 'missing-mfa'] : ['all', 'active', 'invited', 'suspended'], 'all');
  const term = text.trim().toLowerCase();
  function matches(...fields: (string | undefined | null)[]) {
    return !term || fields.some(field => field?.toLowerCase().includes(term));
  }
  function includes(memberStatus: string, mfa?: boolean) {
    if (status.value === 'missing-mfa') return memberStatus === 'active' && mfa === false;
    return status.value === 'all' || status.value === memberStatus;
  }
  return { text, setText, status, matches, includes };
}

export function MemberFilters({ filter, active, invited, suspended, missingMfa, showing }: {
  filter: ReturnType<typeof useMemberFilter>; active: number; invited: number; suspended: number; missingMfa?: number; showing: number;
}) {
  const { text, setText, status } = filter;
  return <>
    <Stats items={[
      { label: 'Active', value: active, tone: 'ok', ...status.toggle('active') },
      { label: 'Invited', value: invited, tone: 'info', ...status.toggle('invited') },
      { label: 'Suspended', value: suspended, tone: 'warn', ...status.toggle('suspended') },
      ...(missingMfa === undefined ? [] : [{ label: 'Without MFA', value: missingMfa, note: 'Active members only', ...status.toggle('missing-mfa') }]),
    ]} />
    <div className="filters member-filter">
      <input type="search" aria-label="Find a member" placeholder="Find a member by name or role" autoComplete="off"
        value={text} onChange={event => setText(event.target.value)} />
      <span className="muted" role="status">{showing} shown</span>
      {(text || status.value !== 'all') && <Btn size="sm" variant="ghost" onClick={() => {
        setText('');
        status.select('all');
      }}>Show all members</Btn>}
    </div>
    {!showing && <Empty icon="search" title="No matching members" />}
  </>;
}
