import test from 'node:test';
import assert from 'node:assert/strict';
import { markAt, duration } from '../identity/mark.mjs';

test('The sender appears first, the baton passes between the arcs, then the receiver settles', () => {
  const first = markAt(0.19);
  const mid = markAt(0.47);
  const end = markAt(duration);
  assert.ok(first.sender.opacity > first.receiver.opacity);
  assert.ok(first.baton.x < mid.baton.x && mid.baton.x < end.baton.x);
  assert.ok(first.receiver.x > mid.receiver.x && mid.receiver.x > end.receiver.x);
  assert.ok(mid.baton.opacity > 0.9);
  for (const item of Object.values(end)) assert.deepEqual(item, { x: 0, opacity: 1 });
});

test('A film can seek across the sequence and reduced motion always shows the complete mark', () => {
  assert.deepEqual(markAt(-1), markAt(0));
  assert.deepEqual(markAt(10), markAt(duration));
  const start = markAt(0.09);
  assert.deepEqual(markAt(0, true), markAt(duration));
  assert.deepEqual(markAt(0.09), start);
  for (let i = 0; i <= 60; i++) {
    for (const pose of Object.values(markAt(i / 30))) {
      assert.ok(Number.isFinite(pose.x) && pose.opacity >= 0 && pose.opacity <= 1);
    }
  }
});
