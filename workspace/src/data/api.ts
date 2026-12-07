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
type Problem = { code?: string; reason?: string; owner?: string; signInUrl?: string };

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
  booking_disabled: 'The site has not enabled booking moves yet.',
  contact_disabled: 'The site has not enabled patient contact yet.',
  exports_disabled: 'The site has not enabled restricted exports yet.',
  resource_claimed: 'Another offer already holds this patient or time.',
  capacity_needs_review: 'The hospital list does not confirm this time yet. Check that the latest list shows the same room and surgeon, has no open issues and was checked recently.',
  capacity_occupied: 'This time already overlaps a booking, an offer or another opening.',
  invalid_opening_approval: 'Complete the resource check reference and both times.',
  invalid_cutoff: 'Usable until must be in the future and no later than the start of the released time.',
  follow_up_changed: 'The released patient’s follow-up changed. Reload the release and try again.',
  release_needs_review: 'The release cannot be used yet: the hospital list is out of date, or its procedure or side differs from the case.',
  booking_unreleased: 'The hospital list still shows this booking.',
  opening_unavailable: 'This opening is no longer staffed or its offer window has closed.',
  opening_not_staffed: 'This opening is no longer staffed.',
  opening_version_changed: 'The opening changed. Reload it and try again.',
  candidate_context_changed: 'The opening or policy changed while you were screening. Reload the candidates.',
  candidate_not_eligible: 'This patient is no longer eligible for the opening.',
  offer_closed: 'This offer is already closed.',
  offer_expired: 'This offer has expired.',
  offer_no_longer_eligible: 'The patient is no longer eligible, so the offer cannot be accepted.',
  move_checks_required: 'Record both hospital checks before submitting.',
  move_checks_stale: 'The hospital checks are too old. Check both places again.',
  move_instruction_expired: 'The booking instruction has expired. Check both places again before requesting a new one.',
  move_readback_does_not_match: 'The hospital result does not match the published list. Choose the matching observation or publish the latest list.',
  move_no_longer_eligible: 'The move is no longer eligible. Review the case before going further.',
  invalid_readiness_request: 'Choose the evidence to request.',
  readiness_observation_stale: 'The source check is too old for this policy. Check the source again.',
  readiness_date_mismatch: 'The evidence dates do not cover the booking date.',
  readiness_scope_changed: 'The booking changed. Review the current details and record the evidence again.',
  newer_readiness_observation_exists: 'Newer evidence is already recorded for this case.',
  unapproved_readiness_issuer: 'That source issuer is not approved for this evidence.',
  observation_in_future: 'The check time cannot be in the future.',
  invalid_task_owner: 'That person cannot take this task. They need access to the case and its tasks.',
  escalation_owner_required: 'This task has no escalation owner.',
  task_closed: 'This task is already closed.',
  task_already_acknowledged: 'This task has already been accepted.',
  task_requires_workflow_evidence: 'Close this task by recording the evidence it asks for.',
  outcome_already_recorded: 'An outcome is already recorded. Use Correct to change it.',
  register_revision_changed: 'The register entry changed. Reload the case and try again.',
  posting_after_observation: 'The posting date is after the ledger check. Check the ledger again or correct the date.',
  outcome_evidence_mismatch: 'The evidence does not match this outcome.',
  invalid_outcome: 'Check the outcome details and try again.',
  invalid_slot_disposition: 'That outcome cannot be recorded for the former slot. Check the choice and its evidence.',
  slot_revision_changed: 'The former slot changed. Look it up again.',
  imports_paused: 'List imports are paused for this facility.',
  waiting_list_conflict: 'The waiting-list reference already belongs to another case.',
  session_conflict: 'That session overlaps another session in the same room or with the same surgeon.',
  identity_conflict: 'That identity is already linked to another record.',
  intake_self_assignment: 'Choose someone else as the clinical owner or funding liaison.',
  contact_proof_required: 'Record the contact evidence first.',
  upload_too_large: 'The file is too large.',
  invalid_login: 'The username or password is not correct.',
};

export class ApiError extends Error {
  constructor(public status: number, public problem: Problem) {
    const base = problem.reason || (problem.code && messages[problem.code]) || problem.code?.replaceAll('_', ' ') || `Request failed (${status})`;
    super(problem.owner ? `${base} (owner: ${problem.owner})` : base);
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
  receipt<T>(operation: string, key: string): Promise<T>;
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
    receipt: (operation, key) => send('/command-receipt', {
      headers: { 'Command-Operation': operation, 'Idempotency-Key': key },
    }),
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
