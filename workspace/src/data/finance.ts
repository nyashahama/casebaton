import type { ApiBody, ApiResult, WorkspaceAPI } from './api';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function isRecordId(value: string) {
  return uuid.test(value.trim());
}

function recordId(value: string) {
  if (!isRecordId(value)) throw new Error('Enter a valid CaseBaton ID.');
  return value.trim().toLowerCase();
}

export function caseOutcomeParams(id: string) {
  return { case: recordId(id) };
}

export type CaseOutcomes = ApiResult<'get', '/cases/{case}/outcomes'>;
export type RegisterOutcomeEntry = NonNullable<CaseOutcomes['register']>[number];

type RegisterCorrection = {
  sourceObservationId: string;
  caseId: string;
  caseCorrectionRef?: string;
  sessionId: string;
  procedureCode: string;
  side: string;
  disposition: Extract<ApiBody<'/cases/{case}/outcomes'>, { kind: 'register' }>['register']['disposition'];
  happenedAt: string;
};

export async function recordRegisterCorrection(api: WorkspaceAPI, outcome: CaseOutcomes, prior: RegisterOutcomeEntry, change: RegisterCorrection) {
  const reassigning = change.caseId !== outcome.caseId;
  if (reassigning && !change.caseCorrectionRef) throw new Error('Enter the approved case correction reference.');
  const targetParams = caseOutcomeParams(change.caseId);
  const target = reassigning ? await api.get('/cases/{case}/outcomes', { path: targetParams }) : outcome;
  const sessionId = change.sessionId || prior.sessionId;
  const keepLinks = !reassigning && sessionId === prior.sessionId;
  return api.post('/cases/{case}/outcomes', { path: targetParams, body: {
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
  }, version: target.caseVersion });
}

export type Posting = NonNullable<CaseOutcomes['finance']>[number];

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

function currencyAmountParts(amount: bigint, currency: string) {
  const precision = currencyDigits(currency);
  const scale = 10n ** BigInt(precision);
  const absolute = amount < 0n ? -amount : amount;
  const fraction = precision ? `.${(absolute % scale).toString().padStart(precision, '0')}` : '';
  return { units: absolute / scale, fraction, sign: amount < 0n ? '−' : '' };
}

function formatCurrencyAmount(amount: bigint, currency: string) {
  const { units, fraction, sign } = currencyAmountParts(amount, currency);
  return `${sign}${units.toLocaleString('en-US')}${fraction}`;
}

export function formatPostingAmount({ amountMinor, currency }: Pick<Posting, 'currency' | 'amountMinor'>) {
  if (!Number.isSafeInteger(amountMinor)) return 'Amount unavailable';
  return `${currency} ${formatCurrencyAmount(BigInt(amountMinor), currency)}`;
}

export function postingAmountInput({ amountMinor, currency }: Pick<Posting, 'currency' | 'amountMinor'>) {
  const { units, fraction } = currencyAmountParts(BigInt(amountMinor), currency);
  return `${units}${fraction}`;
}

type CollectionInput = {
  sourceObservationId: string;
  postingRef: string;
  currency: string;
  amount: string;
  postedOn: string;
};

export function minorUnits(amount: string, currency: string) {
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
  return api.post('/cases/{case}/outcomes', { path: caseOutcomeParams(outcome.caseId), body: {
    kind: 'finance',
    finance: { ...finance, sourceObservationId: recordId(finance.sourceObservationId), amountMinor: minorUnits(amount, finance.currency) },
  }, version: outcome.caseVersion });
}

type ReversalInput = Omit<CollectionInput, 'currency'> & { posting: Posting };

export function recordReversal(api: WorkspaceAPI, outcome: CaseOutcomes, input: ReversalInput) {
  const { amount, posting, ...finance } = input;
  const remaining = remainingPostingMinor(posting, outcome.finance ?? []);
  const reversal = minorUnits(amount, posting.currency);
  if (reversal > remaining) throw new Error('The reversal amount cannot exceed the remaining posting balance.');
  return api.post('/cases/{case}/outcomes', { path: caseOutcomeParams(outcome.caseId), body: {
    kind: 'finance',
    finance: {
      ...finance,
      kind: 'reversal',
      currency: posting.currency,
      sourceObservationId: recordId(finance.sourceObservationId),
      amountMinor: -reversal,
      reversesPostingId: recordId(posting.postingId),
    },
  }, version: outcome.caseVersion });
}

type SettlementInput = { postingId: string; sourceObservationId: string; settledOn: string };

export function recordSettlement(api: WorkspaceAPI, outcome: CaseOutcomes, input: SettlementInput) {
  return api.post('/cases/{case}/outcomes', { path: caseOutcomeParams(outcome.caseId), body: {
    kind: 'finance_settlement',
    financeSettlement: { ...input, sourceObservationId: recordId(input.sourceObservationId) },
  }, version: outcome.caseVersion });
}

export type SlotDispositions = ApiResult<'get', '/moves/{move}/slot-dispositions'>;

export function slotDispositionParams(id: string) {
  return { move: recordId(id) };
}

type DispositionInput = Omit<ApiBody<'/moves/{move}/slot-dispositions'>, 'endpointKind' | 'previousRevisionId'> & { endpointKind?: 'origin' | 'destination' };

export function recordFormerSlot(api: WorkspaceAPI, move: SlotDispositions, input: DispositionInput) {
  const endpointKind = input.endpointKind ?? 'origin';
  const previousRevisionId = move.items.find((item) => item.endpointKind === endpointKind)?.slotRevisionId;
  return api.post('/moves/{move}/slot-dispositions', { path: slotDispositionParams(move.moveId), body: {
    ...input,
    sourceObservationId: recordId(input.sourceObservationId),
    endpointKind,
    previousRevisionId,
  }, version: move.version });
}

type CohortPage = ApiResult<'get', '/reports/cohorts'>;
export type ReportCohort = CohortPage['cohorts'][number];
export type SessionReport = ApiResult<'get', '/reports/sessions'>;
export type ReportMeasure = SessionReport['measures'][number];

export async function readCohorts(api: WorkspaceAPI) {
  const cohorts: ReportCohort[] = [];
  let after: string | null = null;
  do {
    const page: CohortPage = await api.get('/reports/cohorts', { query: { after: after ?? undefined } });
    cohorts.push(...page.cohorts);
    after = page.nextAfter;
  } while (after);
  return cohorts;
}

const currencyMinorUnit = /^([A-Z]{3}) minor$/;

const measureUnits: Record<string, string> = {
  source_records: 'Source records',
  move_endpoints: 'Move endpoints',
  'operations/session': 'Operations per staffed session',
  'operations/hour': 'Operations per staffed hour',
  'days/case': 'Days per case',
  cases: 'Cases',
  chains: 'Slot chains',
};

export function reportMeasureUnit(unit: string) {
  const currency = currencyMinorUnit.exec(unit)?.[1];
  if (currency === 'ZAR') return 'South African rand';
  if (currency) return new Intl.DisplayNames('en', { type: 'currency' }).of(currency) ?? currency;
  return measureUnits[unit] ?? unit.replaceAll('_', ' ');
}

export function formatReportMeasure(measure: ReportMeasure) {
  if (measure.suppressed) return 'Suppressed';
  if (measure.numerator == null) return 'Unavailable';
  const currency = currencyMinorUnit.exec(measure.unit)?.[1];
  const integer = /^-?\d+$/.test(measure.numerator);
  if (currency) return integer ? formatCurrencyAmount(BigInt(measure.numerator), currency) : 'Unavailable';

  const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const numerator = Number(measure.numerator);
  if (measure.unit.includes('/')) {
    const denominator = Number(measure.denominator);
    return denominator > 0 && Number.isFinite(numerator) ? format.format(numerator / denominator) : 'Unavailable';
  }
  if (integer) return format.format(BigInt(measure.numerator));
  return Number.isFinite(numerator) ? format.format(numerator) : 'Unavailable';
}

type FinanceSlot = ApiResult<'get', '/finance/queue'>['slots'][number];

export function operationSlotOutcomes(caseId: string, register: RegisterOutcomeEntry[] | undefined, slots: FinanceSlot[]) {
  // Finance-only users see the confirmed moves for the case, without the register's clinical details.
  const linkedMoves = register?.map((entry) => entry.moveId);
  return slots.filter((slot) => slot.caseId === caseId && (!linkedMoves || linkedMoves.includes(slot.moveId)));
}
