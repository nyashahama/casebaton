import type { ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Page } from '../components/Layout';
import { TheatreLight } from '../components/Light';
import { PageHero } from '../components/PageHero';
import { Arrow, delay } from '../components/ui';
import { notes } from '../routes';
import NotFound from './NotFound';

type Slug = (typeof notes)[number]['slug'];

const meta: Record<Slug, { date: string; iso: string; read: string; topic: string}> = {
  'the-hospital-owns-the-booking': { date: '2 December 2026', iso: '2026-12-02', read: '4 min read', topic: 'Authority' },
  'when-the-reply-never-comes-back': { date: '18 November 2026', iso: '2026-11-18', read: '5 min read', topic: 'Uncertainty' },
  'a-moved-date-is-not-an-extra-operation': { date: '4 November 2026', iso: '2026-11-04', read: '4 min read', topic: 'Measurement' },
};

const bodies: Record<Slug, ReactNode> = {
  'the-hospital-owns-the-booking': (
    <>
      <p>The tempting design for theatre coordination software is a better theatre list: import the hospital’s bookings, let staff drag a patient from Wednesday to Monday, and push the change back. It looks efficient in a demo. In a hospital it creates a second source of truth, and two sources of truth will eventually disagree about a patient.</p>
      <p>CaseBaton takes the opposite position. The hospital booking system stays authoritative. A named hospital booker makes every change to the official list, using their own identity. CaseBaton never quietly writes a booking on anyone’s behalf.</p>
      <h2>So what does CaseBaton own?</h2>
      <p>Everything around the change that currently lives in phone calls, spreadsheets and memory:</p>
      <ul>
        <li>whether the released time is still staffed and usable;</li>
        <li>which opted-in patients are verified as ready for that specific date;</li>
        <li>the single open offer, and the patient’s answer;</li>
        <li>the intended move, recorded before anyone touches the hospital system;</li>
        <li>whether both ends of the move are visible in the hospital record afterwards;</li>
        <li>who calls the patient, and what they are allowed to say.</li>
      </ul>
      <p>Put simply: the hospital owns the booking, and CaseBaton owns the follow-through.</p>
      <h2>Record the intent first</h2>
      <p>Before the booker is directed to change the hospital list, CaseBaton commits the submitted state, the named executor, what it expects to see in the source and a unique operation reference. That ordering matters. If the hospital screen closes mid-change, there is already a record that a change was attempted, by whom, and what it was meant to do.</p>
      <blockquote>The move is official only when the hospital record shows the new booking and the released original, linked to the same change.</blockquote>
      <h2>Why not automate the write?</h2>
      <p>Eventually, at some sites, perhaps. An electronic adapter is optional and site-specific. It has to pass conflict, lost-acknowledgement and restore drills in that site’s sandbox before a supervised rollout. Until then the staff-mediated route is not a stopgap. It is the safe default, because the person changing the booking can see the hospital’s current state with their own eyes.</p>
      <p>The full reasoning, with the state transitions, is in the <a href="/handbook.html">design handbook</a>.</p>
    </>
  ),
  'when-the-reply-never-comes-back': (
    <>
      <p>On Friday afternoon a patient booked for Wednesday accepts an earlier place on Monday. The booker submits the change, and the hospital screen closes before it confirms anything. What is true now?</p>
      <p>Monday may already belong to this patient. Wednesday may still be theirs. Both may be true for a moment. The honest answer is that nobody knows yet, and the software has to say that rather than guess.</p>
      <h2>Unknown is a state, not an error</h2>
      <p>CaseBaton marks the move <code>unknown</code>. It keeps the attempted action, the owner and the time. Both the original and the offered place stay protected locally. A duty owner is assigned, and the next sweep puts the move in the duty queue within a minute.</p>
      <p>Three things specifically cannot release the claims: a timeout, a duplicate click, or an empty search. Each looks like evidence. None of them is.</p>
      <h2>What the patient hears</h2>
      <p>Before a change is attempted, a coordinator can say: “Wednesday is your current booking. The hospital may be able to offer Monday. You can keep Wednesday.” Once a change has been attempted and the result is unknown, that sentence is no longer safe, because Wednesday might already be gone. The wording changes to:</p>
      <blockquote>“The hospital is checking your booking. The bookings team will confirm your date with you.”</blockquote>
      <p>Staff verify the recipient before disclosing dates or procedures, and the named contact owner records delivery or a failed attempt.</p>
      <h2>Handing over without repeating the change</h2>
      <p>Shifts end. The next clerk sees the unresolved move with its history and reconciles it using their own source access. They cannot repeat the original instruction. The case stays protected until the earlier action is definitively stopped or its result is established. If nobody with access can see the evidence, it stays unknown.</p>
      <p>The move only leaves <code>unknown</code> on evidence: a matching commit makes it <code>confirmed</code>; conclusive non-application with both ends safe makes it <code>not_applied</code>; a separately established final arrangement makes it <code>superseded</code> after supervisor reconciliation.</p>
    </>
  ),
  'a-moved-date-is-not-an-extra-operation': (
    <>
      <p>Suppose a patient moves from Wednesday to Monday, and Wednesday’s slot stays empty. The patient benefits: they’re operated on two days sooner. The hospital hasn’t gained a case. A report that counts the move as a recovered operation is wrong, and it is wrong in the direction everyone wants to believe.</p>
      <h2>Three outcomes, three ledgers</h2>
      <p>CaseBaton reconciles register outcomes, the vacated slot and facility collections separately.</p>
      <ul>
        <li><strong>For the patient:</strong> days from the decision to operate to the actual operation, counted only once the procedure is verified in the register.</li>
        <li><strong>For the theatre:</strong> distinct reconciled register procedures over staffed sessions, including sessions with no completions.</li>
        <li><strong>For the facility:</strong> reconciled collections less consumables, lens, overtime and coordination costs, after the normal remittance period.</li>
      </ul>
      <h2>Follow the vacated slot</h2>
      <p>The interesting question is what happened to Wednesday. Vacated slots are followed across the next full booking cycle, with a proposed six-week minimum in a pilot, and longer if the local cycle needs it. Only a used vacated slot turns a moved date into net throughput.</p>
      <blockquote>A product can improve waiting time without increasing volume. Report both.</blockquote>
      <h2>Count the cost of coordinating</h2>
      <p>Staff burden is measured too: coordinator minutes, extra calls, overtime, overruns, failed contact, priority bypasses and delays for displaced cases. If gains come from extra staff or extra hours, the report calls that out rather than crediting the software.</p>
      <p>The evaluation chapter of the <a href="/handbook.html">design handbook</a> sets out the comparison groups and sensitivity windows.</p>
    </>
  ),
};

const icons: Record<string, IconName> = { Authority: 'building', Uncertainty: 'clock', Measurement: 'chart' };

function NoteCard({ slug, title, description, feature }: { slug: Slug; title: string; description: string; feature?: boolean }) {
  const m = meta[slug];
  return (
    <a className={`note-card ${feature ? 'is-feature' : ''}`} href={`/notes/${slug}/`}>
      <div className="note-card-art" aria-hidden="true">
        <TheatreLight variant="card" />
        <span className={`note-card-object tone-${m.topic.toLowerCase()}`}><Icon name={icons[m.topic]} size={feature ? 34 : 24} /></span>
      </div>
      <div className="note-card-text">
        <p className="eyebrow"><span>{m.topic} · <time dateTime={m.iso}>{m.date}</time></span></p>
        <h2 className={feature ? 'h2' : 'h3'}>{title}</h2>
        <p className="body small">{description}</p>
        <span className="note-card-more small">Read note <Arrow size={12} /></span>
      </div>
    </a>
  );
}

export function NoteIndex() {
  const [first, ...rest] = notes;
  return (
    <Page current="/notes/">
      <PageHero eyebrow="Field notes" title={<>The thinking <span className="dim">behind the protocol.</span></>} lede="Short notes on the design decisions behind CaseBaton: authority, uncertainty, measurement and the patient call." />
      <section className="section-tight notes-section">
        <div className="wrap notes-grid">
          <div data-reveal><NoteCard {...first} feature /></div>
          {rest.map((note, i) => <div key={note.slug} data-reveal style={delay(i * 80)}><NoteCard {...note} /></div>)}
        </div>
      </section>
    </Page>
  );
}

export function NotePage({ slug }: { slug: string }) {
  const note = notes.find((n) => n.slug === slug);
  if (!note) return <NotFound />;
  const m = meta[note.slug];
  const others = notes.filter((n) => n.slug !== note.slug);
  return (
    <Page current="/notes/">
      <article className="note">
        <header className="note-head wrap-narrow">
          <a className="note-back small" href="/notes/"><svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>Field notes</a>
          <p className="eyebrow rise"><span>{m.topic} · <time dateTime={m.iso}>{m.date}</time> · {m.read}</span></p>
          <h1 className="h1 rise" style={delay(60)}>{note.title}</h1>
          <p className="lead rise" style={delay(120)}>{note.description}</p>
        </header>
        <div className="note-rule wrap-narrow" aria-hidden="true" />
        <div className="prose wrap-narrow note-body">{bodies[note.slug]}</div>
        <footer className="wrap-narrow note-foot">
          <p className="small muted">Written by the CaseBaton team. Examples use fictional cases.</p>
        </footer>
      </article>
      <section className="section-tight" aria-labelledby="more-title">
        <div className="wrap">
          <h2 id="more-title" className="h3 more-title">More field notes</h2>
          <div className="notes-more">
            {others.map((n) => <NoteCard key={n.slug} {...n} />)}
          </div>
        </div>
      </section>
    </Page>
  );
}
