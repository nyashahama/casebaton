import assert from 'node:assert/strict';
import test from 'node:test';

import { createScreenedOffer, loadOperations } from "../src/data/operations.ts";

test('loads every page of the opening queue and protects the opaque cursor', async () => {
  const paths = [];
  const api = {
    session: { capabilities: ['review_opening_candidates'] },
    async get(path, { query } = {}) {
      paths.push(path);
      if (!query?.cursor) return { items: [{ openingId: 'one' }], nextCursor: 'next+=/' };
      assert.equal(path, '/openings');
      assert.equal(query.cursor, 'next+=/');
      return { items: [{ openingId: 'two' }], nextCursor: null };
    },
  };
  const { operations: data } = await loadOperations(api, 'clerk', ['openings']) ?? {};
  assert.deepEqual(data?.openings?.map((item) => item.openingId), ['one', 'two']);
  assert.equal(paths.length, 2);
});

test('records a denied queue separately from an authorised empty queue', async () => {
  const api = {
    session: { capabilities: ['review_opening_candidates', 'create_offer'] },
    async get(path) {
      if (path === '/openings') throw Object.assign(new Error('not permitted'), { status: 403 });
      return { items: [], nextCursor: null };
    },
  };
  const { operations: data } = await loadOperations(api, 'clerk', ['openings']) ?? {};
  assert.equal(data?.openings, undefined);
  assert.deepEqual(data?.offers, []);
});

test('creates an offer against the exact screened observations and opening version', async () => {
  let command;
  const api = { post: (...args) => { command = args; } };
  const screen = { openingId: 'opening', openingVersion: 3, policyId: 'policy', destinationObservationId: 'destination', offersEnabled: true };
  const candidate = { caseId: 'case', caseVersion: 4, permissionVersion: 2, originObservationId: 'origin', eligible: true };
  await createScreenedOffer(api, screen, candidate);
  assert.deepEqual(command, ['/openings/{opening}/offers', { path: { opening: 'opening' }, version: 3, body: { caseId: 'case', caseVersion: 4, policyId: 'policy', permissionVersion: 2, originObservationId: 'origin', destinationObservationId: 'destination' } }]);
});

test('handles filled or closed opening candidates gracefully and loads contact alongside booking grants', async () => {
  const api = {
    session: { capabilities: ['review_opening_candidates', 'approve_opening'] },
    async get(path) {
      if (path === '/openings') return { items: [], nextCursor: null };
      if (path === '/openings/{opening}') return { openingId: 'op-1', state: 'filled', version: 2, startsAt: '2026-08-12T08:00:00Z', usableUntil: '2026-08-12T08:00:00Z' };
      if (path === '/openings/{opening}/candidates') throw Object.assign(new Error('This opening is no longer staffed.'), { status: 409 });
      throw new Error(`unexpected ${path}`);
    },
  };
  const { operations: opData } = await loadOperations(api, 'clerk', ['openings', 'op-1']);
  assert.equal(opData?.opening?.state, 'filled');
  assert.equal(opData?.candidates, undefined);
  assert.equal(opData?.candidatesError, 'This opening is no longer staffed.');

  const dualApi = {
    session: { capabilities: ['reconcile_booking_move', 'record_patient_contact'] },
    async get(path) {
      if (path === '/moves') return { items: [], nextCursor: null };
      if (path === '/moves/{move}') return { moveId: 'm-1', state: 'confirmed', version: 3 };
      if (path === '/moves/{move}/patient-contact') return { moveId: 'm-1', contactStatus: 'ready_for_verification', version: 3 };
      throw new Error(`unexpected ${path}`);
    },
  };
  const { operations: moveData } = await loadOperations(dualApi, 'manager', ['moves', 'm-1']);
  assert.equal(moveData?.move?.state, 'confirmed');
  assert.equal(moveData?.contact?.contactStatus, 'ready_for_verification');
});

test('pharmacy verification can select cases beyond the first directory page', async () => {
  const paths = [];
  const api = {
    session: { capabilities: ['verify_resources'] },
    async get(path, { query } = {}) {
      if (path === '/openings') return { items: [] };
      paths.push(path);
      assert.equal(path, '/workspace');
      if (!query?.after) return { cases: [{ id: 'one' }], nextCursor: 'cursor+/=' };
      if (query.after === 'cursor+/=') return { cases: [{ id: 'two' }], nextCursor: '' };
      throw new Error(`unexpected ${path}`);
    },
  };
  const { operations } = await loadOperations(api, 'pharmacy', []);
  assert.deepEqual(operations?.pharmacyCases?.map(({ id }) => id), ['one', 'two']);
  assert.equal(paths.length, 2);
});

test('the manager release queue follows the dedicated released-bookings cursor', async () => {
  const api = {
    session: { capabilities: ['record_release_follow_up'] },
    async get(path, { query } = {}) {
      assert.equal(path, '/released-bookings');
      if (!query?.cursor) return { items: [{ bookingId: 'one' }], nextCursor: 'cursor+/' };
      if (query.cursor === 'cursor+/') return { items: [{ bookingId: 'two' }], nextCursor: null };
      throw new Error(`unexpected ${path}`);
    },
  };
  const { operations } = await loadOperations(api, 'manager', ['releases']);
  assert.deepEqual(operations?.releases?.map(({ bookingId }) => bookingId), ['one', 'two']);
});

test('saving a contact outcome immediately discards the one-time instructions', async () => {
  const { recordContactOutcome } = await import('../src/data/operations.ts');
  const active = { instruction: { usableUntil: '2026-12-08T11:00:00Z' }, contactStatus: 'authorised', version: 2 };
  const updated = recordContactOutcome(active, { outcome: 'not_reached', version: 3, nextReviewAt: '2026-12-08T11:30:00Z' });
  assert.equal(updated.instruction, undefined);
  assert.equal(updated.contactStatus, 'outcome_recorded');
  assert.equal(updated.version, 3);
  assert.equal(updated.nextReviewAt, '2026-12-08T11:30:00Z');
});

test('withdrawn openings leave released time available for a new approval', async () => {
  const { needsOpeningApproval } = await import('../src/data/operations.ts');
  const awaitingApproval = [null, 'withdrawn', 'staffed', 'filled'].map((openingState) => needsOpeningApproval({ openingState }));
  assert.deepEqual(awaitingApproval, [true, true, false, false]);
});

test('an offer requires the current waiting-list or booking observation', () => {
  const api = { post: () => assert.fail('offer should not be sent') };
  const screen = { openingId: 'opening', openingVersion: 3, policyId: 'policy', destinationObservationId: 'destination' };
  assert.throws(() => createScreenedOffer(api, screen, { originObservationId: null }), /current source observation/);
});

test('keeps reviewed openings tied to the same case, date, source checks and priority order', async () => {
  const { sameScreening } = await import('../src/data/operations.ts');
  const candidate = { caseId: 'case', caseVersion: 4, permissionVersion: 2, originObservationId: 'origin', eligible: true };
  const screen = { openingId: 'opening', openingVersion: 3, policyId: 'policy', destinationObservationId: 'destination',
    items: [candidate], requiredChecks: ['funding'], serviceDate: '2027-03-01', usableUntil: '2027-03-01T18:00:00Z' };
  assert.ok(sameScreening(screen, structuredClone(screen), candidate.caseId));
  for (const changed of [
    undefined, { ...screen, items: [] }, { ...screen, openingVersion: 4 }, { ...screen, policyId: 'new' },
    { ...screen, destinationObservationId: 'changed' }, { ...screen, serviceDate: '2027-03-02' },
    { ...screen, requiredChecks: ['funding', 'clinical'] }, { ...screen, items: [{ ...candidate, caseId: 'first' }, candidate] },
    ...[{ caseVersion: 5 }, { permissionVersion: 3 }, { eligible: false }, { originObservationId: 'new' }]
      .map(revision => ({ ...screen, items: [{ ...candidate, ...revision }] })),
  ]) assert.equal(sameScreening(screen, changed, candidate.caseId), false);
});

test('a changed evidence target identifies the provider and booking date and keeps previous plans private', async () => {
  const { evidenceChanges } = await import('../src/data/operations.ts');
  const previous = { caseId: 'c', openingId: 'o', providerId: 'DR4', bookingDate: '2027-01-04', planId: 'old' };
  const current = { caseId: 'c', openingId: 'o', providerId: 'DR5', bookingDate: '2027-01-05', planId: 'new' };
  assert.deepEqual(evidenceChanges(previous, current, false, String), [
    'Booking date changed from 2027-01-04 to 2027-01-05.', 'Provider changed from DR4 to DR5.',
  ]);
  assert.match(evidenceChanges(previous, current, true, String).at(-1), /Plan changed from old to new/);
  assert.deepEqual(evidenceChanges(previous, { ...current, caseId: 'other' }, true, String), []);
  assert.deepEqual(evidenceChanges(previous, { ...current, openingId: 'other' }, true, String), []);
  assert.deepEqual(evidenceChanges(previous, { ...current, bookingId: 'other' }, true, String), []);
});

test('an unavailable call names the next check without offering contact or showing internal status codes', async () => {
  const { contactHold } = await import('../src/data/operations.ts');
  for (const [reason, reviewer] of [
    ['booking_needs_readback', 'hospital booker'], ['booking_conflict', 'hospital booker'],
    ['booking_changed', 'hospital booker'], ['contact_held', 'supervisor'],
    ['permission_changed', 'permission'], ['preference_needs_review', 'restrictions'],
    ['opening_withdrawn', 'hospital booker'], ['effects_fenced', 'site administrator'],
    ['contact_disabled', 'site administrator'], ['other_internal_code', 'supervisor'],
  ]) {
    const guidance = contactHold(reason);
    assert.match(guidance, /Do not contact the patient/);
    assert.ok(guidance.includes(reviewer));
    assert.ok(!guidance.includes(reason));
  }
});
