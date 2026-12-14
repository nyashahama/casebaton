import assert from 'node:assert/strict';
import test from 'node:test';

import { loadOperations } from '../src/data/operations.ts';
import { calendarLists } from '../src/data/live-calendar.ts';

const instant = Date.parse('2026-12-14T06:00:00Z');
const minute = iso => (Date.parse(iso) - instant) / 60000;
const slot = { start: 30, minutes: 30, caseId: 'c' };
const list = {
  id: 's', start: 30, end: 120, theatre: 'R1', slots: [slot], checkedAt: -20, version: 1,
};
const state = {
  instant, clock: 0,
  cases: { c: { id: 'c', label: 'C1', requirements: [{ kind: 'funding', state: 'verified' }] } },
};
const opening = {
  openingId: 'o', sessionId: 's', roomRef: 'R1', state: 'staffed',
  startsAt: '2026-12-14T07:00:00Z', endsAt: '2026-12-14T07:25:00Z', usableUntil: '2026-12-14T06:30:00Z',
};
const draw = (lists, operations = {}) => calendarLists(lists, { ...state, operations }, minute);

test('theatre lists load the opening and its current offer state for the clerk only', async () => {
  const api = {
    session: { capabilities: ['review_opening_candidates', 'create_offer'] },
    get: async (path, { query }) => ({ items: [{ name: query.state ?? path }], nextCursor: null }),
  };
  const { operations } = await loadOperations(api, 'clerk', ['lists']);
  assert.equal(operations.openings[0].name, '/openings');
  assert.equal(operations.offers[0].name, '/offers');
  assert.equal(operations.handoffs[0].name, 'handoff');
  const other = await loadOperations(api, 'booker', ['lists']);
  assert.equal(other?.operations?.openings, undefined);
});

test('uses the exact session and slot end, even after the last booking is released', () => {
  const lists = draw([list, { ...list, id: 'other', theatre: 'R2' }], { openings: [opening] });
  const a = lists.find(s => s.id === 's');
  const b = lists.find(s => s.id === 'other');
  assert.equal(a.items[1].opening.id, 'o');
  assert.equal(a.items[1].minutes, 25);
  assert.equal(a.items[1].tone, 'opening');
  assert.equal(b.items.length, 1);
  assert.equal(list.slots.length, 1);
  const [vacant] = draw([], { openings: [opening] });
  assert.equal(vacant.id, 's');
  assert.equal(vacant.theatre, 'R1');
  assert.equal(vacant.openingOnly, true);
  assert.equal(vacant.items[0].start, 60);
});

test('a hold, a closed window or an inconsistent booking cannot show a free slot', () => {
  const offers = [{ openingId: 'o', offerId: '1' }];
  const queue = { openings: [opening], offers };
  assert.equal(draw([], queue)[0].items[0].tone, 'pending');
  assert.equal(draw([], { ...queue, handoffs: offers })[0].items[0].tone, 'held');
  for (const change of [{ usableUntil: '2026-12-14T06:00:00Z' }, { endsAt: undefined }, { state: 'withdrawn' }]) {
    assert.deepEqual(draw([], { openings: [{ ...opening, ...change }] }), []);
  }
  const [conflict] = draw([list], { openings: [{ ...opening, startsAt: '2026-12-14T06:45:00Z' }] });
  assert.equal(conflict.items.length, 1);
  assert.equal(conflict.items[0].c.id, 'c');
});

test('funding never implies clinical readiness and an out-of-date source takes precedence', () => {
  assert.equal(draw([list])[0].items[0].label, 'Funding verified');
  assert.equal(draw([{ ...list, checkedAt: -730 }])[0].items[0].label, 'Recheck source');
  const [unknown] = calendarLists([list], { ...state, cases: { c: { id: 'c', requirements: [] } } }, minute);
  assert.equal(unknown.items[0].label, 'Status unavailable');
});
