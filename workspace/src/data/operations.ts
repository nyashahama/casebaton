import type { ApiResult, WorkspaceAPI } from './api';
import type { Role, State } from './types';

type Page<T> = { items: T[]; nextCursor?: string | null };

export type OpeningSummary = ApiResult<'get', '/openings'>['items'][number];
export const openingPlace = (opening?: OpeningSummary) => [opening?.sessionRef, opening?.roomRef].filter(Boolean).join(' · ');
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

const contactHolds: Record<string, string> = {
  booking_needs_readback: 'Ask the hospital booker to check the current booking against the latest list.',
  booking_changed: 'The booking changed. Ask the hospital booker to confirm the new details.',
  booking_conflict: 'The bookings conflict. Ask the hospital booker to reconcile both places.',
  opening_withdrawn: 'The opening was withdrawn. Ask the hospital booker to verify the current place.',
  contact_held: 'Ask the supervisor to review the hold in the hospital contact record.',
  permission_changed: 'Check the latest reserve permission and recipient authority with the supervisor.',
  preference_needs_review: 'Ask the supervisor to review the recorded date preferences and restrictions.',
  effects_fenced: 'The service is in recovery. Ask the site administrator to check its status.',
  contact_disabled: 'Patient contact is disabled at this facility. Check with the site administrator.',
};

export function contactHold(reason?: string) {
  const action = contactHolds[reason ?? ''] ?? 'Ask the supervisor to review the hospital record before continuing.';
  return 'Do not contact the patient. ' + action;
}

export type SourceSummary = ApiResult<'get', '/sources'>['items'][number];
export type SourceIssue = ApiResult<'get', '/sources/{source}/issues'>['items'][number];
export type ImportStatus = ApiResult<'get', '/imports/{import}'>;
export type OpeningDetailRecord = ApiResult<'get', '/openings/{opening}'>;
type EvidenceBooking = ApiResult<'get', '/cases/{case}'>;

export function evidenceChanges(before: EvidenceBooking, after: EvidenceBooking, funding: boolean, formatTime: (value: string) => string) {
  if (before.caseId !== after.caseId || before.openingId !== after.openingId || before.bookingId !== after.bookingId) return [];
  const changes: string[] = [];
  function compare(label: string, previous?: string | null, current?: string | null) {
    if (previous !== current) changes.push(`${label} changed from ${previous ?? 'unspecified'} to ${current ?? 'unspecified'}.`);
  }
  if (before.startsAt || after.startsAt) {
    compare('Start', before.startsAt ? formatTime(before.startsAt) : before.bookingDate, after.startsAt ? formatTime(after.startsAt) : after.bookingDate);
  } else {
    compare('Booking date', before.bookingDate, after.bookingDate);
  }
  compare('Provider', before.providerId, after.providerId);
  compare('Procedure', before.procedure, after.procedure);
  compare('Side', before.side, after.side);
  if (funding) compare('Plan', before.planId, after.planId);
  return changes;
}

const queueNames = { openings: 'Staffed openings', offers: 'Offers', handoffs: 'Accepted offers', releases: 'Releases', moves: 'Move and contact work', departures: 'Priority reviews', sourceIssues: 'Import exceptions' };

export type OperationsData = {
  unavailable?: string[];
  openings?: OpeningSummary[];
  releases?: ReleasedBooking[];
  pharmacyCases?: PharmacyCaseRef[];
  opening?: OpeningDetailRecord;
  offers?: OfferSummary[];
  handoffs?: OfferSummary[];
  offerHistory?: OfferSummary[];
  moves?: MoveSummary[];
  sourceIssues?: { source: SourceSummary; issues: SourceIssue[] }[];
  candidates?: CandidateScreen;
  candidatesError?: string;
  departures?: PriorityDeparture[];
  move?: MoveDetail;
  contact?: ContactDetail;
};

type OpeningRow = { opening?: OpeningSummary; offer?: OfferSummary; handoff?: OfferSummary };

// The service reads these queues independently. One response can cross an
// acceptance or a confirmation. Never offer a second action on the same place.
export function openingQueue(data: OperationsData = {}) {
  const rows = new Map<string, OpeningRow>();
  for (const opening of data.openings ?? []) rows.set(opening.openingId, { opening });
  const closed = new Set(data.offerHistory?.map(item => item.offerId));
  for (const offer of data.offers ?? []) {
    if (!closed.has(offer.offerId)) rows.set(offer.openingId, { opening: rows.get(offer.openingId)?.opening, offer });
  }
  for (const handoff of data.handoffs ?? []) {
    rows.set(handoff.openingId, { opening: rows.get(handoff.openingId)?.opening, handoff });
  }
  for (const move of data.moves ?? []) {
    if (move.work === 'patient_contact') rows.delete(move.openingId);
  }
  return rows;
}

/** Only use work already returned for this role. An accepted offer is not a confirmed move. */
export function pendingChange(state: Pick<State, 'moves' | 'operations'>, caseId: string) {
  const demo = state.moves.find(move => move.caseId === caseId && move.state !== 'confirmed' && move.state !== 'rejected');
  if (demo) return { kind: 'move' as const, id: demo.id, state: demo.state };
  const { moves, handoffs } = state.operations ?? {};
  const booking = moves?.find(move => move.caseId === caseId && move.work === 'booking');
  if (booking) return { kind: 'move' as const, id: booking.moveId, state: booking.state };
  const receipt = handoffs?.find(offer => offer.caseId === caseId &&
    !moves?.some(move => move.work === 'patient_contact' && move.openingId === offer.openingId));
  if (receipt) return { kind: 'receipt' as const, id: receipt.openingId, state: 'accepted' };
}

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
    jobs.push(allowed(read, ignore).then((data) => {
      operations[key] = data;
      if (!page && data === undefined && key in queueNames) {
        (operations.unavailable ??= []).push(queueNames[key as keyof typeof queueNames]);
      }
    }));
  };

  const clerkLists = role === 'clerk' && page === 'lists' && !id && canOperate(api, 'review_opening_candidates');
  if (clerkLists || (role === 'clerk' && ['', 'openings'].includes(page)) || (role === 'manager' && ['', 'releases'].includes(page))) {
    if (canOperate(api, 'review_opening_candidates', 'approve_opening', 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources')) {
      load('openings', () => collect((cursor) => api.get('/openings', { query: { cursor } })));
    }
    if (role === 'clerk' && canOperate(api, 'create_offer', 'record_offer_response')) {
      load('offers', () => collect((cursor) => api.get('/offers', { query: { cursor } })));
      load('handoffs', () => collect(cursor => api.get('/offers', { query: { state: 'handoff', cursor } })));
      if (id) load('offerHistory', () => collect(cursor => api.get('/offers', { query: { state: 'history', openingId: id, cursor } })), [400, 403]);
    }
    if (role === 'clerk' && page === 'openings' && id) {
      if (canOperate(api, 'approve_opening')) {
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

  if (!page && ((role === 'manager' && canOperate(api, 'review_priority_departure')) ||
    (role === 'clerk' && canOperate(api, 'create_offer')))) {
    load('departures', async () => (await api.get('/priority-departures', { query: { state: 'open' } })).items);
  }
  if (role === 'manager' && ['', 'releases'].includes(page) && canOperate(api, 'record_release_follow_up')) {
    load('releases', () => collect((cursor) => api.get('/released-bookings', { query: { cursor } })));
  }
  if (['practice', 'surgeon', 'anaesthetist', 'pharmacy'].includes(role) && ['', 'tasks', 'schedule'].includes(page)
    && canOperate(api, 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources')) {
    load('openings', () => collect(cursor => api.get('/openings', { query: { cursor } })));
  }
  if (role === 'pharmacy' && ['', 'tasks', 'schedule'].includes(page) && canOperate(api, 'verify_resources')) {
    load('pharmacyCases', () => collect(async (after) => {
      const page = await api.get('/workspace', { query: { after } });
      return { items: page.cases.map(({ id, label, procedure, side, bookingId }) => ({ id, label, procedure, side, bookingId })), nextCursor: page.nextCursor };
    }));
  }

  if (['clerk', 'manager', 'booker'].includes(role)) {
    const booking = canOperate(api, 'submit_booking_move', 'reconcile_booking_move');
    const contact = canOperate(api, 'authorise_patient_contact', 'record_patient_contact');
    if (page === 'cases' && id && canOperate(api, 'view_case')) {
      const receipts = role === 'clerk' && canOperate(api, 'create_offer', 'record_offer_response');
      if (receipts) load('handoffs', async () => (await collect<OfferSummary>(cursor =>
        api.get('/offers', { query: { state: 'handoff', cursor } }))).filter(offer => offer.caseId === id));
      if (booking || (receipts && contact)) load('moves', async () => (await collect<MoveSummary>(cursor =>
        api.get('/moves', { query: { cursor } }))).filter(move => move.caseId === id));
    }
    if ((clerkLists || ['', 'moves', 'calls', 'history'].includes(page)) && (booking || contact)) {
      load('moves', () => collect((cursor) => api.get('/moves', { query: { state: page === 'history' ? 'closed' : undefined, cursor } })));
    }
    if (page === 'moves' && id) {
      const path = { move: id };
      if (booking) load('move', () => api.get('/moves/{move}', { path }), [403, 404]);
      if (contact) load('contact', () => api.get('/moves/{move}/patient-contact', { path }), [403, 404, 409]);
    }
  }
  if (['clerk', 'manager', 'booker'].includes(role) && (page === 'exceptions' || (!page && role !== 'booker')) && canOperate(api, 'review_source_identity')) {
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

// A focus refresh can replace the list while a clerk is reviewing an action.
// Never pair the earlier choice with a different policy, priority order or observation.
export function sameScreening(before: CandidateScreen, after: CandidateScreen | undefined, caseId: string) {
  if (!after || before.openingId !== after.openingId || before.openingVersion !== after.openingVersion ||
      before.policyId !== after.policyId || before.destinationObservationId !== after.destinationObservationId ||
      before.serviceDate !== after.serviceDate || before.usableUntil !== after.usableUntil ||
      before.holdReason !== after.holdReason || before.offersEnabled !== after.offersEnabled ||
      before.offerWindowMinutes !== after.offerWindowMinutes || before.requiredChecks.join() !== after.requiredChecks.join()) return false;
  const index = before.items.findIndex(item => item.caseId === caseId);
  const previous = before.items[index];
  const current = after.items[index];
  return !!previous && !!current && current.caseId === caseId &&
    previous.caseVersion === current.caseVersion && previous.permissionVersion === current.permissionVersion &&
    previous.originObservationId === current.originObservationId && previous.eligible === current.eligible &&
    before.items.slice(0, index).every((item, i) => item.caseId === after.items[i]?.caseId && item.eligible === after.items[i]?.eligible);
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
