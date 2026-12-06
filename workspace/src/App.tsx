import { LiveMovesList, LiveMoveDetail, LiveBookingQueue } from './views/operation-moves';
import { LiveReleases } from './views/operation-releases';
import { useEffect, type ReactNode } from 'react';
import { useStore } from './data/store';
import { navigate } from './router';
import { roles, useRoute } from './roles';
import type { Role } from './data/types';
import { LiveReserve } from './views/reserve-live';
import { Shell } from './shell/Shell';
import { SignIn } from './shell/SignIn';
import { Toasts, Empty } from './ui/ui';
import { CaseRecord, MoveDetail, MovesList, Restricted, TheatreLists, Worklist } from './views/common';
import { Calls, ClerkToday, Exceptions, ImportList, OpeningDetail, Openings, Reserve } from './views/clerk';
import { Duty, ManagerToday, Releases, Reports, Reviews } from './views/manager';
import { ClinicalLists, Inbox, Patients, Resolved, TaskDetail } from './views/inbox';
import { Audit, BookingQueue, Connectors, FormerSlots, LensSchedule, Members, Reconciliation, Requests } from './views/others';

function view(role: Role, rest: string[]): ReactNode {
  const [a, b] = rest;
  if (a === 'cases' && b) return ['pharmacy', 'finance', 'admin'].includes(role) ? <Restricted role={role} /> : <CaseRecord key={b} id={b} role={role} />;
  if (a === 'moves' && b && ['clerk', 'manager', 'booker'].includes(role)) return (__LIVE_WORKSPACE__ ? <LiveMoveDetail key={b} id={b} /> : <MoveDetail key={b} id={b} role={role} />);
  if (a === 'tasks' && b && ['practice', 'surgeon', 'anaesthetist', 'pharmacy'].includes(role)) return <TaskDetail key={b} id={b} role={role} />;
  const page = a ?? '';
  const table: Record<Role, Record<string, () => ReactNode>> = {
    clerk: {
      '': () => <ClerkToday />, worklist: () => <Worklist />, openings: () => (b ? <OpeningDetail key={b} id={b} /> : <Openings />),
      moves: () => __LIVE_WORKSPACE__ ? <LiveMovesList /> : <MovesList />, calls: () => <Calls />, lists: () => (b === 'import' ? <ImportList /> : <TheatreLists role="clerk" />),
      exceptions: () => <Exceptions />, reserve: () => __LIVE_WORKSPACE__ ? <LiveReserve /> : <Reserve />,
    },
    manager: {
      '': () => <ManagerToday />, releases: () => __LIVE_WORKSPACE__ ? <LiveReleases /> : <Releases />, duty: () => <Duty />, reviews: () => <Reviews />, reports: () => <Reports />,
      worklist: () => <Worklist />, exceptions: () => <Exceptions />, lists: () => <TheatreLists role="manager" />, moves: () => __LIVE_WORKSPACE__ ? <LiveMovesList /> : <MovesList />,
    },
    booker: { '': () => __LIVE_WORKSPACE__ ? <LiveBookingQueue /> : <BookingQueue />, history: () => __LIVE_WORKSPACE__ ? <LiveMovesList title="Completed moves" filter="done" /> : <MovesList title="Completed moves" filter="done" />, lists: () => <TheatreLists role="booker" /> },
    practice: { '': () => <Inbox role="practice" />, patients: () => <Patients role="practice" />, done: () => <Resolved /> },
    surgeon: { '': () => <Inbox role="surgeon" />, lists: () => <ClinicalLists role="surgeon" />, patients: () => <Patients role="surgeon" /> },
    anaesthetist: { '': () => <Inbox role="anaesthetist" />, lists: () => <ClinicalLists role="anaesthetist" /> },
    pharmacy: { '': () => <Requests />, schedule: () => <LensSchedule /> },
    finance: { '': () => <Reconciliation />, slots: () => <FormerSlots />, reports: () => <Reports audience="finance" /> },
    admin: { '': () => <Members />, audit: () => <Audit />, connectors: () => <Connectors /> },
  };
  const render = table[role][page];
  return render ? render() : <Empty icon="search" title="Page unavailable">This workspace has no page at this address.</Empty>;
}

function DemoApp() {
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

function LiveApp() {
  const { role, rest } = useRoute();
  const { state, live } = useStore();
  const session = live?.session;
  const roleAllowed = role && session?.roles.includes(role);
  useEffect(() => {
    if (session?.roles.length && !roleAllowed) navigate(`/${session.roles[0]}`);
    document.title = roleAllowed ? `${roles[role].label} · CaseBaton` : 'Staff sign-in · CaseBaton';
  }, [session, role, roleAllowed]);
  if (!live || live.pending) return <Empty title="Checking staff session" />;
  if (!session) return <><SignIn /><Toasts /></>;
  if (!session.roles.length) return <Empty title="No workspace assigned"><button onClick={() => void live.signOut()}>Sign out</button></Empty>;
  if (!roleAllowed) return null;
  return <>
    <Shell role={role}>
      {live.loadError ? <Empty title="Workspace could not load">{live.loadError} <button onClick={live.retry}>Retry</button></Empty>
        : !state.meId ? <Empty title="Loading workspace" /> : view(role, rest)}
    </Shell>
    <Toasts />
  </>;
}

export const App = __LIVE_WORKSPACE__ ? LiveApp : DemoApp;
