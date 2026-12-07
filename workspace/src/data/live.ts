import type { WorkspaceAPI } from './api';
import { ApiError } from './api';
import { DAY } from './time';
import type { Case, ReleasedBooking, Role, Session, State, Task, TaskKind } from './types';

type DirectoryCase = {
  id: string; label: string; procedure: string; side: string; priority: string; practice: string;
  waitingSince: string; version: number; plan: string | null; bookingId: string | null;
  sessionId: string | null; sessionRef: string | null; room: string | null; provider: string | null;
  sessionStart: string | null; sessionEnd: string | null; startsAt: string | null; endsAt: string | null;
  observedAt: string | null; revision: number | null; fundingStatus: string | null;
};

export type CaseFacts = {
  caseVersion: number; bookingDate: string; bookingId?: string; openingId?: string; openingVersion?: number;
  planId: string | null; providerId: string | null; procedure: string; side: string;
  fundingStatus: string; holdReason: string | null; permittedActions: string[];
};

type TaskRow = NonNullable<Task['live']> & {
  taskId: string; caseId: string; state: Task['state']; ownerStaffId: string | null;
  ownerName?: string | null; ownerRole: string | null; escalationOwnerId: string | null;
  escalationOwnerName?: string | null; dueAt: string;
};

const kinds: Record<string, [TaskKind, string]> = {
  funding: ['funding', 'Verify funding'], clinical: ['clinical', 'Verify procedure and side'],
  clinical_list_review: ['clinical', 'Review procedure and side on theatre list'],
  anaesthesia: ['anaesthesia', 'Review anaesthesia'], resources: ['lens', 'Verify resources'],
  displacement_follow_up: ['followup', 'Follow up with released patient'],
  move_follow_up: ['followup', 'Follow up on move'],
  move_withdrawal_follow_up: ['followup', 'Follow up on withdrawn move'],
  patient_follow_up: ['followup', 'Follow up with patient'],
  identity: ['identity', 'Resolve source identity'],
};

const epoch = Date.UTC(2026, 2, 13);
export function localMinute(value: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (key: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === key)?.value);
  return (Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - epoch) / 60000;
}

export function emptyState(): State {
  return { clock: 0, meId: '', cases: {}, sessions: [], tasks: [], openings: [], moves: [], calls: [],
    exceptions: [], register: [], dispositions: [], members: [], audit: [], overrides: [], duty: [], handover: '' };
}

async function allPages<T>(read: (cursor: string) => Promise<{items: T[]; nextCursor: string | null}>) {
  const items: T[] = [];
  let cursor = '';
  do {
    const page = await read(cursor);
    items.push(...page.items);
    cursor = page.nextCursor ?? '';
  } while (cursor);
  return items;
}

export async function loadWorkspace(api: WorkspaceAPI, role: Role, rest: string[]): Promise<State> {
  const { staffId, timeZone, capabilities } = api.session;
  const minute = (iso: string) => localMinute(iso, timeZone);
  const state = { ...emptyState(), clock: minute(new Date().toISOString()), meId: staffId };
  if (role === 'admin' || role === 'finance') return state;

  const detailId = rest[0] === 'tasks' ? rest[1] : '';
  const taskState = rest[0] === 'done' ? 'closed' : rest[0] === 'worklist' ? 'all' : 'open';
  const releasedBookings: ReleasedBooking[] = [];
  const [directory, tasks, detail] = await Promise.all([
    role !== 'pharmacy' && capabilities.includes('view_case')
      ? allPages<DirectoryCase>(async (cursor) => {
        const page = await api.get<{ cases: DirectoryCase[]; releasedBookings?: ReleasedBooking[]; nextCursor: string }>(`/workspace?after=${encodeURIComponent(cursor)}`);
        if (!cursor && page.releasedBookings) releasedBookings.push(...page.releasedBookings);
        return { items: page.cases, nextCursor: page.nextCursor };
      }) : [],
    capabilities.includes('manage_task') ? allPages<TaskRow>((cursor) =>
      api.get<{ items: TaskRow[]; nextCursor: string | null }>(`/tasks?state=${taskState}&cursor=${encodeURIComponent(cursor)}`)) : ([] as TaskRow[]),
    detailId ? api.get<TaskRow>(`/tasks/${encodeURIComponent(detailId)}`).catch((error) => {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }) : undefined,
  ]);
  state.releasedBookings = releasedBookings;

  const sessions = new Map<string, Session>();
  for (const row of directory) {
    const c: Case = {
      id: row.id, label: row.label, initials: '', eye: row.side === 'left' ? 'Left' : row.side === 'right' ? 'Right' : row.side,
      procedure: row.procedure, surgeonId: row.provider ?? '', practice: row.practice, scheme: row.plan ?? '—',
      priority: row.priority, tier: 3, waitingSince: row.waitingSince.slice(0, 10), version: row.version,
      bookingId: row.bookingId ?? undefined, optIn: false, language: '', phone: '', lens: '', history: [],
      requirements: row.bookingId ? [{
        kind: 'funding', owner: 'Funding liaison', summary: 'Current booking funding',
        state: row.fundingStatus === 'verified' ? 'verified' : 'needed',
      }] : [],
    };
    state.cases[c.id] = c;
    if (!row.sessionId || !row.startsAt || !row.endsAt || !row.sessionStart || !row.sessionEnd || !row.observedAt) continue;
    const start = minute(row.startsAt);
    c.slot = { sessionId: row.sessionId, start };
    let session = sessions.get(row.sessionId);
    if (!session) {
      const sessionStart = minute(row.sessionStart);
      session = {
        id: row.sessionId, theatre: row.room ?? row.sessionRef ?? 'Theatre',
        day: Math.floor(sessionStart / DAY), start: sessionStart, end: minute(row.sessionEnd),
        checkedAt: minute(row.observedAt), version: row.revision ?? 0, surgeonId: row.provider ?? '', slots: [],
      };
      sessions.set(row.sessionId, session);
    }
    session.checkedAt = Math.min(session.checkedAt, minute(row.observedAt));
    session.slots.push({ start, minutes: minute(row.endsAt) - start, caseId: row.id });
  }
  state.sessions = [...sessions.values()].sort((a, b) => a.start - b.start);
  state.sessions.forEach((session) => session.slots.sort((a, b) => a.start - b.start));

  if (detail) {
    const index = tasks.findIndex((task) => task.taskId === detail.taskId);
    if (index >= 0) tasks[index] = detail;
    else tasks.push(detail);
  }
  const dutyKinds: Partial<Record<Role, string[]>> = {
    surgeon: ['clinical', 'clinical_list_review', 'priority'],
    anaesthetist: ['anaesthesia'],
    pharmacy: ['resources'],
  };
  state.tasks = tasks.filter((row) => dutyKinds[role]?.includes(row.kind) ?? true).map((row) => {
    const [kind, title] = kinds[row.kind] ?? ['identity', row.kind.replaceAll('_', ' ')];
    return {
      id: row.taskId, kind, title, caseId: row.caseId, detail: state.cases[row.caseId]?.label ?? row.caseId,
      // Every task read here is assigned to the signed-in person, directly or through their role.
      ownerRole: role, ownerId: row.ownerStaffId ?? staffId, due: minute(row.dueAt), state: row.state,
      ownerLabel: row.ownerStaffId === staffId ? 'You'
        : row.ownerName || (row.ownerRole ? row.ownerRole.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()) + ' team' : 'Another staff member'),
      escalation: row.escalationOwnerName || (row.escalationOwnerId ? 'Escalation owner' : '—'), history: [], live: row,
    };
  });
  if (rest[0] === 'worklist' && capabilities.includes('view_worklist')) {
    type FundingRow = { caseId: string; taskId: string; taskState: Task['state']; dueAt: string; owner: string; holdReason: string | null };
    const pages = await Promise.all(state.sessions.map((session) =>
      allPages<FundingRow>((cursor) => api.get(`/worklist?sessionUuid=${session.id}&taskState=all&cursor=${encodeURIComponent(cursor)}`))
        .catch((error) => {
          if (error instanceof ApiError && [403, 404].includes(error.status)) return [];
          throw error;
        }),
    ));
    const known = new Set(state.tasks.map((task) => task.id));
    for (const row of pages.flat()) {
      if (known.has(row.taskId)) continue;
      known.add(row.taskId);
      state.tasks.push({
        id: row.taskId, caseId: row.caseId, kind: 'funding', title: 'Verify funding',
        detail: row.holdReason?.replaceAll('_', ' ') ?? 'Funding for the current booking',
        due: minute(row.dueAt), state: row.taskState, ownerTeam: row.owner, ownerRole: 'practice',
        escalation: '—', history: [],
      });
    }
  }
  return state;
}
