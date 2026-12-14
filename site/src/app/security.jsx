import { h, Fragment } from 'preact';
import { useState, useRef } from 'preact/hooks';
import { I, Face, Link, demo, useMotion } from './ui.jsx';
import { roles } from './departments.js';
import { Questions } from './shell.jsx';
import data from './example.mjs';
import { ProofButton } from './captures.jsx';

const examples = {
  clerk: [
    ['Theatre list', 'Facility work and readiness'],
    ['Call queue', 'Assigned contact tasks'],
    ['Hospital booking', 'Verifying a booking change'],
  ],
  manager: [
    ['Theatre capacity', 'Room, team and recovery'],
    ['Duty roster', 'Reassignments and exceptions'],
    ['Clinical decision', 'Signing a clinical review'],
  ],
  booker: [
    ['Booking queue', 'Proposed changes and holds'],
    ['Hospital checks', 'Verify both booking entries'],
    ['Clinical review', 'Recording a clinical decision'],
  ],
  practice: [
    ['Assigned cases', 'Active practice relationships'],
    ['Funding', 'Approval dates and references'],
    ['Other practices', 'Cases outside this assignment'],
  ],
  surgeon: [
    ['Own list', 'Cases assigned to the surgeon'],
    ['Procedure and side', 'Record an attestation'],
    ['Other clinicians', 'Unassigned cases'],
  ],
  anaesthetist: [
    ['Assigned cases', 'Reviews and rechecks'],
    ['Anaesthetic plan', 'Record the review reference'],
    ['Surgical decision', 'Attesting the procedure and side'],
  ],
  pharmacy: [
    ['Lens requests', 'Case and item references'],
    ['Reservations', 'Order and stock evidence'],
    ['Patient contact', 'Phone and identity details'],
  ],
  finance: [
    ['Operating register', 'Completion and episode reference'],
    ['Ledger entry', 'Amount and settlement'],
    ['Clinical record', 'Procedure and history'],
  ],
  admin: [
    ['Staff access', 'Membership and role grants'],
    ['Audit history', 'Changes and sign-ins'],
    ['Clinical record', 'Patient case details'],
  ],
};
export function Access() {
  const [key, set] = useState('finance'),
    list = useRef(null),
    role = roles[key],
    person = data.persons[role.id];
  useMotion(list, key, ':scope > div');
  return (
    <div class="shell access-shell">
      <div class="access-card">
        <label class="person-select">
          <Face id={role.id} size={54} />
          <span>
            <b>{person.name}</b>
            <small>{person.title}</small>
          </span>
          <I name="ChevronDown" size={21} />
          <select
            aria-label="Compare access by role"
            value={key}
            onChange={(e) => set(e.currentTarget.value)}
          >
            {Object.entries(roles).map(([value, d]) => (
              <option value={value}>{d.name}</option>
            ))}
          </select>
        </label>
        <div class="access-rows" ref={list} aria-live="polite">
          {examples[key].map(([title, sub], j) => (
            <div key={key + j}>
              <div>
                <b>{title}</b>
                <small>{sub}</small>
              </div>
              <span class={j === 2 ? '' : 'green'}>
                <I name={j === 2 ? 'LockKeyhole' : 'CircleCheck'} size={15} />
                {j === 2 ? 'Restricted' : 'Allowed'}
              </span>
            </div>
          ))}
        </div>
        <Link cls="inline-demo" href={demo(key)}>
          Open the {role.short} demo
        </Link>
      </div>
    </div>
  );
}
const checks = [
  [
    'Who grants staff access?',
    'The facility assigns named accounts and workspaces. The staff service checks current permissions and case assignments. Verify the hospital sign-in settings, multi-factor authentication, account removal and handover before use.',
  ],
  [
    'Where will patient records be stored?',
    'The facility and operator need to agree the hosting region, key owners, encrypted connections, storage and backup controls. The public demonstration contains fictional records only.',
  ],
  [
    'What will the audit log show?',
    'The log records who took an action, which item changed and when. For example, a booking update and its later verification appear as separate events. Staff cannot edit earlier audit entries from the workspace.',
  ],
  [
    'How is a missing reply handled?',
    'Keep both places protected. A named booker checks the official hospital record and reconciles the result before the team confirms a new date. Include this case in recovery rehearsals.',
  ],
  [
    'How long are records kept?',
    'Agree a retention period, owner and disposal process for each class of record, including list imports, audit history and backups. Test these choices before a live import.',
  ],
  [
    'How will the team recover?',
    'Restore a backup into an isolated environment. Reconcile the gap against the official list, verify permissions and review contact holds before reopening the workspace. Agree recovery targets with the hospital and test them.',
  ],
];
export function Security() {
  return (
    <>
      <section class="split-hero access-page">
        <div class="wrap split-inner">
          <div class="split-copy">
            <span class="kicker">
              <I name="ShieldCheck" />
              Security and privacy
            </span>
            <h1>
              Who can see a <em>patient’s case?</em>
            </h1>
            <p>
              Change the role to see what each person needs for their work. The staff application checks both
              the facility’s permissions and the person’s assignment.
            </p>
            <Link cls="go primary" href="/contact/?topic=security">
              Plan an access review
            </Link>
            <small>Illustrative permissions for fictional staff.</small>
          </div>
          <Access />
        </div>
      </section>
      <section class="wrap overview-band audit-proof">
        <div class="overview-copy">
          <span class="kicker">
            <I name="History" />
            Audit history
          </span>
          <h2>Two entries for one change.</h2>
          <p>
            At 12:06 Sipho recorded a booking change for CB-016. At 12:22 he verified both dates. These are
            separate events in the audit history.
          </p>
          <ProofButton name="audit" label="Inspect the audit log" />
        </div>
        <div class="audit-panel">
          {[
            ['12:06', 'Hospital booking changed', 'CB-016 · HB-55120', 'ArrowRightLeft'],
            ['12:22', 'Move confirmed', 'M-3 · CB-016', 'CircleCheck'],
          ].map(([at, task, id, icon]) => (
            <div class="audit-strip">
              <span>{at}</span>
              <I name={icon} size={19} />
              <div>
                <b>{task}</b>
                <small>{id}</small>
              </div>
              <div class="audit-owner">
                <Face id="sipho" size={31} />
                <span>Sipho K.</span>
              </div>
            </div>
          ))}
        </div>
      </section>
      <Questions
        title="Before a live import"
        sub="Facility approval, a written data agreement and a recovery rehearsal are part of the pilot plan."
        action="Explore a hospital pilot"
        href="/pilot/"
        items={checks}
      />
    </>
  );
}
