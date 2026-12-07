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
  booking_not_current: 'This case does not have a current hospital booking for this decision.',
  procedure_or_side_changed: 'The listed procedure or eye side differs from the operative case.',
  source_stale: 'The hospital list source is stale and must be rechecked first.',
  readiness_observation_stale: 'The observation time is too old or in the future.',
  unapproved_readiness_issuer: 'This source issuer is not approved in the current site policy.',
  readiness_date_mismatch: 'The validity dates must cover the operation date.',
  readiness_scope_changed: 'The procedure, eye side, or surgeon no longer matches.',
  booking_unreleased: 'Only a cancelled or deferred booking can be released.',
  release_needs_review: 'The released booking needs clinical or source review first.',
  opening_not_staffed: 'This opening is no longer staffed.',
  opening_expired: 'This opening’s usable cutoff has passed.',
  opening_version_changed: 'This opening changed while you were reviewing it. Reload and try again.',
  offer_not_open: 'This offer is no longer open.',
  offer_expired: 'This offer has expired.',
  move_not_prepared: 'This move is no longer in the prepared state.',
  move_not_submitted: 'Submit hospital preflight checks before issuing an instruction.',
  move_checks_stale: 'Hospital check times must be at or after the move was prepared and not in the future.',
  move_no_longer_eligible: 'This move is no longer eligible under current evidence or booking state.',
  move_not_confirmed: 'Confirm the hospital booking move before authorising patient contact.',
  contact_proof_required: 'Enter the verified recipient, authority, and contact channel references.',
  contact_proof_does_not_match: 'The entered recipient, authority, or channel reference does not match the recorded reserve permission.',
  booking_observation_changed: 'The confirmed hospital booking changed. Reload this contact record and try again.',
  contact_no_longer_authorised: 'This contact attempt can no longer be authorised.',
  export_unavailable: 'This export has expired, been revoked, or is no longer permitted.',
  export_already_revoked: 'This export has already been revoked.',
  export_retention_required: 'No retention rule is configured for restricted exports.',
  effects_fenced: 'External booking and contact actions are fenced until recovery is released.',
  recovery_not_active: 'No recovery generation is currently active.',
  recovery_scan_required: 'Scan the external journal markers before resolving or releasing recovery.',
  recovery_reviews_pending: 'Resolve every pending recovery review before releasing the fence.',
  recovery_intents_pending: 'Close all open offers, active moves, and unsettled contact attempts before releasing recovery.',
  recovery_already_released: 'This recovery generation has already been released.',
  recovery_journal_unavailable: 'The independent effect journal is unavailable.',
  outcome_source_unavailable: 'The referenced witness observation is unavailable or of the wrong kind.',
  outcome_evidence_mismatch: 'The outcome details do not match the session, booking, or referenced posting.',
  outcome_already_recorded: 'This outcome or posting reference has already been recorded.',
  posting_after_observation: 'The posting or settlement date cannot be after the witness check time.',
  event_after_observation: 'The operation time cannot be after the witness check time.',
  observation_in_future: 'The check time cannot be in the future.',
  register_revision_changed: 'Someone else revised this register entry. Reload and try again.',
  slot_revision_changed: 'Someone else revised this slot disposition. Reload and try again.',
  verified_replacement_publication_required: 'Publish a newer valid full list revision before reconciling this issue.',
  replacement_key_already_exists: 'That replacement external key already exists in the active epoch.',
  verified_identity_proof_required: 'A fresh verified identity link is required for replacement.',
  task_closed: 'This task is already closed.',
  task_already_acknowledged: 'This task has already been accepted.',
  task_requires_workflow_evidence: 'Record the required verification evidence to close this task.',
  invalid_task_owner: 'Choose another active staff member who has access to this case and task.',
  escalation_owner_required: 'No escalation owner is recorded for this task.',
  report_cutoff_not_reached: 'The cohort analysis cutoff has not been reached yet.',
  report_cohort_scope_or_dates: 'The cohort analysis cutoff must be in the future and after every selected session, and each session must fall inside the date window.',
  invalid_reporting_cohort: 'Check the cohort key, reference, date window, and selected sessions and cases.',
  invalid_source_cutoff: 'The source cutoff must be at or after the analysis cutoff and after any previous revision.',
  report_cohort_changed: 'The cohort definition changed while preparing this report. Reload and try again.',
  report_revision_changed: 'Another report revision was prepared first. Reload and try again.',
  invalid_slot_disposition: 'Choose a valid slot outcome and any required successor opening or register revision reference.',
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
