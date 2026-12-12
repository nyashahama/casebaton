import { count } from '../data/time';
import { Link } from '../router';
import { Empty, Icon, PageHead, Pill, Section } from '../ui/ui';

type Place = { time: string; source?: string };

export type BookingEntry = {
  id: string;
  reference: string;
  owner?: string;
  state: string;
  origin?: Place;
  destination?: Place;
  timing?: string;
  verificationRequired?: boolean;
};

function place(label: string, value?: Place) {
  return <span className="booking-place">
    <small>{label}</small>
    <strong>{value?.time ?? 'Details unavailable'}</strong>
    {value?.source && <span>{value.source}</span>}
  </span>;
}

function BookingRow({ entry }: { entry: BookingEntry }) {
  const missing = entry.state === 'unknown' || entry.state === 'conflict';
  const check = missing || entry.verificationRequired;
  const prepared = entry.state === 'prepared';
  const status = entry.state === 'unknown' ? 'Reply missing' : entry.state === 'conflict' ? 'Conflicting records'
    : entry.verificationRequired ? 'Check hospital record' : prepared ? 'Offer accepted' : 'Submitted';
  return <Link className={check ? 'booking-row is-held' : 'booking-row'} to={'/booker/moves/' + entry.id}>
    <span className="booking-identity">
      <strong className="ref">{entry.reference}</strong>
      <Pill tone={check ? 'warn' : prepared ? 'signal' : 'info'}>{status}</Pill>
    </span>
    {place('Original place', entry.origin)}
    <span className="booking-direction" aria-hidden="true">→</span>
    {place('Proposed place', entry.destination)}
    <span className="booking-action">
      {entry.timing && <strong>{entry.timing}</strong>}
      {entry.owner && <span>{entry.owner}</span>}
      <span>{check ? 'Review hold' : prepared ? 'Review offer' : 'Review move'} <Icon name="chevron" size={13} /></span>
    </span>
    {check && <span className="booking-hold">
      <Icon name="lock" size={15} />
      {missing ? 'Keep both places held. Do not call to confirm.' : 'Check the hospital record. Do not repeat the change or call to confirm.'}
    </span>}
  </Link>;
}

/** The server returns only permitted booking work in creation order. Keep that order inside each group. */
export function BookingBoard({ entries }: { entries?: BookingEntry[] }) {
  const held: BookingEntry[] = [];
  const prepared: BookingEntry[] = [];
  const submitted: BookingEntry[] = [];
  for (const entry of entries ?? []) {
    if (entry.state === 'unknown' || entry.state === 'conflict' || entry.verificationRequired) held.push(entry);
    else if (entry.state === 'prepared') prepared.push(entry);
    else submitted.push(entry);
  }
  const groups = [
    { title: 'Contact on hold', rows: held },
    { title: 'Check both places', rows: submitted },
    { title: 'Ready for booker', rows: prepared },
  ];
  return <>
    <PageHead title="Booking queue" sub={entries?.length
      ? `${count(entries.length, 'active move')} · Check both places in the hospital record before confirming.`
      : undefined} />
    {entries === undefined ? <Empty title="The booking queue is unavailable for this account" />
      : !entries.length ? <Empty title="No moves in progress" />
      : groups.map(({ title, rows }) => !!rows.length &&
        <Section key={title} title={title} note={String(rows.length)} className="booking-group">
          {rows.map(entry => <BookingRow key={entry.id} entry={entry} />)}
        </Section>)}
  </>;
}

type Stage = { label: string; at?: string; tone: 'done' | 'warn' | 'next' | 'risk' };

/** Pending verification has no positive outcome until the hospital result is known. */
export function MoveProgress({ state, start, submitted, outcome }: {
  state: string; start?: { label: string; at: string }; submitted?: string; outcome?: string;
}) {
  const stages: Stage[] = [];
  if (start) stages.push({ ...start, tone: 'done' });
  if (submitted || state === 'submitted') stages.push({ label: 'Submitted', at: submitted, tone: 'done' });
  const current: Record<string, Stage> = {
    prepared: { label: 'Awaiting submission', tone: 'next' },
    submitted: { label: 'Verification pending', tone: 'next' },
    unknown: { label: 'Reply missing', tone: 'warn' },
    conflict: { label: 'Conflicting records', tone: 'warn' },
    superseded: { label: 'Superseded', tone: 'warn' },
    confirmed: { label: 'Confirmed', tone: 'done' },
    rejected: { label: 'Rejected', tone: 'risk' },
    withdrawn: { label: 'Withdrawn', tone: 'risk' },
    not_applied: { label: 'Not applied', tone: 'risk' },
  };
  stages.push({ ...(current[state] ?? { label: 'Check status', tone: 'warn' }), at: outcome });
  return <ol className="track" aria-label="Move progress">
    {stages.map(stage => <li key={stage.label} className={'is-' + stage.tone}>
      <span className="track-dot" /><span>{stage.label}</span>
      {stage.at && <small>{stage.at}</small>}
    </li>)}
  </ol>;
}
