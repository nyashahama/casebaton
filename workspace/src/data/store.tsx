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
import { dayLabel, time, dayTime } from './time';
import type {
  Call, CallOutcome, Capability, Case, Member, Move, Opening, ReqKind, Role, Session, State, Task, TaskState, Toast, Tone,
} from './types';

type Recipe = (draft: State, me: ReturnType<typeof person>) => void;

const KEY = 'casebaton-workspace-v1';
const wrongNumberHold = 'Wrong number reported. Check the contact details against the hospital record.';
const clone = <T,>(value: T): T => structuredClone(value);

export function findSlot(state: State, sessionId: string, start: number) {
  const session = state.sessions.find((s) => s.id === sessionId)!;
  return { session, slot: session.slots.find((s) => s.start === start)! };
}

export function sessionOf(state: State, id: string): Session {
  return state.sessions.find((s) => s.id === id)!;
}

const outcomeText: Record<CallOutcome, string> = {
  reached_accepted: 'Reached · confirmed',
  reached_time: 'Reached · needs time',
  reached_declined: 'Reached · declined',
  no_answer: 'No answer',
  wrong_number: 'Wrong number',
};
export const callOutcomeLabel = (o: CallOutcome) => outcomeText[o];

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
    const note = (c: Case | undefined, at: number, who: string, what: string) => c?.history.push({ at, who, what });
    const setReq = (c: Case, kind: ReqKind, patch: Partial<Case['requirements'][number]>) => {
      const r = c.requirements.find((x) => x.kind === kind)!;
      Object.assign(r, patch);
    };
    const task = (d: State, id: string) => d.tasks.find((t) => t.id === id)!;
    const resolve = (d: State, t: Task, who: string, what: string) => {
      t.state = 'resolved';
      t.history.push({ at: d.clock, who, what });
    };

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

      setTaskState: (taskId: string, next: TaskState, reason?: string) =>
        mutate(`Task ${next.replace('_', ' ')}`, taskId, (d, me) => {
          const t = task(d, taskId);
          t.state = next;
          if (next === 'in_progress' && !t.ownerId) t.ownerId = me.id;
          const words: Record<TaskState, string> = { open: 'Reopened', in_progress: 'Accepted the task', awaiting_evidence: 'Waiting for evidence', resolved: 'Resolved', withdrawn: `Withdrawn · ${reason ?? ''}` };
          t.history.push({ at: d.clock, who: me.name, what: words[next] });
          note(t.caseId ? d.cases[t.caseId] : undefined, d.clock, me.name, `${words[next]}: ${t.title}`);
        }, next === 'in_progress' ? 'Task accepted. It now shows you as owner.' : next === 'withdrawn' ? 'Task withdrawn with reason' : 'Task updated'),

      reassign: (taskId: string, staffId: string) =>
        mutate('Reassigned task', taskId, (d, me) => {
          const t = task(d, taskId);
          const to = person(staffId);
          t.ownerId = staffId;
          t.ownerRole = to.role;
          t.ownerTeam = to.team;
          t.history.push({ at: d.clock, who: me.name, what: `Reassigned to ${to.name}` });
        }, `Reassigned to ${person(staffId).name}. They see it in their workspace now.`),

      verifyFunding: (taskId: string, form: { ref: string; route: string; from: string; to: string; plan: string }) =>
        mutate('Verified funding', taskId, (d, me) => {
          const t = task(d, taskId);
          const c = d.cases[t.caseId!];
          setReq(c, 'funding', { state: 'verified', summary: form.route === 'facility' ? 'Authorised facility financial decision' : 'Scheme approval covers this admission', verifier: me.name, at: d.clock, source: form.ref, validFor: `${form.from} – ${form.to}` });
          c.version += 1;
          resolve(d, t, me.name, `Verified ${form.ref} for ${form.from} – ${form.to}`);
          note(c, d.clock, me.name, `Funding verified · ${form.ref} · ${form.plan}`);
        }, 'Funding verified. The task is closed.'),

      attest: (taskId: string, kind: ReqKind, form: { decision: 'attest' | 'route'; ref: string; note: string; tier?: 1 | 2 | 3 }) =>
        mutate(form.decision === 'attest' ? 'Recorded attestation' : 'Routed clinical question', taskId, (d, me) => {
          const t = task(d, taskId);
          const c = d.cases[t.caseId!];
          if (t.kind === 'priority') {
            if (form.tier) c.tier = form.tier;
            resolve(d, t, me.name, `Priority set to tier ${form.tier} · ${form.ref}`);
            note(c, d.clock, me.name, `Clinical priority reviewed · tier ${form.tier}`);
            return;
          }
          if (form.decision === 'attest') {
            setReq(c, kind, { state: 'verified', verifier: me.name, at: d.clock, source: form.ref, summary: kind === 'clinical' ? `Procedure and ${c.eye.toLowerCase()} side attested` : 'Day-case anaesthetic plan attested', validFor: c.slot ? dayLabel(c.slot.start) : 'Booked date' });
            resolve(d, t, me.name, `Attested · ${form.ref}`);
            note(c, d.clock, me.name, `${kind === 'clinical' ? 'Surgeon' : 'Anaesthesia'} attestation recorded · ${form.ref}`);
          } else {
            setReq(c, kind, { state: 'blocked', summary: form.note || 'Clinician cannot attest yet' });
            t.state = 'awaiting_evidence';
            t.history.push({ at: d.clock, who: me.name, what: `Cannot attest yet: ${form.note}` });
            note(c, d.clock, me.name, `Cannot attest yet: ${form.note}`);
          }
        }, form.decision === 'attest' ? 'Attestation recorded against this booking.' : 'Recorded. The coordinator sees why it is blocked.', form.decision === 'attest' ? 'ok' : 'warn'),

      recordLens: (taskId: string, outcome: 'reserved' | 'arriving' | 'unavailable', ref: string, eta?: string) =>
        mutate('Recorded resource availability', taskId, (d, me) => {
          const t = task(d, taskId);
          const c = d.cases[t.caseId!];
          if (outcome === 'reserved') {
            setReq(c, 'lens', { state: 'verified', summary: 'Specified lens in stock and reserved', verifier: me.name, at: d.clock, source: ref, validFor: c.slot ? dayLabel(c.slot.start) : '' });
            resolve(d, t, me.name, `Reserved · ${ref}`);
          } else if (outcome === 'arriving') {
            const arrival = eta ? `ETA ${eta}` : 'ETA pending';
            setReq(c, 'lens', { state: 'blocked', summary: `On order · ${arrival}`, source: ref });
            t.state = 'awaiting_evidence';
            t.history.push({ at: d.clock, who: me.name, what: `On order · ${ref} · ${arrival}` });
          } else {
            setReq(c, 'lens', { state: 'blocked', summary: 'Specified lens unavailable for this date', source: ref });
            t.state = 'awaiting_evidence';
            t.history.push({ at: d.clock, who: me.name, what: `Unavailable for this date · ${ref}` });
          }
          note(c, d.clock, me.name, `Lens: ${outcome}${ref ? ` · ${ref}` : ''}`);
        }, outcome === 'reserved' ? 'Lens reserved. The readiness check is verified.' : 'Recorded. The coordinator sees the lens is not ready.', outcome === 'reserved' ? 'ok' : 'warn'),

      recordArrangement: (taskId: string, text: string) =>
        mutate('Recorded patient arrangement', taskId, (d, me) => {
          const t = task(d, taskId);
          const c = d.cases[t.caseId!];
          if (t.kind === 'followup') {
            setReq(c, 'patient', { state: 'needed', summary: text, at: d.clock });
            resolve(d, t, me.name, text);
          } else {
            setReq(c, 'patient', { state: 'verified', summary: text, verifier: me.name, at: d.clock, source: 'Practice call record' });
            resolve(d, t, me.name, text);
          }
          note(c, d.clock, me.name, text);
        }, 'Recorded against this booking.'),

      toggleOpeningCheck: (openingId: string, key: keyof Opening['checks']) =>
        setState((prev) => {
          const draft = clone(prev);
          const o = draft.openings.find((x) => x.id === openingId)!;
          o.checks[key] = !o.checks[key];
          return draft;
        }),

      approveOpening: (openingId: string, minutes: number, latestOffer: number) =>
        mutate('Approved staffed opening', openingId, (d, me) => {
          const o = d.openings.find((x) => x.id === openingId)!;
          o.state = 'approved';
          o.minutes = minutes;
          o.latestOffer = latestOffer;
          o.approvedBy = me.name;
          o.approvedAt = d.clock;
          const t = d.tasks.find((x) => x.kind === 'release' && x.state !== 'resolved');
          if (t) resolve(d, t, me.name, `Approved ${minutes} staffed minutes`);
        }, 'Opening approved. The clerk can now offer it from the screened reserve list.'),

      returnOpening: (openingId: string, reason: string) =>
        mutate('Returned release to hospital', openingId, (d, me) => {
          const o = d.openings.find((x) => x.id === openingId)!;
          o.state = 'returned';
          o.note = reason;
          const t = d.tasks.find((x) => x.kind === 'release' && x.state !== 'resolved');
          if (t) { t.state = 'withdrawn'; t.history.push({ at: d.clock, who: me.name, what: `Returned to hospital · ${reason}` }); }
        }, 'Time returned to the hospital. No offer can be made against it.', 'info'),

      makeOffer: (openingId: string, caseId: string, method: string, override?: { skipped: string; reason: string }) =>
        mutate('Created provisional offer', `${openingId} · ${caseId}`, (d, me) => {
          const o = d.openings.find((x) => x.id === openingId)!;
          o.offers.push({ caseId, by: me.name, at: d.clock, expires: d.clock + 120, method, state: 'pending' });
          note(d.cases[caseId], d.clock, me.name, `Offered ${dayTime(o.start)} by ${method.toLowerCase()} · expires ${time(d.clock + 120)}`);
          if (override) {
            d.overrides.unshift({ id: `OV-${d.overrides.length + 1}`, at: d.clock, by: me.name, opening: dayTime(o.start), chosen: caseId, skipped: override.skipped, reason: override.reason, state: 'open' });
          }
        }, 'Offer made. The opening and the patient’s existing place are both held.'),

      respondOffer: (openingId: string, response: 'accepted' | 'declined' | 'no_answer') =>
        mutate(`Recorded offer ${response.replace('_', ' ')}`, openingId, (d, me) => {
          const o = d.openings.find((x) => x.id === openingId)!;
          const offer = o.offers.find((x) => x.state === 'pending')!;
          offer.state = response;
          offer.respondedAt = d.clock;
          const c = d.cases[offer.caseId];
          if (response === 'accepted') {
            o.state = 'filled';
            const dest = findSlot(d, o.sessionId, o.start).slot;
            dest.caseId = c.id;
            dest.held = 'destination';
            if (c.slot) {
              const origin = findSlot(d, c.slot.sessionId, c.slot.start).slot;
              origin.held = 'origin';
            }
            const move: Move = {
              id: `M-${d.moves.length + 1}`, caseId: c.id, openingId, from: c.slot ?? { sessionId: o.sessionId, start: o.start }, to: { sessionId: o.sessionId, start: o.start },
              state: 'prepared', acceptedAt: d.clock, bookerId: 'sipho', checks: { destination: false, origin: false, linked: false },
              history: [{ at: d.clock, who: me.name, what: `Patient accepted ${dayTime(o.start)} · both places held` }],
            };
            d.moves.unshift(move);
            note(c, d.clock, me.name, `Accepted ${dayTime(o.start)} · move ${move.id} prepared for the hospital booker`);
          } else {
            note(c, d.clock, me.name, response === 'declined' ? 'Declined the offer · existing place kept' : 'No answer · existing place kept');
          }
        }, response === 'accepted' ? 'Accepted. A move is prepared for the hospital booker. No confirmation call until both ends are verified.' : 'Recorded. The patient keeps their existing place.', response === 'accepted' ? 'ok' : 'info'),

      submitMove: (moveId: string, ref: string) =>
        mutate('Changed hospital booking', moveId, (d, me) => {
          const m = d.moves.find((x) => x.id === moveId)!;
          m.state = 'submitted';
          m.submittedAt = d.clock;
          m.hospitalRef = ref;
          m.history.push({ at: d.clock, who: me.name, what: `Hospital booking changed · ${ref}` });
          note(d.cases[m.caseId], d.clock, me.name, `Hospital booking instruction · ${ref}`);
        }, 'Recorded. Now check both ends in the hospital record.'),

      markUnknown: (moveId: string) =>
        mutate('Marked move outcome unknown', moveId, (d, me) => {
          const m = d.moves.find((x) => x.id === moveId)!;
          m.state = 'unknown';
          m.history.push({ at: d.clock, who: me.name, what: 'No hospital reply · outcome unknown · both places stay held' });
        }, 'Marked unknown. Both places stay held through handover.', 'warn'),

      toggleMoveCheck: (moveId: string, key: keyof Move['checks']) =>
        setState((prev) => {
          const draft = clone(prev);
          const m = draft.moves.find((x) => x.id === moveId)!;
          m.checks[key] = !m.checks[key];
          return draft;
        }),

      confirmMove: (moveId: string) =>
        mutate('Confirmed move', moveId, (d, me) => {
          const m = d.moves.find((x) => x.id === moveId)!;
          const c = d.cases[m.caseId];
          m.state = 'confirmed';
          m.history.push({ at: d.clock, who: me.name, what: 'Both ends verified in the hospital record · confirmed' });
          const origin = findSlot(d, m.from.sessionId, m.from.start).slot;
          if (origin && !(m.from.sessionId === m.to.sessionId && m.from.start === m.to.start)) {
            delete origin.caseId; delete origin.held;
            origin.released = { caseId: c.id, reason: `Moved to ${dayTime(m.to.start)} · disposition pending` };
          }
          const dest = findSlot(d, m.to.sessionId, m.to.start).slot;
          delete dest.held;
          dest.caseId = c.id;
          delete dest.released;
          c.slot = { ...m.to };
          c.version += 1;
          note(c, d.clock, me.name, `Move confirmed · ${dayTime(m.from.start)} → ${dayTime(m.to.start)}`);
          d.dispositions.unshift({ id: `D-${d.dispositions.length + 1}`, moveLabel: `${c.id} moved to ${dayLabel(m.to.start)}`, slotLabel: dayTime(m.from.start), state: 'pending', note: `Former place released to the hospital at ${time(d.clock)}` });
          const arrive = time(m.to.start - 60);
          d.calls.unshift({
            id: `C-${d.calls.length + 1}`, caseId: c.id, purpose: 'confirmed_move', due: d.clock + 30, state: 'due', moveId,
            title: `Call ${c.initials} about ${dayLabel(m.to.start).split(' ')[0] === 'Mon' ? 'Monday' : dayLabel(m.to.start)}`,
            context: `Move confirmed ${time(d.clock)} · both ends verified by ${me.name}`,
            script: `The hospital has confirmed your operation on ${dayLabel(m.to.start)}. Please arrive at ${arrive}. Your ${dayLabel(m.from.start)} booking has been released.`,
            attempts: [],
          });
        }, 'Move confirmed. A confirmation call is now due in the clerk’s workspace.'),

      rejectMove: (moveId: string) =>
        mutate('Recorded move rejected', moveId, (d, me) => {
          const m = d.moves.find((x) => x.id === moveId)!;
          const c = d.cases[m.caseId];
          m.state = 'rejected';
          m.history.push({ at: d.clock, who: me.name, what: 'Hospital rejected the change · original booking kept' });
          const dest = findSlot(d, m.to.sessionId, m.to.start).slot;
          delete dest.held; delete dest.caseId;
          const origin = findSlot(d, m.from.sessionId, m.from.start).slot;
          if (origin) delete origin.held;
          note(c, d.clock, me.name, 'Hospital rejected the move · original date kept');
          d.calls.unshift({
            id: `C-${d.calls.length + 1}`, caseId: c.id, purpose: 'offer', due: d.clock + 30, state: 'due', moveId,
            title: `Call ${c.initials}: original date kept`, context: `Hospital rejected the change at ${time(d.clock)}`,
            script: `We could not move your operation. Your booking on ${dayLabel(m.from.start)} is unchanged.`, attempts: [],
          });
        }, 'Rejected. The original booking stands and the patient gets a call.', 'warn'),

      recordCall: (callId: string, outcome: CallOutcome) =>
        mutate('Recorded patient contact', callId, (d, me) => {
          const call = d.calls.find((x) => x.id === callId)! as Call;
          call.attempts.push({ at: d.clock, by: me.name, outcome });
          if (outcome === 'wrong_number') d.cases[call.caseId].contactHold = wrongNumberHold;
          if (outcome === 'no_answer') { call.state = 'retry'; call.due = d.clock + 60; }
          else if (outcome === 'reached_time') { call.state = 'retry'; call.due = d.clock + 120; }
          else call.state = 'done';
          note(d.cases[call.caseId], d.clock, me.name, `Call: ${outcomeText[outcome]}`);
        }, outcome === 'no_answer' ? 'No answer. Another attempt is due in an hour.' : outcome === 'wrong_number' ? 'Recorded. A contact hold now applies until the number is verified.' : 'Call recorded.', outcome === 'reached_accepted' ? 'ok' : 'info'),

      resolveException: (id: string, how: 'matched' | 'rejected', confirmation?: string) =>
        mutate(how === 'matched' ? 'Matched import row' : 'Rejected import row', id, (d, me) => {
          const e = d.exceptions.find((x) => x.id === id)!;
          e.state = how;
          if (how === 'matched') e.confirmation = confirmation?.trim();
          if (d.exceptions.every((x) => x.state !== 'open')) {
            const t = d.tasks.find((x) => x.kind === 'identity' && x.state !== 'resolved');
            if (t) resolve(d, t, me.name, 'All rows resolved');
          }
        }, how === 'matched' ? 'Row matched. Your confirmation is in Resolved today.' : 'Row rejected. It won’t appear on the published list.'),

      publishList: (sessionId: string, rows: number) =>
        mutate('Published hospital list', sessionId, (d) => {
          const s = d.sessions.find((x) => x.id === sessionId)!;
          s.version += 1;
          s.checkedAt = d.clock;
        }, `Published. ${rows} rows matched; the previous version is kept.`),

      recheckSource: (sessionId: string) =>
        mutate('Rechecked hospital source', sessionId, (d) => {
          const s = d.sessions.find((x) => x.id === sessionId)!;
          s.checkedAt = d.clock;
        }, 'Source rechecked. No changes since the last version.', 'info'),

      reviewOverride: (id: string, decision: 'accepted' | 'queried', text: string) =>
        mutate(decision === 'accepted' ? 'Accepted priority override' : 'Queried priority override', id, (d, me) => {
          const o = d.overrides.find((x) => x.id === id)!;
          o.state = decision;
          o.reviewNote = text ? `${text} — ${me.name}` : `Accepted by ${me.name}`;
        }, decision === 'accepted' ? 'Override accepted.' : 'Query recorded for the clerk who made the offer.', decision === 'accepted' ? 'ok' : 'info'),

      setDuty: (id: string, staffId: string) =>
        mutate('Assigned duty', id, (d) => {
          const row = d.duty.find((x) => x.id === id)!;
          row.staff = staffId;
        }, `Duty assigned to ${person(staffId).name}.`),

      setHandover: (text: string) =>
        mutate('Updated handover note', 'Theatre 2', (d) => { d.handover = text; }, 'Handover note saved for the next shift.'),

      linkLedger: (id: string, ref: string, amountMinor: number) =>
        mutate('Linked ledger entry', id, (d) => {
          const r = d.register.find((x) => x.id === id)!;
          r.ledgerRef = ref; r.amountMinor = amountMinor; r.finance = 'linked';
        }, 'Ledger entry linked to the episode.'),

      reconcile: (id: string) =>
        mutate('Reconciled episode', id, (d) => {
          const r = d.register.find((x) => x.id === id)!;
          r.finance = 'reconciled'; r.note = undefined;
        }, 'Episode reconciled.'),

      queryEntry: (id: string, text: string) =>
        mutate('Raised finance query', id, (d) => {
          const r = d.register.find((x) => x.id === id)!;
          r.finance = 'query'; r.note = text;
        }, 'Query recorded for follow-up.', 'info'),

      setDisposition: (id: string, state: 'refilled' | 'returned' | 'unused', text: string) =>
        mutate('Recorded slot disposition', id, (d) => {
          const x = d.dispositions.find((y) => y.id === id)!;
          x.state = state; x.note = text;
        }, 'Disposition recorded.'),

      setGrants: (staffId: string, grants: Capability[]) =>
        mutate('Changed facility grants', staffId, (d) => {
          d.members.find((m) => m.staffId === staffId)!.grants = grants;
        }, 'Grants changed. Active sessions are rechecked before their next sensitive action.'),

      setMemberStatus: (staffId: string, status: Member['status']) =>
        mutate(status === 'suspended' ? 'Suspended member' : 'Restored member', staffId, (d) => {
          d.members.find((m) => m.staffId === staffId)!.status = status;
        }, status === 'suspended' ? 'Member marked as suspended.' : 'Member marked as active.', status === 'suspended' ? 'warn' : 'ok'),

      invite: (name: string, role: Role, title: string) =>
        mutate('Invited member', name, (d) => {
          d.members.push({ staffId: `inv-${d.members.length}`, name, title, role, grants: ['view_case'], mfa: false, status: 'invited', lastActive: `Invited ${time(d.clock)}` });
        }, `Demo invitation created for ${name}.`),
    };
  }, [mutate, toast]);

  const me = person(state.meId);
  return { state, me, act, toasts };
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
  return { state, act, me, toasts, api, live: {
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
