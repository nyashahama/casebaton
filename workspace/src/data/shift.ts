import { needsOpeningApproval, openingPlace, openingQueue } from './operations.ts';
import { dayTime, minutesSince } from './time.ts';
import type { State, Task } from './types';

export type ShiftRole = 'clerk' | 'manager';
export type ShiftItem = {
  key: string;
  title: string;
  context: string;
  caution?: string;
  owner: string;
  action: string;
  due?: number;
  waitMinutes?: number;
  timing?: string;
} & ({ to: string; task?: never } | { task: Task; to?: never });

export type Shift = { mine: ShiftItem[]; waiting: ShiftItem[]; team: ShiftItem[]; holds: ShiftItem[] };
export const emptyShift = (): Shift => ({ mine: [], waiting: [], team: [], holds: [] });

// Sort actions only. Candidate order belongs to the hospital screening service.
export function orderShift(shift: Shift) {
  for (const items of [shift.mine, shift.waiting, shift.team]) {
    items.sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity)
      || (b.waitMinutes ?? -1) - (a.waitMinutes ?? -1)
      || a.key.localeCompare(b.key));
  }
  return shift;
}

export function liveShift(state: State, role: ShiftRole, minute: (iso: string) => number, grants: string[]): Shift {
  const shift = emptyShift();
  const { moves, releases, departures, sourceIssues } = state.operations ?? {};
  const label = (id: string) => state.cases[id]?.label ?? 'Assigned case';
  const stamp = (iso: string) => dayTime(minute(iso));
  const passed = (iso: string) => state.instant === undefined ? minute(iso) < state.clock : Date.parse(iso) <= state.instant;

  if (role === 'clerk') {
    for (const { opening, offer, handoff } of openingQueue(state.operations).values()) {
      const place = openingPlace(opening);
      if (handoff) {
        shift.waiting.push({
          key: 'handoff-' + handoff.offerId, title: label(handoff.caseId) + ' · Offer accepted',
          context: ['Awaiting hospital verification', place, handoff.respondedAt && 'Response ' + stamp(handoff.respondedAt)].filter(Boolean).join(' · '),
          caution: 'Do not call to confirm',
          waitMinutes: minutesSince(handoff.respondedAt, state.instant),
          owner: 'Hospital booker', action: 'View receipt', to: '/clerk/openings/' + handoff.openingId,
        });
        continue;
      }
      if (offer) {
        if (passed(offer.expiresAt)) {
          shift.waiting.push({ key: 'offer-' + offer.offerId, title: 'Offer deadline passed',
            context: `${label(offer.caseId)} · Refresh to check the opening`, owner: 'Clerk team',
            action: 'Check status', to: '/clerk/openings/' + offer.openingId });
          continue;
        }
        shift.mine.push({
          key: 'offer-' + offer.offerId, title: 'Review the provisional offer',
          context: [label(offer.caseId), place, opening && 'Proposed ' + stamp(opening.startsAt), 'Response pending'].filter(Boolean).join(' · '),
          due: minute(offer.expiresAt), timing: 'Expires', owner: 'Clerk team',
          action: 'Open offer', to: '/clerk/openings/' + offer.openingId,
        });
        continue;
      }
      if (!opening || passed(opening.usableUntil)) continue;
      const where = [place, stamp(opening.startsAt)].filter(Boolean).join(' · ');
      const checksByCase = new Map<string, NonNullable<typeof opening.waitingChecks>>();
      for (const check of opening.waitingChecks ?? []) {
        const checks = checksByCase.get(check.caseId) ?? [];
        checks.push(check);
        checksByCase.set(check.caseId, checks);
      }
      for (const [caseId, checks] of checksByCase) {
        const first = Math.min(...checks.map(check => minute(check.requestedAt)));
        const ages = checks.map(check => minutesSince(check.requestedAt, state.instant)).filter(age => age !== undefined);
        const descriptions = checks.map(check => check.kind[0].toUpperCase() + check.kind.slice(1) + ' · ' + check.ownerName);
        shift.waiting.push({
          key: `checks-${opening.openingId}-${caseId}`, title: `${label(caseId)} · Waiting for opening checks`,
          context: `For ${where} · Requested ${dayTime(first)} · ${descriptions.join(' / ')}`,
          owner: checks.length === 1 ? checks[0].ownerName : 'Assigned teams',
          waitMinutes: ages.length ? Math.max(...ages) : undefined,
          due: Math.min(...checks.map(check => minute(check.dueAt))), action: 'Review checks',
          to: `/clerk/openings/${opening.openingId}?candidate=${caseId}`,
        });
      }
      shift.mine.push({
        key: 'opening-' + opening.openingId, title: 'Review the staffed opening',
        context: where + ' · Check the reserve list', owner: 'Clerk team',
        due: minute(opening.usableUntil), timing: 'Use by', action: 'Review opening',
        to: '/clerk/openings/' + opening.openingId,
      });
    }
  } else {
    for (const release of releases?.filter(needsOpeningApproval) ?? []) {
      const followUp = release.followUpTaskId && release.followUpState !== 'withdrawn';
      const canAct = followUp ? grants.includes('approve_opening') : !release.followUpTaskId && grants.includes('record_release_follow_up');
      const description = followUp ? `Follow-up ${release.followUpState === 'resolved' ? 'resolved by' : 'with'} ${release.followUpOwnerName ?? 'assigned owner'}`
        : release.followUpTaskId ? 'Follow-up withdrawn' : 'Patient follow-up needed';
      (canAct ? shift.mine : shift.waiting).push({
        key: 'release-' + release.bookingId, title: `${followUp ? 'Review staffing' : 'Check follow-up'} for ${release.sessionRef}`,
        context: `${release.caseLabel} · ${stamp(release.startsAt)} · ${description}`,
        owner: canAct ? 'You' : 'Manager team', action: 'Review release', to: '/manager/releases?release=' + release.bookingId,
      });
    }
  }

  for (const review of departures ?? []) {
    if (review.decision) continue;
    const decide = role === 'manager' && grants.includes('review_priority_departure') && review.requestedById !== state.meId;
    (decide ? shift.mine : shift.waiting).push({
      key: 'priority-' + review.id, title: decide ? 'Review an offer out of priority order' : 'Waiting for a second reviewer',
      context: `${review.caseLabel} · Requested by ${review.requestedBy} · ${stamp(review.requestedAt)}`,
      waitMinutes: decide ? undefined : minutesSince(review.requestedAt, state.instant),
      owner: decide ? 'You' : 'Reviewer', action: 'View request', to: `/${role}/reviews?review=${review.id}`,
    });
  }
  for (const move of moves ?? []) {
    const key = 'move-' + move.moveId;
    const to = `/${role}/moves/${move.moveId}`;
    const reference = label(move.caseId);
    const due = move.nextReviewAt ? minute(move.nextReviewAt) : undefined;
    const owner = move.ownerStaffId === state.meId ? 'You' : 'Hospital booker';
    if (move.work === 'patient_contact') {
      shift.mine.push({ key, due, timing: 'Review', title: due === undefined ? 'Check patient contact' : 'Review the contact attempt', context: reference + ' · Hospital move confirmed · Check contact authorisation',
        owner: 'Contact team', action: 'Review call', to: role === 'clerk' ? '/clerk/calls?c=' + move.moveId : to });
    } else if (move.work === 'booking') {
      const conflict = move.state === 'conflict';
      if (conflict || move.state === 'unknown') {
        shift.holds.push({ key, title: 'Contact on hold · ' + reference,
          context: (conflict ? 'Hospital records conflict.' : 'Hospital reply missing.') + ' Keep both places held. Do not call to confirm.',
          owner, due, to, action: 'Review move' });
      } else {
        shift.mine.push({ key, due, timing: 'Review', title: move.instructionVerificationRequired ? 'Verify the hospital record' : 'Review hospital booking', context: reference + (move.state === 'prepared' ? ' · Ready for booker' : ' · Check both places'),
          owner, action: 'Review move', to });
      }
    }
  }
  for (const { source, issues } of sourceIssues ?? []) {
    if (!issues.length) continue;
    shift.mine.push({ key: 'source-' + source.sourceId, title: 'Resolve import exceptions',
      context: `${source.sourceRef} · ${issues.length} ${issues.length === 1 ? 'row needs' : 'rows need'} an identity check`,
      owner: 'List team', action: 'View rows', to: `/${role}/exceptions?source=${source.sourceId}` });
  }
  return orderShift(shift);
}
