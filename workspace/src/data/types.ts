import type { OperationsData } from './operations';

// The workspace's records. Every name, case and date is fictional.
// Times are minutes from 00:00 on Friday 13 March 2026, the working day
// the whole data set describes; Monday 16 March 08:00 is 3 × 1440 + 480.

export type Role =
  | 'clerk'
  | 'manager'
  | 'booker'
  | 'practice'
  | 'surgeon'
  | 'anaesthetist'
  | 'pharmacy'
  | 'finance'
  | 'admin';

export type Tone = 'ok' | 'warn' | 'info' | 'risk' | 'plain' | 'signal';

export type Staff = {
  id: string;
  name: string;
  initials: string;
  role: Role;
  title: string;
  team?: string;
};

export type Eye = string;

export type ReqKind = 'clinical' | 'anaesthesia' | 'funding' | 'lens' | 'team' | 'patient';
export type ReqState = 'verified' | 'needed' | 'recheck' | 'blocked';

export type Requirement = {
  kind: ReqKind;
  state: ReqState;
  summary: string;
  owner: string;
  verifier?: string;
  at?: number;
  source?: string;
  validFor?: string;
};

export type CaseEvent = { at: number; who: string; what: string };

export type Case = {
  id: string;
  label?: string;
  priority?: string;
  bookingId?: string;
  initials: string;
  eye: Eye;
  procedure: string;
  surgeonId: string;
  practice: string;
  scheme: string;
  tier: 1 | 2 | 3;
  waitingSince: string;
  optIn: boolean;
  language: string;
  phone: string;
  contactHold?: string;
  version: number;
  slot?: { sessionId: string; start: number };
  lens: string;
  requirements: Requirement[];
  history: CaseEvent[];
};

export type Slot = {
  start: number;
  minutes: number;
  caseId?: string;
  held?: 'origin' | 'destination';
  released?: { caseId: string; reason: string };
};

export type Session = {
  id: string;
  theatre: string;
  day: number;
  start: number;
  end: number;
  surgeonId: string;
  version: number;
  checkedAt: number;
  slots: Slot[];
};

export type TaskState = 'open' | 'in_progress' | 'awaiting_evidence' | 'resolved' | 'withdrawn';
export type TaskKind =
  | 'funding'
  | 'clinical'
  | 'anaesthesia'
  | 'lens'
  | 'patient'
  | 'release'
  | 'followup'
  | 'identity'
  | 'priority';

export type ReleasedBooking = {
  bookingId: string;
  caseId: string;
  caseLabel: string;
  procedure: string;
  side: string;
  disposition: string;
  sessionId: string;
  sessionRef: string;
  room: string;
  provider: string | null;
  startsAt: string;
  endsAt: string;
  observedAt: string;
  bookingObservationId: string;
  followUpTaskId: string | null;
  hasOpening: boolean;
};

export type Task = {
  id: string;
  live?: {
    bookingId: string | null;
    openingId: string | null;
    version: number;
    kind: string;
    context: string;
    /** Names from the task detail read; list reads leave them out. */
    ownerName?: string;
    escalationOwnerName?: string;
    /** People who can see the case and manage its tasks, for a handover. */
    assignees?: { staffId: string; name: string }[];
    clinicalReview?: {
      bookingObservationId: string;
      listedProcedure: string;
      listedSide: string;
      caseProcedure: string;
      caseSide: string;
      canConfirm: boolean;
    };
  };
  kind: TaskKind;
  caseId?: string;
  title: string;
  detail: string;
  ownerRole: Role;
  ownerTeam?: string;
  ownerId?: string;
  /** The owner as shown in live mode: "You", a name or a role. */
  ownerLabel?: string;
  due: number;
  state: TaskState;
  escalation: string;
  history: CaseEvent[];
};

export type Candidate = {
  caseId: string;
  fit: 'ready' | 'blocked' | 'not_opted_in';
  reason: string;
};

export type OfferState = 'pending' | 'accepted' | 'declined' | 'no_answer' | 'expired';

export type Offer = {
  caseId: string;
  by: string;
  at: number;
  expires: number;
  method: string;
  state: OfferState;
  respondedAt?: number;
};

export type OpeningState = 'reported' | 'approved' | 'filled' | 'withdrawn' | 'returned';

export type Opening = {
  id: string;
  sessionId: string;
  start: number;
  minutes: number;
  releasedCaseId: string;
  reason: string;
  reportedBy: string;
  reportedAt: number;
  state: OpeningState;
  approvedBy?: string;
  approvedAt?: number;
  latestOffer: number;
  checks: { room: boolean; surgeon: boolean; anaesthesia: boolean; recovery: boolean };
  candidates: Candidate[];
  offers: Offer[];
  note?: string;
};

export type MoveState = 'prepared' | 'submitted' | 'unknown' | 'confirmed' | 'rejected';

export type Move = {
  id: string;
  caseId: string;
  openingId?: string;
  from: { sessionId: string; start: number };
  to: { sessionId: string; start: number };
  state: MoveState;
  acceptedAt: number;
  submittedAt?: number;
  bookerId: string;
  checks: { destination: boolean; origin: boolean; linked: boolean };
  hospitalRef?: string;
  history: CaseEvent[];
};

export type CallPurpose = 'confirmed_move' | 'offer' | 'released';
export type CallOutcome = 'reached_accepted' | 'reached_time' | 'no_answer' | 'wrong_number' | 'reached_declined';

export type Call = {
  id: string;
  caseId: string;
  purpose: CallPurpose;
  due: number;
  state: 'due' | 'done' | 'retry';
  title: string;
  context: string;
  script: string;
  attempts: { at: number; by: string; outcome: CallOutcome }[];
  moveId?: string;
  openingId?: string;
};

export type IdentityException = {
  id: string;
  sessionId: string;
  row: number;
  source: string;
  problem: string;
  suggestion?: string;
  state: 'open' | 'matched' | 'rejected';
};

export type RegisterOutcome = 'completed' | 'cancelled_day' | 'not_recorded';
export type FinanceState = 'pending' | 'linked' | 'reconciled' | 'query';

export type RegisterEntry = {
  id: string;
  sessionLabel: string;
  day: number;
  caseId: string;
  outcome: RegisterOutcome;
  registerRef?: string;
  episodeRef: string;
  ledgerRef?: string;
  amount?: number;
  finance: FinanceState;
  moved?: string;
  note?: string;
};

export type Disposition = {
  id: string;
  moveLabel: string;
  slotLabel: string;
  state: 'refilled' | 'returned' | 'unused' | 'pending';
  note: string;
};

export type Capability =
  | 'view_case'
  | 'publish_list'
  | 'manage_task'
  | 'approve_opening'
  | 'create_offer'
  | 'execute_booking'
  | 'verify_funding'
  | 'attest_clinical'
  | 'attest_anaesthesia'
  | 'record_resource'
  | 'authorise_patient_contact'
  | 'record_outcome'
  | 'reconcile_finance'
  | 'manage_members';

export type Member = {
  staffId: string;
  name: string;
  title: string;
  role: Role | 'other';
  grants: Capability[];
  mfa: boolean;
  status: 'active' | 'suspended' | 'invited';
  lastActive: string;
};

export type AuditEntry = { at: number; who: string; role: string; action: string; object: string };

export type Override = {
  id: string;
  at: number;
  by: string;
  opening: string;
  chosen: string;
  skipped: string;
  reason: string;
  state: 'open' | 'accepted' | 'queried';
  reviewNote?: string;
};

export type Duty = { id: string; duty: string; staff: string; until: string };

export type Toast = { id: number; text: string; tone: Tone };

export type State = {
  operations?: OperationsData;
  releasedBookings?: ReleasedBooking[];
  clock: number;
  meId: string;
  cases: Record<string, Case>;
  sessions: Session[];
  tasks: Task[];
  openings: Opening[];
  moves: Move[];
  calls: Call[];
  exceptions: IdentityException[];
  register: RegisterEntry[];
  dispositions: Disposition[];
  members: Member[];
  audit: AuditEntry[];
  overrides: Override[];
  duty: Duty[];
  handover: string;
};
