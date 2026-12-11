import { LiveMovesList, LiveMoveDetail, LiveBookingQueue } from './views/operation-moves';
import { LiveReleases } from './views/operation-releases';
import { useEffect, type ReactNode } from 'react';
import { useStore } from './data/store';
import { navigate } from './router';
import { roles, useRoute } from './roles';
import type { Role } from './data/types';
import { LiveReserve } from './views/reserve-live';
import { LiveReviews } from './views/manager-live';
import { LiveIntake } from './views/intake-live';
import { LiveRegister } from './views/register-live';
import { LiveRecovery } from './views/recovery-live';
import { Shell } from './shell/Shell';
import { CheckingSession, NoWorkspace, SignIn } from './shell/SignIn';
import { Toasts, Empty } from './ui/ui';
import { CaseAssignedTasks, CaseRecord, MoveDetail, MovesList, Restricted, TheatreLists, Worklist } from './views/common';
import { Calls, ClerkToday, Exceptions, ImportList, OpeningDetail, Openings, Reserve } from './views/clerk';
import { Duty, ManagerToday, Releases, Reports, Reviews } from './views/manager';
import { ClinicalLists, Inbox, Patients, Resolved, TaskDetail } from './views/inbox';
import { Audit, BookingQueue, Connectors, FormerSlots, LensSchedule, Members, Reconciliation, Requests } from './views/others';

function view(role: Role, rest: string[]): ReactNode {
  const [a, b] = rest;
  if (__LIVE_WORKSPACE__ && a === 'cases' && b && rest[2] === 'tasks' && (role === 'clerk' || role === 'booker')) {
    return <CaseAssignedTasks key={b} id={b} />;
  }
  if (a === 'cases' && b) return ['pharmacy', 'finance', 'admin'].includes(role) ? <Restricted role={role} /> : <CaseRecord key={b} id={b} role={role} />;
  if (a === 'moves' && b && ['clerk', 'manager', 'booker'].includes(role)) return (__LIVE_WORKSPACE__ ? <LiveMoveDetail key={b} id={b} /> : <MoveDetail key={b} id={b} role={role} />);
  if (a === 'tasks' && b && ['practice', 'surgeon', 'anaesthetist', 'pharmacy'].includes(role)) return <TaskDetail key={b} id={b} role={role} />;
  const page = a ?? '';
  const table: Record<Role, Record<string, () => ReactNode>> = {
    clerk: {
      '': () => <ClerkToday />, worklist: () => <Worklist />, openings: () => (b ? <OpeningDetail key={b} id={b} /> : <Openings />),
      moves: () => __LIVE_WORKSPACE__ ? <LiveMovesList /> : <MovesList />, calls: () => <Calls />, lists: () => (b === 'import' ? <ImportList /> : b === 'intake' && __LIVE_WORKSPACE__ ? <LiveIntake /> : <TheatreLists role="clerk" />),
      exceptions: () => <Exceptions />, reserve: () => __LIVE_WORKSPACE__ ? <LiveReserve /> : <Reserve />,
      reviews: () => <ClerkReviews />,
    },
    manager: {
      '': () => <ManagerToday />, releases: () => __LIVE_WORKSPACE__ ? <LiveReleases /> : <Releases />, duty: () => <Duty />, reviews: () => <Reviews />, reports: () => <Reports />,
      register: () => __LIVE_WORKSPACE__ ? <LiveRegister /> : null,
      recovery: () => __LIVE_WORKSPACE__ ? <LiveRecovery /> : null,
      worklist: () => <Worklist />, exceptions: () => <Exceptions />, lists: () => <TheatreLists role="manager" />, moves: () => __LIVE_WORKSPACE__ ? <LiveMovesList /> : <MovesList />,
    },
    booker: {
      '': () => __LIVE_WORKSPACE__ ? <LiveBookingQueue /> : <BookingQueue />,
      history: () => __LIVE_WORKSPACE__ ? <LiveMovesList title="Completed moves" filter="done" /> : <MovesList title="Completed moves" filter="done" />,
      lists: () => (b === 'intake' && __LIVE_WORKSPACE__ ? <LiveIntake /> : <TheatreLists role="booker" />),
      exceptions: () => <Exceptions />,
    },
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

function ClerkReviews() {
  const { api } = useStore();
  return api ? <LiveReviews api={api} role="clerk" /> : null;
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
  // Return a person to the workspace they used last. The key holds a role name only.
  const lastKey = session ? `casebaton.workspace.${session.staffId}` : '';
  useEffect(() => {
    if (roleAllowed && lastKey) localStorage.setItem(lastKey, role);
  }, [role, roleAllowed, lastKey]);
  useEffect(() => {
    if (session?.roles.length && !roleAllowed) {
      const last = localStorage.getItem(lastKey) as Role | null;
      navigate(`/${last && session.roles.includes(last) ? last : session.home}`);
    }
    document.title = roleAllowed ? `${roles[role].label} · CaseBaton` : 'Sign in · CaseBaton';
  }, [session, role, roleAllowed]);
  if (!live || live.pending) return <CheckingSession />;
  if (!session) return <><SignIn /><Toasts /></>;
  if (!session.roles.length) return <NoWorkspace name={session.name || session.subject} onSignOut={() => void live.signOut()} />;
  if (!roleAllowed) return null;
  return <>
    {live.navigating && <div className="route-progress" role="progressbar" aria-label="Loading the next page" />}
    <Shell role={role}>
      {live.loadError ? <Empty title="Workspace could not load">{live.loadError} <button onClick={live.retry}>Retry</button></Empty>
        : !state.meId ? <Empty title="Loading workspace" /> : view(role, rest)}
    </Shell>
    <Toasts />
  </>;
}

export const App = __LIVE_WORKSPACE__ ? LiveApp : DemoApp;
