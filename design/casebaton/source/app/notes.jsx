import { h, Fragment } from 'preact';
import { I, Link, Face } from './ui.jsx';
import { Linked, MoneyScene } from './role-scenes.jsx';
import { Wednesday } from './pilot.jsx';
import { ProofButton } from './captures.jsx';

export const notes = [
  {
    slug: 'the-hospital-owns-the-booking',
    topic: 'Booking changes',
    date: '2 December 2026',
    title: 'Why the hospital owns the booking',
    intro: 'The patient said yes. The clerk still has one question. Which date can I confirm?',
    action: 'Open the booking queue',
    url: '#/product/?view=booking',
    sections: [
      [
        'An earlier offer',
        'On Friday, the theatre clerk offers Monday at 08:00 to a patient booked for Wednesday at 10:30. The patient accepts. At this point the team knows what the patient wants. It still needs to establish what the hospital has booked.',
      ],
      [
        'Read the two dates together',
        'The hospital booker makes the change in the hospital’s own system. They check that Monday belongs to this case, that the hospital has released Wednesday, and that both entries refer to the same change.',
        'If Wednesday still shows a patient, a clerk offering that place again could create a second commitment. CaseBaton keeps both dates on hold while the booker checks.',
      ],
      [
        'A record the next person can use',
        'In the example below, the booker recorded the change for K.M. at 12:06. Verification followed at 12:22. The clerk can now check permission and the identity of the recipient before confirming the new date.',
      ],
      [
        'One more patient',
        'The person who released the earlier date still needs a call and a plan for a new date. Filling the opening leaves that follow-up in the practice queue.',
      ],
    ],
  },
  {
    slug: 'when-the-reply-never-comes-back',
    topic: 'A missing reply',
    date: '18 November 2026',
    title: 'When the reply never comes back',
    intro:
      'The booking screen closes before a confirmation appears. The patient is on the phone. What can the clerk say?',
    action: 'Inspect the booking hold',
    url: '#/product/?view=hold',
    sections: [
      [
        'A change is in flight',
        'At 13:27, Sipho submits a change for CB-021. The original booking is Friday at 10:00. The proposed place is Tuesday at noon. Half an hour passes with no reply.',
      ],
      [
        'Hold both places',
        'The missing reply tells the team very little. The hospital may already have recorded the change. Repeating it could create a conflict, while assuming nothing changed could send the patient to the wrong session.',
        'CaseBaton keeps both dates on hold. The duty team can see the attempt, the time and the name of the booker who will reconcile it.',
      ],
      [
        'What the patient can hear',
        'After checking contact permission and who is on the line, the clerk can explain the delay without promising either date.',
      ],
      [
        'Hand over the check',
        'The booker checks both entries in the official system and links the result to the original request. If the result is still unclear at handover, the next shift needs a named owner and a time to look again.',
      ],
    ],
  },
  {
    slug: 'a-moved-date-is-not-an-extra-operation',
    topic: 'Theatre activity',
    date: '4 November 2026',
    title: 'Did an earlier date add an operation?',
    intro: 'N.D. had surgery two days sooner. How many more operations did the theatre complete?',
    action: 'See how a pilot works',
    url: '#/pilot/',
    sections: [
      [
        'Two days back',
        'Suppose the hospital moves Wednesday’s patient to Monday and the operation goes ahead. The patient waited two fewer days. That benefit stands even if the theatre performed exactly the same number of operations that week.',
      ],
      [
        'Find the place they left',
        'Wednesday at 10:30 might stay empty, return to the hospital or go to another patient. When someone else books it, the team still needs an operating register entry before it can count a second procedure.',
      ],
      [
        'Compare like with like',
        'Look at similar staffed sessions and count each verified operation once. Include staffed sessions where no operations took place. A week with longer lists or different staffing can otherwise look like a gain from the scheduling change.',
      ],
      [
        'Follow the payment separately',
        'Match completed operations to ledger entries. Separate money received from amounts awaiting remittance, then account for the staff time and costs involved. A booking by itself supplies none of that evidence.',
      ],
    ],
  },
];
function HoldArt() {
  return (
    <div class="visual hold-art">
      <div class="hold-record sheet">
        <div class="sheet-cap">
          <span>Booking change · CB-021</span>
          <I name="Clock3" />
        </div>
        <div class="hold-track">
          <b>
            Fri 20 Mar<small>10:00</small>
          </b>
          <I name="ArrowRight" />
          <b>
            Tue 17 Mar<small>12:00</small>
          </b>
        </div>
        <div class="sheet-foot">
          <I name="LockKeyhole" />
          Both places on hold
        </div>
      </div>
      <span class="seal sheet">
        <Face id="sipho" size="2.12em" />
        Sipho K. <span>·</span> Reply missing
      </span>
    </div>
  );
}
function NoteImage({ index }) {
  return index === 0 ? <Linked /> : index === 1 ? <HoldArt /> : <MoneyScene />;
}
export function Notes() {
  return (
    <section class="feature-wash notes">
      <div class="wrap">
        <div class="section-intro">
          <h1>Field notes</h1>
          <p>Three decisions a theatre team faces after a cancellation.</p>
        </div>
        <div class="note-list">
          {notes.map((note, i) => (
            <a href={'#/notes/' + note.slug + '/'} class={'note-link' + (!i ? ' featured' : '')}>
              <div class="note-image" aria-hidden="true">
                <NoteImage index={i} />
              </div>
              <div class="note-tease">
                <span>
                  {note.topic} <i>·</i> {note.date}
                </span>
                <h2>{note.title}</h2>
                <p>{note.intro}</p>
                <span class="link">
                  Read note
                  <I name="ArrowRight" size={17} />
                </span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Article({ index }) {
  const note = notes[index],
    next = notes[(index + 1) % notes.length];
  return (
    <article class="note feature-wash">
      <header>
        <Link icon={false} href="#/notes/" cls="link">
          <I name="ArrowLeft" size={17} />
          Field notes
        </Link>
        <h1>{note.title}</h1>
        <p>{note.intro}</p>
        <div>
          {note.topic} <span>·</span> {note.date} <span>·</span> Fictional example
        </div>
      </header>
      <div class="note-body">
        {note.sections.map(([heading, ...paragraphs], j) => (
          <section>
            <h2>{heading}</h2>
            {paragraphs.map((p) => (
              <p>{p}</p>
            ))}
            {j === 1 && index === 1 && <Linked uncertain />}
            {j === 1 && index === 2 && <Wednesday compact />}
            {j === 2 && index === 0 && (
              <>
                <Linked />
                <ProofButton label="See the audit entries" name="audit" />
              </>
            )}
            {j === 2 && index === 1 && (
              <blockquote>
                “The hospital is checking your booking. The bookings team will confirm your date with you.”
              </blockquote>
            )}
          </section>
        ))}
        <Link cls="link" href={note.url}>
          {note.action}
        </Link>
        <div class="next-up">
          <span>Next field note</span>
          <Link cls="link" href={'#/notes/' + next.slug + '/'}>
            {next.title}
          </Link>
        </div>
      </div>
    </article>
  );
}
export function Legal({ kind }) {
  const privacy = kind === 'privacy';
  return (
    <article class="notice feature-wash">
      <div class="note-body">
        <span class="kicker">
          <I name={privacy ? 'ShieldCheck' : 'FileText'} />
          Design preview
        </span>
        <h1>{privacy ? 'Privacy notice' : 'Website terms'}</h1>
        {privacy ? (
          <>
            <h2>Exploring this preview</h2>
            <p>
              The calendar, staff profiles and financial examples use fictional records. The calculator,
              filters and example choices run locally. Closing this preview clears your input.
            </p>
            <h2>When you follow a link</h2>
            <p>
              The demo and enquiry form open on CaseBaton’s public sites. Choosing a walkthrough passes the
              selected topic. The public form handles any details you decide to submit there.
            </p>
            <p>Please keep patient information out of all enquiries, public demonstrations and downloads.</p>
            <h2>Staff use</h2>
            <p>
              The staff application needs a separate facility setup. Access, hosting, recovery and retention
              arrangements must be agreed with the facility before it uses real records.
            </p>
          </>
        ) : (
          <>
            <h2>Using these examples</h2>
            <p>
              This design preview illustrates how CaseBaton coordinates elective theatre lists. Choosing an
              answer here leaves hospital bookings, work queues and patient contact unchanged.
            </p>
            <h2>Interpreting the numbers</h2>
            <p>
              Examples illustrate a proposed workflow. No example represents an outcome at a real hospital.
              The capacity calculator uses the assumptions you enter.
            </p>
            <h2>Clinical decisions</h2>
            <p>
              Clinicians make their own decisions and record their reviews. The preview provides no clinical,
              legal or financial advice.
            </p>
            <h2>Artwork and software</h2>
            <p>
              Staff portraits are AI-generated illustrations of fictional roles. Workspace images show the
              standalone demo. Inter is used under the SIL Open Font License.
            </p>
            <details class="licences">
              <summary>Open-source notices</summary>
              <pre>{document.getElementById('notices').textContent}</pre>
            </details>
          </>
        )}
        <Link href={'https://casebaton.com/legal/' + kind + '/'} cls="link">
          {privacy ? 'Read the public privacy notice' : 'Read the public website terms'}
        </Link>
      </div>
    </article>
  );
}
