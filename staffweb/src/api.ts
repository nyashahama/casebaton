export type Session = {
  subject: string
  timeZone: string
  facilityId: string
  csrfToken: string
  sessionId: string
  canImport: boolean
  canVerify: boolean
}

type Facility = Pick<Session, 'facilityId'>
type MutationSession = Facility & Pick<Session, 'csrfToken'>
type Problem = { code?: string; reason?: string; owner?: string | null }

export type WorkItem = {
  caseId: string
  caseLabel?: string
  bookingId: string
  caseVersion: number
  fundingStatus: string
  taskId: string
  taskState: string
  owner: string
  holdReason: string | null
  dueAt: string | null
  permittedActions: string[]
}

export type Worklist = {
  sessionId: string
  publishedRevision: number | null
  sourceObservedAt: string | null
  publishedRowCount: number | null
  sourceStatus: string
  items: WorkItem[]
  nextCursor: string | null
}

export type ImportReceipt = { commandId: string; importId: string; statusUrl: string }

export type ImportStatus = {
  importId: string
  sessionId: string
  submittedRevision: number
  state: 'received' | 'published' | 'rejected'
  publishedRevision: number | null
  problem: { code: string; record?: number; field?: string } | null
}

export class RequestError extends Error {
  status: number
  problem: Problem

  constructor(status: number, problem: Problem) {
    super(`Request failed (${status})`)
    this.status = status
    this.problem = problem
  }
}

export async function request(path: string, init?: RequestInit, fetcher = fetch) {
  const result = await fetcher(path, { cache: 'no-store', ...init })
  if (!result.ok) {
    const problem = await result.json().catch(() => ({})) as Problem
    throw new RequestError(result.status, problem)
  }
  return result
}

export async function json<T>(path: string, init?: RequestInit, fetcher = fetch): Promise<T> {
  const result = await request(path, init, fetcher)
  return result.json()
}

export function facilityPath(session: Facility, path: string) {
  return `/v1/facilities/${encodeURIComponent(session.facilityId)}${path}`
}

export function uploadList(
  session: MutationSession,
  key: string,
  manifest: File,
  roster: File,
  fetcher = fetch,
) {
  const body = new FormData()
  body.append('manifest', new Blob([manifest], { type: 'application/json' }), manifest.name)
  body.append('roster', new Blob([roster], { type: 'text/csv' }), roster.name)

  return json<ImportReceipt>(facilityPath(session, '/imports'), {
    method: 'POST',
    headers: new Headers({ 'Idempotency-Key': key, 'X-CSRF-Token': session.csrfToken }),
    body,
  }, fetcher)
}

export function commandReceipt<T = ImportReceipt>(session: Facility, operation: string, key: string, fetcher = fetch) {
  return json<T>(facilityPath(session, '/command-receipt'), {
    headers: new Headers({ 'Command-Operation': operation, 'Idempotency-Key': key }),
  }, fetcher)
}

export function isDenied(error: unknown) {
  return error instanceof RequestError && [401, 403].includes(error.status)
}

export function isInterrupted(error: unknown) {
  return !(error instanceof RequestError) || error.status >= 500
}

export function errorMessage(error: unknown) {
  if (error instanceof RequestError) {
    if (error.status === 401) return 'Your session ended. Sign in to continue.'
    if (error.status === 403) return 'Your assignment or grant does not allow this action.'
    if (error.status === 404) return 'This record is unavailable within your current access.'
    if (error.status === 409) return 'This request conflicts with a previous submission. Refresh before trying again.'
    if (error.status === 413) return 'The selected files exceed the upload limit.'
    if (error.status === 400 || error.status === 422) return 'Check the information you submitted and try again.'
  }
  return 'The staff service could not complete the request. Try again.'
}

type FundingScope = {
  facilityId: string
  planId: string
  providerId: string
  procedure: string
  side: string
  validFrom: string
  validThrough: string
}

export type FundingSubmission = {
  kind: 'funding'
  bookingId: string
  status: 'approved'
  issuer: string
  sourceRef: string
  observedAt: string
  scope: FundingScope
}

type FundingEvidence = Omit<FundingSubmission, 'kind' | 'bookingId' | 'status'> & {
  status: string
  evidenceId: string
}

export type BookingCase = {
  caseId: string
  caseLabel?: string
  caseVersion: number
  bookingId: string
  bookingDate: string
  startsAt: string
  planId: string
  providerId: string
  procedure: string
  side: string
  taskId: string | null
  taskState: string | null
  fundingStatus: string
  holdReason: string | null
  permittedActions: string[]
  evidence: FundingEvidence[]
}

type FundingReceipt = {
  commandId: string
  caseId: string
  caseVersion: number
  evidenceId: string
  taskId: string
  taskState: string
  fundingStatus: string
  caseUrl: string
}

export async function getBookingCase(path: string, signal?: AbortSignal) {
  const response = await request(path, { signal })
  return { data: await response.json() as BookingCase, etag: response.headers.get('ETag') }
}

export function saveFunding(
  session: MutationSession,
  caseId: string,
  etag: string,
  key: string,
  body: FundingSubmission,
  fetcher = fetch,
) {
  return json<FundingReceipt>(facilityPath(session, `/cases/${encodeURIComponent(caseId)}/evidence`), {
    method: 'POST',
    headers: new Headers({
      'If-Match': etag,
      'Idempotency-Key': key,
      'X-CSRF-Token': session.csrfToken,
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify(body),
  }, fetcher)
}

export async function recoverFunding(
  session: MutationSession,
  caseId: string,
  etag: string,
  key: string,
  body: FundingSubmission,
  fetcher = fetch,
) {
  try {
    return await commandReceipt<FundingReceipt>(session, 'record_case_evidence', key, fetcher)
  } catch (error) {
    if (!(error instanceof RequestError) || error.status !== 404) throw error
    return saveFunding(session, caseId, etag, key, body, fetcher)
  }
}
