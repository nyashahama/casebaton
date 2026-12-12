import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyShift, liveShift, orderShift } from '../src/data/shift.ts';
import { loadOperations } from '../src/data/operations.ts';
import { sessionGroups } from '../src/data/session-status.ts';

test('review deadlines take priority, then the oldest recorded wait comes first', () => {
  const shift = emptyShift();
  shift.waiting = [
    { key: 'a' }, { key: 'b', waitMinutes: 0 }, { key: 'c', waitMinutes: 110 },
    { key: 'd', due: 80, waitMinutes: 44 }, { key: 'e', due: 75 }, { key: 'f', due: 80, waitMinutes: 51 },
  ];
  assert.deepEqual(orderShift(shift).waiting.map(item => item.key), ['e', 'f', 'd', 'c', 'b', 'a']);
});

test('session counts distinguish holds, pending evidence, missing data and stale sources', () => {
  const cases = {
    a: { requirements: [{ state: 'verified' }] },
    b: { requirements: [{ state: 'verified' }, { state: 'needed' }] },
    c: { requirements: [] },
  };
  const list = { version: 2, checkedAt: 120, slots: [
    { caseId: 'a' }, { caseId: 'b' }, { caseId: 'a', held: 'origin' },
    { caseId: 'c' }, { caseId: 'missing' }, { released: { caseId: 'd' } },
  ] };
  const counts = (session, clock) => Object.fromEntries(sessionGroups(session, { cases, clock })
    .filter(group => group.slots.length).map(group => [group.status, group.slots.length]));
  assert.deepEqual(counts(list, 840), { verified: 1, checks: 1, held: 1, unknown: 2, released: 1 });
  assert.deepEqual(counts(list, 841), { recheck: 4, held: 1, released: 1 });
  assert.deepEqual(counts({ ...list, version: 0 }, 120), { recheck: 4, held: 1, released: 1 });
});

const now = 700;
const minute = (stamp) => Number(stamp);
const base = { clock: now, tasks: [], meId: 'a', cases: { x: { label: 'W-URG' }, y: { label: 'W2' } } };
const board = (operations, role = 'clerk', grants = []) => liveShift({ ...base, operations }, role, minute, grants);

test('a case review reads only the handoffs and booking work available to this role', async () => {
  const requests = [];
  const get = async (path, options) => {
    requests.push([path, options?.query?.state]);
    return { items: [{ caseId: 'x' }, { caseId: 'y' }], nextCursor: null };
  };
  const load = (role, ...capabilities) => loadOperations({ session: { capabilities }, get }, role, ['cases', 'x']);
  await load('clerk', 'view_case');
  await load('practice', 'submit_booking_move', 'create_offer');
  assert.deepEqual(requests, []);
  const clerk = await load('clerk', 'view_case', 'record_offer_response');
  assert.deepEqual(requests, [['/offers', 'handoff']]);
  assert.deepEqual(clerk.operations.handoffs, [{ caseId: 'x' }]);
  const booker = await load('booker', 'view_case', 'reconcile_booking_move');
  assert.deepEqual(requests.slice(1), [['/moves', undefined]]);
  assert.deepEqual(booker.operations.moves, [{ caseId: 'x' }]);
});

test('a provisional offer replaces its opening, keeps its own deadline and leads to the right review', () => {
  const openings = [{ openingId: 'x', startsAt: '3500', usableUntil: '3400' }, { openingId: 'y', startsAt: '2500', usableUntil: '2400' }];
  const offers = [{ caseId: 'x', offerId: 'a', openingId: 'x', expiresAt: '715' }, { caseId: 'y', offerId: 'b', openingId: 'z', expiresAt: '710' }];
  const { mine } = board({ openings, offers });
  assert.deepEqual(mine.map(item => [item.to, item.due]), [['/clerk/openings/z', 710], ['/clerk/openings/x', 715], ['/clerk/openings/y', 2400]]);
  assert.match(mine[1].context, /W-URG/);
  assert.match(mine[1].title, /provisional offer/);
  assert.equal(mine[1].timing, 'Expires');
  assert.equal(openings[0].openingId, 'x');
});

test('contact-only work appears once, with no ungranted booking information', () => {
  const { mine, waiting, holds } = board({ moves: [{ work: 'patient_contact', state: 'confirmed', moveId: 'm1', caseId: 'x' }] });
  assert.deepEqual(mine.map(i => i.to), ['/clerk/calls?c=m1']);
  assert.equal(mine[0].due, undefined);
  assert.deepEqual([waiting, holds], [[], []]);
});

test('a missing reply is a scoped hold, never an instruction to call', () => {
  const { mine, holds } = board({ moves: [{ work: 'booking', state: 'unknown', moveId: 'm1', caseId: 'x' }] }, 'manager');
  assert.equal(holds[0].to, '/manager/moves/m1');
  assert.match(holds[0].title, /W-URG/);
  assert.equal(mine.length, 0);
});

test('staffing is an actionable decision only after follow-up and within the grant', () => {
  const releases = [{ bookingId: 'b', openingState: null, followUpTaskId: 'task', followUpOwnerName: 'Sipho', followUpState: 'open', sessionRef: 'S11', startsAt: '805', caseLabel: 'W1' }];
  const manager = board({ releases }, 'manager', ['approve_opening']);
  assert.equal(manager.mine[0].to, '/manager/releases?release=b');
  assert.match(manager.mine[0].title, /S11/);
  assert.match(manager.mine[0].context, /Sipho/);
  assert.equal(manager.mine[0].due, undefined, 'theatre start is not a review deadline');
  assert.equal(board({ releases }, 'manager').mine.length, 0);
  assert.equal(board({ releases }, 'manager').waiting.length, 1);
  assert.equal(board({ releases: [{ ...releases[0], openingState: 'staffed' }] }, 'manager').mine.length, 0);
});

test('Today reads only permitted reviews, separates a self-request and keeps the target', async () => {
  const item = { id: 'r', requestedById: 'a', requestedBy: 'You', caseLabel: 'W2', requestedAt: '650' };
  const api = { session: { capabilities: ['review_priority_departure'] }, async get(path, { query }) {
    assert.equal(path, '/priority-departures');
    assert.equal(query.state, 'open');
    return { items: [item, { ...item, requestedById: 'b', id: 'r2' }] };
  } };
  const { operations } = await loadOperations(api, 'manager', []);
  const { mine, waiting } = board(operations, 'manager', api.session.capabilities);
  assert.deepEqual(mine.map(i => i.to), ['/manager/reviews?review=r2']);
  assert.equal(waiting[0].to, '/manager/reviews?review=r');
  assert.equal((await loadOperations({ session: { capabilities: [] } }, 'manager', [])).operations.departures, undefined);
});

test('request details for pharmacy load the same permitted labels without full clinical fields', async () => {
  const api = { session: { capabilities: ['verify_resources'] }, async get(path) {
    if (path === '/openings') return { items: [] };
    assert.equal(path, '/workspace');
    return { cases: [{ id: 'x', label: 'W-URG', plan: 'restricted' }] };
  } };
  const { operations } = await loadOperations(api, 'pharmacy', ['tasks', 't']);
  assert.equal(operations.pharmacyCases[0].label, 'W-URG');
  assert.ok(!('plan' in operations.pharmacyCases[0]));
});

test('an accepted reservation becomes a permitted receipt and never an actionable opening', () => {
  const shift = board({ openings: [{ openingId: 'op1', usableUntil: '905', startsAt: '920' }],
    handoffs: [{ caseId: 'x', offerId: 'a', openingId: 'op1', respondedAt: '680', state: 'accepted' }] });
  assert.equal(shift.mine.length, 0);
  assert.equal(shift.waiting[0].to, '/clerk/openings/op1');
  assert.match(shift.waiting[0].title, /^W-URG .*accepted/);
  assert.match(shift.waiting[0].context, /hospital verification.*11:20/);
  assert.equal(shift.waiting[0].caution, 'Do not call to confirm');
  assert.equal(shift.waiting[0].due, undefined);
});

test('waiting time comes from the response instant, even across a clock change, and is never a deadline', () => {
  const receipt = (respondedAt) => {
    const state = { ...base, instant: Date.parse('2026-10-25T02:10:00+01:00'),
      operations: { handoffs: [{ caseId: 'x', offerId: 'a', openingId: 'o', state: 'accepted', respondedAt }] } };
    return liveShift(state, 'clerk', () => 130, []).waiting[0];
  };
  const wait = receipt('2026-10-25T02:10:00+02:00');
  assert.equal(wait.waitMinutes, 60);
  assert.equal(wait.due, undefined);
  assert.equal(receipt().waitMinutes, undefined);
  assert.equal(receipt('2026-10-25T02:11:00+01:00').waitMinutes, undefined);
});

test('waiting receipts use permitted case labels and keep internal identifiers out of visible work', () => {
  const handoffs = ['x', 'y', 'unavailable-id'].map((caseId, i) => ({
    caseId, offerId: String(i), openingId: 'opening-' + i, state: 'accepted',
  }));
  const { waiting } = board({ handoffs });
  assert.match(waiting[0].title, /^W-URG /);
  assert.match(waiting[1].title, /^W2 /);
  assert.match(waiting[2].title, /^Assigned case /);
  assert.doesNotMatch([waiting[2].title, waiting[2].context, waiting[2].caution].join(' '), /unavailable-id/);
  assert.equal(waiting[2].to, '/clerk/openings/opening-2');
});

test('callbacks carry the actual review deadline, and expiry is never presented as time remaining', () => {
  const shift = board({
    offers: [{ caseId: 'x', offerId: 'a', openingId: 'op1', expiresAt: '690' }],
    moves: [{ caseId: 'y', work: 'patient_contact', moveId: 'm', nextReviewAt: '714' }],
  });
  assert.equal(shift.mine[0].due, 714);
  assert.equal(shift.mine[0].timing, 'Review');
  assert.equal(shift.waiting[0].title, 'Offer deadline passed');
});

test('a required active contact proof failure says how to recover, without inventing the answer', async () => {
  const { ApiError } = await import('../src/data/http.ts');
  const refusal = new ApiError(422, { code: 'contact_proof_does_not_match' });
  assert.match(refusal.message, /Contact was not authorised/);
  assert.match(refusal.message, /recipient.*authority.*channel/i);
});

test('waiting checks group by opening and person, preserve the earliest due date and leave reserve review available', () => {
  const waitingChecks = [
    { caseId: 'x', kind: 'funding', ownerName: 'Anele', requestedAt: '600', dueAt: '910' },
    { caseId: 'x', kind: 'clinical', ownerName: 'Lerato', requestedAt: '601', dueAt: '909' },
    { caseId: 'y', kind: 'resources', ownerName: 'Pharmacy', requestedAt: '602', dueAt: '912' },
  ];
  const openings = [{ openingId: 'o', startsAt: '5000', usableUntil: '4800', waitingChecks }];
  const { mine, waiting } = board({ openings });
  assert.equal(mine.length, 1);
  assert.equal(waiting.length, 2);
  assert.equal(waiting[0].to, '/clerk/openings/o?candidate=x');
  assert.equal(waiting[0].due, 909);
  assert.match(waiting[0].title, /W-URG/);
  assert.match(waiting[0].context, /Funding · Anele/);
  assert.match(waiting[0].context, /Clinical · Lerato/);
  assert.match(waiting[0].context, /10:00/);
  assert.equal(waiting[1].to, '/clerk/openings/o?candidate=y');
  assert.equal(board({ openings, handoffs: [{ caseId: 'y', offerId: '1', openingId: 'o' }] }).waiting.length, 1);
});

test('the exact expiry can fall partway through the facility minute', () => {
  const expiresAt = '2026-12-11T16:03:15Z';
  const facts = { operations: { offers: [{ caseId: 'x', offerId: 'a', openingId: 'o', expiresAt }] } };
  const view = delta => liveShift({ ...base, ...facts, instant: Date.parse(expiresAt) + delta }, 'clerk', () => now, []);
  assert.equal(view(-1).mine[0].timing, 'Expires');
  assert.equal(view(0).mine.length, 0);
  assert.match(view(0).waiting[0].title, /deadline passed/);
});

test('simultaneous openings identify the session and room through screening, offer and acceptance', () => {
  const opening = { openingId: 'o', sessionRef: 'S11', roomRef: 'R1', startsAt: '900', usableUntil: '830' };
  const next = { ...opening, openingId: 'next', sessionRef: 'S12', roomRef: 'R2' };
  const offer = { caseId: 'x', offerId: 'a', openingId: 'o', expiresAt: '750' };
  const staffed = board({ openings: [opening, next] });
  assert.match(staffed.mine.find(item => item.to.endsWith('/o')).context, /S11 · R1/);
  assert.match(staffed.mine.find(item => item.to.endsWith('/next')).context, /S12 · R2/);
  assert.match(board({ openings: [opening], offers: [offer] }).mine[0].context, /S11 · R1/);
  assert.match(board({ openings: [opening], handoffs: [offer] }).waiting[0].context, /S11 · R1/);
});

test('a handoff supersedes a simultaneous stale offer read without losing the opening or case', () => {
  const opening = { openingId: 'o', sessionRef: 'S11', roomRef: 'R1', startsAt: '900', usableUntil: '830' };
  const offer = { caseId: 'x', offerId: 'a', openingId: 'o', expiresAt: '750', state: 'open' };
  const handoff = { ...offer, state: 'accepted', respondedAt: '699' };
  const shift = board({ openings: [opening], offers: [offer], handoffs: [handoff] });
  assert.deepEqual(shift.mine, []);
  assert.equal(shift.waiting.length, 1);
  assert.match(shift.waiting[0].title, /W-URG/);
  assert.match(shift.waiting[0].context, /S11 · R1/);
  const closed = board({ handoffs: [handoff] });
  assert.equal(closed.waiting[0].to, '/clerk/openings/o');
});

test('a confirmed move replaces an older handoff read in the same refresh', () => {
  const shift = board({
    openings: [{ openingId: 'o', startsAt: '900', usableUntil: '830' }],
    handoffs: [{ caseId: 'x', openingId: 'o', state: 'accepted', offerId: 'a' }],
    moves: [{ caseId: 'x', openingId: 'o', moveId: 'm', state: 'confirmed', work: 'patient_contact' }],
  });
  assert.deepEqual(shift.waiting, []);
  assert.deepEqual(shift.mine.map(item => item.to), ['/clerk/calls?c=m']);
});
