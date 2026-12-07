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
  revision?: number;
  epochId?: string;
  operationRef: string;
  sessionId?: string;
  bookingId?: string | null;
  moveId?: string | null;
  procedureCode?: string;
  side?: string;
  disposition: string;
  happenedAt: string;
};

export type CaseOutcomes = {
  caseId: string;
  caseVersion: number;
  register?: { registerRevisionId: string; revision: number; operationRef: string; disposition: string; happenedAt: string }[];
  finance?: Posting[];
};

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

export function formatPostingAmount({ currency, amountMinor }: Pick<Posting, 'currency' | 'amountMinor'>) {
  if (!Number.isSafeInteger(amountMinor)) return 'Amount unavailable';
  const format = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  const precision = format.resolvedOptions().maximumFractionDigits ?? 2;
  const amount = BigInt(Math.abs(amountMinor));
  const scale = 10n ** BigInt(precision);
  const units = (amount / scale).toLocaleString('en-US');
  const fraction = (amount % scale).toString().padStart(precision, '0');
  return `${currency} ${amountMinor < 0 ? '−' : ''}${units}${precision ? `.${fraction}` : ''}`;
}

type CollectionInput = {
  sourceObservationId: string;
  postingRef: string;
  currency: string;
  amount: string;
  postedOn: string;
};

/** Turn a decimal amount such as 1250.50 into minor units, or throw a message for the form. */
export function minorUnits(amount: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new Error('Enter a positive amount with up to two decimal places.');
  const [whole, fraction = ''] = amount.split('.');
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Enter a valid positive amount.');
  return value;
}

export function recordCollection(api: WorkspaceAPI, outcome: CaseOutcomes, input: CollectionInput) {
  const { amount, ...finance } = input;
  const amountMinor = minorUnits(amount);
  return api.post(caseOutcomePath(outcome.caseId), {
    kind: 'finance',
    finance: { ...finance, kind, sourceObservationId: recordId(finance.sourceObservationId), amountMinor },
  }, outcome.caseVersion);
}

type ReversalInput = {
  sourceObservationId: string;
  postingRef: string;
  postedOn: string;
  reverses: Pick<Posting, 'postingId' | 'currency' | 'amountMinor'>;
};

export function recordReversal(api: WorkspaceAPI, outcome: CaseOutcomes, input: ReversalInput) {
  if (!Number.isSafeInteger(input.reverses.amountMinor) || input.reverses.amountMinor <= 0) {
    throw new Error('Only positive postings can be reversed.');
  }
  return api.post(caseOutcomePath(outcome.caseId), {
    kind: 'finance',
    finance: {
      sourceObservationId: recordId(input.sourceObservationId),
      postingRef: input.postingRef,
      kind: 'reversal',
      currency: input.reverses.currency,
      amountMinor: -input.reverses.amountMinor,
      postedOn: input.postedOn,
      reversesPostingId: recordId(input.reverses.postingId),
    },
  }, outcome.caseVersion);
}

type ReversalInput = CollectionInput & { reversesPostingId: string };

/** A reversal backs out all or part of an earlier posting. The ledger stores it as a negative amount. */
export function recordReversal(api: WorkspaceAPI, outcome: CaseOutcomes, input: ReversalInput) {
  const { amount, ...finance } = input;
  return api.post(caseOutcomePath(outcome.caseId), {
    kind: 'finance',
    finance: { ...finance, kind: 'reversal', sourceObservationId: recordId(finance.sourceObservationId), amountMinor: -minorUnits(amount) },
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

export type SlotDispositions = {
  moveId: string; version: number; items: FormerSlot[];
  /** The former slot, and the openings and completions an outcome for it can cite. */
  choices?: {
    formerSlot: { sessionRef?: string; start?: string; end?: string; waitingListRef?: string } | null;
    openings: { openingId: string; state: string; approvedAt: string }[];
    completions: { registerRevisionId: string; happenedAt: string }[];
  };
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
