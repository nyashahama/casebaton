import type { Role } from './types';
import { roleOrder } from '../roles';

export type LiveSession = {
  staffId: string;
  subject: string;
  /** Display name from the staff profile. Empty when the site has not recorded one. */
  name: string;
  facilityId: string;
  csrfToken: string;
  timeZone: string;
  canImport: boolean;
  canVerify: boolean;
  roles: Role[];
  /** The workspace most of the account's grants belong to. Sign-in opens it first. */
  home: Role;
  capabilities: string[];
  signInUrl?: string;
};

type Grant = { role: string; capability: string };
type Problem = { code?: string; reason?: string; signInUrl?: string };

// What staff read when the service refuses a command. Unlisted codes fall back to their words.
const messages: Record<string, string> = {
  not_permitted: 'Your account does not have permission for this.',
  not_found: 'This record is no longer available to you.',
  version_changed: 'Someone else changed this record. Reload it and try again.',
  csrf_required: 'Your session needs refreshing. Reload the page and try again.',
  sign_in_required: 'Your session has ended. Sign in again.',
  key_reused: 'This request was already sent with different details. Reload and try again.',
  own_membership: 'Administrators cannot change their own access. Ask another administrator.',
  already_member: 'That email address already belongs to a member or an open invitation.',
  invalid_role: 'Choose a role, and the practice it covers for practice roles.',
  invalid_invitation: 'Enter a name and a valid work email address.',
  separate_reviewer_required: 'A different reviewer must decide on your own request.',
  departure_pending: 'A priority review for this patient and opening is already open.',
  higher_priority_candidate: 'A higher-priority patient is eligible for this opening. Request a priority review first.',
  reason_required: 'Give a reason of at least ten characters.',
  invalid_decision: 'Choose a decision. A decline needs a note.',
  invalid_duty: 'Choose a duty, an active member and an end time within 14 days.',
  query_closed: 'This query has already been answered.',
  offers_disabled: 'The site has not enabled offers yet.',
  resource_claimed: 'Another offer already holds this patient or time.',
};

export class ApiError extends Error {
  constructor(public status: number, public problem: Problem) {
    super(problem.reason || (problem.code && messages[problem.code]) || problem.code?.replaceAll('_', ' ') || `Request failed (${status})`);
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: 'no-store', ...init });
  if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => ({})));
  return response.status === 204 ? undefined as T : response.json();
}

const workspaceRoles: Record<string, Role> = {
  theatre_clerk: 'clerk', theatre_lead: 'manager', theatre_supervisor: 'manager',
  hospital_booker: 'booker', funding_liaison: 'practice', practice_coordinator: 'practice',
  surgeon: 'surgeon', anaesthetist: 'anaesthetist', pharmacy: 'pharmacy',
  finance_reviewer: 'finance', report_reviewer: 'finance', site_administrator: 'admin',
};

// A facility can assign clinical duties to a supervisor or another named role.
const dutyWorkspaces: Record<string, Role> = {
  verify_clinical: 'surgeon', verify_anaesthesia: 'anaesthetist', verify_resources: 'pharmacy',
};

export async function readSession(): Promise<LiveSession> {
  const value = await request<LiveSession & { grants: Grant[] }>('/v1/session');
  const weight = new Map<Role, number>();
  const add = (role: Role) => weight.set(role, (weight.get(role) ?? 0) + 1);
  for (const { role, capability } of value.grants) {
    if (workspaceRoles[role]) add(workspaceRoles[role]);
    if (dutyWorkspaces[capability]) add(dutyWorkspaces[capability]);
  }
  const roles = roleOrder.filter((role) => weight.has(role));
  const home = [...roles].sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0))[0] ?? 'clerk';
  const capabilities = [...new Set(value.grants.map(({ capability }) => capability))];
  return { ...value, roles, home, capabilities };
}

export type WorkspaceAPI = {
  session: LiveSession;
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown, version?: number, key?: string): Promise<T>;
  refresh(): void;
};

export function workspaceAPI(session: LiveSession, refresh: () => void, expired: () => void): WorkspaceAPI {
  const base = `/v1/facilities/${encodeURIComponent(session.facilityId)}`;
  const send = <T,>(path: string, init?: RequestInit) => request<T>(base + path, init).catch((error) => {
    if (error instanceof ApiError && error.status === 401) expired();
    throw error;
  });
  return {
    session, refresh,
    get: (path) => send(path),
    async post<T>(path: string, body: unknown, version?: number, key?: string) {
      const form = body instanceof FormData;
      const headers = new Headers({
        'X-CSRF-Token': session.csrfToken,
        'Idempotency-Key': key ?? crypto.randomUUID(),
      });
      if (!form) headers.set('Content-Type', 'application/json');
      if (version !== undefined) headers.set('If-Match', `"${version}"`);
      const init = { method: 'POST', headers, body: form ? body : JSON.stringify(body) };
      try {
        return await send<T>(path, init);
      } catch (error) {
        // A lost response can follow a committed write. Replay the exact command key.
        if (!(error instanceof TypeError)) throw error;
        return send<T>(path, init);
      }
    },
  };
}
