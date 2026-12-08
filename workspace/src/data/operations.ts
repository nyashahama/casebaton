import type { ApiResult, WorkspaceAPI } from './api';
import type { Role, State } from './types';

type Page<T> = { items: T[]; nextCursor?: string | null };

export type OpeningSummary = ApiResult<'get', '/openings'>['items'][number];
export type ReleasedBooking = ApiResult<'get', '/released-bookings'>['items'][number];
export function needsOpeningApproval({ openingState }: Pick<ReleasedBooking, 'openingState'>): boolean {
  return openingState === null || openingState === 'withdrawn';
}

export type PharmacyCaseRef = Pick<ApiResult<'get', '/workspace'>['cases'][number], 'id' | 'label' | 'procedure' | 'side' | 'bookingId'>;
export type OfferSummary = ApiResult<'get', '/offers'>['items'][number];
export type CandidateScreen = ApiResult<'get', '/openings/{opening}/candidates'>;
export type OpeningCandidate = CandidateScreen['items'][number];
export type PriorityDeparture = ApiResult<'get', '/priority-departures'>['items'][number];
export type MoveSummary = ApiResult<'get', '/moves'>['items'][number];
export type MoveDetail = ApiResult<'get', '/moves/{move}'>;
export type BookingObservation = NonNullable<MoveDetail['bookingObservations']>[number];
export type ContactDetail = ApiResult<'get', '/moves/{move}/patient-contact'> &
  Pick<ApiResult<'post', '/moves/{move}/patient-contact'>, 'instruction'>;
export function recordContactOutcome(contact: ContactDetail, result: Partial<ContactDetail>): ContactDetail {
  return { ...contact, nextReviewAt: undefined, ...result, instruction: undefined, reason: undefined, contactStatus: 'outcome_recorded' };
}

export type SourceSummary = ApiResult<'get', '/sources'>['items'][number];
export type SourceIssue = ApiResult<'get', '/sources/{source}/issues'>['items'][number];
export type ImportStatus = ApiResult<'get', '/imports/{import}'>;
export type OpeningDetailRecord = ApiResult<'get', '/openings/{opening}'>;

export type OperationsData = {
  openings?: OpeningSummary[];
  releases?: ReleasedBooking[];
  pharmacyCases?: PharmacyCaseRef[];
  opening?: OpeningDetailRecord;
  offers?: OfferSummary[];
  moves?: MoveSummary[];
  sourceIssues?: { source: SourceSummary; issues: SourceIssue[] }[];
  candidates?: CandidateScreen;
  candidatesError?: string;
  departures?: PriorityDeparture[];
  move?: MoveDetail;
  contact?: ContactDetail;
};

export const canOperate = (api: WorkspaceAPI, ...capabilities: string[]) =>
  capabilities.some((capability) => api.session.capabilities.includes(capability));

async function allowed<T>(read: () => Promise<T>, ignore: number[] = [403]): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status !== undefined && ignore.includes(status)) return undefined;
    throw error;
  }
}

export async function collect<T>(read: (cursor?: string) => Promise<Page<T>>, first?: Page<T>): Promise<T[]> {
  const page = first ?? await read();
  const items = [...page.items];
  let cursor = page.nextCursor;
  while (cursor) {
    const next = await read(cursor);
    items.push(...next.items);
    cursor = next.nextCursor;
  }
  return items;
}


export async function loadOperations(api: WorkspaceAPI, role: Role, [page = '', id]: string[]): Promise<Partial<State>> {
  const operations: OperationsData = {};
  const jobs: Promise<void>[] = [];
  const load = <K extends keyof OperationsData>(key: K, read: () => Promise<OperationsData[K]>, ignore?: number[]) => {
    jobs.push(allowed(read, ignore).then((data) => { operations[key] = data; }));
  };

  if ((role === 'clerk' && ['', 'openings'].includes(page)) || (role === 'manager' && ['', 'releases'].includes(page))) {
    if (canOperate(api, 'review_opening_candidates', 'approve_opening', 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources')) {
      load('openings', () => collect((cursor) => api.get('/openings', { query: { cursor } })));
    }
    if (role === 'clerk' && canOperate(api, 'create_offer', 'record_offer_response')) {
      load('offers', () => collect((cursor) => api.get('/offers', { query: { cursor } })));
    }
    if (role === 'clerk' && page === 'openings' && id) {
      if (canOperate(api, 'review_opening_candidates', 'approve_opening')) {
        load('opening', () => api.get('/openings/{opening}', { path: { opening: id } }), [403, 404]);
      }
      if (canOperate(api, 'review_opening_candidates')) {
        const readCandidates = (cursor?: string) => api.get('/openings/{opening}/candidates', { path: { opening: id }, query: { cursor } });
        jobs.push((async () => {
          try {
            const first = await readCandidates();
            operations.candidates = { ...first, items: await collect(readCandidates, first), nextCursor: null };
          } catch (error) {
            const status = (error as { status?: number })?.status;
            if (status === 403) return;
            if (status === 404 || status === 409 || status === 422) {
              operations.candidatesError = error instanceof Error ? error.message : 'Candidate screening is no longer open for this slot.';
              return;
            }
            throw error;
          }
        })());
      }
      if (canOperate(api, 'create_offer')) {
        load('departures', async () => (await api.get('/priority-departures', { query: { state: 'all' } }))
          .items.filter((item) => item.openingId === id));
      }
    }
  }

  if (role === 'manager' && ['', 'releases'].includes(page) && canOperate(api, 'record_release_follow_up')) {
    load('releases', () => collect((cursor) => api.get('/released-bookings', { query: { cursor } })));
  }
  if (role === 'pharmacy' && page === '' && canOperate(api, 'verify_resources')) {
    load('pharmacyCases', () => collect(async (after) => {
      const page = await api.get('/workspace', { query: { after } });
      return { items: page.cases.map(({ id, label, procedure, side, bookingId }) => ({ id, label, procedure, side, bookingId })), nextCursor: page.nextCursor };
    }));
  }

  if (['clerk', 'manager', 'booker'].includes(role)) {
    const booking = canOperate(api, 'submit_booking_move', 'reconcile_booking_move');
    const contact = canOperate(api, 'authorise_patient_contact', 'record_patient_contact');
    if (['', 'moves', 'calls', 'history'].includes(page) && (booking || contact)) {
      load('moves', () => collect((cursor) => api.get('/moves', { query: { state: page === 'history' ? 'closed' : undefined, cursor } })));
    }
    if (page === 'moves' && id) {
      const path = { move: id };
      if (booking) load('move', () => api.get('/moves/{move}', { path }), [403, 404]);
      if (contact) load('contact', () => api.get('/moves/{move}/patient-contact', { path }), [403, 404, 409]);
    }
  }
  if (['clerk', 'manager', 'booker'].includes(role) && page === 'exceptions' && canOperate(api, 'review_source_identity')) {
    load('sourceIssues', async () => {
      const sources = await api.get('/sources');
      const queues = await Promise.all(sources.items.map(async (source) => {
        const issues = await allowed(() => collect((cursor) => api.get('/sources/{source}/issues', { path: { source: source.sourceId }, query: { cursor } })));
        return issues && { source, issues };
      }));
      return queues.filter((queue) => queue !== undefined);
    });
  }
  await Promise.all(jobs);
  return { operations };
}

export function createScreenedOffer(api: WorkspaceAPI, screen: CandidateScreen, candidate: OpeningCandidate) {
  if (!candidate.originObservationId) throw new Error('Screen the candidate again to find the current source observation.');
  return api.post('/openings/{opening}/offers', { path: { opening: screen.openingId }, version: screen.openingVersion, body: {
    caseId: candidate.caseId,
    caseVersion: candidate.caseVersion,
    policyId: screen.policyId,
    permissionVersion: candidate.permissionVersion,
    originObservationId: candidate.originObservationId,
    destinationObservationId: screen.destinationObservationId,
  } });
}
