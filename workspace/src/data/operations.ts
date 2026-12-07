import type { WorkspaceAPI } from './api';
import type { Role, State } from './types';

type Page<T> = { items: T[]; nextCursor: string | null };

export type OpeningSummary = {
  openingId: string; sessionId: string; state: string; version: number; startsAt: string; usableUntil: string;
};
export type ReleasedBooking = {
  bookingId: string; bookingObservationId: string; caseId: string; caseLabel: string; disposition: string;
  sessionRef: string; startsAt: string; endsAt: string; observedAt: string;
  followUpTaskId: string | null; followUpState: string | null; followUpOwnerName: string | null; openingState: string | null;
};
export function needsOpeningApproval({ openingState }: Pick<ReleasedBooking, 'openingState'>): boolean {
  return openingState === null || openingState === 'withdrawn';
}

export type PharmacyCaseRef = { id: string; label: string; procedure: string; side: string; bookingId: string | null };
export type OfferSummary = {
  offerId: string; caseId: string; openingId: string; state: string; version: number; expiresAt: string;
};
export type OpeningCandidate = {
  caseId: string; caseLabel: string; caseVersion: number; originObservationId: string | null;
  priority: string; waitingSince: string; permissionVersion: number; eligible: boolean; blockers: string[];
  /** Evidence already asked for at this opening and not yet recorded. */
  requests?: { kind: string; taskId: string; state: string; ownerName: string; dueAt: string }[];
};
export type CandidateScreen = Page<OpeningCandidate> & {
  openingId: string; openingVersion: number; policyId: string; destinationObservationId: string;
  serviceDate: string; usableUntil: string; holdReason: string | null; offersEnabled: boolean;
};
/** A request to offer an opening out of priority order, and its review. */
export type PriorityDeparture = {
  id: string; version: number; openingId: string; openingVersion: number; openingStart: string | null;
  caseId: string; caseLabel: string; priority: string; reason: string; requestedBy: string; requestedById: string;
  requestedAt: string; decision: 'approved' | 'declined' | null; decisionNote: string | null;
  decidedBy: string | null; decidedAt: string | null; offerId: string | null;
};
export type MoveSummary = {
  moveId: string; caseId: string; openingId: string; state: string; version: number; work: 'booking' | 'patient_contact' | 'history';
};
/** One end of a move: a list slot, or a waiting-list place. */
export type MoveEnd = { disposition: string; sessionRef?: string; start?: string; end?: string; waitingListRef?: string };
export type BookingObservation = {
  bookingObservationId: string; bookingId: string; disposition: string; sessionRef: string;
  startsAt: string; endsAt: string; observedAt: string;
};
export type MoveDetail = Omit<MoveSummary, 'openingId' | 'work'> & {
  createdAt?: string; submittedAt?: string; offerId: string; operationKey?: string;
  bookingObservations?: BookingObservation[]; nextReviewAt?: string;
  /** Where the patient is now and where the move takes them. */
  origin?: MoveEnd; destination?: MoveEnd;
};
export type ContactDetail = MoveDetail & {
  contactStatus: string; reason?: string; channel?: string; bookingId?: string; bookingObservationId?: string;
  permissionId?: string; attemptId?: string; attemptOwnerStaffId?: string; outcome?: string;
  instruction?: { channel: string; verifiedChannelRef: string; startsAt: string; endsAt: string; usableUntil: string };
};
export function recordContactOutcome(contact: ContactDetail, result: Partial<ContactDetail>): ContactDetail {
  return { ...contact, nextReviewAt: undefined, ...result, instruction: undefined, reason: undefined, contactStatus: 'outcome_recorded' };
}

export type SourceSummary = {
  sourceId: string; sourceRef: string; activeEpochId: string | null; activeEpochKey: string | null;
  sessions: { sessionId: string; sessionRef: string; startsAt: string; endsAt: string; roomRef: string; providerRef: string | null }[];
};
export type SourceIssue = {
  issueId: string; sessionId: string; importId: string | null; reason: string; openedAt: string;
  record: number | null; field: string | null; version: number;
};
export type ImportStatus = {
  importId: string; sessionId: string; submittedRevision: number; state: string; publishedRevision: number | null;
  problem: { code: string; record?: number; field?: string } | null;
};

export type OpeningDetailRecord = {
  openingId: string; sessionId: string; state: string; version: number;
  startsAt: string; endsAt?: string; usableUntil: string; resourceCheckRef?: string;
};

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

async function collectPages<T>(read: (cursor: string) => Promise<Page<T>>, first?: Page<T>): Promise<T[]> {
  const page = first ?? await read('');
  const items = [...page.items];
  let cursor = page.nextCursor;
  while (cursor) {
    const next = await read(cursor);
    items.push(...next.items);
    cursor = next.nextCursor;
  }
  return items;
}

export function collect<T>(api: WorkspaceAPI, path: string, first?: Page<T>): Promise<T[]> {
  const separator = path.includes('?') ? '&' : '?';
  return collectPages((cursor) => api.get(cursor ? `${path}${separator}cursor=${encodeURIComponent(cursor)}` : path), first);
}

export async function loadOperations(api: WorkspaceAPI, role: Role, [page = '', id]: string[]): Promise<Partial<State>> {
  const operations: OperationsData = {};
  const jobs: Promise<void>[] = [];
  const load = <K extends keyof OperationsData>(key: K, read: () => Promise<OperationsData[K]>, ignore?: number[]) => {
    jobs.push(allowed(read, ignore).then((data) => { operations[key] = data; }));
  };

  if ((role === 'clerk' && ['', 'openings'].includes(page)) || (role === 'manager' && ['', 'releases'].includes(page))) {
    if (canOperate(api, 'review_opening_candidates', 'approve_opening', 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources')) {
      load('openings', () => collect(api, '/openings'));
    }
    if (role === 'clerk' && canOperate(api, 'create_offer', 'record_offer_response')) {
      load('offers', () => collect(api, '/offers'));
    }
    if (role === 'clerk' && page === 'openings' && id) {
      if (canOperate(api, 'review_opening_candidates', 'approve_opening')) {
        load('opening', () => api.get<OpeningDetailRecord>(`/openings/${encodeURIComponent(id)}`), [403, 404]);
      }
      if (canOperate(api, 'review_opening_candidates')) {
        const path = `/openings/${encodeURIComponent(id)}/candidates`;
        jobs.push((async () => {
          try {
            const first = await api.get<CandidateScreen>(path);
            operations.candidates = { ...first, items: await collect(api, path, first), nextCursor: null };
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
        load('departures', async () => (await api.get<{ items: PriorityDeparture[] }>('/priority-departures?state=all'))
          .items.filter((item) => item.openingId === id));
      }
    }
  }

  if (role === 'manager' && ['', 'releases'].includes(page) && canOperate(api, 'record_release_follow_up')) {
    load('releases', () => collect(api, '/released-bookings'));
  }
  if (role === 'pharmacy' && page === '' && canOperate(api, 'verify_resources')) {
    load('pharmacyCases', () => collectPages(async (cursor) => {
      const path = cursor ? `/workspace?after=${encodeURIComponent(cursor)}` : '/workspace';
      const page = await api.get<{ cases: PharmacyCaseRef[]; nextCursor: string }>(path);
      return { items: page.cases.map(({ id, label, procedure, side, bookingId }) => ({ id, label, procedure, side, bookingId })), nextCursor: page.nextCursor };
    }));
  }

  if (['clerk', 'manager', 'booker'].includes(role)) {
    const booking = canOperate(api, 'submit_booking_move', 'reconcile_booking_move');
    const contact = canOperate(api, 'authorise_patient_contact', 'record_patient_contact');
    if (['', 'moves', 'calls', 'history'].includes(page) && (booking || contact)) {
      load('moves', () => collect(api, page === 'history' ? '/moves?state=closed' : '/moves'));
    }
    if (page === 'moves' && id) {
      const path = `/moves/${encodeURIComponent(id)}`;
      if (booking) load('move', () => api.get(path), [403, 404]);
      if (contact) load('contact', () => api.get(`${path}/patient-contact`), [403, 404, 409]);
    }
  }
  if (['clerk', 'manager', 'booker'].includes(role) && page === 'exceptions' && canOperate(api, 'review_source_identity')) {
    load('sourceIssues', async () => {
      const sources = await api.get<{ items: SourceSummary[] }>('/sources');
      const queues = await Promise.all(sources.items.map(async (source) => {
        const issues = await allowed(() => collect<SourceIssue>(api, `/sources/${source.sourceId}/issues`));
        return issues && { source, issues };
      }));
      return queues.filter((queue) => queue !== undefined);
    });
  }
  await Promise.all(jobs);
  return { operations };
}

export function createScreenedOffer(api: WorkspaceAPI, screen: CandidateScreen, candidate: OpeningCandidate) {
  return api.post(`/openings/${screen.openingId}/offers`, {
    caseId: candidate.caseId,
    caseVersion: candidate.caseVersion,
    policyId: screen.policyId,
    permissionVersion: candidate.permissionVersion,
    originObservationId: candidate.originObservationId,
    destinationObservationId: screen.destinationObservationId,
  }, screen.openingVersion);
}
