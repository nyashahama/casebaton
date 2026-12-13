import { useState } from 'react';
import { Icon } from './Icon';

const screens = [
  { id: 'today', name: 'Today', icon: 'inbox', role: 'Theatre clerk',
    alt: 'Today shows four tasks, a callback due at 14:30 and a contact hold for CB-021.',
    detail: 'The next call is due at 14:30. A separate case stays on hold while the booker checks the hospital record.' },
  { id: 'sessions', name: 'Theatre lists', icon: 'calendar', role: 'Theatre clerk',
    alt: 'Monday’s theatre list with the released time and each booking’s readiness checks.',
    detail: 'Monday has one opening. Check the remaining bookings for missing funding, clinical reviews and lens availability.' },
  { id: 'booking', name: 'Bookings', icon: 'handoff', role: 'Hospital booker',
    alt: 'The booking queue separates a missing hospital reply from an offer ready for the booker.',
    detail: 'Two patients accepted earlier dates. One change can proceed. The other needs a hospital reply before anyone confirms a date.' },
  { id: 'finance', name: 'Finance', icon: 'layers', role: 'Finance reviewer',
    alt: 'Reconciliation shows register entries awaiting a ledger link or payment.',
    detail: 'Link a completed operation to its ledger entry. Follow up on missing payments and keep unresolved queries in view.' },
  { id: 'report', name: 'Reports', icon: 'chart', role: 'Theatre manager',
    alt: 'Five fictional weeks of completed operations per staffed session and released minutes used again.',
    detail: 'Compare completed operations with time used again. Review cancellations, declines and missing replies alongside the figures.' },
] as const;

export function WorkspaceImage({ id, alt }: { id: typeof screens[number]['id'] | 'audit'; alt: string }) {
  return (
    <a className="capture" href={`/media/${id}.png`}>
      <picture>
        <source media="(max-width: 600px)" srcSet={`/media/${id}-mobile.png`} width="390" height="675" />
        <img src={`/media/${id}.png`} width="1440" height="900" alt={alt} loading="lazy" />
      </picture>
      <span className="sr-only">Open full desktop screenshot</span>
    </a>
  );
}

export function WorkspaceTour() {
  const [screen, select] = useState<typeof screens[number]>(screens[0]);
  return (
    <section id="how-it-works" className="tour wrap-wide" aria-labelledby="tour-title">
      <header>
        <h2 id="tour-title">Inside CaseBaton</h2>
        <div className="switches" role="group" aria-label="Staff workspaces">
          {screens.map(s => (
            <button type="button" key={s.id} aria-pressed={screen === s} onClick={() => select(s)}>
              <Icon name={s.icon} size={16} />{s.name}
            </button>
          ))}
        </div>
      </header>
      <figure>
        <WorkspaceImage id={screen.id} alt={screen.alt} />
        <figcaption aria-live="polite">
          <strong>{screen.role}</strong>
          <span>{screen.detail}</span>
          <small>Fictional records</small>
        </figcaption>
      </figure>
    </section>
  );
}
