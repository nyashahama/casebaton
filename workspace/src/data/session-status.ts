import type { Role, Session, Slot, State } from './types';

/** Use the same sessions in the source warning and its destination. Live lists are already scoped. */
export function visibleSessions(sessions: Session[], role: Role, staffId: string, live: boolean) {
  if (live) return sessions;
  if (role === 'surgeon') return sessions.filter(s => s.surgeonId === staffId);
  if (role === 'anaesthetist') return sessions.filter(s => s.day >= 3 && s.day <= 5);
  return sessions;
}

const statuses = ['verified', 'checks', 'held', 'released', 'recheck', 'unknown'] as const;
type Status = typeof statuses[number];
type Snapshot = Pick<State, 'cases' | 'clock'>;

export function needsRecheck(session: Session, now: number) {
  return !session.version || now - session.checkedAt > 12 * 60;
}

/** A held place is never counted twice, even when the case has verified evidence. */
export function slotStatus(slot: Slot, session: Session, state: Snapshot): Status {
  if (slot.held) return 'held';
  if (!slot.caseId && slot.released) return 'released';
  if (needsRecheck(session, state.clock)) return 'recheck';
  const checks = slot.caseId ? state.cases[slot.caseId]?.requirements : undefined;
  if (!checks?.length) return 'unknown';
  return checks.every(check => check.state === 'verified') ? 'verified' : 'checks';
}

/** Keep empty groups so a bookmarked filter can show that its last item has cleared. */
export function sessionGroups(session: Session, state: Snapshot, fundingOnly = false) {
  const labels: Record<Status, string> = {
    verified: fundingOnly ? 'Funding verified' : 'All verified',
    checks: fundingOnly ? 'Check funding' : 'Needs checks',
    held: 'Held', released: 'Released', recheck: 'Recheck source', unknown: 'Status unavailable',
  };
  const groups = statuses.map(status => ({ status, label: labels[status], slots: [] as Slot[] }));
  const byStatus = new Map(groups.map(group => [group.status, group.slots]));
  for (const slot of session.slots) byStatus.get(slotStatus(slot, session, state))!.push(slot);
  return groups;
}
