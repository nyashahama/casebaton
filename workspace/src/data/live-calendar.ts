import { openingQueue } from './operations.ts';
import { slotStatus } from './session-status.ts';
import type { Case, Session, Slot, State } from './types';

type Item = Slot & {
  c?: Case;
  opening?: { id: string };
  label: string;
  tone: 'opening' | 'held' | 'pending' | 'check' | 'ready';
};
type List = Session & { openingOnly?: boolean; items: Item[] };

const bookingLabels = {
  verified: 'Funding verified', checks: 'Check funding', held: 'On hold',
  released: 'Released', recheck: 'Recheck source', unknown: 'Status unavailable',
};

// The directory supplies current bookings and funding, not complete clinical readiness.
// An approved opening may be the only visible record for a session after a cancellation.
export function calendarLists(sessions: Session[], state: State, minute: (iso: string) => number): List[] {
  const lists = new Map<string, List>();
  for (const session of sessions) {
    const items: Item[] = session.slots.map(slot => {
      const status = slotStatus(slot, session, state);
      return {
        ...slot, c: slot.caseId ? state.cases[slot.caseId] : undefined,
        tone: status === 'verified' ? 'ready' : status === 'held' ? 'held' : 'check',
        label: bookingLabels[status],
      };
    });
    lists.set(session.id, { ...session, items });
  }

  for (const { opening, offer, handoff } of openingQueue(state.operations).values()) {
    if (!opening?.endsAt || opening.state !== 'staffed' ||
      !(Date.parse(opening.usableUntil) > (state.instant ?? Date.now()))) continue;
    const start = minute(opening.startsAt);
    const end = minute(opening.endsAt);
    if (!(Date.parse(opening.endsAt) > Date.parse(opening.startsAt))) continue;
    let list = lists.get(opening.sessionId);
    if (!list) {
      list = {
        id: opening.sessionId, theatre: opening.roomRef ?? opening.sessionRef ?? 'Theatre',
        start, end, day: Math.floor(start / 1440), checkedAt: 0, version: 0, surgeonId: '',
        slots: [], items: [], openingOnly: true,
      };
      lists.set(list.id, list);
    }
    // A booking import may have overtaken the opening queue. Never draw a free place over a booking.
    if (list.items.some(item => item.start < Math.max(end, start + 1) && item.start + Math.max(1, item.minutes) > start)) continue;
    list.start = Math.min(list.start, start);
    list.end = Math.max(list.end, end);
    list.items.push({
      opening: { id: opening.openingId }, start, minutes: end - start,
      tone: handoff ? 'held' : offer ? 'pending' : 'opening',
      label: handoff ? 'Accepted · held' : offer ? 'Offer out' : 'Open slot',
    });
  }
  for (const list of lists.values()) list.items.sort((a, b) => a.start - b.start);
  return [...lists.values()].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}
