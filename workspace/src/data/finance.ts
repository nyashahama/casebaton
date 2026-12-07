import type { WorkspaceAPI } from './api';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function isRecordId(value: string) {
  return uuid.test(value.trim());
}

function recordId(value: string) {
  if (!isRecordId(value)) throw new Error('Enter a valid CaseBaton ID.');
  return value.trim().toLowerCase();
}

export function caseOutcomePath(id: string) {
  return `/cases/${recordId(id)}/outcomes`;
}

export type RegisterOutcomeEntry = {
  registerEntryId?: string;
  registerRevisionId: string;
  revision: number;
  epochId?: string;
  operationRef: string;
  sessionId: string;
  bookingId?: string | null;
  moveId?: string | null;
  procedureCode: string;
  side: string;
  disposition: string;
  happenedAt: string;
};

export type CaseOutcomes = {
  caseId: string;
  caseVersion: number;
  register?: RegisterOutcomeEntry[];
  finance?: Posting[];
};

type RegisterCorrection = {
  sourceObservationId: string;
  caseId: string;
  caseCorrectionRef?: string;
  sessionId: string;
  procedureCode: string;
  side: string;
  disposition: string;
  happenedAt: string;
};

export async function recordRegisterCorrection(api: WorkspaceAPI, outcome: CaseOutcomes, prior: RegisterOutcomeEntry, change: RegisterCorrection) {
  const reassigning = change.caseId !== outcome.caseId;
  if (reassigning && !change.caseCorrectionRef) throw new Error('Enter the approved case correction reference.');
  const targetPath = caseOutcomePath(change.caseId);
  const target = reassigning ? await api.get<CaseOutcomes>(targetPath) : outcome;
  const sessionId = change.sessionId || prior.sessionId;
  const keepLinks = !reassigning && sessionId === prior.sessionId;
  return api.post(targetPath, {
    kind: 'register',
    register: {
      operationRef: prior.operationRef,
      previousRevisionId: prior.registerRevisionId,
      sourceObservationId: change.sourceObservationId,
      sessionId,
      ...(keepLinks && prior.bookingId && { bookingId: prior.bookingId }),
      ...(keepLinks && prior.moveId && { moveId: prior.moveId }),
      ...(reassigning && { previousCaseId: outcome.caseId, caseCorrectionRef: change.caseCorrectionRef }),
      procedureCode: reassigning ? change.procedureCode : prior.procedureCode,
      side: reassigning ? change.side : prior.side,
      disposition: change.disposition,
      happenedAt: change.happenedAt,
    },
  }, target.caseVersion);
}

export type Posting = {
  postingId: string;
  postingRef: string;
  kind: string;
  currency: string;
  amountMinor: number;
  postedOn: string;
  settledOn: string | null;
  reversesPostingId?: string | null;
};

export function remainingPostingMinor(posting: Posting, ledger: Posting[]) {
  if (posting.kind === 'reversal' || !Number.isSafeInteger(posting.amountMinor)) return 0;
  const refunded = ledger.reduce((sum, entry) =>
    entry.kind === 'reversal' && entry.reversesPostingId === posting.postingId ? sum + entry.amountMinor : sum, 0);
  return Math.max(0, posting.amountMinor + refunded);
}

export function awaitsRemittance(posting: Posting, ledger: Posting[]) {
  if (posting.settledOn) return false;
  if (posting.kind === 'reversal') {
    return ledger.some((original) => original.postingId === posting.reversesPostingId && original.kind === 'collection');
  }
  return posting.kind === 'collection' && remainingPostingMinor(posting, ledger) > 0;
}

function currencyDigits(currency: string) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

function postingAmountParts({ currency, amountMinor }: Pick<Posting, 'currency' | 'amountMinor'>) {
  const precision = currencyDigits(currency);
  const amount = BigInt(Math.abs(amountMinor));
  const scale = 10n ** BigInt(precision);
  const fraction = precision ? `.${(amount % scale).toString().padStart(precision, '0')}` : '';
  return { units: amount / scale, fraction };
}

export function formatPostingAmount(posting: Pick<Posting, 'currency' | 'amountMinor'>) {
  if (!Number.isSafeInteger(posting.amountMinor)) return 'Amount unavailable';
  const { units, fraction } = postingAmountParts(posting);
  return `${posting.currency} ${posting.amountMinor < 0 ? '−' : ''}${units.toLocaleString('en-US')}${fraction}`;
}

export function postingAmountInput(posting: Pick<Posting, 'currency' | 'amountMinor'>) {
  const { units, fraction } = postingAmountParts(posting);
  return `${units}${fraction}`;
}

type CollectionInput = {
  sourceObservationId: string;
  postingRef: string;
  currency: string;
  amount: string;
  postedOn: string;
};

function minorUnits(amount: string, currency: string) {
  const precision = currencyDigits(currency);
  const [whole, fraction = ''] = amount.split('.');
  if (!/^\d+(\.\d+)?$/.test(amount) || fraction.length > precision) {
    throw new Error(`Enter a positive amount with up to ${precision} decimal places.`);
  }
  const value = Number(whole + fraction.padEnd(precision, '0'));
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Enter a valid positive amount.');
  return value;
}

export type FinancePostingKind = 'collection' | 'consumables' | 'lens' | 'staffing' | 'overtime' | 'coordination' | 'service';

export function recordCollection(api: WorkspaceAPI, outcome: CaseOutcomes, input: CollectionInput) {
  return recordFinancePosting(api, outcome, { ...input, kind: 'collection' });
}

export function recordFinancePosting(api: WorkspaceAPI, outcome: CaseOutcomes, input: CollectionInput & { kind: FinancePostingKind }) {
  const { amount, ...finance } = input;
  return api.post(caseOutcomePath(outcome.caseId), {
    kind: 'finance',
    finance: { ...finance, sourceObservationId: recordId(finance.sourceObservationId), amountMinor: minorUnits(amount, finance.currency) },
  }, outcome.caseVersion);
}

type ReversalInput = Omit<CollectionInput, 'currency'> & { posting: Posting };

export function recordReversal(api: WorkspaceAPI, outcome: CaseOutcomes, input: ReversalInput) {
  const { amount, posting, ...finance } = input;
  const remaining = remainingPostingMinor(posting, outcome.finance ?? []);
  const reversal = minorUnits(amount, posting.currency);
  if (reversal > remaining) throw new Error('The reversal amount cannot exceed the remaining posting balance.');
  return api.post(caseOutcomePath(outcome.caseId), {
    kind: 'finance',
    finance: {
      ...finance,
      kind: 'reversal',
      currency: posting.currency,
      sourceObservationId: recordId(finance.sourceObservationId),
      amountMinor: -reversal,
      reversesPostingId: recordId(posting.postingId),
    },
  }, outcome.caseVersion);
}

type SettlementInput = { postingId: string; sourceObservationId: string; settledOn: string };

export function recordSettlement(api: WorkspaceAPI, outcome: CaseOutcomes, input: SettlementInput) {
  return api.post(caseOutcomePath(outcome.caseId), {
    kind: 'finance_settlement',
    financeSettlement: { ...input, sourceObservationId: recordId(input.sourceObservationId) },
  }, outcome.caseVersion);
}

export type FormerSlot = {
  slotRevisionId: string;
  endpointKind: 'origin' | 'destination';
  disposition: string;
  revision: number;
};

type SlotChoices = {
  formerSlot: { sessionRef?: string; start?: string; end?: string; waitingListRef?: string } | null;
  openings: { openingId: string; state: string; approvedAt: string }[];
  completions: { registerRevisionId: string; happenedAt: string }[];
};

export type SlotDispositions = {
  moveId: string;
  version: number;
  items: FormerSlot[];
  hasOriginSlot?: boolean;
  hasDestinationSlot?: boolean;
  choices?: SlotChoices;
  destinationChoices?: SlotChoices;
};

export function slotDispositionPath(id: string) {
  return `/moves/${recordId(id)}/slot-dispositions`;
}

type DispositionInput = {
  disposition: string;
  sourceObservationId: string;
  endpointKind?: 'origin' | 'destination';
  successorOpeningId?: string;
  registerRevisionId?: string;
};

export function recordFormerSlot(api: WorkspaceAPI, move: SlotDispositions, input: DispositionInput) {
  const endpointKind = input.endpointKind ?? 'origin';
  const previousRevisionId = move.items.find((item) => item.endpointKind === endpointKind)?.slotRevisionId;
  return api.post(slotDispositionPath(move.moveId), {
    ...input,
    sourceObservationId: recordId(input.sourceObservationId),
    endpointKind,
    previousRevisionId,
  }, move.version);
}

export type ReportCohort = {
  cohortId: string;
  cohortKey: string;
  definitionRef: string;
  windowStart: string;
  windowEndExclusive: string;
  analysisCutoff: string;
  latestRunId: string | null;
  latestRevision: number | null;
  latestSourceAsOf: string | null;
};

export type ReportMeasure = { metric: string; unit: string } & (
  { suppressed: true } |
  { suppressed: false; numerator: string | null; denominator: string | null; excludedCount: number; missingCount: number }
);

export type SessionReport = {
  revision: number;
  analysisCutoff: string;
  sourceAsOf: string;
  measures: ReportMeasure[];
};

type CohortPage = { cohorts: ReportCohort[]; nextAfter: string | null };

export async function readCohorts(api: WorkspaceAPI) {
  const cohorts: ReportCohort[] = [];
  let after: string | null = null;
  do {
    const page: CohortPage = await api.get(after ? `/reports/cohorts?after=${encodeURIComponent(after)}` : '/reports/cohorts');
    cohorts.push(...page.cohorts);
    after = page.nextAfter;
  } while (after);
  return cohorts;
}

export function formatReportMeasure(measure: ReportMeasure) {
  if (measure.suppressed) return 'Suppressed';
  if (measure.numerator == null) return '—';
  const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  if (!measure.unit.includes('/')) {
    const amount = /^-?\d+$/.test(measure.numerator) ? BigInt(measure.numerator) : Number(measure.numerator);
    return format.format(amount);
  }
  const denominator = Number(measure.denominator);
  return denominator ? format.format(Number(measure.numerator) / denominator) : '—';
}
