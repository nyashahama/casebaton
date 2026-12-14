import { LiveMovesList, LiveMoveDetail, LiveBookingQueue } from './views/operation-moves';
import { LiveReleases } from './views/operation-releases';
import { Suspense, useEffect, type ReactNode } from 'react';
import { useStore } from './data/store';
import { preference, remember } from './data/preferences';
import { navigate, useSearch } from './router';
import { roles, useRoute } from './roles';
import type { Role } from './data/types';
import { LiveReserve } from './views/reserve-live';
import { LiveReviews } from './views/manager-live';
import { lazyView } from './views/lazy-view';
import { LiveShell } from './desk/live-shell.jsx';
import { LiveBoard } from './desk/live-board.jsx';
import { CheckingSession, NoWorkspace, SignIn } from './shell/SignIn';
import { Btn, Notice, Toasts, UnavailablePage } from './ui/ui';
import { CaseAssignedTasks, CaseRecord, MoveDetail, MovesList, Restricted, Worklist } from './views/common';
import { Calls, Exceptions, ImportList, OpeningDetail, Openings, Reserve } from './views/clerk';
import { Duty, ManagerToday, Releases, Reports, Reviews } from './views/manager';
import { ClinicalLists, Inbox, Patients, Resolved, TaskDetail } from './views/inbox';
import { Audit, BookingQueue, Connectors, FormerSlots, LensSchedule, Members, Reconciliation, Requests } from './views/others';

const LiveIntake = lazyView(() => import('./views/intake-live').then(module => module.LiveIntake));
const LiveRegister = lazyView(() => import('./views/register-live').then(module => module.LiveRegister));
const LiveRecovery = lazyView(() => import('./views/recovery-live').then(module => module.LiveRecovery));

function Intake() {
  const params = useSearch();
  return <LiveIntake key={params.toString()} />;
}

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
      '': () => <LiveBoard role="clerk" page="today" />, worklist: () => <Worklist />, openings: () => (b ? <OpeningDetail key={b} id={b} /> : <Openings />),
      moves: () => __LIVE_WORKSPACE__ ? <LiveMovesList /> : <MovesList />, calls: () => <Calls />, lists: () => (b === 'import' ? <ImportList /> : b === 'intake' && __LIVE_WORKSPACE__ ? <Intake /> : <LiveBoard role="clerk" page="lists" />),
      exceptions: () => <Exceptions />, reserve: () => __LIVE_WORKSPACE__ ? <LiveReserve /> : <Reserve />,
      reviews: () => __LIVE_WORKSPACE__ ? <ClerkReviews /> : null,
    },
    manager: {
      '': () => <ManagerToday />, releases: () => __LIVE_WORKSPACE__ ? <LiveReleases /> : <Releases />, duty: () => <Duty />, reviews: () => <Reviews />, reports: () => <Reports />,
      register: () => __LIVE_WORKSPACE__ ? <LiveRegister /> : null,
      recovery: () => __LIVE_WORKSPACE__ ? <LiveRecovery /> : null,
      worklist: () => <Worklist />, exceptions: () => <Exceptions />, lists: () => <LiveBoard role="manager" page="lists" />, moves: () => __LIVE_WORKSPACE__ ? <LiveMovesList /> : <MovesList />,
    },
    booker: {
      '': () => __LIVE_WORKSPACE__ ? <LiveBookingQueue /> : <BookingQueue />,
      history: () => __LIVE_WORKSPACE__ ? <LiveMovesList title="Completed moves" filter="done" /> : <MovesList title="Completed moves" filter="done" />,
      lists: () => (b === 'intake' && __LIVE_WORKSPACE__ ? <Intake /> : <LiveBoard role="booker" page="lists" />),
      exceptions: () => <Exceptions />,
    },
    practice: { '': () => <Inbox role="practice" />, patients: () => <Patients role="practice" />, done: () => <Resolved /> },
    surgeon: { '': () => <Inbox role="surgeon" />, lists: () => <ClinicalLists role="surgeon" />, patients: () => <Patients role="surgeon" /> },
    anaesthetist: { '': () => <Inbox role="anaesthetist" />, lists: () => <ClinicalLists role="anaesthetist" /> },
    pharmacy: { '': () => <Requests />, schedule: () => <LensSchedule /> },
    finance: { '': () => <Reconciliation />, slots: () => <FormerSlots />, reports: () => <Reports audience="finance" /> },
    admin: { '': () => <Members />, audit: () => <Audit />, connectors: () => <Connectors /> },
  };
  const render = Object.hasOwn(table[role], page) ? table[role][page] : undefined;
  return render?.() ?? <UnavailablePage title="Page unavailable">This page isn’t part of your current workspace.</UnavailablePage>;
}

// Pages already on desk screens. The rest render inside the shell's `.legacy` region.
function deskPage(role: Role, [page, sub]: string[]) {
  if (role === 'clerk' && !page) return true;
  return page === 'lists' && !sub && (role === 'clerk' || role === 'manager' || role === 'booker');
}

function ClerkReviews() {
  const { api } = useStore();
  return api ? <LiveReviews api={api} role="clerk" /> : null;
}

function LiveApp() {
  const { role, rest } = useRoute();
  const { state, live } = useStore();
  const session = live?.session;
  const roleAllowed = role && session?.roles.includes(role);
  // Return a person to the workspace they used last. The key holds a role name only.
  const lastKey = session ? `casebaton.workspace.${session.staffId}` as const : undefined;
  useEffect(() => {
    if (roleAllowed && lastKey) remember(lastKey, role);
  }, [role, roleAllowed, lastKey]);
  useEffect(() => {
    if (session?.roles.length && !roleAllowed && lastKey) {
      const last = preference(lastKey) as Role | null;
      navigate(`/${last && session.roles.includes(last) ? last : session.home}`);
    }
    document.title = roleAllowed ? `${roles[role].label} · CaseBaton` : 'Sign in · CaseBaton';
  }, [session, role, roleAllowed, lastKey]);
  // Pages outside the desk's shell still use the earlier sheets, so they render in `.legacy`.
  if (!live || live.pending) return <div className="legacy"><CheckingSession /></div>;
  if (!session) return <div className="legacy"><SignIn /><Toasts /></div>;
  if (!session.roles.length) return <div className="legacy"><NoWorkspace name={session.name || session.subject} onSignOut={() => void live.signOut()} /></div>;
  if (!roleAllowed) return null;
  return <>
    <LiveShell key={[session.facilityId, session.staffId, role, ...session.capabilities].join(':')} role={role}
      desk={!live.loadError && !!state.meId && deskPage(role, rest)}>
      {live.loadError ? <Notice tone="risk" action={<Btn size="sm" onClick={live.retry}>Retry</Btn>}>Workspace could not load. {live.loadError}</Notice>
        : !state.meId ? <p className="loading-work" role="status"><span>Loading workspace</span> · {session.facilityId}…</p>
          : <Suspense fallback={<p className="loading-work" role="status">Loading page…</p>}>{view(role, rest)}</Suspense>}
    </LiveShell>
    <div className="legacy">
      {live.navigating && <div className="route-progress" role="progressbar" aria-label="Loading the next page" />}
      <Toasts />
    </div>
  </>;
}

export const App = LiveApp;
