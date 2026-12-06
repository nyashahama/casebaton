// What each role's workspace holds. Access follows design/access-safety.md:
// a role sees the cases its duty needs and nothing wider.
import { usePath } from './router';
import { person } from './data/seed';
import type { Case, Role, Staff, State } from './data/types';
import type { IconName } from './ui/Icon';

export type NavItem = { to: string; label: string; icon: IconName; count?: (s: State, me: Staff) => number; group?: 'main' | 'more' };

const open = (s: State) => s.tasks.filter((t) => t.state !== 'resolved' && t.state !== 'withdrawn');
const mine = (s: State, me: Staff) => open(s).filter((t) => t.ownerId === me.id);

export const roles: Record<Role, { label: string; staffId: string; blurb: string; nav: NavItem[] }> = {
  clerk: {
    label: 'Theatre clerk', staffId: 'thandi',
    blurb: 'Keeps the list current, makes offers and calls patients once a move is verified.',
    nav: [
      { to: '', label: 'Today', icon: 'home' },
      { to: '/worklist', label: 'Worklist', icon: 'inbox', count: (s) => open(s).length },
      { to: '/openings', label: 'Openings', icon: 'calendar', count: (s) => s.operations?.openings?.length ?? s.openings.filter((o) => o.state === 'approved').length },
      { to: '/moves', label: 'Moves', icon: 'handoff', count: (s) => s.moves.filter((m) => m.state !== 'confirmed' && m.state !== 'rejected').length },
      { to: '/calls', label: 'Calls', icon: 'phone', count: (s) => s.calls.filter((c) => c.state !== 'done').length },
      { to: '/lists', label: 'Theatre lists', icon: 'list', group: 'more' },
      { to: '/exceptions', label: 'Import exceptions', icon: 'alert', group: 'more', count: (s) => s.exceptions.filter((e) => e.state === 'open').length },
      { to: '/reserve', label: 'Reserve list', icon: 'users', group: 'more' },
    ],
  },
  manager: {
    label: 'Theatre manager', staffId: 'lerato',
    blurb: 'Releases staffed time, assigns duty and reviews departures from priority order.',
    nav: [
      { to: '', label: 'Today', icon: 'home' },
      { to: '/releases', label: 'Releases', icon: 'calendar', count: (s) => s.openings.filter((o) => o.state === 'reported').length },
      { to: '/duty', label: 'Duty and handover', icon: 'users' },
      { to: '/reviews', label: 'Priority reviews', icon: 'flag', count: (s) => s.overrides.filter((o) => o.state === 'open').length },
      { to: '/reports', label: 'Reports', icon: 'chart' },
      { to: '/worklist', label: 'Worklist', icon: 'inbox', group: 'more', count: (s) => open(s).filter((t) => t.due < s.clock).length },
      { to: '/lists', label: 'Theatre lists', icon: 'list', group: 'more' },
      ...(__LIVE_WORKSPACE__ ? [{ to: '/exceptions', label: 'Import exceptions', icon: 'alert' as const, group: 'more' as const }] : []),
      { to: '/moves', label: 'Moves', icon: 'handoff', group: 'more' },
    ],
  },
  booker: {
    label: 'Hospital booker', staffId: 'sipho',
    blurb: 'Changes the official hospital booking under their own identity, then verifies both ends.',
    nav: [
      { to: '', label: 'Booking queue', icon: 'handoff', count: (s) => s.moves.filter((m) => m.state !== 'confirmed' && m.state !== 'rejected').length },
      { to: '/history', label: 'Completed moves', icon: 'check' },
      { to: '/lists', label: 'Theatre lists', icon: 'list', group: 'more' },
    ],
  },
  practice: {
    label: 'Practice coordinator', staffId: 'anele',
    blurb: 'Verifies funding and patient arrangements for their own practice’s patients.',
    nav: [
      { to: '', label: 'Inbox', icon: 'inbox', count: (s, me) => mine(s, me).length },
      { to: '/patients', label: 'Our patients', icon: 'users' },
      { to: '/done', label: 'Resolved', icon: 'check' },
    ],
  },
  surgeon: {
    label: 'Surgeon', staffId: 'botha',
    blurb: 'Attests procedure, side and clinical priority for their own patients.',
    nav: [
      { to: '', label: 'Inbox', icon: 'inbox', count: (s, me) => mine(s, me).length },
      { to: '/lists', label: 'My lists', icon: 'calendar' },
      { to: '/patients', label: 'My patients', icon: 'users' },
    ],
  },
  anaesthetist: {
    label: 'Anaesthetist', staffId: 'pillay',
    blurb: 'Attests anaesthetic reviews, and rechecks them when a date changes.',
    nav: [
      { to: '', label: 'Inbox', icon: 'inbox', count: (s, me) => mine(s, me).length },
      { to: '/lists', label: 'Theatre lists', icon: 'calendar' },
    ],
  },
  pharmacy: {
    label: 'Pharmacy and stock', staffId: 'joseph',
    blurb: 'Records lens and equipment availability against the clinician’s specification.',
    nav: [
      { to: '', label: 'Requests', icon: 'inbox', count: (s, me) => mine(s, me).length },
      { to: '/schedule', label: 'Lens schedule', icon: 'calendar' },
    ],
  },
  finance: {
    label: 'Finance reviewer', staffId: 'marike',
    blurb: 'Links register outcomes to ledger entries. No access to clinical readiness.',
    nav: [
      { to: '', label: 'Reconciliation', icon: 'layers', count: (s) => s.register.filter((r) => r.finance === 'pending' || r.finance === 'query').length },
      { to: '/slots', label: 'Former slots', icon: 'calendar', count: (s) => s.dispositions.filter((d) => d.state === 'pending').length },
      { to: '/reports', label: 'Reports', icon: 'chart' },
    ],
  },
  admin: {
    label: 'Site administrator', staffId: 'kabelo',
    blurb: 'Manages membership and facility grants. Administration gives no access to patient records.',
    nav: [
      { to: '', label: 'Members', icon: 'users' },
      { to: '/audit', label: 'Audit log', icon: 'shield' },
      { to: '/connectors', label: 'Connectors', icon: 'refresh' },
    ],
  },
};

export const roleOrder: Role[] = ['clerk', 'manager', 'booker', 'practice', 'surgeon', 'anaesthetist', 'pharmacy', 'finance', 'admin'];

export function useRoute() {
  const path = usePath();
  const [, first, ...rest] = path.split('/');
  const role = (roleOrder as string[]).includes(first) ? (first as Role) : null;
  return { role, rest: rest.filter(Boolean), path };
}

export function useBase() {
  const { role } = useRoute();
  return role ? `/${role}` : '';
}

/** Which cases a role may open. */
export function canOpenCase(role: Role, meId: string, c: Case): boolean {
  if (c.label) return role !== 'pharmacy' && role !== 'finance' && role !== 'admin';
  const me = person(meId);
  switch (role) {
    case 'clerk': case 'manager': case 'booker': case 'anaesthetist': return true;
    case 'practice': return c.practice === me.team;
    case 'surgeon': return c.surgeonId === me.id;
    default: return false;
  }
}
