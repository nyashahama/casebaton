import MEDIA from './media.js';
import { h, Fragment } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import { screenDemo, I, Link, Button, Dialog, useQuery } from './ui.jsx';
export const screens = {
  today: [
    'Today',
    'Theatre clerk',
    'clerk',
    'Thandi’s next call is due at 14:30. A different case is on hold while the booker checks the hospital record.',
    'LayoutList',
  ],
  sessions: [
    'Theatre lists',
    'Theatre clerk',
    'clerk',
    'The 08:00 slot has opened up. The list shows who is booked next and which checks still need attention.',
    'CalendarDays',
  ],
  booking: [
    'Booking queue',
    'Hospital booker',
    'booker',
    'One change is ready to make. Another has no reply. Both places for CB-021 are on hold until the hospital record is clear.',
    'ArrowRightLeft',
  ],
  finance: [
    'Reconciliation',
    'Finance reviewer',
    'finance',
    'The register says the operation happened. The finance reviewer still needs the ledger entry and evidence of payment.',
    'ReceiptText',
  ],
  report: [
    'Reports',
    'Theatre manager',
    'manager',
    'Follow one week in Theatre 2. See which cases are ready, which dates are on hold and where a hospital reply is missing.',
    'ChartColumn',
  ],
  audit: [
    'Audit log',
    'Site administrator',
    'admin',
    'See who reported a release, who made a change and when the hospital list was last updated.',
    'History',
  ],
  manager: [
    'Releases',
    'Theatre manager',
    'manager',
    'Compare Monday’s approved opening with the outstanding staffing checks for Tuesday.',
    'CalendarClock',
  ],
  practice: [
    'Practice inbox',
    'Practice coordinator',
    'practice',
    'Check funding dates and follow up the patient who asked for a new date.',
    'ClipboardList',
  ],
  surgeon: [
    'Surgeon inbox',
    'Surgeon',
    'surgeon',
    'Review the outstanding clinical checks for assigned cases.',
    'Eye',
  ],
  anaesthetist: [
    'Anaesthesia inbox',
    'Anaesthetist',
    'anaesthetist',
    'See which review needs to be checked again after a booking changed.',
    'Stethoscope',
  ],
  pharmacy: [
    'Requests',
    'Pharmacy and stock',
    'pharmacy',
    'Follow the requested lenses using case references, quantities and availability.',
    'PackageCheck',
  ],
  opening: [
    'Screened reserve list',
    'Theatre clerk',
    'clerk',
    'See why N.D. qualifies for the earlier date and what blocks the other four cases.',
    'Users',
  ],
};
export const roleScreen = {
  clerk: 'today',
  manager: 'manager',
  booker: 'booking',
  practice: 'practice',
  surgeon: 'surgeon',
  anaesthetist: 'anaesthetist',
  pharmacy: 'pharmacy',
  finance: 'finance',
  admin: 'audit',
};
export function Capture({ name, phone, alt }) {
  const [title, job, , description] = screens[name];
  return (
    <img
      class={'capture' + (phone ? ' portrait' : '')}
      width={phone ? 390 : 1440}
      height={phone ? 738 : 900}
      src={MEDIA[name + (phone ? '-mobile' : '')]}
      alt={alt ?? job + ' · ' + title + '. ' + description}
      draggable="false"
    />
  );
}
export function ViewShot({ name, close }) {
  const narrow = useQuery('(max-width:670px)');
  // Follow the screen width until the visitor picks a size.
  const [chosen, setPhone] = useState(null),
    phone = chosen ?? narrow,
    [fit, setFit] = useState(true),
    viewport = useRef(null);
  const [title, job, , description] = screens[name];
  useEffect(() => {
    viewport.current?.scrollTo(0, 0);
  }, [fit, phone]);
  return (
    <Dialog cls="gallery" title={job + ' · ' + title} close={close}>
      <div class="shot-controls">
        <div role="group" aria-label="Screenshot size" class="switcher">
          <button
            onClick={() => {
              setPhone(false);
              setFit(!narrow);
            }}
            aria-pressed={!phone}
          >
            <I name="Monitor" size={16} />
            Desktop
          </button>
          <button
            onClick={() => {
              setPhone(true);
              setFit(true);
            }}
            aria-pressed={phone}
          >
            <I name="Smartphone" size={16} />
            Phone
          </button>
        </div>
        <button type="button" class="scale-shot" onClick={() => setFit(!fit)}>
          <I name={fit ? 'Maximize2' : 'Minimize2'} size={15} />
          {fit ? 'Actual size' : 'Fit screen'}
        </button>
      </div>
      <div
        class={'shot-viewport' + (fit ? ' fitted' : '')}
        ref={viewport}
        role="region"
        tabIndex="0"
        aria-label={fit ? 'Screenshot' : 'Full-size screenshot. Scroll to inspect it.'}
      >
        <Capture name={name} phone={phone} />
      </div>
      <div class="shot-foot">
        <p>{description}</p>
        <Link cls="link" href={screenDemo(name)}>
          Open the demo
        </Link>
      </div>
    </Dialog>
  );
}
export function ProofButton({ name, label = 'See workspace', cls = 'link show-real' }) {
  const [shown, set] = useState(false);
  return (
    <>
      <Button cls={cls} icon="Maximize2" aria-haspopup="dialog" onClick={() => set(true)}>
        {label}
      </Button>
      {shown && <ViewShot name={name} close={() => set(false)} />}
    </>
  );
}
