import { useState } from 'react';
import { Page } from '../components/Layout';
import { Feature, PageHero } from '../components/PageHero';
import { WorkspaceImage } from '../components/Workspace';
import { Button, Dot, Head, Pill } from '../components/ui';
import { list, moveStates, offerStates } from '../content/states';

const outcomes = [
  { label: 'Both verified', state: 'confirmed', original: 'Released', next: 'Booked',
    action: 'The clerk can confirm Monday after checking the recipient and any contact holds.' },
  { label: 'Reply missing', state: 'unknown', original: 'Held', next: 'Held',
    action: 'Keep both places on hold. The booker checks the hospital record. The clerk cannot confirm either date yet.' },
  { label: 'Change refused', state: 'not_applied', original: 'Still booked', next: 'Released',
    action: 'The hospital has verified that the change did not go through. Check the contact instructions before confirming the original Wednesday booking.' },
] as const;

function BookingExample() {
  const [result, choose] = useState<typeof outcomes[number]>(outcomes[0]);
  const state = moveStates[result.state];
  return (
    <div className="example">
      <p className="eyebrow">Try a hospital response</p>
      <div role="group" className="switches" aria-label="Hospital response">
        {outcomes.map(item => (
          <button type="button" key={item.state} aria-pressed={result === item} onClick={() => choose(item)}>{item.label}</button>
        ))}
      </div>
      <div role="status">
        <dl>
          <div><dt>Earlier date</dt><dd>Mon 08:00 <span>{result.next}</span></dd></div>
          <div><dt>Original booking</dt><dd>Wed 10:30 <span>{result.original}</span></dd></div>
        </dl>
        <Pill tone={state.tone}>{state.label}</Pill>
        <p className="body">{result.action}</p>
      </div>
    </div>
  );
}

const roles = [
  ['Theatre clerk', 'Work through calls, check the reserve list and record each offer and response.'],
  ['Theatre manager', 'Confirm staffing, review priority exceptions and hand over unresolved work.'],
  ['Hospital booker', 'Change the official booking and check both dates against the hospital record.'],
  ['Practice coordinator', 'Follow up on funding and patient arrangements for assigned cases.'],
  ['Surgeon', 'Record the procedure, side and clinical priority for assigned patients.'],
  ['Anaesthetist', 'Record reviews and revisit them when the date changes.'],
  ['Pharmacy and stock', 'Check the specified lens and equipment for each case reference.'],
  ['Finance reviewer', 'Match the register to the ledger and track what happened to the original slot.'],
  ['Site administrator', 'Manage staff access and inspect the audit log without opening clinical records.'],
];

export default function Product() {
  return (
    <Page current="/product/">
      <PageHero eyebrow="Product" title={<>From a cancelled slot <span className="dim">to a settled payment.</span></>}
        lede="Follow a patient moving from Wednesday to Monday. The hospital keeps its official list. CaseBaton shows each team what to check and who takes over next.">
        <Button href="#verify" arrow>Try a booking change</Button>
        <Button href="/#how-it-works" variant="glass">Explore the screens</Button>
      </PageHero>

      <div className="wrap-wide features-list">
        <Feature id="worklist" eyebrow="01 / Theatre list"
          title={<>Monday at 08:00 <span className="dim">opens up.</span></>}
          body={<p>The clerk checks the latest hospital list. A manager confirms that the team and room are still available and assigns follow-up for the patient who cancelled.</p>}
          points={['Import the authorised list and check its age', 'Investigate duplicate or missing bookings', 'Record who will follow up and when']}
          visual={<WorkspaceImage id="sessions" alt="Theatre list showing a Monday opening and outstanding checks on fictional records." />} />

        <Feature id="reserve" flip eyebrow="02 / Readiness and offer"
          title={<>Who could come in <span className="dim">two days earlier?</span></>}
          body={<p id="evidence">The clerk reviews patients who agreed to short-notice offers. Clinical priority and waiting order guide the choice. The team checks that funding, clinical reviews, the lens and staffing all cover Monday.</p>}
          points={['See why a patient cannot take this opening', 'Record a reason for any change in priority order', 'Make one time-limited offer at a time']}
          visual={<div className="example" id="offers">
            <p className="eyebrow">What can happen to an offer?</p>
            <dl className="offer-options">
              {list(offerStates).map(item => (
                <div key={item.id}><dt><Dot tone={item.tone} />{item.label}</dt><dd>{item.note}</dd></div>
              ))}
            </dl>
          </div>} />

        <Feature id="verify" eyebrow="03 / Booking verification"
          title={<>The patient says yes.<br /><span className="dim">Is Monday confirmed?</span></>}
          body={<p>First, the hospital booker changes the official list. They check that Monday is booked and Wednesday is released for the same move. Try each response to see what staff can tell the patient.</p>}
          visual={<BookingExample />} />

        <Feature id="call" flip eyebrow="04 / Patient contact"
          title={<>One person owns <span className="dim">the callback.</span></>}
          body={<p>The clerk checks the authorised contact channel and recipient, then records the result. If the patient cannot be reached, a follow-up task carries the next attempt into the next shift.</p>}
          points={['Unresolved bookings stay visible to the booker', 'Contact holds appear above the work queue', 'The next shift can see the last recorded attempt']}
          visual={<WorkspaceImage id="today" alt="Clerk dashboard showing the callback deadline and a separate contact hold on fictional cases." />} />

        <Feature id="outcomes" eyebrow="05 / Register and ledger"
          title={<>Did the operation <span className="dim">go ahead?</span></>}
          body={<p>The theatre register records whether the operation happened. Finance links the entry to collections and costs. The team follows Wednesday’s vacated place separately to see whether another patient used it.</p>}
          points={['Follow unpaid or disputed amounts', 'Separate an earlier operation from an extra operation', 'Compare completed operations per staffed session']}
          visual={<WorkspaceImage id="finance" alt="Finance reconciliation showing completed cases, ledger links and outstanding payments on fictional records." />} />
      </div>

      <section className="section wrap" aria-labelledby="roles-title">
        <Head id="roles-title" align="split" title={<>Nine staff <span className="dim">workspaces.</span></>} lede="Each role has its own starting point. Facility permissions and case assignments decide what each person can see and change." />
        <dl className="role-list">
          {roles.map(([role, task]) => <div key={role}><dt>{role}</dt><dd>{task}</dd></div>)}
        </dl>
      </section>
    </Page>
  );
}
