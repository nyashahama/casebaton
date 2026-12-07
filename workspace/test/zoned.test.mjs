import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { zonedInstant, zonedLocal } from '../src/data/zoned.ts';

test('a wall-clock time is read in the facility zone, not the browser zone', () => {
  equal(zonedInstant('2026-12-21T08:00', 'Africa/Johannesburg'), '2026-12-21T06:00:00.000Z');
  equal(zonedInstant('2026-12-21T08:00', 'UTC'), '2026-12-21T08:00:00.000Z');
});

test('a time across a daylight-saving change keeps its wall-clock reading', () => {
  equal(zonedInstant('2026-07-01T09:30', 'Europe/London'), '2026-07-01T08:30:00.000Z');
  equal(zonedInstant('2026-01-15T09:30', 'Europe/London'), '2026-01-15T09:30:00.000Z');
});

test('blank or malformed input gives no instant', () => {
  equal(zonedInstant('', 'UTC'), '');
  equal(zonedInstant('2026-12-21', 'UTC'), '');
});

test('an instant shows as the facility wall clock for a date-time input', () => {
  equal(zonedLocal('2026-12-21T06:00:00Z', 'Africa/Johannesburg'), '2026-12-21T08:00');
  equal(zonedLocal(zonedInstant('2026-03-29T12:15', 'Europe/London'), 'Europe/London'), '2026-03-29T12:15');
});

test('second-precision controls preserve seconds in facility time', () => {
  const instant = '2026-12-21T06:00:42.000Z';
  equal(zonedLocal(instant, 'Africa/Johannesburg', 'seconds'), '2026-12-21T08:00:42');
  equal(zonedInstant('2026-12-21T08:00:42', 'Africa/Johannesburg'), instant);
  equal(zonedLocal(instant, 'Africa/Johannesburg'), '2026-12-21T08:00');
});

test('a facility time preserves milliseconds for checks performed in the same second', () => {
  const instant = '2026-12-21T06:00:42.775Z';
  equal(zonedLocal(instant, 'Africa/Johannesburg', 'milliseconds'), '2026-12-21T08:00:42.775');
  equal(zonedInstant('2026-12-21T08:00:42.775', 'Africa/Johannesburg'), instant);
  equal(zonedInstant('2026-12-21T08:00:42.7', 'Africa/Johannesburg'), '2026-12-21T06:00:42.700Z');
});
