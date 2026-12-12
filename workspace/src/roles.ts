import { needsOpeningApproval, openingQueue } from './data/operations';
// What each role's workspace holds. Access follows docs/design/10-security.md:
// a role sees the cases its duty needs and nothing wider.
import { returnLink, usePath } from './router';
import { person } from './data/seed';
import type { Case, Role, Staff, State } from './data/types';
import type { IconName } from './ui/Icon';

// needs lists capabilities, any one of which shows the item in the live workspace.
export type NavItem = { to: string; label: string; icon: IconName; count?: (s: State, me: Staff) => number; group?: 'main' | 'more'; needs?: string[] };

const reporting = ['view_session_report', 'prepare_session_report', 'manage_report_cohort'];
const moveWork = ['submit_booking_move', 'reconcile_booking_move', 'authorise_patient_contact', 'record_patient_contact'];

const open = (s: State) => s.tasks.filter((t) => t.state !== 'resolved' && t.state !== 'withdrawn');
const mine = (s: State, me: Staff) => open(s).filter((t) => t.ownerId === me.id);

export const roles: Record<Role, { label: string; staffId: string; blurb: string; nav: NavItem[] }> = {
  clerk: {
    label: 'Theatre clerk', staffId: 'thandi',
    blurb: 'Keeps the list current, makes offers and calls patients once a move is verified.',
    nav: [
      { to: '', label: 'Today', icon: 'home' },
      { to: '/worklist', label: 'Worklist', icon: 'inbox', count: (s) => open(s).length },
      { to: '/openings', label: 'Openings', icon: 'calendar', count: (s) => s.operations ? openingQueue(s.operations).size : s.openings.filter((o) => o.state === 'approved').length, needs: ['review_opening_candidates', 'create_offer', 'record_offer_response'] },
      { to: '/moves', label: 'Moves', icon: 'handoff', count: (s) => s.operations?.moves?.filter(m => m.work === 'booking').length ?? s.moves.filter((m) => m.state !== 'confirmed' && m.state !== 'rejected').length, needs: moveWork },
      { to: '/calls', label: 'Calls', icon: 'phone', count: (s) => s.operations?.moves?.filter((m) => m.work === 'patient_contact').length ?? s.calls.filter((c) => c.state !== 'done').length, needs: ['authorise_patient_contact', 'record_patient_contact'] },
      { to: '/lists', label: 'Theatre lists', icon: 'list', group: 'more' },
      { to: '/exceptions', label: 'Import exceptions', icon: 'alert', group: 'more', count: (s) => s.operations?.sourceIssues?.reduce((n, q) => n + q.issues.length, 0) ?? s.exceptions.filter((e) => e.state === 'open').length, needs: ['review_source_identity'] },
      { to: '/reserve', label: 'Reserve list', icon: 'users', group: 'more', needs: ['record_reserve_permission'] },
      ...(__LIVE_WORKSPACE__ ? [{ to: '/reviews', label: 'Priority reviews', icon: 'flag' as const, group: 'more' as const, needs: ['create_offer'] }] : []),
    ],
  },
  manager: {
    label: 'Theatre manager', staffId: 'lerato',
    blurb: 'Releases staffed time, assigns duty and reviews departures from priority order.',
    nav: [
      { to: '', label: 'Decisions', icon: 'home' },
      { to: '/releases', label: 'Releases', icon: 'calendar', count: (s) => s.operations?.releases?.filter(needsOpeningApproval).length ?? s.openings.filter((o) => o.state === 'reported').length, needs: ['approve_opening', 'withdraw_opening', 'record_release_follow_up'] },
      { to: '/duty', label: 'Duty and handover', icon: 'users' },
      { to: '/reviews', label: 'Priority reviews', icon: 'flag', count: (s) => s.operations?.departures?.filter(d => !d.decision).length ?? s.overrides.filter((o) => o.state === 'open').length, needs: ['review_priority_departure'] },
      { to: '/reports', label: 'Reports', icon: 'chart', needs: reporting },
      ...(__LIVE_WORKSPACE__ ? [{ to: '/register', label: 'Theatre register', icon: 'check' as const, needs: ['record_register_outcome'] }] : []),
      { to: '/worklist', label: 'Worklist', icon: 'inbox', group: 'more', count: (s) => open(s).length },
      { to: '/lists', label: 'Theatre lists', icon: 'list', group: 'more' },
      ...(__LIVE_WORKSPACE__ ? [{ to: '/exceptions', label: 'Import exceptions', icon: 'alert' as const, group: 'more' as const, needs: ['review_source_identity'] }] : []),
      { to: '/moves', label: 'Moves', icon: 'handoff', group: 'more', count: (s) => s.operations?.moves?.length ?? 0, needs: moveWork },
      ...(__LIVE_WORKSPACE__ ? [{ to: '/recovery', label: 'Recovery', icon: 'shield' as const, group: 'more' as const, needs: ['manage_recovery'] }] : []),
    ],
  },
  booker: {
    label: 'Hospital booker', staffId: 'sipho',
    blurb: 'Changes the official hospital booking under their own identity, then verifies both ends.',
    nav: [
      { to: '', label: 'Booking queue', icon: 'handoff', count: (s) => s.operations?.moves?.filter((m) => m.work === 'booking').length ?? s.moves.filter((m) => m.state !== 'confirmed' && m.state !== 'rejected').length },
      { to: '/history', label: 'Completed moves', icon: 'check' },
      { to: '/lists', label: 'Theatre lists', icon: 'list', group: 'more' },
      ...(__LIVE_WORKSPACE__ ? [{ to: '/exceptions', label: 'Import exceptions', icon: 'alert' as const, group: 'more' as const, needs: ['review_source_identity'] }] : []),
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
      { to: '', label: 'Reconciliation', icon: 'layers', count: (s) => s.register.filter(r => r.finance !== 'reconciled').length },
      { to: '/slots', label: 'Slot outcomes', icon: 'calendar', count: (s) => s.dispositions.filter((d) => d.state === 'pending').length },
      { to: '/reports', label: 'Reports', icon: 'chart', needs: reporting },
    ],
  },
  admin: {
    label: 'Site administrator', staffId: 'kabelo',
    blurb: 'Manages membership and facility grants. Administration gives no access to patient records.',
    nav: [
      { to: '', label: 'Members', icon: 'users', needs: ['manage_membership'] },
      { to: '/audit', label: 'Audit log', icon: 'shield', needs: ['view_audit'] },
      { to: '/connectors', label: 'Connectors', icon: 'refresh' },
    ],
  },
};

export const roleOrder: Role[] = ['clerk', 'manager', 'booker', 'practice', 'surgeon', 'anaesthetist', 'pharmacy', 'finance', 'admin'];

/** The workspace a path belongs to, from its first segment. */
export function roleOf(path: string): Role | null {
  const first = path.split('/')[1];
  return (roleOrder as string[]).includes(first) ? (first as Role) : null;
}

export function useRoute() {
  const path = usePath();
  return { role: roleOf(path), rest: path.split('/').slice(2).filter(Boolean), path };
}

export function useBase() {
  const { role } = useRoute();
  return role ? `/${role}` : '';
}

export function shiftReturn(base: string) {
  if (base !== '/clerk' && base !== '/manager') return;
  const link = returnLink({ [base]: base === '/manager' ? 'Back to decisions' : 'Back to today' });
  if (!link) return;
  const tab = new URLSearchParams(link.to.split('?')[1]).get('view');
  if (tab === 'waiting') return { ...link, label: 'Back to waiting' };
  if (tab === 'team') return { ...link, label: 'Back to team' };
  return link;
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
