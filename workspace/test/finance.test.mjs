import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { caseOutcomePath, formatPostingAmount, formatReportMeasure, recordCollection, recordFinancePosting, recordFormerSlot, recordReversal, recordSettlement, readCohorts } from '../src/data/finance.ts';

const id = '00000000-0000-4000-8000-000000000123';
const evidence = '00000000-0000-4000-8000-000000000124';

test('the case lookup rejects unscoped references', () => {
  equal(caseOutcomePath(` ${id} `), `/cases/${id}/outcomes`);
  throws(() => caseOutcomePath(`${id}/../worklist`), /CaseBaton ID/);
});

test('recording a ledger collection submits exact minor units and the current case version', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordCollection(api, { caseId: id, caseVersion: 4 }, { sourceObservationId: evidence, postingRef: 'L-1', currency: 'ZAR', amount: '1234.10', postedOn: '2026-08-12' });
  deepEqual(calls, [[`/cases/${id}/outcomes`, { kind: 'finance', finance: { sourceObservationId: evidence, postingRef: 'L-1', currency: 'ZAR', kind: 'collection', amountMinor: 123410, postedOn: '2026-08-12' } }, 4]]);
});

test('remittance records settlement evidence against the selected posting', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordSettlement(api, { caseId: id, caseVersion: 7 }, { postingId: id, sourceObservationId: evidence, settledOn: '2026-08-13' });
  deepEqual(calls, [[`/cases/${id}/outcomes`, { kind: 'finance_settlement', financeSettlement: { postingId: id, sourceObservationId: evidence, settledOn: '2026-08-13' } }, 7]]);
});

test('correcting a former slot references the current origin revision and move version', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordFormerSlot(api, { moveId: id, version: 6, items: [{ endpointKind: 'destination', slotRevisionId: 'wrong' }, { endpointKind: 'origin', slotRevisionId: id }] }, { disposition: 'idle', sourceObservationId: evidence });
  deepEqual(calls, [[`/moves/${id}/slot-dispositions`, { disposition: 'idle', sourceObservationId: evidence, endpointKind: 'origin', previousRevisionId: id }, 6]]);
});

test('report formatting honours suppression and distinguishes rates from totals', () => {
  equal(formatReportMeasure({ suppressed: true, unit: 'operations/session', numerator: '123', denominator: '4' }), 'Suppressed');
  equal(formatReportMeasure({ suppressed: false, unit: 'operations/session', numerator: '23', denominator: '4' }), '5.75');
  equal(formatReportMeasure({ suppressed: false, unit: 'ZAR minor', numerator: '12345', denominator: '4' }), '12,345');
  equal(formatReportMeasure({ suppressed: false, unit: 'ZAR minor', numerator: '9007199254740993', denominator: '4' }), '9,007,199,254,740,993');
  equal(formatReportMeasure({ suppressed: false, unit: 'operations/hour', numerator: '0', denominator: '0' }), '—');
});

test('cohort pagination follows the API cursor', async () => {
  const requests = [];
  const api = { get: async (path) => {
    requests.push(path);
    return path.includes('?') ? { cohorts: [{ cohortId: evidence }], nextAfter: null } : { cohorts: [{ cohortId: id }], nextAfter: evidence };
  } };
  deepEqual(await readCohorts(api), [{ cohortId: id }, { cohortId: evidence }]);
  deepEqual(requests, ['/reports/cohorts', `/reports/cohorts?after=${evidence}`]);
});

test('posting amounts display in currency units without guessing an unsafe integer', () => {
  equal(formatPostingAmount({ currency: 'ZAR', amountMinor: 123410 }), 'ZAR 1,234.10');
  equal(formatPostingAmount({ currency: 'JPY', amountMinor: 1234 }), 'JPY 1,234');
  equal(formatPostingAmount({ currency: 'ZAR', amountMinor: Number.MAX_SAFE_INTEGER + 1 }), 'Amount unavailable');
});

test('cost postings and reversals submit exact signed minor units and reference the reversed posting', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordFinancePosting(api, { caseId: id, caseVersion: 5 }, {
    kind: 'lens', sourceObservationId: evidence, postingRef: 'LENS-1', currency: 'ZAR', amount: '250.00', postedOn: '2026-08-12',
  });
  await recordReversal(api, { caseId: id, caseVersion: 6 }, {
    sourceObservationId: evidence, postingRef: 'LENS-REV-1', postedOn: '2026-08-12',
    reverses: { postingId: id, currency: 'ZAR', amountMinor: 25000 },
  });
  deepEqual(calls, [
    [`/cases/${id}/outcomes`, { kind: 'finance', finance: { sourceObservationId: evidence, postingRef: 'LENS-1', currency: 'ZAR', kind: 'lens', amountMinor: 25000, postedOn: '2026-08-12' } }, 5],
    [`/cases/${id}/outcomes`, { kind: 'finance', finance: { sourceObservationId: evidence, postingRef: 'LENS-REV-1', kind: 'reversal', currency: 'ZAR', amountMinor: -25000, postedOn: '2026-08-12', reversesPostingId: id } }, 6],
  ]);
});

test('destination slot dispositions track the destination revision separately from origin', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordFormerSlot(api, {
    moveId: id, version: 8,
    items: [{ endpointKind: 'origin', slotRevisionId: id }, { endpointKind: 'destination', slotRevisionId: evidence }],
  }, { endpointKind: 'destination', disposition: 'idle', sourceObservationId: evidence });
  deepEqual(calls, [[`/moves/${id}/slot-dispositions`, {
    endpointKind: 'destination', disposition: 'idle', sourceObservationId: evidence, previousRevisionId: evidence,
  }, 8]]);
});
