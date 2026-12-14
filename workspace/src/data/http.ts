import type { components, paths } from './api.generated';

// An intermediary may return a partial, malformed, or non-JSON error response.
type Problem = Partial<components['schemas']['Error']>;

function readProblem(value: unknown): Problem {
  if (typeof value !== 'object' || value === null) return {};
  return {
    code: 'code' in value && typeof value.code === 'string' ? value.code : undefined,
    reason: 'reason' in value && typeof value.reason === 'string' ? value.reason : undefined,
    owner: 'owner' in value && (typeof value.owner === 'string' || value.owner === null) ? value.owner as string | null : undefined,
    signInUrl: 'signInUrl' in value && typeof value.signInUrl === 'string' ? value.signInUrl : undefined,
  };
}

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
  contact_proof_does_not_match: 'Contact was not authorised. Check the recipient, their authority and the channel against the current hospital record. Keep contact on hold until they match.',
  contact_proof_required: 'Record the contact evidence first.',
  upload_too_large: 'The file is too large.',
  invalid_login: 'The username or password is not correct.',
};

// Why the service holds funding verification for a booking or opening, and what clears it.
// Source issues pass their own reason codes, which fall back to their words.
const holds: Record<string, string> = {
  opening_unavailable: 'The opening is no longer staffed or its offer window has closed, so it needs no more evidence.',
  source_stale: 'The hospital list is out of date. Verify funding after the list is published again.',
  source_issue: 'An open import issue affects this booking. Verify funding once the source owner resolves it.',
  capacity_needs_review: 'The hospital list does not confirm this opening yet. Verify funding once it does.',
  capacity_occupied: 'Another booking overlaps this opening. The theatre manager needs to review it.',
  procedure_or_side_changed: 'The listed procedure or side differs from the case. Verify funding after clinical review confirms it.',
};

/** A sentence explaining a funding hold reason. */
export function holdMessage(reason: string) {
  return holds[reason] ?? `${reason.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())}.`;
}

export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem;

  constructor(status: number, problem: Problem) {
    const base = problem.reason || (problem.code && messages[problem.code]) || problem.code?.replaceAll('_', ' ') || `Request failed (${status})`;
    super(problem.owner ? `${base} (owner: ${problem.owner})` : base);
    this.status = status;
    this.problem = problem;
  }
}

export function isUncertainReply(error: unknown) {
  return error instanceof TypeError || error instanceof SyntaxError || (error instanceof ApiError && error.status >= 500);
}

type Method = 'get' | 'post';
type FacilityPrefix = '/v1/facilities/{facility}';
type PathFor<M extends Method> = {
  [Path in keyof paths]: paths[Path] extends Record<M, unknown> ? Path : never;
}[keyof paths];
type FacilityPath<M extends Method> = PathFor<M> extends infer Path
  ? Path extends `${FacilityPrefix}${infer Suffix}` ? Suffix : never
  : never;
type Contract<M extends Method, Path extends FacilityPath<M>> =
  `${FacilityPrefix}${Path}` extends keyof paths
    ? M extends keyof paths[`${FacilityPrefix}${Path}`] ? paths[`${FacilityPrefix}${Path}`][M] : never
    : never;

type WireParameters<T> = T extends { parameters: infer Value } ? Value : never;
type Parameter<T, Name extends PropertyKey> = Name extends keyof WireParameters<T> ? NonNullable<WireParameters<T>[Name]> : never;
type ExtraPath<T> = Omit<Parameter<T, 'path'>, 'facility'>;
type Options<T> =
  (keyof ExtraPath<T> extends never ? { path?: never } : { path: ExtraPath<T> }) &
  (Parameter<T, 'query'> extends never ? { query?: never } : { query?: Parameter<T, 'query'> });
type Content<T> = T extends { content: infer Value } ? Value : never;
type ReadBody<T> = T extends { requestBody: infer Request } ? Content<Request> : never;
type Success<T> = T extends { responses: infer Responses }
  ? { [Status in keyof Responses]:
      Status extends 204 ? undefined : Status extends number ? `${Status}` extends `2${string}`
        ? Content<Responses[Status]> extends { 'application/json': infer Body } ? Body : never
        : never : never;
    }[keyof Responses]
  : never;

export type ApiResult<M extends Method, Path extends FacilityPath<M>> = Success<Contract<M, Path>>;
export type ApiBody<Path extends FacilityPath<'post'>> = ReadBody<Contract<'post', Path>> extends { 'multipart/form-data': unknown } ? FormData
  : ReadBody<Contract<'post', Path>> extends { 'application/json': infer Body } ? Body : never;

type WorkspaceReadPath = Exclude<FacilityPath<'get'>, '/command-receipt'>;
type ReceiptPaths = {
  import_list: '/imports';
  record_case_evidence: '/cases/{case}/evidence';
  record_readiness_evidence: '/cases/{case}/evidence';
  save_handover: '/handover';
};
type GetOptions<Path extends WorkspaceReadPath> = Options<Contract<'get', Path>>;
type PostOptions<Path extends FacilityPath<'post'>> = Options<Contract<'post', Path>>
  & ([ApiBody<Path>] extends [never] ? { body?: never } : { body: ApiBody<Path> })
  & (Parameter<Contract<'post', Path>, 'header'> extends { 'If-Match': string } ? { version: number } : { version?: never })
  & { key?: string };

type RequestOptions = {
  path?: Record<string, string>;
  query?: Record<string, string | number | boolean | null | undefined>;
};

function resourcePath(template: string, facilityId: string, options?: RequestOptions) {
  const parameters: Record<string, string> = { ...options?.path, facility: facilityId };
  const path = ('/v1/facilities/{facility}' + template).replace(/\{([^}]+)\}/g, (_, name: string) => encodeURIComponent(parameters[name]));
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(options?.query ?? {})) {
    if (value !== undefined && value !== null) query.set(name, String(value));
  }
  return query.size ? `${path}?${query}` : path;
}

// Fetch JSON once at the transport boundary; its TypeScript shape comes from the matched OpenAPI operation.
async function request<T>(fetcher: typeof fetch, path: string, init?: RequestInit): Promise<T> {
  const response = await fetcher(path, { cache: 'no-store', ...init });
  if (!response.ok) throw new ApiError(response.status, readProblem(await response.json().catch(() => undefined)));
  return response.status === 204 ? undefined as T : response.json();
}

export function sessionRequest() {
  return request<Success<paths['/v1/session']['get']>>(fetch, '/v1/session');
}

export function signInRequest(credentials: ReadBody<paths['/v1/login']['post']>['application/json']) {
  return request<Success<paths['/v1/login']['post']>>(fetch, '/v1/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
  });
}

export function signOutRequest(csrfToken: string) {
  return request<Success<paths['/v1/logout']['post']>>(fetch, '/v1/logout', {
    method: 'POST', headers: { 'X-CSRF-Token': csrfToken },
  });
}

export function workspaceTransport(session: { facilityId: string; csrfToken: string }, expired: () => void, fetcher: typeof fetch = fetch) {
  const send = <Result>(template: string, options?: RequestOptions, init?: RequestInit) =>
    request<Result>(fetcher, resourcePath(template, session.facilityId, options), init).catch((error) => {
      if (error instanceof ApiError && error.status === 401) expired();
      throw error;
    });

  const savedReply = <Result>(operation: string, key: string) =>
    send<Result>('/command-receipt', undefined, { headers: { 'Command-Operation': operation, 'Idempotency-Key': key } });

  return {
    get<Path extends WorkspaceReadPath>(
      template: Path,
      ...args: {} extends GetOptions<NoInfer<Path>> ? [options?: GetOptions<NoInfer<Path>>] : [options: GetOptions<NoInfer<Path>>]
    ): Promise<ApiResult<'get', Path>> {
      return send(template, args[0] as RequestOptions | undefined);
    },
    receipt<Operation extends keyof ReceiptPaths>(operation: Operation, key: string): Promise<ApiResult<'post', ReceiptPaths[Operation]>> {
      return savedReply(operation, key);
    },
    async post<Path extends FacilityPath<'post'>>(template: Path, options: PostOptions<NoInfer<Path>>): Promise<ApiResult<'post', Path>> {
      const { body, version, key = crypto.randomUUID() } = options;
      const multipart = body instanceof FormData;
      const headers = new Headers({ 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': key });
      if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json');
      if (version !== undefined) headers.set('If-Match', `"${version}"`);
      const init = { method: 'POST', headers, body: multipart ? body : JSON.stringify(body) };
      try {
        return await send(template, options as RequestOptions, init);
      } catch (error) {
        // A lost one-time instruction can only be recovered as a readback request.
        // A missing receipt is still uncertain. Do not turn it into a correctable refusal.
        const operation = template === '/moves/{move}/execution-instructions' ? 'issue_booking_instruction'
          : template === '/moves/{move}/patient-contact' ? 'authorise_patient_contact' : undefined;
        if (operation && isUncertainReply(error)) {
          try {
            return await savedReply<ApiResult<'post', Path>>(operation, key);
          } catch {
            throw error;
          }
        }
        // Ordinary commands can replay the exact payload with the original key.
        if (!(error instanceof TypeError)) throw error;
        return send(template, options as RequestOptions, init);
      }
    },
  };
}
