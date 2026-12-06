// The offer and move states the site describes. scripts/check.ts fails
// the build if these keys differ from the CHECK constraints in
// db/migrations, so the copy can't drift from the schema.

export type Tone = 'ok' | 'warn' | 'info' | 'risk' | 'plain';
type State = { label: string; note: string; tone: Tone; path: 'expected' | 'exception' };

export const offerStates = {
  open: { label: 'Open', note: 'Offer sent to one patient', tone: 'info', path: 'expected' },
  accepted: { label: 'Accepted', note: 'A move is prepared', tone: 'ok', path: 'expected' },
  declined: { label: 'Declined', note: 'Existing place kept', tone: 'plain', path: 'exception' },
  expired: { label: 'Expired', note: 'Existing place kept', tone: 'plain', path: 'exception' },
  withdrawn: { label: 'Withdrawn', note: 'Patient withdrew or the opening closed', tone: 'plain', path: 'exception' },
} satisfies Record<string, State>;

export const moveStates = {
  prepared: { label: 'Prepared', note: 'Intent recorded before anything changes', tone: 'plain', path: 'expected' },
  submitted: { label: 'Submitted', note: 'Booker sends the change to the hospital', tone: 'info', path: 'expected' },
  confirmed: { label: 'Confirmed', note: 'Both ends seen in the hospital record', tone: 'ok', path: 'expected' },
  unknown: { label: 'Unknown', note: 'No reply; both places stay held', tone: 'warn', path: 'exception' },
  conflict: { label: 'Conflict', note: 'Record disagrees; duty owner resolves', tone: 'risk', path: 'exception' },
  not_applied: { label: 'Not applied', note: 'Hospital refused; original place stands', tone: 'plain', path: 'exception' },
  superseded: { label: 'Superseded', note: 'A later arrangement replaced this one', tone: 'plain', path: 'exception' },
  withdrawn: { label: 'Withdrawn', note: 'Invalidated before submission; follow-up opened', tone: 'plain', path: 'exception' },
} satisfies Record<string, State>;

export const list = <T extends Record<string, State>>(states: T) =>
  Object.entries(states).map(([id, s]) => ({ id, ...s }));
