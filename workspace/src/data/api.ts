import type { Role } from './types';
import { roleOrder } from '../roles';

export type LiveSession = {
  staffId: string;
  subject: string;
  facilityId: string;
  csrfToken: string;
  timeZone: string;
  canImport: boolean;
  canVerify: boolean;
  roles: Role[];
  capabilities: string[];
  signInUrl?: string;
};

type Grant = { role: string; capability: string };
type Problem = { code?: string; reason?: string; signInUrl?: string };

export class ApiError extends Error {
  constructor(public status: number, public problem: Problem) {
    super(problem.reason || problem.code?.replaceAll('_', ' ') || `Request failed (${status})`);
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
  const grantedRoles = new Set<Role>();
  for (const { role, capability } of value.grants) {
    if (workspaceRoles[role]) grantedRoles.add(workspaceRoles[role]);
    if (dutyWorkspaces[capability]) grantedRoles.add(dutyWorkspaces[capability]);
  }
  const roles = roleOrder.filter((role) => grantedRoles.has(role));
  const capabilities = [...new Set(value.grants.map(({ capability }) => capability))];
  return { ...value, roles, capabilities };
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
