import { sessionRequest, workspaceTransport } from './http';
import type { components } from './api.generated';
import type { Role } from './types';
import { roleOrder } from '../roles';

export { ApiError, holdMessage, isUncertainReply, signInRequest, signOutRequest } from './http';
export type { ApiBody, ApiResult } from './http';

export type LiveSession = components['schemas']['SessionInfo'] & {
  roles: Role[];
  /** The workspace most of the account's grants belong to. Sign-in opens it first. */
  home: Role;
  capabilities: string[];
};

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
  const value = await sessionRequest();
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

export type WorkspaceAPI = ReturnType<typeof workspaceAPI>;

export function workspaceAPI(session: LiveSession, refresh: () => void, expired: () => void) {
  return { session, refresh, ...workspaceTransport(session, expired) };
}
