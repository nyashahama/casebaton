import assert from 'node:assert/strict';
import test from 'node:test';

import { createScreenedOffer, loadOperations } from "../src/data/operations.ts";

test('loads every page of the opening queue and protects the opaque cursor', async () => {
  const paths = [];
  const api = {
    session: { capabilities: ['review_opening_candidates'] },
    async get(path) {
      paths.push(path);
      if (path === '/openings') return { items: [{ openingId: 'one' }], nextCursor: 'next+=/' };
      assert.equal(path, '/openings?cursor=next%2B%3D%2F');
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
  assert.deepEqual(command, ['/openings/opening/offers', { caseId: 'case', caseVersion: 4, policyId: 'policy', permissionVersion: 2, originObservationId: 'origin', destinationObservationId: 'destination' }, 3]);
});

test('handles filled or closed opening candidates gracefully and loads contact alongside booking grants', async () => {
  const api = {
    session: { capabilities: ['review_opening_candidates', 'approve_opening'] },
    async get(path) {
      if (path === '/openings') return { items: [], nextCursor: null };
      if (path === '/openings/op-1') return { openingId: 'op-1', state: 'filled', version: 2, startsAt: '2026-08-12T08:00:00Z', usableUntil: '2026-08-12T08:00:00Z' };
      if (path === '/openings/op-1/candidates') throw Object.assign(new Error('This opening is no longer staffed.'), { status: 409 });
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
      if (path === '/moves/m-1') return { moveId: 'm-1', state: 'confirmed', version: 3 };
      if (path === '/moves/m-1/patient-contact') return { moveId: 'm-1', contactStatus: 'ready_for_verification', version: 3 };
      throw new Error(`unexpected ${path}`);
    },
  };
  const { operations: moveData } = await loadOperations(dualApi, 'manager', ['moves', 'm-1']);
  assert.equal(moveData?.move?.state, 'confirmed');
  assert.equal(moveData?.contact?.contactStatus, 'ready_for_verification');
});
