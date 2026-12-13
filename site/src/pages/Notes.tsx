import type { ReactNode } from 'react';
import { Page } from '../components/Layout';
import { PageHero } from '../components/PageHero';
import { Arrow, delay } from '../components/ui';
import { notes } from '../routes';
import NotFound from './NotFound';

type Slug = (typeof notes)[number]['slug'];

const meta: Record<Slug, { date: string; iso: string; read: string; topic: string}> = {
  'the-hospital-owns-the-booking': { date: '2 December 2026', iso: '2026-12-02', read: '2 min read', topic: 'Authority' },
  'when-the-reply-never-comes-back': { date: '18 November 2026', iso: '2026-11-18', read: '2 min read', topic: 'Uncertainty' },
  'a-moved-date-is-not-an-extra-operation': { date: '4 November 2026', iso: '2026-11-04', read: '2 min read', topic: 'Measurement' },
};

const bodies: Record<Slug, ReactNode> = {
  'the-hospital-owns-the-booking': (
    <>
      <p>On Friday afternoon, a clerk offers a patient an earlier operation. The patient agrees. The clerk now has a conversation to record, and the hospital booker has a booking to change. Confusing those two events can leave a patient travelling to the wrong list.</p>
      <p>A named booker changes the hospital list using their own account. The hospital record settles which date the team can confirm.</p>
      <h2>What the team needs between those events</h2>
      <p>Before the booker starts, the clerk can see which checks cover Monday, when the patient accepted and which booking they already hold. The booker needs the same case reference, the original place and the proposed one. After the change, the clerk needs to know who checked both dates and when to call back.</p>
      <h2>Record the intent first</h2>
      <p>CaseBaton saves the booker’s identity, the proposed change and a unique reference before the booker edits the hospital list. That ordering matters. If the hospital screen closes mid-change, there is already a record that a change was attempted, by whom, and what it was meant to do.</p>
      <blockquote>The move is official only when the hospital record shows the new booking and the released original, linked to the same change.</blockquote>
      <h2>Why not automate the write?</h2>
      <p>A hospital can start with its existing booking process. Before connecting an automated system, the team would need to demonstrate how it handles a conflicting booking, a lost reply and a restore at that specific facility.</p>
      <p><a href="/product/#verify">Try the different hospital responses</a> on a fictional booking.</p>
    </>
  ),
  'when-the-reply-never-comes-back': (
    <>
      <p>On Friday afternoon a patient booked for Wednesday accepts an earlier place on Monday. The booker submits the change, and the hospital screen closes before it confirms anything. What is true now?</p>
      <p>Monday may already belong to this patient. Wednesday may still be theirs. Both may be true for a moment. The team needs to check the hospital record before confirming a date.</p>
      <h2>What “unknown” means</h2>
      <p>CaseBaton marks the move <code>unknown</code>. It keeps the attempted action, the owner and the time. Both the original and the offered place stay protected locally. The duty team can see which move needs investigation.</p>
      <p>A timeout, a duplicate click or an empty search cannot release either place.</p>
      <h2>What the patient hears</h2>
      <p>Before a change is attempted, a coordinator can say, “Wednesday is your current booking. The hospital may be able to offer Monday. You can keep Wednesday.” Once a change has been attempted and the result is unknown, that sentence is no longer safe, because Wednesday might already be gone. The coordinator can explain what is still being checked.</p>
      <blockquote>“The hospital is checking your booking. The bookings team will confirm your date with you.”</blockquote>
      <p>Staff verify the recipient before disclosing dates or procedures, and the named contact owner records delivery or a failed attempt.</p>
      <h2>Handing over without repeating the change</h2>
      <p>Shifts end. The next authorised booker sees the unresolved move and checks its history against the hospital record. They cannot repeat the original instruction. The case stays protected until the earlier action is definitively stopped or its result is established. If nobody with access can see the evidence, it stays unknown.</p>
      <p>The booker needs evidence that the change went through or that the original arrangement stands. If the hospital made a different arrangement, a supervisor reviews the evidence before closing the earlier request.</p>
    </>
  ),
  'a-moved-date-is-not-an-extra-operation': (
    <>
      <p>Suppose a patient moves from Wednesday to Monday, and Wednesday’s slot stays empty. The patient has surgery two days sooner. The hospital hasn’t gained a case. A report that counts the move as a recovered operation is wrong, and it is wrong in the direction everyone wants to believe.</p>
      <h2>Three questions for the team</h2>
      <p>CaseBaton reconciles register outcomes, the vacated slot and facility collections separately.</p>
      <ul>
        <li><strong>How long did the patient wait?</strong> Count days from the decision to operate to the procedure verified in the register.</li>
        <li><strong>How many operations took place?</strong> Count distinct procedures in the register per staffed session. Include sessions with no completions.</li>
        <li><strong>What did the facility collect?</strong> After payments settle, subtract the cost of lenses, consumables, overtime and coordination.</li>
      </ul>
      <h2>Follow the vacated slot</h2>
      <p>The interesting question is what happened to Wednesday. Vacated slots are followed across the next full booking cycle, with a proposed six-week minimum in a pilot, and longer if the local cycle needs it. If the old place stays empty, the move alone adds no operation to the list.</p>
      <blockquote>A product can improve waiting time without increasing volume. Report both.</blockquote>
      <h2>Count the cost of coordinating</h2>
      <p>Track coordinator time, extra calls, overtime, failed contact, priority changes and delays for displaced cases. If gains come from extra staff or extra hours, the report calls that out rather than crediting the software.</p>
      <p>The evaluation chapter of the <a href="/handbook.html#04-feasibility">technical handbook</a> sets out the comparison groups and sensitivity windows.</p>
    </>
  ),
};

function NoteArt({ topic }: { topic: string }) {
  return (
    <div className={`note-card-art art-${topic}`} aria-hidden="true">
      {topic === 'Measurement' ? (
        <div className="chart-art">{[44, 63, 48, 72, 59, 88].map(h => <i key={h} style={{ height: h + '%' }} />)}</div>
      ) : topic === 'Authority' ? (
        <div className="date-art"><span>Wed<strong>11</strong></span><Arrow size={30} /><span>Mon<strong>09</strong></span></div>
      ) : (
        <div className="hold-art"><i /><i /><i /><strong>?</strong></div>
      )}
    </div>
  );
}

function NoteCard({ slug, title, description, feature }: { slug: Slug; title: string; description: string; feature?: boolean }) {
  const m = meta[slug];
  return (
    <a className={`note-card ${feature ? 'is-feature' : ''}`} href={`/notes/${slug}/`}>
      <NoteArt topic={m.topic} />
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
      <PageHero eyebrow="Field notes" title={<>When a theatre list <span className="dim">changes.</span></>} lede="Three short reads on who can confirm a date, what to do when a reply goes missing and how to count an extra operation." />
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
