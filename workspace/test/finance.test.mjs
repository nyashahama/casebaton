import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { caseOutcomeParams, formatPostingAmount, formatReportMeasure, recordCollection, recordFormerSlot, recordReversal, recordSettlement, readCohorts } from '../src/data/finance.ts';
import * as finance from '../src/data/finance.ts';

const id = '00000000-0000-4000-8000-000000000123';
const evidence = '00000000-0000-4000-8000-000000000124';

test('the case lookup rejects unscoped references', () => {
  deepEqual(caseOutcomeParams(` ${id} `), { case: id });
  throws(() => caseOutcomeParams(`${id}/../worklist`), /CaseBaton ID/);
});

test('recording a ledger collection submits exact minor units and the current case version', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordCollection(api, { caseId: id, caseVersion: 4 }, { sourceObservationId: evidence, postingRef: 'L-1', currency: 'ZAR', amount: '1234.10', postedOn: '2026-08-12' });
  deepEqual(calls, [['/cases/{case}/outcomes', { path: { case: id }, body: { kind: 'finance', finance: { sourceObservationId: evidence, postingRef: 'L-1', currency: 'ZAR', kind: 'collection', amountMinor: 123410, postedOn: '2026-08-12' } }, version: 4 }]]);
});

test('remittance records settlement evidence against the selected posting', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordSettlement(api, { caseId: id, caseVersion: 7 }, { postingId: id, sourceObservationId: evidence, settledOn: '2026-08-13' });
  deepEqual(calls, [['/cases/{case}/outcomes', { path: { case: id }, body: { kind: 'finance_settlement', financeSettlement: { postingId: id, sourceObservationId: evidence, settledOn: '2026-08-13' } }, version: 7 }]]);
});

test('correcting a former slot references the current origin revision and move version', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordFormerSlot(api, { moveId: id, version: 6, items: [{ endpointKind: 'destination', slotRevisionId: 'wrong' }, { endpointKind: 'origin', slotRevisionId: id }] }, { disposition: 'idle', sourceObservationId: evidence });
  deepEqual(calls, [['/moves/{move}/slot-dispositions', { path: { move: id }, body: { disposition: 'idle', sourceObservationId: evidence, endpointKind: 'origin', previousRevisionId: id }, version: 6 }]]);
});

test('report values preserve suppression, missing data and actual zero', () => {
  equal(formatReportMeasure({ suppressed: true, unit: 'operations/session', numerator: '123', denominator: '4' }), 'Suppressed');
  equal(formatReportMeasure({ suppressed: false, unit: 'operations/session', numerator: '23', denominator: '4' }), '5.75');
  equal(formatReportMeasure({ suppressed: false, unit: 'operations/hour', numerator: '0', denominator: '0' }), 'Unavailable');
  equal(formatReportMeasure({ suppressed: false, unit: 'cases', numerator: null }), 'Unavailable');
  equal(formatReportMeasure({ suppressed: false, unit: 'cases', numerator: '0' }), '0');
});

test('report money converts exact minor units to the named currency', () => {
  equal(formatReportMeasure({ suppressed: false, unit: 'ZAR minor', numerator: '230125', denominator: '4' }), '2,301.25');
  equal(formatReportMeasure({ suppressed: false, unit: 'ZAR minor', numerator: '-9007199254740993', denominator: '4' }), '−90,071,992,547,409.93');
  equal(formatReportMeasure({ suppressed: false, unit: 'JPY minor', numerator: '125' }), '125');
  equal(finance.reportMeasureUnit('ZAR minor'), 'South African rand');
  equal(finance.reportMeasureUnit('source_records'), 'Source records');
  equal(finance.reportMeasureUnit('move_endpoints'), 'Move endpoints');
});

test('ledger handoff lists only slot outcomes linked to the selected case and operation', () => {
  const first = { moveId: id, caseId: id };
  const second = { moveId: evidence, caseId: id };
  const unrelated = { moveId: 'other', caseId: 'other' };
  const selected = [{ operationRef: 'OP-1', moveId: evidence }];
  deepEqual(finance.operationSlotOutcomes(id, selected, [first, unrelated, second]), [second]);
  deepEqual(finance.operationSlotOutcomes(id, [{ operationRef: 'OP-2', moveId: null }], [first, unrelated, second]), []);
  deepEqual(finance.operationSlotOutcomes(id, undefined, [first, unrelated, second]), [first, second]);
});

test('cohort pagination follows the API cursor', async () => {
  const requests = [];
  const api = { get: async (path, { query }) => {
    requests.push([path, query.after]);
    return query.after ? { cohorts: [{ cohortId: evidence }], nextAfter: null } : { cohorts: [{ cohortId: id }], nextAfter: evidence };
  } };
  deepEqual(await readCohorts(api), [{ cohortId: id }, { cohortId: evidence }]);
  deepEqual(requests, [['/reports/cohorts', undefined], ['/reports/cohorts', evidence]]);
});

test('posting amounts display in currency units without guessing an unsafe integer', () => {
  equal(formatPostingAmount({ currency: 'ZAR', amountMinor: 123410 }), 'ZAR 1,234.10');
  equal(formatPostingAmount({ currency: 'JPY', amountMinor: 1234 }), 'JPY 1,234');
  equal(formatPostingAmount({ currency: 'ZAR', amountMinor: Number.MAX_SAFE_INTEGER + 1 }), 'Amount unavailable');
});

test('a reversal backs out part of an earlier posting, up to its remaining balance', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  const posting = { postingId: id, kind: 'collection', currency: 'ZAR', amountMinor: 20000 };
  const outcome = { caseId: id, caseVersion: 5, finance: [posting,
    { postingId: 'prior', kind: 'reversal', amountMinor: -9500, reversesPostingId: id }] };
  const payment = { sourceObservationId: evidence, postingRef: 'L-2', postedOn: '2026-08-14', posting };
  await recordReversal(api, outcome, { ...payment, amount: '100.5' });
  deepEqual(calls, [['/cases/{case}/outcomes', { path: { case: id }, body: { kind: 'finance', finance: { sourceObservationId: evidence, postingRef: 'L-2', currency: 'ZAR', postedOn: '2026-08-14', reversesPostingId: id, kind: 'reversal', amountMinor: -10050 } }, version: 5 }]]);
  throws(() => recordReversal(api, outcome, { ...payment, amount: '105.01' }), /remaining posting balance/);
  throws(() => recordReversal(api, outcome, { ...payment, amount: '-3' }), /positive amount/);
});

test('a partial reversal leaves the balance available for another reversal and remittance', () => {
  const collection = { postingId: id, kind: 'collection', amountMinor: 120000, settledOn: null };
  const first = { postingId: evidence, kind: 'reversal', amountMinor: -45000, reversesPostingId: id, settledOn: null };
  equal(finance.remainingPostingMinor(collection, [collection, first]), 75000);
  equal(finance.awaitsRemittance(collection, [collection, first]), true);
  equal(finance.awaitsRemittance(first, [collection, first]), true);
  const final = { ...first, postingId: 'last', amountMinor: -75000 };
  equal(finance.remainingPostingMinor(collection, [collection, first, final]), 0);
  equal(finance.awaitsRemittance(collection, [collection, first, final]), false);
});

test('correcting a register entry keeps the original historical session, booking and move', async () => {
  const prior = { registerRevisionId: 'revision', operationRef: 'REG-11', sessionId: 'old-session',
    bookingId: 'old-booking', moveId: 'old-move', procedureCode: 'CATARACT', side: 'left' };
  const changes = { sourceObservationId: evidence, caseId: id, sessionId: '',
    happenedAt: '2025-10-06T08:55:18.000Z', disposition: 'cancelled', procedureCode: 'OTHER', side: 'right' };
  const calls = [];
  await finance.recordRegisterCorrection({ post: (...args) => calls.push(args) }, { caseId: id, caseVersion: 9 }, prior, changes);
  deepEqual(calls, [['/cases/{case}/outcomes', { path: { case: id }, body: { kind: 'register', register: {
    operationRef: 'REG-11', previousRevisionId: 'revision', sourceObservationId: evidence, sessionId: 'old-session',
    bookingId: 'old-booking', moveId: 'old-move', procedureCode: 'CATARACT', side: 'left', happenedAt: changes.happenedAt, disposition: 'cancelled',
  } }, version: 9 }]]);
});

test('a reviewed register relink uses the new case version without sending the old links', async () => {
  const original = { caseId: id, caseVersion: 9 };
  const target = { caseId: evidence, caseVersion: 4 };
  const prior = { registerRevisionId: 'revision', operationRef: 'REG-11', sessionId: 'old-session',
    bookingId: 'old-booking', moveId: 'old-move', procedureCode: 'CATARACT', side: 'left' };
  const changes = { sourceObservationId: evidence, caseId: target.caseId, sessionId: 'new-session',
    happenedAt: '2025-10-06T08:55:18.000Z', disposition: 'completed', procedureCode: 'CATARACT',
    side: 'right', caseCorrectionRef: 'review-42' };
  const calls = [];
  const api = { get: async () => target, post: (...args) => calls.push(args) };
  await finance.recordRegisterCorrection(api, original, prior, changes);
  deepEqual(calls, [['/cases/{case}/outcomes', { path: { case: evidence }, body: { kind: 'register', register: {
    operationRef: 'REG-11', previousRevisionId: 'revision', sourceObservationId: evidence,
    sessionId: 'new-session', previousCaseId: id, caseCorrectionRef: 'review-42', procedureCode: 'CATARACT',
    side: 'right', happenedAt: changes.happenedAt, disposition: 'completed',
  } }, version: 4 }]]);
});
test('destination slot dispositions track the destination revision separately from origin', async () => {
  const calls = [];
  const api = { post: async (...args) => calls.push(args) };
  await recordFormerSlot(api, {
    moveId: id, version: 8,
    items: [{ endpointKind: 'origin', slotRevisionId: id }, { endpointKind: 'destination', slotRevisionId: evidence }],
  }, { endpointKind: 'destination', disposition: 'idle', sourceObservationId: evidence });
  deepEqual(calls, [['/moves/{move}/slot-dispositions', { path: { move: id }, body: {
    endpointKind: 'destination', disposition: 'idle', sourceObservationId: evidence, previousRevisionId: evidence,
  }, version: 8 }]]);
});

test('a reversal uses the posting currency’s minor units', async () => {
  const calls = [];
  const posting = { postingId: id, kind: 'collection', currency: 'JPY', amountMinor: 4500 };
  equal(finance.postingAmountInput(posting), '4500');
  await recordReversal({ post: (...args) => calls.push(args) }, { caseId: id, caseVersion: 7, finance: [posting] },
    { posting, amount: '1250', postedOn: '2026-08-14', postingRef: 'L-JPY-REV', sourceObservationId: evidence });
  equal(calls[0][1].body.finance.amountMinor, -1250);
});
