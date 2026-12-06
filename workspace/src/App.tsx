import { useEffect, type ReactNode } from 'react';
import { useStore } from './data/store';
import { roles, useRoute } from './roles';
import type { Role } from './data/types';
import { Shell } from './shell/Shell';
import { SignIn } from './shell/SignIn';
import { Toasts, Empty } from './ui/ui';
import { CaseRecord, MoveDetail, MovesList, Restricted, TheatreLists, Worklist } from './views/common';
import { Calls, ClerkToday, Exceptions, ImportList, OpeningDetail, Openings, Reserve } from './views/clerk';
import { Duty, ManagerToday, Releases, Reports, Reviews } from './views/manager';
import { ClinicalLists, Inbox, Patients, Resolved, TaskDetail } from './views/inbox';
import { Audit, BookingQueue, Connectors, FormerSlots, LensSchedule, Members, Reconciliation, Requests } from './views/others';

function view(role: Role, rest: string[]): ReactNode {
  const [a, b, c] = rest;
  if (a === 'cases' && b) return ['pharmacy', 'finance', 'admin'].includes(role) ? <Restricted role={role} /> : <CaseRecord key={b} id={b} role={role} />;
  if (a === 'moves' && b && ['clerk', 'manager', 'booker'].includes(role)) return <MoveDetail key={b} id={b} role={role} />;
  if (a === 'tasks' && b && ['practice', 'surgeon', 'anaesthetist'].includes(role)) return <TaskDetail key={b} id={b} role={role} />;
  const page = a ?? '';
  const table: Record<Role, Record<string, () => ReactNode>> = {
    clerk: {
      '': () => <ClerkToday />, worklist: () => <Worklist />, openings: () => (b ? <OpeningDetail key={b} id={b} /> : <Openings />),
      moves: () => <MovesList />, calls: () => <Calls />, lists: () => (b === 'import' ? <ImportList /> : <TheatreLists role="clerk" />),
      exceptions: () => <Exceptions />, reserve: () => <Reserve />,
    },
    manager: {
      '': () => <ManagerToday />, releases: () => <Releases />, duty: () => <Duty />, reviews: () => <Reviews />, reports: () => <Reports />,
      worklist: () => <Worklist />, lists: () => <TheatreLists role="manager" />, moves: () => <MovesList />,
    },
    booker: { '': () => <BookingQueue />, history: () => <MovesList title="Completed moves" filter="done" />, lists: () => <TheatreLists role="booker" /> },
    practice: { '': () => <Inbox role="practice" />, patients: () => <Patients role="practice" />, done: () => <Resolved /> },
    surgeon: { '': () => <Inbox role="surgeon" />, lists: () => <ClinicalLists role="surgeon" />, patients: () => <Patients role="surgeon" /> },
    anaesthetist: { '': () => <Inbox role="anaesthetist" />, lists: () => <ClinicalLists role="anaesthetist" /> },
    pharmacy: { '': () => <Requests />, schedule: () => <LensSchedule /> },
    finance: { '': () => <Reconciliation />, slots: () => <FormerSlots />, reports: () => <Reports audience="finance" /> },
    admin: { '': () => <Members />, audit: () => <Audit />, connectors: () => <Connectors /> },
  };
  void c;
  const render = table[role][page];
  return render ? render() : <Empty icon="search" title="Page unavailable">This workspace has no page at this address.</Empty>;
}

export function App() {
  const { role, rest } = useRoute();
  const { act, state } = useStore();
  const staffId = role ? roles[role].staffId : null;
  useEffect(() => { if (staffId) act.signIn(staffId); }, [staffId, act]);
  useEffect(() => {
    document.title = role ? `${roles[role].label} · CaseBaton` : 'Sign in · CaseBaton';
  }, [role]);
  if (!role) return <><SignIn /><Toasts /></>;
  if (state.meId !== staffId) return null;
  return (
    <>
      <Shell role={role}>{view(role, rest)}</Shell>
      <Toasts />
    </>
  );
}
