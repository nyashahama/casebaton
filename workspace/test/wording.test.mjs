import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { at, count, dueLabel, sessionTime, when } from '../src/data/time.ts';
import { holdMessage } from '../src/data/http.ts';

// Day 0 is Friday 13 March 2026. Day 4 is Tuesday 17 March.
const now = at(4, '09:00');

test('a session shorter than the clock resolution does not display a zero-length range', () => {
  equal(sessionTime({ start: now, end: now }), '09:00');
  equal(sessionTime({ start: now, end: now + 90 }), '09:00–10:30');
});

test('a time today shows the time alone', () => {
  equal(when(at(4, '14:30'), now), '14:30');
});

test('a weekday names a day only within six days', () => {
  equal(when(at(7, '08:00'), now), 'Fri 08:00');
  equal(when(at(10, '08:00'), now), 'Mon 08:00');
  equal(when(at(11, '08:00'), now), 'Tue 24 Mar 08:00');
  equal(when(at(-3, '08:00'), now), 'Tue 10 Mar 08:00');
});

test('the due chip shows the date for work due after this week', () => {
  equal(dueLabel(at(5, '08:00'), now), 'Wed 08:00');
  equal(dueLabel(at(17, '08:00'), now), '30 Mar');
  equal(dueLabel(at(3, '08:00'), now), 'Overdue');
});

test('counts agree in number', () => {
  equal(count(1, 'open task'), '1 open task');
  equal(count(0, 'open task'), '0 open tasks');
  equal(count(2, 'open task'), '2 open tasks');
});

test('funding hold reasons read as sentences', () => {
  equal(holdMessage('opening_unavailable'), 'The opening is no longer staffed or its offer window has closed, so it needs no more evidence.');
  equal(holdMessage('missing_from_list'), 'Missing from list.');
});

test('procedure codes and list revisions read as words', async () => {
  const { procedureName, listLabel } = await import('../src/data/words.ts');
  equal(procedureName('CATARACT'), 'Cataract');
  equal(procedureName('YAG_CAPSULOTOMY'), 'Yag capsulotomy');
  equal(procedureName('Cataract (phaco + IOL)'), 'Cataract (phaco + IOL)');
  equal(listLabel(0), 'no published list yet');
  equal(listLabel(11), 'list v11');
});

test('the default list follows the facility schedule', async () => {
  const { defaultSession } = await import('../src/data/time.ts');
  const yesterday = {start: at(3, '08:00'), end: at(3, '10:00')};
  const morning = {start: at(4, '08:00'), end: at(4, '10:00')};
  const afternoon = {start: at(4, '13:00'), end: at(4, '15:00')};
  const sessions = [yesterday, morning, afternoon];
  equal(defaultSession(sessions, now), morning);
  equal(defaultSession(sessions, morning.end), afternoon);
  equal(defaultSession(sessions, at(6, '09:00')), afternoon);
  equal(defaultSession([], now), undefined);
});
