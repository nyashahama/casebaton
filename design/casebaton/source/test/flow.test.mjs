import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  start,
  reduce,
  position,
  canProceed,
  jump,
  advance,
  annual,
  completed,
  paidTotal,
} from '../app/flow.mjs';
import sample from '../app/example.mjs';
const step = (state, ...actions) =>
  actions.reduce((s, a) => reduce(s, typeof a === 'string' ? { type: a } : a), state);
const opening = start(),
  pick = (id) => ({ type: 'select', id }),
  verify = (key) => ({ type: 'check', key });
const review = () => step(opening, pick('CB-024'), 'offer');
const yes = () => step(review(), 'yes');
test('Only a ready person who opted in can be offered Monday. No stale choice.', () => {
  for (const p of sample.people) {
    const selected = step(opening, pick(p.id)),
      asked = step(selected, 'offer');
    if (p.id === 'CB-024') assert.equal(asked.view, 'answer');
    else {
      assert.equal(asked.view, 'unavailable');
      assert.equal(step(asked, 'yes', 'calls').view, 'unavailable');
      assert.equal(step(asked, 'back').view, 'opening');
    }
  }
  assert.deepEqual(step(opening, pick('CB-404')), opening);
});
test('Declining keeps the original booking and the follow-up for J.R.', () => {
  const declined = step(review(), 'no');
  assert.equal(declined.view, 'declined');
  assert.deepEqual(position(declined), { mon: 'open', wed: 'current', confirm: false, followup: true });
  assert.equal(step(declined, 'calls').view, 'declined');
  assert.deepEqual(step(declined, 'reset'), opening);
});
test('An accepted offer protects both places. Each individual missing check blocks confirmation.', () => {
  const keys = ['destination', 'origin', 'linked'];
  for (let bits = 0; bits < 8; bits++) {
    const checked = step(yes(), ...keys.filter((k, i) => bits & (1 << i)).map(verify));
    assert.equal(canProceed(checked), bits === 7);
    const state = step(checked, 'calls');
    if (bits === 7) {
      assert.equal(state.view, 'calls');
      assert.deepEqual(position(state), { mon: 'booked', wed: 'released', confirm: true, followup: true });
    } else {
      assert.equal(state.view, 'hospital');
      assert.deepEqual(position(state), { mon: 'held', wed: 'held', confirm: false, followup: true });
    }
  }
});
test('Unknown hospital result exposes neither place. A fresh check clears stale evidence.', () => {
  const unknown = step(yes(), verify('origin'), 'missing', 'calls', verify('linked'));
  assert.equal(unknown.view, 'missing');
  assert.deepEqual(position(unknown), { mon: 'held', wed: 'held', confirm: false, followup: true });
  const again = step(unknown, 'retry');
  assert.equal(again.view, 'hospital');
  assert.deepEqual(again.proof, yes().proof);
  assert.equal(canProceed(step(again, verify('unknown'))), false);
});
test('Guided playback takes the checked path and then stops. Reset drops all changes.', () => {
  let s = start();
  const scenes = [];
  for (let i = 0; i < 15; i++) {
    scenes.push(s.view);
    if (s.view === 'calls') break;
    s = advance(s);
  }
  assert.deepEqual(scenes, [
    'opening',
    'readiness',
    'answer',
    'hospital',
    'hospital',
    'hospital',
    'hospital',
    'calls',
  ]);
  assert.deepEqual(jump(4).proof, s.proof);
  assert.equal(advance(s).view, 'calls');
  assert.deepEqual(step(s, 'reset'), start());
});
test('The pilot model separates booked places, operations in the register and cash received.', () => {
  assert.equal(completed('empty'), 1);
  assert.equal(completed('booked'), 1);
  assert.equal(completed('completed'), 2);
  assert.equal(paidTotal(sample.register), 1845000);
  assert.equal(paidTotal(sample.register.filter((r) => r.caseId !== 'CB-001')), 0);
});
test('The capacity model uses minutes and integer cents. Empty and invalid inputs do not imply revenue.', () => {
  assert.deepEqual(annual(['2', '45', '48', '']), { minutes: 4320, hours: 72, cost: null });
  assert.equal(annual(['1', '45', '52', '3.41']).cost, 797940);
  assert.equal(annual(['0', '45', '48', '0']).cost, 0);
  assert.equal(annual(['5', '10', '26', '42,10']).cost, 5473000);
  for (const inputs of [
    ['1.5', '45', '48', ''],
    ['-1', '45', '48', ''],
    ['', '45', '48', ''],
    ['2', '0', '48', ''],
    ['2', '45', '53', ''],
    ['2', '45', '48', '-20'],
    ['3', '40', '30', '1e4'],
    ['1', '10', '52', '0.001'],
  ])
    assert.equal(annual(inputs), null);
});
test('Chapter navigation cannot manufacture an offer, a booking or a callback', async () => {
  const { canVisitChapter: can } = await import('../app/flow.mjs');
  const next = (s) => [0, 1, 2, 3, 4].filter((j) => can(s, j));
  assert.deepEqual(next(opening), [0, 1, 2]);
  assert.deepEqual(next(step(opening, pick('CB-036'))), [0]);
  assert.deepEqual(next(step(review(), 'no')), [0, 1, 2]);
  assert.deepEqual(next(yes()), [0, 1, 2, 3]);
  assert.deepEqual(next(step(yes(), 'missing')), [0, 1, 2, 3]);
  const verified = step(yes(), verify('linked'), verify('origin'), verify('destination'));
  assert.deepEqual(next(verified), [0, 1, 2, 3, 4]);
  assert.equal(can(step(verified, verify('linked')), 4), false);
  assert.equal(can(step(verified, 'calls'), 4), true);
  assert.equal(can(opening, -1), false);
});
