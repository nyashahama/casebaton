// One store shared by every workspace, so work handed from one role is
// waiting in the next role's workspace. The records are fictional, so the
// store survives a reload in sessionStorage (this tab only, cleared when
// it closes). A live integration must not keep patient records in browser
// storage: see docs/design/10-security.md.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, readSession, signInRequest, signOutRequest, workspaceAPI, type LiveSession, type WorkspaceAPI } from './api';
import { emptyState, loadWorkspace, localMinute } from './live';
import { loadOperations } from './operations';
import { roleOf, roles, useRoute } from '../roles';
import { deferPages, navigate, showPage, useAddress } from '../router';
import { initialState, person } from './seed';
import { demoActions, wrongNumberHold, type Recipe } from './demo-actions';
import type { Call, Move, Opening, Session, State, Task, Toast, Tone } from './types';

export { callOutcomeLabel, findSlot } from './demo-actions';

const KEY = 'casebaton-workspace-v1';
const clone = <T,>(value: T): T => structuredClone(value);

export function sessionOf(state: State, id: string): Session {
  return state.sessions.find((s) => s.id === id)!;
}


function useDemoStore() {
  const [state, setState] = useState<State>(() => {
    try {
      const saved = sessionStorage.getItem(KEY);
      if (saved) {
        const state = JSON.parse(saved) as State;
        // Preserve ledger amounts in older demo tabs, stored in whole rand.
        for (const entry of state.register) {
          if ('amount' in entry && typeof entry.amount === 'number') {
            entry.amountMinor = entry.amount * 100;
            delete entry.amount;
          }
        }
        // Earlier demo sessions kept the attempt but omitted the contact hold.
        for (const call of state.calls) {
          if (call.attempts.at(-1)?.outcome === 'wrong_number') state.cases[call.caseId].contactHold ??= wrongNumberHold;
        }
        return state;
      }
    } catch { /* fall through to the starting records */ }
    return initialState();
  });
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or disabled */ } }, [state]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((text: string, tone: Tone = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const mutate = useCallback(
    (action: string, object: string, recipe: Recipe, message?: string, tone: Tone = 'ok') => {
      setState((prev) => {
        const draft = clone(prev);
        draft.clock += 1;
        const me = person(draft.meId);
        recipe(draft, me);
        draft.audit.push({ at: draft.clock, who: me.name, role: me.title, action, object });
        return draft;
      });
      if (message) toast(message, tone);
    },
    [toast],
  );

  const act = useMemo(() => {
    return {
      signIn: (staffId: string) =>
        setState((prev) => {
          if (prev.meId === staffId) return prev;
          const draft = clone(prev);
          draft.meId = staffId;
          const me = person(staffId);
          draft.audit.push({ at: draft.clock, who: me.name, role: me.title, action: 'Signed in', object: 'Kestrel Park Day Hospital' });
          return draft;
        }),

      reset: () => {
        setState((prev) => initialState(prev.meId));
        setToasts([]);
        toast('Records restored to Friday 14:08', 'info');
      },

      ...demoActions(mutate, setState),
    };
  }, [mutate, toast]);

  const me = person(state.meId);
  /** Replace every record at once. The desk applies its actions to a copy and commits the result. */
  const commit = setState as (next: State) => void;
  return { state, me, act, toasts, commit };
}

type Store = ReturnType<typeof useDemoStore> & {
  api?: WorkspaceAPI;
  live?: {
    session?: LiveSession;
    signInUrl?: string;
    pending: boolean;
    /** The session expired while the workspace was open. */
    ended: boolean;
    error?: string;
    loadError?: string;
    /** The next page is loading while the current one stays on screen. */
    navigating: boolean;
    refreshedAt?: number;
    refreshing: boolean;
    retry(): void;
    signIn(username: string, password: string): Promise<void>;
    signOut(): Promise<void>;
  };
};

// Keep the current page on screen until the next address has loaded. Called once, before render.
if (__LIVE_WORKSPACE__) deferPages();

type Snapshot = { path: string; session: LiveSession; state: State; checked: number; revision: number };

function useLiveStore(): Store {
  // Load the address in the browser bar. The page on screen moves to it once its records arrive.
  const path = useAddress();
  const role = roleOf(path);
  const shown = useRoute().path;
  const [session, setSession] = useState<LiveSession>();
  const [signInUrl, setSignInUrl] = useState<string>();
  const [pending, setPending] = useState(true);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string>();
  const [loadError, setLoadError] = useState<string>();
  const [loaded, setLoaded] = useState<Snapshot>();
  // Keep the facility clock moving independently of network or session checks.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!session) return;
    let timer: number;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      let delay = 60_000 - current % 60_000;
      const queue = loaded?.state.operations;
      for (const item of [...queue?.offers ?? [], ...queue?.openings ?? []]) {
        const remaining = Date.parse('expiresAt' in item ? item.expiresAt : item.usableUntil) - current;
        if (remaining > 0) delay = Math.min(delay, remaining);
      }
      timer = window.setTimeout(tick, delay);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [session, loaded]);
  const [revision, setRevision] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((text: string, tone: Tone = 'ok') => {
    const id = ++toastId.current;
    setToasts((items) => [...items, { id, text, tone }]);
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 6000);
  }, []);
  const refresh = useCallback(() => setRevision((current) => current + 1), []);
  const sessionRead = useRef(0);
  const clear = useCallback(() => {
    sessionRead.current++;
    setLoadError(undefined);
    setSession(undefined);
    setLoaded(undefined);
    setToasts([]);
  }, []);
  // Whether this tab had a session, so a later 401 reads as an ended session, not a first visit.
  const hadSession = useRef(false);
  const recoverSession = useCallback(async () => {
    const attempt = ++sessionRead.current;
    try {
      const next = await readSession();
      if (sessionRead.current !== attempt) return;
      setSignInUrl(next.signInUrl);
      setSession((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      hadSession.current = true;
      setEnded(false);
      setError(undefined);
      return next;
    } catch (failure) {
      if (sessionRead.current !== attempt) return;
      clear();
      if (failure instanceof ApiError && failure.status === 401) {
        if (hadSession.current) setEnded(true);
        hadSession.current = false;
        setError(undefined);
        setSignInUrl(failure.problem.signInUrl);
      } else {
        setError('The staff service could not verify your session.');
      }
    } finally {
      setPending(false);
    }
  }, [clear]);
  const expired = useCallback(() => { clear(); setEnded(true); void recoverSession(); }, [clear, recoverSession]);
  const api = useMemo(() => session ? workspaceAPI(session, refresh, expired) : undefined, [session, refresh, expired]);

  useEffect(() => {
    void recoverSession();
    const onFocus = () => {
      if (!document.hidden) void recoverSession().then((next) => { if (next) refresh(); });
    };
    const onRestore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // An intervening tab may have ended or replaced the cached session.
      clear();
      setPending(true);
      void recoverSession();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onRestore);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onRestore);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [clear, recoverSession, refresh]);

  useEffect(() => {
    if (!session) return;
    // Revalidate access without replacing drafts or marking the queues as refreshed.
    const timer = window.setInterval(() => {
      if (!document.hidden) void recoverSession();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [session, recoverSession]);

  useEffect(() => {
    // Nothing to load: sign-in, a signed-out address or a workspace this person doesn't hold.
    if (!api || !role || !api.session.roles.includes(role)) {
      showPage();
      return;
    }
    let current = true;
    const rest = path.split('/').slice(2).filter(Boolean);
    Promise.all([loadWorkspace(api, role, rest), loadOperations(api, role, rest)]).then(
      ([state, operations]) => {
        if (!current) return;
        setLoadError(undefined);
        const checked = Date.now();
        setNow(checked);
        setLoaded({ path, state: { ...state, ...operations }, checked, revision, session: api.session });
        showPage();
      },
      (failure: unknown) => {
        if (!current) return;
        setLoaded(undefined);
        setLoadError(failure instanceof Error ? failure.message : 'The workspace could not be loaded.');
        showPage();
      },
    );
    return () => { current = false; };
  }, [api, path, role, revision]);

  // The page and its records switch in two updates that can render in either order. Keep the
  // records that last matched the page on screen, so a page never renders another page's records
  // and never falls back to empty in between.
  const onScreen = useRef<Snapshot>(undefined);
  if (loaded?.path === shown && loaded.session === session) onScreen.current = loaded;
  if (onScreen.current?.session !== session || loadError) onScreen.current = undefined;
  const snapshot = onScreen.current?.path === shown ? onScreen.current : undefined;
  const state = useMemo(() => snapshot
    ? { ...snapshot.state, instant: now, clock: localMinute(new Date(now).toISOString(), snapshot.session.timeZone) }
    : emptyState(), [snapshot, now]);
  const unavailable = () => toast('This action is unavailable in the staff service.', 'warn');
  const act: Store['act'] = {
    signIn: unavailable, reset: unavailable, setTaskState: unavailable, reassign: unavailable,
    verifyFunding: unavailable, attest: unavailable, recordLens: unavailable, recordArrangement: unavailable,
    toggleOpeningCheck: unavailable, approveOpening: unavailable, returnOpening: unavailable,
    makeOffer: unavailable, respondOffer: unavailable, submitMove: unavailable, markUnknown: unavailable,
    toggleMoveCheck: unavailable, confirmMove: unavailable, rejectMove: unavailable, recordCall: unavailable,
    resolveException: unavailable, publishList: unavailable, recheckSource: refresh, reviewOverride: unavailable,
    setDuty: unavailable, setHandover: unavailable, linkLedger: unavailable, reconcile: unavailable,
    queryEntry: unavailable, setDisposition: unavailable, setGrants: unavailable, setMemberStatus: unavailable,
    invite: unavailable,
  };
  const name = session?.name || session?.subject || '';
  const me = {
    id: session?.staffId ?? '', name, initials: name.split(/[ .@-]/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join(''),
    role: role ?? session?.roles[0] ?? 'clerk', title: role ? roles[role].label : '',
  };
  return { state, act, me, toasts, api, commit: unavailable, live: {
    refreshedAt: snapshot?.checked, refreshing: !!snapshot && snapshot.revision !== revision,
    session, signInUrl, pending, ended, error, loadError, navigating: path !== shown, retry: () => session ? refresh() : void recoverSession(),
    async signIn(username, password) {
      await signInRequest({ username, password });
      await recoverSession();
    },
    async signOut() {
      if (!session) return;
      try {
        await signOutRequest(session.csrfToken);
      } catch (failure) {
        if (!(failure instanceof ApiError && failure.status === 401)) {
          toast('Sign-out failed. Please try again.', 'risk');
          return;
        }
      }
      clear();
      hadSession.current = false;
      navigate('/?signin=signed_out');
    },
  } };
}
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const useValue = __LIVE_WORKSPACE__ ? useLiveStore : useDemoStore;
  const value = useValue();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

export type { Task, Opening, Move, Call };
