import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { filterAudit } from '../src/data/audit.ts';

const events = [
  { id: 'new', staffId: 'staff-1', name: 'Same name', action: 'record_contact', outcome: 'recorded', occurredAt: '2026-12-12T00:00:00Z' },
  { id: 'match', staffId: 'staff-1', name: 'Same name', action: 'record_contact', outcome: 'recorded', occurredAt: '2026-12-11T21:59:59Z' },
  { id: 'different-action', staffId: 'staff-1', name: 'Same name', action: 'read_case', outcome: 'recorded', occurredAt: '2026-12-11T04:00:00Z' },
  { id: 'different-result', staffId: 'staff-1', name: 'Same name', action: 'record_contact', outcome: 'denied', occurredAt: '2026-12-11T04:00:00Z' },
  { id: 'different-actor', staffId: 'staff-2', name: 'Same name', action: 'record_contact', outcome: 'recorded', occurredAt: '2026-12-11T04:00:00Z' },
  { id: 'old', staffId: 'staff-1', name: 'Same name', action: 'record_contact', outcome: 'recorded', occurredAt: '2026-12-10T21:59:59Z' },
];

test('audit filters combine actor identity, action, result and inclusive facility dates', () => {
  const filters = { staff: 'staff-1', action: 'record_contact', result: 'recorded', from: '2026-12-11', through: '2026-12-11' };
  deepEqual(filterAudit(events, filters, 'Africa/Johannesburg').map((event) => event.id), ['match']);
});

test('an audit reference narrows the loaded set without dropping actor or date constraints', () => {
  const rows = events.map(event => ({ ...event, objectRef: event.id === 'old' ? null : 'CB-ZZ-19' }));
  const filters = { reference: ' zz-19 ', staff: 'staff-1', from: '2026-12-11', through: '2026-12-11', result: 'recorded', action: '' };
  const ids = values => filterAudit(rows, values, 'Africa/Johannesburg').map(event => event.id);
  deepEqual(ids(filters), ['match', 'different-action']);
  deepEqual(ids({ ...filters, reference: 'MaTcH' }), ['match']);
  deepEqual(ids({ ...filters, reference: 'Same name' }), []);
  deepEqual(ids({ reference: 'old' }), ['old']);
  deepEqual(ids({ reference: 'zz-19' }), ['new', 'match', 'different-action', 'different-result', 'different-actor']);
});
